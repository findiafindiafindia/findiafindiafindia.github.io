/**
 * NavRefresh.gs
 * Fills the "Latest NAV" and "NAV 12m ago" columns on the Funds sheet of the MF Tracker,
 * using the AMFI scheme code in column B.
 *   - LATEST NAV   : AMFI's official file (one download for all funds), with mfapi.in as fallback.
 *   - OPENING NAV  : mfapi.in history (AMFI's daily file has no history).
 *
 * Endpoint used: https://api.mfapi.in/mf/{schemeCode}
 * Response: { meta: {...}, data: [ { date: "dd-mm-yyyy", nav: "123.4567" }, ... ], status: "SUCCESS" }
 *
 * CHANGES IN THIS VERSION (function names and parameters of the public entry points are unchanged):
 *  1. TIME ZONES. Dates are now handled as calendar days in the SPREADSHEET's time zone, not the
 *     script's. Before, a NAV dated 09-Nov was written as midnight India time, which a spreadsheet set to
 *     a US time zone shows as 08-Nov 10:30 (one day early). Now cells show the exact NAV date.
 *  2. VALUATION DATE. "Latest NAV" is the latest NAV on or before the workbook's ValDate (Settings!B3).
 *     With ValDate = TODAY() nothing changes; a past snapshot date now gets that day's NAV.
 *  3. New column "Feed scheme name" so you can confirm each code maps to the right fund, plan
 *     (Direct / Regular) and option (Growth / IDCW).
 *  4. The opening-date window start and staleness age use the same calendar-day logic.
 *  5. LATEST NAV now comes from AMFI (NAVAll.txt) when the valuation date is today or later. If AMFI cannot be
 *     downloaded, a scheme is missing from it, or mfapi has a newer date, the newer / available value is used and the
 *     status column says which source was used. For a past ValDate, mfapi history is used (AMFI has only today's NAV).
 *
 */

var NAV_CONFIG = {
  FUNDS_SHEET: 'Funds',
  HEADER_ROW: 4,                 // header row on the Funds sheet
  FIRST_ROW: 5,                  // first fund row
  LAST_ROW: 64,                  // last fund slot
  // Header texts (must match the Funds sheet)
  H_FUND: 'Fund Name',
  H_CODE: 'Scheme Code',
  H_LATEST: 'Latest NAV (your feed)',
  H_OPENING: 'NAV 12m ago (your feed)',
  // Columns this script adds on the right if they do not exist yet
  H_LATEST_DATE: 'Latest NAV date',
  H_OPENING_DATE: 'Opening NAV date used',
  H_STATUS: 'NAV fetch status',
  H_SCHEME: 'Feed scheme name',
  API_BASE: 'https://api.mfapi.in/mf/',
  AMFI_URL: 'https://portal.amfiindia.com/spages/NAVAll.txt',   // all schemes; columns found from the header line
  LATEST_FROM_SHEET_FORMULAS: false, // true = Funds!G (latest NAV) and U (its date) hold =GET_NAVAMFI(...) formulas; this script then fills ONLY the opening NAV columns
  USE_AMFI_LATEST: true,         // false = take latest NAV from mfapi as before
  AMFI_MIN_SCHEMES: 1000,        // refuse an AMFI download with fewer schemes than this (guards against a bad file)
  STALE_DAYS: 7,                 // flag if the latest NAV is older than this many days
  OPENING_MAX_GAP_DAYS: 10,      // flag if the opening NAV found is this many days before the target date
  RETRIES: 3,
  STAMP_SHEET: 'App',            // where the NAV-refresh time is written (separate from the device-poll stamp in App!A35)
  STAMP_CELL: 'A36',             // real date-time of the last NAV refresh in which at least one fund updated
  TRIGGER_HOUR: 7                // daily auto-refresh hour (script time zone, 24h). 7 = about 7 am IST
};

