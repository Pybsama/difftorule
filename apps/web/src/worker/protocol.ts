import type {
  CandidateRule,
  ClarificationAnswer,
  ClarificationResult,
  ColumnName,
  CycleId,
  DiscoveryPipelineResult,
  DistinguishingQuestion,
  EquivalenceGroup,
  EvidenceEpistemicTag,
  EvidenceNote,
  FrozenRecipe,
  HoldoutMetricsReport,
  MatchedRowPair,
  NextCycleExecutionResult,
  RowDiff,
  SingleRowFlipSensitivity,
  SqlExportResult,
  TableData,
  TrainCycleInput,
} from "@difftorule/core";

export type ExtractorMode = "recorded" | "live_llm" | "none";

export interface LiveLlmSettings {
  readonly endpointUrl: string;
  readonly apiKey: string;
  readonly model: string;
}

export interface RawCsvCycleInput {
  readonly cycleId: string;
  readonly rawCsv: string;
  readonly finalCsv: string;
  readonly epistemicTag: EvidenceEpistemicTag;
}

export interface RawRowsCycleInput {
  readonly cycleId: string;
  readonly rawColumns: readonly string[];
  readonly rawRows: readonly Readonly<Record<string, string>>[];
  readonly finalColumns: readonly string[];
  readonly finalRows: readonly Readonly<Record<string, string>>[];
  readonly epistemicTag: EvidenceEpistemicTag;
}

export interface HoldoutRawCycleInput {
  readonly cycleId: CycleId;
  readonly rawTable: TableData;
  readonly finalTable: TableData;
  readonly notes?: readonly EvidenceNote[];
}

export interface ParsedScenarioBundle {
  readonly trainCycles: readonly TrainCycleInput[];
  readonly holdoutCycle?: {
    readonly cycleId: CycleId;
    readonly rawTable: TableData;
    readonly finalTable: TableData;
  };
  readonly laterEvaluationCycle?: {
    readonly cycleId: CycleId;
    readonly rawTable: TableData;
    readonly finalTable: TableData;
  };
  readonly nextCycleRawTable: TableData;
  readonly nextCycleNotes: readonly EvidenceNote[];
}

export type EngineRequestPayload =
  | {
      readonly kind: "parse_csv_bundle";
      readonly trainCycles: readonly RawCsvCycleInput[];
      readonly holdoutCycle?: RawCsvCycleInput;
      readonly laterEvaluationCycle?: RawCsvCycleInput;
      readonly nextCycle: {
        readonly cycleId: string;
        readonly rawCsv: string;
        readonly notesCsv?: string;
        readonly epistemicTag: EvidenceEpistemicTag;
      };
    }
  | {
      readonly kind: "parse_table";
      readonly source:
        | { readonly format: "csv"; readonly csvText: string }
        | {
            readonly format: "rows";
            readonly columns: readonly string[];
            readonly rows: readonly Readonly<Record<string, string>>[];
          };
      readonly cycleId: string;
      readonly epistemicTag: EvidenceEpistemicTag;
    }
  | {
      readonly kind: "parse_notes";
      readonly csvText: string;
    }
  | {
      readonly kind: "run_discovery";
      readonly keyColumns: readonly string[];
      readonly predictorColumns: readonly string[];
      readonly targetColumns: readonly string[];
      readonly trainCycles: readonly TrainCycleInput[];
      readonly candidateLimit?: number;
    }
  | {
      readonly kind: "flip_sensitivity";
      readonly pairs: readonly MatchedRowPair[];
      readonly diffs: readonly RowDiff[];
      readonly targetColumn: ColumnName;
      readonly predictorColumns: readonly ColumnName[];
      readonly candidateLimit?: number;
    }
  | {
      readonly kind: "apply_clarification";
      readonly question: DistinguishingQuestion;
      readonly answer: ClarificationAnswer;
      readonly candidates: readonly CandidateRule[];
      readonly equivalenceGroups: readonly EquivalenceGroup[];
    }
  | {
      readonly kind: "execute_next_cycle";
      readonly recipe: FrozenRecipe;
      readonly rawTable: TableData;
      readonly notes?: readonly EvidenceNote[];
      readonly extractorMode: ExtractorMode;
      readonly liveConfig?: LiveLlmSettings;
    }
  | {
      readonly kind: "evaluate_holdout";
      readonly recipe: FrozenRecipe;
      readonly cycles: readonly HoldoutRawCycleInput[];
      readonly extractorMode: ExtractorMode;
      readonly liveConfig?: LiveLlmSettings;
    }
  | {
      readonly kind: "export_sql";
      readonly recipe: FrozenRecipe;
      readonly sourceTableName?: string;
    };

export type EngineRequestKind = EngineRequestPayload["kind"];

export type EngineRequestMessage = EngineRequestPayload & {
  readonly id: string;
};

export interface EngineResultByKind {
  readonly parse_csv_bundle: ParsedScenarioBundle;
  readonly parse_table: TableData;
  readonly parse_notes: readonly EvidenceNote[];
  readonly run_discovery: DiscoveryPipelineResult;
  readonly flip_sensitivity: readonly SingleRowFlipSensitivity[];
  readonly apply_clarification: ClarificationResult;
  readonly execute_next_cycle: NextCycleExecutionResult;
  readonly evaluate_holdout: HoldoutMetricsReport;
  readonly export_sql: SqlExportResult;
}

export type EngineResponseForKind<K extends EngineRequestKind> =
  | {
      readonly id: string;
      readonly kind: K;
      readonly ok: true;
      readonly result: EngineResultByKind[K];
    }
  | {
      readonly id: string;
      readonly kind: K;
      readonly ok: false;
      readonly error: string;
    };

export type EngineResponseMessage = {
  [K in EngineRequestKind]: EngineResponseForKind<K>;
}[EngineRequestKind];

const VALID_KINDS: ReadonlySet<string> = new Set<EngineRequestKind>([
  "parse_csv_bundle",
  "parse_table",
  "parse_notes",
  "run_discovery",
  "flip_sensitivity",
  "apply_clarification",
  "execute_next_cycle",
  "evaluate_holdout",
  "export_sql",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isEngineRequestKind(value: unknown): value is EngineRequestKind {
  return typeof value === "string" && VALID_KINDS.has(value);
}

export function isEngineRequestMessage(value: unknown): value is EngineRequestMessage {
  if (!isRecord(value)) return false;
  return typeof value["id"] === "string" && isEngineRequestKind(value["kind"]);
}

export function isEngineResponseMessage(value: unknown): value is EngineResponseMessage {
  if (!isRecord(value)) return false;
  if (typeof value["id"] !== "string") return false;
  if (!isEngineRequestKind(value["kind"])) return false;
  if (typeof value["ok"] !== "boolean") return false;
  if (value["ok"] === true) {
    return "result" in value;
  }
  return typeof value["error"] === "string";
}
