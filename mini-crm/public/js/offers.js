'use strict';
/* ================= Oferty ================= */
S.of = {
  tab: 'list', products: null, blocks: null, settings: null, list: null,
  flt: { q: '', main: '', group: '', sub: '', size: '' }, open: null, lf: { q: '', from: '', to: '', all: false, sim: '' }, pick: new Set(), checked: new Set(),
  draft: null, imp: null,
};
const OF_TABS = [['list', 'Moje oferty'], ['calc', '🧮 Kalkulator kartonów'], ['lita', '🧮 Kalkulator lita'], ['new', '＋ Nowa oferta'], ['sim', '🧪 Oferta symulacja'], ['import', '⇪ Oferta z cennika Excel'], ['viz', '🎨 Wizualizacja 3D'], ['settings', '⚙ Treści i ustawienia']];
const zl2 = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v) ? '–' : `${Number(v).toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d })} zł`);
const numIn = (v) => { const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) && String(v).trim() !== '' ? n : null; };
const isoDay = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60e3).toISOString().slice(0, 10);

async function ofLoadBase() {
  const [p, b, s] = await Promise.all([S.of.products || api('/api/offers/products'), api('/api/offers/blocks'), api('/api/offers/settings')]);
  S.of.products = p; S.of.blocks = b; S.of.settings = s;
}
/** Domyślna jednostka: kartony od 40 cm – OP 50 szt., pozostałe wg nazwy (A100 → OP 100) */
const defaultUnit = (p) => ({ unit: p.defaultPack ? 'op' : 'szt', pack: p.defaultPack || p.pack || null, carton: p.main === 'Kartony na pizzę' ? null : p.carton || null });
function newDraft(sim = false) {
  return {
    id: null, sim, clientName: sim ? 'Klient testowy' : '', clientId: '', validUntil: isoDay(Date.now() + (S.of.settings?.validDays || 14) * 864e5), withQty: false, items: [],
    blocks: (S.of.blocks || []).filter((b) => b.sticky).map((b) => ({ title: b.title, body: b.body, imageId: b.imageId, style: b.style, templateId: b.id, keep: true })),
    heroTitle: null, heroText: null, variants: [], plate: null, extras: [],
  };
}

async function renderOffers(v, sec) {
  S.of.edit = canEditSection(sec.id);
  await Promise.all([ofLoadBase(), loadClients()]);
  if (!S.of.draft) S.of.draft = newDraft();
  const t = S.of.tab;
  v.innerHTML = `<div class="toolbar"><div class="seg wrap">${OF_TABS.filter(([k]) => (S.of.edit || k === 'list') && (!['calc', 'lita'].includes(k) || S.cfg.features.calculator)).map(([k, l]) => `<button data-oft="${k}" class="${t === k ? 'on' : ''}">${l}</button>`).join('')}</div></div><div id="of-body"></div>`;
  const body = document.getElementById('of-body');
  if (t === 'list') return ofList(body);
  if (t === 'new' || t === 'sim') {
    // osobny szkic dla zwykłej oferty i dla symulacji
    const k = t === 'sim' ? 'sdraft' : 'ndraft';
    if (!S.of[k]) S.of[k] = S.of.draft && !!S.of.draft.sim === (t === 'sim') ? S.of.draft : newDraft(t === 'sim');
    if (S.of.draft !== S.of[k]) { S.of.draft = S.of[k]; S.of.checked.clear(); }
    return ofEditor(body);
  }
  if (t === 'calc') return renderCalc(body);
  if (t === 'lita') return renderLita(body);
  if (t === 'viz') return renderViz(body);
  if (t === 'import') return ofImport(body);
  if (t === 'settings') return ofSettings(body);
}

/* ---------- Lista ofert ---------- */
async function ofList(body) {
  S.of.list = await api('/api/offers');
  if (!S.of.list.length) { body.innerHTML = `<div class="empty card glass">Nie masz jeszcze ofert. ${S.of.edit ? 'Kliknij „＋ Nowa oferta” albo „⇪ Oferta z cennika Excel”.' : ''}</div>`; return; }
  const f = S.of.lf;
  body.innerHTML = `<div class="card glass pad of-lf ${S.of.lfOpen ? 'open' : ''}"><label class="f grow">Szukaj (firma, numer oferty)<input type="search" data-oflf="q" value="${esc(f.q)}" placeholder="np. Pizzeria Wenecja, OF/2026/11"></label><button type="button" class="btn of-ftog" data-oflf-tog aria-expanded="${!!S.of.lfOpen}">Filtry<span id="of-lf-c"></span></button>
      <label class="f">Utworzona od<input type="date" data-oflf="from" value="${esc(f.from)}"></label><label class="f">do<input type="date" data-oflf="to" value="${esc(f.to)}"></label>
      <label class="f">Rodzaj<select data-oflf="sim">${optList([['', 'wszystkie'], ['real', 'prawdziwe oferty'], ['sim', '🧪 symulacje']], f.sim)}</select></label>
      ${S.me.isAdmin ? `<label class="chk"><input type="checkbox" data-oflf-all ${f.all ? 'checked' : ''}> oferty wszystkich użytkowników</label>` : ''}<button class="btn ghost sm" data-oflf-clear>Wyczyść</button><span class="m small" id="of-lf-n"></span></div><div id="of-lf-list"></div>`;
  ofDrawList();
}
function ofDrawList() {
  const host = document.getElementById('of-lf-list'); if (!host) return;
  const f = S.of.lf; const q = f.q.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const from = f.from ? new Date(`${f.from}T00:00:00`).getTime() : 0; const to = f.to ? new Date(`${f.to}T23:59:59`).getTime() : Infinity;
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const list = S.of.list.filter((o) => (f.all || o.ownerId === S.me.id) && (!q || norm(o.clientName).includes(q) || norm(o.number).includes(q) || norm(o.title).includes(q)) && o.createdAt >= from && o.createdAt <= to && (!f.sim || (f.sim === 'sim') === !!o.sim));
  const n = document.getElementById('of-lf-n'); if (n) n.textContent = `${list.length} ${list.length === 1 ? 'oferta' : [2, 3, 4].includes(list.length % 10) && ![12, 13, 14].includes(list.length % 100) ? 'oferty' : 'ofert'}`;
  const on = [f.from, f.to, f.sim, f.all].filter(Boolean).length; const fc = document.getElementById('of-lf-c'); if (fc) fc.textContent = on ? ` (${on})` : '';
  host.innerHTML = list.length ? `<div class="card glass tbl-wrap of-cards"><table class="t"><thead><tr><th>Numer</th><th>Klient</th><th>Rodzaj</th><th>Utworzona</th><th>Ważna do</th><th>Pozycje</th><th class="r">Wartość</th><th>Przygotował</th><th></th></tr></thead><tbody>
    ${list.map((o) => { const mine = o.ownerId === S.me.id || S.me.isAdmin; return `<tr data-ofid="${o.id}" class="${S.of.edit && mine ? 'of-row-ed' : ''}"><td><b>${esc(o.number)}</b></td><td class="nm"><b>${o.clientName ? esc(o.clientName) : '<span class="m">bez nazwy klienta</span>'}</b></td><td>${o.sim ? '<span class="pill purple" title="Oferta symulowana – do wyliczeń, nie dla klienta">🧪 symulacja</span> ' : ''}${o.kind === 'pricelist' ? '<span class="pill blue">cennik</span>' : '<span class="pill grey">produkty</span>'}</td>
      <td class="m" data-l="Utworzona">${fmtDate(o.createdAt)}${o.updatedAt && o.updatedAt - o.createdAt > 60000 ? `<br><small>zmieniona ${fmtDate(o.updatedAt)}</small>` : ''}</td><td class="m" data-l="Ważna do">${esc(o.validUntil.split('-').reverse().join('.'))}</td><td data-l="Pozycje">${o.items}</td><td class="r">${o.total ? zl2(o.total) : '<span class="m">–</span>'}</td><td>${avatar(o.ownerId)}</td>
      <td class="of-acts">${S.of.edit && mine ? '<button class="btn sm pri" data-ofa="edit" title="Otwórz i zmień tę ofertę (zapis nadpisze ją, numer zostaje)">✎ Edytuj</button>' : ''}<button class="btn sm" data-ofdl="/api/offers/${o.id}/pdf" title="Pobierz PDF">📄 PDF</button><button class="btn sm" data-ofdl="/api/offers/${o.id}/xlsx" title="Pobierz Excel">📊 Excel</button>
        ${S.of.edit ? `<button class="btn sm" data-ofa="copy" title="Nowa oferta na podstawie tej">⧉ Kopiuj</button>${mine ? '<button class="icon-btn del" data-ofa="del" title="Usuń">✕</button>' : ''}` : ''}</td></tr>`; }).join('')}
    </tbody></table></div>` : '<div class="empty card glass">Brak ofert spełniających kryteria.</div>';
}
document.addEventListener('input', (e) => { const k = e.target.dataset?.oflf; if (!k) return; S.of.lf[k] = e.target.value; ofDrawList(); });
document.addEventListener('click', (e) => {
  if (e.target.matches?.('[data-oflf-all]')) { S.of.lf.all = e.target.checked; return ofDrawList(); }
  const dl = e.target.closest('[data-ofdl]'); if (dl) return ofListDownload(dl.dataset.ofdl, dl.closest('tr')).catch((er) => toast(er.message, true));
  const tg = e.target.closest('[data-oflf-tog]'); if (tg) { S.of.lfOpen = !S.of.lfOpen; tg.setAttribute('aria-expanded', S.of.lfOpen); tg.closest('.of-lf').classList.toggle('open', S.of.lfOpen); return; }
  if (e.target.closest('[data-oflf-clear]')) { S.of.lf = { q: '', from: '', to: '', all: S.of.lf.all, sim: '' }; document.querySelectorAll('[data-oflf]').forEach((i) => { i.value = ''; }); return ofDrawList(); }
  // klik w wiersz (poza przyciskami) = edycja własnej oferty
  const tr = e.target.closest('tr.of-row-ed'); if (tr && !e.target.closest('a,button')) tr.querySelector('[data-ofa="edit"]')?.click();
});
async function ofOpen(id, copy) {
  const o = await api(`/api/offers/${id}`);
  const d = o.data;
  if (o.kind === 'pricelist') {
    S.of.imp = { fileName: `${o.number}${copy ? ' (kopia)' : ''}`, items: d.items.map((it) => ({ ...it, ...(S.of.products.find((p) => p.name === it.name) || {}), keep: true, price: it.price, pack: it.pack })),
      clientId: o.clientId || '', clientName: o.clientId ? '' : o.clientName, anon: !o.clientId && !o.clientName, validUntil: copy ? isoDay(Date.now() + (S.of.settings.validDays || 14) * 864e5) : o.validUntil, priceMode: d.priceMode, showUnitPrice: d.showUnitPrice, showHero: d.showHero,
      blocks: d.blocks.map((b) => ({ ...b })), heroTitle: d.heroTitle, heroText: d.heroText, variants: ofVariantsOf(d), plate: d.plate || null, id: copy ? null : o.id, meta: true };
    S.of.imp.items.forEach((x) => { const m = S.of.products.find((p) => p.name === x.name); Object.assign(x, m ? { size: m.size, category: m.category } : {}); });
    S.of.tab = 'import';
  } else {
    S.of.draft = { id: copy ? null : o.id, clientId: o.clientId || '', clientName: o.clientId ? '' : o.clientName, anon: !o.clientId && !o.clientName, validUntil: copy ? isoDay(Date.now() + (S.of.settings.validDays || 14) * 864e5) : o.validUntil, withQty: !!d.withQty,
      items: d.items.map((it) => ({ ...it, unit: it.unit === 'op50' ? 'op' : it.unit === 'op100' ? 'op' : it.unit, pack: it.pack || (it.unit === 'op50' ? 50 : it.unit === 'op100' ? 100 : null) })),
      blocks: d.blocks.map((b) => ({ ...b })), heroTitle: d.heroTitle, heroText: d.heroText, variants: ofVariantsOf(d), plate: d.plate || null, sim: !!d.sim, extras: (d.extras || []).map((x) => ({ ...x })) };
    S.of.tab = d.sim ? 'sim' : 'new'; S.of[d.sim ? 'sdraft' : 'ndraft'] = S.of.draft; S.of.checked.clear();
  }
  renderView();
}

