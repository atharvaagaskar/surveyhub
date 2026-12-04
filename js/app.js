const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PURPOSES = ['Class project', 'Research', 'Club or activity', 'Just for fun'];
let surveys = [];

const daysLeft = s => Math.round((new Date(s.close + 'T23:59:59') - new Date()) / 864e5);
const isLive = s => s.status === 'approved' && daysLeft(s) >= 0;
const closeLabel = s => { const d = daysLeft(s); return d <= 0 ? 'Closes today' : d === 1 ? 'Closing tomorrow' : d <= 3 ? `Closing in ${d} days` : `Open until ${s.close}`; };
const linkFor = code => location.href.split('#')[0] + '#done/' + code;

async function refresh() { surveys = await store.list(); }

/* ---------- routing ---------- */
async function route() {
  const h = location.hash.slice(1) || 'browse';
  const [name, arg] = h.split('/');
  const view = ['browse','submit','teacher','dashboard','done'].includes(name) ? name : 'browse';
  document.querySelectorAll('[data-view]').forEach(v => v.hidden = v.dataset.view !== view);
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === view));
  if (view === 'done') await completion(arg);
  else await refresh();
  if (view === 'browse') renderBrowse();
  if (view === 'teacher') renderTeacher();
  if (view === 'dashboard') renderDashboard();
  scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

/* ---------- completion landing: this is what replaces Tally ---------- */
async function completion(code) {
  const r = await store.complete(code);
  const t = $('#done-title'), m = $('#done-msg');
  if (r === 'counted') { t.textContent = "Thanks, you're counted"; m.textContent = 'Your response was added to the survey tally.'; }
  else if (r === 'repeat') { t.textContent = 'Already counted'; m.textContent = 'This browser already finished that survey, so it was not counted twice.'; }
  else { t.textContent = 'Link not recognized'; m.textContent = 'Check the completion link in the survey you just finished.'; }
}

/* ---------- browse ---------- */
function fillOptions() {
  const live = surveys.filter(isLive);
  const keep = (sel, vals) => { const el = $(sel), v = el.value; el.innerHTML = '<option value="">All</option>' + vals.map(x => `<option>${esc(x)}</option>`).join(''); el.value = v; };
  keep('#f-course', [...new Set(live.map(s => s.course))].sort());
  keep('#f-purpose', [...new Set(live.map(s => s.purpose))].sort());
}
function renderBrowse() {
  fillOptions();
  const g = $('#f-grade').value, c = $('#f-course').value, p = $('#f-purpose').value, sort = $('#f-sort').value, hide = $('#f-hide').checked;
  let list = surveys.filter(isLive).filter(s => (!g || s.grades.includes(+g)) && (!c || s.course === c) && (!p || s.purpose === p) && !(hide && store.hasTaken(s.code)));
  const by = { closing: (a, b) => a.close.localeCompare(b.close), shortest: (a, b) => a.minutes - b.minutes, newest: (a, b) => b.createdAt - a.createdAt, title: (a, b) => a.title.localeCompare(b.title) };
  list.sort(by[sort]);
  $('#browse-count').textContent = `${list.length} open survey${list.length === 1 ? '' : 's'}`;
  $('#cards').innerHTML = list.length ? list.map(s => `
    <article class="card">
      <div class="meta"><span class="pill ${daysLeft(s) <= 3 ? 'warn' : ''}">${closeLabel(s)}</span>${store.hasTaken(s.code) ? '<span class="pill">You took this</span>' : ''}</div>
      <h3>${esc(s.title)}</h3>
      <p>${esc(s.description)}</p>
      <div class="meta"><span class="tag">${esc(s.course)}</span><span class="tag">Grades ${s.grades.join(', ')}</span><span class="tag">${s.minutes} min</span>${s.keywords.map(k => `<span class="tag">${esc(k)}</span>`).join('')}</div>
      <div class="foot2"><span class="count">${s.completions} ${s.completions === 1 ? 'response' : 'responses'}</span>
        <span><a class="btn" href="${esc(s.link)}" target="_blank" rel="noopener">Take survey</a></span></div>
      <button class="btn ghost sm" data-sim="${s.code}" type="button">Demo: simulate finishing this survey</button>
    </article>`).join('') : '<p class="empty">No surveys match. Try clearing a filter.</p>';
}
$('#filters').addEventListener('input', renderBrowse);
$('#cards').addEventListener('click', e => { const b = e.target.closest('[data-sim]'); if (b) location.hash = 'done/' + b.dataset.sim; });

