
/**
* SECURITY-HARDENED FAMILY FINANCE AUTOMATION — v20.41 (v19.98 logic, reorganised into numbered files; names and links moved to settings)
* Google Apps Script (V8). Timezone for all business logic: Asia/Kolkata.
*
* WhatsApp expense tracker + password-vault lookup (PIN gated) + AI intent fallback
* (Gemini -> Groq) + daily expense summary / retirement briefing (approved templates)
* + ESP32 LED status endpoint + full debug tooling (WhatsApp log-in-sheet mode).
*
* IMPORTANT:
* - Apps Script web-app events do not expose arbitrary HTTP headers.
* - WHATSAPP_WEBHOOK_SECRET is a compensating shared secret (?hook=...), not Meta's
*   cryptographic webhook signature.
* - Vault values and ciphertext must never be passed to an AI provider.
* - Keep the spreadsheet and Script Properties access restricted.
* - updateTimestamp() lives in another file of this project and is called by doGet
*   (after the ESP32 key check). If that function is absent the endpoint still works.
* - Recommended appsscript.json: "timeZone": "Asia/Kolkata", "runtimeVersion": "V8".
*
* REQUIRED SCRIPT PROPERTIES:
* SPREADSHEET_ID, WHITELIST_PHONES, WHATSAPP_WEBHOOK_SECRET, META_VERIFY_TOKEN,
* ESP32_API_KEY, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN,
* FINANCIAL_PIN_HASH (SHA-256 hash of a PIN or passphrase, at least 12 characters, no spaces)
*
* AI provider properties: GEMINI_API_KEY (preferred), GROQ_API_KEY (fallback), GROQ_MODEL (optional)
*
* Optional:
* META_GRAPH_VERSION, DRIVE_LINK_DECRYPTOR
* PERSON_NAMES (comma list of extra first names to recognise), OWNER_NAME (shown in the dead-man message; falls back to DEADMAN_OWNER_NAME)
* DECRYPTOR_URL_SHORT / DECRYPTOR_URL_PAGE / DECRYPTOR_URL_SCRIPT (https links to your encrypt/decrypt page; any may be empty)
* WHATSAPP_TEMPLATE_COMBINED_BRIEFING(+_LANGUAGE),
* WHATSAPP_TEMPLATE_SECURITY_ALERT(+_LANGUAGE)
*
* DEBUG / COST-SAVING PROPERTIES:
* WHATSAPP_DEBUG_TO_SHEET=1            route EVERY outbound message (and template) to sheet whatsapp_logs
* WHATSAPP_DEBUG_SEND_TEMPLATES_LIVE=1 (with debug mode) still send approved templates for real
*
* RENEWAL REMINDERS (optional): WHATSAPP_TEMPLATE_RENEWAL_REMINDER (+_LANGUAGE), 3 variables; RENEWAL_REMINDER_DAYS ("30,7,1").
* FAILURE ALERTS: use WHATSAPP_TEMPLATE_SECURITY_ALERT; optional FAILURE_ALERT_PHONE (default: dead-man owner phone).
* DAILY MESSAGE: sendDailyCombinedBriefing only (14 variables; WHATSAPP_TEMPLATE_COMBINED_BRIEFING + optional
* WHATSAPP_TEMPLATE_COMBINED_BRIEFING_LANGUAGE). Schedule once with installDailyCombinedBriefingTrigger().
*
* DEAD-MAN'S SWITCH (optional, silent, property-driven): DEADMAN_ENABLED=1, DEADMAN_OWNER_PHONE,
* WHATSAPP_TEMPLATE_DEADMAN_RELEASE (approved, no variables), DEADMAN_RELEASE_AFTER_DAYS (21), DEADMAN_RECIPIENTS
* (default: WHITELIST_PHONES minus owner), DEADMAN_MAX_PAUSE_DAYS (90), WHATSAPP_TEMPLATE_DEADMAN_CANCEL (optional).
* Any owner message resets the timer. Content for the family: sheet DEADMAN_RELEASE. Owner commands: PAUSE <days>, DEADMAN STATUS.
*
* EXPENSE_QUERY_AI_FALLBACK=0 disables the optional AI date planner used only for unparsed time phrases ("during Diwali").
*
* LOG RETENTION (days; all optional):
* WEBHOOK_LOG_RETENTION_DAYS (default 90), SECURITY_LOG_RETENTION_DAYS (365),
* DEBUG_LOG_RETENTION_DAYS (30), INTENT_LOG_RETENTION_DAYS (30)
*
* PROPERTY-DRIVEN DEBUG (no editor needed): set WHATSAPP_DEBUG_TO_SHEET=1 -> everything goes to whatsapp_logs and the
* reply trigger installs itself; set it to 0 (or delete it) -> real WhatsApp delivery and the trigger removes itself.
* In debug mode (whitelisted sender only) type in "Your Reply": DEBUG HEALTH | DEBUG ERRORS [hours] | DEBUG TESTS |
* DEBUG PRUNE | DEBUG HELP, or any normal message to simulate it.
* Optional editor-only extras: debugHealthCheck, debugRunAllTests, runLogRetentionNow, testSecurityAlert.
*/

