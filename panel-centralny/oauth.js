'use strict';
/**
 * Logowanie konektora Claude (OAuth 2.1) – każda osoba łączy Claude ze SWOIM kontem.
 *
 *  Claude (claude.ai, aplikacja na telefonie i komputerze, Claude Code) sam się tu rejestruje (Dynamic Client Registration),
 *  a potem otwiera stronę logowania panelu: osoba wybiera firmę (Polkrys CRM, RTM CRM albo Panel centralny) i wpisuje
 *  swój login i hasło (+ kod 2FA, jeśli ma). Hasło do CRM-u sprawdza sam CRM (connector.js w CRM-ie) – panel go nie zapisuje.
 *  Claude dostaje token tej osoby: konektor widzi i robi w CRM-ie tylko to, co ta osoba (jej uprawnienia i poziom asystenta Kris).
 *
 *  Adresy (wszystkie publiczne pod domeną panelu):
 *   GET  /.well-known/oauth-protected-resource[/mcp]   opis zasobu (RFC 9728)
 *   GET  /.well-known/oauth-authorization-server        opis serwera logowania (RFC 8414)
 *   POST /oauth/register                                rejestracja klienta (RFC 7591)
 *   GET  /oauth/authorize, POST /oauth/authorize        strona logowania
 *   POST /oauth/token                                   kod → token, odświeżanie (rotacja)
 *   GET  /api/mcp/connections, DELETE /api/mcp/connections/:id   (administrator panelu) aktywne połączenia, odłączanie
 *
 *  Tokeny: dostępowy 1 h, odświeżający 90 dni (każde odświeżenie daje nowy, stary przestaje działać;
 *  ponowne użycie starego = podejrzenie kradzieży → wszystkie tokeny tego połączenia unieważnione).
 */
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');

const ACCESS_TTL = 3600e3;
const REFRESH_TTL = 90 * 864e5;
const CODE_TTL = 5 * 60e3;
const REQ_TTL = 20 * 60e3;
const CLAUDE_REDIRECTS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];

/** błąd w trasie async → zwykła odpowiedź 500 zamiast wyłączenia serwera */
const safe = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const rnd = (n = 32) => crypto.randomBytes(n).toString('base64url');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

