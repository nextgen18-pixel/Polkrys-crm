'use strict';
/* Czytanie pliku e-maila w przeglądarce: .eml (wszystkie programy pocztowe), .msg (Outlook), .txt i .html.
   mfRead(plik) → { name, email, subject, date, text, files, parts }. W przeglądarce plik nigdzie nie jest wysyłany; files = nazwy załączników.
   parts = załączniki do odczytania na żądanie ({ name, type, inline, data() }) – używa ich Kris w panelu (agent-files.js).
   Ten sam plik w obu CRM-ach („Pisanie e-maili”, smart-mail.js) i w panelu (panel-centralny/mail-file.js, Node). */
const MF_MAX = 40 * 1024 * 1024;
const mfDec = (bytes, cs) => { const c = String(cs || 'utf-8').trim().toLowerCase().replace(/^cp-?(125\d)$/, 'windows-$1'); try { return new TextDecoder(c).decode(bytes); } catch { return new TextDecoder('windows-1250').decode(bytes); } };
/** bez podanego kodowania: UTF-8, a gdy to nie UTF-8 – polskie Windows */
const mfGuess = (bytes) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return mfDec(bytes, 'windows-1250'); } };
const mfBin = (s) => { const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 255; return a; };
const mfTidy = (t) => String(t || '').replace(/\r\n?/g, '\n').replace(/[\u200b\u200c\u200d\u2060\ufeff\u00ad\0]/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
/** HTML → tekst bez DOM (Node) */
function mfHtmlRaw(html) {
  const ch = (n) => { try { return String.fromCodePoint(n); } catch { return ''; } }; const EN = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', oacute: 'ó', Oacute: 'Ó', ndash: '–', mdash: '—', bdquo: '„', rdquo: '”', ldquo: '“', rsquo: '’', hellip: '…', euro: '€', auml: 'ä', ouml: 'ö', uuml: 'ü', szlig: 'ß', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü' };
  return mfTidy(String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|head|title|template)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/[ \t\r\n]+/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<li\b[^>]*>/gi, '\n- ').replace(/<\/t[dh]>/gi, ' ')
    .replace(/<\/?(p|div|tr|table|ul|ol|li|h[1-6]|blockquote|hr|section|article|pre)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&#x([0-9a-f]+);/gi, (_, x) => ch(parseInt(x, 16))).replace(/&#(\d+);/g, (_, x) => ch(Number(x))).replace(/&(\w+);/g, (m, x) => EN[x] ?? m).replace(/\n[ \t]+/g, '\n'));
}
/** HTML → tekst; DOMParser nie uruchamia skryptów i nie pobiera obrazków */
function mfHtml(html) {
  if (typeof DOMParser === 'undefined') return mfHtmlRaw(html); const d = new DOMParser().parseFromString(html, 'text/html'); d.querySelectorAll('script,style,head,title,template').forEach((x) => x.remove()); let out = '';
  const nl = () => { if (out && !out.endsWith('\n')) out += '\n'; };
  const walk = (n) => {
    if (n.nodeType === 3) { const t = n.nodeValue.replace(/[ \t\r\n]+/g, ' '); out += /(^|\s)$/.test(out) ? t.replace(/^ /, '') : t; return; } if (n.nodeType !== 1) return;
    if (n.tagName === 'BR') { out += '\n'; return; } if (/^(TD|TH)$/.test(n.tagName) && n.previousElementSibling && out && !/\s$/.test(out)) out += ' ';
    const block = /^(P|DIV|TR|TABLE|UL|OL|LI|H[1-6]|BLOCKQUOTE|HR|SECTION|ARTICLE|PRE)$/.test(n.tagName); if (block) nl(); if (n.tagName === 'LI') out += '- ';
    n.childNodes.forEach(walk); if (block) nl();
  };
  if (d.body) walk(d.body); return mfTidy(out);
}

