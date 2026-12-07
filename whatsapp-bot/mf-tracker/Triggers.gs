/**
 * Triggers.gs
 * "NAV Tools" menu, plus setupAll(): ONE function that sets up every trigger of the whole project from nothing.
 *
 * setupAll() - run it from the editor (or NAV Tools > Set up everything) after ANY update, or after deleting all triggers.
 * It is safe to run again and again: each trigger is replaced, never duplicated.
 *   1. Finance bot       setupEverything(): timezone, Drive access, sheets and headers, daily briefing 10:00-11:00 + watchdog 12:00,
 *                        LED status 00:10, timed reminders every 15 min, log cleanup 06:00, dead-man check 10:00 (if enabled)
 *   2. Funds NAV         refreshNavs every 6 hours (hours in MASTER_NAV_HOURS_: 01, 07, 13, 19 IST). Fills the Funds sheet.
 *   3. AMFI cache        scheduledNavRefresh every 6 hours (MASTER_AMFI_CACHE_TIMES_: 01:15, 07:15, 13:15, 19:15 IST).
 *                        Fills AMFI_NAV_Cache, which GET_NAVAMFI() reads.
 *                        (refreshNavs does NOT touch this cache while NAV_CONFIG.LATEST_FROM_SHEET_FORMULAS is false,
 *                         which is why GET_NAVAMFI used to show old data.) It also refreshes the cache once, right now.
 *   4. Weekly review     sendWeeklyMoneyReview, Mondays 20:00 IST (set MASTER_WEEKLY_REVIEW_ = false to skip)
 *   5. Check             lists missing / duplicate / unexpected triggers, the cache age, and any GET_NAVAMFI formula that
 *                        will not recalculate. Changes nothing.
 * Triggers it does not know about (for example the self-installing debug-reply trigger) are reported and left alone.
 */

var MASTER_TZ_ = 'Asia/Kolkata';
var MASTER_WEEKLY_REVIEW_ = true;
// NAV refresh schedule: EDIT HERE to change how often NAVs refresh (IST, 24h clock). Keep the total number of
// triggers in the project under 20 (Google's limit); each entry below is one trigger.
var MASTER_NAV_HOURS_ = [1, 7, 13, 19];                                   // refreshNavs: Funds sheet, every 6 hours
var MASTER_AMFI_CACHE_TIMES_ = [{h: 1, m: 15}, {h: 7, m: 15}, {h: 13, m: 15}, {h: 19, m: 15}];   // scheduledNavRefresh: AMFI cache

function onOpen() {
  var menu = SpreadsheetApp.getUi()
    .createMenu('NAV Tools')
    .addItem('Refresh NAVs now', 'refreshNavs')
    .addSeparator()
    .addItem('Set up everything (all triggers)', 'setupAll')
    .addItem('Show all triggers', 'showAllTriggers')
    .addSeparator()
    .addItem('Turn on daily auto-refresh', 'installDailyTrigger')
    .addItem('Turn off auto-refresh', 'removeTriggers')
    .addItem('Show auto-refresh status', 'showTriggerStatus');
  if (typeof addAmfiMenuItems_ === 'function') { addAmfiMenuItems_(menu); }   // items from AmfiNav.gs, if present
  menu.addToUi();
}

/** Creates the refreshNavs triggers at MASTER_NAV_HOURS_ (replaces any existing refresh triggers). */
function installDailyTrigger() {
  removeTriggers_();
  MASTER_NAV_HOURS_.forEach(function (h) {
    ScriptApp.newTrigger('refreshNavs').timeBased().everyDays(1).atHour(h).inTimezone(MASTER_TZ_).create();
  });
  notify_('Auto-refresh is on. NAVs will refresh daily around ' + MASTER_NAV_HOURS_.map(function (h) { return masterPad2_(h) + ':00'; }).join(', ') +
         ' IST. Apps Script runs time triggers within the chosen hour, not at an exact minute.');
}

function removeTriggers() {
  var n = removeTriggers_();
  notify_(n ? 'Auto-refresh turned off (' + n + ' trigger removed).' : 'No auto-refresh trigger was set.');
}

