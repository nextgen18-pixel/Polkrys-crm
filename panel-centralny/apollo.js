'use strict';
/**
 * Apollo.io – osoby decyzyjne w firmach: stanowisko, służbowy e-mail, telefon (Kris + okno na karcie klienta w obu CRM-ach).
 *
 *  Klucz: APOLLO_API_KEY w .env panelu (nigdy w paczkach, czacie ani w przeglądarce).
 *  LICENCJE: regulamin Apollo (www.apollo.io/terms) sprzedaje licencje „na osobę” i zabrania ich współdzielenia („may not seat-share
 *   or time-share”), a pokazywania danych osobom bez licencji – bez osobnej umowy. Dlatego dostęp mają tylko osoby wskazane przez
 *   administratora i nie więcej, niż wpisano wykupionych licencji. Nie obchodzić tego ograniczenia.
 *  Koszt (dokumentacja API, 12.2026): szukanie osób 0 kredytów; szukanie firm 1 za stronę; e-mail 1; telefon komórkowy +8.
 *   Pobranie kontaktu w rozmowie to AKCJA do zatwierdzenia; raz pobrany kontakt przez 90 dni nie kosztuje drugi raz.
 *  TYLKO NA PROŚBĘ: Kris nie sięga po Apollo sam z siebie – pilnuje tego asked() w agent.js (runTool), nie tylko prompt.
 *   Miesięczny limit kredytów pilnuje panel (0 = blokada).
 *  Do Apollo wychodzą tylko: domena lub nazwa firmy, stanowiska, lokalizacja, identyfikator osoby z Apollo. Nigdy notatki,
 *   kontakty ani inne dane z CRM-u. Prywatnych e-maili (reveal_personal_emails) nie pobieramy.
 */
const DAY = 864e5;
const SENIOR = ['owner', 'founder', 'c_suite', 'partner', 'vp', 'head', 'director', 'manager'];
const BUYERS = ['purchasing', 'procurement', 'buyer', 'supply chain', 'logistics manager', 'zakupy', 'kupiec', 'zaopatrzenie', 'dyrektor zakupów', 'kierownik zakupów', 'logistyka'];
const FREE_MAIL = /^(gmail|googlemail|wp|o2|onet|op|interia|poczta|tlen|vp|gazeta|yahoo|hotmail|outlook|live|icloud|me|gmx|web|t-online|buziaczek|autograf|int|spoko|neostrada|proton|protonmail)\./i;
const OWNER_RX = /^(pk|rtm|panel):[1-9]\d{0,8}$/;

