'use strict';
/**
 * Kalkulator lita (tacki) – z pliku „Kkal talerzy”, arkusz z tabelami GIETZ / Peerless.
 * Wartości na 1000 szt. (w zł):
 *   Koszt surowca = Format (m²) × GSM × Surowiec (zł/kg) / Użytki
 *   Transport auta (€) = km × €/km (albo kwota wpisana ręcznie, gdy km puste)
 *   Transport     = Transport auta (€) × kurs € / Palet w aucie (33) / Szt. na palecie × 1000
 *   Suma kosztów  = Koszt surowca + Transport + Karton + Etykieta + Pracownik
 *   Cena PLN      = Cena € × kurs €
 *   Marża         = Cena PLN − Suma kosztów;  Marża % = Marża / Cena PLN
 *   Est. marża    = Marża × Wydajność / 1000
 * Cenę można podać w € albo wyliczyć z marży (zł/1000, % lub estymowanej) – front liczy cenę € i ją zapisuje.
 * Kurs € – średni kurs NBP (tabela A), pobierany przy starcie i co 3 godziny; można go nadpisać ręcznie.
 */
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const ROW_FIELDS = { name: 'Produkt', w: 'Format', u: 'Użytki', gsm: 'GSM', mat: 'Surowiec', pal_qty: 'Szt. na palecie', karton: 'Karton', etykieta: 'Etykieta', prac: 'Pracownik', price_eur: 'Cena €', min_margin: 'Minimalna marża', est_qty: 'Wydajność' };
const API_KEYS = { name: 'name', w: 'w', u: 'u', gsm: 'gsm', mat: 'mat', palQty: 'pal_qty', karton: 'karton', etykieta: 'etykieta', prac: 'prac', priceEur: 'price_eur', estQty: 'est_qty', minMargin: 'min_margin' };
const FALLBACK_RATE = 4.3;

