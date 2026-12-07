# Family Finance WhatsApp Bot + MF Tracker (Google Apps Script)

A private, family-run helper that lives entirely in **your own Google account**:

- **Expense tracking by WhatsApp.** Send "Groceries 450" or "Paid 1200 electricity bill"; it is saved to a sheet. Ask "Expense summary of last month", "How much on fuel this year?" and so on.
- **Family records vault (PIN-gated).** Ask "Asha PAN number" or "Health insurance policy number". Every lookup needs your PIN. Photos and PDFs can be stored in Drive and sent back on request.
- **Reminders and renewals.** "Remind Meera on 15 Mar to pay tax every year". Insurance and other renewal dates are reminded 30, 7 and 1 days before; reply **done** and it stays quiet until next year.
- **Daily briefing** (expense summary + retirement outlook), **weekly Money Review** (duplicate / anomaly / missing-payment proposals you approve by message).
- **Daily backup.** Every night the expenses sheet is copied (and verified) into a dated Google Sheet in your Drive: `expenses_ai_backup_data_YYYY-MM-DD`, kept 90 days.
- **Dead-man's switch (optional).** If the owner is silent for N days, chosen family members are alerted and can get the key family information.
- **ESP32 LED device endpoint (optional).** A small device polls the web app and shows nine status lights.
- **MF tracker scripts.** AMFI NAV refresh, new-regime tax calculator, advance-tax (234C) calculator, one-click trigger setup.

Nothing about a family is written in the code: names, phone numbers, links and secrets live in **Script Properties** and in **your sheet**.

> **Status.** The bot logic is verified by roughly 800 automated checks that run on a simulated Apps Script environment (no network, no real WhatsApp). It has been used as a personal tool. Treat your first days as a pilot: test with one phone before adding the family. This is personal software, not financial or legal advice, and has no warranty.

## What you need

| Need | Notes |
|---|---|
| A Google account | Sheets + Apps Script + Drive |
| A WhatsApp Business (Cloud API) number | Set up in Meta for Developers; check Meta's current pricing (messages the bot starts are charged per message). Takes the longest, see [docs/INSTALL.md](docs/INSTALL.md) |
| Meta-approved message templates | Needed for messages the bot starts (daily briefing, reminders, alerts). Replies to you within 24 hours need no template. See [docs/WHATSAPP_TEMPLATES.md](docs/WHATSAPP_TEMPLATES.md) |
| A Gemini and/or Groq API key (optional) | Only used to understand unusual wording (an unclear expense question, or a message no rule recognised). Strict JSON in, validated by the bot, and an expense only the AI recognised is saved flagged for review until you reply *yes* (keep) or *no* (remove). Vault values and ciphertext are never sent to an AI provider |
| An ESP32 (optional) | Only for the LED device |

## Repository layout

```
bot/                       The WhatsApp bot, 19 files. Keep the numeric prefixes (see below).
template/                  MF_Tracker_Template.xlsx: the empty tracker workbook (no personal data, all formulas kept).
mf-tracker/                Scripts for the MF-tracker workbook (NAV refresh, tax, triggers menu).
docs/                      INSTALL, SCRIPT_PROPERTIES, PEOPLE_AND_NAMES, WHATSAPP_TEMPLATES, MF_TRACKER, TROUBLESHOOTING
CHANGES.md                 What was fixed or changed, by version.
appsscript.json            Project manifest (time zone Asia/Kolkata, V8, web app settings).
```

