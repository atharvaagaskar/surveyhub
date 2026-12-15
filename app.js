const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const closes = s => (s < todayStr() ? 'Closed ' : 'Closes ') + parseDate(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const gradeText = g => { const a = [...g].sort((x, y) => x - y); return a.length === 4 ? 'All grades' : (a.length === 1 ? 'Grade ' : 'Grades ') + a.join(', '); };

function note(text) { const n = $('#notice'); n.textContent = text || ''; n.hidden = !text; }

/* ----- survey banner ----- */
const fmtTime = t => !t ? '' : /^\d+$/.test(t) ? 'Takes ' + t + (+t === 1 ? ' minute' : ' minutes') : 'Time: ' + t;
const TAGS = ['Advocacy', 'Arts', 'Business', 'Climate', 'Data Science', 'Education', 'Health', 'Policy', 'School Life', 'Science', 'Sports', 'Technology'];
function banner(s, actions, extra) {
  const li = el('li', extra ? 'admin-li' : '');
  const top = el('div', 'top'); top.append(el('span', '', s.class_name || ''), el('span', 'feat', s.featured ? 'Featured' : ''));
  li.append(top, el('h2', '', s.title), el('p', 'by', 'by ' + s.author_name), el('p', 'desc', s.description),
    el('p', 'when', gradeText(s.grades) + '  |  ' + closes(s.close_date)), el('p', 'meta', fmtTime(s.completion_time)));
  const foot = el('div', 'foot'); foot.append(el('span', 'tag', s.tag), actions); li.append(foot);
  if (extra) li.append(...[].concat(extra));
  return li;
}

/* Gray "Taken". Hover strikes it through, click removes it. */
function takenButton(s, onRemoved) {
  const taken = el('button', 'taken', 'Taken'); taken.type = 'button';
  taken.title = 'Click to remove'; taken.setAttribute('aria-label', 'Taken. Click to remove and take it again.');
  taken.addEventListener('click', async () => {
    taken.disabled = true;
    try { await db.untake(s.id); note(''); onRemoved(); } catch (err) { taken.disabled = false; note('Could not remove that. Try again.'); scrollTo(0, 0); }
  });
  return taken;
}

/* ----- speed: show the last list straight away, then refresh it ----- */
const CACHE = 'hub.cache.v2';
const readCache = () => { try { const c = JSON.parse(localStorage.getItem(CACHE)); if (c && db.user() && c.uid === db.user().id) return c.items; } catch (e) {} return null; };
const writeCache = items => { try { if (db.user()) localStorage.setItem(CACHE, JSON.stringify({ uid: db.user().id, items })); } catch (e) {} };
const clearCache = () => { try { localStorage.removeItem(CACHE); } catch (e) {} };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ----- Open Surveys ----- */
let browseItems = null, doneItems = null;
async function renderBrowse(redraw) {
  const ul = $('#list');
  if (browseItems) { if (redraw) drawBrowse(); }
  else {
    const cached = readCache();
    if (cached) { browseItems = cached; drawBrowse(); }
    else { ul.textContent = ''; ul.append(el('li', 'empty', 'Loading surveys...')); }
  }
  try {
    const fresh = await db.list();
    if (!same(fresh, browseItems)) { browseItems = fresh; drawBrowse(); }
    writeCache(fresh);
  } catch (e) {
    if (!browseItems) { ul.textContent = ''; ul.append(el('li', 'empty', 'Could not load surveys. Try again in a moment.')); }
  }
}

function drawBrowse() {
  const ul = $('#list'); ul.textContent = '';
  if (!browseItems) return;
  const grade = $('#flt-grade').value, sort = $('#flt-sort').value;
  const n = (grade ? 1 : 0) + (sort !== 'recommended' ? 1 : 0);
  $('#filter-toggle').textContent = 'Search filters' + (n ? ' (' + n + ')' : '');
  // Surveys you have taken live under Surveys Already Done, not here.
  const open = browseItems.filter(s => s.close_date >= todayStr() && !s.taken);
  const soon = open.filter(s => s.close_date <= inDays(3)).length;
  $('#counts').textContent = open.length + (open.length === 1 ? ' survey open' : ' surveys open') + '  |  ' + soon + ' closing in the next 3 days';
  const items = open.filter(s => !grade || s.grades.includes(+grade));
  const t = s => new Date(s.created_at).getTime();
  const order = { recommended: (x, y) => (+y.featured - +x.featured) || ((x.takes || 0) - (y.takes || 0)) || x.close_date.localeCompare(y.close_date), closing: (x, y) => x.close_date.localeCompare(y.close_date), az: (x, y) => x.title.localeCompare(y.title), za: (x, y) => y.title.localeCompare(x.title), newest: (x, y) => t(y) - t(x) };
  items.sort(order[sort]);
  if (!items.length) {
    const tookAll = !open.length && browseItems.some(s => s.taken && s.close_date >= todayStr());
    ul.append(el('li', 'empty', open.length ? 'No surveys match these filters.' : tookAll ? 'You have taken every open survey. New ones show up here when a teacher approves them.' : 'No surveys are open right now.'));
    return;
  }
  for (const s of items) {
    const take = el('button', 'take', 'Take survey'); take.type = 'button';
    take.addEventListener('click', () => openSurvey(s));
    const act = el('span', 'btns'); act.append(take);
    ul.append(banner(s, act));
  }
}

/* ----- taking a survey inside the hub ----- */
let viewing = null, viewTimer = null;
const safeUrl = u => (/^https:\/\//.test(u) || /^about:blank/.test(u)) ? u : '#';
const embedUrl = u => { try { const x = new URL(u); if (x.hostname === 'docs.google.com' && /viewform/.test(x.pathname)) x.searchParams.set('embedded', 'true'); return x.href; } catch (e) { return u; } };

async function openSurvey(s) {
  if (s.tracked === false) {
    // Older surveys without tracking: open in a new tab and count it right away, like before.
    const w = window.open('about:blank', '_blank'); if (w) w.opener = null;
    try { await db.startTake(s.id); } catch (e) { if (w) w.close(); note('Could not open that survey. Try again.'); scrollTo(0, 0); return; }
    if (w) w.location = safeUrl(s.link); else note('Your browser blocked the new tab. Allow pop-ups for this site.');
    s.taken = true; doneItems = null; writeCache(browseItems); drawBrowse(); return;
  }
  let code;
  try { code = await db.startTake(s.id); } catch (e) { note('Could not open that survey. Try again.'); scrollTo(0, 0); return; }
  viewing = { s, url: safeUrl(String(s.link)) };
  note(''); location.hash = '#take'; if (currentPage() === 'take') show();
}

/* The hub draws the form's questions itself and sends the answers to Google through a Supabase function.
   A take is saved only after Google says the response was recorded. */
let confirming = false;
async function confirmSelf() {
  if (!viewing || confirming) return false;
  confirming = true;
  try { if (!(await db.confirmTake(viewing.s.id, 'self'))) return false; finish(); return true; }
  catch (e) { return false; } finally { confirming = false; }
}
function finish() {
  const v = viewing; v.s.taken = true; doneItems = null; if (browseItems) writeCache(browseItems);
  const f = $('#take-frame'); f.hidden = true; f.src = 'about:blank'; f.dataset.url = '';
  $('#take-form').hidden = true; $('#take-fallback').hidden = true;
  const n = $('#take-note'); n.className = 'intro ok'; n.textContent = 'Your response was submitted. Thank you.';
}
$('#take-self').addEventListener('click', async () => {
  const m = $('#take-selfmsg'); m.textContent = '';
  if (!(await confirmSelf())) m.textContent = 'Give it a minute after opening the form, then press the button again.';
});

async function showTake() {
  const v = viewing; if (!v) return;
  $('#take-title').textContent = v.s.title;
  const n = $('#take-note'); n.className = 'intro';
  if (v.rendered) return;
  $('#take-form').hidden = true; $('#take-frame').hidden = true; $('#take-fallback').hidden = true;
  n.textContent = 'Loading the form...';
  let r; try { r = await db.formLoad(v.s.id); } catch (e) { r = { ok: false, reason: 'error' }; }
  if (viewing !== v) return;
  v.rendered = true;
  if (r && r.ok) { n.textContent = 'Answer the questions and press Submit. It counts once Google confirms your answers were recorded.'; drawForm(v, r.model); }
  else drawFallback(v, r && r.reason);
}

function drawFallback(v, reason) {
  const n = $('#take-note'); n.textContent = 'This form cannot be filled out inside the hub.';
  $('#take-why').firstChild.textContent = reason === 'signin' ? 'This form is limited to Google accounts, so it cannot be shown here. ' : 'This form could not be loaded here. ';
  $('#take-newtab').href = v.url; $('#take-fallback').hidden = false; $('#take-selfmsg').textContent = '';
}

function drawForm(v, m) {
  const form = $('#take-form'); form.textContent = ''; form.hidden = false;
  if (m.description) form.append(el('p', 'qdesc', m.description));
  const secs = m.sections.map(sec => {
    const box = el('div', 'qsec'); box.hidden = true;
    if (sec.title) box.append(el('h3', '', sec.title)); if (sec.description) box.append(el('p', 'qdesc', sec.description));
    const qs = sec.items.map(q => question(q, box)); box.style.display = 'flex'; box.style.flexDirection = 'column'; box.style.gap = '18px';
    form.append(box); return { box, qs };
  });
  const err = el('p', 'qerr'); err.setAttribute('role', 'alert');
  const nav = el('div', 'qnav'), back = el('button', 'plain', 'Back'), next = el('button', '', 'Next');
  back.type = 'button'; next.type = 'submit'; nav.append(back, next); form.append(err, nav);
  let path = [0];
  const cur = () => path[path.length - 1];
  const target = () => { const sec = secs[cur()]; for (const q of sec.qs) { const g = q.goto && q.goto(); if (g != null) return g; } return cur() + 1 < secs.length ? cur() + 1 : 'submit'; };
  const refresh = () => { secs.forEach((x, i) => { x.box.hidden = i !== cur(); }); back.hidden = path.length < 2; next.textContent = target() === 'submit' ? 'Submit' : 'Next'; };
  form.oninput = form.onchange = refresh;
  back.onclick = () => { path.pop(); err.textContent = ''; refresh(); scrollTo(0, 0); };
  form.onsubmit = async e => {
    e.preventDefault(); err.textContent = '';
    const sec = secs[cur()]; let ok = true;
    for (const q of sec.qs) if (!q.check()) ok = false;
    if (!ok) { err.textContent = 'Please answer the questions marked with a red star.'; return; }
    const t = target();
    if (t !== 'submit') { path.push(t); refresh(); scrollTo(0, 0); return; }
    next.disabled = true; next.textContent = 'Sending...';
    const fields = []; for (const i of path) for (const q of secs[i].qs) fields.push(...q.read());
    let r; try { r = await db.formSubmit(v.s.id, fields, path); } catch (e2) { r = { ok: false, detail: { status: 'hub error', msg: String(e2 && e2.message || e2) } }; }
    if (r && r.ok) { finish(); scrollTo(0, 0); return; }
    next.disabled = false; refresh();
    err.textContent = 'Google did not accept those answers. Check that every required question is answered and try again. If it keeps happening, tell the survey owner.' + (r && r.detail ? ' (' + r.detail.status + (r.detail.required ? ', required question missing' : '') + (r.detail.msg ? ': ' + r.detail.msg : '') + (db.isAdmin() && r.detail.sent ? ' | sent: ' + r.detail.sent : '') + ')' : ' (no details)');
  };
  refresh();
}

/* One question. Returns { check(), read(), goto() }. Names are Google's own entry.ID names. */
function question(q, box) {
  const wrap = el('div', 'q'); box.append(wrap);
  const nm = 'entry.' + q.id;
  const title = (t, req) => { const x = el('div', 'qt', t); if (req) x.append(el('i', '', '*')); wrap.append(x); if (q.help) wrap.append(el('p', 'qh', q.help)); };
  const bad = on => wrap.classList.toggle('bad', on);
  const out = { check: () => true, read: () => [], goto: null };
  if (q.kind === 'text-block') { wrap.className = 'q info'; wrap.style.border = '0'; wrap.style.padding = '0'; wrap.append(el('div', 'qt', q.title)); if (q.help) wrap.append(el('p', 'qdesc', q.help)); return out; }
  if (q.kind === 'grid') {
    title(q.title, q.rows.some(r => r.required));
    const tb = el('table', 'qgrid'), hd = el('tr'); hd.append(el('th')); for (const c of q.cols) hd.append(el('th', '', c)); tb.append(hd);
    const inputs = [];
    q.rows.forEach(r => { const tr = el('tr'); tr.append(el('td', '', r.title));
      q.cols.forEach(c => { const td = el('td'), i = el('input'); i.type = q.multi ? 'checkbox' : 'radio'; i.name = 'g' + r.id; i.value = c; i.setAttribute('aria-label', r.title + ' ' + c); td.append(i); tr.append(td); inputs.push([r, i]); });
      tb.append(tr); });
    wrap.append(tb);
    out.check = () => { const miss = q.rows.some(r => r.required && !inputs.some(([rr, i]) => rr === r && i.checked)); bad(miss); return !miss; };
    out.read = () => inputs.filter(([, i]) => i.checked).map(([r, i]) => ['entry.' + r.id, i.value]);
    return out;
  }
  title(q.title, q.required);
  if (q.kind === 'text' || q.kind === 'para') {
    const i = q.kind === 'para' ? el('textarea') : el('input'); if (q.kind === 'para') i.rows = 3; else i.type = 'text'; wrap.append(i);
    out.check = () => { const miss = q.required && !i.value.trim(); bad(miss); return !miss; };
    out.read = () => i.value.trim() ? [[nm, i.value.trim()]] : [];
  } else if (q.kind === 'radio' || q.kind === 'check') {
    const multi = q.kind === 'check', rows = [];
    q.options.forEach(o => {
      const lab = el('label', 'opt'), i = el('input'); i.type = multi ? 'checkbox' : 'radio'; i.name = 'q' + q.id; lab.append(i);
      let other = null;
      if (o.other) { lab.append('Other:'); other = el('input'); other.type = 'text'; other.setAttribute('aria-label', 'Other'); other.addEventListener('input', () => { i.checked = true; }); lab.append(other); }
      else lab.append(o.label);
      wrap.append(lab); rows.push({ o, i, other });
    });
    out.check = () => { const miss = q.required && !rows.some(r => r.i.checked); bad(miss); return !miss; };
    out.read = () => rows.filter(r => r.i.checked).flatMap(r => r.other ? [[nm, '__other_option__'], [nm + '.other_option_response', r.other.value]] : [[nm, r.o.label]]);
    if (!multi) out.goto = () => { const r = rows.find(x => x.i.checked); return r ? r.o.goto : null; };
  } else if (q.kind === 'select') {
    const sel = el('select'); sel.append(el('option', '', 'Choose')); sel.firstChild.value = '';
    q.options.forEach(o => { const op = el('option', '', o.label); op.value = o.label; sel.append(op); }); wrap.append(sel);
    out.check = () => { const miss = q.required && !sel.value; bad(miss); return !miss; };
    out.read = () => sel.value ? [[nm, sel.value]] : [];
    out.goto = () => { const o = q.options.find(x => x.label === sel.value); return o ? o.goto : null; };
  } else if (q.kind === 'scale') {
    const row = el('div', 'scale'); if (q.low) row.append(el('span', 'end', q.low)); const ins = [];
    q.options.forEach(v => { const lab = el('label', 'opt'), i = el('input'); i.type = 'radio'; i.name = 'q' + q.id; i.value = v; lab.append(el('span', '', v), i); row.append(lab); ins.push(i); });
    if (q.high) row.append(el('span', 'end', q.high)); wrap.append(row);
    out.check = () => { const miss = q.required && !ins.some(i => i.checked); bad(miss); return !miss; };
    out.read = () => { const i = ins.find(x => x.checked); return i ? [[nm, i.value]] : []; };
  } else if (q.kind === 'date' || q.kind === 'time') {
    const i = el('input'); i.type = q.kind; i.style.maxWidth = '220px'; wrap.append(i);
    out.check = () => { const miss = q.required && !i.value; bad(miss); return !miss; };
    out.read = () => { if (!i.value) return []; if (q.kind === 'date') { const [y, m, d] = i.value.split('-').map(Number); return [[nm + '_year', String(y)], [nm + '_month', String(m)], [nm + '_day', String(d)]]; } const [h, mi] = i.value.split(':').map(Number); return [[nm + '_hour', String(h)], [nm + '_minute', String(mi)]]; };
  }
  return out;
}

function stopTake() { const f = $('#take-frame'); if (f.dataset.url) { f.dataset.url = ''; f.src = 'about:blank'; } }
$('#take-back').addEventListener('click', () => { viewing = null; $('#take-form').hidden = true; location.hash = '#browse'; });

$('#filter-toggle').addEventListener('click', () => {
  const open = $('#filter-panel').hidden;
  $('#filter-panel').hidden = !open; $('#filter-toggle').setAttribute('aria-expanded', String(open));
});
for (const id of ['flt-grade', 'flt-sort']) $('#' + id).addEventListener('change', drawBrowse);

/* ----- Surveys Already Done ----- */
async function renderDone(redraw) {
  const ul = $('#done-list');
  if (doneItems) { if (redraw) drawDone(); }
  else { ul.textContent = ''; ul.append(el('li', 'empty', 'Loading...')); }
  try {
    const fresh = await db.listDone();
    if (!same(fresh, doneItems)) { doneItems = fresh; drawDone(); }
  } catch (e) {
    if (!doneItems) { ul.textContent = ''; ul.append(el('li', 'empty', 'Could not load your surveys. Try again in a moment.')); }
  }
}
function drawDone() {
  const ul = $('#done-list'); ul.textContent = '';
  if (!doneItems || !doneItems.length) { ul.append(el('li', 'empty', 'You have not taken any surveys yet. When you open one from Open Surveys, it shows up here.')); return; }
  for (const s of doneItems) {
    const act = el('span', 'btns');
    if (s.tracked) { act.append(el('span', 'done-tag', 'Submitted')); ul.append(banner(s, act)); continue; }
    act.append(takenButton(s, () => {
      doneItems = doneItems.filter(x => x.id !== s.id);
      if (browseItems) { const b = browseItems.find(x => x.id === s.id); if (b) { b.taken = false; writeCache(browseItems); } }
      drawDone();
    }));
    ul.append(banner(s, act));
  }
}

/* ----- admin ----- */
async function renderAdmin() {
  const p = $('#pending'), l = $('#live'); p.textContent = ''; l.textContent = '';
  let items; try { items = await db.adminList(); } catch (e) { p.append(el('li', 'empty', 'Could not load surveys.')); return; }
  const fail = m => { note(m); scrollTo(0, 0); };
  const btn = (label, status, s, cls) => { const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', async () => {
    b.disabled = true;
    try { await db.setStatus(s.id, status); note(''); } catch (e) { b.disabled = false; fail('That change did not save. Sign in again and try once more.'); return; }
    browseItems = null;
    if (status === 'approved') {
      try { const r = await db.notify(s.id); note(r.demo ? 'Approved. Demo mode sends no emails.' : 'Approved. Emailed ' + r.sent + (r.sent === 1 ? ' student.' : ' students.')); }
      catch (e) { note('Approved, but the email reminders did not send. Check the Resend key in Supabase.'); }
      scrollTo(0, 0); setTimeout(() => note(''), 8000);
    }
    renderAdmin();
  }); return b; };
  const featBtn = s => { const b = el('button', 'plain', s.featured ? 'Unfeature' : 'Feature'); b.type = 'button'; b.addEventListener('click', async () => {
    b.disabled = true;
    try { await db.update(s.id, { featured: !s.featured }); note(''); browseItems = null; renderAdmin(); }
    catch (e) { b.disabled = false; fail('Only 3 surveys can be featured at once.'); }
  }); return b; };
  const info = s => { const pr = s.private || {}, d = el('div', 'admin-info');
    const line = (k, v) => { const x = el('div'); x.append(el('b', '', k + ': '), v); d.append(x); };
    line('Research question', pr.research_question || 'none');
    if ((pr.exclude_emails || []).length) line('Not sent to', pr.exclude_emails.map(e => e.split('@')[0]).join(', '));
    line('Opened / submitted', s.opened + ' / ' + s.submitted + (s.self ? ' (' + s.self + ' self-reported)' : ''));
    return d; };
  const editBtn = (s, li) => { const b = el('button', 'plain', 'Edit'); b.type = 'button'; b.addEventListener('click', () => {
    const open = li.querySelector('.edit'); if (open) { open.remove(); return; }
    const f = el('form', 'edit');
    const field = (label, node) => { f.append(el('label', '', label), node); return node; };
    const inp = (v, max) => { const i = el('input'); i.value = v || ''; i.maxLength = max; return i; };
    const cls = field('Class', inp(s.class_name, 30));
    const time = field('Minutes', inp(s.completion_time, 3)); time.type = 'number'; time.min = 1; time.max = 180;
    const tag = el('select'); for (const t of [...new Set([...TAGS, s.tag])]) { const o = el('option', '', t); o.value = t; tag.append(o); } tag.value = s.tag; field('Tag', tag);
    const link = field('Link', inp(s.link, 300));
    const row = el('div', 'row'), save = el('button', '', 'Save'), cancel = el('button', 'plain', 'Cancel'); save.type = 'submit'; cancel.type = 'button';
    cancel.addEventListener('click', () => f.remove()); row.append(save, cancel); f.append(row);
    f.addEventListener('submit', async e => {
      e.preventDefault(); save.disabled = true;
      try { await db.update(s.id, { class_name: cls.value.trim(), completion_time: time.value.trim(), tag: tag.value, link: link.value.trim() }); note(''); browseItems = null; renderAdmin(); }
      catch (err) { save.disabled = false; fail('That did not save.'); }
    });
    li.append(f);
  }); return b; };
  const row = (s, buttons) => { const a = el('span', 'btns'); const li = banner(s, a, info(s)); a.append(...buttons(li)); return li; };
  const pend = items.filter(s => s.status === 'pending'), live = items.filter(s => s.status === 'approved');
  if (!pend.length) p.append(el('li', 'empty', 'Nothing waiting.'));
  for (const s of pend) p.append(row(s, li => [btn('Approve', 'approved', s), btn('Decline', 'declined', s, 'plain'), editBtn(s, li)]));
  if (!live.length) l.append(el('li', 'empty', 'Nothing live.'));
  for (const s of live) l.append(row(s, li => [featBtn(s), editBtn(s, li), btn('Take down', 'declined', s, 'plain')]));
}

