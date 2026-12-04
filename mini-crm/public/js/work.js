'use strict';
/* Polkrys CRM v2 – Pulpit, Kalendarz, Zadania (listy i notatniki), spotkania */

/* ================= Pulpit ================= */
async function renderDashboard(v) {
  const q = S.dash;
  const params = new URLSearchParams({ days: q.days, scope: q.scope, owner: q.owner || '', bok: q.bok || '' });
  v.innerHTML = '<div class="loading">Wczytywanie…</div>';
  const d = await api(`/api/dashboard?${params}`);
  S.overdueCount = q.scope === 'mine' && !q.owner && !q.bok ? d.kpis.overdue : S.overdueCount;
  const hasCompl = S.cfg.sections.some((s) => s.type === 'complaints');
  const evRow = (e) => {
    const where = [e.clientName, e.listTitle, e.location].filter(Boolean).map(esc).join(' · ');
    const typeName = { task: 'Zadanie', goal: 'Cel', reminder: 'Przypomnienie', meeting: 'Spotkanie', 'meeting-nonote': 'Spotkanie bez notatki' }[e.type];
    const doable = ['task', 'goal', 'reminder'].includes(e.type);
    return `<div class="ev ${e.overdue ? 'over' : ''}" data-ev='${esc(JSON.stringify({ type: e.type, id: e.id, src: e.src, clientId: e.clientId, listId: e.listId }))}'>
      <div class="when">${esc(fmtWhen(e.at, false))}<small>${e.type === 'goal' ? 'koniec mies.' : hm(e.at)}</small></div>
      <div class="ev-b"><b>${e.color ? `<span class="dot c-${e.color}"></span> ` : ''}${esc(e.title)}</b><span>${typeName}${where ? ' · ' + where : ''}</span>
        ${e.overdue ? `<div class="btn-row">${doable ? '<button class="btn sm" data-ev-a="done">✓ Zrobione</button><button class="btn sm" data-ev-a="postpone">⏰ Przesuń</button>' : '<button class="btn sm" data-ev-a="open">📝 Uzupełnij notatkę</button>'}</div>` : ''}
      </div></div>`;
  };
  const col = (title, cls, items, empty, extra = '') => `<div class="card glass dcol ${cls}"><div class="ch"><h3>${title}</h3><span class="pill ${cls === 'red' ? 'red' : 'blue'}">${items.length}</span></div>
    <div class="dcol-b">${items.map(evRow).join('') || `<p class="m pad">${empty}</p>`}${extra}</div></div>`;
  const complRows = d.complaints.slice(0, 15).map((k) => `<div class="ev" data-compl="${k.id}"><div class="when">${esc(k.number.replace(/^R-\d{4}-/, 'R-'))}<small>${fmtDate(k.occurredAt)}</small></div>
    <div class="ev-b"><b>${esc(k.description.slice(0, 60))}</b><span>${complStatusPill(k.status)} ${esc(k.clientName)}</span></div></div>`).join('');
  v.innerHTML = `<div id="hub-cards"></div>
    <div class="toolbar">
      <div class="seg">${[[1, 'Dziś'], [7, '7 dni'], [30, '30 dni']].map(([n, l]) => `<button data-dash="days" data-v="${n}" class="${q.days === n ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="seg"><button data-dash="scope" data-v="mine" class="${q.scope === 'mine' ? 'on' : ''}">Moje</button><button data-dash="scope" data-v="team" class="${q.scope === 'team' ? 'on' : ''}">Cały zespół</button></div>
      <label class="chip-sel ${q.owner ? 'on' : ''}"><span>Opiekun</span><select data-dash-sel="owner">${userOpts(q.owner, (u) => u.role !== 'bok', 'wszyscy')}</select></label>
      <label class="chip-sel ${q.bok ? 'on' : ''}"><span>Opiekun BOK</span><select data-dash-sel="bok">${userOpts(q.bok, (u) => u.role === 'bok' || u.role === 'admin', 'wszyscy')}</select></label>
      <span class="spacer"></span>
      <button class="btn sm" data-dash-new="meet">＋ Spotkanie</button><button class="btn sm" data-dash-new="task">＋ Zadanie</button>
    </div>
    <div class="kpis">
      <div class="kpi glass ${d.kpis.overdue ? 'bad' : ''}"><span>⚠ Zaległe</span><b>${d.kpis.overdue}</b></div>
      <div class="kpi glass"><span>Spotkania</span><b>${d.kpis.meetings}</b></div>
      <div class="kpi glass"><span>Zadania do terminu</span><b>${d.kpis.tasks}</b></div>
      ${hasCompl ? `<div class="kpi glass"><span>Otwarte reklamacje</span><b>${d.kpis.complaints}</b></div>` : ''}
      <div class="kpi glass"><span>Nowi klienci (30 dni)</span><b>${d.kpis.newClients}</b></div>
    </div>
    <div class="dash">
      ${col('⚠ Zaległe', 'red', d.overdue, 'Brak zaległości 🎉')}
      ${col('🤝 Spotkania', '', d.meetings, 'Brak spotkań w tym okresie.')}
      ${col('✓ Zadania', '', d.tasks, 'Brak zadań z terminem.')}
      ${col('⏰ Przypomnienia', '', d.reminders, 'Brak przypomnień.')}
      ${hasCompl ? `<div class="card glass dcol"><div class="ch"><h3>⚑ Reklamacje</h3><span class="pill red">${d.complaints.length}</span></div><div class="dcol-b">${complRows || '<p class="m pad">Brak otwartych reklamacji.</p>'}</div></div>` : ''}
    </div>`;
  renderNav();
  if (typeof hubDash === 'function') hubDash();
  const b = document.getElementById('bell-bd'); if (b && q.scope === 'mine') { b.hidden = !d.kpis.overdue; b.textContent = d.kpis.overdue; }
}
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view')) return;
  const dz = e.target.closest('[data-dash]');
  if (dz) { S.dash[dz.dataset.dash] = dz.dataset.dash === 'days' ? Number(dz.dataset.v) : dz.dataset.v; return renderView(); }
  const nw = e.target.closest('[data-dash-new]');
  if (nw) return eventDialog({ type: nw.dataset.dashNew === 'meet' ? 'meet' : 'task' });
  const cp = e.target.closest('[data-compl]');
  if (cp) { const s = S.cfg.sections.find((x) => x.type === 'complaints'); if (s) { go(s.id); setTimeout(() => openComplaint(Number(cp.dataset.compl)), 300); } return; }
  const evEl = e.target.closest('[data-ev]');
  if (!evEl) return;
  const ev = JSON.parse(evEl.dataset.ev);
  const btn = e.target.closest('[data-ev-a]');
  try {
    if (btn?.dataset.evA === 'done') { await api('/api/events/done', { method: 'POST', body: { type: ev.type, id: ev.id, src: ev.src } }); toast('Oznaczono jako zrobione ✓'); return renderView(); }
    if (btn?.dataset.evA === 'postpone') {
      const tm = new Date(Date.now() + 864e5); tm.setHours(9, 0, 0, 0);
      return modal('Przesuń termin', `<label class="field"><span>Nowy termin</span><input type="datetime-local" name="at" value="${toLocalInput(tm)}"></label>
        <div class="btn-row">${[['+1 godz.', 3600e3], ['jutro 9:00', 'tm'], ['+3 dni', 3 * 864e5], ['+1 tydz.', 7 * 864e5]].map(([l, v]) => `<button type="button" class="btn sm" data-quick="${v}">${l}</button>`).join('')}</div>`, {
        submit: 'Przesuń',
        onSubmit: async (fd) => { await api('/api/events/postpone', { method: 'POST', body: { type: ev.type, id: ev.id, src: ev.src, at: new Date(fd.get('at')).toISOString() } }); toast('Przesunięto'); renderView(); },
      });
    }
    if (ev.type === 'meeting' || ev.type === 'meeting-nonote') return openMeeting(ev.id);
    if (ev.clientId) return openClient(ev.clientId);
    if (ev.listId) { const s = S.cfg.sections.find((x) => x.type === 'tasks'); if (s) go(s.id); }
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('click', (e) => {
  const q = e.target.closest('[data-quick]');
  if (!q) return;
  const inp = q.closest('form').querySelector('input[name=at]');
  let d;
  if (q.dataset.quick === 'tm') { d = new Date(Date.now() + 864e5); d.setHours(9, 0, 0, 0); } else d = new Date(Date.now() + Number(q.dataset.quick));
  inp.value = toLocalInput(d);
});
document.addEventListener('change', (e) => {
  const s = e.target.closest('[data-dash-sel]');
  if (s) { S.dash[s.dataset.dashSel] = s.value; if (s.value) S.dash.scope = 'team'; renderView(); }
});

/* ================= Kalendarz ================= */
/** kalendarz na start: mój (ustawienie konta „Na start tylko moje”); cudzy / wszystkich – tylko na życzenie */
const calDefault = () => ({ scope: S.me?.mineFirst ? 'mine' : 'all', owner: '', bok: '', agenda: S.calFilter?.agenda || '' });
S.calFilter = { scope: 'all', owner: '', bok: '' };
/** typy widoczne w kalendarzu – domyślnie tylko umówione spotkania (reszta włączana kliknięciem w legendę) */
S.calTypes = (() => { try { const v = JSON.parse(localStorage.getItem('calTypes')); if (Array.isArray(v) && v.length) return new Set(v); } catch { /* brak */ } return new Set(['meeting']); })();
const calTypeOf = (ev) => (ev.type === 'meeting-nonote' ? 'meeting' : ev.type);
/** Numer tygodnia ISO 8601 (jak w polskich kalendarzach: tydzień zaczyna się w poniedziałek, 1. tydzień zawiera 4 stycznia) */
function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - y0) / 864e5 + 1) / 7);
}
async function renderCalendar(v) {
  const m = S.calMonth;
  const first = new Date(m.getFullYear(), m.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const end = new Date(start); end.setDate(start.getDate() + 42);
  const f = S.calFilter;
  const events = (await api(`/api/calendar?${new URLSearchParams({ from: start.getTime(), to: end.getTime(), scope: f.scope === 'mine' ? 'mine' : '', owner: f.owner, bok: f.bok })}`)).filter((ev) => S.calTypes.has(calTypeOf(ev)));
  const byDay = new Map();
  events.forEach((ev) => { const d = new Date(ev.at); const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(ev); });
  const today = new Date(); const t = Date.now();
  const absF = typeof hubAbsFor === 'function' ? await hubAbsFor(f) : null;
  const chip = (ev) => {
    const cls = { meeting: 'meet', reminder: 'rem', task: 'task', goal: 'goal' }[ev.type] || '';
    const ic = ev.type === 'meeting' && (ev.shared || ev.invited) ? '👥' : { meeting: '🤝', reminder: '⏰', task: '✓', goal: '🎯' }[ev.type] || '';
    return `<span class="chip ${cls} ${ev.at < t ? 'past' : ''}" data-cev='${esc(JSON.stringify({ type: ev.type, id: ev.id, clientId: ev.clientId }))}' title="${esc(ev.title)}${ev.clientName ? ' · ' + esc(ev.clientName) : ''}${ev.ownerId && ev.ownerId !== S.me.id ? ' · ' + esc(userName(ev.ownerId)) : ''}"><i>${ic} </i>${ev.ownerId && ev.ownerId !== S.me.id ? `<b class="ownr">${esc(initials(userName(ev.ownerId)))}</b> ` : ''}${ev.type === 'goal' ? '' : hm(ev.at)}<span class="cn"> ${esc(ev.clientName || ev.title)}</span></span>`;
  };
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    if (i === 35 && d.getMonth() !== m.getMonth()) break;
    if (i % 7 === 0) { const wk = isoWeek(d); cells += `<div class="cal-wk ${wk === isoWeek(today) && Math.abs(d - today) < 7 * 864e5 ? 'now' : ''}" title="Tydzień ${wk}">${wk}</div>`; }
    const items = byDay.get(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`) || [];
    cells += `<div class="cal-day ${d.getMonth() !== m.getMonth() ? 'other' : ''} ${d.toDateString() === today.toDateString() ? 'today' : ''} ${absF ? absF.cls(d) : ''}" data-day="${d.getTime()}">
      <span class="num">${d.getDate()}</span>${absF ? absF.html(d) : ''}${items.slice(0, 4).map(chip).join('')}${items.length > 4 ? `<span class="chip more">+${items.length - 4}</span>` : ''}</div>`;
  }
  const monthEnd = new Date(m.getFullYear(), m.getMonth() + 1, 1).getTime();
  const upcoming = f.agenda === 'month' ? events.filter((e) => e.at >= m.getTime() && e.at < monthEnd) : events.filter((e) => e.at >= t).slice(0, 25);
  S.calEvents = events;
  v.innerHTML = `
    <div class="toolbar">
      <button class="btn sm" data-cal="prev">‹</button><button class="btn sm" data-cal="today">Dziś</button><button class="btn sm" data-cal="next">›</button>
      <h2 class="cal-title">${m.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })} <small class="cal-wkt">tyg. ${isoWeek(start)}–${isoWeek(new Date(start.getTime() + ((cells.match(/class="cal-day/g) || []).length - 1) * 864e5))} · dziś tydzień ${isoWeek(today)}</small></h2>
      <div class="seg"><button data-calf="scope" data-v="mine" class="${f.scope === 'mine' ? 'on' : ''}">Mój</button><button data-calf="scope" data-v="all" class="${f.scope !== 'mine' && !f.owner && !f.bok ? 'on' : ''}">Wszyscy</button></div>
      <label class="chip-sel ${f.owner ? 'on' : ''}"><span>Opiekun</span><select data-calsel="owner">${userOpts(f.owner, (u) => u.role !== 'bok', 'wszyscy')}</select></label>
      <label class="chip-sel ${f.bok ? 'on' : ''}"><span>Opiekun BOK</span><select data-calsel="bok">${userOpts(f.bok, (u) => u.role === 'bok' || u.role === 'admin', 'wszyscy')}</select></label>
      <span class="spacer"></span>
      <button class="btn sm" data-cal="sync">🔄 Synchronizacja</button>
      ${canEditSection(S.view) ? '<button class="btn pri" data-cal="add">＋ Dodaj</button>' : ''}
    </div>
    ${(() => {
      const mine = f.scope === 'mine' && !f.owner && !f.bok;
      const who = f.owner && f.bok ? `${userName(Number(f.owner))} + BOK ${userName(Number(f.bok))}` : f.owner ? userName(Number(f.owner)) : f.bok ? `${userName(Number(f.bok))} (BOK)` : 'wszyscy';
      return mine ? '<div class="cal-who">📅 <b>Mój kalendarz</b> <span class="m small">· kalendarz innych osób: „Wszyscy” albo wybierz osobę w polu „Opiekun”</span></div>'
        : `<div class="cal-who other">👁 Oglądasz kalendarz: <b>${esc(who)}</b> <button class="btn sm" data-cal="mine">↩ wróć do mojego</button></div>`;
    })()}
    <div class="cal-wrap">
      <div class="card glass cal-card">
        <div class="cal-grid"><div class="cal-dow cal-wkh" title="Numer tygodnia">tydz.</div>${['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd'].map((x) => `<div class="cal-dow">${x}</div>`).join('')}${cells}</div>
        <div class="cal-legend">${[['meeting', 'meet', '🤝 spotkania'], ['reminder', 'rem', '⏰ przypomnienia'], ['task', 'task', '✓ zadania'], ['goal', 'goal', '🎯 cele']].map(([k, c, l]) => `<button type="button" class="chip ${c} caltype ${S.calTypes.has(k) ? '' : 'off'}" data-caltype="${k}" title="${S.calTypes.has(k) ? 'Ukryj' : 'Pokaż'} w kalendarzu">${l}</button>`).join('')}${canEditSection(S.view) ? '<span class="m">Dotknij dnia, aby zaplanować spotkanie.</span>' : ''}</div>
      </div>
      <div class="card glass agenda"><div class="ch"><div class="seg"><button data-calf="agenda" data-v="" class="${f.agenda !== 'month' ? 'on' : ''}">Nadchodzące</button><button data-calf="agenda" data-v="month" class="${f.agenda === 'month' ? 'on' : ''}">Cały miesiąc</button></div></div>
        ${upcoming.length && canEditSection(S.view) ? `<div class="agbulk"><label class="chk"><input type="checkbox" data-agall ${upcoming.every((ev) => S.csel?.has(evKey(ev))) ? 'checked' : ''}> zaznacz wszystkie</label><span class="spacer"></span><button class="btn sm danger" data-agdel ${S.csel?.size ? '' : 'hidden'}>🗑 Usuń zaznaczone (${S.csel?.size || 0})</button></div>` : ''}
        ${upcoming.map((ev) => `<div class="ev ${S.csel?.has(evKey(ev)) ? 'msel' : ''}" data-cev='${esc(JSON.stringify({ type: ev.type, id: ev.id, clientId: ev.clientId, src: ev.src }))}'>${canEditSection(S.view) ? `<input type="checkbox" class="mchk" data-agchk="${esc(evKey(ev))}" ${S.csel?.has(evKey(ev)) ? 'checked' : ''}>` : ''}
          <div class="when">${esc(fmtWhen(ev.at, false))}<small>${hm(ev.at)} · tydz. ${isoWeek(new Date(ev.at))}</small></div>
          <div class="ev-b"><b>${{ meeting: '🤝', reminder: '⏰', task: '✓', goal: '🎯' }[ev.type] || ''} ${esc(ev.title)}</b><span>${esc(ev.clientName || ev.listTitle || '')}${ev.location ? ' · ' + esc(ev.location) : ''}</span></div></div>`).join('') || '<p class="m pad">Brak zaplanowanych terminów.</p>'}
      </div>
    </div>`;
}
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view')) return;
  const ct = e.target.closest('[data-caltype]');
  if (ct) {
    const k = ct.dataset.caltype;
    if (S.calTypes.has(k)) { if (S.calTypes.size > 1) S.calTypes.delete(k); } else S.calTypes.add(k);
    try { localStorage.setItem('calTypes', JSON.stringify([...S.calTypes])); } catch { /* prywatne okno */ }
    return renderView();
  }
  const c = e.target.closest('[data-cal]');
  if (c) {
    const m = S.calMonth; const a = c.dataset.cal;
    if (a === 'prev') S.calMonth = new Date(m.getFullYear(), m.getMonth() - 1, 1);
    else if (a === 'next') S.calMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    else if (a === 'today') { const d = new Date(); S.calMonth = new Date(d.getFullYear(), d.getMonth(), 1); }
    else if (a === 'mine') { S.calFilter = { ...S.calFilter, scope: 'mine', owner: '', bok: '' }; } else if (a === 'sync') return googleDialog();
    else if (a === 'add') return eventDialog({});
    return renderView();
  }
  const cf = e.target.closest('[data-calf]');
  if (cf) { S.calFilter[cf.dataset.calf] = cf.dataset.v; if (cf.dataset.calf === 'scope') { S.calFilter.owner = ''; S.calFilter.bok = ''; } return renderView(); }
  if (e.target.closest('[data-agchk],[data-agall]')) return;
  if (e.target.closest('[data-agdel]')) {
    const list = [...S.csel].map((k) => { const [type, src, id] = k.split(':'); return { type, src, id: Number(id) }; });
    return bulkDeleteEvents(list, () => S.csel.clear());
  }
  const ce = e.target.closest('[data-cev]');
  if (ce) {
    e.stopPropagation();
    const ev = JSON.parse(ce.dataset.cev);
    if (ev.type === 'meeting') return openMeeting(ev.id);
    if (ev.clientId) return openClient(ev.clientId);
    const s = S.cfg.sections.find((x) => x.type === 'tasks'); if (s) go(s.id);
    return;
  }
  const day = e.target.closest('.cal-day');
  if (day && canEditSection(S.view)) eventDialog({ day: Number(day.dataset.day) });
});
const evKey = (ev) => `${ev.type}:${ev.src || ''}:${ev.id}`;
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.matches?.('[data-mchk]')) { S.msel ||= new Set(); const id = Number(t.dataset.mchk); t.checked ? S.msel.add(id) : S.msel.delete(id); t.closest('.mcard').classList.toggle('msel', t.checked); const b = document.getElementById('mdel'); if (b) { b.hidden = !S.msel.size; b.textContent = `🗑 Usuń zaznaczone (${S.msel.size})`; } return; }
  if (t.matches?.('[data-agchk]')) { S.csel ||= new Set(); t.checked ? S.csel.add(t.dataset.agchk) : S.csel.delete(t.dataset.agchk); t.closest('.ev').classList.toggle('msel', t.checked); const b = document.querySelector('[data-agdel]'); if (b) { b.hidden = !S.csel.size; b.textContent = `🗑 Usuń zaznaczone (${S.csel.size})`; } return; }
  if (t.matches?.('[data-agall]')) { S.csel ||= new Set(); document.querySelectorAll('[data-agchk]').forEach((x) => (t.checked ? S.csel.add(x.dataset.agchk) : S.csel.delete(x.dataset.agchk))); return renderView(); }
});
/** Usuwanie wielu terminów naraz (spotkania, przypomnienia, zadania, cele) */
async function bulkDeleteEvents(list, done) {
  if (!list.length) return toast('Nic nie zaznaczono', true);
  const n = (t) => list.filter((x) => x.type === t).length;
  const parts = [[n('meeting'), 'spotkań'], [n('reminder'), 'przypomnień'], [n('task'), 'zadań'], [n('goal'), 'celów']].filter(([c]) => c).map(([c, l]) => `${c} ${l}`).join(', ');
  if (!(await confirmDialog(`Usunąć ${parts}? Znikną też z kalendarza (i z Kalendarza Google, jeśli jest połączony). Tego nie da się cofnąć.`, `Usuń (${list.length})`))) return;
  let ok = 0; let bad = 0;
  for (const x of list) {
    const url = x.type === 'meeting' ? `/api/lists/${x.id}` : x.type === 'reminder' ? `/api/reminders/${x.id}` : x.src === 'client' ? `/api/checklist/${x.id}` : `/api/list-items/${x.id}`;
    try { await api(url, { method: 'DELETE' }); ok++; } catch { bad++; }
  }
  done?.(); S.listsAt = 0; S.detail?.clear?.();
  toast(`Usunięto: ${ok}${bad ? ` · bez uprawnień lub już usunięte: ${bad}` : ''}`, !!bad && !ok);
  renderView(); refreshBell();
}
document.addEventListener('change', (e) => { const s = e.target.closest('[data-calsel]'); if (s) { S.calFilter[s.dataset.calsel] = s.value; if (s.value) S.calFilter.scope = 'all'; renderView(); } });

