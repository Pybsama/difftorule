/// <reference lib="webworker" />

import {
  OpenAICompatibleExtractor,
  RecordedEvidenceExtractor,
  analyzeSingleRowFlipSensitivity,
  applyClarificationAnswer,
  evaluateHoldout,
  executeNextCycle,
  exportRestrictedSql,
  parseCsvTable,
  parseCycleId,
  parseNotesCsv,
  runDiscoveryPipeline,
  tableFromRows,
  type EvidenceExtractor,
} from "@difftorule/core";
import {
  isEngineRequestMessage,
  type EngineRequestMessage,
  type EngineResponseMessage,
  type ExtractorMode,
  type LiveLlmSettings,
} from "./protocol";

function createExtractor(
  mode: ExtractorMode,
  liveConfig: LiveLlmSettings | undefined,
): EvidenceExtractor | undefined {
  if (mode === "recorded") {
    return new RecordedEvidenceExtractor();
  }
  if (mode === "live_llm") {
    if (
      liveConfig === undefined ||
      liveConfig.endpointUrl.trim().length === 0 ||
      liveConfig.apiKey.trim().length === 0 ||
      liveConfig.model.trim().length === 0
    ) {
      throw new Error("Live model mode requires endpoint URL, API key, and model name.");
    }
    return new OpenAICompatibleExtractor({
      endpointUrl: liveConfig.endpointUrl.trim(),
      apiKey: liveConfig.apiKey.trim(),
      model: liveConfig.model.trim(),
      timeoutMs: 25_000,
    });
  }
  return undefined;
}

