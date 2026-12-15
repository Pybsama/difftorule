# DiffToRule Recipe Packs

Starter frozen recipes validated against `FrozenRecipeSchema` (`kind: "frozen_recipe_v1"`). Each directory contains a portable `recipe.json` manifest that can be inspected, evaluated on blind holdouts, applied to new `.csv` or `.xlsx` cycles, or exported to restricted SQL.

## Included Starter Recipes

| Directory | Recipe ID | Key Columns | Targets |
| --- | --- | --- | --- |
| `bpi2019-daily` | `bpi2019_daily` | `date` | `high_volume_flag` |
| `supplier-rescheduling` | `supplier_rescheduling_v1` | `po_line_id` | `supplier_code`, `delay_days`, `escalation_level` |
| `finance-reconciliation` | `finance_reconciliation_v1` | `invoice_id` | `cost_center`, `audit_status` |

## Submit a Sanitized Recipe Pack in Under 15 Minutes

1. **Sanitize all inputs.** Strip company names, emails, customer IDs, tax IDs, and free-text PII. Replace sensitive business keys with zero-padded synthetic IDs (`00001001`) if leading-zero preservation matters.
2. **Discover candidates on Cycle 1.**
   ```bash
   difftorule discover \
     --before raw_cycle1.csv \
     --after final_cycle1.csv \
     --keys id_col \
     --targets target_col \
     --out recipes/my-pack/recipe.json
   ```
3. **Resolve ambiguity explicitly.** If `discover` reports multiple equivalence groups or a distinguishing question `Q(x)`, run `difftorule clarify` with the domain owner's answer (or `unknown` to route to Lane 3 human review):
   ```bash
   difftorule clarify \
     --recipe recipes/my-pack/recipe.json \
     --before raw_cycle1.csv \
     --after final_cycle1.csv \
     --keys id_col \
     --target target_col \
     --answer EXPECTED_VALUE \
     --out recipes/my-pack/recipe.json
   ```
4. **Verify on a blind holdout cycle.**
   ```bash
   difftorule eval \
     --recipe recipes/my-pack/recipe.json \
     --before raw_holdout.csv \
     --after final_holdout.csv
   ```
5. **Check restricted SQL export (for Lane 1 rules).**
   ```bash
   difftorule export-sql --recipe recipes/my-pack/recipe.json --table raw_input
   ```
6. **Validate and open a PR.** Ensure `parseFrozenRecipe` passes (`pnpm --filter @difftorule/cli test` validates every `recipes/*/recipe.json` automatically) and document the source domain and epistemic label (`observed` or `illustrative`) in your PR description.
