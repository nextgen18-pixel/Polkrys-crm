'use strict';
/* ================= Kalkulator lita (tacki) – wartości na 1000 szt. ================= */
S.lita = { groups: null, fx: null, hidden: null };
/** Kolumny, które można ukryć (wpisuje się je raz) – wybór zapamiętany dla każdego użytkownika (/api/me/state/lita) */
const LC_HIDE = ['w', 'u', '_mat', 'karton', 'etykieta', 'prac', '_sum'];
const LC_GROUPS = [['', ['name']], ['Surowiec', ['w', 'u', 'gsm', 'mat', '_mat']], ['Transport', ['palQty', '_tr']], ['Koszty na 1000 szt. (zł)', ['karton', 'etykieta', 'prac', '_sum']], ['Sprzedaż i marża', ['estQty', '_m', '_mp', '_em', 'minMargin']], ['Cena / 1000 szt.', ['_pln', 'priceEur']]];
const lcVis = () => LC.filter(([k]) => !S.lita.hidden?.has(k));
/** [klucz, nagłówek, rodzaj] – in: pole do wpisania, out: wynik formuły, solve: wynik, który można wpisać (liczy cenę €) */
const LC = [
  ['name', 'Produkt', 'in'], ['w', 'Format (m²)', 'in'], ['u', 'Uż.', 'in'], ['gsm', 'GSM', 'in'], ['mat', 'Surowiec zł/kg', 'in'], ['_mat', 'Koszt surowca', 'out'],
  ['palQty', 'Szt. na palecie', 'in'], ['_tr', 'Transport', 'out'],
  ['karton', 'Karton', 'in'], ['etykieta', 'Etykieta', 'in'], ['prac', 'Pracownik', 'in'], ['_sum', 'Suma kosztów', 'out'],
  ['estQty', 'Wydajność (szt.)', 'in'], ['_m', 'Marża', 'solve'], ['_mp', 'Marża %', 'solve'], ['_em', 'Est. marża', 'solve'], ['minMargin', 'Minimalna marża', 'in'],
  ['_pln', 'Cena PLN', 'solve'], ['priceEur', 'Cena €', 'in'],
];
const LC_DEC = { w: 6, u: 0, gsm: 0, mat: 2, palQty: 0, karton: 2, etykieta: 4, prac: 2, estQty: 0, priceEur: 2, _mat: 2, _tr: 2, _sum: 2, _m: 2, _mp: 1, _em: 2, _pln: 2 };
const LC_TIP = {
  _mat: 'Format × GSM × Surowiec / Użytki', _tr: 'Transport auta (€) × kurs € / palety w aucie / szt. na palecie × 1000', _sum: 'Koszt surowca + Transport + Karton + Etykieta + Pracownik',
  _m: 'Cena PLN − Suma kosztów. Wpisz marżę – CRM przeliczy cenę', _mp: 'Marża / Cena PLN. Wpisz % – CRM przeliczy cenę', _em: 'Marża × Wydajność / 1000. Wpisz kwotę – CRM przeliczy cenę',
  minMargin: 'Wpisz minimalną estymowaną marżę w zł (np. 700) albo marżę % (np. 20%). Gdy będzie niższa, pole Est. marża podświetli się na czerwono', _pln: 'Cena € × kurs €. Wpisz cenę w zł – CRM przeliczy cenę €', priceEur: 'Cena za 1000 szt. w euro', palQty: 'Ile sztuk mieści się na palecie – z tego i z liczby palet w aucie liczy się transport na 1000 szt.',
};
const LC_W = { minMargin: 70, w: 70, palQty: 70, estQty: 66, gsm: 46, u: 34, mat: 52 };
const litaCls = (k) => (k === 'name' ? 'lname' : k === '_pln' ? 'lpln' : k === 'priceEur' ? 'lp' : '');
const litaNum = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v));
function litaCalc(r, g, rate) {
  const mat = litaNum(r.u) > 0 ? (litaNum(r.w) * litaNum(r.gsm) * litaNum(r.mat)) / litaNum(r.u) : 0;
  const tr = litaNum(r.palQty) > 0 && litaNum(g.pallets) > 0 ? ((litaNum(g.truckEur) * rate) / litaNum(g.pallets) / litaNum(r.palQty)) * 1000 : 0;
  const sum = mat + tr + litaNum(r.karton) + litaNum(r.etykieta) + litaNum(r.prac);
  const has = r.priceEur !== null && r.priceEur !== undefined && r.priceEur !== '';
  const pln = has ? Number(r.priceEur) * rate : null;
  const m = has ? pln - sum : null;
  return { _mat: mat, _tr: tr, _sum: sum, _pln: pln, _m: m, _mp: has && pln ? (m / pln) * 100 : null, _em: has && litaNum(r.estQty) > 0 ? (m * litaNum(r.estQty)) / 1000 : null };
}
/** Wpisana marża / cena PLN → cena € */
function litaSolve(k, val, r, g, rate) {
  const { _sum: sum } = litaCalc(r, g, rate);
  let pln;
  if (k === '_pln') pln = val;
  if (k === '_m') pln = sum + val;
  if (k === '_mp') { if (val >= 100) throw new Error('Marża musi być mniejsza niż 100%'); pln = sum / (1 - val / 100); }
  if (k === '_em') { if (!(litaNum(r.estQty) > 0)) throw new Error('Najpierw wpisz wydajność (estymowaną ilość)'); pln = sum + (val * 1000) / litaNum(r.estQty); }
  if (!(pln >= 0)) throw new Error('Cena wyszłaby ujemna');
  return Math.round((pln / rate) * 10000) / 10000;
}
const litaFmt = (k, v) => (v === null || v === undefined || v === '' ? '' : fmtN(v, LC_DEC[k] ?? 2));
async function litaLoad() {
  const [d, st] = await Promise.all([api('/api/lita'), S.lita.hidden ? null : api('/api/me/state/lita').catch(() => null)]);
  S.lita.groups = d.groups; S.lita.fx = d.fx; S.lita.admin = d.admin;
  if (!S.lita.hidden) S.lita.hidden = new Set((st?.hidden || []).filter((k) => LC_HIDE.includes(k)));
}
function litaHiddenHtml() {
  const h = LC.filter(([k]) => S.lita.hidden.has(k));
  if (!h.length) return '';
  return `<div class="lhid"><span class="m small">Ukryte kolumny (wartości nadal liczą się w cenie):</span>${h.map(([k, l]) => `<button class="fchip" data-lshow="${k}" title="Pokaż kolumnę">${esc(l)} ＋</button>`).join('')}<button class="btn sm ghost" data-lshow="*">Pokaż wszystkie</button></div>`;
}
function litaRedraw() {
  const g = document.getElementById('lita-groups'); if (!g) return;
  const sx = [...g.querySelectorAll('.tbl-wrap')].map((w) => w.scrollLeft);
  g.innerHTML = S.lita.groups.map(litaGroupHtml).join('');
  g.querySelectorAll('.tbl-wrap').forEach((w, i) => { w.scrollLeft = sx[i] || 0; });
  const hb = document.getElementById('lita-hid'); if (hb) hb.innerHTML = litaHiddenHtml();
  api('/api/me/state/lita', { method: 'PUT', body: { hidden: [...S.lita.hidden] } }).catch(() => {});
}
document.addEventListener('click', (e) => {
  const h = e.target.closest('#lita [data-lhide]'); const s = e.target.closest('#lita [data-lshow]');
  if (h) { S.lita.hidden.add(h.dataset.lhide); litaRedraw(); }
  else if (s) { if (s.dataset.lshow === '*') S.lita.hidden.clear(); else S.lita.hidden.delete(s.dataset.lshow); litaRedraw(); }
});
const litaGroup = (id) => S.lita.groups.find((g) => g.id === id);

