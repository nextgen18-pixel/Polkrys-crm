'use strict';
/**
 * Odczyt dla asystenta AI panelu centralnego („agent widzi wszystko”).
 *
 *  Działa tylko z kluczem panelu (X-Hub-Key, sieć Dockera) – tak samo jak reszta /api/hub/*.
 *  Wszystko tutaj jest TYLKO DO ODCZYTU:
 *   - osobne połączenie z bazą otwarte w trybie readonly,
 *   - przepuszczane są wyłącznie instrukcje czytające (SELECT / WITH … SELECT),
 *   - hasła, sesje, sekrety 2FA, tokeny Google/iCal i subskrypcje push są niedostępne.
 *
 *  GET  /api/hub/agent/schema         tabele i kolumny (bez wrażliwych)
 *  POST /api/hub/agent/query          { sql, params? } → { columns, rows, truncated }
 *  GET  /api/hub/agent/client/:id     pełna karta klienta (notatki, zadania, cele, spotkania, oferty, reklamacje, pliki)
 *  GET  /api/hub/agent/search?q=…     szukanie w klientach, notatkach, reklamacjach, ofertach, plikach
 */
const Database = require('better-sqlite3');

// tabele, których agent nie widzi w ogóle
// (czaty i skrzynka Wiadomości są prywatne – panel ich nie widzi; pliki i listy – patrz widoki prywatności niżej)
const HIDDEN_TABLES = ['sessions', 'push_subscriptions', 'google_accounts', 'geocache', 'messages', 'message_hidden', 'chat_files', 'chat_groups', 'chat_group_members',
  'mail_threads', 'mail_members', 'mail_messages', 'mail_files', 'file_inbox', 'file_access', 'video_ring', 'login_events',
  'email_server', 'email_accounts', 'email_signatures', 'email_drafts', 'email_messages', 'email_files'];
// kolumny, których agent nie widzi (w żadnej tabeli)
const SECRET_COL = /^(password_hash|totp_secret|totp_pending|totp_last_step|token_hash|ical_token|refresh_token|access_token|p256dh|auth|endpoint|perms)$/i;
// słowa zakazane w zapytaniu (poza sprawdzeniem readonly – druga warstwa)
const BANNED = new RegExp(`\\b(${[...HIDDEN_TABLES, 'password_hash', 'totp_secret', 'totp_pending', 'token_hash', 'ical_token', 'refresh_token', 'access_token', 'p256dh',
  'attach', 'detach', 'pragma', 'vacuum', 'load_extension', 'readfile', 'writefile', 'edit', 'fts3_tokenizer', 'main', 'temp', 'sqlite_temp_master', 'sqlite_temp_schema'].join('|')})\\b`, 'i');
const MAX_ROWS = 500;
const MAX_CELL = 4000;

