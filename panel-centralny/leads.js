'use strict';
/**
 * Nowi potencjalni klienci – narzędzia asystenta AI (panel centralny).
 *
 *  1. Nowe firmy
 *     - KRS (spółki): bezpłatne API Ministerstwa Sprawiedliwości, bez klucza. Panel codziennie pobiera Biuletyn KRS
 *       (lista podmiotów ze zmianami danego dnia), wybiera nowo zarejestrowane i zapisuje ich odpisy w tabeli lead_krs.
 *     - CEIDG (jednoosobowe działalności – większość pizzerii, piekarni, cukierni): API Hurtowni Danych CEIDG,
 *       bezpłatne, wymaga tokenu (CEIDG_TOKEN w .env). Bez tokenu to źródło jest wyłączone.
 *  2. Przetargi na opakowania
 *     - BZP (e-Zamówienia, zamówienia krajowe): panel codziennie pobiera ogłoszenia o zamówieniu do tabeli lead_bzp.
 *     - TED (UE, zamówienia powyżej progów unijnych): wyszukiwanie na żądanie, bez klucza.
 *  3. Google Maps (Places API – Text Search): tylko gdy jest GOOGLE_MAPS_API_KEY. Płatne powyżej darmowego limitu,
 *     dlatego panel liczy zapytania w miesiącu i nie przekracza GOOGLE_MAPS_MONTHLY_LIMIT.
 *  4. Akcja add_leads: dodaje wybrane firmy do „Moich klientów” w panelu (po zatwierdzeniu przez dyrektora).
 *
 *  Do zewnętrznych usług wysyłane są tylko kryteria wyszukiwania (branża, województwo, daty) – nigdy dane klientów z CRM.
 */
const UA = { 'User-Agent': 'panel-centralny/1.3 (leady)', Accept: 'application/json' };
const KRS_API = 'https://api-krs.ms.gov.pl/api/krs';
const BZP_API = 'https://ezamowienia.gov.pl/mo-board/api/v1/notice';
const TED_API = 'https://api.ted.europa.eu/v3/notices/search';
const CEIDG_API = 'https://dane.biznes.gov.pl/api/ceidg/v3';
const PLACES_API = 'https://places.googleapis.com/v1/places:searchText';

/* województwa: nazwa (bez polskich znaków) ↔ kod NUTS z BZP (PLxx) */
const VOIV = {
  'dolnoslaskie': 'PL02', 'kujawsko-pomorskie': 'PL04', 'lubelskie': 'PL06', 'lubuskie': 'PL08', 'lodzkie': 'PL10', 'malopolskie': 'PL12',
  'mazowieckie': 'PL14', 'opolskie': 'PL16', 'podkarpackie': 'PL18', 'podlaskie': 'PL20', 'pomorskie': 'PL22', 'slaskie': 'PL24',
  'swietokrzyskie': 'PL26', 'warminsko-mazurskie': 'PL28', 'wielkopolskie': 'PL30', 'zachodniopomorskie': 'PL32',
};
const VOIV_PL = {
  'dolnoslaskie': 'dolnośląskie', 'kujawsko-pomorskie': 'kujawsko-pomorskie', 'lubelskie': 'lubelskie', 'lubuskie': 'lubuskie', 'lodzkie': 'łódzkie',
  'malopolskie': 'małopolskie', 'mazowieckie': 'mazowieckie', 'opolskie': 'opolskie', 'podkarpackie': 'podkarpackie', 'podlaskie': 'podlaskie',
  'pomorskie': 'pomorskie', 'slaskie': 'śląskie', 'swietokrzyskie': 'świętokrzyskie', 'warminsko-mazurskie': 'warmińsko-mazurskie',
  'wielkopolskie': 'wielkopolskie', 'zachodniopomorskie': 'zachodniopomorskie',
};
const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').trim();
const voivKey = (s) => { const k = plain(s).replace(/^wojewodztwo\s+/, '').replace(/\s+/g, '-'); return VOIV[k] ? k : null; };
const NUTS_V = Object.fromEntries(Object.entries(VOIV).map(([k, v]) => [v, k]));

/* branże: prefiksy PKD (działają dla PKD 2007 i PKD 2025 – działy i klasy są w większości wspólne) i dokładne kody dla CEIDG */
const INDUSTRY = {
  gastronomia: { label: 'gastronomia (restauracje, pizzerie, bary, food trucki, catering)', pkd: ['56'], ceidg: ['5610A', '5610B', '5621Z', '5629Z', '5630Z', '5611Z', '5612Z', '5622Z'] },
  piekarnie_cukiernie: { label: 'piekarnie, cukiernie, ciastkarnie, lodziarnie', pkd: ['10.71', '10.72', '10.52', '47.24'], ceidg: ['1071Z', '1072Z', '1052Z', '4724Z'] },
  produkcja_zywnosci: { label: 'produkcja żywności i napojów', pkd: ['10', '11'], ceidg: [] },
  handel_spozywczy: { label: 'sklepy i hurt spożywczy', pkd: ['47.11', '47.2', '46.3'], ceidg: ['4711Z', '4721Z', '4722Z', '4723Z', '4729Z', '4631Z', '4632Z', '4633Z', '4636Z', '4638Z', '4639Z'] },
  handel_internetowy: { label: 'sprzedaż wysyłkowa / internetowa', pkd: ['47.91', '47.9'], ceidg: ['4791Z'] },
  opakowania: { label: 'producenci i hurtownie opakowań (konkurencja / pośrednicy)', pkd: ['17.21', '22.22', '46.76', '46.49'], ceidg: ['1721Z', '2222Z'] },
  logistyka: { label: 'magazyny, kurierzy, przeprowadzki', pkd: ['52.1', '53.2', '49.42'], ceidg: ['5210B', '5320Z', '4942Z'] },
};

