# Changes

## v20.41 (firmware only; bot unchanged, logic v19.98)

- Why: on 4 Dec an update failed three times on a board that had been up for hours, then installed at once after a restart (5 pieces, 1 retry). Memory fragments over hours of uptime; the download needs big contiguous blocks. This is the most likely cause, not proven.
- ESP32: (1) an update is downloaded only on a board that has been up under 30 minutes; otherwise it restarts first, once per version (remembered as `clean_tried` in the update state file, so a failing download cannot cause a restart loop). (2) A nightly restart: once up 20 hours, inside 22:00-06:00 and with the clock known, after a successful cycle. A restart resets the uptime, so it cannot repeat. (3) Update pieces are 2048 bytes (was 4096): half the memory per request, 9 requests instead of 5 for a 16 KB file. Both restarts leave their reason in the next BOOT report (`last=restart@81177:fota` or `:nightly`); the bot needs no change.
- Tests: 15 new device checks and 10 adjusted for the piece size (319).

## v20.40 / bot logic v19.98 (report ids, where a slow call spent its time)

- Why: the repeated "up to date" rows were resends. The report reached the bot and was logged, but the board did not read the bot's OK (the reply stalls on a weak link), so it kept the report and sent it again. A call on the 0b94 build still took 155 s although the redirect wrapper was in place: the library's timeout covers each single socket step, not the whole call, and a call that follows a redirect does two DNS lookups, two TLS handshakes and two reads.
- Bot: each report carries an id (boot number and sequence). A resend of an id seen in the last 6 hours is answered OK and ignored, even if its text differs or it arrives an hour later. The id is remembered only after the row is written, so a half-failed report is not lost. Firmware without ids keeps the 10 minute same-text filter. 14 new checks; exhaustive suite is 529 checks.
- ESP32: reports carry the id (`&r=`) and a resend keeps the same id. A failed send says why on the next report (`slow=rep E116 22s`). `GOOGLE_FAIL` says what went wrong on each try (`err E116/H500`). A slow-call note now says where the time went: `L` request legs, `d` seconds in DNS, `m` the slowest leg (for example `google 155s L2 d40 m150`).
- ESP32: a download that gives up (`FOTA_ERROR piece at 4096 failed 4 times (E116/H500/...)`) now says why each try failed. Seen on 4 Dec at 10:49: the first update piece arrived and the second failed four times while the bot was busy with the daily summary; the cause was not recorded.
- Tests: 10 new device checks (304), including that the report-id and slow-call notes appear.
- Not verified on the real board: whether the slow time is DNS, the handshake or the read. The new note will say. The cause of the 155 s call is still not proven.

## v20.38 (firmware only; bot unchanged, logic v19.97)

- Why: five of the board's 5-minute stalls began right after the bot had logged a report, i.e. while the board was reading the reply. Every Apps Script reply is a 302 redirect, and the micropython-lib `requests` module follows a redirect by calling itself without the timeout, so the second connection could block until the 300 s watchdog reset the board.
- ESP32: a small wrapper around `requests.request` hands the first call's timeout to the redirected call (the library's recursion looks `request` up in its own module, so replacing it is enough). It does nothing on a library that already passes the timeout.
- Tests: the simulator now reproduces the library's behaviour (`redirect_hang`): every redirected call must carry a timeout (10 s reports, 15 s data and update), the board must still work and install an update through redirects. With the wrapper disabled the same test fails (redirected calls get no timeout and the board hangs). 6 new device checks (294).
- Not verified on the real board: the library behaviour was read from micropython-lib master, not from the copy on the board.

## v20.37 / bot logic v19.97 (watchdog resets counted separately, finer step markers)

- Why: a weak link made the board stall and the 300 s watchdog reset it about 4 times a day. Each recovered by itself, but 5 counted events (one reset had been reported twice) sent the paid summary alert.
- Bot: WATCHDOG_RESET events are counted on their own and alert only at `DEVICE_WATCHDOG_THRESHOLD` (default 12 in 24 hours). The other error events keep `DEVICE_ALERT_THRESHOLD` (default 5). The log note now says which count applies, for example `log only: watchdog resets 3 of 12 in 24 h`. 14 new checks; exhaustive suite is 515 checks.
- ESP32: the last-step marker now says what the board was doing: `reports@3934:BOOT` (which report), `fota@15846:manifest` or `fota@15846:piece`. The up-to-date report carries `up 3611s cycle 2` (seconds since this start and the cycle number), so a repeated report can be told apart from a restart. 9 new device checks (288). The harness now records the full marker text.
- The first all-dark LED frame is now identified by its content instead of its time (a new start-up timer call shifted the fake clock by one tick).

## v20.36 / bot logic v19.96 (slow-call diagnostics, 10 minute duplicate window)

- Why: on a weak signal (-71 to -81 dBm) some HTTPS calls stall for minutes, far beyond their 10 to 15 second timeouts (a BOOT report was resent 4 minutes after the first). The stalls were guesses; now they can be measured from the log.
- ESP32: any network call (report, Google fetch, update download piece) that takes 20 s or longer is remembered and attached to the next report that gets through as `|slow=rep 247s` (or `fota`, `google`). `GOOGLE_FAIL` now says how long each of its 3 tries took (`took 15/15/22 s`). 4 new device checks (279).
- Bot: the duplicate-report window is 10 minutes (was 2), so a resend after a 4 minute stall is ignored. 1 new check; exhaustive suite is 501 checks.

## v20.35 / bot logic v19.95 (comments only)

- One-line comments added to the device-alert helpers, the FOTA uncached read and the three new test groups; a doc comment that had landed above the wrong test function was put back. No logic change; the firmware is unchanged (app 1912f7986911). 500 checks.

