// AMFI NAV refresh for the sheet (container-bound script).
// Keep this separate from the WhatsApp finance bot file.
//
// Same functions, names and parameters as before: runRefresh, updateTimestamp, refreshAmfiNav,
// scheduledNavRefresh, installDailyNavRefresh, GET_NAVAMFI(schemeCode, returnDate, refreshTrigger).
//
// FIXES IN THIS VERSION
//  1. onOpen() REMOVED. Two onOpen() functions in one project clash (only one runs, so one menu silently
//     disappears). The menu items now come from addAmfiMenuItems_(menu), which Triggers.gs calls.
//     If this file is used in a project WITHOUT Triggers.gs, uncomment the small onOpen at the bottom.
//  2. A NAV of "N.A." or blank was stored as 0, so a fund could be valued at zero. Such rows are now skipped.
//  3. The date was stored as text ("11-Nov-2026"). It is now a real date (shown dd-mmm-yyyy), so date maths
//     such as ValDate - date works. Written in the spreadsheet's own time zone to avoid the one-day-early shift.
//  4. Columns are found from the file's header line (NAV and Date), so the layout can change without breaking it;
//     the scheme name now includes Plan and Option (Direct/Regular, Growth/IDCW).
//  5. Download is retried; the cache is overwritten only after a good parse (as before) and leftover old rows are
//     cleared if the new file is shorter.
//  6. GET_NAVAMFI reads only the code column to find the row (faster with ~14,000 rows) and accepts a code
//     that arrives as a number, text or a one-cell range.
//  7. ONE daily trigger is enough: NavRefresh.gs refreshAmfiNav() runs first inside refreshNavs() when
//     LATEST_FROM_SHEET_FORMULAS is true, so use NAV Tools > Turn on daily auto-refresh and do NOT also install
//     the AMFI trigger (installDailyNavRefresh / scheduledNavRefresh are kept only for backward compatibility).
//  8. App!A35 is now written ONLY by updateTimestamp() (device polls). NAV refreshes write App!A36 via stampNavRefresh_()
//     (NavRefresh.gs), so "hours since A35" keeps meaning "hours since the device last polled".
//  9. Default URL is NAVAll.txt (all schemes) so nothing is missing. Set it back to NavOpen.txt if you prefer.
//
// HOW GET_NAVAMFI RECALCULATES: Sheets re-runs a custom function only when one of its arguments changes. The refresh
// writes a new timestamp to AMFI_NAV_Cache!F1; pass that cell as the 3rd argument so every formula updates:
//   =GET_NAVAMFI($B5, FALSE, AMFI_NAV_Cache!$F$1)    latest NAV
//   =GET_NAVAMFI($B5, TRUE,  AMFI_NAV_Cache!$F$1)    its date

var AMFI_URL_ = 'https://portal.amfiindia.com/spages/NAVAll.txt';
// Open-ended schemes only (smaller file): 'https://portal.amfiindia.com/spages/NavOpen.txt'
var AMFI_CACHE_SHEET_ = 'AMFI_NAV_Cache';
var AMFI_STAMP_SHEET_ = 'App';
var AMFI_STAMP_CELL_ = 'A35';
var AMFI_MIN_SCHEMES_ = 1000;   // refuse a download with fewer schemes than this
// v20.15: cache ONLY the funds you hold (scheme codes found in Funds and Transactions) instead of all ~14,000 schemes.
// Far less work per run (the full file exceeded Apps Script's 6-minute limit). Set to false to cache every scheme again.
// A fund added later shows "Not found" until the next refresh (menu: NAV Tools > Refresh AMFI NAV cache, or the daily trigger).
var AMFI_ONLY_HELD_ = true;

/** Called from onOpen() in Triggers.gs: adds the AMFI items to the given menu. */
function addAmfiMenuItems_(menu) {
  return menu
    .addSeparator()
    .addItem('Refresh AMFI NAV cache only', 'runRefresh');
}

function runRefresh() {
  var n = refreshAmfiNav();
  if (n) {
    if (typeof stampNavRefresh_ === 'function') { stampNavRefresh_(); }   // App!A36; A35 stays the device-poll stamp
    SpreadsheetApp.getActiveSpreadsheet().toast('AMFI NAV cache refreshed: ' + n + ' schemes.', 'AMFI NAV', 5);
  } else {
    SpreadsheetApp.getActiveSpreadsheet().toast('NAV refresh failed - old data kept. See View > Executions for details.', 'AMFI NAV', 8);
  }
}

