import { describe, expect, it } from "vitest";
import { FIXTURE_PACKS } from "@difftorule/fixtures";
import {
  alignTables,
  applyClarificationAnswer,
  diffAlignedPairs,
  parseColumnName,
  parseCsvTable,
  runDiscoveryPipeline,
  synthesizeCandidatesForTarget,
  tableFromRows,
} from "../src/index.js";

describe("Synthesis & Ambiguity Engine", () => {
  it("discovers text normalization, date_diff_days, and tiered_conditional on supplier-rescheduling", () => {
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

    const supplierReport = discovery.reports["supplier_code"];
    expect(supplierReport?.candidates[0]?.readableFormula).toBe(
      "TRIM.UPPER(supplier_code)",
    );
    expect(supplierReport?.candidates[0]?.trainErrors).toBe(0);

    const delayReport = discovery.reports["delay_days"];
    expect(delayReport?.candidates[0]?.readableFormula).toBe(
      "DATE_DIFF_DAYS(delivery_date, requested_date)",
    );
    expect(delayReport?.candidates[0]?.trainErrors).toBe(0);

    const escReport = discovery.reports["escalation_level"];
    expect(escReport?.candidates[0]?.family).toBe("tiered");
    expect(escReport?.candidates[0]?.trainErrors).toBe(0);
    expect(escReport?.candidates[0]?.readableFormula).toContain("delay_days >= 5");
    expect(escReport?.candidates[0]?.readableFormula).toContain("delay_days >= 3");
  });

  it("discovers pairwise AND conditionals when single atomic predicates are insufficient", () => {
    const rawTable = tableFromRows({
      cycleId: "2026-01",
      columns: ["id", "amount", "tier", "flag"],
      epistemicTag: "illustrative",
      rows: [
        { id: "1", amount: "100", tier: "VIP", flag: "NO" },
        { id: "2", amount: "50", tier: "VIP", flag: "NO" },
        { id: "3", amount: "120", tier: "STD", flag: "NO" },
        { id: "4", amount: "10", tier: "STD", flag: "NO" },
        { id: "5", amount: "150", tier: "VIP", flag: "NO" },
      ],
    });
    const finalTable = tableFromRows({
      cycleId: "2026-01",
      columns: ["id", "amount", "tier", "flag"],
      epistemicTag: "illustrative",
      rows: [
        { id: "1", amount: "100", tier: "VIP", flag: "YES" },
        { id: "2", amount: "50", tier: "VIP", flag: "NO" },
        { id: "3", amount: "120", tier: "STD", flag: "NO" },
        { id: "4", amount: "10", tier: "STD", flag: "NO" },
        { id: "5", amount: "150", tier: "VIP", flag: "YES" },
      ],
    });

    const aligned = alignTables({
      rawTable,
      finalTable,
      keyColumns: [parseColumnName("id")],
    });
    const diffs = diffAlignedPairs({
      aligned,
      targetColumns: [parseColumnName("flag")],
    });
    const report = synthesizeCandidatesForTarget({
      pairs: aligned.matched,
      diffs,
      targetColumn: parseColumnName("flag"),
      predictorColumns: [parseColumnName("amount"), parseColumnName("tier")],
    });

    const best = report.candidates[0];
    expect(best?.trainErrors).toBe(0);
    expect(best?.readableFormula).toContain("AND");
  });

  it("discovers explicit mapping with abstain fallback and reports truncation honestly", () => {
    const rawTable = tableFromRows({
      cycleId: "2026-01",
      columns: ["id", "region", "volume", "route"],
      epistemicTag: "illustrative",
      rows: [
        { id: "1", region: "NORTH", volume: "1000", route: "" },
        { id: "2", region: "SOUTH", volume: "5000", route: "" },
        { id: "3", region: "WEST", volume: "9000", route: "" },
      ],
    });
    const finalTable = tableFromRows({
      cycleId: "2026-01",
      columns: ["id", "region", "volume", "route"],
      epistemicTag: "illustrative",
      rows: [
        { id: "1", region: "NORTH", volume: "1000", route: "HUB-A" },
        { id: "2", region: "SOUTH", volume: "5000", route: "HUB-B" },
        { id: "3", region: "WEST", volume: "9000", route: "HUB-C" },
      ],
    });

    const aligned = alignTables({
      rawTable,
      finalTable,
      keyColumns: [parseColumnName("id")],
    });
    const diffs = diffAlignedPairs({
      aligned,
      targetColumns: [parseColumnName("route")],
    });
    const report = synthesizeCandidatesForTarget({
      pairs: aligned.matched,
      diffs,
      targetColumn: parseColumnName("route"),
      predictorColumns: [parseColumnName("region"), parseColumnName("volume")],
    });

    const mappingRule = report.candidates.find((c) => c.family === "mapping");
    expect(mappingRule).toBeDefined();
    expect(mappingRule?.trainErrors).toBe(0);
    if (mappingRule?.expr.kind === "mapping") {
      expect(mappingRule.expr.onUnmapped).toBe("abstain");
    }
    expect(report.searchTruncated).toBe(true);
    expect(report.truncationReasons.length).toBeGreaterThan(0);
  });

  it("handles unknown clarification answer by abstaining to human review", () => {
    const bpi = FIXTURE_PACKS.bpi2019;
    const discovery = runDiscoveryPipeline({
      keyColumns: bpi.keyColumns,
      predictorColumns: bpi.predictorColumns,
      targetColumns: bpi.targetColumns,
      trainCycles: bpi.trainCycles.map((c) => ({
        cycleId: c.cycleId,
        rawTable: parseCsvTable({
          csvText: c.rawCsv,
          cycleId: c.cycleId,
          epistemicTag: "observed",
        }),
        finalTable: parseCsvTable({
          csvText: c.finalCsv,
          cycleId: c.cycleId,
          epistemicTag: "observed",
        }),
      })),
    });

    const report = discovery.reports["high_volume_flag"];
    expect(report?.recommendedQuestion).not.toBeNull();
    if (!report?.recommendedQuestion) return;

    const unknownOutcome = applyClarificationAnswer({
      question: report.recommendedQuestion,
      answer: { kind: "unknown" },
      candidates: report.candidates,
      equivalenceGroups: report.equivalenceGroups,
    });

    expect(unknownOutcome.shouldAbstainToHuman).toBe(true);
    expect(unknownOutcome.eliminatedGroups).toHaveLength(0);
    expect(unknownOutcome.remainingCandidates).toHaveLength(report.candidates.length);
  });
});
