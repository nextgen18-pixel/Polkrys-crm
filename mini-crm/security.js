'use strict';
/**
 * Zabezpieczenia Polkrys CRM
 *  - weryfikacja dwuetapowa (2FA, kody z aplikacji Google Authenticator / Microsoft Authenticator)
 *  - blokada konta po 5 błędnych próbach (15 min) + limit prób na adres IP
 *  - dziennik logowań, powiadomienie push o logowaniu z nowego urządzenia
 *  - lista aktywnych sesji, wylogowanie innych urządzeń
 *  - nagłówki bezpieczeństwa (HSTS, CSP…), ochrona przed CSRF (sprawdzanie Origin), limit zapytań
 *  - automatyczna, codzienna kopia bazy danych (14 dni)
 */
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const bcrypt = require('bcryptjs');
const DUMMY_HASH = bcrypt.hashSync('nieistniejace-konto', 10); // stały czas odpowiedzi dla nieznanych loginów

const MAX_FAILS = 5;
const LOCK_MIN = 15;

/* ---------- TOTP (RFC 6238) bez zewnętrznych bibliotek ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32encode(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32decode(s) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, val = 0; const out = [];
  for (const c of clean) { val = (val << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function hotp(secret, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', b32decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const code = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(code % 1e6).padStart(6, '0');
}
/** Zwraca numer kroku czasowego, jeśli kod jest poprawny (±30 s), inaczej null */
function verifyTotp(secret, code, lastStep = 0) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return null;
  const step = Math.floor(Date.now() / 30000);
  for (const s of [step, step - 1, step + 1]) {
    if (s <= lastStep) continue; // ten sam kod nie zadziała drugi raz
    const a = Buffer.from(hotp(secret, s)), b = Buffer.from(c);
    if (crypto.timingSafeEqual(a, b)) return s;
  }
  return null;
}

/** Krótki opis urządzenia z nagłówka User-Agent */
function deviceName(ua = '') {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'nieznany system';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'przeglądarka';
  return `${br} · ${os}`;
}

