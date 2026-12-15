import {
  applyClarificationAnswer,
  buildFrozenRecipe,
  buildPolicyFromCandidate,
  parseColumnName,
  runDiscoveryPipeline,
  type ApprovedColumnPolicy,
} from "@difftorule/core";
import {
  deriveCycleIdFromPath,
  loadFrozenRecipeFile,
  loadTableFile,
  parseCommaSeparatedList,
  writeJsonFile,
} from "../io.js";
import { parseClarifyOptions } from "../validate.js";
import {
  buildHumanEscalationPolicy,
  findPolicyByTarget,
  parseCsvKeyList,
} from "./shared.js";

export async function runClarifyCommand(rawOptions: unknown): Promise<void> {
  const opts = parseClarifyOptions(rawOptions);
  const recipe = await loadFrozenRecipeFile(opts.recipe);
  const targetColumn = parseColumnName(opts.target.trim());

  const existingPolicy = findPolicyByTarget(recipe, targetColumn);
  if (existingPolicy === undefined) {
    throw new Error(
      `Target column "${targetColumn}" does not exist in recipe "${recipe.recipeId}".`,
    );
  }

  const cycleId = deriveCycleIdFromPath(opts.before, "clarify-cycle");
  const rawTable = await loadTableFile({
    filePath: opts.before,
    cycleId,
    epistemicTag: "observed",
    ...(opts.sheet !== undefined ? { sheet: opts.sheet } : {}),
  });
  const finalTable = await loadTableFile({
    filePath: opts.after,
    cycleId,
    epistemicTag: "observed",
    ...(opts.sheet !== undefined ? { sheet: opts.sheet } : {}),
  });

  const keyColumns = parseCsvKeyList(opts.keys);
  const predictorColumns =
    opts.predictors !== undefined
      ? parseCommaSeparatedList(opts.predictors)
      : [...recipe.predictorColumns];
  const allTargetColumns = recipe.columnPolicies.map((p) => p.targetColumn);

  const discovery = runDiscoveryPipeline({
    keyColumns,
    predictorColumns,
    targetColumns: allTargetColumns,
    trainCycles: [{ cycleId, rawTable, finalTable }],
  });

  const report = discovery.reports[targetColumn];
  if (report === undefined) {
    throw new Error(`Discovery produced no report for target "${targetColumn}".`);
  }

  const isUnknown = opts.answer.trim().toLowerCase() === "unknown";
  let nextTargetPolicy: ApprovedColumnPolicy;
  let clarificationSummary: string;
  let eliminatedGroupsCount = 0;

  if (isUnknown) {
    nextTargetPolicy = buildHumanEscalationPolicy({
      targetColumn,
      dependencyOrder: existingPolicy.dependencyOrder,
      reason: `User answered "unknown" for "${targetColumn}"; routed to Lane 3 human review.`,
      existingPolicy,
    });
    clarificationSummary = nextTargetPolicy.readableFormula;
  } else if (report.recommendedQuestion !== null) {
    const result = applyClarificationAnswer({
      question: report.recommendedQuestion,
      answer: { kind: "value", value: opts.answer },
      candidates: report.candidates,
      equivalenceGroups: report.equivalenceGroups,
    });
    eliminatedGroupsCount = result.eliminatedGroups.length;

    const chosen = result.remainingCandidates[0];
    if (result.shouldAbstainToHuman || chosen === undefined) {
      nextTargetPolicy = buildHumanEscalationPolicy({
        targetColumn,
        dependencyOrder: existingPolicy.dependencyOrder,
        reason: result.reason,
        existingPolicy,
      });
      clarificationSummary = result.reason;
    } else {
      nextTargetPolicy = buildPolicyFromCandidate({
        candidate: chosen,
        allTargetColumns,
        dependencyOrder: existingPolicy.dependencyOrder,
        preferredLane: "lane1_deterministic",
        humanApprovedAutoApply: opts.approve,
        datedExceptions: existingPolicy.datedExceptions,
      });
      clarificationSummary = result.reason;
    }
  } else {
    const topCandidate = report.candidates[0];
    if (topCandidate === undefined) {
      nextTargetPolicy = buildHumanEscalationPolicy({
        targetColumn,
        dependencyOrder: existingPolicy.dependencyOrder,
        reason: `No candidate rules available for "${targetColumn}"; routed to Lane 3 human review.`,
        existingPolicy,
      });
      clarificationSummary = nextTargetPolicy.readableFormula;
    } else {
      nextTargetPolicy = buildPolicyFromCandidate({
        candidate: topCandidate,
        allTargetColumns,
        dependencyOrder: existingPolicy.dependencyOrder,
        preferredLane: "lane1_deterministic",
        humanApprovedAutoApply: opts.approve,
        datedExceptions: existingPolicy.datedExceptions,
      });
      clarificationSummary = `No ambiguity question needed; retained "${topCandidate.readableFormula}".`;
    }
  }

  const updatedPolicies = recipe.columnPolicies.map((policy) =>
    policy.targetColumn === targetColumn ? nextTargetPolicy : policy,
  );

  const updatedRecipe = buildFrozenRecipe({
    recipeId: recipe.recipeId,
    createdAt: recipe.createdAt,
    keyColumns: recipe.keyColumns,
    predictorColumns: recipe.predictorColumns,
    policies: updatedPolicies,
  });

  const outPath = opts.out ?? opts.recipe;
  await writeJsonFile(outPath, updatedRecipe);

  const payload = {
    recipe: updatedRecipe,
    outPath,
    targetColumn,
    answer: opts.answer,
    selectedLane: nextTargetPolicy.preferredLane,
    humanApprovedAutoApply: nextTargetPolicy.humanApprovedAutoApply,
    selectedFormula: nextTargetPolicy.readableFormula,
    eliminatedGroupsCount,
    summary: clarificationSummary,
  };

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }

  process.stdout.write(`Clarified target "${targetColumn}" with answer "${opts.answer}":\n`);
  process.stdout.write(`  Lane: ${nextTargetPolicy.preferredLane} | Auto-apply: ${nextTargetPolicy.humanApprovedAutoApply}\n`);
  process.stdout.write(`  Policy: ${nextTargetPolicy.readableFormula}\n`);
  process.stdout.write(`  ${clarificationSummary}\n`);
  process.stdout.write(`  Wrote recipe to ${outPath}\n`);
}
