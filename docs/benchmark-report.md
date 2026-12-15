# DiffToRule benchmark report

This report separates directly measured deterministic engine benchmarks from live multi-arm LLM evaluations that remain pending maintainer execution with live API credentials.

## Deterministic core verification

All measurements below were collected by running the Vitest suite and `@difftorule/core` pipeline against the workspace packages at `packages/core` and `packages/fixtures`.

Command executed:

```bash
pnpm test
```

Measured test suite summary:

| Test file | Scope verified | Status |
| --- | --- | --- |
| `packages/core/test/align.test.ts` | Leading-zero preservation, composite key encoding, duplicate quarantine, CSV errors | `24/24` passed |
| `packages/core/test/sql-parity.test.ts` | ANSI/SQLite SQL parity across all Lane 1 IR variants and rejection rules | `6/6` passed |
| `packages/core/test/lanes-and-llm.test.ts` | DAG cycle/leakage rejection, permission gate invariants, mocked live/recorded verification | `4/4` passed |
| `packages/core/test/evaluate.test.ts` | End-to-end discovery, freeze, 3-lane execution, holdout on operational packs | `2/2` passed |
| `packages/core/test/synthesize-ambiguity.test.ts` | Multi-predicate synthesis, `AND` synthesis, mapping abstention, `unknown` escalation | `4/4` passed |
| `packages/core/test/bpi-holdout-trap.test.ts` | BPI-2019 `678`-predicate scan, Jan 2 flip sensitivity, Mar blind holdout, `Q(x)` fix | `3/3` passed |
| `packages/cli/test/cli.test.ts` | Real subprocess E2E (`demo`, `discover`, `clarify`, `eval`, `apply`, `export-sql`, `.xlsx` roundtrip, `recipes/*/recipe.json`) | `7/7` passed |

All workspace checks pass at `50/50` tests across `7` test files (`43` in `@difftorule/core` and `7` E2E tests in `@difftorule/cli`).

## BPI-2019 perfect holdout trap benchmark

- **Data source.** `packages/fixtures/bpi2019-daily/` (`365` daily rows across `2018-01-01` to `2018-12-31`). Daily operational counts are **observed** data from BPI Challenge 2019 (CC BY 4.0). The target `high_volume_flag` (`po_lines_created >= 10`) is an **illustrative** policy. All counts and error rates below are **measured** outputs of `@difftorule/core`.

| Evaluation metric | Spurious rule (`goods_received >= 1`) | Clarified rule (`po_lines_created >= 10`) |
| --- | --- | --- |
| Jan to Feb training accuracy (`59` rows) | `59/59` (`0` errors) | `59/59` (`0` errors) |
| Predicates scanned / programs evaluated | `678` / `700` | `678` / `700` |
| Equivalent 0-error rule groups found | `3` | `3` |
| Training unanimity across groups | `94.92%` (`56/59` rows) | `94.92%` (`56/59` rows) |
| Mar blind holdout (`31` rows) | `31/31` (`0` errors) | `31/31` (`0` errors) |
| Apr to Dec follow-up (`275` rows) | `261/275` (`14` critical errors) | `275/275` (`0` critical errors) |
| Automatic precision (Mar + Apr to Dec) | `0.9542` (`292/306`) | `1.0000` (`306/306`) |
| Automation coverage (Mar + Apr to Dec) | `1.0000` | `1.0000` |
| Model tokens used | `0` | `0` |

Single-row flip sensitivity on the Jan to Feb training set:

- Flipping the single row `2018-01-02` (`po_lines_created = 9`, `NORMAL` flipped to `FLAG`) expands perfect training rules from `3` to `9` and drops `po_lines_created >= 10` out of the zero-error set into 1-error near-optimal status.
- Answering `Q(x)` (`qScore = 2`, counterfactual row `po_lines_created=10, goods_received=0, invoices_received=0, invoices_cleared=0`) with `"FLAG"` isolates `IF po_lines_created >= 10 THEN "FLAG" ELSE "NORMAL"` as the sole surviving candidate.

## Operational pack deterministic and recorded benchmarks

Both operational packs below use **illustrative** CSV fixtures and `RecordedEvidenceExtractor` (`recorded_model`) for Lane 2 replay.

### Discovery measurements (`supplier-rescheduling` and `finance-reconciliation`)

| Pack | Target column | Training rows | Predicates scanned | Programs evaluated | Perfect rules / groups | Top discovered formula | `Q(x)` score |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `supplier-rescheduling` | `supplier_code` | `16` | `516` | `26` | `1` / `1` | `TRIM.UPPER(supplier_code)` | None |
| `supplier-rescheduling` | `delay_days` | `16` | `0` | `42` | `1` / `1` | `DATE_DIFF_DAYS(delivery_date, requested_date)` | None |
| `supplier-rescheduling` | `escalation_level` | `16` | `532` | `571` | `1` / `3` | `IF delay_days >= 5 THEN "ESCALATE" ELSE IF delay_days >= 3 THEN "WATCH" ELSE "NONE"` | `2` |
| `finance-reconciliation` | `cost_center` | `9` | `1028` | `21` | `2` / `1` | `TRIM.UPPER(cost_center)` | None |
| `finance-reconciliation` | `audit_status` | `9` | `1028` | `1059` | `8` / `3` | `IF gross_amount >= 4901 THEN "FINANCE_REVIEW" ELSE "AUTO_CLEAR"` (tied at 0 errors with `gross_amount >= 5000`) | `16` |

