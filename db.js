/* Data layer. Two versions with the same functions: Supabase when config.js is
   filled in, otherwise a demo that saves to this browser. */
const COLS = 'id,title,author_name,description,tag,link,close_date,grades,created_at,class_name,completion_time,featured,tracked';
const ADMIN_EMAIL = '2028aagaskar@franklinjc.org';
const DOMAIN = '@franklinjc.org';
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

const db = (() => {
  const cfg = window.HUB_CONFIG || {};
  if (cfg.url && cfg.anonKey && window.supabase) return supabaseDb(cfg);
  return demoDb();
})();

function supabaseDb(cfg) {
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey);
  let current = null;
  const toUser = u => u ? { id: u.id, email: (u.email || '').toLowerCase(), name: '' } : null;
  return {
    demo: false,
    async init(onChange) {
      const { data } = await sb.auth.getSession();
      current = toUser(data.session && data.session.user);
      if (current && !current.email.endsWith(DOMAIN)) { await sb.auth.signOut(); current = null; onChange('wrongdomain'); return; }
      sb.auth.onAuthStateChange((_e, session) => {
        const u = toUser(session && session.user);
        if (u && !u.email.endsWith(DOMAIN)) { sb.auth.signOut(); current = null; onChange('wrongdomain'); return; }
        const changed = (u && u.id) !== (current && current.id);
        current = u; if (changed) onChange();
      });
    },
    user: () => current,
    isAdmin: () => !!current && current.email === ADMIN_EMAIL,
    /* Step 1: email the student a one-time code. Step 2: they type it in. */
    async sendCode(email) {
      email = (email || '').trim().toLowerCase();
      if (!email.endsWith(DOMAIN)) throw new Error('domain');
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
    },
    async verifyCode(email, token) {
      const { error } = await sb.auth.verifyOtp({ email: email.trim().toLowerCase(), token: token.trim(), type: 'email' });
      if (error) throw error;
    },
    async signOut() { await sb.auth.signOut(); },
    async list() {
      // Surveys, "which ones I took" and take counts are all asked for at the same time.
      const surveys = sb.from('surveys').select(COLS).eq('status', 'approved').gte('close_date', todayStr()).order('created_at', { ascending: false });
      const takes = current ? sb.from('takes').select('survey_id') : null;
      const counts = current ? sb.rpc('survey_counts') : null;
      const [a, b, c] = await Promise.all([surveys, takes, counts]);
      if (a.error) throw a.error;
      const taken = new Set(((b && b.data) || []).map(r => r.survey_id));
      const n = {}; for (const r of ((c && c.data) || [])) n[r.survey_id] = Number(r.n);
      return a.data.map(s => ({ ...s, taken: taken.has(s.id), takes: n[s.id] || 0 }));
    },
    async listDone() {
      const { data, error } = await sb.from('takes').select('created_at, surveys(' + COLS + ')').order('created_at', { ascending: false });
      if (error) throw error;
      return data.filter(r => r.surveys).map(r => ({ ...r.surveys, taken: true, taken_at: r.created_at }));
    },
    async takenIds() { const { data, error } = await sb.from('takes').select('survey_id'); if (error) throw error; return data.map(r => r.survey_id); },
    async isTeacher() { if (!current) return false; const { data } = await sb.rpc('is_teacher'); return !!data; },
    async directory() { const { data, error } = await sb.rpc('student_directory'); if (error) throw error; return data || []; },
    async add(s) { const { error } = await sb.rpc('add_survey', { p: s }); if (error) throw error; },
    /* Returns the one-time code for the form, or null when this survey is not set up for tracking. */
    async startTake(id) { const { data, error } = await sb.rpc('start_take', { sid: id }); if (error) throw error; return data; },
    async untake(id) { const { error } = await sb.rpc('untake', { sid: id }); if (error) throw error; },
    async formLoad(id) { const { data, error } = await sb.functions.invoke('form-proxy', { body: { action: 'load', survey_id: id } }); if (error) throw error; return data; },
    async formSubmit(id, fields, path) {
      const { data, error } = await sb.functions.invoke('form-proxy', { body: { action: 'submit', survey_id: id, fields, path } });
      if (error) { let m = error.message || ''; try { const j = await error.context.json(); m = j.error || m; } catch (e) {} return { ok: false, detail: { status: 'function error', msg: m } }; }
      return data;
    },
    /* how is 'embed' (the form reloaded after Submit) or 'self' (student says they finished in a new tab). */
    async confirmTake(id, how) { const { data, error } = await sb.rpc('confirm_take', { sid: id, how }); if (error) throw error; return !!data; },
    async getOptIn() { const { data } = await sb.from('email_prefs').select('opted_in').maybeSingle(); return !!(data && data.opted_in); },
    async setOptIn(v) { const { error } = await sb.from('email_prefs').upsert({ user_id: current.id, email: current.email, opted_in: v, updated_at: new Date().toISOString() }); if (error) throw error; },
    async notify(id) { const { data, error } = await sb.functions.invoke('notify-new-survey', { body: { id } }); if (error) throw error; if (data && data.error) throw new Error(data.error); return data; },
    async adminList() {
      const [a, b] = await Promise.all([
        sb.from('surveys').select('*, survey_private(research_question, exclude_emails, secret)').in('status', ['pending', 'approved']).order('created_at', { ascending: false }),
        sb.rpc('survey_stats'),
      ]);
      if (a.error) throw a.error;
      const st = {}; for (const r of ((b && b.data) || [])) st[r.survey_id] = r;
      return a.data.map(x => { const p = Array.isArray(x.survey_private) ? x.survey_private[0] : x.survey_private; return { ...x, private: p || null, opened: st[x.id] ? Number(st[x.id].opened) : 0, submitted: st[x.id] ? Number(st[x.id].submitted) : 0, self: st[x.id] ? Number(st[x.id].self_reported) : 0 }; });
    },
    async update(id, f, priv) {
      const { data, error } = await sb.from('surveys').update(f).eq('id', id).select('id');
      if (error) throw error; if (!data || !data.length) throw new Error('not allowed');
      if (priv) { const r = await sb.from('survey_private').upsert({ survey_id: id, ...priv }); if (r.error) throw r.error; }
    },
    async setStatus(id, status) {
      const { data, error } = await sb.from('surveys').update({ status }).eq('id', id).select('id');
      if (error) throw error;
      if (!data || !data.length) throw new Error('not allowed');
    },
  };
}

