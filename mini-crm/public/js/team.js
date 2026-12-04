'use strict';
/* ================= Zespół: widok wszystkich osób (np. dla prezesa) ================= */
S.team = { days: 7, data: null, feedType: '' };
const FEED_IC = { note: '📝', bok: '🎧', meeting: '🤝', offer: '📄', complaint: '⚑' };
const FEED_NAMES = [['', 'wszystko'], ['note', '📝 notatki'], ['bok', '🎧 BOK'], ['meeting', '🤝 spotkania'], ['offer', '📄 oferty'], ['complaint', '⚑ reklamacje']];

async function renderTeam(v) {
  await loadClients();
  const d = S.team.data = await api(`/api/team?days=${S.team.days}`);
  const ppl = d.people.filter((p) => !p.parentId || p.clients || p.meetings.length || p.notes);
  const total = (k) => ppl.reduce((a, p) => a + (typeof p[k] === 'number' ? p[k] : p[k].length), 0);
  const ago = (ms) => (ms ? fmtAgo(ms) : 'brak aktywności');
  const privNote = d.private ? '<p class="m small">🔒 Treść notatek klientów oraz zadania i przypomnienia innych osób widzi tylko dana osoba – tutaj są liczby, spotkania, oferty i reklamacje.</p>' : '';
  v.innerHTML = `
    <div class="toolbar"><div class="seg">${[[1, 'Dziś'], [7, '7 dni'], [30, '30 dni']].map(([n, l]) => `<button data-tmd="${n}" class="${S.team.days === n ? 'on' : ''}">${l}</button>`).join('')}</div>
      <span class="m small">Spotkania: najbliższe ${d.days === 1 ? 'dziś' : d.days + ' dni'} · notatki, oferty i odbyte spotkania: ostatnie ${d.days === 1 ? '24 godz.' : d.days + ' dni'}</span></div>
    ${privNote}<div class="kpis tkpis">
      <div class="kpi glass"><b>${total('clients')}</b><span>klientów</span></div>
      <div class="kpi glass"><b>${total('meetings')}</b><span>spotkań zaplanowanych</span></div>
      <div class="kpi glass"><b>${total('meetingsDone')}</b><span>spotkań odbytych</span></div>
      <div class="kpi glass"><b>${total('notes')}</b><span>notatek</span></div>
      <div class="kpi glass"><b>${total('offers')}</b><span>ofert</span></div>
      <div class="kpi glass ${total('overdue') ? 'red' : ''}"><b>${total('overdue')}</b><span>zaległości</span></div>
    </div>
    <div class="team-grid">
      <div class="tcards">${ppl.map((p) => `<div class="tcard glass" data-tu="${p.id}">
        <div class="tc-h">${avatar(p.id, false)}<div class="grow"><b>${esc(p.name)}</b> ${typeof absBadge === 'function' ? absBadge(p.id) : ''}<small>${esc(ROLE_NAMES[p.role] || p.role)} · ${esc(ago(p.lastActive))}</small></div>
          ${p.route ? '<span class="pill green" title="W trasie">🚗 w trasie</span>' : ''}${p.overdue ? `<span class="pill red" title="Zaległe zadania i przypomnienia">⚠ ${p.overdue}</span>` : ''}</div>
        <div class="tc-s"><span><b>${p.clients}</b>klientów</span><span><b>${p.leads}</b>potencjalnych</span>${p.bokClients ? `<span><b>${p.bokClients}</b>jako BOK</span>` : ''}<span><b>${p.meetingsDone}</b>spotkań odbytych</span><span><b>${p.notes}</b>notatek</span><span><b>${p.offers}</b>ofert</span></div>
        <div class="tc-m">${p.meetings.slice(0, 4).map((m) => `<button class="link tmeet" data-tmeet="${m.id}">🤝 <b>${esc(fmtWhen(m.at))}</b> ${esc(m.clientName || m.title)}${m.city ? ` <span class="m">· ${esc(m.city)}</span>` : ''}</button>`).join('') || '<span class="m small">Brak zaplanowanych spotkań.</span>'}
          ${p.meetings.length > 4 ? `<span class="m small">…i ${p.meetings.length - 4} kolejnych</span>` : ''}</div>
        <div class="tc-f"><button class="btn sm" data-tgo="calendar">▤ Kalendarz</button><button class="btn sm" data-tgo="clients">☰ Klienci</button></div>
      </div>`).join('')}</div>
      <div class="card glass tfeed"><div class="ch"><h3>Co się dzieje</h3><select data-tft>${optList(d.private ? FEED_NAMES.filter(([k]) => ['', 'meeting', 'offer', 'complaint'].includes(k)) : FEED_NAMES, S.team.feedType)}</select></div>
        <div id="tfeed">${teamFeedHtml()}</div></div>
    </div>`;
}
function teamFeedHtml() {
  const list = S.team.data.feed.filter((f) => !S.team.feedType || f.type === S.team.feedType);
  return list.map((f) => `<div class="tf" ${f.clientId ? `data-tcl="${f.clientId}"` : ''} ${f.meetingId ? `data-tmeet="${f.meetingId}"` : ''}>
    <span class="tf-i">${FEED_IC[f.type] || '•'}</span><div class="grow"><b>${esc(f.user)}</b>${f.clientName ? ` · <span class="tf-c">${esc(f.clientName)}</span>` : ''}<br><span class="m">${esc(f.text)}</span></div><small class="m">${esc(fmtAgo(f.at))}</small></div>`).join('')
    || '<p class="m pad">Brak zdarzeń.</p>';
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#view') || document.body.dataset.view !== 'team') return;
  const d = e.target.closest('[data-tmd]'); if (d) { S.team.days = Number(d.dataset.tmd); return renderView(); }
  const m = e.target.closest('[data-tmeet]'); if (m) return openMeeting(Number(m.dataset.tmeet));
  const c = e.target.closest('[data-tcl]'); if (c) return openClient(Number(c.dataset.tcl));
  const g = e.target.closest('[data-tgo]');
  if (g) {
    const uid = g.closest('[data-tu]').dataset.tu;
    if (g.dataset.tgo === 'calendar') { const s = S.cfg.sections.find((x) => x.type === 'calendar'); if (!s) return toast('Brak dostępu do kalendarza', true); S.calFilter = { ...(S.calFilter || {}), scope: 'all', owner: uid, bok: '' }; return go(s.id); }
    const s = S.cfg.sections.find((x) => x.type === 'clients'); if (!s) return toast('Brak dostępu do klientów', true);
    S.filters[s.id] = { ...filtersFor(s.id), owner: uid }; return go(s.id);
  }
});
document.addEventListener('change', (e) => {
  if (e.target.matches?.('[data-tft]')) { S.team.feedType = e.target.value; const h = document.getElementById('tfeed'); if (h) h.innerHTML = teamFeedHtml(); }
});
