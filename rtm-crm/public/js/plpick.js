'use strict';
/* Wyszukiwarka w RTM CRM: mapa Polski z województwami i miastami zamiast mapy świata (blokadę innych krajów pilnuje serwer: finder.js w panelu, HOME).
   Dane mapy: plmap.js, wczytywane dopiero po otwarciu wyszukiwarki. Wybrane miejsca są w FD.places: „Płock” albo „woj. mazowieckie”. */
const PL_MAX = 10;
const plLoad = () => new Promise((ok, no) => { if (window.PLMAP) return ok(); const s = document.createElement('script'); s.src = '/js/plmap.js'; s.onload = ok; s.onerror = () => no(new Error('Nie udało się wczytać mapy – odśwież stronę')); document.head.append(s); });
const plWoj = (i) => `woj. ${PLMAP.woj[i].n}`;
function plHtml() {
  const z = FD.plz; const M = window.PLMAP; const on = z >= 0 && FD.places.includes(plWoj(z)); const l = z >= 0 ? M.t.filter((t) => t[1] === z) : M.t;
  return `<div class="card glass fd-box"><div class="fd-h"><h3>Polska <span class="m small">wybierz miasta (do ${PL_MAX})</span></h3>${z >= 0 ? '<button type="button" class="btn sm" data-plback>← Cała Polska</button>' : ''}</div>
    <svg class="pl-map ${z >= 0 ? 'in' : ''}" data-plsvg role="group" aria-label="Mapa Polski z miastami"></svg>
    <p class="m small">${z >= 0 ? `Województwo ${esc(M.woj[z].n)}: kliknij miasto, żeby je dodać lub usunąć.` : 'Kliknij miasto albo województwo, żeby je powiększyć i zobaczyć mniejsze miasta.'}</p>
    <div class="fd-sel"><select data-plz aria-label="Województwo"><option value="-1">Cała Polska</option>${M.woj.map((w, i) => `<option value="${i}" ${i === z ? 'selected' : ''}>${esc(w.n)}</option>`).join('')}</select>${z >= 0 ? `<button type="button" class="btn sm ${on ? 'pri' : ''}" data-plwhole aria-pressed="${on}">${on ? '✓ Całe województwo' : 'Całe województwo'}</button>` : ''}</div>
    <form class="pl-add" data-pladd><input type="text" list="pl-towns" maxlength="60" placeholder="Wpisz miejscowość" aria-label="Miejscowość" autocomplete="off"><datalist id="pl-towns">${[...l].sort((a, b) => a[0].localeCompare(b[0], 'pl')).map((t) => `<option value="${esc(t[0])}">`).join('')}</datalist><button type="submit" class="btn sm">Dodaj</button></form>
    <div class="fd-sel">${FD.places.length ? `${FD.places.map((p, i) => `<button type="button" class="fd-c on" data-plx="${i}" title="Usuń">${esc(p)} ✕</button>`).join('')}<button type="button" class="btn ghost sm" data-plclear>Wyczyść</button>` : '<span class="small">Bez wyboru szukam w całej Polsce.</span>'}</div></div>`;
}
/** rysowanie: wielkość napisów zależy od szerokości na ekranie, nazwy nie nachodzą na siebie, najpierw wybrane i największe miasta */
function plDraw() {
  const el = document.querySelector('[data-plsvg]'); const M = window.PLMAP; if (!el || !M) return; const z = FD.plz; const px = el.clientWidth || 340;
  let [x, y, w, h] = [0, 0, M.w, M.h]; if (z >= 0) { const b = M.woj[z].b; const R = M.w / M.h; const p = 0.05 * Math.max(b[2], b[3]); w = b[2] + 2 * p; h = b[3] + 2 * p; if (w / h < R) w = h * R; else h = w / R; x = b[0] + b[2] / 2 - w / 2; y = b[1] + b[3] / 2 - h / 2; }
  const u = w / px; const fs = (px < 420 ? 10.5 : 12) * u; const on = new Set(FD.places); const all = z >= 0 ? M.t.filter((t) => t[1] === z) : M.t.filter((t) => t[4] >= (px < 420 ? 60 : 35) || on.has(t[0]));
  let list = [...all].sort((a, b) => on.has(b[0]) - on.has(a[0]) || b[4] - a[4]);
  // cała Polska: przy dużym mieście bez kropek sąsiadów, pokażą się po powiększeniu
  if (z < 0) { const keep = []; const gap = (px < 420 ? 11 : 14) * u; for (const t of list) if (on.has(t[0]) || !keep.some((k) => Math.hypot(k[2] - t[2], k[3] - t[3]) < gap)) keep.push(t); list = keep; } const r = (t) => (on.has(t[0]) ? 5.5 : t[4] >= 100 ? 4.2 : 3) * u;
  const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]; const used = []; const dots = list.map((t) => [t[2] - r(t), t[3] - r(t), t[2] + r(t), t[3] + r(t)]); let txt = ''; const gone = new Set();
  list.forEach((t, i) => { if (gone.has(i)) return; const tw = t[0].length * fs * 0.56; const d = r(t) + 2 * u; const spots = [[t[2] + d, t[3], 'start'], [t[2] - d, t[3], 'end'], [t[2], t[3] - d - fs * 0.45, 'middle'], [t[2], t[3] + d + fs * 0.45, 'middle']];
    for (const [tx, ty, a] of spots) { const l = a === 'start' ? tx : a === 'end' ? tx - tw : tx - tw / 2; const b = [l, ty - fs * 0.52, l + tw, ty + fs * 0.52]; if (l < x || l + tw > x + w || b[1] < y || b[3] > y + h || used.some((q) => hit(b, q)) || dots.some((q, k) => k !== i && !(z < 0 && t[4] >= 180 && k > i && !on.has(list[k][0])) && hit(b, q))) continue; used.push(b); if (z < 0) dots.forEach((q, k) => { if (k > i && hit(b, q)) gone.add(k); }); txt += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${a}" class="${on.has(t[0]) ? 'on' : ''}">${esc(t[0])}</text>`; break; } });
  list = list.filter((t, i) => !gone.has(i));
  el.setAttribute('viewBox', [x, y, w, h].map((v) => v.toFixed(1)).join(' ')); el.style.setProperty('--fs', `${fs.toFixed(2)}px`); el.style.setProperty('--u', u.toFixed(3));
  el.innerHTML = M.woj.map((v, i) => `<path d="${v.d}" data-plw="${i}" class="${on.has(plWoj(i)) ? 'on' : ''} ${i === z ? 'cur' : ''}"><title>${esc(v.n)}</title></path>`).join('') + list.map((t) => `<circle cx="${t[2]}" cy="${t[3]}" r="${r(t).toFixed(2)}" class="${on.has(t[0]) ? 'on' : ''}"><title>${esc(t[0])}</title></circle>`).join('') + txt;
  plDraw.shown = list; plDraw.u = u;
}
function plToggle(p) { const i = FD.places.indexOf(p); if (i >= 0) FD.places.splice(i, 1); else if (FD.places.length >= PL_MAX) { toast(`Najwyżej ${PL_MAX} miejsc naraz`, true); return; } else FD.places.push(p); }
function plAdd(form) {
  const i = form.querySelector('input'); const v = i.value.trim().replace(/\s+/g, ' '); if (!v) return i.focus(); const f = (s) => s.toLocaleLowerCase('pl'); const t = window.PLMAP.t.find((x) => f(x[0]) === f(v)); const n = t ? t[0] : v[0].toLocaleUpperCase('pl') + v.slice(1);
  if (!FD.places.includes(n)) plToggle(n); fdDraw(); document.querySelector('[data-pladd] input')?.focus({ preventScroll: true });
}
/** klik w mapę: najbliższe miasto w zasięgu palca, a gdy żadnego nie ma – województwo */
function plClick(e, svg) {
  const m = svg.getScreenCTM(); if (!m) return; const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()); const near = (plDraw.shown || []).map((t) => [Math.hypot(t[2] - p.x, t[3] - p.y), t]).sort((a, b) => a[0] - b[0])[0]; const reach = (matchMedia('(pointer:coarse)').matches ? 16 : 11) * plDraw.u;
  if (near && near[0] <= reach) plToggle(near[1][0]); else { const w = e.target.closest('[data-plw]'); if (!w) return; FD.plz = Number(w.dataset.plw); } fdDraw();
}
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('#fd')) return; const q = (s) => e.target.closest(s); let b;
  if ((b = q('[data-plsvg]'))) return plClick(e, b);
  if (q('[data-plback]')) { FD.plz = -1; return fdDraw(); }
  if (q('[data-plwhole]')) { plToggle(plWoj(FD.plz)); return fdDraw(); }
  if (q('[data-plclear]')) { FD.places = []; return fdDraw(); }
  if ((b = q('[data-plx]'))) { FD.places.splice(Number(b.dataset.plx), 1); return fdDraw(); }
});
document.addEventListener('submit', (e) => { if (e.target.matches?.('[data-pladd]')) { e.preventDefault(); plAdd(e.target); } });
document.addEventListener('change', (e) => { if (e.target.matches?.('#fd [data-plz]')) { FD.plz = Number(e.target.value); fdDraw(); } });
{ let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(plDraw, 150); }); }
document.addEventListener('toggle', (e) => { if (e.target.matches?.('.fd-more') && e.target.open) plDraw(); }, true);
