# Changelog

All notable changes to DiffToRule are documented in this file.

## [0.1.0] - 2026-12-15

### Added

- `difftorule-core` (`packages/core`): strict composite-key CSV alignment with duplicate and missing key quarantine, typed zero-`eval` `ExprIR` and `PredicateIR` rule synthesis, equivalence-group clustering with counterfactual `Q(x)` ambiguity scoring, 3-lane topological execution with an independent `ALLOW`/`REVIEW`/`BLOCK` gate, deterministic evidence note verifiers, blind holdout evaluator, and restricted ANSI/Postgres CTE SQL compiler verified against `node:sqlite`.
- `difftorule` (`packages/cli`): Commander CLI with `demo`, `discover`, `clarify`, `eval`, `apply`, and `export-sql` supporting CSV and multi-sheet `.xlsx` files.
- `difftorule-fixtures` (`packages/fixtures`): embedded `bpi2019` (CC BY 4.0 daily counts + illustrative target policy), `supplier-rescheduling`, and `finance-reconciliation` starter packs.
- `apps/web`: zero-backend Vite and React browser workbench executing `difftorule-core` inside an off-main-thread Web Worker, deployed to GitHub Pages.
- `skills/difftorule/SKILL.md`: portable agent workflow skill for Claude Code, Codex, and Cursor.