/* ================= Dodawanie: spotkanie / przypomnienie / zadanie ================= */
const DURATIONS = [[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 godz.'], [90, '1,5 godz.'], [120, '2 godz.'], [180, '3 godz.'], [240, '4 godz.'], [480, 'cały dzień (8 godz.)']];
const MEET_REMIND = [[0, 'bez przypomnienia'], [10, '10 min przed'], [15, '15 min przed'], [30, '30 min przed'], [60, '1 godz. przed'], [120, '2 godz. przed'], [1440, '1 dzień przed']];
async function eventDialog({ day, clientId, type = 'meet', openAfter = false }) {
  await loadClients();
  await loadLists();
  const base = day ? new Date(day) : new Date();
  if (day) base.setHours(10, 0, 0, 0); else if (!openAfter) { base.setDate(base.getDate() + 1); base.setHours(10, 0, 0, 0); }
  const todoLists = S.lists.filter((l) => l.kind === 'todo' && !l.notebook && l.ownerId === S.me.id);
  const m = modal(day ? `Dodaj – ${base.toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' })}` : 'Dodaj', `
    <div class="seg full" role="tablist">
      <label><input type="radio" name="type" value="meet" ${type === 'meet' ? 'checked' : ''}> 🤝 Spotkanie</label>
      <label><input type="radio" name="type" value="rem" ${type === 'rem' ? 'checked' : ''}> ⏰ Przypomnienie</label>
      <label><input type="radio" name="type" value="task" ${type === 'task' ? 'checked' : ''}> ✓ Zadanie</label>
    </div>
    <label class="field"><span>Klient</span><select name="client">${clientOpts(clientId, '— wybierz klienta z listy —')}</select></label>
    <label class="field"><span>Kiedy</span><input type="datetime-local" name="when" value="${toLocalInput(base)}" required></label>
    <div data-only="meet">
      <div class="grid2"><label class="field"><span>Czas trwania</span><select name="duration">${optList(DURATIONS, 60)}</select></label>
      <label class="field"><span>Powiadomienie push</span><select name="mremind">${optList(MEET_REMIND, 30)}</select></label></div>
      <label class="field"><span>Tytuł (opcjonalnie)</span><input name="title" maxlength="200" placeholder="np. Prezentacja próbek"></label>
      <label class="field"><span>Miejsce (opcjonalnie)</span><input name="location" maxlength="300" placeholder="adres klienta, Teams…"></label>
      ${inviteFieldHtml([])}
    </div>
    <div data-only="rem"><label class="field"><span>Czego dotyczy</span><input name="rtitle" maxlength="300" placeholder="np. Zadzwonić w sprawie oferty"></label></div>
    <div data-only="task">
      <label class="field"><span>Zadanie *</span><input name="ttext" maxlength="500" placeholder="np. Przygotować cennik"></label>
      <div class="grid2"><label class="field"><span>Przypomnienie</span><select name="tremind">${optList(REMIND_OPTS, 1440)}</select></label>
      <label class="field"><span>Gdzie zapisać</span><select name="tlist"><option value="client">u klienta (jego zadania)</option>${todoLists.map((l) => `<option value="${l.id}">lista: ${esc(l.title)}</option>`).join('')}</select></label></div>
    </div>`, {
    submit: 'Zapisz',
    onSubmit: async (fd) => {
      const when = new Date(fd.get('when'));
      if (isNaN(when)) throw new Error('Wybierz datę i godzinę');
      const cid = Number(fd.get('client')) || null;
      const t = fd.get('type');
      if (t === 'rem') {
        if (!cid) throw new Error('Przypomnienie musi być przypięte do klienta – wybierz go z listy.');
        await api(`/api/clients/${cid}/reminders`, { method: 'POST', body: { title: fd.get('rtitle').trim() || 'Przypomnienie', remindAt: when.toISOString() } });
        toast('Przypomnienie zapisane ⏰');
      } else if (t === 'task') {
        const text = fd.get('ttext').trim();
        if (!text) throw new Error('Wpisz treść zadania');
        const remind = fd.get('tremind') === '' ? null : Number(fd.get('tremind'));
        const where = fd.get('tlist');
        if (where === 'client') {
          if (!cid) throw new Error('Wybierz klienta albo listę zadań');
          await api(`/api/clients/${cid}/checklist`, { method: 'POST', body: { text, dueAt: when.toISOString(), remindBefore: remind } });
        } else await api(`/api/lists/${where}/items`, { method: 'POST', body: { text, clientId: cid, dueAt: when.toISOString(), remindBefore: remind } });
        S.listsAt = 0;
        toast('Zadanie zapisane ✓');
      } else {
        const client = cid && S.clients.find((c) => c.id === cid);
        const title = fd.get('title').trim() || `Spotkanie${client ? ' – ' + client.name : ''}`;
        const r = await api(`/api/ws/${S.me.id}/meetings`, { method: 'POST', body: { title, clientId: cid, meetingAt: when.toISOString(), durationMin: Number(fd.get('duration')), location: fd.get('location').trim(), remindBefore: Number(fd.get('mremind')), attendees: fd.getAll('att').map(Number) } });
        S.listsAt = 0;
        toast(fd.getAll('att').length ? `Spotkanie zaplanowane 🤝 · wysłano zaproszenia: ${fd.getAll('att').length}` : 'Spotkanie zaplanowane 🤝');
        if (openAfter) setTimeout(() => openMeeting(r.id), 100);
      }
      maybeAskPush();
      S.clientsAt = 0;
      if (cid && S.detail.has(cid)) refreshClient(cid);
      if (!openAfter) renderView();
    },
  });
  const sync = () => {
    const t = m.form.querySelector('input[name=type]:checked').value;
    m.form.querySelectorAll('[data-only]').forEach((el) => { el.hidden = el.dataset.only !== t; });
  };
  m.form.querySelectorAll('input[name=type]').forEach((r) => r.addEventListener('change', sync));
  sync();
}

/* ================= Zadania: okna list i notatników ================= */
S.taskFilter = { mode: 'all', client: '', owner: '', bok: '' };
function itemVisible(i) {
  const f = S.taskFilter;
  if (f.mode === 'overdue' && !(!i.done && i.dueAt && i.dueAt < Date.now())) return false;
  if (f.client && i.clientId !== Number(f.client)) return false;
  if (f.owner || f.bok) {
    const c = i.clientId && S.clients.find((x) => x.id === i.clientId);
    if (!c) return false;
    if (f.owner && c.ownerId !== Number(f.owner)) return false;
    if (f.bok && c.bokId !== Number(f.bok)) return false;
  }
  return true;
}
async function renderTasks(v, sec) {
  await Promise.all([loadLists(), loadClients(), sec.type === 'board' ? loadBoard('private') : null]);
  const secId = sec.type === 'board' ? sec.id : null;
  const wins = S.lists.filter((l) => l.kind === 'todo' && l.ownerId === S.me.id && (l.sectionId || null) === secId).sort((a, b) => a.position - b.position || a.id - b.id);
  const meetings = S.lists.filter((l) => l.kind === 'meeting').sort((a, b) => (b.meetingAt || 0) - (a.meetingAt || 0));
  const f = S.taskFilter;
  const filtering = f.mode !== 'all' || f.client || f.owner || f.bok;
  const boardPart = sec.type === 'board' ? `<div class="sec-h"><h3>📌 Karteczki</h3><span class="m">Tablica widoczna tylko dla Ciebie</span></div>
    ${boardToolbarHtml('private', canEditSection(sec.id))}<div data-board="private">${boardGridHtml('private')}</div>
    <div class="sec-h"><h3>✓ Listy zadań i notatniki</h3></div>` : '';
  v.innerHTML = `${boardPart}
    <div class="toolbar">
      <div class="seg"><button data-tf="mode" data-v="all" class="${f.mode === 'all' ? 'on' : ''}">Wszystkie</button><button data-tf="mode" data-v="overdue" class="${f.mode === 'overdue' ? 'on' : ''}">Po terminie</button></div>
      <label class="chip-sel ${f.client ? 'on' : ''}"><span>Klient</span><select data-tsel="client">${clientOpts(f.client, 'wszyscy')}</select></label>
      <label class="chip-sel ${f.owner ? 'on' : ''}"><span>Opiekun</span><select data-tsel="owner">${userOpts(f.owner, (u) => u.role !== 'bok', 'wszyscy')}</select></label>
      <label class="chip-sel ${f.bok ? 'on' : ''}"><span>Opiekun BOK</span><select data-tsel="bok">${userOpts(f.bok, (u) => u.role === 'bok' || u.role === 'admin', 'wszyscy')}</select></label>
      <span class="spacer"></span>
      <button class="btn sm" data-tnew="notebook">＋ Notatnik</button><button class="btn pri" data-tnew="todo">＋ Lista zadań</button>
    </div>
    <div class="wins">
      ${wins.map((l) => winHtml(l, filtering)).join('')}
      <button class="win add glass" data-tnew="todo">＋ Nowe okno (lista zadań lub notatnik)</button>
    </div>
    ${sec.type === 'tasks' ? `<div class="sec-h"><h3>🤝 Spotkania</h3><span class="m">${IS_APP ? 'Dotknij spotkania, aby rozwinąć checklistę na cały ekran.' : 'Checklista i notatki ze spotkań.'}</span><span class="spacer"></span>
      <button class="btn sm" data-mbulk="all">☑ Zaznacz wszystkie</button><button class="btn sm" data-mbulk="past">☑ Zaznacz minione</button>
      <button class="btn sm danger" data-mbulk="del" id="mdel" ${S.msel?.size ? '' : 'hidden'}>🗑 Usuń zaznaczone (${S.msel?.size || 0})</button>
      <button class="btn sm pri" data-tnew="meeting">＋ Nowe spotkanie</button></div>
    <div class="meet-list">${meetings.map(meetCardHtml).join('') || '<div class="empty card glass">Brak spotkań.</div>'}</div>` : ''}`;
}
function winHtml(l, filtering) {
  if (l.notebook) {
    return `<div class="win glass" data-list="${l.id}">
      <div class="win-h"><span class="wi">📝</span><input class="win-title" data-lt value="${esc(l.title)}" maxlength="200" aria-label="Nazwa okna">
        ${IS_APP ? '<button class="icon-btn" data-l="full" title="Pełny ekran">⛶</button>' : ''}<button class="icon-btn del" data-l="del-list" title="Usuń okno">✕</button></div>
      <textarea class="nb-area" data-lnote placeholder="Notatki…">${esc(l.note)}</textarea>
      <div class="m small" data-saved="${l.id}">${l.updatedAt ? 'Zapisano ' + fmtDT(l.updatedAt) : ''}</div>
    </div>`;
  }
  const items = l.items.filter((i) => !filtering || itemVisible(i));
  const done = l.items.filter((i) => i.done).length;
  return `<div class="win glass" data-list="${l.id}">
    <div class="win-h"><span class="wi">✓</span><input class="win-title" data-lt value="${esc(l.title)}" maxlength="200" aria-label="Nazwa listy">
      <span class="pill grey" data-lcount="${l.id}">${done}/${l.items.length}</span>
      ${IS_APP ? '<button class="icon-btn" data-l="full" title="Pełny ekran">⛶</button>' : ''}<button class="icon-btn del" data-l="del-list" title="Usuń listę">✕</button></div>
    <ul class="tasks" data-litems="${l.id}">${items.map((i) => litemHtml(i, true)).join('') || `<li class="m">${filtering ? 'Brak zadań spełniających filtr.' : 'Pusto – dopisz pierwsze zadanie.'}</li>`}</ul>
    ${listAddForm(l.id)}
  </div>`;
}
function litemHtml(i, canEdit) {
  const od = !i.done && i.dueAt && i.dueAt < Date.now();
  const c = i.clientId && S.clients.find((x) => x.id === i.clientId);
  const ro = !canEdit;
  return `<li class="${i.done ? 'done' : ''} ${i.color ? 'col-' + i.color : ''}" data-litem="${i.id}">
    <input type="checkbox" data-l="check" ${i.done ? 'checked' : ''} ${ro ? 'disabled' : ''}>
    <button class="dot ${i.color ? 'c-' + i.color : ''}" ${ro ? 'disabled' : 'data-l="color"'} title="${esc(i.color ? S.cfg.colors[i.color] : 'Kolor')}"></button>
    <span class="tx" ${ro ? '' : 'contenteditable="true" data-l="text"'}>${esc(i.text)}</span>
    <span class="tmeta">
      ${c ? `<button class="pill blue" ${ro ? 'disabled' : 'data-l="client"'}>👤 ${esc(c.name)}</button>` : ro ? '' : '<button class="icon-btn" data-l="client" title="Przypisz klienta">👤</button>'}
      ${i.dueAt ? `<button class="pill ${od ? 'red' : 'grey'}" ${ro ? 'disabled' : 'data-l="due"'}>📅 ${esc(fmtWhen(i.dueAt))}${i.remindBefore !== null && i.remindBefore !== undefined ? ' · ⏰' : ''}</button>` : ro ? '' : '<button class="icon-btn" data-l="due" title="Termin i przypomnienie">📅</button>'}
      ${ro ? '' : `<button class="icon-btn ${i.note ? 'has' : ''}" data-l="note" title="Notatka">📝</button><button class="icon-btn del" data-l="del" title="Usuń">✕</button>`}
    </span>
    ${i.note || S.noteOpen?.has(i.id) ? `<textarea class="item-note" data-l="note-text" ${ro ? 'readonly' : ''} placeholder="Krótka notatka…">${esc(i.note)}</textarea>` : ''}
  </li>`;
}
function listAddForm(listId, big) {
  return `<form class="inline-add ${big ? 'big' : ''}" data-ladd="${listId}">
    <input name="text" placeholder="Dopisz zadanie…" maxlength="500" enterkeyhint="send" autocomplete="off">
    ${big ? '' : `<select name="client" title="Klient">${clientOpts('', '👤 klient')}</select><input type="datetime-local" name="due" title="Termin"><select name="remind" title="Przypomnienie">${optList(REMIND_OPTS, '')}</select>`}
    <button class="btn ${big ? 'pri' : 'sm'}" aria-label="Dodaj">＋</button></form>`;
}
function meetCardHtml(l) {
  const done = l.items.filter((i) => i.done).length;
  const c = l.clientId && S.clients.find((x) => x.id === l.clientId);
  const sel = S.msel?.has(l.id);
  return `<div class="mcard glass ${sel ? 'msel' : ''}" data-meet="${l.id}">
    ${l.canEdit !== false ? `<input type="checkbox" class="mchk" data-mchk="${l.id}" ${sel ? 'checked' : ''} aria-label="Zaznacz">` : ''}
    <div class="mc-h"><b>${esc(l.title)}</b><span class="m">${fmtWhen(l.meetingAt)}${c ? ' · ' + esc(c.name) : ''}${l.location ? ' · ' + esc(l.location) : ''}</span></div>
    <span class="pill grey">${done}/${l.items.length}</span><button class="btn sm ${IS_APP ? 'pri' : ''}">${IS_APP ? '⛶ Otwórz' : 'Szczegóły'}</button></div>`;
}
const findList = (id) => S.lists.find((l) => l.id === id) || (S.fullData?.id === id ? S.fullData : null);
async function reloadList(id) {
  const l = await api(`/api/lists/${id}`);
  const i = S.lists.findIndex((x) => x.id === id);
  if (i >= 0) S.lists[i] = l; else if (l.kind !== 'goals') S.lists.push(l);
  if (S.fullData?.id === id) S.fullData = l;
  return l;
}
function rerenderListItems(id) {
  const l = findList(id);
  if (!l) return;
  const filtering = S.taskFilter.mode !== 'all' || S.taskFilter.client || S.taskFilter.owner || S.taskFilter.bok;
  document.querySelectorAll(`[data-litems="${id}"]`).forEach((ul) => {
    const inFull = !!ul.closest('.fs');
    const items = inFull ? l.items : l.items.filter((i) => !filtering || itemVisible(i));
    ul.innerHTML = items.map((i) => litemHtml(i, l.canEdit !== false)).join('') || '<li class="m">Pusto – dopisz pierwsze zadanie.</li>';
  });
  document.querySelectorAll(`[data-lcount="${id}"]`).forEach((el) => (el.textContent = `${l.items.filter((i) => i.done).length}/${l.items.length}`));
}

document.addEventListener('click', (e) => { if (e.target.closest('.fs-backdrop')) closeFull(); });
document.addEventListener('click', async (e) => {
  const inView = e.target.closest('#view, .fs');
  if (!inView) return;
  const tf = e.target.closest('[data-tf]');
  if (tf) { S.taskFilter[tf.dataset.tf] = tf.dataset.v; return renderView(); }
  const tn = e.target.closest('[data-tnew]');
  if (tn) {
    const k = tn.dataset.tnew;
    if (k === 'meeting') return eventDialog({ type: 'meet', openAfter: true });
    const sec = sectionById(S.view);
    const title = await promptDialog(k === 'notebook' ? 'Nowy notatnik' : 'Nowa lista zadań', 'Nazwa okna', k === 'notebook' ? 'Notatki' : 'Do zrobienia');
    if (title === null) return;
    await api('/api/lists', { method: 'POST', body: { kind: k, title, sectionId: sec?.type === 'board' ? sec.id : null } });
    S.listsAt = 0; return renderView();
  }
  if (e.target.closest('[data-mchk]')) return; // zaznaczanie – bez otwierania
  const mb = e.target.closest('[data-mbulk]');
  if (mb) {
    S.msel ||= new Set();
    const mine = S.lists.filter((l) => l.kind === 'meeting' && l.canEdit !== false);
    if (mb.dataset.mbulk === 'all') { const allOn = mine.every((l) => S.msel.has(l.id)); mine.forEach((l) => (allOn ? S.msel.delete(l.id) : S.msel.add(l.id))); return renderView(); }
    if (mb.dataset.mbulk === 'past') { mine.filter((l) => (l.meetingAt || 0) < Date.now()).forEach((l) => S.msel.add(l.id)); return renderView(); }
    if (mb.dataset.mbulk === 'del') return bulkDeleteEvents([...S.msel].map((id) => ({ type: 'meeting', id })), () => { S.msel.clear(); S.listsAt = 0; });
  }
  const mc = e.target.closest('[data-meet]');
  if (mc) return openMeeting(Number(mc.dataset.meet));
  const t = e.target.closest('[data-l]');
  if (!t) return;
  const listEl = t.closest('[data-list]');
  if (!listEl) return;
  const lid = Number(listEl.dataset.list);
  const l = findList(lid);
  const li = t.closest('[data-litem]');
  const item = li && l?.items.find((x) => x.id === Number(li.dataset.litem));
  const a = t.dataset.l;
  try {
    if (a === 'full') return openFull(lid);
    if (a === 'exit-full') return closeFull();
    if (a === 'del-list') {
      if (!(await confirmDialog(`Usunąć okno „${l.title}” razem z zawartością?`))) return;
      await api(`/api/lists/${lid}`, { method: 'DELETE' }); S.listsAt = 0;
      if (S.full === lid) closeFull(); return renderView();
    }
    if (a === 'color') { const next = COLORS[COLORS.indexOf(item.color) + 1] || ''; await api(`/api/list-items/${item.id}`, { method: 'PATCH', body: { color: next } }); item.color = next; return rerenderListItems(lid); }
    if (a === 'del') { await api(`/api/list-items/${item.id}`, { method: 'DELETE' }); l.items = l.items.filter((x) => x !== item); return rerenderListItems(lid); }
    if (a === 'note') { S.noteOpen ||= new Set(); S.noteOpen.has(item.id) ? S.noteOpen.delete(item.id) : S.noteOpen.add(item.id); rerenderListItems(lid); return document.querySelector(`[data-litem="${item.id}"] .item-note`)?.focus(); }
    if (a === 'due') return dueDialog(item, async (b) => { await api(`/api/list-items/${item.id}`, { method: 'PATCH', body: b }); await reloadList(lid); rerenderListItems(lid); });
    if (a === 'client') {
      await loadClients();
      return modal('Klient zadania', `<label class="field"><span>Klient</span><select name="c">${clientOpts(item.clientId, '— bez klienta —')}</select></label>`, {
        onSubmit: async (fd) => { const cid = Number(fd.get('c')) || null; await api(`/api/list-items/${item.id}`, { method: 'PATCH', body: { clientId: cid } }); item.clientId = cid; rerenderListItems(lid); },
      });
    }
    if (a === 'rsvp') {
      await api(`/api/lists/${lid}/rsvp`, { method: 'POST', body: { status: t.dataset.v } });
      S.fullData = await api(`/api/lists/${lid}`); renderFull(); S.listsAt = 0;
      return toast(t.dataset.v === 'accepted' ? '✅ Potwierdzono udział – organizator dostał informację' : '❌ Odrzucono zaproszenie – organizator dostał informację');
    }
    if (a === 'invite') {
      const cur = (S.fullData?.attendees || []).map((x) => x.userId);
      return modal('Uczestnicy spotkania', inviteFieldHtml(cur, true), {
        submit: 'Zapisz',
        onSubmit: async (fd) => {
          const ids = fd.getAll('att').map(Number); const added = ids.filter((x) => !cur.includes(x)).length;
          await api(`/api/lists/${lid}`, { method: 'PATCH', body: { attendees: ids } });
          S.fullData = await api(`/api/lists/${lid}`); renderFull(); S.listsAt = 0;
          toast(added ? `Wysłano zaproszenia: ${added}` : 'Zapisano uczestników');
        },
      });
    }
    if (a === 'del-meeting') {
      if (!(await confirmDialog(`Usunąć spotkanie „${l.title}” razem z checklistą i notatkami?`))) return;
      await api(`/api/lists/${lid}`, { method: 'DELETE' }); S.listsAt = 0; closeFull(); toast('Usunięto spotkanie'); return;
    }
    if (a === 'to-client') {
      if (!l.clientId) throw new Error('Najpierw wybierz klienta spotkania.');
      const r = await api(`/api/lists/${lid}/to-client`, { method: 'POST', body: { target: t.dataset.target } });
      toast(r.copied ? `Przeniesiono ${r.copied} pkt do ${t.dataset.target === 'goals' ? 'celów' : 'zadań'} klienta` : 'Brak niezrobionych punktów');
      if (S.detail.has(l.clientId)) refreshClient(l.clientId);
    }
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  const ts = t.closest('[data-tsel]');
  if (ts && t.closest('#view')) { S.taskFilter[ts.dataset.tsel] = ts.value; return renderView(); }
  const listEl = t.closest('[data-list]');
  if (!listEl || !t.closest('#view, .fs')) return;
  const lid = Number(listEl.dataset.list);
  const l = findList(lid);
  try {
    if (t.dataset.l === 'check') {
      const item = l.items.find((x) => x.id === Number(t.closest('[data-litem]').dataset.litem));
      await api(`/api/list-items/${item.id}`, { method: 'PATCH', body: { done: t.checked } }); item.done = t.checked; rerenderListItems(lid);
    } else if (t.dataset.lt !== undefined) {
      const title = t.value.trim(); if (!title) { t.value = l.title; return; }
      await api(`/api/lists/${lid}`, { method: 'PATCH', body: { title } }); l.title = title; toast('Zmieniono nazwę');
    } else if (t.dataset.lf && t.dataset.lf !== 'note') {
      const key = t.dataset.lf;
      let val = t.value;
      if (key === 'meetingAt') val = t.value ? new Date(t.value).toISOString() : null;
      if (key === 'clientId') val = Number(t.value) || null;
      if (key === 'durationMin' || key === 'remindBefore') val = Number(t.value);
      await api(`/api/lists/${lid}`, { method: 'PATCH', body: { [key]: val } });
      await reloadList(lid);
      if (key === 'title') l.title = t.value;
    }
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  const listEl = t.closest('[data-list]');
  if (!listEl) return;
  const lid = Number(listEl.dataset.list);
  const l = findList(lid);
  if (!l) return;
  if (t.dataset.lnote !== undefined || t.dataset.lf === 'note') {
    l.note = t.value;
    save(`ln${lid}`, () => api(`/api/lists/${lid}`, { method: 'PATCH', body: { note: l.note } })
      .then(() => document.querySelectorAll(`[data-saved="${lid}"]`).forEach((s) => (s.textContent = 'Zapisano ' + fmtDT(Date.now()))))
      .catch((er) => toast(er.message, true)));
  } else if (t.dataset.l === 'note-text') {
    const item = l.items.find((x) => x.id === Number(t.closest('[data-litem]').dataset.litem));
    item.note = t.value;
    save(`lin${item.id}`, () => api(`/api/list-items/${item.id}`, { method: 'PATCH', body: { note: item.note } }).catch((er) => toast(er.message, true)));
  }
});
document.addEventListener('focusout', async (e) => {
  const t = e.target;
  if (t.dataset?.l !== 'text') return;
  const lid = Number(t.closest('[data-list]').dataset.list);
  const l = findList(lid);
  const item = l?.items.find((x) => x.id === Number(t.closest('[data-litem]').dataset.litem));
  if (!item) return;
  const text = t.textContent.trim();
  if (!text || text === item.text) { t.textContent = item.text; return; }
  try { await api(`/api/list-items/${item.id}`, { method: 'PATCH', body: { text } }); item.text = text; } catch (er) { toast(er.message, true); }
});
document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (!form.dataset.ladd) return;
  e.preventDefault();
  const lid = Number(form.dataset.ladd);
  const input = form.querySelector('input[name=text]');
  const text = input.value.trim();
  if (!text) return;
  const body = { text };
  if (form.client?.value) body.clientId = Number(form.client.value);
  if (form.due?.value) body.dueAt = new Date(form.due.value).toISOString();
  if (form.remind && form.remind.value !== '') body.remindBefore = Number(form.remind.value);
  input.value = '';
  input.focus();
  try {
    const item = await api(`/api/lists/${lid}/items`, { method: 'POST', body });
    findList(lid)?.items.push(item);
    rerenderListItems(lid);
    if (form.due) form.due.value = '';
    const body2 = form.closest('.fs')?.querySelector('.fs-body');
    if (body2) body2.scrollTop = body2.scrollHeight;
  } catch (er) { input.value = text; toast(er.message, true); }
});

/* ================= Pełny ekran (aplikacja) / panel boczny (przeglądarka) ================= */
async function openMeeting(id) {
  try {
    await loadClients();
    S.fullData = await api(`/api/lists/${id}`);
    openFull(id);
  } catch (er) { toast(er.message, true); }
}
function openFull(id) {
  flushSaves();
  S.full = id;
  if (!S.fullData || S.fullData.id !== id) S.fullData = S.lists.find((l) => l.id === id);
  renderFull();
  setTimeout(() => document.querySelector('.fs .inline-add input')?.focus(), 60);
}
function closeFull() {
  flushSaves();
  S.full = null; S.fullData = null;
  document.getElementById('fs-root').innerHTML = '';
  document.body.classList.remove('fs-open');
  S.listsAt = 0;
  const sec = sectionById(S.view);
  if (sec && ['tasks', 'board', 'calendar', 'dashboard'].includes(sec.type)) renderView();
}
function renderFull() {
  const root = document.getElementById('fs-root');
  const l = S.fullData;
  if (!l) { root.innerHTML = ''; return; }
  const ro = l.canEdit === false;
  const done = l.items.filter((i) => i.done).length;
  const c = l.clientId && S.clients.find((x) => x.id === l.clientId);
  const meet = l.kind === 'meeting';
  const sro = meet && l.canSchedule === false; // zaproszony: termin i uczestników zmienia organizator
  root.innerHTML = `${IS_APP ? '' : '<div class="fs-backdrop" data-l="exit-full"></div>'}
  <div class="fs ${IS_APP ? '' : 'as-panel'} glass-strong" data-list="${l.id}">
    <div class="fs-head">
      <button class="icon-btn fs-close" data-l="exit-full" aria-label="Zamknij">✕</button>
      <div class="fs-title">
        ${meet && !ro && !sro ? `<input class="fs-title-input" data-lf="title" value="${esc(l.title)}" maxlength="200">` : l.notebook ? `<input class="fs-title-input" data-lt value="${esc(l.title)}">` : !meet && !ro ? `<input class="fs-title-input" data-lt value="${esc(l.title)}">` : `<b>${esc(l.title)}</b>`}
        ${meet ? `<details class="fs-details" ${IS_APP ? '' : 'open'}><summary>${fmtWhen(l.meetingAt)}${c ? ' · ' + esc(c.name) : ''}${l.location ? ' · ' + esc(l.location) : ''}</summary>
          <div class="fs-meta">
            <input type="datetime-local" data-lf="meetingAt" value="${l.meetingAt ? toLocalInput(l.meetingAt) : ''}" ${ro || sro ? 'disabled' : ''}>
            <select data-lf="durationMin" ${ro || sro ? 'disabled' : ''}>${optList(DURATIONS, l.durationMin || 60)}</select>
            <select data-lf="clientId" ${ro || sro ? 'disabled' : ''}>${clientOpts(l.clientId, '— bez klienta —')}</select>
            <input data-lf="location" value="${esc(l.location || '')}" placeholder="Miejsce" ${ro || sro ? 'readonly' : ''}>
            <select data-lf="remindBefore" ${ro || sro ? 'disabled' : ''}>${optList(MEET_REMIND, l.remindBefore ?? 30)}</select>
            <a class="btn sm" href="/api/lists/${l.id}/ics">📅 Dodaj do kalendarza</a>
          </div></details>${meetPeopleHtml(l)}` : ''}
      </div>
      ${l.notebook ? '' : `<span class="pill grey" data-lcount="${l.id}">${done}/${l.items.length}</span>`}
      ${meet && !ro && !sro ? '<button class="icon-btn del" data-l="del-meeting" title="Usuń spotkanie">🗑</button>' : ''}
    </div>
    <div class="fs-body">
      ${l.notebook ? `<textarea class="nb-area big" data-lf="note" placeholder="Notatki…">${esc(l.note)}</textarea>` : `
      <ul class="tasks big" data-litems="${l.id}">${l.items.map((i) => litemHtml(i, !ro)).join('') || '<li class="m">Pusto – dopisz pierwszy punkt.</li>'}</ul>
      ${meet ? `<details class="fs-notes" ${l.note ? 'open' : ''}><summary>📝 Notatki ze spotkania</summary><textarea data-lf="note" ${ro ? 'readonly' : ''} placeholder="Ustalenia, kontakty…">${esc(l.note)}</textarea></details>
        ${ro ? '' : `<div class="btn-row"><button class="btn sm" data-l="to-client" data-target="checklist">→ Niezrobione do zadań klienta</button><button class="btn sm" data-l="to-client" data-target="goals">→ Niezrobione do celów klienta</button></div>`}` : ''}`}
    </div>
    ${ro || l.notebook ? '' : `<div class="fs-foot">${listAddForm(l.id, true)}</div>`}
  </div>`;
  document.body.classList.add('fs-open');
}

/* ---------- Zaproszenia na spotkania (wspólne wydarzenia) ---------- */
/** pole „Zaproś osoby”: lista użytkowników z zaznaczaniem */
function inviteFieldHtml(selected, open) {
  const users = (S.cfg.users || []).filter((u) => u.id !== S.me.id);
  if (!users.length) return '';
  const sel = new Set(selected);
  return `<details class="invite" ${open || sel.size ? 'open' : ''}><summary>👥 Zaproś osoby <span class="m small">– dostaną zaproszenie i przypomnienie o spotkaniu</span></summary>
    <input class="invite-q" placeholder="Szukaj osoby…" data-invite-q>
    <div class="invite-list">${users.map((u) => `<label class="chk" data-invite-name="${esc(fold(u.name))}"><input type="checkbox" name="att" value="${u.id}" ${sel.has(u.id) ? 'checked' : ''}> ${avatar(u.id)} <span>${esc(u.name)}</span></label>`).join('')}</div></details>`;
}
document.addEventListener('input', (e) => {
  if (!e.target.matches?.('[data-invite-q]')) return;
  const q = fold(e.target.value.trim());
  e.target.closest('.invite').querySelectorAll('[data-invite-name]').forEach((l) => { l.hidden = q && !l.dataset.inviteName.includes(q) && !l.querySelector('input').checked; });
});
/** uczestnicy w szczegółach spotkania + odpowiedź na zaproszenie */
function meetPeopleHtml(l) {
  const att = l.attendees || [];
  if (!att.length && l.canSchedule === false) return '';
  const st = { accepted: ['✅', 'będzie'], declined: ['❌', 'nie będzie'], invited: ['❓', 'jeszcze nie odpowiedział(a)'] };
  return `<div class="meet-people">
    <span class="mp-h">👥 Uczestnicy:</span>
    <span class="mp-chip org" title="organizator">${avatar(l.ownerId)} ${esc(l.owner || userName(l.ownerId))} <small>organizator</small></span>
    ${att.map((a) => `<span class="mp-chip ${a.status}" title="${esc(a.name)} – ${st[a.status][1]}">${st[a.status][0]} ${esc(a.name)}</span>`).join('')}
    ${l.canSchedule !== false ? `<button class="btn sm" data-l="invite">${att.length ? '✎ Zmień' : '＋ Zaproś osoby'}</button>` : ''}
    ${l.myStatus ? `<span class="mp-rsvp">${l.myStatus === 'invited' ? '<b>Zaproszenie:</b> ' : ''}<button class="btn sm ${l.myStatus === 'accepted' ? 'pri' : ''}" data-l="rsvp" data-v="accepted">✅ Będę</button><button class="btn sm ${l.myStatus === 'declined' ? 'danger' : ''}" data-l="rsvp" data-v="declined">❌ Nie będę</button></span>` : ''}
  </div>`;
}
