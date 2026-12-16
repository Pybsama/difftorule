# Show HN: DiffToRule finds competing rules behind spreadsheet edits

https://codercor.github.io/difftorule/

I built DiffToRule to answer a question that comes up when turning a spreadsheet into a scheduled job. If two rules reproduce every edit, how do you decide which one to put in SQL?

The demo starts with 365 days of event counts from BPI Challenge 2019. I added a flag for days with at least ten new purchase order lines. A rule that checks for any goods receipt also fits January and February. It even gets every day in March right.

Switch between those rules in the calendar. The orange marks show the 14 days when the receipt rule gets the flag wrong. In the workbench you can answer a question about ten order lines and no receipts, then inspect the SQL.

The search runs in a browser worker. It covers a small expression language, so a missing rule can also mean the search cannot express it. I would be interested in examples where the distinguishing row is technically possible but makes no sense in the business process.

[Source and CLI](https://github.com/codercor/difftorule) · [Measurements and limitations](https://github.com/codercor/difftorule/blob/main/docs/benchmark-report.md)
