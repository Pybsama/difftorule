import type { EvalOutcome } from "./ir.js";
import type { VerifiedExtractionResult } from "./llm-adapter.js";
import type {
  ApprovedColumnPolicy,
  BusinessKey,
  CellDecisionTrace,
  ColumnName,
  CycleId,
  EvidenceEpistemicTag,
  ExprIR,
  PredicateIR,
} from "./types.js";

export interface PermissionGateInput {
  readonly cycleId: CycleId;
  readonly key: BusinessKey;
  readonly policy: ApprovedColumnPolicy;
  readonly isDuplicateKey?: boolean;
  readonly isMissingKey?: boolean;
  readonly upstreamUnresolvedColumns?: readonly ColumnName[];
  readonly deterministicOutcome?: EvalOutcome;
  readonly extractionProposal?: VerifiedExtractionResult;
  readonly epistemicTag: EvidenceEpistemicTag;
}

function collectPredicateRefs(p: PredicateIR, refs: Set<ColumnName>): void {
  switch (p.kind) {
    case "compare_num":
    case "compare_str":
    case "is_null":
      refs.add(p.column);
      return;
    case "and":
    case "or":
      collectPredicateRefs(p.left, refs);
      collectPredicateRefs(p.right, refs);
      return;
    default: {
      const _exhaustive: never = p;
      return _exhaustive;
    }
  }
}

function collectExprRefs(
  expr: ExprIR,
  refs: Set<ColumnName>,
  depRefs: Set<ColumnName>,
): void {
  switch (expr.kind) {
    case "identity":
    case "text_normalize":
    case "mapping":
    case "date_offset":
      refs.add(expr.sourceColumn);
      return;
    case "literal":
    case "abstain":
      return;
    case "numeric_op":
      refs.add(expr.leftColumn);
      if (expr.operand.kind === "column") {
        refs.add(expr.operand.column);
      }
      return;
    case "date_diff_days":
      refs.add(expr.endColumn);
      refs.add(expr.startColumn);
      return;
    case "conditional":
      collectPredicateRefs(expr.predicate, refs);
      collectExprRefs(expr.thenExpr, refs, depRefs);
      collectExprRefs(expr.elseExpr, refs, depRefs);
      return;
    case "tiered_conditional":
      for (const branch of expr.branches) {
        collectPredicateRefs(branch.predicate, refs);
        collectExprRefs(branch.expr, refs, depRefs);
      }
      collectExprRefs(expr.elseExpr, refs, depRefs);
      return;
    case "dependency_ref":
      refs.add(expr.targetColumn);
      depRefs.add(expr.targetColumn);
      return;
    case "evidence_extract":
      if (expr.expectedTotalColumn !== undefined) {
        refs.add(expr.expectedTotalColumn);
      }
      return;
    default: {
      const _exhaustive: never = expr;
      return _exhaustive;
    }
  }
}