module.exports = function apollo({ db, now, str, HttpError, getSnap, prefKey, whoLabel, coName, crm, coOf, invalidate, S, periodOf }) {
  const KEY = () => (process.env.APOLLO_API_KEY || '').trim();
  const BASE = (process.env.APOLLO_BASE_URL || 'https://api.apollo.io/api/v1').replace(/\/$/, '');
  db.exec(`
    CREATE TABLE IF NOT EXISTS apollo_access (owner TEXT PRIMARY KEY, who_name TEXT NOT NULL DEFAULT '', added_by TEXT NOT NULL DEFAULT '', added_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS apollo_set (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS apollo_usage (id INTEGER PRIMARY KEY, owner TEXT NOT NULL, who_name TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, kind TEXT NOT NULL, credits INTEGER NOT NULL, ref TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS apollo_usage_at ON apollo_usage(at);
    CREATE TABLE IF NOT EXISTS apollo_people (id TEXT PRIMARY KEY, data TEXT NOT NULL, at INTEGER NOT NULL, phone_state TEXT NOT NULL DEFAULT '', phone_req TEXT NOT NULL DEFAULT '', phone_at INTEGER NOT NULL DEFAULT 0, phone_usage INTEGER NOT NULL DEFAULT 0);
  `);
  const setting = (k, d) => db.prepare('SELECT value FROM apollo_set WHERE key=?').get(k)?.value ?? d;
  const seats = () => setting('seats', 1);
  const limit = () => setting('limit', 200);
  const monthStart = () => periodOf('month').from;
  const used = () => db.prepare('SELECT COALESCE(SUM(credits),0) n FROM apollo_usage WHERE at>=?').get(monthStart()).n;
  const isAdmin = (w) => (w?.kind === 'panel' && !!w.admin) || (w?.kind === 'crm' && w.co === 'pk' && !!w.isAdmin);
  const hasSeat = (w) => !!w && !!w.uid && !!db.prepare('SELECT 1 FROM apollo_access WHERE owner=?').get(prefKey(w));
  const can = (w) => !!KEY() && hasSeat(w);
  function need(w) {
    if (!KEY()) throw new HttpError(409, 'Apollo nie jest podłączone – brakuje klucza APOLLO_API_KEY w .env panelu');
    if (!hasSeat(w)) throw new HttpError(403, 'Nie masz przypisanej licencji Apollo. Licencje przydziela administrator w oknie asystenta: ☰ → „Apollo – licencje i kredyty”');
  }
  const room = (n) => { if (used() + n > limit()) throw new HttpError(409, `Miesięczny limit kredytów Apollo: wykorzystano ${used()} z ${limit()}, a to zapytanie może kosztować ${n}. Limit zmienia administrator.`); };
  const charge = (w, kind, credits, ref) => Number(db.prepare('INSERT INTO apollo_usage (owner,who_name,at,kind,credits,ref) VALUES (?,?,?,?,?,?)').run(prefKey(w), whoLabel(w), now(), kind, credits, String(ref || '').slice(0, 200)).lastInsertRowid);

  async function call(method, path, params = {}) {
    const u = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) { if (Array.isArray(v)) v.forEach((x) => u.searchParams.append(`${k}[]`, x)); else if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v)); }
    let r; let t;
    try { r = await fetch(u, { method, headers: { 'x-api-key': KEY(), Accept: 'application/json', 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(30000) }); t = await r.text(); } catch (e) { throw new HttpError(502, `Apollo nie odpowiada (${e.cause?.code || e.name})`); }
    let j = null; try { j = JSON.parse(t); } catch { /* nie JSON */ }
    if (r.ok) return j || {};
    const code = String(j?.error_details?.code || ''); const msg = str(j?.error_details?.message || j?.error || j?.message, 200);
    const e = new HttpError(502, r.status === 401 ? 'Apollo odrzuciło klucz API – sprawdź APOLLO_API_KEY w .env panelu'
      : r.status === 403 ? 'Apollo: ten klucz albo plan nie daje dostępu do tej funkcji (w Apollo: Settings → Integrations → API Keys, klucz typu master; część funkcji wymaga płatnego planu)'
        : r.status === 429 ? 'Apollo: za dużo zapytań w krótkim czasie – spróbuj za chwilę'
          : r.status === 402 || /credit/i.test(code + msg) ? 'Apollo: skończyły się kredyty na koncie Apollo' : `Apollo: błąd ${r.status}${msg ? ` – ${msg}` : ''}`);
    e.apollo = code; e.retry = Number(j?.error_details?.suggestions?.find((x) => x?.retry_after_seconds)?.retry_after_seconds) || 0;
    throw e;
  }

  /* ---------- wyszukiwanie ---------- */
  const domainOf = (v) => { let d = String(v || '').trim().toLowerCase(); if (d.includes('@')) d = d.split('@').pop(); d = d.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:\s]/)[0]; return /^[a-z0-9ąćęłńóśźż-]+(\.[a-z0-9ąćęłńóśźż-]+)+$/.test(d) && !FREE_MAIL.test(d) ? d : ''; };
  const list = (v, n = 20, m = 100) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => str(String(x ?? ''), m).trim()).filter(Boolean).slice(0, n);
  const page = (v) => Math.min(500, Math.max(1, Math.round(Number(v)) || 1));
  async function people(i, w) {
    need(w);
    const domain = domainOf(i.domain); if (i.domain && !domain) throw new HttpError(400, 'Podaj adres strony firmy, np. firma.pl (adres poczty typu gmail.com albo wp.pl nie wskazuje firmy)');
    const titles = list(i.titles); const group = ['decision', 'buyers', 'all'].includes(i.group) ? i.group : titles.length ? 'all' : 'decision';
    const loc = list(i.locations); const kw = str(i.keywords, 200).trim(); const name = str(i.person_name, 120).trim();
    if (!domain && !loc.length && !kw && !name) throw new HttpError(400, 'Podaj domain (strona firmy) albo co najmniej lokalizację lub słowa kluczowe');
    const j = await call('POST', '/mixed_people/api_search', {
      q_organization_domains_list: domain ? [domain] : [], person_titles: titles.length ? titles : group === 'buyers' ? BUYERS : [], person_seniorities: group === 'decision' ? SENIOR : [],
      organization_locations: loc, organization_num_employees_ranges: list(i.employees, 8, 20), q_keywords: kw, q_person_name: name, page: page(i.page), per_page: 25,
    });
    const rows = (Array.isArray(j.people) ? j.people : []).filter((p) => p?.id).map((p) => {
      const c = cached(p.id);
      return { id: String(p.id), name: c?.name || [p.first_name, p.last_name || p.last_name_obfuscated].filter(Boolean).join(' '), title: str(p.title, 160), company: str(p.organization?.name, 200), hasEmail: !!p.has_email, hasPhone: /^y/i.test(String(p.has_direct_phone ?? '')) || p.has_direct_phone === true, have: !!c };
    });
    return { total: Number(j.total_entries ?? j.pagination?.total_entries) || rows.length, page: page(i.page), people: rows };
  }
  async function companies(i, w) {
    need(w);
    const name = str(i.name, 200).trim(); const kw = list(i.keywords); const loc = list(i.locations);
    if (!name && !kw.length && !loc.length) throw new HttpError(400, 'Podaj nazwę firmy, słowa kluczowe albo lokalizację');
    room(1);
    const j = await call('POST', '/mixed_companies/search', { q_organization_name: name, q_organization_keyword_tags: kw, organization_locations: loc, organization_num_employees_ranges: list(i.employees, 8, 20), page: page(i.page), per_page: 25 });
    const src = [...(Array.isArray(j.organizations) ? j.organizations : []), ...(Array.isArray(j.accounts) ? j.accounts : [])];
    if (src.length) charge(w, 'firmy', 1, name || kw.join(', ') || loc.join(', '));
    const seen = new Set();
    return { total: Number(j.pagination?.total_entries) || src.length, page: page(i.page), companies: src.filter((o) => { const k = o.primary_domain || o.name; if (!k || seen.has(k)) return false; seen.add(k); return true; }).map((o) => ({
      name: str(o.name, 200), domain: domainOf(o.primary_domain || o.website_url), phone: str(o.primary_phone?.number || o.phone, 40), city: str(o.city || o.organization_city, 80), country: str(o.country || o.organization_country, 80), employees: Number(o.estimated_num_employees) || null, linkedin: str(o.linkedin_url, 300) })) };
  }

  /* ---------- kontakt: e-mail (1 kredyt) i telefon komórkowy (+8) ---------- */
  const rowOf = (id) => db.prepare('SELECT * FROM apollo_people WHERE id=?').get(id);
  function cached(id) { const r = rowOf(String(id)); if (!r || r.at < now() - 90 * DAY) return null; try { return { ...JSON.parse(r.data), phoneState: r.phone_state }; } catch { return null; } }
  const okId = (v) => { const id = String(v || ''); if (!/^[a-f0-9]{24}$/i.test(id)) throw new HttpError(400, 'Nieprawidłowy identyfikator osoby z Apollo (weź go z wyszukiwania)'); return id; };
  const busy = new Set();
  /** ile może kosztować pobranie: 0, gdy już to mamy */
  function cost(id, phone) { const c = cached(id); return phone && (!c || !c.phoneState) ? 9 : c ? 0 : 1; }
  async function reveal(i, w) {
    need(w); const id = okId(i.id); const phone = i.phone === true; const max = cost(id, phone);
    if (!max) return { ...(await phoneCheck(id, w)), credits: 0 };
    if (busy.has(id)) throw new HttpError(409, 'Ten kontakt jest już pobierany – chwila');
    room(max); busy.add(id);
    try {
      const had = !!cached(id);
      const j = await call('POST', '/people/match', { id, reveal_personal_emails: false, reveal_phone_number: phone, ...(phone ? { poll_only: true } : {}) });
      const p = j.person; if (!p?.id) throw new HttpError(404, 'Apollo nie ma danych tej osoby (bez kosztu)');
      const mail = str(p.email, 200); const org = p.organization || {};
      const c = { id, name: str(p.name || [p.first_name, p.last_name].filter(Boolean).join(' '), 120), title: str(p.title, 160), email: /@/.test(mail) && !/email_not_unlocked|domain\.com$/i.test(mail) ? mail : '', emailStatus: str(p.email_status, 40), mobile: had ? cached(id).mobile || '' : '',
        company: str(org.name, 200), companyPhone: str(org.primary_phone?.number || org.phone, 40), domain: domainOf(org.primary_domain), linkedin: /^https?:\/\//.test(p.linkedin_url || '') ? str(p.linkedin_url, 300) : '', city: str(p.city, 80), country: str(p.country, 80) };
      const paid = p.match_confidence === 'none' ? 0 : 1; if (paid) charge(w, 'e-mail', 1, c.name);
      const rq = phone ? String(j.request_id_str || '') : ''; let st = ''; let us = 0;
      // telefon przychodzi po chwili: do czasu wyniku rezerwujemy 8 kredytów w limicie
      if (phone && /^\d+$/.test(rq)) { st = 'pending'; us = charge(w, 'telefon', 8, c.name); } else if (phone) st = 'none';
      if (!had) db.prepare('DELETE FROM apollo_people WHERE id=?').run(id); // przeterminowane
      db.prepare(`INSERT INTO apollo_people (id,data,at,phone_state,phone_req,phone_at,phone_usage) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, at=excluded.at,
        phone_state=CASE WHEN excluded.phone_state<>'' THEN excluded.phone_state ELSE phone_state END, phone_req=CASE WHEN excluded.phone_req<>'' THEN excluded.phone_req ELSE phone_req END, phone_at=excluded.phone_at, phone_usage=CASE WHEN excluded.phone_usage>0 THEN excluded.phone_usage ELSE phone_usage END`)
        .run(id, JSON.stringify(c), now(), st, rq, now(), us);
      return { ...cached(id), credits: paid + (us ? 8 : 0) };
    } finally { busy.delete(id); }
  }
  /** wynik telefonu: Apollo szuka numeru od kilku sekund do kilku minut */
  async function phoneCheck(idIn, w) {
    need(w); const id = okId(idIn); const r = rowOf(id); const c = cached(id); if (!r || !c) throw new HttpError(404, 'Najpierw pobierz ten kontakt');
    if (r.phone_state !== 'pending') return c;
    const done = (state, mobile, credits) => {
      const { phoneState, ...d } = c; db.prepare('UPDATE apollo_people SET phone_state=?, data=? WHERE id=?').run(state, JSON.stringify({ ...d, mobile: mobile || d.mobile || '' }), id);
      if (r.phone_usage) db.prepare('UPDATE apollo_usage SET credits=? WHERE id=?').run(credits, r.phone_usage);
      return cached(id);
    };
    let j;
    try { j = await call('GET', `/webhook_result/${r.phone_req}`); } catch (e) {
      if (/RESULT_PENDING/.test(e.apollo || '')) return { ...c, retry: Math.min(30, Math.max(5, e.retry || 10)) };
      if (/REQUEST_ID_/.test(e.apollo || '')) return done('none', '', 0);
      throw e;
    }
    const res = j.webhook_result || {}; const nums = (res.people || []).filter((x) => !x?.id || String(x.id) === id).flatMap((x) => x.phone_numbers || []).filter((x) => x?.sanitized_number || x?.raw_number);
    const best = nums.find((x) => x.type_cd === 'mobile' && x.status_cd === 'valid_number') || nums.find((x) => x.status_cd === 'valid_number') || nums[0];
    const cr = Number(res.credits_consumed);
    return done(best ? 'done' : 'none', best ? str(best.sanitized_number || best.raw_number, 40) : '', Number.isFinite(cr) && cr >= 0 ? Math.round(cr) : best ? 8 : 0);
  }
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

  /* ---------- tylko na wyraźną prośbę ---------- */
  const ASK_RX = /apol/i; const YES_RX = /^\W*(tak|ok|okej|okay|dobra|dobrze|jasne|pewnie|zgoda|poproszę|prosz[ęe]|szukaj|poszukaj|sprawdź|dawaj|zrób)/i;
  /** said = wiadomości użytkownika od najnowszej, lastReply = ostatnia odpowiedź asystenta przed nią; null = konektor Claude (bez podglądu rozmowy) */
  function asked(said, lastReply) {
    if (!said) return true;
    return said.slice(0, 8).some((t) => ASK_RX.test(t)) || (ASK_RX.test(lastReply || '') && YES_RX.test(said[0] || ''));
  }
  const NOT_ASKED = 'Apollo uruchamia się tylko na wyraźną prośbę, a użytkownik w tej rozmowie o nie nie prosił. Nie używaj narzędzi Apollo; dokończ zadanie bez nich. Jeśli zadania nie da się wykonać bez osoby kontaktowej, zapytaj jednym zdaniem, czy poszukać w Apollo.';

  /** stan konta Apollo (0 kredytów): ile zostało w bieżącym okresie planu */
  async function balance() {
    const j = await call('POST', '/usage_stats/credit_usage_stats'); const s = j.credit_usage_stats || {};
    const one = (k) => { const x = s[k]; return x && Number(x.limit) > 0 ? { limit: Number(x.limit), used: Number(x.consumed) || 0, left: Number(x.left_over) || 0 } : null; };
    const t = Date.parse(j.current_credit_cycle?.end_date || ''); // null = brak aktywnego okresu
    return { main: one('lead_credit'), mobile: one('direct_dial_credit'), export: one('export_credit'), to: Number.isFinite(t) ? t : null };
  }

  /* ---------- administrator: licencje i limit ---------- */
  async function access(w) {
    if (!isAdmin(w)) throw new HttpError(403, 'Tylko administrator');
    const on = db.prepare('SELECT owner, who_name FROM apollo_access ORDER BY added_at').all(); const m = new Map();
    const cos = w.kind === 'panel' ? ['pk', 'rtm'] : ['pk'];
    for (const co of cos) { const s = await getSnap(co).catch(() => null); (s?.data?.users || []).filter((u) => !u.hub).forEach((u) => m.set(`${co}:${u.id}`, `${u.name} · ${coName(co)}`)); }
    if (w.kind === 'panel') db.prepare('SELECT id, name FROM users ORDER BY name').all().forEach((u) => m.set(`panel:${u.id}`, `${u.name} · panel`));
    on.forEach((r) => { if (!m.has(r.owner)) m.set(r.owner, r.who_name || r.owner); });
    const by = new Map(db.prepare('SELECT owner, SUM(credits) n FROM apollo_usage WHERE at>=? GROUP BY owner').all(monthStart()).map((r) => [r.owner, r.n]));
    const people = [...m].map(([owner, name]) => ({ owner, name, on: on.some((r) => r.owner === owner), used: by.get(owner) || 0 })).sort((a, b) => b.on - a.on || a.name.localeCompare(b.name, 'pl'));
    return { key: !!KEY(), seats: seats(), taken: taken(people), limit: limit(), used: used(), people };
  }
  /** licencja jest na osobę, a jedna osoba może mieć konto w Polkrys, RTM i w panelu – konta o tym samym imieniu i nazwisku to jedna licencja */
  const human = (name) => String(name || '').split(' · ')[0].trim().toLowerCase().replace(/\s+/g, ' ');
  const taken = (people, extra) => new Set([...people.filter((p) => p.on), ...(extra ? [extra] : [])].map((p) => human(p.name) || p.owner)).size;
  async function setAccess(b, w) {
    const cur = await access(w); const int = (v, max, t) => { if (!Number.isInteger(v) || v < 0 || v > max) throw new HttpError(400, `${t}: liczba całkowita od 0 do ${max}`); return v; };
    const up = db.prepare('INSERT INTO apollo_set (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    if (b.seats !== undefined) { const n = int(b.seats, 500, 'Licencje'); const have = taken(cur.people); if (n < have) throw new HttpError(400, `Licencje ma teraz przypisane ${have} os. – najpierw odbierz komuś dostęp`); up.run('seats', n); }
    if (b.limit !== undefined) up.run('limit', int(b.limit, 1000000, 'Limit kredytów'));
    if (b.owner !== undefined) {
      const p = cur.people.find((x) => x.owner === b.owner); if (!OWNER_RX.test(String(b.owner)) || !p) throw new HttpError(400, 'Nie ma takiej osoby');
      if (b.on === true && !p.on) {
        if (taken(cur.people, p) > seats()) throw new HttpError(400, `Masz wpisane licencje: ${seats()}. Kolejna osoba potrzebuje własnej licencji Apollo – po dokupieniu zwiększ tu liczbę licencji.`);
        db.prepare('INSERT INTO apollo_access (owner,who_name,added_by,added_at) VALUES (?,?,?,?)').run(p.owner, p.name, whoLabel(w), now());
      } else if (b.on === false) db.prepare('DELETE FROM apollo_access WHERE owner=?').run(p.owner);
    }
    return access(w);
  }

  function mount(app, base, guard, wrap, W) {
    app.get(`${base}/apollo`, guard, wrap((req, res) => { const w = W(req); res.json({ ready: can(w), key: !!KEY(), used: used(), limit: limit() }); }));
    app.post(`${base}/apollo/search`, guard, wrap(async (req, res) => { const b = req.body || {}; res.json(b.what === 'companies' ? await companies({ name: b.name }, W(req)) : await people({ domain: b.domain, group: b.group, page: b.page }, W(req))); }));
    app.post(`${base}/apollo/reveal`, guard, wrap(async (req, res) => res.json(await reveal({ id: req.body?.id, phone: req.body?.phone === true }, W(req)))));
    app.post(`${base}/apollo/phone`, guard, wrap(async (req, res) => res.json(await phoneCheck(req.body?.id, W(req)))));
    app.get(`${base}/apollo/access`, guard, wrap(async (req, res) => res.json(await access(W(req)))));
    app.post(`${base}/apollo/access`, guard, wrap(async (req, res) => res.json(await setAccess(req.body || {}, W(req)))));
  }

  /* ---------- narzędzia Krisa ---------- */
  const RODO = 'Dane z Apollo: przy pierwszym kontakcie trzeba powiedzieć, skąd je mamy (RODO).';
  const READ = {
    async apollo_people(i, w) { const r = await people(i, w); return { zrodlo: 'Apollo', koszt: '0 kredytów', ...r, uwaga: 'Nazwiska są częściowo ukryte, a wynik może obejmować byłych pracowników – sprawdź pole company. E-mail i telefon: akcja apollo_contact (id osoby). have=true: kontakt już pobrany, 0 kredytów.' }; },
    async apollo_companies(i, w) { const r = await companies(i, w); return { zrodlo: 'Apollo', kredytyWMiesiacu: `${used()} z ${limit()}`, ...r, uwaga: 'Osoby w firmie: apollo_people z domain.' }; },
    async apollo_phone(i, w) { const c = await phoneCheck(i.person_id, w); return c.phoneState === 'pending' ? 'Apollo nadal szuka numeru – sprawdź ponownie za minutę.' : c.mobile ? { osoba: c.name, telefon: c.mobile } : 'Apollo nie znalazło numeru komórkowego tej osoby (kredyty za telefon nie zostały policzone).'; },
  };
  const ACT = {
    apollo_contact: {
      icon: '📇', label: 'Kontakt z Apollo (płatne kredytami)',
      async prepare(i, w) {
        need(w); const id = okId(i.person_id); const phone = i.with_phone === true; const max = cost(id, phone); if (max) room(max);
        const h = w.kind === 'crm' ? { headers: { 'X-Kris-As': String(w.uid) } } : {}; let client = null; let co = null;
        if (i.client_id) { co = w.kind === 'crm' ? w.co : coOf(i.company); const c = await crm(co, 'GET', `clients/${Number(i.client_id)}`, undefined, h).catch(() => { throw new HttpError(400, `Nie ma klienta o id ${i.client_id} albo ta osoba nie ma do niego dostępu`); }); client = { id: c.id, name: c.name }; }
        return { input: { id, phone, co, client, as: w.kind === 'crm' ? w.uid : null }, summary: [`Osoba: ${str(i.person, 200).trim() || cached(id)?.name || id}`, `Pobrać: ${phone ? 'służbowy e-mail i telefon komórkowy' : 'służbowy e-mail'}`,
          max ? `Koszt: do ${max} kredytów Apollo (w tym miesiącu ${used()} z ${limit()})` : 'Koszt: 0 – ten kontakt jest już pobrany', client && `Zapisać w osobach kontaktowych klienta: ${client.name}${w.kind === 'crm' ? '' : ` (${coName(co)})`}`].filter(Boolean).join('\n') };
      },
      async run(i, ctx) {
        const w = ctx.who; let c = await reveal({ id: i.id, phone: i.phone }, w); const till = Date.now() + 45000;
        while (i.phone && c.phoneState === 'pending' && Date.now() < till) { await wait(Math.min(10, c.retry || 6) * 1000); c = await phoneCheck(i.id, w).catch(() => c); }
        const lines = [`${c.name}${c.title ? `, ${c.title}` : ''}${c.company ? ` (${c.company})` : ''}`, c.email ? `e-mail: ${c.email}` : 'e-mail: Apollo go nie ma', c.mobile && `telefon: ${c.mobile}`, i.phone && !c.mobile && (c.phoneState === 'pending' ? `telefon: Apollo jeszcze szuka – sprawdź za kilka minut (apollo_phone, person_id ${i.id})` : 'telefon: nie znaleziono'), c.companyPhone && `telefon firmy: ${c.companyPhone}`, c.linkedin];
        if (i.client) lines.push(await saveTo(i, c));
        return [...lines, RODO].filter(Boolean).join('\n');
      },
    },
  };
  /** dopisanie do osób kontaktowych klienta; ta sama osoba (e-mail albo nazwisko) jest uzupełniana, nie dublowana, a wpisanych już danych nie nadpisujemy */
  async function saveTo(i, c) {
    const h = i.as ? { headers: { 'X-Kris-As': String(i.as) } } : {};
    const cl = await crm(i.co, 'GET', `clients/${i.client.id}`, undefined, h); const cs = Array.isArray(cl.contacts) ? cl.contacts : [];
    const nn = (t) => String(t || '').trim().toLowerCase(); const phone = c.mobile || c.companyPhone;
    const at = cs.findIndex((x) => (c.email && nn(x.email) === nn(c.email)) || (c.name && nn(x.name) === nn(c.name)));
    if (at < 0 && cs.length >= 20) return `Nie dopisałem do klienta ${i.client.name} – ma już 20 osób kontaktowych`;
    const next = at < 0 ? [...cs, { name: c.name, role: c.title.slice(0, 80), phone, email: c.email }] : cs.map((x, k) => (k === at ? { ...x, role: x.role || c.title.slice(0, 80), phone: x.phone || phone, email: x.email || c.email } : x));
    await crm(i.co, 'PATCH', `clients/${i.client.id}`, { contacts: next }, h); invalidate(i.co);
    return `${at < 0 ? 'Dopisane do' : 'Uzupełnione w'} osobach kontaktowych: ${i.client.name}`;
  }
  const loc = { type: 'array', items: { type: 'string' }, description: 'siedziba firmy po angielsku: „Poland”, „Germany”, „Warsaw, Poland”' }; const emp = { type: 'array', items: { type: 'string' }, description: 'zatrudnienie „od,do”, np. ["51,200","201,500"]' };
  const ONLY = 'TYLKO gdy użytkownik wyraźnie poprosił o szukanie w Apollo – nigdy z własnej inicjatywy.';
  const TOOLS = [
    { name: 'apollo_people', description: 'Apollo: osoby w firmach (stanowiska, bez e-maila i telefonu). Bezpłatne (0 kredytów). Najlepiej z domain = strona firmy. group: decision = właściciele, zarząd, dyrektorzy, kierownicy (domyślnie); buyers = zakupy, zaopatrzenie, logistyka; all = wszyscy. Do sieci i większych firm, także zagranicznych – małych lokali Apollo zwykle nie ma (do nich google_places i CEIDG). ' + ONLY,
      input_schema: S({ domain: { type: 'string', description: 'np. firma.pl' }, group: { type: 'string', enum: ['decision', 'buyers', 'all'] }, titles: { type: 'array', items: { type: 'string' }, description: 'stanowiska po angielsku i po polsku' }, person_name: { type: 'string' }, locations: loc, employees: emp, keywords: { type: 'string' }, page: { type: 'integer' } }) },
    { name: 'apollo_companies', description: 'Apollo: firmy po nazwie, branży (keywords po angielsku) i lokalizacji – zwraca stronę, telefon, wielkość. KOSZT: 1 kredyt za stronę wyników. Gdy znasz stronę firmy, nie używaj – od razu apollo_people. ' + ONLY,
      input_schema: S({ name: { type: 'string' }, keywords: { type: 'array', items: { type: 'string' } }, locations: loc, employees: emp, page: { type: 'integer' } }) },
    { name: 'apollo_contact', description: 'AKCJA (wymaga zatwierdzenia, zużywa kredyty): służbowy e-mail osoby z Apollo (1 kredyt), z with_phone=true także telefon komórkowy (+8 kredytów – tylko gdy użytkownik chce telefon). Z client_id od razu zapisuje osobę w kontaktach tego klienta. ' + ONLY,
      input_schema: S({ person_id: { type: 'string', description: 'id z apollo_people' }, person: { type: 'string', description: 'imię, stanowisko i firma – do podsumowania' }, with_phone: { type: 'boolean' }, client_id: { type: 'integer' }, company: { type: 'string', enum: ['pk', 'rtm'], description: 'CRM klienta (tylko w panelu)' } }, ['person_id', 'person']) },
    { name: 'apollo_phone', description: 'Apollo: sprawdza, czy zamówiony wcześniej telefon (apollo_contact z with_phone) już przyszedł. 0 kredytów.', input_schema: S({ person_id: { type: 'string' } }, ['person_id']) },
  ];
  const NAMES = new Set(TOOLS.map((t) => t.name));
  const LABELS = { apollo_people: '👥 Szukam osób w Apollo', apollo_companies: '🏢 Szukam firm w Apollo', apollo_phone: '📱 Sprawdzam telefon w Apollo' };
  const SYSTEM = '\n- Apollo (ta osoba ma licencję) uruchamiasz TYLKO na wyraźną prośbę o Apollo. Nie używaj go sam z siebie: ani przy dodawaniu lub uzupełnianiu klienta i kontaktu, ani przy przygotowaniu do spotkania, szukaniu firm czy w zadaniach cyklicznych, i nie dopisuj na końcu propozycji szukania w Apollo. Na prośbę: osoby decyzyjne w firmach – apollo_people (0 kredytów), firmy – apollo_companies (1 kredyt), e-mail i telefon – akcja apollo_contact. Nie zgaduj adresów e-mail ani telefonów; podawaj tylko to, co zwróciło narzędzie. Telefon komórkowy proponuj tylko na życzenie, bo kosztuje 8 kredytów.';
  return { READ, ACT, TOOLS, NAMES, LABELS, SYSTEM, can, isAdmin, mount, asked, NOT_ASKED, balance, access, hasKey: () => !!KEY() };
};