/** Main entry point: refresh every fund row. Safe to run manually or from a trigger. */
function refreshNavs() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(NAV_CONFIG.FUNDS_SHEET);
  if (!sh) { notify_('Sheet "' + NAV_CONFIG.FUNDS_SHEET + '" not found.'); return; }

  // Formula mode: refresh the AMFI cache first (same run, guaranteed order), so ONE daily trigger does everything.
  if (NAV_CONFIG.LATEST_FROM_SHEET_FORMULAS === true && typeof refreshAmfiNav === 'function') {
    try { refreshAmfiNav(); } catch (eAm) { Logger.log('AMFI cache refresh failed: ' + eAm); }
  }

  var tz = ss.getSpreadsheetTimeZone();
  var cols = locateColumns_(sh);
  var n = NAV_CONFIG.LAST_ROW - NAV_CONFIG.FIRST_ROW + 1;
  var first = NAV_CONFIG.FIRST_ROW;

  var names = sh.getRange(first, cols.fund, n, 1).getValues();
  var codes = sh.getRange(first, cols.code, n, 1).getValues();
  var latest = sh.getRange(first, cols.latest, n, 1).getValues();
  var opening = sh.getRange(first, cols.opening, n, 1).getValues();
  var latestDate = sh.getRange(first, cols.latestDate, n, 1).getValues();
  var openingDate = sh.getRange(first, cols.openingDate, n, 1).getValues();
  var status = sh.getRange(first, cols.status, n, 1).getValues();
  var scheme = sh.getRange(first, cols.scheme, n, 1).getValues();

  var today = dayOf_(new Date(), tz);
  var valDay = valuationDay_(ss, tz, today);
  var asOf = valDay.getTime() < today.getTime() ? valDay : today;   // no NAV exists after today
  var target = windowStart_(ss, tz, valDay);
  var ok = 0, failed = [];

  // One AMFI download serves every fund (only meaningful when valuing as of today).
  var amfi = null, amfiNote = '';
  var formulaMode = NAV_CONFIG.LATEST_FROM_SHEET_FORMULAS === true;
  if (!formulaMode && NAV_CONFIG.USE_AMFI_LATEST && valDay.getTime() >= today.getTime()) {
    try { amfi = fetchAmfi_(); } catch (ea) { amfiNote = 'AMFI unavailable (' + ea.message + ')'; }
  }

  for (var i = 0; i < n; i++) {
    var name = String(names[i][0] || '').trim();
    var code = String(codes[i][0] || '').trim();
    if (!name) { continue; }
    if (!code) { status[i][0] = 'No scheme code'; failed.push(name + ' (no scheme code)'); continue; }
    try {
      var picked = { latest: null, open: null }, mfName = '', mfErr = '';
      try {
        var json = fetchScheme_(code);
        picked = pickNavs_(json.data, target, asOf);
        mfName = (json.meta && json.meta.scheme_name) ? String(json.meta.scheme_name) : '';
      } catch (em) { mfErr = em.message; }

      if (formulaMode && mfErr) { throw new Error(mfErr); }
      var notes = [];
      if (!formulaMode) {
      var a = amfi ? amfi[code] : null;
      if (a && a.day.getTime() > asOf.getTime()) { a = null; }          // AMFI row dated after the valuation day
      var best = null, source = '';
      if (a && (!picked.latest || a.day.getTime() >= picked.latest.date.getTime())) {
        best = { date: a.day, nav: a.nav }; source = 'AMFI';
      } else if (picked.latest) {
        best = picked.latest; source = 'mfapi';
      }
      if (!best) { throw new Error(mfErr ? mfErr + (amfi ? '; not in AMFI file' : '; ' + (amfiNote || 'AMFI not used')) : 'No valid NAV on or before ' + fmtDay_(asOf)); }

      latest[i][0] = best.nav;
      latestDate[i][0] = toCellDate_(best.date, tz);
      scheme[i][0] = (amfi && amfi[code]) ? amfi[code].name : mfName;
      if (source === 'mfapi' && amfi) { notes.push('latest from mfapi (scheme not in AMFI file)'); }
      if (source === 'mfapi' && !amfi && amfiNote) { notes.push('latest from mfapi; ' + amfiNote); }
      var ageDays = Math.round((asOf - best.date) / 86400000);
      if (ageDays > NAV_CONFIG.STALE_DAYS) { notes.push('STALE: latest NAV is ' + ageDays + ' days old'); }
      }

      if (picked.open) {
        opening[i][0] = picked.open.nav;
        openingDate[i][0] = toCellDate_(picked.open.date, tz);
        var gap = Math.round((target - picked.open.date) / 86400000);
        if (gap > NAV_CONFIG.OPENING_MAX_GAP_DAYS) { notes.push('Opening NAV is ' + gap + ' days before target'); }
      } else if (mfErr) {
        notes.push('Opening NAV not refreshed (mfapi: ' + mfErr + '); old value kept');
      } else {
        opening[i][0] = '';
        openingDate[i][0] = '';
        notes.push('Fund has no NAV on/before ' + fmtDay_(target) + ' (younger than window); opening NAV left blank');
      }
      status[i][0] = (notes.length ? notes.join('; ') : 'OK (' + (formulaMode ? 'opening NAV only; latest NAV from your formulas' : source) + ')') + ' | ' + fmt_(new Date());
      ok++;
    } catch (e) {
      status[i][0] = 'ERROR: ' + e.message + ' | ' + fmt_(new Date());
      failed.push(name + ' (' + e.message + ')');
      // existing NAV values are left untouched on failure
    }
    Utilities.sleep(200);   // be polite to the free API
  }

  if (!formulaMode) { sh.getRange(first, cols.latest, n, 1).setValues(latest).setNumberFormat('0.0000'); }
  sh.getRange(first, cols.opening, n, 1).setValues(opening).setNumberFormat('0.0000');
  if (!formulaMode) { sh.getRange(first, cols.latestDate, n, 1).setValues(latestDate).setNumberFormat('dd-mmm-yyyy'); }
  sh.getRange(first, cols.openingDate, n, 1).setValues(openingDate).setNumberFormat('dd-mmm-yyyy');
  sh.getRange(first, cols.status, n, 1).setValues(status);
  if (!formulaMode) { sh.getRange(first, cols.scheme, n, 1).setValues(scheme); }
  if (!formulaMode) { sh.getRange(2, cols.latestDate).setValue('Last refresh: ' + fmt_(new Date())); }
  SpreadsheetApp.flush();
  if (ok > 0) { stampNavRefresh_(); }

  var msg = 'NAV refresh done: ' + ok + ' updated, ' + failed.length + ' failed.' +
            (failed.length ? '\n\nFailed:\n- ' + failed.join('\n- ') : '');
  notify_(msg);
}