## v20.34 / bot logic v19.94 (duplicate device reports, update-step marker, test-name fix)

- Bot: the board resends a report when the bot's "OK" is lost on a weak signal, so one real watchdog reset showed up as two `WATCHDOG_RESET` and two `BOOT` rows and counted twice towards the 5-in-24-hours alert. An identical report (same event, detail and app version) within 2 minutes is now answered OK and ignored. 14 new checks.
- ESP32: the update download now sets its own step marker (`fota`). Before, the update-found report set `reports` and the download that followed kept that label, so a hang in the download was blamed on reports. A failed update request also prints how long it took. 2 new device checks (275).
- Correction (test suite only): the v19.92 checks (formula guard, chunk version length, cache key rules) were added under a function name that already existed, so they never ran and the older group ran twice. They are now their own group (`exhV1992Fixes`, 22 checks) and pass. Exhaustive suite is 500 checks. The behaviour they test was not affected.

## v20.33 / bot logic v19.93 (boot-health check before an update is confirmed)

- Why: an outside review pointed out that a new app should be confirmed good by its OWN working parts, not simply because it did not crash, and never by the network.
- ESP32: before `mark_good()` the app runs `local_health()`: LED count, the data parser and the LED helpers on a known sample, the colour bands, the stored file's hash, and a real draw of both strips. Wi-Fi, Google and the report service are NOT part of it, so a weak signal still never rolls back a good update. If a NEW (unconfirmed) app fails the check it reports `CRASH` with the reason and restarts, so main.py's trial counter runs and rolls it back after its trial boots. An already-confirmed app that fails it only reports `RENDER_ERROR` once and carries on.
- Tests: device suite is 273 checks (new section 9b: a trial app on a dead Google link or with no Wi-Fi is still confirmed; deliberately broken builds (LED gauge, colour bands) are NOT confirmed and restart; a confirmed app with the same fault reports once and does not restart). The pulse test now ignores the all-dark start-up frame at t=0.
- Bot: unchanged (v19.93).

## v20.32 / bot logic v19.93 (FOTA cache self-test)

- New `debugTestFotaCache()`: run it once in the Apps Script editor. It checks the update-file cache against the real Drive file and the real script cache: first load fills it, second load matches, stale / malformed / out-of-range requests are refused, a garbage or truncated cache entry still gives a correct answer, an expired entry is rebuilt. It changes only the cache entry for the current update file.
- A damaged cache entry is now overwritten at once (before, it would have stayed for up to 6 hours, with each request falling back to the full read).
- Documented known risk, kept on purpose: if the 3 second claim lock in the webhook cannot be taken, the message is still processed, so in rare cases one message could be processed twice. A durable message-ID ledger would remove this and is a separate change.
- Firmware unchanged. Exhaustive suite is still 483 checks; the cache test function was also run against a fake Drive and cache (13 checks, all passed).

## v20.31 / bot logic v19.92 (fixes from an outside code review)

Each claim in the review was checked against the code first; four were right, some were overstated.
- Formula guard: `sanitizeSheetText_` now also neutralises `= + - @` that come after spaces, a no-break space or a zero-width character. The intent log's message text and the vault upload Provider field now use it too.
- FOTA: chunk requests must carry at least 12 hex characters of the version (the board sends 12). The `.mpy` update file (checked and hashed once) is cached per Drive modified time and size, so each chunk request no longer re-reads and re-hashes the whole file; a re-saved file is never served from the cache.
- Weekly money review: with no approved template it no longer sends a free-form text (which can be accepted and then dropped outside the 24-hour window); it is logged and alerted as NOT DELIVERED.
- ESP32: only a comment was corrected (the report note said "never blocks long"); the compiled app is byte-for-byte the same (sha 8ec9e0696ffd).
- Not changed on purpose: the firmware marks an update good after any cycle that does not crash. Requiring a successful Wi-Fi + Google cycle would let a weak signal roll back a good update.
- 19 new checks; exhaustive suite is 483 checks. The cache path itself needs the real Drive and cache services, so it is checked only by its key and size rules here.

## v20.30 / bot logic v19.91 (quiet device alerts, Google request timeout)

- Why: a board on a very weak Wi-Fi signal (-81 dBm) raised a few self-healing errors a day (`WATCHDOG_RESET`, `FOTA_ERROR`), and every one sent a paid WhatsApp template message.
- Bot: device error events are always written to the Activity Log (each row now ends with a note: `log only: 2 of 5 in 24 h` or `WhatsApp alert (...)`). WhatsApp is used only for (a) `ROLLBACK_DETECTED`, at once, and (b) ONE `DEVICE_TROUBLE` summary when the errors in a rolling 24 hours reach the threshold (default 5), then nothing more until the window ends. A silent board still raises `DEVICE_OFFLINE` as before. Script Properties: `DEVICE_ALERT_MODE` = `quiet` (default) / `always` (old behaviour) / `off`; `DEVICE_ALERT_THRESHOLD` = 1 to 1000. 41 new checks; exhaustive suite is 464 checks.
- ESP32: Google request timeout 30 s -> 15 s per network step; watchdog 180 s -> 300 s (the Google link answers with a redirect, so one request is two connections and could outlast 180 s on a weak signal); the failure message and log now say how many seconds the request took. 3 new device checks (262).
- The duplicate and status-only rows seen in the log are WhatsApp re-deliveries and delivery receipts; the bot's duplicate check skips them correctly, nothing to fix.

## v20.29 / bot logic v19.90 (version labels)

- The bot file header still said v19.87 while the code was v19.89, which caused confusion. The header, the "now vX" note and a new `BOT_VERSION_` constant now agree (v19.90). `debugDeviceStatus()` prints `Bot v19.90 | ...` first and the test run's summary carries `_version`. 1 new check; exhaustive suite is 423 checks. No logic change; the firmware is unchanged.

