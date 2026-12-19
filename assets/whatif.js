/* Findia calculators: the maths only. No page code here, so every formula can be tested on its own.
   Conventions (also stated on each page):
   - SIP, lumpsum, goal, step-up: "annual return" means the yearly growth of the money, the way fund returns are quoted.
     Monthly growth is therefore (1 + r)^(1/12) - 1, and each instalment is invested at the start of its month.
   - EMI: banks quote a nominal yearly rate, so the monthly rate is rate / 12.
   - FD: interest is compounded 1, 2, 4 or 12 times a year as chosen (banks usually use 4).
   - RD: quarterly compounding, each deposit earns from the start of its month (the usual bank method). */
(function (root) {
  'use strict';
  var FC = {};

  function mRate(retPct) { return Math.pow(1 + retPct / 100, 1 / 12) - 1; }
  function deflate(x, inflPct, years) { return x / Math.pow(1 + inflPct / 100, years); }
  FC.mRate = mRate;

  /* ---------- SIP and step-up SIP (one engine) ----------
     p: {monthly, ret, years, stepType: 'none'|'pct'|'amt', step, infl} */
  function instalment(p, yearIdx) {
    var s = +p.step || 0;
    if (p.stepType === 'pct') return p.monthly * Math.pow(1 + s / 100, yearIdx);
    if (p.stepType === 'amt') return p.monthly + s * yearIdx;
    return p.monthly;
  }
  FC.sip = function (p) {
    var i = mRate(p.ret), v = 0, inv = 0, rows = [], n = Math.round(p.years * 12);
    for (var m = 0; m < n; m++) {
      var pay = instalment(p, Math.floor(m / 12));
      inv += pay; v = (v + pay) * (1 + i);
      if ((m + 1) % 12 === 0) rows.push({ year: (m + 1) / 12, invested: inv, value: v, instalment: pay });
    }
    var out = { invested: inv, value: v, gain: v - inv, rows: rows, lastInstalment: instalment(p, Math.max(0, Math.ceil(n / 12) - 1)) };
    if (p.infl != null) out.real = deflate(v, p.infl, p.years);
    return out;
  };
  /* future value of an instalment of Rs 1 a month (with the same step-up rule), used to solve for the SIP needed */
  FC.sipFactor = function (ret, years, stepType, step) {
    var r = FC.sip({ monthly: 1, ret: ret, years: years, stepType: stepType, step: step });
    return r.value;
  };

  /* ---------- Lumpsum ---------- p: {amount, ret, years, infl} */
  FC.lumpsum = function (p) {
    var rows = [], y;
    for (y = 1; y <= p.years; y++) rows.push({ year: y, invested: p.amount, value: p.amount * Math.pow(1 + p.ret / 100, y) });
    var v = p.amount * Math.pow(1 + p.ret / 100, p.years);
    var out = { invested: p.amount, value: v, gain: v - p.amount, rows: rows, multiple: v / p.amount };
    if (p.infl != null) out.real = deflate(v, p.infl, p.years);
    return out;
  };

  /* ---------- CAGR ---------- p: {solve: 'cagr'|'final'|'years', initial, final, years, cagr}
     returns {cagr, final, years, initial, abs, doubling, rows} or {error} */
  FC.cagr = function (p) {
    var I = p.initial, F = p.final, n = p.years, c = p.cagr;
    if (p.solve === 'final') {
      if (!(I > 0) || !(n > 0)) return { error: 'Enter a starting value and a period above zero.' };
      if (c <= -100) return { error: 'The yearly growth must be above -100%.' };
      F = I * Math.pow(1 + c / 100, n);
    } else if (p.solve === 'years') {
      if (!(I > 0) || !(F > 0)) return { error: 'Enter a starting and an ending value above zero.' };
      if (!(c > -100) || c === 0) return { error: 'Enter a yearly growth other than zero, above -100%.' };
      n = Math.log(F / I) / Math.log(1 + c / 100);
      if (!(n > 0)) return { error: 'With that growth rate the value moves away from the target, so there is no period to show.' };
    } else {
      if (!(I > 0) || !(F > 0)) return { error: 'Enter a starting and an ending value above zero.' };
      if (!(n > 0)) return { error: 'Enter a period above zero.' };
      c = (Math.pow(F / I, 1 / n) - 1) * 100;
    }
    var g = 1 + c / 100, rows = [], y, top = Math.ceil(n);
    for (y = 1; y <= top; y++) { var t = Math.min(y, n); rows.push({ year: y === top && n !== top ? +n.toFixed(2) : y, value: I * Math.pow(g, t) }); }
    return { cagr: c, initial: I, final: F, years: n, abs: (F / I - 1) * 100, doubling: c > 0 ? Math.log(2) / Math.log(g) : null, rows: rows };
  };

  /* ---------- SWP ---------- p: {corpus, monthly, ret, step, years, infl}
     Withdraw at the start of each month (the amount rises by `step` % every 12 months), then the balance grows.
     depletedMonth = the (1-based) month in which the payout first falls short, or null if the money lasts the whole period. */
  FC.swp = function (p) {
    var i = mRate(p.ret), bal = p.corpus, tot = 0, n = Math.round(p.years * 12), rows = [], yrW = 0, depleted = null, m, W, w, g = 1 + (p.step || 0) / 100;
    for (m = 0; m < n; m++) {
      W = p.monthly * Math.pow(g, Math.floor(m / 12));
      if (bal > 1e-9) {
        w = Math.min(W, bal); bal -= w; tot += w; yrW += w;
        if (w < W - 1e-9 && depleted == null) depleted = m + 1;
        bal = bal <= 1e-9 ? 0 : bal * (1 + i);
      } else if (depleted == null) depleted = m + 1;
      if ((m + 1) % 12 === 0 || m === n - 1) { rows.push({ year: Math.ceil((m + 1) / 12), withdrawn: yrW, cum: tot, balance: bal }); yrW = 0; }
    }
    var lastIdx = Math.max(0, (depleted == null ? n : depleted - 1) - 1);
    var out = {
      total: tot, end: bal, rows: rows, depletedMonth: depleted,
      firstYearPct: Math.min(p.monthly * 12, p.corpus) / p.corpus * 100,
      lastMonthly: p.monthly * Math.pow(g, Math.floor(lastIdx / 12))
    };
    if (p.infl != null) { out.realEnd = deflate(bal, p.infl, p.years); out.realLast = deflate(out.lastMonthly, p.infl, lastIdx / 12); }
    return out;
  };

  /* ---------- EMI with optional extra payment ---------- p: {principal, rate, months, extra} */
  function emiOf(P, ratePct, n) {
    var i = ratePct / 1200;
    if (i === 0) return P / n;
    var f = Math.pow(1 + i, n);
    return P * i * f / (f - 1);
  }
  FC.emiOf = emiOf;
  function schedule(P, ratePct, n, extra) {
    var i = ratePct / 1200, emi = emiOf(P, ratePct, n), bal = P, m = 0, ti = 0, tp = 0, rows = [], yp = 0, yi = 0, cap = n + 2;
    while (bal > 0.005 && m < cap) {
      m++;
      var int = bal * i, pay = emi + (extra || 0), prin = pay - int;
      if (prin >= bal - 0.005) { prin = bal; }
      bal -= prin; ti += int; tp += prin; yp += prin; yi += int;
      if (m % 12 === 0 || bal <= 0.005) { rows.push({ year: Math.ceil(m / 12), principal: yp, interest: yi, balance: Math.max(0, bal) }); yp = 0; yi = 0; }
    }
    return { months: m, interest: ti, principal: tp, rows: rows, emi: emi };
  }
  FC.emi = function (p) {
    var base = schedule(p.principal, p.rate, p.months, 0);
    var res = { emi: base.emi, totalInterest: base.interest, totalPaid: base.principal + base.interest, months: base.months, rows: base.rows };
    if (p.extra > 0) {
      var ex = schedule(p.principal, p.rate, p.months, p.extra);
      res.extra = { months: ex.months, interest: ex.interest, totalPaid: ex.principal + ex.interest, rows: ex.rows, monthsSaved: base.months - ex.months, interestSaved: base.interest - ex.interest };
    }
    return res;
  };

  /* ---------- FD ---------- p: {principal, rate, years, months, freq, tax, infl} */
  FC.fd = function (p) {
    var t = p.years + (p.months || 0) / 12, k = p.freq, r = p.rate / 100, rows = [], y, top = Math.ceil(t);
    function val(x) { return p.principal * Math.pow(1 + r / k, k * x); }
    for (y = 1; y <= top; y++) rows.push({ year: y, invested: p.principal, value: val(Math.min(y, t)) });
    var M = val(t), interest = M - p.principal, tax = interest * (p.tax || 0) / 100;
    var out = { maturity: M, interest: interest, tax: tax, afterTax: M - tax, yieldPct: (Math.pow(1 + r / k, k) - 1) * 100, rows: rows, years: t };
    if (p.infl != null) out.real = deflate(M - tax, p.infl, t);
    return out;
  };

  /* ---------- RD ---------- p: {monthly, rate, months, tax, infl} */
  FC.rd = function (p) {
    var n = p.months, q = 1 + p.rate / 400, rows = [], j, M = 0, y, top = Math.ceil(n / 12);
    function at(months) { var s = 0, jj; for (jj = 1; jj <= months; jj++) s += p.monthly * Math.pow(q, (months - jj + 1) / 3); return s; }
    for (y = 1; y <= top; y++) { var mm = Math.min(y * 12, n); rows.push({ year: y, invested: p.monthly * mm, value: at(mm) }); }
    M = at(n);
    var dep = p.monthly * n, interest = M - dep, tax = interest * (p.tax || 0) / 100;
    var out = { maturity: M, deposited: dep, interest: interest, tax: tax, afterTax: M - tax, rows: rows };
    if (p.infl != null) out.real = deflate(M - tax, p.infl, n / 12);
    return out;
  };

  /* ---------- Goal planner ---------- p: {goal, years, goalInfl, ret, saved, stepPct}
     goal = cost in today's money. Returns the SIP needed (monthly, optionally rising yearly), the lumpsum needed today,
     the effect of starting a year later, and a year-by-year plan against the (inflating) cost. */
  FC.goal = function (p) {
    var n = p.years, future = p.goal * Math.pow(1 + p.goalInfl / 100, n);
    var savedFV = (p.saved || 0) * Math.pow(1 + p.ret / 100, n);
    var gap = Math.max(0, future - savedFV);
    var stepType = p.stepPct > 0 ? 'pct' : 'none';
    var fac = FC.sipFactor(p.ret, n, stepType, p.stepPct);
    var sipNeed = gap / fac;
    var lump = gap / Math.pow(1 + p.ret / 100, n);
    var later = null;
    if (n > 1) { var f2 = FC.sipFactor(p.ret, n - 1, stepType, p.stepPct), g2 = future - savedFV; later = Math.max(0, g2) / f2; }
    var rows = [], y, plan = FC.sip({ monthly: sipNeed, ret: p.ret, years: n, stepType: stepType, step: p.stepPct });
    for (y = 1; y <= n; y++) {
      rows.push({ year: y, plan: (p.saved || 0) * Math.pow(1 + p.ret / 100, y) + plan.rows[y - 1].value, target: p.goal * Math.pow(1 + p.goalInfl / 100, y) });
    }
    return { future: future, savedFV: savedFV, gap: gap, sip: sipNeed, lumpsum: lump, sipLater: later, covered: gap === 0, rows: rows, invested: plan.invested };
  };

  /* ---------- Inflation ---------- p: {mode: 'future'|'today'|'real', amount, years, infl, ret} */
  FC.inflation = function (p) {
    var g = 1 + p.infl / 100, rows = [], y, out = {};
    if (p.mode === 'real') {
      var real = ((1 + p.ret / 100) / g - 1) * 100;
      return { real: real, naive: p.ret - p.infl, rows: [] };
    }
    for (y = 0; y <= p.years; y++) rows.push({ year: y, value: p.mode === 'today' ? p.amount / Math.pow(g, y) : p.amount * Math.pow(g, y) });
    out.value = rows[rows.length - 1].value;
    out.rows = rows.slice(1);
    out.factor = p.mode === 'today' ? 1 / Math.pow(g, p.years) : Math.pow(g, p.years);
    out.halving = p.infl > 0 ? Math.log(2) / Math.log(g) : null;
    return out;
  };

  /* ---------- number formatting (Indian digit grouping) ---------- */
  FC.group = function (x) {
    var neg = x < 0, s = String(Math.round(Math.abs(x)));
    if (s.length > 3) { var last = s.slice(-3), rest = s.slice(0, -3); s = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last; }
    return (neg ? '-' : '') + s;
  };
  FC.inr = function (x) { return '\u20B9' + FC.group(x); };
  function trim(n, d) { var s = n.toFixed(d); return s.indexOf('.') > -1 ? s.replace(/\.?0+$/, '') : s; }
  FC.short = function (x) {
    var a = Math.abs(x), sg = x < 0 ? '-' : '';
    if (a >= 1e7) return sg + '\u20B9' + trim(a / 1e7, 2) + ' Cr';
    if (a >= 1e5) return sg + '\u20B9' + trim(a / 1e5, 2) + ' Lakh';
    return sg + '\u20B9' + FC.group(a);
  };
  FC.words = function (x) {
    var a = Math.abs(x);
    if (!(a > 0)) return '';
    if (a >= 1e7) return '\u20B9' + trim(a / 1e7, 2) + ' crore';
    if (a >= 1e5) return '\u20B9' + trim(a / 1e5, 2) + ' lakh';
    if (a >= 1e3) return '\u20B9' + trim(a / 1e3, 2) + ' thousand';
    return '\u20B9' + trim(a, 2);
  };
  FC.ym = function (months) {
    var y = Math.floor(months / 12), m = months % 12, a = [];
    if (y) a.push(y + (y === 1 ? ' year' : ' years'));
    if (m) a.push(m + (m === 1 ? ' month' : ' months'));
    return a.join(' ') || '0 months';
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FC; else root.FC = FC;
})(typeof window !== 'undefined' ? window : this);

/* Findia calculators: the SVG chart (bars or lines, hover values, legend). Used by every calculator page. */
(function () {
  'use strict';
  var FC = window.FC, S = FC.short;
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  /* ---------------- chart ---------------- */
  function tick(n) { var a = Math.abs(n), g = n < 0 ? '-' : ''; if (a >= 1e7) return g + '\u20B9' + +(a / 1e7).toFixed(1) + ' Cr'; if (a >= 1e5) return g + '\u20B9' + +(a / 1e5).toFixed(1) + ' L'; if (a >= 1e3) return g + '\u20B9' + +(a / 1e3).toFixed(1) + 'k'; return g + '\u20B9' + Math.round(a); }
  function niceMax(m) { if (!(m > 0)) return 1; var p = Math.pow(10, Math.floor(Math.log(m) / Math.LN10)), f = m / p, nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10; return nf * p; }
  var COL = { a: 'var(--fc-a)', b: 'var(--fc-b)', w: 'var(--fc-w)' };
  function drawChart(sp, host, leg) {
    var W = 640, H = 290, ml = 62, mr = 12, mt = 12, mb = 28, pw = W - ml - mr, ph = H - mt - mb, n = sp.x.length, stack = sp.type === 'stack', i, j;
    var max = 0;
    for (i = 0; i < n; i++) { var t = 0; for (j = 0; j < sp.series.length; j++) { var vv = sp.series[j].vals[i]; if (stack) t += vv; else if (vv > max) max = vv; } if (stack && t > max) max = t; }
    var min = 0;
    if (!stack) for (i = 0; i < n; i++) for (j = 0; j < sp.series.length; j++) if (sp.series[j].vals[i] < min) min = sp.series[j].vals[i];
    var top = niceMax(max), lo = 0, ticks = 4;
    if (min < 0) {                                   /* an axis that goes below zero: round steps that include zero */
      var step = niceMax((max - min) / 4);
      lo = -Math.ceil(-min / step) * step; top = Math.max(step, Math.ceil(max / step) * step); ticks = Math.round((top - lo) / step);
    }
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(sp.desc || 'Chart') + '" preserveAspectRatio="xMidYMid meet">';
    function X(k) { return ml + (stack ? (k + 0.5) * pw / n : (n === 1 ? pw / 2 : k * pw / (n - 1))); }
    function Y(val) { return mt + ph - (val - lo) / (top - lo) * ph; }
    for (i = 0; i <= ticks; i++) { var yv = lo + (top - lo) * i / ticks, yy = Y(yv); svg += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + yy + '" y2="' + yy + '" class="fc-grid"/><text x="' + (ml - 6) + '" y="' + (yy + 4) + '" text-anchor="end" class="fc-ax">' + tick(yv) + '</text>'; }
    if (lo < 0) svg += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(0) + '" y2="' + Y(0) + '" class="fc-grid" style="stroke-width:1.6;opacity:1"/>';
    var stepX = Math.max(1, Math.ceil(n / 8));
    for (i = 0; i < n; i++) if (i % stepX === 0 || i === n - 1) { if (i === n - 1 && (n - 1) % stepX !== 0 && n - 1 - (n - 1 - ((n - 1) % stepX)) < stepX / 2 && n > 8) continue; svg += '<text x="' + X(i) + '" y="' + (H - 8) + '" text-anchor="middle" class="fc-ax">' + sp.x[i] + '</text>'; }
    if (stack) {
      var bw = Math.min(30, pw / n * 0.72);
      for (i = 0; i < n; i++) { var base = 0; for (j = 0; j < sp.series.length; j++) { var val = sp.series[j].vals[i], y0 = Y(base), y1 = Y(base + val), hh = Math.max(0, y0 - y1); if (hh > 0) svg += '<rect x="' + (X(i) - bw / 2) + '" y="' + y1 + '" width="' + bw + '" height="' + hh + '" rx="1.5" fill="' + COL[sp.series[j].c] + '" stroke="var(--card)" stroke-width="1.5"/>'; base += val; } }
    } else {
      sp.series.forEach(function (s) {
        var d = ''; for (i = 0; i < n; i++) d += (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(s.vals[i]).toFixed(1);
        svg += '<path d="' + d + '" fill="none" stroke="' + COL[s.c] + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"' + (s.dash ? ' stroke-dasharray="7 5"' : '') + '/>';
        svg += '<circle cx="' + X(n - 1) + '" cy="' + Y(s.vals[n - 1]) + '" r="4" fill="' + COL[s.c] + '" stroke="var(--card)" stroke-width="2"/>';
      });
    }
    if (sp.marker) { var mx = X(sp.marker.x); svg += '<line x1="' + mx + '" x2="' + mx + '" y1="' + mt + '" y2="' + (mt + ph) + '" class="fc-mark"/><text x="' + Math.min(mx + 6, W - 100) + '" y="' + (mt + 14) + '" class="fc-mk">' + esc(sp.marker.label) + '</text>'; }
    svg += '<g id="fc-hov" style="display:none"><line class="fc-cross" y1="' + mt + '" y2="' + (mt + ph) + '"/></g>';
    svg += '<rect id="fc-hit" x="' + ml + '" y="' + mt + '" width="' + pw + '" height="' + ph + '" fill="transparent"/></svg>';
    host.innerHTML = svg + '<div class="fc-tip" id="fc-tip" hidden></div>';
    if (sp.series.length > 1 || stack) leg.innerHTML = sp.series.map(function (s) { return '<span><i class="sw' + (s.dash ? ' dash' : '') + '" style="' + (s.dash ? 'border-color:' : 'background:') + COL[s.c] + '"></i>' + esc(s.name) + '</span>'; }).join('');
    else leg.innerHTML = '<span><i class="sw" style="background:' + COL[sp.series[0].c] + '"></i>' + esc(sp.series[0].name) + '</span>';
    var hit = host.querySelector('#fc-hit'), tip = host.querySelector('#fc-tip'), hov = host.querySelector('#fc-hov'), cross = hov.querySelector('line');
    function show(ev) {
      var svgEl = host.querySelector('svg'), r = svgEl.getBoundingClientRect(), px = (ev.clientX - r.left) / r.width * W;
      var k = stack ? Math.floor((px - ml) / (pw / n)) : Math.round((px - ml) / (n === 1 ? 1 : pw / (n - 1)));
      k = Math.max(0, Math.min(n - 1, k));
      cross.setAttribute('x1', X(k)); cross.setAttribute('x2', X(k)); hov.style.display = stack ? 'none' : '';
      var total = 0; sp.series.forEach(function (s) { total += s.vals[k]; });
      tip.innerHTML = '<b>' + (sp.tipPrefix == null ? 'Year ' : sp.tipPrefix) + sp.x[k] + '</b>' + sp.series.map(function (s) { return '<div><i class="sw" style="background:' + COL[s.c] + '"></i>' + esc(s.name) + ': ' + S(s.vals[k]) + '</div>'; }).join('') + (stack && sp.series.length > 1 ? '<div class="tt">Total: ' + S(total) + '</div>' : '');
      tip.hidden = false;
      var hr = host.getBoundingClientRect(), left = ev.clientX - hr.left + 12;
      if (left + 190 > hr.width) left = ev.clientX - hr.left - 190;
      tip.style.left = Math.max(0, left) + 'px'; tip.style.top = Math.max(0, ev.clientY - hr.top - 30) + 'px';
    }
    hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', function () { tip.hidden = true; hov.style.display = 'none'; });
  }

  FC.drawChart = drawChart;
})();

/* Findia "What if you had invested": the maths only (no page code), so it can be tested on its own.

   What it does: take real fund price histories (NAVs), put a lumpsum into up to three funds in the split you choose,
   spend from it every month (the spending rises with inflation), optionally bring the split back to target once a year,
   pay a flat tax on gains when units are sold, and see what is left at the end.

   Conventions:
   - Dates are whole days (days since 1 Jan 1970, UTC). A month is the same day of the month, clamped to the month end.
   - On any day we use the last price on or before it (so weekends and holidays work).
   - Spending is taken at the start of each month. The yearly spending you give is in today's rupees; earlier months are scaled back by inflation.
   - Selling units: pro rata across funds. Tax = flat rate on (price - average cost) for units sold, no loss offset.
   - Everything is before fund costs beyond what is already in the NAV, exit loads and any rules other than the flat rate you set. */
(function (root) {
  'use strict';
  var W = {};
  var YEAR = 365.2425;

  /* ---------- dates ---------- */
  function dmy(s) {
    var p = String(s == null ? '' : s).split('-');
    if (p.length !== 3) return NaN;
    var d = +p[0], m = +p[1], y = +p[2], t = Date.UTC(y, m - 1, d), dt = new Date(t);
    if (isNaN(t) || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return NaN;
    return Math.round(t / 86400000);
  }
  function toDate(day) { return new Date(day * 86400000); }
  function ymd(day) { var d = toDate(day); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; }
  function mk(y, m, d) { return Math.round(Date.UTC(y, m - 1, d) / 86400000); }
  function addMonths(day, k) {
    var d = toDate(day), y = d.getUTCFullYear(), m = d.getUTCMonth() + k, dd = d.getUTCDate();
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Math.round(Date.UTC(y, m, Math.min(dd, last)) / 86400000);
  }
  function monthsBetween(d0, d1) {
    var a = toDate(d0), b = toDate(d1), k = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
    while (k > 0 && addMonths(d0, k) > d1) k--;
    while (addMonths(d0, k + 1) <= d1) k++;
    return k < 0 ? 0 : k;
  }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDay(day) { var x = ymd(day); return x.d + ' ' + MON[x.m - 1] + ' ' + x.y; }
  function fmtMonth(day) { var x = ymd(day); return MON[x.m - 1] + ' ' + x.y; }
  W.dmy = dmy; W.addMonths = addMonths; W.monthsBetween = monthsBetween; W.fmtDay = fmtDay; W.fmtMonth = fmtMonth; W.ymd = ymd; W.mk = mk; W.YEAR = YEAR;

  /* ---------- price series ---------- */
  /* raw: [{date:'dd-mm-yyyy', nav:'123.45'}] in any order. Returns {d:[days asc], p:[navs], jumps:[{day, pct}]}; bad rows are skipped and counted. */
  W.series = function (raw) {
    var rows = [], bad = 0, i;
    for (i = 0; i < raw.length; i++) {
      var d = dmy(raw[i].date), p = parseFloat(raw[i].nav);
      if (isNaN(d) || !isFinite(p) || p <= 0) { bad++; continue; }
      rows.push([d, p]);
    }
    rows.sort(function (a, b) { return a[0] - b[0]; });
    var D = [], P = [], jumps = [];
    for (i = 0; i < rows.length; i++) {
      if (D.length && D[D.length - 1] === rows[i][0]) { P[P.length - 1] = rows[i][1]; continue; }
      if (P.length) { var ch = rows[i][1] / P[P.length - 1] - 1; if (Math.abs(ch) > 0.35) jumps.push({ day: rows[i][0], pct: ch * 100 }); }
      D.push(rows[i][0]); P.push(rows[i][1]);
    }
    /* A fund's price never moves five-fold in a day. Such a step is a data fault (a misplaced decimal) or an unadjusted unit change, so prices on the wrong side are dropped:
       a short blip that returns to the earlier level is removed on its own, and a lasting level change drops everything before it. */
    var cuts = [], k = 1;
    while (k < P.length) {
      var rt = P[k] / P[k - 1];
      if (rt >= 5 || rt <= 0.2) {
        var back = -1, m;
        for (m = k + 1; m < Math.min(P.length, k + 15); m++) { var q = P[m] / P[k - 1]; if (q < 3 && q > 1 / 3) { back = m; break; } }
        if (back > 0) { cuts.push({ from: D[k], to: D[back - 1], n: back - k, kind: 'blip' }); D.splice(k, back - k); P.splice(k, back - k); }
        else { cuts.push({ from: D[0], to: D[k - 1], n: k, kind: 'level' }); D.splice(0, k); P.splice(0, k); k = 1; }
      } else k++;
    }
    jumps = [];
    for (i = 1; i < P.length; i++) { var c2 = P[i] / P[i - 1] - 1; if (Math.abs(c2) > 0.35) jumps.push({ day: D[i], pct: c2 * 100 }); }
    return { d: D, p: P, jumps: jumps, bad: bad, cuts: cuts };
  };
  /* last price on or before `day`; NaN if the series has not started */
  W.navOn = function (s, day) {
    var lo = 0, hi = s.d.length - 1, r = -1;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (s.d[mid] <= day) { r = mid; lo = mid + 1; } else hi = mid - 1; }
    return r < 0 ? NaN : s.p[r];
  };
  W.first = function (s) { return s.d[0]; };
  W.last = function (s) { return s.d[s.d.length - 1]; };

  /* ---------- lumpsum sizing ----------
     mode 'rate': first year's spending is `val` % of the lumpsum.  mode 'years': lumpsum = val years of first-year spending (zero real return).  mode 'amount': val rupees. */
  W.size = function (mode, val, spendThen) {
    if (mode === 'rate') return spendThen / (val / 100);
    if (mode === 'years') return spendThen * val;
    return val;
  };

  /* ---------- the simulation ----------
     o: {series:[...], weights:[... sum 1], start, end, corpus, spendNow, infl, rebalance, tax, trace} */
  W.simulate = function (o) {
    var n = o.series.length, i = (o.infl || 0) / 100, taxR = (o.tax || 0) / 100, start = o.start, end = o.end;
    var M = monthsBetween(start, end);
    function yearsTo(day) { return (end - day) / YEAR; }
    function price(f, day) { return W.navOn(o.series[f], day); }
    var units = [], basis = [], f, m, p0;
    for (f = 0; f < n; f++) { p0 = price(f, start); units.push(o.corpus * o.weights[f] / p0); basis.push(p0); }
    var totalW = 0, totalTax = 0, depleted = null, rows = [], events = [], minReal = { v: Infinity, day: start };
    var yrSpent = 0, yrTax = 0;
    function valueAt(day) { var v = 0, k; for (k = 0; k < n; k++) v += units[k] * price(k, day); return v; }
    function realAt(day, v) { return v * Math.pow(1 + i, yearsTo(day)); }
    function note(day) { var r = realAt(day, valueAt(day)); if (r < minReal.v) { minReal.v = r; minReal.day = day; } }
    function rebalance(day) {
      var pr = [], vals = [], V = 0, k;
      for (k = 0; k < n; k++) { pr.push(price(k, day)); vals.push(units[k] * pr[k]); V += vals[k]; }
      if (V <= 0) return;
      var excess = [], deficit = [], D = 0, net = 0, tax = 0;
      for (k = 0; k < n; k++) {
        var target = o.weights[k] * V, diff = vals[k] - target;
        if (diff > 1e-9) { var gainShare = Math.max(0, 1 - basis[k] / pr[k]), t = taxR * diff * gainShare; tax += t; net += diff - t; units[k] -= diff / pr[k]; excess.push(diff); deficit.push(0); }
        else { excess.push(0); deficit.push(-diff > 1e-9 ? -diff : 0); D += deficit[k]; }
      }
      if (D > 0) for (k = 0; k < n; k++) if (deficit[k] > 0) { var b = net * deficit[k] / D, nu = b / pr[k]; basis[k] = (units[k] * basis[k] + b) / (units[k] + nu); units[k] += nu; }
      totalTax += tax; yrTax += tax;
      if (o.trace) { var after = valueAt(day); events.push({ day: day, before: V, after: after, tax: tax, weights: units.map(function (u, q) { return u * pr[q] / after; }) }); }
    }
    function sell(day, need) {
      var V = 0, G = 0, k, pr = [];
      for (k = 0; k < n; k++) { pr.push(price(k, day)); V += units[k] * pr[k]; G += units[k] * Math.max(0, pr[k] - basis[k]); }
      if (V <= 1e-9) return 0;
      var avail = V - taxR * G, s = need / avail;
      if (s >= 1 - 1e-12) { totalTax += taxR * G; yrTax += taxR * G; for (k = 0; k < n; k++) units[k] = 0; return avail; }
      for (k = 0; k < n; k++) units[k] *= (1 - s);
      totalTax += s * taxR * G; yrTax += s * taxR * G;
      return need;
    }
    rows.push({ k: 0, day: start, value: o.corpus, real: realAt(start, o.corpus), spent: 0, tax: 0 });
    for (m = 0; m < M; m++) {
      var day = addMonths(start, m);
      if (o.rebalance && m > 0 && m % 12 === 0) rebalance(day);
      var need = (o.spendNow / 12) * Math.pow(1 + i, -yearsTo(day));
      if (need > 0) {
        var got = sell(day, need);
        totalW += got; yrSpent += got;
        if (got < need - 1e-6 && depleted == null) depleted = { month: m + 1, day: day };
      }
      note(day);
      if ((m + 1) % 12 === 0) {
        var dd = addMonths(start, m + 1), v = valueAt(dd);
        rows.push({ k: (m + 1) / 12, day: dd, value: v, real: realAt(dd, v), spent: yrSpent, tax: yrTax }); yrSpent = 0; yrTax = 0;
      }
    }
    var fin = valueAt(end);
    if (M % 12 !== 0 || end > addMonths(start, M)) rows.push({ k: (end - start) / YEAR, day: end, value: fin, real: fin, spent: yrSpent, tax: yrTax });
    else { rows[rows.length - 1].real = fin; }
    if (fin < minReal.v) { minReal.v = fin; minReal.day = end; }
    var fundStats = o.series.map(function (s, k) { var a = price(k, start), z = price(k, end); return { start: a, end: z, cagr: (Math.pow(z / a, YEAR / (end - start)) - 1) * 100, growth: (z / a - 1) * 100 }; });
    return {
      start: start, end: end, months: M, years: (end - start) / YEAR, corpus: o.corpus, finalValue: fin, finalReal: fin, totalWithdrawn: totalW, totalTax: totalTax,
      depleted: depleted, rows: rows, minReal: minReal, funds: fundStats, events: events, units: units
    };
  };

  /* ---------- a full scenario: picks the start day, sizes the lumpsum, runs it ----------
     o: {series, weights, end?, years|'max', spendNow, infl, sizeMode, sizeVal, rebalance, tax}
     Returns the simulation plus the notes about clamping. */
  W.scenario = function (o) {
    var n = o.series.length, i, firstAll = -Infinity, lastAll = Infinity;
    for (i = 0; i < n; i++) { firstAll = Math.max(firstAll, W.first(o.series[i])); lastAll = Math.min(lastAll, W.last(o.series[i])); }
    var end = o.end != null ? Math.min(o.end, lastAll) : lastAll;
    var notes = [], start;
    if (o.ago === 'max') start = firstAll;
    else {
      var want = addMonths(end, -12 * o.ago);
      if (want < firstAll) { start = firstAll; notes.push({ type: 'clamped', wanted: want, used: firstAll }); } else start = want;
      // use the first day with a price for every fund on or after the wanted day
      var cur = start, guard = 0;
      while (guard++ < 40) { var ok = true; for (i = 0; i < n; i++) if (isNaN(W.navOn(o.series[i], cur))) ok = false; if (ok) break; cur++; }
      start = cur;
    }
    if (end - start < 365) return { error: 'These funds do not have a full year of prices in common, so there is nothing to look back on yet.' };
    var spendThen = o.spendNow * Math.pow(1 + (o.infl || 0) / 100, -(end - start) / YEAR);
    var corpus = W.size(o.sizeMode, o.sizeVal, spendThen);
    var r = W.simulate({ series: o.series, weights: o.weights, start: start, end: end, corpus: corpus, spendNow: o.spendNow, infl: o.infl, rebalance: o.rebalance, tax: o.tax, trace: o.trace });
    r.spendThen = spendThen; r.startRate = spendThen / corpus * 100; r.notes = notes; r.firstAll = firstAll; r.lastAll = lastAll;
    return r;
  };

  /* ---------- the same plan started in other years ----------
     Every row keeps the starting withdrawal rate of the main scenario (so a row is the same plan, only the start year differs).
     Rows start on 1 January (or the first day all funds have prices) and need at least `minYears` of history. */
  W.rolling = function (o, startRate, minYears) {
    minYears = minYears || 5;
    var n = o.series.length, i, firstAll = -Infinity, lastAll = Infinity;
    for (i = 0; i < n; i++) { firstAll = Math.max(firstAll, W.first(o.series[i])); lastAll = Math.min(lastAll, W.last(o.series[i])); }
    var end = o.end != null ? Math.min(o.end, lastAll) : lastAll, y0 = ymd(firstAll).y, rows = [], y;
    for (y = y0; y <= ymd(end).y; y++) {
      var jan = mk(y, 1, 1), start = Math.max(jan, firstAll);
      if (jan < firstAll && y !== y0) continue;
      if (jan < firstAll) continue;
      if ((end - start) / YEAR < minYears) break;
      var spendThen = o.spendNow * Math.pow(1 + (o.infl || 0) / 100, -(end - start) / YEAR), corpus = spendThen / (startRate / 100);
      var r = W.simulate({ series: o.series, weights: o.weights, start: start, end: end, corpus: corpus, spendNow: o.spendNow, infl: o.infl, rebalance: o.rebalance, tax: o.tax });
      rows.push({ year: y, start: start, years: r.years, corpus: corpus, left: r.finalReal, depleted: r.depleted, withdrawn: r.totalWithdrawn });
    }
    return rows;
  };

  /* ---------- reading a mfapi history response ---------- */
  W.parseHistory = function (json) {
    if (!json || !Array.isArray(json.data) || !json.data.length) throw new Error('No prices came back for this fund.');
    var s = W.series(json.data);
    if (s.d.length < 30) throw new Error('This fund has too few prices to use.');
    var m = json.meta || {};
    return { code: m.scheme_code, name: m.scheme_name || '', house: m.fund_house || '', category: m.scheme_category || '', series: s };
  };
  /* names that are not growth options (their NAV leaves out payouts, which would understate the return) */
  W.isGrowth = function (name) { return !/\b(idcw|dividend|payout|reinvest|reinvestment|bonus|income distribution)\b/i.test(String(name).replace(/dividend yield/ig, '')); };

  if (typeof module !== 'undefined' && module.exports) module.exports = W; else root.WF = W;
})(typeof window !== 'undefined' ? window : this);

/* Findia "What if you had invested": the page. Search funds, split a lumpsum, look back with real price history. */
(function () {
  'use strict';
  var FC = window.FC, WF = window.WF, API = 'https://api.mfapi.in/mf/';
  var S = FC.short, I = FC.inr, root, out, timer;
  var H = {}, HERR = {}, HLOAD = {};
  var CATS = ['Liquid', 'Overnight', 'Short duration', 'Gilt', 'Index', 'Large cap', 'Flexi cap', 'Multi asset'];
  var MODES = { rate: { label: 'Starting withdrawal rate', unit2: '% of the lumpsum in the first year', def: 3, chips: [2, 2.5, 3, 4], min: 0.5, max: 25 },
                years: { label: 'Years of spending set aside', unit2: 'years of spending', def: 30, chips: [25, 30, 35, 40], min: 1, max: 200 },
                amount: { label: 'Lumpsum amount', unit: '\u20B9', def: 30000000, chips: null, min: 1000, max: 1e12 } };
  var state = { sp: 1000000, infl: 6, ago: '10', sm: 'rate', sv: { rate: 3, years: 30, amount: 30000000 }, rb: 'yes', tx: 12.5, plan: 'any' };
  function newSlot(w) { return { q: '', list: null, total: 0, tok: 0, fund: null, w: w, st: '', cands: [], shown: [], pos: 0, hidden: 0, unknown: 0, pre: '' }; }
  var slots = [newSlot(50), newSlot(50), newSlot(0)];
  var nSlots = 2, last = null;

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function parseNum(t) { var s = String(t).replace(/[\u20B9,\s]/g, '').replace(/%$/, ''); if (s === '' || s === '-' || s === '.') return NaN; return /^-?\d*\.?\d*$/.test(s) ? parseFloat(s) : NaN; }
  function nowDay() { return Math.floor(Date.now() / 86400000); }
  function pct(x, d) { return (x >= 0 ? '' : '\u2212') + Math.abs(x).toFixed(d == null ? 1 : d) + '%'; }

  /* ---------------- network and cache ---------------- */
  function getJson(url, ms) {
    return new Promise(function (res, rej) {
      var ctl = window.AbortController ? new AbortController() : null, done = false;
      var t = setTimeout(function () { if (done) return; done = true; if (ctl) ctl.abort(); rej(new Error('timeout')); }, ms || 30000);
      fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (j) { if (done) return; done = true; clearTimeout(t); res(j); }, function (e) { if (done) return; done = true; clearTimeout(t); rej(e); });
    });
  }
  function cacheGet(code) {
    try { var s = localStorage.getItem('fwi2:' + code); if (!s) return null; var o = JSON.parse(s); if (Date.now() - o.t > 864e5) return null;
      return { code: code, name: o.n, house: o.h, category: o.c, series: { d: o.d, p: o.p, jumps: o.j || [], bad: 0, cuts: o.x || [] } }; } catch (e) { return null; }
  }
  function cachePut(code, h) {
    try {
      var idx = JSON.parse(localStorage.getItem('fwi2:idx') || '[]').filter(function (x) { return x !== code; }); idx.push(code);
      while (idx.length > 8) localStorage.removeItem('fwi2:' + idx.shift());
      localStorage.setItem('fwi2:' + code, JSON.stringify({ t: Date.now(), n: h.name, h: h.house, c: h.category, d: h.series.d, p: h.series.p, j: h.series.jumps, x: h.series.cuts || [] }));
      localStorage.setItem('fwi2:idx', JSON.stringify(idx));
    } catch (e) { }
  }
  function ensureHistory(code) {
    code = String(code);
    if (H[code]) return Promise.resolve(H[code]);
    var c = cacheGet(code); if (c) { H[code] = c; noteMeta(code, c); return Promise.resolve(c); }
    if (HLOAD[code]) return HLOAD[code];
    delete HERR[code];
    HLOAD[code] = getJson(API + encodeURIComponent(code), 45000).then(function (j) { var h = WF.parseHistory(j); h.code = code; H[code] = h; cachePut(code, h); noteMeta(code, h); delete HLOAD[code]; return h; })
      .catch(function (e) { delete HLOAD[code]; HERR[code] = e; throw e; });
    return HLOAD[code];
  }
  function errText(e) {
    var m = e && e.message || '';
    if (/timeout/.test(m)) return 'The price service took too long to answer.';
    if (/HTTP 429/.test(m)) return 'The price service is busy right now (too many requests). Wait a minute and try again.';
    if (/HTTP/.test(m)) return 'The price service answered with an error (' + m + ').';
    if (/No prices|too few/.test(m)) return m;
    return 'We could not reach the fund price service (mfapi.in) from your browser. Check your connection and try again. If it keeps failing, the service may be down or blocking this site.';
  }

  /* ---------------- fund list, activity check, start dates ---------------- */
  var LIST_URL = 'https://api.mfapi.in/mf', ACTIVE_DAYS = 30, SHOW_MAX = 50, CHECK_MAX = 150, DATES_MAX = 12;
  var CAT = { list: null, p: null, failed: false }, LT = {}, LP = {}, META = {};
  try { LT = JSON.parse(localStorage.getItem('fwi2:lt') || '{}') || {}; META = JSON.parse(localStorage.getItem('fwi2:meta') || '{}') || {}; } catch (e) { LT = {}; META = {}; }
  function saveLT() {
    try {
      var keys = Object.keys(LT).filter(function (c) { return nowDay() - LT[c][3] <= 3; }), o = {};
      keys.sort(function (a, b) { return LT[b][3] - LT[a][3]; }).slice(0, 1500).forEach(function (c) { o[c] = LT[c]; });
      localStorage.setItem('fwi2:lt', JSON.stringify(o));
    } catch (e) { }
  }
  function noteMeta(code, h) {
    try { META[code] = [WF.first(h.series), WF.last(h.series)]; var ks = Object.keys(META); if (ks.length > 600) delete META[ks[0]]; localStorage.setItem('fwi2:meta', JSON.stringify(META)); } catch (e) { }
  }
  function isDirect(n) { return /direct/i.test(n); }
  function filterPlan(l) { return state.plan === 'direct' ? l.filter(function (x) { return isDirect(x.schemeName); }) : state.plan === 'regular' ? l.filter(function (x) { return !isDirect(x.schemeName); }) : l; }
  function byName(a, b) { return a.schemeName < b.schemeName ? -1 : a.schemeName > b.schemeName ? 1 : 0; }

  function catCacheGet() {
    try { var o = JSON.parse(localStorage.getItem('fwi2:cat') || 'null'); if (!o || nowDay() - o.t > 7 || typeof o.s !== 'string') return null;
      return o.s.split('\n').map(function (ln) { var i = ln.indexOf('|'); return { schemeCode: ln.slice(0, i), schemeName: ln.slice(i + 1), l: ln.slice(i + 1).toLowerCase() }; }); } catch (e) { return null; }
  }
  function catCachePut(l) {
    try { localStorage.setItem('fwi2:cat', JSON.stringify({ t: nowDay(), s: l.map(function (x) { return x.schemeCode + '|' + x.schemeName; }).join('\n') })); } catch (e) { }
  }
  function fetchCatalogue() {
    var out = [], off = 0, L = 2000, pages = 0, prevFirst = null;
    function next() {
      return getJson(LIST_URL + '?limit=' + L + '&offset=' + off, 45000).then(function (j) {
        var a = Array.isArray(j) ? j : (j && Array.isArray(j.data) ? j.data : null);
        if (!a) throw new Error('shape');
        if (!a.length) return out;
        var first = a[0] && a[0].schemeCode;
        if (prevFirst !== null && first === prevFirst) return out;      // the service ignored our offset: stop instead of looping
        prevFirst = first;
        a.forEach(function (x) { if (x && x.schemeCode != null && x.schemeName && WF.isGrowth(x.schemeName)) out.push({ schemeCode: String(x.schemeCode), schemeName: String(x.schemeName), l: String(x.schemeName).toLowerCase() }); });
        off += a.length; pages++;
        if (pages >= 40) return out;
        return new Promise(function (r) { setTimeout(r, 120); }).then(next);
      });
    }
    return next().then(function (l) { if (l.length < 30) throw new Error('shape'); return l; });
  }
  /* The fund list that ships with this site: growth options from AMFI's daily NAV file with a NAV in the last 30 days of that file. */
  function fetchSnapshot() {
    return getJson('fund-list.json', 45000).then(function (j) {
      if (!j || !Array.isArray(j.f) || j.f.length < 30 || !Array.isArray(j.cats) || !Array.isArray(j.amcs)) throw new Error('shape');
      CAT.snap = true; CAT.asof = j.asof; CAT.asofDay = j.asofDay; CAT.activeDays = j.activeDays || ACTIVE_DAYS;
      return j.f.map(function (r) {
        var c = j.cats[r[2]] || '', a = j.amcs[r[3]] || '';
        return { schemeCode: String(r[0]), schemeName: String(r[1]), cat: c, amc: a, last: r[4], l: (r[1] + ' ' + c + ' ' + a).toLowerCase() };
      });
    });
  }
  function paintListNote() {
    var n = root && root.querySelector('#wi-listnote'); if (!n) return;
    if (CAT.snap) { var age = nowDay() - CAT.asofDay; n.textContent = 'Fund list: AMFI\u2019s daily NAV file of ' + CAT.asof + '. It has growth options with a NAV in the last ' + CAT.activeDays + ' days of that file.' + (age > 10 ? ' This list is ' + age + ' days old, so a fund that closed recently may still appear.' : ''); }
    else if (CAT.list) n.textContent = 'Fund list: loaded from the price service (mfapi.in). Funds with no price in the last ' + ACTIVE_DAYS + ' days are left out.';
    else n.textContent = '';
  }
  function ensureCatalogue() {
    if (CAT.list) return Promise.resolve(CAT.list);
    if (CAT.p) return CAT.p;
    CAT.p = fetchSnapshot().catch(function () {
      CAT.snap = false;
      var c = catCacheGet(); if (c && c.length > 30) return c;
      return fetchCatalogue().then(function (l) { catCachePut(l); return l; });
    }).then(function (l) { CAT.list = l; CAT.p = null; paintListNote(); return l; }, function (e) { CAT.p = null; CAT.failed = true; throw e; });
    return CAT.p;
  }
  function latestInfo(code) {
    var c = LT[code]; if (c && nowDay() - c[3] <= 1) return Promise.resolve({ last: c[0], cat: c[1], house: c[2] });
    if (LP[code]) return LP[code];
    LP[code] = getJson(API + encodeURIComponent(code) + '/latest', 20000).then(function (j) {
      var best = NaN; ((j && j.data) || []).forEach(function (r) { var d = WF.dmy(r.date); if (!isNaN(d) && (isNaN(best) || d > best)) best = d; });
      if (isNaN(best)) throw new Error('no date');
      var m = (j && j.meta) || {}, o = { last: best, cat: m.scheme_category || '', house: m.fund_house || '' };
      LT[code] = [o.last, o.cat, o.house, nowDay()]; delete LP[code]; return o;
    }).catch(function (e) { delete LP[code]; throw e; });
    return LP[code];
  }

  function itemMeta(x) {
    var m = [], mt = META[x.schemeCode];
    if (x.amc) m.push(x.amc);
    if (x.cat) m.push(x.cat);
    if (x.last) m.push('Latest price ' + WF.fmtDay(x.last));
    if (mt) m.push('Prices from ' + WF.fmtDay(mt[0]));
    return m.join(' \u00B7 ');
  }
  function itemHtml(x, i) { var m = itemMeta(x); return '<li data-c="' + esc(x.schemeCode) + '"><button type="button" data-i="' + i + '"><span class="wi-n">' + esc(x.schemeName) + '</span>' + (m ? '<span class="wi-m">' + esc(m) + '</span>' : '') + '</button></li>'; }
  function paintList(k) {
    var s = slots[k], el = root.querySelector('[data-slot="' + k + '"]'); if (!el) return;
    var ul = el.querySelector('.wi-list'), top = ul.scrollTop, db = el.querySelector('[data-act="dates"]');
    ul.innerHTML = (s.list || []).map(itemHtml).join('');
    ul.scrollTop = top;
    el.querySelector('.wi-st').textContent = s.st || '';
    var need = (s.list || []).slice(0, DATES_MAX).filter(function (x) { return !META[x.schemeCode]; }).length;
    db.hidden = !(s.list && s.list.length && need);
  }
  function updateItem(k, code) {
    var s = slots[k], el = root.querySelector('[data-slot="' + k + '"]'); if (!el || !s.list) return;
    var li = el.querySelector('.wi-list li[data-c="' + code + '"]'); if (!li) return;
    var x = s.list.filter(function (z) { return z.schemeCode === code; })[0]; if (!x) return;
    var b = li.querySelector('button'), sp = b.querySelector('.wi-m'), m = itemMeta(x);
    if (!sp) { sp = document.createElement('span'); sp.className = 'wi-m'; b.appendChild(sp); }
    sp.textContent = m;
  }
  function loadDates(k) {
    var s = slots[k], tok = s.tok, items = (s.list || []).slice(0, DATES_MAX).filter(function (x) { return !META[x.schemeCode]; }), done = 0, i = 0;
    if (!items.length) return;
    var el = root.querySelector('[data-slot="' + k + '"]'), btn = el.querySelector('[data-act="dates"]'); btn.disabled = true;
    function say() { btn.textContent = 'Loading prices ' + done + ' of ' + items.length + '\u2026'; }
    say();
    function worker() {
      if (i >= items.length) return Promise.resolve();
      var x = items[i++];
      return ensureHistory(x.schemeCode).then(function () { done++; say(); updateItem(k, x.schemeCode); }, function () { done++; say(); }).then(worker);
    }
    Promise.all([worker(), worker(), worker()]).then(function () { btn.disabled = false; btn.textContent = 'Show start dates for the first ' + DATES_MAX + ' funds'; paintList(k); });
  }

  function finishList(k, tok) {
    var s = slots[k]; if (tok !== s.tok) return;
    var n = s.cands.length, sh = s.shown.length, t;
    if (!sh && s.hidden) t = 'All ' + s.hidden + ' matching funds have no price in the last ' + ACTIVE_DAYS + ' days, so none are listed.';
    else {
      t = (s.pos < n ? 'Showing the first ' + sh + ' of ' + n + ' funds that match. Type more of the name to narrow it down.' : sh + ' fund' + (sh === 1 ? '' : 's') + ' found.');
      if (s.hidden) t += ' ' + s.hidden + ' with no price in the last ' + ACTIVE_DAYS + ' days ' + (s.hidden === 1 ? 'was' : 'were') + ' left out.';
      if (s.unknown) t += ' We could not check ' + s.unknown + ' of them, so they are shown without a date.';
    }
    s.st = (s.pre ? s.pre + ' ' : '') + t; saveLT(); paintList(k);
  }
  function fillList(k, tok) {
    var s = slots[k];
    function step() {
      if (tok !== s.tok) return;
      if (s.shown.length >= SHOW_MAX || s.pos >= s.cands.length || s.pos >= CHECK_MAX) return finishList(k, tok);
      var batch = s.cands.slice(s.pos, s.pos + 12); s.pos += batch.length;
      Promise.all(batch.map(function (x) { return latestInfo(x.schemeCode).then(function (o) { return { x: x, o: o }; }, function () { return { x: x }; }); })).then(function (rs) {
        if (tok !== s.tok) return;
        rs.forEach(function (r) {
          if (!r.o) { s.unknown++; s.shown.push({ schemeCode: r.x.schemeCode, schemeName: r.x.schemeName }); }
          else if (nowDay() - r.o.last > ACTIVE_DAYS) s.hidden++;
          else s.shown.push({ schemeCode: r.x.schemeCode, schemeName: r.x.schemeName, last: r.o.last, cat: r.o.cat, amc: r.o.house });
        });
        s.list = s.shown.slice(0, SHOW_MAX); s.total = s.cands.length;
        s.st = 'Checking which funds are still active\u2026 (' + s.pos + ' of ' + Math.min(n(), CHECK_MAX) + ')'; paintList(k);
        step();
      });
    }
    function n() { return s.cands.length; }
    step();
  }

  /* ---------------- search ---------------- */
  function resetSearch(s) { s.tok++; s.list = null; s.cands = []; s.shown = []; s.pos = 0; s.hidden = 0; s.unknown = 0; s.pre = ''; s.total = 0; }
  function runLocal(k, tok, q) {
    var s = slots[k], toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    var l = filterPlan(CAT.list.filter(function (x) { for (var i = 0; i < toks.length; i++) if (x.l.indexOf(toks[i]) < 0) return false; return true; })).sort(byName);
    s.cands = l;
    if (!l.length) { s.st = 'Nothing matched. Try fewer or different words' + (state.plan !== 'any' ? ', or set the plan type to \u201CAny plan\u201D.' : '.'); paintList(k); return; }
    if (CAT.snap) { s.shown = l.slice(0, SHOW_MAX).map(function (x) { return { schemeCode: x.schemeCode, schemeName: x.schemeName, last: x.last, cat: x.cat, amc: x.amc }; }); s.list = s.shown; s.pos = s.shown.length; s.total = l.length; finishList(k, tok); return; }
    s.st = 'Checking which funds are still active\u2026'; paintList(k); fillList(k, tok);
  }
  function fallbackSearch(k, tok, q) {
    var s = slots[k];
    s.st = 'Searching\u2026'; paintList(k);
    getJson(API + 'search?q=' + encodeURIComponent(q), 25000).then(function (a) {
      if (tok !== s.tok) return;
      if (!Array.isArray(a)) a = [];
      var l = filterPlan(a.filter(function (x) { return x && x.schemeName && WF.isGrowth(x.schemeName); }).map(function (x) { return { schemeCode: String(x.schemeCode), schemeName: String(x.schemeName) }; })).sort(byName);
      s.cands = l;
      s.pre = 'The price service returned ' + a.length + ' fund' + (a.length === 1 ? '' : 's') + ' for this search.' + ([10, 20, 25, 50, 100].indexOf(a.length) > -1 ? ' It may cap its results, so add more words of the name to see others.' : '');
      if (!l.length) { s.st = s.pre + ' None is a growth option' + (state.plan !== 'any' ? ' in the plan type you chose' : '') + '. Try other words.'; paintList(k); return; }
      s.st = 'Checking which funds are still active\u2026'; paintList(k); fillList(k, tok);
    }, function (e) { if (tok !== s.tok) return; s.list = null; s.st = errText(e); paintList(k); });
  }
  function doSearch(k, immediate) {
    var s = slots[k], q = s.q.trim();
    clearTimeout(s.t);
    if (q.length < 3) { resetSearch(s); s.st = q.length ? 'Type at least 3 letters.' : ''; paintList(k); return; }
    var go = function () {
      resetSearch(s); var tok = s.tok;
      if (CAT.list) return runLocal(k, tok, q);
      if (CAT.failed) return fallbackSearch(k, tok, q);
      s.st = 'Loading the list of funds, once. The first time can take a few seconds\u2026'; paintList(k);
      ensureCatalogue().then(function () { if (tok === s.tok) runLocal(k, tok, q); }, function () { if (tok === s.tok) fallbackSearch(k, tok, q); });
    };
    if (immediate) go(); else s.t = setTimeout(go, 350);
  }
  function choose(k, code, name) {
    var s = slots[k]; s.tok++; s.fund = { code: String(code), name: name }; s.list = null; s.st = ''; s.q = '';
    var cnt = 0, j; for (j = 0; j < nSlots; j++) if (slots[j].fund) cnt++;
    if (cnt > 1 && !(s.w > 0)) makeEqual();
    paintAll(); loadFor(k); schedule();
  }
  /* The price service names a fund without its plan or option ("Motilal Oswal Midcap Fund"), while the AMFI list says Direct or Regular and Growth.
     So a name that came from the list is never replaced. A name restored from a link starts as a placeholder and is filled from the list when it is ready. */
  function listName(code) {
    if (!CAT.list) return '';
    if (!CAT.byCode) { CAT.byCode = {}; CAT.list.forEach(function (x) { CAT.byCode[x.schemeCode] = x.schemeName; }); }
    return CAT.byCode[code] || '';
  }
  function upgradeName(k, svcName) {
    var f = slots[k].fund; if (!f || !f.ph) return;
    var fn = listName(f.code);
    if (fn) { f.name = fn; f.ph = false; } else if (svcName) f.name = svcName;
  }
  function loadFor(k) {
    var f = slots[k].fund; if (!f) return;
    ensureHistory(f.code).then(function (h) { if (slots[k].fund && slots[k].fund.code === f.code) { upgradeName(k, h.name); paintSlot(k); schedule(); } },
      function () { paintSlot(k); schedule(); });
  }

  /* ---------------- form ---------------- */
  function slotHtml(k) {
    return '<div class="wi-slot" data-slot="' + k + '"' + (k >= nSlots ? ' hidden' : '') + '><div class="wi-slot-h"><b>Fund ' + (k + 1) + '</b>' + (k === 0 ? '' : ' <span class="fc-mini">optional</span>') + (k === 2 ? ' <button type="button" class="btn ghost small" data-act="drop3">Remove</button>' : '') + '</div>' +
      '<div class="wi-chosen" hidden></div>' +
      '<div class="wi-find"><div class="fcin"><input type="search" class="wi-q" autocomplete="off" aria-label="Search fund ' + (k + 1) + ' by name" placeholder="Search by name, for example liquid, index or flexi"></div>' +
      '<div class="fcc wi-cats" role="group" aria-label="Quick searches">' + CATS.map(function (c) { return '<button type="button" data-q="' + c + '">' + c + '</button>'; }).join('') + '</div>' +
      '<div class="fch2 wi-st" role="status"></div><ul class="wi-list" tabindex="-1"></ul><button type="button" class="btn ghost small wi-dates" data-act="dates" hidden>Show start dates for the first 12 funds</button><div class="fch2 wi-dnote">The price service does not publish start dates, so this loads each fund\u2019s price history (a few MB in all).</div></div>' +
      '<div class="fcf wi-wf"><label for="wi-w' + k + '">Share of the lumpsum</label><div class="fcin"><input id="wi-w' + k + '" type="text" inputmode="decimal" autocomplete="off"><span class="u2">%</span></div></div></div>';
  }
  function buildForm() {
    var mo = MODES[state.sm];
    return '<div class="fc-in"><h2 class="fc-h">Your numbers</h2>' +
      '<div class="fcf"><label for="wi-sp">Your yearly spending today</label><div class="fcin"><span class="u">\u20B9</span><input id="wi-sp" type="text" inputmode="decimal" autocomplete="off"></div><div class="fch" id="wi-sp-h"></div><div class="fce" id="wi-sp-e" role="alert"></div><div class="fch2">What you spend in a year, at today\u2019s prices. We bring it back to what it would have been then.</div></div>' +
      '<div class="fcf"><label for="wi-infl">Inflation, a year</label><div class="fcin"><input id="wi-infl" type="text" inputmode="decimal" autocomplete="off"><span class="u2">%</span></div><div class="fce" id="wi-infl-e" role="alert"></div><div class="fch2">Used to scale spending back in time and to show every amount in today\u2019s money.</div></div>' +
      '<div class="fcf"><label for="wi-ago">When would you have started?</label><select id="wi-ago"><option value="5">5 years ago</option><option value="10">10 years ago</option><option value="15">15 years ago</option><option value="20">20 years ago</option><option value="25">25 years ago</option><option value="max">As far back as the funds allow</option></select><div class="fch2">If a fund is younger than this, we start on the first day all your funds have prices.</div></div>' +
      '<div class="fcf"><label for="wi-sm">How big is the lumpsum?</label><select id="wi-sm"><option value="rate">Set by a starting withdrawal rate</option><option value="years">Set by years of spending</option><option value="amount">A rupee amount I choose</option></select><div class="fch2" id="wi-sm-h"></div></div>' +
      '<div class="fcf"><label for="wi-sv" id="wi-sv-l">' + esc(mo.label) + '</label><div class="fcin"><span class="u" id="wi-sv-u"></span><input id="wi-sv" type="text" inputmode="decimal" autocomplete="off"><span class="u2" id="wi-sv-u2"></span></div><div class="fcc" id="wi-sv-c" role="group" aria-label="Quick picks"></div><div class="fch" id="wi-sv-h"></div><div class="fce" id="wi-sv-e" role="alert"></div></div>' +
      '<h3 class="wi-sec">Your funds</h3>' +
      '<div class="fcf"><label for="wi-plan">Plan type to show in the search</label><select id="wi-plan"><option value="any">Any plan</option><option value="regular">Regular plans only</option><option value="direct">Direct plans only</option></select><div class="fch2">Direct plans only began in 2013. For a look back of 15 years or more, pick Regular plans. We list growth options only.</div><div class="fch2" id="wi-listnote"></div></div>' +
      slots.map(function (_, k) { return slotHtml(k); }).join('') +
      '<div class="fce" id="wi-w-e" role="alert"></div>' +
      '<div class="wi-adds"><button type="button" class="btn ghost small" data-act="add3" hidden>Add a third fund</button> <button type="button" class="btn ghost small" data-act="equal" hidden>Make the shares equal</button></div>' +
      '<h3 class="wi-sec">Options</h3>' +
      '<div class="fcf"><label for="wi-rb">Bring the mix back to your split every year?</label><select id="wi-rb"><option value="yes">Yes, once a year</option><option value="no">No, let it drift</option></select><div class="fch2">Rebalancing sells what grew and buys what lagged. Tax on the gains it sells is counted.</div></div>' +
      '<div class="fcf"><label for="wi-tx">Tax on gains when units are sold</label><div class="fcin"><input id="wi-tx" type="text" inputmode="decimal" autocomplete="off"><span class="u2">%</span></div><div class="fce" id="wi-tx-e" role="alert"></div><div class="fch2">A flat rate on the gain in each sale. Real tax rules depend on the fund type, how long you held it and your income. Enter 0 to ignore tax.</div></div>' +
      '<div class="fc-act"><button type="button" class="btn ghost small" id="wi-reset">Reset to the example</button> <a class="btn green small wi-jump" href="#wi-out">See your result</a></div></div>';
  }

  function paintSlot(k) {
    var s = slots[k], el = root.querySelector('[data-slot="' + k + '"]'); if (!el) return;
    el.hidden = k >= nSlots;
    var ch = el.querySelector('.wi-chosen'), fd = el.querySelector('.wi-find'), wf = el.querySelector('.wi-wf');
    if (s.fund) {
      var h = H[s.fund.code], er = HERR[s.fund.code], st;
      if (h) st = 'Prices from ' + WF.fmtDay(WF.first(h.series)) + ' to ' + WF.fmtDay(WF.last(h.series)) + '.';
      else if (er) st = errText(er) + ' <button type="button" class="btn ghost small" data-act="retry">Try again</button>';
      else st = 'Loading prices\u2026';
      ch.hidden = false; fd.hidden = true;
      ch.innerHTML = '<div class="wi-name">' + esc(s.fund.name) + '</div><div class="fch2">' + st + '</div><button type="button" class="btn ghost small" data-act="change">Change fund</button>';
    } else {
      ch.hidden = true; fd.hidden = false;
      var inp = fd.querySelector('.wi-q'); if (document.activeElement !== inp) inp.value = s.q;
      paintList(k);
    }
    var wi = el.querySelector('#wi-w' + k); if (document.activeElement !== wi) wi.value = s.w ? String(s.w) : '';
    var chosen = slots.filter(function (z, j) { return j < nSlots && z.fund; });
    root.querySelector('[data-act="add3"]').hidden = !(nSlots === 2);
    root.querySelector('[data-act="equal"]').hidden = !(chosen.length > 1);
    el.querySelectorAll('.wi-wf').forEach(function (w) { w.hidden = (chosen.length <= 1 && s.fund) || !s.fund; });
  }
  function paintAll() { for (var k = 0; k < 3; k++) paintSlot(k); }

  function makeEqual() {
    var idx = []; for (var k = 0; k < nSlots; k++) if (slots[k].fund) idx.push(k);
    if (!idx.length) idx = [0, 1].slice(0, nSlots);
    var base = Math.floor(100 / idx.length * 100) / 100, rem = Math.round((100 - base * idx.length) * 100) / 100;
    idx.forEach(function (k, j) { slots[k].w = Math.round((base + (j === 0 ? rem : 0)) * 100) / 100; });
    paintAll();
  }

  /* ---------------- reading the form ---------------- */
  function setErr(id, msg) { var e = root.querySelector('#' + id); if (e) e.textContent = msg || ''; var inp = root.querySelector('#' + id.replace(/-e$/, '')); if (inp) { if (msg) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid'); } }
  function readNumbers() {
    var ok = true, mo = MODES[state.sm], v;
    v = state.sp; if (!(v >= 1000 && v <= 1e10)) { setErr('wi-sp-e', 'Enter a yearly amount between \u20B91,000 and \u20B91,000 crore.'); ok = false; } else setErr('wi-sp-e', '');
    v = state.infl; if (!(v >= 0 && v <= 15)) { setErr('wi-infl-e', 'Enter inflation between 0% and 15%.'); ok = false; } else setErr('wi-infl-e', '');
    v = state.sv[state.sm]; if (!(v >= mo.min && v <= mo.max)) { setErr('wi-sv-e', 'Enter a number between ' + FC.group(mo.min) + ' and ' + FC.group(mo.max) + '.'); ok = false; } else setErr('wi-sv-e', '');
    v = state.tx; if (!(v >= 0 && v <= 45)) { setErr('wi-tx-e', 'Enter a tax rate between 0% and 45%.'); ok = false; } else setErr('wi-tx-e', '');
    return ok;
  }
  function hints() {
    var h = root.querySelector('#wi-sp-h'); h.textContent = state.sp >= 1000 ? FC.words(state.sp) : '';
    var mo = MODES[state.sm], el = root.querySelector('#wi-sv-h');
    el.textContent = (state.sm === 'amount' && state.sv.amount >= 1000) ? FC.words(state.sv.amount) : '';
    root.querySelector('#wi-sv-l').textContent = mo.label;
    root.querySelector('#wi-sv-u').textContent = mo.unit || ''; root.querySelector('#wi-sv-u2').textContent = mo.unit2 || '';
    root.querySelector('#wi-sv-c').innerHTML = mo.chips ? mo.chips.map(function (c) { return '<button type="button" data-c="' + c + '">' + c + (state.sm === 'rate' ? '%' : ' years') + '</button>'; }).join('') : '';
    root.querySelector('#wi-sm-h').textContent = state.sm === 'rate' ? 'The lumpsum is sized so that your first year\u2019s spending (at the prices of that time) is this share of it. 2% to 3% is on the careful side.'
      : state.sm === 'years' ? 'Set aside this many years of your spending then. A lumpsum that only matches your spending over the years, with no growth after inflation, is the break-even case. Anything more has to come from the funds.'
      : 'You choose the rupee amount invested on the start day. We still bring your spending back to what it was then.';
  }

  /* ---------------- run ---------------- */
  function schedule() { clearTimeout(timer); timer = setTimeout(run, 250); }
  function emptyMsg(t) { out.innerHTML = '<div class="fc-empty" role="status">' + t + '</div>'; last = null; }
  function run() {
    hints(); updateUrl();
    var ok = readNumbers(), k, chosen = [];
    for (k = 0; k < nSlots; k++) if (slots[k].fund) chosen.push(k);
    setErr('wi-w-e', '');
    if (!ok) return emptyMsg('Fix the box marked in red and your result will appear here.');
    if (!chosen.length) return emptyMsg('Pick a fund to begin. Search by name or tap one of the quick searches. Two funds, for example one with mostly shares and one with mostly bonds, make this more interesting.');
    var loading = false, failed = false;
    chosen.forEach(function (j) { var c = slots[j].fund.code; if (!H[c]) { if (HERR[c]) failed = true; else loading = true; } });
    if (failed) return emptyMsg('We could not load the prices for one of your funds. Use \u201CTry again\u201D under it, or choose another fund.');
    if (loading) return emptyMsg('Loading price history\u2026 this can take a few seconds for older funds.');
    var w = [];
    if (chosen.length === 1) w = [1];
    else {
      var sum = 0, bad = false; chosen.forEach(function (j) { var x = slots[j].w; if (!(x >= 0)) bad = true; sum += (x || 0); });
      if (bad || Math.abs(sum - 100) > 0.01) { setErr('wi-w-e', 'The shares add up to ' + (Math.round(sum * 100) / 100) + '%. They need to add up to 100%.'); return emptyMsg('Make the shares add up to 100%, or tap \u201CMake the shares equal\u201D.'); }
      w = chosen.map(function (j) { return slots[j].w / 100; });
    }
    var series = chosen.map(function (j) { return H[slots[j].fund.code].series; });
    var o = { series: series, weights: w, ago: state.ago === 'max' ? 'max' : +state.ago, spendNow: state.sp, infl: state.infl, sizeMode: state.sm, sizeVal: state.sv[state.sm], rebalance: state.rb === 'yes' && chosen.length > 1, tax: state.tx };
    var r = WF.scenario(o);
    if (r.error) return emptyMsg(esc(r.error));
    var roll = WF.rolling({ series: series, weights: w, spendNow: state.sp, infl: state.infl, rebalance: o.rebalance, tax: state.tx }, r.startRate, 5);
    last = { r: r, roll: roll, names: chosen.map(function (j) { return slots[j].fund.name; }), w: w, o: o };
    render();
  }

  function render() {
    var r = last.r, roll = last.roll, names = last.names, w = last.w, h = '', k;
    var startReal = r.rows[0].real, dep = r.depleted;
    h += '<div class="fc-cards">';
    if (dep) {
      var months = dep.month - 1, yy = Math.floor(months / 12), mm = months % 12;
      h += '<div class="fc-card main warn"><div class="fc-l">The money would have run out</div><div class="fc-v">' + WF.fmtMonth(dep.day) + '</div><div class="fc-s">' + (yy ? yy + ' year' + (yy > 1 ? 's' : '') : '') + (yy && mm ? ' ' : '') + (mm ? mm + ' month' + (mm > 1 ? 's' : '') : '') + (!yy && !mm ? 'under a month' : '') + ' after the start, with a lumpsum of ' + S(r.corpus) + ' on ' + WF.fmtDay(r.start) + '.</div></div>';
    } else {
      h += '<div class="fc-card main"><div class="fc-l">Money left on ' + WF.fmtDay(r.end) + '</div><div class="fc-v">' + S(r.finalValue) + '</div><div class="fc-s">This is in today\u2019s money, after every year\u2019s spending and ' + S(r.totalTax) + ' of tax. You started with ' + S(r.corpus) + ' on ' + WF.fmtDay(r.start) + ', which is ' + S(startReal) + ' in today\u2019s money.</div></div>';
    }
    h += card('Lumpsum you would have needed then', S(r.corpus), 'A starting withdrawal rate of ' + r.startRate.toFixed(2) + '%.');
    h += card('Your spending then', S(r.spendThen) + ' a year', S(state.sp) + ' today, scaled back at ' + state.infl + '% a year.');
    h += card('Total taken out for spending', S(r.totalWithdrawn), 'Over ' + r.years.toFixed(1) + ' years, not adjusted for inflation.');
    h += card('Lowest your money got', S(r.minReal.v), 'In today\u2019s money, around ' + WF.fmtMonth(r.minReal.day) + '.');
    h += card('Tax paid on sales', S(r.totalTax), state.tx > 0 ? 'At a flat ' + state.tx + '% on gains. A rough guide only.' : 'Tax was ignored.', 'A rough guide only. This uses the one flat rate you entered for every year. Tax rates, slabs and rules on fund gains were different in earlier years (for example lower rates and different holding-period rules), and they depend on the type of fund, how long you held it and your income. So the real tax would have been different, and so would the money left.');
    h += '</div>';
    var nh = '';
    r.notes.forEach(function (n) { if (n.type === 'clamped') nh += '<p class="fc-note"><b>Start date.</b> You asked for ' + WF.fmtDay(n.wanted) + ', but your funds only have prices in common from ' + WF.fmtDay(n.used) + ', so the look back starts then.</p>'; });
    last.o.series.forEach(function (s, i) { (s.cuts || []).forEach(function (c) { nh += '<p class="fc-note"><b>Prices left out.</b> ' + esc(names[i]) + ': the price service shows ' + (c.kind === 'blip' ? c.n + ' price' + (c.n > 1 ? 's' : '') + ' around ' + WF.fmtDay(c.from) : 'prices from ' + WF.fmtDay(c.from) + ' to ' + WF.fmtDay(c.to)) + ' that sit at a wildly different level from the rest (a fund price does not move five-fold in a day). They look like a data fault, so they were left out and the look back uses the rest.</p>'; }); });
    r.funds.forEach(function (f, i) { if (f.cagr > 35) nh += '<p class="fc-note"><b>Check the data.</b> ' + esc(names[i]) + ' shows a price growth of ' + f.cagr.toFixed(0) + '% a year, which no ordinary fund delivers over years. The price history probably has a fault, so do not rely on this result. Choose another fund or a different start.</p>'; });
    if (r.funds.length > 1) { var fs = last.o.series.map(function (s2) { return WF.first(s2); }), mn = Math.min.apply(null, fs), mx = Math.max.apply(null, fs);
      if (mx - mn > 30) { var ys = fs.indexOf(mx); nh += '<p class="fc-note"><b>Funds that began on different dates.</b> ' + esc(names[ys]) + ' is the youngest, with prices only from ' + WF.fmtDay(mx) + '. A look back needs prices for every fund, so it starts on that date, and the older fund\u2019s earlier history is not used. Funds that began earlier would give a longer look back.</p>'; } }
    if (nowDay() - r.end > 45) nh += '<p class="fc-note"><b>Prices stop early.</b> The latest price for at least one of your funds is dated ' + WF.fmtDay(r.end) + ', which is not recent. The fund may have merged or closed, so the look back ends there.</p>';
    last.o.series.forEach(function (s, i) { var js = s.jumps.filter(function (x) { return x.day >= r.start && x.day <= r.end; }); if (js.length) nh += '<p class="fc-note"><b>Check the data.</b> ' + esc(names[i]) + ' shows a one-day price change above 35% on ' + WF.fmtDay(js[0].day) + (js.length > 1 ? ' and ' + (js.length - 1) + ' other day' + (js.length > 2 ? 's' : '') : '') + '. That can be a data error or a merger. Treat the result with care.</p>'; });
    h += nh;
    var ds = r.rows.map(function (x) { return x.real; });
    h += '<figure class="fc-fig"><div class="fc-leg" id="wi-leg"></div><div class="fc-svgw" id="wi-svg"></div><figcaption>Your money over the years, shown in today\u2019s money, against what you started with in today\u2019s money. Horizontal axis: calendar years.</figcaption></figure>';
    /* funds table */
    h += '<div class="fc-sens"><h3>The funds in this look back</h3><div class="fc-tw"><table><thead><tr><th>Fund</th><th>Share</th><th>Price growth a year</th><th>Price on start day</th><th>Price on end day</th></tr></thead><tbody>' +
      names.map(function (n, i) { var f = r.funds[i]; return '<tr><td>' + esc(n) + '<div class="fc-s">Prices from ' + WF.fmtDay(WF.first(last.o.series[i])) + '</div></td><td>' + (w[i] * 100).toFixed(w[i] * 100 % 1 ? 1 : 0) + '%</td><td>' + pct(f.cagr) + '</td><td>' + f.start.toFixed(2) + '</td><td>' + f.end.toFixed(2) + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
    /* rolling */
    if (roll.length >= 3) {
      var lasted = roll.filter(function (x) { return !x.depleted; }).length;
      h += '<div class="fc-sens"><h3>The same plan started in other years</h3><p class="fc-note">Each row keeps your ' + r.startRate.toFixed(2) + '% starting rate and the same split, and only changes the year you begin (1 January, or the first day all your funds have prices). The money lasted to the end in <b>' + lasted + ' of ' + roll.length + '</b> of these starts. The rows overlap a great deal, so they are not independent tests.</p>' +
        '<details class="fc-tab"><summary>See every start year</summary><div class="fc-tw"><table><thead><tr><th>Start year</th><th>Years</th><th>Lumpsum then</th><th>Left, in today\u2019s money</th><th>Result</th></tr></thead><tbody>' +
        roll.map(function (x) { return '<tr><td>' + x.year + '</td><td>' + x.years.toFixed(1) + '</td><td>' + I(x.corpus) + '</td><td>' + I(x.left) + '</td><td>' + (x.depleted ? 'Ran out in ' + WF.fmtMonth(x.depleted.day) : 'Lasted') + '</td></tr>'; }).join('') + '</tbody></table></div></details></div>';
    }
    h += '<p class="fc-note">This looks back at the funds you chose. It is not a forecast and not a recommendation of any fund, and past returns do not tell you what comes next. Funds that merged or closed are not in the list, which flatters the funds that remain. Prices are after the fund\u2019s running costs, and the tax is one flat rate, so real tax will differ. To choose funds or a plan for yourself, speak to a SEBI-registered investment adviser.</p>';
    /* year table */
    h += '<details class="fc-tab"><summary>Year by year table</summary><div class="fc-tw"><table><thead><tr><th>Year</th><th>Date</th><th>Value then</th><th>In today\u2019s money</th><th>Taken out that year</th><th>Tax that year</th></tr></thead><tbody>' +
      r.rows.map(function (x, i) { return '<tr><td>' + (i === r.rows.length - 1 && x.k % 1 ? x.k.toFixed(1) : Math.round(x.k)) + '</td><td>' + WF.fmtDay(x.day) + '</td><td>' + I(x.value) + '</td><td>' + I(x.real) + '</td><td>' + I(x.spent) + '</td><td>' + I(x.tax) + '</td></tr>'; }).join('') + '</tbody></table></div><button type="button" class="btn ghost small" id="wi-csv">Download as CSV</button></details>';
    h += '<div class="fc-act2"><button type="button" class="btn ghost small" id="wi-copy">Copy a link to this result</button><span class="fc-mini">The link holds your fund codes and numbers. Opening it fetches the prices again.</span></div>';
    out.innerHTML = h;
    FC.drawChart({ type: 'lines', x: r.rows.map(function (x) { return String(WF.ymd(x.day).y); }), tipPrefix: '', desc: 'Money left over the years in today\u2019s money, compared with the starting lumpsum in today\u2019s money.',
      series: [{ name: 'Your money, in today\u2019s money', vals: ds, c: 'b' }, { name: 'Starting lumpsum, in today\u2019s money', vals: ds.map(function () { return startReal; }), c: 'a', dash: true }] }, out.querySelector('#wi-svg'), out.querySelector('#wi-leg'));
    var csv = out.querySelector('#wi-csv'); if (csv) csv.addEventListener('click', downloadCsv);
    var cp = out.querySelector('#wi-copy'); if (cp) cp.addEventListener('click', copyLink);
    window.dispatchEvent(new Event('fc-rendered'));
  }
  function card(l, v, s, tip) { return '<div class="fc-card"' + (tip ? ' title="' + esc(tip) + '" tabindex="0" style="cursor:help"' : '') + '><div class="fc-l">' + esc(l) + '</div><div class="fc-v">' + esc(v) + '</div>' + (s ? '<div class="fc-s">' + esc(s) + '</div>' : '') + '</div>'; }

  /* ---------------- link, csv ---------------- */
  function updateUrl() {
    try {
      var q = [], k;
      for (k = 0; k < nSlots; k++) if (slots[k].fund) { q.push('f' + (q.filter(function (x) { return x[0] === 'f'; }).length + 1) + '=' + encodeURIComponent(slots[k].fund.code)); }
      var fi = 0; for (k = 0; k < nSlots; k++) if (slots[k].fund) { fi++; q.push('w' + fi + '=' + slots[k].w); }
      q.push('sp=' + state.sp, 'in=' + state.infl, 'ago=' + state.ago, 'sm=' + state.sm, 'sv=' + state.sv[state.sm], 'rb=' + state.rb, 'tx=' + state.tx, 'plan=' + state.plan);
      history.replaceState(null, '', location.pathname + '?' + q.join('&'));
    } catch (e) { }
  }
  function readUrl() {
    var codes = [];
    try {
      var p = new URLSearchParams(location.search), x;
      function num(key, fn) { if (p.has(key)) { var v = parseFloat(p.get(key)); if (!isNaN(v)) fn(v); } }
      num('sp', function (v) { state.sp = v; }); num('in', function (v) { state.infl = v; }); num('tx', function (v) { state.tx = v; });
      if (p.has('ago') && /^(5|10|15|20|25|max)$/.test(p.get('ago'))) state.ago = p.get('ago');
      if (p.has('sm') && MODES[p.get('sm')]) { state.sm = p.get('sm'); num('sv', function (v) { state.sv[state.sm] = v; }); }
      if (p.has('rb') && /^(yes|no)$/.test(p.get('rb'))) state.rb = p.get('rb');
      if (p.has('plan') && /^(any|direct|regular)$/.test(p.get('plan'))) state.plan = p.get('plan');
      for (var i = 1; i <= 3; i++) { x = p.get('f' + i); if (x && /^\d{3,9}$/.test(x)) { codes.push([x, parseFloat(p.get('w' + i))]); } }
    } catch (e) { }
    return codes;
  }
  function toast(msg) {
    var t = document.querySelector('.fc-toast'); if (!t) { t = document.createElement('div'); t.className = 'fc-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function copyLink() {
    var url = location.href;
    function fb() { try { var ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); toast('Link copied'); } catch (e) { window.prompt('Copy this link:', url); } }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { toast('Link copied'); }, fb); else fb();
  }
  function downloadCsv() {
    if (!last) return;
    var L = ['"Year","Date","Value then","In today\'s money","Taken out that year","Tax that year"'];
    last.r.rows.forEach(function (x) { L.push([x.k.toFixed(2), '"' + WF.fmtDay(x.day) + '"', Math.round(x.value), Math.round(x.real), Math.round(x.spent), Math.round(x.tax)].join(',')); });
    var blob = new Blob([L.join('\r\n')], { type: 'text/csv' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'findia-what-if-invested.csv'; document.body.appendChild(a); a.click(); document.body.removeChild(a); setTimeout(function () { URL.revokeObjectURL(a.href); }, 500);
  }

  /* ---------------- wiring ---------------- */
  function fmtMoney(x) { return FC.group(x); }
  function syncFields() {
    root.querySelector('#wi-sp').value = fmtMoney(state.sp);
    root.querySelector('#wi-infl').value = String(state.infl);
    root.querySelector('#wi-ago').value = state.ago;
    root.querySelector('#wi-sm').value = state.sm;
    root.querySelector('#wi-rb').value = state.rb;
    root.querySelector('#wi-tx').value = String(state.tx);
    root.querySelector('#wi-plan').value = state.plan;
    var v = state.sv[state.sm]; root.querySelector('#wi-sv').value = state.sm === 'amount' ? fmtMoney(v) : String(v);
  }
  function bind(id, fn, fmt) {
    var n = root.querySelector('#' + id);
    n.addEventListener('input', function () { fn(parseNum(n.value)); schedule(); });
    if (fmt) n.addEventListener('blur', function () { var v = fmt(); if (v != null) n.value = v; });
  }
  function init() {
    root = document.getElementById('wi-app'); if (!root) return;
    var fromUrl = readUrl();
    root.innerHTML = '<div class="fc wi"><div class="fc-left">' + buildForm() + '</div><div class="fc-right" id="wi-out" aria-live="polite"></div></div>';
    out = root.querySelector('#wi-out');
    if (fromUrl.length) { nSlots = Math.max(2, fromUrl.length); fromUrl.forEach(function (c, i) { slots[i].fund = { code: c[0], name: 'Fund ' + c[0], ph: true }; slots[i].w = isNaN(c[1]) ? Math.round(100 / fromUrl.length) : c[1]; }); }
    syncFields(); hints();
    bind('wi-sp', function (v) { state.sp = v; }, function () { return state.sp >= 0 ? fmtMoney(state.sp) : null; });
    bind('wi-infl', function (v) { state.infl = v; });
    bind('wi-tx', function (v) { state.tx = v; });
    bind('wi-sv', function (v) { state.sv[state.sm] = v; }, function () { var v = state.sv[state.sm]; return v >= 0 && state.sm === 'amount' ? fmtMoney(v) : null; });
    root.querySelector('#wi-ago').addEventListener('change', function (e) { state.ago = e.target.value; schedule(); });
    root.querySelector('#wi-rb').addEventListener('change', function (e) { state.rb = e.target.value; schedule(); });
    root.querySelector('#wi-plan').addEventListener('change', function (e) { state.plan = e.target.value; for (var k = 0; k < 3; k++) if (!slots[k].fund && slots[k].q.trim().length >= 3) doSearch(k, true); schedule(); });
    root.querySelector('#wi-sm').addEventListener('change', function (e) { state.sm = e.target.value; syncFields(); schedule(); });
    root.querySelector('#wi-sv-c').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; state.sv[state.sm] = parseFloat(b.getAttribute('data-c')); syncFields(); schedule(); });
    root.querySelector('#wi-reset').addEventListener('click', function () {
      state = { sp: 1000000, infl: 6, ago: '10', sm: 'rate', sv: { rate: 3, years: 30, amount: 30000000 }, rb: 'yes', tx: 12.5, plan: 'any' };
      nSlots = 2; slots.forEach(function (s, i) { resetSearch(s); s.q = ''; s.fund = null; s.st = ''; s.w = i < 2 ? 50 : 0; });
      syncFields(); paintAll(); schedule();
    });
    for (var k = 0; k < 3; k++) (function (k) {
      var el = root.querySelector('[data-slot="' + k + '"]');
      el.querySelector('.wi-q').addEventListener('input', function (e) { slots[k].q = e.target.value; doSearch(k, false); });
      el.querySelector('.wi-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doSearch(k, true); } });
      el.querySelector('.wi-cats').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; slots[k].q = b.getAttribute('data-q'); el.querySelector('.wi-q').value = slots[k].q; doSearch(k, true); });
      el.querySelector('[data-act="dates"]').addEventListener('click', function () { loadDates(k); });
      el.querySelector('.wi-list').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; var x = slots[k].list[+b.getAttribute('data-i')]; if (x) choose(k, x.schemeCode, x.schemeName); });
      el.querySelector('.wi-chosen').addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return; var a = b.getAttribute('data-act');
        if (a === 'change') { slots[k].fund = null; slots[k].list = null; slots[k].st = ''; paintAll(); var qi = el.querySelector('.wi-q'); if (qi) qi.focus(); schedule(); }
        if (a === 'retry') { var c = slots[k].fund.code; delete HERR[c]; paintSlot(k); loadFor(k); }
      });
      var wi = el.querySelector('#wi-w' + k);
      wi.addEventListener('input', function () { var v = parseNum(wi.value); slots[k].w = isNaN(v) ? NaN : v; schedule(); });
    })(k);
    root.querySelector('[data-act="add3"]').addEventListener('click', function () { nSlots = 3; makeEqual(); paintAll(); schedule(); });
    root.querySelector('[data-act="equal"]').addEventListener('click', function () { makeEqual(); schedule(); });
    root.querySelector('[data-slot="2"] [data-act="drop3"]').addEventListener('click', function () { nSlots = 2; slots[2].fund = null; slots[2].w = 0; resetSearch(slots[2]); slots[2].q = ''; slots[2].st = ''; makeEqual(); paintAll(); schedule(); });
    paintAll();
    slots.forEach(function (s, i) { if (s.fund) loadFor(i); });
    ensureCatalogue().then(function () { slots.forEach(function (sl, i) { if (sl.fund && sl.fund.ph) { upgradeName(i, ''); paintSlot(i); } }); schedule(); }, function () { });
    run();
  }
  window.WFUI = { H: H, state: state, slots: slots };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