module.exports = function security({ app, db, now, sha256, HttpError, wrap, notifyUser, DATA_DIR }) {
  /* ---------- Migracje ---------- */
  const ucols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const addU = (n, def) => { if (!ucols.includes(n)) db.exec(`ALTER TABLE users ADD COLUMN ${n} ${def}`); };
  addU('totp_secret', 'TEXT');
  addU('totp_pending', 'TEXT');
  addU('totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
  addU('totp_last_step', 'INTEGER NOT NULL DEFAULT 0');
  addU('failed_count', 'INTEGER NOT NULL DEFAULT 0');
  addU('locked_until', 'INTEGER NOT NULL DEFAULT 0');
  const scols = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
  const addS = (n, def) => { if (!scols.includes(n)) db.exec(`ALTER TABLE sessions ADD COLUMN ${n} ${def}`); };
  addS('created_at', 'INTEGER');
  addS('last_seen', 'INTEGER');
  addS('ip', "TEXT NOT NULL DEFAULT ''");
  addS('ua', "TEXT NOT NULL DEFAULT ''");
  db.exec(`
    CREATE TABLE IF NOT EXISTS login_events (
      id INTEGER PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      login TEXT NOT NULL,
      ok INTEGER NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      ua TEXT NOT NULL DEFAULT '',
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_login_events ON login_events(user_id, at);
  `);

  const logEvent = (userId, login, ok, reason, req) => db.prepare(
    'INSERT INTO login_events (user_id,login,ok,reason,ip,ua,at) VALUES (?,?,?,?,?,?,?)'
  ).run(userId || null, String(login || '').slice(0, 100), ok ? 1 : 0, reason, req.ip || '', String(req.get('user-agent') || '').slice(0, 300), now());

  /* ---------- Nagłówki bezpieczeństwa ---------- */
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    // serwer wideo (VIDEO_URL) może działać w okienku CRM-u – tylko on dostaje kamerę, mikrofon i udostępnianie ekranu
    let vo = ''; try { vo = process.env.VIDEO_URL ? new URL(process.env.VIDEO_URL).origin : ''; } catch { vo = ''; }
    const vq = vo ? ` "${vo}"` : '';
    res.setHeader('Permissions-Policy', `camera=(self${vq}), microphone=(self${vq}), display-capture=(self${vq}), fullscreen=(self${vq}), autoplay=(self${vq}), geolocation=(self), payment=(), usb=()`);
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (!req.path.startsWith('/api/attachments/')) {
      res.setHeader('Content-Security-Policy', [
        "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https://tile.openstreetmap.org",
        "connect-src 'self'", "media-src 'self' blob: data:", `frame-src 'self'${vo ? ' ' + vo : ''}`, "font-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'",
        "form-action 'self'", "worker-src 'self'", "manifest-src 'self'",
      ].join('; '));
    }
    next();
  });

  /* ---------- Ochrona przed CSRF: zmiany tylko z własnej strony ---------- */
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (origin) {
      let host = '';
      try { host = new URL(origin).host; } catch { /* zły nagłówek */ }
      if (host !== req.get('host')) return res.status(403).json({ error: 'Niedozwolone źródło żądania' });
    }
    next();
  });

  /* ---------- Limit zapytań na adres IP (ochrona przed zalewaniem serwera) ---------- */
  const hits = new Map();
  app.use('/api', (req, res, next) => {
    if (req.path === '/events' || req.hub) return next();
    const t = Math.floor(Date.now() / 60000);
    const k = `${req.ip}|${t}`;
    const n = (hits.get(k) || 0) + 1;
    hits.set(k, n);
    if (n > 600) return res.status(429).json({ error: 'Za dużo zapytań – odczekaj chwilę.' });
    next();
  });
  setInterval(() => { const t = Math.floor(Date.now() / 60000); for (const k of hits.keys()) if (!k.endsWith(`|${t}`)) hits.delete(k); }, 60e3);

  /* ---------- Logowanie ---------- */
  const ipAttempts = new Map();
  function ipLimited(ip) {
    const a = ipAttempts.get(ip);
    return a && now() - a.t < 15 * 60e3 && a.n >= 20;
  }
  function ipFail(ip) {
    const a = ipAttempts.get(ip);
    if (!a || now() - a.t > 15 * 60e3) ipAttempts.set(ip, { n: 1, t: now() }); else a.n++;
  }

  /**
   * Sprawdza login + hasło (+ kod 2FA). Zwraca użytkownika albo rzuca HttpError.
   * Odpowiedź z need2fa:true oznacza: hasło poprawne, poproś o kod.
   */
  function checkLogin(req, login, password, code) {
    if (ipLimited(req.ip)) throw new HttpError(429, 'Za dużo nieudanych prób z tego adresu. Spróbuj za 15 minut.');
    const u = db.prepare('SELECT * FROM users WHERE login=?').get(String(login || '').trim());
    if (u && u.locked_until > now()) {
      logEvent(u.id, login, false, 'konto zablokowane', req);
      const min = Math.ceil((u.locked_until - now()) / 60e3);
      throw new HttpError(423, `Konto jest tymczasowo zablokowane po ${MAX_FAILS} błędnych próbach. Spróbuj za ${min} min.`);
    }
    const fail = (reason, msg = 'Błędny login lub hasło') => {
      ipFail(req.ip);
      if (u) {
        const n = u.failed_count + 1;
        const lock = n >= MAX_FAILS ? now() + LOCK_MIN * 60e3 : 0;
        db.prepare('UPDATE users SET failed_count=?, locked_until=? WHERE id=?').run(lock ? 0 : n, lock, u.id);
        logEvent(u.id, login, false, lock ? `${reason} → blokada ${LOCK_MIN} min` : reason, req);
        if (lock) notifyUser(u.id, { title: '🔒 Polkrys CRM – blokada konta', body: `${MAX_FAILS} błędnych prób logowania na Twoje konto. Zablokowano na ${LOCK_MIN} min.`, url: '/' }).catch(() => {});
      } else logEvent(null, login, false, 'nieznany login', req);
      throw new HttpError(401, msg);
    };
    if (!u) { bcrypt.compareSync(String(password || ''), DUMMY_HASH); return fail('nieznany login'); }
    if (!bcrypt.compareSync(String(password || ''), u.password_hash)) return fail('złe hasło');
    if (u.totp_enabled) {
      if (!code) return { need2fa: true };
      const step = verifyTotp(u.totp_secret, code, u.totp_last_step);
      if (step === null) return fail('zły kod 2FA', 'Nieprawidłowy kod z aplikacji');
      db.prepare('UPDATE users SET totp_last_step=? WHERE id=?').run(step, u.id);
    }
    db.prepare('UPDATE users SET failed_count=0, locked_until=0 WHERE id=?').run(u.id);
    ipAttempts.delete(req.ip);
    return { user: u };
  }

  /** Po udanym logowaniu: wpis w dzienniku + push, jeśli to nowe urządzenie */
  function afterLogin(req, u) {
    const ua = String(req.get('user-agent') || '').slice(0, 300);
    const known = db.prepare('SELECT 1 FROM login_events WHERE user_id=? AND ok=1 AND ua=? AND at>? LIMIT 1').get(u.id, ua, now() - 180 * 864e5);
    const anyBefore = db.prepare('SELECT 1 FROM login_events WHERE user_id=? AND ok=1 LIMIT 1').get(u.id);
    logEvent(u.id, u.login, true, '', req);
    if (!known && anyBefore) {
      notifyUser(u.id, {
        title: '🔐 Nowe logowanie do Polkrys CRM',
        body: `${deviceName(ua)}, IP ${req.ip}. Jeśli to nie Ty – zmień hasło i wyloguj inne urządzenia.`,
        url: '/?security=1', tag: 'new-login',
      }).catch(() => {});
    }
  }

  /* ---------- Codzienna kopia bazy (data/backups, 14 dni) ---------- */
  const BK = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(BK, { recursive: true });
  async function backup() {
    const day = new Date().toISOString().slice(0, 10);
    const file = path.join(BK, `crm-${day}.db`);
    if (fs.existsSync(file)) return;
    try {
      await db.backup(file);
      const all = fs.readdirSync(BK).filter((f) => /^crm-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
      all.slice(0, Math.max(0, all.length - 14)).forEach((f) => fs.rmSync(path.join(BK, f), { force: true }));
      console.log('kopia bazy:', file);
    } catch (e) { console.error('kopia bazy – błąd', e.message); }
  }
  setTimeout(backup, 30e3);
  setInterval(backup, 3600e3);

  /* Czyszczenie starych wpisów dziennika (> 1 rok) */
  setInterval(() => db.prepare('DELETE FROM login_events WHERE at<?').run(now() - 365 * 864e5), 24 * 3600e3);

  /** Trasy API – rejestrowane po middleware logowania (req.user) */
  function routes() {
  /* ---------- Panel „Bezpieczeństwo” dla użytkownika ---------- */
  const shortId = (h) => h.slice(0, 16);
  const requireUser = (req) => { if (!req.user) throw new HttpError(401, 'Zaloguj się'); };

  app.get('/api/security', wrap((req, res) => {
    requireUser(req);
    const cur = req.cookies.crm_session ? sha256(req.cookies.crm_session) : '';
    const sessions = db.prepare('SELECT token_hash, created_at, last_seen, ip, ua FROM sessions WHERE user_id=? AND expires_at>? ORDER BY COALESCE(last_seen,created_at) DESC').all(req.user.id, now())
      .map((s) => ({ id: shortId(s.token_hash), current: s.token_hash === cur, device: deviceName(s.ua), ip: s.ip, createdAt: s.created_at, lastSeen: s.last_seen }));
    const events = db.prepare('SELECT ok, reason, ip, ua, at FROM login_events WHERE user_id=? ORDER BY id DESC LIMIT 20').all(req.user.id)
      .map((e) => ({ ok: !!e.ok, reason: e.reason, ip: e.ip, device: deviceName(e.ua), at: e.at }));
    res.json({ totpEnabled: !!req.user.totp_enabled, sessions, events });
  }));

  app.post('/api/security/sessions/revoke', wrap((req, res) => {
    requireUser(req);
    const cur = sha256(req.cookies.crm_session || '');
    const { id, others } = req.body || {};
    if (others) db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(req.user.id, cur);
    else db.prepare("DELETE FROM sessions WHERE user_id=? AND substr(token_hash,1,16)=? AND token_hash<>?").run(req.user.id, String(id || ''), cur);
    res.json({ ok: true });
  }));

  app.post('/api/security/totp/setup', wrap(async (req, res) => {
    requireUser(req);
    const secret = b32encode(crypto.randomBytes(20));
    db.prepare('UPDATE users SET totp_pending=? WHERE id=?').run(secret, req.user.id);
    const label = encodeURIComponent(`Polkrys CRM:${req.user.login}`);
    const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent('Polkrys CRM')}&algorithm=SHA1&digits=6&period=30`;
    const qr = await QRCode.toDataURL(uri, { margin: 1, width: 220 });
    res.json({ secret: secret.replace(/(.{4})/g, '$1 ').trim(), uri, qr });
  }));

  app.post('/api/security/totp/enable', wrap((req, res) => {
    requireUser(req);
    const u = db.prepare('SELECT totp_pending FROM users WHERE id=?').get(req.user.id);
    const step = verifyTotp(u.totp_pending, req.body?.code);
    if (step === null) throw new HttpError(400, 'Nieprawidłowy kod – sprawdź, czy godzina w telefonie jest ustawiona automatycznie, i spróbuj z nowym kodem.');
    db.prepare('UPDATE users SET totp_secret=totp_pending, totp_pending=NULL, totp_enabled=1, totp_last_step=? WHERE id=?').run(step, req.user.id);
    res.json({ ok: true });
  }));

  app.post('/api/security/totp/disable', wrap((req, res) => {
    requireUser(req);
    if (!bcrypt.compareSync(String(req.body?.password || ''), req.user.password_hash)) throw new HttpError(400, 'Nieprawidłowe hasło');
    db.prepare('UPDATE users SET totp_enabled=0, totp_secret=NULL, totp_pending=NULL WHERE id=?').run(req.user.id);
    res.json({ ok: true });
  }));

  /* ---------- Administrator ---------- */
  const requireAdmin = (req) => { requireUser(req); if (!req.user.is_admin) throw new HttpError(403, 'Tylko administrator'); };
  app.get('/api/admin/login-log', wrap((req, res) => {
    requireAdmin(req);
    res.json(db.prepare(`SELECT e.*, u.name FROM login_events e LEFT JOIN users u ON u.id=e.user_id ORDER BY e.id DESC LIMIT 200`).all()
      .map((e) => ({ name: e.name, login: e.login, ok: !!e.ok, reason: e.reason, ip: e.ip, device: deviceName(e.ua), at: e.at })));
  }));
  app.post('/api/users/:id/reset-2fa', wrap((req, res) => {
    requireAdmin(req);
    db.prepare('UPDATE users SET totp_enabled=0, totp_secret=NULL, totp_pending=NULL WHERE id=?').run(Number(req.params.id));
    res.json({ ok: true });
  }));
  app.post('/api/users/:id/unlock', wrap((req, res) => {
    requireAdmin(req);
    db.prepare('UPDATE users SET failed_count=0, locked_until=0 WHERE id=?').run(Number(req.params.id));
    res.json({ ok: true });
  }));

  }

  return { checkLogin, afterLogin, deviceName, routes };
};
