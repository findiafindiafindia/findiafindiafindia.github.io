/* ========================================================================== */
/* V19 ADDITIONS: per-expense recurrence wording, retirement trigger installer  */
/* ========================================================================== */

const ONE_TIME_WORDING_RE_ = /\b(one[- ]?time|non[- ]?recurring|not recurring|once only|one[- ]?off)\b/i;

/** Single source of truth for the recurrence policy (logging path). */
function expenseRecurringByPolicy_(category, explicitOneTime) {
return !(category === 'Education' || category === 'Vacation' || category === 'Tax' || explicitOneTime === true);
}

/**
* Does the "one-time" wording apply to THIS expense? With one item the whole message counts.
* With several items only the clause that mentions the item's amount (or description) counts, so
* "500 groceries and 2000 home repair one-time" marks only the repair. Returns
* {applies, ambiguous}: ambiguous means one-time wording exists but could not be tied to this item.
*/
function oneTimeWordingForItem_(message, itemCount, amount, description) {
const msg = String(message || '');
if (!ONE_TIME_WORDING_RE_.test(msg)) return {applies: false, ambiguous: false};
if (itemCount <= 1) return {applies: true, ambiguous: false};
if (ONE_TIME_WORDING_RE_.test(String(description || ''))) return {applies: true, ambiguous: false};
const clauses = msg.replace(/(\d),(?=\d{3}\b)/g, '$1').split(/[\n;,]+|\s+and\s+|\s+&\s+|\s+plus\s+|\s+also\s+/i);
const amt = Number(amount);
const amtRe = Number.isFinite(amt) && amt > 0 ? new RegExp('(^|[^0-9.])' + String(amt).replace('.', '\\.') + '(?![0-9])') : null;
const words = String(description || '').toLowerCase().split(/[^a-z0-9]+/).filter(function(w) { return w.length >= 4; });
for (let i = 0; i < clauses.length; i++) {
const c = clauses[i];
const mine = (amtRe && amtRe.test(c)) || words.some(function(w) { return c.toLowerCase().indexOf(w) >= 0; });
if (mine && ONE_TIME_WORDING_RE_.test(c)) return {applies: true, ambiguous: false};
}
// Wording in a clause with no amount at all (e.g. "..., both are one-time") belongs to no single item: flag, do not guess.
return {applies: false, ambiguous: clauses.some(function(c) { return ONE_TIME_WORDING_RE_.test(c) && !/\d/.test(c); })};
}

function testRecurrencePerItem_() {
const mixed = 'Spent 500 on groceries and 2000 on home repair one-time';
const r = validateExpenses_([{amount: 500, category: 'Groceries', description: 'groceries'}, {amount: 2000, category: 'Home', description: 'home repair'}], mixed);
assertEq_('mixed: groceries recurring', r[0].isRecurring, true);
assertEq_('mixed: one-time repair non-recurring', r[1].isRecurring, false);
const rev = validateExpenses_([{amount: 2000, category: 'Home', description: 'home repair'}, {amount: 500, category: 'Groceries', description: 'groceries'}], 'one-time 2000 on home repair and 500 groceries');
assertEq_('order independent: repair non-recurring', rev[0].isRecurring, false);
assertEq_('order independent: groceries recurring', rev[1].isRecurring, true);
const one = validateExpenses_([{amount: 80, category: 'Home', description: 'home fuse'}], 'home fuse 80 one-time');
assertEq_('single one-time', one[0].isRecurring, false);
const plain = validateExpenses_([{amount: 80, category: 'Home', description: 'home fuse'}], 'home fuse 80');
assertEq_('single plain recurring', plain[0].isRecurring, true);
assertEq_('education non-recurring', validateExpenses_([{amount: 50000, category: 'Education', description: 'fees'}], 'fees 50000')[0].isRecurring, false);
assertEq_('tax non-recurring', validateExpenses_([{amount: 50000, category: 'Tax', description: 'income tax'}], 'income tax 50000')[0].isRecurring, false);
assertEq_('electricity recurring', validateExpenses_([{amount: 3000, category: 'Utilities', description: 'electricity bill'}], 'electricity bill 3000')[0].isRecurring, true);
const bad = validateExpenses_([{amount: null, category: 'Groceries', description: 'groceries'}], 'groceries');
assertEq_('invalid amount flagged for review', bad[0].needsReview, true);
assertEq_('invalid amount stays blank', bad[0].amount, '');
return true;
}

