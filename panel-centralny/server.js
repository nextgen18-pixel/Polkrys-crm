'use strict';
/**
 * Panel centralny dyrektora sprzedaży – Polkrys CRM + RTM CRM.
 * Własne logowanie, własne dane (tablica prywatna, prywatni klienci, projekty, cele, wizyty, pliki),
 * a dane z obu CRM-ów pobiera przez wewnętrzną sieć Dockera kluczem HUB_KEY (moduł hub.js w CRM).
 */
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { AsyncLocalStorage } = require('async_hooks');
const ALS = new AsyncLocalStorage(); // zalogowana osoba panelu w trakcie obsługi żądania

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const COOKIE = 'panel_sid';
const SESSION_DAYS = 30;
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || 50;
const RTM_OFF = 100000; // id handlowca RTM w panelu = 100000 + id w RTM CRM

const CO = {
  pk: { name: 'Polkrys', url: (process.env.POLKRYS_URL || 'http://polkrys-crm-crm-1:3000').replace(/\/$/, ''), pub: (process.env.POLKRYS_PUBLIC || '').replace(/\/$/, ''), key: process.env.POLKRYS_KEY || '' },
  rtm: { name: 'RTM', url: (process.env.RTM_URL || 'http://rtm-crm:3000').replace(/\/$/, ''), pub: (process.env.RTM_PUBLIC || '').replace(/\/$/, ''), key: process.env.RTM_KEY || '' },
};

