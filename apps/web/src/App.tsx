import { useCallback, useEffect, useRef, useState } from "react";
import {
  type BusinessKey,
  type CandidateId,
  type ColumnName,
  type CycleId,
  type DatedExceptionRecord,
  type DiscoveryPipelineResult,
  type DistinguishingQuestion,
  type HoldoutMetricsReport,
} from "difftorule-core";
import { FIXTURE_PACKS, type FixturePackId } from "difftorule-fixtures";
import { AmbiguityArena } from "./components/AmbiguityArena";
import { DiffAlignmentPanel } from "./components/DiffAlignmentPanel";
import { ExportAndMetricsPanel } from "./components/ExportAndMetricsPanel";
import { compareDays } from "./model/calendar";
import { Overview } from "./components/Overview";
import { WorkbenchNav, type Stage } from "./components/WorkbenchNav";
import { HeaderBar } from "./components/HeaderBar";
import { ThreeLaneXRay } from "./components/ThreeLaneXRay";
import {
  UploadCustomWorkflow,
  type CustomRunPayload,
} from "./components/UploadCustomWorkflow";
import {
  applyJan2FlipToBundle,
  buildHoldoutCyclesForBundle,
  buildRecipeFromWorkbench,
  buildSpuriousBpiRecipe,
  createEmptyLiveConfig,
  createInitialTargetStates,
  inferPreferredLane,
  isCellBlocked,
  type OperatorBlockDecision,
  type ScenarioTabId,
  type TargetInteractiveState,
  type WorkbenchScenarioData,
} from "./model/workbench";
import { EngineWorkerClient } from "./worker/client";
import type {
  ExtractorMode,
  LiveLlmSettings,
  ParsedScenarioBundle,
} from "./worker/protocol";

function pickDefaultArenaTarget(discovery: DiscoveryPipelineResult): ColumnName | null {
  const withQuestion = discovery.orderedReports.find(
    (r) => r.recommendedQuestion !== null,
  );
  if (withQuestion !== undefined) return withQuestion.targetColumn;
  const first = discovery.orderedReports[0];
  if (first !== undefined) return first.targetColumn;
  return discovery.targetColumns[0] ?? null;
}

