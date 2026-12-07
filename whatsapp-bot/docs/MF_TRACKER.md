# MF tracker, tax calculators and the LED device

The `mf-tracker/` scripts belong in the **same Apps Script project** as the bot (Extensions > Apps Script in the tracker workbook). The bot works without the tracker scripts, but the daily briefing and the LED device read cells that the tracker fills.

## The template workbook

`template/MF_Tracker_Template.xlsx` is the tracker with all data removed and every formula kept: Transactions (rows 2 to 601), Funds (rows 5 to 64), Positions (rows 5 to 34), Dashboard, Settings and Calc, plus the `App` and `LED_STATUS` sheets the scripts and bot use. It is built for Google Sheets (the scripts need it).

What was changed from a working tracker to make the template:

- All your own holdings, transactions, fund names and NAVs are cleared. Formulas, drop-downs, colours, named ranges (`ValDate`, `SlabRate` and so on) are untouched.
- The functions `MINIFS` and `MAXIFS` are stored in the file with the `_xlfn.` prefix. The original export stored them without it, which shows `#NAME?` in Excel and LibreOffice (Google Sheets accepted either). With the prefix every program opens the file without errors. We recalculated the full working tracker with the fix and all 62,387 populated cells matched the original values exactly.
- The "how to use" notes on the Settings sheet now describe the NAV scripts instead of an untested example.
- The `App` and `LED_STATUS` tabs are added (labels only).

We also checked the template with sample data (two buys and one sell): invested, redeemed, FIFO realised gain, unrealised gain and the sell-everything tax simulation all matched a hand calculation.

## First-time setup of the tracker (in order)

1. Open the saved Google Sheet > Extensions > Apps Script, paste the `mf-tracker/` files next to the `bot/` files (see [INSTALL.md](INSTALL.md)), reload the sheet. A **NAV Tools** menu appears.
2. **Funds** sheet: one row per fund. Columns A (name, exactly as you will type it in Transactions), B (AMFI scheme code), C (asset class: Equity, Debt or Multi-Asset), D (tax class: Equity, Debt-Slab or Other), E and F (exit load % and days). Leave G (latest NAV) and K (NAV 12 months ago) empty; the refresh fills them.
3. **Positions** sheet: one row per Fund + Bucket pair you hold (columns A and B only).
4. **Transactions** sheet: add rows in columns A to I only (ID, fund, scheme code, bucket, date, BUY/SELL/DIVIDEND, units, NAV, amount). Everything to the right is formulas.
5. Menu **NAV Tools > Set up everything** (`setupAll`): installs the bot and NAV triggers.
6. Run **`applyTaxIntegration`** once, from the editor. It turns the Dashboard tax rows into the full new-regime tax calculation and adds two inputs on Settings (interest and dividend income). It first checks that `Dashboard!A36` still reads "Tax incl. surcharge and cess" and that its target cells are empty; if not, it stops and changes nothing. Do this **before** you edit those cells yourself.
7. Menu **NAV Tools > Refresh NAVs now**; check the `NAV fetch status` column on Funds.

## Sheets the scripts expect

| Sheet | Needed by | In the template? | What it holds |
|---|---|---|---|
| `Funds` | `NavRefresh.gs` | Yes | Header row 4 with `Fund Name`, `Scheme Code`, `Latest NAV (your feed)`, `NAV 12m ago (your feed)`; fund rows 5 to 64. Extra columns (NAV date, fetch status, feed name) are added on the right |
| `App` | `AmfiNav.gs`, `NavRefresh.gs`, bot `doGet` | Yes | `A35` = last device poll (written by the bot); `A36` = last NAV refresh |
| `AMFI_NAV_Cache` | `GET_NAVAMFI` | Created by the first AMFI refresh | AMFI scheme code, name, NAV, date; `F1` = refresh timestamp |
| `Settings` | tax integration, dashboard | Yes | `B3` valuation date, `B5` financial-year start, `B6` slab rate (a formula after `applyTaxIntegration`), `B13` surcharge, `B14` cess; `A15:C16` interest and dividend inputs (added by `applyTaxIntegration`) |
| `Dashboard` | tax integration | Yes | Rows 29 to 43 (tax simulation) and 44 to 45 (IDCW, added by `applyTaxIntegration`) |
| `Transactions` | dashboard formulas | Yes | Columns E (date), F (type, e.g. `DIVIDEND`), I (amount), rows 2 to 601 |
| `Positions`, `Calc` | dashboard | Yes | Per-holding results and the cash-flow grid behind XIRR; no inputs except Positions A and B |
| `LED_STATUS` | bot | Yes (starter), also created by `setupEverything` if missing | See the next section |