/**
* =====================================================================================================
* DESIGN DECISIONS AND OWNER REQUIREMENTS (read this first if you are reviewing the script)
* =====================================================================================================
* This script is a private WhatsApp family-finance bot used by one family since v1 (now v19.98). The owner (the
* family admin) is the product owner; the points below are requirements he stated or choices made with him, so a
* reviewer can tell a DELIBERATE behaviour from a bug. Version tags (v19.xx) in comments below show when each
* rule appeared. Names of family members live in the family_members sheet, never in code (the shareable package
* has them removed; the real-name file still has a few in older regexes).
*
* 1. WHO MAY TALK TO THE BOT
*  - Only phones in WHITELIST_PHONES (or a phone that sent a correct PIN) get answers. Any other number is IGNORED
*    SILENTLY: no reply, no AI call (log type GATE_IGNORED_UNAUTHORIZED, logging is capped so a spammer cannot fill the sheet). Reason: spam numbers kept
*    messaging the number; the owner did not want any reply or cost for them.
*  - The webhook URL needs the shared ?hook= secret; wrong/missing -> WEBHOOK_REJECTED, nothing processed.
*
* 2. PIN AND VAULT (stored passwords / IDs / policy numbers)
*  - A lookup needs the PIN. After a correct PIN, ONE lookup is allowed (cache key VAULT_ONCE_*, about 5 minutes);
*    the next lookup asks for the PIN again. This is intentional ("fresh PIN per lookup").
*  - 5 wrong PINs lock that phone for 30 minutes (CFG.MAX_PIN_FAILURES / PIN_LOCK_SECONDS). The lock also applies to
*    whitelisted phones; everyday expense logging is not blocked by it.
*  - The owner asked that nobody can reach the vault "by talking the AI into it". So: vault routing is decided by
*    RULES first; vault values and ciphertext are never sent to any AI provider; and an unknown number cannot get to
*    the AI at all (point 1). Review any change here with that goal in mind.
*  - A PIN typed inside ordinary text ("my pin is ...", "PIN: ...", a word that hashes to the PIN) is detected by
*    pinLeakedInText_: the message is not processed, not saved, not logged and not sent to the AI. The log shows
*    "PIN ************". Only the bare command "PIN <value>" is accepted as a PIN.
*  - Note text saved with the notes feature is never written to the log ("[note: content not logged]").
*  - An encrypted vault record (v1$salt$iv$cipher) or the bot's own "Family vault results" reply pasted back into the chat is
*    refused anywhere in the text (looksLikeEncryptedVaultRecord_): not saved as an expense or note, not sent to the AI, redacted in
*    logs. The bot's own "Expense recorded" / "Reminder Rn set" replies pasted back are also not saved again (real case, v19.84).
*
* 3. WHAT IS WRITTEN TO LOGS (explicit owner decision)
*  - Phone numbers in LOG sheets (WebhookLogs, SecurityEvents, ...) are written IN FULL as "+<digits>" (logPhone_). The
*    owner wants to see exactly who messaged; the ONLY thing hidden in logs is the PIN.
*  - maskPhone_ (last 4 digits only) is used ONLY for DATA columns that act as keys (expense rows, reminder owner).
*  - API keys / tokens that Apps Script puts in fetch error text (the Gemini key travels in the URL) are scrubbed
*    by scrubSecrets_ before they reach logs, security events or owner alerts.
*
* 4. EXPENSES
*  - Rules first, AI only for ambiguity. A message with one amount and one recognisable category is saved by rules
*    (deterministicSingleExpense_) with no AI call. Anything the rules are unsure about goes to the AI.
*  - Anything the AI read is saved FLAGGED ("needs review", AI_CONFIRM_WRITES=1 by default) and the sender can reply
*    yes / no to the newest one within 24 hours (handleAiReviewReply_).
*  - Deliberately NOT guessed (sent to the AI/flagged path instead of saved as plain spend): refund, reversal,
*    cashback, "not", "wrong", budget, "will pay", pending, a leading minus or a minus before a number ("-500"),
*    an unreadable date word ("last friday", "3rd"), or two different day words in one message.
*  - "Anything the AI read" means exactly that: even if a rule had recognised the message as an expense but the quick parser refused it
*    ("Spent 500 last Friday"), the AI-extracted result is flagged and asks yes/no. If the AI says a refused message ("Not paid rent",
*    "Budget for groceries") is not an expense, that is respected.
*  - A vault record picked from a numbered list is re-found by its RecordID (expectId), not by sheet row, so sorting the sheet cannot
*    change which record is returned.
*  - EXPENSE_DELETE_ALLOWED defaults to 0: nobody can delete an expense through WhatsApp. Rows can still be removed
*    by hand in the sheet. Set it to 1 only if the owner wants WhatsApp deletion.
*  - "pan" is ambiguous: "Frying pan 450" is a Home expense, "PAN card fee 450" is Tax, but "<name> PAN number" or "my
*    pan card number" is a vault lookup (isPanExpenseContext_ and the vault classifier).
*  - Hinglish wording (kharch, kharida, doodh, sabzi, dawai, bijli bill, aaj, maine ...) is normalised locally by
*    normalizeExpenseIntentText_ for ROUTING ONLY; the original text is what is stored and shown.
*  - Words the AI categorised that the rules did not know: the bot asks on WhatsApp "Should I remember this word?
*    YES / NO" (valid 10 minutes, handleExpenseAliasConfirmation_). YES activates the alias in expense_alias; anything
*    else cancels and is processed as a normal message. This question is asked ONLY after AI categorisation. It was
*    deliberately NOT added after ordinary rule-based saves (it guessed wrong aliases such as "insurance").
*
* 5. REMINDERS
*  - Repeat types: ONCE, DAILY, WEEKDAYS, WEEKLY, MONTHLY, MONTH_END, QUARTERLY, YEARLY. ("every day" was refused in
*    older versions; it is supported since v19.84.)
*  - Each reminder is sent once per occurrence (dedupe key id|date|threshold|person). A timed reminder is never sent
*    before its time, even if the 15-minute trigger is missing (daily fallback after the time has passed).
*  - Saving reminders happens under a lock so two timed reminders arriving together cannot create two Time columns.
*  - An impossible time ("at 25:00") is rejected, never saved as part of the reminder text.
*
* 6. OUTBOUND MESSAGES AND META TEMPLATES
*  - Messages the bot starts (daily briefing, weekly money review, renewal reminders, alerts) must use APPROVED Meta
*    templates. If a template is deleted or not approved in the same language, Meta returns HTTP 404 / error 132001
*    and nothing is delivered (this really happened with weekly_expense_review: the template was deleted in Meta).
*    The code logs it and alerts the owner; it cannot fix it. Fix = recreate/approve the template in Meta.
*  - Weekly review: WHATSAPP_TEMPLATE_WEEKLY_REVIEW (+ _LANGUAGE, default 'en'). diagnoseWeeklyTemplate() shows what
*    Meta says about it. The wording must be neutral (no marketing text), or Meta re-categorises/rejects it.
*
* 7. ESP32 LED ENDPOINT (doGet)
*  - The LED cells sometimes fail to read ("Invalid health value"). The endpoint retries, serves the LAST GOOD value
*    and logs LED_STALE_SERVED, but only for LED_STALE_MAX_MINUTES (default 120, range 5-1440). After that it stops
*    serving the old value (so the device can never show a stale "all fine" for hours) and alerts the owner once
*    (LED_STALE_EXPIRED).
*
* 8. BACKUPS AND DATA SAFETY
*  - runDailyExpenseBackup copies the expenses sheet (BACKUP_SHEETS, default expenses_ai) to a Drive spreadsheet each
*    day, keeps BACKUP_KEEP_DAYS (default 90, 0 = keep all) and trashes older copies. installExpenseBackupTrigger
*    sets it up; runExpenseBackupNow / listExpenseBackups are for manual use.
*  - A webhook that carries several messages processes ALL of them (older versions only handled the first).
*  - sanitizeSheetText_ neutralises a leading = + - @ in text written to sheets so a message cannot inject a
*    spreadsheet formula. Use it for any new user-text column.
*
* 9. TESTS (permanent, run from the editor)
*  - debugRunAllTests() runs every local test; debugRunExhaustiveTests() runs the exhaustive suite (groups exh*, 529 checks in
*    v19.85). RULE: every fix adds its test to this file in the same change (see TEST-MAINTENANCE RULE above exhCheck_). They change no sheets and call no APIs. RUN THEM BEFORE EVERY DEPLOY. When a real bug is found, add its
*    message to the matching exh group so it can never return. The old 88-script harness from earlier versions was
*    lost; these tests replace it for pure logic, but they do NOT test live WhatsApp/Meta/Gemini/Sheets behaviour.
*
* 10. KNOWN LIMITS (accepted, not bugs to "fix" silently)
*  - "how much is 450 in dollars" is read as an expense question (harmless: it only reports totals).
*  - A bare "pan 450" is treated as the kitchen item (Home).
*  - Webhook authentication is a shared URL secret, not Meta's signature (Apps Script cannot read headers).
*  - Money Review category approval writes cells one by one (a failure half-way could leave a partial change), and a recategorised
*    expense follows the new category's default recurrence unless set explicitly. Accepted for a three-person deployment.
*  - The alias YES/NO flow writes to sheets, so it is covered by hand-testing, not by the pure test suite.
*  - Version rollback: keep the previous script version; re-deploy it as the web-app version if anything misbehaves.
* =====================================================================================================
*/

