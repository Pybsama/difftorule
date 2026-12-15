import { evaluateExpr, parseStrictNumber } from "./ir.js";
import {
  synthesizeCore,
  type CoreSynthesisResult,
  type SynthesizeTargetOptions,
} from "./synthesize.js";
import type {
  CandidateId,
  CandidateRule,
  ClarificationAnswer,
  ColumnName,
  DistinguishingQuestion,
  EquivalenceGroup,
  MatchedRowPair,
  PredicateIR,
  RowDiff,
  SingleRowFlipSensitivity,
} from "./types.js";

export interface ClarificationResult {
  readonly shouldAbstainToHuman: boolean;
  readonly remainingCandidates: readonly CandidateRule[];
  readonly remainingGroups: readonly EquivalenceGroup[];
  readonly eliminatedGroups: readonly EquivalenceGroup[];
  readonly reason: string;
}

interface ProbeCandidate {
  readonly source: "real_row" | "counterfactual";
  readonly rowValues: Readonly<Record<string, string>>;
  readonly changedFieldsFromClosestRow: number;
  readonly numericDelta: number;
  readonly changedColIndex: number;
  readonly keyHint: string;
}

interface ScoredProbe {
  readonly probe: ProbeCandidate;
  readonly qScore: number;
  readonly nearOptimalQScore: number;
  readonly buckets: readonly {
    readonly predictedOutput: string;
    readonly candidateIds: readonly CandidateId[];
    readonly formulas: readonly string[];
  }[];
  readonly candidateCount: number;
}

function collectPredicateThresholds(
  p: PredicateIR,
  numOut: Map<ColumnName, Set<number>>,
  strOut: Map<ColumnName, Set<string>>,
): void {
  switch (p.kind) {
    case "compare_num": {
      let s = numOut.get(p.column);
      if (s === undefined) {
        s = new Set<number>();
        numOut.set(p.column, s);
      }
      s.add(p.threshold);
      return;
    }
    case "compare_str": {
      let s = strOut.get(p.column);
      if (s === undefined) {
        s = new Set<string>();
        strOut.set(p.column, s);
      }
      s.add(p.value);
      return;
    }
    case "is_null":
      return;
    case "and":
    case "or":
      collectPredicateThresholds(p.left, numOut, strOut);
      collectPredicateThresholds(p.right, numOut, strOut);
      return;
    default: {
      const _exhaustive: never = p;
      return _exhaustive;
    }
  }
}

function extractCandidateThresholds(
  candidates: readonly CandidateRule[],
): {
  readonly numericThresholds: ReadonlyMap<ColumnName, readonly number[]>;
  readonly stringLiterals: ReadonlyMap<ColumnName, readonly string[]>;
} {
  const numMap = new Map<ColumnName, Set<number>>();
  const strMap = new Map<ColumnName, Set<string>>();

  const visitExpr = (expr: CandidateRule["expr"]): void => {
    switch (expr.kind) {
      case "conditional":
        collectPredicateThresholds(expr.predicate, numMap, strMap);
        visitExpr(expr.thenExpr);
        visitExpr(expr.elseExpr);
        return;
      case "tiered_conditional":
        for (const b of expr.branches) {
          collectPredicateThresholds(b.predicate, numMap, strMap);
          visitExpr(b.expr);
        }
        visitExpr(expr.elseExpr);
        return;
      default:
        return;
    }
  };

  for (const c of candidates) {
    visitExpr(c.expr);
  }

  const numericThresholds = new Map<ColumnName, readonly number[]>();
  for (const [k, s] of numMap.entries()) {
    numericThresholds.set(k, [...s].sort((a, b) => a - b));
  }

  const stringLiterals = new Map<ColumnName, readonly string[]>();
  for (const [k, s] of strMap.entries()) {
    stringLiterals.set(k, [...s].sort());
  }

  return { numericThresholds, stringLiterals };
}

function buildEffectiveRowCells(
  pair: MatchedRowPair,
  rowIdx: number,
  resolvedPredictorRows?: readonly Readonly<Record<string, string>>[],
): Record<string, string> {
  const resolved = resolvedPredictorRows?.[rowIdx];
  return resolved === undefined
    ? { ...pair.rawRow.cells }
    : { ...pair.rawRow.cells, ...resolved };
}

