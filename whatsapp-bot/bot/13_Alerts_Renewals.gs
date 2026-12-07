/* ========================================================================== */
/* OWNER FAILURE ALERTS + AI USAGE + ALIAS SUGGESTIONS                         */
/* ========================================================================== */

/** Who gets failure alerts: FAILURE_ALERT_PHONE, else the dead-man owner phone, else the first whitelisted number. */
function failureAlertPhone_() {
const explicit = cleanPhone_(prop_('FAILURE_ALERT_PHONE', false));
if (explicit) return explicit;
const owner = cleanPhone_(prop_('DEADMAN_OWNER_PHONE', false));
if (owner) return owner;
return allowlist_()[0] || '';
}

/**
* Sends the owner ONE approved-template alert (WHATSAPP_TEMPLATE_SECURITY_ALERT, 3 variables: what / detail / time)
* when something important breaks. At most one alert per kind every 6 hours. Never throws.
*/
function alertOwnerFailure_(kind, detail) {
try {
const key = 'FAILURE_ALERT_' + String(kind).replace(/[^A-Z0-9_]/gi, '').slice(0, 40);
const p = props_();
const nowMs = now_().getTime();
const last = Number(p.getProperty(key)) || 0;
if (nowMs - last < 6 * 3600000) return false;
const template = String(prop_('WHATSAPP_TEMPLATE_SECURITY_ALERT', false) || '').trim();
const phone = failureAlertPhone_();
if (!template || !phone) {
appendWebhookLog_('FAILURE_ALERT_NOT_SENT', 'Owner alert not sent: ' + (!template ? 'WHATSAPP_TEMPLATE_SECURITY_ALERT is not set' : 'no owner phone'), 'kind=' + kind, '', '', null);
return false;
}
const clean = scrubSecrets_(detail).replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 220) || 'See WebhookLogs';
const stamp = Utilities.formatDate(now_(), IST_TZ_, 'd MMM yyyy HH:mm');
const ok = sendWhatsAppTemplate_(phone, template, [String(kind).slice(0, 60), clean, stamp], prop_('WHATSAPP_TEMPLATE_SECURITY_ALERT_LANGUAGE', false) || 'en');
appendWebhookLog_(ok ? 'FAILURE_ALERT_SENT' : 'FAILURE_ALERT_REJECTED', 'Owner failure alert', 'kind=' + kind, phone, '', null);
if (ok === true && !templatePreviewMode_()) { p.setProperty(key, String(nowMs)); PROPS_MEMO_ = null; } // v19.68: the 6-hour pause starts only after WhatsApp really accepted the alert
return ok === true;
} catch (err) {
try { appendWebhookLog_('FAILURE_ALERT_ERROR', 'Owner failure alert could not be sent', 'kind=' + kind, '', '', err); } catch (_) {}
return false;
}
}

function markBriefingOk_() {
if (templatePreviewMode_()) return; // a debug preview is not a delivery
try { props_().setProperty('BRIEFING_LAST_OK', todayIst_()); PROPS_MEMO_ = null; } catch (caught_) { logCatch_('markBriefingOk_', caught_);}
}

/**
* v19.85 TRIGGER HEARTBEAT (owner request: "we cannot afford to have something silently miss").
* Before this, only the daily briefing was watched. Now every scheduled job records a success time (Script Property
* TRIG_OK_<function>, via triggerOk_) and the 12:00 dailyWatchdog tells the owner, by WhatsApp and an Activity Log row, when:
*   TRIGGER_MISSING  the job's trigger is not installed any more (deleted, or setup never ran)  -> run setupEverything
*   TRIGGER_OVERDUE  the trigger exists but the job has not SUCCEEDED within its window (it keeps failing, or Google skipped it)
* A job that has never reported gets a baseline time on first check, so a fresh deploy does not alert on day one.
* Optional jobs are only expected when switched on: dead-man (DEADMAN_ENABLED=1) and the weekly money review
* (WHATSAPP_TEMPLATE_WEEKLY_REVIEW set). WHEN YOU ADD A NEW TRIGGER: add it to TRIGGER_EXPECT_ and call triggerOk_ on its success path.
*/
const TRIGGER_EXPECT_ = Object.freeze([
{name: 'sendDailyCombinedBriefing', maxHours: 30, when: 'always'},
{name: 'runDailyExpenseBackup', maxHours: 30, when: 'always'},
{name: 'updateLedStatusExpenses', maxHours: 30, when: 'always'},
{name: 'clearWebhookLogsDaily_', maxHours: 30, when: 'always'},
{name: 'sendTimedReminders', maxHours: 3, when: 'always'},
{name: 'deadmanDailyCheck', maxHours: 30, when: 'deadman'},
{name: 'sendWeeklyMoneyReview', maxHours: 200, when: 'weekly'}
]);