/* ======================= baza ======================= */
const db = new Database(path.join(DATA_DIR, 'panel.db'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, login TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS store (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notif (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, co TEXT, rep INTEGER, task INTEGER, kind TEXT, txt TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, filename TEXT NOT NULL, stored_name TEXT NOT NULL, mime TEXT, size INTEGER, description TEXT DEFAULT '', folder TEXT DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS logins (ip TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS notif_seen (user_id INTEGER PRIMARY KEY, last_id INTEGER NOT NULL DEFAULT 0);
`);
// konta panelu: admin (zakłada konta), full (pełny dostęp), view (tylko podgląd)
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'role')) {
  db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'full'; ALTER TABLE users ADD COLUMN title TEXT NOT NULL DEFAULT ''");
  db.prepare("UPDATE users SET role='admin' WHERE id=(SELECT MIN(id) FROM users)").run();
}
// rodzaj konta (kto to jest) – niezależnie od uprawnień; przyda się do rozróżniania widoków i raportów
if (!db.prepare('PRAGMA table_info(notif)').all().some((c) => c.name === 'for_user')) db.exec('ALTER TABLE notif ADD COLUMN for_user INTEGER');
db.exec('CREATE TABLE IF NOT EXISTS inbox_seen (user_id INTEGER NOT NULL, co TEXT NOT NULL, last_id INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, co))');
// pliki: właściciel (NULL = wspólne pliki panelu, np. pliki etapów projektów) + udostępnienia między osobami panelu
if (!db.prepare('PRAGMA table_info(files)').all().some((c) => c.name === 'owner_id')) {
  db.exec("ALTER TABLE files ADD COLUMN owner_id INTEGER; ALTER TABLE files ADD COLUMN origin TEXT NOT NULL DEFAULT ''");
  // dotychczasowe „Moje pliki (panel)” należą do konta głównego; pliki etapów projektów zostają wspólne
  db.prepare("UPDATE files SET owner_id=(SELECT MIN(id) FROM users) WHERE folder NOT LIKE 'Projekty/%'").run();
}
db.exec(`CREATE TABLE IF NOT EXISTS file_shares (file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, shared_by INTEGER,
  shared_at INTEGER NOT NULL, seen_at INTEGER, hidden INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (file_id, user_id))`);
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'kind')) db.exec("ALTER TABLE users ADD COLUMN kind TEXT NOT NULL DEFAULT 'dyrektor'");
const KINDS = { dyrektor: 'Dyrektor sprzedaży', prezes: 'Prezes', zarzad: 'Członek zarządu', inne: 'Inne' };
const ROLES = { admin: 'Administrator panelu', full: 'Pełny dostęp', view: 'Tylko podgląd' };
/** główne konto panelu (pierwsze założone) – w CRM-ach to konto „dyrektor”, jego dane prywatne mają stare klucze */
const mainUser = () => db.prepare('SELECT id, login, name, role, title, kind FROM users ORDER BY id LIMIT 1').get();
const curUser = () => ALS.getStore() || mainUser();
const now = () => Date.now();
const str = (v, n = 500) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n);
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const wrap = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);

const STORE_KEYS = ['priv', 'mycl', 'proj', 'goals', 'my', 'tasks', 'board', 'chatg', 'prefs'];
// osobne dla każdej osoby: prywatne notatki, „Moi klienci”, moje wizyty, grupy czatu, ustawienia; reszta wspólna
const PER_USER = ['priv', 'mycl', 'my', 'chatg', 'prefs'];
const skey = (k) => { if (!PER_USER.includes(k)) return k; const u = ALS.getStore(); const m = mainUser(); return !u || !m || u.id === m.id ? k : `${k}@${u.id}`; };
const getStore = (k0, def = []) => { const k = skey(k0); const r = db.prepare('SELECT value FROM store WHERE key=?').get(k); try { return r ? JSON.parse(r.value) : def; } catch { return def; } };
const setStore = (k, v) => db.prepare('INSERT INTO store (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at').run(skey(k), JSON.stringify(v), now());
const nextId = (list) => Math.max(0, ...list.map((x) => Number(x.id) || 0)) + 1;

/* ======================= połączenie z CRM-ami ======================= */
const repId = (co, id) => (id == null ? null : co === 'rtm' ? RTM_OFF + Number(id) : Number(id));
const local = (rid) => (Number(rid) >= RTM_OFF ? { co: 'rtm', id: Number(rid) - RTM_OFF } : { co: 'pk', id: Number(rid) });

async function crm(co, method, p, body, opt = {}) {
  const c = CO[co];
  if (!c) throw new HttpError(400, 'Nieznana firma');
  if (!c.key) throw new HttpError(503, `${c.name} CRM: brak klucza HUB_KEY w .env panelu`);
  // w CRM-ie działa konto techniczne zalogowanej osoby (podpis jej imieniem i nazwiskiem); w tle – konto główne
  // konto „Tylko podgląd” czyta przez konto główne (bez zmiany jego imienia), czat ma zablokowany
  const me0 = curUser(); const m = mainUser(); const me = me0?.role === 'view' ? m : me0;
  const headers = { 'X-Hub-Key': c.key, 'X-Hub-As': !me || !m || me.id === m.id ? 'main' : String(me.id), ...(me?.name ? { 'X-Hub-Name': encodeURIComponent(me.name) } : {}), ...(opt.headers || {}) };
  let payload;
  if (opt.raw) payload = opt.raw;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let r;
  try {
    r = await fetch(`${c.url}/api/${p.replace(/^\//, '')}`, { method, headers, body: payload, signal: AbortSignal.timeout(opt.timeout || 20000) });
  } catch (e) {
    throw new HttpError(502, `${c.name} CRM nie odpowiada (${e.name === 'TimeoutError' ? 'przekroczony czas' : e.cause?.code || e.message})`);
  }
  if (opt.stream) return r;
  const txt = await r.text();
  let j; try { j = txt ? JSON.parse(txt) : {}; } catch { j = { error: txt.slice(0, 200) }; }
  if (!r.ok) throw new HttpError(r.status === 401 || r.status === 403 ? 502 : r.status, j.error || `${c.name} CRM: błąd ${r.status}`);
  return j;
}

const SNAP_TTL = 30e3;
const snaps = { pk: { at: 0, data: null, err: null, p: null }, rtm: { at: 0, data: null, err: null, p: null } };
function getSnap(co, force) {
  const s = snaps[co];
  if (!force && s.data && now() - s.at < SNAP_TTL) return Promise.resolve(s);
  if (s.p) return s.p;
  s.p = crm(co, 'GET', 'hub/snapshot').then((d) => { s.data = d; s.err = null; s.at = now(); try { diff(co, d); } catch (e) { console.error('diff', e); } return s; })
    .catch((e) => { s.err = e.message; s.at = now(); return s; })
    .finally(() => { s.p = null; });
  return s.p;
}
const invalidate = (co) => { if (co) snaps[co].at = 0; else { snaps.pk.at = 0; snaps.rtm.at = 0; } };

/** handlowiec = rola „handlowiec” albo administrator, który też sprzedaje (ma klientów/spotkania) i nie jest ukryty w Zespole – tak samo jak w interfejsie */
function isSeller(s, u) {
  if (u.hub || u.status === 'pending' || u.status === 'blocked') return false;
  if (u.role === 'sales') return true;
  return u.role === 'admin' && !u.hideTeam && ((s.owners || []).includes(u.id) || s.clients.some((c) => c.ownerId === u.id) || s.events.some((e) => e.type === 'meeting' && e.ownerId === u.id));
}
/* ---------- powiadomienia dla dyrektora: różnice między kolejnymi odczytami ---------- */
const addNotif = (o) => db.prepare('INSERT INTO notif (at,co,rep,task,kind,txt) VALUES (?,?,?,?,?,?)').run(o.at || now(), o.co || null, o.rep ?? null, o.task ?? null, o.kind || '', o.txt);
const fem = (name) => /a$/i.test(String(name || '').split(' ')[0]) && !/^(kuba|barnaba|bonawentura)$/i.test(String(name || '').split(' ')[0]);
const vb = (name, m, f) => (fem(name) ? f : m);
function diff(co, s) {
  const key = `seen_${co}`;
  const prev = getStore(key, null);
  const cur = { items: {}, req: {}, acks: {}, done: {} };
  s.tasks.forEach((t) => t.items.forEach((i) => { if (i.doneAt) cur.items[i.id] = 1; }));
  s.requests.forEach((q) => { cur.req[q.id] = q.status; });
  s.board.forEach((n) => { cur.acks[n.id] = n.acks.map((a) => a.userId); if (n.done) cur.done[n.id] = 1; });
  setStore(key, cur);
  if (!prev) return;
  const users = new Map(s.users.map((u) => [u.id, u]));
  const nm = (id) => users.get(id)?.name || 'Ktoś';
  const ptasks = getStore('tasks');
  const pboard = getStore('board');
  for (const t of s.tasks) {
    if (t.cancelled) continue;
    const pt = ptasks.find((x) => x.map && x.map[repId(co, t.userId)] === t.id);
    const fresh = t.items.filter((i) => i.doneAt && !prev.items[i.id]);
    if (!fresh.length) continue;
    const n = t.items.length; const dn = t.items.filter((i) => i.doneAt).length;
    const who = nm(t.userId);
    if (dn === n) addNotif({ co, rep: repId(co, t.userId), task: pt?.id, kind: 'task', txt: `${vb(who, 'wykonał', 'wykonała')} całe zadanie „${t.title}”` });
    else if (!pt || pt.not !== 'end') fresh.forEach((i) => addNotif({ co, rep: repId(co, t.userId), task: pt?.id, kind: 'task', txt: `${vb(who, 'odhaczył', 'odhaczyła')} punkt ${t.items.findIndex((x) => x.id === i.id) + 1}/${n}: „${i.text}”` }));
  }
  for (const q of s.requests) {
    const was = prev.req[q.id];
    if (!was || was === q.status) continue;
    const who = nm(q.userId);
    const txt = q.status === 'accepted' ? `${vb(who, 'zaakceptował', 'zaakceptowała')} termin ${q.finDay ? q.finDay.split('-').reverse().slice(0, 2).join('.') : ''} ${q.finTime || ''}`.trim()
      : q.status === 'counter' ? `${vb(who, 'zaproponował', 'zaproponowała')} inny termin: ${q.finDay ? q.finDay.split('-').reverse().slice(0, 2).join('.') : ''} ${q.finTime || ''}${q.msg ? ` („${q.msg}”)` : ''}`
      : q.status === 'declined' ? `${vb(who, 'odrzucił', 'odrzuciła')} prośbę o termin${q.msg ? `: „${q.msg}”` : ''}` : '';
    if (txt) addNotif({ co, rep: repId(co, q.userId), kind: 'req', txt });
  }
  for (const n of s.board) {
    if (!n.ackRequired) continue;
    const before = prev.acks[n.id] || [];
    const pn = pboard.find((b) => b.ids && b.ids[co] === n.id);
    n.acks.filter((a) => !before.includes(a.userId)).forEach((a) => addNotif({ co, rep: repId(co, a.userId), kind: 'ack', txt: `${vb(nm(a.userId), 'potwierdził', 'potwierdziła')} przeczytanie „${pn?.title || n.title || 'ogłoszenie'}”` }));
  }
}

/* ---------- cele: liczenie po stronie serwera i wysyłka do CRM-ów ---------- */
const WZ = 'Europe/Warsaw';
const dayOf = (ms) => new Intl.DateTimeFormat('sv-SE', { timeZone: WZ }).format(new Date(ms));
function periodStart(per) {
  const d = dayOf(now()); const [y, m] = d.split('-').map(Number);
  if (per === 'month') return `${y}-${String(m).padStart(2, '0')}-01`;
  if (per === 'quarter') return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
  return dayOf(now() - 29 * 864e5);
}
const MK = { meet: 'meetings', nc: 'nc', off: 'offers', notes: 'notes' };
const MUNIT = { meet: 'spotkań', nc: 'klientów', off: 'ofert', notes: 'notatek' };
function goalValue(g, S) {
  if (g.metric === 'manual' || !MK[g.metric]) return Number(g.cur) || 0;
  const co = g.scope === 'user' ? local(g.rep).co : g.scope;
  const s = S[co]; if (!s) return 0;
  const repIds = g.scope === 'user' ? [local(g.rep).id] : s.users.filter((u) => isSeller(s, u)).map((u) => u.id);
  const from = periodStart(g.per); const to = dayOf(now());
  let v = 0;
  for (const x of s.stats) {
    if (!repIds.includes(x.userId) || x.day < from || x.day > to) continue;
    v += g.metric === 'nc' ? x.clients + x.leads : x[MK[g.metric]] || 0;
  }
  return v;
}
let goalTimer = null;
async function syncGoals() {
  const goals = getStore('goals');
  const S = {};
  for (const co of ['pk', 'rtm']) { const s = await getSnap(co); if (s.data) S[co] = s.data; }
  for (const co of ['pk', 'rtm']) {
    if (!S[co]) continue;
    const list = goals.filter((g) => (g.scope === 'user' ? local(g.rep).co === co : g.scope === co)).map((g) => ({
      extId: `p${g.id}`, scope: g.scope === 'user' ? 'user' : 'team', userId: g.scope === 'user' ? local(g.rep).id : null, title: g.title, target: g.target,
      unit: g.unit || MUNIT[g.metric] || '', current: goalValue(g, S), due: g.due ? dayOf(new Date(g.due).getTime()) : null,
      note: g.metric !== 'manual' ? `${g.per === 'quarter' ? 'w tym kwartale' : g.per === 'month' ? 'w tym miesiącu' : 'ostatnie 30 dni'} · liczone automatycznie` : '',
    }));
    try { await crm(co, 'PUT', 'hub/goals', { goals: list }); } catch (e) { console.error('cele', co, e.message); }
  }
}
/* projekty panelu → sekcja „Projekty” w CRM-ie każdej osoby wpisanej w etap albo z zadaniem;
 * przy okazji: termin zadania wysłanego z etapu idzie za datą etapu */
let projTimer = null; const projSent = new Set();
async function syncProj() {
  const projs = getStore('proj'); const tasks = getStore('tasks');
  const S = {}; const names = new Map();
  for (const co of ['pk', 'rtm']) { const s = await getSnap(co); if (s.data) { S[co] = s.data; s.data.users.forEach((u) => names.set(String(co === 'rtm' ? RTM_OFF + u.id : u.id), u.name)); } }
  const dd = (v) => (v ? dayOf(new Date(v).getTime()) : null);
  // termin zadań z etapów = termin etapu
  let tch = false;
  for (const p of projs) for (const g of p.stages || []) for (const x of g.tasks || []) {
    const t = x[3] && tasks.find((q) => q.id === x[3]); const due = dd(g.due);
    if (!t || t.due === due) continue;
    t.due = due; tch = true;
    for (const [r, hid] of Object.entries(t.map || {})) { const L = local(r); if (S[L.co]) await crm(L.co, 'PATCH', `hub/tasks/${hid}`, { due }).catch(() => {}); }
  }
  if (tch) { setStore('tasks', tasks); invalidate(); }
  const by = mainUser()?.name || 'Kierownictwo';
  for (const co of ['pk', 'rtm']) {
    if (!S[co]) continue;
    const mine = (r) => r != null && local(r).co === co;
    const list = projs.map((p) => {
      const rids = new Set((p.stages || []).flatMap((g) => [...(g.who || []), ...(g.tasks || []).map((x) => x[1])]).filter((r) => r != null).map(Number));
      const members = [...rids].filter(mine).map((r) => local(r).id);
      if (!members.length) return null;
      return {
        extId: `p${p.id}`, name: p.name, goal: p.goal || '', note: p.note || '', end: dd(p.end), by: p.by || by,
        goals: (p.goals || []).map((g) => ({ t: g[0], done: !!g[1] })),
        stages: (p.stages || []).map((g) => ({
          name: g.name, desc: g.desc || '', due: dd(g.due), who: (g.who || []).filter(mine).map((r) => local(r).id), whoNames: (g.who || []).map((r) => names.get(String(r)) || '').filter(Boolean),
          files: (g.files || []).map((f) => ({ key: `p${f.id}`, name: f.name, size: f.size || 0 })),
          tasks: (g.tasks || []).map((x) => { const t = x[3] && tasks.find((q) => q.id === x[3]); return { t: x[0], who: mine(x[1]) ? local(x[1]).id : null, whoName: names.get(String(x[1])) || '', done: !!x[2], hubTaskId: mine(x[1]) ? t?.map?.[x[1]] || null : null }; }),
        })),
        members,
      };
    }).filter(Boolean);
    // pliki etapów: najpierw kopia do CRM-u (raz), potem lista projektów
    for (const f of list.flatMap((p) => p.stages.flatMap((g) => g.files))) {
      const sentKey = `${co}:${f.key}`; if (projSent.has(sentKey)) continue;
      try {
        const has = (await crm(co, 'GET', `hub/project-files/${f.key}`)).has;
        if (!has) {
          const row = db.prepare('SELECT * FROM files WHERE id=?').get(Number(f.key.slice(1)));
          if (!row) continue;
          await crm(co, 'PUT', `hub/project-files/${f.key}`, undefined, { raw: fs.readFileSync(path.join(UPLOAD_DIR, row.stored_name)), timeout: 300000,
            headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(row.filename), 'X-File-Mime': row.mime || 'application/octet-stream' } });
        }
        projSent.add(sentKey);
      } catch (e) { console.error('plik projektu', co, f.key, e.message); }
    }
    try { await crm(co, 'PUT', 'hub/projects', { projects: list }); } catch (e) { console.error('projekty', co, e.message); }
  }
}
const syncProjSoon = () => { clearTimeout(projTimer); projTimer = setTimeout(() => syncProj().catch((e) => console.error('projekty', e.message)), 1500); };
const syncGoalsSoon = () => { clearTimeout(goalTimer); goalTimer = setTimeout(() => syncGoals().catch(() => {}), 1500); };

/* ======================= aplikacja ======================= */
const app = express();
// kompresja plików strony i odpowiedzi API (ok. 3× mniej danych); strumieni na żywo (czat, Kris) nie wolno buforować
const compression = require('compression');
app.use(compression({ filter: (req, res) => !/event-stream/i.test(String(res.getHeader('Content-Type') || '')) && compression.filter(req, res) }));
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use(cookieParser());
app.use('/api', (req, res, next) => (/^\/crm\/(pk|rtm)\/(files|mail(\/\d+\/reply)?)$/.test(req.path) && req.method === 'POST' && /^multipart\//.test(req.get('content-type') || '') || /^\/crm\/(pk|rtm)\/files$/.test(req.path) && req.method === 'POST' ? next() : express.json({ limit: '2mb' })(req, res, next)));

const userBySession = (req) => {
  const t = req.cookies[COOKIE];
  if (!t) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE token=? AND expires_at>?').get(t, now());
  return s ? db.prepare('SELECT id, login, name, role, title, kind FROM users WHERE id=?').get(s.user_id) || null : null;
};
const auth = (req, res, next) => { const u = userBySession(req); if (!u) return res.status(401).json({ error: 'Zaloguj się' }); req.user = u; ALS.run(u, next); };
const adminOnly = (req, res, next) => (req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Konta panelu zakłada tylko administrator panelu' }));
require('./backup')({ app, db, auth, wrap, HttpError, dataDir: DATA_DIR, dbName: 'panel.db', label: 'panel-centralny', isAdmin: (u) => u.role === 'admin', daily: true });
const meShape = (u) => u && { id: u.id, login: u.login, name: u.name, title: u.title || '', kind: u.kind || 'dyrektor', kindName: KINDS[u.kind] || KINDS.dyrektor, role: u.role, roleName: ROLES[u.role] || '', admin: u.role === 'admin', view: u.role === 'view' };
// konto „Tylko podgląd”: może czytać, zmieniać swoje hasło, imię, prywatne notatki i ustawienia – nic nie wysyła do CRM-ów
const VIEW_OK = [/^\/(login|logout|setup|me|me\/password|notif\/read)$/, /^\/agent\/(chat|files|prefs|actions\/\d+\/cancel)$/, /^\/store\/(priv|mycl|chatg|prefs)$/, /^\/crm\/(pk|rtm)\/chat\/\d+\/read$/];
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const u = userBySession(req);
  if (u?.role === 'view' && !VIEW_OK.some((re) => re.test(req.path))) return res.status(403).json({ error: 'Masz konto „Tylko podgląd” – nie możesz niczego wysyłać ani zmieniać w CRM-ach' });
  next();
});
// zapisujące żądania tylko z tej samej strony (ochrona przed CSRF)
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const o = req.get('origin');
  if (o && new URL(o).host !== req.get('host')) return res.status(403).json({ error: 'Niedozwolone źródło żądania' });
  next();
});
function startSession(req, res, uid) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token,user_id,expires_at) VALUES (?,?,?)').run(token, uid, now() + SESSION_DAYS * 864e5);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: SESSION_DAYS * 864e5, path: '/' });
}
const pwOk = (p) => typeof p === 'string' && p.length >= 8;

app.get('/api/status', (req, res) => {
  const u = userBySession(req);
  res.json({ setup: !db.prepare('SELECT 1 FROM users').get(), user: meShape(u), cos: Object.fromEntries(Object.entries(CO).map(([k, c]) => [k, { name: c.name, pub: c.pub }])) });
});
app.post('/api/setup', wrap((req, res) => {
  if (db.prepare('SELECT 1 FROM users').get()) throw new HttpError(400, 'Konto już istnieje');
  const { login, name, password } = req.body || {};
  if (!str(login).trim() || !str(name).trim()) throw new HttpError(400, 'Podaj login i imię');
  if (!pwOk(password)) throw new HttpError(400, 'Hasło musi mieć co najmniej 8 znaków');
  const r = db.prepare("INSERT INTO users (login,name,password_hash,created_at,role,title) VALUES (?,?,?,?,'admin',?)").run(str(login, 60).trim(), str(name, 100).trim(), bcrypt.hashSync(password, 10), now(), str(req.body?.title, 80).trim());
  startSession(req, res, r.lastInsertRowid);
  pushName();
  res.json({ ok: true });
}));
app.post('/api/login', wrap((req, res) => {
  const ip = req.ip;
  db.prepare('DELETE FROM logins WHERE at<?').run(now() - 15 * 60e3);
  if (db.prepare('SELECT COUNT(*) n FROM logins WHERE ip=?').get(ip).n >= 10) throw new HttpError(429, 'Za dużo prób logowania. Spróbuj za kilka minut.');
  const { login, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE login=?').get(str(login, 60).trim());
  if (!u || !bcrypt.compareSync(str(password, 200), u.password_hash)) {
    db.prepare('INSERT INTO logins (ip,at) VALUES (?,?)').run(ip, now());
    throw new HttpError(401, 'Nieprawidłowy login lub hasło');
  }
  startSession(req, res, u.id);
  res.json({ ok: true });
}));
app.post('/api/logout', (req, res) => {
  if (req.cookies[COOKIE]) db.prepare('DELETE FROM sessions WHERE token=?').run(req.cookies[COOKIE]);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});
app.post('/api/me/password', auth, wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!bcrypt.compareSync(str(req.body?.current, 200), u.password_hash)) throw new HttpError(400, 'Obecne hasło jest nieprawidłowe');
  if (!pwOk(req.body?.password)) throw new HttpError(400, 'Nowe hasło musi mieć co najmniej 8 znaków');
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(req.body.password, 10), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').run(u.id, req.cookies[COOKIE]);
  res.json({ ok: true });
}));
app.patch('/api/me', auth, wrap((req, res) => {
  const name = str(req.body?.name, 100).trim();
  if (!name) throw new HttpError(400, 'Podaj imię i nazwisko');
  db.prepare('UPDATE users SET name=?, title=? WHERE id=?').run(name, str(req.body?.title ?? req.user.title, 80).trim(), req.user.id);
  pushName(db.prepare('SELECT id, login, name, role, title, kind FROM users WHERE id=?').get(req.user.id));
  hubIdCache.delete(req.user.id);
  res.json({ ok: true });
}));
/** konto techniczne osoby w obu CRM-ach dostaje jej imię i nazwisko (nagłówek X-Hub-Name przy każdym żądaniu) */
function pushName(u = ALS.getStore() || mainUser()) {
  if (!u) return;
  ALS.run(u, () => { for (const co of ['pk', 'rtm']) if (CO[co].key) crm(co, 'PATCH', 'hub/me', { name: u.name }).catch(() => {}); });
}
/** id konta technicznego zalogowanej osoby w każdym CRM-ie (do czatu: „moje” wiadomości) */
const hubIdCache = new Map();
async function hubIds(u) {
  if (u.role === 'view') return {};
  const c = hubIdCache.get(u.id);
  if (c && now() - c.at < 10 * 60e3) return c.ids;
  const ids = {};
  await Promise.all(['pk', 'rtm'].map((co) => (CO[co].key ? crm(co, 'GET', 'hub/ping', undefined, { timeout: 8000 }).then((j) => { ids[co] = j.hubUserId; }).catch(() => {}) : null)));
  if (ids.pk || ids.rtm) hubIdCache.set(u.id, { at: now(), ids });
  return ids;
}

