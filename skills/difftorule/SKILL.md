---
name: difftorule
description: Discover recurring operational rules from before/after CSV or XLSX spreadsheets, resolve equivalence-group ambiguity with distinguishing questions Q(x), evaluate blind holdouts, apply 3-lane updates safely, and export restricted SQL via the difftorule CLI.
---

# DiffToRule Agent Skill

Use `difftorule` whenever a user has paired before/after spreadsheets (`.csv` or `.xlsx`) and wants to turn recurring manual edits into a verified, auditable rule recipe or SQL model.

Run via `npx difftorule ...` or install globally with `npm install -g difftorule`.

## Core Rules

1. Never guess a single rule silently when multiple equivalence groups fit the training diff. Inspect `equivalenceGroups` and `flipSensitivities` first.
2. Always surface the distinguishing question `Q(x)` (`recommendedQuestion`) to the user and wait for their domain answer before approving auto-apply.
3. Pass `"unknown"` to `difftorule clarify --answer unknown` whenever the user is unsure. That routes the column to `lane3_human` (`ABSTAIN`) instead of forcing a brittle rule.
4. Keep `humanApprovedAutoApply` set to `false` until the user confirms the rule or resolves `Q(x)`.
5. Never fabricate live LLM credentials or hardcode API keys. Only pass `--llm-url`, `--llm-model`, and `--llm-key-env <ENV_VAR>` when the user configures an endpoint and env var. Without a live extractor, `difftorule apply` safely routes note-backed rows to `REVIEW`.

## Workflow

### 1. Discover Candidates and Ambiguity

Run `discover` on paired raw (`--before`) and final (`--after`) files:

```bash
difftorule discover \
  --before raw.xlsx \
  --after final.xlsx \
  --keys po_line_id \
  --targets supplier_code,delay_days,escalation_level \
  --out recipe.json \
  --json
```

Add `--sheet "<SheetName>"` for non-first Excel sheets and `--predictors col1,col2` to constrain predictor columns (max 8).

Inspect the JSON output:
- `equivalenceGroups`: If more than 1 group has 0 errors, the training data underdetermines the rule.
- `flipSensitivities`: Rows where a 1-cell flip changes the perfect rule count or ejects the true rule. Flag fragile boundary rows to the user.
- `recommendedQuestion`: The minimum counterfactual or real-row probe `Q(x)` that separates competing rules.

### 2. Ask the User Q(x) and Clarify

Present `recommendedQuestion.promptText` and `optionBuckets` verbatim to the user. Once they reply, apply the answer deterministically:

```bash
difftorule clarify \
  --recipe recipe.json \
  --before raw.xlsx \
  --after final.xlsx \
  --keys po_line_id \
  --target escalation_level \
  --answer ESCALATE \
  --out recipe.json
```

If the user is uncertain, run with `--answer unknown` to escalate that column to `lane3_human`.

### 3. Evaluate on a Blind Holdout Cycle

Before applying a recipe to production data, verify precision, coverage, and critical violations on an unseen cycle:

```bash
difftorule eval \
  --recipe recipe.json \
  --before holdout_raw.csv \
  --after holdout_final.csv \
  --json
```

Confirm `criticalViolations === 0` and inspect `falseChangeRate` before proceeding.

### 4. Apply Next Cycle with Permission Gating

Run the frozen recipe on new input data:

```bash
difftorule apply \
  --recipe recipe.json \
  --input next_raw.xlsx \
  --notes notes.csv \
  --out next_updated.xlsx \
  --report audit_report.json
```

For Lane 2 unstructured notes extraction, add `--llm-url <url> --llm-model <model> --llm-key-env OPENAI_API_KEY`. For fixture demonstrations only, pass `--recorded-demo` (outputs are labeled `[recorded]`).

Check `audit_report.json` after execution:
- `ALLOW`: Applied deterministically (Lane 1) or from verbatim-verified grounded evidence (Lane 2).
- `REVIEW`: Routed to human review (unverified note, quantity conservation mismatch, conflicting evidence, or unapproved policy).
- `BLOCK`: Quarantined duplicate or missing business key. Do not overwrite blocked rows.

### 5. Export Restricted SQL

For approved `lane1_deterministic` policies, export ANSI/Postgres-compatible SQL (with Snowflake dialect notes):

```bash
difftorule export-sql \
  --recipe recipe.json \
  --table raw_orders \
  --out model.sql
```

Review any warnings for columns omitted because they rely on `lane2_ai_grounded`, `lane3_human`, `abstain`, or `onUnmapped: "abstain"`.

## Built-In Demos

Run any starter pack end-to-end without external files:

```bash
difftorule demo bpi2019 --corrupt-jan2
difftorule demo supplier-rescheduling
difftorule demo finance-reconciliation
```
