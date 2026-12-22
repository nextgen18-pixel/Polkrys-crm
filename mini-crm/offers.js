'use strict';
/**
 * Oferty handlowe:
 *  - katalog produktów (z pliku Excel; start: kartony do pizzy), filtry rozmiarów i opakowań
 *  - oferta z wybranych produktów: cena + jednostka (SZT / OP 50 / OP 100), ilość opcjonalnie
 *  - oferta z gotowego cennika Excel (import) – wynik jako Excel w layoucie Polkrys albo PDF
 *  - okna treści dodatkowej (tytuł, treść, zdjęcie), stałe szablony dodawane do każdej oferty
 *  - ustawienia ofert (nagłówek, znaczki, stopka, dane firmy) – wpisuje się raz, powielają się
 *  - PDF: HTML → Chromium (puppeteer-core), Excel: exceljs
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const ExcelJS = require('exceljs');

const ASSETS = path.join(__dirname, 'offer-assets');
const BRAND = path.join(__dirname, 'public', 'brand');

/* ---------- Skróty w nazwach kartonów (np. BBSK) ----------
 * 1. litera – fala tektury: E albo B
 * środek    – kolor: BS = biało-szary (biały na zewnątrz, szary wewnątrz), SS = szaro-szary
 * ostatnia  – rogi: K = proste (kwadratowe), Ś = ścięte                                     */
const WAVES = { E: 'fala E', B: 'fala B' };
const COLORS_BOX = { BS: 'biało-szary', SS: 'szaro-szary' };
const CORNERS = { K: 'rogi proste', 'Ś': 'rogi ścięte' };
function decodeCode(code) {
  if (!code || code.length < 3) return null;
  const wave = WAVES[code[0]]; const corner = CORNERS[code[code.length - 1]];
  if (!wave || !corner) return null;
  const mid = code.slice(1, -1);
  if (!COLORS_BOX[mid]) return null; // nieznane skróty (np. ESScK, EBBK, ESCŚ) – pomijamy
  return { code, wave, color: COLORS_BOX[mid] || null, colorCode: mid, corner, text: [wave, COLORS_BOX[mid] || null, corner].filter(Boolean).join(' · ') };
}
const LEGEND_EXAMPLES = ['EBSK', 'EBSŚ', 'ESSK', 'ESSŚ', 'BBSK', 'BBSŚ', 'BSSK', 'BSSŚ'];

/* ---------- Rozpoznawanie produktu z nazwy ---------- */
/** tektura lita: grupa / podgrupa / rozmiar z nazwy (np. „Tacka cukiernicza 160/200 4xA250 OZ” → Tacki / Tacki cukiernicze / 160/200) */
const LITA_GROUPS = [
  [/^talerz g[łl]ęboki/i, 'Talerze', 'Talerze głębokie'], [/^talerz/i, 'Talerze', 'Talerze płaskie'],
  [/^tacka cukiernicza/i, 'Tacki', 'Tacki cukiernicze'], [/^tacka muszelka/i, 'Tacki', 'Tacki muszelki'], [/^tacka prostok/i, 'Tacki', 'Tacki prostokątne'],
  [/^tacka g[łl]ęboka/i, 'Tacki', 'Tacki głębokie'], [/^tacka/i, 'Tacki', 'Inne tacki'],
  [/^podk[łl]ad cukierniczy/i, 'Podkłady', 'Podkłady cukiernicze'], [/^podk[łl]ad/i, 'Podkłady', 'Inne podkłady'],
  [/^tort z klap/i, 'Pudełka na tort', 'Tort z klapą'], [/^tort z r[ąa]czk/i, 'Pudełka na tort', 'Tort z rączką'], [/^tort/i, 'Pudełka na tort', 'Inne'],
  [/^pude[łl]ko cukiernicze/i, 'Pudełka', 'Pudełka cukiernicze'], [/^pude[łl]ko/i, 'Pudełka', 'Inne pudełka'],
  [/^szufelka/i, 'Szufelki', ''], [/^p[óo][łl]misek/i, 'Półmiski', ''], [/^wieczko/i, 'Wieczka', ''], [/^tr[óo]jk[ąa]t/i, 'Trójkąty', ''], [/^torba/i, 'Torby', ''],
];
function litaTree(n) {
  const g = LITA_GROUPS.find(([re]) => re.test(n)) || [null, n.split(' ')[0], ''];
  const m = n.match(/\b(\d{2,4}(?:\(\d{2,4}\))?(?:\/\d{2,4}){0,2}(?:\+\d+)?)(?=\s|$)/);
  const size = m ? m[1] : '';
  const parts = size.replace(/\(.*?\)/, '').replace(/\+.*/, '').split('/').filter(Boolean);
  const label = !size ? '' : parts.length === 1 ? `Ø ${parts[0]} mm` : `${parts.join('×')} mm`;
  return { group: g[1], sub: g[2], size, label };
}
/** tektura falista (pudełka z kalkulatora kartonów: pączki, ciastka, torty, hamburgery…) – rozpoznawane po „biało/szare” albo „Hamburger” */
const isFalista = (n) => /^hamburger/i.test(n) || /bia[łl]o\/szar/i.test(n);
const FALISTA_TYPES = [
  [/pączek|paczek/i, 'Kartony na pączki'], [/ciastko|pty[śs]|emma/i, 'Kartony na ciastka i ptysie'],
  [/^tort/i, 'Kartony na torty'], [/^hamburger/i, 'Hamburgery'], [/pier[óo]g/i, 'Kartony na pierogi'], [/./, 'Pudełka cukiernicze'],
];
function falistaTree(n) {
  const group = FALISTA_TYPES.find(([re]) => re.test(n))[1];
  let sub = '';
  if (/^tort z klap/i.test(n)) sub = 'Z klapą'; else if (/^tort z r[ąa]czk/i.test(n)) sub = 'Z rączką';
  else if (group === 'Kartony na pączki') { const w = (n.match(/Pączek([\p{L}\d]*)/iu) || [])[1] || ''; sub = w ? w.replace(/(\p{Ll})(\p{Lu}|\d)/gu, '$1 $2').replace(/^./, (c) => c.toUpperCase()) : 'Inne'; }
  return { ...litaTree(n), group, sub };
}
function productMeta(name) {
  const n = String(name || '');
  const m3 = n.match(/(\d{2,4})\/(\d{2,4})\/(\d{2,4})/);
  const m2 = !m3 && n.match(/(\d{3})\/(\d{2,3})/);
  let size = ''; let sizeCm = null;
  if (m3) size = `${+m3[1] / 10}×${+m3[2] / 10}×${+m3[3] / 10} cm`.replace(/\./g, ',');
  else if (m2) { sizeCm = Math.round(+m2[1] / 10); size = `${sizeCm} cm · ${+m2[2]} mm`; } else {
    const t = n.match(/^(Talerz|Trójkąt|Tacka)\D*(\d{3})\b/i);
    if (t) { sizeCm = Math.round(+t[2] / 10); size = `${sizeCm} cm`; }
    const r = n.match(/(\d{2,3})mm\/(\d{1,3})m/);
    if (r) size = `${r[1]} mm × ${r[2]} m`;
  }
  // opakowanie: „A100” = 100 szt. w opakowaniu; „10xA100” (OZ) = 10 opakowań po 100 szt. w kartonie
  let pack = null; let carton = null;
  const px = n.match(/(\d+)\s*x\s*A?(\d+)/i);
  if (px) { carton = +px[1]; pack = +px[2]; } else { const a = n.match(/\bA(\d+)\b/); if (a) pack = +a[1]; }
  let category;
  if (/^pizza/i.test(n)) category = `Kartony do pizzy${sizeCm ? ` ${sizeCm} cm` : ''}`;
  else { const c = n.match(/^\D+?(?=\s\d|\s*$)/); category = c ? c[0].trim() : n.split(' ')[0]; if (/^talerz/i.test(category)) category = 'Talerze'; }
  const descBase0 = /^pizza/i.test(n) && m2 ? `karton ${sizeCm} cm, wys. ${+m2[2]} mm` : size;
  // domyślna liczba sztuk w opakowaniu (do zmiany w ofercie):
  //  – kartony od 40 cm wzwyż: 50 szt.
  //  – kartony, których skrót po wymiarach zaczyna się na „B” (np. BBSK, BSSŚ): 50 szt.
  const code = (n.match(/\d{3}\/\d{2,3}\s+([A-ZĄĆĘŁŃÓŚŹŻ][A-Za-zĄĆĘŁŃÓŚŹŻ]{2,5})(?=\s|$)/u) || [])[1] || '';
  const dec = decodeCode(code);
  const pizza = /^pizza/i.test(n);
  const defaultPack = pizza && ((sizeCm && sizeCm >= 40) || code.startsWith('B')) ? 50 : pack;
  // drzewko kategorii: główna → grupa → podgrupa → rozmiar
  const fal = !pizza && isFalista(n);
  const t = fal ? falistaTree(n) : litaTree(n);
  const main = pizza ? 'Kartony na pizzę' : fal ? 'Tektura falista' : 'Tektura lita';
  // kartony na pizzę: rogi proste (K) / ścięte (Ś) wg ostatniej litery skrótu (EBSK, BBSŚ, ESScK-A100, „380g ESSK”), potem rozmiar w cm, potem wysokość
  const cc = pizza ? (n.replace(/^Pizza\s+\d{3}\/\d{2,3}/i, '').match(/(?:^|\s)([EB][A-Za-zĄĆĘŁŃÓŚŹŻ]{2,5})(?=[\s-]|$)/u) || [])[1] || '' : '';
  const group = pizza ? (cc.slice(-1) === 'Ś' ? 'Rogi ścięte (Ś)' : 'Rogi proste (K)') : t.group;
  const sub = pizza ? (sizeCm ? `${sizeCm} cm` : 'inne') : t.sub;
  const sizeKey = pizza ? (m2 ? `${+m2[2]} mm` : '') : t.size;
  const sizeLabel = pizza ? size : t.label;
  const descBase = pizza ? [descBase0, dec?.text].filter(Boolean).join(' · ') : t.label; // opakowanie i karton dopisywane w ofercie (karton może być zmieniony)
  return { size: pizza ? size : t.label, sizeCm, pack, carton, defaultPack, code, codeInfo: dec, category: pizza ? category : (sub || group), catLabel: pizza ? `Kartony na pizzę – ${group.replace('Rogi', 'rogi')}` : (sub || group), main, group, sub, sizeKey, sizeLabel, descBase, desc: [descBase, pizza && defaultPack ? `op. ${defaultPack} szt.` : ''].filter(Boolean).join(' · ') };
}

const DEFAULT_SETTINGS = {
  heroTitle: 'Kartony na pizzę\ndla {klient}',
  heroText: 'Przygotowaliśmy dla Państwa ofertę opakowań dopasowanych do rozmiarów Państwa pizz – z tektury falistej, sztywnych, trzymających ciepło i gotowych do nadruku logo.',
  pricelistTitle: 'Cennik opakowań\ndla {klient}',
  pricelistText: 'Indywidualne ceny dla Państwa firmy – {pozycje} pozycji.',
  badges: ['produkcja w Polsce', 'szybka dostawa', 'nadruk logo'],
  city: 'Kraków',
  validDays: 14,
  signText: 'Zapraszam do kontaktu – chętnie przygotuję próbki.',
  companyName: 'POLKRYS',
  companyLine: 'producent opakowań z tektury',
  companyDetails: 'www.polkrys.pl',
  footerNote: 'Ceny netto, do cen należy doliczyć VAT 23%.',
  vat: 23,
  contactPhone: {},
  contactEmail: {},
};

