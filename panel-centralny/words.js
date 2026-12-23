'use strict';
/**
 * Słownik słów branżowych do rozumienia mowy – wspólny dla całej firmy (Polkrys, RTM i panel).
 * Słowo trafia do rozpoznawania mowy (Scribe), a razem z tym, jak bywa źle słyszane – do Krisa i do pisania e-maili z głosu.
 * Dodaje każdy w CRM-ie, zmienia i usuwa autor albo administrator CRM-u. Tłumaczenie podane przy słowie idzie do słownika tłumacza (terms.js).
 */
const MAX = 300; const LIVE = 60; const LIVE_CHARS = 600; // Scribe przyjmuje 100 haseł / 1000 znaków – reszta jest dla nazw klientów i produktów
module.exports = ({ db, now, str, HttpError, TERMS }) => {
  db.exec("CREATE TABLE IF NOT EXISTS speech_words (id INTEGER PRIMARY KEY, word TEXT NOT NULL, heard TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);");
  const low = (s) => String(s).toLocaleLowerCase('pl'); const key = (w) => `${w.co}:${w.uid}`;
  const all = () => db.prepare('SELECT * FROM speech_words ORDER BY id DESC').all();
  const row = (id) => db.prepare('SELECT * FROM speech_words WHERE id=?').get(Number(id) || 0);
  /** najnowsze słowa dla rozpoznawania mowy */
  function live() { let n = 0; const out = []; for (const x of all()) { if (out.length >= LIVE) break; if (n + x.word.length > LIVE_CHARS) continue; n += x.word.length; out.push(x.word); } return out; }
  /** blok do polecenia dla AI, gdy tekst powstał z mowy */
  function block() {
    const l = all(); if (!l.length) return '';
    return `Słownik branżowy firmy (słowo; w nawiasie, jak program bywa je źle zapisuje). Gdy w zapisie mowy jest takie przekręcenie albo coś podobnie brzmiącego i pasuje to do sensu zdania, użyj słowa ze słownika. Gdy zdanie ma sens bez zmiany, nie zmieniaj go:\n${l.map((x) => `- ${x.word}${x.heard ? ` (${x.heard})` : ''}`).join('\n')}\n`;
  }
  return { live, block, mount(app, base, guard, wrap, W, known) {
    app.post(`${base}/words`, guard, wrap((req, res) => {
      const w = W(req); if (w.kind !== 'crm') throw new HttpError(400, 'Słownik jest w CRM-ie'); const b = req.body || {};
      const may = (t) => !!w.isAdmin || t.owner === key(w); const one = (s, n) => str(s, n).replace(/\s+/g, ' ').trim();
      if (b.action === 'save') {
        const id = Number(b.id) || 0; const old = id ? row(id) : null; if (id && !old) throw new HttpError(404, 'Tego słowa już nie ma'); if (old && !may(old)) throw new HttpError(403, 'Słowo może zmienić osoba, która je dodała, albo administrator');
        const word = one(b.word, 200); const term = one(b.term, 160); if (word.length < 2) throw new HttpError(400, 'Wpisz słowo');
        if (word.length > 50 || word.split(' ').length > 5) throw new HttpError(400, 'Słowo może mieć najwyżej 50 znaków i 5 wyrazów'); if (/[<>{}[\]\\"„”,;]/.test(word)) throw new HttpError(400, 'Wpisz jedno słowo albo nazwę, bez przecinków, cudzysłowów i nawiasów');
        const heard = [...new Map(one(b.heard, 600).replace(/[<>{}[\]\\"„”()]/g, ' ').split(/[,;]+/).map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 40)).filter((x) => x && low(x) !== low(word)).map((x) => [low(x), x])).values()].slice(0, 10).join(', ');
        const dup = all().find((x) => x.id !== id && low(x.word) === low(word)); if (dup) throw new HttpError(409, `To słowo już jest w słowniku: ${dup.word}`);
        db.transaction(() => { // gdy tłumaczenia nie da się zapisać, nie zapisuje się też słowo
          if (old) db.prepare('UPDATE speech_words SET word=?,heard=?,at=? WHERE id=?').run(word, heard, now(), id);
          else { if (db.prepare('SELECT COUNT(*) n FROM speech_words').get().n >= MAX) throw new HttpError(400, `Słownik jest pełny (${MAX} słów)`); db.prepare('INSERT INTO speech_words (word,heard,owner,by_name,at) VALUES (?,?,?,?,?)').run(word, heard, key(w), str(w.name, 100), now()); }
          if (term && !TERMS.all().some((x) => x.lang === b.lang && low(x.pl) === low(word) && low(x.term) === low(term))) TERMS.save(w, { lang: b.lang, pl: word, term });
        })();
      } else if (b.action === 'del') { const t = row(b.id); if (t) { if (!may(t)) throw new HttpError(403, 'Słowo może usunąć osoba, która je dodała, albo administrator'); db.prepare('DELETE FROM speech_words WHERE id=?').run(t.id); } } else if (b.action && b.action !== 'list') throw new HttpError(400, 'Nieznana czynność');
      const on = new Set(live()); const tr = TERMS.all();
      res.json({ words: all().sort((a, c) => a.word.localeCompare(c.word, 'pl')).map((t) => ({ id: t.id, word: t.word, heard: t.heard, by: t.by_name, mine: may(t), live: on.has(t.word), tr: tr.filter((x) => low(x.pl) === low(t.word)).map((x) => ({ lang: x.lang, term: x.term })) })), known, terms: tr.length });
    }));
  } };
};