function showTriggerStatus() {
  var n = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'refreshNavs'; }).length;
  notify_(n ? 'Auto-refresh is ON (' + n + ' runs a day, around ' + MASTER_NAV_HOURS_.map(function (h) { return masterPad2_(h) + ':00'; }).join(', ') + ' IST).' : 'Auto-refresh is OFF.');
}

function removeTriggers_() {
  var removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'refreshNavs') { ScriptApp.deleteTrigger(t); removed++; }
  });
  return removed;
}

   function reinstallDeadmanTrigger() {
     CacheService.getScriptCache().remove('DM_TRIG_SYNC');
     ensureDeadmanTrigger_();
   }

/* ======================= MOTHER FUNCTION ======================= */

/** Every trigger this project should have: handler -> how many. */
function masterExpectedTriggers_() {
  var exp = {
    sendDailyCombinedBriefing: 1, dailyWatchdog: 1, updateLedStatusExpenses: 1, clearWebhookLogsDaily_: 1,
    sendTimedReminders: 1, refreshNavs: MASTER_NAV_HOURS_.length, scheduledNavRefresh: MASTER_AMFI_CACHE_TIMES_.length
  };
  if (MASTER_WEEKLY_REVIEW_) exp.sendWeeklyMoneyReview = 1;
  var dm = '';
  try { dm = String(PropertiesService.getScriptProperties().getProperty('DEADMAN_ENABLED') || '').trim(); } catch (e) {}
  if (dm === '1') exp.deadmanDailyCheck = 1;
  return exp;
}

function setupAll() {
  var steps = [];
  var step = function (name, fn) {
    try { var r = fn(); steps.push('✅ ' + name + (r ? ' — ' + r : '')); }
    catch (e) { steps.push('❌ ' + name + ' — ' + String(e && e.message || e).slice(0, 200)); }
  };

  step('Finance bot setup (sheets, timezone, Drive, briefing, watchdog, LED, reminders, log cleanup, dead-man)', function () {
    if (typeof setupEverything !== 'function') throw new Error('setupEverything() not found: is the finance bot file in this project?');
    var t = setupEverything();
    var bad = String(t || '').split('\n').filter(function (l) { return l.indexOf('❌') === 0; });
    return bad.length ? 'FINISHED WITH PROBLEMS: ' + bad.join(' | ') : 'done';
  });

  step('Funds NAV refresh: refreshNavs at ' + MASTER_NAV_HOURS_.map(function (h) { return masterPad2_(h) + ':00'; }).join(', ') + ' IST', function () {
    removeTriggers_();
    MASTER_NAV_HOURS_.forEach(function (h) {
      ScriptApp.newTrigger('refreshNavs').timeBased().everyDays(1).atHour(h).inTimezone(MASTER_TZ_).create();
    });
    return 'installed';
  });

  step('AMFI cache refresh: scheduledNavRefresh ' + MASTER_AMFI_CACHE_TIMES_.map(function (x) { return masterPad2_(x.h) + ':' + masterPad2_(x.m); }).join(' and ') + ' IST', function () {
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'scheduledNavRefresh') ScriptApp.deleteTrigger(t); });
    MASTER_AMFI_CACHE_TIMES_.forEach(function (x) {
      ScriptApp.newTrigger('scheduledNavRefresh').timeBased().everyDays(1).atHour(x.h).nearMinute(x.m).inTimezone(MASTER_TZ_).create();
    });
    return 'installed';
  });

  step('AMFI cache refreshed right now', function () {
    var before = cacheStamp_();
    scheduledNavRefresh();
    var after = cacheStamp_();
    if (!after) throw new Error('cache sheet has no timestamp (F1). The download may have failed, see Executions.');
    if (before && after.getTime() === before.getTime()) throw new Error('download failed, old data kept (last good refresh ' + fmtIst_(after) + '). See Executions.');
    return 'cache now dated ' + fmtIst_(after);
  });

  if (MASTER_WEEKLY_REVIEW_) {
    step('Weekly money review: Mondays 20:00 IST', function () {
      if (typeof installWeeklyMoneyReviewTrigger !== 'function') throw new Error('installWeeklyMoneyReviewTrigger() not found (bot older than v19.41)');
      return installWeeklyMoneyReviewTrigger();
    });
  }

  var out = ['SETUP ' + fmtIst_(new Date()) + ' IST', ''].concat(steps, ['', 'CHECK']);

  // Check: expected vs installed
  var exp = masterExpectedTriggers_(), got = {};
  ScriptApp.getProjectTriggers().forEach(function (t) { var h = t.getHandlerFunction(); got[h] = (got[h] || 0) + 1; });
  var problems = 0;
  Object.keys(exp).forEach(function (h) {
    if (!got[h]) { out.push('❌ missing trigger: ' + h); problems++; }
    else if (got[h] !== exp[h]) { out.push('⚠️ ' + h + ': ' + got[h] + ' installed, expected ' + exp[h]); problems++; }
  });
  var extra = Object.keys(got).filter(function (h) { return !(h in exp); });
  if (extra.length) out.push('ℹ️ other triggers left alone: ' + extra.join(', ') + (exp.deadmanDailyCheck ? '' : ' (deadmanDailyCheck is only installed when DEADMAN_ENABLED=1)'));
  if (!problems) out.push('✅ all ' + Object.keys(exp).reduce(function (n, h) { return n + exp[h]; }, 0) + ' expected triggers present, no duplicates');

  // Check: formulas that will not recalculate
  try {
    var f = navFormulaProblems_();
    out.push(f.bad.length
      ? '⚠️ ' + f.bad.length + ' of ' + f.total + ' GET_NAVAMFI formula(s) lack AMFI_NAV_Cache!$F$1 as 3rd argument, so they keep old values: ' + f.bad.slice(0, 30).join(', ') + (f.bad.length > 30 ? ' …' : '')
      : '✅ GET_NAVAMFI formulas: ' + f.total + ' found, all pass the cache stamp');
  } catch (e) { out.push('ℹ️ formula check skipped: ' + String(e && e.message || e).slice(0, 100)); }

  out.push('', 'Always manual: deploy a NEW VERSION of the web app after pasting bot code; Meta template names in Script Properties; PIN.');
  var text = out.join('\n');
  notify_(text);
  return text;
}

