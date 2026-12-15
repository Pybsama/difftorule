import { afterEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_PACKS } from "@difftorule/fixtures";
import {
  OpenAICompatibleExtractor,
  RecordedEvidenceExtractor,
  evaluatePermissionGate,
  parseBusinessKey,
  parseColumnName,
  parseCycleId,
  parseEvidenceId,
  parseNotesCsv,
  sortColumnPoliciesTopological,
  verifyExtractionProposal,
  type ApprovedColumnPolicy,
} from "../src/index.js";

describe("3-Lane Governance, DAG Validation & LLM Adapter", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("sorts valid DAG topologically and rejects cycles and future-value leakage", () => {
    const colA = parseColumnName("delay_days");
    const colB = parseColumnName("escalation_level");

    const policyDelay: ApprovedColumnPolicy = {
      targetColumn: colA,
      dependencyOrder: 0,
      dependsOn: [],
      expr: {
        kind: "date_diff_days",
        endColumn: parseColumnName("delivery_date"),
        startColumn: parseColumnName("requested_date"),
      },
      readableFormula: "DATE_DIFF_DAYS(delivery_date, requested_date)",
      family: "date",
      preferredLane: "lane1_deterministic",
      humanApprovedAutoApply: true,
      datedExceptions: [],
    };

    const policyEscalation: ApprovedColumnPolicy = {
      targetColumn: colB,
      dependencyOrder: 1,
      dependsOn: [colA],
      expr: {
        kind: "conditional",
        predicate: { kind: "compare_num", column: colA, op: ">=", threshold: 5 },
        thenExpr: { kind: "literal", value: "ESCALATE" },
        elseExpr: { kind: "literal", value: "NONE" },
      },
      readableFormula: 'IF delay_days >= 5 THEN "ESCALATE" ELSE "NONE"',
      family: "conditional",
      preferredLane: "lane1_deterministic",
      humanApprovedAutoApply: true,
      datedExceptions: [],
    };

    const sorted = sortColumnPoliciesTopological([policyEscalation, policyDelay]);
    expect(sorted.map((p) => p.targetColumn)).toEqual([colA, colB]);

    // Cyclic DAG rejection
    const cyclicDelay: ApprovedColumnPolicy = {
      ...policyDelay,
      dependencyOrder: 1,
      dependsOn: [colB],
    };
    expect(() => sortColumnPoliciesTopological([cyclicDelay, policyEscalation])).toThrow(
      /Cyclic|Future-value leakage/i,
    );

    // Future-value leakage (inverted dependencyOrder)
    const leakedEsc: ApprovedColumnPolicy = {
      ...policyEscalation,
      dependencyOrder: 0,
    };
    const laterDelay: ApprovedColumnPolicy = {
      ...policyDelay,
      dependencyOrder: 2,
    };
    expect(() => sortColumnPoliciesTopological([leakedEsc, laterDelay])).toThrow(
      /Future-value leakage/i,
    );

    // Undeclared target reference in expr
    const undeclaredEsc: ApprovedColumnPolicy = {
      ...policyEscalation,
      dependsOn: [],
    };
    expect(() => sortColumnPoliciesTopological([undeclaredEsc, policyDelay])).toThrow(
      /Future-value leakage/i,
    );
  });

  it("enforces independent permission gate invariants", () => {
    const cycle1 = parseCycleId("2026-03");
    const cycle2 = parseCycleId("2026-04");
    const key1 = parseBusinessKey("00001023");
    const key2 = parseBusinessKey("00001024");
    const targetCol = parseColumnName("delay_days");

    const basePolicy: ApprovedColumnPolicy = {
      targetColumn: targetCol,
      dependencyOrder: 0,
      dependsOn: [],
      expr: { kind: "literal", value: "0" },
      readableFormula: '"0"',
      family: "date",
      preferredLane: "lane2_ai_grounded",
      humanApprovedAutoApply: false,
      datedExceptions: [
        {
          cycleId: cycle1,
          key: key2,
          targetColumn: targetCol,
          value: "9",
          classification: "dated_exception",
        },
      ],
    };

    // Duplicate key -> BLOCK / lane3_human
    const dupGate = evaluatePermissionGate({
      cycleId: cycle1,
      key: key1,
      policy: { ...basePolicy, humanApprovedAutoApply: true },
      isDuplicateKey: true,
      epistemicTag: "illustrative",
    });
    expect(dupGate.permission).toBe("BLOCK");
    expect(dupGate.lane).toBe("lane3_human");

    // Model proposal NEVER self-promotes to ALLOW without humanApprovedAutoApply
    const modelGateNoApproval = evaluatePermissionGate({
      cycleId: cycle1,
      key: key1,
      policy: basePolicy,
      extractionProposal: {
        verified: true,
        reason: "Verified",
        proposal: {
          evidenceId: parseEvidenceId("EV-301"),
          businessKey: key1,
          mode: "live_llm",
          proposedValues: { [targetCol]: "10" },
          quotedSpan: "exact quote",
          abstained: false,
          reason: "ok",
        },
      },
      epistemicTag: "illustrative",
    });
    expect(modelGateNoApproval.lane).toBe("lane2_ai_grounded");
    expect(modelGateNoApproval.permission).toBe("REVIEW");
    expect(modelGateNoApproval.humanSignedOff).toBe(false);

    // Downstream unresolved upstream dependency -> REVIEW / lane3_human
    const downstreamGate = evaluatePermissionGate({
      cycleId: cycle1,
      key: key1,
      policy: {
        ...basePolicy,
        targetColumn: parseColumnName("escalation_level"),
        preferredLane: "lane1_deterministic",
        humanApprovedAutoApply: true,
        dependsOn: [targetCol],
      },
      upstreamUnresolvedColumns: [targetCol],
      deterministicOutcome: { kind: "value", value: "ESCALATE" },
      epistemicTag: "illustrative",
    });
    expect(downstreamGate.permission).toBe("REVIEW");
    expect(downstreamGate.lane).toBe("lane3_human");

    // Dated exception applies ONLY to exact (cycleId, key)
    const exactEx = evaluatePermissionGate({
      cycleId: cycle1,
      key: key2,
      policy: basePolicy,
      epistemicTag: "illustrative",
    });
    expect(exactEx.permission).toBe("ALLOW");
    expect(exactEx.proposedValue).toBe("9");
    expect(exactEx.lane).toBe("lane3_human");

    const otherCycleEx = evaluatePermissionGate({
      cycleId: cycle2,
      key: key2,
      policy: basePolicy,
      epistemicTag: "illustrative",
    });
    expect(otherCycleEx.permission).toBe("REVIEW");
    expect(otherCycleEx.proposedValue).toBeNull();
  });

  it("tests OpenAICompatibleExtractor with mocked globalThis.fetch and deterministic verifier", async () => {
    const notesCsv = FIXTURE_PACKS["supplier-rescheduling"].nextCycle.notesCsv ?? "";
    const allNotes = parseNotesCsv(notesCsv);
    const notes1023 = allNotes.filter((n) => n.businessKey === "00001023");
    const notes1024 = allNotes.filter((n) => n.businessKey === "00001024");
    const notes1025 = allNotes.filter((n) => n.businessKey === "00001025");

    const extractor = new OpenAICompatibleExtractor({
      endpointUrl: "https://mock.llm.local/v1",
      apiKey: "test-key",
      model: "gpt-4o-mini",
      timeoutMs: 50,
    });

    // 1. Valid extraction -> passes verifier
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  evidenceId: "EV-301",
                  proposedValues: { delivery_date: "2026-03-24", delay_days: "10" },
                  quotedSpan:
                    "We can still deliver the first 120 pieces on Friday 2026-03-20. The remaining 80 will follow on Tuesday 2026-03-24.",
                  extractedQuantities: [120, 80],
                  expectedTotalQuantity: 200,
                  abstained: false,
                  reason: "Split delivery summed to 200.",
                }),
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 40 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const validProposal = await extractor.extract({
      businessKey: parseBusinessKey("00001023"),
      targetColumns: [parseColumnName("delay_days")],
      row: { rowIndex: 0, cells: { po_line_id: "00001023", ordered_qty: "200" } },
      notes: notes1023,
      expectedTotalQuantity: 200,
    });
    const validVerified = verifyExtractionProposal({
      proposal: validProposal,
      notes: notes1023,
      expectedTotalColumn: parseColumnName("ordered_qty"),
      row: { rowIndex: 0, cells: { ordered_qty: "200" } },
    });
    expect(validVerified.verified).toBe(true);
    expect(validProposal.tokenUsage?.inputTokens).toBe(120);

    // 2. Bad quote rejection
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  evidenceId: "EV-301",
                  proposedValues: { delay_days: "10" },
                  quotedSpan: "Fabricated quote not in the email",
                  abstained: false,
                  reason: "ok",
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const badQuoteProposal = await extractor.extract({
      businessKey: parseBusinessKey("00001023"),
      targetColumns: [parseColumnName("delay_days")],
      row: { rowIndex: 0, cells: { po_line_id: "00001023" } },
      notes: notes1023,
    });
    const badQuoteVerified = verifyExtractionProposal({
      proposal: badQuoteProposal,
      notes: notes1023,
    });
    expect(badQuoteVerified.verified).toBe(false);
    expect(badQuoteVerified.proposal.abstained).toBe(true);

    // 3. Quantity mismatch (270 vs 300)
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  evidenceId: "EV-302",
                  proposedValues: { delay_days: "5" },
                  quotedSpan:
                    "Partial lot of 180 units ships 2026-03-20. Balance of 90 units is delayed pending raw material.",
                  extractedQuantities: [180, 90],
                  abstained: false,
                  reason: "Extracted lots",
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const mismatchProposal = await extractor.extract({
      businessKey: parseBusinessKey("00001024"),
      targetColumns: [parseColumnName("delay_days")],
      row: { rowIndex: 1, cells: { po_line_id: "00001024", ordered_qty: "300" } },
      notes: notes1024,
      expectedTotalQuantity: 300,
    });
    const mismatchVerified = verifyExtractionProposal({
      proposal: mismatchProposal,
      notes: notes1024,
      row: { rowIndex: 1, cells: { ordered_qty: "300" } },
      expectedTotalColumn: parseColumnName("ordered_qty"),
    });
    expect(mismatchVerified.verified).toBe(false);
    expect(mismatchVerified.reason).toContain("270 vs 300");

    // 4. Contradiction escalation even if LLM claimed abstained: false
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  evidenceId: "EV-303",
                  proposedValues: { delay_days: "6" },
                  quotedSpan: "Confirmed shipment of 150 units on 2026-03-22.",
                  abstained: false,
                  reason: "Supplier confirmed",
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const conflictProposal = await extractor.extract({
      businessKey: parseBusinessKey("00001025"),
      targetColumns: [parseColumnName("delay_days")],
      row: { rowIndex: 2, cells: { po_line_id: "00001025", ordered_qty: "150" } },
      notes: notes1025,
    });
    const conflictVerified = verifyExtractionProposal({
      proposal: conflictProposal,
      notes: notes1025,
    });
    expect(conflictVerified.verified).toBe(false);
    expect(conflictVerified.proposal.conflictingEvidenceIds).toEqual(["EV-303", "EV-304"]);

    // 5. HTTP 500 -> safe abstention
    globalThis.fetch = vi.fn(async () => new Response("Internal Error", { status: 500 }));
    const err500 = await extractor.extract({
      businessKey: parseBusinessKey("00001023"),
      targetColumns: [parseColumnName("delay_days")],
      row: { rowIndex: 0, cells: { po_line_id: "00001023" } },
      notes: notes1023,
    });
    expect(err500.abstained).toBe(true);
    expect(err500.reason).toContain("500");

    // 6. Timeout -> safe abstention
    globalThis.fetch = vi.fn(
      () =>
        new Promise<Response>(() => {
          // Intentionally never resolves so timeout triggers
        }),
    );
    const timedOut = await extractor.extract({
      businessKey: parseBusinessKey("00001023"),
      targetColumns: [parseColumnName("delay_days")],
      row: { rowIndex: 0, cells: { po_line_id: "00001023" } },
      notes: notes1023,
    });
    expect(timedOut.abstained).toBe(true);
    expect(timedOut.reason).toContain("timed out");
  });

  it("verifies RecordedEvidenceExtractor entries across supplier and finance keys", async () => {
    const recorded = new RecordedEvidenceExtractor();
    const supplierNotes = parseNotesCsv(
      FIXTURE_PACKS["supplier-rescheduling"].nextCycle.notesCsv ?? "",
    );
    const financeNotes = parseNotesCsv(
      FIXTURE_PACKS["finance-reconciliation"].nextCycle.notesCsv ?? "",
    );

    const r1023 = verifyExtractionProposal({
      proposal: await recorded.extract({
        businessKey: parseBusinessKey("00001023"),
        targetColumns: [parseColumnName("delay_days")],
        row: { rowIndex: 0, cells: { ordered_qty: "200" } },
        notes: supplierNotes.filter((n) => n.businessKey === "00001023"),
      }),
      notes: supplierNotes,
    });
    expect(r1023.verified).toBe(true);

    const r1024 = verifyExtractionProposal({
      proposal: await recorded.extract({
        businessKey: parseBusinessKey("00001024"),
        targetColumns: [parseColumnName("delay_days")],
        row: { rowIndex: 1, cells: { ordered_qty: "300" } },
        notes: supplierNotes.filter((n) => n.businessKey === "00001024"),
      }),
      notes: supplierNotes,
    });
    expect(r1024.verified).toBe(false);

    const r1025 = verifyExtractionProposal({
      proposal: await recorded.extract({
        businessKey: parseBusinessKey("00001025"),
        targetColumns: [parseColumnName("delay_days")],
        row: { rowIndex: 2, cells: { ordered_qty: "150" } },
        notes: supplierNotes.filter((n) => n.businessKey === "00001025"),
      }),
      notes: supplierNotes,
    });
    expect(r1025.verified).toBe(false);

    const r1026 = verifyExtractionProposal({
      proposal: await recorded.extract({
        businessKey: parseBusinessKey("00001026"),
        targetColumns: [parseColumnName("delay_days")],
        row: { rowIndex: 3, cells: { ordered_qty: "500" } },
        notes: supplierNotes.filter((n) => n.businessKey === "00001026"),
      }),
      notes: supplierNotes,
    });
    expect(r1026.verified).toBe(false);

    const r4303 = verifyExtractionProposal({
      proposal: await recorded.extract({
        businessKey: parseBusinessKey("00904303"),
        targetColumns: [parseColumnName("audit_status")],
        row: { rowIndex: 2, cells: { gross_amount: "7200.00" } },
        notes: financeNotes.filter((n) => n.businessKey === "00904303"),
      }),
      notes: financeNotes,
    });
    expect(r4303.verified).toBe(true);

    const r4304 = verifyExtractionProposal({
      proposal: await recorded.extract({
        businessKey: parseBusinessKey("00904304"),
        targetColumns: [parseColumnName("audit_status")],
        row: { rowIndex: 3, cells: { gross_amount: "3800.00" } },
        notes: financeNotes.filter((n) => n.businessKey === "00904304"),
      }),
      notes: financeNotes,
    });
    expect(r4304.verified).toBe(false);
  });
});
