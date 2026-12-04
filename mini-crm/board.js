'use strict';
/**
 * Tablice informacyjne z karteczkami:
 *  - public:  „Tablica ogólna” – widzą ją wszyscy z dostępem do sekcji
 *  - private: „Moja tablica” – widzi ją tylko właściciel (oraz osoba, do której karteczka jest skierowana)
 * Karteczka: tytuł, treść, wygląd (karteczka samoprzylepna / kartka z zeszytu / pinezka), kolor,
 * osoba, do której jest skierowana, termin wykonania, autor, zrobione.
 */
module.exports = function board({ app, db, auth, wrap, HttpError, now, notifyUser, getCore, getHub }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS board_notes (
      id INTEGER PRIMARY KEY,
      scope TEXT NOT NULL CHECK (scope IN ('public','private')),
      owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      style TEXT NOT NULL DEFAULT 'sticky',
      color TEXT NOT NULL DEFAULT 'yellow',
      due_at INTEGER,
      done INTEGER NOT NULL DEFAULT 0,
      done_at INTEGER,
      done_by INTEGER,
      pinned INTEGER NOT NULL DEFAULT 0,
      notified_due INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_board_scope ON board_notes(scope, owner_id);
  `);
  if (!db.prepare('PRAGMA table_info(board_notes)').all().some((c) => c.name === 'updated_by')) db.exec('ALTER TABLE board_notes ADD COLUMN updated_by INTEGER');
  const STYLES = ['sticky', 'paper', 'card'];
  const COLORS = ['yellow', 'pink', 'green', 'blue', 'orange', 'purple', 'white'];
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const dueOf = (v) => (v ? (typeof v === 'number' ? v : Date.parse(v)) || null : null);

  const canSee = (u, n) => {
    if (n.scope === 'public') return true;
    return n.owner_id === u.id || n.assignee_id === u.id;
  };
  const needSection = (u, scope, edit) => getCore().requireSection(u, scope === 'public' ? 'pubboard' : 'board', edit);
  function shape(n, users, u) {
    const core = getCore();
    return {
      id: n.id, scope: n.scope, ownerId: n.owner_id, authorId: n.author_id, author: users.get(n.author_id)?.name || '–',
      assigneeId: n.assignee_id, assignee: users.get(n.assignee_id)?.name || '', title: n.title, body: n.body, style: n.style, color: n.color,
      dueAt: n.due_at, done: !!n.done, doneAt: n.done_at, doneBy: users.get(n.done_by)?.name || '', pinned: !!n.pinned,
      createdAt: n.created_at, updatedAt: n.updated_at, editedBy: n.updated_by ? users.get(n.updated_by)?.name || '–' : '', editedAt: n.updated_by ? n.updated_at : null,
      canEdit: n.author_id === u.id || n.owner_id === u.id || core.isAdmin(u),
      canDone: n.author_id === u.id || n.owner_id === u.id || n.assignee_id === u.id || core.isAdmin(u) || n.scope === 'public',
      ...((n.scope === 'public' && getHub && getHub()?.boardExtra(n, u)) || {}),
    };
  }
  const users = () => new Map(db.prepare('SELECT id, name FROM users').all().map((x) => [x.id, x]));
  const noteOr404 = (id, req) => {
    const n = db.prepare('SELECT * FROM board_notes WHERE id=?').get(Number(id));
    if (!n || !canSee(req.user, n)) throw new HttpError(404, 'Nie znaleziono karteczki');
    return n;
  };
  const urlFor = (n) => `/?section=${n.scope === 'public' ? 'pubboard' : 'board'}&note=${n.id}`;
  function notifyAssignee(n, by) {
    if (!n.assignee_id || n.assignee_id === by.id) return;
    const where = n.scope === 'public' ? 'Tablica ogólna' : 'tablica';
    notifyUser(n.assignee_id, {
      title: `📌 ${by.name} skierował(a) do Ciebie karteczkę`,
      body: `${n.title ? n.title + ' – ' : ''}${n.body.slice(0, 140)}${n.due_at ? ` (termin ${fmt(n.due_at)})` : ''} · ${where}`,
      url: urlFor(n), tag: `board-${n.id}`,
    }).catch(() => {});
  }
  const fmt = (ms) => { const d = new Date(ms); const p = (x) => String(x).padStart(2, '0'); return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`; };

  app.get('/api/board', auth, wrap((req, res) => {
    const scope = req.query.scope === 'public' ? 'public' : 'private';
    needSection(req.user, scope, false);
    const rows = scope === 'public'
      ? db.prepare("SELECT * FROM board_notes WHERE scope='public' ORDER BY pinned DESC, done, COALESCE(due_at, 9e15), id DESC").all()
      : db.prepare("SELECT * FROM board_notes WHERE scope='private' AND (owner_id=? OR assignee_id=?) ORDER BY pinned DESC, done, COALESCE(due_at, 9e15), id DESC").all(req.user.id, req.user.id);
    const u = users();
    res.json(rows.map((n) => shape(n, u, req.user)));
  }));

  app.post('/api/board', auth, wrap((req, res) => {
    const b = req.body || {};
    const scope = b.scope === 'public' ? 'public' : 'private';
    needSection(req.user, scope, true);
    const title = str(b.title, 200).trim();
    const body = str(b.body, 5000).trim();
    if (!title && !body) throw new HttpError(400, 'Wpisz treść karteczki');
    const assignee = b.assigneeId ? Number(b.assigneeId) : null;
    if (assignee && !db.prepare('SELECT 1 FROM users WHERE id=?').get(assignee)) throw new HttpError(400, 'Nie ma takiego użytkownika');
    const t = now();
    const r = db.prepare(`INSERT INTO board_notes (scope,owner_id,author_id,assignee_id,title,body,style,color,due_at,pinned,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(scope, scope === 'private' ? req.user.id : null, req.user.id, assignee, title, body,
      STYLES.includes(b.style) ? b.style : 'sticky', COLORS.includes(b.color) ? b.color : 'yellow', dueOf(b.dueAt), b.pinned ? 1 : 0, t, t);
    if (scope === 'public' && b.ackRequired && getCore().isAdmin(req.user)) db.prepare('UPDATE board_notes SET ack_required=1 WHERE id=?').run(r.lastInsertRowid);
    const n = db.prepare('SELECT * FROM board_notes WHERE id=?').get(r.lastInsertRowid);
    notifyAssignee(n, req.user);
    getCore().notifyMentions(`${title} ${body}`, req.user, { where: scope === 'public' ? 'Tablica ogólna' : 'tablica', url: urlFor(n), tag: `board-m-${n.id}` }, [assignee]);
    res.json(shape(n, users(), req.user));
  }));

  app.patch('/api/board/:id', auth, wrap((req, res) => {
    const n = noteOr404(req.params.id, req);
    const b = req.body || {};
    const s = shape(n, users(), req.user);
    const sets = []; const vals = [];
    if (typeof b.done === 'boolean') {
      if (!s.canDone) throw new HttpError(403, 'Brak uprawnień');
      sets.push('done=?', 'done_at=?', 'done_by=?'); vals.push(b.done ? 1 : 0, b.done ? now() : null, b.done ? req.user.id : null);
      if (b.done && n.author_id && n.author_id !== req.user.id) {
        notifyUser(n.author_id, { title: `✅ ${req.user.name} wykonał(a) karteczkę`, body: n.title || n.body.slice(0, 140), url: urlFor(n), tag: `board-done-${n.id}` }).catch(() => {});
      }
    }
    const edits = ['title', 'body', 'style', 'color', 'assigneeId', 'dueAt', 'pinned', 'ackRequired'].some((k) => b[k] !== undefined);
    if (edits) {
      if (!s.canEdit) throw new HttpError(403, 'Karteczkę może zmienić autor lub administrator');
      needSection(req.user, n.scope, true);
      if (typeof b.title === 'string') { sets.push('title=?'); vals.push(str(b.title, 200).trim()); }
      if (typeof b.body === 'string') { sets.push('body=?'); vals.push(str(b.body, 5000).trim()); }
      if (STYLES.includes(b.style)) { sets.push('style=?'); vals.push(b.style); }
      if (COLORS.includes(b.color)) { sets.push('color=?'); vals.push(b.color); }
      if (b.assigneeId !== undefined) { sets.push('assignee_id=?'); vals.push(b.assigneeId ? Number(b.assigneeId) : null); }
      if (b.dueAt !== undefined) { sets.push('due_at=?', 'notified_due=0'); vals.push(dueOf(b.dueAt)); }
      if (b.pinned !== undefined) { sets.push('pinned=?'); vals.push(b.pinned ? 1 : 0); }
      if (b.ackRequired !== undefined && n.scope === 'public' && getCore().isAdmin(req.user)) { sets.push('ack_required=?'); vals.push(b.ackRequired ? 1 : 0); }
    }
    if (edits) { sets.push('updated_by=?'); vals.push(req.user.id); }
    if (sets.length) db.prepare(`UPDATE board_notes SET ${sets.join(',')}, updated_at=? WHERE id=?`).run(...vals, now(), n.id);
    const after = db.prepare('SELECT * FROM board_notes WHERE id=?').get(n.id);
    if (b.assigneeId !== undefined && after.assignee_id !== n.assignee_id) notifyAssignee(after, req.user);
    if (typeof b.body === 'string' || typeof b.title === 'string') {
      // powiadom tylko nowo oznaczone osoby
      const core = getCore();
      const before = `${n.title} ${n.body}`.toLowerCase();
      const nowText = `${after.title} ${after.body}`;
      const fresh = db.prepare('SELECT id, name, login FROM users').all().filter((x) => [x.login, x.name].some((k) => nowText.toLowerCase().includes('@' + k.toLowerCase()) && !before.includes('@' + k.toLowerCase())));
      if (fresh.length) core.notifyMentions(fresh.map((x) => '@' + x.login).join(' ') + ' ' + nowText, req.user, { where: n.scope === 'public' ? 'Tablica ogólna' : 'tablica', url: urlFor(n), tag: `board-m-${n.id}` }, [after.assignee_id]);
    }
    res.json(shape(after, users(), req.user));
  }));

  app.delete('/api/board/:id', auth, wrap((req, res) => {
    const n = noteOr404(req.params.id, req);
    if (!(n.author_id === req.user.id || n.owner_id === req.user.id || getCore().isAdmin(req.user))) throw new HttpError(403, 'Karteczkę może usunąć autor lub administrator');
    db.prepare('DELETE FROM board_notes WHERE id=?').run(n.id);
    res.json({ ok: true });
  }));

  // przypomnienie, gdy minie termin karteczki (do osoby wskazanej, a gdy brak – do autora)
  async function tick() {
    try {
      const t = now();
      for (const n of db.prepare('SELECT * FROM board_notes WHERE done=0 AND notified_due=0 AND due_at IS NOT NULL AND due_at<=?').all(t)) {
        db.prepare('UPDATE board_notes SET notified_due=1 WHERE id=?').run(n.id);
        if (n.due_at < t - 3 * 864e5) continue;
        const to = n.assignee_id || n.author_id;
        if (to) await notifyUser(to, { title: '⚠ Termin karteczki minął', body: `${n.title ? n.title + ' – ' : ''}${n.body.slice(0, 140)}`, url: urlFor(n), tag: `board-due-${n.id}` });
      }
    } catch (e) { console.error('board tick', e.message); }
  }
  setInterval(tick, 60e3);
};
