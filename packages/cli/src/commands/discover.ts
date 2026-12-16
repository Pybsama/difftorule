import {
  INPUT_LIMITS,
  buildFrozenRecipe,
  buildPolicyFromCandidate,
  runDiscoveryPipeline,
  type ApprovedColumnPolicy,
} from "difftorule-core";
import { formatTargetDiscoveryMarkdown, formatTargetDiscoverySummary } from "../format.js";
import {
  deriveCycleIdFromPath,
  deriveRecipeIdFromText,
  loadTableFile,
  parseCommaSeparatedList,
  writeJsonFile,
} from "../io.js";
import { parseDiscoverOptions } from "../validate.js";
import {
  buildHumanEscalationPolicy,
  inferPredictorColumns,
  parseCsvKeyList,
} from "./shared.js";

export async function runDiscoverCommand(rawOptions: unknown): Promise<void> {
  const opts = parseDiscoverOptions(rawOptions);
  const cycleId = opts.cycleId?.trim() || deriveCycleIdFromPath(opts.before, "cycle-1");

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
  const targetColumns = parseCsvKeyList(opts.targets);
  const predictorColumns =
    opts.predictors !== undefined
      ? parseCommaSeparatedList(opts.predictors)
      : inferPredictorColumns({
          rawColumns: rawTable.columns,
          finalColumns: finalTable.columns,
          keyColumns,
          maxPredictors: INPUT_LIMITS.MAX_PREDICTOR_COLUMNS,
        });

  const discovery = runDiscoveryPipeline({
    keyColumns,
    predictorColumns,
    targetColumns,
    trainCycles: [{ cycleId, rawTable, finalTable }],
  });

  const policies: ApprovedColumnPolicy[] = discovery.orderedReports.map((report, idx) => {
    const best = report.candidates[0];
    if (best === undefined) {
      return buildHumanEscalationPolicy({
        targetColumn: report.targetColumn,
        dependencyOrder: idx,
        reason: `No candidate rule synthesized for "${report.targetColumn}".`,
      });
    }
    return buildPolicyFromCandidate({
      candidate: best,
      allTargetColumns: discovery.targetColumns,
      dependencyOrder: idx,
      preferredLane: "lane1_deterministic",
      humanApprovedAutoApply: opts.approve,
    });
  });

  const recipeId = deriveRecipeIdFromText(
    opts.recipeId ?? opts.out?.replace(/\.json$/i, "") ?? "discovered_recipe",
  );
  const recipe = buildFrozenRecipe({
    recipeId,
    keyColumns: discovery.keyColumns,
    predictorColumns: discovery.predictorColumns,
    policies,
  });

  if (opts.out !== undefined) {
    await writeJsonFile(opts.out, recipe);
  }

  if (opts.markdown) {
    const sections = discovery.orderedReports.map(formatTargetDiscoveryMarkdown);
    process.stdout.write(`## Rule discovery (${discovery.pairs.length} matched pairs)\n\n${sections.join("\n\n")}\n`);
    return;
  }

  const payload = {
    recipe,
    outPath: opts.out ?? null,
    discovery: {
      keyColumns: discovery.keyColumns,
      predictorColumns: discovery.predictorColumns,
      targetColumns: discovery.targetColumns,
      matchedPairs: discovery.pairs.length,
      diffsCount: discovery.diffs.filter((d) => d.changed).length,
      targets: discovery.orderedReports.map((r) => ({
        targetColumn: r.targetColumn,
        predicatesScanned: r.predicatesScanned,
        programsEvaluated: r.programsEvaluated,
        searchTruncated: r.searchTruncated,
        perfectRulesCount: r.perfectRulesCount,
        nearOptimalRulesCount: r.nearOptimalRulesCount,
        unanimityAgreementRate: r.unanimityAgreementRate,
        equivalenceGroups: r.equivalenceGroups.map((g) => ({
          formula: g.representative.readableFormula,
          trainErrors: g.trainErrors,
          trainTotal: g.trainTotal,
          complexity: g.representative.complexity,
          memberCount: g.members.length,
        })),
        flipSensitivities: r.flipSensitivities,
        recommendedQuestion: r.recommendedQuestion,
      })),
    },
  };

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }

  process.stdout.write(
    `Discovery complete (keys=${discovery.keyColumns.join(",")}, predictors=${discovery.predictorColumns.join(",")}, pairs=${discovery.pairs.length})\n`,
  );
  for (const report of discovery.orderedReports) {
    process.stdout.write(`\n${formatTargetDiscoverySummary(report)}\n`);
  }
  process.stdout.write(
    `\nDraft recipe "${recipe.recipeId}" (humanApprovedAutoApply=${opts.approve}).\n`,
  );
  if (opts.out !== undefined) {
    process.stdout.write(`Wrote recipe to ${opts.out}\n`);
  }
}