The tracker has room for 600 transactions, 60 funds and 30 Fund + Bucket pairs. To raise a limit, copy the last formula row down and extend the ranges (`$2:$601`, `$5:$64`) in the formulas that reference it.

## LED_STATUS contract (between the bot, your tracker and the device)

| Cell | Written by | Meaning |
|---|---|---|
| `B4` | bot | Last 12 complete months of recurring spend |
| `B38` | bot | Latest monthly average |
| `B39` | bot | Last complete month's spend |
| `H7` | bot | Previous 12 months' spend |
| `B20` | **you** (formula) | Overall health, 0 to 100 |
| `B21:B28` | **you** (formulas) | Eight LED statuses, each 0, 1 or 2 (the colours/meaning are set in your device firmware) |
| `B40` | **you** | Age the retirement fund (equity + debt) lasts to (daily briefing variable 13) |
| `B41` | **you** | Age debt funds alone last to (daily briefing variable 14) |

The template already contains a labelled starter with zeros in `B20:B28`, and `setupEverything` creates the same starter if the sheet is missing; nothing is overwritten if it exists. Link the cells marked "you" to your own formulas. Until you do, the device shows zeros and the briefing shows "n/a" for the retirement ages.

## ESP32 device

- The web app answers `GET <web app URL>?key=<ESP32_API_KEY>` with nine numbers: `health|led1|...|led8` (from `LED_STATUS!B20:B28`), or `ERROR`.
- Every authenticated poll also stamps `App!A35`, which the tracker can use as "device last seen".
- Over-the-air updates: run `setupFotaFile` once (it stores the device code in Drive and sets `FOTA_FILE_ID`). The device asks `?key=...&fota=manifest` for `<sha256>|<bytes>` and `?key=...&fota=code` for the code.
- Wrong key: the web app answers `ERROR` and records an `ESP32_INVALID_KEY` security event.

## NAV refresh

- `NavRefresh.gs` (`refreshNavs`) fills the `Funds` sheet from the mfapi service and the AMFI file. `AmfiNav.gs` keeps the `AMFI_NAV_Cache` sheet that `=GET_NAVAMFI(code, FALSE, AMFI_NAV_Cache!$F$1)` reads. Pass `$F$1` as the third argument so sheet formulas recalculate after each refresh.
- `Triggers.gs` adds the **NAV Tools** menu and `setupAll`: bot triggers + NAV refresh every 6 hours (edit `MASTER_NAV_HOURS_` and `MASTER_AMFI_CACHE_TIMES_` at the top to change). Keep the project under Google's 20-trigger limit.
- NAV rows with "N.A." or blank values are skipped, and the cache is never replaced by a download with fewer than 1,000 schemes.

## Tax scripts: read this before relying on them

- `NewRegimeTax.gs` (`CALCULATE_NEW_REGIME_TAX`): resident individual, new regime. Its header states the FY 2025-26 rules and notes that slabs, rebate, surcharge and cess are unchanged for FY 2026-27. **Check the current Finance Act before each year.** Sample results from the shipped code: salary ₹12.75L gives ₹0 tax; ₹13L gives ₹26,000 (with marginal relief and 4% cess); ₹24L gives ₹2,92,500.
- `Tax234C.gs` (advance-tax interest) is **hardcoded to FY 2025-26**: its due dates and year checks are for 2025/2026. In FY 2026-27 its quarter lookup returns "no quarter" for every payment date, so update the dates and years each April before using it.
- `TaxIntegration.gs` (`applyTaxIntegration`) runs **once**; it checks that `Dashboard!A36` still has the original label and that target cells are empty, and stops with a message instead of overwriting a changed layout.
- These are estimates for personal planning, not tax advice. Verify with a tax professional.
