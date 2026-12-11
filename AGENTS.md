# Project instructions

## Git workflow (important)
- After finishing any code change, always run `npx tsc --noEmit` and then commit + push to `origin main` automatically. Do not wait for the user to ask ("পুশ কর").
- Use clear commit messages describing the change.

## Encoding safety
- Do not rewrite source files with Windows PowerShell 5.1 `Get-Content`/`Set-Content`; it corrupts UTF-8 characters (≈, •, ·, →, etc.).
- Use the `edit`/`write` tools or Python with `encoding='utf-8'` for file edits.

## Currency rule
- Default display currency is `USD` when the user has no country set. If a country is selected, show that country's currency.
- BDT should use the live `/api/rates/usdt-bdt` rate on all pages so Home/Overview and Wallet match.
