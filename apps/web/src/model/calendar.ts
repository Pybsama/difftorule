import { evaluateExpr, type CandidateRule, type TableData } from "difftorule-core";
import type { ParsedScenarioBundle } from "../worker/protocol";

export function compareDays(bundle: ParsedScenarioBundle, rules: readonly CandidateRule[]) {
  const { holdoutCycle, laterEvaluationCycle } = bundle;
  if (!holdoutCycle || !laterEvaluationCycle) return [];
  const cycles = [...bundle.trainCycles, holdoutCycle, laterEvaluationCycle];

  function pair(raw: TableData, final: TableData) {
    const labels = new Map(final.rows.map(row => [row.cells.date, row.cells.high_volume_flag]));
    return raw.rows.map(row => ({ row, expected: labels.get(row.cells.date) }));
  }

  const pairs = cycles.flatMap(cycle => pair(cycle.rawTable, cycle.finalTable));
  return rules.filter(rule => rule.trainErrors === 0).map(rule => {
    const days = pairs.map(({ row, expected }) => {
      const result = evaluateExpr(rule.expr, { row, resolvedColumns: {} });
      const predicted = result.kind === "value" ? result.value : "REVIEW";
      return {
        date: row.cells.date ?? "", expected, predicted, mismatch: expected !== predicted,
        lines: row.cells.po_lines_created, receipts: row.cells.goods_received,
      };
    });
    return {
      rule,
      condition: rule.readableFormula.split(" THEN ")[0]?.replace(/^IF /, "").replace(">=", "≥"),
      days,
      errors: days.filter(day => day.mismatch).length,
      march: days.filter(day => day.mismatch && day.date.startsWith("2018-03")).length,
    };
  });
}
