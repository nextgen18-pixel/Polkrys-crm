'use strict';
/* ================= Tablice informacyjne: karteczki ================= */
const NOTE_STYLES = [['sticky', 'Karteczka samoprzylepna'], ['paper', 'Kartka z zeszytu'], ['card', 'Kartka z pinezką']];
const NOTE_COLORS = [['yellow', 'żółty'], ['pink', 'różowy'], ['green', 'zielony'], ['blue', 'niebieski'], ['orange', 'pomarańczowy'], ['purple', 'fioletowy'], ['white', 'biały']];
S.board = { public: [], private: [], filter: { public: 'all', private: 'all' }, showDone: { public: false, private: false } };

/* Formatowanie treści karteczki: punkty (• / - / *), __podkreślenie__, **pogrubienie** */
function noteRich(text) {
  const inline = (t) => hlMentions(esc(t)).replace(/__(.+?)__/g, '<u>$1</u>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const out = []; let list = null;
  String(text || '').split('\n').forEach((line) => {
    const m = line.match(/^\s*(?:[•\-*]|\d+[.)])\s+(.*)$/);
    if (m) { if (!list) { list = []; out.push(list); } list.push(inline(m[1])); return; }
    list = null; out.push(inline(line));
  });
  return out.map((x) => (Array.isArray(x) ? `<ul>${x.map((li) => `<li>${li}</li>`).join('')}</ul>` : `${x}<br>`)).join('').replace(/(<br>)+$/, '');
}
const NOTE_EMOJI = ['✅', '❗', '⚠️', '🔥', '⭐', '📌', '📞', '📧', '📅', '⏰', '🚗', '📦', '🍕', '💰', '👍', '👎', '🙂', '😀', '😉', '🎉', '❤️', '👉', '❓', '✏️'];
function noteToolbarHtml() {
  return `<div class="ntb"><button type="button" data-ntb="list" title="Punkt">• Punkt</button><button type="button" data-ntb="u" title="Podkreśl zaznaczony tekst"><u>U</u></button><button type="button" data-ntb="b" title="Pogrub zaznaczony tekst"><b>B</b></button>
    <span class="ntb-sep"></span>${NOTE_EMOJI.map((e) => `<button type="button" data-ntbe="${e}">${e}</button>`).join('')}</div>`;
}
function noteToolbarApply(ta, act, emo) {
  const s = ta.selectionStart; const e = ta.selectionEnd; const v = ta.value; const sel = v.slice(s, e);
  let ins; let cur;
  if (emo) { ins = emo; cur = s + emo.length; ta.value = v.slice(0, s) + ins + v.slice(e); }
  else if (act === 'list') {
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    if (sel.includes('\n')) { const block = v.slice(ls, e).split('\n').map((l) => (/^\s*• /.test(l) ? l : `• ${l}`)).join('\n'); ta.value = v.slice(0, ls) + block + v.slice(e); cur = ls + block.length; }
    else { const pre = ls === s && !v.slice(ls).startsWith('• ') ? '• ' : (s === 0 || v[s - 1] === '\n' ? '• ' : '\n• '); ta.value = v.slice(0, s) + pre + v.slice(s); cur = s + pre.length; }
  } else { const w = act === 'u' ? '__' : '**'; ins = `${w}${sel || 'tekst'}${w}`; ta.value = v.slice(0, s) + ins + v.slice(e); cur = sel ? s + ins.length : s + w.length; if (!sel) { ta.focus(); ta.setSelectionRange(cur, cur + 5); return; } }
  ta.focus(); ta.setSelectionRange(cur, cur);
}
document.addEventListener('mousedown', (e) => { if (e.target.closest('[data-ntb],[data-ntbe]')) e.preventDefault(); });
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ntb],[data-ntbe]'); if (!b) return;
  const ta = b.closest('form, .modal')?.querySelector('textarea[name="body"]'); if (!ta) return;
  noteToolbarApply(ta, b.dataset.ntb, b.dataset.ntbe);
});
function noteCardHtml(n) {
  const od = !n.done && n.dueAt && n.dueAt < Date.now();
  const forMe = n.assigneeId === S.me.id;
  return `<article class="bnote st-${esc(n.style)} nc-${esc(n.color)} ${n.done ? 'done' : ''} ${forMe ? 'for-me' : ''} ${S.flashNote === n.id ? 'flash' : ''}" data-bn="${n.id}" tabindex="0">
    ${n.pinned ? '<span class="bn-pin" title="Przypięta">📌</span>' : ''}
    ${n.title ? `<h4>${esc(n.title)}</h4>` : ''}
    ${n.body ? `<div class="bn-body">${noteRich(n.body)}</div>` : ''}
    <div class="bn-meta">
      ${n.assigneeId ? `<span class="bn-for">${avatar(n.assigneeId)} dla: <b>${esc(n.assignee)}</b></span>` : ''}
      ${n.dueAt ? `<span class="pill ${n.done ? 'grey' : od ? 'red' : 'blue'}">📅 ${esc(fmtWhen(n.dueAt))}</span>` : ''}
    </div>
    <footer>
      ${n.canDone ? `<label class="bn-done" title="Zrobione"><input type="checkbox" data-bn-done ${n.done ? 'checked' : ''}> ${n.done ? 'zrobione' : 'do zrobienia'}</label>` : '<span></span>'}
      ${n.scope === 'public' && n.ackRequired ? (n.ackedByMe ? '<span class="pill green" title="Potwierdziłeś przeczytanie">✓ przeczytane</span>' : '<button class="btn sm pri" data-bn-ack>✓ Przeczytałem</button>') : ''}
      ${n.scope === 'public' ? `<button class="icon-btn" data-bn-hide title="${n.hiddenByMe ? 'Przywróć u mnie' : 'Schowaj u mnie (inni dalej widzą)'}">${n.hiddenByMe ? '↩' : '🙈'}</button>` : ''}
      <span class="bn-by" title="Utworzono ${esc(fmtDT(n.createdAt))}">od: <b>${esc(n.author)}</b> · ${esc(fmtDate(n.createdAt))}${n.editedBy ? `<br>✎ edytował(a): <b>${esc(n.editedBy)}</b> · ${esc(fmtDT(n.editedAt))}` : ''}${n.done && n.doneBy ? ` · ✓ ${esc(n.doneBy)}` : ''}</span>
    </footer>
  </article>`;
}
function boardToolbarHtml(scope, canEdit) {
  const f = S.board.filter[scope];
  const b = (k, l) => `<button data-bf="${scope}" data-v="${k}" class="${f === k ? 'on' : ''}">${l}</button>`;
  return `<div class="toolbar">
    <div class="seg">${b('all', 'Wszystkie')}${b('me', 'Dla mnie')}${b('mine', 'Ode mnie')}</div>
    <label class="chk"><input type="checkbox" data-bdone="${scope}" ${S.board.showDone[scope] ? 'checked' : ''}> pokaż zrobione</label>
    <span class="spacer"></span>
    <button class="btn sm" data-barrange="${scope}" title="Karteczki możesz przeciągać myszką. Ten przycisk układa je z powrotem równo.">↺ Ułóż automatycznie</button>
    ${canEdit ? `<button class="btn pri" data-bnew="${scope}">＋ Karteczka</button>` : ''}
  </div>`;
}
function boardGridHtml(scope) {
  const f = S.board.filter[scope];
  let list = S.board[scope];
  if (f === 'me') list = list.filter((n) => n.assigneeId === S.me.id);
  if (f === 'mine') list = list.filter((n) => n.authorId === S.me.id);
  const hidden = S.board.showDone[scope] ? 0 : list.filter((n) => n.done).length;
  if (!S.board.showDone[scope]) list = list.filter((n) => !n.done);
  const hid = list.filter((n) => n.hiddenByMe).length;
  if (!S.board.showHidden) list = list.filter((n) => !n.hiddenByMe);
  return `<div class="bgrid">${list.map(noteCardHtml).join('') || `<div class="empty card glass">${scope === 'public' ? 'Na tablicy nie ma jeszcze karteczek. Dodaj informację lub zadanie dla zespołu.' : 'Brak karteczek. Ta tablica jest widoczna tylko dla Ciebie (oraz osób, do których skierujesz karteczkę).'}</div>`}</div>
    ${hidden ? `<p class="m small center">Ukryto zrobione: ${hidden}</p>` : ''}
    ${hid ? `<p class="m small center"><button class="btn sm" data-bhidden>${S.board.showHidden ? 'Ukryj schowane' : `Pokaż schowane (${hid})`}</button></p>` : ''}`;
}
async function loadBoard(scope) {
  S.board[scope] = await api(`/api/board?scope=${scope}`);
}
function drawBoard(scope) {
  const host = document.querySelector(`[data-board="${scope}"]`);
  if (host) host.innerHTML = boardGridHtml(scope);
}

