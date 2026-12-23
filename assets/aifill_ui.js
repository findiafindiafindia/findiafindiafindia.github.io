/* "Describe your plan" page. Text in, a checked list of calculator values out. Never writes HTML from the AI's words. */
(function () {
  var A = window.AIFILL, $ = function (i) { return document.getElementById(i); };
  var card = $('afCard'), url = card.getAttribute('data-url') || '';
  var vals = {}, shown = [], busy = false, ctx = { notes: [], dropped: [], how: null }, lastLevel = 'simple';
  var PAGES = { simple: 'calculator-simple.html', detailed: 'calculator-detailed.html', expert: 'calculator-expert.html' };
  var ESS = ['age', 'retAge', 'monthlyExp', 'savings'];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function say(t, bad) { var s = $('afStatus'); s.textContent = t; s.style.color = bad ? 'var(--bad,#b3261e)' : ''; }
  function cid() { try { var c = localStorage.getItem('findia_cid'); if (!c) { c = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('findia_cid', c); } return c; } catch (e) { return ''; } }

  if (!url) $('afOff').hidden = false;
  $('afText').addEventListener('input', function () { $('afCount').textContent = this.value.length + ' of 700 characters'; });
  Array.prototype.forEach.call(document.querySelectorAll('.afchip'), function (b) {
    b.addEventListener('click', function () { var t = $('afText'); t.value = (window.AIFILL_EXAMPLES || [])[+b.getAttribute('data-ex')] || ''; t.dispatchEvent(new Event('input')); t.focus(); });
  });

  /* ---------- getting values ---------- */
  function showResult(values, notes, dropped, how) {
    vals = values; shown = Object.keys(values); ctx = { notes: notes || [], dropped: dropped || [], how: how };
    ESS.forEach(function (k) { if (shown.indexOf(k) < 0) shown.push(k); });
    $('afReview').hidden = false;
    render();
    $('afReview').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function local(why) {
    var t = $('afText').value; if (t.trim().length < 10) return say('Please write a little more about your plan.', true);
    var r = A.parseLocal(t), n = r.notes.slice();
    if (why) n.unshift(why);
    if (!Object.keys(r.values).length) n.push('I could not find any numbers in that. Please fill the boxes below yourself, or try again with more detail.');
    say(''); showResult(r.values, n, r.dropped, 'simple');
  }
  function ai() {
    var t = $('afText').value.replace(/\s+/g, ' ').trim();
    if (t.length < 10) return say('Please write a little more about your plan.', true);
    if (busy) return;
    if (!url) return local('The AI helper is not switched on yet, so I used simple matching. Please check each line.');
    busy = true; say('Reading your plan…'); $('afAI').disabled = true;
    var ctl = ('AbortController' in window) ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'parse', text: t, cid: cid() }), signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        clearTimeout(to); busy = false; $('afAI').disabled = false;
        if (r && r.ok && r.fields) {
          var c = A.clean(r.fields), n = (r.notes || []).filter(function (x) { return typeof x === 'string'; }).slice(0, 5);
          if (!Object.keys(c.values).length) n.push('I could not find numbers I could use in that. Please fill in the boxes below, or add more detail.');
          say(''); showResult(c.values, n, c.dropped, 'ai');
        } else {
          var why = (r && r.code === 'cap') ? "The AI helper has reached its limit for today, so I used simple matching. Please check each line."
            : (r && r.code === 'rate') ? 'That is a lot of tries in an hour, so I used simple matching. Please check each line.'
            : (r && (r.code === 'short' || r.code === 'long')) ? null
            : 'The AI helper could not answer just now, so I used simple matching. Please check each line.';
          if (why === null) return say(r.msg, true);
          local(why);
        }
      })
      .catch(function () { clearTimeout(to); busy = false; $('afAI').disabled = false; local('I could not reach the AI helper, so I used simple matching. Please check each line.'); });
  }
  $('afAI').addEventListener('click', ai);
  $('afLocal').addEventListener('click', function () { local(''); });

  /* ---------- the review card ---------- */
  function fmt(d, v) {
    if (v == null || v === '') return '';
    if (d.kind === 'text' || d.kind === 'bool') return '';
    if (d.unit.indexOf('₹') === 0) { var w = A.words(v); return A.money(v) + (w ? ' (' + w + ')' : '') + d.unit.slice(1).replace(/^\s*/, ' '); }
    return '';
  }
  function render() {
    var notes = ctx.notes, dropped = ctx.dropped, how = ctx.how;
    var rows = $('afRows'); rows.textContent = '';
    var level = chosenLevel(); lastLevel = minLevel();
    shown.forEach(function (id) {
      var d = A.BY[id]; if (!d) return;
      var row = el('div', 'afrow2'), ess = ESS.indexOf(id) >= 0, v = vals[id];
      var lab = el('label', 'aflab', d.label + (d.unit ? ' (' + d.unit + ')' : '')); lab.setAttribute('for', 'af_' + id); row.appendChild(lab);
      var inp;
      if (d.kind === 'bool') { inp = el('input'); inp.type = 'checkbox'; inp.checked = !!v; }
      else if (d.kind === 'select') { inp = el('select'); var o0 = el('option', '', 'Not set'); o0.value = ''; inp.appendChild(o0); d.options.forEach(function (x) { var o = el('option', '', x + '%'); o.value = x; inp.appendChild(o); }); inp.value = v == null ? '' : String(v); }
      else { inp = el('input'); inp.type = 'text'; inp.inputMode = d.kind === 'text' ? 'text' : 'decimal'; inp.value = v == null ? '' : (d.unit.indexOf('₹') === 0 ? A.groupIN(v) : String(v)); if (d.kind === 'text') inp.maxLength = 40; }
      inp.id = 'af_' + id; row.appendChild(inp);
      var hint = el('span', 'afhint', fmt(d, v)); hint.id = 'afh_' + id; row.appendChild(hint);
      if (!A.fits(id, level)) { row.appendChild(el('span', 'afwarn', 'Not used in the ' + level + ' calculator')); }
      if (!ess) { var x = el('button', 'afx', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + d.label); x.addEventListener('click', function () { delete vals[id]; shown = shown.filter(function (k) { return k !== id; }); render(); }); row.appendChild(x); }
      else if (v == null) { row.classList.add('afmissing'); row.appendChild(el('span', 'afwarn', 'Needed')); }
      inp.addEventListener('change', function () { edit(id, inp, d); });
      rows.appendChild(row);
    });
    // notes and warnings, always as plain text
    var w = $('afWarn'); w.textContent = '';
    var ul = el('ul', 'afnotes');
    (how === 'ai' ? ['These were read by an AI helper. It can misread units, so please check each line.'] : how === 'simple' ? ['These were found by simple matching. It can miss things, so please check each line and add what is missing.'] : []).forEach(function (t) { ul.appendChild(el('li', '', t)); });
    notes.forEach(function (t) { ul.appendChild(el('li', '', t)); });
    A.check(vals).forEach(function (t) { var li = el('li', 'afbad', t); ul.appendChild(li); });
    if (ul.children.length) w.appendChild(ul);
    var dr = $('afDropped'); dr.textContent = dropped && dropped.length ? 'Not used: ' + dropped.map(function (d) { return (A.BY[d.id] ? A.BY[d.id].label : 'something') + ' (' + d.why + ')'; }).join('; ') + '.' : '';
    // the "add another" list
    var sel = $('afAdd'); sel.textContent = '';
    var o = el('option', '', 'Choose a box to add…'); o.value = ''; sel.appendChild(o);
    A.SCHEMA.forEach(function (d) { if (shown.indexOf(d.id) < 0) { var op = el('option', '', d.label + (d.level === 'detail' ? ' (Detailed calculator)' : '')); op.value = d.id; sel.appendChild(op); } });
    levels(); need();
  }
  function edit(id, inp, d) {
    var v = null, raw = d.kind === 'bool' ? inp.checked : inp.value.trim();
    if (raw === '' || raw === undefined) { delete vals[id]; }
    else {
      var n = d.kind === 'bool' ? raw : d.kind === 'text' ? raw : (d.unit.indexOf('₹') === 0 ? A.parseMoney(raw) : A.toNum(raw));
      var tmp = {}; tmp[id] = n;
      var c = A.clean(tmp);
      if (c.values[id] === undefined || n === null) { delete vals[id]; var h = $('afh_' + id); if (h) { h.textContent = d.kind === 'text' ? 'Please check this' : 'Not a usable number for this box'; h.style.color = 'var(--bad,#b3261e)'; } need(); return; }
      v = c.values[id]; vals[id] = v;
      if (d.kind === 'num' || d.kind === 'int') { if (d.unit.indexOf('₹') === 0) inp.value = A.groupIN(v); }
    }
    var h2 = $('afh_' + id); if (h2) { h2.style.color = ''; h2.textContent = fmt(d, vals[id]); }
    var row = inp.closest('.afrow2'); if (row) row.classList.toggle('afmissing', ESS.indexOf(id) >= 0 && vals[id] == null);
    var ul = $('afWarn'); ul.textContent = ''; var l = el('ul', 'afnotes'); A.check(vals).forEach(function (t) { l.appendChild(el('li', 'afbad', t)); }); if (l.children.length) ul.appendChild(l);
    if (minLevel() !== lastLevel) { render(); return; }      // an added detail box changes which calculator fits
    levels(); need();
  }
  $('afAdd').addEventListener('change', function () { var id = this.value; if (!id) return; if (shown.indexOf(id) < 0) shown.push(id); render(); var i = $('af_' + id); if (i) i.focus(); });

  function minLevel() { return A.level(vals); }
  function chosenLevel() { var r = document.querySelector('input[name="aflevel"]:checked'); var v = r ? r.value : 'auto'; return v === 'auto' ? minLevel() : v; }
  function levels() {
    var box = $('afLevel'), cur = (document.querySelector('input[name="aflevel"]:checked') || {}).value || 'auto'; box.textContent = '';
    [['auto', 'Automatic (' + minLevel() + ')'], ['simple', 'Simple'], ['detailed', 'Detailed'], ['expert', 'Expert']].forEach(function (p) {
      var l = el('label'), i = el('input'); i.type = 'radio'; i.name = 'aflevel'; i.value = p[0]; i.checked = p[0] === cur;
      i.addEventListener('change', function () { render(); });
      l.appendChild(i); l.appendChild(document.createTextNode(' ' + p[1])); box.appendChild(l);
    });
  }
  function missing() { return ESS.filter(function (k) { return vals[k] == null; }); }
  function need() {
    var m = missing(), lv = chosenLevel();
    var ignored = Object.keys(vals).filter(function (k) { return !A.fits(k, lv); });
    var msg = m.length ? 'Still needed: ' + m.map(function (k) { return A.BY[k].label.toLowerCase(); }).join(', ') + '.' : '';
    if (!m.length && ignored.length) msg = 'In the ' + lv + ' calculator these will be ignored: ' + ignored.map(function (k) { return A.BY[k].label.toLowerCase(); }).join(', ') + '. Choose Detailed or Expert to keep them.';
    $('afNeed').textContent = msg;
    ['afOpen', 'afRun', 'afCopy'].forEach(function (b) { $(b).disabled = m.length > 0; });
  }
  function target(run) {
    var lv = chosenLevel(), out = {};
    Object.keys(vals).forEach(function (k) { if (A.fits(k, lv)) out[k] = vals[k]; });
    var c = A.clean(out);                                            // one more check right before it leaves this page
    return { page: PAGES[lv], hash: A.toHash(c.values), run: run };
  }
  function href(t) { return t.page + (t.run ? '?run=1' : '') + '#' + t.hash; }
  $('afOpen').addEventListener('click', function () { if (!missing().length) location.href = href(target(false)); });
  $('afRun').addEventListener('click', function () { if (!missing().length) location.href = href(target(true)); });
  $('afCopy').addEventListener('click', function () {
    if (missing().length) return; var t = target(false), full = new URL(href(t), location.href).href, b = $('afCopy');
    var done = function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy a link to this plan'; }, 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(full).then(done, function () { window.prompt('Copy this link:', full); });
    else window.prompt('Copy this link:', full);
  });
})();