## v20.28 / bot logic v19.89 (reset diagnostics, memory trim)

- Why: after the strongest-Wi-Fi update the board reported repeated watchdog resets (`cause=3`) about every 3 minutes on a very weak signal (-82 to -94 dBm), with no PC attached.
- ESP32: a "last step" marker (`cycle, wifi, scan, google, reports, fota, retry, idle`) is kept in RTC memory, which survives a watchdog or crash reset (not a power loss). The next boot report carries it as `last=...`. A reset reported as a watchdog reset also sends its own `WATCHDOG_RESET` event with that step, before the normal `BOOT` report.
- ESP32 memory: removed the old whole-file download path (only needed for bots older than v19.87; a board talking to such a bot now reports `update failed: ERR:UNSUPPORTED` and keeps running). The scan list is freed right after use. The compiled app is 14,403 bytes, 109 bytes bigger than the build before the chunked download, with about 1.1 KB more free heap at request time in the simulator.
- Bot: new device event `WATCHDOG_RESET` (error level, WhatsApp alert, 6 h dedupe). 2 new checks; exhaustive suite is 422 checks.
- Tests: device suite is 259 checks (new section 6d for the breadcrumb and the watchdog event; section 7e now checks the old-bot refusal).

## v20.27 / bot logic v19.88 (strongest Wi-Fi first, network failover)

- ESP32: on every (re)connect the board scans first and joins the STRONGEST network that is the primary or whose name contains the fallback text, then the next strongest, and so on; the primary is always tried last if the scan did not show it. A name seen twice uses its strongest signal. A failed scan still tries the primary. Before, the primary was always tried first however weak.
- ESP32: failover. After 2 failed Google cycles in a row on one network, the board marks it bad, reports `WIFI_SWITCH`, drops the connection and joins the next best network (bad ones are tried last). The marks are cleared after a good update, and the board does not hop forever: each network is marked at most once per outage, then the normal 8-failure reboot applies.
- ESP32: the boot report now includes `net=<network name>`.
- Bot: new device event `WIFI_SWITCH` (info, logged only). 2 new checks; exhaustive suite is 420 checks.
- Tests: device suite is 256 checks (Wi-Fi section rewritten: strongest first, weak primary loses, duplicates, bytes names, list walk, scan failure, wrong password, boot report, failover after 2 failed cycles, one failure does not switch, no flapping when no network has data).

## v20.26 / bot logic v19.87 (chunked update download, update-check retry)

- Why: the precompiled update was announced and served correctly, but the board timed out (ETIMEDOUT) while receiving the whole file in one HTTPS reply. The same board also dropped the small "is there an update?" request now and then.
- Bot: new piece endpoint `?fota=chunk&off=N&len=N&sha=H` returns the base64 of one piece (max 8192 bytes). `sha` must match the current file or the bot answers `ERR:STALE`; bad numbers get `ERR:RANGE`. The first piece logs `FOTA_CODE_SERVED`, the last logs `FOTA_LAST_CHUNK_SERVED`. The old whole-file `fota=code` still works. New event `FOTA_CHECK_RETRY` (warn, no WhatsApp). 66 new checks (group `exhFotaChunks`); the exhaustive suite is now 418 checks.
- ESP32: the update check waits, cleans memory and tries the manifest 3 times; a failed check is logged as `FOTA_CHECK_RETRY` and only raises the WhatsApp-level `FOTA_ERROR` after 3 hours in a row (then once a day). The download fetches 4096-byte pieces, retries each piece up to 4 times, checks the whole-file sha256, size and update routine at the end, and falls back to the whole-file download when the bot has no piece mode. A changed file mid-download is reported as `FOTA_CHECK_RETRY` and re-checked next time.
- Tests: device suite is now 242 checks (new sections 7a-7e: piece boundaries, request format, dropped/short/garbled/wrapped pieces, corruption, stale version, old bot).
- Install order: put the new bot in Apps Script and upload the new app.mpy to the Drive update file BEFORE copying it to a board by USB, otherwise a board running the new app is offered the older file in Drive.

## v20.25 (firmware tests)

- Device suite now 163 checks: added the Wi-Fi fallback (primary first; then any network whose name contains the fallback text, strongest signal first, each name once, fallback password; no match / refusals / failing scan handled; data shown after a fallback connect). Tested against the real configured names as well as the placeholders.

## v20.24 / bot logic v19.85 (precompiled ESP32 updates, device tests)

- Bot: the Drive update file may now be a precompiled `app.mpy` (detected by content). Manifest `sha|bytes|mpy`, code served as base64; old text-only firmware ignores the 3-part manifest, so it can never install a file it cannot run. Refuses an .mpy without the update routine. New device events `FOTA_UP_TO_DATE`, `DATA_CHANGED`, `RENDER_ERROR`. Suite now 349 checks.
- ESP32 (`esp32/`): annotated source + build script, boot supervisor `main.py` (installs .mpy or .py, keeps the previous app, rolls back after 3 failed boots), and an automated test suite (145 checks) that runs the real app in a MicroPython interpreter against simulated Wi-Fi, LEDs, bot replies and update files. Display behaviour was compared with the previous firmware over seven scenarios (identical LED frames and console output).

## v20.23 (firmware)

- ESP32: update is streamed to flash in 512-byte pieces (no big RAM buffer), watchdog fed on every piece. The annotated source is too big for the board's RAM, so `esp32/make_deploy.py` builds a compact `app.py` (about 20 KB RAM instead of 26 KB; 24 KB download instead of 40 KB). Deploy the compact file, keep the annotated one as source.

## v20.22 / bot logic v19.85 (silent-failure audit)

