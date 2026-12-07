const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const closes = s => (s < todayStr() ? 'Closed ' : 'Closes ') + parseDate(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const gradeText = g => { const a = [...g].sort((x, y) => x - y); return a.length === 4 ? 'All grades' : (a.length === 1 ? 'Grade ' : 'Grades ') + a.join(', '); };

function note(text) { const n = $('#notice'); n.textContent = text || ''; n.hidden = !text; }

/* ----- survey banner ----- */
function banner(s, actions) {
  const li = el('li');
  li.append(el('h2', '', s.title), el('p', 'by', 'by ' + s.author_name), el('p', 'desc', s.description),
    el('p', 'when', gradeText(s.grades) + '  |  ' + closes(s.close_date)));
  const foot = el('div', 'foot'); foot.append(el('span', 'tag', s.tag), actions); li.append(foot);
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
  const n = (grade ? 1 : 0) + (sort !== 'closing' ? 1 : 0);
  $('#filter-toggle').textContent = 'Search filters' + (n ? ' (' + n + ')' : '');
  // Surveys you have taken live under Surveys Already Done, not here.
  const open = browseItems.filter(s => s.close_date >= todayStr() && !s.taken);
  const items = open.filter(s => !grade || s.grades.includes(+grade));
  const t = s => new Date(s.created_at).getTime();
  const order = { closing: (x, y) => x.close_date.localeCompare(y.close_date), az: (x, y) => x.title.localeCompare(y.title), za: (x, y) => y.title.localeCompare(x.title), newest: (x, y) => t(y) - t(x) };
  items.sort(order[sort]);
  if (!items.length) {
    const tookAll = !open.length && browseItems.some(s => s.taken && s.close_date >= todayStr());
    ul.append(el('li', 'empty', open.length ? 'No surveys match these filters.' : tookAll ? 'You have taken every open survey. New ones show up here when a teacher approves them.' : 'No surveys are open right now.'));
    return;
  }
  for (const s of items) {
    // Clicking the link opens the survey and marks it as taken, which moves it to Surveys Already Done.
    const take = el('a', 'take', 'Take survey');
    take.href = /^https:\/\//.test(s.link) ? s.link : '#'; take.target = '_blank'; take.rel = 'noopener';
    take.addEventListener('click', async e => {
      if (!db.user()) { e.preventDefault(); return; }
      try { await db.take(s.id); s.taken = true; doneItems = null; writeCache(browseItems); note(''); drawBrowse(); } catch (err) { note('The survey opened, but we could not save that you took it.'); }
    });
    const act = el('span', 'btns'); act.append(take);
    ul.append(banner(s, act));
  }
}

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
  const btn = (label, status, s, cls) => { const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', async () => {
    b.disabled = true;
    try { await db.setStatus(s.id, status); note(''); } catch (e) { b.disabled = false; note('That change did not save. Sign in again and try once more.'); scrollTo(0, 0); return; }
    browseItems = null;
    if (status === 'approved') {
      try { const r = await db.notify(s.id); note(r.demo ? 'Approved. Demo mode sends no emails.' : 'Approved. Emailed ' + r.sent + (r.sent === 1 ? ' student.' : ' students.')); }
      catch (e) { note('Approved, but the email reminders did not send. Check the Resend key in Supabase.'); }
      scrollTo(0, 0); setTimeout(() => note(''), 8000);
    }
    renderAdmin();
  }); return b; };
  const pend = items.filter(s => s.status === 'pending'), live = items.filter(s => s.status === 'approved');
  if (!pend.length) p.append(el('li', 'empty', 'Nothing waiting.'));
  for (const s of pend) { const a = el('span', 'btns'); a.append(btn('Approve', 'approved', s), btn('Decline', 'declined', s, 'plain')); p.append(banner(s, a)); }
  if (!live.length) l.append(el('li', 'empty', 'Nothing live.'));
  for (const s of live) { const a = el('span', 'btns'); a.append(btn('Take down', 'declined', s, 'plain')); l.append(banner(s, a)); }
}

