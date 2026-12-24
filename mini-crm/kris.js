'use strict';
/**
 * Asystent AI „Kris” w oknie czatu CRM-u (ten sam asystent co w Panelu centralnym).
 *
 *  Mózg asystenta działa w Panelu centralnym (klucz AI jest tylko tam). CRM przekazuje rozmowę zalogowanej osoby
 *  do panelu po wewnętrznej sieci Dockera: klucz X-Hub-Key (= HUB_KEY) + X-Kris-User (kto pyta i jaki ma poziom).
 *  Gdy asystent czyta lub zapisuje coś w tym CRM-ie w imieniu tej osoby, panel wraca z nagłówkiem X-Kris-As
 *  (hub.js) – obowiązują wtedy zwykłe uprawnienia tej osoby w CRM-ie.
 *
 *  Poziom dostępu (kolumna users.kris_level, ustawia administrator CRM-u w oknie asystenta → „👥 Dostęp”):
 *   ''    = domyślnie: administrator → full, pozostali → none
 *   none  = brak asystenta (przycisk ukryty)
 *   basic = podstawowy: wszystko, co dotyczy pracy w CRM-ie i sprzedaży (dane widoczne dla tej osoby, dodawanie klientów,
 *           notatki, przypomnienia, spotkania, oferty, e-maile); internet, media społecznościowe i nowe firmy/przetargi
 *           tylko do tych spraw; inne tematy – odmowa
 *   full  = rozszerzony: rozmowa na każdy temat + oba CRM-y, pliki, internet (dla kierownictwa)
 *
 *  API (sesja CRM):
 *   GET  /api/kris/access          (administrator) lista osób z poziomami
 *   PUT  /api/kris/access/:id      (administrator) { level: ''|'none'|'basic'|'full' }
 *   *    /api/kris/…               przekazywane do panelu (status, convs, chat – strumień SSE, actions)
 *
 *  .env: PANEL_URL (domyślnie http://panel-centralny:3000), HUB_KEY (ten sam co do połączenia z panelem).
 */
const { Readable } = require('stream');
const express = require('express');

const LEVELS = ['none', 'basic', 'full'];
const NAMES = { none: 'Brak', basic: 'Podstawowy (CRM i sprzedaż)', full: 'Rozszerzony (każdy temat)' };

