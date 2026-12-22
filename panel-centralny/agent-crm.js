'use strict';
/* Ogólny dostęp asystenta do CRM-ów: Kris może zrobić w CRM-ie wszystko, co może zalogowana osoba
   (z jej uprawnieniami) – odczyt od razu, każda zmiana dopiero po zatwierdzeniu („Wykonaj” / „tak”).
   Lista dozwolonych tras: crm-paths.js; opis tras (fragmenty kodu CRM-ów): crm-api.json – po zmianach w CRM-ach
   odśwież: node tools/crm-api.js */
const fs = require('fs');
const path = require('path');
const P = require('./crm-paths');
const dns = require('dns').promises;
const net = require('net');
let DOC = { pk: [], rtm: [] };
try { DOC = require('./crm-api.json'); } catch { /* brak opisu – działa bez podpowiedzi */ }

/* Czytelny opis danych zmiany (zamiast JSON-a) – to widzi użytkownik przy „Wykonaj” */
const OFFER_INTERNAL_RX = /surow|transport\D{0,20}\d|kalkulat|marż|marz[ay]|koszt\D{0,20}\d|zł\s*\/\s*m|m²|\bm2\b|bobst|użyt|uzyt|druk\s*[12]\s*k|\bkurs\b|wg\s+kalk|według\s+kalk|cen[ay]?\s+zakup/i;
const LABELS = { name: 'Nazwa', company: 'Firma', city: 'Miasto', voivodeship: 'Województwo', postal: 'Kod pocztowy', address: 'Adres', phone: 'Telefon', email: 'E-mail',
  website: 'Strona www', nip: 'NIP', regon: 'REGON', stage: 'Etap', status: 'Status', group: 'Grupa', category: 'Kategoria', country: 'Kraj', note: 'Notatka', body: 'Treść',
  title: 'Tytuł', text: 'Treść', remindAt: 'Kiedy', date: 'Data', time: 'Godzina', start: 'Początek', end: 'Koniec', ownerId: 'Opiekun (id)', bokId: 'BOK (id)', role: 'Stanowisko',
  ids: 'Klienci (id)', remove: 'Usuń z listy', done: 'Zrobione', valid_until: 'Ważna do', validUntil: 'Ważna do', items: 'Pozycje', qty: 'Ilość', price: 'Cena', description: 'Opis' };
const STAGES = { lead: 'potencjalny klient', client: 'klient' };
function val(k, v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'boolean') return v ? 'tak' : 'nie';
  if (k === 'stage') return STAGES[v] || String(v);
  if (/At$|^(start|end)$/.test(k) && typeof v === 'number' && v > 1e12) return new Date(v).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' });
  if (Array.isArray(v)) return v.every((x) => typeof x !== 'object') ? v.join(', ') : '';
  if (typeof v === 'object') return Object.entries(v).map(([a, b]) => val(a, b) && `${LABELS[a] || a}: ${val(a, b)}`).filter(Boolean).join(', ');
  return String(v).length > 300 ? `${String(v).slice(0, 300)}…` : String(v);
}
function humanize(body) {
  if (!body || typeof body !== 'object') return [];
  const out = [];
  for (const [k, v] of Object.entries(body)) {
    if (k === 'contacts' && Array.isArray(v)) {
      if (!v.length) out.push('Osoby kontaktowe: (brak – lista zostanie wyczyszczona)');
      v.forEach((c) => out.push(`Osoba kontaktowa: ${[c?.name, c?.role, c?.phone, c?.email].filter(Boolean).join(', ') || '–'}`));
    } else if (Array.isArray(v) && v.some((x) => x && typeof x === 'object')) {
      v.slice(0, 20).forEach((x) => out.push(`${LABELS[k] || k}: ${val(k, x)}`));
    } else { const t = val(k, v); if (t) out.push(`${LABELS[k] || k}: ${t}`); }
  }
  return out.slice(0, 30);
}