/** Minimalna marża: „700” = minimalna estymowana marża (zł), „20%” = minimalna marża % → podświetla się tylko pole Est. marża */
function litaLow(r, c) {
  const raw = String(r.minMargin || '').trim(); if (!raw) return null;
  const pct = /%$/.test(raw); const v = numIn(raw.replace('%', '')); if (v === null) return null;
  const val = pct ? c._mp : c._em; if (val === null || val === undefined) return null;
  return val < v ? '_em' : null;
}
function litaRowHtml(r, g) {
  const c = litaCalc(r, g, S.lita.fx.rate);
  return `<tr data-lr="${r.id}">${lcVis().map(([k, , kind]) => {
    if (kind === 'out') return `<td class="lo" data-lo="${k}" title="${LC_TIP[k] || ''}">${litaFmt(k, c[k])}</td>`;
    const v = kind === 'solve' ? c[k] : r[k];
    const cls = `${kind === 'solve' ? 'ls' : ''} ${litaCls(k)} ${litaLow(r, c) === k ? 'llow' : ''}`;
    if (k === 'minMargin') return `<td class="lmin"><input class="c" data-lf="minMargin" value="${esc(r.minMargin || '')}" title="${LC_TIP[k]}" style="width:${LC_W[k]}px"></td>`;
    if (k === 'name') return `<td class="lname"><button class="icon-btn del" data-ldel="${r.id}" title="Usuń pozycję">✕</button><input class="c cn" data-lf="name" value="${esc(r.name || '')}" placeholder="nazwa"></td>`;
    return `<td class="${cls}"><input class="c" data-lf="${k}" inputmode="decimal" value="${litaFmt(k, v)}" title="${LC_TIP[k] || ''}"${LC_W[k] ? ` style="width:${LC_W[k]}px"` : ''}${k === '_mp' ? ' placeholder="%"' : ''}></td>`;
  }).join('')}</tr>`;
}
function litaGroupHtml(g) {
  return `<div class="card glass kcal lgrp" data-lg="${g.id}">
    <div class="sec-h"><input class="lgn" data-lgf="name" value="${esc(g.name)}" title="Nazwa tabeli (np. dostawca)"><input class="lgt" data-lgf="title" value="${esc(g.title || '')}" placeholder="opis, np. tacki cukiernicze celuloza">
      <span class="spacer"></span><span class="ltrk">🚚 Transport auta: <input class="tin" data-lgf="km" inputmode="decimal" value="${g.km === null || g.km === undefined ? '' : fmtN(g.km, 1)}" placeholder="km" title="Liczba kilometrów"> km ×
        <input class="tin sm" data-lgf="eurKm" inputmode="decimal" value="${fmtN(g.eurKm ?? 1.4, 2)}" title="Stawka za kilometr"> €/km =
        <input class="tin" data-lgf="truckEur" inputmode="decimal" value="${fmtN(g.truckEur, 2)}" title="Koszt auta – liczy się z kilometrów; możesz też wpisać kwotę ręcznie (wtedy km się czyści)"> € ÷
        <input class="tin sm" data-lgf="pallets" inputmode="decimal" value="${fmtN(g.pallets ?? 33, 0)}" title="Ile palet wchodzi do auta"> palet = <b data-lpal>${fmtN((litaNum(g.truckEur) * S.lita.fx.rate) / (litaNum(g.pallets) || 33), 2)} zł</b>/paleta</span>
      <button class="btn sm ghost" data-lgdel="${g.id}" title="Usuń całą tabelę">🗑</button></div>
    <div class="tbl-wrap kscroll"><table class="kt lt"><thead>
      <tr class="lhg">${LC_GROUPS.map(([t, ks], i) => { const n = ks.filter((k) => !S.lita.hidden.has(k)).length; return n ? `<th colspan="${n}" class="${i === 0 ? 'lname' : i === LC_GROUPS.length - 1 ? 'lpc lpln' : ''}">${esc(t)}</th>` : ''; }).join('')}</tr>
      <tr>${lcVis().map(([k, l, kind]) => `<th class="${kind === 'solve' ? 'ls' : ''} ${['_pln', 'priceEur'].includes(k) ? 'lpc' : ''} ${litaCls(k)}" title="${LC_TIP[k] || ''}">${l}${kind === 'solve' ? ' ✎' : ''}${LC_HIDE.includes(k) ? `<button class="lhide" data-lhide="${k}" title="Ukryj kolumnę – wartość zostaje zapisana i dalej liczy się w cenie">ukryj</button>` : ''}</th>`).join('')}</tr></thead>
      <tbody>${g.rows.map((r) => litaRowHtml(r, g)).join('')}</tbody>
      <tfoot><tr><td colspan="${lcVis().length}"><button class="btn sm" data-ladd="${g.id}">＋ Dodaj pozycję</button></td></tr></tfoot></table></div>
  </div>`;
}
function litaFxHtml() {
  const f = S.lita.fx;
  const src = f.source === 'manual' ? `ustawiony ręcznie${f.nbp ? ` · NBP: ${fmtN(f.nbp.rate, 4)} z ${f.nbp.date.split('-').reverse().join('.')}` : ''}` : f.source === 'nbp' ? `NBP, kurs średni z ${f.date.split('-').reverse().join('.')} · aktualizuje się sam codziennie` : 'kurs domyślny – brak połączenia z NBP';
  return `<label class="chk lfx">💶 Kurs € <input class="tin" data-lfx inputmode="decimal" value="${fmtN(f.rate, 4)}" title="Wpisz, aby ustawić kurs ręcznie"></label><span class="m small">${src}</span>${f.source === 'manual' ? '<button class="btn sm ghost" data-lfxnbp>↻ wróć do kursu NBP</button>' : ''}`;
}
async function renderLita(body) {
  await litaLoad();
  body.innerHTML = `<div id="lita">
    <div class="card glass kcal">
      <div class="sec-h"><h3>🧮 Kalkulator lita – tacki</h3><span class="m small">Wartości na 1000 szt. · Twoje własne wartości, zostają na Twoim koncie (nazwy są wspólne)</span><span class="spacer"></span>
        <button class="btn sm" data-lgadd>＋ Nowa tabela</button><a class="btn sm" href="/api/lita/xlsx">⇩ Excel z formułami</a><button class="btn sm ghost" data-lreset title="Usuwa Twoje własne wartości">↺ Wartości firmowe</button>${S.lita.admin ? '<button class="btn sm" data-lpub title="Twoje wartości zobaczy każdy, kto nie wpisał własnych">Zapisz moje jako firmowe</button>' : ''}</div>
      <div class="ktool" id="lita-fx">${litaFxHtml()}</div>
      <div id="lita-hid">${litaHiddenHtml()}</div>
      <p class="m small" style="margin:0">Białe pola wpisujesz. Szare to wyniki formuł (najedź, aby zobaczyć wzór). <b>Minimalna marża</b> to podpowiedź: wpisz np. 15 (zł na 1000 szt.) albo 20% – gdy marża jest niższa, podświetli się na czerwono. Pola <b>✎</b> (marża, marża %, est. marża, cena PLN) też możesz wpisać – CRM przeliczy wtedy cenę € tak, aby wyszła wpisana wartość. Cena € jest stała, więc przy zmianie kursu zmienia się cena PLN i marża.</p>
    </div>
    <div id="lita-groups">${S.lita.groups.map(litaGroupHtml).join('')}</div></div>`;
}
/** Odświeżenie wyników w wierszu (bez przebudowy – nie gubi kursora) */
function litaRefreshRow(tr) {
  const id = Number(tr.dataset.lr); const g = litaGroup(Number(tr.closest('[data-lg]').dataset.lg)); const r = g.rows.find((x) => x.id === id);
  const c = litaCalc(r, g, S.lita.fx.rate);
  tr.querySelectorAll('[data-lo]').forEach((td) => { td.textContent = litaFmt(td.dataset.lo, c[td.dataset.lo]); });
  const low = litaLow(r, c); ['_m', '_mp', '_em'].forEach((k) => tr.querySelector(`[data-lf="${k}"]`)?.closest('td').classList.toggle('llow', low === k));
  tr.querySelectorAll('[data-lf]').forEach((i) => { if (i === document.activeElement) return; const k = i.dataset.lf; if (k === 'name' || k === 'minMargin') return; i.value = litaFmt(k, k.startsWith('_') ? c[k] : r[k]); });
}
function litaRefreshGroup(el) {
  el.querySelectorAll('[data-lr]').forEach(litaRefreshRow);
  const g = litaGroup(Number(el.dataset.lg));
  const pl = el.querySelector('[data-lpal]'); if (pl) pl.textContent = `${fmtN((litaNum(g.truckEur) * S.lita.fx.rate) / (litaNum(g.pallets) || 33), 2)} zł`;
}
const litaRefreshAll = () => document.querySelectorAll('#lita [data-lg]').forEach(litaRefreshGroup);