/* przetargi: domyślne kody CPV i słowa kluczowe dla opakowań */
const TENDER_CAT = {
  opakowania: { label: 'opakowania: kartony, pudełka, pojemniki, worki i torby, folie',
    cpv: ['44617', '44618', '44619', '18930', '19520', '19640'], ted: ['44617000', '44618000', '44619000', '18930000', '19520000', '19640000'],
    kw: /opakowa|karton|pudeł|pudł|tektur|torb[yek]* (papier|foliow|reklam|na zakupy)|work(i|ów) (foliow|papier|na odpady|na śmieci)|reklamówk|foli[iaę] (stretch|spożywcz|opakow)|papier(u)? pakow/i },
  jednorazowe: { label: 'jednorazowe artykuły gastronomiczne: naczynia, kubki, sztućce, tacki, pojemniki na żywność',
    cpv: ['392221'], ted: ['39222100'],
    kw: /(naczy[nń]|artykuł[óy]w?|sztućc[eóy]w?|kubk[ióy]w?|talerz[yy]?) jednoraz|jednorazow\S* (naczy|sztuć|kubk|talerz|opakow|pojemnik|tack)|pojemnik(i|ów)? (jednoraz|spożywcz|na żywność)/i },
  chemia: { label: 'chemia: środki czystości, detergenty, środki dezynfekcyjne',
    cpv: ['3983', '39811', '39812', '24455', '336316'], ted: ['39830000', '39811000', '39812000', '24455000', '33631600'],
    kw: /środk\S* (czystości|czyszcz|myj|dezynf|piorąc)|chemi\S* (gospodarcz|profesjonaln|do sprzątania)|detergent|płyn\S* do (mycia|naczyń|podłóg|szyb|zmywar)|preparat\S* (myj|czyszcz|dezynf|do mycia)|artykuł\S* (czystości|chemiczn)/i },
  higiena: { label: 'higiena: papier toaletowy, ręczniki papierowe, czyściwo, serwetki, rękawice jednorazowe, mydło',
    cpv: ['33760', '33770', '18424', '33711'], ted: ['33760000', '33770000', '18424000', '33711900'],
    kw: /papier\S* toaletow|ręcznik\S* (papierow|jednoraz)|czyściw|serwet|chusteczk|artykuł\S* (higieniczn|sanitarn)|rękawic\S* (jednoraz|nitryl|foliow)|mydł/i },
};
const KW_NOT = /odpad|leczni|farmac|lek[uió]w?\b|laborator|budow|architektur/i;

