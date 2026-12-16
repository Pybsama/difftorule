# Illustrative Operational Pack: Finance Reconciliation

- **Type:** Illustrative multi-period finance close & credit-memo reconciliation workflow.
- **Ambiguity Note:** `gross_amount >= 5000` vs `gross_amount >= 4901` both separate Jan to Feb training examples cleanly (`4900 -> AUTO_CLEAR`, `5100 -> FINANCE_REVIEW`), and March row `00904302` sits at exactly `5000.00`!
- **Cross-Lane Flow:** Normalizes `cost_center` (`trim` + `upper`), flags `gross_amount >= 5000` for `FINANCE_REVIEW`, extracts credit memo `1200.00` for `00904303` with arithmetic verification (`7200 - 1200 = 6000`), and routes `00904304` tax-hold to human review.
