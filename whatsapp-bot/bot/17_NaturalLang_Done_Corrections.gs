/* ========================================================================== */
/* NATURAL LANGUAGE HELPERS (all rules, no AI): typo hints, friendly errors,     */
/* AI privacy redaction, expense rescue when AI is unavailable                   */
/* ========================================================================== */

const UNKNOWN_HELP_ = 'I could not understand that. You can:\n• Record spending: “Groceries 450”\n• Ask: “How much did we spend last month?”\n• Remember: “Remember locker code 100”\n• Remind: “Remind me tomorrow to call the CA”\nSend HELP to see everything.';

const COMMAND_VOCAB_ = [
{w: 'remind', ex: 'Remind me tomorrow to call the CA'},
{w: 'reminders', ex: 'My reminders'},
{w: 'remember', ex: 'Remember Karnataka Bank locker code 100'},
{w: 'notes', ex: 'NOTES locker'},
{w: 'delete', ex: 'DELETE (reply to the expense confirmation)'},
{w: 'documents', ex: 'DOCUMENTS'},
{w: 'upload', ex: 'Upload ICICI debit card, then send the picture. Front and back? Send both together'},
{w: 'logout', ex: 'LOGOUT'},
{w: 'cancel', ex: 'CANCEL'}
];

function editDistance_(a, b) {
const x = String(a), y = String(b);
const d = [];
for (let i = 0; i <= x.length; i++) { d[i] = [i]; }
for (let j = 1; j <= y.length; j++) d[0][j] = j;
for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
return d[x.length][y.length];
}

/** Pure: a near-miss of a command word ("remnd", "notess", "delet") -> {w, ex} or null. */
function commandTypoSuggestion_(text) {
const raw = String(text || '').trim();
if (/\d/.test(raw)) return null;
const m = raw.match(/^([A-Za-z]{4,12})\b/);
if (!m) return null;
const w = m[1].toLowerCase();
if (/(?:ed|ing)$/.test(w)) return null;
if (COMMAND_VOCAB_.some(function(v) { return v.w === w; })) return null;
let best = null;
COMMAND_VOCAB_.forEach(function(v) {
const d = editDistance_(w, v.w);
if ((d === 1 || (d === 2 && v.w.length >= 8)) && (!best || d < best.d)) best = {d: d, v: v};
});
return best ? best.v : null;
}

/** Greetings and thanks answered locally (no AI call). */
function handleSmallTalk_(sender, text) {
const t = String(text || '').trim().toLowerCase().replace(/[!.\s]+$/g, '');
if (!t || t.length > 40) return false;
if (/^(hi|hii+|hello|hey|hi there|hello there|namaste|good\s*(morning|afternoon|evening|night)|gm|gn)(\s+bot)?$/.test(t)) { sendWhatsAppMessage_(sender, '👋 Hello! Send an expense like “Groceries 450”, ask “How much did I spend this month?”, or send HELP to see everything I can do.'); return true; }
if (/^(thanks|thank you|thanks a lot|thank you so much|thx|ty|ok thanks|ok thank you|great|nice|cool)$/.test(t)) { sendWhatsAppMessage_(sender, '😊 You are welcome!'); return true; }
if (/^(ok|okay|k|fine|sure|👍|🙏|👌)$/.test(t)) { sendWhatsAppMessage_(sender, '👍'); return true; }
return false;
}

function handleCommandTypoHint_(sender, text) {
const s = commandTypoSuggestion_(text);
if (!s) return false;
sendWhatsAppMessage_(sender, 'I did not recognise “' + String(text).trim().split(/\s+/)[0].slice(0, 20) + '”. Did you mean ' + s.w.toUpperCase() + '? For example: ' + s.ex + '.\nSend HELP to see everything.');
return true;
}