export function sortColumnPoliciesTopological(
  policies: readonly ApprovedColumnPolicy[],
): readonly ApprovedColumnPolicy[] {
  const policyByTarget = new Map<ColumnName, ApprovedColumnPolicy>();
  const indexByTarget = new Map<ColumnName, number>();

  for (let i = 0; i < policies.length; i += 1) {
    const policy = policies[i];
    if (policy === undefined) continue;
    if (policyByTarget.has(policy.targetColumn)) {
      throw new Error(`Duplicate column policy for "${policy.targetColumn}"`);
    }
    policyByTarget.set(policy.targetColumn, policy);
    indexByTarget.set(policy.targetColumn, i);
  }

  const adj = new Map<ColumnName, Set<ColumnName>>();
  const inDegree = new Map<ColumnName, number>();
  for (const policy of policies) {
    adj.set(policy.targetColumn, new Set<ColumnName>());
    inDegree.set(policy.targetColumn, 0);
  }

  for (const policy of policies) {
    const declaredDeps = new Set<ColumnName>(policy.dependsOn);
    if (declaredDeps.has(policy.targetColumn)) {
      throw new Error(
        `Cyclic self-dependency detected on column "${policy.targetColumn}"`,
      );
    }

    const exprRefs = new Set<ColumnName>();
    const explicitDepRefs = new Set<ColumnName>();
    collectExprRefs(policy.expr, exprRefs, explicitDepRefs);

    if (explicitDepRefs.has(policy.targetColumn)) {
      throw new Error(
        `Cyclic self-reference via dependency_ref on column "${policy.targetColumn}"`,
      );
    }

    for (const ref of exprRefs) {
      if (ref === policy.targetColumn) {
        continue;
      }
      if (policyByTarget.has(ref) && !declaredDeps.has(ref)) {
        throw new Error(
          `Future-value leakage / undeclared dependency: "${policy.targetColumn}" references target column "${ref}" without declaring it in dependsOn`,
        );
      }
    }

    for (const dep of declaredDeps) {
      const depPolicy = policyByTarget.get(dep);
      if (depPolicy === undefined) {
        continue;
      }
      if (policy.dependencyOrder < depPolicy.dependencyOrder) {
        throw new Error(
          `Future-value leakage detected: "${policy.targetColumn}" (order ${policy.dependencyOrder}) depends on "${dep}" (order ${depPolicy.dependencyOrder})`,
        );
      }
      const neighbors = adj.get(dep);
      if (neighbors !== undefined && !neighbors.has(policy.targetColumn)) {
        neighbors.add(policy.targetColumn);
        inDegree.set(
          policy.targetColumn,
          (inDegree.get(policy.targetColumn) ?? 0) + 1,
        );
      }
    }
  }

  const ready: ApprovedColumnPolicy[] = [];
  for (const policy of policies) {
    if ((inDegree.get(policy.targetColumn) ?? 0) === 0) {
      ready.push(policy);
    }
  }

  const compareReady = (a: ApprovedColumnPolicy, b: ApprovedColumnPolicy): number => {
    if (a.dependencyOrder !== b.dependencyOrder) {
      return a.dependencyOrder - b.dependencyOrder;
    }
    return (indexByTarget.get(a.targetColumn) ?? 0) - (indexByTarget.get(b.targetColumn) ?? 0);
  };

  ready.sort(compareReady);
  const sorted: ApprovedColumnPolicy[] = [];

  while (ready.length > 0) {
    const current = ready.shift();
    if (current === undefined) break;
    sorted.push(current);

    const dependents = adj.get(current.targetColumn);
    if (dependents !== undefined) {
      for (const nextCol of dependents) {
        const nextDeg = (inDegree.get(nextCol) ?? 0) - 1;
        inDegree.set(nextCol, nextDeg);
        if (nextDeg === 0) {
          const nextPolicy = policyByTarget.get(nextCol);
          if (nextPolicy !== undefined) {
            ready.push(nextPolicy);
          }
        }
      }
      ready.sort(compareReady);
    }
  }

  if (sorted.length !== policies.length) {
    const remainingCols = policies
      .filter((p) => !sorted.some((s) => s.targetColumn === p.targetColumn))
      .map((p) => p.targetColumn);
    throw new Error(
      `Cyclic dependency detected across column policies: ${remainingCols.join(", ")}`,
    );
  }

  return sorted;
}

