'use strict';
/**
 * Połączenie z Panelem centralnym (panel dyrektora sprzedaży dla Polkrys + RTM)
 *
 *  Panel łączy się z CRM-em po wewnętrznej sieci Dockera z nagłówkiem X-Hub-Key (HUB_KEY w .env).
 *  Żądania z kluczem działają jako konto „Dyrektor” (HUB_LOGIN / HUB_NAME) – dzięki temu panel korzysta
 *  ze zwykłych funkcji CRM-a: spotkania z zaproszeniami, czat, Tablica ogólna.
 *  Klucz działa tylko dla połączeń bezpośrednich z sieci prywatnej (bez nagłówka X-Forwarded-For,
 *  który dokłada brama HTTPS) – z internetu nie da się go użyć.
 *
 *  Nowe funkcje w CRM-ie:
 *   - nieobecności (urlop, zwolnienie lekarskie, szkolenie, delegacja) – kalendarz wygaszony, blokada zaproszeń
 *   - prośby o termin od dyrektora (dzień albo zakres dat) – „Do akceptacji” na Pulpicie
 *   - zadania od dyrektora z checklistą
 *   - cele zespołu i osobiste („Moje cele” na Pulpicie)
 *   - ogłoszenia z potwierdzeniem przeczytania na Tablicy ogólnej („Przeczytałem”, „Schowaj”)
 */
const crypto = require('crypto');

const TZ = process.env.CRM_TZ || 'Europe/Warsaw';
const ABS_TYPES = { urlop: 'Urlop', L4: 'Zwolnienie lekarskie', szkolenie: 'Szkolenie', delegacja: 'Delegacja', inne: 'Nieobecność' };
const REQ_KINDS = { client: 'Spotkanie u klienta', trip: 'Wspólny wyjazd w teren', office: 'Spotkanie z dyrektorem', call: 'Rozmowa telefoniczna' };

/** YYYY-MM-DD w strefie Europe/Warsaw */
const dayOf = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
/** czas lokalny (Warszawa) → ms */
function localMs(day, time = '00:00') {
  const [y, m, d] = String(day).split('-').map(Number);
  const [hh, mm] = String(time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh || 0, mm || 0);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const asLocal = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return guess - (asLocal - guess);
}
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const dm = (day) => (day ? `${day.slice(8, 10)}.${day.slice(5, 7)}` : '');

/** Co CRM udostępnia panelowi: general (ogólnie – domyślnie), medium (średnio), full (wszystko). Ustawia administrator CRM-u. */
const PRIVACY = ['general', 'medium', 'full'];
function privacyOf(db) {
  try { const v = JSON.parse(db.prepare("SELECT json FROM app_settings WHERE key='hub_privacy'").get()?.json || '"general"'); return PRIVACY.includes(v) ? v : 'general'; } catch { return 'general'; }
}

/** Poziom dostępu do asystenta Kris (kris.js): kris_level albo domyślnie administrator → full, reszta → none */
function krisLevel(u) {
  if (!u) return 'none';
  if (['none', 'basic', 'full'].includes(u.kris_level)) return u.kris_level;
  return u.is_admin || u.role === 'admin' ? 'full' : 'none';
}

/** Wczesne middleware: rozpoznanie żądań panelu (przed zabezpieczeniami i uwierzytelnianiem) */
function early({ db, now }) {
  const KEY = process.env.HUB_KEY || '';
  const isPrivate = (ip) => /^(::ffff:)?(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(ip || '') || ip === '::1';
  const keyOk = (k) => {
    if (!KEY || KEY.length < 24 || typeof k !== 'string' || k.length !== KEY.length) return false;
    return crypto.timingSafeEqual(Buffer.from(k), Buffer.from(KEY));
  };
  // konto, na które ktoś kiedyś zalogował się hasłem, należy do człowieka – nie jest kontem technicznym panelu
  const realUser = (id) => { try { return !!(db.prepare('SELECT 1 FROM login_events WHERE user_id=? AND ok=1 LIMIT 1').get(id) || db.prepare('SELECT 1 FROM sessions WHERE user_id=? LIMIT 1').get(id)); } catch { return false; } };
  // każde konto panelu ma w CRM-ie własne konto techniczne: główne konto panelu = „dyrektor”, pozostałe = „panel-<nr>”
  const hubIds = new Map();
  function hubUser(as = 'main', name = '') {
    const n = /^\d{1,9}$/.test(String(as)) ? String(as) : 'main';
    const login = n === 'main' ? (process.env.HUB_LOGIN || 'dyrektor') : `panel-${n}`;
    const cached = hubIds.get(login);
    let u = cached && db.prepare('SELECT * FROM users WHERE id=? AND is_hub=1').get(cached);
    // nigdy nie przejmuj konta prawdziwej osoby (np. ktoś ma login „dyrektor”): wtedy konto techniczne dostaje login „dyrektor-panel”
    let lg = login;
    for (let i = 1; !u && i < 30; i++) {
      const x = db.prepare('SELECT * FROM users WHERE login=?').get(lg);
      if (!x) break;
      if (x.is_hub && !realUser(x.id)) { u = x; break; }
      lg = `${login}-panel${i > 1 ? i : ''}`;
    }
    if (!u) {
      const bcrypt = require('bcryptjs');
      const r = db.prepare("INSERT INTO users (login,name,password_hash,is_admin,role,created_at) VALUES (?,?,?,1,'admin',?)")
        .run(lg, name || process.env.HUB_NAME || (n === 'main' ? 'Dyrektor sprzedaży' : 'Panel centralny'), bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10), now());
      u = db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid);
    }
    if (!u.is_hub || !u.hide_team) { db.prepare('UPDATE users SET is_hub=1, hide_team=1 WHERE id=?').run(u.id); u.is_hub = 1; u.hide_team = 1; }
    if (name && u.name !== name) { db.prepare('UPDATE users SET name=? WHERE id=?').run(name, u.id); u.name = name; }
    hubIds.set(login, u.id);
    return u;
  }
  const hdrName = (req) => { try { return decodeURIComponent(req.get('x-hub-name') || '').trim().slice(0, 100); } catch { return ''; } };
  return {
    enabled: () => KEY.length >= 24,
    hubUser,
    realUser,
    /** oznacza żądanie z panelu (przed limitem zapytań) */
    flag(req, res, next) {
      const k = req.get('x-hub-key');
      if (k !== undefined) {
        if (!keyOk(k) || !isPrivate(req.socket.remoteAddress) || req.get('x-forwarded-for')) return res.status(403).json({ error: 'Brak dostępu' });
        req.hub = true;
      }
      next();
    },
    /** po uwierzytelnianiu: żądanie panelu działa jako konto „Dyrektor” */
    user(req, res, next) {
      if (req.hub) {
        // okno asystenta Kris w CRM-ie: panel wraca do CRM-u w imieniu osoby, która rozmawia z asystentem –
        // działa jak ta osoba (jej uprawnienia), tylko gdy ma dostęp do asystenta (users.kris_level, kris.js)
        const ka = req.get('x-kris-as');
        if (ka !== undefined) {
          const u = /^\d{1,9}$/.test(ka) ? db.prepare('SELECT * FROM users WHERE id=?').get(Number(ka)) : null;
          const lv = krisLevel(u);
          // Panel centralny (konto kierownictwa) może zlecić zmianę w imieniu wskazanej osoby – po zatwierdzeniu w panelu
          const fromPanel = req.get('x-kris-panel') === '1';
          if (!u || u.is_hub || u.status === 'pending' || (lv === 'none' && !fromPanel)) return res.status(403).json({ error: 'Ta osoba nie ma dostępu do asystenta' });
          req.user = u; req.kris = lv;
          return next();
        }
        req.user = hubUser(req.get('x-hub-as'), hdrName(req));
        // asystent Kris w Panelu centralnym (konta kierownictwa, nie „Tylko podgląd”): pełny odczyt tego CRM-u, niezależnie od „Co widzi Panel centralny”
        if (req.get('x-kris-panel') === '1') { req.kris = 'panel'; return next(); }
        // osoba ma panel otwarty w przeglądarce → w CRM-ie widać ją jako dostępną (np. na czacie)
        if (req.get('x-hub-live') === '1') db.prepare('UPDATE users SET last_seen=? WHERE id=?').run(now(), req.user.id);
        // poziom „ogólny” i „średni”: panel nie czyta klientów, notatek ani załączników klientów
        if (req.method === 'GET' && privacyOf(db) !== 'full' && /^\/api\/(clients|notes|attachments|client-|complaint-files|offers|search)/.test(req.originalUrl)) return res.status(403).json({ error: 'Ten CRM udostępnia panelowi tylko dane ogólne' });
      }
      next();
    },
  };
}

