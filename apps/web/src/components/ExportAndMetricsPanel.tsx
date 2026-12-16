import { useState } from "react";
import type {
  FrozenRecipe,
  HoldoutMetricsReport,
  NextCycleExecutionResult,
  SqlExportResult,
} from "difftorule-core";
import { formatPercent, formatUsd } from "../model/workbench";
import {
  downloadCsvFile,
  downloadRecipeJson,
  downloadXlsxFile,
} from "../utils/spreadsheet";

interface ExportAndMetricsPanelProps {
  readonly recipe: FrozenRecipe;
  readonly execution: NextCycleExecutionResult;
  readonly holdoutReport: HoldoutMetricsReport | null;
  readonly sqlExport: SqlExportResult;
}

export function ExportAndMetricsPanel({
  recipe,
  execution,
  holdoutReport,
  sqlExport,
}: ExportAndMetricsPanelProps) {
  const [sqlVisible, setSqlVisible] = useState<boolean>(true);
  const [copiedSql, setCopiedSql] = useState<boolean>(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const handleDownloadCsv = (): void => {
    downloadCsvFile(
      `${recipe.recipeId}_${execution.cycleId}_output.csv`,
      execution.outputColumns,
      execution.outputRows,
    );
    setExportStatus("Downloaded next-cycle CSV (leading zeros preserved).");
  };

  const handleDownloadXlsx = (): void => {
    void (async () => {
      try {
        await downloadXlsxFile(
          `${recipe.recipeId}_${execution.cycleId}_output.xlsx`,
          execution.outputColumns,
          execution.outputRows,
          execution.cycleId,
        );
        setExportStatus("Downloaded next-cycle XLSX with string-typed IDs.");
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "XLSX export failed";
        setExportStatus(`XLSX export failed: ${msg}`);
      }
    })();
  };

  const handleDownloadRecipe = (): void => {
    downloadRecipeJson(recipe);
    setExportStatus(`Downloaded ${recipe.recipeId}.recipe.json.`);
  };

  const handleCopySql = (): void => {
    void (async () => {
      try {
        await navigator.clipboard.writeText(sqlExport.modelSql);
        setCopiedSql(true);
        window.setTimeout(() => setCopiedSql(false), 1800);
      } catch {
        setExportStatus("Clipboard access unavailable; select SQL manually.");
      }
    })();
  };

  return (
    <section className="wb-panel" aria-labelledby="step4-title">
      <div className="wb-panel-header">
        <div className="wb-panel-title-group">
          <div>
            <h2 id="step4-title" className="wb-panel-title">
              Export results
            </h2>
            <p className="wb-panel-subtitle">
              Save the output table or reuse the chosen rules as a JSON recipe.
            </p>
          </div>
        </div>
      </div>

      <div className="wb-panel-body">
        {holdoutReport !== null ? (
          <>
            <h3>Evaluation against labeled rows</h3>
            <div className="wb-stat-strip">
              <div className="wb-stat-card allow">
                <div className="wb-stat-label">Automatic precision</div>
                <div className="wb-stat-value">
                  {formatPercent(holdoutReport.overall.automaticPrecision)}
                </div>
                <div className="wb-stat-meta">Correct / automatic decisions</div>
              </div>
              <div className="wb-stat-card lane1">
                <div className="wb-stat-label">Automation coverage</div>
                <div className="wb-stat-value">
                  {formatPercent(holdoutReport.overall.automationCoverage)}
                </div>
                <div className="wb-stat-meta">Auto-applied cells</div>
              </div>
              <div className="wb-stat-card">
                <div className="wb-stat-label">Abstention rate</div>
                <div className="wb-stat-value">
                  {formatPercent(holdoutReport.overall.abstentionRate)}
                </div>
                <div className="wb-stat-meta">Routed to REVIEW / BLOCK</div>
              </div>
              <div className="wb-stat-card">
                <div className="wb-stat-label">False change rate</div>
                <div className="wb-stat-value">
                  {formatPercent(holdoutReport.overall.falseChangeRate)}
                </div>
                <div className="wb-stat-meta">On unchanged controls</div>
              </div>
              <div
                className={`wb-stat-card ${
                  holdoutReport.overall.criticalViolations > 0 ? "lane3" : "allow"
                }`}
              >
                <div className="wb-stat-label">Critical violations</div>
                <div className="wb-stat-value">
                  {holdoutReport.overall.criticalViolations}
                </div>
                <div className="wb-stat-meta">Wrong auto-applied cells</div>
              </div>
              <div className="wb-stat-card">
                <div className="wb-stat-label">Extra coverage from notes</div>
                <div className="wb-stat-value">
                  {formatPercent(holdoutReport.overall.aiContributionDelta)}
                </div>
                <div className="wb-stat-meta mono">
                  {holdoutReport.overall.totalModelTokens} tok ·{" "}
                  {formatUsd(holdoutReport.overall.totalModelUsd)}
                </div>
              </div>
              <div className="wb-stat-card">
                <div className="wb-stat-label">Est. review time</div>
                <div className="wb-stat-value">
                  {holdoutReport.overall.estimatedVerificationMinutes}m
                </div>
                <div className="wb-stat-meta mono">
                  Assumes 1.5 min per deferred cell
                </div>
              </div>
            </div>

            <div className="wb-table-wrap">
              <table className="wb-table">
                <thead>
                  <tr>
                    <th>Holdout Cycle</th>
                    <th>Target</th>
                    <th>Rows</th>
                    <th>Correct Auto</th>
                    <th>Incorrect Auto</th>
                    <th>Abstained</th>
                    <th>Precision</th>
                    <th>Coverage</th>
                  </tr>
                </thead>
                <tbody>
                  {holdoutReport.breakdowns.map((b) => (
                    <tr key={`${b.cycleId}-${b.targetColumn}`}>
                      <td className="mono">{b.cycleId}</td>
                      <td className="mono">{b.targetColumn}</td>
                      <td className="mono">{b.totalRows}</td>
                      <td className="mono">{b.correctAutomaticCount}</td>
                      <td
                        className="mono"
                        style={{
                          color:
                            b.incorrectAutomaticCount > 0
                              ? "var(--lane3-fg)"
                              : "var(--allow-fg)",
                          fontWeight: 600,
                        }}
                      >
                        {b.incorrectAutomaticCount}
                      </td>
                      <td className="mono">{b.abstainedCount}</td>
                      <td className="mono">{formatPercent(b.automaticPrecision)}</td>
                      <td className="mono">{formatPercent(b.automationCoverage)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="wb-callout">
            No holdout labels are available for this dataset. Review the decisions before exporting.
          </div>
        )}

        <div className="wb-toolbar">
          <div className="wb-toolbar-group">
            <button type="button" className="wb-btn wb-btn-primary" onClick={handleDownloadCsv}>
              Download CSV
            </button>
            <button type="button" className="wb-btn" onClick={handleDownloadXlsx}>
              Download XLSX
            </button>
            <button type="button" className="wb-btn" onClick={handleDownloadRecipe}>
              Download recipe.json
            </button>
            <button
              type="button"
              className="wb-btn"
              onClick={() => setSqlVisible((prev) => !prev)}
            >
              {sqlVisible ? "Hide SQL" : "Show SQL"}
            </button>
          </div>
          {exportStatus !== null && (
            <span className="wb-pill wb-pill-allow">{exportStatus}</span>
          )}
        </div>

        {sqlVisible && (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div className="wb-toolbar">
              <div>
                <strong style={{ fontSize: "13px" }}>
                  SQL expressions
                </strong>
                <div style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                  Only supported deterministic expressions are included. The table lists any exclusions.
                </div>
              </div>
              <button type="button" className="wb-btn wb-btn-sm" onClick={handleCopySql}>
                {copiedSql ? "Copied SQL" : "Copy SQL"}
              </button>
            </div>

            <div className="wb-table-wrap">
              <table className="wb-table">
                <thead>
                  <tr>
                    <th>Target Column</th>
                    <th>SQL Export Support</th>
                    <th>Compiled Expression / Unsupported Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {sqlExport.entries.map((entry) => (
                    <tr key={entry.targetColumn}>
                      <td className="mono">{entry.targetColumn}</td>
                      <td>
                        {entry.supported ? (
                          <span className="wb-pill wb-pill-allow">Supported</span>
                        ) : (
                          <span className="wb-pill wb-pill-block">Excluded</span>
                        )}
                      </td>
                      <td className="mono" style={{ fontSize: "12px" }}>
                        {entry.supported
                          ? entry.sqlExpression
                          : entry.unsupportedReason ?? "Unsupported in restricted SQL"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <pre className="wb-code-block">{sqlExport.modelSql}</pre>
          </div>
        )}
      </div>
    </section>
  );
}
