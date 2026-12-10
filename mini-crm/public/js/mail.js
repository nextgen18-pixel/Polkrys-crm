/* ✉️ Wiadomości – wewnętrzna skrzynka (wątki z tematem, historia, odniesienie do rzeczy w CRM-ie). Plik identyczny w obu CRM-ach. */
const M = { box: 'inbox', q: '', list: [], open: null, thread: null, unread: 0, people: null };
const MAIL_REF_ICON = { request: '📅', task: '✓', meeting: '🤝', client: '👤', complaint: '⚠', project: '🚩' };

async function mailPeople() { if (!M.people) M.people = await api('/api/mail/people'); return M.people; }
async function refreshMailUnread() {
  try { const n = (await api('/api/mail/unread')).count || 0; if (n !== M.unread) { M.unread = n; mailBadge(); } } catch { /* brak sieci */ }
}
function mailBadge() {
  const b = document.getElementById('mail-bd'); if (b) { b.hidden = !M.unread; b.textContent = M.unread; }
  if (typeof renderNav === 'function') renderNav();
}
setInterval(() => { if (S.me) refreshMailUnread(); }, 45000);

function mailRefCard(r, big) {
  if (!r) return '';
  return `<button type="button" class="mref ${big ? 'big' : ''}" data-mailopenref="${esc(r.type)}|${r.id}" title="Otwórz w CRM-ie"><span class="mref-i">${MAIL_REF_ICON[r.type] || '📎'}</span><span><small>W sprawie: ${esc(r.typeName || '')}</small><b>${esc(r.label || '')}</b></span><span class="mref-go">Otwórz ›</span></button>`;
}
function mailOpenRef(type, id) {
  id = Number(id);
  document.querySelector('.modal-bg')?.remove();
  if (type === 'meeting') return openMeeting(id);
  if (type === 'client') return openClient(id);
  if (type === 'complaint') return openFromParams({ complaint: String(id) });
  if (type === 'project') { const s = S.cfg.sections.find((x) => x.type === 'projects'); if (s) go(s.id); return; }
  // prośba o termin / zadanie od kierownictwa – karta na Pulpicie
  const dash = S.cfg.sections.find((x) => x.type === 'dashboard'); if (dash) go(dash.id);
  setTimeout(() => {
    const el = document.querySelector(type === 'request' ? `[data-hreq="${id}"]` : `[data-htask="${id}"]`);
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2500); } else toast('Ta sprawa jest już zamknięta albo nie ma jej na Pulpicie.');
  }, 900);
}