/* ----- big sign-in panel (shown instead of everything else until you sign in) ----- */
let signin = { step: 'email', email: '', msg: '' };
function renderSignIn() {
  const box = $('#signin-body'); box.textContent = '';
  const f = el('form', 'si-form'); f.autocomplete = 'off';
  const msg = el('p', 'si-msg', signin.msg); msg.setAttribute('role', 'alert');
  const setMsg = t => { signin.msg = t; msg.textContent = t; };

  if (signin.step === 'email') {
    const lab = el('label', '', 'Your Franklin username'); lab.htmlFor = 'si-user';
    const field = el('span', 'emailbox');
    const i = el('input'); i.id = 'si-user'; i.type = 'text'; i.required = true; i.placeholder = 'username'; i.autocapitalize = 'off'; i.autocomplete = 'username'; i.spellcheck = false;
    field.append(i, el('span', 'suffix', DOMAIN));
    const go = el('button', '', 'Email me a code');
    const full = () => i.value.trim().split('@')[0].toLowerCase() + DOMAIN;
    f.addEventListener('submit', async e => {
      e.preventDefault(); go.disabled = true; go.textContent = 'Sending...';
      try { await db.sendCode(full()); signin = { step: 'code', email: full(), msg: db.demo ? 'Demo mode: the code is 123456.' : '' }; }
      catch (err) { go.disabled = false; go.textContent = 'Email me a code'; setMsg(err.message === 'domain' ? 'Please use your @franklinjc.org username.' : 'Could not send the email. Wait a minute and try again.'); return; }
      renderSignIn(); const c = $('#si-code'); if (c) c.focus();
    });
    const foot = el('div', 'si-foot'); foot.append(go);
    f.append(lab, field, msg, foot); box.append(f);
    return;
  }

  const sent = el('p', 'si-sent'); sent.append('We sent a code to ', el('b', '', signin.email), '. It can take a minute. Check your spam folder if you do not see it.');
  const lab = el('label', '', 'Code from the email'); lab.htmlFor = 'si-code';
  const c = el('input', 'codebox'); c.id = 'si-code'; c.type = 'text'; c.inputMode = 'numeric'; c.autocomplete = 'one-time-code'; c.maxLength = 10; c.required = true;
  const go = el('button', '', 'Sign in');
  const links = el('div', 'si-links');
  const again = el('button', 'link', 'Send a new code'); again.type = 'button';
  again.addEventListener('click', async () => {
    again.disabled = true;
    try { await db.sendCode(signin.email); setMsg('A new code is on its way.'); } catch (err) { setMsg('Please wait a minute before asking for another code.'); }
    setTimeout(() => { again.disabled = false; }, 4000);
  });
  const other = el('button', 'link', 'Use a different username'); other.type = 'button';
  other.addEventListener('click', () => { signin = { step: 'email', email: '', msg: '' }; renderSignIn(); const u = $('#si-user'); if (u) u.focus(); });
  links.append(again, other);
  f.addEventListener('submit', async e => {
    e.preventDefault(); go.disabled = true; go.textContent = 'Checking...';
    try { await db.verifyCode(signin.email, c.value); signin = { step: 'email', email: '', msg: '' }; }
    catch (err) { go.disabled = false; go.textContent = 'Sign in'; setMsg('That code did not work. Check it and try again, or ask for a new one.'); }
  });
  const foot = el('div', 'si-foot'); foot.append(links, go);
  f.append(sent, lab, c, msg, foot); box.append(f);
}

