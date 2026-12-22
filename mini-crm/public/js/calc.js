'use strict';
/* ================= Kalkulator kartonów + szybka oferta (tekst / głos / lista) ================= */
S.calc = {
  rows: null, global: null, byId: new Map(),
  fromText: [], fromList: [], removed: new Set(), ov: [], amb: [], unknown: [],
  variant: (() => { try { return Number(localStorage.getItem('calc_variant') || 0); } catch { return 0; } })(),
  clientId: '', validDays: null, cmd: '', notes: [], packs: {},
  priceMode: (() => { try { return localStorage.getItem('calc_pmode') || 'szt'; } catch { return 'szt'; } })(),
  dd: { open: false, q: '', sizes: new Set(), pick: new Set() },
  tbl: { q: '', grp: '', size: '', wave: '', onlyChosen: false, mark: new Set(), bv: {}, last: null },
  listening: false,
};
const VARIANTS = [['Bez nadruku', 'kartony bez nadruku'], ['Nadruk 1 kolor', 'kartony z nadrukiem 1-kolorowym'], ['Nadruk 2 kolory', 'kartony z nadrukiem 2-kolorowym']];
const CF = [['w', 'Szer.'], ['l', 'Dł.'], ['u', 'Uż.'], ['pal', 'Il./paleta'], ['mat', 'Surowiec'], ['p1', 'Druk 1K'], ['p2', 'Druk 2K'], ['tr', 'Transport'], ['bobst', 'BOBST']];
const fmtN = (v, d) => (v === null || v === undefined ? '' : Number(v).toLocaleString('pl-PL', { maximumFractionDigits: d ?? 4 }));
const sizeOf = (code) => { const m = String(code).match(/^(\d{2})\s/); return m ? Number(m[1]) : null; };
const waveOf = (code) => { const m = String(code).match(/^\d{2}\s+([EB])/i); return m ? m[1].toUpperCase() : ''; };
const isNadruk = (r) => /\(nadruk/i.test(r.code);
/** Grupa produktu: kartony na pizzę (kod „32 EBSK/…”) albo pierwsze słowo nazwy (Pudełko, Tort, Hamburger…) */
const grpOf = (code) => (sizeOf(code) ? 'Pizza' : (String(code).match(/^\p{L}+/u) || ['Inne'])[0]);
const CGRP = { Pizza: 'Kartony na pizzę', Pudełko: 'Pudełka', Tort: 'Torty', Hamburger: 'Hamburgery' };
const metaOf = (r) => { const o = r.orig || {}; return [o.tektura, o.gsm ? `${o.gsm} g` : '', o.min ? `min. ${Number(o.min).toLocaleString('pl-PL')} szt.` : ''].filter(Boolean).join(' · '); };

async function calcLoad(force) {
  if (S.calc.rows && !force) return;
  const d = await api('/api/calc');
  S.calc.rows = d.rows; S.calc.global = d.global; S.calc.own = d.own; S.calc.admin = d.admin; S.calc.byId = new Map(d.rows.map((r) => [r.id, r]));
}
const calcChosen = () => [...new Set([...S.calc.fromList, ...S.calc.fromText])].filter((id) => !S.calc.removed.has(id) && S.calc.byId.has(id));
/** Cena pozycji wg wariantu, z nadpisaniami z polecenia */
function calcPrice(row, variant = S.calc.variant) {
  const src = CalcParse.sourceRow(row, S.calc.rows, variant);
  const eff = CalcParse.effective(src, S.calc.ov);
  const p = CalcParse.prices(eff.row, S.calc.global.transport)[variant];
  const p0 = CalcParse.prices(src, S.calc.global.transport)[variant];
  return { price: p, base: p0, eff: eff.row, src, changed: Object.fromEntries(Object.entries(eff.changed).filter(([k, v]) => v !== eff.row[k])) };
}
/** Sztuk w opakowaniu: kartony od 40 cm i ze skrótem na „B” – 50 szt., pozostałe 100 szt. (do zmiany) */
const calcPack = (r) => S.calc.packs[r.id] || ((sizeOf(r.code) >= 40 || waveOf(r.code) === 'B') ? 50 : 100);
const PMODES = [['szt', 'za sztukę'], ['op', 'za opakowanie'], ['both', 'obie']];
const roundP = (v) => { const f = 10 ** (S.calc.global.rounding || 2); return Math.round(v * f + 1e-9) / f; };

/* ---------- Widok ---------- */
/** Stan kalkulatora (szybka oferta, filtry, zaznaczenia) – zapisywany na serwerze dla użytkownika */
function calcSnap() {
  const c = S.calc;
  return { fromList: c.fromList, fromText: c.fromText, removed: [...c.removed], ov: c.ov, amb: c.amb, unknown: c.unknown, notes: c.notes, cmd: c.cmd,
    clientId: c.clientId, clientName: c.clientName || '', packs: c.packs, variant: c.variant, priceMode: c.priceMode,
    tbl: { q: c.tbl.q, grp: c.tbl.grp, size: c.tbl.size, wave: c.tbl.wave, onlyChosen: c.tbl.onlyChosen, mark: [...c.tbl.mark], bv: c.tbl.bv } };
}
function calcRestore(o) {
  if (!o || typeof o !== 'object') return; const c = S.calc;
  ['fromList', 'fromText', 'ov', 'amb', 'unknown', 'notes'].forEach((k) => { if (Array.isArray(o[k])) c[k] = o[k]; });
  if (Array.isArray(o.removed)) c.removed = new Set(o.removed);
  ['cmd', 'clientId', 'clientName'].forEach((k) => { if (typeof o[k] === 'string') c[k] = o[k]; });
  if (o.packs && typeof o.packs === 'object') c.packs = o.packs;
  if ([0, 1, 2].includes(o.variant)) c.variant = o.variant;
  if (typeof o.priceMode === 'string') c.priceMode = o.priceMode;
  if (o.tbl) { const t = o.tbl; Object.assign(c.tbl, { q: t.q || '', grp: t.grp || '', size: t.size || '', wave: t.wave || '', onlyChosen: !!t.onlyChosen, mark: new Set(t.mark || []), bv: t.bv || {} }); }
}
let calcSaved = null;
function calcPersist() {
  if (!S.calc.restored) return;
  const j = JSON.stringify(calcSnap()); if (j === calcSaved) return;
  calcSaved = j; save('calc-state', () => api('/api/me/state/calc', { method: 'PUT', body: JSON.parse(j) }).catch(() => { calcSaved = null; }), 700);
}
['input', 'change', 'click'].forEach((ev) => document.addEventListener(ev, () => { if (S.calc.restored) setTimeout(calcPersist, 0); }));
setInterval(calcPersist, 3000);
async function renderCalc(body) {
  await Promise.all([calcLoad(), loadClients()]);
  const c = S.calc;
  if (!c.restored) { try { calcRestore(await api('/api/me/state/calc')); } catch { /* brak zapisu */ } c.restored = true; calcSaved = JSON.stringify(calcSnap()); }
  const mic = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  body.innerHTML = `
  <div class="qo glass">
    <h3>✨ Szybka oferta – wpisz rozmiary kartonów i/lub parametry</h3>
    <div class="cmd"><textarea data-cq rows="2" placeholder="np. 26/4 ebsk 40/4 bbsk bobst 0,40 transport 120 – albo kliknij 🎤 i powiedz">${esc(c.cmd)}</textarea>
      ${mic ? `<button class="btn mic ${c.listening ? 'on' : ''}" data-cmic title="Dyktuj głosem">${c.listening ? '■ Zakończ' : '🎤 Mów'}</button>` : ''}
      <button class="btn pri" data-crun>Rozpoznaj ↵</button></div>
    <div class="pick2"><b>…albo wybierz z listy:</b>
      <div class="ms"><button class="msb ${c.dd.open ? 'open' : ''}" data-cdd>Kartony z listy${c.dd.pick.size ? `: <b>zaznaczono ${c.dd.pick.size}</b>` : ''} ${c.dd.open ? '▴' : '▾'}</button>${c.dd.open ? calcDropdownHtml() : ''}</div>
      <span class="hint2">${mic ? 'Kliknij 🎤 Mów, powiedz np. „dwadzieścia sześć na cztery e be es ka, bobst zero czterdzieści” i kliknij ■ Zakończ. ' : ''}Parametry z pola (bobst, transport, surowiec e/b, druk 1k, paleta, użytki) działają tylko w tej ofercie.</span></div>
    <div class="qo-row"><b>Wariant:</b><span class="useg ulg">${VARIANTS.map(([l], i) => `<button type="button" data-cvar="${i}" class="${c.variant === i ? 'on' : ''}">${l}</button>`).join('')}</span>
      <b>Klient:</b>${clientPickHtml(`data-ccl class="${c.clientId || c.clientName ? '' : 'need'}"`, 'data-ccln', c.clientId, c.clientName)}
      <b>Cena w ofercie:</b><span class="useg ulg">${PMODES.map(([k, l]) => `<button type="button" data-cpm="${k}" class="${c.priceMode === k ? 'on' : ''}">${l}</button>`).join('')}</span>
      <b>Cena/szt.:</b><select data-cround title="Zaokrąglenie ceny za sztukę">${optList([[2, '0,01 zł'], [3, '0,001 zł']], c.global.rounding)}</select></div>
    <div id="calc-und">${calcUnderstoodHtml()}</div>
  </div>
  <div class="card glass kcal">
    <div class="sec-h"><h3>🧮 Kalkulator (${c.rows.length} pozycji)</h3><span class="m small">Twoje własne wartości – zostają na Twoim koncie, inni ich nie widzą · zaznaczenie = do oferty</span><span class="spacer"></span>
      <button class="btn sm pri" data-cadd title="Dodaj nową pozycję do kalkulatora (te same pola i formuły co pozycje z Excela)">＋ Dodaj karton</button><a class="btn sm" href="/api/calc/xlsx">⇩ Excel z formułami</a>${c.own ? '<button class="btn sm ghost" data-creset title="Usuwa Twoje własne wartości">↺ Wartości firmowe</button>' : ''}${c.admin ? `<button class="btn sm ghost" data-cexcel title="Pierwotne wartości z pliku Excel">↺ Z Excela</button>${c.own ? '<button class="btn sm" data-cpub title="Twoje wartości zobaczy każdy, kto nie wpisał własnych">Zapisz moje jako firmowe</button>' : ''}` : ''}</div>
    <div class="ktool">
      <input type="search" data-ctq value="${esc(c.tbl.q)}" placeholder="Szukaj kodu, np. 32 essk">
      <select data-ctgrp><option value="">produkty: wszystkie</option>${[...new Set(c.rows.map((r) => grpOf(r.code)))].map((g) => `<option value="${esc(g)}" ${c.tbl.grp === g ? 'selected' : ''}>${esc(CGRP[g] || g)} (${c.rows.filter((r) => grpOf(r.code) === g).length})</option>`).join('')}</select>
      <select data-ctsize><option value="">rozmiar: wszystkie</option>${[...new Set(c.rows.map((r) => sizeOf(r.code)).filter(Boolean))].sort((a, b) => a - b).map((s) => `<option value="${s}" ${String(c.tbl.size) === String(s) ? 'selected' : ''}>${s} cm</option>`).join('')}</select>
      <select data-ctwave>${optList([['', 'fala: E i B'], ['E', 'fala E'], ['B', 'fala B']], c.tbl.wave)}</select>
      <label class="chk"><input type="checkbox" data-ctonly ${c.tbl.onlyChosen ? 'checked' : ''}> tylko wybrane do oferty</label>
      <span class="spacer"></span><label class="chk" title="Wpisana kwota ustawia transport wszystkim kartonom. Potem możesz zmienić transport pojedynczych kartonów w kolumnie Transport.">Transport dla wszystkich <input class="tin" data-cgtr value="${fmtN(c.global.transport, 2)}"> zł</label>
    </div>
    <details class="bulkset"><summary>⚙ Ustaw zbiorczo (transport, format, surowiec, druk, ilość na palecie, użytki, BOBST)</summary>
      <div class="bgrid2">${CF.map(([k, l]) => `<label class="f">${l}<input data-cb="${k}" inputmode="decimal" placeholder="bez zmian"></label>`).join('')}
        <label class="f">Dotyczy<select data-cbscope><option value="mark">zaznaczonych ✎ w tabeli</option><option value="sel">wybranych do oferty</option><option value="vis">widocznych w tabeli</option></select></label>
        <div class="f"><span>&nbsp;</span><button class="btn pri" data-cbapply>Zastosuj i zapisz</button></div></div>
      <p class="m small">Szybciej: zaznacz pozycje w kolumnie ✎ tabeli (pole w nagłówku = wszystkie widoczne, Shift = zakres) i wpisz wartość w wierszu „Zaznaczone” nad tabelą. Transport: wpisz „w” (albo „wspólny”), aby pozycja korzystała z transportu wspólnego. Filtr „fala E / B” powyżej zawęża, których kartonów dotyczy zmiana „widocznych”.</p>
    </details>
    <div class="tbl-wrap kscroll" id="calc-tbl">${calcTableHtml()}</div>
  </div>`;
}
const calcDdKey = (r) => sizeOf(r.code) || CGRP[grpOf(r.code)] || grpOf(r.code);
function calcDropdownHtml() {
  const d = S.calc.dd; const q = fold(d.q);
  const rows = S.calc.rows.filter((r) => (!d.sizes.size || d.sizes.has(sizeOf(r.code))) && (!q || fold(r.code).includes(q)));
  const groups = new Map(); rows.forEach((r) => { const s = calcDdKey(r); if (!groups.has(s)) groups.set(s, []); groups.get(s).push(r); });
  const sizes = [...new Set(S.calc.rows.map((r) => sizeOf(r.code)).filter(Boolean))].sort((a, b) => a - b);
  const desc = (code) => { const m = code.match(/^\d{2}\s+([EB])([BS]S)C?([KŚ])/i); if (!m) return ''; return `fala ${m[1].toUpperCase()} · ${m[2].toUpperCase() === 'BS' ? 'biało-szary' : 'szaro-szary'}${/SSC|BSSC/i.test(code) ? '' : ''} · rogi ${m[3].toUpperCase() === 'K' ? 'proste' : 'ścięte'}`; };
  return `<div class="msp" data-cddp>
    <input class="msq" data-cddq value="${esc(d.q)}" placeholder="Szukaj w liście, np. essk…">
    <div class="chips">${sizes.map((s) => `<button type="button" class="fchip ${d.sizes.has(s) ? 'on' : ''}" data-cdds="${s}">${s} cm</button>`).join('')}</div>
    <div class="mslist">${[...groups].map(([s, list]) => `<div class="msh"><b>${typeof s === 'number' ? s + ' cm' : esc(s)}</b><span class="spacer"></span><button type="button" class="link" data-cddall="${s}">zaznacz wszystkie (${list.length})</button></div>
      ${list.map((r) => `<label class="msr"><input type="checkbox" data-cddp-id="${r.id}" ${d.pick.has(r.id) ? 'checked' : ''}> <b>${esc(r.code)}</b> <small>${esc(desc(r.code))}</small></label>`).join('')}`).join('') || '<p class="m">Brak wyników.</p>'}</div>
    <div class="msf"><span class="m">Zaznaczono ${d.pick.size}</span><span class="spacer"></span><button type="button" class="btn ghost sm" data-cddclose>Zamknij</button><button type="button" class="btn pri sm" data-cddadd>＋ Dodaj zaznaczone (${d.pick.size})</button></div>
  </div>`;
}
function calcUnderstoodHtml() {
  const c = S.calc; const ids = calcChosen();
  const FL = Object.fromEntries(CF.map(([k, l]) => [k, l]));
  const scopeTxt = (sc) => [sc.wave ? `fala ${sc.wave}` : '', sc.size ? `${sc.size} cm` : '', sc.code ? sc.code.toUpperCase() : ''].filter(Boolean).join(', ');
  if (!ids.length && !c.ov.length && !c.amb.length && !c.unknown.length) return '<div class="und empty">Wpisz lub powiedz rozmiary kartonów albo wybierz je z listy – tutaj zobaczysz ceny i wygenerujesz ofertę.</div>';
  const variant = c.variant;
  return `<div class="und">
    <h4>W ofercie (${ids.length}) · zrozumiałem</h4>
    <div class="chips2">${ids.map((id) => `<span class="c2 ok">📦 <b>${esc(S.calc.byId.get(id).code)}</b><button class="x" data-crm="${id}" title="Usuń">✕</button></span>`).join('')}
      ${c.ov.map((o, i) => `<span class="c2 ok">${FL[o.field] || o.field}${scopeTxt(o.scope) ? ` <small>(${scopeTxt(o.scope)})</small>` : ''}: <b>${fmtN(o.value, 3)}${['pal', 'u'].includes(o.field) ? '' : ' zł'}</b> <small class="m">tylko ta oferta</small><button class="x" data-crmov="${i}" title="Usuń">✕</button></span>`).join('')}
      ${c.unknown.map((u) => `<span class="c2 warn">❓ ${esc(u)}</span>`).join('')}${(c.notes || []).map((u) => `<span class="c2 warn">ℹ ${esc(u)}</span>`).join('')}</div>
    ${c.priceMode !== 'szt' ? '<p class="m small" style="margin:0">Cena za opakowanie liczona jest z dokładnej ceny za sztukę (bez zaokrąglania), np. 0,3471 zł × 100 szt. = 34,71 zł.</p>' : ''}
    ${c.amb.map((a, i) => `<div class="ambrow"><b>„${esc(a.label)}” – wybierz:</b> ${a.ids.map((id) => `<label class="c2"><input type="checkbox" data-camb="${i}" value="${id}" ${calcChosen().includes(id) ? 'checked' : ''}> ${esc(S.calc.byId.get(id).code)}</label>`).join('')} <span class="m small">zaznacz – od razu trafia do oferty</span></div>`).join('')}
    ${ids.length ? `<div class="tbl-wrap"><table class="it ctab"><thead><tr><th>Pozycja</th><th class="r">Format</th><th class="r">Uż.</th><th class="r">Il./paleta</th><th class="r">Surowiec</th><th class="r">Transport</th><th class="r">BOBST</th>${variant ? `<th class="r">Druk ${variant}K</th>` : ''}<th class="r">Cena / szt. (${VARIANTS[variant][0].toLowerCase()})</th>${c.priceMode !== 'szt' ? '<th class="r">Opak.</th><th class="r">Cena / opak.</th>' : ''}</tr></thead><tbody>
      ${ids.map((id) => { const r = S.calc.byId.get(id); const p = calcPrice(r); const e = p.eff; const ch = (k, d) => (k in p.changed ? `<span class="ov">${fmtN(e[k], d)}</span><span class="was">${fmtN(p.changed[k], d)}</span>` : fmtN(e[k], d));
        return `<tr><td><b>${esc(r.code)}</b> → <span class="m">${esc(CalcParse.offerName(r.code))}</span>${p.src !== r ? '<br><small class="m">wycena wg pozycji „(NADRUK)”</small>' : ''}</td>
          <td class="r">${ch('w', 3)} × ${ch('l', 3)}</td><td class="r">${ch('u')}</td><td class="r">${ch('pal')}</td><td class="r">${ch('mat', 3)}</td>
          <td class="r">${'tr' in p.changed ? ch('tr', 2) : e.tr === null ? `${fmtN(S.calc.global.transport, 2)} <small class="m">wsp.</small>` : fmtN(e.tr, 2)}</td><td class="r">${ch('bobst', 3)}</td>
          ${variant ? `<td class="r">${ch(variant === 1 ? 'p1' : 'p2', 3)}</td>` : ''}
          <td class="r"><span class="${c.priceMode === 'op' ? '' : 'price'}">${zl2(roundP(p.price), S.calc.global.rounding)}</span>${Math.abs(p.price - p.base) > 1e-9 ? ` <span class="was">${zl2(roundP(p.base), S.calc.global.rounding)}</span>` : ''}<br><small class="m">dokładnie ${fmtN(p.price, 4)}</small></td>
          ${c.priceMode !== 'szt' ? `<td class="r"><span class="pin packin"><input data-cpack="${id}" inputmode="numeric" value="${calcPack(r)}"><span>szt</span></span></td><td class="r"><span class="price">${zl2(Math.round(p.price * calcPack(r) * 100) / 100)}</span></td>` : ''}</tr>`; }).join('')}</tbody></table></div>` : ''}
    <div class="go">${ids.length ? '<button class="btn ghost sm" data-cclear>Wyczyść</button>' : ''}<span class="spacer"></span>
      <button class="btn" data-cshow ${ids.length ? '' : 'disabled'}>✎ Pokaż w kalkulatorze</button><button class="btn" data-cgen="edit" ${ids.length ? '' : 'disabled'}>→ Do edytora oferty</button>
      <button class="btn" data-cgen="xlsx" ${ids.length ? '' : 'disabled'}>📊 Excel</button><button class="btn pri" data-cgen="pdf" ${ids.length ? '' : 'disabled'}>📄 Generuj ofertę PDF</button></div>
  </div>`;
}
function calcVisibleRows() {
  const t = S.calc.tbl; const q = fold(t.q); const chosen = new Set(calcChosen());
  return S.calc.rows.filter((r) => (!q || fold(r.code).includes(q)) && (!t.grp || grpOf(r.code) === t.grp) && (!t.size || sizeOf(r.code) === Number(t.size)) && (!t.wave || waveOf(r.code) === t.wave) && (!t.onlyChosen || chosen.has(r.id)));
}
function calcTableHtml() {
  const chosen = new Set(calcChosen()); const v = S.calc.variant; const list = calcVisibleRows();
  const mk = S.calc.tbl.mark; const nMk = list.filter((r) => mk.has(r.id)).length; const bv = S.calc.tbl.bv;
  return `<table class="kt kcalc"><thead><tr><th class="kmk" title="Zaznacz do edycji zbiorczej"><input type="checkbox" data-cmarkall ${list.length && nMk === list.length ? 'checked' : ''} title="Zaznacz / odznacz wszystkie widoczne (${list.length})"> ✎</th><th title="Zaznaczone trafiają do oferty">Oferta</th><th>Kod</th>${CF.map(([, l]) => `<th>${l}</th>`).join('')}${['Bez nadruku', '1 kolor', '2 kolory'].map((l, i) => `<th class="${v === i ? 'on' : ''}">${l}</th>`).join('')}</tr>
    ${mk.size ? `<tr class="kbulk"><th></th><th colspan="2"><b>✎ Zaznaczone: ${mk.size}</b>${nMk !== mk.size ? ` <span class="kbh">(w tym widocznych: ${nMk})</span>` : ''}<br><span class="kbh">wpisz wartość → wszystkim zaznaczonym</span></th>${CF.map(([k, l]) => `<th><input class="c" data-cbm="${k}" value="${esc(bv[k] ?? '')}" inputmode="decimal" placeholder="${k === 'tr' ? 'w = wsp.' : '—'}" title="${l} – ta sama wartość dla ${mk.size} zaznaczonych"></th>`).join('')}<th colspan="3"><button class="btn sm pri" data-cbmapply>Zastosuj do ${mk.size}</button> <button class="btn sm danger" data-cbmdel title="Usuń zaznaczone produkty z kalkulatora">🗑 Usuń ${mk.size}</button> <button class="link" data-cbmclear title="Odznacz wszystkie">✕ odznacz</button></th></tr>` : ''}</thead><tbody>
    ${list.slice(0, 400).map((r) => { const pr = CalcParse.prices(r, S.calc.global.transport); const o = r.orig || {};
      return `<tr data-crow="${r.id}" class="${chosen.has(r.id) ? 'kpick' : ''} ${mk.has(r.id) ? 'kmark' : ''} ${isNadruk(r) ? 'nadr' : ''}"><td class="kmk"><input type="checkbox" data-cmark ${mk.has(r.id) ? 'checked' : ''} title="Zaznacz do edycji zbiorczej (Shift = zakres)"></td><td><input type="checkbox" data-cpick title="Do oferty" ${chosen.has(r.id) ? 'checked' : ''}></td><td><b>${esc(r.code)}</b>${metaOf(r) ? `<br><small class="m">${esc(metaOf(r))}</small>` : ''}${r.orig?.manual ? ' <span class="pill blue" title="Dodana ręcznie">ręczna</span>' : ''}<button class="icon-btn del kdel" data-cdel="${r.id}" title="Usuń ten produkt z kalkulatora">✕</button></td>
        ${CF.map(([k]) => { const val = r[k]; const mod = k === 'tr' ? (val ?? null) !== (o.tr ?? null) : Number(val) !== Number(o[k]);
          return `<td><input class="c ${mod ? 'mod' : ''}" data-cf="${k}" value="${k === 'tr' && val === null ? '' : fmtN(val)}" placeholder="${k === 'tr' ? 'wsp. ' + fmtN(S.calc.global.transport) : ''}" title="${mod ? 'Wartość z Excela: ' + (k === 'tr' && o.tr == null ? 'wspólny' : fmtN(o[k])) : ''}"></td>`; }).join('')}
        ${pr.map((p, i) => `<td class="kp ${v === i ? 'on' : ''}">${fmtN(p, 3)}</td>`).join('')}</tr>`; }).join('')}</tbody></table>
    ${list.length > 400 ? `<p class="m small">Pokazano 400 z ${list.length} – zawęź wyszukiwanie.</p>` : ''}`;
}
const calcRedrawUnd = () => { const h = document.getElementById('calc-und'); if (h) h.innerHTML = calcUnderstoodHtml(); };
/** Ręczne dodanie kartonu do kalkulatora: kod + wymiary arkusza, użytki, paleta, surowiec, druk, transport, BOBST */
function calcAddDialog() {
  const g = S.calc.global; const f = (k, label, ph, req, hint) => `<label class="f">${label}${req ? ' *' : ''}<input name="${k}" inputmode="decimal" placeholder="${ph}" ${req ? 'required' : ''}>${hint ? `<small class="m">${hint}</small>` : ''}</label>`;
  const m = modal('Dodaj karton do kalkulatora', `<p class="m small">Pozycję zobaczą wszyscy; jej wartości każdy może potem zmienić u siebie. Działa tak samo jak te z Excela: cena = (Szer. × Dł. × Surowiec) / Uż. + BOBST / Uż. + Transport / Il. na palecie (+ Druk / Uż. przy nadruku).</p>
    <label class="f">Kod kartonu *<input name="code" required placeholder="np. 33 EBSK/4,0 albo 33 EBSK/4,0 (NADRUK)"><small class="m">rozmiar w cm, skrót (fala, kolor, rogi), wysokość – tak jak w kalkulatorze</small></label>
    <div class="row3">${f('w', 'Szer. arkusza', 'np. 1,055', true)}${f('l', 'Dł. arkusza', 'np. 0,745', true)}${f('u', 'Użytki', 'np. 2', true)}</div>
    <div class="row3">${f('pal', 'Ilość na palecie', 'np. 1200', true)}${f('mat', 'Surowiec (zł/m²)', 'np. 0,92', true)}${f('bobst', 'BOBST', 'np. 0,40')}</div>
    <div class="row3">${f('p1', 'Druk 1K', 'np. 0,15')}${f('p2', 'Druk 2K', 'np. 0,25')}${f('tr', 'Transport', `pusty = wspólny (${fmtN(g.transport, 2)})`, false)}</div>`,
  { submit: 'Dodaj do kalkulatora', onSubmit: async (fd) => {
    const body = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v).trim()]));
    const r = await api('/api/calc/rows', { method: 'POST', body });
    await calcLoad(true); toast(`Dodano: ${r.row.code}`); renderView();
  } });
  return m;
}
const calcRedrawTbl = () => { const h = document.getElementById('calc-tbl'); if (!h) return; const st = h.scrollTop; const sl = h.scrollLeft; h.innerHTML = calcTableHtml(); h.scrollTop = st; h.scrollLeft = sl; };
const calcRedrawDd = () => { const ms = document.querySelector('[data-cdd]')?.parentElement; if (!ms) return; const p = ms.querySelector('[data-cddp]'); if (p) p.outerHTML = calcDropdownHtml(); const b = ms.querySelector('[data-cdd]'); b.innerHTML = `Kartony z listy${S.calc.dd.pick.size ? `: <b>zaznaczono ${S.calc.dd.pick.size}</b>` : ''} ▴`; };