/** Pure: removes things that must never leave the script (long digit runs, emails, "password is x") before an AI call. */
function redactForAi_(text) {
return String(text == null ? '' : text)
.replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, '[email]')
.replace(/\b\d{4}(?:[ -]\d{4}){2,}\b/g, '[number]')
.replace(/\b\d{9,}\b/g, '[number]')
.replace(/\b(password|passcode|pin|otp|cvv|secret|api key|token)(\s*(?:is|:|=)\s*|\s+)\S+/ig, '$1 [hidden]')
.replace(/\b((?:account|a\/c|acct|customer|cust|cif|aadhaar|aadhar|pan|policy|card|ifsc|uan|licen[sc]e|passport|voter|folio)(?:\s*(?:no\.?|number|num|id|#))?\s*(?:is|:|=|-)?\s*)(?=[A-Z0-9-]*\d)([A-Z0-9][A-Z0-9-]{5,})\b/ig, '$1[number]');
}

/** Saves a single "item amount" expense as Miscellaneous / needs review when the AI cannot be used. Returns true when handled. */
function rescueExpenseWithoutAi_(sender, text, ss, messageId, authenticated, deterministicIntent, err) {
if (deterministicIntent !== 'EXPENSE_LOG') return false;
const amts = String(text).match(/(?:₹\s*)?\b\d[\d,]*(?:\.\d{1,2})?\s*(?:k|lakh|lakhs|lac|lacs)?\b/ig) || [];
if (amts.length !== 1) return false;
const token = amts[0].replace(/[₹,\s]/g, '').toLowerCase();
let amount = Number(token.replace(/(?:k|lakh|lakhs|lac|lacs)$/i, ''));
if (/k$/i.test(token)) amount *= 1000; else if (/(?:lakh|lakhs|lac|lacs)$/i.test(token)) amount *= 100000;
if (!Number.isFinite(amount) || amount <= 0) return false;
if (!authenticated) { sendWhatsAppMessage_(sender, '🔒 Expense logging requires authentication for this phone. Send PIN followed by your PIN.'); return true; }
const item = {amount: amount, category: 'Miscellaneous', description: String(text).slice(0, 120), expenseDate: null, paymentMethod: null, isRecurring: null, needsReview: true, reviewNotes: 'Saved without AI: category unclear'};
const validated = validateExpenses_([item], text);
if (!validated.length) return false;
const saved = writeExpenses_(ss, sender, validated, text, messageId);
appendWebhookLog_('EXPENSE_SAVED_WITHOUT_AI', 'AI unavailable; saved as Miscellaneous for review', 'amount=' + amount, sender, messageId, null);
const why = isAiCapError_(err) ? 'the monthly AI limit is reached' : 'the AI helper is not available right now';
sendExpenseAck_(sender, saved.duplicate ? 'ℹ️ This WhatsApp message was already recorded.' : formatExpenseConfirmation_(saved.rows) + '\n\n⚠️ I could not work out the category (' + why + '), so it is saved as Miscellaneous and marked for review.\nTo fix it, reply EDIT with a clearer message, e.g. EDIT Groceries ' + amount + ', or add the word to the expense_alias sheet.', saved.duplicate ? '' : messageId, ss);
return true;
}

/** Pure: the topic words of a natural "what did we save about X" / "notes X" question, or null. */
/* v19.54: smart, deterministic note lookup for ordinary questions (no AI, PIN-gated by handleNotesCommand_). */
const NOTE_LOOKUP_STOP_ = ['where','which','how','does','have','has','there','any','anything','about','note','notes','saved','stored','save','tell','know','got','get','here','that','this','with','into','from','your','ours','them','they','then','than','when','who','whom','kept','keep'];
function noteSpecificWords_(raw) {
return docNorm_(String(raw || '')).split(' ').filter(function(w) {
return w.length >= 3 && !/\d/.test(w) && VAULT_GENERIC_WORDS_.indexOf(w) < 0 && VAULT_FILLER_WORDS_.indexOf(w) < 0 && knownPersonNames_().indexOf(w) < 0 && DOC_STOP_.indexOf(w) < 0 && NOTE_LOOKUP_STOP_.indexOf(w) < 0;
});
}
/** Returns the words (all, else the longest single one) that match at least one active note; null if none. */
function noteMatchWords_(ss, words) {
if (!words || !words.length) return null;
let rows;
try { rows = notesRows_(ss); } catch (e) { logCatch_('noteMatchWords_', e); return null; }
if (!rows.length) return null;
const hit = function(w) { return rows.some(function(r) { return docHasWord_(docNorm_(r.value + ' ' + r.person), w); }); };
if (words.every(hit)) return words;
const some = words.filter(hit).sort(function(a, b) { return b.length - a.length; });
return some.length ? [some[0]] : null;
}
/** Vault lookup found nothing: try notes using the words of the criteria. Returns true when handled. */
function tryNotesForCriteria_(sender, criteria, ss) {
try {
const c = criteria || {};
const words = noteSpecificWords_([c.searchTerm, c.recordDetails, c.provider, c.accountLabel].join(' ').replace(/_/g, ' '));
const use = noteMatchWords_(ss, words);
if (!use) return false;
return handleNotesCommand_(sender, 'NOTES ' + use.join(' '), ss) === true;
} catch (e) { logCatch_('tryNotesForCriteria_', e); return false; }
}
/** Router fallback: a question-like message whose specific words match a note. Authenticated senders only. */
function tryNotesQuestion_(sender, text, ss) {
try {
const t = String(text || '').trim();
if (!t || t.length > 120 || /\d/.test(t)) return false;
if (!/\b(what|whats|where|which|tell|show|get|find|give|number|code|key|details?|info)\b/i.test(t)) return false;
if (/\b(spend|spent|expense|expenses|report|summary|cost|paid|pay|how much|total|budget|reminder|remind|delete|edit|save|remember)\b/i.test(t)) return false;
const words = noteSpecificWords_(t);
if (!words.length || t.split(/\s+/).length > 9) return false;
const use = noteMatchWords_(ss, words);
if (!use) return false;
return handleNotesCommand_(sender, 'NOTES ' + use.join(' '), ss) === true;
} catch (e) { logCatch_('tryNotesQuestion_', e); return false; }
}

function notesSearchTerm_(text) {
const t = String(text || '');
let m = t.match(/^\s*notes\s+([^\n]{2,80}?)\s*[?.!]*\s*$/i);
if (m) return m[1];
m = t.match(/^\s*(?:find|search|show|get)\s+(?:my\s+|our\s+)?notes?\s*(?:for|about|on|regarding)?\s*([^\n]{2,80}?)\s*[?.!]*\s*$/i);
if (m) return m[1];
m = t.match(/^\s*(?:what|which)\s+(?:did|do|have|had)\s+(?:i|we|you)\s+(?:save|saved|note|noted|remember|remembered|keep|kept|store|stored)\s*(?:about|on|for|regarding|of)\s+([^\n]{2,80}?)\s*[?.!]*\s*$/i);
if (m) return m[1];
m = t.match(/^\s*(?:what(?:'s| is| was)?\s+)?(?:saved|noted|remembered)\s+(?:about|on|for|regarding)\s+([^\n]{2,80}?)\s*[?.!]*\s*$/i);
if (m) return m[1];
return null;
}

function testNaturalLanguage_() {
assertEq_('remember', parseNoteSave_('Remember Karnataka Bank locker code 100').body, 'Karnataka Bank locker code 100');
assertEq_('remember that', parseNoteSave_('remember that the spare key is with Meena').body, 'the spare key is with Meena');
assertEq_('note that', parseNoteSave_('Note that wifi code is 4421').body, 'wifi code is 4421');
assertEq_('keep a note', parseNoteSave_('keep a note: gas booking 99').body, 'gas booking 99');
assertEq_('keep 500 is not a note', parseNoteSave_('Keep 500 aside'), null);
assertEq_('remember to + date is a reminder', parseNoteSave_('Remember to pay tax on 15 Mar'), null);
assertEq_('remember to without date is a note', parseNoteSave_('Remember to buy milk').body, 'to buy milk');
assertEq_('search 1', notesSearchTerm_('What did we save about the locker?'), 'the locker');
assertEq_('search 2', notesSearchTerm_('notes locker'), 'locker');
assertEq_('search 3', notesSearchTerm_("what's saved about wifi"), 'wifi');
assertEq_('search none', notesSearchTerm_('How much did we spend'), null);
assertEq_('typo remind', (commandTypoSuggestion_('remnd Kabir tomorrow') || {}).w, 'remind');
assertEq_('typo notes', (commandTypoSuggestion_('notess locker') || {}).w, 'notes');
assertEq_('typo delete', (commandTypoSuggestion_('delet') || {}).w, 'delete');
assertEq_('exact command no hint', commandTypoSuggestion_('remind me tomorrow'), null);
assertEq_('digits no hint', commandTypoSuggestion_('Remit 500'), null);
assertEq_('past tense no hint', commandTypoSuggestion_('Deleted that already'), null);
assertEq_('ordinary words no hint', commandTypoSuggestion_('Good morning'), null);
assertEq_('redact aadhaar', redactForAi_('my aadhaar 1234 5678 9012 spent 450'), 'my aadhaar [number] spent 450');
assertEq_('redact long number', redactForAi_('acct 123456789012 paid'), 'acct [number] paid');
assertEq_('amounts kept', redactForAi_('Car 450000 and 500000'), 'Car 450000 and 500000');
assertEq_('redact email', redactForAi_('mail a@b.com now'), 'mail [email] now');
assertEq_('redact password', redactForAi_('gmail password is Abc123x'), 'gmail password [hidden]');
assertEq_('help memory topic', helpTopicFromText_('help notes'), 'MEMORY');
assertEq_('cap default', aiMonthlyCapDefault_(), 150);
return true;
}

function aiMonthlyCapDefault_() { return 150; }

/* ========================================================================== */
/* LAST ENTRY — "done for this cycle" for renewals and reminders                  */
/*   Column LastEntry (PASSWORD_VAULT renewal rows and reminders_ai) holds the     */
/*   date you renewed / paid / finished. A reminder is skipped when that date      */
/*   falls inside the window before the NEXT due date (renewals: 120 days). Next    */
/*   year the due date moves on, the entry falls outside the window and reminders   */
/*   start again by themselves: nothing to reset.                                   */
/*   Set it by typing a date, or by WhatsApp: reply "done" to a reminder,            */
/*   "Renewed ICICI health insurance", "Done R3". UNDO takes the last one back.      */
/* ========================================================================== */

/** Pure: does this LastEntry date count as done for the occurrence due on nextIso? */
function entryCoversOccurrence_(entryIso, nextIso, repeat) {
if (!entryIso || !nextIso) return false;
const rep = String(repeat || 'YEARLY').toUpperCase();
const win = rep === 'DAILY' || rep === 'WEEKDAYS' ? 0 : rep === 'MONTH_END' ? 7 : rep === 'MONTHLY' ? 15 : rep === 'WEEKLY' ? 3 : 120;
return entryIso >= isoAddDays_(nextIso, -win) && entryIso <= isoAddDays_(nextIso, 45);
}

/** A Date cell, an ISO text, "5 Nov 2026", "05/11/2026": -> 'YYYY-MM-DD' or ''. Dates need a year. */
function lastEntryIso_(v) {
if (v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, IST_TZ_, 'yyyy-MM-dd');
const s = String(v == null ? '' : v).trim();
if (!s) return '';
return parseRenewalDate_(s) || '';
}

function lastEntryColumn_(sh, create) {
const lastColumn = Math.max(sh.getLastColumn(), 1);
const headers = sh.getRange(1, 1, 1, lastColumn).getDisplayValues()[0].map(function(h) { return normalizeVaultText_(h).replace(/[^a-z0-9]/g, ''); });
let idx = ['lastentry', 'lastdone', 'lastpaid', 'lastrenewed', 'renewedon'].reduce(function(f, n) { return f >= 0 ? f : headers.indexOf(n); }, -1);
if (idx < 0 && create) { sh.getRange(1, lastColumn + 1).setValue('LastEntry'); idx = lastColumn; }
return idx; // 0-based, or -1
}

function recentReminderStore_() {
try { const o = JSON.parse(String(props_().getProperty('RECENT_REMINDER_ITEMS') || '{}')); return o && typeof o === 'object' ? o : {}; } catch (caught_) { logCatch_('recentReminderStore_', caught_); return {}; }
}

/** Remembers what we just reminded this phone about, so a reply of "done" knows what it means. */
function rememberReminderSent_(phone, item) {
if (templatePreviewMode_()) return; // v19.69: a debug preview must not change what DONE / reply-to-reminder refer to
try {
const store = recentReminderStore_();
const h = sha256Hex_(cleanPhone_(phone)).slice(0, 6);
const cutoff = Date.now() - 14 * 86400000;
const list = (store[h] || []).filter(function(x) { return x.at > cutoff && !(x.k === item.k && String(x.ref) === String(item.ref)); });
list.push({k: item.k, ref: item.ref, label: String(item.label || '').slice(0, 80), due: item.due, at: Date.now()});
store[h] = list.slice(-5);
rememberReminderMessage_(item);
Object.keys(store).forEach(function(k) { store[k] = (store[k] || []).filter(function(x) { return x.at > cutoff; }); if (!store[k].length) delete store[k]; });
props_().setProperty('RECENT_REMINDER_ITEMS', JSON.stringify(store));
PROPS_MEMO_ = null;
} catch (caught_) { logCatch_('rememberReminderSent_', caught_);}
}

/** v19.59: remembers which renewal/reminder a given outgoing WhatsApp message was about (60 days). */
function rememberReminderMessage_(item) {
try {
const wamid = String(LAST_OUTBOUND_WAMID_ || '');
if (!wamid) return;
const p = props_();
const all = propsAll_();
const cutoff = Date.now() - 60 * 86400000;
Object.keys(all).forEach(function(k) {
if (k.indexOf('RMSG_') !== 0) return;
try { if (Number(JSON.parse(all[k]).at || 0) < cutoff) p.deleteProperty(k); } catch (caught_) { p.deleteProperty(k); }
});
p.setProperty('RMSG_' + sha256Hex_(wamid).slice(0, 20), JSON.stringify({k: item.k, ref: item.ref, label: String(item.label || '').slice(0, 80), due: item.due, at: Date.now()}));
PROPS_MEMO_ = null;
} catch (caught_) { logCatch_('rememberReminderMessage_', caught_); }
}

function reminderByWamid_(wamid) {
if (!wamid) return null;
try {
const raw = props_().getProperty('RMSG_' + sha256Hex_(String(wamid)).slice(0, 20));
return raw ? JSON.parse(raw) : null;
} catch (caught_) { logCatch_('reminderByWamid_', caught_); return null; }
}

function recentRemindersFor_(sender) {
const list = recentReminderStore_()[sha256Hex_(cleanPhone_(sender)).slice(0, 6)] || [];
const cutoff = Date.now() - 14 * 86400000;
return list.filter(function(x) { return x.at > cutoff; }).sort(function(a, b) { return b.at - a.at; });
}

/** Active renewals + reminders as candidates for a words-based "done". */
function doneCandidates_(ss) {
const out = [];
collectRenewals_(ss).forEach(function(r) { out.push({k: 'V', ref: r.rowNumber, label: r.label, hay: docNorm_(r.label), handled: r.handled}); });
if (ss.getSheetByName(REMINDER_SHEET_)) readReminderRows_(ss).filter(function(r) { return /^active$/i.test(r.status || 'Active'); }).forEach(function(r) { out.push({k: 'R', ref: r.id, label: r.what + (r.who ? ' (' + r.who + ')' : ''), hay: docNorm_(r.what + ' ' + r.who), handled: false}); });
return out;
}

/** Writes today's date into LastEntry. Returns {ok, label, error}. */
function markEntryDone_(ss, item, sender) {
const today = todayIst_();
let prev = '', prevStatus = '';
if (item.k === 'V') {
const sh = getVaultSheet_(ss);
if (!sh) return {ok: false, error: 'The PASSWORD_VAULT sheet was not found.'};
const cols = getVaultColumnMap_(sh);
const label = renewalLabel_({details: sh.getRange(item.ref, cols.RecordDetails + 1).getDisplayValue(), provider: sh.getRange(item.ref, cols.Provider + 1).getDisplayValue(), accountLabel: sh.getRange(item.ref, cols.AccountLabel + 1).getDisplayValue(), person: sh.getRange(item.ref, cols.Person + 1).getDisplayValue()});
if (item.label && label !== item.label) return {ok: false, error: 'The vault sheet changed since that reminder, so I did not mark anything. Please say which item, e.g. “Renewed ICICI health insurance”.'};
const c = lastEntryColumn_(sh, true);
const cell = sh.getRange(item.ref, c + 1);
prev = lastEntryIso_(cell.getValue());
// v19.59: identical rows (same label) are one renewal; mark every one of them.
let rowsToMark = [item.ref];
try { collectRenewals_(ss).forEach(function(r) { if (r.rows.indexOf(Number(item.ref)) >= 0) rowsToMark = r.rows.slice(); }); } catch (caught_) { logCatch_('markEntryDone_rows', caught_); }
rowsToMark.forEach(function(rn) {
const cl = sh.getRange(rn, c + 1);
try { cl.setNumberFormat('@'); } catch (caught_) { logCatch_('markEntryDone_', caught_);}
cl.setValue(today);
});
item = {k: 'V', ref: item.ref, label: label, rows: rowsToMark};
} else {
const sh = ss.getSheetByName(REMINDER_SHEET_);
const row = sh ? readReminderRows_(ss).filter(function(r) { return r.id.toUpperCase() === String(item.ref).toUpperCase(); })[0] : null;
if (!row) return {ok: false, error: 'I could not find reminder ' + item.ref + '.'};
if (!canManageReminder_(sender, row, ss)) return {ok: false, error: REMINDER_NOT_YOURS_};
const c = lastEntryColumn_(sh, true);
const cell = sh.getRange(row.rowNumber, c + 1);
prev = lastEntryIso_(cell.getValue());
try { cell.setNumberFormat('@'); } catch (caught_) { logCatch_('markEntryDone_', caught_);}
cell.setValue(today);
prevStatus = row.status;
if (String(row.repeat || 'ONCE').toUpperCase() === 'ONCE') sh.getRange(row.rowNumber, 7).setValue('Done');
item = {k: 'R', ref: row.id, label: row.what, once: String(row.repeat || 'ONCE').toUpperCase() === 'ONCE'};
}
try { props_().setProperty('LAST_DONE_MARK_' + sha256Hex_(cleanPhone_(sender)).slice(0, 6), JSON.stringify({k: item.k, ref: item.ref, label: item.label, prev: prev, prevStatus: prevStatus, once: item.once === true, rows: item.rows || null, at: Date.now()})); PROPS_MEMO_ = null; } catch (caught_) { logCatch_('markEntryDone_', caught_);}
appendWebhookLog_('ENTRY_MARKED_DONE', 'LastEntry set for ' + item.k + ' ' + item.ref, String(item.label).slice(0, 80), sender, '', null);
return {ok: true, label: item.label};
}

function undoEntryDone_(ss, sender) {
const key = 'LAST_DONE_MARK_' + sha256Hex_(cleanPhone_(sender)).slice(0, 6);
let m = null;
try { m = JSON.parse(String(props_().getProperty(key) || 'null')); } catch (caught_) { logCatch_('undoEntryDone_', caught_);}
if (!m || Date.now() - Number(m.at || 0) > 86400000) return 'There is nothing recent to undo.';
let sh, rowNumber = 0;
if (m.k === 'V') { sh = getVaultSheet_(ss); rowNumber = Number(m.ref); }
else { sh = ss.getSheetByName(REMINDER_SHEET_); const row = sh ? readReminderRows_(ss).filter(function(r) { return r.id.toUpperCase() === String(m.ref).toUpperCase(); })[0] : null; rowNumber = row ? row.rowNumber : 0; }
if (!sh || !rowNumber) return 'I could not find that item any more, so nothing was undone.';
const c = lastEntryColumn_(sh, false);
if (c < 0) return 'I could not find the LastEntry column.';
(m.k === 'V' && m.rows && m.rows.length ? m.rows : [rowNumber]).forEach(function(rn) { sh.getRange(rn, c + 1).setValue(m.prev || ''); });
if (m.k === 'R' && m.once) sh.getRange(rowNumber, 7).setValue(m.prevStatus || 'Active');
props_().deleteProperty(key); PROPS_MEMO_ = null;
return '↩️ Undone: “' + m.label + '” is active again and reminders will continue.';
}

function doneConfirm_(label) {
return '✅ Marked as done: ' + label + '.\nReminders for this round are paused; the next one stays scheduled by itself.\nSend UNDO to take it back.';
}

/** done / paid / renewed / done R3 / Renewed ICICI health insurance / UNDO. Returns true when handled. */
function handleDoneCommand_(sender, text, ss) {
const t = String(text || '');
const cache = CacheService.getScriptCache();
const hash = sha256Hex_(cleanPhone_(sender)).slice(0, 32);
const choiceKey = 'DONE_CHOICE_' + hash;
let pending = null;
try { pending = JSON.parse(cache.get(choiceKey) || 'null'); } catch (caught_) { logCatch_('handleDoneCommand_', caught_);}
const undo = /^\s*undo(?:\s+(?:done|that|it|renewal|last))?\s*[.!]*\s*$/i.test(t);
const bare = /^\s*(?:done|paid|renewed|completed|finished|it(?:'| i)?s done|done it)\s*[.!]*\s*$/i.test(t);
const byId = t.match(/^\s*(?:done|completed|finished)\s+R?(\d{1,4})\s*[.!]*\s*$/i);
const words = !byId && t.match(/^\s*(?:renewed|paid|done|completed|finished)\s+(?:the\s+|my\s+|our\s+)?([A-Za-z][A-Za-z'’ .&-]{2,80}?)\s*[.!]*\s*$/i);
const pick = pending && /^\s*(\d{1,2}|all)\s*[.!]*\s*$/i.test(t) ? t.trim().replace(/[.!]/g, '').toLowerCase() : null;
// v19.59: the user swiped to reply on one of our reminder messages: "done", "renewed", "paid", "yes", "already renewed"...
const replied = REPLY_TO_ID_ ? reminderByWamid_(REPLY_TO_ID_) : null;
const repliedDone = !!replied && /^\s*(?:yes|yep|yeah|ya|ok|okay|done|paid|renewed|completed|finished|already\b.*|(?:i|we)\b.*\b(?:renewed|paid|done|completed)\b.*)\s*[.!]*\s*$/i.test(t);
if (!undo && !bare && !byId && !words && !pick && !repliedDone) return false;
if (!isAuthenticatedSender_(sender, cache)) { sendWhatsAppMessage_(sender, '🔒 Send PIN followed by your PIN first.'); return true; }
if (undo) { sendWhatsAppMessage_(sender, undoEntryDone_(ss, sender)); return true; }
const finish = function(items) {
const done = [];
items.forEach(function(it) { const r = markEntryDone_(ss, it, sender); if (r.ok) done.push(r.label); else sendWhatsAppMessage_(sender, '⚠️ ' + r.error); });
if (done.length) sendWhatsAppMessage_(sender, done.length === 1 ? doneConfirm_(done[0]) : '✅ Marked as done:\n• ' + done.join('\n• ') + '\nReminders for this round are paused and restart by themselves next year. Send UNDO to take back the last one.');
return true;
};
if (repliedDone) return finish([replied]);
if (pick) {
cache.remove(choiceKey);
const list = pending.items || [];
if (pick === 'all') return finish(list);
const n = Number(pick);
if (n >= 1 && n <= list.length) return finish([list[n - 1]]);
sendWhatsAppMessage_(sender, 'Please reply with a number from the list, or ALL.');
cache.put(choiceKey, JSON.stringify(pending), 3600);
return true;
}
const askWhich = function(items, intro) {
cache.put(choiceKey, JSON.stringify({items: items.slice(0, 8)}), 3600);
sendWhatsAppMessage_(sender, intro + '\n' + items.slice(0, 8).map(function(x, i) { return (i + 1) + '. ' + x.label; }).join('\n') + '\n\nReply with a number, or ALL.');
return true;
};
if (bare) {
const recent = recentRemindersFor_(sender);
if (!recent.length) { sendWhatsAppMessage_(sender, 'I do not have a recent reminder for you to mark. Say which one, e.g. “Renewed ICICI health insurance” or “Done R3”.'); return true; }
if (recent.length === 1) return finish([recent[0]]);
return askWhich(recent, 'You had several reminders recently. Which one is done?');
}
if (byId) {
const id = 'R' + byId[1];
const exists = ss.getSheetByName(REMINDER_SHEET_) && readReminderRows_(ss).some(function(r) { return r.id.toUpperCase() === id; });
if (!exists) { sendWhatsAppMessage_(sender, 'I could not find reminder ' + id + '. Send REMINDERS to see the numbers.'); return true; }
return finish([{k: 'R', ref: id}]);
}
// words: "Renewed ICICI health insurance"
const ws = docNorm_(words[1]).split(' ').filter(function(w) { return w.length >= 2 && DOC_STOP_.indexOf(w) < 0 && UPLOAD_NOISE_.indexOf(w) < 0; });
if (!ws.length) return false;
const cands = doneCandidates_(ss).filter(function(c) { return ws.every(function(w) { return docHasWord_(c.hay, w); }); });
if (!cands.length) return false; // e.g. "Paid for lunch": not about a reminder, carry on as usual
if (cands.length === 1) return finish([cands[0]]);
return askWhich(cands, 'That matches several items. Which one is done?');
}

function testDoneLogic_() {
assertEq_('paid 60 days early covers', entryCoversOccurrence_('2026-10-05', '2026-12-04', 'YEARLY'), true);
assertEq_('last years late payment does not cover', entryCoversOccurrence_('2025-12-10', '2026-12-04', 'YEARLY'), false);
assertEq_('paid on due day covers', entryCoversOccurrence_('2026-12-04', '2026-12-04', 'YEARLY'), true);
assertEq_('paid a few days after covers', entryCoversOccurrence_('2026-12-06', '2026-12-04', 'YEARLY'), true);
assertEq_('typo far future does not cover', entryCoversOccurrence_('2030-01-01', '2026-12-04', 'YEARLY'), false);
assertEq_('resets next year', entryCoversOccurrence_('2026-10-05', '2027-12-04', 'YEARLY'), false);
assertEq_('monthly window', entryCoversOccurrence_('2026-11-20', '2026-12-01', 'MONTHLY') + '|' + entryCoversOccurrence_('2026-10-01', '2026-12-01', 'MONTHLY'), 'true|false');
assertEq_('empty entry', entryCoversOccurrence_('', '2026-12-04', 'YEARLY'), false);
assertEq_('iso text', lastEntryIso_('2026-10-05'), '2026-10-05');
assertEq_('text date', lastEntryIso_('5 Oct 2026'), '2026-10-05');
assertEq_('no year is ignored', lastEntryIso_('5 Oct'), '');
assertEq_('blank', lastEntryIso_(''), '');
const it = [{label: 'X', date: '2026-12-04', handled: true}, {label: 'Y', date: '2026-12-04'}];
assertEq_('handled skipped', renewalsDue_(it, '2026-11-04', [1, 7, 30], {}).map(function(d) { return d.item.label; }).join(','), 'Y');
const rows = [{id: 'R1', what: 'a', date: '2026-12-04', repeat: 'YEARLY', before: '', status: 'Active', lastEntry: '2026-12-01'}, {id: 'R2', what: 'b', date: '2026-12-04', repeat: 'YEARLY', before: '', status: 'Active', lastEntry: '2025-12-10'}, {id: 'R3', what: 'c', date: '2026-12-04', repeat: 'ONCE', before: '', status: 'Active', lastEntry: '2026-11-01'}];
assertEq_('reminder rows skip when handled', reminderDueItems_(rows, '2026-12-04').map(function(d) { return d.row.id; }).join(','), 'R2');
return true;
}

function testMultiUpload_() {
assertEq_('split one', splitDocLinks_('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view').length, 1);
assertEq_('split two', splitDocLinks_('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view\nhttps://drive.google.com/file/d/2AbCdEfGhIjKlMnOpQrStUv/view').length, 2);
assertEq_('split junk', splitDocLinks_('hello world').length, 0);
assertEq_('side front', uploadSide_('Asha car RC front'), 'front');
assertEq_('side page', uploadSide_('Passport page 2'), 'page 2');
assertEq_('side none', uploadSide_('ICICI debit card'), '');
assertEq_('append', uploadIsAppend_('Add Asha car RC back') && uploadIsAppend_('also the back') && !uploadIsAppend_('Asha car RC'), true);
assertEq_('label ignores side', parseUploadLabel_('Asha car RC front').label, 'Asha car RC');
assertEq_('label ignores add', parseUploadLabel_('Add Asha car RC back').label, 'Asha car RC');
return true;
}

function testMultiExpense_() {
const f = function(t) { const r = deterministicMultiExpense_(t); return r ? r.map(function(x) { return x.category + ':' + x.amount; }).join('|') : 'null'; };
assertEq_('amount first', f('50 veggies 83 milk'), 'Vegetables:50|Groceries:83');
assertEq_('amount last', f('milk 83 petrol 2000'), 'Groceries:83|Fuel:2000');
assertEq_('comma', f('milk 83, 2000 petrol'), 'Groceries:83|Fuel:2000');
assertEq_('and', f('450 milk and 30 bread'), 'Groceries:450|Groceries:30');
assertEq_('single is not multi', f('Groceries 450'), 'null');
assertEq_('unknown word falls to AI', f('50 xyzzy 83 milk'), 'null');
assertEq_('question not parsed', f('how much 50 milk 83?'), 'null');
assertEq_('date style number not parsed', f('milk 50 on 2 Nov'), 'null');
assertEq_('mixed start and end', f('50 milk petrol 80'), 'null');
return true;
}

/* ========================================================================== */
/* CORRECTIONS + REMINDER MOVES (v19.30)                                        */
/*   "Actually 950" / "make it 950" / "that was cash"  -> fixes your last expense */
/*   "Move it to Friday" / "Postpone R3 by 2 days" / "Remind me again tomorrow"   */
/*   -> moves a one-time reminder (repeating ones are left alone).              */
/* ========================================================================== */

/** Pure: "Actually 950 not 850" -> {amount, word}; "that was cash" -> {method}; else null. */
function parseExpenseCorrection_(text, todayIsoArg) {
const t = String(text || '').trim().replace(/[.!]+$/, '');
if (!t || t.length > 80 || /\?/.test(t)) return null;
const lead = '(?:actually|no|nope|oops|sorry|correction|wait|make it|change it to|change that to|should be|it should be|it was|it is|that was|that is|thats|that\'s)';
const amt = '(?:₹\\s*|rs\\.?\\s*)?(\\d[\\d,]*(?:\\.\\d{1,2})?\\s*(?:k|lakh|lakhs|lac|lacs)?)';
let m = t.match(new RegExp('^' + lead + '[\\s,:-]+(?:it\\s+)?(?:was\\s+|is\\s+)?' + amt + '(?:\\s+(?:not|instead of)\\s+.*)?$', 'i'));
if (!m) m = t.match(new RegExp('^(?:actually|no|oops|sorry)[\\s,:-]+(?:the\\s+)?([a-z][a-z ]{1,24}?)\\s+(?:was|is|cost|were)\\s+' + amt + '(?:\\s+(?:not|instead of)\\s+.*)?$', 'i'));
if (m) {
const raw = String(m[m.length - 1]).replace(/[₹,\s]/g, '').toLowerCase();
let amount = Number(raw.replace(/(?:k|lakh|lakhs|lac|lacs)$/i, ''));
if (/k$/.test(raw)) amount *= 1000; else if (/(lakh|lakhs|lac|lacs)$/.test(raw)) amount *= 100000;
if (Number.isFinite(amount) && amount > 0) return {amount: amount, word: m.length === 3 ? String(m[1]).trim().toLowerCase() : ''};
}
m = t.match(/^(?:actually\s+|no,?\s+)?(?:that|it|this)\s+(?:was|is)\s+(?:paid\s+)?(?:by\s+|in\s+|through\s+|via\s+)?(cash|upi|gpay|google pay|phonepe|paytm|credit card|debit card|card|bank transfer|net ?banking|neft|imps)(?:\s*,?\s*(?:not|instead of)\s+[a-z ]+)?$/i);
if (!m) m = t.match(/^(?:actually\s+)?paid\s+(?:by\s+|in\s+|through\s+|via\s+)(cash|upi|gpay|google pay|phonepe|paytm|credit card|debit card|card|bank transfer|net ?banking)$/i);
if (m) {
const pm = normalizePaymentMethod_(m[1]) || (/^card$/i.test(m[1]) ? 'Credit Card' : '');
if (pm) return {method: pm};
}
// v19.40: "that was yesterday", "date should be 5 Nov" / "that was vegetables, not groceries", "change the category to Home"
const lead2 = '(?:actually\\s+|no,?\\s+|oops,?\\s+)?';
const dm = t.match(new RegExp('^' + lead2 + '(?:(?:that|it|this)\\s+(?:was|is)|make\\s+it|change\\s+(?:the\\s+)?date\\s+to|date\\s+(?:was|should\\s+be|is)|should\\s+be|it\\s+should\\s+be|paid)\\s+(?:on\\s+)?(.+?)\\s*$', 'i'));
if (dm) { const iso = expenseDateFromPhrase_(dm[1], todayIsoArg || todayIst_()); if (iso) return {date: iso}; }
const cm = t.match(new RegExp('^' + lead2 + '(?:(?:that|it|this)\\s+(?:was|is)(?:\\s+for)?|make\\s+it|change\\s+(?:the\\s+)?category\\s+to|category\\s+(?:was|should\\s+be|is)|should\\s+be|it\\s+should\\s+be|put\\s+(?:it|that)\\s+(?:under|in))\\s+([a-z][a-z &]{1,28}?)(?:\\s*,?\\s*(?:not|instead of)\\s+([a-z][a-z &]{1,28}))?$', 'i'));
if (cm) { const cat = categoryFromWordStrict_(cm[1]); if (cat) return {category: cat, from: cm[2] ? String(cm[2]).trim().toLowerCase() : ''}; }
return null;
}

/** Fixes the amount or payment method of the sender's last expense message (within 24h). Returns true when handled. */
function handleExpenseCorrection_(sender, text, messageId, ss, authenticated, pre) {
const fix = pre && pre.fix ? pre.fix : parseExpenseCorrection_(text);
if (!fix) return false;
const sh = ss.getSheetByName(CFG.EXPENSE_SHEET);
if (!sh || sh.getLastRow() < 2) return false;
if (!authenticated) { sendWhatsAppMessage_(sender, '🔒 Editing requires authentication for this phone. Send PIN followed by your PIN.'); return true; }
const lock = LockService.getScriptLock();
lock.waitLock(10000);
let reply = '';
try {
const found = findLastExpenseBatch_(sh, sender);
if (found.error) return false; // nothing recent to correct: let the message take its normal route
const col = found.col;
if (pre && pre.batchId && String(found.rows[0].values[col.SourceMessageID] || '').trim() !== String(pre.batchId)) return false; // a newer expense arrived since the question
const stamp = found.rows[0].values[col.Timestamp];
const loggedAt = stamp instanceof Date ? stamp.getTime() : Date.parse(String(stamp));
if (!Number.isFinite(loggedAt) || now_().getTime() - loggedAt > EDIT_WINDOW_MS_) return false;
let targets = found.rows;
if (pre && pre.pickIdx && found.rows[pre.pickIdx - 1]) targets = [found.rows[pre.pickIdx - 1]];
if (targets.length > 1) {
const w = fix.word || fix.from || '';
const hit = w ? targets.filter(function(r) { return (String(r.values[col.Category]) + ' ' + String(r.values[col['Item Description']])).toLowerCase().indexOf(w) >= 0; }) : [];
if (hit.length === 1) targets = hit;
else if (fix.method || fix.date) targets = found.rows; // payment method and date apply to the whole message
else {
setPending_(sender, {kind: 'CORR_PICK', fix: fix, batchId: String(found.rows[0].values[col.SourceMessageID] || '').trim()});
reply = 'Your last message had ' + found.rows.length + ' items:\n' + found.rows.map(function(r, i) { return (i + 1) + '. ₹' + r.values[col.Amount] + ' ' + r.values[col.Category]; }).join('\n') + '\nTell me which one, e.g. “Actually ' + String(found.rows[0].values[col.Category]).toLowerCase() + ' was 950”, or use EDIT with the full corrected message.';
}
}
if (reply && /Your last message had/.test(reply)) reply += '\nOr just reply with the number.';
if (!reply) {
const editedOn = Utilities.formatDate(now_(), IST_TZ_, 'd MMM yyyy');
const lines = [];
targets.forEach(function(r) {
const v = r.values;
const set = function(name, value) { if (col[name] !== undefined) sh.getRange(r.rowNumber, col[name] + 1).setValue(value); };
let note = '';
if (fix.amount !== undefined) {
set('Amount', fix.amount);
note = 'Corrected ' + editedOn + ' (amount was ₹' + v[col.Amount] + ')';
lines.push('Changed ' + String(v[col.Category]).toLowerCase() + ' from ₹' + v[col.Amount] + ' to ₹' + fix.amount + '.');
} else if (fix.date) {
const oldDate = cellDateText_(v[col.ExpenseDate]);
set('ExpenseDate', fix.date);
note = 'Corrected ' + editedOn + ' (date was ' + (oldDate || 'blank') + ')';
lines.push('Changed date for ' + String(v[col.Category]).toLowerCase() + ' ₹' + v[col.Amount] + ' from ' + (oldDate ? formatExpenseDateForMessage_(oldDate) : 'blank') + ' to ' + formatExpenseDateForMessage_(fix.date) + '.');
} else if (fix.category) {
const oldCat = String(v[col.Category] || '');
set('Category', fix.category);
set('BudgetBucket', fix.category === 'Education' ? 'Education' : (fix.category === 'Vacation' ? 'Vacation' : 'Recurring'));
const wasRecurring = String(v[col.IsRecurring] || '').trim().toLowerCase() === 'yes';
const kept = wasRecurring === expenseRecurringByPolicy_(oldCat, false) ? expenseRecurringByPolicy_(fix.category, false) : wasRecurring; // keep a one-time override the user chose
set('IsRecurring', kept ? 'Yes' : 'No');
set('IncludeInRetirementBaseline', kept ? 'Yes' : '');
if (/^miscellaneous$/i.test(oldCat)) set('NeedsReview', 'No');
note = 'Corrected ' + editedOn + ' (category was ' + oldCat + ')';
lines.push('Changed category for ₹' + v[col.Amount] + ' from ' + oldCat + ' to ' + fix.category + '.');
} else {
set('PaymentMethod', fix.method);
note = 'Corrected ' + editedOn + ' (payment was ' + v[col.PaymentMethod] + ')';
lines.push('Changed payment for ' + String(v[col.Category]).toLowerCase() + ' ₹' + v[col.Amount] + ' from ' + v[col.PaymentMethod] + ' to ' + fix.method + '.');
}
const prev = col.ReviewNotes !== undefined ? String(v[col.ReviewNotes] || '') : '';
set('ReviewNotes', sanitizeSheetText_((prev ? prev + '; ' : '') + note).slice(0, 500));
appendWebhookLog_('EXPENSE_CORRECTED', 'Last expense corrected by sender', 'row=' + r.rowNumber + '; ' + note, sender, messageId, null);
});
reply = '✏️ ' + lines.join('\n') + '\nReply EDIT <new message> to change more.';
}
} finally {
lock.releaseLock();
}
sendWhatsAppMessage_(sender, reply);
return true;
}

/** Pure: reminder-move phrasing -> {target:'R3'|'it'|'words', words, to:{date phrase}|by:{n,unit}} or null. */
function parseReminderMove_(text) {
const t = String(text || '').trim().replace(/[.!]+$/, '');
if (!t || t.length > 120 || /\?/.test(t)) return null;
let m = t.match(/^(?:please\s+)?(?:remind me again|remind me later|snooze(?:\s+(?:it|that|this|r\d+))?|remind (?:me\s+)?(?:about\s+)?(?:it|that|this)\s+again)\s*(?:(?:on|till|until|to|for)\b)?\s*(.*)$/i);
if (m) { const rest = m[1].trim(); const id = t.match(/\b(r\d+)\b/i); return {target: id ? id[1].toUpperCase() : 'it', words: '', phrase: rest || 'tomorrow'}; }
m = t.match(/^(?:please\s+)?(?:move|postpone|push|shift|reschedule|delay)\s+(?:the\s+)?(?:(r\d+)\b|(it|that|this)\b|(.+?)\s+reminder\b|reminder\s+(?:for|about)\s+(.+?)(?=\s+(?:to|by|till|until|for|on)\b))(?:\s+reminder)?\s*(?:(?:to|till|until|for|on)\s+(.+)|by\s+(\d{1,3})\s*(day|days|week|weeks)|by\s+(a|one)\s+(day|week))$/i);
if (!m) return null;
const target = m[1] ? m[1].toUpperCase() : m[2] ? 'it' : 'words';
const words = String(m[3] || m[4] || '').trim().toLowerCase();
if (m[5]) return {target: target, words: words, phrase: m[5].trim()};
const n = m[6] ? Number(m[6]) : 1;
const unit = String(m[7] || m[9] || '').toLowerCase();
return {target: target, words: words, by: {n: n, days: /^week/.test(unit) ? n * 7 : n}};
}

/** Remembers the reminder this sender last created/moved, so "move it" has something to point at. */
function rememberLastReminder_(sender, id) {
try { CacheService.getScriptCache().put('LAST_REM_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32), String(id), 21600); } catch (caught_) { logCatch_('rememberLastReminder_', caught_); }
}

function handleReminderMove_(sender, text, ss) {
const mv = parseReminderMove_(text);
if (!mv) return false;
const sh = ss.getSheetByName(REMINDER_SHEET_);
if (!sh || sh.getLastRow() < 2) return false;
const rows = readReminderRows_(ss).filter(function(r) { return /^(active|done)$/i.test(r.status || 'Active'); });
let row = null;
if (/^R\d+$/.test(mv.target)) row = rows.filter(function(r) { return r.id.toUpperCase() === mv.target; })[0];
else if (mv.target === 'it') {
let id = '';
try { id = String(CacheService.getScriptCache().get('LAST_REM_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32)) || ''); } catch (caught_) { logCatch_('handleReminderMove_', caught_); }
if (!id) { const rec = recentRemindersFor_(sender).filter(function(x) { return x.k === 'R'; })[0]; if (rec) id = String(rec.ref); }
if (id) row = rows.filter(function(r) { return r.id.toUpperCase() === id.toUpperCase(); })[0];
if (!row) return false; // "move it" with nothing to point at: not ours (could be anything)
} else {
const ws = mv.words.split(/\s+/).filter(function(w) { return w.length > 2 && ['the', 'for', 'about'].indexOf(w) < 0; });
const hits = ws.length ? rows.filter(function(r) { const h = r.what.toLowerCase(); return ws.every(function(w) { return h.indexOf(w) >= 0; }); }) : [];
if (hits.length === 1) row = hits[0];
else if (!hits.length) return false;
else { setPending_(sender, {kind: 'MOVE_PICK', ids: hits.slice(0, 6).map(function(r) { return r.id; }), phrase: mv.phrase || '', days: mv.by ? mv.by.days : 0}); sendWhatsAppMessage_(sender, 'That matches ' + hits.length + ' reminders:\n' + hits.slice(0, 6).map(function(r) { return r.id + ' — ' + r.what; }).join('\n') + '\nTell me which, e.g. “Move ' + hits[0].id + ' to Friday”.'); return true; }
}
if (!row) { sendWhatsAppMessage_(sender, 'I could not find that reminder. Send REMINDERS to see the list.'); return true; }
if (!canManageReminder_(sender, row, ss)) { sendWhatsAppMessage_(sender, REMINDER_NOT_YOURS_); return true; }
if (!/^ONCE$/i.test(row.repeat || 'ONCE')) {
sendWhatsAppMessage_(sender, 'Reminder ' + row.id + ' (' + row.what + ') repeats ' + String(row.repeat).toLowerCase() + ', so I will not move it. Reply “Done ' + row.id + '” for this round, or “Cancel reminder ' + row.id.slice(1) + '” and set a new one.');
return true;
}
const today = todayIst_();
let iso = '';
if (mv.by) {
const base = /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.date >= today ? row.date : today;
iso = isoAddDays_(base, mv.by.days);
} else {
const d = reminderFindDate_(mv.phrase, today);
iso = d && d.iso || '';
}
if (!iso || iso < today) { sendWhatsAppMessage_(sender, 'I could not work out the new date. Try “Move ' + row.id + ' to Friday”, “to 20 Dec” or “by 2 days”.'); return true; }
const lock = LockService.getScriptLock();
lock.waitLock(10000);
try {
const dateCell = sh.getRange(row.rowNumber, 4);
dateCell.setNumberFormat('@');
dateCell.setValue(iso);
sh.getRange(row.rowNumber, 7).setValue('Active');
sh.getRange(row.rowNumber, 8).setValue('');
// v19.83: a reminder marked done and then moved must fire again, so its done-marker is cleared too.
try { const lc = lastEntryColumn_(sh, false); if (lc >= 0) sh.getRange(row.rowNumber, lc + 1).setValue(''); } catch (caught_) { logCatch_('reminderMoveLastEntry', caught_); }
} finally { lock.releaseLock(); }
rememberLastReminder_(sender, row.id);
appendWebhookLog_('REMINDER_MOVED', 'Reminder moved by sender', row.id + ': ' + row.date + ' -> ' + iso, sender, '', null);
sendWhatsAppMessage_(sender, '📅 Reminder ' + row.id + ' moved: ' + row.what + '\nNow: ' + formatExpenseDateForMessage_(iso) + (row.date ? ' (was ' + row.date + ')' : ''));
return true;
}

function testV30_() {
assertEq_('c amount', JSON.stringify(parseExpenseCorrection_('Actually 950')), JSON.stringify({amount: 950, word: ''}));
assertEq_('c amount not', (parseExpenseCorrection_('actually 950 not 850') || {}).amount, 950);
assertEq_('c make it', (parseExpenseCorrection_('make it 1.5k') || {}).amount, 1500);
assertEq_('c word', JSON.stringify(parseExpenseCorrection_('Actually groceries was 950')), JSON.stringify({amount: 950, word: 'groceries'}));
assertEq_('c method', (parseExpenseCorrection_('That was cash, not UPI') || {}).method, 'Cash');
assertEq_('c plain expense not a correction', parseExpenseCorrection_('Groceries 950'), null);
assertEq_('c bare number not a correction', parseExpenseCorrection_('950'), null);
assertEq_('c question', parseExpenseCorrection_('actually how much was it?'), null);
assertEq_('m it', JSON.stringify(parseReminderMove_('Move it to Friday')), JSON.stringify({target: 'it', words: '', phrase: 'Friday'}));
assertEq_('m id by', JSON.stringify(parseReminderMove_('Postpone R3 by 2 days')), JSON.stringify({target: 'R3', words: '', by: {n: 2, days: 2}}));
assertEq_('m words', (parseReminderMove_('Move the insurance reminder to 20 Dec') || {}).words, 'insurance');
assertEq_('m again', (parseReminderMove_('Remind me again tomorrow') || {}).phrase, 'tomorrow');
assertEq_('m not', parseReminderMove_('Move the sofa to the left'), null);
const t = '2026-11-04';
assertEq_('next week', reminderFindDate_('pay rent next week', t).iso, '2026-11-11');
assertEq_('next month', reminderFindDate_('pay rent next month', t).iso, '2026-12-04');
assertEq_('next month clamp', reminderFindDate_('next month', '2026-01-31').iso, '2026-02-28');
assertEq_('weekend', reminderFindDate_('this weekend', t).iso, '2026-11-07');
assertEq_('weekend on sat', reminderFindDate_('this weekend', '2026-11-07').iso, '2026-11-07');
assertEq_('weekend on sun', reminderFindDate_('this weekend', '2026-11-08').iso, '2026-11-08');
assertEq_('month end', reminderFindDate_('by month end', '2026-11-09').iso, '2026-11-30');
assertEq_('on the 12th', reminderFindDate_('dentist on the 12th', '2026-11-09').iso, '2026-11-12');
assertEq_('on the 5th rolls', reminderFindDate_('fees on the 5th', '2026-11-09').iso, '2026-12-05');
assertEq_('on the 5th dec year roll', reminderFindDate_('fees on the 5th', '2026-12-09').iso, '2027-01-05');
assertEq_('on the 31st short month', reminderFindDate_('rent by the 31st', '2026-11-09').iso, '2026-11-30');
assertEq_('end of month', reminderFindDate_('by end of month', t).iso, '2026-11-30');
assertEq_('verbless', naturalReminderRewrite_('Kabir exam 15 dec'), 'Remind Kabir exam 15 dec');
assertEq_('verbless poss', naturalReminderRewrite_("Kabir's exam is on 15 December"), 'Remind Kabir exam 15 December');
assertEq_('verbless appt', naturalReminderRewrite_('Meena appointment next Friday'), 'Remind Meena appointment next Friday');
assertEq_('verbless none', naturalReminderRewrite_('exam 15 dec'), '');
return true;
}