/* ---------- Edytor oferty z produktów ---------- */
/* ---------- Drzewko kategorii: kategoria → grupa → podgrupa → rozmiar ---------- */
const OF_MAINS = [['Kartony na pizzę', '🍕'], ['Tektura falista', '📦'], ['Tektura lita', '📄']];
const ofNum = (a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0) || String(a).localeCompare(String(b), 'pl');
function ofTreeHtml() {
  const f = S.of.flt; const P = S.of.products; const open = S.of.open || (S.of.open = new Set());
  const node = (lvl, key, label, cnt, sel, tw) => `<div class="otn l${lvl} ${sel ? 'sel' : ''}" data-oft-node="${esc(key)}"><span class="tw">${tw}</span>${label}<span class="cnt">${cnt}</span></div>`;
  let h = '';
  for (const [main, ic] of OF_MAINS) {
    const inMain = P.filter((p) => p.main === main); if (!inMain.length) continue;
    const om = open.has(main);
    h += node(1, main, `${ic} ${esc(main)}`, inMain.length, f.main === main && !f.group, om ? '▾' : '▸');
    if (!om) continue;
    const groups = [...new Set(inMain.map((p) => p.group))].sort(main === 'Kartony na pizzę' ? (a, b) => (a.includes('proste') ? -1 : 1) : (a, b) => a.localeCompare(b, 'pl'));
    for (const g of groups) {
      const inG = inMain.filter((p) => p.group === g); const subs = [...new Set(inG.map((p) => p.sub).filter(Boolean))].sort(main === 'Kartony na pizzę' ? ofNum : (a, b) => a.localeCompare(b, 'pl'));
      const k = `${main}|${g}`; const og = open.has(k);
      h += node(2, k, esc(g), inG.length, f.main === main && f.group === g && !f.sub, subs.length ? (og ? '▾' : '▸') : '•');
      if (og) for (const sb of subs) h += node(3, `${k}|${sb}`, esc(sb), inG.filter((p) => p.sub === sb).length, f.group === g && f.sub === sb, '•');
    }
  }
  return h;
}
/** wybrany ostatni poziom drzewka: podgrupa (np. 32 cm, Talerze płaskie) albo grupa bez podgrup (np. Szufelki) */
function ofLeaf() { const f = S.of.flt; if (f.sub) return true; if (!f.group) return false; return !S.of.products.some((p) => p.main === f.main && p.group === f.group && p.sub); }
function ofTreeList() { // produkty w wybranej gałęzi (bez filtra rozmiaru)
  const f = S.of.flt;
  return S.of.products.filter((p) => (!f.main || p.main === f.main) && (!f.group || p.group === f.group) && (!f.sub || p.sub === f.sub));
}
function ofSizeChips() {
  const f = S.of.flt; if (f.q || (!f.group && !f.sub)) return '';
  const sizes = [...new Set(ofTreeList().map((p) => p.sizeKey).filter(Boolean))].sort(ofNum); if (sizes.length < 2) return '';
  return `<div class="m small">${f.main === 'Kartony na pizzę' ? 'Wysokość:' : 'Rozmiar:'}</div><div class="chips"><button class="fchip ${!f.size ? 'on' : ''}" data-ofsz="">wszystkie</button>${sizes.map((z) => `<button class="fchip ${f.size === z ? 'on' : ''}" data-ofsz="${esc(z)}">${esc(z)}</button>`).join('')}</div>`;
}
function ofFiltered() {
  const f = S.of.flt; const q = fold(f.q);
  if (q) return S.of.products.filter((p) => fold(p.name).includes(q)); // wyszukiwarka – cały katalog
  if (!ofLeaf()) return []; // produkty dopiero po wybraniu ostatniego poziomu drzewka
  return ofTreeList().filter((p) => !f.size || p.sizeKey === f.size);
}
function ofDrawTree() {
  const t = document.getElementById('of-tree'); if (t) t.innerHTML = ofTreeHtml();
  const f = S.of.flt; const c = document.getElementById('of-crumb');
  if (c) {
    // klikalna ścieżka: każdy człon cofa do tego poziomu; „Wstecz” – poziom wyżej; „Wszystkie kategorie” – początek drzewka
    const parts = [f.main, f.group, f.sub].filter(Boolean);
    const link = (i) => `<a class="crumb-a" data-ofcrumb="${esc(parts.slice(0, i + 1).join('|'))}">${esc(parts[i])}</a>`;
    c.innerHTML = f.q ? `wyniki wyszukiwania „${esc(f.q)}” <a class="crumb-a" data-ofcrumb="">✕ wyczyść</a>`
      : `${parts.length ? `<button type="button" class="btn sm ghost" data-ofcrumb="${esc(parts.slice(0, -1).join('|'))}" title="Poziom wyżej">‹ Wstecz</button> <a class="crumb-a" data-ofcrumb="" title="Zwiń drzewko i pokaż wszystkie kategorie">⌂ Wszystkie</a> › ${parts.map((_, i) => link(i)).join(' › ')}` : 'Wybierz kategorię z drzewka albo wpisz szukaną nazwę.'}`;
  }
  const z = document.getElementById('of-sizes'); if (z) z.innerHTML = ofSizeChips();
}
function ofEditor(body) {
  const d = S.of.draft;
  body.innerHTML = `<div class="of">
    <div class="pp glass">
      <div class="sec-h"><h3>Produkty (${S.of.products.length})</h3><span class="spacer"></span><button class="btn sm" data-ofb="newprod" title="Dodaj nowy produkt na stałe do katalogu (nazwa, kategoria, pakowanie)">＋ Nowy produkt</button></div>
      <input type="search" data-off="q" value="${esc(S.of.flt.q)}" placeholder="Szukaj w całym katalogu: np. 32/40 essk, 230, muszelka…" autocomplete="off">
      <div class="crumb m small" id="of-crumb"></div>
      <div class="otree" id="of-tree"></div>
      <div id="of-sizes"></div>
      <div class="btn-row of-addtop"><button class="btn sm" data-ofb="pickall">☑ Zaznacz widoczne</button><button class="btn sm ghost" data-ofb="pickclear">Odznacz</button><span class="spacer"></span><button class="btn sm pri" data-ofb="add">＋ Dodaj zaznaczone (<span class="of-pickn">${S.of.pick.size}</span>)</button></div>
      <div class="plist" id="of-plist"></div>
      <div class="btn-row"><button class="btn sm" data-ofb="pickall">☑ Zaznacz widoczne</button><button class="btn sm ghost" data-ofb="pickclear">Odznacz</button><span class="spacer"></span><button class="btn sm pri" data-ofb="add">＋ Dodaj zaznaczone (<span class="of-pickn">${S.of.pick.size}</span>)</button></div>
    </div>
    <div class="osel glass" id="of-sel"></div>
  </div>`;
  ofDrawTree(); ofDrawProducts(); ofDrawSel();
}
function ofDrawProducts() {
  const host = document.getElementById('of-plist'); if (!host) return;
  const inDraft = new Set(S.of.draft.items.map((i) => i.name));
  const list = ofFiltered();
  host.innerHTML = list.slice(0, 300).map((p) => `<label class="pr ${S.of.pick.has(p.id) ? 'on' : ''} ${inDraft.has(p.name) ? 'in' : ''}"><input type="checkbox" data-ofpick="${p.id}" ${S.of.pick.has(p.id) ? 'checked' : ''}>
    <span class="grow">${esc(p.name)}${p.own ? ` <span class="ofown"><button type="button" class="icon-btn" data-ofpe="${p.id}" title="Edytuj produkt">✎</button><button type="button" class="icon-btn del" data-ofpdel="${p.id}" title="Usuń z katalogu">✕</button></span>` : ''}<small>${esc([p.sizeLabel || (p.sizeCm ? p.sizeCm + ' cm' : ''), p.defaultPack ? `op. ${p.defaultPack} szt.` : '', p.carton ? `karton: ${p.carton} op. = ${p.carton * p.pack} szt.` : ''].filter(Boolean).join(' · '))}${inDraft.has(p.name) ? ' · ✓ w ofercie' : ''}</small></span></label>`).join('')
    + (list.length > 300 ? `<p class="m small">…i ${list.length - 300} kolejnych – wybierz podgrupę lub rozmiar.</p>` : '') || `<p class="m of-hint">${S.of.flt.q || ofLeaf() ? 'Brak produktów.' : S.of.flt.main === 'Kartony na pizzę' ? '👆 Rozwiń „Kartony na pizzę”, wybierz rogi (K / Ś) i rozmiar – wtedy pojawią się kartony.' : S.of.flt.main === 'Tektura falista' ? '👆 Wybierz w drzewku grupę (np. Kartony na pączki, Kartony na torty, Hamburgery) – wtedy pojawią się produkty.' : S.of.flt.main ? '👆 Wybierz w drzewku grupę i rodzaj (np. Talerze › Talerze płaskie) – wtedy pojawią się produkty.' : '👆 Wybierz kategorię w drzewku albo wpisz szukaną nazwę.'}</p>`;
  document.querySelectorAll('.of-pickn').forEach((n) => { n.textContent = S.of.pick.size; });
}
// kartony na pizzę nigdy nie są pakowane w karton (zgrzewki luzem na palecie) – bez pola „Karton”
const ofIsPizza = (it) => /^pizza/i.test(it.name || '');
function ofItemRow(it, i, withQty, withCarton) {
  const p = S.of.products.find((x) => x.name === it.name) || {};
  // własny produkt albo symulacja: nazwę i opis można zmienić także przy produkcie z katalogu
  const nameCell = it.custom || S.of.draft.sim ? `<input class="ofcn" data-ofcn="name" value="${esc(it.name)}" placeholder="Nazwa produktu"><input class="ofcn sm" data-ofcn="size" value="${esc(it.custom ? it.size || '' : p.descBase || '')}" placeholder="wymiar / opis (opcjonalnie)"><small class="m">${it.custom ? (it.base ? `✎ na podstawie: ${esc(it.base)}` : '✎ własny produkt (spoza katalogu)') : '✎ nazwę, opis i pakowanie możesz zmienić'}</small>`
    : `<b>${esc(it.name)}</b><br><small class="m">${esc(p.descBase || '')}</small>`;
  return `<tr data-ofi="${i}"><td><input type="checkbox" data-ofchk ${S.of.checked.has(i) ? 'checked' : ''}></td>
    <td>${nameCell}</td>
    <td><div class="pin"><input data-ofv="price" inputmode="decimal" value="${it.price === null || it.price === undefined ? '' : ofPriceStr(it.price)}" placeholder="0,00"><span>zł</span></div><small class="m ofconv">${ofConvHtml(it, p)}</small></td>
    <td><span class="useg"><button type="button" data-ofu="szt" class="${it.unit === 'szt' ? 'on' : ''}">SZT</button><button type="button" data-ofu="op" class="${it.unit !== 'szt' && it.unit !== 'k' ? 'on' : ''}">OP</button><button type="button" data-ofu="k" class="${it.unit === 'k' ? 'on' : ''}" title="Cena za 1000 sztuk">1000 SZT</button></span>
      <span class="pin packin" title="Sztuk w zgrzewce (opakowaniu) – możesz wpisać własną liczbę"><input data-ofv="pack" inputmode="numeric" value="${it.pack || ''}" placeholder="–"><span>szt/zgrz.</span></span></td>
    ${!withCarton ? '' : `<td><span class="pin ctnin"><input data-ofv="carton" inputmode="numeric" value="${it.carton || ''}" placeholder="–" title="Liczba zgrzewek (opakowań) w kartonie – możesz wpisać własną"><span>zgrz.</span></span></td><td class="ctn">${ofCartonHtml(it, p)}</td>`}
    ${withQty ? `<td><div class="pin qin"><input data-ofv="qty" inputmode="decimal" value="${it.qty || ''}" placeholder="–"><span>${it.unit === 'szt' || it.unit === 'k' ? 'szt' : 'op'}</span></div></td><td class="r"><b>${it.qty && it.price !== null ? zl2(ofVal(it)) : '–'}</b></td>` : ''}
    <td><button class="icon-btn del" data-ofb="rm" title="Usuń z oferty">✕</button></td></tr>`;
}
const ofRound = (v) => Math.round(v * 10000) / 10000;
const ofPriceStr = (v) => Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false });
const ofNumStr = (v, d) => Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: d });
/** nowy / edytowany produkt w katalogu (zapis na stałe): kategoria → grupa → podgrupa, wymiar, pakowanie */
function ofProductDialog(p) {
  const f = S.of.flt; const x = p ? (p.extra || {}) : {};
  const main = p ? p.main : f.main || 'Tektura lita'; const group = p ? p.group : f.group; const sub = p ? p.sub : f.sub;
  const P = S.of.products; const uniq = (a) => [...new Set(a.filter(Boolean))].sort((a1, b1) => a1.localeCompare(b1, 'pl'));
  const dl = (id, list) => `<datalist id="${id}">${list.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`;
  const m = modal(p ? 'Edytuj produkt' : '＋ Nowy produkt w katalogu', `
    <label class="field"><span>Nazwa produktu</span><input name="name" required maxlength="300" value="${esc(p?.name || '')}" placeholder="np. Tacka cukiernicza 100/160 12xA250 OZ"></label>
    <label class="field"><span>Kategoria</span><select name="main">${optList(OF_MAINS.map(([k]) => [k, k]), main)}</select></label>
    <div class="grid2"><label class="field"><span>Grupa</span><input name="group" required maxlength="80" list="ofp-g" value="${esc(group || '')}" placeholder="np. Tacki"></label>
      <label class="field"><span>Podgrupa (opcjonalnie)</span><input name="sub" maxlength="80" list="ofp-s" value="${esc(sub || '')}" placeholder="np. Tacki cukiernicze"></label></div>
    <label class="field"><span>Wymiar / rozmiar</span><input name="size" maxlength="80" value="${esc(x.size ?? (p ? p.sizeLabel || '' : ''))}" placeholder="np. 100×160 mm"></label>
    <div class="grid2"><label class="field"><span>Sztuk w opakowaniu (zgrzewce)</span><input name="pack" inputmode="numeric" value="${p?.pack || ''}" placeholder="np. 250"></label>
      <label class="field"><span>Opakowań w kartonie</span><input name="carton" inputmode="numeric" value="${p?.carton || ''}" placeholder="np. 12"></label></div>
    <label class="field"><span>Dodatkowy opis (opcjonalnie)</span><input name="desc" maxlength="200" value="${esc(x.desc || '')}" placeholder="np. biało-złota, FSC"></label>
    <p class="m small">Produkt pojawi się w drzewku w wybranej kategorii i grupie – możesz go dodawać do ofert jak każdy inny.</p>
    ${dl('ofp-g', [])}${dl('ofp-s', [])}`,
  { submit: p ? 'Zapisz' : 'Dodaj do katalogu', onSubmit: async (fd) => {
    const body = Object.fromEntries(['name', 'main', 'group', 'sub', 'size', 'pack', 'carton', 'desc'].map((k) => [k, String(fd.get(k) || '').trim()]));
    // grupa z podgrupami: produkt bez podgrupy nie byłby widoczny w drzewku → „Inne”
    if (!body.sub && P.some((q) => q.main === body.main && q.group === body.group && q.sub && q.id !== p?.id)) body.sub = 'Inne';
    const r = await api(p ? `/api/offers/products/${p.id}` : '/api/offers/products', { method: p ? 'PATCH' : 'POST', body });
    S.of.products = [...S.of.products.filter((q) => q.id !== r.id), r].sort((a1, b1) => a1.name.localeCompare(b1.name, 'pl', { sensitivity: 'base' }));
    Object.assign(S.of.flt, { q: '', main: r.main, group: r.group, sub: r.sub || '', size: '' });
    const open = S.of.open || (S.of.open = new Set()); open.add(r.main); open.add(`${r.main}|${r.group}`);
    const qi = document.querySelector('[data-off="q"]'); if (qi) qi.value = '';
    toast(p ? 'Zapisano produkt' : `Dodano „${r.name}” do katalogu`); ofDrawTree(); ofDrawProducts();
    const h = document.querySelector('#view .pp h3'); if (h) h.textContent = `Produkty (${S.of.products.length})`;
  } });
  // podpowiedzi grup i podgrup zależnie od wybranej kategorii / grupy
  const form = m.form || document.querySelector('.modal form'); if (!form) return;
  const fill = () => {
    const mn = form.main.value; const gr = form.group.value.trim();
    form.querySelector('#ofp-g').innerHTML = uniq(P.filter((q) => q.main === mn).map((q) => q.group)).map((v) => `<option value="${esc(v)}">`).join('');
    form.querySelector('#ofp-s').innerHTML = uniq(P.filter((q) => q.main === mn && q.group === gr).map((q) => q.sub)).map((v) => `<option value="${esc(v)}">`).join('');
  };
  form.main.addEventListener('change', fill); form.group.addEventListener('input', fill); fill();
}
/** własny produkt spoza katalogu (np. do symulacji): nazwa, pakowanie, cena */
function ofCustomDialog() {
  modal('＋ Własny produkt', `<label class="field"><span>Na podstawie produktu z katalogu (opcjonalnie)</span><input name="base" list="ofc-base" placeholder="zacznij pisać, np. tacka 100/160 – podpowie z katalogu"><datalist id="ofc-base">${S.of.products.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist></label>
    <label class="field"><span>Nazwa</span><input name="name" required maxlength="300" placeholder="np. Tacka cukiernicza 10×16"></label>
    <label class="field"><span>Wymiar / opis (opcjonalnie)</span><input name="size" maxlength="120" placeholder="np. 100×160 mm, biało-złota"></label>
    <div class="grid2"><label class="field"><span>Sztuk w zgrzewce</span><input name="pack" inputmode="numeric" placeholder="np. 12"></label><label class="field"><span>Zgrzewek w kartonie</span><input name="carton" inputmode="numeric" placeholder="np. 30"></label></div>
    <div class="grid2"><label class="field"><span>Cena netto (zł)</span><input name="price" inputmode="decimal" placeholder="np. 0,35"></label><label class="field"><span>Cena za</span><select name="unit"><option value="szt">sztukę</option><option value="op">zgrzewkę</option><option value="k">1000 szt.</option></select></label></div>`,
  { submit: 'Dodaj do oferty', onSubmit: async (fd) => {
    const name = String(fd.get('name') || '').trim(); if (!name) throw new Error('Wpisz nazwę');
    const base = S.of.products.find((p) => p.name === String(fd.get('base') || '').trim());
    S.of.draft.items.push({ name, custom: true, base: base && base.name !== name ? base.name : undefined, size: String(fd.get('size') || '').trim(), unit: fd.get('unit'), pack: parseInt(fd.get('pack'), 10) || null, carton: parseInt(fd.get('carton'), 10) || null, price: numIn(fd.get('price')), qty: null });
    ofDrawSel();
  } });
  // wybór z katalogu wypełnia nazwę, opis i pakowanie – potem można je zmienić
  const f = document.querySelector('form.modal'); if (!f) return;
  const el = f.elements;
  el.base.addEventListener('change', () => {
    const p = S.of.products.find((x) => x.name === el.base.value.trim()); if (!p) return;
    el.name.value = p.name; el.size.value = p.descBase || ''; el.pack.value = p.defaultPack || p.pack || ''; el.carton.value = p.carton || '';
    if (p.defaultPack) el.unit.value = 'op';
  });
}
/** przełączenie SZT ↔ OP z przeliczeniem ceny (ta sama cena za sztukę) */
function ofSetUnit(it, unit, pack) {
  const prod = S.of.products.find((p) => p.name === it.name);
  const np = pack || it.pack || prod?.defaultPack || prod?.pack || 100; const has = it.price !== null && it.price !== undefined;
  if (it.unit === unit && (unit === 'szt' || unit === 'k' || np === it.pack)) return;
  const perPiece = has ? (it.unit === 'szt' ? it.price : it.unit === 'k' ? it.price / 1000 : (it.pack ? it.price / it.pack : null)) : null;
  it.unit = unit; if (unit === 'op') it.pack = np;
  if (perPiece !== null) it.price = ofRound(unit === 'szt' ? perPiece : unit === 'k' ? perPiece * 1000 : perPiece * np);
}
/** podpowiedź pod ceną: przeliczenie na sztukę albo na opakowanie */
function ofConvHtml(it, p) {
  if (it.price === null || it.price === undefined) return '';
  const pk = it.pack || p?.defaultPack || p?.pack;
  const pc = it.unit === 'szt' ? it.price : it.unit === 'k' ? it.price / 1000 : (it.pack ? it.price / it.pack : null); if (pc === null) return '';
  return [it.unit !== 'szt' ? `${ofNumStr(pc, 4)} zł/szt.` : '', it.unit !== 'op' && pk ? `${ofNumStr(pc * pk, 2)} zł/zgrz. ${pk} szt.` : '', it.unit !== 'k' ? `${ofNumStr(pc * 1000, 2)} zł/1000 szt.` : ''].filter(Boolean).map((x) => `= ${x}`).join('\n');
}
/** cena za karton: cena za op. × liczba op. (albo cena za szt. × sztuk w kartonie) */
function ofCartonHtml(it, p) {
  const pk = it.unit === 'szt' || it.unit === 'k'; const pack = it.pack || p?.pack; if (!it.carton || it.price === null || it.price === undefined) return '<span class="m">–</span>';
  const pcs = pack ? it.carton * pack : null; const v = pk ? (pcs ? (it.price * pcs) / (it.unit === 'k' ? 1000 : 1) : null) : it.price * it.carton;
  return `<b>${v === null ? '–' : zl2(v)}</b><small>${it.carton} zgrz.${pcs ? ` × ${pack} szt. = ${pcs.toLocaleString('pl-PL')} szt.` : ''}</small>`;
}
/** wartość pozycji: przy cenie za 1000 szt. ilość podaje się w sztukach */
const ofVal = (i) => (i.unit === 'k' ? (i.qty * i.price) / 1000 : i.qty * i.price);
function ofTotal(d) { let n = 0; d.items.forEach((i) => { if (i.qty && i.price !== null && i.price !== undefined) n += ofVal(i); }); return n; }
function ofBlocksHtml(blocks, scope) {
  return blocks.map((b, i) => `<div class="xb ${b.style === 'promo' ? 'promo' : ''}" data-ofbl="${i}" data-scope="${scope}">
    <div class="xb-main"><input class="t" data-ofbv="title" value="${esc(b.title)}" placeholder="Tytuł, np. Promocja grudniowa" maxlength="200">
      <textarea data-ofbv="body" rows="3" placeholder="Treść, np. warunki promocji, dostawy, płatności…">${esc(b.body)}</textarea>
      <div class="xtools"><span class="useg"><button type="button" data-ofbs="info" class="${b.style !== 'promo' ? 'on' : ''}">zwykłe</button><button type="button" data-ofbs="promo" class="${b.style === 'promo' ? 'on' : ''}">🔥 promocja</button></span>
        ${scope === 'draft' ? `<label class="chk"><input type="checkbox" data-ofbk ${b.templateId ? 'checked' : ''}> zapamiętaj jako stały element ofert</label>` : `<label class="chk"><input type="checkbox" data-ofbsticky ${b.sticky ? 'checked' : ''}> dodawaj do każdej nowej oferty</label>`}
        <span class="spacer"></span><button class="icon-btn" data-ofbm="-1" ${i === 0 ? 'disabled' : ''}>▲</button><button class="icon-btn" data-ofbm="1" ${i === blocks.length - 1 ? 'disabled' : ''}>▼</button><button class="icon-btn del" data-ofbm="rm">✕</button></div></div>
    <label class="ximg">${b.imageId ? `<img src="/api/offers/images/${b.imageId}" alt=""><button type="button" class="icon-btn del ximg-rm" data-ofbimgrm title="Usuń zdjęcie">✕</button>` : '📷<br>Dodaj zdjęcie<br><small>(opcjonalnie)</small>'}<input type="file" accept="image/*" data-ofbimg hidden></label>
  </div>`).join('');
}
function ofDrawSel() {
  const host = document.getElementById('of-sel'); if (!host) return;
  const d = S.of.draft; const s = S.of.settings;
  const total = ofTotal(d);
  host.innerHTML = `
    ${d.sim ? '<div class="of-simbar">🧪 <b>Symulacja oferty</b> – dodaj produkty z drzewka po lewej albo przyciskiem „＋ Własny produkt” (także na podstawie produktu z katalogu), zmień nazwę i opis, wpisz własne pakowanie (szt. w zgrzewce, zgrzewek w kartonie), a ceny za sztukę, zgrzewkę, karton i 1000 szt. przeliczą się same. Zapisana trafi do „Moje oferty” z oznaczeniem 🧪 – możesz ją później edytować.</div>' : ''}
    <div class="row3"><label class="f">${d.sim ? `Klient (może być fikcyjny)<input data-ofd="clientName" value="${esc(d.clientName || '')}" placeholder="np. Klient testowy">` : `Klient${clientPickHtml('data-ofd="clientId"', 'data-ofd="clientName"', d.clientId, d.clientName, !!d.anon)}`}</label><label class="f">Ważna do<input type="date" data-ofd="validUntil" value="${esc(d.validUntil)}"></label>
      <label class="f">Ceny<select disabled><option>netto (+ ${s.vat}% VAT)</option></select></label></div>
    <details class="collapse"><summary>Nagłówek tej oferty <span class="m">${esc((d.heroTitle ?? s.heroTitle).replace(/\n/g, ' ').replace('{klient}', S.clients.find((c) => c.id === Number(d.clientId))?.name || d.clientName || '[klient]'))}</span></summary>
      <div class="kv-pad"><label class="f">Tytuł (zamiast {klient} wstawi się nazwa klienta)<textarea data-ofd="heroTitle" rows="2">${esc(d.heroTitle ?? s.heroTitle)}</textarea></label>
      <label class="f">Tekst<textarea data-ofd="heroText" rows="3">${esc(d.heroText ?? s.heroText)}</textarea></label><p class="m small">Stałą treść nagłówka dla wszystkich ofert ustawisz w zakładce „Treści i ustawienia”.</p></div></details>
    <div class="sec-h"><h3>Wybrane produkty (${d.items.length})</h3><button class="btn sm" data-ofb="custom" title="Produkt spoza katalogu – sam wpisujesz nazwę, pakowanie i cenę">＋ Własny produkt</button><span class="spacer"></span>
      <label class="chk qty-toggle ${d.withQty ? 'on' : ''}"><input type="checkbox" data-ofd="withQty" ${d.withQty ? 'checked' : ''}> Podaj ilości – policz kwotę do zapłaty</label></div>
    ${d.items.length ? `<div class="bulk">Zaznaczonym (${S.of.checked.size}): <span class="useg"><button type="button" data-ofbulk="szt">SZT</button><button type="button" data-ofbulk="50">OP 50 szt</button><button type="button" data-ofbulk="100">OP 100 szt</button><button type="button" data-ofbulk="k">1000 SZT</button></span>
      <span class="spacer"></span><span class="m small">Kartony na pizzę od 40 cm: domyślnie OP 50 szt. · szt. w zgrzewce i zgrzewek w kartonie możesz wpisać własne</span></div>
    <div class="tbl-wrap"><table class="it"><thead><tr><th style="width:26px"><input type="checkbox" data-ofchkall ${S.of.checked.size && S.of.checked.size === d.items.length ? 'checked' : ''}></th><th>Produkt</th><th>Cena netto</th><th>Za</th><th title="Zgrzewek (opakowań) w kartonie">Karton</th><th>Cena za karton</th>${d.withQty ? '<th>Ilość</th><th class="r">Wartość</th>' : ''}<th></th></tr></thead>
      <tbody>${d.items.map((it, i) => ofItemRow(it, i, d.withQty, true)).join('')}</tbody></table></div>` : '<div class="empty">Zaznacz produkty na liście po lewej i kliknij „＋ Dodaj zaznaczone”.</div>'}
    ${d.withQty && d.items.length ? `<div class="of-sum"><span>Razem netto <b>${zl2(total)}</b></span><span>VAT ${s.vat}% <b>${zl2(total * s.vat / 100)}</b></span><span class="tt">Do zapłaty (brutto) <b>${zl2(total * (1 + s.vat / 100))}</b></span></div>` : ''}
    ${ofExtrasHtml(d)}
    <div class="sec-h"><h3>Treści dodatkowe</h3><span class="m">· pod cenami, np. promocja ze zdjęciem produktu</span></div>
    <div id="of-blocks">${ofBlocksHtml(d.blocks, 'draft')}</div>
    <button class="btn ghost" data-ofb="addblock">＋ Dodaj okno treści dodatkowej</button>
    ${ofVizHtml(d)}
    <div class="foot">${d.id ? '<span class="m small">Edytujesz zapisaną ofertę</span><button class="btn ghost sm" data-ofb="newdraft">Wyczyść / nowa</button>' : ''}<span class="spacer"></span>
      <button class="btn" data-ofgen="save">Zapisz</button><button class="btn" data-ofgen="xlsx">📊 Generuj Excel</button><button class="btn pri" data-ofgen="pdf">📄 Generuj ofertę (PDF)</button></div>`;
}
/** dodatkowe koszty: dowolny opis + kwota + „za co” (karton zbiorczy, display, transport…) */
const OF_PER = ['jednorazowo', 'za szt.', 'za 1000 szt.', 'za opakowanie', 'za karton', 'za paletę', 'za transport', 'za zamówienie'];
function ofExtrasHtml(d) {
  const xs = d.extras || (d.extras = []);
  return `<div class="sec-h"><h3>Dodatkowe koszty</h3><span class="m">· dowolny opis i kwota, np. karton zbiorczy, display, dodatkowy transport – pokażą się w PDF i Excelu</span></div>
    ${xs.length ? `<div class="of-x">${xs.map((x, i) => `<div class="of-xr" data-ofxi="${i}"><input data-ofx="label" value="${esc(x.label || '')}" placeholder="Opis, np. display kartonowy z nadrukiem"><div class="pin"><input data-ofx="price" inputmode="decimal" value="${x.price === null || x.price === undefined ? '' : ofPriceStr(x.price)}" placeholder="0,00"><span>zł</span></div><input data-ofx="per" list="of-per" value="${esc(x.per || '')}" placeholder="za co, np. za szt."><button class="icon-btn del" data-ofb="xrm" title="Usuń koszt">✕</button></div>`).join('')}</div><datalist id="of-per">${OF_PER.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}
    <button class="btn ghost" data-ofb="xadd">＋ Dodaj koszt</button>`;
}
/** dodatkowa strona PDF: projekt NG na siatce + wizualizacje 3D (dołączane z zakładki „Wizualizacja 3D”) */
function ofVizHtml(d) {
  const z = d.viz; const pl = d.plate || {};
  return `<div class="sec-h"><h3>Matryca do druku</h3><span class="m">· koszt jednorazowy, wyróżniony dużą czcionką w PDF (przy projekcie)</span></div>
    <div class="row3"><label class="f">Koszt matrycy netto (zł)<input inputmode="decimal" data-ofd="platePrice" value="${pl.price ?? ''}" placeholder="np. 850"></label>
      <label class="f">Opis (opcjonalnie)<input data-ofd="plateLabel" value="${esc(pl.label || '')}" placeholder="np. matryca fleksograficzna, 1 kolor"></label></div>
    <div class="sec-h"><h3>Wizualizacje 3D i projekt NG</h3><span class="m">· dodatkowe strony na końcu PDF (np. karton biały i brązowy)</span></div>
    ${(d.variants || []).map((v, i) => `<div class="of-var" data-ofvar="${i}"><label class="f">Wizualizacja ${i + 1} – podpis<input data-ofvv="title" value="${esc(v.title || '')}" placeholder="np. karton biało-brązowy"></label>
      <div class="of-viz">${(v.shots || []).map((s) => `<figure><img src="/api/offers/images/${s.id}" alt=""><figcaption>${esc(s.label)}</figcaption></figure>`).join('')}${v.netId ? `<figure class="net"><img src="/api/offers/images/${v.netId}" alt=""><figcaption>Projekt${v.ng ? ` ${esc(v.ng)}` : ''}</figcaption></figure>` : ''}</div>
      <button class="btn ghost sm" data-ofb="vizdel">✕ Usuń tę wizualizację</button></div>`).join('')}
    <p class="m small">${(d.variants || []).length ? 'Kolejną (np. na brązowym kartonie) dodasz tak samo: ' : ''}w zakładce „Wizualizacja 3D” wczytaj PDF z NG, wybierz tekturę i kliknij „📎 Strona do oferty”.</p>`;
}
const ofVariantsOf = (d) => (Array.isArray(d.variants) ? d.variants : d.viz ? [d.viz] : []).map((v) => ({ title: '', shots: [], netId: null, ng: '', ...v }));
function ofRowUpdate(i) {
  const tr = document.querySelector(`#of-sel tr[data-ofi="${i}"]`); if (!tr) return;
  const it = S.of.draft.items[i];
  const val = tr.querySelector('td.r b'); if (val) val.textContent = it.qty && it.price !== null ? zl2(ofVal(it)) : '–';
  const pr = S.of.products.find((x) => x.name === it.name);
  const ct = tr.querySelector('td.ctn'); if (ct) ct.innerHTML = ofCartonHtml(it, pr);
  const cv = tr.querySelector('.ofconv'); if (cv) cv.textContent = ofConvHtml(it, pr);
  const d = S.of.draft; const sum = document.querySelector('.of-sum');
  if (sum) { const t = ofTotal(d); const s = S.of.settings; sum.innerHTML = `<span>Razem netto <b>${zl2(t)}</b></span><span>VAT ${s.vat}% <b>${zl2(t * s.vat / 100)}</b></span><span class="tt">Do zapłaty (brutto) <b>${zl2(t * (1 + s.vat / 100))}</b></span>`; }
}
function ofPayload(d, kind) {
  return {
    kind, sim: !!d.sim, clientId: Number(d.clientId) || null, clientName: Number(d.clientId) || d.anon ? '' : String(d.clientName || '').trim(), anon: !!d.anon && !Number(d.clientId), validUntil: d.validUntil, withQty: !!d.withQty, priceMode: d.priceMode, showUnitPrice: d.showUnitPrice, showHero: d.showHero,
    heroTitle: d.heroTitle, heroText: d.heroText, variants: (d.variants || []).map((v) => ({ title: v.title, netId: v.netId, shots: v.shots, ng: v.ng })), plate: d.plate || null, extras: (d.extras || []).filter((x) => String(x.label || '').trim() || (x.price !== null && x.price !== undefined)),
    blocks: d.blocks.map((b) => ({ title: b.title, body: b.body, imageId: b.imageId, style: b.style })),
  };
}
async function ofSaveTemplates(blocks) {
  // okna oznaczone „zapamiętaj” → szablon (nowy albo aktualizacja)
  for (const b of blocks) {
    if (!b.keep) continue;
    if (b.templateId) await api(`/api/offers/blocks/${b.templateId}`, { method: 'PATCH', body: { title: b.title, body: b.body, imageId: b.imageId, style: b.style, sticky: true } }).catch(() => {});
    else if (b.title || b.body) b.templateId = (await api('/api/offers/blocks', { method: 'POST', body: { title: b.title, body: b.body, imageId: b.imageId, style: b.style, sticky: true } })).id;
  }
}
/** pobranie PDF/Excela: najpierw sprawdzamy odpowiedź serwera – przy błędzie komunikat w CRM zamiast pliku „pdf.json” */
async function ofDownload(url) {
  let r;
  try { r = await fetch(url, { credentials: 'same-origin' }); } catch { return toast('Brak połączenia z serwerem – spróbuj ponownie za chwilę', true); }
  if (!r.ok) { let m = `Błąd serwera (${r.status})`; try { m = (await r.json()).error || m; } catch { /* nie JSON */ } return toast(`Nie udało się utworzyć pliku: ${m}`, true); }
  const blob = await r.blob(); const name = decodeURIComponent((r.headers.get('Content-Disposition') || '').match(/filename="?([^";]+)"?/)?.[1] || (url.endsWith('xlsx') ? 'oferta.xlsx' : 'oferta.pdf'));
  const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
}
/** kontrola przed pobraniem: bez uwag nic się nie pokazuje; uwagi raz zaakceptowane nie wracają przy tej samej ofercie.
    Zwraca true = pobieraj. Gdy sprawdzenie się nie uda, nie blokujemy pracy. */
