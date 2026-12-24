'use strict';
/**
 * RTM CRM – serwer
 * Klienci | Notatka | Checklista | Kalendarz (+ przypomnienia push) | Załączniki
 * Konta użytkowników i udostępnianie swojego CRM-a (podgląd / edycja).
 */
const path = require('path');
const fs = require('fs');

// Wczytaj ustawienia z pliku .env (jeśli istnieje), bez nadpisywania zmiennych systemowych
try {
  fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  });
} catch { /* brak pliku .env */ }
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const webpush = require('web-push');
const Database = require('better-sqlite3');

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 25);
const SESSION_DAYS = 30;
const COOKIE = 'crm_session';

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/* ----------------------------- Baza danych ----------------------------- */
const db = new Database(path.join(DATA_DIR, 'crm.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS shares (
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('view','edit')),
  PRIMARY KEY (owner_id, user_id)
);
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS checklist_items (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  remind_at INTEGER NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  sent INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  owner_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clients_owner ON clients(owner_id);
CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(sent, remind_at);
`);

// Migracja: dane kontaktowe klienta
const CLIENT_FIELDS = ['company', 'phone', 'email', 'address', 'status'];
{
  const cols = db.prepare('PRAGMA table_info(clients)').all().map((c) => c.name);
  const icols = db.prepare('PRAGMA table_info(checklist_items)').all().map((c) => c.name);
  if (!icols.includes('color')) db.exec("ALTER TABLE checklist_items ADD COLUMN color TEXT NOT NULL DEFAULT ''");
  CLIENT_FIELDS.forEach((f) => { if (!cols.includes(f)) db.exec(`ALTER TABLE clients ADD COLUMN ${f} TEXT NOT NULL DEFAULT ''`); });
  // załącznik przypięty do notatki / zadania / celu klienta (ref_type: note | task | goal)
  const acols = db.prepare('PRAGMA table_info(attachments)').all().map((c) => c.name);
  if (!acols.includes('ref_type')) db.exec('ALTER TABLE attachments ADD COLUMN ref_type TEXT; ALTER TABLE attachments ADD COLUMN ref_id INTEGER');
}

/* Ustawienia CRM-a (moduły i nazwy kolumn) */
const DEFAULT_SETTINGS = {
  modules: { note: true, checklist: true, calendar: true, attachments: true, contact: true },
  labels: { clients: 'Klienci', note: 'Notatka', checklist: 'Checklista', calendar: 'Kalendarz' },
  statuses: ['Potencjalny', 'Aktywny', 'Wstrzymany', 'Zakończony'],
  colors: { red: 'Ważne', orange: 'Pilne', yellow: 'Do sprawdzenia', green: 'Na dobrej drodze', blue: 'Info', purple: 'Prywatne' },
};
const COLORS = Object.keys(DEFAULT_SETTINGS.colors);
function getSettings(ownerId) {
  const row = db.prepare('SELECT json FROM settings WHERE owner_id=?').get(ownerId);
  const s = row ? JSON.parse(row.json) : {};
  return {
    modules: { ...DEFAULT_SETTINGS.modules, ...(s.modules || {}) },
    labels: { ...DEFAULT_SETTINGS.labels, ...(s.labels || {}) },
    statuses: Array.isArray(s.statuses) && s.statuses.length ? s.statuses : DEFAULT_SETTINGS.statuses,
    colors: { ...DEFAULT_SETTINGS.colors, ...(s.colors || {}) },
  };
}

/* ---------------------------- Klucze VAPID ----------------------------- */
const vapidFile = path.join(DATA_DIR, 'vapid.json');
let vapid;
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  vapid = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
} else if (fs.existsSync(vapidFile)) {
  vapid = JSON.parse(fs.readFileSync(vapidFile, 'utf8'));
} else {
  vapid = webpush.generateVAPIDKeys();
  fs.writeFileSync(vapidFile, JSON.stringify(vapid, null, 2), { mode: 0o600 });
}
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', vapid.publicKey, vapid.privateKey);

/* ------------------------------ Pomocnicze ----------------------------- */
const now = () => Date.now();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const str = (v, max = 10000) => (typeof v === 'string' ? v.slice(0, max) : '');
const LOGIN_RE = /^[A-Za-z0-9._-]{3,40}$/;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const wrap = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) { next(e); }
};

function publicUser(u) {
  return u && { id: u.id, login: u.login, name: u.name, isAdmin: !!u.is_admin || u.role === 'admin', role: u.is_admin ? 'admin' : (u.role || 'sales') };
}

function createSession(res, req, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = now() + SESSION_DAYS * 864e5;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at, last_seen, ip, ua) VALUES (?,?,?,?,?,?,?)')
    .run(sha256(token), userId, expires, now(), now(), req.ip || '', String(req.get('user-agent') || '').slice(0, 300));
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: SESSION_DAYS * 864e5, path: '/',
  });
  return sha256(token);
}

/** Rola zalogowanego użytkownika w CRM-ie właściciela: owner | edit | view | null */
function roleIn(userId, ownerId) {
  if (userId === ownerId) return 'owner';
  const s = db.prepare('SELECT role FROM shares WHERE owner_id=? AND user_id=?').get(ownerId, userId);
  return s ? s.role : null;
}
function requireRole(req, ownerId, needEdit) {
  if (req.user && (req.user.is_admin || req.user.role === 'admin')) return 'owner';
  const role = roleIn(req.user.id, ownerId);
  if (!role) throw new HttpError(404, 'Nie znaleziono');
  if (needEdit && role === 'view') throw new HttpError(403, 'Masz dostęp tylko do podglądu');
  return role;
}
function clientOr404(id) {
  const c = db.prepare('SELECT * FROM clients WHERE id=?').get(Number(id));
  if (!c) throw new HttpError(404, 'Nie znaleziono klienta');
  return c;
}
function touchClient(clientId) {
  db.prepare('UPDATE clients SET updated_at=? WHERE id=?').run(now(), clientId);
}
/** Pobiera rekord podrzędny (checklista/przypomnienie/załącznik) i sprawdza uprawnienia */
function childOr404(table, id, req, needEdit) {
  const row = db.prepare(`SELECT t.*, c.owner_id, c.bok_id, c.stage FROM ${table} t JOIN clients c ON c.id=t.client_id WHERE t.id=?`).get(Number(id));
  if (!row) throw new HttpError(404, 'Nie znaleziono');
  core.guardClient(req.user, { id: row.client_id, owner_id: row.owner_id, bok_id: row.bok_id, stage: row.stage }, needEdit);
  return row;
}

/* -------------------------------- Aplikacja ---------------------------- */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
// kompresja plików strony i odpowiedzi API (ok. 3× mniej danych); strumieni na żywo (czat, Kris) nie wolno buforować
const compression = require('compression');
app.use(compression({ filter: (req, res) => !/event-stream/i.test(String(res.getHeader('Content-Type') || '')) && compression.filter(req, res) }));
app.use(express.json({ limit: '1mb' }));

/* Każda akcja osoby z rolą BOK u klienta → powiadomienie push dla opiekuna klienta */
app.use('/api', (req, res, next) => {
  if (req.method === 'GET') return next();
  res.on('finish', () => {
    try {
      const u = req.user;
      if (!u || res.statusCode >= 400 || req.bokNotified || core.roleOf(u) !== 'bok') return;
      const b = req.body || {};
      const p = req.path; let m; let cid = null; let what = '';
      const one = (sql, id) => db.prepare(sql).get(Number(id));
      if ((m = p.match(/^\/clients\/(\d+)$/)) && req.method === 'PATCH') { cid = m[1]; what = b.stage === 'client' ? 'przeniósł(a) do klientów' : 'zmienił(a) dane klienta'; }
      else if ((m = p.match(/^\/clients\/(\d+)\/checklist$/))) { cid = m[1]; what = `dodał(a) zadanie: ${String(b.text || '').slice(0, 100)}`; }
      else if ((m = p.match(/^\/checklist\/(\d+)$/)) && req.method === 'PATCH') { const it = one('SELECT client_id, text FROM checklist_items WHERE id=?', m[1]); cid = it?.client_id; what = b.done === true ? `oznaczył(a) jako zrobione: ${it?.text || ''}` : `zmienił(a) zadanie: ${it?.text || ''}`; }
      else if ((m = p.match(/^\/clients\/(\d+)\/reminders$/))) { cid = m[1]; what = `dodał(a) przypomnienie: ${String(b.title || '').slice(0, 100)}`; }
      else if ((m = p.match(/^\/reminders\/(\d+)$/)) && req.method === 'PATCH') { const r = one('SELECT client_id, title FROM reminders WHERE id=?', m[1]); cid = r?.client_id; what = b.done === true ? `wykonał(a) przypomnienie: ${r?.title || ''}` : `zmienił(a) przypomnienie: ${r?.title || ''}`; }
      else if ((m = p.match(/^\/clients\/(\d+)\/attachments$/))) { cid = m[1]; what = 'dodał(a) załącznik'; }
      else if (/^\/ws\/\d+\/meetings$/.test(p) && b.clientId) { cid = b.clientId; what = `zaplanował(a) spotkanie: ${String(b.title || '').slice(0, 100)}`; }
      else if (p === '/events/done' || p === '/events/postpone') {
        const r = b.type === 'reminder' ? one('SELECT client_id, title AS t FROM reminders WHERE id=?', b.id) : b.src === 'client' ? one('SELECT client_id, text AS t FROM checklist_items WHERE id=?', b.id) : null;
        cid = r?.client_id; what = `${p === '/events/done' ? 'oznaczył(a) jako zrobione' : 'przesunął(ęła) termin'}: ${r?.t || ''}`;
      } else if ((m = p.match(/^\/lists\/(\d+)\/items$/))) { const l = one("SELECT client_id FROM lists WHERE id=? AND kind='goals'", m[1]); cid = l?.client_id; what = `dodał(a) cel: ${String(b.text || '').slice(0, 100)}`; }
      if (!cid) return;
      const c = core.clientById(cid);
      if (!c || !c.owner_id || c.owner_id === u.id) return;
      notifyUser(c.owner_id, { title: `🎧 BOK · ${c.name}`, body: `${u.name} ${what}`, url: `/?client=${c.id}`, tag: `bok-${c.id}-${Date.now()}` }).catch(() => {});
    } catch (e) { console.error('bok notify', e.message); }
  });
  next();
});
app.use(cookieParser());
// Panel centralny: żądania z kluczem HUB_KEY (sieć wewnętrzna) działają jako konto „Dyrektor”
const hubMw = require('./hub').early({ db, now });
app.use('/api', hubMw.flag);
let hubApi = null;
// Zabezpieczenia: nagłówki, CSRF, limity, 2FA, dziennik logowań, kopie bazy
const sec = require('./security')({ app, db, now, sha256, HttpError, wrap, notifyUser, DATA_DIR });

// Uwierzytelnianie
app.use((req, res, next) => {
  const token = req.cookies[COOKIE];
  if (token) {
    const th = sha256(token);
    const row = db.prepare(
      'SELECT u.*, s.last_seen AS s_last_seen FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?'
    ).get(th, now());
    if (row) {
      req.user = row;
      if (!row.s_last_seen || now() - row.s_last_seen > 5 * 60e3) db.prepare('UPDATE sessions SET last_seen=?, ip=? WHERE token_hash=?').run(now(), req.ip || '', th);
    }
  }
  next();
});
app.use(hubMw.user);
const auth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Zaloguj się' }));

/* ----- Wspólne konto (np. BOK): jedno logowanie, kilka osób („Kto pracuje?”) ----- */
{
  const ucols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!ucols.includes('parent_id')) db.exec('ALTER TABLE users ADD COLUMN parent_id INTEGER');
  const scols = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
  if (!scols.includes('account_id')) db.exec('ALTER TABLE sessions ADD COLUMN account_id INTEGER');
}
const membersOf = (accountId) => db.prepare('SELECT id, name, login, role FROM users WHERE parent_id=? ORDER BY name').all(accountId);
/** Informacja o wspólnym koncie dla bieżącej sesji */
function sharedAccountInfo(req) {
  const th = sha256(req.cookies[COOKIE] || '');
  const s = db.prepare('SELECT account_id FROM sessions WHERE token_hash=?').get(th);
  if (!s?.account_id) return null;
  const acc = db.prepare('SELECT id, name FROM users WHERE id=?').get(s.account_id);
  if (!acc) return null;
  const members = membersOf(acc.id);
  if (!members.length) return null;
  return { id: acc.id, name: acc.name, members: members.map((m) => ({ id: m.id, name: m.name })), choosing: req.user.id === acc.id };
}
app.post('/api/session/as', auth, wrap((req, res) => {
  const th = sha256(req.cookies[COOKIE] || '');
  const s = db.prepare('SELECT account_id FROM sessions WHERE token_hash=?').get(th);
  if (!s?.account_id) throw new HttpError(400, 'To nie jest wspólne konto');
  const id = Number(req.body?.userId);
  const ok = id === s.account_id || db.prepare('SELECT 1 FROM users WHERE id=? AND parent_id=?').get(id, s.account_id);
  if (!ok) throw new HttpError(403, 'Ta osoba nie należy do tego konta');
  db.prepare('UPDATE sessions SET user_id=? WHERE token_hash=?').run(id, th);
  res.json({ ok: true });
}));
/* Administrator: osoby na wspólnym koncie */
app.get('/api/users/:id/members', auth, (req, res, next) => (req.user.is_admin ? next() : res.status(403).json({ error: 'Tylko administrator' })), (req, res) => {
  res.json(membersOf(Number(req.params.id)));
});
app.post('/api/users/:id/members', auth, (req, res, next) => (req.user.is_admin ? next() : res.status(403).json({ error: 'Tylko administrator' })), wrap((req, res) => {
  const acc = db.prepare('SELECT * FROM users WHERE id=?').get(Number(req.params.id));
  if (!acc) throw new HttpError(404, 'Nie znaleziono konta');
  if (acc.parent_id) throw new HttpError(400, 'To konto samo jest osobą na innym koncie');
  if (acc.is_admin) throw new HttpError(400, 'Do konta administratora nie można dodawać osób');
  const b = req.body || {};
  if (b.userId) {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(Number(b.userId));
    if (!u || u.id === acc.id || u.is_admin) throw new HttpError(400, 'Nie można przypisać tego konta');
    if (membersOf(u.id).length) throw new HttpError(400, 'To konto ma własne osoby');
    db.prepare('UPDATE users SET parent_id=? WHERE id=?').run(acc.id, u.id);
    return res.json({ id: u.id });
  }
  const name = str(b.name, 100).trim();
  if (!name) throw new HttpError(400, 'Podaj imię i nazwisko osoby');
  const slug = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 20) || 'osoba';
  let login = `${acc.login}.${slug}`.slice(0, 40); let i = 2;
  while (db.prepare('SELECT 1 FROM users WHERE login=?').get(login)) login = `${acc.login}.${slug}${i++}`.slice(0, 40);
  // osoba loguje się przez wspólne konto – własne hasło jest losowe (administrator może je później ustawić)
  const r = db.prepare('INSERT INTO users (login,name,password_hash,is_admin,role,parent_id,created_at) VALUES (?,?,?,0,?,?,?)')
    .run(login, name, bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10), acc.role || 'bok', acc.id, now());
  res.json({ id: Number(r.lastInsertRowid), login });
}));
app.delete('/api/users/:id/members/:mid', auth, (req, res, next) => (req.user.is_admin ? next() : res.status(403).json({ error: 'Tylko administrator' })), wrap((req, res) => {
  db.prepare('UPDATE users SET parent_id=NULL WHERE id=? AND parent_id=?').run(Number(req.params.mid), Number(req.params.id));
  db.prepare('UPDATE sessions SET user_id=account_id WHERE user_id=? AND account_id=?').run(Number(req.params.mid), Number(req.params.id));
  res.json({ ok: true });
}));
sec.routes();
require('./backup')({ app, db, auth, wrap, HttpError, dataDir: DATA_DIR, dbName: 'crm.db', label: 'rtm-crm', isAdmin: (u) => !!u.is_admin });
const admin = (req, res, next) => (req.user && req.user.is_admin ? next() : res.status(403).json({ error: 'Tylko administrator' }));

// Prosty limit prób logowania (na IP)
const attempts = new Map();
function loginLimiter(req, res, next) {
  const key = req.ip;
  const a = attempts.get(key) || { n: 0, t: now() };
  if (now() - a.t > 15 * 60e3) { a.n = 0; a.t = now(); }
  if (a.n >= 30) return res.status(429).json({ error: 'Za dużo prób. Spróbuj za kilka minut.' });
  a.n++; attempts.set(key, a);
  next();
}

/* ----- Konto ----- */
app.get('/api/status', (req, res) => {
  const count = db.prepare('SELECT COUNT(*) n FROM users WHERE is_hub=0').get().n;
  const regOn = (() => { try { return JSON.parse(db.prepare("SELECT json FROM app_settings WHERE key='allow_register'").get()?.json ?? 'true'); } catch { return true; } })();
  res.json({ needsSetup: count === 0, allowRegister: regOn, user: publicUser(req.user), shared: req.user ? sharedAccountInfo(req) : null });
});

app.post('/api/setup', wrap((req, res) => {
  if (db.prepare('SELECT COUNT(*) n FROM users WHERE is_hub=0').get().n > 0) throw new HttpError(400, 'Konto administratora już istnieje');
  const { name, login, password } = req.body || {};
  if (!str(name).trim() || !LOGIN_RE.test(str(login).trim()) || str(password).length < 8)
    throw new HttpError(400, 'Podaj imię, login (3–40 znaków: litery, cyfry, . _ -) i hasło (min. 8 znaków)');
  const r = db.prepare('INSERT INTO users (login,name,password_hash,is_admin,created_at) VALUES (?,?,?,1,?)')
    .run(login.trim(), name.trim(), bcrypt.hashSync(password, 10), now());
  createSession(res, req, r.lastInsertRowid);
  sec.afterLogin(req, db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid));
  res.json({ ok: true });
}));

app.post('/api/login', loginLimiter, wrap((req, res) => {
  const { login, password, code } = req.body || {};
  const r = sec.checkLogin(req, str(login, 100), str(password, 200), str(code, 20));
  if (r.need2fa) return res.json({ need2fa: true });
  if (r.user.status === 'pending') throw new HttpError(403, 'Twoje konto czeka na zatwierdzenie przez administratora. Dostaniesz informację, gdy będzie aktywne.');
  attempts.delete(req.ip);
  const th = createSession(res, req, r.user.id);
  sec.afterLogin(req, r.user);
  // wspólne konto z osobami → zapamiętaj konto w sesji; CRM zapyta „Kto pracuje?”
  if (membersOf(r.user.id).length) db.prepare('UPDATE sessions SET account_id=? WHERE token_hash=?').run(r.user.id, th);
  res.json({ ok: true });
}));

/* ----- Prośba o założenie konta (ekran logowania) – konto aktywuje administrator ----- */
const regAttempts = new Map();
app.post('/api/register', wrap((req, res) => {
  const regOn = (() => { try { return JSON.parse(db.prepare("SELECT json FROM app_settings WHERE key='allow_register'").get()?.json ?? 'true'); } catch { return true; } })();
  if (!regOn) throw new HttpError(403, 'Zakładanie kont jest wyłączone – poproś administratora o konto');
  const key = req.ip; const a = regAttempts.get(key) || { n: 0, t: now() };
  if (now() - a.t > 3600e3) { a.n = 0; a.t = now(); }
  if (++a.n > 5) throw new HttpError(429, 'Za dużo prób – spróbuj za godzinę');
  regAttempts.set(key, a);
  const { name, login, password, email } = req.body || {};
  if (!str(name).trim() || !LOGIN_RE.test(str(login).trim()) || str(password).length < 8)
    throw new HttpError(400, 'Podaj imię i nazwisko, login (3–40 znaków: litery, cyfry, . _ -) i hasło (min. 8 znaków)');
  if (db.prepare('SELECT 1 FROM users WHERE login=?').get(login.trim())) throw new HttpError(400, 'Taki login już istnieje – wybierz inny');
  const r = db.prepare("INSERT INTO users (login,name,password_hash,is_admin,role,status,email,created_at) VALUES (?,?,?,0,'sales','pending',?,?)")
    .run(login.trim(), str(name, 100).trim(), bcrypt.hashSync(password, 10), str(email, 200).trim(), now());
  regAdmins().forEach((ad) => notifyUser(ad.id, {
    title: '👤 Prośba o nowe konto', body: `${str(name, 100).trim()} (${login.trim()}) chce założyć konto w CRM. Zatwierdź w Administracja → Użytkownicy.`, url: '/?section=__admin', tag: `reg-${r.lastInsertRowid}`,
  }).catch(() => {}));
  res.json({ ok: true });
}));

/* ---------- prośby o nowe konto: administratorzy CRM-u (bez kont technicznych panelu) + przypomnienia ---------- */
function regAdmins() { return db.prepare("SELECT id FROM users WHERE (is_admin=1 OR role='admin') AND status<>'pending' AND COALESCE(is_hub,0)=0").all(); }
app.get('/api/pending-users', auth, (req, res) => {
  if (!req.user.is_admin && req.user.role !== 'admin') return res.json([]);
  res.json(db.prepare("SELECT id, name, login, email, created_at FROM users WHERE status='pending' ORDER BY created_at").all()
    .map((u) => ({ id: u.id, name: u.name, login: u.login, email: u.email, createdAt: u.created_at })));
});
const REG_EVERY_H = Number(process.env.REG_REMIND_HOURS) || 3; // co ile godzin przypominać o czekającej prośbie
function regRemind() {
  const h = Number(new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  if (h < 8 || h >= 20) return; // bez przypomnień w nocy
  const list = db.prepare("SELECT id, name, login, created_at FROM users WHERE status='pending' AND created_at<? ORDER BY created_at").all(now() - REG_EVERY_H * 3600e3);
  if (!list.length) return;
  const last = Number(db.prepare("SELECT json FROM app_settings WHERE key='reg_reminded_at'").get()?.json || 0);
  if (now() - last < REG_EVERY_H * 3600e3) return;
  db.prepare("INSERT INTO app_settings (key,json) VALUES ('reg_reminded_at',?) ON CONFLICT(key) DO UPDATE SET json=excluded.json").run(String(now()));
  const who = list.slice(0, 3).map((u) => u.name).join(', ') + (list.length > 3 ? ` i ${list.length - 3} inne` : '');
  regAdmins().forEach((ad) => notifyUser(ad.id, {
    title: `⏳ Prośba o konto czeka (${list.length})`, body: `${who} – nadal czeka na zatwierdzenie. Kliknij, żeby zatwierdzić albo odrzucić.`, url: '/?section=__admin', tag: 'reg-remind',
  }).catch(() => {}));
}
setInterval(() => { try { regRemind(); } catch (e) { console.error('regRemind', e.message); } }, 10 * 60e3);

app.post('/api/logout', (req, res) => {
  const token = req.cookies[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha256(token));
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => {
  const shared = db.prepare(
    `SELECT s.owner_id AS ownerId, u.name AS ownerName, s.role FROM shares s JOIN users u ON u.id=s.owner_id WHERE s.user_id=? ORDER BY u.name`
  ).all(req.user.id);
  res.json({
    user: publicUser(req.user),
    workspaces: [{ ownerId: req.user.id, ownerName: req.user.name, role: 'owner' }, ...shared],
  });
});

app.post('/api/me/password', auth, wrap((req, res) => {
  const { current, password } = req.body || {};
  if (!bcrypt.compareSync(str(current), req.user.password_hash)) throw new HttpError(400, 'Obecne hasło jest nieprawidłowe');
  if (str(password).length < 8) throw new HttpError(400, 'Nowe hasło musi mieć min. 8 znaków');
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(password, 10), req.user.id);
  // po zmianie hasła wyloguj wszystkie inne urządzenia
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(req.user.id, sha256(req.cookies[COOKIE] || ''));
  res.json({ ok: true });
}));

/* ----- Użytkownicy (admin) ----- */
app.get('/api/users', auth, admin, (req, res) => {
  res.json(db.prepare("SELECT id,login,name,is_admin,role,created_at,totp_enabled,locked_until,perms,parent_id,status,email,hide_team,is_hub FROM users ORDER BY status='pending' DESC, name").all()
    .map((u) => { let p = null; try { p = JSON.parse(u.perms || 'null'); } catch { /* brak */ }
      return { ...publicUser(u), status: u.status, email: u.email, hideTeam: !!u.hide_team, hub: !!u.is_hub, parentId: u.parent_id || null, members: db.prepare('SELECT COUNT(*) n FROM users WHERE parent_id=?').get(u.id).n, createdAt: u.created_at, totp: !!u.totp_enabled, locked: u.locked_until > now(), custom: !!p, clientsScope: p?.clientsScope || '', clientsOf: p?.clientsOf || [] }; }));
});
app.post('/api/users', auth, admin, wrap((req, res) => {
  const { name, login, password } = req.body || {};
  const role = core.roleKeys().includes(req.body?.role) ? req.body.role : (req.body?.isAdmin ? 'admin' : 'sales');
  const isAdmin = role === 'admin';
  if (!str(name).trim() || !LOGIN_RE.test(str(login).trim()) || str(password).length < 8)
    throw new HttpError(400, 'Podaj imię, login (3–40 znaków: litery, cyfry, . _ -) i hasło (min. 8 znaków)');
  if (db.prepare('SELECT 1 FROM users WHERE login=?').get(login.trim())) throw new HttpError(400, 'Taki login już istnieje');
  const r = db.prepare('INSERT INTO users (login,name,password_hash,is_admin,role,created_at) VALUES (?,?,?,?,?,?)')
    .run(login.trim(), name.trim(), bcrypt.hashSync(password, 10), isAdmin ? 1 : 0, role, now());
  res.json({ id: r.lastInsertRowid });
}));
app.patch('/api/users/:id', auth, admin, wrap((req, res) => {
  const id = Number(req.params.id);
  if (db.prepare('SELECT is_hub FROM users WHERE id=?').get(id)?.is_hub) throw new HttpError(400, 'To konto techniczne Panelu centralnego – nie da się go zmienić ani usunąć');
  const b = req.body || {};
  if (b.status === 'active') {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    if (u && u.status === 'pending') {
      db.prepare("UPDATE users SET status='active' WHERE id=?").run(id);
      notifyUser(id, { title: '✅ Twoje konto w RTM CRM jest aktywne', body: 'Możesz się już zalogować.', url: '/', tag: 'account' }).catch(() => {});
    }
  }
  if (core.roleKeys().includes(b.role)) {
    if (id === req.user.id && b.role !== 'admin') throw new HttpError(400, 'Nie możesz odebrać sobie roli administratora');
    db.prepare('UPDATE users SET role=?, is_admin=? WHERE id=?').run(b.role, b.role === 'admin' ? 1 : 0, id);
  }
  if (typeof b.name === 'string' && b.name.trim()) db.prepare('UPDATE users SET name=? WHERE id=?').run(str(b.name, 100).trim(), id);
  if (typeof b.hideTeam === 'boolean') db.prepare('UPDATE users SET hide_team=? WHERE id=?').run(b.hideTeam ? 1 : 0, id);
  res.json({ ok: true });
}));
app.put('/api/admin/register', auth, admin, wrap((req, res) => {
  db.prepare("INSERT INTO app_settings (key,json) VALUES ('allow_register',?) ON CONFLICT(key) DO UPDATE SET json=excluded.json").run(JSON.stringify(req.body?.on !== false));
  res.json({ ok: true });
}));
app.post('/api/users/:id/password', auth, admin, wrap((req, res) => {
  const id = Number(req.params.id);
  if (db.prepare('SELECT is_hub FROM users WHERE id=?').get(id)?.is_hub) throw new HttpError(400, 'To konto techniczne Panelu centralnego – nie da się go zmienić ani usunąć');
  const { password } = req.body || {};
  if (str(password).length < 8) throw new HttpError(400, 'Hasło musi mieć min. 8 znaków');
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(password, 10), Number(req.params.id));
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(Number(req.params.id));
  res.json({ ok: true });
}));
app.delete('/api/users/:id', auth, admin, wrap((req, res) => {
  const id = Number(req.params.id);
  if (db.prepare('SELECT is_hub FROM users WHERE id=?').get(id)?.is_hub) throw new HttpError(400, 'To konto techniczne Panelu centralnego – nie da się go zmienić ani usunąć');
  if (id === req.user.id) throw new HttpError(400, 'Nie możesz usunąć samego siebie');
  // klienci firmy zostają: przechodzą do administratora, który usuwa konto
  db.prepare('UPDATE clients SET owner_id=? WHERE owner_id=?').run(req.user.id, id);
  db.prepare('UPDATE clients SET bok_id=NULL WHERE bok_id=?').run(id);
  db.prepare('UPDATE users SET parent_id=NULL WHERE parent_id=?').run(id);
  db.prepare("UPDATE lists SET owner_id=? WHERE owner_id=? AND kind IN ('goals','meeting')").run(req.user.id, id);
  db.prepare('DELETE FROM users WHERE id=?').run(id);
  res.json({ ok: true });
}));

/* ----- Udostępnianie mojego CRM-a ----- */
app.get('/api/shares', auth, (req, res) => {
  res.json(db.prepare(
    'SELECT u.id AS userId, u.name, u.login, s.role FROM shares s JOIN users u ON u.id=s.user_id WHERE s.owner_id=? ORDER BY u.name'
  ).all(req.user.id));
});
app.get('/api/users/lookup', auth, (req, res) => {
  // lista innych użytkowników (imię + login) do wyboru przy udostępnianiu
  res.json(db.prepare('SELECT id, name, login FROM users WHERE id<>? ORDER BY name').all(req.user.id));
});
app.post('/api/shares', auth, wrap((req, res) => {
  const { login, role } = req.body || {};
  if (!['view', 'edit'].includes(role)) throw new HttpError(400, 'Nieprawidłowa rola');
  const u = db.prepare('SELECT id FROM users WHERE login=?').get(str(login).trim());
  if (!u) throw new HttpError(404, 'Nie ma użytkownika z takim loginem – administrator musi go najpierw dodać');
  if (u.id === req.user.id) throw new HttpError(400, 'To Twoje własne konto');
  db.prepare('INSERT INTO shares (owner_id,user_id,role) VALUES (?,?,?) ON CONFLICT(owner_id,user_id) DO UPDATE SET role=excluded.role')
    .run(req.user.id, u.id, role);
  res.json({ ok: true });
}));
app.delete('/api/shares/:userId', auth, (req, res) => {
  db.prepare('DELETE FROM shares WHERE owner_id=? AND user_id=?').run(req.user.id, Number(req.params.userId));
  res.json({ ok: true });
});

/* ----- v2: firmowa baza klientów, role, pulpit, reklamacje, pliki ----- */
const core = require('./core')({ app, db, auth, wrap, HttpError, now, notifyUser, UPLOAD_DIR, MAX_UPLOAD_MB });

/* ----- Kalendarz Google + iCal ----- */
const gcal = require('./google')({ app, db, auth, wrap, HttpError, now });
const gsync = (id) => gcal.syncReminder(id).catch((e) => console.error('google sync', e.message));

/* ----- Import / eksport Excel ----- */
require('./excel')({ app, db, auth, wrap, HttpError, now, requireRole, getSettings, getCore: () => core });

/* ----- Listy: Do zrobienia, Cele klienta, Spotkania ----- */
const lists = require('./lists')({ app, db, auth, wrap, HttpError, now, requireRole, gcal, notifyUser, getCore: () => core, getHub: () => hubApi, getUpload: () => upload, UPLOAD_DIR, MAX_UPLOAD_MB });
core.lateMigrate();

require('./video')({ app, auth, wrap, HttpError, prefix: 'rtm', idPrefix: 'rtm-' });
require('./board')({ app, db, auth, wrap, HttpError, now, notifyUser, getCore: () => core, getHub: () => hubApi });
let projApi = null;
let routesApi = null;
hubApi = require('./hub')({ app, db, auth, wrap, HttpError, now, notifyUser, getCore: () => core, hubMw, getProj: () => projApi, getRoutes: () => routesApi, getLists: () => lists });
// konektor Claude: logowanie osoby z tego CRM-u na stronie panelu (connector.js)
require('./connector')({ app, db, sec, wrap, HttpError });
projApi = require('./projects')({ app, db, auth, wrap, HttpError, now, notifyUser, getUpload: () => upload.array('files', 10), UPLOAD_DIR, MAX_UPLOAD_MB });
require('./integrations')({ app, db, auth, wrap, HttpError, now, notifyUser, getCore: () => core });
routesApi = require('./routes')({ app, db, auth, wrap, HttpError, now, getCore: () => core });
core.areas = require('./areas')({ app, db, auth, wrap, HttpError, now, getCore: () => core });
core.regions = require('./regions')({ app, db, auth, wrap, HttpError, now, getCore: () => core });

/* ----- Dane CRM ----- */
app.get('/api/ws/:ownerId', auth, wrap((req, res) => {
  const ownerId = Number(req.params.ownerId);
  const role = requireRole(req, ownerId, false);
  const clients = db.prepare('SELECT id,name,note,company,phone,email,address,status,position,created_at,updated_at FROM clients WHERE owner_id=? ORDER BY position, id').all(ownerId);
  const ids = clients.map((c) => c.id);
  const byClient = (rows) => {
    const m = new Map(ids.map((id) => [id, []]));
    rows.forEach((r) => m.get(r.client_id) && m.get(r.client_id).push(r));
    return m;
  };
  const q = (sql) => db.prepare(sql).all(ownerId);
  const items = byClient(q('SELECT t.* FROM checklist_items t JOIN clients c ON c.id=t.client_id WHERE c.owner_id=? ORDER BY t.position, t.id'));
  const rems = byClient(q('SELECT t.id,t.client_id,t.title,t.remind_at,t.sent,t.created_by,u.name AS created_by_name FROM reminders t JOIN clients c ON c.id=t.client_id LEFT JOIN users u ON u.id=t.created_by WHERE c.owner_id=? ORDER BY t.remind_at'));
  const atts = byClient(q('SELECT t.id,t.client_id,t.filename,t.mime,t.size,t.created_at FROM attachments t JOIN clients c ON c.id=t.client_id WHERE c.owner_id=? ORDER BY t.id'));
  res.json({
    role,
    settings: getSettings(ownerId),
    lists: lists.loadLists(ownerId, req),
    clients: clients.map((c) => ({
      ...c,
      checklist: items.get(c.id).map((i) => ({ ...i, done: !!i.done })),
      reminders: rems.get(c.id).map((r) => ({ ...r, sent: !!r.sent })),
      attachments: atts.get(c.id),
    })),
  });
}));

app.put('/api/ws/:ownerId/settings', auth, wrap((req, res) => {
  const ownerId = Number(req.params.ownerId);
  if (requireRole(req, ownerId, true) !== 'owner') throw new HttpError(403, 'Ustawienia może zmieniać tylko właściciel');
  const b = req.body || {};
  const cur = getSettings(ownerId);
  const modules = {}; Object.keys(cur.modules).forEach((k) => { modules[k] = typeof b.modules?.[k] === 'boolean' ? b.modules[k] : cur.modules[k]; });
  const labels = {}; Object.keys(cur.labels).forEach((k) => { labels[k] = str(b.labels?.[k], 40).trim() || DEFAULT_SETTINGS.labels[k]; });
  const statuses = Array.isArray(b.statuses) ? b.statuses.map((x) => str(x, 40).trim()).filter(Boolean).slice(0, 20) : cur.statuses;
  const colors = {}; COLORS.forEach((k) => { colors[k] = str(b.colors?.[k], 40).trim() || cur.colors[k]; });
  const val = JSON.stringify({ modules, labels, statuses, colors });
  db.prepare('INSERT INTO settings (owner_id,json) VALUES (?,?) ON CONFLICT(owner_id) DO UPDATE SET json=excluded.json').run(ownerId, val);
  res.json(getSettings(ownerId));
}));

app.post('/api/ws/:ownerId/clients', auth, wrap((req, res) => {
  const ownerId = Number(req.params.ownerId);
  requireRole(req, ownerId, true);
  const name = str(req.body?.name, 200).trim();
  if (!name) throw new HttpError(400, 'Podaj nazwę klienta');
  const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM clients WHERE owner_id=?').get(ownerId).p;
  const r = db.prepare('INSERT INTO clients (owner_id,name,position,created_at,updated_at) VALUES (?,?,?,?,?)').run(ownerId, name, pos, now(), now());
  res.json({ id: r.lastInsertRowid });
}));

app.patch('/api/clients/:id', auth, wrap((req, res) => {
  const c = clientOr404(req.params.id);
  core.guardClient(req.user, c, true);
  const b = req.body || {};
  if (typeof b.name === 'string' && b.name.trim()) db.prepare('UPDATE clients SET name=? WHERE id=?').run(str(b.name, 200).trim(), c.id);
  if (typeof b.note === 'string') db.prepare('UPDATE clients SET note=? WHERE id=?').run(str(b.note, 100000), c.id);
  CLIENT_FIELDS.forEach((f) => {
    if (typeof b[f] === 'string') db.prepare(`UPDATE clients SET ${f}=? WHERE id=?`).run(str(b[f], 500), c.id);
  });
  if (typeof b.name === 'string') db.prepare('SELECT id FROM reminders WHERE client_id=? AND google_event_id IS NOT NULL').all(c.id).forEach((r) => gsync(r.id));
  if (Number.isFinite(b.position)) db.prepare('UPDATE clients SET position=? WHERE id=?').run(b.position, c.id);
  touchClient(c.id);
  res.json({ ok: true });
}));

app.delete('/api/clients/:id', auth, wrap((req, res) => {
  const c = clientOr404(req.params.id);
  core.guardClient(req.user, c, true);
  if (!core.feature(req.user, 'deleteClients')) throw new HttpError(403, 'Nie masz uprawnień do usuwania klientów');
  const files = db.prepare('SELECT stored_name FROM attachments WHERE client_id=?').all(c.id);
  db.prepare('SELECT * FROM reminders WHERE client_id=? AND google_event_id IS NOT NULL').all(c.id)
    .forEach((r) => gcal.deleteReminder(r).catch(() => {}));
  lists.deleteClientLists(c.id);
  db.prepare('DELETE FROM clients WHERE id=?').run(c.id);
  files.forEach((f) => fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {}));
  res.json({ ok: true });
}));

/* Operacje na wielu klientach naraz */
app.post('/api/clients/bulk', auth, wrap((req, res) => {
  const b = req.body || {};
  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Boolean))].slice(0, 5000);
  if (!ids.length) throw new HttpError(400, 'Zaznacz klientów');
  const act = b.action;
  const ok = []; let denied = 0;
  for (const id of ids) {
    const c = clientOr404(id);
    if (!core.canEditClient(req.user, c)) { denied++; continue; }
    ok.push(c);
  }
  const t = now();
  if (act === 'delete') {
    if (!core.feature(req.user, 'deleteClients')) throw new HttpError(403, 'Nie masz uprawnień do usuwania klientów');
    for (const c of ok) {
      const files = db.prepare('SELECT stored_name FROM attachments WHERE client_id=?').all(c.id);
      db.prepare('SELECT * FROM reminders WHERE client_id=? AND google_event_id IS NOT NULL').all(c.id).forEach((r) => gcal.deleteReminder(r).catch(() => {}));
      lists.deleteClientLists(c.id);
      db.prepare('DELETE FROM clients WHERE id=?').run(c.id);
      files.forEach((f) => fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {}));
    }
  } else if (act === 'owner' || act === 'bok') {
    if (!core.feature(req.user, 'changeOwner')) throw new HttpError(403, 'Nie możesz zmieniać opiekunów');
    const v = b.value ? Number(b.value) : null;
    if (act === 'owner' && !v) throw new HttpError(400, 'Wybierz opiekuna');
    if (v && !db.prepare('SELECT 1 FROM users WHERE id=?').get(v)) throw new HttpError(400, 'Nie ma takiego użytkownika');
    const st = db.prepare(`UPDATE clients SET ${act === 'owner' ? 'owner_id' : 'bok_id'}=?, updated_at=? WHERE id=?`);
    ok.forEach((c) => st.run(v, t, c.id));
  } else if (act === 'category') {
    const st = db.prepare('UPDATE clients SET category=?, updated_at=? WHERE id=?');
    ok.forEach((c) => st.run(String(b.value ?? '').slice(0, 30), t, c.id));
  } else if (act === 'area') { // region kontrahenta (REGION A…); konto regionu zostaje opiekunem
    const rg = core.areas.resolve(b.value); const ao = core.feature(req.user, 'changeOwner') ? core.areas.ownerOf(rg) : null;
    const st = db.prepare('UPDATE clients SET region=?, owner_id=COALESCE(?,owner_id), updated_at=? WHERE id=?');
    ok.forEach((c) => st.run(rg, ao, t, c.id));
  } else if (act === 'group' || act === 'status') {
    const st = db.prepare(`UPDATE clients SET ${act === 'group' ? 'group_key' : 'status'}=?, updated_at=? WHERE id=?`);
    ok.forEach((c) => st.run(str(String(b.value ?? ''), 60), t, c.id));
  } else if (act === 'stage') {
    const stg = b.value === 'lead' ? 'lead' : 'client';
    core.requireSection(req.user, stg === 'lead' ? 'leads' : 'clients', true);
    const st = db.prepare('UPDATE clients SET stage=?, updated_at=? WHERE id=?');
    ok.forEach((c) => st.run(stg, t, c.id));
  } else throw new HttpError(400, 'Nieznana operacja');
  res.json({ ok: true, done: ok.length, denied });
}));

/* Checklista */
app.post('/api/clients/:id/checklist', auth, wrap((req, res) => {
  const c = clientOr404(req.params.id);
  core.guardClient(req.user, c, true);
  const text = str(req.body?.text, 500).trim();
  if (!text) throw new HttpError(400, 'Podaj treść zadania');
  const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM checklist_items WHERE client_id=?').get(c.id).p;
  const color = COLORS.includes(req.body?.color) ? req.body.color : '';
  const r = db.prepare('INSERT INTO checklist_items (client_id,text,note,color,position,created_at) VALUES (?,?,?,?,?,?)')
    .run(c.id, text, str(req.body?.note, 5000), color, pos, now());
  core.applyTaskFields('checklist_items', Number(r.lastInsertRowid), req.body || {});
  core.notifyMentions(`${text} ${str(req.body?.note, 5000)}`, req.user, { where: `zadanie · ${c.name}`, url: `/?client=${c.id}`, tag: `task-m-${r.lastInsertRowid}` });
  touchClient(c.id);
  res.json({ id: r.lastInsertRowid });
}));
app.patch('/api/checklist/:id', auth, wrap((req, res) => {
  const it = childOr404('checklist_items', req.params.id, req, true);
  const b = req.body || {};
  if (typeof b.text === 'string' && b.text.trim()) db.prepare('UPDATE checklist_items SET text=? WHERE id=?').run(str(b.text, 500).trim(), it.id);
  if (typeof b.note === 'string') db.prepare('UPDATE checklist_items SET note=? WHERE id=?').run(str(b.note, 5000), it.id);
  if (typeof b.done === 'boolean') db.prepare('UPDATE checklist_items SET done=? WHERE id=?').run(b.done ? 1 : 0, it.id);
  if (typeof b.color === 'string' && (b.color === '' || COLORS.includes(b.color))) db.prepare('UPDATE checklist_items SET color=? WHERE id=?').run(b.color, it.id);
  core.applyTaskFields('checklist_items', it.id, b);
  touchClient(it.client_id);
  res.json({ ok: true });
}));
app.delete('/api/checklist/:id', auth, wrap((req, res) => {
  const it = childOr404('checklist_items', req.params.id, req, true);
  db.prepare('DELETE FROM checklist_items WHERE id=?').run(it.id);
  res.json({ ok: true });
}));

/* Przypomnienia (kalendarz) */
function parseWhen(v) {
  const t = typeof v === 'number' ? v : Date.parse(v);
  if (!Number.isFinite(t)) throw new HttpError(400, 'Nieprawidłowa data przypomnienia');
  return t;
}
app.post('/api/clients/:id/reminders', auth, wrap((req, res) => {
  const c = clientOr404(req.params.id);
  core.guardClient(req.user, c, true);
  const title = str(req.body?.title, 300).trim() || 'Przypomnienie';
  const at = parseWhen(req.body?.remindAt);
  const r = db.prepare('INSERT INTO reminders (client_id,title,remind_at,created_by,sent,created_at) VALUES (?,?,?,?,?,?)')
    .run(c.id, title, at, req.user.id, at <= now() ? 1 : 0, now());
  touchClient(c.id);
  gsync(r.lastInsertRowid);
  res.json({ id: r.lastInsertRowid });
}));
app.patch('/api/reminders/:id', auth, wrap((req, res) => {
  const r = childOr404('reminders', req.params.id, req, true);
  const b = req.body || {};
  if (typeof b.title === 'string' && b.title.trim()) db.prepare('UPDATE reminders SET title=? WHERE id=?').run(str(b.title, 300).trim(), r.id);
  if (typeof b.done === 'boolean') db.prepare('UPDATE reminders SET done=? WHERE id=?').run(b.done ? 1 : 0, r.id);
  if (b.remindAt !== undefined) {
    const at = parseWhen(b.remindAt);
    db.prepare('UPDATE reminders SET remind_at=?, sent=?, notified_overdue=0 WHERE id=?').run(at, at <= now() ? 1 : 0, r.id);
  }
  gsync(r.id);
  res.json({ ok: true });
}));
app.delete('/api/reminders/:id', auth, wrap((req, res) => {
  const r = childOr404('reminders', req.params.id, req, true);
  gcal.deleteReminder(r).catch((e) => console.error('google delete', e.message));
  db.prepare('DELETE FROM reminders WHERE id=?').run(r.id);
  res.json({ ok: true });
}));

/* Załączniki */
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex')),
  }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 10 },
  // pliki wykonywalne i skrypty są blokowane (ochrona przed złośliwym oprogramowaniem)
  fileFilter: (req, file, cb) => {
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8').toLowerCase();
    if (/\.(exe|com|bat|cmd|scr|pif|msi|msp|dll|cpl|jar|js|jse|vbs|vbe|wsf|wsh|ps1|psm1|hta|lnk|reg|sh|apk|app|dmg|iso|html?|svg|xhtml)$/.test(name)) {
      return cb(new Error(`Ten typ pliku jest zablokowany ze względów bezpieczeństwa: ${name.split('.').pop()}`));
    }
    cb(null, true);
  },
});
app.post('/api/clients/:id/attachments', auth, (req, res, next) => {
  try {
    const c = clientOr404(req.params.id);
    core.guardClient(req.user, c, false); // pełne uprawnienia sprawdzane niżej (notatkę może mieć autor bez prawa edycji klienta)
    req.client = c;
  } catch (e) { return next(e); }
  upload.array('files', 10)(req, res, (err) => {
    if (err) return next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? `Plik jest za duży (max ${MAX_UPLOAD_MB} MB)` : err.message));
    const drop = (e) => { (req.files || []).forEach((f) => fs.rm(path.join(UPLOAD_DIR, f.filename), { force: true }, () => {})); next(e); };
    // do czego przypiąć plik
    const refType = ['note', 'task', 'goal'].includes(req.body?.refType) ? req.body.refType : null;
    const refId = refType ? Number(req.body.refId) || 0 : null;
    try {
      if (refType === 'note') {
        const n = db.prepare('SELECT * FROM client_notes WHERE id=? AND client_id=?').get(refId, req.client.id);
        if (!n) throw new HttpError(404, 'Nie znaleziono notatki');
        if (n.author_id !== req.user.id && !core.isAdmin(req.user)) core.guardClient(req.user, req.client, true);
      } else {
        core.guardClient(req.user, req.client, true);
        if (refType === 'task' && !db.prepare('SELECT 1 FROM checklist_items WHERE id=? AND client_id=?').get(refId, req.client.id)) throw new HttpError(404, 'Nie znaleziono zadania');
        if (refType === 'goal' && !db.prepare("SELECT 1 FROM list_items i JOIN lists l ON l.id=i.list_id WHERE i.id=? AND l.kind='goals' AND l.client_id=?").get(refId, req.client.id)) throw new HttpError(404, 'Nie znaleziono celu');
      }
    } catch (e) { return drop(e); }
    const ins = db.prepare('INSERT INTO attachments (client_id,filename,stored_name,mime,size,uploaded_by,created_at,ref_type,ref_id) VALUES (?,?,?,?,?,?,?,?,?)');
    (req.files || []).forEach((f) => {
      // multer podaje nazwę w latin1 – konwersja na UTF-8 (polskie znaki)
      const name = Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 255);
      ins.run(req.client.id, name, f.filename, f.mimetype || 'application/octet-stream', f.size, req.user.id, now(), refType, refId);
    });
    touchClient(req.client.id);
    res.json({ ok: true, count: (req.files || []).length });
  });
});
const INLINE_TYPES = /^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/plain)$/;
app.get('/api/attachments/:id', auth, wrap((req, res) => {
  const a = childOr404('attachments', req.params.id, req, false);
  const file = path.join(UPLOAD_DIR, a.stored_name);
  if (!fs.existsSync(file)) throw new HttpError(404, 'Plik nie istnieje');
  const inline = req.query.download !== '1' && INLINE_TYPES.test(a.mime);
  res.setHeader('Content-Type', inline ? a.mime : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.filename)}`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  fs.createReadStream(file).pipe(res);
}));
app.get('/api/attachments/:id/preview', auth, wrap(async (req, res) => {
  res.json(await require('./preview').preview(UPLOAD_DIR, childOr404('attachments', req.params.id, req, false)));
}));
app.delete('/api/attachments/:id', auth, wrap((req, res) => {
  const a = childOr404('attachments', req.params.id, req, true);
  db.prepare('DELETE FROM attachments WHERE id=?').run(a.id);
  fs.rm(path.join(UPLOAD_DIR, a.stored_name), { force: true }, () => {});
  res.json({ ok: true });
}));