/* ----- top right: who is signed in ----- */
function renderAuth() {
  renderOptIn();
  const box = $('#auth'); box.textContent = '';
  const u = db.user();
  if (!u) return;
  box.append(el('span', 'who', u.email));
  const b = el('button', 'link', 'Sign out'); b.type = 'button'; b.addEventListener('click', () => db.signOut()); box.append(b);
}

/* ----- email reminders opt-in ----- */
let optinFor = null;
async function renderOptIn() {
  const u = db.user(), box = $('#optin');
  box.hidden = !u;
  if (!u) { optinFor = null; return; }
  if (optinFor === u.id) return;
  optinFor = u.id;
  const cb = $('#optin-box'); cb.disabled = true; cb.checked = false;
  try { cb.checked = await db.getOptIn(); } catch (e) {}
  cb.disabled = false;
}
let optinTimer;
$('#optin-box').addEventListener('change', async e => {
  const cb = e.target, st = $('#optin-status'); cb.disabled = true; clearTimeout(optinTimer);
  try { await db.setOptIn(cb.checked); st.textContent = cb.checked ? 'You will get an email for each new survey.' : 'Email reminders are off.'; }
  catch (err) { cb.checked = !cb.checked; st.textContent = 'Could not save that. Try again.'; }
  cb.disabled = false; optinTimer = setTimeout(() => { st.textContent = ''; }, 4000);
});

