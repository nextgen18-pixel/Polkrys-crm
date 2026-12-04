'use strict';
/** Landy (Niemcy, Austria): [nazwa niemiecka, polska]. W bazie trzymamy nazwę niemiecką w polu „voivodeship”. */
const LANDS = {
  DE: [['Baden-Württemberg', 'Badenia-Wirtembergia'], ['Bayern', 'Bawaria'], ['Berlin', 'Berlin'], ['Brandenburg', 'Brandenburgia'], ['Bremen', 'Brema'], ['Hamburg', 'Hamburg'],
    ['Hessen', 'Hesja'], ['Mecklenburg-Vorpommern', 'Meklemburgia-Pomorze Przednie'], ['Niedersachsen', 'Dolna Saksonia'], ['Nordrhein-Westfalen', 'Nadrenia Północna-Westfalia'],
    ['Rheinland-Pfalz', 'Nadrenia-Palatynat'], ['Saarland', 'Saara'], ['Sachsen', 'Saksonia'], ['Sachsen-Anhalt', 'Saksonia-Anhalt'], ['Schleswig-Holstein', 'Szlezwik-Holsztyn'], ['Thüringen', 'Turyngia']],
  AT: [['Burgenland', 'Burgenland'], ['Kärnten', 'Karyntia'], ['Niederösterreich', 'Dolna Austria'], ['Oberösterreich', 'Górna Austria'], ['Salzburg', 'Salzburg'],
    ['Steiermark', 'Styria'], ['Tirol', 'Tyrol'], ['Vorarlberg', 'Vorarlberg'], ['Wien', 'Wiedeń']],
};
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '').replace(/([aou])e/g, '$1');
/** „Sachsen (Saksonia)”, „Saksonia”, „Wien (Wiedeń - Austria)” → nazwa kanoniczna albo null */
function landOf(country, v) {
  const list = LANDS[country]; if (!list) return null;
  const raw = String(v || '').trim(); if (!raw) return null;
  // kolejno: całość, część przed nawiasem, nawias bez dopisku „ - Austria”
  const cands = [raw, raw.replace(/\s*\(.*$/, ''), ((raw.match(/\(([^)]+)\)/) || [])[1] || '').split(/\s+[-–]\s+/)[0]].filter(Boolean).map(norm);
  for (const k of cands) { const hit = list.find(([de, pl]) => norm(de) === k || norm(pl) === k); if (hit) return hit[0]; }
  return null;
}
module.exports = { LANDS, landOf };
