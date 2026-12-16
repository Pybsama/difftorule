import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { grammarFor } from "./local/grammar.mjs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { benchmark } from "./benchmark.mjs";

const [mode, filename] = process.argv.slice(2);
if (mode === "--replay" && filename) {
  const { report } = JSON.parse(readFileSync(filename, "utf8"));
  let index = 0;
  const replay = await benchmark({
    model: report.model, rates: report.rates,
    send(request) {
      const call = report.calls[index++];
      assert.deepEqual(request, call.request);
      if (call.response.grammarSha256) {
        const grammar = grammarFor(JSON.parse(request.messages[1].content));
        assert.equal(createHash("sha256").update(grammar).digest("hex"), call.response.grammarSha256);
      }
      return call.response;
    },
  });
  assert.deepEqual(replay, report);
  console.log("Offline replay matches logged requests, scores and totals.");
  console.table(replay.totals);
} else if (mode === "--live" && filename) {
  const env = process.env;
  const key = env.DIFFTORULE_LLM_API_KEY?.trim() || env.OPENAI_API_KEY?.trim();
  assert(key, "Set DIFFTORULE_LLM_API_KEY or OPENAI_API_KEY before running live.");
  const endpoint = new URL(env.DIFFTORULE_LLM_URL || "https://api.openai.com/v1");
  assert(!endpoint.username && !endpoint.password && !endpoint.search && !endpoint.hash);
  assert(endpoint.protocol === "https:" || (endpoint.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)));
  assert(env.DIFFTORULE_LLM_API_KEY?.trim() || endpoint.origin === "https://api.openai.com", "Use a dedicated key for a custom endpoint.");
  const model = env.DIFFTORULE_LLM_MODEL || "gpt-4o-mini";
  const rates = {
    input: Number(env.DIFFTORULE_INPUT_USD_PER_MILLION?.trim() || NaN),
    output: Number(env.DIFFTORULE_OUTPUT_USD_PER_MILLION?.trim() || NaN),
  };
  for (const rate of Object.values(rates)) assert(Number.isFinite(rate) && rate >= 0, "Supply both input and output rates in USD per million tokens.");
  assert(!existsSync(filename), "Choose a new log filename.");
  const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const startedAt = new Date().toISOString();
  const url = endpoint.href.replace(/\/+$/, "") + "/chat/completions";
  const report = await benchmark({
    model, rates,
    async send(request, signal) {
      const response = await fetch(url, {
        method: "POST", redirect: "error", signal,
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      assert(response.ok, `Model HTTP ${response.status}`);
      return response.json();
    },
  });
  const log = JSON.stringify({ revision, startedAt, finishedAt: new Date().toISOString(), url, report }, null, 2);
  assert(!log.includes(key), "Credential detected in log, refusing to save.");
  writeFileSync(filename, log + "\n", { flag: "wx", mode: 0o600 });
  console.table(report.totals);
} else {
  throw Error("Usage: node scripts/live-benchmark.mjs --live|--replay <log.json>");
}