/**
* Signed growth strings for the daily summary. Spending UP is shown with a red circle, DOWN with a green
* circle, unchanged with a white circle. prev <= 0 (no earlier data) gives n/a.
*/
function expenseGrowthText_(current, previous) {
const cur = Number(current) || 0, prev = Number(previous) || 0;
if (!(prev > 0)) return {pct: 'n/a', perMonth: 'n/a'};
const diff = cur - prev;
const sign = diff > 0 ? '+' : (diff < 0 ? '-' : '');
const marker = diff > 0 ? '\uD83D\uDD34' : (diff < 0 ? '\uD83D\uDFE2' : '\u26AA');
const pct = Math.abs(diff / prev * 100).toFixed(1);
const perMonth = Math.round(Math.abs(diff) / 12).toLocaleString('en-IN');
return {pct: marker + ' ' + sign + pct + '%', perMonth: sign + '\u20B9' + perMonth};
}

function testExpenseGrowthText_() {
assertEq_('growth up', JSON.stringify(expenseGrowthText_(789878, 745000)), JSON.stringify({pct: '\uD83D\uDD34 +6.0%', perMonth: '+\u20B93,740'}));
assertEq_('growth down', JSON.stringify(expenseGrowthText_(700000, 720000)), JSON.stringify({pct: '\uD83D\uDFE2 -2.8%', perMonth: '-\u20B91,667'}));
assertEq_('no earlier data', JSON.stringify(expenseGrowthText_(500000, 0)), JSON.stringify({pct: 'n/a', perMonth: 'n/a'}));
assertEq_('flat', JSON.stringify(expenseGrowthText_(1000, 1000)), JSON.stringify({pct: '\u26AA 0.0%', perMonth: '\u20B90'}));
return true;
}

/* ========================================================================== */
/* EXPENSE EDIT:  EDIT <corrected message>                                      */
/* Replaces the sender's most recent logged message (all its items), only if it */
/* was logged within the last 24 hours and the corrected message has the same   */
/* number of expenses. Rows are updated in place (ExpenseID/Timestamp/source    */
/* message ID are kept); the previous values are recorded in ReviewNotes.       */
/* ========================================================================== */

const EDIT_WINDOW_MS_ = 24 * 3600000;

function parseEditCommand_(text) {
const m = String(text || '').match(/^\s*EDIT(?:\s+([\s\S]*))?$/i);
if (!m) return null;
return {body: String(m[1] || '').trim()};
}

/** Locates the sender's last logged message. Returns {rows:[{rowNumber, values}], headersMap, sheet} or {error}. */
function findLastExpenseBatch_(sh, sender) {
const last = sh.getLastRow();
if (last < 2) return {error: 'none'};
const width = sh.getLastColumn();
const headers = sh.getRange(1, 1, 1, width).getDisplayValues()[0].map(function(h) { return String(h || '').trim(); });
const col = {};
headers.forEach(function(h, i) { col[h] = i; });
if (col['Phone Number'] === undefined || col.SourceMessageID === undefined || col.Timestamp === undefined) return {error: 'schema'};
const data = sh.getRange(2, 1, last - 1, width).getValues();
const me = maskPhone_(sender);
let batchId = '';
if (REPLY_TO_ID_) {
// The user swiped to reply on a message: only an expense confirmation we sent (AckMessageID) counts.
if (col.AckMessageID === undefined) return {error: 'noack'};
for (let i = data.length - 1; i >= 0; i--) {
if (String(data[i][col.AckMessageID] || '').trim() === REPLY_TO_ID_ && String(data[i][col['Phone Number']]).trim() === me) { batchId = String(data[i][col.SourceMessageID] || '').trim(); break; }
}
if (!batchId) return {error: 'noack'};
} else {
for (let i = data.length - 1; i >= 0; i--) {
if (String(data[i][col['Phone Number']]).trim() === me && String(data[i][col.SourceMessageID] || '').trim()) {
batchId = String(data[i][col.SourceMessageID]).trim();
break;
}
}
}
if (!batchId) return {error: 'none'};
const rows = [];
data.forEach(function(r, i) {
if (String(r[col.SourceMessageID] || '').trim() === batchId && String(r[col['Phone Number']]).trim() === me) rows.push({rowNumber: i + 2, values: r});
});
return {rows: rows, col: col};
}

function expenseEditLine_(label, amount, category, date) {
const amt = amount === '' || amount == null ? 'Amount missing' : '₹' + Number(amount).toLocaleString('en-IN');
return label + ' ' + amt + ' — ' + category + ' (' + date + ')';
}

function editDateText_(v) {
if (v instanceof Date) return Utilities.formatDate(v, IST_TZ_, 'yyyy-MM-dd');
return String(v == null ? '' : v);
}