/* ---------- .eml (MIME) ---------- */
function mfWords(v) { // =?utf-8?B?…?= ; sąsiednie części sklejamy przed odkodowaniem, bo litera bywa podzielona
  let s = String(v || '').replace(/\r?\n[ \t]+/g, ' '); if (/[\x80-\xff]/.test(s)) s = mfGuess(mfBin(s));
  return s.replace(/(=\?[^?\s]+\?[bq]\?[^?]*\?=)(\s+(?==\?[^?\s]+\?[bq]\?))?/gi, '$1').replace(/(?:=\?[^?\s]+\?[bq]\?[^?]*\?=)+/gi, (run) => {
    let out = ''; let cs = ''; let acc = ''; const flush = () => { if (acc) out += mfDec(mfBin(acc), cs); acc = ''; };
    for (const m of run.matchAll(/=\?([^?*\s]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi)) { if (m[1].toLowerCase() !== cs) { flush(); cs = m[1].toLowerCase(); } acc += /b/i.test(m[2]) ? mfB64(m[3]) : mfQp(m[3].replace(/_/g, ' ')); }
    flush(); return out;
  }).trim();
}
const mfB64 = (s) => { const c = s.replace(/[^A-Za-z0-9+/]/g, ''); try { return atob(c.slice(0, c.length - (c.length % 4 === 1 ? 1 : 0))); } catch { return ''; } };
const mfQp = (s) => s.replace(/=[ \t]*\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
function mfHead(raw) { const h = {}; for (const l of raw.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0) { const k = l.slice(0, i).trim().toLowerCase(); if (!(k in h)) h[k] = l.slice(i + 1).trim(); } } return h; }
/** parametr nagłówka, też w zapisie filename*=UTF-8''… i filename*0*= */
function mfPar(v, name) {
  const s = String(v || ''); const m = s.match(new RegExp(`(?:^|;)\\s*${name}\\s*=\\s*("(?:[^"\\\\]|\\\\.)*"|[^;\\s]+)`, 'i')); if (m) return mfWords(m[1].replace(/^"|"$/g, '').replace(/\\(.)/g, '$1'));
  const p = [...s.matchAll(new RegExp(`(?:^|;)\\s*${name}\\*(?:(\\d+)\\*?)?\\s*=\\s*("[^"]*"|[^;\\s]+)`, 'gi'))].sort((a, b) => (a[1] || 0) - (b[1] || 0)).map((x) => x[2].replace(/^"|"$/g, '')).join(''); if (!p) return '';
  const q = p.match(/^([^']*)'[^']*'(.*)$/s); return mfDec(mfBin((q ? q[2] : p).replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))), q?.[1] || 'utf-8');
}
function mfMime(raw, out, depth = 0) {
  const cut = raw.search(/\r?\n\r?\n/); const h = mfHead(cut < 0 ? raw : raw.slice(0, cut)); const body = cut < 0 ? '' : raw.slice(cut).replace(/^\r?\n\r?\n/, ''); if (!depth) out.head = h;
  const ct = h['content-type'] || 'text/plain'; const type = ct.split(';')[0].trim().toLowerCase(); const disp = h['content-disposition'] || ''; const name = mfPar(disp, 'filename') || mfPar(ct, 'name');
  if (type.startsWith('multipart/')) { const b = mfPar(ct, 'boundary'); if (!b || depth > 12) return; body.split(new RegExp(`(?:^|\\r?\\n)--${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*(?=\\r?\\n|$)`)).slice(1).forEach((p) => { const x = p.replace(/^\r?\n/, ''); if (x.trim()) mfMime(x, out, depth + 1); }); return; }
  if (type === 'message/rfc822' && depth) { out.files.push(name || 'dołączona wiadomość'); return; }
  if (!/^text\/(plain|html)$/.test(type) || /^\s*attachment/i.test(disp)) { const inline = type.startsWith('image/') && !!h['content-id'] && !/^\s*attachment/i.test(disp);
    if (name || inline) out.parts.push({ name: name || `zdjecie.${type.split('/')[1]}`, type, inline, data: () => { const e = (h['content-transfer-encoding'] || '').toLowerCase(); return mfBin(e.includes('base64') ? mfB64(body) : e.includes('quoted') ? mfQp(body) : body); } }); if (name && !(type.startsWith('image/') && h['content-id'] && !/^\s*attachment/i.test(disp))) out.files.push(name); return; }
  const enc = (h['content-transfer-encoding'] || '').toLowerCase(); const bytes = mfBin(enc.includes('base64') ? mfB64(body) : enc.includes('quoted') ? mfQp(body) : body); const cs = mfPar(ct, 'charset');
  let t = cs && !/^us-ascii$/i.test(cs) ? mfDec(bytes, cs) : mfGuess(bytes);
  if (type === 'text/plain') { if (/format\s*=\s*"?flowed/i.test(ct)) t = t.replace(/\r\n/g, '\n').replace(/^((?!-- $).* )\n(?![> ])/gm, '$1'); out.plain.push(t); } else out.html.push(t);
}
function mfEml(bytes) {
  let raw = ''; for (let i = 0; i < bytes.length; i += 32768) raw += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
  const o = { plain: [], html: [], files: [], parts: [], head: {} }; mfMime(raw.replace(/^(?:\r?\n)+/, ''), o); const h = o.head; if (!h.from && !h.subject && !h.date) throw new Error('To nie wygląda na plik e-maila');
  const f = mfWords(h.from); const m = f.match(/^(.*?)<([^<>]+)>\s*$/); const plain = mfTidy(o.plain.join('\n\n')); const html = plain.length > 20 ? '' : mfTidy(o.html.map(mfHtml).join('\n\n'));
  return { name: (m ? m[1] : '').replace(/^["'\s]+|["'\s]+$/g, ''), email: (m ? m[2] : f).trim(), subject: mfWords(h.subject), date: h.date ? new Date(h.date) : null, text: html.length > plain.length ? html : plain, files: o.files, parts: o.parts };
}

/* ---------- .msg (Outlook, plik złożony CFB) ---------- */
function mfCfb(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const bad = () => new Error('Plik .msg jest uszkodzony'); const END = 0xfffffff0;
  const S = 1 << v.getUint16(30, true); const M = 1 << v.getUint16(32, true); if (S < 512 || S > 4096 || M !== 64) throw bad(); const at = (n) => (n + 1) * S; const per = S / 4;
  const fatS = []; for (let i = 0; i < 109; i++) { const x = v.getUint32(76 + i * 4, true); if (x < END) fatS.push(x); }
  for (let d = v.getUint32(68, true), n = 0; d < END && n < 9999; n++) { for (let i = 0; i < per - 1; i++) { const x = v.getUint32(at(d) + i * 4, true); if (x < END) fatS.push(x); } d = v.getUint32(at(d) + S - 4, true); }
  const next = (n) => { const f = fatS[Math.floor(n / per)]; return f === undefined ? END : v.getUint32(at(f) + (n % per) * 4, true); };
  const chain = (s, max = Infinity) => { const out = []; for (let n = s; n < END && out.length * S < max; n = next(n)) { if (at(n) >= bytes.length || out.length > bytes.length / S) throw bad(); out.push(n); } return out; };
  const join = (secs, size) => { const out = new Uint8Array(secs.length * S); secs.forEach((n, i) => out.set(bytes.subarray(at(n), at(n) + S), i * S)); return size === undefined ? out : out.subarray(0, size); };
  const dir = join(chain(v.getUint32(48, true))); const dv = new DataView(dir.buffer); const mini = join(chain(v.getUint32(60, true))); const mv = new DataView(mini.buffer); const ent = [];
  for (let p = 0; p + 128 <= dir.length; p += 128) { const l = dv.getUint16(p + 64, true); ent.push({ name: new TextDecoder('utf-16le').decode(dir.subarray(p, p + Math.max(0, Math.min(64, l) - 2))), type: dir[p + 66], l: dv.getUint32(p + 68, true), r: dv.getUint32(p + 72, true), c: dv.getUint32(p + 76, true), start: dv.getUint32(p + 116, true), size: dv.getUint32(p + 120, true) }); }
  if (!ent.length) throw bad(); const root = join(chain(ent[0].start), ent[0].size);
  const data = (e) => { if (e.size >= 4096) return join(chain(e.start, e.size), e.size); const out = new Uint8Array(e.size); for (let n = e.start, i = 0; n < END && i < e.size; i += M) { out.set(root.subarray(n * M, n * M + Math.min(M, e.size - i)), i); n = n * 4 + 4 <= mini.length ? mv.getUint32(n * 4, true) : END; } return out; };
  const kids = (e) => { const out = []; const seen = new Set(); const st = [e.c]; while (st.length) { const i = st.pop(); if (i >= ent.length || seen.has(i)) continue; seen.add(i); out.push(ent[i]); st.push(ent[i].l, ent[i].r); } return out; };
  return { root: ent[0], kids, data };
}
function mfMsg(bytes) {
  const f = mfCfb(bytes);
  const props = (st, skip) => {
    const l = f.kids(st); const by = new Map(l.map((x) => [x.name.toLowerCase(), x])); const num = {}; const p = by.get('__properties_version1.0');
    if (p) { const d = f.data(p); const v = new DataView(d.buffer, d.byteOffset, d.byteLength); for (let i = skip; i + 16 <= d.length; i += 16) { const t = v.getUint32(i, true); num[t >>> 16] = (t & 0xffff) === 0x40 ? new Date((v.getUint32(i + 8, true) + v.getUint32(i + 12, true) * 4294967296) / 1e4 - 11644473600000) : v.getUint32(i + 8, true); } }
    const cp = (n) => (n === 65001 ? 'utf-8' : n >= 1250 && n <= 1258 ? `windows-${n}` : n >= 28591 && n <= 28606 ? `iso-8859-${n - 28590}` : '');
    const raw = (id) => { for (const t of ['001f', '001e', '0102']) { const e = by.get(`__substg1.0_${id}${t}`); if (e) return [t, f.data(e)]; } return null; };
    const text = (id) => { const x = raw(id); if (!x) return ''; if (x[0] === '001f') return mfDec(x[1], 'utf-16le').replace(/\0+$/, ''); const c = cp(id === '1013' ? num[0x3fde] : num[0x3ffd] || num[0x3fde]); return (c ? mfDec(x[1], c) : mfGuess(x[1])).replace(/\0+$/, ''); };
    return { l, num, text, raw };
  };
  const m = props(f.root, 32); const smtp = [m.text('5d01'), m.text('0c1f'), m.text('0065')].find((x) => /^[^\s@]+@[^\s@]+$/.test(x.trim())) || (m.text('007d').match(/^From:.*?<([^<>\s]+@[^<>\s]+)>/im) || [])[1] || '';
  const html = m.text('1013'); const plain = mfTidy(m.text('1000')); const text = plain.length > 20 || !html ? plain : mfHtml(html);
  const att = m.l.filter((x) => /^__attach_version1\.0_/i.test(x.name)).map((x) => props(x, 8)).map((a) => ({ name: a.text('3707') || a.text('3704') || a.text('3001'), type: a.text('370e').toLowerCase(), inline: !!(a.text('3712') && html.includes(`cid:${a.text('3712')}`)) || !!(a.num[0x7ffe] & 1), data: () => { const x = a.raw('3701'); return x && x[0] === '0102' ? x[1] : new Uint8Array(0); } })).filter((a) => a.name);
  const files = att.filter((a) => !a.inline).map((a) => a.name);
  if (!text && !m.text('0037')) throw new Error('W tym pliku nie ma treści wiadomości');
  return { name: m.text('0c1a') || m.text('0042'), email: smtp.trim(), subject: m.text('0037').trim(), date: m.num[0x0e06] || m.num[0x0039] || null, text, files, parts: att };
}

async function mfRead(file) {
  if (file.size > MF_MAX) throw new Error('Plik jest za duży (najwyżej 40 MB)'); let b;
  try { b = new Uint8Array(await file.arrayBuffer()); } catch { throw new Error('Program pocztowy nie oddał pliku. Zapisz wiadomość na dysku i przeciągnij plik albo wklej jej treść.'); }
  if (!b.length) throw new Error('Ten plik jest pusty. Zapisz wiadomość na dysku i przeciągnij plik albo wklej jej treść.'); const n = file.name.toLowerCase(); let r;
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) { if (!/\.(msg|oft)$/.test(n) && /\.\w+$/.test(n)) throw new Error('To nie jest e-mail. Wybierz plik .msg albo .eml.'); try { r = mfMsg(b); } catch (e) { throw e instanceof RangeError ? new Error('Plik .msg jest uszkodzony') : e; } }
  else if (/\.txt$/.test(n)) r = { text: mfTidy(mfGuess(b)) }; else if (/\.html?$/.test(n)) r = { text: mfHtml(mfGuess(b)) };
  else if (/\.(eml|mht|mhtml)$/.test(n) || file.type === 'message/rfc822' || !/\.\w{2,5}$/.test(n)) r = mfEml(b); else throw new Error('To nie jest e-mail. Wybierz plik .msg albo .eml.');
  if (!r.text && !r.subject) throw new Error('W tym pliku nie ma treści wiadomości');
  return { name: '', email: '', subject: '', files: [], parts: [], ...r, date: r.date && !Number.isNaN(r.date.getTime()) ? r.date : null };
}
if (typeof module !== 'undefined') module.exports = { mfRead };