/* osoba ma panel otwarty → w CRM-ach jej konto panelu jest „dostępne” (czat); co najwyżej raz na minutę */
const liveAt = new Map();
function markLive(u) {
  if (!u || u.role === 'view' || now() - (liveAt.get(u.id) || 0) < 60e3) return;
  liveAt.set(u.id, now());
  for (const co of ['pk', 'rtm']) if (CO[co].key) crm(co, 'GET', 'hub/ping', undefined, { timeout: 8000, headers: { 'X-Hub-Live': '1' } }).catch(() => {});
}
/* powiadomienia z CRM-ów skierowane do konta panelu danej osoby (oznaczenia @, zadania, zaproszenia na spotkania) */
async function pollInbox() {
  const users = db.prepare("SELECT id, login, name, role, title, kind FROM users WHERE role<>'view'").all();
  for (const u of users) await pollUser(u);
}
const lastPoll = new Map();
async function pollUser(u) {
  lastPoll.set(u.id, Date.now());
  {
    await ALS.run(u, async () => {
      for (const co of ['pk', 'rtm']) {
        if (!CO[co].key) continue;
        const last = db.prepare('SELECT last_id FROM inbox_seen WHERE user_id=? AND co=?').get(u.id, co)?.last_id || 0;
        let list;
        try { list = await crm(co, 'GET', `hub/inbox?after=${last}`, undefined, { timeout: 10000 }); } catch { continue; }
        if (!Array.isArray(list) || !list.length) continue;
        invalidate(co); // np. raport do zadania – panel od razu pokaże świeży stan
        for (const n of list) {
          const vr = /[?&]video=([a-z0-9-]{10,64})/.exec(n.url || '')?.[1];
          addNotifFor(u.id, { at: n.at, co, kind: vr ? 'video' : 'crm', txt: [n.title, n.body].filter(Boolean).join(' — ').slice(0, 560) + (vr ? ` [[wideo:${vr}]]` : '') });
        }
        db.prepare('INSERT INTO inbox_seen (user_id,co,last_id) VALUES (?,?,?) ON CONFLICT(user_id,co) DO UPDATE SET last_id=excluded.last_id').run(u.id, co, list[list.length - 1].id);
      }
    });
  }
}
const addNotifFor = (uid, o) => db.prepare('INSERT INTO notif (at,co,rep,task,kind,txt,for_user) VALUES (?,?,?,?,?,?,?)').run(o.at || now(), o.co || null, null, null, o.kind || '', o.txt, uid);

