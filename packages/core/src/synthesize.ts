import {
  evaluateExpr,
  formatExpr,
  parseIsoDateUtcMs,
  parseStrictNumber,
} from "./ir.js";
import {
  INPUT_LIMITS,
  parseCandidateId,
  type CandidateId,
  type CandidateRule,
  type ColumnName,
  type ExprIR,
  type MatchedRowPair,
  type PredicateIR,
  type RowDiff,
  type RuleFamily,
  type TargetSynthesisReport,
} from "./types.js";
import {
  analyzeSingleRowFlipSensitivity,
  generateDistinguishingQuestion,
  groupByEquivalence,
} from "./ambiguity.js";

export interface SynthesizeTargetOptions {
  readonly pairs: readonly MatchedRowPair[];
  readonly diffs: readonly RowDiff[];
  readonly targetColumn: ColumnName;
  readonly predictorColumns: readonly ColumnName[];
  readonly candidateLimit?: number;
  readonly resolvedPredictorRows?: readonly Readonly<Record<string, string>>[];
}

export interface CoreSynthesisResult {
  readonly predicatesScanned: number;
  readonly programsEvaluated: number;
  readonly searchTruncated: boolean;
  readonly truncationReasons: readonly string[];
  readonly perfectRulesCount: number;
  readonly nearOptimalRulesCount: number;
  readonly candidates: readonly CandidateRule[];
  readonly bestErrors: number;
}

interface AtomicPredicateEntry {
  readonly predicate: PredicateIR;
  readonly complexity: number;
  readonly bools: readonly (boolean | null)[];
  readonly bestErrors: number;
  readonly bestThenValue: string;
  readonly bestElseValue: string;
}

function getRowCell(
  pair: MatchedRowPair,
  rowIdx: number,
  column: ColumnName,
  resolvedPredictorRows?: readonly Readonly<Record<string, string>>[],
): string | undefined {
  const resolved = resolvedPredictorRows?.[rowIdx];
  if (resolved !== undefined && Object.prototype.hasOwnProperty.call(resolved, column)) {
    return resolved[column];
  }
  if (Object.prototype.hasOwnProperty.call(pair.rawRow.cells, column)) {
    return pair.rawRow.cells[column];
  }
  return undefined;
}

function computeExprComplexity(expr: ExprIR): number {
  switch (expr.kind) {
    case "identity":
    case "literal":
    case "text_normalize":
      return 1;
    case "mapping":
    case "numeric_op":
    case "date_offset":
    case "date_diff_days":
    case "dependency_ref":
    case "evidence_extract":
    case "abstain":
      return 2;
    case "conditional":
      return (
        1 +
        computePredicateComplexity(expr.predicate) +
        Math.max(0, computeExprComplexity(expr.thenExpr) - 1) +
        Math.max(0, computeExprComplexity(expr.elseExpr) - 1)
      );
    case "tiered_conditional": {
      let total = 1;
      for (const b of expr.branches) {
        total += computePredicateComplexity(b.predicate);
      }
      return total;
    }
    default: {
      const _exhaustive: never = expr;
      return _exhaustive;
    }
  }
}

function computePredicateComplexity(p: PredicateIR): number {
  switch (p.kind) {
    case "compare_num":
    case "compare_str":
    case "is_null":
      return 1;
    case "and":
    case "or":
      return 1 + computePredicateComplexity(p.left) + computePredicateComplexity(p.right);
    default: {
      const _exhaustive: never = p;
      return _exhaustive;
    }
  }
}

function evaluateCandidateOnTraining(
  expr: ExprIR,
  pairs: readonly MatchedRowPair[],
  expectedOutputs: readonly string[],
  resolvedPredictorRows?: readonly Readonly<Record<string, string>>[],
): { readonly predictions: readonly string[]; readonly trainErrors: number } {
  const predictions: string[] = [];
  let trainErrors = 0;

  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i];
    if (pair === undefined) continue;
    const resolvedColumns = resolvedPredictorRows?.[i] ?? {};
    const outcome = evaluateExpr(expr, { row: pair.rawRow, resolvedColumns });
    const predicted = outcome.kind === "value" ? outcome.value : "__ABSTAIN__";
    predictions.push(predicted);
    if (predicted !== expectedOutputs[i]) {
      trainErrors += 1;
    }
  }

  return { predictions, trainErrors };
}

