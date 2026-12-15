import {
  encodeCompositeKey,
  type AlignmentResult,
  type BusinessKey,
  type ColumnName,
  type CycleId,
  type MatchedRowPair,
  type QuarantinedRowEvent,
  type StructuralRowEvent,
  type TableData,
  type TableRow,
} from "./types.js";

function assertKeyColumnsExist(
  table: TableData,
  keyColumns: readonly [ColumnName, ...ColumnName[]],
  side: "raw" | "final",
): void {
  const columnSet = new Set<ColumnName>(table.columns);
  for (const col of keyColumns) {
    if (!columnSet.has(col)) {
      throw new Error(`Key column "${col}" is missing from ${side} table`);
    }
  }
}

function indexRowsByKey(options: {
  table: TableData;
  keyColumns: readonly [ColumnName, ...ColumnName[]];
  side: "raw" | "final";
  cycleId: CycleId;
  quarantined: QuarantinedRowEvent[];
}): Map<BusinessKey, TableRow[]> {
  const byKey = new Map<BusinessKey, TableRow[]>();

  for (const row of options.table.rows) {
    const parts = options.keyColumns.map((col) => row.cells[col] ?? "");
    const hasEmptyPart = parts.some((part) => part.trim().length === 0);
    const encoded = hasEmptyPart ? null : encodeCompositeKey(parts);

    if (encoded === null) {
      options.quarantined.push({
        kind: "missing_key",
        cycleId: options.cycleId,
        side: options.side,
        rowIndex: row.rowIndex,
        row,
        reason: hasEmptyPart
          ? `Missing or empty key cell in ${options.side} row ${row.rowIndex}`
          : `Composite key exceeds maximum encoded length in ${options.side} row ${row.rowIndex}`,
      });
      continue;
    }

    const existing = byKey.get(encoded);
    if (existing !== undefined) {
      existing.push(row);
    } else {
      byKey.set(encoded, [row]);
    }
  }

  return byKey;
}

function countReorderedMatches(matchedByRawOrder: readonly MatchedRowPair[]): number {
  if (matchedByRawOrder.length <= 1) {
    return 0;
  }

  const byFinalOrder = [...matchedByRawOrder].sort(
    (a, b) => a.finalRow.rowIndex - b.finalRow.rowIndex,
  );
  const finalRankByKey = new Map<BusinessKey, number>();
  for (let i = 0; i < byFinalOrder.length; i += 1) {
    const pair = byFinalOrder[i];
    if (pair !== undefined) {
      finalRankByKey.set(pair.key, i);
    }
  }

  let reordered = 0;
  for (let rawRank = 0; rawRank < matchedByRawOrder.length; rawRank += 1) {
    const pair = matchedByRawOrder[rawRank];
    if (pair !== undefined && finalRankByKey.get(pair.key) !== rawRank) {
      reordered += 1;
    }
  }
  return reordered;
}

export function alignTables(options: {
  rawTable: TableData;
  finalTable: TableData;
  keyColumns: readonly [ColumnName, ...ColumnName[]];
}): AlignmentResult {
  const { rawTable, finalTable, keyColumns } = options;
  assertKeyColumnsExist(rawTable, keyColumns, "raw");
  assertKeyColumnsExist(finalTable, keyColumns, "final");

  const cycleId = rawTable.cycleId;
  const quarantined: QuarantinedRowEvent[] = [];

  const rawByKey = indexRowsByKey({
    table: rawTable,
    keyColumns,
    side: "raw",
    cycleId,
    quarantined,
  });
  const finalByKey = indexRowsByKey({
    table: finalTable,
    keyColumns,
    side: "final",
    cycleId,
    quarantined,
  });

  const allKeys = new Set<BusinessKey>([...rawByKey.keys(), ...finalByKey.keys()]);
  const matched: MatchedRowPair[] = [];
  const structuralChanges: StructuralRowEvent[] = [];

  for (const key of allKeys) {
    const rawRows = rawByKey.get(key) ?? [];
    const finalRows = finalByKey.get(key) ?? [];

    if (rawRows.length > 1 || finalRows.length > 1) {
      quarantined.push({
        kind: "duplicate_key",
        cycleId,
        key,
        rawRows,
        finalRows,
        reason: `Duplicate business key "${key}" (${rawRows.length} raw, ${finalRows.length} final); entire group quarantined`,
      });
      continue;
    }

    const rawRow = rawRows[0];
    const finalRow = finalRows[0];

    if (rawRow !== undefined && finalRow !== undefined) {
      matched.push({
        kind: "matched",
        cycleId,
        key,
        rawRow,
        finalRow,
      });
    } else if (finalRow !== undefined) {
      structuralChanges.push({
        kind: "added",
        cycleId,
        key,
        finalRow,
      });
    } else if (rawRow !== undefined) {
      structuralChanges.push({
        kind: "deleted",
        cycleId,
        key,
        rawRow,
      });
    }
  }

  matched.sort((a, b) => a.rawRow.rowIndex - b.rawRow.rowIndex);
  const reorderedCount = countReorderedMatches(matched);

  return {
    cycleId,
    keyColumns,
    matched,
    quarantined,
    structuralChanges,
    reorderedCount,
  };
}
