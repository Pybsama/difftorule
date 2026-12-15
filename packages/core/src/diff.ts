import type { AlignmentResult, ColumnName, RowDiff } from "./types.js";

export function diffAlignedPairs(options: {
  aligned: AlignmentResult;
  targetColumns: readonly ColumnName[];
}): readonly RowDiff[] {
  const { aligned, targetColumns } = options;
  const diffs: RowDiff[] = [];

  for (const pair of aligned.matched) {
    for (const targetColumn of targetColumns) {
      const beforeValue = pair.rawRow.cells[targetColumn] ?? "";
      const afterValue = pair.finalRow.cells[targetColumn] ?? "";
      diffs.push({
        cycleId: aligned.cycleId,
        key: pair.key,
        rawRow: pair.rawRow,
        finalRow: pair.finalRow,
        targetColumn,
        beforeValue,
        afterValue,
        changed: beforeValue !== afterValue,
      });
    }
  }

  return diffs;
}