- Audit result: incoming messages and every WhatsApp/Meta/AI call already logged their failures. Gaps fixed: (1) scheduled-job heartbeat - every job records its last success and the 12:00 watchdog alerts if a job's trigger is missing (`TRIGGER_MISSING`) or has not succeeded within its window (`TRIGGER_OVERDUE`); table `TRIGGER_EXPECT_` (add new triggers there). (2) `updateLedStatusExpenses` and `clearWebhookLogsDaily_` had no failure logging; now wrapped (`TRIGGER_FAILED` row + owner alert). (3) Eleven places that silently reset or skipped (reminder "already sent" memory, queued acknowledgements, summary send ledger, dead-man claim, doPost lock, alias YES/NO locks, AI counter lock, money-review cells) now write a `CAUGHT_ERROR` row. Suite now 335 checks.
- Firmware `esp32/app_v3.py`: hardware watchdog raised from 60 s to 180 s and the update download is read in small pieces that feed the watchdog (the 60 s watchdog reset the board mid-download, so updates re-downloaded forever and never installed).

## v20.21 / bot logic v19.85 (device reports)

- The ESP32 can now report back: new endpoint `?key=...&report=EVENT&d=detail&v=version`. Each report is one Activity Log row `DEVICE_<EVENT>` (BOOT, WIFI_FAIL, WIFI_RECOVERED, GOOGLE_FAIL, DATA_RECOVERED, FOTA_UPDATE_FOUND, FOTA_STAGED, FOTA_REFUSED, FOTA_ERROR, FOTA_CONFIRMED, FOTA_SKIPPED_BAD, ROLLBACK_DETECTED, CRASH, TOO_MANY_FAILURES). ERROR-level events also WhatsApp the owner (6-hour dedupe per event). Limits: 120 reports per hour, detail cut to 200 characters, secrets scrubbed. Firmware example: `esp32/app_v3.py` (reports queue in memory while Wi-Fi is down and are sent after the next good poll). Tests: group `exhDeviceVisibility`, suite now 326 checks.

## v20.20 / bot logic v19.85

- Fixed: log rows written for internal events (LED stale, FOTA, LED endpoint error) showed `#ERROR!` in the Sender Number column, because the word "system" became "+" which Google Sheets reads as a formula. A sender without digits is now written blank (`logSenderOrBlank_`, tested). Suite now 315 checks.

## v20.19 / bot logic v19.85 (device visibility)

- The bot now logs `FOTA_MANIFEST_SERVED` (version changed, or once a day) and `FOTA_CODE_SERVED` (device downloaded new code) in WebhookLogs, remembers when the LED device last called (`DEVICE_LAST_SEEN`), and the 12:00 watchdog alerts the owner if it has been silent for `DEVICE_OFFLINE_HOURS` (default 6). New editor check `debugDeviceStatus()`. New test group `exhDeviceVisibility` (9 checks); suite now 312.

## v20.18 / bot logic v19.85 (LED dashboard)

- New: WhatsApp alert to the owner when one of the 8 LED indicators turns RED (uses the existing security-alert template; one alert per indicator per 6 hours; the first run only learns the current state; an indicator re-arms when it leaves red). Optional Script Property `LED_LABELS` = eight comma-separated names for the alert text. Pure planning function `ledRedAlertPlan_`, new test group `exhLedAlerts` (14 checks), suite now 303 checks.
- New firmware example for the ESP32 (`esp32/app_v2.py`): gauge colour bands, dimmer at night, red indicators pulse, flicker guard for improvements, blue "no data" sweep when the feed is stale, optional starred indicators. Keeps the FOTA routine.

## v20.17 / bot logic v19.84 (found by an outside review, each reproduced first)

- AI-read expenses are now always saved flagged with the yes/no prompt. Before, "Spent 500 last Friday" (a message a rule recognised but the quick parser refused) was saved by the AI WITHOUT the review flag.
- If the AI decides a refused message ("Not paid rent 25000", "Budget for groceries 5000") is not an expense, that answer is respected instead of forcing it into the ledger.
- A vault record picked from a numbered list is found again by its RecordID, so sorting or inserting rows in the vault sheet between the menu and the reply can no longer return a different record (reproduced: after a sort the old code returned the wrong record).
- A reminder is marked "sent" the moment WhatsApp accepts it, not at the end of the run, so a timeout mid-run cannot cause a resend.
- The review fixes are covered by a new test group (`exhReviewFixes`) inside the built-in suite, now 289 checks. The full message-through-the-bot tests for them are run outside the script.
- A TEST-MAINTENANCE RULE comment above the test suite: every future fix must add its test inside the script, with a checklist of which group to use.
- Known and accepted: Money Review category approval writes cells one by one; a recategorised expense follows the new category's default recurrence unless it was explicitly set differently.

## v20.16 / bot logic v19.84 (bug fix)

