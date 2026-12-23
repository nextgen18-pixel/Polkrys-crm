'use strict';
/* Importerzy opakowań jednorazowych. Imienny wykaz importerów według kodu towaru publikuje brytyjski urząd HMRC
   (uktradeinfo.com, Open Government Licence v3.0). Nie podaje kraju pochodzenia ani wartości. W reszcie Europy importerów poznaje się po innych śladach. */
const CODES = { talerze: [48236910, 48236100], tacki: [48236910], torty: [48236910], formy: [48236910], pizza: [48236910], klapowe: [48191000], wynos: [48236910, 48236990], /* kody pudełek kartonowych ma niemal każdy importer, więc przy pizzy i daniach na wynos bierzemy naczynia */ kubki: [48236990], torby: [48194000, 48193000] };
const URL0 = () => (process.env.UKTRADE_URL || 'https://api.uktradeinfo.com').replace(/\/$/, '');
const FIRM = /\b(ltd|limited|plc|llp|inc|gmbh|bv|b\.v\.|co|company|group|uk)\b\.?/i; const SKIP = /airline|airways|air lines|aviation|logistic|freight|courier|amazon|university|hospital|\bnhs\b|council/i;
const cache = new Map();
const codesOf = (products) => { const l = [...new Set((products || []).flatMap((x) => CODES[x] || []))]; return l.length ? l : CODES.talerze; };
const title = (s) => String(s || '').trim().toLowerCase().replace(/(^|[\s(&.-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Uk|Plc|Llp|Bv)\b/g, (m) => m.toUpperCase());
/** firmy, które sprowadzały te towary w tym i zeszłym roku; najpierw najbardziej regularne */
async function uk(products, jget, year = new Date().getFullYear()) {
  const codes = codesOf(products); const key = codes.join(); const old = cache.get(key); if (old && Date.now() - old.at < 864e5) return old.list; const m = new Map();
  for (const c of codes) {
    const q = new URLSearchParams({ $filter: `CommodityId eq ${c} and Year ge ${year - 1} and TradeTypeId ne 2`, $expand: 'Trader' });
    for (const x of (await jget(`${URL0()}/YearlyTrade?${q}`)).value || []) {
      const t = x.Trader || {}; const months = String(x.ImportMonths || '').split(',').map((y) => y.trim()).filter(Boolean); if (!months.length || !t.CompanyName || !FIRM.test(t.CompanyName) || SKIP.test(t.CompanyName) || /^AB10 1ZP$/i.test(t.PostCode || '')) continue; // AB10 1ZP: adres techniczny firm spoza kraju
      const o = m.get(t.TraderId) || { id: t.TraderId, name: title(t.CompanyName.replace(/\s+/g, ' ')), city: title([t.Address5, t.Address4, t.Address3, t.Address2].find((y) => y && y.trim()) || ''), address: [t.Address1, t.Address2, t.PostCode].filter((y) => y && y.trim()).map((y) => y.trim()).join(', '), months: new Set(), codes: new Set() };
      months.forEach((y) => o.months.add(y)); o.codes.add(c); m.set(t.TraderId, o);
    }
  }
  const list = [...m.values()].map((x) => ({ ...x, months: x.months.size, codes: [...x.codes] })).sort((a, b) => b.months - a.months || b.codes.length - a.codes.length || a.name.localeCompare(b.name)); cache.set(key, { at: Date.now(), list }); return list;
}
const Q = {
  de: ['Importeur Einweggeschirr Fernost Eigenimport', 'Direktimport Asien Einwegverpackungen Großhandel', 'Importeur Haushaltswaren Partyartikel Private Label'], fr: ['importateur vaisselle jetable importation directe Asie', 'importateur emballage alimentaire marque propre'], it: ['importatore stoviglie monouso importazione diretta Cina', 'importatore articoli monouso marchio proprio'], es: ['importador desechables importación directa China', 'importador vajilla desechable marca propia'],
  pt: ['importador descartáveis importação direta China'], nl: ['importeur wegwerpservies directe import Azië', 'importeur disposables eigen merk'], pl: ['importer naczyń jednorazowych z Chin', 'bezpośredni importer opakowań jednorazowych'], cs: ['dovozce jednorázového nádobí přímý dovoz z Číny'], sk: ['dovozca jednorazového riadu priamy dovoz'], hu: ['egyszer használatos edény importőr közvetlen import'],
  ro: ['importator vesela unica folosinta import direct China'], sv: ['importör engångsartiklar direktimport Asien'], da: ['importør engangsservice direkte import Asien'], en: ['importer disposable tableware direct import China', 'importer party tableware own brand wholesale'],
};
const queriesOf = (langs) => [...new Set(langs.flatMap((x) => Q[x] || Q.en))];
function section(cs, langs, cName) {
  return ['## Importerzy z Azji', 'To firmy, które sprowadzają opakowania jednorazowe, często z Chin, i sprzedają je hurtowniom lub sieciom. Dla nas to możliwi klienci: możemy zastąpić dostawę z daleka.',
    cs.includes('GB') && '- **Wielka Brytania:** jest urzędowy wykaz importerów według kodu towaru. Weź go narzędziem `search_sources` z `source: "importers"`, potem znajdź strony tych firm.', cs.includes('ES') && '- **Hiszpania:** jest katalog izb handlowych i urzędu skarbowego: https://directory.camara.es (import, kod towaru 4823, kraj Chiny). Jeśli nie możesz go otworzyć, napisz o tym handlowcowi.',
    cs.some((c) => !['GB', 'US'].includes(c)) && `- **${cs.filter((c) => !['GB', 'US'].includes(c)).map(cName).join(', ')}:** nie znamy imiennego wykazu z danych celnych do użycia automatycznie. Szukaj śladów na stronach firm: „import bezpośredni”, własna marka bez własnej fabryki, biuro w Azji, produkcja na zlecenie sieci.`,
    cs.includes('DE') && '- **Od marki do firmy:** w Niemczech publiczny rejestr opakowań LUCID (verpackungsregister.org) pokazuje, jaka firma zgłosiła daną markę. Przydaje się przy marce z eBaya, Amazona albo z półki w sieci.',
    `- **Hasła:** ${queriesOf(langs).slice(0, 10).map((x) => `„${x}”`).join(', ')}`, '- Kraj, z którego firma sprowadza, podaj w `reason` tylko wtedy, gdy widać go w źródle.'].filter(Boolean).join('\n');
}
module.exports = { uk, codesOf, queriesOf, section };