export function evaluatePermissionGate(input: PermissionGateInput): CellDecisionTrace {
  const {
    cycleId,
    key,
    policy,
    isDuplicateKey = false,
    isMissingKey = false,
    upstreamUnresolvedColumns = [],
    deterministicOutcome,
    extractionProposal,
    epistemicTag,
  } = input;

  if (isDuplicateKey || isMissingKey) {
    return {
      key,
      targetColumn: policy.targetColumn,
      beforeValue: "",
      proposedValue: null,
      lane: "lane3_human",
      permission: "BLOCK",
      reason: isDuplicateKey
        ? `Quarantined duplicate key "${key}"; auto-apply blocked for human resolution.`
        : `Quarantined missing key for "${key}"; auto-apply blocked for human resolution.`,
      formulaOrSource: policy.readableFormula,
      epistemicTag,
      humanSignedOff: false,
    };
  }

  // Exact (cycleId, key) dated exception matching — never leaks across cycles or keys
  const exactException = policy.datedExceptions.find(
    (ex) =>
      ex.cycleId === cycleId &&
      ex.key === key &&
      ex.targetColumn === policy.targetColumn,
  );
  if (exactException !== undefined) {
    if (exactException.classification === "unresolved") {
      return {
        key,
        targetColumn: policy.targetColumn,
        beforeValue: "",
        proposedValue: null,
        lane: "lane3_human",
        permission: "REVIEW",
        reason: `Unresolved human override record for (${cycleId}, ${key}).`,
        formulaOrSource: `exception:${exactException.classification}`,
        epistemicTag,
        humanSignedOff: false,
      };
    }

    return {
      key,
      targetColumn: policy.targetColumn,
      beforeValue: "",
      proposedValue: exactException.value,
      lane: "lane3_human",
      permission: "ALLOW",
      reason: `Applied exact human-signed ${exactException.classification} for (${cycleId}, ${key}).`,
      formulaOrSource: `exception:${exactException.classification}`,
      epistemicTag,
      humanSignedOff: true,
    };
  }

  if (upstreamUnresolvedColumns.length > 0) {
    return {
      key,
      targetColumn: policy.targetColumn,
      beforeValue: "",
      proposedValue: null,
      lane: "lane3_human",
      permission: "REVIEW",
      reason: `Downstream policy blocked from auto-apply because upstream dependency is unresolved: ${upstreamUnresolvedColumns.join(", ")}.`,
      formulaOrSource: policy.readableFormula,
      epistemicTag,
      humanSignedOff: false,
    };
  }

  if (extractionProposal !== undefined) {
    const modelTag: EvidenceEpistemicTag =
      extractionProposal.proposal.mode === "live_llm" ? "live_model" : "recorded_model";

    if (!extractionProposal.verified || extractionProposal.proposal.abstained) {
      return {
        key,
        targetColumn: policy.targetColumn,
        beforeValue: "",
        proposedValue: null,
        lane: "lane3_human",
        permission: "REVIEW",
        reason: extractionProposal.reason,
        formulaOrSource: `evidence:${extractionProposal.proposal.evidenceId}`,
        evidenceQuote: extractionProposal.proposal.quotedSpan,
        evidenceId: extractionProposal.proposal.evidenceId,
        epistemicTag: modelTag,
        humanSignedOff: false,
      };
    }

    const proposed = extractionProposal.proposal.proposedValues[policy.targetColumn];
    if (proposed === undefined) {
      return {
        key,
        targetColumn: policy.targetColumn,
        beforeValue: "",
        proposedValue: null,
        lane: "lane3_human",
        permission: "REVIEW",
        reason: `Verified evidence ${extractionProposal.proposal.evidenceId} did not produce a value for "${policy.targetColumn}".`,
        formulaOrSource: `evidence:${extractionProposal.proposal.evidenceId}`,
        evidenceQuote: extractionProposal.proposal.quotedSpan,
        evidenceId: extractionProposal.proposal.evidenceId,
        epistemicTag: modelTag,
        humanSignedOff: false,
      };
    }

    // Model proposals NEVER self-promote into ALLOW without humanApprovedAutoApply + verified evidence
    const permission = policy.humanApprovedAutoApply ? "ALLOW" : "REVIEW";
    return {
      key,
      targetColumn: policy.targetColumn,
      beforeValue: "",
      proposedValue: proposed,
      lane: "lane2_ai_grounded",
      permission,
      reason:
        permission === "ALLOW"
          ? `Verified grounded extraction (${extractionProposal.proposal.evidenceId}) approved for auto-apply.`
          : `Verified grounded extraction (${extractionProposal.proposal.evidenceId}) requires human approval before apply.`,
      formulaOrSource: `evidence:${extractionProposal.proposal.evidenceId}`,
      evidenceQuote: extractionProposal.proposal.quotedSpan,
      evidenceId: extractionProposal.proposal.evidenceId,
      epistemicTag: modelTag,
      humanSignedOff: policy.humanApprovedAutoApply,
    };
  }

  if (policy.preferredLane === "lane1_deterministic") {
    if (deterministicOutcome === undefined || deterministicOutcome.kind === "abstain") {
      return {
        key,
        targetColumn: policy.targetColumn,
        beforeValue: "",
        proposedValue: null,
        lane: "lane3_human",
        permission: "REVIEW",
        reason:
          deterministicOutcome?.kind === "abstain"
            ? deterministicOutcome.reason
            : "Deterministic rule abstained.",
        formulaOrSource: policy.readableFormula,
        epistemicTag,
        humanSignedOff: false,
      };
    }

    const permission = policy.humanApprovedAutoApply ? "ALLOW" : "REVIEW";
    return {
      key,
      targetColumn: policy.targetColumn,
      beforeValue: "",
      proposedValue: deterministicOutcome.value,
      lane: "lane1_deterministic",
      permission,
      reason:
        permission === "ALLOW"
          ? `Deterministic Lane 1 policy (${policy.readableFormula}) approved for auto-apply.`
          : `Deterministic Lane 1 policy (${policy.readableFormula}) awaiting human approval.`,
      formulaOrSource: policy.readableFormula,
      epistemicTag,
      humanSignedOff: policy.humanApprovedAutoApply,
    };
  }

  if (policy.preferredLane === "lane2_ai_grounded") {
    return {
      key,
      targetColumn: policy.targetColumn,
      beforeValue: "",
      proposedValue: null,
      lane: "lane3_human",
      permission: "REVIEW",
      reason: `Lane 2 AI-grounded policy for "${policy.targetColumn}" has no verified evidence note.`,
      formulaOrSource: policy.readableFormula,
      epistemicTag,
      humanSignedOff: false,
    };
  }

  return {
    key,
    targetColumn: policy.targetColumn,
    beforeValue: "",
    proposedValue:
      deterministicOutcome?.kind === "value" ? deterministicOutcome.value : null,
    lane: "lane3_human",
    permission: "REVIEW",
    reason: `Policy for "${policy.targetColumn}" is governed by Lane 3 human review.`,
    formulaOrSource: policy.readableFormula,
    epistemicTag,
    humanSignedOff: false,
  };
}
