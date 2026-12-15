import {
  OpenAICompatibleExtractor,
  RecordedEvidenceExtractor,
  type ApprovedColumnPolicy,
  type ColumnName,
  type EvidenceExtractor,
  type ExprIR,
  type FrozenRecipe,
} from "@difftorule/core";

export type ExtractorMode = "live_llm" | "recorded" | "none";

export function resolveExtractorFromFlags(options: {
  readonly llmUrl?: string | undefined;
  readonly llmModel?: string | undefined;
  readonly llmKeyEnv?: string | undefined;
  readonly recordedDemo: boolean;
}): {
  readonly extractor: EvidenceExtractor | undefined;
  readonly extractorMode: ExtractorMode;
} {
  const { llmUrl, llmModel, llmKeyEnv, recordedDemo } = options;

  if (llmUrl !== undefined || llmModel !== undefined) {
    if (llmUrl === undefined || llmModel === undefined) {
      throw new Error(
        "Both --llm-url and --llm-model must be provided together to enable live LLM extraction.",
      );
    }
    const envVarName = llmKeyEnv?.trim() || "OPENAI_API_KEY";
    const apiKey = process.env[envVarName];
    if (apiKey === undefined || apiKey.trim().length === 0) {
      throw new Error(
        `Environment variable "${envVarName}" is missing or empty; refusing to proceed without a live API key.`,
      );
    }
    return {
      extractor: new OpenAICompatibleExtractor({
        endpointUrl: llmUrl,
        apiKey,
        model: llmModel,
      }),
      extractorMode: "live_llm",
    };
  }

  if (recordedDemo) {
    return {
      extractor: new RecordedEvidenceExtractor(),
      extractorMode: "recorded",
    };
  }

  return {
    extractor: undefined,
    extractorMode: "none",
  };
}

export function buildHumanEscalationPolicy(options: {
  readonly targetColumn: ColumnName;
  readonly dependencyOrder: number;
  readonly reason: string;
  readonly existingPolicy?: ApprovedColumnPolicy;
}): ApprovedColumnPolicy {
  const abstainExpr: ExprIR = {
    kind: "abstain",
    reason: options.reason,
  };
  return {
    targetColumn: options.targetColumn,
    dependencyOrder: options.dependencyOrder,
    dependsOn: [],
    expr: abstainExpr,
    readableFormula: "ABSTAIN (human review)",
    family: options.existingPolicy?.family ?? "identity",
    preferredLane: "lane3_human",
    humanApprovedAutoApply: false,
    datedExceptions: options.existingPolicy?.datedExceptions ?? [],
  };
}

export function parseCsvKeyList(raw: string): string[] {
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) {
    throw new Error("At least one column name is required");
  }
  return parts;
}

export function inferPredictorColumns(options: {
  readonly rawColumns: readonly ColumnName[];
  readonly finalColumns: readonly ColumnName[];
  readonly keyColumns: readonly string[];
  readonly maxPredictors: number;
}): ColumnName[] {
  const keySet = new Set<string>(options.keyColumns);
  const finalSet = new Set<ColumnName>(options.finalColumns);
  return options.rawColumns
    .filter((col) => !keySet.has(col) && finalSet.has(col))
    .slice(0, options.maxPredictors);
}

export function findPolicyByTarget(
  recipe: FrozenRecipe,
  targetColumn: ColumnName,
): ApprovedColumnPolicy | undefined {
  return recipe.columnPolicies.find((p) => p.targetColumn === targetColumn);
}
