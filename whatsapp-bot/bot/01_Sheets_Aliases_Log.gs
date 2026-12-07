/* ========================================================================== */
/* v19.58 ALIASES SHEET: one sheet for the word-lookup tables.                  */
/*   Columns: Type | Word | Meaning | Detail | Active | Notes                   */
/*   PERSON   Word = alias typed by people, Meaning = person as stored in vault */
/*   KEYWORD  Word = keyword, Meaning = vault Category, Detail = vault Details  */
/*   EXPENSE  Word = spending word, Meaning = expense Category, Active = YES/NO/PENDING */
/* When the ALIASES sheet exists it is the only source; otherwise the old       */
/* VAULT_ALIASES / VAULT_KEYWORDS / expense_alias sheets are used exactly as before. */
/* (The one-time merge functions have been removed: the merge is done.)        */
/* ========================================================================== */
const ALIASES_SHEET_ = 'ALIASES';
const ALIASES_HEADERS_ = ['Type', 'Word', 'Meaning', 'Detail', 'Active', 'Notes'];
const ALIAS_TYPES_ = ['PERSON', 'KEYWORD', 'EXPENSE', 'IGNORE'];
let ALIAS_TABLE_MEMO_ = null;

function aliasesSheet_(ss) {
try { return ss ? ss.getSheetByName(ALIASES_SHEET_) : null; } catch (e) { return null; }
}
function aliasInactive_(active) { return /^(NO|N|FALSE|0|OFF|PENDING|SUGGESTED)$/i.test(String(active || '').trim()); }

/** All ALIASES rows as objects, or null when the sheet does not exist (legacy mode). */
function readAliasTable_(ss) {
const sh = aliasesSheet_(ss);
if (!sh) return null;
if (ALIAS_TABLE_MEMO_ && ALIAS_TABLE_MEMO_.sh === sh) return ALIAS_TABLE_MEMO_.rows;
let rows = [];
if (sh.getLastRow() >= 2) {
rows = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getDisplayValues().map(function(r, i) {
return {type: String(r[0] || '').trim().toUpperCase(), word: String(r[1] || '').trim(), meaning: String(r[2] || '').trim(), detail: String(r[3] || '').trim(), active: String(r[4] || '').trim(), notes: String(r[5] || '').trim(), row: i + 2};
}).filter(function(r) { return r.type && r.word; });
}
ALIAS_TABLE_MEMO_ = {sh: sh, rows: rows};
return rows;
}

/** [[canonicalPerson, alias], ...]. strict=true keeps the old VAULT_ALIASES header errors. */
function personAliasRows_(ss, strict) {
const table = readAliasTable_(ss);
if (table) return table.filter(function(r) { return r.type === 'PERSON' && r.meaning && !aliasInactive_(r.active); }).map(function(r) { return [r.meaning, r.word]; });
const sh = ss.getSheetByName('VAULT_ALIASES') || ss.getSheetByName('vault_aliases');
if (!sh || sh.getLastRow() < 2) return [];
if (sh.getLastColumn() < 2) { if (strict) throw new Error('VAULT_ALIASES must have two columns.'); return []; }
const headers = sh.getRange(1, 1, 1, 2).getDisplayValues()[0].map(normalizeVaultText_);
if (headers[0] !== 'canonicalperson' || headers[1] !== 'alias') { if (strict) throw new Error('VAULT_ALIASES headers must be CanonicalPerson and Alias.'); return []; }
return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues();
}

/** Expense alias rows in the old 4-column shape [alias, category, active, notes]. Seeds defaults when empty. */
function expenseAliasRowsForRead_(ss) {
const table = readAliasTable_(ss);
if (table) {
let rows = table.filter(function(r) { return r.type === 'EXPENSE'; });
if (!rows.length) {
const sh = aliasesSheet_(ss);
const d = defaultExpenseAliases_();
const seed = Object.keys(d).map(function(k) { return ['EXPENSE', k, d[k], '', 'YES', '']; });
if (seed.length) sh.getRange(sh.getLastRow() + 1, 1, seed.length, 6).setValues(seed);
ALIAS_TABLE_MEMO_ = null;
rows = (readAliasTable_(ss) || []).filter(function(r) { return r.type === 'EXPENSE'; });
}
return rows.map(function(r) { return [r.word, r.meaning, r.active, r.notes]; });
}
const sh = ensureExpenseAliasSheet_(ss);
return sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, 4).getDisplayValues() : [];
}

