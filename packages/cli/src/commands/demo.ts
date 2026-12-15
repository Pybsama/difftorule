import {
  RecordedEvidenceExtractor,
  applyClarificationAnswer,
  buildFrozenRecipe,
  buildPolicyFromCandidate,
  evaluateHoldout,
  executeNextCycle,
  exportRestrictedSql,
  parseCsvTable,
  parseCycleId,
  parseNotesCsv,
  runDiscoveryPipeline,
  type ApprovedColumnPolicy,
  type CandidateRule,
  type EvidenceEpistemicTag,
  type HoldoutCycleInput,
  type TargetSynthesisReport,
} from "@difftorule/core";
import { FIXTURE_PACKS, type FixturePackId } from "@difftorule/fixtures";
import {
  formatHoldoutReport,
  formatNextCycleSummary,
  formatSqlExportSummary,
  formatTargetDiscoverySummary,
} from "../format.js";
import { parseDemoOptions, parseFixturePackId } from "../validate.js";

interface ClarificationSummaryEntry {
  readonly targetColumn: string;
  readonly questionPrompt: string | null;
  readonly answerApplied: string | null;
  readonly selectedFormula: string;
  readonly eliminatedGroupsCount: number;
}

function corruptBpiJan2FinalCsv(janFinalCsv: string): string {
  const lines = janFinalCsv.split(/\r?\n/);
  const updated = lines.map((line) =>
    line.startsWith("2018-01-02,") ? line.replace(/,NORMAL$/, ",FLAG") : line,
  );
  return updated.join("\n");
}

function selectAuthoritativeCandidate(options: {
  readonly packId: FixturePackId;
  readonly report: TargetSynthesisReport;
}): {
  readonly candidate: CandidateRule;
  readonly clarification: ClarificationSummaryEntry;
} {
  const { packId, report } = options;
  const question = report.recommendedQuestion;

  if (packId === "bpi2019" && report.targetColumn === "high_volume_flag") {
    if (question === null) {
      throw new Error("Expected distinguishing question Q(x) for BPI-2019 high_volume_flag.");
    }
    const clarified = applyClarificationAnswer({
      question,
      answer: { kind: "value", value: "FLAG" },
      candidates: report.candidates,
      equivalenceGroups: report.equivalenceGroups,
    });
    const chosen = clarified.remainingCandidates[0];
    if (chosen === undefined) {
      throw new Error("Clarification answer FLAG unexpectedly eliminated all candidates.");
    }
    return {
      candidate: chosen,
      clarification: {
        targetColumn: report.targetColumn,
        questionPrompt: question.promptText,
        answerApplied: "FLAG",
        selectedFormula: chosen.readableFormula,
        eliminatedGroupsCount: clarified.eliminatedGroups.length,
      },
    };
  }

  if (packId === "supplier-rescheduling" && report.targetColumn === "escalation_level") {
    if (question !== null) {
      const clarified = applyClarificationAnswer({
        question,
        answer: { kind: "value", value: "ESCALATE" },
        candidates: report.candidates,
        equivalenceGroups: report.equivalenceGroups,
      });
      const chosen = clarified.remainingCandidates[0];
      if (chosen !== undefined) {
        return {
          candidate: chosen,
          clarification: {
            targetColumn: report.targetColumn,
            questionPrompt: question.promptText,
            answerApplied: "ESCALATE",
            selectedFormula: chosen.readableFormula,
            eliminatedGroupsCount: clarified.eliminatedGroups.length,
          },
        };
      }
    }
  }

  if (packId === "finance-reconciliation" && report.targetColumn === "audit_status") {
    if (question !== null) {
      const clarified = applyClarificationAnswer({
        question,
        answer: { kind: "value", value: "AUTO_CLEAR" },
        candidates: report.candidates,
        equivalenceGroups: report.equivalenceGroups,
      });
      const preferred =
        clarified.remainingCandidates.find((c) =>
          c.readableFormula.includes("gross_amount >= 5000"),
        ) ?? clarified.remainingCandidates[0];
      if (preferred !== undefined) {
        return {
          candidate: preferred,
          clarification: {
            targetColumn: report.targetColumn,
            questionPrompt: question.promptText,
            answerApplied: "AUTO_CLEAR",
            selectedFormula: preferred.readableFormula,
            eliminatedGroupsCount: clarified.eliminatedGroups.length,
          },
        };
      }
    }

    const fallback =
      report.candidates.find((c) => c.readableFormula.includes("gross_amount >= 5000")) ??
      report.candidates[0];
    if (fallback === undefined) {
      throw new Error("No candidates synthesized for finance-reconciliation audit_status.");
    }
    return {
      candidate: fallback,
      clarification: {
        targetColumn: report.targetColumn,
        questionPrompt: question?.promptText ?? null,
        answerApplied: null,
        selectedFormula: fallback.readableFormula,
        eliminatedGroupsCount: 0,
      },
    };
  }

  const best = report.candidates[0];
  if (best === undefined) {
    throw new Error(`No candidates synthesized for "${report.targetColumn}".`);
  }
  return {
    candidate: best,
    clarification: {
      targetColumn: report.targetColumn,
      questionPrompt: question?.promptText ?? null,
      answerApplied: null,
      selectedFormula: best.readableFormula,
      eliminatedGroupsCount: 0,
    },
  };
}

