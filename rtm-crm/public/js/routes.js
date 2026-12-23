'use strict';
/* ================= Trasy i mapa klientów (wersja bez kluczy API) ================= */
S.rt = { onlyRoute: (() => { try { return localStorage.getItem('rt_only') === '1'; } catch { return false; } })(), tab: 'planned', routes: [], archive: [], cur: null, clients: [], pending: 0, settings: null, flt: { owner: '', region: '', group: '', q: '', stage: '', cat: (() => { try { return localStorage.getItem('rt_cat') || 'all'; } catch { return 'all'; } })() }, side: (() => { try { return localStorage.getItem('rt_side') !== '0'; } catch { return true; } })(), map: null, layers: null, poll: null, moving: null };

/* ---------- Leaflet (z własnego serwera) ---------- */
let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  if (leafletP) return leafletP;
  leafletP = new Promise((resolve, reject) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css'; document.head.appendChild(css);
    const js = document.createElement('script'); js.src = '/vendor/leaflet/leaflet.js'; js.onload = resolve; js.onerror = () => { leafletP = null; reject(new Error('Nie udało się wczytać mapy')); };
    document.head.appendChild(js);
  });
  return leafletP;
}

/* ---------- Pełny adres do nawigacji: ulica, kod pocztowy, miejscowość ---------- */
function fullAddr(p) {
  const street = String(p.address || '').trim();
  const pc = String(p.postal || '').trim(); const city = String(p.city || '').trim();
  const hasPostal = /\d{2}-\d{3}/.test(street);
  const tail = [hasPostal ? '' : pc, street.toLowerCase().includes(city.toLowerCase()) ? '' : city].filter(Boolean).join(' ');
  const country = p.country && p.country !== 'PL' ? countryOf(p.country)?.[1] || p.country : 'Polska';
  return [street, tail, country].filter(Boolean).join(', ');
}
const hasStreet = (p) => /\d/.test(String(p.address || '')) && String(p.address || '').trim().length > 3;
const navUrl = (p) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(fullAddr(p))}&travelmode=driving`;
/* ---------- Szacowanie odległości i czasu ---------- */
function haversine(a, b) {
  const R = 6371; const r = (x) => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat); const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/** Szacunek drogowy: odległość w linii prostej × 1,3; średnia prędkość zależna od dystansu */
function legEstimate(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const km = haversine(a, b) * 1.3;
  const speed = km < 10 ? 35 : km < 40 ? 55 : km < 120 ? 70 : 80;
  return { km, min: Math.round((km / speed) * 60 + (km > 1 ? 4 : 0)) };
}
const fmtMin = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`);
/* Trasy wielodniowe: dzień 2+ ma własną godzinę wyjazdu i nocleg (koniec dnia poprzedniego) */
const rtDay = (r, d) => (r.days || []).find((x) => x.day === d) || { day: d, depart: r.departTime || '08:00', stay: { label: '', lat: null, lng: null } };
const rtDayCount = (r) => Math.max(1, ...r.stops.map((s) => s.day || 1));
function rtDayMs(r, d, hmv) { const [h, mi] = String(hmv || '08:00').split(':').map(Number); const x = new Date(`${r.planDate}T00:00:00`); x.setDate(x.getDate() + d - 1); x.setHours(h, mi, 0, 0); return x.getTime(); }
const rtDateLbl = (ms) => { const d = new Date(ms); return `${DAYS[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}`; };
const rtToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Plan trasy: przyjazd / wyjazd dla każdego przystanku (z podziałem na dni) */
function planOf(r) {
  const [h, mi] = (r.departTime || '08:00').split(':').map(Number);
  const base = new Date(`${r.planDate}T00:00:00`); base.setHours(h, mi, 0, 0);
  // trasa w trakcie: od faktycznego startu i faktycznych godzin wizyt (jak tryb automatyczny na serwerze)
  const live = r.status === 'active' && r.startedAt;
  let t = live ? r.startedAt : base.getTime(); let prev = r.start?.lat != null ? r.start : null;
  let km = 0; let drive = 0; let visits = 0; let unknown = 0; let curDay = 1;
  const legs = r.stops.map((s) => {
    const sd = s.day || 1; let dayStart = null;
    if (sd > curDay) { // koniec dnia: dojazd na nocleg, następnego dnia wyjazd o godzinie tego dnia
      const di = rtDay(r, sd); const toStay = di.stay.lat != null && prev ? legEstimate(prev, di.stay) : null;
      if (toStay) { km += toStay.km; drive += toStay.min; }
      const endPrev = t + (toStay ? toStay.min * 60e3 : 0); const at = rtDayMs(r, sd, di.depart);
      curDay = sd; t = Math.max(endPrev, at); if (di.stay.lat != null) prev = di.stay;
      dayStart = { day: sd, at, endPrev, toStay, stay: di.stay, depart: di.depart };
    }
    const e = prev ? legEstimate(prev, s) : null;
    if (prev && !e) unknown++;
    if (e) { km += e.km; drive += e.min; }
    if (live && s.status === 'done' && s.doneAt) { visits += s.visitMin; if (s.lat != null) prev = s; const a = s.arrivedAt || s.doneAt - s.visitMin * 60e3; t = s.doneAt; return { leg: e, arrive: a, leave: s.doneAt, dayStart }; }
    if (live && s.status === 'skipped') { if (s.doneAt) t = Math.max(t, s.doneAt); return { leg: e, arrive: null, leave: null, dayStart }; }
    if (live && s.status === 'here' && s.arrivedAt) { t = s.arrivedAt; } else if (e) t += e.min * 60e3;
    if (s.apptAt && s.status !== 'here') t = Math.max(t, s.apptAt); // umówione spotkanie: czekamy do jego godziny
    const arrive = t; t += s.visitMin * 60e3; visits += s.visitMin;
    if (s.lat != null) prev = s;
    return { leg: e, arrive, leave: t, dayStart };
  });
  let back = null;
  if (r.returnToStart && r.start?.lat != null && prev && prev !== r.start) { back = legEstimate(prev, r.start); if (back) { km += back.km; drive += back.min; t += back.min * 60e3; } }
  return { legs, back, end: t, km, drive, visits, unknown };
}
/** Kolejność: najbliższy sąsiad + poprawki 2-opt (odległości w linii prostej) */
function optimizeStops(r) {
  const pts = r.stops.filter((s) => s.lat != null);
  const noPos = r.stops.filter((s) => s.lat == null);
  if (pts.length < 2) return r.stops;
  const start = r.start?.lat != null ? r.start : null;
  const left = pts.slice(); const order = [];
  let cur = start || left.shift();
  if (!start) order.push(cur);
  while (left.length) {
    let bi = 0; let bd = Infinity;
    left.forEach((p, i) => { const d = haversine(cur, p); if (d < bd) { bd = d; bi = i; } });
    cur = left.splice(bi, 1)[0]; order.push(cur);
  }
  const ret = start && r.returnToStart;
  const cost = (o) => { let c = 0; let p = start; o.forEach((x) => { if (p) c += haversine(p, x); p = x; }); if (ret) c += haversine(p, start); return c; };
  let best = order; let bc = cost(best); let improved = true; let guard = 0;
  while (improved && guard++ < 200) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let k = i + 1; k < best.length; k++) {
        const cand = [...best.slice(0, i), ...best.slice(i, k + 1).reverse(), ...best.slice(k + 1)];
        const cc = cost(cand);
        if (cc + 1e-9 < bc) { best = cand; bc = cc; improved = true; }
      }
    }
  }
  // przystanki już odwiedzone zostają na początku
  const visited = r.stops.filter((s) => s.status === 'done' || s.status === 'skipped' || s.status === 'here');
  const rest = best.filter((s) => !visited.includes(s));
  return [...visited, ...rest, ...noPos.filter((s) => !visited.includes(s))];
}
/** Linki Google Maps (max 9 przystanków pośrednich w jednym linku) */
function gmapsLinks(r) {
  // zawsze dokładny adres (ulica + kod + miejscowość); współrzędne tylko, gdy klient nie ma żadnego adresu
  const place = (p) => ((p.address || p.city || p.postal) ? fullAddr(p) : p.lat != null ? `${p.lat.toFixed(6)},${p.lng.toFixed(6)}` : (p.label || ''));
  const todo = r.stops.filter((s) => s.status !== 'done' && s.status !== 'skipped');
  const pts = [];
  if (r.status === 'active' || r.start?.lat == null) { /* start z bieżącej lokalizacji telefonu */ } else pts.push(r.start.label || `${r.start.lat},${r.start.lng}`);
  todo.forEach((s, k) => { const d = s.day || 1; if (k > 0 && d > (todo[k - 1].day || 1)) { const st = rtDay(r, d).stay; if (st.label || st.lat != null) pts.push(st.label || `${st.lat},${st.lng}`); } pts.push(place(s)); });
  if (r.returnToStart && r.start?.lat != null) pts.push(r.start.label || `${r.start.lat},${r.start.lng}`);
  const fromHere = r.status === 'active' || r.start?.lat == null;
  const links = [];
  let i = 0;
  let origin = fromHere ? null : pts[i++];
  while (i < pts.length) {
    const chunk = pts.slice(i, i + 10);
    const dest = chunk[chunk.length - 1];
    const way = chunk.slice(0, -1);
    const u = new URL('https://www.google.com/maps/dir/');
    u.searchParams.set('api', '1');
    if (origin) u.searchParams.set('origin', origin);
    u.searchParams.set('destination', dest);
    if (way.length) u.searchParams.set('waypoints', way.join('|'));
    u.searchParams.set('travelmode', 'driving');
    links.push({ url: u.toString(), n: chunk.length });
    origin = dest; i += chunk.length;
  }
  return links;
}

/* ---------- Dane ---------- */
async function rtLoad() {
  const [planned, settings, mc] = await Promise.all([api('/api/routes'), S.rt.settings ? S.rt.settings : api('/api/routes/settings'), api('/api/map/clients')]);
  S.rt.routes = planned; S.rt.settings = settings; S.rt.clients = mc.clients; S.rt.pending = mc.pending; S.rt.noCity = mc.noCity; S.rt.notFound = mc.notFound;
  if (S.rt.tab === 'archive') S.rt.archive = await api('/api/routes?view=archive');
}
const rtCur = () => S.rt.routes.find((r) => r.id === S.rt.cur) || S.rt.archive.find((r) => r.id === S.rt.cur) || null;
function rtReplace(r) {
  const i = S.rt.routes.findIndex((x) => x.id === r.id);
  if (r.archived) { if (i >= 0) S.rt.routes.splice(i, 1); const j = S.rt.archive.findIndex((x) => x.id === r.id); if (j >= 0) S.rt.archive[j] = r; else S.rt.archive.unshift(r); }
  else if (i >= 0) S.rt.routes[i] = r; else S.rt.routes.push(r);
}