const IST_TZ_ = 'Asia/Kolkata';

const CFG = Object.freeze({
LED_SHEET: 'LED_STATUS',
LED_RANGE: 'B20:B28',
EXPENSE_SHEET: 'expenses_ai',
LOG_SHEET: 'SecurityEvents',
WEBHOOK_LOG_SHEET: 'WebhookLogs',
DEBUG_SHEET: 'whatsapp_logs',
SESSION_SECONDS: 120,
MIN_PIN_DIGITS: 12, // v19.67: now the minimum length of the PIN / passphrase (letters, digits and symbols allowed, no spaces)
MAX_PIN_FAILURES: 5,
PIN_LOCK_SECONDS: 1800,
MAX_POST_BYTES: 100000,
ALERT_COOLDOWN_SECONDS: 300,
MAX_ALERTS_PER_HOUR: 8,
MAX_MESSAGE_CHARS: 3000,
MAX_EXPENSES_PER_MESSAGE: 10,
INFLIGHT_SECONDS: 120,
DEDUPE_SECONDS: 21600
});

const VAULT_HEADERS = Object.freeze([
'RecordID',
'RecordCategory',
'RecordDetails',
'Person',
'Provider',
'AccountLabel',
'RecordValue',
'Encrypted',
'Unit',
'Relationship',
'Status'
]);

