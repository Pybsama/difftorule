import { useMemo, useState } from "react";
import type {
  AlignmentResult,
  ColumnName,
  QuarantinedRowEvent,
  RowDiff,
} from "@difftorule/core";

interface DiffAlignmentPanelProps {
  readonly keyColumns: readonly ColumnName[];
  readonly targetColumns: readonly ColumnName[];
  readonly alignments: readonly AlignmentResult[];
  readonly diffs: readonly RowDiff[];
  readonly nextCycleQuarantined: readonly QuarantinedRowEvent[];
  readonly nextCycleId: string;
}

export function DiffAlignmentPanel({
  keyColumns,
  targetColumns,
  alignments,
  diffs,
  nextCycleQuarantined,
  nextCycleId,
}: DiffAlignmentPanelProps) {
  const [selectedCycle, setSelectedCycle] = useState<string>("all");
  const [onlyChanged, setOnlyChanged] = useState<boolean>(false);
  const [selectedTarget, setSelectedTarget] = useState<string>("all");

  const stats = useMemo(() => {
    const matchedRows = alignments.reduce((acc, a) => acc + a.matched.length, 0);
    const reorderedRows = alignments.reduce((acc, a) => acc + a.reorderedCount, 0);
    const trainQuarantined = alignments.reduce((acc, a) => acc + a.quarantined.length, 0);
    const totalQuarantined = trainQuarantined + nextCycleQuarantined.length;
    const changedTargets = diffs.filter((d) => d.changed).length;
    const unchangedControls = diffs.filter((d) => !d.changed).length;

    return {
      matchedRows,
      reorderedRows,
      totalQuarantined,
      changedTargets,
      unchangedControls,
    };
  }, [alignments, diffs, nextCycleQuarantined]);

  const cycleIds = useMemo(
    () => alignments.map((a) => a.cycleId),
    [alignments],
  );

  const filteredDiffs = useMemo(() => {
    return diffs.filter((d) => {
      if (selectedCycle !== "all" && d.cycleId !== selectedCycle) return false;
      if (selectedTarget !== "all" && d.targetColumn !== selectedTarget) return false;
      if (onlyChanged && !d.changed) return false;
      return true;
    });
  }, [diffs, onlyChanged, selectedCycle, selectedTarget]);

  const allQuarantined = useMemo(() => {
    const trainEvents = alignments.flatMap((a) => a.quarantined);
    return [...trainEvents, ...nextCycleQuarantined];
  }, [alignments, nextCycleQuarantined]);

  const displayedDiffs = filteredDiffs.slice(0, 120);

  return (
    <section className="wb-panel" aria-labelledby="step1-title">
      <div className="wb-panel-header">
        <div className="wb-panel-title-group">
          <span className="wb-step-num">01</span>
          <div>
            <h2 id="step1-title" className="wb-panel-title">
              Diff &amp; Alignment Quarantine
            </h2>
            <p className="wb-panel-subtitle">
              Keyed by <span className="mono">{keyColumns.join(" + ")}</span> with leading zeros
              preserved; duplicate or missing keys are quarantined, never row-aligned.
            </p>
          </div>
        </div>
        <span className="wb-tag wb-tag-measured">Measured Alignment</span>
      </div>

      <div className="wb-panel-body">
        <div className="wb-stat-strip">
          <div className="wb-stat-card">
            <div className="wb-stat-label">Matched Rows</div>
            <div className="wb-stat-value">{stats.matchedRows}</div>
            <div className="wb-stat-meta">Across {alignments.length} training cycle(s)</div>
          </div>
          <div className="wb-stat-card lane2">
            <div className="wb-stat-label">Changed Targets</div>
            <div className="wb-stat-value">{stats.changedTargets}</div>
            <div className="wb-stat-meta">Before != After cells</div>
          </div>
          <div className="wb-stat-card">
            <div className="wb-stat-label">Unchanged Controls</div>
            <div className="wb-stat-value">{stats.unchangedControls}</div>
            <div className="wb-stat-meta">Negative examples retained</div>
          </div>
          <div className="wb-stat-card">
            <div className="wb-stat-label">Reordered Rows</div>
            <div className="wb-stat-value">{stats.reorderedRows}</div>
            <div className="wb-stat-meta">Matched safely by key</div>
          </div>
          <div className={`wb-stat-card ${stats.totalQuarantined > 0 ? "lane3" : ""}`}>
            <div className="wb-stat-label">Quarantined Keys</div>
            <div className="wb-stat-value">{stats.totalQuarantined}</div>
            <div className="wb-stat-meta">
              {stats.totalQuarantined > 0
                ? "Blocked from silent align"
                : "No duplicate/missing keys"}
            </div>
          </div>
        </div>

        {allQuarantined.length > 0 && (
          <div className="wb-callout wb-callout-lane3">
            <div className="wb-toolbar" style={{ marginBottom: "6px" }}>
              <strong>
                Quarantined Key Integrity Guard ({allQuarantined.length} group
                {allQuarantined.length === 1 ? "" : "s"})
              </strong>
              <span className="wb-pill wb-pill-block">NEVER SILENTLY ALIGNED BY POSITION</span>
            </div>
            <p style={{ margin: "0 0 8px", color: "var(--ink-secondary)" }}>
              Duplicate or missing business keys cannot be unambiguously matched by row index.
              DiffToRule quarantines the entire key group and routes it to Lane 3 Human Governance.
            </p>
            <div className="wb-xray-list">
              {allQuarantined.map((ev, idx) => {
                if (ev.kind === "duplicate_key") {
                  return (
                    <div key={`q-dup-${ev.cycleId}-${ev.key}-${idx}`} className="wb-xray-card is-block">
                      <div className="wb-xray-head">
                        <span>
                          Cycle <span className="mono">{ev.cycleId}</span>
                          {ev.cycleId === nextCycleId ? " (Next Cycle)" : ""} · Key{" "}
                          <span className="mono">{ev.key}</span>
                        </span>
                        <span className="wb-pill wb-pill-block">
                          DUPLICATE_KEY ({ev.rawRows.length} raw / {ev.finalRows.length} final)
                        </span>
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                        {ev.reason}
                      </div>
                      <div className="wb-table-wrap">
                        <table className="wb-table">
                          <thead>
                            <tr>
                              <th>Row #</th>
                              {Object.keys(ev.rawRows[0]?.cells ?? {}).map((col) => (
                                <th key={col}>{col}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {ev.rawRows.map((row) => (
                              <tr key={row.rowIndex}>
                                <td className="mono">{row.rowIndex + 1}</td>
                                {Object.entries(row.cells).map(([col, val]) => (
                                  <td key={col} className="mono">
                                    {val}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={`q-miss-${ev.cycleId}-${ev.rowIndex}-${idx}`} className="wb-xray-card is-block">
                    <div className="wb-xray-head">
                      <span>
                        Cycle <span className="mono">{ev.cycleId}</span> · Row{" "}
                        <span className="mono">#{ev.rowIndex + 1}</span>
                      </span>
                      <span className="wb-pill wb-pill-block">MISSING_KEY ({ev.side})</span>
                    </div>
                    <div style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                      {ev.reason}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="wb-toolbar">
          <div className="wb-toolbar-group">
            <label htmlFor="diff-cycle-select" className="wb-field-label">
              Cycle:
            </label>
            <select
              id="diff-cycle-select"
              className="wb-select"
              value={selectedCycle}
              onChange={(e) => setSelectedCycle(e.target.value)}
            >
              <option value="all">All training cycles ({cycleIds.length})</option>
              {cycleIds.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>

            <label htmlFor="diff-target-select" className="wb-field-label">
              Target:
            </label>
            <select
              id="diff-target-select"
              className="wb-select"
              value={selectedTarget}
              onChange={(e) => setSelectedTarget(e.target.value)}
            >
              <option value="all">All targets ({targetColumns.length})</option>
              {targetColumns.map((col) => (
                <option key={col} value={col}>
                  {col}
                </option>
              ))}
            </select>
          </div>

          <div className="wb-toolbar-group">
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12.5px" }}>
              <input
                type="checkbox"
                checked={onlyChanged}
                onChange={(e) => setOnlyChanged(e.target.checked)}
              />
              Show changed cells only ({stats.changedTargets})
            </label>
            <span className="wb-pill wb-pill-neutral">
              Showing {displayedDiffs.length} / {filteredDiffs.length}
            </span>
          </div>
        </div>

        <div className="wb-table-wrap">
          <table className="wb-table">
            <thead>
              <tr>
                <th>Cycle</th>
                <th>Business Key</th>
                <th>Target Column</th>
                <th>Before (Raw)</th>
                <th>After (Final)</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {displayedDiffs.map((diff, idx) => (
                <tr key={`${diff.cycleId}-${diff.key}-${diff.targetColumn}-${idx}`}>
                  <td className="mono">{diff.cycleId}</td>
                  <td className="mono">{diff.key}</td>
                  <td className="mono">{diff.targetColumn}</td>
                  <td className="mono">{diff.beforeValue === "" ? "∅" : diff.beforeValue}</td>
                  <td className={`mono ${diff.changed ? "wb-cell-changed" : ""}`}>
                    {diff.afterValue === "" ? "∅" : diff.afterValue}
                  </td>
                  <td>
                    {diff.changed ? (
                      <span className="wb-pill wb-pill-lane2">CHANGED</span>
                    ) : (
                      <span className="wb-pill wb-pill-neutral">UNCHANGED CONTROL</span>
                    )}
                  </td>
                </tr>
              ))}
              {displayedDiffs.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ color: "var(--ink-muted)", textAlign: "center", padding: "18px" }}>
                    No matching diff rows for the active filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
