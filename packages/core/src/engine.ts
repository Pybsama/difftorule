import { alignTables } from "./align.js";
import { diffAlignedPairs } from "./diff.js";
import { validateSelectionContract } from "./ingest.js";
import { evaluateExpr, parseStrictNumber } from "./ir.js";
import { evaluatePermissionGate, sortColumnPoliciesTopological } from "./lanes.js";
import {
  verifyExtractionProposal,
  type EvidenceExtractor,
  type VerifiedExtractionResult,
} from "./llm-adapter.js";
import { parseFrozenRecipe } from "./schemas.js";
import { synthesizeCandidatesForTarget } from "./synthesize.js";
import {
  encodeCompositeKey,
  parseBusinessKey,
  parseEvidenceId,
  parseRecipeId,
  type AlignmentResult,
  type ApprovedColumnPolicy,
  type BusinessKey,
  type CandidateRule,
  type CellDecisionTrace,
  type ColumnName,
  type DatedExceptionRecord,
  type EvidenceNote,
  type ExprIR,
  type FrozenRecipe,
  type LaneKind,
  type MatchedRowPair,
  type NextCycleExecutionResult,
  type PredicateIR,
  type QuarantinedRowEvent,
  type RowDiff,
  type TableData,
  type TableRow,
  type TargetSynthesisReport,
} from "./types.js";

export interface TrainCycleInput {
  readonly cycleId: string;
  readonly rawTable: TableData;
  readonly finalTable: TableData;
}

export interface DiscoveryPipelineOptions {
  readonly keyColumns: readonly string[];
  readonly predictorColumns: readonly string[];
  readonly targetColumns: readonly string[];
  readonly trainCycles: readonly TrainCycleInput[];
  readonly candidateLimit?: number;
}

export interface DiscoveryPipelineResult {
  readonly keyColumns: readonly [ColumnName, ...ColumnName[]];
  readonly predictorColumns: readonly ColumnName[];
  readonly targetColumns: readonly ColumnName[];
  readonly alignments: readonly AlignmentResult[];
  readonly pairs: readonly MatchedRowPair[];
  readonly diffs: readonly RowDiff[];
  readonly reports: Readonly<Record<string, TargetSynthesisReport>>;
  readonly orderedReports: readonly TargetSynthesisReport[];
}

function collectExprColumnRefs(expr: ExprIR, out: Set<ColumnName>): void {
  const visitPred = (p: PredicateIR): void => {
    switch (p.kind) {
      case "compare_num":
      case "compare_str":
      case "is_null":
        out.add(p.column);
        return;
      case "and":
      case "or":
        visitPred(p.left);
        visitPred(p.right);
        return;
      default: {
        const _exhaustive: never = p;
        return _exhaustive;
      }
    }
  };

  switch (expr.kind) {
    case "identity":
    case "text_normalize":
    case "mapping":
    case "date_offset":
      out.add(expr.sourceColumn);
      return;
    case "literal":
    case "abstain":
      return;
    case "numeric_op":
      out.add(expr.leftColumn);
      if (expr.operand.kind === "column") out.add(expr.operand.column);
      return;
    case "date_diff_days":
      out.add(expr.endColumn);
      out.add(expr.startColumn);
      return;
    case "conditional":
      visitPred(expr.predicate);
      collectExprColumnRefs(expr.thenExpr, out);
      collectExprColumnRefs(expr.elseExpr, out);
      return;
    case "tiered_conditional":
      for (const b of expr.branches) {
        visitPred(b.predicate);
        collectExprColumnRefs(b.expr, out);
      }
      collectExprColumnRefs(expr.elseExpr, out);
      return;
    case "dependency_ref":
      out.add(expr.targetColumn);
      return;
    case "evidence_extract":
      if (expr.expectedTotalColumn !== undefined) out.add(expr.expectedTotalColumn);
      return;
    default: {
      const _exhaustive: never = expr;
      return _exhaustive;
    }
  }
}