module.exports = function oauth({ app, db, now, CO, crm, auth }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', redirect_uris TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS oauth_reqs (id TEXT PRIMARY KEY, params TEXT NOT NULL, exp INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS oauth_codes (hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, challenge TEXT NOT NULL,
      subject TEXT NOT NULL, exp INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS oauth_tokens (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, client_id TEXT NOT NULL, family TEXT NOT NULL,
      subject TEXT NOT NULL, exp INTEGER NOT NULL, created_at INTEGER NOT NULL, last_used INTEGER, revoked INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_family ON oauth_tokens(family);
    CREATE TABLE IF NOT EXISTS oauth_fails (ip TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS oauth_families (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, client_name TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL,
      created_at INTEGER NOT NULL, last_used INTEGER, revoked INTEGER NOT NULL DEFAULT 0);
  `);
  const enabled = () => process.env.MCP_OAUTH !== '0';
  const extraRedirects = String(process.env.MCP_REDIRECTS || '').split(/[\s,]+/).filter((x) => /^https:\/\//.test(x));

  /** publiczny adres panelu (issuer) – PANEL_PUBLIC, PANEL_DOMAIN albo adres z żądania */
  function base(req) {
    if (process.env.PANEL_PUBLIC) return process.env.PANEL_PUBLIC.replace(/\/$/, '');
    if (process.env.PANEL_DOMAIN) return `https://${process.env.PANEL_DOMAIN.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
    return `${req.protocol}://${req.get('host')}`;
  }
  const resourceUrl = (req) => `${base(req)}/mcp`;

  /** dozwolone adresy powrotu: Claude (web, desktop, telefon) i lokalny Claude Code (dowolny port) */
  function redirectAllowed(u) {
    if (CLAUDE_REDIRECTS.includes(u) || extraRedirects.includes(u)) return true;
    try { const x = new URL(u); return x.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname) && !x.username && !x.password; } catch { return false; }
  }
  /** adres powrotu zgodny z zarejestrowanym; dla adresów lokalnych port nie ma znaczenia (RFC 8252) */
  function redirectMatches(registered, u) {
    if (registered.includes(u)) return true;
    let x; try { x = new URL(u); } catch { return false; }
    if (!['localhost', '127.0.0.1', '[::1]'].includes(x.hostname) || x.protocol !== 'http:') return false;
    return registered.some((r) => { try { const y = new URL(r); return y.protocol === 'http:' && y.hostname === x.hostname && y.pathname === x.pathname; } catch { return false; } });
  }

  const json = express.json({ limit: '64kb' });
  const form = express.urlencoded({ extended: false, limit: '64kb' });
  const err = (res, st, code, desc) => res.status(st).set('Cache-Control', 'no-store').json({ error: code, error_description: desc });

  /* ---------- opisy (discovery) ---------- */
  const prm = (req, res) => res.json({ resource: resourceUrl(req), authorization_servers: [base(req)], scopes_supported: ['crm'], bearer_methods_supported: ['header'], resource_name: 'Grupa Polkrys – CRM' });
  app.get('/.well-known/oauth-protected-resource', prm);
  app.get('/.well-known/oauth-protected-resource/mcp', prm);
  const asMeta = (req, res) => {
    const b = base(req);
    res.json({
      issuer: b, authorization_endpoint: `${b}/oauth/authorize`, token_endpoint: `${b}/oauth/token`, registration_endpoint: `${b}/oauth/register`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['crm'], service_documentation: `${b}/`,
    });
  };
  app.get('/.well-known/oauth-authorization-server', asMeta);
  app.get('/.well-known/oauth-authorization-server/mcp', asMeta);

  /* ---------- rejestracja klienta (Claude robi to sam) ---------- */
  app.post('/oauth/register', json, (req, res) => {
    if (!enabled()) return err(res, 404, 'invalid_request', 'Konektor wyłączony');
    const b = req.body || {};
    const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String).slice(0, 10) : [];
    if (!uris.length || !uris.every(redirectAllowed)) return err(res, 400, 'invalid_redirect_uri', 'Dozwolone są tylko adresy powrotu Claude');
    if (db.prepare('SELECT COUNT(*) n FROM oauth_clients WHERE created_at>?').get(now() - 864e5).n > 500) return err(res, 429, 'invalid_request', 'Za dużo rejestracji – spróbuj jutro');
    const id = `c_${rnd(18)}`;
    const name = String(b.client_name || 'Claude').slice(0, 80);
    db.prepare('INSERT INTO oauth_clients (id,name,redirect_uris,created_at) VALUES (?,?,?,?)').run(id, name, JSON.stringify(uris), now());
    res.status(201).json({ client_id: id, client_id_issued_at: Math.floor(now() / 1000), client_name: name, redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' });
  });

  /* ---------- strona logowania ---------- */
  const COMPANIES = () => [
    ...(['pk', 'rtm'].filter((co) => CO[co]?.key).map((co) => ({ id: co, name: `${CO[co].name} CRM`, hint: 'login i hasło z CRM-u' }))),
    { id: 'panel', name: 'Panel centralny', hint: 'konto kierownictwa' },
  ];
  function page(res, { rid, client, host, co = '', login = '', error = '', need2fa = false }, st = 200) {
    const opts = COMPANIES().map((c) => `<label class="co"><input type="radio" name="co" value="${c.id}"${(co || COMPANIES()[0].id) === c.id ? ' checked' : ''}><span><b>${esc(c.name)}</b><small>${esc(c.hint)}</small></span></label>`).join('');
    res.status(st).set({
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    }).type('html').send(`<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Połącz Claude z CRM</title><style>
:root{--navy:#002776;--ink:#0d1b3d;--mute:#53617f;--line:#d5e1f1;--bg:#f4f8fd;--card:#fff;--bad:#c62e3a}
@media(prefers-color-scheme:dark){:root{--ink:#e8eefc;--mute:#a7b4d3;--line:#253a6b;--bg:#081229;--card:#0f1d40;--bad:#ff7a84}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;padding:16px}
main{width:100%;max-width:420px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:24px}
h1{font-size:22px;margin:0 0 4px}p{margin:0 0 16px;color:var(--mute);font-size:15px}
.co{display:flex;gap:10px;align-items:flex-start;border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:8px;cursor:pointer}
.co small{display:block;color:var(--mute);font-size:13px}.co input{margin-top:5px}
label.f{display:block;font-weight:600;font-size:14px;margin:12px 0 4px}
input[type=text],input[type=password]{width:100%;font:16px system-ui;padding:11px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink)}
button{width:100%;margin-top:18px;min-height:46px;border:0;border-radius:10px;background:var(--navy);color:#fff;font:600 16px system-ui;cursor:pointer}
.err{background:color-mix(in srgb,var(--bad) 12%,transparent);color:var(--bad);border-radius:10px;padding:10px 12px;font-size:14px;margin-bottom:12px}
.who{font-size:13px;color:var(--mute);margin-top:16px;border-top:1px solid var(--line);padding-top:12px}
</style></head><body><main>
<h1>Połącz Claude ze swoim kontem</h1>
<p>${esc(client)} prosi o dostęp do Twojego konta. Claude zobaczy w CRM-ie to samo co Ty, a zmiany zrobi tylko po Twojej zgodzie w rozmowie.</p>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/oauth/authorize" autocomplete="on">
<input type="hidden" name="rid" value="${esc(rid)}">
${opts}
<label class="f" for="l">Login</label><input type="text" id="l" name="login" value="${esc(login)}" autocomplete="username" autocapitalize="none" required>
<label class="f" for="p">Hasło</label><input type="password" id="p" name="password" autocomplete="current-password" required>
<label class="f" for="c">Kod z aplikacji 2FA${need2fa ? '' : ' <span style="font-weight:400;color:var(--mute)">(tylko jeśli masz włączone)</span>'}</label><input type="text" id="c" name="code" inputmode="numeric" autocomplete="one-time-code"${need2fa ? ' required autofocus' : ''}>
<button type="submit">Zaloguj i połącz</button>
</form>
<div class="who">Po zalogowaniu wrócisz do: <b>${esc(host)}</b>. Hasła nie zapisujemy. Połączenie odłączysz w Claude (Konektory) albo poprosisz administratora.</div>
</main></body></html>`);
  }
  const clientOf = (id) => { const c = db.prepare('SELECT * FROM oauth_clients WHERE id=?').get(String(id || '')); return c ? { ...c, uris: JSON.parse(c.redirect_uris) } : null; };
  const hostOf = (u) => { try { return new URL(u).host; } catch { return u; } };

  app.get('/oauth/authorize', (req, res) => {
    if (!enabled()) return res.status(404).type('text').send('Konektor wyłączony');
    const q = req.query;
    const c = clientOf(q.client_id);
    const ru = String(q.redirect_uri || '');
    // bez poprawnego klienta i adresu powrotu nie wolno nigdzie przekierować – tylko komunikat
    if (!c || !ru || !redirectMatches(c.uris, ru)) return res.status(400).type('text').send('Nieprawidłowe żądanie logowania (nieznany klient albo adres powrotu). Dodaj konektor w Claude jeszcze raz.');
    const back = (code, desc) => { const u = new URL(ru); u.searchParams.set('error', code); if (desc) u.searchParams.set('error_description', desc); if (q.state) u.searchParams.set('state', String(q.state)); return res.redirect(u.toString()); };
    if (q.response_type !== 'code') return back('unsupported_response_type');
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(String(q.code_challenge || '')) || q.code_challenge_method !== 'S256') return back('invalid_request', 'Wymagane PKCE S256');
    db.prepare('DELETE FROM oauth_reqs WHERE exp<?').run(now());
    const rid = rnd(24);
    db.prepare('INSERT INTO oauth_reqs (id,params,exp) VALUES (?,?,?)').run(rid, JSON.stringify({ client_id: c.id, redirect_uri: ru, state: q.state ? String(q.state).slice(0, 500) : '', challenge: String(q.code_challenge) }), now() + REQ_TTL);
    page(res, { rid, client: c.name || 'Claude', host: hostOf(ru) });
  });

  /** sprawdzenie loginu i hasła: CRM sprawdza swoje konta, panel – swoje */
  async function checkCredentials(co, login, password, code, req) {
    if (co === 'panel') {
      const u = db.prepare('SELECT * FROM users WHERE login=?').get(String(login).trim());
      if (!u || !bcrypt.compareSync(String(password), u.password_hash)) return { error: 'Nieprawidłowy login lub hasło', fail: true };
      return { subject: { kind: 'panel', uid: u.id, name: u.name, login: u.login, role: u.role } };
    }
    if (!CO[co]?.key) return { error: 'Ta firma nie jest podłączona do panelu' };
    try {
      const r = await crm(co, 'POST', 'hub/connector-login', { login, password, code, ip: req.ip, ua: String(req.get('user-agent') || '').slice(0, 250) }, { timeout: 8000 });
      if (r.need2fa) return { need2fa: true, error: code ? 'Nieprawidłowy kod z aplikacji' : 'To konto ma włączone 2FA – wpisz kod z aplikacji' };
      const u = r.user;
      return { subject: { kind: 'crm', co, uid: u.id, name: u.name, login: u.login, level: u.level, isAdmin: !!u.isAdmin } };
    } catch (e) {
      if (e.status === 404 && /Cannot|not found/i.test(e.message)) return { error: `${CO[co].name} CRM nie ma jeszcze obsługi konektora – wgraj nową wersję CRM-u` };
      return { error: e.message || 'Nie udało się zalogować', fail: /login|hasło|kod/i.test(e.message || '') };
    }
  }

  app.post('/oauth/authorize', form, safe(async (req, res) => {
    if (!enabled()) return res.status(404).type('text').send('Konektor wyłączony');
    const b = req.body || {};
    const row = db.prepare('SELECT * FROM oauth_reqs WHERE id=? AND exp>?').get(String(b.rid || ''), now());
    if (!row) return res.status(400).type('text').send('Strona logowania wygasła. Wróć do Claude i połącz konektor jeszcze raz.');
    const P = JSON.parse(row.params); const c = clientOf(P.client_id);
    if (!c) return res.status(400).type('text').send('Nieznany klient. Dodaj konektor w Claude jeszcze raz.');
    const co = ['pk', 'rtm', 'panel'].includes(b.co) ? b.co : '';
    const login = String(b.login || '').slice(0, 100); const password = String(b.password || '').slice(0, 200); const code = String(b.code || '').replace(/\s/g, '').slice(0, 20);
    const view = { rid: row.id, client: c.name || 'Claude', host: hostOf(P.redirect_uri), co, login };
    db.prepare('DELETE FROM oauth_fails WHERE at<?').run(now() - 15 * 60e3);
    if (db.prepare('SELECT COUNT(*) n FROM oauth_fails WHERE ip=?').get(req.ip).n >= 10) return page(res, { ...view, error: 'Za dużo nieudanych prób. Spróbuj za 15 minut.' }, 429);
    if (!co || !login || !password) return page(res, { ...view, error: 'Wybierz firmę i wpisz login oraz hasło' }, 400);
    const r = await checkCredentials(co, login, password, code, req);
    if (r.error) {
      if (r.fail) db.prepare('INSERT INTO oauth_fails (ip,at) VALUES (?,?)').run(req.ip, now());
      return page(res, { ...view, error: r.error, need2fa: !!r.need2fa }, r.need2fa ? 200 : 401);
    }
    db.prepare('DELETE FROM oauth_reqs WHERE id=?').run(row.id);
    const codeVal = rnd(32);
    db.prepare('INSERT INTO oauth_codes (hash,client_id,redirect_uri,challenge,subject,exp) VALUES (?,?,?,?,?,?)').run(sha(codeVal), c.id, P.redirect_uri, P.challenge, JSON.stringify(r.subject), now() + CODE_TTL);
    console.log(`[mcp] połączenie: ${r.subject.kind === 'crm' ? `${CO[r.subject.co].name} CRM` : 'Panel'} – ${r.subject.name} (${c.name})`);
    const u = new URL(P.redirect_uri);
    u.searchParams.set('code', codeVal);
    if (P.state) u.searchParams.set('state', P.state);
    u.searchParams.set('iss', base(req));
    res.redirect(302, u.toString());
  }));

  /* ---------- tokeny ---------- */
  function issue(res, clientId, subject, family) {
    const access = rnd(32); const refresh = rnd(32); const t = now();
    const ins = db.prepare('INSERT INTO oauth_tokens (hash,kind,client_id,family,subject,exp,created_at) VALUES (?,?,?,?,?,?,?)');
    ins.run(sha(access), 'access', clientId, family, JSON.stringify(subject), t + ACCESS_TTL, t);
    ins.run(sha(refresh), 'refresh', clientId, family, JSON.stringify(subject), t + REFRESH_TTL, t);
    db.prepare('UPDATE oauth_families SET subject=?, last_used=? WHERE id=?').run(JSON.stringify(subject), t, family);
    res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' }).json({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL / 1000, refresh_token: refresh, scope: 'crm' });
  }
  const revokeFamily = (f) => { db.prepare('UPDATE oauth_tokens SET revoked=1 WHERE family=?').run(f); db.prepare('UPDATE oauth_families SET revoked=1 WHERE id=?').run(f); };

  /** czy konto nadal może używać konektora (przy odświeżaniu tokenu) – aktualne imię i poziom */
  async function recheck(s) {
    if (s.kind === 'panel') {
      const u = db.prepare('SELECT id, login, name, role FROM users WHERE id=?').get(s.uid);
      return u ? { kind: 'panel', uid: u.id, name: u.name, login: u.login, role: u.role } : null;
    }
    try {
      const r = await crm(s.co, 'GET', `hub/connector-user/${s.uid}`, undefined, { timeout: 8000 });
      return { ...s, name: r.user.name, login: r.user.login, level: r.user.level, isAdmin: !!r.user.isAdmin };
    } catch (e) {
      if (/nie odpowiada|brak klucza/i.test(e.message)) throw e; // CRM chwilowo niedostępny – nie unieważniaj
      return null;
    }
  }

  app.post('/oauth/token', form, json, safe(async (req, res) => {
    if (!enabled()) return err(res, 404, 'invalid_request', 'Konektor wyłączony');
    const b = req.body || {};
    const c = clientOf(b.client_id);
    if (!c) return err(res, 401, 'invalid_client', 'Nieznany klient');
    if (b.grant_type === 'authorization_code') {
      const row = db.prepare('SELECT * FROM oauth_codes WHERE hash=?').get(sha(b.code || ''));
      if (row) db.prepare('DELETE FROM oauth_codes WHERE hash=?').run(row.hash); // kod jednorazowy
      if (!row || row.exp < now() || row.client_id !== c.id) return err(res, 400, 'invalid_grant', 'Kod nieważny albo wygasł');
      if (String(b.redirect_uri || '') !== row.redirect_uri) return err(res, 400, 'invalid_grant', 'Inny adres powrotu niż przy logowaniu');
      const ver = String(b.code_verifier || '');
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(ver) || crypto.createHash('sha256').update(ver).digest('base64url') !== row.challenge) return err(res, 400, 'invalid_grant', 'Błędny code_verifier (PKCE)');
      const family = rnd(16);
      db.prepare('INSERT INTO oauth_families (id,client_id,client_name,subject,created_at) VALUES (?,?,?,?,?)').run(family, c.id, c.name, row.subject, now());
      return issue(res, c.id, JSON.parse(row.subject), family);
    }
    if (b.grant_type === 'refresh_token') {
      const row = db.prepare("SELECT * FROM oauth_tokens WHERE hash=? AND kind='refresh'").get(sha(b.refresh_token || ''));
      if (!row || row.client_id !== c.id) return err(res, 400, 'invalid_grant', 'Nieznany token');
      if (row.revoked) { revokeFamily(row.family); return err(res, 400, 'invalid_grant', 'Token już użyty – połącz konektor ponownie'); }
      if (row.exp < now()) return err(res, 400, 'invalid_grant', 'Token wygasł – połącz konektor ponownie');
      let s;
      try { s = await recheck(JSON.parse(row.subject)); } catch (e) { return err(res, 503, 'temporarily_unavailable', e.message); }
      if (!s) { revokeFamily(row.family); return err(res, 400, 'invalid_grant', 'To konto nie ma już dostępu do asystenta'); }
      // rotacja: stary token odświeżający przestaje działać, stare tokeny dostępowe też
      db.prepare('UPDATE oauth_tokens SET revoked=1 WHERE family=?').run(row.family);
      return issue(res, c.id, s, row.family);
    }
    return err(res, 400, 'unsupported_grant_type', 'Obsługiwane: authorization_code, refresh_token');
  }));

  setInterval(() => {
    const t = now();
    db.prepare('DELETE FROM oauth_tokens WHERE exp<?').run(t - 864e5);
    db.prepare('DELETE FROM oauth_codes WHERE exp<?').run(t);
    db.prepare('DELETE FROM oauth_reqs WHERE exp<?').run(t);
    db.prepare("DELETE FROM oauth_clients WHERE created_at<? AND id NOT IN (SELECT client_id FROM oauth_families WHERE revoked=0)").run(t - 7 * 864e5);
  }, 3600e3).unref();

  /** token z nagłówka Authorization → osoba (albo null) */
  function verify(req) {
    const m = String(req.get('authorization') || '').match(/^Bearer\s+([A-Za-z0-9_-]{20,200})$/i);
    if (!m) return null;
    const row = db.prepare("SELECT * FROM oauth_tokens WHERE hash=? AND kind='access'").get(sha(m[1]));
    if (!row || row.revoked || row.exp < now()) return null;
    const fam = db.prepare('SELECT revoked FROM oauth_families WHERE id=?').get(row.family);
    if (!fam || fam.revoked) return null;
    if (!row.last_used || now() - row.last_used > 60e3) {
      db.prepare('UPDATE oauth_tokens SET last_used=? WHERE hash=?').run(now(), row.hash);
      db.prepare('UPDATE oauth_families SET last_used=? WHERE id=?').run(now(), row.family);
    }
    return { family: row.family, subject: JSON.parse(row.subject) };
  }

  /* ---------- administrator panelu: kto ma połączonego Claude ---------- */
  const admin = (req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Tylko administrator panelu' }));
  app.get('/api/mcp/connections', auth, admin, (req, res) => {
    res.json(db.prepare('SELECT * FROM oauth_families WHERE revoked=0 ORDER BY COALESCE(last_used, created_at) DESC').all().map((f) => {
      const s = JSON.parse(f.subject);
      return { id: f.id, client: f.client_name, who: s.name, login: s.login, where: s.kind === 'crm' ? `${CO[s.co]?.name || s.co} CRM` : 'Panel centralny', level: s.level || s.role || '', createdAt: f.created_at, lastUsed: f.last_used };
    }));
  });
  app.delete('/api/mcp/connections/:id', auth, admin, (req, res) => { revokeFamily(String(req.params.id)); res.json({ ok: true }); });

  return { verify, resourceUrl, base, enabled };
};
