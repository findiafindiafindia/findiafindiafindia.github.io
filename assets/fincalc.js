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

  /* ---------- Regular plan against direct plan ----------
     p: {mode: 'lump'|'sip', amount, ret (yearly return of the direct plan), gap (extra yearly cost of the regular plan, in percentage points), years, infl}
     The regular plan earns the same gross return but pays the higher expense ratio, so its yearly return is ret - gap. */
  FC.regdirect = function (p) {
    var net = p.ret - p.gap;
    function one(r, y) { return p.mode === 'sip' ? FC.sip({ monthly: p.amount, ret: r, years: y, stepType: 'none', infl: p.infl }) : FC.lumpsum({ amount: p.amount, ret: r, years: y, infl: p.infl }); }
    var d = one(p.ret, p.years), g = one(net, p.years), rows = [];
    for (var i = 0; i < d.rows.length; i++) {
      var dv = d.rows[i].value, gv = g.rows[i].value, yr = d.rows[i].year;
      rows.push({ year: yr, direct: dv, regular: gv, loss: dv - gv, directReal: deflate(dv, p.infl, yr), regularReal: deflate(gv, p.infl, yr), lossReal: deflate(dv - gv, p.infl, yr), invested: d.rows[i].invested });
    }
    var loss = d.value - g.value;
    return { direct: d.value, regular: g.value, directReal: deflate(d.value, p.infl, p.years), regularReal: deflate(g.value, p.infl, p.years), loss: loss, lossReal: deflate(loss, p.infl, p.years), lossPct: d.value > 0 ? loss / d.value * 100 : 0,
             invested: d.invested, gainDirect: d.value - d.invested, lossOfGain: (d.value - d.invested) > 0 ? loss / (d.value - d.invested) * 100 : 0, rows: rows, net: net };
  };
  FC.regdirectAt = function (p, list) { return list.map(function (y) { var q = FC.regdirect({ mode: p.mode, amount: p.amount, ret: p.ret, gap: p.gap, years: y, infl: p.infl }); return { years: y, direct: q.direct, regular: q.regular, directReal: q.directReal, regularReal: q.regularReal, loss: q.loss, lossReal: q.lossReal, lossPct: q.lossPct }; }); };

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
    var sf = host.id === 'fc-svg' ? '' : '-' + host.id;
    svg += '<g id="fc-hov' + sf + '" style="display:none"><line class="fc-cross" y1="' + mt + '" y2="' + (mt + ph) + '"/></g>';
    svg += '<rect id="fc-hit' + sf + '" x="' + ml + '" y="' + mt + '" width="' + pw + '" height="' + ph + '" fill="transparent"/></svg>';
    host.innerHTML = svg + '<div class="fc-tip" id="fc-tip' + sf + '" hidden></div>';
    if (sp.series.length > 1 || stack) leg.innerHTML = sp.series.map(function (s) { return '<span><i class="sw' + (s.dash ? ' dash' : '') + '" style="' + (s.dash ? 'border-color:' : 'background:') + COL[s.c] + '"></i>' + esc(s.name) + '</span>'; }).join('');
    else leg.innerHTML = '<span><i class="sw" style="background:' + COL[sp.series[0].c] + '"></i>' + esc(sp.series[0].name) + '</span>';
    var hit = host.querySelector('[id^="fc-hit"]'), tip = host.querySelector('[id^="fc-tip"]'), hov = host.querySelector('[id^="fc-hov"]'), cross = hov.querySelector('line');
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

/* Findia: own-or-rent maths. Compares owning a home (a ready flat, a ready independent house, or a plot you build on) with renting a similar home
   and investing the difference. Month by month. Everything stays in the browser.

   How the comparison is kept fair
   - Both sides start with the same cash: what the owner puts in (down payment, one-time costs, processing fee). The renter invests all of it.
   - Each month the same total is available for housing: whichever side costs less that month puts the difference into investments.
   - At the end the home is sold (after selling costs and tax on the gain) and the loan is cleared; investments are sold (after tax on the gain);
     a rent deposit comes back. The two totals are compared, and shown again in today's money.

   Money is in rupees. Rates are yearly percentages. Month 0 is the day you start. */
