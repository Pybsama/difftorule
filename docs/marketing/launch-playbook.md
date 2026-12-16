# DiffToRule release notes and demo guide

## Repository listing

**Description**

Find rules behind CSV and Excel edits, compare competing explanations and export supported logic to SQL.

**Homepage** [Browser workbench](https://codercor.github.io/difftorule/)

**Topics** `typescript`, `data-engineering`, `spreadsheet`, `csv`, `excel`, `rule-synthesis`, `sql`, `cli`

## Demonstration

Start with the calendar. Select the goods receipt rule, then the ten-line rule. Both explain the first three months. The difference appears in April. Open **Compare rules**, answer **FLAG** and inspect **Export** for the SQL.

The event counts are observed. The volume flag is illustrative. Describe the 14 mismatches as a result on this example. Keep the [model experiment](../benchmark-report.md#three-arm-model-comparison) separate. It documents missed exceptions and the policy information supplied to the rule-based arm.

## Release checks

1. Run the checks in the [README](../../README.md#development) and replay the benchmark log.
2. Build the Pages bundle with `pnpm --filter difftorule-web exec vite build --base=/difftorule/`. Test the worker, file import and downloads under that base path.
3. Use a current screenshot for the [README](../assets/workbench.png) and [social preview](../../apps/web/public/og-card.png). Keep test counts and version claims out of artwork.
4. Check which features are available on npm and on the deployed site before announcing them. A push to main triggers the Pages workflow.

## Contributor issue briefs

The original issue descriptions follow for reference. Check the [issue tracker](https://github.com/codercor/difftorule/issues) for current status and assignments.

### Issue 1. `adapter-sap-ibp-csv`

- **Title.** `feat(adapters): add SAP IBP planning view CSV normalizer`
- **Body.**
  Add an input adapter that converts SAP IBP Excel or CSV planning-view exports (multi-row metadata headers and period columns) into flat `TableData` rows accepted by `parseCsvTable`. Include unit tests verifying leading-zero material IDs and period key encoding via `encodeCompositeKey`, plus one sample anonymised fixture under `packages/fixtures/`.

### Issue 2. `adapter-netsuite-export`

- **Title.** `feat(adapters): add NetSuite saved-search CSV normalizer`
- **Body.**
  Add an ingestion helper for NetSuite saved-search CSV exports that strips summary footer rows, normalizes currency strings (`1,200.00` to `1200.00`) without losing decimal precision, and rejects mismatched column counts loudly. Include adversarial unit tests matching `packages/core/test/align.test.ts`.

### Issue 3. `pack-freight-claims`

- **Title.** `feat(fixtures): add illustrative freight-claims 3-lane fixture pack`
- **Body.**
  Author a new `freight-claims` fixture pack under `packages/fixtures/freight-claims/` with Jan and Feb training CSVs, a March raw CSV, and carrier email notes covering split damage quantities and contradictory adjuster holds. Add an `ATTRIBUTION.md` documenting epistemic boundaries and wire an end-to-end test in `packages/core/test/evaluate.test.ts`.

### Issue 4. `sql-dialect-snowflake-tests`

- **Title.** `test(sql): add Snowflake dialect SQL parity test cases`
- **Body.**
  Add a Snowflake dialect mode or post-processor in `packages/core/src/sql-export.ts` for `DATEDIFF('day', ...)` and `DATEADD('day', ...)` instead of comments alone, and verify generated SQL syntax across all `ExprIR` variants in `packages/core/test/sql-parity.test.ts`.

### Issue 5. `cli-diff-summary-markdown`

- **Title.** `feat(cli): add --markdown flag to export discovery and Q(x) reports`
- **Body.**
  Add a `--markdown` output flag to `difftorule discover` in `packages/cli` that formats candidate equivalence groups, `unanimityAgreementRate`, flip sensitivities, and the top `Q(x)` question into a pull-request-ready Markdown table. Add CLI snapshot tests so `pnpm -r test` executes cleanly across all workspace packages.

### Issue 6. `web-csv-delimiter-autodetect`

- **Title.** `feat(web): support semicolon-delimited European CSV uploads`
- **Body.**
  Many European ERP exports use `;` delimiters with UTF-8 BOMs. Verify how `parseCsvTable` in `packages/core/src/ingest.ts` and the upload dropzone in `apps/web` handle semicolon-delimited files without breaking strict rectangular row checks, and add unit tests in `packages/core/test/align.test.ts`.
