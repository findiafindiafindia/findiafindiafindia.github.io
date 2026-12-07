# Troubleshooting

Start with `debugHealthCheck` (prints missing properties and wiring problems, never secret values) and the **ACTIVITY_LOG** / **WebhookLogs** sheets.

| Symptom | Likely cause | Fix |
|---|---|---|
| Meta cannot verify the webhook | Wrong verify token, wrong URL, or the web app is not deployed for "Anyone" | `META_VERIFY_TOKEN` must equal Meta's value; deploy as Web app, access **Anyone**; use the `/exec` URL |
| Meta verifies, but the bot never replies | You changed code but did not deploy a **new version** | Deploy > Manage deployments > edit > New version |
| No reply from a phone | Phone not in `WHITELIST_PHONES` (unlisted numbers get no reply by design) | Add it (digits only, with country code) |
| Webhook URL missing `?hook=` or secret wrong | The bot ignores the call | URL must end with `?hook=<WHATSAPP_WEBHOOK_SECRET>` |
| "Missing Script Property: ..." | A required property is unset | Add it, run `debugHealthCheck` |
| Vault lookups say wrong PIN | PIN is case-sensitive, 12+ characters, no spaces | Re-run `SETUP_PIN_ONCE` + `setupHashFinancialPin` |
| A friend's PIN attempts are locked | 5 wrong tries locks that number for 30 minutes | Wait; the owner gets an alert |
| Daily briefing not arriving | Template property missing/unapproved, or `LED_STATUS` ages empty | `debugHealthCheck`; check the template name and `B40:B41` |
| Reminders do not arrive | Template property missing, or `family_members` has no phone for the name | Fill the sheet; set `WHATSAPP_TEMPLATE_REMINDER` |
| "Done" does nothing for a renewal | The row needs a readable (non-encrypted) `RENEWAL_DATE` value | See `PASSWORD_VAULT` columns RecordCategory, RecordValue, LastEntry |
| Names not recognised ("Asha PAN number" goes to AI) | Name not in `family_members`, `ALIASES`, or `PERSON_NAMES` | Add it; see [PEOPLE_AND_NAMES.md](PEOPLE_AND_NAMES.md) |
| Document too large | Over `DOC_MAX_MB` (default 20 MB) | It is sent as a Drive link instead |
| Authorization errors on first run | Permissions not granted, especially Drive | Run `authorizeDriveAccess`, then deploy a new version |
| `LED endpoint returned ERROR` | `LED_STATUS!B20:B28` not nine numbers | Fill the cells (B20 0 to 100, B21:B28 0 to 2) |
| Health check says the expenses backup is missing or stale | Trigger not installed, or the last run failed (Drive permission, no space) | Run `setupEverything`; look at Executions for `runDailyExpenseBackup`; run `runExpenseBackupNow` |
| Too many triggers | Google limit is 20 per project | Edit the NAV schedules in `Triggers.gs`, run `setupAll` |

## Testing without sending real messages

Set `WHATSAPP_DEBUG_TO_SHEET=1`. Every outbound message is written to the `whatsapp_logs` sheet instead of being sent. Turn it off (`0`) when finished.

## Self-tests

Run `debugRunAllTests` (in `10_Debug_Tools`) from the editor to check the parsing and routing logic after any change.

## Getting help

Open an issue with the function name, the line of the error from **Executions**, and the relevant ACTIVITY_LOG rows with phone numbers and message text removed.