/* ---------- widok skrzynki ---------- */
async function renderMail(v) {
  v.innerHTML = `<div class="mail glass ${M.open ? 'has-open' : ''}">
    <div class="mail-side">
      <div class="mail-top"><button class="btn pri" data-mailnew>✏️ Nowa wiadomość</button></div>
      <div class="seg mail-boxes">${[['inbox', '📥 Odebrane'], ['sent', '📤 Wysłane'], ['archive', '🗄 Archiwum']].map(([b, l]) => `<button data-mailbox="${b}" class="${M.box === b ? 'on' : ''}">${l}${b === 'inbox' && M.unread ? ` <span class="cnt red">${M.unread}</span>` : ''}</button>`).join('')}</div>
      <input class="mail-q" placeholder="Szukaj w wiadomościach…" value="${esc(M.q)}" data-mailq>
      <div class="mail-list" id="mail-list"><p class="m small" style="padding:12px">Wczytywanie…</p></div>
    </div>
    <div class="mail-main" id="mail-main">${M.open ? '<p class="m" style="padding:20px">Wczytywanie…</p>' : '<div class="mail-empty"><div>✉️</div><p>Wybierz wiadomość z listy albo napisz nową.</p><p class="m small">Wiadomość możesz też napisać „w sprawie” konkretnej rzeczy – przycisk <b>✉️ Napisz w tej sprawie</b> jest przy prośbach o termin, zadaniach od kierownictwa, spotkaniach, klientach i reklamacjach.</p></div>'}</div>
  </div>`;
  await mailLoadList();
  if (M.open) await mailShowThread(M.open);
}
async function mailLoadList() {
  const el = document.getElementById('mail-list'); if (!el) return;
  try { M.list = await api(`/api/mail?box=${M.box}&q=${encodeURIComponent(M.q)}`); } catch (e) { el.innerHTML = `<p class="m">${esc(e.message)}</p>`; return; }
  const who = (t) => { const o = t.members.filter((m) => m.id !== S.me.id).map((m) => m.name.split(' ')[0]); return M.box === 'sent' ? 'Do: ' + o.join(', ') : (t.last?.fromId === S.me.id ? 'Ty → ' + o.join(', ') : t.last?.from || ''); };
  el.innerHTML = M.list.map((t) => `<button class="mail-it ${t.unread ? 'unread' : ''} ${M.open === t.id ? 'on' : ''}" data-mailopen="${t.id}">
      <div class="mi-h"><b>${esc(who(t))}</b><small>${fmtDT(t.lastAt)}</small></div>
      <div class="mi-s">${t.unread ? '<i class="mi-dot"></i>' : ''}${esc(t.subject)}${t.count > 1 ? ` <span class="m">(${t.count})</span>` : ''}${t.files ? ' 📎' : ''}</div>
      ${t.ref ? `<div class="mi-r">${MAIL_REF_ICON[t.ref.type] || ''} ${esc(t.ref.label)}</div>` : ''}
      <div class="mi-b m">${esc(t.last?.body || '')}</div></button>`).join('')
    || `<p class="m small" style="padding:14px">${M.q ? 'Nic nie znaleziono.' : { inbox: 'Brak wiadomości.', sent: 'Nie wysłano jeszcze żadnej wiadomości.', archive: 'Archiwum jest puste.' }[M.box]}</p>`;
}
async function mailShowThread(id) {
  M.open = id;
  const box = document.getElementById('mail-main'); if (!box) return;
  document.querySelector('.mail')?.classList.add('has-open');
  document.querySelectorAll('.mail-it').forEach((b) => b.classList.toggle('on', Number(b.dataset.mailopen) === id));
  let t;
  try { t = await api(`/api/mail/${id}`); } catch (e) { box.innerHTML = `<p class="m" style="padding:20px">${esc(e.message)}</p>`; return; }
  M.thread = t;
  const it = document.querySelector(`.mail-it[data-mailopen="${id}"]`); if (it) { it.classList.remove('unread'); it.querySelector('.mi-dot')?.remove(); }
  refreshMailUnread();
  const lastMine = [...t.messages].reverse().find((m) => m.mine);
  box.innerHTML = `<div class="mt-head">
      <button class="btn sm mt-back" data-mailback>‹ Wróć</button>
      <h2>${esc(t.subject)}</h2>
      <div class="mt-who">👥 ${t.members.map((m) => `<span class="pill ${m.id === S.me.id ? 'grey' : 'blue'}">${esc(m.id === S.me.id ? 'Ty' : m.name)}${m.hub ? ' · panel' : ''}</span>`).join(' ')}</div>
      ${mailRefCard(t.ref, true)}
      <div class="btn-row"><button class="btn sm" data-mailarch="${t.archived ? 0 : 1}">${t.archived ? '↩ Przywróć z archiwum' : '🗄 Do archiwum'}</button><button class="btn sm" data-mailunr>● Oznacz jako nieprzeczytane</button><button class="btn sm" data-mailadd>＋ Dodaj osobę</button></div>
    </div>
    <div class="mt-msgs">${t.messages.map((m) => `<div class="mt-msg ${m.mine ? 'mine' : ''}">
      <div class="mt-mh">${avatar(m.fromId)}<b>${esc(m.mine ? 'Ty' : m.from)}</b><small>${fmtDT(m.at)}</small></div>
      <div class="mt-body">${esc(m.body).replace(/\n/g, '<br>')}</div>
      ${m.files.length ? `<div class="mt-files">${m.files.map((f) => `<a class="btn sm" href="/api/mail-file/${f.id}" target="_blank" rel="noopener">📎 ${esc(f.filename)} <span class="m">${fmtSize(f.size)}</span></a>`).join('')}</div>` : ''}
      ${m === lastMine ? `<div class="mt-read m small">${m.notReadBy.length ? `✓ wysłano · czeka na: ${esc(m.notReadBy.join(', '))}` : ''}${m.readBy.length ? `${m.notReadBy.length ? ' · ' : ''}✓✓ przeczytali: ${esc(m.readBy.join(', '))}` : ''}</div>` : ''}
    </div>`).join('')}</div>
    <form class="mt-reply" data-mailreply>
      <textarea name="body" rows="3" placeholder="Odpowiedz… (Ctrl+Enter wysyła)"></textarea>
      <div class="btn-row"><label class="btn sm">📎 Załącz<input type="file" name="files" multiple hidden></label><span class="m small" data-mpicked></span><span class="spacer"></span><button class="btn pri">Wyślij odpowiedź</button></div>
    </form>`;
  const msgs = box.querySelector('.mt-msgs'); msgs.scrollTop = msgs.scrollHeight;
  box.querySelector('input[type=file]').addEventListener('change', (e) => { box.querySelector('[data-mpicked]').textContent = [...e.target.files].map((f) => f.name).join(', '); });
  box.querySelector('textarea').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); box.querySelector('[data-mailreply]').requestSubmit(); } });
}
function openMail(id) {
  M.open = Number(id) || null;
  if (typeof closeFull === 'function' && S.full) { try { closeFull(); } catch { /* */ } }
  if (S.view === '__mail') renderView(); else go('__mail');
}

