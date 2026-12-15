# DiffToRule launch playbook

This playbook covers repository creation, static workbench deployment, the Day 0 to Day 14 release schedule, and six contributor issues scoped for external pull requests.

## Repository setup

Create the public GitHub repository from the project root after verifying all package builds and tests:

```bash
gh repo create codercor/difftorule \
  --public \
  --source . \
  --remote origin \
  --description "Turn historical spreadsheet edits into governed workflows across deterministic code, grounded AI, and human review." \
  --push
```

### GitHub repository metadata

Set the repository description, homepage URL, and topics after the workbench deploys:

```bash
gh repo edit codercor/difftorule \
  --description "Turn historical spreadsheet edits into governed workflows across deterministic code, grounded AI, and human review." \
  --homepage "https://codercor.github.io/difftorule/" \
  --add-topic "rule-synthesis" \
  --add-topic "spreadsheets" \
  --add-topic "data-engineering" \
  --add-topic "deterministic-ai" \
  --add-topic "sql-generation" \
  --add-topic "supply-chain" \
  --add-topic "typescript" \
  --add-topic "human-in-the-loop"
```

### Social preview card text

Use the following text if generating a 1280x640 Open Graph card:

- Headline: `DiffToRule`
- Subtitle: `Before-and-after spreadsheet edits into governed workflows.`
- Metric strip: `678 predicates scanned. 3 perfect rules. 1 counterfactual question. 0 production errors.`

## Static deployment for apps/web/dist

`apps/web` compiles into static assets with zero backend dependency because `difftorule-core` runs in browser memory. It is also published on npm (`npx difftorule demo bpi2019`). Build the workspace first:

```bash
pnpm install
pnpm build
```

Deploy `apps/web/dist` to Cloudflare Pages:

```bash
npx wrangler pages deploy apps/web/dist --project-name difftorule
```

Or deploy `apps/web/dist` to Vercel:

```bash
npx vercel --cwd apps/web dist --prod --yes
```

## Day 0 to Day 14 launch schedule

| Day | Channel or action | Asset or command | Goal |
| --- | --- | --- | --- |
| Day 0 | Tag `v0.1.0`, deploy `apps/web/dist`, open 6 good first issues | `wrangler pages deploy`, `gh issue create` | Verify live URL and contributor entry points |
| Day 1 | Publish Show HN | `docs/marketing/show-hn.md` | Collect technical feedback on `Q(x)` and IR bounds |
| Day 2 | Publish X 6-post technical thread | `docs/marketing/x-thread.md` | Share BPI-2019 holdout trap evidence with screenshots |
| Day 3 | Publish LinkedIn Post 1 (Holdout Trap) | `docs/marketing/linkedin-posts.md` | Reach data and AI engineering leaders |
| Day 5 | Publish `r/dataengineering` engineering post | `docs/marketing/reddit-posts.md` | Discuss SQL parity and duplicate key quarantine |
| Day 7 | Publish LinkedIn Post 2 (Shadow Excel 3-Lane) | `docs/marketing/linkedin-posts.md` | Reach AI transformation consulting and FDE teams |
| Day 9 | Publish `r/ClaudeAI` workflow post | `docs/marketing/reddit-posts.md` | Share `SKILL.md` workflow and verifier pattern |
| Day 11 | Publish LinkedIn Post 3 (Turkish summary) | `docs/marketing/linkedin-posts.md` | Share project with Turkish engineering network |
| Day 14 | Triage issues, run live 3-arm benchmark, update `docs/benchmark-report.md` | `difftorule apply --llm-url` | Replace `[PENDING LIVE RUN]` with recorded logs |

## Six good first issue templates

Create these six issues right after pushing `main` so external contributors have bounded, testable tasks.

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
