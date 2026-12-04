'use strict';
/**
 * Podgląd plików w CRM (bez pobierania):
 *  - obrazy i PDF wyświetla przeglądarka (PDF przez pdf.js),
 *  - tekst / CSV, Excel (.xlsx) i Word (.docx) są zamieniane na HTML po stronie serwera.
 * Zwraca { kind: 'img' | 'pdf' | 'text' | 'html' | 'none', ... }.
 */
const fs = require('fs');
const path = require('path');

const MAX_TEXT = 512 * 1024;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ext = (name) => path.extname(String(name || '')).toLowerCase();

function kindOf(mime, name) {
  const e = ext(name);
  if (/^image\/(png|jpe?g|gif|webp|bmp)$/.test(mime) || ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'].includes(e)) return 'img';
  if (mime === 'application/pdf' || e === '.pdf') return 'pdf';
  if (/spreadsheetml|ms-excel\.sheet\.macro/.test(mime) || ['.xlsx', '.xlsm'].includes(e)) return 'xlsx';
  if (/wordprocessingml/.test(mime) || e === '.docx') return 'docx';
  if (/^text\//.test(mime) || /json|csv|xml/.test(mime) || ['.txt', '.csv', '.log', '.json', '.xml', '.md'].includes(e)) return 'text';
  return 'none';
}

function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toLocaleDateString('pl-PL');
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((r) => r.text).join('');
    if ('result' in v) return cellText(v.result);
    if (v.text) return String(v.text);
    if (v.hyperlink) return String(v.hyperlink);
    return '';
  }
  return String(v);
}

async function xlsxHtml(file) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const parts = [];
  wb.eachSheet((ws) => {
    if (parts.length >= 10) return;
    const maxR = Math.min(ws.rowCount, 1000); const maxC = Math.min(ws.columnCount, 40);
    let rows = '';
    for (let r = 1; r <= maxR; r++) {
      const row = ws.getRow(r); let tds = ''; let any = false;
      for (let c = 1; c <= maxC; c++) { const t = cellText(row.getCell(c).value); if (t) any = true; tds += `<td>${esc(t)}</td>`; }
      if (any) rows += `<tr><th>${r}</th>${tds}</tr>`;
    }
    const more = ws.rowCount > maxR ? `<p class="more">… pokazano ${maxR} z ${ws.rowCount} wierszy – pełny plik po pobraniu</p>` : '';
    parts.push(`<h3>${esc(ws.name)}</h3>${rows ? `<table>${rows}</table>` : '<p class="more">Arkusz jest pusty.</p>'}${more}`);
  });
  return parts.join('');
}

async function docxHtml(file) {
  const mammoth = require('mammoth');
  const r = await mammoth.convertToHtml({ path: file });
  // linki tylko http(s)/mailto – bez „javascript:”
  return r.value.replace(/href="(?!https?:|mailto:|#)[^"]*"/gi, 'href="#"');
}

const DOC_CSS = `body{font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1d2433;margin:16px;background:#fff}
table{border-collapse:collapse;font-size:12.5px;margin:6px 0 18px}td,th{border:1px solid #d5dbe6;padding:3px 7px;vertical-align:top;white-space:pre-wrap}
th{background:#f1f4f9;color:#7a8499;font-weight:500;text-align:right}h3{margin:14px 0 4px;font-size:15px;color:#0b2a6b}.more{color:#7a8499;font-size:12px}
img{max-width:100%;height:auto}pre{white-space:pre-wrap;word-break:break-word;font:13px/1.45 ui-monospace,Consolas,monospace;margin:0}`;
const doc = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>${DOC_CSS}</style></head><body>${body}</body></html>`;

/** f: { stored_name, mime, filename } */
async function preview(uploadDir, f) {
  const file = path.join(uploadDir, f.stored_name);
  if (!fs.existsSync(file)) return { kind: 'none', reason: 'Plik nie istnieje' };
  const k = kindOf(f.mime, f.filename);
  const base = { name: f.filename, mime: f.mime };
  try {
    if (k === 'img' || k === 'pdf') return { ...base, kind: k };
    if (k === 'text') {
      const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(Math.min(MAX_TEXT, fs.fstatSync(fd).size)); fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
      return { ...base, kind: 'html', html: doc(`<pre>${esc(buf.toString('utf8'))}</pre>`) };
    }
    if (k === 'xlsx') return { ...base, kind: 'html', html: doc(await xlsxHtml(file)) };
    if (k === 'docx') return { ...base, kind: 'html', html: doc(await docxHtml(file)) };
  } catch (e) {
    return { ...base, kind: 'none', reason: 'Nie udało się odczytać pliku – pobierz go, aby otworzyć' };
  }
  return { ...base, kind: 'none', reason: 'Podgląd tego typu pliku nie jest dostępny – pobierz go, aby otworzyć' };
}

module.exports = { preview, kindOf };