function showAllTriggers() {
  var rows = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction() + ' (' + t.getEventType() + ')'; }).sort();
  notify_('Triggers (' + rows.length + '):\n' + rows.join('\n'));
}

function masterPad2_(n) { return (n < 10 ? '0' : '') + n; }
function fmtIst_(d) { return Utilities.formatDate(d, MASTER_TZ_, 'dd-MMM-yyyy HH:mm'); }

function cacheStamp_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(AMFI_CACHE_SHEET_);
  if (!sh) return null;
  var v = sh.getRange('F1').getValue();
  return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()) ? v : null;
}

/** Read-only: GET_NAVAMFI cells without a 3rd argument that mentions F1 (they would not recalculate after a refresh). */
function navFormulaProblems_() {
  var bad = [], total = 0;
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(function (sh) {
    if (sh.getName() === AMFI_CACHE_SHEET_) return;
    var lr = sh.getLastRow(), lc = sh.getLastColumn();
    if (lr < 1 || lc < 1) return;
    var f = sh.getRange(1, 1, lr, lc).getFormulas();
    for (var r = 0; r < f.length; r++) {
      for (var c = 0; c < f[r].length; c++) {
        var s = f[r][c];
        if (!s || !/GET_NAVAMFI\s*\(/i.test(s)) continue;
        var re = /GET_NAVAMFI\s*\(/ig, m, flagged = false;
        while ((m = re.exec(s))) {
          total++;
          var args = splitArgs_(s, re.lastIndex);
          if (args.length < 3 || !/\bF\$?1\b/i.test(args[2])) flagged = true;
        }
        if (flagged) bad.push(sh.getName() + '!' + sh.getRange(r + 1, c + 1).getA1Notation());
      }
    }
  });
  return {total: total, bad: bad};
}

/** Top-level arguments of a function call; s[start] is the first character after "(". */
function splitArgs_(s, start) {
  var args = [], depth = 1, cur = '', q = false;
  for (var i = start; i < s.length; i++) {
    var ch = s.charAt(i);
    if (q) { cur += ch; if (ch === '"') q = false; continue; }
    if (ch === '"') { q = true; cur += ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')') { depth--; if (depth === 0) { args.push(cur); return args; } }
    if (ch === ',' && depth === 1) { args.push(cur); cur = ''; continue; }
    cur += ch;
  }
  args.push(cur);
  return args;
}