/* ---------- helpers (pure functions are testable outside Apps Script) ---------- */

/** Fetch one scheme with retries and backoff. Returns the parsed JSON or throws. */
function fetchScheme_(code) {
  var url = NAV_CONFIG.API_BASE + encodeURIComponent(code);
  var lastErr = 'Unknown error';
  for (var attempt = 0; attempt < NAV_CONFIG.RETRIES; attempt++) {
    try {
      var resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
      var status = resp.getResponseCode();
      if (status === 200) {
        var json = JSON.parse(resp.getContentText());
        if (json && json.data && json.data.length) { return json; }
        lastErr = 'Empty data for scheme ' + code;
        break;                                   // no point retrying an empty/invalid scheme
      }
      lastErr = 'HTTP ' + status;
      if (status === 404) { break; }
    } catch (e) {
      lastErr = String(e.message || e);
    }
    Utilities.sleep(1000 * Math.pow(2, attempt));
  }
  throw new Error(lastErr);
}

/** Download AMFI's all-scheme NAV file once. Returns { schemeCode: {nav, day, name} } or throws. */
function fetchAmfi_() {
  var lastErr = 'Unknown error';
  for (var attempt = 0; attempt < NAV_CONFIG.RETRIES; attempt++) {
    try {
      var resp = UrlFetchApp.fetch(NAV_CONFIG.AMFI_URL, { muteHttpExceptions: true, followRedirects: true });
      if (resp.getResponseCode() === 200) {
        var map = parseAmfi_(resp.getContentText());
        if (Object.keys(map).length >= NAV_CONFIG.AMFI_MIN_SCHEMES) { return map; }
        lastErr = 'file looked wrong (' + Object.keys(map).length + ' schemes parsed)';
      } else { lastErr = 'HTTP ' + resp.getResponseCode(); }
    } catch (e) { lastErr = String(e.message || e); }
    Utilities.sleep(1000 * Math.pow(2, attempt));
  }
  throw new Error(lastErr);
}

/**
 * Parse the AMFI text. Layout (semicolon separated):
 *   Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date
 * Columns are located from the header line, so the older layout without Plan/Option also works.
 * A row is used only when its code is all digits, its NAV is a positive number and its date is real.
 */
