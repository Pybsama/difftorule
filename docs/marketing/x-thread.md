# X thread (6 posts)

## Post 1 (Hook + BPI-2019 holdout trap evidence)

A business rule can pass `59/59` training rows and `31/31` blind holdout rows, and still break `14` times in production.

I open-sourced **DiffToRule** to stop spreadsheet automation workflows from shipping ambiguous rules. Here is the exact failure mode we measured on 365 days of BPI-2019 data.

[Screenshot cue. Browser Workbench showing the BPI-2019 Holdout Trap summary table]

## Post 2 (The 3 indistinguishable rules + 1-row flip)

On Jan to Feb BPI-2019 daily counts (`59` rows) with illustrative label `po_lines_created >= 10`, `difftorule-core` scanned `678` predicates.

`3` rules fit `59/59` with zero errors (`po_lines_created >= 10`, `>= 11`, and `goods_received >= 1`).

Worse, flipping one label (`2018-01-02`) made `9` wrong rules fit `59/59` and ejected the real rule into 1-error near-optimal status.

[Screenshot cue. Single-row flip sensitivity panel on row 2018-01-02]

## Post 3 (Why blind holdouts miss it + Q(x) fix)

`goods_received >= 1` passed the `31`-row March blind holdout `31/31` (`0` errors), then made `14` mistakes across Apr to Dec (`275` rows).

DiffToRule avoids this by computing partition score `Q(x)` across equivalence groups and asking one counterfactual question (`po_lines_created=10, goods_received=0`).

Answering `"FLAG"` drops Apr to Dec errors to `0`, using `0` LLM tokens.

[Screenshot cue. Q(x) clarification card isolating po_lines_created >= 10]

## Post 4 (Strict alignment and duplicate quarantine)

Silent data corruption starts before rule learning.

DiffToRule parses CSVs with `dynamicTyping: false` so leading zeros (`00001001`) and formatted amounts (`1000.00`) stay intact. Composite keys URL-encode parts before joining with `|`, and duplicate keys are quarantined as `duplicate_key` rather than matched by row position.

[Screenshot cue. Alignment audit table showing 00001099 quarantined as BLOCK]

## Post 5 (3-lane execution + deterministic AI verifier)

After clarification, every next-cycle cell runs through 3 governed lanes and an independent `ALLOW`, `REVIEW`, or `BLOCK` gate.

- Lane 1 runs pure typed IR at `0` tokens and exports to multi-stage CTE SQL.
- Lane 2 extracts from emails only with a verbatim quote check and exact quantity sum conservation.
- Lane 3 holds conflicts, missing totals, and duplicate keys for humans.

[Screenshot cue. Supplier rescheduling March execution matrix across Lanes 1, 2, and 3]

## Post 6 (Test status + repo CTA)

`difftorule-core` passes `43/43` offline unit and integration tests across `6` suites, including ANSI vs `node:sqlite` SQL parity and mocked/recorded LLM verification checks.

Run the CLI instantly (`npx difftorule demo bpi2019`), open the live workbench at `https://codercor.github.io/difftorule/`, or run locally (`pnpm dev`). Live 3-arm LLM benchmark runs are documented with `[PENDING LIVE RUN]` markers in `docs/benchmark-report.md`.

Read the code and benchmark report at https://github.com/codercor/difftorule.
