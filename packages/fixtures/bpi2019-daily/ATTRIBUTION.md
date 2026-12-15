# Data Attribution: BPI Challenge 2019 Daily Operational Counts

- **File:** `bpi2019-daily-counts.csv` (365 daily records across 2018-01-01 to 2018-12-31)
- **Upstream Source:** BPI Challenge 2019 (van Dongen, B.F., Eindhoven University of Technology, DOI `10.4121/uuid:d06aff4b-79f0-45e6-8ec8-e19730c248f1`), daily operational aggregation redistributed in `fortunexbt/queueglass` (`data/bpi2019-capex-socs-daily.2026-10-23.csv`).
- **License:** Creative Commons Attribution 4.0 International (CC BY 4.0).
- **Epistemic Boundary:**
  - **Observed:** `date`, `po_lines_created`, `goods_received`, `invoices_received`, `invoices_cleared` daily counts.
  - **Illustrative:** The target label policy (`high_volume_flag` = `po_lines_created >= 10`) used in the Perfect Holdout Trap demonstration is an illustrative policy authored for this experiment, not a historical BPI human annotation.
  - **Measured:** All candidate counts (`678`), surviving rules, blind holdout errors (`14`), and flip-sensitivity outputs are measured directly by running the `@difftorule/core` engine on this dataset.