/* ---------- Rozpoznawanie ---------- */
function calcRun() {
  const c = S.calc;
  const r = CalcParse.parse(c.cmd, c.rows, S.clients.map((x) => ({ id: x.id, name: x.name })));
  c.fromText = r.items; c.ov = r.overrides; c.amb = r.ambiguous; c.unknown = r.unknown; c.notes = r.notes || [];
  if (r.priceMode) { c.priceMode = r.priceMode; try { localStorage.setItem('calc_pmode', c.priceMode); } catch { /* brak */ } document.querySelectorAll('[data-cpm]').forEach((b) => b.classList.toggle('on', b.dataset.cpm === c.priceMode)); }
  r.items.forEach((id) => c.removed.delete(id));
  if (r.variant !== null) { c.variant = r.variant; try { localStorage.setItem('calc_variant', c.variant); } catch { /* brak */ } document.querySelectorAll('[data-cvar]').forEach((b) => b.classList.toggle('on', Number(b.dataset.cvar) === c.variant)); }
  if (r.clientId) { c.clientId = r.clientId; const sel = document.querySelector('[data-ccl]'); if (sel) { sel.value = r.clientId; sel.classList.remove('need'); } }
  if (r.validDays) c.validDays = r.validDays;
  calcRedrawUnd(); calcRedrawTbl();
}
let calcTimer = null;