/* ----- Powiadomienia push ----- */
app.get('/api/push/key', (req, res) => res.json({ publicKey: vapid.publicKey }));
app.post('/api/push/subscribe', auth, wrap((req, res) => {
  const s = req.body || {};
  if (!s.endpoint || !s.keys?.p256dh || !s.keys?.auth) throw new HttpError(400, 'Nieprawidłowa subskrypcja');
  db.prepare(`INSERT INTO push_subscriptions (endpoint,user_id,p256dh,auth,created_at,ua) VALUES (?,?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, ua=excluded.ua`)
    .run(str(s.endpoint, 2000), req.user.id, str(s.keys.p256dh, 500), str(s.keys.auth, 500), now(), String(req.get('user-agent') || '').slice(0, 300));
  res.json({ ok: true });
}));
app.post('/api/push/unsubscribe', auth, (req, res) => {
  db.prepare('DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?').run(str(req.body?.endpoint, 2000), req.user.id);
  res.json({ ok: true });
});
app.post('/api/push/test', auth, wrap(async (req, res) => {
  const delay = Math.min(30, Math.max(0, Number(req.body?.delay) || 0));
  const send = () => notifyUser(req.user.id, { title: 'RTM CRM – test', body: 'Powiadomienia działają ✅', url: '/', tag: 'test' });
  if (delay) { setTimeout(send, delay * 1000); return res.json({ ok: true, scheduled: delay }); }
  res.json({ ok: true, devices: await send() });
}));
app.get('/api/push/status', auth, (req, res) => {
  const ua = (u) => sec.deviceName(u);
  const cur = String(req.query.endpoint || '');
  res.json(db.prepare('SELECT endpoint, ua, created_at, last_ok_at, last_error FROM push_subscriptions WHERE user_id=? ORDER BY created_at DESC').all(req.user.id)
    .map((s) => ({ device: ua(s.ua), current: s.endpoint === cur, createdAt: s.created_at, lastOkAt: s.last_ok_at, lastError: s.last_error })));
});

