'use strict';
/* ================= Projekty: własne (zespół CRM) + od kierownictwa (Panel centralny) ================= */
S.proj = { own: [], hub: [], general: [], people: [], open: null };
const PJ_DAY = (s) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : '');
const pjToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const pjIsPanel = (id) => !!S.proj.people.find((u) => u.id === id)?.panel;
const pjName = (id) => S.proj.people.find((u) => u.id === id)?.name || userName(id) || '?';
const pjAv = (id) => avatar(id) || `<span class="av s" style="background:#7a828e" title="${esc(pjName(id))}">${esc(initials(pjName(id)))}</span>`;
function pjProgress(p) {
  // średnia z etapów: etap zakończony = 100%, inaczej odsetek zrobionych zadań w etapie
  if (!p.stages.length) return 0;
  const one = (s) => (s.done ? 1 : (s.tasks || []).length ? s.tasks.filter((t) => t.done).length / s.tasks.length : 0);
  return Math.round((p.stages.reduce((a, s) => a + one(s), 0) / p.stages.length) * 100);
}
const pjStageDone = (s) => s.done || ((s.tasks || []).length > 0 && s.tasks.every((t) => t.done));
const pjCur = (p) => p.stages.findIndex((s) => !pjStageDone(s));
const pjFind = (id) => (String(id)[0] === 'h' ? S.proj.hub.find((p) => p.id === id) : S.proj.own.find((p) => String(p.id) === String(id)));
async function pjLoad() { const j = await api('/api/projects'); S.proj.own = j.own; S.proj.hub = j.hub; S.proj.general = j.general || []; S.proj.people = j.people; }

