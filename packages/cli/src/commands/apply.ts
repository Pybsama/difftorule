import { executeNextCycle } from "@difftorule/core";
import { formatNextCycleSummary } from "../format.js";
import {
  deriveCycleIdFromPath,
  loadFrozenRecipeFile,
  loadNotesFile,
  loadTableFile,
  writeJsonFile,
  writeTableFile,
} from "../io.js";
import { parseApplyOptions } from "../validate.js";
import { resolveExtractorFromFlags } from "./shared.js";

export async function runApplyCommand(rawOptions: unknown): Promise<void> {
  const opts = parseApplyOptions(rawOptions);
  const recipe = await loadFrozenRecipeFile(opts.recipe);
  const cycleId = opts.cycleId?.trim() || deriveCycleIdFromPath(opts.input, "next-cycle");

  const rawTable = await loadTableFile({
    filePath: opts.input,
    cycleId,
    epistemicTag: "observed",
    ...(opts.sheet !== undefined ? { sheet: opts.sheet } : {}),
  });

  const notes =
    opts.notes !== undefined
      ? await loadNotesFile(opts.notes, opts.sheet)
      : undefined;

  const { extractor, extractorMode } = resolveExtractorFromFlags({
    llmUrl: opts.llmUrl,
    llmModel: opts.llmModel,
    llmKeyEnv: opts.llmKeyEnv,
    recordedDemo: opts.recordedDemo,
  });

  const execution = await executeNextCycle({
    recipe,
    rawTable,
    ...(notes !== undefined ? { notes } : {}),
    ...(extractor !== undefined ? { extractor } : {}),
  });

  if (opts.out !== undefined) {
    await writeTableFile({
      filePath: opts.out,
      columns: execution.outputColumns,
      rows: execution.outputRows,
    });
  }

  const auditReport = {
    recipeId: recipe.recipeId,
    cycleId: execution.cycleId,
    extractorMode,
    alignment: execution.alignment,
    laneCounts: execution.laneCounts,
    permissionCounts: execution.permissionCounts,
    tokenTotals: execution.tokenTotals,
    traces: execution.traces,
    ...(opts.out !== undefined ? { outPath: opts.out } : {}),
  };

  if (opts.report !== undefined) {
    await writeJsonFile(opts.report, auditReport);
  }

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(auditReport, null, 2)}\n`);
    return;
  }

  process.stdout.write(`${formatNextCycleSummary(execution, extractorMode)}\n`);
  if (notes !== undefined && extractorMode === "none") {
    process.stdout.write(
      "Note: --notes supplied without --llm-url/--llm-model or --recorded-demo; evidence-backed rows routed to REVIEW.\n",
    );
  }
  if (opts.out !== undefined) {
    process.stdout.write(`Wrote output table to ${opts.out}\n`);
  }
  if (opts.report !== undefined) {
    process.stdout.write(`Wrote audit report to ${opts.report}\n`);
  }
}
