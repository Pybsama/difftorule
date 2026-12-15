# Contributing to DiffToRule

Contributions are welcome for anonymized operational fixtures, SQL dialect adapters, deterministic transform primitives, and frozen starter recipe packs.

## Repository Layout

- `packages/core`: Key alignment, IR evaluator, candidate synthesis, equivalence-group & `Q(x)` ambiguity resolver, 3-lane permission gate, holdout evaluator, and restricted SQL exporter.
- `packages/fixtures`: Embedded sanitized CSV packs (`bpi2019`, `supplier-rescheduling`, `finance-reconciliation`).
- `packages/cli`: `@difftorule/cli` binary (`difftorule`) supporting CSV and `.xlsx` I/O.
- `recipes`: Frozen `recipe.json` manifests validated against `FrozenRecipeSchema`.
- `skills/difftorule`: Agent skill instructions for Claude Code, Codex, and Cursor.

## Development Workflow

Run typecheck, build, and tests across workspaces:

```bash
pnpm --filter @difftorule/core test
pnpm --filter @difftorule/cli build
pnpm --filter @difftorule/cli typecheck
pnpm --filter @difftorule/cli test
```

Keep TypeScript strict:
- No `any` and no unvalidated `as` casts.
- Validate external inputs (JSON manifests, CSV/XLSX tables, CLI options) at boundaries with Zod or explicit type guards.
- Preserve leading zeros in business keys and string cells.

## Adding Anonymized Fixtures

1. Remove all PII, customer names, email domains, and internal IDs. Use synthetic zero-padded keys (such as `00001001`) when leading-zero preservation is part of the test case.
2. Include at least two training cycles (or one train cycle plus a blind holdout cycle) so ambiguity resolution and out-of-sample evaluation can be tested cleanly.
3. Label the pack explicitly as `Observed + Illustrative Policy` or `Illustrative Operational Pack`.
4. Add unit tests verifying discovery, holdout precision/coverage, and any duplicate-key or evidence-abstention edge cases.

## Adding Transform Primitives (`ExprIR`)

1. Add the new variant to `ExprIR` in `packages/core/src/types.ts` and `ExprIRSchema` in `packages/core/src/schemas.ts`.
2. Implement deterministic evaluation in `packages/core/src/ir.ts` (`evaluateExpr`), ensuring invalid inputs abstain safely rather than guessing.
3. Update dependency collection in `packages/core/src/engine.ts` and `packages/cli` / `packages/core/src/lanes.ts` (TypeScript exhaustiveness checks via `never` will flag every switch site).
4. Add synthesis support in `packages/core/src/synthesize.ts` only where bounded enumeration remains deterministic and fast.
5. Add SQL compilation or an explicit unsupported reason in `packages/core/src/sql-export.ts`, plus parity tests in `packages/core/test/sql-parity.test.ts`.

## Adding SQL Dialect Adapters

`exportRestrictedSql` currently emits ANSI/Postgres SQL with Snowflake dialect notes. When adding a dialect adapter:
1. Keep SQL export strictly restricted to `lane1_deterministic` policies without `abstain` or `evidence_extract`.
2. Explicitly reject or warn on unsupported operations rather than emitting approximate SQL.
3. Add row-for-row parity tests comparing `evaluateExpr` against executed SQL results for every exported primitive.

## Adding Recipe Packs

See [`recipes/README.md`](recipes/README.md) for the step-by-step recipe submission checklist. Every `recipes/*/recipe.json` file must pass `parseFrozenRecipe` in the CLI test suite.