/** PURE. expected = [{name,maxHours}], installed = handler names, okMap = {name: lastSuccessMs}. Returns [{name, kind, hours}]. */
function triggerHealthIssues_(expected, installed, okMap, nowMs) {
const out = [], have = {};
(installed || []).forEach(function(n) { have[String(n)] = true; });
(expected || []).forEach(function(e) {
if (!have[e.name]) { out.push({name: e.name, kind: 'MISSING', hours: 0}); return; }
const last = Number(okMap && okMap[e.name]);
if (!(last > 0)) return; // never reported: the caller sets a baseline first
const hrs = (nowMs - last) / 3600000;
if (hrs > e.maxHours) out.push({name: e.name, kind: 'OVERDUE', hours: Math.round(hrs)});
});
return out;
}

/** Call on the SUCCESS path of every scheduled job. Never throws. Writes at most once per 30 minutes per job. */
function triggerOk_(name) {
try {
const p = props_(), key = 'TRIG_OK_' + name, nowMs = now_().getTime();
if (nowMs - (Number(p.getProperty(key)) || 0) < 30 * 60000) return;
p.setProperty(key, String(nowMs)); PROPS_MEMO_ = null;
} catch (caught_) { logCatch_('triggerOk_', caught_); }
}

function triggerHeartbeatCheck_() {
try {
const p = props_(), nowMs = now_().getTime();
const on = {always: true, deadman: String(prop_('DEADMAN_ENABLED', false) || '').trim() === '1', weekly: !!String(prop_('WHATSAPP_TEMPLATE_WEEKLY_REVIEW', false) || '').trim()};
const expected = TRIGGER_EXPECT_.filter(function(e) { return on[e.when]; });
const okMap = {};
expected.forEach(function(e) {
let v = Number(p.getProperty('TRIG_OK_' + e.name));
if (!(v > 0)) { v = nowMs; p.setProperty('TRIG_OK_' + e.name, String(v)); PROPS_MEMO_ = null; } // baseline
okMap[e.name] = v;
});
const installed = ScriptApp.getProjectTriggers().map(function(t) { return t.getHandlerFunction(); });
const issues = triggerHealthIssues_(expected, installed, okMap, nowMs);
issues.forEach(function(i) {
const msg = i.kind === 'MISSING'
? 'The scheduled job ' + i.name + ' is not installed. Run setupEverything.'
: 'The scheduled job ' + i.name + ' has not succeeded for ' + i.hours + ' hours. Check WebhookLogs.';
appendWebhookLog_('TRIGGER_' + i.kind, msg, 'job=' + i.name, '', '', null);
alertOwnerFailure_('TRIGGER_' + i.kind + '_' + i.name, msg);
});
return issues;
} catch (caught_) { logCatch_('triggerHeartbeatCheck_', caught_); return []; }
}

/** Wrapper for jobs that had no failure logging of their own: logs the crash, alerts the owner, rethrows. */
function triggerGuard_(name, fn) {
try {
const r = fn();
triggerOk_(name);
return r;
} catch (err) {
try { appendWebhookLog_('TRIGGER_FAILED', 'Scheduled job ' + name + ' failed', '', '', '', err); } catch (_) {}
alertOwnerFailure_('TRIGGER_FAILED_' + name, name + ' failed: ' + String(err && err.message || err).slice(0, 150));
throw err;
}
}

/** Runs once a day (12:00 IST). If the 10:00-11:00 briefing did not complete today, the owner is told. */
function dailyWatchdog() {
try { dailyWatchdogCore_(); } catch (err) { appendWebhookLog_('WATCHDOG_FATAL', 'dailyWatchdog failed', '', '', '', err); throw err; }
}