// Diagnostyka subskrypcji push (kiedy ostatnio doszło / jaki błąd)
{
  const pc = db.prepare('PRAGMA table_info(push_subscriptions)').all().map((c) => c.name);
  if (!pc.includes('ua')) db.exec("ALTER TABLE push_subscriptions ADD COLUMN ua TEXT NOT NULL DEFAULT ''");
  if (!pc.includes('last_ok_at')) db.exec('ALTER TABLE push_subscriptions ADD COLUMN last_ok_at INTEGER');
  if (!pc.includes('last_error')) db.exec("ALTER TABLE push_subscriptions ADD COLUMN last_error TEXT NOT NULL DEFAULT ''");
}
let sseNotify = null; // ustawiane przez moduł czatu: wysyła powiadomienie do otwartych okien CRM
async function notifyUser(userId, payload, _fan = true) {
  // konto Panelu centralnego: powiadomienie trafia do skrzynki, z której odbiera je panel (czat panel czyta osobno)
  const hu = db.prepare('SELECT is_hub FROM users WHERE id=?').get(userId);
  if (hu?.is_hub) {
    if (!/^chat/.test(payload.tag || '')) db.prepare('INSERT INTO hub_inbox (user_id,title,body,url,at) VALUES (?,?,?,?,?)').run(userId, String(payload.title || '').slice(0, 200), String(payload.body || '').slice(0, 500), String(payload.url || '').slice(0, 300), now());
    return 0;
  }
  // konto wspólne (np. BOK): powiadomienie trafia też do każdej osoby pracującej na tym koncie
  if (_fan) {
    const mem = db.prepare('SELECT id FROM users WHERE parent_id=?').all(userId).map((x) => x.id);
    if (mem.length) { const n = await Promise.all([notifyUser(userId, payload, false), ...mem.map((m) => notifyUser(m, payload, false))]); return n.reduce((a, b) => a + b, 0); }
  }
  // 1) do otwartych okien CRM (baner w aplikacji + zapasowe powiadomienie systemowe); czat ma własne dymki w aplikacji
  if (!payload.noBanner) { try { sseNotify?.(userId, payload); } catch { /* ignoruj */ } }
  // 2) push na wszystkie urządzenia użytkownika
  const subs = db.prepare('SELECT * FROM push_subscriptions WHERE user_id=?').all(userId);
  let ok = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 * 24, urgency: 'high' });
      db.prepare("UPDATE push_subscriptions SET last_ok_at=?, last_error='' WHERE endpoint=?").run(now(), s.endpoint);
      ok++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').run(s.endpoint);
      else {
        db.prepare('UPDATE push_subscriptions SET last_error=? WHERE endpoint=?').run(String(e.statusCode || e.message).slice(0, 200), s.endpoint);
        console.error('push error', e.statusCode || e.message);
      }
    }
  }));
  return ok;
}

