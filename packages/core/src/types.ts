export const INPUT_LIMITS = {
  MAX_ROWS: 10_000,
  MAX_COLUMNS: 50,
  MAX_KEY_COLUMNS: 3,
  MAX_TARGET_COLUMNS: 3,
  MAX_PREDICTOR_COLUMNS: 8,
  MAX_ATOMIC_PREDICATES_PER_COL: 256,
  PAIRWISE_SHORTLIST: 32,
  MAX_CANDIDATES_PER_TARGET: 5_000,
} as const;

export type ColumnName = string & { readonly __brand: "ColumnName" };
export type BusinessKey = string & { readonly __brand: "BusinessKey" };
export type CycleId = string & { readonly __brand: "CycleId" };
export type RecipeId = string & { readonly __brand: "RecipeId" };
export type EvidenceId = string & { readonly __brand: "EvidenceId" };
export type CandidateId = string & { readonly __brand: "CandidateId" };

export function isColumnName(value: unknown): value is ColumnName {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128;
}

export function parseColumnName(value: unknown): ColumnName {
  if (!isColumnName(value)) {
    throw new Error(`Invalid column name: ${String(value)}`);
  }
  return value;
}

export function isBusinessKey(value: unknown): value is BusinessKey {
  return typeof value === "string" && value.length > 0 && value.length <= 512;
}

export function parseBusinessKey(value: unknown): BusinessKey {
  if (!isBusinessKey(value)) {
    throw new Error(`Invalid business key: ${String(value)}`);
  }
  return value;
}

export function encodeCompositeKey(parts: readonly string[]): BusinessKey | null {
  if (parts.length === 0 || parts.some((p) => p.length === 0)) {
    return null;
  }
  const encoded = parts.map((p) => encodeURIComponent(p)).join("|");
  return isBusinessKey(encoded) ? encoded : null;
}

export function isCycleId(value: unknown): value is CycleId {
  return typeof value === "string" && value.trim().length > 0;
}

export function parseCycleId(value: unknown): CycleId {
  if (!isCycleId(value)) {
    throw new Error(`Invalid cycle ID: ${String(value)}`);
  }
  return value;
}

export function isRecipeId(value: unknown): value is RecipeId {
  return typeof value === "string" && /^[a-zA-Z0-9._-]+$/.test(value);
}

export function parseRecipeId(value: unknown): RecipeId {
  if (!isRecipeId(value)) {
    throw new Error(`Invalid recipe ID: ${String(value)}`);
  }
  return value;
}

export function isEvidenceId(value: unknown): value is EvidenceId {
  return typeof value === "string" && value.trim().length > 0;
}

export function parseEvidenceId(value: unknown): EvidenceId {
  if (!isEvidenceId(value)) {
    throw new Error(`Invalid evidence ID: ${String(value)}`);
  }
  return value;
}

export function isCandidateId(value: unknown): value is CandidateId {
  return typeof value === "string" && value.trim().length > 0;
}

export function parseCandidateId(value: unknown): CandidateId {
  if (!isCandidateId(value)) {
    throw new Error(`Invalid candidate ID: ${String(value)}`);
  }
  return value;
}

export type EvidenceEpistemicTag =
  | "observed"
  | "illustrative"
  | "measured"
  | "recorded_model"
  | "live_model";

export interface TableRow {
  readonly rowIndex: number;
  readonly cells: Readonly<Record<string, string>>;
}

export interface TableData {
  readonly cycleId: CycleId;
  readonly columns: readonly ColumnName[];
  readonly rows: readonly TableRow[];
  readonly epistemicTag: EvidenceEpistemicTag;
}

export interface MatchedRowPair {
  readonly kind: "matched";
  readonly cycleId: CycleId;
  readonly key: BusinessKey;
  readonly rawRow: TableRow;
  readonly finalRow: TableRow;
}

