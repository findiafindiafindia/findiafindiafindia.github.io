/* Findia: the family cash-flow planner run through the retirement engine.
   The planner's saving for each year (in today's money) becomes the contribution in each year of the same market simulation
   that the retirement calculators use, and the run carries straight on into retirement. Needs engine.js loaded first. */
(function () {
  'use strict';
  var MIXES = { low: [40, 35, 30], mid: [60, 50, 40], high: [70, 60, 50] };
  function n(v, k, d) { var x = v[k]; return (x == null || isNaN(x)) ? d : +x; }

  /* the engine's settings for this plan; everything not listed is the calculators' own default */
  function params(v, s, sims, seed, E) {
    var mix = MIXES[v.mix] || MIXES.high, rows = s.rows;
    var life = Math.round(n(v, 'lifeAge', 90)), age = Math.round(n(v, 'age', 30)), ret = Math.round(n(v, 'retAge', 55));
    var base = {
      age: age, retAge: ret, lifeAge: life, monthlyExp: n(v, 'postMonthly', 50000), savings: n(v, 'invNow', 0), sip: 0, sipStep: 0,
      eqGainPct: 30, epfBal: 0, epfMonthly: 0, epfRate: 8.25, ppfBal: 0, ppfYearly: 0, ppfRate: 7.1, npsBal: 0, npsMonthly: 0, npsEq: 50, npsLump: 80, annRate: 6.5,
      couple: n(v, 'pAge', 0) > 0, spAge: n(v, 'pAge', 0) || 37, spLife: n(v, 'pAge', 0) > 0 ? Math.round(n(v, 'pAge', 0)) + (life - age) : 88, survPct: 70, taxSplit: true, legacy: 0,
      health: n(v, 'postHealth', 0), premium: n(v, 'postPremium', 0), premJump: 15, healthInfl: 9,
      lateAge: 75, latePct: 0, goals: [], recur: [], incomes: [], scss: 0, scssRate: 8.2,
      medEvents: true, ev60: 3, ev70: 6, ev80: 10, evCost: 300000, ltcOn: true, ltcAge: 80, ltcProb: 8, ltcCost: 360000,
      eqPre: mix[0], eqRet: mix[1], eqEnd: mix[2], intlShare: 0, goldPct: 0, band: 5, strategy: 'static', buffer: 7, gUp: 20, gLow: 20, gAdj: 10, gFloor: 75,
      model: 'mc', inflMean: n(v, 'infl', 6), inflSD: 2, eqMean: 12, eqSD: 18, intlMean: 11, intlSD: 17, goldMean: 9, goldSD: 15, debtMean: 7, debtSD: 2,
      taxMode: 'india', indexTax: true, ltcgHike: false, flatEq: 12.5, flatDebt: 15, sims: sims, seed: seed, target: 90, outlook: 'avg', stressOn: false, assets: [],
      slabLim: null, slabRt: null, premBandsArr: null, startMix: null, modalAge: null,
      savePath: rows.map(function (r) { return r.realSurplus; }), saveInc: rows.map(function (r) { return r.realYou; }),
      jobProb: v.jobOn === 'yes' ? n(v, 'jobProb', 4) : 0, jobMonths: n(v, 'jobMonths', 6)
    };
    return base;
  }

  function pctOf(sorted, q) { if (!sorted.length) return NaN; var i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); }

  function runPlan(v, s, sims, seed, E) {
    if (!E) E = (typeof genPaths === 'function') ? { genPaths: genPaths, runAll: runAll, horizon: horizon } : require('./engine.js');
    var p = params(v, s, sims || 2000, seed || 20261, E), P = E.genPaths(p), Y = P.Y, N = P.n;
    var r = E.runAll(p, P, null, true), retIdx = Math.max(0, p.retAge - p.age), i, j;
    var pre = 0, atRet = [], left = [];
    for (j = 0; j < N; j++) {
      if (r.depl[j] >= 0 && r.depl[j] < retIdx) pre++;
      atRet.push(r.corpusAtRet[j]); left.push(r.realAtPlan[j]);
    }
    atRet.sort(function (a, b) { return a - b; }); left.sort(function (a, b) { return a - b; });
    var H = E.horizon(p), planIdx = H.planIdx, ages = [], lo = [], mid = [], hi = [], col = new Float64Array(N);
    for (i = 0; i <= Math.min(planIdx, Y - 1); i++) {
      for (j = 0; j < N; j++) col[j] = r.out.wealth[j * Y + i];
      var srt = Array.prototype.slice.call(col).sort(function (a, b) { return a - b; });
      ages.push(p.age + i); lo.push(pctOf(srt, 0.1)); mid.push(pctOf(srt, 0.5)); hi.push(pctOf(srt, 0.9));
    }
    return { success: r.success, preShort: pre / N, n: N, retIdx: retIdx, atRet: { p10: pctOf(atRet, 0.1), p50: pctOf(atRet, 0.5), p90: pctOf(atRet, 0.9) },
      left: { p10: pctOf(left, 0.1), p50: pctOf(left, 0.5), p90: pctOf(left, 0.9) }, fan: { ages: ages, lo: lo, mid: mid, hi: hi }, lifeAge: p.lifeAge, retAge: p.retAge, jobOn: p.jobProb > 0 };
  }


  /* ---------------- the panel on the planner page ---------------- */
  function esc(x) { return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function pc(x) { return (x * 100 >= 99.5 && x < 1) ? '99%+' : (x > 0 && x * 100 < 0.5) ? 'under 1%' : Math.round(x * 100) + '%'; }
  function render(host, r, last) {
    var S = window.FC.short, steady = last.s.endReal;
    var tone = r.success >= 0.9 ? '' : r.success >= 0.75 ? '' : ' warn';
    var h = '<div class="fc-msg">In <b>' + pc(r.success) + '</b> of the ' + r.n.toLocaleString('en-IN') + ' simulated futures the money lasts from today to the end of the plan (your age ' + r.lifeAge + (last.v.pAge > 0 ? ', and your partner\'s to the same year' : '') + '). ' +
      (r.preShort > 0 ? 'In <b>' + pc(r.preShort) + '</b> it runs out before you stop earning. ' : 'It does not run out before you stop earning in any of them. ') +
      'This uses the same market model as the retirement calculators, so a bad run just before you stop earning carries into your retirement years.</div>' +
      '<div class="fc-cards">' +
      '<div class="fc-card main' + tone + '"><div class="fc-l">Plan lasts to age ' + r.lifeAge + '</div><div class="fc-v">' + pc(r.success) + '</div><div class="fc-s">of simulated futures</div></div>' +
      '<div class="fc-card"><div class="fc-l">Money at age ' + r.retAge + ': a poor run</div><div class="fc-v">' + S(r.atRet.p10) + '</div><div class="fc-s">1 in 10 futures end below this, in today\'s money</div></div>' +
      '<div class="fc-card"><div class="fc-l">Money at age ' + r.retAge + ': the middle</div><div class="fc-v">' + S(r.atRet.p50) + '</div><div class="fc-s">half the futures end above, in today\'s money</div></div>' +
      '<div class="fc-card"><div class="fc-l">Money at age ' + r.retAge + ': a good run</div><div class="fc-v">' + S(r.atRet.p90) + '</div><div class="fc-s">1 in 10 futures end above this</div></div>' +
      '</div>' +
      '<figure class="fc-fig"><div class="fc-leg" id="cf-leg"></div><div class="fc-svgw" id="cf-svg"></div><figcaption>Your money by age in today\'s money: the middle line is the median future, and the outer lines are a poor run and a good run (10th and 90th percentile). The poor line reaching zero means the money ran out in that future. Horizontal axis: your age.</figcaption></figure>' +
      '<p class="fc-note">The steady-return table above gives about <b>' + S(steady) + '</b> at age ' + r.retAge + ' in today\'s money, and the middle of this test is <b>' + S(r.atRet.p50) + '</b>. They differ because this test uses a blend of equity and debt with market ups and downs, taxes on selling, and a falling share of equity as you age, while the table uses one steady return. At the end of the plan, the middle future has ' + S(r.left.p50) + ' left, and 1 in 10 futures ends with ' + (r.left.p10 > 0 ? 'less than ' + S(r.left.p10) : 'no money left') + ', in today\'s money.' + (r.jobOn ? ' Job losses are switched on: each year, there is a chance of losing some months of your pay.' : ' Job losses are switched off, so this tests market risk only. Many plans are tested more by a spell without pay than by the markets.') + ' This is a model, not a forecast or advice.</p>';
    host.innerHTML = h;
    var fan = r.fan;
    window.FC.drawChart({ type: 'line', x: fan.ages, series: [{ name: 'Good run (90th percentile)', c: 'a', vals: fan.hi, dash: true }, { name: 'Middle future', c: 'b', vals: fan.mid }, { name: 'Poor run (10th percentile)', c: 'w', vals: fan.lo, dash: true }], desc: 'Money in today\'s money by age.', tipPrefix: 'Age ' }, host.querySelector('#cf-svg'), host.querySelector('#cf-leg'));
  }
  if (typeof document !== 'undefined') document.addEventListener('click', function (ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest('#cf-mc-run') : null; if (!b) return;
    var last = window.CASHFLOW_LAST, host = document.getElementById('cf-mc-out'); if (!last || !host) return;
    if (!(Math.round(last.v.lifeAge) > Math.round(last.v.retAge))) { host.innerHTML = '<p class="fc-note" role="alert">Set the age to plan the money to (group 8) later than the age you stop earning, then run the test again.</p>'; return; }
    b.disabled = true; b.textContent = 'Running 2,000 futures...'; host.innerHTML = '';
    setTimeout(function () {
      try { render(host, runPlan(last.v, last.s, 2000, 20261), last); }
      catch (e) { host.innerHTML = '<p class="fc-note">The market test could not run here (' + esc(e && e.message || e) + '). The table above still works.</p>'; }
      b.disabled = false; b.textContent = 'Run it again';
    }, 30);
  });

  var API = { params: params, runPlan: runPlan, MIXES: MIXES };
  if (typeof window !== 'undefined') window.CASHMC = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
