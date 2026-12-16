# DiffToRule

[Source](https://github.com/codercor/difftorule) · [Demo](https://codercor.github.io/difftorule/) · [Evaluation](../benchmark-report.md)

## Short project entry

Built an open-source TypeScript engine that infers business rules from spreadsheet edits, identifies competing explanations and exports supported rules to SQL. Published the core library, CLI and sample datasets on npm.

## Technical project entry

- Implemented key-based alignment, bounded rule synthesis and a dependency graph for applying rules across columns. Added a browser workbench for reviewing ambiguous cases and individual cell decisions.
- Evaluated three candidate rules on 365 days of BPI Challenge 2019 counts with an illustrative purchasing policy. Two passed the March holdout. One clarification distinguished the rule with zero later errors from one with 14.
- Built a replayable three-arm model benchmark and identified a verification gap when a local model returned an empty list of quantities for a split delivery.
