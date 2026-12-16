# DiffToRule

**Find the business rules behind spreadsheet edits.** Give DiffToRule an original CSV or Excel file and its edited version. It matches rows by key, finds rules that explain the edits and asks about a case where competing rules disagree.

[Open the workbench](https://codercor.github.io/difftorule/) · [CLI on npm](https://www.npmjs.com/package/difftorule) · [Benchmark report](docs/benchmark-report.md) · [Architecture](docs/architecture.md)

![DiffToRule comparing three purchase order rules, with the 14 mismatched days marked in orange](docs/assets/workbench.png)

## Which rule did the analyst use?

Suppose an analyst flags busy purchasing days. Three rules reproduce every flag in the first 59 days of 2018. Even after testing on March, two rules are still tied.

| Flag the day when… | Jan and Feb errors (59 days) | March errors (31 days) | Apr to Dec errors (275 days) |
| --- | ---: | ---: | ---: |
| At least one goods receipt was recorded | 0 | 0 | 14 |
| At least 10 purchase order lines were created | 0 | 0 | 0 |
| At least 11 purchase order lines were created | 0 | 1 | 2 |

DiffToRule asks **“If we created 10 order lines and received no goods, should we flag the day?”** Only the second rule predicts `FLAG`. Choose that answer in the workbench to see the selected formula and the results on later days.

The 365 daily counts come from [BPI Challenge 2019](packages/fixtures/bpi2019-daily/ATTRIBUTION.md). We added the flag to test a known policy. The engine evaluated 700 programs over 678 predicates without calling a language model. The table measures agreement with that illustrative policy.

## Try it

Run the example with Node.js 20 or later.

```sh
npx difftorule demo bpi2019
```

To inspect your own files, choose **Import files** in the browser. Select the key that identifies a row, the columns that changed and the inputs that might explain those changes. Check the proposed rules and individual decisions before exporting.

From a checkout, you can also start with the example CSVs and save a recipe.

```sh
data=packages/fixtures/bpi2019-daily
npx difftorule discover \
  --before "$data/jan-feb-raw.csv" --after "$data/jan-feb-final.csv" \
  --keys date --targets high_volume_flag --out recipe.json
```

The [CLI reference](packages/cli/README.md) covers clarification, evaluation on a separate file, applying a recipe and exporting SQL.

## How it works

1. **Align rows.** String keys preserve identifiers such as `00001024`. Duplicate and missing keys are quarantined. Unchanged cells are kept as evidence.
2. **Compare rules.** The TypeScript engine searches a bounded set of expressions, including text cleanup, mappings, arithmetic, date differences and thresholds. When possible, it finds a real or hypothetical row that separates plausible rules.
3. **Review decisions.** A recipe specifies column dependencies and approvals. Each cell gets an `ALLOW`, `REVIEW` or `BLOCK` decision. You can inspect the trace before saving CSV, XLSX or JSON. SQL export lists unsupported expressions and their dependents.

Rule discovery runs locally in a browser worker or in Node.js. Live note extraction is optional. Enabling it sends matching row data and notes to the configured model endpoint.

## Limits and model results

A perfect fit can still encode the wrong policy. Use separate evaluation data and check boundary cases. The search accepts up to 10,000 rows, 50 columns, 3 key columns, 3 targets and 8 predictors per table. It does not recover arbitrary Excel formulas or joins.

In a [separate three-arm experiment](docs/benchmark-report.md#three-arm-model-comparison), a local Qwen3-VL 2B model returned quotes with empty quantity lists. The pipeline allowed an order whose split quantities totaled 270 against 300 ordered. It also missed a tax hold. **Review notes manually before relying on automated decisions.** The [run log](docs/benchmarks/qwen3-vl-2b-local-2026-12-16.json) includes all 12 requests and responses. The rule-based arm received policy guidance that the prompting arms did not.

## Development

Use Node.js 22 and pnpm 10.26.2 to match CI. The checkout includes [semicolon CSV parsing and an SAP IBP planning view adapter](packages/core/README.md#european-csv-and-sap-ibp-planning-views). These additions are newer than the published 0.1.0 packages.

```sh
pnpm install --frozen-lockfile
pnpm build && pnpm typecheck && pnpm test
node --test scripts/benchmark.test.mjs
pnpm dev
```

| Source | Responsibility |
| --- | --- |
| [Core](packages/core) | Parsing, rule search, evaluation, evidence checks and SQL generation |
| [CLI](packages/cli) | File workflows and reproducible demos |
| [Workbench](apps/web) | React interface and browser worker |
| [Fixtures](packages/fixtures) | Purchase orders, supplier rescheduling and invoice reconciliation |

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Agent instructions](skills/difftorule/SKILL.md) · [MIT license](LICENSE)

BPI Challenge 2019 by Boudewijn van Dongen, Eindhoven University of Technology, [DOI](https://doi.org/10.4121/uuid:d06aff4b-79f0-45e6-8ec8-e19730c248f1). Daily aggregates from `fortunexbt/queueglass` are distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
