'use strict';
const { landOf } = require('./lands');
/** Import / eksport CRM-a do Excela (.xlsx) i CSV */
const ExcelJS = require('exceljs');
const multer = require('multer');

const CLIENT_COLS = [
  ['name', 'Nazwa', 30], ['stage', 'Etap', 12], ['category', 'Kategoria', 18], ['group', 'Grupa', 14], ['company', 'Firma', 24], ['nip', 'NIP', 14], ['region', 'Region', 14], ['status', 'Status', 14],
  ['contact', 'Osoba kontaktowa', 24], ['phone', 'Telefon', 18], ['email', 'E-mail', 26], ['website', 'WWW', 26],
  ['address', 'Adres', 30], ['postal', 'Kod pocztowy', 12], ['city', 'Miasto', 18], ['voivodeship', 'Województwo', 18], ['country', 'Kraj', 8],
  ['owner', 'Opiekun', 20], ['bok', 'Opiekun BOK', 20], ['note', 'Notatki', 60],
];
const COLOR_NAMES = { red: 'czerwony', orange: 'pomarańczowy', yellow: 'żółty', green: 'zielony', blue: 'niebieski', purple: 'fioletowy' };
const COLOR_FILL = { red: 'FFFADBD8', orange: 'FFFDE5CC', yellow: 'FFFFF6C2', green: 'FFD9F2E3', blue: 'FFDCE8FB', purple: 'FFEADCF8' };
const colorFromText = (t) => {
  const v = String(t || '').trim().toLowerCase();
  if (!v) return '';
  if (COLOR_NAMES[v]) return v;
  return Object.keys(COLOR_NAMES).find((k) => COLOR_NAMES[k] === v) || '';
};