function inferBinaryClassPolarity(
  distinctTargets: readonly [string, string],
  pairs: readonly MatchedRowPair[],
  expectedOutputs: readonly string[],
  numericCols: readonly ColumnName[],
  diffs: readonly RowDiff[],
  resolvedPredictorRows?: readonly Readonly<Record<string, string>>[],
): { readonly triggerClass: string; readonly baselineClass: string } {
  const [c0, c1] = distinctTargets;

  if (numericCols.length > 0 && pairs.length > 0) {
    let minScore = Number.POSITIVE_INFINITY;
    let minRowIdx = 0;
    for (let i = 0; i < pairs.length; i += 1) {
      const pair = pairs[i];
      if (pair === undefined) continue;
      let sum = 0;
      let validCount = 0;
      for (const col of numericCols) {
        const n = parseStrictNumber(getRowCell(pair, i, col, resolvedPredictorRows));
        if (n !== null) {
          sum += n;
          validCount += 1;
        }
      }
      if (validCount > 0 && sum < minScore) {
        minScore = sum;
        minRowIdx = i;
      }
    }
    const minRowLabel = expectedOutputs[minRowIdx];
    if (minRowLabel === c0) {
      return { triggerClass: c1, baselineClass: c0 };
    }
    if (minRowLabel === c1) {
      return { triggerClass: c0, baselineClass: c1 };
    }
  }

  const unchangedCounts = new Map<string, number>([
    [c0, 0],
    [c1, 0],
  ]);
  for (const d of diffs) {
    if (!d.changed && (d.afterValue === c0 || d.afterValue === c1)) {
      unchangedCounts.set(d.afterValue, (unchangedCounts.get(d.afterValue) ?? 0) + 1);
    }
  }
  const u0 = unchangedCounts.get(c0) ?? 0;
  const u1 = unchangedCounts.get(c1) ?? 0;
  if (u0 !== u1) {
    return u0 > u1
      ? { triggerClass: c1, baselineClass: c0 }
      : { triggerClass: c0, baselineClass: c1 };
  }

  return { triggerClass: c1, baselineClass: c0 };
}

function buildNumericThresholds(
  values: readonly number[],
  maxThresholds: number,
): { readonly thresholds: readonly number[]; readonly truncated: boolean; readonly reason?: string } {
  if (values.length === 0) {
    return { thresholds: [], truncated: false };
  }

  let maxVal = Number.NEGATIVE_INFINITY;
  let allNonNegativeInts = true;
  for (const v of values) {
    if (v > maxVal) maxVal = v;
    if (!Number.isInteger(v) || v < 0) {
      allNonNegativeInts = false;
    }
  }

  if (allNonNegativeInts && maxVal + 2 <= maxThresholds) {
    const thresholds: number[] = [];
    const upper = Math.floor(maxVal) + 1;
    for (let t = 0; t <= upper; t += 1) {
      thresholds.push(t);
    }
    return { thresholds, truncated: false };
  }

  const uniqueSorted = [...new Set(values)].sort((a, b) => a - b);
  const thresholdSet = new Set<number>();

  const addThreshold = (t: number): void => {
    if (Number.isFinite(t) && thresholdSet.size < maxThresholds) {
      thresholdSet.add(t);
    }
  };

  for (let i = 0; i < uniqueSorted.length; i += 1) {
    const v = uniqueSorted[i];
    if (v === undefined) continue;
    addThreshold(v);
    if (i + 1 < uniqueSorted.length) {
      const next = uniqueSorted[i + 1];
      if (next !== undefined) {
        const mid = (v + next) / 2;
        addThreshold(mid);
        if (Number.isInteger(mid)) {
          addThreshold(mid);
        } else {
          addThreshold(Math.round(mid));
        }
      }
    }
    if (Number.isInteger(v)) {
      if (v > 0) addThreshold(v - 1);
      addThreshold(v + 1);
    }
  }

  for (let t = 0; thresholdSet.size < maxThresholds && t <= Math.min(maxVal + 1, maxThresholds); t += 1) {
    addThreshold(t);
  }

  const sortedThresholds = [...thresholdSet].sort((a, b) => a - b);
  return {
    thresholds: sortedThresholds,
    truncated: true,
    reason: `Threshold scan exceeded ${maxThresholds} integer steps (max=${maxVal}); sampled observed values and midpoints.`,
  };
}

