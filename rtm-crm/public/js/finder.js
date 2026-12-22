'use strict';
/* Wyszukiwarka kontaktów: firmy, przetargi, targi, archiwum i nauka z ocen. Ten sam plik w obu CRM-ach; silnik jest w panelu (finder.js). */
const FD = { tab: 'firms', text: '', countries: [], city: '', products: [], buyers: [], deep: false, src: { google: true, maps: true, registry: true, portals: true }, map: 'eu', cfg: null, run: null, sel: new Set(), arch: { q: '', country: '', status: '', contact: false, page: 0 }, list: null, tw: '', tenders: null, fairs: null, fq: '', photo: '', web: null, portals: null, busy: '', err: '' };
const FD_TABS = [['firms', 'Firmy'], ['tenders', 'Przetargi'], ['fairs', 'Targi'], ['portals', 'Portale'], ['arch', 'Archiwum'], ['learn', 'Nauka']];
const FD_MAX = { firms: 6, fairs: 6, portals: 6, tenders: 40 };
const FD_WHY = ['konkurencja', 'inna branża', 'za mała firma', 'zły kraj', 'dane nieaktualne'];
const fdCall = (what, body = {}) => api(`/api/kris/finder/${what}`, { method: 'POST', body, keepalive: false });
const fdFlag = (c) => (/^[A-Z]{2}$/.test(c || '') ? String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt(0))) : '');
const fdHttp = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
const fdDay = (d) => (/^\d{4}-\d\d-\d\d/.test(d || '') ? d.slice(0, 10).split('-').reverse().join('.') : '–');
const fdMap = () => new Promise((ok, no) => { if (window.FMAP) return ok(); const s = document.createElement('script'); s.src = '/js/fmap.js'; s.onload = ok; s.onerror = () => no(new Error('Nie udało się wczytać mapy – odśwież stronę')); document.head.append(s); });
const fdName = (c) => window.FMAP?.names[c] || c;