module.exports = function leads({ db, now, str, HttpError, fmt, getStore, setStore, getSnap }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lead_krs (krs TEXT PRIMARY KEY, day TEXT NOT NULL, reg_date TEXT, name TEXT NOT NULL, form TEXT, nip TEXT, regon TEXT,
      voiv TEXT, city TEXT, address TEXT, pkd TEXT, pkd_desc TEXT, pkd_other TEXT, www TEXT, email TEXT, fetched_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_lead_krs_day ON lead_krs(day);
    CREATE TABLE IF NOT EXISTS lead_bzp (id TEXT PRIMARY KEY, day TEXT NOT NULL, bzp TEXT, title TEXT, cpv TEXT, deadline TEXT, org TEXT, org_city TEXT,
      province TEXT, org_nip TEXT, order_type TEXT, below_eu INTEGER);
    CREATE INDEX IF NOT EXISTS idx_lead_bzp_day ON lead_bzp(day);
    CREATE TABLE IF NOT EXISTS lead_days (src TEXT NOT NULL, day TEXT NOT NULL, max_krs INTEGER, n INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL,
      PRIMARY KEY (src, day));
    CREATE TABLE IF NOT EXISTS lead_places (place_id TEXT PRIMARY KEY, name TEXT, address TEXT, type TEXT, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, query TEXT);
    CREATE TABLE IF NOT EXISTS lead_usage (month TEXT NOT NULL, sku TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (month, sku));
  `);

  const today = () => fmt(now()).slice(0, 10);
  const addDays = (d, n) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(String(d || ''));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function getJson(url, opts = {}, tries = 3) {
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(url, { ...opts, headers: { ...UA, ...(opts.headers || {}) }, signal: AbortSignal.timeout(opts.timeout || 60000) });
        if (r.status === 404) return null;
        if (r.status === 429 || r.status >= 500) throw Object.assign(new Error(`HTTP ${r.status}`), { retry: true });
        const t = await r.text();
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${t.slice(0, 300)}`);
        return t ? JSON.parse(t) : null;
      } catch (e) {
        if (i >= tries - 1 || (e.retry === undefined && !/timeout|fetch failed|aborted|ECONN/i.test(e.message))) throw e;
        await sleep(1500 * (i + 1));
      }
    }
  }
  const dayRow = (src, d) => db.prepare('SELECT * FROM lead_days WHERE src=? AND day=?').get(src, d);
  const markDay = (src, d, o) => db.prepare(`INSERT INTO lead_days (src,day,max_krs,n,done,at) VALUES (@src,@day,@max,@n,@done,@at)
    ON CONFLICT(src,day) DO UPDATE SET max_krs=excluded.max_krs, n=excluded.n, done=excluded.done, at=excluded.at`).run({ src, day: d, max: o.max ?? null, n: o.n || 0, done: o.done ? 1 : 0, at: now() });

  /* ======================= KRS: codzienna synchronizacja nowych spółek ======================= */
  const biuletyn = async (d) => [...new Set((await getJson(`${KRS_API}/Biuletyn/${d}`) || []).map(Number).filter(Boolean))];
  async function prevMax(d) {
    for (let i = 1; i <= 7; i++) {
      const p = addDays(d, -i); const r = dayRow('krs', p);
      if (r?.max_krs) return r.max_krs;
      const nums = await biuletyn(p);
      if (nums.length) { const m = Math.max(...nums); markDay('krs', p, { max: m, n: r?.n || 0, done: r?.done }); return m; }
    }
    return null;
  }
  function saveOdpis(nr, d, j) {
    const o = j?.odpis; if (!o?.dane?.dzial1) return false;
    const d1 = o.dane.dzial1; const pod = d1.danePodmiotu || {}; const sa = d1.siedzibaIAdres || {}; const ad = sa.adres || {};
    const pz = o.dane.dzial3?.przedmiotDzialalnosci || {};
    const main = (pz.przedmiotPrzewazajacejDzialalnosci || [])[0] || {};
    const code = (x) => [x.kodDzial, x.kodKlasa, x.kodPodklasa].filter(Boolean).join('.');
    const other = (pz.przedmiotPozostalejDzialalnosci || []).map(code).filter(Boolean);
    db.prepare(`INSERT OR REPLACE INTO lead_krs (krs,day,reg_date,name,form,nip,regon,voiv,city,address,pkd,pkd_desc,pkd_other,www,email,fetched_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(nr, d, o.naglowekA?.dataRejestracjiWKRS || '', pod.nazwa || '', pod.formaPrawna || '', pod.identyfikatory?.nip || '',
      pod.identyfikatory?.regon || '', plain(sa.siedziba?.wojewodztwo), sa.siedziba?.miejscowosc || ad.miejscowosc || '',
      [ad.ulica, [ad.nrDomu, ad.nrLokalu].filter(Boolean).join('/'), ad.kodPocztowy, ad.miejscowosc].filter(Boolean).join(' '),
      code(main), main.opis || '', other.join(' '), sa.adresStronyInternetowej || '', sa.adresPocztyElektronicznej || '', now());
    return true;
  }
  async function syncKrsDay(d, deadline) {
    const nums = await biuletyn(d);
    if (!nums.length) { markDay('krs', d, { n: 0, done: d < today() }); return; }
    const max = Math.max(...nums); const pm = await prevMax(d);
    const cand = nums.filter((n) => (pm ? n > pm : n > max - 400)).sort((a, b) => a - b)
      .filter((n) => !db.prepare('SELECT 1 FROM lead_krs WHERE krs=?').get(String(n).padStart(10, '0')));
    let i = 0;
    const worker = async () => {
      while (i < cand.length && Date.now() < deadline) {
        const nr = String(cand[i++]).padStart(10, '0');
        try { saveOdpis(nr, d, await getJson(`${KRS_API}/OdpisAktualny/${nr}?rejestr=P&format=json`)); } catch (e) { console.error('KRS', nr, e.message); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    const complete = i >= cand.length && Date.now() < deadline;
    markDay('krs', d, { max, n: db.prepare('SELECT COUNT(*) n FROM lead_krs WHERE day=?').get(d).n, done: complete && d < today() });
  }

  /* ======================= BZP: codzienna synchronizacja ogłoszeń o zamówieniu ======================= */
  async function syncBzpDay(d, deadline) {
    let after = ''; let n = 0;
    const ins = db.prepare(`INSERT OR REPLACE INTO lead_bzp (id,day,bzp,title,cpv,deadline,org,org_city,province,org_nip,order_type,below_eu) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (let page = 0; page < 20 && Date.now() < deadline; page++) {
      const a = await getJson(`${BZP_API}?NoticeType=ContractNotice&PublicationDateFrom=${d}&PublicationDateTo=${d}&PageSize=500${after ? `&SearchAfter=${after}` : ''}`, { timeout: 120000 });
      if (!Array.isArray(a) || !a.length) { markDay('bzp', d, { n, done: d < today() }); return; }
      db.transaction(() => { for (const x of a) ins.run(x.objectId, d, x.bzpNumber || '', x.orderObject || '', x.cpvCode || '', x.submittingOffersDate || '', x.organizationName || '',
        x.organizationCity || '', x.organizationProvince || '', x.organizationNationalId || '', x.orderType || '', x.isTenderAmountBelowEU ? 1 : 0); })();
      n += a.length; after = a[a.length - 1].objectId;
      if (a.length < 500) { markDay('bzp', d, { n, done: d < today() }); return; }
      await sleep(800);
    }
    markDay('bzp', d, { n, done: false });
  }

  /* ======================= synchronizacja w tle ======================= */
  const KRS_ON = process.env.LEADS_KRS !== '0';
  const BZP_ON = process.env.LEADS_BZP !== '0';
  const BACK = Math.min(60, Math.max(1, Number(process.env.LEADS_DAYS) || 14));          // KRS
  const BZP_BACK = Math.min(60, Math.max(1, Number(process.env.LEADS_BZP_DAYS) || 45)); // BZP – tyle, żeby objąć przetargi z otwartym terminem
  const backOf = (src) => (src === 'bzp' ? BZP_BACK : BACK);
  const sync = { running: null, last: null, err: null };
  async function syncAll(maxMs = 15 * 60e3) {
    if (sync.running) return sync.running;
    sync.running = (async () => {
      const deadline = Date.now() + maxMs; const t = today();
      try {
        for (let i = 0; i <= Math.max(BACK, BZP_BACK) && Date.now() < deadline; i++) { // od najnowszych dni
          const d = addDays(t, -i);
          if (KRS_ON && i <= BACK && !dayRow('krs', d)?.done) await syncKrsDay(d, deadline).catch((e) => { sync.err = `KRS ${d}: ${e.message}`; });
          if (BZP_ON && i <= BZP_BACK && !dayRow('bzp', d)?.done && Date.now() < deadline) await syncBzpDay(d, deadline).catch((e) => { sync.err = `BZP ${d}: ${e.message}`; });
        }
        const old = addDays(t, -Math.max(BZP_BACK, 60));
        db.prepare('DELETE FROM lead_bzp WHERE day<?').run(old);
        db.prepare('DELETE FROM lead_krs WHERE day<?').run(addDays(t, -365));
        sync.last = now();
      } finally { sync.running = null; }
    })();
    return sync.running;
  }
  if ((KRS_ON || BZP_ON) && process.env.NODE_ENV !== 'test') {
    setTimeout(() => syncAll().catch((e) => console.error('leady', e.message)), 20e3).unref?.();
    setInterval(() => syncAll().catch((e) => console.error('leady', e.message)), 3 * 3600e3).unref?.();
  }
  const coverage = (src) => {
    const r = db.prepare('SELECT MIN(day) a, MAX(day) b, SUM(n) n FROM lead_days WHERE src=? AND n>0').get(src);
    const missing = []; for (let i = backOf(src); i >= 1; i--) { const d = addDays(today(), -i); if (!dayRow(src, d)?.done) missing.push(d); }
    return { od: r.a, do: r.b, rekordow: r.n || 0, brakujaceDni: missing, synchronizacjaTrwa: !!sync.running, ostatniaSynchronizacja: sync.last ? fmt(sync.last) : null, blad: sync.err };
  };
  /** czeka maks. ~maxMs na dociągnięcie brakujących dni z zakresu (przy pierwszym użyciu tabela jest jeszcze pusta) */
  async function ensure(src, from, to, maxMs = 50e3) {
    const need = []; for (let d = from; d <= to && d < today(); d = addDays(d, 1)) if (!dayRow(src, d)?.done) need.push(d);
    if (!need.length) return;
    const p = syncAll(); await Promise.race([p, sleep(maxMs)]);
  }

  /* ======================= pomocnicze ======================= */
  const norm = (s) => plain(s).replace(/sp(ółka|olka)?\.?\s*z\s*o\.?\s*o\.?|spolka z ograniczona odpowiedzialnoscia|s\.?\s*a\.?$|spolka akcyjna|spolka komandytowa|sp\.?\s*k\.?|[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  async function knownNames() {
    const set = new Map();
    for (const co of ['pk', 'rtm']) {
      try { const s = await getSnap(co); for (const c of s.data?.clients || []) set.set(norm(c.name), `w CRM ${co === 'pk' ? 'Polkrys' : 'RTM'}`); } catch { /* CRM niedostępny */ }
    }
    for (const c of getStore('mycl')) set.set(norm(c.name), 'w Moich klientach');
    return set;
  }
  const range = (i, defDays) => {
    const to = isDay(i.date_to) ? i.date_to : today();
    const from = isDay(i.date_from) ? i.date_from : addDays(to, -defDays);
    if (from > to) throw new HttpError(400, 'date_from jest po date_to');
    return { from, to };
  };
  const voivs = (list) => (Array.isArray(list) ? list : list ? [list] : []).map((v) => { const k = voivKey(v); if (!k) throw new HttpError(400, `Nieznane województwo: ${v}`); return k; });
  const pkdOf = (i) => {
    const ind = i.industry ? INDUSTRY[i.industry] : null;
    if (i.industry && !ind) throw new HttpError(400, `industry: ${Object.keys(INDUSTRY).join(', ')}`);
    const pre = [...(ind?.pkd || []), ...(Array.isArray(i.pkd) ? i.pkd : [])].map((x) => String(x).replace(/[^0-9A-Za-z]/g, '').toUpperCase()).filter(Boolean);
    return { ind, pre };
  };
  const pkdMatch = (code, pre) => { const c = String(code || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase(); return pre.some((p) => c.startsWith(p)); };
  const kwRe = (list) => (Array.isArray(list) && list.length ? new RegExp(list.map((k) => plain(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean).join('|'), 'i') : null);

  /** Google Maps (Text Search) z limitem miesięcznym: region/język dowolnego kraju (domyślnie Polska) */
  async function places(q, { lang = 'pl', region = 'PL', contacts = false, pages = 1 } = {}) {
    const key = (process.env.GOOGLE_MAPS_API_KEY || '').trim(); const sku = contacts ? 'text_search_enterprise' : 'text_search_pro';
    const cap = contacts ? Number(process.env.GOOGLE_MAPS_LIMIT_ENTERPRISE) || 900 : Number(process.env.GOOGLE_MAPS_LIMIT_PRO) || 4500;
    const month = today().slice(0, 7); const used = () => db.prepare('SELECT n FROM lead_usage WHERE month=? AND sku=?').get(month, sku)?.n || 0;
    if (used() + 1 > cap) throw Object.assign(new Error(`Miesięczny limit zapytań Google Maps (${sku}: ${cap}) jest wykorzystany – nie wysyłam, żeby nie generować kosztów. Limit zmienia się w .env (GOOGLE_MAPS_LIMIT_PRO / GOOGLE_MAPS_LIMIT_ENTERPRISE).`), { limit: true });
    const mask = ['places.id', 'places.displayName', 'places.formattedAddress', 'places.primaryTypeDisplayName', 'places.businessStatus', 'places.googleMapsUri',
      ...(contacts ? ['places.nationalPhoneNumber', 'places.websiteUri', 'places.rating', 'places.userRatingCount'] : []), 'nextPageToken'].join(',');
    const found = []; let token = '';
    for (let p = 0; p < pages && used() < cap; p++) {
      const j = await getJson(PLACES_API, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': mask }, body: JSON.stringify({ textQuery: q, languageCode: lang, regionCode: region, pageSize: 20, ...(token ? { pageToken: token } : {}) }) }, 1);
      db.prepare('INSERT INTO lead_usage (month,sku,n) VALUES (?,?,1) ON CONFLICT(month,sku) DO UPDATE SET n=n+1').run(month, sku);
      for (const x of j?.places || []) if (!found.some((f) => f.id === x.id)) found.push(x);
      token = j?.nextPageToken; if (!token) break;
    }
    return { found, used: used(), cap, sku };
  }

  /* ======================= narzędzia odczytu ======================= */
  const READ = {
    async find_new_companies(i) {
      const { from, to } = range(i, 7);
      const { ind, pre } = pkdOf(i);
      const vv = voivs(i.voivodeship); const kw = kwRe(i.keywords);
      const city = i.city ? plain(i.city) : '';
      const limit = Math.min(300, Math.max(1, Number(i.limit) || 100));
      const src = ['krs', 'ceidg', 'all'].includes(i.source) ? i.source : 'all';
      const known = await knownNames();
      const res = { kryteria: { od: from, do: to, branza: ind?.label || null, pkd: pre, wojewodztwa: vv.map((v) => VOIV_PL[v]), miasto: i.city || null, slowa: i.keywords || [] } };

      if (src !== 'ceidg') {
        if (!KRS_ON) res.krs = { uwaga: 'Synchronizacja KRS wyłączona (LEADS_KRS=0).' };
        else {
          await ensure('krs', from, to);
          const rows = db.prepare('SELECT * FROM lead_krs WHERE day BETWEEN ? AND ? ORDER BY day DESC, krs DESC').all(from, to).filter((r) => (!pre.length || pkdMatch(r.pkd, pre) || (i.include_secondary_pkd && r.pkd_other.split(' ').some((c) => pkdMatch(c, pre))))
            && (!vv.length || vv.includes(r.voiv)) && (!city || plain(r.city) === city) && (!kw || kw.test(plain(`${r.name} ${r.pkd_desc}`))));
          res.krs = { zrodlo: 'KRS (spółki) – API Ministerstwa Sprawiedliwości', pokrycie: coverage('krs'), znaleziono: rows.length,
            firmy: rows.slice(0, limit).map((r) => ({ krs: r.krs, nazwa: r.name, forma: r.form, nip: r.nip, regon: r.regon, rejestracja: r.reg_date, wojewodztwo: VOIV_PL[r.voiv] || r.voiv,
              adres: r.address, pkd: `${r.pkd} ${r.pkd_desc}`.trim(), www: r.www || undefined, email: r.email || undefined, juzZnany: known.get(norm(r.name)) || undefined })) };
        }
      }
      if (src !== 'krs') {
        const tok = (process.env.CEIDG_TOKEN || '').trim();
        if (!tok) res.ceidg = { uwaga: 'CEIDG (jednoosobowe działalności – większość pizzerii, piekarni i cukierni) jest wyłączone: brak CEIDG_TOKEN w .env panelu. Token jest bezpłatny – wniosek na biznes.gov.pl (Hurtownia danych CEIDG).' };
        else {
          const codes = [...new Set([...(ind?.ceidg || []), ...(Array.isArray(i.pkd) ? i.pkd : []).map((x) => String(x).replace(/[^0-9A-Za-z]/g, '').toUpperCase()).filter((x) => x.length >= 4)])];
          if (!codes.length && !vv.length && !city) res.ceidg = { uwaga: 'CEIDG: podaj branżę, kody PKD albo województwo/miasto – bez tego wyników jest za dużo.' };
          else {
            const q = new URLSearchParams({ dataod: from, datado: to, limit: '50' });
            codes.forEach((c) => q.append('pkd', c)); vv.forEach((v) => q.append('wojewodztwo', VOIV_PL[v]));
            if (i.city) q.append('miasto', String(i.city));
            q.append('status', 'AKTYWNY'); q.append('status', 'OCZEKUJE_NA_ROZPOCZECIE_DZIALANOSCI');
            const firmy = []; let count = 0;
            try {
              for (let page = 0; page < 6 && firmy.length < limit; page++) {
                q.set('page', String(page));
                const j = await getJson(`${CEIDG_API}/firmy?${q}`, { headers: { Authorization: `Bearer ${tok}` } });
                const list = j?.firmy || []; count = j?.count ?? count;
                firmy.push(...list); if (list.length < 50) break;
              }
              const det = i.details ? firmy.slice(0, 25) : [];
              const more = new Map();
              for (const f of det) {
                try { const d = await getJson(`${CEIDG_API}/firma/${encodeURIComponent(f.id)}`, { headers: { Authorization: `Bearer ${tok}` } }); const x = d?.firma?.[0] || d?.firma || d; more.set(f.id, x); } catch { /* pomiń */ }
              }
              res.ceidg = { zrodlo: 'CEIDG – Hurtownia Danych (jednoosobowe działalności)', znaleziono: count || firmy.length,
                firmy: firmy.filter((f) => !kw || kw.test(plain(f.nazwa))).slice(0, limit).map((f) => {
                  const a = f.adresDzialalnosci || {}; const x = more.get(f.id) || {};
                  return { nazwa: f.nazwa, nip: f.wlasciciel?.nip, regon: f.wlasciciel?.regon, start: f.dataRozpoczecia, status: f.status,
                    adres: [a.ulica, [a.budynek, a.lokal].filter(Boolean).join('/'), a.kod, a.miasto].filter(Boolean).join(' '), wojewodztwo: a.wojewodztwo,
                    pkd: x.pkdGlowny ? `${x.pkdGlowny.kod} ${x.pkdGlowny.nazwa || ''}`.trim() : undefined, telefon: x.telefon || undefined, email: x.email || undefined, www: x.www || undefined,
                    juzZnany: known.get(norm(f.nazwa)) || undefined };
                }) };
            } catch (e) { res.ceidg = { blad: `CEIDG: ${e.message}` }; }
          }
        }
      }
      res.uwaga = 'Nowe firmy często nie mają jeszcze strony ani telefonu – kontakt można znaleźć przez web_search lub social_search (nazwa + miasto). „juzZnany” = firma o tej nazwie jest już w CRM lub w Moich klientach.';
      return res;
    },

    async find_tenders(i) {
      const { from, to } = range(i, i.include_closed ? 14 : BZP_BACK);
      const vv = voivs(i.voivodeship);
      const cats = (Array.isArray(i.category) && i.category.length ? i.category : ['opakowania', 'jednorazowe']).filter((c) => TENDER_CAT[c]);
      if (!cats.length) throw new HttpError(400, `category: ${Object.keys(TENDER_CAT).join(', ')}`);
      const CPV_DEF = cats.flatMap((c) => TENDER_CAT[c].cpv); const TED_DEF = cats.flatMap((c) => TENDER_CAT[c].ted);
      const KW_DEF = cats.map((c) => TENDER_CAT[c].kw);
      const cpv = (Array.isArray(i.cpv) && i.cpv.length ? i.cpv : CPV_DEF).map((c) => String(c).replace(/\D/g, '')).filter(Boolean);
      const kw = kwRe(i.keywords);
      const userCpv = Array.isArray(i.cpv) && i.cpv.length > 0;
      const useDefaultKw = !userCpv && !kw;
      const open = !i.include_closed; const nowIso = new Date(now()).toISOString();
      const limit = Math.min(200, Math.max(1, Number(i.limit) || 60));
      const src = ['bzp', 'ted', 'all'].includes(i.source) ? i.source : 'all';
      const res = { kryteria: { od: from, do: to, cpv, kategorie: userCpv || kw ? null : cats.map((c) => TENDER_CAT[c].label), slowa: i.keywords || [], wojewodztwa: vv.map((v) => VOIV_PL[v]), tylkoOtwarte: open } };

      if (src !== 'ted') {
        if (!BZP_ON) res.bzp = { uwaga: 'Synchronizacja BZP wyłączona (LEADS_BZP=0).' };
        else {
          await ensure('bzp', from, to);
          const rows = db.prepare('SELECT * FROM lead_bzp WHERE day BETWEEN ? AND ? ORDER BY day DESC').all(from, to).filter((r) => {
            const codes = (r.cpv.match(/\d{8}-\d/g) || []).map((c) => c.slice(0, 8));
            let ok;
            if (useDefaultKw) ok = codes.slice(0, 1).some((c) => CPV_DEF.some((p) => c.startsWith(p))) || (KW_DEF.some((re) => re.test(r.title)) && !KW_NOT.test(r.title)); // domyślnie: główny CPV lub słowa w tytule
            else ok = (userCpv && codes.some((c) => cpv.some((p) => c.startsWith(p)))) || (!!kw && kw.test(plain(r.title)));
            return ok && (!vv.length || vv.map((v) => VOIV[v]).includes(r.province)) && (!open || !r.deadline || r.deadline >= nowIso);
          });
          res.bzp = { zrodlo: 'BZP – e-Zamówienia (zamówienia krajowe)', pokrycie: coverage('bzp'), znaleziono: rows.length,
            przetargi: rows.slice(0, limit).map((r) => ({ numer: r.bzp, przedmiot: r.title, cpv: r.cpv.slice(0, 300), zamawiajacy: r.org, miasto: r.org_city, wojewodztwo: VOIV_PL[NUTS_V[r.province]] || r.province,
              nipZamawiajacego: r.org_nip, rodzaj: { Delivery: 'dostawy', Services: 'usługi', Works: 'roboty budowlane' }[r.order_type] || r.order_type,
              publikacja: r.day, terminOfert: r.deadline ? fmt(Date.parse(r.deadline)) : null, ogloszeniePdf: `https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetNoticePdfById?noticeId=${r.id}` })) };
        }
      }
      if (src !== 'bzp') {
        try {
          const tc = (Array.isArray(i.cpv) && i.cpv.length ? cpv.map((c) => c.padEnd(8, '0')) : TED_DEF);
          const ymd = (d) => d.replace(/-/g, '');
          const body = { query: `main-classification-proc IN (${tc.join(' ')}) AND place-of-performance IN (POL) AND publication-date>=${ymd(from)} AND publication-date<=${ymd(to)}${open ? ' AND notice-type IN (cn-standard cn-social cn-desg pin-cfc-standard pin-cfc-social)' : ''}`,
            fields: ['publication-number', 'title-proc', 'buyer-name', 'buyer-city', 'publication-date', 'deadline-receipt-tender-date-lot', 'estimated-value-proc', 'notice-type'], limit: Math.min(100, limit), scope: 'ALL' };
          const j = await getJson(TED_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const pick = (v) => (v && typeof v === 'object' ? (v.pol || v.eng || Object.values(v)[0]) : v);
          const one = (v) => (Array.isArray(v) ? v[0] : v);
          const seenT = new Set();
          const list = (j?.notices || []).filter((n) => !seenT.has(n['publication-number']) && seenT.add(n['publication-number'])).map((n) => ({ numer: n['publication-number'], przedmiot: one(pick(n['title-proc'])), zamawiajacy: one(pick(n['buyer-name'])), miasto: one(pick(n['buyer-city'])),
            publikacja: String(one(n['publication-date']) || '').slice(0, 10), terminOfert: one(n['deadline-receipt-tender-date-lot']) || null, wartoscSzacowana: one(n['estimated-value-proc']) || undefined,
            typ: one(n['notice-type']), link: n.links?.html?.POL || n.links?.html?.ENG || `https://ted.europa.eu/pl/notice/-/detail/${n['publication-number']}` }))
            .filter((n) => (!open || !n.terminOfert || String(n.terminOfert).slice(0, 10) >= today()) && (!kw || kw.test(plain(`${n.przedmiot} ${n.zamawiajacy}`))));
          res.ted = { zrodlo: 'TED – Dziennik Urzędowy UE (zamówienia powyżej progów unijnych)', znaleziono: j?.totalNoticeCount ?? list.length, przetargi: list };
        } catch (e) { res.ted = { blad: `TED: ${e.message}` }; }
      }
      res.uwaga = 'Termin składania ofert w czasie polskim. Szczegóły, warunki i SWZ – w ogłoszeniu (link / PDF). Przetargi to też informacja, kto kupuje opakowania (szpitale, szkoły, gminy) – potencjalni klienci także poza przetargiem.';
      return res;
    },

    async google_places(i) {
      const key = (process.env.GOOGLE_MAPS_API_KEY || '').trim();
      if (!key) return 'Google Maps jest wyłączone: brak GOOGLE_MAPS_API_KEY w .env panelu. Powiedz dyrektorowi, że to płatne API Google (z darmowym limitem miesięcznym) i że klucz trzeba założyć w Google Cloud. Zamiast tego możesz użyć web_search.';
      const q = str(i.query, 300).trim(); if (q.length < 3) throw new HttpError(400, 'query: np. „pizzeria Toruń”');
      const contacts = !!i.with_contacts; let r;
      try { r = await places(q, { contacts, pages: Math.min(3, Math.max(1, Math.ceil((Number(i.max_results) || 20) / 20))) }); } catch (e) { if (e.limit) return e.message; throw e; }
      const { found, used, cap, sku } = r;
      const known = await knownNames(); const t = now();
      const rows = found.map((x) => {
        const seen = db.prepare('SELECT first_seen FROM lead_places WHERE place_id=?').get(x.id);
        db.prepare(`INSERT INTO lead_places (place_id,name,address,type,first_seen,last_seen,query) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT(place_id) DO UPDATE SET last_seen=excluded.last_seen`).run(x.id, x.displayName?.text || '', x.formattedAddress || '', x.primaryTypeDisplayName?.text || '', t, t, q);
        return { nazwa: x.displayName?.text, adres: x.formattedAddress, rodzaj: x.primaryTypeDisplayName?.text, status: { OPERATIONAL: 'działa', CLOSED_TEMPORARILY: 'czasowo zamknięte', CLOSED_PERMANENTLY: 'zamknięte' }[x.businessStatus] || x.businessStatus,
          telefon: x.nationalPhoneNumber, www: x.websiteUri, ocena: x.rating, liczbaOpinii: x.userRatingCount,
          nowyWPanelu: !seen, pierwszyRazWidziany: seen ? fmt(seen.first_seen) : 'teraz', juzZnany: known.get(norm(x.displayName?.text)) || undefined, mapa: x.googleMapsUri };
      });
      return { zrodlo: 'Google Maps (Places API)', zapytanie: q, wynikow: rows.length, nowych: rows.filter((r) => r.nowyWPanelu).length,
        zuzycieWMiesiacu: `${used} / ${cap} zapytań (${sku})`, miejsca: i.only_new ? rows.filter((r) => r.nowyWPanelu) : rows,
        uwaga: `„nowyWPanelu” = panel nie widział tego miejsca w poprzednich wyszukiwaniach (pierwsze wyszukiwanie w danym mieście pokazuje wszystkie jako nowe). ${contacts ? 'Mała liczba opinii często oznacza nowo otwarty lokal.' : 'Telefon, www i liczba opinii są dostępne z with_contacts=true (droższe zapytanie).'}` };
    },
  };

  /* ======================= akcja: dodanie do „Moich klientów” ======================= */
  const ACT = {
    add_leads: {
      icon: '🎯', label: 'Dodanie do Moich klientów',
      async prepare(i) {
        const list = (Array.isArray(i.leads) ? i.leads : []).slice(0, 50).map((l) => ({
          name: str(l.name, 200).trim(), city: str(l.city, 120).trim(), person: str(l.person, 120).trim(), phone: str(l.phone, 60).trim(), email: str(l.email, 200).trim(),
          co: ['pk', 'rtm'].includes(l.company) ? l.company : 'pk', note: str(l.note, 2000).trim(),
        })).filter((l) => l.name);
        if (!list.length) throw new HttpError(400, 'leads: podaj co najmniej jedną firmę z nazwą');
        const have = new Set(getStore('mycl').map((c) => norm(c.name)));
        const dup = list.filter((l) => have.has(norm(l.name)));
        const nn = list.filter((l) => !have.has(norm(l.name)));
        if (!nn.length) throw new HttpError(400, 'Wszystkie te firmy już są w Moich klientach');
        const next = i.next_contact && isDay(i.next_contact) ? i.next_contact : null;
        return { input: { leads: nn, next },
          summary: `Do „Moich klientów” (widoczni tylko dla dyrektora), etap: lead${next ? `, kontakt: ${next}` : ''}\n${nn.map((l, k) => `${k + 1}. ${l.name}${l.city ? `, ${l.city}` : ''} (${l.co === 'pk' ? 'Polkrys' : 'RTM'})${l.phone ? ` · ${l.phone}` : ''}${l.note ? `\n   ${l.note.split('\n')[0].slice(0, 160)}` : ''}`).join('\n')}${dup.length ? `\n\nPominięte (już są): ${dup.map((l) => l.name).join(', ')}` : ''}` };
      },
      async run(i) {
        const list = getStore('mycl'); const have = new Set(list.map((c) => norm(c.name)));
        let id = Math.max(0, ...list.map((x) => Number(x.id) || 0)); const at = new Date(now()).toISOString(); let n = 0;
        for (const l of i.leads) {
          if (have.has(norm(l.name))) continue;
          list.unshift({ id: ++id, name: l.name, city: l.city, co: l.co, person: l.person, phone: l.phone, email: l.email, stage: 'lead',
            next: i.next ? new Date(`${i.next}T08:00:00Z`).toISOString() : null, notes: l.note ? [[at, `${l.note}\n(dodane przez asystenta AI)`]] : [[at, 'Dodane przez asystenta AI']] });
          n++;
        }
        setStore('mycl', list);
        return `Dodano ${n} ${n === 1 ? 'firmę' : 'firm'} do Moich klientów`;
      },
    },
  };

  /* ======================= definicje dla modelu ======================= */
  const S = (props, req = []) => ({ type: 'object', properties: props, required: req, additionalProperties: false });
  const days = { date_from: { type: 'string', description: 'RRRR-MM-DD' }, date_to: { type: 'string', description: 'RRRR-MM-DD, domyślnie dziś' } };
  const voivS = { type: 'array', items: { type: 'string', enum: Object.values(VOIV_PL) } };
  const TOOLS = [
    { name: 'find_new_companies', description: `Nowo zarejestrowane firmy (potencjalni klienci): KRS – spółki (codzienna synchronizacja, ostatnie ${BACK} dni i dalej narastająco) oraz CEIDG – jednoosobowe działalności (jeśli jest token). Filtry: branża (gotowe zestawy PKD) lub własne prefiksy PKD, województwa, miasto, słowa w nazwie, zakres dat rejestracji/rozpoczęcia. Zwraca nazwę, NIP, REGON, adres, PKD, datę i czy firma jest już w CRM.`,
      input_schema: S({ industry: { type: 'string', enum: Object.keys(INDUSTRY), description: Object.entries(INDUSTRY).map(([k, v]) => `${k} = ${v.label}`).join('; ') },
        pkd: { type: 'array', items: { type: 'string' }, description: 'prefiksy PKD, np. "56.1", "10.71"; w CEIDG dokładne kody bez kropek, np. "5610A"' },
        voivodeship: voivS, city: { type: 'string' }, keywords: { type: 'array', items: { type: 'string' }, description: 'słowa w nazwie/opisie, np. "pizz"' }, ...days,
        source: { type: 'string', enum: ['all', 'krs', 'ceidg'] }, include_secondary_pkd: { type: 'boolean', description: 'KRS: dopasuj też PKD pozostałej działalności (więcej wyników)' },
        details: { type: 'boolean', description: 'CEIDG: dociągnij telefon/e-mail/www/PKD (do 25 firm)' }, limit: { type: 'integer' } }) },
    { name: 'find_tenders', description: `Przetargi publiczne w całej Polsce (albo w wybranych województwach): BZP / e-Zamówienia (krajowe, ogłoszenia z ostatnich ${BZP_BACK} dni, synchronizacja co 3 h) i TED (unijne). Kategorie z gotowymi kodami CPV i słowami: ${Object.entries(TENDER_CAT).map(([k, v]) => `${k} = ${v.label}`).join('; ')}. Domyślnie opakowania + jednorazowe i tylko przetargi z otwartym terminem składania ofert. Inne produkty: własne cpv lub keywords. Zwraca przedmiot, zamawiającego, województwo, termin ofert i link.`,
      input_schema: S({ category: { type: 'array', items: { type: 'string', enum: Object.keys(TENDER_CAT) }, description: 'domyślnie ["opakowania","jednorazowe"]' }, cpv: { type: 'array', items: { type: 'string' }, description: 'własne kody/prefiksy CPV zamiast domyślnych, np. "44617", "18930000"' },
        keywords: { type: 'array', items: { type: 'string' }, description: 'słowa w przedmiocie zamówienia, np. "pizza", "karton"' }, voivodeship: voivS, ...days,
        source: { type: 'string', enum: ['all', 'bzp', 'ted'] }, include_closed: { type: 'boolean', description: 'także po terminie składania ofert' }, limit: { type: 'integer' } }) },
    { name: 'google_places', description: 'Google Maps: wyszukiwanie lokali i firm (np. „pizzeria Toruń”, „cukiernia Bydgoszcz”). Zaznacza miejsca, których panel wcześniej nie widział (nowe otwarcia). PŁATNE API (z darmowym limitem miesięcznym, panel pilnuje limitu) – używaj oszczędnie: jedno precyzyjne zapytanie na miasto i branżę. with_contacts=true dodaje telefon, www i liczbę opinii (droższe).',
      input_schema: S({ query: { type: 'string' }, max_results: { type: 'integer', description: '20, 40 albo 60 (każde 20 = 1 płatne zapytanie)' }, with_contacts: { type: 'boolean' },
        only_new: { type: 'boolean', description: 'pokaż tylko miejsca nowe dla panelu' } }, ['query']) },
    { name: 'add_leads', description: 'AKCJA (wymaga zatwierdzenia): dodaje znalezione firmy do „Moich klientów” w panelu (prywatna lista dyrektora, etap lead). W note wpisz źródło (KRS/CEIDG/przetarg/Google), NIP, PKD, adres i dlaczego to dobry klient. Później dyrektor może przekazać klienta handlowcowi do CRM.',
      input_schema: S({ leads: { type: 'array', items: S({ name: { type: 'string' }, city: { type: 'string' }, company: { type: 'string', enum: ['pk', 'rtm'], description: 'dla której firmy: pk = Polkrys, rtm = RTM' },
        person: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' }, note: { type: 'string' } }, ['name', 'company']) },
        next_contact: { type: 'string', description: 'RRRR-MM-DD – kiedy się odezwać (opcjonalnie)' } }, ['leads']) },
  ];
  const LABELS = { find_new_companies: '🏢 Szukam nowych firm (KRS/CEIDG)', find_tenders: '📑 Szukam przetargów', google_places: '📍 Szukam w Google Maps' };
  const SYSTEM = `- Nowi potencjalni klienci: find_new_companies (nowe spółki z KRS i – jeśli jest token – jednoosobowe działalności z CEIDG, filtr po branży/PKD i województwie), find_tenders (przetargi w całej Polsce z BZP i TED – kategorie opakowania, jednorazowe, chemia, higiena albo własne CPV/słowa), google_places (lokale z Google Maps – płatne, oszczędnie). Przy leadach podawaj źródło, datę i dane identyfikacyjne (NIP/KRS). Wybrane firmy proponujesz dodać do Moich klientów akcją add_leads.`;

  return { READ, ACT, TOOLS, LABELS, SYSTEM, syncAll, coverage, places };
};