const ofOkKey = (iss) => iss.map((x) => x.text).join('|');
const ofOkRead = () => { try { return JSON.parse(localStorage.getItem('of_ok') || '{}') || {}; } catch { return {}; } };
function ofOkSave(id, key) { try { const m = ofOkRead(); delete m[id]; m[id] = key; localStorage.setItem('of_ok', JSON.stringify(Object.fromEntries(Object.entries(m).slice(-60)))); } catch { /* pamięć przeglądarki niedostępna */ } }
async function ofCheck({ id = null, body = null }) {
  let r; try { r = body ? await api('/api/offers/check', { method: 'POST', body: { ...body, id } }) : await api(`/api/offers/${id}/check`); } catch { return { go: true, key: '' }; }
  const iss = r.issues || []; const key = ofOkKey(iss);
  if (!iss.length || (id && ofOkRead()[id] === key)) return { go: true, key: '' };
  const go = await new Promise((resolve) => {
    const m = modal('Zanim wyślesz tę ofertę', `<ul class="of-chk">${iss.map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul><p class="m small">Nic nie zostało zmienione. To tylko podpowiedź – decyzja należy do Ciebie.</p>`, { submit: 'Pobierz mimo to', cancel: 'Popraw', onSubmit: () => resolve(true) });
    m.form.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => resolve(false)));
    m.form.closest('.modal-bg').addEventListener('mousedown', (e) => { if (e.target.classList.contains('modal-bg')) resolve(false); });
  });
  if (go && id) ofOkSave(id, key);
  return { go, key };
}
/** pobranie z listy ofert: „Popraw” otwiera ofertę do edycji (autor / administrator) */
async function ofListDownload(url, tr) {
  const id = Number(url.match(/offers\/(\d+)\//)[1]); const c = await ofCheck({ id });
  if (!c.go) { if (tr?.classList.contains('of-row-ed')) await ofOpen(id, false); return; }
  toast('Tworzę plik…'); return ofDownload(url);
}
async function ofGenerate(what) {
  const d = S.of.draft;
  if (d.sim && !String(d.clientName || '').trim()) d.clientName = 'Klient testowy';
  if (!d.anon && !d.clientId && !String(d.clientName || '').trim()) throw new Error('Wybierz klienta z listy albo wpisz jego nazwę ręcznie');
  if (!d.items.length) throw new Error('Dodaj produkty do oferty');
  const noName = d.items.find((i) => !String(i.name || '').trim()); if (noName) throw new Error('Wpisz nazwę własnego produktu');
  const noPrice = d.items.filter((i) => i.price === null || i.price === undefined);
  if (noPrice.length) throw new Error(`Wpisz cenę przy: ${noPrice.slice(0, 3).map((i) => i.name).join(', ')}${noPrice.length > 3 ? '…' : ''}`);
  const body = { ...ofPayload(d, 'products'), items: d.items.map((i) => ({ name: i.name, price: i.price, unit: i.unit, pack: i.pack || null, custom: i.custom || undefined, base: i.custom ? i.base : undefined, size: i.custom ? i.size || '' : undefined, carton: i.carton || null, qty: d.withQty ? i.qty : null })) };
  const chk = what === 'pdf' || what === 'xlsx' ? await ofCheck({ id: d.id, body }) : { go: true, key: '' };
  if (!chk.go) return;
  await ofSaveTemplates(d.blocks);
  const o = d.id ? await api(`/api/offers/${d.id}`, { method: 'PUT', body }) : await api('/api/offers', { method: 'POST', body });
  d.id = o.id; S.of.blocks = null; if (chk.key) ofOkSave(o.id, chk.key);
  if (what === 'pdf') { toast(`Tworzę PDF ${o.number}…`); ofDownload(`/api/offers/${o.id}/pdf`); }
  else if (what === 'xlsx') { toast(`Tworzę Excel ${o.number}…`); ofDownload(`/api/offers/${o.id}/xlsx`); }
  else toast(`Zapisano ofertę ${o.number}`);
  S.of.blocks = await api('/api/offers/blocks');
  ofDrawSel();
}

/* ---------- Oferta z cennika Excel ---------- */
function ofImport(body) {
  const im = S.of.imp;
  if (!im) {
    body.innerHTML = `<div class="card glass pad of-imp-start">
      <h3>Oferta z gotowego cennika</h3>
      <p class="muted">Wczytaj plik Excel z cennikiem (kolumny: <b>Nazwa</b>, <b>Cena</b>, opcjonalnie <b>Waluta</b>). CRM pogrupuje produkty, policzy cenę za sztukę i przygotuje ofertę w naszym layoucie – jako <b>Excel</b> (klient może dalej liczyć i filtrować) albo jako <b>PDF</b>.</p>
      <label class="drop">📊 Wybierz plik .xlsx z cennikiem <input type="file" accept=".xlsx" data-ofimpfile></label></div>`;
    return;
  }
  const keep = im.items.filter((x) => x.keep);
  const groups = []; im.items.forEach((x, i) => { const g = x.category || 'Inne'; let G = groups.find((y) => y.name === g); if (!G) { G = { name: g, rows: [] }; groups.push(G); } G.rows.push(i); });
  body.innerHTML = `<div class="imp2">
    <div class="box glass">
      <div class="drop2"><span style="font-size:26px">📊</span><div><b>${esc(im.fileName)}</b><br><span class="ok">✔ ${im.items.length} pozycji</span>${im.items.some((x) => x.skip) ? ` <span class="m">· pominięte (bez ceny lub 0,01 zł): ${im.items.filter((x) => x.skip).length}</span>` : ''}</div><span class="spacer"></span><button class="btn sm" data-ofb="impreset">Inny plik</button></div>
      <div class="sec-h"><h3>Podgląd (${keep.length} w ofercie)</h3><span class="spacer"></span>
        <label class="f inl">Cena w pliku<select data-ofi2="priceMode">${optList([['op', 'za opakowanie'], ['szt', 'za sztukę']], im.priceMode)}</select></label></div>
      <div class="tbl-wrap imp-scroll"><table class="it"><thead><tr><th style="width:26px"></th><th>Produkt</th><th>Opakowanie</th><th class="r">Cena / ${im.priceMode === 'szt' ? 'szt.' : 'op.'}</th><th class="r">Cena / szt.</th></tr></thead><tbody>
        ${groups.map((g) => `<tr class="g"><td><input type="checkbox" data-ofgrp="${esc(g.name)}" ${g.rows.every((i) => im.items[i].keep) ? 'checked' : ''}></td><td colspan="4">${esc(g.name)} · ${g.rows.length}</td></tr>
          ${g.rows.map((i) => { const x = im.items[i]; return `<tr data-impi="${i}" class="${x.keep ? '' : 'off'}"><td><input type="checkbox" data-impk ${x.keep ? 'checked' : ''}></td><td>${esc(x.name)}${x.size ? ` <small class="m">${esc(x.size)}</small>` : ''}</td>
            <td><span class="pin packin"><input data-impv="pack" inputmode="numeric" value="${x.pack || ''}"><span>szt</span></span></td>
            <td class="r"><span class="pin pin-r"><input data-impv="price" inputmode="decimal" value="${x.price === null ? '' : String(x.price).replace('.', ',')}"><span>zł</span></span></td>
            <td class="r m" data-impunit>${im.priceMode === 'szt' ? zl2(x.price) : x.pack && x.price !== null ? zl2(x.price / x.pack, 3) : '–'}</td></tr>`; }).join('')}`).join('')}
      </tbody></table></div>
      <p class="m small">Kartony na pizzę od 40 cm mają domyślnie 50 szt. w opakowaniu – możesz to zmienić przy każdej pozycji. Odznacz pozycje, których klient ma nie zobaczyć.</p>
    </div>
    <div class="box glass">
      <h3>Oferta</h3>
      <label class="f">Klient${clientPickHtml('data-ofi2="clientId"', 'data-ofi2="clientName"', im.clientId, im.clientName, !!im.anon)}</label>
      <label class="f">Tytuł nagłówka ({klient} = nazwa klienta)<textarea data-ofi2="heroTitle" rows="2">${esc(im.heroTitle ?? S.of.settings.pricelistTitle)}</textarea></label>
      <label class="f">Tekst nagłówka<textarea data-ofi2="heroText" rows="2">${esc(im.heroText ?? S.of.settings.pricelistText)}</textarea></label>
      <label class="f">Ważna do<input type="date" data-ofi2="validUntil" value="${esc(im.validUntil)}"></label>
      <label class="chk"><input type="checkbox" data-ofi2="showUnitPrice" ${im.showUnitPrice !== false ? 'checked' : ''}> pokaż kolumnę „cena za sztukę”</label>
      <label class="chk"><input type="checkbox" data-ofi2="showHero" ${im.showHero !== false ? 'checked' : ''}> nagłówek ze zdjęciem kartonów</label>
      <h3 class="mt">Treści dodatkowe</h3>
      <div id="of-blocks">${ofBlocksHtml(im.blocks, 'imp')}</div>
      <button class="btn ghost sm" data-ofb="addblock">＋ Dodaj okno treści</button>
      <div class="genbig">
        <button class="btn pri" data-ofimpgen="xlsx">📊 Generuj ofertę – Excel (nasz layout)</button>
        <p class="onote">Plik .xlsx z logo, kolorami Polkrys i zdjęciem – ceny zostają liczbami, działają filtry.</p>
        <button class="btn pri orange" data-ofimpgen="pdf">📄 Generuj ofertę – PDF</button>
        <p class="onote">Gotowy dokument do wysłania, w tym samym layoucie co pozostałe oferty.</p>
      </div>
    </div></div>`;
}
async function ofImpGenerate(what) {
  const im = S.of.imp;
  if (!im.anon && !im.clientId && !String(im.clientName || '').trim()) throw new Error('Wybierz klienta z listy albo wpisz jego nazwę ręcznie');
  const items = im.items.filter((x) => x.keep && x.price !== null);
  if (!items.length) throw new Error('Brak pozycji z ceną');
  const body = { ...ofPayload(im, 'pricelist'), items: items.map((x) => ({ name: x.name, price: x.price, unit: im.priceMode === 'szt' ? 'szt' : 'op', pack: x.pack, currency: x.currency || 'PLN' })) };
  const chk = await ofCheck({ id: im.id, body }); if (!chk.go) return;
  const o = im.id ? await api(`/api/offers/${im.id}`, { method: 'PUT', body }) : await api('/api/offers', { method: 'POST', body });
  im.id = o.id; if (chk.key) ofOkSave(o.id, chk.key);
  toast(`Tworzę ${what === 'pdf' ? 'PDF' : 'Excel'} – ${o.number}…`);
  ofDownload(`/api/offers/${o.id}/${what}`);
}

/* ---------- Treści i ustawienia ---------- */
/** administrator: imię i nazwisko, telefon i e-mail każdej osoby – pokazywane w ofercie (opiekun klienta i Obsługa BOK) */
async function ofContactsFill() {
  const host = document.getElementById('of-contacts'); if (!host) return;
  const us = (await api('/api/users')).filter((u) => u.status !== 'pending' && u.status !== 'disabled');
  const s = S.of.settings;
  host.innerHTML = `<h3 style="margin-top:14px">Dane kontaktowe w ofertach</h3><p class="m small">Opiekun klienta i „Obsługa BOK” w PDF i Excelu – imię i nazwisko, telefon i e-mail. Osobę z BOK przypisujesz klientowi w jego karcie.</p>
    <div class="tbl-wrap"><table class="t of-ct"><thead><tr><th>Imię i nazwisko</th><th>Telefon</th><th>E-mail</th></tr></thead><tbody>
    ${us.map((u) => `<tr data-ofct="${u.id}"><td><input data-ofctf="name" value="${esc(u.name)}"></td><td><input data-ofctf="phone" value="${esc(s.contactPhone?.[u.id] || '')}" placeholder="+48 …"></td><td><input data-ofctf="email" value="${esc(s.contactEmail?.[u.id] || '')}" placeholder="${esc(u.email || 'imie@polkrys.pl')}"></td></tr>`).join('')}
    </tbody></table></div><p class="m small">Zapisujesz przyciskiem „Zapisz ustawienia” na dole.</p>`;
}
async function ofSettings(body) {
  const s = S.of.settings; const chkOn = (await api('/api/offers/check-pref')).on;
  body.innerHTML = `<div class="of-set">
    <div class="card glass pad">
      <h3>Nagłówek, stopka i dane firmy</h3>
      <p class="muted">Wypełniasz raz – te treści pojawiają się w każdej ofercie (PDF i Excel). W tekstach możesz użyć <b>{klient}</b> – wstawi się nazwa klienta, a w cenniku <b>{pozycje}</b> – liczba pozycji.</p>
      <div class="grid2">
        <label class="f">Tytuł – oferta z produktów<textarea data-ofs2="heroTitle" rows="2">${esc(s.heroTitle)}</textarea></label>
        <label class="f">Tytuł – oferta z cennika<textarea data-ofs2="pricelistTitle" rows="2">${esc(s.pricelistTitle)}</textarea></label>
        <label class="f">Tekst – oferta z produktów<textarea data-ofs2="heroText" rows="3">${esc(s.heroText)}</textarea></label>
        <label class="f">Tekst – oferta z cennika<textarea data-ofs2="pricelistText" rows="3">${esc(s.pricelistText)}</textarea></label>
        <label class="f">Znaczki w nagłówku (każdy w nowej linii, max 5)<textarea data-ofs2="badges" rows="3">${esc((s.badges || []).join('\n'))}</textarea></label>
        <div><label class="f">Podpis pod ofertą (pod nim dopisuje się imię i nazwisko autora oferty)<textarea data-ofs2="signText" rows="3">${esc(s.signText)}</textarea></label>
          <label class="chk"><input type="checkbox" data-ofs2c="showSign" ${s.showSign !== false ? 'checked' : ''}> pokazuj podpis w ofercie (odznacz, żeby go usunąć z PDF)</label></div>
        <label class="f">Miejscowość (przy dacie)<input data-ofs2="city" value="${esc(s.city)}"></label>
        <label class="f">Domyślna ważność oferty (dni)<input type="number" min="1" max="365" data-ofs2="validDays" value="${esc(s.validDays)}"></label>
        <label class="f">Stopka – nazwa firmy<input data-ofs2="companyName" value="${esc(s.companyName)}"></label>
        <label class="f">Stopka – opis<input data-ofs2="companyLine" value="${esc(s.companyLine)}"></label>
        <label class="f">Stopka – dane (adres, NIP, telefon, www)<textarea data-ofs2="companyDetails" rows="2">${esc(s.companyDetails)}</textarea></label>
        <label class="f">Stopka – uwaga o cenach<input data-ofs2="footerNote" value="${esc(s.footerNote)}"></label>
        ${S.me.isAdmin ? '' : `<label class="f">Mój telefon w ofertach<input data-ofs2="myPhone" value="${esc(s.contactPhone?.[S.me.id] || '')}" placeholder="+48 …"></label>
        <label class="f">Mój e-mail w ofertach<input data-ofs2="myEmail" value="${esc(s.contactEmail?.[S.me.id] || '')}" placeholder="imie@polkrys.pl"></label>`}
      </div>
      ${S.me.isAdmin ? '<div id="of-contacts"></div>' : ''}
      <div class="hero-pick"><div><b>Zdjęcie w nagłówku</b><p class="m small">Najlepiej zdjęcie produktów na białym tle – w ofercie „wtopi się” w błękitne tło.</p>
        <label class="btn sm">📷 Zmień zdjęcie<input type="file" accept="image/*" data-ofhero hidden></label>${s.heroImageId ? '<button class="btn sm ghost" data-ofb="herodef">↺ Domyślne (kartony)</button>' : ''}</div>
        <img src="${s.heroImageId ? `/api/offers/images/${s.heroImageId}` : '/brand/offer-hero.png'}" alt=""></div>
      <div class="btn-row end"><button class="btn pri" data-ofb="saveset">Zapisz ustawienia</button></div>
    </div>
    <div class="card glass pad">
      <h3>Sprawdzanie oferty przed pobraniem</h3>
      <label class="chk"><input type="checkbox" id="of-chk-on" ${chkOn ? 'checked' : ''}> pokaż uwagę, gdy coś wygląda na pomyłkę (cena, nadruk, koszty wewnętrzne, termin)</label>
      <p class="m small">Ustawienie tylko dla Ciebie, zapisuje się od razu. Gdy oferta jest w porządku, nic się nie pokazuje.</p>
    </div>
    <div class="card glass pad">
      <h3>Stałe okna treści dodatkowej</h3>
      <p class="muted">Okna z zaznaczonym „dodawaj do każdej nowej oferty” pojawiają się automatycznie w nowych ofertach (można je tam zmienić lub usunąć).</p>
      <div id="of-blocks">${ofBlocksHtml(S.of.blocks, 'tpl')}</div>
      <div class="btn-row"><button class="btn ghost" data-ofb="addblock">＋ Dodaj okno</button><span class="spacer"></span><button class="btn pri" data-ofb="savetpl">Zapisz okna</button></div>
    </div>
    <div class="card glass pad">
      <h3>Lista produktów (${S.of.products.length})</h3>
      <p class="muted">Lista do wybierania w nowej ofercie. Możesz ją zaktualizować z pliku Excel – pierwsza kolumna to nazwa produktu.</p>
      <div class="btn-row"><label class="btn sm">⇪ Dodaj produkty z Excela<input type="file" accept=".xlsx" data-ofcat="add" hidden></label><label class="btn sm" title="Podmienia tylko kategorię z pliku (np. samą tekturę litą) – reszta katalogu zostaje">⇪ Aktualizuj kategorię z pliku<input type="file" accept=".xlsx" data-ofcat="category" hidden></label><label class="btn sm">⇪ Zastąp całą listę plikiem Excel<input type="file" accept=".xlsx" data-ofcat="replace" hidden></label></div>
      <p class="m small">Plik: pierwsza kolumna = nazwa produktu (jak w Lita_CRM.xlsx). Kategoria, grupa, rozmiar i karton (np. „10xA100” = 10 op. po 100 szt.) odczytują się z nazwy. „Aktualizuj kategorię” podmienia tylko kategorie obecne w pliku (np. Tektura lita), reszta katalogu zostaje.</p>
    </div></div>`;
  document.getElementById('of-chk-on').addEventListener('change', async (e) => {
    try { await api('/api/offers/check-pref', { method: 'PUT', body: { on: e.target.checked } }); toast(e.target.checked ? 'Sprawdzanie ofert włączone' : 'Sprawdzanie ofert wyłączone'); } catch (er) { e.target.checked = !e.target.checked; toast(er.message, true); }
  });
  if (S.me.isAdmin) ofContactsFill();
}

/* ---------- Zdarzenia ---------- */
const ofBlocksOf = (scope) => (scope === 'draft' ? S.of.draft.blocks : scope === 'imp' ? S.of.imp.blocks : S.of.blocks);
function ofRedrawBlocks(scope) { const h = document.getElementById('of-blocks'); if (h) h.innerHTML = ofBlocksHtml(ofBlocksOf(scope), scope); }
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view')) return;
  const tab = e.target.closest('[data-oft]');
  try {
    if (tab) { S.of.tab = tab.dataset.oft; return renderView(); }
    const pe = e.target.closest('[data-ofpe]'); if (pe) { e.preventDefault(); return ofProductDialog(S.of.products.find((x) => x.id === Number(pe.dataset.ofpe))); }
    const pdel = e.target.closest('[data-ofpdel]');
    if (pdel) {
      e.preventDefault(); const p = S.of.products.find((x) => x.id === Number(pdel.dataset.ofpdel));
      if (!p || !(await confirmDialog(`Usunąć z katalogu „${p.name}”? Zapisane oferty z tym produktem zostaną bez zmian.`))) return;
      await api(`/api/offers/products/${p.id}`, { method: 'DELETE' }); S.of.products = S.of.products.filter((x) => x.id !== p.id); S.of.pick.delete(p.id);
      toast('Usunięto produkt z katalogu'); ofDrawTree(); return ofDrawProducts();
    }
    const ofa = e.target.closest('[data-ofa]');
    if (ofa) {
      const id = Number(ofa.closest('[data-ofid]').dataset.ofid);
      if (ofa.dataset.ofa === 'edit') return ofOpen(id, false);
      if (ofa.dataset.ofa === 'copy') return ofOpen(id, true);
      if (ofa.dataset.ofa === 'del') { if (!(await confirmDialog('Usunąć tę ofertę?'))) return; await api(`/api/offers/${id}`, { method: 'DELETE' }); toast('Usunięto ofertę'); return renderView(); }
    }
    const tn = e.target.closest('[data-oft-node]');
    if (tn) { // drzewko: klik = wybór gałęzi i rozwinięcie/zwinięcie
      const k = tn.dataset.oftNode.split('|'); const f = S.of.flt; const open = S.of.open || (S.of.open = new Set()); const key = k.slice(0, 2).join('|');
      const same = f.main === k[0] && f.group === (k[1] || '') && f.sub === (k[2] || '');
      Object.assign(f, { main: k[0], group: k[1] || '', sub: k[2] || '', size: '', q: '' }); const qi = document.querySelector('[data-off="q"]'); if (qi) qi.value = '';
      if (k.length < 3) { if (same && open.has(key)) open.delete(key); else open.add(key); }
      ofDrawTree(); return ofDrawProducts();
    }
    const cr = e.target.closest('[data-ofcrumb]');
    if (cr) { // cofanie w drzewku
      const k = cr.dataset.ofcrumb ? cr.dataset.ofcrumb.split('|') : []; const f = S.of.flt; const open = S.of.open || (S.of.open = new Set());
      Object.assign(f, { main: k[0] || '', group: k[1] || '', sub: k[2] || '', size: '', q: '' }); const qi = document.querySelector('[data-off="q"]'); if (qi) qi.value = '';
      if (!k.length) open.clear(); else { open.add(k[0]); if (k[1]) open.add(`${k[0]}|${k[1]}`); }
      ofDrawTree(); return ofDrawProducts();
    }
    const sz = e.target.closest('[data-ofsz]'); if (sz) { S.of.flt.size = sz.dataset.ofsz; ofDrawTree(); return ofDrawProducts(); }
    const u = e.target.closest('[data-ofu]');
    if (u) {
      const i = Number(u.closest('[data-ofi]').dataset.ofi); const it = S.of.draft.items[i];
      ofSetUnit(it, u.dataset.ofu, null);
      return ofDrawSel();
    }
    const bk = e.target.closest('[data-ofbulk]');
    if (bk) {
      if (!S.of.checked.size) return toast('Zaznacz produkty w tabeli (pole po lewej)', true);
      S.of.checked.forEach((i) => { const it = S.of.draft.items[i]; if (!it) return; if (bk.dataset.ofbulk === 'szt' || bk.dataset.ofbulk === 'k') ofSetUnit(it, bk.dataset.ofbulk, null); else ofSetUnit(it, 'op', Number(bk.dataset.ofbulk)); });
      return ofDrawSel();
    }
    const bs = e.target.closest('[data-ofbs]');
    if (bs) { const el = bs.closest('[data-ofbl]'); ofBlocksOf(el.dataset.scope)[Number(el.dataset.ofbl)].style = bs.dataset.ofbs; return ofRedrawBlocks(el.dataset.scope); }
    const bm = e.target.closest('[data-ofbm]');
    if (bm) {
      const el = bm.closest('[data-ofbl]'); const arr = ofBlocksOf(el.dataset.scope); const i = Number(el.dataset.ofbl);
      if (bm.dataset.ofbm === 'rm') {
        if (el.dataset.scope === 'tpl' && arr[i].id) { if (!(await confirmDialog('Usunąć to stałe okno treści?'))) return; await api(`/api/offers/blocks/${arr[i].id}`, { method: 'DELETE' }); }
        arr.splice(i, 1);
      } else { const j = i + Number(bm.dataset.ofbm); [arr[i], arr[j]] = [arr[j], arr[i]]; }
      return ofRedrawBlocks(el.dataset.scope);
    }
    if (e.target.closest('[data-ofbimgrm]')) { e.preventDefault(); const el = e.target.closest('[data-ofbl]'); ofBlocksOf(el.dataset.scope)[Number(el.dataset.ofbl)].imageId = null; return ofRedrawBlocks(el.dataset.scope); }
    const gen = e.target.closest('[data-ofgen]'); if (gen) return await ofGenerate(gen.dataset.ofgen);
    const ig = e.target.closest('[data-ofimpgen]'); if (ig) return await ofImpGenerate(ig.dataset.ofimpgen);
    const b = e.target.closest('[data-ofb]'); if (!b) return;
    switch (b.dataset.ofb) {
      case 'pickall': ofFiltered().slice(0, 300).forEach((p) => S.of.pick.add(p.id)); return ofDrawProducts();
      case 'pickclear': S.of.pick.clear(); return ofDrawProducts();
      case 'add': {
        if (!S.of.pick.size) return toast('Zaznacz produkty na liście', true);
        const have = new Set(S.of.draft.items.map((i) => i.name));
        S.of.products.filter((p) => S.of.pick.has(p.id) && !have.has(p.name)).forEach((p) => S.of.draft.items.push({ name: p.name, price: null, qty: null, ...defaultUnit(p) }));
        S.of.pick.clear(); ofDrawProducts(); return ofDrawSel();
      }
      case 'custom': return ofCustomDialog();
      case 'xadd': (S.of.draft.extras || (S.of.draft.extras = [])).push({ label: '', price: null, per: 'jednorazowo' }); ofDrawSel(); return document.querySelector('.of-xr:last-child [data-ofx=label]')?.focus();
      case 'xrm': S.of.draft.extras.splice(Number(b.closest('[data-ofxi]').dataset.ofxi), 1); return ofDrawSel();
      case 'newprod': return ofProductDialog(null);
      case 'rm': { const i = Number(b.closest('[data-ofi]').dataset.ofi); S.of.draft.items.splice(i, 1); S.of.checked.clear(); ofDrawProducts(); return ofDrawSel(); }
      case 'vizdel': S.of.draft.variants.splice(Number(e.target.closest('[data-ofvar]').dataset.ofvar), 1); return ofDrawSel();
      case 'newdraft': S.of.draft = S.of[S.of.draft.sim ? 'sdraft' : 'ndraft'] = newDraft(!!S.of.draft.sim); S.of.checked.clear(); return renderView();
      case 'addblock': { const sc = document.querySelector('#of-blocks')?.closest('.of-set') ? 'tpl' : S.of.tab === 'import' ? 'imp' : 'draft'; ofBlocksOf(sc).push({ title: '', body: '', imageId: null, style: 'info', sticky: true }); return ofRedrawBlocks(sc); }
      case 'impreset': S.of.imp = null; return renderView();
      case 'herodef': await api('/api/offers/settings', { method: 'PUT', body: { heroImageId: null } }); toast('Przywrócono zdjęcie kartonów'); return renderView();
      case 'saveset': {
        const contacts = {}; document.querySelectorAll('[data-ofct]').forEach((tr) => { contacts[tr.dataset.ofct] = { phone: tr.querySelector('[data-ofctf=phone]').value.trim(), email: tr.querySelector('[data-ofctf=email]').value.trim() }; });
        for (const tr of document.querySelectorAll('[data-ofct]')) { const n = tr.querySelector('[data-ofctf=name]'); if (n.value.trim() && n.value.trim() !== n.defaultValue) await api(`/api/users/${tr.dataset.ofct}`, { method: 'PATCH', body: { name: n.value.trim() } }); }
        const val = (k) => document.querySelector(`[data-ofs2="${k}"]`)?.value ?? '';
        const out = {}; ['heroTitle', 'pricelistTitle', 'heroText', 'pricelistText', 'signText', 'city', 'companyName', 'companyLine', 'companyDetails', 'footerNote', 'myPhone', 'myEmail'].forEach((k) => { out[k] = val(k); });
        out.badges = val('badges').split('\n').map((x) => x.trim()).filter(Boolean); out.validDays = Number(val('validDays')) || 14; out.showSign = !!document.querySelector('[data-ofs2c="showSign"]')?.checked;
        if (Object.keys(contacts).length) out.contacts = contacts;
        S.of.settings = await api('/api/offers/settings', { method: 'PUT', body: out }); toast('Zapisano – będzie używane w każdej ofercie'); return;
      }
      case 'savetpl': {
        for (const [i, bl] of S.of.blocks.entries()) {
          const payload = { title: bl.title, body: bl.body, imageId: bl.imageId, style: bl.style, sticky: !!bl.sticky, position: i };
          if (bl.id) await api(`/api/offers/blocks/${bl.id}`, { method: 'PATCH', body: payload }); else if (bl.title || bl.body) bl.id = (await api('/api/offers/blocks', { method: 'POST', body: payload })).id;
        }
        toast('Zapisano okna treści'); S.of.draft = null; return renderView();
      }
      default:
    }
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('input', (e) => {
  if (!e.target.closest?.('#view')) return;
  const t = e.target;
  if (t.matches('[data-off="q"]')) { S.of.flt.q = t.value; ofDrawTree(); return ofDrawProducts(); }
  const ofv = t.dataset.ofv;
  if (ofv) { const i = Number(t.closest('[data-ofi]').dataset.ofi); const it = S.of.draft.items[i];
    if (ofv === 'pack') { const np = parseInt(t.value, 10) || null; const old = it.pack; it.pack = np; if (it.unit === 'op' && it.price !== null && it.price !== undefined && old && np && old !== np) { it.price = ofRound(it.price / old * np); const pi = t.closest('tr').querySelector('[data-ofv="price"]'); if (pi) pi.value = ofPriceStr(it.price); } return ofRowUpdate(i); }
    it[ofv] = ofv === 'carton' ? (parseInt(t.value, 10) || null) : numIn(t.value); return ofRowUpdate(i); }
  if (t.dataset.ofx) { const x = S.of.draft.extras[Number(t.closest('[data-ofxi]').dataset.ofxi)]; x[t.dataset.ofx] = t.dataset.ofx === 'price' ? numIn(t.value) : t.value; return; }
  if (t.dataset.ofcn) {
    const it = S.of.draft.items[Number(t.closest('[data-ofi]').dataset.ofi)];
    if (!it.custom) { // produkt z katalogu po zmianie nazwy / opisu staje się własną pozycją (zapamiętujemy, na czym bazuje)
      const p = S.of.products.find((x) => x.name === it.name) || {}; it.custom = true; it.base = it.name; it.size = p.descBase || '';
      if (!it.pack) it.pack = p.defaultPack || p.pack || null; if (it.carton === undefined) it.carton = p.carton || null;
    }
    it[t.dataset.ofcn] = t.value; return;
  }
  const bv = t.dataset.ofbv;
  if (bv) { const el = t.closest('[data-ofbl]'); ofBlocksOf(el.dataset.scope)[Number(el.dataset.ofbl)][bv] = t.value; return; }
  if (t.dataset.ofd === 'heroTitle' || t.dataset.ofd === 'heroText' || t.dataset.ofd === 'clientName') { S.of.draft[t.dataset.ofd] = t.value; return; }
  if (t.dataset.ofvv) { const v = S.of.draft.variants[Number(t.closest('[data-ofvar]').dataset.ofvar)]; v[t.dataset.ofvv] = t.value; return; }
  if (t.dataset.ofd === 'platePrice' || t.dataset.ofd === 'plateLabel') { const p = S.of.draft.plate || (S.of.draft.plate = { price: null, label: '' }); if (t.dataset.ofd === 'platePrice') p.price = numIn(t.value); else p.label = t.value; return; }
  if (t.dataset.ofi2 === 'clientName') { S.of.imp.clientName = t.value; return; }
  if (t.dataset.ofi2 === 'heroTitle' || t.dataset.ofi2 === 'heroText') { S.of.imp[t.dataset.ofi2] = t.value; return; }
  const iv = t.dataset.impv;
  if (iv) {
    const tr = t.closest('[data-impi]'); const x = S.of.imp.items[Number(tr.dataset.impi)];
    x[iv] = iv === 'pack' ? (parseInt(t.value, 10) || null) : numIn(t.value);
    tr.querySelector('[data-impunit]').textContent = S.of.imp.priceMode === 'szt' ? zl2(x.price) : x.pack && x.price !== null ? zl2(x.price / x.pack, 3) : '–';
  }
});
document.addEventListener('change', async (e) => {
  if (!e.target.closest?.('#view')) return;
  const t = e.target;
  try {
    const pk = t.dataset.ofpick; if (pk) { t.checked ? S.of.pick.add(Number(pk)) : S.of.pick.delete(Number(pk)); t.closest('.pr').classList.toggle('on', t.checked); document.querySelectorAll('.of-pickn').forEach((n) => { n.textContent = S.of.pick.size; }); return; }
    if (t.matches('[data-ofchk]')) { const i = Number(t.closest('[data-ofi]').dataset.ofi); t.checked ? S.of.checked.add(i) : S.of.checked.delete(i); const b = document.querySelector('.bulk'); if (b) b.firstChild.textContent = `Zaznaczonym (${S.of.checked.size}): `; return; }
    if (t.matches('[data-ofchkall]')) { S.of.checked.clear(); if (t.checked) S.of.draft.items.forEach((_, i) => S.of.checked.add(i)); return ofDrawSel(); }
    const od = t.dataset.ofd;
    if (od === 'withQty') { S.of.draft.withQty = t.checked; return ofDrawSel(); }
    if (od === 'clientId') { const d = S.of.draft; d.anon = t.value === NONE_CL; d.clientId = t.value === MANUAL_CL || d.anon ? '' : t.value; if (d.anon) d.clientName = ''; return; }
    if (od === 'validUntil') { S.of.draft[od] = t.value; return; }
    if (t.matches('[data-ofbk]')) { const el = t.closest('[data-ofbl]'); const b = S.of.draft.blocks[Number(el.dataset.ofbl)]; b.keep = t.checked; if (!t.checked && b.templateId) { await api(`/api/offers/blocks/${b.templateId}`, { method: 'PATCH', body: { sticky: false } }); b.templateId = null; toast('To okno nie będzie już dodawane automatycznie'); } return; }
    if (t.matches('[data-ofbsticky]')) { const el = t.closest('[data-ofbl]'); S.of.blocks[Number(el.dataset.ofbl)].sticky = t.checked; return; }
    if (t.matches('[data-ofbimg]') && t.files[0]) {
      const el = t.closest('[data-ofbl]'); const fd = new FormData(); fd.append('file', t.files[0]);
      const r = await api('/api/offers/images', { method: 'POST', body: fd });
      ofBlocksOf(el.dataset.scope)[Number(el.dataset.ofbl)].imageId = r.id; return ofRedrawBlocks(el.dataset.scope);
    }
    if (t.matches('[data-ofhero]') && t.files[0]) {
      const fd = new FormData(); fd.append('file', t.files[0]); const r = await api('/api/offers/images', { method: 'POST', body: fd });
      S.of.settings = await api('/api/offers/settings', { method: 'PUT', body: { heroImageId: r.id } }); toast('Zmieniono zdjęcie w nagłówku'); return renderView();
    }
    if (t.matches('[data-ofcat]') && t.files[0]) {
      if (t.dataset.ofcat === 'replace' && !(await confirmDialog('Zastąpić CAŁĄ listę produktów (także kartony na pizzę) zawartością pliku? (zapisane oferty się nie zmienią)', 'Zastąp listę'))) return;
      if (t.dataset.ofcat === 'category' && !(await confirmDialog('Podmienić produkty z kategorii zawartych w pliku (np. Tektura lita)? Pozostałe kategorie zostaną bez zmian. Zapisane oferty się nie zmienią.', 'Aktualizuj'))) return;
      const fd = new FormData(); fd.append('file', t.files[0]); fd.append('mode', t.dataset.ofcat);
      const r = await api('/api/offers/products/import', { method: 'POST', body: fd }); S.of.products = null; toast(`Wczytano produkty: ${r.count}${r.mains?.length ? ` (${r.mains.join(', ')})` : ''}`); return renderView();
    }
    if (t.matches('[data-ofimpfile]') && t.files[0]) {
      const fd = new FormData(); fd.append('file', t.files[0]);
      toast('Wczytuję cennik…');
      const p = await api('/api/offers/pricelist/preview', { method: 'POST', body: fd });
      S.of.imp = { fileName: p.fileName, items: p.items.map((x) => ({ ...x, keep: !x.skip, pack: x.defaultPack })), clientId: '', validUntil: isoDay(Date.now() + (S.of.settings.validDays || 14) * 864e5),
        priceMode: 'op', showUnitPrice: true, showHero: true, heroTitle: null, heroText: null,
        blocks: (S.of.blocks || []).filter((b) => b.sticky).map((b) => ({ title: b.title, body: b.body, imageId: b.imageId, style: b.style })) };
      return renderView();
    }
    const i2 = t.dataset.ofi2;
    if (i2 === 'clientId') { const im = S.of.imp; im.anon = t.value === NONE_CL; im.clientId = t.value === MANUAL_CL || im.anon ? '' : t.value; if (im.anon) im.clientName = ''; return; }
    if (i2) { S.of.imp[i2] = t.type === 'checkbox' ? t.checked : t.value; if (i2 === 'priceMode') renderView(); return; }
    if (t.matches('[data-impk]')) { const tr = t.closest('[data-impi]'); S.of.imp.items[Number(tr.dataset.impi)].keep = t.checked; tr.classList.toggle('off', !t.checked); return; }
    if (t.matches('[data-ofgrp]')) { S.of.imp.items.forEach((x) => { if ((x.category || 'Inne') === t.dataset.ofgrp) x.keep = t.checked; }); return renderView(); }
  } catch (er) { toast(er.message, true); }
});
