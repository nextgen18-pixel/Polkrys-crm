'use strict';
/**
 * Usługi zewnętrzne:
 *  - GUS (BIR 1.1, klucz GUS_KEY) + biała lista VAT Ministerstwa Finansów (bez klucza): dane firmy po NIP,
 *  - Google Places (GOOGLE_PLACES_KEY): firmy z okolicy na mapie tras → „Dodaj jako potencjalnego klienta”,
 *  - SMS przez SMSAPI.pl (SMSAPI_TOKEN): wysyłka z karty klienta, odpowiedzi klientów wracają przez callback.
 * Klucze tylko w .env na serwerze. Bez klucza dana funkcja jest ukryta (GUS działa wtedy przez białą listę MF).
 */
const express = require('express');
const crypto = require('crypto');

module.exports = function integrations({ app, db, auth, wrap, HttpError, now, notifyUser, getCore }) {
  const env = (k, d = '') => String(process.env[k] || d).trim();
  const core = () => getCore();
  const str = (v, max) => String(v ?? '').slice(0, max);

  /* ============================== NIP: GUS + biała lista MF ============================== */
  db.exec("CREATE TABLE IF NOT EXISTS gus_cache (nip TEXT PRIMARY KEY, json TEXT NOT NULL, at INTEGER NOT NULL)");
  const nipOk = (n) => {
    if (!/^\d{10}$/.test(n)) return false;
    const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
    const s = w.reduce((a, x, i) => a + x * Number(n[i]), 0) % 11;
    return s !== 10 && s === Number(n[9]);
  };
  const xmlVal = (xml, tag) => { const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`)); return m ? m[1].trim() : ''; };
  const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#xD;/gi, '').replace(/&amp;/g, '&');
  const titleCase = (s) => String(s || '').toLowerCase().replace(/(^|[\s\-(.])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

  const GUS_URL = () => env('GUS_URL', env('GUS_KEY') === 'abcde12345abcde12345'
    ? 'https://wyszukiwarkaregontest.stat.gov.pl/wsBIR/UslugaBIRzewnPubl.svc' : 'https://wyszukiwarkaregon.stat.gov.pl/wsBIR/UslugaBIRzewnPubl.svc');
  const NS = 'http://CIS/BIR/PUBL/2014/07';
  async function gusCall(action, body, sid) {
    const url = GUS_URL();
    const env1 = `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="${NS}" xmlns:dat="${NS}/DataContract">
<soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing"><wsa:To>${url}</wsa:To><wsa:Action>${NS}/IUslugaBIRzewnPubl/${action}</wsa:Action></soap:Header>
<soap:Body>${body}</soap:Body></soap:Envelope>`;
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/soap+xml; charset=utf-8', ...(sid ? { sid } : {}) }, body: env1, signal: AbortSignal.timeout(15000) });
    const t = await r.text();
    if (!r.ok) throw new Error(`GUS ${r.status}`);
    return t;
  }
  let gusSid = null; let gusSidAt = 0;
  async function gusLookup(nip) {
    const key = env('GUS_KEY'); if (!key) return null;
    if (!gusSid || Date.now() - gusSidAt > 50 * 60e3) {
      gusSid = xmlVal(await gusCall('Zaloguj', `<ns:Zaloguj><ns:pKluczUzytkownika>${key}</ns:pKluczUzytkownika></ns:Zaloguj>`), 'ZalogujResult');
      gusSidAt = Date.now();
      if (!gusSid) throw new Error('GUS: zły klucz (GUS_KEY)');
    }
    const raw = await gusCall('DaneSzukajPodmioty', `<ns:DaneSzukajPodmioty><ns:pParametryWyszukiwania><dat:Nip>${nip}</dat:Nip></ns:pParametryWyszukiwania></ns:DaneSzukajPodmioty>`, gusSid);
    const inner = unesc(xmlVal(raw, 'DaneSzukajPodmiotyResult'));
    if (!inner || !/<dane>/.test(inner) || /<ErrorCode>/.test(inner)) { if (!inner) gusSid = null; return null; }
    const d = inner.match(/<dane>([\s\S]*?)<\/dane>/)[1];
    const v = (t) => xmlVal(d, t);
    const street = [v('Ulica'), [v('NrNieruchomosci'), v('NrLokalu')].filter(Boolean).join('/')].filter(Boolean).join(' ');
    return {
      source: 'GUS', nip, regon: v('Regon'), name: v('Nazwa'), street: street || (v('Miejscowosc') && v('NrNieruchomosci') ? `${v('Miejscowosc')} ${v('NrNieruchomosci')}` : ''),
      postal: v('KodPocztowy'), city: v('Miejscowosc') || v('MiejscowoscPoczty'), voivodeship: v('Wojewodztwo').toLowerCase(),
      ended: v('DataZakonczeniaDzialalnosci') || '',
    };
  }
  async function mfLookup(nip) {
    const day = new Date().toISOString().slice(0, 10);
    const r = await fetch(`${env('MF_URL', 'https://wl-api.mf.gov.pl')}/api/search/nip/${nip}?date=${day}`, { signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    const s = j?.result?.subject;
    if (!s) return null;
    const addr = s.workingAddress || s.residenceAddress || '';
    const m = addr.match(/^(.*?),\s*(\d{2}-\d{3})\s+(.+)$/);
    return {
      source: 'Biała lista VAT', nip, regon: s.regon || '', krs: s.krs || '', name: s.name || '',
      street: m ? titleCase(m[1]).replace(/^Ul\. /, 'ul. ').replace(/^Al\. /, 'al. ') : titleCase(addr), postal: m ? m[2] : '', city: m ? titleCase(m[3]) : '',
      vat: s.statusVat || '', accounts: (s.accountNumbers || []).slice(0, 5),
    };
  }
  app.get('/api/nip/:nip', auth, wrap(async (req, res) => {
    const nip = String(req.params.nip).replace(/\D/g, '');
    if (!nipOk(nip)) throw new HttpError(400, 'Nieprawidłowy NIP (sprawdź cyfry)');
    const c = db.prepare('SELECT json, at FROM gus_cache WHERE nip=?').get(nip);
    if (c && Date.now() - c.at < 7 * 864e5 && !req.query.fresh) return res.json(JSON.parse(c.json));
    let gus = null; let mf = null; const errs = [];
    await Promise.all([
      gusLookup(nip).then((x) => { gus = x; }).catch((e) => { gusSid = null; errs.push(e.message); }),
      mfLookup(nip).then((x) => { mf = x; }).catch((e) => errs.push('MF: ' + e.message)),
    ]);
    const base = gus || mf;
    if (!base) throw new HttpError(404, errs.length ? `Nie udało się pobrać danych (${errs.join('; ')})` : 'Nie znaleziono firmy o tym NIP');
    const out = { ...base, vat: mf?.vat || '', accounts: mf?.accounts || [], krs: mf?.krs || '', sources: [gus && 'GUS', mf && 'biała lista VAT'].filter(Boolean) };
    if (!out.voivodeship && (out.postal || out.city)) out.voivodeship = core().regions?.locate?.({ postal: out.postal, city: out.city, country: 'PL' })?.voiv || '';
    db.prepare('INSERT INTO gus_cache (nip,json,at) VALUES (?,?,?) ON CONFLICT(nip) DO UPDATE SET json=excluded.json, at=excluded.at').run(nip, JSON.stringify(out), Date.now());
    res.json(out);
  }));

  /* ============================== Google Places ============================== */
  const PLACES_URL = () => env('PLACES_URL', 'https://places.googleapis.com');
  const comp = (p, type) => (p.addressComponents || []).find((c) => (c.types || []).includes(type))?.longText || '';
  app.post('/api/places/search', auth, wrap(async (req, res) => {
    const key = env('GOOGLE_PLACES_KEY');
    if (!key) throw new HttpError(400, 'Wyszukiwanie firm z Google nie jest włączone (brak GOOGLE_PLACES_KEY w .env)');
    const b = req.body || {};
    const q = str(b.q, 120).trim(); if (!q) throw new HttpError(400, 'Wpisz, czego szukać, np. piekarnia');
    const box = b.box || {};
    const nums = [box.south, box.west, box.north, box.east].map(Number);
    if (nums.some((x) => !Number.isFinite(x))) throw new HttpError(400, 'Brak obszaru mapy');
    const body = {
      textQuery: q, languageCode: 'pl', regionCode: 'PL', pageSize: 20,
      locationRestriction: { rectangle: { low: { latitude: nums[0], longitude: nums[1] }, high: { latitude: nums[2], longitude: nums[3] } } },
      ...(b.pageToken ? { pageToken: str(b.pageToken, 500) } : {}),
    };
    const r = await fetch(`${PLACES_URL()}/v1/places:searchText`, {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.addressComponents,places.location,places.nationalPhoneNumber,places.websiteUri,places.primaryTypeDisplayName,places.businessStatus,places.googleMapsUri,nextPageToken' },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new HttpError(502, `Google: ${j?.error?.message || r.status}`);
    // klienci już zapisani w CRM (po nazwie + bliskości) – żeby nie dublować
    const mine = db.prepare('SELECT id, name, lat, lng FROM clients WHERE lat IS NOT NULL').all();
    const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, ' ').trim();
    const places = (j.places || []).filter((p) => p.businessStatus !== 'CLOSED_PERMANENTLY' && p.location).map((p) => {
      const lat = p.location.latitude; const lng = p.location.longitude;
      const nm = p.displayName?.text || '';
      const hit = mine.find((c) => Math.abs(c.lat - lat) < 0.003 && Math.abs(c.lng - lng) < 0.005 && (fold(c.name).includes(fold(nm).split(' ')[0]) || fold(nm).includes(fold(c.name).split(' ')[0])));
      const street = [comp(p, 'route'), comp(p, 'street_number')].filter(Boolean).join(' ');
      return {
        id: p.id, name: nm, address: p.formattedAddress || '', street, postal: comp(p, 'postal_code'), city: comp(p, 'locality') || comp(p, 'postal_town'),
        voivodeship: comp(p, 'administrative_area_level_1').replace(/^województwo\s+/i, '').toLowerCase(),
        lat, lng, phone: p.nationalPhoneNumber || '', website: p.websiteUri || '', type: p.primaryTypeDisplayName?.text || '', url: p.googleMapsUri || '',
        clientId: hit?.id || null,
      };
    });
    res.json({ places, nextPageToken: j.nextPageToken || null });
  }));
  /** dodanie firmy z Google jako potencjalnego klienta (z położeniem z Google – bez ponownego szukania adresu) */
  app.post('/api/places/add', auth, wrap(async (req, res) => {
    const u = req.user; const b = req.body || {};
    core().requireSection(u, 'leads', true);
    const name = str(b.name, 200).trim(); if (!name) throw new HttpError(400, 'Brak nazwy');
    const lat = Number(b.lat); const lng = Number(b.lng);
    const t = now();
    const id = Number(db.prepare("INSERT INTO clients (owner_id,name,note,stage,created_at,updated_at) VALUES (?,?,'','lead',?,?)").run(u.id, name, t, t).lastInsertRowid);
    db.prepare(`UPDATE clients SET address=?, postal=?, city=?, voivodeship=?, phone=?, website=?, country='PL' WHERE id=?`)
      .run(str(b.street, 300), str(b.postal, 20), str(b.city, 100), str(b.voivodeship, 60), str(b.phone, 40).replace(/^\+48\s*/, ''), str(b.website, 300), id);
    if (Number.isFinite(lat) && Number.isFinite(lng)) db.prepare('UPDATE clients SET lat=?, lng=?, geo_manual=1 WHERE id=?').run(lat, lng, id);
    if (core().roleOf(u) === 'bok') db.prepare('UPDATE clients SET bok_id=? WHERE id=?').run(u.id, id);
    const note = `📍 Dodano z Google Maps${b.type ? ` (${str(b.type, 80)})` : ''}${b.url ? `\n${str(b.url, 300)}` : ''}`;
    db.prepare("INSERT INTO client_notes (client_id,author_id,body,kind,created_at,updated_at) VALUES (?,?,?,'main',?,?)").run(id, u.id, note, t, t);
    res.json({ id });
  }));

  /* ============================== SMS (SMSAPI.pl) ============================== */
  db.exec(`CREATE TABLE IF NOT EXISTS sms_messages (id INTEGER PRIMARY KEY, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL, user_id INTEGER,
    dir TEXT NOT NULL, phone TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT '', ext_id TEXT NOT NULL DEFAULT '', parts INTEGER NOT NULL DEFAULT 1,
    price REAL, created_at INTEGER NOT NULL)`);
  db.exec('CREATE INDEX IF NOT EXISTS sms_phone ON sms_messages(phone, created_at)');
  const SMS_URL = () => env('SMSAPI_URL', 'https://api.smsapi.pl');
  /** numer do porównań: ostatnie 9 cyfr (PL) albo pełny numer z kierunkowym */
  const phoneKey = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 9 ? d.slice(-9) : d; };
  const fullPhone = (cc, p) => {
    let d = String(p || '').replace(/[^\d+]/g, '');
    if (d.startsWith('+')) return d.slice(1);
    if (d.startsWith('00')) return d.slice(2);
    const c = String(cc || '+48').replace(/\D/g, '') || '48';
    return d.length > 9 && d.startsWith(c) ? d : c + d;
  };
  const twoWay = () => /^2way$/i.test(env('SMS_FROM')) || /^\+?\d{9,15}$/.test(env('SMS_FROM'));
  app.get('/api/integrations', auth, (req, res) => res.json({
    gus: true, gusFull: !!env('GUS_KEY'), places: !!env('GOOGLE_PLACES_KEY'), sms: !!env('SMSAPI_TOKEN'), smsReplies: !!env('SMSAPI_TOKEN') && twoWay(),
    smsFrom: env('SMSAPI_TOKEN') ? (env('SMS_FROM') || 'SMSAPI') : '',
  }));
  /** numery klienta: główny + osoby kontaktowe */
  function clientPhones(c) {
    const out = [];
    if (c.phone) out.push({ label: 'Telefon firmy', phone: fullPhone(c.phone_cc, c.phone) });
    let cts = []; try { cts = JSON.parse(c.contacts || '[]'); } catch { cts = []; }
    cts.forEach((x) => { if (x.phone) out.push({ label: x.name || 'Kontakt', phone: fullPhone(c.phone_cc, x.phone) }); });
    return out.filter((x, i, a) => x.phone.length >= 9 && a.findIndex((y) => y.phone === x.phone) === i);
  }
  app.get('/api/clients/:id/sms', auth, wrap((req, res) => {
    const c = core().guardClient(req.user, core().clientById(req.params.id), false);
    const users = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
    const rows = db.prepare('SELECT * FROM sms_messages WHERE client_id=? ORDER BY id DESC LIMIT 100').all(c.id)
      .map((m) => ({ id: m.id, dir: m.dir, phone: m.phone, body: m.body, status: m.status, parts: m.parts, at: m.created_at, by: users.get(m.user_id) || '' }));
    res.json({ phones: clientPhones(c), messages: rows });
  }));
  app.post('/api/clients/:id/sms', auth, wrap(async (req, res) => {
    const token = env('SMSAPI_TOKEN'); if (!token) throw new HttpError(400, 'SMS-y nie są włączone (brak SMSAPI_TOKEN w .env)');
    const u = req.user;
    const c = core().guardClient(u, core().clientById(req.params.id), false);
    const body = str(req.body?.body, 918).trim(); if (!body) throw new HttpError(400, 'Wpisz treść SMS-a');
    const to = fullPhone(c.phone_cc, req.body?.phone);
    if (!clientPhones(c).some((p) => p.phone === to)) throw new HttpError(400, 'Ten numer nie należy do klienta');
    // limit: 30 SMS-ów na osobę na godzinę (ochrona przed pomyłką)
    if (db.prepare("SELECT COUNT(*) n FROM sms_messages WHERE user_id=? AND dir='out' AND created_at>?").get(u.id, now() - 3600e3).n >= 30) throw new HttpError(429, 'Limit 30 SMS-ów na godzinę');
    const params = new URLSearchParams({ to, message: body, format: 'json', encoding: 'utf-8', ...(env('SMS_FROM') ? { from: env('SMS_FROM') } : {}), ...(env('SMS_NORMALIZE') === '1' ? { normalize: '1' } : {}) });
    const r = await fetch(`${SMS_URL()}/sms.do`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: params, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new HttpError(502, `SMSAPI: ${j.message || j.error || r.status}`);
    const item = (j.list || [])[0] || {};
    const t = now();
    db.prepare("INSERT INTO sms_messages (client_id,user_id,dir,phone,body,status,ext_id,parts,price,created_at) VALUES (?,?,'out',?,?,?,?,?,?,?)")
      .run(c.id, u.id, to, body, item.status || 'QUEUE', String(item.id || ''), Number(item.parts) || 1, Number(item.points) || null, t);
    db.prepare("INSERT INTO client_notes (client_id,author_id,body,kind,created_at,updated_at) VALUES (?,?,?,'main',?,?)").run(c.id, u.id, `📱 SMS do +${to}:\n${body}`, t, t);
    db.prepare('UPDATE clients SET updated_at=? WHERE id=?').run(t, c.id);
    res.json({ ok: true, parts: Number(item.parts) || 1 });
  }));
  /** Odpowiedź klienta (SMSAPI → „Odbiór SMS-ów” → callback). Adres: /api/sms/in/<SMS_CALLBACK_SECRET> */
  const smsIn = wrap(async (req, res) => {
    const secret = env('SMS_CALLBACK_SECRET');
    const given = String(req.params.secret || '');
    if (!secret || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return res.status(403).send('ERR');
    const p = { ...req.query, ...(req.body || {}) };
    const from = String(p.sms_from || p.from || '').replace(/\D/g, '');
    const text = str(p.sms_text || p.text || p.message, 2000).trim();
    if (!from || !text) return res.send('OK');
    const key = phoneKey(from);
    const t = now();
    // klient: ostatni SMS wysłany na ten numer, a gdy go brak – klient z takim numerem w danych
    const last = db.prepare("SELECT client_id, user_id FROM sms_messages WHERE dir='out' AND substr(phone,-9)=? ORDER BY id DESC LIMIT 1").get(key);
    let client = last?.client_id ? core().clientById(last.client_id) : null;
    if (!client) client = db.prepare('SELECT * FROM clients').all().find((c) => phoneKey(c.phone) === key || (() => { try { return JSON.parse(c.contacts || '[]').some((x) => phoneKey(x.phone) === key); } catch { return false; } })()) || null;
    db.prepare("INSERT INTO sms_messages (client_id,user_id,dir,phone,body,status,ext_id,created_at) VALUES (?,?,'in',?,?,'RECEIVED',?,?)")
      .run(client?.id || null, null, from, text, str(p.MsgId || p.msg_id || '', 80), t);
    const to = last?.user_id || client?.owner_id;
    if (client) {
      db.prepare("INSERT INTO client_notes (client_id,author_id,body,kind,created_at,updated_at) VALUES (?,?,?,'main',?,?)").run(client.id, null, `📩 Odpowiedź SMS od +${from}:\n${text}`, t, t);
      db.prepare('UPDATE clients SET updated_at=? WHERE id=?').run(t, client.id);
    }
    const admins = to ? [to] : db.prepare("SELECT id FROM users WHERE is_admin=1 AND status='active'").all().map((x) => x.id);
    admins.forEach((uid) => notifyUser(uid, { title: `📩 SMS od ${client ? client.name : '+' + from}`, body: text.slice(0, 160), url: client ? `/?client=${client.id}` : '/', tag: `sms-in-${t}` }).catch(() => {}));
    res.send('OK');
  });
  app.get('/api/sms/in/:secret', smsIn);
  app.post('/api/sms/in/:secret', express.urlencoded({ extended: false }), smsIn);

  return { nipOk };
};