async function renderProjects(v, sec) {
  v.innerHTML = '<div class="empty card glass">Wczytywanie…</div>';
  await pjLoad();
  pjDraw(v, sec);
}
function pjDraw(v = document.getElementById('view'), sec = sectionById(S.view)) {
  if (!v) return;
  const p = S.proj.open ? pjFind(S.proj.open) : null;
  if (p) return pjDetail(v, p, sec);
  S.proj.open = null;
  const can = levelOf(sec.id) !== 'none'; // własne projekty może zakładać każdy z dostępem do sekcji (także „podgląd”)
  const card = (p) => {
    const pr = pjProgress(p); const c = pjCur(p); const late = p.end && p.end < pjToday() && pr < 100;
    const ppl = p.kind === 'hub' ? (p.mineIds || []) : pjPeopleOf(p);
    return `<article class="pj-card card glass" data-pj="${esc(p.id)}" tabindex="0">
      <div class="pj-top">${p.kind === 'hub' ? `<span class="pill blue" title="Projekt z Panelu centralnego">od: ${esc(p.by || 'kierownictwo')}</span>` : p.mine ? `<span class="pill green">mój projekt</span>${p.members.some(pjIsPanel) ? '<span class="pill blue" title="Udostępniony kierownictwu w Panelu centralnym">📁 kierownictwo widzi</span>' : ''}` : `<span class="pill grey" title="Zostałeś zaproszony do tego projektu">👥 organizuje: ${esc(pjName(p.ownerId))}</span>`}
        ${p.end ? `<span class="pill ${late ? 'red' : 'grey'}">🏁 ${esc(PJ_DAY(p.end))}</span>` : ''}</div>
      <h3>${esc(p.name)}</h3>${p.goal ? `<p class="muted small pj-goal">${esc(p.goal)}</p>` : ''}
      <div class="pj-bar"><i style="width:${pr}%"></i></div>
      <div class="pj-foot"><span class="small">${pr}% · ${c < 0 ? (p.stages.length ? 'wszystkie etapy zakończone' : 'brak etapów') : `etap ${c + 1} z ${p.stages.length}: <b>${esc(p.stages[c].name)}</b>`}</span>
        <span class="pj-avs">${ppl.slice(0, 6).map(pjAv).join('')}</span></div>
    </article>`;
  };
  const hub = S.proj.hub; const own = S.proj.own;
  v.innerHTML = `<div class="toolbar"><p class="muted small" style="margin:0">Projekty z etapami, terminami i zadaniami. Swój projekt widzisz Ty i osoby, które do niego dodasz.</p><span class="spacer"></span>
      ${can ? '<button class="btn pri" data-pj-new>＋ Nowy projekt</button>' : ''}</div>
    ${hub.length ? `<h2 class="pj-h">Od kierownictwa <small class="muted">(Panel centralny · tylko podgląd)</small></h2><div class="pj-grid">${hub.map(card).join('')}</div>` : ''}
    <h2 class="pj-h">Projekty zespołu</h2>
    <div class="pj-grid">${own.map(card).join('') || `<div class="empty card glass">Nie masz jeszcze projektów.${can ? ' Kliknij „＋ Nowy projekt”, żeby założyć pierwszy.' : ''}</div>`}</div>
    ${pjIdeasHtml(PJ_GEN())}`;
}
function pjDetail(v, p, sec) {
  const hub = p.kind === 'hub'; const edit = !hub && canEditSection(sec.id);
  const pr = pjProgress(p); const cur = pjCur(p); const today = pjToday();
  const fileLink = (f) => (hub ? `/api/project-files/h/${encodeURIComponent(f.key)}?inline=1` : `/api/project-files/${f.id}?inline=1`);
  const stage = (s, i) => {
    const done = pjStageDone(s); const late = s.due && s.due < today && !done;
    const who = hub ? [...(s.who || []).map(pjAv), ...(s.whoNames || []).filter((n) => !(s.who || []).some((id) => pjName(id) === n)).map((n) => `<span class="pill grey">${esc(n)}</span>`)].join('') : (s.who || []).map(pjAv).join('');
    const task = (t, j) => { const oc = PJ_OC[t.o || (t.done ? 'done' : '')] || PJ_OC['']; const canRep = hub ? !!t.mine : (t.who === S.me.id || p.mine || S.me.isAdmin);
      return `<li class="pjt-t ${t.done ? 'done' : ''} ${t.o === 'wont' ? 'wont' : ''}">${edit && t.o !== 'half' && t.o !== 'wont' ? `<label class="chk"><input type="checkbox" data-pj-task="${i}:${j}" ${t.done ? 'checked' : ''}> <span>${esc(t.t)}</span></label>` : `<span class="pj-tk">${oc[1]} ${esc(t.t)}</span>`}
      ${t.who || t.whoName ? `<span class="small muted">→ ${esc(t.who ? pjName(t.who) : t.whoName)}</span>` : ''}${t.o === 'half' || t.o === 'wont' ? `<span class="pill ${oc[2]}">${oc[0]}</span>` : ''}
      ${canRep ? `<button type="button" class="pjt-rep" data-pj-rep="${i}:${j}" title="Wpisz, co się wydarzyło, i ustaw stan zadania">📝 ${(t.notes || []).length ? 'notatki (' + t.notes.filter((n) => n.body).length + ')' : 'raport'}</button>` : (t.notes || []).some((n) => n.body) ? `<button type="button" class="pjt-rep" data-pj-rep="${i}:${j}">💬 ${t.notes.filter((n) => n.body).length}</button>` : ''}${edit ? `<button type="button" class="pjt-x" data-pj-tdel="${i}:${j}" title="Usuń zadanie">✕</button>` : ''}
      ${(t.notes || []).filter((n) => n.body).slice(-1).map((n) => `<div class="pjt-note">„${esc(n.body.length > 140 ? n.body.slice(0, 140) + '…' : n.body)}” <span class="muted">– ${esc(n.name || '')}, ${esc(fmtDT(n.at))}</span></div>`).join('')}</li>`; };
    return `<li class="pjt-s ${done ? 'done' : ''} ${i === cur ? 'cur' : ''}">
      <div class="pjt-row"><span class="pj-num">${done ? '✓' : i + 1}</span><b class="pjt-n" title="${esc(s.desc || '')}">${esc(s.name)}</b>${i === cur ? '<span class="pill orange">trwa</span>' : ''}
        <span class="pjt-d ${late ? 'late' : ''}">${s.due ? `do ${esc(PJ_DAY(s.due))}` : 'bez terminu'}</span>${(s.tasks || []).length ? `<span class="small muted">${s.tasks.filter((t) => t.done).length}/${s.tasks.length}</span>` : ''}
        ${who ? `<span class="pj-avs">${who}</span>` : ''}<span class="pjt-act">${edit ? `<label class="pjt-b" title="Dołącz plik do etapu">📎<input type="file" multiple hidden data-pj-file="${i}"></label><button class="pjt-b" data-pj-sedit="${i}" title="Edytuj etap">✎</button>` : ''}</span></div>
      ${s.desc ? `<div class="pjt-desc">${esc(s.desc)}</div>` : ''}
      ${(s.files || []).length ? `<div class="pjt-files">${s.files.map((f, k) => `<span class="pjt-f"><a href="${fileLink(f)}" target="_blank" rel="noopener">📄 ${esc(f.name)}</a>${edit ? `<button class="pjt-x" data-pj-fdel="${i}:${k}" title="Usuń plik">✕</button>` : ''}</span>`).join('')}</div>` : ''}
      <ul>${(s.tasks || []).map(task).join('')}
      ${hub && (s.tasks || []).some((t) => t.who === S.me.id && !t.done) ? '<li class="pjt-t small muted">Przy swoim zadaniu kliknij 📝 – ustaw stan (wykonane, w połowie, nie wykonam) i napisz, co się wydarzyło. Kierownictwo zobaczy to w panelu.</li>' : ''}
      ${edit ? `<li class="pjt-t pjt-add"><details><summary>+ zadanie</summary><form class="pj-tadd" data-pj-tadd="${i}"><input name="t" placeholder="Dopisz zadanie do etapu" maxlength="300"><select name="who"><option value="">— kto —</option>${pjPeopleOf(p).map((id) => `<option value="${id}">${esc(pjName(id))}</option>`).join('')}</select><button class="btn sm">Dodaj</button></form></details>
        <label class="chk small"><input type="checkbox" data-pj-sdone="${i}" ${s.done ? 'checked' : ''}> etap zakończony</label></li>` : ''}</ul>
    </li>`;
  };
  v.innerHTML = `<div class="toolbar"><button class="btn" data-pj-back>← Wszystkie projekty</button><span class="spacer"></span>
      ${edit ? '<button class="btn" data-pj-edit>Edytuj projekt</button><button class="btn" data-pj-sadd>＋ Etap</button>' : ''}
      ${!hub && (p.mine || S.me.isAdmin) ? '<button class="btn danger" data-pj-del>Usuń</button>' : ''}</div>
    <div class="pj-head card glass">
      <div class="pj-top">${hub ? `<span class="pill blue">od: ${esc(p.by || 'kierownictwo')} · Panel centralny</span>` : `<span class="pill grey">organizuje: ${esc(pjName(p.ownerId))}</span>${p.members.some(pjIsPanel) ? '<span class="pill blue">📁 udostępniony kierownictwu</span>' : ''}`}${p.end ? `<span class="pill ${p.end < today && pr < 100 ? 'red' : 'grey'}">🏁 koniec: ${esc(PJ_DAY(p.end))}</span>` : ''}</div>
      <h2>${esc(p.name)}</h2>${p.goal ? `<p><b>Cel:</b> ${esc(p.goal)}</p>` : ''}${p.note ? `<p class="pj-desc">${esc(p.note)}</p>` : ''}
      ${hub && (p.goals || []).length ? `<ul class="pj-tasks">${p.goals.map((g) => `<li class="${g.done ? 'done' : ''}"><span class="pj-tk">${g.done ? '✅' : '🎯'} ${esc(g.t)}</span></li>`).join('')}</ul>` : ''}
      <div class="pj-bar big"><i style="width:${pr}%"></i></div><p class="small muted" style="margin:4px 0 0">${pr}% gotowe${!hub ? ` · w projekcie: ${pjPeopleOf(p).map((id) => esc(pjName(id))).join(', ')}${p.members.some(pjIsPanel) ? ` · podgląd: ${p.members.filter(pjIsPanel).map((id) => esc(pjName(id))).join(', ')} (Panel centralny)` : ''}` : ''}</p>
      ${!hub && !p.mine ? `<p class="small" style="margin:6px 0 0">👥 Uczestniczysz w projekcie organizowanym przez <b>${esc(pjName(p.ownerId))}</b>.</p>` : ''}
      ${hub ? '<p class="small muted" style="margin:6px 0 0">Projekt prowadzi kierownictwo w Panelu centralnym. Tutaj tylko go podglądasz; terminy i etapy zmienia kierownictwo.</p>' : ''}</div>
    <div class="pj-tree card glass"><div class="pjt-root">🎯 <b>${esc(p.name)}</b>${p.goal ? `<span class="small muted">cel: ${esc(p.goal)}</span>` : ''}</div>
      <ul>${p.stages.map(stage).join('') || '<li class="pjt-t muted small">Projekt nie ma jeszcze etapów.</li>'}${p.end ? `<li class="pjt-s pjt-goal"><div class="pjt-row"><span class="pj-num">★</span><b>${esc(p.goal || 'Koniec projektu')}</b><span class="pjt-d">do ${esc(PJ_DAY(p.end))}</span></div></li>` : ''}</ul></div>
    ${pjIdeasHtml(p)}`;
}
const pjPeopleOf = (p) => [...new Set([p.ownerId, ...p.members])].filter((id) => id && !pjIsPanel(id));
function pjPeoplePicker(name, sel, list = S.proj.people.map((u) => u.id)) {
  return `<div class="pj-pick">${list.map((id) => `<label class="chk"><input type="checkbox" name="${name}" value="${id}" ${sel.includes(id) ? 'checked' : ''}> ${esc(pjName(id))}</label>`).join('') || '<span class="muted small">Brak osób.</span>'}</div>`;
}
async function pjSave(p, patch) {
  const body = { name: p.name, goal: p.goal, note: p.note, end: p.end, members: p.members, stages: p.stages, ...patch };
  const r = await api(`/api/projects/${p.id}`, { method: 'PUT', body });
  const i = S.proj.own.findIndex((x) => x.id === p.id); if (i >= 0) S.proj.own[i] = r;
  pjDraw(); return r;
}
function pjForm(p) {
  const me = S.me.id; const others = S.proj.people.filter((u) => !u.panel).map((u) => u.id).filter((id) => id !== (p ? p.ownerId : me));
  const boss = S.proj.people.filter((u) => u.panel).map((u) => u.id);
  modal(p ? 'Edytuj projekt' : 'Nowy projekt', `
    <label class="field"><span>Nazwa</span><input name="name" required maxlength="200" value="${esc(p?.name || '')}"></label>
    <label class="field"><span>Główny cel</span><input name="goal" maxlength="1000" value="${esc(p?.goal || '')}"></label>
    <label class="field"><span>Planowany koniec</span><input type="date" name="end" value="${esc(p?.end || '')}"></label>
    ${p ? '' : '<label class="field"><span>Etapy (każdy w osobnej linii)</span><textarea name="stages" rows="4" placeholder="np.\nPrzygotowanie oferty\nSpotkanie z klientem\nWdrożenie"></textarea></label>'}
    <label class="field"><span>Notatka</span><textarea name="note" rows="3" maxlength="4000">${esc(p?.note || '')}</textarea></label>
    ${!p || p.mine ? `<div class="field"><span>👥 Zaproś osoby z zespołu (nie musisz nikogo)</span><small class="muted" style="display:block;margin:2px 0 6px">Zaproszeni widzą projekt w swoich Projektach, mogą go współtworzyć i dostają powiadomienie, że organizujesz projekt.</small>${pjPeoplePicker('members', p?.members || [], others)}</div>
    ${boss.length ? `<div class="field"><span>📁 Udostępnij kierownictwu (Panel centralny)</span><small class="muted" style="display:block;margin:2px 0 6px">Kierownictwo zobaczy w panelu, że zaczynasz ten projekt (tylko podgląd: etapy, zadania i postęp) i dostanie powiadomienie. Bez zaznaczenia projekt widzi tylko zespół projektu.</small>${pjPeoplePicker('members', p?.members || [], boss)}</div>` : ''}` : ''}`,
  { submit: p ? 'Zapisz' : 'Utwórz projekt', wide: true, onSubmit: async (fd) => {
    const o = { name: String(fd.get('name') || '').trim(), goal: String(fd.get('goal') || '').trim(), end: fd.get('end') || null, note: String(fd.get('note') || '').trim() };
    if (!o.name) throw new Error('Podaj nazwę projektu');
    if (!p || p.mine) o.members = fd.getAll('members').map(Number);
    if (p) { await pjSave(p, o); toast('Zapisano projekt'); return; }
    o.stages = String(fd.get('stages') || '').split('\n').map((x) => x.trim()).filter(Boolean).map((name) => ({ name, who: [], tasks: [] }));
    const r = await api('/api/projects', { method: 'POST', body: o });
    S.proj.own.unshift(r); S.proj.open = String(r.id); pjDraw(); toast('Projekt utworzony');
  } });
}
function pjStageForm(p, i) {
  const s = i == null ? { name: '', desc: '', due: '', who: [] } : p.stages[i];
  const m = modal(i == null ? 'Nowy etap' : `Edytuj etap ${i + 1}`, `
    <label class="field"><span>Nazwa etapu</span><input name="name" required maxlength="200" value="${esc(s.name)}"></label>
    <label class="field"><span>Termin</span><input type="date" name="due" value="${esc(s.due || '')}"></label>
    <label class="field"><span>Opis</span><textarea name="desc" rows="3" maxlength="2000">${esc(s.desc || '')}</textarea></label>
    <div class="field"><span>Odpowiedzialni</span>${pjPeoplePicker('who', s.who || [], pjPeopleOf(p))}</div>
    ${i == null ? '' : '<button type="button" class="btn danger sm" data-pj-sdel>Usuń etap</button>'}`,
  { submit: 'Zapisz', onSubmit: async (fd) => {
    const o = { name: String(fd.get('name') || '').trim(), due: fd.get('due') || null, desc: String(fd.get('desc') || '').trim(), who: fd.getAll('who').map(Number) };
    if (!o.name) throw new Error('Podaj nazwę etapu');
    const st = p.stages.map((x) => ({ ...x }));
    if (i == null) st.push({ ...o, tasks: [], done: false }); else st[i] = { ...st[i], ...o };
    await pjSave(p, { stages: st }); toast('Zapisano etap');
  } });
  m.form.querySelector('[data-pj-sdel]')?.addEventListener('click', async () => {
    m.close(); if (!(await confirmDialog(`Usunąć etap „${s.name}” razem z jego zadaniami?`))) return;
    await pjSave(p, { stages: p.stages.filter((_, k) => k !== i) }); toast('Usunięto etap');
  });
}
document.addEventListener('click', async (e) => {
  if (!document.body.dataset.view || document.body.dataset.view !== 'projects') return;
  const t = e.target.closest('[data-pj],[data-pj-new],[data-pj-back],[data-pj-edit],[data-pj-sadd],[data-pj-sedit],[data-pj-del],[data-pj-tdel],[data-pj-fdel],[data-pj-rep]'); if (!t) return;
  const d = t.dataset; const p = S.proj.open ? pjFind(S.proj.open) : null;
  try {
    if (d.pj !== undefined) { S.proj.open = d.pj; pjDraw(); window.scrollTo(0, 0); return; }
    if (d.pjNew !== undefined) return pjForm(null);
    if (d.pjBack !== undefined) { S.proj.open = null; await pjLoad(); return pjDraw(); }
    if (!p) return;
    if (d.pjEdit !== undefined) return pjForm(p);
    if (d.pjSadd !== undefined) return pjStageForm(p, null);
    if (d.pjSedit !== undefined) return pjStageForm(p, +d.pjSedit);
    if (d.pjDel !== undefined) { if (!(await confirmDialog(`Usunąć projekt „${p.name}”? Zniknie u wszystkich osób w projekcie.`))) return; await api(`/api/projects/${p.id}`, { method: 'DELETE' }); S.proj.own = S.proj.own.filter((x) => x !== p); S.proj.open = null; pjDraw(); return toast('Projekt usunięty'); }
    if (d.pjFdel) { const [i, k] = d.pjFdel.split(':').map(Number); const f = p.stages[i].files[k]; if (!(await confirmDialog(`Usunąć plik „${f.name}”?`))) return; const st = p.stages.map((x) => ({ ...x, files: [...(x.files || [])] })); st[i].files.splice(k, 1); await pjSave(p, { stages: st }); api(`/api/project-files/${f.id}`, { method: 'DELETE' }).catch(() => {}); return toast('Plik usunięty'); }
    if (d.pjRep) { const [i, j] = d.pjRep.split(':').map(Number); return pjTaskReport(p, i, j); }
    if (d.pjTdel) { const [i, j] = d.pjTdel.split(':').map(Number); const st = p.stages.map((x) => ({ ...x, tasks: [...(x.tasks || [])] })); st[i].tasks.splice(j, 1); await pjSave(p, { stages: st }); }
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('.pj-card')) e.target.click(); });
document.addEventListener('change', async (e) => {
  if (e.target.matches?.('input[data-pj-file]') && e.target.files.length) {
    const inp = e.target; const p = pjFind(S.proj.open); if (!p) return; const i = +inp.dataset.pjFile;
    const fd = new FormData(); [...inp.files].forEach((f) => fd.append('files', f));
    try { toast('Wysyłam pliki…'); const list = await api(`/api/projects/${p.id}/files`, { method: 'POST', body: fd }); const st = p.stages.map((x) => ({ ...x, files: [...(x.files || [])] })); st[i].files.push(...list); await pjSave(p, { stages: st }); toast(list.length > 1 ? `Dodano ${list.length} pliki` : 'Plik dodany do etapu'); } catch (er) { toast(er.message, true); }
    return;
  }
  const t = e.target; if (!t.matches?.('[data-pj-task],[data-pj-sdone]')) return;
  const p = pjFind(S.proj.open); if (!p) return;
  const st = p.stages.map((x) => ({ ...x, tasks: (x.tasks || []).map((y) => ({ ...y })) }));
  if (t.dataset.pjTask) { const [i, j] = t.dataset.pjTask.split(':').map(Number); st[i].tasks[j].done = t.checked ? Date.now() : null; }
  else st[+t.dataset.pjSdone].done = t.checked;
  try { await pjSave(p, { stages: st }); } catch (er) { toast(er.message, true); }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest?.('[data-pj-tadd]'); if (!f) return; e.preventDefault();
  const p = pjFind(S.proj.open); if (!p) return;
  const txt = f.t.value.trim(); if (!txt) return;
  const i = +f.dataset.pjTadd; const who = Number(f.who.value) || null;
  const st = p.stages.map((x) => ({ ...x, tasks: [...(x.tasks || [])] }));
  st[i].tasks.push({ t: txt, who, done: null, by: S.me.id });
  if (who && !(st[i].who || []).includes(who)) st[i].who = [...(st[i].who || []), who];
  try { await pjSave(p, { stages: st }); toast(who ? `Dodano zadanie dla: ${pjName(who)}` : 'Dodano zadanie'); } catch (er) { toast(er.message, true); }
});

