const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const closes = s => (s < todayStr() ? 'Closed ' : 'Closes ') + parseDate(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const gradeText = g => { const a = [...g].sort((x, y) => x - y); return a.length === 4 ? 'All grades' : (a.length === 1 ? 'Grade ' : 'Grades ') + a.join(', '); };

function note(text) { const n = $('#notice'); n.textContent = text || ''; n.hidden = !text; }

/* ----- survey banner ----- */
const TAGS = ['Advocacy', 'Arts', 'Business', 'Climate', 'Data Science', 'Education', 'Health', 'Policy', 'School Life', 'Science', 'Sports', 'Technology'];
function banner(s, actions, extra) {
  const li = el('li');
  const top = el('div', 'top'); top.append(el('span', '', s.class_name || ''), el('span', 'feat', s.featured ? 'Featured' : ''));
  li.append(top, el('h2', '', s.title), el('p', 'by', 'by ' + s.author_name), el('p', 'desc', s.description),
    el('p', 'when', gradeText(s.grades) + '  |  ' + closes(s.close_date)), el('p', 'meta', s.completion_time ? 'Time: ' + s.completion_time : ''));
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
  if (!s.tracked) {
    // Older surveys without tracking: open in a new tab and count it right away, like before.
    const w = window.open('about:blank', '_blank'); if (w) w.opener = null;
    try { await db.startTake(s.id); } catch (e) { if (w) w.close(); note('Could not open that survey. Try again.'); scrollTo(0, 0); return; }
    if (w) w.location = safeUrl(s.link); else note('Your browser blocked the new tab. Allow pop-ups for this site.');
    s.taken = true; doneItems = null; writeCache(browseItems); drawBrowse(); return;
  }
  let code;
  try { code = await db.startTake(s.id); } catch (e) { note('Could not open that survey. Try again.'); scrollTo(0, 0); return; }
  viewing = { s, url: safeUrl(String(s.link).replace('HUBCODE', encodeURIComponent(code || ''))) };
  note(''); location.hash = '#take'; if (currentPage() === 'take') show();
}

function showTake() {
  const v = viewing, f = $('#take-frame');
  $('#take-title').textContent = v.s.title;
  const n = $('#take-note'); n.className = 'intro'; n.textContent = 'This counts as taken only after you press Submit on the form. Leave the Hub code answer as it is.';
  f.hidden = false; $('#take-fallback').hidden = false;
  if (f.dataset.url !== v.url) { f.dataset.url = v.url; f.src = embedUrl(v.url); }
  $('#take-newtab').href = v.url;
  clearInterval(viewTimer);
  viewTimer = setInterval(async () => {
    try {
      if (!(await db.takenIds()).includes(v.s.id)) return;
      clearInterval(viewTimer); v.s.taken = true; doneItems = null; if (browseItems) writeCache(browseItems);
      f.hidden = true; f.src = 'about:blank'; f.dataset.url = ''; $('#take-fallback').hidden = true;
      n.className = 'intro ok'; n.textContent = 'Your response was submitted. Thank you.';
    } catch (e) {}
  }, 4000);
}
function stopTake() { clearInterval(viewTimer); const f = $('#take-frame'); if (f.dataset.url) { f.src = 'about:blank'; f.dataset.url = ''; } }
$('#take-back').addEventListener('click', () => { viewing = null; location.hash = '#browse'; });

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

/* ----- the script teachers paste into their Google Form ----- */
const randomHex = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
function trackScript(secret) {
  const c = window.HUB_CONFIG || {};
  return `const HUB_URL = '${c.url || 'https://example.supabase.co'}/rest/v1/rpc/record_submission';
const HUB_KEY = '${c.anonKey || 'demo'}';
const HUB_SECRET = '${secret}';
const CODE_TITLE = 'Hub code (leave as is)';

// Run this once. It adds the Hub code question, turns on tracking, and prints your link.
function setup() {
  const form = FormApp.getActiveForm();
  let item = form.getItems(FormApp.ItemType.TEXT).filter(i => i.getTitle() === CODE_TITLE)[0];
  if (!item) item = form.addTextItem().setTitle(CODE_TITLE).setHelpText('Filled in for you. Please do not change it.');
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('onHubSubmit').forForm(form).onFormSubmit().create();
  const r = form.createResponse().withItemResponse(item.asTextItem().createResponse('HUBCODE'));
  Logger.log('Paste this link into the Survey Hub:\n' + r.toPrefilledUrl());
}

// Runs by itself every time someone presses Submit.
function onHubSubmit(e) {
  let code = '';
  e.response.getItemResponses().forEach(ir => { if (ir.getItem().getTitle() === CODE_TITLE) code = String(ir.getResponse() || ''); });
  UrlFetchApp.fetch(HUB_URL, { method: 'post', contentType: 'application/json', headers: { apikey: HUB_KEY },
    payload: JSON.stringify({ p_secret: HUB_SECRET, p_code: code, p_email: e.response.getRespondentEmail() || '' }), muteHttpExceptions: true });
}
`;
}
async function copyText(t, ta) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { if (ta) { ta.select(); try { return document.execCommand('copy'); } catch (e2) {} } return false; }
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
    d.append(el('div', '', 'Research question: ' + (pr.research_question || 'none')));
    if ((pr.exclude_emails || []).length) d.append(el('div', '', 'Not sent to: ' + pr.exclude_emails.join(', ')));
    d.append(el('div', '', s.tracked ? 'Opened by ' + s.opened + ', submitted by ' + s.submitted : 'Not tracked yet. A click counts as taken. Use Edit to set up tracking.'));
    return d; };
  const editBtn = (s, li) => { const b = el('button', 'plain', 'Edit'); b.type = 'button'; b.addEventListener('click', () => {
    const open = li.querySelector('.edit'); if (open) { open.remove(); return; }
    const pr = s.private || {}, secret = pr.secret || randomHex();
    const f = el('form', 'edit');
    const field = (label, node) => { f.append(el('label', '', label), node); return node; };
    const inp = (v, max) => { const i = el('input'); i.value = v || ''; i.maxLength = max; return i; };
    const cls = field('Class', inp(s.class_name, 30)), time = field('Time', inp(s.completion_time, 20));
    const tag = el('select'); for (const t of [...new Set([...TAGS, s.tag])]) { const o = el('option', '', t); o.value = t; tag.append(o); } tag.value = s.tag; field('Tag', tag);
    const link = field('Link (needs HUBCODE for tracking)', inp(s.link, 300));
    const ta = el('textarea'); ta.readOnly = true; ta.rows = 4; ta.value = trackScript(secret); ta.style.font = '11px monospace';
    const cp = el('button', 'plain', 'Copy tracking script'); cp.type = 'button';
    cp.addEventListener('click', async () => { cp.textContent = (await copyText(ta.value, ta)) ? 'Copied' : 'Select and copy it'; });
    f.append(el('label', '', 'Tracking script for this survey'), ta, cp);
    const row = el('div', 'row'), save = el('button', '', 'Save'), cancel = el('button', 'plain', 'Cancel'); save.type = 'submit'; cancel.type = 'button';
    cancel.addEventListener('click', () => f.remove()); row.append(save, cancel); f.append(row);
    f.addEventListener('submit', async e => {
      e.preventDefault(); save.disabled = true;
      const tracked = /HUBCODE/.test(link.value);
      try { await db.update(s.id, { class_name: cls.value.trim(), completion_time: time.value.trim(), tag: tag.value, link: link.value.trim(), tracked }, tracked || !pr.secret ? { secret } : null); note(''); browseItems = null; renderAdmin(); }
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
const FIELDS = ['title', 'name', 'desc', 'class', 'time', 'rq'];
for (const f of FIELDS) { const i = $('#f-' + f), c = $('#c-' + f); i.addEventListener('input', () => c.textContent = counter(i)); }
for (const t of TAGS) { const o = el('option', '', t); o.value = t; $('#f-tag').append(o); }
const resetClose = () => { const c = $('#f-close'); c.min = todayStr(); c.max = inDays(180); c.value = inDays(14); };
resetClose();

let uploadSecret = randomHex(), teacherFor = null, isTeacher = false, directory = null;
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
  sugList = directory.filter(d => !excluded.has(d.email) && (d.name.toLowerCase().includes(q) || d.email.split('@')[0].includes(q))).slice(0, 8);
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
  $('#script').value = trackScript(uploadSecret);
  const u = db.user(); if (!u) return;
  if (teacherFor !== u.id) { teacherFor = u.id; try { isTeacher = await db.isTeacher(); } catch (e) { isTeacher = false; } }
  $('#rq-wrap').hidden = isTeacher; $('#f-rq').required = !isTeacher;
  $('#ex-wrap').hidden = !isTeacher;
  if (isTeacher && !directory) { try { directory = await db.directory(); } catch (e) { directory = []; } }
}
$('#copy-script').addEventListener('click', async () => {
  const ok = await copyText($('#script').value, $('#script')); $('#copy-msg').textContent = ok ? 'Copied.' : 'Select the text and copy it.';
  setTimeout(() => { $('#copy-msg').textContent = ''; }, 3000);
});

let msgTimer;
$('#form').addEventListener('submit', async e => {
  e.preventDefault();
  const grades = [...document.querySelectorAll('input[name=grade]:checked')].map(i => +i.value);
  const msg = $('#msg'); clearTimeout(msgTimer);
  const link = $('#f-link').value.trim();
  if (!grades.length) { msg.textContent = 'Pick at least one grade.'; return; }
  if (!/^https:\/\//.test(link)) { msg.textContent = 'The link must start with https://'; return; }
  if (!link.includes('HUBCODE')) { msg.textContent = 'Use the link printed by the setup step. It has HUBCODE in it. Without it we cannot count submissions.'; return; }
  const exclude = isTeacher ? [...excluded.keys()] : [];
  try {
    await db.add({ title: $('#f-title').value.trim(), author_name: $('#f-name').value.trim(), description: $('#f-desc').value.trim(), tag: $('#f-tag').value,
      class_name: $('#f-class').value.trim(), completion_time: $('#f-time').value.trim(), close_date: $('#f-close').value, grades, link, tracked: true, secret: uploadSecret,
      research_question: isTeacher ? '' : $('#f-rq').value.trim(), exclude });
  } catch (err) { msg.textContent = 'Could not upload. Make sure you are signed in and try again.'; return; }
  e.target.reset(); excluded.clear(); drawChips(); resetClose(); uploadSecret = randomHex(); $('#script').value = trackScript(uploadSecret);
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