/* ---------- Głos ---------- */
let recog = null;
function calcMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast('Ta przeglądarka nie obsługuje dyktowania – użyj Chrome lub mikrofonu na klawiaturze telefonu', true);
  // drugie kliknięcie = koniec nagrywania; dopiero wtedy rozpoznajemy polecenie
  if (S.calc.listening) { S.calc.listening = false; try { recog?.stop(); } catch { /* brak */ } micUi(false); return; }
  const ta = document.querySelector('[data-cq]');
  const before = ta.value.trim(); let said = '';
  const start = () => {
    recog = new SR(); recog.lang = 'pl-PL'; recog.interimResults = true; recog.continuous = true; recog.maxAlternatives = 1;
    let sessionFinal = '';
    recog.onresult = (e) => {
      let interim = ''; sessionFinal = '';
      for (let i = 0; i < e.results.length; i++) { if (e.results[i].isFinal) sessionFinal += `${e.results[i][0].transcript} `; else interim += e.results[i][0].transcript; }
      S.calc.cmd = `${before ? before + ' ' : ''}${said}${sessionFinal}${interim}`.replace(/\s+/g, ' ').trim(); ta.value = S.calc.cmd;
    };
    recog.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return; // cisza – słuchamy dalej
      S.calc.listening = false; micUi(false);
      toast(e.error === 'not-allowed' ? 'Zezwól przeglądarce na dostęp do mikrofonu' : `Mikrofon: ${e.error}`, true);
    };
    // przeglądarka sama kończy sesję po chwili ciszy – wznawiamy, dopóki nie klikniesz „Zakończ”
    recog.onend = () => {
      said += sessionFinal;
      if (S.calc.listening) { try { start(); } catch { S.calc.listening = false; micUi(false); } return; }
      S.calc.cmd = `${before ? before + ' ' : ''}${said}`.replace(/\s+/g, ' ').trim(); ta.value = S.calc.cmd;
      calcRun();
    };
    recog.start();
  };
  S.calc.listening = true; micUi(true); start();
}
function micUi(on) {
  const b = document.querySelector('[data-cmic]'); if (!b) return;
  b.classList.toggle('on', on); b.textContent = on ? '■ Zakończ' : '🎤 Mów';
  b.title = on ? 'Kliknij, gdy skończysz mówić' : 'Dyktuj głosem';
}