function dailyWatchdogCore_() {
deviceOfflineCheck_(); // v19.85: tells the owner if the LED device has gone quiet
triggerHeartbeatCheck_(); // v19.85: tells the owner if any scheduled job is missing or has stopped succeeding
let last = String(props_().getProperty('BRIEFING_LAST_OK') || '');
if (last !== todayIst_()) {
// v19.63: one automatic retry first; recipients who already got it are skipped by the delivery ledger.
let retryAlerted = false;
try { sendDailyCombinedBriefingCore_(); } catch (err) { retryAlerted = true; logCatch_('dailyWatchdog_retry', err); } // the core already alerted the owner when it threw
PROPS_MEMO_ = null;
last = String(props_().getProperty('BRIEFING_LAST_OK') || '');
if (retryAlerted && last !== todayIst_()) return;
}
if (last !== todayIst_()) alertOwnerFailure_('BRIEFING_NOT_SENT', 'The daily briefing has not completed today (last success: ' + (last || 'never') + '). Check WebhookLogs.');
}

/** "AI calls this month: 42/150" (or just the count when there is no cap). */
function aiUsageShort_() {
const used = Number(props_().getProperty(aiMonthKey_())) || 0;
const cap = aiMonthlyCap_();
return 'AI calls this month: ' + used + (cap > 0 ? '/' + cap : '');
}

function pendingAliasCount_() {
try {
const ssP = spreadsheet_();
const table = readAliasTable_(ssP);
if (table) return table.filter(function(r) { return r.type === 'EXPENSE' && /^PENDING$/i.test(r.active); }).length;
const sh = ssP.getSheetByName(EXPENSE_ALIAS_SHEET_);
if (!sh || sh.getLastRow() < 2) return 0;
return sh.getRange(2, 3, sh.getLastRow() - 1, 1).getDisplayValues().filter(function(r) { return /^PENDING$/i.test(String(r[0]).trim()); }).length;
} catch (caught_) { logCatch_('pendingAliasCount_', caught_); return 0; }
}

/** AI STATUS: usage, cap, model and pending alias suggestions. */
function handleAiStatusCommand_(sender, text, authenticated) {
if (!/^\s*AI\s+STATUS\s*[.!]*\s*$/i.test(String(text || ''))) return false;
if (!authenticated) {
sendWhatsAppMessage_(sender, '🔒 Send PIN followed by your PIN first.');
return true;
}
const used = Number(props_().getProperty(aiMonthKey_())) || 0;
const cap = aiMonthlyCap_();
const lines = ['🤖 *AI usage*', 'This month: ' + used + (cap > 0 ? ' of ' + cap + ' calls (' + Math.max(0, cap - used) + ' left)' : ' calls (no cap)'), 'Model: ' + geminiModelName_() + ' (backup: Groq)'];
const pending = pendingAliasCount_();
if (pending) lines.push('Alias suggestions waiting: ' + pending + '. You can approve a suggestion in WhatsApp when asked, or use the ALIASES sheet for older pending items.');
lines.push('Words in the expense_alias sheet are saved without AI. Add more to cut AI use.');
sendWhatsAppMessage_(sender, lines.join('\n'));
return true;
}

/** Pure: a short, plain word or two from a message ("Pickleball 600" -> "pickleball"); '' when it is not alias-worthy. */
function aliasCandidateFromMessage_(text) {
const t = normalizeAliasText_(text)
.replace(/₹/g, ' ')
.replace(/\b\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lakhs|lac|lacs)?\b/g, ' ')
.replace(/\b(rs|inr|rupees?|paid|spent|bought|purchased|ordered|for|on|the|a|an|my|our|to|at|of|with|and|today|yesterday|upi|cash|card|gpay|phonepe|paytm|bill|bills|payment|payments|expense|expenses|purchase)\b/g, ' ')
.replace(/\s+/g, ' ').trim();
const words = t ? t.split(' ') : [];
if (words.length < 1 || words.length > 2) return '';
if (!words.every(function(w) { return /^[a-z]{3,20}$/.test(w); })) return '';
return words.join(' ');
}

/**
* After the AI categorised a single-item expense, remembers the word as a PENDING row in expense_alias.
* PENDING rows are ignored by the lookup until you set Active to YES. Never throws, never touches the expense itself.
*/
function setExpenseAliasStatus_(ss, word, status) {
const wanted = normalizeAliasText_(word);
const unified = aliasesSheet_(ss);
if (unified) {
const last = unified.getLastRow();
if (last < 2) return false;
const rows = unified.getRange(2, 1, last - 1, 6).getDisplayValues();
for (let i = 0; i < rows.length; i++) {
if (String(rows[i][0]).trim().toUpperCase() === 'EXPENSE' && normalizeAliasText_(rows[i][1]) === wanted) {
unified.getRange(i + 2, 5).setValue(status);
ALIAS_TABLE_MEMO_ = null; ALIASES_MEMO_ = null; ALIAS_PAIRS_MEMO_ = null;
return true;
}
}
return false;
}
const legacy = ss.getSheetByName(EXPENSE_ALIAS_SHEET_);
if (!legacy || legacy.getLastRow() < 2) return false;
const rows = legacy.getRange(2, 1, legacy.getLastRow() - 1, 4).getDisplayValues();
for (let i = 0; i < rows.length; i++) {
if (normalizeAliasText_(rows[i][0]) === wanted) {
legacy.getRange(i + 2, 3).setValue(status);
ALIASES_MEMO_ = null; ALIAS_PAIRS_MEMO_ = null;
return true;
}
}
return false;
}

