#!/usr/bin/env node
import { Command } from "commander";
import { runApplyCommand } from "./commands/apply.js";
import { runClarifyCommand } from "./commands/clarify.js";
import { runDemoCommand } from "./commands/demo.js";
import { runDiscoverCommand } from "./commands/discover.js";
import { runEvalCommand } from "./commands/eval.js";
import { runExportSqlCommand } from "./commands/export-sql.js";

const program = new Command();

program
  .name("difftorule")
  .description(
    "Discover recurring operational rules from spreadsheet diffs, resolve ambiguity with Q(x), evaluate blind holdouts, apply 3-lane updates, and export restricted SQL.",
  )
  .version("0.1.0");

program
  .command("demo")
  .description("Run an end-to-end DiffToRule demonstration pack")
  .argument(
    "[pack]",
    "Demo pack: bpi2019 | supplier-rescheduling | finance-reconciliation",
    "bpi2019",
  )
  .option("--corrupt-jan2", "Flip 2018-01-02 label on BPI-2019 to show 9 spurious rules", false)
  .option("--json", "Emit structured JSON output", false)
  .action(async (pack: string, options: unknown) => {
    await runDemoCommand(pack, options);
  });

program
  .command("discover")
  .description("Discover candidate rules, equivalence groups, flip sensitivity, and Q(x) from raw vs final tables")
  .requiredOption("--before <file>", "Path to raw/before .csv or .xlsx table")
  .requiredOption("--after <file>", "Path to final/after .csv or .xlsx table")
  .requiredOption("--keys <cols>", "Comma-separated key column names")
  .requiredOption("--targets <cols>", "Comma-separated target column names")
  .option("--predictors <cols>", "Comma-separated predictor column names")
  .option("--sheet <name>", "Worksheet name for .xlsx inputs")
  .option("--out <recipe.json>", "Write candidate FrozenRecipe JSON to path")
  .option("--recipe-id <id>", "Recipe identifier for the generated manifest")
  .option("--cycle-id <id>", "Cycle identifier for the training pair")
  .option("--approve", "Approve auto-apply on discovered Lane 1 policies", false)
  .option("--markdown", "Print discovery and Q(x) tables in Markdown", false)
  .option("--json", "Emit structured JSON output", false)
  .action(async (options: unknown) => {
    await runDiscoverCommand(options);
  });

program
  .command("clarify")
  .description("Apply an authoritative Q(x) clarification answer (or 'unknown') to a recipe")
  .requiredOption("--recipe <file>", "Path to existing recipe JSON")
  .requiredOption("--before <file>", "Path to raw/before .csv or .xlsx table")
  .requiredOption("--after <file>", "Path to final/after .csv or .xlsx table")
  .requiredOption("--keys <cols>", "Comma-separated key column names")
  .requiredOption("--target <col>", "Target column being clarified")
  .requiredOption("--answer <value|unknown>", "Clarification value or 'unknown' to escalate to human review")
  .option("--predictors <cols>", "Comma-separated predictor column names")
  .option("--sheet <name>", "Worksheet name for .xlsx inputs")
  .option("--out <recipe.json>", "Output recipe JSON path (defaults to overwriting --recipe)")
  .option("--no-approve", "Keep humanApprovedAutoApply=false even after clarification")
  .option("--json", "Emit structured JSON output", false)
  .action(async (options: unknown) => {
    await runClarifyCommand(options);
  });

program
  .command("eval")
  .description("Evaluate a frozen recipe against a blind holdout cycle")
  .requiredOption("--recipe <file>", "Path to frozen recipe JSON")
  .requiredOption("--before <file>", "Path to holdout raw .csv or .xlsx table")
  .requiredOption("--after <file>", "Path to holdout final .csv or .xlsx table")
  .option("--notes <file>", "Optional unstructured notes .csv or .xlsx file")
  .option("--sheet <name>", "Worksheet name for .xlsx inputs")
  .option("--cycle-id <id>", "Cycle identifier for holdout reporting")
  .option("--recorded-demo", "Use RecordedEvidenceExtractor for fixture demos [recorded]", false)
  .option("--llm-url <url>", "OpenAI-compatible chat completions endpoint URL")
  .option("--llm-model <model>", "Model name for live extraction")
  .option("--llm-key-env <ENV_VAR>", "Environment variable holding the LLM API key (default OPENAI_API_KEY)")
  .option("--json", "Emit structured JSON output", false)
  .action(async (options: unknown) => {
    await runEvalCommand(options);
  });

program
  .command("apply")
  .description("Execute a frozen recipe on a new cycle with independent permission gating")
  .requiredOption("--recipe <file>", "Path to frozen recipe JSON")
  .requiredOption("--input <file>", "Path to new raw .csv or .xlsx table")
  .option("--notes <file>", "Optional unstructured notes .csv or .xlsx file")
  .option("--sheet <name>", "Worksheet name for .xlsx inputs")
  .option("--out <file>", "Write updated table to .csv or .xlsx")
  .option("--report <file>", "Write execution audit report JSON")
  .option("--cycle-id <id>", "Cycle identifier for execution traces")
  .option("--recorded-demo", "Use RecordedEvidenceExtractor for fixture demos [recorded]", false)
  .option("--llm-url <url>", "OpenAI-compatible chat completions endpoint URL")
  .option("--llm-model <model>", "Model name for live extraction")
  .option("--llm-key-env <ENV_VAR>", "Environment variable holding the LLM API key (default OPENAI_API_KEY)")
  .option("--json", "Emit structured JSON output", false)
  .action(async (options: unknown) => {
    await runApplyCommand(options);
  });

program
  .command("export-sql")
  .description("Export deterministic Lane 1 policies from a frozen recipe to restricted SQL")
  .requiredOption("--recipe <file>", "Path to frozen recipe JSON")
  .option("--table <name>", "Source table name in FROM clause", "raw_input")
  .option("--out <file>", "Write SQL query to file")
  .option("--json", "Emit structured JSON output", false)
  .action(async (options: unknown) => {
    await runExportSqlCommand(options);
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Error: ${message}\n`);
  process.exitCode = 1;
});
