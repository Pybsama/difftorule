# DiffToRule

[![CI](https://github.com/codercor/difftorule/actions/workflows/ci.yml/badge.svg)](https://github.com/codercor/difftorule/actions/workflows/ci.yml)
[![npm difftorule](https://img.shields.io/npm/v/difftorule?label=npm%20difftorule&color=0F766E)](https://www.npmjs.com/package/difftorule)
[![npm difftorule-core](https://img.shields.io/npm/v/difftorule-core?label=difftorule-core&color=132D43)](https://www.npmjs.com/package/difftorule-core)
[![License: MIT](https://img.shields.io/badge/license-MIT-486070)](./LICENSE)
[![Live Workbench](https://img.shields.io/badge/workbench-live-0F766E)](https://codercor.github.io/difftorule/)

DiffToRule turns historical before-and-after spreadsheet edits into governed workflows.

Live browser workbench: [https://codercor.github.io/difftorule/](https://codercor.github.io/difftorule/) (runs `difftorule-core` locally inside a browser Web Worker with zero login or server upload).

Teams export operational tables from ERPs, clean columns by hand in Excel, apply recurring thresholds, read supplier emails or controller notes for exceptions, and upload the finished sheet back into production. Most automation projects fail because historical edits look straightforward while hiding ambiguous thresholds, single-row fragility, duplicate keys, and unstructured exceptions.

DiffToRule aligns raw and final spreadsheets by strict business key, searches a bounded deterministic rule space, finds where top rules disagree on unseen rows, asks one targeted question to separate competing policies, and executes future cycles across three governed lanes with an independent permission gate.

![DiffToRule Ambiguity Arena showing Q(x) clarification and BPI-2019 holdout results](./docs/assets/workbench-ambiguity-arena.png)

## The perfect holdout trap

Passing a training split and a blind holdout split is not proof that a learned rule is safe.

The `bpi2019` fixture pack uses 365 daily operational rows (`date`, `po_lines_created`, `goods_received`, `invoices_received`, `invoices_cleared`) from BPI Challenge 2019 under CC BY 4.0, paired with an illustrative target policy `high_volume_flag` defined as `po_lines_created >= 10`.

Running `difftorule-core` on the Jan to Feb training window (`59` rows) produces three distinct equivalence groups that all achieve `0` training errors out of `678` scanned predicates:

| Metric or stage | Measured result | Notes |
| --- | --- | --- |
| Training window | `59` rows | Jan to Feb 2018 daily counts (`2018-01`, `2018-02`) |
| Predicates scanned | `678` | `700` total programs evaluated, `searchTruncated = false` |
| Perfect training rules | `3` | `po_lines_created >= 10`, `po_lines_created >= 11`, `goods_received >= 1` |
| Unanimity agreement rate | `94.92%` | `56` of `59` rows receive identical predictions across groups |
| Spurious rule on Mar blind holdout | `31/31` correct (`0` errors) | `goods_received >= 1` passes March without a single mistake |
| Spurious rule on Apr to Dec follow-up | `14` critical errors (`275` rows) | Production errors appear only after March |
| Single-row label flip (`2018-01-02`) | `9` wrong rules fit `59/59` | True rule drops to 1-error near-optimal status |
| Counterfactual `Q(x)` clarification | `0` Apr to Dec errors | Question asks `po_lines_created=10, goods_received=0` |

Because `goods_received >= 1` passes both the `59`-row training window and the `31`-row March blind holdout without error, standard validation approves it. On Apr to Dec (`275` rows), that spurious rule causes `14` misclassifications.

DiffToRule prevents silent deployment by computing the partition score `Q(x)` across candidate equivalence groups and emitting a minimal counterfactual question. When the operator answers `"FLAG"` for `po_lines_created=10, goods_received=0`, DiffToRule eliminates both competing groups, locks `IF po_lines_created >= 10 THEN "FLAG" ELSE "NORMAL"`, and achieves `100%` automatic precision, `100%` coverage, `0` critical violations, and `0` LLM tokens across March and Apr to Dec.

## Three-lane operating model

Once rules are clarified and frozen into a `FrozenRecipe`, every cell in a new operational cycle routes through one of three execution lanes and an independent permission gate.

| Lane | Role | Token cost | Typical examples |
| --- | --- | --- | --- |
| `lane1_deterministic` | Pure typed IR execution over tabular predictors | `0` | `TRIM.UPPER`, `DATE_DIFF_DAYS`, `tiered_conditional` |
| `lane2_ai_grounded` | Evidence extraction from notes with deterministic checks | Metered per note | Split deliveries, credit memos reconciled against totals |
| `lane3_human` | Mandatory human governance for blocked or uncertain cells | `0` | Duplicate keys, missing keys, contradictory notes, TBD schedules |

Every cell decision passes through `evaluatePermissionGate`, which assigns an independent verdict of `ALLOW`, `REVIEW`, or `BLOCK`:

- `BLOCK` triggers on duplicate business keys or missing keys quarantined during strict alignment.
- `REVIEW` triggers when an upstream dependency is unresolved, when deterministic rules abstain, when evidence notes contradict each other or fail quantity conservation, or when `humanApprovedAutoApply` is `false`.
- `ALLOW` applies only when a deterministic rule succeeds with sign-off, an exact `(cycleId, key, targetColumn)` dated exception matches, or a grounded extraction passes all deterministic verifiers with human auto-apply approval.

AI proposals in `lane2_ai_grounded` never self-promote to `ALLOW`. The deterministic verifier in `packages/core/src/llm-adapter.ts` rejects any model output whose `quotedSpan` is not a verbatim substring of the source note, whose extracted quantities fail sum conservation against `ordered_qty` or `gross_amount`, or whose notes contain conflicting directives.

## 60-second quickstart

Requires Node.js `>=20.0.0`.

1. Run the CLI demo straight from npm with zero setup:

```bash
npx difftorule demo bpi2019
```

2. Or install the CLI / core engine into your workflow or project:

```bash
npm install -g difftorule
npm install difftorule-core
```

3. For local monorepo development and the Vite browser workbench (`pnpm@10.26.2`):

```bash
pnpm install
pnpm --filter difftorule-core test
pnpm dev
```

For coding agents in Claude Code, Codex, or Cursor, install or load [SKILL.md](./skills/difftorule/SKILL.md) to run DiffToRule workflows from natural language:

```bash
npx skills add codercor/difftorule
```

## Architecture overview

The repository is structured as a TypeScript monorepo with strict boundary separation between pure computation, fixture data, CLI automation, and browser UI:

- [packages/core](./packages/core/src/index.ts) (`difftorule-core` on npm) holds CSV ingestion, strict key alignment, typed IR evaluation, bounded synthesis, `Q(x)` ambiguity scoring, 3-lane DAG execution, deterministic evidence verification, blind holdout evaluation, and restricted SQL export.
- [packages/fixtures](./packages/fixtures/src/index.ts) (`difftorule-fixtures` on npm) embeds the `bpi2019`, `supplier-rescheduling`, and `finance-reconciliation` CSV packs for offline tests and demos.
- [packages/cli](./packages/cli/src/index.ts) (`difftorule` on npm) provides the terminal runner for discovery, clarification, next-cycle execution, and SQL generation.
- [apps/web](./apps/web/src/App.tsx) provides a local-first React workbench that executes `difftorule-core` directly in the browser.

Read [architecture.md](./docs/architecture.md) for full invariants and module contracts. Read [benchmark-report.md](./docs/benchmark-report.md) for measured engine benchmarks and the 3-arm LLM evaluation protocol.

## Explicit non-goals and limitations

DiffToRule is a rule synthesis and governance tool, not a general machine learning framework or a full SQL transpiler. Current boundaries include:

- Input limits cap tables at `10,000` rows, `50` columns, `3` key columns, `3` target columns, `8` predictor columns, `256` atomic predicates per column, and `5,000` evaluated candidate rules per target.
- The rule synthesizer searches identity, text normalization, categorical mappings, basic arithmetic, ISO date differences and offsets, binary conditionals, pairwise `AND`/`OR` combinations over the top `32` atomic predicates, and 3-class `tiered_conditional` rules. Complex free-form formulas, regex parsing, and arbitrary multi-table joins are outside scope.
- Restricted SQL export compiles only `lane1_deterministic` policies without `abstain` fallbacks. It rejects `evidence_extract`, `abstain`, `mapping` with `onUnmapped: "abstain"`, and any downstream policy depending on an unsupported column.
- The BPI-2019 `high_volume_flag` label and the `supplier-rescheduling` and `finance-reconciliation` datasets are illustrative scenarios authored to test engine mechanics. Live LLM benchmark runs require user-supplied API credentials and are tracked separately from deterministic measurements.

## BPI-2019 attribution

The operational counts in `packages/fixtures/bpi2019-daily/bpi2019-daily-counts.csv` come from BPI Challenge 2019 by Boudewijn van Dongen at Eindhoven University of Technology, DOI `10.4121/uuid:d06aff4b-79f0-45e6-8ec8-e19730c248f1`, aggregated daily in `fortunexbt/queueglass` and redistributed under Creative Commons Attribution 4.0 International (CC BY 4.0). See [ATTRIBUTION.md](./packages/fixtures/bpi2019-daily/ATTRIBUTION.md) for epistemic boundaries separating observed counts, illustrative policy labels, and measured engine results.

## Contributing

Read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request. Every core logic change must preserve strict key alignment, zero-`eval` IR execution, deterministic verifier checks, and SQL parity tests in `difftorule-core`.
