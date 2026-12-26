/* Find box: type what you want ("loan", "SIP", "retire early") and jump to the right page. Works from any page. */
(function () {
  var INDEX = [["Start here", "Not sure where to begin? Pick what describes you", "start-here.html", "new first time begin guide help lost where", "Start"], ["Retirement plan: Simple", "Seven questions and a first answer on whether your money will last", "calculator-simple.html", "retire retirement corpus enough how much need last fire financial independence early quick easy beginner", "Retirement plan"], ["Retirement plan: Detailed", "Adds EPF, PPF, NPS, spouse, goals, tax and healthcare", "calculator-detailed.html", "epf ppf nps pension spouse wife husband tax goals health insurance retirement", "Retirement plan"], ["Retirement plan: Expert", "Every assumption can be changed, with stress tests", "calculator-expert.html", "monte carlo simulation assumptions returns inflation withdrawal strategy guardrails bucket sequence risk advanced", "Retirement plan"], ["Describe your plan in words", "Type a few sentences and the calculator boxes fill in", "describe-your-plan.html", "ai assistant chat type natural language fill form", "Retirement plan"], ["Financial independence at 45", "A worked case: 10 lakh a year, 45 years, no other income", "case-study.html", "fire early retirement 45 age 87a tax rebate case study paper new strategy", "Retirement plan"], ["Working paper", "The method, results and limits behind the 45 year case", "white-paper.html", "research paper white paper study evidence simulation method ssrn", "Learn and check the work"], ["Family cash-flow planner", "Income, children, loans and a career break, year by year", "family-cash-flow-planner.html", "salary income children kids school career break wife job family budget surplus", "Before you stop earning"], ["Goal planner", "How much to save each month for a goal", "goal-planner.html", "goal education child house car wedding vacation target save sip", "Before you stop earning"], ["SIP calculator", "What a monthly SIP could grow to", "sip-calculator.html", "sip mutual fund monthly invest systematic investment plan returns", "Investing"], ["Step-up SIP calculator", "A SIP that rises every year", "step-up-sip-calculator.html", "sip increase yearly top up step up raise", "Investing"], ["Lumpsum calculator", "The future value of a one-time investment", "lumpsum-calculator.html", "lump sum one time invest bonus inheritance returns", "Investing"], ["CAGR calculator", "Yearly growth rate of an investment", "cagr-calculator.html", "cagr return growth rate xirr annual compound", "Investing"], ["SWP calculator", "How long your money lasts with monthly withdrawals", "swp-calculator.html", "swp withdrawal pension income systematic withdrawal plan corpus last", "Investing"], ["What if you had invested", "Test a past start date against real fund history", "what-if-invested.html", "backtest history past nav mutual fund lookback retire in 2000 what if", "Investing"], ["Import your holdings", "Read a CAS statement and see your mix of equity, debt and gold", "import-holdings.html", "cas statement cams kfintech nsdl cdsl demat mutual fund portfolio holdings upload excel tracker pdf", "Investing"], ["EMI calculator", "Monthly instalment, interest and part payment", "emi-calculator.html", "emi loan home loan car loan personal loan interest prepayment", "Loans and home"], ["Can we afford this loan?", "Your income, costs and EMIs against a new loan", "loan-affordability-calculator.html", "afford loan car emi income expenses debt burden prepay invest", "Loans and home"], ["Buy, build or rent", "Own a home or rent and invest the difference", "buy-build-or-rent-calculator.html", "home house flat land plot buy rent construction maintenance property emi", "Loans and home"], ["FD and RD calculator", "Maturity amount and interest", "fd-rd-calculator.html", "fd rd fixed deposit recurring deposit bank interest maturity", "Savings and goals"], ["Inflation calculator", "What today's money buys in future years", "inflation-calculator.html", "inflation price rise cost of living purchasing power future value", "Savings and goals"], ["My plan", "Save your plan, add check-ins and see if you are on track", "my-plan.html", "save plan track check in progress ahead behind", "Track"], ["Expense builder", "Build your spending year by year, with a cost for each need", "expenses.html", "expenses budget spending categories years inflation one time", "Track"], ["WhatsApp finance manager", "Message \"Groceries 450\" and it lands in your own sheet", "whatsapp.html", "whatsapp bot expense tracker chat sheet", "Track"], ["How it works", "Three stories, one engine", "how-it-works.html", "explain method story ramesh iyer kavita simulation chance success", "Learn and check the work"], ["Myths and evidence", "Common retirement ideas, tested on the numbers", "myths.html", "myths bucket safe withdrawal 4 percent rule equity allocation annuity glide path evidence debunk", "Learn and check the work"], ["Glossary", "Plain English meanings of the terms used here", "glossary.html", "meaning term jargon cagr nps epf sebi definition", "Learn and check the work"], ["Videos", "A new video every week", "videos.html", "youtube watch learn channel", "Learn and check the work"], ["Find an adviser", "SEBI-registered investment advisers on a map", "advisers.html", "sebi ria registered investment adviser advisor financial planner map near me", "Help"], ["Free training", "Free sessions on money basics for your company or team", "training.html", "training workshop corporate company team session book", "Help"], ["About", "Who is behind this site, the WhatsApp channel and fractional roles", "about.html", "about contact whatsapp channel founder consulting fractional", "Help"], ["All calculators", "Every calculator on the site, by what you want to do", "calculators.html", "all list index calculators tools", "Help"]];
  var POP = ["start-here.html", "calculator-simple.html", "describe-your-plan.html", "case-study.html", "family-cash-flow-planner.html", "import-holdings.html"];
  var btn = document.getElementById('navFind'), ov = null, inp = null, list = null, active = -1, shown = [], opener = null;
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function words(s) { return String(s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); }
  function score(p, toks) {
    var tw = words(p[0]), kw = words(p[3]), dw = words(p[1]), total = 0;
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i], s = 0, j;
      for (j = 0; j < tw.length; j++) { if (tw[j] === t) s = Math.max(s, 6); else if (tw[j].indexOf(t) === 0) s = Math.max(s, 5); else if (t.length > 2 && tw[j].indexOf(t) > -1) s = Math.max(s, 3); }
      for (j = 0; j < kw.length; j++) { if (kw[j] === t) s = Math.max(s, 4); else if (kw[j].indexOf(t) === 0) s = Math.max(s, 3); }
      for (j = 0; j < dw.length; j++) { if (dw[j] === t || dw[j].indexOf(t) === 0) s = Math.max(s, 2); }
      if (!s) return 0;
      total += s;
    }
    return total;
  }
  function search(q) {
    var toks = words(q);
    if (!toks.length) return POP.map(function (u) { return INDEX.filter(function (p) { return p[2] === u; })[0]; }).filter(Boolean);
    return INDEX.map(function (p) { return { p: p, s: score(p, toks) }; }).filter(function (x) { return x.s > 0; })
      .sort(function (a, b) { return b.s - a.s; }).slice(0, 8).map(function (x) { return x.p; });
  }
  function paint() {
    var q = inp.value, r = search(q); shown = r; active = r.length ? 0 : -1;
    var h = '';
    if (!q.trim()) h += '<li class="fnd-h" role="presentation">Where most people start</li>';
    if (!r.length) h = '<li class="fnd-none" role="presentation">Nothing matches that. Try a word like retire, loan, SIP, tax or statement, or <a href="start-here.html">open Start here</a>.</li>';
    r.forEach(function (p, i) {
      h += '<li role="option" id="fnd-o' + i + '" aria-selected="' + (i === 0 ? 'true' : 'false') + '" class="fnd-r' + (i === 0 ? ' on' : '') + '" data-u="' + esc(p[2]) + '"><b>' + esc(p[0]) + '</b><span>' + esc(p[1]) + '</span><i>' + esc(p[4]) + '</i></li>';
    });
    list.innerHTML = h;
    inp.setAttribute('aria-activedescendant', r.length ? 'fnd-o0' : '');
    inp.setAttribute('aria-expanded', r.length ? 'true' : 'false');
  }
  function move(d) {
    if (!shown.length) return;
    var rows = list.querySelectorAll('.fnd-r'); if (rows[active]) { rows[active].classList.remove('on'); rows[active].setAttribute('aria-selected', 'false'); }
    active = (active + d + shown.length) % shown.length;
    var el = rows[active]; el.classList.add('on'); el.setAttribute('aria-selected', 'true'); inp.setAttribute('aria-activedescendant', el.id);
    if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }
  function go(u) { if (u) location.href = u; }
  function close() { if (!ov) return; ov.hidden = true; document.body.classList.remove('fnd-lock'); if (opener && opener.focus) opener.focus(); }
  function build() {
    ov = document.createElement('div'); ov.className = 'fnd-ov'; ov.hidden = true;
    ov.innerHTML = '<div class="fnd-box" role="dialog" aria-modal="true" aria-label="Find a tool or page">' +
      '<div class="fnd-top"><input id="fnd-in" type="text" role="combobox" aria-expanded="true" aria-controls="fnd-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="What do you want to do? For example: retire, loan, SIP, statement" aria-label="Search the site">' +
      '<button type="button" class="fnd-x" aria-label="Close">Esc</button></div>' +
      '<ul id="fnd-list" role="listbox" aria-label="Matching pages"></ul>' +
      '<p class="fnd-f">Not sure where to begin? <a href="start-here.html">Start here</a></p></div>';
    document.body.appendChild(ov);
    inp = ov.querySelector('#fnd-in'); list = ov.querySelector('#fnd-list');
    inp.addEventListener('input', paint);
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) go(shown[active][2]); }
    });
    list.addEventListener('click', function (e) { var li = e.target.closest ? e.target.closest('.fnd-r') : null; if (li) go(li.getAttribute('data-u')); });
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
    ov.querySelector('.fnd-x').addEventListener('click', close);
    ov.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key === 'Tab') {                                     // keep the keyboard inside the box
        var f = ov.querySelectorAll('input,button,a'); if (!f.length) return; var a = f[0], z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    });
  }
  function open() {
    opener = document.activeElement; if (!ov) build();
    ov.hidden = false; document.body.classList.add('fnd-lock'); inp.value = ''; paint(); setTimeout(function () { inp.focus(); }, 0);
  }
  if (btn) btn.addEventListener('click', function (e) { e.preventDefault(); open(); });
  document.addEventListener('keydown', function (e) {
    var t = e.target, typing = t && (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable);
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); open(); }
  });
  var big = document.querySelectorAll('[data-find]');
  for (var i = 0; i < big.length; i++) big[i].addEventListener('click', function (e) { e.preventDefault(); open(); });

  /* "Tell us what confused you": opens the visitor's own mail app. Nothing is sent from this page. */
  var fb = document.querySelectorAll('a[data-fb]');
  for (var k = 0; k < fb.length; k++) {
    var who = 'findiafindia' + 'findia', host = 'gm' + 'ail.com';
    fb[k].href = 'mai' + 'lto:' + who + '@' + host + '?subject=' + encodeURIComponent('Findia feedback: ' + document.title) +
      '&body=' + encodeURIComponent('Page: ' + location.href.split('#')[0] + '\n\nWhat I was trying to do:\n\nWhat confused me or did not work:\n\n(Please do not send your statements or account numbers.)');
  }
})();
