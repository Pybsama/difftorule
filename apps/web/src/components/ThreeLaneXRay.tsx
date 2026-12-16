import { useMemo, useState, type ReactNode } from "react";
import type {
  BusinessKey,
  CellDecisionTrace,
  ColumnName,
  CycleId,
  EvidenceNote,
  FrozenRecipe,
  NextCycleExecutionResult,
} from "difftorule-core";
import {
  formatLaneLabel,
  formatUsd,
  isCellBlocked,
  type OperatorBlockDecision,
  type TargetInteractiveState,
} from "../model/workbench";
import type { ExtractorMode, LiveLlmSettings } from "../worker/protocol";

interface ThreeLaneXRayProps {
  readonly recipe: FrozenRecipe;
  readonly execution: NextCycleExecutionResult;
  readonly notes: readonly EvidenceNote[];
  readonly targetStates: Readonly<Record<string, TargetInteractiveState>>;
  readonly blockedCells: readonly OperatorBlockDecision[];
  readonly custom: boolean;
  readonly extractorMode: ExtractorMode;
  readonly liveConfig: LiveLlmSettings;
  readonly onChangeLiveConfig: (next: LiveLlmSettings) => void;
  readonly onRunLiveModel: () => void;
  readonly onUseRecordedModel: () => void;
  readonly onToggleColumnAutoApprove: (targetColumn: ColumnName) => void;
  readonly onApproveReviewCell: (
    cycleId: CycleId,
    key: BusinessKey,
    targetColumn: ColumnName,
    approvedValue: string,
  ) => void;
  readonly onBlockReviewCell: (
    cycleId: CycleId,
    key: BusinessKey,
    targetColumn: ColumnName,
  ) => void;
}

function renderHighlightedQuote(fullText: string, quotedSpan: string | undefined): ReactNode {
  if (quotedSpan === undefined || quotedSpan.trim().length === 0) {
    return fullText;
  }
  const idx = fullText.indexOf(quotedSpan);
  if (idx < 0) {
    return fullText;
  }
  const before = fullText.slice(0, idx);
  const match = fullText.slice(idx, idx + quotedSpan.length);
  const after = fullText.slice(idx + quotedSpan.length);
  return (
    <>
      {before}
      <mark className="wb-quote-mark">{match}</mark>
      {after}
    </>
  );
}

function lanePillClass(lane: CellDecisionTrace["lane"]): string {
  switch (lane) {
    case "lane1_deterministic":
      return "wb-pill wb-pill-lane1";
    case "lane2_ai_grounded":
      return "wb-pill wb-pill-lane2";
    case "lane3_human":
      return "wb-pill wb-pill-lane3";
    default: {
      const _exhaustive: never = lane;
      return _exhaustive;
    }
  }
}

function permissionPillClass(permission: CellDecisionTrace["permission"]): string {
  switch (permission) {
    case "ALLOW":
      return "wb-pill wb-pill-allow";
    case "REVIEW":
      return "wb-pill wb-pill-review";
    case "BLOCK":
      return "wb-pill wb-pill-block";
    default: {
      const _exhaustive: never = permission;
      return _exhaustive;
    }
  }
}