// Harmonogram: co 20 s wysyła przypomnienia, których czas minął
let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const due = db.prepare(
      `SELECT r.*, c.name AS client_name, c.owner_id, c.bok_id FROM reminders r JOIN clients c ON c.id=r.client_id WHERE r.sent=0 AND r.remind_at<=?`
    ).all(now());
    for (const r of due) {
      db.prepare('UPDATE reminders SET sent=1 WHERE id=?').run(r.id);
      const target = core.reminderTarget(r); // tylko osoba, do której przypomnienie jest przypisane
      await notifyUser(target, {
        title: `⏰ ${r.client_name}`,
        body: r.title,
        url: `/?ws=${r.owner_id}&client=${r.client_id}`,
        tag: `reminder-${r.id}`,
      });
    }
    db.prepare('DELETE FROM sessions WHERE expires_at<?').run(now());
  } catch (e) {
    console.error('scheduler', e);
  } finally {
    ticking = false;
  }
}
setInterval(tick, 20e3);

/* ----- Czat i status online ----- */
// e-mail do klienta z karty klienta (SMTP)
require('./email')({ app, db, auth, wrap, HttpError, now, upload, UPLOAD_DIR, DATA_DIR, getCore: () => core });
require('./news')({ app, db, auth, wrap, HttpError, now, isAdmin: (u) => core.isAdmin(u) });
require('./mail')({ app, db, auth, wrap, HttpError, now, notifyUser, upload, UPLOAD_DIR });
// Asystent AI „Kris” w oknie czatu (mózg w Panelu centralnym, poziomy dostępu ustawia administrator) – kris.js
const KRIS = require('./kris')({ app, db, auth, wrap, HttpError, isAdmin: (u) => core.isAdmin(u) });
sseNotify = require('./chat')({ app, db, auth, wrap, HttpError, now, notifyUser, upload, UPLOAD_DIR, MAX_UPLOAD_MB }).notifyOpen;

/* ----- Frontend (PWA) ----- */
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, p) => {
    if (p.endsWith('sw.js') || p.endsWith('.html') || p.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
  },
}));
// publiczne strony (bez logowania) – wymagane m.in. przez Google przy połączeniu z Kalendarzem
app.get(['/polityka-prywatnosci', '/privacy'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'legal', 'polityka-prywatnosci.html')));
app.get(['/o-aplikacji', '/about'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'legal', 'o-aplikacji.html')));
app.get(['/warunki', '/terms'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'legal', 'warunki.html')));
app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// Obsługa błędów
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Błąd serwera' : err.message });
});

const server = app.listen(PORT, () => console.log(`RTM CRM działa na http://localhost:${PORT}`));
// rozpoznawanie mowy asystenta (WebSocket /api/kris/stt-ws) – pozostałe połączenia „upgrade” są zamykane
server.on('upgrade', (req, socket, head) => { if (!KRIS.upgrade(req, socket, head)) socket.destroy(); });
