'use strict';
/* ================= Panel centralny w CRM-ie =================
 * Pulpit: ogłoszenia do potwierdzenia, „Do akceptacji” (prośby o termin od dyrektora), zadania z checklistą, cele.
 * Nieobecności (urlop, L4, szkolenie, delegacja): okno w menu „⋯”, wygaszone dni w kalendarzu, znaczek przy osobie.
 * Tablica ogólna: „✓ Przeczytałem” i „Schowaj u mnie”.
 */
const ABS_T = { urlop: '🌴 Urlop', L4: '🤒 Zwolnienie lekarskie', szkolenie: '🎓 Szkolenie', delegacja: '🧳 Delegacja', inne: '⛔ Nieobecność' };

const hubDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dmy = (s) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}` : '');
const dayName = (s) => new Date(`${s}T12:00`).toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'numeric' });
S.absences = S.absences || [];
S.absAt = 0;
async function hubAbsLoad(force) {
  if (!force && Date.now() - S.absAt < 120e3) return S.absences;
  try { S.absences = await api('/api/absences'); S.absAt = Date.now(); } catch { /* brak */ }
  return S.absences;
}
const absOf = (uid, day) => S.absences.find((a) => a.userId === uid && a.from <= day && a.to >= day);
/** znaczek „Urlop do 12.12” przy osobie (dziś albo najbliższe 14 dni) */
function absBadge(uid) {
  const t = hubDay(new Date()); const in14 = hubDay(new Date(Date.now() + 14 * 864e5));
  const a = S.absences.filter((x) => x.userId === uid && x.to >= t).sort((x, y) => (x.from < y.from ? -1 : 1))[0];
  if (!a) return '';
  if (a.from <= t) return `<span class="pill abs" title="${esc(a.note || '')}">${ABS_T[a.type] || 'Nieobecny'} do ${dmy(a.to)}</span>`;
  return a.from <= in14 ? `<span class="pill orange" title="${esc(a.note || '')}">${(ABS_T[a.type] || 'Nieobecność').replace(/^\S+ /, '')} od ${dmy(a.from)}</span>` : '';
}

/* ---------- Kalendarz: wygaszone dni ---------- */
async function hubAbsFor(f) {
  await hubAbsLoad();
  const who = f.owner ? Number(f.owner) : S.me.id;
  const team = !f.owner && f.scope !== 'mine';
  return {
    cls(d) { return absOf(who, hubDay(d)) ? 'cal-off' : ''; },
    html(d) {
      const k = hubDay(d); const a = absOf(who, k);
      const mine = a ? `<span class="chip abs" title="${esc(a.note || '')}">${ABS_T[a.type] || 'Nieobecność'}${who !== S.me.id ? ' · ' + esc(a.user.split(' ')[0]) : ''}</span>` : '';
      const others = team && d.getDay() % 6 ? S.absences.filter((x) => x.userId !== who && x.from <= k && x.to >= k).map((x) => `<span class="chip abs" title="${esc(x.user)}: ${esc(ABS_T[x.type] || '')}">${(ABS_T[x.type] || '⛔').split(' ')[0]} ${esc(initials(x.user))}</span>`).join('') : '';
      return mine + others;
    },
  };
}

/* ---------- Nieobecność: okno ---------- */
async function awayDialog() {
  await hubAbsLoad(true);
  const t = hubDay(new Date());
  const admin = S.me.isAdmin;
  const list = S.absences.filter((a) => a.to >= t && (admin || a.userId === S.me.id));
  const userSel = admin ? `<label class="field"><span>Kogo dotyczy</span><select name="userId">${S.cfg.users.filter((u) => !u.parentId).map((u) => `<option value="${u.id}" ${u.id === S.me.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>` : '';
  modal('🌴 Nieobecność', `<p class="m small" style="margin-top:0">W tych dniach kalendarz jest wygaszony, a zaproszenia na spotkania i prośby o termin są blokowane. Inni widzą znaczek przy Twoim nazwisku, także dyrektor w panelu centralnym.</p>
    ${list.length ? `<div class="abs-list">${list.map((a) => `<div class="abs-row"><b>${ABS_T[a.type] || ''}</b> ${dmy(a.from)}–${dmy(a.to)}${admin ? ` · ${esc(a.user)}` : ''}${a.note ? `<br><small class="m">${esc(a.note)}</small>` : ''}<button type="button" class="icon-btn del" data-abs-del="${a.id}" title="Usuń">✕</button></div>`).join('')}</div>` : ''}
    <h4 style="margin:12px 0 6px">Dodaj nieobecność</h4>${userSel}
    <label class="field"><span>Rodzaj</span><select name="type">${Object.entries(ABS_T).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <div class="row2"><label class="field"><span>Od</span><input type="date" name="from" value="${t}" required></label><label class="field"><span>Do</span><input type="date" name="to" value="${t}" required></label></div>
    <label class="field"><span>Notatka (np. kto przejmuje pilne sprawy)</span><input name="note" maxlength="300"></label>`, {
    submit: 'Zapisz nieobecność',
    onSubmit: async (fd) => {
      await api('/api/absences', { method: 'POST', body: { userId: fd.get('userId') || undefined, type: fd.get('type'), from: fd.get('from'), to: fd.get('to'), note: fd.get('note') } });
      await hubAbsLoad(true); toast('Zapisano nieobecność 🌴'); renderView();
    },
  });
}
document.addEventListener('click', async (e) => {
  const d = e.target.closest('[data-abs-del]'); if (!d) return;
  e.preventDefault();
  if (!(await confirmDialog('Usunąć tę nieobecność?'))) return;
  try { await api(`/api/absences/${d.dataset.absDel}`, { method: 'DELETE' }); await hubAbsLoad(true); toast('Usunięto'); awayDialog(); renderView(); } catch (er) { toast(er.message, true); }
});

/* ---------- Pulpit: rzeczy od dyrektora ---------- */
async function hubDash() {
  const box = document.getElementById('hub-cards'); if (!box) return;
  let d;
  try { d = await api('/api/hub-me'); } catch { return; }
  S.hubMe = d;
  await hubAbsLoad();
  const who = esc(d.hubName);
  const banner = d.unacked.map((n) => `<div class="hub-ann card"><div class="grow"><b>📢 ${esc(n.title || 'Ogłoszenie')}</b> <small class="m">· ${esc(n.author)} · ${fmtDate(n.at)}</small><div>${noteRich(n.body)}</div></div>
    <button class="btn pri" data-hub-ack="${n.id}">✓ Przeczytałem</button></div>`).join('');
  const away = d.away.filter((a) => a.from <= d.today).map((a) => `<div class="hub-ann card abs-b"><b>${ABS_T[a.type] || 'Nieobecność'}</b> do ${dmy(a.to)}. Kalendarz w tych dniach jest wygaszony, nikt nie umówi Ci spotkania. <button class="btn sm" data-m-away>Zmień</button></div>`).join('');
  const when = (q) => (q.mode === 'range' ? `${dayName(q.d1)} – ${dayName(q.d2)} <span class="m">(wybierz dzień)</span>` : `${dayName(q.d1)}${q.time ? ', ' + q.time : ''}`);
  const reqs = d.requests.map((q) => {
    const open = q.status === 'pending';
    const st = { pending: '', counter: `<span class="pill orange">zaproponowano ${dayName(q.finDay)} ${q.finTime || ''} · czeka na ${who}</span>`, accepted: `<span class="pill green">✓ ${dayName(q.finDay)} ${q.finTime || ''}</span>`, declined: '<span class="pill grey">odrzucono</span>', cancelled: '<span class="pill grey">odwołana</span>' }[q.status] || '';
    return `<div class="hub-req ${open ? '' : 'faded'}" data-hreq="${q.id}"><div><b>${esc(q.kindName)}</b> · ${when(q)} ${st}</div>
      ${q.client ? `<div>👤 ${esc(q.client)}</div>` : ''}${q.note ? `<div class="m">„${esc(q.note)}”</div>` : ''}
      ${open ? `<div class="btn-row"><button class="btn sm pri" data-hreq-a="accept">✓ ${q.mode === 'range' ? 'Wybieram dzień' : 'Akceptuję'}</button><button class="btn sm" data-hreq-a="counter">↔ Proponuję inny termin</button><button class="btn sm" data-hreq-a="decline">✕ Nie mogę</button></div>` : ''}</div>`;
  }).join('');
  const tasks = d.tasks.map((tk) => {
    const n = tk.items.filter((i) => i.doneAt).length; const od = !tk.doneAt && tk.due && tk.due < d.today;
    return `<div class="hub-task ${tk.doneAt ? 'faded' : ''}"><div class="hub-th"><b>${esc(tk.title)}</b>${tk.due ? ` <span class="pill ${od ? 'red' : 'blue'}">do ${dayName(tk.due)}</span>` : ''} <span class="m">${n}/${tk.items.length}</span></div>
      ${tk.note ? `<div class="m small">${esc(tk.note)}</div>` : ''}
      <div class="hub-items">${tk.items.map((i) => `<label class="chk"><input type="checkbox" data-hti="${i.id}" ${i.doneAt ? 'checked' : ''}> <span>${esc(i.text)}</span></label>`).join('')}</div></div>`;
  }).join('');
  const goal = (g) => { const p = g.target ? Math.min(100, Math.round((g.current / g.target) * 100)) : 0;
    return `<div class="hub-goal"><div><b>${esc(g.title)}</b> <span class="m">${g.target ? `${+g.current.toFixed(1)} / ${+g.target} ${esc(g.unit)}` : ''}${g.due ? ` · do ${dmy(g.due)}` : ''}</span></div><span class="prog wide"><i style="width:${p}%"></i></span></div>`; };
  const team = d.goals.filter((g) => g.scope === 'team'); const mine = d.goals.filter((g) => g.scope === 'user');
  const cards = [
    d.requests.length ? `<div class="card glass hub-c"><div class="ch"><h3>📅 Do akceptacji · ${who}</h3><span class="pill ${d.requests.some((q) => q.status === 'pending') ? 'red' : 'grey'}">${d.requests.filter((q) => q.status === 'pending').length}</span></div><div class="dcol-b">${reqs}</div></div>` : '',
    d.tasks.length ? `<div class="card glass hub-c"><div class="ch"><h3>✓ Zadania od ${who}</h3><span class="pill blue">${d.tasks.filter((x) => !x.doneAt).length}</span></div><div class="dcol-b">${tasks}</div></div>` : '',
    d.goals.length ? `<div class="card glass hub-c"><div class="ch"><h3>🎯 Moje cele</h3></div><div class="dcol-b">${mine.length ? `<h4 class="hub-sub">Moje</h4>${mine.map(goal).join('')}` : ''}${team.length ? `<h4 class="hub-sub">Cały zespół</h4>${team.map(goal).join('')}` : ''}</div></div>` : '',
  ].filter(Boolean).join('');
  box.innerHTML = away + banner + (cards ? `<div class="hub-cards">${cards}</div>` : '');
}
function hubReqDialog(q, act) {
  const t = hubDay(new Date());
  const dayDef = act === 'accept' ? q.d1 : (q.mode === 'range' ? q.d1 : q.d1);
  if (act === 'decline') {
    return modal('Nie mogę w tym terminie', '<label class="field"><span>Krótko dlaczego (zobaczy dyrektor)</span><input name="msg" maxlength="300"></label>', {
      submit: 'Wyślij', onSubmit: async (fd) => { await api(`/api/hub-req/${q.id}`, { method: 'POST', body: { action: 'decline', msg: fd.get('msg') } }); toast('Wysłano odpowiedź'); hubDash(); },
    });
  }
  const range = act === 'accept' && q.mode === 'range';
  if (act === 'accept' && !range) {
    return api(`/api/hub-req/${q.id}`, { method: 'POST', body: { action: 'accept', day: q.d1, time: q.time } })
      .then(() => { toast('Zaakceptowano – spotkanie jest w Twoim kalendarzu ✓'); renderView(); }).catch((er) => toast(er.message, true));
  }
  modal(range ? 'Wybierz dzień spotkania' : 'Proponuję inny termin', `${range ? `<p class="m small" style="margin-top:0">Zakres: ${dayName(q.d1)} – ${dayName(q.d2)}</p>` : ''}
    <div class="row2"><label class="field"><span>Dzień</span><input type="date" name="day" value="${dayDef < t ? t : dayDef}" min="${range ? q.d1 : t}" ${range ? `max="${q.d2}"` : ''} required></label>
    <label class="field"><span>Godzina</span><input type="time" name="time" value="${q.time || '10:00'}"></label></div>
    <label class="field"><span>Wiadomość (opcjonalnie)</span><input name="msg" maxlength="300"></label>`, {
    submit: range ? 'Akceptuję ten dzień' : 'Wyślij propozycję',
    onSubmit: async (fd) => {
      await api(`/api/hub-req/${q.id}`, { method: 'POST', body: { action: range ? 'accept' : 'counter', day: fd.get('day'), time: fd.get('time'), msg: fd.get('msg') } });
      toast(range ? 'Zaakceptowano – spotkanie jest w Twoim kalendarzu ✓' : 'Wysłano propozycję terminu'); renderView();
    },
  });
}
document.addEventListener('click', async (e) => {
  const ack = e.target.closest('[data-hub-ack],[data-bn-ack]');
  if (ack) {
    e.preventDefault(); e.stopPropagation();
    const id = ack.dataset.hubAck || ack.closest('[data-bn]')?.dataset.bn;
    try { await api(`/api/board/${id}/ack`, { method: 'POST' }); toast('Dziękujemy – potwierdzono przeczytanie ✓'); if (document.getElementById('hub-cards')) hubDash(); else { await loadBoard('public'); drawBoard('public'); } } catch (er) { toast(er.message, true); }
    return;
  }
  const hide = e.target.closest('[data-bn-hide]');
  if (hide) {
    e.preventDefault(); e.stopPropagation();
    const id = hide.closest('[data-bn]').dataset.bn; const n = S.board.public.find((x) => x.id === Number(id));
    try { await api(`/api/board/${id}/hide`, { method: 'POST', body: { hidden: !n?.hiddenByMe } }); toast(n?.hiddenByMe ? 'Przywrócono karteczkę' : 'Schowano u Ciebie. Inni dalej ją widzą.'); await loadBoard('public'); drawBoard('public'); } catch (er) { toast(er.message, true); }
    return;
  }
  const showH = e.target.closest('[data-bhidden]');
  if (showH) { S.board.showHidden = !S.board.showHidden; return drawBoard('public'); }
  if (e.target.closest('[data-m-away]')) return awayDialog();
  const ra = e.target.closest('[data-hreq-a]');
  if (ra) {
    const q = S.hubMe?.requests.find((x) => x.id === Number(ra.closest('[data-hreq]').dataset.hreq));
    if (q) hubReqDialog(q, ra.dataset.hreqA);
  }
}, true);
document.addEventListener('change', async (e) => {
  const c = e.target.closest('[data-hti]'); if (!c) return;
  try { const tk = await api(`/api/hub-task-item/${c.dataset.hti}`, { method: 'POST', body: { done: c.checked } }); if (tk.doneAt) toast('Zadanie wykonane 🎉 Dyrektor dostał informację.'); hubDash(); } catch (er) { toast(er.message, true); c.checked = !c.checked; }
});
// odśwież nieobecności przy starcie
setTimeout(() => { if (S.me) hubAbsLoad(true); }, 1500);
