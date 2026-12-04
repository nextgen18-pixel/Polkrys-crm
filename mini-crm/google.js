'use strict';
/**
 * Integracja z Kalendarzem Google
 *  1) OAuth2 + Google Calendar API: każde przypomnienie z CRM trafia jako wydarzenie
 *     do kalendarza Google osoby, która je utworzyła (dodanie / zmiana / usunięcie).
 *  2) Kanał iCal (/ical/<token>.ics) – link do „subskrypcji” w Google/Apple/Outlook (bez konfiguracji API).
 */
const crypto = require('crypto');

module.exports = function google({ app, db, auth, wrap, HttpError, now }) {
  const CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
  const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
  const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
  const configured = () => !!(CLIENT_ID && CLIENT_SECRET);
  const baseUrl = (req) => PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
  const redirectUri = (req) => `${baseUrl(req)}/api/google/callback`;

  db.exec(`
    CREATE TABLE IF NOT EXISTS google_accounts (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      refresh_token TEXT NOT NULL,
      access_token TEXT,
      expires_at INTEGER NOT NULL DEFAULT 0,
      calendar_id TEXT NOT NULL DEFAULT 'primary',
      connected_at INTEGER NOT NULL
    );
  `);
  const rcols = db.prepare('PRAGMA table_info(reminders)').all().map((c) => c.name);
  if (!rcols.includes('google_event_id')) db.exec('ALTER TABLE reminders ADD COLUMN google_event_id TEXT');
  if (!rcols.includes('google_user_id')) db.exec('ALTER TABLE reminders ADD COLUMN google_user_id INTEGER');
  const ucols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!ucols.includes('ical_token')) db.exec('ALTER TABLE users ADD COLUMN ical_token TEXT');

  /* ---------- OAuth ---------- */
  app.get('/api/google/status', auth, (req, res) => {
    const acc = db.prepare('SELECT connected_at FROM google_accounts WHERE user_id=?').get(req.user.id);
    res.json({ configured: configured(), connected: !!acc, connectedAt: acc?.connected_at || null });
  });

  app.get('/api/google/connect', auth, (req, res) => {
    if (!configured()) return res.status(400).send('Integracja z Google nie jest skonfigurowana (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).');
    const state = crypto.randomBytes(16).toString('hex');
    res.cookie('g_state', state, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 10 * 60e3, path: '/api/google' });
    const q = new URLSearchParams({
      client_id: CLIENT_ID,
      redirect_uri: redirectUri(req),
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/calendar.events',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
  });

  app.get('/api/google/callback', auth, wrap(async (req, res) => {
    if (!req.query.state || req.query.state !== req.cookies.g_state) throw new HttpError(400, 'Nieprawidłowy stan logowania Google – spróbuj ponownie');
    res.clearCookie('g_state', { path: '/api/google' });
    if (req.query.error) return res.redirect('/?google=denied');
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(req.query.code || ''), client_id: CLIENT_ID, client_secret: CLIENT_SECRET,
        redirect_uri: redirectUri(req), grant_type: 'authorization_code',
      }),
    });
    const t = await r.json();
    if (!r.ok || !t.refresh_token) {
      console.error('google token', t);
      return res.redirect('/?google=error');
    }
    db.prepare(`INSERT INTO google_accounts (user_id,refresh_token,access_token,expires_at,connected_at) VALUES (?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET refresh_token=excluded.refresh_token, access_token=excluded.access_token, expires_at=excluded.expires_at, connected_at=excluded.connected_at`)
      .run(req.user.id, t.refresh_token, t.access_token, now() + (t.expires_in - 60) * 1000, now());
    syncAllForUser(req.user.id).catch((e) => console.error('google sync', e.message));
    res.redirect('/?google=ok');
  }));

  app.post('/api/google/disconnect', auth, wrap(async (req, res) => {
    const acc = db.prepare('SELECT * FROM google_accounts WHERE user_id=?').get(req.user.id);
    if (acc) {
      fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(acc.refresh_token)}`, { method: 'POST' }).catch(() => {});
      db.prepare('DELETE FROM google_accounts WHERE user_id=?').run(req.user.id);
      db.prepare('UPDATE reminders SET google_event_id=NULL, google_user_id=NULL WHERE google_user_id=?').run(req.user.id);
    }
    res.json({ ok: true });
  }));

  app.post('/api/google/sync', auth, wrap(async (req, res) => {
    const n = await syncAllForUser(req.user.id);
    res.json({ ok: true, synced: n });
  }));

  async function accessToken(userId) {
    const acc = db.prepare('SELECT * FROM google_accounts WHERE user_id=?').get(userId);
    if (!acc) return null;
    if (acc.access_token && acc.expires_at > now()) return acc.access_token;
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: acc.refresh_token, grant_type: 'refresh_token' }),
    });
    const t = await r.json();
    if (!r.ok) {
      if (t.error === 'invalid_grant') db.prepare('DELETE FROM google_accounts WHERE user_id=?').run(userId); // użytkownik cofnął dostęp
      throw new Error('Google token: ' + (t.error || r.status));
    }
    db.prepare('UPDATE google_accounts SET access_token=?, expires_at=? WHERE user_id=?').run(t.access_token, now() + (t.expires_in - 60) * 1000, userId);
    return t.access_token;
  }

  async function gcal(userId, method, pathPart, body) {
    const token = await accessToken(userId);
    if (!token) return null;
    const acc = db.prepare('SELECT calendar_id FROM google_accounts WHERE user_id=?').get(userId);
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(acc.calendar_id)}/events${pathPart}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 204 || r.status === 410) return {};
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(`Google Calendar ${r.status}: ${data.error?.message || ''}`); e.status = r.status; throw e; }
    return data;
  }

  function eventBody(rem, baseLink) {
    const start = new Date(rem.remind_at);
    const end = new Date(rem.remind_at + 30 * 60e3);
    return {
      summary: `${rem.client_name}: ${rem.title}`,
      description: `Przypomnienie z Mini CRM – klient: ${rem.client_name}${baseLink ? `\n${baseLink}/?ws=${rem.owner_id}&client=${rem.client_id}` : ''}`,
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
      extendedProperties: { private: { miniCrmReminderId: String(rem.id) } },
    };
  }
  const loadRem = (id) => db.prepare(
    'SELECT r.*, c.name AS client_name, c.owner_id, c.bok_id FROM reminders r JOIN clients c ON c.id=r.client_id WHERE r.id=?'
  ).get(id);

  /** Utwórz/zaktualizuj wydarzenie w Google dla przypomnienia */
  async function syncReminder(id) {
    if (!configured()) return;
    const rem = loadRem(id);
    if (!rem) return;
    const userId = rem.google_user_id || (rem.created_by && (rem.created_by === rem.owner_id || rem.created_by === rem.bok_id) ? rem.created_by : rem.owner_id || rem.created_by); // do kalendarza osoby przypisanej
    if (!userId || !db.prepare('SELECT 1 FROM google_accounts WHERE user_id=?').get(userId)) return;
    const body = eventBody(rem, PUBLIC_URL);
    try {
      if (rem.google_event_id) {
        await gcal(userId, 'PUT', `/${encodeURIComponent(rem.google_event_id)}`, body);
        return;
      }
    } catch (e) {
      if (e.status !== 404) throw e; // wydarzenie usunięte w Google – utwórz ponownie
    }
    const ev = await gcal(userId, 'POST', '', body);
    if (ev?.id) db.prepare('UPDATE reminders SET google_event_id=?, google_user_id=? WHERE id=?').run(ev.id, userId, id);
  }
  /** Usuń wydarzenie z Google (wywołaj przed usunięciem przypomnienia z bazy) */
  async function deleteReminder(rem) {
    if (!configured() || !rem?.google_event_id || !rem.google_user_id) return;
    await gcal(rem.google_user_id, 'DELETE', `/${encodeURIComponent(rem.google_event_id)}`).catch((e) => { if (e.status !== 404) throw e; });
  }
  /* ---------- Spotkania ---------- */
  const loadMeeting = (id) => db.prepare(
    "SELECT l.*, c.name AS client_name, c.address AS client_address FROM lists l LEFT JOIN clients c ON c.id=l.client_id WHERE l.id=? AND l.kind='meeting'"
  ).get(id);
  function meetingBody(m) {
    const start = m.meeting_at || m.created_at;
    const end = start + (m.duration_min || 60) * 60e3;
    const link = PUBLIC_URL ? `\n${PUBLIC_URL}/?ws=${m.owner_id}&meeting=${m.id}` : '';
    return {
      summary: `🤝 ${m.title}`,
      location: m.location || m.client_address || undefined,
      description: `Spotkanie z Polkrys CRM${m.client_name ? ` – klient: ${m.client_name}` : ''}${link}`,
      start: { dateTime: new Date(start).toISOString() },
      end: { dateTime: new Date(end).toISOString() },
      reminders: m.remind_before > 0 ? { useDefault: false, overrides: [{ method: 'popup', minutes: m.remind_before }] } : { useDefault: true },
      extendedProperties: { private: { polkrysMeetingId: String(m.id) } },
    };
  }
  async function syncMeeting(id) {
    if (!configured()) return;
    const m = loadMeeting(id);
    if (!m) return;
    const userId = m.google_user_id || m.created_by;
    if (!userId || !db.prepare('SELECT 1 FROM google_accounts WHERE user_id=?').get(userId)) return;
    const body = meetingBody(m);
    try {
      if (m.google_event_id) { await gcal(userId, 'PUT', `/${encodeURIComponent(m.google_event_id)}`, body); return; }
    } catch (e) { if (e.status !== 404) throw e; }
    const ev = await gcal(userId, 'POST', '', body);
    if (ev?.id) db.prepare('UPDATE lists SET google_event_id=?, google_user_id=? WHERE id=?').run(ev.id, userId, id);
  }
  async function deleteMeeting(m) {
    if (!configured() || !m?.google_event_id || !m.google_user_id) return;
    await gcal(m.google_user_id, 'DELETE', `/${encodeURIComponent(m.google_event_id)}`).catch((e) => { if (e.status !== 404) throw e; });
  }

  async function syncAllForUser(userId) {
    const ids = db.prepare('SELECT r.id FROM reminders r JOIN clients c ON c.id=r.client_id WHERE ((r.created_by=? AND (r.created_by=c.owner_id OR r.created_by=c.bok_id OR c.owner_id IS NULL)) OR (c.owner_id=? AND NOT (r.created_by IS NOT NULL AND r.created_by=c.bok_id))) AND r.remind_at>? AND r.google_event_id IS NULL').all(userId, userId, now() - 864e5);
    let n = 0;
    for (const { id } of ids) { await syncReminder(id); n++; }
    const ms = db.prepare("SELECT id FROM lists WHERE kind='meeting' AND created_by=? AND COALESCE(meeting_at,0)>? AND google_event_id IS NULL").all(userId, now() - 864e5);
    for (const { id } of ms) { await syncMeeting(id); n++; }
    return n;
  }

  /* ---------- Kanał iCal (subskrypcja) ---------- */
  app.get('/api/ical', auth, (req, res) => {
    let t = db.prepare('SELECT ical_token FROM users WHERE id=?').get(req.user.id).ical_token;
    if (!t || req.query.reset === '1') {
      t = crypto.randomBytes(20).toString('hex');
      db.prepare('UPDATE users SET ical_token=? WHERE id=?').run(t, req.user.id);
    }
    res.json({ url: `${baseUrl(req)}/ical/${t}.ics` });
  });

  const icsEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const icsDate = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const fold = (line) => line.match(/.{1,73}/g).join('\r\n ');
  /** Buduje plik iCalendar z listy wydarzeń {uid, start, end, summary, description, location, alarmMin} */
  function buildIcs(events, name = 'Polkrys CRM') {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Polkrys CRM//PL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:${icsEsc(name)}`, 'X-WR-TIMEZONE:Europe/Warsaw', 'X-PUBLISHED-TTL:PT1H', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H'];
    events.forEach((e) => {
      lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${icsDate(now())}`, `DTSTART:${icsDate(e.start)}`, `DTEND:${icsDate(e.end)}`,
        fold(`SUMMARY:${icsEsc(e.summary)}`));
      if (e.description) lines.push(fold(`DESCRIPTION:${icsEsc(e.description)}`));
      if (e.location) lines.push(fold(`LOCATION:${icsEsc(e.location)}`));
      if (e.alarmMin != null) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:-PT${Math.max(0, e.alarmMin)}M`, fold(`DESCRIPTION:${icsEsc(e.summary)}`), 'END:VALARM');
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }
  const meetingEvent = (m, host) => {
    const start = m.meeting_at || m.created_at;
    return {
      uid: `polkrys-meeting-${m.id}@${host}`, start, end: start + (m.duration_min || 60) * 60e3,
      summary: `🤝 ${m.title}`, location: m.location || m.client_address || '',
      description: `Spotkanie z Polkrys CRM${m.client_name ? ` – klient: ${m.client_name}` : ''}`,
      alarmMin: m.remind_before > 0 ? m.remind_before : null,
    };
  };

  app.get('/ical/:token.ics', (req, res) => {
    const u = db.prepare('SELECT id FROM users WHERE ical_token=?').get(String(req.params.token));
    if (!u) return res.status(404).send('Not found');
    const since = now() - 90 * 864e5;
    // przypomnienia i spotkania z mojego CRM-a + z CRM-ów udostępnionych mi
    const rems = db.prepare(`
      SELECT r.*, c.name AS client_name FROM reminders r JOIN clients c ON c.id=r.client_id
      WHERE (c.owner_id=? OR c.owner_id IN (SELECT owner_id FROM shares WHERE user_id=?)) AND r.remind_at > ?
      ORDER BY r.remind_at`).all(u.id, u.id, since);
    let meets = [];
    try {
      meets = db.prepare(`
        SELECT l.*, c.name AS client_name, c.address AS client_address FROM lists l LEFT JOIN clients c ON c.id=l.client_id
        WHERE l.kind='meeting' AND (l.owner_id=? OR l.owner_id IN (SELECT owner_id FROM shares WHERE user_id=?)
          OR l.id IN (SELECT meeting_id FROM meeting_attendees WHERE user_id=? AND status<>'declined')) AND COALESCE(l.meeting_at,l.created_at) > ?`).all(u.id, u.id, u.id, since);
    } catch { /* tabela list jeszcze nie istnieje */ }
    const events = [
      ...rems.map((r) => ({ uid: `minicrm-reminder-${r.id}@${req.hostname}`, start: r.remind_at, end: r.remind_at + 30 * 60e3,
        summary: `⏰ ${r.client_name}: ${r.title}`, description: `Przypomnienie z Polkrys CRM – klient: ${r.client_name}`, alarmMin: 0 })),
      ...meets.map((m) => meetingEvent(m, req.hostname)),
    ];
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(buildIcs(events));
  });

  /** Plik .ics dla jednego spotkania (przycisk „Dodaj do kalendarza”) */
  function meetingIcs(id, host) {
    const m = loadMeeting(id);
    return m ? buildIcs([meetingEvent(m, host)], m.title) : null;
  }

  return { syncReminder, deleteReminder, syncMeeting, deleteMeeting, meetingIcs, configured };
};
