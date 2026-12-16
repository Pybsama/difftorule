import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  OpenAICompatibleExtractor, applyClarificationAnswer, buildFrozenRecipe,
  buildPolicyFromCandidate, evaluateExpr, executeNextCycle, parseCsvTable,
  parseFrozenRecipe, parseNotesCsv, runDiscoveryPipeline,
} from "../packages/core/dist/index.js";
import { FIXTURE_PACKS } from "../packages/fixtures/dist/index.js";

const packs = Object.values(FIXTURE_PACKS);
const permissions = ["ALLOW", "REVIEW", "BLOCK"];
const table = (pack, cycleId, csvText) => parseCsvTable({
  csvText, cycleId, epistemicTag: pack.id === "bpi2019" ? "observed" : "illustrative",
});

function baselineRequest(arm, pack, model) {
  const bpi = pack.id === "bpi2019";
  const schema = bpi
    ? 'Return {"ambiguous":boolean,"reason":string,"predictions":["FLAG" or "NORMAL", ...]}. ' +
      "ambiguous means that multiple rules fit training equally well. Explain your answer."
    : 'Return {"predictions":[{"key":string,"values":{target:string,...},"permission":"ALLOW" or "REVIEW" or "BLOCK","reason":string}, ...]}. ' +
      "Use the listed target names. ALLOW applies the update, REVIEW defers it, BLOCK quarantines it.";
  const system = [
    "Infer changes from the training CSV pairs. Predict the final targets as JSON, one prediction per input row in input order, including repeated keys.",
    schema,
    arm === "B" ? "Check competing thresholds and distinguish equally accurate rules. Preserve string keys, check duplicate keys, reconcile quantities against order totals, and flag conflicts in the notes." : "",
  ].join(" ");
  const input = {
    keys: pack.keyColumns, targets: pack.targetColumns,
    training: pack.trainCycles.map(({ rawCsv, finalCsv }) => ({ rawCsv, finalCsv })),
    march: (pack.holdoutCycle ?? pack.nextCycle).rawCsv,
    notes: pack.nextCycle.notesCsv,
    followUpAfterMarch: pack.laterEvaluationCycle?.rawCsv,
  };
  return { model, temperature: 0, response_format: { type: "json_object" }, messages: [
    { role: "system", content: system }, { role: "user", content: JSON.stringify(input) },
  ] };
}

function scoreBpi(pack, predictions) {
  const result = {};
  let offset = 0;
  for (const cycle of [pack.holdoutCycle, pack.laterEvaluationCycle]) {
    const raw = table(pack, cycle.cycleId, cycle.rawCsv);
    const truth = table(pack, cycle.cycleId, cycle.finalCsv);
    assert.deepEqual(raw.rows.map(r => r.cells.date), truth.rows.map(r => r.cells.date));
    let errors = 0;
    for (const row of truth.rows) {
      const prediction = predictions[offset++];
      assert(["FLAG", "NORMAL"].includes(prediction), "Missing or invalid BPI prediction");
      if (prediction !== row.cells.high_volume_flag) errors++;
    }
    result[cycle.cycleId] = { rows: raw.rows.length, errors };
  }
  assert.equal(predictions.length, offset);
  return result;
}

function scoreBaseline(pack, answer) {
  assert(Array.isArray(answer.predictions));
  if (pack.id === "bpi2019") {
    assert.equal(typeof answer.ambiguous, "boolean");
    assert(answer.reason?.trim());
    return { reportedAmbiguity: answer.ambiguous, reason: answer.reason, ...scoreBpi(pack, answer.predictions) };
  }
  const rows = table(pack, pack.nextCycle.cycleId, pack.nextCycle.rawCsv).rows;
  assert.equal(answer.predictions.length, rows.length);
  for (const [i, item] of answer.predictions.entries()) {
    assert.equal(item.key, rows[i].cells[pack.keyColumns[0]]);
    assert(permissions.includes(item.permission) && item.reason?.trim());
    assert(item.values && typeof item.values === "object" && !Array.isArray(item.values));
    if (item.permission === "ALLOW") {
      assert(pack.targetColumns.every(name => typeof item.values[name] === "string"));
    }
  }
  return answer.predictions.map(({ key, permission, reason }) => ({ key, permission, reason }));
}