const { check: offerCheck } = require('./offer-check');

module.exports = function offers({ app, db, auth, wrap, HttpError, now, getCore, UPLOAD_DIR }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS offer_products (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS offer_images (id INTEGER PRIMARY KEY, stored_name TEXT NOT NULL, mime TEXT NOT NULL, created_by INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS offer_blocks (id INTEGER PRIMARY KEY, title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', image_id INTEGER,
      style TEXT NOT NULL DEFAULT 'info', sticky INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0, created_by INTEGER, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS offers (id INTEGER PRIMARY KEY, number TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'products', client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      client_name TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', valid_until TEXT NOT NULL DEFAULT '', owner_id INTEGER, data TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  `);
  const core = () => getCore();
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const jparse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
  // produkty dodane ręcznie w CRM: kategoria, pakowanie i opis zapisane w `extra` (JSON) – nadpisują to, co wynika z nazwy
  if (!db.prepare('PRAGMA table_info(offer_products)').all().some((c) => c.name === 'extra')) db.exec('ALTER TABLE offer_products ADD COLUMN extra TEXT');
  const applyExtra = (m, x) => {
    if (!x) return m;
    const sub = x.sub || ''; const size = x.size || '';
    return { ...m, main: x.main || m.main, group: x.group || m.group, sub, sizeKey: size, sizeLabel: size, size, pack: x.pack || null, defaultPack: x.pack || null, carton: x.carton || null,
      category: sub || x.group || m.category, catLabel: sub || x.group || m.catLabel, descBase: [size, x.desc].filter(Boolean).join(' · '), desc: [size, x.desc].filter(Boolean).join(' · '), own: true, extra: x };
  };
  const metaOf = (name) => applyExtra(productMeta(name), jparse(db.prepare('SELECT extra FROM offer_products WHERE name=?').get(String(name || ''))?.extra, null));
  // katalog startowy: kartony na pizzę
  if (!db.prepare('SELECT COUNT(*) n FROM offer_products').get().n) {
    const seed = jparse(fs.readFileSync(path.join(__dirname, 'seed', 'produkty-pizza.json'), 'utf8'), []);
    const ins = db.prepare('INSERT OR IGNORE INTO offer_products (name, created_at) VALUES (?,?)');
    db.transaction(() => seed.forEach((n) => ins.run(String(n).slice(0, 300), now())))();
  }
  // tektura lita (talerze, tacki, podkłady, pudełka na tort…) – dokładane jednorazowo do istniejącego katalogu
  if (!core().getSetting('seed_lita_v1', false)) {
    const seed = jparse(fs.readFileSync(path.join(__dirname, 'seed', 'produkty-lita.json'), 'utf8'), []);
    const ins = db.prepare('INSERT INTO offer_products (name, created_at) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET active=1');
    db.transaction(() => seed.forEach((n) => ins.run(String(n).slice(0, 300), now())))();
    core().setSetting('seed_lita_v1', true);
  }
  // tektura falista – produkty z kalkulatora kartonów (pączki, ciastka, torty, hamburgery…)
  if (!core().getSetting('seed_falista_v1', false)) {
    const seed = jparse(fs.readFileSync(path.join(__dirname, 'seed', 'kalkulator-falista.json'), 'utf8'), []);
    const ins = db.prepare('INSERT INTO offer_products (name, created_at) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET active=1');
    db.transaction(() => seed.forEach((r) => { const n = String(r.code || r.name || '').trim(); if (n) ins.run(n.slice(0, 300), now()); }))();
    core().setSetting('seed_falista_v1', true);
  }
  const need = (req, edit) => core().requireSection(req.user, 'offers', edit);
  const settings = () => ({ ...DEFAULT_SETTINGS, ...core().getSetting('offer_settings', {}) });

  /* ---------- Pliki ---------- */
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
  function saveImage(file, userId) {
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)) throw new HttpError(400, 'Zdjęcie musi być w formacie JPG, PNG lub WEBP');
    const stored = crypto.randomBytes(16).toString('hex');
    fs.writeFileSync(path.join(UPLOAD_DIR, stored), file.buffer);
    return Number(db.prepare('INSERT INTO offer_images (stored_name, mime, created_by, created_at) VALUES (?,?,?,?)').run(stored, file.mimetype, userId, now()).lastInsertRowid);
  }
  const imageRow = (id) => (id ? db.prepare('SELECT * FROM offer_images WHERE id=?').get(Number(id)) : null);
  app.get('/api/offers/images/:id', auth, wrap((req, res) => {
    need(req, false);
    const im = imageRow(req.params.id);
    if (!im) throw new HttpError(404, 'Brak zdjęcia');
    res.setHeader('Content-Type', im.mime); res.setHeader('Cache-Control', 'private, max-age=86400');
    fs.createReadStream(path.join(UPLOAD_DIR, im.stored_name)).pipe(res);
  }));
  app.post('/api/offers/images', auth, upload.single('file'), wrap((req, res) => {
    need(req, true);
    if (!req.file) throw new HttpError(400, 'Wybierz zdjęcie');
    res.json({ id: saveImage(req.file, req.user.id) });
  }));

  /* ---------- Katalog produktów ---------- */
  app.get('/api/offers/products', auth, wrap((req, res) => {
    need(req, false);
    res.json(db.prepare('SELECT id, name, extra FROM offer_products WHERE active=1 ORDER BY name COLLATE NOCASE').all().map(({ extra, ...p }) => ({ ...p, ...applyExtra(productMeta(p.name), jparse(extra, null)) })));
  }));
  /** Nowy produkt dodany ręcznie (z zakładki oferty): nazwa + kategoria w drzewku + pakowanie */
  const cleanExtra = (b) => {
    const main = ['Kartony na pizzę', 'Tektura falista', 'Tektura lita'].includes(b.main) ? b.main : 'Tektura lita';
    const int = (v) => (Number(v) >= 1 ? Math.min(100000, Math.round(Number(v))) : null);
    const x = { main, group: str(b.group, 80).trim(), sub: str(b.sub, 80).trim(), size: str(b.size, 80).trim(), pack: int(b.pack), carton: int(b.carton), desc: str(b.desc, 200).trim() };
    if (!x.group) throw new HttpError(400, 'Wpisz grupę (np. Tacki, Kartony na pączki)');
    return x;
  };
  app.post('/api/offers/products', auth, wrap((req, res) => {
    need(req, true);
    const name = str(req.body?.name, 300).trim(); if (!name) throw new HttpError(400, 'Wpisz nazwę produktu');
    const ex = db.prepare('SELECT id, active FROM offer_products WHERE name=?').get(name);
    if (ex && ex.active) throw new HttpError(400, 'Produkt o takiej nazwie już jest w katalogu');
    const x = cleanExtra(req.body || {});
    if (ex) db.prepare('UPDATE offer_products SET active=1, extra=? WHERE id=?').run(JSON.stringify(x), ex.id);
    else db.prepare('INSERT INTO offer_products (name, active, created_at, extra) VALUES (?,1,?,?)').run(name, now(), JSON.stringify(x));
    const p = db.prepare('SELECT id, name, extra FROM offer_products WHERE name=?').get(name);
    res.json({ id: p.id, name: p.name, ...applyExtra(productMeta(p.name), x) });
  }));
  app.patch('/api/offers/products/:id(\\d+)', auth, wrap((req, res) => {
    need(req, true);
    const p = db.prepare('SELECT * FROM offer_products WHERE id=?').get(Number(req.params.id)); if (!p) throw new HttpError(404, 'Nie znaleziono produktu');
    const name = str(req.body?.name, 300).trim() || p.name;
    if (name !== p.name && db.prepare('SELECT 1 FROM offer_products WHERE name=? AND id<>?').get(name, p.id)) throw new HttpError(400, 'Produkt o takiej nazwie już jest w katalogu');
    const x = cleanExtra(req.body || {});
    db.prepare('UPDATE offer_products SET name=?, extra=? WHERE id=?').run(name, JSON.stringify(x), p.id);
    res.json({ id: p.id, name, ...applyExtra(productMeta(name), x) });
  }));
  app.delete('/api/offers/products/:id(\\d+)', auth, wrap((req, res) => {
    need(req, true);
    db.prepare('UPDATE offer_products SET active=0 WHERE id=?').run(Number(req.params.id));
    res.json({ ok: true });
  }));
  /** Import listy produktów z Excela (pierwsza kolumna = nazwa); mode=replace zastępuje listę */
  app.post('/api/offers/products/import', auth, upload.single('file'), wrap(async (req, res) => {
    need(req, true);
    if (!req.file) throw new HttpError(400, 'Wybierz plik .xlsx');
    const rows = await readPriceSheet(req.file);
    const names = [...new Set(rows.map((r) => r.name).filter(Boolean))];
    if (!names.length) throw new HttpError(400, 'Nie znaleziono nazw produktów w pierwszej kolumnie');
    db.transaction(() => {
      if (req.body.mode === 'replace') db.exec('UPDATE offer_products SET active=0');
      if (req.body.mode === 'category') { // podmień tylko kategorie z pliku (np. sama tektura lita) – reszta katalogu zostaje
        const mains = new Set(names.map((n) => productMeta(n).main)); const off = db.prepare('UPDATE offer_products SET active=0 WHERE id=?');
        db.prepare('SELECT id, name FROM offer_products WHERE active=1').all().forEach((p) => { if (mains.has(productMeta(p.name).main)) off.run(p.id); });
      }
      const st = db.prepare('INSERT INTO offer_products (name, active, created_at) VALUES (?,1,?) ON CONFLICT(name) DO UPDATE SET active=1');
      names.forEach((n) => st.run(n.slice(0, 300), now()));
    })();
    res.json({ ok: true, count: names.length, mains: [...new Set(names.map((n) => productMeta(n).main))] });
  }));

  /** Odczyt arkusza cennika: Nazwa | Cena | Waluta (nagłówki rozpoznawane, kolejność dowolna) */
  async function readPriceSheet(file) {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(file.buffer); } catch {
      throw new HttpError(400, 'Nie udało się odczytać pliku – zapisz go w Excelu jako .xlsx');
    }
    const ws = wb.worksheets.find((w) => w.rowCount > 1) || wb.worksheets[0];
    if (!ws) return [];
    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z]/g, '');
    const head = {};
    ws.getRow(1).eachCell((c, col) => {
      const h = norm(c.text);
      if (!head.name && /^(nazwa|produkt|towar|nazwaproduktu|nazwatowaru|asortyment|name)$/.test(h)) head.name = col;
      else if (!head.price && /^(cena|cenanetto|netto|price|cenaop|cenazaop)/.test(h)) head.price = col;
      else if (!head.cur && /^(waluta|currency)$/.test(h)) head.cur = col;
    });
    const hasHeader = !!(head.name || head.price);
    head.name ||= 1;
    const out = [];
    ws.eachRow((r, i) => {
      if (i === 1 && hasHeader) return;
      const name = String(r.getCell(head.name).text || '').trim();
      if (!name) return;
      let price = null;
      const pc = head.price ? r.getCell(head.price) : null;
      if (pc) { const v = pc.value?.result ?? pc.value; price = typeof v === 'number' ? v : Number(String(pc.text).replace(/\s/g, '').replace(',', '.').replace(/[^\d.-]/g, '')); }
      // waluta: kolumna z nagłówkiem albo pierwsza komórka z tekstem „PLN/EUR…” za ceną
      let cur = head.cur ? String(r.getCell(head.cur).text).trim() : '';
      if (!cur && head.price) { const t = String(r.getCell(head.price + 1).text).trim(); if (/^[A-Z]{3}$/.test(t)) cur = t; }
      out.push({ name: name.slice(0, 300), price: Number.isFinite(price) ? Math.round(price * 100) / 100 : null, currency: cur || 'PLN' });
    });
    return out;
  }
  app.post('/api/offers/pricelist/preview', auth, upload.single('file'), wrap(async (req, res) => {
    need(req, true);
    if (!req.file) throw new HttpError(400, 'Wybierz plik .xlsx');
    const rows = await readPriceSheet(req.file);
    if (!rows.length) throw new HttpError(400, 'Plik nie zawiera pozycji');
    res.json({ fileName: req.file.originalname, items: rows.map((r) => ({ ...r, ...productMeta(r.name), skip: r.price === null || r.price < 0.1 })) });
  }));

  /* ---------- Ustawienia ofert (wpisywane raz) ---------- */
  app.get('/api/offers/settings', auth, wrap((req, res) => { need(req, false); res.json(settings()); }));
  /* Zdjęcia-szablony kartonów do mockupów: zdjęcie pustego kartonu + 4 rogi wieka (tył-lewy, tył-prawy, przód-prawy, przód-lewy) */
  app.get('/api/offers/mockups', auth, wrap((req, res) => { need(req, false); res.json(core().getSetting('offer_mockups', [])); }));
  app.put('/api/offers/mockups', auth, wrap((req, res) => {
    need(req, true);
    const list = (Array.isArray(req.body?.mockups) ? req.body.mockups : []).slice(0, 40).map((m) => ({
      id: String(m.id || '').replace(/[^\w-]/g, '').slice(0, 30) || `m${Date.now().toString(36)}`,
      name: String(m.name || 'Karton').slice(0, 60), corner: m.corner === 'Ś' ? 'Ś' : m.corner === 'K' ? 'K' : '',
      imageId: Number(m.imageId) || null, w: Number(m.w) || 0, h: Number(m.h) || 0,
      minCm: Number(m.minCm) || null, maxCm: Number(m.maxCm) || null,
      quad: Array.isArray(m.quad) && m.quad.length === 4 ? m.quad.map((q) => [Number(q[0]) || 0, Number(q[1]) || 0]) : null,
    })).filter((m) => m.imageId && imageRow(m.imageId));
    core().setSetting('offer_mockups', list);
    res.json(list);
  }));
  app.put('/api/offers/settings', auth, wrap((req, res) => {
    need(req, true);
    const b = req.body || {}; const cur = settings();
    const out = { ...cur };
    ['heroTitle', 'heroText', 'pricelistTitle', 'pricelistText', 'city', 'signText', 'companyName', 'companyLine', 'companyDetails', 'footerNote'].forEach((k) => { if (typeof b[k] === 'string') out[k] = b[k].slice(0, 1500); });
    if (Array.isArray(b.badges)) out.badges = b.badges.map((x) => str(String(x), 60).trim()).filter(Boolean).slice(0, 5);
    if (typeof b.showSign === 'boolean') out.showSign = b.showSign;
    if (b.validDays !== undefined) out.validDays = Math.min(365, Math.max(1, Number(b.validDays) || 14));
    if (b.heroImageId !== undefined) out.heroImageId = b.heroImageId ? Number(b.heroImageId) : null;
    // telefon / e-mail przy podpisie – osobno dla każdej osoby
    if (typeof b.myPhone === 'string') out.contactPhone = { ...cur.contactPhone, [req.user.id]: b.myPhone.slice(0, 40) };
    if (typeof b.myEmail === 'string') out.contactEmail = { ...cur.contactEmail, [req.user.id]: b.myEmail.slice(0, 120) };
    // administrator: telefon i e-mail dowolnej osoby (np. BOK) – { id: { phone, email } }
    if (b.contacts && typeof b.contacts === 'object' && core().isAdmin(req.user)) {
      const ph = { ...out.contactPhone }; const em = { ...out.contactEmail };
      Object.entries(b.contacts).slice(0, 300).forEach(([id, v]) => { if (!Number(id) || !v) return; if (typeof v.phone === 'string') ph[Number(id)] = v.phone.slice(0, 40); if (typeof v.email === 'string') em[Number(id)] = v.email.slice(0, 120); });
      out.contactPhone = ph; out.contactEmail = em;
    }
    core().setSetting('offer_settings', out);
    res.json(out);
  }));

  /* ---------- Okna treści dodatkowej (szablony) ---------- */
  const blockShape = (b) => ({ id: b.id, title: b.title, body: b.body, imageId: b.image_id, style: b.style, sticky: !!b.sticky, position: b.position });
  app.get('/api/offers/blocks', auth, wrap((req, res) => { need(req, false); res.json(db.prepare('SELECT * FROM offer_blocks ORDER BY position, id').all().map(blockShape)); }));
  app.post('/api/offers/blocks', auth, wrap((req, res) => {
    need(req, true);
    const b = req.body || {};
    const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM offer_blocks').get().p;
    const r = db.prepare('INSERT INTO offer_blocks (title, body, image_id, style, sticky, position, created_by, updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(str(b.title, 200), str(b.body, 5000), b.imageId ? Number(b.imageId) : null, b.style === 'promo' ? 'promo' : 'info', b.sticky === false ? 0 : 1, pos, req.user.id, now());
    res.json(blockShape(db.prepare('SELECT * FROM offer_blocks WHERE id=?').get(r.lastInsertRowid)));
  }));
  app.patch('/api/offers/blocks/:id', auth, wrap((req, res) => {
    need(req, true);
    const bl = db.prepare('SELECT * FROM offer_blocks WHERE id=?').get(Number(req.params.id));
    if (!bl) throw new HttpError(404, 'Nie znaleziono');
    const b = req.body || {}; const sets = []; const vals = [];
    if (typeof b.title === 'string') { sets.push('title=?'); vals.push(str(b.title, 200)); }
    if (typeof b.body === 'string') { sets.push('body=?'); vals.push(str(b.body, 5000)); }
    if (b.imageId !== undefined) { sets.push('image_id=?'); vals.push(b.imageId ? Number(b.imageId) : null); }
    if (b.style) { sets.push('style=?'); vals.push(b.style === 'promo' ? 'promo' : 'info'); }
    if (typeof b.sticky === 'boolean') { sets.push('sticky=?'); vals.push(b.sticky ? 1 : 0); }
    if (Number.isFinite(b.position)) { sets.push('position=?'); vals.push(b.position); }
    if (sets.length) db.prepare(`UPDATE offer_blocks SET ${sets.join(',')}, updated_at=? WHERE id=?`).run(...vals, now(), bl.id);
    res.json({ ok: true });
  }));
  app.delete('/api/offers/blocks/:id', auth, wrap((req, res) => { need(req, true); db.prepare('DELETE FROM offer_blocks WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); }));

  /* ---------- Oferty ---------- */
  function nextNumber() {
    const d = new Date(); const pre = `OF/${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/`;
    const last = db.prepare('SELECT number FROM offers WHERE number LIKE ? ORDER BY id DESC LIMIT 1').get(`${pre}%`);
    return pre + String((last ? Number(last.number.split('/').pop()) : 0) + 1).padStart(3, '0');
  }
  const cleanItem = (it) => ({
    name: str(it.name, 300), price: Number.isFinite(Number(it.price)) ? Math.round(Number(it.price) * 10000) / 10000 : null,
    note: str(it.note, 120),
    unit: ['szt', 'op50', 'op100', 'op', 'k'].includes(it.unit) ? it.unit : 'szt',
    pack: Number(it.pack) >= 1 ? Math.min(100000, Math.round(Number(it.pack))) : null, carton: Number(it.carton) >= 1 ? Math.min(10000, Math.round(Number(it.carton))) : null, qty: Number(it.qty) > 0 ? Math.round(Number(it.qty) * 100) / 100 : null,
    currency: str(it.currency || 'PLN', 4) || 'PLN',
    ...(it.custom === true ? { custom: true, size: str(it.size, 120), ...(it.base ? { base: str(it.base, 300) } : {}) } : {}),
  });
  const cleanBlock = (b) => ({ title: str(b.title, 200), body: str(b.body, 5000), imageId: b.imageId ? Number(b.imageId) : null, style: b.style === 'promo' ? 'promo' : 'info' });
  // dodatkowa strona PDF: projekt NG na siatce + wizualizacje 3D (obrazy z offer_images)
  const cleanViz = (z) => {
    if (!z || typeof z !== 'object') return null;
    const okId = (id) => (Number(id) > 0 && imageRow(Number(id)) ? Number(id) : null);
    const shots = (Array.isArray(z.shots) ? z.shots : []).slice(0, 4).map((x) => ({ id: okId(x?.id), label: str(x?.label, 200) })).filter((x) => x.id);
    const netId = okId(z.netId);
    return shots.length || netId ? { netId, shots, ng: str(z.ng, 40) } : null;
  };
  const cleanVariant = (v) => {
    if (!v || typeof v !== 'object') return null;
    const z = cleanViz(v) || { netId: null, shots: [], ng: str(v.ng, 40) };
    const out = { title: str(v.title, 160), ...z };
    return out.shots.length || out.netId ? out : null;
  };
  // stare oferty: jedno „viz” → jeden wariant
  const variantsOf = (b) => (Array.isArray(b.variants) ? b.variants : b.viz ? [b.viz] : []).slice(0, 4).map(cleanVariant).filter(Boolean);
  function offerData(b) {
    return {
      items: (Array.isArray(b.items) ? b.items : []).slice(0, 2000).map(cleanItem).filter((x) => x.name),
      blocks: (Array.isArray(b.blocks) ? b.blocks : []).slice(0, 20).map(cleanBlock).filter((x) => x.title || x.body || x.imageId),
      sim: b.sim === true, priceMode: b.priceMode === 'szt' ? 'szt' : 'op', withQty: b.withQty === true, showUnitPrice: b.showUnitPrice !== false, showHero: b.showHero !== false,
      note: typeof b.note === 'string' ? b.note.slice(0, 300) : '',
      heroTitle: typeof b.heroTitle === 'string' ? b.heroTitle.slice(0, 300) : null, heroText: typeof b.heroText === 'string' ? b.heroText.slice(0, 1500) : null,
      variants: variantsOf(b),
      // dodatkowe koszty: dowolny opis, kwota i „za co” (np. karton zbiorczy, display, dodatkowy transport) – nie wliczane do sumy produktów
      extras: (Array.isArray(b.extras) ? b.extras : []).slice(0, 30).map((x) => ({ label: str(x?.label, 200).trim(), price: Number.isFinite(Number(x?.price)) && x?.price !== null && x?.price !== '' ? Math.round(Number(x.price) * 10000) / 10000 : null, per: str(x?.per, 60).trim() })).filter((x) => x.label || x.price !== null),
      plate: b.plate && Number(b.plate.price) > 0 ? { price: Math.round(Number(b.plate.price) * 100) / 100, label: str(b.plate.label, 160) } : null,
    };
  }
  // oferty są prywatne: widzi je autor (administrator – wszystkie)
  const canSeeOffer = (u, o) => o.owner_id === u.id || core().isAdmin(u);
  const offerOr404 = (id, req) => {
    const o = db.prepare('SELECT * FROM offers WHERE id=?').get(Number(id));
    if (!o || !canSeeOffer(req.user, o)) throw new HttpError(404, 'Nie znaleziono oferty');
    return o;
  };
  const totals = (data) => { if (!data.withQty) return { net: 0, vat: 0, gross: 0 }; let net = 0; data.items.forEach((i) => { if (i.price !== null && i.qty) net += (i.price * i.qty) / (i.unit === 'k' ? 1000 : 1); }); const vat = net * (settings().vat / 100); return { net, vat, gross: net + vat }; };
  const shapeOffer = (o) => { const data = jparse(o.data, {}); return { id: o.id, number: o.number, kind: o.kind, clientId: o.client_id, clientName: o.client_name, title: o.title, validUntil: o.valid_until, ownerId: o.owner_id, createdAt: o.created_at, updatedAt: o.updated_at, items: data.items?.length || 0, sim: !!data.sim, total: totals({ items: data.items || [], withQty: data.withQty }).net, data }; };

  app.get('/api/offers', auth, wrap((req, res) => {
    need(req, false);
    res.json(db.prepare('SELECT * FROM offers ORDER BY id DESC LIMIT 500').all().filter((o) => canSeeOffer(req.user, o)).map(shapeOffer).map(({ data, ...x }) => x));
  }));
  app.get('/api/offers/:id(\\d+)', auth, wrap((req, res) => { need(req, false); res.json(shapeOffer(offerOr404(req.params.id, req))); }));
  function writeOffer(req, o) {
    const b = req.body || {};
    let clientId = b.clientId ? Number(b.clientId) : null; let clientName = str(b.clientName, 200).trim();
    if (clientId) { const c = core().guardClient(req.user, core().clientById(clientId), false); clientName = c.name; }
    if (!clientName && b.anon !== true) throw new HttpError(400, 'Wybierz klienta, wpisz nazwę ręcznie albo wybierz „bez nazwy klienta”');
    const data = offerData(b);
    if (!data.items.length) throw new HttpError(400, 'Dodaj co najmniej jeden produkt');
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(b.validUntil || '') ? b.validUntil : new Date(Date.now() + settings().validDays * 864e5).toISOString().slice(0, 10);
    const t = now();
    if (o) {
      db.prepare('UPDATE offers SET client_id=?, client_name=?, title=?, valid_until=?, data=?, updated_at=? WHERE id=?').run(clientId, clientName, str(b.title, 200), valid, JSON.stringify(data), t, o.id);
      return o.id;
    }
    return Number(db.prepare('INSERT INTO offers (number, kind, client_id, client_name, title, valid_until, owner_id, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(nextNumber(), b.kind === 'pricelist' ? 'pricelist' : 'products', clientId, clientName, str(b.title, 200), valid, req.user.id, JSON.stringify(data), t, t).lastInsertRowid);
  }
  app.post('/api/offers', auth, wrap((req, res) => { need(req, true); const id = writeOffer(req, null); res.json(shapeOffer(db.prepare('SELECT * FROM offers WHERE id=?').get(id))); }));
  app.put('/api/offers/:id(\\d+)', auth, wrap((req, res) => {
    need(req, true);
    const o = offerOr404(req.params.id, req);
    if (o.owner_id !== req.user.id && !core().isAdmin(req.user)) throw new HttpError(403, 'Ofertę może zmienić autor lub administrator');
    writeOffer(req, o); res.json(shapeOffer(db.prepare('SELECT * FROM offers WHERE id=?').get(o.id)));
  }));

  /* ---------- Kontrola przed pobraniem (offer-check.js) – same uwagi, nic nie zmienia i nie blokuje ---------- */
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'offer_check')) db.exec('ALTER TABLE users ADD COLUMN offer_check INTEGER NOT NULL DEFAULT 1');
  const checkOn = (u) => db.prepare('SELECT offer_check FROM users WHERE id=?').get(u.id)?.offer_check !== 0;
  function runCheck(req, { id, clientId, clientName, title, validUntil, data }) {
    if (!checkOn(req.user) || data.sim) return { on: checkOn(req.user), issues: [] };
    const cn = String(clientName || '').trim().toLowerCase();
    // porównujemy tylko z ofertami, które ta osoba i tak widzi (cudze oferty są prywatne)
    const refs = db.prepare('SELECT id, number, client_id, client_name, owner_id, data FROM offers WHERE id<? AND created_at>? ORDER BY id DESC LIMIT 400').all(Number(id) || Number.MAX_SAFE_INTEGER, now() - 365 * 864e5)
      .filter((o) => canSeeOffer(req.user, o)).map((o) => ({ number: o.number, client: clientId ? o.client_id === clientId : !!cn && String(o.client_name || '').trim().toLowerCase() === cn, d: jparse(o.data, {}) }))
      .filter((o) => !o.d.sim).map((o) => ({ number: o.number, client: o.client, items: o.d.items || [] }));
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
    return { on: true, issues: offerCheck({ data, validUntil, title }, { today, refs, packOf: (n) => metaOf(n)?.defaultPack || null }) };
  }
  app.get('/api/offers/check-pref', auth, wrap((req, res) => { need(req, false); res.json({ on: checkOn(req.user) }); }));
  app.put('/api/offers/check-pref', auth, wrap((req, res) => {
    need(req, false); if (typeof req.body?.on !== 'boolean') throw new HttpError(400, 'on: true albo false');
    db.prepare('UPDATE users SET offer_check=? WHERE id=?').run(req.body.on ? 1 : 0, req.user.id); res.json({ on: req.body.on });
  }));
  app.get('/api/offers/:id(\\d+)/check', auth, wrap((req, res) => {
    need(req, false); const o = offerOr404(req.params.id, req);
    res.json(runCheck(req, { id: o.id, clientId: o.client_id, clientName: o.client_name, title: o.title, validUntil: o.valid_until, data: offerData(jparse(o.data, {})) }));
  }));
  // oferta jeszcze niezapisana (edytor, cennik z Excela, propozycja Krisa); id = oferta, którą ta wersja zastąpi
  app.post('/api/offers/check', auth, wrap((req, res) => {
    need(req, false); const b = req.body || {}; let clientId = b.clientId ? Number(b.clientId) : null; let clientName = str(b.clientName, 200);
    if (clientId) { const c = core().guardClient(req.user, core().clientById(clientId), false); clientId = c.id; clientName = c.name; }
    res.json(runCheck(req, { id: Number(b.id) || 0, clientId, clientName, title: str(b.title, 200), validUntil: str(b.validUntil, 10), data: offerData(b) }));
  }));
  app.delete('/api/offers/:id(\\d+)', auth, wrap((req, res) => {
    need(req, true);
    const o = offerOr404(req.params.id, req);
    if (o.owner_id !== req.user.id && !core().isAdmin(req.user)) throw new HttpError(403, 'Ofertę może usunąć autor lub administrator');
    db.prepare('DELETE FROM offers WHERE id=?').run(o.id); res.json({ ok: true });
  }));

  /* ---------- Wspólne: dane do dokumentu ---------- */
  function docContext(o, req) {
    const s = settings(); const data = jparse(o.data, {});
    const c = o.client_id ? core().clientById(o.client_id) : null;
    const owner = db.prepare('SELECT id, name, login FROM users WHERE id=?').get(o.owner_id) || { name: '' };
    const bokU = c?.bok_id ? db.prepare('SELECT id, name, email FROM users WHERE id=?').get(c.bok_id) : null;
    const bok = bokU?.name || ''; const bokPhone = bokU ? s.contactPhone?.[bokU.id] || '' : ''; const bokEmail = bokU ? s.contactEmail?.[bokU.id] || '' : '';
    const fill = (t) => String(t || '').replace(o.client_name ? /\{klient\}/gi : /[ \t]*(\n[ \t]*)?(dla|for)?[ \t]*\{klient\}/gi, o.client_name).replace(/\{pozycje\}/gi, String(data.items.length));
    const lines = data.items.map((it) => {
      const meta = metaOf(it.name);
      const perPc = it.unit === 'szt' || it.unit === 'k'; // cena za sztukę albo za 1000 szt.
      const pack = perPc ? (it.pack || meta.defaultPack || null) : (it.pack || (it.unit === 'op50' ? 50 : it.unit === 'op100' ? 100 : meta.defaultPack));
      const unitLabel = it.unit === 'szt' ? 'SZT' : it.unit === 'k' ? '1000 SZT' : `OP ${pack || ''} szt`.replace('  ', ' ');
      if (it.custom && it.size) meta.descBase = it.size;
      meta.desc = [meta.descBase, pack ? `op. ${pack} szt.` : '', it.note || ''].filter(Boolean).join(' · ');
      const carton = it.carton || null; /* kartony na pizzę – domyślnie bez kartonu zbiorczego (pole puste), chyba że wpisano */ const cartonPcs = carton && pack ? carton * pack : null;
      const cartonPrice = carton && it.price !== null ? (perPc ? (cartonPcs ? (it.price * cartonPcs) / (it.unit === 'k' ? 1000 : 1) : null) : it.price * carton) : null; // cena za karton: cena za op. × liczba op. (albo za szt. × sztuk w kartonie)
      return { ...it, meta, pack, unitLabel, carton, cartonPcs, cartonPrice, perPiece: it.unit === 'k' ? (it.price !== null ? it.price / 1000 : null) : it.price !== null && pack && it.unit !== 'szt' ? it.price / pack : it.unit === 'szt' ? it.price : null, value: it.price !== null && it.qty ? (it.price * it.qty) / (it.unit === 'k' ? 1000 : 1) : null };
    });
    return {
      s, data, o, c, owner, bok, bokPhone, bokEmail, lines, totals: totals(data),
      address: c ? [c.address, [c.postal, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '',
      region: c ? [c.voivodeship, c.country && c.country !== 'PL' ? c.country : ''].filter(Boolean).join(' · ') : '',
      phone: s.contactPhone?.[owner.id] || '', email: s.contactEmail?.[owner.id] || '',
      heroTitle: fill(data.heroTitle ?? (o.kind === 'pricelist' ? s.pricelistTitle : { lita: 'Opakowania z tektury litej\ndla {klient}', mix: 'Opakowania dla gastronomii\ndla {klient}' }[offerMix(lines)] || s.heroTitle)),
      heroText: fill(data.heroText ?? (o.kind === 'pricelist' ? s.pricelistText : { lita: 'Przygotowaliśmy dla Państwa ofertę tacek, talerzy i podkładów z tektury litej – sztywnych, higienicznych i przyjaznych środowisku.', mix: 'Przygotowaliśmy dla Państwa ofertę opakowań: kartony na pizzę z tektury falistej oraz tacki i talerze z tektury litej – wszystko od jednego dostawcy.' }[offerMix(lines)] || s.heroText)),
      dateStr: new Date(o.created_at).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' }),
      validStr: o.valid_until ? o.valid_until.split('-').reverse().join('.') : '',
    };
  }
  const fileOf = (p) => fs.readFileSync(p);
  const dataUri = (buf, mime) => `data:${mime};base64,${buf.toString('base64')}`;
  const imageData = (id) => { const im = imageRow(id); if (!im) return null; try { return dataUri(fileOf(path.join(UPLOAD_DIR, im.stored_name)), im.mime); } catch { return null; } };
  // grafika nagłówka wg asortymentu w ofercie: same kartony na pizzę → zdjęcie kartonów (albo własne z ustawień), sama tektura lita → tacki/talerze, mieszana → kartony + tacki
  const offerMix = (lines) => { const m = new Set((lines || []).map((l) => l.meta?.main).filter(Boolean)); return m.has('Tektura lita') ? (m.has('Kartony na pizzę') ? 'mix' : 'lita') : 'pizza'; };
  const heroImage = (s, lines) => { const k = offerMix(lines); if (k === 'pizza') return (s.heroImageId && imageData(s.heroImageId)) || dataUri(fileOf(path.join(ASSETS, 'hero-kartony.png')), 'image/png');
    return dataUri(fileOf(path.join(ASSETS, k === 'lita' ? 'hero-lita.png' : 'hero-mix.png')), 'image/png'); };

  /* ---------- PDF ---------- */
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  // ceny poniżej 1 zł z dokładnością do 0,001, gdy tak zapisano w ofercie
  const zl = (v, d) => { if (v === null || v === undefined) return '–'; const dd = d ?? (Math.abs(Math.round(v * 100) - v * 100) > 1e-6 ? 3 : 2); return `${v.toLocaleString('pl-PL', { minimumFractionDigits: dd, maximumFractionDigits: dd })} zł`; };
  const nl = (t) => esc(t).replace(/\n/g, '<br>');
  function fontFaces() {
    return [400, 600, 700, 800].map((w) => ['latin', 'latin-ext'].map((sub) => `@font-face{font-family:Inter;font-weight:${w};src:url(${dataUri(fileOf(path.join(ASSETS, 'fonts', `inter-${sub}-${w}-normal.woff2`)), 'font/woff2')}) format('woff2')}`).join('')).join('');
  }
  /** Objaśnienie skrótów – kody z oferty + kilka przykładów */
  function legendItems(lines) {
    // instrukcja jest w każdej ofercie: najpierw skróty z tej oferty, potem przykłady
    const used = [...new Set(lines.map((l) => l.meta.code).filter((c) => decodeCode(c)))];
    const codes = [...used, ...LEGEND_EXAMPLES.filter((c) => !used.includes(c))].slice(0, Math.max(8, Math.min(used.length, 12)));
    return codes.map(decodeCode);
  }
  const LEGEND_RULE = 'Skrót w nazwie kartonu: 1. litera – fala tektury (E lub B) · BS – biało-szary (biały na zewnątrz, szary wewnątrz), SS – szaro-szary · ostatnia litera – rogi: K proste (kwadratowe), Ś ścięte.';
  function legendHtml(lines) {
    const it = legendItems(lines);
    if (!it.length) return '';
    return `<div class="legend"><b>Jak czytać oznaczenia kartonów?</b> ${esc(LEGEND_RULE)}<div class="lg">${it.map((d) => `<span><b>${esc(d.code)}</b> = ${esc(d.text)}</span>`).join('')}</div></div>`;
  }
  /** strona „Projekt i wizualizacja 3D”: duże obrazy, czytelne po wydruku */
  // telefon · e-mail w osobnym bloku; e-mail jako jawny link (bez tego przeglądarka PDF skleja go z następną linią)
  const contactLine = (ph, em) => (ph || em ? `<div>${[ph ? `tel. ${esc(ph)}` : '', em ? `<a href="mailto:${esc(em)}" style="color:inherit;text-decoration:none">${esc(em)}</a>` : ''].filter(Boolean).join(' · ')}</div>` : '');
  const plateHtml = (p, sm) => (p && p.price > 0 ? `<div class="plate ${sm ? 'sm' : ''}"><div><div class="pk">MATRYCA DO DRUKU</div><div class="pd">${esc(p.label || 'Jednorazowy koszt przygotowania matrycy do nadruku')}</div></div><div class="pp">${zl(p.price, 2)}<small>netto</small></div></div>` : '');
  /** wizualizacje 3D (np. karton biały i brązowy) – każda na swojej stronie, koszt matrycy na pierwszej; projekt NG raz na końcu */
  function variantsHtml(vs, plate) {
    if (!vs?.length) return '';
    // projekt = rząd wersji (np. karton biały i brązowy obok siebie, równe obrazy) + projekt NG pod spodem; kolejne projekty dokładane niżej
    const groups = []; vs.forEach((v) => { const k = v.ng || v.netId || `x${groups.length}`; const g = groups[groups.length - 1]; if (g && g.k === k) g.vs.push(v); else groups.push({ k, vs: [v] }); });
    const cap = (l) => String(l || '').replace(/^FEFCO 0426 · /, '').replace(/ · zamknięty 3\/4$/, '');
    let out = '<div class="vizp"><div class="sec"><h2>WIZUALIZACJA 3D I PROJEKT</h2>' + plateHtml(plate, true) + '</div>';
    groups.forEach((g, gi) => {
      const v0 = g.vs[0];
      const shots = g.vs.flatMap((v) => (v.shots || []).map((x) => ({ src: imageData(x.id), label: x.label }))).filter((x) => x.src);
      const net = v0.netId ? imageData(v0.netId) : null;
      const rows = []; for (let k = 0; k < shots.length; k += 4) rows.push(shots.slice(k, k + 4));
      out += `<div class="vgrp ${gi ? 'next' : ''}"><div class="vgh">${groups.length > 1 ? `<span class="vn">${gi + 1}</span>` : ''}<b>${esc(v0.ng || 'Projekt')}</b>${g.vs.length > 1 ? ` · wersje: ${g.vs.length}` : ''}</div>
        ${rows.map((r) => `<div class="vrow c${r.length}">${r.map((x) => `<figure><img src="${x.src}"><figcaption>${esc(cap(x.label))}</figcaption></figure>`).join('')}</div>`).join('')}
        ${net ? `<figure class="vnet"><img src="${net}"><figcaption>Projekt${v0.ng ? ` ${esc(v0.ng)}` : ''} – siatka wykrojnika z metryczką</figcaption></figure>` : ''}</div>`;
    });
    return out + '<p class="vzi">Wizualizacja poglądowa – kolory i proporcje mogą nieznacznie różnić się od gotowego wyrobu.</p></div>';
  }
  function renderHtml(ctx) {
    const { s, data, o, lines } = ctx;
    const svg = (f) => dataUri(fileOf(path.join(BRAND, f)), 'image/svg+xml');
    const pricelist = o.kind === 'pricelist';
    const showUnit = data.showUnitPrice !== false;
    const anyQty = !!data.withQty && lines.some((l) => l.qty);
    let rows = ''; let lastCat = ''; let lp = 0;
    const anyCarton = !pricelist && lines.some((l) => l.carton);
    // grupy kategorii: kartony na pizzę (rogi K / Ś), tacki cukiernicze, talerze… – w kolejności pierwszego wystąpienia
    const cat = (l) => (pricelist ? l.meta.category : l.meta.catLabel || l.meta.category);
    const order = []; lines.forEach((l) => { if (!order.includes(cat(l))) order.push(cat(l)); });
    const grouped = pricelist ? lines : order.flatMap((c) => lines.filter((l) => cat(l) === c));
    const multiCat = order.length > 1;
    grouped.forEach((l) => {
      if ((pricelist || multiCat) && cat(l) !== lastCat) { rows += `<tr class="g"><td colspan="${pricelist ? (showUnit ? 6 : 5) : 4 + (anyQty ? 2 : 0) + (anyCarton ? 1 : 0)}">${esc(cat(l))}</td></tr>`; lastCat = cat(l); }
      lp++;
      rows += pricelist
        ? `<tr><td>${lp}</td><td><b>${esc(l.name)}</b></td><td class="m">${esc(l.meta.size)}</td><td>${l.pack ? `${l.pack} szt.` : ''}</td><td class="r"><b>${zl(l.price)}</b></td>${showUnit ? `<td class="r m">${zl(l.perPiece)}</td>` : ''}</tr>`
        : `<tr><td>${lp}</td><td><b>${esc(l.name)}</b>${l.meta.desc ? `<br><small>${esc(l.meta.desc)}</small>` : ''}</td><td><span class="unit">${esc(l.unitLabel)}</span></td><td class="r">${zl(l.price)}</td>${anyCarton ? `<td class="r">${l.carton ? `<small>${l.carton} op.${l.cartonPcs ? ` (${l.cartonPcs.toLocaleString('pl-PL')} szt.)` : ''}</small><br><b>${zl(l.cartonPrice)}</b>` : '<span class="m">–</span>'}</td>` : ''}${anyQty ? `<td class="r">${l.qty ? l.qty.toLocaleString('pl-PL') : '–'}</td><td class="r"><b>${l.value !== null ? zl(l.value) : '–'}</b></td>` : ''}</tr>`;
    });
    const head = pricelist
      ? `<colgroup><col style="width:42px"><col><col style="width:108px"><col style="width:66px"><col style="width:104px">${showUnit ? '<col style="width:78px">' : ''}</colgroup><thead><tr><th>Lp.</th><th>Produkt</th><th>Rozmiar</th><th>Opak.</th><th class="r">Cena netto / ${data.priceMode === 'szt' ? 'szt.' : 'op.'}</th>${showUnit ? '<th class="r">Cena / szt.</th>' : ''}</tr></thead>`
      : `<thead><tr><th>Lp.</th><th>Produkt</th><th>Jednostka</th><th class="r">Cena netto</th>${anyCarton ? '<th class="r">Karton</th>' : ''}${anyQty ? '<th class="r">Ilość</th><th class="r">Wartość netto</th>' : ''}</tr></thead>`;
    const t = ctx.totals;
    const blocks = data.blocks.map((b) => { const img = b.imageId ? imageData(b.imageId) : null;
      return `<div class="blk ${b.style === 'promo' ? 'promo' : 'info'} ${img ? 'wimg' : ''}"><div>${b.title ? `<h3>${esc(b.title)}</h3>` : ''}${b.body ? `<p>${nl(b.body)}</p>` : ''}</div>${img ? `<img src="${img}">` : ''}</div>`; }).join('');
    const initials = String(ctx.owner.name || '?').split(/\s+/).slice(0, 2).map((x) => x[0] || '').join('').toUpperCase();
    return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><style>${fontFaces()}
@page{size:A4;margin:12mm 0 16mm} @page:first{margin-top:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact} body{margin:0;font:11.5px/1.45 Inter,Arial,sans-serif;color:#1F2537}
.top{display:flex;align-items:center;justify-content:space-between;padding:26px 40px 18px}.top img{height:34px}
.meta{text-align:right}.meta .k{font-size:9.5px;letter-spacing:.14em;color:#579ADE;font-weight:700}.meta .n{font-size:18px;font-weight:800;color:#002776}.meta small{color:#6B7287}
.hero{position:relative;height:${pricelist ? 230 : 290}px;background:#fff;overflow:hidden;border-top:1px solid #E6ECF4;border-bottom:1px solid #E6ECF4}
.hero .kv{position:absolute;right:-120px;top:-40px;width:720px;opacity:.35}.hero .txt{position:absolute;left:40px;top:${pricelist ? 28 : 34}px;width:350px}
.hero h1{margin:0 0 10px;font-size:${pricelist ? 26 : 28}px;line-height:1.15;color:#002776;font-weight:800}.hero p{margin:0;color:#3a4766;font-size:12px}
.badges{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px}.badge{background:#002776;color:#fff;border-radius:14px;padding:4px 9px;font-weight:700;font-size:10px}
.hero .boxes{position:absolute;right:30px;bottom:${pricelist ? 26 : 30}px;width:${pricelist ? 290 : 350}px;mix-blend-mode:multiply}
.hero .shadow{position:absolute;right:56px;bottom:${pricelist ? 26 : 30}px;width:${pricelist ? 260 : 340}px;height:24px;background:radial-gradient(closest-side,rgba(0,0,0,.16),transparent);filter:blur(3px)}
.wave{position:absolute;left:0;right:0;bottom:-1px;height:34px;width:100%}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:18px 40px 4px}.lbl{font-size:9px;letter-spacing:.14em;color:#579ADE;font-weight:700;margin-bottom:3px}.parties b{color:#002776;font-size:12.5px}
.sec{padding:8px 40px 0}.sec h2{font-size:11.5px;letter-spacing:.12em;color:#002776;margin:6px 0 8px;display:flex;align-items:center;gap:8px}.sec h2:after{content:"";flex:1;height:1px;background:#DDE5F0}
table{width:100%;border-collapse:collapse;font-size:11px;${pricelist ? 'table-layout:fixed;' : ''}}thead{display:table-header-group}tr{break-inside:avoid}
th{background:#002776;color:#fff;text-align:left;padding:7px 9px;font-size:9px;letter-spacing:.08em;text-transform:uppercase;white-space:nowrap}
td{padding:${pricelist ? '4px 8px' : '7px 9px'};border-bottom:1px solid #E6ECF4;${pricelist ? 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' : ''}}tbody tr:nth-child(even) td{background:#F6F9FD}
tr.g td{background:#EEF5FC!important;color:#002776;font-weight:800;font-size:10.5px;padding:6px 9px;border-bottom:0}
.r{text-align:right}td small{color:#6B7287}.m{color:#6B7287;font-size:10.5px}
.unit{display:inline-block;border:1px solid #BFD3EC;color:#002776;border-radius:10px;padding:1px 7px;font-size:9.5px;font-weight:700;background:#EEF5FC;white-space:nowrap}
.xcost{margin-top:12px;break-inside:avoid}.xcost .xh{font-size:10px;letter-spacing:.14em;color:#579ADE;font-weight:700;margin-bottom:4px}.xcost table{width:100%}.xcost td{padding:5px 9px}.xcost td.m{color:#6B7287;width:150px}.xcost td.r{width:120px;text-align:right;color:#002776}.xcost .xn{font-size:8.5px;color:#6B7287;margin-top:3px}
.sum{display:flex;justify-content:flex-end;margin-top:8px;break-inside:avoid}.sum table{width:260px;table-layout:auto}.sum td{border:0;padding:3px 9px;background:none!important;white-space:nowrap}.sum tr.t td{font-size:13.5px;font-weight:800;color:#002776;border-top:2px solid #002776;padding-top:6px}
.blk{display:grid;grid-template-columns:1fr;gap:16px;align-items:center;border-radius:12px;padding:13px 16px;margin-top:11px;break-inside:avoid;overflow:hidden}.blk.wimg{grid-template-columns:1fr 170px}
.blk h3{margin:0 0 3px;font-size:13.5px}.blk p{margin:0}.blk img{max-width:180px;max-height:130px;justify-self:end;mix-blend-mode:multiply}
.promo{background:linear-gradient(110deg,#FFF4EC,#FFE9DC);border-left:5px solid #E6643E}.promo h3{color:#B8441F}.promo p{color:#4a3a33}
.info{background:#F3F7FC}.info h3{color:#002776}.info p{color:#3a4766}
.note{margin:-2px 0 8px;color:#3a4766;font-size:11px}.legend{margin-top:10px;padding:8px 10px;border-radius:8px;background:#F8FAFD;border:1px solid #E6ECF4;font-size:8.8px;line-height:1.45;color:#5b6478;break-inside:avoid}.legend>b{color:#002776}
.legend .lg{display:grid;grid-template-columns:repeat(3,1fr);gap:1px 14px;margin-top:4px}.legend .lg b{color:#002776}
.plate{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:8px 0 10px;padding:12px 18px;border-radius:12px;background:linear-gradient(110deg,#FFF4EC,#FFE9DC);border:2px solid #E6643E;break-inside:avoid}.plate .pk{font-size:11px;letter-spacing:.14em;font-weight:800;color:#B8441F}.plate .pd{color:#4a3a33;font-size:11px}.plate .pp{font-size:30px;font-weight:800;color:#B8441F;white-space:nowrap}.plate .pp small{font-size:11px;font-weight:600;margin-left:6px;color:#7a5a4a}
.vprice{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:8px 0;padding:12px 18px;border-radius:12px;background:#F3F7FC;border:2px solid #002776;break-inside:avoid}.vprice .pk{font-size:10.5px;letter-spacing:.14em;font-weight:800;color:#579ADE}.vprice .vt{font-size:15px;font-weight:800;color:#002776}.vprice .pd{color:#3a4766;font-size:11px}.vprice .pp{font-size:30px;font-weight:800;color:#002776;white-space:nowrap}.vprice .pp small{font-size:11px;font-weight:600;margin-left:6px;color:#4a5672}.vsub{margin:-4px 0 6px;color:#3a4766;font-size:12px}
.plate.sm{padding:6px 14px;margin:2px 0 6px;border-width:1.5px}.plate.sm .pk{font-size:9px}.plate.sm .pd{font-size:9.5px}.plate.sm .pp{font-size:19px}.plate.sm .pp small{font-size:9px}
.vp1{height:232mm;display:grid;gap:4mm;padding:0 40px}.vp1.both{grid-template-rows:minmax(0,1fr) minmax(0,1.3fr)}.vp1.one{grid-template-rows:minmax(0,1fr)}
.vp1 figure{margin:0;display:flex;flex-direction:column;min-height:0;min-width:0}.vp1 img{flex:1;min-height:0;width:100%;height:100%;object-fit:contain;border-radius:8px}.vp1 figcaption{font-size:9px;color:#6B7287;text-align:center;margin-top:2px}
.vp1 .vzs{display:grid;gap:3mm;min-height:0}.vp1 .vzs.c2{grid-template-columns:1fr 1fr}.vp1 .vzs.c3{grid-template-columns:1fr 1fr 1fr}.vp1 .vzs.c4{grid-template-columns:1fr 1fr 1fr 1fr}
.vizp .sec h2{margin-top:2px}.vizp .vsub{margin:-6px 0 4px}
.vgrp{padding:0 40px;margin-top:2mm}.vgrp.next{margin-top:6mm;padding-top:4mm;border-top:1px solid #E6ECF4}.vgh{font-size:11px;color:#002776;margin:0 0 2mm;display:flex;align-items:center;gap:6px}.vgh .vn{display:inline-grid;place-items:center;width:18px;height:18px;border-radius:50%;background:#002776;color:#fff;font-size:10px;font-weight:800}
.vrow{display:grid;gap:4mm;align-items:start;break-inside:avoid;margin-bottom:3mm}.vrow.c1{grid-template-columns:1fr;padding:0 18%}.vrow.c2{grid-template-columns:1fr 1fr}.vrow.c3{grid-template-columns:1fr 1fr 1fr}.vrow.c4{grid-template-columns:1fr 1fr 1fr 1fr}
.vrow figure{margin:0}.vrow img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px}.vrow figcaption{font-size:8.5px;color:#6B7287;text-align:center;margin-top:2px;line-height:1.3}
.vnet{margin:0;break-inside:avoid}.vnet img{display:block;width:100%;max-height:150mm;object-fit:contain;background:#fff}.vnet figcaption{font-size:8.5px;color:#6B7287;text-align:center;margin-top:2px}
.vizp{break-before:page;page-break-before:always}.vzg{height:222mm;display:grid;gap:4mm;padding:2px 40px 0}.vzg.r1{grid-template-rows:1fr}.vzg.r2{grid-template-rows:1fr 1fr}.vzg.r3{grid-template-rows:1fr 1fr 1fr}.vzg.r4{grid-template-rows:1fr 1fr;grid-template-columns:1fr 1fr}.vzn .vzg,.vzg.vzn{height:240mm}.vzg.one{grid-template-rows:1fr}
.vzg figure{margin:0;display:flex;flex-direction:column;min-height:0;min-width:0}.vzg img{flex:1;min-height:0;width:100%;height:100%;object-fit:contain;border-radius:8px}
.vzg figcaption{font-size:9.5px;color:#6B7287;text-align:center;margin-top:3px}.vzs{display:grid;gap:4mm;min-height:0}.vzs.c2{grid-template-columns:1fr 1fr}.vzs.c3{grid-template-columns:1fr 1fr 1fr}
.vzn img{background:#fff}.vzi{padding:0 40px;margin:4px 0 0;font-size:9px;color:#8a93a8;text-align:center}
.sign{display:flex;gap:10px;align-items:center;padding:14px 40px 4px;break-inside:avoid}.av{width:34px;height:34px;border-radius:50%;background:#579ADE;color:#fff;display:grid;place-items:center;font-weight:700}
</style></head><body>
<div class="top"><img src="${svg('logo.svg')}"><div class="meta"><div class="k">${pricelist ? 'OFERTA · CENNIK' : 'OFERTA HANDLOWA'}</div><div class="n">${esc(o.number)}</div><small>${esc(s.city ? s.city + ', ' : '')}${esc(ctx.dateStr)}${ctx.validStr ? ` · ważna do ${esc(ctx.validStr)}` : ''}</small></div></div>
${data.showHero !== false ? `<div class="hero"><div class="txt"><h1>${nl(ctx.heroTitle)}</h1>${ctx.heroText ? `<p>${nl(ctx.heroText)}</p>` : ''}${s.badges?.length ? `<div class="badges">${s.badges.map((b) => `<span class="badge">✓ ${esc(b)}</span>`).join('')}</div>` : ''}</div>
<div class="shadow"></div><img class="boxes" src="${heroImage(s, lines)}"><svg class="wave" viewBox="0 0 794 34" preserveAspectRatio="none"><path d="M0 22 C 200 0, 420 40, 794 10 L794 34 L0 34 Z" fill="#fff"/></svg></div>` : ''}
<div class="parties"><div>${o.client_name ? `<div class="lbl">DLA</div><b>${esc(o.client_name)}</b>${ctx.address ? `<br>${esc(ctx.address)}` : ''}${ctx.region ? `<br>${esc(ctx.region)}` : ''}` : ''}</div>
<div><div class="lbl">PRZYGOTOWAŁ</div><b>${esc(ctx.owner.name)}</b> · opiekun klienta${contactLine(ctx.phone, ctx.email)}${ctx.bok ? `<div style="margin-top:4px;color:#6B7287">Obsługa BOK: <b style="color:#1F2537">${esc(ctx.bok)}</b></div>${contactLine(ctx.bokPhone, ctx.bokEmail)}` : ''}</div></div>
<div class="sec"><h2>${pricelist ? 'CENNIK' : 'PRODUKTY I CENY'}</h2>${data.note ? `<p class="note">${esc(data.note)}</p>` : ''}<table>${head}<tbody>${rows}</tbody></table>
${!pricelist && t.net > 0 ? `<div class="sum"><table><tr><td>Razem netto</td><td class="r">${zl(t.net)}</td></tr><tr><td>VAT ${s.vat}%</td><td class="r">${zl(t.vat)}</td></tr><tr class="t"><td>Do zapłaty (brutto)</td><td class="r">${zl(t.gross)}</td></tr></table></div>` : ''}
${(data.extras || []).length ? `<div class="xcost"><div class="xh">DODATKOWE KOSZTY</div><table><tbody>${data.extras.map((x) => `<tr><td><b>${esc(x.label)}</b></td><td class="m">${esc(x.per || '')}</td><td class="r"><b>${x.price === null ? '–' : zl(x.price)}</b></td></tr>`).join('')}</tbody></table><div class="xn">Kwoty netto, doliczane do zamówienia według opisu.</div></div>` : ''}
${!variantsOf(data).length ? plateHtml(data.plate) : ''}
${legendHtml(lines)}
${blocks}</div>
${s.showSign !== false && (s.signText || ctx.owner.name) ? `<div class="sign"><span class="av">${esc(initials)}</span><div>${nl(s.signText)}<br><b style="color:#002776">${esc(ctx.owner.name)}</b></div></div>` : ''}
${variantsHtml(variantsOf(data), data.plate)}
</body></html>`;
  }
  function footerTemplate(s, o) {
    const e = esc;
    return `<div style="width:100%;margin:0 0 -1px;padding:8px 40px;background:#002776;color:#cfe0f7;font-family:Arial,sans-serif;font-size:8.5px;display:flex;justify-content:space-between;-webkit-print-color-adjust:exact">
      <div><b style="color:#fff">${e(s.companyName)}</b>${s.companyLine ? ` · ${e(s.companyLine)}` : ''}<br>${e(s.companyDetails)}</div>
      <div style="text-align:right">${e(s.footerNote)}<br>Oferta ${e(o.number)} · strona <span class="pageNumber"></span> z <span class="totalPages"></span></div></div>`;
  }
  let browserP = null;
  async function browser() {
    if (browserP) { const b = await browserP.catch(() => null); if (b && b.connected) return b; }
    const puppeteer = require('puppeteer-core');
    const exe = process.env.CHROMIUM_PATH || ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/opt/pw-browsers/chromium'].find((p) => fs.existsSync(p));
    if (!exe) throw new HttpError(500, 'Brak przeglądarki Chromium na serwerze – przebuduj CRM (docker compose up -d --build)');
    browserP = puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--font-render-hinting=none'] });
    return browserP;
  }
  async function renderPdf(ctx) {
    const b = await browser();
    const page = await b.newPage();
    try {
      await page.setJavaScriptEnabled(false);
      await page.setContent(renderHtml(ctx), { waitUntil: 'load', timeout: 60000 });
      return await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footerTemplate(ctx.s, ctx.o) });
    } finally { await page.close().catch(() => {}); }
  }
  /* ---------- PDF wizualizacji: obrazy 3D / ze zdjęcia + oryginalna siatka wykrojnika (matryca NG) ---------- */
  const vizUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 16 } });
  app.post('/api/offers/viz-pdf', auth, vizUpload.fields([{ name: 'img', maxCount: 12 }, { name: 'net', maxCount: 1 }]), wrap(async (req, res) => {
    need(req, false);
    const s = settings(); const b = req.body || {};
    const labels = (() => { try { return JSON.parse(b.labels || '[]'); } catch { return []; } })();
    const imgs = (req.files?.img || []).map((f, i) => ({ src: dataUri(f.buffer, f.mimetype || 'image/jpeg'), label: String(labels[i] || '').slice(0, 160) }));
    const net = req.files?.net?.[0] ? dataUri(req.files.net[0].buffer, req.files.net[0].mimetype || 'image/jpeg') : null;
    if (!imgs.length) throw new HttpError(400, 'Brak obrazów do PDF');
    const e = esc; const title = String(b.title || 'Wizualizacja opakowania').slice(0, 120); const ng = String(b.ng || '').slice(0, 40); const client = String(b.client || '').slice(0, 120);
    const date = new Date().toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' });
    const one = imgs.length === 1;
    const fig = (x, cls = '') => `<figure class="${cls}"><img src="${x.src}"><figcaption>${e(x.label)}</figcaption></figure>`;
    const head = `<header><img class="logo" src="${dataUri(fileOf(path.join(BRAND, 'logo.svg')), 'image/svg+xml')}"><div class="t"><div class="k">WIZUALIZACJA OPAKOWANIA</div><h1>${e(title)}</h1></div>
      <div class="meta">${ng ? `<b>${e(ng)}</b><br>` : ''}${client ? `${e(client)}<br>` : ''}${e(date)}</div></header>`;
    const foot = `<footer><span><b>${e(s.companyName)}</b>${s.companyLine ? ` · ${e(s.companyLine)}` : ''} · ${e(s.companyDetails || '')}</span><span>Wizualizacja poglądowa – kolory i proporcje mogą nieznacznie różnić się od gotowego wyrobu.</span></footer>`;
    let pages;
    if (net && one) pages = [`<section class="page">${head}<div class="duo">${fig(imgs[0], 'big')}<figure class="net"><img src="${net}"><figcaption>Projekt na siatce wykrojnika${ng ? ` · ${e(ng)}` : ''}</figcaption></figure></div>${foot}</section>`];
    else if (net && imgs.length <= 3) {
      // kilka rozmiarów + siatka na jednej stronie: wizualizacje u góry, projekt na płasko pod spodem
      pages = [`<section class="page">${head}<div class="stack"><div class="row c${imgs.length}">${imgs.map((x) => fig(x)).join('')}</div><figure class="net"><img src="${net}"><figcaption>Projekt na siatce wykrojnika${ng ? ` · ${e(ng)}` : ''}</figcaption></figure></div>${foot}</section>`];
    } else {
      const cols = imgs.length <= 2 ? imgs.length : imgs.length === 4 ? 2 : 3;
      pages = [`<section class="page">${head}<div class="grid c${cols}">${imgs.map((x) => fig(x)).join('')}</div>${foot}</section>`];
      if (net) pages.push(`<section class="page">${head}<figure class="netfull"><img src="${net}"><figcaption>Projekt na siatce wykrojnika${ng ? ` · ${e(ng)}` : ''}</figcaption></figure>${foot}</section>`);
    }
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      @page { size: A4 landscape; margin: 0 } * { box-sizing: border-box } body { margin: 0; font-family: Arial, sans-serif; color: #1b2a4a; -webkit-print-color-adjust: exact; print-color-adjust: exact }
      .page { width: 297mm; height: 210mm; padding: 9mm 11mm 7mm; display: flex; flex-direction: column; page-break-after: always; overflow: hidden }
      header { display: flex; align-items: center; gap: 8mm; border-bottom: 1.2mm solid #002776; padding-bottom: 3mm; margin-bottom: 4mm }
      header .logo { height: 11mm } header .t { flex: 1 } header .k { font-size: 8pt; letter-spacing: .12em; color: #3a6fd8; font-weight: 700 } header h1 { margin: 1mm 0 0; font-size: 17pt; color: #002776 }
      header .meta { text-align: right; font-size: 9pt; color: #4a5672; line-height: 1.45 } header .meta b { font-size: 12pt; color: #002776 }
      figure { margin: 0; display: flex; flex-direction: column; min-height: 0; min-width: 0 } figure img { width: 100%; height: 100%; object-fit: contain; min-height: 0; flex: 1; border-radius: 2mm; background: #f4f5f7 }
      figcaption { font-size: 8.5pt; color: #4a5672; margin-top: 1.5mm; text-align: center }
      .duo { flex: 1; display: grid; grid-template-columns: 1fr 1.25fr; gap: 6mm; min-height: 0 } .duo .net img { background: #fff; border: .3mm solid #dfe3ea }
      .grid { flex: 1; display: grid; gap: 5mm; min-height: 0 } .grid.c1 { grid-template-columns: 1fr } .grid.c2 { grid-template-columns: 1fr 1fr } .grid.c3 { grid-template-columns: 1fr 1fr 1fr }
      .netfull { flex: 1 } .netfull img { background: #fff }
      .grid figure img, .row figure img { background: none }
      .stack { flex: 1; display: grid; grid-template-rows: 1fr 1.05fr; gap: 4mm; min-height: 0 } .stack .row { display: grid; gap: 5mm; min-height: 0 } .stack .row.c1 { grid-template-columns: 1fr } .stack .row.c2 { grid-template-columns: 1fr 1fr } .stack .row.c3 { grid-template-columns: 1fr 1fr 1fr }
      .stack .net img { background: #fff; border: .3mm solid #dfe3ea }
      footer { display: flex; justify-content: space-between; gap: 6mm; font-size: 7.5pt; color: #6b7690; border-top: .3mm solid #dfe3ea; padding-top: 2mm; margin-top: 3mm }
    </style></head><body>${pages.join('')}</body></html>`;
    const br = await browser(); const page = await br.newPage();
    try {
      await page.setJavaScriptEnabled(false); await page.setContent(html, { waitUntil: 'load', timeout: 60000 });
      const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
      const fname = `wizualizacja-${(ng || title).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'opakowanie'}.pdf`;
      res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      res.send(Buffer.from(pdf));
    } finally { await page.close().catch(() => {}); }
  }));
  const fileBase = (o) => `oferta-${o.number.replace(/\//g, '-')}${o.client_name ? '-' : ''}${o.client_name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}`;
  app.get('/api/offers/:id(\\d+)/pdf', auth, wrap(async (req, res) => {
    need(req, false);
    const o = offerOr404(req.params.id, req);
    const pdf = await renderPdf(docContext(o, req));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${fileBase(o)}.pdf"`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:");
    res.end(Buffer.from(pdf));
  }));

  /* ---------- Excel w layoucie Polkrys ---------- */
  let logoPng = null;
  async function logoImage() {
    if (logoPng) return logoPng;
    try {
      const b = await browser(); const page = await b.newPage();
      await page.setViewport({ width: 600, height: 200, deviceScaleFactor: 3 });
      await page.setContent(`<html><body style="margin:0;background:transparent"><img id="l" src="${dataUri(fileOf(path.join(BRAND, 'logo.svg')), 'image/svg+xml')}" style="height:60px;display:block"></body></html>`);
      logoPng = await (await page.$('#l')).screenshot({ omitBackground: true }); await page.close();
    } catch { logoPng = null; }
    return logoPng;
  }
  async function renderXlsx(ctx) {
    const { s, o, data, lines } = ctx;
    const pricelist = o.kind === 'pricelist';
    const NAVY = 'FF002776'; const BLUE = 'FF579ADE'; const SOFT = 'FFEEF5FC'; const LINE = 'FFDDE5F0';
    const wb = new ExcelJS.Workbook(); wb.creator = 'Polkrys CRM';
    const ws = wb.addWorksheet('Oferta', {
      views: [{ state: 'frozen', ySplit: 11, showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 }, printTitlesRow: '11:11' },
      headerFooter: { oddFooter: `&L&8${s.companyName} · ${s.companyDetails}&C&8Oferta ${o.number}${o.client_name ? ` dla ${o.client_name}` : ''}&R&8Strona &P z &N` },
    });
    const xCarton = !pricelist && lines.some((l) => l.carton);
    const xCat = (l) => (pricelist ? l.meta.category : l.meta.catLabel || l.meta.category);
    const xOrder = []; lines.forEach((l) => { if (!xOrder.includes(xCat(l))) xOrder.push(xCat(l)); });
    const xLines = pricelist ? lines : xOrder.flatMap((c) => lines.filter((l) => xCat(l) === c)); const xMulti = !pricelist && xOrder.length > 1;
    const cols = pricelist
      ? [['Lp.', 6], ['Produkt', 50], ['Rozmiar', 15], ['Opakowanie', 13], [`Cena netto / ${data.priceMode === 'szt' ? 'szt.' : 'op.'}`, 16], ...(data.showUnitPrice !== false ? [['Cena / szt.', 13]] : []), ['Waluta', 8]]
      : [['Lp.', 6], ['Produkt', 46], ['Opis', 30], ['Jednostka', 13], ['Cena netto', 13], ...(data.withQty ? [['Ilość', 10], ['Wartość netto', 15]] : []), ...(xCarton ? [['Karton (op.)', 11], ['Szt. w kartonie', 12], ['Cena za karton', 14]] : [])];
    ws.columns = [{ width: 2 }, ...cols.map(([, w]) => ({ width: w })), { width: 2 }];
    const last = cols.length + 1;
    const logo = await logoImage();
    if (logo) ws.addImage(wb.addImage({ buffer: logo, extension: 'png' }), { tl: { col: 1.1, row: 0.6 }, ext: { width: 190, height: 60 } });
    const heroBuf = (() => { const im = s.heroImageId && imageRow(s.heroImageId); try { return im ? fileOf(path.join(UPLOAD_DIR, im.stored_name)) : fileOf(path.join(ASSETS, 'hero-kartony.png')); } catch { return null; } })();
    if (heroBuf && data.showHero !== false) ws.addImage(wb.addImage({ buffer: heroBuf, extension: 'png' }), { tl: { col: last - 2.6, row: 0.2 }, ext: { width: 250, height: 174 } });
    for (let r = 1; r <= 9; r++) ws.getRow(r).height = 17;
    const put = (addr, v, font) => { const c = ws.getCell(addr); c.value = v; c.font = { name: 'Calibri', ...font }; };
    put('B5', pricelist ? 'OFERTA · CENNIK' : 'OFERTA HANDLOWA', { size: 9, bold: true, color: { argb: BLUE } });
    put('B6', ctx.heroTitle.replace(/\n/g, ' '), { size: 20, bold: true, color: { argb: NAVY } }); ws.getRow(6).height = 28;
    put('B7', `Nr ${o.number} · ${s.city ? s.city + ', ' : ''}${ctx.dateStr}${ctx.validStr ? ` · ważna do ${ctx.validStr}` : ''}`, { size: 9.5, color: { argb: 'FF6B7287' } });
    put('B8', `Przygotował: ${ctx.owner.name}${ctx.phone ? ` · tel. ${ctx.phone}` : ''}${ctx.email ? ` · ${ctx.email}` : ''}${ctx.bok ? `   |   Obsługa BOK: ${ctx.bok}${ctx.bokPhone ? ` · tel. ${ctx.bokPhone}` : ''}${ctx.bokEmail ? ` · ${ctx.bokEmail}` : ''}` : ''}`, { size: 9.5, color: { argb: 'FF1F2537' } });
    ws.getRow(9).height = 6; for (let c = 2; c <= last; c++) ws.getCell(9, c).border = { bottom: { style: 'medium', color: { argb: BLUE } } };
    ws.getRow(10).height = 8;
    const hdr = ws.getRow(11); hdr.height = 22;
    cols.forEach(([t], i) => { const c = hdr.getCell(i + 2); c.value = t; c.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; c.alignment = { vertical: 'middle', horizontal: /Cena|Wartość|Ilość/.test(t) ? 'right' : 'left', indent: 1 }; });
    let r = 12; let lp = 0; let lastCat = '';
    const fmt = '#,##0.00# "zł"';
    xLines.forEach((l) => {
      if ((pricelist || xMulti) && xCat(l) !== lastCat) {
        ws.mergeCells(r, 2, r, last); const c = ws.getCell(r, 2); c.value = xCat(l); c.font = { name: 'Calibri', bold: true, size: 10.5, color: { argb: NAVY } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SOFT } }; c.alignment = { indent: 1, vertical: 'middle' }; ws.getRow(r).height = 19; lastCat = xCat(l); r++;
      }
      lp++;
      const row = ws.getRow(r);
      if (pricelist) {
        const vals = [lp, l.name, l.meta.size, l.pack ? `${l.pack} szt.` : '', l.price];
        if (data.showUnitPrice !== false) vals.push(l.unit === 'szt' ? l.price : l.pack && l.price !== null ? { formula: `F${r}/${l.pack}`, result: l.price / l.pack } : null);
        vals.push(l.currency || 'PLN');
        row.values = [null, ...vals];
        row.getCell(6).numFmt = fmt; row.getCell(6).font = { name: 'Calibri', bold: true, color: { argb: NAVY } };
        if (data.showUnitPrice !== false) { row.getCell(7).numFmt = '#,##0.000 "zł"'; row.getCell(7).font = { name: 'Calibri', size: 9.5, color: { argb: 'FF6B7287' } }; }
      } else {
        const cc = data.withQty ? 9 : 7; const colL = (n) => String.fromCharCode(64 + n);
        row.values = [null, lp, l.name, l.meta.desc, l.unitLabel, l.price, ...(data.withQty ? [l.qty, l.qty && l.price !== null ? { formula: l.unit === 'k' ? `F${r}*G${r}/1000` : `F${r}*G${r}`, result: l.value } : null] : []),
          ...(xCarton ? [l.carton || null, l.cartonPcs || null, l.carton && l.price !== null ? { formula: l.unit === 'k' ? `F${r}*${colL(cc + 1)}${r}/1000` : l.unit === 'szt' ? `F${r}*${colL(cc + 1)}${r}` : `F${r}*${colL(cc)}${r}`, result: l.cartonPrice } : null] : [])];
        row.getCell(6).numFmt = fmt; if (xCarton) { row.getCell(cc + 2).numFmt = fmt; row.getCell(cc + 2).font = { name: 'Calibri', bold: true, color: { argb: NAVY } }; }
        if (data.withQty) { row.getCell(8).numFmt = fmt; row.getCell(8).font = { name: 'Calibri', bold: true, color: { argb: NAVY } }; }
      }
      for (let c = 2; c <= last; c++) {
        const cell = row.getCell(c);
        cell.font = { name: 'Calibri', size: 10, ...(cell.font || {}) };
        cell.border = { bottom: { style: 'thin', color: { argb: LINE } } };
        cell.alignment = { vertical: 'middle', horizontal: c === 2 ? 'center' : (typeof cell.value === 'number' || cell.value?.formula) ? 'right' : 'left', indent: c === 3 ? 1 : 0 };
        if (lp % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFD' } };
      }
      row.height = 17; r++;
    });
    ws.autoFilter = { from: { row: 11, column: 2 }, to: { row: r - 1, column: last } };
    if (!pricelist && ctx.totals.net > 0) {
      r++;
      [['Razem netto', ctx.totals.net, false], [`VAT ${s.vat}%`, ctx.totals.vat, false], ['Do zapłaty (brutto)', ctx.totals.gross, true]].forEach(([t, v, b]) => {
        ws.getCell(r, last - 1).value = t; ws.getCell(r, last).value = v; ws.getCell(r, last).numFmt = fmt;
        [last - 1, last].forEach((c) => { ws.getCell(r, c).font = { name: 'Calibri', bold: b, size: b ? 12 : 10, color: { argb: b ? NAVY : 'FF1F2537' } }; ws.getCell(r, c).alignment = { horizontal: 'right' }; });
        if (b) [last - 1, last].forEach((c) => { ws.getCell(r, c).border = { top: { style: 'medium', color: { argb: NAVY } } }; });
        r++;
      });
    }
    if ((data.extras || []).length) {
      r++; ws.mergeCells(r, 2, r, last); const h = ws.getCell(r, 2); h.value = 'Dodatkowe koszty'; h.font = { name: 'Calibri', bold: true, size: 10.5, color: { argb: NAVY } };
      h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SOFT } }; h.alignment = { indent: 1, vertical: 'middle' }; ws.getRow(r).height = 19; r++;
      data.extras.forEach((x) => {
        if (last - 2 > 3) ws.mergeCells(r, 3, r, last - 2);
        ws.getCell(r, 3).value = x.label; ws.getCell(r, 3).font = { name: 'Calibri', bold: true, size: 10 };
        ws.getCell(r, last - 1).value = x.per || ''; ws.getCell(r, last - 1).font = { name: 'Calibri', size: 9.5, color: { argb: 'FF6B7287' } }; ws.getCell(r, last - 1).alignment = { horizontal: 'right' };
        ws.getCell(r, last).value = x.price; ws.getCell(r, last).numFmt = fmt; ws.getCell(r, last).font = { name: 'Calibri', bold: true, color: { argb: NAVY } };
        for (let c = 2; c <= last; c++) ws.getCell(r, c).border = { bottom: { style: 'thin', color: { argb: LINE } } };
        r++;
      });
    }
    const leg = legendItems(lines);
    if (leg.length) {
      r++;
      ws.mergeCells(r, 2, r, last); const lc = ws.getCell(r, 2);
      lc.value = { richText: [{ text: 'Jak czytać oznaczenia kartonów? ', font: { name: 'Calibri', bold: true, size: 8.5, color: { argb: NAVY } } }, { text: LEGEND_RULE, font: { name: 'Calibri', size: 8.5, color: { argb: 'FF5B6478' } } }] };
      lc.alignment = { wrapText: true, vertical: 'top' }; ws.getRow(r).height = 26; r++;
      for (let i = 0; i < leg.length; i += 2) {
        ws.mergeCells(r, 2, r, last); const c = ws.getCell(r, 2);
        c.value = { richText: leg.slice(i, i + 2).flatMap((d, k) => [{ text: `${k ? '      ' : ''}${d.code}`, font: { name: 'Calibri', bold: true, size: 8.5, color: { argb: NAVY } } }, { text: ` = ${d.text}`, font: { name: 'Calibri', size: 8.5, color: { argb: 'FF5B6478' } } }]) };
        r++;
      }
    }
    r++;
    for (const b of data.blocks) {
      const lines2 = Math.max(2, Math.ceil(((b.body || '').length + 40) / 110) + (b.body.match(/\n/g) || []).length);
      ws.mergeCells(r, 2, r + lines2 - 1, last);
      const c = ws.getCell(r, 2); const promo = b.style === 'promo';
      c.value = { richText: [...(b.title ? [{ text: `${b.title}\n`, font: { name: 'Calibri', bold: true, size: 11, color: { argb: promo ? 'FFB8441F' : NAVY } } }] : []), { text: b.body || '', font: { name: 'Calibri', size: 10, color: { argb: promo ? 'FF4A3A33' : 'FF3A4766' } } }] };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: promo ? 'FFFFEDE1' : SOFT } }; c.alignment = { wrapText: true, vertical: 'middle', indent: 1 };
      if (promo) c.border = { left: { style: 'thick', color: { argb: 'FFE6643E' } } };
      r += lines2 + 1;
    }
    ws.mergeCells(r, 2, r, last); const nc = ws.getCell(r, 2); nc.value = s.footerNote; nc.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF6B7287' } }; r += 2;
    ws.mergeCells(r, 2, r, last); const fc = ws.getCell(r, 2);
    fc.value = `${s.companyName}${s.companyLine ? ' · ' + s.companyLine : ''} · ${s.companyDetails}`; fc.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FFFFFFFF' } };
    fc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; fc.alignment = { indent: 1, vertical: 'middle' }; ws.getRow(r).height = 22;
    return wb.xlsx.writeBuffer();
  }
  app.get('/api/offers/:id(\\d+)/xlsx', auth, wrap(async (req, res) => {
    need(req, false);
    const o = offerOr404(req.params.id, req);
    const buf = await renderXlsx(docContext(o, req));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileBase(o)}.xlsx"`);
    res.end(Buffer.from(buf));
  }));

  /** oferty tego klienta, które ta osoba widzi (załączniki do e-maila) */
  const listFor = (req, clientId) => { try { need(req, false); } catch { return []; }
    return db.prepare('SELECT * FROM offers WHERE client_id=? ORDER BY id DESC LIMIT 20').all(clientId).filter((o) => canSeeOffer(req.user, o))
      .map((o) => ({ id: o.id, number: o.number, title: o.title, at: o.created_at, issues: runCheck(req, { id: o.id, clientId: o.client_id, clientName: o.client_name, title: o.title, validUntil: o.valid_until, data: offerData(jparse(o.data, {})) }).issues.map((x) => x.text) })); };
  const pdfOf = async (req, id) => { need(req, false); const o = offerOr404(id, req); return { name: `${fileBase(o)}.pdf`, pdf: Buffer.from(await renderPdf(docContext(o, req))) }; };
  return { productMeta, listFor, pdfOf };
};