/* ---------- nowa wiadomość ---------- */
async function mailCompose({ to = [], subject = '', ref = null, body = '' } = {}) {
  const ppl = await mailPeople();
  let prev = [];
  if (ref) { try { prev = await api(`/api/mail?ref=${ref.type}:${ref.id}`); } catch { /* */ } }
  const chosen = new Set(to.map(Number));
  // prośba o termin / zadanie od kierownictwa bez wskazanego autora → domyślnie konto panelu (kierownictwo)
  if (!chosen.size && ref && ['request', 'task'].includes(ref.type)) { const h = ppl.find((p) => p.hub); if (h) chosen.add(h.id); }
  const m = modal(ref ? '✉️ Napisz w tej sprawie' : '✏️ Nowa wiadomość', `
    ${ref ? mailRefCard({ ...ref, typeName: ref.typeName || '' }) : ''}
    ${prev.length ? `<div class="mprev"><div class="m small">Wcześniejsze wiadomości w tej sprawie:</div>${prev.map((t) => `<button type="button" class="mprev-it" data-mailjump="${t.id}">✉️ <b>${esc(t.subject)}</b> <span class="m">· ${t.count} ${t.count === 1 ? 'wiadomość' : 'wiadomości'} · ${fmtDT(t.lastAt)}</span></button>`).join('')}</div>` : ''}
    <div class="field"><span class="lbl">Do kogo *</span>
      <div class="mto" data-mto>${[...chosen].map((id) => { const p = ppl.find((x) => x.id === id); return p ? `<span class="pill blue" data-mto-x="${id}">${esc(p.name)} ✕</span>` : ''; }).join('')}</div>
      <input class="mail-q" placeholder="Wpisz imię lub nazwisko…" data-mtoq autocomplete="off">
      <div class="mto-list" data-mtol hidden></div></div>
    <label class="field"><span>Temat *</span><input name="subject" maxlength="200" value="${esc(subject)}" required></label>
    <label class="field"><span>Treść</span><textarea name="body" rows="7">${esc(body)}</textarea></label>
    <label class="drop">📎 Załączniki (opcjonalnie)<input type="file" name="files" multiple></label><div class="m small" data-mpicked></div>`, {
    wide: true, submit: 'Wyślij',
    onSubmit: async (fd, form) => {
      if (!chosen.size) throw new Error('Wybierz, do kogo piszesz');
      const out = new FormData();
      out.append('subject', fd.get('subject') || ''); out.append('body', fd.get('body') || ''); out.append('to', [...chosen].join(','));
      if (ref) { out.append('refType', ref.type); out.append('refId', ref.id); out.append('refLabel', ref.label || ''); }
      [...form.querySelector('input[type=file]').files].forEach((f) => out.append('files', f));
      const j = await api('/api/mail', { method: 'POST', body: out });
      toast('Wiadomość wysłana');
      M.box = 'sent'; openMail(j.id);
    },
  });
  const f = m.form;
  const drawTo = () => { f.querySelector('[data-mto]').innerHTML = [...chosen].map((id) => { const p = ppl.find((x) => x.id === id); return p ? `<span class="pill blue" data-mto-x="${id}">${esc(p.name)} ✕</span>` : ''; }).join(''); };
  const q = f.querySelector('[data-mtoq]'); const l = f.querySelector('[data-mtol]');
  const drawList = () => {
    const s = fold(q.value.trim());
    const hits = ppl.filter((p) => !chosen.has(p.id) && (!s || fold(p.name).includes(s))).slice(0, 12);
    l.hidden = !hits.length; l.innerHTML = hits.map((p) => `<button type="button" data-mto-add="${p.id}">${esc(p.name)} <span class="m small">${esc(ROLE_NAMES[p.role] || '')}</span></button>`).join('');
  };
  q.addEventListener('input', drawList); q.addEventListener('focus', drawList);
  f.addEventListener('click', (e) => {
    const a = e.target.closest('[data-mto-add]'); if (a) { chosen.add(Number(a.dataset.mtoAdd)); q.value = ''; drawTo(); drawList(); q.focus(); return; }
    const x = e.target.closest('[data-mto-x]'); if (x) { chosen.delete(Number(x.dataset.mtoX)); drawTo(); return; }
    const jmp = e.target.closest('[data-mailjump]'); if (jmp) { f.closest('.modal-bg')?.remove(); openMail(jmp.dataset.mailjump); }
    if (!e.target.closest('[data-mtol],[data-mtoq]')) l.hidden = true;
  });
  f.querySelector('input[type=file]').addEventListener('change', (e) => { f.querySelector('[data-mpicked]').textContent = [...e.target.files].map((x) => x.name).join(', '); });
  (to.length ? f.querySelector('[name=subject]') : q).focus();
}
async function mailAddPerson() {
  const t = M.thread; if (!t) return;
  const ppl = (await mailPeople()).filter((p) => !t.members.some((m) => m.id === p.id));
  modal('＋ Dodaj osobę do rozmowy', `<p class="m small">Dodana osoba zobaczy całą dotychczasową historię tego wątku.</p><div class="chk-grid">${ppl.map((p) => `<label><input type="checkbox" name="u" value="${p.id}"> ${esc(p.name)}</label>`).join('')}</div>
    <label class="field"><span>Wiadomość</span><textarea name="body" rows="3">Dołączam do rozmowy.</textarea></label>`, {
    submit: 'Dodaj i wyślij',
    onSubmit: async (fd) => {
      const u = fd.getAll('u'); if (!u.length) throw new Error('Zaznacz osoby');
      await api(`/api/mail/${t.id}/reply`, { method: 'POST', body: { body: fd.get('body') || 'Dołączam do rozmowy.', addTo: u } });
      mailShowThread(t.id); mailLoadList();
    },
  });
}