/* ---------- konta panelu (zakłada administrator panelu) ---------- */
const userRow = (u) => ({ id: u.id, login: u.login, name: u.name, title: u.title || '', kind: u.kind || 'dyrektor', kindName: KINDS[u.kind] || KINDS.dyrektor, role: u.role, roleName: ROLES[u.role] || '', createdAt: u.created_at, main: u.id === mainUser()?.id });
app.get('/api/users', auth, adminOnly, (req, res) => res.json(db.prepare('SELECT * FROM users ORDER BY id').all().map(userRow)));
app.post('/api/users', auth, adminOnly, wrap((req, res) => {
  const b = req.body || {};
  const login = str(b.login, 60).trim().toLowerCase(); const name = str(b.name, 100).trim();
  if (!/^[a-z0-9._-]{3,60}$/.test(login)) throw new HttpError(400, 'Login: min. 3 znaki – małe litery, cyfry, kropka, myślnik');
  if (!name) throw new HttpError(400, 'Podaj imię i nazwisko');
  if (!pwOk(b.password)) throw new HttpError(400, 'Hasło musi mieć co najmniej 8 znaków');
  if (db.prepare('SELECT 1 FROM users WHERE login=?').get(login)) throw new HttpError(400, 'Taki login już jest');
  const role = ['admin', 'full', 'view'].includes(b.role) ? b.role : 'full';
  const kind = KINDS[b.kind] ? b.kind : 'inne';
  const r = db.prepare('INSERT INTO users (login,name,password_hash,created_at,role,title,kind) VALUES (?,?,?,?,?,?,?)').run(login, name, bcrypt.hashSync(b.password, 10), now(), role, str(b.title, 80).trim(), kind);
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid);
  if (role !== 'view') pushName(u); // od razu konto techniczne w CRM-ach (czat z handlowcami)
  res.json(userRow(u));
}));
app.patch('/api/users/:id', auth, adminOnly, wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(Number(req.params.id));
  if (!u) throw new HttpError(404, 'Nie ma takiego konta');
  const b = req.body || {};
  if (b.name !== undefined) { const n = str(b.name, 100).trim(); if (!n) throw new HttpError(400, 'Podaj imię i nazwisko'); db.prepare('UPDATE users SET name=? WHERE id=?').run(n, u.id); }
  if (b.title !== undefined) db.prepare('UPDATE users SET title=? WHERE id=?').run(str(b.title, 80).trim(), u.id);
  if (b.kind !== undefined) { if (!KINDS[b.kind]) throw new HttpError(400, 'Nieznany rodzaj konta'); db.prepare('UPDATE users SET kind=? WHERE id=?').run(b.kind, u.id); }
  if (b.role !== undefined) {
    if (!ROLES[b.role]) throw new HttpError(400, 'Nieznane uprawnienia');
    if (u.id === mainUser().id && b.role !== 'admin') throw new HttpError(400, 'Główne konto panelu zawsze jest administratorem');
    if (u.id === req.user.id && b.role !== 'admin') throw new HttpError(400, 'Nie możesz odebrać sobie uprawnień administratora');
    db.prepare('UPDATE users SET role=? WHERE id=?').run(b.role, u.id);
  }
  if (b.password !== undefined) {
    if (!pwOk(b.password)) throw new HttpError(400, 'Hasło musi mieć co najmniej 8 znaków');
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(b.password, 10), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  }
  const nu = db.prepare('SELECT * FROM users WHERE id=?').get(u.id);
  if (nu.name !== u.name) { pushName(nu); hubIdCache.delete(u.id); }
  res.json(userRow(nu));
}));
app.delete('/api/users/:id', auth, adminOnly, wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(Number(req.params.id));
  if (!u) throw new HttpError(404, 'Nie ma takiego konta');
  if (u.id === req.user.id) throw new HttpError(400, 'Nie możesz usunąć własnego konta');
  if (u.id === mainUser().id) throw new HttpError(400, 'Głównego konta panelu nie można usunąć');
  // w CRM-ach konto techniczne zostaje (historia czatu i zadań), tylko z dopiskiem
  ALS.run(u, () => { for (const co of ['pk', 'rtm']) if (CO[co].key) crm(co, 'PATCH', 'hub/me', { name: `${u.name} (konto usunięte)` }).catch(() => {}); });
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  db.prepare('DELETE FROM notif_seen WHERE user_id=?').run(u.id);
  PER_USER.forEach((k) => db.prepare('DELETE FROM store WHERE key=?').run(`${k}@${u.id}`));
  db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  hubIdCache.delete(u.id);
  res.json({ ok: true });
}));