/* ---------- submit ---------- */
function initForms() {
  $('#s-purpose').innerHTML = $('#t-purpose').innerHTML = PURPOSES.map(p => `<option>${p}</option>`).join('');
  $('#s-grades').innerHTML = [9,10,11,12].map(g => `<label><input type="checkbox" name="g" value="${g}" checked>${g}</label>`).join('');
  const d = new Date(); d.setDate(d.getDate() + 14); $('#s-close').value = $('#t-close').value = d.toISOString().slice(0, 10);
  $('#s-close').min = $('#t-close').min = store.today();
}
const kwList = v => [...new Set(v.split(',').map(x => x.trim().toLowerCase()).filter(Boolean))];
async function renderKwSuggest() {
  await refresh();
  const all = [...new Set(surveys.flatMap(s => s.keywords))].sort();
  $('#kw-suggest').innerHTML = all.map(k => `<button type="button" data-kw="${esc(k)}">${esc(k)}</button>`).join('');
  document.querySelector('#course-list').innerHTML = [...new Set(surveys.map(s => s.course))].map(c => `<option value="${esc(c)}">`).join('');
}
$('#kw-suggest').addEventListener('click', e => { const k = e.target.dataset.kw; if (!k) return; const i = $('#s-kw'); const l = kwList(i.value); if (!l.includes(k)) l.push(k); i.value = l.join(', '); });
$('#submit-form').addEventListener('submit', async e => {
  e.preventDefault();
  const kw = kwList($('#s-kw').value), grades = [...document.querySelectorAll('#s-grades input:checked')].map(i => +i.value), err = $('#s-error');
  if (kw.length < 3 || kw.length > 5) { err.textContent = 'Choose 3 to 5 keywords.'; err.hidden = false; return; }
  if (!grades.length) { err.textContent = 'Pick at least one grade.'; err.hidden = false; return; }
  err.hidden = true;
  const s = await store.add({ title: $('#s-title').value.trim(), description: $('#s-desc').value.trim(), link: $('#s-link').value.trim(), course: $('#s-course').value.trim(),
    purpose: $('#s-purpose').value, grades, minutes: +$('#s-min').value, close: $('#s-close').value, keywords: kw, author: $('#s-name').value.trim(), status: 'pending' });
  $('#done-code').textContent = s.code; $('#done-link').value = linkFor(s.code);
  $('#submit-done').hidden = false; e.target.reset(); initForms(); $('#submit-done').scrollIntoView({ behavior: 'smooth' }); renderKwSuggest();
});
$('#copy-link').addEventListener('click', async () => { const i = $('#done-link'); i.select(); try { await navigator.clipboard.writeText(i.value); $('#copy-link').textContent = 'Copied'; } catch (e) {} });
$('#teacher-form').addEventListener('submit', async e => {
  e.preventDefault();
  const grades = $('#t-grades').value.split(',').map(x => +x.trim()).filter(x => x >= 9 && x <= 12);
  await store.add({ title: $('#t-title').value.trim(), description: $('#t-desc').value.trim(), researchQuestion: $('#t-rq').value.trim(), link: $('#t-link').value.trim(),
    course: $('#t-course').value.trim(), purpose: $('#t-purpose').value, grades: grades.length ? grades : [9,10,11,12], minutes: +$('#t-min').value, close: $('#t-close').value,
    keywords: kwList($('#t-kw').value), author: $('#t-students').value.trim() || $('#t-teacher').value.trim(), teacher: $('#t-teacher').value.trim(), status: 'approved' });
  e.target.reset(); initForms(); await refresh(); renderTeacher();
});

/* ---------- teacher + dashboard ---------- */
const row = (s, acts = '') => `<div class="row"><div class="info"><b>${esc(s.title)}</b><span class="muted">${esc(s.course)} · by ${esc(s.author)} · closes ${s.close} · code <code>${s.code}</code></span></div><div class="acts">${acts}</div></div>`;
function renderTeacher() {
  const p = surveys.filter(s => s.status === 'pending');
  $('#t-pending-n').textContent = p.length; $('#t-pending-n').className = 'pill' + (p.length ? ' warn' : '');
  $('#t-pending').innerHTML = p.length ? p.map(s => row(s, `<button class="btn sm" data-act="approved" data-code="${s.code}">Approve</button><button class="btn sm danger" data-act="declined" data-code="${s.code}">Decline</button>`)).join('') : '<p class="empty">Nothing to review.</p>';
}
document.addEventListener('click', async e => { const b = e.target.closest('[data-act]'); if (!b) return; await store.setStatus(b.dataset.code, b.dataset.act); await refresh(); renderTeacher(); });
async function renderDashboard() {
  const comps = await store.completions(), live = surveys.filter(isLive), week = Date.now() - 7 * 864e5;
  const stats = [['Live surveys', live.length], ['Completions counted', comps.length], ['Completions, last 7 days', comps.filter(c => c.at > week).length], ['Live with no completions', live.filter(s => !s.completions).length]];
  $('#stats').innerHTML = stats.map(([l, n]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join('');
  const fill = (sel, arr, f) => $(sel).innerHTML = arr.length ? arr.map(f).join('') : '<p class="empty">None.</p>';
  fill('#d-pending', surveys.filter(s => s.status === 'pending'), s => row(s));
  fill('#d-live', live, s => row(s, `<span class="count">${s.completions} responses</span>`));
  fill('#d-closed', surveys.filter(s => s.status === 'declined' || (s.status === 'approved' && !isLive(s))), s => row(s, `<span class="pill ${s.status === 'declined' ? 'bad' : 'warn'}">${s.status === 'declined' ? 'Declined' : 'Closed'}</span><span class="count">${s.completions} responses</span>`));
}
$('#reset').addEventListener('click', async () => { await store.reset(); await refresh(); renderDashboard(); });

initForms();
renderKwSuggest().then(route);