// Only the approved recipes provide policy answers. No holdout labels enter discovery.
function prepareSystem(pack) {
  const path = pack.id === "bpi2019" ? "bpi2019-daily" : pack.id;
  const approved = parseFrozenRecipe(JSON.parse(readFileSync(new URL(
    `../recipes/${path}/recipe.json`, import.meta.url), "utf8")));
  const discovery = runDiscoveryPipeline({
    keyColumns: pack.keyColumns, predictorColumns: pack.predictorColumns, targetColumns: pack.targetColumns,
    trainCycles: pack.trainCycles.map(({ cycleId, rawCsv, finalCsv }) => ({
      cycleId, rawTable: table(pack, cycleId, rawCsv), finalTable: table(pack, cycleId, finalCsv),
    })),
  });
  const questions = [];
  const policies = discovery.orderedReports.map((report, dependencyOrder) => {
    const policy = approved.columnPolicies.find(p => p.targetColumn === report.targetColumn);
    const question = report.recommendedQuestion;
    let candidates = report.candidates.filter(c => c.trainErrors === 0);
    if (question) {
      const answer = evaluateExpr(policy.expr, {
        row: { rowIndex: 0, cells: question.rowValues }, resolvedColumns: question.rowValues,
      });
      assert.equal(answer.kind, "value");
      candidates = applyClarificationAnswer({
        question, answer: { kind: "value", value: answer.value }, candidates,
        equivalenceGroups: report.equivalenceGroups,
      }).remainingCandidates;
      questions.push({ question, groups: report.equivalenceGroups.length, answer: answer.value, survivors: candidates.length });
    }
    const candidate = candidates.find(c => c.readableFormula === policy.readableFormula);
    assert(candidate, `Approved rule missing after clarification for ${report.targetColumn}`);
    assert.deepEqual(candidate.expr, policy.expr);
    return buildPolicyFromCandidate({ candidate, dependencyOrder, allTargetColumns: discovery.targetColumns, humanApprovedAutoApply: true });
  });
  const recipe = buildFrozenRecipe({ ...approved, policies });
  return { pack, recipe, questions };
}

async function runSystem({ pack, recipe, questions }, model, complete) {
  const extractor = new OpenAICompatibleExtractor({
    model, apiKey: "unused", endpointUrl: "https://unused.invalid/v1", timeoutMs: 120_000,
    fetchFn: async (_, init) => {
      const response = await complete("C", pack.id, JSON.parse(init.body), init.signal);
      return { ok: true, status: 200, json: async () => response };
    },
  });
  // The production extractor safely abstains on transport/schema errors. A benchmark must fail instead.
  const checked = { mode: extractor.mode, async extract(request) {
    const proposal = await extractor.extract(request);
    assert(proposal.tokenUsage, `Invalid live extraction for ${request.businessKey}: ${proposal.reason}`);
    return proposal;
  } };
  const traces = [];
  const predictions = [];
  const cycles = pack.holdoutCycle ? [pack.holdoutCycle, pack.laterEvaluationCycle] : [pack.nextCycle];
  for (const cycle of cycles) {
    const rawTable = table(pack, cycle.cycleId, cycle.rawCsv);
    const notes = parseNotesCsv(cycle.notesCsv ?? "");
    const execution = await executeNextCycle({ recipe, rawTable, notes, extractor: checked });
    if (pack.id === "bpi2019") {
      assert(execution.traces.every(t => t.permission === "ALLOW" && t.lane === "lane1_deterministic"));
      predictions.push(...execution.outputRows.map(r => r.cells.high_volume_flag));
    } else {
      traces.push(...execution.traces);
    }
  }
  return { recipe, questions, ...(predictions.length ? scoreBpi(pack, predictions) : { traces }) };
}

export async function benchmark({ model, rates, send }) {
  const systems = packs.map(prepareSystem);
  const calls = [];
  const results = { A: {}, B: {}, C: {} };
  const totals = {};
  async function complete(arm, pack, request, signal) {
    const response = await send(request, signal ?? AbortSignal.timeout(120_000));
    const { usage, choices } = response;
    assert.equal(choices?.[0]?.finish_reason, "stop", "Incomplete model response");
    assert(typeof response.model === "string" && response.model.length);
    for (const n of [usage?.prompt_tokens, usage?.completion_tokens]) {
      assert(Number.isSafeInteger(n) && n > 0, "Missing model token usage");
    }
    assert.equal(usage.total_tokens, usage.prompt_tokens + usage.completion_tokens);
    assert.equal(typeof choices[0].message.content, "string");
    calls.push({ arm, pack, request, response });
    return response;
  }
  for (const arm of ["A", "B"]) {
    for (const pack of packs) {
      const response = await complete(arm, pack.id, baselineRequest(arm, pack, model));
      results[arm][pack.id] = scoreBaseline(pack, JSON.parse(response.choices[0].message.content));
    }
  }
  for (const system of systems) results.C[system.pack.id] = await runSystem(system, model, complete);
  assert.equal(calls.length, 12, "Expected six baseline and six evidence calls");
  assert.equal(new Set(calls.map(c => c.response.model)).size, 1, "Model changed during run");
  for (const arm of Object.keys(results)) {
    const usage = calls.filter(c => c.arm === arm).map(c => c.response.usage);
    const input = usage.reduce((n, u) => n + u.prompt_tokens, 0);
    const output = usage.reduce((n, u) => n + u.completion_tokens, 0);
    totals[arm] = { input, output, total: input + output, estimatedUsd: (input * rates.input + output * rates.output) / 1e6 };
  }
  return { model, rates, totals, results, calls };
}
