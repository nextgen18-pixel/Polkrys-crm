'use strict';
/**
 * Kontrola oferty tuż przed pobraniem PDF / Excela (okno „Zanim wyślesz tę ofertę”).
 *  Zwykły kod, bez modelu AI – nic nie kosztuje i działa także wtedy, gdy ktoś nie ma asystenta.
 *  Niczego nie zmienia i niczego nie blokuje: zwraca listę uwag, decyzja należy do człowieka.
 *  Zasada: lepiej przemilczeć drobiazg niż przeszkadzać – uwaga pojawia się tylko, gdy coś wygląda na pomyłkę.
 *
 *  check({ data, validUntil, title }, { today, refs, packOf }) → [{ k, text }]
 *   refs = wcześniejsze oferty, które ta osoba i tak widzi, od najnowszej: [{ number, client: bool, items }]
 *          (client = oferta dla tego samego klienta)
 */
const PRINT = /(?:na|za)?druk\p{L}*\s*[:–-]?\s*(?:\d|jedno|dwu|trzy|cztero|pełno|full|cmyk)|\d\s*[-+]?\s*kolor|(?:jedno|dwu|trzy|cztero|pełno)kolor|z\s+(?:na|za)drukiem/iu;
const NO_PRINT = /bez\s+(?:(?:na|za)druku|druku)|niezadrukowan/iu;
// tylko to, co na pewno jest wyliczeniem wewnętrznym; „koszt transportu 200 zł” albo „surowiec z recyklingu” to zwykła treść oferty
const COST = [
  /(?:koszt\p{L}*|cen[aąęy]?)\s+(?:włas|surow|zakup|produkcj|wytworz|materiał|tektur)/iu,
  /surow\p{L}*[^\d\n]{0,25}\d+[.,]\d/iu,
  /zł(?:\p{L}*)?\s*(?:\/|za)\s*(?:m\s?2(?!\d)|m²|m\.?\s?kw|metr\p{L}*\s+kw)/iu,
  /(?<!\p{L})(?:marż\p{L}*|marza|narzut\p{L}*)/iu,
  /(?<!\p{L})(?:wg|według|z)\s+kalkul/iu,
];
const PRICE_JUMP = 1.3; // ta sama osoba kupuje ten sam produkt: różnica od 30%
const PRICE_ODD = 2; // inni klienci: dopiero dwa razy drożej albo taniej
const norm = (t) => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');
const money = (v) => `${v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: v < 10 ? 3 : 2 })} zł`;
const cut = (t, n = 90) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };
const poz = (n) => (n === 1 ? 'pozycja' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'pozycje' : 'pozycji');