/** Handles a one-shot, sender-scoped confirmation for a newly suggested expense alias. */
function handleExpenseAliasConfirmation_(ss, sender, text) {
const h = sha256Hex_(cleanPhone_(sender)).slice(0, 32);
const key = 'EXP_ALIAS_PENDING_' + h;
const raw = CacheService.getScriptCache().get(key);
if (!raw) return false;
let pending = null;
try { pending = JSON.parse(raw); } catch (_) { CacheService.getScriptCache().remove(key); return false; }
if (!pending || !pending.word || Date.now() - Number(pending.at || 0) > 600000) { CacheService.getScriptCache().remove(key); return false; }
const t = String(text || '').trim().toLowerCase().replace(/[,]+/g, ' ').replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim();
const yes = /^(yes|yes please|yes add it|yeah|yeah add it|yep|yup|ok|okay|sure|haan|ha|add|add it|please add|go ahead|go ahead please|do it|approve|remember it)$/.test(t);
const no = /^(no|no thanks|no please|nope|nah|nahi|don't add|do not add|skip|reject|not now)$/.test(t);
const cancel = /^(cancel|stop|never mind|nevermind)$/.test(t);
if (!yes && !no && !cancel) { CacheService.getScriptCache().remove(key); return false; }
CacheService.getScriptCache().remove(key);

if (yes) {
const lock = LockService.getScriptLock();
let locked = false;
try { lock.waitLock(5000); locked = true; } catch (caught_) { locked = false; logCatch_('alias YES lock busy (handleExpenseAliasConfirmation_)', caught_); }
if (!locked) {
CacheService.getScriptCache().put(key, JSON.stringify(pending), 600);
sendWhatsAppMessage_(sender, 'The alias list is busy. Please reply YES again in a moment; nothing was changed.');
return true;
}
let changed = false;
try { changed = setExpenseAliasStatus_(ss, pending.word, 'YES'); }
finally { try { lock.releaseLock(); } catch (_) {} }
if (changed) sendWhatsAppMessage_(sender, '✅ I will remember “' + pending.word + '” as ' + pending.category + ' for future expenses.');
else sendWhatsAppMessage_(sender, 'I could not find the pending alias row. No alias was activated; please check the ALIASES sheet.');
return true;
}
const noLock = LockService.getScriptLock();
let noLocked = false;
try { noLock.waitLock(5000); noLocked = true; } catch (caught_) { noLocked = false; logCatch_('alias NO lock busy (handleExpenseAliasConfirmation_)', caught_); }
if (!noLocked) {
CacheService.getScriptCache().put(key, JSON.stringify(pending), 600);
sendWhatsAppMessage_(sender, 'The alias list is busy. Please reply NO again in a moment; nothing was changed.');
return true;
}
let changed = false;
try { changed = setExpenseAliasStatus_(ss, pending.word, 'NO'); }
finally { try { noLock.releaseLock(); } catch (_) {} }
sendWhatsAppMessage_(sender, changed ? (cancel ? 'Cancelled. I will not add “' + pending.word + '” to the expense aliases.' : 'Okay. I will not add “' + pending.word + '” to the expense aliases.') : 'No alias was changed; the pending row could not be found.');
return true;
}

/** After a single expense is categorised, propose a new word and ask the sender before activating it. */
function suggestExpenseAlias_(ss, text, expenses, sender) {
try {
if (!Array.isArray(expenses) || expenses.length !== 1) return false;
const category = String(expenses[0] && expenses[0].category || '');
if (!category || category === 'Miscellaneous') return false;
const candidate = aliasCandidateFromMessage_(text);
if (!candidate) return false;
if (EXPENSE_CATEGORIES_.some(function(c) { return c.toLowerCase() === candidate; })) return false;
const rows = expenseAliasRowsForRead_(ss);
if (rows.some(function(r) { return normalizeAliasText_(r[0]) === candidate; })) return false;
if (rows.filter(function(r) { return /^PENDING$/i.test(String(r[2]).trim()); }).length >= 100) return false;
if (sender) {
const h = sha256Hex_(cleanPhone_(sender)).slice(0, 32);
if (CacheService.getScriptCache().get('EXP_ALIAS_PENDING_' + h)) return false;
}
const note = 'Suggested after categorising an expense on ' + Utilities.formatDate(now_(), IST_TZ_, 'd MMM yyyy') + '. Awaiting sender confirmation.';
appendExpenseAliasRow_(ss, [candidate, category, 'PENDING', note]);
if (sender) {
const h = sha256Hex_(cleanPhone_(sender)).slice(0, 32);
CacheService.getScriptCache().put('EXP_ALIAS_PENDING_' + h, JSON.stringify({word: candidate, category: category, at: Date.now()}), 600);
sendWhatsAppMessage_(sender, '💡 I categorised “' + candidate + '” as ' + category + '. Should I remember this word for future expenses? Reply YES to add it or NO to skip.');
}
return true;
} catch (err) {
try { appendWebhookLog_('ALIAS_SUGGESTION_FAILED', 'Could not record an alias suggestion', '', '', '', err); } catch (caught_) { logCatch_('suggestExpenseAlias_', caught_);}
return false;
}
}

/* ========================================================================== */
/* RENEWAL REMINDERS — from PASSWORD_VAULT rows with RecordCategory RENEWAL_DATE */
/*   WHATSAPP_TEMPLATE_RENEWAL_REMINDER (+_LANGUAGE): 3 variables                */
/*     {{1}} what renews   {{2}} date   {{3}} when ("in 30 days" / "tomorrow")   */
/*   RENEWAL_REMINDER_DAYS (optional, default "30,7,1"). Runs inside the daily   */
/*   briefing trigger; each reminder is sent once. Not configured = silently off.*/
/* ========================================================================== */

function renewalReminderDays_() {
const raw = String(prop_('RENEWAL_REMINDER_DAYS', false) || '30,7,1');
const days = raw.split(',').map(function(x) { return Math.round(Number(String(x).trim())); }).filter(function(n) { return Number.isFinite(n) && n >= 0 && n <= 365; });
const uniq = Array.from(new Set(days)).sort(function(a, b) { return a - b; });
return uniq.length ? uniq : [1, 7, 30];
}

/** Pure: many common date spellings -> YYYY-MM-DD, or ''. DD/MM/YYYY is read the Indian way. */
function parseRenewalDate_(v) {
if (v instanceof Date && !isNaN(v.getTime())) return Utilities.formatDate(v, IST_TZ_, 'yyyy-MM-dd');
const s = String(v == null ? '' : v).trim();
if (!s) return '';
let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
if (m) return normalizeExpenseDate_(m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]));
m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
if (m) return normalizeExpenseDate_(m[3] + '-' + pad2_(m[2]) + '-' + pad2_(m[1]));
const months = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-\/,]+([A-Za-z]{3,9})\.?[\s\-\/,]+(\d{4})$/);
if (m && months[m[2].slice(0, 3).toLowerCase()]) return normalizeExpenseDate_(m[3] + '-' + pad2_(months[m[2].slice(0, 3).toLowerCase()]) + '-' + pad2_(m[1]));
m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
if (m && months[m[1].slice(0, 3).toLowerCase()]) return normalizeExpenseDate_(m[3] + '-' + pad2_(months[m[1].slice(0, 3).toLowerCase()]) + '-' + pad2_(m[2]));
return '';
}

