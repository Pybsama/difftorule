import type { ColumnName, FrozenRecipe, TableRow } from "@difftorule/core";
import readXlsxFile, { type CellValue, type Sheet } from "read-excel-file/browser";
import writeXlsxFile, { type Row } from "write-excel-file/browser";

export interface ParsedXlsxSheet {
  readonly name: string;
  readonly columns: readonly string[];
  readonly rows: readonly Readonly<Record<string, string>>[];
}

export type UploadedSpreadsheet =
  | {
      readonly kind: "csv";
      readonly fileName: string;
      readonly csvText: string;
    }
  | {
      readonly kind: "xlsx";
      readonly fileName: string;
      readonly sheets: readonly ParsedXlsxSheet[];
    };

function cellValueToString(cell: CellValue | null | undefined): string {
  if (cell === null || cell === undefined) {
    return "";
  }
  if (cell instanceof Date) {
    return cell.toISOString().slice(0, 10);
  }
  return String(cell);
}

function sheetToParsedSheet(sheet: Sheet): ParsedXlsxSheet {
  const nonEmptyRows = sheet.data.filter((row) =>
    row.some((cell) => cellValueToString(cell).trim().length > 0),
  );
  const [headerRow, ...dataRows] = nonEmptyRows;
  if (headerRow === undefined) {
    return { name: sheet.sheet, columns: [], rows: [] };
  }

  const columns = headerRow.map((cell, idx) => {
    const trimmed = cellValueToString(cell).trim();
    return trimmed.length > 0 ? trimmed : `column_${idx + 1}`;
  });

  const rows: Readonly<Record<string, string>>[] = dataRows.map((rawRow) => {
    const record: Record<string, string> = {};
    for (let i = 0; i < columns.length; i += 1) {
      const col = columns[i];
      if (col !== undefined) {
        record[col] = cellValueToString(rawRow[i] ?? null);
      }
    }
    return record;
  });

  return {
    name: sheet.sheet,
    columns,
    rows,
  };
}

export async function readUploadedSpreadsheet(file: File): Promise<UploadedSpreadsheet> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xlsm")) {
    const sheets = await readXlsxFile(file);
    const parsedSheets = sheets.map(sheetToParsedSheet);
    if (parsedSheets.length === 0) {
      throw new Error(`Workbook "${file.name}" contains no readable sheets.`);
    }
    return {
      kind: "xlsx",
      fileName: file.name,
      sheets: parsedSheets,
    };
  }

  const csvText = await file.text();
  return {
    kind: "csv",
    fileName: file.name,
    csvText,
  };
}

function escapeCsvField(value: string): string {
  if (
    value.includes(",") ||
    value.includes('"') ||
    value.includes("\n") ||
    value.includes("\r")
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function serializeTableToCsv(
  columns: readonly ColumnName[],
  rows: readonly TableRow[],
): string {
  const headerLine = columns.map((c) => escapeCsvField(c)).join(",");
  const dataLines = rows.map((row) =>
    columns.map((c) => escapeCsvField(row.cells[c] ?? "")).join(","),
  );
  return [headerLine, ...dataLines].join("\r\n") + "\r\n";
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsvFile(
  fileName: string,
  columns: readonly ColumnName[],
  rows: readonly TableRow[],
): void {
  const csv = serializeTableToCsv(columns, rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  triggerBlobDownload(blob, fileName.endsWith(".csv") ? fileName : `${fileName}.csv`);
}

export async function downloadXlsxFile(
  fileName: string,
  columns: readonly ColumnName[],
  rows: readonly TableRow[],
  sheetName = "next_cycle",
): Promise<void> {
  const headerRow: Row = columns.map((col) => ({
    value: String(col),
    type: String,
    fontWeight: "bold",
    backgroundColor: "#F1F5F9",
  }));

  const dataRows: Row[] = rows.map((row) =>
    columns.map((col) => ({
      value: row.cells[col] ?? "",
      type: String,
    })),
  );

  const safeName = fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`;
  await writeXlsxFile([headerRow, ...dataRows], { sheet: sheetName }).toFile(safeName);
}

export function downloadRecipeJson(recipe: FrozenRecipe): void {
  const json = JSON.stringify(recipe, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8;" });
  triggerBlobDownload(blob, `${recipe.recipeId}.recipe.json`);
}