/* ----- pages ----- */
const PAGES = ['browse', 'done', 'upload', 'admin', 'take'];
const currentPage = () => { let p = (location.hash || '#browse').slice(1); if (!PAGES.includes(p)) p = 'browse'; if (p === 'admin' && !db.isAdmin()) p = 'browse'; if (p === 'take' && !viewing) p = 'browse'; return p; };

function show() {
  document.body.classList.remove('loading');
  const u = db.user();
  $('#signin-panel').hidden = !!u;
  $('.bar').hidden = !u;
  if (!u) { stopTake(); viewing = null; for (const p of PAGES) $('#' + p).hidden = true; renderSignIn(); return; }
  const page = currentPage();
  for (const p of PAGES) { $('#' + p).hidden = p !== page; const t = $('#tab-' + p); if (t) t.classList.toggle('on', p === page); }
  if (page !== 'take') stopTake();
  $('#tab-admin').hidden = !db.isAdmin();
  if (page === 'browse') renderBrowse(true);
  if (page === 'done') renderDone(true);
  if (page === 'admin') renderAdmin();
  if (page === 'upload') setupUpload();
  if (page === 'take') showTake();
}
window.addEventListener('hashchange', () => { note(''); show(); });

/* ----- keep the open page fresh: every 60 seconds, and when you come back to the tab ----- */
let lastSync = Date.now();
function refreshNow() {
  lastSync = Date.now();
  if (document.hidden || !db.user()) return;
  const p = currentPage();
  if (p === 'browse') renderBrowse(); else if (p === 'done') renderDone();
}
setInterval(refreshNow, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastSync > 60000) refreshNow(); });