export function ThreeLaneXRay({
  recipe,
  execution,
  notes,
  targetStates,
  blockedCells,
  custom,
  extractorMode,
  liveConfig,
  onChangeLiveConfig,
  onRunLiveModel,
  onUseRecordedModel,
  onToggleColumnAutoApprove,
  onApproveReviewCell,
  onBlockReviewCell,
}: ThreeLaneXRayProps) {
  const [filterMode, setFilterMode] = useState<"all" | "attention" | "notes">("all");
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [overrideDrafts, setOverrideDrafts] = useState<Record<string, string>>({});

  const notesByKey = useMemo(() => {
    const map = new Map<string, EvidenceNote[]>();
    for (const note of notes) {
      const list = map.get(note.businessKey);
      if (list !== undefined) {
        list.push(note);
      } else {
        map.set(note.businessKey, [note]);
      }
    }
    return map;
  }, [notes]);

  const rowGroups = useMemo(() => {
    const grouped = new Map<
      string,
      { key: BusinessKey; traces: CellDecisionTrace[]; rowIndex: number }
    >();
    execution.traces.forEach((trace, idx) => {
      const existing = grouped.get(trace.key);
      if (existing !== undefined) {
        existing.traces.push(trace);
      } else {
        grouped.set(trace.key, {
          key: trace.key,
          traces: [trace],
          rowIndex: idx,
        });
      }
    });
    return [...grouped.values()];
  }, [execution.traces]);

  const effectivePermissionCounts = useMemo(() => {
    let allow = 0;
    let review = 0;
    let block = 0;
    for (const trace of execution.traces) {
      const blockedByOp =
        trace.permission === "REVIEW" &&
        isCellBlocked(blockedCells, execution.cycleId, trace.key, trace.targetColumn);
      const effective = blockedByOp ? "BLOCK" : trace.permission;
      if (effective === "ALLOW") allow += 1;
      else if (effective === "REVIEW") review += 1;
      else block += 1;
    }
    return { allow, review, block };
  }, [blockedCells, execution.cycleId, execution.traces]);

  const filteredGroups = useMemo(() => {
    return rowGroups.filter((group) => {
      const hasNotes = (notesByKey.get(group.key)?.length ?? 0) > 0;
      const needsAttention = group.traces.some((t) => t.permission !== "ALLOW");
      if (filterMode === "attention") return needsAttention;
      if (filterMode === "notes") return hasNotes;
      return true;
    });
  }, [filterMode, notesByKey, rowGroups]);

  const [limit, setLimit] = useState(40);
  const visibleGroups = filteredGroups.slice(0, limit);
  const totalLane2Tokens =
    execution.tokenTotals.lane2InputTokens + execution.tokenTotals.lane2OutputTokens;

  return (
    <section className="wb-panel" aria-labelledby="step3-title">
      <div className="wb-panel-header">
        <div className="wb-panel-title-group">
          <div>
            <h2 id="step3-title" className="wb-panel-title">
              Cell decisions
            </h2>
            <p className="wb-panel-subtitle">
              Cycle <span className="mono">{execution.cycleId}</span> · Inspect the proposed value and the reason for each decision.
            </p>
          </div>
        </div>
        <div className="wb-toolbar-group">
          <span
            className={`wb-tag ${
              extractorMode === "live_llm" ? "wb-tag-live" : "wb-tag-recorded"
            }`}
          >
            {extractorMode === "live_llm" ? "Live model" : extractorMode === "recorded" ? "Recorded extraction" : "No model"}
          </span>
          {notes.length > 0 && (
            <button
              type="button"
              className="wb-btn wb-btn-sm"
              onClick={() => setDrawerOpen((prev) => !prev)}
            >
              {drawerOpen ? "Close settings" : "Model settings"}
            </button>
          )}
        </div>
      </div>

      <div className="wb-panel-body">
        <div className="wb-stat-strip">
          <div className="wb-stat-card lane1">
            <div className="wb-stat-label">Rules</div>
            <div className="wb-stat-value">{execution.laneCounts.lane1Deterministic}</div>
            <div className="wb-stat-meta mono">0 tokens · $0.00</div>
          </div>
          <div className="wb-stat-card lane2">
            <div className="wb-stat-label">Note extraction</div>
            <div className="wb-stat-value">{execution.laneCounts.lane2AiGrounded}</div>
            <div className="wb-stat-meta mono">
              {extractorMode === "recorded" ? "Simulated usage" : "Estimated cost"} · {totalLane2Tokens} tokens · {formatUsd(execution.tokenTotals.lane2EstimatedUsd)}
            </div>
          </div>
          <div className="wb-stat-card lane3">
            <div className="wb-stat-label">Manual review</div>
            <div className="wb-stat-value">{execution.laneCounts.lane3Human}</div>
            <div className="wb-stat-meta mono">0 tokens · Escalated / Blocked</div>
          </div>
          <div className="wb-stat-card allow">
            <div className="wb-stat-label">Decisions</div>
            <div className="wb-stat-value">
              {effectivePermissionCounts.allow} / {effectivePermissionCounts.review} /{" "}
              {effectivePermissionCounts.block}
            </div>
            <div className="wb-stat-meta">ALLOW / REVIEW / BLOCK</div>
          </div>
        </div>

        <div className="wb-callout">
          <div className="wb-toolbar">
            <strong style={{ fontSize: "12.5px" }}>
              Apply automatically
            </strong>
            <div className="wb-toolbar-group">
              {recipe.columnPolicies.map((policy) => {
                const state = targetStates[policy.targetColumn];
                const autoApply = state?.humanApprovedAutoApply ?? policy.humanApprovedAutoApply;
                return (
                  <label
                    key={policy.targetColumn}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "3px 8px",
                      background: "var(--bg-surface)",
                      border: "1px solid var(--border-hairline)",
                      borderRadius: "4px",
                      fontSize: "12px",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={autoApply}
                      onChange={() => onToggleColumnAutoApprove(policy.targetColumn)}
                    />
                    <span className="mono">{policy.targetColumn}</span>
                    <span style={{ color: "var(--ink-muted)" }}>
                      {autoApply ? "auto-apply" : "require sign-off"}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {drawerOpen && (
          <div className="wb-drawer">
            <div className="wb-toolbar">
              <div>
                <strong>OpenAI-compatible endpoint</strong>
                <div style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                  Running a model sends matching rows and notes to this endpoint. While live mode is active, changes to rules and approvals can send them again. The key stays in memory for this page session.
                </div>
              </div>
              <div className="wb-toolbar-group">
                {extractorMode === "live_llm" && (
                  <button
                    type="button"
                    className="wb-btn wb-btn-sm"
                    onClick={onUseRecordedModel}
                  >
                    {custom ? "Disable model" : "Use recorded extraction"}
                  </button>
                )}
                <button
                  type="button"
                  className="wb-btn wb-btn-sm wb-btn-primary"
                  disabled={
                    liveConfig.endpointUrl.trim().length === 0 ||
                    liveConfig.apiKey.trim().length === 0 ||
                    liveConfig.model.trim().length === 0
                  }
                  onClick={onRunLiveModel}
                >
                  Run live model
                </button>
              </div>
            </div>

            <div className="wb-drawer-grid">
              <div className="wb-field">
                <label htmlFor="llm-endpoint" className="wb-field-label">
                  Base Endpoint URL
                </label>
                <input
                  id="llm-endpoint"
                  type="url"
                  className="wb-input mono"
                  value={liveConfig.endpointUrl}
                  placeholder="https://api.openai.com/v1"
                  onChange={(e) =>
                    onChangeLiveConfig({ ...liveConfig, endpointUrl: e.target.value })
                  }
                />
              </div>
              <div className="wb-field">
                <label htmlFor="llm-key" className="wb-field-label">
                  API Key (In-Memory Only)
                </label>
                <input
                  id="llm-key"
                  type="password"
                  className="wb-input mono"
                  value={liveConfig.apiKey}
                  placeholder="sk-..."
                  autoComplete="off"
                  onChange={(e) =>
                    onChangeLiveConfig({ ...liveConfig, apiKey: e.target.value })
                  }
                />
              </div>
              <div className="wb-field">
                <label htmlFor="llm-model" className="wb-field-label">
                  Model Name
                </label>
                <input
                  id="llm-model"
                  type="text"
                  className="wb-input mono"
                  value={liveConfig.model}
                  placeholder="gpt-4o-mini"
                  onChange={(e) =>
                    onChangeLiveConfig({ ...liveConfig, model: e.target.value })
                  }
                />
              </div>
            </div>
          </div>
        )}

        <div className="wb-toolbar">
          <div className="wb-toolbar-group">
            <button
              type="button"
              className={`wb-btn wb-btn-sm${filterMode === "all" ? " wb-btn-primary" : ""}`}
              onClick={() => setFilterMode("all")}
            >
              All keys ({rowGroups.length})
            </button>
            <button
              type="button"
              className={`wb-btn wb-btn-sm${filterMode === "attention" ? " wb-btn-primary" : ""}`}
              onClick={() => setFilterMode("attention")}
            >
              Needs attention (
              {rowGroups.filter((g) => g.traces.some((t) => t.permission !== "ALLOW")).length})
            </button>
            {notes.length > 0 && (
              <button
                type="button"
                className={`wb-btn wb-btn-sm${filterMode === "notes" ? " wb-btn-primary" : ""}`}
                onClick={() => setFilterMode("notes")}
              >
                With notes (
                {rowGroups.filter((g) => (notesByKey.get(g.key)?.length ?? 0) > 0).length})
              </button>
            )}
          </div>
          <span className="wb-pill wb-pill-neutral">
            Showing {visibleGroups.length} of {filteredGroups.length} keys
          </span>
        </div>

        {extractorMode === "live_llm" && <p className="wb-callout wb-callout-lane2">Check every note before export. A model can return an empty extraction and leave a rule active even when a note mentions a hold or a shortfall.</p>}
        <div className="wb-xray-list">
          {filteredGroups.length === 0 && <p>No keys match this filter.</p>}
          {visibleGroups.map((group) => {
            const rowNotes = notesByKey.get(group.key) ?? [];
            const hasBlock = group.traces.some(
              (t) =>
                t.permission === "BLOCK" ||
                isCellBlocked(blockedCells, execution.cycleId, t.key, t.targetColumn),
            );
            const hasReview = group.traces.some(
              (t) =>
                t.permission === "REVIEW" &&
                !isCellBlocked(blockedCells, execution.cycleId, t.key, t.targetColumn),
            );
            const quotedSpan = group.traces.find((t) => t.evidenceQuote !== undefined)?.evidenceQuote;

            return (
              <div
                key={group.key}
                className={`wb-xray-card${hasBlock ? " is-block" : hasReview ? " is-review" : ""}`}
              >
                <div className="wb-xray-head">
                  <div className="wb-toolbar-group">
                    <span className="mono" style={{ fontWeight: 700, fontSize: "13px" }}>
                      KEY: {group.key}
                    </span>
                    {rowNotes.length > 0 && (
                      <span className="wb-pill wb-pill-lane2">
                        {rowNotes.length} Evidence Note{rowNotes.length === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>
                  <div className="wb-toolbar-group">
                    {group.traces.map((t) => (
                      <span key={t.targetColumn} className={lanePillClass(t.lane)}>
                        {t.targetColumn}
                      </span>
                    ))}
                  </div>
                </div>

                {rowNotes.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    {rowNotes.map((note) => (
                      <div key={note.evidenceId} className="wb-quote-box">
                        <div
                          className="mono"
                          style={{
                            fontSize: "11px",
                            color: "var(--ink-secondary)",
                            marginBottom: "3px",
                          }}
                        >
                          {note.evidenceId} · {note.source} · {note.timestamp}
                        </div>
                        <div>{renderHighlightedQuote(note.text, quotedSpan)}</div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="wb-trace-grid">
                  {group.traces.map((trace, index) => {
                    const opBlocked =
                      trace.permission === "REVIEW" &&
                      isCellBlocked(
                        blockedCells,
                        execution.cycleId,
                        trace.key,
                        trace.targetColumn,
                      );
                    const effectivePermission = opBlocked ? "BLOCK" : trace.permission;
                    const draftKey = `${execution.cycleId}:${trace.key}:${trace.targetColumn}`;
                    const draftVal =
                      overrideDrafts[draftKey] ??
                      trace.proposedValue ??
                      trace.beforeValue;

                    return (
                      <div key={`${index}-${trace.targetColumn}`} className="wb-trace-item">
                        <div className="wb-toolbar">
                          <span className="mono" style={{ fontWeight: 600 }}>
                            {trace.targetColumn}
                          </span>
                          <span className={permissionPillClass(effectivePermission)}>
                            {effectivePermission}
                          </span>
                        </div>

                        <div style={{ fontSize: "11.5px", color: "var(--ink-secondary)" }}>
                          {formatLaneLabel(trace.lane)}
                        </div>

                        <div className="mono" style={{ fontSize: "12px" }}>
                          {trace.beforeValue === "" ? "∅" : trace.beforeValue}
                          {" → "}
                          <strong>
                            {trace.proposedValue !== null ? trace.proposedValue : "ABSTAIN (hold)"}
                          </strong>
                        </div>

                        <div style={{ fontSize: "11.5px", color: "var(--ink-secondary)" }}>
                          {opBlocked
                            ? "Operator explicitly blocked auto-apply on this cell."
                            : trace.reason}
                        </div>

                        {trace.permission === "REVIEW" && (
                          <div className="wb-review-actions">
                            <input
                              type="text"
                              className="wb-input mono"
                              style={{ width: "105px", padding: "3px 6px", fontSize: "11.5px" }}
                              aria-label={`Approved value for ${trace.key} ${trace.targetColumn}`}
                              value={draftVal}
                              onChange={(e) =>
                                setOverrideDrafts((prev) => ({
                                  ...prev,
                                  [draftKey]: e.target.value,
                                }))
                              }
                            />
                            <button
                              type="button"
                              className="wb-btn wb-btn-sm wb-btn-allow"
                              onClick={() =>
                                onApproveReviewCell(
                                  execution.cycleId,
                                  trace.key,
                                  trace.targetColumn,
                                  draftVal,
                                )
                              }
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="wb-btn wb-btn-sm wb-btn-danger"
                              disabled={opBlocked}
                              onClick={() =>
                                onBlockReviewCell(
                                  execution.cycleId,
                                  trace.key,
                                  trace.targetColumn,
                                )
                              }
                            >
                              {opBlocked ? "Blocked" : "Block"}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        {filteredGroups.length > limit && <button className="wb-btn" onClick={() => setLimit(limit + 40)}>Show more keys</button>}
      </div>
    </section>
  );
}
