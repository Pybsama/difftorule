import { z } from "zod";
import {
  parseBusinessKey,
  parseCandidateId,
  parseColumnName,
  parseCycleId,
  parseEvidenceId,
  parseRecipeId,
  type ClarificationAnswer,
  type EvidenceNote,
  type ExprIR,
  type ExtractionProposal,
  type FrozenRecipe,
  type PredicateIR,
} from "./types.js";

const ColumnNameSchema = z.string().min(1).max(128).transform(parseColumnName);
const BusinessKeySchema = z.string().min(1).max(512).transform(parseBusinessKey);
const CycleIdSchema = z.string().min(1).transform(parseCycleId);
const RecipeIdSchema = z
  .string()
  .regex(/^[a-zA-Z0-9._-]+$/)
  .transform(parseRecipeId);
const EvidenceIdSchema = z.string().min(1).transform(parseEvidenceId);
const CandidateIdSchema = z.string().min(1).transform(parseCandidateId);

export const PredicateIRSchema: z.ZodType<PredicateIR, z.ZodTypeDef, unknown> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("compare_num"),
      column: ColumnNameSchema,
      op: z.enum(["=", "!=", "<", "<=", ">", ">="]),
      threshold: z.number().finite(),
    }),
    z.object({
      kind: z.literal("compare_str"),
      column: ColumnNameSchema,
      op: z.enum(["=", "!="]),
      value: z.string(),
    }),
    z.object({
      kind: z.literal("is_null"),
      column: ColumnNameSchema,
      negated: z.boolean(),
    }),
    z.object({
      kind: z.literal("and"),
      left: PredicateIRSchema,
      right: PredicateIRSchema,
    }),
    z.object({
      kind: z.literal("or"),
      left: PredicateIRSchema,
      right: PredicateIRSchema,
    }),
  ]),
);

export const ExprIRSchema: z.ZodType<ExprIR, z.ZodTypeDef, unknown> = z.lazy(() =>
  z.union([
    z.object({
      kind: z.literal("identity"),
      sourceColumn: ColumnNameSchema,
    }),
    z.object({
      kind: z.literal("literal"),
      value: z.string(),
    }),
    z
      .object({
        kind: z.literal("text_normalize"),
        sourceColumn: ColumnNameSchema,
        trim: z.boolean(),
        casing: z.enum(["none", "upper", "lower"]),
        stripPrefix: z.string().optional(),
        stripSuffix: z.string().optional(),
      })
      .transform((val) => ({
        kind: "text_normalize" as const,
        sourceColumn: val.sourceColumn,
        trim: val.trim,
        casing: val.casing,
        ...(val.stripPrefix !== undefined ? { stripPrefix: val.stripPrefix } : {}),
        ...(val.stripSuffix !== undefined ? { stripSuffix: val.stripSuffix } : {}),
      })),
    z.object({
      kind: z.literal("mapping"),
      sourceColumn: ColumnNameSchema,
      entries: z.record(z.string(), z.string()),
      onUnmapped: z.enum(["abstain", "copy"]),
    }),
    z
      .object({
        kind: z.literal("numeric_op"),
        leftColumn: ColumnNameSchema,
        op: z.enum(["add", "sub", "mul"]),
        operand: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("constant"), value: z.number().finite() }),
          z.object({ kind: z.literal("column"), column: ColumnNameSchema }),
        ]),
        precision: z.number().int().min(0).max(8).optional(),
      })
      .transform((val) => ({
        kind: "numeric_op" as const,
        leftColumn: val.leftColumn,
        op: val.op,
        operand: val.operand,
        ...(val.precision !== undefined ? { precision: val.precision } : {}),
      })),
    z.object({
      kind: z.literal("date_offset"),
      sourceColumn: ColumnNameSchema,
      offsetDays: z.number().int().min(-3650).max(3650),
    }),
    z.object({
      kind: z.literal("date_diff_days"),
      endColumn: ColumnNameSchema,
      startColumn: ColumnNameSchema,
    }),
    z.object({
      kind: z.literal("conditional"),
      predicate: PredicateIRSchema,
      thenExpr: ExprIRSchema,
      elseExpr: ExprIRSchema,
    }),
    z.object({
      kind: z.literal("tiered_conditional"),
      branches: z.array(
        z.object({
          predicate: PredicateIRSchema,
          expr: ExprIRSchema,
        }),
      ),
      elseExpr: ExprIRSchema,
    }),
    z.object({
      kind: z.literal("dependency_ref"),
      targetColumn: ColumnNameSchema,
    }),
    z
      .object({
        kind: z.literal("evidence_extract"),
        field: z.enum(["delivery_date", "credit_amount", "status_token"]),
        expectedTotalColumn: ColumnNameSchema.optional(),
      })
      .transform((val) => ({
        kind: "evidence_extract" as const,
        field: val.field,
        ...(val.expectedTotalColumn !== undefined
          ? { expectedTotalColumn: val.expectedTotalColumn }
          : {}),
      })),
    z.object({
      kind: z.literal("abstain"),
      reason: z.string().min(1),
    }),
  ]),
);