/* ----- upload form ----- */
const counter = i => i.value.length + '/' + i.maxLength + (i.value.length < i.minLength ? ', at least ' + i.minLength : '');
const FIELDS = ['title', 'name', 'desc', 'class', 'rq'];
for (const f of FIELDS) { const i = $('#f-' + f), c = $('#c-' + f); i.addEventListener('input', () => c.textContent = counter(i)); }
for (const t of TAGS) { const o = el('option', '', t); o.value = t; $('#f-tag').append(o); }
const resetClose = () => { const c = $('#f-close'); c.min = todayStr(); c.max = inDays(180); c.value = inDays(14); };
resetClose();

let teacherFor = null, isTeacher = false, directory = null;
const excluded = new Map();   // email -> name
function drawChips() {
  const box = $('#ex-chips'); box.textContent = '';
  for (const [email, name] of excluded) {
    const c = el('span', 'chip', name || email); const x = el('button', '', '\u00d7'); x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + (name || email));
    x.addEventListener('click', () => { excluded.delete(email); drawChips(); }); c.append(x); box.append(c);
  }
}
let sugIdx = -1, sugList = [];
function drawSuggestions() {
  const ul = $('#ex-sug'), q = $('#f-ex').value.trim().toLowerCase(); ul.textContent = ''; sugIdx = -1;
  if (!q || !directory) { ul.hidden = true; $('#f-ex').setAttribute('aria-expanded', 'false'); return; }
  const rank = d => { const u = d.email.split('@')[0], n = d.name.toLowerCase(); return u.startsWith(q) ? 0 : n.startsWith(q) || n.split(' ').some(w => w.startsWith(q)) ? 1 : u.includes(q) || n.includes(q) ? 2 : 9; };
  sugList = directory.filter(d => !excluded.has(d.email)).map(d => [rank(d), d]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].email.localeCompare(b[1].email)).slice(0, 3).map(x => x[1]);
  for (const d of sugList) { const li = el('li', '', d.name); li.append(el('small', '', d.email.split('@')[0])); li.setAttribute('role', 'option');
    li.addEventListener('mousedown', e => { e.preventDefault(); pickStudent(d); }); ul.append(li); }
  ul.hidden = !sugList.length; $('#f-ex').setAttribute('aria-expanded', String(!ul.hidden));
}
function pickStudent(d) { excluded.set(d.email, d.name); $('#f-ex').value = ''; drawChips(); drawSuggestions(); }
$('#f-ex').addEventListener('input', drawSuggestions);
$('#f-ex').addEventListener('blur', () => { $('#ex-sug').hidden = true; });
$('#f-ex').addEventListener('keydown', e => {
  const items = [...$('#ex-sug').children];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!items.length) return; e.preventDefault(); sugIdx = (sugIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach((li, i) => li.classList.toggle('on', i === sugIdx)); }
  else if (e.key === 'Enter') { e.preventDefault(); const d = sugList[sugIdx >= 0 ? sugIdx : 0]; if (d && items.length) pickStudent(d); }
  else if (e.key === 'Backspace' && !e.target.value && excluded.size) { excluded.delete([...excluded.keys()].pop()); drawChips(); }
  else if (e.key === 'Escape') $('#ex-sug').hidden = true;
});
async function setupUpload() {
  const u = db.user(); if (!u) return;
  if (teacherFor !== u.id) { teacherFor = u.id; try { isTeacher = await db.isTeacher(); } catch (e) { isTeacher = false; } }
  $('#rq-wrap').hidden = isTeacher; $('#f-rq').required = !isTeacher;
  $('#ex-wrap').hidden = !isTeacher;
  if (isTeacher && !directory) { try { directory = await db.directory(); } catch (e) { directory = []; } }
}
let msgTimer;
$('#form').addEventListener('submit', async e => {
  e.preventDefault();
  const grades = [...document.querySelectorAll('input[name=grade]:checked')].map(i => +i.value);
  const msg = $('#msg'); clearTimeout(msgTimer);
  const link = $('#f-link').value.trim();
  if (!grades.length) { msg.textContent = 'Pick at least one grade.'; return; }
  if (!/^https:\/\//.test(link)) { msg.textContent = 'The link must start with https://'; return; }
  if (!/^\d{1,3}$/.test($('#f-time').value) || +$('#f-time').value < 1) { msg.textContent = 'Minutes must be a whole number, like 3.'; return; }
  const exclude = isTeacher ? [...excluded.keys()] : [];
  try {
    await db.add({ title: $('#f-title').value.trim(), author_name: $('#f-name').value.trim(), description: $('#f-desc').value.trim(), tag: $('#f-tag').value,
      class_name: $('#f-class').value.trim(), completion_time: $('#f-time').value.trim(), close_date: $('#f-close').value, grades, link,
      research_question: isTeacher ? '' : $('#f-rq').value.trim(), exclude });
  } catch (err) { msg.textContent = 'Could not upload. Make sure you are signed in and try again.'; return; }
  e.target.reset(); excluded.clear(); drawChips(); resetClose();
  for (const f of FIELDS) $('#c-' + f).textContent = counter($('#f-' + f));
  msg.textContent = 'Thanks. A teacher will approve your survey before it shows up.';
  clearTimeout(msgTimer); msgTimer = setTimeout(() => { msg.textContent = ''; }, 5000);
});

/* ----- start ----- */
let lastUser = null;
db.init(reason => {
  if (reason === 'wrongdomain') signin = { step: 'email', email: '', msg: 'Please sign in with your @franklinjc.org email.' };
  const u = db.user(); const id = u ? u.id : null;
  if (id !== lastUser) { lastUser = id; browseItems = null; doneItems = null; if (!id) clearCache(); }
  renderAuth(); show();
}).catch(() => {}).then(() => { const u = db.user(); lastUser = u ? u.id : null; renderAuth(); show(); });
