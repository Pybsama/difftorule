# Reproducing the local CPU benchmark

Use the repository root as the working directory. Run `pnpm build` first. The replay command in [the report](../../docs/benchmark-report.md) needs only the workspace packages. Fresh inference also requires Python 3, a C++17 compiler, CMake, a local llama.cpp checkout at `41d38364e69805827ed0a87927d4f535ad830b02` (b7836), and the exact combined Ollama Qwen3-VL 2B thinking Q4_K_M blob.

The original environment used macOS arm64, AppleClang 21, Accelerate, Node 26.7.0, pnpm 10.26.2 and the source bundle shipped with node-llama-cpp 3.15.1. No inference server or API key is needed. Set `LLAMA_SRC` to the checkout directory. For an existing local bundle, use `git clone "$BUNDLE" "$LLAMA_SRC"` to populate a new directory.

```bash
set -e
test "$(git -C "$LLAMA_SRC" rev-parse HEAD)" = 41d38364e69805827ed0a87927d4f535ad830b02
work=$(mktemp -d)
blob="$HOME/.ollama/models/blobs/sha256-ebabfa59b71a5b96e0281ec2994977e785284e0939807a99fc340dec3c6f10de"
python3 scripts/local/text_weights.py "$blob" "$work/text.gguf"
shasum -a 256 "$work/text.gguf"
cmake -S "$LLAMA_SRC" -B "$work/build" -DGGML_METAL=OFF -DGGML_OPENMP=OFF \
  -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF \
  -DLLAMA_BUILD_TOOLS=OFF -DLLAMA_BUILD_COMMON=OFF -DCMAKE_BUILD_TYPE=Release
cmake --build "$work/build" --target llama -j 8
c++ -O3 -std=c++17 -I"$LLAMA_SRC/include" -I"$LLAMA_SRC/ggml/include" \
  scripts/local/infer.cpp -L"$work/build/bin" -Wl,-rpath,"$work/build/bin" \
  -lllama -o "$work/infer"
node scripts/local/run.mjs "$work/infer" "$work/text.gguf" "$work/results.json"
node scripts/live-benchmark.mjs --replay "$work/results.json"
```

## What this measures

The pinned combined GGUF lacks the vision position metadata required by this llama.cpp version. The converter checks its SHA-256 before using file-specific offsets. It copies the 310 language tensors unchanged, omits the vision tower and selects the Qwen3 text graph for one-dimensional positions. Expected text GGUF SHA-256 is `eda2c2af49b02eb9984ed15f8095ecce87f09f79b4d2f3dd14a19d47d785a6dc`. This is a local text-only configuration. It does not measure the stock Ollama chat service or the full multimodal model.

Each call starts a new CPU context with eight threads and greedy decoding. The assistant prefix closes the thinking block immediately. The tokenizer counts the complete rendered prompt including that prefix. Output counts include generated JSON tokens and exclude the end token. The runner fails on a 4,096-token generation limit or invalid output.

The grammar fixes the response structure. It caps reasons at 144 characters, quotes at 256, short values at 48 and variable-length lists at six entries. Text may stop mid-sentence at these limits. For A and B it fixes BPI label count and operational row keys in input order. The model chooses labels, ambiguity, reasons, permissions and target values. For C it requires evidence fields, including quantities and an expected total, with empty lists allowed. It supplies no correct totals, conflict flags or expected decisions. The runner passes model output through the core extractor and permission checks. Each log entry includes the grammar hash, model input and response. Different hardware or builds may change greedy predictions. Offline replay checks the grammar hashes and reproduces scoring of the saved responses.
