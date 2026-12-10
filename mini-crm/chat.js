'use strict';
/**
 * Czat między użytkownikami + status online
 * Zdarzenia na żywo: Server-Sent Events (/api/events)
 *  - "presence": kto jest online
 *  - "message":  nowa wiadomość
 *  - "read":     odbiorca przeczytał wiadomości
 */
module.exports = function chat({ app, db, auth, wrap, HttpError, now, notifyUser, upload, UPLOAD_DIR, MAX_UPLOAD_MB }) {
  const fs = require('fs'); const path = require('path');
  const VMARK = /\[\[wideo:([a-z0-9-]{10,64})\]\]/;
  /** powiadomienie o wiadomości – zaproszenie na wideorozmowę wygląda jak połączenie przychodzące */
  const vPush = (fromName, body, base) => {
    const v = VMARK.exec(body || '');
    if (!v) return null;
    return { ...base, title: `📹 ${fromName} zaprasza na wideorozmowę`, body: 'Dotknij, aby dołączyć do rozmowy.', url: `${base.url}${base.url.includes('?') ? '&' : '?'}video=${v[1]}`, tag: `video-${v[1]}`, noBanner: true, sticky: true };
  };
  db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY,
      from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      read_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_msg_pair ON messages(from_id, to_id, id);
    CREATE INDEX IF NOT EXISTS idx_msg_unread ON messages(to_id, read_at);
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS chat_group_members (group_id INTEGER NOT NULL REFERENCES chat_groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, last_read_id INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (group_id, user_id));
  `);
  {
    const mcols = db.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
    if (!mcols.includes('group_id')) db.exec('ALTER TABLE messages ADD COLUMN group_id INTEGER REFERENCES chat_groups(id) ON DELETE CASCADE');
    db.exec('CREATE INDEX IF NOT EXISTS idx_msg_group ON messages(group_id, id)');
  }
  const ucols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!ucols.includes('last_seen')) db.exec('ALTER TABLE users ADD COLUMN last_seen INTEGER');
  if (!db.prepare('PRAGMA table_info(messages)').all().some((c) => c.name === 'author_id')) db.exec('ALTER TABLE messages ADD COLUMN author_id INTEGER');
  if (!db.prepare('PRAGMA table_info(messages)').all().some((c) => c.name === 'deleted_at')) db.exec('ALTER TABLE messages ADD COLUMN deleted_at INTEGER');
  // „Usuń u mnie” / wyczyszczona historia – wiadomość ukryta tylko dla danej osoby (konta)
  db.exec(`CREATE TABLE IF NOT EXISTS message_hidden (user_id INTEGER NOT NULL, message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE, PRIMARY KEY (user_id, message_id));`);
  const NOT_HIDDEN = 'id NOT IN (SELECT message_id FROM message_hidden WHERE user_id=?)';
  // Załączniki czatu: pliki, zdjęcia, wiadomości głosowe
  db.exec(`CREATE TABLE IF NOT EXISTS chat_files (id INTEGER PRIMARY KEY, stored_name TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
    uploaded_by INTEGER, created_at INTEGER NOT NULL, voice INTEGER NOT NULL DEFAULT 0, duration INTEGER)`);
  if (!db.prepare('PRAGMA table_info(messages)').all().some((c) => c.name === 'file_id')) db.exec('ALTER TABLE messages ADD COLUMN file_id INTEGER');
  const fileRow = (id) => (id ? db.prepare('SELECT * FROM chat_files WHERE id=?').get(id) : null);
  const fileLabel = (f) => (!f ? '' : f.voice ? '🎤 Wiadomość głosowa' : /^image\//.test(f.mime) ? '📷 Zdjęcie' : `📎 ${f.filename}`);
  /** treść do podglądu / powiadomienia: tekst albo opis załącznika */
  const preview = (m) => (m.deleted_at ? '🚫 wiadomość wycofana' : m.body || fileLabel(fileRow(m.file_id)));
  /** załącznik do nowej wiadomości – tylko własny, jeszcze niewysłany */
  function takeFile(req) {
    const id = Number(req.body?.fileId) || 0; if (!id) return null;
    const f = fileRow(id);
    if (!f || f.uploaded_by !== req.user.id || db.prepare('SELECT 1 FROM messages WHERE file_id=?').get(id)) throw new HttpError(400, 'Nieprawidłowy załącznik');
    return f;
  }
  /* ---------- Konta wspólne (np. BOK = Daria, Justyna, Paulina) ---------- */
  const membersOfAcc = (id) => db.prepare('SELECT id FROM users WHERE parent_id=?').all(id).map((r) => r.id);
  const parentOf = (id) => db.prepare('SELECT parent_id FROM users WHERE id=?').get(id)?.parent_id || null;
  const sharedAccounts = () => db.prepare('SELECT DISTINCT parent_id id FROM users WHERE parent_id IS NOT NULL').all().map((r) => r.id);

  /* ---------- Połączenia na żywo ---------- */
  const conns = new Map(); // userId -> Set(res)
  const byConnId = new Map(); // connId -> res
  const crypto = require('crypto');
  /** Czy użytkownik ma teraz CRM na ekranie (karta widoczna)? */
  const isLooking = (id) => [...(conns.get(id) || [])].some((r) => r.state.visible);
  /** Czy użytkownik patrzy właśnie na tę rozmowę (okno widoczne + otwarty czat z tą osobą / grupą) */
  const isLookingAt = (id, w) => [...(conns.get(id) || [])].some((r) => r.state.visible
    && ((w.user && r.state.chatWith === w.user) || (w.group && r.state.chatGroup === w.group)));
  const isOnlineSelf = (id) => (conns.get(id)?.size || 0) > 0;
  // konto wspólne jest online, gdy pracuje na nim którakolwiek z osób
  // konto Panelu centralnego jest „dostępne”, gdy ktoś ma panel otwarty (ostatnia aktywność do 3 min)
  const hubLive = (id) => { const u = db.prepare('SELECT is_hub, last_seen FROM users WHERE id=?').get(id); return !!u?.is_hub && (u.last_seen || 0) > Date.now() - 3 * 60e3; };
  const isOnline = (id) => isOnlineSelf(id) || hubLive(id) || membersOfAcc(id).some(isOnlineSelf);
  const onlineIds = () => { const ids = new Set([...conns.keys()].filter(isOnlineSelf)); sharedAccounts().forEach((a) => { if (isOnline(a)) ids.add(a); }); return [...ids]; };

  function send(userId, event, data) {
    const set = conns.get(userId);
    if (!set) return;
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    set.forEach((res) => res.write(payload));
  }
  /** wysyłka do konta i wszystkich osób na nim pracujących */
  const sendAcc = (userId, event, data) => { send(userId, event, data); membersOfAcc(userId).forEach((m) => send(m, event, data)); };
  function broadcastPresence() {
    const online = onlineIds();
    for (const id of conns.keys()) send(id, 'presence', { online });
  }
  const touch = (id) => db.prepare('UPDATE users SET last_seen=? WHERE id=?').run(now(), id);

  app.get('/api/events', auth, (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // nginx: nie buforuj
    });
    res.write('retry: 5000\n\n');
    const uid = req.user.id;
    const connId = crypto.randomBytes(12).toString('hex');
    res.state = { visible: false, chatWith: null, chatGroup: null, uid };
    byConnId.set(connId, res);
    res.write(`event: hello\ndata: ${JSON.stringify({ connId })}\n\n`);
    const wasOnline = isOnlineSelf(uid);
    if (!conns.has(uid)) conns.set(uid, new Set());
    conns.get(uid).add(res);
    touch(uid);
    send(uid, 'presence', { online: onlineIds() });
    if (!wasOnline) broadcastPresence();
    const ping = setInterval(() => { res.write(': ping\n\n'); }, 25e3);
    req.on('close', () => {
      clearInterval(ping);
      conns.get(uid)?.delete(res);
      byConnId.delete(connId);
      touch(uid);
      if (!isOnlineSelf(uid)) { conns.delete(uid); broadcastPresence(); }
    });
  });

  // Klient zgłasza, czy karta jest widoczna i z kim ma otwartą rozmowę
  app.post('/api/presence', auth, (req, res) => {
    const r = byConnId.get(String(req.body?.connId || ''));
    if (r && r.state.uid === req.user.id) {
      r.state.visible = !!req.body.visible;
      r.state.chatWith = Number(req.body.chatWith) || null;
      r.state.chatGroup = Number(req.body.chatGroup) || null;
    }
    res.json({ ok: true });
  });

  /* ---------- Kontakty ---------- */
  app.get('/api/chat/contacts', auth, (req, res) => {
    const me = req.user.id;
    const acc = parentOf(me);
    const users = db.prepare('SELECT id, name, login, role, is_admin, last_seen, COALESCE(is_hub,0) is_hub FROM users WHERE id<>? AND (? IS NULL OR id<>?) ORDER BY name').all(me, acc, acc);
    const nMembers = new Map(db.prepare('SELECT parent_id id, COUNT(*) n FROM users WHERE parent_id IS NOT NULL GROUP BY parent_id').all().map((r) => [r.id, r.n]));
    const unread = new Map(db.prepare('SELECT from_id, COUNT(*) n FROM messages WHERE to_id=? AND read_at IS NULL AND group_id IS NULL GROUP BY from_id').all(me).map((r) => [r.from_id, r.n]));
    const lastQ = db.prepare(`SELECT * FROM messages WHERE group_id IS NULL AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?)) AND ${NOT_HIDDEN} ORDER BY id DESC LIMIT 1`);
    const last = { get: (a, b, c, d) => lastQ.get(a, b, c, d, a) };
    const lbody = (m) => preview(m).slice(0, 80);
    // własne konto techniczne z Panelu centralnego (ta sama osoba) – nie pokazujemy rozmowy „ze sobą”
    const myName = String(req.user.name || '').trim().toLowerCase();
    const out = users.filter((u) => !(u.is_hub && myName && String(u.name || '').trim().toLowerCase() === myName && !unread.get(u.id) && !last.get(me, u.id, u.id, me))).map((u) => {
      const m = last.get(me, u.id, u.id, me);
      return {
        id: u.id, name: u.is_hub ? `${u.name} (Panel centralny)` : u.name, login: u.login, role: u.is_admin ? 'admin' : u.role, hub: !!u.is_hub,
        online: isOnline(u.id), lastSeen: u.last_seen,
        unread: unread.get(u.id) || 0, shared: nMembers.get(u.id) || 0,
        last: m ? { body: lbody(m), at: m.created_at, mine: m.from_id === me } : null,
      };
    });
    // osoba na koncie wspólnym: rozmowy prowadzone „jako konto” (np. jako BOK) – wspólne dla wszystkich osób
    if (acc) {
      const accName = db.prepare('SELECT name FROM users WHERE id=?').get(acc)?.name || 'konto';
      const unreadAcc = new Map(db.prepare('SELECT from_id, COUNT(*) n FROM messages WHERE to_id=? AND read_at IS NULL AND group_id IS NULL GROUP BY from_id').all(acc).map((r) => [r.from_id, r.n]));
      db.prepare('SELECT DISTINCT CASE WHEN from_id=? THEN to_id ELSE from_id END AS other FROM messages WHERE group_id IS NULL AND (from_id=? OR to_id=?)').all(acc, acc, acc)
        .map((r) => r.other).filter((x) => x !== acc && x !== me).forEach((x) => {
          const u = db.prepare('SELECT id, name, login, role, is_admin, last_seen FROM users WHERE id=?').get(x); if (!u) return;
          const m = last.get(acc, x, x, acc);
          out.push({ id: u.id, as: acc, asName: accName, name: u.name, login: u.login, role: u.is_admin ? 'admin' : u.role, online: isOnline(u.id), lastSeen: u.last_seen,
            unread: unreadAcc.get(u.id) || 0, last: m ? { body: lbody(m), at: m.created_at, mine: m.from_id === acc } : null });
        });
    }
    res.json(out.sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0) || a.name.localeCompare(b.name, 'pl')));
  });

  app.get('/api/chat/unread', auth, (req, res) => {
    const acc = parentOf(req.user.id);
    const direct = db.prepare('SELECT COUNT(*) n FROM messages WHERE to_id=? AND read_at IS NULL AND group_id IS NULL').get(req.user.id).n
      + (acc ? db.prepare('SELECT COUNT(*) n FROM messages WHERE to_id=? AND read_at IS NULL AND group_id IS NULL').get(acc).n : 0);
    const groups = db.prepare(`SELECT COUNT(*) n FROM messages m JOIN chat_group_members g ON g.group_id=m.group_id AND g.user_id=?
      WHERE m.id > g.last_read_id AND m.from_id<>?`).get(req.user.id, req.user.id).n;
    res.json({ unread: direct + groups });
  });

  /* ---------- Grupy ---------- */
  const memberIds = (gid) => db.prepare('SELECT user_id FROM chat_group_members WHERE group_id=?').all(gid).map((r) => r.user_id);
  const groupOr404 = (id, req) => {
    const g = db.prepare('SELECT * FROM chat_groups WHERE id=?').get(Number(id));
    if (!g || !db.prepare('SELECT 1 FROM chat_group_members WHERE group_id=? AND user_id=?').get(g.id, req.user.id)) throw new HttpError(404, 'Nie znaleziono grupy');
    return g;
  };
  const canManage = (g, u) => g.created_by === u.id || u.is_admin || u.role === 'admin';
  app.get('/api/chat/groups', auth, (req, res) => {
    const me = req.user.id;
    const gs = db.prepare(`SELECT g.*, m.last_read_id FROM chat_groups g JOIN chat_group_members m ON m.group_id=g.id AND m.user_id=? ORDER BY g.name`).all(me);
    res.json(gs.map((g) => {
      const last = db.prepare(`SELECT m.*, u.name FROM messages m LEFT JOIN users u ON u.id=m.from_id WHERE group_id=? AND m.${NOT_HIDDEN} ORDER BY m.id DESC LIMIT 1`).get(g.id, me);
      if (last) last.body = preview(last);
      return {
        id: g.id, name: g.name, createdBy: g.created_by, canManage: canManage(g, req.user), members: memberIds(g.id),
        unread: db.prepare('SELECT COUNT(*) n FROM messages WHERE group_id=? AND id>? AND from_id<>?').get(g.id, g.last_read_id, me).n,
        last: last ? { body: last.body.slice(0, 80), at: last.created_at, mine: last.from_id === me, name: last.name } : null,
      };
    }).sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0)));
  });
  app.post('/api/chat/groups', auth, wrap((req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 60);
    if (!name) throw new HttpError(400, 'Podaj nazwę grupy');
    const members = new Set([req.user.id, ...(Array.isArray(req.body?.members) ? req.body.members.map(Number) : [])]);
    const r = db.prepare('INSERT INTO chat_groups (name,created_by,created_at) VALUES (?,?,?)').run(name, req.user.id, now());
    const gid = Number(r.lastInsertRowid);
    const ins = db.prepare('INSERT OR IGNORE INTO chat_group_members (group_id,user_id) SELECT ?, id FROM users WHERE id=?');
    members.forEach((u) => ins.run(gid, u));
    memberIds(gid).forEach((u) => send(u, 'groups', { changed: gid }));
    res.json({ id: gid });
  }));
  app.patch('/api/chat/groups/:id', auth, wrap((req, res) => {
    const g = groupOr404(req.params.id, req);
    if (!canManage(g, req.user)) throw new HttpError(403, 'Grupą zarządza jej twórca');
    const b = req.body || {};
    const before = memberIds(g.id);
    if (typeof b.name === 'string' && b.name.trim()) db.prepare('UPDATE chat_groups SET name=? WHERE id=?').run(b.name.trim().slice(0, 60), g.id);
    (b.add || []).map(Number).forEach((u) => db.prepare('INSERT OR IGNORE INTO chat_group_members (group_id,user_id) SELECT ?, id FROM users WHERE id=?').run(g.id, u));
    (b.remove || []).map(Number).filter((u) => u !== g.created_by).forEach((u) => db.prepare('DELETE FROM chat_group_members WHERE group_id=? AND user_id=?').run(g.id, u));
    new Set([...before, ...memberIds(g.id)]).forEach((u) => send(u, 'groups', { changed: g.id }));
    res.json({ ok: true });
  }));
  app.delete('/api/chat/groups/:id', auth, wrap((req, res) => {
    const g = groupOr404(req.params.id, req);
    const members = memberIds(g.id);
    if (canManage(g, req.user)) db.prepare('DELETE FROM chat_groups WHERE id=?').run(g.id);
    else db.prepare('DELETE FROM chat_group_members WHERE group_id=? AND user_id=?').run(g.id, req.user.id); // opuszczenie grupy
    members.forEach((u) => send(u, 'groups', { changed: g.id }));
    res.json({ ok: true });
  }));
  app.get('/api/chat/groups/:id/messages', auth, wrap((req, res) => {
    const g = groupOr404(req.params.id, req);
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const users = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
    const from = Number(req.query.from) || 0; const to = Number(req.query.to) || 0;
    const lim = from ? 1000 : 50;
    const rows = db.prepare(`SELECT * FROM messages WHERE group_id=? AND id<? AND ${NOT_HIDDEN} ${from ? 'AND created_at>=? AND created_at<?' : ''} ORDER BY id DESC LIMIT ${lim}`)
      .all(g.id, before, req.user.id, ...(from ? [from, to || 9e15] : []));
    const members = db.prepare('SELECT user_id, last_read_id FROM chat_group_members WHERE group_id=?').all(g.id);
    res.json({
      messages: rows.reverse().map((m) => ({ ...shape(m), groupId: g.id, fromName: users.get(m.from_id) || '–', readBy: members.filter((x) => x.user_id !== m.from_id && x.last_read_id >= m.id).length })),
      more: rows.length === lim, members: members.length,
    });
  }));
  app.post('/api/chat/groups/:id/messages', auth, wrap(async (req, res) => {
    const g = groupOr404(req.params.id, req);
    const body = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 4000) : '';
    const file = takeFile(req);
    if (!body && !file) throw new HttpError(400, 'Wiadomość jest pusta');
    const r = db.prepare('INSERT INTO messages (from_id,to_id,body,created_at,group_id,file_id) VALUES (?,?,?,?,?,?)').run(req.user.id, req.user.id, body, now(), g.id, file?.id || null);
    const msg = { ...shape(db.prepare('SELECT * FROM messages WHERE id=?').get(r.lastInsertRowid)), groupId: g.id, groupName: g.name, fromName: req.user.name, readBy: 0 };
    db.prepare('UPDATE chat_group_members SET last_read_id=? WHERE group_id=? AND user_id=?').run(msg.id, g.id, req.user.id);
    for (const u of memberIds(g.id)) {
      send(u, 'message', msg);
      if (u !== req.user.id) { const base = { title: `💬 ${g.name}`, body: `${req.user.name}: ${(body || fileLabel(file)).slice(0, 120)}`, url: `/?chatgroup=${g.id}`, tag: `chatg-${g.id}-${msg.id}`, noBanner: true, sticky: false }; notifyUser(u, vPush(`${req.user.name} (${g.name})`, body, base) || base).catch(() => {}); }
    }
    { const base = { title: `💬 ${g.name}`, body: '', url: `/?chatgroup=${g.id}`, tag: `chatg-${g.id}-${msg.id}`, noBanner: true, sticky: false };
      ringStart(body, req.user.id, memberIds(g.id).filter((u) => u !== req.user.id), vPush(`${req.user.name} (${g.name})`, body, base), `${req.user.name} (${g.name})`, base.url); }
    res.json(msg);
  }));
  app.post('/api/chat/groups/:id/read', auth, wrap((req, res) => {
    const g = groupOr404(req.params.id, req);
    const last = db.prepare('SELECT MAX(id) id FROM messages WHERE group_id=?').get(g.id).id || 0;
    db.prepare('UPDATE chat_group_members SET last_read_id=? WHERE group_id=? AND user_id=?').run(last, g.id, req.user.id);
    memberIds(g.id).forEach((u) => { if (u !== req.user.id) send(u, 'read', { groupId: g.id, by: req.user.id, upTo: last }); });
    res.json({ ok: true });
  }));

  /* ---------- Rozmowa ---------- */
  const otherOr404 = (id) => {
    const u = db.prepare('SELECT id, name FROM users WHERE id=?').get(Number(id));
    if (!u) throw new HttpError(404, 'Nie ma takiego użytkownika');
    return u;
  };
  const nameOf = (id) => db.prepare('SELECT name FROM users WHERE id=?').get(id)?.name || '';
  const fileShape = (f) => (f ? { id: f.id, name: f.filename, mime: f.mime, size: f.size, voice: !!f.voice, duration: f.duration || null } : null);
  const shape = (m) => ({ id: m.id, from: m.from_id, to: m.to_id, body: m.deleted_at ? '' : m.body, file: m.deleted_at ? null : fileShape(fileRow(m.file_id)), deleted: !!m.deleted_at, at: m.created_at, readAt: m.read_at, author: m.author_id || null, authorName: m.author_id ? nameOf(m.author_id) : '' });
  /** „jako konto wspólne”: ?as= / body.as – tylko dla osoby pracującej na tym koncie */
  const actorOf = (req) => {
    const as = Number(req.query?.as || req.body?.as) || 0;
    if (!as) return req.user.id;
    if (parentOf(req.user.id) !== as) throw new HttpError(403, 'Nie pracujesz na tym koncie');
    return as;
  };

  app.get('/api/chat/:userId', auth, wrap((req, res) => {
    const other = otherOr404(req.params.userId);
    const me = actorOf(req);
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const from = Number(req.query.from) || 0; const to = Number(req.query.to) || 0;
    const lim = from ? 1000 : 50;
    const rows = db.prepare(`SELECT * FROM messages WHERE group_id IS NULL AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?)) AND id<? AND ${NOT_HIDDEN}
      ${from ? 'AND created_at>=? AND created_at<?' : ''} ORDER BY id DESC LIMIT ${lim}`)
      .all(me, other.id, other.id, me, before, me, ...(from ? [from, to || 9e15] : []));
    res.json({ messages: rows.reverse().map(shape), more: rows.length === lim });
  }));

  app.post('/api/chat/:userId', auth, wrap(async (req, res) => {
    const other = otherOr404(req.params.userId);
    const me = actorOf(req);
    if (other.id === me || other.id === req.user.id) throw new HttpError(400, 'Nie możesz pisać do siebie');
    const body = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 4000) : '';
    const file = takeFile(req);
    if (!body && !file) throw new HttpError(400, 'Wiadomość jest pusta');
    const asAcc = me !== req.user.id;
    const r = db.prepare('INSERT INTO messages (from_id,to_id,body,created_at,author_id,file_id) VALUES (?,?,?,?,?,?)').run(me, other.id, body, now(), asAcc ? req.user.id : null, file?.id || null);
    const msg = shape(db.prepare('SELECT * FROM messages WHERE id=?').get(r.lastInsertRowid));
    const fromName = asAcc ? `${nameOf(me)} · ${req.user.name}` : req.user.name;
    // do odbiorcy (a gdy to konto wspólne – do wszystkich jego osób) i do nadawcy (wszystkie jego okna / osoby na koncie)
    sendAcc(other.id, 'message', { ...msg, fromName });
    if (asAcc) sendAcc(me, 'message', { ...msg, fromName }); else send(me, 'message', { ...msg, fromName });
    // Push przy każdej wiadomości (telefon / komputer); w otwartym CRM wiadomość pokazuje się w czacie
    const url = membersOfAcc(other.id).length ? `/?chat=${me}&as=${other.id}` : `/?chat=${me}`;
    { const base = { title: `💬 ${fromName}`, body: (body || fileLabel(file)).slice(0, 140), url, tag: `chat-${me}-${msg.id}`, noBanner: true, sticky: false }; notifyUser(other.id, vPush(fromName, body, base) || base).catch(() => {}); ringStart(body, me, [other.id], vPush(fromName, body, base), fromName, url); }
    if (asAcc) membersOfAcc(me).filter((x) => x !== req.user.id).forEach((x) => notifyUser(x, { title: `💬 ${req.user.name} → ${other.name} (jako ${nameOf(me)})`, body: (body || fileLabel(file)).slice(0, 140), url: `/?chat=${other.id}&as=${me}`, tag: `chat-acc-${msg.id}`, noBanner: true, sticky: false }, false).catch(() => {}));
    res.json({ ...msg, fromName });
  }));

  app.post('/api/chat/:userId/read', auth, wrap((req, res) => {
    const other = otherOr404(req.params.userId);
    const me = actorOf(req);
    const t = now();
    const r = db.prepare('UPDATE messages SET read_at=? WHERE from_id=? AND to_id=? AND read_at IS NULL AND group_id IS NULL').run(t, other.id, me);
    if (r.changes) sendAcc(other.id, 'read', { by: me, at: t });
    res.json({ ok: true });
  }));

  /* ---------- Załączniki: wysyłanie i pobieranie ---------- */
  app.post('/api/chat-upload', auth, (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) return next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? `Plik jest za duży (max ${MAX_UPLOAD_MB} MB)` : err.message));
      const f = req.file; if (!f) return next(new HttpError(400, 'Nie wybrano pliku'));
      const voice = req.body?.voice === '1';
      const name = voice ? `wiadomosc-glosowa.${(f.mimetype || '').includes('mp4') ? 'm4a' : (f.mimetype || '').includes('ogg') ? 'ogg' : 'webm'}` : Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 255);
      const r = db.prepare('INSERT INTO chat_files (stored_name, filename, mime, size, uploaded_by, created_at, voice, duration) VALUES (?,?,?,?,?,?,?,?)')
        .run(f.filename, name, (f.mimetype || 'application/octet-stream').split(';')[0], f.size, req.user.id, now(), voice ? 1 : 0, Math.min(3600, Number(req.body?.duration) || 0) || null);
      res.json(fileShape(fileRow(Number(r.lastInsertRowid))));
    });
  });
  const CHAT_INLINE = /^(image\/(png|jpe?g|gif|webp)|audio\/[a-z0-9.+-]+|video\/(mp4|webm)|application\/pdf|text\/plain)$/;
  app.get('/api/chat-file/:id', auth, wrap((req, res) => {
    const f = fileRow(Number(req.params.id));
    const m = f && db.prepare('SELECT * FROM messages WHERE file_id=?').get(f.id);
    if (!f) throw new HttpError(404, 'Nie znaleziono pliku');
    let ok = false;
    if (!m) ok = f.uploaded_by === req.user.id;
    else if (m.group_id) ok = !!db.prepare('SELECT 1 FROM chat_group_members WHERE group_id=? AND user_id=?').get(m.group_id, req.user.id);
    else { const ids = [req.user.id, parentOf(req.user.id)].filter(Boolean); ok = ids.includes(m.from_id) || ids.includes(m.to_id); }
    if (!ok || m?.deleted_at) throw new HttpError(404, 'Nie znaleziono pliku');
    const file = path.join(UPLOAD_DIR, f.stored_name);
    if (!fs.existsSync(file)) throw new HttpError(404, 'Plik nie istnieje');
    const inline = req.query.download !== '1' && CHAT_INLINE.test(f.mime);
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Content-Type', inline ? f.mime : 'application/octet-stream');
    res.sendFile(file, { dotfiles: 'allow' });
  }));

  /* ---------- Historia: dni rozmowy, czyszczenie, cofanie wysłania ---------- */
  // rozmowa wskazana przez ?user= (+ ?as=) albo ?group=; viewer = kto ukrywa (osoba lub konto wspólne)
  function convOf(req) {
    const src = { ...req.query, ...(req.body || {}) };
    if (src.group) { const g = groupOr404(src.group, req); return { where: 'group_id=?', params: [g.id], viewer: req.user.id, group: g }; }
    const other = otherOr404(src.user);
    const me = actorOf({ ...req, query: { as: src.as } });
    return { where: 'group_id IS NULL AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))', params: [me, other.id, other.id, me], viewer: me, me, other };
  }
  app.get('/api/chat-days', auth, wrap((req, res) => {
    const c = convOf(req);
    const tz = Math.max(-840, Math.min(840, Number(req.query.tz) || 0)) * 60000; // getTimezoneOffset() z przeglądarki
    const rows = db.prepare(`SELECT CAST((created_at - ?) / 86400000 AS INTEGER) d, COUNT(*) n, MIN(created_at) first FROM messages WHERE ${c.where} AND ${NOT_HIDDEN} GROUP BY d ORDER BY d DESC LIMIT 400`)
      .all(tz, ...c.params, c.viewer);
    res.json(rows.map((r) => ({ from: r.d * 86400000 + tz, to: (r.d + 1) * 86400000 + tz, n: r.n })));
  }));
  // wyczyść historię (cały czat albo jeden dzień) – tylko u mnie; rozmówca nadal ją widzi
  app.post('/api/chat-clear', auth, wrap((req, res) => {
    const c = convOf(req);
    const from = Number(req.body?.from) || 0; const to = Number(req.body?.to) || 9e15;
    const ids = db.prepare(`SELECT id FROM messages WHERE ${c.where} AND created_at>=? AND created_at<?`).all(...c.params, from, to).map((r) => r.id);
    const ins = db.prepare('INSERT OR IGNORE INTO message_hidden (user_id, message_id) VALUES (?,?)');
    db.transaction(() => ids.forEach((id) => ins.run(c.viewer, id)))();
    if (!c.group) db.prepare(`UPDATE messages SET read_at=? WHERE ${c.where} AND to_id=? AND read_at IS NULL`).run(now(), ...c.params, c.viewer);
    else { const lastId = db.prepare('SELECT MAX(id) id FROM messages WHERE group_id=?').get(c.group.id).id || 0; db.prepare('UPDATE chat_group_members SET last_read_id=MAX(last_read_id, ?) WHERE group_id=? AND user_id=?').run(lastId, c.group.id, req.user.id); }
    res.json({ ok: true, hidden: ids.length });
  }));
  // pojedyncza wiadomość: mode=me (usuń u mnie) | all (cofnij wysłanie u wszystkich – tylko własna, do 48 godz.)
  app.post('/api/chat-msg/:id/delete', auth, wrap((req, res) => {
    const m = db.prepare('SELECT * FROM messages WHERE id=?').get(Number(req.params.id));
    if (!m) throw new HttpError(404, 'Nie znaleziono wiadomości');
    const c = m.group_id ? convOf({ ...req, query: {}, body: { group: m.group_id } })
      : convOf({ ...req, query: {}, body: { user: m.from_id === (Number(req.body?.as) || req.user.id) ? m.to_id : m.from_id, as: req.body?.as } });
    if (!db.prepare(`SELECT 1 FROM messages WHERE id=? AND ${c.where}`).get(m.id, ...c.params)) throw new HttpError(404, 'Nie znaleziono wiadomości');
    if (req.body?.mode === 'all') {
      const mine = m.group_id ? m.from_id === req.user.id : m.from_id === c.me && (!m.author_id || m.author_id === req.user.id || c.me === req.user.id);
      if (!mine) throw new HttpError(403, 'Możesz cofnąć tylko własną wiadomość');
      if (now() - m.created_at > 48 * 3600e3) throw new HttpError(400, 'Wysłanie można cofnąć do 48 godzin – użyj „Usuń u mnie”');
      db.prepare("UPDATE messages SET body='', deleted_at=? WHERE id=?").run(now(), m.id);
      const f = fileRow(m.file_id);
      if (f) { db.prepare('UPDATE messages SET file_id=NULL WHERE id=?').run(m.id); db.prepare('DELETE FROM chat_files WHERE id=?').run(f.id); fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {}); }
      const ev = { id: m.id, groupId: m.group_id || null };
      if (m.group_id) memberIds(m.group_id).forEach((u) => send(u, 'unsend', ev)); else { sendAcc(m.to_id, 'unsend', ev); sendAcc(m.from_id, 'unsend', ev); }
    } else {
      db.prepare('INSERT OR IGNORE INTO message_hidden (user_id, message_id) VALUES (?,?)').run(c.viewer, m.id);
    }
    res.json({ ok: true });
  }));

  /* ---------- Dzwonienie: połączenie wideo „dzwoni” (powtarzane powiadomienia), dopóki ktoś nie odbierze, nie odrzuci albo dzwoniący nie zrezygnuje – maks. 45 s ---------- */
  db.exec(`CREATE TABLE IF NOT EXISTS video_ring (room TEXT NOT NULL, user_id INTEGER NOT NULL, from_id INTEGER NOT NULL, from_name TEXT NOT NULL DEFAULT '',
    payload TEXT NOT NULL, chat_url TEXT NOT NULL DEFAULT '/', started_at INTEGER NOT NULL, last_push INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'ringing', PRIMARY KEY (room, user_id))`);
  const RING_MS = 45000; const RING_EVERY = 6000;
  function ringStart(body, fromId, targets, payload, fromName, chatUrl) {
    const v = VMARK.exec(body || ''); if (!v || !payload) return;
    const t = now();
    const ins = db.prepare('INSERT OR IGNORE INTO video_ring (room,user_id,from_id,from_name,payload,chat_url,started_at,last_push) VALUES (?,?,?,?,?,?,?,?)');
    for (const u of targets) { if (db.prepare('SELECT is_hub FROM users WHERE id=?').get(u)?.is_hub) continue; ins.run(v[1], u, fromId, fromName, JSON.stringify({ ...payload, title: `📹 ${fromName} dzwoni…`, body: 'Wideorozmowa – dotknij, aby odebrać.' }), chatUrl, t, t); }
  }
  const myRingIds = (req) => [req.user.id, parentOf(req.user.id)].filter(Boolean);
  const ringTimer = setInterval(() => {
    const t = now();
    for (const r of db.prepare("SELECT * FROM video_ring WHERE state='ringing'").all()) {
      if (t - r.started_at > RING_MS) {
        db.prepare("UPDATE video_ring SET state='missed' WHERE room=? AND user_id=?").run(r.room, r.user_id);
        const p = JSON.parse(r.payload);
        notifyUser(r.user_id, { title: `📵 Nieodebrane połączenie: ${r.from_name}`, body: 'Dotknij, aby otworzyć rozmowę na czacie.', url: r.chat_url, tag: p.tag, noBanner: true, sticky: false }).catch(() => {});
      } else if (t - r.last_push >= RING_EVERY && !isLooking(r.user_id)) {
        db.prepare('UPDATE video_ring SET last_push=? WHERE room=? AND user_id=?').run(t, r.room, r.user_id);
        notifyUser(r.user_id, JSON.parse(r.payload)).catch(() => {});
      }
    }
    db.prepare('DELETE FROM video_ring WHERE started_at < ?').run(t - 86400000);
  }, 2000);
  ringTimer.unref?.();
  /** stan dzwonienia dla mnie: ringing / answered / declined / cancelled / missed / none */
  app.get('/api/video/ring/:room', auth, wrap((req, res) => {
    const ids = myRingIds(req);
    const r = db.prepare(`SELECT state FROM video_ring WHERE room=? AND user_id IN (${ids.map(() => '?').join(',')}) ORDER BY state='ringing' DESC LIMIT 1`).get(String(req.params.room), ...ids);
    res.json({ state: r?.state || 'none' });
  }));
  /** odebrano / odrzucono (osoba wywoływana) albo zrezygnowano (dzwoniący) */
  app.post('/api/video/ring/:room/:act', auth, wrap((req, res) => {
    const room = String(req.params.room); const act = req.params.act;
    if (!['answer', 'decline', 'cancel'].includes(act)) throw new HttpError(404, 'Nie znaleziono');
    if (act === 'cancel') {
      const me = actorOf(req);
      db.prepare("UPDATE video_ring SET state='cancelled' WHERE room=? AND from_id IN (?,?) AND state='ringing'").run(room, me, req.user.id);
    } else {
      const ids = myRingIds(req);
      db.prepare(`UPDATE video_ring SET state=? WHERE room=? AND state='ringing' AND user_id IN (${ids.map(() => '?').join(',')})`).run(act === 'answer' ? 'answered' : 'declined', room, ...ids);
    }
    res.json({ ok: true });
  }));

  /** Powiadomienie do otwartych okien CRM (baner w aplikacji / zapasowe powiadomienie systemowe) */
  const notifyOpen = (userId, payload) => send(userId, 'notify', payload);
  return { isOnline, notifyOpen };
};
