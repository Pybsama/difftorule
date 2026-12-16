import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, unlinkSync, writeFileSync } from "node:fs";
import { benchmark } from "../benchmark.mjs";
import { grammarFor } from "./grammar.mjs";

const [binary, weights, filename] = process.argv.slice(2);
assert(binary && weights && filename && !existsSync(filename), "Supply inference binary, text GGUF and a new log path");
const digest = createHash("sha256");
for await (const chunk of createReadStream(weights)) digest.update(chunk);
assert.equal(digest.digest("hex"), "eda2c2af49b02eb9984ed15f8095ecce87f09f79b4d2f3dd14a19d47d785a6dc",
  "Expected the pinned Qwen text weights from text_weights.py");
const model = "qwen3-vl:2b-thinking-Q4_K_M/text-only-qwen3";

const startedAt = new Date().toISOString();
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
let count = 0;
const report = await benchmark({
  model, rates: { input: 0, output: 0 },
  send(request) {
    const prompt = request.messages.map(m => `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`).join("") +
      "<|im_start|>assistant\n<think>\n\n</think>\n\n";
    const grammar = grammarFor(JSON.parse(request.messages[1].content));
    console.error("Starting inference", ++count, new Date().toISOString());
    const raw = execFileSync(binary, [weights, grammar], { input: prompt, encoding: "utf8", timeout: 900000, stdio: "pipe" });
    const [prompt_tokens, completion_tokens] = raw.split("\n", 1)[0].split(" ").map(Number);
    const content = raw.slice(raw.indexOf("\n") + 1).trim();
    JSON.parse(content);
    console.error("Measured tokens", prompt_tokens, completion_tokens);
    const response = { model, usage: { prompt_tokens, completion_tokens, total_tokens: prompt_tokens + completion_tokens },
      choices: [{ finish_reason: "stop", message: { content } }],
      grammarSha256: createHash("sha256").update(grammar).digest("hex") };
    writeFileSync(filename + "." + count + ".part", JSON.stringify({ request, response }), { flag: "wx" });
    return response;
  },
});
writeFileSync(filename, JSON.stringify({ revision, startedAt, finishedAt: new Date().toISOString(),
  runtime: "llama.cpp b7836, CPU, 8 threads, greedy GBNF, no thinking prefix generation", report }, null, 2) + "\n", { flag: "wx" });
console.table(report.totals);
for (let i = 1; i <= count; i++) unlinkSync(filename + "." + i + ".part");