module.exports = function hub({ app, db, auth, wrap, HttpError, now, notifyUser, getCore, hubMw, getProj, getRoutes, getLists }) {
  let geoAt = 0;
  const str = (v, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '');
  const addCol = (table, name, def) => { if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`); };
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_absences (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL DEFAULT 'urlop', from_day TEXT NOT NULL, to_day TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
      created_by INTEGER, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_abs_user ON user_absences(user_id, to_day);
    CREATE TABLE IF NOT EXISTS hub_requests (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'client', mode TEXT NOT NULL DEFAULT 'day', d1 TEXT NOT NULL, d2 TEXT, time TEXT,
      client TEXT NOT NULL DEFAULT '', client_id INTEGER, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
      fin_day TEXT, fin_time TEXT, msg TEXT NOT NULL DEFAULT '', meeting_id INTEGER,
      created_at INTEGER NOT NULL, answered_at INTEGER);
    CREATE TABLE IF NOT EXISTS hub_tasks (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', due_day TEXT, created_at INTEGER NOT NULL, done_at INTEGER, cancelled INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS hub_task_items (
      id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES hub_tasks(id) ON DELETE CASCADE,
      text TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, done_at INTEGER);
    CREATE TABLE IF NOT EXISTS hub_goals (
      id INTEGER PRIMARY KEY, ext_id TEXT NOT NULL UNIQUE, scope TEXT NOT NULL DEFAULT 'team', user_id INTEGER,
      title TEXT NOT NULL, target REAL, unit TEXT NOT NULL DEFAULT '', current REAL NOT NULL DEFAULT 0, due_day TEXT, note TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS board_acks (note_id INTEGER NOT NULL REFERENCES board_notes(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (note_id, user_id));
    CREATE TABLE IF NOT EXISTS board_hidden (note_id INTEGER NOT NULL REFERENCES board_notes(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, PRIMARY KEY (note_id, user_id));
  `);
  addCol('users', 'is_hub', 'INTEGER NOT NULL DEFAULT 0');
  addCol('users', 'hide_team', 'INTEGER NOT NULL DEFAULT 0'); // osoba ukryta w zakładce „Zespół” (np. dyrektor spoza zespołu)
  // naprawa: wcześniejsze wersje mogły zamienić w konto techniczne panelu konto prawdziwej osoby z loginem „dyrektor”
  // (znikała z listy użytkowników, a jej klienci byli „bez opiekuna”) – oddajemy jej zwykłe konto
  for (const x of db.prepare('SELECT id, login, name FROM users WHERE is_hub=1').all()) {
    if (!hubMw.realUser(x.id)) continue;
    db.prepare('UPDATE users SET is_hub=0, hide_team=0 WHERE id=?').run(x.id);
    console.log(`hub: przywrócono zwykłe konto ${x.login} (id ${x.id}, obecna nazwa „${x.name}” – sprawdź imię i nazwisko w Administracji)`);
  }
  addCol('board_notes', 'ack_required', 'INTEGER NOT NULL DEFAULT 0');
  addCol('hub_tasks', 'from_id', 'INTEGER'); // które konto panelu wysłało (dyrektor, prezes…)
  addCol('hub_requests', 'from_id', 'INTEGER');
  // wynik zadania podany przez handlowca: '' (brak), done, half (w połowie), wont (nie wykonam) + jego notatki
  addCol('hub_tasks', 'outcome', "TEXT NOT NULL DEFAULT ''");
  db.exec(`CREATE TABLE IF NOT EXISTS hub_task_notes (id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES hub_tasks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL, body TEXT NOT NULL, outcome TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`);
  const core = () => getCore();
  const hasTable = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  const uname = (id) => db.prepare('SELECT name FROM users WHERE id=?').get(id)?.name || '';
  const hubName = () => { try { return hubMw.hubUser().name; } catch { return 'Dyrektor'; } };
  const needHub = (req, res, next) => (req.hub ? next() : res.status(403).json({ error: 'Tylko dla panelu centralnego' }));
  const push = (uid, p) => notifyUser(uid, p).catch(() => {});

  /* ======================= Nieobecności ======================= */
  const absShape = (a) => ({ id: a.id, userId: a.user_id, user: uname(a.user_id), type: a.type, typeName: ABS_TYPES[a.type] || 'Nieobecność', from: a.from_day, to: a.to_day, note: a.note });
  const absentOn = (userId, day) => db.prepare('SELECT * FROM user_absences WHERE user_id=? AND from_day<=? AND to_day>=?').get(userId, day, day);
  app.get('/api/absences', auth, (req, res) => {
    const since = dayOf(now() - 31 * 864e5);
    res.json(db.prepare('SELECT * FROM user_absences WHERE to_day>=? ORDER BY from_day').all(since).map(absShape));
  });
  app.post('/api/absences', auth, wrap((req, res) => {
    const b = req.body || {};
    const uid = b.userId ? Number(b.userId) : req.user.id;
    if (uid !== req.user.id && !core().isAdmin(req.user)) throw new HttpError(403, 'Nieobecność innej osoby ustawia administrator');
    if (!db.prepare('SELECT 1 FROM users WHERE id=?').get(uid)) throw new HttpError(400, 'Nie ma takiego użytkownika');
    const from = str(b.from, 10); const to = str(b.to, 10) || from;
    if (!DAY_RE.test(from) || !DAY_RE.test(to) || to < from) throw new HttpError(400, 'Podaj poprawne daty od–do');
    const type = ABS_TYPES[b.type] ? b.type : 'urlop';
    const r = db.prepare('INSERT INTO user_absences (user_id,type,from_day,to_day,note,created_by,created_at) VALUES (?,?,?,?,?,?,?)').run(uid, type, from, to, str(b.note, 300).trim(), req.user.id, now());
    res.json(absShape(db.prepare('SELECT * FROM user_absences WHERE id=?').get(r.lastInsertRowid)));
  }));
  app.delete('/api/absences/:id', auth, wrap((req, res) => {
    const a = db.prepare('SELECT * FROM user_absences WHERE id=?').get(Number(req.params.id));
    if (!a) throw new HttpError(404, 'Nie znaleziono');
    if (a.user_id !== req.user.id && !core().isAdmin(req.user)) throw new HttpError(403, 'Brak uprawnień');
    db.prepare('DELETE FROM user_absences WHERE id=?').run(a.id);
    res.json({ ok: true });
  }));

  /* ======================= Ogłoszenia z potwierdzeniem (Tablica ogólna) ======================= */
  app.post('/api/board/:id/ack', auth, wrap((req, res) => {
    const n = db.prepare("SELECT * FROM board_notes WHERE id=? AND scope='public'").get(Number(req.params.id));
    if (!n) throw new HttpError(404, 'Nie znaleziono karteczki');
    db.prepare('INSERT OR IGNORE INTO board_acks (note_id,user_id,at) VALUES (?,?,?)').run(n.id, req.user.id, now());
    res.json({ ok: true });
  }));
  app.post('/api/board/:id/hide', auth, wrap((req, res) => {
    const n = db.prepare("SELECT * FROM board_notes WHERE id=? AND scope='public'").get(Number(req.params.id));
    if (!n) throw new HttpError(404, 'Nie znaleziono karteczki');
    if (req.body?.hidden === false) db.prepare('DELETE FROM board_hidden WHERE note_id=? AND user_id=?').run(n.id, req.user.id);
    else db.prepare('INSERT OR IGNORE INTO board_hidden (note_id,user_id) VALUES (?,?)').run(n.id, req.user.id);
    res.json({ ok: true });
  }));
  /** dodatkowe pola karteczki (wywoływane z board.js) */
  function boardExtra(n, u) {
    const acks = n.ack_required ? db.prepare('SELECT user_id, at FROM board_acks WHERE note_id=?').all(n.id) : [];
    return {
      ackRequired: !!n.ack_required, ackedByMe: acks.some((a) => a.user_id === u.id), ackCount: acks.length,
      hiddenByMe: !!db.prepare('SELECT 1 FROM board_hidden WHERE note_id=? AND user_id=?').get(n.id, u.id),
    };
  }

  /* ======================= Prośby o termin ======================= */
  const reqShape = (q) => ({
    id: q.id, userId: q.user_id, kind: q.kind, kindName: REQ_KINDS[q.kind] || 'Spotkanie', mode: q.mode, d1: q.d1, d2: q.d2, time: q.time,
    client: q.client, clientId: q.client_id, note: q.note, status: q.status, finDay: q.fin_day, finTime: q.fin_time, msg: q.msg, meetingId: q.meeting_id,
    createdAt: q.created_at, answeredAt: q.answered_at, fromId: q.from_id || null, from: (q.from_id && uname(q.from_id)) || hubName(),
  });
  /** spotkanie w kalendarzu handlowca, dyrektor jako uczestnik (zaakceptowany) */
  function meetingFor(q, day, time) {
    const t = now();
    const at = localMs(day, time || '10:00');
    const hubU = (q.from_id && db.prepare('SELECT * FROM users WHERE id=? AND is_hub=1').get(q.from_id)) || hubMw.hubUser();
    const cid = q.client_id && db.prepare('SELECT id FROM clients WHERE id=?').get(q.client_id) ? q.client_id : null;
    const title = q.kind === 'office' ? `Spotkanie z ${hubU.name}` : `${REQ_KINDS[q.kind] || 'Spotkanie'} · ${hubU.name}`;
    const r = db.prepare(`INSERT INTO lists (owner_id,kind,client_id,title,meeting_at,duration_min,location,remind_before,remind_sent,created_by,created_at,updated_at,note)
      VALUES (?,'meeting',?,?,?,60,?,30,?,?,?,?,'')`).run(q.user_id, cid, title, at, cid ? '' : q.client, at <= t ? 1 : 0, q.user_id, t, t);
    const id = Number(r.lastInsertRowid);
    db.prepare("INSERT OR IGNORE INTO meeting_attendees (meeting_id,user_id,status,remind_sent,invited_by,created_at) VALUES (?,?,'accepted',1,?,?)").run(id, hubU.id, q.user_id, t);
    return id;
  }
  const checkFree = (uid, day) => {
    const a = absentOn(uid, day);
    if (a) throw new HttpError(400, `${uname(uid)}: ${ABS_TYPES[a.type] || 'nieobecność'} ${dm(a.from_day)}–${dm(a.to_day)} – wybierz inny dzień`);
  };

  /* ======================= Pulpit handlowca: wszystko od dyrektora ======================= */
  const taskShape = (t) => ({
    id: t.id, userId: t.user_id, title: t.title, note: t.note, due: t.due_day, createdAt: t.created_at, fromId: t.from_id || null, from: (t.from_id && uname(t.from_id)) || hubName(), doneAt: t.done_at, cancelled: !!t.cancelled, outcome: t.outcome || (t.done_at ? 'done' : ''),
    notes: db.prepare('SELECT id, user_id, body, outcome, created_at FROM hub_task_notes WHERE task_id=? ORDER BY id').all(t.id).map((n) => ({ id: n.id, userId: n.user_id, name: uname(n.user_id), body: n.body, outcome: n.outcome, at: n.created_at })),
    items: db.prepare('SELECT id, text, done_at FROM hub_task_items WHERE task_id=? ORDER BY position, id').all(t.id).map((i) => ({ id: i.id, text: i.text, doneAt: i.done_at })),
  });
  const goalShape = (g) => ({ id: g.id, extId: g.ext_id, scope: g.scope, userId: g.user_id, title: g.title, target: g.target, unit: g.unit, current: g.current, due: g.due_day, note: g.note });

  app.get('/api/hub-me', auth, wrap((req, res) => {
    const u = req.user;
    const today = dayOf(now());
    const reqs = db.prepare("SELECT * FROM hub_requests WHERE user_id=? AND (status IN ('pending','counter') OR answered_at>?) ORDER BY id DESC").all(u.id, now() - 3 * 864e5).map(reqShape);
    const tasks = db.prepare('SELECT * FROM hub_tasks WHERE user_id=? AND cancelled=0 AND (done_at IS NULL OR done_at>?) ORDER BY done_at IS NOT NULL, COALESCE(due_day,\'9999\'), id').all(u.id, now() - 3 * 864e5).map(taskShape);
    const goals = db.prepare("SELECT * FROM hub_goals WHERE scope='team' OR user_id=? ORDER BY scope DESC, id").all(u.id).map(goalShape);
    const unacked = db.prepare(`SELECT n.id, n.title, n.body, n.created_at, n.author_id FROM board_notes n WHERE n.scope='public' AND n.ack_required=1 AND n.done=0
      AND NOT EXISTS (SELECT 1 FROM board_acks a WHERE a.note_id=n.id AND a.user_id=?) ORDER BY n.id DESC`).all(u.id)
      .map((n) => ({ id: n.id, title: n.title, body: n.body.slice(0, 300), at: n.created_at, author: uname(n.author_id) }));
    const away = db.prepare('SELECT * FROM user_absences WHERE user_id=? AND to_day>=? ORDER BY from_day LIMIT 3').all(u.id, today).map(absShape);
    res.json({ hubName: hubName(), requests: reqs, tasks, goals, unacked, away, today, isHub: !!u.is_hub });
  }));
  app.post('/api/hub-req/:id', auth, wrap((req, res) => {
    const q = db.prepare('SELECT * FROM hub_requests WHERE id=? AND user_id=?').get(Number(req.params.id), req.user.id);
    if (!q) throw new HttpError(404, 'Nie znaleziono prośby');
    if (!['pending', 'counter'].includes(q.status)) throw new HttpError(400, 'Na tę prośbę już odpowiedziano');
    const b = req.body || {};
    const msg = str(b.msg, 500).trim();
    if (b.action === 'decline') {
      db.prepare("UPDATE hub_requests SET status='declined', msg=?, answered_at=? WHERE id=?").run(msg, now(), q.id);
      return res.json(reqShape(db.prepare('SELECT * FROM hub_requests WHERE id=?').get(q.id)));
    }
    const day = str(b.day, 10); const time = TIME_RE.test(str(b.time, 5)) ? b.time : (q.time || '10:00');
    if (!DAY_RE.test(day)) throw new HttpError(400, 'Wybierz dzień');
    if (day < dayOf(now())) throw new HttpError(400, 'Ten dzień już minął');
    checkFree(req.user.id, day);
    if (b.action === 'counter') {
      db.prepare("UPDATE hub_requests SET status='counter', fin_day=?, fin_time=?, msg=?, answered_at=? WHERE id=?").run(day, time, msg, now(), q.id);
    } else {
      if (q.mode === 'range' && (day < q.d1 || day > q.d2)) throw new HttpError(400, `Wybierz dzień z zakresu ${dm(q.d1)}–${dm(q.d2)} albo zaproponuj inny termin`);
      const mid = meetingFor(q, day, time);
      db.prepare("UPDATE hub_requests SET status='accepted', fin_day=?, fin_time=?, msg=?, answered_at=?, meeting_id=? WHERE id=?").run(day, time, msg, now(), mid, q.id);
    }
    res.json(reqShape(db.prepare('SELECT * FROM hub_requests WHERE id=?').get(q.id)));
  }));
  app.post('/api/hub-task-item/:id', auth, wrap((req, res) => {
    const it = db.prepare('SELECT i.*, t.user_id FROM hub_task_items i JOIN hub_tasks t ON t.id=i.task_id WHERE i.id=?').get(Number(req.params.id));
    if (!it || it.user_id !== req.user.id) throw new HttpError(404, 'Nie znaleziono');
    db.prepare('UPDATE hub_task_items SET done_at=? WHERE id=?').run(req.body?.done === false ? null : now(), it.id);
    const left = db.prepare('SELECT COUNT(*) n FROM hub_task_items WHERE task_id=? AND done_at IS NULL').get(it.task_id).n;
    db.prepare("UPDATE hub_tasks SET done_at=?, outcome=CASE WHEN ? THEN '' ELSE 'done' END WHERE id=?").run(left ? null : now(), left ? 1 : 0, it.task_id);
    res.json(taskShape(db.prepare('SELECT * FROM hub_tasks WHERE id=?').get(it.task_id)));
  }));
  app.post('/api/hub-task/:id/done', auth, wrap((req, res) => {
    const t = db.prepare('SELECT * FROM hub_tasks WHERE id=? AND user_id=?').get(Number(req.params.id), req.user.id);
    if (!t) throw new HttpError(404, 'Nie znaleziono');
    const done = req.body?.done !== false;
    db.prepare("UPDATE hub_tasks SET done_at=?, outcome=? WHERE id=?").run(done ? now() : null, done ? 'done' : '', t.id);
    if (done) db.prepare('UPDATE hub_task_items SET done_at=COALESCE(done_at, ?) WHERE task_id=?').run(now(), t.id);
    res.json(taskShape(db.prepare('SELECT * FROM hub_tasks WHERE id=?').get(t.id)));
  }));

  // raport handlowca do zadania: wynik (wykonane / w połowie / nie wykonam / jeszcze nie) i notatka – trafia do nadawcy w panelu
  const OUTCOME_N = { done: 'wykonane', half: 'wykonane w połowie', wont: 'nie wykonam', '': 'jeszcze nie zrobione' };
  app.post('/api/hub-task/:id/report', auth, wrap((req, res) => {
    const t = db.prepare('SELECT * FROM hub_tasks WHERE id=? AND user_id=?').get(Number(req.params.id), req.user.id);
    if (!t) throw new HttpError(404, 'Nie znaleziono zadania');
    const b = req.body || {};
    const has = b.outcome !== undefined && b.outcome !== null;
    const oc = has ? String(b.outcome) : t.outcome;
    if (!(oc in OUTCOME_N)) throw new HttpError(400, 'Zły stan zadania');
    const note = str(b.note, 2000).trim();
    if (!note && (!has || oc === t.outcome)) throw new HttpError(400, 'Wybierz stan albo napisz notatkę');
    const at = now();
    db.prepare('UPDATE hub_tasks SET outcome=?, done_at=? WHERE id=?').run(oc, oc === 'done' || oc === 'wont' ? (t.done_at || at) : null, t.id);
    if (oc === 'done') db.prepare('UPDATE hub_task_items SET done_at=COALESCE(done_at, ?) WHERE task_id=?').run(at, t.id);
    if (note || oc !== t.outcome) db.prepare('INSERT INTO hub_task_notes (task_id,user_id,body,outcome,created_at) VALUES (?,?,?,?,?)').run(t.id, req.user.id, note, oc !== t.outcome ? oc : '', at);
    const to = (t.from_id && db.prepare('SELECT id FROM users WHERE id=? AND is_hub=1').get(t.from_id)?.id) || hubMw.hubUser()?.id;
    if (to) push(to, { title: `📝 ${req.user.name}: ${t.title}`.slice(0, 120), body: [oc !== t.outcome ? `Stan: ${OUTCOME_N[oc]}` : '', note].filter(Boolean).join(' · ').slice(0, 300), url: '/', tag: `task-${t.id}` });
    res.json(taskShape(db.prepare('SELECT * FROM hub_tasks WHERE id=?').get(t.id)));
  }));

  /* ======================= Co widzi panel (ustawia administrator CRM-u, nie panel) ======================= */
  app.get('/api/hub-privacy', auth, (req, res) => res.json({ level: privacyOf(db), enabled: hubMw.enabled() }));
  app.put('/api/hub-privacy', auth, wrap((req, res) => {
    if (req.hub || req.user.is_hub) throw new HttpError(403, 'Panel nie może sam zmieniać tego ustawienia');
    if (!core().isAdmin(req.user)) throw new HttpError(403, 'Tylko administrator');
    const v = req.body?.level;
    if (!PRIVACY.includes(v)) throw new HttpError(400, 'Nieznany poziom');
    db.prepare("INSERT INTO app_settings (key,json) VALUES ('hub_privacy',?) ON CONFLICT(key) DO UPDATE SET json=excluded.json").run(JSON.stringify(v));
    res.json({ ok: true, level: v });
  }));

  /* ======================= API panelu (tylko z kluczem) ======================= */
  app.get('/api/hub/ping', needHub, (req, res) => res.json({ ok: true, hubUserId: req.user.id, hubName: req.user.name, offers: hasTable('offers') }));
  app.patch('/api/hub/me', needHub, wrap((req, res) => {
    const name = str(req.body?.name, 100).trim();
    if (name) db.prepare('UPDATE users SET name=? WHERE id=?').run(name, req.user.id);
    res.json({ ok: true });
  }));

  /** Wszystko, czego panel potrzebuje, w jednym zapytaniu. from/to = zakres kalendarza i statystyk (ms) */
  app.get('/api/hub/snapshot', needHub, wrap((req, res) => {
    const t = now();
    const from = Number(req.query.from) || t - 120 * 864e5;
    const to = Number(req.query.to) || t + 62 * 864e5;
    const hubId = req.user.id;
    const users = db.prepare("SELECT id, login, name, role, is_admin, status, parent_id, last_seen, email, is_hub, hide_team FROM users ORDER BY name").all();
    const sess = new Map(db.prepare('SELECT user_id, MAX(last_seen) t FROM sessions GROUP BY user_id').all().map((x) => [x.user_id, x.t]));
    const rolesMap = Object.fromEntries(core().rolesList().map((r) => [r.key, r.name]));
    const userRows = users.map((u) => {
      const role = u.is_admin ? 'admin' : u.role || 'sales';
      return { id: u.id, login: u.login, name: u.name, role, roleName: rolesMap[role] || role, status: u.status, parentId: u.parent_id || null, hub: !!u.is_hub, hideTeam: !!u.hide_team, lastSeen: Math.max(u.last_seen || 0, sess.get(u.id) || 0) || null };
    });
    const absences = db.prepare('SELECT * FROM user_absences WHERE to_day>=? ORDER BY from_day').all(dayOf(t - 60 * 864e5)).map(absShape);

    // kalendarz: spotkania (organizator + uczestnicy), zadania, przypomnienia, trasy
    const events = [];
    const meetRows = db.prepare(`SELECT m.*, c.name AS client_name, c.city, (SELECT COUNT(*) FROM list_items x WHERE x.list_id=m.id AND x.done=1) AS ticks
      FROM lists m LEFT JOIN clients c ON c.id=m.client_id WHERE m.kind='meeting' AND COALESCE(m.is_event,0)=0 AND m.meeting_at BETWEEN ? AND ?`).all(from, to);
    const att = db.prepare('SELECT meeting_id, user_id, status FROM meeting_attendees');
    const attMap = new Map(); att.all().forEach((a) => { if (!attMap.has(a.meeting_id)) attMap.set(a.meeting_id, []); attMap.get(a.meeting_id).push(a); });
    for (const m of meetRows) {
      const a = attMap.get(m.id) || [];
      const ppl = [m.owner_id, ...a.filter((x) => x.status !== 'declined').map((x) => x.user_id)];
      const base = { type: 'meeting', id: m.id, title: m.title, at: m.meeting_at, end: m.meeting_at + (m.duration_min || 60) * 60e3, clientId: m.client_id, clientName: m.client_name || m.location || '', city: m.city || '',
        note: (m.note || '').slice(0, 400), hasNote: !!(m.note || '').trim() || m.ticks > 0, ownerId: m.owner_id, withHub: ppl.includes(hubId) || m.owner_id === hubId,
        attendees: a.map((x) => ({ userId: x.user_id, status: x.status })), ...(m.video_room ? { video: true, ...(ppl.includes(hubId) || m.owner_id === hubId ? { room: m.video_room } : {}) } : {}) };
      [...new Set(ppl)].forEach((uid) => events.push({ ...base, userId: uid, pending: uid !== m.owner_id && a.find((x) => x.user_id === uid)?.status === 'invited' }));
    }
    db.prepare(`SELECT i.id, i.text, i.due_at, c.id AS cid, c.name AS client_name, c.owner_id FROM checklist_items i JOIN clients c ON c.id=i.client_id
      WHERE i.done=0 AND i.due_at IS NOT NULL AND (i.due_at BETWEEN ? AND ? OR i.due_at < ?)`).all(from, to, t)
      .forEach((i) => events.push({ type: 'task', id: `c${i.id}`, title: i.text, at: i.due_at, clientId: i.cid, clientName: i.client_name, userId: i.owner_id, overdue: i.due_at < t }));
    db.prepare(`SELECT li.id, li.text, li.due_at, l.owner_id, c.name AS client_name, c.id AS cid FROM list_items li JOIN lists l ON l.id=li.list_id LEFT JOIN clients c ON c.id=COALESCE(li.client_id, l.client_id)
      WHERE l.kind='meeting' AND li.done=0 AND li.due_at IS NOT NULL AND (li.due_at BETWEEN ? AND ? OR li.due_at < ?)`).all(from, to, t) // listy zadań są prywatne
      .forEach((i) => events.push({ type: 'task', id: `l${i.id}`, title: i.text, at: i.due_at, clientId: i.cid || null, clientName: i.client_name || '', userId: i.owner_id, overdue: i.due_at < t }));
    db.prepare(`SELECT r.*, c.name AS client_name, c.id AS cid, c.owner_id, c.bok_id FROM reminders r JOIN clients c ON c.id=r.client_id
      WHERE r.done=0 AND (r.remind_at BETWEEN ? AND ? OR r.remind_at < ?)`).all(from, to, t)
      .forEach((r) => events.push({ type: 'reminder', id: r.id, title: r.title, at: r.remind_at, clientId: r.cid, clientName: r.client_name, userId: core().reminderTarget(r), overdue: r.remind_at < t }));

    // trasy
    const routeRows = db.prepare('SELECT * FROM routes WHERE (plan_date BETWEEN ? AND ?) OR status=\'active\' ORDER BY plan_date, depart_time').all(dayOf(from), dayOf(to));
    const routes = routeRows.map((r) => ({
      id: r.id, userId: r.owner_id, title: r.title, day: r.plan_date, depart: r.depart_time, status: r.status, shared: !!r.shared, startedAt: r.started_at, finishedAt: r.finished_at, start: r.start_label,
      stops: db.prepare('SELECT s.status, s.visit_min, s.arrived_at, s.done_at, s.appt_at, s.is_new, c.name, c.city FROM route_stops s JOIN clients c ON c.id=s.client_id WHERE s.route_id=? ORDER BY s.position, s.id').all(r.id)
        .map((s) => ({ name: s.name, city: s.city, status: s.status, visitMin: s.visit_min, arrivedAt: s.arrived_at, doneAt: s.done_at, apptAt: s.appt_at, isNew: !!s.is_new })),
    }));

    // klienci
    const lastNote = new Map(db.prepare('SELECT client_id, MAX(created_at) t FROM client_notes GROUP BY client_id').all().map((x) => [x.client_id, x.t]));
    const noteCnt = new Map(db.prepare('SELECT client_id, COUNT(*) n FROM client_notes GROUP BY client_id').all().map((x) => [x.client_id, x.n]));
    const clients = db.prepare('SELECT id, name, city, voivodeship, country, owner_id, bok_id, stage, status, group_key, phone, created_at, updated_at, lat, lng FROM clients').all()
      .map((c) => ({ id: c.id, name: c.name, city: c.city, region: c.voivodeship, country: c.country, ownerId: c.owner_id, bokId: c.bok_id, stage: c.stage, status: c.status, group: c.group_key, phone: c.phone, createdAt: c.created_at, lastNote: lastNote.get(c.id) || null, notes: noteCnt.get(c.id) || 0, lat: c.lat, lng: c.lng }));
    if (t - geoAt > 10 * 60e3) { geoAt = t; try { getRoutes?.()?.geoMissing(); } catch (e) { console.error('hub geo', e.message); } }

    // notatki u klientów
    const feed = db.prepare(`SELECT n.id, n.body, n.kind, n.created_at, n.author_id, c.id AS cid, c.name, c.city FROM client_notes n JOIN clients c ON c.id=n.client_id
      WHERE n.created_at>? ORDER BY n.id DESC LIMIT 400`).all(from)
      .map((n) => ({ id: n.id, at: n.created_at, userId: n.author_id, clientId: n.cid, clientName: n.name, city: n.city, kind: n.kind, text: n.body.slice(0, 600) }));

    // statystyki dzienne na osobę (raporty tydzień / miesiąc / kwartał)
    const stats = {};
    const bump = (uid, ms, key) => { if (!uid) return; const k = `${uid}|${dayOf(ms)}`; (stats[k] ||= { userId: uid, day: dayOf(ms), meetings: 0, notes: 0, offers: 0, clients: 0, leads: 0 })[key]++; };
    db.prepare("SELECT owner_id, meeting_at FROM lists WHERE kind='meeting' AND COALESCE(is_event,0)=0 AND meeting_at BETWEEN ? AND ?").all(from, to).forEach((m) => bump(m.owner_id, m.meeting_at, 'meetings'));
    db.prepare('SELECT author_id, created_at FROM client_notes WHERE created_at BETWEEN ? AND ?').all(from, to).forEach((n) => bump(n.author_id, n.created_at, 'notes'));
    db.prepare('SELECT owner_id, stage, created_at FROM clients WHERE created_at BETWEEN ? AND ?').all(from, to).forEach((c) => bump(c.owner_id, c.created_at, c.stage === 'lead' ? 'leads' : 'clients'));
    if (hasTable('offers')) db.prepare('SELECT owner_id, created_at FROM offers WHERE created_at BETWEEN ? AND ?').all(from, to).forEach((o) => bump(o.owner_id, o.created_at, 'offers'));

    // reklamacje
    const um = new Map(users.map((u) => [u.id, u.name]));
    const complaints = db.prepare("SELECT k.*, c.name AS cname, c.owner_id FROM complaints k LEFT JOIN clients c ON c.id=k.client_id WHERE k.status<>'closed' OR k.updated_at>? ORDER BY k.id DESC").all(Math.min(from, t - 120 * 864e5))
      .map((k) => ({ id: k.id, number: k.number, clientId: k.client_id, clientName: k.cname || k.client_name || '', description: k.description.slice(0, 400), status: k.status, ownerId: k.owner_id || null,
        assigneeId: k.assignee_id, assignee: um.get(k.assignee_id) || '', createdBy: um.get(k.created_by) || '', createdAt: k.created_at, occurredAt: k.occurred_at, dueAt: k.due_at || null, resolvedAt: k.resolved_at || null, resolution: k.resolution || '' }));

    // Tablica ogólna (z potwierdzeniami)
    const board = db.prepare("SELECT * FROM board_notes WHERE scope='public' AND (done=0 OR done_at>?) ORDER BY id DESC LIMIT 200").all(t - 30 * 864e5).map((n) => ({
      id: n.id, title: n.title, body: n.body.slice(0, 1000), color: n.color, style: n.style, pinned: !!n.pinned, authorId: n.author_id, author: um.get(n.author_id) || '', assigneeId: n.assignee_id, dueAt: n.due_at, done: !!n.done, createdAt: n.created_at,
      ackRequired: !!n.ack_required, acks: db.prepare('SELECT user_id, at FROM board_acks WHERE note_id=?').all(n.id).map((a) => ({ userId: a.user_id, at: a.at })),
      hidden: db.prepare('SELECT user_id FROM board_hidden WHERE note_id=?').all(n.id).map((h) => h.user_id),
    }));

    // zaległe na osobę (teraz)
    const overdue = {};
    db.prepare('SELECT c.owner_id u, COUNT(*) n FROM checklist_items i JOIN clients c ON c.id=i.client_id WHERE i.done=0 AND i.due_at<? GROUP BY c.owner_id').all(t).forEach((x) => { overdue[x.u] = (overdue[x.u] || 0) + x.n; });

    // poziom udostępniania: przy „ogólnym” i „średnim” panel dostaje tylko terminy i liczby do celów, bez treści
    const lvl = privacyOf(db);
    const complaintsOpen = complaints.filter((k) => k.status !== 'closed').length;
    const owners = [...new Set(clients.map((c) => c.ownerId).filter(Boolean))];
    const hubSet = new Set(users.filter((u) => u.is_hub).map((u) => u.id)); // sprawy przypisane osobom z panelu widać zawsze
    // Prezes: panel nie widzi jego kalendarza, tras, notatek ani statystyk (chyba że spotkanie z udziałem konta panelu)
    const boss = core().bossIds();
    if (boss.size) {
      const bossMeet = new Set(events.filter((e) => e.type === 'meeting' && boss.has(e.ownerId) && !e.withHub).map((e) => e.id));
      events.splice(0, events.length, ...events.filter((e) => !(boss.has(e.userId) && !e.withHub) && !(e.type === 'meeting' && bossMeet.has(e.id))));
      routes.splice(0, routes.length, ...routes.filter((r) => !boss.has(r.userId)));
      feed.splice(0, feed.length, ...feed.filter((n) => !boss.has(n.userId)));
      for (const k of Object.keys(stats)) if (boss.has(stats[k].userId)) delete stats[k];
      for (const k of Object.keys(overdue)) if (boss.has(Number(k))) delete overdue[k];
      userRows.forEach((u) => { if (boss.has(u.id)) { u.lastSeen = null; u.boss = true; } });
    }
    let out = { userRows, events, routes, clients, feed, stats: Object.values(stats), complaints, overdue };
    if (lvl !== 'full') {
      const gen = lvl === 'general';
      out = {
        userRows: userRows.map((u) => ({ ...u, lastSeen: null })),
        events: events.filter((e) => e.type === 'meeting' || hubSet.has(e.userId)).map((e) => (e.withHub ? e : { ...e, note: '', hasNote: false, ...(gen ? { title: 'Spotkanie', clientId: null, clientName: '' } : {}) })),
        routes, // trasy z nazwami klientów na każdym poziomie
        // klienci: „średnio” – lista bez telefonów i notatek; „ogólnie” – tylko punkty na mapie (bez nazw, ok. 1 km dokładności) do liczenia postępu
        clients: gen
          ? clients.map((c, i) => ({ id: -(i + 1), anon: true, name: '', city: '', region: c.region, ownerId: c.ownerId, stage: c.stage, status: c.status, createdAt: c.createdAt, lastNote: c.lastNote, notes: 0, lat: c.lat == null ? null : Math.round(c.lat * 100) / 100, lng: c.lng == null ? null : Math.round(c.lng * 100) / 100 }))
          : clients.map((c) => ({ ...c, phone: '', notes: 0 })),
        feed: [], overdue: {},
        stats: Object.values(stats).map((x) => ({ ...x, notes: 0, offers: 0 })),
        complaints: gen ? [] : complaints.map((k) => ({ ...k, description: '', resolution: '' })),
      };
    }
    res.json({
      ideas: getProj?.()?.hubIdeas() || [],
      sharedProjects: (() => { try { return getProj?.()?.sharedForHub() || []; } catch (e) { console.error('hub shared', e.message); return []; } })(),
      now: t, from, to, privacy: lvl, owners, complaintsOpen, hubUserId: hubId, offers: lvl === 'full' && hasTable('offers'), users: out.userRows, absences, events: out.events, routes: out.routes, clients: out.clients, feed: out.feed, stats: out.stats, complaints: out.complaints, board, overdue: out.overdue,
      requests: db.prepare('SELECT * FROM hub_requests ORDER BY id DESC LIMIT 300').all().map(reqShape),
      tasks: db.prepare('SELECT * FROM hub_tasks ORDER BY id DESC LIMIT 300').all().map(taskShape),
      goals: db.prepare('SELECT * FROM hub_goals').all().map(goalShape),
      statuses: [...new Set(['Potencjalny', 'Aktywny', 'Wstrzymany', 'Zakończony', ...db.prepare("SELECT DISTINCT status s FROM clients WHERE status<>''").all().map((x) => x.s)])],
    });
  }));

  app.post('/api/hub/requests', needHub, wrap((req, res) => {
    const b = req.body || {};
    const uid = Number(b.userId);
    const u = db.prepare("SELECT * FROM users WHERE id=? AND status<>'pending'").get(uid);
    if (!u) throw new HttpError(400, 'Nie ma takiego użytkownika');
    const mode = b.mode === 'range' ? 'range' : 'day';
    const d1 = str(b.d1, 10); const d2 = mode === 'range' ? str(b.d2, 10) : null;
    if (!DAY_RE.test(d1) || (mode === 'range' && (!DAY_RE.test(d2) || d2 < d1))) throw new HttpError(400, 'Nieprawidłowe daty');
    if (mode === 'day') checkFree(uid, d1);
    else {
      let ok = false;
      for (let ms = localMs(d1, '12:00'); dayOf(ms) <= d2; ms += 864e5) { const d = new Date(ms).getUTCDay(); if (d % 6 && !absentOn(uid, dayOf(ms))) { ok = true; break; } }
      if (!ok) throw new HttpError(400, `${u.name} jest niedostępny(a) w całym tym zakresie`);
    }
    const kind = REQ_KINDS[b.kind] ? b.kind : 'client';
    const time = mode === 'day' && TIME_RE.test(str(b.time, 5)) ? b.time : null;
    const clientId = Number(b.clientId) || null;
    const r = db.prepare('INSERT INTO hub_requests (user_id,kind,mode,d1,d2,time,client,client_id,note,created_at,from_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(uid, kind, mode, d1, d2, time, str(b.client, 200).trim(), clientId, str(b.note, 1000).trim(), now(), req.user.id);
    push(uid, { title: `📅 ${req.user.name} prosi o termin`, body: `${REQ_KINDS[kind]} · ${mode === 'range' ? `${dm(d1)}–${dm(d2)} (wybierz dzień)` : `${dm(d1)}${time ? ' ' + time : ''}`}${b.client ? ' · ' + str(b.client, 80) : ''}`, url: '/?section=dashboard', tag: `hubreq-${r.lastInsertRowid}` });
    res.json(reqShape(db.prepare('SELECT * FROM hub_requests WHERE id=?').get(r.lastInsertRowid)));
  }));
  /** dyrektor przyjmuje kontrpropozycję albo odwołuje prośbę */
  app.post('/api/hub/requests/:id', needHub, wrap((req, res) => {
    const q = db.prepare('SELECT * FROM hub_requests WHERE id=?').get(Number(req.params.id));
    if (!q) throw new HttpError(404, 'Nie znaleziono prośby');
    const a = req.body?.action;
    if (a === 'agree') {
      if (q.status !== 'counter') throw new HttpError(400, 'Nie ma propozycji do przyjęcia');
      checkFree(q.user_id, q.fin_day);
      const mid = meetingFor(q, q.fin_day, q.fin_time);
      db.prepare("UPDATE hub_requests SET status='accepted', meeting_id=?, answered_at=? WHERE id=?").run(mid, now(), q.id);
      push(q.user_id, { title: `✅ ${req.user.name} przyjął Twój termin`, body: `${dm(q.fin_day)} ${q.fin_time || ''} · spotkanie jest w Twoim kalendarzu`, url: `/?meeting=${mid}`, tag: `hubreq-${q.id}` });
    } else if (a === 'cancel') {
      db.prepare("UPDATE hub_requests SET status='cancelled', answered_at=? WHERE id=?").run(now(), q.id);
      if (q.meeting_id) db.prepare('DELETE FROM lists WHERE id=?').run(q.meeting_id);
      push(q.user_id, { title: `❌ ${req.user.name} odwołał(a) prośbę o termin`, body: REQ_KINDS[q.kind] || '', url: '/', tag: `hubreq-${q.id}` });
    } else throw new HttpError(400, 'Nieznana akcja');
    res.json(reqShape(db.prepare('SELECT * FROM hub_requests WHERE id=?').get(q.id)));
  }));

  // asystent Kris: wynik zadania cyklicznego (np. poranny brief) – powiadomienie push do tej osoby
  app.post('/api/hub/kris-notify', needHub, wrap((req, res) => {
    const b = req.body || {};
    const uid = Number(b.userId);
    const u = db.prepare('SELECT id, is_hub FROM users WHERE id=?').get(uid);
    if (!u || u.is_hub) throw new HttpError(400, 'Nie ma takiego użytkownika');
    const conv = Math.max(0, Number(b.conv) || 0);
    push(uid, { title: str(b.title, 120).trim() || 'Asystent', body: str(b.body, 300).trim(), url: conv ? `/?kris=${conv}` : '/', tag: `kris-${conv}` });
    res.json({ ok: true });
  }));
  app.post('/api/hub/tasks', needHub, wrap((req, res) => {
    const b = req.body || {};
    const uid = Number(b.userId);
    if (!db.prepare('SELECT 1 FROM users WHERE id=?').get(uid)) throw new HttpError(400, 'Nie ma takiego użytkownika');
    const title = str(b.title, 200).trim();
    if (!title) throw new HttpError(400, 'Podaj tytuł zadania');
    const due = DAY_RE.test(str(b.due, 10)) ? b.due : null;
    const r = db.prepare('INSERT INTO hub_tasks (user_id,title,note,due_day,created_at,from_id) VALUES (?,?,?,?,?,?)').run(uid, title, str(b.note, 2000).trim(), due, now(), req.user.id);
    const items = (Array.isArray(b.items) ? b.items : []).map((x) => str(x, 300).trim()).filter(Boolean).slice(0, 50);
    if (!items.length) items.push(title);
    items.forEach((x, i) => db.prepare('INSERT INTO hub_task_items (task_id,text,position) VALUES (?,?,?)').run(r.lastInsertRowid, x, i));
    push(uid, { title: `✓ Zadanie od ${req.user.name}`, body: `${title}${due ? ` (do ${dm(due)})` : ''}${items.length > 1 ? ` · ${items.length} punkty` : ''}`, url: '/?section=dashboard', tag: `hubtask-${r.lastInsertRowid}` });
    res.json(taskShape(db.prepare('SELECT * FROM hub_tasks WHERE id=?').get(r.lastInsertRowid)));
  }));
  /** powiadomienia skierowane w CRM-ie do konta panelu (oznaczenia @, zadania, zaproszenia) – panel je odbiera */
  db.exec(`CREATE TABLE IF NOT EXISTS hub_inbox (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL)`);
  /* Wideorozmowy z Panelu centralnego: to samo spotkanie (ten sam pokój) w obu CRM-ach, organizator = konto panelu */
  app.post('/api/hub/video', needHub, wrap((req, res) => {
    const L = getLists?.(); if (!L) throw new HttpError(500, 'Brak modułu spotkań');
    const ids = (Array.isArray(req.body?.attendees) ? req.body.attendees : []).map(Number).filter(Boolean);
    res.json({ id: L.hubVideoMeeting(req.user, { ...req.body, attendees: ids }) });
  }));
  app.delete('/api/hub/video/:room', needHub, wrap((req, res) => res.json({ ok: !!getLists?.()?.hubVideoCancel(req.user, req.params.room) })));
  /** odpowiedź konta panelu na zaproszenie z CRM-u (np. handlowiec zaprosił kierowniczkę na wideorozmowę) */
  app.post('/api/hub/rsvp/:id', needHub, wrap((req, res) => res.json({ status: getLists?.()?.rsvpAs(req.user.id, req.params.id, req.body?.status, req.body?.remindBefore) })));
  app.get('/api/hub/inbox', needHub, wrap((req, res) => {
    db.prepare('DELETE FROM hub_inbox WHERE at<?').run(now() - 30 * 864e5);
    const after = Number(req.query.after) || 0;
    res.json(db.prepare('SELECT id, title, body, url, at FROM hub_inbox WHERE user_id=? AND id>? ORDER BY id LIMIT 100').all(req.user.id, after));
  }));
  /** zmiana terminu zadania (np. po przesunięciu daty etapu projektu w panelu) */
  app.patch('/api/hub/tasks/:id', needHub, wrap((req, res) => {
    const b = req.body || {};
    if (b.due !== undefined) db.prepare('UPDATE hub_tasks SET due_day=? WHERE id=?').run(DAY_RE.test(str(b.due, 10)) ? b.due : null, Number(req.params.id));
    res.json({ ok: true });
  }));
  /** plik z etapu projektu panelu (bajty pliku; nazwa w nagłówku X-File-Name) */
  app.get('/api/hub/project-files/:key', needHub, wrap((req, res) => res.json({ has: !!getProj?.()?.hubFiles.has(String(req.params.key)) })));
  app.put('/api/hub/project-files/:key', needHub, require('express').raw({ type: () => true, limit: `${Number(process.env.MAX_UPLOAD_MB || 25) + 1}mb` }), wrap((req, res) => {
    let name = 'plik'; try { name = decodeURIComponent(req.get('x-file-name') || 'plik').replace(/[\\/\r\n"]/g, '_').slice(0, 255); } catch { /* */ }
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Pusty plik');
    getProj?.()?.hubFiles.put(str(String(req.params.key), 60), name, str(req.get('x-file-mime') || 'application/octet-stream', 100), req.body);
    res.json({ ok: true });
  }));
  /** pełna lista projektów panelu, w które są wpisane osoby z tej firmy */
  app.put('/api/hub/projects', needHub, wrap((req, res) => {
    const n = getProj?.()?.replaceHub(req.body?.projects);
    res.json({ ok: true, count: n || 0 });
  }));
  app.delete('/api/hub/tasks/:id', needHub, wrap((req, res) => {
    db.prepare('UPDATE hub_tasks SET cancelled=1 WHERE id=?').run(Number(req.params.id));
    res.json({ ok: true });
  }));
  /** pełna lista celów tej firmy (panel jest źródłem prawdy) */
  app.put('/api/hub/goals', needHub, wrap((req, res) => {
    const list = Array.isArray(req.body?.goals) ? req.body.goals.slice(0, 300) : [];
    const keep = new Set();
    const up = db.prepare(`INSERT INTO hub_goals (ext_id,scope,user_id,title,target,unit,current,due_day,note,updated_at) VALUES (@ext,@scope,@uid,@title,@target,@unit,@cur,@due,@note,@t)
      ON CONFLICT(ext_id) DO UPDATE SET scope=@scope,user_id=@uid,title=@title,target=@target,unit=@unit,current=@cur,due_day=@due,note=@note,updated_at=@t`);
    db.transaction(() => {
      for (const g of list) {
        const ext = str(String(g.extId ?? g.id ?? ''), 60); if (!ext) continue;
        keep.add(ext);
        up.run({ ext, scope: g.scope === 'user' ? 'user' : 'team', uid: g.scope === 'user' ? Number(g.userId) || null : null, title: str(g.title, 200), target: Number.isFinite(+g.target) ? +g.target : null,
          unit: str(g.unit, 30), cur: Number(g.current) || 0, due: DAY_RE.test(str(g.due, 10)) ? g.due : null, note: str(g.note, 500), t: now() });
      }
      db.prepare('SELECT ext_id FROM hub_goals').all().filter((x) => !keep.has(x.ext_id)).forEach((x) => db.prepare('DELETE FROM hub_goals WHERE ext_id=?').run(x.ext_id));
    })();
    res.json({ ok: true, count: keep.size });
  }));
  /** przypomnienie push dla tych, którzy jeszcze nie potwierdzili ogłoszenia */
  app.post('/api/hub/board/:id/remind', needHub, wrap((req, res) => {
    const n = db.prepare("SELECT * FROM board_notes WHERE id=? AND scope='public'").get(Number(req.params.id));
    if (!n) throw new HttpError(404, 'Nie znaleziono karteczki');
    const ids = (Array.isArray(req.body?.userIds) ? req.body.userIds : []).map(Number).filter((x) => x && !db.prepare('SELECT 1 FROM board_acks WHERE note_id=? AND user_id=?').get(n.id, x));
    ids.forEach((uid) => push(uid, { title: `📢 Przypomnienie: ${n.title || 'ogłoszenie'}`, body: `${req.user.name} prosi o potwierdzenie przeczytania. Kliknij „Przeczytałem” na Pulpicie.`, url: '/?section=dashboard', tag: `ack-${n.id}` }));
    res.json({ ok: true, sent: ids.length });
  }));
  /** karteczka z potwierdzeniem – ustawienie flagi (sama karteczka idzie zwykłym POST /api/board) */
  app.post('/api/hub/board/:id/ack-required', needHub, wrap((req, res) => {
    db.prepare("UPDATE board_notes SET ack_required=? WHERE id=? AND scope='public'").run(req.body?.on === false ? 0 : 1, Number(req.params.id));
    res.json({ ok: true });
  }));

  /* ======================= Asystent AI panelu: pełny odczyt (hub-agent.js) ======================= */
  // pełny odczyt tylko, gdy CRM udostępnia panelowi „Wszystko” albo pyta osoba z pełnym dostępem do asystenta w tym CRM-ie
  const agentOk = (req, res, next) => (!req.hub ? res.status(403).json({ error: 'Tylko dla panelu centralnego' })
    : privacyOf(db) === 'full' || req.kris === 'full' || req.kris === 'panel' ? next()
      : res.status(403).json({ error: 'Ten CRM nie udostępnia asystentowi szczegółowych danych (Administracja → Użytkownicy → „Co widzi Panel centralny” = Wszystko)' }));
  require('./hub-agent')({ app, db, wrap, HttpError, needHub: agentOk, hiddenFor: (u) => core().hiddenFor(u), bossIds: () => core().bossIds() });

  return { boardExtra, absentOn, checkFree, dayOf };
};
module.exports.early = early;
module.exports.dayOf = dayOf;