/* Tablica ogólna */
async function renderPubBoard(v, sec) {
  const edit = canEditSection(sec.id);
  const [, live] = await Promise.all([loadBoard('public'), api('/api/routes/live').catch(() => [])]);
  v.innerHTML = `${liveRoutesHtml(live)}${boardToolbarHtml('public', edit)}<div data-board="public">${boardGridHtml('public')}</div>`;
  flashNoteScroll();
}
function liveRoutesHtml(live) {
  if (!live.length) return '';
  return `<div class="live-routes">${live.map((r) => `<div class="live-wrap glass"><div class="live-r">
    <span class="live-dot"></span>${avatar(r.ownerId)}
    <div class="grow"><b>${esc(r.owner)}</b> jest w trasie <span class="m">od ${hm(r.startedAt)} · ${r.done}/${r.total} wizyt</span><br>
      ${r.current ? `📍 teraz u: <b>${r.current.clientId ? `<button class="link" data-open-client="${r.current.clientId}">${esc(r.current.name)}</button>` : esc(r.current.name)}</b>${r.current.city ? ` (${esc(r.current.city)})` : ''}${r.current.isNew ? ' <span class="pill new-cl">🆕 nowy klient</span>' : ''} <span class="m">od ${hm(r.current.since)}</span>`
        : r.next ? `➜ jedzie do: <b>${r.next.clientId ? `<button class="link" data-open-client="${r.next.clientId}">${esc(r.next.name)}</button>` : esc(r.next.name)}</b>${r.next.city ? ` (${esc(r.next.city)})` : ''}${r.next.isNew ? ' <span class="pill new-cl">🆕 nowy klient</span>' : ''}` : 'wraca'}
    </div></div>${liveStopsHtml(r)}</div>`).join('')}</div>`;
}
/* rozwijana lista przystanków trasy: odwiedzeni (z godzinami), teraz, do odwiedzenia */
function liveStopsHtml(r) {
  const st = r.stops || []; if (!st.length) return '';
  const days = Math.max(...st.map((x) => x.day || 1));
  const row = (x, i) => {
    const nm = x.clientId ? `<button class="link" data-open-client="${x.clientId}">${esc(x.name)}</button>` : esc(x.name);
    const ico = x.status === 'done' ? '<span class="ls-i ok">✓</span>' : x.status === 'here' ? '<span class="ls-i here">📍</span>' : x.status === 'skipped' ? '<span class="ls-i skip">–</span>' : `<span class="ls-i">${i + 1}</span>`;
    const tm = x.status === 'done' ? `${x.arrivedAt ? hm(x.arrivedAt) : ''}${x.doneAt ? '–' + hm(x.doneAt) : ''}` : x.status === 'here' ? `od ${hm(x.arrivedAt)}` : x.status === 'skipped' ? 'pominięty' : 'do odwiedzenia';
    return `<li class="ls-${x.status}">${ico}<span class="grow">${nm}${x.city ? ` <span class="m">· ${esc(x.city)}</span>` : ''}${x.isNew ? ' <span class="pill new-cl">🆕</span>' : ''}${x.notes ? ` <span class="m">· 📝 ${x.notes}</span>` : ''}</span><span class="m small">${tm}</span></li>`;
  };
  let lastDay = 0;
  const items = st.map((x, i) => { const h = days > 1 && (x.day || 1) !== lastDay ? `<li class="ls-day">Dzień ${(lastDay = x.day || 1)}</li>` : ''; return h + row(x, i); }).join('');
  const done = st.filter((x) => x.status === 'done').length;
  return `<details class="live-more"><summary>Szczegóły trasy – odwiedzeni: ${done} z ${st.length}</summary><ol class="live-stops">${items}</ol></details>`;
}
function flashNoteScroll() {
  if (!S.flashNote) return;
  const el = document.querySelector(`[data-bn="${S.flashNote}"]`);
  if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  setTimeout(() => { S.flashNote = null; document.querySelectorAll('.bnote.flash').forEach((x) => x.classList.remove('flash')); }, 4000);
}