module.exports = function agentCrm({ crm, HttpError, str, out, coOf, coName, invalidate, FILES, UPLOAD_DIR, S, offerWarn }) {
  const words = (s) => String(s || '').toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 2);
  const SYN = { klient: 'clients', klienta: 'clients', notatk: 'notes', przypomn: 'reminders', reklamac: 'complaints', list: 'lists', projekt: 'projects', tras: 'routes', ofert: 'offers', plik: 'files', spotkan: 'meetings', urlop: 'absences', nieobecn: 'absences', zadani: 'checklist', cennik: 'pricelist', pomys: 'ideas', cel: 'goals' };
  /* link do firmy (też skrócony / „share” z Facebooka): przekierowania + publiczne znaczniki strony (tytuł, opis, kontakt) */
  const privIp = (ip) => /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80|::ffff:(127|10|192\.168)\.)/i.test(ip);
  async function safeUrl(u) {
    let x; try { x = new URL(String(u).trim()); } catch { throw new HttpError(400, 'url: pełny adres http(s)://…'); }
    if (!/^https?:$/.test(x.protocol) || /^(localhost|.*\.local|.*\.internal)$/i.test(x.hostname)) throw new HttpError(400, 'Nieobsługiwany adres');
    const ips = net.isIP(x.hostname) ? [x.hostname] : (await dns.lookup(x.hostname, { all: true })).map((a) => a.address);
    if (!ips.length || ips.some(privIp)) throw new HttpError(400, 'Adres sieci wewnętrznej – niedozwolony');
    return x;
  }
  const dec = (t) => String(t || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/\s+/g, ' ').trim();
  async function openLink(url) {
    let u = await safeUrl(url); const hops = [];
    let html = ''; let status = 0;
    for (let i = 0; i < 6; i++) {
      const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'Accept-Language': 'pl-PL,pl;q=0.9' } });
      status = r.status;
      const loc = r.headers.get('location');
      if (status >= 300 && status < 400 && loc) { hops.push(String(u)); u = await safeUrl(new URL(loc, u)); continue; }
      if (/text\/html|xhtml/i.test(r.headers.get('content-type') || '')) {
        const rd = r.body.getReader(); const chunks = []; let n = 0;
        while (n < 1.5e6) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); n += value.length; }
        rd.cancel().catch(() => {}); html = Buffer.concat(chunks).toString('utf8');
      }
      break;
    }
    const meta = (k) => dec((html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)`, 'i')) || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${k}["']`, 'i')) || [])[1]);
    const text = dec(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).slice(0, 4000);
    const phones = [...new Set((text.match(/(?:\+48[\s-]?)?(?:\d{3}[\s-]?\d{3}[\s-]?\d{3}|\(?\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2})/g) || []))].slice(0, 5);
    const emails = [...new Set((html.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || []).filter((e) => !/\.(png|jpg|gif|webp)$/i.test(e)))].slice(0, 5);
    return { final_url: String(u), redirects: hops, status, title: dec((html.match(/<title[^>]*>([^<]*)/i) || [])[1]), og_title: meta('og:title'), og_description: meta('og:description') || meta('description'), og_url: meta('og:url'),
      phones, emails, text_start: text.slice(0, 1500), note: /facebook\.com|instagram\.com/i.test(String(u)) ? 'Facebook/Instagram pokazuje bez logowania zwykle tylko nazwę i opis profilu – resztę danych (adres, telefon, NIP) znajdź przez web_search po nazwie i w rejestrach.' : '' };
  }
  const READ = {
    async open_link({ url }) { return out(await openLink(url)); },
    async crm_api_doc({ company, query }) {
      const co = coOf(company);
      const list = DOC[co] || [];
      if (!query) return out({ company: coName(co), routes: list.map((r) => `${r.m} /api${r.p}`), hint: 'Podaj query (np. „reklamacja”, „PATCH /clients/:id”), żeby zobaczyć, jakich pól oczekuje trasa.' });
      const q = words(query).map((w) => Object.entries(SYN).find(([k]) => w.startsWith(k))?.[1] || w);
      const meth = (String(query).match(/\b(GET|POST|PATCH|PUT|DELETE)\b/i) || [])[1]?.toUpperCase();
      const scored = list.map((r) => {
        const hay = `${r.p} ${r.src}`.toLowerCase();
        let s = q.reduce((a, w) => a + (r.p.toLowerCase().includes(w) ? 5 : hay.includes(w) ? 1 : 0), 0);
        if (meth && r.m === meth) s += 4;
        return { r, s };
      }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 4);
      if (!scored.length) return out({ company: coName(co), found: 0, routes: list.map((r) => `${r.m} /api${r.p}`) });
      return out({ company: coName(co), routes: scored.map(({ r }) => ({ route: `${r.m} /api${r.p}`, code: r.src })) });
    },
    async crm_read({ company, path: p }) {
      const co = coOf(company);
      const b = P.bare(p);
      if (/\/(pdf|xlsx)$/.test(b) || /^files\/\d+$/.test(b)) throw new HttpError(400, 'Pliki odczytujesz narzędziem read_file; PDF oferty dostaniesz po zapisaniu oferty');
      if (!P.readOk(p)) throw new HttpError(400, `Tej trasy nie można odczytać: ${b}. Dozwolone trasy: crm_api_doc.`);
      const q = String(p).includes('?') ? `?${String(p).split('?').slice(1).join('?')}` : '';
      return out({ company: coName(co), path: b, data: await crm(co, 'GET', b + q) });
    },
  };

  const METHODS = ['POST', 'PATCH', 'PUT', 'DELETE'];
  const ACT = {
    crm_action: {
      icon: '⚙', label: 'Zmiana w CRM',
      async prepare(i, who, said) {
        const crmWin = who?.kind === 'crm';
        const co = crmWin ? who.co : coOf(i.company);
        const method = String(i.method || '').toUpperCase();
        const b = P.bare(i.path);
        if (!METHODS.includes(method)) throw new HttpError(400, 'method: POST, PATCH, PUT albo DELETE');
        if (/^(clients|notes)\/\d+$/.test(b) && method === 'DELETE') throw new HttpError(400, 'Asystent nigdy nie usuwa klientów ani notatek');
        if (!P.writeOk(method, b)) throw new HttpError(400, `Tej zmiany asystent nie może zrobić: ${method} ${b}. Nie wolno: usuwać klientów i notatek, zmieniać użytkowników, haseł, uprawnień i ustawień firmy. Dozwolone trasy: crm_api_doc.`);
        let body = i.body;
        if (/^offers\/\d+$/.test(b) && ['PUT', 'PATCH'].includes(method) && (typeof body !== 'object' || body === null || Array.isArray(body?.items))) throw new HttpError(400, 'Pozycje istniejącej oferty dopisujesz akcją create_offer z add_to_offer = numer oferty (dopisuje bez kasowania reszty oferty). PUT offers/<id> zastępuje całą treść oferty.');
        if (typeof body === 'string') { try { body = JSON.parse(body); } catch { throw new HttpError(400, 'body: obiekt JSON'); } }
        if (body !== undefined && body !== null && typeof body !== 'object') throw new HttpError(400, 'body: obiekt JSON');
        // oferta trafia do klienta: bez kosztów i wyliczeń w treści
        if (/^offers(\/\d+)?$/.test(b) && body && typeof body === 'object') {
          const txt = [body.title, body.note, ...(Array.isArray(body.items) ? body.items.map((x) => x?.note) : [])].filter((x) => typeof x === 'string');
          const bad = txt.flatMap((t) => t.split(/(?<=[.!?;])\s+|\n+/)).filter((z) => OFFER_INTERNAL_RX.test(z));
          if (bad.length) throw new HttpError(400, `Oferta idzie do klienta – usuń z title/note dane wewnętrzne (koszty, surowiec, transport, kalkulator, marża): ${bad.join(' ')}`);
        }
        // DELETE lists/<id>: tylko spotkania (nie listy zadań ani cele)
        let delNote = '';
        if (method === 'DELETE' && /^lists\/\d+$/.test(b)) {
          const hh = crmWin ? { 'X-Kris-As': String(who.uid) } : {};
          const l = await crm(co, 'GET', b, undefined, { headers: hh }).catch((e) => { throw new HttpError(400, `Nie znalazłem w CRM-ie pozycji ${b} (${e.message}). Spotkania i ich id: crm_read calendar.`); });
          if (l?.kind !== 'meeting') throw new HttpError(400, 'Asystent usuwa z list tylko spotkania – list zadań i celów nie usuwa');
          delNote = `Spotkanie: ${l.title || ''}${l.meeting_at ? ` · ${new Date(l.meeting_at).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' })}` : ''}`;
        }
        if (method === 'DELETE' && /^reminders\/\d+$/.test(b)) {
          const hh = crmWin ? { 'X-Kris-As': String(who.uid) } : {};
          const cal = await crm(co, 'GET', 'calendar', undefined, { headers: hh }).catch(() => null);
          const evs = Array.isArray(cal) ? cal : Array.isArray(cal?.events) ? cal.events : null;
          const id = Number(b.split('/')[1]);
          if (evs && !evs.some((e) => e && e.type === 'reminder' && Number(e.id) === id)) {
            if (evs.some((e) => e && e.type === 'meeting' && Number(e.id) === id)) throw new HttpError(400, `${id} to spotkanie, nie przypomnienie – usuń je przez DELETE lists/${id}`);
          }
        }
        let file = null;
        if (P.multipart(b)) {
          if (!i.file_id) throw new HttpError(400, `${b}: podaj file_id – plik z tej rozmowy (załącznik albo plik utworzony przez create_file)`);
          file = FILES.own(i.file_id, who);
        } else if (i.file_id) throw new HttpError(400, `${b}: ta trasa nie przyjmuje pliku`);
        let as = null; let asName = '';
        if (crmWin) as = who.uid;
        else if (i.as_user_id) {
          const u = await crm(co, 'GET', `users/lookup?id=${Number(i.as_user_id)}`).catch(() => null);
          const one = Array.isArray(u) ? u.find((x) => Number(x.id) === Number(i.as_user_id)) : u;
          as = Number(i.as_user_id); asName = one?.name || `osoba id ${as}`;
        }
        const summary = [str(i.summary, 400).trim() || 'Zmiana w CRM', delNote,
          ...humanize(body),
          file && `Plik: ${file.name}`,
          !crmWin && `${coName(co)} CRM · ${as ? `w imieniu: ${asName}` : 'jako konto Panelu centralnego'}`,
          ...(co === 'pk' && (/^offers$/.test(b) && method === 'POST' || /^offers\/\d+$/.test(b) && method === 'PUT') && body ? await offerWarn({ ...body, id: Number(b.split('/')[1]) || 0 }, as ? { headers: { 'X-Kris-As': String(as) } } : {}, said) : [])].filter(Boolean).join('\n');
        return { input: { co, method, path: b, body: body ?? undefined, file_id: file?.id || null, field: i.field === 'file' ? 'file' : 'files', as }, summary };
      },
      async run(i, ctx) {
        const h = i.as ? { 'X-Kris-As': String(i.as) } : {};
        let r;
        if (i.file_id) {
          const f = FILES.own(i.file_id, ctx.who);
          const buf = fs.readFileSync(path.join(UPLOAD_DIR, 'kris', f.token));
          const fd = new FormData();
          fd.append(i.field || 'files', new Blob([buf], { type: f.mime || 'application/octet-stream' }), f.name);
          for (const [k, v] of Object.entries(i.body || {})) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
          r = await crm(i.co, i.method, i.path, undefined, { raw: fd, headers: h, timeout: 60000 });
        } else r = await crm(i.co, i.method, i.path, i.body, { headers: h });
        invalidate(i.co);
        let extra = '';
        // nowa lub zmieniona oferta Polkrys – PDF z szablonu CRM-u do pobrania
        const m = i.co === 'pk' && /^offers(\/\d+)?$/.test(i.path) && (r?.id || i.path.split('/')[1]);
        if (m) {
          try {
            const id = r?.id || Number(i.path.split('/')[1]);
            const pr = await crm('pk', 'GET', `offers/${id}/pdf`, undefined, { headers: h, stream: true, timeout: 120000 });
            if (pr.ok) {
              const nm = `Oferta ${String(r?.number || id).replace(/\//g, '-')}`.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 110);
              FILES.save({ who: ctx.who, conv: ctx.conv, kind: 'gen', name: `${nm}.pdf`, mime: 'application/pdf', buf: Buffer.from(await pr.arrayBuffer()), actionId: ctx.id });
              extra = ' – PDF oferty jest do pobrania';
            }
          } catch { /* PDF jest też w sekcji Oferty */ }
        }
        const id = r && typeof r === 'object' && (r.id || r.number) ? ` (${r.number ? `nr ${r.number}` : `id ${r.id}`})` : '';
        return `Zapisane w CRM-ie${id}${extra}`;
      },
    },
  };

  const CO = { type: 'string', enum: ['pk', 'rtm'], description: 'pk = Polkrys, rtm = RTM' };
  const TOOLS = [
    { name: 'open_link', description: 'Otwiera link podany przez użytkownika (strona firmy, skrócony link, link „share” z Facebooka/Instagrama): idzie za przekierowaniami i zwraca adres docelowy, tytuł, opis profilu, telefony i e-maile ze strony. Użyj NAJPIERW dla linków z mediów społecznościowych i skróconych – potem web_fetch/web_search po nazwie firmy.', input_schema: S({ url: { type: 'string' } }, ['url']) },
    { name: 'crm_api_doc', description: 'Spis wszystkiego, co można zrobić w CRM-ie (trasy API), a z query – kod wybranych tras, żeby zobaczyć, jakich pól oczekują. Użyj PRZED crm_action/crm_read, gdy nie znasz pól.',
      input_schema: S({ company: CO, query: { type: 'string', description: 'np. „reklamacja”, „PATCH /clients/:id”, „przenieść spotkanie”' } }, ['company']) },
    { name: 'crm_read', description: 'Odczyt dowolnych danych z CRM-u, które ta osoba widzi (GET), np. clients/12, complaints, lists/mine, projects, routes, calendar?from=…&to=… (ms), offers/products. Spis tras: crm_api_doc.',
      input_schema: S({ company: CO, path: { type: 'string', description: 'trasa bez /api/, np. „complaints” albo „routes/5”' } }, ['company', 'path']) },
    { name: 'crm_action', description: 'AKCJA (zawsze wymaga zatwierdzenia): dowolna zmiana w CRM-ie, którą może zrobić ta osoba – edycja danych klienta, przeniesienie/odwołanie spotkania (PATCH reminders/:id), oznaczenie zadania lub przypomnienia jako zrobione, edycja i kopia oferty, oferta z cennika Excel, reklamacje, trasy, listy, projekty, zapis pliku z rozmowy w Plikach CRM lub w załącznikach klienta (file_id). Najpierw sprawdź pola w crm_api_doc. Zmienia tylko to, co w body. Pole contacts (osoby kontaktowe klienta) zastępuje całą listę – przy dodawaniu osoby odczytaj najpierw klienta (crm_read clients/<id>) i wyślij dotychczasowe osoby razem z nową. summary = krótki opis zmiany po polsku dla użytkownika (np. „Nowa osoba kontaktowa w Topaz: Anna Jeżnach”) – użytkownik widzi opis i dane w czytelnej formie, bez kodu. Nie usuwa klientów ani notatek; nie zmienia użytkowników, haseł, uprawnień i ustawień.',
      input_schema: S({ company: CO, method: { type: 'string', enum: METHODS }, path: { type: 'string', description: 'trasa bez /api/, np. „clients/12”' }, body: { type: 'object', description: 'dane JSON (dla plików: dodatkowe pola formularza)' },
        file_id: { type: 'integer', description: 'plik z tej rozmowy – dla tras z plikiem (clients/:id/attachments, files, complaints/:id/files, projects/:id/files, offers/pricelist/preview)' },
        field: { type: 'string', enum: ['files', 'file'], description: 'nazwa pola pliku: files (domyślnie), file dla offers/pricelist/preview' },
        as_user_id: { type: 'integer', description: 'tylko Panel centralny: id osoby w tym CRM-ie, w której imieniu zrobić zmianę (np. oferta przypisana handlowcowi). Bez tego – konto panelu.' },
        summary: { type: 'string', description: 'jedno zdanie po polsku: co się zmieni' } }, ['company', 'method', 'path', 'summary']) },
  ];
  return { READ, ACT, TOOLS };
};
