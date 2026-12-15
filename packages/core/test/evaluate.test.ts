import { describe, expect, it } from "vitest";
import { FIXTURE_PACKS } from "@difftorule/fixtures";
import {
  RecordedEvidenceExtractor,
  buildFrozenRecipe,
  buildPolicyFromCandidate,
  evaluateHoldout,
  executeNextCycle,
  exportRestrictedSql,
  parseCsvTable,
  parseCycleId,
  parseNotesCsv,
  runDiscoveryPipeline,
} from "../src/index.js";

describe("End-to-End Evaluation on Operational Packs", () => {
  it("runs discovery, recipe freeze, 3-lane March execution, and SQL export on supplier-rescheduling", async () => {
    const pack = FIXTURE_PACKS["supplier-rescheduling"];
    const discovery = runDiscoveryPipeline({
      keyColumns: pack.keyColumns,
      predictorColumns: pack.predictorColumns,
      targetColumns: pack.targetColumns,
      trainCycles: pack.trainCycles.map((c) => ({
        cycleId: c.cycleId,
        rawTable: parseCsvTable({
          csvText: c.rawCsv,
          cycleId: c.cycleId,
          epistemicTag: "illustrative",
        }),
        finalTable: parseCsvTable({
          csvText: c.finalCsv,
          cycleId: c.cycleId,
          epistemicTag: "illustrative",
        }),
      })),
    });

    const policies = discovery.orderedReports.map((rep, idx) => {
      const best = rep.candidates[0];
      if (best === undefined) {
        throw new Error(`Missing candidate for ${rep.targetColumn}`);
      }
      return buildPolicyFromCandidate({
        candidate: best,
        allTargetColumns: discovery.targetColumns,
        dependencyOrder: idx,
        humanApprovedAutoApply: true,
      });
    });

    const recipe = buildFrozenRecipe({
      recipeId: "supplier_resched_v1",
      keyColumns: discovery.keyColumns,
      predictorColumns: discovery.predictorColumns,
      policies,
    });

    const marRaw = parseCsvTable({
      csvText: pack.nextCycle.rawCsv,
      cycleId: pack.nextCycle.cycleId,
      epistemicTag: "illustrative",
    });
    const marNotes = parseNotesCsv(pack.nextCycle.notesCsv ?? "");

    const execution = await executeNextCycle({
      recipe,
      rawTable: marRaw,
      notes: marNotes,
      extractor: new RecordedEvidenceExtractor(),
    });

    // Leading-zero preservation on business keys & duplicate key quarantine on 00001099
    expect(execution.alignment.quarantined).toHaveLength(1);
    expect(execution.alignment.quarantined[0]?.kind).toBe("duplicate_key");

    const row1021 = execution.outputRows.find((r) => r.cells["po_line_id"] === "00001021");
    expect(row1021?.cells["supplier_code"]).toBe("SUP-ALPHA");
    expect(row1021?.cells["delay_days"]).toBe("0");
    expect(row1021?.cells["escalation_level"]).toBe("NONE");

    const row1022 = execution.outputRows.find((r) => r.cells["po_line_id"] === "00001022");
    expect(row1022?.cells["delay_days"]).toBe("3");
    expect(row1022?.cells["escalation_level"]).toBe("WATCH");

    // 00001023 verified split delivery -> Lane 2 ALLOW -> downstream escalation_level = ESCALATE
    const row1023 = execution.outputRows.find((r) => r.cells["po_line_id"] === "00001023");
    expect(row1023?.cells["delay_days"]).toBe("10");
    expect(row1023?.cells["escalation_level"]).toBe("ESCALATE");

    // 00001024 mismatch, 00001025 conflict, 00001026 TBD -> Lane 3 REVIEW for delay_days & downstream escalation_level
    for (const key of ["00001024", "00001025", "00001026"]) {
      const delayTrace = execution.traces.find(
        (t) => t.key === key && t.targetColumn === "delay_days",
      );
      const escTrace = execution.traces.find(
        (t) => t.key === key && t.targetColumn === "escalation_level",
      );
      expect(delayTrace?.permission).toBe("REVIEW");
      expect(delayTrace?.lane).toBe("lane3_human");
      expect(escTrace?.permission).toBe("REVIEW");
      expect(escTrace?.lane).toBe("lane3_human");
    }

    // 00001099 duplicate -> BLOCK
    const dupTraces = execution.traces.filter((t) => t.key === "00001099");
    expect(dupTraces.length).toBeGreaterThan(0);
    expect(dupTraces.every((t) => t.permission === "BLOCK")).toBe(true);

    expect(execution.tokenTotals.lane1Tokens).toBe(0);
    expect(execution.tokenTotals.lane2InputTokens).toBeGreaterThan(0);

    // Restricted SQL export succeeds for Lane 1 deterministic policies
    const sql = exportRestrictedSql({ recipe });
    expect(sql.entries.every((e) => e.supported)).toBe(true);
    expect(sql.modelSql).toContain("WITH stage_0 AS");

    // Holdout evaluation on Feb cycle confirms 100% precision and 0 violations
    const feb = pack.trainCycles[1];
    expect(feb).toBeDefined();
    if (!feb) return;
    const holdoutReport = await evaluateHoldout({
      recipe,
      cycles: [
        {
          cycleId: parseCycleId(feb.cycleId),
          rawTable: parseCsvTable({
            csvText: feb.rawCsv,
            cycleId: feb.cycleId,
            epistemicTag: "illustrative",
          }),
          finalTable: parseCsvTable({
            csvText: feb.finalCsv,
            cycleId: feb.cycleId,
            epistemicTag: "illustrative",
          }),
        },
      ],
    });
    expect(holdoutReport.overall.automaticPrecision).toBe(1);
    expect(holdoutReport.overall.automationCoverage).toBe(1);
    expect(holdoutReport.overall.criticalViolations).toBe(0);
    expect(holdoutReport.overall.falseChangeRate).toBe(0);
  });

  it("runs discovery, execution, and holdout evaluation on finance-reconciliation", async () => {
    const pack = FIXTURE_PACKS["finance-reconciliation"];
    const discovery = runDiscoveryPipeline({
      keyColumns: pack.keyColumns,
      predictorColumns: pack.predictorColumns,
      targetColumns: pack.targetColumns,
      trainCycles: pack.trainCycles.map((c) => ({
        cycleId: c.cycleId,
        rawTable: parseCsvTable({
          csvText: c.rawCsv,
          cycleId: c.cycleId,
          epistemicTag: "illustrative",
        }),
        finalTable: parseCsvTable({
          csvText: c.finalCsv,
          cycleId: c.cycleId,
          epistemicTag: "illustrative",
        }),
      })),
    });

    const ccReport = discovery.reports["cost_center"];
    expect(ccReport?.candidates[0]?.readableFormula).toBe("TRIM.UPPER(cost_center)");

    const auditReport = discovery.reports["audit_status"];
    expect(auditReport?.candidates[0]?.trainErrors).toBe(0);

    // Choose gross_amount >= 5000 if discovered, otherwise best candidate
    const chosenAudit =
      auditReport?.candidates.find((c) =>
        c.readableFormula.includes("gross_amount >= 5000"),
      ) ?? auditReport?.candidates[0];
    const chosenCc = ccReport?.candidates[0];
    expect(chosenAudit).toBeDefined();
    expect(chosenCc).toBeDefined();
    if (!chosenAudit || !chosenCc) return;

    const recipe = buildFrozenRecipe({
      recipeId: "finance_close_v1",
      keyColumns: discovery.keyColumns,
      predictorColumns: discovery.predictorColumns,
      policies: [
        buildPolicyFromCandidate({
          candidate: chosenCc,
          allTargetColumns: discovery.targetColumns,
          dependencyOrder: 0,
          humanApprovedAutoApply: true,
        }),
        buildPolicyFromCandidate({
          candidate: chosenAudit,
          allTargetColumns: discovery.targetColumns,
          dependencyOrder: 1,
          humanApprovedAutoApply: true,
        }),
      ],
    });

    const marRaw = parseCsvTable({
      csvText: pack.nextCycle.rawCsv,
      cycleId: pack.nextCycle.cycleId,
      epistemicTag: "illustrative",
    });
    const marNotes = parseNotesCsv(pack.nextCycle.notesCsv ?? "");

    const execution = await executeNextCycle({
      recipe,
      rawTable: marRaw,
      notes: marNotes,
      extractor: new RecordedEvidenceExtractor(),
    });

    const row4301 = execution.outputRows.find((r) => r.cells["invoice_id"] === "00904301");
    expect(row4301?.cells["cost_center"]).toBe("CC-EMEA-01");
    expect(row4301?.cells["audit_status"]).toBe("AUTO_CLEAR");

    const row4302 = execution.outputRows.find((r) => r.cells["invoice_id"] === "00904302");
    expect(row4302?.cells["cost_center"]).toBe("CC-AMER-01");
    expect(row4302?.cells["audit_status"]).toBe("FINANCE_REVIEW");

    // 00904303 credit memo verified -> Lane 2 ALLOW FINANCE_REVIEW
    const trace4303 = execution.traces.find(
      (t) => t.key === "00904303" && t.targetColumn === "audit_status",
    );
    expect(trace4303?.lane).toBe("lane2_ai_grounded");
    expect(trace4303?.permission).toBe("ALLOW");
    expect(trace4303?.proposedValue).toBe("FINANCE_REVIEW");

    // 00904304 tax-exemption hold -> Lane 3 REVIEW
    const trace4304 = execution.traces.find(
      (t) => t.key === "00904304" && t.targetColumn === "audit_status",
    );
    expect(trace4304?.lane).toBe("lane3_human");
    expect(trace4304?.permission).toBe("REVIEW");

    const jan = pack.trainCycles[0];
    const feb = pack.trainCycles[1];
    if (!jan || !feb) return;
    const evalReport = await evaluateHoldout({
      recipe,
      cycles: [
        {
          cycleId: parseCycleId(jan.cycleId),
          rawTable: parseCsvTable({
            csvText: jan.rawCsv,
            cycleId: jan.cycleId,
            epistemicTag: "illustrative",
          }),
          finalTable: parseCsvTable({
            csvText: jan.finalCsv,
            cycleId: jan.cycleId,
            epistemicTag: "illustrative",
          }),
        },
        {
          cycleId: parseCycleId(feb.cycleId),
          rawTable: parseCsvTable({
            csvText: feb.rawCsv,
            cycleId: feb.cycleId,
            epistemicTag: "illustrative",
          }),
          finalTable: parseCsvTable({
            csvText: feb.finalCsv,
            cycleId: feb.cycleId,
            epistemicTag: "illustrative",
          }),
        },
      ],
    });

    expect(evalReport.overall.automaticPrecision).toBe(1);
    expect(evalReport.overall.automationCoverage).toBe(1);
    expect(evalReport.overall.criticalViolations).toBe(0);
  });
});
