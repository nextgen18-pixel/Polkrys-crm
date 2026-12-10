'use strict';
/* Ogólny dostęp asystenta do CRM-ów: Kris może zrobić w CRM-ie wszystko, co może zalogowana osoba
   (z jej uprawnieniami) – odczyt od razu, każda zmiana dopiero po zatwierdzeniu („Wykonaj” / „tak”).
   Lista dozwolonych tras: crm-paths.js; opis tras (fragmenty kodu CRM-ów): crm-api.json – po zmianach w CRM-ach
   odśwież: node tools/crm-api.js */
const fs = require('fs');
const path = require('path');
const P = require('./crm-paths');
let DOC = { pk: [], rtm: [] };
try { DOC = require('./crm-api.json'); } catch { /* brak opisu – działa bez podpowiedzi */ }

module.exports = function agentCrm({ crm, HttpError, str, out, coOf, coName, invalidate, FILES, UPLOAD_DIR, S }) {
  const words = (s) => String(s || '').toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 2);
  const SYN = { klient: 'clients', klienta: 'clients', notatk: 'notes', przypomn: 'reminders', reklamac: 'complaints', list: 'lists', projekt: 'projects', tras: 'routes', ofert: 'offers', plik: 'files', spotkan: 'meetings', urlop: 'absences', nieobecn: 'absences', zadani: 'checklist', cennik: 'pricelist', pomys: 'ideas', cel: 'goals' };
  const READ = {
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
      async prepare(i, who) {
        const crmWin = who?.kind === 'crm';
        const co = crmWin ? who.co : coOf(i.company);
        const method = String(i.method || '').toUpperCase();
        const b = P.bare(i.path);
        if (!METHODS.includes(method)) throw new HttpError(400, 'method: POST, PATCH, PUT albo DELETE');
        if (/^(clients|notes)\/\d+$/.test(b) && method === 'DELETE') throw new HttpError(400, 'Asystent nigdy nie usuwa klientów ani notatek');
        if (!P.writeOk(method, b)) throw new HttpError(400, `Tej zmiany asystent nie może zrobić: ${method} ${b}. Nie wolno: usuwać klientów i notatek, zmieniać użytkowników, haseł, uprawnień i ustawień firmy. Dozwolone trasy: crm_api_doc.`);
        let body = i.body;
        if (typeof body === 'string') { try { body = JSON.parse(body); } catch { throw new HttpError(400, 'body: obiekt JSON'); } }
        if (body !== undefined && body !== null && typeof body !== 'object') throw new HttpError(400, 'body: obiekt JSON');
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
        const show = body ? JSON.stringify(body, null, 1) : '';
        const summary = [str(i.summary, 400).trim() || `${method} ${b}`,
          `${coName(co)} CRM · ${method} /${b}${file ? ` · plik: ${file.name}` : ''}`,
          crmWin ? 'W Twoim imieniu (Twoje uprawnienia w CRM-ie).' : as ? `W imieniu: ${asName}.` : 'Jako konto Panelu centralnego.',
          show && `Dane: ${show.length > 1500 ? `${show.slice(0, 1500)}…` : show}`].filter(Boolean).join('\n');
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
        const brief = r && typeof r === 'object' ? JSON.stringify(r).slice(0, 600) : String(r ?? 'ok');
        return `Zrobione: ${i.method} /${i.path}${extra}. Odpowiedź CRM-u: ${brief}`;
      },
    },
  };

  const CO = { type: 'string', enum: ['pk', 'rtm'], description: 'pk = Polkrys, rtm = RTM' };
  const TOOLS = [
    { name: 'crm_api_doc', description: 'Spis wszystkiego, co można zrobić w CRM-ie (trasy API), a z query – kod wybranych tras, żeby zobaczyć, jakich pól oczekują. Użyj PRZED crm_action/crm_read, gdy nie znasz pól.',
      input_schema: S({ company: CO, query: { type: 'string', description: 'np. „reklamacja”, „PATCH /clients/:id”, „przenieść spotkanie”' } }, ['company']) },
    { name: 'crm_read', description: 'Odczyt dowolnych danych z CRM-u, które ta osoba widzi (GET), np. clients/12, complaints, lists/mine, projects, routes, calendar?from=…&to=… (ms), offers/products. Spis tras: crm_api_doc.',
      input_schema: S({ company: CO, path: { type: 'string', description: 'trasa bez /api/, np. „complaints” albo „routes/5”' } }, ['company', 'path']) },
    { name: 'crm_action', description: 'AKCJA (zawsze wymaga zatwierdzenia): dowolna zmiana w CRM-ie, którą może zrobić ta osoba – edycja danych klienta, przeniesienie/odwołanie spotkania (PATCH reminders/:id), oznaczenie zadania lub przypomnienia jako zrobione, edycja i kopia oferty, oferta z cennika Excel, reklamacje, trasy, listy, projekty, zapis pliku z rozmowy w Plikach CRM lub w załącznikach klienta (file_id). Najpierw sprawdź pola w crm_api_doc. Zmienia tylko to, co w body. Nie usuwa klientów ani notatek; nie zmienia użytkowników, haseł, uprawnień i ustawień.',
      input_schema: S({ company: CO, method: { type: 'string', enum: METHODS }, path: { type: 'string', description: 'trasa bez /api/, np. „clients/12”' }, body: { type: 'object', description: 'dane JSON (dla plików: dodatkowe pola formularza)' },
        file_id: { type: 'integer', description: 'plik z tej rozmowy – dla tras z plikiem (clients/:id/attachments, files, complaints/:id/files, projects/:id/files, offers/pricelist/preview)' },
        field: { type: 'string', enum: ['files', 'file'], description: 'nazwa pola pliku: files (domyślnie), file dla offers/pricelist/preview' },
        as_user_id: { type: 'integer', description: 'tylko Panel centralny: id osoby w tym CRM-ie, w której imieniu zrobić zmianę (np. oferta przypisana handlowcowi). Bez tego – konto panelu.' },
        summary: { type: 'string', description: 'jedno zdanie po polsku: co się zmieni' } }, ['company', 'method', 'path', 'summary']) },
  ];
  return { READ, ACT, TOOLS };
};
