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

/* Writes a plain .xlsx file in the browser (no library). Cells hold values only, never formulas, so nothing a statement contains
   can run as a formula. A workbook is a zip of small XML files; this stores them uncompressed, which every spreadsheet app opens. */
(function (root) {
  'use strict';
  var X = {};
  var crcTable = (function () { var t = [], c, n, k; for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { var c = 0xFFFFFFFF, i; for (i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function utf8(s) { if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s); var b = unescape(encodeURIComponent(s)), a = new Uint8Array(b.length), i; for (i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function u16(n) { return [n & 255, (n >>> 8) & 255]; }
  function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
  /* files: [{name, data(Uint8Array)}] */
  X.zip = function (files) {
    var out = [], central = [], offset = 0, now = new Date(), dt = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(), tm = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    function push(arr) { out.push(arr instanceof Uint8Array ? arr : new Uint8Array(arr)); offset += (arr.length); }
    files.forEach(function (f) {
      var name = utf8(f.name), data = f.data, crc = crc32(data), start = offset;
      push([0x50, 0x4B, 3, 4].concat(u16(20), u16(0x0800), u16(0), u16(tm), u16(dt), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0)));
      push(name); push(data);
      central.push({ name: name, crc: crc, size: data.length, off: start });
    });
    var cdStart = offset;
    central.forEach(function (c) {
      push([0x50, 0x4B, 1, 2].concat(u16(20), u16(20), u16(0x0800), u16(0), u16(tm), u16(dt), u32(c.crc), u32(c.size), u32(c.size), u16(c.name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.off)));
      push(c.name);
    });
    var cdSize = offset - cdStart;
    push([0x50, 0x4B, 5, 6].concat(u16(0), u16(0), u16(central.length), u16(central.length), u32(cdSize), u32(cdStart), u16(0)));
    var total = 0, i; out.forEach(function (a) { total += a.length; });
    var res = new Uint8Array(total), p = 0; out.forEach(function (a) { res.set(a, p); p += a.length; });
    return res;
  };
  function esc(s) { return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function colName(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function serial(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso); if (!m) return null; return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000); }
  /* styles: 0 normal, 1 date, 2 bold header, 3 wrap text, 4 yellow (needs input), 5 money, 6 units, 7 bold */
  var STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="3"><numFmt numFmtId="164" formatCode="dd\\-mmm\\-yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00"/><numFmt numFmtId="166" formatCode="#,##0.000"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2EFDA"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="10"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="164" fontId="0" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>' +
    '<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  /* sheet: {name, widths:[..], rows:[[cell,...]]}; cell: value | {v, s, d(date iso)} */
  function sheetXml(sh) {
    var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">' + (sh.freeze ? '<pane ySplit="' + sh.freeze + '" topLeftCell="A' + (sh.freeze + 1) + '" activePane="bottomLeft" state="frozen"/>' : '') + '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>';
    if (sh.widths) { x += '<cols>'; sh.widths.forEach(function (w, i) { x += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }); x += '</cols>'; }
    x += '<sheetData>';
    sh.rows.forEach(function (row, r) {
      x += '<row r="' + (r + 1) + '">';
      row.forEach(function (cell, c) {
        if (cell == null || cell === '') return;
        var ref = colName(c) + (r + 1), v = cell, s = 0, d = null;
        if (typeof cell === 'object') { v = cell.v; s = cell.s || 0; d = cell.d; }
        if (d) { var n = serial(d); if (n != null) { x += '<c r="' + ref + '" s="' + (s || 1) + '"><v>' + n + '</v></c>'; return; } v = d; }
        if (typeof v === 'number' && isFinite(v)) x += '<c r="' + ref + '" s="' + s + '"><v>' + v + '</v></c>';
        else if (v !== '' && v != null) x += '<c r="' + ref + '" s="' + s + '" t="inlineStr"><is><t xml:space="preserve">' + esc(String(v).slice(0, 32000)) + '</t></is></c>';
      });
      x += '</row>';
    });
    return x + '</sheetData></worksheet>';
  }
  X.workbook = function (sheets) {
    var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
    var wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
    var files = [];
    sheets.forEach(function (sh, i) {
      var n = i + 1;
      ct += '<Override PartName="/xl/worksheets/sheet' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      wb += '<sheet name="' + esc(sh.name.slice(0, 31)) + '" sheetId="' + n + '" r:id="rId' + n + '"/>';
      rels += '<Relationship Id="rId' + n + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + n + '.xml"/>';
      files.push({ name: 'xl/worksheets/sheet' + n + '.xml', data: utf8(sheetXml(sh)) });
    });
    var sid = sheets.length + 1;
    rels += '<Relationship Id="rId' + sid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    wb += '</sheets></workbook>'; ct += '</Types>';
    files.unshift({ name: 'xl/_rels/workbook.xml.rels', data: utf8(rels) });
    files.unshift({ name: 'xl/workbook.xml', data: utf8(wb) });
    files.unshift({ name: 'xl/styles.xml', data: utf8(STYLES) });
    files.unshift({ name: '_rels/.rels', data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') });
    files.unshift({ name: '[Content_Types].xml', data: utf8(ct) });
    return X.zip(files);
  };
  /* CSV that cannot run as a formula when opened in a spreadsheet */
  X.csv = function (rows) {
    return rows.map(function (r) {
      return r.map(function (v) {
        if (v == null) return '';
        var s = String(v);
        if (/^[=+\-@\t\r]/.test(s) && isNaN(Number(s))) s = "'" + s;
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n');
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = X; else root.CASXLSX = X;
})(typeof window !== 'undefined' ? window : globalThis);

/* "Import your holdings" page. Everything happens in this browser tab: the PDF is read here, nothing is uploaded. */
(function () {
  'use strict';
  var CAS = window.CAS, XL = window.CASXLSX;
  var root = document.getElementById('imp-app'); if (!root || !CAS) return;
  var CFG = { pdf: root.getAttribute('data-pdf'), worker: root.getAttribute('data-worker'), lookup: root.getAttribute('data-lookup') };
  var MAX_PAGES = 600, MAX_BYTES = 40 * 1024 * 1024;
  var BUCKETS = ['Retirement Equity', 'Retirement Debt', 'Inheritance'];
  var CLS_ORDER = ['EQ', 'INTL', 'HYB', 'DEBT', 'LIQ', 'ARB', 'GOLD', 'OTH'];
  var S = { files: [], rows: [], inc: {}, lookup: null, asof: '', pdfReady: null, busy: false, onlyCheck: false, bucketEq: BUCKETS[0], bucketDebt: BUCKETS[1], edits: {}, res: null };

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function inr(x) { x = Math.round(+x || 0); return '\u20B9' + x.toLocaleString('en-IN'); }
  function words(x) { x = +x || 0; if (x >= 1e7) return '\u20B9' + (x / 1e7).toFixed(2) + ' crore'; if (x >= 1e5) return '\u20B9' + (x / 1e5).toFixed(2) + ' lakh'; return inr(x); }
  function pct(x) { return (Math.round(x * 10) / 10) + '%'; }
  function xp(r) { var v = Math.round(r * 1000) / 10; return (v < 0 ? '\u2212' : '') + Math.abs(v).toFixed(1) + '%'; }
  var XIRR_HOW = '<details class="imp-xh"><summary>How this is worked out</summary><p>XIRR is the yearly rate that makes every purchase, SIP, switch and withdrawal in your statement, on its actual date, add up to what the funds are worth today. Dividends paid out count as money back. Dividends that were reinvested are not new money, so they are left out.</p>' +
    '<p>Only funds whose whole history is in the statement are used. A fund you already held before the statement starts is left out, because the statement does not say what it was worth on its first date. A detailed statement from the very beginning (choose the earliest date) includes them.</p>' +
    '<p>It uses the amounts printed in the statement. It shows what happened in the past, after fund costs. It leaves out your own tax and any exit load on units you still hold. It is not a forecast, and it is not a reason to buy or sell any fund. For advice about your own situation, speak to a SEBI-registered investment adviser.</p></details>';
  function xirrCell(x) {
    if (!x) return '<td class="num">\u2013</td>';
    if (x.rate != null) return '<td class="num"' + (x.msg ? ' title="' + esc(x.msg) + '"' : '') + '>' + xp(x.rate) + (x.state === 'short' ? '*' : '') + '</td>';
    return '<td class="num imp-na" title="' + esc(x.msg || '') + '">\u2013</td>';
  }
  function xirrBadge(R, t) {
    var P = R.portfolio, h;
    if (P.rate != null) {
      var cov = t.total > 0 ? Math.round(P.covered / t.total * 100) : 0;
      h = '<div class="imp-xirr" role="note"><div class="k">Your XIRR</div><div class="v">' + xp(P.rate) + ' <span>a year</span></div>' +
          '<div class="s">Worked out from ' + words(P.invested) + ' put in over ' + (P.years >= 1 ? P.years.toFixed(1) + ' years' : Math.round(P.years * 12) + ' months') + ', across ' + P.n + ' fund' + (P.n === 1 ? '' : 's') + ' whose full history is in the statement. That is <b>' + cov + '%</b> of the value of your holdings.</div>' + XIRR_HOW + '</div>';
    } else {
      var st = {}, k; Object.keys(R.byId).forEach(function (id) { st[R.byId[id].state] = (st[R.byId[id].state] || 0) + 1; });
      var why = P.reason === 'short' ? 'The history in this statement is under six months, which is too short for a yearly rate to mean much.' :
        st.partial ? 'The funds in this statement were already held when it begins, and a statement does not say what they were worth then. Ask for a detailed statement from the earliest date to see your XIRR.' :
        st.none && !st.ok && !st.short ? 'A summary or demat statement has no purchase dates. A detailed statement from CAMS or KFintech, from the earliest date, would show it.' :
        'A rate could not be worked out from this statement.';
      h = '<div class="imp-xirr off" role="note"><div class="k">XIRR not available</div><div class="s">' + why + '</div>' + XIRR_HOW + '</div>';
    }
    return h;
  }
  function $(sel, el) { return (el || root).querySelector(sel); }
  function fmtDate(iso) { if (!iso) return ''; var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso); if (!m) return iso; return +m[3] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + m[1]; }

  /* ---------- loading pdf.js and the category list only when needed ---------- */
  function loadScript(src) { return new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error('Could not load ' + src)); }; document.head.appendChild(s); }); }
  /* Everything the page needs is fetched as soon as the page opens and kept in memory, so the statement can be read with the internet switched off. */
  function ensurePdf() {
    if (S.pdfReady) return S.pdfReady;
    S.pdfReady = loadScript(CFG.pdf).then(function () {
      return fetch(CFG.worker).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); }).then(function (b) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(b);   // worker held in memory, no later request
      }, function () { window.pdfjsLib.GlobalWorkerOptions.workerSrc = CFG.worker; });
    });
    S.pdfReady.catch(function () { S.pdfReady = null; });   // allow a retry if the first try failed
    return S.pdfReady;
  }
  function ensureLookup() {
    if (S.lookup || S.lookupTried) return Promise.resolve();
    S.lookupTried = true;
    return fetch(CFG.lookup).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) { if (j && j.m && j.c) { S.lookup = j; S.asof = j.asof || ''; } }).catch(function () { S.lookup = null; });
  }

  /* ---------- read one file ---------- */
  function readFile(f, password) {
    return ensurePdf().then(function () {
      var data = new Uint8Array(f.buf.slice(0));
      var task = window.pdfjsLib.getDocument({ data: data, password: password || undefined, isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0 });
      return task.promise.then(function (doc) {
        var n = doc.numPages; if (n > MAX_PAGES) { doc.destroy(); throw new Error('This PDF has ' + n + ' pages, which is more than the ' + MAX_PAGES + ' we read.'); }
        var lines = [], p = 1, chars = 0;
        function next() {
          if (p > n) { doc.destroy(); return { lines: lines, chars: chars, pages: n }; }
          f.status = 'Reading page ' + p + ' of ' + n; paintFiles();
          return doc.getPage(p).then(function (page) { return page.getTextContent(); }).then(function (tc) {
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

  /* ---------- combine, classify, flag duplicates ---------- */
  function rebuild() {
    var merged = { funds: [], securities: [], warnings: [], period: { from: null, to: null }, kind: '', source: '' }, kinds = [];
    S.files.forEach(function (f) {
      if (!f.res) return;
      kinds.push((f.res.source ? f.res.source + ' ' : '') + ({ 'mf-detailed': 'detailed statement', 'mf-summary': 'summary statement', demat: 'demat statement', unknown: 'statement' })[f.res.kind]);
      f.res.funds.forEach(function (x) { x._file = f.id; merged.funds.push(x); });
      f.res.securities.forEach(function (x) { x._file = f.id; merged.securities.push(x); });
      f.res.warnings.forEach(function (w) { if (merged.warnings.indexOf(w) < 0) merged.warnings.push(w); });
      var to = f.res.period && f.res.period.to; if (to && (!merged.period.to || to > merged.period.to)) merged.period.to = to;
      var fr = f.res.period && f.res.period.from; if (fr && (!merged.period.from || fr < merged.period.from)) merged.period.from = fr;
    });
    merged.kinds = kinds;
    CAS.classifyAll(merged, S.lookup);
    var rows = CAS.holdings(merged);
    /* the same holding can sit in two statements (a fund house statement and the demat one list the same folio) */
    rows.forEach(function (r, i) { r.id = i; r._key = (r.isin || r.name) + '|' + r.account + '|' + r.qty; });
    var byIsin = {};
    rows.forEach(function (r) { if (r.isin) (byIsin[r.isin] = byIsin[r.isin] || []).push(r); });
    Object.keys(byIsin).forEach(function (k) {
      var g = byIsin[k]; if (g.length < 2) return;
      for (var i = 0; i < g.length; i++) for (var j = i + 1; j < g.length; j++) {
        var a = g[i], b = g[j];
        if (Math.abs(a.qty - b.qty) > 0.0051 || !(a.value > 0)) continue;
        if (a.kind === 'fund' && b.kind === 'fund' && a.fileId === b.fileId) continue;      /* two folios in one statement are two holdings */
        var drop = (a.kind === 'security' && b.kind === 'fund') ? a : (b.kind === 'security' && a.kind === 'fund') ? b : (a.hasTxns ? b : a);
        if (!drop._dup) { drop._dup = true; drop.flags.push('The same units of this fund appear twice (in two statements, or in two sections). This copy is left out so it is not counted twice. Tick it to include it.'); }
      }
    });
    S.excl = S.excl || {}; S.seen = S.seen || {};
    rows.forEach(function (r) {
      if (r._dup && !S.seen[r._key]) S.excl[r._key] = true;
      S.seen[r._key] = true;
      S.inc[r.id] = !S.excl[r._key];
      var ed = S.edits[r._key];
      if (ed) { if (ed.cls) r.cls = ed.cls; if (ed.eq != null) r.eq = ed.eq; if (ed.buyDate) r.buyDate = ed.buyDate; if (ed.costInput) r.costInput = ed.costInput; }
    });
    S.rows = rows; S.res = merged;
  }

  /* ---------- the page ---------- */
  var elDrop, elFiles, elOut;
  function build() {
    root.innerHTML =
      '<div class="imp-steps" aria-hidden="true"><span class="on">1. Choose statement</span><span>2. Check the table</span><span>3. Use it</span></div>' +
      '<section class="sect imp-card" id="imp-s1"><h2>1. Choose your statement</h2>' +
      '<p class="sm">Use a <b>Consolidated Account Statement (CAS)</b> PDF from CAMS or KFintech (mutual funds), or from NSDL or CDSL (shares and demat holdings). You can add more than one. Detailed statements give the purchase history, summary and demat statements give holdings only.</p>' +
      '<div class="imp-drop" id="imp-drop" tabindex="0" role="button" aria-label="Choose statement PDF files"><b>Drop PDF files here</b> or <span class="imp-link">choose files</span><input type="file" id="imp-file" accept="application/pdf,.pdf" multiple hidden></div>' +
      '<div class="fcf"><label for="imp-pw">PDF password</label><input type="password" id="imp-pw" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Usually your PAN in capitals"><div class="hint">CAMS and KFintech use the password you chose when you asked for the statement. NSDL and CDSL usually use your PAN in capitals. The password is used here and is not saved or sent anywhere.</div></div>' +
      '<div id="imp-files" aria-live="polite"></div>' +
      '<p><button type="button" class="btn" id="imp-read">Read the statement</button> <button type="button" class="btn ghost" id="imp-clear">Clear everything</button></p>' +
      '<p class="sm" id="imp-msg" role="status"></p><p class="sm" id="imp-ready" role="status">Loading the statement reader…</p></section>' +
      '<div id="imp-out"></div>';
    elDrop = $('#imp-drop'); elFiles = $('#imp-files'); elOut = $('#imp-out');
    var inp = $('#imp-file');
    elDrop.addEventListener('click', function () { inp.click(); });
    elDrop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    ['dragover', 'dragenter'].forEach(function (t) { elDrop.addEventListener(t, function (e) { e.preventDefault(); elDrop.classList.add('hot'); }); });
    ['dragleave', 'drop'].forEach(function (t) { elDrop.addEventListener(t, function (e) { e.preventDefault(); elDrop.classList.remove('hot'); }); });
    elDrop.addEventListener('drop', function (e) { addFiles(e.dataTransfer && e.dataTransfer.files); });
    inp.addEventListener('change', function () { addFiles(inp.files); inp.value = ''; });
    $('#imp-read').addEventListener('click', readAll);
    $('#imp-clear').addEventListener('click', clearAll);
    $('#imp-pw').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); readAll(); } });
    elFiles.addEventListener('click', function (e) { var b = e.target.closest('button[data-rm]'); if (!b) return; S.files = S.files.filter(function (f) { return String(f.id) !== b.getAttribute('data-rm'); }); rebuild(); paintFiles(); paintOut(); });
  }
  var nextId = 1;
  function addFiles(list) {
    if (!list || !list.length) return;
    Array.prototype.forEach.call(list, function (file) {
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { msg('"' + file.name + '" is not a PDF, so it was skipped.'); return; }
      if (file.size > MAX_BYTES) { msg('"' + file.name + '" is larger than 40 MB, so it was skipped.'); return; }
      var f = { id: nextId++, name: file.name, size: file.size, status: 'Waiting', buf: null, res: null, state: 'new' };
      S.files.push(f);
      var fr = new FileReader();
      fr.onload = function () { f.buf = fr.result; f.state = 'ready'; f.status = 'Ready to read'; paintFiles(); };
      fr.onerror = function () { f.state = 'fail'; f.status = 'Could not open this file.'; paintFiles(); };
      fr.readAsArrayBuffer(file);
    });
    paintFiles();
  }
  function msg(t) { var m = $('#imp-msg'); if (m) m.textContent = t || ''; }
  function paintFiles() {
    if (!elFiles) return;
    elFiles.innerHTML = S.files.map(function (f) {
      return '<div class="imp-file ' + esc(f.state) + '"><span class="imp-fn">' + esc(f.name) + '</span><span class="imp-fs">' + esc(f.status) + '</span><button type="button" class="btn ghost small" data-rm="' + f.id + '" aria-label="Remove ' + esc(f.name) + '">Remove</button></div>';
    }).join('');
  }
  function clearAll() {
    S.files = []; S.rows = []; S.inc = {}; S.excl = {}; S.seen = {}; S.edits = {}; S.res = null; $('#imp-pw').value = ''; msg('Cleared. Nothing was stored.'); paintFiles(); paintOut();
  }

  function readAll() {
    if (S.busy) return;
    var todo = S.files.filter(function (f) { return f.state !== 'done' && f.buf; });
    if (!S.files.length) { msg('Choose a statement PDF first.'); return; }
    if (!todo.length) { msg('Nothing new to read.'); return; }
    S.busy = true; msg('Reading. This stays on your device.'); $('#imp-read').disabled = true;
    var pw = $('#imp-pw').value;
    ensureLookup().then(function () {
      return todo.reduce(function (chain, f) {
        return chain.then(function () {
          f.status = 'Opening'; f.state = 'busy'; paintFiles();
          return readFile(f, pw).then(function (r) {
            if (r.chars < 60) { f.state = 'fail'; f.status = 'No readable text. This looks like a scanned image. Download the original PDF from CAMS, KFintech, NSDL or CDSL.'; return; }
            var res = CAS.parse(r.lines);
            f.res = res; f.lines = null;
            var n = res.funds.length + res.securities.length;
            if (!n) { f.state = 'fail'; f.status = 'Read ' + r.pages + ' pages but found no holdings. ' + (res.warnings[0] || 'This layout is not recognised yet.'); return; }
            f.state = 'done'; f.status = 'Found ' + n + ' holding' + (n === 1 ? '' : 's') + ' in ' + r.pages + ' pages';
          }).catch(function (e) {
            if (e && e.name === 'PasswordException') { f.state = 'pw'; f.status = e.code === 2 ? 'Wrong password. Check it and press Read again.' : 'This PDF needs its password. Type it above and press Read again.'; }
            else { f.state = 'fail'; f.status = 'Could not read this file: ' + (e && e.message ? e.message : 'unknown problem'); }
          }).then(paintFiles);
        });
      }, Promise.resolve());
    }).then(function () {
      S.busy = false; $('#imp-read').disabled = false; rebuild(); paintFiles(); paintOut();
      var ok = S.files.some(function (f) { return f.state === 'done'; });
      if (ok) { $('#imp-pw').value = ''; msg('Done. Check the table below against your statement.'); var o = $('#imp-out'); if (o && o.scrollIntoView) o.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      else msg('No holdings could be read yet. See the notes next to each file.');
    });
  }

  /* ---------- output ---------- */
  var COLORS = { EQ: 'var(--g, #1f7a52)', INTL: '#2f6fd6', HYB: '#8a6bbf', DEBT: '#c98a1b', LIQ: '#7a9a8a', ARB: '#b0b0b0', GOLD: '#d4af37', OTH: '#8c8c8c' };
  function selCls(r) { return '<select data-f="cls" data-id="' + r.id + '" aria-label="Asset class of ' + esc(r.name) + '">' + CLS_ORDER.map(function (c) { return '<option value="' + c + '"' + (c === r.cls ? ' selected' : '') + '>' + esc(CAS.CLASSES[c]) + '</option>'; }).join('') + '</select>'; }
  function paintOut() {
    if (!elOut) return;
    if (!S.rows.length) { elOut.innerHTML = ''; return; }
    var t = CAS.totals(S.rows, S.inc), res = S.res, nflag = 0;
    S.rows.forEach(function (r) { if (r.flags.length) nflag++; });
    S.ret = CAS.returns(S.rows, S.inc, res.period.to);
    var h = '<section class="sect imp-card" id="imp-s2"><h2>2. Check what we found</h2>' + xirrBadge(S.ret, t);
    h += '<p class="sm">' + esc(res.kinds.join(' and ')) + (res.period.to ? ', as on <b>' + esc(fmtDate(res.period.to)) + '</b>' : '') + '. ' + S.rows.length + ' holdings, <b>' + words(t.total) + '</b> in total for the rows ticked. ' +
         (S.lookup ? 'Asset classes come from the AMFI category list dated ' + esc(S.asof || 'recently') + ', then the fund name.' : 'The AMFI category list could not be loaded, so asset classes come from fund names only. Please check them.') + '</p>';
    res.warnings.forEach(function (w) { h += '<div class="warnbox">' + esc(w) + '</div>'; });
    if (nflag) h += '<div class="warnbox"><b>' + nflag + ' row' + (nflag === 1 ? '' : 's') + ' to check.</b> They are marked with \u26A0. We kept them, but the numbers on them did not add up or a detail is missing.</div>';
    /* mix bar */
    if (t.total > 0) {
      var segs = '', legend = '';
      CLS_ORDER.forEach(function (c) { var v = t.byClass[c] || 0; if (v <= 0) return; var w = v / t.total * 100; segs += '<span style="width:' + w.toFixed(2) + '%;background:' + COLORS[c] + '" title="' + esc(CAS.CLASSES[c]) + ' ' + pct(w) + '"></span>'; legend += '<li><i style="background:' + COLORS[c] + '"></i>' + esc(CAS.CLASSES[c]) + ' <b>' + pct(w) + '</b> <span class="sm">' + words(v) + '</span></li>'; });
      h += '<div class="imp-bar" role="img" aria-label="Mix by asset class">' + segs + '</div><ul class="imp-leg">' + legend + '</ul>';
      h += '<p class="imp-eq"><b>Equity share, counting your hybrid funds by their equity part: ' + pct(t.eqPct) + '</b>. Debt side ' + pct(t.total ? t.debt / t.total * 100 : 0) + (t.gold ? ', gold ' + pct(t.gold / t.total * 100) : '') + (t.other ? ', other ' + pct(t.other / t.total * 100) : '') + '.</p>';
    }
    h += '<p><label class="imp-chk"><input type="checkbox" id="imp-only"' + (S.onlyCheck ? ' checked' : '') + '> Show only rows to check</label></p>';
    h += '<div class="imp-tw"><table class="imp-t"><thead><tr><th><span class="sr">Include</span></th><th>Holding</th><th>Asset class</th><th class="num">Equity part</th><th class="num">Units</th><th class="num">Value</th><th class="num" title="Yearly rate on this fund, only when its full history is in the statement">XIRR</th></tr></thead><tbody>';
    S.rows.forEach(function (r) {
      if (S.onlyCheck && !r.flags.length) return;
      var inc = S.inc[r.id] !== false;
      h += '<tr class="' + (inc ? '' : 'off') + (r.flags.length ? ' chk' : '') + '"><td><input type="checkbox" data-f="inc" data-id="' + r.id + '"' + (inc ? ' checked' : '') + ' aria-label="Include ' + esc(r.name) + '"></td>' +
           '<td><div class="imp-nm">' + (r.flags.length ? '<span class="imp-w" title="' + esc(r.flags.join(' | ')) + '">\u26A0</span> ' : '') + esc(r.name) + '</div><div class="sm">' + esc(r.account) + (r.isin ? ' \u00B7 ' + esc(r.isin) : '') + '</div>' +
           (r.flags.length ? '<div class="imp-fl">' + r.flags.map(esc).join('<br>') + '</div>' : '') + '<div class="sm imp-why">' + esc(r.why) + '</div></td>' +
           '<td>' + selCls(r) + '</td>' +
           '<td class="num">' + (r.cls === 'HYB' ? '<input type="number" min="0" max="100" step="5" value="' + Math.round((r.eq || 0) * 100) + '" data-f="eq" data-id="' + r.id + '" aria-label="Equity percent inside ' + esc(r.name) + '"> %' : '<span class="sm">' + Math.round((r.eq || 0) * 100) + '%</span>') + '</td>' +
           '<td class="num">' + (r.qty != null ? (+r.qty).toLocaleString('en-IN', { maximumFractionDigits: 3 }) : '') + '</td><td class="num">' + inr(r.value) + '</td>' + xirrCell(S.ret.byId[r.id]) + '</tr>';
    });
    h += '</tbody></table></div><p class="sm">Hybrid funds are split by an equity part we assume from their category. Change it if you know the fund\u2019s real mix. Untick a row to leave it out, for example a holding that is not yours to plan with. A * beside a rate means less than a year of history, so the yearly rate can mislead. A dash means this statement cannot show a rate for that row. Point at it to see why.</p></section>';
    /* use it */
    var gold = t.total ? t.gold / t.total * 100 : 0, intl = t.eq ? t.intl / t.eq * 100 : 0;
    h += '<section class="sect imp-card" id="imp-s3"><h2>3. Use it</h2>';
    h += '<div class="imp-use"><div><h3>In the retirement plan calculators</h3><p class="sm">Fills your savings (<b>' + words(t.total) + '</b>) and your starting equity share (<b>' + Math.round(t.eqPct) + '%</b>' + (gold >= 0.5 ? ', gold ' + Math.round(gold) + '%' : '') + (intl >= 0.5 ? ', overseas ' + Math.round(intl) + '% of equity' : '') + '). Everything else you have already entered stays as it is.</p>' +
         '<p><button type="button" class="btn" id="imp-go" data-to="calculator-simple.html">Open the simple calculator</button> <button type="button" class="btn ghost" id="imp-go2" data-to="calculator-detailed.html">Detailed</button> <button type="button" class="btn ghost" id="imp-go3" data-to="calculator-expert.html">Expert</button></p></div>';
    h += '<div><h3>As a file</h3><p class="sm">The Excel file has your transactions and funds laid out as the MF tracker expects, plus a holdings sheet and a list of things to check.</p>' +
         '<p><button type="button" class="btn" id="imp-xlsx">Download Excel file (.xlsx)</button> <button type="button" class="btn ghost" id="imp-csv">Holdings as CSV</button></p><p class="sm" id="imp-dl"></p></div></div>';
    h += '<details class="imp-more"><summary>Make the tracker file more accurate (optional)</summary><div id="imp-trk"></div></details></section>';
    elOut.innerHTML = h;
    paintTrk();
  }
  function paintTrk() {
    var box = $('#imp-trk'); if (!box) return;
    var need = S.rows.filter(function (r) { return !r.hasTxns && S.inc[r.id] !== false; });
    var h = '<p class="sm">Buckets decide how the tracker groups your holdings. Equity-type holdings go to <select id="imp-be">' + BUCKETS.map(function (b) { return '<option' + (b === S.bucketEq ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') + '</select> and the rest to <select id="imp-bd">' + BUCKETS.map(function (b) { return '<option' + (b === S.bucketDebt ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') + '</select>.</p>';
    if (need.length) {
      h += '<p class="sm"><b>' + need.length + ' holding' + (need.length === 1 ? ' has' : 's have') + ' no purchase history in these statements.</b> Add the date you bought and what you paid in total if you know it. Leave a row blank and it goes into the tracker as a placeholder at today\u2019s value, so its gain will read as zero.</p><div class="imp-tw"><table class="imp-t"><thead><tr><th>Holding</th><th>Bought on</th><th class="num">Total paid (\u20B9)</th></tr></thead><tbody>';
      need.slice(0, 200).forEach(function (r) {
        h += '<tr><td>' + esc(r.name) + '</td><td><input type="date" data-f="bd" data-id="' + r.id + '" value="' + esc(r.buyDate || '') + '" aria-label="Buy date of ' + esc(r.name) + '"></td><td class="num"><input type="number" min="0" step="1" data-f="ci" data-id="' + r.id + '" value="' + (r.costInput || '') + '" aria-label="Total paid for ' + esc(r.name) + '"></td></tr>';
      });
      h += '</tbody></table></div>' + (need.length > 200 ? '<p class="sm">Only the first 200 are shown here.</p>' : '');
    } else h += '<p class="sm">Every ticked holding has its purchase history, so nothing more is needed.</p>';
    box.innerHTML = h;
  }

  /* ---------- exports ---------- */
  function exportData() {
    var inc = S.inc, rows = S.rows;
    var tk = CAS.trackerRows(rows, S.res, { include: inc, bucketEq: S.bucketEq, bucketDebt: S.bucketDebt });
    return tk;
  }
  function lookupCode(isin) {
    if (!S.lookup || !isin) return '';
    var key = S.lookup.pre && isin.indexOf(S.lookup.pre) === 0 ? isin.slice(S.lookup.pre.length) : isin;
    var e = S.lookup.m && S.lookup.m[key]; return e ? String(Math.floor(e / 1000)) : '';
  }
  function sheets() {
    var tk = exportData(), t = CAS.totals(S.rows, S.inc), L = CAS.limits, res = S.res;
    var canon = {}, uniqFunds = {}, order = [];
    tk.funds.forEach(function (f) { var k = f.code || f.name; if (!canon[k]) { canon[k] = f.name; uniqFunds[k] = f; order.push(k); } });
    tk.transactions.forEach(function (x) { var k = x.code || x.fund; if (canon[k]) x.fund = canon[k]; });
    var fundList = order.map(function (k) { return uniqFunds[k]; });
    fundList.forEach(function (f) { var c = lookupCode(f.code); f.amfi = c; });
    var read = [
      [{ v: 'Statement import for your tracker', s: 7 }], [''],
      ['Made on ' + new Date().toLocaleDateString('en-GB') + ' from: ' + res.kinds.join(', ') + (res.period.to ? ' (as on ' + fmtDate(res.period.to) + ')' : '') + '.'],
      ['This file was made in your browser. Nothing was uploaded.'], [''],
      [{ v: 'How to use it with the MF tracker workbook', s: 7 }],
      ['1. Open your tracker. Sheet Funds: paste the Funds sheet of this file, columns A to D and column G, from row 5 down. Column G is the price on the statement date and works as the latest NAV until your own NAV feed replaces it. Skip columns E and F unless you know the exit load.'],
      ['2. Sheet Positions: paste the Positions sheet of this file, columns A and B, from row 5 down.'],
      ['3. Sheet Transactions: paste the Transactions sheet of this file, columns A to I, from row 2 down. Column N here holds notes. Columns J to M are left empty on purpose because the tracker uses them for its own formulas, so never paste over them.'],
      ['4. Rows shaded yellow are placeholders. Replace their date and cost with the real ones when you have them.'],
      ['5. Funds with an AMFI scheme code get their NAV from the tracker\u2019s refresh. Shares and holdings without one need a NAV typed on the Funds sheet, column G.'], [''],
      [{ v: 'Limits of the template: ' + L.transactions + ' transactions, ' + L.funds + ' funds, ' + L.positions + ' fund and bucket pairs.', s: 7 }],
      ['This file has ' + tk.transactions.length + ' transactions, ' + fundList.length + ' funds and ' + fundList.length + ' pairs.' + (tk.transactions.length > L.transactions || fundList.length > L.funds || fundList.length > L.positions ? ' THIS IS OVER A LIMIT. See the tracker notes on how to extend the sheets, or keep only the holdings that matter.' : '')], [''],
      [{ v: 'Things to know', s: 7 }],
      ['Reinvested dividends are entered as purchases. Dividends paid out are entered as DIVIDEND. Switches are a SELL and a BUY, as they are for tax.'],
      ['Asset class and tax class are suggestions from the fund category. Check them, and check tax with a tax professional.'],
      ['Prices and values are as on the statement date, not today.']
    ];
    var tx = [['Transaction ID', 'Fund Name', 'Scheme Code', 'Bucket', 'Date', 'Type', 'Units', 'Transaction NAV', 'Transaction Amount', '', '', '', '', 'Note from the import'].map(function (x) { return { v: x, s: 2 }; })];
    tk.transactions.forEach(function (x) {
      var code = lookupCode(x.code) || x.code, y = x.estimated ? 4 : 0;
      tx.push([x.id, x.fund, code, x.bucket, { d: x.date, s: x.estimated ? 8 : 1 }, x.type, { v: x.units, s: 6 }, { v: x.nav === '' ? '' : x.nav, s: x.estimated ? 4 : 5 }, { v: x.amount === '' ? '' : x.amount, s: x.estimated ? 4 : 5 }, '', '', '', '', x.note || '']);
    });
    var fu = [['Fund Name', 'Scheme Code', 'Asset Class', 'Tax Class', 'Exit load %', 'Exit load days', 'Statement price (info only)', 'ISIN'].map(function (x) { return { v: x, s: 2 }; })];
    fundList.forEach(function (f) { fu.push([f.name, f.amfi || f.code, f.asset, f.tax, '', '', { v: f.nav == null ? '' : f.nav, s: 5 }, f.code]); });
    var po = [['Fund', 'Bucket'].map(function (x) { return { v: x, s: 2 }; })];
    var seen = {}; tk.transactions.forEach(function (x) { var k = x.fund + '|' + x.bucket; if (!seen[k]) { seen[k] = 1; po.push([x.fund, x.bucket]); } });
    var ho = [['Holding', 'ISIN', 'AMFI code', 'Account or folio', 'Asset class', 'Equity part %', 'Units', 'Price or NAV', 'Value', 'Cost if shown', 'Included', 'XIRR (full history only)', 'Notes'].map(function (x) { return { v: x, s: 2 }; })];
    S.rows.forEach(function (r) { ho.push([r.name, r.isin, lookupCode(r.isin), r.account, CAS.CLASSES[r.cls], Math.round((r.eq || 0) * 100), { v: r.qty == null ? '' : r.qty, s: 6 }, { v: r.price == null ? '' : r.price, s: 5 }, { v: r.value, s: 5 }, { v: r.cost == null ? '' : r.cost, s: 5 }, S.inc[r.id] === false ? 'No' : 'Yes', (S.ret && S.ret.byId[r.id] && S.ret.byId[r.id].rate != null) ? { v: Math.round(S.ret.byId[r.id].rate * 10000) / 10000, s: 9 } : '', r.flags.join(' | ')]); });
    ho.push([{ v: 'Total of included rows', s: 7 }, '', '', '', '', '', '', '', { v: Math.round(t.total * 100) / 100, s: 5 }]);
    if (S.ret && S.ret.portfolio.rate != null) ho.push([{ v: 'XIRR of the funds with full history in the statement', s: 7 }, '', '', '', '', '', '', '', '', '', '', { v: Math.round(S.ret.portfolio.rate * 10000) / 10000, s: 9 }]);
    var chk = [['Holding', 'What to check'].map(function (x) { return { v: x, s: 2 }; })];
    S.rows.forEach(function (r) { r.flags.forEach(function (f) { chk.push([r.name, f]); }); });
    tk.notes.forEach(function (n) { chk.push(['Import note', n]); });
    if (chk.length === 1) chk.push(['Nothing flagged', '']);
    return [
      { name: 'Read me', widths: [120], rows: read },
      { name: 'Transactions', widths: [12, 44, 16, 20, 13, 10, 12, 14, 18, 3, 3, 3, 3, 60], rows: tx, freeze: 1 },
      { name: 'Funds', widths: [44, 16, 14, 12, 11, 13, 20, 16], rows: fu, freeze: 1 },
      { name: 'Positions', widths: [44, 20], rows: po, freeze: 1 },
      { name: 'Holdings', widths: [44, 16, 12, 24, 16, 10, 12, 12, 14, 14, 9, 14, 60], rows: ho, freeze: 1 },
      { name: 'Check these', widths: [44, 110], rows: chk, freeze: 1 }
    ];
  }
  function download(name, bytes, type) {
    var blob = new Blob([bytes], { type: type });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function stamp() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function dlmsg(t) { var m = $('#imp-dl'); if (m) m.textContent = t; }
  function doXlsx() {
    try {
      var tk = exportData(); if (!tk.transactions.length) { dlmsg('Nothing is ticked, so there is nothing to put in the file.'); return; }
      download('holdings-for-tracker-' + stamp() + '.xlsx', XL.workbook(sheets()), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      var L = CAS.limits; var over = tk.transactions.length > L.transactions;
      dlmsg('Saved. ' + tk.transactions.length + ' transactions.' + (over ? ' That is more than the ' + L.transactions + ' rows the tracker template has, see the Read me sheet.' : ''));
    } catch (e) { dlmsg('Sorry, the file could not be made: ' + (e && e.message)); }
  }
  function doCsv() {
    var rows = [['Holding', 'ISIN', 'Account or folio', 'Asset class', 'Equity part %', 'Units', 'Price or NAV', 'Value', 'Included']];
    S.rows.forEach(function (r) { rows.push([r.name, r.isin, r.account, CAS.CLASSES[r.cls], Math.round((r.eq || 0) * 100), r.qty, r.price, r.value, S.inc[r.id] === false ? 'No' : 'Yes']); });
    download('holdings-' + stamp() + '.csv', new TextEncoder().encode('\uFEFF' + XL.csv(rows)), 'text/csv;charset=utf-8');
    dlmsg('Saved.');
  }
  function goCalc(to) {
    var t = CAS.totals(S.rows, S.inc); if (!(t.total > 0)) { dlmsg('Nothing is ticked.'); return; }
    var gold = Math.min(50, Math.round(t.gold / t.total * 100)), eq = Math.round(t.eqPct), intl = t.eq ? Math.round(t.intl / t.eq * 100) : 0;
    if (eq + gold > 100) eq = 100 - gold;
    var pack = { savings: Math.round(t.total), eqPre: eq, goldPct: gold, intlShare: Math.min(100, intl), asOf: S.res && S.res.period.to || '' };
    try { localStorage.setItem('findia_import', JSON.stringify(pack)); location.href = to; }
    catch (e) { dlmsg('Your browser would not let this page pass the numbers on. Type them in yourself: savings ' + inr(pack.savings) + ', equity ' + pack.eqPre + '%, gold ' + pack.goldPct + '%, overseas ' + pack.intlShare + '% of equity.'); }
  }

  /* ---------- events on the output ---------- */
  function keyOf(id) { var r = S.rows[+id]; return r && r._key; }
  function edit(id, patch) { var k = keyOf(id); if (!k) return; S.edits[k] = Object.assign(S.edits[k] || {}, patch); }
  root.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('#imp-xlsx, #imp-csv, #imp-go, #imp-go2, #imp-go3'); if (!b) return;
    if (b.id === 'imp-xlsx') doXlsx(); else if (b.id === 'imp-csv') doCsv(); else goCalc(b.getAttribute('data-to'));
  });
  root.addEventListener('change', function (e) {
    var el = e.target, f = el.getAttribute && el.getAttribute('data-f'), id = el.getAttribute && el.getAttribute('data-id');
    if (el.id === 'imp-only') { S.onlyCheck = el.checked; paintOut(); return; }
    if (el.id === 'imp-be') { S.bucketEq = el.value; return; }
    if (el.id === 'imp-bd') { S.bucketDebt = el.value; return; }
    if (!f) return;
    var r = S.rows[+id]; if (!r) return;
    if (f === 'inc') { S.inc[r.id] = el.checked; S.excl[r._key] = !el.checked; paintOut(); }
    else if (f === 'cls') { r.cls = el.value; r.eq = (r.cls === 'EQ' || r.cls === 'INTL') ? 1 : (r.cls === 'HYB' ? (r.eq > 0 && r.eq < 1 ? r.eq : 0.5) : 0); edit(id, { cls: r.cls, eq: r.eq }); paintOut(); }
    else if (f === 'eq') { var v = Math.max(0, Math.min(100, parseFloat(el.value) || 0)); r.eq = v / 100; edit(id, { eq: r.eq }); paintOut(); }
    else if (f === 'bd') { r.buyDate = el.value; edit(id, { buyDate: el.value }); }
    else if (f === 'ci') { var c = parseFloat(el.value); r.costInput = c > 0 ? c : 0; edit(id, { costInput: r.costInput }); }
  });
  build();
  var rd = $('#imp-ready');
  Promise.all([ensurePdf(), ensureLookup()]).then(function () {
    if (rd) rd.textContent = 'The reader is loaded in this page. You can switch off your internet now and it will still read your statement.';
  }, function () {
    if (rd) rd.textContent = 'The reader could not be loaded. Check your internet connection and reload this page.';
  });
})();
