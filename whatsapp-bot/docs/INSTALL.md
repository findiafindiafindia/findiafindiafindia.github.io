# Installation guide

Plan about 2 hours the first time, most of it waiting on Meta. Do the steps in order. Every step says how to check it worked.

## 0. Before you start

- A Google account you will keep (the bot runs as that account).
- A phone number for the bot that is **not** already registered on WhatsApp (the WhatsApp Cloud API needs its own number; Meta gives a free test number for trials).
- Decide who the family members are (names + phone numbers with country code, digits only, e.g. `919876543210`).
- A password manager. You will generate several long random secrets.

## 1. The spreadsheet

1. Upload [`template/MF_Tracker_Template.xlsx`](../template/MF_Tracker_Template.xlsx) to Google Drive, right-click > **Open with > Google Sheets**, then **File > Save as Google Sheets** (the saved copy is the one you use). The template has no personal data; all formulas are in place. Details: [MF_TRACKER.md](MF_TRACKER.md).
2. Copy the **Spreadsheet ID** from its URL: `https://docs.google.com/spreadsheets/d/<THIS PART>/edit`.

**Check:** the workbook shows the tabs Dashboard, Transactions, Positions, Funds, Settings, Calc, App and LED_STATUS, and no cell shows an error.

## 2. The Apps Script project

1. In the sheet: **Extensions > Apps Script**.
2. Project Settings: tick **Show "appsscript.json" manifest file**. Replace its content with [`appsscript.json`](../appsscript.json) from this repository (time zone `Asia/Kolkata`, V8 runtime, web app: execute as you, access anyone).
3. Add one Script file for **each** file in `bot/` and `mf-tracker/`. Name them the same without `.gs`. Paste the contents.
4. **Order the files** so the `bot/` files are numerically ordered (`00_Core` first). Drag them in the left panel if needed.
5. Save. If Apps Script shows a red error, you pasted a file twice or cut a file short; re-paste it.

**Check:** run `debugHealthCheck` (it will list missing properties; that is expected now).

## 3. WhatsApp Cloud API (Meta)

1. Go to Meta for Developers, create an app of type **Business**, add the **WhatsApp** product.
2. Add your sending number. Note the **Phone number ID**.
3. Create a **permanent access token** (System User in Business Settings with the `whatsapp_business_messaging` permission). Temporary tokens expire in 24 hours.
4. Choose a **verify token**: any long random string. You will put it in both Meta and Script Properties.
5. Create the message templates in [WHATSAPP_TEMPLATES.md](WHATSAPP_TEMPLATES.md) (at minimum the **security alert** and, if you want the daily message, the **combined briefing**). Approval can take from minutes to a day.

## 4. Script Properties

Apps Script > Project Settings > **Script Properties** > Add. Required first:

| Property | What to put |
|---|---|
| `SPREADSHEET_ID` | From step 1 |
| `WHITELIST_PHONES` | Phones allowed to use the bot, digits only, separated by comma, e.g. `919876543210,919812345678` |
| `WHATSAPP_PHONE_NUMBER_ID` | From Meta |
| `WHATSAPP_ACCESS_TOKEN` | Permanent token from Meta |
| `META_VERIFY_TOKEN` | Your random verify token |
| `WHATSAPP_WEBHOOK_SECRET` | A long random string (30+ characters, letters and digits). It goes at the end of the webhook URL |
| `ESP32_API_KEY` | A long random string, even if you have no device |
| `GEMINI_API_KEY` or `GROQ_API_KEY` | Optional but recommended; without one, only exact commands are understood |
| `OWNER_NAME` | Your first name, shown in the dead-man message |
| `DEADMAN_OWNER_PHONE` | Your phone (also used for failure alerts) |

Everything else is optional; see [SCRIPT_PROPERTIES.md](SCRIPT_PROPERTIES.md).

## 5. Your PIN

1. Add a property `SETUP_PIN_ONCE` with a PIN or passphrase of **at least 12 characters, no spaces** (letters, digits, symbols; capitals matter). A short sentence with symbols is better than digits.
2. Run `setupHashFinancialPin` from the editor. It stores a SHA-256 hash in `FINANCIAL_PIN_HASH` and **deletes** `SETUP_PIN_ONCE`.

**Check:** `FINANCIAL_PIN_HASH` exists (64 characters), `SETUP_PIN_ONCE` is gone. Write the PIN down in your password manager; it cannot be recovered, only reset by repeating this step.

## 6. Run the setup

Run `setupEverything` once. First run asks for Google permissions (including full Drive access). It then:

