import { parseRawCsvMatrix, tableFromRows } from "./ingest.js";
import { INPUT_LIMITS, parseColumnName, type EvidenceEpistemicTag, type TableData } from "./types.js";

type SheetCell = string | number | boolean | Date | null;

export type SapIbpPlanningViewOptions = {
  readonly cycleId: string;
  readonly epistemicTag: EvidenceEpistemicTag;
  /** Exact leading header names in source order. All following columns are periods. */
  readonly dimensionColumns: readonly string[];
} & (
  | { readonly csvText: string; readonly delimiter?: "," | ";" | "\t" }
  | { readonly sheetRows: readonly (readonly SheetCell[])[] }
);

function sheetText(cell: SheetCell): string {
  if (cell === null) return "";
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell);
}

function planningRows(options: SapIbpPlanningViewOptions, dimensions: readonly string[]) {
  const isHeader = (row: readonly string[]) =>
    dimensions.every((name, index) => row[index]?.trim() === name);

  if ("sheetRows" in options) {
    const rows = options.sheetRows.map(row => row.map(sheetText));
    const start = rows.findIndex(isHeader);
    if (start >= 0) return rows.slice(start);
  } else {
    // Metadata rows can be narrower than the grid, so use the configured header as the signal.
    const delimiters = options.delimiter ? [options.delimiter] : [";", ",", "\t"];
    let parseError: unknown;
    for (const delimiter of delimiters) {
      try {
        const rows = parseRawCsvMatrix(options.csvText, delimiter);
        const start = rows.findIndex(isHeader);
        if (start >= 0) return rows.slice(start);
      } catch (error) {
        parseError ??= error;
      }
    }
    if (parseError) throw parseError;
  }
  throw new Error(`SAP IBP header not found for dimensions: ${dimensions.join(", ")}`);
}

/** Unpivot a planning view without interpreting locale-specific quantities or period labels. */
export function normalizeSapIbpPlanningView(options: SapIbpPlanningViewOptions): TableData {
  const dimensions = options.dimensionColumns.map(name => parseColumnName(name.trim()));
  if (!dimensions.length) throw new Error("SAP IBP requires at least one dimension");
  const columns = [...dimensions, "period", "value"];
  if (new Set(columns).size !== columns.length || columns.includes("__proto__")) {
    throw new Error("Duplicate or reserved SAP IBP dimension name");
  }
  const [header, ...data] = planningRows(options, dimensions);
  if (!header || header.length <= dimensions.length) throw new Error("Missing SAP IBP period columns");
  const periods = header.slice(dimensions.length).map(label => label.trim());
  if (periods.includes("") || new Set(periods).size !== periods.length) {
    throw new Error("Blank or duplicate SAP IBP period label");
  }

  const rows: Record<string, string>[] = [];
  for (const [index, source] of data.entries()) {
    if (source.length !== header.length) {
      throw new Error(`SAP IBP data row ${index + 1} has ${source.length} columns; expected ${header.length}`);
    }
    if (source.every(cell => !cell.trim())) continue;
    if (rows.length + periods.length > INPUT_LIMITS.MAX_ROWS) {
      throw new Error(`Expanded SAP IBP row count exceeds limit of ${INPUT_LIMITS.MAX_ROWS}`);
    }
    const attributes = Object.fromEntries(dimensions.map((name, i) => [name, source[i] ?? ""]));
    for (const [i, period] of periods.entries()) {
      rows.push({ ...attributes, period, value: source[dimensions.length + i] ?? "" });
    }
  }
  return tableFromRows({ cycleId: options.cycleId, epistemicTag: options.epistemicTag, columns, rows });
}