/** Strict: only a bare DELETE (optionally "DELETE LAST", "DELETE LAST EXPENSE"...) is a delete command. */
function isDeleteCommand_(text) {
return /^\s*DELETE(?:\s+(?:THE\s+)?(?:LAST|IT|EXPENSE|ENTRY)(?:\s+(?:EXPENSE|ENTRY))?)?\s*[.!]*\s*$/i.test(String(text || ''));
}

/** v19.83: "delete groceries 450", "cancel milk 50", "remove last expense", "hata do" must never be logged as a NEW expense. While deleting is off they get the same clear refusal as DELETE. */
function handleDeleteLikeExpenseWording_(sender, text) {
const t = String(text || '').trim();
if (!/^\s*(?:please\s+|pls\s+)?(?:delete|remove|cancel|undo|hata\w*|mita\w*|galat\s+entry|wrong\s+entry)\b/i.test(t)) return false;
if (/\b(?:reminders?|notes?|alias(?:es)?|files?|documents?|renewals?|proposals?|review|R\d+)\b/i.test(t)) return false;
if (!/\d/.test(t) && !/\b(?:expense|entry|last|it|that|ye|yeh|isko|kar\s+do)\b/i.test(t)) return false;
if (expenseDeleteAllowed_()) return false;
securityEvent_('EXPENSE_DELETE_BLOCKED', 'Delete-style message refused (deleting by WhatsApp is turned off) from ' + logPhone_(sender), sender, false);
sendWhatsAppMessage_(sender, '🔒 Deleting expenses by WhatsApp is turned off, so nothing was changed and nothing new was logged. To fix a mistake send EDIT <new message> within 24 hours, or ask the owner to remove the row in the sheet.');
return true;
}

/** DELETE: removes every row of the sender's last logged message (24-hour window, same as EDIT). Returns true when handled. */
function handleExpenseDeleteCommand_(sender, text, messageId, ss, authenticated) {
if (!isDeleteCommand_(text)) return false;
if (!authenticated) {
sendWhatsAppMessage_(sender, '🔒 Deleting requires authentication for this phone. Send PIN followed by your PIN.');
return true;
}
if (!expenseDeleteAllowed_()) {
securityEvent_('EXPENSE_DELETE_BLOCKED', 'Delete request refused (deleting by WhatsApp is turned off) from ' + logPhone_(sender), sender, false);
sendWhatsAppMessage_(sender, '🔒 Deleting expenses by WhatsApp is turned off, so nothing was removed. To fix a mistake send EDIT <new message> within 24 hours, or ask the owner to remove the row in the sheet.');
return true;
}
const sh = ss.getSheetByName(CFG.EXPENSE_SHEET);
if (!sh) { sendWhatsAppMessage_(sender, 'No expenses have been recorded yet, so there is nothing to delete.'); return true; }
const lock = LockService.getScriptLock();
lock.waitLock(10000);
let reply = '';
try {
const found = findLastExpenseBatch_(sh, sender);
if (found.error === 'none') {
reply = 'I could not find a recent expense of yours to delete.';
} else if (found.error === 'noack') {
reply = 'That message is not one of my recent expense confirmations (or it is older than the records I keep), so nothing was changed. Reply to the “✅ Expense recorded” message itself, or send ' + 'DELETE without replying to remove your last expense.';
} else if (found.error) {
reply = 'I could not delete because the expense sheet columns are not as expected. Nothing was changed.';
} else {
const col = found.col;
const stamp = found.rows[0].values[col.Timestamp];
const loggedAt = stamp instanceof Date ? stamp.getTime() : Date.parse(String(stamp));
if (!Number.isFinite(loggedAt)) {
reply = 'I could not verify when your last expense was logged, so nothing was deleted. Please remove it in the sheet.';
} else if (now_().getTime() - loggedAt > EDIT_WINDOW_MS_) {
reply = 'Your last expense was logged more than 24 hours ago, so it cannot be deleted here. Please remove it in the expense sheet.';
} else {
const lines = ['🗑️ Expense deleted' + (found.rows.length === 1 ? '' : ' (' + found.rows.length + ' items)') + ':'];
found.rows.forEach(function(r) {
lines.push(expenseEditLine_('•', r.values[col.Amount], r.values[col.Category], editDateText_(r.values[col.ExpenseDate])));
appendWebhookLog_('EXPENSE_DELETED', 'Last expense deleted by sender', 'row=' + r.rowNumber + '; ' + expenseEditLine_('', r.values[col.Amount], r.values[col.Category], editDateText_(r.values[col.ExpenseDate])), sender, messageId, null);
});
// Delete from the bottom up so earlier row numbers stay valid.
found.rows.slice().sort(function(a, b) { return b.rowNumber - a.rowNumber; }).forEach(function(r) { sh.deleteRows(r.rowNumber, 1); });
reply = lines.join('\n').slice(0, 3000);
}
}
} finally {
lock.releaseLock();
}
sendWhatsAppMessage_(sender, reply);
return true;
}