| File | What is in it |
|---|---|
| `00_Core` | Header, configuration, runtime helpers, name settings (`PERSON_NAMES`, `OWNER_NAME`) |
| `01_Sheets_Aliases_Log` | ALIASES and ACTIVITY_LOG sheets |
| `02_Webhook_Device` | ESP32 firmware-over-the-air, `doGet` / `doPost` entry points |
| `03_Vault_Menu_Phrasebook_Delivery` | Vault schema and matching, guided menu, QUESTION_MAP phrasebook, delivery |
| `04_Routing_Auth_AI_Parsing` | Message routing, sender gate, PIN sessions, AI prompt parsing |
| `05_Keywords_Expenses` | Vault keyword table, expense logging, expense aliases |
| `06_AI_WhatsApp_Security` | Gemini/Groq providers, WhatsApp send, security logging and alerts |
| `07_Expense_Queries` | Deterministic expense query engine |
| `08_Briefings` | Daily summary and combined briefing |
| `09_Setup_PIN_Decryptor` | PIN setup, initialisation, encrypted-record helpers and decrypter link |
| `10_Debug_Tools` | Editor-run diagnostics and the self-tests |
| `11_Deadman_Switch` | Dead-man's switch |
| `12_Edit_Help` | Expense edit commands, HELP text |
| `13_Alerts_Renewals` | Owner failure alerts, AI usage, renewal reminders |
| `14_Documents` | Vault documents (PDF/scan) from Drive over WhatsApp |
| `15_AI_Controls_Reminders` | AI cost cap, reminders, `setupEverything` |
| `16_Upload_Notes` | Upload by WhatsApp, notes |
| `17_NaturalLang_Done_Corrections` | Natural-language helpers, "done", corrections |
| `18_AI_Planner_MoneyReview` | AI query planner, Money Review |

**File order matters.** Apps Script runs the files in the order they are listed; some files define constants that later files use at load time. In the editor, keep the files in numeric order (drag them if needed). With `clasp`, set `filePushOrder` to the numeric order. Adding the `mf-tracker/` files after the `bot/` files is fine; they do not depend on load order.

## Quick start (details in docs/INSTALL.md)

1. Upload `template/MF_Tracker_Template.xlsx` to Google Drive, open it with Google Sheets and **File > Save as Google Sheets**. Note the new sheet's **Spreadsheet ID**.
2. Extensions > Apps Script. Paste `appsscript.json`, then every file in `bot/` and `mf-tracker/`.
3. Create the WhatsApp Cloud API app in Meta; collect the phone-number ID, access token, and choose a verify token.
4. Project Settings > **Script Properties**: add the required properties (see [docs/SCRIPT_PROPERTIES.md](docs/SCRIPT_PROPERTIES.md)).
5. Set your PIN: add `SETUP_PIN_ONCE`, run `setupHashFinancialPin`.
6. Run **`setupEverything`**. It creates any missing sheets (never overwriting existing ones), installs the triggers, and prints a checklist.
7. Fill the **family_members** sheet (Name, Phone, Aliases).
8. Deploy as a Web app (execute as you, access: anyone). Paste the URL, with `?hook=<your secret>`, into Meta's webhook settings.
9. Message the bot from a whitelisted number: `HELP`.

## Security model in one paragraph

Only phone numbers in `WHITELIST_PHONES` can use the bot. Anyone else gets **no reply at all**, except that an unlisted number can open a two-minute session by sending the plain text `PIN <your passphrase>`; the owner is alerted when that happens, and repeated wrong attempts lock out and disable unlisted attempts globally. The vault only answers after the PIN. The web app must be deployed with "anyone" access (Meta has to reach it), so the `?hook=` secret and the sender gate are the protection: choose a long random secret and keep it private.

## Making it yours

- Names and nicknames: [docs/PEOPLE_AND_NAMES.md](docs/PEOPLE_AND_NAMES.md)
- All settings: [docs/SCRIPT_PROPERTIES.md](docs/SCRIPT_PROPERTIES.md)
- The MF-tracker sheets the scripts expect: [docs/MF_TRACKER.md](docs/MF_TRACKER.md)
- When something does not work: [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)

## Before you publish this on GitHub

Never commit Script Properties, tokens, phone numbers, your Spreadsheet ID, your web-app URL, or exported sheets. The repository contains none of these; keep it that way. The `.gitignore` excludes common secret files.