document.addEventListener('change', async (e) => {
  const t = e.target; if (!t.closest?.('#lita')) return;
  const auto = e.detail === 'auto';
  try {
    if (t.matches('[data-lfx]')) {
      const v = numIn(t.value); if (!(v > 0)) throw new Error('Wpisz kurs, np. 4,30');
      S.lita.fx = await api('/api/lita/fx', { method: 'PUT', body: { manual: v } });
      if (!auto) document.getElementById('lita-fx').innerHTML = litaFxHtml(); litaRefreshAll(); return auto ? null : toast('Ustawiono kurs ręcznie');
    }
    const gEl = t.closest('[data-lg]'); if (!gEl) return;
    const g = litaGroup(Number(gEl.dataset.lg));
    if (t.matches('[data-lgf]')) {
      const k = t.dataset.lgf; const num = ['truckEur', 'km', 'eurKm', 'pallets'].includes(k);
      const val = num ? (t.value.trim() === '' ? null : numIn(t.value)) : t.value;
      if (num && t.value.trim() !== '' && !(val >= 0)) throw new Error('Wpisz liczbę');
      const r = await api(`/api/lita/groups/${g.id}`, { method: 'PATCH', body: { [k]: val } });
      if (!num) { g[k] = val; return; }
      Object.assign(g, r);
      const q = (f) => gEl.querySelector(`[data-lgf="${f}"]`);
      const setv = (f, v) => { const el = q(f); if (el !== document.activeElement) el.value = v; };
      setv('km', g.km === null ? '' : fmtN(g.km, 1)); setv('eurKm', fmtN(g.eurKm, 2)); setv('truckEur', fmtN(g.truckEur, 2)); setv('pallets', fmtN(g.pallets, 0));
      return litaRefreshGroup(gEl);
    }
    if (t.matches('[data-lf]')) {
      const tr = t.closest('[data-lr]'); const r = g.rows.find((x) => x.id === Number(tr.dataset.lr)); const k = t.dataset.lf; const raw = t.value.trim();
      let body;
      if (k === 'name') body = { name: raw };
      else if (k === 'minMargin') body = { minMargin: raw };
      else if (k.startsWith('_')) {
        if (!raw) { body = { priceEur: null }; } else { const v = numIn(raw.replace('%', '')); if (v === null) throw new Error('Wpisz liczbę'); body = { priceEur: litaSolve(k, v, r, g, S.lita.fx.rate) }; }
      } else {
        const v = raw === '' ? null : numIn(raw); if (raw !== '' && v === null) throw new Error('Wpisz liczbę');
        body = { [k]: v };
      }
      const saved = await api(`/api/lita/rows/${r.id}`, { method: 'PATCH', body }); Object.assign(r, saved);
      if (!auto && k !== 'name' && k !== 'minMargin') t.value = litaFmt(k, k.startsWith('_') ? litaCalc(r, g, S.lita.fx.rate)[k] : r[k]);
      return litaRefreshGroup(gEl);
    }
  } catch (er) { if (!auto) { toast(er.message, true); litaRefreshAll(); } }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.closest?.('#lita') && e.target.matches('input')) { e.preventDefault(); e.target.blur(); } });