module.exports = function excel({ app, db, auth, wrap, HttpError, now, requireRole, getSettings, getCore }) {
  /* ---------- Eksport ---------- */
  app.get('/api/ws/:ownerId/export', auth, wrap(async (req, res) => {
    const core = getCore();
    if (!core.feature(req.user, 'export')) throw new HttpError(403, 'Nie masz uprawnień do eksportu');
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const template = req.query.template === '1';
    const labels = { clients: 'Klienci' };
    const v = core.visibleWhere(req.user);
    const cfg = core.getConfig();
    const users = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
    const groups = new Map(cfg.groups.map((g) => [g.key, g.name]));
    const cats = new Map((cfg.categories || []).map((g) => [g.key, g.name]));
    const noteKinds = core.visibleNoteKinds(req.user);
    const rawClients = template ? [] : db.prepare(`SELECT c.* FROM clients c WHERE ${v.sql} ORDER BY c.name COLLATE NOCASE`).all(...v.params);
    const clients = rawClients.map((c) => {
      const contacts = (() => { try { return JSON.parse(c.contacts); } catch { return []; } })();
      const notes = db.prepare('SELECT n.body, n.created_at, n.kind, u.name FROM client_notes n LEFT JOIN users u ON u.id=n.author_id WHERE client_id=? ORDER BY n.id').all(c.id).filter((n) => noteKinds.includes(n.kind || 'main'))
        .map((n) => `[${new Date(n.created_at).toLocaleDateString('pl-PL')} ${n.name || ''}] ${n.body}`).join('\n');
      return { ...c, stage: c.stage === 'lead' ? 'potencjalny' : 'klient', group: groups.get(c.group_key) || '', category: cats.get(c.category) || '', contact: contacts.map((x) => x.name).filter(Boolean).join(', '),
        phone: [c.phone_cc, c.phone].filter(Boolean).join(' ').trim(), owner: users.get(c.owner_id) || '', bok: users.get(c.bok_id) || '', note: notes };
    });
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Mini CRM';
    wb.created = new Date();

    const head = (ws) => {
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3B4CCA' } };
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };
    };

    const wsC = wb.addWorksheet(labels.clients || 'Klienci');
    wsC.columns = CLIENT_COLS.map(([key, header, width]) => ({ key, header, width }));
    clients.forEach((c) => wsC.addRow(c).alignment = { vertical: 'top', wrapText: true });
    if (template) wsC.addRow({ name: 'Przykładowy klient', stage: 'klient', group: 'Nowi', company: 'Firma Sp. z o.o.', status: 'Aktywny', contact: 'Jan Kowalski', phone: '+48 600 000 000', email: 'kontakt@firma.pl', website: 'www.firma.pl', address: 'ul. Prosta 1', postal: '00-001', city: 'Warszawa', region: 'REGION A', voivodeship: 'mazowieckie', country: 'PL', note: 'Notatka…' });
    head(wsC);

    if (format === 'csv') {
      const buf = await wb.csv.writeBuffer({ sheetName: wsC.name, formatterOptions: { delimiter: ';', writeBOM: true } });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="crm-klienci.csv"`);
      return res.send(buf);
    }

    const ids = clients.map((c) => c.id);
    const nameOf = new Map(clients.map((c) => [c.id, c.name]));
    const wsT = wb.addWorksheet('Zadania');
    wsT.columns = [
      { key: 'client', header: 'Klient', width: 30 }, { key: 'text', header: 'Zadanie', width: 40 },
      { key: 'done', header: 'Zrobione', width: 10 }, { key: 'color', header: 'Kolor', width: 14 }, { key: 'note', header: 'Notatka', width: 40 },
    ];
    if (ids.length) {
      db.prepare(`SELECT t.* FROM checklist_items t WHERE t.client_id IN (${ids.map(() => '?').join(',')}) ORDER BY t.client_id, t.position, t.id`).all(...ids)
        .forEach((t) => {
          const row = wsT.addRow({ client: nameOf.get(t.client_id), text: t.text, done: t.done ? 'tak' : 'nie', color: COLOR_NAMES[t.color] || '', note: t.note });
          if (COLOR_FILL[t.color]) row.getCell('color').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_FILL[t.color] } };
        });
    } else if (template) wsT.addRow({ client: 'Przykładowy klient', text: 'Wysłać ofertę', done: 'nie', color: 'czerwony', note: 'do piątku' });
    head(wsT);

    const wsR = wb.addWorksheet('Przypomnienia');
    wsR.columns = [
      { key: 'client', header: 'Klient', width: 30 }, { key: 'when', header: 'Data i godzina', width: 20, style: { numFmt: 'yyyy-mm-dd hh:mm' } },
      { key: 'title', header: 'Opis', width: 40 },
    ];
    // Excel nie zna stref czasowych – zapisujemy czas lokalny (strefa serwera / TZ)
    const local = (ms) => { const d = new Date(ms); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes())); };
    if (ids.length) {
      db.prepare(`SELECT r.* FROM reminders r WHERE r.client_id IN (${ids.map(() => '?').join(',')}) ORDER BY r.remind_at`).all(...ids)
        .forEach((r) => wsR.addRow({ client: nameOf.get(r.client_id), when: local(r.remind_at), title: r.title }));
    } else if (template) wsR.addRow({ client: 'Przykładowy klient', when: local(Date.now() + 864e5), title: 'Zadzwonić' });
    head(wsR);

    const buf = await wb.xlsx.writeBuffer();
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${template ? 'crm-szablon-importu' : `crm-eksport-${stamp}`}.xlsx"`);
    res.send(Buffer.from(buf));
  }));

  /* ---------- Import ---------- */
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
  const cellText = (v) => {
    if (v == null) return '';
    if (v instanceof Date) return v.toISOString();
    if (typeof v === 'object') {
      if (v.richText) return v.richText.map((t) => t.text).join('');
      if (v.text != null) return String(v.text);              // hiperłącze
      if (v.result != null) return String(v.result);          // formuła
      return '';
    }
    return String(v);
  };
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]/g, '');
  const HEADER_MAP = {
    name: ['nazwa', 'klient', 'nazwaklienta', 'name', 'client', 'klienci', 'imieinazwisko', 'nazwisko', 'kod', 'kodklienta', 'symbol', 'skrot', 'skrotnazwy', 'firma'],
    company: ['company', 'nazwafirmy', 'pelnanazwa', 'firma'],
    owner: ['opiekun', 'handlowiec', 'opiekunklienta', 'owner', 'przedstawiciel', 'ph', 'sprzedawca'],
    bok: ['opiekunbok', 'bok', 'obslugabok', 'bokopiekun', 'opiekunobslugi'],
    status: ['status'],
    phone: ['telefon', 'tel', 'phone', 'nrtelefonu', 'numertelefonu', 'komorka'],
    email: ['email', 'mail', 'adresemail'],
    address: ['adres', 'address', 'ulica', 'adresfirmy'],
    city: ['miasto', 'miejscowosc', 'city'],
    nip: ['nip', 'numernip', 'nrnip', 'vat', 'vatid'],
    region: ['region', 'regionsprzedazy', 'regionhandlowy', 'rejon'],
    voivodeship: ['wojewodztwo', 'woj', 'land', 'bundesland', 'landbundesland', 'wojewodztwoland', 'wojland', 'stan', 'state', 'provinz'],
    category: ['kategoria', 'asortyment', 'branza', 'rodzaj', 'kategoriaasortymentu'],
    country: ['kraj', 'country'],
    postal: ['kodpocztowy', 'kodpoczt', 'postal'],
    website: ['www', 'stronawww', 'website', 'strona'],
    contact: ['osobakontaktowa', 'kontakt', 'contact'],
    note: ['notatka', 'notatki', 'uwagi', 'note', 'notes', 'opis'],
    text: ['zadanie', 'task', 'tresc', 'checklista'],
    done: ['zrobione', 'done', 'wykonane', 'status'],
    color: ['kolor', 'color', 'priorytet'],
    when: ['data', 'dataigodzina', 'kiedy', 'termin', 'date', 'when'],
    title: ['opis', 'tytul', 'title', 'przypomnienie'],
    client: ['klient', 'nazwa', 'client', 'nazwaklienta'],
  };
  /** Zwraca tablicę obiektów {pole: wartość} z arkusza, wg dopasowania nagłówków */
  function readSheet(ws, wanted) {
    if (!ws) return [];
    const header = ws.getRow(1);
    const map = {};
    const heads = [];
    header.eachCell((cell, col) => { const label = cellText(cell.value).replace(/\s*\(atrybut\)\s*$/i, '').trim(); heads.push({ col, label, attr: /\(atrybut\)/i.test(cellText(cell.value)), h: norm(label) }); });
    const used = new Set();
    // pierwszeństwo: kolejność pól, potem kolejność nazw nagłówków (np. „Nazwa” przed „Kod”)
    for (const key of wanted) {
      for (const alias of HEADER_MAP[key]) {
        const hit = heads.find((x) => x.h === alias && !used.has(x.col));
        if (hit) { map[key] = hit.col; used.add(hit.col); break; }
      }
    }
    // drugie podejście: nagłówek zawiera nazwę pola, np. „Miejscowość / Miasto”, „Kod pocztowy (PLZ)”
    for (const key of wanted) {
      if (map[key]) continue;
      for (const alias of HEADER_MAP[key].filter((x) => x.length >= 5)) {
        const hit = heads.find((x) => x.h.includes(alias) && !used.has(x.col));
        if (hit) { map[key] = hit.col; used.add(hit.col); break; }
      }
    }
    if (wanted.includes('owner')) {
      // „Handlowiec” i „Opiekun” w jednym pliku: opiekunem klienta jest handlowiec, a „Opiekun” to osoba z BOK
      const hOf = (h) => heads.find((x) => x.h === h)?.col;
      const hand = hOf('handlowiec'); const opk = hOf('opiekun');
      if (hand && opk && !map.bok) { map.owner = hand; map.bok = opk; }
      // „Kod” z nazwami lokali (np. „PIZZERIA ROMA”) + „Nazwa” z nazwą firmy → nazwa klienta = Kod, firma = Nazwa
      const kod = hOf('kod'); const nz = hOf('nazwa');
      if (kod && nz && map.name === nz && !map.company) {
        const vals = []; ws.eachRow((row, i) => { if (i > 1) { const v = cellText(row.getCell(kod).value).trim(); if (v) vals.push(v); } });
        const uniq = new Set(vals.map((v) => v.toLowerCase())).size;
        if (vals.length && uniq >= vals.length * 0.99 && vals.filter((v) => /\p{L}{3}/u.test(v)).length >= vals.length * 0.8) { map.name = kod; map.company = nz; map.__keyed = true; }
      }
    }
    const keyed = !!map.__keyed; delete map.__keyed;
    const taken = new Set(Object.entries(map).filter(([k]) => k !== 'owner' && k !== 'bok').map(([, c]) => c));
    const extra = heads.filter((x) => x.label && !taken.has(x.col)).slice(0, 12);
    // „{pusty}”, „BRAK”, powtórzone linie i znaki z systemu („_x000D_”) → czysta wartość
    const tidy = (v) => { const t = cellText(v).replace(/_x000D_/g, '').replace(/\r/g, '').trim(); return /^(\{pusty\}|brak|-+)$/i.test(t) ? '' : t; };
    const uniqLines = (t) => [...new Set(t.split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean))].join(' / ');
    const rows = [];
    ws.eachRow((row, i) => {
      if (i === 1) return;
      const o = {};
      for (const [key, col] of Object.entries(map)) {
        const v = row.getCell(col).value;
        o[key] = key === 'when' ? v : key === 'note' || key === 'text' ? cellText(v).replace(/_x000D_/g, '').trim() : ['region', 'status', 'owner', 'bok', 'address', 'city', 'postal', 'nip', 'phone'].includes(key) ? uniqLines(tidy(v)) : cellText(v).trim();
      }
      if (extra.length) { o.__x = {}; extra.forEach((x) => { const v = uniqLines(tidy(row.getCell(x.col).value)); if (v) o.__x[x.label] = v.slice(0, 500); }); }
      rows.push(o);
    });
    return { rows, map, keyed, extra: extra.map((x) => ({ label: x.label, attr: x.attr })) };
  }
  function parseWhen(v) {
    if (v instanceof Date) { // Excel: data „lokalna” zapisana jako UTC
      return new Date(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate(), v.getUTCHours(), v.getUTCMinutes()).getTime();
    }
    if (typeof v === 'number') return Math.round((v - 25569) * 864e5 + new Date().getTimezoneOffset() * 60e3); // numer seryjny Excela
    const s = cellText(v).trim();
    let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/); // 21.11.2026 10:00
    if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 9), +(m[5] || 0)).getTime();
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 9), +(m[5] || 0)).getTime();
    return NaN;
  }

  app.post('/api/ws/:ownerId/import', auth, upload.single('file'), wrap(async (req, res) => {
    const core = getCore();
    const ownerId = req.user.id;
    core.requireSection(req.user, 'clients', true);
    if (!req.file) throw new HttpError(400, 'Wybierz plik .xlsx lub .csv');
    const mode = req.body.mode === 'add' ? 'add' : 'merge'; // merge = aktualizuj istniejących (po nazwie)
    const name = (req.file.originalname || '').toLowerCase();
    const wb = new ExcelJS.Workbook();
    try {
      if (name.endsWith('.csv')) {
        const { Readable } = require('stream');
        let text = req.file.buffer.toString('utf8').replace(/^﻿/, '');
        const first = text.split(/\r?\n/)[0] || '';
        const delimiter = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
        await wb.csv.read(Readable.from([text]), { parserOptions: { delimiter } });
      } else if (name.endsWith('.xlsx')) {
        await wb.xlsx.load(req.file.buffer);
      } else {
        throw new Error('format');
      }
    } catch {
      throw new HttpError(400, 'Nie udało się odczytać pliku. Obsługiwane: .xlsx (Excel) i .csv. Stary format .xls zapisz w Excelu jako .xlsx.');
    }

    const sheets = wb.worksheets;
    const byName = (re) => sheets.find((w) => re.test(norm(w.name)));
    const wsClients = byName(/^(klienci|clients|klient)/) || sheets[0];
    const wsTasks = byName(/^(zadania|checklista|tasks)/);
    const wsRems = byName(/^(przypomnienia|kalendarz|reminders)/);

    const C = readSheet(wsClients, ['name', 'company', 'status', 'phone', 'email', 'address', 'city', 'voivodeship', 'country', 'postal', 'website', 'contact', 'note']);
    if (!C.map || !C.map.name) throw new HttpError(400, 'W pierwszym arkuszu brakuje kolumny „Nazwa” (lub „Klient”). Pobierz szablon importu.');

    const stats = { added: 0, updated: 0, tasks: 0, reminders: 0, skipped: 0 };
    const v = core.visibleWhere(req.user);
    const existing = new Map(db.prepare(`SELECT c.id, c.name FROM clients c WHERE ${v.sql}`).all(...v.params).map((c) => [c.name.trim().toLowerCase(), c.id]));
    const fields = ['company', 'status', 'phone', 'email', 'address', 'city', 'voivodeship', 'country', 'postal', 'website'];
    const addNote = (cid, body) => { if (body) db.prepare('INSERT INTO client_notes (client_id,author_id,body,created_at,updated_at) VALUES (?,?,?,?,?)').run(cid, req.user.id, body.slice(0, 20000), now(), now()); };
    const setContact = (cid, name) => { if (name) db.prepare('UPDATE clients SET contacts=? WHERE id=?').run(JSON.stringify([{ name: name.slice(0, 120), role: '', phone: '', email: '' }]), cid); };
    const tx = db.transaction(() => {
      let pos = db.prepare('SELECT COALESCE(MAX(position),0) p FROM clients WHERE owner_id=?').get(ownerId).p;
      for (const r of C.rows) {
        const nm = (r.name || '').slice(0, 200);
        if (!nm) { stats.skipped++; continue; }
        const key = nm.toLowerCase();
        const id = mode === 'merge' ? existing.get(key) : undefined;
        if (id) {
          const set = fields.filter((f) => C.map[f] && r[f] !== undefined && r[f] !== '');
          if (set.length) db.prepare(`UPDATE clients SET ${set.map((f) => `${f}=?`).join(',')}, updated_at=? WHERE id=?`).run(...set.map((f) => (f === 'country' ? r[f].toUpperCase().slice(0, 4) : r[f].slice(0, 500))), now(), id);
          if (C.map.note && r.note && !db.prepare('SELECT 1 FROM client_notes WHERE client_id=? AND body=?').get(id, r.note)) addNote(id, r.note);
          if (C.map.contact && r.contact) setContact(id, r.contact);
          stats.updated++;
        } else {
          const vals = fields.map((f) => (f === 'country' ? ((r[f] || 'PL').toUpperCase().slice(0, 4)) : (r[f] || '').slice(0, 500)));
          const ins = db.prepare(`INSERT INTO clients (owner_id,name,note,${fields.join(',')},position,created_at,updated_at) VALUES (?,?,'',${fields.map(() => '?').join(',')},?,?,?)`)
            .run(ownerId, nm, ...vals, ++pos, now(), now());
          const nid = Number(ins.lastInsertRowid);
          existing.set(key, nid);
          if (core.roleOf(req.user) === 'bok') db.prepare('UPDATE clients SET bok_id=? WHERE id=?').run(req.user.id, nid);
          addNote(nid, r.note); setContact(nid, r.contact);
          stats.added++;
        }
      }
      const findClient = (nm) => existing.get(String(nm || '').trim().toLowerCase());
      if (wsTasks) {
        const T = readSheet(wsTasks, ['client', 'text', 'done', 'color', 'note']);
        for (const t of T.rows) {
          const cid = findClient(t.client);
          if (!cid || !t.text) continue;
          const dup = db.prepare('SELECT 1 FROM checklist_items WHERE client_id=? AND text=?').get(cid, t.text.slice(0, 500));
          if (dup) continue;
          const p = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM checklist_items WHERE client_id=?').get(cid).p;
          const done = /^(tak|yes|true|1|x|✓|zrobione)$/i.test(t.done || '') ? 1 : 0;
          db.prepare('INSERT INTO checklist_items (client_id,text,note,done,color,position,created_at) VALUES (?,?,?,?,?,?,?)')
            .run(cid, t.text.slice(0, 500), (t.note || '').slice(0, 5000), done, colorFromText(t.color), p, now());
          stats.tasks++;
        }
      }
      if (wsRems) {
        const R = readSheet(wsRems, ['client', 'when', 'title']);
        for (const r of R.rows) {
          const cid = findClient(r.client);
          const at = parseWhen(r.when);
          if (!cid || !Number.isFinite(at)) continue;
          const title = (r.title || 'Przypomnienie').slice(0, 300);
          if (db.prepare('SELECT 1 FROM reminders WHERE client_id=? AND remind_at=? AND title=?').get(cid, at, title)) continue;
          db.prepare('INSERT INTO reminders (client_id,title,remind_at,created_by,sent,created_at) VALUES (?,?,?,?,?,?)')
            .run(cid, title, at, req.user.id, at <= now() ? 1 : 0, now());
          stats.reminders++;
        }
      }
    });
    tx();
    res.json({ ok: true, ...stats });
  }));

  /* ---------- Import z podglądem: wykrywanie podobnych nazw (≥ 65%) ---------- */
  async function stripDrawings(buf) {
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(buf);
    for (const n of Object.keys(zip.files)) {
      if (/^xl\/(drawings|charts|media)\//.test(n) || /^xl\/worksheets\/_rels\//.test(n)) zip.remove(n);
      else if (/^xl\/worksheets\/sheet\d+\.xml$/.test(n)) {
        const x = await zip.file(n).async('string');
        zip.file(n, x.replace(/<(drawing|legacyDrawing|legacyDrawingHF|picture)\b[^>]*\/>/g, ''));
      }
    }
    const ct = await zip.file('[Content_Types].xml')?.async('string');
    if (ct) zip.file('[Content_Types].xml', ct.replace(/<Override[^>]*PartName="\/xl\/(drawings|charts|media)\/[^"]*"[^>]*\/>/g, ''));
    return zip.generateAsync({ type: 'nodebuffer' });
  }
  async function loadWorkbook(file) {
    const name = (file.originalname || '').toLowerCase();
    const wb = new ExcelJS.Workbook();
    try {
      if (name.endsWith('.csv')) {
        const { Readable } = require('stream');
        const text = file.buffer.toString('utf8').replace(/^﻿/, '');
        const first = text.split(/\r?\n/)[0] || '';
        const delimiter = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
        await wb.csv.read(Readable.from([text]), { parserOptions: { delimiter } });
      } else if (name.endsWith('.xlsx')) {
        try { await wb.xlsx.load(file.buffer); } catch (e) {
          // pliki z wykresami / rysunkami potrafią wywrócić odczyt – usuwamy grafikę i czytamy same dane
          await wb.xlsx.load(await stripDrawings(file.buffer));
        }
      } else throw new Error('format');
    } catch {
      throw new HttpError(400, 'Nie udało się odczytać pliku. Obsługiwane: .xlsx (Excel) i .csv. Stary format .xls zapisz w Excelu jako .xlsx.');
    }
    return wb;
  }
  // nazwa bez form prawnych i znaków – do porównań
  const LEGAL = /\b(sp(ółka|olka)?|z|o\.?o\.?|oo|s\.?a\.?|s\.?c\.?|sp\.?j\.?|sp\.?k\.?|spj|spk|ltd|gmbh|kg|ag|inc|llc|phu|fhu|pphu|ppuh|ph|fh|zph|przedsiębiorstwo|przedsiebiorstwo|firma|handlowo|usługowe|uslugowe|produkcyjne|handlowe|i)\b/g;
  const simKey = (s) => norm(String(s || '').toLowerCase().replace(/[.,]/g, ' ').replace(LEGAL, ' ')) || norm(s);
  const bigrams = (k) => { const b = new Map(); for (let i = 0; i < k.length - 1; i++) { const g = k.slice(i, i + 2); b.set(g, (b.get(g) || 0) + 1); } return b; };
  function similarity(a, b) {
    if (!a.k || !b.k) return 0;
    if (a.k === b.k) return 1;
    let inter = 0;
    for (const [g, n] of a.g) { const m = b.g.get(g); if (m) inter += Math.min(n, m); }
    let score = (2 * inter) / Math.max(1, a.k.length - 1 + b.k.length - 1);
    const [sh, lo] = a.k.length <= b.k.length ? [a.k, b.k] : [b.k, a.k];
    if (sh.length >= 4 && lo.includes(sh)) score = Math.max(score, 0.65 + 0.35 * (sh.length / lo.length));
    return score;
  }
  const prep = (name) => { const k = simKey(name); return { k, g: bigrams(k) }; };
  /** „ul. Okólna 45 05-270 Marki” → { address: 'ul. Okólna 45', postal: '05-270', city: 'Marki' } */
  const titleIfUpper = (c) => (c === c.toUpperCase() ? c.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (x, p, l) => p + l.toUpperCase()) : c);
  function splitAddress(a) {
    const t = String(a || '').replace(/\s+/g, ' ').trim();
    const m = t.match(/^(.*?)[,\s]*(\d{2}-\d{3})\s*,?\s*([^\d,][^,]*?)(?:,\s*(polska|poland))?$/i);
    if (m && m[1]) return { address: m[1].replace(/[,\s]+$/, ''), postal: m[2], city: titleIfUpper(m[3].trim()) };
    return null;
  }
  const COUNTRY_CODES = { polska: 'PL', poland: 'PL', niemcy: 'DE', germany: 'DE', deutschland: 'DE', austria: 'AT', czechy: 'CZ', slowacja: 'SK', litwa: 'LT', lotwa: 'LV',
    estonia: 'EE', ukraina: 'UA', holandia: 'NL', niderlandy: 'NL', belgia: 'BE', francja: 'FR', wlochy: 'IT', hiszpania: 'ES', wielkabrytania: 'GB', anglia: 'GB', uk: 'GB',
    irlandia: 'IE', dania: 'DK', szwecja: 'SE', norwegia: 'NO', finlandia: 'FI', szwajcaria: 'CH', wegry: 'HU', rumunia: 'RO', bulgaria: 'BG', chorwacja: 'HR', slowenia: 'SI', usa: 'US' };
  const VOIVS = ['dolnośląskie', 'kujawsko-pomorskie', 'lubelskie', 'lubuskie', 'łódzkie', 'małopolskie', 'mazowieckie', 'opolskie', 'podkarpackie', 'podlaskie', 'pomorskie', 'śląskie', 'świętokrzyskie', 'warmińsko-mazurskie', 'wielkopolskie', 'zachodniopomorskie'];
  const countryCode = (v) => { const t = String(v || '').trim(); if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase(); return COUNTRY_CODES[norm(t)] || ''; };
  /** Województwo / kraj: „Mazowieckie” → „mazowieckie”, „Zagranica (Austria)” → kraj AT, bez województwa */
  function normalizeRegion(d) {
    if (d.country) d.country = countryCode(d.country) || d.country.toUpperCase().slice(0, 2);
    const v = String(d.voivodeship || '').trim();
    if (!v) return;
    const abroad = v.match(/^(zagranica|za granic[aą]|abroad)\s*[(:-]?\s*([^)]*)\)?$/i);
    const asCountry = countryCode(abroad ? abroad[2] : v);
    if (abroad || (asCountry && asCountry !== 'PL')) { if (asCountry) d.country = asCountry; d.voivodeship = ''; return; }
    // Niemcy / Austria: „Sachsen (Saksonia)”, „Bawaria” → nazwa landu (Sachsen, Bayern)
    if (d.country && d.country !== 'PL') { const ld = landOf(d.country, v); d.voivodeship = ld || v.replace(/\s*\(.*\)\s*$/, '') || v; return; }
    const lv = v.toLowerCase().replace(/^woj(ewództwo|\.)?\s*/, '');
    const pv = VOIVS.find((x) => norm(x) === norm(lv));
    if (pv) { d.voivodeship = pv; return; }
    // brak kraju w pliku, ale w kolumnie jest land → Niemcy / Austria
    for (const cc of ['DE', 'AT']) { const ld = landOf(cc, v); if (ld && (!d.country || d.country === 'PL')) { d.country = cc; d.voivodeship = ld; return; } }
    d.voivodeship = v;
  }
  const PENDING = new Map(); // token → dane podglądu (30 min)
  const FIELDS = ['company', 'nip', 'region', 'status', 'phone', 'email', 'address', 'city', 'voivodeship', 'country', 'postal', 'website'];

  app.post('/api/import/preview', auth, upload.single('file'), wrap(async (req, res) => {
    const core = getCore();
    if (!core.feature(req.user, 'import')) throw new HttpError(403, 'Nie masz uprawnień do importu');
    if (!req.file) throw new HttpError(400, 'Wybierz plik .xlsx lub .csv');
    const wb = await loadWorkbook(req.file);
    const sheets = wb.worksheets;
    const byName = (re) => sheets.find((w) => re.test(norm(w.name)));
    const wsClients = byName(/^(klienci|clients|klient)/) || sheets[0];
    const C = readSheet(wsClients, ['name', 'company', 'nip', 'region', 'status', 'phone', 'email', 'address', 'city', 'voivodeship', 'country', 'postal', 'website', 'contact', 'note', 'owner', 'bok', 'category']);
    if (!C.map || !C.map.name) throw new HttpError(400, 'W pierwszym arkuszu brakuje kolumny „Nazwa” (lub „Klient” / „Kod”). Pobierz szablon importu.');
    // kolumna „Region” z nazwami województw / landów (starsze pliki) → to województwo, nie region handlowy
    if (C.map.region && !C.map.voivodeship) {
      const vs = C.rows.map((r) => r.region).filter(Boolean);
      const isV = (v) => VOIVS.some((x) => norm(x) === norm(String(v).replace(/^woj(ewództwo|\.)?\s*/i, ''))) || ['DE', 'AT'].some((cc) => landOf(cc, v)) || /^zagranica/i.test(v);
      if (vs.length && vs.filter(isV).length > vs.length / 2) { C.map.voivodeship = C.map.region; delete C.map.region; C.rows.forEach((r) => { r.voivodeship = r.region; delete r.region; }); }
    }
    const wsTasks = byName(/^(zadania|checklista|tasks)/);
    const wsRems = byName(/^(przypomnienia|kalendarz|reminders)/);
    const tasks = wsTasks ? readSheet(wsTasks, ['client', 'text', 'done', 'color', 'note']).rows : [];
    const rems = wsRems ? readSheet(wsRems, ['client', 'when', 'title']).rows.map((r) => ({ ...r, when: parseWhen(r.when) })) : [];
    // cała baza firmy – duplikat może należeć do innego opiekuna
    const all = db.prepare('SELECT id, name, company, nip, city, owner_id, bok_id, stage FROM clients').all().map((c) => ({ ...c, s: prep(c.name) }));
    // szybkie trafienia: ta sama nazwa / ten sam NIP (bez porównywania z całą bazą)
    const add = (m, k, c) => { if (k) (m.get(k) || m.set(k, []).get(k)).push(c); };
    const byKey = new Map(); const byNip = new Map(); const nipD = (v) => String(v || '').replace(/[^0-9]/g, '');
    all.forEach((c) => { add(byKey, norm(c.name), c); add(byNip, nipD(c.nip), c); });
    const nipInFile = new Map(); C.rows.forEach((r) => { const n = nipD(r.nip); if (n) nipInFile.set(n, (nipInFile.get(n) || 0) + 1); });
    const uname = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
    const claimed = new Set(); // klient z CRM pasuje najwyżej do jednego wiersza pliku z kodami
    const rows = [];
    const inFile = [];
    let skippedEmpty = 0;
    C.rows.forEach((r, idx) => {
      const nm = String(r.name || '').trim().slice(0, 200);
      if (!nm) { skippedEmpty++; return; }
      const s = prep(nm);
      const rn = nipD(r.nip);
      const free = (l) => (l || []).filter((c) => !claimed.has(c.id));
      let hits = [];
      if (C.keyed) {
        let c = free(byKey.get(norm(nm)))[0] || free(byKey.get(norm(r.company))).find((x) => !rn || !nipD(x.nip) || nipD(x.nip) === rn);
        if (!c && rn && nipInFile.get(rn) === 1) { const l = free(byNip.get(rn)); if (l.length === 1) [c] = l; }
        if (c) { hits = [{ c, score: 1 }]; claimed.add(c.id); }
        // podobna nazwa: tylko gdy NIP i miejscowość nie mówią, że to ktoś inny
        else {
          const s2 = r.company ? prep(r.company) : null;
          hits = all.filter((x) => !claimed.has(x.id) && !(rn && nipD(x.nip) && nipD(x.nip) !== rn) && !(x.city && r.city && norm(x.city) !== norm(r.city)))
            .map((x) => ({ c: x, score: Math.min(0.94, Math.max(similarity(s, x.s), s2 ? similarity(s2, x.s) : 0)) })).filter((x) => x.score >= 0.65);
        }
      } else hits = all.map((c) => ({ c, score: similarity(s, c.s) })).filter((x) => x.score >= 0.65);
      const matches = hits.sort((a, b) => b.score - a.score).slice(0, 3)
        .map(({ c, score }) => {
          // cudzy klient: tylko informacja, że istnieje i kto jest opiekunem – bez szczegółów
          const see = core.canSeeClient(req.user, c);
          return { id: see ? c.id : null, name: c.name, city: see ? c.city : '', score: Math.round(score * 100), owner: uname.get(c.owner_id) || '', canEdit: see && core.canEditClient(req.user, c), hidden: !see };
        });
      // plik z niepowtarzalnymi kodami: podobne nazwy w pliku to różne lokale
      const dupInFile = C.keyed ? [] : inFile.map((x) => ({ row: x.row, name: x.name, score: Math.round(similarity(s, x.s) * 100) })).filter((x) => x.score >= 65).slice(0, 2);
      inFile.push({ row: idx + 2, name: nm, s });
      const data = { name: nm };
      [...FIELDS, 'contact', 'note', 'owner', 'bok', 'category'].forEach((f) => { if (C.map[f] && r[f]) data[f] = String(r[f]).slice(0, f === 'note' ? 20000 : 500); });
      if (data.address) {
        const sp = splitAddress(data.address);
        // adres „ulica kod miasto” → ulica + kod (+ miasto, jeśli brak kolumny Miejscowość)
        if (sp && (!data.city || norm(sp.city) === norm(data.city))) { data.address = sp.address; if (!data.city) data.city = sp.city; if (!data.postal) data.postal = sp.postal; }
      }
      if (data.nip) { // „PL 558-173-18-99” → 5581731899; „DE 357071303” → DE357071303 i kraj DE
        const nc = /^\s*([A-Za-z]{2})\s*\d/.exec(data.nip)?.[1].toUpperCase(); const abroad = nc && nc !== 'PL';
        data.nip = abroad ? data.nip.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 20) : nipD(data.nip).slice(0, 20);
        if (abroad && !data.country) data.country = nc === 'EL' ? 'GR' : nc;
      }
      if (data.region) data.region = core.areas.clean(data.region);
      if (data.city && C.keyed) data.city = titleIfUpper(data.city.replace(/\s+/g, ' ')).replace(/(\s)(Nad|Pod|K|I|W|Na)(?=\s)/g, (x, p1, w) => p1 + w.toLowerCase());
      normalizeRegion(data);
      if (!data.voivodeship && data.postal) { const ap = core.areas.approx(data); if (ap?.voiv) data.voivodeship = ap.voiv; }
      rows.push({ i: rows.length, row: idx + 2, data, extra: r.__x || {}, matches, dupInFile });
    });
    const token = require('crypto').randomBytes(12).toString('hex');
    PENDING.set(token, { userId: req.user.id, rows, tasks, rems, at: Date.now() });
    for (const [k, v] of PENDING) if (Date.now() - v.at > 30 * 60e3) PENDING.delete(k);
    // dopasowanie osób z pliku (np. „PAULINA”, „GURSKI”) do kont CRM
    const users = db.prepare('SELECT id, name, login, role, is_admin FROM users').all();
    const tok = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').split(/[^a-z0-9]+/).filter(Boolean);
    function matchUser(v, preferBok) {
      const t = tok(v); if (!t.length) return null;
      const exact = users.find((u) => tok(u.name).join(' ') === t.join(' ') || tok(u.login).join(' ') === t.join(' '));
      if (exact) return exact.id;
      const score = (u) => { const ut = [...tok(u.name), ...tok(u.login)]; return t.filter((x) => ut.includes(x)).length; };
      const ranked = users.map((u) => ({ u, sc: score(u) + (preferBok && (u.role === 'bok') ? 0.5 : 0) })).filter((x) => x.sc >= 1).sort((a, b) => b.sc - a.sc);
      if (!ranked.length) return null;
      if (ranked[1] && ranked[1].sc === ranked[0].sc) return null; // niejednoznaczne – wybierze użytkownik
      return ranked[0].u.id;
    }
    const people = (key) => {
      const m = new Map();
      rows.forEach((r) => { const v = String(r.data[key] || '').trim(); if (v) m.set(v, (m.get(v) || 0) + 1); });
      return [...m].map(([value, count]) => ({ value, count, userId: matchUser(value, key === 'bok') }));
    };
    // podgląd przypisania wg regionów (gdy administrator ustawił regiony i opiekunów)
    let regions = null;
    if (core.regions?.configured() && core.feature(req.user, 'changeOwner')) {
      const um = new Map(users.map((u) => [u.id, u.name]));
      const by = {}; let unknown = 0;
      rows.forEach((r) => { const id = core.regions.ownerForData(r.data); if (id) by[um.get(id) || '?'] = (by[um.get(id) || '?'] || 0) + 1; else unknown++; });
      regions = { by, unknown };
    }
    // regiony z pliku: ile kontrahentów i które konto je prowadzi
    let areas = null;
    if (C.map.region) {
      const cnt = new Map(); rows.forEach((r) => { if (r.data.region) { r.data.region = core.areas.resolve(r.data.region); cnt.set(r.data.region, (cnt.get(r.data.region) || 0) + 1); } });
      areas = [...cnt].sort((a, b) => a[0].localeCompare(b[0], 'pl', { numeric: true })).map(([name, count]) => ({ name, count, owner: uname.get(core.areas.ownerOf(name)) || '' }));
    }
    const extra = (C.extra || []).map((x) => ({ ...x, count: rows.filter((r) => r.extra[x.label]).length })).filter((x) => x.count);
    res.json({ token, regions, areas, extra, keyed: C.keyed, owners: people('owner'), boks: people('bok'), rows: rows.map(({ i, row, data, matches, dupInFile }) => ({ i, row, name: data.name, city: data.city || '', phone: data.phone || '', matches, dupInFile })),
      skippedEmpty, tasks: tasks.length, reminders: rems.length, columns: Object.keys(C.map) });
  }));

  app.post('/api/import/commit', auth, wrap((req, res) => {
    const core = getCore();
    if (!core.feature(req.user, 'import')) throw new HttpError(403, 'Nie masz uprawnień do importu');
    const b = req.body || {};
    const p = PENDING.get(String(b.token || ''));
    if (!p || p.userId !== req.user.id) throw new HttpError(400, 'Podgląd importu wygasł – wczytaj plik ponownie');
    const stage = b.stage === 'lead' ? 'lead' : 'client';
    core.requireSection(req.user, stage === 'lead' ? 'leads' : 'clients', true);
    const group = typeof b.group === 'string' ? b.group.slice(0, 30) : '';
    const ownerId = b.ownerId && core.feature(req.user, 'changeOwner') ? Number(b.ownerId) : req.user.id;
    const bokId = b.bokId && (core.feature(req.user, 'changeOwner') || core.roleOf(req.user) === 'bok') ? Number(b.bokId) : (core.roleOf(req.user) === 'bok' ? req.user.id : null);
    const overwrite = b.overwrite === true;
    // dane adresowe z pliku (ulica, kod, miejscowość, województwo / land, kraj) zastępują wpisane – np. poprawiony plik adresów
    const ADDR = ['address', 'postal', 'city', 'voivodeship', 'country'];
    const overwriteAddr = b.overwriteAddr === true;
    const decisions = b.decisions || {};
    const canPeople = core.feature(req.user, 'changeOwner');
    const userOk = (id) => (id && db.prepare('SELECT 1 FROM users WHERE id=?').get(Number(id)) ? Number(id) : null);
    const ownerMap = canPeople && b.ownerMap && typeof b.ownerMap === 'object' ? b.ownerMap : {};
    const bokMap = (canPeople || core.roleOf(req.user) === 'bok') && b.bokMap && typeof b.bokMap === 'object' ? b.bokMap : {};
    const peopleExisting = b.peopleExisting !== false;
    // kategoria asortymentu: z kolumny „Kategoria” w pliku (nowe nazwy dopisują się same) albo wybrana w oknie importu
    const catAll = typeof b.category === 'string' ? b.category.slice(0, 30) : '';
    const catFor = (d) => (d.category ? core.ensureCategory(d.category) : catAll);
    const byRegion = b.byRegion === true && canPeople && core.regions?.configured();
    // opiekun: z kolumny „Opiekun” w pliku → wg regionu (województwo / kod / mapa) → wybrany w oknie importu
    const areaOwner = canPeople && b.byArea !== false ? new Map(core.areas.list().filter((a) => a.ownerId).map((a) => [a.name, a.ownerId])) : new Map();
    const ownerFor = (d) => areaOwner.get(d.region) || userOk(ownerMap[String(d.owner || '').trim()]) || (byRegion ? userOk(core.regions.ownerForData(d)) : null);
    const bokFor = (d) => userOk(bokMap[String(d.bok || '').trim()]);
    // pozostałe kolumny pliku (np. Trasa, Teren, Handlowiec) → własne pola klienta; nowe pole dodaje administrator
    const xcols = new Map();
    if (Array.isArray(b.extra) && b.extra.length) {
      const cols = core.getConfig().columns.slice(); let added = false;
      b.extra.slice(0, 12).forEach((l) => {
        // „Handlowiec” / „Opiekun” z pliku to tylko informacja – nie mylić z opiekunem ustawionym w CRM
        const label = { handlowiec: 'Handlowiec (z pliku)', opiekun: 'Opiekun BOK (z pliku)' }[norm(l)] || String(l).slice(0, 40); let c = cols.find((x) => norm(x.name) === norm(label));
        if (!c && core.isAdmin(req.user) && cols.length < 40) { c = { key: `x_${norm(label).slice(0, 24)}`, name: label === label.toUpperCase() ? label.charAt(0) + label.slice(1).toLowerCase() : label, type: 'text', options: [], inTable: false }; cols.push(c); added = true; }
        if (c) xcols.set(String(l), c);
      });
      if (added) core.setSetting('columns', cols);
    }
    const setExtra = (id, x, over) => {
      if (!xcols.size || !x) return;
      const cur = JSON.parse(db.prepare('SELECT custom FROM clients WHERE id=?').get(id)?.custom || '{}'); let ch = false;
      xcols.forEach((c, l) => { if (x[l] && (over || !cur[c.key])) { cur[c.key] = c.type === 'number' ? Number(x[l]) || 0 : x[l]; ch = true; } });
      if (ch) db.prepare('UPDATE clients SET custom=? WHERE id=?').run(JSON.stringify(cur), id);
    };
    const stats = { added: 0, updated: 0, skipped: 0, tasks: 0, reminders: 0 };
    const nameToId = new Map();
    const t = now();
    const addNote = (cid, body) => { if (body) db.prepare('INSERT INTO client_notes (client_id,author_id,body,created_at,updated_at) VALUES (?,?,?,?,?)').run(cid, req.user.id, body.slice(0, 20000), t, t); };
    db.transaction(() => {
      for (const r of p.rows) {
        const dec = String(decisions[r.i] ?? (r.matches.length || r.dupInFile.length ? 'skip' : 'add'));
        const d = r.data;
        if (dec === 'skip') { stats.skipped++; continue; }
        if (dec.startsWith('update:')) {
          const id = Number(dec.slice(7));
          const c = core.clientById(id);
          if (!c || !core.canEditClient(req.user, c)) { stats.skipped++; continue; }
          const set = FIELDS.filter((f) => d[f] && (overwrite || f === 'region' || (overwriteAddr && ADDR.includes(f)) || !String(c[f] || '').trim() || (f === 'country' && (c[f] || 'PL') === 'PL')));
          if (set.length) db.prepare(`UPDATE clients SET ${set.map((f) => `${f}=?`).join(',')}, updated_at=? WHERE id=?`).run(...set.map((f) => (f === 'country' ? d[f].toUpperCase().slice(0, 4) : d[f])), t, id);
          setExtra(id, r.extra, overwrite);
          { const ck = catFor(d); if (ck && (overwrite || !c.category)) db.prepare('UPDATE clients SET category=?, updated_at=? WHERE id=?').run(ck, t, id); }
          if (peopleExisting) {
            const o = ownerFor(d); const k = bokFor(d);
            if (o && o !== c.owner_id) db.prepare('UPDATE clients SET owner_id=?, updated_at=? WHERE id=?').run(o, t, id);
            if (k && (overwrite || !c.bok_id)) db.prepare('UPDATE clients SET bok_id=?, updated_at=? WHERE id=?').run(k, t, id);
          }
          if (d.contact) {
            const cts = JSON.parse(c.contacts || '[]');
            if (!cts.some((x) => x.name === d.contact)) db.prepare('UPDATE clients SET contacts=? WHERE id=?').run(JSON.stringify([...cts, { name: d.contact.slice(0, 120), role: '', phone: '', email: '' }]), id);
          }
          if (d.note && !db.prepare('SELECT 1 FROM client_notes WHERE client_id=? AND body=?').get(id, d.note)) addNote(id, d.note);
          nameToId.set(d.name.toLowerCase(), id);
          stats.updated++;
          continue;
        }
        const vals = FIELDS.map((f) => (f === 'country' ? (d[f] || 'PL') : d[f] || ''));
        const ins = db.prepare(`INSERT INTO clients (owner_id,name,note,stage,group_key,bok_id,${FIELDS.join(',')},created_at,updated_at) VALUES (?,?,'',?,?,?,${FIELDS.map(() => '?').join(',')},?,?)`)
          .run(ownerFor(d) || ownerId, d.name, stage, group, bokFor(d) || bokId, ...vals, t, t);
        const nid = Number(ins.lastInsertRowid);
        setExtra(nid, r.extra, true);
        { const ck = catFor(d); if (ck) db.prepare('UPDATE clients SET category=? WHERE id=?').run(ck, nid); }
        if (d.contact) db.prepare('UPDATE clients SET contacts=? WHERE id=?').run(JSON.stringify([{ name: d.contact.slice(0, 120), role: '', phone: '', email: '' }]), nid);
        addNote(nid, d.note);
        nameToId.set(d.name.toLowerCase(), nid);
        stats.added++;
      }
      const findClient = (nm) => nameToId.get(String(nm || '').trim().toLowerCase());
      for (const x of p.tasks) {
        const cid = findClient(x.client);
        if (!cid || !x.text) continue;
        if (db.prepare('SELECT 1 FROM checklist_items WHERE client_id=? AND text=?').get(cid, x.text.slice(0, 500))) continue;
        const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM checklist_items WHERE client_id=?').get(cid).p;
        db.prepare('INSERT INTO checklist_items (client_id,text,note,done,color,position,created_at) VALUES (?,?,?,?,?,?,?)')
          .run(cid, x.text.slice(0, 500), (x.note || '').slice(0, 5000), /^(tak|yes|true|1|x|✓|zrobione)$/i.test(x.done || '') ? 1 : 0, colorFromText(x.color), pos, t);
        stats.tasks++;
      }
      for (const x of p.rems) {
        const cid = findClient(x.client);
        if (!cid || !Number.isFinite(x.when)) continue;
        const title = (x.title || 'Przypomnienie').slice(0, 300);
        if (db.prepare('SELECT 1 FROM reminders WHERE client_id=? AND remind_at=? AND title=?').get(cid, x.when, title)) continue;
        db.prepare('INSERT INTO reminders (client_id,title,remind_at,created_by,sent,created_at) VALUES (?,?,?,?,?,?)').run(cid, title, x.when, req.user.id, x.when <= t ? 1 : 0, t);
        stats.reminders++;
      }
    })();
    PENDING.delete(String(b.token));
    res.json({ ok: true, ...stats });
  }));
};
