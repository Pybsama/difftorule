## Summary

Describe the change and why it improves deterministic rule synthesis, key alignment, SQL export, or governance.

## Epistemic Label (for benchmarks or fixtures)

- [ ] Observed dataset (include DOI/license in `ATTRIBUTION.md`)
- [ ] Illustrative policy or scenario
- [ ] Measured engine output (`pnpm test` logs included)

## Verification

- [ ] `pnpm build`
- [ ] `pnpm typecheck`
- [ ] `pnpm test` (`50/50` or updated suite passing)
- [ ] Preserves strict composite-key alignment, zero-`eval` IR execution, and SQL parity checks
