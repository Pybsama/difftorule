import {
  buildFrozenRecipe,
  buildPolicyFromCandidate,
  parseColumnName,
  parseCycleId,
  type ApprovedColumnPolicy,
  type BusinessKey,
  type CandidateId,
  type CandidateRule,
  type ClarificationResult,
  type ColumnName,
  type CycleId,
  type DatedExceptionRecord,
  type DiscoveryPipelineResult,
  type EvidenceNote,
  type FrozenRecipe,
  type HoldoutMetricsReport,
  type LaneKind,
  type NextCycleExecutionResult,
  type SqlExportResult,
  type TableData,
  type TargetSynthesisReport,
  type TrainCycleInput,
} from "@difftorule/core";
import { FIXTURE_PACKS, type FixturePackId } from "@difftorule/fixtures";
import type { ExtractorMode, LiveLlmSettings, ParsedScenarioBundle } from "../worker/protocol";

export type ScenarioTabId = FixturePackId | "custom";

export interface TargetInteractiveState {
  readonly targetColumn: ColumnName;
  readonly clarification: ClarificationResult | null;
  readonly answeredValue: string | null;
  readonly answeredUnknown: boolean;
  readonly selectedCandidateId: CandidateId | null;
  readonly humanApprovedAutoApply: boolean;
  readonly preferredLane: LaneKind;
}

export interface OperatorBlockDecision {
  readonly cycleId: CycleId;
  readonly key: BusinessKey;
  readonly targetColumn: ColumnName;
  readonly reason: string;
}

export interface WorkbenchScenarioData {
  readonly scenarioId: ScenarioTabId;
  readonly title: string;
  readonly subtitle: string;
  readonly evidenceBadge: string;
  readonly bundle: ParsedScenarioBundle;
  readonly discovery: DiscoveryPipelineResult;
  readonly targetStates: Readonly<Record<string, TargetInteractiveState>>;
  readonly datedExceptions: readonly DatedExceptionRecord[];
  readonly blockedCells: readonly OperatorBlockDecision[];
  readonly recipe: FrozenRecipe;
  readonly execution: NextCycleExecutionResult;
  readonly holdoutReport: HoldoutMetricsReport | null;
  readonly spuriousComparisonReport: HoldoutMetricsReport | null;
  readonly sqlExport: SqlExportResult;
  readonly simulateJan2Flip: boolean;
  readonly extractorMode: ExtractorMode;
}

export function isCellBlocked(
  blockedCells: readonly OperatorBlockDecision[],
  cycleId: CycleId,
  key: BusinessKey,
  targetColumn: ColumnName,
): boolean {
  return blockedCells.some(
    (b) => b.cycleId === cycleId && b.key === key && b.targetColumn === targetColumn,
  );
}

export function applyJan2FlipToBundle(
  bundle: ParsedScenarioBundle,
  flipped: boolean,
): ParsedScenarioBundle {
  if (!flipped) return bundle;

  const updatedTrainCycles: TrainCycleInput[] = bundle.trainCycles.map((cycle) => {
    if (cycle.cycleId !== "2018-01") {
      return cycle;
    }
    const updatedRows = cycle.finalTable.rows.map((row) => {
      if (row.cells["date"] === "2018-01-02") {
        return {
          ...row,
          cells: {
            ...row.cells,
            high_volume_flag: row.cells["high_volume_flag"] === "FLAG" ? "NORMAL" : "FLAG",
          },
        };
      }
      return row;
    });
    return {
      ...cycle,
      finalTable: {
        ...cycle.finalTable,
        rows: updatedRows,
      },
    };
  });

  return {
    ...bundle,
    trainCycles: updatedTrainCycles,
  };
}

export function inferPreferredLane(
  candidate: CandidateRule,
  answeredUnknown: boolean,
): LaneKind {
  if (answeredUnknown) {
    return "lane3_human";
  }
  if (candidate.expr.kind === "evidence_extract") {
    return "lane2_ai_grounded";
  }
  if (candidate.expr.kind === "abstain") {
    return "lane3_human";
  }
  return "lane1_deterministic";
}

export function createInitialTargetStates(
  discovery: DiscoveryPipelineResult,
  scenarioId: ScenarioTabId,
): Record<string, TargetInteractiveState> {
  const states: Record<string, TargetInteractiveState> = {};

  for (const report of discovery.orderedReports) {
    const defaultCand = report.candidates[0] ?? null;
    const isBpiFlag = scenarioId === "bpi2019" && report.targetColumn === "high_volume_flag";
    // On BPI-2019, pick the top candidate initially so Holdout Trap is immediately demonstrable,
    // while keeping clarification unanswered until the user resolves Q(x).
    const initialCand = isBpiFlag
      ? (report.candidates.find((c) => c.readableFormula.includes("goods_received >= 1")) ??
        defaultCand)
      : defaultCand;

    states[report.targetColumn] = {
      targetColumn: report.targetColumn,
      clarification: null,
      answeredValue: null,
      answeredUnknown: false,
      selectedCandidateId: initialCand?.id ?? null,
      humanApprovedAutoApply: true,
      preferredLane:
        initialCand !== null ? inferPreferredLane(initialCand, false) : "lane3_human",
    };
  }

  return states;
}