function demoDb() {
  const K = 'hub.demo.surveys', U = 'hub.demo.user', T = 'hub.demo.takes';
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const mk = (id, title, author_name, description, tag, close_date, grades, status, extra) => ({ id, title, author_name, description, tag, close_date, grades, status, link: 'https://forms.gle/example', created_at: Date.now() - id * 1e6, class_name: 'Biology', completion_time: 'About 3 minutes', featured: false, tracked: true, ...(extra || {}) });
  const seed = () => [
    mk(1, 'Sleep and school performance', 'Maya R.', 'How many hours students sleep on school nights and how it affects their day.', 'Sleep', inDays(9), [10, 11, 12], 'approved', { featured: true, tracked: true, link: 'about:blank', class_name: 'Psychology' }),
    mk(2, 'Phones in class', 'Daniel O.', 'Do phones help or distract during lessons? Takes about two minutes.', 'School policy', inDays(3), [9, 10, 11, 12], 'approved'),
    mk(3, 'Lunch line wait times', 'Priya S.', 'Quick questions about how long you wait for lunch and what you buy.', 'Cafeteria', inDays(14), [9, 10], 'approved', { class_name: 'Statistics', completion_time: '1 minute' }),
    mk(4, 'Part-time jobs and homework', 'Chris L.', 'For students who work while in school. How do you balance both?', 'Jobs', inDays(20), [11, 12], 'approved'),
    mk(5, 'Study music habits', 'Ana T.', 'What do you listen to while you study, if anything?', 'Music', inDays(12), [9, 10, 11, 12], 'pending'),
  ];
  const all = () => { let s = read(K, null); if (!s) { s = seed(); write(K, s); } return s; };
  let current = read(U, null), onChange = () => {};
  return {
    demo: true,
    async init(cb) { onChange = cb; },
    user: () => current,
    isAdmin: () => !!current && current.email === ADMIN_EMAIL,
    async sendCode(email) {
      email = (email || '').trim().toLowerCase();
      if (!email.endsWith(DOMAIN)) throw new Error('domain');
    },
    async verifyCode(email, token) {
      if (token.trim() !== '123456') throw new Error('code');
      email = email.trim().toLowerCase();
      current = { id: email, email, name: '' }; write(U, current); onChange();
    },
    async signOut() { current = null; write(U, null); onChange(); },
    async list() {
      const t = read(T, {})[current ? current.id : ''] || [], allT = read(T, {});
      const cnt = id => Object.values(allT).filter(a => a.includes(id)).length;
      return all().filter(s => s.status === 'approved' && s.close_date >= todayStr()).sort((a, b) => b.created_at - a.created_at).map(s => ({ ...s, taken: t.includes(s.id), takes: cnt(s.id) }));
    },
    async listDone() {
      const t = read(T, {})[current ? current.id : ''] || [];
      return all().filter(x => t.includes(x.id)).map(x => ({ ...x, taken: true }));
    },
    async takenIds() { return read(T, {})[current ? current.id : ''] || []; },
    async isTeacher() { return !!current && (current.email === ADMIN_EMAIL || current.email.startsWith('teacher')); },
    async directory() { return [['Maya Faktorovich', '2028mfaktorovich'], ['Maya Sabag', '2028msabag'], ['Molly Faren', '2028mfaren'], ['Paula Rosenband', '2028prosenband'], ['Max Bacon', '2030mbacon']].map(([name, u]) => ({ name, email: u + '@franklinjc.org' })); },
    async add(s) { const { secret, research_question, exclude, ...row } = s; write(K, [{ ...row, id: Date.now(), status: 'pending', featured: false, created_at: Date.now(), private: { research_question: research_question || '', exclude_emails: exclude || [], secret } }, ...all()]); },
    async startTake(id) {
      const s = all().find(x => x.id === id);
      if (!s.tracked) { await this._mark(id, current.id); return null; }
      const o = read('hub.demo.opens', []); let r = o.find(x => x.id === id && x.u === current.id); if (!r) { r = { id, u: current.id, code: 'code-' + id + '-' + current.id }; o.push(r); write('hub.demo.opens', o); }
      return r.code;
    },
    async confirmTake(id, how) { await this._mark(id, current.id); return true; },
    async formLoad(id) {
      if (id === 3) return { ok: false, reason: 'signin' };
      return { ok: true, model: { title: 'Demo form', description: 'A short demo.', sections: [
        { title: '', description: '', items: [
          { kind: 'radio', title: 'Do you ride the bus?', help: '', id: 11, required: true, options: [{ label: 'Yes', other: false, goto: null }, { label: 'No', other: false, goto: 'submit' }] },
          { kind: 'para', title: 'Why?', help: 'Optional', id: 12, required: false }] },
        { title: 'More', description: 'Second page', items: [
          { kind: 'scale', title: 'How is it?', help: '', id: 13, required: true, options: ['1', '2', '3'], low: 'Bad', high: 'Good' },
          { kind: 'check', title: 'Pick', help: '', id: 14, required: false, options: [{ label: 'A', other: false, goto: null }, { label: '', other: true, goto: null }] },
          { kind: 'grid', title: 'Grid', help: '', multi: false, cols: ['1st', '2nd'], rows: [{ id: 15, title: 'Math', required: false }] }] }] } };
    },
    async formSubmit(id, fields, path) { window.__submitted = { fields, path }; await this._mark(id, current.id); return { ok: true }; },
    async _mark(id, u) { const t = read(T, {}); t[u] = [...new Set([...(t[u] || []), id])]; write(T, t); },
    /* Demo only: pretends the form's Submit script fired. */
    async _submit(code) { const r = read('hub.demo.opens', []).find(x => x.code === code); if (r) await this._mark(r.id, r.u); },
    async untake(id) { const s = all().find(x => x.id === id); if (s && s.tracked) return; const t = read(T, {}); const k = current.id; t[k] = (t[k] || []).filter(x => x !== id); write(T, t); },
    async getOptIn() { return !!read('hub.demo.optin.' + current.id, false); },
    async setOptIn(v) { write('hub.demo.optin.' + current.id, v); },
    async notify() { return { sent: 0, demo: true }; },
    async adminList() {
      const o = read('hub.demo.opens', []), allT = read(T, {});
      return all().filter(s => s.status !== 'declined').sort((a, b) => b.created_at - a.created_at).map(s => ({ ...s, private: s.private || { research_question: 'Why do students pick the classes they pick?', exclude_emails: [], secret: 'demo-secret' }, opened: o.filter(x => x.id === s.id).length, submitted: Object.values(allT).filter(a => a.includes(s.id)).length }));
    },
    async setStatus(id, status) { write(K, all().map(s => s.id === id ? { ...s, status } : s)); },
    async update(id, f, priv) {
      if (f.featured && all().filter(s => s.featured && s.id !== id).length >= 3) throw new Error('only 3');
      write(K, all().map(s => s.id === id ? { ...s, ...f, private: priv ? { ...(s.private || {}), ...priv } : s.private } : s));
    },
  };
}