export const EvidenceNoteSchema: z.ZodType<EvidenceNote, z.ZodTypeDef, unknown> = z.object({
  evidenceId: EvidenceIdSchema,
  businessKey: BusinessKeySchema,
  timestamp: z.string().min(1),
  source: z.string().min(1),
  text: z.string().min(1),
});

export const ExtractionProposalSchema: z.ZodType<ExtractionProposal, z.ZodTypeDef, unknown> = z
  .object({
    evidenceId: EvidenceIdSchema,
    businessKey: BusinessKeySchema,
    mode: z.enum(["live_llm", "recorded"]),
    proposedValues: z.record(z.string(), z.string()),
    quotedSpan: z.string(),
    extractedQuantities: z.array(z.number().finite()).optional(),
    expectedTotalQuantity: z.number().finite().optional(),
    conflictingEvidenceIds: z.array(EvidenceIdSchema).optional(),
    abstained: z.boolean(),
    reason: z.string(),
    tokenUsage: z
      .object({
        inputTokens: z.number().int().nonnegative(),
        outputTokens: z.number().int().nonnegative(),
        estimatedUsd: z.number().nonnegative(),
      })
      .optional(),
  })
  .transform((val) => ({
    evidenceId: val.evidenceId,
    businessKey: val.businessKey,
    mode: val.mode,
    proposedValues: val.proposedValues,
    quotedSpan: val.quotedSpan,
    abstained: val.abstained,
    reason: val.reason,
    ...(val.extractedQuantities !== undefined ? { extractedQuantities: val.extractedQuantities } : {}),
    ...(val.expectedTotalQuantity !== undefined ? { expectedTotalQuantity: val.expectedTotalQuantity } : {}),
    ...(val.conflictingEvidenceIds !== undefined ? { conflictingEvidenceIds: val.conflictingEvidenceIds } : {}),
    ...(val.tokenUsage !== undefined ? { tokenUsage: val.tokenUsage } : {}),
  }));

export const ClarificationAnswerSchema: z.ZodType<ClarificationAnswer, z.ZodTypeDef, unknown> =
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("value"), value: z.string() }),
    z.object({ kind: z.literal("unknown") }),
  ]);

export const FrozenRecipeSchema: z.ZodType<FrozenRecipe, z.ZodTypeDef, unknown> = z.object({
  kind: z.literal("frozen_recipe_v1"),
  recipeId: RecipeIdSchema,
  createdAt: z.string().min(1),
  keyColumns: z.tuple([ColumnNameSchema]).rest(ColumnNameSchema),
  predictorColumns: z.array(ColumnNameSchema),
  columnPolicies: z.array(
    z
      .object({
        targetColumn: ColumnNameSchema,
        dependencyOrder: z.number().int().nonnegative(),
        dependsOn: z.array(ColumnNameSchema),
        expr: ExprIRSchema,
        readableFormula: z.string().min(1),
        family: z.enum([
          "identity",
          "text",
          "mapping",
          "numeric",
          "date",
          "conditional",
          "tiered",
          "evidence",
        ]),
        preferredLane: z.enum(["lane1_deterministic", "lane2_ai_grounded", "lane3_human"]),
        humanApprovedAutoApply: z.boolean(),
        approvedCandidateId: CandidateIdSchema.optional(),
        datedExceptions: z.array(
          z.object({
            cycleId: CycleIdSchema,
            key: BusinessKeySchema,
            targetColumn: ColumnNameSchema,
            value: z.string(),
            classification: z.enum([
              "mistake",
              "dated_exception",
              "recurring_policy",
              "unresolved",
            ]),
          }),
        ),
      })
      .transform((p) => ({
        targetColumn: p.targetColumn,
        dependencyOrder: p.dependencyOrder,
        dependsOn: p.dependsOn,
        expr: p.expr,
        readableFormula: p.readableFormula,
        family: p.family,
        preferredLane: p.preferredLane,
        humanApprovedAutoApply: p.humanApprovedAutoApply,
        datedExceptions: p.datedExceptions,
        ...(p.approvedCandidateId !== undefined ? { approvedCandidateId: p.approvedCandidateId } : {}),
      })),
  ),
});

export function parseFrozenRecipe(input: unknown): FrozenRecipe {
  return FrozenRecipeSchema.parse(input);
}

export function parseExtractionProposal(input: unknown): ExtractionProposal {
  return ExtractionProposalSchema.parse(input);
}
