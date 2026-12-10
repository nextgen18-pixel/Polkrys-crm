'use strict';
/**
 * Integracja z Kalendarzem Google
 *  1) OAuth2 + Google Calendar API: każde przypomnienie z CRM trafia jako wydarzenie
 *     do kalendarza Google osoby, która je utworzyła (dodanie / zmiana / usunięcie).
 *     + w drugą stronę: wydarzenia dodane/zmienione/usunięte w Kalendarzu Google pojawiają się
 *       jako spotkania w kalendarzu CRM (pobieranie przyrostowe co 3 min, syncToken).
 *  2) Kanał iCal (/ical/<token>.ics) – link do „subskrypcji” w Google/Apple/Outlook (bez konfiguracji API).
 */
const crypto = require('crypto');

module.exports = function google({ app, db, auth, wrap, HttpError, now }) {
  const CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
  const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
  const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
  const configured = () => !!(CLIENT_ID && CLIENT_SECRET);
  const APP_NAME = 'Polkrys CRM', MEET_KEY = 'polkrysMeetingId';
  const api = {}; // zwracany obiekt; lists.js dopina onMeetingRemoved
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
  const gcols = db.prepare('PRAGMA table_info(google_accounts)').all().map((c) => c.name);
  if (!gcols.includes('sync_token')) db.exec('ALTER TABLE google_accounts ADD COLUMN sync_token TEXT');
  if (!gcols.includes('pulled_at')) db.exec('ALTER TABLE google_accounts ADD COLUMN pulled_at INTEGER');
  if (!gcols.includes('pull_from_google')) db.exec('ALTER TABLE google_accounts ADD COLUMN pull_from_google INTEGER NOT NULL DEFAULT 1');
  if (!ucols.includes('ical_token')) db.exec('ALTER TABLE users ADD COLUMN ical_token TEXT');

  /* ---------- OAuth ---------- */
  app.get('/api/google/status', auth, (req, res) => {
    const acc = db.prepare('SELECT connected_at FROM google_accounts WHERE user_id=?').get(req.user.id);
    const a2 = acc && db.prepare('SELECT pulled_at, pull_from_google FROM google_accounts WHERE user_id=?').get(req.user.id);
    res.json({ configured: configured(), connected: !!acc, connectedAt: acc?.connected_at || null, pull: a2 ? !!a2.pull_from_google : false, pulledAt: a2?.pulled_at || null });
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
    syncAllForUser(req.user.id).then(() => pullUser(req.user.id)).catch((e) => console.error('google sync', e.message));
    res.redirect('/?google=ok');
  }));

  app.post('/api/google/disconnect', auth, wrap(async (req, res) => {
    const acc = db.prepare('SELECT * FROM google_accounts WHERE user_id=?').get(req.user.id);
    if (acc) {
      fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(acc.refresh_token)}`, { method: 'POST' }).catch(() => {});
      db.prepare('DELETE FROM google_accounts WHERE user_id=?').run(req.user.id);
      db.prepare('UPDATE reminders SET google_event_id=NULL, google_user_id=NULL WHERE google_user_id=?').run(req.user.id);
      db.prepare('UPDATE lists SET google_event_id=NULL, google_user_id=NULL WHERE google_user_id=?').run(req.user.id);
    }
    res.json({ ok: true });
  }));

  app.post('/api/google/sync', auth, wrap(async (req, res) => {
    const n = await syncAllForUser(req.user.id);
    const p1 = await pullUser(req.user.id).catch((e) => { console.error('google pull', e.message); return null; });
    const p2 = await pullUser(req.user.id, true).catch((e) => { console.error('google pull', e.message); return null; });
    const p = p1 || p2 ? ['added', 'updated', 'deleted'].reduce((o, k) => ({ ...o, [k]: (p1?.[k] || 0) + (p2?.[k] || 0) }), {}) : null;
    res.json({ ok: true, synced: n, pulled: p });
  }));
  /** Włącz / wyłącz pobieranie wydarzeń z Google do CRM */
  app.post('/api/google/pull', auth, wrap(async (req, res) => {
    const on = req.body?.on ? 1 : 0;
    db.prepare('UPDATE google_accounts SET pull_from_google=?, sync_token=CASE WHEN ? THEN sync_token ELSE NULL END WHERE user_id=?').run(on, on, req.user.id);
    const p = on ? await pullUser(req.user.id, true).catch((e) => { console.error('google pull', e.message); return null; }) : null;
    res.json({ ok: true, pulled: p });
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
    if (m.is_event) {
      return {
        summary: m.title, location: m.location || undefined,
        description: `Z kalendarza ${APP_NAME}${link}`,
        start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(end).toISOString() },
        reminders: m.remind_before > 0 ? { useDefault: false, overrides: [{ method: 'popup', minutes: m.remind_before }] } : { useDefault: true },
        extendedProperties: { private: { [MEET_KEY]: String(m.id) } },
      };
    }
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
    if (m.google_origin && m.google_event_id) {
      // wydarzenie założone w Google – zmieniamy tylko termin, tytuł i miejsce (opis i goście w Google zostają)
      const start = m.meeting_at || m.created_at;
      await gcal(userId, 'PATCH', `/${encodeURIComponent(m.google_event_id)}`, {
        summary: m.title, location: m.location || '',
        ...(m.all_day ? {} : { start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(start + (m.duration_min || 60) * 60e3).toISOString() } }),
      });
      return;
    }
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

  /* ---------- Google → CRM: pobieranie wydarzeń ---------- */
  let colsOk = false;
  function ensureCols() {
    if (colsOk) return true;
    const cols = db.prepare('PRAGMA table_info(lists)').all().map((c) => c.name);
    if (!cols.includes('google_event_id') || !cols.includes('is_event')) return false; // tabela spotkań jeszcze nie gotowa
    if (!cols.includes('google_origin')) db.exec('ALTER TABLE lists ADD COLUMN google_origin INTEGER NOT NULL DEFAULT 0');
    if (!cols.includes('all_day')) db.exec('ALTER TABLE lists ADD COLUMN all_day INTEGER NOT NULL DEFAULT 0');
    db.exec('CREATE INDEX IF NOT EXISTS idx_lists_gevent ON lists(google_user_id, google_event_id)');
    db.exec('UPDATE lists SET is_event=1 WHERE google_origin=1 AND is_event=0'); // z Google = wydarzenie, nie spotkanie
    return (colsOk = true);
  }
  ensureCols();
  /** Północ danego dnia (RRRR-MM-DD) w czasie polskim, w ms */
  function plMidnight(d) {
    const [y, mo, da] = d.split('-').map(Number);
    const utc = Date.UTC(y, mo - 1, da);
    const pl = new Date(new Date(utc).toLocaleString('en-US', { timeZone: 'Europe/Warsaw' }));
    const asUtc = new Date(new Date(utc).toLocaleString('en-US', { timeZone: 'UTC' }));
    return utc - (pl - asUtc);
  }
  const isCrmEvent = (ev) => Object.keys(ev.extendedProperties?.private || {}).some((k) => /MeetingId$|ReminderId$/.test(k));
  function evTimes(ev) {
    if (ev.start?.dateTime) {
      const s = Date.parse(ev.start.dateTime), e = Date.parse(ev.end?.dateTime || ev.start.dateTime);
      return { at: s, dur: Math.min(24 * 60, Math.max(5, Math.round((e - s) / 60e3) || 60)), allDay: 0 };
    }
    if (ev.start?.date) {
      const s = plMidnight(ev.start.date), e = ev.end?.date ? plMidnight(ev.end.date) : s + 864e5;
      return { at: s, dur: Math.min(24 * 60, Math.max(5, Math.round((e - s) / 60e3))), allDay: 1 };
    }
    return null;
  }
  /** Zastosuj jedno wydarzenie z Google; zwraca 'add' | 'upd' | 'del' | null */
  function applyEvent(userId, ev) {
    const row = db.prepare("SELECT * FROM lists WHERE kind='meeting' AND google_user_id=? AND google_event_id=?").get(userId, ev.id);
    if (ev.status === 'cancelled') {
      // usunięte w Google = usuwamy też w CRM (wydarzenia z Google, spotkania i przypomnienia z CRM)
      if (row) {
        if (!row.google_origin) try { api.onMeetingRemoved?.(row); } catch (e) { console.error('google onMeetingRemoved', e.message); }
        db.prepare('DELETE FROM lists WHERE id=?').run(row.id);
        return 'del';
      }
      const rem = db.prepare('SELECT id FROM reminders WHERE google_user_id=? AND google_event_id=?').get(userId, ev.id);
      if (rem) { db.prepare('DELETE FROM reminders WHERE id=?').run(rem.id); return 'del'; }
      return null;
    }
    if (!row && (isCrmEvent(ev) || db.prepare('SELECT 1 FROM reminders WHERE google_event_id=?').get(ev.id))) return null; // nasze wydarzenie (np. z drugiego CRM)
    const tm = evTimes(ev);
    if (!tm) return null;
    const title = String(ev.summary || '(bez tytułu)').replace(/^🤝\s*/, '').slice(0, 200).trim() || '(bez tytułu)';
    const loc = String(ev.location || '').slice(0, 300);
    const t = now();
    if (row) {
      if (row.title === title && row.meeting_at === tm.at && row.duration_min === tm.dur && row.location === loc) return null;
      const moved = row.meeting_at !== tm.at;
      db.prepare('UPDATE lists SET title=?, meeting_at=?, duration_min=?, location=?, all_day=?, updated_at=?' + (moved ? ', remind_sent=?, start_sent=0' : '') + ' WHERE id=?')
        .run(...[title, tm.at, tm.dur, loc, tm.allDay, t, ...(moved ? [tm.at <= t ? 1 : 0] : []), row.id]);
      return 'upd';
    }
    // tylko bieżące i przyszłe (do 7 dni wstecz) – bez zaśmiecania starą historią;
    // wydarzenia cykliczne (np. co tydzień bez końca) – kolejne wystąpienia na rok do przodu
    if (tm.at + tm.dur * 60e3 < t - 7 * 864e5) return null;
    if (ev.recurringEventId && tm.at > t + 366 * 864e5) return null;
    db.prepare(`INSERT INTO lists (owner_id,kind,client_id,title,meeting_at,duration_min,location,remind_before,remind_sent,created_by,created_at,updated_at,google_event_id,google_user_id,google_origin,all_day,is_event)
      VALUES (?,'meeting',NULL,?,?,?,?,0,?,?,?,?,?,?,1,?,1)`)
      .run(userId, title, tm.at, tm.dur, loc, tm.at <= t ? 1 : 0, userId, t, t, ev.id, userId, tm.allDay);
    return 'add';
  }
  const pulling = new Set();
  /** full=true: pełne pobranie wszystkich bieżących i przyszłych wydarzeń + usunięcie z CRM tych, których w Google już nie ma */
  async function pullUser(userId, full = false) {
    if (!configured() || !ensureCols() || pulling.has(userId)) return null;
    const acc = db.prepare('SELECT * FROM google_accounts WHERE user_id=?').get(userId);
    if (!acc || !acc.pull_from_google) return null;
    pulling.add(userId);
    const res = { added: 0, updated: 0, deleted: 0 };
    try {
      let token = full ? null : acc.sync_token, page = null, next = null;
      const seen = new Set();
      for (let i = 0; i < 40; i++) {
        const q = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '250' });
        if (token) q.set('syncToken', token); else q.set('timeMin', new Date(now() - 7 * 864e5).toISOString());
        if (page) q.set('pageToken', page);
        let data;
        try { data = await gcal(userId, 'GET', `?${q}`); } catch (e) {
          if (e.status === 410 && token) { token = null; page = null; continue; } // token wygasł – pełna synchronizacja od nowa
          throw e;
        }
        if (!data) break;
        db.transaction(() => (data.items || []).forEach((ev) => {
          if (!token && ev.status !== 'cancelled') seen.add(ev.id);
          const r = applyEvent(userId, ev);
          if (r === 'add') res.added++; else if (r === 'upd') res.updated++; else if (r === 'del') res.deleted++;
        }))();
        if (data.nextPageToken) { page = data.nextPageToken; continue; }
        next = data.nextSyncToken || null;
        break;
      }
      if (!token && next) {
        // pełne pobranie zakończone: wydarzenia z Google, których już tam nie ma, znikają z CRM
        // (z Google: od 7 dni wstecz; założone w CRM: tylko przyszłe, które na pewno były w pobranym zakresie)
        const t0 = now();
        const gone = db.prepare("SELECT * FROM lists WHERE kind='meeting' AND google_user_id=? AND google_event_id IS NOT NULL AND meeting_at>? AND (google_origin=1 OR (meeting_at>? AND updated_at<?))")
          .all(userId, t0 - 7 * 864e5, t0, t0 - 60e3).filter((l) => !seen.has(l.google_event_id));
        gone.forEach((l) => {
          if (!l.google_origin) try { api.onMeetingRemoved?.(l); } catch (e) { console.error('google onMeetingRemoved', e.message); }
          db.prepare('DELETE FROM lists WHERE id=?').run(l.id);
        });
        const goneR = db.prepare('SELECT id, google_event_id FROM reminders WHERE google_user_id=? AND google_event_id IS NOT NULL AND remind_at>? AND created_at<?')
          .all(userId, t0, t0 - 60e3).filter((x) => !seen.has(x.google_event_id));
        goneR.forEach((x) => db.prepare('DELETE FROM reminders WHERE id=?').run(x.id));
        res.deleted += gone.length + goneR.length;
      }
      db.prepare('UPDATE google_accounts SET sync_token=?, pulled_at=? WHERE user_id=?').run(next, now(), userId);
    } finally { pulling.delete(userId); }
    return res;
  }
  async function pullAll() {
    if (!configured()) return;
    for (const { user_id } of db.prepare('SELECT user_id FROM google_accounts WHERE pull_from_google=1').all()) {
      await pullUser(user_id).catch((e) => console.error('google pull', user_id, e.message));
    }
  }
  if (configured()) { setTimeout(pullAll, 20e3); setInterval(pullAll, 3 * 60e3).unref?.(); }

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

  Object.assign(api, { syncReminder, deleteReminder, syncMeeting, deleteMeeting, meetingIcs, configured });
  return api;
};