/* ---------- Widok ---------- */
async function renderRoutes(v, sec) {
  S.routesView = sec.id;
  S.rt.edit = canEditSection(sec.id);
  v.innerHTML = '<div class="loading">Wczytywanie mapy…</div>';
  await Promise.all([loadLeaflet(), rtLoad(), loadClients()]);
  if (!S.rt.cur) { const act = S.rt.routes.find((r) => r.status === 'active'); if (act) S.rt.cur = act.id; }
  v.innerHTML = `<div class="rt${S.rt.side ? '' : ' side-off'}" id="rt-root">
    <div class="rt-side glass" id="rt-side"></div>
    <div class="rt-map-wrap glass">
      <div class="rt-map-bar">
        <input type="search" data-rtf="q" placeholder="Szukaj klienta na mapie…" value="${esc(S.rt.flt.q)}">
        ${typeof placesBarHtml === 'function' ? placesBarHtml() : ''}
        <label class="chip-sel ${S.rt.flt.owner ? 'on' : ''}"><span>Opiekun</span><select data-rtf="owner">${userOpts(S.rt.flt.owner, () => true, 'wszyscy')}</select></label>
        <label class="chip-sel ${S.rt.flt.stage ? 'on' : ''}" title="Pokaż tylko klientów, z którymi nie było kontaktu od 45 dni"><span>Kontakt</span><select data-rtf="stage">${[['', 'dowolny'], ['cold', 'brak 45+ dni']].map(([k, n]) => `<option value="${k}" ${S.rt.flt.stage === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="chip-sel ${S.rt.flt.group ? 'on' : ''}"><span>Grupa</span><select data-rtf="group"><option value="">wszystkie</option>${S.cfg.groups.map((g) => `<option value="${esc(g.key)}" ${S.rt.flt.group === g.key ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
        <label class="chk rt-only ${S.rt.onlyRoute ? 'on' : ''}" title="Ukryj pinezki klientów spoza otwartej trasy"><input type="checkbox" data-rt-only ${S.rt.onlyRoute ? 'checked' : ''}> tylko klienci z trasy</label>
        <span class="m small" id="rt-geo"></span>
        <span class="rt-tools"><button type="button" class="btn sm" data-rt-side title="Zwiń lub rozwiń panel planowania tras">${S.rt.side ? '⇤ Schowaj trasy' : '⇥ Pokaż trasy'}</button><button type="button" class="btn sm" data-rt-full title="Mapa na cały ekran">⛶ Pełny ekran</button></span>
      </div>
      <div class="rt-cats" id="rt-cats"></div>
      <div id="rt-map"></div>
      <div class="rt-legend" id="rt-legend"></div>
    </div></div>`;
  initMap();
  drawSide();
  drawMap(true);
  if (S.rt.places?.length) drawPlaces();
  startGeoPoll();
}
function leaveRoutes() {
  if (S.rt.map) { S.rt.map.remove(); S.rt.map = null; }
  clearInterval(S.rt.poll); S.rt.poll = null; S.routesView = null;
}
function startGeoPoll() {
  clearInterval(S.rt.poll);
  const info = () => {
    const el = document.getElementById('rt-geo'); if (!el) return;
    const on = S.rt.clients.filter((c) => c.lat != null).length;
    el.innerHTML = `${on} z ${S.rt.clients.length} klientów na mapie${S.rt.pending ? ` · <b>dokładny adres ustalam jeszcze dla ${S.rt.pending}</b> (ok. ${((m) => (m >= 90 ? `${Math.round(m / 60)} godz.` : `${m} min`))(Math.max(1, Math.ceil(S.rt.pending * 2 / 60)))}; na razie stoją przy swojej miejscowości)` : ''}${S.rt.noCity ? ` · bez adresu: ${S.rt.noCity}` : ''}${S.rt.notFound ? ` · nie znaleziono adresu: ${S.rt.notFound} (wskaż ręcznie)` : ''}`;
  };
  info();
  if (!S.rt.pending) return;
  S.rt.poll = setInterval(async () => {
    if (!S.rt.map) return clearInterval(S.rt.poll);
    try {
      const mc = await api('/api/map/clients?geocode=0');
      S.rt.clients = mc.clients; S.rt.pending = mc.pending; S.rt.notFound = mc.notFound; drawMap(false); info();
      const r = rtCur(); if (r) { const fresh = await api(`/api/routes/${r.id}`); rtReplace(fresh); drawSide(); }
      if (!mc.pending) clearInterval(S.rt.poll);
    } catch { /* ignoruj */ }
  }, 5000);
}

/* co minutę: aktywna trasa w trybie automatycznym przechodzi sama do kolejnych klientów (serwer liczy wizytę + dojazd) */
setInterval(async () => {
  const r = typeof rtCur === 'function' && S.rt?.map && rtCur();
  if (!r || r.status !== 'active' || !document.getElementById('rt-side')) return;
  try {
    const fresh = await api(`/api/routes/${r.id}`);
    const sig = (x) => x.stops.map((st) => st.status).join() + x.status;
    rtReplace(fresh); drawSide(); if (sig(fresh) !== sig(r)) drawMap(false);
  } catch { /* offline */ }
}, 60e3);
document.addEventListener('toggle', (e) => { if (e.target.matches?.('.rt-peek')) S.rt.peekOpen = e.target.open; }, true);

/* ---------- Mapa ---------- */
function initMap() {
  const map = L.map('rt-map', { zoomControl: true, attributionControl: true }).setView([52.0, 19.3], 6);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(map);
  S.rt.map = map;
  // regiony pod pinezkami i trasą: kolorowe obszary, a nad nimi duże nazwy
  map.createPane('areas').style.zIndex = 310; map.createPane('areaNames').style.zIndex = 320; ['areas', 'areaNames'].forEach((p) => { map.getPane(p).style.pointerEvents = 'none'; });
  map.attributionControl.addAttribution('kody pocztowe: <a href="https://www.geonames.org" target="_blank" rel="noopener">GeoNames</a>');
  AR.sig = ''; AR.img = null;
  S.rt.layers = { areas: L.layerGroup().addTo(map), clients: L.layerGroup().addTo(map), route: L.layerGroup().addTo(map) };
  map.on('zoomend', () => drawMap(false));
  // duże zbliżenie pokazuje pinezki tylko z okolicy – po przesunięciu dorysuj kolejne
  map.on('moveend', () => { if (areasOn()) placeAreaLabels(); if (S.rt.drawn && !S.rt.drawn.contains(map.getBounds()) && !map._popup?.isOpen()) drawMap(false); });
  // ręczne wskazanie położenia klienta (gdy adresu nie da się znaleźć)
  map.on('click', async (e) => {
    const id = S.rt.placing; if (!id) return;
    S.rt.placing = null; document.getElementById('rt-map')?.classList.remove('placing');
    try {
      await api(`/api/map/clients/${id}`, { method: 'PUT', body: { lat: e.latlng.lat, lng: e.latlng.lng } });
      const c = S.rt.clients.find((x) => x.id === id); if (c) { c.lat = e.latlng.lat; c.lng = e.latlng.lng; c.manual = true; }
      const r = rtCur(); if (r) rtReplace(await api(`/api/routes/${r.id}`));
      drawSide(); drawMap(false); toast('Zapisano położenie klienta');
    } catch (er) { toast(er.message, true); }
  });
  map.on('popupopen', (e) => { const el = e.popup.getElement(); el?.querySelectorAll('[data-pop]').forEach((b) => b.addEventListener('click', () => popAction(b.dataset.pop, Number(b.dataset.id)))); });
  setTimeout(() => map.invalidateSize(), 50);
}
/* ---------- Kolor pinezki = opiekun klienta (stały dla danej osoby) + legenda ---------- */
const OWNER_COLORS = ['#1F6FEB', '#E5484D', '#30A46C', '#F76B15', '#8E4EC6', '#0894B3', '#D6409F', '#1B4965', '#3E63DD', '#2B9A66', '#CA244D', '#6E56CF', '#5C7C2F', '#AD5700'];
function ownerColor(id) {
  if (!id) return '#7A8699';
  const ids = (S.cfg.users || []).map((u) => u.id).sort((a, b) => a - b);
  const i = ids.indexOf(Number(id));
  return OWNER_COLORS[(i < 0 ? Number(id) : i) % OWNER_COLORS.length];
}
/* ---------- Kategorie na mapie: Klienci (kolor opiekuna) · Potencjalni i klienci z innych list (żółte) ---------- */
const MAP_YELLOW = '#F5C400';
/** kategorie: obecni klienci, potencjalni + każda lista ręczna (np. „Klienci od Kasi”) – nowe listy dochodzą same */
function mapCats() {
  const secs = S.cfg.sections || [];
  return [
    { key: 'client', name: secs.find((s) => s.type === 'clients')?.name || 'Klienci', label: 'Klient' },
    { key: 'lead', name: secs.find((s) => s.type === 'leads')?.name || 'Potencjalni klienci', label: 'Potencjalny klient' },
    ...secs.filter((s) => s.type === 'clientlist' && s.manual).map((s) => ({ key: `l:${s.id}`, name: s.name, label: s.name })),
  ];
}
/** kategoria klienta: lista ręczna (jak w zakładkach – klient z listy nie jest w „Klienci”) → potencjalny → klient */
function mapCatOf(c) {
  if (!S.rt.memberOf || S.rt.memberOfAt !== S.members) {
    const manual = new Set(mapCats().filter((k) => k.key.startsWith('l:')).map((k) => k.key.slice(2)));
    S.rt.memberOf = new Map();
    Object.entries(S.members || {}).forEach(([sid, ids]) => { if (manual.has(sid)) ids.forEach((id) => { if (!S.rt.memberOf.has(id)) S.rt.memberOf.set(id, `l:${sid}`); }); });
    S.rt.memberOfAt = S.members;
  }
  return S.rt.memberOf.get(c.id) || (c.stage === 'lead' ? 'lead' : 'client');
}
const mapCatLabel = (c) => { const k = mapCatOf(c); return (mapCats().find((x) => x.key === k) || {}).label || 'Klient'; };
/** kolor pinezki klienta: region (gdy regiony są włączone na mapie) albo opiekun */
const pinCol = (c) => (areasOn() && c.region ? areaColor(c.region) : ownerColor(c.ownerId));
const mapPinColor = (c) => (mapCatOf(c) === 'client' ? pinCol(c) : MAP_YELLOW);
function drawCats(all) {
  const el = document.getElementById('rt-cats'); if (!el) return;
  const cnt = new Map(); all.forEach((c) => { const k = mapCatOf(c); cnt.set(k, (cnt.get(k) || 0) + 1); });
  const cats = mapCats().filter((k) => k.key === 'client' || k.key === 'lead' || cnt.get(k.key));
  if (S.rt.flt.cat !== 'all' && !cats.some((k) => k.key === S.rt.flt.cat)) S.rt.flt.cat = 'all';
  const cur = S.rt.flt.cat;
  el.innerHTML = `<span class="m small">Mapa:</span><div class="seg wrap">${cats.map((k) => `<button type="button" class="${cur === k.key ? 'on' : ''}" data-rt-cat="${esc(k.key)}" title="${k.key === 'client' ? 'Twoi obecni klienci – kolor pinezki = opiekun' : 'Żółte pinezki'}">${k.key === 'client' ? '' : '<span class="lg-dot y"></span>'}${esc(k.name)} <small>${cnt.get(k.key) || 0}</small></button>`).join('')}<button type="button" class="${cur === 'all' ? 'on' : ''}" data-rt-cat="all" title="Wszyscy klienci ze wszystkich zakładek na jednej mapie">🗺 Wspólna <small>${all.length}</small></button></div>${areasBarHtml(mapClients(false, false, true))}`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-rt-cat]'); if (!b || !S.rt.map) return;
  S.rt.flt.cat = b.dataset.rtCat;
  try { localStorage.setItem('rt_cat', S.rt.flt.cat); } catch { /* brak */ }
  drawMap(true);
});
function drawLegend(list) {
  const el = document.getElementById('rt-legend'); if (!el) return;
  const cnt = new Map(); list.forEach((c) => cnt.set(c.ownerId || 0, (cnt.get(c.ownerId || 0) || 0) + 1));
  const sel = Number(S.rt.flt.owner) || 0;
  const owners = [...cnt.entries()].map(([id, n]) => ({ id, n, name: id ? userName(id) : 'bez opiekuna' })).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  el.innerHTML = `<span class="lg-t">${areasOn() ? 'Kolor pinezki = region. Opiekunowie:' : 'Opiekunowie:'}</span>${owners.map((o) => `<button type="button" class="lg-i ${sel === o.id ? 'on' : ''}" data-lg-owner="${o.id}" title="${sel === o.id ? 'Pokaż wszystkich' : 'Pokaż tylko klientów tej osoby'}">${areasOn() ? '' : `<span class="lg-dot" style="background:${ownerColor(o.id)}"></span>`}${esc(o.name)} <small>${o.n}</small></button>`).join('') || '<span class="m small">brak klientów na mapie</span>'}
    ${sel ? '<button type="button" class="lg-i" data-lg-owner="">✕ pokaż wszystkich</button>' : ''}
    <span class="lg-sep"></span><span class="lg-i st"><span class="lg-dot y"></span>potencjalni i klienci z innych list (najedź, by zobaczyć kategorię)</span><span class="lg-i st"><span class="pin-num lg-num">1</span>przystanek trasy</span><span class="lg-i st">🏁 start</span>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-lg-owner]'); if (!b) return;
  const v = b.dataset.lgOwner; S.rt.flt.owner = !v || String(S.rt.flt.owner) === v ? '' : v;
  const sel = document.querySelector('[data-rtf="owner"]'); if (sel) { sel.value = S.rt.flt.owner; sel.closest('.chip-sel')?.classList.toggle('on', !!S.rt.flt.owner); }
  drawMap(true);
});
function mapClients(anyOwner, anyCat, anyArea) {
  const f = S.rt.flt; const q = fold(f.q);
  const cold = Date.now() - 45 * 864e5;
  const stOk = (c) => f.stage !== 'cold' || (c.lastNote || c.createdAt || 0) < cold;
  return S.rt.clients.filter((c) => c.lat != null && (anyOwner || !f.owner || c.ownerId === Number(f.owner)) && (!f.group || c.group === f.group) && stOk(c) && (!q || fold(`${c.name} ${c.city}`).includes(q))
    && (anyArea || !f.region || (f.region === '__none' ? !c.region : c.region === f.region)) && (anyCat || !f.cat || f.cat === 'all' || mapCatOf(c) === f.cat));
}
function drawMap(fit) {
  const map = S.rt.map; if (!map) return;
  const r = rtCur();
  const inRoute = new Map((r?.stops || []).map((s, i) => [s.clientId, i + 1]));
  S.rt.layers.clients.clearLayers();
  const only = S.rt.onlyRoute && r && r.stops.length;
  const list = only ? [] : mapClients();
  const singles = clusterClients(list.filter((c) => !inRoute.has(c.id)), map);
  singles.forEach((c) => {
    const col = pinCol(c);
    const y = mapCatOf(c) !== 'client';
    const m = L.marker([c.lat, c.lng], { icon: L.divIcon({ className: 'pin-wrap', html: `<span class="mpin ${y ? 'y' : ''}" style="${y ? `border-color:${col}` : `background:${col}`}"></span>`, iconSize: y ? [14, 14] : [12, 12], iconAnchor: y ? [7, 7] : [6, 6] }), title: `${c.name} · ${mapCatLabel(c)}${c.region ? ` · ${c.region}` : ''} · ${c.ownerId ? userName(c.ownerId) : 'bez opiekuna'}`, draggable: S.rt.moving === c.id, zIndexOffset: y ? 0 : 50 });
    m.bindPopup(() => popupHtml(c, false));
    if (S.rt.moving === c.id) { m.on('dragend', async () => { const p = m.getLatLng(); try { await api(`/api/map/clients/${c.id}`, { method: 'PUT', body: { lat: p.lat, lng: p.lng } }); c.lat = p.lat; c.lng = p.lng; c.manual = true; toast('Zapisano nowe położenie'); } catch (er) { toast(er.message, true); } S.rt.moving = null; drawMap(false); }); }
    S.rt.layers.clients.addLayer(m);
  });
  drawAreas();
  drawLegend(only ? [] : mapClients(true));
  drawCats(only ? [] : mapClients(false, true));
  // trasa
  S.rt.layers.route.clearLayers();
  const pts = [];
  if (r) {
    if (r.start?.lat != null) {
      L.marker([r.start.lat, r.start.lng], { icon: L.divIcon({ className: 'pin-wrap', html: '<span class="pin-start">🏁</span>', iconSize: [26, 26], iconAnchor: [13, 13] }), title: 'Start' }).addTo(S.rt.layers.route);
      pts.push([r.start.lat, r.start.lng]);
    }
    r.stops.forEach((s, i) => {
      if (s.lat == null) return;
      const c = S.rt.clients.find((x) => x.id === s.clientId) || s;
      L.marker([s.lat, s.lng], { icon: L.divIcon({ className: 'pin-wrap', html: `<span class="pin-num st-${s.status}">${i + 1}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }), title: s.name, zIndexOffset: 500 })
        .bindPopup(() => popupHtml({ ...c, id: s.clientId }, true)).addTo(S.rt.layers.route);
      pts.push([s.lat, s.lng]);
    });
    if (r.returnToStart && r.start?.lat != null && pts.length > 1) pts.push([r.start.lat, r.start.lng]);
    if (pts.length > 1) L.polyline(pts, { color: '#00985F', weight: 4, opacity: 0.85, dashArray: '8 8' }).addTo(S.rt.layers.route);
    // odległości między kolejnymi punktami (etykieta w połowie odcinka)
    legSegments(r).forEach((sg) => {
      const pa = S.rt.map.latLngToContainerPoint([sg.a.lat, sg.a.lng]); const pb = S.rt.map.latLngToContainerPoint([sg.b.lat, sg.b.lng]);
      if (pa.distanceTo(pb) < 56) return; // krótki odcinek przy tym przybliżeniu – etykieta zasłoniłaby pinezki
      L.marker([(sg.a.lat + sg.b.lat) / 2, (sg.a.lng + sg.b.lng) / 2], {
        icon: L.divIcon({ className: 'leg-wrap', html: `<span class="leg-lbl">${Math.round(sg.e.km)} km<small>${fmtMin(sg.e.min)}</small></span>`, iconSize: null }),
        interactive: false, keyboard: false, zIndexOffset: 300,
      }).addTo(S.rt.layers.route);
    });
  }
  if (fit) {
    const all = pts.length > 1 || only ? pts : list.map((c) => [c.lat, c.lng]);
    // dużo klientów: kilka odległych adresów (np. z zagranicy) nie oddala mapy do całej Europy
    if (pts.length < 2 && all.length > 100) { const q = (i) => { const v = all.map((x) => x[i]).sort((a, b) => a - b); return [v[Math.floor(v.length * 0.02)], v[Math.floor(v.length * 0.98)]]; }; const [a, b] = [q(0), q(1)]; map.fitBounds([[a[0], b[0]], [a[1], b[1]]], { padding: [10, 10], maxZoom: 12 }); } else if (all.length > 1) map.fitBounds(all, { padding: [30, 30], maxZoom: 12 }); else if (all.length === 1) map.setView(all[0], 11);
  }
}
/* Grupowanie: kropki bliżej niż ~44 px łączą się w kółko z liczbą klientów (kolor = opiekun większości). Kliknięcie przybliża. */
function clusterClients(list, map) {
  const z = map.getZoom();
  S.rt.drawn = null;
  if (list.length < 40) return list;
  if (z >= 13) { if (list.length < 400) return list; S.rt.drawn = map.getBounds().pad(1); return list.filter((c) => S.rt.drawn.contains([c.lat, c.lng])); }
  const cell = z >= 10 ? 38 : z >= 8 ? 48 : 58;
  const grid = new Map();
  list.forEach((c) => { const p = map.project([c.lat, c.lng], z); const k = `${Math.floor(p.x / cell)}|${Math.floor(p.y / cell)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(c); });
  const singles = [];
  grid.forEach((g) => {
    if (g.length < 3) { singles.push(...g); return; }
    const byArea = areasOn();
    const ck = (c) => (mapCatOf(c) === 'client' ? (byArea && c.region ? `a:${c.region}` : c.ownerId || 0) : 'y');
    const nameOf = (id) => (id === 'y' ? 'potencjalni / inne listy' : String(id).startsWith('a:') ? id.slice(2) : id ? userName(id) : 'bez opiekuna');
    const cnt = new Map(); g.forEach((c) => cnt.set(ck(c), (cnt.get(ck(c)) || 0) + 1));
    const parts = [...cnt.entries()].sort((a, b) => b[1] - a[1]);
    const pc = (id) => (id === 'y' ? MAP_YELLOW : String(id).startsWith('a:') ? areaColor(id.slice(2)) : ownerColor(id));
    let acc = 0; const stops = parts.map(([id, n]) => { const a = acc; acc += n / g.length * 100; return `${pc(id)} ${a}% ${acc}%`; }).join(',');
    const lat = g.reduce((s, c) => s + c.lat, 0) / g.length; const lng = g.reduce((s, c) => s + c.lng, 0) / g.length;
    const sz = g.length >= 100 ? 44 : g.length >= 25 ? 38 : 32;
    const m = L.marker([lat, lng], { icon: L.divIcon({ className: 'pin-wrap', html: `<span class="mclu" style="width:${sz}px;height:${sz}px;background:conic-gradient(${stops})"><b>${g.length}</b></span>`, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] }),
      title: `${g.length} klientów: ${parts.map(([id, n]) => `${nameOf(id)} ${n}`).join(', ')}`, zIndexOffset: 100 });
    const b = L.latLngBounds(g.map((c) => [c.lat, c.lng]));
    if (map.distance(b.getSouthWest(), b.getNorthEast()) < 80) m.bindPopup(() => `<div class="pop"><b>${g.length} klientów w tym samym miejscu</b><div style="max-height:220px;overflow:auto;margin-top:6px">${g.map((c) => `<div><span class="lg-dot" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${mapPinColor(c)}"></span> ${esc(c.name)} <small class="m">${esc(mapCatLabel(c))}</small></div>`).join('')}</div></div>`);
    else m.on('click', () => map.fitBounds(b, { padding: [40, 40], maxZoom: Math.min(z + 3, 14) }));
    S.rt.layers.clients.addLayer(m);
  });
  return singles;
}
document.addEventListener('click', (e) => {
  const sb = e.target.closest('[data-rt-side]');
  if (sb) {
    S.rt.side = !S.rt.side; try { localStorage.setItem('rt_side', S.rt.side ? '1' : '0'); } catch { /* brak */ }
    document.getElementById('rt-root')?.classList.toggle('side-off', !S.rt.side);
    sb.textContent = S.rt.side ? '⇤ Schowaj trasy' : '⇥ Pokaż trasy';
    setTimeout(() => S.rt.map?.invalidateSize(), 220); return;
  }
  const fb = e.target.closest('[data-rt-full]');
  if (fb) {
    const w = document.querySelector('.rt-map-wrap'); if (!w) return;
    if (document.fullscreenElement) document.exitFullscreen?.();
    else if (w.requestFullscreen) w.requestFullscreen().catch(() => w.classList.toggle('rt-max'));
    else w.classList.toggle('rt-max');
    setTimeout(() => S.rt.map?.invalidateSize(), 250);
  }
});
document.addEventListener('fullscreenchange', () => setTimeout(() => S.rt.map?.invalidateSize(), 200));
function popupHtml(c, inRoute) {
  const r = rtCur();
  const editable = r && r.mine && r.status !== 'done' && S.rt.edit;
  const ck = mapCatOf(c);
  return `<div class="pop"><b>${flag(c.group)} ${esc(c.name)}</b><br><span class="pop-cat ${ck === 'client' ? '' : 'y'}">${esc(mapCatLabel(c))}</span><br><span class="m">${esc([c.address, [c.postal, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', '))}</span>
    ${c.phone ? `<br><a href="tel:${esc((c.phoneCc || '') + c.phone)}">📞 ${esc(c.phoneCc || '')} ${esc(c.phone)}</a>` : ''}
    ${c.region ? `<br>${areaTag(c.region)}` : ''}${c.ownerId ? `<br><span class="m">opiekun: ${esc(userName(c.ownerId))}</span>` : ''}
    <div class="pop-b">
      ${inRoute ? (editable ? `<button class="btn sm" data-pop="remove" data-id="${c.id}">✕ Usuń z trasy</button>` : '') : S.rt.edit ? `<button class="btn sm pri" data-pop="add" data-id="${c.id}">＋ Dodaj do trasy</button>` : ''}
      <button class="btn sm" data-pop="open" data-id="${c.id}">Otwórz klienta</button>
      ${!inRoute ? `<button class="btn sm ghost" data-pop="move" data-id="${c.id}" title="Pinezka stoi w złym miejscu?">✥ Przesuń pinezkę</button>` : ''}
      ${!inRoute && c.manual ? `<button class="btn sm ghost" data-pop="reset" data-id="${c.id}">↺ Położenie z adresu</button>` : ''}
    </div></div>`;
}
async function popAction(act, id) {
  S.rt.map?.closePopup();
  try {
    if (act === 'open') return openClient(id);
    if (act === 'add') return addStops([id]);
    if (act === 'remove') { const r = rtCur(); return saveStops(r, r.stops.filter((s) => s.clientId !== id)); }
    if (act === 'move') { S.rt.moving = id; drawMap(false); toast('Przeciągnij pinezkę w dobre miejsce'); return; }
    if (act === 'reset') { await api(`/api/map/clients/${id}`, { method: 'PUT', body: { reset: true } }); toast('Położenie zostanie ustalone z adresu'); const mc = await api('/api/map/clients'); S.rt.clients = mc.clients; S.rt.pending = mc.pending; drawMap(false); startGeoPoll(); }
  } catch (er) { toast(er.message, true); }
}

/* ---------- Wybór klienta do trasy (własna lista podpowiedzi – nie znika przy odświeżaniu) ---------- */
function rtSuggHtml(r) {
  const q = fold(S.rt.q || '').trim();
  if (!q) return '';
  const list = S.clients.filter((c) => !r.stops.some((s) => s.clientId === c.id) && fold(`${c.name} ${c.city || ''} ${c.address || ''}`).includes(q)).slice(0, 12);
  return list.map((c) => `<button type="button" class="rt-sg" data-rt-pick="${c.id}"><b>${esc(c.name)}</b><small class="m">${esc([c.address, c.city].filter(Boolean).join(', '))}</small></button>`).join('')
    + `${list.length ? '' : '<div class="m small pad">Brak takiego klienta w bazie.</div>'}<button type="button" class="rt-sg rt-sg-new" data-rt-newc><b>🆕 Nowy klient: „${esc((S.rt.q || '').trim())}”</b><small class="m">dopisz do bazy i dodaj do trasy jako nowego klienta</small></button>`;
}
/* ---------- Panel boczny ---------- */
/** podgląd: kogo jeszcze mam dziś odwiedzić + najbliższe zaplanowane trasy (klienci) */
function rtPlanPeekHtml(r) {
  const left = r.status === 'active' ? r.stops.filter((s) => s.status === 'todo' || s.status === 'here') : [];
  const p = planOf(r); const idx = (s) => r.stops.indexOf(s);
  const td = new Date(); const today = `${td.getFullYear()}-${String(td.getMonth() + 1).padStart(2, '0')}-${String(td.getDate()).padStart(2, '0')}`;
  const upcoming = S.rt.routes.filter((x) => x.id !== r.id && x.status === 'planned' && !x.archived && x.planDate >= today && x.stops.length).sort((a, b) => (a.planDate + a.departTime).localeCompare(b.planDate + b.departTime)).slice(0, 6);
  if (!left.length && !upcoming.length) return '';
  const day = (d) => { const x = new Date(`${d}T12:00:00`); return `${DAYS[x.getDay()]} ${x.getDate()}.${String(x.getMonth() + 1).padStart(2, '0')}`; };
  return `<details class="rt-peek" ${S.rt.peekOpen ? 'open' : ''}><summary>📋 Plan wizyt – ${left.length ? `dziś zostało: <b>${left.length}</b>` : ''}${left.length && upcoming.length ? ' · ' : ''}${upcoming.length ? `zaplanowane trasy: <b>${upcoming.length}</b>` : ''}</summary>
    ${left.length ? `<div class="rt-peek-h">Dziś (ta trasa)</div><ol>${left.map((s) => `<li><b>${esc(s.name)}</b> <span class="m">${esc(s.city || '')}</span> <span class="m small">· ${s.status === 'here' ? 'teraz' : `ok. ${hm(p.legs[idx(s)].arrive)}`}</span></li>`).join('')}</ol>` : ''}
    ${upcoming.map((x) => `<div class="rt-peek-h"><button class="link" data-rt-open="${x.id}">${day(x.planDate)} · ${esc(x.title)}</button> <span class="m small">wyjazd ${x.departTime} · ${x.stops.length} ${x.stops.length === 1 ? 'klient' : 'klientów'}</span></div>
      <ol>${x.stops.map((s) => `<li>${esc(s.name)} <span class="m">${esc(s.city || '')}</span></li>`).join('')}</ol>`).join('')}
  </details>`;
}
function drawSide(force) {
  const el = document.getElementById('rt-side'); if (!el) return;
  // gdy użytkownik coś wpisuje / wybiera w panelu – nie przerysowuj (odświeżymy po wyjściu z pola)
  const ae = document.activeElement;
  if (!force && ae && el.contains(ae) && ae.matches('input:not([type=checkbox]),select,textarea')) { S.rt.dirty = true; return; }
  S.rt.dirty = false;
  const r = rtCur();
  if (r) { el.innerHTML = editorHtml(r); return; }
  const planned = S.rt.routes.filter((x) => x.status !== 'active');
  const active = S.rt.routes.filter((x) => x.status === 'active');
  const t = S.rt.tab;
  el.innerHTML = `<div class="seg full"><button data-rt-tab="planned" class="${t === 'planned' ? 'on' : ''}">Zaplanowane (${planned.length + active.length})</button><button data-rt-tab="archive" class="${t === 'archive' ? 'on' : ''}">Archiwum</button></div>
    ${t === 'planned' ? `${S.rt.edit ? '<button class="btn pri full mt" data-rt="new">＋ Nowa trasa</button>' : ''}
      <div class="rt-list">${[...active, ...planned].map(routeCardHtml).join('') || '<p class="m pad">Brak zaplanowanych tras. Utwórz trasę, a potem dodawaj klientów kliknięciem pinezki na mapie.</p>'}</div>
      <label class="chk rt-frommeet"><input type="checkbox" data-rt-frommeet ${S.rt.settings?.fromMeetings !== false ? 'checked' : ''}> <span>🤝 <b>Twórz trasy automatycznie z umówionych spotkań</b> (dzień ze spotkaniami = trasa, klienci w kolejności godzin)</span></label>
      <p class="m small">Trasy możesz planować na dowolne dni i uruchomić przyciskiem <b>RUSZAM</b>, gdy wyjeżdżasz.</p>`
      : `<div class="rt-list">${S.rt.archive.map(routeCardHtml).join('') || '<p class="m pad">Archiwum jest puste.</p>'}</div>`}`;
}
/** ostrzeżenie, gdy wg wyliczeń nie zdążysz na umówione spotkanie */
function rtLate(r, s) {
  if (!s.apptAt || s.status !== 'todo') return '';
  const l = planOf(r).legs[r.stops.indexOf(s)]; const late = Math.round(((l.leave - s.visitMin * 60e3) - s.apptAt) / 60e3);
  return late > 5 ? ` <span class="pill red" title="Wg szacunku dojazdu nie zdążysz na czas">⚠ spóźnienie ok. ${late} min</span>` : '';
}
function routeCardHtml(r) {
  const done = r.stops.filter((s) => s.status === 'done').length;
  const d = new Date(`${r.planDate}T12:00:00`);
  return `<div class="rt-card ${r.status === 'active' ? 'active' : ''}" data-rt-open="${r.id}">
    <div class="rt-date"><b>${d.getDate()}</b><small>${['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'][d.getMonth()]}</small><small>${DAYS[d.getDay()]}</small></div>
    <div class="grow"><b>${esc(r.title)}</b>${r.fromMeetings ? ' <span class="pill blue" title="Utworzona automatycznie z umówionych spotkań">z kalendarza</span>' : ''}${r.status === 'active' ? ' <span class="pill green">● w trasie</span>' : ''}${r.goAt && r.status !== 'active' ? ` <span class="pill blue" title="Trasa ruszy sama">⏱ start ${hm(r.goAt)}</span>` : ''}${rtDayCount(r) > 1 ? ` <span class="pill grey">${rtDayCount(r)} dni</span>` : ''}${r.shared ? ' <span class="pill blue" title="Widoczna na Tablicy ogólnej">📌</span>' : ''}${!r.mine ? ` <span class="pill grey">${esc(r.owner)}</span>` : ''}<br>
      <small class="m">${r.departTime} · ${r.stops.length} ${r.stops.length === 1 ? 'klient' : 'klientów'}${r.archived ? ` · odwiedzono ${done}/${r.stops.length}` : ''} · ${esc(r.stops.slice(0, 3).map((s) => s.city || s.name).join(' → '))}${r.stops.length > 3 ? '…' : ''}</small></div>
    ${r.archived && r.mine ? `<span class="rt-acts"><button class="icon-btn" data-rt="dup" data-id="${r.id}" title="Zaplanuj ponownie">⟳</button><button class="icon-btn del" data-rt="del" data-id="${r.id}" title="Usuń">✕</button></span>` : ''}
  </div>`;
}
/** Nagłówek dnia trasy wielodniowej: koniec poprzedniego dnia (nocleg) + wyjazd tego dnia */
function rtDayDivider(r, l, i, ro) {
  const multi = rtDayCount(r) > 1;
  if (i === 0) return multi ? `<li class="rt-day"><div class="rt-day-h"><b>Dzień 1</b> · ${rtDateLbl(rtDayMs(r, 1, r.departTime))} · wyjazd ${esc(r.departTime)}</div></li>` : '';
  const ds = l.dayStart; if (!ds) return '';
  const st = ds.stay;
  return `<li class="rt-day" data-day="${ds.day}">
    <div class="rt-day-end"><span>🌙 <b>Koniec dnia ${ds.day - 1}</b>${ds.endPrev ? ` · ok. ${hm(ds.endPrev)}` : ''}${ds.toStay ? ` · dojazd na nocleg ≈ ${Math.round(ds.toStay.km)} km, ${fmtMin(ds.toStay.min)}` : ''}<br>
      <small class="m">Nocleg: <b>${esc(st.label || (st.lat != null ? 'wskazane miejsce' : 'nie ustawiono – dzień zaczyna się od ostatniego klienta'))}</b></small></span>
      ${ro ? '' : `<span class="rt-day-acts"><button class="btn sm" data-rt="stay" data-day="${ds.day}">${st.label || st.lat != null ? 'Zmień nocleg' : '＋ Nocleg'}</button><button class="btn sm ghost" data-rt="unday" data-day="${ds.day}" title="Połącz z poprzednim dniem">✕ Połącz dni</button></span>`}</div>
    <div class="rt-day-h"><b>Dzień ${ds.day}</b> · ${rtDateLbl(ds.at)} · wyjazd ${ro ? esc(ds.depart) : `<input type="time" data-rt-daydep="${ds.day}" value="${esc(ds.depart)}" aria-label="Wyjazd dnia ${ds.day}">`}</div>
  </li>`;
}
function editorHtml(r) {
  const ro = !r.mine || r.archived || !S.rt.edit;
  const act = r.status === 'active';
  const p = planOf(r);
  const dis = ro ? 'disabled' : '';
  const mins = [15, 20, 30, 45, 60, 90, 120, 180, 240];
  return `<div class="rt-ed">
    <div class="rt-ed-h"><button class="btn ghost sm" data-rt="back">← Trasy</button><span class="spacer"></span>
      ${act ? '<span class="pill green">● w trasie</span>' : r.archived ? '<span class="pill grey">archiwum</span>' : '<span class="pill blue">zaplanowana</span>'}</div>
    ${!act && !r.archived && r.goAt ? `<div class="rt-live"><div>⏱ Trasa ruszy sama <b>${rtDateLbl(r.goAt)} o ${hm(r.goAt)}</b>${r.goShared ? ' i pokaże się na Tablicy ogólnej' : ''}.</div>${r.mine && S.rt.edit ? '<div class="btn-row"><button class="btn sm" data-rt="gonow">🚗 Ruszam teraz</button><button class="btn sm ghost" data-rt="gocancel">Anuluj start</button></div>' : ''}</div>` : ''}
    <input class="rt-title" data-rtv="title" value="${esc(r.title)}" ${dis} maxlength="200" aria-label="Nazwa trasy">
    <div class="grid2">
      <label class="field"><span>Dzień</span><input type="date" data-rtv="planDate" value="${esc(r.planDate)}" ${dis}></label>
      <label class="field"><span>Wyjazd</span><input type="time" data-rtv="departTime" value="${esc(r.departTime)}" ${dis}></label>
    </div>
    <div class="rt-start"><span>🏁</span><div class="grow"><small class="m">Start</small><br><b>${esc(r.start?.label || 'nie ustawiono')}</b></div>
      ${ro ? '' : '<button class="btn sm" data-rt="start-set">Zmień</button>'}</div>
    ${ro ? '' : `<label class="chk"><input type="checkbox" data-rtv="returnToStart" ${r.returnToStart ? 'checked' : ''}> powrót do punktu startowego</label>`}
    ${act ? `<div class="rt-live"><div>W trasie od <b>${hm(r.startedAt)}</b></div>
      <label class="chk"><input type="checkbox" data-rt-share ${r.shared ? 'checked' : ''}> <span>pokazuj na <b>Tablicy ogólnej</b>, że jestem w trasie i u kogo</span></label>
      ${r.mine ? `<label class="chk"><input type="checkbox" data-rt-auto ${r.auto !== false ? 'checked' : ''}> <span>⏱ <b>automatycznie</b> przechodź do kolejnego klienta (czas wizyty + dojazd wg mapy) – bez klikania „Jestem tu”</span></label>` : ''}</div>` : ''}
    ${rtPlanPeekHtml(r)}
    <ol class="rt-stops">${r.stops.map((s, i) => {
      const l = p.legs[i];
      return `${rtDayDivider(r, l, i, ro)}<li class="st-${s.status}" data-stop="${s.id}" data-cid="${s.clientId}">
        <div class="rt-leg">${l.leg ? `↓ ≈ ${Math.round(l.leg.km)} km · ${fmtMin(l.leg.min)}` : i === 0 && r.start?.lat == null ? '↓ ustaw start, aby policzyć dojazd' : s.lat == null ? (s.geoPending ? '↓ ⏳ ustalanie położenia…' : '↓ brak położenia') : ''}</div>
        <div class="rt-stop">
          <span class="rt-n">${i + 1}</span>
          <div class="grow"><b>${s.canSee ? `<button class="link" data-rt="client" data-id="${s.clientId}">${esc(s.name)}</button>` : esc(s.name)}</b>${s.notes ? ` <span class="pill blue" title="Notatki z tej trasy">📝 ${s.notes}</span>` : ''}${s.apptAt ? ` <span class="pill green" title="Umówione spotkanie z kalendarza">🤝 spotkanie ${hm(s.apptAt)}</span>` : ''}${s.isNew ? ' <span class="pill new-cl" title="Pierwsza wizyta u nowego klienta – widać to też na Tablicy ogólnej i w Panelu centralnym">🆕 nowy klient</span>' : ''}${rtLate(r, s)}<br>
            <small class="m">${s.address || s.city ? esc(fullAddr(s).replace(/, Polska$/, '')) : 'brak adresu'}${!hasStreet(s) ? ' · <b class="warn-t">⚠ brak ulicy – nawigacja poprowadzi do centrum miejscowości</b>' : ''}${s.lat == null ? (s.geoPending ? ' · ⏳ ustalanie położenia…' : ' · ⚠ nie znaleziono adresu') : ''}</small>
            ${s.lat == null && !s.geoPending && r.mine && S.rt.edit ? `<button class="btn sm" data-rt="place" data-id="${s.clientId}">📍 Wskaż na mapie</button>` : ''}<br>
            <small class="rt-eta">${s.status === 'done' ? `✓ odwiedzono ${s.doneAt ? hm(s.doneAt) : ''}` : s.status === 'skipped' ? 'pominięto' : s.status === 'here' ? `📍 u klienta od ${hm(s.arrivedAt)}${r.auto !== false ? ` · kolejny klient ok. <b>${hm((s.arrivedAt || 0) + s.visitMin * 60e3)}</b> (auto)` : ''}` : `przyjazd ok. <b>${hm(l.arrive)}</b> · wyjazd ok. ${hm(l.leave)}`}</small></div>
          ${ro ? `<span class="m small">${s.visitMin} min</span>` : `<select data-visit title="Czas wizyty">${mins.map((m) => `<option value="${m}" ${s.visitMin === m ? 'selected' : ''}>${fmtMin(m)}</option>`).join('')}</select>`}
          ${ro || act ? '' : `<span class="ord"><button class="icon-btn" data-mv="-1" ${i === 0 ? 'disabled' : ''}>▲</button><button class="icon-btn" data-mv="1" ${i === r.stops.length - 1 ? 'disabled' : ''}>▼</button>${i < r.stops.length - 1 && (r.stops[i + 1].day || 1) === (s.day || 1) ? '<button class="icon-btn" data-rt="dayend" title="Koniec dnia po tym kliencie – kolejni klienci następnego dnia">🌙</button>' : ''}</span><button class="icon-btn del" data-rt="rm">✕</button>`}
        </div>
        ${act && r.mine ? `<div class="rt-stop-acts">
          ${s.status === 'todo' ? '<button class="btn sm pri" data-st="here">📍 Jestem tu</button>' : ''}
          ${s.status === 'here' ? '<button class="btn sm pri" data-st="done">✓ Zakończ wizytę</button>' : ''}
          ${s.status === 'todo' || s.status === 'here' ? '<button class="btn sm ghost" data-st="skipped">Pomiń</button>' : '<button class="btn sm ghost" data-st="todo">↺ Cofnij</button>'}
          ${s.phone ? `<a class="btn sm" href="tel:${esc((s.phoneCc || '') + s.phone)}">📞</a>` : ''}
        </div>` : ''}
        ${r.mine && S.rt.edit && s.canSee ? `<div class="rt-stop-acts"><a class="btn sm" href="${esc(navUrl(s))}" target="_blank" rel="noopener" title="${esc(fullAddr(s))}">🧭 Nawiguj</a>${!hasStreet(s) ? '<button class="btn sm" data-rt="addr">✎ Uzupełnij adres</button>' : ''}<button class="btn sm ${s.isNew ? 'on' : ''}" data-rt="newtog" title="Oznacz jako wizytę u nowego klienta">🆕 ${s.isNew ? 'nowy klient ✓' : 'nowy klient?'}</button><button class="btn sm" data-rt="note">📝 Notatka</button><button class="btn sm" data-rt="task">✓ Zadanie</button></div>` : ''}
      </li>`;
    }).join('') || '<li class="m pad">Dodaj klientów: kliknij pinezkę na mapie → „Dodaj do trasy”, albo wybierz z listy poniżej.</li>'}</ol>
    ${p.back ? `<div class="rt-leg">↓ powrót ≈ ${Math.round(p.back.km)} km · ${fmtMin(p.back.min)}</div>` : ''}
    ${ro ? '' : `<div class="rt-pick"><input data-rt-q placeholder="＋ Dodaj klienta – wpisz nazwę lub miejscowość…" autocomplete="off" value="${esc(S.rt.q || '')}"><div class="rt-sugg" id="rt-sugg">${rtSuggHtml(r)}</div></div>`}
    ${r.stops.length ? `<div class="rt-sum"><div><b>≈ ${Math.round(p.km)} km</b><small>dystans</small></div><div><b>${fmtMin(p.drive)}</b><small>jazda</small></div><div><b>${fmtMin(p.visits)}</b><small>wizyty</small></div><div><b>${rtDayCount(r) > 1 ? `${rtDateLbl(p.end)} ` : ''}${hm(p.end)}</b><small>${r.returnToStart ? 'powrót' : 'koniec'}</small></div></div>
      <p class="m small">Czasy w CRM są szacunkowe (odległość w linii prostej). Dokładne czasy z korkami pokaże Google Maps.${p.unknown ? ' Część klientów nie ma jeszcze położenia na mapie.' : ''}</p>` : ''}
    <div class="rt-btns">
      ${ro || act || r.stops.length < 2 ? '' : '<button class="btn" data-rt="optimize">🔀 Ułóż kolejność</button>'}
      ${r.stops.length ? '<button class="btn" data-rt="gmaps">🗺 Otwórz w Google Maps</button><button class="btn" data-rt="image">🖼 Pobierz mapkę</button>' : ''}
      ${r.mine && !r.archived && r.stops.length ? '<button class="btn" data-rt="calendar">📅 Zapisz w kalendarzu</button>' : ''}
    </div>
    ${r.mine && S.rt.edit ? `<div class="rt-btns">
      ${!act && !r.archived && r.stops.length && !r.goAt ? '<button class="btn go" data-rt="go">🚗 RUSZAM</button>' : ''}
      ${act ? '<button class="btn pri" data-rt="finish">🏁 Zakończ trasę</button>' : ''}
      ${!act && !r.archived ? '<button class="btn ghost" data-rt="archive">Archiwizuj</button>' : ''}
      ${r.archived ? '<button class="btn" data-rt="dup">⟳ Zaplanuj ponownie</button><button class="btn ghost" data-rt="unarchive">Przywróć</button>' : ''}
      <button class="btn ghost danger" data-rt="del">Usuń trasę</button></div>` : ''}
  </div>`;
}

/* ---------- Akcje ---------- */
async function saveRoute(r, body) {
  const fresh = await api(`/api/routes/${r.id}`, { method: 'PATCH', body });
  rtReplace(fresh); drawSide(); drawMap(false);
  return fresh;
}
const stopsBody = (stops) => stops.map((s) => ({ clientId: s.clientId, visitMin: s.visitMin, isNew: !!s.isNew, day: s.day || 1 }));
const saveStops = (r, stops) => saveRoute(r, { stops: stopsBody(stops) });
async function newRoute(clientIds = []) {
  const d = new Date(Date.now() + 864e5);
  const r = await api('/api/routes', { method: 'POST', body: { title: `Trasa ${pad(d.getDate())}.${pad(d.getMonth() + 1)}`, planDate: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, clientIds } });
  S.rt.routes.push(r); S.rt.cur = r.id; S.rt.tab = 'planned';
  return r;
}
async function addStops(ids, isNew = false) {
  let r = rtCur();
  if (!r || !r.mine || r.archived) r = await newRoute([]);
  const vm = S.rt.settings?.visitMin || 45;
  const add = ids.filter((id) => !r.stops.some((s) => s.clientId === id)).map((id) => ({ clientId: id, visitMin: vm, isNew, day: rtDayCount(r) }));
  if (!add.length) return toast('Ten klient już jest na trasie');
  await saveStops(r, [...r.stops, ...add]);
  toast(add.length === 1 ? 'Dodano do trasy' : `Dodano do trasy: ${add.length}`);
}
/* Z listy klientów (zaznaczeni) → trasa */
async function addToRouteDialog(ids) {
  const sec = S.cfg.sections.find((x) => x.type === 'routes');
  if (!sec) return toast('Brak sekcji Trasy', true);
  const planned = (await api('/api/routes')).filter((r) => r.mine && r.status !== 'done');
  modal(`Dodaj do trasy – ${ids.length} klientów`, `<label class="field"><span>Trasa</span><select name="r"><option value="new">＋ nowa trasa</option>${planned.map((r) => `<option value="${r.id}">${esc(r.title)} · ${esc(r.planDate)} (${r.stops.length})</option>`).join('')}</select></label>`, {
    submit: 'Dodaj',
    onSubmit: async (fd) => {
      const v = fd.get('r');
      if (v === 'new') { S.rt.routes = planned; await newRoute(ids); } else {
        const r = planned.find((x) => x.id === Number(v));
        S.rt.routes = planned; S.rt.cur = r.id;
        await api(`/api/routes/${r.id}`, { method: 'PATCH', body: { stops: [...r.stops, ...ids.filter((id) => !r.stops.some((s) => s.clientId === id)).map((id) => ({ clientId: id, visitMin: S.rt.settings?.visitMin || 45, day: rtDayCount(r) }))].map((s) => ({ clientId: s.clientId, visitMin: s.visitMin, day: s.day || 1 })) } });
      }
      S.selected.clear();
      go(sec.id);
    },
  });
}
/** Wyszukiwanie adresu z listą trafień do wyboru (start trasy, nocleg) – zamiast brania pierwszego wyniku */
function geoPicker(m, cur) {
  const f = m.form; const inp = f.querySelector('[name=q]');
  inp.closest('label').insertAdjacentHTML('afterend', '<div class="geo-list" data-geo-list></div>');
  const box = f.querySelector('[data-geo-list]'); let list = [];
  if (cur && cur.lat != null && cur.label && cur.label === inp.value) { f.dataset.lat = cur.lat; f.dataset.lng = cur.lng; }
  const run = async () => {
    const q = inp.value.trim(); if (q.length < 3) { box.innerHTML = '<small class="m">Wpisz adres: ulica, numer, miejscowość albo nazwę miejsca (np. hotelu)</small>'; return []; }
    box.innerHTML = '<small class="m">Szukam na mapie…</small>';
    try {
      list = await api(`/api/geo/search?list=1&q=${encodeURIComponent(q)}`);
      box.innerHTML = list.length ? `<small class="m">Wybierz dokładne miejsce:</small>${list.map((g, i) => `<button type="button" class="geo-opt" data-i="${i}">📍 ${esc(g.label)}</button>`).join('')}`
        : '<small class="m">Nie znaleziono – wpisz dokładniej (ulica, numer, kod, miejscowość)</small>';
    } catch (er) { list = []; box.innerHTML = `<small class="m">${esc(er.message)}</small>`; }
    return list;
  };
  const choose = (g) => { f.dataset.lat = g.lat; f.dataset.lng = g.lng; inp.value = g.label; box.innerHTML = `<small class="ok-t">✓ Wybrano: ${esc(g.label)}</small>`; };
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) choose(list[Number(b.dataset.i)]); });
  f.querySelector('[data-find]')?.addEventListener('click', run);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !f.dataset.lat) { e.preventDefault(); run(); } });
  inp.addEventListener('input', () => { delete f.dataset.lat; delete f.dataset.lng; box.innerHTML = ''; });
  return {
    async pick() {
      if (f.dataset.lat) return { lat: Number(f.dataset.lat), lng: Number(f.dataset.lng), label: inp.value };
      const l = await run();
      if (l.length === 1) { choose(l[0]); return l[0]; }
      throw new Error(l.length ? 'Wybierz właściwy adres z listy pod polem' : 'Nie znaleziono takiego adresu');
    },
  };
}
function startDialog(r) {
  const st = S.rt.settings || {};
  const m = modal('Punkt startowy', `
    <label class="field"><span>Adres lub miejscowość</span><input name="q" value="${esc(r.start?.label || st.label || '')}" placeholder="np. ul. Długa 5, Kraków" required></label>
    <div class="btn-row"><button type="button" class="btn sm pri" data-find>🔍 Szukaj na mapie</button><button type="button" class="btn sm" data-here>📍 Moja obecna lokalizacja</button></div>
    <label class="chk"><input type="checkbox" name="def" ${st.label ? '' : 'checked'}> zapisz jako mój domyślny start (np. biuro)</label>
    <label class="field"><span>Domyślny czas wizyty</span><select name="vm">${[15, 20, 30, 45, 60, 90, 120].map((x) => `<option value="${x}" ${Number(st.visitMin || 45) === x ? 'selected' : ''}>${fmtMin(x)}</option>`).join('')}</select></label>`, {
    submit: 'Ustaw',
    onSubmit: async (fd) => {
      const g = await gp.pick();
      await saveRoute(r, { start: g });
      if (fd.get('def')) S.rt.settings = await api('/api/routes/settings', { method: 'PUT', body: { label: g.label, lat: g.lat, lng: g.lng, departTime: r.departTime, visitMin: Number(fd.get('vm')) } });
      drawMap(true);
    },
  });
  const gp = geoPicker(m, r.start?.label ? r.start : st);
  m.form.querySelector('[data-here]').addEventListener('click', () => {
    if (!navigator.geolocation) return toast('Brak dostępu do lokalizacji', true);
    navigator.geolocation.getCurrentPosition((pos) => {
      m.form.querySelector('[name=q]').value = 'Moja lokalizacja';
      m.form.dataset.lat = pos.coords.latitude; m.form.dataset.lng = pos.coords.longitude;
      toast('Pobrano lokalizację');
    }, () => toast('Nie udało się pobrać lokalizacji – zezwól w przeglądarce', true), { enableHighAccuracy: true, timeout: 10000 });
  });
}
function stayDialog(r, d) {
  const di = rtDay(r, d);
  const m = modal(`Nocleg – koniec dnia ${d - 1}`, `
    <label class="field"><span>Adres hotelu lub miejscowość</span><input name="q" value="${esc(di.stay.label || '')}" placeholder="np. Hotel Mazury, Olsztyn" required></label>
    <div class="btn-row"><button type="button" class="btn sm pri" data-find>🔍 Szukaj na mapie</button><button type="button" class="btn sm" data-here>📍 Moja obecna lokalizacja</button>${di.stay.label || di.stay.lat != null ? '<button type="button" class="btn sm ghost" data-clear>Bez noclegu</button>' : ''}</div>
    <p class="m small">Dzień ${d - 1} skończy się dojazdem tutaj, a dzień ${d} zacznie się stąd o godzinie wyjazdu.</p>`, {
    submit: 'Zapisz nocleg',
    onSubmit: async (fd) => {
      const g = await gp.pick();
      await saveRoute(r, { days: [...(r.days || []).filter((x) => x.day !== d), { ...di, stay: g }] }); drawMap(true);
    },
  });
  const gp = geoPicker(m, di.stay);
  m.form.querySelector('[data-clear]')?.addEventListener('click', async () => { m.close(); try { await saveRoute(r, { days: [...(r.days || []).filter((x) => x.day !== d), { ...di, stay: { label: '', lat: null, lng: null } }] }); } catch (er) { toast(er.message, true); } });
  m.form.querySelector('[data-here]').addEventListener('click', () => {
    if (!navigator.geolocation) return toast('Brak dostępu do lokalizacji', true);
    navigator.geolocation.getCurrentPosition((pos) => { m.form.querySelector('[name=q]').value = 'Moja lokalizacja'; m.form.dataset.lat = pos.coords.latitude; m.form.dataset.lng = pos.coords.longitude; toast('Pobrano lokalizację'); },
      () => toast('Nie udało się pobrać lokalizacji – zezwól w przeglądarce', true), { enableHighAccuracy: true, timeout: 10000 });
  });
}
function goDialog(r) {
  const future = r.planDate > rtToday();
  const at = rtDayMs(r, 1, r.departTime);
  modal('🚗 RUSZAM', `
    <p>Trasa <b>${esc(r.title)}</b>: ${r.stops.length} ${r.stops.length === 1 ? 'klient' : 'klientów'}${rtDayCount(r) > 1 ? `, ${rtDayCount(r)} dni` : ''}.</p>
    ${future ? `<div class="field"><span>Kiedy ruszasz?</span>
      <label class="chk" style="white-space:normal;align-items:flex-start"><input type="radio" name="when" value="plan" checked> <span><b>${rtDateLbl(at)} o ${esc(r.departTime)}</b> – trasa ruszy sama o tej godzinie (do tego czasu nie pokaże się, że jesteś w trasie)</span></label>
      <label class="chk"><input type="radio" name="when" value="now"> <span>Ruszam teraz</span></label></div>` : ''}
    <label class="chk big-chk"><input type="checkbox" name="share"> <span><b>Udostępnij na Tablicy ogólnej</b><br><small class="m">Wszyscy pracownicy zobaczą, że jesteś w trasie, u którego klienta jesteś i dokąd jedziesz. Udostępnianie wyłączysz w każdej chwili i kończy się samo po zakończeniu trasy.</small></span></label>`, {
    submit: 'Ruszam',
    onSubmit: async (fd) => {
      const nowGo = !future || fd.get('when') === 'now';
      const fresh = await api(`/api/routes/${r.id}/start`, { method: 'POST', body: { shared: !!fd.get('share'), now: nowGo } });
      if (fresh.status === 'active') S.rt.routes.forEach((x) => { if (x.status === 'active' && x.id !== r.id) x.status = 'done'; });
      rtReplace(fresh); drawSide(); drawMap(false);
      if (fresh.status !== 'active') return toast(`Trasa ruszy sama ${rtDateLbl(fresh.goAt)} o ${hm(fresh.goAt)}`);
      toast(fresh.shared ? 'Szerokiej drogi! Trasa widoczna na Tablicy ogólnej' : 'Szerokiej drogi!');
      const links = gmapsLinks(fresh);
      if (links.length === 1 && isMobile()) window.open(links[0].url, '_blank', 'noopener');
    },
  });
}
function gmapsDialog(r) {
  const links = gmapsLinks(r);
  if (links.length === 1) return window.open(links[0].url, '_blank', 'noopener');
  modal('Trasa w Google Maps', `<p class="muted">Google Maps przyjmuje do 10 punktów naraz, dlatego trasa jest podzielona na części. Otwieraj je po kolei.</p>
    <div class="btn-row col">${links.map((l, i) => `<a class="btn" target="_blank" rel="noopener" href="${esc(l.url)}">🗺 Część ${i + 1} (${l.n} punktów)</a>`).join('')}</div>`, { cancel: 'Zamknij' });
}
async function calendarDialog(r) {
  const p = planOf(r);
  const todo = r.stops.map((s, i) => ({ s, l: p.legs[i] })).filter((x) => x.s.status === 'todo' && !x.s.meetingId);
  if (!todo.length) return toast('Wszystkie wizyty z tej trasy są już w kalendarzu jako spotkania');
  if (!(await confirmDialog(`Dodać do kalendarza ${todo.length} spotkań (wizyt) z wyliczonymi godzinami przyjazdu? Przypomnienie 30 min przed.`, 'Zapisz w kalendarzu'))) return;
  let n = 0;
  for (const { s, l } of todo) {
    try {
      await api(`/api/ws/${S.me.id}/meetings`, { method: 'POST', body: { title: `🚗 Wizyta: ${s.name}`, clientId: s.clientId, meetingAt: l.arrive, durationMin: s.visitMin, location: [s.address, s.city].filter(Boolean).join(', '), remindBefore: 30 } });
      n++;
    } catch (er) { toast(er.message, true); }
  }
  S.listsAt = 0;
  toast(`Dodano do kalendarza: ${n} wizyt`);
}

document.addEventListener('click', async (e) => {
  if (!e.target.closest('#rt-side')) return;
  const tab = e.target.closest('[data-rt-tab]');
  try {
    if (tab) { S.rt.tab = tab.dataset.rtTab; if (S.rt.tab === 'archive') S.rt.archive = await api('/api/routes?view=archive'); return drawSide(); }
    const open = e.target.closest('[data-rt-open]');
    const btn = e.target.closest('[data-rt],[data-st],[data-mv]');
    if (open && !btn) { S.rt.cur = Number(open.dataset.rtOpen); drawSide(); drawMap(true); return; }
    if (!btn) return;
    const r = rtCur() || S.rt.archive.find((x) => x.id === Number(btn.dataset.id)) || S.rt.routes.find((x) => x.id === Number(btn.dataset.id));
    const li = btn.closest('[data-stop]');
    const stop = li && r?.stops.find((s) => s.id === Number(li.dataset.stop));
    if (btn.dataset.mv) { const i = r.stops.indexOf(stop); const ds = r.stops.map((x) => x.day || 1); return saveStops(r, moveIn(r.stops, i, Number(btn.dataset.mv)).map((x, k) => ({ ...x, day: ds[k] }))); }
    if (btn.dataset.st) {
      const fresh = await api(`/api/routes/${r.id}/stops/${stop.id}`, { method: 'POST', body: { status: btn.dataset.st } });
      rtReplace(fresh); drawSide(); drawMap(false);
      if (btn.dataset.st === 'done') {
        const next = fresh.stops.find((s) => s.status === 'todo');
        toast(next ? `Następny: ${next.name}` : 'To była ostatnia wizyta 🎉');
      }
      return;
    }
    switch (btn.dataset.rt) {
      case 'new': await newRoute(); drawSide(); drawMap(false); return toast('Utworzono trasę – dodawaj klientów z mapy');
      case 'back': S.rt.cur = null; drawSide(); return drawMap(true);
      case 'client': return openClient(Number(btn.dataset.id));
      case 'place': S.rt.placing = Number(btn.dataset.id); document.getElementById('rt-map')?.classList.add('placing'); if (isMobile()) document.getElementById('rt-map')?.scrollIntoView({ behavior: 'smooth' }); return toast('Kliknij na mapie miejsce, gdzie jest klient');
      case 'rm': return saveStops(r, r.stops.filter((s) => s !== stop));
      case 'start-set': return startDialog(r);
      case 'optimize': {
        const n = rtDayCount(r); let out = [];
        for (let d = 1; d <= n; d++) {
          const list = r.stops.filter((x) => (x.day || 1) === d); if (!list.length) continue;
          const st = d === 1 ? r.start : rtDay(r, d).stay.lat != null ? rtDay(r, d).stay : (out[out.length - 1] || r.start);
          out = out.concat(optimizeStops({ ...r, stops: list, start: st, returnToStart: d === n && r.returnToStart }).map((x) => ({ ...x, day: d })));
        }
        await saveStops(r, out); drawMap(true); return toast(n > 1 ? 'Ułożono kolejność w każdym dniu' : 'Ułożono kolejność – najkrótsza trasa');
      }
      case 'dayend': { // kolejni klienci przechodzą na następny dzień
        const i = r.stops.indexOf(stop); const d = stop.day || 1;
        const stops = r.stops.map((x, k) => (k > i ? { ...x, day: (x.day || 1) + 1 } : x));
        const days = (r.days || []).map((x) => (x.day > d ? { ...x, day: x.day + 1 } : x)).concat([{ day: d + 1, depart: r.departTime, stay: { label: '', lat: null, lng: null } }]);
        await saveRoute(r, { days, stops: stopsBody(stops) }); return toast(`Dzień ${d} kończy się u: ${stop.name}. Ustaw nocleg i godzinę wyjazdu dnia ${d + 1}.`);
      }
      case 'unday': {
        const d = Number(btn.dataset.day);
        const stops = r.stops.map((x) => ((x.day || 1) >= d ? { ...x, day: (x.day || 1) - 1 } : x));
        const days = (r.days || []).filter((x) => x.day !== d).map((x) => (x.day > d ? { ...x, day: x.day - 1 } : x));
        await saveRoute(r, { days, stops: stopsBody(stops) }); return toast(`Połączono dzień ${d - 1} i ${d}`);
      }
      case 'stay': return stayDialog(r, Number(btn.dataset.day));
      case 'gonow': {
        const fresh = await api(`/api/routes/${r.id}/start`, { method: 'POST', body: { shared: !!r.goShared, now: true } });
        S.rt.routes.forEach((x) => { if (x.status === 'active' && x.id !== r.id) x.status = 'done'; });
        rtReplace(fresh); drawSide(); drawMap(false); return toast('Szerokiej drogi!');
      }
      case 'gocancel': await saveRoute(r, { goAt: null }); return toast('Anulowano zaplanowany start');
      case 'gmaps': return gmapsDialog(r);
      case 'image': return exportRouteImage(r, btn);
      case 'calendar': return calendarDialog(r);
      case 'go': return goDialog(r);
      case 'finish': {
        if (!(await confirmDialog('Zakończyć trasę? Trafi do archiwum.', 'Zakończ trasę'))) return;
        await api(`/api/routes/${r.id}/finish`, { method: 'POST' });
        S.rt.cur = null; await rtLoad(); drawSide(); drawMap(true); return toast('Trasa zakończona i zarchiwizowana');
      }
      case 'archive': await saveRoute(r, { archived: true }); S.rt.cur = null; drawSide(); drawMap(true); return toast('Przeniesiono do archiwum');
      case 'unarchive': await saveRoute(r, { archived: false }); S.rt.tab = 'planned'; return toast('Przywrócono');
      case 'dup': {
        const d = await promptDialog('Zaplanuj ponownie', 'Dzień (RRRR-MM-DD)', new Date(Date.now() + 864e5).toISOString().slice(0, 10));
        if (!d) return;
        const n = await api(`/api/routes/${r.id}/duplicate`, { method: 'POST', body: { planDate: d } });
        S.rt.routes.push(n); S.rt.cur = n.id; S.rt.tab = 'planned'; drawSide(); drawMap(true); return toast('Zaplanowano ponownie');
      }
      case 'del': {
        if (!(await confirmDialog(`Usunąć trasę „${r.title}”? Notatki dodane u klientów zostaną.`))) return;
        await api(`/api/routes/${r.id}`, { method: 'DELETE' });
        S.rt.routes = S.rt.routes.filter((x) => x.id !== r.id); S.rt.archive = S.rt.archive.filter((x) => x.id !== r.id);
        if (S.rt.cur === r.id) S.rt.cur = null;
        drawSide(); drawMap(true); return toast('Usunięto trasę');
      }
      case 'addr': return modal(`Adres · ${stop.name}`, `
          <label class="field"><span>Ulica i numer</span><input name="address" value="${esc(stop.address || '')}" placeholder="np. ul. Okólna 45" required></label>
          <div class="grid2"><label class="field"><span>Kod pocztowy</span><input name="postal" value="${esc(stop.postal || '')}" placeholder="00-000"></label>
          <label class="field"><span>Miejscowość</span><input name="city" value="${esc(stop.city || '')}"></label></div>
          <p class="m small">Adres zapisze się w karcie klienta, a pinezka na mapie przesunie się pod ten adres.</p>`, {
        submit: 'Zapisz adres',
        onSubmit: async (fd) => {
          await api(`/api/clients/${stop.clientId}`, { method: 'PATCH', body: { address: fd.get('address'), postal: fd.get('postal'), city: fd.get('city') } });
          await api(`/api/map/clients/${stop.clientId}`, { method: 'PUT', body: { reset: true } }).catch(() => {});
          rtReplace(await api(`/api/routes/${r.id}`)); S.detail.delete(stop.clientId); drawSide(); drawMap(false); startGeoPoll(); toast('Zapisano adres');
        },
      });
      case 'newtog': await saveStops(r, r.stops.map((x) => (x === stop ? { ...x, isNew: !x.isNew } : x))); return toast(stop.isNew ? 'Zdjęto oznaczenie „nowy klient”' : 'Oznaczono: nowy klient');
      case 'note': {
        const body = await promptDialog(`Notatka · ${stop.name}`, 'Treść (zapisze się w notatkach klienta, wpisz @ aby oznaczyć osobę)', '', { multiline: true, mention: true });
        if (!body) return;
        await api(`/api/clients/${stop.clientId}/notes`, { method: 'POST', body: { body, routeId: r.id } });
        stop.notes++; drawSide(); S.detail.delete(stop.clientId); return toast('Zapisano w notatkach klienta');
      }
      case 'task': return modal(`Zadanie · ${stop.name}`, `
          <label class="field"><span>Zadanie</span><input name="text" required maxlength="500" data-mention placeholder="np. Wysłać ofertę"></label>
          <div class="grid2"><label class="field"><span>Termin</span><input type="datetime-local" name="due"></label>
          <label class="field"><span>Przypomnienie</span><select name="remind">${optList(REMIND_OPTS, '')}</select></label></div>
          <p class="m small">Zadanie trafi do zadań klienta (sekcja Klienci).</p>`, {
        submit: 'Dodaj zadanie',
        onSubmit: async (fd) => {
          await api(`/api/clients/${stop.clientId}/checklist`, { method: 'POST', body: { text: fd.get('text'), dueAt: fd.get('due') ? new Date(fd.get('due')).getTime() : null, remindBefore: fd.get('remind') === '' ? null : Number(fd.get('remind')) } });
          S.detail.delete(stop.clientId); toast('Dodano zadanie u klienta');
        },
      });
      default:
    }
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('change', async (e) => {
  if (!e.target.closest('#rt-side')) return;
  if (e.target.matches('[data-rt-frommeet]')) {
    try {
      S.rt.settings = await api('/api/routes/settings', { method: 'PUT', body: { ...(S.rt.settings || {}), fromMeetings: e.target.checked } });
      S.rt.routes = await api('/api/routes?sync=1'); drawSide(true); drawMap(false);
      return toast(e.target.checked ? 'Trasy będą tworzone automatycznie ze spotkań' : 'Wyłączono automatyczne trasy ze spotkań (istniejące zostają)');
    } catch (er) { toast(er.message, true); }
  }
  const r = rtCur(); if (!r) return;
  try {
    const f = e.target.dataset.rtv;
    if (f) return await saveRoute(r, { [f]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
    if (e.target.matches('[data-rt-daydep]')) { const d = Number(e.target.dataset.rtDaydep); const di = rtDay(r, d); return await saveRoute(r, { days: [...(r.days || []).filter((x) => x.day !== d), { ...di, depart: e.target.value }] }); }
    if (e.target.matches('[data-visit]')) { const s = r.stops.find((x) => x.id === Number(e.target.closest('[data-stop]').dataset.stop)); s.visitMin = Number(e.target.value); return await saveStops(r, r.stops); }
    if (e.target.matches('[data-rt-auto]')) { await saveRoute(r, { auto: e.target.checked }); return toast(e.target.checked ? 'Tryb automatyczny: kolejny klient po czasie wizyty i dojazdu' : 'Tryb ręczny: przechodzisz przyciskami „Jestem tu” / „Zakończ wizytę”'); }
    if (e.target.matches('[data-rt-share]')) { await saveRoute(r, { shared: e.target.checked }); toast(e.target.checked ? 'Widoczna na Tablicy ogólnej' : 'Ukryta na Tablicy ogólnej'); }
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('input', (e) => {
  if (!e.target.matches?.('[data-rt-q]')) return;
  S.rt.q = e.target.value; const r = rtCur(); const box = document.getElementById('rt-sugg'); if (r && box) box.innerHTML = rtSuggHtml(r);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target.matches?.('[data-rt-q]')) return;
  e.preventDefault(); document.querySelector('#rt-sugg [data-rt-pick]')?.click();
});
// nowy klient spoza bazy – wpis prosto z trasy
function rtNewClientDialog(name) {
  const secOf = (t) => S.cfg.sections.find((x) => x.type === t);
  const canLead = secOf('leads') && canEditSection(secOf('leads').id); const canCl = secOf('clients') && canEditSection(secOf('clients').id);
  if (!canLead && !canCl) return toast('Nie masz uprawnień do dodawania klientów', true);
  modal('🆕 Nowy klient na trasę', `<label class="field"><span>Nazwa firmy / klienta</span><input name="name" value="${esc(name)}" maxlength="200" required></label>
    <label class="field"><span>Ulica i numer</span><input name="address" placeholder="np. ul. Okólna 45"></label>
    <div class="grid2"><label class="field"><span>Kod pocztowy</span><input name="postal" placeholder="00-000"></label><label class="field"><span>Miejscowość</span><input name="city" required></label></div>
    <label class="field"><span>Telefon (opcjonalnie)</span><input name="phone" inputmode="tel"></label>
    ${canLead && canCl ? `<label class="field"><span>Zapisz w bazie jako</span><select name="stage"><option value="lead">Potencjalny klient</option><option value="client">Klient</option></select></label>` : ''}
    <label class="chk"><input type="checkbox" name="isNew" checked> <span>Oznacz na trasie jako <b>🆕 nowy klient</b> – widać to na Tablicy ogólnej i u kierownictwa w Panelu centralnym</span></label>`, {
    submit: 'Dodaj do trasy',
    onSubmit: async (fd) => {
      const nm = String(fd.get('name') || '').trim(); if (!nm) throw new Error('Podaj nazwę klienta');
      if (!String(fd.get('city') || '').trim()) throw new Error('Podaj miejscowość – bez niej trasa nie policzy dojazdu');
      const stage = fd.get('stage') || (canLead ? 'lead' : 'client');
      const { id } = await api('/api/clients', { method: 'POST', body: { name: nm, address: fd.get('address'), postal: fd.get('postal'), city: fd.get('city'), phone: fd.get('phone'), stage } });
      await loadClients(true); S.rt.q = '';
      await addStops([id], !!fd.get('isNew'));
      drawSide(true); drawMap(false); if (typeof startGeoPoll === 'function') startGeoPoll();
    },
  });
  setTimeout(() => document.querySelector('.modal input[name=city]')?.focus(), 50);
}
// mousedown zamiast click: wybór działa, zanim pole straci fokus
document.addEventListener('mousedown', async (e) => {
  if (e.target.closest('[data-rt-newc]')) { e.preventDefault(); return rtNewClientDialog((S.rt.q || '').trim()); }
  const b = e.target.closest('[data-rt-pick]'); if (!b) return;
  e.preventDefault();
  S.rt.q = '';
  try { await addStops([Number(b.dataset.rtPick)]); } catch (er) { toast(er.message, true); }
  drawSide(true);
});
document.addEventListener('focusout', (e) => {
  const el = document.getElementById('rt-side');
  if (!el || !el.contains(e.target) || !S.rt.dirty) return;
  setTimeout(() => { if (!el.contains(document.activeElement) || !document.activeElement.matches('input:not([type=checkbox]),select,textarea')) drawSide(true); }, 150);
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-rt-add]'); if (!f) return;
  e.preventDefault();
  const v = f.querySelector('input').value.trim(); if (!v) return;
  const name = v.split(' · ')[0];
  const c = S.clients.find((x) => x.name === name && (!v.includes(' · ') || x.city === v.split(' · ')[1])) || S.clients.find((x) => x.name === name);
  if (!c) return toast('Wybierz klienta z listy', true);
  try { await addStops([c.id]); } catch (er) { toast(er.message, true); }
});
document.addEventListener('change', (e) => {
  if (!e.target.matches?.('[data-rt-only]')) return;
  S.rt.onlyRoute = e.target.checked;
  e.target.closest('.rt-only')?.classList.toggle('on', S.rt.onlyRoute);
  try { localStorage.setItem('rt_only', S.rt.onlyRoute ? '1' : '0'); } catch { /* brak */ }
  if (S.rt.onlyRoute && !rtCur()) toast('Otwórz trasę – pokażę tylko jej klientów');
  drawMap(true);
});
document.addEventListener('input', (e) => {
  const k = e.target.dataset?.rtf; if (!k || !S.rt.map) return;
  S.rt.flt[k] = e.target.value; e.target.closest('.chip-sel')?.classList.toggle('on', !!e.target.value);
  drawMap(k !== 'q' || e.target.value.length > 2);
});

/** Odcinki trasy z oszacowaną odległością: start → 1 → 2 … (→ powrót) */
function legSegments(r) {
  const out = [];
  let prev = r.start?.lat != null ? r.start : null; let cd = 1;
  r.stops.forEach((s) => {
    if ((s.day || 1) > cd) { cd = s.day; const st = rtDay(r, cd).stay; if (st.lat != null) { if (prev) { const e = legEstimate(prev, st); if (e) out.push({ a: prev, b: st, e }); } prev = st; } }
    if (s.lat == null) return;
    if (prev) { const e = legEstimate(prev, s); if (e) out.push({ a: prev, b: s, e }); }
    prev = s;
  });
  if (r.returnToStart && r.start?.lat != null && prev && prev !== r.start) { const e = legEstimate(prev, r.start); if (e) out.push({ a: prev, b: r.start, e, back: true }); }
  return out;
}
/* ---------- Mapka trasy do pobrania (PNG): mapa z ponumerowanymi pinezkami + lista wizyt ---------- */
async function exportRouteImage(r, btn) {
  const pts = [];
  if (r.start?.lat != null) pts.push({ lat: r.start.lat, lng: r.start.lng, start: true });
  r.stops.forEach((s, i) => { if (s.lat != null) pts.push({ lat: s.lat, lng: s.lng, n: i + 1, status: s.status }); });
  if (!pts.length) return toast('Klienci z tej trasy nie mają jeszcze położenia na mapie', true);
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Tworzę mapkę…'; }
  try {
    const MW = 1400; const MH = 1100; const LW = 560; const PAD = 90; const T = 256;
    const proj = (p, z) => { const s = T * 2 ** z; const sin = Math.sin((p.lat * Math.PI) / 180);
      return { x: ((p.lng + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s }; };
    let z = 16;
    for (; z > 3; z--) {
      const xy = pts.map((p) => proj(p, z));
      const w = Math.max(...xy.map((q) => q.x)) - Math.min(...xy.map((q) => q.x));
      const h = Math.max(...xy.map((q) => q.y)) - Math.min(...xy.map((q) => q.y));
      if (w <= MW - 2 * PAD && h <= MH - 2 * PAD) break;
    }
    if (pts.length === 1) z = Math.min(z, 12);
    const xy = pts.map((p) => proj(p, z));
    const cx = (Math.max(...xy.map((q) => q.x)) + Math.min(...xy.map((q) => q.x))) / 2;
    const cy = (Math.max(...xy.map((q) => q.y)) + Math.min(...xy.map((q) => q.y))) / 2;
    const ox = cx - MW / 2; const oy = cy - MH / 2;
    const cv = document.createElement('canvas'); cv.width = MW + LW; cv.height = MH;
    const g = cv.getContext('2d');
    g.fillStyle = '#e8eef5'; g.fillRect(0, 0, MW, MH);
    // podkład mapy (OpenStreetMap)
    const n = 2 ** z; const jobs = [];
    for (let tx = Math.floor(ox / T); tx <= Math.floor((ox + MW) / T); tx++) {
      for (let ty = Math.floor(oy / T); ty <= Math.floor((oy + MH) / T); ty++) {
        if (ty < 0 || ty >= n) continue;
        const wx = ((tx % n) + n) % n;
        jobs.push(new Promise((res) => {
          const im = new Image(); im.crossOrigin = 'anonymous'; im.referrerPolicy = 'strict-origin-when-cross-origin';
          const to = setTimeout(() => res(), 12000);
          im.onload = () => { clearTimeout(to); g.drawImage(im, tx * T - ox, ty * T - oy, T, T); res(); };
          im.onerror = () => { clearTimeout(to); res(); };
          im.src = `https://tile.openstreetmap.org/${z}/${wx}/${ty}.png`;
        }));
      }
    }
    await Promise.all(jobs);
    const P = pts.map((p) => { const q = proj(p, z); return { ...p, x: q.x - ox, y: q.y - oy }; });
    // linia trasy
    const line = P;
    const seq = [...(P[0]?.start ? [P[0]] : []), ...P.filter((p) => !p.start)];
    if (r.returnToStart && P[0]?.start && seq.length > 1) seq.push(P[0]);
    if (seq.length > 1) {
      g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,.9)'; g.setLineDash([]);
      g.beginPath(); seq.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
      g.lineWidth = 4; g.strokeStyle = '#007A4C'; g.setLineDash([12, 9]);
      g.beginPath(); seq.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke(); g.setLineDash([]);
    }
    // odległości na odcinkach
    legSegments(r).forEach((sg) => {
      const a = proj(sg.a, z); const b = proj(sg.b, z);
      const mx = (a.x + b.x) / 2 - ox; const my = (a.y + b.y) / 2 - oy;
      if (Math.hypot(a.x - b.x, a.y - b.y) < 70) return; // za krótki odcinek – etykieta zasłoniłaby pinezki
      const t1 = `${Math.round(sg.e.km)} km`; const t2 = fmtMin(sg.e.min);
      g.font = 'bold 15px Segoe UI, Arial, sans-serif'; const w1 = g.measureText(t1).width;
      g.font = '12px Segoe UI, Arial, sans-serif'; const w2 = g.measureText(t2).width;
      const w = Math.max(w1, w2) + 16;
      g.fillStyle = 'rgba(255,255,255,.95)'; g.strokeStyle = '#007A4C'; g.lineWidth = 1.5;
      g.beginPath(); if (g.roundRect) g.roundRect(mx - w / 2, my - 19, w, 38, 8); else g.rect(mx - w / 2, my - 19, w, 38); g.fill(); g.stroke();
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#004438'; g.font = 'bold 15px Segoe UI, Arial, sans-serif'; g.fillText(t1, mx, my - 6);
      g.fillStyle = '#556'; g.font = '12px Segoe UI, Arial, sans-serif'; g.fillText(t2, mx, my + 10);
    });
    // pinezki
    const COL = { done: '#2E9E6E', here: '#E6643E', skipped: '#9aa3b5' };
    line.forEach((p) => {
      g.beginPath(); g.arc(p.x, p.y, p.start ? 17 : 19, 0, Math.PI * 2);
      g.fillStyle = p.start ? '#ffffff' : (COL[p.status] || '#004438'); g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 8; g.fill(); g.shadowBlur = 0;
      g.lineWidth = 3; g.strokeStyle = p.start ? '#004438' : '#ffffff'; g.stroke();
      g.fillStyle = p.start ? '#004438' : '#ffffff'; g.font = `bold ${p.start ? 16 : 17}px Segoe UI, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(p.start ? 'S' : String(p.n), p.x, p.y + 1);
    });
    g.textAlign = 'right'; g.textBaseline = 'bottom'; g.font = '13px Segoe UI, Arial, sans-serif'; g.fillStyle = 'rgba(255,255,255,.85)';
    g.fillRect(MW - 190, MH - 24, 190, 24); g.fillStyle = '#333'; g.fillText('© OpenStreetMap contributors', MW - 8, MH - 5);
    // lista wizyt
    const plan = planOf(r);
    const X = MW; g.fillStyle = '#ffffff'; g.fillRect(X, 0, LW, MH);
    g.fillStyle = '#004438'; g.fillRect(X, 0, LW, 8);
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    let y = 58;
    g.fillStyle = '#004438'; g.font = 'bold 30px Segoe UI, Arial, sans-serif'; g.fillText(fitText(g, r.title, LW - 60), X + 30, y);
    y += 32; g.fillStyle = '#556'; g.font = '18px Segoe UI, Arial, sans-serif';
    const d = new Date(`${r.planDate}T12:00:00`);
    g.fillText(`${['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'][d.getDay()]}, ${fmtDate(d.getTime())} · wyjazd ${r.departTime}`, X + 30, y);
    if (r.start?.label) { y += 26; g.fillText(fitText(g, `Start: ${r.start.label}`, LW - 60), X + 30, y); }
    y += 18;
    const rowH = Math.max(46, Math.min(78, (MH - y - 120) / Math.max(1, r.stops.length)));
    let hidden = 0;
    r.stops.forEach((s, i) => {
      if (y + rowH > MH - 112) { hidden++; return; }
      y += rowH;
      const cy2 = y - rowH / 2 + 8;
      g.beginPath(); g.arc(X + 48, cy2, 17, 0, Math.PI * 2); g.fillStyle = COL[s.status] || '#004438'; g.fill();
      g.fillStyle = '#fff'; g.font = 'bold 16px Segoe UI, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), X + 48, cy2 + 1);
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillStyle = '#1C2A26'; g.font = 'bold 19px Segoe UI, Arial, sans-serif'; g.fillText(fitText(g, s.name, LW - 210), X + 78, cy2 - 4);
      g.fillStyle = '#6B7287'; g.font = '15px Segoe UI, Arial, sans-serif';
      g.fillText(fitText(g, [s.address, [s.postal, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '–', LW - 210), X + 78, cy2 + 18);
      g.textAlign = 'right'; g.fillStyle = '#004438'; g.font = 'bold 18px Segoe UI, Arial, sans-serif';
      g.fillText(s.status === 'done' ? '✓' : hm(plan.legs[i].arrive), X + LW - 30, cy2 - 4);
      g.fillStyle = '#6B7287'; g.font = '14px Segoe UI, Arial, sans-serif';
      g.fillText(`${s.visitMin} min${s.phone ? ' · ' + (s.phoneCc || '') + ' ' + s.phone : ''}`, X + LW - 30, cy2 + 18);
      g.textAlign = 'left';
    });
    if (hidden) { g.fillStyle = '#6B7287'; g.font = 'italic 15px Segoe UI, Arial, sans-serif'; g.fillText(`… oraz ${hidden} kolejnych przystanków (numery na mapie)`, X + 30, MH - 112); }
    g.fillStyle = '#EEF7F1'; g.fillRect(X + 20, MH - 100, LW - 40, 76);
    g.fillStyle = '#004438'; g.font = 'bold 20px Segoe UI, Arial, sans-serif';
    g.fillText(`≈ ${Math.round(plan.km)} km · jazda ${fmtMin(plan.drive)} · wizyty ${fmtMin(plan.visits)}`, X + 38, MH - 62);
    g.fillStyle = '#556'; g.font = '15px Segoe UI, Arial, sans-serif';
    g.fillText(`${r.returnToStart ? 'Powrót' : 'Koniec'} ok. ${hm(plan.end)} · czasy szacunkowe · RTM CRM`, X + 38, MH - 38);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    if (!blob) throw new Error('Nie udało się zapisać obrazka');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trasa-${r.planDate}-${(r.title || 'trasa').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    toast('Pobrano mapkę trasy 🖼');
  } catch (er) { toast(er.message || 'Nie udało się utworzyć mapki', true); } finally { if (btn) { btn.disabled = false; btn.textContent = '🖼 Pobierz mapkę'; } }
}
function fitText(g, t, max) {
  t = String(t || '');
  if (g.measureText(t).width <= max) return t;
  while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}
