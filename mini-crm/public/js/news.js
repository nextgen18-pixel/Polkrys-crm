/* Newsy – informacje ze świata i z branży oraz o konkurencji, ułożone po dacie. Wrzucają je agenci (konektor) i ludzie.
   Tylko Polkrys CRM – w RTM CRM tej sekcji nie ma (decyzja użytkownika). Dane: news.js na serwerze CRM-u. */
const NW = { tab: '', chip: '', period: '', from: '', to: '', q: '', fresh: false, since: null, d: null, items: [], unread: 0, seq: 0 };
const nwHost = () => document.getElementById('nw');
async function refreshNews() { if (S.view === '__news') return; try { const n = (await api('/api/news/unread')).count || 0; if (n !== NW.unread) { NW.unread = n; nwBadge(); } } catch { /* brak sieci */ } }
function nwBadge() { const b = document.getElementById('news-bd'); if (b) { b.hidden = !NW.unread; b.textContent = NW.unread > 99 ? '99+' : NW.unread; } }
const nwShift = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nwPl = (n, a, b, c) => `${n} ${n === 1 ? a : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? b : c}`;
function nwDay(day) {
  const s = new Date(`${day}T12:00:00Z`).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC', ...(day.slice(0, 4) !== NW.d.today.slice(0, 4) ? { year: 'numeric' } : {}) });
  return day === NW.d.today ? `Dzisiaj, ${s}` : day === NW.d.yesterday ? `Wczoraj, ${s}` : s[0].toUpperCase() + s.slice(1);
}
async function renderNews(v) {
  Object.assign(NW, { since: null, items: [], d: null, fresh: false });
  v.innerHTML = `<div id="nw" class="fd nw">
    <div class="nw-top"><div class="fd-tabs seg wrap" role="tablist" data-nw-tabs></div><button type="button" class="btn" data-nw="add">Dodaj informację</button></div>
    <div class="nw-flt"><input type="search" placeholder="Szukaj w newsach" aria-label="Szukaj w newsach" value="${esc(NW.q)}" data-nw-q>
      <label class="nw-per"><select data-nw-per aria-label="Okres">${[['', 'Wszystkie dni'], ['0', 'Dzisiaj'], ['6', 'Ostatnie 7 dni'], ['29', 'Ostatnie 30 dni'], ['x', 'Wybrane dni']].map(([k, l]) => `<option value="${k}" ${NW.period === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <span class="nw-rng" data-nw-rng ${NW.period === 'x' ? '' : 'hidden'}><label>od <input type="date" value="${esc(NW.from)}" data-nw-d="from"></label><label>do <input type="date" value="${esc(NW.to)}" data-nw-d="to"></label></span></div>
    <div class="fd-cs" data-nw-chips></div><div data-nw-firms></div><div data-nw-list aria-live="polite"><p class="muted">Wczytuję…</p></div></div>`;
  await nwLoad();
}
function nwQuery(before) {
  const t = NW.d?.today || new Date().toLocaleDateString('sv-SE'); const p = new URLSearchParams(); const set = (k, x) => { if (x) p.set(k, x); };
  set('kind', NW.tab); set(NW.tab === 'comp' ? 'firm' : 'topic', NW.chip); set('q', NW.q); set('fresh', NW.fresh ? '1' : ''); if (NW.since !== null) p.set('since', NW.since); set('before', before);
  if (NW.period === 'x') { set('from', NW.from); set('to', NW.to); } else if (NW.period) set('from', nwShift(t, -Number(NW.period)));
  return `/api/news?${p}`;
}
async function nwLoad(more) {
  const seq = ++NW.seq; const last = more && NW.items.at(-1);
  try {
    const d = await api(nwQuery(last ? `${last.day}:${last.id}` : '')); if (seq !== NW.seq || !nwHost()) return;
    NW.d = d; if (NW.since === null) { NW.since = d.since; if (d.fresh) api('/api/news/seen', { method: 'POST', body: { id: d.top } }).catch(() => {}); } NW.unread = 0; nwBadge();
    NW.items = last ? [...NW.items, ...d.items] : d.items; nwPaint(); nwPics(seq);
  } catch (e) { if (seq === NW.seq && nwHost()) nwHost().querySelector('[data-nw-list]').innerHTML = `<p class="em-bad" role="alert">${esc(e.message)}</p><button type="button" class="btn" data-nw="retry">Spróbuj ponownie</button>`; }
}
function nwPaint() {
  const h = nwHost(); const d = NW.d; if (!h || !d) return;
  h.querySelector('[data-nw-tabs]').innerHTML = [['', 'Wszystko'], ...Object.entries(d.kinds).map(([k, x]) => [k, x.name])].map(([k, l]) => `<button type="button" role="tab" aria-selected="${NW.tab === k}" class="${NW.tab === k ? 'on' : ''}" data-nw-tab="${k}">${esc(l)}</button>`).join('');
  const chip = (k, l, n) => `<button type="button" class="fd-c ${NW.chip === k ? 'on' : ''}" aria-pressed="${NW.chip === k}" data-nw-chip="${esc(k)}">${esc(l)}${n ? ` <span class="muted">${n}</span>` : ''}</button>`;
  const cnt = (k) => d.topics.find((t) => t.kind === NW.tab && t.topic === k)?.n || 0;
  h.querySelector('[data-nw-chips]').innerHTML = (d.fresh || NW.fresh ? `<button type="button" class="fd-c nw-fr ${NW.fresh ? 'on' : ''}" aria-pressed="${NW.fresh}" data-nw="fresh">Tylko nowe <span>${d.fresh}</span></button>` : '')
    + (NW.tab === 'world' ? Object.entries(d.kinds.world.topics).map(([k, l]) => chip(k, l, cnt(k))).join('') : NW.tab === 'comp' ? (d.byFirm.some((f) => f.firm === NW.chip) || !NW.chip ? d.byFirm : [{ firm: NW.chip, n: 0 }, ...d.byFirm]).slice(0, 40).map((f) => chip(f.firm, f.firm, f.n)).join('') : '');
  const fb = h.querySelector('[data-nw-firms]'); const open = fb.querySelector('details')?.open;
  fb.innerHTML = NW.tab !== 'comp' ? '' : `<details class="card glass pad fd-more nw-firms" ${open ? 'open' : ''}><summary>Kogo sprawdza agent (firmy z listy: ${d.firms.length})</summary>
    ${d.canFirms ? `<form class="nw-sf" data-nw-sf><label class="field"><span>Kogo szukać w internecie, także spoza listy</span><textarea name="text" rows="2" maxlength="500">${esc(d.scope)}</textarea></label><button class="btn">Zapisz</button><p class="em-bad small" role="alert" data-nw-ferr hidden></p></form>` : `<p><b>Kogo szuka, także spoza listy:</b> ${esc(d.scope)}</p>`}
    <p class="muted small">Te firmy agent sprawdza za każdym razem po kolei:</p>
    ${d.firms.length ? `<ul class="nw-fl">${d.firms.map((f) => `<li><span><b>${esc(f.name)}</b>${f.www ? ` <a href="${esc(f.www)}" target="_blank" rel="noopener noreferrer">${esc(new URL(f.www).hostname.replace(/^www\./, ''))}</a>` : ''}</span>${d.canFirms ? `<button type="button" class="btn sm" data-nw-fdel="${f.id}" aria-label="Usuń z listy: ${esc(f.name)}">Usuń</button>` : ''}</li>`).join('')}</ul>` : `<p>${d.canFirms ? 'Lista jest pusta. Dodaj firmy, które agent ma sprawdzać.' : 'Lista jest pusta. Firmy dodaje administrator.'}</p>`}
    ${d.canFirms ? '<form class="nw-ff" data-nw-ff><input name="name" placeholder="Nazwa firmy" aria-label="Nazwa firmy" maxlength="120"><input name="www" placeholder="Strona www (niekoniecznie)" aria-label="Strona www" inputmode="url"><button class="btn">Dodaj firmę</button><p class="em-bad small" role="alert" data-nw-ferr hidden></p></form>' : ''}</details>`;
  const flt = NW.chip || NW.q || NW.period || NW.fresh; let day = '';
  h.querySelector('[data-nw-list]').innerHTML = !NW.items.length ? `<div class="card glass pad nw-empty"><b>${flt ? 'Nic nie pasuje do wybranych filtrów' : 'Nie ma jeszcze informacji'}</b><p class="muted">${flt ? 'Zmień okres, dział albo szukane słowo.' : 'Pojawią się tutaj, gdy agent wrzuci pierwsze. Możesz też dodać własną.'}</p>${flt ? '<button type="button" class="btn" data-nw="clear">Pokaż wszystkie</button>' : ''}</div>`
    : `${NW.items.map((x) => { const hd = x.day !== day ? `<h2 class="nw-day">${esc(nwDay(x.day))}</h2>` : ''; day = x.day; return hd + nwCard(x); }).join('')}
      <div class="nw-end">${d.more ? '<button type="button" class="btn" data-nw="more">Pokaż starsze</button>' : ''}<span class="muted small">${NW.items.length < d.total ? `${NW.items.length} z ${nwPl(d.total, 'informacji', 'informacji', 'informacji')}` : nwPl(d.total, 'informacja', 'informacje', 'informacji')}</span></div>`;
}
const nwPic = (x) => (/^\/api\//.test(x.img || '') ? `<a class="nw-pic" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer" tabindex="-1" aria-hidden="true"><img src="${esc(x.img)}" alt="" loading="lazy" decoding="async"></a>` : '');
// świeżo dodane informacje: miniatura dochodzi po kilku sekundach, bez przeładowania listy
async function nwPics(seq) {
  for (let i = 0; i < 8; i++) {
    const w = NW.items.filter((x) => x.img === 'czeka').slice(0, 100); if (!w.length) return;
    await new Promise((r) => { setTimeout(r, 3000); }); if (seq !== NW.seq || !nwHost()) return;
    let g; try { g = await api(`/api/news/img?ids=${w.map((x) => x.id).join(',')}`); } catch { return; } if (seq !== NW.seq || !nwHost()) return;
    for (const x of w) { x.img = g[x.id] || ''; const h = nwPic(x); const el = h && nwHost().querySelector(`[data-nw-id="${x.id}"]`); if (el && !el.querySelector('.nw-pic')) { el.querySelector('.nw-h').insertAdjacentHTML('afterend', h); el.classList.add('pic'); } }
  }
}
const nwNoPic = (img) => { const a = img.closest('.nw-pic'); if (a) { a.closest('.nw-i').classList.remove('pic'); a.remove(); } };
document.addEventListener('error', (e) => { if (e.target.matches?.('.nw-pic img')) nwNoPic(e.target); }, true);
document.addEventListener('load', (e) => { if (e.target.matches?.('.nw-pic img') && (e.target.naturalWidth < 100 || e.target.naturalHeight < 60)) nwNoPic(e.target); }, true); // ikonka zamiast zdjęcia
function nwCard(x) {
  const k = NW.d.kinds[x.kind]; const ttl = esc(x.title); const pic = nwPic(x);
  return `<article class="card glass pad nw-i ${x.fresh ? 'fresh' : ''} ${pic ? 'pic' : ''}" data-nw-id="${x.id}"><div class="nw-h"><p class="nw-m">${x.fresh ? '<span class="nw-new">Nowe</span>' : ''}${x.firm ? `<b>${esc(x.firm)}</b>` : ''}<span>${esc(NW.tab ? k.topics[x.topic] || '' : `${k.name}: ${k.topics[x.topic] || ''}`)}</span></p>
    <h3>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${ttl}</a>` : ttl}</h3></div>${pic}<div class="nw-x">${x.summary ? `<p class="nw-s">${esc(x.summary)}</p>` : ''}${x.impact ? `<p class="nw-w"><b>Co to znaczy dla nas:</b> ${esc(x.impact)}</p>` : ''}
    <div class="nw-b"><span class="muted small">${x.source ? `Źródło: ${esc(x.source)}. ` : ''}${x.agent ? 'Dodał agent' : `Dodano ręcznie: ${esc(x.author)}`}</span>${x.canDel ? `<button type="button" class="btn sm" data-nw-del="${x.id}" aria-label="Usuń: ${ttl}">Usuń</button>` : ''}</div></div></article>`;
}
function nwAdd() {
  const kinds = NW.d?.kinds; if (!kinds) return; const k0 = NW.tab || 'world'; const opts = (k) => Object.entries(kinds[k].topics).map(([a, l]) => `<option value="${a}">${esc(l)}</option>`).join('');
  const m = modal('Dodaj informację', `<label class="field"><span>Dział</span><select name="kind">${Object.entries(kinds).map(([k, x]) => `<option value="${k}" ${k === k0 ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label class="field"><span>Temat</span><select name="topic">${opts(k0)}</select></label><label class="field" data-f ${k0 === 'comp' ? '' : 'hidden'}><span>Firma</span><input name="firm" list="nw-fd" maxlength="120"><datalist id="nw-fd">${NW.d.firms.map((f) => `<option value="${esc(f.name)}">`).join('')}</datalist></label>
    <label class="field"><span>Tytuł</span><input name="title" maxlength="200"></label><label class="field"><span>Treść</span><textarea name="summary" rows="5" maxlength="2500"></textarea></label>
    <label class="field"><span>Adres strony (niekoniecznie)</span><input name="url" inputmode="url"></label><label class="field"><span>Data informacji</span><input type="date" name="day" value="${NW.d.today}" max="${NW.d.today}"></label>`, { submit: 'Dodaj',
    onSubmit: async (fd) => { const r = (await api('/api/news', { method: 'POST', body: { items: [Object.fromEntries(fd)] } })).results[0]; if (r.status === 'powtórka') throw new Error('Taka informacja już jest w newsach'); if (r.error) throw new Error(r.error); toast('Informacja dodana'); nwLoad(); } });
  m.form.elements.kind.addEventListener('change', (e) => { m.form.elements.topic.innerHTML = opts(e.target.value); m.form.querySelector('[data-f]').hidden = e.target.value !== 'comp'; });
}
document.addEventListener('click', async (e) => {
  if (!e.target.closest?.('#nw')) return; const t = (s) => e.target.closest(s); let b;
  if ((b = t('[data-nw-tab]'))) { NW.tab = b.dataset.nwTab; NW.chip = ''; return nwLoad(); }
  if ((b = t('[data-nw-chip]'))) { NW.chip = NW.chip === b.dataset.nwChip ? '' : b.dataset.nwChip; return nwLoad(); }
  if ((b = t('[data-nw-del]'))) { if (await confirmDialog('Informacja zniknie u wszystkich, a agent nie doda jej ponownie.')) { try { await api(`/api/news/${b.dataset.nwDel}`, { method: 'DELETE' }); toast('Informacja usunięta'); nwLoad(); } catch (x) { toast(x.message, true); } } return; }
  if ((b = t('[data-nw-fdel]'))) { try { NW.d.firms = (await api(`/api/news/firms/${b.dataset.nwFdel}`, { method: 'DELETE' })).firms; nwPaint(); } catch (x) { toast(x.message, true); } return; }
  const a = t('[data-nw]')?.dataset.nw; if (!a) return;
  if (a === 'add') nwAdd(); else if (a === 'more') { t('[data-nw]').disabled = true; nwLoad(true); } else if (a === 'retry') nwLoad(); else if (a === 'fresh') { NW.fresh = !NW.fresh; nwLoad(); }
  else if (a === 'clear') { Object.assign(NW, { chip: '', q: '', period: '', from: '', to: '', fresh: false }); const tab = NW.tab; const s = NW.since; await renderNews(document.getElementById('view')); NW.tab = tab; NW.since = s; nwLoad(); }
});
let nwT; document.addEventListener('input', (e) => { if (!e.target.matches?.('[data-nw-q]')) return; NW.q = e.target.value.trim(); clearTimeout(nwT); nwT = setTimeout(() => nwLoad(), 300); });
document.addEventListener('change', (e) => {
  if (e.target.matches?.('[data-nw-per]')) { NW.period = e.target.value; nwHost().querySelector('[data-nw-rng]').hidden = NW.period !== 'x'; nwLoad(); }
  else if (e.target.matches?.('[data-nw-d]')) { NW[e.target.dataset.nwD] = e.target.value; nwLoad(); }
});
document.addEventListener('submit', async (e) => {
  if (e.target.matches?.('[data-nw-sf]')) {
    e.preventDefault(); const er = e.target.querySelector('[data-nw-ferr]');
    try { NW.d.scope = (await api('/api/news/scope', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) })).scope; nwPaint(); toast('Zapisano. Agent weźmie to pod uwagę przy następnym szukaniu.'); } catch (x) { er.textContent = x.message; er.hidden = false; } return;
  }
  if (!e.target.matches?.('[data-nw-ff]')) return; e.preventDefault(); const f = e.target; const er = f.querySelector('[data-nw-ferr]');
  try { NW.d.firms = (await api('/api/news/firms', { method: 'POST', body: Object.fromEntries(new FormData(f)) })).firms; nwPaint(); nwHost().querySelector('[data-nw-ff] [name=name]').focus(); } catch (x) { er.textContent = x.message; er.hidden = false; }
});
