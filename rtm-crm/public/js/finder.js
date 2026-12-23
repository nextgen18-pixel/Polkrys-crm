'use strict';
/* Wyszukiwarka kontaktów: firmy, przetargi, targi, archiwum i nauka z ocen. Ten sam plik w obu CRM-ach; silnik jest w panelu (finder.js). */
const FD = { tab: 'firms', text: '', countries: [], places: [], plz: -1, city: '', products: [], buyers: [], min: 20, max: 40, src: { google: true, maps: true, registry: true, portals: true, customs: false }, map: 'eu', cfg: null, run: null, sel: new Set(), arch: { q: '', country: '', status: '', list: 'none', color: '', top: false, lock: false, bad: false, contact: false, page: 0 }, twho: [], openRow: new Set(), list: null, tw: '', tenders: null, fairs: null, fq: '', photo: '', web: null, portals: null, busy: '', err: '', via: localStorage.getItem('fd_via') === 'kris' ? 'kris' : 'claude', edit: {} };
const FD_TABS = [['firms', 'Firmy'], ['tenders', 'Przetargi'], ['fairs', 'Targi'], ['portals', 'Portale'], ['arch', 'Kontakty'], ['learn', 'Nauka']];
const FD_MAX = { firms: 6, fairs: 6, portals: 6, tenders: 40 };
const FD_COL = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
const fdCap = () => (FD.via === 'claude' ? 300 : 150);
/** własny przedział liczby firm: porządkuje kolejność i granice, pamięta na tym urządzeniu */
function fdRange() { const n = (v, d) => Math.max(1, Math.min(fdCap(), Math.round(Number(v)) || d)); const a = n(FD.min, 20); const b = n(FD.max, 40); FD.min = Math.min(a, b); FD.max = Math.max(a, b); document.querySelectorAll('[data-fdn]').forEach((i) => { i.value = FD[i.dataset.fdn]; }); localStorage.setItem('fd_n', `${FD.min}-${FD.max}`); }
{ const m = /^(\d+)-(\d+)$/.exec(localStorage.getItem('fd_n') || ''); if (m) { FD.min = Number(m[1]); FD.max = Number(m[2]); } }
const fdBusy = (x) => ['running', 'order'].includes(x?.state);
const FD_WHY = ['konkurencja', 'inna branża', 'za mała firma', 'zły kraj', 'dane nieaktualne', 'nie mamy dla nich produktu'];
const FD_NOTE = ['Wysłana prośba o kontakt', 'Dzwoniłem, brak odpowiedzi', 'Zainteresowani', 'Wysłana oferta', 'Oddzwonić później'];
const fdCall = (what, body = {}) => api(`/api/kris/finder/${what}`, { method: 'POST', body, keepalive: false });
const fdFlag = (c) => (/^[A-Z]{2}$/.test(c || '') ? String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt(0))) : '');
const fdHttp = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
const fdDay = (d) => (/^\d{4}-\d\d-\d\d/.test(d || '') ? d.slice(0, 10).split('-').reverse().join('.') : '–');
const fdMap = () => new Promise((ok, no) => { if (window.FMAP) return ok(); const s = document.createElement('script'); s.src = '/js/fmap.js'; s.onload = ok; s.onerror = () => no(new Error('Nie udało się wczytać mapy – odśwież stronę')); document.head.append(s); });
/** CRM ograniczony do jednego kraju (RTM: Polska): zamiast mapy świata jest mapa Polski z miastami – plpick.js */
const fdHome = () => FD.cfg?.home || '';
const fdName = (c) => window.FMAP?.names[c] || c;