function props_() {
return PropertiesService.getScriptProperties();
}

function prop_(name, required) {
const v = propsAll_()[name];
if (required && (!v || !String(v).trim())) {
throw new Error('Missing Script Property: ' + name);
}
return v || '';
}

function now_() {
return new Date();
}

/* ---- Names are data, not code (v20) -------------------------------------------------------
   Everyone the bot should recognise in a message comes from: the family_members sheet (Name + Aliases),
   the PERSON rows of the ALIASES sheet (or old VAULT_ALIASES), and the optional script property PERSON_NAMES
   (comma list, e.g. "Name One,Name Two"). Nothing about a family is written in the code. */
let PERSON_NAMES_MEMO_ = null;
function personNameMap_() {
if (PERSON_NAMES_MEMO_ && Date.now() - PERSON_NAMES_MEMO_.at < 10000) return PERSON_NAMES_MEMO_.map;
const map = {};
const ok = function(w) { return /^[a-z][a-z' .-]{0,30}$/.test(w) && w !== 'family' && w !== 'my' && w !== 'our'; };
const put = function(word, canon, force) { const w = String(word || '').trim().toLowerCase(); const c = String(canon || '').trim(); if (ok(w) && c && (force || !map[w])) map[w] = c; };
try { String(prop_('PERSON_NAMES', false) || '').split(',').forEach(function(n) { const t = n.trim(); put(t, t.charAt(0).toUpperCase() + t.slice(1)); }); } catch (caught_) { /* optional */ }
try { personAliasRows_(spreadsheet_(), false).forEach(function(r) { put(r[1], r[0], true); put(r[0], r[0], true); }); } catch (caught_) { /* optional */ }
try { familyMembers_(spreadsheet_()).forEach(function(m) { put(m.name, m.name, true); m.aliases.forEach(function(a) { put(a, m.name, true); }); }); } catch (caught_) { /* optional */ }
PERSON_NAMES_MEMO_ = {at: Date.now(), map: map};
return map;
}
function knownPersonNames_() { return Object.keys(personNameMap_()); }
/** Regex alternation of the known names (longest first, escaped); never matches anything when no names are set up. */
function personNameRegexSource_() {
const n = knownPersonNames_().sort(function(a, b) { return b.length - a.length; }).map(function(x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
return n.length ? n.join('|') : '(?!)';
}
function hasPersonName_(t) { return new RegExp('\\b(?:' + personNameRegexSource_() + ')\\b').test(String(t || '').toLowerCase()); }
/** Canonical name of the first known person written in the text, or ''. */
function canonicalPersonFromText_(t) {
const map = personNameMap_();
const text = String(t || '').toLowerCase();
let best = '', at = 1e9;
Object.keys(map).forEach(function(w) {
const m = new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').exec(text);
if (m && (m.index < at || (m.index === at && w.length > best.length))) { at = m.index; best = w; }
});
return best ? map[best] : '';
}
/** Who "left" the information in the dead-man message: script property OWNER_NAME, else DEADMAN_OWNER_NAME. */
function ownerDisplayName_() {
let n = '';
try { n = String(prop_('OWNER_NAME', false) || prop_('DEADMAN_OWNER_NAME', false) || '').trim(); } catch (caught_) { /* optional */ }
return n || 'the account owner';
}

function cleanPhone_(s) {
return String(s || '').replace(/\D/g, '');
}

function json_(obj) {
return ContentService.createTextOutput(JSON.stringify(obj))
.setMimeType(ContentService.MimeType.JSON);
}

function text_(s) {
return ContentService.createTextOutput(String(s))
.setMimeType(ContentService.MimeType.TEXT);
}

function safeEq_(a, b) {
// v19.71: compare fixed-length SHA-256 digests so the length of a secret is not revealed by an early return
const ha = sha256Hex_(String(a || '')), hb = sha256Hex_(String(b || ''));
let result = String(a || '').length === String(b || '').length ? 0 : 1;
for (let i = 0; i < ha.length; i++) {
result |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
}
return result === 0;
}


/* ========================================================================== */
/* RUNTIME HELPERS — memoised per execution to cut Apps Script service calls   */
/* ========================================================================== */

let PROPS_MEMO_ = null;
let SS_MEMO_ = null;
let ALLOWLIST_MEMO_ = null;
let DEBUG_SHEET_READY_ = false;
// True once this execution has made an AI call (reset per WhatsApp message). Used to label AI-handled replies.
let AI_USED_THIS_REQUEST_ = false;
let INBOUND_MEDIA_ = null;      // image/document of the message being handled (set by doPost)
let REPLY_TO_ID_ = '';          // wamid of the message the user swiped-to-reply on (WhatsApp context.id)
let VAULT_VALUE_REPLY_ = false; // v19.63: true only while a message that carries vault values is being sent
let LAST_OUTBOUND_WAMID_ = '';  // wamid of the last text message we sent

function propsAll_() {
if (!PROPS_MEMO_) PROPS_MEMO_ = props_().getProperties();
return PROPS_MEMO_;
}

function resetRuntimeMemo_() {
ALIAS_TABLE_MEMO_ = null;
VAULT_KEYWORD_CACHE_ = null;
PROPS_MEMO_ = null;
SS_MEMO_ = null;
ALLOWLIST_MEMO_ = null;
DEBUG_SHEET_READY_ = false;
ALIASES_MEMO_ = null;
ALIAS_PAIRS_MEMO_ = null;
}

function isDebugToSheet_() {
return String(prop_('WHATSAPP_DEBUG_TO_SHEET', false) || '').trim() === '1';
}

/** v19.76: nothing can remove an expense row through WhatsApp unless the owner sets EXPENSE_DELETE_ALLOWED=1. Rows can still be removed by hand in the sheet. */
function expenseDeleteAllowed_() { return String(prop_('EXPENSE_DELETE_ALLOWED', false) || '0').trim() === '1'; }

function retentionDays_(propName, fallback) {
const n = Number(prop_(propName, false));
return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

/** Prevents spreadsheet formula injection from user-controlled text. */
function sanitizeSheetText_(value) {
const s = String(value == null ? '' : value);
return /^(?:[\t\r]|[\s\u200B\uFEFF]*[=+\-@])/.test(s) ? "'" + s : s; // v19.92: also when spaces (or a zero-width character) come before the = + - @
}

/* ---- ISO-date (yyyy-MM-dd) arithmetic: independent of the script timezone ---- */

const MONTH_NAMES_LONG_ = Object.freeze(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);

function pad2_(n) { return ('0' + n).slice(-2); }

function todayIst_() {
return Utilities.formatDate(now_(), IST_TZ_, 'yyyy-MM-dd');
}

function isoToUtcMs_(iso) {
const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
}

function utcMsToIso_(ms) {
const d = new Date(ms);
return d.getUTCFullYear() + '-' + pad2_(d.getUTCMonth() + 1) + '-' + pad2_(d.getUTCDate());
}

function isoAddDays_(iso, n) { return utcMsToIso_(isoToUtcMs_(iso) + n * 86400000); }

function isoMonthStart_(iso) { return String(iso).slice(0, 7) + '-01'; }

/** First day of the month that is n months away from the month of iso. */
function isoAddMonths_(iso, n) {
const y = Number(String(iso).slice(0, 4));
const m = Number(String(iso).slice(5, 7)) - 1 + n;
return utcMsToIso_(Date.UTC(y, m, 1));
}

function isoMonthEnd_(iso) { return isoAddDays_(isoAddMonths_(iso, 1), -1); }

/** 0 = Sunday ... 6 = Saturday */
function isoDayOfWeek_(iso) { return new Date(isoToUtcMs_(iso)).getUTCDay(); }

/** Parses yyyy-m-d or dd/mm/yyyy (India) into a validated ISO date, else ''. */
function parseLooseDate_(value) {
const s = String(value || '').trim();
let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
if (m) return normalizeExpenseDate_(m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]));
m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
if (m) return normalizeExpenseDate_(m[3] + '-' + pad2_(m[2]) + '-' + pad2_(m[1]));
return '';
}

/** Converts a sheet cell (Date or text) to a validated ISO date, else ''. */
function cellToIsoDate_(value) {
const raw = value instanceof Date
? Utilities.formatDate(value, IST_TZ_, 'yyyy-MM-dd')
: String(value || '').trim().slice(0, 10);
return normalizeExpenseDate_(raw);
}

/* ---- Generic age-based pruning for append-only log sheets ---- */

function pruneSheetByAge_(sh, timestampHeader, keepDays) {
if (!sh || sh.getLastRow() < 2) return 0;
const lastRow = sh.getLastRow();
const headers = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getDisplayValues()[0].map(function(h) { return String(h || '').trim(); });
let c = headers.indexOf(timestampHeader);
if (c < 0) c = 0;
const vals = sh.getRange(2, c + 1, lastRow - 1, 1).getValues();
const cutoff = now_().getTime() - keepDays * 86400000;
let n = 0;
while (n < vals.length) {
const v = vals[n][0];
const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
if (Number.isFinite(t) && t < cutoff) n++; else break;
}
if (n > 0) {
// A sheet cannot lose every non-frozen row; keep one spare row available.
if (sh.getMaxRows() <= n + 1) sh.insertRowsAfter(sh.getMaxRows(), 1);
sh.deleteRows(2, n);
}
return n;
}

/* INTENT ROUTING SHEETS — added without changing existing expense/vault schemas. */
const INTENT_EXAMPLES_SHEET_ = 'Intent_Examples';
const INTENT_TEST_LOG_SHEET_ = 'Intent_Test_Log';
const INTENT_CONFIG_SHEET_ = 'Intent_Config';
/** The version of THIS file. Bump it (and the header line 3) on EVERY change, however small. Shown by debugDeviceStatus() and by the test run, so you can see which version is pasted in Apps Script. */
const BOT_VERSION_ = 'v19.98';
const INTENT_CLASSIFIER_VERSION_ = 'intent-router-1.0';

function sha256Hex_(s) {
return Utilities.computeDigest(
Utilities.DigestAlgorithm.SHA_256,
String(s),
Utilities.Charset.UTF_8
).map(function(b) {
return ('0' + ((b + 256) % 256).toString(16)).slice(-2);
}).join('');
}

function allowlist_() {
if (!ALLOWLIST_MEMO_) {
ALLOWLIST_MEMO_ = Array.from(new Set(prop_('WHITELIST_PHONES', true)
.split(/[;,\s]+/)
.map(cleanPhone_)
.filter(Boolean)));
}
return ALLOWLIST_MEMO_;
}

function isAllowedPhone_(phone) {
return allowlist_().indexOf(cleanPhone_(phone)) !== -1;
}

/** Whitelisted senders bypass PIN; other senders need a live PIN session. */
function isAuthenticatedSender_(sender, cache) {
if (isAllowedPhone_(sender)) return true;
const senderHash = sha256Hex_(sender).slice(0, 32);
return !cache.get('PIN_LOCK_' + senderHash) &&
cache.get('AUTH_' + senderHash) === '1';
}

function spreadsheet_() {
if (!SS_MEMO_) SS_MEMO_ = SpreadsheetApp.openById(prop_('SPREADSHEET_ID', true));
return SS_MEMO_;
}