export type QuarantinedRowEvent =
  | {
      readonly kind: "duplicate_key";
      readonly cycleId: CycleId;
      readonly key: BusinessKey;
      readonly rawRows: readonly TableRow[];
      readonly finalRows: readonly TableRow[];
      readonly reason: string;
    }
  | {
      readonly kind: "missing_key";
      readonly cycleId: CycleId;
      readonly side: "raw" | "final";
      readonly rowIndex: number;
      readonly row: TableRow;
      readonly reason: string;
    };

export type StructuralRowEvent =
  | {
      readonly kind: "added";
      readonly cycleId: CycleId;
      readonly key: BusinessKey;
      readonly finalRow: TableRow;
    }
  | {
      readonly kind: "deleted";
      readonly cycleId: CycleId;
      readonly key: BusinessKey;
      readonly rawRow: TableRow;
    };

export interface AlignmentResult {
  readonly cycleId: CycleId;
  readonly keyColumns: readonly [ColumnName, ...ColumnName[]];
  readonly matched: readonly MatchedRowPair[];
  readonly quarantined: readonly QuarantinedRowEvent[];
  readonly structuralChanges: readonly StructuralRowEvent[];
  readonly reorderedCount: number;
}

export interface RowDiff {
  readonly cycleId: CycleId;
  readonly key: BusinessKey;
  readonly rawRow: TableRow;
  readonly finalRow: TableRow;
  readonly targetColumn: ColumnName;
  readonly beforeValue: string;
  readonly afterValue: string;
  readonly changed: boolean;
}

export type NumericCompareOp = "=" | "!=" | "<" | "<=" | ">" | ">=";

export type PredicateIR =
  | {
      readonly kind: "compare_num";
      readonly column: ColumnName;
      readonly op: NumericCompareOp;
      readonly threshold: number;
    }
  | {
      readonly kind: "compare_str";
      readonly column: ColumnName;
      readonly op: "=" | "!=";
      readonly value: string;
    }
  | {
      readonly kind: "is_null";
      readonly column: ColumnName;
      readonly negated: boolean;
    }
  | {
      readonly kind: "and";
      readonly left: PredicateIR;
      readonly right: PredicateIR;
    }
  | {
      readonly kind: "or";
      readonly left: PredicateIR;
      readonly right: PredicateIR;
    };

export type ExprIR =
  | {
      readonly kind: "identity";
      readonly sourceColumn: ColumnName;
    }
  | {
      readonly kind: "literal";
      readonly value: string;
    }
  | {
      readonly kind: "text_normalize";
      readonly sourceColumn: ColumnName;
      readonly trim: boolean;
      readonly casing: "none" | "upper" | "lower";
      readonly stripPrefix?: string;
      readonly stripSuffix?: string;
    }
  | {
      readonly kind: "mapping";
      readonly sourceColumn: ColumnName;
      readonly entries: Readonly<Record<string, string>>;
      readonly onUnmapped: "abstain" | "copy";
    }
  | {
      readonly kind: "numeric_op";
      readonly leftColumn: ColumnName;
      readonly op: "add" | "sub" | "mul";
      readonly operand:
        | { readonly kind: "constant"; readonly value: number }
        | { readonly kind: "column"; readonly column: ColumnName };
      readonly precision?: number;
    }
  | {
      readonly kind: "date_offset";
      readonly sourceColumn: ColumnName;
      readonly offsetDays: number;
    }
  | {
      readonly kind: "date_diff_days";
      readonly endColumn: ColumnName;
      readonly startColumn: ColumnName;
    }
  | {
      readonly kind: "conditional";
      readonly predicate: PredicateIR;
      readonly thenExpr: ExprIR;
      readonly elseExpr: ExprIR;
    }
  | {
      readonly kind: "tiered_conditional";
      readonly branches: readonly {
        readonly predicate: PredicateIR;
        readonly expr: ExprIR;
      }[];
      readonly elseExpr: ExprIR;
    }
  | {
      readonly kind: "dependency_ref";
      readonly targetColumn: ColumnName;
    }
  | {
      readonly kind: "evidence_extract";
      readonly field: "delivery_date" | "credit_amount" | "status_token";
      readonly expectedTotalColumn?: ColumnName;
    }
  | {
      readonly kind: "abstain";
      readonly reason: string;
    };