function inferClassMeanOrder(
  distinctTargets: readonly string[],
  col: ColumnName,
  pairs: readonly MatchedRowPair[],
  expectedOutputs: readonly string[],
  resolvedPredictorRows?: readonly Readonly<Record<string, string>>[],
): readonly string[] | null {
  const sums = new Map<string, { total: number; count: number }>();
  for (const label of distinctTargets) {
    sums.set(label, { total: 0, count: 0 });
  }

  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i];
    const target = expectedOutputs[i];
    if (pair === undefined || target === undefined) continue;
    const val = parseStrictNumber(getRowCell(pair, i, col, resolvedPredictorRows));
    if (val === null) return null;
    const bucket = sums.get(target);
    if (bucket !== undefined) {
      bucket.total += val;
      bucket.count += 1;
    }
  }

  const ordered = [...distinctTargets]
    .map((label) => {
      const b = sums.get(label);
      const mean = b !== undefined && b.count > 0 ? b.total / b.count : 0;
      return { label, mean };
    })
    .sort((a, b) => a.mean - b.mean);

  return ordered.map((x) => x.label);
}

export function synthesizeCore(
  options: SynthesizeTargetOptions,
): CoreSynthesisResult {
  const { pairs, diffs, targetColumn, predictorColumns, resolvedPredictorRows } = options;
  const candidateLimit = Math.min(
    options.candidateLimit ?? INPUT_LIMITS.MAX_CANDIDATES_PER_TARGET,
    INPUT_LIMITS.MAX_CANDIDATES_PER_TARGET,
  );

  if (pairs.length === 0) {
    return {
      predicatesScanned: 0,
      programsEvaluated: 0,
      searchTruncated: false,
      truncationReasons: [],
      perfectRulesCount: 0,
      nearOptimalRulesCount: 0,
      candidates: [],
      bestErrors: 0,
    };
  }

  const expectedOutputs = pairs.map((p) => p.finalRow.cells[targetColumn] ?? "");
  const distinctTargets: string[] = [];
  const seenTargets = new Set<string>();
  for (const out of expectedOutputs) {
    if (!seenTargets.has(out)) {
      seenTargets.add(out);
      distinctTargets.push(out);
    }
  }

  const allColumnsToNormalize: ColumnName[] = [];
  const seenNormCols = new Set<ColumnName>();
  for (const col of [targetColumn, ...predictorColumns]) {
    if (!seenNormCols.has(col)) {
      seenNormCols.add(col);
      allColumnsToNormalize.push(col);
    }
  }

  const numericPredictors: ColumnName[] = [];
  const datePredictors: ColumnName[] = [];
  const discretePredictors: ColumnName[] = [];

  for (const col of predictorColumns) {
    let anyNonEmpty = false;
    let allNumeric = true;
    let allDate = true;
    const distinctVals = new Set<string>();

    for (let i = 0; i < pairs.length; i += 1) {
      const pair = pairs[i];
      if (pair === undefined) continue;
      const cell = getRowCell(pair, i, col, resolvedPredictorRows);
      if (cell !== undefined && cell.trim().length > 0) {
        anyNonEmpty = true;
        distinctVals.add(cell);
        if (parseStrictNumber(cell) === null) allNumeric = false;
        if (parseIsoDateUtcMs(cell) === null) allDate = false;
      }
    }

    if (anyNonEmpty && allNumeric) {
      numericPredictors.push(col);
    }
    if (anyNonEmpty && allDate) {
      datePredictors.push(col);
    }
    if (
      anyNonEmpty &&
      !allNumeric &&
      !allDate &&
      distinctVals.size >= 2 &&
      distinctVals.size <= 12
    ) {
      discretePredictors.push(col);
    }
  }

  const truncationReasons: string[] = [];
  let searchTruncated = false;
  let predicatesScanned = 0;
  let programsEvaluated = 0;
  let bestErrorsSoFar = pairs.length + 1;

  const seenFormula = new Set<string>();
  const evaluatedRules: {
    readonly expr: ExprIR;
    readonly readableFormula: string;
    readonly family: RuleFamily;
    readonly trainErrors: number;
    readonly complexity: number;
    readonly predictions: readonly string[];
  }[] = [];

  const registerExpr = (expr: ExprIR, family: RuleFamily): void => {
    if (programsEvaluated >= candidateLimit) {
      if (!searchTruncated) {
        searchTruncated = true;
        truncationReasons.push(
          `Candidate evaluation reached limit (${candidateLimit}) for "${targetColumn}".`,
        );
      }
      return;
    }
    const readableFormula = formatExpr(expr);
    if (seenFormula.has(readableFormula)) {
      return;
    }
    seenFormula.add(readableFormula);
    programsEvaluated += 1;

    const { predictions, trainErrors } = evaluateCandidateOnTraining(
      expr,
      pairs,
      expectedOutputs,
      resolvedPredictorRows,
    );
    if (trainErrors < bestErrorsSoFar) {
      bestErrorsSoFar = trainErrors;
    }

    evaluatedRules.push({
      expr,
      readableFormula,
      family,
      trainErrors,
      complexity: computeExprComplexity(expr),
      predictions,
    });
  };

  // 1. Identity, text normalization, and constant literals
  for (const col of allColumnsToNormalize) {
    registerExpr({ kind: "identity", sourceColumn: col }, "identity");
    registerExpr(
      { kind: "text_normalize", sourceColumn: col, trim: true, casing: "none" },
      "text",
    );
    registerExpr(
      { kind: "text_normalize", sourceColumn: col, trim: true, casing: "upper" },
      "text",
    );
    registerExpr(
      { kind: "text_normalize", sourceColumn: col, trim: true, casing: "lower" },
      "text",
    );
  }

  if (distinctTargets.length <= 12) {
    for (const val of distinctTargets) {
      registerExpr({ kind: "literal", value: val }, "identity");
    }
  }

  // 2. Date operations (DATE_DIFF_DAYS & DATE_OFFSET)
  for (const endCol of datePredictors) {
    for (const startCol of datePredictors) {
      if (endCol !== startCol) {
        registerExpr({ kind: "date_diff_days", endColumn: endCol, startColumn: startCol }, "date");
      }
    }
  }

  const allTargetsAreDates = expectedOutputs.every((v) => parseIsoDateUtcMs(v) !== null);
  if (allTargetsAreDates) {
    for (const dateCol of datePredictors) {
      const offsets = new Set<number>();
      for (let i = 0; i < pairs.length; i += 1) {
        const pair = pairs[i];
        if (pair === undefined) continue;
        const srcMs = parseIsoDateUtcMs(getRowCell(pair, i, dateCol, resolvedPredictorRows));
        const tgtMs = parseIsoDateUtcMs(expectedOutputs[i]);
        if (srcMs !== null && tgtMs !== null) {
          const days = Math.round((tgtMs - srcMs) / 86_400_000);
          if (Math.abs(days) <= 3650) {
            offsets.add(days);
          }
        }
      }
      for (const offsetDays of [...offsets].slice(0, 8)) {
        registerExpr({ kind: "date_offset", sourceColumn: dateCol, offsetDays }, "date");
      }
    }
  }

  // 3. Basic numeric ops
  const allTargetsAreNumbers = expectedOutputs.every((v) => parseStrictNumber(v) !== null);
  if (allTargetsAreNumbers && numericPredictors.length > 0) {
    for (const leftCol of numericPredictors) {
      const diffsObserved = new Set<number>();
      for (let i = 0; i < pairs.length; i += 1) {
        const pair = pairs[i];
        if (pair === undefined) continue;
        const lhs = parseStrictNumber(getRowCell(pair, i, leftCol, resolvedPredictorRows));
        const tgt = parseStrictNumber(expectedOutputs[i]);
        if (lhs !== null && tgt !== null) {
          diffsObserved.add(Number((tgt - lhs).toFixed(4)));
        }
      }
      for (const delta of [...diffsObserved].slice(0, 4)) {
        if (delta >= 0) {
          registerExpr(
            { kind: "numeric_op", leftColumn: leftCol, op: "add", operand: { kind: "constant", value: delta } },
            "numeric",
          );
        } else {
          registerExpr(
            { kind: "numeric_op", leftColumn: leftCol, op: "sub", operand: { kind: "constant", value: Math.abs(delta) } },
            "numeric",
          );
        }
      }
      for (const rightCol of numericPredictors) {
        if (leftCol !== rightCol) {
          registerExpr(
            { kind: "numeric_op", leftColumn: leftCol, op: "add", operand: { kind: "column", column: rightCol } },
            "numeric",
          );
          registerExpr(
            { kind: "numeric_op", leftColumn: leftCol, op: "sub", operand: { kind: "column", column: rightCol } },
            "numeric",
          );
        }
      }
    }
  }

  // 4. Categorical mapping & string equality conditionals
  for (const col of discretePredictors) {
    const countsByInput = new Map<string, Map<string, number>>();
    for (let i = 0; i < pairs.length; i += 1) {
      const pair = pairs[i];
      const out = expectedOutputs[i];
      if (pair === undefined || out === undefined) continue;
      const val = getRowCell(pair, i, col, resolvedPredictorRows);
      if (val === undefined) continue;
      let inner = countsByInput.get(val);
      if (inner === undefined) {
        inner = new Map<string, number>();
        countsByInput.set(val, inner);
      }
      inner.set(out, (inner.get(out) ?? 0) + 1);
    }

    const entries: Record<string, string> = {};
    for (const [k, inner] of countsByInput.entries()) {
      let bestLabel = "";
      let bestCount = -1;
      for (const [lbl, cnt] of inner.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          bestLabel = lbl;
        }
      }
      if (bestLabel.length > 0) {
        entries[k] = bestLabel;
      }
    }

    if (Object.keys(entries).length >= 2) {
      registerExpr({ kind: "mapping", sourceColumn: col, entries, onUnmapped: "abstain" }, "mapping");
    }
  }

  const atomicShortlistPool: AtomicPredicateEntry[] = [];

  if (distinctTargets.length === 2) {
    const [c0, c1] = distinctTargets;
    if (c0 !== undefined && c1 !== undefined) {
      const { triggerClass, baselineClass } = inferBinaryClassPolarity(
        [c0, c1],
        pairs,
        expectedOutputs,
        numericPredictors,
        diffs,
        resolvedPredictorRows,
      );

      // Discrete string equality predicates
      for (const col of discretePredictors) {
        const seenVals = new Set<string>();
        for (let i = 0; i < pairs.length; i += 1) {
          const pair = pairs[i];
          if (pair === undefined) continue;
          const val = getRowCell(pair, i, col, resolvedPredictorRows);
          if (val !== undefined && !seenVals.has(val)) {
            seenVals.add(val);
          }
        }
        for (const val of seenVals) {
          for (const op of ["=", "!="] as const) {
            const pred: PredicateIR = { kind: "compare_str", column: col, op, value: val };
            const bools: (boolean | null)[] = [];
            let errTrigger = 0;
            for (let i = 0; i < pairs.length; i += 1) {
              const pair = pairs[i];
              if (pair === undefined) continue;
              const cell = getRowCell(pair, i, col, resolvedPredictorRows);
              const res = cell === undefined ? null : op === "=" ? cell === val : cell !== val;
              bools.push(res);
              const out = res === null ? "__ABSTAIN__" : res ? triggerClass : baselineClass;
              if (out !== expectedOutputs[i]) errTrigger += 1;
            }
            atomicShortlistPool.push({
              predicate: pred,
              complexity: 1,
              bools,
              bestErrors: errTrigger,
              bestThenValue: triggerClass,
              bestElseValue: baselineClass,
            });
            registerExpr(
              {
                kind: "conditional",
                predicate: pred,
                thenExpr: { kind: "literal", value: triggerClass },
                elseExpr: { kind: "literal", value: baselineClass },
              },
              "conditional",
            );
          }
        }
      }

      // 5. Bounded numeric predicate enumeration
      for (const col of numericPredictors) {
        const colValues: number[] = [];
        const rowNums: (number | null)[] = [];
        for (let i = 0; i < pairs.length; i += 1) {
          const pair = pairs[i];
          if (pair === undefined) continue;
          const n = parseStrictNumber(getRowCell(pair, i, col, resolvedPredictorRows));
          rowNums.push(n);
          if (n !== null) {
            colValues.push(n);
          }
        }

        const thresholdPlan = buildNumericThresholds(
          colValues,
          INPUT_LIMITS.MAX_ATOMIC_PREDICATES_PER_COL,
        );
        if (thresholdPlan.truncated) {
          searchTruncated = true;
          if (thresholdPlan.reason !== undefined) {
            truncationReasons.push(`${col}: ${thresholdPlan.reason}`);
          }
        }

        for (const threshold of thresholdPlan.thresholds) {
          for (const op of [">=", "<="] as const) {
            predicatesScanned += 1;
            const pred: PredicateIR = { kind: "compare_num", column: col, op, threshold };
            const bools: (boolean | null)[] = [];
            let errTrigger = 0;
            for (let i = 0; i < pairs.length; i += 1) {
              const n = rowNums[i] ?? null;
              const res = n === null ? null : op === ">=" ? n >= threshold : n <= threshold;
              bools.push(res);
              const out = res === null ? "__ABSTAIN__" : res ? triggerClass : baselineClass;
              if (out !== expectedOutputs[i]) errTrigger += 1;
            }

            atomicShortlistPool.push({
              predicate: pred,
              complexity: 1,
              bools,
              bestErrors: errTrigger,
              bestThenValue: triggerClass,
              bestElseValue: baselineClass,
            });

            registerExpr(
              {
                kind: "conditional",
                predicate: pred,
                thenExpr: { kind: "literal", value: triggerClass },
                elseExpr: { kind: "literal", value: baselineClass },
              },
              "conditional",
            );
          }
        }
      }

      // 6. Two-condition AND/OR conjunctions (when single-predicate rules haven't solved perfectly)
      if (bestErrorsSoFar > 0 && atomicShortlistPool.length >= 2) {
        const sortedShortlist = [...atomicShortlistPool]
          .sort((a, b) => a.bestErrors - b.bestErrors)
          .slice(0, INPUT_LIMITS.PAIRWISE_SHORTLIST);

        for (let i = 0; i < sortedShortlist.length; i += 1) {
          const left = sortedShortlist[i];
          if (left === undefined) continue;
          for (let j = i + 1; j < sortedShortlist.length; j += 1) {
            const right = sortedShortlist[j];
            if (right === undefined) continue;
            if (programsEvaluated >= candidateLimit) break;

            for (const kind of ["and", "or"] as const) {
              const pred: PredicateIR = { kind, left: left.predicate, right: right.predicate };
              registerExpr(
                {
                  kind: "conditional",
                  predicate: pred,
                  thenExpr: { kind: "literal", value: triggerClass },
                  elseExpr: { kind: "literal", value: baselineClass },
                },
                "conditional",
              );
            }
          }
        }
      }
    }
  } else if (distinctTargets.length >= 3 && distinctTargets.length <= 5) {
    // 7. Tiered multi-threshold rules (tiered_conditional) for ordered classes (e.g. NONE/WATCH/ESCALATE)
    for (const col of numericPredictors) {
      const colValues: number[] = [];
      for (let i = 0; i < pairs.length; i += 1) {
        const pair = pairs[i];
        if (pair === undefined) continue;
        const n = parseStrictNumber(getRowCell(pair, i, col, resolvedPredictorRows));
        if (n !== null) colValues.push(n);
      }

      const thresholdPlan = buildNumericThresholds(
        colValues,
        INPUT_LIMITS.MAX_ATOMIC_PREDICATES_PER_COL,
      );
      if (thresholdPlan.truncated) {
        searchTruncated = true;
        if (thresholdPlan.reason !== undefined) {
          truncationReasons.push(`${col}: ${thresholdPlan.reason}`);
        }
      }
      predicatesScanned += thresholdPlan.thresholds.length * 2;

      const orderedClasses = inferClassMeanOrder(
        distinctTargets,
        col,
        pairs,
        expectedOutputs,
        resolvedPredictorRows,
      );
      if (orderedClasses === null || orderedClasses.length !== 3) {
        continue;
      }

      const [cLow, cMid, cHigh] = orderedClasses;
      if (cLow === undefined || cMid === undefined || cHigh === undefined) continue;

      const candidateThresholds = thresholdPlan.thresholds.slice(0, 32);
      for (let i = 0; i < candidateThresholds.length; i += 1) {
        const tLow = candidateThresholds[i];
        if (tLow === undefined) continue;
        for (let j = i + 1; j < candidateThresholds.length; j += 1) {
          const tHigh = candidateThresholds[j];
          if (tHigh === undefined) continue;
          if (programsEvaluated >= candidateLimit) break;

          registerExpr(
            {
              kind: "tiered_conditional",
              branches: [
                {
                  predicate: { kind: "compare_num", column: col, op: ">=", threshold: tHigh },
                  expr: { kind: "literal", value: cHigh },
                },
                {
                  predicate: { kind: "compare_num", column: col, op: ">=", threshold: tLow },
                  expr: { kind: "literal", value: cMid },
                },
              ],
              elseExpr: { kind: "literal", value: cLow },
            },
            "tiered",
          );
        }
      }
    }
  }

  // Sort deterministically by (trainErrors asc, complexity asc, readableFormula asc)
  evaluatedRules.sort((a, b) => {
    if (a.trainErrors !== b.trainErrors) return a.trainErrors - b.trainErrors;
    if (a.complexity !== b.complexity) return a.complexity - b.complexity;
    return a.readableFormula.localeCompare(b.readableFormula);
  });

  const bestErrors = evaluatedRules[0]?.trainErrors ?? 0;
  const nearOptimalMargin = Math.max(1, Math.ceil(0.02 * pairs.length));
  const nearOptimalCutoff = bestErrors + nearOptimalMargin;

  const nearOptimalRules = evaluatedRules.filter((r) => r.trainErrors <= nearOptimalCutoff);

  // Retain all equivalence-group representatives + best-error rules, up to safe cap of 50 top candidates
  const retainedMap = new Map<string, (typeof nearOptimalRules)[number]>();
  const seenSignatures = new Set<string>();

  for (const r of nearOptimalRules) {
    if (r.trainErrors === bestErrors) {
      retainedMap.set(r.readableFormula, r);
      seenSignatures.add(r.predictions.join("\u001f"));
    }
  }

  for (const r of nearOptimalRules) {
    const sig = r.predictions.join("\u001f");
    if (!seenSignatures.has(sig)) {
      seenSignatures.add(sig);
      retainedMap.set(r.readableFormula, r);
    }
  }

  for (const r of nearOptimalRules) {
    if (retainedMap.size >= 50) break;
    if (!retainedMap.has(r.readableFormula)) {
      retainedMap.set(r.readableFormula, r);
    }
  }

  const retainedSorted = [...retainedMap.values()].sort((a, b) => {
    if (a.trainErrors !== b.trainErrors) return a.trainErrors - b.trainErrors;
    if (a.complexity !== b.complexity) return a.complexity - b.complexity;
    return a.readableFormula.localeCompare(b.readableFormula);
  });

  const candidates: CandidateRule[] = retainedSorted.map((r, index) => {
    const id: CandidateId = parseCandidateId(`${targetColumn}_cand_${index + 1}`);
    return {
      id,
      targetColumn,
      expr: r.expr,
      readableFormula: r.readableFormula,
      family: r.family,
      trainErrors: r.trainErrors,
      trainTotal: pairs.length,
      complexity: r.complexity,
      isNearOptimal: r.trainErrors <= nearOptimalCutoff,
      predictions: r.predictions,
    };
  });

  const perfectRulesCount = candidates.filter((c) => c.trainErrors === 0).length;
  const nearOptimalRulesCount = candidates.filter((c) => c.isNearOptimal).length;

  return {
    predicatesScanned,
    programsEvaluated,
    searchTruncated,
    truncationReasons,
    perfectRulesCount,
    nearOptimalRulesCount,
    candidates,
    bestErrors,
  };
}

