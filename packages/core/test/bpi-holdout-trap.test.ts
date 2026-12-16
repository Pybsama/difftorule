import { describe, expect, it } from "vitest";
import { FIXTURE_PACKS } from "difftorule-fixtures";
import {
  applyClarificationAnswer,
  buildFrozenRecipe,
  buildPolicyFromCandidate,
  evaluateHoldout,
  parseCsvTable,
  parseCycleId,
  runDiscoveryPipeline,
} from "../src/index.js";

describe("BPI-2019 Holdout Trap", () => {
  const bpi = FIXTURE_PACKS.bpi2019;

  function loadBpiDiscovery() {
    const trainCycles = bpi.trainCycles.map((c) => ({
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
    }));

    return runDiscoveryPipeline({
      keyColumns: bpi.keyColumns,
      predictorColumns: bpi.predictorColumns,
      targetColumns: bpi.targetColumns,
      trainCycles,
    });
  }

  it("scans 678 predicates, finds 3 perfect rules/groups, and catches Jan 2 single-row flip sensitivity", () => {
    const discovery = loadBpiDiscovery();
    const report = discovery.reports["high_volume_flag"];
    expect(report).toBeDefined();
    if (!report) return;

    expect(report.predicatesScanned).toBe(678);
    expect(report.searchTruncated).toBe(false);
    expect(report.perfectRulesCount).toBe(3);
    expect(report.equivalenceGroups.length).toBe(3);
    const exactGroups = report.equivalenceGroups.filter(group => group.trainErrors === 0);
    expect(exactGroups).toHaveLength(1);
    expect(exactGroups[0]?.members).toHaveLength(3);

    const perfectFormulas = report.candidates
      .filter((c) => c.trainErrors === 0)
      .map((c) => c.readableFormula);
    expect(perfectFormulas).toContain('IF po_lines_created >= 10 THEN "FLAG" ELSE "NORMAL"');
    expect(perfectFormulas).toContain('IF po_lines_created >= 11 THEN "FLAG" ELSE "NORMAL"');
    expect(perfectFormulas).toContain('IF goods_received >= 1 THEN "FLAG" ELSE "NORMAL"');

    const jan2Flip = report.flipSensitivities.find((f) => f.key === "2018-01-02");
    expect(jan2Flip).toBeDefined();
    expect(jan2Flip?.previousPerfectCount).toBe(3);
    expect(jan2Flip?.flippedPerfectCount).toBe(9);
    expect(jan2Flip?.trueRuleEjectedToNearOptimal).toBe(true);
  });

  it.each([
    ["goods_received >= 1", 0, 14],
    ["po_lines_created >= 10", 0, 0],
    ["po_lines_created >= 11", 1, 2],
  ] as const)("checks calendar errors for %s in March and April to December", async (condition, marchErrors, laterErrors) => {
    const discovery = loadBpiDiscovery();
    const report = discovery.reports["high_volume_flag"];
    expect(report).toBeDefined();
    if (!report) return;

    const candidate = report.candidates.find(
      (c) => c.readableFormula === `IF ${condition} THEN "FLAG" ELSE "NORMAL"`,
    );
    expect(candidate).toBeDefined();
    if (!candidate) return;

    const recipe = buildFrozenRecipe({
      recipeId: "bpi_calendar",
      keyColumns: discovery.keyColumns,
      predictorColumns: discovery.predictorColumns,
      policies: [
        buildPolicyFromCandidate({
          candidate,
          allTargetColumns: discovery.targetColumns,
          dependencyOrder: 0,
          humanApprovedAutoApply: true,
        }),
      ],
    });

    const holdout = bpi.holdoutCycle;
    const later = bpi.laterEvaluationCycle;
    expect(holdout).toBeDefined();
    expect(later).toBeDefined();
    if (!holdout || !later) return;

    const evalReport = await evaluateHoldout({
      recipe,
      cycles: [
        {
          cycleId: parseCycleId(holdout.cycleId),
          rawTable: parseCsvTable({
            csvText: holdout.rawCsv,
            cycleId: holdout.cycleId,
            epistemicTag: "observed",
          }),
          finalTable: parseCsvTable({
            csvText: holdout.finalCsv,
            cycleId: holdout.cycleId,
            epistemicTag: "observed",
          }),
        },
        {
          cycleId: parseCycleId(later.cycleId),
          rawTable: parseCsvTable({
            csvText: later.rawCsv,
            cycleId: later.cycleId,
            epistemicTag: "observed",
          }),
          finalTable: parseCsvTable({
            csvText: later.finalCsv,
            cycleId: later.cycleId,
            epistemicTag: "observed",
          }),
        },
      ],
    });

    const marBreakdown = evalReport.breakdowns.find((b) => b.cycleId === "2018-03");
    const aprDecBreakdown = evalReport.breakdowns.find((b) => b.cycleId === "2018-04-12");
    expect(marBreakdown?.totalRows).toBe(31);
    expect(marBreakdown?.correctAutomaticCount).toBe(31 - marchErrors);
    expect(marBreakdown?.incorrectAutomaticCount).toBe(marchErrors);

    expect(aprDecBreakdown?.totalRows).toBe(275);
    expect(aprDecBreakdown?.incorrectAutomaticCount).toBe(laterErrors);
    expect(aprDecBreakdown?.correctAutomaticCount).toBe(275 - laterErrors);
  });

  it('resolves ambiguity via Q(x) counterfactual ("FLAG") to yield 0 Apr-Dec errors', async () => {
    const discovery = loadBpiDiscovery();
    const report = discovery.reports["high_volume_flag"];
    expect(report).toBeDefined();
    if (!report) return;

    const question = report.recommendedQuestion;
    expect(question).not.toBeNull();
    if (!question) return;

    expect(question.source).toBe("counterfactual");
    expect(question.rowValues["po_lines_created"]).toBe("10");
    expect(question.rowValues["goods_received"]).toBe("0");
    expect(question.qScore).toBeGreaterThan(0);

    const clarified = applyClarificationAnswer({
      question,
      answer: { kind: "value", value: "FLAG" },
      candidates: report.candidates,
      equivalenceGroups: report.equivalenceGroups,
    });

    expect(clarified.shouldAbstainToHuman).toBe(false);
    const chosen = clarified.remainingCandidates[0];
    expect(chosen).toBeDefined();
    if (!chosen) return;
    expect(chosen.readableFormula).toBe(
      'IF po_lines_created >= 10 THEN "FLAG" ELSE "NORMAL"',
    );

    const recipe = buildFrozenRecipe({
      recipeId: "bpi_clarified_true",
      keyColumns: discovery.keyColumns,
      predictorColumns: discovery.predictorColumns,
      policies: [
        buildPolicyFromCandidate({
          candidate: chosen,
          allTargetColumns: discovery.targetColumns,
          dependencyOrder: 0,
          humanApprovedAutoApply: true,
        }),
      ],
    });

    const holdout = bpi.holdoutCycle;
    const later = bpi.laterEvaluationCycle;
    if (!holdout || !later) return;

    const evalReport = await evaluateHoldout({
      recipe,
      cycles: [
        {
          cycleId: parseCycleId(holdout.cycleId),
          rawTable: parseCsvTable({
            csvText: holdout.rawCsv,
            cycleId: holdout.cycleId,
            epistemicTag: "observed",
          }),
          finalTable: parseCsvTable({
            csvText: holdout.finalCsv,
            cycleId: holdout.cycleId,
            epistemicTag: "observed",
          }),
        },
        {
          cycleId: parseCycleId(later.cycleId),
          rawTable: parseCsvTable({
            csvText: later.rawCsv,
            cycleId: later.cycleId,
            epistemicTag: "observed",
          }),
          finalTable: parseCsvTable({
            csvText: later.finalCsv,
            cycleId: later.cycleId,
            epistemicTag: "observed",
          }),
        },
      ],
    });

    expect(evalReport.overall.criticalViolations).toBe(0);
    expect(evalReport.overall.automaticPrecision).toBe(1);
    expect(evalReport.overall.automationCoverage).toBe(1);
    expect(evalReport.overall.totalModelTokens).toBe(0);
  });
});