export type RuleFamily =
  | "identity"
  | "text"
  | "mapping"
  | "numeric"
  | "date"
  | "conditional"
  | "tiered"
  | "evidence";

export interface CandidateRule {
  readonly id: CandidateId;
  readonly targetColumn: ColumnName;
  readonly expr: ExprIR;
  readonly readableFormula: string;
  readonly family: RuleFamily;
  readonly trainErrors: number;
  readonly trainTotal: number;
  readonly complexity: number;
  readonly isNearOptimal: boolean;
  readonly predictions: readonly string[];
}

export interface EquivalenceGroup {
  readonly signatureKey: string;
  readonly representative: CandidateRule;
  readonly members: readonly CandidateRule[];
  readonly trainErrors: number;
  readonly trainTotal: number;
}

export interface SingleRowFlipSensitivity {
  readonly cycleId: CycleId;
  readonly key: BusinessKey;
  readonly rowIndex: number;
  readonly originalValue: string;
  readonly flippedValue: string;
  readonly previousPerfectCount: number;
  readonly flippedPerfectCount: number;
  readonly previousBestFormula: string;
  readonly flippedBestFormula: string;
  readonly trueRuleEjectedToNearOptimal: boolean;
}

export interface DistinguishingQuestion {
  readonly id: string;
  readonly targetColumn: ColumnName;
  readonly source: "real_row" | "counterfactual";
  readonly rowValues: Readonly<Record<string, string>>;
  readonly promptText: string;
  readonly qScore: number;
  readonly candidateCount: number;
  readonly optionBuckets: readonly {
    readonly predictedOutput: string;
    readonly candidateIds: readonly CandidateId[];
    readonly formulas: readonly string[];
  }[];
  readonly changedFieldsFromClosestRow: number;
}

export type ClarificationAnswer =
  | { readonly kind: "value"; readonly value: string }
  | { readonly kind: "unknown" };

export type HumanOverrideClassification =
  | "mistake"
  | "dated_exception"
  | "recurring_policy"
  | "unresolved";

export interface TargetSynthesisReport {
  readonly targetColumn: ColumnName;
  readonly predicatesScanned: number;
  readonly programsEvaluated: number;
  readonly searchTruncated: boolean;
  readonly truncationReasons: readonly string[];
  readonly perfectRulesCount: number;
  readonly nearOptimalRulesCount: number;
  readonly equivalenceGroups: readonly EquivalenceGroup[];
  readonly candidates: readonly CandidateRule[];
  readonly unanimityAgreementRate: number;
  readonly recommendedQuestion: DistinguishingQuestion | null;
  readonly flipSensitivities: readonly SingleRowFlipSensitivity[];
}

export type LaneKind = "lane1_deterministic" | "lane2_ai_grounded" | "lane3_human";
export type PermissionVerdict = "ALLOW" | "REVIEW" | "BLOCK";

export interface EvidenceNote {
  readonly evidenceId: EvidenceId;
  readonly businessKey: BusinessKey;
  readonly timestamp: string;
  readonly source: string;
  readonly text: string;
}

export interface ExtractionProposal {
  readonly evidenceId: EvidenceId;
  readonly businessKey: BusinessKey;
  readonly mode: "live_llm" | "recorded";
  readonly proposedValues: Readonly<Record<string, string>>;
  readonly quotedSpan: string;
  readonly extractedQuantities?: readonly number[];
  readonly expectedTotalQuantity?: number;
  readonly conflictingEvidenceIds?: readonly EvidenceId[];
  readonly abstained: boolean;
  readonly reason: string;
  readonly tokenUsage?: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly estimatedUsd: number;
  };
}

export interface DatedExceptionRecord {
  readonly cycleId: CycleId;
  readonly key: BusinessKey;
  readonly targetColumn: ColumnName;
  readonly value: string;
  readonly classification: HumanOverrideClassification;
}