export function synthesizeCandidatesForTarget(
  options: SynthesizeTargetOptions,
): TargetSynthesisReport {
  const core = synthesizeCore(options);
  const equivalenceGroups = groupByEquivalence(core.candidates);

  let unanimityAgreementRate = 1;
  if (equivalenceGroups.length > 1 && options.pairs.length > 0) {
    let unanimousRows = 0;
    for (let i = 0; i < options.pairs.length; i += 1) {
      const outputs = new Set<string>();
      for (const group of equivalenceGroups) {
        const pred = group.representative.predictions[i];
        if (pred !== undefined) outputs.add(pred);
      }
      if (outputs.size <= 1) {
        unanimousRows += 1;
      }
    }
    unanimityAgreementRate = unanimousRows / options.pairs.length;
  }

  const recommendedQuestion = generateDistinguishingQuestion({
    targetColumn: options.targetColumn,
    predictorColumns: options.predictorColumns,
    pairs: options.pairs,
    candidates: core.candidates,
    equivalenceGroups,
    ...(options.resolvedPredictorRows !== undefined
      ? { resolvedPredictorRows: options.resolvedPredictorRows }
      : {}),
  });

  const flipSensitivities = analyzeSingleRowFlipSensitivity({
    pairs: options.pairs,
    diffs: options.diffs,
    targetColumn: options.targetColumn,
    predictorColumns: options.predictorColumns,
    baselineCore: core,
    ...(options.candidateLimit !== undefined ? { candidateLimit: options.candidateLimit } : {}),
    ...(options.resolvedPredictorRows !== undefined
      ? { resolvedPredictorRows: options.resolvedPredictorRows }
      : {}),
  });

  return {
    targetColumn: options.targetColumn,
    predicatesScanned: core.predicatesScanned,
    programsEvaluated: core.programsEvaluated,
    searchTruncated: core.searchTruncated,
    truncationReasons: core.truncationReasons,
    perfectRulesCount: core.perfectRulesCount,
    nearOptimalRulesCount: core.nearOptimalRulesCount,
    equivalenceGroups,
    candidates: core.candidates,
    unanimityAgreementRate,
    recommendedQuestion,
    flipSensitivities,
  };
}
