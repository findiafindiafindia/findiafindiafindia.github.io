/* Statement import: reads the text of a Consolidated Account Statement (CAMS, KFintech, NSDL, CDSL) and turns it into
   holdings, transactions and an asset-class split. Pure functions, no page code, so it runs in Node for tests and in the browser.
   Written from the statement layouts, not copied from any library. casparser (MIT) was read afterwards as a cross-check of
   the layouts it handles. The approach differs on purpose: instead of trusting column positions, every numeric claim is
   reconciled (units x price = value, opening + movements = closing, ISIN check digit). A line that does not reconcile is
   kept and flagged for the person to look at, never silently dropped or guessed. */
(function (root) {
  'use strict';
  var CAS = {};
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  /* ---------- numbers, dates, ISIN ---------- */
  CAS.num = function (s) {
    if (s == null) return NaN;
    s = String(s).trim();
    var neg = /^\(.*\)$/.test(s) || /^-/.test(s);
    s = s.replace(/[()\s,₹]|INR|Rs\.?/gi, '').replace(/^-/, '');
    if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return NaN;
    var v = parseFloat(s);
    return neg ? -v : v;
  };
  var NUMTOK = /^\(?-?(?:\d[\d,]*(?:\.\d+)?|\.\d+)\)?$/;
  CAS.isNum = function (t) { return NUMTOK.test(t) && !isNaN(CAS.num(t)); };
  /* dd-MMM-yyyy, dd-mm-yyyy, dd/mm/yyyy -> 'yyyy-mm-dd' or null (checks the day exists) */
  CAS.date = function (s) {
    var m = /^(\d{1,2})[-\/ ]([A-Za-z]{3}|\d{1,2})[-\/ ](\d{4})$/.exec(String(s).trim());
    if (!m) return null;
    var d = +m[1], mo = isNaN(+m[2]) ? MONTHS[m[2].toLowerCase()] : +m[2], y = +m[3];
    if (!mo || mo < 1 || mo > 12 || d < 1 || y < 1990 || y > 2100) return null;
    var dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    if (d > dim) return null;
    return y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
  };
  CAS.isinOk = function (s) {
    if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(s)) return false;
    var digits = '', i, c;
    for (i = 0; i < 11; i++) { c = s.charCodeAt(i); digits += c >= 65 ? String(c - 55) : s[i]; }
    digits += s[11];
    var sum = 0, dbl = false;
    for (i = digits.length - 1; i >= 0; i--) { var n = +digits[i]; if (dbl) { n *= 2; if (n > 9) n -= 9; } sum += n; dbl = !dbl; }
    return sum % 10 === 0;
  };
  var DATE_TXT = '\\d{1,2}[-\\/ ](?:[A-Za-z]{3}|\\d{1,2})[-\\/ ]\\d{4}';
  var RE_DATE_START = new RegExp('^(' + DATE_TXT + ')\\b');
  var RE_ISIN_ANY = /\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b/g;
  function close(a, b, rel, abs) { return Math.abs(a - b) <= Math.max(abs, rel * Math.max(Math.abs(a), Math.abs(b))); }
  function r3(x) { return Math.round(x * 1000) / 1000; }
  function r2(x) { return Math.round(x * 100) / 100; }
  function clean(s) { return String(s).replace(/\s+/g, ' ').trim(); }

  /* ---------- text extraction helper (used by the page on pdf.js output) ----------
     items: [{s, x, y, w, h}] for one page. Groups into lines by y, orders by x, and puts a tab where a gap is wide. */
  CAS.linesFromItems = function (items) {
    var its = items.filter(function (i) { return i.s != null && String(i.s).trim() !== ''; }).map(function (i) { return { s: String(i.s), x: i.x, y: i.y, w: i.w || 0, h: i.h || 8 }; });
    its.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var rows = [], cur = null;
    its.forEach(function (it) {
      if (cur && Math.abs(it.y - cur.y) <= Math.max(2.2, it.h * 0.3)) { cur.items.push(it); }
      else { cur = { y: it.y, items: [it] }; rows.push(cur); }
    });
    return rows.map(function (r) {
      r.items.sort(function (a, b) { return a.x - b.x; });
      var out = '', prevEnd = null;
      r.items.forEach(function (it) {
        if (prevEnd != null) {
          var gap = it.x - prevEnd, h = it.h || 8;
          out += gap > h * 1.4 ? '\t\t' : (gap > h * 0.12 ? ' ' : '');
        }
        out += it.s; prevEnd = it.x + (it.w || it.s.length * (it.h || 8) * 0.5);
      });
      return out;
    });
  };

  /* ---------- classification ---------- */
  /* Classes: EQ equity, DEBT debt, LIQ liquid/overnight/money market, GOLD, HYB hybrid (split by eq fraction), ARB arbitrage, INTL overseas equity, OTH other (REIT, silver, unknown) */
  var CLS_LABEL = { EQ: 'Equity', DEBT: 'Debt', LIQ: 'Liquid', GOLD: 'Gold', HYB: 'Hybrid', ARB: 'Arbitrage', INTL: 'Overseas equity', OTH: 'Other' };
  CAS.CLASSES = CLS_LABEL;
  CAS.classifyScheme = function (category, name) {
    var c = String(category || '').toLowerCase().replace(/\s+/g, ' '), n = String(name || '').toLowerCase();
    function has(re) { return re.test(c); }
    function nm(re) { return re.test(n); }
    if (nm(/\bgold\b/) && (nm(/\betf\b|\bfof\b|fund of fund|savings/) || has(/gold/))) return { cls: 'GOLD', eq: 0, why: 'gold fund' };
    if (nm(/\bsilver\b/)) return { cls: 'OTH', eq: 0, why: 'silver fund' };
    if (has(/overnight|liquid|money market/) || (nm(/\bliquid\b|overnight|money market/) && !has(/equity/))) return { cls: 'LIQ', eq: 0, why: 'liquid or overnight fund' };
    if (has(/arbitrage/) || nm(/arbitrage/)) return { cls: 'ARB', eq: 0, why: 'arbitrage fund' };
    if (has(/conservative hybrid/)) return { cls: 'HYB', eq: 0.2, why: 'conservative hybrid' };
    if (has(/equity savings/)) return { cls: 'HYB', eq: 0.35, why: 'equity savings' };
    if (has(/aggressive hybrid|equity hybrid|hybrid.*equity oriented/)) return { cls: 'HYB', eq: 0.75, why: 'aggressive hybrid' };
    if (has(/dynamic asset allocation|balanced advantage/)) return { cls: 'HYB', eq: 0.5, why: 'balanced advantage' };
    if (has(/multi asset/) || nm(/multi.?asset/)) return { cls: 'HYB', eq: 0.5, why: 'multi asset' };
    if (has(/retirement|children/) || nm(/retirement|children|child/)) return { cls: 'HYB', eq: 0.5, why: 'solution oriented' };
    if (has(/hybrid/) || has(/balanced/)) return { cls: 'HYB', eq: 0.5, why: 'hybrid' };
    if (has(/debt|income|gilt|bond|duration|credit risk|floater|floating|banking and psu|corporate bond|dynamic term|medium term|short term|long term|ultra short|low duration/) && !has(/equity/)) return { cls: 'DEBT', eq: 0, why: 'debt fund' };
    var debtWord = /gilt|g-?sec|sdl|state development|bond|treasury|t-?bill|constant maturity|target maturity|maturity|\bdebt\b|income|duration|credit|liquid|overnight|short term|ultra short|money market|floating|floater|psu (?:bond|debt)|banking (?:and|&) psu|corporate/;
    var eqWord = /equity|nifty|sensex|midcap|smallcap|largecap|bse|momentum|quality|value|alpha|flexi|multicap|top \d+|\bcap\b/;
    if (has(/overseas|international|global/) || (nm(/nasdaq|s&p 500|us (?:equity|bluechip|specific)|global|international|overseas|world|emerging markets|china|hang seng|developed|europe|japan|taiwan|brazil|greater china/) && has(/fof|fund of fund|etf|index|other scheme|overseas/))) {
      if (nm(/debt|bond|treasury|income|t-?bill/) && !nm(/equity/)) return { cls: 'DEBT', eq: 0, why: 'overseas bond fund' };
      return { cls: 'INTL', eq: 1, why: 'overseas equity fund' };
    }
    if (has(/debt (?:etf|funds?)|debt oriented/) && !has(/equity/)) return { cls: 'DEBT', eq: 0, why: 'debt index fund or ETF' };
    if (has(/equity (?:etf|funds?)/) && !has(/debt/)) return { cls: 'EQ', eq: 1, why: 'equity index fund or ETF' };
    if (has(/index funds|etf|exchange traded|other scheme|fund of funds|fof|life cycle/)) {
      var ratio = /(\d{2})\s*:\s*(\d{2})/.exec(n);
      if (nm(debtWord) && nm(eqWord) && ratio && !/psu bank/.test(n)) { var e = +ratio[1] / (+ratio[1] + +ratio[2]); return { cls: 'HYB', eq: Math.round(e * 100) / 100, why: 'index fund mixing shares and bonds (' + ratio[1] + ':' + ratio[2] + ')' }; }
      if (has(/life cycle/)) return { cls: 'HYB', eq: 0.5, why: 'life cycle fund' };
      if (nm(debtWord) && !nm(/psu bank|bank\b.*etf/)) return { cls: 'DEBT', eq: 0, why: 'index fund, ETF or fund of funds that holds bonds (by name)' };
      return { cls: 'EQ', eq: 1, why: has(/fund of funds|fof/) ? 'fund of funds (assumed shares, check)' : 'index fund or ETF (assumed to track shares)' };
    }
    if (has(/equity|elss|growth|tax saver|sectoral|thematic|flexi|focused|value|contra|dividend yield|small cap|mid cap|large cap|multi cap/)) return { cls: 'EQ', eq: 1, why: 'equity fund' };
    if (has(/solution/)) return { cls: 'HYB', eq: 0.5, why: 'solution oriented' };
    return { cls: 'OTH', eq: 0, why: 'category not recognised' };
  };
  /* By name only (used when the ISIN is not in the lookup) */
  CAS.classifyByName = function (name) {
    var n = String(name || '').toLowerCase(), r;
    if (/gold/.test(n)) return { cls: 'GOLD', eq: 0, why: 'name says gold' };
    if (/liquid|overnight|money market/.test(n)) return { cls: 'LIQ', eq: 0, why: 'name says liquid or money market' };
    if (/arbitrage/.test(n)) return { cls: 'ARB', eq: 0, why: 'name says arbitrage' };
    if (/multi.?asset/.test(n)) return { cls: 'HYB', eq: 0.5, why: 'name says multi asset' };
    if (/balanced advantage|dynamic asset|asset allocation/.test(n)) return { cls: 'HYB', eq: 0.5, why: 'name says balanced advantage' };
    if (/conservative hybrid|equity savings/.test(n)) return { cls: 'HYB', eq: 0.3, why: 'name says conservative hybrid or equity savings' };
    if (/hybrid|balanced|retirement|children/.test(n)) return { cls: 'HYB', eq: 0.65, why: 'name says hybrid' };
    if (/gilt|g-?sec|sdl|bond|debt|income|duration|credit|floating|floater|treasury|ultra short|low duration|banking and psu|corporate|short term|medium term|long term|target maturity/.test(n)) return { cls: 'DEBT', eq: 0, why: 'name says debt' };
    if (/nasdaq|s&p 500|global|international|overseas|us equity|world|emerging|china|hang seng/.test(n)) return { cls: 'INTL', eq: 1, why: 'name says overseas' };
    if (/index|nifty|sensex|etf|equity|elss|tax saver|cap\b|flexi|focused|value|contra|opportunit|bluechip|blue chip|midcap|smallcap|largecap|thematic|sectoral|banking|pharma|infra|consumption|technology|dividend yield/.test(n)) return { cls: 'EQ', eq: 1, why: 'name says equity' };
    return { cls: 'OTH', eq: 0, why: 'could not tell from the name' };
  };
  /* Securities held in a demat account, from the ISIN prefix and the name */
  CAS.classifySecurity = function (isin, name) {
    var n = String(name || '').toLowerCase();
    if (/^INF/.test(isin)) return null;                       /* a fund or ETF: use the fund rules */
    if (/^IN00/.test(isin) || /^IN0\d{2}[0-9]{2}/.test(isin) && /\bgs\b|g\.?sec|government|govt|sdl|t-?bill|goi|loan/.test(n)) return { cls: 'DEBT', eq: 0, why: 'government security' };
    if (/sovereign gold|\bsgb\b|gold bond/.test(n)) return { cls: 'GOLD', eq: 0, why: 'gold bond' };
    if (/reit|real estate investment|infrastructure investment trust|\binvit\b|trust/.test(n) && /^IN[EF]/.test(isin) && /reit|invit|investment trust/.test(n)) return { cls: 'OTH', eq: 0, why: 'REIT or InvIT' };
    if (/debenture|\bncd\b|bond|\bncds?\b|\bsr\b.*%|\d+(\.\d+)?\s*%/.test(n) && /^INE/.test(isin) && /debenture|bond|ncd|%/.test(n)) return { cls: 'DEBT', eq: 0, why: 'company bond or debenture' };
    if (/^IN[EF9]/.test(isin) && /^INE/.test(isin)) return { cls: 'EQ', eq: 1, why: 'listed company share' };
    if (/^IN9/.test(isin)) return { cls: 'EQ', eq: 1, why: 'share (older ISIN series)' };
    if (/^IN[A-Z0-9]{2}/.test(isin)) return { cls: 'OTH', eq: 0, why: 'security type not recognised' };
    return { cls: 'OTH', eq: 0, why: 'not an Indian ISIN' };
  };
  /* Tax class suggestion for the tracker's Funds sheet: Equity, Debt-Slab or Other. It is a starting point only. */
  CAS.taxClass = function (cls, eq) {
    if (cls === 'EQ' || cls === 'ARB') return 'Equity';
    if (cls === 'DEBT' || cls === 'LIQ') return 'Debt-Slab';
    if (cls === 'HYB') return eq >= 0.65 ? 'Equity' : (eq <= 0.35 ? 'Debt-Slab' : 'Other');
    return 'Other';
  };
  CAS.trackerAsset = function (cls) {
    if (cls === 'EQ' || cls === 'INTL' || cls === 'ARB') return 'Equity';
    if (cls === 'DEBT' || cls === 'LIQ') return 'Debt';
    if (cls === 'HYB') return 'Multi-Asset';
    return 'Multi-Asset';
  };

  /* ---------- statement kind ---------- */
  CAS.detect = function (lines) {
    var head = lines.slice(0, 120).join('\n').toLowerCase(), all = lines.join('\n').toLowerCase();
    var isNSDL = /nsdl consolidated account statement|about nsdl|national securities depository/.test(all);
    var isCDSL = /central depository services \(india\) limited|cdsl consolidated account statement|cdsl demat account/.test(all);
    var isCAMS = /camscasws|cams\b|computer age management/.test(head), isKF = /kfincasws|kfintech|kfin\s*tech|karvy/.test(head);
    var hasFolio = /folio\s*no\s*:/.test(all), hasClosing = /closing\s+unit\s+balance/.test(all);
    var mfc = /mf\s*central|mfcentral/.test(head);
    var heading = /consolidated\s+account\s+(statement|summary)/.exec(head);
    var demat = (isNSDL || isCDSL || /dp\s*id\s*:?\s*\w+\s*client\s*id/.test(all)) && !(hasFolio && hasClosing);
    var kind;
    if (demat) kind = 'demat';
    else if (hasFolio && hasClosing) kind = 'mf-detailed';
    else if (heading && heading[1] === 'summary') kind = 'mf-summary';
    else if (/as\s+on\s+\d{1,2}[-\/ ](?:[a-z]{3}|\d{1,2})[-\/ ]\d{4}/.test(head) && /folio|scheme|market\s+value|valuation|nav/.test(all)) kind = 'mf-summary';
    else kind = 'unknown';
    var src = isNSDL && demat ? 'NSDL' : isCDSL && demat ? 'CDSL' : isKF ? 'KFintech' : isCAMS ? 'CAMS' : mfc ? 'MF Central' : '';
    return { kind: kind, source: src, mfCentral: mfc };
  };
  CAS.period = function (lines) {
    var t = lines.slice(0, 120).join('\n');
    var m = new RegExp('(' + DATE_TXT + ')\\s+(?:to|-)\\s+(' + DATE_TXT + ')', 'i').exec(t);
    if (m) return { from: CAS.date(m[1]), to: CAS.date(m[2]) };
    m = new RegExp('as\\s+on\\s+(' + DATE_TXT + ')', 'i').exec(t);
    if (m) return { from: CAS.date(m[1]), to: CAS.date(m[1]) };
    m = new RegExp('period\\s+from\\s+(' + DATE_TXT + ')\\s+to\\s+(' + DATE_TXT + ')', 'i').exec(t);
    if (m) return { from: CAS.date(m[1]), to: CAS.date(m[2]) };
    return { from: null, to: null };
  };

  /* ---------- transaction lines of a mutual fund statement ---------- */
  function splitTrailingNumbers(line) {
    var toks = line.trim().split(/\s+/), nums = [];
    while (toks.length && CAS.isNum(toks[toks.length - 1]) && nums.length < 6) nums.unshift(toks.pop());
    return { head: toks.join(' '), nums: nums };
  }
  var TXN_TYPES = [
    [/reversal|rejection|rejected|dishonou?red|mismatch|insufficient\s+balance|cancell?ed/, 'REVERSAL'],
    [/stt|securit(?:y|ies)\s+transaction\s+tax/, 'STT'], [/stamp\s*duty/, 'STAMP'], [/\btds\b|tax\s+deducted/, 'TDS']
  ];
  function txnType(desc, units, hasUnits) {
    var d = desc.toLowerCase(), i;
    var dv = /(div\.?|dividend|idcw|income\s+distribution)/.test(d);
    if (dv && /reinvest/.test(d)) return 'DIV_REINVEST';
    if (dv && !hasUnits) return 'DIV_PAYOUT';
    if (dv && hasUnits && units > 0) return 'DIV_REINVEST';
    if (!hasUnits) { for (i = 0; i < TXN_TYPES.length; i++) if (TXN_TYPES[i][0].test(d)) return TXN_TYPES[i][1]; return 'MISC'; }
    if (TXN_TYPES[0][0].test(d)) return 'REVERSAL';
    if (units > 0) { if (/switch/.test(d)) return /merger/.test(d) ? 'SWITCH_IN_MERGER' : 'SWITCH_IN'; if (/segregat/.test(d)) return 'SEGREGATION'; if (/\bsip\b|systematic|instal+ment|sys.{0,12}invest/.test(d)) return 'PURCHASE_SIP'; return 'PURCHASE'; }
    if (units < 0) { if (/switch/.test(d)) return /merger/.test(d) ? 'SWITCH_OUT_MERGER' : 'SWITCH_OUT'; return 'REDEMPTION'; }
    return 'MISC';
  }
  CAS.txnType = txnType;
  /* returns {date, desc, amount, units, nav, balance, shape} or null */
  CAS.parseTxnLine = function (line) {
    var m = RE_DATE_START.exec(line.trim());
    if (!m) return null;
    var date = CAS.date(m[1]); if (!date) return null;
    var rest = line.trim().slice(m[0].length).trim();
    var sp = splitTrailingNumbers(rest), n = sp.nums.map(CAS.num);
    var desc = clean(sp.head);
    if (!desc || /^\d/.test(desc)) return null;
    if (n.length >= 4) {                                                       /* amount units nav balance */
      var k = n.length; var amt = n[k - 4], un = n[k - 3], nav = n[k - 2], bal = n[k - 1];
      return { date: date, desc: desc, amount: amt, units: un, nav: nav, balance: bal, shape: 'full' };
    }
    if (n.length === 3) return { date: date, desc: desc, amount: n[0], units: 0, nav: n[1], balance: n[2], shape: 'zero-units' };
    if (n.length === 2) return { date: date, desc: desc, amount: null, units: n[0], nav: null, balance: n[1], shape: 'segregated' };
    if (n.length === 1) return { date: date, desc: desc, amount: n[0], units: null, nav: null, balance: null, shape: 'tax' };
    return null;
  };

  /* ---------- mutual fund statements (detailed and summary) ---------- */
  var RE_FOLIO = /Folio\s*No\s*:?\s*([\dA-Za-z\/\s]*?\d)\s*(?:\t|\s{2,}|PAN|KYC|$)/i;
  var RE_SCHEME = /^(?:(?<code>[A-Za-z0-9]{2,12})\s*-\s*)?(?<name>.+?)\s*(?:\(\s*(?:Non-)?Demat\s*\))?\s*(?:[-–]\s*)?ISIN\s*:\s*(?<isin>[A-Z]{2}[A-Z0-9]{9}[0-9])?.*?Registrar\s*:\s*(?<rta>\w+)/i;
  var RE_ADV = /\(\s*Advisor\s*:\s*([^)]*)\)/i;
  var RE_OPEN = /Opening\s+Unit\s+Balance\s*:?\s*([\d,]+(?:\.\d+)?)/i;
  var RE_CLOSE = /Closing\s+Unit\s+Balance\s*:?\s*([\d,]+(?:\.\d+)?)/i;
  var RE_NAVON = new RegExp('NAV\\s+on\\s+(' + DATE_TXT + ')\\s*:?\\s*(?:INR|Rs\\.?|₹)?\\s*([\\d,]+(?:\\.\\d+)?)', 'i');
  var RE_COST = /Total\s+Cost\s+Value\s*:?\s*(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i;
  var RE_MKT = new RegExp('(?:Market|Valuation)\\s+(?:Value\\s+)?on\\s+(' + DATE_TXT + ')\\s*:?\\s*(?:INR|Rs\\.?|₹)?\\s*([\\d,]+(?:\\.\\d+)?)', 'i');
  var RE_NOTXN = /no\s+transactions?\s+during/i;
  var RE_AMC = /^(.{2,70}?\s+(?:Mutual\s*Fund|MF)|Franklin\s+Templeton\s+Investments?)\s*$/i;

  CAS.parseMFDetailed = function (lines, period) {
    var schemes = [], cur = null, folio = null, amc = '', pan = '', warnings = [], i, line, m;
    var lastTxn = null, orphans = [];
    function pushCur() { if (cur) { schemes.push(cur); cur = null; } }
    for (i = 0; i < lines.length; i++) {
      line = lines[i].replace(/\t+/g, '  ');
      var t = line.trim(); if (!t) continue;
      if (RE_AMC.test(t) && !/^\d/.test(t) && !/scheme|folio|statement|account/i.test(t)) { amc = t; continue; }
      if ((m = RE_FOLIO.exec(line))) { folio = clean(m[1]); var pm = /PAN\s*:\s*([A-Z]{5}\d{4}[A-Z])/.exec(line); pan = pm ? pm[1] : pan; lastTxn = null; continue; }
      /* a scheme heading can wrap: "Registrar" may sit on the next line */
      var cand = t;
      if (/ISIN\s*:/i.test(t) && !/Registrar\s*:/i.test(t) && lines[i + 1] && /Registrar\s*:/i.test(lines[i + 1])) { cand = t + ' ' + lines[i + 1].trim(); i++; }
      else if (!/ISIN\s*:/i.test(t) && lines[i + 1] && /^\(?.*ISIN\s*:/.test(lines[i + 1]) && /-\s*$/.test(t) === false && /(fund|plan|growth|option|scheme)/i.test(t) && /Registrar\s*:/i.test(lines[i + 1] + ' ' + (lines[i + 2] || ''))) { cand = t + ' ' + lines[i + 1].trim(); i++; if (!/Registrar\s*:/i.test(cand) && lines[i + 1]) { cand += ' ' + lines[i + 1].trim(); i++; } }
      m = RE_SCHEME.exec(cand);
      if (m && /ISIN\s*:/i.test(cand) && !/^\d{2}-/.test(cand)) {
        pushCur();
        var nm = clean(m.groups.name).replace(/\((formerly|erstwhile).*?\)/ig, '').replace(/\s*[-–]\s*$/, '').trim();
        var adv = RE_ADV.exec(cand);
        cur = { folio: folio, amc: amc, pan: pan, rtaCode: m.groups.code || '', name: nm, isin: m.groups.isin || '', rta: m.groups.rta || '', advisor: adv ? clean(adv[1]) : '',
                open: 0, close: null, closeCalc: 0, nav: null, navDate: null, value: null, cost: null, txns: [], flags: [] };
        lastTxn = null; continue;
      }
      if (!cur) continue;
      if ((m = RE_OPEN.exec(line))) { cur.open = CAS.num(m[1]); cur.closeCalc = cur.open; lastTxn = null; continue; }
      var gotClose = false;
      if (RE_NOTXN.test(line)) { cur.noTxn = true; lastTxn = null; continue; }
      if ((m = RE_CLOSE.exec(line))) { cur.close = CAS.num(m[1]); cur._closed = true; gotClose = true; }
      if ((m = RE_NAVON.exec(line))) { cur.navDate = CAS.date(m[1]); cur.nav = CAS.num(m[2]); gotClose = true; }
      if ((m = RE_COST.exec(line))) { cur.cost = CAS.num(m[1]); gotClose = true; }
      if ((m = RE_MKT.exec(line))) { cur.value = CAS.num(m[2]); if (!cur.navDate) cur.navDate = CAS.date(m[1]); gotClose = true; }
      if (gotClose) { lastTxn = null; continue; }
      var tx = CAS.parseTxnLine(line);
      if (tx && cur._closed) {
        /* a fund's transactions come before its closing balance line. A transaction line after it belongs to a fund whose heading was not recognised, so it is not filed under this one. */
        orphans.push({ fund: cur.name, date: tx.date, desc: tx.desc }); lastTxn = null; continue;
      }
      if (tx) {
        var type = txnType(tx.desc, tx.units, tx.units != null);
        tx.type = type; tx.line = i + 1;
        if (tx.units != null && tx.units !== 0 && tx.shape !== 'tax') cur.closeCalc += tx.units;
        if (tx.shape === 'full' && tx.amount != null && tx.nav != null && tx.units) {
          if (!close(Math.abs(tx.units) * tx.nav, Math.abs(tx.amount), 0.02, 2)) tx.warn = 'amount is not units x price';
        }
        if (tx.balance != null && tx.shape !== 'tax' && cur._lastBal != null && tx.units != null) {
          if (!close(cur._lastBal + tx.units, tx.balance, 0, 0.0025)) tx.warn = (tx.warn ? tx.warn + '; ' : '') + 'unit balance does not follow the previous line';
        }
        if (tx.balance != null) cur._lastBal = tx.balance; else if (cur._lastBal == null) cur._lastBal = cur.open;
        if (cur._lastBal == null) cur._lastBal = cur.open;
        cur.txns.push(tx); lastTxn = tx; continue;
      }
      /* description that wrapped onto its own line */
      if (lastTxn && !/\d{1,2}[-\/ ][A-Za-z]{3}[-\/ ]\d{4}/.test(t) && !/\d[\d,]*\.\d/.test(t) && t.length < 90 && !/total|page|nominee|folio|registrar|statement/i.test(t)) {
        lastTxn.desc = clean(lastTxn.desc + ' ' + t); lastTxn.type = txnType(lastTxn.desc, lastTxn.units, lastTxn.units != null);
      }
    }
    pushCur();
    if (orphans.length) warnings.push(orphans.length + ' transaction line' + (orphans.length === 1 ? '' : 's') + ' came after the closing balance of "' + orphans[0].fund + '" and were not attributed to any fund (first one dated ' + orphans[0].date + '). A fund heading in the statement may not have been recognised, so a fund could be missing from the results. Check the statement.');
    schemes.forEach(function (s) {
      delete s._lastBal; delete s._closed;
      if (s.close == null) { s.close = r3(s.closeCalc); s.flags.push('closing balance line not found, worked out from the transactions'); }
      s.closeCalc = r3(s.closeCalc);
      if (Math.abs(s.closeCalc - s.close) > 0.0051) s.flags.push('units do not add up: opening ' + s.open + ' plus movements gives ' + s.closeCalc + ' but the statement closes at ' + s.close);
      if (s.nav != null && s.value == null) s.value = r2(s.close * s.nav);
      if (s.value == null && s.close > 0) s.flags.push('no valuation found');
      if (s.nav != null && s.value != null && s.close > 0 && !close(s.close * s.nav, s.value, 0.005, 1)) s.flags.push('units x NAV does not equal the stated value');
      if (s.isin && !CAS.isinOk(s.isin)) s.flags.push('ISIN fails its check digit: ' + s.isin);
      if (!s.isin) s.flags.push('no ISIN on the scheme line');
      s.txns.forEach(function (x) { if (x.warn) s.flags.push(x.date + ': ' + x.warn); });
    });
    return { schemes: schemes, warnings: warnings };
  };

  /* Summary: one row per scheme. The numbers are found by reconciling units x NAV = value, not by column position. */
  CAS.parseMFSummary = function (lines, period) {
    var rows = [], i, m, amc = '', warnings = [];
    for (i = 0; i < lines.length; i++) {
      var raw = lines[i].replace(/\t+/g, '  '), t = raw.trim();
      if (!t) continue;
      if (RE_AMC.test(t) && !/^\d/.test(t)) { amc = t; continue; }
      if (/^total\b/i.test(t) && rows.length) break;
      var dm = new RegExp('(' + DATE_TXT + ')').exec(t);
      if (!dm) continue;
      var before = t.slice(0, dm.index), after = t.slice(dm.index + dm[0].length).trim();
      /* before: "folio [ISIN] CODE-Name... [cost] units" ; after: "nav value [RTA]" */
      var aToks = after.split(/\s+/), aNums = [];
      while (aToks.length && !CAS.isNum(aToks[0])) aToks.shift();
      while (aToks.length && CAS.isNum(aToks[0]) && aNums.length < 3) aNums.push(CAS.num(aToks.shift()));
      var rta = aToks.join(' ');
      if (aNums.length < 2) continue;
      var nav = aNums[0], value = aNums[1];
      var bToks = before.trim().split(/\s+/), bNums = [];
      while (bToks.length && CAS.isNum(bToks[bToks.length - 1]) && bNums.length < 3) bNums.unshift(CAS.num(bToks.pop()));
      var units = null, cost = null, k;
      for (k = bNums.length - 1; k >= 0; k--) { if (close(bNums[k] * nav, value, 0.01, 1)) { units = bNums[k]; if (k > 0) cost = bNums[k - 1]; break; } }
      var flags = [];
      if (units == null) { if (bNums.length) { units = bNums[bNums.length - 1]; flags.push('units x NAV does not equal the value, please check this row'); } }
      var head = bToks.join(' ');
      var im = /\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b/.exec(head), isin = im ? im[1] : '';
      var folio = clean(head.slice(0, im ? im.index : head.search(/[A-Za-z]{2,}/) > 0 ? head.search(/[A-Za-z]{2,}/) : 0)).replace(/\s*$/, '');
      var nameStart = im ? head.slice(im.index + 12) : head.slice(folio.length);
      var nm = clean(nameStart).replace(/^[A-Za-z0-9]{2,12}\s*-\s*/, '');
      /* the name may continue on the next line */
      var nx = lines[i + 1] && lines[i + 1].trim();
      if (nx && !new RegExp(DATE_TXT).test(nx) && !/^total/i.test(nx) && !/\d[\d,]*\.\d/.test(nx) && nx.length < 60 && !RE_AMC.test(nx) && /^[A-Za-z(]/.test(nx)) { nm = clean(nm + ' ' + nx); i++; }
      if (isin && !CAS.isinOk(isin)) flags.push('ISIN fails its check digit: ' + isin);
      if (!isin) flags.push('no ISIN found on this row');
      if (!(units > 0)) continue;
      rows.push({ folio: folio, amc: amc, rtaCode: '', name: nm.replace(/\((formerly|erstwhile).*?\)/ig, '').trim(), isin: isin, rta: clean(rta), open: units, close: units, closeCalc: units,
                  nav: nav, navDate: CAS.date(dm[1]), value: value, cost: cost, txns: [], flags: flags });
    }
    return { schemes: rows, warnings: warnings };
  };

  /* Finds quantity, price and value on a row by checking quantity x price = value across every combination of the numbers.
     When two combinations fit (units, average cost, total cost and units, NAV, current value), the later one is the value. */
  CAS.findTriples = function (nums) {
    var best = null, a, b, c, n = nums.length;
    for (c = n - 1; c >= 2 && !best; c--) {
      for (a = 0; a < c - 1 && !best; a++) {
        if (!(nums[a] > 0) || nums[a] === 1) continue;
        for (b = a + 1; b < c; b++) {
          if (!(nums[b] > 0) || !(nums[c] > 0)) continue;
          if (close(nums[a] * nums[b], nums[c], 0.006, 1.01)) { best = { a: a, b: b, c: c, qty: nums[a], price: nums[b], value: nums[c] }; break; }
        }
      }
    }
    if (!best) return null;
    /* an earlier triple with the same quantity is the cost (units x average cost = total cost) */
    var cost = null, k, m;
    for (m = best.a + 1; m < best.b; m++) { for (k = m + 1; k < best.b; k++) { if (close(nums[best.a] * nums[m], nums[k], 0.006, 1.01) && nums[k] > 0) { cost = nums[k]; } } }
    best.cost = cost;
    return best;
  };

  /* ---------- demat statements (NSDL, CDSL): holdings ---------- */
  CAS.parseDemat = function (lines, period) {
    var out = [], warnings = [], acct = '', dp = '', client = '', depo = '', i;
    var allText = lines.join('\n');
    depo = /nsdl/i.test(allText.slice(0, 3000)) ? 'NSDL' : /cdsl/i.test(allText.slice(0, 3000)) ? 'CDSL' : '';
    var inMFFolios = false, seen = {};
    for (i = 0; i < lines.length; i++) {
      var t = lines[i].replace(/\t+/g, '  ').trim(); if (!t) continue;
      var d;
      if ((d = /DP\s*Id\s*:?\s*(\w+)\s*Client\s*Id\s*:?\s*(\d+)/i.exec(t))) { dp = d[1]; client = d[2]; acct = depo + ' demat ' + dp + '/' + client; inMFFolios = false; continue; }
      if (/^Mutual\s+Fund\s+Folios\s*\(F\)/i.test(t) || /^Mutual\s+Fund\s+Folios\s*$/i.test(t)) { inMFFolios = true; acct = 'Mutual fund folios (held with the fund house)'; continue; }
      if (/^(NSDL|CDSL)\s+demat\s+account/i.test(t)) { inMFFolios = false; continue; }
      RE_ISIN_ANY.lastIndex = 0;
      var im = RE_ISIN_ANY.exec(t);
      if (!im) continue;
      var isin = im[1];
      if (!CAS.isinOk(isin)) continue;
      var pos = t.indexOf(isin);
      if (pos > 25) continue;                                  /* ISIN should sit at the start of a holdings row */
      var rest = t.slice(pos + 12).trim(), toks = rest.split(/\s+/), nums = [], nameToks = [], j;
      for (j = 0; j < toks.length; j++) { if (CAS.isNum(toks[j]) && nameToks.length) { nums = toks.slice(j).filter(CAS.isNum).map(CAS.num); break; } nameToks.push(toks[j]); }
      var nm = clean(nameToks.join(' '));
      /* a name that wraps puts its second line right below with no numbers */
      var nxt = lines[i + 1] && lines[i + 1].replace(/\t+/g, '  ').trim();
      if (nxt && /^[A-Za-z#(]/.test(nxt) && !/\d[\d,]*\.\d/.test(nxt) && nxt.length < 60 && !/\b[A-Z]{2}[A-Z0-9]{9}[0-9]\b/.test(nxt) && !/^(total|sub total|grand)/i.test(nxt) && !/demat|folio|holding|statement|account|dp id|client id|isin|security|note/i.test(nxt)) nm = clean(nm + ' ' + nxt);
      if (nums.length < 3) continue;
      var tri = CAS.findTriples(nums), qty = null, price = null, value = null, cost = null, flags = [];
      if (tri) { qty = tri.qty; price = tri.price; value = tri.value; cost = tri.cost; }
      else { value = nums[nums.length - 1]; price = nums[nums.length - 2]; qty = nums[0] === 0 && nums.length > 3 ? nums[1] : nums[0]; flags.push('quantity x price does not equal the value, please check this row'); }
      if (!(value > 0) && !(qty > 0)) continue;
      var key = acct + '|' + isin;
      if (seen[key] && close(seen[key].value, value, 0.0001, 0.5)) continue;   /* the same holding repeated in a summary block */
      var h = { account: acct || (depo + ' demat'), depository: depo, isin: isin, name: nm, qty: qty, price: price, value: value, cost: cost, flags: flags, inMFFolios: inMFFolios };
      seen[key] = h; out.push(h);
    }
    return { holdings: out, warnings: warnings };
  };

  /* ---------- everything together ---------- */
  CAS.parse = function (lines) {
    lines = (lines || []).filter(function (l) { return typeof l === 'string'; });
    var det = CAS.detect(lines), per = CAS.period(lines), res = { kind: det.kind, source: det.source, period: per, funds: [], securities: [], warnings: [], checks: [] };
    if (det.mfCentral) res.warnings.push('This looks like an MF Central statement. Its layout is different and is not fully supported. If the numbers below look wrong, download the statement from CAMS or KFintech instead.');
    if (det.kind === 'mf-detailed') { var r = CAS.parseMFDetailed(lines, per); res.funds = r.schemes; res.warnings = res.warnings.concat(r.warnings || []); }
    else if (det.kind === 'mf-summary') { var s = CAS.parseMFSummary(lines, per); res.funds = s.schemes; res.warnings = res.warnings.concat(s.warnings || []); }
    else if (det.kind === 'demat') { var dm = CAS.parseDemat(lines, per); res.securities = dm.holdings; res.warnings = res.warnings.concat(dm.warnings || []); }
    else {
      /* unknown layout: try everything and keep what reconciles */
      var a = CAS.parseMFSummary(lines, per), b = CAS.parseDemat(lines, per);
      res.funds = a.schemes; res.securities = b.holdings;
      res.warnings.push('The layout was not recognised. The rows below are the ones whose numbers add up. Please check them against your statement.');
      if (!res.funds.length && !res.securities.length) res.warnings.push('No holdings were found. This may be a scanned (image) PDF, a statement type we do not read yet, or a wrong password gave unreadable text.');
    }
    /* mutual funds held inside a demat statement come back as securities with an INF ISIN; give them the fund rules later */
    return res;
  };

  /* ---------- put classes on everything, using the ISIN lookup when there is one ---------- */
  CAS.classifyAll = function (res, lookup) {
    function fromLookup(isin, name) {
      var key = lookup && lookup.pre && isin.indexOf(lookup.pre) === 0 ? isin.slice(lookup.pre.length) : isin;
      var e = lookup && lookup.m && lookup.m[key];
      if (e == null) return null;
      var cat = lookup.c[e % 1000];
      var r = CAS.classifyScheme(cat, name); r.cat = cat; r.src = 'AMFI category'; return r;
    }
    res.funds.forEach(function (f) {
      var c = fromLookup(f.isin, f.name) || (function () { var r = CAS.classifyByName(f.name); r.src = 'fund name'; return r; })();
      f.cls = c.cls; f.eq = c.eq; f.why = c.why + (c.cat ? ' (' + c.cat + ')' : ''); f.src = c.src; f.kind = 'fund';
      if (c.src === 'fund name') f.flags.push('this ISIN was not in the AMFI list, so the class comes from the fund name only');
    });
    res.securities.forEach(function (h) {
      var c = CAS.classifySecurity(h.isin, h.name);
      if (c == null) { c = fromLookup(h.isin, h.name) || (function () { var r = CAS.classifyByName(h.name); r.src = 'name'; return r; })(); }
      else c.src = 'ISIN prefix and name';
      h.cls = c.cls; h.eq = c.eq; h.why = c.why + (c.cat ? ' (' + c.cat + ')' : ''); h.src = c.src; h.kind = 'security';
      if (!h.name) h.name = h.isin;
    });
    return res;
  };

  /* ---------- one list of holdings the page shows ---------- */
  CAS.holdings = function (res) {
    var rows = [];
    res.funds.forEach(function (f) {
      if (!(f.close > 0) && !(f.value > 0)) return;
      rows.push({ id: rows.length, kind: 'fund', group: f.amc || 'Mutual fund', account: 'Folio ' + (f.folio || '?'), name: f.name, isin: f.isin, qty: f.close, price: f.nav, value: f.value != null ? f.value : (f.nav ? r2(f.close * f.nav) : 0),
                  cost: f.cost, cls: f.cls, eq: f.eq, why: f.why, flags: f.flags.slice(), hasTxns: f.txns.length > 0, fundRef: f, fileId: f._file });
    });
    res.securities.forEach(function (h) {
      rows.push({ id: rows.length, kind: 'security', group: h.depository || 'Demat', account: h.account, name: h.name, isin: h.isin, qty: h.qty, price: h.price, value: h.value, cost: h.cost != null ? h.cost : null,
                  cls: h.cls, eq: h.eq, why: h.why, flags: h.flags.slice(), hasTxns: false, secRef: h, fileId: h._file });
    });
    return rows;
  };

  /* ---------- XIRR: the yearly rate that matches your purchases and withdrawals, on their dates, to today's value ---------- */
  function dayNo(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : null; }
  /* flows: [[dayNumber, amount], ...], money you put in is negative, money you got back (and today's value) is positive. Same day count as Excel (365). */
  CAS.xirr = function (flows) {
    var pos = false, neg = false, t0 = Infinity, i;
    for (i = 0; i < flows.length; i++) { if (!isFinite(flows[i][0]) || !isFinite(flows[i][1])) return null; if (flows[i][1] > 0) pos = true; else if (flows[i][1] < 0) neg = true; if (flows[i][0] < t0) t0 = flows[i][0]; }
    if (!pos || !neg) return null;
    function f(r) { var sum = 0, k; for (k = 0; k < flows.length; k++) sum += flows[k][1] / Math.pow(1 + r, (flows[k][0] - t0) / 365); return sum; }
    var lo = -0.999999, hi = 1, flo = f(lo), fhi = f(hi), n = 0;
    while (flo * fhi > 0 && hi < 1e6 && n++ < 40) { hi *= 2; fhi = f(hi); }
    if (!(flo * fhi <= 0) || !isFinite(flo) || !isFinite(fhi)) return null;
    for (i = 0; i < 300; i++) {
      var mid = (lo + hi) / 2, fm = f(mid);
      if (fm === 0 || (hi - lo) < 1e-13) return mid;
      if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
    }
    return (lo + hi) / 2;
  };
  /* the cash flows of one scheme, or {why} when they cannot be trusted */
  CAS.schemeFlows = function (f, asOf) {
    if (!f || !f.txns || !f.txns.length) return { why: 'none', msg: 'This statement has no dated transactions for it.' };
    if (Math.abs(+f.open || 0) > 0.0005) return { why: 'partial', msg: 'You held units before this statement starts, and it does not say what they were worth then.' };
    if ((f.flags || []).some(function (x) { return /units do not add up|closing balance line not found/.test(x); })) return { why: 'check', msg: 'The units on this fund do not add up, so a rate would be wrong.' };
    var fl = [], i, x, a, d;
    for (i = 0; i < f.txns.length; i++) {
      x = f.txns[i]; d = dayNo(x.date); a = Math.abs(+x.amount || 0);
      if (d == null) return { why: 'check', msg: 'A transaction date could not be read.' };
      if (!a) continue;
      if (/^(PURCHASE|PURCHASE_SIP|SWITCH_IN|SWITCH_IN_MERGER|SEGREGATION)$/.test(x.type) && x.units > 0) fl.push([d, -a]);
      else if (/^(REDEMPTION|SWITCH_OUT|SWITCH_OUT_MERGER)$/.test(x.type) && x.units < 0) fl.push([d, a]);
      else if (x.type === 'DIV_PAYOUT') fl.push([d, a]);
      else if (x.type === 'REVERSAL' && x.units != null && x.units !== 0) fl.push([d, x.units < 0 ? a : -a]);   /* a rejected purchase, money returned */
      /* reinvested dividends, tax lines and other notes are not new money, so they are left out */
    }
    var end = dayNo(f.navDate) != null ? dayNo(f.navDate) : dayNo(asOf);
    if (end == null) return { why: 'check', msg: 'The statement date could not be read.' };
    var val = f.value != null ? +f.value : (f.nav != null ? (+f.close || 0) * f.nav : null);
    if (val == null) return { why: 'check', msg: 'No valuation was found for it.' };
    if (val > 0) fl.push([end, val]);
    if (fl.length < 2) return { why: 'none', msg: 'Not enough transactions.' };
    return { flows: fl, end: end, value: val };
  };
  /* rate for each included scheme and for the whole set of schemes whose full history is in the statement */
  CAS.returns = function (rows, include, asOf) {
    var by = {}, all = [], covered = 0, totalVal = 0, nCov = 0, minD = Infinity, maxD = -Infinity, invested = 0;
    rows.forEach(function (r) {
      if (include && include[r.id] === false) return;
      var v = +r.value || 0; if (v > 0) totalVal += v;
      if (!r.fundRef) { by[r.id] = { state: 'none', msg: 'Shares, bonds and demat holdings have no purchase dates in a CAS.' }; return; }
      var sf = CAS.schemeFlows(r.fundRef, asOf);
      if (!sf.flows) { by[r.id] = { state: sf.why, msg: sf.msg }; return; }
      var first = Infinity, last = -Infinity, k; sf.flows.forEach(function (z) { if (z[0] < first) first = z[0]; if (z[0] > last) last = z[0]; });
      var rate = CAS.xirr(sf.flows), days = sf.end - first;
      if (rate == null) { by[r.id] = { state: 'check', msg: 'A rate could not be worked out for it.' }; return; }
      by[r.id] = { state: days < 365 ? 'short' : 'ok', rate: rate, years: days / 365, msg: days < 365 ? 'Less than a year of history, so the yearly rate can mislead.' : '' };
      sf.flows.forEach(function (z) { all.push(z); if (z[1] < 0) invested += -z[1]; if (z[0] < minD) minD = z[0]; if (z[0] > maxD) maxD = z[0]; });
      covered += Math.max(0, sf.value); nCov++;
    });
    var port = { rate: null, years: 0, covered: covered, total: totalVal, n: nCov, invested: invested, reason: '' };
    if (!nCov) port.reason = 'none';
    else {
      port.years = (maxD - minD) / 365;
      var endD = -Infinity; all.forEach(function (z) { if (z[0] > endD) endD = z[0]; });
      if (endD - minD < 180) port.reason = 'short';
      else { port.rate = CAS.xirr(all); if (port.rate == null) port.reason = 'fail'; }
    }
    return { byId: by, portfolio: port };
  };

  /* ---------- totals by class ---------- */
  CAS.totals = function (rows, include) {
    var t = { total: 0, eq: 0, debt: 0, liq: 0, gold: 0, other: 0, hybridEq: 0, hybridDebt: 0, intl: 0, arb: 0, byClass: {} }, any = 0;
    rows.forEach(function (r) {
      if (include && include[r.id] === false) return;
      var v = +r.value || 0; if (!(v > 0)) return;
      t.total += v; any++;
      t.byClass[r.cls] = (t.byClass[r.cls] || 0) + v;
      if (r.cls === 'EQ') t.eq += v;
      else if (r.cls === 'INTL') { t.eq += v; t.intl += v; }
      else if (r.cls === 'DEBT') t.debt += v;
      else if (r.cls === 'LIQ') t.liq += v;
      else if (r.cls === 'GOLD') t.gold += v;
      else if (r.cls === 'ARB') { t.arb += v; t.debt += v; }
      else if (r.cls === 'HYB') { var e = Math.min(1, Math.max(0, +r.eq || 0)); t.hybridEq += v * e; t.hybridDebt += v * (1 - e); t.eq += v * e; t.debt += v * (1 - e); }
      else t.other += v;
    });
    t.count = any;
    t.eqPct = t.total > 0 ? t.eq / t.total * 100 : 0;
    return t;
  };

  /* ---------- tracker file: rows for the Transactions and Funds sheets ---------- */
  var TRK = { BUY: 'BUY', SELL: 'SELL', DIV: 'DIVIDEND' };
  CAS.trackerRows = function (rows, res, opts) {
    opts = opts || {}; var bucketEq = opts.bucketEq || 'Retirement Equity', bucketDebt = opts.bucketDebt || 'Retirement Debt';
    var tx = [], funds = [], notes = [], stamp = (res.period && res.period.to) || '';
    function bucketFor(r) { return (r.cls === 'EQ' || r.cls === 'INTL' || (r.cls === 'HYB' && r.eq >= 0.5)) ? bucketEq : bucketDebt; }
    var nextId = 1;
    rows.forEach(function (r) {
      if (opts.include && opts.include[r.id] === false) return;
      var f = r.fundRef, label = r.name, code = r.isin || '';
      var tc = CAS.taxClass(r.cls, r.eq), ac = CAS.trackerAsset(r.cls);
      funds.push({ name: label, code: code, asset: ac, tax: tc, nav: r.price, value: r.value, cls: r.cls });
      var bucket = r.bucket || bucketFor(r);
      var buys = 0, sells = 0;
      if (f && f.txns.length) {
        /* opening balance: units held before the statement begins */
        if (f.open > 0.0005) {
          var buyUnits = 0, buyAmt = 0, sellUnits = 0;
          f.txns.forEach(function (x) { if (x.units > 0 && /PURCHASE|SWITCH_IN|DIV_REINVEST|SEGREGATION/.test(x.type)) { buyUnits += x.units; buyAmt += Math.abs(x.amount || 0); } if (x.units < 0) sellUnits += -x.units; });
          var est, how;
          if (f.cost != null && sellUnits === 0) { est = Math.max(0, f.cost - buyAmt) / f.open; how = 'worked out from the statement cost value'; }
          else if (f.cost != null && f.close > 0) { est = f.cost / f.close; how = 'average cost of the closing holding (estimate)'; }
          else { est = null; how = 'cost unknown'; }
          var od = (res.period && res.period.from) || (f.txns[0] && f.txns[0].date);
          tx.push({ id: 'CAS' + (nextId++), fund: label, code: code, bucket: bucket, date: od, type: TRK.BUY, units: f.open, nav: est == null ? '' : r3(est), amount: est == null ? '' : r2(est * f.open),
                    note: 'Opening balance, bought before this statement starts. ' + how + '. Set the real date and cost if you know them.', estimated: true });
          notes.push(label + ': opening balance of ' + f.open + ' units added with ' + how + '.');
        }
        f.txns.forEach(function (x) {
          var type = x.type, a = Math.abs(x.amount || 0);
          if (/PURCHASE|SWITCH_IN|SEGREGATION|DIV_REINVEST/.test(type) && x.units > 0) { tx.push({ id: 'CAS' + (nextId++), fund: label, code: code, bucket: bucket, date: x.date, type: TRK.BUY, units: r3(x.units), nav: x.nav != null ? x.nav : (x.units ? r3(a / x.units) : ''), amount: r2(a), note: x.desc }); buys++; }
          else if (/REDEMPTION|SWITCH_OUT/.test(type) && x.units < 0) { tx.push({ id: 'CAS' + (nextId++), fund: label, code: code, bucket: bucket, date: x.date, type: TRK.SELL, units: r3(-x.units), nav: x.nav != null ? x.nav : (x.units ? r3(a / -x.units) : ''), amount: r2(a), note: x.desc }); sells++; }
          else if (type === 'DIV_PAYOUT') { tx.push({ id: 'CAS' + (nextId++), fund: label, code: code, bucket: bucket, date: x.date, type: TRK.DIV, units: 0, nav: '', amount: r2(a), note: x.desc }); }
        });
      } else {
        /* holdings only: one opening row. Cost and date come from the person if they typed them. */
        var date = r.buyDate || stamp, cost = r.cost != null && r.cost > 0 ? r.cost : null;
        var amt = r.costInput > 0 ? r.costInput : cost;
        var estd = !(r.buyDate && amt);
        tx.push({ id: 'CAS' + (nextId++), fund: label, code: code, bucket: bucket, date: date, type: TRK.BUY, units: r3(r.qty), nav: amt ? r3(amt / r.qty) : (r.price != null ? r.price : ''), amount: amt ? r2(amt) : r2(r.value),
                  note: estd ? 'Holding at the statement date. The buy date and cost are not in this statement, so this row is a placeholder: gains will read as zero until you enter the real date and cost.' : 'Entered by you', estimated: estd });
        notes.push(label + ': no purchase history in this statement (holdings only).');
      }
    });
    return { transactions: tx, funds: funds, notes: notes };
  };

  CAS.limits = { transactions: 600, funds: 60, positions: 30 };

  if (typeof module !== 'undefined' && module.exports) module.exports = CAS; else root.CAS = CAS;
})(typeof window !== 'undefined' ? window : globalThis);

/* Capital gains from a detailed mutual fund statement (CAMS or KFintech). Pure functions, no page code.
   Method: for every scheme, units are matched in first-in first-out order, which is how mutual fund units are taxed.
   Every purchase, SIP, switch in and dividend reinvestment makes a lot (date, units, cost). Every redemption and switch out
   uses the oldest lots first. Only sales inside the chosen financial year are reported, but earlier sales are still run
   through the lots so the right units are used up.
   Rules built in (financial year 2026-27, checked against the AMC tax reckoners and the Finance Act 2026 coverage):
     equity oriented funds   more than 12 months is long term, 12.5% above Rs 1,25,000 a year; short term 20%
     specified (debt) funds  bought on or after 1 Apr 2023: slab rate, no long term. Bought before: more than 24 months, 12.5%
     other funds             more than 24 months is long term at 12.5%; short term at slab rate
   Anything the statement cannot show (units already held when it starts, units bought before 1 Feb 2018, mergers, segregated
   portfolios) is marked on the row and left out of the totals, never guessed. */
(function (root) {
  'use strict';
  var CAS = root.CAS || (typeof require !== 'undefined' ? require('./cas_core.js') : null);
  if (!CAS) return;
  var G = {};
  G.RULES = { eqShortRate: 0.20, longRate: 0.125, eqExempt: 125000, cutoffDebt: '2023-04-01', grand: '2018-02-01', carryYears: 8 };

  function dn(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000; }
  function addMonths(s, m) {            /* same day, m months later; a 31st rolls to the last day of a shorter month */
    var y = +s.slice(0, 4), mo = +s.slice(5, 7) - 1 + m, d = +s.slice(8, 10);
    y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12;
    var last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    if (d > last) d = last;
    return y + '-' + ('0' + (mo + 1)).slice(-2) + '-' + ('0' + d).slice(-2);
  }
  G.addMonths = addMonths;
  function r2(x) { return Math.round(x * 100) / 100; }

  /* "More than 12 months" means the sale is later than the same date a year after the purchase. */
  G.isLong = function (buy, sell, months) { return sell > addMonths(buy, months); };

  /* The financial year that begins on 1 April of year y. */
  G.fy = function (y) { return { y: y, from: y + '-04-01', to: (y + 1) + '-03-31', label: y + '-' + String(y + 1).slice(-2) }; };
  G.fyOf = function (iso) { var y = +iso.slice(0, 4); return +iso.slice(5, 7) >= 4 ? y : y - 1; };

  /* Tax group of a fund: 'equity', 'debt' (specified fund) or 'other'. Taken from the class and the equity share, and can be overridden. */
  G.groupOf = function (cls, eq) {
    var t = CAS.taxClass(cls, eq);
    return t === 'Equity' ? 'equity' : (t === 'Debt-Slab' ? 'debt' : 'other');
  };

  var BUY = /^(PURCHASE|PURCHASE_SIP|SWITCH_IN|DIV_REINVEST)$/;
  var SELL = /^(REDEMPTION|SWITCH_OUT)$/;
  var HOLD = /^(SWITCH_IN_MERGER|SWITCH_OUT_MERGER|SEGREGATION)$/;

  /* A fund is used only if its units reconcile: opening plus movements must equal the closing balance printed on the statement. */
  G.problem = function (f) {
    var bad = (f.flags || []).filter(function (x) { return /units do not add up|closing balance line not found|unit balance does not follow/.test(x); });
    if (bad.length) return 'The units for this fund do not add up on the statement (' + bad[0].replace(/^[\d-]+:\s*/, '') + '). Its sales are left out so a wrong figure is not shown. Check it against your statement.';
    if (f.noTxn && f.txns && f.txns.length) return 'The statement says this fund had no transactions, but some were read for it. They are left out. Check it against your statement.';
    return '';
  };
  /* lots and sales for one scheme, over its whole history in the statement */
  G.matchScheme = function (f, group, fyFrom, fyTo) {
    var out = { rows: [], notes: [], unknown: [], sold: 0, ok: true };
    if (!f.txns || !f.txns.length) { out.ok = false; out.lots = f.open > 0.0005 ? [{ date: null, units: f.open, cost: null, left: f.open, opening: true }] : []; return out; }
    var lots = [];
    if (f.open > 0.0005) lots.push({ date: null, units: f.open, cost: null, left: f.open, opening: true });
    var tx = f.txns.map(function (t, i) { t._i = i; return t; }).filter(function (t) { return t.date; });
    tx.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a._i - b._i; });
    var merger = false;
    tx.forEach(function (t) {
      var u = Math.abs(t.units || 0);
      if (HOLD.test(t.type)) { merger = true; return; }
      if (BUY.test(t.type) && t.units > 0) {
        var amt = Math.abs(t.amount || 0);
        if (!(amt > 0) && t.type !== 'DIV_REINVEST') return;
        lots.push({ date: t.date, units: u, cost: amt, left: u, opening: false, how: t.type });
        return;
      }
      if (t.type === 'REVERSAL') {      /* a rejected purchase: take the units back out of the newest matching lot */
        for (var i = lots.length - 1; i >= 0; i--) if (!lots[i].opening && Math.abs(lots[i].units - u) < 0.0015 && lots[i].left === lots[i].units) { lots.splice(i, 1); break; }
        return;
      }
      if (SELL.test(t.type) && t.units < 0) {
        var need = u, proceeds = Math.abs(t.amount || 0), inYear = t.date >= fyFrom && t.date <= fyTo;
        var totalUnits = u;
        while (need > 0.0005) {
          var lot = null; for (var k = 0; k < lots.length; k++) if (lots[k].left > 0.0005) { lot = lots[k]; break; }
          if (!lot) { if (inYear) out.unknown.push({ date: t.date, units: need, proceeds: proceeds * need / totalUnits, why: 'more units sold than the statement shows were held' }); break; }
          var take = Math.min(lot.left, need);
          lot.left -= take; need -= take;
          if (!inYear) continue;
          var share = proceeds * take / totalUnits;
          if (lot.opening) {
            out.unknown.push({ date: t.date, units: take, proceeds: share, why: 'these units were already held when the statement begins, so the purchase date and cost are not shown' });
            continue;
          }
          var cost = lot.cost * take / lot.units;
          out.rows.push({ buyDate: lot.date, sellDate: t.date, units: take, cost: cost, proceeds: share, gain: share - cost, how: t.type, buyHow: lot.how });
        }
        return;
      }
    });
    out.lots = lots;
    if (merger) { out.ok = false; out.notes.push('This fund has a merger or a segregated portfolio in the statement. Those are not taxed the way a normal sale is, so check this fund with a CA.'); }
    return out;
  };

  /* term and rate for one matched row */
  G.classify = function (row, group) {
    var R = G.RULES, held = (dn(row.sellDate) - dn(row.buyDate));
    row.days = held;
    if (group === 'equity') {
      row.long = G.isLong(row.buyDate, row.sellDate, 12); row.bucket = row.long ? 'eqLong' : 'eqShort';
      row.grand = row.buyDate < R.grand && row.long;
    } else if (group === 'debt') {
      if (row.buyDate >= R.cutoffDebt) { row.long = false; row.bucket = 'slab'; row.slabOnly = true; }
      else { row.long = G.isLong(row.buyDate, row.sellDate, 24); row.bucket = row.long ? 'othLong' : 'slab'; }
    } else {
      row.long = G.isLong(row.buyDate, row.sellDate, 24); row.bucket = row.long ? 'othLong' : 'slab';
    }
    return row;
  };

  /* Set losses against gains for the year and estimate the tax.
     Short term losses go against short term gains first (20% equity gains, then slab gains), then long term gains.
     Long term losses go only against long term gains. What cannot be used is shown as a loss to carry forward. */
  G.tax = function (b) {
    var R = G.RULES;
    var sE = b.eqShort, sS = b.slab, lE = b.eqLong, lO = b.othLong, loss = { short: 0, long: 0 };
    function pour(l, pools) { for (var i = 0; i < pools.length && l > 0; i++) { var p = pools[i]; if (p.v > 0) { var t = Math.min(p.v, l); p.v -= t; l -= t; } } return l; }
    var P = { sE: { v: sE }, sS: { v: sS }, lE: { v: lE }, lO: { v: lO } }, left = { short: 0, long: 0 };
    /* losses inside each pool net off against gains in that pool already, since each value is a sum of gains and losses */
    var shortLoss = 0, longLoss = 0;
    ['sE', 'sS'].forEach(function (k) { if (P[k].v < 0) { shortLoss += -P[k].v; P[k].v = 0; } });
    ['lE', 'lO'].forEach(function (k) { if (P[k].v < 0) { longLoss += -P[k].v; P[k].v = 0; } });
    shortLoss = pour(shortLoss, [P.sE, P.sS, P.lE, P.lO]);
    longLoss = pour(longLoss, [P.lE, P.lO]);
    left.short = shortLoss; left.long = longLoss;
    var exemptUsed = Math.min(R.eqExempt, P.lE.v), lEtax = Math.max(0, P.lE.v - R.eqExempt);
    var tx = { eqShort: P.sE.v * R.eqShortRate, eqLong: lEtax * R.longRate, othLong: P.lO.v * R.longRate };
    return {
      net: { eqShort: P.sE.v, slab: P.sS.v, eqLong: P.lE.v, othLong: P.lO.v },
      exemptUsed: exemptUsed, exemptLeft: Math.max(0, R.eqExempt - P.lE.v), eqLongTaxable: lEtax,
      tax: tx, total: tx.eqShort + tx.eqLong + tx.othLong, slabIncome: P.sS.v, carry: left
    };
  };

  /* Everything for one financial year. funds: scheme objects after classifyAll; groups: optional {key: 'equity'|'debt'|'other'} overrides. */
  G.compute = function (funds, y, groups, fmv) {
    var fy = G.fy(y), res = { fy: fy, rows: [], funds: [], unknown: [], notes: [], buckets: { eqShort: 0, eqLong: 0, slab: 0, othLong: 0 }, sales: 0, proceeds: 0 };
    funds.forEach(function (f, i) {
      var key = f.isin || f.name, group = (groups && groups[key]) || G.groupOf(f.cls, f.eq);
      var pr = G.problem(f);
      if (pr) { res.funds.push({ key: key, name: f.name, isin: f.isin, folio: f.folio, group: group, rows: [], unknown: [], notes: [pr], ok: false, blocked: true }); return; }
      var m = G.matchScheme(f, group, fy.from, fy.to);
      var any = m.rows.length || m.unknown.length;
      if (!any && !m.notes.length) return;
      var fr = { key: key, name: f.name, isin: f.isin, folio: f.folio, group: group, rows: [], unknown: m.unknown, notes: m.notes.slice(), ok: m.ok };
      m.rows.forEach(function (r) {
        G.classify(r, group); r.fund = f.name; r.key = key;
        if (r.grand && fmv && fmv[key] > 0) {
          /* cost for a long term equity sale of units bought before 1 Feb 2018: the higher of the real cost and the lower of the 31 Jan 2018 value and the sale value */
          var fv = fmv[key] * r.units, alt = Math.max(r.cost, Math.min(fv, r.proceeds));
          if (alt > r.cost + 0.005) { r.costBefore = r.cost; r.cost = alt; r.gain = r.proceeds - alt; r.grandUsed = true; }
          r.grand = false;
        }
        if (r.grand) fr.notes.push('Bought before 1 Feb 2018 (' + r.buyDate + '). The tax rules may let you use the 31 Jan 2018 price as your cost if it is higher, which can reduce the gain. That price is not in the statement, so the full gain is shown.');
        fr.rows.push(r); res.rows.push(r);
        res.buckets[r.bucket] += r.gain; res.proceeds += r.proceeds;
      });
      m.unknown.forEach(function (u) { u.fund = f.name; u.key = key; res.unknown.push(u); res.proceeds += 0; });
      if (m.unknown.length) fr.notes.push('Some units sold in this year were bought before the statement begins, so their cost is not known. They are left out of the totals. Ask for a statement from the first purchase, or add the cost yourself.');
      res.funds.push(fr);
    });
    Object.keys(res.buckets).forEach(function (k) { res.buckets[k] = r2(res.buckets[k]); });
    res.sales = res.rows.length;
    res.tax = G.tax(res.buckets);
    return res;
  };

  /* If every unit still held were sold at the price on the statement, what would the gain be? Uses the same first-in first-out lots. */
  G.unrealised = function (funds, groups, fmv) {
    var R = G.RULES, out = { rows: [], funds: [], buckets: { eqShort: 0, eqLong: 0, slab: 0, othLong: 0 }, unknown: [], asOf: '' };
    funds.forEach(function (f) {
      var key = f.isin || f.name, group = (groups && groups[key]) || G.groupOf(f.cls, f.eq);
      if (!(f.nav > 0) || !f.navDate || !(f.close > 0.0005) || G.problem(f)) return;
      var m = G.matchScheme(f, group, '9999-01-01', '9999-12-31');
      if (!m.lots) return;
      out.asOf = out.asOf < f.navDate ? f.navDate : out.asOf;
      var fr = { key: key, name: f.name, group: group, rows: [], notes: m.notes.slice(), unknown: 0 };
      m.lots.forEach(function (l) {
        if (l.left <= 0.0005) return;
        if (l.opening) { fr.unknown += l.left; return; }
        var cost = l.cost * l.left / l.units, val = l.left * f.nav;
        var r = { buyDate: l.date, sellDate: f.navDate, units: l.left, cost: cost, proceeds: val, gain: val - cost, fund: f.name, key: key };
        G.classify(r, group);
        if (r.grand && fmv && fmv[key] > 0) { var alt = Math.max(cost, Math.min(fmv[key] * l.left, val)); if (alt > cost + 0.005) { r.costBefore = cost; r.cost = alt; r.gain = val - alt; r.grandUsed = true; } r.grand = false; }
        fr.rows.push(r); out.rows.push(r); out.buckets[r.bucket] += r.gain;
      });
      if (fr.unknown > 0) { fr.notes.push('About ' + (Math.round(fr.unknown * 1000) / 1000) + ' units were already held when the statement begins, so their cost is not known and they are left out.'); }
      if (fr.rows.length || fr.unknown) out.funds.push(fr);
    });
    Object.keys(out.buckets).forEach(function (k) { out.buckets[k] = r2(out.buckets[k]); });
    out.tax = G.tax(out.buckets);
    return out;
  };

  /* Which financial years does the statement cover, and how completely. */
  G.years = function (period) {
    if (!period || !period.from || !period.to) return [];
    var a = G.fyOf(period.from), b = G.fyOf(period.to), out = [];
    for (var y = b; y >= a; y--) {
      var fy = G.fy(y);
      out.push({ y: y, label: fy.label, startsLate: period.from > fy.from, endsEarly: period.to < fy.to });
    }
    return out;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = G; else { CAS.gains = G; root.CASGAINS = G; }
})(typeof window !== 'undefined' ? window : globalThis);

/* Capital gains page: reads a detailed CAMS or KFintech statement in the browser and lists the sales of one financial year. */
(function () {
  'use strict';
  var CAS = window.CAS, G = window.CASGAINS;
  var root = document.getElementById('cg-app'); if (!root || !CAS || !G) return;
  var CFG = { pdf: root.getAttribute('data-pdf'), worker: root.getAttribute('data-worker'), lookup: root.getAttribute('data-lookup') };
  var MAX_BYTES = 40 * 1024 * 1024, MAX_PAGES = 400;
  var S = { files: [], res: null, lookup: null, pdfReady: null, busy: false, groups: {}, fy: null, fmv: {}, fmvMsg: '' };
  var nextId = 1, elFiles, elOut;

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function inr(x) { x = Math.round(+x || 0); return (x < 0 ? '\u2212' : '') + '\u20B9' + Math.abs(x).toLocaleString('en-IN'); }
  function units(x) { return (Math.round(x * 1000) / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 }); }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fd(iso) { var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || ''); return m ? +m[3] + ' ' + MON[+m[2] - 1] + ' ' + m[1] : (iso || ''); }
  function $(s, el) { return (el || root).querySelector(s); }
  function msg(t) { var m = $('#cg-msg'); if (m) m.textContent = t || ''; }

  function loadScript(src) { return new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error('Could not load ' + src)); }; document.head.appendChild(s); }); }
  function ensurePdf() {
    if (S.pdfReady) return S.pdfReady;
    S.pdfReady = loadScript(CFG.pdf).then(function () {
      return fetch(CFG.worker).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); }).then(function (b) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(b); }, function () { window.pdfjsLib.GlobalWorkerOptions.workerSrc = CFG.worker; });
    });
    S.pdfReady.catch(function () { S.pdfReady = null; });
    return S.pdfReady;
  }
  function ensureLookup() {
    if (S.lookup || S.lookupTried) return Promise.resolve();
    S.lookupTried = true;
    return fetch(CFG.lookup).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (j) { if (j && j.m && j.c) S.lookup = j; }).catch(function () { S.lookup = null; });
  }
  function codeOf(isin) {
    if (!S.lookup || !isin) return '';
    var key = S.lookup.pre && isin.indexOf(S.lookup.pre) === 0 ? isin.slice(S.lookup.pre.length) : isin;
    var e = S.lookup.m && S.lookup.m[key]; return e ? String(Math.floor(e / 1000)) : '';
  }
  function readFile(f, pw) {
    return ensurePdf().then(function () {
      var task = window.pdfjsLib.getDocument({ data: new Uint8Array(f.buf.slice(0)), password: pw || undefined, isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0 });
      return task.promise.then(function (doc) {
        var n = doc.numPages; if (n > MAX_PAGES) { doc.destroy(); throw new Error('This PDF has ' + n + ' pages, more than the ' + MAX_PAGES + ' we read.'); }
        var lines = [], p = 1, chars = 0;
        function next() {
          if (p > n) { doc.destroy(); return { lines: lines, chars: chars, pages: n }; }
          f.status = 'Reading page ' + p + ' of ' + n; paintFiles();
          return doc.getPage(p).then(function (pg) { return pg.getTextContent(); }).then(function (tc) {
            var items = tc.items.map(function (it) { return { s: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.transform[3]) || it.height || 8 }; });
            items.forEach(function (it) { chars += String(it.s).trim().length; });
            CAS.linesFromItems(items).forEach(function (l) { lines.push(l); });
            p++; return new Promise(function (r) { setTimeout(r, 0); }).then(next);
          });
        }
        return next();
      });
    });
  }

  function build() {
    root.innerHTML =
      '<section class="sect imp-card"><h2>1. Choose your statement</h2>' +
      '<p class="sm">Use a <b>detailed</b> Consolidated Account Statement (CAS) PDF from CAMS or KFintech, from the day you first bought to the date you want. A summary or demat statement does not list the sales, so it cannot be used here.</p>' +
      '<div class="imp-drop" id="cg-drop" tabindex="0" role="button" aria-label="Choose statement PDF files"><b>Drop PDF files here</b> or <span class="imp-link">choose files</span><input type="file" id="cg-file" accept="application/pdf,.pdf" multiple hidden></div>' +
      '<div class="fcf"><label for="cg-pw">PDF password</label><input type="password" id="cg-pw" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="The password you set when you asked for the statement"></div>' +
      '<div id="cg-files" aria-live="polite"></div>' +
      '<p><button type="button" class="btn" id="cg-read">Find my capital gains</button> <button type="button" class="btn ghost" id="cg-clear">Clear everything</button></p>' +
      '<p class="sm" id="cg-msg" role="status"></p><p class="sm" id="cg-ready" role="status">Loading the statement reader\u2026</p></section><div id="cg-out"></div>';
    elFiles = $('#cg-files'); elOut = $('#cg-out');
    var drop = $('#cg-drop'), inp = $('#cg-file');
    drop.addEventListener('click', function () { inp.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    ['dragover', 'dragenter'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('hot'); }); });
    ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('hot'); }); });
    drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer && e.dataTransfer.files); });
    inp.addEventListener('change', function () { addFiles(inp.files); inp.value = ''; });
    $('#cg-read').addEventListener('click', readAll);
    $('#cg-clear').addEventListener('click', clearAll);
    $('#cg-pw').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); readAll(); } });
    elFiles.addEventListener('click', function (e) { var b = e.target.closest('button[data-rm]'); if (!b) return; S.files = S.files.filter(function (f) { return String(f.id) !== b.getAttribute('data-rm'); }); merge(); paintFiles(); paintOut(); });
    elOut.addEventListener('change', function (e) {
      var t = e.target;
      if (t.id === 'cg-fy') { S.fy = +t.value; paintOut(); }
      else if (t.getAttribute('data-grp')) { S.groups[t.getAttribute('data-grp')] = t.value; paintOut(); }
    });
    elOut.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.id === 'cg-csv') doCsv(); else if (b.id === 'cg-fmv') lookupFmv();
    });
  }
  function addFiles(list) {
    if (!list || !list.length) return;
    Array.prototype.forEach.call(list, function (file) {
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { msg('"' + file.name + '" is not a PDF, so it was skipped.'); return; }
      if (file.size > MAX_BYTES) { msg('"' + file.name + '" is larger than 40 MB, so it was skipped.'); return; }
      var f = { id: nextId++, name: file.name, status: 'Waiting', buf: null, res: null, state: 'new' };
      S.files.push(f);
      var fr = new FileReader();
      fr.onload = function () { f.buf = fr.result; f.state = 'ready'; f.status = 'Ready to read'; paintFiles(); };
      fr.onerror = function () { f.state = 'fail'; f.status = 'Could not open this file.'; paintFiles(); };
      fr.readAsArrayBuffer(file);
    });
    paintFiles();
  }
  function paintFiles() {
    if (!elFiles) return;
    elFiles.innerHTML = S.files.map(function (f) { return '<div class="imp-file ' + esc(f.state) + '"><span class="imp-fn">' + esc(f.name) + '</span><span class="imp-fs">' + esc(f.status) + '</span><button type="button" class="btn ghost small" data-rm="' + f.id + '" aria-label="Remove ' + esc(f.name) + '">Remove</button></div>'; }).join('');
  }
  function clearAll() { S.files = []; S.res = null; S.groups = {}; S.fmv = {}; S.fmvMsg = ''; S.fy = null; $('#cg-pw').value = ''; msg('Cleared. Nothing was stored.'); paintFiles(); paintOut(); }

  function merge() {
    var m = { funds: [], securities: [], warnings: [], period: { from: null, to: null }, kinds: [] };
    S.files.forEach(function (f) {
      if (!f.res) return;
      f.res.funds.forEach(function (x) { m.funds.push(x); });
      (f.res.warnings || []).forEach(function (w) { if (m.warnings.indexOf(w) < 0) m.warnings.push(w); });
      var to = f.res.period && f.res.period.to; if (to && (!m.period.to || to > m.period.to)) m.period.to = to;
      var fr = f.res.period && f.res.period.from; if (fr && (!m.period.from || fr < m.period.from)) m.period.from = fr;
      m.kinds.push(f.res.kind);
    });
    if (m.funds.length) CAS.classifyAll(m, S.lookup);
    /* the same scheme can appear in two statements: keep the one with more transactions */
    var seen = {}, keep = [];
    m.funds.forEach(function (f) { var k = (f.isin || f.name) + '|' + f.folio; if (seen[k] != null) { if ((f.txns || []).length > (keep[seen[k]].txns || []).length) keep[seen[k]] = f; } else { seen[k] = keep.length; keep.push(f); } });
    m.funds = keep;
    S.res = m.funds.length ? m : null;
    if (S.res) {
      var ys = G.years(S.res.period);
      if (!ys.some(function (y) { return y.y === S.fy; })) {
        /* open on the newest year that has a sale in it, otherwise the newest year */
        var pick = null;
        var cs = ys.map(function (y) { return G.compute(S.res.funds, y.y, S.groups, S.fmv); });
        for (var i = 0; i < ys.length && pick == null; i++) if (cs[i].rows.length) pick = ys[i].y;
        for (var j = 0; j < ys.length && pick == null; j++) if (cs[j].unknown.length) pick = ys[j].y;
        S.fy = pick != null ? pick : (ys.length ? ys[0].y : null);
      }
    }
  }

  function readAll() {
    if (S.busy) return;
    var todo = S.files.filter(function (f) { return f.state !== 'done' && f.buf; });
    if (!S.files.length) { msg('Choose a statement PDF first.'); return; }
    if (!todo.length) { msg('Nothing new to read.'); return; }
    S.busy = true; msg('Reading. This stays on your device.'); $('#cg-read').disabled = true;
    var pw = $('#cg-pw').value;
    ensureLookup().then(function () {
      return todo.reduce(function (chain, f) {
        return chain.then(function () {
          f.status = 'Opening'; f.state = 'busy'; paintFiles();
          return readFile(f, pw).then(function (r) {
            if (r.chars < 60) { f.state = 'fail'; f.status = 'No readable text. This looks like a scanned image. Download the original PDF from CAMS or KFintech.'; return; }
            var res = CAS.parse(r.lines); f.res = res;
            var withTx = res.funds.filter(function (x) { return x.txns && x.txns.length; }).length;
            if (!res.funds.length) { f.state = 'fail'; f.status = 'Read ' + r.pages + ' pages but found no mutual funds. ' + (res.kind === 'demat' ? 'This is a demat statement. It lists holdings, not mutual fund sales.' : (res.warnings[0] || 'This layout is not recognised yet.')); f.res = null; return; }
            if (!withTx) { f.state = 'fail'; f.status = 'This is a summary statement. It shows what you hold, not what you sold. Ask for a detailed statement.'; f.res = null; return; }
            f.state = 'done'; f.status = 'Found ' + res.funds.length + ' fund' + (res.funds.length === 1 ? '' : 's') + ' in ' + r.pages + ' pages';
          }).catch(function (e) {
            if (e && e.name === 'PasswordException') { f.state = 'pw'; f.status = e.code === 2 ? 'Wrong password. Check it and press the button again.' : 'This PDF needs its password. Type it above and press the button again.'; }
            else { f.state = 'fail'; f.status = 'Could not read this file: ' + (e && e.message ? e.message : 'unknown problem'); }
          }).then(paintFiles);
        });
      }, Promise.resolve());
    }).then(function () {
      S.busy = false; $('#cg-read').disabled = false; merge(); paintFiles(); paintOut();
      if (S.res) { $('#cg-pw').value = ''; msg('Done. Check the table against your statement before you rely on any figure.'); if (elOut.scrollIntoView) elOut.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      else msg('No sales could be read yet. See the notes next to each file.');
    });
  }

  /* ---------- output ---------- */
  var GN = { equity: 'Equity oriented', debt: 'Debt oriented', other: 'Other (gold, international, mixed)' };
  var BN = { eqShort: ['Equity funds, short term', '20%'], eqLong: ['Equity funds, long term', '12.5% above \u20B91,25,000'], othLong: ['Other funds, long term', '12.5%'], slab: ['Debt and other funds, short term', 'your slab rate'] };
  function grpSel(f) {
    return '<select data-grp="' + esc(f.key) + '" aria-label="Tax type of ' + esc(f.name) + '">' + ['equity', 'debt', 'other'].map(function (g) { return '<option value="' + g + '"' + (g === f.group ? ' selected' : '') + '>' + GN[g] + '</option>'; }).join('') + '</select>';
  }
  function ctx() {
    var C = S.cache = G.compute(S.res.funds, S.fy, S.groups, S.fmv);
    return C;
  }
  function paintOut() {
    if (!elOut) return;
    if (!S.res) { elOut.innerHTML = ''; return; }
    var ys = G.years(S.res.period), C = ctx(), T = C.tax, cur = ys.filter(function (y) { return y.y === S.fy; })[0] || {};
    var h = '<section class="sect imp-card"><h2>2. Your capital gains</h2>';
    h += '<div class="fcf"><label for="cg-fy">Financial year</label><select id="cg-fy">' + ys.map(function (y) { return '<option value="' + y.y + '"' + (y.y === S.fy ? ' selected' : '') + '>' + y.label + (y.endsEarly ? ' (so far)' : '') + '</option>'; }).join('') + '</select><div class="hint">Statement covers ' + fd(S.res.period.from) + ' to ' + fd(S.res.period.to) + '. A financial year runs from 1 April to 31 March.</div></div>';
    if (cur.startsLate) h += '<p class="warnbox"><b>The statement starts after this year began</b> (' + fd(S.res.period.from) + '), so sales earlier in the year are missing.</p>';
    if (cur.endsEarly) h += '<p class="warnbox"><b>The year is not complete in this statement.</b> It ends on ' + fd(S.res.period.to) + ', so these are the gains so far.</p>';
    if (S.res.funds.some(function (f) { return f.open > 0.0005; })) h += '<p class="warnbox"><b>Some funds were already held when the statement begins.</b> Sales of those older units have no known cost and are listed separately, not added to the totals. For a full picture ask for a statement from your first purchase.</p>';
    var warns = (S.res.warnings || []).filter(function (w) { return /came after the closing balance|units do not add up/i.test(w); });
    if (warns.length) h += '<p class="warnbox"><b>Check these before you rely on any figure.</b><br>' + warns.map(esc).join('<br>') + '</p>';
    if (!C.rows.length && !C.unknown.length) {
      h += '<p>No sales or switches out in ' + esc(C.fy.label) + ' in this statement.</p>';
      C.funds.filter(function (f) { return f.blocked; }).forEach(function (f) { h += '<p class="warnbox"><b>' + esc(f.name) + '.</b> ' + esc(f.notes[0]) + '</p>'; });
    }
    else {
      h += '<div class="cg-tw"><table class="imp-table cg-table"><caption class="sr">Sales in ' + esc(C.fy.label) + ', matched first in first out</caption><thead><tr><th>Fund</th><th>Bought</th><th>Sold</th><th class="n">Units</th><th class="n">Cost</th><th class="n">Sale value</th><th class="n">Gain or loss</th><th>Term</th></tr></thead><tbody>';
      C.funds.forEach(function (f) {
        h += '<tr class="cg-fh"><td colspan="8"><b>' + esc(f.name) + '</b> ' + (f.blocked ? '' : '<span class="sm">Tax type:</span> ' + grpSel(f)) + (f.notes.length ? '<div class="sm">' + f.notes.map(esc).join('<br>') + '</div>' : '') + '</td></tr>';
        f.rows.forEach(function (r) {
          h += '<tr><td class="sm">' + (r.grandUsed ? 'Cost uses the 31 Jan 2018 price' : '') + '</td><td>' + fd(r.buyDate) + '</td><td>' + fd(r.sellDate) + '</td><td class="n">' + units(r.units) + '</td><td class="n">' + inr(r.cost) + '</td><td class="n">' + inr(r.proceeds) + '</td><td class="n ' + (r.gain < 0 ? 'neg' : '') + '">' + inr(r.gain) + '</td><td>' + (r.slabOnly ? 'Slab rate' : (r.long ? 'Long term' : 'Short term')) + '</td></tr>';
        });
        f.unknown.forEach(function (u) { h += '<tr class="cg-unk"><td class="sm">Cost not known</td><td>Before the statement</td><td>' + fd(u.date) + '</td><td class="n">' + units(u.units) + '</td><td class="n">\u2013</td><td class="n">' + inr(u.proceeds) + '</td><td class="n">\u2013</td><td>Not counted</td></tr>'; });
      });
      h += '</tbody></table></div>';
    }
    /* totals */
    var B = C.buckets;
    h += '<h3>Totals for ' + esc(C.fy.label) + '</h3><div class="cg-tw"><table class="imp-table cg-sum"><thead><tr><th>Kind of gain</th><th>Rate that applies</th><th class="n">Gain or loss</th></tr></thead><tbody>';
    ['eqShort', 'eqLong', 'othLong', 'slab'].forEach(function (k) { h += '<tr><td>' + BN[k][0] + '</td><td>' + BN[k][1] + '</td><td class="n ' + (B[k] < 0 ? 'neg' : '') + '">' + inr(B[k]) + '</td></tr>'; });
    h += '</tbody></table></div>';
    h += '<div class="cg-est"><div><span class="k">Rough tax on these gains</span><span class="v">' + inr(T.total) + '</span><span class="s">plus 4% cess and any surcharge, before any slab tax</span></div>' +
      '<div><span class="k">Equity long term gains still inside the \u20B91,25,000 yearly limit</span><span class="v">' + inr(T.exemptLeft) + '</span><span class="s">this limit does not carry over to next year</span></div>' +
      '<div><span class="k">Added to your income, taxed at your slab</span><span class="v">' + inr(T.slabIncome) + '</span><span class="s">your CA works out the tax from your slab</span></div>' +
      (T.carry.short + T.carry.long > 0.5 ? '<div><span class="k">Loss left over</span><span class="v">' + inr(T.carry.short + T.carry.long) + '</span><span class="s">can be carried forward for 8 years if the return is filed on time</span></div>' : '') + '</div>';
    h += '<p class="sm">How the estimate is made: losses are first netted within the year. A short term loss is set against short term gains and then long term gains. A long term loss is set against long term gains only. Which gain a loss is set against is a choice that can change the tax, so your CA may arrange it differently. Exit load, STT, indexation and your other income are not included.</p>';
    /* grandfathering lookup */
    var needFmv = C.rows.some(function (r) { return r.buyDate < G.RULES.grand && r.bucket === 'eqLong'; });
    if (needFmv || Object.keys(S.fmv).length) {
      h += '<p class="warnbox"><b>Units bought before 1 Feb 2018.</b> For long term equity fund gains the cost can be taken as the higher of what you paid and the lower of the 31 Jan 2018 price and the sale value. ' + (Object.keys(S.fmv).length ? 'Prices for 31 Jan 2018 have been applied where found.' : 'The 31 Jan 2018 price is not in the statement.') + ' <button type="button" class="btn ghost small" id="cg-fmv">Look up the 31 Jan 2018 prices</button> <span class="sm" id="cg-fmvmsg">' + esc(S.fmvMsg) + '</span><br><span class="sm">This one step needs the internet. Only the fund codes are sent to the public price service mfapi.in, never your statement.</span></p>';
    }
    h += '<p><button type="button" class="btn" id="cg-csv">Download the table (CSV)</button> <span class="sm" id="cg-dl"></span></p></section>';
    /* unrealised */
    var U = G.unrealised(S.res.funds, S.groups, S.fmv);
    if (U.rows.length) {
      var UT = U.tax;
      h += '<section class="sect imp-card"><h2>3. If you sold everything you hold now</h2><p class="sm">This uses the price printed on the statement (' + fd(U.asOf) + ') and the same first in first out matching. It is only an illustration for planning, you are not being asked to sell anything. Selling is a decision for you and your adviser.</p>';
      h += '<div class="cg-tw"><table class="imp-table cg-sum"><thead><tr><th>Kind of gain</th><th class="n">Gain on paper</th></tr></thead><tbody>';
      ['eqShort', 'eqLong', 'othLong', 'slab'].forEach(function (k) { h += '<tr><td>' + BN[k][0] + '</td><td class="n ' + (U.buckets[k] < 0 ? 'neg' : '') + '">' + inr(U.buckets[k]) + '</td></tr>'; });
      h += '</tbody></table></div><p class="sm">Rough tax if all of it were taken in one year: ' + inr(UT.total) + ' plus cess, and ' + inr(UT.slabIncome) + ' added to income at your slab. Equity long term gains up to \u20B91,25,000 a year are not taxed, and some people spread gains over several years for that reason. Whether that is right for you depends on your whole tax position, so ask your CA.</p></section>';
    }
    elOut.innerHTML = h;
  }

  /* ---------- 31 Jan 2018 prices ---------- */
  function lookupFmv() {
    var keys = {}, list = [];
    S.res.funds.forEach(function (f) { var k = f.isin || f.name; var g = S.groups[k] || G.groupOf(f.cls, f.eq); if (g === 'equity' && !keys[k]) { keys[k] = 1; var c = codeOf(f.isin); if (c) list.push({ key: k, code: c }); } });
    var el = $('#cg-fmvmsg'), btn = $('#cg-fmv');
    if (!list.length) { S.fmvMsg = 'No fund codes were found for these funds, so the price cannot be looked up.'; if (el) el.textContent = S.fmvMsg; return; }
    if (btn) btn.disabled = true; var done = 0, found = 0;
    S.fmvMsg = 'Looking up\u2026'; if (el) el.textContent = S.fmvMsg;
    list.reduce(function (chain, it) {
      return chain.then(function () {
        var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
        return fetch('https://api.mfapi.in/mf/' + encodeURIComponent(it.code), ctl ? { signal: ctl.signal } : undefined).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (j) {
          clearTimeout(to);
          var best = null, bd = '';
          (j && j.data || []).forEach(function (d) { var m = /^(\d\d)-(\d\d)-(\d{4})$/.exec(d.date || ''); if (!m) return; var iso = m[3] + '-' + m[2] + '-' + m[1]; if (iso <= '2018-01-31' && iso >= '2018-01-20' && iso > bd && +d.nav > 0) { bd = iso; best = +d.nav; } });
          if (best) { S.fmv[it.key] = best; found++; }
        }).catch(function () { clearTimeout(to); }).then(function () { done++; });
      });
    }, Promise.resolve()).then(function () {
      S.fmvMsg = found ? ('Found ' + found + ' of ' + list.length + '. Funds that did not exist on that date keep their real cost.') : 'No price could be fetched. Check your internet and try again.';
      paintOut();
    });
  }

  /* ---------- download ---------- */
  function csvCell(v) { var s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function doCsv() {
    var C = S.cache; if (!C) return;
    var lines = [['Fund', 'Tax type', 'Bought', 'Sold', 'Units', 'Cost', 'Sale value', 'Gain or loss', 'Term', 'Note']];
    C.funds.forEach(function (f) {
      f.rows.forEach(function (r) { lines.push([f.name, GN[f.group], r.buyDate, r.sellDate, units(r.units).replace(/,/g, ''), r.cost.toFixed(2), r.proceeds.toFixed(2), r.gain.toFixed(2), r.slabOnly ? 'Slab rate' : (r.long ? 'Long term' : 'Short term'), r.grandUsed ? 'Cost uses 31 Jan 2018 price' : '']); });
      f.unknown.forEach(function (u) { lines.push([f.name, GN[f.group], 'Before statement', u.date, String(u.units), '', u.proceeds.toFixed(2), '', 'Not counted', 'Cost not known']); });
    });
    lines.push([]); lines.push(['Educational estimate only. Not tax advice. Check with a chartered accountant.']);
    var blob = new Blob(['\uFEFF' + lines.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'capital-gains-' + C.fy.label + '.csv'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    var m = $('#cg-dl'); if (m) m.textContent = 'Made in your browser. Nothing was sent anywhere.';
  }

  build();
  var rd = $('#cg-ready');
  ensureLookup().then(ensurePdf).then(function () { if (rd) rd.textContent = 'Ready. You can switch off your internet now and the statement will still be read here.'; }, function () { if (rd) rd.textContent = 'The statement reader could not be loaded. Check your connection and reload the page.'; });
})();