/**
* Pure: only the DAY and MONTH matter (renewals repeat every year). Accepts "15 Mar", "Mar 15", "15/03", "15-03",
* "15th March every year" and also full dates ("15 Mar 2027", "2027-03-15"): the year is ignored. Returns {m, d} or null.
*/
function parseRenewalDayMonth_(v) {
if (v instanceof Date && !isNaN(v.getTime())) { const iso = Utilities.formatDate(v, IST_TZ_, 'yyyy-MM-dd'); return {m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10))}; }
const s = String(v == null ? '' : v).trim().replace(/\s*(?:every\s+year|yearly|annually|annual)\s*$/i, '').trim();
if (!s) return null;
const full = parseRenewalDate_(s);
if (full) return {m: Number(full.slice(5, 7)), d: Number(full.slice(8, 10))};
const months = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
let m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-\/,.]+([A-Za-z]{3,9})\.?$/);
let day = 0, mon = 0;
if (m && months[m[2].slice(0, 3).toLowerCase()]) { day = Number(m[1]); mon = months[m[2].slice(0, 3).toLowerCase()]; }
else {
m = s.match(/^([A-Za-z]{3,9})\.?[\s\-\/,.]+(\d{1,2})(?:st|nd|rd|th)?$/);
if (m && months[m[1].slice(0, 3).toLowerCase()]) { mon = months[m[1].slice(0, 3).toLowerCase()]; day = Number(m[2]); }
else {
m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})$/); // India: DD/MM
if (m) { day = Number(m[1]); mon = Number(m[2]); }
}
}
if (!(mon >= 1 && mon <= 12 && day >= 1 && day <= 31)) return null;
if (day > [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mon - 1]) return null;
return {m: mon, d: day};
}

