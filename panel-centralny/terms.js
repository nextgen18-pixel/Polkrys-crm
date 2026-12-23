'use strict';
/**
 * Słownik branżowy tłumacza: jak ma się nazywać produkt lub pojęcie w danym języku. Wspólny dla Polkrys i RTM.
 * Używają go: tłumacz, odpowiedzi w języku klienta i pisanie e-maili. Dodaje każdy, zmienia i usuwa autor albo administrator CRM-u.
 */
const START = [ // hasła na start – można je zmienić lub usunąć w zakładce Tłumacz → Słownik
  ['tektura falista trójwarstwowa', 'single-wall corrugated board (3-ply)', 'einwellige Wellpappe (3-lagig)'], ['tektura falista pięciowarstwowa', 'double-wall corrugated board (5-ply)', 'zweiwellige Wellpappe (5-lagig)'],
  ['tektura lita', 'solid board', 'Vollpappe'], ['fala B', 'B-flute', 'B-Welle'], ['fala E', 'E-flute', 'E-Welle'], ['karton klapowy', 'regular slotted box (FEFCO 0201)', 'Faltkarton (FEFCO 0201)'], ['karton fasonowy', 'die-cut box', 'Stanzverpackung'],
  ['wykrojnik', 'cutting die', 'Stanzwerkzeug'], ['gramatura', 'grammage (g/m²)', 'Grammatur (g/m²)'], ['fleksodruk', 'flexographic printing', 'Flexodruck'], ['karton na pizzę', 'pizza box', 'Pizzakarton'],
  ['talerz papierowy', 'paper plate', 'Pappteller'], ['tacka papierowa', 'paper tray', 'Pappschale'], ['podkład pod tort', 'cake board', 'Tortenunterlage'], ['pudełko na tort', 'cake box', 'Tortenkarton'], ['kubek papierowy', 'paper cup', 'Pappbecher'],
  ['torba papierowa', 'paper bag', 'Papiertragetasche'], ['naczynia jednorazowe', 'disposable tableware', 'Einweggeschirr'], ['forma do wypieku', 'baking mould', 'Backform'], ['opakowanie zbiorcze', 'outer carton', 'Umkarton'],
  ['minimalne zamówienie', 'minimum order quantity (MOQ)', 'Mindestbestellmenge'], ['termin realizacji', 'lead time', 'Lieferzeit'], ['dopuszczony do kontaktu z żywnością', 'approved for food contact', 'für den Lebensmittelkontakt zugelassen'],
];
module.exports = ({ db, now, str, HttpError, LANGS }) => {
  const fresh = !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='translate_terms'").get();
  db.exec(`CREATE TABLE IF NOT EXISTS translate_terms (id INTEGER PRIMARY KEY, lang TEXT NOT NULL, pl TEXT NOT NULL, term TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);`);
  if (fresh) { const q = db.prepare('INSERT INTO translate_terms (lang,pl,term,at) VALUES (?,?,?,?)'); db.transaction(() => START.forEach(([pl, en, de]) => { q.run('en', pl, en, now()); q.run('de', pl, de, now()); }))(); }
  const low = (s) => String(s).toLocaleLowerCase('pl'); const key = (w) => `${w.co}:${w.uid}`; const MAX = 2000;
  const row = (id) => db.prepare('SELECT * FROM translate_terms WHERE id=?').get(Number(id) || 0);
  const same = (lang, pl, id) => db.prepare('SELECT * FROM translate_terms WHERE lang=?').all(lang).find((t) => t.id !== id && low(t.pl) === low(pl));
  /** blok do polecenia dla AI. lang = język docelowy; gdy to polski, wybieramy hasła, które mogą być w tekście obcym */
  function block(lang, text = '') {
    let l;
    if (lang && lang !== 'pl') { l = db.prepare('SELECT * FROM translate_terms WHERE lang=? ORDER BY id DESC').all(lang); if (l.length > 250) { const t = low(text); l = l.filter((x) => low(x.pl).split(/[^\p{L}\d]+/u).some((y) => y.length > 2 && t.includes(y.slice(0, Math.max(3, y.length - 3))))).slice(0, 250); } }
    else { const t = low(text); l = db.prepare('SELECT * FROM translate_terms ORDER BY id DESC').all().filter((x) => low(x.term).split(/[^\p{L}\d]+/u).some((y) => y.length > 3 && t.includes(y.slice(0, Math.max(4, y.length - 2))))).slice(0, 120); }
    return l.length ? `\nSłownik firmy (polskie hasło = tłumaczenie). Gdy to pojęcie występuje w tekście, użyj dokładnie tego odpowiednika, odmieniając go do zdania; nie wtrącaj haseł, których w tekście nie ma:\n${l.map((x) => `- ${x.pl} = ${x.term}${lang === 'pl' || !lang ? ` [${x.lang}]` : ''}${x.note ? ` (${x.note})` : ''}`).join('\n')}\n` : '';
  }
  const mayOf = (w) => (t) => !!w.isAdmin || t.owner === key(w); const one = (s, n) => str(s, n).replace(/\s+/g, ' ').trim();
  function save(w, b) {
    const may = mayOf(w);
    const id = Number(b.id) || 0; const old = id ? row(id) : null; if (id && !old) throw new HttpError(404, 'Tego hasła już nie ma'); if (old && !may(old)) throw new HttpError(403, 'Hasło może zmienić osoba, która je dodała, albo administrator');
    const lang = String(b.lang || ''); if (lang === 'pl' || !Object.hasOwn(LANGS, lang)) throw new HttpError(400, 'Wybierz język'); const pl = one(b.pl, 120); const term = one(b.term, 160); const note = one(b.note, 200); if (!pl || !term) throw new HttpError(400, 'Wpisz polskie hasło i jego tłumaczenie');
    const dup = same(lang, pl, id); if (dup) throw new HttpError(409, `To hasło już jest w słowniku: ${dup.pl} = ${dup.term}`);
    if (old) db.prepare('UPDATE translate_terms SET lang=?,pl=?,term=?,note=?,at=? WHERE id=?').run(lang, pl, term, note, now(), id);
    else { if (db.prepare('SELECT COUNT(*) n FROM translate_terms').get().n >= MAX) throw new HttpError(400, `Słownik jest pełny (${MAX} haseł)`); db.prepare('INSERT INTO translate_terms (lang,pl,term,note,owner,by_name,at) VALUES (?,?,?,?,?,?,?)').run(lang, pl, term, note, key(w), str(w.name, 100), now()); }
  }
  return { block, save, all: () => db.prepare('SELECT lang, pl, term FROM translate_terms').all(), mount(app, base, guard, wrap, W) {
    app.post(`${base}/terms`, guard, wrap((req, res) => {
      const w = W(req); if (w.kind !== 'crm') throw new HttpError(400, 'Słownik tłumacza jest w CRM-ie'); const b = req.body || {};
      const may = mayOf(w);
      if (b.action === 'save') {
        save(w, b);
      } else if (b.action === 'del') { const t = row(b.id); if (t) { if (!may(t)) throw new HttpError(403, 'Hasło może usunąć osoba, która je dodała, albo administrator'); db.prepare('DELETE FROM translate_terms WHERE id=?').run(t.id); } } else if (b.action && b.action !== 'list') throw new HttpError(400, 'Nieznana czynność');
      res.json({ terms: db.prepare('SELECT * FROM translate_terms').all().sort((a, c) => a.pl.localeCompare(c.pl, 'pl') || a.lang.localeCompare(c.lang)).map((t) => ({ id: t.id, lang: t.lang, pl: t.pl, term: t.term, note: t.note, by: t.by_name, mine: may(t) })) });
    }));
  } };
};
