import type {
  CandidateId,
  ColumnName,
  DistinguishingQuestion,
  HoldoutMetricsReport,
  TargetSynthesisReport,
} from "difftorule-core";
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
  const question = report.recommendedQuestion;
  const best = report.candidates[0]?.trainErrors;
  const leading = report.candidates.filter(c => c.trainErrors === best);
  const other = report.candidates.filter(c => c.trainErrors !== best);
  const survivors = new Set(clarification?.remainingCandidates.map(c => c.id));
  const fitCount = leading.filter(c => survivors.has(c.id)).length;
  const bpi = scenarioId === "bpi2019";

  function option(candidate: TargetSynthesisReport["candidates"][number]) {
    const selected = activeCandidate?.id === candidate.id;
    const eliminated = !!clarification && !survivors.has(candidate.id);
    const prediction = question?.optionBuckets.find(b => b.candidateIds.includes(candidate.id));
    return <button key={candidate.id} type="button" className="rule-option"
      aria-pressed={selected} disabled={eliminated}
      onClick={() => onSelectCandidate(candidate.targetColumn, candidate.id)}>
      <i aria-hidden="true" />
      <span>
        <code>{candidate.readableFormula}</code>
        <small>{candidate.trainTotal - candidate.trainErrors} of {candidate.trainTotal} training rows
          {prediction && <> · Predicts {prediction.predictedOutput}</>}
        </small>
      </span>
      <small>{eliminated ? "Excluded" : selected ? state?.answeredUnknown ? "Review" : "Selected" : "Select"}</small>
    </button>;
  }

  return (
    <section className="wb-panel" aria-labelledby="step2-title">
      <div className="wb-panel-header">
        <div>
          <h2 id="step2-title" className="wb-panel-title">Compare rules</h2>
          <p className="wb-panel-subtitle">
            {report.predicatesScanned} predicates tested · {report.programsEvaluated} programs evaluated · {report.perfectRulesCount} exact fits
          </p>
        </div>
        {bpi && <button className="wb-btn" onClick={onToggleJan2Flip} aria-pressed={simulateJan2Flip}>
          {simulateJan2Flip ? "Restore January 2" : "Change one label"}
        </button>}
      </div>
      <div className="wb-panel-body">
        {orderedReports.length > 1 && (
          <div className="wb-toolbar-group" role="group" aria-label="Target column">
            {orderedReports.map(r => (
              <button key={r.targetColumn} type="button" aria-pressed={r === report}
                className={r === report ? "wb-btn wb-btn-primary" : "wb-btn"}
                onClick={() => onSelectTarget(r.targetColumn)}>{r.targetColumn}</button>
            ))}
          </div>
        )}
        {simulateJan2Flip && <div className="wb-callout wb-callout-lane2">
          January 2 now reads FLAG instead of NORMAL. The original policy misses one row.
          Look under other candidates to recover it.
        </div>}
        {report.searchTruncated && <div className="wb-callout">{report.truncationReasons.join(" ")}</div>}
        <div className="rule-layout">
          <div className="rule-list">
            <h3>{report.targetColumn}</h3>
            {leading.slice(0, 24).map(option)}
            {leading.length > 24 && <details>
              <summary>More tied candidates ({leading.length - 24})</summary>
              <div className="other-rules">{leading.slice(24).map(option)}</div>
            </details>}
            {other.length > 0 && <details>
              <summary>Other candidates ({other.length})</summary>
              <div className="other-rules">{other.map(option)}</div>
            </details>}
            <p className="rule-meta">{report.equivalenceGroups.length} prediction groups · {(report.unanimityAgreementRate * 100).toFixed(1)}% agreement on training rows</p>
          </div>
          <div className="probe">
            {question ? <>
              <div className="probe-title">
                <span>{question.source === "counterfactual" ? "Test case" : "Source row"}</span>
                <span>Q(x) = {question.qScore}</span>
              </div>
              <h3>{bpi && !simulateJan2Flip ? "Should this day be flagged?" : <>What should <code>{report.targetColumn}</code> be?</>}</h3>
              <dl>{Object.entries(question.rowValues)
                .filter(([key]) => key !== report.targetColumn && !(bpi && key === "date"))
                .map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value || "(empty)"}</dd></div>)}
              </dl>
              <div className="wb-toolbar-group">
                {question.optionBuckets.map(bucket =>
                  <button key={bucket.predictedOutput} type="button"
                    className={state?.answeredValue === bucket.predictedOutput ? "wb-btn wb-btn-primary" : "wb-btn"}
                    aria-pressed={state?.answeredValue === bucket.predictedOutput}
                    onClick={() => onAnswerQuestion(report.targetColumn, question, bucket.predictedOutput)}>
                    {bucket.predictedOutput || "(empty)"}
                  </button>)}
                <button type="button" className="wb-btn" aria-pressed={state?.answeredUnknown}
                  onClick={() => onAnswerQuestion(report.targetColumn, question, "unknown")}>Defer to review</button>
              </div>
              {clarification &&
                <div className="probe-response" role="status">
                  {state?.answeredUnknown ? "Automatic approval is off." : fitCount + " of " + leading.length + " leading rules " + (fitCount === 1 ? "matches." : "match.")}
                  <button onClick={() => onResetClarification(report.targetColumn)}>Reset answer</button>
                </div>}
            </> : <>
              <h3>No distinguishing question</h3>
              <p>The search did not find a case that separates the leading rules. Check the selected formula before applying it.</p>
            </>}
          </div>
        </div>
        {bpi && holdoutReport && (
          <div className="holdout">
            <strong>Days outside training</strong>
            {holdoutReport.breakdowns.map(row => (
              <div key={row.cycleId}>
                <span>{row.cycleId === "2018-03" ? "March" : "April to December"}</span>
                <strong>{row.abstainedCount ? row.abstainedCount + " deferred" :
                  row.incorrectAutomaticCount + (row.incorrectAutomaticCount === 1 ? " error in " : " errors in ") + row.totalRows + " days"}</strong>
              </div>
            ))}
            <div><span>April to December baseline</span>
              <strong>{spuriousComparisonReport?.breakdowns.find(b => b.cycleId === "2018-04-12")?.incorrectAutomaticCount ?? "N/A"} errors with goods_received ≥ 1</strong>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
