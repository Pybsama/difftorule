# difftorule

Turn historical before-and-after spreadsheet edits into governed workflows from your terminal.

Live browser workbench: [https://codercor.github.io/difftorule/](https://codercor.github.io/difftorule/)

![DiffToRule Ambiguity Arena showing Q(x) clarification and BPI-2019 holdout results](https://raw.githubusercontent.com/codercor/difftorule/main/docs/assets/workbench-ambiguity-arena.png)

## Quickstart

Run the built-in BPI-2019 holdout trap demo without installing anything:

```bash
npx difftorule demo bpi2019
```

Install globally for repeated use on `.csv` and `.xlsx` files:

```bash
npm install -g difftorule
```

Requires Node.js `>=20.0.0`.

## Commands

- `difftorule demo <pack>` runs `bpi2019`, `supplier-rescheduling`, or `finance-reconciliation` end-to-end (`--corrupt-jan2`, `--json`).
- `difftorule discover --before raw.xlsx --after final.xlsx --keys po_line_id --targets col1 --out recipe.json` aligns paired sheets, synthesizes candidate equivalence groups, detects 1-row flip sensitivity, and emits `recommendedQuestion` (`Q(x)`).
- `difftorule clarify --recipe recipe.json --before raw.xlsx --after final.xlsx --keys po_line_id --target col1 --answer VALUE --out recipe.json` applies an operator answer (or `"unknown"` to escalate to `lane3_human`).
- `difftorule eval --recipe recipe.json --before holdout_raw.csv --after holdout_final.csv --json` measures blind holdout precision, coverage, and critical violations.
- `difftorule apply --recipe recipe.json --input next_raw.xlsx --notes notes.csv --out next_updated.xlsx --report audit_report.json` runs the 3-lane workflow and permission gate (`ALLOW`, `REVIEW`, `BLOCK`).
- `difftorule export-sql --recipe recipe.json --table raw_orders --out model.sql` exports ANSI/Postgres CTE SQL for `lane1_deterministic` policies without `abstain` fallbacks.

## Discovery report for pull requests

```bash
difftorule discover --before raw.csv --after final.csv --keys po_line_id --targets status --markdown > discovery.md
```

Each target gets a table of candidate groups, the unanimity rate, single-row flip sensitivities and the top Q(x) question when available. Review the row keys and labels before sharing. `--out recipe.json` still writes the recipe as JSON. Choose either `--markdown` or `--json` for stdout.

## Links

- GitHub repository: [https://github.com/codercor/difftorule](https://github.com/codercor/difftorule)
- Core library (`difftorule-core`): [https://www.npmjs.com/package/difftorule-core](https://www.npmjs.com/package/difftorule-core)
- Browser workbench: [https://codercor.github.io/difftorule/](https://codercor.github.io/difftorule/)