function appendExpenseAliasRow_(ss, row) {
const sh = aliasesSheet_(ss);
if (sh) { sh.appendRow(['EXPENSE', row[0], row[1], '', row[2], row[3]]); ALIAS_TABLE_MEMO_ = null; return; }
ensureExpenseAliasSheet_(ss).appendRow(row);
}

function applyAliasesValidation_(sh) {
try {
sh.getRange(2, 1, 3000, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(ALIAS_TYPES_.slice(), true).setAllowInvalid(false).build());
sh.getRange(2, 5, 3000, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['YES', 'NO', 'PENDING'], true).setAllowInvalid(true).build());
sh.setFrozenRows(1);
} catch (_) { /* dropdowns are a convenience only */ }
}

/** Run once from the editor. Copies VAULT_ALIASES, VAULT_KEYWORDS and expense_alias into ALIASES. Deletes nothing; safe to run again (no duplicates). */

/** Creates an empty ALIASES sheet with headers and dropdowns (fresh installs). */
function setupAliasesSheet() {
const ss = spreadsheet_();
let sh = ss.getSheetByName(ALIASES_SHEET_);
if (!sh) sh = ss.insertSheet(ALIASES_SHEET_);
if (sh.getLastRow() < 1) sh.appendRow(ALIASES_HEADERS_);
applyAliasesValidation_(sh);
ALIAS_TABLE_MEMO_ = null;
return 'ALIASES ready.';
}

/* ========================================================================== */
/* v19.58 ACTIVITY_LOG: WebhookLogs + Intent_Test_Log in one sheet (Kind column). */
/* When ACTIVITY_LOG exists it receives all of those rows; otherwise the old     */
/* sheets are used exactly as before. whatsapp_logs (interactive debug console)  */
/* and SecurityEvents are separate on purpose.                                   */
/* ========================================================================== */
const ACTIVITY_SHEET_ = 'ACTIVITY_LOG';
const ACTIVITY_HEADERS_ = Object.freeze(['Timestamp', 'Kind', 'Sender Number', 'Event', 'Context', 'Details', 'Message Type', 'Message Received', 'Error Type', 'Error Message', 'Stack Trace', 'Message ID', 'Message ID Hash', 'Sender Masked', 'LogID', 'MessageReference', 'SafeMessageText', 'PredictedIntent', 'FinalIntent', 'Outcome', 'ReviewStatus', 'ClassifierVersion', 'ReviewNotes']);
const ACTIVITY_KINDS_ = ['WEBHOOK', 'INTENT'];

function activityLogOn_(ss) {
const cache = CacheService.getScriptCache();
try { const c = cache.get('LOGMODE_V1'); if (c) return c === 'A'; } catch (_) { /* fall through */ }
let on = false;
try { on = !!ss.getSheetByName(ACTIVITY_SHEET_); } catch (_) { on = false; }
try { cache.put('LOGMODE_V1', on ? 'A' : 'L', 3600); } catch (_) { /* ignore */ }
return on;
}

function ensureActivitySheet_(ss) {
let sh = ss.getSheetByName(ACTIVITY_SHEET_);
if (!sh) sh = ss.insertSheet(ACTIVITY_SHEET_);
if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, ACTIVITY_HEADERS_.length).setValues([ACTIVITY_HEADERS_.slice()]);
return sh;
}

/** Append one object (keys = ACTIVITY_HEADERS_ names) to ACTIVITY_LOG. */
function appendActivityRow_(ss, obj) {
const sh = ensureActivitySheet_(ss);
const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(function(h) { return String(h || '').trim(); });
sh.appendRow(headers.map(function(h) { return obj[h] == null ? '' : obj[h]; }));
}

function applyActivityValidation_(sh) {
try {
sh.getRange(2, 2, 20000, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(ACTIVITY_KINDS_.slice(), true).setAllowInvalid(true).build());
sh.setFrozenRows(1);
} catch (_) { /* convenience only */ }
}