/** Device-poll stamp (App!A35). Called by doGet in the bot file on every authenticated ESP32 poll - NOT by NAV refreshes. */
function updateTimestamp() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(AMFI_STAMP_SHEET_);
  if (!sh) return;

  // Format the current date into IST and set it as a string
  var istTime = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss");
  sh.getRange(AMFI_STAMP_CELL_).setValue(istTime);
}

/**
 * Downloads the AMFI file and replaces the cache only when the download is good.
 * Returns the number of schemes cached (truthy) on success, or 0 on failure.
 */
function refreshAmfiNav() {
  var wanted = AMFI_ONLY_HELD_ ? heldSchemeCodes_(SpreadsheetApp.getActiveSpreadsheet()) : null;
  var text = null;
  for (var attempt = 0; attempt < 3 && text === null; attempt++) {
    try {
      var res = UrlFetchApp.fetch(AMFI_URL_, {muteHttpExceptions: true});
      if (res.getResponseCode() === 200) { text = res.getContentText(); }
      else { console.error('AMFI fetch HTTP ' + res.getResponseCode()); }
    } catch (err) {
      console.error('AMFI fetch failed: ' + err);
    }
    if (text === null && attempt < 2) { Utilities.sleep(1000 * Math.pow(2, attempt)); }
  }
  if (text === null) return 0;

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tz = ss.getSpreadsheetTimeZone();
  var rows = parseAmfiRows_(text, tz, wanted);

  // Safety: never wipe the cache with an empty or suspiciously small download.
  // With a held-funds filter the file is judged by how many schemes it CONTAINED (rows.total), not by how many you hold.
  if ((rows.total || rows.length) < AMFI_MIN_SCHEMES_ || rows.length === 0) {
    console.error('AMFI file looked wrong: ' + (rows.total || rows.length) + ' schemes in file, ' + rows.length + ' kept. Cache left unchanged.');
    return 0;
  }

  var sheet = ss.getSheetByName(AMFI_CACHE_SHEET_) || ss.insertSheet(AMFI_CACHE_SHEET_);
  var oldLast = sheet.getLastRow();
  sheet.getRange(1, 1, 1, 4).setValues([['Code', 'Scheme Name', 'NAV', 'Date']]);
  sheet.getRange(2, 1, rows.length, 4).setValues(rows);
  sheet.getRange(2, 1, rows.length, 1).setNumberFormat('@');          // keep codes as text
  sheet.getRange(2, 3, rows.length, 1).setNumberFormat('0.0000');
  sheet.getRange(2, 4, rows.length, 1).setNumberFormat('dd-mmm-yyyy');
  if (oldLast > rows.length + 1) {                                    // drop leftover rows of a longer old file
    sheet.getRange(rows.length + 2, 1, oldLast - rows.length - 1, 4).clearContent();
  }

  // Timestamp cell - pass this as the 3rd argument of GET_NAVAMFI so formulas recalculate
  sheet.getRange('F1').setValue(new Date());
  return rows.length;
}

/**
 * Pure parser (testable). Returns [[code, name, nav, dateAsCellDate], ...].
 * Layout: Scheme Code;ISIN;ISIN;Scheme Name;[Plan;Option;]Net Asset Value;Date  (columns located from the header).
 */
function parseAmfiRows_(text, tz, wanted) {   // wanted = optional {code:true}; only those codes are kept (rows.total = all codes seen)
  var lines = String(text).split(/\r?\n/);
  var ix = { name: 3, plan: -1, opt: -1, nav: -1, date: -1 };
  var rows = [];
  var total = 0;
  var dayCache = {};   // v20.15: Utilities.parseDate is slow (~14,000 calls exceeded the 6-minute limit); a file has only a few distinct dates
  for (var i = 0; i < lines.length; i++) {
    var f = lines[i].split(';');
    if (f.length < 5) continue;
    var c0 = f[0].trim();
    if (/^scheme code$/i.test(c0)) {
      var h = f.map(function (x) { return x.trim().toLowerCase(); });
      ix = { name: h.indexOf('scheme name'), plan: h.indexOf('plan'), opt: h.indexOf('option'),
             nav: h.indexOf('net asset value'), date: h.indexOf('date') };
      if (ix.name < 0) ix.name = 3;
      continue;
    }
    if (!/^\d+$/.test(c0)) continue;
    total++;
    if (wanted && !wanted[c0]) continue;                              // not a fund you hold: skip before any other work
    var navI = ix.nav >= 0 ? ix.nav : f.length - 2;
    var dateI = ix.date >= 0 ? ix.date : f.length - 1;
    var nav = parseFloat(f[navI]);
    var day = parseAmfiDay_(f[dateI]);
    if (!isFinite(nav) || nav <= 0 || !day) continue;                 // skip N.A. / blank / bad rows
    var name = String(f[ix.name] || '').trim();
    if (ix.plan >= 0 && f[ix.plan] && f[ix.plan].trim()) name += ' - ' + f[ix.plan].trim();
    if (ix.opt >= 0 && f[ix.opt] && f[ix.opt].trim()) name += ' - ' + f[ix.opt].trim();
    if (!dayCache[day]) dayCache[day] = Utilities.parseDate(day, tz, 'yyyy-MM-dd');
    rows.push([c0, name, nav, dayCache[day]]);
  }
  rows.total = total;
  return rows;
}

