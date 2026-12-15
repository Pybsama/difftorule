import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import Papa from "papaparse";
import { readSheet, type CellValue } from "read-excel-file/node";
import writeXlsxFile, { type Row as ExcelWriteRow } from "write-excel-file/node";
import {
  EvidenceNoteSchema,
  INPUT_LIMITS,
  parseCsvTable,
  parseFrozenRecipe,
  parseNotesCsv,
  tableFromRows,
  type ColumnName,
  type EvidenceEpistemicTag,
  type EvidenceNote,
  type FrozenRecipe,
  type TableData,
  type TableRow,
} from "@difftorule/core";

export function formatExcelCell(value: CellValue | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) {
      return "";
    }
    const year = String(value.getUTCFullYear()).padStart(4, "0");
    const month = String(value.getUTCMonth() + 1).padStart(2, "0");
    const day = String(value.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  if (typeof value === "number") {
    return Object.is(value, -0) ? "0" : String(value);
  }
  if (typeof value === "boolean") {
    return String(value);
  }
  return value;
}

export function parseCommaSeparatedList(raw: string): string[] {
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function deriveCycleIdFromPath(filePath: string, fallback = "cycle-1"): string {
  const base = path.basename(filePath, path.extname(filePath)).trim();
  return base.length > 0 ? base : fallback;
}

export function deriveRecipeIdFromText(raw: string, fallback = "discovered_recipe"): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

export async function loadTableFile(options: {
  readonly filePath: string;
  readonly cycleId: string;
  readonly epistemicTag: EvidenceEpistemicTag;
  readonly sheet?: string;
}): Promise<TableData> {
  const ext = path.extname(options.filePath).toLowerCase();
  if (ext === ".csv") {
    const csvText = await readFile(options.filePath, "utf8");
    return parseCsvTable({
      csvText,
      cycleId: options.cycleId,
      epistemicTag: options.epistemicTag,
    });
  }

  if (ext === ".xlsx") {
    const sheetData =
      options.sheet !== undefined
        ? await readSheet(options.filePath, options.sheet)
        : await readSheet(options.filePath);

    const [rawHeader, ...rawRows] = sheetData;
    if (rawHeader === undefined || rawHeader.length === 0) {
      throw new Error(`XLSX file "${options.filePath}" is empty or missing a header row`);
    }

    const columns = rawHeader.map((cell) => formatExcelCell(cell).trim());
    while (columns.length > 0 && columns[columns.length - 1] === "") {
      columns.pop();
    }
    if (columns.length === 0) {
      throw new Error(`XLSX file "${options.filePath}" has no non-empty column headers`);
    }

    const rows: Record<string, string>[] = [];
    for (const rawRow of rawRows) {
      const cells: Record<string, string> = {};
      let hasContent = false;
      for (let i = 0; i < columns.length; i += 1) {
        const col = columns[i];
        if (col === undefined) continue;
        const formatted = formatExcelCell(rawRow[i]);
        if (formatted.length > 0) {
          hasContent = true;
        }
        cells[col] = formatted;
      }
      if (hasContent) {
        rows.push(cells);
      }
    }

    return tableFromRows({
      cycleId: options.cycleId,
      columns,
      rows,
      epistemicTag: options.epistemicTag,
    });
  }

  throw new Error(
    `Unsupported table format "${ext || "(none)"}" for "${options.filePath}". Expected .csv or .xlsx.`,
  );
}

const NOTE_FIELD_BY_HEADER: Readonly<
  Record<string, "evidenceId" | "businessKey" | "timestamp" | "source" | "text">
> = {
  evidence_id: "evidenceId",
  evidenceid: "evidenceId",
  business_key: "businessKey",
  businesskey: "businessKey",
  timestamp: "timestamp",
  source: "source",
  text: "text",
};

export async function loadNotesFile(
  filePath: string,
  sheet?: string,
): Promise<readonly EvidenceNote[]> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".csv") {
    const csvText = await readFile(filePath, "utf8");
    return parseNotesCsv(csvText);
  }

  if (ext === ".xlsx") {
    const sheetData =
      sheet !== undefined ? await readSheet(filePath, sheet) : await readSheet(filePath);
    const [rawHeader, ...rawRows] = sheetData;
    if (rawHeader === undefined) {
      return [];
    }
    if (rawRows.length > INPUT_LIMITS.MAX_ROWS) {
      throw new Error(
        `Notes row count ${rawRows.length} exceeds limit of ${INPUT_LIMITS.MAX_ROWS}`,
      );
    }

    const fieldIndex = new Map<
      "evidenceId" | "businessKey" | "timestamp" | "source" | "text",
      number
    >();
    for (let i = 0; i < rawHeader.length; i += 1) {
      const header = formatExcelCell(rawHeader[i]).trim().toLowerCase();
      const mapped = NOTE_FIELD_BY_HEADER[header];
      if (mapped !== undefined) {
        fieldIndex.set(mapped, i);
      }
    }

    const evidenceIdIdx = fieldIndex.get("evidenceId");
    const businessKeyIdx = fieldIndex.get("businessKey");
    const timestampIdx = fieldIndex.get("timestamp");
    const sourceIdx = fieldIndex.get("source");
    const textIdx = fieldIndex.get("text");

    if (
      evidenceIdIdx === undefined ||
      businessKeyIdx === undefined ||
      timestampIdx === undefined ||
      sourceIdx === undefined ||
      textIdx === undefined
    ) {
      throw new Error(
        `Notes XLSX "${filePath}" is missing required columns (evidence_id, business_key, timestamp, source, text)`,
      );
    }

    return rawRows
      .filter((row) => row.some((cell) => formatExcelCell(cell).trim().length > 0))
      .map((row) =>
        EvidenceNoteSchema.parse({
          evidenceId: formatExcelCell(row[evidenceIdIdx]),
          businessKey: formatExcelCell(row[businessKeyIdx]),
          timestamp: formatExcelCell(row[timestampIdx]),
          source: formatExcelCell(row[sourceIdx]),
          text: formatExcelCell(row[textIdx]),
        }),
      );
  }

  throw new Error(
    `Unsupported notes format "${ext || "(none)"}" for "${filePath}". Expected .csv or .xlsx.`,
  );
}