export function runDiscoveryPipeline(
  options: DiscoveryPipelineOptions,
): DiscoveryPipelineResult {
  const firstCycle = options.trainCycles[0];
  if (firstCycle === undefined) {
    throw new Error("At least one training cycle is required for discovery");
  }

  const selection = validateSelectionContract({
    table: firstCycle.finalTable,
    keyColumns: options.keyColumns,
    targetColumns: options.targetColumns,
    predictorColumns: options.predictorColumns,
  });

  const alignments: AlignmentResult[] = [];
  const pairs: MatchedRowPair[] = [];
  const diffs: RowDiff[] = [];

  for (const cycle of options.trainCycles) {
    const aligned = alignTables({
      rawTable: cycle.rawTable,
      finalTable: cycle.finalTable,
      keyColumns: selection.keys,
    });
    alignments.push(aligned);
    for (const pair of aligned.matched) {
      pairs.push(pair);
    }
    const cycleDiffs = diffAlignedPairs({
      aligned,
      targetColumns: selection.targets,
    });
    for (const d of cycleDiffs) {
      diffs.push(d);
    }
  }

  const resolvedPredictorRows: Record<string, string>[] = pairs.map(() => ({}));
  const predictorSet = new Set<ColumnName>(selection.predictors);
  const reports: Record<string, TargetSynthesisReport> = {};
  const orderedReports: TargetSynthesisReport[] = [];

  for (const targetColumn of selection.targets) {
    const report = synthesizeCandidatesForTarget({
      pairs,
      diffs: diffs.filter((d) => d.targetColumn === targetColumn),
      targetColumn,
      predictorColumns: selection.predictors,
      resolvedPredictorRows,
      ...(options.candidateLimit !== undefined ? { candidateLimit: options.candidateLimit } : {}),
    });

    reports[targetColumn] = report;
    orderedReports.push(report);

    const best = report.candidates[0];
    if (best !== undefined && predictorSet.has(targetColumn)) {
      for (let i = 0; i < pairs.length; i += 1) {
        const pair = pairs[i];
        const rowResolved = resolvedPredictorRows[i];
        if (pair === undefined || rowResolved === undefined) continue;
        const outcome = evaluateExpr(best.expr, {
          row: pair.rawRow,
          resolvedColumns: rowResolved,
        });
        if (outcome.kind === "value") {
          rowResolved[targetColumn] = outcome.value;
        }
      }
    }
  }

  return {
    keyColumns: selection.keys,
    predictorColumns: selection.predictors,
    targetColumns: selection.targets,
    alignments,
    pairs,
    diffs,
    reports,
    orderedReports,
  };
}

export function buildPolicyFromCandidate(options: {
  readonly candidate: CandidateRule;
  readonly allTargetColumns: readonly ColumnName[];
  readonly dependencyOrder: number;
  readonly preferredLane?: LaneKind;
  readonly humanApprovedAutoApply: boolean;
  readonly datedExceptions?: readonly DatedExceptionRecord[];
}): ApprovedColumnPolicy {
  const {
    candidate,
    allTargetColumns,
    dependencyOrder,
    preferredLane = "lane1_deterministic",
    humanApprovedAutoApply,
    datedExceptions = [],
  } = options;

  const targetSet = new Set<ColumnName>(allTargetColumns);
  const exprRefs = new Set<ColumnName>();
  collectExprColumnRefs(candidate.expr, exprRefs);

  const dependsOn: ColumnName[] = [];
  for (const ref of exprRefs) {
    if (ref !== candidate.targetColumn && targetSet.has(ref)) {
      dependsOn.push(ref);
    }
  }

  return {
    targetColumn: candidate.targetColumn,
    dependencyOrder,
    dependsOn,
    expr: candidate.expr,
    readableFormula: candidate.readableFormula,
    family: candidate.family,
    preferredLane,
    humanApprovedAutoApply,
    approvedCandidateId: candidate.id,
    datedExceptions,
  };
}

export function buildFrozenRecipe(options: {
  readonly recipeId: string;
  readonly createdAt?: string;
  readonly keyColumns: readonly [ColumnName, ...ColumnName[]];
  readonly predictorColumns: readonly ColumnName[];
  readonly policies: readonly ApprovedColumnPolicy[];
}): FrozenRecipe {
  const recipeId = parseRecipeId(options.recipeId);
  const sortedPolicies = sortColumnPoliciesTopological(options.policies);
  const normalizedPolicies = sortedPolicies.map((p, idx) => ({
    ...p,
    dependencyOrder: idx,
  }));

  return parseFrozenRecipe({
    kind: "frozen_recipe_v1",
    recipeId,
    createdAt: options.createdAt ?? new Date().toISOString(),
    keyColumns: options.keyColumns,
    predictorColumns: options.predictorColumns,
    columnPolicies: normalizedPolicies,
  });
}

function shouldApplyExtractionToPolicy(
  policy: ApprovedColumnPolicy,
  verifiedResult: VerifiedExtractionResult,
): boolean {
  if (policy.preferredLane === "lane2_ai_grounded" || policy.expr.kind === "evidence_extract") {
    return true;
  }
  if (
    Object.prototype.hasOwnProperty.call(
      verifiedResult.proposal.proposedValues,
      policy.targetColumn,
    )
  ) {
    return true;
  }
  if (!verifiedResult.verified || verifiedResult.proposal.abstained) {
    return policy.family !== "text" && policy.family !== "identity";
  }
  return false;
}