/**
 * Scheme codes you hold: every code in the Funds sheet ("Scheme Code" column) plus the Transactions sheet, so a fund that
 * only appears in an old transaction is still cached. Returns {code:true}, or null (= cache everything) if none found.
 */
function heldSchemeCodes_(ss) {
  var out = {}, n = 0;
  [['Funds', 'Scheme Code'], ['Transactions', 'Scheme Code']].forEach(function (pair) {
    try {
      var sh = ss.getSheetByName(pair[0]);
      if (!sh || sh.getLastRow() < 2) return;
      var lastCol = Math.max(sh.getLastColumn(), 1);
      var maxHdr = Math.min(sh.getLastRow(), 6);                        // header row is near the top (Funds: row 4; Transactions: row 1)
      var hdr = sh.getRange(1, 1, maxHdr, lastCol).getValues();
      for (var r = 0; r < hdr.length; r++) {
        var c = hdr[r].map(function (h) { return String(h).trim(); }).indexOf(pair[1]);
        if (c < 0) continue;
        var vals = sh.getRange(r + 2, c + 1, Math.max(sh.getLastRow() - r - 1, 1), 1).getValues();
        vals.forEach(function (v) {
          var code = String(v[0] === null || v[0] === undefined ? '' : v[0]).trim();
          if (code.slice(-2) === '.0') code = code.slice(0, -2);
          if (/^\d+$/.test(code) && !out[code]) { out[code] = true; n++; }
        });
        break;
      }
    } catch (e) { console.error('heldSchemeCodes_ ' + pair[0] + ': ' + e); }
  });
  return n ? out : null;
}

/** "11-Nov-2026" to "2026-11-11", or null if it is not a real date. */
function parseAmfiDay_(s) {
  var p = String(s || '').trim().split('-');
  if (p.length !== 3) return null;
  var m = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(p[1].trim().toLowerCase().slice(0, 3));
  var y = Number(p[2]), d = Number(p[0]);
  if (m < 0) return null;
  var t = new Date(Date.UTC(y, m, d));
  if (isNaN(t.getTime()) || t.getUTCFullYear() !== y || t.getUTCMonth() !== m || t.getUTCDate() !== d) return null;
  return y + '-' + (m < 9 ? '0' : '') + (m + 1) + '-' + (d < 10 ? '0' : '') + d;
}

/** Trigger target: refresh without the menu, and stamp the App sheet. */
function scheduledNavRefresh() {
  if (refreshAmfiNav() && typeof stampNavRefresh_ === 'function') { stampNavRefresh_(); }
}

/** Run once (or from the menu) to refresh every morning. Replaces any older copy of the trigger. */
function installDailyNavRefresh() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'scheduledNavRefresh') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('scheduledNavRefresh').timeBased().everyDays(1).atHour(7).create();
  SpreadsheetApp.getActiveSpreadsheet().toast('Daily NAV refresh set for about 7 AM.', 'AMFI NAV', 5);
}

/**
 * Latest NAV (or its date when returnDate is TRUE) for an AMFI scheme code, read from the cache sheet.
 * refreshTrigger is unused by the code; pass AMFI_NAV_Cache!$F$1 so the formula recalculates after each refresh.
 * Returns text ("Not found" / "Refreshing...") when no number is available, so ISNUMBER() on the result is a safe test.
 */
