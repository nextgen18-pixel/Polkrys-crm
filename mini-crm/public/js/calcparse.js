'use strict';
/* =====================================================================
 * Rozpoznawanie poleceń szybkiej oferty (pisanych i dyktowanych głosem)
 *   „26/4 ebsk 40/4 bbsk bobst 0,40 transport 120 bez nadruku dla AGA”
 *   „dwadzieścia sześć na cztery e be es ka, bobst zero przecinek czterdzieści”
 * ===================================================================== */
(function (root) {
  const UNITS = { zero: 0, jeden: 1, jedna: 1, jedno: 1, jednego: 1, jednym: 1, dwoma: 2, dwu: 2, dwa: 2, dwie: 2, dwóch: 2, trzy: 3, trzech: 3, cztery: 4, czterech: 4, pięć: 5, pieć: 5, piec: 5, pięciu: 5,
    sześć: 6, szesc: 6, sześciu: 6, siedem: 7, siedmiu: 7, osiem: 8, ośmiu: 8, dziewięć: 9, dziewiec: 9, dziewięciu: 9 };
  const TEENS = { dziesięć: 10, dziesiec: 10, jedenaście: 11, dwanaście: 12, trzynaście: 13, czternaście: 14, piętnaście: 15, pietnascie: 15, szesnaście: 16, siedemnaście: 17, osiemnaście: 18, dziewiętnaście: 19 };
  const TENS = { dwadzieścia: 20, dwadziescia: 20, trzydzieści: 30, trzydziesci: 30, czterdzieści: 40, czterdziesci: 40, pięćdziesiąt: 50, piecdziesiat: 50, sześćdziesiąt: 60, szescdziesiat: 60,
    siedemdziesiąt: 70, osiemdziesiąt: 80, dziewięćdziesiąt: 90 };
  const HUNDREDS = { sto: 100, dwieście: 200, dwiescie: 200, trzysta: 300, czterysta: 400, pięćset: 500, piecset: 500, sześćset: 600, siedemset: 700, osiemset: 800, dziewięćset: 900 };
  const THOUSANDS = /^tysi(ąc|ące|ęcy|ac|ace|ecy)$/;
  const numWord = (w) => (w in UNITS ? ['u', UNITS[w]] : w in TEENS ? ['t', TEENS[w]] : w in TENS ? ['d', TENS[w]] : w in HUNDREDS ? ['h', HUNDREDS[w]] : THOUSANDS.test(w) ? ['k', 1000] : null);
  /** Słowa liczebników → cyfry („dwadzieścia sześć” → 26, „sto dwadzieścia” → 120) */
  function wordsToDigits(tokens) {
    const out = [];
    for (let i = 0; i < tokens.length;) {
      const nw = numWord(tokens[i]);
      if (!nw) { out.push(tokens[i]); i++; continue; }
      let total = 0; let cur = 0; let last = 'x'; let zeroLead = false;
      if (nw[0] === 'u' && nw[1] === 0) { out.push('0'); i++; continue; }
      while (i < tokens.length) {
        const n = numWord(tokens[i]); if (!n || (n[0] === 'u' && n[1] === 0)) break;
        // „… dwa kolory” / „… jeden kolor” – to wariant nadruku, nie część liczby
        if (n[0] === 'u' && last !== 'x' && /^kolor/.test(tokens[i + 1] || '')) break;
        const [t, v] = n;
        const order = { h: 3, d: 2, t: 2, u: 1, k: 4 };
        if (t === 'k') { total += (cur || 1) * 1000; cur = 0; last = 'k'; i++; continue; }
        if (last !== 'x' && last !== 'k' && order[t] >= order[last]) break; // „dwadzieścia sześć dwadzieścia” → dwie liczby
        if (last === 'd' && t === 't') break;
        cur += v; last = t; i++;
      }
      out.push(String(total + cur)); void zeroLead;
    }
    return out;
  }
  // litery mówione; rozpoznawanie mowy często myli B z P („pe”), więc wszystko podobne do B to B
  const LETTERS = { e: 'e', ee: 'e', eh: 'e', he: 'e', ej: 'e', ę: 'e', a: 'e',
    be: 'b', bee: 'b', b: 'b', bé: 'b', bi: 'b', bie: 'b', bję: 'b', pe: 'b', pę: 'b', p: 'b', pi: 'b', pie: 'b', pee: 'b', we: 'b', de: 'b', te: 'b',
    es: 's', ess: 's', esz: 's', s: 's', ez: 's', is: 's', eś: 'ś', 'ś': 'ś', esi: 'ś', esia: 'ś', eści: 'ś', iś: 'ś',
    ka: 'k', k: 'k', kah: 'k', kaa: 'k', ga: 'k', kat: 'k', ce: 'c', c: 'c', cé: 'c', se: 'c' };
  // skróty kartonów zapisane z „p” zamiast „b” (np. „epsk”, „ppsk”) → „ebsk”, „bbsk”
  const fixCode = (w) => {
    if (!/^[ebp][bpsz][sz]?[sz]?c?[kśgs]$/.test(w)) return w;
    let x = w.replace(/p/g, 'b').replace(/z/g, 's').replace(/g$/, 'k');
    if (/^[eb][bs]s$/.test(x)) x = x.slice(0, 2) + 'ś'; // „ebss” → EBSŚ
    if (/^[eb]s(?!s)/.test(x) && x.length === 3) x = x[0] + 's' + x.slice(1); // „esk” → ESSK
    return /^[eb][bs]s(s|c)?[kś]$/.test(x) || /^[eb][bs]sc?[kś]$/.test(x) ? x : w;
  };
  /** Normalizacja tekstu z klawiatury lub z rozpoznawania mowy */
  function normalize(text) {
    let t = ` ${String(text || '').toLowerCase()} `;
    t = t.replace(/[–—]/g, ' ').replace(/(\d)\.(\d)/g, '$1,$2').replace(/[;:!?"„”()]/g, ' ');
    t = t.replace(/(\d)\s*[x×*]\s*(\d)/g, '$1 x $2');
    // „bobst” w dyktowaniu bywa rozpoznany jako: bost, bopst, boost, bust, bóst, bobs, bob st, bo bst, popst, pobst, bomst, babst, bobsta, bobstu…
    t = t.replace(/(^|\s)(?:b\s*o\s*b\s*s\s*t\w*|bo\s+bst\w*|bob\s+st\w*|bob\s+s\s+t|b[oóua]+[bp]?s+t\w*|bopst\w*|bobs[ty]?\w*|p[oó][bp]st\w*|bo[mn]st\w*|babst\w*|bobś\w*|bobsi\w*|bobsy)(?=\s|$|[.,])/gu, '$1bobst');
    // zwykłe słowa (oby, syty, obst, by, bob) – jako „bobst” tylko, gdy zaraz po nich stoi kwota, np. „oby 0,40”, „syty zero przecinek czterdzieści”
    t = t.replace(/(^|\s)(?:oby|syty|obst|ob\s+st|by|bob|bobby|boby)(?=\s+(?:\d|zero|jeden|dwa|trzy|cztery|pięć|piec|sześć|szesc|siedem|osiem|dziewięć|dziewiec|dziesięć|dziesiec|dwadzieścia|trzydzieści|czterdzieści|pięćdziesiąt))/gu, '$1bobst');
    t = t.replace(/(^|\s)(zł|złotych|złote|złotego|złoty|zl|pln|zeta|złociszy)(?=\s|$|[.,])/g, ' ');
    // przecinki: dziesiętne (1,36) zostają, pozostałe to separatory
    t = t.replace(/,(?!\d)|(?<!\d),/g, ' ');
    let tok = t.split(/\s+/).filter(Boolean);
    // „i pół” / „przecinek pięć” / „koma” – zachowujemy znaczniki do dalszej obróbki
    tok = wordsToDigits(tok);
    let s = ` ${tok.join(' ')} `;
    // 0 przecinek 40 → 0,40 ; 4 przecinek 5 → 4,5 ; „zero przecinek zero pięć” → 0,05
    s = s.replace(/(\d+)\s+(?:przecinek|koma|kropka)\s+((?:0\s+)*)(\d+)(?=\s)/g, (m, a, zeros, b) => `${a},${zeros.replace(/\s/g, '')}${b}`);
    s = s.replace(/(\d+)\s+i\s+(pół|pol)(?=\s)/g, '$1,5').replace(/(\d+)\s+(?:przecinek|koma)\s+(pół|pol)(?=\s)/g, '$1,5');
    // „zero czterdzieści” → 0,40 ; „zero cztery” → 0,4
    s = s.replace(/(^|\s)0\s+(\d{1,2})(?=\s)/g, '$1 0,$2');
    // „40 groszy” → 0,40
    s = s.replace(/(\d{1,2})\s*(groszy|grosze|grosz|gr)(?=\s|$)/g, (m, a) => `0,${a.padStart(2, '0')}`);
    // „26 na 4” → 26/4 ; „1,36 na 0,71” → 1,36x0,71
    s = s.replace(/(\d+,\d+)\s+(?:na|x|razy)\s+(\d+,\d+)/g, '$1x$2');
    // „26 x 4”, „26x4”, „26 × 4,5”, „26*4” → 26/4 (rozmiar × wysokość)
    s = s.replace(/(^|\s)(\d{2,3})\s*(?:x|×|\*|razy)\s*(\d(?:,\d)?)(?=\s|$)/g, '$1$2/$3');
    s = s.replace(/(\d+)\s*(?:na|\/)\s*(\d+(?:,\d+)?)/g, '$1/$2');
    // litery mówione osobno: „e be es ka” → ebsk ; „ebs ka” → ebsk
    // „b psk”, „bp sk”, „e bs k” – skrót rozbity na kawałki → sklejamy, jeśli razem daje skrót kartonu
    let parts0 = s.trim().split(/\s+/);
    for (let i = 0; i < parts0.length - 1; i++) {
      for (let n = 3; n >= 2; n--) {
        const piece = parts0.slice(i, i + n);
        if (piece.length < n || !piece.every((x) => /^[ebpskśzcg]{1,4}$/.test(x))) continue;
        const joined = fixCode(piece.join(''));
        if (/^[eb][bs]s(s|c)?[kś]$/.test(joined)) { parts0.splice(i, n, joined); break; }
      }
    }
    const parts = parts0.map(fixCode);
    const merged = [];
    for (let i = 0; i < parts.length; i++) {
      let j = i; let word = '';
      while (j < parts.length && (LETTERS[parts[j]] || /^[ebsckś]{1,5}$/.test(parts[j])) && word.length < 6) { word += LETTERS[parts[j]] || parts[j]; j++; if (/^[eb][bs]s(s|c)?[kś]$/.test(word)) break; }
      if (j - i >= 2 && /^[eb][bs]s(s|c)?[kśs]$/.test(word)) { merged.push(word); i = j - 1; } else merged.push(parts[i]);
    }
    s = ` ${merged.join(' ')} `;
    // ostatnie „s” zamiast „ś” (EBSS → EBSŚ), „sc” = „sc”
    s = s.replace(/\b([eb][bs]s(?:c)?)s\b/g, '$1ś');
    return s.replace(/\s+/g, ' ').trim();
  }

  const FIELD_RE = [
    // cena druku tylko gdy po nazwie stoi liczba („druk 1k 0,15”); „nadruk 1 kolor” to wariant
    ['p1', /(?<=\s|^)druk\S*\s+(?:1k|1|jeden|jedno)\s*(?:k|kolor\S*)?(?=\s+(?:[eb]\s+|fala\s+[eb]\s+)?\d)/u],
    ['p2', /(?<=\s|^)druk\S*\s+(?:2k|2|dwa)\s*(?:k|kolor\S*)?(?=\s+(?:[eb]\s+|fala\s+[eb]\s+)?\d)/u],
    ['bobst', /\b(bobst\w*|bobs|bost\w*|bopst\w*|bobsta|bob|bobstem|bopsta)\b/],
    ['tr', /\b(transport\w*|transp|transportem|przewóz|przewoz)\b/],
    ['mat', /\b(surow\w*|materia\w*|tektur\w*|cena surowca)\b/],
    ['pal', /\b(paleta|palecie|palet\w*|na palecie)\b/],
    ['u', /\b(użyt\w*|uzyt\w*|użytk\w*)\b/],
    ['fmt', /\b(format\w*)\b/],
  ];
  const num = (x) => Number(String(x).replace(',', '.'));
  /** Przeliczenie wartości: „bobst 40” → 0,40 zł, „surowiec 92” → 0,92 zł */
  function fixValue(field, raw) {
    let v = num(raw);
    const hadComma = String(raw).includes(',');
    if (['bobst', 'mat', 'p1', 'p2'].includes(field) && !hadComma && v >= 1 && v < 100) v /= 100;
    if (['pal', 'u'].includes(field)) v = Math.round(v);
    return v;
  }
  const scopeToken = (t) => {
    if (/^(e|b)$/.test(t)) return { wave: t.toUpperCase() };
    if (/^[eb][bs]s(c)?[kś]$/.test(t)) return { code: t };
    return null;
  };
  /**
   * Analiza polecenia.
   * rows: [{id, code, ...}], clients: [{id, name}]
   */
  function parse(text, rows, clients) {
    const norm = normalize(text);
    let s = ` ${norm} `;
    // „fala B surowiec 0,97” → „surowiec fala b 0,97”
    s = s.replace(/\s(?:dla\s+)?fal[aię]\s+([eb])\s+(bobst\S*|bob|bopst\S*|transport\S*|surow\S*|materia\S*|druk\s+\S+|palet\S*|użyt\S*|uzyt\S*)/gu, ' $2 fala $1');
    const res = { normalized: norm, items: [], ambiguous: [], overrides: [], variant: null, priceMode: null, notes: [], clientId: null, clientText: '', validDays: null, unknown: [] };
    // klient
    const cm = s.match(/\s(?:dla|klient\w*|odbiorca)\s+(?:firmy\s+)?(.+?)(?=\s(?:bobst|bob|transp|surow|druk|nadruk|z\s+nadruk|bez|jeden|dwa|1|2|1k|2k|w\s+1|w\s+2|za\s|obie|ważn|wazn|format|paleta|użyt|uzyt|wszystkie|czyst|gładk)|$)/);
    if (cm) {
      const want = cm[1].trim(); res.clientText = want;
      const fold = (x) => String(x).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]/g, '');
      const w = fold(want);
      const scored = (clients || []).map((c) => { const f = fold(c.name); return { c, sc: f === w ? 3 : f.startsWith(w) || w.startsWith(f) ? 2 : f.includes(w) ? 1 : 0 }; }).filter((x) => x.sc).sort((a, b) => b.sc - a.sc || a.c.name.length - b.c.name.length);
      if (scored.length) res.clientId = scored[0].c.id; else res.unknown.push(`klient „${want}”`);
      s = s.replace(cm[0], ' ');
    }
    // ważność
    const vm = s.match(/\s(?:ważn\w*|wazn\w*)\s+(\d+)\s*(dni|dzień|dzien)?/);
    if (vm) { res.validDays = Number(vm[1]); s = s.replace(vm[0], ' '); }
    // parametry (przed wariantem, bo „druk 1k 0,15” to parametr)
    for (const [field, re] of FIELD_RE) {
      for (let guard = 0; guard < 6; guard++) {
        const m = s.match(re); if (!m) break;
        const start = s.indexOf(m[0]); let rest = s.slice(start + m[0].length).trim().split(' ');
        let consumed = 0; let scope = {};
        const take = () => rest[consumed++];
        if (field === 'fmt') {
          const v = rest[0] && rest[0].match(/^(\d+,\d+)x(\d+,\d+)$/);
          if (v) { res.overrides.push({ field: 'w', value: num(v[1]), scope }); res.overrides.push({ field: 'l', value: num(v[2]), scope }); consumed = 1; }
          s = s.slice(0, start) + ' ' + rest.slice(consumed).join(' ');
          continue;
        }
        let found = false;
        for (let k = 0; k < 6 && consumed < rest.length; k++) {
          let t = rest[consumed];
          if (t === 'fala' || t === 'fali' || t === 'dla') { consumed++; continue; }
          const sc = scopeToken(t);
          if (sc) { scope = { ...scope, ...sc }; consumed++; continue; }
          if (/^\d+(,\d+)?$/.test(t)) {
            const nxt = rest[consumed + 1];
            // „transport 32 130” → rozmiar 32, wartość 130
            if (!t.includes(',') && Number(t) >= 20 && Number(t) <= 60 && nxt && /^\d+(,\d+)?$/.test(nxt) && field !== 'pal' && field !== 'u') { scope.size = Number(t); consumed++; continue; }
            res.overrides.push({ field, value: fixValue(field, take()), scope: { ...scope } });
            found = true;
            // kolejne pary „b 0,97” dla tego samego pola
            const n1 = rest[consumed]; const n2 = rest[consumed + 1];
            if (n1 && scopeToken(n1) && n2 && /^\d+(,\d+)?$/.test(n2)) { scope = {}; continue; }
            break;
          }
          break;
        }
        if (!found) res.unknown.push(`${m[0].trim()} – brak wartości`);
        s = s.slice(0, start) + ' ' + rest.slice(consumed).join(' ');
      }
    }
    // wariant nadruku – różne sposoby mówienia
    const V0 = /(?<=\s|^)(?:bez\s+(?:na|za)?druk\S*|bez\s+logo|czyst\S*|gładk\S*|gladk\S*|niezadruk\S*|nienadruk\S*|bez\s+nadruku)(?=\s|$)/gu;
    const V1 = /(?<=\s|^)(?:(?:z\s+)?(?:na)?druk\S*\s+)?(?:w\s+)?(?:1k|1\s*kolor\S*|jednokolor\S*|1\s+kolorow\S*)(?=\s|$)/gu;
    const V2 = /(?<=\s|^)(?:(?:z\s+)?(?:na)?druk\S*\s+)?(?:w\s+)?(?:2k|2\s*kolor\S*|dwukolor\S*|2\s+kolorow\S*)(?=\s|$)/gu;
    const VX = /(?<=\s|^)(?:z\s+nadruk\S*|nadrukowan\S*|z\s+logo|z\s+drukiem|zadrukowan\S*)(?=\s|$)/gu;
    if (V0.test(s)) res.variant = 0;
    if (V1.test(s)) res.variant = 1;
    if (V2.test(s)) res.variant = 2;
    if (res.variant === null && VX.test(s)) { res.variant = 1; res.notes.push('„z nadrukiem” bez liczby kolorów – przyjąłem 1 kolor'); }
    s = s.replace(V0, ' ').replace(V1, ' ').replace(V2, ' ').replace(VX, ' ');
    // rodzaj ceny w ofercie
    if (/(?<=\s|^)(?:obie\s+ceny|obydwie|i\s+za\s+sztuk\S*\s+i\s+za\s+(?:opak|paczk)\S*)(?=\s|$)/u.test(s)) res.priceMode = 'both';
    else if (/(?<=\s|^)za\s+(?:opakowan\S*|paczk\S*|op|karton\S*\s+zbiorcz\S*)(?=\s|$)/u.test(s)) res.priceMode = 'op';
    else if (/(?<=\s|^)za\s+(?:sztuk\S*|szt)(?=\s|$)/u.test(s)) res.priceMode = 'szt';
    s = s.replace(/(?<=\s|^)(?:obie\s+ceny|obydwie|cen[aęy]\s+)?(?:i\s+)?za\s+(?:opakowan\S*|paczk\S*|op|sztuk\S*|szt)(?:\s+i\s+za\s+(?:opakowan\S*|paczk\S*|sztuk\S*))?(?=\s|$)/gu, ' ').replace(/(?<=\s|^)obie\s+ceny(?=\s|$)/gu, ' ');
    // produkty
    const base = (rows || []).filter((r) => !/\(nadruk/i.test(r.code));
    const meta = (r) => { const m = r.code.match(/^(\d{2})\s+([A-ZĄĆĘŁŃÓŚŹŻ]+)\/(\d+(?:,\d+)?)/i); return m ? { size: +m[1], code: m[2].toLowerCase(), h: num(m[3]) } : { size: null, code: r.code.toLowerCase(), h: null }; };
    const tok = s.replace(/[,]/g, (c, i, str) => (/\d/.test(str[i - 1]) && /\d/.test(str[i + 1]) ? c : ' ')).split(/\s+/).filter(Boolean);
    const chosen = new Set();
    for (let i = 0; i < tok.length; i++) {
      let t = tok[i]; let all = false;
      if (/^(wszystkie|wszystko|całe|cale|cały|caly)$/.test(t)) { all = true; t = tok[++i]; if (!t) break; }
      let m = t && t.match(/^(\d{2,3})(?:\/(\d+(?:,\d+)?))?$/);
      if (!m) {
        if (t && /^[eb][bs]s(c)?[kś]$/.test(t)) res.unknown.push(`${t.toUpperCase()} – podaj rozmiar, np. 26/4 ${t}`);
        else if (t && !/^(i|oraz|a|na|ofert.*|przygotuj.*|zrób|zrob|mi|nam|proszę|prosze|cm|karton.*|pudeł.*|pudel.*|pizz.*|wariant|nadruk.*|z|ze|do|po|użyj|uzyj|ustaw|daj|policz|cena|ceną|cenę|szt|sztuk.*|dla|fala|fali|też|tez|jeszcze|plus|wycen.*|potrzebuj.*|chcę|chce)$/u.test(t)) res.unknown.push(t);
        continue;
      }
      let size = Number(m[1]); if (size >= 100) size = Math.round(size / 10);
      let h = m[2] ? num(m[2]) : null; if (h && h >= 10) h /= 10;
      let code = null;
      if (tok[i + 1] && /^[eb][bs]s(c)?[kś]$/.test(tok[i + 1])) { code = tok[++i]; }
      if (!h && tok[i + 1] && /^\d(,\d)?$/.test(tok[i + 1])) { h = num(tok[++i]); }
      if (!code && tok[i + 1] && /^[eb][bs]s(c)?[kś]$/.test(tok[i + 1])) { code = tok[++i]; }
      if (size < 15 || size > 70) { res.unknown.push(t); continue; }
      let cand = base.filter((r) => { const x = meta(r); return x.size === size && (!code || x.code === code) && (!h || Math.abs(x.h - h) < 0.01); });
      // nie ma takiej wysokości / skrótu – pokaż najbliższe dopasowania do wyboru
      if (!cand.length && (h || code)) {
        cand = base.filter((r) => { const x = meta(r); return x.size === size && (!code || x.code === code || x.code.replace(/ś$/, 'k') === code.replace(/ś$/, 'k')); });
        if (cand.length) { res.ambiguous.push({ label: `${size}${h ? '/' + String(h).replace('.', ',') : ''}${code ? ' ' + code.toUpperCase() : ''} (brak dokładnie takiego – wybierz)`, ids: cand.map((r) => r.id) }); continue; }
      }
      const label = `${size}${h ? '/' + String(h).replace('.', ',') : ''}${code ? ' ' + code.toUpperCase() : ''}`;
      if (!cand.length) res.unknown.push(`${label} – brak w kalkulatorze`);
      else if (cand.length === 1 || all) cand.forEach((r) => chosen.add(r.id));
      else res.ambiguous.push({ label, ids: cand.map((r) => r.id) });
    }
    res.items = [...chosen];
    return res;
  }
  /** Wartości pozycji po nadpisaniach z polecenia */
  function effective(row, overrides) {
    const m = row.code.match(/^(\d{2})\s+([A-ZĄĆĘŁŃÓŚŹŻ]+)/i);
    const size = m ? +m[1] : null; const code = m ? m[2].toLowerCase() : ''; const wave = code[0] ? code[0].toUpperCase() : '';
    const out = { ...row }; const changed = {};
    (overrides || []).forEach((o) => {
      const sc = o.scope || {};
      if (sc.wave && sc.wave !== wave) return;
      if (sc.size && sc.size !== size) return;
      if (sc.code && sc.code !== code) return;
      changed[o.field] = row[o.field]; out[o.field] = o.value;
    });
    return { row: out, changed };
  }
  function prices(r, transport) {
    const tr = r.tr ?? transport;
    const b = (r.w * r.l * r.mat) / r.u + r.bobst / r.u + tr / r.pal;
    return [b, b + r.p1 / r.u, b + r.p2 / r.u];
  }
  /** „26 EBSK/4,0” → „Pizza 260/40 EBSK” (nazwa w ofercie, rozpoznawana przez legendę skrótów) */
  function offerName(code) {
    // pozycja „(NADRUK)” to osobny produkt (inna liczba użytków) – w ofercie z dopiskiem „(nadruk)”
    const nd = /\(nadruk/i.test(code) ? ` (${(String(code).match(/\((nadruk[^)]*)\)/i) || [])[1].toLowerCase()})` : '';
    const m = String(code).replace(/\s*\(nadruk[^)]*\)\s*/i, '').match(/^(\d{2})\s+([A-ZĄĆĘŁŃÓŚŹŻ]+)\/(\d+),?(\d)?/i);
    if (!m) return String(code).replace(/\s*\(nadruk[^)]*\)\s*/i, '');
    return `Pizza ${m[1]}0/${m[3]}${m[4] || '0'} ${m[2].toUpperCase()}${nd}`;
  }
  /**
   * Wiersz używany do wyceny: przy nadruku – pozycja „(NADRUK)” tego samego kartonu, jeśli istnieje
   * (dla 2 kolorów najpierw „(NADRUK 2K …)”), w przeciwnym razie sam karton.
   */
  function sourceRow(row, rows, variant) {
    if (!variant) return row;
    const sib = (rows || []).filter((r) => r.code.toLowerCase().startsWith(`${row.code.toLowerCase()} (nadruk`));
    const two = sib.find((r) => /nadruk\s*2k/i.test(r.code));
    const one = sib.find((r) => !/nadruk\s*2k/i.test(r.code));
    return (variant === 2 ? two || one : one) || row;
  }
  const api = { normalize, parse, effective, prices, offerName, sourceRow };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CalcParse = api;
}(typeof window !== 'undefined' ? window : globalThis));
