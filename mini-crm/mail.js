'use strict';
/**
 * ✉️ Wiadomości – wewnętrzna skrzynka (jak poczta): wątki z tematem, odbiorcy, odpowiedzi, archiwum,
 * nieprzeczytane, „przeczytano”, załączniki i odniesienie do rzeczy w CRM-ie
 * (prośba o termin, zadanie od kierownictwa, spotkanie, klient, reklamacja).
 * Plik identyczny w obu CRM-ach. Konta panelu (is_hub) korzystają z tego samego API przez pośrednika panelu.
 */
const fs = require('fs');
const path = require('path');

const REF_TYPES = { request: 'Prośba o termin', task: 'Zadanie', meeting: 'Spotkanie', client: 'Klient', complaint: 'Reklamacja', project: 'Projekt' };

module.exports = function mail({ app, db, auth, wrap, HttpError, now, notifyUser, upload, UPLOAD_DIR }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mail_threads (
      id INTEGER PRIMARY KEY, subject TEXT NOT NULL, created_by INTEGER, created_at INTEGER NOT NULL, last_at INTEGER NOT NULL,
      ref_type TEXT, ref_id INTEGER, ref_label TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS mail_members (
      thread_id INTEGER NOT NULL REFERENCES mail_threads(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
      read_at INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (thread_id, user_id));
    CREATE TABLE IF NOT EXISTS mail_messages (
      id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES mail_threads(id) ON DELETE CASCADE, from_id INTEGER,
      body TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS mail_files (
      id INTEGER PRIMARY KEY, message_id INTEGER NOT NULL REFERENCES mail_messages(id) ON DELETE CASCADE,
      filename TEXT NOT NULL, stored_name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_mail_mem_user ON mail_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_mail_msg_thread ON mail_messages(thread_id);
    CREATE INDEX IF NOT EXISTS idx_mail_ref ON mail_threads(ref_type, ref_id);
  `);
  const str = (v, n) => String(v ?? '').slice(0, n);
  const uname = (id) => db.prepare('SELECT name FROM users WHERE id=?').get(id)?.name || '(konto usunięte)';
  const isHub = (id) => !!db.prepare('SELECT COALESCE(is_hub,0) h FROM users WHERE id=?').get(id)?.h;
  const fileName = (f) => Buffer.from(f.originalname, 'latin1').toString('utf8').replace(/[\\/\r\n"]/g, '_').slice(0, 255);
  const runUpload = (req, res) => new Promise((resolve, reject) => {
    if (!/multipart\/form-data/.test(req.get('content-type') || '')) return resolve();
    upload.array('files', 10)(req, res, (err) => (err ? reject(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? 'Plik jest za duży' : err.message)) : resolve()));
  });
  const dropFiles = (req) => (req.files || []).forEach((f) => fs.rm(f.path, { force: true }, () => {}));
  const ids = (v) => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map(Number).filter(Boolean))];
  const member = (tid, uid) => db.prepare('SELECT * FROM mail_members WHERE thread_id=? AND user_id=?').get(tid, uid);
  const threadOr404 = (id, u) => {
    const t = db.prepare('SELECT * FROM mail_threads WHERE id=?').get(Number(id));
    if (!t || !member(t.id, u.id)) throw new HttpError(404, 'Nie znaleziono wiadomości');
    return t;
  };
  const activeUser = (id) => db.prepare("SELECT id FROM users WHERE id=? AND status<>'pending' AND COALESCE(status,'active')<>'blocked'").get(id);

  /** domyślny adresat przy odpowiedzi „w sprawie”, np. autor prośby o termin */
  function refOwner(type, id) {
    try {
      if (type === 'request' || type === 'task') {
        const r = db.prepare(`SELECT from_id FROM ${type === 'request' ? 'hub_requests' : 'hub_tasks'} WHERE id=?`).get(id);
        return r?.from_id || db.prepare('SELECT id FROM users WHERE COALESCE(is_hub,0)=1 ORDER BY id LIMIT 1').get()?.id || null;
      }
    } catch { /* brak tabel huba */ }
    return null;
  }
  function addMessage(t, u, body, files) {
    const at = now();
    const r = db.prepare('INSERT INTO mail_messages (thread_id,from_id,body,created_at) VALUES (?,?,?,?)').run(t.id, u.id, body, at);
    const mid = Number(r.lastInsertRowid);
    const ins = db.prepare('INSERT INTO mail_files (message_id,filename,stored_name,mime,size) VALUES (?,?,?,?,?)');
    (files || []).forEach((f) => ins.run(mid, fileName(f), f.filename, f.mimetype || 'application/octet-stream', f.size));
    db.prepare('UPDATE mail_threads SET last_at=? WHERE id=?').run(at, t.id);
    // nadawca przeczytał; u pozostałych wątek wraca z archiwum do odebranych
    db.prepare('UPDATE mail_members SET read_at=? WHERE thread_id=? AND user_id=?').run(at, t.id, u.id);
    db.prepare('UPDATE mail_members SET archived=0 WHERE thread_id=? AND user_id<>?').run(t.id, u.id);
    const others = db.prepare('SELECT user_id FROM mail_members WHERE thread_id=? AND user_id<>?').all(t.id, u.id).map((x) => x.user_id);
    others.forEach((uid) => notifyUser(uid, { title: `✉️ ${u.name}: ${t.subject}`.slice(0, 120), body: body.slice(0, 160) || '(załącznik)', url: `/?mail=${t.id}`, tag: `mail-${t.id}` }).catch(() => {}));
    return mid;
  }
  function shapeThread(t, u) {
    const me = member(t.id, u.id);
    const last = db.prepare('SELECT * FROM mail_messages WHERE thread_id=? ORDER BY id DESC LIMIT 1').get(t.id);
    const members = db.prepare('SELECT user_id FROM mail_members WHERE thread_id=?').all(t.id).map((m) => m.user_id);
    const unread = db.prepare('SELECT COUNT(*) n FROM mail_messages WHERE thread_id=? AND from_id<>? AND created_at>?').get(t.id, u.id, me.read_at).n;
    const count = db.prepare('SELECT COUNT(*) n FROM mail_messages WHERE thread_id=?').get(t.id).n;
    const files = db.prepare('SELECT COUNT(*) n FROM mail_files f JOIN mail_messages m ON m.id=f.message_id WHERE m.thread_id=?').get(t.id).n;
    return {
      id: t.id, subject: t.subject, createdBy: t.created_by, createdByName: uname(t.created_by), lastAt: t.last_at, count, unread, files,
      archived: !!me.archived, members: members.map((id) => ({ id, name: uname(id), hub: isHub(id) })),
      last: last ? { fromId: last.from_id, from: uname(last.from_id), body: last.body.slice(0, 160), at: last.created_at } : null,
      sentByMe: !!db.prepare('SELECT 1 FROM mail_messages WHERE thread_id=? AND from_id=?').get(t.id, u.id),
      fromOthers: !!db.prepare('SELECT 1 FROM mail_messages WHERE thread_id=? AND from_id<>?').get(t.id, u.id),
      ref: t.ref_type ? { type: t.ref_type, id: t.ref_id, label: t.ref_label, typeName: REF_TYPES[t.ref_type] || '' } : null,
    };
  }

  // lista: box = inbox | sent | archive | all ; ?ref=type:id – wątki w sprawie danej rzeczy
  app.get('/api/mail', auth, wrap((req, res) => {
    const u = req.user;
    const box = ['inbox', 'sent', 'archive', 'all'].includes(req.query.box) ? req.query.box : 'inbox';
    let rows = db.prepare('SELECT t.* FROM mail_threads t JOIN mail_members m ON m.thread_id=t.id AND m.user_id=? ORDER BY t.last_at DESC LIMIT 500').all(u.id);
    const ref = /^([a-z]+):(\d+)$/.exec(String(req.query.ref || ''));
    if (ref) rows = rows.filter((t) => t.ref_type === ref[1] && t.ref_id === Number(ref[2]));
    let list = rows.map((t) => shapeThread(t, u));
    if (!ref) {
      if (box === 'inbox') list = list.filter((t) => !t.archived && t.fromOthers);
      if (box === 'sent') list = list.filter((t) => !t.archived && t.sentByMe);
      if (box === 'archive') list = list.filter((t) => t.archived);
    }
    const q = String(req.query.q || '').trim().toLowerCase();
    if (q) list = list.filter((t) => [t.subject, t.last?.body, t.ref?.label, ...t.members.map((m) => m.name)].join(' ').toLowerCase().includes(q));
    res.json(list);
  }));
  app.get('/api/mail/unread', auth, wrap((req, res) => {
    const n = db.prepare(`SELECT COUNT(DISTINCT t.id) n FROM mail_threads t JOIN mail_members m ON m.thread_id=t.id AND m.user_id=?
      WHERE EXISTS (SELECT 1 FROM mail_messages x WHERE x.thread_id=t.id AND x.from_id<>? AND x.created_at>m.read_at)`).get(req.user.id, req.user.id).n;
    res.json({ count: n });
  }));
  // osoby, do których można pisać
  app.get('/api/mail/people', auth, wrap((req, res) => {
    res.json(db.prepare("SELECT id, name, role, COALESCE(is_hub,0) hub FROM users WHERE status<>'pending' AND id<>? ORDER BY COALESCE(is_hub,0) DESC, name").all(req.user.id)
      .map((x) => ({ id: x.id, name: x.hub ? `${x.name} (Panel centralny)` : x.name, role: x.role, hub: !!x.hub })));
  }));
  app.get('/api/mail/:id', auth, wrap((req, res) => {
    const u = req.user; const t = threadOr404(req.params.id, u);
    const reads = db.prepare('SELECT user_id, read_at FROM mail_members WHERE thread_id=?').all(t.id);
    const messages = db.prepare('SELECT * FROM mail_messages WHERE thread_id=? ORDER BY id').all(t.id).map((m) => ({
      id: m.id, fromId: m.from_id, from: uname(m.from_id), mine: m.from_id === u.id, body: m.body, at: m.created_at,
      files: db.prepare('SELECT id, filename, mime, size FROM mail_files WHERE message_id=?').all(m.id),
      readBy: reads.filter((r) => r.user_id !== m.from_id && r.read_at >= m.created_at).map((r) => uname(r.user_id)),
      notReadBy: reads.filter((r) => r.user_id !== m.from_id && r.read_at < m.created_at).map((r) => uname(r.user_id)),
    }));
    if (req.query.peek !== '1') db.prepare('UPDATE mail_members SET read_at=? WHERE thread_id=? AND user_id=?').run(now(), t.id, u.id);
    res.json({ ...shapeThread(t, u), unread: 0, messages });
  }));
  // nowy wątek: { subject, to:[ids], body, refType, refId, refLabel } (JSON albo multipart z plikami)
  app.post('/api/mail', auth, wrap(async (req, res) => {
    await runUpload(req, res);
    const u = req.user; const b = req.body || {};
    try {
      const subject = str(b.subject, 200).trim(); const body = str(b.body, 20000).trim();
      let to = ids(b.to).filter((x) => x !== u.id && activeUser(x));
      let refType = REF_TYPES[b.refType] ? b.refType : null; const refId = refType ? Number(b.refId) || null : null;
      if (!refId) refType = null;
      if (!to.length && refType) { const o = refOwner(refType, refId); if (o && o !== u.id) to = [o]; }
      if (!subject) throw new HttpError(400, 'Wpisz temat');
      if (!to.length) throw new HttpError(400, 'Wybierz, do kogo piszesz');
      if (!body && !(req.files || []).length) throw new HttpError(400, 'Napisz treść wiadomości');
      const at = now();
      const r = db.prepare('INSERT INTO mail_threads (subject,created_by,created_at,last_at,ref_type,ref_id,ref_label) VALUES (?,?,?,?,?,?,?)')
        .run(subject, u.id, at, at, refType, refId, refType ? str(b.refLabel, 200) : '');
      const t = db.prepare('SELECT * FROM mail_threads WHERE id=?').get(Number(r.lastInsertRowid));
      const ins = db.prepare('INSERT INTO mail_members (thread_id,user_id,read_at) VALUES (?,?,0)');
      [u.id, ...to].forEach((x) => ins.run(t.id, x));
      addMessage(t, u, body, req.files);
      res.json({ ok: true, id: t.id });
    } catch (e) { dropFiles(req); throw e; }
  }));
  // odpowiedź (można dopisać osoby: addTo)
  app.post('/api/mail/:id/reply', auth, wrap(async (req, res) => {
    await runUpload(req, res);
    try {
      const u = req.user; const t = threadOr404(req.params.id, u); const b = req.body || {};
      const body = str(b.body, 20000).trim();
      if (!body && !(req.files || []).length) throw new HttpError(400, 'Napisz treść odpowiedzi');
      const add = ids(b.addTo).filter((x) => activeUser(x) && !member(t.id, x));
      add.forEach((x) => db.prepare('INSERT INTO mail_members (thread_id,user_id,read_at) VALUES (?,?,0)').run(t.id, x));
      const id = addMessage(t, u, body, req.files);
      res.json({ ok: true, id });
    } catch (e) { dropFiles(req); throw e; }
  }));
  app.post('/api/mail/:id/archive', auth, wrap((req, res) => {
    const t = threadOr404(req.params.id, req.user);
    db.prepare('UPDATE mail_members SET archived=? WHERE thread_id=? AND user_id=?').run(req.body?.archived === false ? 0 : 1, t.id, req.user.id);
    res.json({ ok: true });
  }));
  app.post('/api/mail/:id/unread', auth, wrap((req, res) => {
    const t = threadOr404(req.params.id, req.user);
    db.prepare('UPDATE mail_members SET read_at=0 WHERE thread_id=? AND user_id=?').run(t.id, req.user.id);
    res.json({ ok: true });
  }));
  app.get('/api/mail-file/:id', auth, wrap((req, res) => {
    const f = db.prepare('SELECT f.*, m.thread_id FROM mail_files f JOIN mail_messages m ON m.id=f.message_id WHERE f.id=?').get(Number(req.params.id));
    if (!f || !member(f.thread_id, req.user.id)) throw new HttpError(404, 'Nie znaleziono pliku');
    const inline = req.query.download !== '1' && /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(f.mime);
    res.setHeader('Content-Type', inline ? f.mime : 'application/octet-stream');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.sendFile(path.join(UPLOAD_DIR, f.stored_name));
  }));
  return { REF_TYPES };
};
module.exports.REF_TYPES = REF_TYPES;