/* ---------- Raport do zadania: stan + notatki osoby z zadania ---------- */
const PJ_OC = { '': ['Jeszcze nie', '⬜', 'grey'], done: ['Wykonane', '✅', 'green'], half: ['W połowie', '🌓', 'orange'], wont: ['Nie wykonam', '⛔', 'red'] };
function pjTaskReport(p, i, j) {
  const t = p.stages[i].tasks[j]; const hub = p.kind === 'hub'; const canRep = hub ? !!t.mine : (t.who === S.me.id || p.mine || S.me.isAdmin);
  const cur = t.o || (t.done ? 'done' : '');
  const hist = (t.notes || []).map((n) => `<div class="pjt-h"><b>${esc(n.name || '')}</b> <span class="small muted">${esc(fmtDT(n.at))}</span>${n.o !== undefined && n.o !== '' && PJ_OC[n.o] ? ` <span class="pill ${PJ_OC[n.o][2]}">${PJ_OC[n.o][1]} ${PJ_OC[n.o][0]}</span>` : ''}${n.body ? `<div>${esc(n.body)}</div>` : ''}</div>`).join('');
  modal(t.t, `<p class="small muted" style="margin-top:0">Etap ${i + 1}: ${esc(p.stages[i].name)}${t.who || t.whoName ? ` · dla: ${esc(t.who ? pjName(t.who) : t.whoName)}` : ''}</p>
    ${canRep ? `<div class="field"><span>Stan zadania</span><div class="pjt-oc">${Object.entries(PJ_OC).map(([k, [n, ic]]) => `<label><input type="radio" name="o" value="${k}" ${k === cur ? 'checked' : ''}><span>${ic} ${n}</span></label>`).join('')}</div></div>
    <label class="field"><span>Notatka – co się wydarzyło (opcjonalnie)</span><textarea name="note" rows="3" maxlength="2000" placeholder="np. klient chce próbki do piątku, oferta wysłana, czekam na odpowiedź…"></textarea></label>` : ''}
    <div class="pjt-hist">${hist || '<p class="small muted">Brak notatek do tego zadania.</p>'}</div>`,
  canRep ? { submit: 'Zapisz', onSubmit: async (fd) => {
    const body = { outcome: fd.get('o') ?? cur, note: fd.get('note') || '' };
    if (hub) { const tid = t.hubTaskId; await api(`/api/hub-task/${tid}/report`, { method: 'POST', body }); }
    else await api(`/api/projects/${p.id}/task-report`, { method: 'POST', body: { ...body, s: i, k: j, t: t.t } });
    await pjReload(); toast(hub ? 'Zapisane – kierownictwo widzi to w panelu' : 'Zapisane');
  } } : { cancel: 'Zamknij' });
}

