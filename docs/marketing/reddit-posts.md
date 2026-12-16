# Reddit drafts

## r/dataengineering

### How do you choose between two rules that both pass the holdout?

I wrote a TypeScript tool that compares a raw spreadsheet with its edited version. It matches rows by business key, keeps unchanged cells and searches a small set of expressions. Duplicate keys stay out of the comparison.

In the public demo I added a volume flag to daily purchasing counts from BPI Challenge 2019. Two rules matched every day through March. From April to December they disagreed on 14 days. The tool found an example that separates them before either rule goes into SQL.

I am curious how other teams check a generated example against constraints that live outside the spreadsheet. Would a buyer in your system ever create ten order lines on a day with no goods receipts?

[Interactive example](https://codercor.github.io/difftorule/) · [Source](https://github.com/codercor/difftorule)

## r/ClaudeAI

### What would you require before accepting an empty extraction?

I tested a note extractor in an open-source spreadsheet tool I built. The run used a local Qwen3-VL 2B model with text inputs. You can also run the CLI from a coding agent.

One synthetic order called for 300 units. The supplier's split added up to 270. The model returned a real quote, an empty quantity list and no abstention. The verifier checked only nonempty lists, so the original rule stayed active and the order passed.

I included the six extraction calls alongside the direct and structured prompting runs. The policy-guided arm had extra information, so I use the comparison to inspect failures rather than rank models.

[Report and replay instructions](https://github.com/codercor/difftorule/blob/main/docs/benchmark-report.md#three-arm-model-comparison)