/* ---------- wszystkie dane naraz ---------- */
app.get('/api/data', auth, wrap(async (req, res) => {
  const force = req.query.fresh === '1';
  const [pk, rtm, hub] = await Promise.all([getSnap('pk', force), getSnap('rtm', force), hubIds(req.user)]);
  markLive(req.user);
  const seen = notifSeen(req.user.id);
  const store = {};
  STORE_KEYS.forEach((k) => { store[k] = getStore(k, k === 'prefs' ? {} : []); });
  res.json({
    now: now(), me: meShape(req.user), hub, video: video.enabled(),
    cos: { pk: { name: CO.pk.name, pub: CO.pk.pub, ok: !!pk.data, err: pk.err, at: pk.at, snap: pk.data }, rtm: { name: CO.rtm.name, pub: CO.rtm.pub, ok: !!rtm.data, err: rtm.err, at: rtm.at, snap: rtm.data } },
    store,
    notif: db.prepare('SELECT * FROM notif WHERE for_user IS NULL OR for_user=? ORDER BY id DESC LIMIT 150').all(req.user.id).map((n) => ({ ...n, read: n.id <= seen ? 1 : 0 })),
  });
}));
app.put('/api/store/:key', auth, wrap((req, res) => {
  const k = req.params.key;
  if (!['priv', 'mycl', 'proj', 'goals', 'chatg', 'prefs'].includes(k)) throw new HttpError(400, 'Nieznany zbiór danych');
  const v = req.body?.value;
  if (k === 'prefs' ? typeof v !== 'object' || Array.isArray(v) : !Array.isArray(v)) throw new HttpError(400, 'Nieprawidłowe dane');
  if (JSON.stringify(v).length > 1.5e6) throw new HttpError(413, 'Za dużo danych');
  setStore(k, v);
  if (k === 'goals') syncGoalsSoon();
  if (k === 'proj') syncProjSoon();
  res.json({ ok: true });
}));
/** powiadomienia są wspólne, ale „przeczytane” liczy się osobno dla każdej osoby */
function notifSeen(uid) {
  let r = db.prepare('SELECT last_id FROM notif_seen WHERE user_id=?').get(uid);
  if (!r) { // pierwsze wejście: konto główne zachowuje dotychczasowy stan, nowe konto zaczyna od „wszystko przeczytane”
    const last = uid === mainUser()?.id ? db.prepare('SELECT MAX(id) m FROM notif WHERE read=1').get().m : db.prepare('SELECT MAX(id) m FROM notif').get().m;
    db.prepare('INSERT OR IGNORE INTO notif_seen (user_id,last_id) VALUES (?,?)').run(uid, last || 0);
    r = { last_id: last || 0 };
  }
  return r.last_id;
}
app.post('/api/notif/read', auth, (req, res) => { notifSeen(req.user.id); db.prepare('UPDATE notif_seen SET last_id=(SELECT COALESCE(MAX(id),0) FROM notif) WHERE user_id=?').run(req.user.id); res.json({ ok: true }); });

/* ---------- zadania dla handlowców (lista z checklistą w CRM-ie każdej osoby) ---------- */
async function createTask(b) {
  const who = (Array.isArray(b.who) ? b.who : []).map(Number).filter(Boolean);
  const title = str(b.title, 200).trim();
  if (!title) throw new HttpError(400, 'Podaj tytuł zadania');
  if (!who.length) throw new HttpError(400, 'Zaznacz przynajmniej jedną osobę');
  const items = (Array.isArray(b.items) ? b.items : []).map((x) => str(x, 300).trim()).filter(Boolean).slice(0, 50);
  const due = /^\d{4}-\d\d-\d\d$/.test(str(b.due, 10)) ? b.due : null;
  const client = str(b.client, 200).trim(); const body = str(b.body, 2000).trim();
  const note = [body, client ? `Klient: ${client}` : '', b.hi ? '❗ Pilne' : ''].filter(Boolean).join('\n');
  const map = {}; const errs = [];
  for (const rid of who) {
    const L = local(rid);
    try { const t = await crm(L.co, 'POST', 'hub/tasks', { userId: L.id, title: (b.hi ? '❗ ' : '') + title, note, due, items }); map[rid] = t.id; } catch (e) { errs.push(e.message); }
  }
  if (!Object.keys(map).length) throw new HttpError(502, errs[0] || 'Nie udało się wysłać zadania');
  const tasks = getStore('tasks');
  const t = { id: nextId(tasks), by: curUser()?.name || 'Panel centralny', title, body, who: who.filter((r) => map[r]), due, client, hi: b.hi ? 1 : 0, created: new Date().toISOString(), items, not: b.not === 'end' ? 'end' : 'each', map };
  tasks.unshift(t); setStore('tasks', tasks);
  invalidate();
  return { task: t, errors: errs };
}
app.post('/api/tasks', auth, wrap(async (req, res) => res.json(await createTask(req.body || {}))));
app.delete('/api/tasks/:id', auth, wrap(async (req, res) => {
  const tasks = getStore('tasks');
  const t = tasks.find((x) => x.id === Number(req.params.id));
  if (!t) throw new HttpError(404, 'Nie znaleziono zadania');
  for (const [rid, hid] of Object.entries(t.map || {})) { const L = local(rid); await crm(L.co, 'DELETE', `hub/tasks/${hid}`).catch(() => {}); }
  setStore('tasks', tasks.filter((x) => x !== t));
  invalidate();
  res.json({ ok: true });
}));

/* ---------- Tablica główna: karteczka trafia na Tablicę ogólną wybranych CRM-ów ---------- */
const COLORS = ['yellow', 'blue', 'green', 'pink', 'orange', 'purple', 'white'];
const NSTYLES = ['sticky', 'paper', 'card'];
const tagCos = (tag) => (tag === 'both' ? ['pk', 'rtm'] : tag === 'rtm' ? ['rtm'] : ['pk']);
const boardBody = (n) => [n.body, n.who && n.who !== 'Wszyscy' ? `Dla: ${n.who}` : ''].filter(Boolean).join('\n');
async function saveBoard(b) {
  const list = getStore('board');
  const old = b.id ? list.find((x) => x.id === Number(b.id)) : null;
  const n = old || { id: nextId(list), by: curUser()?.name || 'Panel centralny', ids: {}, done: 0, created: new Date().toISOString() };
  Object.assign(n, { tag: ['pk', 'rtm', 'both'].includes(b.tag) ? b.tag : 'both', title: str(b.title, 200).trim(), body: str(b.body, 4000).trim(), who: str(b.who, 200).trim() || 'Wszyscy',
    color: COLORS.includes(b.color) ? b.color : 'yellow', style: NSTYLES.includes(b.style) ? b.style : 'sticky', due: /^\d{4}-\d\d-\d\d$/.test(str(b.due, 10)) ? b.due : null, ack: !!b.ack });
  if (!n.title && !n.body) throw new HttpError(400, 'Wpisz treść karteczki');
  const want = tagCos(n.tag);
  for (const co of ['pk', 'rtm']) {
    const cid = n.ids[co];
    const payload = { title: n.title, body: boardBody(n), color: n.color, style: n.style || 'sticky', dueAt: n.due ? `${n.due}T12:00` : null, ackRequired: n.ack };
    if (want.includes(co)) {
      if (cid) await crm(co, 'PATCH', `board/${cid}`, payload).catch(async (e) => { if (e.status === 404) n.ids[co] = (await crm(co, 'POST', 'board', { ...payload, scope: 'public' })).id; else throw e; });
      else n.ids[co] = (await crm(co, 'POST', 'board', { ...payload, scope: 'public' })).id;
    } else if (cid) { await crm(co, 'DELETE', `board/${cid}`).catch(() => {}); delete n.ids[co]; }
  }
  if (!old) list.unshift(n);
  setStore('board', list);
  invalidate();
  return { note: n };
}
app.post('/api/board', auth, wrap(async (req, res) => res.json(await saveBoard(req.body || {}))));
const boardOr404 = (id) => { const list = getStore('board'); const n = list.find((x) => x.id === Number(id)); if (!n) throw new HttpError(404, 'Nie znaleziono karteczki'); return { list, n }; };
app.post('/api/board/:id/done', auth, wrap(async (req, res) => {
  const { list, n } = boardOr404(req.params.id);
  n.done = req.body?.done ? 1 : 0;
  for (const [co, cid] of Object.entries(n.ids || {})) await crm(co, 'PATCH', `board/${cid}`, { done: !!n.done }).catch(() => {});
  setStore('board', list); invalidate();
  res.json({ note: n });
}));
app.delete('/api/board/:id', auth, wrap(async (req, res) => {
  const { list, n } = boardOr404(req.params.id);
  for (const [co, cid] of Object.entries(n.ids || {})) await crm(co, 'DELETE', `board/${cid}`).catch(() => {});
  setStore('board', list.filter((x) => x !== n)); invalidate();
  res.json({ ok: true });
}));
app.post('/api/board/:id/remind', auth, wrap(async (req, res) => {
  const { n } = boardOr404(req.params.id);
  let sent = 0;
  for (const [co, cid] of Object.entries(n.ids || {})) {
    const s = (await getSnap(co)).data;
    const ids = s ? s.users.filter((u) => !u.hub && u.status !== 'pending' && u.role !== 'admin').map((u) => u.id) : [];
    sent += (await crm(co, 'POST', `hub/board/${cid}/remind`, { userIds: ids }).catch(() => ({ sent: 0 }))).sent || 0;
  }
  res.json({ sent });
}));

