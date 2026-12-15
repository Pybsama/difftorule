# difftorule-core

Pure TypeScript rule synthesis, `Q(x)` ambiguity resolution, 3-lane workflow execution, deterministic verifier, and restricted SQL export engine for DiffToRule.

## Install

```bash
npm install difftorule-core
```

Requires Node.js `>=20.0.0` or any modern browser worker environment.

## Capabilities

- **Strict key alignment (`alignTables`):** Aligns before/after CSV tables using URL-encoded composite keys without positional fallback and quarantines `duplicate_key` and `missing_key` rows.
- **Typed zero-`eval` IR (`evaluateExprIR`):** Evaluates identity, text normalization, categorical mappings, arithmetic, ISO date differences/offsets, binary conditionals, pairwise `AND`/`OR` rules, and 3-class `tiered_conditional` programs.
- **Ambiguity resolution (`scoreDistinguishingQuestions`):** Clusters surviving rules into equivalence groups and computes the minimal distinguishing probe `Q(x)`.
- **Three-lane DAG execution (`executeNextCycle`):** Routes cells through `lane1_deterministic`, `lane2_ai_grounded`, and `lane3_human` with an independent `evaluatePermissionGate` (`ALLOW`, `REVIEW`, `BLOCK`).
- **Deterministic note verifier:** Rejects LLM extractions whose `quotedSpan` is not a verbatim substring of the source note, fails quantity conservation, or hits contradictory directives.
- **Restricted SQL export (`exportRestrictedSql`):** Compiles deterministic `lane1_deterministic` policies into ANSI/Postgres CTE SQL and rejects unsafe fallbacks.

## Zero Node Built-In Guarantee

`difftorule-core` imports no `node:*` APIs and runs identically inside CLI Node processes, Vite apps, and browser Web Workers.

## Links

- CLI (`difftorule`): [https://www.npmjs.com/package/difftorule](https://www.npmjs.com/package/difftorule)
- Architecture spec: [https://github.com/codercor/difftorule/blob/main/docs/architecture.md](https://github.com/codercor/difftorule/blob/main/docs/architecture.md)
- Live browser workbench: [https://codercor.github.io/difftorule/](https://codercor.github.io/difftorule/)