async function renderFinder(v) {
  v.innerHTML = '<div class="fd" id="fd"><p class="m">Wczytuję…</p></div>';
  await Promise.all([fdMap(), fdLoad()]);
  if (S.view !== '__find') return;
  if (!FD.run && FD.cfg.runs[0]) FD.run = await fdCall('run', { id: FD.cfg.running || FD.cfg.runs[0].id }).catch(() => null);
  if (S.view !== '__find') return;
  fdDraw(); if (FD.run?.state === 'running') fdPoll();
}
async function fdLoad() { FD.cfg = await api('/api/kris/finder'); }
const fdHost = () => document.getElementById('fd');
let fdTimer = null;
function fdPoll() {
  clearTimeout(fdTimer);
  fdTimer = setTimeout(async () => {
    if (S.view !== '__find' || FD.run?.state !== 'running') return;
    try { const was = FD.run.state; FD.run = await fdCall('run', { id: FD.run.id }); if (FD.run.state !== was) await fdLoad(); if (FD.tab === 'firms' && S.view === '__find') fdDrawRun(); if (was === 'running' && FD.run.state === 'done') toast(`Wyszukiwanie zakończone: ${FD.run.leads.length} firm`); } catch { /* chwilowy brak połączenia */ }
    if (FD.run?.state === 'running') fdPoll();
  }, 2500);
}
function fdDraw() {
  const h = fdHost(); if (!h) return;
  h.innerHTML = `<div class="fd-tabs seg wrap" role="tablist">${FD_TABS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${FD.tab === k}" data-fdt="${k}" class="${FD.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${FD.err ? `<p class="error">${esc(FD.err)}</p>` : ''}<div data-fdbody>${{ firms: fdFirms, tenders: fdTenders, fairs: fdFairs, portals: fdPortals, arch: fdArch, learn: fdLearn }[FD.tab]()}</div>`;
  if (FD.tab === 'firms') fdDrawRun();
}
const fdPick = (o, f) => Object.fromEntries(Object.entries(o).filter(([k]) => f(k)));
const fdChips = (map, on, at) => Object.entries(map).map(([k, l]) => `<button type="button" class="fd-c ${on.includes(k) ? 'on' : ''}" aria-pressed="${on.includes(k)}" ${at}="${k}">${esc(l)}</button>`).join('');
function fdMapHtml(max) {
  const M = window.FMAP; const has = new Set([...FD.cfg.registries, ...FD.cfg.tenderCountries]);
  return `<div class="card glass fd-box"><div class="fd-h"><h3>Kraj <span class="m small">kliknij na mapie (do ${max})</span></h3><div class="seg"><button type="button" data-fdm="eu" class="${FD.map === 'eu' ? 'on' : ''}">Europa</button><button type="button" data-fdm="world" class="${FD.map === 'world' ? 'on' : ''}">Świat</button></div></div>
    <svg class="fd-map" viewBox="0 0 ${M.w} ${M.h}" role="group" aria-label="Mapa krajów">${Object.entries(M[FD.map]).map(([c, d]) => `<path d="${d}" data-fdc="${c}" class="${FD.countries.includes(c) ? 'on' : has.has(c) ? 'has' : ''}"><title>${esc(fdName(c))}</title></path>`).join('')}</svg>
    <div class="fd-sel">${FD.countries.map((c) => `<button type="button" class="fd-c on" data-fdc="${c}" title="Usuń">${fdFlag(c)} ${esc(fdName(c))} ✕</button>`).join('')}<select data-fdadd aria-label="Dodaj kraj z listy"><option value="">＋ kraj z listy</option>${Object.entries(M.names).sort((a, b) => a[1].localeCompare(b[1], 'pl')).map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('')}</select></div>
    <p class="m small fd-leg"><i class="has"></i>otwarty rejestr firm lub przetargów <i></i>internet, Google, targi</p></div>`;
}
function fdFirms() {
  const c = FD.cfg; const u = c.usage; const sw = (k, l, d, off) => `<label class="fd-k ${off ? 'off' : ''}"><input type="checkbox" data-fds="${k}" ${FD.src[k] && !off ? 'checked' : ''} ${off ? 'disabled' : ''}><span>${l}<small>${d}</small></span></label>`;
  return `<div class="card glass fd-ask"><label class="field"><span>Napisz, kogo szukasz, albo dodaj zdjęcie produktu</span><textarea data-fdx rows="2" maxlength="1500" placeholder="np. Szukam hurtowni we Francji, które kupią talerze i tacki papierowe">${esc(FD.text)}</textarea></label>${FD.photo ? `<div class="fd-ph"><img src="${FD.photo}" alt="Zdjęcie produktu"><span class="small">Rozpoznam produkt ze zdjęcia i poszukam firm, które go kupują lub sprzedają.</span><button type="button" class="btn ghost sm" data-fdb="nophoto">Usuń zdjęcie</button></div>` : ''}
    <div class="fd-go"><button type="button" class="btn pri" data-fdb="search">Szukaj</button><label class="btn fd-file">${FD.photo ? 'Zmień zdjęcie' : 'Dodaj zdjęcie'}<input type="file" accept="image/*" data-fdphoto hidden></label><div class="seg"><button type="button" data-fdd="0" class="${FD.deep ? '' : 'on'}">Szybko (1–3 min)</button><button type="button" data-fdd="1" class="${FD.deep ? 'on' : ''}">Dokładnie (4–10 min)</button></div>
    <span class="m small">Możesz też wkleić link do listy wystawców albo katalogu.${u.limit ? ` Limit AI: ${u.used.toFixed(2).replace('.', ',')} z ${u.limit} $.` : ''}</span></div></div>
    <details class="fd-more" ${FD.open ?? matchMedia('(min-width:900px)').matches ? 'open' : ''}><summary>Kraj, produkt i odbiorca</summary><div class="fd-g">${fdMapHtml(6)}<div class="card glass fd-box">
      <h3>Produkt</h3><div class="fd-cs">${fdChips(c.products, FD.products, 'data-fdp')}</div><h3>Kogo szukam</h3><p class="m small">${FD.buyers.length ? 'Pokażę tylko zaznaczone rodzaje firm.' : 'Bez zaznaczenia: wszyscy pasujący. Zaznacz, żeby szukać tylko wybranych.'}</p>
      <span class="fd-gl">Gastronomia i detal</span><div class="fd-cs">${fdChips(fdPick(c.buyers, (k) => c.retail.includes(k)), FD.buyers, 'data-fdu')}</div><span class="fd-gl">Hurt i sklepy</span><div class="fd-cs">${fdChips(fdPick(c.buyers, (k) => !c.retail.includes(k)), FD.buyers, 'data-fdu')}</div>
      <label class="field"><span>Miasto lub region (niekonieczne)</span><input type="text" data-fdcity value="${esc(FD.city)}" maxlength="80"></label>
      <h3>Gdzie szukać</h3><div class="fd-ks">${sw('portals', 'Portale i listy wystawców', 'katalogi branżowe, targi')}${sw('google', 'Google tego kraju', c.sources.google ? `${c.sources.googleUsed} z ${c.sources.googleLimit} zapytań w miesiącu` : 'brak klucza – szuka sama wyszukiwarka AI', !c.sources.google)}${sw('maps', 'Google Maps', c.sources.maps ? 'do miesięcznego limitu' : 'brak klucza', !c.sources.maps)}${sw('registry', 'Rejestry firm', 'Francja, Norwegia, Finlandia, Czechy')}</div></div></div></details>
    <div id="fd-run"></div>${fdWatch()}`;
}
function fdWatch() {
  const w = FD.cfg.watch; if (!w.length) return '';
  return `<div class="card glass fd-box"><h3>Powtarzane co miesiąc</h3>${w.map((x) => `<div class="fd-wr"><div class="fd-n"><span>${esc(x.title)}</span><span class="m small">Następne: ${new Date(x.next).toLocaleDateString('pl-PL')}${x.fresh != null ? `. Ostatnio nowych firm: ${x.fresh}` : ''}${x.error ? `. ${esc(x.error)}` : ''}</span></div><div class="fd-b">${x.run ? `<button type="button" class="btn sm" data-fdopen="${x.run}">Pokaż ostatnie</button>` : ''}<button type="button" class="btn ghost sm" data-fdwx="${x.id}">Wyłącz</button></div></div>`).join('')}</div>`;
}
function fdDrawRun() {
  const h = document.getElementById('fd-run'); if (!h) return; const r = FD.run; const old = FD.cfg.runs.filter((x) => x.id !== r?.id);
  const hist = old.length ? `<label class="fd-old m small">Wcześniejsze wyszukiwania <select data-fdrun><option value="">wybierz</option>${old.map((x) => `<option value="${x.id}">${new Date(x.at).toLocaleDateString('pl-PL')} – ${esc(x.text.slice(0, 60))} (${x.n})</option>`).join('')}</select></label>` : '';
  if (!r) { h.innerHTML = hist; return; }
  const s = r.stats; const run = r.state === 'running'; const n = r.leads.length;
  const open = [...h.querySelectorAll('details[open]')].map((d) => d.dataset.k);
  h.innerHTML = `<div class="card glass fd-box" aria-live="polite"><div class="fd-h"><h3>${run ? '<i class="fd-spin"></i> ' : ''}${esc(r.text.slice(0, 160))}</h3>${run ? '<button type="button" class="btn sm" data-fdb="stop">Przerwij</button>' : r.state === 'done' && n && !r.params.watch && !FD.cfg.watch.some((x) => x.run === r.id) ? '<button type="button" class="btn sm" data-fdb="watch">Powtarzaj co miesiąc</button>' : ''}</div>
    ${r.params.photo && r.params.product ? `<p class="small">Produkt ze zdjęcia: <b>${esc(r.params.product)}</b></p>` : ''}${(r.params.only || []).length ? `<p class="small">Tylko: ${esc(r.params.only.map((k) => FD.cfg.kinds[k] || k).join(', '))}</p>` : ''}
    <p class="m small">${run ? `${esc(r.step)} · ${r.seconds} s. Możesz wyjść z tej strony, wynik się zapisze.` : `Znaleziono ${n}${r.params.watch ? `, nowych: ${r.leads.filter((l) => l.fresh).length}` : ''}. Sprawdzone strony: ${s.sites || 0}, odrzucone jako niepasujące: ${s.rejected || 0}${s.known ? `, pominięte po wcześniejszych ocenach: ${s.known}` : ''}${s.again ? `, już były w archiwum: ${s.again}` : ''}. Czas ${Math.max(1, Math.round(r.seconds / 60))} min, koszt AI ${r.usd.toFixed(2).replace('.', ',')} $.`}</p>
    ${r.error ? `<p class="error">${esc(r.error)}</p>` : ''}${(s.warn || []).length ? `<p class="m small">Nie wszystko się udało: ${esc(s.warn.slice(0, 4).join('; '))}</p>` : ''}
    ${r.plan.length ? `<details data-k="plan" ${open.includes('plan') ? 'open' : ''}><summary>Zlecenie, które napisał Kris</summary>${r.plan.map((k) => `<div class="fd-plan"><b>${fdFlag(k.code)} ${esc(k.country)}</b><p>${esc(k.prompt)}</p><p class="m small">Słowa: ${esc(k.words.join(', '))}</p><p class="m small">Hasła: ${esc([...k.queries, ...k.portals].join(' | '))}</p></div>`).join('')}</details>` : ''}
    ${(s.portals || []).length ? `<details data-k="por" ${open.includes('por') ? 'open' : ''}><summary>Portale i listy firm (${s.portals.length})</summary><ul class="fd-por">${s.portals.map((p) => `<li><a href="${esc(fdHttp(p.url))}" target="_blank" rel="noopener noreferrer">${esc(p.name)}</a> ${p.read ? '<span class="m small">przeczytany</span>' : `<button type="button" class="btn ghost sm" data-fdread="${esc(p.url)}">Wypisz firmy</button>`}</li>`).join('')}</ul></details>` : ''}</div>
    ${n ? fdBar(r.leads, 'run') + fdRows(r.leads) : run ? '' : `<div class="empty card glass">Nie znalazłem pasujących firm. Spróbuj innego produktu, kraju albo trybu „Dokładnie”.</div>`}${hist}`;
}
function fdBar(list, from) {
  const n = [...FD.sel].filter((id) => list.some((l) => l.id === id)).length;
  return `<div class="fd-bar"><label class="fd-all"><input type="checkbox" data-fdall ${n && n === list.length ? 'checked' : ''}> Zaznacz wszystkie</label>${n ? `<button type="button" class="btn sm pri" data-fdb="many-lead">Zaznaczone (${n}) → potencjalni klienci</button>` : ''}<button type="button" class="btn sm" data-fdx-xls="${from}">Pobierz Excel</button></div>`;
}
/** firma już widoczna w CRM-ie tej osoby: po stronie albo nazwie */
function fdInCrm(l) {
  if (l.crmId) return l.crmId; const d = (u) => String(u || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]; const w = d(l.website); const nm = fold(l.name);
  return (S.clients || []).find((c) => (w && d(c.website) === w) || fold(c.name) === nm || (c.company && fold(c.company) === nm))?.id || null;
}
function fdRows(list) {
  return `<div class="fd-l">${list.map((l) => {
    const crm = fdInCrm(l); const st = l.status === 'client' ? 'Klient' : l.status === 'lead' ? 'Potencjalny klient' : crm ? 'Już w CRM' : '';
    return `<article class="card glass fd-r ${l.rating < 0 ? 'bad' : ''}" data-fdl="${l.id}"><input type="checkbox" data-fdsel ${FD.sel.has(l.id) ? 'checked' : ''} aria-label="Zaznacz ${esc(l.name)}">
      <div class="fd-n"><b>${fdHttp(l.website) ? `<a href="${esc(l.website)}" target="_blank" rel="noopener noreferrer">${esc(l.name)}</a>` : esc(l.name)}</b><span class="m small">${fdFlag(l.country)} ${esc([l.countryName, l.city, l.kindName].filter(Boolean).join(' · '))}</span><span class="fd-w"><i class="fd-fit f${l.fit}" title="Dopasowanie ${l.fit} z 3"></i>${esc(l.reason)}</span></div>
      <div class="fd-ct">${l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : '<span class="m">brak e-maila</span>'}${l.phone ? `<a href="tel:${esc(l.phone.replace(/[^\d+]/g, ''))}">${esc(l.phone)}</a>` : '<span class="m">brak telefonu</span>'}${l.person ? `<span>${esc(l.person)}${l.role ? `<span class="m">, ${esc(l.role)}</span>` : ''}</span>` : ''}</div>
      <div class="fd-s m small">Znaleziono: ${l.sources.map((s) => (fdHttp(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a>` : esc(s.label))).join(', ') || '–'}</div>
      <div class="fd-b"><span class="fd-rate"><button type="button" class="${l.rating > 0 ? 'on' : ''}" data-fdr="1" aria-label="Dobry kontakt" title="Dobry kontakt">👍</button><button type="button" class="${l.rating < 0 ? 'on no' : ''}" data-fdr="-1" aria-label="Zły kontakt" title="Zły kontakt">👎</button></span>
        ${l.fresh && FD.tab === 'firms' && FD.run?.params.watch ? '<span class="pill green">Nowa</span>' : ''}${st ? `<span class="pill blue">${st}</span>` : ''}${crm ? `<button type="button" class="btn sm" data-fdo="${crm}">Otwórz kartę</button>` : '<button type="button" class="btn sm pri" data-fda="add">Dodaj do CRM</button>'}<button type="button" class="btn sm apollo-btn" data-fda="apollo">Szukaj w Apollo</button><button type="button" class="btn ghost sm" data-fda="edit">Popraw</button></div></article>`;
  }).join('')}</div>`;
}
const fdTRow = (x, at) => `<article class="card glass fd-t"><div class="fd-n"><b><a href="${esc(fdHttp(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.title || x.id)}</a></b><span class="m small">${fdFlag(x.country)} ${esc([x.buyer, x.city, x.countryName].filter(Boolean).join(' · '))}</span></div><div class="fd-dl"><span class="m small">Termin ofert</span><b>${fdDay(x.deadline)}</b></div><div class="fd-b"><span class="m small">${esc(x.source)}</span><button type="button" class="btn sm" data-fdten="${at}">Zapisz zamawiającego</button></div></article>`;
function fdTenders() {
  const t = FD.tenders; const w = FD.web; const run = w?.state === 'running'; const loc = (FD.portals?.portals || []).filter((x) => x.kind === 'tender' && FD.countries.includes(x.country));
  return `<div class="fd-g">${fdMapHtml(40)}<div class="card glass fd-box"><h3>Produkt</h3><div class="fd-cs">${fdChips(FD.cfg.products, FD.products, 'data-fdp')}</div>
    <label class="field"><span>Przedmiot zamówienia po polsku (niekonieczne)</span><input type="text" data-fdtw value="${esc(FD.tw)}" maxlength="200" placeholder="np. talerze papierowe"></label><p class="m small">Wpisane słowa tłumaczę na języki wybranych krajów. Bez kraju szukam w całej Europie. Źródła: TED (Unia, Norwegia, Szwajcaria i inne), BOAMP (Francja), BZP (Polska).</p>
    <button type="button" class="btn pri" data-fdb="tenders" ${FD.busy ? 'disabled' : ''}>${FD.busy === 'tenders' ? 'Szukam…' : 'Szukaj przetargów'}</button>
    <button type="button" class="btn" data-fdb="web" ${run || !FD.countries.length || FD.countries.length > 4 ? 'disabled' : ''}>${run ? 'Przeszukuję portale krajowe (1–4 min)…' : 'Szukaj też na portalach krajowych'}</button><p class="m small">Portale krajowe: mniejsze przetargi, których nie ma w TED, a także USA. Wybierz do 4 krajów. Szuka AI, koszt z Twojego limitu.</p>${w?.state === 'error' ? `<p class="error">${esc(w.error)}</p>` : ''}
    ${loc.length ? `<details><summary>Portale przetargowe w wybranych krajach (${loc.length})</summary><ul class="fd-por">${loc.map((x) => `<li>${fdFlag(x.country)} <a href="${esc(fdHttp(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a></li>`).join('')}</ul></details>` : ''}</div></div>
    ${w?.state === 'done' ? `<h3>Z portali krajowych: ${w.rows.length}</h3>${w.rows.length ? `<div class="fd-l">${w.rows.map((x, i) => fdTRow(x, `w${i}`)).join('')}</div><p class="m small">Znalezione przez AI. Sprawdź termin na stronie ogłoszenia.</p>` : '<div class="empty card glass">Na portalach krajowych nie widać teraz pasujących ogłoszeń.</div>'}` : ''}
    ${t ? `<p class="m small">Otwarte przetargi: ${t.total}${t.total > t.tenders.length ? `, pokazuję ${t.tenders.length}` : ''}.${t.terms.length ? ` Szukane zwroty: ${esc(t.terms.join(', '))}.` : ''}${t.noSource.length ? ` Bez źródła urzędowego: ${esc(t.noSource.join(', '))} – użyj portali krajowych.` : ''}${t.warn.length ? ` Nie odpowiedziały: ${esc(t.warn.join('; '))}.` : ''}</p>
      ${t.tenders.length ? `<div class="fd-l">${t.tenders.map((x, i) => fdTRow(x, i)).join('')}</div>` : '<div class="empty card glass">Nie ma teraz otwartych przetargów dla tych kryteriów.</div>'}${t.past.length ? `<details><summary>Zakończone w ostatnich 18 miesiącach (${t.past.length}) – ci zamawiający mogą kupować ponownie</summary><div class="fd-l">${t.past.map((x, i) => fdTRow(x, `p${i}`)).join('')}</div></details>` : ''}` : ''}`;
}
function fdPortals() {
  const p = FD.portals; const run = p?.job?.state === 'running'; const f = (k) => (p?.portals || []).filter((x) => x.kind === k && (!FD.countries.length || FD.countries.includes(x.country) || !x.country));
  const col = (k, t) => { const l = f(k); return `<div class="card glass fd-box"><h3>${t} (${l.length})</h3><ul class="fd-por fd-pl">${l.map((x) => `<li><div class="fd-n"><span>${x.country ? fdFlag(x.country) : '🇪🇺'} <a href="${esc(fdHttp(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a>${x.isNew ? ' <span class="pill green">Nowy</span>' : ''}</span><span class="m small">${esc([x.countryName, x.note, x.ok ? '' : 'tylko ręcznie, blokuje automaty'].filter(Boolean).join(' · '))}</span></div>${p.admin ? `<button type="button" class="btn ghost sm" data-fdpx="${x.id}" aria-label="Usuń ${esc(x.name)}">✕</button>` : ''}</li>`).join('') || '<li class="m">Brak dla wybranych krajów.</li>'}</ul></div>`; };
  return `<div class="fd-g">${fdMapHtml(6)}<div class="card glass fd-box"><h3>Baza portali</h3><p class="m small">Po wybraniu kraju wyszukiwarka zagląda do tych portali. Bez wyboru widzisz wszystkie kraje.</p>
    <button type="button" class="btn pri" data-fdb="pfind" ${run || !FD.countries.length ? 'disabled' : ''}>${run ? 'Szukam nowych portali (1–4 min)…' : 'Szukaj nowych portali w wybranych krajach'}</button>${p?.job?.state === 'error' ? `<p class="error">${esc(p.job.error)}</p>` : p?.job?.state === 'done' ? `<p class="small">Dodane nowe portale: ${p.job.found}</p>` : ''}
    ${p?.admin ? `<label class="fd-k"><input type="checkbox" data-fdauto ${p.auto ? 'checked' : ''}><span>Odświeżaj co miesiąc całą Europę i USA<small>Codziennie po 2 kraje. Odświeżone w ostatnich 30 dniach: ${p.fresh} z ${p.total}. Koszt AI idzie z Twojego limitu.${p.autoError ? ` Ostatni błąd: ${esc(p.autoError)}` : ''}</small></span></label>` : ''}
    <button type="button" class="btn sm" data-fdb="padd">Dodaj własny portal</button></div></div>${p ? `<div class="fd-2">${col('trade', 'Branżowe')}${col('tender', 'Przetargowe')}</div>` : '<p class="m">Wczytuję…</p>'}`;
}
function fdFairs() {
  const f = FD.fairs; const run = f?.job?.state === 'running'; const list = (f?.fairs || []).filter((x) => !FD.countries.length || FD.countries.includes(x.country));
  return `<div class="fd-g">${fdMapHtml(6)}<div class="card glass fd-box"><h3>Targi branżowe</h3><p class="m small">Opakowania, gastronomia, cukiernictwo i hurt spożywczy, na 18 miesięcy do przodu. Kris sprawdza daty w internecie i zapisuje listę dla całej firmy.</p><label class="field"><span>Dodatkowo (niekonieczne)</span><input type="text" data-fdfq value="${esc(FD.fq)}" maxlength="300" placeholder="np. targi cukiernicze"></label>
    <button type="button" class="btn pri" data-fdb="fairs" ${run ? 'disabled' : ''}>${run ? 'Szukam targów (1–3 min)…' : 'Szukaj targów'}</button>${f?.job?.state === 'error' ? `<p class="error">${esc(f.job.error)}</p>` : ''}</div></div>
    ${!f ? '<p class="m">Wczytuję listę…</p>' : list.length ? `<div class="fd-l">${list.map((x) => `<article class="card glass fd-t"><div class="fd-n"><b>${fdHttp(x.website) ? `<a href="${esc(x.website)}" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a>` : esc(x.name)}</b><span class="m small">${fdFlag(x.country)} ${esc([x.city, x.countryName, x.topic].filter(Boolean).join(' · '))}</span><span class="small">Rejestracja: ${esc(x.registration || 'brak informacji')}</span></div>
      <div class="fd-dl"><span class="m small">Termin</span><b>${x.from ? `${fdDay(x.from)}${x.to && x.to !== x.from ? ` – ${fdDay(x.to)}` : ''}` : 'data nieznana'}</b><span class="m small">${fdHttp(x.source) ? `<a href="${esc(x.source)}" target="_blank" rel="noopener noreferrer">źródło</a>, ` : ''}sprawdzono ${new Date(x.at).toLocaleDateString('pl-PL')}</span></div>
      <div class="fd-b">${fdHttp(x.exhibitors) ? `<button type="button" class="btn sm pri" data-fdread="${esc(x.exhibitors)}" data-c="${x.country}">Szukaj wśród wystawców</button>` : ''}</div></article>`).join('')}</div><p class="m small">Przed wyjazdem sprawdź termin na stronie organizatora.</p>` : `<div class="empty card glass">${run ? 'Szukam…' : 'Nie ma jeszcze zapisanych targów. Wybierz kraj i naciśnij „Szukaj targów”.'}</div>`}`;
}
function fdArch() {
  const a = FD.arch; const l = FD.list;
  return `<div class="fd-bar"><input type="search" data-fdaq value="${esc(a.q)}" placeholder="Szukaj: firma, miasto, e-mail…" aria-label="Szukaj w archiwum"><select data-fdaf="country" aria-label="Kraj"><option value="">Każdy kraj</option>${(l?.countries || []).map((c) => `<option value="${c.c}" ${a.country === c.c ? 'selected' : ''}>${esc(c.name)} (${c.n})</option>`).join('')}</select>
    <select data-fdaf="status" aria-label="Status"><option value="">Każdy status</option>${[['new', 'Nowe'], ['lead', 'Potencjalni klienci'], ['client', 'Klienci']].map(([k, n]) => `<option value="${k}" ${a.status === k ? 'selected' : ''}>${n}</option>`).join('')}</select><label class="fd-all"><input type="checkbox" data-fdac ${a.contact ? 'checked' : ''}> tylko z e-mailem lub telefonem</label></div>
    ${!l ? '<p class="m">Wczytuję…</p>' : l.leads.length ? `<p class="m small">Kontakty: ${l.total}</p>${fdBar(l.leads, 'arch')}${fdRows(l.leads)}${l.total > 60 ? `<div class="fd-bar"><button type="button" class="btn sm" data-fdpg="-1" ${a.page ? '' : 'disabled'}>Poprzednie</button><span class="m small">${a.page * 60 + 1}–${Math.min(l.total, (a.page + 1) * 60)} z ${l.total}</span><button type="button" class="btn sm" data-fdpg="1" ${(a.page + 1) * 60 < l.total ? '' : 'disabled'}>Następne</button></div>` : ''}` : '<div class="empty card glass">Brak kontaktów. Trafia tu każda firma znaleziona w zakładce „Firmy”.</div>'}`;
}
function fdLearn() {
  const L = FD.cfg.learned; const n = L.good + L.bad;
  return `<div class="card glass fd-box"><h3>Czego nauczyła się wyszukiwarka</h3><p>Dobre kontakty: <b>${L.good}</b>, złe: <b>${L.bad}</b>. Dodanie firmy do CRM liczy się jako dobra ocena.</p>
    <p class="m small">Oceny są wspólne dla całej firmy. Źle oceniona firma nie pojawi się w następnych wyszukiwaniach. ${n < 10 ? `Po 10 ocenach powstaną pierwsze zasady (brakuje ${10 - n}).` : 'Zasady odświeżają się co 15 nowych ocen.'}</p>
    ${FD.cfg.admin ? `<label class="field"><span>Zasady dla wyszukiwarki (możesz je poprawić albo dopisać własne)</span><textarea data-fdrules rows="10" maxlength="3000" placeholder="np. – Pomijaj firmy, które sprzedają tylko plastik">${esc(L.rules)}</textarea></label><button type="button" class="btn pri" data-fdb="rules">Zapisz zasady</button>` : L.rules ? `<pre class="fd-pre">${esc(L.rules)}</pre>` : '<p class="m">Nie ma jeszcze zasad.</p>'}</div>`;
}

/* ---------- działania ---------- */
const fdFind = (id) => [...(FD.run?.leads || []), ...(FD.list?.leads || [])].find((l) => l.id === id);
function fdPut(n) { for (const L of [FD.run?.leads, FD.list?.leads]) { const i = L ? L.findIndex((x) => x.id === n.id) : -1; if (i >= 0) L[i] = n; } fdRefresh(); }
const fdRefresh = () => (FD.tab === 'firms' ? fdDrawRun() : fdDraw());
async function fdArchLoad() { FD.list = await fdCall('leads', FD.arch); if (FD.tab === 'arch') fdDraw(); }
const fdLater = (tab, fn) => setTimeout(() => { if (S.view === '__find') fn().catch(() => {}); }, 4000);
async function fdPortalsLoad(b = {}) { FD.portals = await fdCall('portals', b); if (['portals', 'tenders'].includes(FD.tab) && S.view === '__find') fdDraw(); if (FD.portals.job?.state === 'running') fdLater('portals', () => fdPortalsLoad()); }
async function fdWebLoad(b = {}) { FD.web = await fdCall('tendersweb', b); if (FD.tab === 'tenders' && S.view === '__find' && !document.activeElement?.matches?.('[data-fdtw]')) fdDraw(); if (FD.web.state === 'running') fdLater('tenders', () => fdWebLoad()); }
function fdPhoto(file) {
  return new Promise((ok, no) => {
    const i = new Image(); const u = URL.createObjectURL(file); i.onerror = () => no(new Error('Nie mogę odczytać tego zdjęcia – wybierz plik JPG lub PNG')); i.src = u;
    i.onload = () => { let m = 1200; let d; do { const k = Math.min(1, m / Math.max(i.width, i.height)); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(i.width * k)); c.height = Math.max(1, Math.round(i.height * k)); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height); d = c.toDataURL('image/jpeg', 0.82); m *= 0.7; } while (d.length > 7e5 && m > 200); URL.revokeObjectURL(u); ok(d); };
  });
}
const fdSetPhoto = (f) => fdTry(async () => { FD.photo = await fdPhoto(f); fdDraw(); });
document.addEventListener('paste', (e) => { if (S.view !== '__find' || FD.tab !== 'firms' || !e.target.closest?.('#fd')) return; const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); fdSetPhoto(f); } });
for (const ev of ['dragover', 'drop']) document.addEventListener(ev, (e) => { if (!e.target.closest?.('.fd-ask') || !e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); const f = ev === 'drop' && [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) fdSetPhoto(f); });
async function fdFairsLoad(start) { FD.fairs = await fdCall('fairs', start ? { start: true, countries: FD.countries.slice(0, 6), text: FD.fq } : {}); if (FD.tab === 'fairs' && S.view === '__find') fdDraw(); if (FD.fairs.job?.state === 'running') setTimeout(() => { if (S.view === '__find') fdFairsLoad().catch(() => {}); }, 4000); }
const fdSec = (stage) => { const s = S.cfg.sections.find((x) => x.type === (stage === 'lead' ? 'leads' : 'clients')); return s && canEditSection(s.id) ? s : null; };
async function fdAdd(l, stage) {
  const src = l.sources.map((s) => `${s.label}${s.url ? `: ${s.url}` : ''}`).join('\n');
  const { id } = await api('/api/clients', { method: 'POST', body: { stage, name: l.name, city: l.city, country: l.country, email: l.email, phone: l.phone, website: l.website, address: l.address, contacts: l.person ? [{ name: l.person, role: l.role, phone: '', email: '' }] : [] } });
  await api(`/api/clients/${id}/notes`, { method: 'POST', body: { body: `Z wyszukiwarki kontaktów. ${l.reason}\nGdzie znaleziono:\n${src}`.slice(0, 1900) } }).catch(() => {});
  fdPut(await fdCall('mark', { id: l.id, status: stage, crmId: id })); return id;
}
function fdAddDialog(l) {
  const can = [['lead', 'Potencjalny klient'], ['client', 'Klient']].filter(([k]) => fdSec(k)); if (!can.length) return toast('Nie masz uprawnień do dodawania klientów', true);
  modal('Dodaj do CRM', `<p><b>${esc(l.name)}</b><br><span class="m">${esc([l.countryName, l.city, l.email, l.phone].filter(Boolean).join(' · '))}</span></p><div class="seg full">${can.map(([k, n], i) => `<label><input type="radio" name="stage" value="${k}" ${i ? '' : 'checked'}>${n}</label>`).join('')}</div>`, { submit: 'Dodaj', onSubmit: async (fd) => { await fdAdd(l, fd.get('stage')); await loadClients(true).catch(() => {}); fdRefresh(); toast('Dodano do CRM'); } });
}
function fdEdit(l) {
  const F = [['name', 'Firma'], ['city', 'Miasto'], ['email', 'E-mail'], ['phone', 'Telefon'], ['person', 'Osoba kontaktowa'], ['role', 'Stanowisko'], ['website', 'Strona'], ['note', 'Notatka']];
  const m = modal('Popraw kontakt', F.map(([k, n]) => `<label class="field"><span>${n}</span><input type="text" name="${k}" value="${esc(l[k] || '')}"></label>`).join('') + '<button type="button" class="btn ghost sm" data-fddel>Usuń z archiwum</button>', { onSubmit: async (fd) => { fdPut(await fdCall('edit', { id: l.id, ...Object.fromEntries(F.map(([k]) => [k, String(fd.get(k) || '')])) })); toast('Zapisano'); } });
  m.form.querySelector('[data-fddel]').onclick = async () => { m.close(); if (!await confirmDialog(`Usunąć „${l.name}” z archiwum wyszukiwarki? W CRM-ie nic się nie zmieni.`)) return; try { await fdCall('remove', { id: l.id }); for (const x of [FD.run, FD.list]) if (x) x.leads = x.leads.filter((y) => y.id !== l.id); FD.sel.delete(l.id); fdRefresh(); } catch (e) { toast(e.message, true); } };
}
function fdRate(l, r) {
  if (l.rating === r) return fdCall('rate', { id: l.id, rating: 0 }).then(fdPut);
  if (r > 0) return fdCall('rate', { id: l.id, rating: 1 }).then((x) => { fdPut(x); toast('Zapamiętane: dobry kontakt'); });
  const m = modal('Dlaczego to zły kontakt?', `<div class="fd-cs">${FD_WHY.map((w) => `<button type="button" class="fd-c" data-why="${w}">${w}</button>`).join('')}</div><label class="field"><span>Inny powód (niekonieczne)</span><input type="text" name="note" maxlength="200"></label>`, { submit: 'Zapisz ocenę', onSubmit: async (fd) => { fdPut(await fdCall('rate', { id: l.id, rating: -1, note: fd.get('note') })); toast('Zapamiętane: takich firm będę unikać'); } });
  m.form.querySelectorAll('[data-why]').forEach((b) => { b.onclick = () => { m.form.elements.note.value = b.dataset.why; m.form.requestSubmit(); }; });
}
async function fdSearch(extra = {}) {
  FD.err = ''; const id = (await fdCall('search', { text: FD.text, countries: FD.countries.slice(0, 6), city: FD.city, products: FD.products, buyers: FD.buyers, deep: FD.deep, ...(FD.photo ? { photo: { data: FD.photo } } : {}), ...FD.src, ...extra })).id;
  FD.tab = 'firms'; FD.sel.clear(); FD.run = await fdCall('run', { id }); fdDraw(); document.getElementById('fd-run')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); fdPoll();
}
async function fdXls(from) {
  const r = await fetch('/api/kris/finder/xlsx', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(from === 'run' ? { run: FD.run.id } : FD.arch) }); if (!r.ok) throw new Error('Nie udało się przygotować pliku');
  const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = `Kontakty ${new Date().toISOString().slice(0, 10)}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const fdToggle = (list, k, max) => { const i = list.indexOf(k); if (i >= 0) list.splice(i, 1); else { if (max && list.length >= max) { toast(`Najwyżej ${max} krajów naraz`, true); return; } list.push(k); } };
const fdTry = async (fn) => { try { await fn(); } catch (e) { FD.busy = ''; toast(e.message, true); } };
document.addEventListener('click', (e) => {
  const h = e.target.closest?.('#fd'); if (!h) return; const q = (s) => e.target.closest(s); let b;
  if ((b = q('[data-fdt]'))) { FD.tab = b.dataset.fdt; FD.err = ''; fdDraw(); if (FD.tab === 'arch') fdTry(fdArchLoad); if (FD.tab === 'fairs') fdTry(() => fdFairsLoad()); if (['portals', 'tenders'].includes(FD.tab)) fdTry(() => fdPortalsLoad()); if (FD.tab === 'tenders' && !FD.web) fdTry(() => fdWebLoad()); if (FD.tab === 'learn') fdTry(async () => { await fdLoad(); fdDraw(); }); return; }
  if ((b = q('[data-fdm]'))) { FD.map = b.dataset.fdm; return fdDraw(); }
  if ((b = q('[data-fdc]'))) { fdToggle(FD.countries, b.dataset.fdc, FD_MAX[FD.tab]); return fdDraw(); }
  if ((b = q('[data-fdp]'))) { fdToggle(FD.products, b.dataset.fdp); return fdDraw(); }
  if ((b = q('[data-fdu]'))) { fdToggle(FD.buyers, b.dataset.fdu); return fdDraw(); }
  if ((b = q('[data-fdd]'))) { FD.deep = b.dataset.fdd === '1'; return fdDraw(); }
  if ((b = q('summary')) && b.parentElement.classList.contains('fd-more')) { FD.open = !b.parentElement.open; return; }
  if ((b = q('[data-fdread]'))) { const u = b.dataset.fdread; const c = b.dataset.c; return fdTry(() => fdSearch({ text: `Znajdź firmy, które mogą kupować ${FD.products.length ? FD.products.map((x) => FD.cfg.products[x]).join(', ') : 'nasze opakowania'}, na tej liście: ${u}`, ...(c ? { countries: [c] } : {}), photo: null, buyers: [], deep: false })); }
  if ((b = q('[data-fdpx]'))) return fdTry(async () => { if (await confirmDialog('Usunąć ten portal z bazy?')) await fdPortalsLoad({ remove: b.dataset.fdpx }); });
  if ((b = q('[data-fdwx]'))) return fdTry(async () => { FD.cfg.watch = (await fdCall('watch', { remove: b.dataset.fdwx })).watch; fdDraw(); });
  if ((b = q('[data-fdopen]'))) return fdTry(async () => { FD.run = await fdCall('run', { id: Number(b.dataset.fdopen) }); fdDrawRun(); document.getElementById('fd-run').scrollIntoView({ block: 'start' }); });
  if ((b = q('[data-fdo]'))) return openClient(Number(b.dataset.fdo));
  if ((b = q('[data-fdx-xls]'))) return fdTry(() => fdXls(b.dataset.fdxXls));
  if ((b = q('[data-fdpg]'))) { FD.arch.page += Number(b.dataset.fdpg); return fdTry(fdArchLoad); }
  if ((b = q('[data-fdten]'))) { const k = b.dataset.fdten; const t = k[0] === 'w' ? FD.web.rows[k.slice(1)] : k[0] === 'p' ? FD.tenders.past[k.slice(1)] : FD.tenders.tenders[k]; b.disabled = true; return fdTry(async () => { await fdCall('lead', { name: t.buyer || t.title, country: t.country, city: t.city, kind: 'zamawiajacy', reason: `Przetarg: ${t.title}`.slice(0, 230), source: t.source, sourceUrl: t.url }); b.textContent = 'Zapisany w archiwum'; }); }
  const row = q('[data-fdl]'); const l = row && fdFind(Number(row.dataset.fdl));
  if (l && (b = q('[data-fdr]'))) return fdTry(() => fdRate(l, Number(b.dataset.fdr)));
  if (l && (b = q('[data-fda]'))) { if (b.dataset.fda === 'add') return fdAddDialog(l); if (b.dataset.fda === 'edit') return fdEdit(l); return apolloDialog(null, { name: l.name, website: l.website, email: l.email, save: async (g) => fdPut(await fdCall('edit', { id: l.id, person: g.name || '', role: String(g.title || '').slice(0, 80), ...(g.email ? { email: g.email } : {}), ...(g.mobile || g.companyPhone ? { phone: g.mobile || g.companyPhone } : {}) })) }); }
  if (!(b = q('[data-fdb]'))) return; const a = b.dataset.fdb;
  if (a === 'search') { b.disabled = true; return fdTry(() => fdSearch()).then(() => { b.disabled = false; }); }
  if (a === 'stop') return fdTry(async () => { await fdCall('stop'); b.textContent = 'Kończę…'; });
  if (a === 'tenders') return fdTry(async () => { FD.busy = 'tenders'; fdDraw(); FD.tenders = await fdCall('tenders', { countries: FD.countries, products: FD.products, words: FD.tw }); FD.busy = ''; fdDraw(); }).then(() => { if (FD.tab === 'tenders') fdDraw(); });
  if (a === 'nophoto') { FD.photo = ''; return fdDraw(); }
  if (a === 'watch') return fdTry(async () => { if (!await confirmDialog('Powtarzać to wyszukiwanie co 30 dni? Dostaniesz powiadomienie, gdy pojawią się nowe firmy. Koszt AI idzie z Twojego limitu.', 'Powtarzaj')) return; FD.cfg.watch = (await fdCall('watch', { run: FD.run.id })).watch; fdDraw(); toast('Ustawione. Następne wyszukiwanie za 30 dni'); });
  if (a === 'web') return fdTry(() => fdWebLoad({ start: true, countries: FD.countries, products: FD.products, words: FD.tw }));
  if (a === 'pfind') return fdTry(() => fdPortalsLoad({ start: true, countries: FD.countries }));
  if (a === 'padd') return modal('Dodaj portal', `<label class="field"><span>Adres strony</span><input type="url" name="url" placeholder="https://" required></label><label class="field"><span>Nazwa</span><input type="text" name="name" maxlength="120"></label><label class="field"><span>Kraj</span><select name="country"><option value="">cała Europa</option>${Object.entries(window.FMAP.names).sort((x, y) => x[1].localeCompare(y[1], 'pl')).map(([c, n]) => `<option value="${c}" ${FD.countries[0] === c ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label><div class="seg full"><label><input type="radio" name="kind" value="trade" checked>Branżowy</label><label><input type="radio" name="kind" value="tender">Przetargowy</label></div>`, { submit: 'Dodaj', onSubmit: async (fd) => { await fdPortalsLoad({ add: Object.fromEntries(fd) }); toast('Dodano portal'); } });
  if (a === 'fairs') return fdTry(() => fdFairsLoad(true));
  if (a === 'rules') return fdTry(async () => { await fdCall('rules', { text: h.querySelector('[data-fdrules]').value }); await fdLoad(); fdDraw(); toast('Zapisano zasady'); });
  if (a === 'many-lead') return fdTry(async () => {
    const list = [...FD.sel].map(fdFind).filter((x) => x && !fdInCrm(x)); if (!list.length) return toast('Zaznaczone firmy już są w CRM', true); if (!fdSec('lead')) return toast('Nie masz uprawnień do dodawania potencjalnych klientów', true);
    if (!await confirmDialog(`Dodać ${list.length} firm do potencjalnych klientów?`, 'Dodaj')) return; let n = 0; for (const x of list) { await fdAdd(x, 'lead'); FD.sel.delete(x.id); n++; } await loadClients(true).catch(() => {}); fdRefresh(); toast(`Dodano ${n} potencjalnych klientów`);
  });
});
document.addEventListener('input', (e) => { const t = e.target; if (!t.closest?.('#fd')) return; if (t.matches('[data-fdx]')) FD.text = t.value; else if (t.matches('[data-fdcity]')) FD.city = t.value; else if (t.matches('[data-fdtw]')) FD.tw = t.value; else if (t.matches('[data-fdfq]')) FD.fq = t.value; else if (t.matches('[data-fdaq]')) { FD.arch.q = t.value; FD.arch.page = 0; clearTimeout(FD.aqT); FD.aqT = setTimeout(() => fdTry(async () => { await fdArchLoad(); const i = document.querySelector('[data-fdaq]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }), 450); } });
document.addEventListener('change', (e) => {
  const t = e.target; if (!t.closest?.('#fd')) return; const row = t.closest('[data-fdl]');
  if (t.matches('[data-fdadd]')) { if (t.value && !FD.countries.includes(t.value)) fdToggle(FD.countries, t.value, FD_MAX[FD.tab]); return fdDraw(); }
  if (t.matches('[data-fdphoto]')) { if (t.files[0]) fdSetPhoto(t.files[0]); return; }
  if (t.matches('[data-fdauto]')) return fdTry(async () => { if (t.checked && !await confirmDialog('Włączyć comiesięczne odświeżanie portali dla całej Europy i USA? Koszt AI idzie z Twojego limitu.', 'Włącz')) { t.checked = false; return; } await fdPortalsLoad({ auto: t.checked }); });
  if (t.matches('[data-fds]')) { FD.src[t.dataset.fds] = t.checked; return; }
  if (t.matches('[data-fdrun]') && t.value) return fdTry(async () => { FD.run = await fdCall('run', { id: Number(t.value) }); FD.sel.clear(); fdDrawRun(); });
  if (t.matches('[data-fdaf]')) { FD.arch[t.dataset.fdaf] = t.value; FD.arch.page = 0; return fdTry(fdArchLoad); }
  if (t.matches('[data-fdac]')) { FD.arch.contact = t.checked; FD.arch.page = 0; return fdTry(fdArchLoad); }
  if (t.matches('[data-fdsel]')) { const id = Number(row.dataset.fdl); if (t.checked) FD.sel.add(id); else FD.sel.delete(id); return fdRefresh(); }
  if (t.matches('[data-fdall]')) { const L = FD.tab === 'arch' ? FD.list.leads : FD.run.leads; L.forEach((l) => (t.checked ? FD.sel.add(l.id) : FD.sel.delete(l.id))); return fdRefresh(); }
});
