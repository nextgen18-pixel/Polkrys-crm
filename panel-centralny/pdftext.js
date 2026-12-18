'use strict';
/* Tekst z PDF-a (konektor Claude: read_file zwraca PDF jako tekst, bo MCP nie przenosi dokumentów).
   pdfjs-dist ładowany leniwie; maks. 60 stron. Skan bez warstwy tekstu → pusty wynik. */
let lib = null;
module.exports = async function pdfText(buf, maxPages = 60) {
  lib ||= await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  const total = doc.numPages; const n = Math.min(total, maxPages);
  const pages = [];
  for (let i = 1; i <= n; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    let line = ''; const lines = [];
    for (const it of tc.items) { line += it.str; if (it.hasEOL) { lines.push(line); line = ''; } }
    if (line) lines.push(line);
    pages.push(`--- strona ${i} ---\n${lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')}`);
  }
  await doc.destroy();
  const txt = pages.join('\n');
  return txt.replace(/--- strona \d+ ---\n?/g, '').trim() ? `${txt}${total > n ? `\n(… pominięto strony ${n + 1}–${total})` : ''}` : '';
};