/** Kind-aware retention: WEBHOOK rows (default 90 days) and INTENT rows (default 30 days) share one sheet. */
function pruneActivityLog_(sh) {
if (!sh || sh.getLastRow() < 2) return 0;
const last = sh.getLastRow();
const headers = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getDisplayValues()[0].map(function(h) { return String(h || '').trim(); });
const tsI = Math.max(0, headers.indexOf('Timestamp')), kindI = headers.indexOf('Kind');
const vals = sh.getRange(2, 1, last - 1, headers.length).getValues();
const keep = {WEBHOOK: retentionDays_('WEBHOOK_LOG_RETENTION_DAYS', 90), INTENT: retentionDays_('INTENT_LOG_RETENTION_DAYS', 30)};
const now = now_().getTime();
const expired = [];
vals.forEach(function(r, i) {
const kind = String(kindI >= 0 ? r[kindI] : '').trim().toUpperCase() || 'WEBHOOK';
const days = keep[kind] != null ? keep[kind] : keep.WEBHOOK;
const v = r[tsI], t = v instanceof Date ? v.getTime() : Date.parse(String(v));
if (Number.isFinite(t) && t < now - days * 86400000) expired.push(i + 2);
});
// delete contiguous runs from the bottom so row numbers stay valid
let n = 0, end = expired.length - 1;
while (end >= 0) {
let start = end;
while (start > 0 && expired[start - 1] === expired[start] - 1) start--;
const count = expired[end] - expired[start] + 1;
if (sh.getMaxRows() <= count + 1) sh.insertRowsAfter(sh.getMaxRows(), 1);
sh.deleteRows(expired[start], count);
n += count; end = start - 1;
}
return n;
}

/** Run once from the editor. Copies WebhookLogs and Intent_Test_Log into ACTIVITY_LOG (Kind = WEBHOOK / INTENT), oldest first. Deletes nothing. */

function getOrCreateSheet_(ss, name, headers) {
let sh = ss.getSheetByName(name);
if (!sh) sh = ss.insertSheet(name);

if (sh.getLastRow() === 0 && headers && headers.length) {
sh.appendRow(headers);
}
return sh;
}

/** updateTimestamp() is defined in another file of this project; never let it break doGet. */
function runUpdateTimestamp_() {
try {
if (typeof updateTimestamp === 'function') updateTimestamp();
} catch (err) {
console.warn('updateTimestamp() failed: ' + String(err && err.message || err));
}
}

/**
* v19.82: reads LED_STATUS!B20:B28 as "health|s1|...|s8". The cells are formulas, and right after updateTimestamp() they can be
* momentarily an error or "Loading...". So: flush, read up to 3 times (1 second apart), and if every read is bad serve the last good
* line (kept 6 hours) instead of sending the device ERROR. Only when there is nothing good to serve does it throw as before.
*/
function ledParseLine_(values) {
const health = Number(values[0]);
if (values[0] === '' || values[0] === null || !Number.isFinite(health)) throw new Error('Invalid health value');
const statuses = values.slice(1).map(function(v) {
const n = Number(v);
if (v === '' || v === null || !Number.isFinite(n)) throw new Error('Invalid LED status');
return Math.max(0, Math.min(2, Math.round(n)));
});
if (statuses.length !== 8) throw new Error('Expected eight LED status values');
return [Math.max(0, Math.min(100, Math.round(health)))].concat(statuses).join('|');
}

/**
* v19.85 LED RED ALERT (owner request: "tell me on WhatsApp when an indicator turns red").
* PURE helper (tested in testExhLedAlerts_). `alerted` = 8 digits remembered from the last poll ('' = first run), `line` = the
* "health|s1..s8" line being served. Returns {fire: [indexes newly RED], next: new 8-digit memory}.
* Rules: first run only learns the state (no burst of alerts for things already red); an indicator alerts when it is RED and
* was not RED at the last poll; the memory for an index only moves to RED after its alert was really sent (the caller passes
* sent[i]), so a rate-limited or failed send is retried on the next poll; going back to green/orange re-arms it.
*/
function ledRedAlertPlan_(alerted, line, sent) {
const parts = String(line || '').split('|');
if (parts.length !== 9) return {fire: [], next: String(alerted || '')};
const cur = parts.slice(1).map(function(v) { return Number(v); });
if (cur.some(function(n) { return n !== 0 && n !== 1 && n !== 2; })) return {fire: [], next: String(alerted || '')};
const prev = /^[012]{8}$/.test(String(alerted || '')) ? String(alerted).split('').map(Number) : null;
if (!prev) return {fire: [], next: cur.join('')};
const fire = [], next = [];
for (let i = 0; i < 8; i++) {
if (cur[i] === 2 && prev[i] !== 2) {
fire.push(i);
next.push(sent && sent[i] ? 2 : prev[i]);
} else next.push(cur[i]);
}
return {fire: fire, next: next.join('')};
}