/* Okno karteczki */
function boardNoteDialog(scope, n) {
  const ro = n && !n.canEdit;
  const style = n?.style || 'sticky'; const color = n?.color || 'yellow';
  const dueVal = n?.dueAt ? toLocalInput(n.dueAt) : '';
  const m = modal(n ? (ro ? 'Karteczka' : 'Edytuj karteczkę') : `Nowa karteczka – ${scope === 'public' ? 'Tablica ogólna' : 'Moja tablica'}`, `
    ${n ? `<p class="m small">Utworzył(a): <b>${esc(n.author)}</b> · ${fmtDT(n.createdAt)}${n.editedBy ? ` · ostatnio edytował(a): <b>${esc(n.editedBy)}</b> · ${fmtDT(n.editedAt)}` : ''}</p>` : ''}
    <label class="field"><span>Tytuł</span><input name="title" maxlength="200" value="${esc(n?.title || '')}" ${ro ? 'readonly' : ''} placeholder="np. Zamówić katalogi"></label>
    ${ro ? '' : noteToolbarHtml()}
    <label class="field"><span>Treść</span><textarea name="body" rows="5" data-mention ${ro ? 'readonly' : ''} placeholder="Informacja lub zadanie… • punkty, __podkreślenie__, **pogrubienie**, wpisz @, aby oznaczyć osobę">${esc(n?.body || '')}</textarea></label>
    ${ro ? '' : `<div class="field"><span>Wygląd</span><div class="style-pick">${NOTE_STYLES.map(([k, l]) => `<label><input type="radio" name="style" value="${k}" ${style === k ? 'checked' : ''}><span class="sp-prev st-${k} nc-${color}">Aa</span><small>${l}</small></label>`).join('')}</div></div>
    <div class="field"><span>Kolor</span><div class="color-pick">${NOTE_COLORS.map(([k, l]) => `<label title="${l}"><input type="radio" name="color" value="${k}" ${color === k ? 'checked' : ''}><span class="sw nc-${k}"></span></label>`).join('')}</div></div>`}
    <div class="grid2">
      <label class="field"><span>Skierowana do</span><select name="assigneeId" ${ro ? 'disabled' : ''}>${userOpts(n?.assigneeId, () => true, '— do wszystkich / nikogo —')}</select></label>
      <label class="field"><span>Termin wykonania</span><input type="datetime-local" name="dueAt" value="${dueVal}" ${ro ? 'readonly' : ''}></label>
    </div>
    ${ro ? '' : `<label class="chk"><input type="checkbox" name="pinned" ${n?.pinned ? 'checked' : ''}> 📌 przypnij na górze tablicy</label>`}
    ${scope === 'private' && !ro ? '<p class="m small">Moja tablica jest widoczna tylko dla Ciebie. Jeśli wskażesz osobę, ta karteczka będzie widoczna również dla niej i dostanie ona powiadomienie.</p>' : ''}
    ${n && n.canEdit ? '<button type="button" class="btn sm danger" data-bn-del>Usuń karteczkę</button>' : ''}`, {
    submit: ro ? null : n ? 'Zapisz' : 'Przypnij na tablicy', cancel: ro ? 'Zamknij' : 'Anuluj', wide: true,
    onSubmit: ro ? undefined : async (fd) => {
      const body = { title: fd.get('title') || '', body: fd.get('body') || '', style: fd.get('style'), color: fd.get('color'), assigneeId: fd.get('assigneeId') || null,
        dueAt: fd.get('dueAt') ? new Date(fd.get('dueAt')).getTime() : null, pinned: !!fd.get('pinned') };
      if (!body.title.trim() && !body.body.trim()) throw new Error('Wpisz tytuł lub treść');
      if (n) await api(`/api/board/${n.id}`, { method: 'PATCH', body });
      else await api('/api/board', { method: 'POST', body: { ...body, scope } });
      await loadBoard(scope); drawBoard(scope);
      toast(n ? 'Zapisano' : body.assigneeId ? 'Dodano – osoba dostała powiadomienie' : 'Dodano karteczkę');
    },
  });
  const f = m.form;
  // podgląd wyglądu w kolorze
  f.addEventListener('change', (e) => {
    if (e.target.name === 'color') f.querySelectorAll('.sp-prev').forEach((p) => { p.className = p.className.replace(/nc-\w+/, `nc-${e.target.value}`); });
  });
  f.querySelector('[data-bn-del]')?.addEventListener('click', async () => {
    if (!(await confirmDialog('Usunąć tę karteczkę?'))) return;
    try { await api(`/api/board/${n.id}`, { method: 'DELETE' }); m.close?.(); document.querySelectorAll('.modal-bg').forEach((x) => x.remove()); await loadBoard(scope); drawBoard(scope); toast('Usunięto'); } catch (er) { toast(er.message, true); }
  });
}