export async function executeNextCycle(options: {
  readonly recipe: FrozenRecipe;
  readonly rawTable: TableData;
  readonly notes?: readonly EvidenceNote[];
  readonly extractor?: EvidenceExtractor;
}): Promise<NextCycleExecutionResult> {
  const { recipe, rawTable, notes = [], extractor } = options;
  const sortedPolicies = sortColumnPoliciesTopological(recipe.columnPolicies);
  const targetColumnSet = new Set<ColumnName>(sortedPolicies.map((p) => p.targetColumn));

  // Verify key columns exist
  const rawColSet = new Set<ColumnName>(rawTable.columns);
  for (const k of recipe.keyColumns) {
    if (!rawColSet.has(k)) {
      throw new Error(`Key column "${k}" missing from raw table "${rawTable.cycleId}"`);
    }
  }

  // Group notes by business key
  const notesByKey = new Map<BusinessKey, EvidenceNote[]>();
  for (const note of notes) {
    const existing = notesByKey.get(note.businessKey);
    if (existing !== undefined) {
      existing.push(note);
    } else {
      notesByKey.set(note.businessKey, [note]);
    }
  }

  // Index rows by key to detect duplicate/missing keys
  const quarantined: QuarantinedRowEvent[] = [];
  const rowsByKey = new Map<BusinessKey, TableRow[]>();
  const rowKeyByIndex = new Map<number, BusinessKey | null>();

  for (const row of rawTable.rows) {
    const parts = recipe.keyColumns.map((c) => row.cells[c] ?? "");
    const hasEmpty = parts.some((p) => p.trim().length === 0);
    const key = hasEmpty ? null : encodeCompositeKey(parts);
    rowKeyByIndex.set(row.rowIndex, key);

    if (key === null) {
      quarantined.push({
        kind: "missing_key",
        cycleId: rawTable.cycleId,
        side: "raw",
        rowIndex: row.rowIndex,
        row,
        reason: `Missing or empty key in raw row ${row.rowIndex}`,
      });
      continue;
    }

    const existing = rowsByKey.get(key);
    if (existing !== undefined) {
      existing.push(row);
    } else {
      rowsByKey.set(key, [row]);
    }
  }

  const duplicateKeys = new Set<BusinessKey>();
  for (const [key, rows] of rowsByKey.entries()) {
    if (rows.length > 1) {
      duplicateKeys.add(key);
      quarantined.push({
        kind: "duplicate_key",
        cycleId: rawTable.cycleId,
        key,
        rawRows: rows,
        finalRows: [],
        reason: `Duplicate business key "${key}" (${rows.length} rows); entire group quarantined.`,
      });
    }
  }

  const traces: CellDecisionTrace[] = [];
  const outputRows: TableRow[] = [];

  let lane1Deterministic = 0;
  let lane2AiGrounded = 0;
  let lane3Human = 0;
  let allow = 0;
  let review = 0;
  let block = 0;
  let lane2InputTokens = 0;
  let lane2OutputTokens = 0;
  let lane2EstimatedUsd = 0;

  const recordTrace = (trace: CellDecisionTrace): void => {
    traces.push(trace);
    if (trace.lane === "lane1_deterministic") lane1Deterministic += 1;
    else if (trace.lane === "lane2_ai_grounded") lane2AiGrounded += 1;
    else lane3Human += 1;

    if (trace.permission === "ALLOW") allow += 1;
    else if (trace.permission === "REVIEW") review += 1;
    else block += 1;
  };

  let matchedCount = 0;

  for (const row of rawTable.rows) {
    const key = rowKeyByIndex.get(row.rowIndex) ?? null;
    const isMissingKey = key === null;
    const isDuplicateKey = key !== null && duplicateKeys.has(key);

    if (isMissingKey || isDuplicateKey) {
      const syntheticKey =
        key ??
        encodeCompositeKey([`__missing_${row.rowIndex}`]) ??
        parseBusinessKey(`__missing_${row.rowIndex}`);
      for (const policy of sortedPolicies) {
        const trace = evaluatePermissionGate({
          cycleId: rawTable.cycleId,
          key: syntheticKey,
          policy,
          isDuplicateKey,
          isMissingKey,
          epistemicTag: rawTable.epistemicTag,
        });
        recordTrace({
          ...trace,
          beforeValue: row.cells[policy.targetColumn] ?? "",
        });
      }
      outputRows.push({ rowIndex: row.rowIndex, cells: { ...row.cells } });
      continue;
    }

    matchedCount += 1;
    const keyNotes = notesByKey.get(key) ?? [];
    let verifiedExtraction: VerifiedExtractionResult | undefined = undefined;

    if (keyNotes.length > 0) {
      if (extractor !== undefined) {
        const expectedQty = parseStrictNumber(
          row.cells["ordered_qty"] ?? row.cells["gross_amount"],
        );
        const proposal = await extractor.extract({
          businessKey: key,
          targetColumns: sortedPolicies.map((p) => p.targetColumn),
          row,
          notes: keyNotes,
          ...(expectedQty !== null ? { expectedTotalQuantity: expectedQty } : {}),
        });
        if (proposal.tokenUsage !== undefined) {
          lane2InputTokens += proposal.tokenUsage.inputTokens;
          lane2OutputTokens += proposal.tokenUsage.outputTokens;
          lane2EstimatedUsd += proposal.tokenUsage.estimatedUsd;
        }
        verifiedExtraction = verifyExtractionProposal({
          proposal,
          notes: keyNotes,
          row,
        });
      } else {
        const firstNote = keyNotes[0];
        verifiedExtraction = {
          verified: false,
          proposal: {
            evidenceId: firstNote?.evidenceId ?? parseEvidenceId(`NOTE-${key}`),
            businessKey: key,
            mode: "recorded",
            proposedValues: {},
            quotedSpan: firstNote?.text ?? "",
            abstained: true,
            reason: `Evidence notes exist for "${key}" but no extractor was supplied.`,
          },
          reason: `Evidence notes exist for "${key}" but no extractor was supplied.`,
        };
      }
    }

    const resolvedColumns: Record<string, string> = {};
    const unresolvedTargets = new Set<ColumnName>();
    const nextCells: Record<string, string> = { ...row.cells };

    for (const policy of sortedPolicies) {
      const exprRefs = new Set<ColumnName>();
      collectExprColumnRefs(policy.expr, exprRefs);
      const allDeps = new Set<ColumnName>([
        ...policy.dependsOn,
        ...[...exprRefs].filter((c) => c !== policy.targetColumn && targetColumnSet.has(c)),
      ]);
      const upstreamUnresolvedColumns = [...allDeps].filter((d) =>
        unresolvedTargets.has(d),
      );

      const useExtraction =
        verifiedExtraction !== undefined &&
        shouldApplyExtractionToPolicy(policy, verifiedExtraction);

      const deterministicOutcome = evaluateExpr(policy.expr, {
        row,
        resolvedColumns,
        ...(verifiedExtraction?.verified
          ? { extractedFieldValues: verifiedExtraction.proposal.proposedValues }
          : {}),
      });

      const rawTrace = evaluatePermissionGate({
        cycleId: rawTable.cycleId,
        key,
        policy,
        upstreamUnresolvedColumns,
        deterministicOutcome,
        ...(useExtraction && verifiedExtraction !== undefined
          ? { extractionProposal: verifiedExtraction }
          : {}),
        epistemicTag: rawTable.epistemicTag,
      });

      const trace: CellDecisionTrace = {
        ...rawTrace,
        beforeValue: row.cells[policy.targetColumn] ?? "",
      };
      recordTrace(trace);

      if (trace.permission === "ALLOW" && trace.proposedValue !== null) {
        resolvedColumns[policy.targetColumn] = trace.proposedValue;
        nextCells[policy.targetColumn] = trace.proposedValue;
      } else {
        unresolvedTargets.add(policy.targetColumn);
      }
    }

    outputRows.push({ rowIndex: row.rowIndex, cells: nextCells });
  }

  const outputColumns: ColumnName[] = [...rawTable.columns];
  const outputColSet = new Set<ColumnName>(outputColumns);
  for (const policy of sortedPolicies) {
    if (!outputColSet.has(policy.targetColumn)) {
      outputColSet.add(policy.targetColumn);
      outputColumns.push(policy.targetColumn);
    }
  }

  return {
    cycleId: rawTable.cycleId,
    alignment: {
      matchedCount,
      quarantined,
    },
    outputRows,
    outputColumns,
    traces,
    laneCounts: {
      lane1Deterministic,
      lane2AiGrounded,
      lane3Human,
    },
    permissionCounts: {
      allow,
      review,
      block,
    },
    tokenTotals: {
      lane1Tokens: 0,
      lane2InputTokens,
      lane2OutputTokens,
      lane2EstimatedUsd: Number(lane2EstimatedUsd.toFixed(6)),
    },
  };
}