/* ---------- Pomysły przy projekcie (karteczki) ---------- */
const PJI_EMO = ['👍', '❤️', '🔥', '🤔', '💩'];
const PJI_ST = { new: ['Nowy', 'blue'], consider: ['Rozważamy', 'orange'], doing: ['Wdrażamy', 'green'], parked: ['Odłożony', 'grey'] };
const PJ_GEN = () => ({ kind: 'gen', id: 'g', stages: [], ideas: S.proj.general, name: 'Pomysły ogólne' });
const pjRef = (p) => (p.kind === 'gen' ? 'g' : p.kind === 'hub' ? p.id : `o${p.id}`); // id projektu z panelu to już „h…”
const pjIdeaFind = (p, id) => (p.ideas || []).find((x) => x.id === Number(id));
function pjIdeaCard(i, p) {
  const st = PJI_ST[i.status] || PJI_ST.new; const sg = i.stage != null && p.stages[i.stage];
  const cnt = (e) => i.reactions.filter((r) => r.emoji === e);
  return `<article class="bnote st-${esc(i.style || 'sticky')} nc-${esc(i.color)} pji ${i.status === 'parked' ? 'done' : ''}" data-pj-idea="${i.id}" tabindex="0">
    <div class="bn-meta"><span class="pill ${st[1]}">${st[0]}</span>${sg ? `<span class="small">etap ${i.stage + 1}: ${esc(sg.name)}</span>` : ''}</div>
    ${i.title ? `<h4>${esc(i.title)}</h4>` : ''}${i.body ? `<div class="bn-body">${esc(i.body)}</div>` : ''}
    ${i.statusNote ? `<div class="small pji-note">${esc(i.statusBy)}: ${esc(i.statusNote)}</div>` : ''}
    <footer><span class="pji-re">${PJI_EMO.map((e) => { const l = cnt(e); return `<button type="button" class="pji-r ${l.some((r) => r.userId === S.me.id) ? 'on' : ''}" data-pj-react="${i.id}|${e}" title="${esc(l.map((r) => r.name).join(', ') || 'Zareaguj')}">${e}${l.length ? ` ${l.length}` : ''}</button>`; }).join('')}</span>
      <span class="bn-by">${i.comments.length ? `💬 ${i.comments.length} · ` : ''}od: <b>${esc(i.author)}</b></span></footer></article>`;
}
function pjIdeasHtml(p) {
  const list = p.ideas || []; const open = list.filter((i) => i.status !== 'parked'); const parked = list.filter((i) => i.status === 'parked');
  const gen = p.kind === 'gen';
  return `<div class="pji-box card glass"><div class="pji-h"><h3>💡 ${gen ? 'Pomysły ogólne' : 'Pomysły'} <small class="muted">${list.length ? `(${list.length})` : ''}</small></h3>
      <span class="small muted">${gen ? 'Pomysł niezwiązany z projektem (np. promocja, nowy produkt, usprawnienie). Widzi go cała firma i kierownictwo w panelu.' : `Masz pomysł do projektu? Przyklej karteczkę. ${p.kind === 'hub' ? 'Kierownictwo zobaczy ją w panelu i odpowie.' : 'Zobaczą ją wszyscy w projekcie.'}`}</span><span class="spacer"></span><button class="btn sm pri" data-pj-inew>＋ Przyklej pomysł</button></div>
    <div class="pji-grid">${open.map((i) => pjIdeaCard(i, p)).join('') || '<p class="muted small">Jeszcze nikt nie przykleił pomysłu.</p>'}</div>
    ${parked.length ? `<details class="pji-parked"><summary class="small">Odłożone (${parked.length})</summary><div class="pji-grid">${parked.map((i) => pjIdeaCard(i, p)).join('')}</div></details>` : ''}</div>`;
}
async function pjReload() { const id = S.proj.open; await pjLoad(); S.proj.open = id; pjDraw(); }
function pjIdeaForm(p) {
  const m = modal(p.kind === 'gen' ? 'Nowy pomysł ogólny' : 'Nowy pomysł do projektu', `<label class="field"><span>Krótko: o co chodzi</span><input name="title" maxlength="200" required></label>
    <label class="field"><span>Opis (opcjonalnie)</span><textarea name="body" rows="4" maxlength="3000"></textarea></label>
    ${p.kind === 'gen' ? '' : `<label class="field"><span>Dotyczy</span><select name="stage"><option value="">całego projektu</option>${p.stages.map((s, i) => `<option value="${i}">etapu ${i + 1}: ${esc(s.name)}</option>`).join('')}</select></label>`}
    <div class="field"><span>Wygląd</span><div class="style-pick">${NOTE_STYLES.map(([k, l], n) => `<label><input type="radio" name="style" value="${k}" ${n ? '' : 'checked'}><span class="sp-prev st-${k} nc-yellow">Aa</span><small>${l}</small></label>`).join('')}</div></div>
    <div class="field"><span>Kolor</span><div class="color-pick">${NOTE_COLORS.map(([k, l], n) => `<label title="${l}"><input type="radio" name="color" value="${k}" ${n ? '' : 'checked'}><span class="sw nc-${k}"></span></label>`).join('')}</div></div>`,
  { submit: 'Przyklej', onSubmit: async (fd) => {
    const st = fd.get('stage') ?? '';
    await api(`/api/projects/${encodeURIComponent(pjRef(p))}/ideas`, { method: 'POST', body: { title: fd.get('title'), body: fd.get('body'), color: fd.get('color'), style: fd.get('style'), stage: st === '' ? null : Number(st) } });
    await pjReload(); toast(p.kind === 'own' ? 'Pomysł przyklejony' : 'Pomysł przyklejony – kierownictwo dostało informację');
  } });
  // podgląd wyglądu w wybranym kolorze – jak przy karteczkach na tablicy
  m.form?.addEventListener('change', (e) => { if (e.target.name === 'color') m.form.querySelectorAll('.sp-prev').forEach((x) => { x.className = x.className.replace(/nc-\w+/, `nc-${e.target.value}`); }); });
}
function pjIdeaOpen(p, i) {
  const manage = p.kind === 'gen' ? !!S.me.isAdmin : p.kind !== 'hub' && (p.mine || S.me.isAdmin);
  const st = PJI_ST[i.status] || PJI_ST.new;
  const m = modal(i.title || 'Pomysł', `<p class="small muted" style="margin-top:0">od: <b>${esc(i.author)}</b> · ${esc(fmtDT(i.createdAt))} · <span class="pill ${st[1]}">${st[0]}</span>${i.statusNote ? ` · ${esc(i.statusBy)}: ${esc(i.statusNote)}` : ''}</p>
    ${i.body ? `<p style="white-space:pre-wrap">${esc(i.body)}</p>` : ''}
    <div class="pji-thread">${i.comments.map((c) => `<div class="pji-c ${c.hub ? 'hub' : ''}"><b>${esc(c.name)}</b> <span class="small muted">${esc(fmtDT(c.at))}</span><div>${esc(c.body)}</div></div>`).join('') || '<p class="small muted">Brak odpowiedzi.</p>'}</div>
    <label class="field"><span>Odpowiedz</span><textarea name="reply" rows="2" maxlength="2000"></textarea></label>
    ${manage ? `<label class="field"><span>Stan pomysłu</span><select name="status">${Object.entries(PJI_ST).map(([k, v]) => `<option value="${k}" ${k === i.status ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label><label class="field"><span>Komentarz do stanu (opcjonalnie)</span><input name="note" maxlength="500" value="${esc(i.statusNote || '')}"></label>` : ''}
    ${i.authorId === S.me.id || manage ? '<button type="button" class="btn danger sm" data-pj-idel>Usuń pomysł</button>' : ''}`,
  { submit: 'Zapisz', onSubmit: async (fd) => {
    const r = String(fd.get('reply') || '').trim();
    if (r) await api(`/api/ideas/${i.id}/comments`, { method: 'POST', body: { body: r } });
    if (manage && (fd.get('status') !== i.status || String(fd.get('note') || '') !== (i.statusNote || ''))) await api(`/api/ideas/${i.id}`, { method: 'PATCH', body: { status: fd.get('status'), note: fd.get('note') } });
    await pjReload();
  } });
  m.form.querySelector('[data-pj-idel]')?.addEventListener('click', async () => { m.close(); if (!(await confirmDialog('Usunąć ten pomysł?'))) return; await api(`/api/ideas/${i.id}`, { method: 'DELETE' }); await pjReload(); toast('Pomysł usunięty'); });
}
document.addEventListener('click', async (e) => {
  if (document.body.dataset.view !== 'projects') return;
  const p = S.proj.open ? pjFind(S.proj.open) : PJ_GEN(); if (!p) return;
  try {
    const r = e.target.closest('[data-pj-react]');
    if (r) { e.stopPropagation(); const [id, emo] = r.dataset.pjReact.split('|'); await api(`/api/ideas/${id}/react`, { method: 'POST', body: { emoji: emo } }); return pjReload(); }
    if (e.target.closest('[data-pj-inew]')) return pjIdeaForm(p);
    const c = e.target.closest('[data-pj-idea]'); if (c) { const i = pjIdeaFind(p, c.dataset.pjIdea); if (i) pjIdeaOpen(p, i); }
  } catch (er) { toast(er.message, true); }
});
