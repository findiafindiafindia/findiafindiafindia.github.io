/* ========================================================================== */
/* DAILY EXPENSE SUMMARY — optional time trigger at 00:01 Asia/Kolkata */
/* ========================================================================== */


/** Single source of the daily-summary numbers (used by all three senders). Returns null when there is no ledger yet. */
function expenseSummaryData_() {
const ss = spreadsheet_();
const sh = ss.getSheetByName(CFG.EXPENSE_SHEET);
if (!sh || sh.getLastRow() < 2) return null;

ensureExpenseHeaders_(sh);

const tz = IST_TZ_;
const today = todayIst_();

// Report through yesterday.
const through = isoAddDays_(today, -1);

// Current calendar month.
const monthStart = isoMonthStart_(today);

// Previous complete calendar month (prevEnd is exclusive).
const prevStart = isoAddMonths_(monthStart, -1);
const prevEnd = monthStart;
const prevLast = isoAddDays_(monthStart, -1);
const prevMonthName = MONTH_NAMES_LONG_[Number(prevStart.slice(5, 7)) - 1] + ' ' + prevStart.slice(0, 4);

// Rolling 12 complete calendar months, ending last month.
const rollingStart = rollingStartForExpenseDate_(today);
const rollingThrough = isoAddDays_(monthStart, -1);
const prevRollingStart = isoAddMonths_(rollingStart, -12);
const prevRollingThrough = isoAddDays_(rollingStart, -1);

// Calendar year-to-date, through yesterday.
// Year-to-date follows the REPORT date (yesterday): on 1 January it shows the completed previous year.
const yearStart = through.slice(0, 4) + '-01-01';

const headers = sh
.getRange(1, 1, 1, sh.getLastColumn())
.getDisplayValues()[0]
.map(function(h) {
return String(h || '').trim();
});

const col = {};
headers.forEach(function(h, i) {
col[h] = i;
});

const rows = sh
.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn())
.getValues();

const totals = {
mtd: {
Recurring: 0,
Education: 0,
Vacation: 0
},
prevRecurring: 0,
rolling12m: 0,
prevRolling12m: 0,
ytdEducation: 0,
ytdVacation: 0
};


rows.forEach(function(r) {
const dateValue = r[col.ExpenseDate];

const date = normalizeExpenseDate_(
dateValue instanceof Date
? Utilities.formatDate(dateValue, tz, 'yyyy-MM-dd')
: String(dateValue || '')
);

const amount = Number(r[col.Amount]);

if (!date || !Number.isFinite(amount) || amount <= 0) return;

const cat = String(r[col.Category] || 'Miscellaneous');

const bucket = String(
r[col.BudgetBucket] ||
(cat === 'Education'
? 'Education'
: cat === 'Vacation'
? 'Vacation'
: 'Recurring')
);

const recurringValue =
col.IsRecurring !== undefined ? r[col.IsRecurring] : '';

const recurring = isExpenseRecurringValue_(
recurringValue,
bucket,
cat
);

const normalizedBucket = bucket.trim().toLowerCase();

const isRecurringExpense =
recurring && normalizedBucket === 'recurring';

// Current month to date: requested category totals.
if (date >= monthStart && date <= through) {
if (normalizedBucket === 'recurring' && recurring) {
totals.mtd.Recurring += amount;
} else if (normalizedBucket === 'education') {
totals.mtd.Education += amount;
} else if (normalizedBucket === 'vacation') {
totals.mtd.Vacation += amount;
}

}

// Previous complete calendar month: recurring only.
if (
isRecurringExpense &&
date >= prevStart &&
date < prevEnd
) {
totals.prevRecurring += amount;
}

// Rolling 12 complete calendar months: recurring only.
if (
isRecurringExpense &&
date >= rollingStart &&
date <= rollingThrough
) {
totals.rolling12m += amount;
}

// Previous 12 complete calendar months (the 12 months before the rolling window): recurring only. Same definition as LED_STATUS!H7.
if (
isRecurringExpense &&
date >= prevRollingStart &&
date <= prevRollingThrough
) {
totals.prevRolling12m += amount;
}

// Calendar YTD Education and Vacation totals.
if (date >= yearStart && date <= through) {
if (normalizedBucket === 'education') {
totals.ytdEducation += amount;
} else if (normalizedBucket === 'vacation') {
totals.ytdVacation += amount;
}
}
});

// Average across exactly 12 complete calendar months.
const rolling12mAverage = totals.rolling12m / 12;

