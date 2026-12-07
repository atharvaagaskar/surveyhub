/* Data layer. Two versions with the same functions: Supabase when config.js is
   filled in, otherwise a demo that saves to this browser. */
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
      // Surveys and "which ones I took" are asked for at the same time.
      const cols = 'id,title,author_name,description,tag,link,close_date,grades,created_at';
      const surveys = sb.from('surveys').select(cols).eq('status', 'approved').gte('close_date', todayStr()).order('created_at', { ascending: false });
      const takes = current ? sb.from('takes').select('survey_id') : null;
      const [a, b] = await Promise.all([surveys, takes]);
      if (a.error) throw a.error;
      const taken = new Set(((b && b.data) || []).map(r => r.survey_id));
      return a.data.map(s => ({ ...s, taken: taken.has(s.id) }));
    },
    async listDone() {
      const { data, error } = await sb.from('takes').select('created_at, surveys(id,title,author_name,description,tag,link,close_date,grades,created_at)').order('created_at', { ascending: false });
      if (error) throw error;
      return data.filter(r => r.surveys).map(r => ({ ...r.surveys, taken: true, taken_at: r.created_at }));
    },
    async add(s) { const { error } = await sb.from('surveys').insert(s); if (error) throw error; },
    async take(id) { const { error } = await sb.from('takes').insert({ survey_id: id }); if (error && error.code !== '23505') throw error; },
    async untake(id) { const { error } = await sb.from('takes').delete().eq('survey_id', id); if (error) throw error; },
    async getOptIn() { const { data } = await sb.from('email_prefs').select('opted_in').maybeSingle(); return !!(data && data.opted_in); },
    async setOptIn(v) { const { error } = await sb.from('email_prefs').upsert({ user_id: current.id, email: current.email, opted_in: v, updated_at: new Date().toISOString() }); if (error) throw error; },
    async notify(id) { const { data, error } = await sb.functions.invoke('notify-new-survey', { body: { id } }); if (error) throw error; if (data && data.error) throw new Error(data.error); return data; },
    async adminList() {
      const { data, error } = await sb.from('surveys').select('*').in('status', ['pending', 'approved']).order('created_at', { ascending: false });
      if (error) throw error; return data;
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
  const mk = (id, title, author_name, description, tag, close_date, grades, status) => ({ id, title, author_name, description, tag, close_date, grades, status, link: 'https://forms.gle/example', created_at: Date.now() - id * 1e6 });
  const seed = () => [
    mk(1, 'Sleep and school performance', 'Maya R.', 'How many hours students sleep on school nights and how it affects their day.', 'Sleep', inDays(9), [10, 11, 12], 'approved'),
    mk(2, 'Phones in class', 'Daniel O.', 'Do phones help or distract during lessons? Takes about two minutes.', 'School policy', inDays(3), [9, 10, 11, 12], 'approved'),
    mk(3, 'Lunch line wait times', 'Priya S.', 'Quick questions about how long you wait for lunch and what you buy.', 'Cafeteria', inDays(14), [9, 10], 'approved'),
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
      const t = read(T, {})[current ? current.id : ''] || [];
      return all().filter(s => s.status === 'approved' && s.close_date >= todayStr()).sort((a, b) => b.created_at - a.created_at).map(s => ({ ...s, taken: t.includes(s.id) }));
    },
    async listDone() {
      const t = read(T, {})[current ? current.id : ''] || [];
      return all().filter(x => t.includes(x.id)).map(x => ({ ...x, taken: true }));
    },
    async add(s) { write(K, [{ ...s, id: Date.now(), status: 'pending', created_at: Date.now() }, ...all()]); },
    async take(id) { const t = read(T, {}); const k = current.id; t[k] = [...new Set([...(t[k] || []), id])]; write(T, t); },
    async untake(id) { const t = read(T, {}); const k = current.id; t[k] = (t[k] || []).filter(x => x !== id); write(T, t); },
    async getOptIn() { return !!read('hub.demo.optin.' + current.id, false); },
    async setOptIn(v) { write('hub.demo.optin.' + current.id, v); },
    async notify() { return { sent: 0, demo: true }; },
    async adminList() { return all().filter(s => s.status !== 'declined').sort((a, b) => b.created_at - a.created_at); },
    async setStatus(id, status) { write(K, all().map(s => s.id === id ? { ...s, status } : s)); },
  };
}