module.exports = function kris({ app, db, auth, wrap, HttpError, isAdmin }) {
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'kris_level')) db.exec("ALTER TABLE users ADD COLUMN kris_level TEXT NOT NULL DEFAULT ''");
  const PANEL = (process.env.PANEL_URL || 'http://panel-centralny:3000').replace(/\/$/, '');
  const KEY = process.env.HUB_KEY || '';
  const on = () => KEY.length >= 24;
  const levelOf = (u) => {
    if (!u || u.is_hub) return 'none';
    const v = db.prepare('SELECT kris_level FROM users WHERE id=?').get(u.id)?.kris_level || '';
    return LEVELS.includes(v) ? v : isAdmin(u) ? 'full' : 'none';
  };
  const admin = (req, res, next) => (isAdmin(req.user) && !req.hub ? next() : res.status(403).json({ error: 'Tylko administrator CRM-u' }));

  /* ---------- poziomy dostępu ---------- */
  app.get('/api/kris/access', auth, admin, (req, res) => {
    const rows = db.prepare("SELECT id, name, login, role, is_admin, kris_level, status FROM users WHERE COALESCE(is_hub,0)=0 AND COALESCE(status,'active')<>'pending' ORDER BY name").all();
    res.json({ levels: LEVELS.map((k) => ({ key: k, name: NAMES[k] })), users: rows.map((u) => ({ id: u.id, name: u.name, login: u.login, role: u.role, admin: isAdmin(u), set: u.kris_level || '', level: levelOf(u) })) });
  });
  app.put('/api/kris/access/:id', auth, admin, wrap((req, res) => {
    const id = Number(req.params.id);
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    if (!u || u.is_hub) throw new HttpError(404, 'Nie ma takiego użytkownika');
    const v = req.body?.level === '' ? '' : String(req.body?.level || '');
    if (v !== '' && !LEVELS.includes(v)) throw new HttpError(400, 'Poziom: none, basic, full albo pusty (domyślny)');
    db.prepare('UPDATE users SET kris_level=? WHERE id=?').run(v, id);
    res.json({ id, set: v, level: levelOf({ ...u, kris_level: v }) });
  }));

  /* ---------- przekazywanie do panelu ---------- */
  const userHdr = (u, level) => Buffer.from(JSON.stringify({ id: u.id, name: u.name, login: u.login, isAdmin: isAdmin(u), role: u.role, level })).toString('base64');
  async function toPanel(req, path, method, body, signal, extra = {}) {
    const raw = Buffer.isBuffer(body);
    return fetch(`${PANEL}/api/kris/${path}`, {
      method, signal,
      headers: { 'X-Hub-Key': KEY, 'X-Kris-User': userHdr(req.user, req.krisLevel), ...(body !== undefined ? { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' } : {}), ...extra },
      body: body !== undefined ? (raw ? body : JSON.stringify(body)) : undefined,
    });
  }
  // załącznik do asystenta: surowe bajty (nazwa i typ w nagłówkach), maks. 20 MB
  const rawUpload = express.raw({ type: () => true, limit: 21 * 1024 * 1024 });
  const gate = (req, res, next) => {
    if (req.hub) return res.status(403).json({ error: 'Niedostępne dla panelu' });
    req.krisLevel = levelOf(req.user);
    next();
  };

  // stan dla przycisku asystenta: bez dostępu → przycisk ukryty (bez pytania panelu)
  app.get('/api/kris/status', auth, gate, wrap(async (req, res) => {
    const canManage = isAdmin(req.user);
    if (req.krisLevel === 'none' || !on()) return res.json({ enabled: false, level: req.krisLevel, canManage, configured: on() });
    let st;
    try {
      const r = await toPanel(req, 'status', 'GET', undefined, AbortSignal.timeout(8000));
      st = await r.json();
      if (!r.ok) throw new Error(st.error || r.status);
    } catch (e) {
      return res.json({ enabled: false, level: req.krisLevel, canManage, error: `Panel centralny nie odpowiada (${e.message})` });
    }
    res.json({ ...st, level: req.krisLevel, canManage });
  }));

  app.all(/^\/api\/kris\/(convs(\/\d+)?|chat|prefs|tts|stt-start|admin-voices|credits|mail-(draft|translate|reply|style|read)|terms|words|finder(\/[a-z]+)?|apollo(\/(search|reveal|phone|access))?|jobs(\/\d+)?|memory\/\d+|files(\/\d+)?|actions\/\d+\/(run|cancel))$/, auth, gate, (req, res, next) => (req.method === 'POST' && req.path === '/api/kris/files' ? rawUpload(req, res, next) : next()), wrap(async (req, res) => {
    if (req.krisLevel === 'none') throw new HttpError(403, 'Nie masz dostępu do asystenta – poproś administratora CRM-u');
    if (!on()) throw new HttpError(503, 'CRM nie jest połączony z Panelem centralnym (brak HUB_KEY)');
    if (!['GET', 'POST', 'DELETE'].includes(req.method)) throw new HttpError(405, 'Niedozwolone');
    const path = req.path.replace(/^\/api\/kris\//, '');
    const ac = new AbortController();
    res.on('close', () => ac.abort());
    let r;
    try {
      const up = req.method === 'POST' && path === 'files';
      r = await toPanel(req, `${path}${req.query.view ? '?view=1' : ''}`, req.method, req.method === 'POST' ? (up ? (Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)) : (req.body || {})) : undefined, ac.signal,
        up ? { 'X-File-Name': String(req.get('x-file-name') || '').slice(0, 600), 'X-File-Type': String(req.get('x-file-type') || '').slice(0, 120) } : {});
    } catch (e) {
      if (ac.signal.aborted) return;
      throw new HttpError(502, `Panel centralny nie odpowiada (${e.cause?.code || e.message})`);
    }
    const ct = r.headers.get('content-type') || 'application/json';
    if (/event-stream/.test(ct)) {
      res.writeHead(r.status, { 'Content-Type': ct, 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.flushHeaders?.();
      Readable.fromWeb(r.body).on('error', () => res.end()).pipe(res);
      return;
    }
    for (const h of ['content-disposition', 'content-security-policy', 'x-content-type-options']) { const v = r.headers.get(h); if (v) res.setHeader(h, v); }
    if (r.headers.get('content-disposition')) res.setHeader('Cache-Control', 'private, no-store');
    res.status(r.status).type(ct).send(Buffer.from(await r.arrayBuffer()));
  }));

  /* rozpoznawanie mowy ElevenLabs: WebSocket /api/kris/stt-ws?t=bilet → panel (bilet wydał panel po sprawdzeniu osoby w …/stt-start) */
  const WSlib = require('ws');
  const wss = new WSlib.WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
  function upgrade(req, socket, head) {
    let u; try { u = new URL(req.url, 'http://x'); } catch { return false; }
    if (u.pathname !== '/api/kris/stt-ws') return false;
    const t = u.searchParams.get('t') || '';
    if (!on() || !/^[\w-]{20,64}$/.test(t)) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return true; }
    wss.handleUpgrade(req, socket, head, (b) => {
      const p = new WSlib.WebSocket(`${PANEL.replace(/^http/, 'ws')}/api/kris/stt-ws?t=${encodeURIComponent(t)}`, { headers: { 'X-Hub-Key': KEY }, handshakeTimeout: 10000 });
      const q = []; let done = false;
      const end = (err) => {
        if (done) return; done = true;
        if (err && b.readyState === 1) b.send(JSON.stringify({ type: 'error', error: err }));
        try { b.close(); } catch { /* już zamknięte */ }
        try { p.terminate(); } catch { /* już zamknięte */ }
      };
      b.on('message', (d, bin) => { if (p.readyState === 1) p.send(d, { binary: bin }); else if (q.length < 300) q.push([d, bin]); });
      p.on('open', () => q.splice(0).forEach(([d, bin]) => p.send(d, { binary: bin })));
      p.on('message', (d, bin) => { if (b.readyState === 1) b.send(d, { binary: bin }); });
      p.on('unexpected-response', () => end('Panel centralny odrzucił połączenie – spróbuj jeszcze raz'));
      p.on('error', () => end('Panel centralny nie odpowiada'));
      b.on('close', () => end()); b.on('error', () => end()); p.on('close', () => end());
    });
    return true;
  }

  return { levelOf, upgrade };
};
