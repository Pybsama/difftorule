import { exportRestrictedSql } from "@difftorule/core";
import { formatSqlExportSummary } from "../format.js";
import { loadFrozenRecipeFile, writeTextFile } from "../io.js";
import { parseExportSqlOptions } from "../validate.js";

export async function runExportSqlCommand(rawOptions: unknown): Promise<void> {
  const opts = parseExportSqlOptions(rawOptions);
  const recipe = await loadFrozenRecipeFile(opts.recipe);
  const result = exportRestrictedSql({
    recipe,
    ...(opts.table !== undefined ? { sourceTableName: opts.table } : {}),
  });

  if (opts.out !== undefined) {
    await writeTextFile(opts.out, `${result.modelSql}\n`);
  }

  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({ ...result, outPath: opts.out ?? null }, null, 2)}\n`,
    );
    return;
  }

  process.stdout.write(`${formatSqlExportSummary(result)}\n`);
  if (opts.out !== undefined) {
    process.stdout.write(`\nWrote restricted SQL to ${opts.out}\n`);
  }
}
