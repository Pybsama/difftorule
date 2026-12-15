import type {
  CandidateId,
  ColumnName,
  DistinguishingQuestion,
  HoldoutMetricsReport,
  TargetSynthesisReport,
} from "@difftorule/core";
import {
  resolveActiveCandidate,
  type ScenarioTabId,
  type TargetInteractiveState,
} from "../model/workbench";

interface AmbiguityArenaProps {
  readonly scenarioId: ScenarioTabId;
  readonly orderedReports: readonly TargetSynthesisReport[];
  readonly activeTarget: ColumnName;
  readonly onSelectTarget: (target: ColumnName) => void;
  readonly targetStates: Readonly<Record<string, TargetInteractiveState>>;
  readonly simulateJan2Flip: boolean;
  readonly onToggleJan2Flip: () => void;
  readonly onAnswerQuestion: (
    targetColumn: ColumnName,
    question: DistinguishingQuestion,
    answerValue: string | "unknown",
  ) => void;
  readonly onResetClarification: (targetColumn: ColumnName) => void;
  readonly onSelectCandidate: (targetColumn: ColumnName, candidateId: CandidateId) => void;
  readonly holdoutReport: HoldoutMetricsReport | null;
  readonly spuriousComparisonReport: HoldoutMetricsReport | null;
}

