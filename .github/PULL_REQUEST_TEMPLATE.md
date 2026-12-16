## Summary

Describe the change and why it improves deterministic rule synthesis, key alignment, SQL export, or governance.

## Evidence for benchmarks or fixtures

- [ ] Observed dataset (include DOI/license in `ATTRIBUTION.md`)
- [ ] Illustrative policy or scenario
- [ ] Measured engine output (`pnpm test` logs included)

## Verification

- [ ] `pnpm build`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] Preserves strict composite-key alignment, zero-`eval` IR execution, and SQL parity checks