export function resolveActiveCandidate(
  report: TargetSynthesisReport,
  state: TargetInteractiveState | undefined,
): CandidateRule | undefined {
  if (state?.selectedCandidateId !== null && state?.selectedCandidateId !== undefined) {
    const exact = report.candidates.find((c) => c.id === state.selectedCandidateId);
    if (exact !== undefined) return exact;
  }
  if (state?.clarification !== null && state?.clarification !== undefined) {
    const firstRemaining = state.clarification.remainingCandidates[0];
    if (firstRemaining !== undefined) return firstRemaining;
  }
  return report.candidates[0];
}

export function buildRecipeFromWorkbench(options: {
  readonly scenarioId: ScenarioTabId;
  readonly discovery: DiscoveryPipelineResult;
  readonly targetStates: Readonly<Record<string, TargetInteractiveState>>;
  readonly datedExceptions: readonly DatedExceptionRecord[];
}): FrozenRecipe {
  const { scenarioId, discovery, targetStates, datedExceptions } = options;
  const policies: ApprovedColumnPolicy[] = [];

  discovery.orderedReports.forEach((report, idx) => {
    const state = targetStates[report.targetColumn];
    const candidate = resolveActiveCandidate(report, state);
    if (candidate === undefined) return;

    const targetExceptions = datedExceptions.filter(
      (e) => e.targetColumn === report.targetColumn,
    );

    const answeredUnknown = state?.answeredUnknown ?? false;
    const preferredLane = answeredUnknown
      ? "lane3_human"
      : (state?.preferredLane ?? inferPreferredLane(candidate, false));
    const humanApprovedAutoApply = answeredUnknown
      ? false
      : (state?.humanApprovedAutoApply ?? true);

    policies.push(
      buildPolicyFromCandidate({
        candidate,
        allTargetColumns: discovery.targetColumns,
        dependencyOrder: idx,
        preferredLane,
        humanApprovedAutoApply,
        datedExceptions: targetExceptions,
      }),
    );
  });

  const recipeSuffix = scenarioId.replace(/[^a-zA-Z0-9._-]/g, "_");
  return buildFrozenRecipe({
    recipeId: `${recipeSuffix}_v1`,
    createdAt: "2026-03-20T09:00:00.000Z",
    keyColumns: discovery.keyColumns,
    predictorColumns: discovery.predictorColumns,
    policies,
  });
}

export function buildSpuriousBpiRecipe(
  discovery: DiscoveryPipelineResult,
): FrozenRecipe | null {
  const report = discovery.reports["high_volume_flag"];
  if (report === undefined) return null;
  const spurious = report.candidates.find((c) =>
    c.readableFormula.includes("goods_received >= 1"),
  );
  if (spurious === undefined) return null;

  return buildFrozenRecipe({
    recipeId: "bpi2019_spurious_gr1",
    createdAt: "2026-03-20T09:00:00.000Z",
    keyColumns: discovery.keyColumns,
    predictorColumns: discovery.predictorColumns,
    policies: [
      buildPolicyFromCandidate({
        candidate: spurious,
        allTargetColumns: discovery.targetColumns,
        dependencyOrder: 0,
        preferredLane: "lane1_deterministic",
        humanApprovedAutoApply: true,
      }),
    ],
  });
}

export function getBuiltinPackMeta(packId: FixturePackId): {
  readonly title: string;
  readonly subtitle: string;
  readonly evidenceBadge: string;
  readonly keyColumns: readonly string[];
  readonly predictorColumns: readonly string[];
  readonly targetColumns: readonly string[];
} {
  const pack = FIXTURE_PACKS[packId];
  return {
    title: pack.title,
    subtitle: pack.description,
    evidenceBadge: pack.evidenceLabel,
    keyColumns: pack.keyColumns,
    predictorColumns: pack.predictorColumns,
    targetColumns: pack.targetColumns,
  };
}

export function buildHoldoutCyclesForBundle(
  bundle: ParsedScenarioBundle,
): readonly {
  readonly cycleId: CycleId;
  readonly rawTable: TableData;
  readonly finalTable: TableData;
  readonly notes?: readonly EvidenceNote[];
}[] {
  const cycles: {
    readonly cycleId: CycleId;
    readonly rawTable: TableData;
    readonly finalTable: TableData;
    readonly notes?: readonly EvidenceNote[];
  }[] = [];

  if (bundle.holdoutCycle !== undefined) {
    cycles.push({
      cycleId: parseCycleId(bundle.holdoutCycle.cycleId),
      rawTable: bundle.holdoutCycle.rawTable,
      finalTable: bundle.holdoutCycle.finalTable,
    });
  }
  if (bundle.laterEvaluationCycle !== undefined) {
    cycles.push({
      cycleId: parseCycleId(bundle.laterEvaluationCycle.cycleId),
      rawTable: bundle.laterEvaluationCycle.rawTable,
      finalTable: bundle.laterEvaluationCycle.finalTable,
    });
  }
  return cycles;
}

export function formatPercent(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatUsd(amount: number): string {
  if (amount === 0) return "$0.00";
  if (amount < 0.01) return `$${amount.toFixed(6)}`;
  return `$${amount.toFixed(4)}`;
}

export function formatLaneLabel(lane: LaneKind): string {
  switch (lane) {
    case "lane1_deterministic":
      return "Lane 1 · Deterministic Code";
    case "lane2_ai_grounded":
      return "Lane 2 · Grounded AI";
    case "lane3_human":
      return "Lane 3 · Human Governance";
    default: {
      const _exhaustive: never = lane;
      return _exhaustive;
    }
  }
}

export function createEmptyLiveConfig(): LiveLlmSettings {
  return {
    endpointUrl: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4o-mini",
  };
}

export function createColumnNameSafe(name: string): ColumnName {
  return parseColumnName(name);
}