document.addEventListener('click', async (e) => {
  const nb = e.target.closest('[data-bnew]');
  if (nb) return boardNoteDialog(nb.dataset.bnew);
  const bf = e.target.closest('[data-bf]');
  if (bf) { S.board.filter[bf.dataset.bf] = bf.dataset.v; bf.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === bf)); return drawBoard(bf.dataset.bf); }
  const oc = e.target.closest('[data-open-client]');
  if (oc) return openClient(Number(oc.dataset.openClient));
  const card = e.target.closest('[data-bn]');
  if (card && !e.target.closest('.bn-done, a, button')) {
    const scope = card.closest('[data-board]')?.dataset.board;
    const n = S.board[scope]?.find((x) => x.id === Number(card.dataset.bn));
    if (n) boardNoteDialog(scope, n);
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.matches('[data-bdone]')) { S.board.showDone[e.target.dataset.bdone] = e.target.checked; return drawBoard(e.target.dataset.bdone); }
  if (e.target.matches('[data-bn-done]')) {
    const card = e.target.closest('[data-bn]'); const scope = card.closest('[data-board]').dataset.board;
    try { await api(`/api/board/${card.dataset.bn}`, { method: 'PATCH', body: { done: e.target.checked } }); await loadBoard(scope); drawBoard(scope); } catch (er) { toast(er.message, true); }
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('.bnote')) e.target.click(); });

