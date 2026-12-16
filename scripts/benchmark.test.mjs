import { test } from "node:test";
import assert from "node:assert/strict";
import { benchmark } from "./benchmark.mjs";

const config = { model: "mock", rates: { input: 1, output: 2 } };
function mock(request) {
  const input = JSON.parse(request.messages[1].content);
  let answer;
  if (input.notes && !input.training) {
    answer = { abstained: true, reason: "test abstention" };
  } else if (input.followUpAfterMarch) {
    assert(!JSON.stringify(input).includes("2018-03-01,10,3,0,77,FLAG"));
    answer = { ambiguous: false, reason: "mock", predictions: Array(306).fill("NORMAL") };
  } else {
    const keys = input.march.trim().split("\n").slice(1).map(line => line.split(",")[0]);
    answer = { predictions: keys.map(key => ({ key, values: {}, permission: "REVIEW", reason: "mock" })) };
  }
  return {
    model: "mock", choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  };
}

test("offline only: counts all calls, scores both periods and replays using the real gates", async () => {
  const report = await benchmark({ ...config, send: mock });
  assert.equal(report.calls.length, 12);
  assert.equal(report.totals.A.total, 45);
  assert.equal(report.totals.B.estimatedUsd, 60 / 1e6);
  assert.equal(report.totals.C.total, 90);
  assert(report.results.A.bpi2019["2018-04-12"].errors > 0);
  assert.deepEqual(report.results.C.bpi2019["2018-04-12"], { rows: 275, errors: 0 });
  assert.deepEqual(report.results.C.bpi2019["2018-03"], { rows: 31, errors: 0 });
  const duplicate = report.results.C["supplier-rescheduling"].traces.filter(t => t.key === "00001099");
  assert.equal(duplicate.length, 6);
  assert(duplicate.every(t => t.permission === "BLOCK"));
  const saved = JSON.parse(JSON.stringify(report));
  let i = 0;
  const replay = await benchmark({ ...config, send(request) {
    assert.deepEqual(request, saved.calls[i].request);
    return saved.calls[i++].response;
  } });
  assert.deepEqual(replay, saved);
});

test("rejects unmetered, incomplete or failed responses instead of counting abstentions", async () => {
  await assert.rejects(benchmark({ ...config, send: r => ({ ...mock(r), usage: undefined }) }), /usage/);
  await assert.rejects(benchmark({ ...config, send(r) {
    const response = mock(r);
    response.choices[0].message.content = '{"ambiguous":false,"reason":"test","predictions":[]}';
    return response;
  } }), /BPI prediction/);
  await assert.rejects(benchmark({ ...config, send(r) {
    if (JSON.parse(r.messages[1].content).businessKey) throw Error("offline");
    return mock(r);
  } }), /Invalid live extraction/);
});