/** Returns true when the message was an EDIT command (handled, with a reply). */
/* ========================================================================== */
/* HELP: HELP / MENU / COMMANDS / ?  and  HELP EXPENSES | REPORTS | RECORDS | PROTECTOR */
/* Tailored to the sender (unlocked or not, owner or not, dead-man on or off).  */
/* ========================================================================== */

/** Returns null when the text is not a help request, '' for the main menu, or a topic key. */
function helpTopicFromText_(text) {
const m = String(text || '').trim().match(/^(?:help|menu|commands?|\?)(?:\s+([a-z][a-z \-]{0,28}?))?\s*[.!?]*$/i);
if (!m) return null;
const w = String(m[1] || '').trim().toLowerCase();
if (!w) return 'MAIN';
if (/^(expenses?|expense logging|record|log|logging|edit|spending)$/.test(w)) return 'EXPENSES';
if (/^(reports?|summary|summaries|queries|totals?|analytics|briefing)$/.test(w)) return 'REPORTS';
if (/^(records|vault|private|family records?|passwords?|pan|aadhaar|aadhar|insurance|bank|banking)$/.test(w)) return 'RECORDS';
if (/^(protector|family|dead[ -]?man|switch|safety|emergency)$/.test(w)) return 'PROTECTOR';
if (/^(notes?|reminders?|remember|memory|remind|save)$/.test(w)) return 'MEMORY';
return 'MAIN';
}

