'use strict';
/**
 * Kalkulator kartonów na pizzę (z pliku Kalkulator_pizza.xlsx):
 *   Bez nadruku = (Szer × Dł × Surowiec) / Uż + BOBST / Uż + Transport / Ilość na palecie
 *   1 kolor     = Bez nadruku + Druk 1K / Uż
 *   2 kolory    = Bez nadruku + Druk 2K / Uż
 * Transport: wartość przy pozycji albo wspólna (jak komórka $M$1 w Excelu).
 * Wartości są OSOBISTE (calc_own): zmiana dotyczy tylko osoby, która ją wpisała, i zostaje na jej koncie. calc_rows = wartości
 *   firmowe – widzi je każdy, kto nie wpisał własnych; zmienia je administrator („Zapisz moje jako firmowe”). Lista pozycji jest wspólna.
 * Dostęp: administrator i osoby z uprawnieniem „Kalkulator kartonów”.
 */
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const FIELDS = { w: 'Szer.', l: 'Dł.', u: 'Użytki', pal: 'Ilość na palecie', mat: 'Surowiec', p1: 'Druk 1K', p2: 'Druk 2K', tr: 'Transport', bobst: 'BOBST' };

module.exports = function calc({ app, db, auth, wrap, HttpError, now, getCore }) {
  db.exec(`CREATE TABLE IF NOT EXISTS calc_rows (
    id INTEGER PRIMARY KEY, code TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
    w REAL, l REAL, u REAL, pal REAL, mat REAL, p1 REAL, p2 REAL, tr REAL, bobst REAL,
    orig TEXT NOT NULL DEFAULT '{}', updated_by INTEGER, updated_at INTEGER)`);
  const core = () => getCore();
  if (!db.prepare('SELECT COUNT(*) n FROM calc_rows').get().n) {
    const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'kalkulator-pizza.json'), 'utf8'));
    const ins = db.prepare('INSERT INTO calc_rows (code, position, w, l, u, pal, mat, p1, p2, tr, bobst, orig) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    db.transaction(() => seed.forEach((r, i) => ins.run(r.code, i, r.w, r.l, r.u, r.pal, r.mat, r.p1, r.p2, r.tr, r.bobst, JSON.stringify(r))))();
  }
  // Opakowania z tektury falistej (pudełka, torty, hamburgery) – dopisywane, jeśli ich jeszcze nie ma
  {
    const extra = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'kalkulator-falista.json'), 'utf8'));
    const has = db.prepare('SELECT 1 FROM calc_rows WHERE lower(code)=lower(?)');
    const gone = new Set(getCore().getSetting('calc_deleted', []).map((c) => String(c).toLowerCase())); // usunięte ręcznie – nie wracają
    const missing = extra.filter((r) => !has.get(r.code) && !gone.has(r.code.toLowerCase()));
    if (missing.length) {
      let pos = db.prepare('SELECT MAX(position) p FROM calc_rows').get().p ?? -1;
      const ins = db.prepare('INSERT INTO calc_rows (code, position, w, l, u, pal, mat, p1, p2, tr, bobst, orig) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
      db.transaction(() => missing.forEach((r) => ins.run(r.code, ++pos, r.w, r.l, r.u, r.pal, r.mat, r.p1, r.p2, r.tr, r.bobst, JSON.stringify(r))))();
    }
  }
  db.exec('CREATE TABLE IF NOT EXISTS calc_own (user_id INTEGER NOT NULL, row_id INTEGER NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, row_id))');
  const DEFAULT_GLOBAL = { transport: 140, rounding: 2 };
  // row_id 0 = ustawienia ogólne (transport wspólny, zaokrąglenie)
  const ownOf = (user) => new Map(db.prepare('SELECT row_id, data FROM calc_own WHERE user_id=?').all(user.id).map((r) => [r.row_id, JSON.parse(r.data)]));
  const setOwn = (user, id, set) => {
    const cur = db.prepare('SELECT data FROM calc_own WHERE user_id=? AND row_id=?').get(user.id, id);
    db.prepare('INSERT INTO calc_own (user_id,row_id,data,updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id,row_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at').run(user.id, id, JSON.stringify({ ...(cur ? JSON.parse(cur.data) : {}), ...set }), now());
  };
  const isAdm = (user) => !!core().isAdmin(user);
  const baseGlobal = () => ({ ...DEFAULT_GLOBAL, ...core().getSetting('calc_global', {}) });
  const global = (user) => ({ ...baseGlobal(), ...(ownOf(user).get(0) || {}) });
  /** pozycje kalkulatora z wartościami tej osoby (bez tych, które u siebie usunęła) */
  const rowsOf = (user) => { const own = ownOf(user); return db.prepare('SELECT * FROM calc_rows ORDER BY position, id').all().filter((r) => !own.get(r.id)?.hidden).map((r) => ({ ...r, ...own.get(r.id) })); };
  const need = (req) => {
    if (!core().feature(req.user, 'calculator')) throw new HttpError(403, 'Brak uprawnień do kalkulatora kartonów');
  };
  const shape = (r) => ({ id: r.id, code: r.code, w: r.w, l: r.l, u: r.u, pal: r.pal, mat: r.mat, p1: r.p1, p2: r.p2, tr: r.tr, bobst: r.bobst, orig: JSON.parse(r.orig || '{}') });

  app.get('/api/calc', auth, wrap((req, res) => {
    need(req);
    res.json({ global: global(req.user), rows: rowsOf(req.user).map(shape), own: ownOf(req.user).size, admin: isAdm(req.user) });
  }));
  app.put('/api/calc/global', auth, wrap((req, res) => {
    need(req);
    const b = req.body || {}; const g = {};
    if (Number(b.transport) > 0) g.transport = Math.round(Number(b.transport) * 100) / 100;
    if ([2, 3].includes(Number(b.rounding))) g.rounding = Number(b.rounding);
    if (Object.keys(g).length) setOwn(req.user, 0, g);
    res.json(global(req.user));
  }));
  /**
   * Wycena z polecenia (asystent Kris): te same reguły i formuły co szybka oferta w kalkulatorze.
   *   { text: "32/4 ebsk 26/4 ebsk surowiec 0,92 bobst 0,40 bez nadruku" } → ceny pozycji w jednym wariancie.
   * Bez słowa o nadruku = BEZ NADRUKU (druk 1K/2K nie jest doliczany). Nic nie zapisuje.
   */
  app.post('/api/calc/quote', auth, wrap((req, res) => {
    if (!(req.hub && req.kris === 'panel')) need(req);
    const CP = require('./public/js/calcparse.js');
    const text = String(req.body?.text || '').slice(0, 3000);
    const codes = (Array.isArray(req.body?.codes) ? req.body.codes : []).map((c) => String(c).trim()).filter(Boolean).slice(0, 50);
    if (!text.trim() && !codes.length) throw new HttpError(400, 'text: podaj kartony, np. „32/4 ebsk bez nadruku”, albo codes: nazwy pozycji (np. pudełka z tektury falistej)');
    const rows = rowsOf(req.user).map(shape);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const g = global(req.user); const f = 10 ** (g.rounding || 2); const rnd = (v) => Math.round(v * f + 1e-9) / f;
    const P = CP.parse(text || ' ', rows, []);
    // pozycje podane nazwą (pudełka, torty, hamburgery z tektury falistej albo dokładny kod kartonu)
    const fold = (x) => String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9/]+/g, ' ').trim();
    for (const c of codes) {
      const fc = fold(c); const toks = fc.split(' ').filter(Boolean);
      const exact = rows.filter((r) => fold(r.code) === fc);
      const hit = exact.length ? exact : rows.filter((r) => { const rc = fold(r.code); return toks.every((t) => rc.includes(t)); });
      if (hit.length === 1 || (hit.length > 1 && hit.length <= 20 && exact.length)) hit.forEach((r) => { if (!P.items.includes(r.id)) P.items.push(r.id); });
      else if (hit.length > 1) P.ambiguous.push({ label: `${c} – pasuje kilka pozycji, wybierz`, ids: hit.slice(0, 30).map((r) => r.id) });
      else P.unknown.push(`${c} – brak w kalkulatorze`);
    }
    // kody łatwe do pomylenia w dyktowaniu (EBSK ↔ ESSK, EBSŚ ↔ ESSŚ): ten sam rozmiar, różnica jednej litery
    const parts = (code) => { const m = String(code).toUpperCase().match(/^(\d{2,3})\s*([A-ZŚ]{3,5})\s*\/?\s*([\d,.]+)?/u); return m ? { size: m[1], let: m[2], h: m[3] || '' } : null; };
    const near = (a, b) => a.length === b.length && [...a].filter((ch, i) => ch !== b[i]).length === 1;
    const confusable = [];
    for (const id of P.items) {
      const a = parts(byId.get(id).code); if (!a) continue;
      const alt = rows.filter((r) => r.id !== id && !P.items.includes(r.id)).filter((r) => { const b = parts(r.code); return b && b.size === a.size && b.h === a.h && near(a.let, b.let); }).map((r) => r.code);
      if (alt.length) confusable.push({ wybrany: byId.get(id).code, podobne: alt.slice(0, 5) });
    }
    const variant = P.variant ?? 0;
    const VN = ['bez nadruku', 'nadruk 1 kolor', 'nadruk 2 kolory'];
    const items = P.items.map((id) => {
      const row = byId.get(id); const src = CP.sourceRow(row, rows, variant); const eff = CP.effective(src, P.overrides);
      const r = eff.row; const tr = r.tr ?? g.transport;
      return {
        code: row.code, offer_name: CP.offerName(src.code), price_per_piece: rnd(CP.prices(r, g.transport)[variant]),
        price_without_changes: rnd(CP.prices(src, g.transport)[variant]),
        values_used: { szer: r.w, dl: r.l, surowiec: r.mat, uzytki: r.u, bobst: r.bobst, transport: tr, ilosc_na_palecie: r.pal, ...(variant === 1 ? { druk_1k: r.p1 } : variant === 2 ? { druk_2k: r.p2 } : {}) },
        changed_by_command: Object.keys(eff.changed),
      };
    });
    res.json({
      variant: VN[variant], variant_from: P.variant === null ? 'polecenie nie mówi o nadruku → bez nadruku (druk NIE jest doliczony)' : 'z polecenia',
      formula: variant === 0 ? 'Szer × Dł × Surowiec / Użytki + BOBST / Użytki + Transport / Ilość na palecie' : `jak bez nadruku + Druk ${variant}K / Użytki`,
      rounding: `${g.rounding} miejsca po przecinku`, transport_wspolny: g.transport,
      overrides: P.overrides.map((o) => ({ pole: FIELDS[o.field] || o.field, wartosc: o.value, zakres: o.scope })),
      items, ambiguous: P.ambiguous.map((a) => ({ label: a.label, options: a.ids.map((i) => byId.get(i)?.code).filter(Boolean) })), unknown: P.unknown, notes: P.notes,
      ...(confusable.length ? { podobne_kody: confusable, uwaga: 'Kody różniące się jedną literą (np. EBSK i ESSK) łatwo pomylić przy dyktowaniu – jeśli polecenie było mówione i nie masz pewności, zapytaj, który kod.' } : {}),
    });
  }));
  /** Zmiana pól wielu pozycji naraz: { ids: [...], set: { mat: 0.95, tr: null, ... } } */
  app.patch('/api/calc/rows', auth, wrap((req, res) => {
    need(req);
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Boolean).slice(0, 2000);
    const set = req.body?.set || {};
    const keys = Object.keys(set).filter((k) => k in FIELDS);
    if (!ids.length || !keys.length) throw new HttpError(400, 'Nic do zmiany');
    const vals = keys.map((k) => {
      if (k === 'tr' && (set[k] === null || set[k] === '')) return null; // null = transport wspólny
      const v = Number(set[k]);
      if (!Number.isFinite(v) || v < 0 || ((k === 'u' || k === 'pal') && v <= 0)) throw new HttpError(400, `Nieprawidłowa wartość: ${FIELDS[k]}`);
      return v;
    });
    const has = db.prepare('SELECT 1 FROM calc_rows WHERE id=?'); const own = Object.fromEntries(keys.map((k, i) => [k, vals[i]])); let n = 0;
    db.transaction(() => ids.forEach((id) => { if (has.get(id)) { setOwn(req.user, id, own); n++; } }))();
    res.json({ ok: true, changed: n });
  }));
  /** Nowa pozycja dodana ręcznie (np. „33 EBSK/4,0”) – te same pola i formuły co pozycje z Excela */
  app.post('/api/calc/rows', auth, wrap((req, res) => {
    need(req);
    const b = req.body || {};
    const code = String(b.code || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!code) throw new HttpError(400, 'Wpisz kod kartonu, np. 33 EBSK/4,0');
    if (db.prepare('SELECT id FROM calc_rows WHERE lower(code)=lower(?)').get(code)) throw new HttpError(400, `Pozycja „${code}” już jest w kalkulatorze`);
    const num = (k, req0, allowNull) => {
      const raw = b[k]; if ((raw === null || raw === '' || raw === undefined) && allowNull) return null;
      const v = Number(String(raw ?? '').replace(',', '.')); if (!Number.isFinite(v) || v < 0 || (req0 && v <= 0)) throw new HttpError(400, `Nieprawidłowa wartość: ${FIELDS[k]}`); return v;
    };
    const r = { code, w: num('w', true), l: num('l', true), u: num('u', true), pal: num('pal', true), mat: num('mat', true), p1: num('p1') ?? 0, p2: num('p2') ?? 0, tr: num('tr', false, true), bobst: num('bobst') ?? 0 };
    // miejsce w tabeli: za ostatnią pozycją tego samego rozmiaru (np. po innych „33 …”)
    const size = (code.match(/^(\d{2})\s/) || [])[1];
    const after = size ? db.prepare("SELECT MAX(position) p FROM calc_rows WHERE code LIKE ?").get(`${size} %`).p : null;
    const pos = after ?? (db.prepare('SELECT MAX(position) p FROM calc_rows').get().p ?? -1);
    db.transaction(() => {
      db.prepare('UPDATE calc_rows SET position=position+1 WHERE position>?').run(pos);
      db.prepare('INSERT INTO calc_rows (code, position, w, l, u, pal, mat, p1, p2, tr, bobst, orig, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(code, pos + 1, r.w, r.l, r.u, r.pal, r.mat, r.p1, r.p2, r.tr, r.bobst, JSON.stringify({ ...r, manual: true }), req.user.id, now());
    })();
    res.json({ ok: true, row: shape(db.prepare('SELECT * FROM calc_rows WHERE lower(code)=lower(?)').get(code)) });
  }));
  /** Usunięcie: administrator usuwa pozycję z listy firmy, pozostali tylko u siebie (wraca po „Przywróć wartości firmowe”). */
  const drop = (user, ids) => {
    if (isAdm(user)) return delRows(ids);
    const has = db.prepare('SELECT 1 FROM calc_rows WHERE id=?'); let n = 0;
    db.transaction(() => ids.forEach((id) => { if (has.get(Number(id))) { setOwn(user, Number(id), { hidden: true }); n++; } }))();
    return n;
  };
  /** Usunięcie z listy firmy (całkowicie). Kod trafia na listę usuniętych, żeby nie wrócił z pliku startowego. */
  const delRows = (ids) => {
    const gone = core().getSetting('calc_deleted', []);
    const sel = db.prepare('SELECT * FROM calc_rows WHERE id=?'); const del = db.prepare('DELETE FROM calc_rows WHERE id=?');
    let n = 0;
    db.transaction(() => ids.forEach((id) => { const r = sel.get(Number(id)); if (!r) return; del.run(r.id); db.prepare('DELETE FROM calc_own WHERE row_id=?').run(r.id); n++; if (!JSON.parse(r.orig || '{}').manual) gone.push(r.code); }))();
    core().setSetting('calc_deleted', [...new Set(gone)].slice(-2000));
    return n;
  };
  app.delete('/api/calc/rows/:id', auth, wrap((req, res) => {
    need(req);
    if (!drop(req.user, [req.params.id])) throw new HttpError(404, 'Nie ma takiej pozycji');
    res.json({ ok: true });
  }));
  app.post('/api/calc/rows/delete', auth, wrap((req, res) => {
    need(req);
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean).slice(0, 2000) : [];
    if (!ids.length) throw new HttpError(400, 'Nic nie zaznaczono');
    res.json({ ok: true, deleted: drop(req.user, ids), all: isAdm(req.user) });
  }));
  /** Powrót do wartości firmowych (usuwa własne) albo – excel:true – własne wartości = pierwotne z pliku Excel */
  app.post('/api/calc/reset', auth, wrap((req, res) => {
    need(req);
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Boolean);
    db.transaction(() => {
      if (ids.length) ids.forEach((id) => db.prepare('DELETE FROM calc_own WHERE user_id=? AND row_id=?').run(req.user.id, id));
      else db.prepare(`DELETE FROM calc_own WHERE user_id=?${req.body?.global ? '' : ' AND row_id<>0'}`).run(req.user.id);
      if (req.body?.excel !== true) return;
      for (const r of db.prepare('SELECT id, orig FROM calc_rows').all()) {
        if (ids.length && !ids.includes(r.id)) continue; const o = JSON.parse(r.orig || '{}'); if (o.w === undefined) continue;
        setOwn(req.user, r.id, { ...Object.fromEntries(Object.keys(FIELDS).map((k) => [k, o[k] ?? null])) });
      }
      if (req.body?.global) setOwn(req.user, 0, DEFAULT_GLOBAL);
    })();
    res.json({ ok: true });
  }));
  /** Administrator: jego wartości stają się firmowymi. Własne wartości innych osób zostają bez zmian. */
  app.post('/api/calc/publish', auth, wrap((req, res) => {
    need(req); if (!isAdm(req.user)) throw new HttpError(403, 'Wartości firmowe zmienia administrator');
    let n = 0;
    db.transaction(() => {
      for (const [id, own] of ownOf(req.user)) {
        const ks = Object.keys(own).filter((k) => k in FIELDS);
        if (!id) core().setSetting('calc_global', { ...baseGlobal(), ...own });
        else if (ks.length) { db.prepare(`UPDATE calc_rows SET ${ks.map((k) => `${k}=?`).join(',')}, updated_by=?, updated_at=? WHERE id=?`).run(...ks.map((k) => own[k]), req.user.id, now(), id); n++; }
      }
      db.prepare('DELETE FROM calc_own WHERE user_id=?').run(req.user.id);
    })();
    res.json({ ok: true, changed: n });
  }));

  /** Kalkulator do Excela – ten sam układ i formuły co w pliku źródłowym */
  app.get('/api/calc/xlsx', auth, wrap(async (req, res) => {
    need(req);
    const g = global(req.user);
    const rows = rowsOf(req.user);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Kalkulator', { views: [{ state: 'frozen', ySplit: 5 }] });
    ws.columns = [{ width: 50 }, ...Array(9).fill({ width: 11 }), { width: 13 }, { width: 13 }, { width: 13 }, { width: 12 }, { width: 8 }, { width: 12 }, { width: 11 }];
    ws.getCell('A1').value = 'Kalkulator kartonów i opakowań – Polkrys CRM';
    ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF002776' } };
    ws.getCell('A2').value = `Stan na ${new Date().toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' })}. Transport „wspólny” = komórka M1.`;
    ws.getCell('L1').value = 'TRANSPORT'; ws.getCell('M1').value = g.transport;
    ws.getCell('L1').font = { bold: true }; ws.getCell('M1').font = { bold: true, color: { argb: 'FF002776' } };
    const head = ['Kod', 'Szer.', 'Dł.', '*Uż', 'Ilość na palecie', 'Surowiec', 'Druk 1K', 'Druk 2K', 'Transport', 'BOBST', 'Bez nadruku', '1 kolor', '2 kolory', 'Tektura', 'Gsm', 'Min. prod (szt.)', 'Min. prod (=pal)'];
    const h = ws.getRow(5); head.forEach((t, i) => { const c = h.getCell(i + 1); c.value = t; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002776' } }; c.alignment = { horizontal: 'center', wrapText: true }; });
    h.height = 30;
    const money = '#,##0.00 "zł"';
    rows.forEach((r, i) => {
      const n = 6 + i;
      const base = `((B${n}*C${n}*F${n})/D${n})+(J${n}/D${n})+(I${n}/E${n})`;
      const tr = r.tr ?? g.transport;
      const b0 = (r.w * r.l * r.mat) / r.u + r.bobst / r.u + tr / r.pal;
      ws.getRow(n).values = [r.code, r.w, r.l, r.u, r.pal, r.mat, r.p1, r.p2,
        r.tr === null ? { formula: '$M$1', result: g.transport } : r.tr, r.bobst,
        { formula: base, result: b0 }, { formula: `${base}+(G${n}/D${n})`, result: b0 + r.p1 / r.u }, { formula: `${base}+(H${n}/D${n})`, result: b0 + r.p2 / r.u }];
      ['K', 'L', 'M'].forEach((c) => { ws.getCell(`${c}${n}`).numFmt = money; });
      const o = JSON.parse(r.orig || '{}');
      if (o.tektura) ws.getCell(`N${n}`).value = o.tektura;
      if (o.gsm) ws.getCell(`O${n}`).value = o.gsm;
      if (o.min) { ws.getCell(`P${n}`).value = o.min; ws.getCell(`Q${n}`).value = { formula: `P${n}/E${n}`, result: o.min / r.pal }; ws.getCell(`Q${n}`).numFmt = '0.00'; }
    });
    ws.autoFilter = { from: 'A5', to: `Q${5 + rows.length}` };
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="kalkulator-kartonow-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await wb.xlsx.write(res); res.end();
  }));
};
