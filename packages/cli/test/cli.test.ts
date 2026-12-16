import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { readSheet } from "read-excel-file/node";
import writeXlsxFile, { type Row as ExcelWriteRow } from "write-excel-file/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  evaluateHoldout,
  exportRestrictedSql,
  parseCsvTable,
  parseCycleId,
  parseFrozenRecipe,
} from "difftorule-core";
import { FIXTURE_PACKS } from "difftorule-fixtures";

const execFileAsync = promisify(execFile);

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI_PACKAGE_DIR = path.resolve(TEST_DIR, "..");
const REPO_ROOT = path.resolve(CLI_PACKAGE_DIR, "../..");
const CLI_ENTRY = path.join(CLI_PACKAGE_DIR, "dist/index.js");

interface CliRunResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

async function runCli(
  args: readonly string[],
  envOverrides?: Readonly<Record<string, string>>,
): Promise<CliRunResult> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [CLI_ENTRY, ...args], {
      cwd: REPO_ROOT,
      env: { ...process.env, ...envOverrides },
      maxBuffer: 10 * 1024 * 1024,
    });
    return { exitCode: 0, stdout, stderr };
  } catch (err: unknown) {
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      "stdout" in err &&
      "stderr" in err
    ) {
      const code = typeof err.code === "number" ? err.code : 1;
      const stdout = typeof err.stdout === "string" ? err.stdout : "";
      const stderr = typeof err.stderr === "string" ? err.stderr : "";
      return { exitCode: code, stdout, stderr };
    }
    throw err;
  }
}

function parseJsonStdout(stdout: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(stdout);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Expected JSON object on stdout");
  }
  return Object.fromEntries(Object.entries(parsed));
}

async function writeCsvAsXlsx(options: {
  readonly csvText: string;
  readonly filePath: string;
  readonly sheetName?: string;
  readonly dateColumns?: readonly string[];
}): Promise<void> {
  const table = parseCsvTable({
    csvText: options.csvText,
    cycleId: "xlsx-fixture",
    epistemicTag: "observed",
  });
  const dateColSet = new Set(options.dateColumns ?? []);
  const headerRow: ExcelWriteRow = table.columns.map((col) => ({
    value: col,
    type: String,
    fontWeight: "bold",
  }));
  const dataRows: ExcelWriteRow[] = table.rows.map((row) =>
    table.columns.map((col) => {
      const raw = row.cells[col] ?? "";
      if (dateColSet.has(col) && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        return {
          value: new Date(`${raw}T00:00:00.000Z`),
          type: Date,
          format: "yyyy-mm-dd",
        };
      }
      return {
        value: raw,
        type: String,
      };
    }),
  );

  await writeXlsxFile(
    [headerRow, ...dataRows],
    options.sheetName !== undefined ? { sheet: options.sheetName } : {},
  ).toFile(options.filePath);
}

