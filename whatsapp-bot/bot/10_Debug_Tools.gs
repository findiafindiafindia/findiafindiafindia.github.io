/* ========================================================================== */
/* DEBUG TOOLS — run manually from the Apps Script editor                      */
/* ========================================================================== */

/**
* Typed debug commands: DEBUG HELP | HEALTH | ERRORS [hours] | TESTS | PRUNE
* Work ONLY when WHATSAPP_DEBUG_TO_SHEET=1 and the sender is whitelisted, so they are inert in production.
* In debug mode type them into the "Your Reply" column of whatsapp_logs; the answer appears as a new row.
*/
function handleDebugCommand_(sender, command, arg) {
let out;
try {
if (command === 'HEALTH') {
const r = debugHealthCheck();
out = (r.ok ? 'HEALTH OK' : 'HEALTH PROBLEMS:\n- ' + r.problems.join('\n- ')) + '\nDebug=' + r.info.debugToSheet + '; TZ=' + r.info.scriptTimeZone + '; triggers=' + (r.info.triggers || []).join(',');
} else if (command === 'ERRORS') {
const hrs = Number(arg) > 0 ? Number(arg) : 24;
const e = debugRecentErrorsReport(hrs);
const keys = Object.keys(e);
out = keys.length ? 'ERRORS (' + hrs + 'h):\n' + keys.map(function(k) { return k + ' x' + e[k].count + ': ' + e[k].lastError; }).join('\n') : 'No errors in the last ' + hrs + 'h.';
} else if (command === 'TESTS') {
out = 'TESTS: ' + JSON.stringify(debugRunAllTests());
} else if (command === 'DEADMAN') {
const a = String(arg || '').trim().toUpperCase();
if (a === 'SIM') {
const cfg = deadmanConfig_();
out = 'SCHEDULE (dry run): no check-ins or warnings are ever sent.\n' + deadmanSimulateSchedule_(cfg).map(function(e) { return 'Day ' + e.day + ' of silence: ' + e.action + ' (template to ' + cfg.recipients.length + ' recipients)'; }).join('\n');
} else if (a === 'RUN') {
const r = deadmanRunCheckAt_(now_().getTime(), false);
out = 'DRY RUN (nothing saved): ' + JSON.stringify(r.decision) + (r.problems && r.problems.length ? '\nProblems: ' + r.problems.join('; ') : '');
} else if (a === 'PREVIEW') {
out = 'PREVIEW of what family members receive when they message the bot after a release:\n\n' + deadmanBuildDetails_(deadmanConfig_());
} else {
out = deadmanStatusText_() + '\n\nOptions: DEBUG DEADMAN SIM | RUN | PREVIEW';
}
} else if (command === 'REMINDERS') {
const rr = sendDueReminders_(true);
out = 'REMINDERS (dry run, nothing sent): ' + rr.due + ' due now' + (rr.lines.length ? '\n' + rr.lines.join('\n') : '');
} else if (command === 'RENEWALS') {
const r = debugRenewalReminders();
out = 'RENEWALS (dry run, nothing sent): ' + r.found + ' found, ' + r.due + ' due now' + (r.lines.length ? '\n' + r.lines.join('\n') : '');
} else if (command === 'PRUNE') {
out = 'PRUNED: ' + JSON.stringify(pruneAllLogs_());
} else {
out = 'Debug commands: DEBUG HEALTH | DEBUG ERRORS [hours] | DEBUG TESTS | DEBUG PRUNE | DEBUG DEADMAN [SIM|RUN|PREVIEW] | DEBUG RENEWALS | DEBUG REMINDERS (debug mode + whitelisted only). To simulate a message, just type it in Your Reply.';
}
} catch (err) { logCatch_('handleDebugCommand_', err);
out = 'Debug command failed: ' + String(err && err.message || err);
}
sendWhatsAppMessage_(sender, String(out).slice(0, 3000));
}

/** Turn WhatsApp-to-sheet debug mode ON (all outbound goes to whatsapp_logs) and install the reply trigger. */
function setWhatsAppDebugModeOn() {
props_().setProperty('WHATSAPP_DEBUG_TO_SHEET', '1');
resetRuntimeMemo_();
installWhatsAppDebugReplyTrigger_(); // optional: it also installs itself on the first debug write
console.log('WhatsApp debug mode ON: outbound messages and templates are written to whatsapp_logs; type replies in "Your Reply".');
}

/** Turn debug mode OFF (production WhatsApp delivery) and remove the reply trigger. */
function setWhatsAppDebugModeOff() {
props_().setProperty('WHATSAPP_DEBUG_TO_SHEET', '0');
resetRuntimeMemo_();
removeWhatsAppDebugReplyTrigger_();
console.log('WhatsApp debug mode OFF: production delivery active.');
}

/**
* Simulates an inbound WhatsApp message end-to-end (routing, expense write, vault flow, replies)
* without Meta. Edit DEBUG_TEXT / DEBUG_PHONE below, then run. With debug mode ON the reply
* appears in whatsapp_logs; with it OFF the reply is really sent to that number.
*/
function debugSimulateIncomingDemo() {
const DEBUG_TEXT = 'Coffee 400 groceries';
const DEBUG_PHONE = ''; // blank = first whitelisted number
return debugSimulateIncoming(DEBUG_TEXT, DEBUG_PHONE);
}

function debugSimulateIncoming(text, phone) {
const sender = cleanPhone_(phone || allowlist_()[0]);
if (!sender || !isAllowedPhone_(sender)) throw new Error('Simulation sender must be a whitelisted number.');
const messageText = String(text || '').trim();
if (!messageText) throw new Error('Empty simulation text.');
const id = 'SIM_' + Utilities.getUuid();
appendWebhookAudit_(sender, 'debug_simulated', id, messageText);
appendWebhookLog_('DEBUG_SIMULATED_MESSAGE', 'debugSimulateIncoming started', 'textLength=' + messageText.length + '; debugMode=' + isDebugToSheet_(), sender, id, null);
handleFamilyMessage_(sender, messageText, spreadsheet_(), id);
return 'Handled message ' + id + (isDebugToSheet_() ? '; see whatsapp_logs.' : '; reply sent via WhatsApp.');
}

