'use strict';
/**
 * Trasy do klientów (wersja uproszczona – bez kluczy API):
 *  - mapa klientów: położenie wyznaczane z adresu / miejscowości przez publiczną wyszukiwarkę OpenStreetMap (Nominatim),
 *    każdy adres sprawdzany raz (pamięć podręczna), max 1 zapytanie na sekundę
 *  - trasy: data, godzina wyjazdu, punkt startowy, przystanki z czasem wizyty
 *  - kolejność i czasy szacowane w przeglądarce, dokładne czasy w Google Maps (link)
 *  - „RUSZAM” – trasa aktywna; po zgodzie widoczna na Tablicy ogólnej (kto, u kogo)
 *  - archiwum tras z możliwością usunięcia i ponownego zaplanowania
 */
module.exports = function routes({ app, db, auth, wrap, HttpError, now, getCore }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS routes (
      id INTEGER PRIMARY KEY,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      plan_date TEXT NOT NULL DEFAULT '',
      depart_time TEXT NOT NULL DEFAULT '08:00',
      start_label TEXT NOT NULL DEFAULT '',
      start_lat REAL, start_lng REAL,
      return_to_start INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'planned',
      archived INTEGER NOT NULL DEFAULT 0,
      shared INTEGER NOT NULL DEFAULT 0,
      started_at INTEGER, finished_at INTEGER,
      note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS route_stops (
      id INTEGER PRIMARY KEY,
      route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      position INTEGER NOT NULL DEFAULT 0,
      visit_min INTEGER NOT NULL DEFAULT 45,
      status TEXT NOT NULL DEFAULT 'todo',
      arrived_at INTEGER, done_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_route_stops ON route_stops(route_id, position);
    CREATE TABLE IF NOT EXISTS geocache (q TEXT PRIMARY KEY, lat REAL, lng REAL, label TEXT, at INTEGER NOT NULL);
  `);
  // tryb automatyczny: kolejny klient po czasie wizyty + dojeździe (bez klikania „Jestem tu”)
  const colsR = db.prepare('PRAGMA table_info(routes)').all().map((c) => c.name);
  if (!colsR.includes('auto')) db.exec('ALTER TABLE routes ADD COLUMN auto INTEGER NOT NULL DEFAULT 1');
  const colsS = db.prepare('PRAGMA table_info(route_stops)').all().map((c) => c.name);
  if (!colsS.includes('manual_at')) db.exec('ALTER TABLE route_stops ADD COLUMN manual_at INTEGER');
  if (!colsS.includes('is_new')) db.exec('ALTER TABLE route_stops ADD COLUMN is_new INTEGER NOT NULL DEFAULT 0'); // „jadę do nowego klienta”
  // trasy tworzone automatycznie z umówionych spotkań
  if (!colsR.includes('from_meetings')) db.exec("ALTER TABLE routes ADD COLUMN from_meetings INTEGER NOT NULL DEFAULT 0; ALTER TABLE routes ADD COLUMN meet_sig TEXT NOT NULL DEFAULT ''");
  if (!db.prepare('PRAGMA table_info(routes)').all().some((c) => c.name === 'depart_manual')) db.exec('ALTER TABLE routes ADD COLUMN depart_manual INTEGER NOT NULL DEFAULT 0');
  if (!colsS.includes('meeting_id')) db.exec('ALTER TABLE route_stops ADD COLUMN meeting_id INTEGER; ALTER TABLE route_stops ADD COLUMN appt_at INTEGER');
  // trasy wielodniowe: dzień przystanku + (od dnia 2) godzina wyjazdu i nocleg; zaplanowany start („Ruszam” na przyszły dzień)
  if (!db.prepare('PRAGMA table_info(route_stops)').all().some((c) => c.name === 'day')) db.exec('ALTER TABLE route_stops ADD COLUMN day INTEGER NOT NULL DEFAULT 1');
  if (!db.prepare('PRAGMA table_info(routes)').all().some((c) => c.name === 'days')) db.exec("ALTER TABLE routes ADD COLUMN days TEXT NOT NULL DEFAULT '[]'; ALTER TABLE routes ADD COLUMN go_at INTEGER; ALTER TABLE routes ADD COLUMN go_shared INTEGER NOT NULL DEFAULT 0");
  const MAX_DAYS = 14;
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const core = () => getCore();
  const TZ0 = process.env.CRM_TZ || 'Europe/Warsaw';
  const tzParts = (ms) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ0, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const todayStr = () => { const p = tzParts(Date.now()); return `${p.year}-${p.month}-${p.day}`; };
  const addDays = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  /** Godzina lokalna (Europe/Warsaw) dnia d → ms */
  function localMs(d, hm) {
    const [y, m, dd] = d.split('-').map(Number); const [h, mi] = String(hm || '08:00').split(':').map(Number);
    let g = Date.UTC(y, m - 1, dd, h, mi);
    for (let i = 0; i < 2; i++) { const p = tzParts(g); const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute); g -= asUtc - Date.UTC(y, m - 1, dd, h, mi); }
    return g;
  }
  const num = (v) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  /** Dni 2..N: [{ day, depart, stay:{label,lat,lng} }] – nocleg = koniec dnia poprzedniego i start tego dnia */
  function daysOf(r) {
    let a = []; try { a = JSON.parse(r.days || '[]'); } catch { a = []; }
    return (Array.isArray(a) ? a : []).filter((x) => x && x.day >= 2 && x.day <= MAX_DAYS)
      .map((x) => ({ day: Number(x.day), depart: /^\d{2}:\d{2}$/.test(x.depart || '') ? x.depart : (r.depart_time || '08:00'), stay: { label: str(x.stay?.label || '', 300), lat: num(x.stay?.lat), lng: num(x.stay?.lng) } }))
      .sort((p, q) => p.day - q.day);
  }
  const dayInfo = (r, day) => daysOf(r).find((x) => x.day === day) || { day, depart: r.depart_time || '08:00', stay: { label: '', lat: null, lng: null } };
  /** dojazd jak w aplikacji: odległość w linii prostej × 1,3 i średnia prędkość zależna od dystansu */
  const hav = (a, b) => { const R = 6371; const r = Math.PI / 180; const dLat = (b.lat - a.lat) * r; const dLng = (b.lng - a.lng) * r; const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  const legMin = (a, b) => { if (!a || !b || a.lat == null || b.lat == null) return 0; const km = hav(a, b) * 1.3; const sp = km < 10 ? 35 : km < 40 ? 55 : km < 120 ? 70 : 80; return Math.round((km / sp) * 60 + (km > 1 ? 4 : 0)); };
  /**
   * Automatyczne przejścia w aktywnej trasie (status liczony z czasu):
   * od startu (albo od ostatniej ręcznej zmiany) → dojazd → wizyta → kolejny klient.
   * Ręczne „Jestem tu / Zakończ / Pomiń / Cofnij” mają pierwszeństwo i przesuwają dalszy plan.
   */
  function autoTick(r) {
    if (!r || r.status !== 'active' || !r.auto || !r.started_at) return false;
    const stops = db.prepare('SELECT s.*, c.lat, c.lng FROM route_stops s JOIN clients c ON c.id=s.client_id WHERE s.route_id=? ORDER BY s.day, s.position, s.id').all(r.id);
    const T = now(); let t = r.started_at; let prev = r.start_lat != null ? { lat: r.start_lat, lng: r.start_lng } : null; let changed = false;
    const upd = db.prepare('UPDATE route_stops SET status=?, arrived_at=?, done_at=? WHERE id=?');
    let curDay = 1;
    for (const s of stops) {
      const sd = s.day || 1;
      if (sd > curDay) { // nowy dzień trasy: wyjazd o godzinie tego dnia, z noclegu (albo od ostatniego klienta)
        curDay = sd; const di = dayInfo(r, sd);
        t = Math.max(t, localMs(addDays(r.plan_date, sd - 1), di.depart));
        if (di.stay.lat != null) prev = { lat: di.stay.lat, lng: di.stay.lng };
      }
      const pos = s.lat != null ? { lat: s.lat, lng: s.lng } : prev; const vis = s.visit_min * 60e3;
      if (s.status === 'skipped') { t = Math.max(t, s.done_at || t); continue; }
      if (s.status === 'done') { t = s.done_at || t; prev = pos; continue; }
      if (s.manual_at) t = Math.max(t, s.manual_at); // ręczna zmiana – plan liczony od niej
      if (s.status === 'here') {
        const dep = (s.arrived_at || t) + vis;
        if (T >= dep) { upd.run('done', s.arrived_at || t, dep, s.id); changed = true; t = dep; prev = pos; continue; }
        break; // trwa wizyta (także po ręcznym „Jestem tu” – zakończy się sama po czasie wizyty)
      }
      const arrive = Math.max(t + legMin(prev, pos) * 60e3, s.appt_at || 0); // na umówione spotkanie nie wcześniej niż o jego godzinie
      if (T >= arrive + vis) { upd.run('done', arrive, arrive + vis, s.id); changed = true; t = arrive + vis; prev = pos; continue; }
      if (T >= arrive) { upd.run('here', arrive, null, s.id); changed = true; }
      break;
    }
    if (changed) db.prepare('UPDATE routes SET updated_at=? WHERE id=?').run(T, r.id);
    return changed;
  }
  /** Zaplanowany start: „Ruszam” na przyszły dzień – trasa rusza sama o godzinie wyjazdu */
  function goDue() {
    const T = now();
    db.prepare("SELECT * FROM routes WHERE status='planned' AND archived=0 AND go_at IS NOT NULL AND go_at<=?").all(T).forEach((r) => {
      db.prepare("UPDATE routes SET status='done', archived=1, shared=0, finished_at=? WHERE owner_id=? AND status='active' AND id<>?").run(T, r.owner_id, r.id);
      db.prepare("UPDATE routes SET status='active', shared=?, started_at=?, go_at=NULL, updated_at=? WHERE id=?").run(r.go_shared ? 1 : 0, r.go_at, T, r.id);
    });
  }
  const tickAll = () => { goDue(); db.prepare("SELECT * FROM routes WHERE status='active' AND archived=0").all().forEach(autoTick); };
  setInterval(() => { try { goDue(); } catch (e) { console.error('trasy start', e.message); } }, 60e3).unref?.();

  /* ---------------- Geokodowanie (Nominatim, bez klucza) ---------------- */
  const UA = `RtmCRM/1.0 (${process.env.PUBLIC_URL || 'self-hosted CRM'})`;
  const queue = [];
  let busy = false;
  let lastCall = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function nominatim(q, cc) {
    const key = `${cc || ''}|${q.toLowerCase()}`;
    const hit = db.prepare('SELECT * FROM geocache WHERE q=?').get(key);
    if (hit) return hit.lat === null ? null : { lat: hit.lat, lng: hit.lng, label: hit.label };
    const wait = 1100 - (Date.now() - lastCall);
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=pl&q=${encodeURIComponent(q)}${cc ? `&countrycodes=${encodeURIComponent(cc.toLowerCase())}` : ''}`;
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'pl' }, signal: ctl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      const g = j[0] ? { lat: Number(j[0].lat), lng: Number(j[0].lon), label: String(j[0].display_name || '').slice(0, 300) } : null;
      db.prepare('INSERT OR REPLACE INTO geocache (q,lat,lng,label,at) VALUES (?,?,?,?,?)').run(key, g?.lat ?? null, g?.lng ?? null, g?.label || '', now());
      return g;
    } finally { clearTimeout(to); }
  }
  const geoKey = (c) => [c.address, c.postal, c.city, c.country].map((x) => String(x || '').trim().toLowerCase()).join('|');
  /** Rozbija adres zapisany w jednym polu, np. „ul. Okólna 45 05-270 Marki” → ulica, kod, miasto */
  function splitAddress(a) {
    const s = String(a || '').replace(/\s+/g, ' ').trim();
    const m = s.match(/^(.*?)[,\s]*(\d{2}-\d{3})\s*,?\s*([^\d,][^,]*)$/);
    if (m) return { street: m[1].replace(/[,\s]+$/, ''), postal: m[2], city: m[3].trim() };
    const k = s.match(/^(.*?),\s*([^\d,][^,]*)$/);
    if (k) return { street: k[1], postal: '', city: k[2].trim() };
    return { street: s, postal: '', city: '' };
  }
  async function geocodeClient(c) {
    const cc = c.country || 'PL';
    const tries = [];
    const sp = splitAddress(c.address);
    const street = c.city ? c.address : sp.street;
    const city = c.city || sp.city;
    const postal = c.postal || sp.postal;
    // „ul.” / „al.” przeszkadza wyszukiwarce, a numer lokalu („45/3”, „1h”) też
    const clean = (x) => String(x || '').replace(/\b(ul|al|pl|os)\.\s*/gi, '').replace(/(\d+)\s*[a-z]?\s*\/\s*\d+\w*/gi, '$1').trim();
    if (street && city) tries.push(`${clean(street)}, ${postal ? postal + ' ' : ''}${city}`);
    if (street && city) tries.push(`${clean(street).replace(/(\d+)\w*$/, '$1')}, ${city}`);
    if (city) tries.push(`${postal ? postal + ' ' : ''}${city}`);
    if (postal) tries.push(postal);
    if (city) tries.push(city);
    if (!city && c.address) tries.push(c.address);
    for (const q of [...new Set(tries)]) {
      const g = await nominatim(q, cc);
      if (g) return g;
    }
    return null;
  }
  async function worker() {
    if (busy) return;
    busy = true;
    try {
      while (queue.length) {
        const id = queue.shift();
        const c = db.prepare('SELECT * FROM clients WHERE id=?').get(id);
        if (!c || c.geo_manual || (!c.city && !c.address)) continue;
        const k = geoKey(c);
        if (c.geo_q === k && c.lat !== null) continue;
        try {
          const g = await geocodeClient(c);
          const ap = g ? null : core().areas?.approx(c); // adresu nie ma na mapie → zostaje miejscowość z kodu pocztowego
          db.prepare('UPDATE clients SET lat=?, lng=?, geo_q=? WHERE id=?').run((g || ap)?.lat ?? null, (g || ap)?.lng ?? null, k, c.id);
        } catch (e) {
          console.error('geocode', e.message);
          await sleep(5000);
        }
      }
    } finally { busy = false; }
  }
  const needsGeo = (c) => !c.geo_manual && !!(c.city || c.address) && (c.geo_q !== geoKey(c));
  /** Zanim mapa ustali dokładny adres: od razu miejscowość z kodu pocztowego (bez pytania serwisów z zewnątrz) */
  function placeApprox(rows) {
    const st = db.prepare('UPDATE clients SET lat=?, lng=? WHERE id=? AND lat IS NULL');
    db.transaction(() => rows.forEach((c) => { if (c.lat !== null || !needsGeo(c)) return; const a = core().areas?.approx(c); if (!a) return; st.run(a.lat, a.lng, c.id); c.lat = a.lat; c.lng = a.lng; }))();
  }
  function enqueue(ids, first = false) {
    // przystanki trasy mają pierwszeństwo przed resztą klientów
    if (first) { ids.slice().reverse().forEach((id) => { const i = queue.indexOf(id); if (i >= 0) queue.splice(i, 1); queue.unshift(id); }); }
    else ids.forEach((id) => { if (!queue.includes(id)) queue.push(id); });
    worker();
  }

  /** Klienci na mapę (tylko widoczni dla użytkownika) */
  app.get('/api/map/clients', auth, wrap((req, res) => {
    const u = req.user;
    const v = core().visibleWhere(u);
    const rows = db.prepare(`SELECT c.id, c.name, c.city, c.address, c.postal, c.country, c.voivodeship, c.region, c.group_key, c.owner_id, c.bok_id, c.stage, c.phone, c.phone_cc,
      c.lat, c.lng, c.geo_q, c.geo_manual, c.status, c.created_at, (SELECT MAX(n.created_at) FROM client_notes n WHERE n.client_id=c.id) AS last_note FROM clients c WHERE ${v.sql}`).all(...v.params);
    placeApprox(rows);
    const pend = rows.filter(needsGeo).map((c) => c.id);
    if (pend.length && req.query.geocode !== '0') enqueue(pend);
    res.json({
      pending: pend.length, noCity: rows.filter((c) => !c.city && !c.address && c.lat === null).length,
      notFound: rows.filter((c) => c.lat === null && !needsGeo(c) && (c.city || c.address)).length,
      clients: rows.map((c) => ({ id: c.id, name: c.name, city: c.city, address: c.address, postal: c.postal, country: c.country, voivodeship: c.voivodeship, region: c.region || '',
        group: c.group_key, ownerId: c.owner_id, bokId: c.bok_id, stage: c.stage, phone: c.phone, phoneCc: c.phone_cc, status: c.status,
        lat: c.lat, lng: c.lng, manual: !!c.geo_manual, pending: needsGeo(c), lastNote: c.last_note || null, createdAt: c.created_at })),
    });
  }));
  /** Ręczne przesunięcie pinezki */
  app.put('/api/map/clients/:id', auth, wrap((req, res) => {
    const c = core().guardClient(req.user, core().clientById(req.params.id), true);
    const b = req.body || {};
    if (b.reset) {
      db.prepare("UPDATE clients SET geo_manual=0, geo_q='', lat=NULL, lng=NULL WHERE id=?").run(c.id);
      enqueue([c.id]);
      return res.json({ ok: true });
    }
    const lat = Number(b.lat); const lng = Number(b.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new HttpError(400, 'Nieprawidłowe położenie');
    db.prepare('UPDATE clients SET lat=?, lng=?, geo_manual=1 WHERE id=?').run(lat, lng, c.id);
    res.json({ ok: true });
  }));
  /** Wyszukanie adresu (punkt startowy) */
  /** Kilka trafień adresu do wyboru (start, nocleg): Google (gdy jest GOOGLE_PLACES_KEY – dokładne adresy i nazwy miejsc) albo OpenStreetMap */
  async function geoList(q) {
    const key = process.env.GOOGLE_PLACES_KEY;
    if (key) {
      try {
        const r = await fetch(`${process.env.PLACES_URL || 'https://places.googleapis.com'}/v1/places:searchText`, {
          method: 'POST', signal: AbortSignal.timeout(12000),
          headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location' },
          body: JSON.stringify({ textQuery: q, languageCode: 'pl', regionCode: 'PL', pageSize: 6 }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok) {
          const out = (j.places || []).filter((p) => p.location).map((p) => {
            const nm = p.displayName?.text || ''; const ad = (p.formattedAddress || '').replace(/, Polska$/, '');
            return { lat: p.location.latitude, lng: p.location.longitude, label: nm && !ad.startsWith(nm) ? `${nm}, ${ad}` : ad, src: 'google' };
          });
          if (out.length) return out;
        } else console.error('geo google', j?.error?.message || r.status);
      } catch (e) { console.error('geo google', e.message); }
    }
    const wait = 1100 - (Date.now() - lastCall); if (wait > 0) await sleep(wait); lastCall = Date.now();
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=0&accept-language=pl&countrycodes=pl,de,cz,sk,lt&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'pl' }, signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()).map((x) => ({ lat: Number(x.lat), lng: Number(x.lon), label: String(x.display_name || '').replace(/, Polska$/, '').slice(0, 300), src: 'osm' }));
  }
  app.get('/api/geo/search', auth, wrap(async (req, res) => {
    const q = str(req.query.q, 200).trim();
    if (q.length < 3) throw new HttpError(400, 'Wpisz adres lub miejscowość');
    if (req.query.list === '1') {
      let list = [];
      try { list = await geoList(q); } catch { throw new HttpError(502, 'Wyszukiwarka adresów chwilowo nie odpowiada – spróbuj za chwilę'); }
      return res.json(list);
    }
    let g = null;
    try { g = await nominatim(q, ''); } catch { throw new HttpError(502, 'Wyszukiwarka adresów chwilowo nie odpowiada – spróbuj za chwilę'); }
    if (!g) throw new HttpError(404, 'Nie znaleziono takiego adresu');
    res.json(g);
  }));

  /* ---------------- Ustawienia użytkownika (domyślny punkt startowy) ---------------- */
  app.get('/api/routes/settings', auth, wrap((req, res) => {
    res.json({ fromMeetings: true, ...(core().getSetting(`route_start_${req.user.id}`, null) || { label: '', lat: null, lng: null, departTime: '08:00', visitMin: 45 }) });
  }));
  app.put('/api/routes/settings', auth, wrap((req, res) => {
    const b = req.body || {};
    const out = { label: str(b.label, 300), lat: Number.isFinite(Number(b.lat)) && b.lat !== null ? Number(b.lat) : null, lng: Number.isFinite(Number(b.lng)) && b.lng !== null ? Number(b.lng) : null,
      departTime: /^\d{2}:\d{2}$/.test(b.departTime) ? b.departTime : '08:00', visitMin: Math.min(600, Math.max(5, Number(b.visitMin) || 45)), fromMeetings: b.fromMeetings !== false };
    core().setSetting(`route_start_${req.user.id}`, out);
    res.json(out);
  }));

  /* ---------------- Trasy ---------------- */
  const userName = (id) => db.prepare('SELECT name FROM users WHERE id=?').get(id)?.name || '';
  function shapeRoute(r, u) {
    const stops = db.prepare(`SELECT s.*, c.name, c.city, c.address, c.postal, c.country, c.lat, c.lng, c.phone, c.phone_cc, c.owner_id, c.bok_id, c.stage, c.geo_q, c.geo_manual
      FROM route_stops s JOIN clients c ON c.id=s.client_id WHERE s.route_id=? ORDER BY s.day, s.position, s.id`).all(r.id);
    const notes = db.prepare('SELECT client_id, COUNT(*) n FROM client_notes WHERE route_id=? GROUP BY client_id').all(r.id);
    const nmap = new Map(notes.map((x) => [x.client_id, x.n]));
    return {
      id: r.id, ownerId: r.owner_id, owner: userName(r.owner_id), title: r.title, planDate: r.plan_date, departTime: r.depart_time,
      start: { label: r.start_label, lat: r.start_lat, lng: r.start_lng }, returnToStart: !!r.return_to_start,
      status: r.status, auto: r.auto !== 0, fromMeetings: !!r.from_meetings, archived: !!r.archived, shared: !!r.shared, startedAt: r.started_at, finishedAt: r.finished_at, note: r.note,
      createdAt: r.created_at, updatedAt: r.updated_at, mine: r.owner_id === u.id, goAt: r.go_at || null, goShared: !!r.go_shared,
      days: daysOf(r), dayCount: Math.max(1, ...stops.map((s) => s.day || 1), ...daysOf(r).map((x) => x.day)),
      stops: stops.map((s) => ({
        id: s.id, clientId: s.client_id, name: s.name, city: s.city, address: s.address, postal: s.postal, country: s.country,
        lat: s.lat, lng: s.lng, geoPending: s.lat === null && needsGeo(s), phone: s.phone, phoneCc: s.phone_cc, visitMin: s.visit_min, status: s.status, arrivedAt: s.arrived_at, doneAt: s.done_at, meetingId: s.meeting_id, apptAt: s.appt_at, isNew: !!s.is_new, day: s.day || 1,
        notes: nmap.get(s.client_id) || 0, canSee: core().canSeeClient(u, { id: s.client_id, owner_id: s.owner_id, bok_id: s.bok_id, stage: s.stage }),
      })),
    };
  }
  const routeOr404 = (id, req, edit) => {
    const r = db.prepare('SELECT * FROM routes WHERE id=?').get(Number(id));
    if (!r) throw new HttpError(404, 'Nie znaleziono trasy');
    const mine = r.owner_id === req.user.id;
    if (!mine && !core().isAdmin(req.user) && !(r.shared && r.status === 'active' && !edit)) throw new HttpError(404, 'Nie znaleziono trasy');
    if (edit && !mine && !core().isAdmin(req.user)) throw new HttpError(403, 'To nie Twoja trasa');
    return r;
  };
  const needRoutes = (req, edit) => core().requireSection(req.user, 'routes', edit);
  function setStops(routeId, stops, req) {
    const prev = new Map(db.prepare('SELECT * FROM route_stops WHERE route_id=?').all(routeId).map((s) => [s.client_id, s]));
    // bez podanego dnia (np. stara aplikacja, asystent) przystanek zostaje w swoim dotychczasowym dniu
    const list = (Array.isArray(stops) ? stops : []).slice(0, 60).map((s, i) => ({ ...s, day: Math.min(MAX_DAYS, Math.max(1, Math.round(Number(s.day ?? prev.get(Number(s.clientId))?.day) || 1))), i }))
      .sort((a, b) => a.day - b.day || a.i - b.i); // dni po kolei, w dniu kolejność jak podana
    const seen = new Set();
    db.prepare('DELETE FROM route_stops WHERE route_id=?').run(routeId);
    const ins = db.prepare('INSERT INTO route_stops (route_id,client_id,position,visit_min,status,arrived_at,done_at,meeting_id,appt_at,is_new,day) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    list.forEach((s, i) => {
      const cid = Number(s.clientId);
      if (!cid || seen.has(cid)) return;
      seen.add(cid);
      const c = core().clientById(cid);
      if (!c || !core().canSeeClient(req.user, c)) return;
      const p = prev.get(cid);
      ins.run(routeId, cid, i + 1, Math.min(600, Math.max(5, Number(s.visitMin) || p?.visit_min || 45)), p?.status || 'todo', p?.arrived_at || null, p?.done_at || null, p?.meeting_id || null, p?.appt_at || null, s.isNew === undefined ? (p?.is_new || 0) : (s.isNew ? 1 : 0), s.day);
    });
  }

  /* ---------------- Trasy ze spotkań ---------------- */
  const TZ = process.env.CRM_TZ || 'Europe/Warsaw';
  const localParts = (ms) => { const o = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return { date: `${o.year}-${o.month}-${o.day}`, time: `${o.hour}:${o.minute}` }; };
  const syncAt = new Map();
  /**
   * Dla każdego dnia (od dziś), w którym użytkownik ma umówione spotkania z klientami, tworzy / aktualizuje trasę „🤝 Spotkania”:
   * klienci w kolejności godzin spotkań, czas wizyty = czas spotkania, wyjazd tak, by zdążyć na pierwsze.
   * Trasa w trakcie lub zakończona nie jest już zmieniana. Spotkania utworzone z trasy („🚗 Wizyta:”) są pomijane.
   */
  function syncMeetingRoutes(user, force) {
    const T = now();
    if (!force && T - (syncAt.get(user.id) || 0) < 15e3) return;
    syncAt.set(user.id, T);
    const st = core().getSetting(`route_start_${user.id}`, null) || {};
    if (st.fromMeetings === false) return;
    const today = localParts(T).date;
    const meets = db.prepare(`SELECT l.id, l.client_id, l.meeting_at, l.duration_min, l.title, c.lat, c.lng FROM lists l JOIN clients c ON c.id=l.client_id
      WHERE l.kind='meeting' AND l.owner_id=? AND l.meeting_at>=? AND l.meeting_at<? ORDER BY l.meeting_at`).all(user.id, T - 864e5, T + 60 * 864e5)
      .filter((m) => !/^🚗/.test(m.title || '') && localParts(m.meeting_at).date >= today);
    const byDay = new Map();
    meets.forEach((m) => { const d = localParts(m.meeting_at).date; if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(m); });
    const auto = db.prepare('SELECT * FROM routes WHERE owner_id=? AND from_meetings=1 AND archived=0 AND plan_date>=?').all(user.id, today);
    const days = new Set([...byDay.keys(), ...auto.map((r) => r.plan_date)]);
    const off = core().getSetting(`route_meet_off_${user.id}`, null) || {};
    const tx = db.transaction(() => {
      for (const d of days) {
        let r = auto.find((x) => x.plan_date === d);
        if (r && r.status !== 'planned') continue;
        // klienci już zaplanowani w innej (ręcznej) trasie tego dnia – nie dubluj
        const other = new Set(db.prepare('SELECT s.client_id, s.day, r.plan_date FROM route_stops s JOIN routes r ON r.id=s.route_id WHERE r.owner_id=? AND r.plan_date<=? AND r.plan_date>=? AND r.archived=0 AND r.from_meetings=0').all(user.id, d, addDays(d, -MAX_DAYS))
          .filter((x) => addDays(x.plan_date, (x.day || 1) - 1) === d).map((x) => x.client_id));
        const ms = (byDay.get(d) || []).filter((m) => !other.has(m.client_id));
        const sig = ms.map((m) => `${m.id}:${m.client_id}:${m.meeting_at}:${m.duration_min}`).join(',');
        if (r && r.meet_sig === sig) continue;
        if (!r && off[d] !== undefined && off[d] === sig) continue; // usunięta ręcznie – wróci dopiero, gdy zmienią się spotkania
        const manual = r ? db.prepare('SELECT * FROM route_stops WHERE route_id=? AND meeting_id IS NULL ORDER BY position, id').all(r.id) : [];
        if (!ms.length) { if (r && !manual.length) db.prepare('DELETE FROM routes WHERE id=?').run(r.id); else if (r) db.prepare("DELETE FROM route_stops WHERE route_id=? AND meeting_id IS NOT NULL").run(r.id); if (r) db.prepare("UPDATE routes SET meet_sig='' WHERE id=?").run(r.id); continue; }
        const start = r ? { lat: r.start_lat, lng: r.start_lng } : { lat: st.lat ?? null, lng: st.lng ?? null };
        const first = ms[0];
        // wyjazd: dojazd do pierwszego klienta + 10 min zapasu, zaokrąglony w dół do 5 min
        const leave = first.meeting_at - (legMin(start, first) + 10) * 60e3;
        const dep = localParts(Math.floor(leave / 300e3) * 300e3);
        const depart = dep.date === d ? dep.time : '00:00';
        const [dd, mm] = [d.slice(8), d.slice(5, 7)];
        if (!r) {
          const id = Number(db.prepare(`INSERT INTO routes (owner_id,title,plan_date,depart_time,start_label,start_lat,start_lng,return_to_start,from_meetings,meet_sig,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,1,1,?,?,?)`).run(user.id, `🤝 Spotkania ${dd}.${mm}`, d, depart, str(st.label || '', 300), st.lat ?? null, st.lng ?? null, sig, T, T).lastInsertRowid);
          r = { id };
        } else {
          // ręcznie ustawiony wyjazd zostaje – chyba że nowe spotkanie wymaga wcześniejszego
          const dt = r.depart_manual && r.depart_time < depart ? r.depart_time : depart;
          db.prepare('UPDATE routes SET depart_time=?, meet_sig=?, updated_at=? WHERE id=?').run(dt, sig, T, r.id);
        }
        const prev = new Map(db.prepare('SELECT * FROM route_stops WHERE route_id=? AND meeting_id IS NOT NULL').all(r.id).map((x) => [x.meeting_id, x]));
        db.prepare('DELETE FROM route_stops WHERE route_id=?').run(r.id);
        const ins = db.prepare('INSERT INTO route_stops (route_id,client_id,position,visit_min,status,arrived_at,done_at,meeting_id,appt_at,manual_at,is_new) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
        let pos = 0;
        ms.forEach((m) => { const p = prev.get(m.id); ins.run(r.id, m.client_id, ++pos, p ? p.visit_min : Math.min(600, Math.max(5, m.duration_min || 60)), p?.status || 'todo', p?.arrived_at || null, p?.done_at || null, m.id, m.meeting_at, null, p?.is_new || 0); });
        manual.forEach((x) => ins.run(r.id, x.client_id, ++pos, x.visit_min, x.status, x.arrived_at, x.done_at, null, null, x.manual_at, x.is_new || 0));
      }
    });
    tx();
    const geo = db.prepare("SELECT c.* FROM route_stops s JOIN routes r ON r.id=s.route_id JOIN clients c ON c.id=s.client_id WHERE r.owner_id=? AND r.from_meetings=1 AND c.lat IS NULL").all(user.id).filter(needsGeo).map((c) => c.id);
    if (geo.length) enqueue(geo, true);
  }

  app.get('/api/routes', auth, wrap((req, res) => {
    needRoutes(req, false); tickAll();
    try { syncMeetingRoutes(req.user, req.query.sync === '1'); } catch (e) { console.error('trasy ze spotkań:', e.message); }
    const archive = req.query.view === 'archive';
    const all = req.query.all === '1' && core().isAdmin(req.user);
    const rows = db.prepare(`SELECT * FROM routes WHERE ${all ? '1=1' : 'owner_id=?'} AND archived=? ORDER BY ${archive ? 'COALESCE(finished_at, updated_at) DESC' : "plan_date, depart_time, id"}`)
      .all(...(all ? [] : [req.user.id]), archive ? 1 : 0);
    res.json(rows.map((r) => shapeRoute(r, req.user)));
  }));
  app.get('/api/routes/live', auth, wrap((req, res) => {
    tickAll();
    const rows = db.prepare("SELECT * FROM routes WHERE status='active' AND shared=1 AND archived=0 ORDER BY started_at").all();
    res.json(rows.map((r) => {
      const s = shapeRoute(r, req.user);
      const cur = s.stops.find((x) => x.status === 'here') || null;
      const next = s.stops.find((x) => x.status === 'todo') || null;
      return {
        id: s.id, ownerId: s.ownerId, owner: s.owner, title: s.title, startedAt: s.startedAt, mine: s.mine,
        done: s.stops.filter((x) => x.status === 'done').length, total: s.stops.length,
        current: cur ? { name: cur.canSee ? cur.name : 'u klienta', city: cur.city, since: cur.arrivedAt, clientId: cur.canSee ? cur.clientId : null, isNew: cur.isNew } : null,
        next: next ? { name: next.canSee ? next.name : 'klient', city: next.city, clientId: next.canSee ? next.clientId : null, isNew: next.isNew } : null,
        stops: s.stops.map((x) => ({ name: x.canSee ? x.name : 'klient', city: x.city, status: x.status, lat: x.lat, lng: x.lng, isNew: x.isNew, clientId: x.canSee ? x.clientId : null, arrivedAt: x.arrivedAt || null, doneAt: x.doneAt || null, visitMin: x.visitMin || null, notes: x.canSee ? x.notes || 0 : 0, day: x.day || 1 })),
      };
    }));
  }));
  app.get('/api/routes/:id', auth, wrap((req, res) => {
    let r = routeOr404(req.params.id, req, false); if (autoTick(r)) r = db.prepare('SELECT * FROM routes WHERE id=?').get(r.id);
    enqueue(db.prepare('SELECT c.* FROM route_stops s JOIN clients c ON c.id=s.client_id WHERE s.route_id=? AND c.lat IS NULL').all(r.id).filter(needsGeo).map((c) => c.id), true);
    res.json(shapeRoute(r, req.user));
  }));

  app.post('/api/routes', auth, wrap((req, res) => {
    needRoutes(req, true);
    const b = req.body || {};
    const st = core().getSetting(`route_start_${req.user.id}`, null) || {};
    const t = now();
    const d = /^\d{4}-\d{2}-\d{2}$/.test(b.planDate) ? b.planDate : new Date(t + 864e5).toISOString().slice(0, 10);
    const r = db.prepare(`INSERT INTO routes (owner_id,title,plan_date,depart_time,start_label,start_lat,start_lng,return_to_start,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(req.user.id, str(b.title, 200).trim() || 'Trasa', d, /^\d{2}:\d{2}$/.test(b.departTime) ? b.departTime : (st.departTime || '08:00'),
      str(b.start?.label ?? st.label ?? '', 300), b.start?.lat ?? st.lat ?? null, b.start?.lng ?? st.lng ?? null, b.returnToStart === false ? 0 : 1, t, t);
    const id = Number(r.lastInsertRowid);
    if (Array.isArray(b.clientIds)) setStops(id, b.clientIds.map((cid) => ({ clientId: cid, visitMin: st.visitMin || 45 })), req);
    res.json(shapeRoute(db.prepare('SELECT * FROM routes WHERE id=?').get(id), req.user));
  }));

  app.patch('/api/routes/:id', auth, wrap((req, res) => {
    const r = routeOr404(req.params.id, req, true);
    const b = req.body || {};
    const sets = []; const vals = [];
    if (typeof b.title === 'string') { sets.push('title=?'); vals.push(str(b.title, 200).trim() || 'Trasa'); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(b.planDate || '')) { sets.push('plan_date=?'); vals.push(b.planDate); }
    if (/^\d{2}:\d{2}$/.test(b.departTime || '')) { sets.push('depart_time=?'); vals.push(b.departTime); if (b.departTime !== r.depart_time) sets.push('depart_manual=1'); }
    if (b.start && typeof b.start === 'object') {
      sets.push('start_label=?', 'start_lat=?', 'start_lng=?');
      vals.push(str(b.start.label, 300), Number.isFinite(Number(b.start.lat)) && b.start.lat !== null ? Number(b.start.lat) : null, Number.isFinite(Number(b.start.lng)) && b.start.lng !== null ? Number(b.start.lng) : null);
    }
    if (typeof b.returnToStart === 'boolean') { sets.push('return_to_start=?'); vals.push(b.returnToStart ? 1 : 0); }
    if (typeof b.note === 'string') { sets.push('note=?'); vals.push(str(b.note, 5000)); }
    if (typeof b.archived === 'boolean') {
      sets.push('archived=?'); vals.push(b.archived ? 1 : 0);
      if (b.archived && r.status === 'active') { sets.push("status='done'", 'finished_at=?', 'shared=0'); vals.push(now()); }
    }
    if (typeof b.shared === 'boolean' && r.status === 'active') { sets.push('shared=?'); vals.push(b.shared ? 1 : 0); }
    if (typeof b.auto === 'boolean') { sets.push('auto=?'); vals.push(b.auto ? 1 : 0); }
    if (Array.isArray(b.days)) {
      const ds = b.days.filter((x) => x && Number(x.day) >= 2 && Number(x.day) <= MAX_DAYS).slice(0, MAX_DAYS)
        .map((x) => ({ day: Math.round(Number(x.day)), depart: /^\d{2}:\d{2}$/.test(x.depart || '') ? x.depart : r.depart_time, stay: { label: str(x.stay?.label || '', 300), lat: num(x.stay?.lat), lng: num(x.stay?.lng) } }));
      sets.push('days=?'); vals.push(JSON.stringify(ds));
    }
    if (b.goAt === null) { sets.push('go_at=NULL'); }
    if (sets.some((x) => /^(plan_date|depart_time)=/.test(x)) && r.go_at) { sets.push('go_at=?'); vals.push(null); } // zmiana dnia/godziny – zaplanowany start do ponownego ustawienia
    db.transaction(() => {
      if (sets.length) db.prepare(`UPDATE routes SET ${sets.join(',')}, updated_at=? WHERE id=?`).run(...vals, now(), r.id);
      if (b.stops !== undefined) setStops(r.id, b.stops, req);
    })();
    res.json(shapeRoute(db.prepare('SELECT * FROM routes WHERE id=?').get(r.id), req.user));
  }));

  /** RUSZAM – start trasy; shared=true tylko po wyraźnej zgodzie użytkownika */
  app.post('/api/routes/:id/start', auth, wrap((req, res) => {
    const r = routeOr404(req.params.id, req, true);
    if (!db.prepare('SELECT 1 FROM route_stops WHERE route_id=?').get(r.id)) throw new HttpError(400, 'Dodaj do trasy co najmniej jednego klienta');
    // trasa na przyszły dzień: nie rusza od razu – start sam o godzinie wyjazdu (chyba że „ruszam teraz”)
    if (req.body?.now !== true && r.plan_date > todayStr()) {
      const at = localMs(r.plan_date, r.depart_time);
      db.prepare('UPDATE routes SET go_at=?, go_shared=?, updated_at=? WHERE id=?').run(at, req.body?.shared === true ? 1 : 0, now(), r.id);
      return res.json(shapeRoute(db.prepare('SELECT * FROM routes WHERE id=?').get(r.id), req.user));
    }
    // jedna aktywna trasa na osobę
    db.prepare("UPDATE routes SET status='done', archived=1, shared=0, finished_at=? WHERE owner_id=? AND status='active' AND id<>?").run(now(), r.owner_id, r.id);
    db.prepare("UPDATE routes SET status='active', archived=0, shared=?, started_at=?, go_at=NULL, updated_at=? WHERE id=?").run(req.body?.shared === true ? 1 : 0, now(), now(), r.id);
    res.json(shapeRoute(db.prepare('SELECT * FROM routes WHERE id=?').get(r.id), req.user));
  }));
  app.post('/api/routes/:id/finish', auth, wrap((req, res) => {
    const r = routeOr404(req.params.id, req, true);
    db.prepare("UPDATE routes SET status='done', archived=1, shared=0, finished_at=?, updated_at=? WHERE id=?").run(now(), now(), r.id);
    db.prepare("UPDATE route_stops SET status='done', done_at=? WHERE route_id=? AND status='here'").run(now(), r.id);
    res.json({ ok: true });
  }));
  app.post('/api/routes/:id/stops/:sid', auth, wrap((req, res) => {
    const r = routeOr404(req.params.id, req, true);
    const s = db.prepare('SELECT * FROM route_stops WHERE id=? AND route_id=?').get(Number(req.params.sid), r.id);
    if (!s) throw new HttpError(404, 'Nie znaleziono przystanku');
    const st = req.body?.status;
    if (!['todo', 'here', 'done', 'skipped'].includes(st)) throw new HttpError(400, 'Nieprawidłowy status');
    const t = now();
    if (st === 'here') db.prepare("UPDATE route_stops SET status='done', done_at=? WHERE route_id=? AND status='here' AND id<>?").run(t, r.id, s.id);
    db.prepare('UPDATE route_stops SET status=?, arrived_at=?, done_at=?, manual_at=? WHERE id=?').run(st,
      st === 'here' ? t : st === 'todo' ? null : s.arrived_at, st === 'done' || st === 'skipped' ? t : null, t, s.id);
    // ręczna zmiana: dalsze przystanki liczone od teraz (kasujemy ich znaczniki ręczne)
    db.prepare('UPDATE route_stops SET manual_at=NULL WHERE route_id=? AND position>? AND status=\'todo\'').run(r.id, s.position);
    db.prepare('UPDATE routes SET updated_at=? WHERE id=?').run(t, r.id);
    res.json(shapeRoute(db.prepare('SELECT * FROM routes WHERE id=?').get(r.id), req.user));
  }));
  /** Zaplanuj ponownie (kopia trasy z archiwum lub zaplanowanej) */
  app.post('/api/routes/:id/duplicate', auth, wrap((req, res) => {
    const r = routeOr404(req.params.id, req, true);
    const t = now();
    const d = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.planDate || '') ? req.body.planDate : new Date(t + 864e5).toISOString().slice(0, 10);
    const n = db.prepare(`INSERT INTO routes (owner_id,title,plan_date,depart_time,start_label,start_lat,start_lng,return_to_start,note,days,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(req.user.id, r.title, d, r.depart_time, r.start_label, r.start_lat, r.start_lng, r.return_to_start, r.note, r.days || '[]', t, t);
    const id = Number(n.lastInsertRowid);
    db.prepare('INSERT INTO route_stops (route_id,client_id,position,visit_min,day) SELECT ?, client_id, position, visit_min, day FROM route_stops WHERE route_id=?').run(id, r.id);
    res.json(shapeRoute(db.prepare('SELECT * FROM routes WHERE id=?').get(id), req.user));
  }));
  app.delete('/api/routes/:id', auth, wrap((req, res) => {
    const r = routeOr404(req.params.id, req, true);
    db.prepare('DELETE FROM routes WHERE id=?').run(r.id);
    if (r.from_meetings && r.status === 'planned') { // usunięta trasa ze spotkań nie wraca (do zmiany spotkań tego dnia)
      const off = core().getSetting(`route_meet_off_${r.owner_id}`, null) || {};
      off[r.plan_date] = r.meet_sig; core().setSetting(`route_meet_off_${r.owner_id}`, off);
    }
    res.json({ ok: true });
  }));
  /** Panel centralny: dopisuje do kolejki klientów bez położenia na mapie */
  return {
    geoMissing() {
      const rows = db.prepare("SELECT id, address, postal, city, country, geo_q, geo_manual FROM clients WHERE geo_manual=0 AND (city<>'' OR address<>'')").all();
      enqueue(rows.filter(needsGeo).map((c) => c.id));
    },
  };
};
