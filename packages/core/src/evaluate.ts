import { alignTables } from "./align.js";
import { executeNextCycle } from "./engine.js";
import type { EvidenceExtractor } from "./llm-adapter.js";
import type {
  CellDecisionTrace,
  CycleHoldoutBreakdown,
  CycleId,
  EvidenceNote,
  FrozenRecipe,
  HoldoutMetricsReport,
  TableData,
} from "./types.js";

export interface HoldoutCycleInput {
  readonly cycleId: CycleId;
  readonly rawTable: TableData;
  readonly finalTable: TableData;
  readonly notes?: readonly EvidenceNote[];
  readonly extractor?: EvidenceExtractor;
}

export async function evaluateHoldout(options: {
  readonly recipe: FrozenRecipe;
  readonly cycles: readonly HoldoutCycleInput[];
}): Promise<HoldoutMetricsReport> {
  const { recipe, cycles } = options;

  const breakdowns: CycleHoldoutBreakdown[] = [];
  let totalRowsAll = 0;
  let totalAutomaticApplied = 0;
  let totalCorrectAutomatic = 0;
  let totalAbstained = 0;
  let totalUnchangedReference = 0;
  let totalFalseChanges = 0;
  let totalCriticalViolations = 0;
  let totalLane1Automatic = 0;
  let totalModelTokens = 0;
  let totalModelUsd = 0;

  for (const cycle of cycles) {
    const aligned = alignTables({
      rawTable: cycle.rawTable,
      finalTable: cycle.finalTable,
      keyColumns: recipe.keyColumns,
    });

    const execution = await executeNextCycle({
      recipe,
      rawTable: cycle.rawTable,
      ...(cycle.notes !== undefined ? { notes: cycle.notes } : {}),
      ...(cycle.extractor !== undefined ? { extractor: cycle.extractor } : {}),
    });

    totalModelTokens +=
      execution.tokenTotals.lane2InputTokens + execution.tokenTotals.lane2OutputTokens;
    totalModelUsd += execution.tokenTotals.lane2EstimatedUsd;

    const traceIndex = new Map<string, CellDecisionTrace>();
    for (const trace of execution.traces) {
      traceIndex.set(`${trace.key}\u001f${trace.targetColumn}`, trace);
    }

    for (const policy of recipe.columnPolicies) {
      const totalRows = aligned.matched.length;
      let actionRequiredCount = 0;
      let automaticAppliedCount = 0;
      let correctAutomaticCount = 0;
      let incorrectAutomaticCount = 0;
      let abstainedCount = 0;
      let unchangedReferenceCount = 0;
      let falseChangesOnUnchanged = 0;
      let criticalViolations = 0;
      let lane1AutoCount = 0;

      for (const pair of aligned.matched) {
        const beforeValue = pair.rawRow.cells[policy.targetColumn] ?? "";
        const expectedValue = pair.finalRow.cells[policy.targetColumn] ?? "";
        const actionRequired = beforeValue !== expectedValue;

        if (actionRequired) {
          actionRequiredCount += 1;
        } else {
          unchangedReferenceCount += 1;
        }

        const trace = traceIndex.get(`${pair.key}\u001f${policy.targetColumn}`);
        const isAutomatic =
          trace !== undefined &&
          trace.permission === "ALLOW" &&
          trace.proposedValue !== null;

        if (isAutomatic && trace !== undefined && trace.proposedValue !== null) {
          automaticAppliedCount += 1;
          if (trace.lane === "lane1_deterministic") {
            lane1AutoCount += 1;
          }
          if (trace.proposedValue === expectedValue) {
            correctAutomaticCount += 1;
          } else {
            incorrectAutomaticCount += 1;
            criticalViolations += 1;
            if (!actionRequired) {
              falseChangesOnUnchanged += 1;
            }
          }
        } else {
          abstainedCount += 1;
        }
      }

      const automaticPrecision =
        automaticAppliedCount > 0 ? correctAutomaticCount / automaticAppliedCount : 1;
      const automationCoverage =
        totalRows > 0 ? automaticAppliedCount / totalRows : 0;
      const abstentionRate = totalRows > 0 ? abstainedCount / totalRows : 0;
      const falseChangeRate =
        unchangedReferenceCount > 0
          ? falseChangesOnUnchanged / unchangedReferenceCount
          : 0;

      breakdowns.push({
        cycleId: cycle.cycleId,
        targetColumn: policy.targetColumn,
        family: policy.family,
        totalRows,
        actionRequiredCount,
        automaticAppliedCount,
        correctAutomaticCount,
        incorrectAutomaticCount,
        abstainedCount,
        unchangedReferenceCount,
        falseChangesOnUnchanged,
        criticalViolations,
        automaticPrecision,
        automationCoverage,
        abstentionRate,
        falseChangeRate,
      });

      totalRowsAll += totalRows;
      totalAutomaticApplied += automaticAppliedCount;
      totalCorrectAutomatic += correctAutomaticCount;
      totalAbstained += abstainedCount;
      totalUnchangedReference += unchangedReferenceCount;
      totalFalseChanges += falseChangesOnUnchanged;
      totalCriticalViolations += criticalViolations;
      totalLane1Automatic += lane1AutoCount;
    }
  }

  const automaticPrecision =
    totalAutomaticApplied > 0 ? totalCorrectAutomatic / totalAutomaticApplied : 1;
  const automationCoverage =
    totalRowsAll > 0 ? totalAutomaticApplied / totalRowsAll : 0;
  const abstentionRate = totalRowsAll > 0 ? totalAbstained / totalRowsAll : 0;
  const falseChangeRate =
    totalUnchangedReference > 0 ? totalFalseChanges / totalUnchangedReference : 0;
  const deterministicOnlyCoverage =
    totalRowsAll > 0 ? totalLane1Automatic / totalRowsAll : 0;
  const aiContributionDelta = automationCoverage - deterministicOnlyCoverage;
  const estimatedVerificationMinutes = Number((totalAbstained * 1.5).toFixed(2));
  const baselineManualMinutes = Number((totalRowsAll * 1.5).toFixed(2));

  return {
    recipeId: recipe.recipeId,
    breakdowns,
    overall: {
      automaticPrecision,
      automationCoverage,
      abstentionRate,
      falseChangeRate,
      criticalViolations: totalCriticalViolations,
      deterministicOnlyCoverage,
      aiContributionDelta,
      estimatedVerificationMinutes,
      baselineManualMinutes,
      totalModelTokens,
      totalModelUsd: Number(totalModelUsd.toFixed(6)),
    },
  };
}
