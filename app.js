const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const closes = s => 'Closes ' + parseDate(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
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

let browseItems = null;
async function renderBrowse() {
  const ul = $('#list');
  try { browseItems = await db.list(); } catch (e) { ul.textContent = ''; ul.append(el('li', 'empty', 'Could not load surveys. Try again in a moment.')); return; }
  drawBrowse();
}

function drawBrowse() {
  const ul = $('#list'); ul.textContent = '';
  if (!browseItems) return;
  const grade = $('#flt-grade').value, sort = $('#flt-sort').value, hide = $('#flt-hide').checked;
  const n = (grade ? 1 : 0) + (sort !== 'closing' ? 1 : 0) + (hide ? 1 : 0);
  $('#filter-toggle').textContent = 'Search filters' + (n ? ' (' + n + ')' : '');
  let items = browseItems.filter(s => (!grade || s.grades.includes(+grade)) && !(hide && s.taken));
  const t = s => new Date(s.created_at).getTime();
  const order = { closing: (x, y) => x.close_date.localeCompare(y.close_date), az: (x, y) => x.title.localeCompare(y.title), za: (x, y) => y.title.localeCompare(x.title), newest: (x, y) => t(y) - t(x) };
  items.sort(order[sort]);
  if (!items.length) { ul.append(el('li', 'empty', browseItems.length ? 'No surveys match these filters.' : 'No surveys are open right now.')); return; }
  for (const s of items) {
    const act = el('span', 'btns');
    if (s.taken) {
      // Gray "Taken". Hover strikes it through, click removes it and brings Take survey back.
      const taken = el('button', 'taken', 'Taken'); taken.type = 'button';
      taken.title = 'Click to remove'; taken.setAttribute('aria-label', 'Taken. Click to remove and take it again.');
      taken.addEventListener('click', async () => {
        taken.disabled = true;
        try { await db.untake(s.id); s.taken = false; note(''); drawBrowse(); } catch (err) { taken.disabled = false; note('Could not remove that. Try again.'); scrollTo(0, 0); }
      });
      act.append(taken);
    } else {
      // Clicking the link opens the survey and marks it as taken.
      const take = el('a', 'take', 'Take survey');
      take.href = /^https:\/\//.test(s.link) ? s.link : '#'; take.target = '_blank'; take.rel = 'noopener';
      take.addEventListener('click', async e => {
        if (!db.user()) { e.preventDefault(); note('Sign in with your Franklin account to take a survey.'); scrollTo(0, 0); return; }
        try { await db.take(s.id); s.taken = true; note(''); drawBrowse(); } catch (err) { note('The survey opened, but we could not save that you took it.'); }
      });
      act.append(take);
    }
    ul.append(banner(s, act));
  }
}

$('#filter-toggle').addEventListener('click', () => {
  const open = $('#filter-panel').hidden;
  $('#filter-panel').hidden = !open; $('#filter-toggle').setAttribute('aria-expanded', String(open));
});
for (const id of ['flt-grade', 'flt-sort', 'flt-hide']) $('#' + id).addEventListener('change', drawBrowse);

/* ----- admin ----- */
async function renderAdmin() {
  const p = $('#pending'), l = $('#live'); p.textContent = ''; l.textContent = '';
  let items; try { items = await db.adminList(); } catch (e) { p.append(el('li', 'empty', 'Could not load surveys.')); return; }
  const btn = (label, status, s, cls) => { const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', async () => {
    b.disabled = true;
    try { await db.setStatus(s.id, status); note(''); } catch (e) { b.disabled = false; note('That change did not save. Sign in again and try once more.'); scrollTo(0, 0); return; }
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

/* ----- sign in / out ----- */
let signin = { step: 'closed', email: '' };
function renderAuth() {
  renderOptIn();
  const box = $('#auth'); box.textContent = '';
  const u = db.user();
  box.classList.toggle('open', !u && signin.step !== 'closed');
  if (u) {
    box.append(el('span', 'who', u.email));
    const b = el('button', 'link', 'Sign out'); b.type = 'button'; b.addEventListener('click', () => db.signOut()); box.append(b);
    return;
  }
  if (signin.step === 'closed') {
    const b = el('button', 'link', 'Sign in'); b.type = 'button';
    b.addEventListener('click', () => { signin.step = 'email'; renderAuth(); const i = $('#auth input'); if (i) i.focus(); });
    box.append(b); return;
  }
  const f = el('form', 'signin'); const i = el('input'); i.required = true; const go = el('button', 'link'); const back = el('button', 'link', 'Cancel'); back.type = 'button';
  back.addEventListener('click', () => { signin = { step: 'closed', email: '' }; note(''); renderAuth(); });
  if (signin.step === 'email') {
    i.type = 'text'; i.placeholder = 'username'; i.autocapitalize = 'off'; i.autocomplete = 'username'; i.spellcheck = false; i.setAttribute('aria-label', 'Franklin username'); go.textContent = 'Email me a code';
    i.size = 9; i.addEventListener('input', () => { i.size = Math.min(24, Math.max(9, i.value.length + 1)); });
    const full = () => i.value.trim().split('@')[0].toLowerCase() + DOMAIN;
    f.addEventListener('submit', async e => {
      e.preventDefault(); go.disabled = true;
      try { await db.sendCode(full()); signin = { step: 'code', email: full() }; note('We sent a code to ' + signin.email + '. Type it in to finish signing in.' + (db.demo ? ' (Demo: the code is 123456.)' : '')); }
      catch (err) { note(err.message === 'domain' ? 'Please use your @franklinjc.org email.' : 'Could not send the email. Wait a minute and try again.'); }
      renderAuth(); const n = $('#auth input'); if (n) n.focus();
    });
  } else {
    i.type = 'text'; i.inputMode = 'numeric'; i.autocomplete = 'one-time-code'; i.maxLength = 10; i.placeholder = 'Code from email'; i.setAttribute('aria-label', 'Code from email'); go.textContent = 'Sign in';
    f.addEventListener('submit', async e => {
      e.preventDefault(); go.disabled = true;
      try { await db.verifyCode(signin.email, i.value); signin = { step: 'closed', email: '' }; note(''); }
      catch (err) { go.disabled = false; note('That code did not work. Check it and try again, or cancel and request a new one.'); }
    });
  }
  const field = el('span', 'emailbox'); field.append(i); if (signin.step === 'email') field.append(el('span', 'suffix', DOMAIN));
  f.append(field, go, back); box.append(f);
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
function show() {
  let page = (location.hash || '#browse').slice(1);
  if (!['browse', 'upload', 'admin'].includes(page)) page = 'browse';
  if (page === 'admin' && !db.isAdmin()) page = 'browse';
  for (const p of ['browse', 'upload', 'admin']) { $('#' + p).hidden = p !== page; $('#tab-' + p).classList.toggle('on', p === page); }
  $('#tab-admin').hidden = !db.isAdmin();
  const signedIn = !!db.user();
  $('#form').hidden = !signedIn; $('#upload-signin').hidden = signedIn;
  if (page === 'browse') renderBrowse();
  if (page === 'admin') renderAdmin();
}
window.addEventListener('hashchange', () => { note(''); show(); });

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
db.init(reason => {
  note(reason === 'wrongdomain' ? 'Please sign in with your @franklinjc.org email.' : '');
  renderAuth(); show();
}).then(() => { renderAuth(); show(); });