export function App() {
  const [overview, setOverview] = useState(() => location.hash !== "#workbench");
  const [stage, setStage] = useState<Stage>("rules");
  const [comparisons, setComparisons] = useState<ReturnType<typeof compareDays>>([]);
  useEffect(() => {
    const init = import.meta.env.BASE_URL + "assets/init.js";
    void import(/* @vite-ignore */ init).catch(() => {});
  }, []);
  useEffect(() => {
    function navigate() {
      setOverview(location.hash !== "#workbench");
      if (location.hash === "#case-study") {
        requestAnimationFrame(() => document.getElementById("case-study")?.scrollIntoView());
      } else {
        window.scrollTo(0, 0);
        document.getElementById("content")?.focus({ preventScroll: true });
      }
    }
    if (location.hash === "#case-study") navigate();
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);

  const clientRef = useRef<EngineWorkerClient | null>(null);
  const [workerClient, setWorkerClient] = useState<EngineWorkerClient | null>(null);
  const generationRef = useRef<number>(0);

  const [activeTab, setActiveTab] = useState<ScenarioTabId>("bpi2019");
  const [scenarioData, setScenarioData] = useState<WorkbenchScenarioData | null>(null);
  const [activeTarget, setActiveTarget] = useState<ColumnName | null>(null);
  const [workerBusy, setWorkerBusy] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [liveConfig, setLiveConfig] = useState<LiveLlmSettings>(createEmptyLiveConfig);
  const liveConfigRef = useRef<LiveLlmSettings>(liveConfig);
  liveConfigRef.current = liveConfig;

  const recomputeExecutionAndOutputs = useCallback(
    async (options: {
      readonly scenarioId: ScenarioTabId;
      readonly bundle: ParsedScenarioBundle;
      readonly discovery: DiscoveryPipelineResult;
      readonly targetStates: Readonly<Record<string, TargetInteractiveState>>;
      readonly datedExceptions: readonly DatedExceptionRecord[];
      readonly blockedCells: readonly OperatorBlockDecision[];
      readonly simulateJan2Flip: boolean;
      readonly extractorMode: ExtractorMode;
      readonly spuriousComparisonReport: HoldoutMetricsReport | null;
      readonly liveCfg: LiveLlmSettings;
    }): Promise<void> => {
      const client = clientRef.current;
      if (client === null) return;
      const gen = ++generationRef.current;
      setWorkerBusy(true);
      setErrorMessage(null);

      try {
        const recipe = buildRecipeFromWorkbench({
          scenarioId: options.scenarioId,
          discovery: options.discovery,
          targetStates: options.targetStates,
          datedExceptions: options.datedExceptions,
        });

        const holdoutCycles = buildHoldoutCyclesForBundle(options.bundle);
        const notes = options.bundle.nextCycleNotes;
        const activeMode: ExtractorMode =
          notes.length === 0 ? "none" : options.extractorMode;

        const [execution, sqlExport, holdoutReport] = await Promise.all([
          client.executeNextCycle({
            recipe,
            rawTable: options.bundle.nextCycleRawTable,
            notes,
            extractorMode: activeMode,
            ...(activeMode === "live_llm" ? { liveConfig: options.liveCfg } : {}),
          }),
          client.exportSql({
            recipe,
            sourceTableName:
              options.scenarioId === "bpi2019"
                ? "bpi2019_daily_counts"
                : options.scenarioId === "supplier-rescheduling"
                  ? "po_lines_raw"
                  : options.scenarioId === "finance-reconciliation"
                    ? "ap_invoices_raw"
                    : "raw_input",
          }),
          holdoutCycles.length > 0
            ? client.evaluateHoldout({
                recipe,
                cycles: holdoutCycles,
                extractorMode: activeMode,
                ...(activeMode === "live_llm" ? { liveConfig: options.liveCfg } : {}),
              })
            : Promise.resolve(null),
        ]);

        if (gen !== generationRef.current) return;

        setScenarioData({
          scenarioId: options.scenarioId,
          bundle: options.bundle,
          discovery: options.discovery,
          targetStates: options.targetStates,
          datedExceptions: options.datedExceptions,
          blockedCells: options.blockedCells,
          recipe,
          execution,
          holdoutReport,
          spuriousComparisonReport: options.spuriousComparisonReport,
          sqlExport,
          simulateJan2Flip: options.simulateJan2Flip,
          extractorMode: activeMode,
        });
      } catch (err: unknown) {
        if (gen !== generationRef.current) return;
        setErrorMessage(err instanceof Error ? err.message : "Engine computation failed.");
      } finally {
        if (gen === generationRef.current) {
          setWorkerBusy(false);
        }
      }
    },
    [],
  );

  const loadBuiltinScenario = useCallback(
    async (packId: FixturePackId, flipJan2 = false, inspectId?: CandidateId): Promise<void> => {
      const client = clientRef.current;
      if (client === null) return;
      const gen = ++generationRef.current;
      setWorkerBusy(true);
      setErrorMessage(null);

      try {
        const pack = FIXTURE_PACKS[packId];
        const tag = packId === "bpi2019" ? "observed" : "illustrative";

        const rawBundle = await client.parseCsvBundle({
          trainCycles: pack.trainCycles.map((c) => ({
            cycleId: c.cycleId,
            rawCsv: c.rawCsv,
            finalCsv: c.finalCsv,
            epistemicTag: tag,
          })),
          ...(pack.holdoutCycle !== undefined
            ? {
                holdoutCycle: {
                  cycleId: pack.holdoutCycle.cycleId,
                  rawCsv: pack.holdoutCycle.rawCsv,
                  finalCsv: pack.holdoutCycle.finalCsv,
                  epistemicTag: tag,
                },
              }
            : {}),
          ...(pack.laterEvaluationCycle !== undefined
            ? {
                laterEvaluationCycle: {
                  cycleId: pack.laterEvaluationCycle.cycleId,
                  rawCsv: pack.laterEvaluationCycle.rawCsv,
                  finalCsv: pack.laterEvaluationCycle.finalCsv,
                  epistemicTag: tag,
                },
              }
            : {}),
          nextCycle: {
            cycleId: pack.nextCycle.cycleId,
            rawCsv: pack.nextCycle.rawCsv,
            ...(pack.nextCycle.notesCsv !== undefined
              ? { notesCsv: pack.nextCycle.notesCsv }
              : {}),
            epistemicTag: tag,
          },
        });

        // Keep the calendar available if the user opens Files during startup.
        const forOverview = packId === "bpi2019" && !flipJan2;
        if (client !== clientRef.current || (!forOverview && gen !== generationRef.current)) return;

        const bundle =
          packId === "bpi2019" ? applyJan2FlipToBundle(rawBundle, flipJan2) : rawBundle;

        const discovery = await client.runDiscovery({
          keyColumns: pack.keyColumns,
          predictorColumns: pack.predictorColumns,
          targetColumns: pack.targetColumns,
          trainCycles: bundle.trainCycles,
        });

        const report = forOverview ? discovery.reports.high_volume_flag : undefined;
        if (report && client === clientRef.current) {
          setComparisons(compareDays(bundle, report.candidates));
        }
        if (gen !== generationRef.current) return;

        const targetStates = createInitialTargetStates(discovery, packId);
        const state = report && targetStates[report.targetColumn];
        if (report && state && inspectId && report.candidates.some(c => c.id === inspectId)) {
          targetStates[report.targetColumn] = { ...state, selectedCandidateId: inspectId };
        }
        setActiveTarget(pickDefaultArenaTarget(discovery));

        let spuriousComparisonReport: HoldoutMetricsReport | null = null;
        if (packId === "bpi2019") {
          const spuriousRecipe = buildSpuriousBpiRecipe(discovery);
          const holdoutCycles = buildHoldoutCyclesForBundle(bundle);
          if (spuriousRecipe !== null && holdoutCycles.length > 0) {
            spuriousComparisonReport = await client.evaluateHoldout({
              recipe: spuriousRecipe,
              cycles: holdoutCycles,
              extractorMode: "none",
            });
          }
        }

        if (gen !== generationRef.current) return;

        await recomputeExecutionAndOutputs({
          scenarioId: packId,
          bundle,
          discovery,
          targetStates,
          datedExceptions: [],
          blockedCells: [],
          simulateJan2Flip: flipJan2,
          extractorMode: bundle.nextCycleNotes.length > 0 ? "recorded" : "none",
          spuriousComparisonReport,
          liveCfg: liveConfigRef.current,
        });
      } catch (err: unknown) {
        if (gen !== generationRef.current) return;
        setErrorMessage(err instanceof Error ? err.message : "Failed to load scenario.");
        setWorkerBusy(false);
      }
    },
    [recomputeExecutionAndOutputs],
  );

  useEffect(() => {
    const client = new EngineWorkerClient();
    clientRef.current = client;
    setWorkerClient(client);
    void loadBuiltinScenario("bpi2019", false);
    return () => {
      generationRef.current += 1;
      client.dispose();
      if (clientRef.current === client) {
        clientRef.current = null;
      }
      setWorkerClient((prev) => (prev === client ? null : prev));
    };
  }, [loadBuiltinScenario]);

  const handleSelectTab = (tab: ScenarioTabId): void => {
    setStage(tab === "custom" ? "files" : "rules");
    if (activeTab === tab && tab === "custom") return;
    setScenarioData(null);
    setActiveTab(tab);
    setErrorMessage(null);
    if (tab !== "custom") {
      void loadBuiltinScenario(tab, false);
    } else {
      generationRef.current += 1;
      setScenarioData(null);
      setWorkerBusy(false);
    }
  };

  const handleToggleJan2Flip = (): void => {
    if (scenarioData === null || scenarioData.scenarioId !== "bpi2019") return;
    void loadBuiltinScenario("bpi2019", !scenarioData.simulateJan2Flip);
  };

  const handleAnswerQuestion = (
    targetColumn: ColumnName,
    question: DistinguishingQuestion,
    answerValue: string | "unknown",
  ): void => {
    const client = clientRef.current;
    if (client === null || scenarioData === null) return;
    const report = scenarioData.discovery.reports[targetColumn];
    if (report === undefined) return;

    const gen = ++generationRef.current;
    void (async () => {
      setWorkerBusy(true);
      setErrorMessage(null);
      try {
        const clarification = await client.applyClarification({
          question,
          answer:
            answerValue === "unknown"
              ? { kind: "unknown" }
              : { kind: "value", value: answerValue },
          candidates: report.candidates,
          equivalenceGroups: report.equivalenceGroups,
        });

        if (gen !== generationRef.current) return;
        const prevState = scenarioData.targetStates[targetColumn];
        const surviving = clarification.remainingCandidates[0] ?? null;

        const nextTargetState: TargetInteractiveState =
          answerValue === "unknown" || clarification.shouldAbstainToHuman
            ? {
                targetColumn,
                clarification,
                answeredValue: answerValue === "unknown" ? null : answerValue,
                answeredUnknown: true,
                selectedCandidateId: prevState?.selectedCandidateId ?? null,
                humanApprovedAutoApply: false,
                preferredLane: "lane3_human",
              }
            : {
                targetColumn,
                clarification,
                answeredValue: answerValue,
                answeredUnknown: false,
                selectedCandidateId: surviving?.id ?? null,
                humanApprovedAutoApply: true,
                preferredLane:
                  surviving !== null
                    ? inferPreferredLane(surviving, false)
                    : "lane1_deterministic",
              };

        await recomputeExecutionAndOutputs({
          ...scenarioData,
          targetStates: {
            ...scenarioData.targetStates,
            [targetColumn]: nextTargetState,
          },
          liveCfg: liveConfig,
        });
      } catch (err: unknown) {
        if (gen !== generationRef.current) return;
        setErrorMessage(err instanceof Error ? err.message : "Failed to apply clarification.");
        setWorkerBusy(false);
      }
    })();
  };

  const handleResetClarification = (targetColumn: ColumnName): void => {
    if (scenarioData === null) return;
    const report = scenarioData.discovery.reports[targetColumn];
    if (report === undefined) return;

    const defaults = createInitialTargetStates(
      scenarioData.discovery,
      scenarioData.scenarioId,
    );
    const defaultForTarget = defaults[targetColumn];
    if (defaultForTarget === undefined) return;

    void recomputeExecutionAndOutputs({
      ...scenarioData,
      targetStates: {
        ...scenarioData.targetStates,
        [targetColumn]: defaultForTarget,
      },
      liveCfg: liveConfig,
    });
  };

  const handleSelectCandidate = (
    targetColumn: ColumnName,
    candidateId: CandidateId,
  ): void => {
    if (scenarioData === null) return;
    const report = scenarioData.discovery.reports[targetColumn];
    const cand = report?.candidates.find((c) => c.id === candidateId);
    if (cand === undefined) return;

    const nextState: TargetInteractiveState = {
      targetColumn,
      clarification: null,
      answeredValue: null,
      answeredUnknown: false,
      selectedCandidateId: cand.id,
      humanApprovedAutoApply: true,
      preferredLane: inferPreferredLane(cand, false),
    };

    void recomputeExecutionAndOutputs({
      ...scenarioData,
      targetStates: {
        ...scenarioData.targetStates,
        [targetColumn]: nextState,
      },
      liveCfg: liveConfig,
    });
  };

  const handleToggleColumnAutoApprove = (targetColumn: ColumnName): void => {
    if (scenarioData === null) return;
    const prev = scenarioData.targetStates[targetColumn];
    if (prev === undefined) return;
    const nextAuto = !prev.humanApprovedAutoApply;
    const report = scenarioData.discovery.reports[targetColumn];
    const cand = report?.candidates.find((c) => c.id === prev.selectedCandidateId) ?? report?.candidates[0];

    const nextState: TargetInteractiveState = {
      ...prev,
      humanApprovedAutoApply: nextAuto,
      answeredUnknown: false,
      preferredLane:
        cand !== undefined ? inferPreferredLane(cand, false) : prev.preferredLane,
    };

    void recomputeExecutionAndOutputs({
      ...scenarioData,
      targetStates: {
        ...scenarioData.targetStates,
        [targetColumn]: nextState,
      },
      liveCfg: liveConfig,
    });
  };

  const handleApproveReviewCell = (
    cycleId: CycleId,
    key: BusinessKey,
    targetColumn: ColumnName,
    approvedValue: string,
  ): void => {
    if (scenarioData === null) return;
    const filteredExceptions = scenarioData.datedExceptions.filter(
      (ex) =>
        !(
          ex.cycleId === cycleId &&
          ex.key === key &&
          ex.targetColumn === targetColumn
        ),
    );
    const nextExceptions: DatedExceptionRecord[] = [
      ...filteredExceptions,
      {
        cycleId,
        key,
        targetColumn,
        value: approvedValue,
        classification: "dated_exception",
      },
    ];
    const nextBlocked = scenarioData.blockedCells.filter(
      (b) =>
        !(
          b.cycleId === cycleId &&
          b.key === key &&
          b.targetColumn === targetColumn
        ),
    );

    void recomputeExecutionAndOutputs({
      ...scenarioData,
      datedExceptions: nextExceptions,
      blockedCells: nextBlocked,
      liveCfg: liveConfig,
    });
  };

  const handleBlockReviewCell = (
    cycleId: CycleId,
    key: BusinessKey,
    targetColumn: ColumnName,
  ): void => {
    if (scenarioData === null) return;
    if (isCellBlocked(scenarioData.blockedCells, cycleId, key, targetColumn)) {
      return;
    }
    const nextBlocked: OperatorBlockDecision[] = [
      ...scenarioData.blockedCells,
      {
        cycleId,
        key,
        targetColumn,
        reason: "Operator explicitly blocked auto-apply.",
      },
    ];
    setScenarioData({
      ...scenarioData,
      blockedCells: nextBlocked,
    });
  };

  const handleRunLiveModel = (): void => {
    if (scenarioData === null) return;
    void recomputeExecutionAndOutputs({
      ...scenarioData,
      extractorMode: "live_llm",
      liveCfg: liveConfig,
    });
  };

  const handleUseRecordedModel = (): void => {
    if (scenarioData === null) return;
    void recomputeExecutionAndOutputs({
      ...scenarioData,
      extractorMode: scenarioData.scenarioId !== "custom" && scenarioData.bundle.nextCycleNotes.length > 0 ? "recorded" : "none",
      liveCfg: liveConfig,
    });
  };

  const handleCustomRunDiscovery = async (payload: CustomRunPayload): Promise<void> => {
    const client = clientRef.current;
    if (client === null) return;
    const gen = ++generationRef.current;
    setWorkerBusy(true);
    setErrorMessage(null);

    try {
      const discovery = await client.runDiscovery({
        keyColumns: payload.keyColumns,
        predictorColumns: payload.predictorColumns,
        targetColumns: payload.targetColumns,
        trainCycles: payload.bundle.trainCycles,
      });

      if (gen !== generationRef.current) return;

      const targetStates = createInitialTargetStates(discovery, "custom");
      setStage("rules");
      window.scrollTo(0, 0);
      setActiveTarget(pickDefaultArenaTarget(discovery));

      await recomputeExecutionAndOutputs({
        scenarioId: "custom",
        bundle: payload.bundle,
        discovery,
        targetStates,
        datedExceptions: [],
        blockedCells: [],
        simulateJan2Flip: false,
        extractorMode: "none",
        spuriousComparisonReport: null,
        liveCfg: liveConfig,
      });
    } catch (err: unknown) {
      if (gen !== generationRef.current) return;
      setErrorMessage(err instanceof Error ? err.message : "Custom discovery failed.");
      setWorkerBusy(false);
    }
  };

  const resolvedArenaTarget =
    scenarioData !== null
      ? (activeTarget ?? pickDefaultArenaTarget(scenarioData.discovery))
      : null;

  function explore(id: CandidateId) {
    setActiveTab("bpi2019");
    setStage("rules");
    setScenarioData(null);
    void loadBuiltinScenario("bpi2019", false, id);
    location.hash = "workbench";
  }

  return (
    <>
      <a className="skip" href="#content" onClick={event => {
        event.preventDefault();
        document.getElementById("content")?.focus();
      }}>Skip to content</a>
      <HeaderBar overview={overview} />
      <main id="content" tabIndex={-1}>
        <div hidden={!overview}>
          <Overview comparisons={comparisons} onExplore={explore}
            onUpload={() => { handleSelectTab("custom"); location.hash = "workbench"; }}
            error={errorMessage} />
        </div>
        <div className="wrap wb-main" hidden={overview}>
          <WorkbenchNav activeTab={activeTab} onSelect={handleSelectTab} stage={stage}
            onStage={setStage} ready={scenarioData !== null} busy={workerBusy} />
          {activeTab === "custom" && workerClient !== null && (
            <div hidden={stage !== "files"}>
              <UploadCustomWorkflow client={workerClient} onRunDiscovery={handleCustomRunDiscovery} busy={workerBusy} />
            </div>
          )}
          {errorMessage !== null && (
            <div className="wb-error-banner" role="alert">
              <span>{errorMessage}</span>
              <button
                type="button"
                className="wb-btn wb-btn-sm"
                onClick={() => setErrorMessage(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          {scenarioData !== null && resolvedArenaTarget !== null && (
            <div key={activeTab} aria-busy={workerBusy}>
              <div hidden={stage !== "data"}>
                <DiffAlignmentPanel
                  keyColumns={scenarioData.discovery.keyColumns}
                  targetColumns={scenarioData.discovery.targetColumns}
                  alignments={scenarioData.discovery.alignments}
                  diffs={scenarioData.discovery.diffs}
                  nextCycleQuarantined={scenarioData.execution.alignment.quarantined}
                  nextCycleId={scenarioData.execution.cycleId}
                />
              </div>

              <div hidden={stage !== "rules"}>
                <AmbiguityArena
                  scenarioId={scenarioData.scenarioId}
                  orderedReports={scenarioData.discovery.orderedReports}
                  activeTarget={resolvedArenaTarget}
                  onSelectTarget={(t) => setActiveTarget(t)}
                  targetStates={scenarioData.targetStates}
                  simulateJan2Flip={scenarioData.simulateJan2Flip}
                  onToggleJan2Flip={handleToggleJan2Flip}
                  onAnswerQuestion={handleAnswerQuestion}
                  onResetClarification={handleResetClarification}
                  onSelectCandidate={handleSelectCandidate}
                  holdoutReport={scenarioData.holdoutReport}
                  spuriousComparisonReport={scenarioData.spuriousComparisonReport}
                />
              </div>

              <div hidden={stage !== "decisions"}>
                <ThreeLaneXRay
                  recipe={scenarioData.recipe}
                  execution={scenarioData.execution}
                  notes={scenarioData.bundle.nextCycleNotes}
                  targetStates={scenarioData.targetStates}
                  blockedCells={scenarioData.blockedCells}
                  extractorMode={scenarioData.extractorMode}
                  liveConfig={liveConfig}
                  onChangeLiveConfig={setLiveConfig}
                  onRunLiveModel={handleRunLiveModel}
                  custom={activeTab === "custom"}
                  onUseRecordedModel={handleUseRecordedModel}
                  onToggleColumnAutoApprove={handleToggleColumnAutoApprove}
                  onApproveReviewCell={handleApproveReviewCell}
                  onBlockReviewCell={handleBlockReviewCell}
                />
              </div>

              <div hidden={stage !== "export"}>
                <ExportAndMetricsPanel
                  recipe={scenarioData.recipe}
                  execution={scenarioData.execution}
                  holdoutReport={scenarioData.holdoutReport}
                  sqlExport={scenarioData.sqlExport}
                />
              </div>
            </div>
          )}
        </div>
      </main>
    </>
  );
}