document.addEventListener('click', async (e) => {
  const t = e.target; if (!t.closest?.('#lita')) return;
  try {
    if (t.closest('[data-lreset]') || t.closest('[data-lpub]')) {
      const pub = !!t.closest('[data-lpub]');
      if (!(await confirmDialog(pub ? 'Zapisać Twoje wartości jako firmowe? Zobaczy je każdy, kto nie wpisał własnych. Własne wartości innych osób się nie zmienią.' : 'Wrócić do wartości firmowych? Twoje własne wartości (ceny, marże, koszty, transport, kurs) zostaną usunięte.', pub ? 'Zapisz' : 'Przywróć'))) return;
      await api(`/api/lita/${pub ? 'publish' : 'reset'}`, { method: 'POST', body: {} }); toast(pub ? 'Zapisano jako wartości firmowe' : 'Przywrócono wartości firmowe'); return renderView();
    }
    if (t.closest('[data-lfxnbp]')) { S.lita.fx = await api('/api/lita/fx', { method: 'PUT', body: { manual: null } }); document.getElementById('lita-fx').innerHTML = litaFxHtml(); litaRefreshAll(); return toast('Kurs z NBP'); }
    const add = t.closest('[data-ladd]');
    if (add) { const g = litaGroup(Number(add.dataset.ladd)); const r = await api('/api/lita/rows', { method: 'POST', body: { groupId: g.id } }); g.rows.push(r);
      const gEl = add.closest('[data-lg]'); gEl.querySelector('tbody').insertAdjacentHTML('beforeend', litaRowHtml(r, g)); const inp = gEl.querySelector(`[data-lr="${r.id}"] [data-lf=name]`); inp.focus(); inp.select(); return; }
    const del = t.closest('[data-ldel]');
    if (del) { const id = Number(del.dataset.ldel); const gEl = del.closest('[data-lg]'); const g = litaGroup(Number(gEl.dataset.lg)); const r = g.rows.find((x) => x.id === id);
      if (!(await confirmDialog(`Usunąć pozycję „${r.name || 'bez nazwy'}”${S.lita.admin ? ' dla całej firmy' : ' (tylko u Ciebie)'}?`))) return; await api(`/api/lita/rows/${id}`, { method: 'DELETE' }); g.rows = g.rows.filter((x) => x.id !== id); del.closest('tr').remove(); return litaRefreshGroup(gEl); }
    if (t.closest('[data-lgadd]')) {
      modal('Nowa tabela kalkulatora', `<label class="field"><span>Nazwa (np. dostawca)</span><input name="name" required maxlength="60"></label><label class="field"><span>Opis</span><input name="title" placeholder="np. tacki cukiernicze celuloza"></label><div class="grid2"><label class="field"><span>Trasa (km)</span><input name="km" inputmode="decimal" placeholder="np. 850"></label><label class="field"><span>Stawka (€/km)</span><input name="eurKm" inputmode="decimal" value="1,4"></label></div>`,
        { submit: 'Dodaj', onSubmit: async (fd) => { const g = await api('/api/lita/groups', { method: 'POST', body: { name: fd.get('name'), title: fd.get('title'), truckEur: 0 } });
          await api(`/api/lita/groups/${g.id}`, { method: 'PATCH', body: { eurKm: numIn(fd.get('eurKm')) ?? 1.4, km: numIn(fd.get('km')) } }); await litaLoad(); document.getElementById('lita-groups').innerHTML = S.lita.groups.map(litaGroupHtml).join(''); } });
      return;
    }
    const gd = t.closest('[data-lgdel]');
    if (gd) { const g = litaGroup(Number(gd.dataset.lgdel)); if (!(await confirmDialog(`Usunąć całą tabelę „${g.name}” (${g.rows.length} pozycji)${S.lita.admin ? ' dla całej firmy' : ' – tylko u Ciebie'}?`, 'Usuń'))) return; await api(`/api/lita/groups/${g.id}`, { method: 'DELETE' }); S.lita.groups = S.lita.groups.filter((x) => x !== g); gd.closest('[data-lg]').remove(); }
  } catch (er) { toast(er.message, true); }
});
