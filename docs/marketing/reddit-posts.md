# Reddit posts

## Post 1. r/dataengineering

**Title.** `DiffToRule: Turning before-and-after spreadsheet edits into deterministic SQL and 3-lane workflows (and why blind holdouts fail)`

**Body.**

If you work around ERP systems, you have seen this pattern. Analysts export a CSV or Excel sheet from SAP or an ERP, normalize text, apply threshold flags, read email threads for split deliveries or credit memos, and upload the edited file back.

I built **DiffToRule**, a TypeScript monorepo that extracts recurring rules out of historical raw and final spreadsheet pairs, catches ambiguous thresholds before deployment, and compiles deterministic rules into multi-stage CTE SQL.

### Why I built strict alignment and SQL parity first

Most table diff tools break on two mundane edge cases:

1. **Silent numeric coercion.** Parsing `00001001` as `1001` or `1000.00` as `1000` destroys ERP keys and formatting diffs. `difftorule-core` uses `papaparse` with `dynamicTyping: false`, URL-encodes multi-column composite keys before joining with `|`, and quarantines duplicate keys (`duplicate_key`) instead of falling back to row position.
2. **The perfect holdout trap.** On `365` daily rows from BPI Challenge 2019 (CC BY 4.0) with an illustrative target policy `po_lines_created >= 10`, our bounded synthesizer scanned `678` predicates over Jan to Feb (`59` rows) and found `3` different `0`-error rules. One spurious rule (`goods_received >= 1`) passed the `31`-row March blind holdout `31/31`, then produced `14` errors across Apr to Dec (`275` rows). Flipping one label (`2018-01-02`) expanded perfect rules from `3` to `9`.

DiffToRule detects multiple equivalence groups, scores counterfactual probes with `Q(x) = (N^2 - sum(|B_v|^2)) / 2`, and asks one edge-case question (`po_lines_created=10, goods_received=0`). Answering it isolates `po_lines_created >= 10` and eliminates all `14` Apr to Dec errors at `0` LLM tokens.

### Restricted SQL export and non-goals

Deterministic Lane 1 policies (`text_normalize`, `mapping` with `copy`, `numeric_op`, `date_diff_days`, `date_offset`, `conditional`, `tiered_conditional`, `dependency_ref`) compile to chained `stage_0`, `stage_1` CTEs in ANSI/Postgres SQL with Snowflake dialect notes. `packages/core/test/sql-parity.test.ts` tests generated SQL inside `node:sqlite` (`DatabaseSync`) for exact row-by-row parity with the TypeScript IR interpreter.

If a policy relies on `evidence_extract`, `abstain`, or `mapping` with `onUnmapped: "abstain"`, `exportRestrictedSql` explicitly marks `supported: false` and refuses to emit partial SQL.

`packages/core` currently passes `43/43` offline tests across `6` test files. Input tables are bounded at `10,000` rows and `50` columns, and live 3-arm LLM comparison runs are still `[PENDING LIVE RUN]` until executed with API keys.

Would appreciate feedback from anyone maintaining dbt or Snowflake pipelines downstream of manual Excel workflows.

---

## Post 2. r/ClaudeAI

**Title.** `Preventing silent LLM drift in spreadsheet automation with Q(x) clarification and deterministic verifiers (DiffToRule)`

**Body.**

When people wire Claude Code or an LLM into a recurring CSV/Excel workflow, the hard failure is rarely JSON formatting. It is silent semantic drift on edge cases. Two rules fit last month's examples equally well, an email note mentions a split shipment whose quantities do not add up to `ordered_qty`, or a one-off exception from February gets generalized into March.

I open-sourced **DiffToRule** to separate what belongs in deterministic code from what actually needs a language model.

### How the 3-lane gate and verifier work

1. **Discovery before execution.** DiffToRule aligns raw and final sheets by strict string key, scans a bounded typed IR (`PredicateIR` and `ExprIR`, zero `eval`), and groups surviving rules by training prediction signature. When multiple equivalence groups fit (`678` predicates scanned, `3` perfect rules on BPI-2019 Jan to Feb), it asks one `Q(x)` counterfactual question so the human settles the boundary before a recipe is frozen.
2. **Scoped LLM extraction (`lane2_ai_grounded`).** Deterministic columns run in Lane 1 at `0` tokens. Unstructured supplier emails or controller notes go to Lane 2, where `verifyExtractionProposal` in `packages/core/src/llm-adapter.ts` checks four things in TypeScript before a permission gate ever sees the proposal:
   - Strict Zod schema validation
   - Verbatim substring match (`Note.text.includes(quotedSpan.trim())`)
   - Multi-note conflict detection (contradictory sources or phrases like `do not auto-escalate` and `schedule tbd`)
   - Quantity conservation (`120 + 80 = 200` passes; `180 + 90 = 270 != 300` fails verification)
3. **Independent permission gate (`ALLOW`, `REVIEW`, `BLOCK`).** AI proposals never self-promote to `ALLOW` without `humanApprovedAutoApply` and passing verification. Duplicate keys force `BLOCK`, and dated exceptions match only exact `(cycleId, key, targetColumn)` tuples so one-off overrides never leak across months.

In `packages/core`, all `43/43` unit and integration tests pass offline using `RecordedEvidenceExtractor` and mocked `fetch` tests for `OpenAICompatibleExtractor`. Live 3-arm benchmarks comparing single-shot LLM prompting against DiffToRule are documented in `docs/benchmark-report.md` as `[PENDING LIVE RUN]`.

Read the repository (`https://github.com/codercor/difftorule`), run `npx difftorule demo bpi2019`, or open the live workbench (`https://codercor.github.io/difftorule/`).