/* ---------- wizyty dyrektora: zaproszenie trafia do kalendarza oznaczonych handlowców ---------- */
const localMs = (day, time) => {
  // czas lokalny Europe/Warsaw → ms
  const [y, m, d] = day.split('-').map(Number); const [hh, mm] = (time || '10:00').split(':').map(Number);
  let ms = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: WZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    ms += Date.UTC(y, m - 1, d, hh, mm) - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }
  return ms;
};
const REMINDS = [0, 10, 15, 30, 60, 120, 1440, 2880, 10080];
const remindOf = (x) => (x !== null && x !== '' && x !== undefined && REMINDS.includes(Number(x)) ? Number(x) : null); // minut przed wizytą; null = bez przypomnienia
const EV_KINDS = ['meet', 'event', 'rem', 'task', 'priv', 'visit', 'other'];
const durOf = (x) => Math.min(1440, Math.max(15, Number(x) || 60));
async function createVisit(b) {
  const day = str(b.day, 10); const time = /^\d\d:\d\d$/.test(str(b.time, 5)) ? b.time : '10:00';
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw new HttpError(400, 'Wybierz dzień');
  const tag = (Array.isArray(b.tag) ? b.tag : []).map(Number).filter(Boolean);
  const title = str(b.title, 200).trim() || 'Wydarzenie';
  const v = { title, client: str(b.client, 200).trim(), note: str(b.note, 2000).trim(), day, time, tag, meetings: {}, remind: remindOf(b.remind), kind: EV_KINDS.includes(b.kind) ? b.kind : (tag.length ? 'meet' : 'event'), allDay: !!b.allDay, duration: durOf(b.duration), place: str(b.place, 300).trim(), done: false };
  if (b.video) {
    if (!video.enabled()) throw new HttpError(400, 'Wideorozmowy nie są jeszcze włączone (VIDEO_URL / VIDEO_SECRET w .env)');
    if (!tag.length) throw new HttpError(400, 'Zaproś przynajmniej jedną osobę');
    v.video = true; v.room = video.newRoom(); v.duration = Math.min(480, Math.max(15, Number(b.duration) || 60)); v.client = '📹 Wideorozmowa';
    for (const co of ['pk', 'rtm']) {
      const ids = tag.map(local).filter((x) => x.co === co).map((x) => x.id);
      if (!ids.length) continue;
      const r = await crm(co, 'POST', 'hub/video', { room: v.room, title, meetingAt: localMs(day, time), durationMin: v.duration, attendees: ids });
      v.meetings[co] = r.id;
    }
    const list = getStore('my');
    v.id = nextId(list); list.push(v); setStore('my', list); invalidate();
    return res.json({ visit: v });
  }
  for (const co of ['pk', 'rtm']) {
    const ids = tag.map(local).filter((x) => x.co === co).map((x) => x.id);
    if (!ids.length) continue;
    const r = await crm(co, 'POST', 'ws/0/meetings', { title: v.client ? `${title} · ${v.client}` : title, meetingAt: localMs(day, time), durationMin: v.duration, location: v.place || v.client, attendees: ids, remindBefore: v.remind || 30 });
    v.meetings[co] = r.id;
  }
  const list = getStore('my');
  v.id = nextId(list); list.push(v); setStore('my', list); invalidate();
  return { visit: v };
}
app.post('/api/visits', auth, wrap(async (req, res) => res.json(await createVisit(req.body || {}))));
app.patch('/api/visits/:id', auth, wrap(async (req, res) => {
  const list = getStore('my');
  const v = list.find((x) => x.id === Number(req.params.id));
  if (!v) throw new HttpError(404, 'Nie znaleziono wizyty');
  const b = req.body || {};
  if ('remind' in b) v.remind = remindOf(b.remind);
  if (b.title !== undefined) v.title = str(b.title, 200).trim() || v.title;
  if (b.client !== undefined) v.client = str(b.client, 200).trim();
  if (b.note !== undefined) v.note = str(b.note, 2000).trim();
  if (b.day !== undefined) { const d = str(b.day, 10); if (!/^\d{4}-\d\d-\d\d$/.test(d)) throw new HttpError(400, 'Wybierz dzień'); v.day = d; }
  if (b.time !== undefined && /^\d\d:\d\d$/.test(str(b.time, 5))) v.time = b.time;
  if (b.kind !== undefined && EV_KINDS.includes(b.kind)) v.kind = b.kind;
  if (b.allDay !== undefined) v.allDay = !!b.allDay;
  if (b.place !== undefined) v.place = str(b.place, 300).trim();
  if (b.done !== undefined) v.done = !!b.done;
  if (b.duration !== undefined) v.duration = durOf(b.duration);
  // zaproszeni handlowcy dostają zmianę terminu w swoim CRM-ie
  if (!v.video && ['title', 'client', 'place', 'day', 'time', 'duration', 'remind'].some((k) => b[k] !== undefined)) {
    for (const [co, mid] of Object.entries(v.meetings || {})) {
      await crm(co, 'PATCH', `lists/${mid}`, { title: v.client ? `${v.title} · ${v.client}` : v.title, meetingAt: localMs(v.day, v.time), durationMin: v.duration || 60, location: v.place || v.client, remindBefore: v.remind || 30 }).catch(() => {});
    }
  }
  setStore('my', list); invalidate();
  res.json({ visit: v });
}));
app.delete('/api/visits/:id', auth, wrap(async (req, res) => {
  const list = getStore('my');
  const v = list.find((x) => x.id === Number(req.params.id));
  if (!v) throw new HttpError(404, 'Nie znaleziono wizyty');
  for (const [co, mid] of Object.entries(v.meetings || {})) await crm(co, 'DELETE', `lists/${mid}`).catch(() => {});
  setStore('my', list.filter((x) => x !== v)); invalidate();
  res.json({ ok: true });
}));

/* ---------- raport za dowolny zakres dat (Raporty → „Zakres”) ---------- */
const WZ_DAY = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
app.get('/api/report', auth, wrap(async (req, res) => {
  const d1 = str(req.query.from, 10); const d2 = str(req.query.to, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(d1) || !/^\d{4}-\d\d-\d\d$/.test(d2) || d2 < d1) throw new HttpError(400, 'Podaj poprawny zakres dat od–do');
  const from = localMs(d1, '00:00'); const to = localMs(d2, '23:59') + 59999;
  if (to - from > 3 * 366 * 864e5) throw new HttpError(400, 'Zakres może mieć najwyżej 3 lata');
  const t = now(); const out = {};
  await Promise.all(['pk', 'rtm'].map(async (co) => {
    let s;
    try { s = await crm(co, 'GET', `hub/snapshot?from=${from}&to=${to}`, undefined, { timeout: 60000 }); } catch (e) { out[co] = { error: e.message }; return; }
    const hubs = new Set(s.users.filter((u) => u.hub).map((u) => u.id));
    const away = (uid, ms) => { const d = WZ_DAY(ms); return s.absences.some((a) => a.userId === uid && a.from <= d && a.to >= d); };
    const R = {}; const get = (uid) => (R[uid] ||= { m: 0, noteless: 0, notes: 0, nc: 0, off: 0, rk: 0 });
    for (const e of s.events) if (e.type === 'meeting' && !e.pending && !hubs.has(e.userId) && e.at >= from && e.at <= to && e.at <= t && !away(e.userId, e.at)) { const r = get(e.userId); r.m++; if (!e.hasNote) r.noteless++; }
    for (const x of s.stats) { const r = get(x.userId); r.notes += x.notes; r.nc += x.clients + x.leads; r.off += x.offers; }
    for (const k of s.complaints) if (k.ownerId && k.createdAt >= from && k.createdAt <= to) get(k.ownerId).rk++;
    out[co] = { users: Object.fromEntries(Object.entries(R).map(([uid, v]) => [repId(co, uid), v])), offers: !!s.offers };
  }));
  res.json({ from: d1, to: d2, ...out });
}));

/* ---------- prywatny klient → potencjalny klient w CRM ---------- */
app.post('/api/mycl/:id/move', auth, wrap(async (req, res) => {
  const list = getStore('mycl');
  const c = list.find((x) => x.id === Number(req.params.id));
  if (!c) throw new HttpError(404, 'Nie znaleziono klienta');
  const L = local(req.body?.rep);
  const r = await crm(L.co, 'POST', `ws/${L.id}/clients`, { name: c.name });
  await crm(L.co, 'PATCH', `clients/${r.id}`, { company: c.person ? '' : c.name, phone: c.phone || '', email: c.email || '', address: c.city || '', status: 'Potencjalny' }).catch(() => {});
  const lines = [c.person ? `Osoba kontaktowa: ${c.person}` : '', c.city ? `Miasto: ${c.city}` : '', 'Przekazany z panelu dyrektora.'].filter(Boolean).join('\n');
  await crm(L.co, 'POST', `clients/${r.id}/notes`, { body: lines }).catch(() => {});
  for (const [at, txt] of [...(c.notes || [])].reverse()) await crm(L.co, 'POST', `clients/${r.id}/notes`, { body: `${txt}\n(notatka dyrektora z ${new Date(at).toLocaleDateString('pl-PL', { timeZone: WZ })})` }).catch(() => {});
  setStore('mycl', list.filter((x) => x !== c)); invalidate(L.co);
  res.json({ ok: true, clientId: r.id, co: L.co });
}));

