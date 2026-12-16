# Purchase order example

1. Two spreadsheet rules got every day in March right. By December one had made 14 mistakes. I built DiffToRule to find a case that separates them before you write the SQL.

2. I took daily counts from BPI Challenge 2019 and added an example policy. Flag days with at least 10 new purchase order lines. Three rules matched all 59 days in January and February.

3. One rule checked only whether any goods arrived. It also passed all 31 days in March. Then it missed 14 of the next 275 days.

4. DiffToRule asks what should happen on a day with 10 new lines and no receipts. Answer FLAG and only the intended rule remains. This example uses a deterministic search with no model calls.

5. Try switching rules in the calendar, then inspect the formula and SQL. https://codercor.github.io/difftorule/

6. I also tested a local language model on supplier notes. It missed a quantity mismatch. The report includes the prompts, outputs and a way to replay the decisions. https://github.com/codercor/difftorule/blob/main/docs/benchmark-report.md