describe("difftorule E2E", () => {
  let tmpDir = "";

  beforeAll(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "difftorule-cli-test-"));
  });

  afterAll(async () => {
    if (tmpDir.length > 0) {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("demo bpi2019 --json reproduces 678 predicates, 3 groups, 14 Apr-Dec errors on wrong rule, and 0 after FLAG clarification", async () => {
    const res = await runCli(["demo", "bpi2019", "--json"]);
    expect(res.exitCode).toBe(0);

    const payload = parseJsonStdout(res.stdout);
    expect(payload["pack"]).toBe("bpi2019");

    const discovery = payload["discovery"];
    expect(typeof discovery).toBe("object");
    if (typeof discovery !== "object" || discovery === null) return;

    const targets = Reflect.get(discovery, "targets");
    expect(Array.isArray(targets)).toBe(true);
    if (!Array.isArray(targets)) return;

    const targetReport = targets[0];
    expect(Reflect.get(targetReport, "predicatesScanned")).toBe(678);
    expect(Reflect.get(targetReport, "perfectRulesCount")).toBe(3);
    expect(Reflect.get(targetReport, "equivalenceGroupCount")).toBe(3);

    const spurious = payload["spuriousComparison"];
    expect(Reflect.get(spurious, "marchErrors")).toBe(0);
    expect(Reflect.get(spurious, "marchTotal")).toBe(31);
    expect(Reflect.get(spurious, "aprDecErrors")).toBe(14);
    expect(Reflect.get(spurious, "aprDecTotal")).toBe(275);

    const holdoutReport = payload["holdoutReport"];
    const overall = Reflect.get(holdoutReport, "overall");
    expect(Reflect.get(overall, "criticalViolations")).toBe(0);
    expect(Reflect.get(overall, "automaticPrecision")).toBe(1);
    expect(Reflect.get(overall, "automationCoverage")).toBe(1);

    const sqlExport = payload["sqlExport"];
    expect(String(Reflect.get(sqlExport, "modelSql"))).toContain("po_lines_created");
  });

  it("demo bpi2019 --corrupt-jan2 --json reproduces 9 wrong perfect rules", async () => {
    const res = await runCli(["demo", "bpi2019", "--corrupt-jan2", "--json"]);
    expect(res.exitCode).toBe(0);

    const payload = parseJsonStdout(res.stdout);
    const corrupted = payload["corruptedJan2"];
    expect(corrupted).toBeDefined();
    expect(Reflect.get(corrupted, "corruptedKey")).toBe("2018-01-02");
    expect(Reflect.get(corrupted, "perfectRulesCount")).toBe(9);
    expect(Reflect.get(corrupted, "trueRuleEjectedToNearOptimal")).toBe(true);
  });

  it("demo supplier-rescheduling and finance-reconciliation clearly label [recorded] next-cycle runs", async () => {
    const supplierRes = await runCli(["demo", "supplier-rescheduling", "--json"]);
    expect(supplierRes.exitCode).toBe(0);
    const supplierJson = parseJsonStdout(supplierRes.stdout);
    const supplierNext = supplierJson["nextCycle"];
    expect(Reflect.get(supplierNext, "mode")).toBe("recorded");
    expect(Reflect.get(supplierNext, "label")).toBe("[recorded]");

    const financeRes = await runCli(["demo", "finance-reconciliation", "--json"]);
    expect(financeRes.exitCode).toBe(0);
    const financeJson = parseJsonStdout(financeRes.stdout);
    const financeNext = financeJson["nextCycle"];
    expect(Reflect.get(financeNext, "mode")).toBe("recorded");
    expect(Reflect.get(financeNext, "label")).toBe("[recorded]");
  });

  it("discover --markdown prints Q(x), groups and flips without changing the JSON recipe", async () => {
    const jan = FIXTURE_PACKS.bpi2019.trainCycles[0];
    if (!jan) throw new Error("Missing January training cycle");
    const raw = path.join(tmpDir, "before.csv");
    const final = path.join(tmpDir, "after.csv");
    const out = path.join(tmpDir, "draft.json");
    await writeFile(raw, jan.rawCsv);
    await writeFile(final, jan.finalCsv);
    const result = await runCli([
      "discover", "--before", raw, "--after", final, "--keys", "date",
      "--targets", "high_volume_flag", "--cycle-id", "jan|a\nb", "--out", out, "--markdown",
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("### Target: high_volume_flag");
    expect(result.stdout).toContain("| 2 | 3 | 96.8% |");
    expect(result.stdout).toContain('| 1 | IF goods_received >= 1 THEN "FLAG" ELSE "NORMAL" | 0/31 |');
    expect(result.stdout).toContain("| Q(x) | Source | Q-score |");
    expect(result.stdout).toContain('what should "high_volume_flag" be? | counterfactual | 2 |');
    expect(result.stdout).toContain("| jan\\|a<br>b:2018-01-02 | NORMAL → FLAG | 3 → 9 | Yes |");
    const recipe = parseFrozenRecipe(JSON.parse(await readFile(out, "utf8")));
    expect(recipe.columnPolicies[0]?.humanApprovedAutoApply).toBe(false);
  });

  it("rejects conflicting discovery formats before writing a recipe", async () => {
    const out = path.join(tmpDir, "conflict.json");
    const result = await runCli([
      "discover", "--before", "before.csv", "--after", "after.csv", "--keys", "id",
      "--targets", "label", "--json", "--markdown", "--out", out,
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("either --markdown or --json");
    await expect(readFile(out)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("runs discover -> clarify -> export-sql -> eval -> apply end-to-end on temporary .csv files", async () => {
    const workDir = path.join(tmpDir, "csv-e2e");
    await mkdir(workDir, { recursive: true });
    const bpi = FIXTURE_PACKS.bpi2019;

    const janRawPath = path.join(workDir, "jan_raw.csv");
    const janFinalPath = path.join(workDir, "jan_final.csv");
    const marRawPath = path.join(workDir, "mar_raw.csv");
    const marFinalPath = path.join(workDir, "mar_final.csv");
    const draftRecipePath = path.join(workDir, "recipe_draft.json");
    const clarifiedRecipePath = path.join(workDir, "recipe_clarified.json");
    const unknownRecipePath = path.join(workDir, "recipe_unknown.json");
    const sqlPath = path.join(workDir, "model.sql");
    const appliedCsvPath = path.join(workDir, "mar_applied.csv");
    const auditReportPath = path.join(workDir, "audit.json");

    await writeFile(janRawPath, bpi.trainCycles[0]?.rawCsv ?? "", "utf8");
    await writeFile(janFinalPath, bpi.trainCycles[0]?.finalCsv ?? "", "utf8");
    await writeFile(marRawPath, bpi.holdoutCycle?.rawCsv ?? "", "utf8");
    await writeFile(marFinalPath, bpi.holdoutCycle?.finalCsv ?? "", "utf8");

    const discoverRes = await runCli([
      "discover",
      "--before",
      janRawPath,
      "--after",
      janFinalPath,
      "--keys",
      "date",
      "--targets",
      "high_volume_flag",
      "--out",
      draftRecipePath,
      "--json",
    ]);
    expect(discoverRes.exitCode).toBe(0);
    const draftRecipe = parseFrozenRecipe(
      JSON.parse(await readFile(draftRecipePath, "utf8")),
    );
    expect(draftRecipe.columnPolicies[0]?.humanApprovedAutoApply).toBe(false);

    const clarifyRes = await runCli([
      "clarify",
      "--recipe",
      draftRecipePath,
      "--before",
      janRawPath,
      "--after",
      janFinalPath,
      "--keys",
      "date",
      "--target",
      "high_volume_flag",
      "--answer",
      "FLAG",
      "--out",
      clarifiedRecipePath,
      "--json",
    ]);
    expect(clarifyRes.exitCode).toBe(0);
    const clarifiedRecipe = parseFrozenRecipe(
      JSON.parse(await readFile(clarifiedRecipePath, "utf8")),
    );
    expect(clarifiedRecipe.columnPolicies[0]?.humanApprovedAutoApply).toBe(true);
    expect(clarifiedRecipe.columnPolicies[0]?.readableFormula).toBe(
      'IF po_lines_created >= 10 THEN "FLAG" ELSE "NORMAL"',
    );

    const sqlRes = await runCli([
      "export-sql",
      "--recipe",
      clarifiedRecipePath,
      "--table",
      "bpi_daily",
      "--out",
      sqlPath,
    ]);
    expect(sqlRes.exitCode).toBe(0);
    const sqlText = await readFile(sqlPath, "utf8");
    expect(sqlText).toContain("FROM bpi_daily");
    expect(sqlText).toContain("po_lines_created");

    const evalRes = await runCli([
      "eval",
      "--recipe",
      clarifiedRecipePath,
      "--before",
      marRawPath,
      "--after",
      marFinalPath,
      "--json",
    ]);
    expect(evalRes.exitCode).toBe(0);
    const evalJson = parseJsonStdout(evalRes.stdout);
    const evalOverall = Reflect.get(evalJson["report"], "overall");
    expect(Reflect.get(evalOverall, "criticalViolations")).toBe(0);
    expect(Reflect.get(evalOverall, "automaticPrecision")).toBe(1);
    expect(Reflect.get(evalOverall, "automationCoverage")).toBe(1);

    const applyRes = await runCli([
      "apply",
      "--recipe",
      clarifiedRecipePath,
      "--input",
      marRawPath,
      "--out",
      appliedCsvPath,
      "--report",
      auditReportPath,
      "--json",
    ]);
    expect(applyRes.exitCode).toBe(0);
    const appliedTable = parseCsvTable({
      csvText: await readFile(appliedCsvPath, "utf8"),
      cycleId: "applied-mar",
      epistemicTag: "observed",
    });
    expect(appliedTable.rows).toHaveLength(31);
    const mar01 = appliedTable.rows.find((r) => r.cells["date"] === "2018-03-01");
    expect(mar01?.cells["high_volume_flag"]).toBe("FLAG");

    const auditJson = parseJsonStdout(await readFile(auditReportPath, "utf8"));
    expect(Reflect.get(auditJson["permissionCounts"], "allow")).toBe(31);

    // Unknown clarification escalates to lane3_human / abstain and warns on SQL export
    const unknownRes = await runCli([
      "clarify",
      "--recipe",
      draftRecipePath,
      "--before",
      janRawPath,
      "--after",
      janFinalPath,
      "--keys",
      "date",
      "--target",
      "high_volume_flag",
      "--answer",
      "unknown",
      "--out",
      unknownRecipePath,
    ]);
    expect(unknownRes.exitCode).toBe(0);
    const unknownRecipe = parseFrozenRecipe(
      JSON.parse(await readFile(unknownRecipePath, "utf8")),
    );
    expect(unknownRecipe.columnPolicies[0]?.preferredLane).toBe("lane3_human");
    expect(unknownRecipe.columnPolicies[0]?.expr.kind).toBe("abstain");

    const unknownSqlRes = await runCli([
      "export-sql",
      "--recipe",
      unknownRecipePath,
    ]);
    expect(unknownSqlRes.exitCode).toBe(0);
    expect(unknownSqlRes.stdout).toContain("Warnings (unsupported columns omitted from SQL):");
  });

  it("runs discover -> clarify -> export-sql -> eval -> apply on real .xlsx files preserving leading zeros and Date cells", async () => {
    const workDir = path.join(tmpDir, "xlsx-e2e");
    await mkdir(workDir, { recursive: true });
    const supplier = FIXTURE_PACKS["supplier-rescheduling"];
    const jan = supplier.trainCycles[0];
    const feb = supplier.trainCycles[1];
    expect(jan).toBeDefined();
    expect(feb).toBeDefined();
    if (!jan || !feb) return;

    const janRawXlsx = path.join(workDir, "jan_raw.xlsx");
    const janFinalXlsx = path.join(workDir, "jan_final.xlsx");
    const febRawXlsx = path.join(workDir, "feb_raw.xlsx");
    const febFinalXlsx = path.join(workDir, "feb_final.xlsx");
    const marRawXlsx = path.join(workDir, "mar_raw.xlsx");
    const marNotesCsv = path.join(workDir, "mar_notes.csv");
    const recipePath = path.join(workDir, "supplier_recipe.json");
    const sqlPath = path.join(workDir, "supplier.sql");
    const outNoExtractorXlsx = path.join(workDir, "mar_out_no_llm.xlsx");
    const outRecordedXlsx = path.join(workDir, "mar_out_recorded.xlsx");

    await writeCsvAsXlsx({
      csvText: jan.rawCsv,
      filePath: janRawXlsx,
      sheetName: "PO_Lines",
      dateColumns: ["requested_date", "delivery_date"],
    });
    await writeCsvAsXlsx({
      csvText: jan.finalCsv,
      filePath: janFinalXlsx,
      sheetName: "PO_Lines",
      dateColumns: ["requested_date", "delivery_date"],
    });
    await writeCsvAsXlsx({
      csvText: feb.rawCsv,
      filePath: febRawXlsx,
      sheetName: "PO_Lines",
      dateColumns: ["requested_date", "delivery_date"],
    });
    await writeCsvAsXlsx({
      csvText: feb.finalCsv,
      filePath: febFinalXlsx,
      sheetName: "PO_Lines",
      dateColumns: ["requested_date", "delivery_date"],
    });
    await writeCsvAsXlsx({
      csvText: supplier.nextCycle.rawCsv,
      filePath: marRawXlsx,
      sheetName: "PO_Lines",
      dateColumns: ["requested_date", "delivery_date"],
    });
    await writeFile(marNotesCsv, supplier.nextCycle.notesCsv ?? "", "utf8");

    const discoverRes = await runCli([
      "discover",
      "--before",
      janRawXlsx,
      "--after",
      janFinalXlsx,
      "--keys",
      "po_line_id",
      "--targets",
      "supplier_code,delay_days,escalation_level",
      "--predictors",
      "supplier_code,requested_date,delivery_date,ordered_qty,delay_days",
      "--sheet",
      "PO_Lines",
      "--out",
      recipePath,
    ]);
    expect(discoverRes.exitCode).toBe(0);

    // Clarify escalation_level on Feb cycle (which has delay_days=5 -> ESCALATE)
    const clarifyRes = await runCli([
      "clarify",
      "--recipe",
      recipePath,
      "--before",
      febRawXlsx,
      "--after",
      febFinalXlsx,
      "--keys",
      "po_line_id",
      "--target",
      "escalation_level",
      "--answer",
      "ESCALATE",
      "--sheet",
      "PO_Lines",
      "--out",
      recipePath,
    ]);
    expect(clarifyRes.exitCode).toBe(0);

    // Also approve supplier_code and delay_days via clarify
    const clarifySup = await runCli([
      "clarify",
      "--recipe",
      recipePath,
      "--before",
      febRawXlsx,
      "--after",
      febFinalXlsx,
      "--keys",
      "po_line_id",
      "--target",
      "supplier_code",
      "--answer",
      "SUP-ALPHA",
      "--sheet",
      "PO_Lines",
      "--out",
      recipePath,
    ]);
    expect(clarifySup.exitCode).toBe(0);

    const clarifyDelay = await runCli([
      "clarify",
      "--recipe",
      recipePath,
      "--before",
      febRawXlsx,
      "--after",
      febFinalXlsx,
      "--keys",
      "po_line_id",
      "--target",
      "delay_days",
      "--answer",
      "0",
      "--sheet",
      "PO_Lines",
      "--out",
      recipePath,
    ]);
    expect(clarifyDelay.exitCode).toBe(0);

    const sqlRes = await runCli([
      "export-sql",
      "--recipe",
      recipePath,
      "--out",
      sqlPath,
    ]);
    expect(sqlRes.exitCode).toBe(0);
    const sqlText = await readFile(sqlPath, "utf8");
    expect(sqlText).toContain("WITH stage_0 AS");

    const evalRes = await runCli([
      "eval",
      "--recipe",
      recipePath,
      "--before",
      febRawXlsx,
      "--after",
      febFinalXlsx,
      "--sheet",
      "PO_Lines",
      "--json",
    ]);
    expect(evalRes.exitCode).toBe(0);
    const evalJson = parseJsonStdout(evalRes.stdout);
    const overall = Reflect.get(evalJson["report"], "overall");
    expect(Reflect.get(overall, "criticalViolations")).toBe(0);
    expect(Reflect.get(overall, "automaticPrecision")).toBe(1);
    expect(Reflect.get(overall, "automationCoverage")).toBe(1);

    // Without live LLM or --recorded-demo, notes abstain safely to REVIEW
    const applyNoExtractor = await runCli([
      "apply",
      "--recipe",
      recipePath,
      "--input",
      marRawXlsx,
      "--notes",
      marNotesCsv,
      "--sheet",
      "PO_Lines",
      "--out",
      outNoExtractorXlsx,
      "--json",
    ]);
    expect(applyNoExtractor.exitCode).toBe(0);
    const noExtJson = parseJsonStdout(applyNoExtractor.stdout);
    expect(noExtJson["extractorMode"]).toBe("none");
    expect(Number(Reflect.get(noExtJson["permissionCounts"], "review"))).toBeGreaterThan(0);

    // With --recorded-demo, verified split delivery 00001023 resolves delay_days=10 and escalation_level=ESCALATE
    const applyRecorded = await runCli([
      "apply",
      "--recipe",
      recipePath,
      "--input",
      marRawXlsx,
      "--notes",
      marNotesCsv,
      "--sheet",
      "PO_Lines",
      "--recorded-demo",
      "--out",
      outRecordedXlsx,
      "--json",
    ]);
    expect(applyRecorded.exitCode).toBe(0);
    const recordedJson = parseJsonStdout(applyRecorded.stdout);
    expect(recordedJson["extractorMode"]).toBe("recorded");

    // Read output .xlsx back directly and verify leading-zero string preservation!
    const sheetRows = await readSheet(outRecordedXlsx);
    const headers = sheetRows[0]?.map((c) => String(c ?? "")) ?? [];
    const keyIdx = headers.indexOf("po_line_id");
    const supIdx = headers.indexOf("supplier_code");
    const delayIdx = headers.indexOf("delay_days");
    const escIdx = headers.indexOf("escalation_level");

    const row1021 = sheetRows.find((r) => r[keyIdx] === "00001021");
    expect(row1021).toBeDefined();
    expect(typeof row1021?.[keyIdx]).toBe("string");
    expect(row1021?.[keyIdx]).toBe("00001021");
    expect(row1021?.[supIdx]).toBe("SUP-ALPHA");
    expect(row1021?.[delayIdx]).toBe("0");
    expect(row1021?.[escIdx]).toBe("NONE");

    const row1023 = sheetRows.find((r) => r[keyIdx] === "00001023");
    expect(row1023?.[keyIdx]).toBe("00001023");
    expect(row1023?.[delayIdx]).toBe("10");
    expect(row1023?.[escIdx]).toBe("ESCALATE");
  });

  it("exits non-zero on invalid arguments or missing LLM API key env var", async () => {
    const unknownPack = await runCli(["demo", "does-not-exist"]);
    expect(unknownPack.exitCode).not.toBe(0);

    const invalidCorruptFlag = await runCli(["demo", "supplier-rescheduling", "--corrupt-jan2"]);
    expect(invalidCorruptFlag.exitCode).not.toBe(0);

    const recipeFile = path.join(REPO_ROOT, "recipes/bpi2019-daily/recipe.json");
    const rawFile = path.join(tmpDir, "missing_key_test.csv");
    await writeFile(rawFile, FIXTURE_PACKS.bpi2019.holdoutCycle?.rawCsv ?? "", "utf8");

    const missingEnvKey = await runCli(
      [
        "apply",
        "--recipe",
        recipeFile,
        "--input",
        rawFile,
        "--llm-url",
        "https://api.example.com/v1",
        "--llm-model",
        "gpt-4o-mini",
        "--llm-key-env",
        "DIFFTORULE_NONEXISTENT_KEY",
      ],
      { DIFFTORULE_NONEXISTENT_KEY: "" },
    );
    expect(missingEnvKey.exitCode).not.toBe(0);
    expect(missingEnvKey.stderr).toContain("DIFFTORULE_NONEXISTENT_KEY");
  });

  it("validates all starter recipes/*/recipe.json manifests against parseFrozenRecipe and executes them", async () => {
    const recipePaths = [
      "recipes/bpi2019-daily/recipe.json",
      "recipes/supplier-rescheduling/recipe.json",
      "recipes/finance-reconciliation/recipe.json",
    ];

    for (const relPath of recipePaths) {
      const fullPath = path.join(REPO_ROOT, relPath);
      const rawJson: unknown = JSON.parse(await readFile(fullPath, "utf8"));
      const recipe = parseFrozenRecipe(rawJson);
      const sql = exportRestrictedSql({ recipe });
      expect(sql.entries.length).toBeGreaterThan(0);
      expect(sql.entries.every((e) => e.supported)).toBe(true);
    }

    // Also run holdout evaluation on bpi2019-daily starter recipe
    const bpiRecipe = parseFrozenRecipe(
      JSON.parse(
        await readFile(path.join(REPO_ROOT, "recipes/bpi2019-daily/recipe.json"), "utf8"),
      ),
    );
    const bpiLater = FIXTURE_PACKS.bpi2019.laterEvaluationCycle;
    expect(bpiLater).toBeDefined();
    if (!bpiLater) return;

    const evalRes = await evaluateHoldout({
      recipe: bpiRecipe,
      cycles: [
        {
          cycleId: parseCycleId(bpiLater.cycleId),
          rawTable: parseCsvTable({
            csvText: bpiLater.rawCsv,
            cycleId: bpiLater.cycleId,
            epistemicTag: "observed",
          }),
          finalTable: parseCsvTable({
            csvText: bpiLater.finalCsv,
            cycleId: bpiLater.cycleId,
            epistemicTag: "observed",
          }),
        },
      ],
    });
    expect(evalRes.overall.criticalViolations).toBe(0);
    expect(evalRes.overall.automaticPrecision).toBe(1);
    expect(evalRes.overall.automationCoverage).toBe(1);
  });
});