module.exports = function lita({ app, db, auth, wrap, HttpError, now, getCore }) {
  db.exec(`CREATE TABLE IF NOT EXISTS lita_groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', truck_eur REAL NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS lita_rows (id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL, position INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL DEFAULT '',
      w REAL, u REAL, gsm REAL, mat REAL, truck_qty REAL, karton REAL, etykieta REAL, prac REAL, price_eur REAL, est_qty REAL, updated_by INTEGER, updated_at INTEGER);`);
  const gcols = db.prepare('PRAGMA table_info(lita_groups)').all().map((c) => c.name);
  if (!gcols.includes('km')) db.exec('ALTER TABLE lita_groups ADD COLUMN km REAL');
  if (!gcols.includes('pallets')) db.exec('ALTER TABLE lita_groups ADD COLUMN pallets REAL NOT NULL DEFAULT 33');
  // „szt. w aucie” → „szt. na palecie” (auto = 33 palety), tak aby transport wyszedł taki sam
  if (!db.prepare('PRAGMA table_info(lita_rows)').all().some((c) => c.name === 'pal_qty')) {
    db.exec('ALTER TABLE lita_rows ADD COLUMN pal_qty REAL');
    db.exec('UPDATE lita_rows SET pal_qty = ROUND(truck_qty / 33.0) WHERE truck_qty > 0');
  }
  if (!db.prepare('PRAGMA table_info(lita_rows)').all().some((c) => c.name === 'min_margin')) db.exec("ALTER TABLE lita_rows ADD COLUMN min_margin TEXT NOT NULL DEFAULT ''");
  if (!gcols.includes('eur_km')) db.exec('ALTER TABLE lita_groups ADD COLUMN eur_km REAL NOT NULL DEFAULT 1.4');
  const core = () => getCore();
  if (!db.prepare('SELECT COUNT(*) n FROM lita_groups').get().n) {
    const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'kalkulator-lita.json'), 'utf8'));
    const insG = db.prepare('INSERT INTO lita_groups (name, title, truck_eur, position) VALUES (?,?,?,?)');
    const insR = db.prepare('INSERT INTO lita_rows (group_id, position, name, w, u, gsm, mat, pal_qty, karton, etykieta, prac, price_eur, est_qty) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
    db.transaction(() => seed.forEach((g, gi) => {
      const gid = insG.run(g.name, g.title || '', g.truckEur, gi).lastInsertRowid;
      g.rows.forEach((r, i) => insR.run(gid, i, r.name, r.w, r.u, r.gsm, r.mat, r.truckQty > 0 ? Math.round(r.truckQty / 33) : null, r.karton, r.etykieta, r.prac, r.priceEur, r.estQty));
    }))();
  }
  const need = (req) => { if (!core().feature(req.user, 'calculator')) throw new HttpError(403, 'Brak uprawnień do kalkulatora'); };

  /* ---------- kurs € (NBP) ---------- */
  async function fetchNbp() {
    try {
      const r = await fetch('https://api.nbp.pl/api/exchangerates/rates/a/eur/?format=json', { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('NBP ' + r.status);
      const j = await r.json(); const x = j.rates?.[0];
      if (!(x?.mid > 0)) throw new Error('NBP: brak kursu');
      core().setSetting('fx_eur_nbp', { rate: x.mid, date: x.effectiveDate, at: Date.now() });
    } catch (e) { console.error('kurs EUR', e.message); }
  }
  setTimeout(fetchNbp, 3000);
  setInterval(fetchNbp, 3 * 3600e3).unref?.();
  const fx = () => {
    const nbp = core().getSetting('fx_eur_nbp', null); const manual = core().getSetting('fx_eur_manual', null);
    if (manual > 0) return { rate: manual, source: 'manual', nbp };
    if (nbp?.rate) return { rate: nbp.rate, source: 'nbp', date: nbp.date, nbp };
    return { rate: FALLBACK_RATE, source: 'fallback', nbp: null };
  };

  const shapeRow = (r) => ({ id: r.id, groupId: r.group_id, name: r.name, w: r.w, u: r.u, gsm: r.gsm, mat: r.mat, palQty: r.pal_qty, karton: r.karton, etykieta: r.etykieta, prac: r.prac, priceEur: r.price_eur, estQty: r.est_qty, minMargin: r.min_margin || '' });
  const load = () => {
    const rows = db.prepare('SELECT * FROM lita_rows ORDER BY position, id').all();
    return db.prepare('SELECT * FROM lita_groups ORDER BY position, id').all().map((g) => ({ id: g.id, name: g.name, title: g.title, truckEur: g.truck_eur, pallets: g.pallets, km: g.km, eurKm: g.eur_km, rows: rows.filter((r) => r.group_id === g.id).map(shapeRow) }));
  };

  app.get('/api/lita', auth, wrap((req, res) => { need(req); res.json({ groups: load(), fx: fx() }); }));
  /**
   * Wycena tacek (tektura lita) dla asystenta Kris – te same formuły co kalkulator lita, na 1000 szt.
   *   { query: "T 10/16", overrides?: { mat, gsm, w, u, palQty, karton, etykieta, prac, priceEur }, margin_pct?, margin_zl?, rate? }
   * Nic nie zapisuje.
   */
  app.post('/api/lita/quote', auth, wrap((req, res) => {
    if (!(req.hub && req.kris === 'panel')) need(req);
    const b = req.body || {};
    const q = String(b.query || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const ov = b.overrides && typeof b.overrides === 'object' ? b.overrides : {};
    const f = fx(); const rate = Number(b.rate) > 0 && Number(b.rate) < 100 ? Number(b.rate) : f.rate;
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);
    const r2 = (v) => (v === null ? null : Math.round(v * 100) / 100);
    const out = [];
    for (const g of load()) {
      for (const r0 of g.rows) {
        const hay = `${g.name} ${g.title} ${r0.name}`.toLowerCase().replace(/\s+/g, ' ');
        if (q && !q.split(' ').every((t) => hay.includes(t))) continue;
        const r = { ...r0 }; for (const k of ['mat', 'gsm', 'w', 'u', 'palQty', 'karton', 'etykieta', 'prac', 'priceEur']) if (ov[k] !== undefined && ov[k] !== null && ov[k] !== '' && Number.isFinite(Number(ov[k]))) r[k] = Number(ov[k]);
        const mat = n(r.u) > 0 ? (n(r.w) * n(r.gsm) * n(r.mat)) / n(r.u) : 0;
        const tr = n(r.palQty) > 0 && n(g.pallets) > 0 ? ((n(g.truckEur) * rate) / n(g.pallets) / n(r.palQty)) * 1000 : 0;
        const sum = mat + tr + n(r.karton) + n(r.etykieta) + n(r.prac);
        let priceEur = r.priceEur === null || r.priceEur === undefined || r.priceEur === '' ? null : Number(r.priceEur); let from = 'cena € z kalkulatora';
        if (Number(b.margin_pct) > 0 && Number(b.margin_pct) < 100) { priceEur = sum / (1 - Number(b.margin_pct) / 100) / rate; from = `z marży ${b.margin_pct}%`; }
        else if (Number(b.margin_zl) > 0) { priceEur = (sum + Number(b.margin_zl)) / rate; from = `z marży ${b.margin_zl} zł/1000 szt.`; }
        const pln = priceEur === null ? null : priceEur * rate; const m = pln === null ? null : pln - sum;
        out.push({ group: g.name, group_title: g.title, product: r.name, per: '1000 szt.', koszt_surowca_zl: r2(mat), transport_zl: r2(tr), karton_zl: n(r.karton), etykieta_zl: n(r.etykieta), pracownik_zl: n(r.prac),
          suma_kosztow_zl: r2(sum), cena_eur: priceEur === null ? null : Math.round(priceEur * 10000) / 10000, cena_zl: r2(pln), cena_z: from, marza_zl: r2(m), marza_proc: pln ? Math.round((m / pln) * 1000) / 10 : null,
          wartosci: { format_m2: r.w, uzytki: r.u, gsm: r.gsm, surowiec_zl_kg: r.mat, szt_na_palecie: r.palQty, auto_eur: g.truckEur, palet_w_aucie: g.pallets } });
      }
    }
    if (!out.length) throw new HttpError(404, `Brak w kalkulatorze lita: „${b.query || ''}”. Produkty: ${load().flatMap((g) => g.rows.map((r) => r.name)).slice(0, 60).join(', ')}`);
    res.json({ kurs_eur: rate, kurs_zrodlo: Number(b.rate) > 0 ? 'podany' : f.source, formula: 'na 1000 szt.: surowiec = Format × GSM × Surowiec / Użytki; transport = auto € × kurs / palet w aucie / szt. na palecie × 1000; suma = surowiec + transport + karton + etykieta + pracownik; cena zł = cena € × kurs; marża = cena zł − suma', items: out.slice(0, 40), more: out.length > 40 ? out.length - 40 : 0 });
  }));
  app.put('/api/lita/fx', auth, wrap(async (req, res) => {
    need(req);
    const m = req.body?.manual;
    if (m === null || m === '' || m === undefined) { core().setSetting('fx_eur_manual', null); await fetchNbp(); } else {
      const v = Number(String(m).replace(',', '.')); if (!(v > 0 && v < 100)) throw new HttpError(400, 'Nieprawidłowy kurs');
      core().setSetting('fx_eur_manual', v);
    }
    res.json(fx());
  }));
  app.patch('/api/lita/rows/:id', auth, wrap((req, res) => {
    need(req);
    const r = db.prepare('SELECT * FROM lita_rows WHERE id=?').get(Number(req.params.id)); if (!r) throw new HttpError(404, 'Nie ma takiej pozycji');
    const sets = []; const vals = [];
    for (const [k, v] of Object.entries(req.body || {})) {
      const col = API_KEYS[k]; if (!col) continue;
      if (col === 'name') { sets.push('name=?'); vals.push(String(v ?? '').slice(0, 120)); continue; }
      if (col === 'min_margin') { sets.push('min_margin=?'); vals.push(String(v ?? '').trim().slice(0, 40)); continue; }
      let n = v === null || v === '' ? null : Number(String(v).replace(',', '.'));
      if (n !== null && (!Number.isFinite(n) || n < 0)) throw new HttpError(400, `Nieprawidłowa wartość: ${ROW_FIELDS[col]}`);
      if (col === 'u' && n !== null && n <= 0) throw new HttpError(400, 'Użytki muszą być większe od 0');
      sets.push(`${col}=?`); vals.push(n);
    }
    if (!sets.length) throw new HttpError(400, 'Nic do zmiany');
    db.prepare(`UPDATE lita_rows SET ${sets.join(',')}, updated_by=?, updated_at=? WHERE id=?`).run(...vals, req.user.id, now(), r.id);
    res.json(shapeRow(db.prepare('SELECT * FROM lita_rows WHERE id=?').get(r.id)));
  }));
  app.post('/api/lita/rows', auth, wrap((req, res) => {
    need(req);
    const g = db.prepare('SELECT id FROM lita_groups WHERE id=?').get(Number(req.body?.groupId)); if (!g) throw new HttpError(400, 'Wybierz tabelę');
    const pos = (db.prepare('SELECT MAX(position) p FROM lita_rows WHERE group_id=?').get(g.id).p ?? -1) + 1;
    const id = db.prepare('INSERT INTO lita_rows (group_id, position, name, u, karton, etykieta, prac, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(g.id, pos, String(req.body?.name || 'Nowa pozycja').slice(0, 120), 1, 0, 0, 0, req.user.id, now()).lastInsertRowid;
    res.json(shapeRow(db.prepare('SELECT * FROM lita_rows WHERE id=?').get(id)));
  }));
  app.delete('/api/lita/rows/:id', auth, wrap((req, res) => { need(req); db.prepare('DELETE FROM lita_rows WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); }));
  app.post('/api/lita/groups', auth, wrap((req, res) => {
    need(req);
    const name = String(req.body?.name || '').trim().slice(0, 60); if (!name) throw new HttpError(400, 'Podaj nazwę tabeli');
    const pos = (db.prepare('SELECT MAX(position) p FROM lita_groups').get().p ?? -1) + 1;
    const id = db.prepare('INSERT INTO lita_groups (name, title, truck_eur, position) VALUES (?,?,?,?)').run(name, String(req.body?.title || '').slice(0, 80), Number(req.body?.truckEur) || 0, pos).lastInsertRowid;
    res.json({ id });
  }));
  app.patch('/api/lita/groups/:id', auth, wrap((req, res) => {
    need(req);
    const g = db.prepare('SELECT * FROM lita_groups WHERE id=?').get(Number(req.params.id)); if (!g) throw new HttpError(404, 'Nie ma takiej tabeli');
    const b = req.body || {};
    if (typeof b.name === 'string' && b.name.trim()) db.prepare('UPDATE lita_groups SET name=? WHERE id=?').run(b.name.trim().slice(0, 60), g.id);
    if (typeof b.title === 'string') db.prepare('UPDATE lita_groups SET title=? WHERE id=?').run(b.title.trim().slice(0, 80), g.id);
    const numOrNull = (x, what) => { if (x === null || x === '') return null; const v = Number(String(x).replace(',', '.')); if (!(v >= 0)) throw new HttpError(400, `Nieprawidłowa wartość: ${what}`); return v; };
    // koszt auta wpisany ręcznie → kilometry przestają obowiązywać
    if (b.truckEur !== undefined) { const v = numOrNull(b.truckEur, 'koszt transportu') ?? 0; db.prepare('UPDATE lita_groups SET truck_eur=?, km=NULL WHERE id=?').run(v, g.id); }
    if (b.km !== undefined) db.prepare('UPDATE lita_groups SET km=? WHERE id=?').run(numOrNull(b.km, 'kilometry'), g.id);
    if (b.pallets !== undefined) { const v = numOrNull(b.pallets, 'palety w aucie'); if (!(v > 0)) throw new HttpError(400, 'Liczba palet musi być większa od 0'); db.prepare('UPDATE lita_groups SET pallets=? WHERE id=?').run(v, g.id); }
    if (b.eurKm !== undefined) db.prepare('UPDATE lita_groups SET eur_km=? WHERE id=?').run(numOrNull(b.eurKm, '€/km') ?? 0, g.id);
    const x = db.prepare('SELECT * FROM lita_groups WHERE id=?').get(g.id);
    if (x.km !== null) db.prepare('UPDATE lita_groups SET truck_eur=? WHERE id=?').run(Math.round(x.km * x.eur_km * 100) / 100, g.id);
    const y = db.prepare('SELECT * FROM lita_groups WHERE id=?').get(g.id);
    res.json({ truckEur: y.truck_eur, pallets: y.pallets, km: y.km, eurKm: y.eur_km });
  }));
  app.delete('/api/lita/groups/:id', auth, wrap((req, res) => {
    need(req);
    const id = Number(req.params.id);
    db.transaction(() => { db.prepare('DELETE FROM lita_rows WHERE group_id=?').run(id); db.prepare('DELETE FROM lita_groups WHERE id=?').run(id); })();
    res.json({ ok: true });
  }));

  /** Excel z formułami – ten sam układ kolumn co w CRM */
  app.get('/api/lita/xlsx', auth, wrap(async (req, res) => {
    need(req);
    const f = fx(); const groups = load();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Kalkulator lita', { views: [{ state: 'frozen', ySplit: 3 }] });
    const head = ['Produkt', 'Format (m²)', 'Użytki', 'GSM', 'Surowiec (zł/kg)', 'Koszt surowca /1000', 'Szt. na palecie', 'Transport /1000', 'Karton', 'Etykieta', 'Pracownik', 'Suma kosztów /1000', 'Wydajność (szt.)', 'Marża /1000', 'Marża %', 'Est. marża', 'Minimalna marża', 'Cena PLN /1000', 'Cena € /1000'];
    ws.columns = [{ width: 16 }, ...Array(18).fill({ width: 12 })];
    ws.getCell('A1').value = 'Kalkulator lita – tacki – Polkrys CRM'; ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF002776' } };
    ws.getCell('D1').value = 'Kurs €'; ws.getCell('D1').font = { bold: true };
    ws.getCell('E1').value = f.rate; ws.getCell('E1').font = { bold: true, color: { argb: 'FF002776' } }; ws.getCell('E1').numFmt = '0.0000';
    ws.getCell('F1').value = f.source === 'manual' ? 'kurs ustawiony ręcznie' : f.source === 'nbp' ? `NBP, ${f.date}` : 'kurs domyślny';
    ws.getCell('A2').value = `Stan na ${new Date().toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' })}. Wartości na 1000 szt. (zł), cena € – za 1000 szt.`;
    const navy = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002776' } };
    const input = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
    const calc = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F4F9' } };
    const price = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCE7F5' } };
    let n = 4;
    for (const g of groups) {
      ws.getCell(`A${n}`).value = `${g.name}${g.title ? ' – ' + g.title : ''}`; ws.getCell(`A${n}`).font = { bold: true, size: 12, color: { argb: 'FF002776' } };
      ws.getCell(`F${n}`).value = 'Transport auta (€)'; ws.getCell(`F${n}`).font = { bold: true };
      ws.getCell(`H${n}`).value = 'km'; ws.getCell(`I${n}`).value = g.km ?? null; ws.getCell(`J${n}`).value = '€/km'; ws.getCell(`K${n}`).value = g.eurKm; ws.getCell(`L${n}`).value = 'Palet w aucie'; ws.getCell(`M${n}`).value = g.pallets;
      ws.getCell(`G${n}`).value = g.km !== null && g.km !== undefined ? { formula: `I${n}*K${n}`, result: g.truckEur } : g.truckEur;
      ws.getCell(`G${n}`).font = { bold: true, color: { argb: 'FF002776' } }; ws.getCell(`G${n}`).numFmt = '#,##0.00 "€"';
      const truck = `$G$${n}`; const pal = `$M$${n}`; n++;
      const h = ws.getRow(n); head.forEach((t, i) => { const c = h.getCell(i + 1); c.value = t; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = navy; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
      h.height = 32; n++;
      for (const r of g.rows) {
        const row = ws.getRow(n);
        row.values = [r.name, r.w, r.u, r.gsm, r.mat,
          { formula: `IF(C${n}>0,B${n}*D${n}*E${n}/C${n},0)` }, r.palQty,
          { formula: `IF(G${n}>0,${truck}*$E$1/${pal}/G${n}*1000,0)` }, r.karton, r.etykieta, r.prac,
          { formula: `F${n}+H${n}+I${n}+J${n}+K${n}` }, r.estQty,
          { formula: `IF(S${n}="","",R${n}-L${n})` }, { formula: `IF(OR(S${n}="",R${n}=0),"",N${n}/R${n})` }, { formula: `IF(S${n}="","",N${n}*M${n}/1000)` },
          r.minMargin || null, { formula: `IF(S${n}="","",S${n}*$E$1)` }, r.priceEur];
        for (let c = 1; c <= 19; c++) {
          const cell = row.getCell(c);
          cell.fill = [6, 8, 12, 14, 15, 16].includes(c) ? calc : c >= 18 ? price : input;
          cell.border = { bottom: { style: 'hair', color: { argb: 'FFD5DBE6' } } };
          if ([6, 8, 9, 10, 11, 12, 14, 16, 18, 19].includes(c)) cell.numFmt = '#,##0.00';
          if (c === 15) cell.numFmt = '0.0%';
          if ([7, 13].includes(c)) cell.numFmt = '#,##0';
        }
        row.getCell(17).font = { italic: true, color: { argb: 'FFB45309' } }; row.getCell(18).font = { bold: true, color: { argb: 'FF002776' } }; row.getCell(19).font = { bold: true, color: { argb: 'FF002776' } };
        n++;
      }
      n += 2;
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="kalkulator-lita-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await wb.xlsx.write(res); res.end();
  }));
};