/** cena za sztukę (null, gdy nie da się jej policzyć) */
function perPiece(it, packOf) {
  if (it.price === null || it.price === undefined || !(it.price > 0)) return null;
  if (it.unit === 'k') return it.price / 1000;
  if (it.unit === 'szt' || !it.unit) return it.price;
  const pack = it.pack || (it.unit === 'op50' ? 50 : it.unit === 'op100' ? 100 : packOf(it.name));
  return pack ? it.price / pack : null;
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

function check({ data, validUntil, title }, { today, refs = [], packOf = () => null }) {
  const out = []; const items = data.items || []; const name = (it) => `„${cut(it.name, 60)}”`;
  /** kilka podobnych uwag = jedna linia na pozycję, najwyżej trzy, reszta zliczona */
  const many = (k, list) => { list.slice(0, 3).forEach((text) => out.push({ k, text })); if (list.length > 3) out.push({ k, text: `…i jeszcze ${list.length - 3} ${poz(list.length - 3)} z podobną uwagą do ceny.` }); };

  /* --- ceny --- */
  const none = items.filter((it) => it.price === null || it.price === undefined); const zero = items.filter((it) => it.price !== null && it.price !== undefined && !(it.price > 0));
  if (none.length) out.push({ k: 'noprice', text: none.length === 1 ? `${name(none[0])} nie ma ceny.` : `${none.length} ${poz(none.length)} bez ceny, np. ${name(none[0])}.` });
  if (zero.length) out.push({ k: 'zero', text: zero.length === 1 ? `${name(zero[0])} ma cenę 0 zł.` : `${zero.length} ${poz(zero.length)} z ceną 0 zł, np. ${name(zero[0])}.` });
  const seen = new Map(); const jumps = [];
  for (const r of refs) for (const x of r.items || []) {
    const p = perPiece(x, packOf); if (p === null) continue;
    const key = `${norm(x.name)}|${x.currency || 'PLN'}`; const e = seen.get(key) || { mine: null, other: [] };
    if (r.client) { if (!e.mine) e.mine = { p, number: r.number }; } else e.other.push(p);
    seen.set(key, e);
  }
  for (const it of items) {
    const p = perPiece(it, packOf); const e = p === null ? null : seen.get(`${norm(it.name)}|${it.currency || 'PLN'}`); if (!e) continue;
    if (e.mine) { const k = p / e.mine.p; if (k >= PRICE_JUMP - 1e-9 || k <= 1 / PRICE_JUMP + 1e-9) jumps.push(`${name(it)}: teraz ${money(p)} za sztukę, a w poprzedniej ofercie dla tego klienta (${e.mine.number}) było ${money(e.mine.p)}.`); }
    else if (e.other.length >= 3) { const m = median(e.other); const k = p / m; if (k >= PRICE_ODD || k <= 1 / PRICE_ODD) jumps.push(`${name(it)}: ${money(p)} za sztukę, a w innych ofertach zwykle około ${money(m)}.`); }
  }
  many('price', jumps);
  const dup = new Map();
  for (const it of items) { const key = [norm(it.name), it.unit, it.pack || '', it.qty || '', norm(it.note), norm(it.size)].join('|'); if (dup.has(key) && dup.get(key) !== it.price) { out.push({ k: 'dup', text: `${name(it)} jest w ofercie dwa razy, z różnymi cenami.` }); break; } dup.set(key, it.price); }
  if (data.withQty) { const q = items.filter((it) => !it.qty); if (q.length && q.length < items.length) out.push({ k: 'qty', text: q.length === 1 ? `${name(q[0])} nie ma ilości, więc nie wlicza się do sumy.` : `${q.length} ${poz(q.length)} bez ilości – nie wliczają się do sumy.` }); }

  /* --- nadruk --- */
  const extras = data.extras || []; const blocks = data.blocks || [];
  const head = [title, data.note, data.heroTitle, data.heroText, ...blocks.flatMap((b) => [b.title, b.body])].filter(Boolean).join('\n');
  const lines = [...items.map((it) => [it.name, it.note, it.size].filter(Boolean).join(' · ')), ...extras.map((x) => x.label)].filter(Boolean);
  if (NO_PRINT.test(head) && !PRINT.test(head)) {
    const hit = lines.find((l) => PRINT.test(l) && !NO_PRINT.test(l));
    if (hit) out.push({ k: 'print', text: `W treści jest „bez nadruku”, a w pozycjach jest nadruk: „${cut(hit, 70)}”.` });
    else if (data.plate?.price > 0) out.push({ k: 'print', text: `W treści jest „bez nadruku”, a oferta ma doliczoną matrycę do druku (${money(data.plate.price)}).` });
  }
  const both = lines.find((l) => NO_PRINT.test(l) && PRINT.test(l.replace(NO_PRINT, ' ')));
  if (both) out.push({ k: 'print', text: `Ta sama pozycja jest „bez nadruku” i z nadrukiem: „${cut(both, 70)}”.` });

  /* --- dane wewnętrzne: tylko pola, które trafiają do PDF --- */
  const visible = [data.note, data.heroTitle, data.heroText, ...blocks.flatMap((b) => [b.title, b.body]), ...items.flatMap((it) => [it.name, it.note, it.size]), ...extras.flatMap((x) => [x.label, x.per]), data.plate?.label, ...(data.variants || []).map((v) => v.title)];
  const leak = [...new Set(visible.filter(Boolean).flatMap((t) => String(t).split(/(?<=[.!?;])\s+|\n+/)).filter((z) => COST.some((rx) => rx.test(z))).map((z) => cut(z)))];
  leak.slice(0, 2).forEach((z) => out.push({ k: 'cost', text: `Klient zobaczy dane wewnętrzne: „${z}”.` }));
  if (leak.length > 2) out.push({ k: 'cost', text: `Takich miejsc z danymi wewnętrznymi jest razem ${leak.length}.` });

  /* --- termin --- */
  if (/^\d{4}-\d{2}-\d{2}$/.test(validUntil || '') && validUntil < today) out.push({ k: 'valid', text: `Oferta była ważna do ${validUntil.split('-').reverse().join('.')} – ten termin już minął.` });
  return out;
}
module.exports = { check, PRINT, NO_PRINT };
