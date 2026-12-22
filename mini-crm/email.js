'use strict';
/**
 * E-mail do klienta z karty klienta (prawdziwa poczta, SMTP). Nie mylić z mail.js – to wewnętrzne Wiadomości między pracownikami.
 *  - Serwer poczty firmy (SMTP) ustawia administrator w CRM-ie. Każdy łączy swoją skrzynkę: adres i hasło. Może też być jedna skrzynka wspólna.
 *  - Hasło jest sprawdzane przy zapisie i trzymane zaszyfrowane (AES-256-GCM). Klucz leży w osobnym pliku DATA_DIR/email.key i nie trafia do kopii do pobrania.
 *  - Wysłać może tylko zalogowana osoba przyciskiem „Wyślij”. Asystent Kris i Panel centralny mogą co najwyżej zapisać szkic (blokada niżej, w person()).
 *  - Odpowiedzi klienta przychodzą do zwykłej skrzynki pocztowej tej osoby (CRM nie odbiera poczty).
 */
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const MAIL_RE = /^[^\s@<>",;:()[\]\\]+@[^\s@<>",;:()[\]\\]+\.[a-z0-9-]{2,}$/i;
const HOUR_MAX = 50; const MAX_MB = 20;

module.exports = function email({ app, db, auth, wrap, HttpError, now, upload, UPLOAD_DIR, DATA_DIR, getCore, offers = null }) {
  const core = () => getCore(); const str = (v, m) => String(v ?? '').slice(0, m); const line = (v, m) => str(v, m).replace(/[\r\n\t]+/g, ' ').trim();
  db.exec(`
    CREATE TABLE IF NOT EXISTS email_server (id INTEGER PRIMARY KEY CHECK (id=1), host TEXT NOT NULL, port INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS email_accounts (user_id INTEGER PRIMARY KEY, email TEXT NOT NULL, login TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', pass_enc TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS email_signatures (user_id INTEGER PRIMARY KEY, text TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS email_drafts (client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, json TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (client_id, user_id));
    CREATE TABLE IF NOT EXISTS email_messages (id INTEGER PRIMARY KEY, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL, user_id INTEGER NOT NULL, nonce TEXT NOT NULL, from_addr TEXT NOT NULL, to_addr TEXT NOT NULL, cc_addr TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL, body TEXT NOT NULL, files TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, UNIQUE (user_id, nonce));
    CREATE INDEX IF NOT EXISTS idx_email_client ON email_messages(client_id, id);
    CREATE TABLE IF NOT EXISTS email_files (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, client_id INTEGER, message_id INTEGER, filename TEXT NOT NULL, stored_name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  // przerwane w trakcie wysyłania (restart serwera): nie wiadomo, czy wyszły – mówimy to wprost
  db.prepare("UPDATE email_messages SET status='unknown', error='Serwer uruchomił się ponownie w trakcie wysyłania. Sprawdź w skrzynce, czy e-mail wyszedł.' WHERE status='sending'").run();

  /* ---------- hasła ---------- */
  const KEYF = path.join(DATA_DIR, 'email.key'); let K = null;
  const key = () => { if (K) return K; try { K = fs.readFileSync(KEYF); } catch { K = null; } if (K?.length !== 32) { K = crypto.randomBytes(32); fs.writeFileSync(KEYF, K, { mode: 0o600 }); } return K; };
  const seal = (t) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key(), iv); const x = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), x]).toString('base64'); };
  const open = (s) => { const b = Buffer.from(s, 'base64'); const d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); };

  /* ---------- kto ---------- */
  const isAdmin = (u) => core().isAdmin(u);
  /** tylko człowiek zalogowany w CRM-ie: nie Panel centralny, nie asystent */
  const person = (req, res, next) => (req.hub || req.kris || req.user?.is_hub ? res.status(403).json({ error: 'E-maile wysyła tylko zalogowana osoba w CRM-ie' }) : next());
  const client = (req) => core().guardClient(req.user, core().clientById(req.params.id), false);
  const server = () => db.prepare('SELECT host, port FROM email_server WHERE id=1').get() || null;
  const acc = (id) => db.prepare('SELECT * FROM email_accounts WHERE user_id=?').get(id);
  const shown = (a) => (a ? { email: a.email, login: a.login, name: a.name } : null);
  const sign = (id) => db.prepare('SELECT text FROM email_signatures WHERE user_id=?').get(id)?.text ?? '';
  const state = (req) => ({ server: server(), mine: shown(acc(req.user.id)), shared: shown(acc(0)), signature: sign(req.user.id), admin: isAdmin(req.user), maxMb: MAX_MB });

  /* ---------- SMTP ---------- */
  const transport = (a, pass, s = server()) => {
    if (!s) throw new HttpError(400, 'Administrator nie ustawił jeszcze serwera poczty');
    return require('nodemailer').createTransport({ host: s.host, port: s.port, secure: s.port === 465, requireTLS: s.port !== 465, auth: { user: a.login, pass }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 60000, disableFileAccess: false, disableUrlAccess: true });
  };
  const why = (e) => {
    const c = e.code || ''; const r = String(e.response || '').replace(/\s+/g, ' ').slice(0, 160);
    if (c === 'EAUTH') return `Serwer poczty nie przyjął loginu lub hasła.${r ? ` Odpowiedź serwera: ${r}` : ''}`;
    if (c === 'EDNS' || /ENOTFOUND|EAI_AGAIN/.test(e.message)) return 'Nie ma takiego serwera poczty. Administrator powinien sprawdzić adres serwera.';
    if (c === 'ETLS' || /certificate|self.signed|TLS|SSL|wrong version/i.test(e.message)) return `Nie udało się nawiązać szyfrowanego połączenia z serwerem poczty (${str(e.message, 120)}). Sprawdź port: 465 albo 587.`;
    if (['ESOCKET', 'ETIMEDOUT', 'ECONNECTION', 'ECONNREFUSED'].includes(c)) return 'Serwer poczty nie odpowiada. Sprawdź adres i port (465 albo 587). Czasem dostawca serwera blokuje wysyłkę poczty.';
    if (c === 'EENVELOPE') return `Serwer poczty odrzucił adres odbiorcy lub nadawcy.${r ? ` Odpowiedź: ${r}` : ''}`;
    return `Serwer poczty odrzucił e-mail: ${r || str(e.message, 160)}`;
  };
  const passOf = (a) => { try { return open(a.pass_enc); } catch { throw new HttpError(400, 'Hasła do skrzynki nie da się odczytać (np. po odtworzeniu CRM-u z kopii). Wpisz je jeszcze raz w ustawieniach skrzynki.'); } };

  app.get('/api/email', auth, person, (req, res) => res.json(state(req)));
  app.put('/api/email/server', auth, person, wrap((req, res) => {
    if (!isAdmin(req.user)) throw new HttpError(403, 'Serwer poczty ustawia administrator');
    const host = str(req.body?.host, 200).trim().toLowerCase(); const port = Number(req.body?.port);
    if (!/^(?=.{4,200}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) throw new HttpError(400, 'Podaj sam adres serwera, np. smtp.twojafirma.pl');
    if (!(port === 465 || port === 587 || port === 2525)) throw new HttpError(400, 'Port: 465 albo 587 (szyfrowane)');
    db.prepare('INSERT INTO email_server (id,host,port,updated_at) VALUES (1,?,?,?) ON CONFLICT(id) DO UPDATE SET host=excluded.host, port=excluded.port, updated_at=excluded.updated_at').run(host, port, now());
    res.json(state(req));
  }));
  const tries = new Map(); // ochrona przed zgadywaniem haseł przez CRM: 10 prób na kwadrans
  app.post('/api/email/account', auth, person, wrap(async (req, res) => {
    const b = req.body || {}; const id = b.shared ? 0 : req.user.id; if (b.shared && !isAdmin(req.user)) throw new HttpError(403, 'Skrzynkę wspólną ustawia administrator');
    const t = (tries.get(req.user.id) || []).filter((x) => x > now() - 15 * 60e3); if (t.length >= 10) throw new HttpError(429, 'Za dużo prób. Spróbuj za kwadrans.'); tries.set(req.user.id, [...t, now()]);
    const old = acc(id); const mail = str(b.email, 200).trim(); if (!MAIL_RE.test(mail)) throw new HttpError(400, 'Podaj poprawny adres e-mail');
    const a = { email: mail, login: str(b.login, 200).trim() || mail, name: line(b.name, 120) }; const typed = str(b.password, 300);
    if (!typed && !(old && old.login === a.login)) throw new HttpError(400, 'Wpisz hasło do skrzynki'); const pass = typed || passOf(old);
    const tr = transport(a, pass); try { await tr.verify(); } catch (e) { throw new HttpError(400, why(e)); } finally { tr.close(); }
    db.prepare('INSERT INTO email_accounts (user_id,email,login,name,pass_enc,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email, login=excluded.login, name=excluded.name, pass_enc=excluded.pass_enc, updated_at=excluded.updated_at').run(id, a.email, a.login, a.name, seal(pass), now());
    res.json(state(req));
  }));
  app.put('/api/email/signature', auth, person, wrap((req, res) => { db.prepare('INSERT INTO email_signatures (user_id,text) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET text=excluded.text').run(req.user.id, str(req.body?.text, 2000).trim()); res.json(state(req)); }));
  app.post('/api/email/account/remove', auth, person, wrap((req, res) => { if (req.body?.shared && !isAdmin(req.user)) throw new HttpError(403, 'Skrzynkę wspólną ustawia administrator'); db.prepare('DELETE FROM email_accounts WHERE user_id=?').run(req.body?.shared ? 0 : req.user.id); res.json(state(req)); }));

  /* ---------- okno e-maila ---------- */
  const jp = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
  const fileRow = (f) => ({ id: f.id, name: f.filename, size: f.size, mime: f.mime });
  /** pliki klienta, które ta osoba widzi (bez plików z niewidocznych notatek) */
  function clientFiles(u, c) {
    const kinds = new Map(db.prepare('SELECT id, kind FROM client_notes WHERE client_id=?').all(c.id).map((n) => [n.id, n.kind || 'main']));
    return db.prepare('SELECT * FROM attachments WHERE client_id=? ORDER BY id DESC').all(c.id).filter((a) => a.ref_type !== 'note' || !kinds.has(a.ref_id) || core().noteLevel(u, kinds.get(a.ref_id)) !== 'none');
  }
  const people = (c) => { const l = []; if (c.email) l.push({ name: 'Adres firmy', email: String(c.email).trim() }); for (const x of jp(c.contacts, [])) if (x?.email) l.push({ name: [x.name, x.role].filter(Boolean).join(', ') || 'Kontakt', email: String(x.email).trim() }); return l.filter((x, i, a) => MAIL_RE.test(x.email) && a.findIndex((y) => y.email.toLowerCase() === x.email.toLowerCase()) === i); };
  const msgRow = (m, full) => ({ id: m.id, at: m.created_at, by: db.prepare('SELECT name FROM users WHERE id=?').get(m.user_id)?.name || '', from: m.from_addr, to: m.to_addr, cc: m.cc_addr, subject: m.subject, status: m.status, error: m.error, files: jp(m.files, []).map((f) => ({ name: f.name, size: f.size, id: f.id })), ...(full ? { body: m.body } : {}) });
  const draftOf = (cid, uid) => { const r = db.prepare('SELECT * FROM email_drafts WHERE client_id=? AND user_id=?').get(cid, uid); if (!r) return null; const d = jp(r.json, {}); return { ...d, at: r.updated_at, files: (d.files || []).map((x) => db.prepare('SELECT * FROM email_files WHERE id=? AND user_id=? AND message_id IS NULL').get(x, uid)).filter(Boolean).map(fileRow) }; };
  app.get('/api/clients/:id/emails', auth, wrap((req, res) => {
    const c = client(req); const human = !req.hub && !req.kris;
    res.json({ client: { id: c.id, name: c.name, company: c.company || '', country: c.country || '' }, people: people(c), files: clientFiles(req.user, c).slice(0, 100).map(fileRow), offers: human && offers ? offers.listFor(req, c.id) : [],
      messages: db.prepare('SELECT * FROM email_messages WHERE client_id=? ORDER BY id DESC LIMIT 60').all(c.id).map((m) => msgRow(m, true)), draft: draftOf(c.id, req.user.id), ...(human ? { box: state(req) } : {}) });
  }));
  const addrs = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/)).map((x) => String(x).trim()).filter(Boolean);
  const clean = (b) => ({ to: addrs(b.to).slice(0, 20).map((x) => x.slice(0, 200)), cc: addrs(b.cc).slice(0, 20).map((x) => x.slice(0, 200)), subject: line(b.subject, 300), body: str(b.body, 50000).replace(/\r\n/g, '\n'), files: (Array.isArray(b.files) ? b.files : []).map(Number).filter(Number.isInteger).slice(0, 20), attachments: (Array.isArray(b.attachments) ? b.attachments : []).map(Number).filter(Number.isInteger).slice(0, 20), offers: (Array.isArray(b.offers) ? b.offers : []).map(Number).filter(Number.isInteger).slice(0, 10), from: b.from === 'shared' ? 'shared' : 'mine', kris: !!b.kris });
  // szkic: to jedyna rzecz, którą może zapisać asystent (po „Wykonaj”, jako ta osoba)
  app.put('/api/clients/:id/email-draft', auth, wrap((req, res) => {
    const c = client(req); if (req.hub && !req.kris) throw new HttpError(403, 'Szkic zapisuje osoba albo jej asystent'); if (req.kris === 'panel') throw new HttpError(403, 'Szkic zapisuje osoba albo jej asystent');
    let d = clean(req.body || {}); if (req.kris) { const old = draftOf(c.id, req.user.id); d = { ...clean({ to: old?.to?.length ? old.to : people(c).slice(0, 1).map((x) => x.email), cc: old?.cc, attachments: old?.attachments, offers: old?.offers, files: (old?.files || []).map((x) => x.id), from: old?.from, subject: d.subject, body: d.body }), ...(d.to.length ? { to: d.to } : {}), kris: true };
      // osoba ma już własny tekst → nic nie nadpisujemy, tekst Krisa czeka obok jako propozycja
      if (old?.body?.trim() && !old.kris) d = { ...d, to: old.to, subject: old.subject, body: old.body, kris: false, prop: { subject: d.subject, body: d.body } }; }
    if (!d.subject && !d.body.trim() && !d.files.length && !d.attachments.length && !d.offers.length) db.prepare('DELETE FROM email_drafts WHERE client_id=? AND user_id=?').run(c.id, req.user.id);
    else db.prepare('INSERT INTO email_drafts (client_id,user_id,json,updated_at) VALUES (?,?,?,?) ON CONFLICT(client_id,user_id) DO UPDATE SET json=excluded.json, updated_at=excluded.updated_at').run(c.id, req.user.id, JSON.stringify(d), now());
    res.json({ ok: true, client: c.name });
  }));

  /* ---------- załączniki z komputera ---------- */
  const rm = (f) => fs.rm(path.join(UPLOAD_DIR, f.stored_name), { force: true }, () => {});
  app.post('/api/clients/:id/email-files', auth, person, (req, res, next) => { try { req.client = client(req); next(); } catch (e) { next(e); } }, (req, res, next) => upload.array('files', 10)(req, res, (err) => (err ? next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? 'Plik jest za duży' : err.message)) : next())), wrap((req, res) => {
    const l = req.files || []; const total = l.reduce((a, f) => a + f.size, 0); if (total > MAX_MB * 1048576) { l.forEach((f) => rm({ stored_name: f.filename })); throw new HttpError(400, `Załączniki mogą mieć razem najwyżej ${MAX_MB} MB`); }
    res.json(l.map((f) => { const name = line(Buffer.from(f.originalname, 'latin1').toString('utf8'), 200) || 'plik'; const id = Number(db.prepare('INSERT INTO email_files (user_id,client_id,filename,stored_name,mime,size,created_at) VALUES (?,?,?,?,?,?,?)').run(req.user.id, req.client.id, name, f.filename, str(f.mimetype, 120) || 'application/octet-stream', f.size, now()).lastInsertRowid); return { id, name, size: f.size, mime: f.mimetype }; }));
  }));
  app.delete('/api/email/files/:id', auth, person, wrap((req, res) => { const f = db.prepare('SELECT * FROM email_files WHERE id=? AND user_id=? AND message_id IS NULL').get(Number(req.params.id), req.user.id); if (f) { db.prepare('DELETE FROM email_files WHERE id=?').run(f.id); rm(f); } res.json({ ok: true }); }));
  app.get('/api/email/files/:id', auth, person, wrap((req, res) => {
    const f = db.prepare('SELECT * FROM email_files WHERE id=?').get(Number(req.params.id)); if (!f) throw new HttpError(404, 'Nie znaleziono pliku');
    if (f.user_id !== req.user.id) { if (!f.message_id || !f.client_id) throw new HttpError(404, 'Nie znaleziono pliku'); core().guardClient(req.user, core().clientById(f.client_id), false); }
    res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.filename)}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }); fs.createReadStream(path.join(UPLOAD_DIR, f.stored_name)).on('error', () => res.destroy()).pipe(res);
  }));
  // pliki wgrane i nigdy niewysłane: kasowane po 30 dniach, jeśli nie ma ich w żadnym szkicu
  const sweep = () => { try { const used = new Set(db.prepare('SELECT json FROM email_drafts').all().flatMap((x) => jp(x.json, {}).files || [])); for (const f of db.prepare('SELECT * FROM email_files WHERE message_id IS NULL AND created_at<?').all(now() - 30 * 864e5)) if (!used.has(f.id)) { db.prepare('DELETE FROM email_files WHERE id=?').run(f.id); rm(f); } } catch (e) { console.error('e-mail: porządki', e.message); } };
  setTimeout(sweep, 90e3).unref(); setInterval(sweep, 12 * 3600e3).unref();

  /* ---------- wysyłka ---------- */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const linked = (s) => esc(s).replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}">${u}</a>`);
  const html = (body, sig) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1a1a">${body.trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 12px">${linked(p).replace(/\n/g, '<br>')}</p>`).join('')}${sig ? `<div style="margin-top:18px;color:#444">${linked(sig).replace(/\n/g, '<br>')}</div>` : ''}</div>`;
  const inFlight = new Set();
  app.post('/api/clients/:id/emails', auth, person, wrap(async (req, res) => {
    const u = req.user; const c = client(req); const d = clean(req.body || {}); const nonce = str(req.body?.nonce, 60); if (!/^[\w-]{8,60}$/.test(nonce)) throw new HttpError(400, 'Odśwież stronę i spróbuj ponownie');
    const prev = db.prepare('SELECT * FROM email_messages WHERE user_id=? AND nonce=?').get(u.id, nonce);
    if (prev && prev.status !== 'error') return res.json({ ok: prev.status === 'sent', again: true, status: prev.status });
    const bad = [...d.to, ...d.cc].filter((x) => !MAIL_RE.test(x)); if (bad.length) throw new HttpError(400, `Zły adres: ${bad.join(', ')}`);
    if (!d.to.length) throw new HttpError(400, 'Podaj adres odbiorcy'); if (d.to.length + d.cc.length > 20) throw new HttpError(400, 'Najwyżej 20 odbiorców'); if (!d.subject) throw new HttpError(400, 'Wpisz temat'); if (!d.body.trim()) throw new HttpError(400, 'Wpisz treść e-maila');
    if (inFlight.has(u.id)) throw new HttpError(409, 'Poprzedni e-mail jeszcze się wysyła');
    if (db.prepare("SELECT COUNT(*) n FROM email_messages WHERE user_id=? AND status='sent' AND created_at>?").get(u.id, now() - 3600e3).n >= HOUR_MAX) throw new HttpError(429, `Limit ${HOUR_MAX} e-maili na godzinę`);
    const a = d.from === 'shared' ? acc(0) : acc(u.id); if (!a) throw new HttpError(400, 'Najpierw podłącz skrzynkę pocztową'); const mine = acc(u.id);
    inFlight.add(u.id);
    try {
      const att = []; const files = []; const push = (name, size, src, id) => { att.push({ filename: name, ...src }); files.push({ name, size, id }); };
      for (const id of d.files) { const f = db.prepare('SELECT * FROM email_files WHERE id=? AND user_id=?').get(id, u.id); if (!f || !fs.existsSync(path.join(UPLOAD_DIR, f.stored_name))) throw new HttpError(400, 'Jeden z załączników wygasł – dodaj go jeszcze raz'); push(f.filename, f.size, { path: path.join(UPLOAD_DIR, f.stored_name), contentType: f.mime }, f.id); }
      const own = clientFiles(u, c); for (const id of d.attachments) { const f = own.find((x) => x.id === id); if (!f) throw new HttpError(400, 'Nie ma już jednego z plików klienta'); push(f.filename, f.size, { path: path.join(UPLOAD_DIR, f.stored_name), contentType: f.mime }); }
      for (const id of d.offers) { if (!offers) break; const o = await offers.pdfOf(req, id); push(o.name, o.pdf.length, { content: o.pdf, contentType: 'application/pdf' }); }
      if (files.reduce((s, f) => s + f.size, 0) > MAX_MB * 1048576) throw new HttpError(400, `Załączniki mają razem ponad ${MAX_MB} MB. Usuń część albo wyślij w dwóch e-mailach.`);
      const sig = sign(u.id); const name = a.user_id === 0 ? [u.name, a.name].filter(Boolean).join(' – ') : a.name || u.name; const t = now();
      if (prev) db.prepare('DELETE FROM email_messages WHERE id=?').run(prev.id);
      const id = Number(db.prepare("INSERT INTO email_messages (client_id,user_id,nonce,from_addr,to_addr,cc_addr,subject,body,files,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,'sending',?)").run(c.id, u.id, nonce, a.email, d.to.join(', '), d.cc.join(', '), d.subject, sig ? `${d.body.trim()}\n\n${sig}` : d.body.trim(), JSON.stringify(files), t).lastInsertRowid);
      let tr; let info; try { tr = transport(a, passOf(a)); info = await tr.sendMail({ from: { name, address: a.email }, to: d.to, cc: d.cc, ...(req.body?.copy ? { bcc: mine?.email || a.email } : {}), ...(a.user_id === 0 && mine ? { replyTo: { name: u.name, address: mine.email } } : {}), subject: d.subject, text: sig ? `${d.body.trim()}\n\n${sig}` : d.body.trim(), html: html(d.body, sig), attachments: att }); } catch (e) { const m = e instanceof HttpError ? e.message : why(e); db.prepare("UPDATE email_messages SET status='error', error=? WHERE id=?").run(m, id); console.error('e-mail do klienta', e.code || '', String(e.message).slice(0, 200)); throw new HttpError(e instanceof HttpError ? e.status || 400 : 502, `${m} E-mail nie został wysłany, treść została w oknie.`); } finally { tr?.close(); }
      const rej = (info.rejected || []).map((x) => x.address || x);
      db.transaction(() => {
        db.prepare("UPDATE email_messages SET status='sent', error=? WHERE id=?").run(rej.length ? `Serwer nie przyjął adresu: ${rej.join(', ')}` : '', id);
        for (const x of d.files) db.prepare('UPDATE email_files SET message_id=?, client_id=? WHERE id=?').run(id, c.id, x);
        const short = d.body.trim().length > 1200 ? `${d.body.trim().slice(0, 1200)}…` : d.body.trim();
        db.prepare("INSERT INTO client_notes (client_id,author_id,body,kind,created_at,updated_at) VALUES (?,?,?,'main',?,?)").run(c.id, u.id, `✉️ E-mail do: ${d.to.join(', ')}\nTemat: ${d.subject}${files.length ? `\nZałączniki: ${files.map((f) => f.name).join(', ')}` : ''}\n\n${short}`, t, t);
        db.prepare('UPDATE clients SET updated_at=? WHERE id=?').run(t, c.id); db.prepare('DELETE FROM email_drafts WHERE client_id=? AND user_id=?').run(c.id, u.id);
      })();
      res.json({ ok: true, rejected: rej });
    } finally { inFlight.delete(u.id); }
  }));
};