/** Pure: the next occurrence of a day/month on or after today (29 Feb becomes 28 Feb in non-leap years). */
function nextRenewalDate_(md, todayIso) {
const year = Number(todayIso.slice(0, 4));
const make = function(y) {
const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const d = (md.m === 2 && md.d === 29 && !leap) ? 28 : md.d;
return y + '-' + pad2_(md.m) + '-' + pad2_(d);
};
const c = make(year);
return c >= todayIso ? c : make(year + 1);
}

function renewalLabel_(rec) {
const kind = String(rec.details || '').replace(/_/g, ' ').toLowerCase().trim();
const parts = [rec.provider, kind && kind !== 'renewal date' ? kind : '', rec.accountLabel].filter(function(x) { return String(x || '').trim(); });
const base = parts.join(' ').replace(/\s+/g, ' ').trim() || 'A family renewal';
const person = String(rec.person || '').trim();
return (person && person.toLowerCase() !== 'family' ? person + '’s ' : '') + base;
}

/** Active, readable (not encrypted) RENEWAL_DATE rows with a parseable date. Reads only metadata + the date itself. */
function collectRenewals_(ss) {
const sh = getVaultSheet_(ss);
if (!sh || sh.getLastRow() < 2) return [];
const col = getVaultColumnMap_(sh);
const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues();
const lastVals = col.LastEntry !== undefined ? sh.getRange(2, col.LastEntry + 1, sh.getLastRow() - 1, 1).getValues() : null;
const out = [];
const todayIso = todayIst_();
rows.forEach(function(r, i) {
if (normalizeVaultText_(r[col.Status]) !== 'active') return;
if (canonicalVaultCategory_(r[col.RecordCategory]) !== 'RENEWAL_DATE') return;
if (normalizeVaultText_(r[col.Encrypted]) === 'yes') return;
const md = parseRenewalDayMonth_(r[col.RecordValue]);
if (!md) return;
let date = nextRenewalDate_(md, todayIso); // a date WITHOUT a year repeats yearly
const fullDate = parseRenewalDate_(r[col.RecordValue]); // v19.59: a date WITH a future year is the due date (so typing next year's date really renews it)
if (fullDate && fullDate >= todayIso) date = fullDate;
const entry = lastVals ? lastEntryIso_(lastVals[i][0]) : '';
out.push({rowNumber: i + 2, label: renewalLabel_({details: r[col.RecordDetails], provider: r[col.Provider], accountLabel: r[col.AccountLabel], person: r[col.Person]}), date: date, lastEntry: entry, handled: !!entry && entryCoversOccurrence_(entry, date, 'YEARLY')});
});
// v19.59: identical rows (same label and due date) are ONE renewal: one reminder, and "done" covers all of them.
const merged = [], byKey = {};
out.forEach(function(it) {
const k = it.label.toLowerCase() + '|' + it.date;
if (byKey[k]) { byKey[k].rows.push(it.rowNumber); byKey[k].handled = byKey[k].handled || it.handled; if (it.lastEntry && (!byKey[k].lastEntry || it.lastEntry > byKey[k].lastEntry)) byKey[k].lastEntry = it.lastEntry; return; }
it.rows = [it.rowNumber]; byKey[k] = it; merged.push(it);
});
return merged;
}

function renewalWhenText_(daysLeft) {
return daysLeft <= 0 ? 'today' : daysLeft === 1 ? 'tomorrow' : 'in ' + daysLeft + ' days';
}

