import { useState } from "react";
import type {
  FrozenRecipe,
  HoldoutMetricsReport,
  NextCycleExecutionResult,
  SqlExportResult,
} from "@difftorule/core";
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
          <span className="wb-step-num">04</span>
          <div>
            <h2 id="step4-title" className="wb-panel-title">
              Deliverable Export &amp; Blind Holdout Metrics
            </h2>
            <p className="wb-panel-subtitle">
              Download governed next-cycle spreadsheets, portable{" "}
              <span className="mono">recipe.json</span>, or restricted{" "}
              <span className="mono">dbt</span>-ready SQL.
            </p>
          </div>
        </div>
        <span className="wb-tag wb-tag-measured">Measured Export &amp; Eval</span>
      </div>

      <div className="wb-panel-body">
        {holdoutReport !== null ? (
          <>
            <div className="wb-stat-strip">
              <div className="wb-stat-card allow">
                <div className="wb-stat-label">Automatic Precision</div>
                <div className="wb-stat-value">
                  {formatPercent(holdoutReport.overall.automaticPrecision)}
                </div>
                <div className="wb-stat-meta">Correct / Auto-Applied</div>
              </div>
              <div className="wb-stat-card lane1">
                <div className="wb-stat-label">Automation Coverage</div>
                <div className="wb-stat-value">
                  {formatPercent(holdoutReport.overall.automationCoverage)}
                </div>
                <div className="wb-stat-meta">Auto-applied rows</div>
              </div>
              <div className="wb-stat-card">
                <div className="wb-stat-label">Abstention Rate</div>
                <div className="wb-stat-value">
                  {formatPercent(holdoutReport.overall.abstentionRate)}
                </div>
                <div className="wb-stat-meta">Routed to REVIEW / BLOCK</div>
              </div>
              <div className="wb-stat-card">
                <div className="wb-stat-label">False-Change Rate</div>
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
                <div className="wb-stat-label">Critical Violations</div>
                <div className="wb-stat-value">
                  {holdoutReport.overall.criticalViolations}
                </div>
                <div className="wb-stat-meta">Wrong auto-applied cells</div>
              </div>
              <div className="wb-stat-card">
                <div className="wb-stat-label">AI Delta</div>
                <div className="wb-stat-value">
                  {formatPercent(holdoutReport.overall.aiContributionDelta)}
                </div>
                <div className="wb-stat-meta mono">
                  {holdoutReport.overall.totalModelTokens} tok ·{" "}
                  {formatUsd(holdoutReport.overall.totalModelUsd)}
                </div>
              </div>
              <div className="wb-stat-card">
                <div className="wb-stat-label">Verification Tax</div>
                <div className="wb-stat-value">
                  {holdoutReport.overall.estimatedVerificationMinutes}m
                </div>
                <div className="wb-stat-meta mono">
                  vs {holdoutReport.overall.baselineManualMinutes}m manual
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
            No labeled blind holdout ground-truth table is attached for{" "}
            <span className="mono">{execution.cycleId}</span>; next-cycle output is ready below for
            review and export.
          </div>
        )}

        <div className="wb-toolbar">
          <div className="wb-toolbar-group">
            <button type="button" className="wb-btn wb-btn-primary" onClick={handleDownloadCsv}>
              Download Next-Cycle CSV
            </button>
            <button type="button" className="wb-btn" onClick={handleDownloadXlsx}>
              Download Next-Cycle XLSX
            </button>
            <button type="button" className="wb-btn" onClick={handleDownloadRecipe}>
              Download recipe.json
            </button>
            <button
              type="button"
              className="wb-btn"
              onClick={() => setSqlVisible((prev) => !prev)}
            >
              {sqlVisible ? "Hide Restricted SQL" : "Inspect Restricted SQL"}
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
                  Restricted SQL Export (<span className="mono">dbt</span>-ready CTE pipeline)
                </strong>
                <div style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                  Only deterministic <span className="mono">lane1_deterministic</span> policies
                  compile to SQL; Lane 2 / Lane 3 / non-exportable rules report{" "}
                  <span className="mono">supported: false</span> explicitly.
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
                          <span className="wb-pill wb-pill-allow">supported: true</span>
                        ) : (
                          <span className="wb-pill wb-pill-block">supported: false</span>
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
