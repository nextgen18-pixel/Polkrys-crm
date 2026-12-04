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
const DIRECTOR_NAME = (process.env.DIRECTOR_NAME || '').trim();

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
`);
const now = () => Date.now();
const str = (v, n = 500) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n);
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const wrap = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);

const STORE_KEYS = ['priv', 'mycl', 'proj', 'goals', 'my', 'tasks', 'board', 'chatg', 'prefs'];
const getStore = (k, def = []) => { const r = db.prepare('SELECT value FROM store WHERE key=?').get(k); try { return r ? JSON.parse(r.value) : def; } catch { return def; } };
const setStore = (k, v) => db.prepare('INSERT INTO store (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at').run(k, JSON.stringify(v), now());
const nextId = (list) => Math.max(0, ...list.map((x) => Number(x.id) || 0)) + 1;

/* ======================= połączenie z CRM-ami ======================= */
const repId = (co, id) => (id == null ? null : co === 'rtm' ? RTM_OFF + Number(id) : Number(id));
const local = (rid) => (Number(rid) >= RTM_OFF ? { co: 'rtm', id: Number(rid) - RTM_OFF } : { co: 'pk', id: Number(rid) });

async function crm(co, method, p, body, opt = {}) {
  const c = CO[co];
  if (!c) throw new HttpError(400, 'Nieznana firma');
  if (!c.key) throw new HttpError(503, `${c.name} CRM: brak klucza HUB_KEY w .env panelu`);
  const headers = { 'X-Hub-Key': c.key, ...(opt.headers || {}) };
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
  const repIds = g.scope === 'user' ? [local(g.rep).id] : s.users.filter((u) => u.role === 'sales').map((u) => u.id);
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
const syncGoalsSoon = () => { clearTimeout(goalTimer); goalTimer = setTimeout(() => syncGoals().catch(() => {}), 1500); };

/* ======================= aplikacja ======================= */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use(cookieParser());
app.use('/api', (req, res, next) => (/^\/crm\/(pk|rtm)\/files$/.test(req.path) && req.method === 'POST' ? next() : express.json({ limit: '2mb' })(req, res, next)));

const userBySession = (req) => {
  const t = req.cookies[COOKIE];
  if (!t) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE token=? AND expires_at>?').get(t, now());
  return s ? db.prepare('SELECT id, login, name FROM users WHERE id=?').get(s.user_id) : null;
};
const auth = (req, res, next) => { const u = userBySession(req); if (!u) return res.status(401).json({ error: 'Zaloguj się' }); req.user = u; next(); };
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
  res.json({ setup: !db.prepare('SELECT 1 FROM users').get(), user: u, cos: Object.fromEntries(Object.entries(CO).map(([k, c]) => [k, { name: c.name, pub: c.pub }])) });
});
app.post('/api/setup', wrap((req, res) => {
  if (db.prepare('SELECT 1 FROM users').get()) throw new HttpError(400, 'Konto już istnieje');
  const { login, name, password } = req.body || {};
  if (!str(login).trim() || !str(name).trim()) throw new HttpError(400, 'Podaj login i imię');
  if (!pwOk(password)) throw new HttpError(400, 'Hasło musi mieć co najmniej 8 znaków');
  const r = db.prepare('INSERT INTO users (login,name,password_hash,created_at) VALUES (?,?,?,?)').run(str(login, 60).trim(), str(name, 100).trim(), bcrypt.hashSync(password, 10), now());
  startSession(req, res, r.lastInsertRowid);
  pushName(str(name, 100).trim());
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
  db.prepare('UPDATE users SET name=? WHERE id=?').run(name, req.user.id);
  pushName(name);
  res.json({ ok: true });
}));
function pushName(name) {
  const n = DIRECTOR_NAME || name;
  for (const co of ['pk', 'rtm']) if (CO[co].key && n) crm(co, 'PATCH', 'hub/me', { name: n }).catch(() => {});
}

/* ---------- wszystkie dane naraz ---------- */
app.get('/api/data', auth, wrap(async (req, res) => {
  const force = req.query.fresh === '1';
  const [pk, rtm] = await Promise.all([getSnap('pk', force), getSnap('rtm', force)]);
  const store = {};
  STORE_KEYS.forEach((k) => { store[k] = getStore(k, k === 'prefs' ? {} : []); });
  res.json({
    now: now(), me: req.user,
    cos: { pk: { name: CO.pk.name, pub: CO.pk.pub, ok: !!pk.data, err: pk.err, at: pk.at, snap: pk.data }, rtm: { name: CO.rtm.name, pub: CO.rtm.pub, ok: !!rtm.data, err: rtm.err, at: rtm.at, snap: rtm.data } },
    store,
    notif: db.prepare('SELECT * FROM notif ORDER BY id DESC LIMIT 150').all(),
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
  res.json({ ok: true });
}));
app.post('/api/notif/read', auth, (req, res) => { db.prepare('UPDATE notif SET read=1 WHERE read=0').run(); res.json({ ok: true }); });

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
  const t = { id: nextId(tasks), title, body, who: who.filter((r) => map[r]), due, client, hi: b.hi ? 1 : 0, created: new Date().toISOString(), items, not: b.not === 'end' ? 'end' : 'each', map };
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
const COLORS = ['yellow', 'blue', 'green', 'pink', 'orange', 'purple'];
const tagCos = (tag) => (tag === 'both' ? ['pk', 'rtm'] : tag === 'rtm' ? ['rtm'] : ['pk']);
const boardBody = (n) => [n.body, n.who && n.who !== 'Wszyscy' ? `Dla: ${n.who}` : ''].filter(Boolean).join('\n');
async function saveBoard(b) {
  const list = getStore('board');
  const old = b.id ? list.find((x) => x.id === Number(b.id)) : null;
  const n = old || { id: nextId(list), ids: {}, done: 0, created: new Date().toISOString() };
  Object.assign(n, { tag: ['pk', 'rtm', 'both'].includes(b.tag) ? b.tag : 'both', title: str(b.title, 200).trim(), body: str(b.body, 4000).trim(), who: str(b.who, 200).trim() || 'Wszyscy',
    color: COLORS.includes(b.color) ? b.color : 'yellow', due: /^\d{4}-\d\d-\d\d$/.test(str(b.due, 10)) ? b.due : null, ack: !!b.ack });
  if (!n.title && !n.body) throw new HttpError(400, 'Wpisz treść karteczki');
  const want = tagCos(n.tag);
  for (const co of ['pk', 'rtm']) {
    const cid = n.ids[co];
    const payload = { title: n.title, body: boardBody(n), color: n.color, dueAt: n.due ? `${n.due}T12:00` : null, ackRequired: n.ack };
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
async function createVisit(b) {
  const day = str(b.day, 10); const time = /^\d\d:\d\d$/.test(str(b.time, 5)) ? b.time : '10:00';
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw new HttpError(400, 'Wybierz dzień');
  const tag = (Array.isArray(b.tag) ? b.tag : []).map(Number).filter(Boolean);
  const title = str(b.title, 200).trim() || 'Wizyta';
  const v = { title, client: str(b.client, 200).trim(), note: str(b.note, 2000).trim(), day, time, tag, meetings: {} };
  for (const co of ['pk', 'rtm']) {
    const ids = tag.map(local).filter((x) => x.co === co).map((x) => x.id);
    if (!ids.length) continue;
    const r = await crm(co, 'POST', 'ws/0/meetings', { title: v.client ? `${title} · ${v.client}` : title, meetingAt: localMs(day, time), durationMin: Number(b.duration) || 60, location: v.client, attendees: ids, remindBefore: 60 });
    v.meetings[co] = r.id;
  }
  const list = getStore('my');
  v.id = nextId(list); list.push(v); setStore('my', list); invalidate();
  return { visit: v };
}
app.post('/api/visits', auth, wrap(async (req, res) => res.json(await createVisit(req.body || {}))));
app.delete('/api/visits/:id', auth, wrap(async (req, res) => {
  const list = getStore('my');
  const v = list.find((x) => x.id === Number(req.params.id));
  if (!v) throw new HttpError(404, 'Nie znaleziono wizyty');
  for (const [co, mid] of Object.entries(v.meetings || {})) await crm(co, 'DELETE', `lists/${mid}`).catch(() => {});
  setStore('my', list.filter((x) => x !== v)); invalidate();
  res.json({ ok: true });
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
  ['GET', /^files$/], ['POST', /^files$/], ['GET', /^files\/\d+$/], ['GET', /^files\/\d+\/preview$/], ['PATCH', /^files\/\d+$/], ['DELETE', /^files\/\d+$/],
  ['GET', /^attachments\/\d+$/], ['GET', /^attachments\/\d+\/preview$/],
  ['POST', /^lists\/\d+\/rsvp$/],
];
app.all(/^\/api\/crm\/(pk|rtm)\/(.+)$/, auth, wrap(async (req, res) => {
  const co = req.params[0]; const p = req.params[1];
  if (!ALLOW.some(([m, re]) => m === req.method && re.test(p))) throw new HttpError(403, 'Ta operacja nie jest dostępna z panelu');
  const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  const binary = req.method === 'GET' && /^(files\/\d+|attachments\/\d+|chat-file\/\d+)$/.test(p);
  if (binary) {
    const r = await crm(co, 'GET', p + qs, undefined, { stream: true, timeout: 120000 });
    if (!r.ok) throw new HttpError(r.status, 'Nie udało się pobrać pliku');
    ['content-type', 'content-length', 'content-disposition', 'cache-control'].forEach((h) => { const v = r.headers.get(h); if (v) res.setHeader(h, v); });
    const { Readable } = require('stream');
    return Readable.fromWeb(r.body).pipe(res);
  }
  if (req.method === 'POST' && p === 'files') {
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
const fShape = (f) => ({ id: f.id, filename: f.filename, mime: f.mime, size: f.size, description: f.description, folder: f.folder, createdAt: f.created_at });
app.get('/api/files', auth, (req, res) => res.json(db.prepare('SELECT * FROM files ORDER BY id DESC').all().map(fShape)));
app.post('/api/files', auth, (req, res, next) => upload.array('files', 20)(req, res, (err) => {
  if (err) return next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? `Plik jest za duży (max ${MAX_UPLOAD_MB} MB)` : err.message));
  const ins = db.prepare('INSERT INTO files (filename,stored_name,mime,size,description,folder,created_at) VALUES (?,?,?,?,?,?,?)');
  const ids = (req.files || []).map((f) => Number(ins.run(fileName(f), f.filename, f.mimetype || 'application/octet-stream', f.size, str(req.body?.description, 500), str(req.body?.folder, 80).trim(), now()).lastInsertRowid));
  res.json({ ok: true, ids });
}));
const fileOr404 = (id) => { const f = db.prepare('SELECT * FROM files WHERE id=?').get(Number(id)); if (!f) throw new HttpError(404, 'Nie znaleziono pliku'); return f; };
app.get('/api/files/:id', auth, wrap((req, res) => {
  const f = fileOr404(req.params.id);
  const inline = req.query.inline === '1' && /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(f.mime);
  res.setHeader('Content-Type', inline ? f.mime : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.sendFile(path.join(UPLOAD_DIR, f.stored_name));
}));
app.get('/api/files/:id/preview', auth, wrap(async (req, res) => res.json(await require('./preview').preview(UPLOAD_DIR, fileOr404(req.params.id)))));
app.patch('/api/files/:id', auth, wrap((req, res) => {
  const f = fileOr404(req.params.id);
  if (typeof req.body?.description === 'string') db.prepare('UPDATE files SET description=? WHERE id=?').run(str(req.body.description, 500), f.id);
  if (typeof req.body?.folder === 'string') db.prepare('UPDATE files SET folder=? WHERE id=?').run(str(req.body.folder, 80).trim(), f.id);
  res.json({ ok: true });
}));
app.delete('/api/files/:id', auth, wrap((req, res) => {
  const f = fileOr404(req.params.id);
  db.prepare('DELETE FROM files WHERE id=?').run(f.id);
  fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {});
  res.json({ ok: true });
}));

/* ======================= Asystent AI (agent.js) ======================= */
require('./agent')({ app, db, auth, wrap, HttpError, now, str, crm, getSnap, getStore, setStore, invalidate, CO, local, repId, RTM_OFF, UPLOAD_DIR, DIRECTOR_NAME,
  actions: { createTask, saveBoard, createVisit } });

/* ======================= strona ======================= */
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use(express.static(path.join(__dirname, 'public'), { index: false, maxAge: 0 }));
app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => {
  const st = err.status || 500;
  if (st >= 500 && st !== 502 && st !== 503) console.error(err);
  res.status(st).json({ error: st >= 500 && st !== 502 && st !== 503 ? 'Błąd serwera' : err.message });
});

app.listen(PORT, () => {
  console.log(`Panel centralny działa na porcie ${PORT}`);
  ['pk', 'rtm'].forEach((co) => { if (!CO[co].key) console.warn(`UWAGA: brak klucza dla ${CO[co].name} CRM w .env`); });
  const u = db.prepare('SELECT name FROM users LIMIT 1').get();
  setTimeout(() => { if (u || DIRECTOR_NAME) pushName(u?.name || DIRECTOR_NAME); syncGoals().catch(() => {}); }, 3000);
  // odświeżanie w tle: powiadomienia (odhaczone punkty, odpowiedzi na prośby, potwierdzenia) i cele
  setInterval(() => { getSnap('pk', true); getSnap('rtm', true); }, 2 * 60e3);
  setInterval(() => syncGoals().catch(() => {}), 10 * 60e3);
  setInterval(() => db.prepare('DELETE FROM sessions WHERE expires_at<?').run(now()), 6 * 3600e3);
});
