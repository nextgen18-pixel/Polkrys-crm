'use strict';
/* ================= Import matrycy PDF (np. NG197112026T z Newco Graphics) =================
 * Plik to siatka opakowania z kilkoma użytkami: linie cięcia/bigów (niebieskie), wymiary (różowe),
 * metryczka na dole i – na wieku każdego użytku – projekt klienta. Wycinamy pole nadruku wieka
 * (prostokąt z przerywanej linii) z samą grafiką, w tej samej pozycji co na matrycy.
 */
let ngLib = null;
async function ngLoad() {
  if (ngLib) return ngLib;
  if (!window.pdfjsLib) await vizScript('/vendor/pdfjs/pdf.min.js');
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.js';
  ngLib = window.pdfjsLib; return ngLib;
}
// kolory linii technicznych: cyjan / granat (wykrojnik, bigi) oraz magenta (wymiary) – także rozmyte krawędzie
const ngIsLine = (r, g, b) => (b > r + 40 && b >= g) || (b > r + 40 && g > r + 30) || (r > g + 40 && b > g + 20);
const ngIsInk = (r, g, b) => Math.min(r, g, b) < 215 && !ngIsLine(r, g, b);

async function ngExtractRaster(file, doc, page) {
  const base = page.getViewport({ scale: 1 });
  // 1) podgląd całej matrycy w niskiej rozdzielczości – wykrycie układu
  const s1 = Math.min(2200 / base.width, 2200 / base.height);
  const vp1 = page.getViewport({ scale: s1 });
  const c1 = document.createElement('canvas'); c1.width = Math.ceil(vp1.width); c1.height = Math.ceil(vp1.height);
  const g1 = c1.getContext('2d', { willReadFrequently: true }); g1.fillStyle = '#fff'; g1.fillRect(0, 0, c1.width, c1.height);
  await page.render({ canvasContext: g1, viewport: vp1 }).promise;
  const W = c1.width; const H = c1.height; const px = g1.getImageData(0, 0, W, H).data;
  const at = (x, y) => { const i = (y * W + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
  // 2) metryczka: pierwszy wiersz od góry, w którym tusz lub kolor zajmuje > 40% szerokości (ramka tabeli / baner)
  let yCut = H;
  for (let y = Math.floor(H * 0.3); y < H; y++) {
    let n = 0; for (let x = 0; x < W; x += 2) { const [r, g, b] = at(x, y); if (ngIsInk(r, g, b) && Math.min(r, g, b) < 170) n++; }
    if (n > W * 0.2) { yCut = y; break; } // ramka metryczki (czarna linia przez całą szerokość)
  }
  // 3) skupiska tuszu (siatka komórek ~5 mm, łączenie sąsiadów) w obszarze nad metryczką
  const mmPx = s1 * 72 / 25.4; const cell = Math.max(4, Math.round(mmPx * 4)); const gw = Math.ceil(W / cell); const gh = Math.ceil(yCut / cell);
  const grid = new Uint16Array(gw * gh);
  for (let y = 0; y < yCut; y++) for (let x = 0; x < W; x++) { const [r, g, b] = at(x, y); if (ngIsInk(r, g, b) && Math.min(r, g, b) < 160) grid[Math.floor(y / cell) * gw + Math.floor(x / cell)]++; }
  const on = (i) => grid[i] > 2;
  const lab = new Int32Array(gw * gh).fill(-1); const clusters = [];
  for (let i = 0; i < gw * gh; i++) {
    if (!on(i) || lab[i] >= 0) continue;
    const q = [i]; lab[i] = clusters.length; let x0 = 1e9; let y0 = 1e9; let x1 = -1; let y1 = -1; let ink = 0;
    while (q.length) {
      const k = q.pop(); const cx = k % gw; const cy = (k - cx) / gw; ink += grid[k];
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { // łączenie w promieniu ~15 mm
        const nx = cx + dx; const ny = cy + dy; if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const j = ny * gw + nx; if (on(j) && lab[j] < 0) { lab[j] = clusters.length; q.push(j); }
      }
    }
    clusters.push({ x0: x0 * cell, y0: y0 * cell, x1: (x1 + 1) * cell, y1: (y1 + 1) * cell, ink });
  }
  const big = clusters.filter((c) => (c.x1 - c.x0) > mmPx * 25 && (c.y1 - c.y0) > mmPx * 15).sort((a, b) => b.ink - a.ink);
  if (!big.length) throw new Error('Nie znalazłem grafiki klienta na matrycy');
  const cl = big[0];
  // 4) pole nadruku wieka: najbliższe niebieskie linie (przerywana linia bigu / wykrojnik) wokół grafiki
  const scan = (fixed, from, step, horiz) => {
    for (let p = from; p > 0 && p < (horiz ? W : yCut) - 1; p += step) { const [r, g, b] = horiz ? at(p, fixed) : at(fixed, p); if (ngIsLine(r, g, b) && !(r > g + 40 && b > g + 20)) return p; }
    return null;
  };
  const med = (a) => { const v = a.filter((x) => x !== null).sort((m, n) => m - n); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const rowsY = Array.from({ length: 15 }, (_, i) => Math.round(cl.y0 + (cl.y1 - cl.y0) * (i + 0.5) / 15));
  const colsX = Array.from({ length: 15 }, (_, i) => Math.round(cl.x0 + (cl.x1 - cl.x0) * (i + 0.5) / 15));
  let L = med(rowsY.map((y) => scan(y, cl.x0 - 1, -1, true))); let R = med(rowsY.map((y) => scan(y, cl.x1 + 1, 1, true)));
  let T = med(colsX.map((x) => scan(x, cl.y0 - 1, -1, false))); let B = med(colsX.map((x) => scan(x, cl.y1 + 1, 1, false)));
  const ok = L !== null && R !== null && T !== null && B !== null && (R - L) > (cl.x1 - cl.x0) && (B - T) > (cl.y1 - cl.y0) && Math.abs((R - L) / (B - T) - 1) < 0.35;
  if (!ok) { const m = mmPx * 20; L = cl.x0 - m; R = cl.x1 + m; T = cl.y0 - m; B = cl.y1 + m; }
  const L0 = L; const R0 = R; const T0 = T; const B0 = B;
  const inset = mmPx * 1.2; L += inset; R -= inset; T += inset; B -= inset;
  // 5) pole nadruku w wysokiej rozdzielczości (do ~2400 px) i oczyszczenie z linii technicznych
  const s2 = s1 * Math.min(6, 2400 / Math.max(R - L, B - T));
  const k = s2 / s1; const cw = Math.round((R - L) * k); const ch = Math.round((B - T) * k);
  const vp2 = page.getViewport({ scale: s2, offsetX: -L * k, offsetY: -T * k });
  const c2 = document.createElement('canvas'); c2.width = cw; c2.height = ch;
  const g2 = c2.getContext('2d', { willReadFrequently: true }); g2.fillStyle = '#fff'; g2.fillRect(0, 0, cw, ch);
  await page.render({ canvasContext: g2, viewport: vp2 }).promise;
  const id = g2.getImageData(0, 0, cw, ch); const d = id.data;
  for (let i = 0; i < d.length; i += 4) if (ngIsLine(d[i], d[i + 1], d[i + 2])) { d[i] = d[i + 1] = d[i + 2] = 255; }
  g2.putImageData(id, 0, 0);
  // 5b) boki: klapa przednia (pas pod wiekiem), tylna ścianka (pas nad wiekiem), ścianki boczne (pasy obok dna)
  const sides = {};
  if (ok) {
    const isCut = (r, g, b) => ngIsLine(r, g, b) && !(r > g + 40 && b > g + 20);
    const scan2 = (fixed, from, step, horiz) => { for (let q = from; q > 0 && q < (horiz ? W : yCut) - 1; q += step) { const [r, g, b] = horiz ? at(q, fixed) : at(fixed, q); if (isCut(r, g, b)) return q; } return null; };
    const gap = mmPx * 3; const cols = Array.from({ length: 9 }, (_, i) => Math.round(L0 + (R0 - L0) * (i + 0.5) / 9));
    const flapB = med(cols.map((x) => scan2(x, Math.round(B0 + gap), 1, false)));
    const backT = med(cols.map((x) => scan2(x, Math.round(T0 - gap), -1, false)));
    const baseT = backT ? med(cols.map((x) => scan2(x, Math.round(backT - gap), -1, false))) : null;
    const rowsB = baseT ? Array.from({ length: 9 }, (_, i) => Math.round(baseT + (backT - baseT) * (i + 0.5) / 9)) : [];
    const leftL = rowsB.length ? med(rowsB.map((y) => scan2(y, Math.round(L0 - gap), -1, true))) : null;
    const rightR = rowsB.length ? med(rowsB.map((y) => scan2(y, Math.round(R0 + gap), 1, true))) : null;
    const rects = {
      flap: flapB && [L0, B0, R0, flapB, 0],
      back: backT && [L0, backT, R0, T0, 180],
      left: leftL !== null && baseT && [leftL, baseT, L0, backT, -90],
      right: rightR !== null && baseT && [R0, baseT, rightR, backT, 90],
    };
    const hasInk = ([x0, y0, x1, y1]) => { let n = 0; const m = mmPx * 1.5; for (let y = Math.round(y0 + m); y < y1 - m; y += 2) for (let x = Math.round(x0 + m); x < x1 - m; x += 2) { const [r, g, b] = at(x, y); if (ngIsInk(r, g, b) && Math.min(r, g, b) < 170) n++; } return n > 30; };
    for (const [k, rc] of Object.entries(rects)) {
      if (!rc || rc[2] - rc[0] < mmPx * 8 || rc[3] - rc[1] < mmPx * 8 || !hasInk(rc)) continue;
      const [x0, y0, x1, y1, rot] = rc; const m = mmPx * 1;
      const kk = Math.min(6, 1600 / Math.max(x1 - x0, y1 - y0)); const sw = Math.round((x1 - x0 - 2 * m) * kk); const sh = Math.round((y1 - y0 - 2 * m) * kk);
      const cv = document.createElement('canvas'); cv.width = sw; cv.height = sh; const cg = cv.getContext('2d', { willReadFrequently: true }); cg.fillStyle = '#fff'; cg.fillRect(0, 0, sw, sh);
      await page.render({ canvasContext: cg, viewport: page.getViewport({ scale: s1 * kk, offsetX: -(x0 + m) * kk, offsetY: -(y0 + m) * kk }) }).promise;
      const im = cg.getImageData(0, 0, sw, sh); const dd = im.data; for (let i = 0; i < dd.length; i += 4) if (ngIsLine(dd[i], dd[i + 1], dd[i + 2])) { dd[i] = dd[i + 1] = dd[i + 2] = 255; } cg.putImageData(im, 0, 0);
      // obrót tak, jak ścianka jest widoczna z zewnątrz po złożeniu (góra obrazu = góra ścianki)
      const out = document.createElement('canvas'); const rot90 = Math.abs(rot) === 90; out.width = rot90 ? sh : sw; out.height = rot90 ? sw : sh; const og = out.getContext('2d');
      og.translate(out.width / 2, out.height / 2); og.rotate(rot * Math.PI / 180); og.drawImage(cv, -sw / 2, -sh / 2);
      sides[k] = out.toDataURL('image/png');
    }
  }
  // 6) wymiary z opisu siatki (np. 298 / 296 / 38) → podpowiedź kartonu z generatora ofert
  let dims = null;
  try {
    const tc = await page.getTextContent(); const nums = tc.items.map((it) => it.str.trim()).filter((s) => /^\d{2,3}([.,]\d)?$/.test(s)).map((s) => Number(s.replace(',', '.')));
    const hs = nums.filter((n) => n >= 20 && n <= 80); const ls = nums.filter((n) => n >= 150 && n <= 600);
    const mode = (a) => { const m = new Map(); a.forEach((x) => m.set(x, (m.get(x) || 0) + 1)); return [...m.entries()].sort((p, q) => q[1] - p[1] || q[0] - p[0])[0]?.[0]; };
    if (hs.length && ls.length) dims = { L: Math.max(...ls.filter((x) => Math.abs(x - mode(ls)) < 10)), H: hs[0] };
  } catch { /* brak tekstu */ }
  const ng = (file.name.match(/NG\d+[A-Z]?/i) || [''])[0].toUpperCase();
  const uses = big.filter((c) => c.ink > big[0].ink * 0.5).length;
  return { net: ngTrim(c1).toDataURL('image/jpeg', 0.86), dataUrl: c2.toDataURL('image/png'), w: cw, h: ch, mm: [(R - L) / mmPx, (B - T) / mmPx], dims, ng, uses, sides };
}

/* ===== Odczyt wektorowy: warstwy PDF (G = grafika, Siatka = wykrojnik/bigi/wymiary) =====
 * Kształt paneli bierzemy z linii warstwy „Siatka” (w mm, 1:1), grafikę renderujemy z samej warstwy G
 * (bez linii technicznych). Działa dla siatek z kilkoma użytkami i dla apli (pełnego zadruku). */
async function ngVectors(page, netIds) {
  const O = window.pdfjsLib.OPS; const vp = page.getViewport({ scale: 1 }); const ol = await page.getOperatorList();
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const k = 25.4 / 72; let ctm = vp.transform.slice(); const st = []; let sc = [0, 0, 0]; let fc = [0, 0, 0]; let path = null; const mc = [];
  const segs = []; const textCols = []; const fillCols = []; const all = !netIds;
  const P = (x, y) => [(ctm[0] * x + ctm[2] * y + ctm[4]) * k, (ctm[1] * x + ctm[3] * y + ctm[5]) * k];
  const inNet = () => { if (all) return true; for (let i = mc.length - 1; i >= 0; i--) if (mc[i]) return netIds.has(mc[i]); return false; };
  for (let i = 0; i < ol.fnArray.length; i++) {
    const f = ol.fnArray[i]; const a = ol.argsArray[i];
    if (f === O.save) st.push([ctm, sc, fc]);
    else if (f === O.restore) { const x = st.pop(); if (x) [ctm, sc, fc] = x; }
    else if (f === O.transform) ctm = mul(ctm, a);
    else if (f === O.paintFormXObjectBegin) { st.push([ctm, sc, fc]); if (Array.isArray(a?.[0]) && a[0].length === 6) ctm = mul(ctm, a[0]); } // blok (XObject) z własną macierzą – np. CorelDRAW
    else if (f === O.paintFormXObjectEnd) { const x = st.pop(); if (x) [ctm, sc, fc] = x; }
    else if (f === O.beginMarkedContentProps) mc.push(a[0] === 'OC' && a[1]?.id ? a[1].id : null);
    else if (f === O.beginMarkedContent) mc.push(null);
    else if (f === O.endMarkedContent) mc.pop();
    else if (f === O.setStrokeRGBColor) sc = [a[0], a[1], a[2]];
    else if (f === O.setFillRGBColor) fc = [a[0], a[1], a[2]];
    else if (f === O.showText) { if (inNet()) textCols.push(fc); }
    else if (f === O.constructPath) {
      const c = a[1]; let j = 0; let cur = null; let start = null; const out = [];
      for (const op of a[0]) {
        if (op === O.moveTo) { cur = start = P(c[j], c[j + 1]); j += 2; }
        else if (op === O.lineTo) { const q = P(c[j], c[j + 1]); j += 2; out.push([cur, q, 0]); cur = q; }
        else if (op === O.curveTo) { const q = P(c[j + 4], c[j + 5]); j += 6; out.push([cur, q, 1]); cur = q; }
        else if (op === O.curveTo2 || op === O.curveTo3) { const q = P(c[j + 2], c[j + 3]); j += 4; out.push([cur, q, 1]); cur = q; }
        else if (op === O.closePath) { if (cur && start) out.push([cur, start, 0]); cur = start; }
        else if (op === O.rectangle) { const x = c[j]; const y = c[j + 1]; const w = c[j + 2]; const h = c[j + 3]; j += 4; const q = [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)]; for (let m = 0; m < 4; m++) out.push([q[m], q[(m + 1) % 4], 0]); cur = start = q[0]; }
      }
      path = out;
    } else if (f === O.stroke || f === O.closeStroke) {
      if (path && inNet()) for (const [p1, p2, cv] of path) if (p1 && p2) segs.push({ a: p1, b: p2, curve: cv, col: sc });
      path = null;
    } else if (f === O.fill || f === O.eoFill || f === O.fillStroke || f === O.eoFillStroke || f === O.endPath) { if (all && f !== O.endPath && !fillCols.some((c) => c[0] === fc[0] && c[1] === fc[1] && c[2] === fc[2])) fillCols.push(fc); path = null; }
  }
  // kolor wymiarów = kolor opisów (liczb) na warstwie siatki → te kreski pomijamy
  const dist = (p, q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
  const near = (p, q) => dist(p, q) < (all ? 100 : 60);
  const dimCols = []; textCols.forEach((c) => { if (!dimCols.some((d) => near(d, c))) dimCols.push(c); });
  // bez warstw: kreski w kolorach wypełnień (grafika) i białe pomijamy – zostają linie cięcia, bigów itp.
  // ciemne (czarne/szare) kreski z dużą sumą prostych odcinków to wykrojnik, nawet gdy ten kolor jest też w grafice
  const axLen = new Map(); segs.forEach((sg) => { if (sg.curve) return; const dx = Math.abs(sg.b[0] - sg.a[0]); const dy = Math.abs(sg.b[1] - sg.a[1]); if (dx > 0.35 && dy > 0.35) return; const k2 = sg.col.join(','); axLen.set(k2, (axLen.get(k2) || 0) + dx + dy); });
  const dieDark = (c) => Math.max(...c) < 130 && Math.max(...c) - Math.min(...c) < 45 && (axLen.get(c.join(',')) || 0) > 1500;
  const keep = (s) => !dimCols.some((d) => near(d, s.col)) && !(all && (Math.min(...s.col) > 235 || (fillCols.some((c) => dist(c, s.col) < 12) && !dieDark(s.col))));
  const out = segs.filter(keep); const techCols = []; out.forEach((s) => { if (!techCols.some((c) => dist(c, s.col) < 12)) techCols.push(s.col); });
  // do wymazania z grafiki tylko kolory linii, których nie ma w projekcie (czerwony napis klienta zostaje, nawet gdy wymiary też są czerwone)
  const paintCols = [...techCols, ...dimCols]; // które z nich są grafiką, rozstrzyga ngInpaint po powierzchni
  return { segs: out, wmm: vp.width * k, hmm: vp.height * k, techCols: paintCols, fillCols };
}
/** linie poziome/pionowe zebrane w odcinki ciągłe (przerywane bigi sklejone) */
function ngLines(segs) {
  const mk = (horiz) => {
    const raw = [];
    for (const s of segs) {
      if (s.curve) continue; const [x1, y1] = s.a; const [x2, y2] = s.b;
      if (horiz && Math.abs(y2 - y1) < 0.35 && Math.abs(x2 - x1) > 0.4) raw.push([(y1 + y2) / 2, Math.min(x1, x2), Math.max(x1, x2)]);
      if (!horiz && Math.abs(x2 - x1) < 0.35 && Math.abs(y2 - y1) > 0.4) raw.push([(x1 + x2) / 2, Math.min(y1, y2), Math.max(y1, y2)]);
    }
    raw.sort((p, q) => p[0] - q[0]);
    const groups = []; for (const r of raw) { const g = groups[groups.length - 1]; if (g && r[0] - g.last < 0.7) { g.items.push(r); g.last = r[0]; } else groups.push({ items: [r], last: r[0] }); }
    const pieces = [];
    for (const g of groups) {
      const pos = g.items.reduce((s, r) => s + r[0], 0) / g.items.length; const iv = g.items.map((r) => [r[1], r[2]]).sort((p, q) => p[0] - q[0]);
      let c = null; for (const [a, b] of iv) { if (c && a - c[1] < 7) c[1] = Math.max(c[1], b); else { c = [a, b]; pieces.push({ pos, a, b: b, ref: c }); } }
    }
    pieces.forEach((p) => { p.b = p.ref[1]; delete p.ref; });
    return pieces;
  };
  return { H: mk(true), V: mk(false) };
}
const ngCov = (lines, pos, a0, a1, tol = 1.6) => {
  const iv = lines.filter((l) => Math.abs(l.pos - pos) < tol && l.b > a0 && l.a < a1).map((l) => [Math.max(a0, l.a), Math.min(a1, l.b)]).sort((p, q) => p[0] - q[0]);
  let sum = 0; let end = a0; for (const [a, b] of iv) { if (b <= end) continue; sum += b - Math.max(a, end); end = b; }
  return a1 > a0 ? sum / (a1 - a0) : 0;
};
/** prostokątne panele (wieko, dno) ograniczone liniami siatki, bez linii przecinającej je w środku */
function ngPanels(LN, yMax) {
  const { H, V } = LN; const Hl = H.filter((l) => l.b - l.a > 80 && l.pos < yMax); const Vl = V.filter((l) => l.b - l.a > 80 && l.a < yMax);
  const out = [];
  // wiersze = wszystkie odcinki na tej samej wysokości (krawędź z wycięciami/zamkami bywa pocięta na krótkie kawałki)
  const rowsAll = []; for (const l of H) { if (l.pos >= yMax || l.b - l.a < 4) continue; const r = rowsAll.find((q) => Math.abs(q.pos - l.pos) < 0.8); if (r) { r.a = Math.min(r.a, l.a); r.b = Math.max(r.b, l.b); r.sum += l.b - l.a; } else rowsAll.push({ pos: l.pos, a: l.a, b: l.b, sum: l.b - l.a }); }
  const rows = rowsAll.filter((r) => r.sum > 80);
  for (const t of rows) for (const u of rows) {
    const h = u.pos - t.pos; if (h < 120 || h > 700) continue;
    if (Math.min(t.b, u.b) - Math.max(t.a, u.a) < 40) continue; const ox0 = Math.min(t.a, u.a); const ox1 = Math.max(t.b, u.b);
    const xs = [...new Set(Vl.filter((l) => l.pos > ox0 - 2 && l.pos < ox1 + 2 && ngCov(V, l.pos, t.pos, u.pos) > 0.6).map((l) => Math.round(l.pos * 2) / 2))].sort((p, q) => p - q);
    for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
      const w = xs[j] - xs[i]; if (w < 120 || w / h < 0.75 || w / h > 1.33) continue;
      if (ngCov(H, t.pos, xs[i], xs[j]) < 0.38 || ngCov(H, u.pos, xs[i], xs[j]) < 0.38) continue;
      const r = { x0: xs[i], x1: xs[j], y0: t.pos, y1: u.pos };
      if (out.some((o) => Math.abs(o.x0 - r.x0) < 2 && Math.abs(o.x1 - r.x1) < 2 && Math.abs(o.y0 - r.y0) < 2 && Math.abs(o.y1 - r.y1) < 2)) continue;
      // linia przez cały środek = to nie jeden panel, tylko kilka
      const thru = H.some((l) => l.pos > r.y0 + 4 && l.pos < r.y1 - 4 && ngCov(H, l.pos, r.x0, r.x1) > 0.6) || V.some((l) => l.pos > r.x0 + 4 && l.pos < r.x1 - 4 && ngCov(V, l.pos, r.y0, r.y1) > 0.6);
      if (!thru) out.push(r);
    }
  }
  // prostokąt zawierający mniejszy panel to kilka paneli razem → zostają najmniejsze (pojedyncze panele)
  return out.filter((r) => !out.some((o) => o !== r && r.x0 <= o.x0 + 1 && r.x1 >= o.x1 - 1 && r.y0 <= o.y0 + 1 && r.y1 >= o.y1 - 1 && (o.x1 - o.x0) * (o.y1 - o.y0) < (r.x1 - r.x0) * (r.y1 - r.y0) - 1));
}
/** przycięcie białych marginesów strony (zostaje projekt + metryczka) */
function ngTrim(cv) {
  const g = cv.getContext('2d', { willReadFrequently: true }); const { width: W, height: H } = cv; const d = g.getImageData(0, 0, W, H).data;
  const ink = (x, y) => { const i = (y * W + x) * 4; return Math.min(d[i], d[i + 1], d[i + 2]) < 235; };
  let x0 = W; let x1 = -1; let y0 = H; let y1 = -1;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (ink(x, y)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return cv; const m = Math.round(Math.max(W, H) * 0.012);
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W, x1 + m); y1 = Math.min(H, y1 + m);
  const o = document.createElement('canvas'); o.width = x1 - x0; o.height = y1 - y0; o.getContext('2d').drawImage(cv, x0, y0, o.width, o.height, 0, 0, o.width, o.height); return o;
}
/** usuwa z obrazu kreski techniczne (bigi, wymiary, otwory) – piksel zastępowany sąsiednim kolorem grafiki */
function ngInpaint(cv, cols) {
  if (!cols?.length) return; const g = cv.getContext('2d', { willReadFrequently: true }); const { width: W, height: H } = cv; const im = g.getImageData(0, 0, W, H); const d = im.data;
  // kolor zajmujący > 2,5% obrazu to grafika klienta (np. czerwony pas), a nie cienka linia – zostaje
  cols = cols.filter((c) => { let n = 0; let t = 0; for (let i = 0; i < d.length; i += 4 * 17) { t++; if (Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]) < 40) n++; } return n / Math.max(1, t) < 0.025; });
  if (!cols.length) return;
  const mask = new Uint8Array(W * H); let any = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) for (const c of cols) { const dc = Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]); /* także jaśniejsze, wygładzone krawędzie kreski na białym */ const dw = 765 - d[i] - d[i + 1] - d[i + 2]; if (dc < 70 || (dw > 25 && dc < 70 + (765 - dw) * 0.5 && Math.abs((d[i] - 255) / Math.max(1, c[0] - 255 || 1) - (d[i + 2] - 255) / Math.max(1, c[2] - 255 || 1)) < 0.35)) { mask[p] = 1; any++; break; } }
  if (!any) return;
  // poszerzenie maski o 2 px – wygładzone krawędzie kresek też znikają
  for (let k2 = 0; k2 < 2; k2++) { const m2 = mask.slice(); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x; if (!mask[p] && (mask[p - 1] || mask[p + 1] || mask[p - W] || mask[p + W])) m2[p] = 1; } mask.set(m2); }
  for (let pass = 0; pass < 30; pass++) { let left = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; if (!mask[p]) continue;
      const nb = [p - 1, p + 1, p - W, p + W].find((q) => q >= 0 && q < W * H && !mask[q]);
      if (nb === undefined) { left++; continue; } d[p * 4] = d[nb * 4]; d[p * 4 + 1] = d[nb * 4 + 1]; d[p * 4 + 2] = d[nb * 4 + 2]; mask[p] = 0; }
    if (!left) break; }
  g.putImageData(im, 0, 0);
}
async function ngExtract(file) {
  const lib = await ngLoad();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const page = await doc.getPage(1);
  let oc = null; try { oc = await doc.getOptionalContentConfig(); } catch { /* brak warstw */ }
  const groups = Object.entries(oc?.getGroups() || {});
  const netIds = new Set(groups.filter(([, g]) => /siatk|wykroj|die|cut|stanc|cad/i.test(g.name || '')).map(([id]) => id));
  const gfxIds = new Set(groups.filter(([, g]) => /^(g|grafika|graphics?|art|druk|print|projekt)$/i.test((g.name || '').trim())).map(([id]) => id));
  const layered = netIds.size && gfxIds.size;
  // pliki bez warstw (np. CorelDRAW „Warstwa 1”): linie siatki rozpoznawane po kolorach kresek
  try { return await ngExtractVector(file, doc, page, layered ? oc : null, layered ? groups : [], layered ? netIds : null, gfxIds); } catch (e) { console.warn('NG wektorowo:', e); return ngExtractRaster(file, doc, page); }
}
async function ngExtractVector(file, doc, page, oc, groups, netIds, gfxIds) {
  const V = await ngVectors(page, netIds); const LN = ngLines(V.segs);
  const pxmm = 72 / 25.4; // pt na mm
  // render tylko warstwy grafiki
  const gfxOnly = () => { for (const [id] of groups) oc.setVisibility(id, gfxIds.has(id)); return oc; };
  const allOn = () => { for (const [id] of groups) oc.setVisibility(id, true); return oc; };
  const render = async (x0, y0, x1, y1, maxPx, onlyG = true) => {
    const s = Math.min(8, maxPx / Math.max(x1 - x0, y1 - y0) / pxmm) * pxmm; // px na mm
    const cw = Math.max(1, Math.round((x1 - x0) * s)); const ch = Math.max(1, Math.round((y1 - y0) * s));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch);
    await page.render({ canvasContext: g, viewport: page.getViewport({ scale: s / pxmm, offsetX: -x0 * s, offsetY: -y0 * s }), ...(oc ? { optionalContentConfigPromise: Promise.resolve(onlyG ? gfxOnly() : allOn()) } : {}) }).promise;
    if (!oc && onlyG) ngInpaint(c, V.techCols);
    return c;
  };
  // podgląd całości (do PDF oferty) – wszystkie warstwy
  const full = await render(0, 0, V.wmm, V.hmm, 3200, false);
  // metryczka: poziome linie siatki dalej niż obrys użytków – bierzemy najniższą linię paneli
  // siatka bez metryczki (sam obszar wykrojnika z wymiarami) – czytelna na stronie oferty
  const xsA = V.segs.flatMap((sg) => [sg.a[0], sg.b[0]]); const ysA = V.segs.flatMap((sg) => [sg.a[1], sg.b[1]]);
  const cx0 = Math.max(0, Math.min(...xsA) - 6); const cy0 = Math.max(0, Math.min(...ysA) - 6); const cx1 = Math.min(V.wmm, Math.max(...xsA) + 6); const cy1 = Math.min(V.hmm, Math.max(...ysA) + 6);
  const netCrop = (cx1 - cx0 > 50 && cy1 - cy0 > 50) ? (await render(cx0, cy0, cx1, cy1, 2600, false)).toDataURL('image/jpeg', 0.88) : null;
  const panels = ngPanels(LN, V.hmm);
  if (!panels.length) throw new Error('Nie rozpoznałem paneli siatki');
  // treść grafiki w panelu (zróżnicowanie jasności) → wieko ma projekt, dno zwykle gładkie
  const lowS = 1.2; const low = await render(0, 0, V.wmm, V.hmm, Math.max(V.wmm, V.hmm) * lowS, true);
  const lg = low.getContext('2d', { willReadFrequently: true }); const ld = lg.getImageData(0, 0, low.width, low.height).data; const sx = low.width / V.wmm;
  const stats = (r) => {
    const m = 4; let n = 0; let s1 = 0; let s2 = 0; const cols = new Map();
    for (let y = r.y0 + m; y < r.y1 - m; y += 1.5) for (let x = r.x0 + m; x < r.x1 - m; x += 1.5) {
      const i = (Math.round(y * sx) * low.width + Math.round(x * sx)) * 4; const L = ld[i] * 0.3 + ld[i + 1] * 0.59 + ld[i + 2] * 0.11;
      n++; s1 += L; s2 += L * L; const key = `${ld[i] >> 4},${ld[i + 1] >> 4},${ld[i + 2] >> 4}`; cols.set(key, (cols.get(key) || 0) + 1);
    }
    const [topKey, topN] = [...cols.entries()].sort((p, q) => q[1] - p[1])[0] || ['', 0];
    return { sd: Math.sqrt(Math.max(0, s2 / n - (s1 / n) ** 2)), dom: topKey, domShare: topN / Math.max(1, n) };
  };
  panels.forEach((p) => Object.assign(p, stats(p)));
  const best = Math.max(...panels.map((p) => p.sd));
  const lid = panels.filter((p) => p.sd >= best * 0.6).sort((p, q) => (p.x0 - q.x0) || (p.y0 - q.y0))[0];
  const lw = lid.x1 - lid.x0;
  const base = panels.filter((p) => p !== lid && Math.min(p.x1, lid.x1) - Math.max(p.x0, lid.x0) > lw * 0.7)
    .map((p) => ({ p, gap: p.y0 > lid.y0 ? p.y0 - lid.y1 : lid.y0 - p.y1 })).filter((o) => o.gap > 5 && o.gap < 160).sort((a, b) => a.gap - b.gap)[0]?.p || null;
  const flip = !!base && base.y0 > lid.y0; // dno pod wiekiem → całość obrócona o 180°
  // najbliższa linia od krawędzi (min. 8 mm), pokrywająca odcinek w ≥ 45%
  const nextH = (from, dir, a0, a1) => { const c = LN.H.filter((l) => (l.pos - from) * dir >= 8 && (l.pos - from) * dir <= 140 && ngCov(LN.H, l.pos, a0, a1) > 0.45).map((l) => l.pos).sort((p, q) => (p - q) * dir); return c[0] ?? null; };
  const nextV = (from, dir, a0, a1) => { const c = LN.V.filter((l) => (l.pos - from) * dir >= 8 && (l.pos - from) * dir <= 140 && ngCov(LN.V, l.pos, a0, a1) > 0.45).map((l) => l.pos).sort((p, q) => (p - q) * dir); return c[0] ?? null; };
  const rects = {}; let notch = null;
  // zamki: półokręgi na zgięciu wieko → klapa przednia (języczki wchodzą w szczeliny) – pozycja jako ułamek szerokości, promień w mm
  let slots = [];
  { const fy = flip ? lid.y0 : lid.y1; const pts = V.segs.filter((sg) => sg.curve && [sg.a, sg.b].every((q) => Math.abs(q[1] - fy) < 25 && q[0] > lid.x0 + 8 && q[0] < lid.x1 - 8)).flatMap((sg) => [sg.a, sg.b]).sort((p1, p2) => p1[0] - p2[0]);
    const cl = []; for (const q of pts) { const c = cl[cl.length - 1]; if (c && q[0] - c.x1 < 12) { c.x1 = q[0]; } else cl.push({ x0: q[0], x1: q[0] }); }
    slots = cl.filter((c) => c.x1 - c.x0 > 6 && c.x1 - c.x0 < 70).map((c) => { const f = ((c.x0 + c.x1) / 2 - lid.x0) / (lid.x1 - lid.x0); return { f: Math.round((flip ? 1 - f : f) * 1000) / 1000, r: Math.round((c.x1 - c.x0) / 2) }; }).filter((sl) => sl.f > 0.05 && sl.f < 0.95).slice(0, 4); }
  const far = flip ? -1 : 1; // kierunek od wieka na zewnątrz (klapa przednia)
  const fEdge = flip ? lid.y0 : lid.y1; const fy = nextH(fEdge, far, lid.x0, lid.x1);
  if (fy !== null) rects.flap = flip ? [lid.x0, fy, lid.x1, lid.y0, 180] : [lid.x0, lid.y1, lid.x1, fy, 0];
  // boczne klapy wieka (przy rogach ściętych widoczne z zewnątrz): pas między wiekiem a najbliższą linią z boku
  { const ll = nextV(lid.x0, -1, lid.y0, lid.y1); const lr = nextV(lid.x1, 1, lid.y0, lid.y1);
    // klapki wieka: zgięcie przy wieku = góra klapki (pas z lewej → −90°, z prawej → +90°)
    if (ll !== null) rects[flip ? 'lidR' : 'lidL'] = [ll, lid.y0, lid.x0, lid.y1, -90];
    if (lr !== null) rects[flip ? 'lidL' : 'lidR'] = [lid.x1, lid.y0, lr, lid.y1, 90]; }
  if (base) {
    rects.back = flip ? [lid.x0, lid.y1, lid.x1, base.y0, 0] : [lid.x0, base.y1, lid.x1, lid.y0, 180];
    const frontY = nextH(flip ? base.y1 : base.y0, flip ? 1 : -1, base.x0, base.x1);
    if (frontY !== null) rects.front = flip ? [base.x0, base.y1, base.x1, frontY, 180] : [base.x0, frontY, base.x1, base.y0, 0];
    const lx = nextV(base.x0, -1, base.y0, base.y1); const rx = nextV(base.x1, 1, base.y0, base.y1);
    // uszka do otwierania: półokrągłe wycięcie na zewnętrznej krawędzi ścianki bocznej
    for (const ex of [lx, rx]) {
      if (notch || ex === null) continue;
      const pts = V.segs.filter((sg) => sg.curve && [sg.a, sg.b].every((q) => Math.abs(q[0] - ex) < 30 && q[1] > base.y0 + 6 && q[1] < base.y1 - 6)).flatMap((sg) => [sg.a, sg.b]);
      if (pts.length < 2) continue;
      const ys = pts.map((q) => q[1]); const cy = (Math.min(...ys) + Math.max(...ys)) / 2; const r = (Math.max(...ys) - Math.min(...ys)) / 2;
      const dd = Math.abs((flip ? base.y1 : base.y0) - cy); if (r >= 10 && r < 45 && dd < (base.y1 - base.y0) * 0.45) notch = { d: Math.round(Math.abs((flip ? base.y1 : base.y0) - cy)), r: Math.round(r) };
    }
    // obrót z geometrii: zewnętrzna krawędź pasa = góra ścianki (pas z lewej → +90°, z prawej → −90°)
    if (lx !== null) rects[flip ? 'right' : 'left'] = [lx, base.y0, base.x0, base.y1, 90];
    if (rx !== null) rects[flip ? 'left' : 'right'] = [base.x1, base.y0, rx, base.y1, -90];
  }
  const rotCanvas = (cv, rot) => { if (!rot) return cv; const o = document.createElement('canvas'); const r90 = Math.abs(rot) === 90; o.width = r90 ? cv.height : cv.width; o.height = r90 ? cv.width : cv.height; const g = o.getContext('2d'); g.translate(o.width / 2, o.height / 2); g.rotate(rot * Math.PI / 180); g.drawImage(cv, -cv.width / 2, -cv.height / 2); return o; };
  // wieko w wysokiej rozdzielczości (sama grafika, bez linii)
  const lidC = rotCanvas(await render(lid.x0 + 0.5, lid.y0 + 0.5, lid.x1 - 0.5, lid.y1 - 0.5, 2400), flip ? 180 : 0);
  const sides = {}; const sideSd = {};
  for (const [kk, [x0, y0, x1, y1, rot]] of Object.entries(rects)) {
    if (x1 - x0 < 8 || y1 - y0 < 8) continue;
    const cv = await render(x0 + 0.5, y0 + 0.5, x1 - 0.5, y1 - 0.5, 1600);
    const dd = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height).data; let ink = 0; let tt = 0;
    for (let i = 0; i < dd.length; i += 4 * 13) { tt++; if (Math.min(dd[i], dd[i + 1], dd[i + 2]) < 225) ink++; }
    if (ink / Math.max(1, tt) < (oc ? 0.003 : 0.03)) continue; // pusta ścianka (bez nadruku; w plikach bez warstw tolerancja na resztki linii)
    { let n2 = 0; let s1 = 0; let s2 = 0; for (let i = 0; i < dd.length; i += 4 * 7) { const L = dd[i] * 0.3 + dd[i + 1] * 0.59 + dd[i + 2] * 0.11; n2++; s1 += L; s2 += L * L; } sideSd[kk] = Math.sqrt(Math.max(0, s2 / n2 - (s1 / n2) ** 2)); } // „ile nadruku” na pasie (napis na apli = większe zróżnicowanie)
    sides[kk] = rotCanvas(cv, rot).toDataURL('image/png');
  }
  // rogi ścięte: ukośne linie siatki w narożnikach dna (albo wieka)
  const diagIn = (r) => V.segs.some((sg) => { const dx = Math.abs(sg.b[0] - sg.a[0]); const dy = Math.abs(sg.b[1] - sg.a[1]); if (Math.hypot(dx, dy) < 12 || dx < 5 || dy < 5 || Math.abs(dx / dy - 1) > 0.5) return false;
    const cxm = (sg.a[0] + sg.b[0]) / 2; const cym = (sg.a[1] + sg.b[1]) / 2; const w = r.x1 - r.x0; const m = w * 0.18;
    return cxm > r.x0 - 3 && cxm < r.x1 + 3 && cym > r.y0 - 3 && cym < r.y1 + 3 && (cxm < r.x0 + m || cxm > r.x1 - m) && (cym < r.y0 + m || cym > r.y1 - m); });
  const corner = diagIn(base || lid) ? 'Ś' : 'K';
  // apla: dno (albo wieko) w ≥ 60% jednym, nie-białym kolorem → cały karton zadrukowany tym kolorem; apla tylko na wieku → wieko i jego klapy
  const floodOf = (fp) => {
    if (!fp || fp.domShare <= 0.6) return null; const [r, g, b] = fp.dom.split(',').map((x) => Number(x) * 16 + 8); if (Math.min(r, g, b) >= 225) return null;
    let n = 0; let R = 0; let G = 0; let B = 0;
    for (let y = fp.y0 + 5; y < fp.y1 - 5; y += 2) for (let x = fp.x0 + 5; x < fp.x1 - 5; x += 2) { const i = (Math.round(y * sx) * low.width + Math.round(x * sx)) * 4; if (Math.abs(ld[i] - r) + Math.abs(ld[i + 1] - g) + Math.abs(ld[i + 2] - b) < 40) { n++; R += ld[i]; G += ld[i + 1]; B += ld[i + 2]; } }
    return n ? '#' + [R, G, B].map((x) => Math.round(x / n).toString(16).padStart(2, '0')).join('') : null;
  };
  const floodLid = floodOf(lid);
  let flood = null; const fp = base || lid;
  if (fp.domShare > 0.6) { const [r, g, b] = fp.dom.split(',').map((x) => Number(x) * 16 + 8); if (Math.min(r, g, b) < 225) {
    // dokładny kolor: średnia pikseli bliskich dominującemu
    let n = 0; let R = 0; let G = 0; let B = 0;
    for (let y = fp.y0 + 5; y < fp.y1 - 5; y += 2) for (let x = fp.x0 + 5; x < fp.x1 - 5; x += 2) { const i = (Math.round(y * sx) * low.width + Math.round(x * sx)) * 4; if (Math.abs(ld[i] - r) + Math.abs(ld[i + 1] - g) + Math.abs(ld[i + 2] - b) < 40) { n++; R += ld[i]; G += ld[i + 1]; B += ld[i + 2]; } }
    if (n) flood = '#' + [R, G, B].map((x) => Math.round(x / n).toString(16).padStart(2, '0')).join('');
  } }
  // kolorowy projekt? (nasycone piksele na wieku) → bez trybu jednokolorowego
  const lg2 = lidC.getContext('2d', { willReadFrequently: true }); const sm = lg2.getImageData(0, 0, lidC.width, lidC.height).data; let colorful = 0; let tot = 0;
  for (let i = 0; i < sm.length; i += 4 * 37) { tot++; if (Math.max(sm[i], sm[i + 1], sm[i + 2]) - Math.min(sm[i], sm[i + 1], sm[i + 2]) > 50) colorful++; }
  const dims = { L: Math.round(((base || lid).x1 - (base || lid).x0 + (base || lid).y1 - (base || lid).y0) / 2), H: base ? Math.round(Math.abs(flip ? base.y0 - lid.y1 : lid.y0 - base.y1)) : null };
  // wysokość = szerokość ścianki bocznej (tylna przy zawiasie bywa o 1–2 mm wyższa)
  if (base) { const lx2 = LN.V.filter((l) => base.x0 - l.pos >= 15 && base.x0 - l.pos <= 120 && ngCov(LN.V, l.pos, base.y0, base.y1) > 0.45).map((l) => l.pos).sort((p, q) => q - p)[0]; if (lx2 !== undefined) dims.H = Math.round(base.x0 - lx2); }
  if (!dims.H || dims.H < 15 || dims.H > 120) dims.H = null;
  // wymiary opisane na siatce (np. 322 / 41) mają pierwszeństwo – rysunek tylko wskazuje, która liczba jest czym
  let nums = []; try { nums = (await page.getTextContent()).items.map((it) => it.str.trim().replace(',', '.').replace(/\s*mm$/i, '')).filter((x) => /^\d{2,3}(\.\d+)?$/.test(x)).map(Number); } catch { /* brak tekstu */ }
  const pick = (m, tol) => { const c = nums.filter((n) => Math.abs(n - m) <= tol).sort((a, b) => Math.abs(a - m) - Math.abs(b - m)); return c.length ? c[0] : null; };
  const bp = base || lid; const tw = pick(bp.x1 - bp.x0, 7); const th2 = pick(bp.y1 - bp.y0, 7); const tH = dims.H ? pick(dims.H, 5) : null;
  let dimsFrom = 'siatka (pomiar linii)';
  if (tw || th2) { dims.L = Math.round(Math.max(tw || 0, th2 || 0)); dimsFrom = 'opis wymiarów na siatce'; }
  if (tH) dims.H = Math.round(tH);
  else if (base) { // brak opisu wysokości: nazwa pliku (np. F-WG-P-32035 → 320/35) rozstrzyga między ścianką boczną a tylną
    const nh = Number((file.name.match(/P-(\d{3})(\d{2})(?=\D)/) || [])[2]); const gap = Math.round(Math.abs(flip ? base.y0 - lid.y1 : lid.y0 - base.y1));
    if (nh && [dims.H, gap].some((m) => m && Math.abs(m - nh) <= 4)) { dims.H = nh; dimsFrom += ' + wysokość z nazwy pliku'; }
  }
  const uses = panels.filter((p) => p.sd >= best * 0.6).length;
  const wave = (file.name.match(/[-_ ](E|B)(?:BS|SS|BB|BK|KK|B|S)(?:K|S|Ś)(?=[-_. ]|$)/i) || [])[1]?.toUpperCase() || null; // np. F-WG-P-32040-BSSS → fala B
  const ng = (file.name.match(/NG\d+[A-Z]?/i) || [''])[0].toUpperCase() || ((await doc.getMetadata().catch(() => null))?.info?.Title || '').match(/NG\d+[A-Z]?/i)?.[0]?.toUpperCase() || '';
  return { net: ngTrim(full).toDataURL('image/jpeg', 0.9), netCrop, dataUrl: lidC.toDataURL('image/png'), w: lidC.width, h: lidC.height, mm: [lw, lid.y1 - lid.y0], dims: dims.H ? dims : null, ng, uses, sides, flood, floodLid: flood ? null : floodLid, slots, corner, flapsOut: (() => { const w = Math.max(sideSd.left || 0, sideSd.right || 0, sideSd.front || 0); const l = Math.max(sideSd.lidL || 0, sideSd.lidR || 0); /* ścianki z napisem, klapki wieka gładkie → klapki chowają się do środka (napis widoczny) */ return w > 6 && l < w * 0.4 ? false : null; })(), wave, dimsFrom, notch, colorful: colorful / Math.max(1, tot) > 0.15, vector: true };
}
/** najbliższy karton z katalogu ofert do wymiarów z siatki */
function ngMatchBox(dims) {
  if (!dims) return null;
  return vizBoxes().map((b) => ({ b, d: Math.abs(b.L - dims.L) + 2 * Math.abs(b.H - dims.H) })).sort((p, q) => p.d - q.d)[0]?.b || null;
}
async function ngImport(file) {
  toast('Czytam matrycę PDF…');
  const r = await ngExtract(file);
  S.viz.scale = 1; S.viz.W = null; S.viz.ng = r.ng; S.viz.mono = !r.colorful && !r.flood; S.viz.flood = r.flood || null; S.viz.floodLid = r.floodLid || null; S.viz.notch = r.notch || null; S.viz.flapsOut = r.flapsOut ?? null; S.viz.slots = r.slots?.length ? r.slots : null; if (!S.viz.mono) S.viz.ink = 'orig';
  const box = ngMatchBox(r.dims);
  // model budujemy dokładnie w wymiarach z siatki – asortyment tylko jako podpowiedź (fala/rogi)
  if (r.dims) Object.assign(S.viz, { own: true, key: '', L: r.dims.L, H: r.dims.H, ...(box ? { wave: box.wave, corner: box.corner } : {}), ...(r.corner ? { corner: r.corner } : {}), ...(r.wave ? { wave: r.wave } : {}) });
  else if (box) Object.assign(S.viz, { own: false, key: box.key, L: box.L, H: box.H, wave: box.wave, color: box.color, corner: box.corner });
  S.viz.ngInfo = `${r.ng ? `${r.ng} · ` : ''}pole nadruku ${Math.round(r.mm[0])}×${Math.round(r.mm[1])} mm${r.dims ? ` · model dokładnie wg siatki: ${r.dims.L}×${r.dims.L}×${r.dims.H} mm${r.dimsFrom ? ` – ${r.dimsFrom}` : ''}${box ? ` (najbliżej w asortymencie: ${box.key})` : ''}` : box ? ` → wymiarów brak na siatce, dobrano ${box.key}` : ''}`;
  S.viz.ngNet = r.net; S.viz.ngNetCrop = r.netCrop || null; S.viz.sides = r.sides; const sn = { flap: 'klapa wieka', back: 'tył', front: 'przód', left: 'bok lewy', right: 'bok prawy', lidL: 'klapka wieka lewa', lidR: 'klapka wieka prawa' };
  if (r.notch) S.viz.ngInfo += ` · uszka do otwierania (Ø${2 * r.notch.r} mm, ${r.notch.d} mm od przodu)`;
  if (r.floodLid) S.viz.ngInfo += ` · apla na wieku ${r.floodLid}`;
  if (r.corner === 'Ś') S.viz.ngInfo += ' · rogi ścięte (z siatki)';
  if (r.flapsOut === false) S.viz.ngInfo += ' · klapki wieka do środka (nadruk na ściankach)';
  if (r.flood) S.viz.ngInfo += ` · apla ${r.flood} – cały karton zadrukowany`;
  if (Object.keys(r.sides).length) S.viz.ngInfo += ` · nadruk na bokach: ${Object.keys(r.sides).map((k) => sn[k]).join(', ')}`;
  S.viz.imgSrc = r.dataUrl; S.viz.imgName = `${file.name} (grafika z matrycy)`;
  await new Promise((ok) => { const i = new Image(); i.onload = () => { S.viz.img = i; ok(); }; i.src = r.dataUrl; });
  toast(`Wczytano grafikę z matrycy${r.dims ? ` · karton ${r.dims.L}×${r.dims.L}×${r.dims.H} mm` : box ? ` · karton ${box.key}` : ''} – tworzę wizualizację…`);
  S.viz.view = 'closed'; S.viz.autoShot = true;
  renderView();
}