/* ---------- pośrednik do CRM-ów (tylko wybrane ścieżki) ---------- */
const ALLOW = [
  ['GET', /^chat\/contacts$/], ['GET', /^chat\/unread$/], ['GET', /^chat\/\d+$/], ['POST', /^chat\/\d+$/], ['POST', /^chat\/\d+\/read$/],
  ['GET', /^chat-file\/\d+$/],
  ['POST', /^hub\/requests$/], ['POST', /^hub\/requests\/\d+$/],
  ['GET', /^absences$/], ['POST', /^absences$/], ['DELETE', /^absences\/\d+$/],
  ['POST', /^video\/ring\/[a-z0-9-]{10,64}\/cancel$/], ['GET', /^files$/], ['GET', /^files\/unseen$/], ['POST', /^files\/\d+\/(share|copy|hide|seen)$/], ['POST', /^files$/], ['GET', /^files\/\d+$/], ['GET', /^files\/\d+\/preview$/], ['PATCH', /^files\/\d+$/], ['DELETE', /^files\/\d+$/],
  ['GET', /^attachments\/\d+$/], ['GET', /^attachments\/\d+\/preview$/],
  ['GET', /^mail$/], ['GET', /^mail\/(unread|people)$/], ['GET', /^mail\/\d+$/], ['POST', /^mail$/], ['POST', /^mail\/\d+\/(reply|archive|unread)$/], ['GET', /^mail-file\/\d+$/],
  ['POST', /^lists\/\d+\/rsvp$/], ['POST', /^lists\/\d+\/my-remind$/],
  ['POST', /^ideas\/\d+\/(react|comments)$/], ['PATCH', /^ideas\/\d+$/], ['DELETE', /^ideas\/\d+$/], ['POST', /^projects\/(hp\d+|g)\/ideas$/],
];
app.all(/^\/api\/crm\/(pk|rtm)\/(.+)$/, auth, wrap(async (req, res) => {
  const co = req.params[0]; const p = req.params[1];
  if (!ALLOW.some(([m, re]) => m === req.method && re.test(p))) throw new HttpError(403, 'Ta operacja nie jest dostępna z panelu');
  if (req.user.role === 'view' && /^chat/.test(p)) throw new HttpError(403, 'Czat jest dostępny dla kont z pełnym dostępem');
  const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  const binary = req.method === 'GET' && /^(files\/\d+|attachments\/\d+|chat-file\/\d+|mail-file\/\d+)$/.test(p);
  if (binary) {
    const r = await crm(co, 'GET', p + qs, undefined, { stream: true, timeout: 120000 });
    if (!r.ok) throw new HttpError(r.status, 'Nie udało się pobrać pliku');
    ['content-type', 'content-length', 'content-disposition', 'cache-control'].forEach((h) => { const v = r.headers.get(h); if (v) res.setHeader(h, v); });
    const { Readable } = require('stream');
    return Readable.fromWeb(r.body).pipe(res);
  }
  if (req.method === 'POST' && (p === 'files' || /^multipart\/form-data/.test(req.get('content-type') || ''))) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    if (raw.length > MAX_UPLOAD_MB * 1024 * 1024 * 10) throw new HttpError(413, 'Za duże pliki');
    const j = await crm(co, 'POST', p, undefined, { raw, headers: { 'Content-Type': req.get('content-type') }, timeout: 300000 });
    return res.json(j);
  }
  const j = await crm(co, req.method, p + qs, req.method === 'GET' || req.method === 'DELETE' ? undefined : req.body || {});
  if (req.method !== 'GET') invalidate(co);
  res.json(j);
}));

