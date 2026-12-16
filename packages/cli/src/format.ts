import type {
  HoldoutMetricsReport,
  NextCycleExecutionResult,
  SqlExportResult,
  TargetSynthesisReport,
} from "difftorule-core";

export function formatAsciiTable(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  const widths = headers.map((h, colIdx) => {
    let maxW = h.length;
    for (const row of rows) {
      const cellLen = (row[colIdx] ?? "").length;
      if (cellLen > maxW) maxW = cellLen;
    }
    return maxW;
  });

  const renderRow = (cells: readonly string[]): string =>
    `| ${cells.map((c, idx) => c.padEnd(widths[idx] ?? 0, " ")).join(" | ")} |`;

  const separator = `+-${widths.map((w) => "-".repeat(w)).join("-+-")}-+`;
  return [separator, renderRow(headers), separator, ...rows.map(renderRow), separator].join("\n");
}

export function formatPct(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatTargetDiscoverySummary(report: TargetSynthesisReport): string {
  const lines: string[] = [];
  lines.push(`Target: ${report.targetColumn}`);
  lines.push(
    `  Predicates scanned: ${report.predicatesScanned} | Programs evaluated: ${report.programsEvaluated} | Perfect rules: ${report.perfectRulesCount} | Equivalence groups: ${report.equivalenceGroups.length} | Unanimity: ${formatPct(report.unanimityAgreementRate)}`,
  );
  if (report.searchTruncated) {
    lines.push(`  Search truncated: ${report.truncationReasons.join("; ")}`);
  }

  if (report.equivalenceGroups.length > 0) {
    const groupRows = report.equivalenceGroups.slice(0, 8).map((group, idx) => [
      String(idx + 1),
      group.representative.readableFormula,
      `${group.trainErrors}/${group.trainTotal}`,
      String(group.representative.complexity),
      String(group.members.length),
    ]);
    lines.push(
      formatAsciiTable(
        ["Group", "Representative Formula", "Errors", "Complexity", "Members"],
        groupRows,
      ),
    );
  }

  if (report.flipSensitivities.length > 0) {
    const flipRows = report.flipSensitivities.slice(0, 5).map((flip) => [
      `${flip.cycleId}:${flip.key}`,
      `${flip.originalValue} -> ${flip.flippedValue}`,
      `${flip.previousPerfectCount} -> ${flip.flippedPerfectCount}`,
      flip.trueRuleEjectedToNearOptimal ? "YES" : "NO",
    ]);
    lines.push("  Single-Row Flip Sensitivity (top rows):");
    lines.push(
      formatAsciiTable(
        ["Cycle:Key", "Label Flip", "Perfect Rules", "Best Ejected"],
        flipRows,
      ),
    );
  }

  if (report.recommendedQuestion !== null) {
    const q = report.recommendedQuestion;
    lines.push(`  Distinguishing Question Q(x) [${q.source}, Q-score=${q.qScore}]:`);
    lines.push(`    ${q.promptText}`);
    for (const bucket of q.optionBuckets) {
      lines.push(
        `    - If "${bucket.predictedOutput}": ${bucket.formulas.slice(0, 3).join(" | ")}`,
      );
    }
  } else {
    lines.push("  Distinguishing Question Q(x): None needed (unanimous across probes).");
  }

  return lines.join("\n");
}

// Keep spreadsheet text in one Markdown cell, even for composite keys and multiline labels.
function markdownCell(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replace(/[\\|`*\[\]~]/g, "\\$&")
    .replace(/\r\n?|\n/g, "<br>");
}

function markdownTable(headers: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.map(markdownCell).join(" | ")} |`;
  return [line(headers), line(headers.map(() => "---")), ...rows.map(line)].join("\n");
}

export function formatTargetDiscoveryMarkdown(report: TargetSynthesisReport): string {
  const sections = [
    `### Target: ${markdownCell(report.targetColumn)}`,
    markdownTable(
      ["Equivalence groups", "Perfect rules", "Unanimity (unanimityAgreementRate)"],
      [[String(report.equivalenceGroups.length), String(report.perfectRulesCount), formatPct(report.unanimityAgreementRate)]],
    ),
  ];
  if (report.searchTruncated) {
    sections.push(`**Search truncated:** ${markdownCell(report.truncationReasons.join("; "))}`);
  }

  const question = report.recommendedQuestion;
  sections.push(
    question === null
      ? "**Q(x):** No question recommended."
      : markdownTable(
          ["Q(x)", "Source", "Q-score"],
          [[question.promptText, question.source, String(question.qScore)]],
        ),
  );

  if (report.equivalenceGroups.length > 0) {
    sections.push(markdownTable(
      ["Group", "Representative formula", "Errors", "Complexity", "Members"],
      report.equivalenceGroups.map((group, index) => [
        String(index + 1),
        group.representative.readableFormula,
        `${group.trainErrors}/${group.trainTotal}`,
        String(group.representative.complexity),
        String(group.members.length),
      ]),
    ));
  }

  if (report.flipSensitivities.length > 0) {
    sections.push(markdownTable(
      ["Cycle:Key", "Label flip", "Perfect rules", "Best ejected"],
      report.flipSensitivities.map((flip) => [
        `${flip.cycleId}:${flip.key}`,
        `${flip.originalValue} → ${flip.flippedValue}`,
        `${flip.previousPerfectCount} → ${flip.flippedPerfectCount}`,
        flip.trueRuleEjectedToNearOptimal ? "Yes" : "No",
      ]),
    ));
  } else {
    sections.push("No single-row flip sensitivities reported.");
  }
  return sections.join("\n\n");
}

export function formatHoldoutReport(report: HoldoutMetricsReport): string {
  const lines: string[] = [];
  lines.push(`Holdout Evaluation (recipe: ${report.recipeId})`);
  const rows = report.breakdowns.map((b) => [
    b.cycleId,
    b.targetColumn,
    String(b.totalRows),
    `${b.correctAutomaticCount}/${b.automaticAppliedCount}`,
    String(b.incorrectAutomaticCount),
    String(b.abstainedCount),
    formatPct(b.automaticPrecision),
    formatPct(b.automationCoverage),
  ]);
  lines.push(
    formatAsciiTable(
      [
        "Cycle",
        "Target",
        "Rows",
        "Auto OK/Applied",
        "Errors",
        "Abstained",
        "Precision",
        "Coverage",
      ],
      rows,
    ),
  );
  lines.push(
    `Overall: precision=${formatPct(report.overall.automaticPrecision)}, coverage=${formatPct(report.overall.automationCoverage)}, abstention=${formatPct(report.overall.abstentionRate)}, falseChange=${formatPct(report.overall.falseChangeRate)}, criticalViolations=${report.overall.criticalViolations}, tokens=${report.overall.totalModelTokens} ($${report.overall.totalModelUsd.toFixed(6)})`,
  );
  lines.push(
    `Verification effort: ${report.overall.estimatedVerificationMinutes} min vs ${report.overall.baselineManualMinutes} min manual baseline`,
  );
  return lines.join("\n");
}

export function formatNextCycleSummary(
  result: NextCycleExecutionResult,
  extractorMode: "live_llm" | "recorded" | "none",
): string {
  const lines: string[] = [];
  const modeTag =
    extractorMode === "recorded"
      ? "[recorded]"
      : extractorMode === "live_llm"
        ? "[live_llm]"
        : "[no_extractor]";
  lines.push(`Next Cycle Execution: ${result.cycleId} ${modeTag}`);
  lines.push(
    `  Matched rows: ${result.alignment.matchedCount} | Quarantined events: ${result.alignment.quarantined.length}`,
  );
  lines.push(
    `  Lanes: L1=${result.laneCounts.lane1Deterministic}, L2=${result.laneCounts.lane2AiGrounded}, L3=${result.laneCounts.lane3Human}`,
  );
  lines.push(
    `  Permissions: ALLOW=${result.permissionCounts.allow}, REVIEW=${result.permissionCounts.review}, BLOCK=${result.permissionCounts.block}`,
  );
  lines.push(
    `  Tokens: L1=${result.tokenTotals.lane1Tokens}, L2=${result.tokenTotals.lane2InputTokens + result.tokenTotals.lane2OutputTokens} ($${result.tokenTotals.lane2EstimatedUsd.toFixed(6)})`,
  );

  const traceRows = result.traces.slice(0, 24).map((t) => [
    t.key,
    t.targetColumn,
    t.lane,
    t.permission,
    t.beforeValue,
    t.proposedValue ?? "(abstain)",
    t.reason.slice(0, 64),
  ]);
  if (traceRows.length > 0) {
    lines.push(
      formatAsciiTable(
        ["Key", "Target", "Lane", "Gate", "Before", "Proposed", "Reason"],
        traceRows,
      ),
    );
  }
  return lines.join("\n");
}

export function formatSqlExportSummary(result: SqlExportResult): string {
  const lines: string[] = [result.modelSql];
  const unsupported = result.entries.filter((e) => !e.supported);
  if (unsupported.length > 0) {
    lines.push("");
    lines.push("Warnings (unsupported columns omitted from SQL):");
    for (const entry of unsupported) {
      lines.push(
        `  - ${entry.targetColumn}: ${entry.unsupportedReason ?? "Unsupported expression or lane"}`,
      );
    }
  }
  return lines.join("\n");
}
