'use strict';
/**
 * Projekty:
 *  - własne projekty pracowników CRM-u: widzi je autor i osoby dodane do projektu (członkowie);
 *    autor i członkowie mogą je edytować, usunąć może autor albo administrator,
 *  - projekty z Panelu centralnego (kierownictwo): tylko do odczytu, widzi je każda osoba wpisana w etap
 *    albo z zadaniem w projekcie. Panel przysyła pełną listę dla tej firmy (PUT /api/hub/projects).
 * Etap: { name, desc, due 'RRRR-MM-DD', who: [id], done: bool, tasks: [{ t, who, done: ms|null, by }] }
 */
module.exports = function projects({ app, db, auth, wrap, HttpError, now, notifyUser, getUpload, UPLOAD_DIR, MAX_UPLOAD_MB }) {
  const fs = require('fs'); const path = require('path'); const express = require('express'); const crypto = require('crypto');
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY, owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL, goal TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', end_day TEXT,
      members TEXT NOT NULL DEFAULT '[]', stages TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by INTEGER);
    CREATE TABLE IF NOT EXISTS project_ideas (
      id INTEGER PRIMARY KEY, project_ref TEXT NOT NULL, stage INTEGER, author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT 'yellow',
      status TEXT NOT NULL DEFAULT 'new', status_note TEXT NOT NULL DEFAULT '', status_by INTEGER,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_ideas_ref ON project_ideas(project_ref);
    CREATE TABLE IF NOT EXISTS idea_reactions (idea_id INTEGER NOT NULL REFERENCES project_ideas(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, emoji TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (idea_id, user_id, emoji));
    CREATE TABLE IF NOT EXISTS idea_comments (id INTEGER PRIMARY KEY, idea_id INTEGER NOT NULL REFERENCES project_ideas(id) ON DELETE CASCADE, user_id INTEGER, body TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS project_files (
      id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE, ext_key TEXT UNIQUE,
      filename TEXT NOT NULL, stored_name TEXT NOT NULL, mime TEXT NOT NULL DEFAULT 'application/octet-stream', size INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS hub_projects (
      ext_id TEXT PRIMARY KEY, data TEXT NOT NULL, members TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL);
  `);
  const DAY_RE = /^\d{4}-\d\d-\d\d$/;
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const day = (v) => (DAY_RE.test(str(v, 10)) ? v : null);
  const jp = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
  const people = () => db.prepare("SELECT id, name FROM users WHERE status='active' AND COALESCE(is_hub,0)=0 ORDER BY name").all();
  const validIds = () => new Set(people().map((u) => u.id));
  // kierownictwo z Panelu centralnego (konta techniczne panelu) – można im udostępnić projekt do podglądu
  const panelPeople = () => { try { return db.prepare('SELECT id, name FROM users WHERE COALESCE(is_hub,0)=1 ORDER BY id').all().map((u) => ({ ...u, panel: true })); } catch { return []; } };
  const memberIds = () => new Set([...validIds(), ...panelPeople().map((u) => u.id)]);
  const hubIdSet = () => new Set(panelPeople().map((u) => u.id));
  const ids = (v, ok) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((x) => ok.has(x)))].slice(0, 100);

  /** oczyszczenie etapów przysłanych z przeglądarki */
  function cleanStages(list, ok, prev = []) {
    return (Array.isArray(list) ? list : []).slice(0, 60).map((s, i) => {
      const old = prev[i] || {};
      return {
        name: str(s?.name, 200).trim() || `Etap ${i + 1}`, desc: str(s?.desc, 2000).trim(), due: day(s?.due), who: ids(s?.who, ok), done: !!s?.done,
        files: (Array.isArray(s?.files) ? s.files : []).slice(0, 50).map((f) => ({ id: Number(f?.id) || 0, name: str(f?.name, 255), size: Number(f?.size) || 0 })).filter((f) => f.id),
        tasks: (Array.isArray(s?.tasks) ? s.tasks : []).slice(0, 200).map((t) => ({
          t: str(t?.t, 300).trim(), who: ok.has(Number(t?.who)) ? Number(t.who) : null,
          done: t?.done ? (Number(t.done) > 1e12 ? Number(t.done) : (old.tasks || []).find((x) => x.t === t.t)?.done || now()) : null, by: Number(t?.by) || null,
          // wynik i notatki zmienia tylko /task-report – tu przepisujemy je z zapisanej wersji
          ...(() => { const o = (old.tasks || []).find((x) => x.t === str(t?.t, 300).trim()) || {}; return { o: t?.done ? (o.o === 'half' || o.o === 'wont' ? 'done' : o.o || '') : (o.o === 'done' ? '' : o.o || ''), notes: Array.isArray(o.notes) ? o.notes : [] }; })(),
        })).filter((t) => t.t),
      };
    });
  }
  const shape = (p, me) => {
    const members = jp(p.members, []); const stages = jp(p.stages, []);
    return { id: p.id, kind: 'own', ownerId: p.owner_id, name: p.name, goal: p.goal, note: p.note, end: p.end_day, members, stages,
      createdAt: p.created_at, updatedAt: p.updated_at, updatedBy: p.updated_by, mine: p.owner_id === me.id };
  };
  const canSee = (p, u) => p.owner_id === u.id || jp(p.members, []).includes(u.id);
  const involved = (p) => new Set([p.owner_id, ...jp(p.members, []), ...jp(p.stages, []).flatMap((s) => [...(s.who || []), ...(s.tasks || []).map((t) => t.who)])].filter(Boolean));
  const visibleOwn = (u) => db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all().filter((p) => canSee(p, u) || involved(p).has(u.id));
  /** powiadomienie dla nowych osób w projekcie */
  function notifyNew(p, before, u) {
    const after = involved(p);
    const hubs = hubIdSet(); const org = db.prepare('SELECT name FROM users WHERE id=?').get(p.owner_id)?.name || u.name;
    after.forEach((uid) => {
      if (uid === u.id || before.has(uid)) return;
      const msg = hubs.has(uid)
        ? { title: `📁 ${org} udostępnia Ci projekt`, body: `„${p.name}”${p.goal ? ` – ${p.goal.slice(0, 160)}` : ''}. Podgląd w Panelu centralnym → Projekty.`, url: '/?section=projects', tag: `proj-${p.id}` }
        : { title: `🚩 Zaproszenie do projektu: ${p.name}`, body: `${org} zaprasza Cię do projektu${u.id !== p.owner_id ? ` (dodał(a) ${u.name})` : ''}. Znajdziesz go w sekcji Projekty.`, url: '/?section=projects', tag: `proj-${p.id}` };
      notifyUser(uid, msg).catch(() => {});
    });
  }

  app.get('/api/projects', auth, wrap((req, res) => {
    const u = req.user;
    const own = visibleOwn(u).map((p) => ({ ...shape(p, u), ideas: ideasOf(`o${p.id}`) }));
    const hub = db.prepare('SELECT * FROM hub_projects ORDER BY updated_at DESC').all()
      .filter((h) => jp(h.members, []).includes(u.id) || u.is_admin).map((h) => {
        const d = jp(h.data, {});
        // stan zadań wysłanych z panelu – z tabeli zadań od kierownictwa (odhacza się je na Pulpicie)
        (d.stages || []).forEach((s) => (s.tasks || []).forEach((t) => {
          if (t.hubTaskId) {
            const r = db.prepare('SELECT user_id, done_at, cancelled, outcome FROM hub_tasks WHERE id=?').get(Number(t.hubTaskId));
            if (r) {
              t.o = r.outcome || (r.done_at ? 'done' : ''); t.done = t.o === 'done' || (!!t.done && t.o !== 'wont'); t.mine = r.user_id === u.id;
              t.notes = db.prepare('SELECT n.body, n.outcome o, n.created_at at, us.name FROM hub_task_notes n LEFT JOIN users us ON us.id=n.user_id WHERE n.task_id=? ORDER BY n.id').all(Number(t.hubTaskId));
            }
          }
        }));
        return { ...d, id: `h${h.ext_id}`, kind: 'hub', mineIds: jp(h.members, []), updatedAt: h.updated_at, ideas: ideasOf(`h${h.ext_id}`) };
      });
    res.json({ own, hub, general: ideasOf('g'), people: [...people(), ...panelPeople()] });
  }));

  app.post('/api/projects', auth, wrap((req, res) => {
    const b = req.body || {}; const u = req.user; const ok = validIds();
    const name = str(b.name, 200).trim(); if (!name) throw new HttpError(400, 'Podaj nazwę projektu');
    const members = ids(b.members, memberIds()).filter((x) => x !== u.id);
    const stages = cleanStages(b.stages, ok);
    const t = now();
    const r = db.prepare('INSERT INTO projects (owner_id,name,goal,note,end_day,members,stages,created_at,updated_at,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(u.id, name, str(b.goal, 1000).trim(), str(b.note, 4000).trim(), day(b.end), JSON.stringify(members), JSON.stringify(stages), t, t, u.id);
    const p = db.prepare('SELECT * FROM projects WHERE id=?').get(r.lastInsertRowid);
    notifyNew(p, new Set([u.id]), u);
    res.json(shape(p, u));
  }));

  app.put('/api/projects/:id', auth, wrap((req, res) => {
    const u = req.user; const p = db.prepare('SELECT * FROM projects WHERE id=?').get(Number(req.params.id));
    if (!p || !(canSee(p, u) || involved(p).has(u.id))) throw new HttpError(404, 'Nie ma takiego projektu');
    const b = req.body || {}; const ok = validIds();
    const name = str(b.name ?? p.name, 200).trim(); if (!name) throw new HttpError(400, 'Podaj nazwę projektu');
    // skład projektu zmienia tylko autor; pozostali edytują treść, etapy i zadania
    const members = p.owner_id === u.id && b.members !== undefined ? ids(b.members, memberIds()).filter((x) => x !== p.owner_id) : jp(p.members, []);
    const stages = b.stages !== undefined ? cleanStages(b.stages, ok, jp(p.stages, [])) : jp(p.stages, []);
    const before = involved(p);
    db.prepare('UPDATE projects SET name=?, goal=?, note=?, end_day=?, members=?, stages=?, updated_at=?, updated_by=? WHERE id=?')
      .run(name, str(b.goal ?? p.goal, 1000).trim(), str(b.note ?? p.note, 4000).trim(), b.end !== undefined ? day(b.end) : p.end_day, JSON.stringify(members), JSON.stringify(stages), now(), u.id, p.id);
    const np = db.prepare('SELECT * FROM projects WHERE id=?').get(p.id);
    notifyNew(np, before, u);
    res.json(shape(np, u));
  }));

  /* raport do zadania we własnym projekcie: wynik (wykonane / w połowie / nie wykonam) i notatka osoby z zadania */
  const OUT_N = { done: 'wykonane', half: 'wykonane w połowie', wont: 'nie wykonam', '': 'jeszcze nie zrobione' };
  app.post('/api/projects/:id/task-report', auth, wrap((req, res) => {
    const u = req.user; const p = db.prepare('SELECT * FROM projects WHERE id=?').get(Number(req.params.id));
    if (!p || !(canSee(p, u) || involved(p).has(u.id))) throw new HttpError(404, 'Nie ma takiego projektu');
    const b = req.body || {}; const stages = jp(p.stages, []);
    const t = stages[Number(b.s)]?.tasks?.[Number(b.k)];
    if (!t || (b.t !== undefined && t.t !== b.t)) throw new HttpError(409, 'Zadanie zmieniło się w międzyczasie – odśwież widok');
    if (t.who && t.who !== u.id && p.owner_id !== u.id && !u.is_admin) throw new HttpError(403, 'To zadanie innej osoby');
    const has = b.outcome !== undefined && b.outcome !== null; const prev = t.o || (t.done ? 'done' : '');
    const oc = has ? String(b.outcome) : prev; if (!(oc in OUT_N)) throw new HttpError(400, 'Zły stan zadania');
    const note = str(b.note, 2000).trim();
    if (!note && oc === prev) throw new HttpError(400, 'Wybierz stan albo napisz notatkę');
    t.o = oc; t.done = oc === 'done' ? (t.done || now()) : null;
    t.notes = [...(Array.isArray(t.notes) ? t.notes : []), { name: u.name, by: u.id, body: note, o: oc !== prev ? oc : '', at: now() }].slice(-100);
    db.prepare('UPDATE projects SET stages=?, updated_at=?, updated_by=? WHERE id=?').run(JSON.stringify(stages), now(), u.id, p.id);
    const to = new Set([p.owner_id, t.by].filter((x) => x && x !== u.id));
    to.forEach((uid) => notifyUser(uid, { title: `📝 ${u.name}: ${t.t}`.slice(0, 120), body: [oc !== prev ? `Stan: ${OUT_N[oc]}` : '', note].filter(Boolean).join(' · ').slice(0, 200), url: '/?section=projects', tag: `proj-${p.id}` }).catch(() => {}));
    res.json(shape(db.prepare('SELECT * FROM projects WHERE id=?').get(p.id), u));
  }));

  app.delete('/api/projects/:id', auth, wrap((req, res) => {
    const u = req.user; const p = db.prepare('SELECT * FROM projects WHERE id=?').get(Number(req.params.id));
    if (!p) throw new HttpError(404, 'Nie ma takiego projektu');
    if (p.owner_id !== u.id && !u.is_admin) throw new HttpError(403, 'Projekt może usunąć tylko jego autor');
    db.prepare('DELETE FROM projects WHERE id=?').run(p.id);
    res.json({ ok: true });
  }));

  /* ---------- pomysły przy projektach (karteczki) ----------
   * project_ref: 'o<id>' – własny projekt CRM, 'h<ext>' – projekt z Panelu centralnego.
   * Widzi i dodaje każdy, kto widzi projekt; stan zmienia autor projektu (własne) albo kierownictwo z panelu. */
  const IDEA_ST = ['new', 'consider', 'doing', 'parked'];
  const IDEA_ST_N = { new: 'Nowy', consider: 'Rozważamy', doing: 'Wdrażamy', parked: 'Odłożony' };
  const EMO = ['👍', '❤️', '🔥', '🤔', '💩'];
  const COLS = ['yellow', 'pink', 'green', 'blue', 'orange', 'purple', 'white'];
  const STYLES = ['sticky', 'paper', 'card'];
  if (!db.prepare('PRAGMA table_info(project_ideas)').all().some((c) => c.name === 'style')) db.exec("ALTER TABLE project_ideas ADD COLUMN style TEXT NOT NULL DEFAULT 'sticky'");
  const uname = (id) => db.prepare('SELECT name, COALESCE(is_hub,0) h FROM users WHERE id=?').get(id) || { name: '?', h: 0 };
  function ideasOf(ref) {
    return db.prepare('SELECT * FROM project_ideas WHERE project_ref=? ORDER BY id DESC').all(ref).map(ideaShape);
  }
  function ideaShape(i) {
    const au = uname(i.author_id);
    return { id: i.id, ref: i.project_ref, stage: i.stage, authorId: i.author_id, author: au.name, authorHub: !!au.h, title: i.title, body: i.body, color: i.color, style: i.style || 'sticky', status: i.status, statusName: IDEA_ST_N[i.status] || i.status,
      statusNote: i.status_note, statusBy: i.status_by ? uname(i.status_by).name : '', createdAt: i.created_at, updatedAt: i.updated_at,
      reactions: db.prepare('SELECT user_id, emoji FROM idea_reactions WHERE idea_id=? ORDER BY at').all(i.id).map((r) => { const x = uname(r.user_id); return { userId: r.user_id, name: x.name, hub: !!x.h, emoji: r.emoji }; }),
      comments: db.prepare('SELECT * FROM idea_comments WHERE idea_id=? ORDER BY id').all(i.id).map((c) => { const x = uname(c.user_id); return { id: c.id, userId: c.user_id, name: x.name, hub: !!x.h, body: c.body, at: c.created_at }; }) };
  }
  /** czy osoba widzi projekt o danym ref; zwraca { ok, manage, name, members } */
  function refAccess(ref, u) {
    if (ref === 'g') return { ok: true, manage: !!u.is_hub || !!u.is_admin, name: 'pomysł ogólny', members: [] }; // pomysły ogólne: cała firma
    if (/^o\d+$/.test(ref)) {
      const p = db.prepare('SELECT * FROM projects WHERE id=?').get(Number(ref.slice(1)));
      if (!p) return { ok: false };
      const ok = canSee(p, u) || involved(p).has(u.id);
      return { ok, manage: p.owner_id === u.id || !!u.is_admin, name: p.name, members: [...involved(p)] };
    }
    if (/^h[\w-]{1,60}$/.test(ref)) {
      const h = db.prepare('SELECT * FROM hub_projects WHERE ext_id=?').get(ref.slice(1));
      if (!h) return { ok: false };
      const members = jp(h.members, []);
      return { ok: members.includes(u.id) || !!u.is_admin || !!u.is_hub, manage: !!u.is_hub, name: jp(h.data, {}).name || 'projekt', members };
    }
    return { ok: false };
  }
  const hubUsers = () => db.prepare('SELECT id FROM users WHERE COALESCE(is_hub,0)=1').all().map((x) => x.id);
  const ideaOr404 = (id, u) => { const i = db.prepare('SELECT * FROM project_ideas WHERE id=?').get(Number(id)); const a = i && refAccess(i.project_ref, u); if (!i || !a.ok) throw new HttpError(404, 'Nie ma takiego pomysłu'); return { i, a }; };
  /** powiadomienie: autor pomysłu + osoby zainteresowane (bez wykonującego) */
  function ideaNotify(ids, u, title, body, i) {
    [...new Set(ids)].filter((x) => x && x !== u.id).forEach((uid) => notifyUser(uid, { title, body: String(body).slice(0, 160), url: '/?section=projects', tag: `idea-${i.id}` }).catch(() => {}));
  }
  app.post('/api/projects/:ref/ideas', auth, wrap((req, res) => {
    const u = req.user; const ref = String(req.params.ref); const a = refAccess(ref, u);
    if (!a.ok) throw new HttpError(404, 'Nie ma takiego projektu');
    const b = req.body || {}; const title = str(b.title, 200).trim(); const body = str(b.body, 3000).trim();
    if (!title && !body) throw new HttpError(400, 'Wpisz pomysł');
    const t = now();
    const r = db.prepare('INSERT INTO project_ideas (project_ref,stage,author_id,title,body,color,style,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(ref, Number.isInteger(b.stage) && b.stage >= 0 ? b.stage : null, u.id, title, body, COLS.includes(b.color) ? b.color : 'yellow', STYLES.includes(b.style) ? b.style : 'sticky', t, t);
    const i = db.prepare('SELECT * FROM project_ideas WHERE id=?').get(r.lastInsertRowid);
    // kierownictwo (panel) dostaje informację o każdym nowym pomyśle w swoim projekcie; we własnym – autor projektu
    const who = ref[0] === 'h' || ref === 'g' ? hubUsers() : [db.prepare('SELECT owner_id FROM projects WHERE id=?').get(Number(ref.slice(1)))?.owner_id];
    ideaNotify(who, u, ref === 'g' ? '💡 Nowy pomysł ogólny' : `💡 Nowy pomysł: ${a.name}`, `${u.name}: ${title || body}`, i);
    res.json(ideaShape(i));
  }));
  app.post('/api/ideas/:id/react', auth, wrap((req, res) => {
    const u = req.user; const { i, a } = ideaOr404(req.params.id, u); const e = String(req.body?.emoji || '');
    if (!EMO.includes(e)) throw new HttpError(400, 'Nieznana reakcja');
    const had = db.prepare('SELECT 1 FROM idea_reactions WHERE idea_id=? AND user_id=? AND emoji=?').get(i.id, u.id, e);
    if (had) db.prepare('DELETE FROM idea_reactions WHERE idea_id=? AND user_id=? AND emoji=?').run(i.id, u.id, e);
    else { db.prepare('INSERT INTO idea_reactions (idea_id,user_id,emoji,at) VALUES (?,?,?,?)').run(i.id, u.id, e, now()); ideaNotify([i.author_id], u, `${e} ${u.name} reaguje na Twój pomysł`, `${a.name}: ${i.title || i.body}`, i); }
    res.json(ideaShape(i));
  }));
  app.post('/api/ideas/:id/comments', auth, wrap((req, res) => {
    const u = req.user; const { i, a } = ideaOr404(req.params.id, u); const body = str(req.body?.body, 2000).trim();
    if (!body) throw new HttpError(400, 'Wpisz odpowiedź');
    const prev = db.prepare('SELECT DISTINCT user_id FROM idea_comments WHERE idea_id=?').all(i.id).map((x) => x.user_id);
    db.prepare('INSERT INTO idea_comments (idea_id,user_id,body,created_at) VALUES (?,?,?,?)').run(i.id, u.id, body, now());
    db.prepare('UPDATE project_ideas SET updated_at=? WHERE id=?').run(now(), i.id);
    ideaNotify([i.author_id, ...prev, ...((i.project_ref[0] === 'h' || i.project_ref === 'g') && !u.is_hub ? hubUsers() : [])], u, `💬 ${u.name} odpisuje na pomysł`, `${i.title || i.body}: ${body}`, i);
    res.json(ideaShape(db.prepare('SELECT * FROM project_ideas WHERE id=?').get(i.id)));
  }));
  app.patch('/api/ideas/:id', auth, wrap((req, res) => {
    const u = req.user; const { i, a } = ideaOr404(req.params.id, u); const b = req.body || {};
    const mine = i.author_id === u.id;
    if (b.status !== undefined) {
      if (!a.manage) throw new HttpError(403, 'Stan pomysłu ustawia prowadzący projekt');
      if (!IDEA_ST.includes(b.status)) throw new HttpError(400, 'Nieznany stan');
      db.prepare('UPDATE project_ideas SET status=?, status_note=?, status_by=?, updated_at=? WHERE id=?').run(b.status, str(b.note, 500).trim(), u.id, now(), i.id);
      ideaNotify([i.author_id], u, `💡 Twój pomysł: ${IDEA_ST_N[b.status]}`, `${i.title || i.body}${b.note ? ' – ' + str(b.note, 300) : ''}`, i);
    }
    if (b.title !== undefined || b.body !== undefined || b.stage !== undefined || b.color !== undefined || b.style !== undefined) {
      if (!mine) throw new HttpError(403, 'Treść pomysłu zmienia tylko autor');
      db.prepare('UPDATE project_ideas SET title=?, body=?, stage=?, color=?, style=?, updated_at=? WHERE id=?').run(b.title !== undefined ? str(b.title, 200).trim() : i.title, b.body !== undefined ? str(b.body, 3000).trim() : i.body,
        b.stage !== undefined ? (Number.isInteger(b.stage) && b.stage >= 0 ? b.stage : null) : i.stage, COLS.includes(b.color) ? b.color : i.color, STYLES.includes(b.style) ? b.style : (i.style || 'sticky'), now(), i.id);
    }
    res.json(ideaShape(db.prepare('SELECT * FROM project_ideas WHERE id=?').get(i.id)));
  }));
  app.delete('/api/ideas/:id', auth, wrap((req, res) => {
    const u = req.user; const { i, a } = ideaOr404(req.params.id, u);
    if (i.author_id !== u.id && !a.manage) throw new HttpError(403, 'Pomysł może usunąć autor albo prowadzący projekt');
    db.prepare('DELETE FROM project_ideas WHERE id=?').run(i.id);
    res.json({ ok: true });
  }));

  /* ---------- pliki etapów ---------- */
  const fname = (f) => Buffer.from(f.originalname, 'latin1').toString('utf8').replace(/[\\/\r\n"]/g, '_').slice(0, 255);
  app.post('/api/projects/:id/files', auth, (req, res, next) => getUpload()(req, res, (err) => {
    if (err) return next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? `Plik jest za duży (max ${MAX_UPLOAD_MB} MB)` : err.message));
    try {
      const u = req.user; const p = db.prepare('SELECT * FROM projects WHERE id=?').get(Number(req.params.id));
      if (!p || !(canSee(p, u) || involved(p).has(u.id))) { (req.files || []).forEach((f) => fs.rm(f.path, { force: true }, () => {})); throw new HttpError(404, 'Nie ma takiego projektu'); }
      const ins = db.prepare('INSERT INTO project_files (project_id,filename,stored_name,mime,size,created_by,created_at) VALUES (?,?,?,?,?,?,?)');
      res.json((req.files || []).map((f) => { const name = fname(f); return { id: Number(ins.run(p.id, name, f.filename, f.mimetype || 'application/octet-stream', f.size, u.id, now()).lastInsertRowid), name, size: f.size }; }));
    } catch (e) { next(e); }
  }));
  function sendFile(res, f, inline) {
    const ok = inline && /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(f.mime);
    res.setHeader('Content-Type', ok ? f.mime : 'application/octet-stream');
    res.setHeader('Content-Disposition', `${ok ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.sendFile(path.join(UPLOAD_DIR, f.stored_name));
  }
  app.get('/api/project-files/:id', auth, wrap((req, res) => {
    const u = req.user; const f = db.prepare('SELECT * FROM project_files WHERE id=? AND project_id IS NOT NULL').get(Number(req.params.id));
    const p = f && db.prepare('SELECT * FROM projects WHERE id=?').get(f.project_id);
    if (!p || !(canSee(p, u) || involved(p).has(u.id))) throw new HttpError(404, 'Nie znaleziono pliku');
    sendFile(res, f, req.query.inline === '1');
  }));
  app.delete('/api/project-files/:id', auth, wrap((req, res) => {
    const u = req.user; const f = db.prepare('SELECT * FROM project_files WHERE id=? AND project_id IS NOT NULL').get(Number(req.params.id));
    const p = f && db.prepare('SELECT * FROM projects WHERE id=?').get(f.project_id);
    if (!p || !(canSee(p, u) || involved(p).has(u.id))) throw new HttpError(404, 'Nie znaleziono pliku');
    db.prepare('DELETE FROM project_files WHERE id=?').run(f.id); fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {});
    res.json({ ok: true });
  }));
  // plik z etapu projektu panelu: pobiera osoba wpisana w ten projekt (albo administrator)
  app.get('/api/project-files/h/:key', auth, wrap((req, res) => {
    const u = req.user; const key = String(req.params.key);
    const f = db.prepare('SELECT * FROM project_files WHERE ext_key=?').get(key);
    const okP = f && db.prepare('SELECT * FROM hub_projects').all().some((h) => (u.is_admin || jp(h.members, []).includes(u.id)) && (jp(h.data, {}).stages || []).some((s) => (s.files || []).some((x) => x.key === key)));
    if (!okP) throw new HttpError(404, 'Nie znaleziono pliku');
    sendFile(res, f, req.query.inline === '1');
  }));
  const hubFiles = {
    has: (key) => !!db.prepare('SELECT 1 FROM project_files WHERE ext_key=?').get(key),
    put(key, name, mime, buf) {
      const stored = crypto.randomBytes(16).toString('hex');
      fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf);
      const old = db.prepare('SELECT stored_name FROM project_files WHERE ext_key=?').get(key);
      if (old) { db.prepare('DELETE FROM project_files WHERE ext_key=?').run(key); fs.rm(path.join(UPLOAD_DIR, old.stored_name), { force: true }, () => {}); }
      db.prepare('INSERT INTO project_files (ext_key,filename,stored_name,mime,size,created_at) VALUES (?,?,?,?,?,?)').run(key, name, stored, mime, buf.length, now());
    },
    /** usuwa pliki panelu, których nie ma już w żadnym projekcie */
    prune() {
      const keys = new Set(db.prepare('SELECT data FROM hub_projects').all().flatMap((h) => (jp(h.data, {}).stages || []).flatMap((s) => (s.files || []).map((x) => x.key))));
      db.prepare('SELECT ext_key, stored_name FROM project_files WHERE ext_key IS NOT NULL').all().filter((f) => !keys.has(f.ext_key)).forEach((f) => { db.prepare('DELETE FROM project_files WHERE ext_key=?').run(f.ext_key); fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {}); });
    },
  };

  return {
    hubFiles,
    /** projekty z CRM-u udostępnione kierownictwu (konto panelu jest w uczestnikach) – do podglądu w panelu */
    sharedForHub() {
      const hubs = hubIdSet(); if (!hubs.size) return [];
      const nm = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
      return db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all().filter((p) => jp(p.members, []).some((m) => hubs.has(m))).map((p) => {
        const members = jp(p.members, []); const stages = jp(p.stages, []);
        return {
          id: p.id, name: p.name, goal: p.goal, note: p.note, end: p.end_day, ownerId: p.owner_id, owner: nm.get(p.owner_id) || '', createdAt: p.created_at, updatedAt: p.updated_at,
          hubIds: members.filter((m) => hubs.has(m)), members: members.filter((m) => !hubs.has(m)).map((m) => ({ id: m, name: nm.get(m) || '' })),
          stages: stages.map((st) => ({ name: st.name, desc: st.desc || '', due: st.due || null, done: !!st.done, who: (st.who || []).map((w) => nm.get(w) || ''),
            tasks: (st.tasks || []).map((t) => ({ t: t.t, who: nm.get(t.who) || '', done: !!t.done, o: t.o || '', notes: (t.notes || []).slice(-3) })) })),
          ideas: db.prepare('SELECT COUNT(*) n FROM project_ideas WHERE project_ref=?').get(`o${p.id}`).n,
        };
      });
    },
    /** pomysły do projektów panelu (do snapshotu) */
    hubIdeas: () => db.prepare("SELECT * FROM project_ideas WHERE project_ref LIKE 'h%' OR project_ref='g' ORDER BY id DESC LIMIT 500").all().map(ideaShape),
    /** pełna lista projektów panelu dla tej firmy (panel jest źródłem prawdy) */
    replaceHub(list) {
      const keep = new Set(); const ok = validIds(); const t = now();
      const before = new Map(db.prepare('SELECT ext_id, members FROM hub_projects').all().map((r) => [r.ext_id, new Set(jp(r.members, []))]));
      const fresh = [];
      db.transaction(() => {
        for (const p of (Array.isArray(list) ? list : []).slice(0, 300)) {
          const ext = str(String(p?.extId ?? ''), 60); if (!ext) continue;
          keep.add(ext);
          const members = ids(p.members, ok);
          const data = {
            name: str(p.name, 200), goal: str(p.goal, 1000), note: str(p.note, 4000), end: day(p.end), by: str(p.by, 120), goals: (Array.isArray(p.goals) ? p.goals : []).slice(0, 50).map((g) => ({ t: str(g?.t, 300), done: !!g?.done })),
            stages: (Array.isArray(p.stages) ? p.stages : []).slice(0, 60).map((s) => ({
              name: str(s?.name, 200), desc: str(s?.desc, 2000), due: day(s?.due), done: !!s?.done,
              files: (Array.isArray(s?.files) ? s.files : []).slice(0, 50).map((f) => ({ key: str(String(f?.key ?? ''), 60), name: str(f?.name, 255), size: Number(f?.size) || 0 })).filter((f) => f.key),
              who: ids(s?.who, ok), whoNames: (Array.isArray(s?.whoNames) ? s.whoNames : []).slice(0, 50).map((x) => str(x, 120)),
              tasks: (Array.isArray(s?.tasks) ? s.tasks : []).slice(0, 200).map((x) => ({ t: str(x?.t, 300), who: ok.has(Number(x?.who)) ? Number(x.who) : null, whoName: str(x?.whoName, 120), done: !!x?.done, hubTaskId: Number(x?.hubTaskId) || null })),
            })),
          };
          db.prepare(`INSERT INTO hub_projects (ext_id,data,members,updated_at) VALUES (?,?,?,?)
            ON CONFLICT(ext_id) DO UPDATE SET data=excluded.data, members=excluded.members, updated_at=excluded.updated_at`).run(ext, JSON.stringify(data), JSON.stringify(members), t);
          const old = before.get(ext) || new Set();
          members.filter((m) => !old.has(m)).forEach((m) => fresh.push([m, data.name, data.by]));
        }
        db.prepare('SELECT ext_id FROM hub_projects').all().filter((x) => !keep.has(x.ext_id)).forEach((x) => db.prepare('DELETE FROM hub_projects WHERE ext_id=?').run(x.ext_id));
      })();
      hubFiles.prune();
      fresh.forEach(([uid, name, by]) => notifyUser(uid, { title: `🚩 Projekt: ${name}`, body: `${by || 'Kierownictwo'} dodał(a) Cię do projektu. Zobacz w sekcji Projekty.`, url: '/?section=projects', tag: `hproj-${name}` }).catch(() => {}));
      return keep.size;
    },
  };
};