function computeQScoreForCandidates(
  cands: readonly CandidateRule[],
  rowValues: Readonly<Record<string, string>>,
): {
  readonly qScore: number;
  readonly buckets: readonly {
    readonly predictedOutput: string;
    readonly candidateIds: readonly CandidateId[];
    readonly formulas: readonly string[];
  }[];
} {
  const bucketMap = new Map<
    string,
    { candidateIds: CandidateId[]; formulas: string[] }
  >();

  for (const c of cands) {
    const outcome = evaluateExpr(c.expr, {
      row: { rowIndex: 0, cells: rowValues },
      resolvedColumns: rowValues,
    });
    const out = outcome.kind === "value" ? outcome.value : "__ABSTAIN__";
    let entry = bucketMap.get(out);
    if (entry === undefined) {
      entry = { candidateIds: [], formulas: [] };
      bucketMap.set(out, entry);
    }
    entry.candidateIds.push(c.id);
    entry.formulas.push(c.readableFormula);
  }

  const n = cands.length;
  let sumSq = 0;
  const buckets: {
    readonly predictedOutput: string;
    readonly candidateIds: readonly CandidateId[];
    readonly formulas: readonly string[];
  }[] = [];

  for (const [predictedOutput, entry] of [...bucketMap.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const sz = entry.candidateIds.length;
    sumSq += sz * sz;
    buckets.push({
      predictedOutput,
      candidateIds: entry.candidateIds,
      formulas: entry.formulas,
    });
  }

  const qScore = (n * n - sumSq) / 2;
  return { qScore, buckets };
}

export function groupByEquivalence(
  candidates: readonly CandidateRule[],
): readonly EquivalenceGroup[] {
  if (candidates.length === 0) {
    return [];
  }

  const sorted = [...candidates].sort((a, b) => {
    if (a.trainErrors !== b.trainErrors) return a.trainErrors - b.trainErrors;
    if (a.complexity !== b.complexity) return a.complexity - b.complexity;
    return a.readableFormula.localeCompare(b.readableFormula);
  });

  const groupsMap = new Map<string, CandidateRule[]>();
  for (const cand of sorted) {
    const sig = cand.predictions.join("\u001f");
    const existing = groupsMap.get(sig);
    if (existing !== undefined) {
      existing.push(cand);
    } else {
      groupsMap.set(sig, [cand]);
    }
  }

  const groups: EquivalenceGroup[] = [];
  for (const [signatureKey, members] of groupsMap.entries()) {
    const representative = members[0];
    if (representative === undefined) continue;
    groups.push({
      signatureKey,
      representative,
      members,
      trainErrors: representative.trainErrors,
      trainTotal: representative.trainTotal,
    });
  }

  groups.sort((a, b) => {
    if (a.trainErrors !== b.trainErrors) return a.trainErrors - b.trainErrors;
    if (a.representative.complexity !== b.representative.complexity) {
      return a.representative.complexity - b.representative.complexity;
    }
    return a.signatureKey.localeCompare(b.signatureKey);
  });

  return groups;
}

export function generateDistinguishingQuestion(options: {
  readonly targetColumn: ColumnName;
  readonly predictorColumns: readonly ColumnName[];
  readonly pairs: readonly MatchedRowPair[];
  readonly candidates: readonly CandidateRule[];
  readonly equivalenceGroups?: readonly EquivalenceGroup[];
  readonly resolvedPredictorRows?: readonly Readonly<Record<string, string>>[];
}): DistinguishingQuestion | null {
  const { targetColumn, predictorColumns, pairs, candidates, resolvedPredictorRows } = options;
  if (candidates.length <= 1 || pairs.length === 0) {
    return null;
  }

  const groups = options.equivalenceGroups ?? groupByEquivalence(candidates);
  const bestErrors = Math.min(...candidates.map((c) => c.trainErrors));
  const bestCandidates = candidates.filter((c) => c.trainErrors === bestErrors);

  const primaryPool: readonly CandidateRule[] =
    bestCandidates.length > 1
      ? bestCandidates
      : groups.length > 1
        ? groups.map((g) => g.representative)
        : candidates;

  if (primaryPool.length <= 1) {
    return null;
  }

  const seenProbeKeys = new Set<string>();
  const probes: ProbeCandidate[] = [];

  const registerProbe = (probe: ProbeCandidate): void => {
    const key = predictorColumns.map((c) => `${c}=${probe.rowValues[c] ?? ""}`).join("\u001f");
    if (!seenProbeKeys.has(key)) {
      seenProbeKeys.add(key);
      probes.push(probe);
    }
  };

  // 1. Real historical rows
  const effectiveRows = pairs.map((pair, idx) =>
    buildEffectiveRowCells(pair, idx, resolvedPredictorRows),
  );
  for (let i = 0; i < effectiveRows.length; i += 1) {
    const rowValues = effectiveRows[i];
    if (rowValues === undefined) continue;
    registerProbe({
      source: "real_row",
      rowValues,
      changedFieldsFromClosestRow: 0,
      numericDelta: 0,
      changedColIndex: -1,
      keyHint: pairs[i]?.key ?? `row_${i}`,
    });
  }

  // 2. Minimal counterfactual threshold-adjacent perturbations
  const { numericThresholds, stringLiterals } = extractCandidateThresholds(primaryPool);

  for (const [col, thresholds] of numericThresholds.entries()) {
    const colIdx = predictorColumns.indexOf(col);
    const changedColIndex = colIdx >= 0 ? colIdx : Number.MAX_SAFE_INTEGER;
    for (const threshold of thresholds) {
      // Pick up to 4 anchor rows closest to this threshold + minimum row
      const rankedAnchors = effectiveRows
        .map((row, idx) => {
          const val = parseStrictNumber(row[col]);
          const dist = val === null ? Number.POSITIVE_INFINITY : Math.abs(val - threshold);
          return { row, idx, dist, val };
        })
        .sort((a, b) => a.dist - b.dist);

      const selectedAnchors = rankedAnchors.slice(0, 4);
      const testValues = new Set<number>([threshold]);
      if (Number.isInteger(threshold)) {
        if (threshold > 0) testValues.add(threshold - 1);
        testValues.add(threshold + 1);
      }

      for (const anchor of selectedAnchors) {
        for (const testVal of testValues) {
          const nextRow: Record<string, string> = { ...anchor.row, [col]: String(testVal) };
          const delta = anchor.val === null ? 1 : Math.abs(testVal - anchor.val);
          if (delta === 0) continue;
          registerProbe({
            source: "counterfactual",
            rowValues: nextRow,
            changedFieldsFromClosestRow: 1,
            numericDelta: delta,
            changedColIndex,
            keyHint: `${col}=${testVal}`,
          });
        }
      }
    }
  }

  for (const [col, literals] of stringLiterals.entries()) {
    const anchor = effectiveRows[0];
    if (anchor === undefined) continue;
    const colIdx = predictorColumns.indexOf(col);
    const changedColIndex = colIdx >= 0 ? colIdx : Number.MAX_SAFE_INTEGER;
    for (const lit of literals) {
      if (anchor[col] === lit) continue;
      registerProbe({
        source: "counterfactual",
        rowValues: { ...anchor, [col]: lit },
        changedFieldsFromClosestRow: 1,
        numericDelta: 1,
        changedColIndex,
        keyHint: `${col}=${lit}`,
      });
    }
  }

  const scoreAgainstPool = (pool: readonly CandidateRule[]): ScoredProbe | null => {
    let best: ScoredProbe | null = null;

    for (const probe of probes) {
      const primaryRes = computeQScoreForCandidates(pool, probe.rowValues);
      if (primaryRes.qScore <= 0) {
        continue;
      }
      const nearOptRes = computeQScoreForCandidates(candidates, probe.rowValues);

      const candidateScored: ScoredProbe = {
        probe,
        qScore: primaryRes.qScore,
        nearOptimalQScore: nearOptRes.qScore,
        buckets: primaryRes.buckets,
        candidateCount: pool.length,
      };

      if (best === null) {
        best = candidateScored;
        continue;
      }

      if (candidateScored.qScore !== best.qScore) {
        if (candidateScored.qScore > best.qScore) best = candidateScored;
        continue;
      }
      if (
        candidateScored.probe.changedFieldsFromClosestRow !==
        best.probe.changedFieldsFromClosestRow
      ) {
        if (
          candidateScored.probe.changedFieldsFromClosestRow <
          best.probe.changedFieldsFromClosestRow
        ) {
          best = candidateScored;
        }
        continue;
      }
      if (candidateScored.nearOptimalQScore !== best.nearOptimalQScore) {
        if (candidateScored.nearOptimalQScore > best.nearOptimalQScore) {
          best = candidateScored;
        }
        continue;
      }
      if (candidateScored.probe.numericDelta !== best.probe.numericDelta) {
        if (candidateScored.probe.numericDelta < best.probe.numericDelta) {
          best = candidateScored;
        }
        continue;
      }
      if (candidateScored.probe.changedColIndex !== best.probe.changedColIndex) {
        if (candidateScored.probe.changedColIndex < best.probe.changedColIndex) {
          best = candidateScored;
        }
        continue;
      }
      if (candidateScored.probe.keyHint.localeCompare(best.probe.keyHint) < 0) {
        best = candidateScored;
      }
    }

    return best;
  };

  let winner = scoreAgainstPool(primaryPool);
  if (winner === null && primaryPool !== candidates && groups.length > 1) {
    winner = scoreAgainstPool(groups.map((g) => g.representative));
  }
  if (winner === null) {
    return null;
  }

  const summaryFields = predictorColumns
    .map((c) => `${c}=${winner.probe.rowValues[c] ?? ""}`)
    .join(", ");
  const promptText = `If a row has ${summaryFields}, what should "${targetColumn}" be?`;

  return {
    id: `q_${targetColumn}_${winner.probe.source}_${winner.probe.keyHint}`,
    targetColumn,
    source: winner.probe.source,
    rowValues: winner.probe.rowValues,
    promptText,
    qScore: winner.qScore,
    candidateCount: winner.candidateCount,
    optionBuckets: winner.buckets,
    changedFieldsFromClosestRow: winner.probe.changedFieldsFromClosestRow,
  };
}

export function applyClarificationAnswer(options: {
  readonly question: DistinguishingQuestion;
  readonly answer: ClarificationAnswer;
  readonly candidates: readonly CandidateRule[];
  readonly equivalenceGroups: readonly EquivalenceGroup[];
}): ClarificationResult {
  const { question, answer, candidates, equivalenceGroups } = options;

  if (answer.kind === "unknown") {
    return {
      shouldAbstainToHuman: true,
      remainingCandidates: candidates,
      remainingGroups: equivalenceGroups,
      eliminatedGroups: [],
      reason: `User answered "unknown" for ${question.targetColumn}; escalating to human review.`,
    };
  }

  const remainingIdSet = new Set<CandidateId>();
  const remainingCandidates: CandidateRule[] = [];

  for (const cand of candidates) {
    const outcome = evaluateExpr(cand.expr, {
      row: { rowIndex: 0, cells: question.rowValues },
      resolvedColumns: question.rowValues,
    });
    if (outcome.kind === "value" && outcome.value === answer.value) {
      remainingCandidates.push(cand);
      remainingIdSet.add(cand.id);
    }
  }

  const remainingGroups: EquivalenceGroup[] = [];
  const eliminatedGroups: EquivalenceGroup[] = [];

  for (const group of equivalenceGroups) {
    const survivingMembers = group.members.filter((m) => remainingIdSet.has(m.id));
    const rep = survivingMembers[0];
    if (rep !== undefined) {
      remainingGroups.push({
        signatureKey: group.signatureKey,
        representative: rep,
        members: survivingMembers,
        trainErrors: rep.trainErrors,
        trainTotal: rep.trainTotal,
      });
    } else {
      eliminatedGroups.push(group);
    }
  }

  return {
    shouldAbstainToHuman: remainingCandidates.length === 0,
    remainingCandidates,
    remainingGroups,
    eliminatedGroups,
    reason:
      remainingCandidates.length === 0
        ? `Clarification answer "${answer.value}" eliminated all candidate rules; escalating to human review.`
        : `Clarification answer "${answer.value}" retained ${remainingCandidates.length} candidate(s) and eliminated ${eliminatedGroups.length} equivalence group(s).`,
  };
}

export function analyzeSingleRowFlipSensitivity(options: {
  readonly pairs: readonly MatchedRowPair[];
  readonly diffs: readonly RowDiff[];
  readonly targetColumn: ColumnName;
  readonly predictorColumns: readonly ColumnName[];
  readonly baselineCore?: CoreSynthesisResult;
  readonly candidateLimit?: number;
  readonly resolvedPredictorRows?: readonly Readonly<Record<string, string>>[];
}): readonly SingleRowFlipSensitivity[] {
  const {
    pairs,
    diffs,
    targetColumn,
    predictorColumns,
    candidateLimit,
    resolvedPredictorRows,
  } = options;

  if (pairs.length <= 1) {
    return [];
  }

  const baseline =
    options.baselineCore ??
    synthesizeCore({
      pairs,
      diffs,
      targetColumn,
      predictorColumns,
      ...(candidateLimit !== undefined ? { candidateLimit } : {}),
      ...(resolvedPredictorRows !== undefined ? { resolvedPredictorRows } : {}),
    });

  const distinctTargets = [...new Set(pairs.map((p) => p.finalRow.cells[targetColumn] ?? ""))];
  if (distinctTargets.length !== 2) {
    return [];
  }

  const [classA, classB] = distinctTargets;
  if (classA === undefined || classB === undefined) {
    return [];
  }

  const baselineBest = baseline.candidates.filter(
    (c) => c.trainErrors === baseline.bestErrors,
  );
  const baselineBestFormulas = new Set(baselineBest.map((c) => c.readableFormula));
  const previousBestFormula = baselineBest[0]?.readableFormula ?? "";
  const previousPerfectCount = baseline.perfectRulesCount;

  const maxRowsToCheck = Math.min(pairs.length, 80);
  const sensitivities: SingleRowFlipSensitivity[] = [];

  for (let i = 0; i < maxRowsToCheck; i += 1) {
    const pair = pairs[i];
    if (pair === undefined) continue;
    const originalValue = pair.finalRow.cells[targetColumn] ?? "";
    const flippedValue = originalValue === classA ? classB : classA;

    const flippedPairs: MatchedRowPair[] = pairs.map((p, idx) =>
      idx === i
        ? {
            ...p,
            finalRow: {
              ...p.finalRow,
              cells: { ...p.finalRow.cells, [targetColumn]: flippedValue },
            },
          }
        : p,
    );

    const flippedDiffs: RowDiff[] = diffs.map((d) =>
      d.key === pair.key && d.cycleId === pair.cycleId && d.targetColumn === targetColumn
        ? {
            ...d,
            afterValue: flippedValue,
            changed: d.beforeValue !== flippedValue,
          }
        : d,
    );

    const synthOptions: SynthesizeTargetOptions = {
      pairs: flippedPairs,
      diffs: flippedDiffs,
      targetColumn,
      predictorColumns,
      ...(candidateLimit !== undefined ? { candidateLimit } : {}),
      ...(resolvedPredictorRows !== undefined ? { resolvedPredictorRows } : {}),
    };
    const flippedCore = synthesizeCore(synthOptions);
    const flippedBest = flippedCore.candidates.filter(
      (c) => c.trainErrors === flippedCore.bestErrors,
    );
    const flippedBestFormula = flippedBest[0]?.readableFormula ?? "";

    const trueRuleEjectedToNearOptimal = flippedCore.candidates.some(
      (c) =>
        baselineBestFormulas.has(c.readableFormula) &&
        c.trainErrors > flippedCore.bestErrors &&
        c.isNearOptimal,
    );

    if (
      flippedCore.perfectRulesCount !== previousPerfectCount ||
      trueRuleEjectedToNearOptimal ||
      flippedBestFormula !== previousBestFormula
    ) {
      sensitivities.push({
        cycleId: pair.cycleId,
        key: pair.key,
        rowIndex: pair.rawRow.rowIndex,
        originalValue,
        flippedValue,
        previousPerfectCount,
        flippedPerfectCount: flippedCore.perfectRulesCount,
        previousBestFormula,
        flippedBestFormula,
        trueRuleEjectedToNearOptimal,
      });
    }
  }

  sensitivities.sort((a, b) => {
    if (a.trueRuleEjectedToNearOptimal !== b.trueRuleEjectedToNearOptimal) {
      return a.trueRuleEjectedToNearOptimal ? -1 : 1;
    }
    const deltaA = Math.abs(a.flippedPerfectCount - a.previousPerfectCount);
    const deltaB = Math.abs(b.flippedPerfectCount - b.previousPerfectCount);
    if (deltaA !== deltaB) return deltaB - deltaA;
    return a.rowIndex - b.rowIndex;
  });

  return sensitivities;
}