/**
* Pure. Which reminders are due now. For each renewal, the smallest threshold >= days left is the "current" one;
* it is due unless already sent. {key: 'hash|date|threshold'} entries in `sent` record what has gone out.
*/
function renewalsDue_(items, todayIso, thresholds, sent) {
const due = [];
const todayMs = isoToUtcMs_(todayIso);
items.forEach(function(it) {
const daysLeft = Math.round((isoToUtcMs_(it.date) - todayMs) / 86400000);
if (daysLeft < 0) return;
if (it.handled) return; // LastEntry says it was renewed for this cycle
const t = thresholds.filter(function(x) { return x >= daysLeft; })[0];
if (t === undefined) return;
const base = sha256Hex_(it.label + '|' + it.date).slice(0, 10) + '|' + it.date + '|';
if (sent[base + t]) return;
due.push({item: it, daysLeft: daysLeft, threshold: t, baseKey: base});
});
return due;
}

function loadRenewalSent_() {
try { const o = JSON.parse(String(props_().getProperty('RENEWAL_REMINDERS_SENT') || '{}')); return o && typeof o === 'object' ? o : {}; } catch (caught_) { logCatch_('loadRenewalSent_', caught_); return {}; }
}

/** Sends due reminders (dryRun = just report). Returns {due: n, sent: n, lines: []}. */
function sendRenewalReminders_(dryRun) {
const template = String(prop_('WHATSAPP_TEMPLATE_RENEWAL_REMINDER', false) || '').trim();
const result = {due: 0, sent: 0, lines: []};
if (!template && !dryRun) return result;
const ss = spreadsheet_();
const items = collectRenewals_(ss);
const thresholds = renewalReminderDays_();
const sent = loadRenewalSent_();
const todayIso = todayIst_();
const due = renewalsDue_(items, todayIso, thresholds, sent);
result.due = due.length;
due.forEach(function(d) { result.lines.push(d.item.label + ' renews ' + formatExpenseDateForMessage_(d.item.date) + ' (' + renewalWhenText_(d.daysLeft) + ')'); });
if (dryRun || !due.length) return result;
const language = prop_('WHATSAPP_TEMPLATE_RENEWAL_REMINDER_LANGUAGE', false) || 'en';
const recipients = Array.from(new Set(allowlist_()));
due.forEach(function(d) {
// Tracked PER RECIPIENT: someone whose send failed is retried at the next daily run, and nobody gets it twice.
const params = [d.item.label, formatExpenseDateForMessage_(d.item.date), renewalWhenText_(d.daysLeft)];
const larger = thresholds.filter(function(x) { return x >= d.threshold; });
let missing = 0;
recipients.forEach(function(phone) {
const who = sha256Hex_(phone).slice(0, 6);
if (sent[d.baseKey + d.threshold + '|' + who]) return;
let ok = false;
try { ok = sendWhatsAppTemplate_(phone, template, params, language) === true; }
catch (err) { appendWebhookLog_('RENEWAL_REMINDER_DELIVERY_ERROR', 'Renewal reminder send failed', 'template=' + template, phone, '', err); }
if (ok) { larger.forEach(function(x) { sent[d.baseKey + x + '|' + who] = todayIso; }); rememberReminderSent_(phone, {k: 'V', ref: d.item.rowNumber, label: d.item.label, due: d.item.date}); }
else missing++;
});
if (!missing) {
// Everyone has it: keep one compact "complete" marker instead of per-recipient ones.
larger.forEach(function(x) {
sent[d.baseKey + x] = todayIso;
recipients.forEach(function(phone) { delete sent[d.baseKey + x + '|' + sha256Hex_(phone).slice(0, 6)]; });
});
result.sent++;
} else {
appendWebhookLog_('RENEWAL_REMINDER_PARTIAL', 'Renewal reminder not accepted for ' + missing + ' of ' + recipients.length + ' recipients; retried at the next daily run', d.item.label, '', '', null);
alertOwnerFailure_('RENEWAL_REMINDER_FAILED', 'Reminder for ' + d.item.label + ' was not accepted for ' + missing + ' of ' + recipients.length + ' recipients; it will be retried.');
}
});
// Forget old entries so the property never grows.
Object.keys(sent).forEach(function(k) { const dt = k.split('|')[1]; if (dt && dt < isoAddDays_(todayIso, -60)) delete sent[k]; });
if (!templatePreviewMode_()) props_().setProperty('RENEWAL_REMINDERS_SENT', JSON.stringify(sent));
PROPS_MEMO_ = null;
return result;
}

