# Security Policy

## Reporting a Vulnerability

If you discover a security issue in `difftorule`, `difftorule-core`, or the browser workbench, please do not open a public GitHub issue with exploit details.

Send a private report to **mustafa.cor@outlook.com** with:

- Affected package version (`difftorule` / `difftorule-core` / browser workbench commit)
- Minimal reproduction input or CSV/JSON snippet
- Impact assessment (for example, parser crash, SQL escaping edge case, or verifier bypass)

## Scope Notes

- `difftorule-core` runs strictly without `eval`, `new Function`, or arbitrary filesystem access.
- `exportRestrictedSql` escapes string literals and double-quotes column identifiers for ANSI/Postgres output; treat generated SQL and uploaded CSV headers as untrusted input when embedding into downstream query runners.
- Never commit live API keys or proprietary ERP spreadsheets into pull requests or issues.
