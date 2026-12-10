'use strict';
/**
 * Dopasowanie nazw „na ucho” – dla nazw klientów podyktowanych głosem (rozpoznawanie mowy często myli
 * podobnie brzmiące głoski: Bagstar / Backstar / Baxtar, Wiśniewski / Wiszniewski itd.).
 * score(a, b) ∈ [0, 1]: najlepsze z podobieństwa pisowni i „klucza fonetycznego”, także do pojedynczych słów nazwy.
 */
const FORMS = /\b(sp(ółka|olka)?\.?\s*z\s*o\.?\s*o\.?|s\.?\s*c\.?|s\.?\s*a\.?|sp\.?\s*k\.?|sp\.?\s*j\.?|p\.?\s*h\.?\s*u\.?|f\.?\s*h\.?\s*u\.?|ppuh|phu|fhu|firma|handlowa|usługowa|uslugowa|spółka|spolka|jawna|komandytowa|cywilna|zakład|zaklad)\b/gi;

const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')
  .replace(FORMS, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/** klucz fonetyczny: podobnie brzmiące głoski → ta sama litera, bez podwójnych liter */
function phon(s) {
  return plain(s)
    .replace(/rz/g, 'z').replace(/ch/g, 'h').replace(/sz|sch|sh/g, 's').replace(/cz|tsch|tch/g, 'c').replace(/dz|dź|dż/g, 'c')
    .replace(/ck|qu/g, 'k').replace(/ph/g, 'f').replace(/x/g, 'ks').replace(/th/g, 't')
    .replace(/[gkq]/g, 'k').replace(/[bp]/g, 'p').replace(/[dt]/g, 't').replace(/[wvf]/g, 'f').replace(/[zs]/g, 's').replace(/[yji]/g, 'i').replace(/[ou]/g, 'u').replace(/[ae]/g, 'a')
    .replace(/h/g, '').replace(/(.)\1+/g, '$1');
}
function lev(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length; if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const sim = (a, b) => (!a || !b ? 0 : 1 - lev(a, b) / Math.max(a.length, b.length));
const nospace = (s) => s.replace(/\s+/g, '');

function score(query, name) {
  const q = plain(query); const n = plain(name);
  if (!q || !n) return 0;
  if (n === q) return 1;
  if (n.includes(q) && q.length >= 3) return 0.95;
  const qp = phon(q); const np = phon(n);
  let best = Math.max(sim(nospace(q), nospace(n)), sim(nospace(qp), nospace(np)) * 0.97);
  // pojedyncze słowa / sąsiednie pary słów nazwy (np. „Pizzeria Bagstar Toruń” ↔ „backstar”)
  const words = n.split(' '); const qw = q.split(' ').length;
  for (let i = 0; i < words.length; i++) {
    for (let len = Math.max(1, qw - 1); len <= qw + 1 && i + len <= words.length; len++) {
      const part = words.slice(i, i + len).join(' ');
      if (part.length < 3) continue;
      best = Math.max(best, sim(nospace(q), nospace(part)) * 0.98, sim(nospace(qp), nospace(phon(part))) * 0.95);
    }
  }
  return Math.round(best * 100) / 100;
}

/** najlepsze dopasowania: items = [{ name, ... }] */
function match(query, items, { min = 0.55, limit = 10, key = (x) => x.name } = {}) {
  return items.map((x) => ({ x, s: Math.max(score(query, key(x)), x.company ? score(query, x.company) : 0) }))
    .filter((r) => r.s >= min).sort((a, b) => b.s - a.s).slice(0, limit).map((r) => ({ ...r.x, podobienstwo: r.s }));
}

module.exports = { score, match, phon, plain };