function parseAmfi_(text) {
  var lines = String(text).split(/\r?\n/);
  var ix = { name: 3, plan: -1, opt: -1, nav: -1, date: -1 };
  var out = {};
  for (var i = 0; i < lines.length; i++) {
    var f = lines[i].split(';');
    if (f.length < 5) { continue; }
    var c0 = f[0].trim();
    if (/^scheme code$/i.test(c0)) {
      var h = f.map(function (x) { return x.trim().toLowerCase(); });
      ix = { name: h.indexOf('scheme name'), plan: h.indexOf('plan'), opt: h.indexOf('option'),
             nav: h.indexOf('net asset value'), date: h.indexOf('date') };
      if (ix.name < 0) { ix.name = 3; }
      continue;
    }
    if (!/^\d+$/.test(c0)) { continue; }
    var navI = ix.nav >= 0 ? ix.nav : f.length - 2, dateI = ix.date >= 0 ? ix.date : f.length - 1;
    var nav = parseFloat(f[navI]);
    var day = parseAmfiDate_(f[dateI]);
    if (!isFinite(nav) || nav <= 0 || !day) { continue; }
    var name = String(f[ix.name] || '').trim();
    if (ix.plan >= 0 && f[ix.plan] && f[ix.plan].trim()) { name += ' - ' + f[ix.plan].trim(); }
    if (ix.opt >= 0 && f[ix.opt] && f[ix.opt].trim()) { name += ' - ' + f[ix.opt].trim(); }
    out[c0] = { nav: nav, day: day, name: name };
  }
  return out;
}

/** "11-Nov-2026" to a calendar day (UTC midnight Date), or null if malformed or not a real date. */
function parseAmfiDate_(s) {
  var p = String(s || '').trim().split('-');
  if (p.length !== 3) { return null; }
  var m = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(p[1].trim().toLowerCase().slice(0, 3));
  var y = Number(p[2]), dd = Number(p[0]);
  if (m < 0) { return null; }
  var d = new Date(Date.UTC(y, m, dd));
  if (isNaN(d.getTime()) || d.getUTCFullYear() !== y || d.getUTCMonth() !== m || d.getUTCDate() !== dd) { return null; }
  return d;
}

/**
 * From the mfapi data array pick:
 *  - latest: the most recent NAV on or before asOfDate (any date if asOfDate is omitted)
 *  - open:   the most recent NAV on or before targetDate (handles weekends and holidays)
 * All dates are calendar days (UTC midnight Date objects). Does not assume the array is sorted.
 */
function pickNavs_(data, targetDate, asOfDate) {
  var latest = null, open = null;
  var t = targetDate.getTime();
  var cut = asOfDate ? asOfDate.getTime() : Infinity;
  for (var i = 0; i < data.length; i++) {
    var d = parseDmy_(data[i].date);
    var nav = parseFloat(data[i].nav);
    if (!d || !isFinite(nav) || nav <= 0) { continue; }
    var dt = d.getTime();
    if (dt <= cut && (!latest || dt > latest.date.getTime())) { latest = { date: d, nav: nav }; }
    if (dt <= t && (!open || dt > open.date.getTime())) { open = { date: d, nav: nav }; }
  }
  return { latest: latest, open: open };
}

/** "dd-mm-yyyy" to a calendar day (UTC midnight Date), or null if malformed or not a real date. */
function parseDmy_(s) {
  var p = String(s || '').split('-');
  if (p.length !== 3) { return null; }
  var y = Number(p[2]), m = Number(p[1]), dd = Number(p[0]);
  var d = new Date(Date.UTC(y, m - 1, dd));
  if (isNaN(d.getTime()) || d.getUTCFullYear() !== y || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== dd) { return null; }
  return d;
}

/** The calendar day of an instant in the given time zone, as a UTC-midnight Date. */
function dayOf_(instant, tz) {
  var s = Utilities.formatDate(instant, tz, 'yyyy-MM-dd').split('-');
  return new Date(Date.UTC(Number(s[0]), Number(s[1]) - 1, Number(s[2])));
}

/** A calendar day as a Date that the spreadsheet shows as that day at 00:00 in its own time zone. */
function toCellDate_(day, tz) {
  return Utilities.parseDate(day.toISOString().slice(0, 10), tz, 'yyyy-MM-dd');
}