/** Configuration + wiring check. Prints names only (never secret values) and logs HEALTH_CHECK. */
function debugHealthCheck() {
const report = {ok: true, problems: [], info: {}};
const all = props_().getProperties();
const required = ['SPREADSHEET_ID', 'WHITELIST_PHONES', 'WHATSAPP_WEBHOOK_SECRET', 'META_VERIFY_TOKEN', 'ESP32_API_KEY', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN', 'FINANCIAL_PIN_HASH'];
required.forEach(function(k) { if (!all[k] || !String(all[k]).trim()) report.problems.push('Missing required property: ' + k); });
if (!all.GEMINI_API_KEY && !all.GROQ_API_KEY) report.problems.push('No AI key (GEMINI_API_KEY or GROQ_API_KEY): deterministic routing only');
if (all.FINANCIAL_PIN_HASH && !/^[0-9a-f]{64}$/i.test(String(all.FINANCIAL_PIN_HASH).trim())) report.problems.push('FINANCIAL_PIN_HASH is not a 64-character SHA-256 hex string');
['WHATSAPP_TEMPLATE_COMBINED_BRIEFING', 'WHATSAPP_TEMPLATE_SECURITY_ALERT'].forEach(function(k) {
if (!all[k]) report.problems.push('Template not configured (feature disabled): ' + k);
});
report.info.debugToSheet = String(all.WHATSAPP_DEBUG_TO_SHEET || '') === '1';
report.info.aiUsage = aiUsageText_();
report.info.geminiModel = geminiModelName_();
report.info.scriptTimeZone = Session.getScriptTimeZone();
if (report.info.scriptTimeZone !== IST_TZ_) report.problems.push('Script timezone is ' + report.info.scriptTimeZone + '; set appsscript.json timeZone to ' + IST_TZ_ + ' (business logic already uses IST explicitly, but triggers/sheet dates follow the project timezone).');
report.info.updateTimestampDefined = (typeof updateTimestamp === 'function');
if (!report.info.updateTimestampDefined) report.problems.push('updateTimestamp() not found in project (doGet will skip it).');

try {
const ss = spreadsheet_();
report.info.spreadsheetTimeZone = ss.getSpreadsheetTimeZone();
if (report.info.spreadsheetTimeZone !== IST_TZ_) report.problems.push('Spreadsheet timezone is ' + report.info.spreadsheetTimeZone + ': Timestamp columns in the log sheets display in that zone, not IST. Run setSpreadsheetTimeZoneToIst() once.');
const actOnH = activityLogOn_(ss), aliasOnH = !!aliasesSheet_(ss);
const sheets = [CFG.EXPENSE_SHEET, CFG.LED_SHEET, CFG.LOG_SHEET, actOnH ? ACTIVITY_SHEET_ : CFG.WEBHOOK_LOG_SHEET, 'PASSWORD_VAULT', aliasOnH ? ALIASES_SHEET_ : 'VAULT_ALIASES', INTENT_EXAMPLES_SHEET_, INTENT_CONFIG_SHEET_, CFG.DEBUG_SHEET];
if (!actOnH) sheets.push(INTENT_TEST_LOG_SHEET_);
report.info.sheets = {};
sheets.forEach(function(n) {
const sh = ss.getSheetByName(n);
report.info.sheets[n] = sh ? ('rows=' + sh.getLastRow()) : 'MISSING';
if (!sh && n !== CFG.DEBUG_SHEET) report.problems.push('Sheet missing: ' + n + ' (run initializeSecuritySheets / initializeVaultSheets)');
});
const ex = ss.getSheetByName(CFG.EXPENSE_SHEET);
if (ex && ex.getLastRow() > 0) {
try { ensureExpenseHeaders_(ex); report.info.expenseHeaders = 'ok'; }
catch (err) { report.problems.push('expenses_ai headers: ' + String(err && err.message || err)); }
}
} catch (err) {
report.problems.push('Spreadsheet not reachable: ' + String(err && err.message || err));
}

try {
// v19.77: EDIT matches "your own" expense rows by the last four digits of the phone. Warn if two family numbers share them.
const tails = {};
allowlist_().forEach(function(p) { const k = String(p).slice(-4); (tails[k] = tails[k] || []).push(p); });
Object.keys(tails).forEach(function(k) { if (tails[k].length > 1) report.problems.push('Two WHITELIST_PHONES numbers end in the same last four digits (' + k + '): EDIT could touch the other person\'s last entry. ' + tails[k].map(logPhone_).join(', ')); });
} catch (err) { logCatch_('healthTailCollision', err); }
const handlers = ScriptApp.getProjectTriggers().map(function(t) { return t.getHandlerFunction(); });
report.info.triggers = handlers;
[['sendDailyCombinedBriefing', 'daily combined briefing - run installDailyCombinedBriefingTrigger once'], ['updateLedStatusExpenses', 'LED refresh'], ['clearWebhookLogsDaily_', 'log retention']].forEach(function(p) {
if (handlers.indexOf(p[0]) < 0) report.problems.push('No trigger installed for ' + p[0] + ' (' + p[1] + ')');
});
try {
// v19.83: reminder, weekly-review and phone-list plumbing that used to fail without any warning.
const all83 = props_().getProperties();
if (handlers.indexOf('sendTimedReminders') < 0) report.problems.push('No trigger for sendTimedReminders (timed reminders will never be sent; run setupEverything).');
if (handlers.indexOf('dailyWatchdog') < 0) report.problems.push('No trigger for dailyWatchdog (missed briefings are not retried; run setupEverything).');
if (!String(all83.WHATSAPP_TEMPLATE_REMINDER || '').trim()) report.problems.push('WHATSAPP_TEMPLATE_REMINDER is not set: reminders are saved but cannot be sent outside the 24-hour chat window.');
const wkTpl = String(all83.WHATSAPP_TEMPLATE_WEEKLY_REVIEW || '').trim();
if (wkTpl && handlers.indexOf('sendWeeklyMoneyReview') < 0) report.problems.push('Weekly review template is set but its trigger is not installed (run installWeeklyMoneyReviewTrigger).');
if (!wkTpl && handlers.indexOf('sendWeeklyMoneyReview') >= 0) report.problems.push('Weekly review trigger is installed but WHATSAPP_TEMPLATE_WEEKLY_REVIEW is not set, so it cannot reach you outside the 24-hour window.');
if (handlers.length >= 18) report.problems.push('Trigger count is ' + handlers.length + ' of the 20 Google allows per project.');
allowlist_().forEach(function(ph) { if (String(ph).replace(/\D/g, '').length < 10) report.problems.push('WHITELIST_PHONES has an entry "' + String(ph).slice(0, 12) + '" that looks too short. Use digits with country code, e.g. 919876543210, separated by commas (spaces inside a number split it).'); });
try {
const mrs = spreadsheet_().getSheetByName(MR_LOG_SHEET_);
if (mrs && mrs.getLastRow() > 1) { const lastRow = mrs.getRange(mrs.getLastRow(), 1, 1, 2).getValues()[0]; if (String(lastRow[1]) === 'NOT-DELIVERED') report.problems.push('The last weekly money review was NOT delivered (see MONEY_REVIEW_LOG and WebhookLogs MONEY_REVIEW_NOT_DELIVERED). Check the template name and language.'); }
} catch (caught_) { logCatch_('healthMrLog', caught_); }
} catch (err) { logCatch_('healthReminderPlumbing', err); }
try {
// v19.81: the daily backup of expenses_ai must exist and must have succeeded recently.
if (handlers.indexOf('runDailyExpenseBackup') < 0) report.problems.push('No trigger for the daily expenses backup (run setupEverything or installExpenseBackupTrigger).');
{
const lastOk = String(prop_('BACKUP_LAST_OK', false) || '');
const ageDays = lastOk ? Math.floor((new Date(todayIst_() + 'T00:00:00Z').getTime() - new Date(lastOk + 'T00:00:00Z').getTime()) / 86400000) : null;
if (ageDays === null) report.problems.push('The daily expenses backup has not succeeded yet (run runExpenseBackupNow and check the Drive folder "' + BACKUP_FOLDER_NAME_ + '").');
else if (ageDays > 2) report.problems.push('The last successful expenses backup was ' + lastOk + ' (' + ageDays + ' days ago). Check Executions for runDailyExpenseBackup.');
report.info.lastBackup = lastOk || 'never';
}
} catch (err) { logCatch_('healthBackup', err); }
if (report.info.debugToSheet && handlers.indexOf('processWhatsAppDebugReplies_') < 0) report.problems.push('Debug mode is ON but processWhatsAppDebugReplies_ trigger is missing (run setWhatsAppDebugModeOn).');

try {
const dm = deadmanConfig_();
report.info.deadman = dm.enabled ? 'ENABLED' : 'disabled';
if (dm.enabled) {
dm.problems.forEach(function(p) { report.problems.push('Dead-man: ' + p); });
dm.warnings.forEach(function(p) { report.problems.push('Dead-man (note): ' + p); });
if (deadmanActiveRowCount_() === 0) report.problems.push('Dead-man: sheet ' + DEADMAN_SHEET_ + ' has no active information (a row needs a Message and Active not NO)');
if (handlers.indexOf('deadmanDailyCheck') < 0) report.problems.push('Dead-man daily trigger not installed yet (installs itself on the next webhook/ESP32 request)');
}
} catch (dmErr) {
report.problems.push('Dead-man config check failed: ' + String(dmErr && dmErr.message || dmErr));
}
report.ok = report.problems.length === 0;
appendWebhookLog_('HEALTH_CHECK', 'debugHealthCheck', JSON.stringify(report).slice(0, 1900), '', '', null);
console.log(JSON.stringify(report, null, 2));
return report;
}

/** Summarises the last N hours (default 24) of WebhookLogs errors, grouped by event. */
function debugRecentErrorsReport(hours) {
const h = Number(hours) > 0 ? Number(hours) : 24;
const ssE = spreadsheet_();
const sh = activityLogOn_(ssE) ? ssE.getSheetByName(ACTIVITY_SHEET_) : ssE.getSheetByName(CFG.WEBHOOK_LOG_SHEET);
if (!sh || sh.getLastRow() < 2) { console.log('The webhook log is empty.'); return {}; }
const width = sh.getLastColumn();
const headers = sh.getRange(1, 1, 1, width).getDisplayValues()[0].map(function(x) { return String(x || '').trim(); });
const tsI = headers.indexOf('Timestamp'), evI = headers.indexOf('Event'), erI = headers.indexOf('Error Message');
const rows = sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues();
const cutoff = now_().getTime() - h * 3600000;
const byEvent = {};
rows.forEach(function(r) {
const t = r[tsI] instanceof Date ? r[tsI].getTime() : Date.parse(String(r[tsI]));
if (!(t >= cutoff) || !String(r[erI] || '').trim()) return;
const key = String(r[evI]);
if (!byEvent[key]) byEvent[key] = {count: 0, lastError: ''};
byEvent[key].count++;
byEvent[key].lastError = String(r[erI]).slice(0, 200);
});
console.log('Errors in last ' + h + 'h: ' + JSON.stringify(byEvent, null, 2));
return byEvent;
}

/** Runs every local regression test (no API calls; writes one summary row to the webhook log and the alias test reads sheets). */
function debugRunAllTests() {
const results = {};
[['v1984RoutingLanguage', testV1984RoutingAndLanguage_], ['exhIntent', testExhIntent_], ['exhExpenseParsing', testExhExpenseParsing_], ['exhVaultRouting', testExhVaultRouting_], ['exhPinLeak', testExhPinLeak_], ['exhSecretsPhones', testExhSecretsAndPhones_], ['exhLanguageSafety', testExhLanguageAndSafety_], ['exhReminderParsing', testExhReminderParsing_], ['exhReminderSchedule', testExhReminderSchedule_], ['exhPeriodsDates', testExhPeriodsAndDates_], ['exhReviewFixes', testExhReviewFixes_], ['exhLedAlerts', testExhLedAlerts_], ['exhDeviceVisibility', testExhDeviceVisibility_], ['exhFotaChunks', testExhFotaChunks_], ['exhDeviceAlerts', testExhDeviceAlerts_], ['exhV1992Fixes', testExhV1992Fixes_], ['exhDeviceDuplicateReports', testExhDeviceDuplicateReports_], ['intentRegression', testV15IntentRegression_], ['expenseParsing', testExpenseParsing_], ['dateHelpers', testDateHelpers_], ['queryPeriods', testQueryPeriods_], ['queryEngine', testExpenseQueryEngine_], ['deadman', testDeadmanTimeline_], ['recurrencePerItem', testRecurrencePerItem_], ['growthText', testExpenseGrowthText_], ['summaryAgeText', testSummaryAgeText_], ['summaryAgeEmoji', testSummaryAgeEmoji_], ['briefingFormat', testBriefingFormatting_], ['aiControls', testAiControls_], ['genericIciciPolicy', testGenericIciciHealthPolicyCriteria_], ['helpAndAiNotes', testHelpAndAiNotes_], ['expenseAliasSheet', testExpenseAliasSheet_], ['renewalAndAlias', testRenewalAndAliasLogic_], ['vaultDocuments', testVaultDocuments_], ['dateRanges', testDateRangePhrases_], ['reminders', testReminders_], ['uploadAndAck', testUploadAndAck_], ['notesAndWordMatch', testNotesAndWordMatch_], ['naturalLanguage', testNaturalLanguage_], ['lastEntryDone', testDoneLogic_], ['multiUpload', testMultiUpload_], ['multiExpense', testMultiExpense_], ['v30', testV30_], ['aiQuery', testAiQuery_], ['phrasing', testPhrasing_], ['leadCategory', testLeadCategory_], ['v40', testV40_]].forEach(function(t) {
try { const n = t[1](); results[t[0]] = (typeof n === 'number') ? 'PASS (' + n + ' checks)' : 'PASS'; }
catch (err) { results[t[0]] = 'FAIL: ' + String(err && err.message || err).slice(0, 300); }
});
appendWebhookLog_('DEBUG_TESTS', 'debugRunAllTests', JSON.stringify(results), '', '', null);
console.log(JSON.stringify(results, null, 2));
return results;
}

function assertEq_(label, actual, expected) {
if (actual !== expected) throw new Error(label + ': expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}


// =====================================================================================
// v19.84 EXHAUSTIVE REGRESSION SUITE (permanent). Run: debugRunAllTests() or debugRunExhaustiveTests().
// Pure checks only: no sheets are written, no WhatsApp/AI calls. Every group lists ALL mismatches, not just the first.
// When a real-world bug is fixed, add its message here so it can never come back.
// =====================================================================================
// GROUPS ADDED SINCE: exhDeviceAlerts (v19.91 quiet alerts), exhV1992Fixes (v19.92 review fixes), exhDeviceDuplicateReports (v19.94 resent reports). Each is registered in BOTH group lists.
// TEST-MAINTENANCE RULE (owner instruction, v19.84): EVERY bug fix or behaviour change must add its test to this suite IN THIS FILE,
// in the same change, not only in an outside test harness. If the logic is buried inside a big function (doPost etc.), first pull the
// decision into a small pure function (like forceExpenseIntent_ / vaultRowIsPicked_) and test that. Checklist before delivering a new version:
//   1. new message wording or routing  -> add it to testExhIntent_ / testExhExpenseParsing_ / testExhVaultRouting_
//   2. new reminder wording or repeat  -> testExhReminderParsing_ / testExhReminderSchedule_
//   3. privacy (PIN, secrets, logs)    -> testExhPinLeak_ / testExhSecretsAndPhones_
//   4. any other fix                   -> testExhReviewFixes_ (or a new testExh... group, then register it in BOTH group lists:
//                                         debugRunAllTests and debugRunExhaustiveTests)
//   5. run debugRunAllTests(); the 'checks' count must go UP, never down; update the count quoted in the design notes at the top.
// Flows that write sheets or call WhatsApp/AI cannot run here safely; list them under "Not covered" in the design notes.
function exhCheck_(fails, label, actual, expected) {
if (JSON.stringify(actual) !== JSON.stringify(expected)) fails.push(label + ' => got ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(expected));
}
function exhFinish_(group, fails, n) {
if (fails.length) throw new Error(group + ': ' + fails.length + ' of ' + n + ' failed. ' + fails.slice(0, 6).join(' | '));
return n;
}
/** Messages that must classify the same way every time (rules-first routing, no AI). */
function testExhIntent_() {
const fails = [], T = [
["Paid health insurance premium 25000", "EXPENSE_LOG"],
["Frying pan 450", "EXPENSE_LOG"],
["I spent 1200 on groceries", "EXPENSE_LOG"],
["Spent Rs 500 on lunch", "EXPENSE_LOG"],
["What is a good password manager?", null],
["school fees 1.5 lakh", "EXPENSE_LOG"],
["Spent 500 last month", "AMBIGUOUS"],
["Pan 450", "EXPENSE_LOG"],
["PAN card fee 450", "EXPENSE_LOG"],
["Frying pan 450 UPI", "EXPENSE_LOG"],
["Maine groceries pe 500 kharch kiye", "EXPENSE_LOG"],
["Aaj 650 doodh kharida", "EXPENSE_LOG"],
["Groceries par kitna kharch hua?", "EXPENSE_QUERY"],
["petrol 1000", "EXPENSE_LOG"],
["show my expenses this month", "EXPENSE_QUERY"],
["total spend last week", "EXPENSE_QUERY"],
["what is my Gmail password", "VAULT_LOOKUP"],
["wifi password", "VAULT_LOOKUP"],
["my pan card number", "VAULT_LOOKUP"],
["show pan details", "VAULT_LOOKUP"],
["send me the policy number", "VAULT_LOOKUP"],
["What is the renewal date of car insurance", "VAULT_LOOKUP"],
["electricity bill 2300", "EXPENSE_LOG"],
["paid rent 25000 yesterday", "EXPENSE_LOG"],
["bought sabzi 230", "EXPENSE_LOG"],
["dawai 450", "EXPENSE_LOG"],
["bijli bill 1800", "EXPENSE_LOG"],
["how to choose a password", null],
["refund 500 groceries", null],
["not paid rent 25000", "EXPENSE_LOG"],
["-500 groceries", null],
["budget for groceries 5000", "EXPENSE_LOG"],
["Spent 500", "EXPENSE_LOG"],
["lunch 250 and dinner 400", "EXPENSE_LOG"],
["3 lakh car EMI", "EXPENSE_LOG"],
["gold 5k", "EXPENSE_LOG"],
["spent 12,500 on school books", "EXPENSE_LOG"],
["doctor 800", "EXPENSE_LOG"],
["medicine 450", "EXPENSE_LOG"],
["Maine petrol pe 800 kharch kiye", "EXPENSE_LOG"]
];
T.forEach(function(c) { exhCheck_(fails, 'intent ' + JSON.stringify(c[0]), classifyIntentDeterministically_(c[0]), c[1]); });
return exhFinish_('intent', fails, T.length);
}
/** Quick-save expenses: [amount, category, needsReview] or null (null = goes to the AI/flagged path, never saved blindly). */
function testExhExpenseParsing_() {
const fails = [], T = [
["Frying pan 450", [450,"Home",false]],
["PAN card fee 450", [450,"Tax",false]],
["I spent 1200 on groceries", [1200,"Groceries",false]],
["Maine groceries pe 500 kharch kiye", [500,"Groceries",false]],
["Aaj 650 doodh kharida", [650,"Groceries",false]],
["bought sabzi 230", [230,"Vegetables",false]],
["dawai 450", [450,"Health",false]],
["bijli bill 1800", [1800,"Utilities",false]],
["petrol 1000", [1000,"Fuel",false]],
["school fees 1.5 lakh", [150000,"Education",false]],
["electricity bill 2300", [2300,"Utilities",false]],
["doctor 800", [800,"Health",false]],
["medicine 450", [450,"Health",false]],
["lunch 250 and dinner 400", null],
["refund 500 groceries", null],
["not paid rent 25000", null],
["-500 groceries", null],
["budget for groceries 5000", null],
["what is 450 groceries", null],
["How much did I spend on groceries 500", null],
["groceries 1,250.50", [1250.5,"Groceries",false]],
["groceries ₹300", [300,"Groceries",false]],
["groceries 2 lakh", [200000,"Groceries",false]],
["groceries -5", null],
["groceries yesterday and today 300", null],
["groceries last friday 300", null],
["groceries 3rd 300", null],
["petrol 800 UPI", [800,"Fuel",false]],
["pan card 450", null],
["frying pan 450 UPI", [450,"Home",false]],
["Buy a frying pan 450", [450,"Home",false]],
["groceries 100 200", null],
["health insurance premium 25000", [25000,"Insurance Health",false]]
];
T.forEach(function(c) { const r = deterministicSingleExpense_(c[0]); exhCheck_(fails, 'expense ' + JSON.stringify(c[0]), r ? [r.amount, r.category, !!r.needsReview] : null, c[1]); });
return exhFinish_('expense', fails, T.length);
}
/** What counts as a vault (stored secret) lookup. Wrongly false = a leak risk is NOT created, but a real lookup is missed; wrongly true = an expense is blocked. */
function testExhVaultRouting_() {
const fails = [], T = [
["Frying pan 450", false],
["PAN card fee 450", false],
["my pan card number", true],
["show pan details", true],
["wifi password", true],
["What is a good password manager?", false],
["Buy a frying pan", false],
["PAN card fee", false],
["send me the aadhaar number", true],
["what is the policy number", true],
["petrol 1000", false],
["my password", true],
["retrieve netflix password", true],
["show IFSC code", true],
["what is the sum insured", true],
["Aaj 650 doodh kharida", false],
["create a strong password", false],
["how to choose a password", false],
["password", true]
];
T.forEach(function(c) { exhCheck_(fails, 'vault ' + JSON.stringify(c[0]), isDeterministicVaultLookupRequest_(c[0]), c[1]); });
return exhFinish_('vault', fails, T.length);
}
/** A PIN typed inside ordinary text must be detected (so it is never saved, logged or sent to the AI). */
function testExhPinLeak_() {
const fails = [], T = [
["PIN 1234", false],
["pin 12345678", false],
["PIN: 98765432", true],
["my pin is 12345678", true],
["the pin 87654321", true],
["pin12345678", true],
["pin 1234abcd", false],
["my pin is 1234", true],
["hello", false],
["groceries 500", false],
["pin", false],
["remind me to change my pin", false],
["PIN number is: 123456789", true],
["What is my pin?", false],
["pinned message 450", false],
["spent 500 on pin code printing", false],
["", false],
["pin is 12 34 56 78", true],
["Asha PAN PIN 12345678", true],
["pin = abcdefgh1", true],
["pin - 12345678", true],
["x".repeat(700), false]
];
T.forEach(function(c) { exhCheck_(fails, 'pin ' + JSON.stringify(String(c[0]).slice(0, 40)), pinLeakedInText_(c[0]), c[1]); });
const L = [
["PIN 1234", "PIN ************"],
["my pin is 12345678", "PIN ************"],
["groceries 500", "groceries 500"],
["hello", "hello"],
["Save note: bank locker code is 1234", "[note: content not logged]"],
["(no text)", "(no text)"],
["", "(no text)"]
];
L.forEach(function(c) { exhCheck_(fails, 'logsafe ' + JSON.stringify(c[0]), logSafeInbound_(c[0]), c[1]); });
const V = [
['v1$hzpobwfHADFh8G-hnRVt3A$_B-gFAtM9UfSBXns$v1Pnch-UwVwlW78MCHNaqUeMEnP4NM3q5Bw', true],
['1. Asha - Income Tax - Number - PAN v1$hzpobwfHADFh8G-hnRVt3A$_B-gFAtM9UfSBXns$v1Pnch-UwVwlW78MCHNaqUeMEnP4NM3q5Bw', true],
['Expense recorded: Family vault results 1. X v1$AAAAAAAAAAAAAAAA$BBBBBBBBBBBB$CCCCCCCCCCCCCCCC', true],
['Family vault results', true],
['Copy the complete encrypted record into the family decrypter.', true],
['v1$abc', true],
['groceries 500', false],
['paid v1 school fee 1200', false],
['version v1 of the plan', false],
['price $500 for v1 model', false]
];
V.forEach(function(c) { exhCheck_(fails, 'encrypted-paste ' + JSON.stringify(String(c[0]).slice(0, 40)), looksLikeEncryptedVaultRecord_(c[0]), c[1]); });
exhCheck_(fails, 'encrypted-paste log redacted', safeAuditMessage_(V[1][0]), '[REDACTED SENSITIVE MESSAGE]');
return exhFinish_('pin+log', fails, T.length + L.length + V.length + 1);
}
/** API keys / tokens must never reach the logs; phone formatting for logs (full) and for data keys (masked). */
function testExhSecretsAndPhones_() {
const fails = [], S = [
["https://x.com/v1?key=AIzaSyABCDEF123&alt=json", "https://x.com/v1?key=[hidden]&alt=json"],
["Bearer abcdefghijklmnop12345", "Bearer [hidden]"],
["error access_token=abc123 failed", "error access_token=[hidden] failed"],
["no secrets here", "no secrets here"],
["api_key=SECRET123&x=1", "api_key=[hidden]&x=1"],
["?token=abc", "?token=[hidden]"],
["", ""],
[null, ""]
];
S.forEach(function(c) { exhCheck_(fails, 'scrub ' + JSON.stringify(c[0]), scrubSecrets_(c[0]), c[1]); });
const P = [
["919876543210", ["********3210","+919876543210"]],
["+91 98765 43210", ["********3210","+919876543210"]],
["98765", ["*8765","+98765"]],
["1234", ["****","+1234"]],
["", ["****",""]],
["abc", ["****",""]]
];
P.forEach(function(c) { exhCheck_(fails, 'phone ' + JSON.stringify(c[0]), [maskPhone_(c[0]), logPhone_(c[0])], c[1]); });
exhCheck_(fails, 'sanitize formula =', sanitizeSheetText_('=SUM(A1)'), "'=SUM(A1)");
exhCheck_(fails, 'sanitize plus', sanitizeSheetText_('+1'), "'+1");
exhCheck_(fails, 'sanitize at', sanitizeSheetText_('@cmd'), "'@cmd");
exhCheck_(fails, 'sanitize normal', sanitizeSheetText_('normal'), 'normal');
exhCheck_(fails, 'sanitize null', sanitizeSheetText_(null), '');
return exhFinish_('secrets+phones', fails, S.length + P.length + 5);
}
/** Hinglish normalisation and the "unsafe to guess" detector. */
function testExhLanguageAndSafety_() {
const fails = [], N = [
["Aaj 650 doodh kharida", "today 650 milk bought"],
["Maine groceries pe 500 kharch kiye", "groceries pe 500 spent"],
["Groceries par kitna kharch hua?", "groceries par how much did we spend?"],
["sabzi 230", "vegetables 230"],
["sabji 100", "vegetables 100"],
["dawai 450", "medicine 450"],
["bijli bill 1800", "electricity bill 1800"],
["humne 500 kharch kiya", "500 spent"],
["kharcha 500", "expense 500"],
["paise diye 300", "paid 300"],
["payment kiya 400", "paid 400"],
["kharida 200", "bought 200"],
["HELLO", "hello"],
["  spaced   out  ", "spaced out"],
["", ""],
["kitne paise kharch hue", "kitne paise spent"]
], U = [
["groceries 500", false],
["-500 groceries", true],
["refund 500", true],
["not paid 500", true],
["groceries last friday 500", true],
["groceries tomorrow", true],
["groceries yesterday today", true],
["budget 500", true],
["will pay 500", true],
["pending 500", true],
["reminder 500", true],
["groceries 3rd", true],
["groceries 5 nov", true],
["groceries ago", true],
["cashback 100", true],
["groceries yesterday", false],
["groceries today", false]
];
N.forEach(function(c) { exhCheck_(fails, 'norm ' + JSON.stringify(c[0]), normalizeExpenseIntentText_(c[0]), c[1]); });
U.forEach(function(c) { exhCheck_(fails, 'unsafe ' + JSON.stringify(c[0]), expenseMeaningUnsafe_(c[0]), c[1]); });
const today = todayIst_();
exhCheck_(fails, 'date yesterday', extractExpenseDate_('groceries yesterday'), isoAddDays_(today, -1));
exhCheck_(fails, 'date today', extractExpenseDate_('groceries today'), today);
exhCheck_(fails, 'date day before', extractExpenseDate_('groceries day before yesterday'), isoAddDays_(today, -2));
exhCheck_(fails, 'date iso', extractExpenseDate_('groceries on 2026-03-05'), '2026-03-05');
exhCheck_(fails, 'date dmy', extractExpenseDate_('groceries 12/03/2026'), '2026-03-12');
return exhFinish_('language+safety', fails, N.length + U.length + 5);
}
/** Reminder text -> structured reminder (pure; family names are injected here, not read from the sheet). */
function testExhReminderParsing_() {
const fails = [], known = {alex: 'Alex', asha: 'Asha', amma: 'Amma'}, T = [
["Remind me tomorrow to call home", {"who":[],"what":"Call home","date":"2026-11-05","repeat":"ONCE","before":[],"time":""}],
["remind me every day to take vitamins", {"who":[],"what":"Take vitamins","date":"2026-11-04","repeat":"DAILY","before":[],"time":""}],
["remind me every weekday at 9am to check mail", {"who":[],"what":"Check mail","date":"2026-11-04","repeat":"WEEKDAYS","before":[],"time":"09:00"}],
["remind me on the last day of every month to pay rent", {"who":[],"what":"Pay rent","date":"2026-11-30","repeat":"MONTH_END","before":[],"time":""}],
["Remind me tonight at 9 to call home", {"who":[],"what":"Call home","date":"2026-11-04","repeat":"ONCE","before":[],"time":"21:00"}],
["please remind me tomorrow to pay rent", {"who":[],"what":"Pay rent","date":"2026-11-05","repeat":"ONCE","before":[],"time":""}],
["remind me on 15 Dec to renew insurance", {"who":[],"what":"Renew insurance","date":"2026-12-15","repeat":"ONCE","before":[],"time":""}],
["remind Alex tomorrow at 5pm to submit form", {"who":["Alex"],"what":"Submit form","date":"2026-11-05","repeat":"ONCE","before":[],"time":"17:00"}],
["remind Asha and Alex on 10 Nov to go", {"who":["Asha","Alex"],"what":"Go","date":"2026-11-10","repeat":"ONCE","before":[],"time":""}],
["remind everyone on 20 Nov to vote", {"who":["ALL"],"what":"Vote","date":"2026-11-20","repeat":"ONCE","before":[],"time":""}],
["remind me every month on 5th to pay rent", {"who":[],"what":"Pay rent","date":"2026-11-05","repeat":"MONTHLY","before":[],"time":""}],
["remind me every year on 12 Jan about Alex birthday", {"who":[],"what":"Alex birthday","date":"2027-01-12","repeat":"YEARLY","before":[],"time":""}],
["remind me on 30 Feb to x", {"error":"date","vague":null,"hasWhat":true}],
["", {"error":"empty"}],
["remind me", {"error":"date","vague":null,"hasWhat":false}],
["remind Bob tomorrow to x", {"error":"who","name":"Bob"}],
["remind me tomorrow at 25:00 to x", {"error":"badtime"}],
["remind me tomorrow at 9:30 pm to call", {"who":[],"what":"Call","date":"2026-11-05","repeat":"ONCE","before":[],"time":"21:30"}],
["remind me 15 Dec 2 days before to renew", {"who":[],"what":"Renew","date":"2026-12-15","repeat":"ONCE","before":[2],"time":""}],
["remind me next friday to call", {"who":[],"what":"Call","date":"2026-11-06","repeat":"ONCE","before":[],"weekday":5,"time":""}],
["daily vitamins reminder", {"who":[],"what":"Vitamins reminder","date":"2026-11-04","repeat":"DAILY","before":[],"time":""}],
["remind me rozana to take medicine", {"who":[],"what":"Take medicine","date":"2026-11-04","repeat":"DAILY","before":[],"time":""}],
["remind me tonight at 11:59pm to sleep", {"who":[],"what":"Sleep","date":"2026-11-04","repeat":"ONCE","before":[],"time":"23:59"}]
];
T.forEach(function(c) { exhCheck_(fails, 'remind ' + JSON.stringify(c[0]), parseReminderText_(c[0], '2026-11-04', known, '10:00'), c[1]); });
return exhFinish_('reminder parsing', fails, T.length);
}
/** Next-occurrence maths for every repeat type, including month ends, leap years and weekends. [repeat, date, today] -> next. */
function testExhReminderSchedule_() {
const fails = [], T = [
[["DAILY","2026-11-01","2026-11-04"], "2026-11-04"],
[["DAILY","2026-11-10","2026-11-04"], "2026-11-10"],
[["DAILY","","2026-11-04"], ""],
[["WEEKDAYS","2026-11-01","2026-11-07"], "2026-11-09"],
[["WEEKDAYS","2026-11-01","2026-11-04"], "2026-11-04"],
[["WEEKDAYS","2026-11-01","2026-11-08"], "2026-11-09"],
[["MONTH_END","2026-11-01","2026-11-04"], "2026-11-30"],
[["MONTH_END","2026-11-01","2026-11-30"], "2026-11-30"],
[["MONTH_END","2026-01-01","2026-02-10"], "2026-02-28"],
[["MONTH_END","2028-01-01","2028-02-10"], "2028-02-29"],
[["MONTHLY","2026-11-05","2026-11-04"], "2026-11-05"],
[["MONTHLY","2026-11-05","2026-11-06"], "2026-11-05"],
[["MONTHLY","2026-01-31","2026-02-10"], "2026-02-28"],
[["YEARLY","2026-01-12","2026-11-04"], "2027-01-12"],
[["YEARLY","2026-11-04","2026-11-04"], "2026-11-04"],
[["ONCE","2026-11-10","2026-11-04"], "2026-11-10"],
[["ONCE","2026-11-01","2026-11-04"], ""],
[["ONCE","","2026-11-04"], ""],
[["QUARTERLY","2026-11-10","2026-11-04"], "2026-11-10"],
[["WEEKLY","2026-11-10","2026-11-04"], "2026-11-03"]
];
T.forEach(function(c) { exhCheck_(fails, 'next ' + JSON.stringify(c[0]), reminderNextDate_({repeat: c[0][0], date: c[0][1]}, c[0][2]), c[1]); });
const A = [
["What do I have tomorrow?", "2026-11-05"],
["What do we have next Friday?", "2026-11-06"],
["what is on 10 Nov", "2026-11-10"],
["agenda today", null],
["what do I have", null],
["groceries 500", null],
["what do I have on 2026-12-01", "2026-12-01"],
["do I have anything tomorrow", null]
];
A.forEach(function(c) { const r = reminderAgendaQuery_(c[0], '2026-11-04'); exhCheck_(fails, 'agenda ' + JSON.stringify(c[0]), r && r.iso || r, c[1]); });
// when is a reminder allowed to fire
exhCheck_(fails, 'due timed before time', reminderDueForMode_({row: {time: '17:00'}, daysLeft: 0}, 'daily', false, '10:00'), false);
exhCheck_(fails, 'due timed after time', reminderDueForMode_({row: {time: '17:00'}, daysLeft: 0}, 'daily', false, '17:01'), true);
exhCheck_(fails, 'due timed owned by trigger', reminderDueForMode_({row: {time: '17:00'}, daysLeft: 0}, 'daily', true, '17:01'), false);
exhCheck_(fails, 'due untimed', reminderDueForMode_({row: {time: ''}, daysLeft: 0}, 'daily', true, '10:00'), true);
return exhFinish_('reminder schedule', fails, T.length + A.length + 4);
}
/** Date helpers and "how much did we spend ..." periods (today is fixed at 2026-10-29). */
function testExhPeriodsAndDates_() {
const fails = [], T = '2026-10-29', P = [
["expenses last month", ["2026-09-01","2026-09-30","previous calendar month"]],
["spend in march", ["2026-03-01","2026-03-31","March 2026"]],
["spend in december", ["2025-12-01","2025-12-31","December 2025"]],
["may I see this month expenses", ["2026-10-01","2026-10-29","current month to date"]],
["expenses in may", ["2026-05-01","2026-05-31","May 2026"]],
["expenses from 2026-1-5 to 2026-01-31", ["2026-01-05","2026-01-31","custom date range"]],
["last week expenses", ["2026-10-19","2026-10-25","last calendar week"]],
["today expenses", ["2026-10-29","2026-10-29","today"]],
["yesterday spend", ["2026-10-28","2026-10-28","yesterday"]],
["this year spend", ["2026-01-01","2026-10-29","year to date (2026)"]],
["expenses this month", ["2026-10-01","2026-10-29","current month to date"]],
["last 3 months spend", ["2026-07-01","2026-09-30","last 3 complete months"]],
["expenses", null],
["spend in february", ["2026-02-01","2026-02-28","February 2026"]],
["spend in feb 2024", ["2024-02-01","2024-02-29","February 2024"]]
];
P.forEach(function(c) { const r = expenseQueryPeriod_(c[0], T); exhCheck_(fails, 'period ' + JSON.stringify(c[0]), r ? [r.start, r.end, r.label] : null, c[1]); });
exhCheck_(fails, 'monthLength feb', monthLength_(2026, 2), 28);
exhCheck_(fails, 'monthLength leap', monthLength_(2028, 2), 29);
exhCheck_(fails, 'monthLength dec', monthLength_(2026, 12), 31);
exhCheck_(fails, 'weekday wed', weekdayOfIso_('2026-11-04'), 3);
exhCheck_(fails, 'weekday sun', weekdayOfIso_('2026-11-08'), 0);
exhCheck_(fails, 'bad date feb 30', normalizeExpenseDate_('2026-02-30'), '');
exhCheck_(fails, 'bad date month 13', normalizeExpenseDate_('2026-13-01'), '');
exhCheck_(fails, 'good date', normalizeExpenseDate_('2026-02-28'), '2026-02-28');
exhCheck_(fails, 'addMonths', isoAddMonths_('2026-01-15', -1), '2025-12-01');
exhCheck_(fails, 'categories unique', new Set(EXPENSE_CATEGORIES_).size, EXPENSE_CATEGORIES_.length);
exhCheck_(fails, 'misc category exists', EXPENSE_CATEGORIES_.indexOf('Miscellaneous') >= 0, true);
return exhFinish_('periods+dates', fails, P.length + 11);
}

/** Fixes from the v19.84 outside review: AI review gate, intent override, stable vault selection, pasted bot replies. */
/** v19.85: LED red-alert planning (pure). */
function testExhLedAlerts_() {
const fails = [], L = function(s) { return '90|' + s.split('').join('|'); }, plan = ledRedAlertPlan_;
exhCheck_(fails, 'first run learns, no alert', JSON.stringify(plan('', L('02000000'), null)), JSON.stringify({fire: [], next: '02000000'}));
exhCheck_(fails, 'undefined memory = first run', plan(undefined, L('22222222'), null).fire.length, 0);
exhCheck_(fails, 'green -> red fires', plan('00000000', L('00200000'), null).fire[0], 2);
exhCheck_(fails, 'orange -> red fires', plan('01000000', L('02000000'), null).fire[0], 1);
exhCheck_(fails, 'already red stays quiet', plan('02000000', L('02000000'), null).fire.length, 0);
exhCheck_(fails, 'two new reds', plan('00000000', L('20000002'), null).fire.join(','), '0,7');
exhCheck_(fails, 'unsent keeps old memory (retry)', plan('00000000', L('00200000'), {}).next, '00000000');
exhCheck_(fails, 'sent moves memory to red', plan('00000000', L('00200000'), {2: true}).next, '00200000');
exhCheck_(fails, 'recovery re-arms', plan('02000000', L('00000000'), null).next, '00000000');
exhCheck_(fails, 'red->orange not an alert', plan('02000000', L('01000000'), null).fire.length, 0);
exhCheck_(fails, 'bad line ignored', plan('00000000', 'ERROR', null).fire.length, 0);
exhCheck_(fails, 'bad status value ignored', plan('00000000', '90|0|0|0|0|0|0|0|3', null).fire.length, 0);
exhCheck_(fails, 'short line ignored', plan('00000000', '90|2|2', null).fire.length, 0);
exhCheck_(fails, 'corrupt memory = first run', plan('abc', L('22222222'), null).next, '22222222');
return exhFinish_('led alerts', fails, 14);
}

/** v19.92 TESTS (group exhV1992Fixes): the formula guard (spaces / zero-width characters before = + - @), the FOTA chunk version length (12 to 64 hex characters), and the FOTA cache key and size rules. The real Drive and cache are covered by debugTestFotaCache(), run by hand. */
function testExhV1992Fixes_() {
const fails = [];
let n = 0;
function chk(label, actual, expected) { n++; exhCheck_(fails, label, actual, expected); }
chk('sanitize: space then =', sanitizeSheetText_('  =SUM(A1)'), "'  =SUM(A1)");
chk('sanitize: tab then +', sanitizeSheetText_('\t+1'), "'\t+1");
chk('sanitize: no-break space then @', sanitizeSheetText_(' @cmd'), "' @cmd");
chk('sanitize: zero-width then -', sanitizeSheetText_('​-5'), "'​-5");
chk('sanitize: byte-order mark then =', sanitizeSheetText_('﻿=1'), "'﻿=1");
chk('sanitize: leading tab alone is still quoted', sanitizeSheetText_('\tabc'), "'\tabc");
chk('sanitize: text with = inside is left alone', sanitizeSheetText_('a = b'), 'a = b');
chk('sanitize: spaces then normal text is left alone', sanitizeSheetText_('  hello'), '  hello');
chk('sanitize: empty and spaces only', [sanitizeSheetText_(''), sanitizeSheetText_('   ')], ['', '   ']);
chk('sanitize: already-quoted text is left alone', sanitizeSheetText_("'=1"), "'=1");
const f = {sha: 'ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12', size: 9000, bytes: new Array(9000).fill(7)};
chk('chunk sha: 11 characters refused', fotaChunkReply_(f, {off: '0', len: '10', sha: 'ab12cd34ef5'}).text, 'ERR:STALE');
chk('chunk sha: 12 characters accepted', fotaChunkReply_(f, {off: '0', len: '10', sha: 'ab12cd34ef56'}).plan.len, 10);
chk('chunk sha: 64 characters accepted', fotaChunkReply_(f, {off: '0', len: '10', sha: f.sha}).plan.len, 10);
chk('chunk sha: 65 characters refused', fotaChunkReply_(f, {off: '0', len: '10', sha: f.sha + 'a'}).text, 'ERR:STALE');
chk('chunk sha: 12 wrong characters refused', fotaChunkReply_(f, {off: '0', len: '10', sha: 'ab12cd34ef57'}).text, 'ERR:STALE');
const k1 = fotaCacheKey_('id1', 1000, 14445);
chk('cache key: same file, same key', fotaCacheKey_('id1', 1000, 14445), k1);
chk('cache key: a re-saved file (new modified time) gets a new key', fotaCacheKey_('id1', 1001, 14445) !== k1, true);
chk('cache key: a different size gets a new key', fotaCacheKey_('id1', 1000, 14446) !== k1, true);
chk('cache key: a different file gets a new key', fotaCacheKey_('id2', 1000, 14445) !== k1, true);
chk('cache key: fits the script cache key limit (250)', k1.length <= 250, true);
chk('cache limit: stays under one entry (100 KB after base64 and JSON)', Math.ceil(FOTA_CACHE_MAX_BYTES_ * 4 / 3) + 200 < 100000, true);
chk('cache limit: the whole current update fits', 14445 <= FOTA_CACHE_MAX_BYTES_, true);
return exhFinish_('exhV1992Fixes', fails, n);
}

/** v19.94 TESTS (group exhDeviceDuplicateReports): a resent device report (same event, detail and app version within 10 minutes) is answered OK but not logged or counted twice. Runs through the real deviceReportResponse_. */
function testExhDeviceDuplicateReports_() {
const fails = [];
let n = 0;
function chk(label, actual, expected) { n++; exhCheck_(fails, label, actual, expected); }
const k = deviceReportDupKey_('WATCHDOG_RESET', 'reset at reports@1', 'abc');
chk('dup key: same report, same key', deviceReportDupKey_('WATCHDOG_RESET', 'reset at reports@1', 'abc'), k);
chk('dup key: different detail', deviceReportDupKey_('WATCHDOG_RESET', 'reset at reports@2', 'abc') !== k, true);
chk('dup key: different event', deviceReportDupKey_('CRASH', 'reset at reports@1', 'abc') !== k, true);
chk('dup key: different app version', deviceReportDupKey_('WATCHDOG_RESET', 'reset at reports@1', 'abd') !== k, true);
chk('dup key: short enough for the cache', k.length <= 100, true);
chk('dup window is 10 minutes (covers a resend after a 4 minute stall, not a real second event an hour later)', DEVICE_REPORT_DUP_SECONDS_, 600);
chk('dup window is shorter than the cache entry limit and the hourly report count window', DEVICE_REPORT_DUP_SECONDS_ < 3600, true);
// behaviour through the real entry point
props_().setProperty('DEVICE_TROUBLE', '{}'); PROPS_MEMO_ = null;
const u = 'dupcheck-' + Date.now() + '-';
chk('first report is accepted', deviceReportResponse_('WATCHDOG_RESET', u + 'a', 'abc').s, 'OK');
chk('first report is counted', deviceTroubleLoad_().n, 1);
chk('the resend is answered OK', deviceReportResponse_('WATCHDOG_RESET', u + 'a', 'abc').s, 'OK');
chk('the resend is NOT counted again', deviceTroubleLoad_().n, 1);
chk('a second resend is not counted either', [deviceReportResponse_('WATCHDOG_RESET', u + 'a', 'abc').s, deviceTroubleLoad_().n], ['OK', 1]);
chk('a different report is counted', [deviceReportResponse_('WATCHDOG_RESET', u + 'b', 'abc').s, deviceTroubleLoad_().n], ['OK', 2]);
chk('same detail from a new app version is counted', [deviceReportResponse_('WATCHDOG_RESET', u + 'a', 'abd').s, deviceTroubleLoad_().n], ['OK', 3]);
chk('an info report (not an error) resend is still answered OK', [deviceReportResponse_('BOOT', u + 'boot', 'abc').s, deviceReportResponse_('BOOT', u + 'boot', 'abc').s], ['OK', 'OK']);
props_().setProperty('DEVICE_TROUBLE', '{}'); PROPS_MEMO_ = null;

// v19.98: report ids (a resend of the same id is ignored, even with different text or an hour later)
chk('id clean: letters, digits, dash and underscore only', deviceReportIdClean_('3fa2-7<script>'), '3fa2-7script');
chk('id clean: cut to 24 characters', deviceReportIdClean_('a'.repeat(60)).length, 24);
chk('id clean: empty and missing', [deviceReportIdClean_(''), deviceReportIdClean_(undefined), deviceReportIdClean_(null)], ['', '', '']);
chk('id key: same event and id, same key', deviceReportIdKey_('BOOT', 'aa-1'), deviceReportIdKey_('BOOT', 'aa-1'));
chk('id key: another id, another key', deviceReportIdKey_('BOOT', 'aa-1') !== deviceReportIdKey_('BOOT', 'aa-2'), true);
chk('id key: same id on another event is another key', deviceReportIdKey_('BOOT', 'aa-1') !== deviceReportIdKey_('CRASH', 'aa-1'), true);
chk('id memory is 6 hours (the longest the script cache keeps a value)', DEVICE_REPORT_ID_SECONDS_, 21600);
props_().setProperty('DEVICE_TROUBLE', '{}'); PROPS_MEMO_ = null;
const w = 'idcheck-' + Date.now() + '-';
chk('id: first report with an id is accepted and counted', [deviceReportResponse_('WATCHDOG_RESET', w + 'a', 'abc', 'f1-1').s, deviceTroubleLoad_().n], ['OK', 1]);
chk('id: the resend (same id, text now has a |slow= note) is answered OK and not counted', [deviceReportResponse_('WATCHDOG_RESET', w + 'a|slow=rep 22s', 'abc', 'f1-1').s, deviceTroubleLoad_().n], ['OK', 1]);
chk('id: a later resend of the same id is still ignored', [deviceReportResponse_('WATCHDOG_RESET', w + 'a', 'abc', 'f1-1').s, deviceTroubleLoad_().n], ['OK', 1]);
chk('id: a new id with the SAME text is a new report and is counted', [deviceReportResponse_('WATCHDOG_RESET', w + 'a', 'abc', 'f1-2').s, deviceTroubleLoad_().n], ['OK', 2]);
chk('id: the same id from a restarted board (another boot part) is a new report', [deviceReportResponse_('WATCHDOG_RESET', w + 'a', 'abc', 'e9-1').s, deviceTroubleLoad_().n], ['OK', 3]);
chk('id: no id falls back to the same-text filter (old firmware)', [deviceReportResponse_('WATCHDOG_RESET', w + 'old', 'abc').s, deviceReportResponse_('WATCHDOG_RESET', w + 'old', 'abc').s, deviceTroubleLoad_().n], ['OK', 'OK', 4]);
chk('id: an info report with an id and its resend both answer OK', [deviceReportResponse_('BOOT', w + 'b', 'abc', 'f1-9').s, deviceReportResponse_('BOOT', w + 'b|slow=rep 5s', 'abc', 'f1-9').s], ['OK', 'OK']);
props_().setProperty('DEVICE_TROUBLE', '{}'); PROPS_MEMO_ = null;
return exhFinish_('exhDeviceDuplicateReports', fails, n);
}

/** v19.91 TESTS (group exhDeviceAlerts): the quiet device-alert policy: mode and threshold settings, the rolling 24 hour count, the one summary alert at the threshold, urgent events, and the always/off modes. */
function testExhDeviceAlerts_() {
const fails = [];
let n = 0;
function chk(label, actual, expected) { n++; exhCheck_(fails, label, actual, expected); }
chk('mode: default is quiet', deviceAlertMode_(undefined), 'quiet');
chk('mode: always', deviceAlertMode_(' Always '), 'always');
chk('mode: off', deviceAlertMode_('OFF'), 'off');
chk('mode: nonsense falls back to quiet', deviceAlertMode_('loud'), 'quiet');
chk('threshold: default', deviceAlertThreshold_(undefined), 5);
chk('threshold: number', deviceAlertThreshold_('8'), 8);
chk('threshold: zero falls back', deviceAlertThreshold_('0'), 5);
chk('threshold: too big falls back', deviceAlertThreshold_('5000'), 5);
chk('threshold: text falls back', deviceAlertThreshold_('many'), 5);
chk('threshold: decimal is cut', deviceAlertThreshold_('3.9'), 3);
const T0 = Date.UTC(2026, 11, 2, 10, 0, 0), H = 3600000;
let st = deviceTroubleAdd_({}, 'WATCHDOG_RESET', T0);
chk('first event starts the window', [st.n, st.s, st.sent, st.by.WATCHDOG_RESET], [1, T0, false, 1]);
st = deviceTroubleAdd_(st, 'FOTA_ERROR', T0 + H);
chk('second event is counted per kind', [st.n, st.by.WATCHDOG_RESET, st.by.FOTA_ERROR], [2, 1, 1]);
chk('window start does not move', st.s, T0);
const late = deviceTroubleAdd_(st, 'CRASH', T0 + 25 * H);
chk('after 24 h the count starts again', [late.n, late.s, Object.keys(late.by).join(',')], [1, T0 + 25 * H, 'CRASH']);
chk('exactly 24 h is still the same window', deviceTroubleAdd_(st, 'CRASH', T0 + 24 * H).n, 3);
chk('clock going backwards starts again', deviceTroubleAdd_(st, 'CRASH', T0 - H).n, 1);
chk('garbage state is tolerated', deviceTroubleAdd_('junk', 'CRASH', T0).n, 1);
chk('null state is tolerated', deviceTroubleAdd_(null, 'CRASH', T0).n, 1);
chk('negative or text counts are cleaned', deviceTroubleAdd_({s: T0, n: 'x', by: {A: -4}}, 'B', T0 + 1).n, 1);
chk('sent flag survives inside the window', deviceTroubleAdd_({s: T0, n: 5, sent: true, by: {}}, 'B', T0 + H).sent, true);
chk('sent flag is cleared by a new window', deviceTroubleAdd_({s: T0, n: 5, sent: true, by: {}}, 'B', T0 + 30 * H).sent, false);
// the plan, event by event
let state = {};
const seq = [];
for (let i = 0; i < 8; i++) { const p = deviceErrorPlan_('quiet', 5, state, 'CRASH', 'crash at google@1', T0 + i * 60000); state = p.state; seq.push(p.alert); }
chk('quiet: events 1-4 do not page, the 5th pages once, 6-8 do not', seq, [false, false, false, false, true, false, false, false]);
const p5 = deviceErrorPlan_('quiet', 5, {s: T0, n: 4, sent: false, by: {CRASH: 3, FOTA_ERROR: 1}}, 'FOTA_ERROR', 'x', T0 + 1000);
chk('threshold alert uses the summary kind', p5.kind, 'DEVICE_TROUBLE');
chk('threshold alert text has the counts', /^5 device problems in 24 h: CRASH x3, FOTA_ERROR x2\./.test(p5.text), true);
chk('threshold alert text is short enough', p5.text.length <= 215, true);
chk('threshold alert marks itself sent', p5.state.sent, true);
const q1 = deviceErrorPlan_('quiet', 5, {}, 'FOTA_ERROR', 'check failed', T0);
chk('quiet: a single error does not page', q1.alert, false);
chk('quiet: the log note says so', q1.note, 'log only: other errors 1 of 5 in 24 h');
chk('urgent event pages at once', deviceErrorPlan_('quiet', 5, {}, 'ROLLBACK_DETECTED', 'bad update', T0).alert, true);
chk('urgent event uses its own kind', deviceErrorPlan_('quiet', 5, {}, 'ROLLBACK_DETECTED', 'bad update', T0).kind, 'DEVICE_ROLLBACK_DETECTED');
chk('urgent event note says urgent', deviceErrorPlan_('quiet', 5, {}, 'ROLLBACK_DETECTED', 'bad update', T0).note, 'WhatsApp alert (urgent)');
chk('urgent event does not use up the threshold alert', deviceErrorPlan_('quiet', 5, {}, 'ROLLBACK_DETECTED', 'x', T0).state.sent, false);
const a1 = deviceErrorPlan_('always', 5, {}, 'FOTA_ERROR', 'check failed', T0);
chk('always: the old behaviour, every error pages with its own kind', [a1.alert, a1.kind, a1.text], [true, 'DEVICE_FOTA_ERROR', 'ESP32: check failed']);
const o1 = deviceErrorPlan_('off', 5, {s: T0, n: 99, sent: false, by: {}}, 'ROLLBACK_DETECTED', 'x', T0);
chk('off: nothing pages, even an urgent event', o1.alert, false);
chk('off: the note says alerts are off', /alerts off/.test(o1.note), true);
chk('threshold 1: the first error pages as a summary', deviceErrorPlan_('quiet', 1, {}, 'CRASH', 'x', T0).kind, 'DEVICE_TROUBLE');
chk('summary: one problem is singular', deviceTroubleSummary_({n: 1, by: {CRASH: 1}}).indexOf('1 device problem in 24 h: CRASH x1') === 0, true);
chk('summary: most frequent first, ties by name', deviceTroubleSummary_({n: 6, by: {B: 2, A: 2, C: 5}}).indexOf('C x5, A x2, B x2') > 0, true);
chk('summary: never longer than the template field', deviceTroubleSummary_({n: 99, by: {AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA: 9, BBBBBBBBBBBBBBBBBBBBBBBBBBBBBB: 9, CCCCCCCCCCCCCCCCCCCCCCCCCCCCCC: 9, DDDDDDDDDDDDDDDDDDDDDDDDDDDDDD: 9, EEEEEEEEEEEEEEEEEEEEEEEEEEEEEE: 9}}).length <= 215, true);
chk('the real device error events are all counted (not urgent) except the rollback', Object.keys(DEVICE_EVENTS_).filter(function(k) { return DEVICE_EVENTS_[k] === 'error' && !DEVICE_ALERT_ALWAYS_[k]; }).sort(), ['CRASH', 'FOTA_ERROR', 'FOTA_REFUSED', 'TOO_MANY_FAILURES', 'WATCHDOG_RESET']);
chk('only the rollback is urgent', Object.keys(DEVICE_ALERT_ALWAYS_), ['ROLLBACK_DETECTED']);

// v19.97: watchdog resets are counted on their own (they repair themselves)
let ws = {}; const wseq = [];
for (let i = 0; i < 13; i++) { const p = deviceErrorPlan_('quiet', 5, ws, 'WATCHDOG_RESET', 'reset', T0 + i * 60000); ws = p.state; wseq.push(p.alert); }
chk('watchdog: 11 resets in 24 h do not page, the 12th pages once, the 13th does not', [wseq.slice(0, 11).some(function(x) { return x; }), wseq[11], wseq[12]], [false, true, false]);
chk('watchdog: 5 resets alone no longer page (the old behaviour paged here)', deviceErrorPlan_('quiet', 5, {s: T0, n: 4, sent: false, by: {WATCHDOG_RESET: 4}}, 'WATCHDOG_RESET', 'x', T0 + 1000).alert, false);
chk('watchdog: the log note counts resets against their own limit', deviceErrorPlan_('quiet', 5, {s: T0, n: 2, sent: false, by: {WATCHDOG_RESET: 2}}, 'WATCHDOG_RESET', 'x', T0 + 1000).note, 'log only: watchdog resets 3 of 12 in 24 h');
chk('watchdog: other errors are not held back by resets', deviceErrorPlan_('quiet', 5, {s: T0, n: 8, sent: false, by: {WATCHDOG_RESET: 4, CRASH: 4}}, 'CRASH', 'x', T0 + 1000).alert, true);
chk('watchdog: other errors still need their own 5', deviceErrorPlan_('quiet', 5, {s: T0, n: 7, sent: false, by: {WATCHDOG_RESET: 4, CRASH: 3}}, 'CRASH', 'x', T0 + 1000).alert, false);
chk('watchdog: the 13:21 to 18:04 day (5 counted resets) does not page', (function() { let s2 = {}, last = false; [0, 1, 2, 3, 4].forEach(function(i) { const p = deviceErrorPlan_('quiet', 5, s2, 'WATCHDOG_RESET', 'x', T0 + i * 3600000); s2 = p.state; last = last || p.alert; }); return last; })(), false);
chk('watchdog: always mode still pages every reset', deviceErrorPlan_('always', 5, {}, 'WATCHDOG_RESET', 'x', T0).alert, true);
chk('watchdog: a custom limit of 3 pages on the 3rd', [1, 2, 3].map(function(i) { return deviceErrorPlan_('quiet', 5, {s: T0, n: i - 1, sent: false, by: {WATCHDOG_RESET: i - 1}}, 'WATCHDOG_RESET', 'x', T0 + 1000, 3).alert; }), [false, false, true]);
chk('watchdog threshold setting: default 12', deviceAlertThreshold_(undefined, DEVICE_WATCHDOG_THRESHOLD_DEFAULT_), 12);
chk('watchdog threshold setting: a number is used', deviceAlertThreshold_('20', DEVICE_WATCHDOG_THRESHOLD_DEFAULT_), 20);
chk('watchdog threshold setting: nonsense falls back to 12', deviceAlertThreshold_('lots', DEVICE_WATCHDOG_THRESHOLD_DEFAULT_), 12);
chk('alert threshold setting is unchanged (default 5)', deviceAlertThreshold_(undefined), 5);
chk('split: resets and others are separated', deviceTroubleSplit_({n: 9, by: {WATCHDOG_RESET: 4, CRASH: 5}}), {selfHealing: 4, other: 5});
chk('split: only the watchdog reset is self-healing', Object.keys(DEVICE_ALERT_SELF_HEALING_), ['WATCHDOG_RESET']);
return exhFinish_('exhDeviceAlerts', fails, n);
}

function testExhFotaChunks_() {
const fails = [];
let n = 0;
function chk(label, actual, expected) { n++; exhCheck_(fails, label, actual, expected); }
chk('plan: first piece', fotaChunkPlan_(10, 0, 4), {ok: true, off: 0, len: 4, last: false});
chk('plan: last short piece', fotaChunkPlan_(10, 8, 4), {ok: true, off: 8, len: 2, last: true});
chk('plan: exact end is last', fotaChunkPlan_(8, 4, 4), {ok: true, off: 4, len: 4, last: true});
chk('plan: strings from the URL work', fotaChunkPlan_(10, '4', '4').ok, true);
chk('plan: off at size refused', fotaChunkPlan_(10, 10, 4).ok, false);
chk('plan: off beyond size refused', fotaChunkPlan_(10, 99, 4).ok, false);
chk('plan: negative off refused', fotaChunkPlan_(10, '-1', 4).ok, false);
chk('plan: len 0 refused', fotaChunkPlan_(10, 0, 0).ok, false);
chk('plan: len too big refused', fotaChunkPlan_(10, 0, FOTA_CHUNK_MAX_ + 1).ok, false);
chk('plan: max len allowed', fotaChunkPlan_(20000, 0, FOTA_CHUNK_MAX_).len, FOTA_CHUNK_MAX_);
chk('plan: empty off refused', fotaChunkPlan_(10, '', 4).ok, false);
chk('plan: missing off refused', fotaChunkPlan_(10, undefined, 4).ok, false);
chk('plan: decimal off refused', fotaChunkPlan_(10, '1.5', 4).ok, false);
chk('plan: text off refused', fotaChunkPlan_(10, 'abc', 4).ok, false);
chk('plan: exponent text refused', fotaChunkPlan_(10, '1e1', 4).ok, false);
chk('plan: size 0 refused', fotaChunkPlan_(0, 0, 4).ok, false);
// reassembly: pieces put back together are byte-for-byte the file, for awkward sizes, with signed bytes as Apps Script gives them
let seed = 12345;
function makeBytes(len) { const a = []; for (let i = 0; i < len; i++) { seed = (seed * 1103515245 + 12345) % 2147483648; a.push((seed >> 8) & 0xff); } return a.map(function(b) { return b > 127 ? b - 256 : b; }); }
[1, 2, 3, 4095, 4096, 4097, 8192, 8193, 13065, 40000].forEach(function(size) {
const bytes = makeBytes(size), f = {sha: 'ab12cd34ef56ab12cd34ef56', size: size, bytes: bytes};
let off = 0, got = [], pieces = 0, lastFlag = false, ok = true;
while (off < size) {
const r = fotaChunkReply_(f, {off: String(off), len: '4096', sha: 'ab12cd34ef56'});
if (!r.plan) { ok = false; break; }
const dec = Utilities.base64Decode(r.text);
if (dec.length !== r.plan.len) ok = false;
got = got.concat(Array.prototype.slice.call(dec));
off += r.plan.len; pieces++; lastFlag = r.plan.last;
}
chk('reassembly ' + size + ': all pieces served', ok, true);
chk('reassembly ' + size + ': same bytes', JSON.stringify(got.map(function(b) { return b & 0xff; })) === JSON.stringify(bytes.map(function(b) { return b & 0xff; })), true);
chk('reassembly ' + size + ': piece count', pieces, Math.ceil(size / 4096));
chk('reassembly ' + size + ': last piece flagged', lastFlag, true);
});
const f2 = {sha: 'ab12cd34ef56ab12cd34ef56', size: 9000, bytes: makeBytes(9000)};
chk('reply: wrong version answers ERR:STALE', fotaChunkReply_(f2, {off: '0', len: '4096', sha: 'ffffffffffff'}).text, 'ERR:STALE');
chk('reply: missing sha answers ERR:STALE', fotaChunkReply_(f2, {off: '0', len: '4096'}).text, 'ERR:STALE');
chk('reply: short sha answers ERR:STALE', fotaChunkReply_(f2, {off: '0', len: '4096', sha: 'ab12'}).text, 'ERR:STALE');
chk('reply: non-hex sha answers ERR:STALE', fotaChunkReply_(f2, {off: '0', len: '4096', sha: 'zzzzzzzzzzzz'}).text, 'ERR:STALE');
chk('reply: upper-case sha accepted', fotaChunkReply_(f2, {off: '0', len: '10', sha: 'AB12CD34EF56'}).plan.len, 10);
chk('reply: full sha accepted', fotaChunkReply_(f2, {off: '0', len: '10', sha: 'ab12cd34ef56ab12cd34ef56'}).plan.len, 10);
chk('reply: bad range answers ERR:RANGE', fotaChunkReply_(f2, {off: '9000', len: '10', sha: 'ab12cd34ef56'}).text, 'ERR:RANGE');
chk('reply: error text is not valid base64 (cannot be mistaken for data)', /^[A-Za-z0-9+\/=]+$/.test('ERR:STALE'), false);
chk('reply: 4096 bytes is 5464 characters', fotaChunkReply_(f2, {off: '0', len: '4096', sha: 'ab12cd34ef56'}).text.length, 5464);
chk('reply: a piece never exceeds the limit', fotaChunkReply_(f2, {off: '0', len: '8192', sha: 'ab12cd34ef56'}).plan.len <= FOTA_CHUNK_MAX_, true);
return exhFinish_('exhFotaChunks', fails, n);
}

function testExhDeviceVisibility_() {
const fails = [], H = 3600000;
exhCheck_(fails, 'manifest: new sha logs', fotaShouldLogManifest_('aaa', 1000, 'bbb', 2000), true);
exhCheck_(fails, 'manifest: same sha, recent, quiet', fotaShouldLogManifest_('aaa', 1000, 'aaa', 1000 + 5 * H), false);
exhCheck_(fails, 'manifest: same sha, 24h, logs', fotaShouldLogManifest_('aaa', 1000, 'aaa', 1000 + 24 * H), true);
exhCheck_(fails, 'manifest: first ever logs', fotaShouldLogManifest_(null, null, 'aaa', 5), true);
exhCheck_(fails, 'offline: never seen is 0', deviceOfflineHours_(null, 9 * H), 0);
exhCheck_(fails, 'offline: empty string is 0', deviceOfflineHours_('', 9 * H), 0);
exhCheck_(fails, 'offline: 7h', deviceOfflineHours_(1000, 1000 + 7 * H), 7);
exhCheck_(fails, 'offline: future clock never negative', deviceOfflineHours_(5000, 1000), 0);
exhCheck_(fails, 'offline: junk value', deviceOfflineHours_('abc', 1000), 0);
exhCheck_(fails, 'report: known event', deviceReportParse_('fota_staged', 'ok').event, 'FOTA_STAGED');
exhCheck_(fails, 'report: severity error', deviceReportParse_('CRASH', 'x').severity, 'error');
exhCheck_(fails, 'report: severity info', deviceReportParse_('BOOT', 'x').severity, 'info');
exhCheck_(fails, 'report: unknown event kept as text', deviceReportParse_('hack!', 'boom').detail, 'HACK: boom');
exhCheck_(fails, 'report: unknown is warn', deviceReportParse_('???', 'x').severity, 'warn');
exhCheck_(fails, 'report: prototype name not accepted', deviceReportParse_('constructor', '').known, false);
exhCheck_(fails, 'report: detail trimmed', deviceReportParse_('BOOT', 'a'.repeat(500)).detail.length, 200);
exhCheck_(fails, 'report: control chars removed', deviceReportParse_('BOOT', 'a\nb\tc').detail, 'a b c');
exhCheck_(fails, 'report: undefined safe', deviceReportParse_(undefined, undefined).event, 'UNKNOWN');
exhCheck_(fails, 'report: rate ok', deviceReportAllowed_(119), true);
exhCheck_(fails, 'report: rate blocked', deviceReportAllowed_(120), false);
exhCheck_(fails, 'log sender: system is blank', logSenderOrBlank_('system'), '');
exhCheck_(fails, 'log sender: real number kept', logSenderOrBlank_('919999999999'), '919999999999');
exhCheck_(fails, 'log sender: empty/undefined', logSenderOrBlank_(undefined) + logSenderOrBlank_(null) + logSenderOrBlank_(''), '');
const nowT = 100 * H, ex = [{name: 'a', maxHours: 30}, {name: 'b', maxHours: 3}, {name: 'c', maxHours: 30}];
const iss = function(inst, ok) { return JSON.stringify(triggerHealthIssues_(ex, inst, ok, nowT)); };
exhCheck_(fails, 'heartbeat: all fine', iss(['a', 'b', 'c'], {a: nowT - H, b: nowT - H, c: nowT - H}), '[]');
exhCheck_(fails, 'heartbeat: missing trigger', iss(['a', 'c'], {a: nowT, c: nowT}), JSON.stringify([{name: 'b', kind: 'MISSING', hours: 0}]));
exhCheck_(fails, 'heartbeat: overdue 30h job', iss(['a', 'b', 'c'], {a: nowT - 31 * H, b: nowT, c: nowT}), JSON.stringify([{name: 'a', kind: 'OVERDUE', hours: 31}]));
exhCheck_(fails, 'heartbeat: 3h job overdue at 4h', iss(['a', 'b', 'c'], {a: nowT, b: nowT - 4 * H, c: nowT}), JSON.stringify([{name: 'b', kind: 'OVERDUE', hours: 4}]));
exhCheck_(fails, 'heartbeat: exactly at limit is fine', iss(['a', 'b', 'c'], {a: nowT - 30 * H, b: nowT, c: nowT}), '[]');
exhCheck_(fails, 'heartbeat: no record yet is not overdue', iss(['a', 'b', 'c'], {}), '[]');
exhCheck_(fails, 'heartbeat: missing beats overdue', iss(['a', 'c'], {a: nowT - 99 * H, c: nowT}), JSON.stringify([{name: 'a', kind: 'OVERDUE', hours: 99}, {name: 'b', kind: 'MISSING', hours: 0}]));
exhCheck_(fails, 'heartbeat: empty inputs safe', JSON.stringify(triggerHealthIssues_(null, null, null, nowT)), '[]');
exhCheck_(fails, 'heartbeat: expect table has the reminder job', TRIGGER_EXPECT_.some(function(e) { return e.name === 'sendTimedReminders'; }), true);
exhCheck_(fails, 'mpy: real header detected', fotaIsMpy_([77, 6, 0, 31, 1]), true);
exhCheck_(fails, 'mpy: signed java bytes ok', fotaIsMpy_([77, 6, -1, 31, 1]), true);
exhCheck_(fails, 'mpy: python text is not mpy', fotaIsMpy_([35, 32, 82, 101, 116, 105]), false);
exhCheck_(fails, 'mpy: too short', fotaIsMpy_([77, 6]), false);
exhCheck_(fails, 'mpy: empty/null', fotaIsMpy_(null), false);
exhCheck_(fails, 'mpy: version 9 rejected', fotaIsMpy_([77, 9, 0, 0, 0]), false);
exhCheck_(fails, 'contain: finds name', fotaBytesContain_([1, 99, 104, 101, 99, 107, 2], 'check'), true);
exhCheck_(fails, 'contain: missing', fotaBytesContain_([1, 99, 104, 2], 'check'), false);
exhCheck_(fails, 'contain: signed bytes', fotaBytesContain_([-1, 97, 98], 'ab'), true);
exhCheck_(fails, 'manifest: text 2 parts', fotaManifestLine_('abc', 10, 'py'), 'abc|10');
exhCheck_(fails, 'manifest: mpy 3 parts', fotaManifestLine_('abc', 10, 'mpy'), 'abc|10|mpy');
exhCheck_(fails, 'report: DATA_CHANGED is a known info event', deviceReportParse_('DATA_CHANGED', 'x').known && deviceReportParse_('DATA_CHANGED', 'x').severity === 'info', true);
exhCheck_(fails, 'report: RENDER_ERROR is a known warn event', deviceReportParse_('RENDER_ERROR', 'x').known && deviceReportParse_('RENDER_ERROR', 'x').severity === 'warn', true);
exhCheck_(fails, 'report: FOTA_UP_TO_DATE is a known info event', deviceReportParse_('FOTA_UP_TO_DATE', 'x').known && deviceReportParse_('FOTA_UP_TO_DATE', 'x').severity === 'info', true);
exhCheck_(fails, 'report: FOTA_CHECK_RETRY is a known warn event (logged, no WhatsApp)', deviceReportParse_('FOTA_CHECK_RETRY', 'x').known && deviceReportParse_('FOTA_CHECK_RETRY', 'x').severity === 'warn', true);
exhCheck_(fails, 'report: FOTA_CHECK_RETRY keeps the error text', deviceReportParse_('FOTA_CHECK_RETRY', 'check failed: [Errno 116] ETIMEDOUT (hours in a row: 1)').detail.indexOf('ETIMEDOUT') >= 0, true);
exhCheck_(fails, 'report: WIFI_SWITCH is a known info event (logged, no WhatsApp)', deviceReportParse_('WIFI_SWITCH', 'x').known && deviceReportParse_('WIFI_SWITCH', 'x').severity === 'info', true);
exhCheck_(fails, 'report: WIFI_SWITCH keeps the network name', deviceReportParse_('WIFI_SWITCH', 'no data via Home WiFi, trying the next best network').detail.indexOf('Home WiFi') >= 0, true);
exhCheck_(fails, 'report: WATCHDOG_RESET is a known error event (WhatsApp alert)', deviceReportParse_('WATCHDOG_RESET', 'x').known && deviceReportParse_('WATCHDOG_RESET', 'x').severity === 'error', true);
exhCheck_(fails, 'report: WATCHDOG_RESET keeps the last step', deviceReportParse_('WATCHDOG_RESET', 'the board was reset by the watchdog, last step before it: idle@4242').detail.indexOf('idle@4242') >= 0, true);
exhCheck_(fails, 'version: BOT_VERSION_ looks like vNN.NN', /^v\d+\.\d+$/.test(BOT_VERSION_), true);
exhCheck_(fails, 'report: FOTA_ERROR stays error severity (the 3-hours-in-a-row alert)', deviceReportParse_('FOTA_ERROR', 'x').severity, 'error');
return exhFinish_('device visibility', fails, 54);
}

/** v19.85: device visibility helpers (pure). Also the catch-all group for older fixes (see TEST-MAINTENANCE RULE). */
function testExhReviewFixes_() {
const fails = [], ownReply = /^\s*(?:[✅🔐🔒⚠️📌]\s*)*(?:expense recorded|reminder\s+r?\d+\s+set)\b/i;
exhCheck_(fails, 'force: plain expense', forceExpenseIntent_('EXPENSE_LOG', 'petrol 500'), true);
exhCheck_(fails, 'force: not paid', forceExpenseIntent_('EXPENSE_LOG', 'Not paid rent 25000'), false);
exhCheck_(fails, 'force: budget', forceExpenseIntent_('EXPENSE_LOG', 'Budget for groceries 5000'), false);
exhCheck_(fails, 'force: last friday', forceExpenseIntent_('EXPENSE_LOG', 'Spent 500 last Friday'), false);
exhCheck_(fails, 'force: other intent', forceExpenseIntent_('GENERAL', 'petrol 500'), false);
exhCheck_(fails, 'force: no intent', forceExpenseIntent_('', 'petrol 500'), false);
exhCheck_(fails, 'review: quick-parser override never flagged', aiReadNeedsReview_(true), false);
exhCheck_(fails, 'vault pick: by id after sort', vaultRowIsPicked_({rowNumber: 3, expectId: 'R-B'}, 2, 'R-B'), true);
exhCheck_(fails, 'vault pick: same row, other id', vaultRowIsPicked_({rowNumber: 3, expectId: 'R-B'}, 3, 'R-A'), false);
exhCheck_(fails, 'vault pick: id with spaces', vaultRowIsPicked_({rowNumber: 3, expectId: 'R-B'}, 9, ' R-B '), true);
exhCheck_(fails, 'vault pick: row only', vaultRowIsPicked_({rowNumber: 3}, 3, 'x'), true);
exhCheck_(fails, 'vault pick: row only other', vaultRowIsPicked_({rowNumber: 3}, 4, 'x'), false);
exhCheck_(fails, 'vault pick: no filter', vaultRowIsPicked_({}, 7, ''), true);
const o = vaultDisambiguateOpts_([{n: 1, rowNumber: 2, label: 'HDFC'}, {n: 2, rowNumber: 3, label: 'HDFC'}], {2: 'R-A', 3: 'R-B'});
exhCheck_(fails, 'opts keep id 1', o[0].id, 'R-A');
exhCheck_(fails, 'opts keep id 2', o[1].id, 'R-B');
exhCheck_(fails, 'opts label disambiguated', o[1].label, 'HDFC · ID R-B');
exhCheck_(fails, 'own reply pasted: expense', ownReply.test('✅ Expense recorded:\n• ₹500'), true);
exhCheck_(fails, 'own reply pasted: reminder', ownReply.test('✅ Reminder R3 set'), true);
exhCheck_(fails, 'own reply pasted: normal text', ownReply.test('petrol 500 expense recorded earlier'), false);
return exhFinish_('review fixes', fails, 19);
}

/** Runs only the exhaustive suite and prints how many checks ran. */
function debugRunExhaustiveTests() {
const groups = [['exhIntent', testExhIntent_], ['exhExpenseParsing', testExhExpenseParsing_], ['exhVaultRouting', testExhVaultRouting_], ['exhPinLeak', testExhPinLeak_], ['exhSecretsPhones', testExhSecretsAndPhones_], ['exhLanguageSafety', testExhLanguageAndSafety_], ['exhReminderParsing', testExhReminderParsing_], ['exhReminderSchedule', testExhReminderSchedule_], ['exhPeriodsDates', testExhPeriodsAndDates_], ['exhReviewFixes', testExhReviewFixes_], ['exhLedAlerts', testExhLedAlerts_], ['exhDeviceVisibility', testExhDeviceVisibility_], ['exhFotaChunks', testExhFotaChunks_], ['exhDeviceAlerts', testExhDeviceAlerts_], ['exhV1992Fixes', testExhV1992Fixes_], ['exhDeviceDuplicateReports', testExhDeviceDuplicateReports_]];
const results = {}; let total = 0, failed = 0;
groups.forEach(function(g) {
try { const n = g[1](); total += n; results[g[0]] = 'PASS (' + n + ' checks)'; }
catch (err) { failed++; results[g[0]] = 'FAIL: ' + String(err && err.message || err).slice(0, 600); }
});
results._summary = failed ? failed + ' group(s) FAILED' : 'ALL PASSED: ' + total + ' checks';
results._version = BOT_VERSION_;
console.log(JSON.stringify(results, null, 2));
return results;
}

function testDateHelpers_() {
assertEq_('addDays', isoAddDays_('2026-03-01', -1), '2026-02-28');
assertEq_('addDays leap', isoAddDays_('2028-03-01', -1), '2028-02-29');
assertEq_('addMonths', isoAddMonths_('2026-01-15', -1), '2025-12-01');
assertEq_('addMonths12', isoAddMonths_('2026-10-29', -12), '2025-10-01');
assertEq_('monthEnd', isoMonthEnd_('2026-02-10'), '2026-02-28');
assertEq_('dow', isoDayOfWeek_('2026-10-29'), 4);
assertEq_('normalize bad', normalizeExpenseDate_('2026-02-30'), '');
assertEq_('normalize ok', normalizeExpenseDate_('2026-02-28'), '2026-02-28');
assertEq_('rolling start', rollingStartForExpenseDate_('2026-10-29'), '2025-10-01');
assertEq_('loose', parseLooseDate_('5/3/2026'), '2026-03-05');
}

function testQueryPeriods_() {
const t = '2026-10-29';
assertEq_('last month', JSON.stringify(expenseQueryPeriod_('expenses last month', t)), JSON.stringify({start:'2026-09-01', end:'2026-09-30', label:'previous calendar month'}));
assertEq_('march', expenseQueryPeriod_('spend in march', t).start, '2026-03-01');
assertEq_('future month rolls back', expenseQueryPeriod_('spend in december', t).start, '2025-12-01');
assertEq_('may verb ignored', expenseQueryPeriod_('may I see this month expenses', t).label, 'current month to date');
assertEq_('may month', expenseQueryPeriod_('expenses in may', t).start, '2026-05-01');
assertEq_('range', expenseQueryPeriod_('expenses from 2026-1-5 to 2026-01-31', t).start, '2026-01-05');
assertEq_('last week', expenseQueryPeriod_('last week expenses', t).end, '2026-10-25');
}

function testExpenseParsing_() {
const a = deterministicSingleExpense_('I spent 1200 on groceries');
if (!a || a.amount !== 1200 || a.category !== 'Groceries') throw new Error('groceries parse failed: ' + JSON.stringify(a));
const b = deterministicSingleExpense_('school fees 1.5 lakh');
if (!b || b.amount !== 150000 || b.category !== 'Education') throw new Error('school fees parse failed: ' + JSON.stringify(b));
const c = validateExpenses_([b], 'school fees 1.5 lakh');
if (!c.length || c[0].isRecurring !== false || c[0].budgetBucket !== 'Education') throw new Error('Education recurrence policy failed');
const d = validateExpenses_([{amount: 500, category: 'Groceries'}], 'groceries 500');
if (!d.length || d[0].isRecurring !== true || d[0].budgetBucket !== 'Recurring') throw new Error('Groceries recurrence policy failed');
const e = validateExpenses_([{amount: 900, category: 'Fuel'}], 'petrol 900 one-time');
if (!e.length || e[0].isRecurring !== false) throw new Error('Explicit one-time policy failed');
assertEq_('formula guard', sanitizeSheetText_('=HYPERLINK("x")'), "'=HYPERLINK(\"x\")");
}