const currentMonthPeriod = through < monthStart
? formatExpenseDateForMessage_(monthStart) + ', month just started'
: formatExpenseDateForMessage_(monthStart) + ' to ' + formatExpenseDateForMessage_(through);

const rollingPeriod =
formatExpenseDateForMessage_(rollingStart) +
' to ' +
formatExpenseDateForMessage_(rollingThrough);

return {through: through, currentMonthPeriod: currentMonthPeriod, rollingPeriod: rollingPeriod, totals: totals, rolling12mAverage: rolling12mAverage, prevRollingPeriod: formatExpenseDateForMessage_(prevRollingStart) + ' to ' + formatExpenseDateForMessage_(prevRollingThrough)};
}

/* ========================================================================== */
/* DAILY COMBINED BRIEFING — the only daily WhatsApp summary                    */
/*   sendDailyCombinedBriefing : 14-variable template = expense summary with     */
/*   previous-12-month comparison and spend growth + retirement ages            */
/*   (LED_STATUS B40/B41). Template: WHATSAPP_TEMPLATE_COMBINED_BRIEFING         */
/*   (+ WHATSAPP_TEMPLATE_COMBINED_BRIEFING_LANGUAGE, default en).               */
/*   Schedule it once with installDailyCombinedBriefingTrigger().                */
/* ========================================================================== */

function summaryAmount_(n) {
return String(Math.round(n).toLocaleString('en-IN'));
}

/** Retirement ages come from LED_STATUS display cells; keep only the age so the template wording ("years of age") is not doubled. */
function summaryAgeText_(raw) {
const s = String(raw == null ? '' : raw).replace(/[\r\n\t]+/g, ' ').trim()
.replace(/\s*(years?|yrs?)(\s+of\s+age)?\s*$/i, '').trim();
return s || 'n/a';
}

/** Round retirement age to nearest whole year and convert each digit to a WhatsApp keycap emoji. */
function summaryAgeEmoji_(raw) {
  const cleaned = String(raw == null ? '' : raw).replace(/,/g, '').trim();
  // Number('') is 0, so an empty value must be rejected explicitly; an age of 0 or less is not meaningful.
  const age = cleaned === '' ? NaN : Math.round(Number(cleaned));
  if (!Number.isFinite(age) || age <= 0) return 'n/a';

  return String(age).replace(/[0-9]/g, function(d) {
    return d + '\uFE0F\u20E3';
  });
}

/** Sends one template (same parameters) to every allow-listed number and logs the outcome. */
function sendSummaryTemplate_(templateName, language, parameters, tag, useLedger) {
let sent = 0;
let failed = 0;
// v19.63: with useLedger, recipients who already received today's briefing are skipped, so a retry only reaches the people who missed it.
const ledgerKey = 'DELIVERED_' + tag;
let ledger = {date: todayIst_(), h: []};
if (useLedger) { try { const l = JSON.parse(String(props_().getProperty(ledgerKey) || '{}')); if (l && l.date === ledger.date && Array.isArray(l.h)) ledger = l; } catch (caught_) { logCatch_('summary send ledger unreadable, restarted (sendSummaryTemplate_)', caught_); } }
Array.from(new Set(allowlist_())).forEach(function(phone) {
const ph = sha256Hex_(cleanPhone_(phone)).slice(0, 8);
if (useLedger && ledger.h.indexOf(ph) >= 0) { sent++; return; }
try {
const ok = sendWhatsAppTemplate_(phone, templateName, parameters, language);
if (ok) { sent++; if (useLedger && !templatePreviewMode_()) { ledger.h.push(ph); try { props_().setProperty(ledgerKey, JSON.stringify(ledger)); PROPS_MEMO_ = null; } catch (caught_) { logCatch_('briefingLedger', caught_); } } } else failed++;
} catch (err) {
failed++;
appendWebhookLog_(tag + '_DELIVERY_ERROR', 'Summary template send failed', 'Template=' + templateName, phone, '', err);
}
});
appendWebhookLog_(tag + '_COMPLETE', 'Summary template run completed', 'recipients=' + (sent + failed) + '; accepted=' + sent + '; failed=' + failed, '', '', failed ? new Error('One or more summary template deliveries failed') : null);
return {sent: sent, failed: failed};
}

function summaryTemplateName_(prop) {
const name = String(prop_(prop, false) || '').trim();
if (!name) throw new Error('Approved template not configured; set ' + prop);
return name;
}