- Pasting an encrypted vault record (or the bot's own vault reply) back into the chat is now refused anywhere in the text; before, it was saved as a Rs 1 expense with the record inside. Pasted "Expense recorded" / "Reminder Rn set" replies are also not saved again. Tests added to the exhaustive suite (270 checks).

## v20.15 (MF tracker only): fixes "Exceeded maximum execution time" in scheduledNavRefresh

- AmfiNav.gs now caches ONLY the funds you hold: scheme codes are read from the Funds and Transactions sheets (heldSchemeCodes_) and every other scheme in the AMFI file is skipped before any parsing. The cache has a handful of rows instead of about 14,000, so the run is quick and the sheet write is tiny. Switch: `AMFI_ONLY_HELD_ = false` caches everything again.
- The bad-download guard still works: the file is judged by how many schemes it contained, and an empty result never wipes the cache.
- Dates are also parsed once per distinct day instead of once per scheme.
- A fund added later shows "Not found" until the next refresh (menu or daily trigger).
- New `GET_NAV(amfiCode [, returnDate [, refreshTrigger]])` in AmfiNav.gs: latest NAV for any AMFI scheme code. Reads the cache sheet first, then the single-scheme mfapi.in endpoint (remembered 6 hours). Returns text ("Not found" / "Unavailable") when there is no number.
- The WhatsApp bot file is unchanged.

## v20.14 / bot logic v19.84: routing, Hinglish, reminders (targeted, on top of v19.83)

- "Frying pan 450" and "PAN card fee 450" are expenses, not vault lookups. A real PAN lookup ("<name> PAN number", "my PAN card number") still asks for the PIN.
- Common Hinglish expense wording is understood without AI: "Aaj 650 doodh kharida", "Maine groceries pe 500 kharch kiye", "Groceries par kitna kharch hua?", sabzi / doodh / dawai.
- Reminders: "every day", "every weekday" and "last day of every month" are now supported; "tonight at 9" means 21:00; "Please remind me ..." works; "What do I have tomorrow?" lists that day; a timed reminder is never sent before its time, even when the 15-minute trigger is missing.
- Reminder saving is done under one lock (no duplicate Time column when two timed reminders arrive together).
- When the AI categorises a new word, the bot asks "Should I remember this word? YES / NO" on WhatsApp (valid for 10 minutes). YES activates the alias; anything else is handled as a normal message.
- Password-manager advice questions stay general conversation.
- **Design notes in the code:** a "DESIGN DECISIONS AND OWNER REQUIREMENTS" block at the top of the bot explains every deliberate rule (silent ignore of unknown numbers, PIN handling, full phone numbers in logs, flagged AI expenses, no WhatsApp deletion, template rules, LED stale limit, backups, known limits) so a reviewer can tell intent from bugs.
- **Permanent test suite:** `debugRunExhaustiveTests()` (also part of `debugRunAllTests()`) runs 259 checks covering routing, expense parsing, vault/PAN routing, PIN-in-text detection, secret scrubbing, phone formats, Hinglish, reminder parsing and schedules, and date/period maths. It changes no sheets and calls no APIs. Add every future real-world bug here.
- Fixed by that suite: "groceries -500" no longer saves as spend; "my pin is 1234", "PIN number is: ..." and "pin is 12 34 56 78" are caught as a PIN typed in text; tokens in `key=`/`access_token=` text are scrubbed from logs; "remind me tomorrow at 25:00 ..." is no longer saved with "25:00" as the reminder text.

## v20.13 / bot logic v19.83: audit fixes (security, lost data, silent failures)

Four independent audits of v19.82 (expenses, vault/PIN, logging/operations, reminders) found real bugs. Each was reproduced with a test before it was fixed.

**Security**
- A PIN typed inside ordinary text ("PIN: ...", "my pin is ...", "pin123...", "Asha PAN PIN ...", or any word that hashes to the real PIN) was written to the WebhookLogs "Message Received" column. Such a message is now refused (nothing saved, logged or sent to the AI) with a reminder to send only `PIN <pin>`, and all log columns pass through one redactor. Vault note text is no longer logged either.
- The 30-minute PIN lockout now also applies to whitelisted phones (a correct PIN after repeated failures is refused until the lock ends). Everyday expense logging is not blocked.
- API keys and tokens that Apps Script puts in fetch error messages (the Gemini key travels in the URL) are scrubbed from WebhookLogs, SecurityEvents and owner alerts.

**Lost or wrong data**
- A webhook with several entries or changes processed only the first; all are now processed.
- Refund, "not", "wrong", "budget", "will pay", "pending" and a leading minus no longer save as plain spend; they go to the AI path (saved flagged) or the flagged fallback.
- "delete groceries 450", "cancel milk 50", "remove last expense" were logged as new expenses; they now get the same refusal as DELETE and log nothing.
- "last friday", "kal", "parso", "3rd", "tomorrow", "5 nov" on the quick rules path were silently saved as today, and two day words in one message shared one date; they are no longer guessed.
- Hinglish reminders ("kal subah 8 baje yaad dilana doctor", "parso yaad dilana bijli bill") were logged as expenses; they are now reminders.
- Invalid reminder dates (31 Nov, 30 Feb) were moved to another day; the bot now asks. 29 Feb goes to the next leap year.
- A reminder marked done and then moved never fired; fixed. An unanswered date question no longer swallows the next reminder. "every day / daily" is refused clearly instead of being saved as a one-time reminder.
- An AI-supplied expense date in the future or over a year old is flagged for review. More than 10 items in one message: the user is told how many were not saved.
- Expense questions about a specific day, a range ("since 1 nov") or an exclusion go to the strict AI planner instead of being answered as the whole month.

**Failures that are no longer silent**
- Weekly Money Review: a rejected or unknown template is logged (`MONEY_REVIEW_NOT_DELIVERED`), recorded in MONEY_REVIEW_LOG, alerted to the owner, and a manual run prints `NOT DELIVERED: ...`. `setupEverything` installs the weekly trigger when `WHATSAPP_TEMPLATE_WEEKLY_REVIEW` is set.
- Health check now warns about: missing `sendTimedReminders` / `dailyWatchdog` triggers, unset `WHATSAPP_TEMPLATE_REMINDER`, weekly template/trigger mismatch, a last weekly review that was not delivered, 18+ triggers, and short or spaced `WHITELIST_PHONES` entries.
- An expense that could not be written alerts the owner. A dropped delayed confirmation is logged and alerted. A briefing skipped for a missing expenses sheet is logged and alerted. A backup of a missing sheet fails instead of reporting success.
- Non-text messages from unlisted numbers share the 300-per-hour log cap; a voice note, video, location or contact from a family member gets one short reply asking for text.
- SecurityEvents "Actor Number" now shows `+digits` like the other logs.

**Known and not yet changed** (found by the audits): the list of already-sent reminders is one script property (about 9 KB) and could overflow with very many weekly reminders; a lock timeout while saving it can repeat a send; a timed reminder more than a day overdue is dropped without a message; the dead-man switch could repeat a release if its state could not be saved; expense questions filtered by a person's name ignore the name; the language/routing audit was not completed.

## v20.12 / bot logic v19.82: LED endpoint tolerates a momentary formula error

The ESP32 endpoint reads `LED_STATUS!B20:B28`, which are formulas. Right after the timestamp refresh they can be briefly an error or "Loading...", which made the device receive `ERROR` and wrote `LED_ENDPOINT_ERROR` rows. Now the bot flushes, reads up to 3 times one second apart, and if every read is bad serves the last good values (kept 6 hours) and logs `LED_STALE_SERVED`. An empty cell is treated as bad, not as 0. The stale values are served for at most `LED_STALE_MAX_MINUTES` (default 120); after that the device gets `ERROR` again and the owner gets one alert (`LED_STALE_EXPIRED`). `LED_STALE_SERVED` is logged at most once per 15 minutes. With nothing good to serve at all, the device still gets `ERROR`.

## v20.11 / bot logic v19.81: automatic daily backup of expenses_ai

- **One backup file per day**, in your Drive folder **Family Finance Backups**, named `expenses_ai_backup_data_YYYY-MM-DD`. It is a values copy of the `expenses_ai` tab plus a `_backup_info` tab (time, row count, Amount total, restore note). Each day is a separate file, so a bad day never overwrites a good backup.
- **Verified every time**: the copy must have the same number of rows and the same Amount total as the live sheet, otherwise the job fails loudly instead of leaving a doubtful backup.
- **Runs daily around 02:30 IST** (trigger installed by `setupEverything`, which also takes the first backup). Running it again the same day refreshes that day's file.
- **Failure is not silent**: BACKUP_FAILED goes to WebhookLogs and SecurityEvents and the owner gets a WhatsApp alert. `debugHealthCheck` warns if the trigger is missing or the last good backup is more than 2 days old.
- **Old backups** go to the Drive Bin (recoverable 30 days) after `BACKUP_KEEP_DAYS` (default 90, minimum 7, `0` keeps everything). Only files in the backup folder named exactly like our backups are ever touched.
- Editor helpers: `runExpenseBackupNow`, `listExpenseBackups`, `installExpenseBackupTrigger`.
- Settings: `BACKUP_SHEETS` (default `expenses_ai`; add more tab names, comma separated, up to 6; the vault is deliberately not backed up by default), `BACKUP_KEEP_DAYS`, `BACKUP_FOLDER_ID` (set automatically).
- Uses one more trigger (the limit is 20 per project).

## v20.10 / bot logic v19.80: AI-read expenses are saved first, confirmed after

An expense that no rule recognised and only the AI understood is now **saved immediately and flagged for review**, instead of waiting for a yes (so a forgotten reply loses nothing).

- The reply shows the saved expense, the recurring totals, and "Reply *yes* to confirm it or *no* to remove it". It is marked Generated by AI with the monthly count, as before.
- **yes** clears the review flag, notes "Confirmed by you", and records the alias suggestion (a PENDING row in `expense_alias`).
- **no** removes that one entry and records `EXPENSE_AI_REJECTED` in SecurityEvents with the sender's number. This is the only deletion allowed while `EXPENSE_DELETE_ALLOWED` is `0`: it applies only to an AI-read entry you have not confirmed, and only to your own.
- A bare yes/no answers the newest waiting entry of yours from the last 24 hours (or the one you swipe-replied to); if several wait, it says how many remain. After 24 hours an unanswered entry simply stays flagged for review in the sheet. A yes/no with nothing waiting gets a plain reply and no AI call.
- `AI_CONFIRM_WRITES=0` saves such expenses plain, with no flag and no question.

This replaces the v20.3 behaviour (hold the expense until yes).

## v20.9 / bot logic v19.79: the yes/no confirmation, tidied

- **A confirmed AI-read expense now also records the alias suggestion** (a PENDING row in `expense_alias` that you approve by setting Active to YES). Since v20.3 the confirm step returned before this happened, so those suggestions were silently lost.
- **A yes/no with nothing waiting** (the question expired after 10 minutes, or another message cancelled it) now gets a plain answer, "Nothing is waiting for your confirmation... send the expense again", and no AI call. Before, the stray "yes" was sent to the AI as a fresh message.

## v20.8 / bot logic v19.78: recurring-only totals on the confirmation

The two totals added in v20.4 now count **recurring expenses only** (Education, Vacation and other non-recurring items are left out of both): `📅 Recurring spend: 24 Nov ₹1,250 · November so far ₹18,430`.

## v20.7 / bot logic v19.77: review follow-ups

Checked an outside code review claim by claim against the code. Real and fixed:

- **Dead-man's switch:** if the state lock timed out right after a release message had been delivered, the loop threw and the same person could receive a second release at the next check. The lock is now retried, a failure is recorded as `DEADMAN_STATE_SAVE_FAILED`, the claim on that recipient is held for 6 hours, and the loop continues. The retry counter save has the same protection.
- **Gemini replies** are read from the text parts instead of assuming the first part is text (a thought or non-text part first made the bot fall through to "I could not understand that").
- **AI date planner:** a reply with no JSON is handled quietly (rule answer, no error row).
- **Health check** warns when two WHITELIST_PHONES numbers share the last four digits (EDIT matches your own rows by those digits).
- A comment that still said the webhook log is kept 3 days now says 90.

Not accurate or not a bug: the "truncated" `buildHelpText_` (only the pasted excerpt was cut; HELP PROTECTOR is complete), `pruneSheetByAge_` (it only ever removes the leading run of expired rows, so it cannot shift newer rows), and the vault/expense rule precedence note (covered by the regression tests).

## v20.6 / bot logic v19.76: nobody can delete expenses by WhatsApp; logs are kept much longer

- **Deleting is off by default** (`EXPENSE_DELETE_ALLOWED`, default `0`). The `DELETE` command (including reply-to-confirmation) is refused with a clear message and recorded in SecurityEvents with the sender's full number. Money Review no longer proposes removing duplicates; it reports them and tells you to remove the extra row in the sheet. Help texts no longer promise DELETE. Set `EXPENSE_DELETE_ALLOWED=1` to get the old behaviour back.
- **Still possible, by design:** `EDIT` (own last entry, within 24 hours). The old values stay in the row's ReviewNotes, and every edit is also written to SecurityEvents (365 days). Deleting a note only marks it `Deleted` in the sheet. Rows can of course still be removed by hand in the sheet by whoever owns it.
- **Log retention raised.** WebhookLogs / ACTIVITY_LOG rows are kept 90 days (was 3) and SecurityEvents 365 days (was 180), so spam pings and audit records are no longer pruned within days. Both are settable (`WEBHOOK_LOG_RETENTION_DAYS`, `SECURITY_LOG_RETENTION_DAYS`).

## v20.5 / bot logic v19.75: phone numbers are not masked in logs, every unlisted ping is recorded

- **Full numbers in every log.** SecurityEvents text, WebhookLogs (both sender columns), delivery-status lines, the outbound message log, the AI-proposal "DecidedBy" column and the health-check warnings now show the full number (`+91...`). Only a PIN is ever hidden (`PIN ************`). WebhookLogs already stored the number in `Sender Number`; the column named `Sender Masked` is kept for compatibility and now holds the full number too.
- **Nothing from an unlisted number goes unrecorded.** Before, only one ping per number per hour was logged. Now every message is logged with number, time and text (up to 300 lines per number per hour, then one `GATE_LOG_CAP_REACHED` line so a flood cannot fill the sheet), and SecurityEvents gets one `UNLISTED_SENDER_IGNORED` line per number per hour. The number still gets no reply.
- **Left masked on purpose:** the phone column of expense rows and the creator of a reminder. They are used to match "your own" entries when editing, and changing them would break matching on existing rows. They are data, not logs.

## v20.4 / bot logic v19.74: spend totals on every confirmation, AI marking closed

- **Every expense confirmation now shows two totals**, placed after the review line and before the edit hint and any AI footnote: the total for the expense's day and the month's total (all expenses with a valid amount). For a back-dated expense the month reads "<Month> total" instead of "so far".
- **AI marking.** Every text reply of a request that used AI already ended with "Generated by AI" and "AI calls this month: n/cap". Two gaps are closed: the reply after you confirm an AI-read expense with *yes*, and a Money Review whose AI wording came from the cache. The weekly Money Review template line now says "(Wording by AI.)" when the AI worded it. Templates cannot carry the count; it appears when you open the review in chat.

## v20.3 / bot logic v19.73: AI only for real ambiguity, with strict rules

The rules still decide first. AI is now asked in exactly two situations, with one call at most per message and a strict contract:

- **Expense questions the rules may have misread.** Either the question contains several time phrases ("today and this month"), or it contains a word that matches no expense in your ledger. The AI returns one JSON object (mode, dates, category, keyword, payment, recurring, top-N). The bot validates every field (dates must parse, run forward, stay within about 10 years and never past today; unknown modes are rejected) and then calculates the answer itself from the ledger. No ledger data is sent to the AI. If the AI is down, over its monthly cap or returns anything invalid, the rule-based answer is used. The reply says when AI picked the reading. "This month vs last month", "this month including today" and explicit date ranges do not call the AI. Switch off with `EXPENSE_QUERY_AI_FALLBACK=0`.
- **A message no rule recognised, which the AI says is an expense.** The bot now shows its reading ("I read your message as: Rs 1,150, Home ...") and saves only after you reply *yes*. *no*, or any other message, drops it. Messages the rules recognise ("Groceries 450") are saved at once as before. Switch off with `AI_CONFIRM_WRITES=0`.

Unchanged by design: the vault never sends values to the AI and still needs a fresh PIN each time; reminders keep their own ask-back questions for vague dates. Questions answered by the AI gate are recorded in the QUESTION_LOG sheet (`AI_RESOLVED`) so frequent phrasings can later be turned into rules.

## v20.2 / bot logic v19.72: expense question "this month including today"

"What's the recurring expense for this month including today" was answered for **today only**, with a note that it ignored the word "including". Two small rule bugs:

- "today" was checked before "this month", so the qualifier won. A phrase like *including / till / until / up to / as of today* is now treated as a qualifier: the named period (this month, this week, October, last month ...) wins and still runs up to today. A question with only "till today" still means today, and explicit date ranges are unchanged.
- "including", "include", "till", "until" and "upto" were not on the list of words ignored when looking for an expense name, so "including" was searched for as if it were an expense. They are now ignored.

The AI date planner was not involved: by design it runs only when the rules find no period at all (for example "during Diwali"). Here the rules did find one, the wrong one. New tests cover these cases; the earlier regression is unchanged.

## v20.1 / bot logic v19.71: fixes from the independent code review

Each finding was checked against the code before changing anything. The reminder, PASSWORD, crash-notice and category fixes have tests that fail on v19.70 and pass now; the secret-comparison fix has a behaviour-preserving test; the Money Review change is a one-line condition without its own test. The whole earlier regression suite gives identical results.

- **Reminder save when the sheet is busy.** The "could not save, please resend" notice was returned as text and never sent, so the sender got silence. It is now sent.
- **PASSWORD command and the PIN.** A PASSWORD request for an unknown or ambiguous service used up the one-time PIN before looking anything up. The PIN is now only used up right before a password is sent.
- **Crashed message handling.** If processing a message threw an error, the sender got nothing (Meta does not retry). A listed sender now gets "please send it again"; unlisted numbers still get nothing.
- **Weekly Money Review without a template.** The free-form fallback counted as delivered even if WhatsApp later dropped it, which permanently silenced that overdue-payment notice. Only an approved template now counts; without one, the notice repeats next week.
- **Expense categories.** A second `if` instead of `else if` let a later rule overwrite an earlier match ("plumber and car wash" became Car, "hardware for car shed" became Car). It is now one priority chain.
- **Secret comparison.** `safeEq_` compares fixed-length digests, so the length of a secret is no longer revealed.

Reviewed and deliberately not changed: plaintext phone numbers in WebhookLogs (decided earlier); saving notes that contain credentials with a warning; the unsalted PIN hash (needs a long passphrase and Script Property access; iterated hashing would slow every PIN check); the in-flight claim falling through on a lock timeout (failing closed would silently drop the message because Meta gets a 200 either way, and a second dedupe check still runs after processing); the global unlisted-PIN circuit breaker (chosen on purpose, owner is alerted when an unlisted number gets in); the vault-reply debug flag (works and is tested); firmware update endpoint ownership check (anyone who could change it already controls the script); performance items that only matter at much larger volume.

## v20.0: shareable package (this release)

**Bot (files in `bot/`)** - same logic as v19.70, reorganised and made generic:

- The 11,700-line script is split into 19 numbered files (see README). Joined in order they are the tested code.
- No family names, owner name, phone numbers or personal links in the code. Names come from the `family_members` sheet, the `ALIASES` sheet and the optional `PERSON_NAMES` property; the owner name from `OWNER_NAME` (or `DEADMAN_OWNER_NAME`); the decrypter links from `DECRYPTOR_URL_SHORT`, `DECRYPTOR_URL_PAGE`, `DECRYPTOR_URL_SCRIPT`.
- `setupEverything` creates any missing sheet (`expenses_ai`, `AI_PROPOSALS`, `MONEY_REVIEW_LOG`, `QUESTION_MAP`, `QUESTION_LOG`, an `LED_STATUS` starter) and never changes one that exists, and reports whether the tracker sheets are present.

**Tracker workbook (`template/`)** - empty copy of the working tracker, with the `_xlfn.` fix for `MINIFS` / `MAXIFS`, and `App` / `LED_STATUS` sheets added. See [docs/MF_TRACKER.md](docs/MF_TRACKER.md).

**Tracker scripts (`mf-tracker/`)** - unchanged from the versions you supplied; their own fixes are listed below.

## Fixes included from earlier versions

### Bot, v19.62 to v19.70

- Every AI-involved reply carries "Generated by AI · AI calls this month: n/cap".
- Failed acknowledgements are queued and retried (up to 20 items, 24 hours, 8 tries); a daily-briefing delivery ledger records who has received it; the watchdog retries once; owner alerts have a cooldown that starts only after an alert is really accepted.
- Dead-man's switch: release attempts are claimed so two runs cannot both send; retries continue past 30 failed attempts; state is saved before the claim is released.
- Money Review proposals change state atomically (pending to applying, rejected or expired), a stuck "applying" proposal is marked stale after 15 minutes, and timed-reminder runs are locked so a reminder is not sent twice.
- Debug mode ("log to sheet") no longer changes production state, and vault replies are withheld from the debug log.
- Decrypter link: short link, then page, then script link, each used only if it passes a check; the choice is remembered for an hour.
- The PIN can be a passphrase: 12 or more non-space characters, capitals matter.
- Unknown phone numbers get **no reply at all**. The only way in is the plain text `PIN <passphrase>`; wrong attempts lock the number for 30 minutes, 30 failures an hour disable all unlisted attempts, and the owner is alerted whenever an unlisted number opens a session. A PIN in an image caption does not open a session.

### Tracker scripts

- `AmfiNav.gs`: removed the duplicate `onOpen` (the menu is now added by `Triggers.gs`); rows with "N.A." or blank NAV are skipped instead of being stored as 0; dates are real dates in the sheet's own time zone; columns are located from the file's header; downloads are retried and a bad or small file never replaces the cache; the device-poll stamp (`App!A35`) is kept separate from the NAV-refresh stamp (`App!A36`).
- `NavRefresh.gs`: dates handled in the spreadsheet's time zone (no one-day-early shift); latest NAV honours the valuation date; "Feed scheme name" column added so each code can be checked; latest NAV from AMFI with mfapi as fallback and a status column saying which source was used.
- `NewRegimeTax.gs`: FY 2025-26 new-regime calculator with 87A rebate and marginal relief, surcharge caps and rounding (see its header for what is and is not covered).
- `Tax234C.gs`: TDS now netted after the instalment percentage, clause (iv) test includes other short-term gains, capital-gains grid columns corrected, rebate and marginal relief aligned with `NewRegimeTax.gs`, blank cells in input ranges no longer shift quarters. **Still FY 2025-26 only.**
- `Triggers.gs`: one `setupAll` that installs and checks every trigger, safe to run repeatedly.

## Known limits

- Everything is verified on a simulated environment and a spreadsheet recalculation, not against a live WhatsApp number.
- `Tax234C.gs` needs its dates and years updated for each financial year.
- Template message bodies cannot carry the "Generated by AI" text line (only free-text replies do).
