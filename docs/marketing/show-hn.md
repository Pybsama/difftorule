# Show HN submission draft

## Title options

Option 1 (recommended):

`Show HN: DiffToRule, turning spreadsheet edits into governed workflows`

Option 2:

`Show HN: DiffToRule. Reverse-engineer spreadsheet edits and resolve policy ambiguity`

## Submission URL

Point the submission URL to the GitHub repository (`https://github.com/codercor/difftorule`) or the live static workbench at `https://codercor.github.io/difftorule/`.

## Maker comment

Hi HN, I built DiffToRule after watching enterprise supply chain and finance teams spend hours every week repeating the same manual cycle. They export a table from SAP or an ERP, clean and classify rows by hand in Excel, read email notes for exceptions, and upload the result back.

When teams try to automate those manual edits with an LLM or a rule script, they usually hit a trap I wanted to test directly.

I took 365 daily operational rows (`2018-01-01` to `2018-12-31`) from the public BPI Challenge 2019 dataset and added an illustrative flagging rule (`po_lines_created >= 10`). On the Jan to Feb training window (`59` rows), our synthesizer scanned `678` predicates and found `3` distinct rules that all achieved `59/59` (`0` errors):

- `po_lines_created >= 10` (the real policy)
- `po_lines_created >= 11`
- `goods_received >= 1`

Next, I evaluated the spurious `goods_received >= 1` rule on March (`31` rows) as a blind holdout. It scored `31/31` with zero errors. Any standard train-and-holdout pipeline would ship it. Across the rest of the year (Apr to Dec, `275` rows), that rule committed `14` errors. Even worse, flipping a single training label on `2018-01-02` caused `9` wrong rules to fit `59/59` and ejected the real rule out of the zero-error set.

DiffToRule handles this in three steps:

1. **Strict alignment and quarantine.** Before learning anything, it aligns raw and final spreadsheets by exact string business keys (preserving leading zeros like `00001001` via `papaparse` with `dynamicTyping: false`). Duplicate keys and missing keys are quarantined rather than guessed by row position.
2. **Bounded IR synthesis plus counterfactual `Q(x)` questions.** Instead of picking one winning rule when multiple equivalence groups fit the training diffs, it generates minimal counterfactual questions scored by `Q(x) = (N^2 - sum(|B_v|^2)) / 2`. On BPI-2019, it asks what `high_volume_flag` should be when `po_lines_created=10` and `goods_received=0`. Answering `"FLAG"` eliminates the wrong groups and yields `0` errors across Apr to Dec.
3. **Three governed lanes and restricted SQL export.** Approved deterministic rules run in Lane 1 at `0` LLM tokens and export to multi-stage CTE SQL (verified row-for-row against `node:sqlite`). Unstructured supplier emails or controller notes route to Lane 2, where an OpenAI-compatible extractor must supply an exact verbatim substring quote and pass deterministic arithmetic checks (such as split shipment quantities summing to `ordered_qty`). Contradictions, missing totals, and duplicate keys route to Lane 3 human review via an independent `ALLOW`, `REVIEW`, or `BLOCK` permission gate.

DiffToRule is not a general ML library. It caps tables at `10,000` rows and `50` columns, and SQL export explicitly refuses any rule that relies on `abstain` or unstructured evidence. Also note that while BPI-2019 daily counts are observed data under CC BY 4.0, the `high_volume_flag` policy and the two operational fixture packs (`supplier-rescheduling` and `finance-reconciliation`) are illustrative scenarios, and live 3-arm LLM benchmark runs are still marked `[PENDING LIVE RUN]` until executed with API keys.

All 43 unit and integration tests in `difftorule-core` run locally offline, the CLI runs via `npx difftorule demo bpi2019`, and the React workbench runs in the browser at `https://codercor.github.io/difftorule/` with no backend. I would love feedback on the `Q(x)` tie-breaking criteria and the SQL export boundary.
