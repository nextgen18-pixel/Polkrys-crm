'use strict';
/**
 * Konektor Claude (claude.ai / aplikacja Claude) – logowanie osoby z tego CRM-u.
 *
 *  Serwer konektora działa w Panelu centralnym (mcp.js, oauth.js). Gdy handlowiec łączy Claude ze swoim kontem,
 *  na stronie logowania panelu wpisuje login i hasło z TEGO CRM-u (i kod 2FA, jeśli ma włączone). Panel sprawdza je tutaj,
 *  po sieci wewnętrznej z kluczem X-Hub-Key – hasło nie jest nigdzie zapisywane, obowiązują zwykłe blokady po błędnych
 *  próbach, 2FA i powiadomienie o logowaniu z nowego urządzenia.
 *
 *  Dostęp ma tylko osoba z poziomem asystenta Kris „Podstawowy” albo „Rozszerzony” (okno Krisa → ☰ → Dostęp).
 *  Każde późniejsze żądanie konektora idzie jako ta osoba (X-Kris-As, hub.js) – CRM za każdym razem sprawdza jej poziom,
 *  więc ustawienie „Brak” od razu odcina konektor.
 *
 *  POST /api/hub/connector-login   { login, password, code?, ip?, ua? } → { user } | { need2fa: true }
 *  GET  /api/hub/connector-user/:id                                   → { user }  (czy konto nadal ma dostęp)
 */
const LEVELS = ['none', 'basic', 'full'];
function krisLevel(u) {
  if (!u) return 'none';
  if (LEVELS.includes(u.kris_level)) return u.kris_level;
  return u.is_admin || u.role === 'admin' ? 'full' : 'none';
}

module.exports = function connector({ app, db, sec, wrap, HttpError }) {
  const needHub = (req, res, next) => (req.hub ? next() : res.status(403).json({ error: 'Tylko dla panelu centralnego' }));
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const shape = (u) => ({ id: u.id, login: u.login, name: u.name, level: krisLevel(u), isAdmin: !!(u.is_admin || u.role === 'admin') });
  const check = (u) => {
    if (!u || u.is_hub) throw new HttpError(404, 'Nie ma takiego konta');
    if (u.status === 'pending') throw new HttpError(403, 'Konto czeka na zatwierdzenie przez administratora CRM-u');
    if (krisLevel(u) === 'none') throw new HttpError(403, 'To konto nie ma dostępu do asystenta. Administrator CRM-u ustawia go w oknie Krisa → ☰ → „Dostęp do asystenta” (Podstawowy albo Rozszerzony).');
    return shape(u);
  };

  app.post('/api/hub/connector-login', needHub, wrap((req, res) => {
    const b = req.body || {};
    const ip = /^[0-9a-f.:]{3,45}$/i.test(String(b.ip || '')) ? String(b.ip) : req.ip;
    const ua = `${str(b.ua, 250)} (Claude – konektor)`;
    // zapytanie „jak od tej osoby”: blokady po adresie IP, dziennik logowań i powiadomienie o nowym urządzeniu
    const fake = { ip, get: (h) => (String(h).toLowerCase() === 'user-agent' ? ua : undefined), headers: { 'user-agent': ua } };
    const r = sec.checkLogin(fake, str(b.login, 100), str(b.password, 200), str(b.code, 20));
    if (r.need2fa) return res.json({ need2fa: true });
    const user = check(r.user);
    try { sec.afterLogin(fake, r.user); } catch (e) { console.error('konektor: dziennik logowania', e.message); }
    res.json({ user });
  }));

  app.get('/api/hub/connector-user/:id', needHub, wrap((req, res) => {
    const u = /^\d{1,9}$/.test(req.params.id) ? db.prepare('SELECT * FROM users WHERE id=?').get(Number(req.params.id)) : null;
    res.json({ user: check(u) });
  }));
};