module.exports = function hubAgent({ app, db, wrap, HttpError, needHub, hiddenFor = () => new Set(), bossIds = () => new Set() }) {
  let ro = null;
  const rodb = () => {
    if (!ro) {
      ro = new Database(db.name, { readonly: true, fileMustExist: true });
      // widoki prywatności (schemat temp ma pierwszeństwo przed main; „main.” jest w zapytaniach zabronione):
      // prywatne listy zadań i notatniki widzi tylko właściciel, pliki – tylko te udostępnione wszystkim
      ro.exec("CREATE TEMP VIEW files AS SELECT * FROM main.files WHERE visibility='all';");
      ro.pragma('query_only = ON');
    }
    return ro;
  };
  // kalendarz kont kierowniczych (Prezes, inne konta panelu) i aktywność Prezesa – poza zasięgiem asystenta panelu (chyba że konto panelu jest zaproszone)
  const views = (u) => {
    const r = rodb(); const me = Number(u.id) || 0;
    const hid = [...hiddenFor(u)].map(Number).filter(Number.isFinite).join(',') || '0';
    const boss = [...bossIds()].map(Number).filter(Number.isFinite).join(',') || '0';
    const hideMeet = `(kind='meeting' AND owner_id IN (${hid}) AND id NOT IN (SELECT meeting_id FROM main.meeting_attendees WHERE user_id=${me} AND status<>'declined'))`;
    r.pragma('query_only = OFF');
    r.exec(`DROP VIEW IF EXISTS temp.lists; DROP VIEW IF EXISTS temp.list_items; DROP VIEW IF EXISTS temp.client_notes; DROP VIEW IF EXISTS temp.routes; DROP VIEW IF EXISTS temp.route_stops; DROP VIEW IF EXISTS temp.meeting_attendees;
      CREATE TEMP VIEW lists AS SELECT * FROM main.lists WHERE kind<>'todo' AND NOT ${hideMeet};
      CREATE TEMP VIEW list_items AS SELECT * FROM main.list_items WHERE list_id IN (SELECT id FROM temp.lists);
      CREATE TEMP VIEW meeting_attendees AS SELECT * FROM main.meeting_attendees WHERE meeting_id IN (SELECT id FROM temp.lists);
      CREATE TEMP VIEW client_notes AS SELECT * FROM main.client_notes WHERE COALESCE(author_id,0) NOT IN (${boss});
      CREATE TEMP VIEW routes AS SELECT * FROM main.routes WHERE owner_id NOT IN (${boss});
      CREATE TEMP VIEW route_stops AS SELECT * FROM main.route_stops WHERE route_id IN (SELECT id FROM temp.routes);`);
    r.pragma('query_only = ON');
    return { hid: new Set(hid.split(',').map(Number)), boss: new Set(boss.split(',').map(Number)), me };
  };
  const meetOk = (v) => (m) => !v.hid.has(m.owner_id) || !!db.prepare("SELECT 1 FROM meeting_attendees WHERE meeting_id=? AND user_id=? AND status<>'declined'").get(m.id, v.me);
  const cell = (v) => (typeof v === 'string' && v.length > MAX_CELL ? `${v.slice(0, MAX_CELL)}… [obcięto, ${v.length} znaków]` : Buffer.isBuffer(v) ? `[dane binarne ${v.length} B]` : v);
  const clean = (row) => { const o = {}; for (const [k, v] of Object.entries(row)) if (!SECRET_COL.test(k)) o[k] = cell(v); return o; };
  const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  const jparse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

  app.get('/api/hub/agent/schema', needHub, (req, res) => {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => t.name)
      .filter((t) => !HIDDEN_TABLES.includes(t))
      .map((t) => ({ table: t, rows: db.prepare(`SELECT COUNT(*) n FROM "${t}"`).get().n,
        columns: db.prepare(`PRAGMA table_info("${t}")`).all().filter((c) => !SECRET_COL.test(c.name)).map((c) => `${c.name} ${c.type}`.trim()) }));
    res.json({ tables, notes: 'Czasy (created_at, meeting_at, due_at, remind_at…) to milisekundy od 1970 (UTC). Daty dzienne (from_day, plan_date) to tekst RRRR-MM-DD w strefie Europe/Warsaw.' });
  });

  app.post('/api/hub/agent/query', needHub, wrap((req, res) => {
    const sql = String(req.body?.sql || '').trim().replace(/;+\s*$/, '');
    if (!sql) throw new HttpError(400, 'Puste zapytanie');
    if (sql.length > 8000) throw new HttpError(400, 'Zapytanie za długie');
    if (!/^(select|with)\b/i.test(sql)) throw new HttpError(400, 'Dozwolone są tylko zapytania SELECT');
    if (BANNED.test(sql)) throw new HttpError(400, 'Zapytanie dotyczy danych niedostępnych dla asystenta (hasła, sesje, tokeny, czaty, Wiadomości, prywatne listy i pliki) albo niedozwolonej instrukcji');
    let st;
    views(req.user);
    try { st = rodb().prepare(sql); } catch (e) { throw new HttpError(400, `Błąd SQL: ${e.message}`); }
    if (!st.reader || !st.readonly) throw new HttpError(400, 'Dozwolone są tylko zapytania odczytu');
    const params = Array.isArray(req.body?.params) ? req.body.params.slice(0, 50).map((p) => (typeof p === 'number' || typeof p === 'string' || p === null ? p : String(p))) : [];
    const rows = []; let truncated = false;
    try {
      for (const r of st.iterate(...params)) { if (rows.length >= MAX_ROWS) { truncated = true; break; } rows.push(clean(r)); }
    } catch (e) { throw new HttpError(400, `Błąd SQL: ${e.message}`); }
    res.json({ columns: st.columns().map((c) => c.name).filter((n) => !SECRET_COL.test(n)), rows, count: rows.length, truncated });
  }));

  app.get('/api/hub/agent/client/:id', needHub, wrap((req, res) => {
    const id = Number(req.params.id);
    const c = db.prepare('SELECT * FROM clients WHERE id=?').get(id);
    if (!c) throw new HttpError(404, 'Nie ma takiego klienta');
    const uname = (uid) => (uid ? db.prepare('SELECT name FROM users WHERE id=?').get(uid)?.name || '' : '');
    const pv = views(req.user);
    const out = { client: { ...clean(c), contacts: jparse(c.contacts, []), custom: jparse(c.custom, {}), owner: uname(c.owner_id), bok: uname(c.bok_id) } };
    out.notes = db.prepare('SELECT id, body, kind, author_id, created_at, updated_at FROM client_notes WHERE client_id=? ORDER BY id DESC LIMIT 300').all(id).filter((n) => !pv.boss.has(n.author_id))
      .map((n) => ({ ...n, author: uname(n.author_id) }));
    out.checklist = db.prepare('SELECT * FROM checklist_items WHERE client_id=? ORDER BY done, position, id').all(id).map(clean);
    out.reminders = db.prepare('SELECT * FROM reminders WHERE client_id=? ORDER BY remind_at DESC LIMIT 100').all(id).map(clean);
    out.meetings = db.prepare("SELECT id, title, meeting_at, duration_min, location, note, owner_id FROM lists WHERE kind='meeting' AND client_id=? ORDER BY meeting_at DESC LIMIT 100").all(id).filter(meetOk(pv))
      .map((m) => ({ ...clean(m), owner: uname(m.owner_id), checklist: db.prepare('SELECT text, done FROM list_items WHERE list_id=? ORDER BY position, id').all(m.id) }));
    out.lists = db.prepare("SELECT id, kind, title, owner_id FROM lists WHERE kind NOT IN ('meeting','todo') AND client_id=?").all(id)
      .map((l) => ({ ...l, items: db.prepare('SELECT text, done, due_at FROM list_items WHERE list_id=? ORDER BY position, id').all(l.id) }));
    out.attachments = db.prepare('SELECT id, filename, mime, size, created_at, uploaded_by FROM attachments WHERE client_id=? ORDER BY id DESC').all(id);
    out.files = has('files') ? db.prepare('SELECT id, filename, mime, size, description, created_at FROM files WHERE client_id=? AND visibility=\'all\' ORDER BY id DESC').all(id) : [];
    out.complaints = db.prepare('SELECT * FROM complaints WHERE client_id=? ORDER BY id DESC').all(id).map(clean);
    out.routeStops = has('route_stops') ? db.prepare('SELECT r.plan_date, r.title, s.status, s.done_at FROM route_stops s JOIN routes r ON r.id=s.route_id WHERE s.client_id=? AND r.owner_id NOT IN (SELECT value FROM json_each(?)) ORDER BY r.plan_date DESC LIMIT 50').all(id, JSON.stringify([...pv.boss])) : [];
    if (has('offers')) out.offers = db.prepare('SELECT id, number, kind, title, valid_until, owner_id, created_at, data FROM offers WHERE client_id=? ORDER BY id DESC LIMIT 50').all(id)
      .map((o) => ({ ...clean(o), owner: uname(o.owner_id) }));
    if (has('hub_requests')) out.directorRequests = db.prepare('SELECT * FROM hub_requests WHERE client_id=? ORDER BY id DESC').all(id);
    res.json(out);
  }));

  app.get('/api/hub/agent/search', needHub, wrap((req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) throw new HttpError(400, 'Wpisz co najmniej 2 znaki');
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    const sv = views(req.user);
    const L = (n) => `${n} LIKE ? ESCAPE '\\'`;
    const ccols = cols('clients').filter((n) => ['name', 'company', 'city', 'email', 'phone', 'address', 'note', 'website', 'contacts', 'custom', 'postal'].includes(n));
    const out = {};
    out.clients = db.prepare(`SELECT id, name, company, city, voivodeship, country, status, stage, owner_id, phone, email FROM clients WHERE ${ccols.map(L).join(' OR ')} LIMIT 100`).all(...ccols.map(() => like));
    out.notes = db.prepare(`SELECT n.id, n.client_id, c.name AS client, n.author_id, n.created_at, n.body FROM client_notes n JOIN clients c ON c.id=n.client_id WHERE ${L('n.body')} ORDER BY n.id DESC LIMIT 100`).all(like).filter((n) => !sv.boss.has(n.author_id)).map(clean);
    // czaty pracowników są prywatne – asystent ich nie przeszukuje
    out.complaints = db.prepare(`SELECT id, number, client_id, client_name, status, created_at, description FROM complaints WHERE ${L('description')} OR ${L('client_name')} OR ${L('number')} ORDER BY id DESC LIMIT 50`).all(like, like, like).map(clean);
    out.boardNotes = db.prepare(`SELECT id, scope, title, body, author_id, created_at FROM board_notes WHERE ${L('title')} OR ${L('body')} ORDER BY id DESC LIMIT 50`).all(like, like).map(clean);
    out.meetings = db.prepare(`SELECT id, title, meeting_at, owner_id, client_id, note FROM lists WHERE kind='meeting' AND (${L('title')} OR ${L('note')} OR ${L('location')}) ORDER BY meeting_at DESC LIMIT 50`).all(like, like, like).filter(meetOk(sv)).map(clean);
    if (has('files')) out.files = db.prepare(`SELECT id, filename, description, client_id, created_at FROM files WHERE visibility='all' AND (${L('filename')} OR ${L('description')}) LIMIT 50`).all(like, like);
    if (has('offers')) out.offers = db.prepare(`SELECT id, number, title, client_id, client_name, owner_id, created_at FROM offers WHERE ${L('number')} OR ${L('title')} OR ${L('client_name')} ORDER BY id DESC LIMIT 50`).all(like, like, like);
    res.json(out);
  }));
};