/** Editor/debug helper: shows what would be sent now, without sending. */
function debugRenewalReminders() {
const r = sendRenewalReminders_(true);
const items = collectRenewals_(spreadsheet_());
const upcoming = items.map(function(it) { return it.label + ': ' + it.date + (it.handled ? ' (already renewed per LastEntry: ' + it.lastEntry + ')' : ''); });
console.log('Renewals found: ' + items.length + '\n' + upcoming.join('\n') + '\nDue now: ' + r.due + '\n' + r.lines.join('\n'));
return {found: items.length, due: r.due, lines: r.lines};
}

function testRenewalAndAliasLogic_() {
assertEq_('date iso', parseRenewalDate_('2027-03-15'), '2027-03-15');
assertEq_('date dmy', parseRenewalDate_('15/03/2027'), '2027-03-15');
assertEq_('date text', parseRenewalDate_('15 Mar 2027'), '2027-03-15');
assertEq_('date text2', parseRenewalDate_('March 5, 2027'), '2027-03-05');
assertEq_('date bad', parseRenewalDate_('next spring'), '');
assertEq_('day-month text', JSON.stringify(parseRenewalDayMonth_('15 Mar')), JSON.stringify({m: 3, d: 15}));
assertEq_('day-month reversed', JSON.stringify(parseRenewalDayMonth_('March 15')), JSON.stringify({m: 3, d: 15}));
assertEq_('day-month slash', JSON.stringify(parseRenewalDayMonth_('15/03')), JSON.stringify({m: 3, d: 15}));
assertEq_('day-month ordinal+words', JSON.stringify(parseRenewalDayMonth_('15th March every year')), JSON.stringify({m: 3, d: 15}));
assertEq_('year ignored', JSON.stringify(parseRenewalDayMonth_('15 Mar 2024')), JSON.stringify({m: 3, d: 15}));
assertEq_('invalid day', parseRenewalDayMonth_('31 Feb'), null);
assertEq_('next this year', nextRenewalDate_({m: 3, d: 15}, '2026-11-03'), '2027-03-15');
assertEq_('next same year', nextRenewalDate_({m: 12, d: 1}, '2026-11-03'), '2026-12-01');
assertEq_('today counts', nextRenewalDate_({m: 11, d: 3}, '2026-11-03'), '2026-11-03');
assertEq_('just passed rolls a year', nextRenewalDate_({m: 11, d: 2}, '2026-11-03'), '2027-11-02');
assertEq_('29 Feb in non-leap', nextRenewalDate_({m: 2, d: 29}, '2026-11-03'), '2027-02-28');
assertEq_('label', renewalLabel_({details: 'HEALTH_INSURANCE', provider: 'ICICI Lombard', accountLabel: '', person: 'Asha'}), 'Asha’s ICICI Lombard health insurance');
assertEq_('when', renewalWhenText_(30) + '|' + renewalWhenText_(1) + '|' + renewalWhenText_(0), 'in 30 days|tomorrow|today');
const it = [{label: 'X', date: '2027-03-15'}];
assertEq_('not yet', renewalsDue_(it, '2027-01-01', [1, 7, 30], {}).length, 0);
assertEq_('30d due', renewalsDue_(it, '2027-02-13', [1, 7, 30], {}).length, 1);
const d1 = renewalsDue_(it, '2027-02-13', [1, 7, 30], {});
const sent = {}; sent[d1[0].baseKey + '30'] = 1;
assertEq_('30d not repeated', renewalsDue_(it, '2027-02-20', [1, 7, 30], sent).length, 0);
assertEq_('7d due', renewalsDue_(it, '2027-03-08', [1, 7, 30], sent).length, 1);
assertEq_('per-recipient markers do not count as complete', renewalsDue_(it, '2027-02-13', [1, 7, 30], (function() { const o = {}; o[d1[0].baseKey + '30|abc123'] = 1; return o; })()).length, 1);
assertEq_('past renewals ignored', renewalsDue_(it, '2027-03-16', [1, 7, 30], {}).length, 0);
assertEq_('candidate simple', aliasCandidateFromMessage_('Pickleball 600'), 'pickleball');
assertEq_('candidate two words', aliasCandidateFromMessage_('paid 250 for Dog Grooming'), 'dog grooming');
assertEq_('candidate too long', aliasCandidateFromMessage_('Dinner with the whole family at that place 900'), '');
assertEq_('candidate with digits', aliasCandidateFromMessage_('Jio 399 recharge plan'), '');
const pr = parseExpenseAliasRows_([['pickleball', 'Family', 'PENDING', '']]);
assertEq_('pending rows ignored by lookup', Object.keys(pr.map).length, 0);
return true;
}