/**
* Only the spend-growth values are bolded (they carry no rupee sign in front of them in the template, so WhatsApp
* renders *text* correctly). Amounts are plain numbers because the template already prints the rupee sign before
* them; an asterisk straight after a currency symbol is not rendered as bold.
* Set COMBINED_BRIEFING_BOLD=0 to turn the growth bold off.
*/
function briefingBold_(text) {
return String(prop_('COMBINED_BRIEFING_BOLD', false) || '1').trim() === '0' ? String(text) : '*' + text + '*';
}

/** The 11 expense variables, the latest monthly average again, then the 2 retirement ages = the 14 template variables. */
function combinedBriefingParameters_(d, ages) {
const growth = expenseGrowthText_(d.totals.rolling12m, d.totals.prevRolling12m);
return [
formatExpenseDateForMessage_(d.through), // {{1}} Report date (data is through yesterday)
d.currentMonthPeriod, // {{2}} Current month period
summaryAmount_(d.totals.mtd.Recurring), // {{3}} This month so far, recurring
d.rollingPeriod, // {{4}} Latest 12-month period
summaryAmount_(d.rolling12mAverage), // {{5}} Latest monthly average (recurring)
d.prevRollingPeriod, // {{6}} Previous 12-month period
summaryAmount_(d.totals.prevRolling12m / 12), // {{7}} Previous monthly average (recurring)
briefingBold_(growth.pct), // {{8}} Growth %, signed, with red/green marker (or n/a)
briefingBold_(growth.perMonth), // {{9}} Growth per month, signed with rupee sign (or n/a)
summaryAmount_(d.totals.ytdEducation), // {{10}} Education YTD
summaryAmount_(d.totals.ytdVacation), // {{11}} Vacation YTD
summaryAmount_(d.rolling12mAverage), // {{12}} Latest monthly average again (used inside the retirement sentence; Meta does not allow reusing {{5}})
summaryAgeEmoji_(ages.corpusAge), // {{13}} Age the retirement fund (equity + debt) lasts to, as keycap emoji
summaryAgeEmoji_(ages.debtAge) // {{14}} Age debt funds alone last to, as keycap emoji
];
}

/** Retirement ages (fund incl. debt, debt-only) from LED_STATUS after refreshing the metrics. */
function retirementAgesFromLed_() {
updateLedStatusExpenses();
SpreadsheetApp.flush();
const sh = spreadsheet_().getSheetByName(CFG.LED_SHEET);
if (!sh) throw new Error('LED_STATUS sheet missing');
return {
corpusAge: summaryAgeText_(sh.getRange('B40').getDisplayValue()),
debtAge: summaryAgeText_(sh.getRange('B41').getDisplayValue())
};
}

/** 14-variable template = expense summary + retirement outlook. */
function sendDailyCombinedBriefing() {
try {
sendDailyCombinedBriefingCore_();
triggerOk_('sendDailyCombinedBriefing');
} catch (err) {
appendWebhookLog_('BRIEFING_FATAL', 'sendDailyCombinedBriefing failed', '', '', '', err);
throw err;
} finally {
// Renewal reminders run even if the briefing failed; they are silent unless WHATSAPP_TEMPLATE_RENEWAL_REMINDER is set.
try { sendRenewalReminders_(false); }
catch (err) { appendWebhookLog_('RENEWAL_REMINDER_FATAL', 'Renewal reminder run failed', '', '', '', err); alertOwnerFailure_('RENEWAL_REMINDER_FAILED', String(err && err.message || err).slice(0, 150)); }
// Family reminders (reminders_ai sheet); silent unless WHATSAPP_TEMPLATE_REMINDER is set.
try { sendDueReminders_(false); }
catch (err) { appendWebhookLog_('REMINDER_FATAL', 'Reminder run failed', '', '', '', err); alertOwnerFailure_('REMINDER_RUN_FAILED', String(err && err.message || err).slice(0, 150)); }
}
}

