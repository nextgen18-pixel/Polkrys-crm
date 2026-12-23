'use strict';
/* ================= Regiony kontrahentów na mapie tras: kolorowe obszary i duże nazwy w tle ================= */
const AR = { on: (() => { try { return localStorage.getItem('rt_areas') !== '0'; } catch { return true; } })(), sig: '', grid: null, img: null };
const areaColor = (n) => (typeof areaOf === 'function' && areaOf(n)?.color) || '#7A8699';
const areaLabel = (n) => (/region|rejon/i.test(n) ? n : `REGION ${n}`).toUpperCase();
/** czy mapa jest w widoku regionów (są klienci z regionem i warstwa jest włączona) */
const areasOn = () => AR.on && S.rt.clients.some((c) => c.region);

/* Siatka w układzie mapy (zoom 8, komórka 8 px ≈ 3 km): każdy kontrahent „rozlewa się” na ok. 25 km, komórkę wygrywa region, którego jest w niej najwięcej */
const AG = { z: 8, cell: 8, rad: 9, sig2: 2 * 3.4 * 3.4, min: 0.16 };
function areaGrid(list) {
  const map = S.rt.map;
  const pts = list.map((c) => { const p = map.project([c.lat, c.lng], AG.z); return { x: p.x / AG.cell, y: p.y / AG.cell, r: c.region }; });
  if (!pts.length) return null;
  // pojedyncze, odległe adresy nie rozciągają obszaru na pół Europy
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1]; const mx = med(pts.map((p) => p.x)); const my = med(pts.map((p) => p.y));
  const near = pts.filter((p) => Math.abs(p.x - mx) < 190 && Math.abs(p.y - my) < 190);
  const x0 = Math.floor(Math.min(...near.map((p) => p.x))) - AG.rad - 1; const y0 = Math.floor(Math.min(...near.map((p) => p.y))) - AG.rad - 1;
  const w = Math.ceil(Math.max(...near.map((p) => p.x))) + AG.rad + 2 - x0; const h = Math.ceil(Math.max(...near.map((p) => p.y))) + AG.rad + 2 - y0;
  const names = [...new Set(near.map((p) => p.r))].sort(); const cnt = names.map((n) => near.filter((p) => p.r === n).length);
  const d = names.map(() => new Float32Array(w * h));
  // wielu klientów w jednym mieście liczy się słabiej niż ci sami rozsiani po okolicy (pierwiastek)
  const cells = new Map(); near.forEach((p) => { const k = `${p.r}|${Math.floor(p.x)}|${Math.floor(p.y)}`; const o = cells.get(k) || { ...p, n: 0 }; o.n++; cells.set(k, o); });
  cells.forEach((p) => {
    const a = d[names.indexOf(p.r)]; const cx = p.x - x0; const cy = p.y - y0; const wt = Math.sqrt(p.n);
    for (let y = Math.max(0, Math.floor(cy) - AG.rad); y <= Math.min(h - 1, Math.floor(cy) + AG.rad); y++) for (let x = Math.max(0, Math.floor(cx) - AG.rad); x <= Math.min(w - 1, Math.floor(cx) + AG.rad); x++) {
      const q = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2; if (q <= AG.rad * AG.rad) a[y * w + x] += wt * Math.exp(-q / AG.sig2);
    }
  });
  const win = new Int8Array(w * h).fill(-1);
  for (let i = 0; i < w * h; i++) { let b = AG.min; for (let k = 0; k < names.length; k++) if (d[k][i] > b) { b = d[k][i]; win[i] = k; } }
  // spójne kawałki obszaru – nazwa staje na głównym kawałku, a nie na odległej wysepce
  const part = new Int32Array(w * h).fill(-1); let np = 0;
  for (let i = 0; i < w * h; i++) { if (win[i] < 0 || part[i] >= 0) continue; const st = [i]; part[i] = np; while (st.length) { const j = st.pop(); const x = j % w; for (const q of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w]) if (q >= 0 && q < w * h && part[q] < 0 && win[q] === win[i]) { part[q] = np; st.push(q); } } np++; }
  // ile klientów regionu mieszka tam, gdzie region ma przewagę (region wymieszany z innymi podpisujemy tam, gdzie ma najwięcej klientów)
  const home = names.map((n, k) => { const l = near.filter((p) => p.r === n); return l.filter((p) => win[Math.floor(p.y - y0) * w + Math.floor(p.x - x0)] === k).length / l.length; });
  const peak = d.map((x) => x.reduce((m, v) => Math.max(m, v), 0) || 1);
  return { x0, y0, w, h, names, cnt, d, win, home, peak, part };
}
/** obraz obszarów: wypełnienie + wyraźniejsza granica między regionami */
function areaImage(g) {
  const S4 = 4; const W = g.w * S4; const H = g.h * S4; const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d'); const im = cx.createImageData(W, H); const rgb = g.names.map((n) => { const v = parseInt(areaColor(n).slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; });
  const own = new Int8Array(W * H).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = Math.min(g.w - 1.001, Math.max(0, (x + 0.5) / S4 - 0.5)); const fy = Math.min(g.h - 1.001, Math.max(0, (y + 0.5) / S4 - 0.5));
    const ix = fx | 0; const iy = fy | 0; const ax = fx - ix; const ay = fy - iy; const i = iy * g.w + ix; let b = AG.min; let k = -1;
    for (let q = 0; q < g.names.length; q++) { const a = g.d[q]; const v = (a[i] * (1 - ax) + a[i + 1] * ax) * (1 - ay) + (a[i + g.w] * (1 - ax) + a[i + g.w + 1] * ax) * ay; if (v > b) { b = v; k = q; } }
    own[y * W + x] = k;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; const k = own[i]; if (k < 0) continue;
    const edge = x < 1 || y < 1 || x >= W - 1 || y >= H - 1 || own[i - 1] !== k || own[i + 1] !== k || own[i - W] !== k || own[i + W] !== k;
    im.data[i * 4] = rgb[k][0]; im.data[i * 4 + 1] = rgb[k][1]; im.data[i * 4 + 2] = rgb[k][2]; im.data[i * 4 + 3] = edge ? 150 : 46;
  }
  cx.putImageData(im, 0, 0); return cv.toDataURL('image/png');
}
/** rysuje obszary i nazwy; przy każdym przesunięciu mapy nazwa ustawia się w widocznej części regionu */
function drawAreas() {
  const map = S.rt.map; if (!map || !S.rt.layers.areas) return;
  const only = S.rt.onlyRoute && rtCur()?.stops?.length;
  if (!areasOn() || only) { S.rt.layers.areas.clearLayers(); AR.img = null; AR.sig = ''; return; }
  const f = S.rt.flt; const list = S.rt.clients.filter((c) => c.region && c.lat != null && (!f.region || c.region === f.region));
  const sig = `${f.region}|${list.length}|${list.reduce((s, c) => s + c.lat * 7 + c.lng * 13 + c.region.charCodeAt(c.region.length - 1), 0).toFixed(2)}|${(S.cfg.areas || []).map((a) => a.color).join()}`;
  if (sig !== AR.sig || !AR.img) {
    AR.sig = sig; AR.grid = areaGrid(list); S.rt.layers.areas.clearLayers(); AR.img = null;
    const g = AR.grid; if (!g) return;
    const at = (x, y) => map.unproject([x * AG.cell, y * AG.cell], AG.z);
    AR.img = L.imageOverlay(areaImage(g), [at(g.x0, g.y0 + g.h), at(g.x0 + g.w, g.y0)], { pane: 'areas', interactive: false, className: 'area-img' }).addTo(S.rt.layers.areas);
    AR.labels = L.layerGroup().addTo(S.rt.layers.areas);
  }
  placeAreaLabels();
}
function placeAreaLabels() {
  const map = S.rt.map; const g = AR.grid; if (!map || !g || !AR.labels) return;
  AR.labels.clearLayers();
  const z = map.getZoom(); const size = map.getSize(); const small = size.x < 620;
  const base = Math.min(small ? 46 : 84, Math.max(small ? 17 : 26, (small ? 18 : 27) * 1.5 ** (z - 6)));
  const max = Math.max(...g.cnt); const placed = [];
  // nazwa omija kółka i pinezki, żeby dało się ją przeczytać
  const pins = []; S.rt.layers.clients.eachLayer((m) => { const p = map.latLngToContainerPoint(m.getLatLng()); if (p.x > -30 && p.y > -30 && p.x < size.x + 30 && p.y < size.y + 30) pins.push({ x: p.x, y: p.y, r: (m.options.icon?.options.iconSize?.[0] || 12) / 2 }); });
  g.names.map((n, k) => ({ n, k, c: g.cnt[k], mix: g.home[k] < 0.35 }))
    // najpierw regiony wymieszane z innymi (mają mało miejsca na nazwę), potem te z własnym obszarem
    .sort((a, b) => b.mix - a.mix || b.c - a.c).forEach(({ n, k, c }) => {
    const fs = Math.round(base * (0.62 + 0.38 * Math.sqrt(c / max))); const text = areaLabel(n);
    const w = text.length * fs * 0.72; const h = fs * 1.1; const a = g.d[k];
    // najlepsze miejsce: środek ciężkości okolicy, w której ten region ma przewagę, w widocznej części mapy
    const cand = []; const step = 2; const wins = g.home[k] >= 0.35;
    for (let y = 0; y < g.h; y += step) for (let x = 0; x < g.w; x += step) {
      const i = y * g.w + x; if (a[i] < (wins ? AG.min : g.peak[k] * 0.22) || (wins && g.win[i] !== k)) continue;
      const p = map.latLngToContainerPoint(map.unproject([(g.x0 + x + 0.5) * AG.cell, (g.y0 + y + 0.5) * AG.cell], AG.z));
      if (p.x < w / 2 + 6 || p.x > size.x - w / 2 - 6 || p.y < h / 2 + 6 || p.y > size.y - h / 2 - 6) continue;
      let s = a[i] / g.peak[k] * (wins ? 14 : 100); if (wins) for (let dy = -6; dy <= 6; dy += 3) for (let dx = -9; dx <= 9; dx += 3) { const X = x + dx; const Y = y + dy; if (X >= 0 && Y >= 0 && X < g.w && Y < g.h) { const j = Y * g.w + X; s += g.win[j] === k ? 1 + Math.min(1, a[j] / 6) : g.win[j] < 0 ? 0 : -0.6; } }
      for (const m of pins) if (Math.abs(m.x - p.x) < w / 2 + m.r && Math.abs(m.y - p.y) < h * 0.42 + m.r) s -= m.r > 8 ? 9 : 3;
      cand.push({ p, s, part: wins ? g.part[i] : 0, a: a[i] });
    }
    const mass = new Map(); cand.forEach((q) => mass.set(q.part, (mass.get(q.part) || 0) + q.a)); const main = [...mass].sort((q, r) => r[1] - q[1])[0]?.[0];
    cand.sort((q, r) => (r.part === main) - (q.part === main) || r.s - q.s);
    const hit = cand.find(({ p }) => !placed.some((b) => Math.abs(b.x - p.x) < (b.w + w) / 2 && Math.abs(b.y - p.y) < (b.h + h) / 2));
    if (!hit) return;
    placed.push({ x: hit.p.x, y: hit.p.y, w, h });
    L.marker(map.containerPointToLatLng(hit.p), { pane: 'areaNames', interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'area-name', html: `<span style="font-size:${fs}px;color:${areaColor(n)}">${esc(text)}</span>`, iconSize: [0, 0] }) }).addTo(AR.labels);
  });
}
/** pasek z regionami nad mapą: włącznik obszarów + filtr */
function areasBarHtml(all) {
  const cnt = new Map(); all.forEach((c) => { if (c.region) cnt.set(c.region, (cnt.get(c.region) || 0) + 1); });
  if (!S.rt.clients.some((c) => c.region)) return '';
  const short = (n) => n.replace(/^region\s+(?=\S)/i, '');
  const cur = S.rt.flt.region; const none = all.filter((c) => !c.region).length;
  return `<div class="rt-areas"><span class="m small">Region:</span><div class="seg"><button type="button" class="${cur ? '' : 'on'}" data-ar-f="">Wszystkie</button>${areaNames().filter((n) => cnt.get(n) || n === cur).map((n) => `<button type="button" class="${cur === n ? 'on' : ''}" data-ar-f="${esc(n)}"><span class="lg-dot" style="background:${areaColor(n)}"></span>${esc(short(n))} <small>${cnt.get(n) || 0}</small></button>`).join('')}${none ? `<button type="button" class="${cur === '__none' ? 'on' : ''}" data-ar-f="__none">bez regionu <small>${none}</small></button>` : ''}</div>
    <label class="chk" title="Kolorowe obszary i duże nazwy regionów w tle mapy"><input type="checkbox" data-ar-on ${AR.on ? 'checked' : ''}> regiony w tle mapy</label></div>`;
}
document.addEventListener('change', (e) => {
  if (!e.target.matches?.('[data-ar-on]') || !S.rt.map) return;
  AR.on = e.target.checked; try { localStorage.setItem('rt_areas', AR.on ? '1' : '0'); } catch { /* brak */ } drawMap(false);
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ar-f]'); if (!b || !S.rt.map) return;
  S.rt.flt.region = S.rt.flt.region === b.dataset.arF ? '' : b.dataset.arF; drawMap(true);
});