/** Pure text builder. ctx: {authenticated, whitelisted, isOwner, deadmanEnabled, releaseDays, maxPauseDays, debug} */
function buildHelpText_(topic, ctx) {
const c = ctx || {};
const lock = c.authenticated ? '' : '🔒 This phone needs a PIN first: send PIN followed by your PIN. The session lasts 2 minutes.\n\n';
const expenses = [
'*📝 1. Record expenses*',
'Send one line: “Groceries 450”, “Petrol 2000”, “Medicines 300”.',
'You can also send several in one message, e.g. “Milk 60, bread 40, eggs 90”.',
'Made a mistake? Reply to the “✅ Expense recorded” message with EDIT Groceries 480. Without replying, it applies to your last message. It works within 24 hours. Removing an expense is done in the sheet.'
];
const memory = [
'*🧠 4. Remember and remind*',
'Remember: “Remember Karnataka Bank locker code 100”. Find it later with “What did we save about the locker?” (PIN needed).',
'Remind: “Remind me tomorrow to call the CA”, “Remind Meera on 15 Mar to pay tax every year”. “My reminders” lists them; “cancel reminder 3” stops one.'
];
const memoryMore = [
'Saving needs no PIN; reading notes does. Notes can be removed with “delete note 7”. Any message that says “for backup” is saved as a note automatically.',
'Reminders arrive in the morning of the day (and “a week before” if you ask). Everyone you name must be listed in the family_members sheet.',
'Already done? Reply “done” to a reminder, or say “Renewed ICICI health insurance” or “Done R3”. Reminders pause for that round and restart by themselves next year. UNDO takes it back. You can also type the date in the LastEntry column of the sheet.'
];
const expensesMore = [
'Tip: simple “item amount” messages are saved instantly. Anything the bot has to interpret with AI is marked “Generated by AI” at the bottom, so you can reword it next time.',
'Add “one time” (e.g. “Wedding gift 5000 one time”) to keep an expense out of the recurring monthly average.',
'Education and Vacation are always counted as non-recurring.'
];
const reports = [
'*📊 2. Summaries and reports*',
'Ask in plain words: “Expense summary of last month”, “Groceries this year”, “Recurring expenses this year”, “Compare this month with last month”, “Top 5 expenses last month”.',
'A daily summary with the 12-month trend and retirement outlook also arrives automatically each morning.'
];
const reportsMore = [
'You can ask about any month, quarter, financial year (1 April to 31 March) or “year to date”. Education and Vacation show separately from recurring spend.'
];
const records = [
'*🔐 3. Family records (PIN needed every time)*',
'Send PIN and your number, then ask: “Asha PAN number”, “Health insurance policy number”, “When does car insurance renew?”, “Meera Aadhaar”, “Bank account details”, “Gmail password”, “Insurer helpline”. For files ask “Asha passport copy” or send DOCUMENTS.'
];
const recordsMore = [
'Documents: ask “Asha passport copy”, “Meera Aadhaar pdf” or “HDFC cheque leaf copy” and the bot sends the file (fresh PIN each time). Send DOCUMENTS to see what is stored.',
'Add the person’s name or the provider (e.g. “ICICI Lombard”) to get the exact record. If the bot asks “which person?”, just reply with the name or send CANCEL.',
'Upload: send a photo or PDF with a caption such as “ICICI debit card” (or say “Upload ICICI debit card” first). A fresh PIN is needed and the file is saved in Drive and linked to the record.',
'Send LOGOUT to close your session early.'
];
const protector = ['*🛡️ 5. Family protector*'];
if (c.deadmanEnabled) {
protector.push('This bot quietly watches for activity from the owner. If there is none for ' + (c.releaseDays || 21) + ' days, it automatically alerts the chosen family members. They reply to this bot (any message, or DETAILS) and receive the family’s key information: accounts, insurance, contacts and instructions.');
protector.push('Any message from the owner keeps the timer from running out.');
} else {
protector.push('A safety net for the family: when switched on, if the owner is silent for a set number of days, the chosen family members are alerted and receive the key information (accounts, insurance, contacts, instructions). It is not switched on yet.');
}
const protectorMore = [];
if (c.isOwner) protectorMore.push('Owner commands: DEADMAN STATUS shows the timer and recipients; PAUSE 14 pauses it for 14 days (up to ' + (c.maxPauseDays || 30) + ') for a trip or hospital stay.');
else if (c.deadmanEnabled) protectorMore.push('If you receive the alert message, reply with any message to get the information. Reply DETAILS to get it again.');
protectorMore.push('Keep the information sheet up to date so the family gets useful details.');

const footer = [];
if (c.debug) footer.push('Debug mode is on: send DEBUG HELP for the admin commands.');

if (topic === 'EXPENSES') return lock + expenses.concat(expensesMore).join('\n');
if (topic === 'REPORTS') return lock + reports.concat(reportsMore).join('\n');
if (topic === 'RECORDS') return lock + records.concat(recordsMore).join('\n');
if (topic === 'PROTECTOR') return lock + protector.concat(protectorMore).join('\n');
if (topic === 'MEMORY') return lock + memory.concat(memoryMore).join('\n');
const more = 'Stuck finding something? Send: give me the menu. For more examples send HELP EXPENSES, HELP REPORTS, HELP NOTES, HELP RECORDS or HELP PROTECTOR.' + (c.isOwner ? ' AI STATUS shows this month’s AI usage.' : '');
const sections = [expenses.join('\n'), reports.join('\n'), records.join('\n'), memory.join('\n'), protector.join('\n') + (c.isOwner ? '\n' + protectorMore[0] : '')];
return ('🤖 *Family Finance Bot: what I can do*\n\n' + lock + sections.join('\n\n') + '\n\n' + more + (footer.length ? '\n' + footer.join('\n') : '')).slice(0, 3500);
}

/** Handles HELP for any sender that reached the message handler. Never reads or reveals sheet data. */
function handleHelpCommand_(sender, text, whitelisted, cache) {
const topic = helpTopicFromText_(text);
if (topic === null) return false;
const ctx = {authenticated: isAuthenticatedSender_(sender, cache), whitelisted: whitelisted === true, isOwner: false, deadmanEnabled: false, releaseDays: 21, maxPauseDays: 30, debug: whitelisted === true && isDebugToSheet_()};
try {
const cfg = deadmanConfig_();
ctx.deadmanEnabled = cfg.enabled === true;
ctx.releaseDays = cfg.releaseAfterDays;
ctx.maxPauseDays = cfg.maxPauseDays;
ctx.isOwner = ctx.deadmanEnabled && cleanPhone_(sender) === cleanPhone_(prop_('DEADMAN_OWNER_PHONE', false));
} catch (_) { /* help still works without dead-man details */ }
// Non-whitelisted, unauthenticated senders get the unlock instruction only (no feature detail).
if (!ctx.authenticated) {
sendWhatsAppMessage_(sender, '🤖 *Family Finance Bot*\n\n🔒 This phone needs a PIN first: send PIN followed by your PIN. After that, send HELP again to see what I can do. The session lasts 2 minutes.');
return true;
}
sendWhatsAppMessage_(sender, buildHelpText_(topic, ctx));
return true;
}