/** Same as Sheets EDATE(day, months), staying on a calendar day. */
function edate_(day, months) {
  var y = day.getUTCFullYear(), m = day.getUTCMonth() + months, d = day.getUTCDate();
  var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last)));
}

function readDayFromNamedOrCell_(ss, tz, rangeName, fallbackA1) {
  var v = null;
  try { var r = ss.getRangeByName(rangeName); if (r) { v = r.getValue(); } } catch (e) {}
  if (!isDate_(v) && fallbackA1) {
    try { var parts = fallbackA1.split('!'); v = ss.getSheetByName(parts[0]).getRange(parts[1]).getValue(); } catch (e2) {}
  }
  return isDate_(v) ? dayOf_(v, tz) : null;
}

function isDate_(v) {
  return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime());
}

/** Valuation date used by the workbook (named range ValDate, else Settings!B3, else today). */
function valuationDay_(ss, tz, today) {
  return readDayFromNamedOrCell_(ss, tz, 'ValDate', 'Settings!B3') || today;
}

/** Window start used by the workbook (named range WindowStart, else Settings!B4, else valuation date minus 12 months). */
function windowStart_(ss, tz, valDay) {
  return readDayFromNamedOrCell_(ss, tz, 'WindowStart', 'Settings!B4') || edate_(valDay, -12);
}

/** Find the columns by header text; create the output columns on the right if missing. */
function locateColumns_(sh) {
  var hr = NAV_CONFIG.HEADER_ROW;
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var headers = sh.getRange(hr, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  function need(title) {
    var idx = headers.indexOf(title);
    if (idx < 0) { throw new Error('Header "' + title + '" not found in row ' + hr + ' of the Funds sheet.'); }
    return idx + 1;
  }
  function ensure(title) {
    var idx = headers.indexOf(title);
    if (idx >= 0) { return idx + 1; }
    headers.push(title);
    var col = headers.length;
    var c = sh.getRange(hr, col);
    c.setValue(title).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#1F3864')
      .setHorizontalAlignment('center').setWrap(true);
    sh.setColumnWidth(col, (title === NAV_CONFIG.H_STATUS || title === NAV_CONFIG.H_SCHEME) ? 320 : 120);
    return col;
  }
  return {
    fund: need(NAV_CONFIG.H_FUND),
    code: need(NAV_CONFIG.H_CODE),
    latest: need(NAV_CONFIG.H_LATEST),
    opening: need(NAV_CONFIG.H_OPENING),
    latestDate: ensure(NAV_CONFIG.H_LATEST_DATE),
    openingDate: ensure(NAV_CONFIG.H_OPENING_DATE),
    status: ensure(NAV_CONFIG.H_STATUS),
    scheme: ensure(NAV_CONFIG.H_SCHEME)
  };
}

/** Timestamps shown to you (status column, last refresh) use the script time zone (Asia/Kolkata). */
function fmt_(d) {
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'dd-MMM-yyyy HH:mm');
}

function fmtDay_(day) {
  return Utilities.formatDate(day, 'UTC', 'dd-MMM-yyyy');
}

/**
 * Writes the time of the last successful NAV refresh to App!A36 (a real date-time, no time-zone ambiguity).
 * App!A35 is NOT touched: it belongs to the device poll (doGet) and means "hours since the device last polled".
 *   NAV data age in hours:      =ROUND((NOW()-App!A36)*24,1)
 *   Device last-seen in hours:  =ROUND((NOW()-App!A35)*24,1)
 */
function stampNavRefresh_() {
  try {
    var sh = SpreadsheetApp.getActive().getSheetByName(NAV_CONFIG.STAMP_SHEET);
    if (sh) { sh.getRange(NAV_CONFIG.STAMP_CELL).setValue(new Date()).setNumberFormat('dd-mmm-yyyy HH:mm'); }
  } catch (e) { Logger.log('NAV stamp failed: ' + e); }
}

/** Show a dialog when run from the menu; just log when run from a time trigger. */
function notify_(msg) {
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert('NAV Tools', msg, SpreadsheetApp.getUi().ButtonSet.OK); }
  catch (e) { /* no UI available in trigger context */ }
}