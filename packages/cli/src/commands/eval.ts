import { evaluateHoldout, parseCycleId } from "@difftorule/core";
import { formatHoldoutReport } from "../format.js";
import {
  deriveCycleIdFromPath,
  loadFrozenRecipeFile,
  loadNotesFile,
  loadTableFile,
} from "../io.js";
import { parseEvalOptions } from "../validate.js";
import { resolveExtractorFromFlags } from "./shared.js";

export async function runEvalCommand(rawOptions: unknown): Promise<void> {
  const opts = parseEvalOptions(rawOptions);
  const recipe = await loadFrozenRecipeFile(opts.recipe);
  const cycleId = parseCycleId(
    opts.cycleId?.trim() || deriveCycleIdFromPath(opts.before, "holdout"),
  );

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

  const report = await evaluateHoldout({
    recipe,
    cycles: [
      {
        cycleId,
        rawTable,
        finalTable,
        ...(notes !== undefined ? { notes } : {}),
        ...(extractor !== undefined ? { extractor } : {}),
      },
    ],
  });

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({ extractorMode, report }, null, 2)}\n`,
    );
    return;
  }

  process.stdout.write(`${formatHoldoutReport(report)}\n`);
  if (notes !== undefined && extractorMode === "none") {
    process.stdout.write(
      "Note: --notes supplied without --llm-url/--llm-model or --recorded-demo; note-backed rows abstained to human review.\n",
    );
  }
}