/* ----- big sign-in panel (shown instead of everything else until you sign in) ----- */
let signin = { step: 'email', email: '', msg: '' };
function renderSignIn() {
  const box = $('#signin-body'); box.textContent = '';
  const f = el('form', 'bigsignin'); f.autocomplete = 'off';
  const msg = el('p', 'si-msg', signin.msg); msg.setAttribute('role', 'alert');
  const setMsg = t => { signin.msg = t; msg.textContent = t; };

  if (signin.step === 'email') {
    const lab = el('label', '', 'Your Franklin username'); lab.htmlFor = 'si-user';
    const field = el('span', 'emailbox big');
    const i = el('input'); i.id = 'si-user'; i.type = 'text'; i.size = 12; i.required = true; i.placeholder = 'username'; i.autocapitalize = 'off'; i.autocomplete = 'username'; i.spellcheck = false;
    i.addEventListener('input', () => { i.size = Math.min(26, Math.max(12, i.value.length + 1)); });
    field.append(i, el('span', 'suffix', DOMAIN));
    const go = el('button', 'bigbtn', 'Email me a code');
    const full = () => i.value.trim().split('@')[0].toLowerCase() + DOMAIN;
    f.addEventListener('submit', async e => {
      e.preventDefault(); go.disabled = true; go.textContent = 'Sending...';
      try { await db.sendCode(full()); signin = { step: 'code', email: full(), msg: db.demo ? 'Demo mode: the code is 123456.' : '' }; }
      catch (err) { go.disabled = false; go.textContent = 'Email me a code'; setMsg(err.message === 'domain' ? 'Please use your @franklinjc.org username.' : 'Could not send the email. Wait a minute and try again.'); return; }
      renderSignIn(); const c = $('#si-code'); if (c) c.focus();
    });
    f.append(lab, field, go, msg); box.append(f);
    return;
  }

  const sent = el('p', 'si-sent'); sent.append('We sent a code to ', el('b', '', signin.email), '. It can take a minute to arrive. Check your spam folder if you do not see it.');
  const lab = el('label', '', 'Code from the email'); lab.htmlFor = 'si-code';
  const c = el('input', 'codebox'); c.id = 'si-code'; c.type = 'text'; c.inputMode = 'numeric'; c.autocomplete = 'one-time-code'; c.maxLength = 10; c.required = true;
  const go = el('button', 'bigbtn', 'Sign in');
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
  f.append(sent, lab, c, go, msg, links); box.append(f);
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
const PAGES = ['browse', 'done', 'upload', 'admin'];
const currentPage = () => { let p = (location.hash || '#browse').slice(1); if (!PAGES.includes(p)) p = 'browse'; if (p === 'admin' && !db.isAdmin()) p = 'browse'; return p; };

function show() {
  document.body.classList.remove('loading');
  const u = db.user();
  $('#signin-panel').hidden = !!u;
  $('.bar').hidden = !u;
  if (!u) { for (const p of PAGES) $('#' + p).hidden = true; renderSignIn(); return; }
  const page = currentPage();
  for (const p of PAGES) { $('#' + p).hidden = p !== page; $('#tab-' + p).classList.toggle('on', p === page); }
  $('#tab-admin').hidden = !db.isAdmin();
  if (page === 'browse') renderBrowse(true);
  if (page === 'done') renderDone(true);
  if (page === 'admin') renderAdmin();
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
for (const f of ['title', 'name', 'desc', 'tag']) {
  const i = $('#f-' + f), c = $('#c-' + f);
  i.addEventListener('input', () => c.textContent = counter(i));
}
const resetClose = () => { const c = $('#f-close'); c.min = todayStr(); c.max = inDays(180); c.value = inDays(14); };
resetClose();
let msgTimer;
$('#form').addEventListener('submit', async e => {
  e.preventDefault();
  const grades = [...document.querySelectorAll('input[name=grade]:checked')].map(i => +i.value);
  const msg = $('#msg'); clearTimeout(msgTimer);
  if (!grades.length) { msg.textContent = 'Pick at least one grade.'; return; }
  if (!/^https:\/\//.test($('#f-link').value)) { msg.textContent = 'The link must start with https://'; return; }
  try {
    await db.add({ title: $('#f-title').value.trim(), author_name: $('#f-name').value.trim(), description: $('#f-desc').value.trim(), tag: $('#f-tag').value.trim(), close_date: $('#f-close').value, grades, link: $('#f-link').value.trim() });
  } catch (err) { msg.textContent = 'Could not upload. Make sure you are signed in and try again.'; return; }
  e.target.reset(); resetClose();
  for (const f of ['title', 'name', 'desc', 'tag']) $('#c-' + f).textContent = counter($('#f-' + f));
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
