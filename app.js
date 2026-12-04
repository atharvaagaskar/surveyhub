const KEY = 'surveyhub.surveys';
const seed = [
  { title: 'Sleep and school performance', name: 'Maya R.', desc: 'How many hours students sleep on school nights and how it affects their day.', tag: 'Sleep', link: 'https://forms.gle/example1' },
  { title: 'Phones in class', name: 'Daniel O.', desc: 'Do phones help or distract during lessons? Takes about two minutes.', tag: 'School policy', link: 'https://forms.gle/example2' },
  { title: 'Lunch line wait times', name: 'Priya S.', desc: 'Quick questions about how long you wait for lunch and what you buy.', tag: 'Cafeteria', link: 'https://forms.gle/example3' },
  { title: 'Part-time jobs and homework', name: 'Chris L.', desc: 'For students who work while in school. How do you balance both?', tag: 'Jobs', link: 'https://forms.gle/example4' },
];
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || seed; } catch (e) { return seed; } };
const save = l => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch (e) {} };
const $ = s => document.querySelector(s);

function render() {
  const items = load();
  const ul = $('#list');
  ul.textContent = '';
  if (!items.length) { ul.innerHTML = '<li class="empty">No surveys yet.</li>'; return; }
  for (const s of items) {
    const li = document.createElement('li');
    const h = document.createElement('h2'); h.textContent = s.title;
    const by = document.createElement('p'); by.className = 'by'; by.textContent = 'by ' + s.name;
    const d = document.createElement('p'); d.className = 'desc'; d.textContent = s.desc;
    const f = document.createElement('div'); f.className = 'foot';
    const t = document.createElement('span'); t.className = 'tag'; t.textContent = s.tag;
    const a = document.createElement('a'); a.className = 'take'; a.textContent = 'Take survey';
    a.href = /^https?:\/\//.test(s.link) ? s.link : '#'; a.target = '_blank'; a.rel = 'noopener';
    f.append(t, a); li.append(h, by, d, f); ul.append(li);
  }
}

function show() {
  const page = location.hash === '#upload' ? 'upload' : 'browse';
  $('#browse').hidden = page !== 'browse';
  $('#upload').hidden = page !== 'upload';
  $('#tab-browse').classList.toggle('on', page === 'browse');
  $('#tab-upload').classList.toggle('on', page === 'upload');
  if (page === 'browse') render();
}
window.addEventListener('hashchange', show);

for (const [id, c] of [['f-desc', 'c-desc'], ['f-tag', 'c-tag']]) {
  const el = $('#' + id);
  el.addEventListener('input', () => $('#' + c).textContent = el.value.length + '/' + el.maxLength);
}

$('#form').addEventListener('submit', e => {
  e.preventDefault();
  const s = { title: $('#f-title').value.trim(), name: $('#f-name').value.trim(), desc: $('#f-desc').value.trim(), tag: $('#f-tag').value.trim(), link: $('#f-link').value.trim() };
  save([s, ...load()]);
  e.target.reset(); $('#c-desc').textContent = '0/140'; $('#c-tag').textContent = '0/20';
  $('#msg').textContent = 'Your survey is posted. You can see it under Browse Surveys.';
});

show();
