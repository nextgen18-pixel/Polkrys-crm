'use strict';
/**
 * Dodatkowe listy zadań:
 *  - todo:    ogólna lista „Do zrobienia” (jedna na CRM, bez klienta)
 *  - goals:   „Cele / do zrobienia” – cele długoterminowe, jedna lista na klienta
 *  - meeting: checklisty ze spotkań (tytuł, data, opcjonalny klient, notatki)
 */
module.exports = function lists({ app, db, auth, wrap, HttpError, now, requireRole, gcal, notifyUser, getCore, getHub, getUpload, UPLOAD_DIR, MAX_UPLOAD_MB }) {
  const fs = require('fs'); const path = require('path');
  /* Pliki przy zadaniach z list, punktach spotkań i notatnikach (item_id = null → plik całej listy / spotkania / notatnika) */
  db.exec(`CREATE TABLE IF NOT EXISTS list_files (id INTEGER PRIMARY KEY, list_id INTEGER NOT NULL, item_id INTEGER, filename TEXT NOT NULL, stored_name TEXT NOT NULL,
    mime TEXT NOT NULL, size INTEGER NOT NULL, uploaded_by INTEGER, created_at INTEGER NOT NULL)`);
  db.exec('CREATE INDEX IF NOT EXISTS list_files_l ON list_files(list_id, item_id)');
  const fileShape = (f) => ({ id: f.id, filename: f.filename, mime: f.mime, size: f.size, at: f.created_at });
  const itemFiles = (id) => db.prepare('SELECT * FROM list_files WHERE item_id=? ORDER BY id').all(id).map(fileShape);
  const listFiles = (id) => db.prepare('SELECT * FROM list_files WHERE list_id=? AND item_id IS NULL ORDER BY id').all(id).map(fileShape);
  /** zaproszenie na dzień nieobecności (urlop, L4…) jest blokowane */
  const absCheck = (ids, at, skip) => { const h = getHub && getHub(); if (!h || !at) return; const day = h.dayOf(at); (ids || []).map(Number).filter((x) => x && x !== skip).forEach((uid) => h.checkFree(uid, day)); };
  db.exec(`
    CREATE TABLE IF NOT EXISTS lists (
      id INTEGER PRIMARY KEY,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('todo','goals','meeting')),
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      title TEXT NOT NULL DEFAULT '',
      meeting_at INTEGER,
      note TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS list_items (
      id INTEGER PRIMARY KEY,
      list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      done INTEGER NOT NULL DEFAULT 0,
      color TEXT NOT NULL DEFAULT '',
      due TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lists_owner ON lists(owner_id, kind);
    CREATE INDEX IF NOT EXISTS idx_list_items ON list_items(list_id, position);
  `);
  // Migracja: szczegóły spotkań
  {
    const cols = db.prepare('PRAGMA table_info(lists)').all().map((c) => c.name);
    const add = (n, def) => { if (!cols.includes(n)) db.exec(`ALTER TABLE lists ADD COLUMN ${n} ${def}`); };
    add('duration_min', 'INTEGER NOT NULL DEFAULT 60');
    add('location', "TEXT NOT NULL DEFAULT ''");
    add('remind_before', 'INTEGER NOT NULL DEFAULT 30');
    add('remind_sent', 'INTEGER NOT NULL DEFAULT 0');
    add('google_event_id', 'TEXT');
    add('google_user_id', 'INTEGER');
    add('video_room', 'TEXT');            // wideorozmowa: nazwa pokoju na serwerze wideo
    add('start_sent', 'INTEGER NOT NULL DEFAULT 0'); // powiadomienie „wideorozmowa się zaczyna”
    add('is_event', 'INTEGER NOT NULL DEFAULT 0');   // „Wydarzenie” (nie spotkanie handlowe) – nie liczy się do statystyk spotkań
  }
  // Uczestnicy spotkań (zaproszenia innych użytkowników): status invited | accepted | declined
  db.exec(`CREATE TABLE IF NOT EXISTS meeting_attendees (
    meeting_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'invited',
    remind_sent INTEGER NOT NULL DEFAULT 0,
    invited_by INTEGER, created_at INTEGER NOT NULL,
    PRIMARY KEY (meeting_id, user_id)
  ); CREATE INDEX IF NOT EXISTS idx_meet_att_user ON meeting_attendees(user_id);`);
  {
    const ac = db.prepare('PRAGMA table_info(meeting_attendees)').all().map((c) => c.name);
    if (!ac.includes('remind_before')) db.exec('ALTER TABLE meeting_attendees ADD COLUMN remind_before INTEGER'); // własne przypomnienie uczestnika (min)
    if (!ac.includes('start_sent')) db.exec('ALTER TABLE meeting_attendees ADD COLUMN start_sent INTEGER NOT NULL DEFAULT 0');
  }
  const video = require('./video');
  const TZ = process.env.CRM_TZ || 'Europe/Warsaw';
  const fmtWhen = (ms) => new Intl.DateTimeFormat('pl-PL', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  const fmtHM = (ms) => new Intl.DateTimeFormat('pl-PL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  const uname = (id) => db.prepare('SELECT name FROM users WHERE id=?').get(id)?.name || '';
  const attendeesOf = (id) => db.prepare('SELECT a.user_id, a.status, u.name FROM meeting_attendees a JOIN users u ON u.id=a.user_id WHERE a.meeting_id=? ORDER BY u.name').all(id);
  const attendeeRow = (meetingId, userId) => db.prepare('SELECT * FROM meeting_attendees WHERE meeting_id=? AND user_id=?').get(meetingId, userId);
  const notifyAll = (ids, payload) => ids.forEach((uid) => notifyUser(uid, payload).catch(() => {}));
  /* Osoby oznaczone w zadaniu (listy zadań są prywatne – widzi je właściciel i tylko oznaczeni) */
  db.exec(`CREATE TABLE IF NOT EXISTS item_people (
    item_id INTEGER NOT NULL REFERENCES list_items(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL, PRIMARY KEY (item_id, user_id)
  ); CREATE INDEX IF NOT EXISTS idx_item_people_user ON item_people(user_id);`);
  const peopleOf = (itemId) => db.prepare('SELECT user_id FROM item_people WHERE item_id=?').all(itemId).map((x) => x.user_id);
  const isTagged = (itemId, uid) => !!db.prepare('SELECT 1 FROM item_people WHERE item_id=? AND user_id=?').get(itemId, uid);
  function setPeople(itemId, ids, req, text) {
    const want = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((x) => x && x !== req.user.id))]
      .filter((uid) => db.prepare("SELECT 1 FROM users WHERE id=? AND COALESCE(status,'active')='active'").get(uid)).slice(0, 50);
    const had = peopleOf(itemId);
    const t = now();
    db.transaction(() => {
      had.filter((x) => !want.includes(x)).forEach((uid) => db.prepare('DELETE FROM item_people WHERE item_id=? AND user_id=?').run(itemId, uid));
      want.filter((x) => !had.includes(x)).forEach((uid) => db.prepare('INSERT OR IGNORE INTO item_people (item_id,user_id,created_at) VALUES (?,?,?)').run(itemId, uid, t));
    })();
    const added = want.filter((x) => !had.includes(x));
    notifyAll(added, { title: `👥 ${req.user.name} oznaczył(a) Cię w zadaniu`, body: String(text || '').slice(0, 160), url: '/?section=tasks', tag: `li-p-${itemId}` });
  }
  /** Ustawia listę zaproszonych (tylko organizator); nowym wysyła zaproszenie, usuniętym – informację */
  function setAttendees(m, ids, req) {
    const want = new Set((Array.isArray(ids) ? ids : []).map(Number).filter((x) => x && x !== m.owner_id));
    const valid = new Set(db.prepare("SELECT id FROM users WHERE status='active'").all().map((u) => u.id));
    const cur = new Map(db.prepare('SELECT user_id, status FROM meeting_attendees WHERE meeting_id=?').all(m.id).map((a) => [a.user_id, a.status]));
    const added = [...want].filter((x) => valid.has(x) && !cur.has(x));
    const removed = [...cur.keys()].filter((x) => !want.has(x));
    const t = now();
    added.forEach((uid) => db.prepare('INSERT INTO meeting_attendees (meeting_id,user_id,status,remind_sent,invited_by,created_at) VALUES (?,?,?,?,?,?)').run(m.id, uid, 'invited', (m.meeting_at || 0) <= t ? 1 : 0, req.user.id, t));
    removed.forEach((uid) => db.prepare('DELETE FROM meeting_attendees WHERE meeting_id=? AND user_id=?').run(m.id, uid));
    const url = `/?meeting=${m.id}`;
    notifyAll(added, m.video_room
      ? { title: `📹 Zaproszenie na wideorozmowę od ${req.user.name}`, body: `${m.title} · ${fmtWhen(m.meeting_at)} · zaakceptuj, aby dostać przypomnienie`, url, tag: `invite-${m.id}` }
      : { title: `📅 Zaproszenie od ${req.user.name}`, body: `${m.title} · ${fmtWhen(m.meeting_at)}${m.location ? ` · ${m.location}` : ''}`, url, tag: `invite-${m.id}` });
    notifyAll(removed, { title: '📅 Usunięto Cię ze spotkania', body: `${m.title} · ${fmtWhen(m.meeting_at)}`, url: '/', tag: `invite-${m.id}` });
  }
  const gsync = (id) => gcal?.syncMeeting(id).catch((e) => console.error('google meeting', e.message));
  if (gcal) gcal.onMeetingRemoved = (l) => {
    const to = attendeesOf(l.id).filter((a) => a.status !== 'declined').map((a) => a.user_id);
    notifyAll(to, { title: `❌ Odwołano spotkanie · ${l.title}`, body: `${fmtWhen(l.meeting_at)} (usunięte w Kalendarzu Google)`, url: '/', tag: `invite-${l.id}` });
  };
  const ROOM_PREFIX = 'rtm'; // przedrostek pokoi wideo tej firmy
  const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

  /** Tworzy brakujące listy: ogólną „Do zrobienia” i „Cele” dla każdego klienta */
  const ensure = db.transaction((ownerId) => {
    const t = now();
    if (!db.prepare("SELECT 1 FROM lists WHERE owner_id=? AND kind='todo'").get(ownerId)) {
      db.prepare("INSERT INTO lists (owner_id,kind,title,created_at,updated_at) VALUES (?,'todo','Do zrobienia',?,?)").run(ownerId, t, t);
    }
  });
  /** Lista „Cele” klienta – tworzona przy pierwszym użyciu */
  function goalsListFor(client) {
    let g = db.prepare("SELECT id FROM lists WHERE kind='goals' AND client_id=?").get(client.id);
    if (!g) {
      const t = now();
      const r = db.prepare("INSERT INTO lists (owner_id,kind,client_id,title,created_at,updated_at) VALUES (?,'goals',?,'Cele',?,?)").run(client.owner_id, client.id, t, t);
      g = { id: Number(r.lastInsertRowid) };
    }
    return g.id;
  }

  function shapeItem(i) {
    return { id: i.id, list_id: i.list_id, text: i.text, note: i.note, done: !!i.done, color: i.color, due: i.due,
      dueAt: i.due_at, remindBefore: i.remind_before, clientId: i.client_id, position: i.position, created_at: i.created_at, people: peopleOf(i.id), files: itemFiles(i.id) };
  }
  function shapeList(l, items, req) {
    const core = getCore();
    let canEdit = true;
    if (req && l.owner_id !== req.user.id && !core.isAdmin(req.user)) {
      const c = l.client_id && core.clientById(l.client_id);
      const att = l.kind === 'meeting' && attendeeRow(l.id, req.user.id);
      canEdit = !!(c && core.canEditClient(req.user, c)) || !!(att && att.status !== 'declined');
    }
    return {
      id: l.id, kind: l.kind, notebook: !!l.notebook, sectionId: l.section_id, position: l.position, ownerId: l.owner_id,
      clientId: l.client_id, title: l.title, meetingAt: l.meeting_at, note: l.note,
      durationMin: l.duration_min, location: l.location, remindBefore: l.remind_before, isEvent: !!l.is_event, fromGoogle: !!l.google_origin,
      createdBy: l.created_by_name, createdAt: l.created_at, updatedAt: l.updated_at, items, canEdit, files: listFiles(l.id),
      ...(l.kind === 'meeting' ? (() => {
        const att = attendeesOf(l.id); const me = req && attendeeRow(l.id, req.user.id);
        return { attendees: att.map((a) => ({ userId: a.user_id, name: a.name, status: a.status })), owner: uname(l.owner_id),
          isOwner: !req || l.owner_id === req.user.id, canSchedule: !req || l.owner_id === req.user.id || core.isAdmin(req.user), myStatus: me?.status || null,
          video: !!l.video_room, videoRoom: l.video_room || null, myRemind: me ? (me.remind_before ?? null) : null };
      })() : {}),
    };
  }
  function withItems(ls, req) {
    if (!ls.length) return [];
    const ids = ls.map((l) => l.id);
    const items = db.prepare(`SELECT * FROM list_items WHERE list_id IN (${ids.map(() => '?').join(',')}) ORDER BY done, position, id`).all(...ids);
    const m = new Map(ids.map((id) => [id, []]));
    items.forEach((i) => m.get(i.list_id)?.push(shapeItem(i)));
    return ls.map((l) => shapeList(l, m.get(l.id), req));
  }
  /** Listy użytkownika: jego listy zadań i notatniki + spotkania (własne i klientów, których widzi) */
  function loadLists(ownerId, req) {
    ensure(ownerId);
    // listy zadań i notatniki są prywatne – widzi je wyłącznie właściciel (także nie administrator ani przełożony)
    const kinds = !req || req.user.id === ownerId ? "('todo','meeting')" : "('meeting')";
    const own = db.prepare(`SELECT l.*, u.name AS created_by_name FROM lists l LEFT JOIN users u ON u.id=l.created_by
      WHERE l.owner_id=? AND l.kind IN ${kinds} ORDER BY l.position, l.id`).all(ownerId);
    let others = [];
    if (req) {
      const core = getCore();
      const v = core.visibleWhere(req.user);
      others = db.prepare(`SELECT l.*, u.name AS created_by_name FROM lists l LEFT JOIN users u ON u.id=l.created_by
        WHERE l.kind='meeting' AND l.owner_id<>? AND (l.client_id IN (SELECT c.id FROM clients c WHERE ${v.sql}) OR l.id IN (SELECT meeting_id FROM meeting_attendees WHERE user_id=?))`).all(ownerId, ...v.params, req.user.id)
        .filter((l) => core.meetVisible(l, req.user, core.hiddenFor(req.user)));
    }
    return withItems([...own, ...others], req);
  }

  /** Dostęp do listy: właściciel, administrator, a dla spotkań i celów – osoby z dostępem do klienta */
  function listAccess(req, l, needEdit) {
    const core = getCore();
    if (l.kind === 'todo') { if (l.owner_id === req.user.id) return; throw new HttpError(404, 'Nie znaleziono'); } // prywatne zadania
    // kalendarz kont kierowniczych (Prezes, konta panelu): tylko właściciel i zaproszeni – także administrator
    if (l.kind === 'meeting' && !core.meetVisible(l, req.user, core.hiddenFor(req.user))) throw new HttpError(404, 'Nie znaleziono listy');
    if (l.owner_id === req.user.id || core.isAdmin(req.user)) return;
    // zaproszony na spotkanie: podgląd zawsze, edycja notatek / punktów – jeśli nie odrzucił
    if (l.kind === 'meeting') { const a = attendeeRow(l.id, req.user.id); if (a && (!needEdit || a.status !== 'declined')) return; }
    // Zespół / prezes: podgląd spotkań wszystkich osób (bez edycji)
    if (l.kind === 'meeting' && !l.is_event && !needEdit && core.typeLevel(req.user, 'team') !== 'none') return;
    if ((l.kind === 'meeting' || l.kind === 'goals') && l.client_id) {
      core.guardClient(req.user, core.clientById(l.client_id), needEdit);
      return;
    }
    throw new HttpError(404, 'Nie znaleziono listy');
  }
  const listOr404 = (id, req, needEdit) => {
    const l = db.prepare('SELECT * FROM lists WHERE id=?').get(Number(id));
    if (!l) throw new HttpError(404, 'Nie znaleziono listy');
    listAccess(req, l, needEdit);
    return l;
  };
  const itemOr404 = (id, req) => {
    const i = db.prepare('SELECT i.*, l.owner_id, l.kind, l.client_id AS l_client FROM list_items i JOIN lists l ON l.id=i.list_id WHERE i.id=?').get(Number(id));
    if (!i) throw new HttpError(404, 'Nie znaleziono punktu');
    if (i.kind === 'todo' && i.owner_id !== req.user.id && isTagged(i.id, req.user.id)) { i.tagged = true; return i; } // oznaczony: może odhaczyć
    listAccess(req, { owner_id: i.owner_id, kind: i.kind, client_id: i.l_client }, true);
    return i;
  };
  const touch = (listId) => db.prepare('UPDATE lists SET updated_at=? WHERE id=?').run(now(), listId);
  let clientOkReq = null;
  const clientOk = (ownerId, clientId) => {
    if (!clientId) return null;
    const core = getCore();
    const c = core.clientById(clientId);
    if (!c || (clientOkReq && !core.canSeeClient(clientOkReq.user, c))) throw new HttpError(400, 'Nieprawidłowy klient');
    return c.id;
  };
  const dur = (v) => Math.min(24 * 60, Math.max(5, Number(v) || 60));
  const rb = (v) => (v === undefined ? 30 : Math.min(7 * 24 * 60, Math.max(0, Number(v) || 0)));
  const parseWhen = (v) => {
    if (v === null || v === '' || v === undefined) return null;
    const t = typeof v === 'number' ? v : Date.parse(v);
    if (!Number.isFinite(t)) throw new HttpError(400, 'Nieprawidłowa data');
    return t;
  };

  app.get('/api/lists/mine', auth, wrap((req, res) => {
    res.json(loadLists(req.user.id, req));
  }));
  app.get('/api/lists/:id', auth, wrap((req, res) => {
    const l = listOr404(req.params.id, req, false);
    res.json(withItems([db.prepare('SELECT l.*, u.name AS created_by_name FROM lists l LEFT JOIN users u ON u.id=l.created_by WHERE l.id=?').get(l.id)], req)[0]);
  }));
  app.post('/api/lists', auth, wrap((req, res) => {
    const b = req.body || {};
    const t = now();
    const notebook = b.kind === 'notebook' ? 1 : 0;
    const pos = db.prepare("SELECT COALESCE(MAX(position),0)+1 p FROM lists WHERE owner_id=? AND kind='todo'").get(req.user.id).p;
    const r = db.prepare("INSERT INTO lists (owner_id,kind,notebook,title,section_id,position,created_by,created_at,updated_at) VALUES (?,'todo',?,?,?,?,?,?,?)")
      .run(req.user.id, notebook, str(b.title, 200).trim() || (notebook ? 'Notatnik' : 'Lista zadań'), str(b.sectionId, 40) || null, pos, req.user.id, t, t);
    res.json({ id: Number(r.lastInsertRowid) });
  }));
  app.post('/api/clients/:id/goals-list', auth, wrap((req, res) => {
    const core = getCore();
    const c = core.guardClient(req.user, core.clientById(req.params.id), true);
    res.json({ id: goalsListFor(c) });
  }));
  app.get('/api/ws/:ownerId/lists', auth, wrap((req, res) => {
    const ownerId = Number(req.params.ownerId);
    requireRole(req, ownerId, false);
    res.json(loadLists(ownerId, req));
  }));

  /* Spotkania */
  app.post('/api/ws/:ownerId/meetings', auth, wrap((req, res) => {
    const ownerId = req.user.id;
    clientOkReq = req;
    const b = req.body || {};
    const t = now();
    const at = parseWhen(b.meetingAt) ?? t;
    if (Array.isArray(b.attendees)) absCheck(b.attendees, at, ownerId);
    const r = db.prepare(`INSERT INTO lists (owner_id,kind,client_id,title,meeting_at,duration_min,location,remind_before,remind_sent,created_by,created_at,updated_at)
      VALUES (?,'meeting',?,?,?,?,?,?,?,?,?,?)`)
      .run(ownerId, b.event ? null : clientOk(ownerId, b.clientId), str(b.title, 200).trim() || (b.event ? 'Wydarzenie' : 'Spotkanie'), at, dur(b.durationMin), str(b.location, 300).trim(),
        rb(b.remindBefore), at <= t ? 1 : 0, req.user.id, t, t);
    const id = Number(r.lastInsertRowid);
    if (b.event) db.prepare('UPDATE lists SET is_event=1 WHERE id=?').run(id);
    if (b.video && !b.event) {
      if (!video.enabled()) throw new HttpError(400, 'Wideorozmowy nie są jeszcze włączone na serwerze');
      db.prepare("UPDATE lists SET video_room=?, location=CASE WHEN TRIM(location)='' THEN '📹 Wideorozmowa' ELSE location END WHERE id=?").run(video.newRoom(ROOM_PREFIX), id);
    }
    if (Array.isArray(b.attendees) && b.attendees.length) setAttendees(db.prepare('SELECT * FROM lists WHERE id=?').get(id), b.attendees, req);
    gsync(id);
    res.json({ id });
  }));

  app.patch('/api/lists/:id', auth, wrap((req, res) => {
    const l = listOr404(req.params.id, req, true);
    const b = req.body || {};
    clientOkReq = req;
    if (typeof b.note === 'string') db.prepare('UPDATE lists SET note=? WHERE id=?').run(str(b.note, 100000), l.id);
    if (l.kind === 'todo') {
      if (typeof b.title === 'string' && b.title.trim()) db.prepare('UPDATE lists SET title=? WHERE id=?').run(str(b.title, 200).trim(), l.id);
      if (Number.isFinite(b.position)) db.prepare('UPDATE lists SET position=? WHERE id=?').run(b.position, l.id);
    }
    if (l.kind === 'meeting') {
      const organizer = l.owner_id === req.user.id || getCore().isAdmin(req.user);
      if (!organizer && ['title', 'meetingAt', 'clientId', 'durationMin', 'location', 'remindBefore', 'attendees', 'video'].some((k) => b[k] !== undefined)) throw new HttpError(403, 'Termin i uczestników zmienia organizator spotkania');
      {
        const at2 = b.meetingAt !== undefined ? parseWhen(b.meetingAt) : l.meeting_at;
        const ids = b.attendees !== undefined ? b.attendees : (b.meetingAt !== undefined ? attendeesOf(l.id).filter((a) => a.status !== 'declined').map((a) => a.user_id) : []);
        absCheck(ids, at2, l.owner_id);
      }
      if (b.attendees !== undefined) setAttendees(l, b.attendees, req);
      if (typeof b.title === 'string' && b.title.trim()) db.prepare('UPDATE lists SET title=? WHERE id=?').run(str(b.title, 200).trim(), l.id);
      if (b.meetingAt !== undefined) db.prepare('UPDATE lists SET meeting_at=? WHERE id=?').run(parseWhen(b.meetingAt), l.id);
      if (b.clientId !== undefined) db.prepare('UPDATE lists SET client_id=? WHERE id=?').run(clientOk(l.owner_id, b.clientId), l.id);
      if (b.durationMin !== undefined) db.prepare('UPDATE lists SET duration_min=? WHERE id=?').run(dur(b.durationMin), l.id);
      if (typeof b.location === 'string') db.prepare('UPDATE lists SET location=? WHERE id=?').run(str(b.location, 300).trim(), l.id);
      if (b.remindBefore !== undefined) db.prepare('UPDATE lists SET remind_before=? WHERE id=?').run(rb(b.remindBefore), l.id);
      if (b.video !== undefined) db.prepare('UPDATE lists SET video_room=? WHERE id=?').run(b.video ? (l.video_room || video.newRoom(ROOM_PREFIX)) : null, l.id);
      if (b.meetingAt !== undefined || b.remindBefore !== undefined) {
        const m = db.prepare('SELECT meeting_at, remind_before FROM lists WHERE id=?').get(l.id);
        db.prepare('UPDATE lists SET remind_sent=? WHERE id=?').run((m.meeting_at || 0) <= now() ? 1 : 0, l.id);
        db.prepare('UPDATE meeting_attendees SET remind_sent=? WHERE meeting_id=?').run((m.meeting_at || 0) <= now() ? 1 : 0, l.id);
        if (b.meetingAt !== undefined) db.prepare('UPDATE lists SET start_sent=0 WHERE id=?').run(l.id), db.prepare('UPDATE meeting_attendees SET start_sent=0 WHERE meeting_id=?').run(l.id);
        if (b.meetingAt !== undefined && m.meeting_at !== l.meeting_at) {
          const to = attendeesOf(l.id).filter((a) => a.status !== 'declined').map((a) => a.user_id);
          notifyAll(to, { title: `🔁 Zmiana terminu · ${l.title}`, body: `Nowy termin: ${fmtWhen(m.meeting_at)} (zmienił(a): ${req.user.name})`, url: `/?meeting=${l.id}`, tag: `invite-${l.id}` });
        }
      }
      if (['title', 'meetingAt', 'clientId', 'durationMin', 'location', 'remindBefore'].some((k) => b[k] !== undefined)) gsync(l.id);
    }
    touch(l.id);
    res.json({ ok: true });
  }));

  app.delete('/api/lists/:id', auth, wrap((req, res) => {
    const l = listOr404(req.params.id, req, true);
    if (l.kind === 'goals') throw new HttpError(400, 'Tej listy nie można usunąć');
    if (l.kind === 'todo' && l.owner_id !== req.user.id) throw new HttpError(403, 'To nie Twoja lista');
    if (l.kind === 'meeting' && l.owner_id !== req.user.id && !getCore().isAdmin(req.user) && attendeeRow(l.id, req.user.id)) throw new HttpError(403, 'Spotkanie może usunąć organizator – możesz odrzucić zaproszenie');
    if (l.kind === 'meeting') {
      const to = attendeesOf(l.id).filter((a) => a.status !== 'declined').map((a) => a.user_id);
      notifyAll(to, { title: `❌ Odwołano spotkanie · ${l.title}`, body: `${fmtWhen(l.meeting_at)} (odwołał(a): ${req.user.name})`, url: '/', tag: `invite-${l.id}` });
    }
    gcal?.deleteMeeting(l).catch((e) => console.error('google meeting delete', e.message));
    db.prepare('DELETE FROM lists WHERE id=?').run(l.id);
    res.json({ ok: true });
  }));

  /** Własne przypomnienie uczestnika (min przed; null = jak u organizatora) */
  function setMyRemind(l, uid, v) {
    const val = v === null || v === '' ? null : Math.max(0, Math.min(10080, Number(v) || 0));
    db.prepare('UPDATE meeting_attendees SET remind_before=?, remind_sent=? WHERE meeting_id=? AND user_id=?').run(val, (l.meeting_at || 0) <= now() ? 1 : 0, l.id, uid);
  }
  app.post('/api/lists/:id/my-remind', auth, wrap((req, res) => {
    const l = db.prepare("SELECT * FROM lists WHERE id=? AND kind='meeting'").get(Number(req.params.id));
    if (!l || !attendeeRow(l.id, req.user.id)) throw new HttpError(404, 'Nie masz zaproszenia na to spotkanie');
    setMyRemind(l, req.user.id, req.body?.remindBefore);
    res.json({ ok: true });
  }));
  /** Odpowiedź na zaproszenie: będę / nie będę */
  app.post('/api/lists/:id/rsvp', auth, wrap((req, res) => {
    const l = db.prepare("SELECT * FROM lists WHERE id=? AND kind='meeting'").get(Number(req.params.id));
    const a = l && attendeeRow(l.id, req.user.id);
    if (!a) throw new HttpError(404, 'Nie masz zaproszenia na to spotkanie');
    const st = req.body?.status === 'declined' ? 'declined' : 'accepted';
    db.prepare('UPDATE meeting_attendees SET status=? WHERE meeting_id=? AND user_id=?').run(st, l.id, req.user.id);
    if (req.body?.remindBefore !== undefined) setMyRemind(l, req.user.id, req.body.remindBefore);
    if (a.status !== st) notifyUser(l.owner_id, { title: `${st === 'accepted' ? '✅' : '❌'} ${req.user.name} ${st === 'accepted' ? 'będzie' : 'nie będzie'} na spotkaniu`, body: `${l.title} · ${fmtWhen(l.meeting_at)}`, url: `/?meeting=${l.id}`, tag: `rsvp-${l.id}-${req.user.id}` }).catch(() => {});
    res.json({ ok: true, status: st });
  }));

  /** Przenieś niezrobione punkty ze spotkania do checklisty klienta */
  app.post('/api/lists/:id/to-client', auth, wrap((req, res) => {
    const l = listOr404(req.params.id, req, true);
    clientOkReq = req;
    const clientId = clientOk(l.owner_id, req.body?.clientId || l.client_id);
    if (clientId) getCore().guardClient(req.user, getCore().clientById(clientId), true);
    if (!clientId) throw new HttpError(400, 'Wybierz klienta');
    const target = req.body?.target === 'goals' ? 'goals' : 'checklist';
    const items = db.prepare('SELECT * FROM list_items WHERE list_id=? AND done=0 ORDER BY position, id').all(l.id);
    const t = now();
    let n = 0;
    db.transaction(() => {
      if (target === 'checklist') {
        let p = db.prepare('SELECT COALESCE(MAX(position),0) p FROM checklist_items WHERE client_id=?').get(clientId).p;
        const ins = db.prepare('INSERT INTO checklist_items (client_id,text,note,color,position,created_at,due_at,remind_before) VALUES (?,?,?,?,?,?,?,?)');
        items.forEach((i) => { ins.run(clientId, i.text, i.note, i.color, ++p, t, i.due_at, i.remind_before); n++; });
      } else {
        const g = { id: goalsListFor(getCore().clientById(clientId)) };
        let p = db.prepare('SELECT COALESCE(MAX(position),0) p FROM list_items WHERE list_id=?').get(g.id).p;
        const ins = db.prepare('INSERT INTO list_items (list_id,text,note,color,due,position,created_at) VALUES (?,?,?,?,?,?,?)');
        items.forEach((i) => { ins.run(g.id, i.text, i.note, i.color, i.due, ++p, t); n++; });
      }
      db.prepare('UPDATE clients SET updated_at=? WHERE id=?').run(t, clientId);
    })();
    res.json({ ok: true, copied: n });
  }));

  /* Punkty list */
  app.post('/api/lists/:id/items', auth, wrap((req, res) => {
    const l = listOr404(req.params.id, req, true);
    const b = req.body || {};
    const text = str(b.text, 500).trim();
    if (!text) throw new HttpError(400, 'Wpisz treść');
    const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM list_items WHERE list_id=?').get(l.id).p;
    clientOkReq = req;
    const cid = b.clientId ? clientOk(0, b.clientId) : null;
    const r = db.prepare('INSERT INTO list_items (list_id,text,note,color,due,position,created_at,client_id) VALUES (?,?,?,?,?,?,?,?)')
      .run(l.id, text, str(b.note, 5000), COLORS.includes(b.color) ? b.color : '', str(b.due, 20), pos, now(), cid);
    const id = Number(r.lastInsertRowid);
    getCore().applyTaskFields('list_items', id, { dueAt: b.dueAt, remindBefore: b.remindBefore });
    if (b.due && /^\d{4}-\d{2}$/.test(b.due)) { const [y, m] = b.due.split('-').map(Number); db.prepare('UPDATE list_items SET due_at=? WHERE id=?').run(new Date(y, m, 0, 23, 59).getTime(), id); }
    touch(l.id);
    getCore().notifyMentions(text, req.user, { where: l.title || 'zadanie', url: l.kind === 'goals' && l.client_id ? `/?client=${l.client_id}` : '/?section=tasks', tag: `li-m-${id}` });
    if (l.kind === 'todo' && Array.isArray(b.people) && b.people.length) setPeople(id, b.people, req, text);
    res.json(shapeItem(db.prepare('SELECT * FROM list_items WHERE id=?').get(id)));
  }));

  app.patch('/api/list-items/:id', auth, wrap((req, res) => {
    const i = itemOr404(req.params.id, req);
    const b = req.body || {};
    if (i.tagged) { // oznaczona osoba: tylko „zrobione”
      if (typeof b.done !== 'boolean') throw new HttpError(403, 'Zadanie zmienia osoba, która je utworzyła');
      db.prepare('UPDATE list_items SET done=?, done_at=? WHERE id=?').run(b.done ? 1 : 0, b.done ? now() : null, i.id);
      if (b.done) notifyUser(i.owner_id, { title: `✅ ${req.user.name} wykonał(a) zadanie`, body: i.text.slice(0, 160), url: '/?section=tasks', tag: `li-d-${i.id}` }).catch(() => {});
      touch(i.list_id);
      return res.json({ ok: true });
    }
    if (i.kind === 'todo' && Array.isArray(b.people)) setPeople(i.id, b.people, req, i.text);
    if (typeof b.text === 'string' && b.text.trim()) db.prepare('UPDATE list_items SET text=? WHERE id=?').run(str(b.text, 500).trim(), i.id);
    if (typeof b.note === 'string') db.prepare('UPDATE list_items SET note=? WHERE id=?').run(str(b.note, 5000), i.id);
    if (typeof b.done === 'boolean') db.prepare('UPDATE list_items SET done=? WHERE id=?').run(b.done ? 1 : 0, i.id);
    if (typeof b.color === 'string' && (b.color === '' || COLORS.includes(b.color))) db.prepare('UPDATE list_items SET color=? WHERE id=?').run(b.color, i.id);
    if (typeof b.due === 'string') {
      db.prepare('UPDATE list_items SET due=? WHERE id=?').run(str(b.due, 20), i.id);
      // cel z miesiącem: termin = koniec miesiąca
      const dueAt = /^\d{4}-\d{2}$/.test(b.due) ? (() => { const [y, m] = b.due.split('-').map(Number); return new Date(y, m, 0, 23, 59).getTime(); })() : null;
      db.prepare('UPDATE list_items SET due_at=?, notified_overdue=0 WHERE id=?').run(dueAt, i.id);
    }
    clientOkReq = req;
    if (b.clientId !== undefined) clientOk(0, b.clientId);
    getCore().applyTaskFields('list_items', i.id, b);
    touch(i.list_id);
    res.json({ ok: true });
  }));

  /** Zadania innych osób, w których mnie oznaczono */
  app.get('/api/tagged-tasks', auth, wrap((req, res) => {
    const rows = db.prepare(`SELECT li.*, l.owner_id, u.name AS owner_name, c.name AS client_name FROM item_people p JOIN list_items li ON li.id=p.item_id
      JOIN lists l ON l.id=li.list_id LEFT JOIN users u ON u.id=l.owner_id LEFT JOIN clients c ON c.id=li.client_id
      WHERE p.user_id=? AND l.kind='todo' ORDER BY li.done, COALESCE(li.due_at, 9e15), li.id DESC LIMIT 300`).all(req.user.id);
    res.json(rows.map((i) => ({ ...shapeItem(i), ownerId: i.owner_id, ownerName: i.owner_name || '', clientName: i.client_name || '' })));
  }));

  /* ---------- pliki (zdjęcia z aparatu, dokumenty) przy zadaniach, punktach spotkań i notatnikach ---------- */
  const INLINE = /^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/plain)$/;
  function takeFiles(req, res, next, listId, itemId) {
    getUpload().array('files', 10)(req, res, (err) => {
      if (err) return next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? `Plik jest za duży (max ${MAX_UPLOAD_MB} MB)` : err.message));
      const ins = db.prepare('INSERT INTO list_files (list_id,item_id,filename,stored_name,mime,size,uploaded_by,created_at) VALUES (?,?,?,?,?,?,?,?)');
      (req.files || []).forEach((f) => ins.run(listId, itemId, Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 255), f.filename, f.mimetype || 'application/octet-stream', f.size, req.user.id, now()));
      touch(listId);
      res.json({ ok: true, count: (req.files || []).length });
    });
  }
  app.post('/api/list-items/:id/files', auth, (req, res, next) => {
    let i;
    try { i = itemOr404(req.params.id, req); if (i.tagged) throw new HttpError(403, 'Pliki dodaje osoba, która utworzyła zadanie'); } catch (e) { return next(e); }
    takeFiles(req, res, next, i.list_id, i.id);
  });
  app.post('/api/lists/:id/files', auth, (req, res, next) => {
    let l;
    try { l = listOr404(req.params.id, req, true); } catch (e) { return next(e); }
    takeFiles(req, res, next, l.id, null);
  });
  /** dostęp do pliku: jak do listy (oznaczony w zadaniu – podgląd plików tego zadania) */
  function lfileOr404(id, req, needEdit) {
    const f = db.prepare('SELECT * FROM list_files WHERE id=?').get(Number(id));
    if (!f) throw new HttpError(404, 'Nie znaleziono pliku');
    const l = db.prepare('SELECT * FROM lists WHERE id=?').get(f.list_id);
    if (!l) throw new HttpError(404, 'Nie znaleziono pliku');
    if (!needEdit && f.item_id && l.kind === 'todo' && l.owner_id !== req.user.id && isTagged(f.item_id, req.user.id)) return f;
    listAccess(req, l, needEdit);
    return f;
  }
  app.get('/api/list-files/:id', auth, wrap((req, res) => {
    const f = lfileOr404(req.params.id, req, false);
    const file = path.join(UPLOAD_DIR, f.stored_name);
    if (!fs.existsSync(file)) throw new HttpError(404, 'Plik nie istnieje');
    const inline = req.query.download !== '1' && INLINE.test(f.mime);
    res.setHeader('Content-Type', inline ? f.mime : 'application/octet-stream');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    fs.createReadStream(file).pipe(res);
  }));
  app.delete('/api/list-files/:id', auth, wrap((req, res) => {
    const f = lfileOr404(req.params.id, req, true);
    db.prepare('DELETE FROM list_files WHERE id=?').run(f.id);
    fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {});
    res.json({ ok: true });
  }));

  app.delete('/api/list-items/:id', auth, wrap((req, res) => {
    const i = itemOr404(req.params.id, req);
    if (i.tagged) throw new HttpError(403, 'Zadanie usuwa osoba, która je utworzyła');
    db.prepare('DELETE FROM list_items WHERE id=?').run(i.id);
    touch(i.list_id);
    res.json({ ok: true });
  }));

  /** Plik .ics jednego spotkania – „Dodaj do kalendarza” */
  app.get('/api/lists/:id/ics', auth, wrap((req, res) => {
    const l = listOr404(req.params.id, req, false);
    const ics = gcal?.meetingIcs(l.id, req.hostname);
    if (!ics) throw new HttpError(404, 'To nie jest spotkanie');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="spotkanie-${l.id}.ics"`);
    res.send(ics);
  }));

  /* Przypomnienia push przed spotkaniem (co 30 s) */
  setInterval(async () => {
    try {
      const due = db.prepare(`SELECT l.*, c.name AS client_name FROM lists l LEFT JOIN clients c ON c.id=l.client_id
        WHERE l.kind='meeting' AND l.remind_sent=0 AND l.remind_before>0 AND l.meeting_at IS NOT NULL
        AND l.meeting_at - l.remind_before*60000 <= ?`).all(now());
      for (const m of due) {
        db.prepare('UPDATE lists SET remind_sent=1 WHERE id=?').run(m.id);
        if (m.meeting_at < now() - 3600e3) continue; // za stare – nie wysyłaj
        const hhmm = fmtHM(m.meeting_at);
        await notifyUser(m.created_by || m.owner_id, {
          title: `${m.video_room ? '📹 Wideorozmowa' : '🤝 Spotkanie'} o ${hhmm}`, body: `${m.title}${m.location && !m.video_room ? ` · ${m.location}` : ''}`,
          url: `/?ws=${m.owner_id}&meeting=${m.id}`, tag: `meeting-${m.id}`,
        });
      }
      // uczestnicy (zaproszeni, którzy nie odrzucili) – to samo przypomnienie co organizator
      const att = db.prepare(`SELECT a.user_id, l.* FROM meeting_attendees a JOIN lists l ON l.id=a.meeting_id
        WHERE a.remind_sent=0 AND a.status<>'declined' AND l.meeting_at IS NOT NULL AND COALESCE(a.remind_before, MAX(l.remind_before, 15)) > 0
        AND l.meeting_at - COALESCE(a.remind_before, MAX(l.remind_before, 15))*60000 <= ?`).all(now());
      for (const m of att) {
        db.prepare('UPDATE meeting_attendees SET remind_sent=1 WHERE meeting_id=? AND user_id=?').run(m.id, m.user_id);
        if (m.meeting_at < now() - 3600e3) continue;
        await notifyUser(m.user_id, { title: `${m.video_room ? '📹 Wideorozmowa' : '🤝 Wspólne spotkanie'} o ${fmtHM(m.meeting_at)}`, body: `${m.title}${m.location ? ` · ${m.location}` : ''} · organizuje ${uname(m.owner_id)}`, url: `/?meeting=${m.id}`, tag: `meeting-${m.id}` });
      }
      // wideorozmowa się zaczyna: organizator i osoby, które zaakceptowały – powiadomienie z przyciskiem „Dołącz”
      const t = now();
      for (const m of db.prepare("SELECT * FROM lists WHERE kind='meeting' AND video_room IS NOT NULL AND start_sent=0 AND meeting_at <= ? AND meeting_at > ?").all(t + 60e3, t - 10 * 60e3)) {
        db.prepare('UPDATE lists SET start_sent=1 WHERE id=?').run(m.id);
        const ids = [m.owner_id, ...db.prepare("SELECT user_id FROM meeting_attendees WHERE meeting_id=? AND status='accepted' AND start_sent=0").all(m.id).map((a) => a.user_id)];
        db.prepare("UPDATE meeting_attendees SET start_sent=1 WHERE meeting_id=?").run(m.id);
        for (const uid of [...new Set(ids)]) await notifyUser(uid, { title: '📹 Wideorozmowa się zaczyna', body: `${m.title} · dotknij, aby dołączyć`, url: `/?meeting=${m.id}&video=${m.video_room}`, tag: `vstart-${m.id}`, sticky: true }).catch(() => {});
      }
    } catch (e) { console.error('meeting reminders', e); }
  }, 30e3);

  /** Wywołaj przy usuwaniu klienta – usuwa jego „Cele” (spotkania zostają, bez klienta) */
  const deleteClientLists = (clientId) => db.prepare("DELETE FROM lists WHERE kind='goals' AND client_id=?").run(clientId);

  /** Wideorozmowa zaplanowana z Panelu centralnego (organizator = konto panelu) – ten sam pokój w obu CRM-ach */
  function hubVideoMeeting(owner, b) {
    const t = now();
    const at = parseWhen(b.meetingAt);
    if (!at) throw new HttpError(400, 'Podaj termin');
    const room = String(b.room || '').toLowerCase();
    if (!video.ROOM_RE.test(room)) throw new HttpError(400, 'Nieprawidłowy pokój');
    const ex = db.prepare("SELECT * FROM lists WHERE kind='meeting' AND video_room=? AND owner_id=?").get(room, owner.id);
    let id = ex?.id;
    if (!ex) {
      id = Number(db.prepare(`INSERT INTO lists (owner_id,kind,client_id,title,meeting_at,duration_min,location,remind_before,remind_sent,created_by,created_at,updated_at,video_room)
        VALUES (?,'meeting',NULL,?,?,?,?,?,?,?,?,?,?)`).run(owner.id, str(b.title, 200).trim() || 'Wideorozmowa', at, dur(b.durationMin), '📹 Wideorozmowa', 0, 1, owner.id, t, t, room).lastInsertRowid);
    } else {
      db.prepare('UPDATE lists SET title=?, meeting_at=?, duration_min=?, updated_at=? WHERE id=?').run(str(b.title, 200).trim() || ex.title, at, dur(b.durationMin), t, id);
      if (ex.meeting_at !== at) { db.prepare('UPDATE lists SET start_sent=0 WHERE id=?').run(id); db.prepare('UPDATE meeting_attendees SET remind_sent=0, start_sent=0 WHERE meeting_id=?').run(id); }
    }
    setAttendees(db.prepare('SELECT * FROM lists WHERE id=?').get(id), b.attendees || [], { user: owner });
    return id;
  }
  function hubVideoCancel(owner, room) {
    const m = db.prepare("SELECT * FROM lists WHERE kind='meeting' AND video_room=? AND owner_id=?").get(String(room || ''), owner.id);
    if (!m) return false;
    const to = attendeesOf(m.id).filter((a) => a.status !== 'declined').map((a) => a.user_id);
    notifyAll(to, { title: `❌ Odwołano wideorozmowę · ${m.title}`, body: `${fmtWhen(m.meeting_at)} (odwołał(a): ${owner.name})`, url: '/', tag: `invite-${m.id}` });
    db.prepare('DELETE FROM lists WHERE id=?').run(m.id);
    return true;
  }
  function rsvpAs(uid, meetingId, status, remindBefore) {
    const l = db.prepare("SELECT * FROM lists WHERE id=? AND kind='meeting'").get(Number(meetingId));
    const a = l && attendeeRow(l.id, uid);
    if (!a) throw new HttpError(404, 'Brak zaproszenia');
    const st = status === 'declined' ? 'declined' : 'accepted';
    db.prepare('UPDATE meeting_attendees SET status=? WHERE meeting_id=? AND user_id=?').run(st, l.id, uid);
    if (remindBefore !== undefined) setMyRemind(l, uid, remindBefore);
    if (a.status !== st) notifyUser(l.owner_id, { title: `${st === 'accepted' ? '✅' : '❌'} ${uname(uid)} ${st === 'accepted' ? 'będzie' : 'nie będzie'} na spotkaniu`, body: `${l.title} · ${fmtWhen(l.meeting_at)}`, url: `/?meeting=${l.id}`, tag: `rsvp-${l.id}-${uid}` }).catch(() => {});
    return st;
  }
  return { loadLists, deleteClientLists, goalsListFor, hubVideoMeeting, hubVideoCancel, rsvpAs };
};