/** Names for the eight LEDs in the alert text. Optional Script Property LED_LABELS = "Spending,Debt,..." (8 comma separated). */
function ledLabels_() {
const raw = String(prop_('LED_LABELS', false) || '').split(',').map(function(s) { return s.trim(); });
const out = [];
for (let i = 0; i < 8; i++) out.push(raw[i] || ('Indicator ' + (i + 1)));
return out;
}

/** Called after a good LED read. Never throws; a failure here must never break the ESP32 response. */
function ledRedAlerts_(line) {
try {
const p = props_();
const plan = ledRedAlertPlan_(p.getProperty('LED_ALERTED'), line, null);
const labels = ledLabels_(), sent = {};
plan.fire.forEach(function(i) {
sent[i] = alertOwnerFailure_('LED_RED_' + (i + 1), labels[i] + ' turned RED. Health score ' + String(line).split('|')[0] + '.');
});
const fin = ledRedAlertPlan_(p.getProperty('LED_ALERTED'), line, sent);
if (fin.next !== String(p.getProperty('LED_ALERTED') || '')) { p.setProperty('LED_ALERTED', fin.next); PROPS_MEMO_ = null; }
} catch (caught_) { logCatch_('ledRedAlerts_', caught_); }
}

function ledStaleMaxMinutes_() {
const n = Number(String(prop_('LED_STALE_MAX_MINUTES', false) || '').trim());
return Number.isFinite(n) && n >= 5 ? Math.min(1440, Math.round(n)) : 120;
}

function ledReadLine_(sh) {
let lastErr = null;
const cache = CacheService.getScriptCache();
for (let attempt = 0; attempt < 3; attempt++) {
try {
if (attempt > 0) Utilities.sleep(1000);
try { SpreadsheetApp.flush(); } catch (caught_) { logCatch_('ledFlush', caught_); }
const line = ledParseLine_(sh.getRange(CFG.LED_RANGE).getValues().flat());
try { cache.put('LED_LAST_GOOD', Date.now() + '|' + line, 21600); } catch (caught_) { logCatch_('ledCacheSave', caught_); }
return line;
} catch (err) { lastErr = err; }
}
let saved = null;
try { saved = cache.get('LED_LAST_GOOD'); } catch (caught_) { logCatch_('ledCacheRead', caught_); }
const cut = saved ? saved.indexOf('|') : -1;
const ageMin = cut > 0 ? (Date.now() - Number(saved.slice(0, cut))) / 60000 : Infinity;
const why = String(lastErr && lastErr.message || lastErr);
if (cut > 0 && ageMin <= ledStaleMaxMinutes_()) {
let quiet = false;
try { quiet = !!cache.get('LED_STALE_LOGGED'); if (!quiet) cache.put('LED_STALE_LOGGED', '1', 900); } catch (caught_) { logCatch_('ledStaleLog', caught_); }
if (!quiet) appendWebhookLog_('LED_STALE_SERVED', 'LED cells not readable; served last good values (' + Math.round(ageMin) + ' min old, limit ' + ledStaleMaxMinutes_() + ')', why, 'system', '', null);
return saved.slice(cut + 1);
}
if (cut > 0) { try { alertOwnerFailure_('LED_STALE_EXPIRED', 'LED values unreadable for over ' + ledStaleMaxMinutes_() + ' minutes (' + why.slice(0, 80) + '). Check LED_STATUS B20:B28.'); } catch (caught_) { logCatch_('ledStaleAlert', caught_); } }
throw lastErr || new Error('LED cells unreadable');
}