- sets the spreadsheet time zone to IST,
- **creates every missing sheet with its header row** (`expenses_ai`, `PASSWORD_VAULT`, `family_members`, `reminders_ai`, `ALIASES`, `ACTIVITY_LOG`, `SecurityEvents`, `QUESTION_MAP`, `QUESTION_LOG`, `AI_PROPOSALS`, `MONEY_REVIEW_LOG`, `DEADMAN_RELEASE`, `LED_STATUS` starter, and others). A sheet that already exists is **never overwritten or cleared**; it only fills in a header row when the sheet is completely empty,
- installs the time triggers (daily briefing, watchdog, LED refresh, 15-minute timed reminders, log cleanup, **daily expenses backup**, dead-man check if enabled),
- takes the first backup of `expenses_ai` into the Drive folder **Family Finance Backups** (one file per day, `expenses_ai_backup_data_YYYY-MM-DD`). To restore: open that file, copy the tab, paste into a NEW tab of your main sheet,
- runs a health check and prints **what still needs you**.

Read the printed report. Every line starts with a tick or a cross. Fix crosses and run it again; it is safe to repeat.

If you also pasted the `mf-tracker/` files, run **`setupAll`** (menu **NAV Tools > Set up everything**) instead. It calls `setupEverything` and also installs the NAV-refresh triggers. Then follow the one-time MF-tracker steps in [MF_TRACKER.md](MF_TRACKER.md) (add your funds and transactions, run `applyTaxIntegration` once).

## 7. Family members

Open the **family_members** sheet. One row per person:

| Name | Phone | Aliases |
|---|---|---|
| Asha | 919876543210 | ashu, mom |
| Kabir | 919812345678 | kb |

The bot recognises these names (and aliases) in messages like "Asha PAN number", and uses them for reminders ("Remind Kabir ..."). Details: [PEOPLE_AND_NAMES.md](PEOPLE_AND_NAMES.md).

## 8. Deploy and connect Meta

1. **Deploy > New deployment > Web app.** Execute as: **Me**. Who has access: **Anyone**. Copy the URL that ends in `/exec`.
2. In Meta > WhatsApp > Configuration > Webhook:
   - Callback URL: `<your /exec URL>?hook=<WHATSAPP_WEBHOOK_SECRET>`
   - Verify token: your `META_VERIFY_TOKEN`
   - Subscribe to the **messages** field.
3. Add your own phone as a recipient if you are using Meta's test number.

**Check:** Meta shows the webhook as verified.

## 9. First test

From a phone listed in `WHITELIST_PHONES`:

1. `HELP` — you get the help text.
2. `Groceries 450` — a confirmation; a row appears in `expenses_ai`.
3. `Expense summary of this month` — a summary.
4. From a phone that is **not** listed: send `hi` — **no reply** (this is correct).

## 10. Optional features

| Feature | How |
|---|---|
| Daily briefing | Create the template, set `WHATSAPP_TEMPLATE_COMBINED_BRIEFING`. Needs `LED_STATUS!B40:B41` (retirement ages) filled by your tracker |
| Renewal reminders | Add rows to `PASSWORD_VAULT` with category `RENEWAL_DATE`; set `WHATSAPP_TEMPLATE_RENEWAL_REMINDER` |
| Timed reminders | Set `WHATSAPP_TEMPLATE_REMINDER` |
| Documents | Drop files named `Person__Item__Provider.pdf` (for example `Asha__Passport__front.jpg`) into the Drive folder **Family Vault Inbox** (created on first run, or set `DOC_INBOX_FOLDER_ID`), then run `importVaultDocuments` |
| Decrypter link for encrypted vault values | Set `DRIVE_LINK_DECRYPTOR` plus any of `DECRYPTOR_URL_SHORT`, `DECRYPTOR_URL_PAGE`, `DECRYPTOR_URL_SCRIPT` (https links) |
| Dead-man's switch | `DEADMAN_ENABLED=1`, templates, then `setupEverything` again |
| Weekly Money Review | Create `WHATSAPP_TEMPLATE_WEEKLY_REVIEW`, then run `installWeeklyMoneyReviewTrigger` |
| ESP32 | See [MF_TRACKER.md](MF_TRACKER.md) |

## 11. Updating later

1. Paste the changed files over the old ones.
2. Run `setupEverything` (or `setupAll`).
3. **Deploy > Manage deployments > edit > Version: New version > Deploy.** Without this, Meta keeps calling the old code.

## 12. Removing the bot

1. Meta: remove the webhook subscription or delete the app; revoke the access token.
2. Apps Script: **Triggers** (clock icon): delete all, or run `removeTriggers` for NAV triggers and delete the rest by hand.
3. Apps Script: Deploy > Manage deployments > archive the web app. Project Settings > delete all Script Properties.
4. Drive: delete the upload and inbox folders if you created them.
5. Sheet: delete `PASSWORD_VAULT`, `expenses_ai`, `WebhookLogs`, `SecurityEvents`, `ACTIVITY_LOG` and the other bot sheets if you want no data left. The WebhookLogs sheet can hold message text for a while; a daily cleanup trigger prunes old rows, but delete the sheet yourself if you want it gone at once.