/* ======================= Pliki panelu ======================= */
const upload = multer({
  storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (r, f, cb) => cb(null, crypto.randomBytes(16).toString('hex')) }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 20 },
});
const fileName = (f) => Buffer.from(f.originalname, 'latin1').toString('utf8').replace(/[\\/\r\n"]/g, '_').slice(0, 255);
const pName = (id) => db.prepare('SELECT name FROM users WHERE id=?').get(id)?.name || '';
const fShare = (f, me) => db.prepare('SELECT * FROM file_shares WHERE file_id=? AND user_id=?').get(f.id, me.id);
const fShape = (f, me) => {
  const sh = me && f.owner_id !== me.id ? fShare(f, me) : null;
  return { id: f.id, filename: f.filename, mime: f.mime, size: f.size, description: f.description, folder: f.folder, createdAt: f.created_at,
    origin: f.origin || '', mine: !!me && f.owner_id === me.id, common: f.owner_id == null,
    sharedBy: sh ? pName(sh.shared_by) : '', sharedAt: sh?.shared_at || null, isNew: !!sh && !sh.seen_at, hidden: !!sh?.hidden,
    sharedWith: me && f.owner_id === me.id ? db.prepare('SELECT user_id FROM file_shares WHERE file_id=?').all(f.id).map((x) => pName(x.user_id)).filter(Boolean) : [] };
};
// widzi: właściciel, każdy przy plikach wspólnych (bez właściciela), osoba, której udostępniono
const canSee = (f, u) => f.owner_id == null || f.owner_id === u.id || !!fShare(f, u);
const canEdit = (f, u) => f.owner_id == null || f.owner_id === u.id;
app.get('/api/files', auth, (req, res) => res.json(db.prepare('SELECT * FROM files ORDER BY id DESC').all().filter((f) => canSee(f, req.user)).map((f) => fShape(f, req.user)).filter((f) => !f.hidden)));
app.get('/api/files/people', auth, (req, res) => res.json(db.prepare('SELECT id, name, title FROM users WHERE id<>? ORDER BY name').all(req.user.id)));
app.post('/api/files', auth, (req, res, next) => upload.array('files', 20)(req, res, (err) => {
  if (err) return next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? `Plik jest za duży (max ${MAX_UPLOAD_MB} MB)` : err.message));
  const owner = req.body?.common === '1' ? null : req.user.id;
  const ins = db.prepare('INSERT INTO files (filename,stored_name,mime,size,description,folder,created_at,owner_id) VALUES (?,?,?,?,?,?,?,?)');
  const ids = (req.files || []).map((f) => Number(ins.run(fileName(f), f.filename, f.mimetype || 'application/octet-stream', f.size, str(req.body?.description, 500), str(req.body?.folder, 80).trim(), now(), owner).lastInsertRowid));
  res.json({ ok: true, ids });
}));
const fileOr404 = (id, u) => { const f = db.prepare('SELECT * FROM files WHERE id=?').get(Number(id)); if (!f || (u && !canSee(f, u))) throw new HttpError(404, 'Nie znaleziono pliku'); return f; };
const fSeen = (f, u) => db.prepare('UPDATE file_shares SET seen_at=? WHERE file_id=? AND user_id=? AND seen_at IS NULL').run(now(), f.id, u.id);
app.get('/api/files/unseen', auth, wrap(async (req, res) => {
  const panel = db.prepare('SELECT COUNT(*) n FROM file_shares WHERE user_id=? AND seen_at IS NULL AND hidden=0').get(req.user.id).n;
  const out = { panel, pk: 0, rtm: 0 };
  await Promise.all(['pk', 'rtm'].map((co) => (CO[co].key ? crm(co, 'GET', 'files/unseen', undefined, { timeout: 6000 }).then((j) => { out[co] = j.count || 0; }).catch(() => {}) : null)));
  out.count = out.panel + out.pk + out.rtm;
  res.json(out);
}));
app.get('/api/files/:id', auth, wrap((req, res) => {
  const f = fileOr404(req.params.id, req.user);
  if (req.query.thumb !== '1') fSeen(f, req.user);
  const inline = req.query.inline === '1' && /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(f.mime);
  res.setHeader('Content-Type', inline ? f.mime : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.sendFile(path.join(UPLOAD_DIR, f.stored_name));
}));
app.get('/api/files/:id/preview', auth, wrap(async (req, res) => { const f = fileOr404(req.params.id, req.user); fSeen(f, req.user); res.json(await require('./preview').preview(UPLOAD_DIR, f)); }));
app.post('/api/files/:id/seen', auth, wrap((req, res) => { fSeen(fileOr404(req.params.id, req.user), req.user); res.json({ ok: true }); }));
app.post('/api/files/:id/hide', auth, wrap((req, res) => { const f = fileOr404(req.params.id, req.user); db.prepare('UPDATE file_shares SET hidden=1, seen_at=COALESCE(seen_at,?) WHERE file_id=? AND user_id=?').run(now(), f.id, req.user.id); res.json({ ok: true }); }));
app.patch('/api/files/:id', auth, wrap((req, res) => {
  const f = fileOr404(req.params.id, req.user);
  if (!canEdit(f, req.user)) throw new HttpError(403, 'To plik innej osoby – zapisz go u siebie, żeby go zmieniać');
  if (typeof req.body?.description === 'string') db.prepare('UPDATE files SET description=? WHERE id=?').run(str(req.body.description, 500), f.id);
  if (typeof req.body?.folder === 'string') db.prepare('UPDATE files SET folder=? WHERE id=?').run(str(req.body.folder, 80).trim(), f.id);
  res.json({ ok: true });
}));
app.delete('/api/files/:id', auth, wrap((req, res) => {
  const f = fileOr404(req.params.id, req.user);
  if (!canEdit(f, req.user)) throw new HttpError(403, 'Usunąć może osoba, która dodała plik. Możesz go ukryć.');
  db.prepare('DELETE FROM files WHERE id=?').run(f.id);
  fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {});
  res.json({ ok: true });
}));
// zapis kopii pliku jako własny (z dopiskiem „od …”)
function saveOwnCopy(u, { filename, mime, size, description, origin }, bytesOrPath) {
  const stored = crypto.randomBytes(16).toString('hex');
  if (Buffer.isBuffer(bytesOrPath)) fs.writeFileSync(path.join(UPLOAD_DIR, stored), bytesOrPath); else fs.copyFileSync(bytesOrPath, path.join(UPLOAD_DIR, stored));
  return Number(db.prepare('INSERT INTO files (filename,stored_name,mime,size,description,folder,created_at,owner_id,origin) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(str(filename, 255), stored, mime || 'application/octet-stream', size || 0, str(description || '', 500), 'Od innych', now(), u.id, str(origin || '', 120)).lastInsertRowid);
}
app.post('/api/files/:id/copy', auth, wrap((req, res) => {
  const f = fileOr404(req.params.id, req.user);
  const sh = fShare(f, req.user);
  const id = saveOwnCopy(req.user, { ...f, origin: sh ? `od ${pName(sh.shared_by)}` : f.origin }, path.join(UPLOAD_DIR, f.stored_name));
  if (sh) db.prepare('UPDATE file_shares SET hidden=1, seen_at=COALESCE(seen_at,?) WHERE file_id=? AND user_id=?').run(now(), f.id, req.user.id);
  res.json({ ok: true, id });
}));
// plik udostępniony mi w CRM-ie → kopia w „Moich plikach” panelu
app.post('/api/files/import', auth, wrap(async (req, res) => {
  const co = req.body?.co; const fid = Number(req.body?.id);
  if (!CO[co] || !fid) throw new HttpError(400, 'Brak pliku');
  const list = await crm(co, 'GET', 'files?hidden=1');
  const meta = list.find((x) => x.id === fid);
  if (!meta) throw new HttpError(404, 'Nie znaleziono pliku w CRM-ie');
  const r = await crm(co, 'GET', `files/${fid}?download=1`, undefined, { stream: true, timeout: 120000 });
  if (!r.ok) throw new HttpError(502, 'Nie udało się pobrać pliku z CRM-u');
  const buf = Buffer.from(await r.arrayBuffer());
  const from = meta.sharedBy || meta.uploadedBy || '';
  const id = saveOwnCopy(req.user, { filename: meta.filename, mime: meta.mime, size: buf.length, description: meta.description, origin: `od ${from} (${CO[co].name})` }, buf);
  await crm(co, 'POST', `files/${fid}/hide`, {}).catch(() => {});
  res.json({ ok: true, id });
}));
// „Udostępnij”: osobom panelu (od razu w ich „Udostępnione mi”) i osobom z CRM-ów (kopia pliku trafia do ich „Udostępnione mi” w CRM-ie)
app.post('/api/files/:id/share', auth, wrap(async (req, res) => {
  const f = fileOr404(req.params.id, req.user);
  if (!canEdit(f, req.user)) throw new HttpError(403, 'Udostępnić może osoba, która dodała plik. Zapisz go u siebie i udostępnij swoją kopię.');
  const b = req.body || {}; const ids = (v) => (Array.isArray(v) ? v.map(Number).filter(Boolean) : []);
  const panel = ids(b.panel).filter((x) => x !== req.user.id && db.prepare('SELECT 1 FROM users WHERE id=?').get(x));
  const up = db.prepare(`INSERT INTO file_shares (file_id,user_id,shared_by,shared_at,seen_at,hidden) VALUES (?,?,?,?,NULL,0)
    ON CONFLICT(file_id,user_id) DO UPDATE SET shared_by=excluded.shared_by, shared_at=excluded.shared_at, seen_at=NULL, hidden=0`);
  panel.forEach((u) => up.run(f.id, u, req.user.id, now()));
  let n = panel.length; const errs = [];
  for (const co of ['pk', 'rtm']) {
    const users = ids(b[co]); if (!users.length) continue;
    try {
      const fd = new FormData();
      fd.append('files', new Blob([fs.readFileSync(path.join(UPLOAD_DIR, f.stored_name))], { type: f.mime || 'application/octet-stream' }), f.filename);
      fd.append('visibility', 'custom'); fd.append('users', users.join(',')); fd.append('roles', ''); fd.append('description', f.description || '');
      await crm(co, 'POST', 'files', undefined, { raw: fd, timeout: 300000 });
      n += users.length;
    } catch (e) { errs.push(`${CO[co].name}: ${e.message}`); }
  }
  if (!n && errs.length) throw new HttpError(502, errs.join('; '));
  res.json({ ok: true, count: n, errors: errs });
}));

/* ======================= Asystent AI (agent.js) ======================= */
// konektor Claude: logowanie OAuth kontem CRM-u albo panelu (oauth.js), serwer MCP w agent.js → mcp.js
const OAUTH = require('./oauth')({ app, db, now, CO, crm, auth });
const asPanel = (uid, fn) => { const u = db.prepare('SELECT id, login, name, role, title, kind FROM users WHERE id=?').get(uid); if (!u) throw new HttpError(401, 'Konto panelu nie istnieje'); return ALS.run(u, fn); };
const AGENT_API = require('./agent')({ app, db, auth, wrap, HttpError, now, str, crm, getSnap, getStore, setStore, invalidate, CO, local, repId, RTM_OFF, UPLOAD_DIR, curUser, mainUser,
  actions: { createTask, saveBoard, createVisit }, asPanel, oauth: OAUTH });

/* ======================= strona ======================= */
/* ---------- Wideorozmowy (wspólny serwer wideo z CRM-ami) ---------- */
const video = require('./video')({ app, auth, wrap, HttpError, prefix: 'panel', idPrefix: 'panel-' });
/** połączenia wideo przychodzące (sprawdzane co kilkanaście sekund przez otwarty panel) */
app.get('/api/video/incoming', auth, wrap(async (req, res) => {
  if (req.user.role !== 'view' && Date.now() - (lastPoll.get(req.user.id) || 0) > 10e3) await pollUser(req.user).catch(() => {});
  const seen = notifSeen(req.user.id);
  res.json(db.prepare("SELECT id, at, co, txt FROM notif WHERE kind='video' AND for_user=? AND at>? AND id>? ORDER BY id DESC LIMIT 3").all(req.user.id, now() - 120e3, seen));
}));
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use(express.static(path.join(__dirname, 'public'), { index: false, maxAge: 0 }));
app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => {
  const st = err.status || 500;
  if (st >= 500 && st !== 502 && st !== 503) console.error(err);
  res.status(st).json({ error: st >= 500 && st !== 502 && st !== 503 ? 'Błąd serwera' : err.message });
});

const server = app.listen(PORT, () => {
  console.log(`Panel centralny działa na porcie ${PORT}`);
  ['pk', 'rtm'].forEach((co) => { if (!CO[co].key) console.warn(`UWAGA: brak klucza dla ${CO[co].name} CRM w .env`); });
  // imiona kont technicznych w CRM-ach (gdyby ktoś usunął konto w CRM-ie, tworzy się ponownie z właściwym imieniem)
  setTimeout(() => { db.prepare("SELECT id, login, name, role, title FROM users WHERE role<>'view'").all().forEach((u) => pushName(u)); syncGoals().catch(() => {}); }, 3000);
  // odświeżanie w tle: powiadomienia (odhaczone punkty, odpowiedzi na prośby, potwierdzenia) i cele
  setInterval(() => { getSnap('pk', true); getSnap('rtm', true); }, 2 * 60e3);
  setInterval(() => syncGoals().catch(() => {}), 10 * 60e3);
  setInterval(() => syncProj().catch(() => {}), 10 * 60e3);
  setInterval(() => pollInbox().catch((e) => console.error('skrzynka', e.message)), 60e3); setTimeout(() => pollInbox().catch(() => {}), 15e3); setTimeout(syncProjSoon, 20e3);
  setInterval(() => db.prepare('DELETE FROM sessions WHERE expires_at<?').run(now()), 6 * 3600e3);
});
// rozpoznawanie mowy ElevenLabs (WebSocket …/stt-ws) – pozostałe połączenia „upgrade” są zamykane
server.on('upgrade', (req, socket, head) => { if (!AGENT_API.sttUpgrade(req, socket, head)) socket.destroy(); });