/* ---------- Swobodne układanie karteczek (przeciąganie myszą) ----------
 * Pozycje zapamiętywane osobno dla każdego użytkownika (/api/me/state/bpos: { idKarteczki: [x, y, z] }).
 * Karteczki bez zapisanej pozycji układają się same w kolumnach. Na telefonie / ekranie dotykowym – zwykła siatka. */
const BN_W = 230; const BN_GAP = 18;
const bnFree = () => matchMedia('(hover: hover) and (pointer: fine) and (min-width: 700px)').matches;
let bnPosLoad = null;
function bnPos() {
  if (!bnPosLoad) bnPosLoad = api('/api/me/state/bpos').then((p) => { S.bpos = p && typeof p === 'object' ? p : {}; }).catch(() => { S.bpos = {}; });
  return bnPosLoad;
}
function bnSavePos() { save('bpos', () => api('/api/me/state/bpos', { method: 'PUT', body: S.bpos || {} }).catch(() => {}), 500); }
async function boardLayout(g) {
  if (!bnFree()) { g.classList.remove('free'); g.style.height = ''; g.querySelectorAll('.bnote').forEach((n) => { n.style.left = n.style.top = n.style.width = n.style.zIndex = ''; }); return; }
  await bnPos();
  const notes = [...g.querySelectorAll('.bnote')]; if (!notes.length) return;
  g.classList.add('free');
  const W = g.clientWidth; const cols = Math.max(1, Math.floor((W + BN_GAP) / (BN_W + BN_GAP)));
  const colH = new Array(cols).fill(8); let bottom = 0;
  notes.forEach((n) => { n.style.width = `${BN_W}px`; });
  notes.forEach((n) => {
    const p = S.bpos[n.dataset.bn]; let x; let y;
    if (p) { x = Math.min(Math.max(0, p[0]), Math.max(0, W - BN_W)); y = Math.max(0, p[1]); n.style.zIndex = p[2] || 1; }
    else { const c = colH.indexOf(Math.min(...colH)); x = c * (BN_W + BN_GAP); y = colH[c]; colH[c] = y + n.offsetHeight + BN_GAP + 4; n.style.zIndex = 1; }
    n.style.left = `${x}px`; n.style.top = `${y}px`;
    bottom = Math.max(bottom, y + n.offsetHeight);
  });
  g.style.height = `${bottom + 30}px`;
}
{
  const ro = new ResizeObserver((es) => es.forEach((e) => { const w = Math.round(e.contentRect.width); if (e.target._w !== w) { e.target._w = w; boardLayout(e.target); } }));
  new MutationObserver(() => document.querySelectorAll('.bgrid:not([data-fl])').forEach((g) => { g.dataset.fl = '1'; ro.observe(g); boardLayout(g); }))
    .observe(document.body, { childList: true, subtree: true });
}
let bnDrag = null; let bnJustDragged = false;
document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.pointerType !== 'mouse') return;
  const n = e.target.closest('.bgrid.free .bnote'); if (!n || e.target.closest('input, label, a, button, textarea, select')) return;
  const g = n.parentElement;
  bnDrag = { n, g, sx: e.clientX, sy: e.clientY, x0: n.offsetLeft, y0: n.offsetTop, moved: false };
});
document.addEventListener('pointermove', (e) => {
  const d = bnDrag; if (!d) return;
  const dx = e.clientX - d.sx; const dy = e.clientY - d.sy;
  if (!d.moved) {
    if (Math.abs(dx) + Math.abs(dy) < 5) return;
    d.moved = true; d.n.classList.add('bn-dragging');
    const z = Math.max(1, ...Object.values(S.bpos || {}).map((p) => p[2] || 1)) + 1; d.z = z; d.n.style.zIndex = z;
  }
  e.preventDefault();
  const x = Math.min(Math.max(0, d.x0 + dx), Math.max(0, d.g.clientWidth - d.n.offsetWidth)); const y = Math.max(0, d.y0 + dy);
  d.n.style.left = `${x}px`; d.n.style.top = `${y}px`;
  const need = y + d.n.offsetHeight + 30; if (need > d.g.offsetHeight) d.g.style.height = `${need}px`;
});
document.addEventListener('pointerup', () => {
  const d = bnDrag; bnDrag = null; if (!d || !d.moved) return;
  d.n.classList.remove('bn-dragging');
  S.bpos = S.bpos || {}; S.bpos[d.n.dataset.bn] = [Math.round(d.n.offsetLeft), Math.round(d.n.offsetTop), d.z];
  bnSavePos(); bnJustDragged = true; setTimeout(() => { bnJustDragged = false; }, 0);
});
// po przeciągnięciu nie otwieramy karteczki
document.addEventListener('click', (e) => { if (bnJustDragged && e.target.closest('.bnote')) { e.stopPropagation(); e.preventDefault(); bnJustDragged = false; } }, true);
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-barrange]'); if (!b) return;
  const g = document.querySelector(`[data-board="${b.dataset.barrange}"] .bgrid`); if (!g) return;
  g.querySelectorAll('.bnote').forEach((n) => { delete S.bpos?.[n.dataset.bn]; });
  bnSavePos(); boardLayout(g); toast('Ułożono karteczki automatycznie');
});