function sendDailyCombinedBriefingCore_() {
try {
const d = expenseSummaryData_();
if (!d) {
// v19.83: no data is logged; a MISSING expenses sheet is also reported to the owner (an empty sheet stays quiet).
let missing = false;
try { missing = !spreadsheet_().getSheetByName(CFG.EXPENSE_SHEET); } catch (caught_) { logCatch_('briefingMissingCheck', caught_); }
appendWebhookLog_('BRIEFING_SKIPPED_NO_DATA', missing ? 'Daily briefing skipped: the expenses sheet is missing' : 'Daily briefing skipped: no expense rows yet', '', '', '', null);
if (missing) { try { alertOwnerFailure_('BRIEFING_SKIPPED', 'The daily briefing was skipped because the expenses sheet "' + CFG.EXPENSE_SHEET + '" is missing or renamed.'); } catch (caught_) { logCatch_('briefingSkipAlert', caught_); } }
markBriefingOk_(); return;
}
const templateName = summaryTemplateName_('WHATSAPP_TEMPLATE_COMBINED_BRIEFING');
const language = prop_('WHATSAPP_TEMPLATE_COMBINED_BRIEFING_LANGUAGE', false) || 'en';
const ages = retirementAgesFromLed_();
if (ages.corpusAge === 'n/a' || ages.debtAge === 'n/a') {
// A retirement statement with "n/a years" would be misleading: do not send; the V2 summary can still be used.
throw new Error('LED_STATUS B40/B41 (retirement ages) are empty; combined briefing not sent');
}
const res = sendSummaryTemplate_(templateName, language, combinedBriefingParameters_(d, ages), 'DAILY_COMBINED', true);
if (res.sent > 0 && res.failed === 0) markBriefingOk_(); // v19.63: only a fully delivered briefing counts as done
if (res.failed > 0) alertOwnerFailure_('BRIEFING_DELIVERY_FAILED', res.failed + ' recipient(s) did not accept the daily briefing (accepted: ' + res.sent + ').');
} catch (err) {
appendWebhookLog_('DAILY_COMBINED_FATAL', 'Combined briefing failed before delivery', '', '', '', err);
alertOwnerFailure_('DAILY_BRIEFING_FAILED', String(err && err.message || err).slice(0, 180));
throw err;
}
}

/** Run once: installs the daily briefing trigger (runs between 10:00 and 11:00 IST) and the watchdog (12:00 IST). Replaces only its own triggers. */
function installDailyCombinedBriefingTrigger() {
ScriptApp.getProjectTriggers().forEach(function(t) {
if (t.getHandlerFunction() === 'sendDailyCombinedBriefing') ScriptApp.deleteTrigger(t);
});
ScriptApp.newTrigger('sendDailyCombinedBriefing').timeBased().everyDays(1).atHour(10).inTimezone('Asia/Kolkata').create();
// Watchdog at 12:00 IST (after the 10:00-11:00 briefing window): tells the owner if the briefing did not complete.
ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === 'dailyWatchdog') ScriptApp.deleteTrigger(t); });
ScriptApp.newTrigger('dailyWatchdog').timeBased().everyDays(1).atHour(12).inTimezone('Asia/Kolkata').create();
}

function testBriefingFormatting_() {
const saved = props_().getProperty('COMBINED_BRIEFING_BOLD');
try {
props_().deleteProperty('COMBINED_BRIEFING_BOLD'); PROPS_MEMO_ = null;
assertEq_('growth bold', briefingBold_('\uD83D\uDD34 +6.0%'), '*\uD83D\uDD34 +6.0%*');
props_().setProperty('COMBINED_BRIEFING_BOLD', '0'); PROPS_MEMO_ = null;
assertEq_('growth bold off', briefingBold_('+6.0%'), '+6.0%');
} finally {
if (saved == null) props_().deleteProperty('COMBINED_BRIEFING_BOLD'); else props_().setProperty('COMBINED_BRIEFING_BOLD', saved);
PROPS_MEMO_ = null;
}
return true;
}

function testSummaryAgeEmoji_() {
assertEq_('whole age', summaryAgeEmoji_('92'), '9\uFE0F\u20E32\uFE0F\u20E3');
assertEq_('rounds to nearest year', summaryAgeEmoji_('92.5'), '9\uFE0F\u20E33\uFE0F\u20E3');
assertEq_('comma tolerated', summaryAgeEmoji_(' 1,02 '), '1\uFE0F\u20E30\uFE0F\u20E32\uFE0F\u20E3');
assertEq_('not a number', summaryAgeEmoji_('n/a'), 'n/a');
assertEq_('empty', summaryAgeEmoji_(''), 'n/a');
assertEq_('null', summaryAgeEmoji_(null), 'n/a');
assertEq_('zero', summaryAgeEmoji_('0'), 'n/a');
assertEq_('negative', summaryAgeEmoji_('-5'), 'n/a');
return true;
}

function testSummaryAgeText_() {
assertEq_('plain', summaryAgeText_('92'), '92');
assertEq_('with years', summaryAgeText_('92 years'), '92');
assertEq_('with yrs of age', summaryAgeText_(' 92.5 yrs of age '), '92.5');
assertEq_('empty', summaryAgeText_(''), 'n/a');
assertEq_('newline', summaryAgeText_('92\n'), '92');
return true;
}

