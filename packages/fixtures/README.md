# difftorule-fixtures

Embedded CSV fixture packs and attribution metadata for DiffToRule.

## Install

```bash
npm install difftorule-fixtures
```

## Included Packs

- `bpi2019`: 365 daily operational counts (`2018-01-01` to `2018-12-31`) from BPI Challenge 2019 paired with an illustrative `high_volume_flag` target policy (`po_lines_created >= 10`) demonstrating spurious holdout agreement across Jan to Mar and 14 mismatches against the example policy from April through December.
- `supplier-rescheduling`: Illustrative purchase-order rescheduling scenario covering deterministic lead-time thresholds, split-delivery notes, and conflicting supplier communications.
- `finance-reconciliation`: Illustrative invoice reconciliation scenario covering credit memo matching, fee tolerance checks, and exception blocking.

## Adapter sample

`sap-ibp/planning-view.csv` is an illustrative planning view with synthetic IDs, three metadata rows, three monthly periods and decimal commas. It exercises the SAP IBP input adapter separately from the three benchmark packs.

## Attribution

Daily operational counts in `bpi2019` originate from BPI Challenge 2019 by Boudewijn van Dongen at Eindhoven University of Technology, DOI `10.4121/uuid:d06aff4b-79f0-45e6-8ec8-e19730c248f1`, aggregated daily in `fortunexbt/queueglass` and redistributed under CC BY 4.0.

## Links

- GitHub repository: [https://github.com/codercor/difftorule](https://github.com/codercor/difftorule)
- CLI (`difftorule`): [https://www.npmjs.com/package/difftorule](https://www.npmjs.com/package/difftorule)