(function () {
  'use strict';
  var H = {};

  function mrate(yearlyPct) { return Math.pow(1 + yearlyPct / 100, 1 / 12) - 1; }
  function pmt(P, yearlyPct, months) {
    if (P <= 0 || months <= 0) return 0;
    var i = yearlyPct / 1200;
    return i === 0 ? P / months : P * i / (1 - Math.pow(1 + i, -months));
  }

  /* What has to be paid, and when. For a ready flat or house `price` is the whole price; for a plot it is the cost of the plot and `bldg` is the construction cost. */
  H.costs = function (o) {
    var build = o.type === 'build';
    var land = build ? o.price : o.price * o.landShare / 100;
    var bldg = build ? o.bldg : o.price * (1 - o.landShare / 100);
    var duty = o.price * o.duty / 100;            /* stamp duty and registration: on the plot, or on the whole price */
    var broker = o.price * o.broker / 100;        /* brokerage, legal and other one-time costs of the purchase */
    var cons = build ? o.bldg : 0;                /* construction, paid over the building months */
    var upfront = o.price + duty + broker;        /* paid on day one */
    var total = upfront + cons + o.interiors;     /* interiors are paid when the home is ready */
    return { land: land, bldg: bldg, duty: duty, broker: broker, cons: cons, upfront: upfront, interiors: o.interiors, total: total };
  };

  H.run = function (o) {
    var T = Math.round(o.years), N = T * 12, m, i;
    var build = o.type === 'build';
    var tc = build ? Math.max(0, Math.round(o.buildMonths)) : 0;        /* the month the home is ready and you move in */
    if (tc >= N) return { error: 'The building time is as long as the whole period. Choose a longer period or a shorter building time.' };
    var c = H.costs(o);
    if (o.loan > c.total + 1e-6) return { error: 'The loan is more than the total cost of the project, which is ' + Math.round(c.total).toLocaleString('en-IN') + ' rupees. Enter a loan up to the total cost, or 0 for no loan.' };
    var lam = c.total > 0 ? o.loan / c.total : 0;                       /* the share of every payment that the bank funds */
    var fee = o.loan * o.fee / 100;
    var ownTotal = c.total - o.loan, W0 = ownTotal + fee;               /* the cash the owner puts in; the renter invests the same amount */
    var consPM = tc > 0 ? c.cons / tc : 0;

    /* ---- the loan: drawn with each payment, interest only until the home is ready, then equal instalments ---- */
    var emi = pmt(o.loan, o.rate, Math.round(o.tenure * 12)), r12 = o.rate / 1200;
    var intM = [], prinM = [], balEnd = [], bal = tc === 0 ? o.loan : 0;
    for (m = 0; m < N; m++) {
      if (m < tc) {
        var dr = lam * (c.upfront + (m + 1) * consPM);
        intM.push(dr * r12); prinM.push(0); balEnd.push(dr);
      } else {
        if (m === tc) bal = o.loan;
        var k = m - tc, it = 0, pr = 0;
        if (k < Math.round(o.tenure * 12) && bal > 1e-9) { it = bal * r12; pr = Math.min(bal, emi - it); bal -= pr; }
        intM.push(it); prinM.push(pr); balEnd.push(bal);
      }
    }

    /* ---- tax relief on loan interest, by loan year after the home is ready (optional) ---- */
    var benefitM = [];
    for (m = 0; m < N; m++) benefitM.push(0);
    if (o.relief === 'yes' && o.loan > 0) {
      for (var y0 = tc; y0 < N; y0 += 12) {
        var e0 = Math.min(N, y0 + 12), ints = 0;
        for (m = y0; m < e0; m++) ints += intM[m];
        var ben = Math.min(ints, o.reliefCap) * o.slab / 100;
        for (m = y0; m < e0; m++) benefitM[m] = ben / (e0 - y0);
      }
    }

    var gInv = mrate(o.inv), gLand = o.landG / 100, gBld = o.bldG / 100;
    var potO = W0, potR = W0, basisO = W0, basisR = W0;                  /* investments, and what was put in (for tax on the gain) */
    var improve = 0, depO = 0, depR = 0, rentPaid = 0, ownCash = 0, interestAll = 0, benefitAll = 0;
    var spent = { emi: 0, pre: 0, maint: 0, other: 0, reno: 0 };
    var rows = [];

    function homeAt(M) {                                                 /* the home if it were sold after M months */
      var land = c.land * Math.pow(1 + gLand, M / 12);
      var done = build ? Math.min(M, tc) * consPM : c.bldg;              /* construction paid so far, at cost */
      var bld = M >= tc ? c.bldg * Math.pow(1 + gBld, (M - tc) / 12) : done;
      var value = land + bld;
      var basis = o.price + c.duty + c.broker + (build ? done : 0) + improve;
      var net = value * (1 - o.sellCost / 100);
      var tax = Math.max(0, net - basis) * o.cgt / 100;
      return { value: value, net: net - tax, tax: tax, sell: value * o.sellCost / 100, land: land, bld: bld };
    }
    function after(pot, basis) { return pot - Math.max(0, pot - basis) * o.invTax / 100; }
    function take(pot, basis, amt) { var f = pot > 0 ? Math.min(1, amt / pot) : 0; return basis - basis * f; }

    for (m = 0; m < N; m++) {
      var yr = Math.floor(m / 12);
      /* payments and investing happen at the start of the month; the month's return is added at its end */
      /* the owner's own share of the capital payments comes out of the starting cash */
      var cap = 0;
      if (m === 0) cap += (1 - lam) * c.upfront + fee;
      if (m < tc) cap += (1 - lam) * consPM;
      if (m === tc) cap += (1 - lam) * c.interiors;
      if (cap) { basisO = take(potO, basisO, cap); potO -= cap; }

      var rent = o.rent * Math.pow(1 + o.rentG / 100, yr), depNeed = o.depMonths * rent;
      var Rflow = rent + (depNeed - depR); depR = depNeed; rentPaid += rent;

      var mi = Math.pow(1 + o.mInfl / 100, yr), Oflow = 0;
      if (m < tc) {                                                      /* still building: rent, plus interest on what the bank has paid out */
        Oflow = rent + (depNeed - depO) + intM[m]; depO = depNeed; spent.pre += intM[m];
      } else {
        if (m === tc && tc > 0) { Oflow -= depO; depO = 0; }             /* the deposit on the rented home comes back when you move in */
        var emiNow = intM[m] + prinM[m], maint = o.maint * mi, other = o.other / 12 * mi, reno = 0;
        if (o.renoEvery > 0 && m > tc && (m - tc) % Math.round(o.renoEvery * 12) === 0) { reno = o.renoPct / 100 * c.bldg * Math.pow(1 + o.mInfl / 100, m / 12); improve += reno; }
        Oflow += emiNow + maint + other + reno - benefitM[m];
        spent.emi += emiNow; spent.maint += maint; spent.other += other; spent.reno += reno; benefitAll += benefitM[m];
      }
      interestAll += intM[m]; ownCash += Oflow;

      /* the same total budget on both sides: the cheaper side invests the difference */
      var Bt = Math.max(Oflow, Rflow), invO = Bt - Oflow, invR = Bt - Rflow;
      if (invO > 0) { potO += invO; basisO += invO; } else if (invO < 0) { basisO = take(potO, basisO, -invO); potO += invO; }
      if (invR > 0) { potR += invR; basisR += invR; } else if (invR < 0) { basisR = take(potR, basisR, -invR); potR += invR; }
      potO *= 1 + gInv; potR *= 1 + gInv;

      if ((m + 1) % 12 === 0) {
        var M = m + 1, h = homeAt(M), loanLeft = balEnd[m];
        var ownNet = h.net - loanLeft + after(potO, basisO) + depO;
        var rentNet = after(potR, basisR) + depR;
        rows.push({ year: M / 12, homeValue: h.value, loan: loanLeft, rent: rent, ownNet: ownNet, rentNet: rentNet, diff: ownNet - rentNet, homeNet: h.net, tax: h.tax, sell: h.sell, potO: potO, potR: potR });
      }
    }
    var last = rows[rows.length - 1], infl = Math.pow(1 + o.infl / 100, T);
    var lead = last.diff >= 0, idx = rows.length - 1;
    while (idx > 0 && (rows[idx - 1].diff >= 0) === lead) idx--;        /* where the final leader took the lead for good */
    return {
      error: null, rows: rows, T: T, tc: tc, costs: c, lam: lam, W0: W0, ownMoney: ownTotal, fee: fee, emi: emi,
      ownNet: last.ownNet, rentNet: last.rentNet, diff: last.diff, ownReal: last.ownNet / infl, rentReal: last.rentNet / infl, diffReal: last.diff / infl,
      leader: lead ? 'own' : 'rent', leadFrom: rows[idx].year, leadAlways: idx === 0,
      homeValue: last.homeValue, homeNet: last.homeNet, saleTax: last.tax, saleCost: last.sell, loanLeft: last.loan,
      rentPaid: rentPaid, ownCash: ownCash, spent: spent, interestAll: interestAll, benefitAll: benefitAll, potO: last.potO, potR: last.potR, infl: infl
    };
  };

  /* The value of one input at which owning and renting end level (bisection). */
  H.solve = function (o, key, lo, hi) {
    function f(x) { var q = {}, k; for (k in o) q[k] = o[k]; q[key] = x; var r = H.run(q); return r.error ? NaN : r.diff; }
    var a = lo, b = hi, fa = f(a), fb = f(b), n;
    if (isNaN(fa) || isNaN(fb)) return null;
    if ((fa > 0) === (fb > 0)) return { none: true, owningAhead: fa > 0 };
    for (n = 0; n < 45; n++) { var mid = (a + b) / 2, fm = f(mid); if ((fm > 0) === (fa > 0)) { a = mid; fa = fm; } else { b = mid; fb = fm; } }
    return { x: (a + b) / 2 };
  };

  H.pmt = pmt;
  if (typeof window !== 'undefined') window.HOME = H;
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();

/* Findia: "Can we afford this loan?" The maths only, no page code. Everything is in today's money: income and costs are assumed to rise together.
   Used by the calculator page and by the tests. */
(function (root) {
  'use strict';
  var SHARE_TIGHT = 0.40, LEFT_TIGHT = 0.10, COVER_TIGHT = 3, COVER_GOOD = 6;

  function emi(P, rMonthly, n) { if (!(n > 0) || !(P > 0)) return 0; if (rMonthly === 0) return P / n; return P * rMonthly / (1 - Math.pow(1 + rMonthly, -n)); }
  function r12(pct) { return pct / 1200; }

  /* the balance after k payments, and the interest paid in total */
  function schedule(P, rM, n, extra) {
    var e = emi(P, rM, n), bal = P, interest = 0, k = 0, ex = extra || 0, last = 0;
    while (bal > 0.005 && k < n + 1 && k < 1200) {
      var i = bal * rM, pay = Math.min(bal + i, e + ex);
      interest += i; bal = bal + i - pay; k++; last = pay;
    }
    return { emi: e, months: k, interest: interest, total: interest + P, lastPay: last };
  }

  /* future value of a monthly saving, the gain taxed at the end */
  function fvSeries(list, rAnnPct, taxPct) {        /* list[i] is put in at the end of month i+1 */
    var g = Math.pow(1 + rAnnPct / 100, 1 / 12) - 1, bal = 0, contrib = 0, i;
    for (i = 0; i < list.length; i++) { bal = bal * (1 + g) + list[i]; contrib += list[i]; }
    var gain = Math.max(0, bal - contrib);
    return bal - gain * (taxPct / 100);
  }
  function fvMonthly(c, rAnnPct, months, taxPct) {
    var list = [], i; for (i = 0; i < months; i++) list.push(c);
    return fvSeries(list, rAnnPct, taxPct);
  }

  /* prepay the loan with the extra, or keep paying the instalment only and invest the extra */
  function prepayVsInvest(P, ratePct, nMonths, extra, invPct, taxPct) {
    var rM = r12(ratePct), base = schedule(P, rM, nMonths, 0), pre = schedule(P, rM, nMonths, extra);
    var e = base.emi, k = pre.months;
    var list = [], m;                                   // once the loan is gone, the instalment and the extra are invested, and so is what is left of the last month
    for (m = 1; m <= nMonths; m++) list.push(m < k ? 0 : m === k ? Math.max(0, e + extra - pre.lastPay) : e + extra);
    var finalPrepay = fvSeries(list, invPct, taxPct);
    var finalInvest = fvMonthly(extra, invPct, nMonths, taxPct);
    return { monthsSaved: nMonths - k, interestSaved: base.interest - pre.interest, finalPrepay: finalPrepay, finalInvest: finalInvest, diff: finalInvest - finalPrepay, e: e, k: k };
  }
  function breakEven(P, ratePct, nMonths, extra, taxPct) {   /* the yearly return, before tax on the gain, at which both choices end equal */
    var lo = 0, hi = 60, i;
    for (i = 0; i < 60; i++) { var mid = (lo + hi) / 2, d = prepayVsInvest(P, ratePct, nMonths, extra, mid, taxPct || 0).diff; if (d > 0) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  }

  function tenuresFor(t) {
    var step = t <= 8 ? 1 : 5, maxT = t <= 8 ? 10 : 40, out = [], x;
    for (x = t - 2 * step; x <= t + 2 * step; x += step) if (x >= 1 && x <= maxT) out.push(x);
    x = t + 2 * step + step; while (out.length < 5 && x <= maxT) { out.push(x); x += step; }
    x = out[0] - step; while (out.length < 5 && x >= 1) { out.unshift(x); x -= step; }
    if (out.indexOf(t) < 0) out.push(t);
    return out.sort(function (a, b) { return a - b; });
  }

  function verdict(left, income, share, cover, hasLoan) {
    var reasons = [], level = 'ok';
    if (left < 0) { level = 'no'; reasons.push('you would be short by ' + Math.round(-left) + ' a month after your planned savings'); }
    else {
      if (left < LEFT_TIGHT * income) { level = 'tight'; reasons.push('what is left each month is under ' + Math.round(LEFT_TIGHT * 100) + '% of your take-home'); }
      if (share > SHARE_TIGHT) { level = 'tight'; reasons.push('all instalments together are above ' + Math.round(SHARE_TIGHT * 100) + '% of your take-home'); }
    }
    if (cover != null && cover < COVER_TIGHT) { if (level === 'ok') level = 'tight'; reasons.push('your emergency fund would cover under ' + COVER_TIGHT + ' months'); }
    return { level: level, reasons: reasons };
  }

  function analyze(v) {
    var I = v.income + (v.bonus || 0) / 12;
    if (!(I > 0)) return { error: 'Enter your monthly take-home income.' };
    var loans = [], j;
    for (j = 1; j <= 3; j++) { var e = v['l' + j + 'e'] || 0, m = v['l' + j + 'm'] || 0; if (!(e > 0)) break; /* a later loan counts only when the one before it is filled in, as on the form */ if (m > 0) loans.push({ emi: e, months: m }); }
    var existing = loans.reduce(function (s, l) { return s + l.emi; }, 0);
    var loanAmt = Math.max(0, v.price - v.down), rM = r12(v.rate), n = Math.round(v.tenure * 12);
    var newEmi = emi(loanAmt, rM, n), fee = loanAmt * (v.fee || 0) / 100, running = v.running || 0;
    var fixed = v.living + v.savings;
    var emergency = (v.emergency || 0) - (v.dpFrom === 'emergency' ? Math.min(v.emergency || 0, v.down + fee) : 0);
    var left1 = I - fixed - existing - newEmi - running, leftNo1 = I - fixed - existing;
    var share = (existing + newEmi) / I, shareNo = existing / I;
    var essential = v.living + existing + newEmi + running, cover = essential > 0 ? Math.max(0, emergency) / essential : null;
    var vd = verdict(left1, I, share, cover, loanAmt > 0);

    // month by month, so loans that end free money up
    var H = Math.min(480, Math.max(60, n, loans.reduce(function (m, l) { return Math.max(m, l.months); }, 0)));
    var years = Math.ceil(H / 12), tl = [], mth;
    for (var y = 0; y < years; y++) {
      var sumW = 0, sumN = 0, cnt = 0;
      for (mth = y * 12 + 1; mth <= Math.min(H, y * 12 + 12); mth++) {
        var ex = 0; loans.forEach(function (l) { if (mth <= l.months) ex += l.emi; });
        var nw = mth <= n ? newEmi : 0;
        sumN += I - fixed - ex; sumW += I - fixed - ex - nw - running; cnt++;
      }
      tl.push({ year: y + 1, left: sumW / cnt, leftNo: sumN / cnt });
    }
    var endings = loans.map(function (l) { var ex = 0; return { months: l.months, emi: l.emi }; }).sort(function (a, b) { return a.months - b.months; });

    var rows = tenuresFor(Math.round(v.tenure)).map(function (t) {
      var s = schedule(loanAmt, rM, t * 12, 0), l1 = I - fixed - existing - s.emi - running, sh = (existing + s.emi) / I;
      var ess = v.living + existing + s.emi + running, cv = ess > 0 ? Math.max(0, emergency) / ess : null;
      var vv = verdict(l1, I, sh, cv, loanAmt > 0);
      return { tenure: t, emi: s.emi, interest: s.interest, total: s.total, share: sh, left: l1, level: vv.level, chosen: t === Math.round(v.tenure) };
    });

    var pre = null;
    if ((v.extra || 0) > 0 && loanAmt > 0) {
      var pv = prepayVsInvest(loanAmt, v.rate, n, v.extra, v.invRet, v.invTax);
      pv.breakEven = breakEven(loanAmt, v.rate, n, v.extra, v.invTax); pre = pv;
    }
    return { income: I, loanAmt: loanAmt, newEmi: newEmi, fee: fee, running: running, existing: existing, left1: left1, leftNo1: leftNo1, share: share, shareNo: shareNo,
             cover: cover, emergency: emergency, verdict: vd, timeline: tl, endings: endings, rows: rows, prepay: pre, schedule: schedule(loanAmt, rM, n, 0), cash: v.down + fee, n: n };
  }

  var API = { emi: emi, schedule: schedule, fvMonthly: fvMonthly, prepayVsInvest: prepayVsInvest, breakEven: breakEven, tenuresFor: tenuresFor, verdict: verdict, analyze: analyze, T: { SHARE_TIGHT: SHARE_TIGHT, LEFT_TIGHT: LEFT_TIGHT, COVER_TIGHT: COVER_TIGHT, COVER_GOOD: COVER_GOOD } };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.AFFORD = API;
})(typeof window !== 'undefined' ? window : globalThis);

/* Findia: family cash-flow planner. Year-by-year income, costs, children, loans and savings, up to the year you stop earning.
   Plain maths only. Used by family-cash-flow-planner.html. */
(function () {
  'use strict';
  function g(v, k, d) { var x = v[k]; return (x == null || isNaN(x)) ? d : +x; }

  function simulate(v) {
    var age = Math.round(g(v, 'age', 30)), retAge = Math.round(g(v, 'retAge', 55)), years = retAge - age;
    if (!(years >= 1)) return { error: 'The age you stop earning must be after your age today.' };
    var infl = g(v, 'infl', 6) / 100, ret = g(v, 'ret', 8) / 100, kidInfl = g(v, 'kidInfl', 8) / 100;
    var pAge = g(v, 'pAge', 0), pStop = g(v, 'pStop', 60), hasP = pAge > 0 && g(v, 'pInc', 0) > 0;   /* no partner age, no partner pay: the box is hidden on the form */
    var lossAge = g(v, 'lossAge', 0), lossYears = g(v, 'lossYears', 0);
    var brkOn = v.brkWho === 'you' || v.brkWho === 'partner', brkAge = g(v, 'brkAge', age + 3), brkYears = g(v, 'brkYears', 0);
    var brkPct = g(v, 'brkPct', 0) / 100, rejoin = g(v, 'rejoinPct', 100) / 100;
    var kids = Math.min(3, Math.max(0, Math.round(g(v, 'kids', 0)))), births = [];
    for (var i = 1; i <= kids; i++) births.push(g(v, 'kid' + i + 'Age', age + 3 * i));
    var bal = g(v, 'invNow', 0), rows = [], t, j, runsOut = null, shortYears = 0;
    for (t = 0; t < years; t++) {
      var a = age + t, pa = pAge + t, cI = Math.pow(1 + infl, t);
      function factor(who) {
        if (!brkOn || v.brkWho !== who || brkYears <= 0) return 1;
        if (a < brkAge) return 1;
        return a < brkAge + brkYears ? brkPct : rejoin;
      }
      var you = g(v, 'inc', 0) * 12 * Math.pow(1 + g(v, 'incG', 0) / 100, t) * factor('you') * ((lossYears > 0 && a >= lossAge && a < lossAge + lossYears) ? 0 : 1);
      var part = hasP && pa < pStop ? g(v, 'pInc', 0) * 12 * Math.pow(1 + g(v, 'pIncG', 0) / 100, t) * factor('partner') : 0;
      var oth = a < g(v, 'othStop', 0) ? g(v, 'oth', 0) * 12 * Math.pow(1 + g(v, 'othG', 0) / 100, t) : 0;
      var inflow = (g(v, 'inflow', 0) > 0 && a === Math.round(g(v, 'inflowAge', 0))) ? g(v, 'inflow', 0) * cI : 0;
      var living = (g(v, 'living', 0) * 12 + g(v, 'extraYear', 0)) * cI;
      var kidCost = 0;
      for (j = 0; j < births.length; j++) {
        var ca = a - Math.round(births[j]);
        if (ca >= 0) kidCost += (ca < 6 ? g(v, 'cost0', 0) : ca < 18 ? g(v, 'cost6', 0) : ca < 22 ? g(v, 'cost18', 0) : 0) * 12 * Math.pow(1 + kidInfl, t);
      }
      var emi = 0; for (j = 1; j <= 2; j++) { if (j === 2 && !(g(v, 'loan1e', 0) > 0)) break; var m = Math.max(0, Math.min(12, g(v, 'loan' + j + 'm', 0) - 12 * t)); emi += m * g(v, 'loan' + j + 'e', 0); }
      var big = 0; for (j = 1; j <= 2; j++) if ((j === 1 || g(v, 'big1', 0) > 0) && g(v, 'big' + j, 0) > 0 && a === Math.round(g(v, 'big' + j + 'Age', 0))) big += g(v, 'big' + j, 0) * cI;
      var incomeT = you + part + oth, outgo = living + kidCost + emi + big, surplus = incomeT + inflow - outgo;
      var open = bal;
      bal = open * (open > 0 ? 1 + ret : 1) + surplus * (surplus > 0 ? 1 + ret / 2 : 1);
      if (bal < 0) { shortYears++; if (runsOut == null) runsOut = a; }
      var dY = Math.pow(1 + infl, t + 1);
      rows.push({ year: t + 1, age: a, realYou: you / cI, income: incomeT + inflow, outgo: outgo, surplus: surplus, balance: bal,
        realIncome: (incomeT + inflow) / cI, realOutgo: outgo / cI, realSurplus: surplus / cI, realBalance: bal / dY, living: living, kids: kidCost, emi: emi, big: big });
    }
    var last = rows[rows.length - 1], tight = rows[0], sumS = 0;
    rows.forEach(function (r) { if (r.realSurplus < tight.realSurplus) tight = r; sumS += r.realSurplus; });
    var m0 = (rows[0].living + rows[0].emi) / 12;
    return { rows: rows, years: years, end: last.balance, endReal: last.realBalance, avgSave: sumS / years / 12, shortYears: shortYears, runsOut: runsOut,
      tight: tight, cover: m0 > 0 ? g(v, 'emergency', 0) / m0 : 0, kids: kids };
  }

  function scenarios(v) {
    function mod(o) { var c = {}, k; for (k in v) c[k] = v[k]; for (k in o) c[k] = o[k]; return c; }
    var list = [['Your figures as entered', {}],
      ['Pay grows 2 points a year slower', { incG: g(v, 'incG', 0) - 2, pIncG: g(v, 'pIncG', 0) - 2 }],
      ['Spending 10% higher', { living: g(v, 'living', 0) * 1.1, extraYear: g(v, 'extraYear', 0) * 1.1, cost0: g(v, 'cost0', 0) * 1.1, cost6: g(v, 'cost6', 0) * 1.1, cost18: g(v, 'cost18', 0) * 1.1 }],
      ['Investment returns 2 points lower', { ret: Math.max(0, g(v, 'ret', 0) - 2) }],
      ['A year with none of your pay, starting in 3 years', { lossAge: g(v, 'age', 30) + 3, lossYears: 1 }]];
    if (v.brkWho === 'you' || v.brkWho === 'partner') list.push(['No career break', { brkWho: 'none' }]);
    return list.map(function (x) { var s = simulate(mod(x[1])); return { name: x[0], end: s.end, endReal: s.endReal, shortYears: s.shortYears, runsOut: s.runsOut, error: s.error }; });
  }

  /* the retirement calculator wants one starting saving and a yearly rise, so find the rise that gives about the same pot.
     Returns ok:false when no such pair can match the plan (nothing saved in the first year, or saving that falls over the years). */
  function bridge(v, s) {
    var yrs = s.years, ret = g(v, 'ret', 8) / 100, firstRaw = s.rows[0].surplus / 12;
    if (!(firstRaw > 0)) return { ok: false, why: 'first' };
    var first = firstRaw;
    var pot0 = Math.max(0, g(v, 'invNow', 0)) * Math.pow(1 + ret, yrs);
    var target = s.end - pot0;
    function fv(step) { var tot = 0, i; for (i = 0; i < yrs; i++) tot += first * 12 * Math.pow(1 + step, i) * (1 + ret / 2) * Math.pow(1 + ret, yrs - 1 - i); return tot; }
    var lo = 0, hi = 0.3, mid, i;      /* the retirement calculator accepts a yearly rise of 0 to 30 percent */
    if (fv(lo) > target || fv(hi) < target) return { ok: false, why: 'range' };
    for (i = 0; i < 60; i++) { mid = (lo + hi) / 2; if (fv(mid) < target) lo = mid; else hi = mid; }
    return { ok: true, sip: Math.round(first), step: Math.round(mid * 1000) / 10 };
  }

  var API = { simulate: simulate, scenarios: scenarios, bridge: bridge };
  if (typeof window !== 'undefined') window.CASHFLOW = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();

/* Findia calculators: page code. One engine builds every calculator from a short definition (inputs + a run function).
   Everything stays in the browser. The link you copy holds your numbers in its address, nothing is sent anywhere. */
(function () {
  'use strict';
  var FC = window.FC, S = FC.short, I = FC.inr;
  var D = {};

  function pct(x, d) { return (d == null ? 1 : d) === 0 ? Math.round(x) + '%' : x.toFixed(d == null ? 1 : d).replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1') + '%'; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function yrs(n) { n = Math.round(n * 10) / 10; return n + (n === 1 ? ' year' : ' years'); }

  /* ---------------- input helpers ---------------- */
  function money(id, label, def, min, max, o) { o = o || {}; return { id: id, label: label, kind: 'money', def: def, min: min, max: max, unit: '\u20B9', unit2: o.unit2, smin: o.smin, smax: o.smax, sstep: o.sstep, hint: o.hint, show: o.show, words: o.words !== false }; }
  function rate(id, label, def, o) { o = o || {}; return { id: id, label: label, kind: 'pct', def: def, min: o.min == null ? 0 : o.min, max: o.max == null ? 30 : o.max, step: 0.1, unit2: '%', smin: o.smin == null ? 0 : o.smin, smax: o.smax == null ? 20 : o.smax, sstep: o.sstep || 0.5, hint: o.hint, chips: o.chips, show: o.show, labelFn: o.labelFn }; }
  function years(id, label, def, min, max, o) { o = o || {}; return { id: id, label: label, kind: o.int === false ? 'dec' : 'int', def: def, min: min, max: max, unit2: o.unit2 || 'years', smin: min, smax: o.smax || max, sstep: o.sstep || 1, hint: o.hint, show: o.show }; }
  function sel(id, label, def, options, o) { o = o || {}; return { id: id, label: label, kind: 'select', def: def, options: options, hint: o.hint, show: o.show }; }

  /* ---------------- sensitivity helper ---------------- */
  function around(v) { return [Math.max(0, v - 2), v, v + 2].filter(function (x, i, a) { return a.indexOf(x) === i; }); }

  /* ================= SIP ================= */
  D.sip = {
    inputs: [
      money('monthly', 'Monthly investment', 10000, 100, 1e7, { unit2: 'a month', smin: 500, smax: 200000, sstep: 500 }),
      rate('ret', 'Expected yearly return', 10, { chips: [6, 8, 10, 12], hint: 'An example, not a forecast. Real returns change every year.' }),
      years('years', 'For how long', 15, 1, 50, { smax: 40 }),
      rate('infl', 'Yearly inflation (to show today\'s value)', 6, { max: 20, chips: [4, 5, 6, 7], smax: 12 })
    ],
    run: function (v) {
      var r = FC.sip({ monthly: v.monthly, ret: v.ret, years: v.years, stepType: 'none', infl: v.infl });
      var sens = around(v.ret).map(function (x) { var q = FC.sip({ monthly: v.monthly, ret: x, years: v.years, stepType: 'none', infl: v.infl }); return [pct(x) + (x === v.ret ? ' (yours)' : ''), S(q.value), S(q.real)]; });
      return {
        cards: [
          { l: 'Value after ' + yrs(v.years), v: S(r.value), s: (r.value / r.invested).toFixed(1).replace(/\.0$/, '') + ' times what you put in', main: 1 },
          { l: 'You put in', v: S(r.invested), s: I(v.monthly) + ' a month for ' + yrs(v.years) },
          { l: 'Estimated gain', v: S(r.gain), s: pct(r.gain / r.value * 100, 0) + ' of the final value' },
          { l: 'In today\'s money', v: S(r.real), s: 'after ' + pct(v.infl) + ' yearly inflation' }
        ],
        chart: { type: 'stack', x: r.rows.map(function (x) { return x.year; }), series: [{ name: 'You put in', c: 'a', vals: r.rows.map(function (x) { return x.invested; }) }, { name: 'Growth', c: 'b', vals: r.rows.map(function (x) { return x.value - x.invested; }) }], desc: 'Bars by year: money you put in and growth on it.' },
        table: { head: ['Year', 'Put in so far', 'Growth', 'Value', 'Value in today\'s money'], rows: r.rows.map(function (x) { return [x.year, x.invested, x.value - x.invested, x.value, x.value / Math.pow(1 + v.infl / 100, x.year)]; }), money: [1, 2, 3, 4] },
        sens: { title: 'If returns are lower or higher', head: ['Yearly return', 'Value after ' + yrs(v.years), 'In today\'s money'], rows: sens }
      };
    }
  };

  /* ================= Step-up SIP ================= */
  D.stepup = {
    inputs: [
      money('monthly', 'Monthly investment in year 1', 10000, 100, 1e7, { unit2: 'a month', smin: 500, smax: 200000, sstep: 500 }),
      sel('stype', 'Raise it every year by', 'pct', [['pct', 'A percentage'], ['amt', 'A fixed rupee amount']]),
      { id: 'step', kind: 'pct', def: 10, min: 0, max: 50, step: 0.5, unit2: '%', smin: 0, smax: 25, sstep: 1, label: 'Yearly increase', labelFn: function (v) { return v.stype === 'amt' ? 'Yearly increase in the monthly amount' : 'Yearly increase (percent)'; }, chips: [5, 10, 15], show: function (v) { return v.stype !== 'amt'; } },
      money('stepAmt', 'Yearly increase in the monthly amount', 1000, 0, 1e6, { unit2: 'more each year', smin: 0, smax: 20000, sstep: 500, show: function (v) { return v.stype === 'amt'; } }),
      rate('ret', 'Expected yearly return', 10, { chips: [6, 8, 10, 12], hint: 'An example, not a forecast.' }),
      years('years', 'For how long', 20, 1, 50, { smax: 40 }),
      rate('infl', 'Yearly inflation (to show today\'s value)', 6, { max: 20, chips: [4, 5, 6, 7], smax: 12 })
    ],
    run: function (v) {
      var step = v.stype === 'amt' ? v.stepAmt : v.step;
      var base = { monthly: v.monthly, ret: v.ret, years: v.years, stepType: v.stype, step: step, infl: v.infl };
      var r = FC.sip(base), plain = FC.sip({ monthly: v.monthly, ret: v.ret, years: v.years, stepType: 'none', infl: v.infl });
      var sens = around(v.ret).map(function (x) { var q = FC.sip({ monthly: v.monthly, ret: x, years: v.years, stepType: v.stype, step: step, infl: v.infl }); return [pct(x) + (x === v.ret ? ' (yours)' : ''), S(q.value), S(q.real)]; });
      return {
        msg: 'A plain SIP of ' + I(v.monthly) + ' a month for the same time would reach ' + S(plain.value) + '. Raising it every year adds <b>' + S(r.value - plain.value) + '</b> to the final value, for ' + S(r.invested - plain.invested) + ' more put in.',
        cards: [
          { l: 'Value after ' + yrs(v.years), v: S(r.value), s: (r.value / r.invested).toFixed(1).replace(/\.0$/, '') + ' times what you put in', main: 1 },
          { l: 'You put in', v: S(r.invested), s: 'last year: ' + I(r.lastInstalment) + ' a month' },
          { l: 'Estimated gain', v: S(r.gain), s: pct(r.gain / r.value * 100, 0) + ' of the final value' },
          { l: 'In today\'s money', v: S(r.real), s: 'after ' + pct(v.infl) + ' yearly inflation' }
        ],
        chart: { type: 'stack', x: r.rows.map(function (x) { return x.year; }), series: [{ name: 'You put in', c: 'a', vals: r.rows.map(function (x) { return x.invested; }) }, { name: 'Growth', c: 'b', vals: r.rows.map(function (x) { return x.value - x.invested; }) }], desc: 'Bars by year: money you put in and growth on it.' },
        table: { head: ['Year', 'Monthly amount that year', 'Put in so far', 'Value', 'Value in today\'s money'], rows: r.rows.map(function (x) { return [x.year, x.instalment, x.invested, x.value, x.value / Math.pow(1 + v.infl / 100, x.year)]; }), money: [1, 2, 3, 4] },
        sens: { title: 'If returns are lower or higher', head: ['Yearly return', 'Value after ' + yrs(v.years), 'In today\'s money'], rows: sens }
      };
    }
  };

  /* ================= Lumpsum ================= */
  D.lumpsum = {
    inputs: [
      money('amount', 'Amount you invest once', 500000, 1000, 1e9, { smin: 10000, smax: 5000000, sstep: 10000 }),
      rate('ret', 'Expected yearly return', 10, { chips: [6, 8, 10, 12], hint: 'An example, not a forecast.' }),
      years('years', 'For how long', 15, 1, 60, { smax: 40 }),
      rate('infl', 'Yearly inflation (to show today\'s value)', 6, { max: 20, chips: [4, 5, 6, 7], smax: 12 })
    ],
    run: function (v) {
      var r = FC.lumpsum({ amount: v.amount, ret: v.ret, years: v.years, infl: v.infl });
      var sens = around(v.ret).map(function (x) { var q = FC.lumpsum({ amount: v.amount, ret: x, years: v.years, infl: v.infl }); return [pct(x) + (x === v.ret ? ' (yours)' : ''), S(q.value), S(q.real)]; });
      return {
        cards: [
          { l: 'Value after ' + yrs(v.years), v: S(r.value), s: 'grows ' + r.multiple.toFixed(1).replace(/\.0$/, '') + ' times', main: 1 },
          { l: 'You put in', v: S(r.invested), s: 'once, at the start' },
          { l: 'Estimated gain', v: S(r.gain), s: pct(r.gain / r.value * 100, 0) + ' of the final value' },
          { l: 'In today\'s money', v: S(r.real), s: 'after ' + pct(v.infl) + ' yearly inflation' }
        ],
        chart: { type: 'stack', x: r.rows.map(function (x) { return x.year; }), series: [{ name: 'You put in', c: 'a', vals: r.rows.map(function (x) { return x.invested; }) }, { name: 'Growth', c: 'b', vals: r.rows.map(function (x) { return x.value - x.invested; }) }], desc: 'Bars by year: your one-time amount and the growth on it.' },
        table: { head: ['Year', 'Growth so far', 'Value', 'Value in today\'s money'], rows: r.rows.map(function (x) { return [x.year, x.value - x.invested, x.value, x.value / Math.pow(1 + v.infl / 100, x.year)]; }), money: [1, 2, 3] },
        sens: { title: 'If returns are lower or higher', head: ['Yearly return', 'Value after ' + yrs(v.years), 'In today\'s money'], rows: sens }
      };
    }
  };

  /* ================= Regular plan against direct plan ================= */
  var RD_KINDS = { index: ['an index fund', 0.5], active: ['an actively managed equity fund', 1.0], hybrid: ['a hybrid or multi asset fund', 1.0], debt: ['a debt fund', 0.5] };
  D.regdirect = {
    inputs: [
      sel('mode', 'How do you invest?', 'lump', [['lump', 'One amount, once'], ['sip', 'A monthly SIP']]),
      money('lumpA', 'Amount you invest once', 1000000, 1000, 1e10, { smin: 50000, smax: 10000000, sstep: 50000, show: function (v) { return v.mode !== 'sip'; } }),
      money('sipA', 'Monthly SIP', 10000, 100, 1e8, { unit2: 'a month', smin: 1000, smax: 200000, sstep: 1000, show: function (v) { return v.mode === 'sip'; } }),
      sel('kind', 'Kind of fund', 'active', [['index', 'Index fund, gap about 0.5'], ['active', 'Active equity fund, gap about 1'], ['hybrid', 'Hybrid or multi asset, gap about 1'], ['debt', 'Debt fund, gap about 0.5'], ['custom', 'I will type the gap']], { hint: 'These gaps are examples for illustration, not the figures of any fund. The real gap is the difference between the expense ratios of the regular and direct plans of one scheme. It is printed in the fund\u2019s documents and on AMFI\u2019s website.' }),
      rate('gap', 'Extra yearly cost of the regular plan', 1, { max: 5, smax: 3, chips: [0.25, 0.5, 1, 1.5], hint: 'In percentage points a year, charged inside the fund.', show: function (v) { return v.kind === 'custom'; } }),
      rate('ret', 'Yearly return of the direct plan', 12, { chips: [8, 10, 12, 14], hint: 'One steady return, an example and not a forecast. The regular plan gets this minus the extra cost.' }),
      years('years', 'For how long', 20, 1, 50, { smax: 40 }),
      rate('infl', 'Yearly inflation (to show today\u2019s value)', 6, { max: 20, chips: [4, 5, 6, 7], smax: 12 })
    ],
    run: function (v) {
      var gap = v.kind === 'custom' ? v.gap : RD_KINDS[v.kind][1], amount = v.mode === 'sip' ? v.sipA : v.lumpA;
      if (!(v.ret - gap > -50)) return { error: 'The extra cost is larger than the return. Lower the cost or raise the return.' };
      var P = { mode: v.mode, amount: amount, ret: v.ret, gap: gap, years: v.years, infl: v.infl }, r = FC.regdirect(P);
      var hz = [5, 10, 15, 20, 25, 30].filter(function (y) { return y <= 50; }), at = FC.regdirectAt(P, hz);
      var kinds = Object.keys(RD_KINDS).map(function (k) { var q = FC.regdirect({ mode: v.mode, amount: amount, ret: v.ret, gap: RD_KINDS[k][1], years: v.years, infl: v.infl }); return RD_KINDS[k][0] + ' (gap ' + pct(RD_KINDS[k][1], 1) + '): ' + S(q.lossReal); });
      var put = v.mode === 'sip' ? I(amount) + ' a month' : I(amount) + ' once';
      return {
        msg: '<b>Today\u2019s money</b> means a future amount with ' + pct(v.infl) + ' a year of inflation taken off, so it shows what the amount could buy at today\u2019s prices. It is how to judge a figure that is ' + yrs(v.years) + ' away. Every future value below has its today\u2019s money figure next to it.<br><br>The only difference between the two is a yearly cost of <b>' + pct(gap, 2) + '</b> inside the fund, so the regular plan grows at ' + pct(r.net, 2) + ' where the direct plan grows at ' + pct(v.ret, 2) + '. Over ' + yrs(v.years) + ' that cost takes about <b>' + pct(r.lossOfGain, 0) + ' of the gain</b> the direct plan makes. For the same ' + put + ' and the same return, the loss in today\u2019s money at other typical gaps would be: ' + kinds.join('; ') + '.',
        cards: [
          { l: 'Lost to the extra cost, in ' + yrs(v.years) + '\u2019 time', v: S(r.loss), s: pct(r.lossPct, 1) + ' of the direct plan\u2019s final value. In today\u2019s money: ' + S(r.lossReal), main: 1 },
          { l: 'The same loss in today\u2019s money', v: S(r.lossReal), s: 'what it could buy at today\u2019s prices, with ' + pct(v.infl) + ' yearly inflation taken off' },
          { l: 'Direct plan after ' + yrs(v.years), v: S(r.direct), s: 'in today\u2019s money: ' + S(r.directReal) + '. From ' + S(r.invested) + ' put in' },
          { l: 'Regular plan after ' + yrs(v.years), v: S(r.regular), s: 'in today\u2019s money: ' + S(r.regularReal) + '. Same money, same gross return' }
        ],
        chart: { type: 'lines', x: r.rows.map(function (x) { return x.year; }), series: [{ name: 'Direct plan', c: 'a', vals: r.rows.map(function (x) { return x.direct; }) }, { name: 'Regular plan', c: 'b', vals: r.rows.map(function (x) { return x.regular; }) }], desc: 'The value of the same money year by year in a direct plan and in a regular plan with the extra cost taken off. The space between the two lines is what the extra cost takes.' },
        table: { head: ['Year', 'Direct plan', 'Regular plan', 'Lost', 'Direct, today\u2019s money', 'Regular, today\u2019s money', 'Lost, today\u2019s money'], rows: r.rows.map(function (x) { return [x.year, x.direct, x.regular, x.loss, x.directReal, x.regularReal, x.lossReal]; }), money: [1, 2, 3, 4, 5, 6] },
        sens: [
          { title: 'After 5 to 30 years, in the rupees of that year', head: ['Years', 'Direct plan', 'Regular plan', 'Lost'], rows: at.map(function (x) { return [x.years + ' years', S(x.direct), S(x.regular), S(x.loss)]; }) },
          { title: 'The same figures in today\u2019s money (' + pct(v.infl) + ' yearly inflation taken off)', head: ['Years', 'Direct plan', 'Regular plan', 'Lost'], rows: at.map(function (x) { return [x.years + ' years', S(x.directReal), S(x.regularReal), S(x.lossReal)]; }) }
        ]
      };
    }
  };

  /* ================= CAGR ================= */
  D.cagr = {
    inputs: [
      sel('solve', 'I want to find', 'cagr', [['cagr', 'The yearly growth rate (CAGR)'], ['final', 'The final value'], ['years', 'How many years it takes']]),
      money('initial', 'Starting value', 100000, 1, 1e12, { smin: 10000, smax: 5000000, sstep: 10000 }),
      money('final', 'Ending value', 250000, 1, 1e13, { smin: 10000, smax: 10000000, sstep: 10000, show: function (v) { return v.solve !== 'final'; } }),
      { id: 'years', label: 'Number of years', kind: 'dec', def: 5, min: 0.1, max: 100, unit2: 'years', smin: 1, smax: 40, sstep: 1, show: function (v) { return v.solve !== 'years'; } },
      rate('cagr', 'Yearly growth (CAGR)', 12, { min: -50, max: 100, smin: -10, smax: 30, sstep: 0.5, show: function (v) { return v.solve !== 'cagr'; } })
    ],
    run: function (v) {
      var r = FC.cagr({ solve: v.solve, initial: v.initial, final: v.final, years: v.years, cagr: v.cagr });
      if (r.error) return { error: r.error };
      var main;
      if (v.solve === 'final') main = { l: 'Final value', v: S(r.final), s: 'after ' + yrs(r.years) + ' at ' + pct(r.cagr, 2) + ' a year', main: 1 };
      else if (v.solve === 'years') main = { l: 'Time needed', v: yrs(r.years), s: 'to go from ' + S(r.initial) + ' to ' + S(r.final), main: 1 };
      else main = { l: 'CAGR (compound annual growth rate)', v: pct(r.cagr, 2) + ' a year', s: 'from ' + S(r.initial) + ' to ' + S(r.final) + ' in ' + yrs(r.years), main: 1 };
      var cards = [main, { l: 'Total growth', v: pct(r.abs, 1), s: S(r.final - r.initial) + ' in all' }];
      if (r.doubling) cards.push({ l: 'Doubles about every', v: yrs(r.doubling), s: 'at this growth rate' });
      cards.push({ l: 'Simple average a year', v: pct(r.abs / r.years, 1), s: r.cagr >= 0 ? 'Higher than the CAGR, because growth builds on growth.' : 'Different from the CAGR, which compounds.' });
      return {
        cards: cards,
        chart: { type: 'lines', x: r.rows.map(function (x) { return x.year; }), series: [{ name: 'Value at ' + pct(r.cagr, 2) + ' a year', c: 'b', vals: r.rows.map(function (x) { return x.value; }) }], desc: 'The value year by year if it grew at the same rate each year.' },
        table: { head: ['Year', 'Value'], rows: r.rows.map(function (x) { return [x.year, x.value]; }), money: [1] }
      };
    }
  };

  /* ================= SWP ================= */
  D.swp = {
    inputs: [
      money('corpus', 'Amount invested (corpus)', 12000000, 10000, 1e10, { smin: 500000, smax: 50000000, sstep: 500000 }),
      money('monthly', 'Monthly withdrawal', 50000, 100, 1e8, { unit2: 'a month', smin: 5000, smax: 500000, sstep: 5000 }),
      rate('step', 'Raise the withdrawal every year by', 5, { max: 20, smax: 12, chips: [0, 5, 6, 8], hint: 'Many people raise it each year to keep up with prices. Use 0 to keep it fixed.' }),
      rate('ret', 'Expected yearly return', 8, { chips: [6, 8, 10, 12], hint: 'One steady return every year, an example, not a forecast.' }),
      years('years', 'Withdraw for', 25, 1, 60, { smax: 50 }),
      rate('infl', 'Yearly inflation (to show today\'s value)', 6, { max: 20, chips: [4, 5, 6, 7], smax: 12 })
    ],
    run: function (v) {
      if (v.monthly * 12 > v.corpus * 5) return { error: 'The withdrawal in a year is more than five times the amount invested. Check the two amounts.' };
      var p = { corpus: v.corpus, monthly: v.monthly, ret: v.ret, step: v.step, years: v.years, infl: v.infl };
      var r = FC.swp(p), d = r.depletedMonth, cards = [];
      if (d) cards.push({ l: 'Your money runs out', v: 'after ' + FC.ym(d - 1), s: 'You asked for ' + yrs(v.years) + '. The payout falls short in month ' + d + '.', main: 1, tone: 'warn' });
      else cards.push({ l: 'Left after ' + yrs(v.years), v: S(r.end), s: S(r.realEnd) + ' in today\'s money', main: 1 });
      cards.push({ l: 'Total you withdraw', v: S(r.total), s: 'over ' + (d ? FC.ym(d - 1) : yrs(v.years)) });
      cards.push({ l: 'First-year withdrawal', v: pct(r.firstYearPct, 1) + ' of the amount', s: I(Math.min(v.monthly * 12, v.corpus)) + ' in year 1' });
      cards.push({ l: 'Last monthly withdrawal', v: S(r.lastMonthly), s: 'about ' + S(r.realLast) + ' in today\'s money' });
      var x = [0], bal = [v.corpus]; r.rows.forEach(function (q) { x.push(q.year); bal.push(q.balance); });
      var sens = around(v.ret).map(function (rt) { var q = FC.swp({ corpus: v.corpus, monthly: v.monthly, ret: rt, step: v.step, years: v.years, infl: v.infl }); return [pct(rt) + (rt === v.ret ? ' (yours)' : ''), q.depletedMonth ? 'Runs out after ' + FC.ym(q.depletedMonth - 1) : 'Lasts; ' + S(q.end) + ' left']; });
      return {
        cards: cards,
        chart: { type: 'lines', x: x, series: [{ name: 'Balance at the end of each year', c: 'b', vals: bal }], marker: d ? { x: Math.max(0, Math.min(x.length - 1, Math.ceil((d - 1) / 12))), label: 'Money runs out' } : null, desc: 'The balance falling as you withdraw.' },
        table: { head: ['Year', 'Withdrawn that year', 'Total withdrawn', 'Balance at year end'], rows: r.rows.map(function (q) { return [q.year, q.withdrawn, q.cum, q.balance]; }), money: [1, 2, 3] },
        sens: { title: 'If returns are lower or higher', head: ['Yearly return', 'What happens'], rows: sens },
        notes: ['This uses one steady return every year. Real markets rise and fall, and a bad run early on does more harm to a plan that is also taking money out. The <a href="calculator-simple.html">retirement plan calculator</a> plays out thousands of different market paths to show how often the money lasts.']
      };
    }
  };

  /* ================= EMI ================= */
  D.emi = {
    inputs: [
      money('principal', 'Loan amount', 5000000, 1000, 1e10, { smin: 100000, smax: 20000000, sstep: 100000 }),
      rate('rate', 'Yearly interest rate', 8.5, { max: 40, smax: 20, sstep: 0.1, chips: [7, 8.5, 10, 12], hint: 'Banks quote this rate as a yearly figure and charge interest every month.' }),
      years('years', 'Loan period', 20, 0, 40, { smax: 30 }),
      { id: 'months', label: 'Extra months', kind: 'int', def: 0, min: 0, max: 11, unit2: 'months', smin: 0, smax: 11, sstep: 1 },
      money('extra', 'Extra you could pay each month (optional)', 0, 0, 1e8, { unit2: 'a month', smin: 0, smax: 200000, sstep: 1000, hint: 'See how much interest and time this saves. Check your lender allows part payments.' })
    ],
    run: function (v) {
      var n = v.years * 12 + v.months;
      if (n < 1) return { error: 'Enter a loan period of at least one month.' };
      var r = FC.emi({ principal: v.principal, rate: v.rate, months: n, extra: v.extra });
      var cards = [
        { l: 'Monthly EMI', v: I(r.emi), s: 'for ' + FC.ym(n), main: 1 },
        { l: 'Total interest', v: S(r.totalInterest), s: pct(r.totalInterest / v.principal * 100, 0) + ' of the loan amount' },
        { l: 'Total you pay back', v: S(r.totalPaid), s: S(v.principal) + ' loan plus interest' }
      ];
      var rows = r.rows, msg = null;
      if (r.extra) {
        msg = 'With ' + I(v.extra) + ' extra every month you finish <b>' + FC.ym(r.extra.monthsSaved) + ' earlier</b> (in ' + FC.ym(r.extra.months) + ') and pay <b>' + S(r.extra.interestSaved) + ' less interest</b>. The table and chart below show this faster schedule.';
        cards.push({ l: 'Interest saved', v: S(r.extra.interestSaved), s: 'Total interest becomes ' + S(r.extra.interest) });
        rows = r.extra.rows;
      } else cards.push({ l: 'Interest in year 1', v: S(r.rows[0].interest), s: 'Early EMIs are mostly interest' });
      return {
        msg: msg, cards: cards,
        chart: { type: 'stack', x: rows.map(function (x) { return x.year; }), series: [{ name: 'Principal repaid', c: 'a', vals: rows.map(function (x) { return x.principal; }) }, { name: 'Interest paid', c: 'w', vals: rows.map(function (x) { return x.interest; }) }], desc: 'Each year\'s payments split into principal and interest.' },
        table: { head: ['Year', 'Principal repaid', 'Interest paid', 'Balance owed at year end'], rows: rows.map(function (x) { return [x.year, x.principal, x.interest, x.balance]; }), money: [1, 2, 3] }
      };
    }
  };


  /* ================= Can we afford this loan ================= */
  function AF() { return window.AFFORD || require('./afford_core.js'); }
  D.afford = {
    groups: [
      { title: '1. Money coming in', sub: 'Take-home pay for the household', open: true, ids: ['income', 'bonus'] },
      { title: '2. Money going out each month', sub: 'Living costs and what you want to keep saving', open: true, ids: ['living', 'savings'] },
      { title: '3. Loans you already have', sub: 'Up to three, with the months left on each', ids: ['l1e', 'l1m', 'l2e', 'l2m', 'l3e', 'l3m'] },
      { title: '4. The new loan', sub: 'Price, down payment, rate and period', open: true, ids: ['price', 'down', 'rate', 'tenure', 'fee', 'running'] },
      { title: '5. Your safety net', sub: 'Emergency fund and where the down payment comes from', ids: ['emergency', 'dpFrom'] },
      { title: '6. Optional: pay extra, or invest instead', sub: 'Compare prepaying the loan with investing the same money', ids: ['extra', 'invRet', 'invTax'] }
    ],
    inputs: [
      money('income', 'Take-home income of the household', 150000, 1000, 1e8, { unit2: 'a month', smin: 20000, smax: 500000, sstep: 5000, hint: 'What reaches your bank accounts each month after tax, from all earners in the household.' }),
      money('bonus', 'Yearly bonus or other yearly income (optional)', 0, 0, 1e9, { unit2: 'a year', smin: 0, smax: 2000000, sstep: 10000, hint: 'Spread evenly over the year. Leave at 0 if it is not certain.' }),
      money('living', 'Living costs each month, without any loan EMIs', 70000, 0, 1e8, { unit2: 'a month', smin: 10000, smax: 400000, sstep: 2500, hint: 'Rent, food, bills, school fees, insurance premiums, travel and everything else you spend. Leave out loan EMIs, they go in the next groups.' }),
      money('savings', 'Savings you want to keep making each month', 30000, 0, 1e8, { unit2: 'a month', smin: 0, smax: 300000, sstep: 2500, hint: 'Investments and other saving you do not want to stop. If you could pause some, enter only what you would keep.' }),
      money('l1e', 'Existing loan 1: monthly EMI', 0, 0, 1e7, { unit2: 'a month', smin: 0, smax: 150000, sstep: 1000, hint: 'Personal loan, car loan, credit card instalments and so on. Leave at 0 if you have none.' }),
      { id: 'l1m', label: 'Existing loan 1: months left', kind: 'int', def: 0, min: 0, max: 480, unit2: 'months', smin: 0, smax: 120, sstep: 1, show: function (v) { return v.l1e > 0; } },
      money('l2e', 'Existing loan 2: monthly EMI', 0, 0, 1e7, { unit2: 'a month', smin: 0, smax: 150000, sstep: 1000, show: function (v) { return v.l1e > 0; } }),
      { id: 'l2m', label: 'Existing loan 2: months left', kind: 'int', def: 0, min: 0, max: 480, unit2: 'months', smin: 0, smax: 120, sstep: 1, show: function (v) { return v.l2e > 0; } },
      money('l3e', 'Existing loan 3: monthly EMI', 0, 0, 1e7, { unit2: 'a month', smin: 0, smax: 150000, sstep: 1000, show: function (v) { return v.l2e > 0; } }),
      { id: 'l3m', label: 'Existing loan 3: months left', kind: 'int', def: 0, min: 0, max: 480, unit2: 'months', smin: 0, smax: 120, sstep: 1, show: function (v) { return v.l3e > 0; } },
      money('price', 'Price of what you want to buy', 1000000, 10000, 1e10, { smin: 100000, smax: 20000000, sstep: 50000, words: true, hint: 'The on-road or all-in price, for a car, or the agreed price, for anything else.' }),
      money('down', 'Down payment you will make', 200000, 0, 1e10, { smin: 0, smax: 10000000, sstep: 25000, words: true, hint: 'The loan is the price minus this amount.' }),
      rate('rate', 'Loan interest rate', 9, { max: 40, smax: 24, sstep: 0.1, hint: 'Yearly rate on the loan offer. Rates differ with the lender, the type of loan and your credit record.' }),
      years('tenure', 'Loan period', 5, 1, 30, { smax: 25 }),
      rate('fee', 'Processing fee and other charges', 0.5, { max: 10, smax: 5, sstep: 0.1, hint: 'As a share of the loan, paid once at the start. Use 0 if there are none.' }),
      money('running', 'New running costs each month', 5000, 0, 1e7, { unit2: 'a month', smin: 0, smax: 50000, sstep: 500, hint: 'Fuel, insurance, parking and upkeep for a vehicle, or maintenance for a home. These come on top of the EMI.' }),
      money('emergency', 'Emergency fund you have now', 300000, 0, 1e10, { smin: 0, smax: 3000000, sstep: 25000, hint: 'Cash and near-cash you can reach in days, that is not meant for anything else.' }),
      sel('dpFrom', 'Where does the down payment come from?', 'savings', [['savings', 'Other savings, not the emergency fund'], ['emergency', 'The emergency fund']], { hint: 'Paying from the emergency fund lowers your safety net for the same loan.' }),
      money('extra', 'Extra you could pay each month toward the loan (optional)', 0, 0, 1e8, { unit2: 'a month', smin: 0, smax: 100000, sstep: 1000, hint: 'Leave at 0 to skip this comparison. Check your loan terms for rules and charges on part payments.' }),
      rate('invRet', 'Yearly return if you invested it instead, before tax', 9, { max: 30, smax: 16, sstep: 0.1, hint: 'An example, not a forecast. Returns change every year and can be negative.', show: function (v) { return v.extra > 0; } }),
      rate('invTax', 'Tax on the gain from investing', 12.5, { max: 40, smax: 30, sstep: 0.5, hint: 'Taken off the gain when we count the final value, so the return you type above is before this tax.', show: function (v) { return v.extra > 0; } })
    ],
    run: function (v) {
      if (v.down >= v.price) return { error: 'The down payment covers the whole price, so there is no loan to test. Lower the down payment to see the loan.' };
      var r = AF().analyze(v), cards, msg, lv = r.verdict.level;
      var head = lv === 'ok' ? 'This looks <b>comfortable</b>' : lv === 'tight' ? 'This looks <b>tight</b>' : 'This <b>does not fit</b>';
      msg = head + ' on the numbers you gave.' + (r.verdict.reasons.length ? ' ' + r.verdict.reasons.map(function (x, i) { return (i ? '; ' : 'Because ') + esc(x); }).join('') + '.' : ' All EMIs stay under ' + pct(AF().T.SHARE_TIGHT * 100, 0) + ' of take-home pay and you keep a cushion.') + ' These are rules of thumb on your own figures, not advice, and a lender will apply its own rules.';
      cards = [
        { l: 'Money left each month, with the loan', v: I(Math.round(r.left1)), s: 'was ' + I(Math.round(r.leftNo1)) + ' without it', main: 1, tone: r.left1 < 0 ? 'warn' : '' },
        { l: 'All EMIs as a share of take-home', v: pct(r.share * 100, 0), s: 'was ' + pct(r.shareNo * 100, 0) + ' before the new loan', tone: r.share > AF().T.SHARE_TIGHT ? 'warn' : '' },
        { l: 'New loan EMI', v: I(Math.round(r.newEmi)), s: 'on ' + S(r.loanAmt) + ' for ' + FC.ym(r.n) },
        { l: 'Emergency fund cover', v: r.cover.toFixed(1).replace(/\.0$/, '') + ' months', s: 'of living costs and EMIs, after the down payment' + (v.dpFrom === 'emergency' ? ' (taken from it)' : ''), tone: r.cover < AF().T.COVER_TIGHT ? 'warn' : '' },
        { l: 'Cash needed today', v: S(r.cash), s: 'down payment plus the processing fee' }
      ];
      var out = {
        msg: msg, cards: cards,
        chart: { type: 'line', x: r.timeline.map(function (x) { return x.year; }), series: [{ name: 'Money left, without the loan', c: 'b', vals: r.timeline.map(function (x) { return x.leftNo; }), dash: true }, { name: 'Money left, with the loan', c: 'a', vals: r.timeline.map(function (x) { return x.left; }) }], desc: 'Average money left each month after all costs, by year. Everything is in today\'s money, so income and costs are assumed to rise together.', tipPrefix: 'Year ' },
        sens: [{ title: 'The same loan over different periods', head: ['Loan period', 'EMI', 'Total interest', 'All EMIs, share of take-home', 'Money left each month', 'Verdict'], rows: r.rows.map(function (x) { return [FC.ym(x.tenure * 12) + (x.chosen ? ' (yours)' : ''), I(Math.round(x.emi)), S(x.interest), pct(x.share * 100, 0), I(Math.round(x.left)), x.level === 'ok' ? 'Comfortable' : x.level === 'tight' ? 'Tight' : 'Does not fit']; }) }],
        notes: ['A shorter period costs less interest but a higher EMI. A longer one eases each month and costs more in total. Whether a lender allows part payments or charges for them is a matter of your loan agreement, so read it or ask the lender in writing.']
      };
      if (r.prepay) {
        var pp = r.prepay, better = pp.diff > 0;
        out.sens.push({ title: 'Paying extra versus investing the same money', head: ['', 'Pay ' + I(v.extra) + ' extra each month', 'Invest ' + I(v.extra) + ' each month'], rows: [['Loan ends', FC.ym(pp.k) + ' (' + FC.ym(pp.monthsSaved) + ' earlier)', FC.ym(r.n)], ['Interest saved', S(pp.interestSaved), '0'], ['Money you hold at the end of the loan period', S(pp.finalPrepay), S(pp.finalInvest)]] });
        out.notes.push('At ' + pct(v.invRet) + ' a year before tax, with ' + pct(v.invTax) + ' tax on the gain, ' + (better ? 'investing' : 'paying extra') + ' ends <b>' + S(Math.abs(pp.diff)) + ' ahead</b>. The break-even return, where both end level, is about <b>' + pct(pp.breakEven) + '</b> a year before tax. Investment returns are not guaranteed and the loan interest saved is.');
      }
      return out;
    }
  };


  /* ================= Family cash-flow planner ================= */
  function CF() { return window.CASHFLOW || require('./cash_core.js'); }
  var kidsN = function (v) { return Math.round(v.kids || 0); };
  var brkOn = function (v) { return v.brkWho === 'you' || v.brkWho === 'partner'; };
  D.cash = {
    groups: [
      { title: '1. You and your partner', sub: 'Ages, and when each of you stops earning', open: true, ids: ['age', 'retAge', 'pAge', 'pStop'] },
      { title: '2. Income', sub: 'Take-home pay and how fast it grows', open: true, ids: ['inc', 'incG', 'pInc', 'pIncG', 'oth', 'othG', 'othStop', 'inflow', 'inflowAge'] },
      { title: '3. A career break', sub: 'Optional: a stretch of lower pay or none', ids: ['brkWho', 'brkAge', 'brkYears', 'brkPct', 'rejoinPct'] },
      { title: '4. Spending', sub: 'Living costs and how prices rise', open: true, ids: ['living', 'extraYear', 'infl'] },
      { title: '5. Children', sub: 'How many, when, and what each stage costs', ids: ['kids', 'kid1Age', 'kid2Age', 'kid3Age', 'cost0', 'cost6', 'cost18', 'kidInfl'] },
      { title: '6. Loans and big one-off costs', sub: 'EMIs with months left, and costs like a car or a wedding', ids: ['loan1e', 'loan1m', 'loan2e', 'loan2m', 'big1', 'big1Age', 'big2', 'big2Age'] },
      { title: '7. What you have saved', sub: 'Investments, emergency fund and returns', ids: ['invNow', 'emergency', 'ret'] },
      { title: '8. After you stop earning (for the market test)', sub: 'Used only when you press Run the market test', ids: ['lifeAge', 'postMonthly', 'postPremium', 'postHealth', 'mix', 'jobOn', 'jobProb', 'jobMonths'] }
    ],
    inputs: [
      { id: 'age', label: 'Your age today', kind: 'int', def: 30, min: 18, max: 80, unit2: 'years', smin: 20, smax: 60, sstep: 1 },
      { id: 'retAge', label: 'Age you plan to stop earning', kind: 'int', def: 55, min: 19, max: 90, unit2: 'years', smin: 35, smax: 70, sstep: 1, hint: 'The plan runs from today to this age. After that, your retirement plan takes over.' },
      { id: 'pAge', label: 'Your partner\'s age (0 if none)', kind: 'int', def: 27, min: 0, max: 80, unit2: 'years', smin: 0, smax: 60, sstep: 1 },
      { id: 'pStop', label: 'Age your partner stops earning', kind: 'int', def: 55, min: 0, max: 90, unit2: 'years', smin: 35, smax: 70, sstep: 1, show: function (v) { return v.pAge > 0; } },
      money('inc', 'Your take-home pay', 120000, 0, 1e8, { unit2: 'a month', smin: 0, smax: 500000, sstep: 5000, hint: 'After tax, in today\'s money.' }),
      rate('incG', 'Yearly rise in your pay', 7, { min: -10, max: 30, smax: 15, sstep: 0.5, hint: 'An example, not a forecast. Pay can stall or fall, and the scenarios below test a slower rise.' }),
      money('pInc', 'Your partner\'s take-home pay', 33000, 0, 1e8, { unit2: 'a month', smin: 0, smax: 500000, sstep: 5000, show: function (v) { return v.pAge > 0; } }),
      rate('pIncG', 'Yearly rise in your partner\'s pay', 7, { min: -10, max: 30, smax: 15, sstep: 0.5, show: function (v) { return v.pAge > 0 && v.pInc > 0; } }),
      money('oth', 'Other income (rent, a family business and so on)', 0, 0, 1e8, { unit2: 'a month', smin: 0, smax: 300000, sstep: 5000, hint: 'Count only income you can rely on.' }),
      rate('othG', 'Yearly rise in other income', 5, { min: -10, max: 30, smax: 12, sstep: 0.5, show: function (v) { return v.oth > 0; } }),
      { id: 'othStop', label: 'Other income lasts until your age', kind: 'int', def: 90, min: 0, max: 100, unit2: 'years', smin: 40, smax: 90, sstep: 1, show: function (v) { return v.oth > 0; } },
      money('inflow', 'A one-time sum you expect (inheritance, sale)', 0, 0, 1e10, { smin: 0, smax: 50000000, sstep: 500000, words: true, hint: 'Counted only in the year you enter below. Do not count it unless you are sure of the timing. Enter it in today\'s money.' }),
      { id: 'inflowAge', label: 'Your age when it arrives', kind: 'int', def: 50, min: 0, max: 100, unit2: 'years', smin: 30, smax: 70, sstep: 1, show: function (v) { return v.inflow > 0; } },
      sel('brkWho', 'Who takes a career break?', 'none', [['none', 'No one'], ['partner', 'My partner'], ['you', 'Me']]),
      { id: 'brkAge', label: 'Your age when the break starts', kind: 'int', def: 35, min: 18, max: 80, unit2: 'years', smin: 25, smax: 60, sstep: 1, show: brkOn },
      { id: 'brkYears', label: 'How long the break lasts', kind: 'int', def: 3, min: 0, max: 30, unit2: 'years', smin: 0, smax: 10, sstep: 1, show: brkOn },
      { id: 'brkPct', label: 'Pay during the break, as a share of normal', kind: 'pct', def: 0, min: 0, max: 100, step: 5, unit2: '%', smin: 0, smax: 100, sstep: 5, show: brkOn, hint: '0 means no pay. 50 means half, for example part-time work.' },
      { id: 'rejoinPct', label: 'Pay after the break, as a share of what it would have been', kind: 'pct', def: 80, min: 0, max: 150, step: 5, unit2: '%', smin: 40, smax: 120, sstep: 5, show: brkOn, hint: 'Returning to work often means starting lower than the path you would have followed. 100 means no loss.' },
      money('living', 'Living costs each month', 45000, 0, 1e8, { unit2: 'a month', smin: 10000, smax: 300000, sstep: 2500, hint: 'Rent, food, bills, transport and the rest, in today\'s money. Leave out loan EMIs and the child costs below.' }),
      money('extraYear', 'Yearly extras (travel, gifts, insurance premiums)', 100000, 0, 1e9, { unit2: 'a year', smin: 0, smax: 1000000, sstep: 10000 }),
      rate('infl', 'Yearly price rise (inflation)', 6, { max: 20, smax: 12, chips: [4, 5, 6, 7] }),
      { id: 'kids', label: 'Children you plan to have, or already have', kind: 'int', def: 2, min: 0, max: 3, unit2: 'children', smin: 0, smax: 3, sstep: 1 },
      { id: 'kid1Age', label: 'Your age at the first child\'s birth', kind: 'int', def: 32, min: 18, max: 80, unit2: 'years', smin: 25, smax: 45, sstep: 1, show: function (v) { return kidsN(v) >= 1; }, hint: 'Use your age at the birth, or the age you had then if the child is already here.' },
      { id: 'kid2Age', label: 'Your age at the second child\'s birth', kind: 'int', def: 36, min: 18, max: 80, unit2: 'years', smin: 25, smax: 48, sstep: 1, show: function (v) { return kidsN(v) >= 2; } },
      { id: 'kid3Age', label: 'Your age at the third child\'s birth', kind: 'int', def: 39, min: 18, max: 80, unit2: 'years', smin: 25, smax: 50, sstep: 1, show: function (v) { return kidsN(v) >= 3; } },
      money('cost0', 'Cost of a child, up to age 5', 15000, 0, 1e7, { unit2: 'a month', smin: 0, smax: 60000, sstep: 1000, show: function (v) { return kidsN(v) >= 1; }, hint: 'Extra costs for each child, in today\'s money: food, health, childcare, nursery.' }),
      money('cost6', 'Cost of a child, ages 6 to 17', 25000, 0, 1e7, { unit2: 'a month', smin: 0, smax: 100000, sstep: 1000, show: function (v) { return kidsN(v) >= 1; }, hint: 'School fees, activities, tuition and daily costs.' }),
      money('cost18', 'Cost of a child, ages 18 to 21', 40000, 0, 1e7, { unit2: 'a month', smin: 0, smax: 150000, sstep: 2500, show: function (v) { return kidsN(v) >= 1; }, hint: 'College and living costs. If you keep a separate education fund, enter only what is not covered by it.' }),
      rate('kidInfl', 'Yearly rise in child costs', 8, { max: 20, smax: 14, sstep: 0.5, show: function (v) { return kidsN(v) >= 1; }, hint: 'Education and childcare costs have tended to rise faster than general prices.' }),
      money('loan1e', 'Loan 1: monthly EMI', 0, 0, 1e7, { unit2: 'a month', smin: 0, smax: 150000, sstep: 1000 }),
      { id: 'loan1m', label: 'Loan 1: months left', kind: 'int', def: 0, min: 0, max: 480, unit2: 'months', smin: 0, smax: 240, sstep: 1, show: function (v) { return v.loan1e > 0; } },
      money('loan2e', 'Loan 2: monthly EMI', 0, 0, 1e7, { unit2: 'a month', smin: 0, smax: 150000, sstep: 1000, show: function (v) { return v.loan1e > 0; } }),
      { id: 'loan2m', label: 'Loan 2: months left', kind: 'int', def: 0, min: 0, max: 480, unit2: 'months', smin: 0, smax: 240, sstep: 1, show: function (v) { return v.loan2e > 0; } },
      money('big1', 'A big one-off cost (car, wedding, home work)', 0, 0, 1e10, { smin: 0, smax: 10000000, sstep: 100000, words: true, hint: 'Today\'s money. It rises with inflation until the year you enter.' }),
      { id: 'big1Age', label: 'Your age at that cost', kind: 'int', def: 40, min: 0, max: 100, unit2: 'years', smin: 30, smax: 70, sstep: 1, show: function (v) { return v.big1 > 0; } },
      money('big2', 'A second big one-off cost', 0, 0, 1e10, { smin: 0, smax: 10000000, sstep: 100000, words: true, show: function (v) { return v.big1 > 0; } }),
      { id: 'big2Age', label: 'Your age at the second cost', kind: 'int', def: 45, min: 0, max: 100, unit2: 'years', smin: 30, smax: 70, sstep: 1, show: function (v) { return v.big2 > 0; } },
      money('invNow', 'Investments today', 4000000, 0, 1e10, { smin: 0, smax: 50000000, sstep: 100000, words: true, hint: 'Money you can invest for this plan, kept apart from the emergency fund.' }),
      money('emergency', 'Emergency fund today', 500000, 0, 1e10, { smin: 0, smax: 5000000, sstep: 25000 }),
      rate('ret', 'Yearly return on investments, after tax', 8, { max: 25, smax: 14, sstep: 0.1, chips: [6, 8, 10], hint: 'An example, not a forecast. Real returns change every year and can be negative.' }),
      { id: 'lifeAge', label: 'Plan the money to your age', kind: 'int', def: 90, min: 60, max: 110, unit2: 'years', smin: 80, smax: 100, sstep: 1, hint: 'The market test checks that the money lasts to this age.' },
      money('postMonthly', 'Spending each month after you stop earning', 60000, 0, 1e8, { unit2: 'a month', smin: 10000, smax: 400000, sstep: 2500, hint: 'In today\'s money, without medical costs, which come next. Children may have left home by then and some costs may have ended, so it need not match your spending now.' }),
      money('postPremium', 'Health insurance premiums each year', 30000, 0, 1e8, { unit2: 'a year', smin: 0, smax: 300000, sstep: 5000, hint: 'The family\'s premiums once you stop earning, in today\'s money. They rise faster than prices and jump with age bands.' }),
      money('postHealth', 'Other health costs each year', 15000, 0, 1e8, { unit2: 'a year', smin: 0, smax: 300000, sstep: 5000, hint: 'Routine visits, medicines and tests that insurance does not pay. Rare big events are added by the test on its own.' }),
      sel('mix', 'Share of equity in your investments', 'high', [['low', '40% falling to 30% as you age'], ['mid', '60% falling to 40%'], ['high', '70% falling to 50% (the retirement calculators\' default)']], { hint: '"Equity" here means a blended mix of pure equity, hybrid and multi-asset funds, and "debt" means FDs, government bonds and the like. We do not name or recommend any fund. A SEBI-registered investment adviser can help you choose what fits you.' }),
      sel('jobOn', 'Include the risk of losing your job?', 'no', [['no', 'No, test the markets only'], ['yes', 'Yes, with a yearly chance']], { hint: 'When on, each year has a chance that you lose some months of your pay, and the test shows how the plan copes.' }),
      rate('jobProb', 'Chance of a job loss in any year', 4, { max: 30, smax: 15, sstep: 0.5, show: function (v) { return v.jobOn === 'yes'; }, hint: 'An assumption of yours. Pick something you think fits your field.' }),
      { id: 'jobMonths', label: 'Months without pay each time', kind: 'int', def: 6, min: 1, max: 24, unit2: 'months', smin: 1, smax: 18, sstep: 1, show: function (v) { return v.jobOn === 'yes'; }, hint: 'Your living costs carry on, so the months without pay come straight out of your savings.' }
    ],
    run: function (v) {
      var C = CF(), s = C.simulate(v);
      if (s.error) return { error: s.error };
      window.CASHFLOW_LAST = { v: v, s: s };
      var sc = C.scenarios(v), br = C.bridge(v, s), rows = s.rows, tn = s.tight;
      var hold = s.shortYears === 0;
      var msg = hold ? 'On these figures the money <b>holds up</b> every year to age ' + v.retAge + '. You end with about <b>' + S(s.end) + '</b> (' + S(s.endReal) + ' in today\'s money).'
        : 'On these figures the money <b>runs short from age ' + s.runsOut + '</b>, and there are ' + s.shortYears + ' year' + (s.shortYears > 1 ? 's' : '') + ' where spending is more than the money you have. The sooner and the deeper, the more you would have to change.';
      var cards = [
        { l: 'Investments at age ' + v.retAge, v: S(s.end), s: S(s.endReal) + ' in today\'s money', main: 1, tone: s.end < 0 ? 'warn' : '' },
        { l: 'Average saving each month', v: I(Math.round(s.avgSave)), s: 'in today\'s money, across all years' },
        { l: 'Tightest year', v: 'Age ' + tn.age, s: I(Math.round(tn.realSurplus / 12)) + ' a month left, in today\'s money', tone: tn.realSurplus < 0 ? 'warn' : '' },
        { l: 'Years of overspending', v: String(s.shortYears), s: s.shortYears ? 'the money is below zero from age ' + s.runsOut : 'the balance stays above zero', tone: s.shortYears ? 'warn' : '' },
        { l: 'Emergency fund cover', v: s.cover.toFixed(1).replace(/\.0$/, '') + ' months', s: 'of living costs and EMIs today', tone: s.cover < 3 ? 'warn' : '' }
      ];
      msg += ' <a href="#cf-mc">Test it against market ups and downs</a> further down.';
      var res = {
        msg: msg, cards: cards,
        charts: [
          { type: 'line', x: rows.map(function (r) { return r.age; }), series: [{ name: 'Spending, with children and loans', c: 'w', vals: rows.map(function (r) { return r.realOutgo; }), dash: true }, { name: 'Money coming in', c: 'a', vals: rows.map(function (r) { return r.realIncome; }) }], desc: 'Money in and money out each year, in today\'s money. When the dashed line is above the solid one, the year runs at a loss.', tipPrefix: 'Age ', axis: 'Horizontal axis: your age.' },
          { type: 'line', x: rows.map(function (r) { return r.age; }), series: [{ name: 'In the money of that year', c: 'b', vals: rows.map(function (r) { return r.balance; }), dash: true }, { name: 'In today\'s money', c: 'a', vals: rows.map(function (r) { return r.realBalance; }) }], desc: 'Your investments at the end of each year.', tipPrefix: 'Age ', axis: 'Horizontal axis: your age.' }
        ],
        sens: [{ title: 'What if things go less well?', head: ['Case', 'Investments at age ' + v.retAge + ', today\'s money', 'Years of overspending'], rows: sc.map(function (x) { return [x.name, x.error ? '-' : S(x.endReal), x.error ? '-' : (x.shortYears ? x.shortYears + ' (from age ' + x.runsOut + ')' : 'None')]; }) }],
        notes: [br.ok ? '<a href="calculator-detailed.html#' + hashFor(v, br) + '">Continue to the retirement plan calculator with these figures</a>. It takes your age, savings today, the first year\'s saving per month (' + I(br.sip) + ') and a yearly rise (' + br.step + '%) that gives about the same pot, and your spending, health costs and plan age from group 8. This is an approximation, and you can change every box there.' : 'This plan cannot be matched by one monthly saving and a yearly rise (' + (br.why === 'first' ? 'you save nothing in the first year' : 'the saving falls or rises too steeply over the years') + '), so there is no link into the retirement calculator. The market test below carries the whole year-by-year plan, so use that instead.',
          'Income, costs and returns are steady yearly figures here. Real life has job changes, health costs and market falls, which is why the table above tests a few of them. Everything is a planning aid and not advice.'],
        extra: '<section class="cf-mc" id="cf-mc" aria-labelledby="cf-mc-h"><h3 id="cf-mc-h">Now test it against market ups and downs</h3><p>The numbers above use one steady return. Real markets do not. This runs your year-by-year saving through the same simulation as the retirement calculators, 2,000 different futures, and carries on into your years after you stop earning. Set the boxes in group 8 first.</p><button type="button" class="btn green" id="cf-mc-run">Run the market test</button><div id="cf-mc-out" aria-live="polite"></div></section>',
        table: { head: ['Year', 'Age', 'Income', 'Spending', 'Left over', 'Investments at year end', 'Investments in today\'s money'], rows: rows.map(function (r) { return [r.year, r.age, r.income, r.outgo, r.surplus, r.balance, r.realBalance]; }), money: [2, 3, 4, 5, 6] }
      };
      return res;
    }
  };
  function hashFor(v, br) {
    var o = { age: Math.round(v.age), retAge: Math.round(v.retAge), savings: Math.round(v.invNow || 0), sip: br.sip, sipStep: br.step, dependents: Math.round(v.kids || 0), monthlyExp: Math.round(v.postMonthly || 0), lifeAge: Math.round(v.lifeAge || 90), premium: Math.round(v.postPremium || 0), health: Math.round(v.postHealth || 0) };
    if (v.pAge > 0) { o.couple = true; o.spAge = Math.round(v.pAge); }
    return btoa(unescape(encodeURIComponent(JSON.stringify(o))));
  }

  /* ================= FD and RD ================= */
  D.fdrd = {
    inputs: [
      sel('kind', 'Type of deposit', 'fd', [['fd', 'Fixed deposit (FD): one amount'], ['rd', 'Recurring deposit (RD): every month']]),
      money('principal', 'Amount you deposit', 100000, 1000, 1e10, { smin: 10000, smax: 5000000, sstep: 10000, show: function (v) { return v.kind !== 'rd'; } }),
      money('monthly', 'Monthly deposit', 5000, 100, 1e8, { unit2: 'a month', smin: 500, smax: 100000, sstep: 500, show: function (v) { return v.kind === 'rd'; } }),
      rate('rate', 'Yearly interest rate', 7, { max: 20, smax: 12, sstep: 0.1, chips: [6, 7, 8], hint: 'Check your bank\'s current rate. Rates change.' }),
      years('years', 'Period', 5, 0, 30, { smax: 15 }),
      { id: 'months', label: 'Extra months', kind: 'int', def: 0, min: 0, max: 11, unit2: 'months', smin: 0, smax: 11, sstep: 1 },
      sel('freq', 'Interest added', '4', [['4', 'Every quarter (most banks)'], ['12', 'Every month'], ['2', 'Every six months'], ['1', 'Once a year']], { show: function (v) { return v.kind !== 'rd'; } }),
      rate('tax', 'Tax on the interest (optional)', 0, { max: 45, smax: 30, sstep: 1, chips: [0, 5, 20, 30], hint: 'Your slab rate. This is a simple estimate taken from the total interest.' }),
      rate('infl', 'Yearly inflation (to show today\'s value)', 6, { max: 20, chips: [4, 5, 6, 7], smax: 12 })
    ],
    run: function (v) {
      var n = v.years * 12 + v.months;
      if (n < 1) return { error: 'Enter a period of at least one month.' };
      var rd = v.kind === 'rd', r, put, cards, rows;
      if (rd) { r = FC.rd({ monthly: v.monthly, rate: v.rate, months: n, tax: v.tax, infl: v.infl }); put = r.deposited; }
      else { r = FC.fd({ principal: v.principal, rate: v.rate, years: v.years, months: v.months, freq: +v.freq, tax: v.tax, infl: v.infl }); put = v.principal; }
      cards = [
        { l: 'You get at maturity', v: S(r.maturity), s: 'before tax, after ' + FC.ym(n), main: 1 },
        { l: rd ? 'You deposit in all' : 'You deposit', v: S(put), s: rd ? I(v.monthly) + ' a month' : 'once, at the start' },
        { l: 'Interest earned', v: S(r.interest), s: pct(r.interest / r.maturity * 100, 0) + ' of the maturity amount' }
      ];
      if (v.tax > 0) cards.push({ l: 'After tax (estimate)', v: S(r.afterTax), s: 'tax of about ' + S(r.tax) + ' on the interest' });
      else if (!rd) cards.push({ l: 'Effective yearly yield', v: pct(r.yieldPct, 2), s: 'after interest is added ' + ({ 1: 'yearly', 2: 'every six months', 4: 'quarterly', 12: 'monthly' })[v.freq] });
      cards.push({ l: 'In today\'s money', v: S(r.real), s: 'after ' + pct(v.infl) + ' yearly inflation' + (v.tax > 0 ? ' and tax' : '') });
      rows = r.rows;
      return {
        cards: cards,
        chart: { type: 'stack', x: rows.map(function (x) { return x.year; }), series: [{ name: 'You deposit', c: 'a', vals: rows.map(function (x) { return x.invested; }) }, { name: 'Interest', c: 'b', vals: rows.map(function (x) { return x.value - x.invested; }) }], desc: 'Bars by year: what you deposited and the interest on it.' },
        table: { head: ['Year', 'Deposited so far', 'Interest', 'Value'], rows: rows.map(function (x) { return [x.year, x.invested, x.value - x.invested, x.value]; }), money: [1, 2, 3] }
      };
    }
  };

  /* ================= Goal planner ================= */
  D.goal = {
    inputs: [
      money('goal', 'What the goal costs today', 2500000, 1000, 1e10, { smin: 100000, smax: 20000000, sstep: 100000, hint: 'For example a course, a wedding, a home deposit or a car, at today\'s prices.' }),
      years('years', 'Years until you need it', 12, 1, 50, { smax: 30 }),
      rate('goalInfl', 'Yearly rise in its price', 8, { max: 20, smax: 12, chips: [4, 6, 8, 10], hint: 'Some costs, such as education, tend to rise faster than general prices.' }),
      rate('ret', 'Expected yearly return on your savings', 10, { chips: [6, 8, 10, 12], hint: 'An example, not a forecast. Use a lower figure for a goal that is close.' }),
      money('saved', 'Already set aside for it (optional)', 0, 0, 1e10, { smin: 0, smax: 5000000, sstep: 50000 }),
      rate('stepPct', 'Raise your monthly amount every year by (optional)', 0, { max: 30, smax: 15, sstep: 1, chips: [0, 5, 10] })
    ],
    run: function (v) {
      var r = FC.goal({ goal: v.goal, years: v.years, goalInfl: v.goalInfl, ret: v.ret, saved: v.saved, stepPct: v.stepPct });
      var cards = [], msg = null;
      if (r.covered) {
        msg = 'Your savings of ' + I(v.saved) + ' should grow to about <b>' + S(r.savedFV) + '</b> at this return, which covers the ' + S(r.future) + ' the goal is expected to cost. You do not need a monthly amount, as long as the return holds.';
        cards.push({ l: 'The goal will cost', v: S(r.future), s: 'in ' + yrs(v.years) + ', at ' + pct(v.goalInfl) + ' a year', main: 1 });
        cards.push({ l: 'Your savings grow to', v: S(r.savedFV), s: 'at ' + pct(v.ret) + ' a year' });
      } else {
        cards.push({ l: 'Save every month', v: I(Math.ceil(r.sip)), s: v.stepPct > 0 ? 'in year 1, rising ' + pct(v.stepPct, 0) + ' a year' : 'for ' + yrs(v.years), main: 1 });
        cards.push({ l: 'The goal will cost', v: S(r.future), s: 'in ' + yrs(v.years) + ', at ' + pct(v.goalInfl) + ' a year' });
        cards.push({ l: 'Or one amount today', v: S(r.lumpsum), s: 'invested once instead of monthly' });
        if (v.saved > 0) cards.push({ l: 'Your savings grow to', v: S(r.savedFV), s: 'which covers ' + pct(r.savedFV / r.future * 100, 0) + ' of the cost' });
        if (r.sipLater != null) cards.push({ l: 'If you start a year later', v: I(Math.ceil(r.sipLater)), s: 'a month, which is ' + I(Math.ceil(r.sipLater - r.sip)) + ' more' });
      }
      var sens = around(v.ret).map(function (x) { var q = FC.goal({ goal: v.goal, years: v.years, goalInfl: v.goalInfl, ret: x, saved: v.saved, stepPct: v.stepPct }); return [pct(x) + (x === v.ret ? ' (yours)' : ''), q.covered ? 'Savings cover it' : I(Math.ceil(q.sip)) + ' a month']; });
      return {
        msg: msg, cards: cards,
        chart: { type: 'lines', x: r.rows.map(function (x) { return x.year; }), series: [{ name: 'Cost of the goal', c: 'w', dash: 1, vals: r.rows.map(function (x) { return x.target; }) }, { name: 'Your savings', c: 'b', vals: r.rows.map(function (x) { return x.plan; }) }], desc: 'Your savings growing to meet the rising cost of the goal.' },
        table: { head: ['Year', 'Cost of the goal', 'Your savings'], rows: r.rows.map(function (x) { return [x.year, x.target, x.plan]; }), money: [1, 2] },
        sens: { title: 'If returns are lower or higher', head: ['Yearly return', 'You would need'], rows: sens }
      };
    }
  };

  /* ================= Inflation ================= */
  D.inflation = {
    inputs: [
      sel('mode', 'I want to know', 'future', [['future', 'What something will cost in future'], ['today', 'What a future amount is worth today'], ['real', 'My return after inflation']]),
      money('amount', 'Cost today', 50000, 1, 1e12, { smin: 1000, smax: 1000000, sstep: 1000, show: function (v) { return v.mode !== 'real'; }, hint: 'For example your monthly spending.' }),
      years('years', 'Years from now', 25, 1, 80, { smax: 50, show: function (v) { return v.mode !== 'real'; } }),
      rate('ret', 'Your yearly return', 10, { smax: 20, chips: [6, 8, 10, 12], show: function (v) { return v.mode === 'real'; } }),
      rate('infl', 'Yearly inflation', 6, { max: 25, smax: 12, chips: [4, 5, 6, 7, 8], hint: 'Pick the rate for the thing you are planning. Education and health costs often rise faster than general prices.' })
    ],
    run: function (v) {
      var r = FC.inflation({ mode: v.mode, amount: v.amount, years: v.years, infl: v.infl, ret: v.ret });
      if (v.mode === 'real') {
        return { cards: [
          { l: 'Return after inflation (real return)', v: pct(r.real, 2) + ' a year', s: 'from ' + pct(v.ret) + ' return and ' + pct(v.infl) + ' inflation', main: 1 },
          { l: 'Simple subtraction says', v: pct(r.naive, 2), s: 'The exact figure is a little higher, because prices and returns compound together.' }
        ] };
      }
      var fut = v.mode === 'future', cards;
      if (fut) cards = [
        { l: 'The same spending in ' + yrs(v.years), v: S(r.value), s: r.factor.toFixed(2).replace(/\.00$/, '') + ' times today\'s cost', main: 1 },
        { l: 'Cost today', v: S(v.amount), s: 'at today\'s prices' },
        { l: 'Prices double about every', v: r.halving ? yrs(r.halving) : 'never', s: 'at ' + pct(v.infl) + ' a year' }
      ];
      else cards = [
        { l: 'Worth in today\'s money', v: S(r.value), s: 'It buys what ' + S(r.value) + ' buys today', main: 1 },
        { l: 'The future amount', v: S(v.amount), s: 'in ' + yrs(v.years) },
        { l: 'Buying power left', v: pct(r.factor * 100, 0), s: 'of what the same rupees buy today' }
      ];
      return {
        cards: cards,
        chart: { type: 'lines', x: r.rows.map(function (x) { return x.year; }), series: [{ name: fut ? 'Cost of the same spending' : 'Worth in today\'s money', c: fut ? 'w' : 'a', vals: r.rows.map(function (x) { return x.value; }) }], desc: fut ? 'How the cost rises year by year.' : 'How the buying power of the amount falls year by year.' },
        table: { head: ['Year', fut ? 'Cost' : 'Worth in today\'s money'], rows: r.rows.map(function (x) { return [x.year, x.value]; }), money: [1] }
      };
    }
  };

  /* ================================================================== */
  /*                         rendering engine                            */
  /* ================= Buy, build or rent ================= */
  var HM = function () { return window.HOME; };
  function homeOpts(v) { return { type: v.type, years: v.years, infl: v.infl, price: v.price, landShare: v.landShare, bldg: v.bldg, buildMonths: v.buildMonths, duty: v.duty, broker: v.broker, interiors: v.interiors,
    loan: v.loan, rate: v.rate, tenure: v.tenure, fee: v.fee, relief: v.relief, reliefCap: v.reliefCap, slab: v.slab, maint: v.maint, other: v.other, mInfl: v.mInfl, renoEvery: v.renoEvery, renoPct: v.renoPct,
    landG: v.landG, bldG: v.bldG, sellCost: v.sellCost, cgt: v.cgt, rent: v.rent, rentG: v.rentG, depMonths: v.depMonths, inv: v.inv, invTax: v.invTax }; }
  function ahead(x) { return (x >= 0 ? 'Owning ahead by ' : 'Renting ahead by ') + S(Math.abs(x)); }
  function aheadShort(x) { return (x >= 0 ? 'Own +' : 'Rent +') + S(Math.abs(x)); }
  function isBuild(v) { return v.type === 'build'; }
  D.home = {
    groups: [
      { title: '1. What you are comparing', sub: 'Type of home, and for how long', open: true, ids: ['type', 'years', 'infl'] },
      { title: '2. The home and what it costs', sub: 'Price, land and building, one-time costs', open: true, ids: ['price', 'landShare', 'bldg', 'buildMonths', 'duty', 'broker', 'interiors'] },
      { title: '3. How you pay', sub: 'Loan, interest, tax relief', ids: ['loan', 'rate', 'tenure', 'fee', 'relief', 'slab', 'reliefCap'] },
      { title: '4. Running costs of owning', sub: 'Maintenance, property tax, repairs', ids: ['maint', 'other', 'mInfl', 'renoEvery', 'renoPct'] },
      { title: '5. How values change', sub: 'Land, building, selling', ids: ['landG', 'bldG', 'sellCost', 'cgt'] },
      { title: '6. If you rent instead', sub: 'Rent, rent rise, deposit', ids: ['rent', 'rentG', 'depMonths'] },
      { title: '7. Investing the difference', sub: 'What the money earns if it is not in a home', ids: ['inv', 'invTax'] }
    ],
    inputs: [
      sel('type', 'What would you own?', 'flat', [['flat', 'A ready flat'], ['house', 'A ready independent house'], ['build', 'A plot, with a house built on it']], { hint: 'Pick one. Some boxes change to match.' }),
      years('years', 'Compare over', 20, 3, 40, { smax: 40, hint: 'How long you expect to stay. At the end the home is sold in the comparison, so choose the years you really expect to hold it.' }),
      rate('infl', 'Yearly inflation (for today\'s money)', 6, { max: 20, smax: 12, chips: [4, 5, 6, 7], hint: 'Only used to show the final figures in today\'s money.' }),

      { id: 'price', kind: 'money', def: 10000000, min: 100000, max: 10000000000, unit: '\u20B9', smin: 1000000, smax: 50000000, sstep: 100000, words: true, label: 'Price of the home',
        labelFn: function (v) { return isBuild(v) ? 'Cost of the plot' : (v.type === 'house' ? 'Price of the house (with its land)' : 'Price of the flat'); },
        hint: 'The agreed price, before stamp duty and other costs.', hintFn: function (v) { return isBuild(v) ? 'The land only. The cost of the house comes next.' : 'The agreed price, before stamp duty and other costs.'; } },
      { id: 'landShare', kind: 'pct', def: 60, min: 0, max: 100, step: 1, unit2: '%', smin: 0, smax: 100, sstep: 5, label: 'Share of the price that is land', show: function (v) { return !isBuild(v); },
        hint: 'Land tends to gain value and a building loses value with age, so the split matters. For a flat it is your undivided share of the land, often half or more of the price in a city. A valuer or the sale papers can tell you.' },
      money('bldg', 'Cost of building the house', 5000000, 100000, 10000000000, { smin: 1000000, smax: 30000000, sstep: 100000, show: isBuild, hint: 'What the construction will cost, paid evenly over the building time. Include the architect\'s fee.' }),
      { id: 'buildMonths', kind: 'int', def: 18, min: 1, max: 60, unit2: 'months', smin: 6, smax: 36, sstep: 1, label: 'Time to build', show: isBuild,
        hint: 'Until the house is ready you keep paying rent, plus interest (only interest) on the part of the loan paid out so far.' },
      rate('duty', 'Stamp duty and registration', 6, { max: 15, smax: 10, sstep: 0.5, hint: 'A share of the price. It depends on the state and sometimes on who buys, so check yours.' }),
      rate('broker', 'Brokerage, legal and other one-time costs', 1, { max: 10, smax: 5, sstep: 0.25, hint: 'As a share of the price. Use 0 if there are none.' }),
      money('interiors', 'Interiors and furnishing', 500000, 0, 1000000000, { smin: 0, smax: 3000000, sstep: 50000, hint: 'Spent once when you move in and counted as not coming back when you sell. Use 0 to leave it out.' }),

      { id: 'loan', kind: 'money', def: 7000000, min: 0, max: 10000000000, unit: '\u20B9', smin: 0, smax: 50000000, sstep: 100000, words: true, label: 'Home loan amount',
        hint: 'Enter 0 for an all-cash purchase.', hintFn: function (v) { var o = homeOpts(v); if (!(o.price > 0)) return ''; var c = HM().costs(o); var own = c.total - (o.loan || 0);
          return 'Total cost of the project: ' + I(Math.round(c.total)) + '. Your own cash: ' + (isNaN(own) ? '' : I(Math.round(own))) + ' (plus any loan fee). ' + (o.loan > c.total ? 'The loan cannot be more than the total cost.' : (c.total > 0 && o.loan / c.total > 0.9 ? 'Banks usually lend less than this share of the cost, so check what you can get.' : 'Enter 0 for an all-cash purchase.')); } },
      rate('rate', 'Loan interest rate', 8.5, { max: 25, smax: 14, sstep: 0.1, hint: 'Yearly. Real loans have floating rates that change; we use one rate for the whole loan.', show: function (v) { return v.loan > 0; } }),
      years('tenure', 'Loan period', 20, 1, 40, { smax: 30, hint: 'Instalments start when the home is ready. If the loan is longer than the comparison, what is still owed is cleared at the end.', show: function (v) { return v.loan > 0; } }),
      rate('fee', 'Loan processing fee', 0.5, { max: 5, smax: 3, sstep: 0.1, hint: 'As a share of the loan, paid on day one from your own cash.', show: function (v) { return v.loan > 0; } }),
      sel('relief', 'Tax relief on the loan interest', 'no', [['no', 'No relief'], ['yes', 'Yes, claim the relief']], { hint: 'Relief on interest for a home you live in is available only under the old tax regime, up to a yearly limit, and the rules change. Choose No if you are unsure.', show: function (v) { return v.loan > 0; } }),
      rate('slab', 'Your tax rate', 30, { max: 45, smax: 45, sstep: 1, hint: 'The rate at which the relief saves you tax.', show: function (v) { return v.loan > 0 && v.relief === 'yes'; } }),
      money('reliefCap', 'Yearly limit on interest that can be claimed', 200000, 0, 100000000, { smin: 0, smax: 500000, sstep: 25000, hint: 'The limit for a home you live in has been \u20B92,00,000 a year. Check the current limit.', show: function (v) { return v.loan > 0 && v.relief === 'yes'; } }),

      { id: 'maint', kind: 'money', def: 4000, min: 0, max: 10000000, unit: '\u20B9', unit2: 'a month', smin: 0, smax: 30000, sstep: 500, words: true, label: 'Maintenance a month, in today\'s money',
        labelFn: function (v) { return v.type === 'flat' ? 'Society maintenance a month, in today\'s money' : 'Upkeep a month, in today\'s money'; },
        hint: 'A flat: society charges, water, security, sinking fund. A house: cleaning, small repairs, garden, water and power.' },
      money('other', 'Property tax, insurance and other yearly costs', 12000, 0, 100000000, { unit2: 'a year', smin: 0, smax: 200000, sstep: 1000, hint: 'In today\'s money. Municipal property tax, home insurance and similar.' }),
      rate('mInfl', 'Yearly rise in these costs', 6, { max: 20, smax: 12, chips: [4, 5, 6, 7], hint: 'Maintenance and repair costs usually rise about as fast as prices in general.' }),
      { id: 'renoEvery', kind: 'int', def: 10, min: 0, max: 50, unit2: 'years', smin: 0, smax: 30, sstep: 1, label: 'Big repairs every', hint: 'A full refresh (paint, plumbing, waterproofing, roof) after this many years, again and again. 0 means never.' },
      rate('renoPct', 'Cost of each big repair', 8, { max: 100, smax: 30, sstep: 1, hint: 'As a share of the building\'s cost in today\'s money. It rises with the yearly rise in costs above.', show: function (v) { return v.renoEvery > 0; } }),

      rate('landG', 'Land: yearly rise in value', 8, { min: -10, max: 30, smin: -5, smax: 20, sstep: 0.5, chips: [4, 6, 8, 10], hint: 'An example, not a forecast. Land in different places has grown very differently, and some has not grown at all.' }),
      rate('bldG', 'Building: yearly change in value', -1, { min: -10, max: 15, smin: -6, smax: 8, sstep: 0.5, hint: 'Buildings wear with age, so this is often below zero. -1 means the building loses 1% of its value a year.' }),
      rate('sellCost', 'Cost of selling', 2, { max: 10, smax: 6, sstep: 0.25, hint: 'Brokerage and other costs when you sell, as a share of the sale value.' }),
      rate('cgt', 'Tax on the profit when you sell', 12.5, { max: 45, smax: 45, sstep: 0.5, hint: 'At present most homes held more than two years are taxed at 12.5% on the gain. Rules change and there are exemptions, so check with a tax professional. Enter 0 to leave tax out.' }),

      money('rent', 'Rent for a similar home, a month', 22000, 0, 100000000, { unit2: 'a month', smin: 0, smax: 200000, sstep: 1000, hint: 'What you would pay today to rent a home like this one.',
        }),
      rate('rentG', 'Yearly rise in rent', 5, { max: 20, smax: 12, chips: [3, 5, 7, 10], hint: 'Rents in many cities rise about 3% to 8% a year, but your lease and area decide.' }),
      { id: 'depMonths', kind: 'int', def: 3, min: 0, max: 24, unit2: 'months of rent', smin: 0, smax: 12, sstep: 1, label: 'Refundable deposit', hint: 'Paid on day one and topped up when rent rises. It earns nothing and comes back at the end.' },

      rate('inv', 'Return on the money you invest instead', 8, { max: 30, smax: 15, sstep: 0.5, chips: [6, 8, 10, 12], hint: 'A yearly figure after fund costs and before tax. An example, not a forecast. We do not name or recommend any fund; speak to a SEBI-registered investment adviser.' }),
      rate('invTax', 'Tax on the gain from the investments', 12.5, { max: 45, smax: 45, sstep: 0.5, hint: 'Paid at the end on the gain. Enter 0 to leave tax out.' })
    ],
    run: function (v) {
      var HC = HM(), o = homeOpts(v), r = HC.run(o);
      if (r.error) return { error: r.error };
      var T = r.T, last = r.rows[r.rows.length - 1], c = r.costs, lead = r.leader === 'own';
      var cards = [
        { l: 'After ' + yrs(T) + (lead ? ', owning comes out ahead by' : ', renting and investing comes out ahead by'), v: S(Math.abs(r.diff)), main: 1,
          s: 'In today\'s money that is ' + S(Math.abs(r.diffReal)) + '. ' + (r.leadAlways ? 'It is ahead in every year of the comparison.' : 'It is ahead from year ' + r.leadFrom + ' onward.') },
        { l: 'If you own: what you end with', v: S(r.ownNet), s: 'Home sold for ' + S(r.homeNet + r.loanLeft) + ' after selling costs and tax' + (r.loanLeft > 0 ? ', less the ' + S(r.loanLeft) + ' still owed' : '') + (r.potO > 1 ? ', plus ' + S(r.potO) + ' of savings invested' : '') + '.' },
        { l: 'If you rent and invest: what you end with', v: S(r.rentNet), s: 'Your starting cash and every month\'s saving, grown at ' + pct(v.inv) + ' a year and after tax, plus the deposit back.' },
        { l: 'Cash you put in on day one', v: S(r.W0), s: 'Down payment, one-time costs' + (r.fee > 0 ? ' and loan fee' : '') + '. The renter invests this same amount.' }
      ];
      if (v.loan > 0) cards.push({ l: 'Monthly loan instalment', v: S(r.emi), s: 'For ' + yrs(v.tenure) + '. Total interest over the comparison: ' + S(r.interestAll) + '.' });
      cards.push({ l: 'Home\'s value at the end', v: S(r.homeValue), s: 'Before selling costs and tax. ' + S(last.homeValue / r.infl) + ' in today\'s money.' });
      cards.push({ l: 'Rent paid over the period', v: S(r.rentPaid), s: 'Against ' + S(r.ownCash) + ' of loan instalments, upkeep, repairs and property costs if you own' + (r.benefitAll > 0 ? ' (after ' + S(r.benefitAll) + ' of tax relief)' : '') + '.' });

      var notes = [];
      var landBE = HC.solve(o, 'landG', -10, 40);
      if (landBE && landBE.x != null) notes.push('<b>What land would need to do.</b> With your other numbers, owning only matches renting if the land gains about <b>' + pct(landBE.x) + '</b> a year (you entered ' + pct(v.landG) + ').');
      else if (landBE && landBE.none) notes.push('<b>What land would need to do.</b> ' + (landBE.owningAhead ? 'Owning comes out ahead even if land gains nothing, with your other numbers.' : 'Even with land gaining 40% a year, renting would still come out ahead with your other numbers.'));
      var rentBE = HC.solve(o, 'rent', 0, Math.max(1000000, v.rent * 20));
      if (rentBE && rentBE.x != null) notes.push('<b>What rent would need to be.</b> Renting only matches owning if rent today were about <b>' + I(Math.round(rentBE.x / 100) * 100) + ' a month</b> (you entered ' + I(v.rent) + ').');
      var yieldPct = v.rent * 12 / (isBuild(v) ? (v.price + v.bldg) : v.price) * 100;
      notes.push('<b>Rent against price.</b> Your rent is ' + pct(yieldPct, 1) + ' of the home\'s price a year' + (isBuild(v) ? ' (counting the plot and the building)' : '') + '. Gross rents in Indian cities are often quoted at around 2% to 3% of the price. A low rent makes renting look better.');
      if (isBuild(v)) notes.push('<b>While it is being built.</b> For ' + yrs(r.tc / 12) + ' you pay rent and interest on the loan paid out so far, and the home is not yet yours to live in or rent out. Builders and approvals often run late, which costs more.');
      notes.push('<b>Both sides use the same monthly budget.</b> Whenever one side costs less in a month, the difference is invested. Many people do not invest the difference in practice, and a home works as forced saving. Count that if it is true for you.');
      if (v.loan > 0 && v.tenure > T) notes.push('The loan runs longer than the ' + yrs(T) + ' compared, so ' + S(r.loanLeft) + ' still owed is cleared from the sale in the totals above.');
      notes.push('<b>What this cannot count.</b> Security of tenure, pride, freedom to change the home, no landlord, children\'s school, or the stress of a loan. These are real. The numbers only cover the money.');
      notes.push('Left out: income tax benefits for rent (such as house rent allowance), the benefit of the exemption on selling and buying again, a change in interest rates, and what the home could earn if you let part of it out. A tax professional can look at your case.');

      /* how the answer moves with land growth and the return on investments */
      var lg = [v.landG - 4, v.landG, v.landG + 4], iv = [Math.max(0, v.inv - 2), v.inv, v.inv + 2].filter(function (x, i, a) { return a.indexOf(x) === i; });
      var grid = lg.map(function (g) {
        return [pct(g) + (g === v.landG ? ' (yours)' : '')].concat(iv.map(function (x) { var q = homeOpts(v); q.landG = g; q.inv = x; var rr = HC.run(q); return rr.error ? '' : aheadShort(rr.diff); }));
      });
      var yrsRows = [];
      r.rows.forEach(function (x) { if (x.year === 3 || x.year === 5 || x.year === 7 || x.year === 10 || x.year === 15 || x.year === 20 || x.year === 25 || x.year === 30 || x.year === 40 || x.year === T) { if (!yrsRows.some(function (y) { return y[0] === x.year; })) yrsRows.push([x.year, x.ownNet, x.rentNet, x.diff]); } });
      var sens = [
        { title: 'If land grows more or less, and your investments earn more or less ("Rent +" means renting ends ahead by that much)', head: ['Land rise \\ Return'].concat(iv.map(function (x) { return pct(x) + (x === v.inv ? ' (yours)' : ''); })), rows: grid },
        { title: 'If you sell and move after a shorter time', head: ['After', 'If you own', 'If you rent and invest', 'Result'], rows: yrsRows.map(function (y) { return [yrs(y[0]), S(y[1]), S(y[2]), ahead(y[3])]; }) }
      ];
      return {
        msg: 'The numbers on the left are examples, not forecasts. Change them to match your own, and open the other sections to adjust costs, rent and returns.',
        cards: cards,
        chart: { type: 'lines', x: r.rows.map(function (x) { return x.year; }), series: [
          { name: 'If you own (home sold that year)', c: 'a', vals: r.rows.map(function (x) { return x.ownNet; }) },
          { name: 'If you rent and invest', c: 'b', vals: r.rows.map(function (x) { return x.rentNet; }) },
          { name: 'Value of the home', c: 'w', dash: 1, vals: r.rows.map(function (x) { return x.homeValue; }) }
        ], desc: 'What you would have each year, owning against renting and investing. The dashed line is the home\'s value, before any loan, costs or tax.' },
        table: { head: ['Year', 'Home value', 'Loan left', 'Rent a month', 'If you own', 'If you rent and invest', 'Difference (own minus rent)'],
          rows: r.rows.map(function (x) { return [x.year, x.homeValue, x.loan, x.rent, x.ownNet, x.rentNet, x.diff]; }), money: [1, 2, 3, 4, 5, 6] },
        sens: sens, notes: notes
      };
    }
  };

  /* ================================================================== */
  var root, def, slug, state = {}, els = {}, tipEl;

  function parseNum(t) { var s = String(t).replace(/[\u20B9,\s]/g, '').replace(/%$/, ''); if (s === '' || s === '-' || s === '.') return NaN; return /^-?\d*\.?\d*$/.test(s) ? parseFloat(s) : NaN; }
  function fmtField(inp, x) { return inp.kind === 'money' ? FC.group(x) : String(x); }

  function fieldHtml(inp) {
    var h = '<div class="fcf" data-for="' + inp.id + '">';
    if (inp.kind === 'select') {
      h += '<label for="f-' + inp.id + '" id="l-' + inp.id + '">' + esc(inp.label) + '</label><select id="f-' + inp.id + '">' + inp.options.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('') + '</select>';
    } else {
      h += '<label for="f-' + inp.id + '" id="l-' + inp.id + '">' + esc(inp.label) + '</label><div class="fcin">' + (inp.unit ? '<span class="u">' + inp.unit + '</span>' : '') +
        '<input id="f-' + inp.id + '" type="text" inputmode="decimal" autocomplete="off" aria-describedby="h-' + inp.id + ' e-' + inp.id + '">' + (inp.unit2 ? '<span class="u2">' + esc(inp.unit2) + '</span>' : '') + '</div>';
      if (inp.smax != null) h += '<input class="fcr" id="r-' + inp.id + '" type="range" min="' + inp.smin + '" max="' + inp.smax + '" step="' + inp.sstep + '" aria-label="' + esc(inp.label) + ' slider" tabindex="-1">';
      if (inp.chips) h += '<div class="fcc" role="group" aria-label="Quick picks">' + inp.chips.map(function (c) { return '<button type="button" data-c="' + c + '">' + c + '%</button>'; }).join('') + '</div>';
      h += '<div class="fch" id="h-' + inp.id + '"></div><div class="fce" id="e-' + inp.id + '" role="alert"></div>';
    }
    if (inp.hint) h += '<div class="fch2" id="t-' + inp.id + '">' + esc(inp.hint) + '</div>';
    return h + '</div>';
  }
  function buildForm() {
    var h = '<div class="fc-in"><h2 class="fc-h">Your numbers</h2>';
    if (def.groups) {
      var byId = {}; def.inputs.forEach(function (i) { byId[i.id] = i; });
      def.groups.forEach(function (g) {
        h += '<details class="fc-grp"' + (g.open ? ' open' : '') + '><summary><b>' + esc(g.title) + '</b>' + (g.sub ? '<span>' + esc(g.sub) + '</span>' : '') + '</summary>' + g.ids.map(function (id) { return fieldHtml(byId[id]); }).join('') + '</details>';
      });
    } else def.inputs.forEach(function (inp) { h += fieldHtml(inp); });
    h += '<div class="fc-act"><button type="button" class="btn ghost small" id="fc-reset">Reset to the example</button>' + (def.groups ? ' <a class="btn green small fc-jump" href="#fc-out">See your result</a>' : '') + '</div></div>';
    return h;
  }

  function readAll() {
    var vals = {}, ok = true;
    def.inputs.forEach(function (inp) {
      var fld = root.querySelector('[data-for="' + inp.id + '"]');
      var vis = !inp.show || inp.show(vals_so_far(vals));
      vals[inp.id] = state[inp.id];
      var e = root.querySelector('#e-' + inp.id); if (e) e.textContent = '';
      var node = root.querySelector('#f-' + inp.id); if (node) node.removeAttribute('aria-invalid');
      fld.hidden = !vis;
      if (inp.kind === 'select') { vals[inp.id] = state[inp.id]; return; }
      if (!vis) return;
      var x = state[inp.id];
      if (typeof x !== 'number' || isNaN(x)) { setErr(inp, 'Enter a number.'); ok = false; }
      else if (x < inp.min || x > inp.max) { setErr(inp, 'Enter a value between ' + (inp.kind === 'money' ? FC.group(inp.min) + ' and ' + FC.group(inp.max) : inp.min + ' and ' + inp.max) + '.'); ok = false; }
      else if (inp.kind === 'int' && Math.floor(x) !== x) { setErr(inp, 'Use a whole number.'); ok = false; }
    });
    return ok ? vals : null;
  }
  function vals_so_far(v) { var o = {}; for (var k in state) o[k] = state[k]; return o; }
  function setErr(inp, msg) { var e = root.querySelector('#e-' + inp.id); if (e) e.textContent = msg; var n = root.querySelector('#f-' + inp.id); if (n) { n.setAttribute('aria-invalid', 'true'); var g = n.closest('details.fc-grp'); if (g) g.open = true; } }

  function updateLabelsAndHints() {
    def.inputs.forEach(function (inp) {
      if (inp.labelFn) { var l = root.querySelector('#l-' + inp.id); if (l) l.textContent = inp.labelFn(state); }
      if (inp.hintFn) { var t = root.querySelector('#t-' + inp.id); if (t) t.textContent = inp.hintFn(state); }
      if (inp.id === 'amount' && slug === 'inflation') { var l2 = root.querySelector('#l-amount'); if (l2) l2.textContent = state.mode === 'today' ? 'Amount in the future' : 'Cost today'; }
      if (inp.kind === 'money' && inp.words) { var h = root.querySelector('#h-' + inp.id); var x = state[inp.id]; h.textContent = (typeof x === 'number' && !isNaN(x)) ? FC.words(x) : ''; }
    });
    if (slug === 'inflation') { var y = root.querySelector('[data-for="years"] label'); if (y) y.textContent = state.mode === 'today' ? 'Years from now (when you receive it)' : 'Years from now'; }
    if (slug === 'fdrd') { var yy = root.querySelector('[data-for="years"] label'); if (yy) yy.textContent = state.kind === 'rd' ? 'Deposit for' : 'Keep it for'; }
  }

  function syncSlider(inp) {
    var r = root.querySelector('#r-' + inp.id); if (!r) return;
    var x = state[inp.id]; if (typeof x === 'number' && !isNaN(x)) r.value = Math.max(inp.smin, Math.min(inp.smax, x));
  }

  function setState(id, x) { state[id] = x; }

  function run() {
    updateLabelsAndHints();
    var vals = readAll(), out = els.out;
    updateUrl();
    if (!vals) { out.innerHTML = '<div class="fc-empty" role="status">Fix the box marked in red and your result will appear here.</div>'; return; }
    var res;
    try { res = def.run(vals); }
    catch (e) {
      if (window.console) console.error(e);
      out.innerHTML = '<div class="fc-empty" role="alert">Something in these numbers could not be worked out (' + esc(e && e.message ? e.message : e) + '). Press <b>Reset to the example</b> on the left to start again, or change the last box you edited.</div>';
      return;
    }
    if (res.error) { out.innerHTML = '<div class="fc-empty" role="status">' + esc(res.error) + '</div>'; return; }
    var h = '';
    if (res.msg) h += '<div class="fc-msg">' + res.msg + '</div>';
    h += '<div class="fc-cards">' + res.cards.map(function (c, i) { return '<div class="fc-card' + (c.main ? ' main' : '') + (c.tone === 'warn' ? ' warn' : '') + '"><div class="fc-l">' + esc(c.l) + '</div><div class="fc-v">' + esc(c.v) + '</div>' + (c.s ? '<div class="fc-s">' + esc(c.s) + '</div>' : '') + '</div>'; }).join('') + '</div>';
    var chs = res.charts || (res.chart ? [res.chart] : []);
    chs.forEach(function (ch, ci) { h += '<figure class="fc-fig"' + (ci ? ' style="margin-top:14px"' : '') + '><div class="fc-leg" id="fc-leg' + (ci ? ci + 1 : '') + '"></div><div class="fc-svgw" id="fc-svg' + (ci ? ci + 1 : '') + '"></div><figcaption>' + esc(ch.desc || '') + ' ' + esc(ch.axis || 'Horizontal axis: years from today.') + '</figcaption></figure>'; });
    (res.sens ? (Array.isArray(res.sens) ? res.sens : [res.sens]) : []).forEach(function (sn) { h += '<div class="fc-sens"><h3>' + esc(sn.title) + '</h3><div class="fc-tw"><table><thead><tr>' + sn.head.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>' + sn.rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></div>'; });
    if (res.notes) h += res.notes.map(function (n) { return '<p class="fc-note">' + n + '</p>'; }).join('');
    if (res.extra) h += res.extra;
    if (res.table) {
      var money = res.table.money || [];
      h += '<details class="fc-tab"><summary>Year by year table</summary><div class="fc-tw"><table><thead><tr>' + res.table.head.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        res.table.rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return '<td>' + (money.indexOf(i) > -1 ? I(c) : esc(c)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div><button type="button" class="btn ghost small" id="fc-csv">Download as CSV</button></details>';
    }
    h += '<div class="fc-act2"><button type="button" class="btn ghost small" id="fc-copy">Copy a link to this result</button><span class="fc-mini">The link holds your numbers in its address. Nothing is sent to us.</span></div>';
    out.innerHTML = h;
    els.last = res;
    chs.forEach(function (ch, ci) { FC.drawChart(ch, els.out.querySelector('#fc-svg' + (ci ? ci + 1 : '')), els.out.querySelector('#fc-leg' + (ci ? ci + 1 : ''))); });
    var csv = out.querySelector('#fc-csv'); if (csv) csv.addEventListener('click', function () { downloadCsv(res.table); });
    var cp = out.querySelector('#fc-copy'); if (cp) cp.addEventListener('click', copyLink);
    window.dispatchEvent(new Event('fc-rendered'));
  }

  /* ---------------- link, csv ---------------- */
  function updateUrl() {
    try {
      var q = [];
      def.inputs.forEach(function (inp) { var x = state[inp.id]; if (x === undefined || (typeof x === 'number' && isNaN(x))) return; if (x !== inp.def) q.push(inp.id + '=' + encodeURIComponent(x)); });
      var url = location.pathname + (q.length ? '?' + q.join('&') : '');
      history.replaceState(null, '', url);
    } catch (e) { }
  }
  function readUrl() {
    try {
      var p = new URLSearchParams(location.search);
      def.inputs.forEach(function (inp) {
        if (!p.has(inp.id)) return; var raw = p.get(inp.id);
        if (inp.kind === 'select') { if (inp.options.some(function (o) { return o[0] === raw; })) state[inp.id] = raw; }
        else { var x = parseFloat(raw); if (!isNaN(x)) state[inp.id] = x; }
      });
    } catch (e) { }
  }
  function toast(msg) {
    var t = document.querySelector('.fc-toast'); if (!t) { t = document.createElement('div'); t.className = 'fc-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function copyLink() {
    var url = location.href;
    function fallback() { try { var ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); toast('Link copied'); } catch (e) { window.prompt('Copy this link:', url); } }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { toast('Link copied'); }, fallback); else fallback();
  }
  function downloadCsv(t) {
    var lines = [t.head.map(function (h) { return '"' + h.replace(/"/g, '""') + '"'; }).join(',')];
    t.rows.forEach(function (r) { lines.push(r.map(function (c, i) { return (t.money || []).indexOf(i) > -1 ? Math.round(c) : '"' + String(c).replace(/"/g, '""') + '"'; }).join(',')); });
    var blob = new Blob([lines.join('\r\n')], { type: 'text/csv' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'findia-' + slug + '.csv'; document.body.appendChild(a); a.click(); document.body.removeChild(a); setTimeout(function () { URL.revokeObjectURL(a.href); }, 500);
  }

  /* ---------------- wiring ---------------- */
  function init() {
    root = document.getElementById('fc-app'); if (!root) return;
    slug = root.getAttribute('data-fc'); def = D[slug]; if (!def) return;
    def.inputs.forEach(function (inp) { state[inp.id] = inp.def; });
    readUrl();
    root.innerHTML = '<div class="fc"><div class="fc-left">' + buildForm() + '</div><div class="fc-right" id="fc-out" aria-live="polite"></div></div>';
    els.out = root.querySelector('#fc-out');
    def.inputs.forEach(function (inp) {
      var node = root.querySelector('#f-' + inp.id);
      if (inp.kind === 'select') {
        node.value = state[inp.id];
        node.addEventListener('change', function () { state[inp.id] = node.value; run(); });
        return;
      }
      node.value = (typeof state[inp.id] === 'number' && !isNaN(state[inp.id])) ? fmtField(inp, state[inp.id]) : '';
      syncSlider(inp);
      node.addEventListener('input', function () { var x = parseNum(node.value); state[inp.id] = x; syncSlider(inp); run(); });
      node.addEventListener('blur', function () { var x = state[inp.id]; if (typeof x === 'number' && !isNaN(x)) node.value = fmtField(inp, x); });
      var r = root.querySelector('#r-' + inp.id);
      if (r) r.addEventListener('input', function () { var x = parseFloat(r.value); state[inp.id] = x; node.value = fmtField(inp, x); run(); });
      root.querySelectorAll('[data-for="' + inp.id + '"] .fcc button').forEach(function (b) { b.addEventListener('click', function () { var x = parseFloat(b.getAttribute('data-c')); state[inp.id] = x; node.value = String(x); syncSlider(inp); run(); }); });
    });
    root.querySelector('#fc-reset').addEventListener('click', function () {
      def.inputs.forEach(function (inp) { state[inp.id] = inp.def; var node = root.querySelector('#f-' + inp.id); if (inp.kind === 'select') node.value = inp.def; else { node.value = fmtField(inp, inp.def); syncSlider(inp); } });
      run();
    });
    run();
  }
  window.FCUI = { defs: D };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