async function renderFinder(v) {
  v.innerHTML = '<div class="fd" id="fd"><p class="m">Wczytuję…</p></div>';
  await fdLoad(); await (fdHome() ? plLoad() : fdMap());
  if (S.view !== '__find') return;
  if (!FD.run && FD.cfg.runs[0]) FD.run = await fdCall('run', { id: FD.cfg.running || FD.cfg.runs[0].id }).catch(() => null);
  if (S.view !== '__find') return;
  fdDraw(); if (fdBusy(FD.run)) fdPoll(); if (FD.cfg.best?.state === 'running') fdBestPoll();
}
async function fdLoad() { FD.cfg = await api('/api/kris/finder'); FD.cfg.setup.legend = S.cfg.clientLegend; if (fdHome()) { FD.countries = [fdHome()]; FD.src.customs = false; } }
const fdHost = () => document.getElementById('fd');
let fdTimer = null;
function fdPoll() {
  clearTimeout(fdTimer);
  fdTimer = setTimeout(async () => {
    if (S.view !== '__find' || !fdBusy(FD.run)) return;
    try { const old = FD.run; const r = await fdCall('run', { id: old.id }); if (FD.run?.id !== old.id) return; FD.run = r; if (r.state !== old.state) await fdLoad(); if (FD.tab === 'firms' && S.view === '__find' && (r.state !== 'order' || old.state !== 'order' || r.step !== old.step || r.leads.length !== old.leads.length)) fdDrawRun(); if (r.state === 'done') toast(`Wyszukiwanie zakończone: ${r.leads.length} firm`); } catch { /* chwilowy brak połączenia */ }
    if (fdBusy(FD.run)) fdPoll();
  }, FD.run?.state === 'order' ? 5000 : 2500);
}
/* ---------- kto szuka: Claude z abonamentu (zlecenie przez konektor) albo Kris (limit AI) ---------- */
const fdVia = () => `<div class="fd-via"><span class="fd-gl">Kto szuka</span><div class="seg"><button type="button" data-fdv="claude" class="${FD.via === 'claude' ? 'on' : ''}">Claude</button><button type="button" data-fdv="kris" class="${FD.via === 'kris' ? 'on' : ''}">${esc(fdKris())}</button></div><span class="m small">${FD.via === 'claude' ? `Z Twojego abonamentu Claude, bez tokenów asystenta ${esc(fdKris())}. Dostaniesz gotowy prompt do wklejenia, a wyniki wrócą tutaj.` : `Szuka od razu, bez wychodzenia z CRM-u. Koszt AI idzie z Twojego limitu.${FD.cfg.usage.limit ? ` Zużyte: ${FD.cfg.usage.used.toFixed(2).replace('.', ',')} z ${FD.cfg.usage.limit} $.` : ''}`}</span></div>`;
const fdKris = () => 'Kris';
const fdWay = () => (FD.via === 'claude' ? { via: 'claude' } : {});
/** ramka zlecenia: gotowy prompt, kopiowanie i otwarcie Claude; o = { id, prompt, step, n } */
function fdOrder(o) {
  const url = localStorage.getItem('fd_claude') || ''; const app = localStorage.getItem('fd_app') === '1'; const got = o.step && o.step !== 'Czeka na Claude';
  return `<div class="card glass fd-box fd-order" data-fdord="${o.id}"><h3>${got ? '<i class="fd-spin"></i> ' : ''}Zlecenie nr ${o.id} dla Claude</h3><p class="small">${got ? `${esc(o.step)}. Wyniki pojawią się tutaj same.` : '1. Naciśnij „Kopiuj i otwórz Claude”. 2. Wklej prompt (Ctrl+V), jeśli nie ma go już w polu. 3. Wyślij. Wyniki wrócą tutaj same.'}</p>
    <textarea data-fdprompt rows="${got ? 4 : 14}" aria-label="Prompt dla Claude">${esc(FD.edit[o.id] ?? o.prompt)}</textarea>
    <div class="fd-go"><button type="button" class="btn pri" data-fdb="gocl">Kopiuj i otwórz Claude</button><button type="button" class="btn" data-fdb="copy">Tylko kopiuj</button><button type="button" class="btn ghost" data-fdb="cancel">${o.n ? 'Zakończ z tym, co jest' : 'Anuluj zlecenie'}</button></div>
    <details data-k="cl"><summary>Gdzie otwierać Claude</summary><label class="field"><span>Adres Twojego projektu w Claude (zapamiętam na tym urządzeniu)</span><input type="url" data-fdurl value="${esc(url)}" placeholder="https://claude.ai/project/…"></label><label class="fd-k"><input type="checkbox" data-fdapp ${app ? 'checked' : ''}><span>Otwieraj w aplikacji Claude na komputerze<small>Bez zaznaczenia: w przeglądarce, a na telefonie w aplikacji, jeśli ją masz.</small></span></label><p class="m small">W projekcie trzeba wkleić prompt ręcznie. Konektor w Claude musi być zalogowany tym samym kontem CRM, na którym teraz jesteś.</p></details></div>`;
}
const FD_PROJ = /^https:\/\/claude\.ai\/project\/([0-9a-z-]{8,64})(?:[/?#].*)?$/i;
function fdClaudeUrl(t) {
  const app = localStorage.getItem('fd_app') === '1'; const m = FD_PROJ.exec(localStorage.getItem('fd_claude') || ''); const base = app ? 'claude://claude.ai' : 'https://claude.ai'; if (m) return `${base}/project/${m[1]}`;
  const q = encodeURIComponent(t); return `${base}/new${t.length < 13500 && (app || q.length < 12000) ? `?q=${q}` : ''}`;
}
function fdCopy(el, open) { // kopiowanie i otwarcie w jednym kliknięciu, bez czekania – inaczej przeglądarka blokuje nowe okno
  const t = el.value; const done = () => toast(open ? 'Prompt skopiowany – wklej go w Claude i wyślij' : 'Prompt skopiowany'); const old = () => { el.focus(); el.select(); if (document.execCommand('copy')) done(); else toast('Zaznacz tekst i skopiuj go ręcznie (Ctrl+C)', true); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(t).then(done, old); else old();
  if (open) { const u = fdClaudeUrl(t); if (u.startsWith('claude:')) location.href = u; else window.open(u, '_blank', 'noopener'); }
}
function fdDraw() {
  const h = fdHost(); if (!h) return;
  h.innerHTML = `<div class="fd-tabs seg wrap" role="tablist">${FD_TABS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${FD.tab === k}" data-fdt="${k}" class="${FD.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${FD.err ? `<p class="error">${esc(FD.err)}</p>` : ''}<div data-fdbody>${{ firms: fdFirms, tenders: fdTenders, fairs: fdFairs, portals: fdPortals, arch: fdArch, learn: fdLearn }[FD.tab]()}</div>`;
  if (FD.tab === 'firms') { if (fdHome()) plDraw(); fdDrawRun(); }
}
const fdPick = (o, f) => Object.fromEntries(Object.entries(o).filter(([k]) => f(k)));
const fdChips = (map, on, at) => Object.entries(map).map(([k, l]) => `<button type="button" class="fd-c ${on.includes(k) ? 'on' : ''}" aria-pressed="${on.includes(k)}" ${at}="${k}">${esc(l)}</button>`).join('');
function fdMapHtml(max) {
  if (fdHome()) return FD.tab === 'firms' ? plHtml() : '';
  const M = window.FMAP; const has = new Set([...FD.cfg.registries, ...FD.cfg.tenderCountries]);
  return `<div class="card glass fd-box"><div class="fd-h"><h3>Kraj <span class="m small">kliknij na mapie (do ${max})</span></h3><div class="seg"><button type="button" data-fdm="eu" class="${FD.map === 'eu' ? 'on' : ''}">Europa</button><button type="button" data-fdm="world" class="${FD.map === 'world' ? 'on' : ''}">Świat</button></div></div>
    <svg class="fd-map" viewBox="0 0 ${M.w} ${M.h}" role="group" aria-label="Mapa krajów">${Object.entries(M[FD.map]).map(([c, d]) => `<path d="${d}" data-fdc="${c}" class="${FD.countries.includes(c) ? 'on' : has.has(c) ? 'has' : ''}"><title>${esc(fdName(c))}</title></path>`).join('')}</svg>
    <div class="fd-sel">${FD.countries.map((c) => `<button type="button" class="fd-c on" data-fdc="${c}" title="Usuń">${fdFlag(c)} ${esc(fdName(c))} ✕</button>`).join('')}<select data-fdadd aria-label="Dodaj kraj z listy"><option value="">＋ kraj z listy</option>${Object.entries(M.names).sort((a, b) => a[1].localeCompare(b[1], 'pl')).map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('')}</select></div>
    <p class="m small fd-leg"><i class="has"></i>otwarty rejestr firm lub przetargów <i></i>internet, Google, targi</p></div>`;
}
function fdFirms() {
  const c = FD.cfg; const sw = (k, l, d, off) => `<label class="fd-k ${off ? 'off' : ''}"><input type="checkbox" data-fds="${k}" ${FD.src[k] && !off ? 'checked' : ''} ${off ? 'disabled' : ''}><span>${l}<small>${d}</small></span></label>`;
  return `<div class="card glass fd-ask"><label class="field"><span>Napisz, kogo szukasz, albo dodaj zdjęcie produktu</span><textarea data-fdx rows="2" maxlength="1500" placeholder="${fdHome() ? 'np. Szukam hurtowni i restauracji, które kupią pudełka na wynos' : 'np. Szukam hurtowni we Francji, które kupią talerze i tacki papierowe'}">${esc(FD.text)}</textarea></label>${FD.photo ? `<div class="fd-ph"><img src="${FD.photo}" alt="Zdjęcie produktu"><span class="small">Rozpoznam produkt ze zdjęcia i poszukam firm, które go kupują lub sprzedają.</span><button type="button" class="btn ghost sm" data-fdb="nophoto">Usuń zdjęcie</button></div>` : ''}
    ${fdVia()}<div class="fd-go"><button type="button" class="btn pri" data-fdb="search">${FD.via === 'claude' ? 'Przygotuj prompt dla Claude' : 'Szukaj'}</button><label class="btn fd-file">${FD.photo ? 'Zmień zdjęcie' : 'Dodaj zdjęcie'}<input type="file" accept="image/*" data-fdphoto hidden></label><div class="fd-n2"><span>Ile firm: od</span><input type="number" inputmode="numeric" data-fdn="min" min="1" max="${fdCap()}" value="${FD.min}" aria-label="Najmniej firm"><span>do</span><input type="number" inputmode="numeric" data-fdn="max" min="1" max="${fdCap()}" value="${FD.max}" aria-label="Najwięcej firm"></div>
    <span class="m small">Najwyżej ${fdCap()}. ${FD.via === 'claude' ? 'Im więcej firm, tym dłużej szuka Claude.' : 'Im więcej firm, tym dłużej i drożej.'} Możesz też wkleić link do listy wystawców albo katalogu.</span></div></div>
    <details class="fd-more" ${FD.open ?? matchMedia('(min-width:900px)').matches ? 'open' : ''}><summary>${fdHome() ? 'Miasto' : 'Kraj'}, produkt i odbiorca</summary><div class="fd-g">${fdMapHtml(6)}<div class="card glass fd-box">
      <h3>Produkt</h3><div class="fd-cs">${fdChips(c.products, FD.products, 'data-fdp')}</div><h3>Kogo szukam</h3><p class="m small">${FD.buyers.length ? 'Pokażę tylko zaznaczone rodzaje firm.' : 'Bez zaznaczenia: wszyscy pasujący. Zaznacz, żeby szukać tylko wybranych.'}</p>
      <span class="fd-gl">Gastronomia i detal</span><div class="fd-cs">${fdChips(fdPick(c.buyers, (k) => c.retail.includes(k)), FD.buyers, 'data-fdu')}</div><span class="fd-gl">Hurt i sklepy</span><div class="fd-cs">${fdChips(fdPick(c.buyers, (k) => !c.retail.includes(k) && !c.food?.includes(k)), FD.buyers, 'data-fdu')}</div>${c.food?.length ? `<span class="fd-gl">Producenci żywności</span><div class="fd-cs">${fdChips(fdPick(c.buyers, (k) => c.food.includes(k)), FD.buyers, 'data-fdu')}</div>` : ''}
      ${fdHome() ? '' : `<label class="field"><span>Miasto lub region (niekonieczne)</span><input type="text" data-fdcity value="${esc(FD.city)}" maxlength="80"></label>`}
      <h3>Gdzie szukać</h3><div class="fd-ks">${sw('portals', 'Portale i listy wystawców', 'katalogi branżowe, targi')}${sw('google', fdHome() ? 'Google w Polsce' : 'Google tego kraju', c.sources.google ? `${c.sources.googleUsed} z ${c.sources.googleLimit} zapytań w miesiącu` : 'brak klucza – szuka sama wyszukiwarka AI', !c.sources.google)}${sw('maps', 'Google Maps', c.sources.maps ? 'do miesięcznego limitu' : 'brak klucza', !c.sources.maps)}${fdHome() ? '' : sw('registry', 'Rejestry firm', `${c.registries.length} krajów Europy`)}${fdHome() ? '' : sw('customs', 'Bazy celne: import do USA', 'ImportYeti: firmy, które już sprowadzają takie produkty statkiem')}${FD.src.customs ? `<p class="m small">Sprawdź też sam, za darmo: ${(FD.products.filter((k) => c.customs[k]).length ? FD.products.filter((k) => c.customs[k]) : ['talerze']).map((k) => `<a href="https://www.importyeti.com/search?q=${encodeURIComponent(c.customs[k])}" target="_blank" rel="noopener noreferrer">${esc(c.customs[k])}</a>`).join(', ')}</p>` : ''}</div></div></div></details>
    <div id="fd-run"></div>${fdWatch()}`;
}
function fdWatch() {
  const w = FD.cfg.watch; if (!w.length) return '';
  return `<div class="card glass fd-box"><h3>Zapisane wyszukiwania</h3>${w.map((x) => `<div class="fd-wr"><div class="fd-n"><span>${esc(x.title)}${x.due ? ' <span class="pill yellow">Minął miesiąc</span>' : ''}</span><span class="m small">Ostatnio: ${x.last ? new Date(x.last).toLocaleDateString('pl-PL') : '–'}${x.fresh != null ? `, nowych firm: ${x.fresh}` : ''}</span></div><div class="fd-b"><button type="button" class="btn sm pri" data-fdwa="${x.id}">Szukaj ponownie</button>${x.run ? `<button type="button" class="btn sm" data-fdopen="${x.run}">Pokaż ostatnie</button>` : ''}<button type="button" class="btn ghost sm" data-fdwx="${x.id}">Usuń</button></div></div>`).join('')}</div>`;
}
function fdDrawRun() {
  const h = document.getElementById('fd-run'); if (!h) return; const r = FD.run; const old = FD.cfg.runs.filter((x) => x.id !== r?.id);
  const hist = old.length ? `<label class="fd-old m small">Wcześniejsze wyszukiwania <select data-fdrun><option value="">wybierz</option>${old.map((x) => `<option value="${x.id}">${new Date(x.at).toLocaleDateString('pl-PL')} – ${esc(x.text.slice(0, 60))} (${x.n})</option>`).join('')}</select></label>` : '';
  if (!r) { h.innerHTML = hist; return; }
  const s = r.stats; const run = r.state === 'running'; const n = r.leads.length;
  if (r.state === 'order') { const op = [...h.querySelectorAll('details[open]')].map((d) => d.dataset.k); h.innerHTML = fdOrder({ id: r.id, prompt: r.prompt, step: r.step, n }) + (n ? fdBar(r.leads, 'run') + fdRows(r.leads) : '') + hist; if (op.includes('cl')) h.querySelector('[data-k=cl]').open = true; return; }
  const open = [...h.querySelectorAll('details[open]')].map((d) => d.dataset.k);
  h.innerHTML = `<div class="card glass fd-box" aria-live="polite"><div class="fd-h"><h3>${run ? '<i class="fd-spin"></i> ' : ''}${esc(r.text.slice(0, 160))}</h3>${run ? '<button type="button" class="btn sm" data-fdb="stop">Przerwij</button>' : r.state === 'done' && n && !r.params.watch && !FD.cfg.watch.some((x) => x.run === r.id) ? '<button type="button" class="btn sm" data-fdb="watch">Zapisz wyszukiwanie</button>' : ''}</div>
    ${r.params.photo && r.params.product ? `<p class="small">Produkt ze zdjęcia: <b>${esc(r.params.product)}</b></p>` : ''}${(r.params.only || []).length ? `<p class="small">Tylko: ${esc(r.params.only.map((k) => FD.cfg.kinds[k] || k).join(', '))}</p>` : ''}
    <p class="m small">${run ? `${esc(r.step)} · ${r.seconds} s. Możesz wyjść z tej strony, wynik się zapisze.` : `Ostatnie wyszukiwanie: ${n} firm${r.params.watch ? `, nowych: ${r.leads.filter((l) => l.fresh).length}` : ''}. Sprawdzone strony: ${s.sites || 0}, odrzucone jako niepasujące: ${s.rejected || 0}${s.known ? `, pominięte po wcześniejszych ocenach: ${s.known}` : ''}${s.again ? `, już były w archiwum: ${s.again}` : ''}. Czas ${Math.max(1, Math.round(r.seconds / 60))} min${r.usd ? `, koszt AI ${r.usd.toFixed(2).replace('.', ',')} $` : ', bez kosztu AI w CRM'}.`}</p>
    ${r.error ? `<p class="error">${esc(r.error)}</p>` : ''}${(s.warn || []).length ? `<p class="m small">Nie wszystko się udało: ${esc(s.warn.slice(0, 4).join('; '))}</p>` : ''}
    ${r.plan.length ? `<details data-k="plan" ${open.includes('plan') ? 'open' : ''}><summary>Zlecenie, które napisał Kris</summary>${r.plan.map((k) => `<div class="fd-plan"><b>${fdFlag(k.code)} ${esc(k.country)}</b><p>${esc(k.prompt)}</p><p class="m small">Słowa: ${esc(k.words.join(', '))}</p><p class="m small">Hasła: ${esc([...k.queries, ...k.portals].join(' | '))}</p></div>`).join('')}</details>` : ''}
    ${(s.portals || []).length ? `<details data-k="por" ${open.includes('por') ? 'open' : ''}><summary>Portale i listy firm (${s.portals.length})</summary><ul class="fd-por">${s.portals.map((p) => `<li><a href="${esc(fdHttp(p.url))}" target="_blank" rel="noopener noreferrer">${esc(p.name)}</a> ${p.read ? '<span class="m small">przeczytany</span>' : p.lock ? '<span class="m small">wymaga konta albo blokuje automaty, otwórz ręcznie</span>' : `<button type="button" class="btn ghost sm" data-fdread="${esc(p.url)}">Wypisz firmy</button>`}</li>`).join('')}</ul></details>` : ''}</div>
    ${n ? fdBar(r.leads, 'run') + fdRows(r.leads) : run ? '' : `<div class="empty card glass">Nie znalazłem pasujących firm. Spróbuj innego produktu, ${fdHome() ? 'miasta' : 'kraju'} albo większej liczby firm.</div>`}${hist}`;
}
function fdBar(list, from) {
  const n = fdPicked(list).length; const b = FD.cfg.best; const run = b?.state === 'running'; const bad = from === 'arch' && FD.arch.bad;
  return `<div class="card glass fd-box fd-tools"><div class="fd-bar"><button type="button" class="btn sm ${n ? '' : 'pri'}" data-fdb="best" data-from="${from}" ${run ? 'disabled' : ''}>${run ? `<i class="fd-spin"></i> ${esc(b.step || 'Kris wybiera')}…` : bad ? 'Kris: sprawdź pod nowy produkt' : `Kris: wybierz najważniejsze${n > 1 ? ` z ${n} zaznaczonych` : ''}`}</button><button type="button" class="btn sm" data-fdx-xls="${from}">Pobierz Excel</button><button type="button" class="btn ghost sm" data-fdb="legend">Kolory i listy</button>${fdLegend(list)}</div>
    ${b?.state === 'error' ? `<p class="error">${esc(b.error)}</p>` : b?.state === 'done' && b.bad !== bad ? '' : b?.state === 'done' && bad ? `<p class="m small">${b.found ? `Firmy, które mogą kupować nowy produkt: ${b.found}. Są na górze, z wyjaśnieniem.` : 'Żadna z odrzuconych firm nie pasuje do tego produktu.'}${b.usd ? ` Koszt AI ${b.usd.toFixed(2).replace('.', ',')} $.` : ''}</p>` : b?.state === 'done' ? `<p class="m small">Kris wybrał ${b.found} firm i przeniósł je na górę${b.usd ? `. Koszt AI ${b.usd.toFixed(2).replace('.', ',')} $` : ''}.${b.noSite ? ` Bez opisu, bo strona się nie otworzyła: ${b.noSite}.` : ''}</p>` : ''}
    <div class="fd-bar"><label class="fd-all"><input type="checkbox" data-fdall ${n && n === list.length ? 'checked' : ''}> Zaznacz wszystkie</label>${list.some((l) => l.top) ? '<button type="button" class="btn ghost sm" data-fdb="seltop">Zaznacz wybrane przez Krisa</button>' : ''}${n ? `<span class="m small">Zaznaczone: ${n}</span>${bad ? '<button type="button" class="btn sm pri" data-fdb="many-back">Przywróć</button>' : '<button type="button" class="btn sm pri" data-fdb="many-crm">Przenieś do CRM</button>'}<button type="button" class="btn sm" data-fdb="many-note">Dodaj notatkę</button><button type="button" class="btn sm" data-fdb="many-list">Przenieś na listę</button><button type="button" class="btn sm" data-fdb="many-color">Oznacz kolorem</button><button type="button" class="btn sm apollo-btn" data-fdb="many-apollo">Apollo po kolei</button>` : ''}</div></div>`;
}
const fdPicked = (list) => list.filter((l) => FD.sel.has(l.id));
const fdLeads = () => (FD.tab === 'arch' ? FD.list?.leads : FD.run?.leads) || [];
const fdLegend = (list) => { const u = FD_COL.filter((c) => list.some((l) => l.color === c)); return u.length ? `<span class="fd-lg">${u.map((c) => `<span class="small"><i class="fd-dot c-${c}"></i>${esc(FD.cfg.setup.legend[c])}</span>`).join('')}</span>` : ''; };
const fdListName = (id) => FD.cfg.setup.lists.find((x) => x.id === id)?.name || '';
/** ogłoszenie ukryte: co odblokować i gdzie */
const fdLock = (t, url, why) => `<div class="fd-i fd-lock"><p><b>Do odblokowania:</b> ${esc(t)}</p>${why ? `<p><b>Dlaczego warto:</b> ${esc(why)}</p>` : ''}${fdHttp(url) ? `<a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Otwórz ogłoszenie</a>` : ''}</div>`;
function fdInfo(l) {
  const i = l.info; if (!i) return ''; const r = [['Czym się zajmuje', i.opis], ['Skala', i.skala], ['Z naszej branży', i.sprzedaje], ['Z czym zadzwonić', i.propozycja], ['Kogo szukać', i.stanowisko]].filter((x) => x[1]);
  return `<div class="fd-i">${i.dlaczego ? `<p><b>Dlaczego ważna:</b> ${esc(i.dlaczego)}</p>` : ''}${r.length ? `<dl>${r.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}</div>`;
}
/** firma już widoczna w CRM-ie tej osoby: po stronie albo nazwie */
function fdInCrm(l) {
  if (l.crmId) return l.crmId; const d = (u) => String(u || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]; const w = d(l.website); const nm = fold(l.name);
  return (S.clients || []).find((c) => (w && d(c.website) === w) || fold(c.name) === nm || (c.company && fold(c.company) === nm))?.id || null;
}
/** szybkie notatki: schowane, rozwijają się po kliknięciu firmy */
const fdNDay = (t) => new Date(t).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
const fdNotes = (l) => `<div class="fd-nt" id="fd-nt-${l.id}">${l.notes.length ? `<ul>${l.notes.map((n) => `<li><span class="m small">${fdNDay(n.at)}</span><span>${esc(n.text)}</span><button type="button" class="btn ghost sm" data-fdnx="${n.id}" aria-label="Usuń notatkę">✕</button></li>`).join('')}</ul>` : ''}<div class="fd-cs">${FD_NOTE.map((t) => `<button type="button" class="fd-c" data-fdnq="${esc(t)}">${esc(t)}</button>`).join('')}</div><div class="fd-bar"><input type="text" data-fdnt maxlength="500" placeholder="Własna notatka" aria-label="Własna notatka"><button type="button" class="btn sm" data-fda="note">Zapisz</button></div></div>`;
function fdRows(list) {
  return `<div class="fd-l">${list.map((l) => {
    const crm = fdInCrm(l); const bad = l.rating < 0; const on = FD.openRow.has(l.id); const st = l.status === 'client' ? 'Klient' : l.status === 'lead' ? 'Potencjalny klient' : crm ? 'Już w CRM' : '';
    return `<article class="card glass fd-r ${bad ? 'bad' : ''} ${l.color ? `c-${l.color}` : ''}" data-fdl="${l.id}"><input type="checkbox" data-fdsel ${FD.sel.has(l.id) ? 'checked' : ''} aria-label="Zaznacz ${esc(l.name)}">
      <div class="fd-n"><b>${l.top ? `<span class="fd-top" title="Wybór Krisa, miejsce ${l.top}">★ ${l.top}</span> ` : ''}${fdHttp(l.website) ? `<a href="${esc(l.website)}" target="_blank" rel="noopener noreferrer">${esc(l.name)}</a>` : esc(l.name)}</b><span class="m small">${fdFlag(l.country)} ${esc([l.countryName, l.city, l.kindName].filter(Boolean).join(' · '))}</span><span class="fd-w"><i class="fd-fit f${l.fit}" title="Dopasowanie ${l.fit} z 3"></i>${esc(l.reason)}</span>${l.lock || l.color || l.list || bad ? `<span class="fd-lg">${bad ? `<span class="pill red">Odrzucona${l.why ? `: ${esc(l.why)}` : ''}</span>` : ''}${l.lock ? '<span class="pill yellow">Za paywallem</span>' : ''}${l.color ? `<span class="small"><i class="fd-dot c-${l.color}"></i>${esc(FD.cfg.setup.legend[l.color])}</span>` : ''}${l.list ? `<span class="pill grey">${esc(fdListName(l.list))}</span>` : ''}</span>` : ''}</div>
      <div class="fd-ct">${l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : '<span class="m">brak e-maila</span>'}${l.phone ? `<a href="tel:${esc(l.phone.replace(/[^\d+]/g, ''))}">${esc(l.phone)}</a>` : '<span class="m">brak telefonu</span>'}${l.person ? `<span>${esc(l.person)}${l.role ? `<span class="m">, ${esc(l.role)}</span>` : ''}</span>` : ''}</div>
      ${l.lock ? fdLock(l.lock, l.sources[0]?.url) : ''}${fdInfo(l)}<div class="fd-s m small">Znaleziono: ${l.sources.map((s) => (fdHttp(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a>` : esc(s.label))).join(', ') || '–'}</div>${on ? fdNotes(l) : ''}
      <div class="fd-b"><span class="fd-rate"><button type="button" class="${l.rating > 0 ? 'on' : ''}" data-fdr="1" aria-label="Dobry kontakt" title="Dobry kontakt">👍</button><button type="button" class="${bad ? 'on no' : ''}" data-fdr="-1" aria-label="Zły kontakt" title="${bad ? 'Cofnij odrzucenie' : 'Zły kontakt: do odrzuconych'}">👎</button></span>
        ${l.fresh && FD.tab === 'firms' && FD.run?.params.watch ? '<span class="pill green">Nowa</span>' : ''}${st ? `<span class="pill blue">${st}</span>` : ''}${crm ? `<button type="button" class="btn sm" data-fdo="${crm}">Otwórz kartę</button>` : bad ? '<button type="button" class="btn sm" data-fda="back">Przywróć</button>' : '<button type="button" class="btn sm pri" data-fda="add">Przenieś do CRM</button>'}<button type="button" class="btn sm" data-fda="notes" aria-expanded="${on}" ${on ? `aria-controls="fd-nt-${l.id}"` : ''}>Notatki${l.notes.length ? ` (${l.notes.length})` : ''} ${on ? '▴' : '▾'}</button>${bad ? '' : `<button type="button" class="btn sm apollo-btn" data-fda="apollo">Szukaj w Apollo</button><button type="button" class="btn ghost sm" data-fda="tag">Kolor, lista</button>${l.lock ? '<button type="button" class="btn ghost sm" data-fda="open">Odblokowane</button>' : ''}<button type="button" class="btn ghost sm" data-fda="edit">Popraw</button>`}</div>${!on && l.notes.length ? `<div class="fd-nl small"><span class="m">${fdNDay(l.notes[0].at)}</span> ${esc(l.notes[0].text)}</div>` : ''}</article>`;
  }).join('')}</div>`;
}
const fdTRow = (x, at) => `<article class="card glass fd-t"><div class="fd-n"><b><a href="${esc(fdHttp(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.title || x.id)}</a></b><span class="m small">${fdFlag(x.country)} ${esc([x.buyer, x.city, x.countryName].filter(Boolean).join(' · '))}</span>${x.lock ? `<span class="fd-lg"><span class="pill yellow">Za paywallem</span></span>${fdLock(x.lock, x.url, x.why)}` : ''}</div><div class="fd-dl"><span class="m small">Termin ofert</span><b>${fdDay(x.deadline)}</b></div><div class="fd-b"><span class="m small">${esc(x.source)}</span><button type="button" class="btn sm" data-fdten="${at}">Zapisz zamawiającego</button></div></article>`;
function fdTenders() {
  const t = FD.tenders; const w = FD.web; const run = w?.state === 'running'; const cl = FD.via === 'claude'; const mx = cl ? 10 : 4; const home = fdHome(); const loc = (FD.portals?.portals || []).filter((x) => x.kind === 'tender' && FD.countries.includes(x.country));
  return `<div class="fd-g">${fdMapHtml(40)}<div class="card glass fd-box"><h3>Produkt</h3><div class="fd-cs">${fdChips(FD.cfg.products, FD.products, 'data-fdp')}</div>
    <h3>Kto zamawia</h3><div class="fd-cs">${fdChips(FD.cfg.tenderBuyers, FD.twho, 'data-fdw')}</div>${FD.twho.includes('hotele') ? '<p class="m small">Przetargi ogłaszają hotele i sanatoria państwowe i samorządowe. Prywatne hotele kupują przez grupy zakupowe: znajdziesz je w zakładce Portale oraz w zakładce Firmy.</p>' : ''}
    <label class="field"><span>Przedmiot zamówienia po polsku (niekonieczne)</span><input type="text" data-fdtw value="${esc(FD.tw)}" maxlength="200" placeholder="np. talerze papierowe"></label><p class="m small">${home ? 'Szukam tylko w Polsce. Źródła: BZP i TED (większe przetargi).' : `Wpisane słowa tłumaczę na języki wybranych krajów. Bez kraju szukam w całej Europie. Źródła: TED (Unia, Norwegia, Szwajcaria i inne), a dla mniejszych przetargów BZP (Polska), BOAMP (Francja), Contracts Finder (Anglia), simap (Szwajcaria), TenderNed (Holandia) i Prozorro (Ukraina).`}</p>
    <button type="button" class="btn pri" data-fdb="tenders" ${FD.busy ? 'disabled' : ''}>${FD.busy === 'tenders' ? 'Szukam…' : 'Szukaj przetargów'}</button>
    <button type="button" class="btn" data-fdb="web" ${run || !FD.countries.length || FD.countries.length > mx ? 'disabled' : ''}>${run ? 'Przeszukuję portale krajowe (1–4 min)…' : cl ? 'Prompt: portale krajowe' : 'Szukaj też na portalach krajowych'}</button><p class="m small">Portale krajowe: mniejsze przetargi, których nie ma w ${home ? 'BZP' : `TED, a także USA. Wybierz do ${mx} krajów`}.</p>${fdVia()}${w?.state === 'error' ? `<p class="error">${esc(w.error)}</p>` : ''}
    ${loc.length ? `<details><summary>Portale przetargowe ${home ? 'w Polsce' : 'w wybranych krajach'} (${loc.length})</summary><ul class="fd-por">${loc.map((x) => `<li>${fdFlag(x.country)} <a href="${esc(fdHttp(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a></li>`).join('')}</ul></details>` : ''}</div></div>
    ${w?.state === 'order' ? fdOrder({ id: w.run, prompt: w.prompt, step: w.step, n: w.found }) : ''}${w?.state === 'done' ? `<h3>Z portali krajowych: ${w.rows.length}</h3>${w.rows.length ? `<div class="fd-l">${w.rows.map((x, i) => fdTRow(x, `w${i}`)).join('')}</div><p class="m small">Znalezione przez AI. Sprawdź termin na stronie ogłoszenia.</p>` : '<div class="empty card glass">Na portalach krajowych nie widać teraz pasujących ogłoszeń.</div>'}` : ''}
    ${t ? `<p class="m small">Otwarte przetargi: ${t.total}${t.buyers?.length ? ` (${esc(t.buyers.join(', '))})` : ''}${t.total > t.tenders.length ? `, pokazuję ${t.tenders.length}` : ''}.${t.terms.length ? ` Szukane zwroty: ${esc(t.terms.join(', '))}.` : ''}${t.noSource.length ? ` Bez źródła urzędowego: ${esc(t.noSource.join(', '))} – użyj portali krajowych.` : ''}${t.warn.length ? ` Nie odpowiedziały: ${esc(t.warn.join('; '))}.` : ''}</p>
      ${t.tenders.length ? `<div class="fd-l">${t.tenders.map((x, i) => fdTRow(x, i)).join('')}</div>` : '<div class="empty card glass">Nie ma teraz otwartych przetargów dla tych kryteriów.</div>'}${t.past.length ? `<details><summary>Zakończone w ostatnich 18 miesiącach (${t.past.length}) – ci zamawiający mogą kupować ponownie</summary><div class="fd-l">${t.past.map((x, i) => fdTRow(x, `p${i}`)).join('')}</div></details>` : ''}` : ''}`;
}
function fdPortals() {
  const p = FD.portals; const run = p?.job?.state === 'running'; const f = (k) => (p?.portals || []).filter((x) => x.kind === k && (!FD.countries.length || FD.countries.includes(x.country) || !x.country));
  const col = (k, t) => { const l = f(k); return `<div class="card glass fd-box"><h3>${t} (${l.length})</h3><ul class="fd-por fd-pl">${l.map((x) => `<li><div class="fd-n"><span>${x.country ? fdFlag(x.country) : '🇪🇺'} <a href="${esc(fdHttp(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a>${x.isNew ? ' <span class="pill green">Nowy</span>' : ''}</span><span class="m small">${esc([x.countryName, x.note, x.ok ? '' : 'tylko ręcznie, blokuje automaty'].filter(Boolean).join(' · '))}</span></div>${p.admin ? `<button type="button" class="btn ghost sm" data-fdpx="${x.id}" aria-label="Usuń ${esc(x.name)}">✕</button>` : ''}</li>`).join('') || `<li class="m">${fdHome() ? 'Brak.' : 'Brak dla wybranych krajów.'}</li>`}</ul></div>`; };
  return `<div class="fd-g">${fdMapHtml(6)}<div class="card glass fd-box"><h3>Baza portali</h3><p class="m small">${fdHome() ? 'Polskie portale, do których zagląda wyszukiwarka.' : 'Po wybraniu kraju wyszukiwarka zagląda do tych portali. Bez wyboru widzisz wszystkie kraje.'}</p>
    <button type="button" class="btn pri" data-fdb="pfind" ${run ? 'disabled' : ''}>${run ? 'Szukam nowych portali (1–4 min)…' : `${FD.via === 'claude' ? 'Prompt: nowe portale' : 'Szukaj nowych portali'}${fdHome() ? '' : FD.countries.length ? ' w wybranych krajach' : ' w krajach najdawniej sprawdzanych'}`}</button>${fdVia()}${p?.job?.state === 'error' ? `<p class="error">${esc(p.job.error)}</p>` : p?.job?.state === 'done' ? `<p class="small">Dodane nowe portale: ${p.job.found}</p>` : ''}
    ${p ? `<p class="m small">${fdHome() ? '' : `Kraje sprawdzone w ostatnich 30 dniach: ${p.fresh} z ${p.total}. `}Czy portale nadal działają, sprawdzam sam co miesiąc, bez kosztu.</p>` : ''}
    <button type="button" class="btn sm" data-fdb="padd">Dodaj własny portal</button></div></div>${p?.job?.state === 'order' ? fdOrder({ id: p.job.run, prompt: p.job.prompt, step: p.job.step, n: p.job.found }) : ''}${p ? `<div class="fd-2">${col('trade', 'Branżowe')}${col('horeca', 'HoReCa')}${col('tender', 'Przetargowe')}${col('group', 'Grupy zakupowe')}${col('food', 'Producenci żywności')}</div>` : '<p class="m">Wczytuję…</p>'}`;
}
function fdFairs() {
  const f = FD.fairs; const run = f?.job?.state === 'running'; const list = (f?.fairs || []).filter((x) => !FD.countries.length || FD.countries.includes(x.country));
  return `<div class="fd-g">${fdMapHtml(6)}<div class="card glass fd-box"><h3>Targi branżowe</h3><p class="m small">Opakowania, gastronomia, cukiernictwo, hurt i przemysł spożywczy, na 18 miesięcy do przodu. Lista jest wspólna dla całej firmy.</p><label class="field"><span>Dodatkowo (niekonieczne)</span><input type="text" data-fdfq value="${esc(FD.fq)}" maxlength="300" placeholder="np. targi cukiernicze"></label>
    <button type="button" class="btn pri" data-fdb="fairs" ${run ? 'disabled' : ''}>${run ? 'Szukam targów (1–3 min)…' : FD.via === 'claude' ? 'Prompt: targi' : 'Szukaj targów'}</button>${fdVia()}${f?.job?.state === 'error' ? `<p class="error">${esc(f.job.error)}</p>` : ''}</div></div>
    ${f?.job?.state === 'order' ? fdOrder({ id: f.job.run, prompt: f.job.prompt, step: f.job.step, n: f.job.found }) : ''}${!f ? '<p class="m">Wczytuję listę…</p>' : list.length ? `<div class="fd-l">${list.map((x) => `<article class="card glass fd-t"><div class="fd-n"><b>${fdHttp(x.website) ? `<a href="${esc(x.website)}" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a>` : esc(x.name)}</b><span class="m small">${fdFlag(x.country)} ${esc([x.city, x.countryName, x.topic].filter(Boolean).join(' · '))}</span><span class="small">Rejestracja: ${esc(x.registration || 'brak informacji')}</span></div>
      <div class="fd-dl"><span class="m small">Termin</span><b>${x.from ? `${fdDay(x.from)}${x.to && x.to !== x.from ? ` – ${fdDay(x.to)}` : ''}` : 'data nieznana'}</b><span class="m small">${fdHttp(x.source) ? `<a href="${esc(x.source)}" target="_blank" rel="noopener noreferrer">źródło</a>, ` : ''}sprawdzono ${new Date(x.at).toLocaleDateString('pl-PL')}</span></div>
      <div class="fd-b">${fdHttp(x.exhibitors) ? `<button type="button" class="btn sm pri" data-fdread="${esc(x.exhibitors)}" data-c="${x.country}">Szukaj wśród wystawców</button>` : ''}</div></article>`).join('')}</div><p class="m small">Przed wyjazdem sprawdź termin na stronie organizatora.</p>` : `<div class="empty card glass">${run ? 'Szukam…' : `Nie ma jeszcze zapisanych targów. ${fdHome() ? 'Naciśnij' : 'Wybierz kraj i naciśnij'} niebieski przycisk.`}</div>`}`;
}
function fdArch() {
  const a = FD.arch; const l = FD.list; const f = l?.folders || FD.cfg.folders; const at = a.bad ? 'bad' : a.top ? 'top' : a.lock ? 'lock' : a.status || String(a.list || 'all'); const tab = (k, n, c, own) => `<button type="button" class="fd-c ${at === String(k) ? 'on' : ''}" data-fdfo="${k}">${own ? '📁 ' : ''}${esc(n)} <span class="m">${c}</span></button>`;
  return `<div class="card glass fd-box"><div class="fd-cs">${tab('none', 'Nieposegregowane', f.none)}${tab('top', 'Wybór Krisa', f.top)}${tab('lock', 'Do odblokowania', f.lock)}${f.lists.map((x) => tab(x.id, x.name, x.n, true)).join('')}${tab('lead', 'Potencjalni klienci', f.lead)}${tab('client', 'Klienci', f.client)}${tab('all', 'Wszystkie', f.all)}${tab('bad', 'Odrzucone', f.bad)}<button type="button" class="btn ghost sm" data-fdb="newlist">+ Nowa lista</button></div>
    <div class="fd-bar"><input type="search" data-fdaq value="${esc(a.q)}" placeholder="Szukaj: firma, miasto, e-mail…" aria-label="Szukaj w kontaktach"><select data-fdaf="country" aria-label="Kraj"><option value="">Każdy kraj</option>${(l?.countries || []).map((c) => `<option value="${c.c}" ${a.country === c.c ? 'selected' : ''}>${esc(c.name)} (${c.n})</option>`).join('')}</select>
    <select data-fdaf="color" aria-label="Kolor"><option value="">Każdy kolor</option>${FD_COL.map((c) => `<option value="${c}" ${a.color === c ? 'selected' : ''}>${esc(FD.cfg.setup.legend[c])}</option>`).join('')}</select><label class="fd-all"><input type="checkbox" data-fdac ${a.contact ? 'checked' : ''}> tylko z e-mailem lub telefonem</label></div>${a.bad ? '<p class="m small">Firmy z kciukiem w dół. Nie wracają w nowych wyszukiwaniach, ale zostają tu na stałe. Gdy macie nowy produkt, Kris sprawdzi, kto mógłby go kupować. „Przywróć” oddaje firmę do kontaktów.</p>' : ''}</div>
    ${!l ? '<p class="m">Wczytuję…</p>' : l.leads.length ? `<p class="m small">Kontakty: ${l.total}</p>${fdBar(l.leads, 'arch')}${fdRows(l.leads)}${l.total > 60 ? `<div class="fd-bar"><button type="button" class="btn sm" data-fdpg="-1" ${a.page ? '' : 'disabled'}>Poprzednie</button><span class="m small">${a.page * 60 + 1}–${Math.min(l.total, (a.page + 1) * 60)} z ${l.total}</span><button type="button" class="btn sm" data-fdpg="1" ${(a.page + 1) * 60 < l.total ? '' : 'disabled'}>Następne</button></div>` : ''}` : `<div class="empty card glass">${at === 'none' ? 'Wszystko posegregowane. Trafia tu każda nowa firma z wyszukiwania.' : a.bad ? 'Nie ma tu odrzuconych firm. Trafiają tu po kliknięciu kciuka w dół.' : 'Nie ma tu kontaktów.'}</div>`}`;
}
function fdLearn() {
  const L = FD.cfg.learned; const n = L.good + L.bad;
  return `<div class="card glass fd-box"><h3>Czego nauczyła się wyszukiwarka</h3><p>Dobre kontakty: <b>${L.good}</b>, złe: <b>${L.bad}</b>. Dodanie firmy do CRM liczy się jako dobra ocena.</p>
    <p class="m small">Oceny są wspólne dla całej firmy. Źle oceniona firma nie pojawi się w następnych wyszukiwaniach. ${n < 10 ? `Po 10 ocenach powstaną pierwsze zasady (brakuje ${10 - n}).` : 'Zasady odświeżają się co 15 nowych ocen.'}</p>
    ${FD.cfg.admin ? `<label class="field"><span>Zasady dla wyszukiwarki (możesz je poprawić albo dopisać własne)</span><textarea data-fdrules rows="10" maxlength="3000" placeholder="np. – Pomijaj firmy, które sprzedają tylko plastik">${esc(L.rules)}</textarea></label><button type="button" class="btn pri" data-fdb="rules">Zapisz zasady</button>` : L.rules ? `<pre class="fd-pre">${esc(L.rules)}</pre>` : '<p class="m">Nie ma jeszcze zasad.</p>'}</div>`;
}

/* ---------- działania ---------- */
const fdFind = (id) => [...(FD.run?.leads || []), ...(FD.list?.leads || [])].find((l) => l.id === id);
function fdPut(n) { for (const L of [FD.run?.leads, FD.list?.leads]) { const i = L ? L.findIndex((x) => x.id === n.id) : -1; if (i >= 0) L[i] = { ...n, fresh: L[i].fresh }; } fdRefresh(); }
const fdRefresh = () => (FD.tab === 'firms' ? fdDrawRun() : fdDraw());
async function fdArchLoad() { FD.list = await fdCall('leads', FD.arch); if (FD.tab === 'arch') fdDraw(); }
const fdLater = (fn) => setTimeout(() => { if (S.view === '__find') fn().catch(() => {}); }, 4000);
const fdNew = (a, b) => !a || a.state !== b?.state || a.step !== b?.step || a.found !== b?.found || a.run !== b?.run; // przerysowanie tylko przy zmianie, żeby nie gubić poprawianego tekstu
const fdTyping = () => document.activeElement?.closest?.('#fd') && document.activeElement.matches('input:not([type=checkbox]),textarea');
async function fdPortalsLoad(b = {}) { const o = FD.portals; FD.portals = await fdCall('portals', b); const on = S.view === '__find'; if (on && ((FD.tab === 'portals' && (!o || Object.keys(b).length || (FD.portals.job && fdNew(o.job, FD.portals.job)))) || (FD.tab === 'tenders' && !o && !fdTyping()))) fdDraw(); if (fdBusy(FD.portals.job) && FD.tab === 'portals') fdLater(() => fdPortalsLoad()); }
async function fdWebLoad(b = {}) { const o = FD.web; FD.web = await fdCall('tendersweb', b) || {}; if (FD.tab === 'tenders' && S.view === '__find' && (b.start || (fdNew(o, FD.web) && !fdTyping()))) fdDraw(); if (fdBusy(FD.web) && FD.tab === 'tenders') fdLater(() => fdWebLoad()); }
function fdPhoto(file) {
  return new Promise((ok, no) => {
    const i = new Image(); const u = URL.createObjectURL(file); i.onerror = () => no(new Error('Nie mogę odczytać tego zdjęcia – wybierz plik JPG lub PNG')); i.src = u;
    i.onload = () => { let m = 1200; let d; do { const k = Math.min(1, m / Math.max(i.width, i.height)); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(i.width * k)); c.height = Math.max(1, Math.round(i.height * k)); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height); d = c.toDataURL('image/jpeg', 0.82); m *= 0.7; } while (d.length > 7e5 && m > 200); URL.revokeObjectURL(u); ok(d); };
  });
}
const fdSetPhoto = (f) => fdTry(async () => { FD.photo = await fdPhoto(f); fdDraw(); });
document.addEventListener('paste', (e) => { if (S.view !== '__find' || FD.tab !== 'firms' || !e.target.closest?.('#fd')) return; const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); fdSetPhoto(f); } });
for (const ev of ['dragover', 'drop']) document.addEventListener(ev, (e) => { if (!e.target.closest?.('.fd-ask') || !e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); const f = ev === 'drop' && [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) fdSetPhoto(f); });
async function fdFairsLoad(start) { const o = FD.fairs; FD.fairs = await fdCall('fairs', start ? { start: true, countries: FD.countries, text: FD.fq, ...fdWay() } : {}); if (FD.tab === 'fairs' && S.view === '__find' && (start || !o || (FD.fairs.job && fdNew(o.job, FD.fairs.job)))) fdDraw(); if (fdBusy(FD.fairs.job) && FD.tab === 'fairs') fdLater(() => fdFairsLoad()); }
const fdSec = (stage) => { const s = S.cfg.sections.find((x) => x.type === (stage === 'lead' ? 'leads' : 'clients')); return s && canEditSection(s.id) ? s : null; };
async function fdAdd(l, stage, category = '') {
  const src = l.sources.map((s) => `${s.label}${s.url ? `: ${s.url}` : ''}`).join('\n');
  const { id } = await api('/api/clients', { method: 'POST', body: { stage, category, name: l.name, city: l.city, country: l.country, email: l.email, phone: l.phone, website: l.website, address: l.address, contacts: l.person ? [{ name: l.person, role: l.role, phone: '', email: '' }] : [] } });
  await api(`/api/clients/${id}/notes`, { method: 'POST', body: { body: `Z wyszukiwarki kontaktów. ${l.reason}${l.info ? `\n${[l.info.opis, l.info.skala, l.info.sprzedaje, l.info.propozycja && `Z czym zadzwonić: ${l.info.propozycja}`].filter(Boolean).join('\n')}` : ''}\nGdzie znaleziono:\n${src}${l.notes.length ? `\nNotatki z wyszukiwarki:\n${[...l.notes].reverse().map((n) => `${fdNDay(n.at)} ${n.text}`).join('\n')}` : ''}`.slice(0, 1900) } }).catch(() => {});
  if (l.color) await api('/api/clients/colors', { method: 'POST', body: { ids: [id], color: l.color } }).catch(() => {});
  fdPut(await fdCall('mark', { id: l.id, status: stage, crmId: id })); return id;
}
function fdAddDialog(list) {
  const L = list.filter((x) => !fdInCrm(x)); if (!L.length) return toast('Te firmy już są w CRM', true); const l = L[0]; const one = L.length === 1; const cats = S.cfg.categories || [];
  const can = [['lead', 'Potencjalny klient'], ['client', 'Klient']].filter(([k]) => fdSec(k)); if (!can.length) return toast('Nie masz uprawnień do dodawania klientów', true);
  modal('Przenieś do CRM', `<p>${one ? `<b>${esc(l.name)}</b><br><span class="m">${esc([l.countryName, l.city, l.email, l.phone].filter(Boolean).join(' · '))}</span>` : `Firm do dodania: <b>${L.length}</b>${L.length < list.length ? `<br><span class="m">Pominięte, bo już są w CRM: ${list.length - L.length}</span>` : ''}`}</p><div class="seg full">${can.map(([k, n], i) => `<label><input type="radio" name="stage" value="${k}" ${i ? '' : 'checked'}>${n}</label>`).join('')}</div>${cats.length ? `<label class="field"><span>Kategoria klienta</span><select name="category"><option value="">bez kategorii</option>${cats.map((c) => `<option value="${esc(c.key)}">${esc(c.name)}</option>`).join('')}</select></label>` : ''}`,
    { submit: 'Przenieś', onSubmit: async (fd) => { let n = 0; try { for (const x of L) { await fdAdd(x, fd.get('stage'), fd.get('category') || ''); FD.sel.delete(x.id); n++; } } finally { if (n) await loadClients(true).catch(() => {}); fdRefresh(); } toast(one ? 'Przeniesiono do CRM' : `Przeniesiono do CRM: ${n}`); } });
}
/* ---------- kolory, listy, wybór Krisa, Apollo po kolei ---------- */
async function fdTag(list, body) { const r = await fdCall('tag', { ids: list.map((x) => x.id), ...body }); FD.cfg.folders = r.folders; const m = new Map(r.leads.map((x) => [x.id, x])); for (const o of [FD.run, FD.list]) if (o) o.leads = o.leads.map((x) => (m.has(x.id) ? { ...m.get(x.id), fresh: x.fresh } : x)); FD.sel.clear(); if (FD.tab === 'arch') await fdArchLoad(); else fdRefresh(); }
const fdColorPick = (on, name = 'color') => `<div class="fd-cp">${['', ...FD_COL].map((c) => `<label><input type="radio" name="${name}" value="${c}" ${c === (on || '') ? 'checked' : ''}><i class="fd-dot ${c ? `c-${c}` : ''}"></i>${c ? esc(FD.cfg.setup.legend[c]) : 'bez koloru'}</label>`).join('')}</div>`;
const fdListPick = (on) => `<label class="field"><span>Lista</span><select name="list"><option value="0">Nieposegregowane</option>${FD.cfg.setup.lists.map((x) => `<option value="${x.id}" ${x.id === on ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><label class="field"><span>albo nowa lista</span><input type="text" name="fresh" maxlength="40" placeholder="np. Francja – sieci"></label>`;
async function fdSetup(b) { const r = await fdCall('setup', b); FD.cfg.setup = { legend: S.cfg.clientLegend, lists: r.lists }; FD.cfg.folders = r.folders; if (FD.list) FD.list.folders = r.folders; return r; }
async function fdListOf(fd) { const n = String(fd.get('fresh') || '').trim(); if (!n) return Number(fd.get('list')) || 0; return (await fdSetup({ add: n })).lists.at(-1).id; }
function fdTagDialog(list, what) {
  const l = list[0]; const one = list.length === 1;
  modal(what === 'color' ? 'Oznacz kolorem' : what === 'list' ? 'Przenieś na listę' : 'Kolor i lista', `<p class="m">${one ? esc(l.name) : `Zaznaczone firmy: ${list.length}`}</p>${what === 'list' ? '' : fdColorPick(one ? l.color : '')}${what === 'color' ? '' : fdListPick(one ? l.list : 0)}`, { onSubmit: async (fd) => { await fdTag(list, { ...(what === 'list' ? {} : { color: fd.get('color') || '' }), ...(what === 'color' ? {} : { list: await fdListOf(fd) }) }); toast('Zapisano'); } });
}
function fdLegendDialog() {
  const s = FD.cfg.setup;
  const m = modal('Kolory i listy', `<p class="m small">Wpisz, co oznacza każdy kolor. To Twoja legenda, inni jej nie widzą. Działa też u klientów i potencjalnych klientów.</p>${FD_COL.map((c) => `<label class="fd-lr"><i class="fd-dot c-${c}"></i><input type="text" name="${c}" value="${esc(s.legend[c])}" maxlength="40" aria-label="Znaczenie koloru"></label>`).join('')}${s.lists.length ? `<h3>Listy</h3>${s.lists.map((x) => `<div class="fd-lr"><input type="text" name="l${x.id}" value="${esc(x.name)}" maxlength="40" aria-label="Nazwa listy"><button type="button" class="btn ghost sm" data-lx="${x.id}">Usuń listę</button></div>`).join('')}<p class="m small">Po usunięciu listy kontakty wracają do „Nieposegregowanych”.</p>` : ''}`,
    { onSubmit: async (fd) => { await saveClientLegend(Object.fromEntries(FD_COL.map((c) => [c, String(fd.get(c) || '')]))); FD.cfg.setup.legend = S.cfg.clientLegend; for (const x of s.lists) { const n = String(fd.get(`l${x.id}`) || '').trim(); if (n && n !== x.name) await fdSetup({ rename: { id: x.id, name: n } }); } fdRefresh(); toast('Zapisano'); } });
  m.form.querySelectorAll('[data-lx]').forEach((b) => { b.onclick = () => { m.close(); fdTry(async () => { if (!await confirmDialog('Usunąć tę listę? Kontakty zostaną.')) return; await fdSetup({ removeList: b.dataset.lx }); if (String(FD.arch.list) === b.dataset.lx) FD.arch.list = 'none'; if (FD.run) FD.run.leads.forEach((x) => { if (x.list === Number(b.dataset.lx)) x.list = 0; }); if (FD.tab === 'arch') await fdArchLoad(); else fdRefresh(); }); }; });
}
function fdBestDialog(from) {
  const pick = fdPicked(fdLeads()); const list = pick.length > 1 ? pick : fdLeads();
  if (from === 'arch' && FD.arch.bad) return modal('Sprawdź pod nowy produkt', `<p>Kris przejrzy ${pick.length ? `zaznaczone firmy (${pick.length})` : `odrzucone firmy (${Math.min(200, FD.cfg.folders.bad)})`} i wskaże te, które mogą kupować nowy produkt.</p><label class="field"><span>Nowy produkt</span><input type="text" name="hint" maxlength="300" required placeholder="np. pojemniki papierowe na sałatki"></label><p class="m small">Nie szuka w internecie, czyta tylko zapisane dane i strony wybranych firm.</p>`,
    { submit: 'Sprawdź', onSubmit: async (fd) => { FD.cfg.best = await fdCall('best', { start: true, bad: true, n: 20, hint: fd.get('hint'), ...(pick.length ? { ids: pick.map((x) => x.id) } : {}) }); FD.sel.clear(); fdRefresh(); fdBestPoll(); } });
  modal('Kris: wybierz najważniejsze', `<p>Kris oceni ${list.length} firm z listy, najlepsze przeniesie na górę i opisze je na podstawie ich stron: czym się zajmują, jaka to skala, z czym zadzwonić i kogo szukać.</p><span class="fd-gl">Ile firm wybrać</span><div class="seg full">${[5, 10, 20].map((n) => `<label><input type="radio" name="n" value="${n}" ${n === 10 ? 'checked' : ''}>${n}</label>`).join('')}</div><label class="field"><span>Co jest dla Ciebie najważniejsze (niekonieczne)</span><input type="text" name="hint" maxlength="300" placeholder="np. duże sieci, własna dystrybucja, blisko Lyonu"></label><p class="m small">Nie szuka od nowa w internecie, więc zużywa mało tokenów. Przy 10 firmach szacuję 0,10–0,25 $ z Twojego limitu.</p>`,
    { submit: 'Wybierz', onSubmit: async (fd) => { FD.cfg.best = await fdCall('best', { start: true, n: Number(fd.get('n')), hint: fd.get('hint'), ...(from === 'run' && pick.length < 2 ? { run: FD.run.id } : { ids: list.map((x) => x.id) }) }); FD.sel.clear(); fdRefresh(); fdBestPoll(); } });
}
let fdBestT = null;
function fdBestPoll() {
  clearTimeout(fdBestT); fdBestT = setTimeout(async () => {
    if (S.view !== '__find') return;
    try { const o = FD.cfg.best; const b = await fdCall('best'); FD.cfg.best = b; if (b.state !== 'running') { if (FD.run) FD.run = await fdCall('run', { id: FD.run.id }); if (FD.tab === 'arch') await fdArchLoad(); else if (FD.tab === 'firms') fdDrawRun(); if (b.state === 'done') toast(b.bad ? `Pasujące firmy: ${b.found}` : `Kris wybrał najważniejsze firmy: ${b.found}`); return; } if (b.step !== o?.step && ['firms', 'arch'].includes(FD.tab) && !fdTyping()) fdRefresh(); } catch { /* chwilowy brak połączenia */ }
    fdBestPoll();
  }, 2500);
}
const fdApSave = (l) => async (g) => { const n = await fdCall('edit', { id: l.id, person: g.name || '', role: String(g.title || '').slice(0, 80), ...(g.email ? { email: g.email } : {}), ...(g.mobile || g.companyPhone ? { phone: g.mobile || g.companyPhone } : {}) }); fdPut(n); };
/** Apollo dla kilku firm: okno po oknie, żeby każdy kredyt był świadomą decyzją */
function fdApolloQueue(list, i = 0) {
  const l = list[i]; if (!l) return; const last = i === list.length - 1; const m = apolloDialog(null, { name: l.name, website: l.website, email: l.email, title: list.length > 1 ? `Apollo ${i + 1} z ${list.length}: ${l.name}` : `Apollo: ${l.name}`, hint: l.info?.stanowisko ? `Kris radzi szukać: ${l.info.stanowisko}` : '', cancel: last ? 'Zamknij' : 'Następna firma', save: fdApSave(l) });
  if (!last) m?.form.querySelector('.actions [data-close]')?.addEventListener('click', () => fdApolloQueue(list, i + 1));
}
function fdEdit(l) {
  const F = [['name', 'Firma'], ['city', 'Miasto'], ['email', 'E-mail'], ['phone', 'Telefon'], ['person', 'Osoba kontaktowa'], ['role', 'Stanowisko'], ['website', 'Strona'], ['note', 'Notatka']];
  const m = modal('Popraw kontakt', F.map(([k, n]) => `<label class="field"><span>${n}</span><input type="text" name="${k}" value="${esc(l[k] || '')}"></label>`).join('') + '<button type="button" class="btn ghost sm" data-fddel>Usuń z archiwum</button>', { onSubmit: async (fd) => { fdPut(await fdCall('edit', { id: l.id, ...Object.fromEntries(F.map(([k]) => [k, String(fd.get(k) || '')])) })); toast('Zapisano'); } });
  m.form.querySelector('[data-fddel]').onclick = async () => { m.close(); if (!await confirmDialog(`Usunąć „${l.name}” z archiwum wyszukiwarki? W CRM-ie nic się nie zmieni.`)) return; try { await fdCall('remove', { id: l.id }); for (const x of [FD.run, FD.list]) if (x) x.leads = x.leads.filter((y) => y.id !== l.id); FD.sel.delete(l.id); fdRefresh(); } catch (e) { toast(e.message, true); } };
}
function fdUnlock(l) { // po odblokowaniu ogłoszenia: wpisanie prawdziwych danych firmy
  const F = [['name', 'Firma'], ['email', 'E-mail'], ['phone', 'Telefon'], ['person', 'Osoba kontaktowa'], ['website', 'Strona']];
  modal('Odblokowane ogłoszenie', `<p class="m small">Wpisz to, co widać po odblokowaniu. Oznaczenie „Za paywallem” zniknie.</p>${F.map(([k, n]) => `<label class="field"><span>${n}</span><input type="text" name="${k}" value="${esc(l[k] || '')}"></label>`).join('')}`, { onSubmit: async (fd) => { fdPut(await fdCall('edit', { id: l.id, lock: '', ...Object.fromEntries(F.map(([k]) => [k, String(fd.get(k) || '')])) })); toast('Zapisano'); } });
}
const fdMoved = async () => { if (FD.tab === 'arch') await fdArchLoad(); }; // po ocenie firma zmienia folder
const fdMerge = (r) => { const m = new Map(r.leads.map((x) => [x.id, x])); for (const o of [FD.run, FD.list]) if (o) o.leads = o.leads.map((x) => (m.has(x.id) ? { ...m.get(x.id), fresh: x.fresh } : x)); if (r.folders) FD.cfg.folders = r.folders; };
const fdAddNote = async (l, text) => { fdPut(await fdCall('note', { id: l.id, text })); };
function fdNoteDialog(list) {
  const m = modal('Notatka przy firmach', `<p class="m">Zaznaczone firmy: ${list.length}</p><div class="fd-cs">${FD_NOTE.map((t) => `<button type="button" class="fd-c" data-q="${esc(t)}">${esc(t)}</button>`).join('')}</div><label class="field"><span>Notatka</span><input type="text" name="text" maxlength="500" required></label>`, { onSubmit: async (fd) => { fdMerge(await fdCall('note', { ids: list.map((x) => x.id), text: fd.get('text') })); FD.sel.clear(); fdRefresh(); toast('Zapisano'); } });
  m.form.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { m.form.elements.text.value = b.dataset.q; }; });
}
function fdRate(l, r) {
  if (l.rating === r) return fdCall('rate', { id: l.id, rating: 0 }).then((x) => { fdPut(x); return fdMoved(); });
  if (r > 0) return fdCall('rate', { id: l.id, rating: 1 }).then((x) => { fdPut(x); toast('Zapamiętane: dobry kontakt'); return fdMoved(); });
  const m = modal('Dlaczego to zły kontakt?', `<div class="fd-cs">${FD_WHY.map((w) => `<button type="button" class="fd-c" data-why="${w}">${w}</button>`).join('')}</div><label class="field"><span>Inny powód (niekonieczne)</span><input type="text" name="note" maxlength="200"></label>`, { submit: 'Zapisz ocenę', onSubmit: async (fd) => { fdPut(await fdCall('rate', { id: l.id, rating: -1, note: fd.get('note') })); toast('Przeniesiona do odrzuconych (Kontakty → Odrzucone)'); await fdMoved(); } });
  m.form.querySelectorAll('[data-why]').forEach((b) => { b.onclick = () => { m.form.elements.note.value = b.dataset.why; m.form.requestSubmit(); }; });
}
async function fdSearch(extra = {}) {
  FD.err = ''; fdRange(); const id = (await fdCall('search', { text: FD.text, countries: FD.countries.slice(0, 6), ...(fdHome() ? { cities: FD.places } : { city: FD.city }), products: FD.products, buyers: FD.buyers, min: FD.min, max: FD.max, ...(FD.photo ? { photo: { data: FD.photo } } : {}), ...FD.src, ...fdWay(), ...extra })).id; await fdShow(id);
}
async function fdShow(id) {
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
  if ((b = q('[data-fdt]'))) { FD.tab = b.dataset.fdt; FD.err = ''; fdDraw(); if (FD.tab === 'arch') fdTry(fdArchLoad); if (FD.tab === 'fairs') fdTry(() => fdFairsLoad()); if (['portals', 'tenders'].includes(FD.tab)) fdTry(() => fdPortalsLoad()); if (FD.tab === 'tenders') fdTry(() => fdWebLoad()); if (FD.tab === 'learn') fdTry(async () => { await fdLoad(); fdDraw(); }); return; }
  if ((b = q('[data-fdm]'))) { FD.map = b.dataset.fdm; return fdDraw(); }
  if ((b = q('[data-fdc]'))) { fdToggle(FD.countries, b.dataset.fdc, FD_MAX[FD.tab]); return fdDraw(); }
  if ((b = q('[data-fdp]'))) { fdToggle(FD.products, b.dataset.fdp); return fdDraw(); }
  if ((b = q('[data-fdw]'))) { fdToggle(FD.twho, b.dataset.fdw); return fdDraw(); }
  if ((b = q('[data-fdu]'))) { fdToggle(FD.buyers, b.dataset.fdu); return fdDraw(); }
  if ((b = q('[data-fdv]'))) { FD.via = b.dataset.fdv; localStorage.setItem('fd_via', FD.via); fdRange(); return fdDraw(); }
  if ((b = q('[data-fdwa]'))) { b.disabled = true; return fdTry(async () => { const r = await fdCall('watch', { again: b.dataset.fdwa, ...fdWay() }); FD.cfg.watch = r.watch; await fdShow(r.id); }).then(() => { b.disabled = false; }); }
  if ((b = q('summary')) && b.parentElement.classList.contains('fd-more')) { FD.open = !b.parentElement.open; return; }
  if ((b = q('[data-fdread]'))) { const u = b.dataset.fdread; const c = b.dataset.c; return fdTry(() => fdSearch({ text: `Znajdź firmy, które mogą kupować ${FD.products.length ? FD.products.map((x) => FD.cfg.products[x]).join(', ') : 'nasze opakowania'}, na tej liście: ${u}`, ...(c ? { countries: [c] } : {}), photo: null, buyers: [] })); }
  if ((b = q('[data-fdpx]'))) return fdTry(async () => { if (await confirmDialog('Usunąć ten portal z bazy?')) await fdPortalsLoad({ remove: b.dataset.fdpx }); });
  if ((b = q('[data-fdwx]'))) return fdTry(async () => { FD.cfg.watch = (await fdCall('watch', { remove: b.dataset.fdwx })).watch; fdDraw(); });
  if ((b = q('[data-fdopen]'))) return fdTry(async () => { FD.run = await fdCall('run', { id: Number(b.dataset.fdopen) }); fdDrawRun(); document.getElementById('fd-run').scrollIntoView({ block: 'start' }); });
  if ((b = q('[data-fdo]'))) return openClient(Number(b.dataset.fdo));
  if ((b = q('[data-fdx-xls]'))) return fdTry(() => fdXls(b.dataset.fdxXls));
  if ((b = q('[data-fdfo]'))) { const k = b.dataset.fdfo; FD.arch = { ...FD.arch, page: 0, top: k === 'top', lock: k === 'lock', bad: k === 'bad', status: ['lead', 'client'].includes(k) ? k : '', list: k === 'none' ? 'none' : Number(k) || '' }; FD.sel.clear(); return fdTry(fdArchLoad); }
  if ((b = q('[data-fdpg]'))) { FD.arch.page += Number(b.dataset.fdpg); return fdTry(fdArchLoad); }
  if ((b = q('[data-fdten]'))) { const k = b.dataset.fdten; const t = k[0] === 'w' ? FD.web.rows[k.slice(1)] : k[0] === 'p' ? FD.tenders.past[k.slice(1)] : FD.tenders.tenders[k]; b.disabled = true; return fdTry(async () => { await fdCall('lead', { name: t.buyer || t.title, country: t.country, city: t.city, kind: 'zamawiajacy', reason: `Przetarg: ${t.title}`.slice(0, 230), lock: t.lock || '', source: t.source, sourceUrl: t.url }); b.textContent = 'Zapisany w kontaktach'; }); }
  const row = q('[data-fdl]'); const l = row && fdFind(Number(row.dataset.fdl));
  if (l && (b = q('[data-fdr]'))) return fdTry(() => fdRate(l, Number(b.dataset.fdr)));
  if (l && (b = q('[data-fdnq]'))) return fdTry(() => fdAddNote(l, b.dataset.fdnq));
  if (l && (b = q('[data-fdnx]'))) return fdTry(async () => fdPut(await fdCall('note', { remove: b.dataset.fdnx })));
  const flip = () => { if (FD.openRow.has(l.id)) FD.openRow.delete(l.id); else FD.openRow.add(l.id); fdRefresh(); };
  if (l && !q('a,button,input,label,select,summary,.fd-nt,.fd-i') && !String(window.getSelection())) return flip(); // klik w firmę rozwija notatki
  if (l && (b = q('[data-fda]'))) { if (b.dataset.fda === 'notes') return flip(); if (b.dataset.fda === 'back') return fdTry(() => fdRate(l, -1)); if (b.dataset.fda === 'note') { const v = row.querySelector('[data-fdnt]').value.trim(); return v ? fdTry(() => fdAddNote(l, v)) : row.querySelector('[data-fdnt]').focus(); } if (b.dataset.fda === 'add') return fdAddDialog([l]); if (b.dataset.fda === 'tag') return fdTagDialog([l]); if (b.dataset.fda === 'edit') return fdEdit(l); if (b.dataset.fda === 'open') return fdUnlock(l); return fdApolloQueue([l]); }
  if (!(b = q('[data-fdb]'))) return; const a = b.dataset.fdb;
  if (a === 'search') { b.disabled = true; return fdTry(() => fdSearch()).then(() => { b.disabled = false; }); }
  if (a === 'stop') return fdTry(async () => { await fdCall('stop'); b.textContent = 'Kończę…'; });
  if (a === 'tenders') return fdTry(async () => { FD.busy = 'tenders'; fdDraw(); FD.tenders = await fdCall('tenders', { countries: FD.countries, products: FD.products, words: FD.tw, who: FD.twho }); FD.busy = ''; fdDraw(); }).then(() => { if (FD.tab === 'tenders') fdDraw(); });
  if (a === 'nophoto') { FD.photo = ''; return fdDraw(); }
  if (a === 'watch') return fdTry(async () => { FD.cfg.watch = (await fdCall('watch', { run: FD.run.id })).watch; fdDraw(); toast('Zapisane. Powtórzysz je jednym przyciskiem na dole strony'); });
  if (a === 'gocl' || a === 'copy') return fdCopy(b.closest('[data-fdord]').querySelector('[data-fdprompt]'), a === 'gocl');
  if (a === 'cancel') return fdTry(async () => { await fdCall('cancel', { id: Number(b.closest('[data-fdord]').dataset.fdord) }); await fdLoad(); if (FD.tab === 'firms') { FD.run = await fdCall('run', { id: FD.run.id }); fdDraw(); } else if (FD.tab === 'fairs') await fdFairsLoad(); else if (FD.tab === 'portals') await fdPortalsLoad(); else await fdWebLoad(); });
  if (a === 'web') return fdTry(() => fdWebLoad({ start: true, countries: FD.countries, products: FD.products, words: FD.tw, who: FD.twho, ...fdWay() }));
  if (a === 'pfind') return fdTry(() => fdPortalsLoad({ start: true, countries: FD.countries, ...fdWay() }));
  if (a === 'padd') return modal('Dodaj portal', `<label class="field"><span>Adres strony</span><input type="url" name="url" placeholder="https://" required></label><label class="field"><span>Nazwa</span><input type="text" name="name" maxlength="120"></label>${fdHome() ? '' : `<label class="field"><span>Kraj</span><select name="country"><option value="">cała Europa</option>${Object.entries(window.FMAP.names).sort((x, y) => x[1].localeCompare(y[1], 'pl')).map(([c, n]) => `<option value="${c}" ${FD.countries[0] === c ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`}<div class="seg full"><label><input type="radio" name="kind" value="trade" checked>Branżowy</label><label><input type="radio" name="kind" value="horeca">HoReCa</label><label><input type="radio" name="kind" value="tender">Przetargowy</label><label><input type="radio" name="kind" value="group">Grupa zakupowa</label><label><input type="radio" name="kind" value="food">Producenci żywności</label></div>`, { submit: 'Dodaj', onSubmit: async (fd) => { await fdPortalsLoad({ add: Object.fromEntries(fd) }); toast('Dodano portal'); } });
  if (a === 'fairs') return fdTry(() => fdFairsLoad(true));
  if (a === 'rules') return fdTry(async () => { await fdCall('rules', { text: h.querySelector('[data-fdrules]').value }); await fdLoad(); fdDraw(); toast('Zapisano zasady'); });
  const pick = fdPicked(fdLeads());
  if (a === 'many-crm') return fdAddDialog(pick);
  if (a === 'many-note') return fdNoteDialog(pick);
  if (a === 'many-back') return fdTry(async () => { fdMerge(await fdCall('rate', { ids: pick.map((x) => x.id), rating: 0 })); FD.sel.clear(); await fdArchLoad(); toast(`Przywrócone: ${pick.length}`); });
  if (a === 'many-list' || a === 'many-color') return fdTagDialog(pick, a.slice(5));
  if (a === 'many-apollo') return fdApolloQueue(pick);
  if (a === 'seltop') { fdLeads().forEach((x) => { if (x.top) FD.sel.add(x.id); }); return fdRefresh(); }
  if (a === 'legend') return fdLegendDialog();
  if (a === 'best') return fdBestDialog(b.dataset.from);
  if (a === 'newlist') return fdTry(async () => { const n = await promptDialog('Nowa lista', 'Nazwa listy'); if (n) { const r = await fdSetup({ add: n }); FD.arch = { ...FD.arch, list: r.lists.at(-1).id, status: '', top: false, lock: false, bad: false, page: 0 }; await fdArchLoad(); } });
});
document.addEventListener('input', (e) => { const t = e.target; if (!t.closest?.('#fd')) return; if (t.matches('[data-fdx]')) FD.text = t.value; else if (t.matches('[data-fdn]')) FD[t.dataset.fdn] = t.value; else if (t.matches('[data-fdprompt]')) FD.edit[t.closest('[data-fdord]').dataset.fdord] = t.value; else if (t.matches('[data-fdcity]')) FD.city = t.value; else if (t.matches('[data-fdtw]')) FD.tw = t.value; else if (t.matches('[data-fdfq]')) FD.fq = t.value; else if (t.matches('[data-fdaq]')) { FD.arch.q = t.value; FD.arch.page = 0; clearTimeout(FD.aqT); FD.aqT = setTimeout(() => fdTry(async () => { await fdArchLoad(); const i = document.querySelector('[data-fdaq]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }), 450); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('#fd [data-fdnt]')) { e.preventDefault(); e.target.closest('.fd-nt').querySelector('[data-fda=note]').click(); } });
document.addEventListener('change', (e) => {
  const t = e.target; if (!t.closest?.('#fd')) return; const row = t.closest('[data-fdl]');
  if (t.matches('[data-fdadd]')) { if (t.value && !FD.countries.includes(t.value)) fdToggle(FD.countries, t.value, FD_MAX[FD.tab]); return fdDraw(); }
  if (t.matches('[data-fdn]')) return; // porządkowanie dopiero przy szukaniu, żeby nie zmieniać w trakcie wpisywania
  if (t.matches('[data-fdphoto]')) { if (t.files[0]) fdSetPhoto(t.files[0]); return; }
  if (t.matches('[data-fdapp]')) { localStorage.setItem('fd_app', t.checked ? '1' : '0'); return; }
  if (t.matches('[data-fdurl]')) { const u = t.value.trim(); if (u && !FD_PROJ.test(u)) return toast('Otwórz swój projekt w Claude i skopiuj adres z paska, np. https://claude.ai/project/…', true); localStorage.setItem('fd_claude', u); toast(u ? 'Zapamiętane: będę otwierać ten projekt' : 'Będę otwierać nową rozmowę'); return; }
  if (t.matches('[data-fds]')) { const k = t.dataset.fds; FD.src[k] = t.checked; if (k === 'customs') { if (t.checked && !FD.countries.includes('US')) { if (FD.countries.length < 6) { FD.countries.push('US'); toast('Dodałem USA: bazy celne dotyczą tylko importu do USA'); } else toast('Bazy celne dotyczą tylko USA. Usuń jeden kraj i dodaj Stany Zjednoczone', true); } fdDraw(); } return; }
  if (t.matches('[data-fdrun]') && t.value) return fdTry(async () => { FD.run = await fdCall('run', { id: Number(t.value) }); FD.sel.clear(); fdDrawRun(); if (fdBusy(FD.run)) fdPoll(); });
  if (t.matches('[data-fdaf]')) { FD.arch[t.dataset.fdaf] = t.value; FD.arch.page = 0; return fdTry(fdArchLoad); }
  if (t.matches('[data-fdac]')) { FD.arch.contact = t.checked; FD.arch.page = 0; return fdTry(fdArchLoad); }
  if (t.matches('[data-fdsel]')) { const id = Number(row.dataset.fdl); if (t.checked) FD.sel.add(id); else FD.sel.delete(id); return fdRefresh(); }
  if (t.matches('[data-fdall]')) { const L = FD.tab === 'arch' ? FD.list.leads : FD.run.leads; L.forEach((l) => (t.checked ? FD.sel.add(l.id) : FD.sel.delete(l.id))); return fdRefresh(); }
});