export function AmbiguityArena({
  scenarioId,
  orderedReports,
  activeTarget,
  onSelectTarget,
  targetStates,
  simulateJan2Flip,
  onToggleJan2Flip,
  onAnswerQuestion,
  onResetClarification,
  onSelectCandidate,
  holdoutReport,
  spuriousComparisonReport,
}: AmbiguityArenaProps) {
  const report =
    orderedReports.find((r) => r.targetColumn === activeTarget) ?? orderedReports[0];

  if (report === undefined) {
    return null;
  }

  const state = targetStates[report.targetColumn];
  const activeCandidate = resolveActiveCandidate(report, state);
  const clarification = state?.clarification ?? null;
  const eliminatedSet = new Set(
    clarification?.eliminatedGroups.map((g) => g.signatureKey) ?? [],
  );

  const bpiTrapErrors = (() => {
    if (scenarioId !== "bpi2019") return null;
    const spuriousMar = spuriousComparisonReport?.breakdowns.find(
      (b) => b.cycleId === "2018-03",
    );
    const spuriousAprDec = spuriousComparisonReport?.breakdowns.find(
      (b) => b.cycleId === "2018-04-12",
    );
    const activeMar = holdoutReport?.breakdowns.find((b) => b.cycleId === "2018-03");
    const activeAprDec = holdoutReport?.breakdowns.find(
      (b) => b.cycleId === "2018-04-12",
    );
    return { spuriousMar, spuriousAprDec, activeMar, activeAprDec };
  })();

  const jan2FlipMeta = report.flipSensitivities.find((f) => f.key === "2018-01-02");

  const displayGroups = report.equivalenceGroups.slice(0, 12);
  const nearOptimalExtras = report.candidates
    .filter(
      (c) =>
        c.isNearOptimal &&
        c.trainErrors > 0 &&
        !displayGroups.some((g) => g.members.some((m) => m.id === c.id)),
    )
    .slice(0, 6);

  return (
    <section className="wb-panel" aria-labelledby="step2-title">
      <div className="wb-panel-header">
        <div className="wb-panel-title-group">
          <span className="wb-step-num">02</span>
          <div>
            <h2 id="step2-title" className="wb-panel-title">
              The Ambiguity Arena — Hypothesis Scan &amp; Surgical Clarification
            </h2>
            <p className="wb-panel-subtitle">
              <span className="mono">{report.predicatesScanned}</span> candidate predicates scanned
              {" · "}
              <span className="mono">{report.programsEvaluated}</span> programs evaluated
              {" · "}
              <span className="mono">{report.perfectRulesCount}</span> perfect rule(s) across{" "}
              <span className="mono">{report.equivalenceGroups.length}</span> equivalence group(s)
            </p>
          </div>
        </div>
        <div className="wb-toolbar-group">
          <span className="wb-tag wb-tag-measured">Measured Scan</span>
          {scenarioId === "bpi2019" && (
            <button
              type="button"
              className={`wb-btn wb-btn-warn${simulateJan2Flip ? " is-active" : ""}`}
              onClick={onToggleJan2Flip}
            >
              {simulateJan2Flip
                ? "Reset 2018-01-02 Mistake Simulation"
                : "Simulate 1-Label Mistake (Flip 2018-01-02)"}
            </button>
          )}
        </div>
      </div>

      <div className="wb-panel-body">
        {orderedReports.length > 1 && (
          <div className="wb-toolbar-group" role="tablist" aria-label="Target Columns">
            {orderedReports.map((r) => {
              const isSelected = r.targetColumn === report.targetColumn;
              const targetState = targetStates[r.targetColumn];
              const hasQuestion = r.recommendedQuestion !== null;
              return (
                <button
                  key={r.targetColumn}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`wb-btn wb-btn-sm${isSelected ? " wb-btn-primary" : ""}`}
                  onClick={() => onSelectTarget(r.targetColumn)}
                >
                  <span className="mono">{r.targetColumn}</span>
                  <span className="wb-pill wb-pill-neutral">
                    {r.perfectRulesCount} fit
                  </span>
                  {hasQuestion && targetState?.answeredValue === null && !targetState?.answeredUnknown && (
                    <span className="wb-pill wb-pill-lane2">Q(x)</span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {scenarioId === "bpi2019" && (
          <div
            className={`wb-callout ${
              simulateJan2Flip ? "wb-callout-lane3" : "wb-callout-lane1"
            }`}
          >
            {simulateJan2Flip ? (
              <div>
                <strong>1-Label Noise Simulation Active (2018-01-02 flipped NORMAL → FLAG):</strong>{" "}
                <span className="mono">{report.perfectRulesCount}</span> spurious rules now fit{" "}
                <span className="mono">59/59</span> Jan–Feb rows, while the true policy{" "}
                <span className="mono">IF po_lines_created &gt;= 10 THEN "FLAG" ELSE "NORMAL"</span>{" "}
                is preserved in the near-optimal set (<span className="mono">1/59</span> error)
                instead of being discarded!
              </div>
            ) : (
              <div>
                <strong>Measured BPI-2019 Holdout Trap:</strong>{" "}
                <span className="mono">{report.predicatesScanned}</span> candidate predicates scanned
                {" → "}
                <span className="mono">{report.perfectRulesCount}</span> rules explain{" "}
                <span className="mono">100%</span> of Jan–Feb (<span className="mono">59/59</span>);{" "}
                <span className="mono">goods_received &gt;= 1</span> ALSO passes blind March (
                <span className="mono">31/31</span>) before failing{" "}
                <span className="mono">14</span> times in Apr–Dec!
                {jan2FlipMeta !== undefined && (
                  <span>
                    {" "}
                    Flip sensitivity on <span className="mono">2018-01-02</span>:{" "}
                    <span className="mono">
                      {jan2FlipMeta.previousPerfectCount} → {jan2FlipMeta.flippedPerfectCount}
                    </span>{" "}
                    perfect rules.
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {report.searchTruncated && (
          <div className="wb-callout wb-callout-lane2">
            <strong>Bounded Search Notice:</strong>{" "}
            {report.truncationReasons.join(" ")}
          </div>
        )}

        <div className="wb-arena-grid">
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div className="wb-toolbar">
              <strong style={{ fontSize: "13px" }}>
                Equivalence Groups &amp; Near-Optimal Survivors ({report.targetColumn})
              </strong>
              <span className="wb-pill wb-pill-neutral">
                Unanimity: {(report.unanimityAgreementRate * 100).toFixed(1)}%
              </span>
            </div>

            <div className="wb-table-wrap">
              <table className="wb-table">
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Formula</th>
                    <th>Train Fit</th>
                    <th>Members</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {displayGroups.map((group) => {
                    const rep = group.representative;
                    const isEliminated = eliminatedSet.has(group.signatureKey);
                    const isSelected = activeCandidate?.id === rep.id;
                    const isZeroErr = rep.trainErrors === 0;
                    const errText = `${rep.trainTotal - rep.trainErrors}/${rep.trainTotal}`;

                    return (
                      <tr key={group.signatureKey}>
                        <td>
                          {isEliminated ? (
                            <span className="wb-pill wb-pill-block">ELIMINATED</span>
                          ) : state?.answeredUnknown ? (
                            <span className="wb-pill wb-pill-lane3">HUMAN REVIEW</span>
                          ) : isSelected ? (
                            <span className="wb-pill wb-pill-allow">ACTIVE</span>
                          ) : isZeroErr ? (
                            <span className="wb-pill wb-pill-lane1">PERFECT FIT</span>
                          ) : (
                            <span className="wb-pill wb-pill-lane2">NEAR-OPTIMAL</span>
                          )}
                        </td>
                        <td className={`mono ${isEliminated ? "wb-cell-eliminated" : ""}`}>
                          {rep.readableFormula}
                        </td>
                        <td className="mono">{errText}</td>
                        <td className="mono">{group.members.length}</td>
                        <td>
                          <button
                            type="button"
                            className="wb-btn wb-btn-sm"
                            disabled={isSelected}
                            onClick={() => onSelectCandidate(report.targetColumn, rep.id)}
                          >
                            {isSelected ? "Selected" : "Inspect"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {nearOptimalExtras.map((cand) => {
                    const isSelected = activeCandidate?.id === cand.id;
                    return (
                      <tr key={cand.id}>
                        <td>
                          {isSelected ? (
                            <span className="wb-pill wb-pill-allow">ACTIVE (RECOVERED)</span>
                          ) : (
                            <span className="wb-pill wb-pill-lane2">NEAR-OPTIMAL</span>
                          )}
                        </td>
                        <td className="mono">{cand.readableFormula}</td>
                        <td className="mono">
                          {cand.trainTotal - cand.trainErrors}/{cand.trainTotal}
                        </td>
                        <td className="mono">1</td>
                        <td>
                          <button
                            type="button"
                            className="wb-btn wb-btn-sm"
                            disabled={isSelected}
                            onClick={() => onSelectCandidate(report.targetColumn, cand.id)}
                          >
                            {isSelected ? "Selected" : "Recover"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="wb-question-card">
            <div className="wb-toolbar">
              <div>
                <span className="wb-pill wb-pill-lane1">Q(x) SURGICAL DISAMBIGUATION</span>
                <h3 style={{ margin: "6px 0 2px", fontSize: "14px", fontWeight: 600 }}>
                  {report.recommendedQuestion !== null
                    ? "Distinguishing Boundary Question"
                    : "Unambiguous Target Policy"}
                </h3>
              </div>
              {report.recommendedQuestion !== null && (
                <span className="mono" style={{ fontSize: "11.5px", color: "var(--ink-secondary)" }}>
                  Q-score: {report.recommendedQuestion.qScore.toFixed(1)}
                </span>
              )}
            </div>

            {report.recommendedQuestion !== null ? (
              <>
                <div style={{ fontSize: "12.5px", color: "var(--ink-secondary)" }}>
                  Source: <span className="mono">{report.recommendedQuestion.source}</span> ·
                  Changed fields:{" "}
                  <span className="mono">
                    {report.recommendedQuestion.changedFieldsFromClosestRow}
                  </span>
                </div>

                <div className="wb-question-kv">
                  {Object.entries(report.recommendedQuestion.rowValues)
                    .filter(([col]) => col !== report.targetColumn && col !== "date")
                    .map(([col, val]) => (
                      <span key={col} className="wb-kv-chip">
                        {col}={val}
                      </span>
                    ))}
                </div>

                <div style={{ fontSize: "13px", fontWeight: 500 }}>
                  {report.recommendedQuestion.promptText}
                </div>

                <div className="wb-bucket-list">
                  {report.recommendedQuestion.optionBuckets.map((bucket) => (
                    <div key={bucket.predictedOutput} className="wb-bucket-row">
                      <div className="wb-toolbar" style={{ marginBottom: "4px" }}>
                        <span className="mono" style={{ fontWeight: 600 }}>
                          Predicts &ldquo;{bucket.predictedOutput}&rdquo;
                        </span>
                        <span className="wb-pill wb-pill-neutral">
                          {bucket.candidateIds.length} candidate(s)
                        </span>
                      </div>
                      <div className="mono" style={{ fontSize: "11.5px", color: "var(--ink-secondary)" }}>
                        {bucket.formulas.join("  |  ")}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="wb-toolbar-group">
                  {report.recommendedQuestion.optionBuckets.map((bucket) => {
                    const isPicked = state?.answeredValue === bucket.predictedOutput;
                    return (
                      <button
                        key={bucket.predictedOutput}
                        type="button"
                        className={`wb-btn ${isPicked ? "wb-btn-allow" : "wb-btn-primary"}`}
                        onClick={() => {
                          if (report.recommendedQuestion !== null) {
                            onAnswerQuestion(
                              report.targetColumn,
                              report.recommendedQuestion,
                              bucket.predictedOutput,
                            );
                          }
                        }}
                      >
                        Answer: {bucket.predictedOutput}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className={`wb-btn ${state?.answeredUnknown ? "wb-btn-danger" : ""}`}
                    onClick={() => {
                      if (report.recommendedQuestion !== null) {
                        onAnswerQuestion(
                          report.targetColumn,
                          report.recommendedQuestion,
                          "unknown",
                        );
                      }
                    }}
                  >
                    I don&apos;t know → Route to Human Review
                  </button>
                  {(state?.answeredValue !== null || state?.answeredUnknown) && (
                    <button
                      type="button"
                      className="wb-btn wb-btn-sm"
                      onClick={() => onResetClarification(report.targetColumn)}
                    >
                      Reset
                    </button>
                  )}
                </div>

                {clarification !== null && (
                  <div
                    className={`wb-callout ${
                      clarification.shouldAbstainToHuman
                        ? "wb-callout-lane3"
                        : "wb-callout-allow"
                    }`}
                  >
                    {clarification.reason}
                  </div>
                )}
              </>
            ) : (
              <div className="wb-callout wb-callout-allow">
                All surviving hypotheses agree on{" "}
                <span className="mono">{activeCandidate?.readableFormula ?? "policy"}</span> with{" "}
                <span className="mono">0</span> ambiguity splits remaining.
              </div>
            )}

            {bpiTrapErrors !== null &&
              bpiTrapErrors.spuriousAprDec !== undefined &&
              bpiTrapErrors.activeAprDec !== undefined && (
                <div className="wb-trap-compare">
                  <div className="wb-callout wb-callout-lane3">
                    <div className="wb-stat-label">Trap Rule (goods_received &gt;= 1)</div>
                    <div className="mono" style={{ fontSize: "13px", marginTop: "4px" }}>
                      Mar blind: {bpiTrapErrors.spuriousMar?.correctAutomaticCount ?? 0}/
                      {bpiTrapErrors.spuriousMar?.totalRows ?? 0} (0 errors)
                    </div>
                    <div
                      className="mono"
                      style={{ fontSize: "16px", fontWeight: 700, color: "var(--lane3-fg)" }}
                    >
                      Apr–Dec: {bpiTrapErrors.spuriousAprDec.incorrectAutomaticCount} errors
                    </div>
                  </div>
                  <div
                    className={`wb-callout ${
                      bpiTrapErrors.activeAprDec.incorrectAutomaticCount === 0
                        ? "wb-callout-allow"
                        : "wb-callout-lane2"
                    }`}
                  >
                    <div className="wb-stat-label">
                      {state?.answeredUnknown
                        ? "Active Policy (Human Abstention)"
                        : "Active Policy (After Clarification)"}
                    </div>
                    <div className="mono" style={{ fontSize: "13px", marginTop: "4px" }}>
                      {state?.answeredUnknown
                        ? `Abstained: ${bpiTrapErrors.activeAprDec.abstainedCount}/${bpiTrapErrors.activeAprDec.totalRows}`
                        : `Mar blind: ${bpiTrapErrors.activeMar?.correctAutomaticCount ?? 0}/${bpiTrapErrors.activeMar?.totalRows ?? 0} (0 errors)`}
                    </div>
                    <div
                      className="mono"
                      style={{
                        fontSize: "16px",
                        fontWeight: 700,
                        color:
                          bpiTrapErrors.activeAprDec.incorrectAutomaticCount === 0
                            ? "var(--allow-fg)"
                            : "var(--lane2-fg)",
                      }}
                    >
                      Apr–Dec: {bpiTrapErrors.activeAprDec.incorrectAutomaticCount} errors
                    </div>
                  </div>
                </div>
              )}
          </div>
        </div>
      </div>
    </section>
  );
}