/* ---------- zdarzenia ---------- */
document.addEventListener('click', async (e) => {
  const r = e.target.closest('[data-mailopenref]'); if (r) { const [t, id] = r.dataset.mailopenref.split('|'); return mailOpenRef(t, id); }
  const w = e.target.closest('[data-mailref]');
  if (w) {
    e.preventDefault(); e.stopPropagation();
    const [type, id, ...lab] = w.dataset.mailref.split('|'); const label = lab.join('|');
    return mailCompose({ to: (w.dataset.mailto || '').split(',').map(Number).filter((x) => x && x !== S.me.id), subject: w.dataset.mailsubj || `W sprawie: ${label}`.slice(0, 200), ref: { type, id: Number(id), label, typeName: { request: 'Prośba o termin', task: 'Zadanie', meeting: 'Spotkanie', client: 'Klient', complaint: 'Reklamacja', project: 'Projekt' }[type] } });
  }
  if (!e.target.closest('.mail')) return;
  const nb = e.target.closest('[data-mailnew]'); if (nb) return mailCompose();
  const bx = e.target.closest('[data-mailbox]'); if (bx) { M.box = bx.dataset.mailbox; M.open = null; return renderView(); }
  const op = e.target.closest('[data-mailopen]'); if (op) return mailShowThread(Number(op.dataset.mailopen));
  if (e.target.closest('[data-mailback]')) { M.open = null; document.querySelector('.mail')?.classList.remove('has-open'); return mailLoadList(); }
  try {
    const ar = e.target.closest('[data-mailarch]'); if (ar) { await api(`/api/mail/${M.open}/archive`, { method: 'POST', body: { archived: ar.dataset.mailarch === '1' } }); toast(ar.dataset.mailarch === '1' ? 'Przeniesiono do archiwum' : 'Przywrócono'); M.open = null; return renderView(); }
    if (e.target.closest('[data-mailunr]')) { await api(`/api/mail/${M.open}/unread`, { method: 'POST' }); M.open = null; await refreshMailUnread(); return renderView(); }
    if (e.target.closest('[data-mailadd]')) return mailAddPerson();
  } catch (er) { toast(er.message, true); }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-mailreply]'); if (!f) return;
  e.preventDefault();
  const body = f.querySelector('textarea').value.trim(); const files = f.querySelector('input[type=file]').files;
  if (!body && !files.length) return;
  const btn = f.querySelector('button.pri'); btn.disabled = true;
  try {
    const out = new FormData(); out.append('body', body); [...files].forEach((x) => out.append('files', x));
    await api(`/api/mail/${M.open}/reply`, { method: 'POST', body: out });
    await mailShowThread(M.open); mailLoadList();
  } catch (er) { toast(er.message, true); } finally { btn.disabled = false; }
});
let mailQT;
document.addEventListener('input', (e) => { if (e.target.matches('[data-mailq]')) { clearTimeout(mailQT); mailQT = setTimeout(() => { M.q = e.target.value.trim(); mailLoadList(); }, 250); } });
