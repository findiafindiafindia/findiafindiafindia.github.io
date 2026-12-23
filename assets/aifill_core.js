/* Findia: fill the calculator from a sentence. The checker and the simple parser. No network here.
   The assistant only proposes values for boxes that exist. Every value is checked against the box's own limits,
   and the person reviews it before anything reaches the calculator. The retirement engine is never touched. */
(function (root) {
  var SCHEMA = (typeof module !== 'undefined' && module.exports) ? require('./aifill_schema.json') : (root.AIFILL_SCHEMA || []);
  var BY = {}; SCHEMA.forEach(function (d) { BY[d.id] = d; });

  /* ---------- amounts and money in words ---------- */
  var MULT = { crore: 1e7, crores: 1e7, cr: 1e7, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, l: 1e5, k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6 };
  function toNum(x) {
    if (typeof x === 'number') return isFinite(x) ? x : null;
    if (typeof x !== 'string') return null;
    var s = x.replace(/[₹,\s]|rs\.?|inr/gi, '');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    return parseFloat(s);
  }
  function parseMoney(x) {                   /* "2.5 crore", "80 lakh", "75k", "₹50,000" -> a number, or null */
    if (typeof x === 'number') return isFinite(x) ? x : null;
    var m = /^\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|l|k|thousand|million|mn|m)?\s*$/i.exec(String(x == null ? '' : x));
    if (!m) return null;
    var n = parseFloat(m[1].replace(/,/g, ''));
    return m[2] ? n * MULT[m[2].toLowerCase()] : n;
  }
  function groupIN(n) {                       /* 1234567 -> 12,34,567 */
    var s = String(Math.round(Math.abs(n))), last3 = s.slice(-3), rest = s.slice(0, -3);
    if (rest) last3 = ',' + last3;
    return (n < 0 ? '-' : '') + rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + last3;
  }
  function words(n) {
    var a = Math.abs(n), r;
    if (a >= 1e7) { r = a / 1e7; return trim(r) + ' crore'; }
    if (a >= 1e5) { r = a / 1e5; return trim(r) + ' lakh'; }
    return '';
  }
  function trim(x) { return (Math.round(x * 100) / 100).toString(); }
  function money(n) { return '₹' + groupIN(n); }

  /* ---------- check values against the schema ---------- */
  function clean(raw) {
    var values = {}, dropped = [];
    if (!raw || typeof raw !== 'object') return { values: values, dropped: dropped };
    Object.keys(raw).forEach(function (k) {
      var d = BY[k], v = raw[k];
      if (!d) { dropped.push({ id: k, why: 'not a calculator box I can fill' }); return; }
      if (v === null || v === '' || v === undefined) return;
      if (d.kind === 'text') {
        var t = String(v).replace(/[<>&"'`\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
        if (t) values[k] = t; return;
      }
      if (d.kind === 'bool') {
        if (v === true || v === 'true' || v === 'yes') values[k] = true; else if (v === false || v === 'false' || v === 'no') values[k] = false;
        else dropped.push({ id: k, why: 'not yes or no' });
        return;
      }
      var n = toNum(v);
      if (n === null) { dropped.push({ id: k, why: 'not a number' }); return; }
      if (d.kind === 'int') n = Math.round(n);
      if (d.kind === 'select') {
        if (d.options.indexOf(n) < 0) { dropped.push({ id: k, why: 'not one of ' + d.options.join(', ') }); return; }
        values[k] = n; return;
      }
      if (d.kind === 'num' && d.unit.indexOf('₹') === 0) n = Math.round(n);
      if ((d.min != null && n < d.min) || (d.max != null && n > d.max)) { dropped.push({ id: k, why: 'outside ' + (d.min != null ? d.min : '') + ' to ' + (d.max != null ? d.max : '') }); return; }
      values[k] = n;
    });
    return { values: values, dropped: dropped };
  }

  /* things worth a second look (a mistake is possible), never silently changed */
  function check(v) {
    var w = [];
    if (v.age != null && v.retAge != null && v.retAge < v.age) w.push('You said you retire at ' + v.retAge + ' but you are ' + v.age + '. The calculator will treat you as retiring now.');
    if (v.retAge != null && v.lifeAge != null && v.lifeAge <= v.retAge) w.push('The plan ends at ' + v.lifeAge + ', which is not after the retirement age ' + v.retAge + '.');
    if (v.monthlyExp != null && v.monthlyExp > 0 && v.monthlyExp < 5000) w.push('Monthly spending of ' + money(v.monthlyExp) + ' is very low. Check that it is a month and not a year, or lakh and not thousand.');
    if (v.monthlyExp != null && v.monthlyExp > 2000000) w.push('Monthly spending of ' + money(v.monthlyExp) + ' is very high. Check the unit (a month, not a year).');
    if (v.monthlyExp != null && v.savings != null && v.savings > 0 && v.monthlyExp * 12 > v.savings * 0.5) w.push('Your spending for one year is more than half of your investments. Check the figures are right.');
    if (v.couple && v.spAge == null) w.push("You included a partner but not their age. The calculator's default will be used.");
    if (v.e1n && v.e1a == null) w.push('The cost that stops ("' + v.e1n + '") has no amount.');
    if (v.e1a != null && v.e1age == null) w.push('The cost that stops has no age when it ends.');
    [1, 2].forEach(function (n) {
      if (v['g' + n + 'a'] != null && v['g' + n + 'age'] == null) w.push('Goal ' + n + ' has an amount but no age.');
      if (v['i' + n + 'a'] != null && v['i' + n + 'from'] == null) w.push('Income ' + n + ' has an amount but no starting age.');
    });
    if (v.r1a != null && (v.r1from == null || v.r1to == null)) w.push('The yearly cost needs both a starting and an ending age.');
    if (v.eqPre != null && v.eqRet != null && v.eqEnd != null && (v.eqPre < v.eqRet || v.eqRet < v.eqEnd) === false && v.eqPre === v.eqRet && v.eqRet === v.eqEnd) { /* flat equity share is allowed */ }
    return w;
  }

  function level(v) { return Object.keys(v).some(function (k) { return BY[k] && BY[k].level === 'detail'; }) ? 'detailed' : 'simple'; }
  var RANK = { simple: 0, detailed: 1, expert: 2 };
  function fits(id, page) { var d = BY[id]; return !!d && (d.level === 'simple' || RANK[page] >= 1); }

  function toHash(values) {            /* same format the calculator's shared links use */
    var j = JSON.stringify(values);
    if (typeof btoa === 'function') return btoa(unescape(encodeURIComponent(j)));
    return Buffer.from(j, 'utf8').toString('base64');
  }

  /* ---------- simple matching (used when the AI is unavailable) ---------- */
  var A = '(?:₹|rs\\.?|inr)?\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*(crores?|cr|lakhs?|lacs?|l|k|thousand|million|mn|m)?(?![a-z])';
  var PER = '\\s*(?:per|a|an|each|every|/)?\\s*(month|months|mo|monthly|pm|year|years|yr|annum|annually|yearly|pa)?\\b';
  var NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  function amt(m, i) {
    var n = parseFloat(String(m[i]).replace(/,/g, '')), u = m[i + 1];
    return n * (u ? MULT[u.toLowerCase()] : 1);
  }
  function yearly(p) { return !!p && /^(year|years|yr|annum|annually|yearly|pa)$/.test(p); }

  function parseLocal(text) {
    var s = ' ' + String(text || '').toLowerCase().replace(/[“”"]/g, '').replace(/\s+/g, ' ') + ' ', o = {}, notes = [], m;
    if ((m = /\b(?:i am|i'm|im|aged|age(?: is)?|my age is)\s*(\d{2})\b(?!\s*(?:lakh|crore|k\b))/.exec(s)) || (m = /\b(\d{2})\s*[- ]?(?:years?|yrs?)[- ]?old\b/.exec(s))) o.age = +m[1];
    if ((m = /\bretire(?:ment|ing|d)?\b[^.\d]{0,25}?(?:at|by|around|age)\s*(?:the age of |age )?(\d{2})\b/.exec(s))) o.retAge = +m[1];
    else if ((m = /\bretire(?:ment|ing)?\b[^.\d]{0,15}?in\s*(\d{1,2})\s*(?:years?|yrs?)/.exec(s)) && o.age != null) o.retAge = o.age + +m[1];
    if ((m = /\b(?:till|until|to age|upto|up to|lasts?\s+(?:till|until|to)|live (?:till|to|until))\s*(?:age\s*)?(\d{2,3})\b/.exec(s)) && +m[1] >= 70 && +m[1] <= 110) o.lifeAge = +m[1];
    if ((m = new RegExp('(?:spend|spending|spends|expenses?|expenditure|cost of living|household cost)[^.\\d₹]{0,30}?' + A + PER).exec(s))) {
      var x = amt(m, 1), per = m[3];
      if (yearly(per)) o.monthlyExp = Math.round(x / 12);
      else if (per) o.monthlyExp = Math.round(x);
      else if (x >= 500000) { o.monthlyExp = Math.round(x / 12); notes.push('You did not say if ' + money(x) + ' is a month or a year. I took it as a year.'); }
      else { o.monthlyExp = Math.round(x); notes.push('You did not say if ' + money(x) + ' is a month or a year. I took it as a month.'); }
    }
    if ((m = new RegExp('\\b(?:sips?|invest(?:ing)?|saving|save|saves)[^.\\d₹]{0,20}?' + A + '\\s*(?:per|a|each|/)?\\s*(month|monthly|pm|mo)\\b').exec(s))) o.sip = Math.round(amt(m, 1));
    var sv = null;
    var rx = [new RegExp('\\b(?:i have|have|saved|got)\\b[^.,\\d₹]{0,15}?' + A + '(?:\\s*(?:in|of)\\s*(?:savings|investments?|corpus|mutual funds?))', 'g'), new RegExp('\\b(?:savings|corpus|investments?|portfolio|invested)\\b(?:\\s*(?:is|are|of|worth|total|stand at|at))?[^.,\\d₹]{0,12}?' + A, 'g')];
    rx.forEach(function (r) { var q; while ((q = r.exec(s))) { var ctx = s.slice(Math.max(0, q.index - 12), q.index); if (/(sip|insurance|cover|term|health|loan)\s*$/.test(ctx)) continue; if (sv === null) sv = amt(q, 1); } });
    if (sv !== null) o.savings = Math.round(sv);
    if ((m = /\b(\d+|one|two|three|four|five|six|an?)\s*(?:kids?|children|child|dependents?|dependants?)\b/.exec(s))) o.dependents = NUMW[m[1]] || +m[1];
    if ((m = new RegExp('term\\s*(?:insurance|cover|plan|life)[^.\\d₹]{0,25}?' + A).exec(s))) o.termCover = Math.round(amt(m, 1));
    if ((m = new RegExp('health\\s*(?:insurance|cover|policy)[^.\\d₹]{0,25}?' + A).exec(s))) o.healthCover = Math.round(amt(m, 1));
    if ((m = new RegExp('\\b(?:loans?|emi|debt)\\b[^.\\d₹]{0,25}?' + A).exec(s))) o.loans = Math.round(amt(m, 1));
    if (/\b(?:wife|husband|spouse|partner)\b/.test(s)) { o.couple = true; if ((m = /\b(?:wife|husband|spouse|partner)\b[^.\d]{0,20}?(\d{2})\b/.exec(s))) o.spAge = +m[1]; }
    var c = clean(o);
    return { values: c.values, notes: notes, dropped: c.dropped };
  }

  var API = { SCHEMA: SCHEMA, BY: BY, clean: clean, check: check, level: level, fits: fits, toHash: toHash, parseLocal: parseLocal, money: money, words: words, groupIN: groupIN, toNum: toNum, parseMoney: parseMoney };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.AIFILL = API;
})(typeof window !== 'undefined' ? window : globalThis);