export async function runDemoCommand(
  rawPack: string | undefined,
  rawOptions: unknown,
): Promise<void> {
  const packId = parseFixturePackId(rawPack);
  const opts = parseDemoOptions(rawOptions);

  if (opts.corruptJan2 && packId !== "bpi2019") {
    throw new Error("--corrupt-jan2 is only supported for the bpi2019 demo pack.");
  }

  const packSpec = FIXTURE_PACKS[packId];
  const epistemicTag: EvidenceEpistemicTag =
    packId === "bpi2019" ? "observed" : "illustrative";

  const trainCycles = packSpec.trainCycles.map((cycle) => ({
    cycleId: cycle.cycleId,
    rawTable: parseCsvTable({
      csvText: cycle.rawCsv,
      cycleId: cycle.cycleId,
      epistemicTag,
    }),
    finalTable: parseCsvTable({
      csvText: cycle.finalCsv,
      cycleId: cycle.cycleId,
      epistemicTag,
    }),
  }));

  const discovery = runDiscoveryPipeline({
    keyColumns: packSpec.keyColumns,
    predictorColumns: packSpec.predictorColumns,
    targetColumns: packSpec.targetColumns,
    trainCycles,
  });

  const clarifications: ClarificationSummaryEntry[] = [];
  const policies: ApprovedColumnPolicy[] = discovery.orderedReports.map((report, idx) => {
    const { candidate, clarification } = selectAuthoritativeCandidate({ packId, report });
    clarifications.push(clarification);
    return buildPolicyFromCandidate({
      candidate,
      allTargetColumns: discovery.targetColumns,
      dependencyOrder: idx,
      preferredLane: "lane1_deterministic",
      humanApprovedAutoApply: true,
    });
  });

  const recipeIdMap: Readonly<Record<FixturePackId, string>> = {
    bpi2019: "bpi2019_daily",
    "supplier-rescheduling": "supplier_rescheduling_v1",
    "finance-reconciliation": "finance_reconciliation_v1",
  };

  const recipe = buildFrozenRecipe({
    recipeId: recipeIdMap[packId],
    keyColumns: discovery.keyColumns,
    predictorColumns: discovery.predictorColumns,
    policies,
  });

  const holdoutCycles: HoldoutCycleInput[] = [];
  if (packSpec.holdoutCycle !== undefined) {
    holdoutCycles.push({
      cycleId: parseCycleId(packSpec.holdoutCycle.cycleId),
      rawTable: parseCsvTable({
        csvText: packSpec.holdoutCycle.rawCsv,
        cycleId: packSpec.holdoutCycle.cycleId,
        epistemicTag,
      }),
      finalTable: parseCsvTable({
        csvText: packSpec.holdoutCycle.finalCsv,
        cycleId: packSpec.holdoutCycle.cycleId,
        epistemicTag,
      }),
    });
  }
  if (packSpec.laterEvaluationCycle !== undefined) {
    holdoutCycles.push({
      cycleId: parseCycleId(packSpec.laterEvaluationCycle.cycleId),
      rawTable: parseCsvTable({
        csvText: packSpec.laterEvaluationCycle.rawCsv,
        cycleId: packSpec.laterEvaluationCycle.cycleId,
        epistemicTag,
      }),
      finalTable: parseCsvTable({
        csvText: packSpec.laterEvaluationCycle.finalCsv,
        cycleId: packSpec.laterEvaluationCycle.cycleId,
        epistemicTag,
      }),
    });
  }
  if (holdoutCycles.length === 0) {
    const evalCycle = packSpec.trainCycles[1] ?? packSpec.trainCycles[0];
    if (evalCycle !== undefined) {
      holdoutCycles.push({
        cycleId: parseCycleId(evalCycle.cycleId),
        rawTable: parseCsvTable({
          csvText: evalCycle.rawCsv,
          cycleId: evalCycle.cycleId,
          epistemicTag,
        }),
        finalTable: parseCsvTable({
          csvText: evalCycle.finalCsv,
          cycleId: evalCycle.cycleId,
          epistemicTag,
        }),
      });
    }
  }

  const holdoutReport = await evaluateHoldout({ recipe, cycles: holdoutCycles });

  let spuriousComparison:
    | {
        readonly formula: string;
        readonly marchErrors: number;
        readonly marchTotal: number;
        readonly aprDecErrors: number;
        readonly aprDecTotal: number;
      }
    | undefined = undefined;

  let corruptedJan2:
    | {
        readonly corruptedKey: string;
        readonly perfectRulesCount: number;
        readonly perfectFormulas: readonly string[];
        readonly trueRuleEjectedToNearOptimal: boolean;
      }
    | undefined = undefined;

  if (packId === "bpi2019") {
    const bpiReport = discovery.reports["high_volume_flag"];
    const spurious = bpiReport?.candidates.find(
      (c) => c.readableFormula === 'IF goods_received >= 1 THEN "FLAG" ELSE "NORMAL"',
    );
    if (spurious !== undefined) {
      const spuriousRecipe = buildFrozenRecipe({
        recipeId: "bpi2019_spurious_goods_received",
        keyColumns: discovery.keyColumns,
        predictorColumns: discovery.predictorColumns,
        policies: [
          buildPolicyFromCandidate({
            candidate: spurious,
            allTargetColumns: discovery.targetColumns,
            dependencyOrder: 0,
            preferredLane: "lane1_deterministic",
            humanApprovedAutoApply: true,
          }),
        ],
      });
      const spuriousEval = await evaluateHoldout({
        recipe: spuriousRecipe,
        cycles: holdoutCycles,
      });
      const mar = spuriousEval.breakdowns.find((b) => b.cycleId === "2018-03");
      const aprDec = spuriousEval.breakdowns.find((b) => b.cycleId === "2018-04-12");
      spuriousComparison = {
        formula: spurious.readableFormula,
        marchErrors: mar?.incorrectAutomaticCount ?? 0,
        marchTotal: mar?.totalRows ?? 0,
        aprDecErrors: aprDec?.incorrectAutomaticCount ?? 0,
        aprDecTotal: aprDec?.totalRows ?? 0,
      };
    }

    if (opts.corruptJan2) {
      const janCycle = packSpec.trainCycles[0];
      if (janCycle === undefined) {
        throw new Error("Missing Jan cycle in BPI-2019 fixture");
      }
      const corruptedCycles = trainCycles.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              finalTable: parseCsvTable({
                csvText: corruptBpiJan2FinalCsv(janCycle.finalCsv),
                cycleId: c.cycleId,
                epistemicTag,
              }),
            }
          : c,
      );
      const corruptDiscovery = runDiscoveryPipeline({
        keyColumns: packSpec.keyColumns,
        predictorColumns: packSpec.predictorColumns,
        targetColumns: packSpec.targetColumns,
        trainCycles: corruptedCycles,
      });
      const corruptReport = corruptDiscovery.reports["high_volume_flag"];
      if (corruptReport !== undefined) {
        const perfectFormulas = corruptReport.candidates
          .filter((c) => c.trainErrors === 0)
          .map((c) => c.readableFormula);
        const trueRuleEjected = corruptReport.candidates.some(
          (c) =>
            c.readableFormula === 'IF po_lines_created >= 10 THEN "FLAG" ELSE "NORMAL"' &&
            c.trainErrors > 0 &&
            c.isNearOptimal,
        );
        corruptedJan2 = {
          corruptedKey: "2018-01-02",
          perfectRulesCount: corruptReport.perfectRulesCount,
          perfectFormulas,
          trueRuleEjectedToNearOptimal: trueRuleEjected,
        };
      }
    }
  }

  const nextRaw = parseCsvTable({
    csvText: packSpec.nextCycle.rawCsv,
    cycleId: packSpec.nextCycle.cycleId,
    epistemicTag,
  });
  const nextNotes =
    packSpec.nextCycle.notesCsv !== undefined
      ? parseNotesCsv(packSpec.nextCycle.notesCsv)
      : [];
  const usesRecordedExtractor = nextNotes.length > 0;
  const extractor = usesRecordedExtractor ? new RecordedEvidenceExtractor() : undefined;
  const nextCycleResult = await executeNextCycle({
    recipe,
    rawTable: nextRaw,
    ...(nextNotes.length > 0 ? { notes: nextNotes } : {}),
    ...(extractor !== undefined ? { extractor } : {}),
  });

  const sqlExport = exportRestrictedSql({ recipe });

  const jsonPayload = {
    pack: packId,
    title: packSpec.title,
    evidenceLabel: packSpec.evidenceLabel,
    discovery: {
      keyColumns: discovery.keyColumns,
      predictorColumns: discovery.predictorColumns,
      targetColumns: discovery.targetColumns,
      targets: discovery.orderedReports.map((r) => ({
        targetColumn: r.targetColumn,
        predicatesScanned: r.predicatesScanned,
        programsEvaluated: r.programsEvaluated,
        searchTruncated: r.searchTruncated,
        perfectRulesCount: r.perfectRulesCount,
        equivalenceGroupCount: r.equivalenceGroups.length,
        equivalenceGroups: r.equivalenceGroups.map((g) => ({
          formula: g.representative.readableFormula,
          trainErrors: g.trainErrors,
          trainTotal: g.trainTotal,
          memberCount: g.members.length,
        })),
        flipSensitivities: r.flipSensitivities,
        recommendedQuestion: r.recommendedQuestion,
      })),
    },
    ...(corruptedJan2 !== undefined ? { corruptedJan2 } : {}),
    ...(spuriousComparison !== undefined ? { spuriousComparison } : {}),
    clarifications,
    recipe,
    holdoutReport,
    nextCycle: {
      mode: usesRecordedExtractor ? ("recorded" as const) : ("none" as const),
      label: usesRecordedExtractor ? "[recorded]" : "[deterministic]",
      result: nextCycleResult,
    },
    sqlExport,
  };

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(jsonPayload, null, 2)}\n`);
    return;
  }

  process.stdout.write(`=== DiffToRule Demo: ${packSpec.title} [${packSpec.evidenceLabel}] ===\n`);
  for (const report of discovery.orderedReports) {
    process.stdout.write(`\n${formatTargetDiscoverySummary(report)}\n`);
  }

  if (corruptedJan2 !== undefined) {
    process.stdout.write(
      `\n[Corrupted Jan 2 Demo] Flipping ${corruptedJan2.corruptedKey} -> FLAG produces ${corruptedJan2.perfectRulesCount} wrong perfect rules (true rule ejected to near-optimal: ${corruptedJan2.trueRuleEjectedToNearOptimal}):\n`,
    );
    for (const formula of corruptedJan2.perfectFormulas) {
      process.stdout.write(`  - ${formula}\n`);
    }
  }

  if (spuriousComparison !== undefined) {
    process.stdout.write(
      `\nSpurious Rule Trap (${spuriousComparison.formula}):\n  Mar 2018 holdout: ${spuriousComparison.marchErrors}/${spuriousComparison.marchTotal} errors (passes blind holdout!)\n  Apr-Dec 2018: ${spuriousComparison.aprDecErrors}/${spuriousComparison.aprDecTotal} errors\n`,
    );
  }

  process.stdout.write("\nClarification & Frozen Recipe:\n");
  for (const item of clarifications) {
    process.stdout.write(
      `  - ${item.targetColumn}: ${item.selectedFormula}${item.answerApplied !== null ? ` (answered "${item.answerApplied}", eliminated ${item.eliminatedGroupsCount} group(s))` : ""}\n`,
    );
  }

  process.stdout.write(`\n${formatHoldoutReport(holdoutReport)}\n`);
  process.stdout.write(
    `\n${formatNextCycleSummary(nextCycleResult, usesRecordedExtractor ? "recorded" : "none")}\n`,
  );
  process.stdout.write(`\nRestricted SQL Export:\n${formatSqlExportSummary(sqlExport)}\n`);
}