export async function writeTableFile(options: {
  readonly filePath: string;
  readonly columns: readonly ColumnName[];
  readonly rows: readonly TableRow[];
}): Promise<void> {
  const ext = path.extname(options.filePath).toLowerCase();
  await mkdir(path.dirname(options.filePath), { recursive: true });

  if (ext === ".csv") {
    const csv = Papa.unparse({
      fields: [...options.columns],
      data: options.rows.map((row) => options.columns.map((col) => row.cells[col] ?? "")),
    });
    await writeFile(options.filePath, `${csv}\n`, "utf8");
    return;
  }

  if (ext === ".xlsx") {
    const headerRow: ExcelWriteRow = options.columns.map((col) => ({
      value: col,
      type: String,
      fontWeight: "bold",
    }));
    const dataRows: ExcelWriteRow[] = options.rows.map((row) =>
      options.columns.map((col) => ({
        value: row.cells[col] ?? "",
        type: String,
      })),
    );
    await writeXlsxFile([headerRow, ...dataRows]).toFile(options.filePath);
    return;
  }

  throw new Error(
    `Unsupported output format "${ext || "(none)"}" for "${options.filePath}". Expected .csv or .xlsx.`,
  );
}

export async function loadFrozenRecipeFile(filePath: string): Promise<FrozenRecipe> {
  const text = await readFile(filePath, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Invalid JSON";
    throw new Error(`Failed to parse recipe JSON "${filePath}": ${msg}`);
  }
  return parseFrozenRecipe(parsed);
}

export async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export async function writeTextFile(filePath: string, content: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content, "utf8");
}
