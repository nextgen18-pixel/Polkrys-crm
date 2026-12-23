'use strict';
/**
 * Regiony kontrahentów (np. REGION A … REGION G) – pole „Region” u klienta.
 *  - każdy region ma kolor (mapa) i przypisane konto użytkownika; konto dostaje kontrahentów swojego regionu
 *  - położenie w przybliżeniu z kodu pocztowego / miejscowości (postal-pl.json.gz, dane GeoNames CC BY 4.0),
 *    zanim mapa ustali dokładny adres
 * To co innego niż regions.js (podział według województw).
 */
const fs = require('fs'); const path = require('path'); const zlib = require('zlib');
module.exports = function areas({ app, db, auth, wrap, HttpError, now, getCore }) {
  if (!db.prepare('PRAGMA table_info(clients)').all().some((c) => c.name === 'region')) db.exec("ALTER TABLE clients ADD COLUMN region TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE INDEX IF NOT EXISTS idx_clients_region ON clients(region)');
  const COLORS = ['#1F6FEB', '#30A46C', '#F76B15', '#8E4EC6', '#0894B3', '#E5484D', '#D6409F', '#AD5700', '#5C7C2F', '#3E63DD'];
  const fold = (s) => String(s || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[^a-z0-9]/g, '');
  const cmp = (a, b) => a.localeCompare(b, 'pl', { numeric: true });
  /** „REGION A\nREGION A” → „REGION A” */
  const clean = (v) => [...new Set(String(v || '').split(/[\r\n]+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean))].join(' / ').slice(0, 60);
  const saved = () => { const r = db.prepare("SELECT json FROM app_settings WHERE key='areas'").get(); try { return r ? JSON.parse(r.json) : []; } catch { return []; } };
  const save = (list) => db.prepare("INSERT INTO app_settings (key,json) VALUES ('areas',?) ON CONFLICT(key) DO UPDATE SET json=excluded.json").run(JSON.stringify(list));
  /** zapisane regiony + te, które są u klientów; kolor stały, konto tylko istniejące */
  function list() {
    const cnt = new Map(db.prepare("SELECT region, COUNT(*) n FROM clients WHERE region<>'' GROUP BY region").all().map((x) => [x.region, x.n]));
    const users = new Set(db.prepare('SELECT id FROM users').all().map((u) => u.id));
    const out = saved().map((a) => ({ name: a.name, color: a.color || '', ownerId: users.has(a.ownerId) ? a.ownerId : null }));
    [...cnt.keys()].filter((n) => !out.some((a) => a.name === n)).forEach((n) => out.push({ name: n, color: '', ownerId: null }));
    out.sort((a, b) => cmp(a.name, b.name));
    const used = new Set(out.map((a) => a.color).filter(Boolean));
    out.forEach((a, i) => { if (!a.color) { a.color = COLORS.find((c) => !used.has(c)) || COLORS[i % COLORS.length]; used.add(a.color); } a.count = cnt.get(a.name) || 0; });
    return out;
  }
  /** nazwa wpisana przez użytkownika → istniejący region (bez względu na wielkość liter) */
  const resolve = (v) => { const n = clean(v); if (!n) return ''; const k = fold(n); return list().find((a) => fold(a.name) === k)?.name || n; };
  const ownerOf = (name) => (name ? list().find((a) => a.name === name)?.ownerId || null : null);
  const needAdmin = (u) => { if (!getCore().isAdmin(u)) throw new HttpError(403, 'Tylko administrator'); };
  /** przydziel kontrahentów regionu jego kontu */
  function assign(name) {
    const o = ownerOf(name); if (!o) return 0;
    return db.prepare('UPDATE clients SET owner_id=?, updated_at=? WHERE region=? AND owner_id<>?').run(o, now(), name, o).changes;
  }

  app.get('/api/areas', auth, (req, res) => {
    const core = getCore(); const all = list();
    if (core.isAdmin(req.user) || core.scopeAll(req.user)) return res.json(all);
    // handlowiec: liczby tylko z klientów, których widzi
    const v = core.visibleWhere(req.user);
    const mine = new Map(db.prepare(`SELECT c.region, COUNT(*) n FROM clients c WHERE c.region<>'' AND ${v.sql} GROUP BY c.region`).all(...v.params).map((x) => [x.region, x.n]));
    res.json(all.map((a) => ({ ...a, count: mine.get(a.name) || 0 })));
  });
  /** zapis regionów: nazwa (zmiana nazwy przechodzi na klientów), kolor, konto */
  app.put('/api/areas', auth, wrap((req, res) => {
    needAdmin(req.user);
    const cur = list(); const seen = new Set(); const out = []; const ren = [];
    for (const a of (Array.isArray(req.body?.areas) ? req.body.areas : []).slice(0, 40)) {
      const name = clean(a.name); if (!name) continue;
      if (seen.has(fold(name))) throw new HttpError(400, `Region „${name}” jest na liście dwa razy`);
      seen.add(fold(name));
      if (a.was && a.was !== name && cur.some((x) => x.name === a.was)) ren.push([a.was, name]);
      const ownerId = Number(a.ownerId) || null;
      if (ownerId && !db.prepare('SELECT 1 FROM users WHERE id=?').get(ownerId)) throw new HttpError(400, 'Nie ma takiego użytkownika');
      out.push({ name, color: /^#[0-9a-f]{6}$/i.test(a.color || '') ? a.color : '', ownerId });
    }
    db.transaction(() => {
      // dwa kroki, żeby zamiana nazw (A↔B) nie połączyła regionów
      ren.forEach(([a], i) => db.prepare('UPDATE clients SET region=? WHERE region=?').run(`\u0001${i}`, a));
      ren.forEach(([, b], i) => db.prepare('UPDATE clients SET region=? WHERE region=?').run(b, `\u0001${i}`));
      save(out);
    })();
    res.json(list());
  }));
  /** przydział kontrahentów: { name } albo wszystkie regiony; bez apply – sam podgląd */
  app.post('/api/areas/assign', auth, wrap((req, res) => {
    needAdmin(req.user);
    const b = req.body || {}; const users = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
    if (b.apply && b.name && b.ownerId) { // np. z okna „Nowe konto”: ustaw konto regionu i od razu przydziel
      const l = list(); const a = l.find((x) => x.name === b.name); if (!a) throw new HttpError(400, 'Nie ma takiego regionu');
      if (!users.has(Number(b.ownerId))) throw new HttpError(400, 'Nie ma takiego użytkownika');
      a.ownerId = Number(b.ownerId); save(l.map(({ name, color, ownerId }) => ({ name, color, ownerId })));
    }
    const rows = list().filter((a) => !b.name || a.name === b.name).map((a) => ({ name: a.name, count: a.count, owner: users.get(a.ownerId) || '',
      change: a.ownerId ? db.prepare('SELECT COUNT(*) n FROM clients WHERE region=? AND owner_id<>?').get(a.name, a.ownerId).n : 0 }));
    let done = 0; if (b.apply) db.transaction(() => { for (const r of rows) done += assign(r.name); })();
    res.json({ rows, change: rows.reduce((s, r) => s + r.change, 0), done });
  }));

  /* ---------- Położenie z kodu pocztowego / miejscowości ---------- */
  let P = null;
  function postal() {
    if (P) return P;
    try { P = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'postal-pl.json.gz')))); } catch (e) { console.error('postal-pl', e.message); P = { v: [], c: {}, t: {} }; }
    return P;
  }
  /** { lat, lng, voiv } albo null; tylko Polska */
  function approx(c) {
    if ((c.country || 'PL') !== 'PL') return null;
    const pc = /^\s*(\d{2})-?(\d{3})\s*$/.exec(c.postal || ''); if (!pc) return null;
    const p = postal(); const code = pc[1] + pc[2];
    const hit = p.t[pc[1] + fold(c.city)] || p.c[code] || p.c[Object.keys(p.c).find((k) => k.startsWith(code.slice(0, 4)))];
    return hit ? { lat: hit[0], lng: hit[1], voiv: p.v[hit[2]] || '' } : null;
  }
  return { list, clean, resolve, ownerOf, assign, approx };
};
