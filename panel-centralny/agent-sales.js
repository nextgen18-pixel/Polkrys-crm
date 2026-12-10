'use strict';
/* Raporty sprzedaży z Excela (tydzień / miesiąc) i słownik skrótów produktów – tylko Panel centralny.
   Plik (załącznik w rozmowie albo Pliki panelu) → podgląd (sales_preview) → import z mapowaniem kolumn
   (sales_import, po zatwierdzeniu) → tabele sales_reports / sales_rows → analizy SQL-em (sales_query):
   porównania okresów, wzrosty i spadki, cały rok. Słownik (product_dict) tłumaczy skróty na nazwy i grupy. */
const fs = require('fs');
const path = require('path');

module.exports = function agentSales({ db, now, str, HttpError, out, S, FILES, UPLOAD_DIR }) {
  db.exec(`CREATE TABLE IF NOT EXISTS sales_reports (id INTEGER PRIMARY KEY, label TEXT NOT NULL, period_from TEXT NOT NULL, period_to TEXT NOT NULL, file_name TEXT NOT NULL DEFAULT '',
      rows INTEGER NOT NULL DEFAULT 0, total_qty REAL, total_value REAL, created_by TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sales_rows (id INTEGER PRIMARY KEY, report_id INTEGER NOT NULL REFERENCES sales_reports(id) ON DELETE CASCADE,
      product TEXT NOT NULL DEFAULT '', product_name TEXT NOT NULL DEFAULT '', client TEXT NOT NULL DEFAULT '', salesperson TEXT NOT NULL DEFAULT '', region TEXT NOT NULL DEFAULT '',
      qty REAL, value REAL, extra TEXT NOT NULL DEFAULT '{}');
    CREATE INDEX IF NOT EXISTS sales_rows_rep ON sales_rows(report_id);
    CREATE INDEX IF NOT EXISTS sales_rows_prod ON sales_rows(product);
    CREATE TABLE IF NOT EXISTS product_dict (code TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', grp TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL);`);
  const TABLES = ['sales_reports', 'sales_rows', 'product_dict'];
  const DAY = /^\d{4}-\d\d-\d\d$/;

  /* ---------- plik ---------- */
  function fileOf(i, who) {
    if (i.file_id) { const f = FILES.own(i.file_id, who); return { name: f.name, p: path.join(UPLOAD_DIR, 'kris', f.token) }; }
    if (i.panel_file_id) { const m = db.prepare('SELECT * FROM files WHERE id=?').get(Number(i.panel_file_id)); if (!m) throw new HttpError(404, 'Nie ma takiego pliku w Plikach panelu'); return { name: m.filename, p: path.join(UPLOAD_DIR, m.stored_name) }; }
    throw new HttpError(400, 'Podaj file_id (załącznik z rozmowy) albo panel_file_id (Pliki panelu)');
  }
  const cellV = (v) => {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === 'object') { if ('result' in v) return cellV(v.result); if (v.richText) return v.richText.map((x) => x.text).join(''); if ('text' in v) return String(v.text); if (v.error) return ''; return ''; }
    return v;
  };
  async function sheetRows(f, sheet) {
    if (/\.csv$/i.test(f.name)) {
      const t = fs.readFileSync(f.p, 'utf8'); const sep = (t.split('\n')[0].match(/;/g) || []).length > (t.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
      return { sheets: ['CSV'], rows: t.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(sep).map((x) => x.replace(/^"|"$/g, '').trim())) };
    }
    if (!/\.(xlsx|xlsm)$/i.test(f.name)) throw new HttpError(400, 'Raport musi być plikiem Excel (.xlsx) albo CSV');
    const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(f.p);
    const names = wb.worksheets.map((w) => w.name);
    const ws = sheet ? wb.getWorksheet(sheet) : wb.worksheets[0];
    if (!ws) throw new HttpError(400, `Nie ma arkusza „${sheet}” (są: ${names.join(', ')})`);
    const rows = [];
    ws.eachRow({ includeEmpty: true }, (r, n) => { const a = []; r.eachCell({ includeEmpty: true }, (c, k) => { a[k - 1] = cellV(c.value); }); rows[n - 1] = a; });
    return { sheets: names, rows: Array.from(rows, (r) => r || []) };
  }
  const num = (v) => { if (typeof v === 'number') return v; const s = String(v ?? '').replace(/\s| |zł|PLN|szt\.?/gi, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); const n = Number(s); return s && Number.isFinite(n) ? n : null; };
  const colIdx = (c, hdr) => {
    if (c === undefined || c === null || c === '') return -1;
    if (/^[A-Z]{1,3}$/i.test(String(c))) return String(c).toUpperCase().split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const k = hdr.findIndex((h) => String(h).trim().toLowerCase() === String(c).trim().toLowerCase());
    if (k < 0) throw new HttpError(400, `Nie ma kolumny „${c}” w wierszu nagłówków (są: ${hdr.filter(Boolean).join(', ')})`);
    return k;
  };
  async function parse(i, who) {
    const f = fileOf(i, who);
    const { rows } = await sheetRows(f, i.sheet);
    const hr = Math.max(1, Number(i.header_row) || 1);
    const hdr = (rows[hr - 1] || []).map((x) => String(x ?? ''));
    const C = i.columns || {};
    const ix = Object.fromEntries(['product', 'product_name', 'client', 'salesperson', 'region', 'qty', 'value'].map((k) => [k, colIdx(C[k], hdr)]));
    if (ix.product < 0 && ix.product_name < 0) throw new HttpError(400, 'columns.product (skrót/kod) albo columns.product_name – która kolumna to produkt');
    if (ix.qty < 0 && ix.value < 0) throw new HttpError(400, 'columns.qty albo columns.value – ilość lub wartość sprzedaży');
    const extra = (Array.isArray(C.extra) ? C.extra : []).slice(0, 8).map((c) => [String(c), colIdx(c, hdr)]);
    const skip = (Array.isArray(i.skip_if) ? i.skip_if : ['suma', 'razem', 'total', 'ogółem']).map((x) => String(x).toLowerCase());
    const out = [];
    for (const r of rows.slice(hr)) {
      const g = (k) => (ix[k] >= 0 ? String(r[ix[k]] ?? '').trim() : '');
      const product = g('product'); const pname = g('product_name');
      if (!product && !pname) continue;
      const lab = `${product} ${pname} ${g('client')}`.toLowerCase();
      if (skip.some((s) => lab.startsWith(s) || lab.includes(` ${s}`))) continue;
      const qty = ix.qty >= 0 ? num(r[ix.qty]) : null; const value = ix.value >= 0 ? num(r[ix.value]) : null;
      if (qty === null && value === null) continue;
      out.push({ product, product_name: pname, client: g('client'), salesperson: g('salesperson'), region: g('region'), qty, value, extra: JSON.stringify(Object.fromEntries(extra.map(([n, k]) => [n, k >= 0 ? r[k] ?? '' : '']))) });
      if (out.length > 200000) throw new HttpError(400, 'Za dużo wierszy (maks. 200 000)');
    }
    if (!out.length) throw new HttpError(400, 'Nie znalazłem wierszy z danymi – sprawdź header_row i kolumny (sales_preview)');
    return { f, rows: out };
  }
  const sum = (rows, k) => Math.round(rows.reduce((a, r) => a + (r[k] || 0), 0) * 100) / 100;
  const money = (n) => (n === null || n === undefined ? '–' : n.toLocaleString('pl-PL', { maximumFractionDigits: 2 }));

  /* ---------- zapytania (tylko odczyt, tylko tabele raportów) ---------- */
  function query(sql) {
    const q = String(sql || '').trim().replace(/;\s*$/, '');
    if (!/^(select|with)\b/i.test(q) || q.includes(';')) throw new HttpError(400, 'Tylko jedno zapytanie SELECT');
    const refs = [...q.matchAll(/\b(?:from|join)\s+([a-z_][\w]*)/gi)].map((m) => m[1].toLowerCase());
    const ctes = [...q.matchAll(/\b([a-z_]\w*)\s+as\s*\(/gi)].map((m) => m[1].toLowerCase());
    const bad = refs.filter((t) => !TABLES.includes(t) && !ctes.includes(t));
    if (bad.length) throw new HttpError(400, `Dozwolone tabele: ${TABLES.join(', ')} (nie: ${bad.join(', ')})`);
    if (/\bpragma|attach|sqlite_|load_extension|readfile/i.test(q)) throw new HttpError(400, 'Niedozwolone zapytanie');
    const all = db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')").all().map((x) => x.name.toLowerCase());
    const words = new Set((q.toLowerCase().match(/[a-z_][\w]*/g) || []));
    const other = all.filter((t) => words.has(t) && !TABLES.includes(t));
    if (other.length) throw new HttpError(400, `Dozwolone tabele: ${TABLES.join(', ')} (nie: ${other.join(', ')})`);
    const st = db.prepare(q);
    if (!st.readonly) throw new HttpError(400, 'Tylko odczyt');
    const rows = st.all().slice(0, 500);
    return rows;
  }

  const panelOnly = (who) => { if (who?.kind === 'crm') throw new HttpError(403, 'Raporty sprzedaży są dostępne w Panelu centralnym'); };
  const READ = {
    async sales_preview(i, who) {
      panelOnly(who);
      const f = fileOf(i, who); const { sheets, rows } = await sheetRows(f, i.sheet);
      return out({ file: f.name, sheets, rows_total: rows.length, first_rows: rows.slice(0, 15).map((r, k) => ({ row: k + 1, cells: r.map((x) => (x === undefined ? '' : x)) })) });
    },
    async sales_query({ sql }, who) {
      panelOnly(who);
      return out({ reports: db.prepare('SELECT id, label, period_from, period_to, rows, total_qty, total_value FROM sales_reports ORDER BY period_from').all().length, rows: query(sql) });
    },
  };
  const ACT = {
    sales_import: {
      icon: '📊', label: 'Import raportu sprzedaży',
      async prepare(i, who) {
        panelOnly(who);
        if (!DAY.test(i.period_from || '') || !DAY.test(i.period_to || '') || i.period_from > i.period_to) throw new HttpError(400, 'period_from i period_to: RRRR-MM-DD (okres, którego dotyczy raport)');
        const label = str(i.label, 80).trim() || `${i.period_from} – ${i.period_to}`;
        const { f, rows } = await parse(i, who);
        const dup = db.prepare('SELECT id, label FROM sales_reports WHERE period_from=? AND period_to=?').get(i.period_from, i.period_to);
        const unknown = [...new Set(rows.map((r) => r.product).filter((p) => p && !db.prepare('SELECT 1 FROM product_dict WHERE code=?').get(p)))];
        const summary = [`Raport: ${label} (${i.period_from} – ${i.period_to})`, `Plik: ${f.name}${i.sheet ? `, arkusz ${i.sheet}` : ''}, nagłówki w wierszu ${Math.max(1, Number(i.header_row) || 1)}`,
          `Wierszy: ${rows.length} · ilość razem: ${money(sum(rows, 'qty'))} · wartość razem: ${money(sum(rows, 'value'))}`,
          `Przykład: ${rows.slice(0, 3).map((r) => `${r.product || r.product_name}${r.client ? ` / ${r.client}` : ''}: ${money(r.qty)} / ${money(r.value)}`).join('; ')}`,
          unknown.length ? `Skróty spoza słownika: ${unknown.length} (np. ${unknown.slice(0, 8).join(', ')})` : 'Wszystkie skróty są w słowniku',
          dup && `Zastąpi wcześniejszy raport za ten okres („${dup.label}”).`].filter(Boolean).join('\n');
        return { input: { ...i, label }, summary };
      },
      async run(i, ctx) {
        const { f, rows } = await parse(i, ctx.who);
        const tx = db.transaction(() => {
          const dup = db.prepare('SELECT id FROM sales_reports WHERE period_from=? AND period_to=?').get(i.period_from, i.period_to);
          if (dup) { db.prepare('DELETE FROM sales_rows WHERE report_id=?').run(dup.id); db.prepare('DELETE FROM sales_reports WHERE id=?').run(dup.id); }
          const id = Number(db.prepare('INSERT INTO sales_reports (label,period_from,period_to,file_name,rows,total_qty,total_value,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
            .run(i.label, i.period_from, i.period_to, f.name, rows.length, sum(rows, 'qty'), sum(rows, 'value'), ctx.who?.name || '', now()).lastInsertRowid);
          const ins = db.prepare('INSERT INTO sales_rows (report_id,product,product_name,client,salesperson,region,qty,value,extra) VALUES (?,?,?,?,?,?,?,?,?)');
          for (const r of rows) ins.run(id, r.product, r.product_name, r.client, r.salesperson, r.region, r.qty, r.value, r.extra);
          return id;
        });
        const id = tx();
        return `Raport #${id} „${i.label}” zaimportowany: ${rows.length} wierszy`;
      },
    },
    dict_set: {
      icon: '📖', label: 'Słownik produktów',
      async prepare(i, who) {
        panelOnly(who);
        const list = (Array.isArray(i.entries) ? i.entries : []).slice(0, 500).map((e) => ({ code: str(e?.code, 60).trim(), name: str(e?.name, 200).trim(), grp: str(e?.group, 80).trim(), unit: str(e?.unit, 40).trim(), note: str(e?.note, 300).trim(), del: !!e?.delete })).filter((e) => e.code);
        if (!list.length) throw new HttpError(400, 'entries: [{code, name, group, unit, note}]');
        return { input: { list }, summary: `Słownik produktów – ${list.length} wpis(y):\n${list.slice(0, 25).map((e) => (e.del ? `• usuń ${e.code}` : `• ${e.code} = ${e.name}${e.grp ? ` (grupa: ${e.grp})` : ''}${e.unit ? `, ${e.unit}` : ''}`)).join('\n')}${list.length > 25 ? `\n… i ${list.length - 25} więcej` : ''}` };
      },
      async run(i) {
        const up = db.prepare('INSERT INTO product_dict (code,name,grp,unit,note,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name, grp=excluded.grp, unit=excluded.unit, note=excluded.note, updated_at=excluded.updated_at');
        db.transaction(() => { for (const e of i.list) { if (e.del) db.prepare('DELETE FROM product_dict WHERE code=?').run(e.code); else up.run(e.code, e.name, e.grp, e.unit, e.note, now()); } })();
        return `Słownik: zapisano ${i.list.length} wpis(y) (razem w słowniku: ${db.prepare('SELECT COUNT(*) n FROM product_dict').get().n})`;
      },
    },
  };
  const SRC = { file_id: { type: 'integer', description: 'załącznik z tej rozmowy' }, panel_file_id: { type: 'integer', description: 'plik z sekcji Pliki panelu (list_files)' }, sheet: { type: 'string', description: 'nazwa arkusza (domyślnie pierwszy)' } };
  const TOOLS = [
    { name: 'sales_preview', description: 'Podgląd raportu sprzedaży w Excelu/CSV przed importem: arkusze i pierwsze 15 wierszy (z numerami), żeby ustalić wiersz nagłówków i kolumny.', input_schema: S({ ...SRC }) },
    { name: 'sales_import', description: 'AKCJA (wymaga zatwierdzenia): import raportu sprzedaży (tydzień, miesiąc…) do bazy raportów – potem można porównywać okresy i analizować cały rok (sales_query). Najpierw sales_preview. columns: litery kolumn (A, B…) albo dokładne nazwy z nagłówka. Raport za ten sam okres zastępuje poprzedni.',
      input_schema: S({ ...SRC, header_row: { type: 'integer' }, label: { type: 'string', description: 'np. „Listopad 2026”, „Tydzień 48/2026”' }, period_from: { type: 'string', description: 'RRRR-MM-DD' }, period_to: { type: 'string', description: 'RRRR-MM-DD' },
        columns: { type: 'object', properties: { product: { type: 'string', description: 'skrót/kod produktu' }, product_name: { type: 'string' }, client: { type: 'string' }, salesperson: { type: 'string' }, region: { type: 'string' }, qty: { type: 'string' }, value: { type: 'string', description: 'wartość netto' }, extra: { type: 'array', items: { type: 'string' }, description: 'inne kolumny do zachowania' } } },
        skip_if: { type: 'array', items: { type: 'string' }, description: 'wiersze zaczynające się od tych słów pomijam (domyślnie: suma, razem, total, ogółem)' } }, ['period_from', 'period_to', 'columns']) },
    { name: 'sales_query', description: 'Analiza zaimportowanych raportów sprzedaży – jedno zapytanie SELECT (SQLite) na tabelach: sales_reports(id,label,period_from,period_to,file_name,rows,total_qty,total_value), sales_rows(report_id,product,product_name,client,salesperson,region,qty,value,extra JSON), product_dict(code,name,grp,unit,note). Łącz sales_rows.product = product_dict.code, żeby pokazać pełne nazwy i grupy. Liczby z bazy, nie szacuj. Np. porównanie dwóch okresów, top wzrosty/spadki, suma roku po miesiącach.',
      input_schema: S({ sql: { type: 'string' } }, ['sql']) },
    { name: 'dict_set', description: 'AKCJA (wymaga zatwierdzenia): słownik skrótów produktów (legenda do raportów): code = skrót z raportu, name = pełna nazwa, group = grupa (np. kubki, pojemniki, chemia), unit, note. delete=true usuwa wpis. Gdy ktoś tłumaczy skrót („KP500 to kubek papierowy 500 ml”) albo wgra listę skrótów.',
      input_schema: S({ entries: { type: 'array', items: { type: 'object', properties: { code: { type: 'string' }, name: { type: 'string' }, group: { type: 'string' }, unit: { type: 'string' }, note: { type: 'string' }, delete: { type: 'boolean' } }, required: ['code'] } } }, ['entries']) },
  ];
  const contextLine = () => {
    const r = db.prepare('SELECT COUNT(*) n, MIN(period_from) a, MAX(period_to) b FROM sales_reports').get(); const d = db.prepare('SELECT COUNT(*) n FROM product_dict').get().n;
    return r.n || d ? `Raporty sprzedaży w bazie: ${r.n}${r.n ? ` (od ${r.a} do ${r.b})` : ''}; słownik produktów: ${d} skrótów` : '';
  };
  return { READ, ACT, TOOLS, contextLine };
};