async function handleRequest(
  req: EngineRequestMessage,
): Promise<EngineResponseMessage> {
  switch (req.kind) {
    case "parse_csv_bundle": {
      const trainCycles = req.trainCycles.map((c) => ({
        cycleId: c.cycleId,
        rawTable: parseCsvTable({
          csvText: c.rawCsv,
          cycleId: c.cycleId,
          epistemicTag: c.epistemicTag,
        }),
        finalTable: parseCsvTable({
          csvText: c.finalCsv,
          cycleId: c.cycleId,
          epistemicTag: c.epistemicTag,
        }),
      }));

      const holdoutCycle =
        req.holdoutCycle !== undefined
          ? {
              cycleId: parseCycleId(req.holdoutCycle.cycleId),
              rawTable: parseCsvTable({
                csvText: req.holdoutCycle.rawCsv,
                cycleId: req.holdoutCycle.cycleId,
                epistemicTag: req.holdoutCycle.epistemicTag,
              }),
              finalTable: parseCsvTable({
                csvText: req.holdoutCycle.finalCsv,
                cycleId: req.holdoutCycle.cycleId,
                epistemicTag: req.holdoutCycle.epistemicTag,
              }),
            }
          : undefined;

      const laterEvaluationCycle =
        req.laterEvaluationCycle !== undefined
          ? {
              cycleId: parseCycleId(req.laterEvaluationCycle.cycleId),
              rawTable: parseCsvTable({
                csvText: req.laterEvaluationCycle.rawCsv,
                cycleId: req.laterEvaluationCycle.cycleId,
                epistemicTag: req.laterEvaluationCycle.epistemicTag,
              }),
              finalTable: parseCsvTable({
                csvText: req.laterEvaluationCycle.finalCsv,
                cycleId: req.laterEvaluationCycle.cycleId,
                epistemicTag: req.laterEvaluationCycle.epistemicTag,
              }),
            }
          : undefined;

      const nextCycleRawTable = parseCsvTable({
        csvText: req.nextCycle.rawCsv,
        cycleId: req.nextCycle.cycleId,
        epistemicTag: req.nextCycle.epistemicTag,
      });

      const nextCycleNotes =
        req.nextCycle.notesCsv !== undefined && req.nextCycle.notesCsv.trim().length > 0
          ? parseNotesCsv(req.nextCycle.notesCsv)
          : [];

      return {
        id: req.id,
        kind: req.kind,
        ok: true,
        result: {
          trainCycles,
          ...(holdoutCycle !== undefined ? { holdoutCycle } : {}),
          ...(laterEvaluationCycle !== undefined ? { laterEvaluationCycle } : {}),
          nextCycleRawTable,
          nextCycleNotes,
        },
      };
    }

    case "parse_table": {
      const result =
        req.source.format === "csv"
          ? parseCsvTable({
              csvText: req.source.csvText,
              cycleId: req.cycleId,
              epistemicTag: req.epistemicTag,
            })
          : tableFromRows({
              cycleId: req.cycleId,
              columns: req.source.columns,
              rows: req.source.rows,
              epistemicTag: req.epistemicTag,
            });
      return { id: req.id, kind: req.kind, ok: true, result };
    }

    case "parse_notes": {
      return {
        id: req.id,
        kind: req.kind,
        ok: true,
        result: parseNotesCsv(req.csvText),
      };
    }

    case "run_discovery": {
      return {
        id: req.id,
        kind: req.kind,
        ok: true,
        result: runDiscoveryPipeline({
          keyColumns: req.keyColumns,
          predictorColumns: req.predictorColumns,
          targetColumns: req.targetColumns,
          trainCycles: req.trainCycles,
          ...(req.candidateLimit !== undefined ? { candidateLimit: req.candidateLimit } : {}),
        }),
      };
    }

    case "flip_sensitivity": {
      return {
        id: req.id,
        kind: req.kind,
        ok: true,
        result: analyzeSingleRowFlipSensitivity({
          pairs: req.pairs,
          diffs: req.diffs,
          targetColumn: req.targetColumn,
          predictorColumns: req.predictorColumns,
          ...(req.candidateLimit !== undefined ? { candidateLimit: req.candidateLimit } : {}),
        }),
      };
    }

    case "apply_clarification": {
      return {
        id: req.id,
        kind: req.kind,
        ok: true,
        result: applyClarificationAnswer({
          question: req.question,
          answer: req.answer,
          candidates: req.candidates,
          equivalenceGroups: req.equivalenceGroups,
        }),
      };
    }

    case "execute_next_cycle": {
      const extractor = createExtractor(req.extractorMode, req.liveConfig);
      return {
        id: req.id,
        kind: req.kind,
        ok: true,
        result: await executeNextCycle({
          recipe: req.recipe,
          rawTable: req.rawTable,
          ...(req.notes !== undefined ? { notes: req.notes } : {}),
          ...(extractor !== undefined ? { extractor } : {}),
        }),
      };
    }

    case "evaluate_holdout": {
      const extractor = createExtractor(req.extractorMode, req.liveConfig);
      return {
        id: req.id,
        kind: req.kind,
        ok: true,
        result: await evaluateHoldout({
          recipe: req.recipe,
          cycles: req.cycles.map((cycle) => ({
            cycleId: cycle.cycleId,
            rawTable: cycle.rawTable,
            finalTable: cycle.finalTable,
            ...(cycle.notes !== undefined ? { notes: cycle.notes } : {}),
            ...(extractor !== undefined ? { extractor } : {}),
          })),
        }),
      };
    }

    case "export_sql": {
      return {
        id: req.id,
        kind: req.kind,
        ok: true,
        result: exportRestrictedSql({
          recipe: req.recipe,
          ...(req.sourceTableName !== undefined ? { sourceTableName: req.sourceTableName } : {}),
        }),
      };
    }

    default: {
      const _exhaustive: never = req;
      return _exhaustive;
    }
  }
}

self.addEventListener("message", (event: MessageEvent<unknown>) => {
  const payload = event.data;
  if (!isEngineRequestMessage(payload)) {
    return;
  }

  void (async () => {
    try {
      const response = await handleRequest(payload);
      self.postMessage(response);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Worker execution failed";
      const response: EngineResponseMessage = {
        id: payload.id,
        kind: payload.kind,
        ok: false,
        error: message,
      };
      self.postMessage(response);
    }
  })();
});
