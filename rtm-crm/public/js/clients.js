'use strict';
/* RTM CRM – klienci, potencjalni klienci, listy klientów (np. Niemcy) */

const OVERDUE_OPTS = [
  ['overdue', 'Zadania / terminy po terminie'], ['open', 'Otwarte zadania (dowolny termin)'], ['meetnonote', 'Spotkania, które minęły bez notatki'],
  ['remnoaction', 'Przypomnienia bez reakcji'], ['complaints', 'Otwarte reklamacje'], ['complaintsod', 'Reklamacje po terminie'], ['nocontact', 'Brak kontaktu od X dni'],
];
/** domyślnie (ustawienie konta) Klienci i Potencjalni klienci pokazują tylko moich klientów – „wszyscy” wybiera się w filtrze Opiekun */
const mineByDefault = (secId) => S.me?.mineFirst && ['clients', 'leads'].includes(S.cfg?.sections?.find((s) => s.id === secId)?.type);
const filtersFor = (secId) => (S.filters[secId] ||= { cat: '', color: '', group: '', region: '', voivodeship: '', city: '', country: '', owner: mineByDefault(secId) ? String(S.me.id) : '', bok: '', status: '', overdue: [], days: 30 });
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');

function baseClients(sec) {
  if (sec.manual) { const m = new Set(S.members?.[sec.id] || []); return S.clients.filter((c) => m.has(c.id)); }
  let list = S.clients.filter((c) => (sec.type === 'leads' ? c.stage === 'lead' : c.stage !== 'lead'));
  if (sec.type === 'clients' || sec.type === 'clientlist') {
    // wspólna jest tylko lista Klienci: klienci z dowolnej listy (Potencjalni, Klienci od Kasi…) nie pokazują się tu, dopóki ich nie przeniesiesz
    const moved = new Set(Object.values(S.members || {}).flat());
    if (moved.size) list = list.filter((c) => !moved.has(c.id));
  }
  if (sec.type === 'clientlist' && sec.filter) {
    const f = sec.filter;
    list = list.filter((c) => (!f.country || c.country === f.country) && (!f.voivodeship || c.voivodeship === f.voivodeship) && (!f.region || c.region === f.region)
      && (!f.city || fold(c.city) === fold(f.city)) && (!f.group || c.group === f.group)
      && (!f.owner || c.ownerId === Number(f.owner)) && (!f.bok || c.bokId === Number(f.bok)));
  }
  return list;
}
/* ---------- Kategorie asortymentu (podkategorie w zakładkach klientów) ---------- */
const catName = (k) => (S.cfg.categories || []).find((c) => c.key === k)?.name || '';
async function saveCategories(list) { const r = await api('/api/categories', { method: 'PUT', body: { categories: list } }); S.cfg.categories = r.categories; return r.categories; }
async function addCategory(name) {
  if (!name) return '';
  const cats = S.cfg.categories || [];
  const hit = cats.find((c) => c.name.toLowerCase() === name.toLowerCase()); if (hit) return hit.key;
  const key = `k${Date.now().toString(36)}`;
  await saveCategories([...cats, { key, name, icon: '' }]);
  return key;
}
function categoriesDialog() {
  let list = (S.cfg.categories || []).map((c) => ({ ...c }));
  const draw = (m) => {
    m.querySelector('[data-catlist]').innerHTML = list.map((c, i) => `<div class="cat-row"><input data-ci="${i}" data-k="icon" value="${esc(c.icon)}" maxlength="4" placeholder="🍕" class="cat-ic" aria-label="Ikona">
      <input data-ci="${i}" data-k="name" value="${esc(c.name)}" maxlength="40" aria-label="Nazwa"><button type="button" class="icon-btn" data-cmv="${i}" data-d="-1" ${i ? '' : 'disabled'}>▲</button><button type="button" class="icon-btn" data-cmv="${i}" data-d="1" ${i < list.length - 1 ? '' : 'disabled'}>▼</button><button type="button" class="icon-btn del" data-cdel="${i}" title="Usuń kategorię (klienci przejdą do „bez kategorii”)">✕</button></div>`).join('') || '<p class="m">Brak kategorii.</p>';
  };
  const m = modal('🏷 Kategorie asortymentu', `<p class="m small">Kategorie są wspólne dla wszystkich zakładek z klientami. Usunięcie kategorii nie usuwa klientów – trafią do „bez kategorii”.</p><div data-catlist></div>
    <button type="button" class="btn sm mt" data-cadd>＋ Dodaj kategorię</button>`, {
    submit: 'Zapisz',
    onSubmit: async () => { await saveCategories(list.filter((c) => c.name.trim())); await loadClients(true); renderView(); toast('Zapisano kategorie'); },
  });
  const box = m.form; draw(box);
  box.addEventListener('input', (e) => { const i = e.target.dataset.ci; if (i !== undefined) list[Number(i)][e.target.dataset.k] = e.target.value; });
  box.addEventListener('click', (e) => {
    const mv = e.target.closest('[data-cmv]'); const del = e.target.closest('[data-cdel]');
    if (mv) { list = moveIn(list, Number(mv.dataset.cmv), Number(mv.dataset.d)); draw(box); }
    if (del) { list.splice(Number(del.dataset.cdel), 1); draw(box); }
    if (e.target.closest('[data-cadd]')) { list.push({ key: `k${Date.now().toString(36)}`, name: '', icon: '' }); draw(box); box.querySelector('[data-catlist] .cat-row:last-child input[data-k=name]')?.focus(); }
  });
}
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-cat]'); if (!t || !e.target.closest('#view')) return;
  const sec = sectionById(S.view); if (!sec) return;
  filtersFor(sec.id).cat = t.dataset.cat; renderView();
});
document.addEventListener('change', (e) => { if (e.target.matches?.('.modal select[name=v]')) { const n = e.target.form?.querySelector('[data-newcat]'); if (n) n.hidden = e.target.value !== '__new'; } });
/** Konto wspólne + jego osoby (np. BOK: Justyna, Paulina, Daria) */
const teamIds = (v) => { const id = Number(String(v).slice(5)); return [id, ...S.cfg.users.filter((u) => u.parentId === id).map((u) => u.id)]; };
function clientsForSection(sec) {
  const f = filtersFor(sec.id);
  const q = fold(S.q);
  const t = Date.now();
  let list = baseClients(sec).filter((c) => {
    if (f.cat && (f.cat === '__none' ? c.category : c.category !== f.cat)) return false;
    if (f.color && (f.color === 'none' ? c.color : c.color !== f.color)) return false;
    if (f.group && c.group !== f.group) return false;
    if (f.region && (f.region === '__none' ? c.region : c.region !== f.region)) return false;
    if (f.voivodeship && c.voivodeship !== f.voivodeship) return false;
    if (f.city && !fold(c.city).includes(fold(f.city))) return false;
    if (f.country && c.country !== f.country) return false;
    if (f.owner && c.ownerId !== Number(f.owner)) return false;
    if (f.bok && (f.bok === 'none' ? c.bokId : String(f.bok).startsWith('team:') ? !teamIds(f.bok).includes(c.bokId) : c.bokId !== Number(f.bok))) return false;
    if (f.status && c.status !== f.status) return false;
    if (f.overdue.length) {
      const hit = f.overdue.some((k) => (k === 'overdue' && c.overdue > 0) || (k === 'open' && c.tasksTotal - c.tasksDone > 0)
        || (k === 'meetnonote' && c.meetNoNote > 0) || (k === 'remnoaction' && c.remNoAction > 0) || (k === 'complaints' && c.openComplaints > 0) || (k === 'complaintsod' && c.overdueComplaints > 0)
        || (k === 'nocontact' && (!c.lastContact || t - c.lastContact > (f.days || 30) * 864e5)));
      if (!hit) return false;
    }
    if (q) {
      const hay = fold([c.name, c.company, c.city, c.region, c.voivodeship, c.country, c.nip, c.email, c.phone, c.status, userName(c.ownerId), userName(c.bokId), ...Object.values(c.custom || {})].join(' '));
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  const { key, dir } = S.sort;
  const val = (c) => ({
    name: fold(c.name), city: fold(c.city), region: fold(c.region) || 'zzz', voivodeship: fold(c.voivodeship), country: c.country, group: groupOf(c.group)?.name || 'zzz',
    overdue: -(c.overdue * 10 + (c.overdueComplaints || 0) * 10 + c.openComplaints + (c.meetNoNote ? 1 : 0)), next: c.next?.at || 9e15, owner: fold(userName(c.ownerId)), bok: fold(userName(c.bokId)),
    tasks: -(c.tasksTotal - c.tasksDone), lastnote: -(c.lastNote?.at || 0),
  }[key] ?? fold(c.custom?.[key] ?? ''));
  list.sort((a, b) => (val(a) > val(b) ? dir : val(a) < val(b) ? -dir : 0));
  return list;
}

/* ---------- Regiony kontrahentów (REGION A, B…) ---------- */
const areaOf = (n) => (S.cfg.areas || []).find((a) => a.name === n);
const areaNames = (list) => [...new Set([...(S.cfg.areas || []).map((a) => a.name), ...(list || []).map((c) => c.region)].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl', { numeric: true }));
const areaTag = (n) => (n ? `<span class="area-tag" style="--ac:${areaOf(n)?.color || '#7A8699'}">${esc(n)}</span>` : '');
const areaOpts = (cur, none = '— brak —') => `<option value="">${none}</option>${areaNames([{ region: cur }]).map((x) => `<option value="${esc(x)}" ${cur === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}`;

function visibleColumns() {
  const b = (S.cfg.builtinColumns || []).filter((c) => !c.hidden);
  const custom = (S.cfg.columns || []).filter((c) => c.inTable !== false).map((c) => ({ ...c, custom: true }));
  return [...b, ...custom];
}

/* ---------------- Widok ---------------- */
async function renderClients(v, sec) {
  await loadClients();
  const f = filtersFor(sec.id);
  const edit = canEditSection(sec.id);
  const base = baseClients(sec);
  const cities = [...new Set(base.map((c) => c.city).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl'));
  const countries = [...new Set(base.map((c) => c.country).filter(Boolean))];
  // Niemcy / Austria: zamiast województw – landy (z liczbą klientów)
  const regCc = sec.filter?.country || f.country || '';
  const regForeign = regCc && regCc !== 'PL';
  const regBase = regForeign ? base.filter((c) => c.country === regCc) : base;
  const regN = (x) => regBase.filter((c) => c.voivodeship === x).length;
  const voivs = regForeign
    ? [...new Set([...(S.cfg.lands?.[regCc] || []).map((x) => x[0]).filter((x) => regN(x)), ...regBase.map((c) => c.voivodeship).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'de'))
    : [...new Set([...S.cfg.voivodeships, ...base.map((c) => c.voivodeship).filter(Boolean)])];
  const statuses = [...new Set([...S.cfg.statuses, ...base.map((c) => c.status).filter(Boolean)])];
  const sel = (name, label, opts, val) => `<label class="chip-sel ${val ? 'on' : ''}"><span>${label}</span><select data-flt="${name}">${opts}</select></label>`;
  const odCount = (k) => base.filter((c) => (k === 'overdue' && c.overdue > 0) || (k === 'open' && c.tasksTotal - c.tasksDone > 0) || (k === 'meetnonote' && c.meetNoNote > 0)
    || (k === 'remnoaction' && c.remNoAction > 0) || (k === 'complaints' && c.openComplaints > 0) || (k === 'complaintsod' && c.overdueComplaints > 0) || (k === 'nocontact' && (!c.lastContact || Date.now() - c.lastContact > (f.days || 30) * 864e5))).length;
  const cats = S.cfg.categories || [];
  const catN = (k) => base.filter((c) => (k === '__none' ? !c.category : c.category === k)).length;
  const canCat = edit || S.me.isAdmin;
  v.innerHTML = `
    ${cats.length || canCat ? `<div class="cat-bar" role="tablist" aria-label="Kategorie asortymentu">
      <button class="cat-t ${!f.cat ? 'on' : ''}" data-cat="">Wszystkie <small>${base.length}</small></button>
      ${cats.map((c) => `<button class="cat-t ${f.cat === c.key ? 'on' : ''}" data-cat="${esc(c.key)}" title="Pokaż klientów z tej kategorii. Aby przenieść klientów: zaznacz ich i kliknij „🏷 Kategoria” w pasku na dole.">${c.icon ? esc(c.icon) + ' ' : ''}${esc(c.name)} <small>${catN(c.key)}</small></button>`).join('')}
      ${cats.length ? `<button class="cat-t none ${f.cat === '__none' ? 'on' : ''}" data-cat="__none">bez kategorii <small>${catN('__none')}</small></button>` : ''}
      ${canCat ? `<button class="cat-add" data-act2="cat-new" title="Nowa kategoria asortymentu">＋ Kategoria</button>${cats.length ? '<button class="cat-add" data-act2="cat-edit" title="Zmień nazwy, kolejność, usuń">✎</button>' : ''}` : ''}
    </div>` : ''}
    <div class="toolbar">
      ${sel('group', 'Grupa', `<option value="">wszystkie</option>${S.cfg.groups.map((g) => `<option value="${esc(g.key)}" ${f.group === g.key ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}`, f.group)}
      ${areaNames(base).length ? sel('region', 'Region', `<option value="">wszystkie</option>${areaNames(base).map((x) => `<option value="${esc(x)}" ${f.region === x ? 'selected' : ''}>${esc(x)} · ${base.filter((c) => c.region === x).length}</option>`).join('')}<option value="__none" ${f.region === '__none' ? 'selected' : ''}>— bez regionu · ${base.filter((c) => !c.region).length}</option>`, f.region) : ''}
      ${sel('voivodeship', regForeign ? regionLabel(regCc) : 'Województwo / land', `<option value="">wszystkie</option>${voivs.map((x) => `<option value="${esc(x)}" ${f.voivodeship === x ? 'selected' : ''}>${esc(regForeign ? `${landName(regCc, x)} · ${regN(x)}` : x)}</option>`).join('')}`, f.voivodeship)}
      <label class="chip-sel ${f.city ? 'on' : ''}"><span>Miasto</span><input data-flt="city" list="dl-cities" value="${esc(f.city)}" placeholder="wszystkie"><datalist id="dl-cities">${cities.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
      ${sec.filter?.country ? '' : sel('country', 'Kraj', `<option value="">wszystkie</option>${countries.map((x) => `<option value="${esc(x)}" ${f.country === x ? 'selected' : ''}>${esc(countryOf(x)?.[1] || x)}</option>`).join('')}`, f.country)}
      ${sel('owner', 'Opiekun', userOpts(f.owner, (u) => u.role !== 'bok', 'wszyscy'), f.owner)}
      ${sel('bok', 'Opiekun BOK', `<option value="">wszyscy</option><option value="none" ${f.bok === 'none' ? 'selected' : ''}>— bez opiekuna BOK —</option>` + S.cfg.users.filter((u) => S.cfg.users.some((m) => m.parentId === u.id)).map((u) => `<option value="team:${u.id}" ${f.bok === `team:${u.id}` ? 'selected' : ''}>👥 ${esc(u.name)} – cały zespół</option>`).join('')
        + S.cfg.users.filter((u) => u.role === 'bok' || u.role === 'admin').map((u) => `<option value="${u.id}" ${Number(f.bok) === u.id ? 'selected' : ''}>${u.parentId ? '&nbsp;&nbsp;' : ''}${esc(u.name)}</option>`).join(''), f.bok)}
      ${sel('status', 'Status', `<option value="">wszystkie</option>${statuses.map((x) => `<option ${f.status === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}`, f.status)}
      ${sel('color', 'Kolor', `<option value="">wszystkie</option>${COLORS.map((k) => `<option value="${k}" ${f.color === k ? 'selected' : ''}>${esc(S.cfg.clientLegend[k])} (${base.filter((c) => c.color === k).length})</option>`).join('')}<option value="none" ${f.color === 'none' ? 'selected' : ''}>bez koloru</option>`, f.color)}
      <div class="dd-wrap">
        <button class="chip-sel warn ${f.overdue.length ? 'on' : ''}" data-act2="od-toggle">⚠ Niewykonane${f.overdue.length ? ` (${f.overdue.length})` : ''} ▾</button>
        <div class="dd glass" id="od-dd">
          <div class="dd-h">Pokaż klientów, którzy mają…</div>
          ${OVERDUE_OPTS.map(([k, l]) => `<label class="dd-row"><input type="checkbox" data-od="${k}" ${f.overdue.includes(k) ? 'checked' : ''}>
            <span>${k === 'nocontact' ? `Brak kontaktu od <input type="number" min="1" max="999" data-od-days value="${f.days || 30}" class="mini-num"> dni` : esc(l)}</span><b>${odCount(k)}</b></label>`).join('')}
          <div class="dd-f"><button class="btn ghost sm" data-act2="od-clear">Wyczyść</button><button class="btn ghost sm" data-act2="sort-od">Sortuj: najwięcej zaległych</button></div>
        </div>
      </div>
      ${Object.entries(f).some(([k, val]) => (Array.isArray(val) ? val.length : val && k !== 'days' && k !== 'cat')) ? '<button class="btn ghost sm" data-act2="flt-clear">✕ Wyczyść filtry</button>' : ''}
      <span class="spacer"></span>
      <button class="btn sm" data-act2="save-view" title="Zapisz obecne filtry jako nową sekcję w menu">☆ Zapisz jako sekcję</button>
      ${S.cfg.features.export ? '<button class="btn sm" data-act2="excel">⇩ Excel</button>' : ''}
      ${sec.manual && (edit || sec.own) ? `<button class="btn" data-act2="list-add">＋ Dodaj istniejących</button>${S.cfg.sections.some((x) => x.type === 'clients' && x.level === 'full') ? '<button class="btn pri" data-act2="new-client">＋ Nowy klient</button>' : ''}` : ''}
      ${edit && !sec.manual ? `<button class="btn pri" data-act2="new-client">＋ ${sec.type === 'leads' ? 'Potencjalny klient' : 'Klient'}</button>` : ''}
    </div>
    <div id="client-list"></div>
    <div class="list-foot" id="list-foot"></div>
    ${(edit && !sec.manual) || (sec.manual && (edit || sec.own) && S.cfg.sections.some((x) => x.type === 'clients' && x.level === 'full'))
      ? `<button class="fab" data-act2="new-client" aria-label="Dodaj ${sec.type === 'leads' ? 'potencjalnego klienta' : 'klienta'}" title="Dodaj ${sec.type === 'leads' ? 'potencjalnego klienta' : 'klienta'}">＋</button>` : ''}`;
  renderClientRowsOnly();
}

function renderClientRowsOnly() {
  const sec = sectionById(S.view);
  const host = document.getElementById('client-list');
  if (!sec || !host) return;
  const list = clientsForSection(sec);
  const cols = visibleColumns();
  const sortMark = (k) => (S.sort.key === k ? (S.sort.dir > 0 ? ' ▴' : ' ▾') : '');
  const empty = sec.manual && !baseClients(sec).length
    ? `<div class="empty card glass">📋 Ta lista jest pusta.<br>Kliknij <b>„＋ Nowy klient”</b>, <b>„＋ Dodaj istniejących”</b> albo w sekcji Klienci zaznacz klientów i wybierz <b>„📋 Przenieś na listę”</b>. Klienci z tej listy nie pokazują się w sekcji Klienci.</div>`
    : `<div class="empty card glass">${S.clients.length ? 'Brak klientów spełniających filtry.' : 'Brak klientów – dodaj pierwszego przyciskiem „＋ Klient”.'}</div>`;
  if (isMobile()) {
    host.innerHTML = list.length ? `<div class="cards">${list.map((c) => cardHtml(c)).join('')}</div>` : empty;
  } else {
    host.innerHTML = list.length ? `<div class="card glass tbl-wrap"><table class="t">
      <thead><tr><th class="w-sel"><input type="checkbox" data-selall title="Zaznacz wszystkich widocznych" ${list.length && list.every((c) => S.selected.has(c.id)) ? 'checked' : ''}></th><th class="w-ch"></th><th data-sort="name">Klient${sortMark('name')}</th>
        ${cols.map((c) => `<th data-sort="${esc(c.key)}" class="${c.key === 'overdue' ? 'th-red' : c.key === 'bok' ? 'th-bok' : ''}">${esc(c.name)}${sortMark(c.key)}</th>`).join('')}
      </tr></thead><tbody>${list.map((c) => rowHtml(c, cols)).join('')}</tbody></table></div>` : empty;
  }
  const foot = document.getElementById('list-foot');
  if (foot) {
    // filtr „Opiekun” ustawiony na mnie → podpowiedź, ilu pasujących klientów mają inni opiekunowie
    const f = filtersFor(sec.id); let more = 0;
    if (f.owner && Number(f.owner) === S.me.id) { const keep = f.owner; f.owner = ''; more = clientsForSection(sec).length - list.length; f.owner = keep; }
    foot.innerHTML = `Pokazano ${list.length} z ${baseClients(sec).length}${S.q ? ` · wyszukiwanie: „${esc(S.q)}”` : ''}${f.owner && Number(f.owner) === S.me.id ? ` · <b>tylko moi klienci</b>${more > 0 ? ` – u innych opiekunów jest jeszcze ${more}` : ''} <button class="link" data-act2="owner-all">pokaż wszystkich</button>` : ''}`;
  }
  list.filter((c) => S.expanded.has(c.id)).forEach((c) => renderDetailInto(c.id));
  renderBulkBar();
}
/* ---------------- Kolory klientów: moje oznaczenia z legendą (wspólną z wyszukiwarką kontaktów) ---------------- */
const clrDot = (c) => `<button type="button" class="clr ${c.color ? `c-${c.color}` : ''}" data-clr="${c.id}" title="${esc(c.color ? S.cfg.clientLegend[c.color] : 'Oznacz kolorem')}" aria-label="Kolor: ${esc(c.color ? S.cfg.clientLegend[c.color] : 'brak')}"></button>`;
async function setClientColor(ids, color) {
  const r = await api('/api/clients/colors', { method: 'POST', body: { ids, color } }); const has = new Set(ids);
  (S.clients || []).forEach((c) => { if (has.has(c.id)) c.color = color; }); ids.forEach((id) => { const d = S.detail.get(id); if (d) d.color = color; }); return r;
}
async function saveClientLegend(l) { // jedna legenda: tu i w wyszukiwarce kontaktów
  S.cfg.clientLegend = await api('/api/clients/colors/legend', { method: 'PUT', body: l });
  if (document.documentElement.classList.contains('has-finder')) await fdCall('setup', { legend: S.cfg.clientLegend }).catch(() => {});
}
function clientColorDialog(ids) {
  const one = ids.length === 1 && S.clients.find((c) => c.id === ids[0]); const L = S.cfg.clientLegend;
  modal('Oznacz kolorem', `<p class="m">${one ? esc(one.name) : `Zaznaczeni klienci: ${ids.length}`}. Kolory widzisz tylko Ty.</p><div class="fd-cp">${['', ...COLORS].map((k) => `<label><input type="radio" name="color" value="${k}" ${k === ((one && one.color) || '') ? 'checked' : ''}><i class="fd-dot ${k ? `c-${k}` : ''}"></i>${k ? esc(L[k]) : 'bez koloru'}</label>`).join('')}</div>
    <details><summary>Zmień legendę</summary>${COLORS.map((k) => `<label class="fd-lr"><i class="fd-dot c-${k}"></i><input type="text" name="${k}" value="${esc(L[k])}" maxlength="40" aria-label="Znaczenie koloru"></label>`).join('')}<p class="m small">Ta sama legenda działa w wyszukiwarce kontaktów.</p></details>`,
  { onSubmit: async (fd) => { const l = Object.fromEntries(COLORS.map((k) => [k, String(fd.get(k) ?? L[k]).trim()])); if (COLORS.some((k) => l[k] !== L[k])) await saveClientLegend(l); const k = fd.get('color') || ''; await setClientColor(ids, k); S.selected.clear(); renderView(); toast(k ? `Oznaczono: ${S.cfg.clientLegend[k] || 'kolor'}` : 'Bez koloru'); } });
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-clr]'); if (!b) return; e.preventDefault(); e.stopPropagation(); clientColorDialog([Number(b.dataset.clr)]); }, true);
/* ---------------- Zaznaczanie wielu klientów ---------------- */
S.selected = new Set();
function renderBulkBar() {
  let bar = document.getElementById('bulk-bar');
  const n = [...S.selected].filter((id) => S.clients.some((c) => c.id === id)).length;
  if (!n || !document.getElementById('client-list')) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'bulk-bar'; bar.className = 'bulk-bar glass-strong'; document.body.appendChild(bar); }
  const f = S.cfg.features;
  bar.innerHTML = `<b>Zaznaczono: ${n}</b>
    ${f.changeOwner ? '<button class="btn sm" data-bulk="owner">👤 Opiekun</button><button class="btn sm" data-bulk="region" title="Przypisz opiekuna według województwa">🗺 Wg województwa</button><button class="btn sm" data-bulk="bok">🎧 Opiekun BOK</button>' : ''}
    <button class="btn sm" data-bulk="area" title="Zmień region zaznaczonych klientów (np. REGION A)">▦ Region</button><button class="btn sm" data-bulk="category" title="Przenieś zaznaczonych do kategorii asortymentu">🏷 Kategoria</button><button class="btn sm" data-bulk="color" title="Twoje własne oznaczenie, inni go nie widzą">Kolor</button><button class="btn sm" data-bulk="group">⚑ Grupa</button><button class="btn sm" data-bulk="status">Status</button><button class="btn sm" data-bulk="stage">⇄ Przenieś</button>
    ${S.cfg.sections.some((x) => x.manual && (x.own || x.level === 'full')) ? '<button class="btn sm" data-bulk="tolist">📋 Przenieś na listę</button>' : ''}
    ${sectionById(S.view)?.manual ? '<button class="btn sm" data-bulk="fromlist">⇄ Przenieś do Klientów</button>' : ''}
    ${S.cfg.sections.some((x) => x.type === 'routes' && x.level === 'full') ? '<button class="btn sm" data-bulk="route">🚗 Dodaj do trasy</button>' : ''}
    ${f.deleteClients ? '<button class="btn sm danger" data-bulk="delete">🗑 Usuń</button>' : ''}
    <span class="spacer"></span><button class="btn ghost sm" data-bulk="clear">✕ Odznacz</button>`;
}
async function bulkAction(act) {
  const ids = [...S.selected].filter((id) => S.clients.some((c) => c.id === id));
  if (act === 'clear') { S.selected.clear(); return renderClientRowsOnly(); }
  if (act === 'route') return addToRouteDialog(ids);
  if (act === 'color') return clientColorDialog(ids);
  if (act === 'category') {
    const cats = S.cfg.categories || [];
    return modal(`Kategoria – ${ids.length} klientów`, `<label class="field"><span>Przenieś do kategorii</span><select name="v">${cats.map((c) => `<option value="${esc(c.key)}">${esc((c.icon ? c.icon + ' ' : '') + c.name)}</option>`).join('')}<option value="">— bez kategorii —</option><option value="__new">＋ nowa kategoria…</option></select></label>
      <label class="field" data-newcat ${cats.length ? 'hidden' : ''}><span>Nazwa nowej kategorii</span><input name="n" maxlength="40" placeholder="np. Pizzerie"></label>`, {
      submit: 'Przenieś',
      onSubmit: async (fd) => {
        let key = cats.length ? fd.get('v') : '__new';
        if (key === '__new') { key = await addCategory(String(fd.get('n') || '').trim()); if (!key) throw new Error('Wpisz nazwę kategorii'); }
        const r = await api('/api/clients/bulk', { method: 'POST', body: { ids, action: 'category', value: key } });
        S.selected.clear(); S.detail.clear(); await loadClients(true); renderView();
        toast(`Przeniesiono do „${key ? catName(key) : 'bez kategorii'}”: ${r.done}`);
      },
    });
  }
  if (act === 'region') { try { return await regionAssignDialog({ ids }); } catch (er) { return toast(er.message, true); } }
  if (act === 'fromlist') {
    const sec = sectionById(S.view);
    await api(`/api/sections/${sec.id}/members`, { method: 'POST', body: { ids, remove: true } });
    S.selected.clear(); await loadClients(true); toast(`Przeniesiono do Klientów: ${ids.length}`); return renderView();
  }
  if (act === 'tolist') {
    const lists = S.cfg.sections.filter((x) => x.manual && (x.own || x.level === 'full'));
    return modal(`Do listy – ${ids.length} klientów`, `<label class="field"><span>Lista</span><select name="l">${lists.map((x) => `<option value="${esc(x.id)}">${esc(x.icon || '')} ${esc(x.name)}</option>`).join('')}</select></label>
      <p class="m small">Klienci przejdą na wybraną listę i znikną z listy „Klienci”. Z powrotem przeniesiesz ich przyciskiem „⇄ Przenieś do Klientów”. Żadne dane nie są usuwane.</p>`, {
      submit: 'Przenieś',
      onSubmit: async (fd) => { const r = await api(`/api/sections/${fd.get('l')}/members`, { method: 'POST', body: { ids } }); S.selected.clear(); await loadClients(true); renderView(); toast(`Dodano do listy: ${r.changed}`); },
    });
  }
  const run = async (action, value) => {
    const r = await api('/api/clients/bulk', { method: 'POST', body: { ids, action, value } });
    toast(`Zmieniono: ${r.done}${r.denied ? ` · bez uprawnień: ${r.denied}` : ''}`, !!r.denied && !r.done);
    if (action === 'delete') S.selected.clear();
    S.detail.clear(); await loadClients(true); renderView();
  };
  if (act === 'delete') {
    if (!(await confirmDialog(`Usunąć ${ids.length} zaznaczonych klientów razem z notatkami, zadaniami, terminami i załącznikami? Tego nie da się cofnąć.`, `Usuń ${ids.length}`))) return;
    return run('delete').catch((er) => toast(er.message, true));
  }
  const opts = {
    owner: ['Opiekun', `<select name="v" required>${userOpts('', () => true, '— wybierz —')}</select>`],
    bok: ['Opiekun BOK', `<select name="v">${userOpts('', (u) => u.role === 'bok' || u.role === 'admin', '— brak (usuń opiekuna BOK) —')}</select>`],
    area: ['Region', `<select name="v">${areaOpts('', '— bez regionu —')}</select><small class="m">Klienci przejdą też do osoby, która prowadzi ten region (jeśli jest ustawiona).</small>`],
    group: ['Grupa', `<select name="v"><option value="">— brak grupy —</option>${S.cfg.groups.map((g) => `<option value="${esc(g.key)}">${esc(g.name)}</option>`).join('')}</select>`],
    status: ['Status', `<select name="v"><option value="">— brak —</option>${S.cfg.statuses.map((x) => `<option>${esc(x)}</option>`).join('')}</select>`],
    stage: ['Przenieś do', '<select name="v"><option value="client">Klienci</option><option value="lead">Potencjalni klienci</option></select>'],
  }[act];
  if (!opts) return;
  modal(`${opts[0]} – ${ids.length} klientów`, `<label class="field"><span>${opts[0]}</span>${opts[1]}</label>`, { submit: 'Zmień', onSubmit: (fd) => run(act, fd.get('v')) });
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-bulk]'); if (b) bulkAction(b.dataset.bulk); });
document.addEventListener('change', (e) => {
  const sel = e.target.closest('[data-sel]');
  if (sel) { const id = Number(sel.dataset.sel); sel.checked ? S.selected.add(id) : S.selected.delete(id); sel.closest('tr,.ccard')?.classList.toggle('sel', sel.checked); renderBulkBar(); return; }
  if (e.target.closest('[data-selall]')) {
    const sec = sectionById(S.view); const list = sec ? clientsForSection(sec) : [];
    list.forEach((c) => (e.target.checked ? S.selected.add(c.id) : S.selected.delete(c.id)));
    renderClientRowsOnly();
  }
});

function cellHtml(c, col) {
  switch (col.key) {
    case 'group': { const g = groupOf(c.group); return g ? `${flag(c.group)} ${esc(g.name)}` : '<span class="m">–</span>'; }
    case 'city': return esc(c.city) || '<span class="m">–</span>';
    case 'region': return areaTag(c.region) || '<span class="m">–</span>';
    case 'voivodeship': return esc(c.voivodeship) || '<span class="m">–</span>';
    case 'country': return ctry(c.country);
    case 'owner': return c.ownerId ? `${avatar(c.ownerId)} <span class="m">${esc(userName(c.ownerId).split(' ')[0])}</span>` : '–';
    case 'bok': return c.bokId ? `${avatar(c.bokId)} <span class="m">${esc(userName(c.bokId))}</span>` : '<span class="m">–</span>';
    case 'overdue': {
      const parts = [];
      if (c.overdue) parts.push(`<span class="pill red">⚠ ${c.overdue}</span>`);
      if (c.overdueComplaints) parts.push('<span class="pill red" title="Termin rozwiązania reklamacji minął">⚠ reklamacja</span>');
      else if (c.openComplaints) parts.push(`<span class="pill grey" title="Otwarta reklamacja – w terminie">⚑ reklamacja${c.nextComplaintDue ? ' do ' + esc(fmtDate(c.nextComplaintDue).slice(0, 5)) : ''}</span>`);
      if (c.meetNoNote) parts.push('<span class="pill orange">spotkanie bez notatki</span>');
      if (!parts.length && c.lastContact && Date.now() - c.lastContact > 45 * 864e5) parts.push(`<span class="pill orange">brak kontaktu ${Math.round((Date.now() - c.lastContact) / 864e5)} dni</span>`);
      return parts.join(' ') || '<span class="m">–</span>';
    }
    case 'tasks': return c.tasksTotal ? `<span class="prog"><i style="width:${Math.round((c.tasksDone / c.tasksTotal) * 100)}%"></i></span> <span class="m">${c.tasksDone}/${c.tasksTotal}</span>` : '<span class="m">–</span>';
    case 'next': return c.next ? `<span class="pill ${c.next.type === 'meet' ? 'navy' : 'blue'}">${c.next.type === 'meet' ? '🤝' : c.next.type === 'rem' ? '⏰' : '✓'} ${fmtWhen(c.next.at)}</span>` : '<span class="m">–</span>';
    case 'lastnote': return c.lastNote ? `<span class="m ellip"><b class="ndate">${fmtDate(c.lastNote.at)}</b> · ${c.lastNote.role === 'bok' ? '<b class="bok-t">BOK</b> · ' : ''}${esc(c.lastNote.author.split(' ')[0])} · ${esc(c.lastNote.body)}</span>` : '<span class="m">–</span>';
    case 'status': return esc(c.status) || '<span class="m">–</span>';
    case 'phone': return c.phone ? `<a href="tel:${esc((c.phoneCc || '') + c.phone)}">${esc(c.phoneCc || '')} ${esc(c.phone)}</a>` : '<span class="m">–</span>';
    default: {
      const v = c.custom?.[col.key];
      if (v === undefined || v === null || v === '') return '<span class="m">–</span>';
      if (col.type === 'bool') return v ? '✔' : '✕';
      if (col.type === 'date') return fmtDate(Date.parse(v));
      return esc(v);
    }
  }
}
function rowHtml(c, cols) {
  const open = S.expanded.has(c.id);
  const sel = S.selected.has(c.id);
  return `<tr class="r ${open ? 'open' : ''} ${sel ? 'sel' : ''} ${c.color ? `cl-c c-${c.color}` : ''}" data-cid="${c.id}"><td class="w-sel"><input type="checkbox" data-sel="${c.id}" ${sel ? 'checked' : ''} aria-label="Zaznacz"></td><td class="w-ch"><span class="chev">${open ? '▾' : '▸'}</span></td>
    <td class="nm">${clrDot(c)}<b>${esc(c.name)}</b>${c.category && !filtersFor(S.view).cat ? ` <span class="cat-pill">${esc(catName(c.category))}</span>` : ''}${c.company && c.company !== c.name ? `<small>${esc(c.company)}</small>` : ''}</td>
    ${cols.map((col) => `<td>${cellHtml(c, col)}</td>`).join('')}</tr>
    ${open ? `<tr class="exp" data-exp="${c.id}"><td colspan="${cols.length + 3}"><div class="detail-host" id="dh-${c.id}"><div class="loading">Wczytywanie…</div></div></td></tr>` : ''}`;
}
function cardHtml(c) {
  const open = S.expanded.has(c.id);
  const od = cellHtml(c, { key: 'overdue' });
  const sel = S.selected.has(c.id);
  return `<div class="ccard glass ${open ? 'open' : ''} ${sel ? 'sel' : ''} ${c.color ? `cl-c c-${c.color}` : ''}" data-cid="${c.id}">
    <div class="cc-h" data-cardtoggle><input type="checkbox" class="cc-sel" data-sel="${c.id}" ${sel ? 'checked' : ''} aria-label="Zaznacz">
      <div class="cc-main"><b>${clrDot(c)}${flag(c.group)} ${esc(c.name)}</b>
        <small>${[c.city, c.country !== 'PL' ? ctry(c.country) : ''].filter(Boolean).join(' · ') || '&nbsp;'}</small>
        <div class="cc-meta">${c.overdue || c.openComplaints || c.meetNoNote ? od : ''}${c.next ? cellHtml(c, { key: 'next' }) : ''}
          ${c.tasksTotal ? `<span class="m">✓ ${c.tasksDone}/${c.tasksTotal}</span>` : ''}</div></div>
      <div class="cc-av">${avatar(c.ownerId)}${c.bokId ? avatar(c.bokId) : ''}</div><span class="chev">${open ? '▴' : '▾'}</span>
    </div>
    ${open ? `<div class="detail-host" id="dh-${c.id}"><div class="loading">Wczytywanie…</div></div>` : ''}
  </div>`;
}
let lastMobile = isMobile();
window.addEventListener('resize', () => { if (isMobile() !== lastMobile) { lastMobile = isMobile(); if (document.getElementById('client-list')) renderClientRowsOnly(); } });

/* ---------------- Szczegóły klienta ---------------- */
async function fetchDetail(id) {
  const d = await api(`/api/clients/${id}`);
  S.detail.set(id, d);
  const i = S.clients.findIndex((c) => c.id === id);
  if (i >= 0) { const { contacts, notes, checklist, reminders, goals, goalsListId, meetings, attachments, complaints, ...row } = d; S.clients[i] = { ...S.clients[i], ...row }; }
  return d;
}
async function renderDetailInto(id, refetch = true) {
  const host = document.getElementById(`dh-${id}`);
  if (!host) return;
  let d = S.detail.get(id);
  if (refetch || !d) {
    try { d = await fetchDetail(id); } catch (e) { host.innerHTML = `<div class="loading">${esc(e.message)}</div>`; return; }
  }
  const h = document.getElementById(`dh-${id}`);
  if (h) {
    const q = h.querySelector('[data-nsearch]')?.value;
    h.innerHTML = detailHtml(d, !!h.dataset.card);
    if (q) { const s = h.querySelector('[data-nsearch]'); s.value = q; s.dispatchEvent(new Event('input', { bubbles: true })); }
  }
}
async function refreshClient(id, { detail = true } = {}) {
  await fetchDetail(id);
  // podsumowanie w wierszu
  const sec = sectionById(S.view);
  if (sec && ['clients', 'leads', 'clientlist'].includes(sec.type)) {
    const c = S.clients.find((x) => x.id === id);
    const row = document.querySelector(`tr.r[data-cid="${id}"]`);
    if (row && c) {
      const cols = visibleColumns();
      const tmp = document.createElement('tbody');
      tmp.innerHTML = rowHtml(c, cols);
      row.replaceWith(tmp.querySelector('tr.r'));
    }
    const card = document.querySelector(`.ccard[data-cid="${id}"] .cc-h`);
    if (card && c) { const tmp = document.createElement('div'); tmp.innerHTML = cardHtml(c); card.replaceWith(tmp.querySelector('.cc-h')); }
  }
  if (detail) renderDetailInto(id, false);
}

function fieldRow(label, inner) { return `<label class="kv-row"><span>${label}</span>${inner}</label>`; }
function detailHtml(d, full = false) {
  const ro = !d.canEdit;
  const dis = ro ? 'disabled' : '';
  const inp = (k, v, type = 'text', ph = '') => `<input type="${type}" data-cf="${k}" value="${esc(v || '')}" ${dis} placeholder="${esc(ph)}">`;
  const canOwner = S.cfg.features.changeOwner && d.canEdit;
  const cc = d.phoneCc || countryOf(d.country)?.[3] || '+48';
  const contacts = d.contacts?.length ? d.contacts : [];
  const customFields = (S.cfg.columns || []).map((col) => {
    const v = d.custom?.[col.key];
    const lockedCol = !S.me.isAdmin && col.level === 'view';
    const dd = ro || lockedCol ? 'disabled' : '';
    let ctl;
    if (col.type === 'select') ctl = `<select data-custom="${esc(col.key)}" ${dd}><option value=""></option>${col.options.map((o) => `<option ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    else if (col.type === 'bool') ctl = `<input type="checkbox" data-custom="${esc(col.key)}" ${v ? 'checked' : ''} ${dd}>`;
    else ctl = `<input type="${col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}" data-custom="${esc(col.key)}" value="${esc(v ?? '')}" ${dd}>`;
    return fieldRow(esc(col.name), ctl);
  }).join('');
  const t = Date.now();
  const B1 = `<div class="blk">
      ${full ? '' : `<div class="btn-row" style="justify-content:flex-end;margin-bottom:6px"><button type="button" class="btn sm pri" data-a="card-open" title="Otwórz pełną kartę klienta – wszystkie notatki, załączniki i zadania na całym ekranie">⤢ Karta klienta</button><button type="button" class="btn sm" data-mailref="client|${d.id}|${esc(d.name || '')}" data-mailto="${[d.ownerId, d.bokId].filter((x) => x && x !== S.me.id).join(',')}">💬 Napisz do zespołu</button>${emailBtn(d)}${smsBtn(d)}</div>`}
      <div class="owners">
        ${fieldRow('Opiekun', canOwner ? `<select data-cf="ownerId">${userOpts(d.ownerId, () => true, '— wybierz —')}</select>` : `<div>${avatar(d.ownerId)} ${esc(userName(d.ownerId))}</div>`)}
        ${fieldRow('<b class="bok-t">Opiekun BOK</b>', canOwner ? `<select data-cf="bokId">${userOpts(d.bokId, (u) => u.role === 'bok' || u.role === 'admin' || u.id === d.bokId, '— brak —')}</select>` : `<div>${d.bokId ? avatar(d.bokId) + ' ' + esc(userName(d.bokId)) : '–'}</div>`)}
        ${fieldRow('Region', `<select data-cf="region" ${dis}>${areaOpts(d.region)}</select>`)}
        ${fieldRow('Kategoria', `<select data-cf="category" ${dis}><option value="">— bez kategorii —</option>${(S.cfg.categories || []).map((c) => `<option value="${esc(c.key)}" ${d.category === c.key ? 'selected' : ''}>${esc((c.icon ? c.icon + ' ' : '') + c.name)}</option>`).join('')}</select>`)}
        ${fieldRow('Grupa', `<select data-cf="group" ${dis}><option value="">— brak —</option>${S.cfg.groups.map((g) => `<option value="${esc(g.key)}" ${d.group === g.key ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>`)}
        ${fieldRow('Status', `<select data-cf="status" ${dis}><option value=""></option>${[...new Set([...S.cfg.statuses, d.status].filter(Boolean))].map((x) => `<option ${d.status === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`)}
      </div>
      <details class="collapse" ${S.openContact?.has(d.id) ? 'open' : ''} data-contact-toggle="${d.id}">
        <summary>Dane firmy i kontakt <span class="m">${esc([contacts[0]?.name, d.city].filter(Boolean).join(' · '))}</span></summary>
        <div class="kv">
          ${fieldRow('Nazwa', inp('name', d.name))}
          ${fieldRow('Firma (pełna nazwa)', inp('company', d.company))}
          ${fieldRow('NIP', `<div class="tel">${inp('nip', d.nip, 'text', '10 cyfr')}${ro ? '' : `<button type="button" class="btn sm" data-gus-client="${d.id}" title="Pobierz nazwę i adres z GUS / białej listy VAT">🔎 GUS</button>`}</div>`)}
          ${fieldRow('Telefon', `<div class="tel"><select data-cf="phoneCc" ${dis}>${COUNTRIES.map((c) => `<option value="${c[3]}" ${cc === c[3] ? 'selected' : ''}>${c[2]} ${c[3]}</option>`).join('')}</select>${inp('phone', d.phone, 'tel')}</div>`)}
          ${fieldRow('E-mail', inp('email', d.email, 'email'))}
          ${fieldRow('Strona www', `<div class="tel">${inp('website', d.website, 'text', 'www…')}${d.website ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(/^https?:/.test(d.website) ? d.website : 'https://' + d.website)}">↗</a>` : ''}</div>`)}
          ${fieldRow('Adres firmy', inp('address', d.address, 'text', 'ulica, nr'))}
          ${fieldRow('Kod pocztowy', inp('postal', d.postal))}
          ${fieldRow('Miejscowość', inp('city', d.city))}
          ${fieldRow(regionLabel(d.country), hasRegionList(d.country) ? `<select data-cf="voivodeship" ${dis}>${regionOptions(d.country, d.voivodeship)}</select>` : inp('voivodeship', d.voivodeship, 'text', 'region'))}
          ${fieldRow('Kraj', `<select data-cf="country" ${dis}>${COUNTRIES.map((c) => `<option value="${c[0]}" ${d.country === c[0] ? 'selected' : ''}>${c[2]} ${c[1]}</option>`).join('')}</select>`)}
          ${fieldRow('Etap', `<select data-cf="stage" ${dis}><option value="client" ${d.stage !== 'lead' ? 'selected' : ''}>Klient</option><option value="lead" ${d.stage === 'lead' ? 'selected' : ''}>Potencjalny klient</option></select>`)}
          ${customFields}
        </div>
        <div class="contacts">
          <div class="sub-h">Osoby kontaktowe</div>
          ${contacts.map((ct, i) => `<div class="contact-row" data-ct="${i}">
            <input data-ctf="name" value="${esc(ct.name)}" placeholder="Imię i nazwisko" ${dis}><input data-ctf="role" value="${esc(ct.role)}" placeholder="Stanowisko" ${dis}>
            <input data-ctf="phone" value="${esc(ct.phone)}" placeholder="Telefon" type="tel" ${dis}><input data-ctf="email" value="${esc(ct.email)}" placeholder="E-mail" type="email" ${dis}>
            ${ct.phone ? `<a class="icon-btn" href="tel:${esc(ct.phone)}" title="Zadzwoń">📞</a>` : ''}${ro ? '' : '<button class="icon-btn del" data-a="ct-del" title="Usuń">✕</button>'}</div>`).join('') || '<p class="m">Brak osób kontaktowych.</p>'}
          ${ro ? '' : '<button class="btn ghost sm" data-a="ct-add">＋ Osoba kontaktowa</button> <button class="btn ghost sm apollo-btn" data-a="apollo">🔎 Znajdź osoby (Apollo)</button>'}
        </div>
      </details>
    </div>`;
  const B2 = `<div class="blk">
      ${full ? `<div class="cf-nsearch"><input type="search" data-nsearch placeholder="🔍 Szukaj w notatkach…"><span class="m small" data-nsearch-n></span></div>` : ''}
      ${notesBlock(d, 'main', ro, full)}
      ${notesBlock(d, 'bok', ro, full)}
    </div>`;
  const B3 = `<div class="blk">
      <h4>Zadania <span class="m">${d.checklist.filter((i) => i.done).length}/${d.checklist.length}</span></h4>
      <ul class="tasks">${d.checklist.map((i) => taskLi(i, ro, 'ci')).join('')}</ul>
      ${ro ? '' : addTaskForm('ci-add')}
      <h4 class="mt">🎯 Cele / do zrobienia <span class="m">długoterminowe</span></h4>
      <ul class="tasks">${d.goals.map((i) => taskLi(i, ro, 'gi')).join('') || ''}</ul>
      ${ro ? '' : `<form class="inline-add" data-a="gi-add"><input name="text" placeholder="Nowy cel…" maxlength="500"><input type="month" name="due" title="Termin (miesiąc)">${attPick('new')}<button class="btn sm">＋</button><div class="att-pending" data-att-pending></div></form>`}
    </div>`;
  const B4 = `<div class="blk">
      <h4>Terminy</h4>
      <ul class="evs">
        ${d.meetings.map((m) => `<li><button class="link" data-a="meet-open" data-id="${m.id}"><span class="pill ${m.at < t ? 'grey' : 'navy'}">🤝 ${fmtWhen(m.at)}</span> ${esc(m.title)}</button><span class="m">${m.done}/${m.items}</span></li>`).join('')}
        ${d.reminders.map((r) => `<li class="${r.done ? 'done' : ''}" data-rid="${r.id}"><input type="checkbox" data-a="rem-done" ${r.done ? 'checked' : ''} ${dis} title="Zrobione">
          <span class="pill ${r.done ? 'grey' : r.at < t ? 'red' : 'blue'}">⏰ ${fmtWhen(r.at)}</span><span class="grow">${esc(r.title)}</span>
          ${ro ? '' : '<button class="icon-btn" data-a="rem-edit" title="Edytuj">✎</button><button class="icon-btn del" data-a="rem-del">✕</button>'}</li>`).join('')}
        ${!d.meetings.length && !d.reminders.length ? '<li class="m">Brak terminów.</li>' : ''}
      </ul>
      ${d.complaints.length ? `<h4 class="mt">Reklamacje</h4><ul class="evs">${d.complaints.map((k) => `<li><button class="link" data-a="compl-open" data-id="${k.id}"><b>${esc(k.number)}</b> ${esc(k.description.slice(0, 40))}</button>${complStatusPill(k.status)}</li>`).join('')}</ul>` : ''}
      <h4 class="mt">Załączniki</h4>
      <ul class="evs">${d.attachments.map((a) => `<li data-aid="${a.id}"><a href="/api/attachments/${a.id}" target="_blank" rel="noopener" class="ellip">📎 ${esc(a.filename)}</a><span class="m">${a.refType ? `${{ note: '📝', task: '✓', goal: '🎯' }[a.refType]} · ` : ''}${fmtSize(a.size)}</span>
        ${ro ? '' : '<button class="icon-btn del" data-a="att-del">✕</button>'}</li>`).join('') || '<li class="m">Brak.</li>'}</ul>
      ${ro ? '' : `<div class="btn-row">
        <button class="btn sm" data-a="rem-add">⏰ Przypomnienie</button><button class="btn sm" data-a="meet-add">🤝 Spotkanie</button>
        <label class="btn sm upload">📎 Plik<input type="file" multiple data-a="att-up"></label>${camPick('data-a="att-up"', 'btn sm upload')}
        ${S.cfg.sections.some((s) => s.type === 'complaints' && s.level === 'full') ? '<button class="btn sm" data-a="compl-add">⚑ Reklamacja</button>' : ''}
        ${d.stage === 'lead' ? '<button class="btn sm pri" data-a="to-client">✔ Przenieś do klientów</button>' : ''}
        ${S.cfg.features.deleteClients ? '<button class="btn sm danger" data-a="client-del"><svg class="ei ei-x" aria-hidden="true"><use href="#ti-trash"/></svg>Usuń klienta</button>' : ''}
      </div>`}
      <div class="m small">Dodano ${fmtDate(d.createdAt)} · ostatnia zmiana ${fmtDT(d.updatedAt)} · ostatni kontakt ${fmtAgo(d.lastContact)}</div>
    </div>`;
  if (!full) return `<div class="detail" data-client="${d.id}">${B1}${B2}${B3}${B4}</div>`;
  return `<div class="detail card-full" data-client="${d.id}">
    ${clientCardHead(d, ro)}
    <div class="cf-grid">
      <div class="cf-main">${B2}</div>
      <div class="cf-side">${B1}${B3}${B4}</div>
    </div>
  </div>`;
}
/** Nagłówek pełnej karty klienta */
function clientCardHead(d, ro) {
  const ct = d.contacts?.[0];
  const tel = d.phone ? `${d.phoneCc && !/^\+/.test(d.phone) ? d.phoneCc + ' ' : ''}${d.phone}` : ct?.phone || '';
  const addr = [d.address, [d.postal, d.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const nNotes = d.notes.length; const nFiles = d.attachments.length;
  return `<div class="cf-head glass">
    <button type="button" class="btn sm" data-a="card-back" title="Wróć do listy">← Lista</button>
    <div class="cf-title">
      <h2>${clrDot(d)}${esc(d.name || 'Klient')}${d.stage === 'lead' ? ' <span class="pill orange">potencjalny</span>' : ''}</h2>
      <div class="m">${[d.company && d.company !== d.name ? esc(d.company) : '', addr ? `📍 ${esc(addr)}` : '', tel ? `<a href="tel:${esc(tel.replace(/\s/g, ''))}">📞 ${esc(tel)}</a>` : '', d.email ? `<a href="mailto:${esc(d.email)}" data-email="${d.id}">✉ ${esc(d.email)}</a>` : '', d.ownerId ? `opiekun: ${esc(userName(d.ownerId))}` : ''].filter(Boolean).join(' · ')}</div>
      <div class="m small">📝 ${nNotes} notatek · 📎 ${nFiles} plików · ✓ ${d.checklist.filter((i) => !i.done).length} otwartych zadań · ostatni kontakt ${fmtAgo(d.lastContact)}</div>
    </div>
    <div class="btn-row">
      <button type="button" class="btn sm" data-mailref="client|${d.id}|${esc(d.name || '')}" data-mailto="${[d.ownerId, d.bokId].filter((x) => x && x !== S.me.id).join(',')}">💬 Napisz do zespołu</button>${emailBtn(d)}${smsBtn(d)}
      ${ro ? '' : `<button class="btn sm" data-a="rem-add">⏰ Przypomnienie</button><button class="btn sm" data-a="meet-add">🤝 Spotkanie</button><label class="btn sm upload">📎 Dodaj pliki<input type="file" multiple data-a="att-up"></label>${camPick('data-a="att-up"', 'btn sm upload')}`}
    </div>
  </div>`;
}
/** Pełna karta klienta (osobny widok: #/sekcja/klient/ID) */
async function openClientCard(id, replace = false) {
  await loadClients();
  const c = S.clients.find((x) => x.id === id);
  if (!c) return toast('Nie znaleziono klienta lub brak dostępu', true);
  const cur = sectionById(S.view);
  const sec = cur && ['clients', 'leads', 'clientlist'].includes(cur.type) ? cur
    : S.cfg.sections.find((s) => (c.stage === 'lead' ? s.type === 'leads' : s.type === 'clients')) || S.cfg.sections.find((s) => s.type === 'clientlist');
  if (!sec) return;
  flushSaves();
  S.listScroll = S.cardId ? S.listScroll : window.scrollY;
  S.view = sec.id; S.cardId = id;
  const url = `#/${sec.id}/klient/${id}`;
  if (location.hash !== url) history[replace ? 'replaceState' : 'pushState'](null, '', url);
  renderNav(); await renderView(); window.scrollTo(0, 0);
}
function closeClientCard() {
  dictStop?.();
  if (S.cardFromList) { S.cardFromList = false; history.back(); return; } // wróć do listy w tym samym miejscu
  S.cardId = null;
  history.replaceState(null, '', `#/${S.view}`);
  renderNav(); renderView().then(() => { if (S.listScroll) window.scrollTo(0, S.listScroll); });
}
async function renderClientCard(v, id) {
  v.innerHTML = '<div class="loading">Wczytywanie karty klienta…</div>';
  let d;
  try { d = await fetchDetail(id); } catch (e) { v.innerHTML = `<div class="empty card glass">${esc(e.message)} <button class="btn sm" data-a="card-back">← Wróć</button></div>`; return; }
  setTitle(esc(d.name || 'Klient'), false);
  v.innerHTML = `<div class="cf-wrap" id="dh-${id}" data-card="1">${detailHtml(d, true)}</div>`;
}
/* wyszukiwanie w notatkach karty */
document.addEventListener('input', (e) => {
  const s = e.target.closest?.('[data-nsearch]');
  if (!s) return;
  const q = s.value.trim().toLowerCase();
  const det = s.closest('.detail'); let n = 0;
  det.querySelectorAll('.notes .note').forEach((el) => { const hit = !q || el.textContent.toLowerCase().includes(q); el.hidden = !hit; if (hit && q) n++; });
  const lab = det.querySelector('[data-nsearch-n]'); if (lab) lab.textContent = q ? `znaleziono: ${n}` : '';
});
/* przeciąganie plików na kartę klienta = załączniki klienta */
document.addEventListener('dragover', (e) => { const w = e.target.closest?.('.cf-wrap'); if (w && e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); w.classList.add('drop'); } });
document.addEventListener('dragleave', (e) => { const w = e.target.closest?.('.cf-wrap'); if (w && !w.contains(e.relatedTarget)) w.classList.remove('drop'); });
document.addEventListener('drop', async (e) => {
  const w = e.target.closest?.('.cf-wrap'); if (!w || !e.dataTransfer?.files?.length) return;
  e.preventDefault(); w.classList.remove('drop');
  const det = w.querySelector('[data-client]'); const cid = Number(det.dataset.client);
  if (!S.detail.get(cid)?.canEdit) return toast('Brak uprawnień do dodawania plików', true);
  // upuszczone na notatkę → plik do tej notatki
  const note = e.target.closest('[data-nid]');
  try { await uploadClientFiles(cid, e.dataTransfer.files, note ? 'note' : null, note ? Number(note.dataset.nid) : null); toast(note ? 'Dołączono plik do notatki' : `Dodano pliki: ${e.dataTransfer.files.length}`); } catch (er) { toast(er.message, true); }
  refreshClient(cid);
});
/** data notatki: „04.12.2026 14:05” (dzień, rok i godzina) */
const noteDate = (ms) => { if (!ms) return ''; const d = new Date(ms); return `${fmtDate(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function notesBlock(d, kind, ro, full = false) {
  const lvl = S.cfg.notes?.[kind] || 'full';
  if (lvl === 'none') return '';
  const canAdd = lvl === 'full' && (!ro || S.cfg.canNote);
  const list = d.notes.filter((n) => (n.kind || 'main') === kind);
  const bok = kind === 'bok';
  return `<div class="notes-box ${bok ? 'bok-box' : ''}" data-nkind="${kind}">
    <h4>${bok ? '<b class="bok-t">🎧 Notatki BOK</b>' : 'Notatki'} <span class="m">${list.length || ''}</span>${bok ? '<span class="m small"> · widoczne dla opiekuna i BOK</span>' : ''}</h4>
    ${!canAdd ? '' : `<div class="note-add"><textarea data-note-new="${kind}" data-mention rows="${full ? 6 : 2}" placeholder="${bok ? 'Notatka dla / od BOK' : 'Nowa notatka'}… (wpisz @, aby oznaczyć osobę, albo kliknij 🎤 i dyktuj)"></textarea><div class="note-btns">${dictateBtn('icon-only')}${attPick('new')}<button class="btn sm pri" data-a="note-add">Dodaj</button></div></div><div class="att-pending" data-att-pending></div>`}
    <div class="notes">${list.map((n) => `<div class="note ${n.authorRole === 'bok' || bok ? 'bok' : ''}" data-nid="${n.id}">
      <div class="by">${avatar(n.authorId)}<b>${esc(n.author)}</b>${n.authorRole === 'bok' ? '<span class="pill orange">BOK</span>' : ''}${n.routeId ? '<span class="pill blue">🚗 z trasy</span>' : ''}<span class="ndate" title="Dodana ${fmtDate(n.at)} ${fmtDT(n.at).split(' ')[1]}">· ${noteDate(n.at)}</span>${n.updatedAt && n.updatedAt - n.at > 60000 ? `<span class="m small" title="Ostatnia zmiana">· edytowana ${noteDate(n.updatedAt)}</span>` : ''}
        ${(n.mine || S.me.isAdmin) && lvl === 'full' ? `<span class="spacer"></span>${attPick('note', n.id)}<button class="icon-btn" data-a="note-edit" title="Edytuj">✎</button><button class="icon-btn del" data-a="note-del" title="Usuń">✕</button>` : ''}</div>
      <div class="nb">${hlMentions(esc(n.body))}</div>${filesHtml(n.files, !(n.mine || S.me.isAdmin) || ro)}</div>`).join('') || `<p class="m">${bok ? 'Brak notatek BOK.' : 'Brak notatek.'}</p>`}</div>
  </div>`;
}
function taskLi(i, ro, kind) {
  const t = Date.now();
  const od = !i.done && i.dueAt && i.dueAt < t;
  const dueLabel = kind === 'gi' && i.due ? `do ${i.due.split('-').reverse().join('.')}` : i.dueAt ? fmtWhen(i.dueAt) : '';
  return `<li class="${i.done ? 'done' : ''} ${i.color ? 'col-' + i.color : ''}" data-${kind}="${i.id}">
    <input type="checkbox" data-a="${kind}-done" ${i.done ? 'checked' : ''} ${ro ? 'disabled' : ''}>
    <button class="dot ${i.color ? 'c-' + i.color : ''}" ${ro ? 'disabled' : `data-a="${kind}-color"`} title="${esc(i.color ? S.cfg.colors[i.color] : 'Kolor (kliknij, aby zmienić)')}"></button>
    <span class="tx" ${ro ? '' : `contenteditable="true" data-a="${kind}-text"`}>${esc(i.text)}</span>
    ${dueLabel ? `<button class="pill ${od ? 'red' : 'grey'}" ${ro ? 'disabled' : `data-a="${kind}-due"`}>📅 ${esc(dueLabel)}${i.remindBefore !== null && i.remindBefore !== undefined ? ' · ⏰' : ''}</button>` : ro ? '' : `<button class="icon-btn" data-a="${kind}-due" title="Termin i przypomnienie">📅</button>`}
    ${ro ? '' : `${attPick(kind === 'ci' ? 'task' : 'goal', i.id)}<button class="icon-btn del" data-a="${kind}-del" title="Usuń">✕</button>`}
    ${filesHtml(i.files, ro)}
  </li>`;
}
/** 📎 wybór plików – do istniejącej notatki / zadania (wysyłka od razu) albo do nowej (ref „new”: po zapisaniu) */
function attPick(type, id) {
  const ref = `${type}${id ? ':' + id : ''}`;
  return `<label class="icon-btn att-pick" title="${type === 'new' ? 'Dołącz plik do nowego wpisu' : 'Dołącz plik'}">📎<input type="file" multiple data-att-ref="${ref}"></label>${camPick(`data-att-ref="${ref}"`)}`;
}
/** 📷 przycisk aparatu (na telefonie otwiera od razu aparat; na komputerze – wybór zdjęcia) */
const camPick = (attr, cls = 'icon-btn') => `<label class="${cls} cam-pick" title="Zrób zdjęcie aparatem">📷<input type="file" accept="image/*" capture="environment" ${attr}></label>`;
/** zdjęcia z telefonu (często 3–8 MB) zmniejszane do ~2000 px JPEG przed wysłaniem; inne pliki bez zmian */
async function shrinkFiles(files) {
  const out = [];
  for (const f of [...files]) {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(f.type) || f.size < 1.2e6 || typeof createImageBitmap !== 'function') { out.push(f); continue; }
    try {
      const bmp = await createImageBitmap(f);
      const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.85));
      out.push(blob && blob.size < f.size ? new File([blob], (f.name || 'zdjecie').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : f);
    } catch { out.push(f); }
  }
  return out;
}
/** nazwa dla zdjęcia z aparatu (iPhone daje „image.jpg”) */
const photoName = (f) => (/^image\.(jpe?g|heic)$/i.test(f.name || '') || !f.name ? new File([f], `zdjecie-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.${(f.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`, { type: f.type }) : f);
async function prepFiles(files) { return shrinkFiles([...files].map(photoName)); }
/** podgląd plików: miniatury zdjęć + chipy pozostałych plików */
function fileThumbs(files, base, delAttr, ro) {
  if (!files?.length) return '';
  return `<div class="att-chips">${files.map((f) => `<span class="att-chip ${/^image\//.test(f.mime) ? 'img' : ''}" data-fid="${f.id}"><a href="${base}${f.id}" target="_blank" rel="noopener" title="${esc(f.filename)} · ${fmtSize(f.size)}">${/^image\/(png|jpe?g|gif|webp)/.test(f.mime) ? `<img src="${base}${f.id}" alt="" loading="lazy">` : `📎 ${esc(f.filename)}`}</a>${ro ? '' : `<button type="button" class="x" ${delAttr}="${f.id}" title="Usuń plik">✕</button>`}</span>`).join('')}</div>`;
}
function filesHtml(files, ro) {
  if (!files?.length) return '';
  return `<div class="att-chips">${files.map((f) => `<span class="att-chip ${/^image\/(png|jpe?g|gif|webp)/.test(f.mime) ? 'img' : ''}" data-aid="${f.id}"><a href="/api/attachments/${f.id}" target="_blank" rel="noopener" title="${esc(f.filename)} · ${fmtSize(f.size)}">${/^image\/(png|jpe?g|gif|webp)/.test(f.mime) ? `<img src="/api/attachments/${f.id}" alt="" loading="lazy">` : `📎 ${esc(f.filename)}`}</a>${ro ? '' : '<button class="x" data-a="att-del" title="Usuń plik">✕</button>'}</span>`).join('')}</div>`;
}
/** wysyła pliki do klienta, opcjonalnie przypięte do notatki / zadania / celu */
async function uploadClientFiles(cid, files, refType, refId) {
  if (!files?.length) return;
  const fd = new FormData(); (await prepFiles(files)).forEach((f) => fd.append('files', f));
  if (refType) { fd.append('refType', refType); fd.append('refId', String(refId)); }
  toast('Wysyłanie…'); await api(`/api/clients/${cid}/attachments`, { method: 'POST', body: fd });
}
const pendingFiles = new WeakMap(); // pole „nowa notatka / nowe zadanie” → wybrane pliki
function showPending(box, files) {
  if (box) box.innerHTML = files?.length ? `<span class="m small">Do dołączenia: </span>${[...files].map((f) => `<span class="att-chip"><span>📎 ${esc(f.name)}</span></span>`).join('')}` : '';
}
function addTaskForm(a) {
  return `<form class="inline-add" data-a="${a}"><input name="text" placeholder="Nowe zadanie…" maxlength="500">
    <input type="datetime-local" name="due" title="Termin"><select name="remind" title="Przypomnienie">${optList(REMIND_OPTS, '')}</select>${attPick('new')}<button class="btn sm">＋</button><div class="att-pending" data-att-pending></div></form>`;
}
const complStatusPill = (s) => `<span class="pill ${s === 'new' ? 'red' : s === 'progress' ? 'yellow' : 'green'}">${s === 'new' ? 'Nowa' : s === 'progress' ? 'W trakcie' : 'Zamknięta'}</span>`;

/* Termin + przypomnienie */
function dueDialog({ dueAt, remindBefore, month }, onSave) {
  modal('Termin i przypomnienie', month
    ? `<label class="field"><span>Termin (miesiąc)</span><input type="month" name="due" value="${esc(month)}"></label><p class="muted">Zostaw puste, aby usunąć termin.</p>`
    : `<label class="field"><span>Termin</span><input type="datetime-local" name="due" value="${dueAt ? toLocalInput(dueAt) : ''}"></label>
       <label class="field"><span>Przypomnienie push</span><select name="remind">${optList(REMIND_OPTS, remindBefore ?? '')}</select></label>
       <p class="muted">Gdy termin minie, a zadanie nie zostanie odhaczone, przyjdzie powiadomienie „⚠ Termin minął”.</p>`, {
    onSubmit: async (fd) => {
      if (month) return onSave({ due: fd.get('due') || '' });
      const due = fd.get('due');
      await onSave({ dueAt: due ? new Date(due).toISOString() : null, remindBefore: fd.get('remind') === '' ? null : Number(fd.get('remind')) });
    },
  });
}

/* ---------------- Zdarzenia: lista klientów ---------------- */
document.addEventListener('click', async (e) => {
  const view = e.target.closest('#view');
  if (!view) return;
  // nagłówek sortowania
  const th = e.target.closest('th[data-sort]');
  if (th) { const k = th.dataset.sort; S.sort = { key: k, dir: S.sort.key === k ? -S.sort.dir : (k === 'overdue' || k === 'tasks' ? 1 : 1) }; renderClientRowsOnly(); return; }
  // rozwijanie wiersza / karty
  const row = e.target.closest('tr.r[data-cid]');
  const cardH = e.target.closest('[data-cardtoggle]');
  if (e.target.closest('[data-sel],[data-selall]')) return;
  if ((row && !e.target.closest('a,button,input,select')) || cardH) {
    const id = Number((row || cardH.closest('.ccard')).dataset.cid);
    S.expanded.has(id) ? S.expanded.delete(id) : S.expanded.add(id);
    renderClientRowsOnly();
    return;
  }
  const a2 = e.target.closest('[data-act2]');
  if (a2) {
    const sec = sectionById(S.view); const f = sec && filtersFor(sec.id);
    switch (a2.dataset.act2) {
      case 'od-toggle': document.getElementById('od-dd').classList.toggle('open'); e.stopPropagation(); return;
      case 'od-clear': f.overdue = []; return renderView();
      case 'owner-all': f.owner = ''; return renderView();
      case 'sort-od': S.sort = { key: 'overdue', dir: 1 }; document.getElementById('od-dd').classList.remove('open'); return renderClientRowsOnly();
      case 'flt-clear': { const cat = filtersFor(sec.id).cat; S.filters[sec.id] = undefined; filtersFor(sec.id).cat = cat; return renderView(); }
      case 'cat-edit': return categoriesDialog();
      case 'cat-new': {
        const name = await promptDialog('Nowa kategoria asortymentu', 'Nazwa, np. Pizzerie, Tektura falista, Talerze i tacki', '');
        if (!name?.trim()) return;
        const key = await addCategory(name.trim()); filtersFor(sec.id).cat = key; renderView();
        return toast(`Dodano kategorię „${name.trim()}”. Zaznacz klientów i użyj „🏷 Kategoria”, żeby ich tu przenieść.`);
      }
      case 'new-client': return newClientDialog(sec);
      case 'list-add': return listAddDialog(sec);
      case 'excel': return excelDialog();
      case 'save-view': return saveViewDialog(sec);
      default:
    }
  }
  const a = e.target.closest('[data-a]');
  if (!a) return;
  if (a.dataset.a === 'card-back') return closeClientCard();
  const det = a.closest('[data-client]');
  if (!det) return;
  if (a.dataset.a === 'card-open') { S.cardFromList = true; return openClientCard(Number(det.dataset.client)); }
  const cid = Number(det.dataset.client);
  const d = S.detail.get(cid);
  const act = a.dataset.a;
  try {
    if (act === 'apollo') return apolloDialog(cid);
    if (act === 'ct-add') { const contacts = [...(d.contacts || []), { name: '', role: '', phone: '', email: '' }]; await api(`/api/clients/${cid}`, { method: 'PATCH', body: { contacts } }); (S.openContact ||= new Set()).add(cid); return refreshClient(cid); }
    if (act === 'ct-del') { const i = Number(a.closest('[data-ct]').dataset.ct); const contacts = d.contacts.filter((_, k) => k !== i); await api(`/api/clients/${cid}`, { method: 'PATCH', body: { contacts } }); return refreshClient(cid); }
    if (act === 'note-add') {
      const ta = a.closest('.note-add').querySelector('[data-note-new]'); const body = ta.value.trim(); if (!body) return;
      const box = a.closest('.notes-box'); const inp = box.querySelector('.note-add [data-att-ref="new"]'); const files = pendingFiles.get(inp);
      const n = await api(`/api/clients/${cid}/notes`, { method: 'POST', body: { body, kind: ta.dataset.noteNew } }); ta.value = '';
      if (files?.length) { try { await uploadClientFiles(cid, files, 'note', n.id); } catch (er) { toast(`Notatka zapisana, ale plik nie: ${er.message}`, true); return refreshClient(cid); } }
      toast(files?.length ? `Dodano notatkę z plikami (${files.length})` : 'Dodano notatkę'); return refreshClient(cid);
    }
    if (act === 'note-edit') {
      const nid = Number(a.closest('[data-nid]').dataset.nid); const n = d.notes.find((x) => x.id === nid);
      const body = await promptDialog('Edytuj notatkę', 'Treść', n.body, { multiline: true, mention: true }); if (!body) return;
      await api(`/api/notes/${nid}`, { method: 'PATCH', body: { body } }); return refreshClient(cid);
    }
    if (act === 'note-del') { if (!(await confirmDialog('Usunąć tę notatkę?'))) return; await api(`/api/notes/${a.closest('[data-nid]').dataset.nid}`, { method: 'DELETE' }); return refreshClient(cid); }
    // zadania klienta (ci) i cele (gi)
    const ci = a.closest('[data-ci]'); const gi = a.closest('[data-gi]');
    if (act === 'ci-color' || act === 'gi-color') {
      const id = Number((ci || gi).dataset[ci ? 'ci' : 'gi']); const item = (ci ? d.checklist : d.goals).find((x) => x.id === id);
      const next = COLORS[(COLORS.indexOf(item.color) + 1)] || '';
      await api(ci ? `/api/checklist/${id}` : `/api/list-items/${id}`, { method: 'PATCH', body: { color: next } });
      toast(next ? `Kolor: ${S.cfg.colors[next]}` : 'Bez koloru'); return refreshClient(cid);
    }
    if (act === 'ci-due') { const id = Number(ci.dataset.ci); const it = d.checklist.find((x) => x.id === id); return dueDialog(it, async (b) => { await api(`/api/checklist/${id}`, { method: 'PATCH', body: b }); refreshClient(cid); }); }
    if (act === 'gi-due') { const id = Number(gi.dataset.gi); const it = d.goals.find((x) => x.id === id); return dueDialog({ month: it.due || '' }, async (b) => { await api(`/api/list-items/${id}`, { method: 'PATCH', body: b }); refreshClient(cid); }); }
    if (act === 'ci-del') { await api(`/api/checklist/${ci.dataset.ci}`, { method: 'DELETE' }); return refreshClient(cid); }
    if (act === 'gi-del') { await api(`/api/list-items/${gi.dataset.gi}`, { method: 'DELETE' }); return refreshClient(cid); }
    if (act === 'rem-add') return eventDialog({ clientId: cid, type: 'rem' });
    if (act === 'meet-add') return eventDialog({ clientId: cid, type: 'meet' });
    if (act === 'rem-edit') { const r = d.reminders.find((x) => x.id === Number(a.closest('[data-rid]').dataset.rid)); return reminderEditDialog(cid, r); }
    if (act === 'rem-del') { await api(`/api/reminders/${a.closest('[data-rid]').dataset.rid}`, { method: 'DELETE' }); return refreshClient(cid); }
    if (act === 'meet-open') return openMeeting(Number(a.dataset.id));
    if (act === 'compl-open') { const s = S.cfg.sections.find((x) => x.type === 'complaints'); if (s) { go(s.id); setTimeout(() => openComplaint(Number(a.dataset.id)), 300); } return; }
    if (act === 'compl-add') return complaintDialog(null, cid);
    if (act === 'att-del') { if (!(await confirmDialog('Usunąć załącznik?'))) return; await api(`/api/attachments/${a.closest('[data-aid]').dataset.aid}`, { method: 'DELETE' }); return refreshClient(cid); }
    if (act === 'to-client') { await api(`/api/clients/${cid}`, { method: 'PATCH', body: { stage: 'client' } }); toast('Przeniesiono do klientów ✔'); S.clientsAt = 0; await loadClients(true); return renderView(); }
    if (act === 'client-del') {
      if (!(await confirmDialog(`Usunąć klienta „${d.name}” razem z notatkami, zadaniami, terminami i załącznikami?`))) return;
      await api(`/api/clients/${cid}`, { method: 'DELETE' }); S.expanded.delete(cid); await loadClients(true); toast('Usunięto klienta'); return renderView();
    }
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('click', (e) => { if (!e.target.closest('.dd-wrap')) document.getElementById('od-dd')?.classList.remove('open'); });
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (d.dataset?.contactToggle) { S.openContact ||= new Set(); const id = Number(d.dataset.contactToggle); d.open ? S.openContact.add(id) : S.openContact.delete(id); }
}, true);

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (!t.closest('#view')) return;
  // filtry
  if (t.dataset.flt !== undefined) { const sec = sectionById(S.view); filtersFor(sec.id)[t.dataset.flt] = t.value; return renderView(); }
  if (t.dataset.od !== undefined) {
    const f = filtersFor(S.view); const k = t.dataset.od;
    f.overdue = t.checked ? [...new Set([...f.overdue, k])] : f.overdue.filter((x) => x !== k);
    renderClientRowsOnly(); document.querySelector('[data-act2="od-toggle"]').innerHTML = `⚠ Niewykonane${f.overdue.length ? ` (${f.overdue.length})` : ''} ▾`;
    document.querySelector('[data-act2="od-toggle"]').classList.toggle('on', !!f.overdue.length);
    return;
  }
  if (t.dataset.odDays !== undefined) { filtersFor(S.view).days = Math.max(1, Number(t.value) || 30); return renderClientRowsOnly(); }
  const det = t.closest('[data-client]');
  if (!det) return;
  const cid = Number(det.dataset.client);
  const d = S.detail.get(cid);
  try {
    if (t.dataset.cf) {
      let val = t.value;
      if (t.dataset.cf === 'ownerId' || t.dataset.cf === 'bokId') val = val ? Number(val) : null;
      if (t.dataset.cf === 'country') { const c = countryOf(val); const body = { country: val }; if (c && !d.phone) body.phoneCc = c[3]; await api(`/api/clients/${cid}`, { method: 'PATCH', body }); return refreshClient(cid); }
      await api(`/api/clients/${cid}`, { method: 'PATCH', body: { [t.dataset.cf]: val } });
      if (t.dataset.cf === 'stage') { await loadClients(true); toast(val === 'lead' ? 'Przeniesiono do potencjalnych' : 'Przeniesiono do klientów'); return renderView(); }
      if (t.dataset.cf === 'category') { await loadClients(true); return renderView(); }
      return refreshClient(cid, { detail: ['group', 'ownerId', 'bokId'].includes(t.dataset.cf) });
    }
    if (t.dataset.custom) {
      const val = t.type === 'checkbox' ? t.checked : t.value;
      await api(`/api/clients/${cid}`, { method: 'PATCH', body: { custom: { [t.dataset.custom]: val } } });
      return refreshClient(cid, { detail: false });
    }
    if (t.dataset.ctf) {
      const contacts = [...det.querySelectorAll('.contact-row')].map((r) => Object.fromEntries([...r.querySelectorAll('[data-ctf]')].map((x) => [x.dataset.ctf, x.value.trim()])));
      await api(`/api/clients/${cid}`, { method: 'PATCH', body: { contacts } });
      d.contacts = contacts;
      return;
    }
    if (t.dataset.a === 'ci-done') { await api(`/api/checklist/${t.closest('[data-ci]').dataset.ci}`, { method: 'PATCH', body: { done: t.checked } }); return refreshClient(cid); }
    if (t.dataset.a === 'gi-done') { await api(`/api/list-items/${t.closest('[data-gi]').dataset.gi}`, { method: 'PATCH', body: { done: t.checked } }); return refreshClient(cid); }
    if (t.dataset.a === 'rem-done') { await api(`/api/reminders/${t.closest('[data-rid]').dataset.rid}`, { method: 'PATCH', body: { done: t.checked } }); return refreshClient(cid); }
    if (t.dataset.attRef && t.files.length) {
      const [type, id] = t.dataset.attRef.split(':');
      if (type === 'new') { // zapamiętaj – wyślemy po zapisaniu notatki / zadania
        const prev = (pendingFiles.get(t.closest('form, .notes-box')?.querySelector('[data-att-ref="new"]')) || []);
        const all = [...prev, ...t.files]; t.closest('form, .notes-box')?.querySelectorAll('[data-att-ref="new"]').forEach((x) => pendingFiles.set(x, all));
        const holder = t.closest('form') || t.closest('.notes-box');
        return showPending(holder.querySelector('[data-att-pending]'), all);
      }
      await uploadClientFiles(cid, t.files, type, Number(id)); toast('Dołączono plik'); return refreshClient(cid);
    }
    if (t.dataset.a === 'att-up' && t.files.length) {
      const fd = new FormData(); (await prepFiles(t.files)).forEach((f) => fd.append('files', f));
      toast('Wysyłanie…'); await api(`/api/clients/${cid}/attachments`, { method: 'POST', body: fd }); toast('Dodano plik'); return refreshClient(cid);
    }
  } catch (er) { toast(er.message, true); }
});
/* Edycja treści zadania (contenteditable) */
document.addEventListener('focusout', async (e) => {
  const t = e.target;
  if (!t.dataset?.a || !/^(ci|gi)-text$/.test(t.dataset.a)) return;
  const det = t.closest('[data-client]'); const cid = Number(det.dataset.client); const d = S.detail.get(cid);
  const isCi = t.dataset.a === 'ci-text';
  const li = t.closest(isCi ? '[data-ci]' : '[data-gi]'); const id = Number(li.dataset[isCi ? 'ci' : 'gi']);
  const item = (isCi ? d.checklist : d.goals).find((x) => x.id === id);
  const text = t.textContent.trim();
  if (!text || text === item.text) { t.textContent = item.text; return; }
  try { await api(isCi ? `/api/checklist/${id}` : `/api/list-items/${id}`, { method: 'PATCH', body: { text } }); item.text = text; } catch (er) { toast(er.message, true); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.isContentEditable && e.target.dataset?.a) { e.preventDefault(); e.target.blur(); }
});
document.addEventListener('submit', async (e) => {
  const form = e.target;
  const det = form.closest('[data-client]');
  if (!det || !['ci-add', 'gi-add'].includes(form.dataset.a)) return;
  e.preventDefault();
  const cid = Number(det.dataset.client);
  const text = form.text.value.trim();
  if (!text) return;
  try {
    if (form.dataset.a === 'ci-add') {
      const body = { text };
      if (form.due.value) body.dueAt = new Date(form.due.value).toISOString();
      if (form.remind.value !== '') body.remindBefore = Number(form.remind.value);
      const n = await api(`/api/clients/${cid}/checklist`, { method: 'POST', body });
      const files = pendingFiles.get(form.querySelector('[data-att-ref="new"]'));
      if (files?.length) await uploadClientFiles(cid, files, 'task', n.id);
    } else {
      const d = S.detail.get(cid);
      let lid = d.goalsListId;
      if (!lid) lid = (await api(`/api/clients/${cid}/goals-list`, { method: 'POST' })).id;
      const n = await api(`/api/lists/${lid}/items`, { method: 'POST', body: { text, due: form.due.value || '' } });
      const files = pendingFiles.get(form.querySelector('[data-att-ref="new"]'));
      if (files?.length) await uploadClientFiles(cid, files, 'goal', n.id);
    }
    await refreshClient(cid);
    document.querySelector(`[data-client="${cid}"] form[data-a="${form.dataset.a}"] input[name=text]`)?.focus();
  } catch (er) { toast(er.message, true); }
});

/* ---------------- Nowy klient ---------------- */
/* Dodawanie klientów do listy ręcznej – wyszukiwarka z zaznaczaniem */
function listAddDialog(sec) {
  const inList = new Set(S.members?.[sec.id] || []);
  const pool = S.clients.filter((c) => !inList.has(c.id)).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const pick = new Set();
  const m = modal(`Dodaj klientów do listy „${sec.name}”`, `
    <input type="search" class="la-q" placeholder="Szukaj: nazwa, miasto, województwo…" autocomplete="off">
    <div class="la-list"></div><p class="m small la-cnt"></p>`, {
    wide: true, submit: 'Dodaj zaznaczonych',
    onSubmit: async () => {
      if (!pick.size) throw new Error('Zaznacz co najmniej jednego klienta');
      await api(`/api/sections/${sec.id}/members`, { method: 'POST', body: { ids: [...pick] } });
      await loadClients(true); renderView(); toast(`Dodano do listy: ${pick.size}`);
    },
  });
  const f = m.form; const q = f.querySelector('.la-q'); const host = f.querySelector('.la-list');
  const draw = () => {
    const t = fold(q.value);
    const hits = pool.filter((c) => !t || fold(`${c.name} ${c.city} ${c.voivodeship}`).includes(t)).slice(0, 200);
    host.innerHTML = hits.map((c) => `<label class="la-row"><input type="checkbox" data-la="${c.id}" ${pick.has(c.id) ? 'checked' : ''}> <b>${esc(c.name)}</b> <span class="m">${esc([c.city, c.voivodeship].filter(Boolean).join(' · '))}</span></label>`).join('') || '<p class="m">Brak wyników.</p>';
    f.querySelector('.la-cnt').textContent = `Zaznaczono: ${pick.size}${hits.length === 200 ? ' · pokazano pierwsze 200 – zawęź wyszukiwanie' : ''}`;
  };
  q.addEventListener('input', draw);
  host.addEventListener('change', (e) => { const id = Number(e.target.dataset.la); if (!id) return; e.target.checked ? pick.add(id) : pick.delete(id); f.querySelector('.la-cnt').textContent = `Zaznaczono: ${pick.size}`; });
  draw(); q.focus();
}
function newClientDialog(sec) {
  const pre = sec.filter || {};
  const lead = sec.type === 'leads';
  const canOwner = S.cfg.features.changeOwner;
  modal(lead ? 'Nowy potencjalny klient' : 'Nowy klient', `
    <div class="field nip-row"><span>NIP <small class="m">– wpisz i pobierz dane firmy z GUS</small></span><div class="tel"><input name="nip" inputmode="numeric" maxlength="13" placeholder="np. 5260250995"><button type="button" class="btn sm" data-gus-form>🔎 Pobierz z GUS</button></div><div class="m small" data-gus-info></div><input type="hidden" name="company"></div>
    <label class="field"><span>Nazwa *</span><input name="name" required maxlength="200"></label>
    <div class="grid2">
      <label class="field"><span>Kategoria</span><select name="category"><option value="">— bez kategorii —</option>${(S.cfg.categories || []).map((c) => `<option value="${esc(c.key)}" ${filtersFor(sec.id).cat === c.key ? 'selected' : ''}>${esc((c.icon ? c.icon + ' ' : '') + c.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Grupa</span><select name="group"><option value="">— brak —</option>${S.cfg.groups.map((g) => `<option value="${esc(g.key)}" ${pre.group === g.key ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
      ${areaNames().length ? `<label class="field"><span>Region</span><select name="region">${areaOpts(pre.region || (S.cfg.areas || []).filter((a) => a.ownerId === S.me.id).map((a) => a.name).filter((x, i, l) => l.length === 1)[0] || '')}</select></label>` : ''}
      <label class="field"><span>Kraj</span><select name="country">${COUNTRIES.map((c) => `<option value="${c[0]}" ${(pre.country || 'PL') === c[0] ? 'selected' : ''}>${c[2]} ${c[1]}</option>`).join('')}</select></label>
      <label class="field"><span>Ulica i numer</span><input name="address" placeholder="np. ul. Okólna 45" maxlength="300"></label>
      <label class="field"><span>Kod pocztowy</span><input name="postal" placeholder="00-000" maxlength="12"></label>
      <label class="field"><span>Miejscowość</span><input name="city" value="${esc(pre.city || '')}"></label>
      <label class="field"><span data-reglbl>${regionLabel(pre.country || 'PL')}</span><select name="voivodeship">${regionOptions(pre.country || 'PL', pre.voivodeship || '')}</select></label>
      <label class="field"><span>Osoba kontaktowa</span><input name="contact"></label>
      <label class="field"><span>Telefon</span><input name="phone" type="tel"></label>
      <label class="field"><span>E-mail</span><input name="email" type="email"></label>
      <label class="field"><span>Strona www</span><input name="website"></label>
      ${canOwner ? `<label class="field"><span>Opiekun</span><select name="ownerId">${userOpts(S.me.id, () => true, '— ja —')}</select></label>` : ''}
      <label class="field"><span>Opiekun BOK</span><select name="bokId">${userOpts(pre.bok || (S.me.role === 'bok' ? S.me.id : ''), (u) => u.role === 'bok' || u.role === 'admin')}</select></label>
    </div>`, {
    wide: true, submit: 'Dodaj',
    onSubmit: async (fd) => {
      const b = Object.fromEntries(fd);
      if (!b.name.trim()) throw new Error('Podaj nazwę');
      const body = { name: b.name, category: b.category || '', group: b.group, country: b.country, address: (b.address || '').trim(), postal: (b.postal || '').trim(), city: b.city, region: b.region || '', voivodeship: b.voivodeship, phone: b.phone, phoneCc: countryOf(b.country)?.[3] || '+48', email: b.email, website: b.website, stage: lead ? 'lead' : 'client', nip: (b.nip || '').replace(/\D/g, ''), ...(b.company ? { company: b.company } : {}) };
      if (b.ownerId) body.ownerId = Number(b.ownerId);
      if (b.bokId) body.bokId = Number(b.bokId);
      if (b.contact) body.contacts = [{ name: b.contact, role: '', phone: b.phone || '', email: b.email || '' }];
      const r = await api('/api/clients', { method: 'POST', body });
      if (sec.manual) await api(`/api/sections/${sec.id}/members`, { method: 'POST', body: { ids: [r.id] } }); // nowy klient tylko na tej liście
      await loadClients(true);
      S.expanded.add(r.id);
      renderView();
      toast('Dodano klienta');
    },
  });
}
function saveViewDialog(sec) {
  const f = filtersFor(sec.id);
  modal('Zapisz jako sekcję', `
    <p class="muted">Nowa pozycja w menu pokaże klientów spełniających filtry: kraj, województwo, miasto, grupa, opiekun i opiekun BOK.</p>
    <label class="field"><span>Nazwa sekcji</span><input name="name" maxlength="40" value="${esc(f.country ? 'Klienci – ' + (countryOf(f.country)?.[1] || f.country) : 'Moja lista')}"></label>
    <label class="field"><span>Ikona (emoji lub znak)</span><input name="icon" value="${esc(countryOf(f.country)?.[2] || '★')}" maxlength="4"></label>
    ${S.me.isAdmin ? '<label class="chk"><input type="checkbox" name="forAll"> dla wszystkich użytkowników</label>' : '<p class="m small">Sekcja pojawi się tylko w Twoim menu.</p>'}`, {
    onSubmit: async (fd) => {
      const filter = {};
      ['country', 'voivodeship', 'region', 'city', 'group', 'owner', 'bok'].forEach((k) => { if (f[k] && !['none', '__none'].includes(f[k])) filter[k] = f[k]; });
      const name = fd.get('name') || 'Lista'; const icon = fd.get('icon') || '★';
      if (fd.get('forAll')) {
        const all = (S.cfg.allSections || S.cfg.sections).map(({ level, ...s }) => s);
        const id = 'l' + Date.now().toString(36);
        all.splice(all.findIndex((s) => s.id === sec.id) + 1, 0, { id, type: 'clientlist', name, icon, filter });
        await saveSections(all); return go(id);
      }
      const menu = await loadMenu();
      const id = `u${S.me.id}${Date.now().toString(36)}`;
      await saveMenu({ own: [...(menu.own || []), { id, type: 'clientlist', name, icon, filter }] }, 'Dodano do menu', { noRender: true });
      go(id);
    },
  });
}
async function openClient(id) {
  await loadClients();
  const c = S.clients.find((x) => x.id === id);
  if (!c) return toast('Nie znaleziono klienta lub brak dostępu', true);
  const sec = S.cfg.sections.find((s) => (c.stage === 'lead' ? s.type === 'leads' : s.type === 'clients')) || S.cfg.sections.find((s) => s.type === 'clientlist');
  if (!sec) return;
  { const f = filtersFor(sec.id); if (f.owner && c.ownerId !== Number(f.owner)) f.owner = ''; } // cudzy klient – pokaż wszystkich, żeby był widoczny
  S.expanded.add(id);
  if (S.view !== sec.id) go(sec.id); else renderClientRowsOnly();
  setTimeout(() => {
    const el = document.querySelector(`[data-cid="${id}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el?.classList.add('flash');
  }, 400);
}
function reminderEditDialog(cid, r) {
  modal('Edytuj przypomnienie', `
    <label class="field"><span>Kiedy</span><input type="datetime-local" name="when" value="${toLocalInput(r.at)}" required></label>
    <label class="field"><span>Czego dotyczy</span><input name="title" value="${esc(r.title)}" maxlength="300"></label>`, {
    onSubmit: async (fd) => {
      await api(`/api/reminders/${r.id}`, { method: 'PATCH', body: { title: fd.get('title'), remindAt: new Date(fd.get('when')).toISOString() } });
      refreshClient(cid);
    },
  });
}

/* szerokość widocznej części tabeli → panel klienta mieści się na ekranie */
{
  // + górny pasek przewijania w poziomie (zsynchronizowany z tabelą, przyklejony u góry ekranu) –
  //   nie trzeba zjeżdżać na koniec listy, żeby przewinąć w prawo
  const topBar = (w) => {
    let b = w.previousElementSibling;
    if (!b?.classList.contains('tbl-topscroll')) {
      b = document.createElement('div'); b.className = 'tbl-topscroll'; b.innerHTML = '<div></div>';
      w.before(b);
      const sync = (from, to) => () => { if (Math.abs(to.scrollLeft - from.scrollLeft) > 1) to.scrollLeft = from.scrollLeft; };
      b.addEventListener('scroll', sync(b, w), { passive: true }); w.addEventListener('scroll', sync(w, b), { passive: true });
    }
    b.firstChild.style.width = `${w.scrollWidth}px`;
    b.hidden = w.scrollWidth <= w.clientWidth + 2;
    b.scrollLeft = w.scrollLeft;
  };
  const setTw = (w) => { w.style.setProperty('--tw', `${w.clientWidth}px`); topBar(w); };
  const ro = new ResizeObserver((es) => es.forEach((e) => { const w = e.target.closest('.tbl-wrap'); if (w) setTw(w); }));
  new MutationObserver(() => document.querySelectorAll('.tbl-wrap:not([data-tw])').forEach((w) => { w.dataset.tw = '1'; setTw(w); ro.observe(w); if (w.firstElementChild) ro.observe(w.firstElementChild); }))
    .observe(document.body, { childList: true, subtree: true });
}

/* Kraj w formularzu → lista województw albo landów obok */
document.addEventListener('change', (e) => {
  const t = e.target; if (!t.matches?.('select[name=country]')) return;
  const form = t.closest('form'); const vs = form?.querySelector('select[name=voivodeship]'); if (!vs) return;
  vs.innerHTML = regionOptions(t.value, ''); const lbl = vs.closest('.field')?.querySelector('span'); if (lbl) lbl.textContent = regionLabel(t.value);
});