/* ---------- Generowanie oferty ---------- */
function calcOfferBody() {
  const c = S.calc; const ids = calcChosen();
  if (!ids.length) throw new Error('Wybierz kartony');
  const s = S.of.settings || {};
  const days = c.validDays || s.validDays || 14;
  return {
    kind: 'products', clientId: Number(c.clientId) || null, clientName: Number(c.clientId) ? '' : String(c.clientName || '').trim(), validUntil: isoDay(Date.now() + days * 864e5), withQty: false,
    note: `Ceny netto ${c.priceMode === 'szt' ? 'za sztukę' : 'za opakowanie'} – ${VARIANTS[c.variant][1]}.`,
    items: ids.map((id) => {
      const r = c.byId.get(id); const raw = calcPrice(r).price; const name = CalcParse.offerName(r.code);
      if (c.priceMode === 'szt') return { name, price: roundP(raw), unit: 'szt', pack: calcPack(r) };
      const pack = calcPack(r);
      return { name, price: Math.round(raw * pack * 100) / 100, unit: 'op', pack, note: c.priceMode === 'both' ? `≈ ${zl2(raw, 3)}/szt.` : '' };
    }),
    blocks: (S.of.blocks || []).filter((b) => b.sticky).map((b) => ({ title: b.title, body: b.body, imageId: b.imageId, style: b.style })),
  };
}
async function calcGenerate(what) {
  const body = calcOfferBody();
  if (what === 'edit') {
    S.of.draft = { ...newDraft(), clientId: body.clientId || '', clientName: body.clientName || '', validUntil: body.validUntil, items: body.items.map((i) => ({ ...i, qty: null })) };
    S.of.tab = 'new'; return renderView();
  }
  if (!body.clientId && !body.clientName) { document.querySelector('[data-ccl]')?.classList.add('need'); throw new Error('Wybierz klienta z listy albo wpisz jego nazwę ręcznie'); }
  const o = await api('/api/offers', { method: 'POST', body });
  toast(`Tworzę ${what === 'pdf' ? 'PDF' : 'Excel'} – ${o.number}…`);
  ofDownload(`/api/offers/${o.id}/${what}`);
}

