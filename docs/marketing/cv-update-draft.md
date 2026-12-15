# CV project entry drafts (Muhammet Mustafa Cor)

These drafts match the `ProjectEntry` schema and formatting conventions in `mustafa-cor-cv/source/build_cv.py` without modifying anything in that directory. Live multi-arm LLM benchmark figures are omitted because live API runs are `[PENDING LIVE RUN]`; add them only after running the live benchmark runner and recording outputs.

## Short 1-page CV entry (Slot #1)

Suggested `ProjectEntry` fields matching `build_short_data()`:

- `name`: `DiffToRule`
- `subtitle`: `Rule synthesis from spreadsheet diffs`
- `dates`: `Dec 2026`
- `url`: `https://github.com/codercor/difftorule`
- `as_bullets`: `False`

Draft prose (`BulletItem` text):

> Built a TypeScript rule-synthesis engine and 3-lane governance pipeline turning historical spreadsheet edits into **typed IR** and **multi-stage CTE SQL**. Resolved a **14-error** production drift on **365** BPI-2019 daily records where a spurious rule passed **31/31** blind holdout rows, cutting errors to **0** via counterfactual **Q(x)** clarification across **50/50** passing core and CLI E2E tests.

Suggested `InlineLink` entries:

- `("Architecture", "https://github.com/codercor/difftorule/blob/main/docs/architecture.md")`
- `("Benchmark", "https://github.com/codercor/difftorule/blob/main/docs/benchmark-report.md")`

## Detailed 2-page CV entry (Slot #1)

Suggested `ProjectEntry` fields matching `build_detailed_data()`:

- `name`: `DiffToRule`
- `subtitle`: `Rule synthesis and 3-lane workflow governance`
- `dates`: `Dec 2026`
- `url`: `https://github.com/codercor/difftorule`
- `as_bullets`: `True`

Draft bullets (`BulletItem` tuple):

1. > Engineered a TypeScript monorepo (`@difftorule/core`) aligning before-and-after ERP spreadsheets by strict **URL-encoded composite keys**, quarantining duplicate keys without positional fallback, and compiling deterministic rules into **ANSI/Postgres CTE SQL** verified row-for-row against `node:sqlite`.
2. > Designed a bounded rule synthesizer and counterfactual **Q(x)** ambiguity resolver; across **365** BPI Challenge 2019 daily counts (`678` predicates scanned), caught a spurious rule that passed **59/59** train and **31/31** March holdout rows before committing **14** Apr to Dec errors, reducing follow-up errors to **0** at **0** LLM tokens.
3. > Implemented an independent **ALLOW, REVIEW, and BLOCK** permission gate over a topological column DAG with deterministic **verbatim-quote**, **conflict**, and **quantity-conservation** checks for unstructured notes, verified by **50/50** core unit and CLI end-to-end tests.

Suggested `InlineLink` entries on bullets 1 to 3:

- Bullet 1: `("Architecture", "https://github.com/codercor/difftorule/blob/main/docs/architecture.md")`
- Bullet 2: `("BPI-2019 benchmark", "https://github.com/codercor/difftorule/blob/main/docs/benchmark-report.md")`
- Bullet 3: `("Core tests", "https://github.com/codercor/difftorule/tree/main/packages/core/test")`

## Optional post-release CV update checklist

Only update the bullets above after running these verification steps:

1. Run `node packages/cli/dist/index.js apply --llm-url ... --llm-model ... --llm-key-env ...` against real API credentials and commit the recorded benchmark output log.
2. Confirm `apps/web` and `packages/cli` builds and tests pass in CI (`pnpm test` and `pnpm build`).
3. Verify the public repository (`https://github.com/codercor/difftorule`) and live browser workbench (`https://codercor.github.io/difftorule/`) are reachable.