function GET_NAVAMFI(schemeCode, returnDate, refreshTrigger) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(AMFI_CACHE_SHEET_);
  if (!sheet || sheet.getLastRow() < 2) {
    return 'Refreshing... use menu: NAV Tools > Refresh AMFI NAV cache';
  }
  if (Array.isArray(schemeCode)) { schemeCode = (schemeCode[0] || [])[0]; }
  var code = String(schemeCode === undefined || schemeCode === null ? '' : schemeCode).trim();
  if (code.slice(-2) === '.0') { code = code.slice(0, -2); }         // a code that came through as 119533.0
  if (!code) { return 'Not found'; }

  var n = sheet.getLastRow() - 1;
  var codes = sheet.getRange(2, 1, n, 1).getValues();
  for (var i = 0; i < n; i++) {
    if (String(codes[i][0]).trim() === code) {
      var row = sheet.getRange(i + 2, 3, 1, 2).getValues()[0];      // NAV, Date
      return returnDate ? row[1] : row[0];
    }
  }
  return 'Not found';
}

/**
 * GET_NAV(amfiCode [, returnDate [, refreshTrigger]]): the latest NAV for ANY AMFI scheme code, held or not.
 *   =GET_NAV(119533)                          latest NAV (a number)
 *   =GET_NAV(119533, TRUE)                    the date of that NAV (a real date; format the cell as a date)
 *   =GET_NAV(119533, FALSE, AMFI_NAV_Cache!$F$1)   recalculates after every refresh, like GET_NAVAMFI
 * Order: (1) the AMFI_NAV_Cache sheet (fast, filled by the refresh, holds the funds you own); (2) if the code is not
 * there, the single-scheme mfapi.in endpoint (the same service NavRefresh.gs uses), remembered for 6 hours so the
 * sheet does not call it again on every recalculation. Returns text ("Not found" / "Unavailable") when no number is
 * available, so ISNUMBER() on the result is a safe test.
 */
function GET_NAV(schemeCode, returnDate, refreshTrigger) {
  if (Array.isArray(schemeCode)) { schemeCode = (schemeCode[0] || [])[0]; }
  var code = String(schemeCode === undefined || schemeCode === null ? '' : schemeCode).trim();
  if (code.slice(-2) === '.0') { code = code.slice(0, -2); }
  if (!/^\d+$/.test(code)) { return 'Not found'; }

  // 1. the cache sheet
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(AMFI_CACHE_SHEET_);
    if (sheet && sheet.getLastRow() >= 2) {
      var n = sheet.getLastRow() - 1;
      var codes = sheet.getRange(2, 1, n, 1).getValues();
      for (var i = 0; i < n; i++) {
        if (String(codes[i][0]).trim() === code) {
          var row = sheet.getRange(i + 2, 3, 1, 2).getValues()[0];      // NAV, Date
          if (typeof row[0] === 'number' && row[0] > 0) { return returnDate ? row[1] : row[0]; }
        }
      }
    }
  } catch (e) { console.error('GET_NAV cache read: ' + e); }

  // 2. one scheme from mfapi.in (remembered for 6 hours)
  var cache = null, key = 'GET_NAV_' + code;
  try { cache = CacheService.getScriptCache(); } catch (e) { cache = null; }
  var hit = null;
  try { hit = cache ? cache.get(key) : null; } catch (e) { hit = null; }
  var nav = null, day = null;
  if (hit) {
    try { var o = JSON.parse(hit); nav = o.nav; day = o.day; } catch (e) { nav = null; }
  }
  if (!(nav > 0)) {
    try {
      var res = UrlFetchApp.fetch('https://api.mfapi.in/mf/' + code + '/latest', {muteHttpExceptions: true});
      if (res.getResponseCode() === 404) { return 'Not found'; }
      if (res.getResponseCode() === 200) {
        var j = JSON.parse(res.getContentText());
        var d = j && j.data && j.data[0];
        var v = d ? parseFloat(d.nav) : NaN;
        var dayIso = d ? parseAmfiDay_(d.date) : null;                  // mfapi gives dd-mm-yyyy
        if (!dayIso && d && /^\d{1,2}-\d{1,2}-\d{4}$/.test(String(d.date))) {
          var q = String(d.date).split('-'); dayIso = q[2] + '-' + ('0' + q[1]).slice(-2) + '-' + ('0' + q[0]).slice(-2);
        }
        if (isFinite(v) && v > 0 && dayIso) {
          nav = v; day = dayIso;
          try { if (cache) cache.put(key, JSON.stringify({nav: nav, day: day}), 21600); } catch (e) {}
        }
      }
    } catch (e) { console.error('GET_NAV fetch ' + code + ': ' + e); }
  }
  if (!(nav > 0)) { return 'Unavailable'; }
  return returnDate ? Utilities.parseDate(day, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'yyyy-MM-dd') : nav;
}

// Only if this file is used in a project that does NOT have Triggers.gs:
// function onOpen() { addAmfiMenuItems_(SpreadsheetApp.getUi().createMenu('AMFI NAV')).addToUi(); }