# DiffToRule benchmark report

The [local three-arm run](#three-arm-model-comparison) used Qwen text inference on 2026-12-16. It exposed an empty-extraction failure on supplier and finance notes. The deterministic measurements and recorded fixture replay below are separate experiments.

## Deterministic core verification

All measurements below were collected by running the Vitest suite and `difftorule-core` pipeline against the workspace packages at `packages/core` and `packages/fixtures`.

Command executed:

```bash
pnpm test
```

Measured test suite summary:

| Test file | Scope verified | Status |
| --- | --- | --- |
| `packages/core/test/align.test.ts` | Leading-zero preservation, composite key encoding, duplicate quarantine, CSV errors, semicolon uploads and linked notes | `28/28` passed |
| `packages/core/test/sap-ibp.test.ts` | Planning view unpivot, encoded periods, quarantine and expansion limits | `5/5` passed |
| `packages/core/test/sql-parity.test.ts` | ANSI/SQLite SQL parity across all Lane 1 IR variants and rejection rules | `6/6` passed |
| `packages/core/test/lanes-and-llm.test.ts` | DAG cycle/leakage rejection, permission gate invariants, mocked live/recorded verification | `4/4` passed |
| `packages/core/test/evaluate.test.ts` | End-to-end discovery, freeze, 3-lane execution, holdout on operational packs | `2/2` passed |
| `packages/core/test/synthesize-ambiguity.test.ts` | Multi-predicate synthesis, `AND` synthesis, mapping abstention, `unknown` escalation | `4/4` passed |
| `packages/core/test/bpi-holdout-trap.test.ts` | BPI-2019 `678`-predicate scan, Jan 2 flip sensitivity, Mar blind holdout, `Q(x)` fix | `5/5` passed |
| `packages/cli/test/cli.test.ts` | Real subprocess E2E (`demo`, `discover`, `clarify`, `eval`, `apply`, `export-sql`, `.xlsx` roundtrip, `recipes/*/recipe.json`) | `7/7` passed |

The workspace suite passed `61/61` tests across `8` test files (`54` core and `7` CLI). Two separate offline runner tests check scoring, replay and failure handling.

## BPI Challenge 2019 rule comparison

- **Data source.** `packages/fixtures/bpi2019-daily/` (`365` daily rows across `2018-01-01` to `2018-12-31`). Daily operational counts are **observed** data from BPI Challenge 2019 (CC BY 4.0). The target `high_volume_flag` (`po_lines_created >= 10`) is an **illustrative** policy. All counts and error rates below are **measured** outputs of `difftorule-core`.

| Evaluation metric | Spurious rule (`goods_received >= 1`) | Clarified rule (`po_lines_created >= 10`) |
| --- | --- | --- |
| Jan to Feb training accuracy (`59` rows) | `59/59` (`0` errors) | `59/59` (`0` errors) |
| Predicates scanned / programs evaluated | `678` / `700` | `678` / `700` |
| Rules with zero training errors | `3` | `3` |
| Training unanimity across all retained groups | `94.92%` (`56/59` rows) | `94.92%` (`56/59` rows) |
| Mar blind holdout (`31` rows) | `31/31` (`0` errors) | `31/31` (`0` errors) |
| Apr to Dec follow-up (`275` rows) | `261/275` (`14` critical errors) | `275/275` (`0` critical errors) |
| Automatic precision (Mar + Apr to Dec) | `0.9542` (`292/306`) | `1.0000` (`306/306`) |
| Automation coverage (Mar + Apr to Dec) | `1.0000` | `1.0000` |
| Model tokens used | `0` | `0` |

The three exact fits share one prediction group on training data. The two other groups have one and two training errors respectively. The third exact rule, `po_lines_created >= 11`, missed one day in March and two in April through December. Only the first two rules in the comparison above passed the full March holdout.

### Sensitivity and clarification

- Flipping the single row `2018-01-02` (`po_lines_created = 9`, `NORMAL` flipped to `FLAG`) expands perfect training rules from `3` to `9` and drops `po_lines_created >= 10` out of the zero-error set into 1-error near-optimal status.
- Answering `Q(x)` (`qScore = 2`, counterfactual row `po_lines_created=10, goods_received=0, invoices_received=0, invoices_cleared=0`) with `"FLAG"` isolates `IF po_lines_created >= 10 THEN "FLAG" ELSE "NORMAL"` as the sole surviving candidate.

## Operational pack deterministic and recorded benchmarks

Both operational packs below use **illustrative** CSV fixtures and `RecordedEvidenceExtractor` (`recorded_model`) for Lane 2 replay.

### Discovery measurements (`supplier-rescheduling` and `finance-reconciliation`)

| Pack | Target column | Training rows | Predicates scanned | Programs evaluated | Exact fits / all groups | Top discovered formula | `Q(x)` score |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `supplier-rescheduling` | `supplier_code` | `16` | `516` | `26` | `1` / `1` | `TRIM.UPPER(supplier_code)` | None |
| `supplier-rescheduling` | `delay_days` | `16` | `0` | `42` | `1` / `1` | `DATE_DIFF_DAYS(delivery_date, requested_date)` | None |
| `supplier-rescheduling` | `escalation_level` | `16` | `532` | `571` | `1` / `3` | `IF delay_days >= 5 THEN "ESCALATE" ELSE IF delay_days >= 3 THEN "WATCH" ELSE "NONE"` | `2` |
| `finance-reconciliation` | `cost_center` | `9` | `1028` | `21` | `2` / `1` | `TRIM.UPPER(cost_center)` | None |
| `finance-reconciliation` | `audit_status` | `9` | `1028` | `1059` | `8` / `3` | `IF gross_amount >= 4901 THEN "FINANCE_REVIEW" ELSE "AUTO_CLEAR"` (tied at 0 errors with `gross_amount >= 5000`) | `16` |

On `finance-reconciliation`, `audit_status` produces `8` perfect rules. The full candidate set spans `3` prediction groups. Training amounts near the threshold include `4900` and `5100`. The `Q(x)` question probes `gross_amount=4900` (and counterfactuals around `5000`) with `qScore = 16` before March invoice `00904302` arrives at `gross_amount = 5000.00`.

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

## Three-arm model comparison

This comparison tests direct spreadsheet predictions against a pipeline with an approved policy and live evidence extraction. It measures one configuration on three fixed packs. The operational packs lack final March labels, so their decision traces support case checks only.

### Benchmark arms

- **Arm A (single shot).** One direct prediction request per pack. Both prompting arms receive Jan and Feb raw/final pairs and March inputs. For comparability, both also receive BPI Apr to Dec raw rows in the same request. The original March-only Arm A prompt could not produce the follow-up metric.
- **Arm B (structured).** The same inputs and JSON contract, plus explicit checks for ambiguous thresholds, duplicate keys, quantity conservation and conflicting evidence.
- **Arm C (DiffToRule).** Discover rules from training pairs. Use each checked-in policy to answer its distinguishing question and break any remaining ties. Freeze the surviving approved rule, then run the engine with live evidence extraction, verification and permission gates. This arm has policy guidance unavailable to A and B. BPI uses Lane 1 only.

### Measured local results, 2026-12-16

**The live extractor missed the 270 vs 300 quantity discrepancy.** Arm C blocked the duplicate and routed the conflicting notes to review. It allowed the mismatched order because the model returned a valid quote with no quantities. The recorded fixture above supplies quantities and produces a different outcome.

| Metric | A, direct prompt | B, structured prompt | C, approved rules + live extraction |
| --- | --- | --- | --- |
| BPI ambiguity | Reported yes, unsupported explanation | Reported no | 3 exact fits, Q(x) = 2, one survivor after FLAG |
| BPI March errors / 31 | 9 | 9 | 0 |
| BPI Apr to Dec errors / 275 | 94 | 94 | 0 |
| Supplier duplicate `00001099` | REVIEW twice | ALLOW twice | BLOCK on both rows, all 6 cells |
| Supplier `00001024`, quantity mismatch | REVIEW, cited unrelated EV-304 | ALLOW | ALLOW, missed mismatch |
| Supplier `00001025`, conflicting notes | REVIEW, cited unrelated EV-305 | ALLOW | REVIEW, identified EV-303 and EV-304 |
| Model calls across three packs | 3 | 3 | 6 |
| Input / output tokens | 13,396 / 1,549 | 13,483 / 1,483 | 1,636 / 686 |
| Total model tokens | **14,945** | **14,966** | **2,322** |
| External API fees, USD | $0 | $0 | $0 |

Both prompting arms predicted `FLAG` for all 306 BPI rows. Arm A's explanation incorrectly claimed zero purchase order lines consistently meant FLAG. Neither output demonstrated competing rules. The local grammar limited reasons to 144 characters, and several explanations ended mid-sentence. Arm C received the approved policy answer and used **zero model tokens for BPI**. Its token total covers only the four supplier and two finance evidence calls. The earlier 14 errors belong to the separate deterministic spurious rule.

For supplier and finance, A and B return row decisions. C records per-cell permissions. The two supplier exception rows above use C's `delay_days` trace. A REVIEW with an unrelated citation does not demonstrate correct detection. Duplicate handling requires both rows to be blocked.

All six C responses contained empty `extractedQuantities` and `proposedValues` with `abstained=false`. The sum verifier only checks nonempty quantity lists. The conflict detector independently caught EV-303 and EV-304. Otherwise, verified empty proposals left deterministic policies active. No Lane 2 value was applied. Supplier traces contained 16 ALLOW, 2 REVIEW and 6 BLOCK. The split delivery and TBD cases both retained zero delay. All eight finance cells were allowed, including `AUTO_CLEAR` for invoice `00904304` despite its tax hold. These outcomes limit any claim about live safety or automation quality.

### Local inference and replay

The [run log](benchmarks/qwen3-vl-2b-local-2026-12-16.json) contains all 12 requests and responses, token counts, frozen rules, clarifications and operational traces. The revision field identifies the base commit `e4ac478`. Use the runner and adapters in this change with the log. Its SHA-256 is `a6a59720d2866d2df2d1c2ef4924a07166f2457f6b55b2bc28f754442b5067d1`.

```bash
pnpm build
node --test scripts/benchmark.test.mjs
node scripts/live-benchmark.mjs --replay docs/benchmarks/qwen3-vl-2b-local-2026-12-16.json
```

The [CPU run instructions](../scripts/local/README.md) pin the model weights, conversion, runtime and build settings. This run used Qwen3-VL 2B thinking Q4_K_M language weights only, the Qwen3 text graph, a closed thinking prefix, greedy decoding and constrained JSON. The grammar fixes row count and operational key order, including repeated keys. The local runner passes real model responses through the OpenAI-compatible extractor in process. No hosted service was used. The $0 fee excludes hardware, energy and runtime costs. A preliminary BPI attempt reached the 4,096-token cap without a complete answer. We bounded text fields and restarted all arms. Counts cover the completed run only.

### Optional hosted comparison

Run from the repository root with Node 20 or newer. Set `DIFFTORULE_LLM_API_KEY` securely in the environment. Set `DIFFTORULE_INPUT_USD_PER_MILLION` and `DIFFTORULE_OUTPUT_USD_PER_MILLION` to the applicable uncached rates. The estimate excludes discounts and taxes. The default base URL is `https://api.openai.com/v1` and the default model is `gpt-4o-mini`. Override with `DIFFTORULE_LLM_URL` and `DIFFTORULE_LLM_MODEL`.

```bash
pnpm build
node --test scripts/benchmark.test.mjs
node scripts/live-benchmark.mjs --live benchmark-log.json
node scripts/live-benchmark.mjs --replay benchmark-log.json
```

The hosted command makes six baseline requests and six evidence requests at temperature zero. It writes a new JSON log with revision, model, prompts, responses, token usage, rates, rules and decision traces. Replay checks the requests and recalculates scores offline. Inspect logs before sharing. Replay and mock tests do not establish live provenance. A fresh provider run may differ.

Score BPI labels in CSV order and compare against held-out labels only after prediction. Review each model's ambiguity explanation alongside its self-reported flag. For the supplier duplicate, check both occurrences for BLOCK. For quantity and conflict cases, compare A/B row decisions with C's `delay_days` traces and inspect the reasons before attributing a detection. A generic REVIEW alone does not demonstrate that the model identified the issue. Reject incomplete predictions, missing token usage, failed calls or model changes. Use `report.totals` for costs across all packs.