On `finance-reconciliation`, `audit_status` produces `8` perfect rules across `3` equivalence groups because training rows sit at `4900` and `5100`. The `Q(x)` question probes `gross_amount=4900` (and counterfactuals around `5000`) with `qScore = 16` before March invoice `00904302` arrives at `gross_amount = 5000.00`.

### Next-cycle execution measurements (`mar-raw.csv` + `mar-notes.csv`)

| Metric | `supplier-rescheduling` (`2026-03`) | `finance-reconciliation` (`2026-03`) |
| --- | --- | --- |
| Raw rows / matched rows | `8` / `6` | `4` / `4` |
| Quarantined events | `1` (`00001099` duplicate key) | `0` |
| `lane1_deterministic` cells | `11` (`0` tokens) | `6` (`0` tokens) |
| `lane2_ai_grounded` cells | `1` (`00001023` verified split delivery) | `1` (`00904303` verified credit memo) |
| `lane3_human` cells | `12` (`00001024`, `00001025`, `00001026`, `00001099`) | `1` (`00904304` tax-exemption hold) |
| Permission `ALLOW` / `REVIEW` / `BLOCK` | `12` / `6` / `6` | `7` / `1` / `0` |
| Recorded replay tokens (input / output) | `720` / `192` (`$0.000224`) | `360` / `96` (`$0.000112`) |

### Holdout evaluation measurements

- `supplier-rescheduling` evaluated on `2026-02` (`8` rows across `3` targets = `24` cells) scores `automaticPrecision = 1.0`, `automationCoverage = 1.0`, `criticalViolations = 0`, and `falseChangeRate = 0`.
- `finance-reconciliation` evaluated on `2026-01` and `2026-02` (`9` rows across `2` targets = `18` cells) scores `automaticPrecision = 1.0`, `automationCoverage = 1.0`, `criticalViolations = 0`, and `falseChangeRate = 0`.

## Live 3-arm LLM baseline comparison protocol

To evaluate DiffToRule's deterministic discovery and grounded Lane 2 verification against pure LLM prompting on spreadsheet-to-rule automation, run the 3-arm benchmark with live API credentials.

### Benchmark arms

- **Arm A (Naive single-shot prompt).** Provide the Jan to Feb raw/final CSV pairs and March raw CSV/notes to the model with instructions to output March predictions directly as JSON.
- **Arm B (Expert structured prompt).** Provide schema constraints, explicit instructions to check for ambiguous thresholds, duplicate keys, and quantity conservation, and ask the model to infer rules and predict March plus Apr to Dec rows.
- **Arm C (DiffToRule full system).** Run `runDiscoveryPipeline`, resolve the `Q(x)` distinguishing question, freeze the recipe, run `executeNextCycle` with `OpenAICompatibleExtractor`, and enforce `verifyExtractionProposal` plus `evaluatePermissionGate`.

### Reproduction command

Export an OpenAI-compatible API endpoint, key, and model, build the workspace, and run the frozen recipes with `OpenAICompatibleExtractor`:

```bash
export DIFFTORULE_LLM_API_KEY="sk-..."
pnpm build
node packages/cli/dist/index.js apply \
  --recipe recipes/supplier-rescheduling/recipe.json \
  --input packages/fixtures/supplier-rescheduling/mar-raw.csv \
  --notes packages/fixtures/supplier-rescheduling/mar-notes.csv \
  --llm-url https://api.openai.com/v1 \
  --llm-model gpt-4o-mini \
  --llm-key-env DIFFTORULE_LLM_API_KEY \
  --report supplier-live-report.json
```

### Results table (`[PENDING LIVE RUN]`)

Live model calls have not yet been executed in this repository. Do not cite these cells as measured until populated by a maintainer run with recorded logs.

| Metric | Arm A (Naive LLM) | Arm B (Expert LLM) | Arm C (DiffToRule + Live Lane 2) |
| --- | --- | --- | --- |
| BPI-2019 ambiguity detection | `[PENDING LIVE RUN]` | `[PENDING LIVE RUN]` | `Detected (3 groups, Q(x)=2)` |
| BPI-2019 Apr to Dec errors (`275` rows) | `[PENDING LIVE RUN]` | `[PENDING LIVE RUN]` | `0` (verified deterministic Lane 1) |
| Supplier duplicate `00001099` quarantined | `[PENDING LIVE RUN]` | `[PENDING LIVE RUN]` | `BLOCK` (`quarantined=1`) |
| Supplier `00001024` qty mismatch (`270 vs 300`) | `[PENDING LIVE RUN]` | `[PENDING LIVE RUN]` | `REVIEW` (caught by deterministic sum check) |
| Supplier `00001025` conflict (`EV-303` vs `EV-304`) | `[PENDING LIVE RUN]` | `[PENDING LIVE RUN]` | `REVIEW` (caught by conflict detector) |
| Total tokens across all 3 packs | `[PENDING LIVE RUN]` | `[PENDING LIVE RUN]` | `[PENDING LIVE RUN]` |
| Estimated USD cost across all 3 packs | `[PENDING LIVE RUN]` | `[PENDING LIVE RUN]` | `[PENDING LIVE RUN]` |
