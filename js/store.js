/* Data layer. The app only talks to `store`, so moving to Supabase later means
   swapping this one file (see supabase/schema.sql and README.md). */
const store = (() => {
  const KEY = 'fsh.v1', TAKEN = 'fsh.taken.v1';
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

  const seed = () => ({
    surveys: [
      mk('a1b2c3', 'Sleep and school performance', 'How teens sleep and how it connects to the school day.', 'AP Psychology', 'Research', [10,11,12], 4, 3, ['sleep','school','health'], 'approved', 5),
      mk('d4e5f6', 'Social media habits', 'Everyday phone and app use among students.', 'Statistics', 'Class project', [9,10,11,12], 3, 12, ['social media','phones','habits'], 'approved', 2),
      mk('g7h8j9', 'Lunch and the cafeteria', 'What students eat and what they would change.', 'Environmental Science', 'Class project', [9,10], 2, 20, ['food','cafeteria','waste'], 'approved', 9),
      mk('k7m2qx', 'Sports and stress', 'Athletes and non-athletes and how they manage workload.', 'AP Psychology', 'Research', [11,12], 6, 7, ['sports','stress','health'], 'pending', 1),
      mk('p0q1r2', 'Study music', 'What students listen to while they work.', 'Statistics', 'Class project', [9,10,11,12], 2, -4, ['music','studying'], 'approved', -20),
    ],
    completions: [
      ...Array.from({length: 14}, (_, i) => ({ code: 'a1b2c3', at: Date.now() - i * 36e5 * 7 })),
      ...Array.from({length: 6},  (_, i) => ({ code: 'd4e5f6', at: Date.now() - i * 36e5 * 30 })),
      ...Array.from({length: 9},  (_, i) => ({ code: 'p0q1r2', at: Date.now() - (i + 5) * 864e5 })),
    ],
  });
  function mk(code, title, description, course, purpose, grades, minutes, closeIn, keywords, status, createdIn) {
    return { code, title, description, course, purpose, grades, minutes, close: day(closeIn), keywords, status,
      link: 'https://forms.gle/example', author: 'Demo student', createdAt: Date.now() + createdIn * 864e5 };
  }

  const load = () => { try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.surveys) return d; } catch (e) {} const s = seed(); save(s); return s; };
  const save = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} };
  const takenSet = () => { try { return new Set(JSON.parse(localStorage.getItem(TAKEN)) || []); } catch (e) { return new Set(); } };

  const genCode = existing => {
    const a = 'abcdefghjkmnpqrstuvwxyz23456789'; let c;
    do { c = Array.from({length: 6}, () => a[Math.floor(Math.random() * a.length)]).join(''); } while (existing.has(c));
    return c;
  };

  return {
    async list() { const d = load(); const n = {}; d.completions.forEach(c => n[c.code] = (n[c.code] || 0) + 1);
      return d.surveys.map(s => ({ ...s, completions: n[s.code] || 0 })); },
    async completions() { return load().completions; },
    async add(survey) { const d = load(); const code = genCode(new Set(d.surveys.map(s => s.code)));
      const s = { ...survey, code, createdAt: Date.now() }; d.surveys.push(s); save(d); return s; },
    async setStatus(code, status) { const d = load(); const s = d.surveys.find(x => x.code === code); if (s) s.status = status; save(d); },
    /* Counts a completion once per browser per survey. Returns 'counted' | 'repeat' | 'unknown'. */
    async complete(code) { const d = load(); if (!d.surveys.some(s => s.code === code)) return 'unknown';
      const t = takenSet(); if (t.has(code)) return 'repeat';
      d.completions.push({ code, at: Date.now() }); save(d);
      t.add(code); try { localStorage.setItem(TAKEN, JSON.stringify([...t])); } catch (e) {} return 'counted'; },
    hasTaken(code) { return takenSet().has(code); },
    async reset() { try { localStorage.removeItem(KEY); localStorage.removeItem(TAKEN); } catch (e) {} },
    today: () => day(0),
  };
})();