/* ---------- Zdarzenia ---------- */
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view') || !S.calc.rows) return;
  const c = S.calc; const t = e.target;
  try {
    if (t.closest('[data-crun]')) return calcRun();
    if (t.closest('[data-cmic]')) return calcMic();
    if (t.closest('[data-cdd]')) { c.dd.open = !c.dd.open; return renderView(); }
    if (t.closest('[data-cddclose]')) { c.dd.open = false; return renderView(); }
    const ds = t.closest('[data-cdds]'); if (ds) { const s = Number(ds.dataset.cdds); c.dd.sizes.has(s) ? c.dd.sizes.delete(s) : c.dd.sizes.add(s); return calcRedrawDd(); }
    const da = t.closest('[data-cddall]'); if (da) { const s = da.dataset.cddall; c.rows.filter((r) => String(calcDdKey(r)) === s && (!c.dd.q || fold(r.code).includes(fold(c.dd.q)))).forEach((r) => c.dd.pick.add(r.id)); return calcRedrawDd(); }
    if (t.closest('[data-cddadd]')) { c.dd.pick.forEach((id) => { c.fromList.push(id); c.removed.delete(id); }); c.dd.pick.clear(); c.dd.open = false; return renderView(); }
    const pm = t.closest('[data-cpm]'); if (pm) { c.priceMode = pm.dataset.cpm; try { localStorage.setItem('calc_pmode', c.priceMode); } catch { /* brak */ } document.querySelectorAll('[data-cpm]').forEach((b) => b.classList.toggle('on', b === pm)); return calcRedrawUnd(); }
    const v = t.closest('[data-cvar]'); if (v) { c.variant = Number(v.dataset.cvar); try { localStorage.setItem('calc_variant', c.variant); } catch { /* brak */ } document.querySelectorAll('[data-cvar]').forEach((b) => b.classList.toggle('on', b === v)); calcRedrawUnd(); return calcRedrawTbl(); }
    const rm = t.closest('[data-crm]'); if (rm) { c.removed.add(Number(rm.dataset.crm)); calcRedrawUnd(); return calcRedrawTbl(); }
    const rmo = t.closest('[data-crmov]'); if (rmo) { c.ov.splice(Number(rmo.dataset.crmov), 1); return calcRedrawUnd(); }
    const ab = t.closest('[data-cambadd]'); if (ab) { const i = Number(ab.dataset.cambadd); document.querySelectorAll(`[data-camb="${i}"]:checked`).forEach((x) => { c.fromList.push(Number(x.value)); c.removed.delete(Number(x.value)); }); c.amb.splice(i, 1); calcRedrawUnd(); return calcRedrawTbl(); }
    if (t.closest('[data-cclear]')) { c.fromList = []; c.fromText = []; c.removed.clear(); c.ov = []; c.amb = []; c.unknown = []; c.cmd = ''; return renderView(); }
    if (t.closest('[data-cadd]')) return calcAddDialog();
    const cdel = t.closest('[data-cdel]');
    if (cdel) { const r = c.byId.get(Number(cdel.dataset.cdel)); if (!r || !(await confirmDialog(`Usunąć pozycję „${r.code}” z kalkulatora${c.admin ? ' dla całej firmy' : ' (tylko u Ciebie)'}?`))) return; await api(`/api/calc/rows/${r.id}`, { method: 'DELETE' }); await calcLoad(true); toast('Usunięto pozycję'); return renderView(); }
    if (t.closest('[data-cshow]')) { c.tbl.onlyChosen = true; calcRedrawTbl(); const chk = document.querySelector('[data-ctonly]'); if (chk) chk.checked = true; return document.getElementById('calc-tbl')?.scrollIntoView({ behavior: 'smooth' }); }
    const g = t.closest('[data-cgen]'); if (g) return await calcGenerate(g.dataset.cgen);
    if (t.closest('[data-creset]')) {
      if (!(await confirmDialog('Wrócić do wartości firmowych? Twoje własne wartości w tabeli i transport zostaną usunięte.', 'Przywróć'))) return;
      await api('/api/calc/reset', { method: 'POST', body: { global: true } }); await calcLoad(true); toast('Przywrócono wartości firmowe'); return renderView();
    }
    if (t.closest('[data-cexcel]')) {
      if (!(await confirmDialog('Ustawić u Ciebie wszystkie wartości (i transport wspólny 140 zł) z pliku Excel? Twoje zmiany w tabeli zostaną zastąpione.', 'Ustaw'))) return;
      await api('/api/calc/reset', { method: 'POST', body: { global: true, excel: true } }); await calcLoad(true); toast('Ustawiono wartości z Excela'); return renderView();
    }
    if (t.closest('[data-cpub]')) {
      if (!(await confirmDialog('Zapisać Twoje wartości jako firmowe? Zobaczy je każdy, kto nie wpisał własnych. Własne wartości innych osób się nie zmienią.', 'Zapisz'))) return;
      await api('/api/calc/publish', { method: 'POST', body: {} }); await calcLoad(true); toast('Zapisano jako wartości firmowe'); return renderView();
    }
    if (t.matches('[data-cmark]')) {
      const id = Number(t.closest('[data-crow]').dataset.crow); const mk = c.tbl.mark;
      if (e.shiftKey && c.tbl.last) { const ids = calcVisibleRows().slice(0, 400).map((r) => r.id); const a = ids.indexOf(c.tbl.last); const b = ids.indexOf(id); if (a >= 0 && b >= 0) ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => (t.checked ? mk.add(x) : mk.delete(x))); }
      t.checked ? mk.add(id) : mk.delete(id); c.tbl.last = id; return calcRedrawTbl();
    }
    if (t.matches('[data-cmarkall]')) { const vis = calcVisibleRows().map((r) => r.id); if (t.checked) vis.forEach((x) => c.tbl.mark.add(x)); else vis.forEach((x) => c.tbl.mark.delete(x)); return calcRedrawTbl(); }
    if (t.closest('[data-cbmclear]')) { c.tbl.mark.clear(); c.tbl.bv = {}; return calcRedrawTbl(); }
    if (t.closest('[data-cbmapply]')) return await calcBulkMark();
    if (t.closest('[data-cbmdel]')) {
      const ids = [...c.tbl.mark]; if (!ids.length) return;
      const names = ids.slice(0, 6).map((id) => c.byId.get(id)?.code).filter(Boolean).join(', ');
      if (!(await confirmDialog(`Usunąć ${ids.length} ${ids.length === 1 ? 'produkt' : 'produktów'} z kalkulatora ${c.admin ? 'dla całej firmy' : '(tylko u Ciebie)'}?\n${names}${ids.length > 6 ? '…' : ''}`))) return;
      const r = await api('/api/calc/rows/delete', { method: 'POST', body: { ids } });
      c.tbl.mark.clear(); c.tbl.bv = {}; ids.forEach((id) => c.chosen?.delete?.(id));
      await calcLoad(true); toast(`Usunięto: ${r.deleted}`); return;
    }
    if (t.closest('[data-cbapply]')) {
      const set = {};
      document.querySelectorAll('[data-cb]').forEach((i) => { const raw = i.value.trim(); if (!raw) return; const k = i.dataset.cb; set[k] = k === 'tr' && /^w/i.test(raw) ? null : numIn(raw); if (set[k] === null && k !== 'tr') delete set[k]; });
      if (!Object.keys(set).length) throw new Error('Wpisz wartość w co najmniej jednym polu');
      const sc = document.querySelector('[data-cbscope]').value; const ids = sc === 'mark' ? [...c.tbl.mark] : sc === 'sel' ? calcChosen() : calcVisibleRows().map((r) => r.id);
      if (!ids.length && sc === 'mark') throw new Error('Zaznacz pozycje w kolumnie ✎ tabeli (pole w nagłówku zaznacza wszystkie)');
      if (!ids.length) throw new Error('Brak pozycji do zmiany');
      if (!(await confirmDialog(`Zmienić ${Object.keys(set).map((k) => CF.find((x) => x[0] === k)[1]).join(', ')} w ${ids.length} pozycjach? Zmiana zapisze się na Twoim koncie.`, 'Zmień'))) return;
      await api('/api/calc/rows', { method: 'PATCH', body: { ids, set } }); await calcLoad(true); toast(`Zmieniono ${ids.length} pozycji`); return renderView();
    }
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('input', (e) => { if (e.target.matches?.('[data-ccln]')) S.calc.clientName = e.target.value; });
document.addEventListener('input', (e) => {
  if (!e.target.closest?.('#view') || !S.calc.rows) return;
  const t = e.target;
  if (t.matches('[data-cq]')) { S.calc.cmd = t.value; clearTimeout(calcTimer); calcTimer = setTimeout(calcRun, 500); return; }
  if (t.matches('[data-cddq]')) { S.calc.dd.q = t.value; const pos = t.selectionStart; calcRedrawDd(); const n = document.querySelector('[data-cddq]'); n.focus(); n.setSelectionRange(pos, pos); return; }
  if (t.matches('[data-ctq]')) { S.calc.tbl.q = t.value; return calcRedrawTbl(); }
  if (t.matches('[data-cpack]')) { const n = parseInt(t.value, 10); if (n > 0) S.calc.packs[Number(t.dataset.cpack)] = n; return; }
  if (t.matches('[data-cbm]')) { S.calc.tbl.bv[t.dataset.cbm] = t.value; return; }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && e.target.matches?.('[data-cq]')) { e.preventDefault(); calcRun(); }
  if (e.key === 'Enter' && e.target.matches?.('[data-cbm]')) { e.preventDefault(); calcBulkMark().catch((er) => toast(er.message, true)); }
});
/** Ta sama wartość dla wszystkich pozycji zaznaczonych ✎ w tabeli */
async function calcBulkMark() {
  const c = S.calc; const ids = [...c.tbl.mark].filter((id) => c.byId.has(id)); const set = {};
  Object.entries(c.tbl.bv).forEach(([k, v]) => { const raw = String(v).trim(); if (!raw) return; if (k === 'tr' && /^w/i.test(raw)) { set.tr = null; return; } const n = numIn(raw); if (n === null) throw new Error(`Nieprawidłowa liczba: ${CF.find((x) => x[0] === k)[1]}`); set[k] = n; });
  if (!Object.keys(set).length) throw new Error('Wpisz wartość w wierszu „Zaznaczone” (np. w kolumnie BOBST)');
  if (!ids.length) throw new Error('Zaznacz pozycje w kolumnie ✎');
  const what = Object.entries(set).map(([k, v]) => `${CF.find((x) => x[0] === k)[1]} = ${v === null ? 'wspólny' : fmtN(v)}`).join(', ');
  if (!(await confirmDialog(`Ustawić ${what} dla ${ids.length} zaznaczonych pozycji? Zmiana zapisze się na Twoim koncie.`, 'Zmień'))) return;
  await api('/api/calc/rows', { method: 'PATCH', body: { ids, set } });
  await calcLoad(true); c.tbl.bv = {}; calcRedrawTbl(); calcRedrawUnd(); toast(`Zmieniono ${ids.length} pozycji: ${what}`);
}
document.addEventListener('change', async (e) => {
  if (!e.target.closest?.('#view') || !S.calc.rows) return;
  const c = S.calc; const t = e.target; const auto = e.detail === 'auto';
  try {
    if (t.matches('[data-cddp-id]')) { const id = Number(t.dataset.cddpId); t.checked ? c.dd.pick.add(id) : c.dd.pick.delete(id); const f = document.querySelector('.msf .m'); if (f) f.textContent = `Zaznaczono ${c.dd.pick.size}`; const b = document.querySelector('[data-cddadd]'); if (b) b.textContent = `＋ Dodaj zaznaczone (${c.dd.pick.size})`; return; }
    // zaznaczenie kartonu w wierszu „wybierz” od razu dodaje go do oferty
    if (t.matches('[data-camb]')) { const id = Number(t.value); if (t.checked) { c.fromList.push(id); c.removed.delete(id); } else c.removed.add(id); const keep = [...document.querySelectorAll('[data-camb]')].map((x) => [x.value, x.checked]); calcRedrawUnd(); calcRedrawTbl(); keep.forEach(([v, ch]) => { const el = document.querySelector(`[data-camb][value="${v}"]`); if (el) el.checked = ch; }); return; }
    if (t.matches('[data-cpack]')) { const n = parseInt(t.value, 10); if (n > 0) c.packs[Number(t.dataset.cpack)] = n; return calcRedrawUnd(); }
    if (t.matches('[data-ccl]')) { c.clientId = t.value === MANUAL_CL ? '' : t.value; t.classList.toggle('need', !t.value); return; }
    if (t.matches('[data-cround]')) { c.global = await api('/api/calc/global', { method: 'PUT', body: { rounding: Number(t.value) } }); return calcRedrawUnd(); }
    if (t.matches('[data-cgtr]')) { const v = numIn(t.value); if (!v) throw new Error('Podaj transport'); c.global = await api('/api/calc/global', { method: 'PUT', body: { transport: v } });
      // kwota „dla wszystkich” nadpisuje też transport wpisany przy pojedynczych kartonach
      const own = c.rows.filter((r) => r.tr !== null && r.tr !== undefined && r.tr !== '').map((r) => r.id);
      if (own.length) { await api('/api/calc/rows', { method: 'PATCH', body: { ids: own, set: { tr: null } } }); own.forEach((id) => { const r = c.byId.get(id); if (r) r.tr = null; }); }
      if (!auto || own.length) toast(`Transport ${fmtN(v, 2)} zł ustawiony dla wszystkich kartonów`); calcRedrawUnd(); return calcRedrawTbl(); }
    if (t.matches('[data-ctsize]')) { c.tbl.size = t.value; return calcRedrawTbl(); }
    if (t.matches('[data-ctgrp]')) { c.tbl.grp = t.value; return calcRedrawTbl(); }
    if (t.matches('[data-ctwave]')) { c.tbl.wave = t.value; return calcRedrawTbl(); }
    if (t.matches('[data-ctonly]')) { c.tbl.onlyChosen = t.checked; return calcRedrawTbl(); }
    if (t.matches('[data-cpick]')) { const id = Number(t.closest('[data-crow]').dataset.crow); if (t.checked) { c.fromList.push(id); c.removed.delete(id); } else c.removed.add(id); t.closest('tr').classList.toggle('kpick', t.checked); return calcRedrawUnd(); }
    if (t.matches('[data-cf]')) {
      const id = Number(t.closest('[data-crow]').dataset.crow); const k = t.dataset.cf; const raw = t.value.trim();
      const val = k === 'tr' && (!raw || /^w/i.test(raw)) ? null : numIn(raw);
      if (val === null && k !== 'tr') { if (auto) return; toast('Wpisz liczbę', true); return calcRedrawTbl(); }
      await api('/api/calc/rows', { method: 'PATCH', body: { ids: [id], set: { [k]: val } } });
      const r = c.byId.get(id); r[k] = val;
      const tr = t.closest('tr'); const pr = CalcParse.prices(r, c.global.transport);
      tr.querySelectorAll('.kp').forEach((td, i) => { td.textContent = fmtN(pr[i], 3); });
      const o = r.orig || {}; t.classList.toggle('mod', k === 'tr' ? (val ?? null) !== (o.tr ?? null) : Number(val) !== Number(o[k]));
      return calcRedrawUnd();
    }
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('mousedown', (e) => { if (S.calc.dd.open && !e.target.closest('.ms') && document.querySelector('[data-cddp]')) { S.calc.dd.open = false; const p = document.querySelector('[data-cddp]'); p?.remove(); const b = document.querySelector('[data-cdd]'); if (b) b.innerHTML = b.innerHTML.replace('▴', '▾'); } });