export interface ApprovedColumnPolicy {
  readonly targetColumn: ColumnName;
  readonly dependencyOrder: number;
  readonly dependsOn: readonly ColumnName[];
  readonly expr: ExprIR;
  readonly readableFormula: string;
  readonly family: RuleFamily;
  readonly preferredLane: LaneKind;
  readonly humanApprovedAutoApply: boolean;
  readonly approvedCandidateId?: CandidateId;
  readonly datedExceptions: readonly DatedExceptionRecord[];
}

export interface FrozenRecipe {
  readonly kind: "frozen_recipe_v1";
  readonly recipeId: RecipeId;
  readonly createdAt: string;
  readonly keyColumns: readonly [ColumnName, ...ColumnName[]];
  readonly predictorColumns: readonly ColumnName[];
  readonly columnPolicies: readonly ApprovedColumnPolicy[];
}

export interface CellDecisionTrace {
  readonly key: BusinessKey;
  readonly targetColumn: ColumnName;
  readonly beforeValue: string;
  readonly proposedValue: string | null;
  readonly lane: LaneKind;
  readonly permission: PermissionVerdict;
  readonly reason: string;
  readonly formulaOrSource: string;
  readonly evidenceQuote?: string;
  readonly evidenceId?: EvidenceId;
  readonly epistemicTag: EvidenceEpistemicTag;
  readonly humanSignedOff: boolean;
}

export interface NextCycleExecutionResult {
  readonly cycleId: CycleId;
  readonly alignment: {
    readonly matchedCount: number;
    readonly quarantined: readonly QuarantinedRowEvent[];
  };
  readonly outputRows: readonly TableRow[];
  readonly outputColumns: readonly ColumnName[];
  readonly traces: readonly CellDecisionTrace[];
  readonly laneCounts: {
    readonly lane1Deterministic: number;
    readonly lane2AiGrounded: number;
    readonly lane3Human: number;
  };
  readonly permissionCounts: {
    readonly allow: number;
    readonly review: number;
    readonly block: number;
  };
  readonly tokenTotals: {
    readonly lane1Tokens: number;
    readonly lane2InputTokens: number;
    readonly lane2OutputTokens: number;
    readonly lane2EstimatedUsd: number;
  };
}

export interface CycleHoldoutBreakdown {
  readonly cycleId: CycleId;
  readonly targetColumn: ColumnName;
  readonly family: RuleFamily;
  readonly totalRows: number;
  readonly actionRequiredCount: number;
  readonly automaticAppliedCount: number;
  readonly correctAutomaticCount: number;
  readonly incorrectAutomaticCount: number;
  readonly abstainedCount: number;
  readonly unchangedReferenceCount: number;
  readonly falseChangesOnUnchanged: number;
  readonly criticalViolations: number;
  readonly automaticPrecision: number;
  readonly automationCoverage: number;
  readonly abstentionRate: number;
  readonly falseChangeRate: number;
}

export interface HoldoutMetricsReport {
  readonly recipeId: RecipeId;
  readonly breakdowns: readonly CycleHoldoutBreakdown[];
  readonly overall: {
    readonly automaticPrecision: number;
    readonly automationCoverage: number;
    readonly abstentionRate: number;
    readonly falseChangeRate: number;
    readonly criticalViolations: number;
    readonly deterministicOnlyCoverage: number;
    readonly aiContributionDelta: number;
    readonly estimatedVerificationMinutes: number;
    readonly baselineManualMinutes: number;
    readonly totalModelTokens: number;
    readonly totalModelUsd: number;
  };
}

export interface SqlExportEntry {
  readonly targetColumn: ColumnName;
  readonly supported: boolean;
  readonly sqlExpression?: string;
  readonly unsupportedReason?: string;
}

export interface SqlExportResult {
  readonly recipeId: RecipeId;
  readonly modelSql: string;
  readonly entries: readonly SqlExportEntry[];
}
