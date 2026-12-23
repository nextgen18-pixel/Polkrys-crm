'use strict';
/* RTM CRM – Reklamacje, Pliki, Czat, Administracja, okna ustawień */

/* ================= Reklamacje ================= */
S.complFilter = { status: 'open', client: '', owner: '', bok: '' };
const COMPL_STATUS = [['new', 'Nowa'], ['progress', 'W trakcie'], ['closed', 'Zamknięta']];
async function renderComplaints(v, sec) {
  await loadClients();
  S.complaints = await api('/api/complaints');
  const f = S.complFilter;
  const list = S.complaints.filter((k) => (f.status === 'all' || (f.status === 'open' ? k.status !== 'closed' : k.status === f.status))
    && (!f.client || k.clientId === Number(f.client)) && (!f.owner || k.ownerId === Number(f.owner)) && (!f.bok || k.bokId === Number(f.bok))
    && (!S.q || fold([k.number, k.clientName, k.description].join(' ')).includes(fold(S.q))));
  const cnt = (s) => S.complaints.filter((k) => (s === 'open' ? k.status !== 'closed' : s === 'all' ? true : k.status === s)).length;
  const edit = canEditSection(sec.id);
  v.innerHTML = `
    <div class="toolbar">
      <div class="seg">${[['open', 'Otwarte'], ['new', 'Nowe'], ['progress', 'W trakcie'], ['closed', '🗄 Archiwum (rozwiązane)'], ['all', 'Wszystkie']].map(([k, l]) => `<button data-cf2="status" data-v="${k}" class="${f.status === k ? 'on' : ''}">${l} (${cnt(k)})</button>`).join('')}</div>
      <label class="chip-sel ${f.client ? 'on' : ''}"><span>Klient</span><select data-csel="client">${clientOpts(f.client, 'wszyscy')}</select></label>
      <label class="chip-sel ${f.owner ? 'on' : ''}"><span>Opiekun</span><select data-csel="owner">${userOpts(f.owner, (u) => u.role !== 'bok', 'wszyscy')}</select></label>
      <label class="chip-sel ${f.bok ? 'on' : ''}"><span>Opiekun BOK</span><select data-csel="bok">${userOpts(f.bok, (u) => u.role === 'bok' || u.role === 'admin', 'wszyscy')}</select></label>
      <span class="spacer"></span>
      <button class="btn sm" data-compl-xls title="Pobierz reklamacje do Excela">⇩ Excel</button>
      ${edit ? '<button class="btn pri" data-compl-new>＋ Nowa reklamacja</button>' : ''}
    </div>
    ${!list.length ? `<div class="empty card glass">${f.status === 'closed' ? 'Archiwum jest puste – trafiają tu reklamacje zamknięte z opisem rozwiązania.' : 'Brak reklamacji.'}</div>` : isMobile() ? `<div class="cards">${list.map((k) => `
      <div class="ccard glass" data-copen="${k.id}"><div class="cc-h"><div class="cc-main"><b>${esc(k.number)} · ${esc(k.clientName)}</b>
        <small>${esc(k.description.slice(0, 90))}</small>${k.status === 'closed' && k.resolution ? `<small>✔ ${esc(k.resolution.slice(0, 90))}</small>` : ''}<div class="cc-meta">${complStatusPill(k.status)}${k.status !== 'closed' && k.dueAt ? `<span class="pill ${k.overdue ? 'red' : 'grey'}">📅 ${esc(fmtWhen(k.dueAt))}</span>` : ''}<span class="m">${fmtDT(k.occurredAt)}</span>${k.files.length ? `<span class="m">📎 ${k.files.length}</span>` : ''}</div></div>
        <div class="cc-av">${k.assigneeId ? avatar(k.assigneeId) : ''}</div></div></div>`).join('')}</div>`
    : `<div class="card glass tbl-wrap"><table class="t"><thead><tr><th>Nr</th><th>Klient</th><th>Czas zdarzenia</th><th>Opis</th><th>Status</th>${f.status !== 'closed' ? '<th>Termin</th>' : ''}${f.status === 'closed' ? '<th>Jak rozwiązano</th><th>Rozwiązano</th>' : ''}<th>📎</th><th>Odpowiedzialny</th><th>Zgłosił</th></tr></thead>
      <tbody>${list.map((k) => `<tr class="r" data-copen="${k.id}"><td><b>${esc(k.number)}</b></td><td class="nm"><b>${esc(k.clientName)}</b></td><td>${fmtDT(k.occurredAt)}</td>
        <td class="m ellip" style="max-width:340px">${esc(k.description)}</td><td>${complStatusPill(k.status)}</td>${f.status !== 'closed' ? `<td>${k.status === 'closed' ? '' : k.dueAt ? `<span class="pill ${k.overdue ? 'red' : 'grey'}">${k.overdue ? '⚠ ' : ''}${esc(fmtWhen(k.dueAt))}</span>` : '<span class="m">–</span>'}</td>` : ''}${f.status === 'closed' ? `<td class="m ellip" style="max-width:300px">${esc(k.resolution)}</td><td class="m">${fmtDate(k.resolvedAt)} ${esc(k.resolvedBy)}</td>` : ''}<td>${k.files.length || ''}</td>
        <td>${k.assigneeId ? avatar(k.assigneeId) + ' <span class="m">' + esc(k.assignee) + '</span>' : '–'}</td><td class="m">${esc(k.createdBy)}</td></tr>`).join('')}</tbody></table></div>`}`;
}
async function openComplaint(id) {
  if (!S.complaints) S.complaints = await api('/api/complaints');
  const k = S.complaints.find((x) => x.id === id);
  if (k) complaintDialog(k);
}
/* Wybór klienta z całej bazy CRM (bez wglądu w szczegóły) */
async function fillClientDirectory(preset) {
  const sel = document.querySelector('[data-kdsel]'); const q = document.querySelector('[data-kdq]');
  if (!sel) return;
  let all = [];
  try { all = await api('/api/client-directory'); } catch (er) { all = S.clients.map((c) => ({ id: c.id, name: c.name, city: c.city || '', mine: true, owner: '' })); }
  const draw = () => {
    const f = fold(q.value || '');
    const cur = Number(sel.value) || Number(preset) || 0;
    const hit = (c) => !f || fold(`${c.name} ${c.city} ${c.owner}`).includes(f);
    const opt = (c) => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${esc(c.name)}${c.city ? ' · ' + esc(c.city) : ''}${c.lead ? ' (potencjalny)' : ''}${!c.mine && c.owner ? ' — opiekun: ' + esc(c.owner) : ''}</option>`;
    const mine = all.filter((c) => c.mine && hit(c)); const other = all.filter((c) => !c.mine && hit(c));
    sel.innerHTML = (mine.length ? `<optgroup label="Moi klienci">${mine.slice(0, 300).map(opt).join('')}</optgroup>` : '')
      + (other.length ? `<optgroup label="Pozostali klienci w CRM">${other.slice(0, 300).map(opt).join('')}</optgroup>` : '')
      || '<option value="" disabled>Brak klientów pasujących do wyszukiwania</option>';
  };
  q.addEventListener('input', draw); draw();
  if (preset) sel.value = String(preset);
}
async function complaintDialog(k, presetClient) {
  await loadClients();
  const sec = S.cfg.sections.find((s) => s.type === 'complaints');
  const closed = k?.status === 'closed';
  const ro = (sec ? !canEditSection(sec.id) : true) || (closed && !S.me.isAdmin);
  const at = k?.occurredAt ? new Date(k.occurredAt) : new Date();
  if (!k && !ro) setTimeout(() => fillClientDirectory(presetClient), 0);
  const m = modal(k ? `Reklamacja ${k.number}` : 'Nowa reklamacja', `
    <label class="field"><span>Klient *</span>${ro || k ? `<select name="clientId" disabled><option value="${k?.clientId || ''}">${esc(k?.clientName || '')}</option></select>` : `<input type="search" data-kdq placeholder="🔍 Szukaj w całej bazie klientów CRM (nazwa, miejscowość, opiekun)…" autocomplete="off">
      <select name="clientId" data-kdsel required size="6" class="kdsel"><option value="">wczytywanie…</option></select>
      <small class="m">Możesz wybrać każdego klienta w CRM, np. w zastępstwie za osobę na urlopie. Widzisz tylko nazwę i opiekuna, bez notatek i spotkań. Opiekun dostanie powiadomienie.</small>`}</label>
    <div class="grid2">
      <label class="field"><span>Data zdarzenia *</span><input type="date" name="date" value="${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}" ${ro ? 'disabled' : ''}></label>
      <label class="field"><span>Godzina</span><input type="time" name="time" value="${pad(at.getHours())}:${pad(at.getMinutes())}" ${ro ? 'disabled' : ''}></label>
    </div>
    <label class="field"><span>Opis *</span><textarea name="description" rows="5" ${ro ? 'readonly' : ''}>${esc(k?.description || '')}</textarea></label>
    <div class="grid2">
      <label class="field"><span>Status</span>${closed ? `<div><span class="pill green">✔ Zamknięta – w archiwum</span></div>${S.me.isAdmin ? `<select name="status" class="mt"><option value="closed" selected>— zostaw w archiwum —</option><option value="progress">↺ Otwórz ponownie (W trakcie)</option></select>` : ''}` : `<select name="status" ${ro ? 'disabled' : ''}>${optList(COMPL_STATUS.filter((x) => x[0] !== 'closed'), k?.status || 'new')}</select>`}</label>
      <label class="field"><span>Odpowiedzialny</span><select name="assigneeId" ${ro ? 'disabled' : ''}>${userOpts(k?.assigneeId || (S.me.role === 'bok' ? S.me.id : ''))}</select></label>
    </div>
    ${closed ? '' : `<div class="grid2">
      <label class="field"><span>Termin rozwiązania</span><input type="datetime-local" name="dueAt" value="${k ? (k.dueAt ? toLocalInput(k.dueAt) : '') : toLocalInput(new Date(Date.now() + 7 * 864e5).setHours(15, 0, 0, 0))}" ${ro ? 'disabled' : ''}></label>
      <label class="field"><span>Przypomnienie</span><select name="remindBefore" ${ro ? 'disabled' : ''}>${optList(REMIND_OPTS, k ? (k.remindBefore ?? '') : 1440)}</select></label>
    </div>${k?.overdue ? '<div class="hint red-hint">⚠ Termin rozwiązania minął – zamknij reklamację albo przesuń termin.</div>' : ''}`}
    ${k ? `<div class="btn-row"><button type="button" class="btn sm" data-mailref="complaint|${k.id}|${esc(k.number + ' · ' + k.clientName)}">✉️ Napisz w tej sprawie</button></div>` : ''}
    <div class="field"><span class="lbl">Załączniki</span>
      <ul class="evs">${(k?.files || []).map((f) => `<li data-cfid="${f.id}"><a href="/api/complaint-files/${f.id}" target="_blank" rel="noopener">📎 ${esc(f.filename)}</a><span class="m">${fmtSize(f.size)}</span>${ro ? '' : '<button type="button" class="icon-btn del" data-cfdel>✕</button>'}</li>`).join('') || (k ? '<li class="m">Brak.</li>' : '')}</ul>
      ${ro ? '' : '<label class="drop">📎 Wybierz zdjęcia, PDF… <input type="file" name="files" multiple></label><div class="m small" data-picked></div>'}
    </div>
    ${closed ? `<div class="resolved-box"><b>✔ Jak rozwiązano</b> <span class="m small">· ${esc(k.resolvedBy)}, ${fmtDT(k.resolvedAt)}</span>
      ${S.me.isAdmin ? `<textarea name="resolution" rows="3">${esc(k.resolution)}</textarea>` : `<div class="nb">${esc(k.resolution)}</div>`}</div>` : ''}
    <div class="hint small">Reklamacji nie można usuwać – po rozwiązaniu zamknij ją przyciskiem „✔ Zamknij reklamację”, trafi do archiwum. Reklamacje nie trafiają do kalendarza. Otwarte reklamacje widać na Pulpicie i w karcie klienta.${k ? ` Zgłosił: ${esc(k.createdBy)}, ${fmtDT(k.createdAt)}.` : ''}</div>
    ${k && !closed && !ro ? '<button type="button" class="btn sm ok" data-compl-close>✔ Zamknij reklamację (rozwiązana)</button>' : ''}`, {
    wide: true, submit: k ? 'Zapisz' : 'Zapisz reklamację', cancel: ro ? 'Zamknij' : 'Anuluj',
    onSubmit: ro ? null : async (fd, form) => {
      const body = { clientId: k ? k.clientId : Number(fd.get('clientId')), description: String(fd.get('description')).trim(), status: fd.get('status') || k?.status, assigneeId: Number(fd.get('assigneeId')) || null,
        ...(fd.get('resolution') !== null ? { resolution: String(fd.get('resolution')) } : {}),
        ...(fd.get('dueAt') !== null ? { dueAt: fd.get('dueAt') ? new Date(fd.get('dueAt')).getTime() : null, remindBefore: fd.get('remindBefore') === '' ? null : Number(fd.get('remindBefore')) } : {}),
        occurredAt: new Date(`${fd.get('date')}T${fd.get('time') || '00:00'}`).toISOString() };
      if (!body.clientId) throw new Error('Wybierz klienta');
      if (!body.description) throw new Error('Opisz reklamację');
      let id = k?.id;
      if (k) await api(`/api/complaints/${k.id}`, { method: 'PATCH', body }); else id = (await api('/api/complaints', { method: 'POST', body })).id;
      const files = form.querySelector('input[type=file]')?.files;
      if (files?.length) { const f2 = new FormData(); [...files].forEach((f) => f2.append('files', f)); await api(`/api/complaints/${id}/files`, { method: 'POST', body: f2 }); }
      toast(k ? 'Zapisano' : 'Zapisano reklamację');
      S.complaints = null;
      if (S.detail.has(body.clientId)) refreshClient(body.clientId);
      const s = sectionById(S.view); if (s?.type === 'complaints' || s?.type === 'dashboard') renderView();
    },
  });
  m.form.querySelector('input[type=file]')?.addEventListener('change', (e) => { m.form.querySelector('[data-picked]').textContent = [...e.target.files].map((f) => f.name).join(', '); });
  m.form.querySelectorAll('[data-cfdel]').forEach((b) => b.addEventListener('click', async () => {
    const li = b.closest('[data-cfid]');
    await api(`/api/complaint-files/${li.dataset.cfid}`, { method: 'DELETE' }); li.remove(); toast('Usunięto plik');
  }));
  m.form.querySelector('[data-compl-close]')?.addEventListener('click', () => closeComplaintDialog(k));
}
/* Zamknięcie reklamacji – wymagany opis rozwiązania; reklamacja trafia do archiwum */
function closeComplaintDialog(k) {
  modal(`Zamknij reklamację ${k.number}`, `
    <p class="muted">Klient: <b>${esc(k.clientName)}</b><br>${esc(k.description.slice(0, 200))}</p>
    <label class="field"><span>Jak rozwiązano reklamację? *</span><textarea name="resolution" rows="5" required data-mention placeholder="np. Wymieniono 20 opakowań, klient otrzymał korektę faktury nr …"></textarea></label>
    <p class="m small">Po zamknięciu reklamacja trafi do <b>archiwum</b> – nie da się jej usunąć. Opis rozwiązania, data i Twoje imię zostaną zapisane.</p>`, {
    submit: '✔ Zamknij i przenieś do archiwum',
    onSubmit: async (fd) => {
      const resolution = String(fd.get('resolution') || '').trim();
      if (resolution.length < 3) throw new Error('Opisz, jak rozwiązano reklamację');
      await api(`/api/complaints/${k.id}`, { method: 'PATCH', body: { status: 'closed', resolution } });
      S.complaints = null; toast(`Reklamacja ${k.number} zamknięta – w archiwum`);
      if (k.clientId && S.detail.has(k.clientId)) refreshClient(k.clientId);
      const s = sectionById(S.view); if (s?.type === 'complaints' || s?.type === 'dashboard') renderView();
    },
  });
}
function complaintsExportDialog() {
  const st = S.complFilter.status;
  modal('Reklamacje do Excela', `<label class="field"><span>Które reklamacje</span><select name="w">${optList([['all', 'Wszystkie (otwarte i archiwum)'], ['open', 'Tylko otwarte'], ['closed', 'Tylko archiwum (rozwiązane)']], st === 'closed' ? 'closed' : st === 'all' ? 'all' : 'open')}</select></label>
    <p class="m small">Plik zawiera m.in.: numer, klienta, opis, status, odpowiedzialnego, opiekunów, opis rozwiązania, datę rozwiązania i kto rozwiązał.</p>`, {
    submit: '⇩ Pobierz', onSubmit: (fd) => { location.href = `/api/complaints/export?status=${fd.get('w')}`; },
  });
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#view')) return;
  if (e.target.closest('[data-compl-xls]')) return complaintsExportDialog();
  const f = e.target.closest('[data-cf2]'); if (f) { S.complFilter[f.dataset.cf2] = f.dataset.v; return renderView(); }
  if (e.target.closest('[data-compl-new]')) return complaintDialog(null);
  const o = e.target.closest('[data-copen]'); if (o) openComplaint(Number(o.dataset.copen));
});
document.addEventListener('change', (e) => { const s = e.target.closest('[data-csel]'); if (s && s.closest('#view')) { S.complFilter[s.dataset.csel] = s.value; renderView(); } });

/* ================= Pliki ================= */
// Moje pliki (prywatne, „Tylko ja” – nie widzi ich nikt inny, także administrator) · Udostępnione mi (z oznaczeniem „NOWY”, dopóki nie otworzysz) · Dla wszystkich
S.fileFilter = { mode: 'mine', type: '', client: '' };
S.newFiles = 0;
const fileKind = (m) => (/^image\//.test(m) ? 'img' : m === 'application/pdf' ? 'pdf' : /sheet|excel|csv/.test(m) ? 'xls' : /word|document/.test(m) ? 'doc' : 'other');
async function refreshNewFiles() {
  try { const n = (await api('/api/files/unseen')).count || 0; if (n !== S.newFiles) { S.newFiles = n; if (typeof renderNav === 'function') renderNav(); } } catch { /* brak sekcji Pliki */ }
}
async function renderFiles(v, sec) {
  await loadClients();
  const files = await api('/api/files');
  const f = S.fileFilter;
  const shared = files.filter((x) => !x.mine && x.sharedBy);
  const nNew = shared.filter((x) => x.isNew).length;
  if (S.newFiles !== nNew) { S.newFiles = nNew; renderNav(); }
  if (f.auto !== false && nNew && f.mode === 'mine' && !f.touched) f.mode = 'shared';
  const inMode = (x) => (f.mode === 'all' ? true : f.mode === 'mine' ? x.mine : f.mode === 'shared' ? !x.mine && x.visibility !== 'all' : x.visibility === 'all');
  const list = files.filter((x) => inMode(x)
    && (!f.type || fileKind(x.mime) === f.type) && (!f.client || x.clientId === Number(f.client))
    && (!S.q || fold([x.filename, x.description, x.clientName, x.uploadedBy, x.sharedBy, x.origin].join(' ')).includes(fold(S.q))));
  if (f.mode === 'shared') list.sort((a, b) => (b.isNew - a.isNew) || ((b.sharedAt || b.createdAt) - (a.sharedAt || a.createdAt)));
  const visHtml = (x) => (x.visibility === 'all' ? '<span class="pill blue">Wszyscy</span>' : x.visibility === 'me' ? '<span class="pill grey">🔒 tylko ja</span>'
    : [...x.roles.map((r) => `<span class="pill orange">${esc(ROLE_NAMES[r] || r)}</span>`), ...x.users.map((u) => avatar(u))].join(''));
  const thumb = (x) => { const k = fileKind(x.mime); return k === 'img' ? `<img src="/api/files/${x.id}?thumb=1" alt="" loading="lazy">` : `<span>${{ pdf: 'PDF', xls: 'XLS', doc: 'DOC' }[k] || (x.filename.split('.').pop() || '').toUpperCase().slice(0, 4)}</span>`; };
  const cnt = (n, red) => (n ? ` <span class="cnt${red ? ' red' : ''}">${n}</span>` : '');
  const tab = (m, l, n, red) => `<button data-ff="mode" data-v="${m}" class="${f.mode === m ? 'on' : ''}">${l}${cnt(n, red)}</button>`;
  const hint = { mine: 'Twoje pliki. „🔒 tylko ja” widzisz wyłącznie Ty. Przycisk „Udostępnij” wysyła plik wybranym osobom – trafi do ich zakładki „Udostępnione mi”.',
    shared: 'Pliki, które ktoś Ci udostępnił. „NOWY” znika po otwarciu. „Zapisz u siebie” robi Twoją kopię w „Moich plikach”.',
    common: 'Pliki widoczne dla wszystkich w firmie.', all: 'Wszystkie pliki, które możesz zobaczyć.' }[f.mode];
  v.innerHTML = `
    <div class="toolbar">
      <div class="seg">${tab('mine', '📁 Moje pliki', files.filter((x) => x.mine).length)}${tab('shared', '📨 Udostępnione mi', nNew || shared.filter((x) => x.visibility !== 'all').length, !!nNew)}${tab('common', '🏢 Dla wszystkich')}${tab('all', 'Wszystkie')}</div>
      <label class="chip-sel ${f.type ? 'on' : ''}"><span>Typ</span><select data-fsel="type">${optList([['', 'wszystkie'], ['pdf', 'PDF'], ['img', 'Zdjęcia'], ['xls', 'Arkusze'], ['doc', 'Dokumenty'], ['other', 'Inne']], f.type)}</select></label>
      <label class="chip-sel ${f.client ? 'on' : ''}"><span>Klient</span><select data-fsel="client">${clientOpts(f.client, 'wszyscy')}</select></label>
      <span class="spacer"></span>
      ${canEditSection(sec.id) ? '<button class="btn pri" data-file-up>⇧ Dodaj plik</button>' : ''}
    </div>
    <p class="m small" style="margin:-4px 2px 12px">${hint}</p>
    <div class="files">${list.map((x) => `<div class="file glass${x.isNew ? ' fnew' : ''}" data-fid="${x.id}">
      <a class="th k-${fileKind(x.mime)}" href="/api/files/${x.id}" target="_blank" rel="noopener" data-fopen>${thumb(x)}${x.isNew ? '<em class="fnew-b">NOWY</em>' : ''}</a>
      <div class="fb"><b title="${esc(x.filename)}">${esc(x.filename)}</b>
        ${x.sharedBy && !x.mine ? `<small class="fsh">📨 Udostępnione od <b>${esc(x.sharedBy)}</b>${x.sharedAt ? ' · ' + fmtDT(x.sharedAt) : ''}</small>` : ''}
        <small>${fmtSize(x.size)} · ${x.mine ? 'Ty' : esc(x.uploadedBy)} · ${fmtDate(x.createdAt)}</small>
        ${x.origin ? `<small class="fsh">↪ ${esc(x.origin)}</small>` : ''}
        ${x.clientName ? `<small>👤 ${esc(x.clientName)}</small>` : ''}${x.description ? `<small class="ellip">${esc(x.description)}</small>` : ''}
        <div class="vis">👁 ${visHtml(x)}</div>
        <div class="btn-row"><a class="btn sm" href="/api/files/${x.id}?download=1" data-fopen title="Pobierz">⬇</a>${x.mine
          ? '<button class="btn sm" data-file-share>👥 Udostępnij</button><button class="btn sm" data-file-acc>Kto widzi</button><button class="btn sm danger" data-file-del title="Usuń">✕</button>'
          : `<button class="btn sm" data-file-copy>📥 Zapisz u siebie</button>${x.sharedBy && x.visibility !== 'all' ? '<button class="btn sm" data-file-hide title="Usuń z „Udostępnione mi”">Ukryj</button>' : ''}${S.me.isAdmin && x.visibility === 'all' ? '<button class="btn sm danger" data-file-del title="Usuń">✕</button>' : ''}`}</div>
      </div></div>`).join('') || `<div class="empty card glass">${{ mine: 'Nie masz jeszcze własnych plików. Kliknij „⇧ Dodaj plik”.', shared: 'Nikt Ci jeszcze nic nie udostępnił.' }[f.mode] || 'Brak plików.'}</div>`}</div>`;
  S.filesCache = files;
}
function accessFields(x) {
  const vis = x?.visibility || 'me';
  return `<div class="field"><span class="lbl">Kto może widzieć ten plik? *</span>
    <div class="seg full"><label><input type="radio" name="visibility" value="me" ${vis === 'me' ? 'checked' : ''}> 🔒 Tylko ja</label><label><input type="radio" name="visibility" value="custom" ${vis === 'custom' ? 'checked' : ''}> 👥 Wybrane osoby</label><label><input type="radio" name="visibility" value="all" ${vis === 'all' ? 'checked' : ''}> 🏢 Wszyscy</label></div>
    <div class="pick" data-pick>
      <div class="m small">Osoby:</div><div class="chk-grid">${S.cfg.users.filter((u) => u.id !== S.me.id).map((u) => `<label><input type="checkbox" name="users" value="${u.id}" ${x?.users?.includes(u.id) ? 'checked' : ''}> ${esc(u.name)}</label>`).join('')}</div>
      <div class="m small">albo całe role:</div><div class="chk-grid">${Object.keys(ROLE_NAMES).map((r) => `<label><input type="checkbox" name="roles" value="${r}" ${x?.roles?.includes(r) ? 'checked' : ''}> ${ROLE_NAMES[r]}</label>`).join('')}</div>
    </div></div>`;
}
function wireAccess(form) {
  const sync = () => { form.querySelector('[data-pick]').hidden = form.querySelector('input[name=visibility]:checked')?.value !== 'custom'; };
  form.querySelectorAll('input[name=visibility]').forEach((r) => r.addEventListener('change', sync)); sync();
}
function uploadFileDialog() {
  const m = modal('Dodaj plik', `
    <label class="drop big">📄 Wybierz pliki (PDF, zdjęcia, dokumenty)<input type="file" name="files" multiple required></label><div class="m small" data-picked></div>
    ${accessFields(null)}
    <div class="grid2"><label class="field"><span>Powiąż z klientem (opcjonalnie)</span><select name="clientId">${clientOpts('', '— bez klienta —')}</select></label>
    <label class="field"><span>Opis</span><input name="description" maxlength="500"></label></div>`, {
    wide: true, submit: 'Dodaj',
    onSubmit: async (fd, form) => {
      const files = form.querySelector('input[type=file]').files;
      if (!files.length) throw new Error('Wybierz plik');
      const vis = fd.get('visibility');
      if (vis === 'custom' && !fd.getAll('users').length && !fd.getAll('roles').length) throw new Error('Zaznacz osoby, którym udostępniasz plik');
      const out = new FormData();
      [...files].forEach((f) => out.append('files', f));
      out.append('visibility', vis); out.append('users', fd.getAll('users').join(',')); out.append('roles', fd.getAll('roles').join(','));
      out.append('clientId', fd.get('clientId') || ''); out.append('description', fd.get('description') || '');
      await api('/api/files', { method: 'POST', body: out });
      toast(vis === 'custom' ? 'Dodano i udostępniono' : 'Dodano'); S.fileFilter.mode = vis === 'all' ? 'common' : 'mine'; S.fileFilter.touched = true; renderView();
    },
  });
  wireAccess(m.form);
  m.form.querySelector('input[type=file]').addEventListener('change', (e) => { m.form.querySelector('[data-picked]').textContent = [...e.target.files].map((f) => f.name).join(', '); });
}
function shareFileDialog(x) {
  const already = new Set(x.users || []);
  const ppl = S.cfg.users.filter((u) => u.id !== S.me.id);
  const m = modal(`👥 Udostępnij: ${x.filename}`, `
    <p class="m small">Plik pojawi się u tych osób w „Pliki → Udostępnione mi” jako <b>NOWY</b>, z informacją, że jest od Ciebie. Dostaną też powiadomienie.</p>
    <input class="fshare-q" placeholder="Szukaj osoby…" data-fshq>
    <div class="chk-grid" data-fshl>${ppl.map((u) => `<label data-n="${esc(fold(u.name))}"><input type="checkbox" name="users" value="${u.id}" ${already.has(u.id) ? 'checked disabled' : ''}> ${esc(u.name)}${already.has(u.id) ? ' <span class="m small">(ma dostęp)</span>' : ''}</label>`).join('')}</div>`, {
    submit: 'Udostępnij',
    onSubmit: async (fd) => {
      const users = fd.getAll('users');
      if (!users.length) throw new Error('Zaznacz osoby');
      await api(`/api/files/${x.id}/share`, { method: 'POST', body: { users } });
      toast(`Udostępniono: ${users.length} ${users.length === 1 ? 'osobie' : 'osobom'}`); renderView();
    },
  });
  m.form.querySelector('[data-fshq]').addEventListener('input', (e) => { const q = fold(e.target.value); m.form.querySelectorAll('[data-fshl] label').forEach((l) => { l.style.display = !q || l.dataset.n.includes(q) ? '' : 'none'; }); });
}
function copyFileDialog(x) {
  modal(`📥 Zapisz u siebie: ${x.filename}`, `
    <p class="m small">Zrobimy Twoją własną kopię pliku${x.sharedBy ? ` (z dopiskiem „od ${esc(x.sharedBy)}”)` : ''}. Oryginał zniknie z „Udostępnione mi”.</p>
    <div class="seg full"><label><input type="radio" name="visibility" value="me" checked> 📁 Do moich plików (tylko ja)</label><label><input type="radio" name="visibility" value="all"> 🏢 Do plików dla wszystkich</label></div>`, {
    submit: 'Zapisz',
    onSubmit: async (fd) => {
      await api(`/api/files/${x.id}/copy`, { method: 'POST', body: { visibility: fd.get('visibility') } });
      S.fileFilter.mode = fd.get('visibility') === 'all' ? 'common' : 'mine'; S.fileFilter.touched = true;
      toast('Zapisano u Ciebie'); renderView();
    },
  });
}
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view')) return;
  const ff = e.target.closest('[data-ff]'); if (ff) { S.fileFilter[ff.dataset.ff] = ff.dataset.v; S.fileFilter.touched = true; return renderView(); }
  if (e.target.closest('[data-file-up]')) return uploadFileDialog();
  const card = e.target.closest('[data-fid]');
  if (!card) return;
  const x = S.filesCache?.find((f) => f.id === Number(card.dataset.fid));
  if (!x) return;
  if (e.target.closest('[data-fopen]')) return;
  try {
    if (e.target.closest('[data-file-del]')) { if (!(await confirmDialog(`Usunąć plik „${x.filename}”?`))) return; await api(`/api/files/${x.id}`, { method: 'DELETE' }); return renderView(); }
    if (e.target.closest('[data-file-share]')) return shareFileDialog(x);
    if (e.target.closest('[data-file-copy]')) return copyFileDialog(x);
    if (e.target.closest('[data-file-hide]')) { await api(`/api/files/${x.id}/hide`, { method: 'POST' }); toast('Usunięto z „Udostępnione mi”'); return renderView(); }
    if (e.target.closest('[data-file-acc]')) {
      const m = modal(`Kto widzi: ${x.filename}`, accessFields(x), {
        wide: true,
        onSubmit: async (fd) => {
          if (fd.get('visibility') === 'custom' && !fd.getAll('users').length && !fd.getAll('roles').length) throw new Error('Zaznacz osoby lub role');
          await api(`/api/files/${x.id}`, { method: 'PATCH', body: { visibility: fd.get('visibility'), users: fd.getAll('users'), roles: fd.getAll('roles') } });
          toast('Zapisano dostęp'); renderView();
        },
      });
      wireAccess(m.form);
    }
  } catch (er) { toast(er.message, true); }
});
// otwarcie pliku (podgląd albo pobranie) = przeczytany: zdejmij „NOWY” od razu (faza przechwytywania – przed podglądem)
document.addEventListener('click', (e) => {
  const a = e.target.closest('#view [data-fopen]'); if (!a) return;
  const card = a.closest('[data-fid]'); const x = S.filesCache?.find((f) => f.id === Number(card?.dataset.fid));
  if (!x?.isNew) return;
  x.isNew = false; card.classList.remove('fnew'); card.querySelector('.fnew-b')?.remove(); S.newFiles = Math.max(0, S.newFiles - 1); renderNav();
  api(`/api/files/${x.id}/seen`, { method: 'POST' }).catch(() => {});
}, true);
document.addEventListener('change', (e) => { const s = e.target.closest('[data-fsel]'); if (s && s.closest('#view')) { S.fileFilter[s.dataset.fsel] = s.value; renderView(); } });

/* ================= Czat (1:1 i grupy) ================= */
const C = { contacts: [], groups: [], with: null, messages: [], more: false, online: new Set(), unread: 0, drafts: {}, es: null, connId: null, groupMembers: 0 };
function connectEvents() {
  if (!window.EventSource || C.es) return;
  const es = new EventSource('/api/events');
  C.es = es;
  es.addEventListener('hello', (e) => { C.connId = JSON.parse(e.data).connId; reportPresence(); });
  es.addEventListener('presence', (e) => {
    C.online = new Set(JSON.parse(e.data).online);
    C.contacts.forEach((c) => { if (c.online && !C.online.has(c.id)) c.lastSeen = Date.now(); c.online = C.online.has(c.id); });
    updateChatBadge();
    if (sectionById(S.view)?.type === 'chat') renderChatPane(false);
  });
  es.addEventListener('message', (e) => onChatMessage(JSON.parse(e.data)));
  es.addEventListener('notify', (e) => onNotify(JSON.parse(e.data)));
  es.addEventListener('groups', () => { if (sectionById(S.view)?.type === 'chat') loadChatLists().then(() => renderChatPane(false)); refreshUnread(); });
  es.addEventListener('unsend', (e) => {
    const d = JSON.parse(e.data); const m = C.messages.find((x) => x.id === d.id);
    if (m) { m.deleted = true; m.body = ''; }
    if (sectionById(S.view)?.type === 'chat') loadChatLists().then(() => renderChatPane(false));
  });
  es.addEventListener('read', (e) => {
    const d = JSON.parse(e.data);
    if (d.groupId && C.with?.group === d.groupId) { C.messages.forEach((m) => { if (m.id <= d.upTo && m.from !== d.by) m.readBy = (m.readBy || 0) + (m.from === S.me.id ? 1 : 0); }); }
    else if (C.with?.user === d.by) C.messages.forEach((m) => { if (m.to === d.by && !m.readAt) m.readAt = d.at; });
    if (sectionById(S.view)?.type === 'chat') renderChatPane(false);
  });
}
function reportPresence() {
  if (!C.connId) return;
  const onChat = sectionById(S.view)?.type === 'chat';
  api('/api/presence', { method: 'POST', body: { connId: C.connId, visible: !document.hidden && document.hasFocus(), chatWith: onChat && C.with?.user ? C.with.user : null, chatGroup: onChat && C.with?.group ? C.with.group : null } }).catch(() => {});
}
['visibilitychange', 'focus', 'blur'].forEach((ev) => window.addEventListener(ev, reportPresence));
async function refreshUnread() { try { C.unread = (await api('/api/chat/unread')).unread; updateChatBadge(); } catch { /* ignoruj */ } }
function updateChatBadge() {
  const b = document.getElementById('chat-bd'); const o = document.getElementById('online-bd');
  if (!b) return;
  b.hidden = !C.unread; b.textContent = C.unread > 99 ? '99+' : C.unread;
  const others = [...C.online].filter((id) => id !== S.me?.id).length;
  // zielona kropka = ktoś jest online (bez liczby, żeby nie myliła się z nieprzeczytanymi)
  o.hidden = !others; o.textContent = ''; o.closest('button').title = `Czat – ${C.unread ? `nieprzeczytane: ${C.unread} · ` : ''}online: ${others} ${others === 1 ? 'osoba' : 'osób'}`;
  renderNav();
}
const asQ = (w) => (w?.as ? `?as=${w.as}` : '');
const sameW = (a, b) => !!a && !!b && a.user === b.user && (a.as || 0) === (b.as || 0) && (a.group || 0) === (b.group || 0);
/* ---------- Dźwięk nowej wiadomości + miganie tytułu karty (gdy nie patrzysz na tę rozmowę) ---------- */
const chatSoundOn = () => { try { return localStorage.getItem('chat_sound') !== '0'; } catch { return true; } };
let audioCtx = null;
function chatAudio() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch { audioCtx = null; }
  return audioCtx;
}
// przeglądarka pozwala grać dźwięk dopiero po pierwszym kliknięciu na stronie – „odblokowujemy” go od razu
['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, () => chatAudio(), { once: true, capture: true }));
function playChatSound() {
  if (!chatSoundOn()) return;
  const ctx = chatAudio(); if (!ctx) return;
  const t0 = ctx.currentTime;
  // krótki, przyjemny dwutonowy „dzyń”
  [[880, 0], [1320, 0.13]].forEach(([f, d]) => {
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.35, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.45);
    o.connect(g).connect(ctx.destination); o.start(t0 + d); o.stop(t0 + d + 0.5);
  });
}
let titleBlink = null; let titleBase = '';
function blinkTitle(n) {
  if (!titleBase) titleBase = document.title;
  clearInterval(titleBlink); let on = false;
  titleBlink = setInterval(() => { on = !on; document.title = on ? `💬 (${n}) Nowa wiadomość` : titleBase; }, 1000);
}
function stopBlink() { if (titleBlink) { clearInterval(titleBlink); titleBlink = null; document.title = titleBase || document.title; } }
['focus', 'visibilitychange'].forEach((ev) => window.addEventListener(ev, () => { if (!document.hidden && document.hasFocus()) { stopBlink(); C.missed = 0; } }));
function onChatMessage(m) {
  const mine = m.from === S.me.id || m.author === S.me.id;
  const looking = !document.hidden && document.hasFocus();
  const onChat = sectionById(S.view)?.type === 'chat' && looking;
  const w = C.with;
  const isCurrent = m.groupId ? w?.group === m.groupId
    : w?.as ? (m.from === w.user && m.to === w.as) || (m.from === w.as && m.to === w.user)
      : w?.user === (m.from === S.me.id ? m.to : m.from) && (m.to === S.me.id || m.from === S.me.id);
  if (isCurrent && !C.day && !C.messages.some((x) => x.id === m.id)) C.messages.push(m);
  if (!mine) {
    // dźwięk: CRM zminimalizowany / przykryty innym oknem albo otwarta inna rozmowa lub inny ekran
    if (!(onChat && isCurrent)) playChatSound();
    if (!looking) { C.missed = (C.missed || 0) + 1; blinkTitle(C.missed); }
    if (onChat && isCurrent) markRead();
    else { C.unread++; if (!vRoom(m.body)) toast(`💬 ${m.groupName ? m.groupName + ' · ' : ''}${m.fromName}: ${m.body.slice(0, 60)}`); }
    if (vRoom(m.body) && Date.now() - m.at < 120e3) vRing(m);
  }
  updateChatBadge();
  if (sectionById(S.view)?.type === 'chat') loadChatLists().then(() => renderChatPane(isCurrent));
}
async function loadChatLists() {
  [C.contacts, C.groups] = await Promise.all([api('/api/chat/contacts'), api('/api/chat/groups')]);
}
async function renderChatPage(v) {
  v.innerHTML = '<div class="chat glass" id="chat-pane"></div>';
  await loadChatLists();
  renderChatPane(true);
  reportPresence();
}
/* ---------- Załączniki i wiadomości głosowe ---------- */
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function chatFileHtml(f) {
  const url = `/api/chat-file/${f.id}`;
  if (f.voice || /^audio\//.test(f.mime)) return `<div class="chat-att voice">🎤 <audio controls preload="metadata" src="${url}"></audio>${f.duration ? `<small class="m">${fmtDur(f.duration)}</small>` : ''}</div>`;
  if (/^image\/(png|jpe?g|gif|webp)$/.test(f.mime)) return `<a class="chat-att img" href="${url}" target="_blank" rel="noopener" title="${esc(f.name)} – otwórz w pełnym rozmiarze"><img src="${url}" alt="${esc(f.name)}" loading="lazy"></a>`;
  if (/^video\/(mp4|webm)$/.test(f.mime)) return `<div class="chat-att vid"><video controls preload="metadata" src="${url}"></video></div>`;
  const ic = /pdf$/.test(f.mime) ? '📕' : /sheet|excel|csv/.test(f.mime) ? '📊' : /word|document/.test(f.mime) ? '📝' : /zip|rar|7z/.test(f.mime) ? '🗜️' : '📄';
  return `<a class="chat-att file" href="${url}?download=1" title="Pobierz"><span class="fi">${ic}</span><span class="fn"><b>${esc(f.name)}</b><small class="m">${fmtSize(f.size)} · pobierz</small></span></a>`;
}
async function chatSend(w, payload) {
  if (C.day) { C.day = null; await loadConv().catch(() => {}); }
  const m = await api(w.group ? `/api/chat/groups/${w.group}/messages` : `/api/chat/${w.user}`, { method: 'POST', body: { ...payload, ...(w.as ? { as: w.as } : {}) } });
  if (JSON.stringify(C.with) === JSON.stringify(w) && !C.messages.some((x) => x.id === m.id)) { C.messages.push(m); renderChatPane(true); }
  return m;
}
async function chatUploadFiles(files, extra = {}) {
  const w = C.with; if (!w || !files.length) return;
  for (const file of files) {
    toast(`Wysyłanie: ${file.name || 'plik'}…`);
    try {
      const fd = new FormData(); fd.append('file', file, file.name || 'plik'); Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
      const up = await api('/api/chat-upload', { method: 'POST', body: fd });
      await chatSend(w, { body: '', fileId: up.id });
    } catch (er) { toast(er.message, true); }
  }
  loadChatLists().then(() => renderChatPane(true));
}
async function chatRecStart() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Ta przeglądarka nie obsługuje nagrywania dźwięku', true);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Brak dostępu do mikrofonu – zezwól na mikrofon w przeglądarce', true); }
  const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const rec = { mr, stream, chunks: [], start: Date.now(), w: C.with, send: false };
  mr.ondataavailable = (e) => { if (e.data.size) rec.chunks.push(e.data); };
  mr.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop()); clearInterval(rec.timer); C.rec = null; renderChatPane(false);
    if (!rec.send) return;
    const dur = Math.round((Date.now() - rec.start) / 1000);
    if (dur < 1) return toast('Nagranie jest za krótkie', true);
    const mime = (mr.mimeType || type || 'audio/webm').split(';')[0];
    const blob = new Blob(rec.chunks, { type: mime });
    const file = new File([blob], `glosowa.${mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'}`, { type: mime });
    const keep = C.with; C.with = rec.w; await chatUploadFiles([file], { voice: '1', duration: String(dur) }); C.with = keep;
  };
  mr.start(250);
  C.rec = rec; renderChatPane(false);
  rec.timer = setInterval(() => {
    const sec = (Date.now() - rec.start) / 1000; const el = document.getElementById('rec-time'); if (el) el.textContent = fmtDur(sec);
    if (sec >= 300) { rec.send = true; mr.stop(); toast('Nagranie wysłane (maks. 5 minut)'); }
  }, 250);
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#chat-pane')) return;
  if (e.target.closest('[data-chat-attach]')) return document.querySelector('[data-chat-fin]')?.click();
  const r = e.target.closest('[data-rec]'); if (!r) return;
  if (r.dataset.rec === 'start') return chatRecStart();
  if (C.rec) { C.rec.send = r.dataset.rec === 'send'; C.rec.mr.stop(); }
});
document.addEventListener('change', (e) => { if (e.target.matches?.('[data-chat-fin]')) { const f = [...e.target.files]; e.target.value = ''; chatUploadFiles(f); } });
// wklejanie zdjęcia ze schowka (Ctrl+V) i przeciąganie plików na okno rozmowy
document.addEventListener('paste', (e) => {
  if (!e.target.closest?.('.chat-input')) return;
  const files = [...(e.clipboardData?.files || [])]; if (!files.length) return;
  e.preventDefault(); chatUploadFiles(files.map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `zrzut-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}${i ? '-' + i : ''}.png`, { type: f.type }))));
});
document.addEventListener('dragover', (e) => { if (e.target.closest?.('.chat-conv') && C.with) { e.preventDefault(); e.target.closest('.chat-conv').classList.add('drop'); } });
document.addEventListener('dragleave', (e) => { e.target.closest?.('.chat-conv')?.classList.remove('drop'); });
document.addEventListener('drop', (e) => {
  const conv = e.target.closest?.('.chat-conv'); if (!conv || !C.with) return;
  e.preventDefault(); conv.classList.remove('drop'); chatUploadFiles([...(e.dataTransfer?.files || [])]);
});
/* ---------- Historia czatu: każdego dnia czysta rozmowa, starsze dni w „Historii” ---------- */
const dayStart = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const convParams = (w) => (w.group ? `group=${w.group}` : `user=${w.user}${w.as ? `&as=${w.as}` : ''}`);
async function loadConv() {
  const w = C.with; const day = C.day || { from: dayStart(), to: 9e15 };
  const q = `from=${day.from}&to=${day.to}`;
  if (w.group) { const r = await api(`/api/chat/groups/${w.group}/messages?${q}`); C.messages = r.messages; C.more = false; C.groupMembers = r.members; }
  else { const r = await api(`/api/chat/${w.user}?${q}${w.as ? `&as=${w.as}` : ''}`); C.messages = r.messages; C.more = false; }
  C.days = await api(`/api/chat-days?${convParams(w)}&tz=${new Date().getTimezoneOffset()}`).catch(() => []);
}
const dayLabel = (t) => new Date(t).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: new Date(t).getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
function chatHistoryDialog() {
  const w = C.with; const past = (C.days || []).filter((d) => d.from < dayStart());
  const m = modal('🗂 Historia rozmowy', `
    <p class="m small">Czat każdego dnia zaczyna się od czystej rozmowy. Starsze dni są tutaj. Usuwanie działa <b>tylko u Ciebie</b>${w.as ? ' (i u pozostałych osób na koncie wspólnym)' : ''} – rozmówca dalej widzi swoją kopię.</p>
    <div class="hist-list">${past.map((d) => `<div class="hist-row"><div class="grow"><b>${esc(dayLabel(d.from))}</b><small class="m"> · ${d.n} ${d.n === 1 ? 'wiadomość' : d.n < 5 ? 'wiadomości' : 'wiadomości'}</small></div>
      <button type="button" class="btn sm" data-hday="${d.from}">Pokaż</button><button type="button" class="btn sm danger" data-hdel="${d.from}" data-hto="${d.to}">🗑 Usuń</button></div>`).join('') || '<p class="m pad">Brak starszych rozmów.</p>'}</div>
    ${past.length ? '<button type="button" class="btn danger mt" data-hall>🗑 Usuń całą historię (wszystkie dni, także dzisiejszy)</button>' : ''}`, { cancel: 'Zamknij' });
  const box = $modal.querySelector('.modal');
  box.addEventListener('click', async (e) => {
    const sh = e.target.closest('[data-hday]'); const dl = e.target.closest('[data-hdel]'); const all = e.target.closest('[data-hall]');
    if (sh) { const d = past.find((x) => String(x.from) === sh.dataset.hday); box.querySelector('[data-close]')?.click(); C.day = d; await loadConv(); renderChatPane(true); return; }
    if (dl) {
      if (!(await confirmDialog(`Usunąć u siebie rozmowę z dnia ${dayLabel(Number(dl.dataset.hdel))}?`, 'Usuń'))) return chatHistoryDialog();
      await api('/api/chat-clear', { method: 'POST', body: { ...w, from: Number(dl.dataset.hdel), to: Number(dl.dataset.hto) } });
      C.day = null; await loadConv(); renderChatPane(true); await loadChatLists(); renderChatPane(true); toast('Usunięto historię z tego dnia'); return chatHistoryDialog();
    }
    if (all) {
      if (!(await confirmDialog('Usunąć u siebie CAŁĄ historię tej rozmowy?', 'Usuń wszystko'))) return chatHistoryDialog();
      await api('/api/chat-clear', { method: 'POST', body: { ...w } });
      C.day = null; await loadConv(); await loadChatLists(); renderChatPane(true); refreshUnread(); toast('Historia rozmowy usunięta');
    }
  });
  return m;
}
function chatMsgMenu(id) {
  const m = C.messages.find((x) => x.id === id); if (!m) return;
  const meId = C.with?.as || S.me.id;
  const mine = C.with?.group ? m.from === S.me.id : m.from === meId && (!m.author || m.author === S.me.id || !C.with?.as);
  const canUnsend = mine && !m.deleted && Date.now() - m.at < 48 * 3600e3;
  modal('Wiadomość', `<div class="nb small">${m.deleted ? '🚫 Wiadomość wycofana' : esc(ggConvert(m.body)).slice(0, 300)}</div>
    <div class="btn-row col mt">
      ${canUnsend ? '<button type="button" class="btn" data-mdo="all">↩ Cofnij wysłanie (zniknie u wszystkich)</button>' : ''}
      <button type="button" class="btn danger" data-mdo="me">🗑 Usuń u mnie</button>
      ${!m.deleted ? '<button type="button" class="btn ghost" data-mdo="copy">📋 Kopiuj treść</button>' : ''}
    </div>${mine && !canUnsend && !m.deleted ? '<p class="m small">Wysłanie można cofnąć do 48 godzin.</p>' : ''}`, { cancel: 'Zamknij' });
  const box = $modal.querySelector('.modal');
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-mdo]'); if (!b) return;
    const mode = b.dataset.mdo;
    box.querySelector('[data-close]')?.click();
    if (mode === 'copy') { try { await navigator.clipboard.writeText(ggConvert(m.body)); toast('Skopiowano'); } catch { toast('Nie udało się skopiować', true); } return; }
    try {
      await api(`/api/chat-msg/${m.id}/delete`, { method: 'POST', body: { mode, ...(C.with?.as ? { as: C.with.as } : {}) } });
      if (mode === 'me') C.messages = C.messages.filter((x) => x.id !== m.id); else { m.deleted = true; m.body = ''; }
      renderChatPane(false); loadChatLists().then(() => renderChatPane(false));
      toast(mode === 'me' ? 'Usunięto u Ciebie' : 'Cofnięto wysłanie');
    } catch (er) { toast(er.message, true); }
  });
}
async function selectChat(w) {
  C.with = w; C.messages = []; C.more = false; C.day = null; C.days = [];
  renderChatPane(true);
  try {
    await loadConv();
    await markRead();
  } catch (e) { toast(e.message, true); }
  renderChatPane(true);
  reportPresence();
  if (!isMobile()) document.querySelector('.chat-input textarea')?.focus();
}
async function markRead() {
  if (!C.with) return;
  await api(C.with.group ? `/api/chat/groups/${C.with.group}/read` : `/api/chat/${C.with.user}/read${asQ(C.with)}`, { method: 'POST' }).catch(() => {});
  refreshUnread();
}
function openChatWith(w) {
  const s = S.cfg.sections.find((x) => x.type === 'chat');
  if (!s) return;
  go(s.id);
  setTimeout(() => selectChat(w), 200);
}
function renderChatPane(scrollBottom) {
  const pane = document.getElementById('chat-pane');
  if (!pane) return;
  const prev = pane.querySelector('.chat-msgs');
  const nearBottom = !prev || prev.scrollHeight - prev.scrollTop - prev.clientHeight < 80;
  const hadFocus = document.activeElement?.closest?.('.chat-input');
  const w = C.with;
  const status = (c) => (c.online ? '<span class="st on">online</span>' : `<span class="st">${c.lastSeen ? 'ostatnio ' + fmtAgo(c.lastSeen) : 'jeszcze nie logował(a) się'}</span>`);
  const grp = w?.group && C.groups.find((g) => g.id === w.group);
  const usr = w?.user && C.contacts.find((c) => c.id === w.user && (c.as || 0) === (w.as || 0));
  const meId = w?.as || S.me.id; // w rozmowie „jako konto” moje = wysłane przez konto
  const lastMine = [...C.messages].reverse().find((m) => m.from === meId);
  let lastDay = '';
  pane.className = `chat glass ${w ? 'has-conv' : ''}`;
  pane.innerHTML = `
    <div class="chat-list">
      <div class="chat-lh"><b>Czat</b><button class="icon-btn snd ${chatSoundOn() ? '' : 'off'}" data-chat="sound" title="${chatSoundOn() ? 'Dźwięk nowych wiadomości: włączony (kliknij, aby wyłączyć)' : 'Dźwięk nowych wiadomości: wyłączony (kliknij, aby włączyć)'}">${chatSoundOn() ? '🔔' : '🔕'}</button><span class="m">${[...C.online].filter((id) => id !== S.me.id).length} online</span><span class="spacer"></span><button class="btn sm pri" data-chat="new-group">＋ Grupa</button>${VID.on ? '<button class="btn sm vcall" data-chat="video-group" title="Zadzwoń do kilku osób naraz – nic się nie zapisuje, każda osoba dostaje połączenie">📹 Grupowa</button>' : ''}</div>
      <div class="chat-scroll">
        <div class="navg">Grupy</div>
        ${C.groups.map((g) => `<button class="contact ${w?.group === g.id ? 'active' : ''}" data-chat="g" data-id="${g.id}"><span class="av grp">${esc(initials(g.name))}</span>
          <span class="c-main"><b>${esc(g.name)}</b><span class="c-sub">${g.last ? `${g.last.mine ? 'Ty' : esc(g.last.name?.split(' ')[0] || '')}: ${esc(ggConvert(g.last.body))}` : `${g.members.length} os.`}</span></span>${g.unread ? `<span class="badge">${g.unread}</span>` : ''}</button>`).join('') || '<p class="m pad">Brak grup.</p>'}
        <div class="navg">Osoby</div>
        ${C.contacts.some((c) => c.as) ? `<div class="navg">Rozmowy jako ${esc(C.contacts.find((c) => c.as).asName)} (wspólne)</div>${C.contacts.filter((c) => c.as).map((c) => `<button class="contact ${sameW(w, { user: c.id, as: c.as }) ? 'active' : ''}" data-chat="u" data-id="${c.id}" data-as="${c.as}">${avatar(c.id, false, c.online ? 'on' : '')}
          <span class="c-main"><b>${esc(c.name)} <span class="pill orange">→ ${esc(c.asName)}</span></b><span class="c-sub">${c.last ? `${c.last.mine ? esc(c.asName) + ': ' : ''}${esc(vText(ggConvert(c.last.body)))}` : ''}</span></span>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</button>`).join('')}<div class="navg">Osoby</div>` : ''}
        ${C.contacts.filter((c) => !c.as).map((c) => `<button class="contact ${sameW(w, { user: c.id }) ? 'active' : ''}" data-chat="u" data-id="${c.id}">${avatar(c.id, false, c.online ? 'on' : '')}
          <span class="c-main"><b>${esc(c.name)}${c.shared ? ` <span class="pill orange" title="Konto wspólne – wiadomość dostaną wszystkie osoby (${c.shared})">👥 ${c.shared} os.</span>` : c.role === 'bok' ? ' <span class="pill orange">BOK</span>' : ''}</b><span class="c-sub">${c.last ? `${c.last.mine ? 'Ty: ' : ''}${esc(vText(ggConvert(c.last.body)))}` : status(c)}</span></span>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</button>`).join('')}
      </div>
    </div>
    <div class="chat-conv">
      ${w ? `<div class="chat-ch"><button class="icon-btn back" data-chat="back">‹</button>
          ${grp ? `<span class="av grp">${esc(initials(grp.name))}</span><div class="who"><b>${esc(grp.name)}</b><span class="st">${grp.members.length} osoby · ${grp.members.filter((id) => C.online.has(id)).length} online</span></div>`
            : usr ? `${avatar(usr.id, false, usr.online ? 'on' : '')}<div class="who"><b>${esc(usr.name)}${usr.as ? ` <span class="pill orange">piszesz jako ${esc(usr.asName)}</span>` : ''}</b>${usr.shared ? `<span class="st">${usr.online ? 'online' : 'offline'} · konto wspólne – wiadomość dostanie ${usr.shared} os.</span>` : status(usr)}</div>` : ''}
          <span class="spacer"></span>${VID.on ? '<button class="btn sm vcall" data-chat="video" title="Rozpocznij wideorozmowę – rozmówca dostanie zaproszenie z przyciskiem „Dołącz”">📹<span class="bl"> Połącz wideo</span></button>' : ''}<button class="btn sm" data-chat="hist" title="Starsze dni rozmowy – przeglądanie i usuwanie">🗂<span class="bl"> Historia</span>${(C.days || []).filter((d) => d.from < dayStart()).length ? ` (${(C.days || []).filter((d) => d.from < dayStart()).length})` : ''}</button>${grp ? '<button class="btn sm" data-chat="members">👥<span class="bl"> Członkowie</span></button>' : ''}</div>
        <div class="chat-msgs">
          ${C.day ? `<div class="hist-banner">📅 Historia: <b>${esc(dayLabel(C.day.from))}</b><span class="spacer"></span><button class="btn sm" data-chat="today">← Wróć do dzisiaj</button><button class="btn sm danger" data-chat="delday">🗑 Usuń ten dzień</button></div>` : ''}
          ${C.more ? '<button class="link center" data-chat="older">Wcześniejsze wiadomości</button>' : ''}
          ${C.messages.map((m) => {
            const day = new Date(m.at).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
            const sep = day !== lastDay ? `<div class="day-sep">${day}</div>` : '';
            lastDay = day;
            const mine = m.from === meId;
            const read = mine && m === lastMine ? (grp ? (m.readBy ? ` · ✓✓ przeczytane przez ${m.readBy}` : ' · ✓ wysłane') : m.readAt ? ' · ✓✓ przeczytane' : ' · ✓ wysłane') : '';
            return `${sep}<div class="msg ${mine ? 'me' : ''}">${grp && !mine ? `<div class="mw">${avatar(m.from)} ${esc(m.fromName || userName(m.from))}</div>` : ''}${m.deleted ? '<div class="bub deleted">🚫 Wiadomość wycofana</div>' : `${m.file ? chatFileHtml(m.file) : ''}${m.body ? (vRoom(m.body) ? vCard(m, mine) : `<div class="bub ${!m.file && onlyEmoji(ggConvert(m.body)) ? 'big-emo' : ''}">${esc(ggConvert(m.body))}</div>`) : ''}`}<button class="msg-act" data-mact="${m.id}" title="Cofnij wysłanie / usuń" aria-label="Opcje wiadomości">⋯</button><div class="meta">${m.authorName ? `${esc(m.authorName)} · ` : ''}${hm(m.at)}${read}</div></div>`;
          }).join('') || (C.day ? '<p class="m center pad">Brak wiadomości z tego dnia.</p>' : (C.days || []).some((d) => d.from < dayStart())
            ? `<p class="m center pad">☀️ Nowy dzień – nowa rozmowa.<br><small>Ostatnio pisaliście: ${esc(dayLabel((C.days || []).find((d) => d.from < dayStart()).from))} · <button class="link" data-chat="hist">🗂 zobacz historię</button></small></p>`
            : '<p class="m center pad">Napisz pierwszą wiadomość 👋</p>')}
        </div>
        ${C.emoOpen ? emojiPanelHtml(C.emoTab) : ''}${C.rec ? `<div class="chat-rec"><span class="rec-dot"></span><b>Nagrywanie</b> <span id="rec-time">0:00</span><span class="spacer"></span><button type="button" class="btn sm" data-rec="cancel">✕ Anuluj</button><button type="button" class="btn sm pri" data-rec="send">➤ Wyślij nagranie</button></div>` : ''}<form class="chat-input ${C.rec ? 'hide' : ''}" data-chat-send><button type="button" class="icon-btn emo-btn ${C.emoOpen ? 'on' : ''}" data-emo-toggle title="Emotikony (także klasyczne z Gadu-Gadu)" aria-label="Emotikony">😊</button><button type="button" class="icon-btn" data-chat-attach title="Załącz plik lub zdjęcie (możesz też wkleić Ctrl+V albo przeciągnąć plik)" aria-label="Załącz plik">📎</button><input type="file" data-chat-fin multiple hidden><button type="button" class="icon-btn" data-rec="start" title="Nagraj wiadomość głosową" aria-label="Wiadomość głosowa">🎤</button><textarea rows="1" placeholder="Napisz wiadomość… (np. :) ;) &lt;piwo&gt;)" maxlength="4000">${esc(C.drafts[JSON.stringify(w)] || '')}</textarea><button class="btn pri" aria-label="Wyślij">➤</button></form>`
      : '<div class="chat-empty m">Wybierz osobę lub grupę z listy.</div>'}
    </div>`;
  const box = pane.querySelector('.chat-msgs');
  if (box && (scrollBottom || nearBottom)) box.scrollTop = box.scrollHeight;
  const ta = pane.querySelector('.chat-input textarea');
  if (ta && hadFocus) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
}
function groupDialog(g) {
  modal(g ? `Grupa: ${g.name}` : 'Nowa grupa', `
    <label class="field"><span>Nazwa grupy</span><input name="name" value="${esc(g?.name || '')}" maxlength="60" ${g && !g.canManage ? 'readonly' : ''}></label>
    <div class="field"><span class="lbl">Członkowie</span><div class="chk-grid">${S.cfg.users.filter((u) => u.id !== S.me.id).map((u) => `<label><input type="checkbox" name="m" value="${u.id}" ${g?.members.includes(u.id) ? 'checked' : ''} ${g && !g.canManage ? 'disabled' : ''}> ${esc(u.name)}${u.role === 'bok' ? ' (BOK)' : ''}</label>`).join('')}</div></div>
    ${g ? `<button type="button" class="btn sm danger" data-gdel>${g.canManage ? 'Usuń grupę' : 'Opuść grupę'}</button>` : ''}`, {
    submit: g ? 'Zapisz' : 'Utwórz grupę', cancel: 'Zamknij',
    onSubmit: g && !g.canManage ? null : async (fd) => {
      const members = fd.getAll('m').map(Number);
      if (g) {
        await api(`/api/chat/groups/${g.id}`, { method: 'PATCH', body: { name: fd.get('name'), add: members.filter((x) => !g.members.includes(x)), remove: g.members.filter((x) => x !== S.me.id && !members.includes(x)) } });
      } else {
        const r = await api('/api/chat/groups', { method: 'POST', body: { name: fd.get('name'), members } });
        await loadChatLists(); selectChat({ group: r.id }); return;
      }
      await loadChatLists(); renderChatPane(false);
    },
  });
  $modal.querySelector('[data-gdel]')?.addEventListener('click', async () => {
    if (!(await confirmDialog(g.canManage ? `Usunąć grupę „${g.name}” z całą historią?` : `Opuścić grupę „${g.name}”?`, g.canManage ? 'Usuń' : 'Opuść'))) return;
    await api(`/api/chat/groups/${g.id}`, { method: 'DELETE' }); C.with = null; await loadChatLists(); renderChatPane(false);
  });
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-mact]'); if (b && e.target.closest('#chat-pane')) chatMsgMenu(Number(b.dataset.mact)); });
document.addEventListener('click', async (e) => {
  const c = e.target.closest('[data-chat]');
  if (!c || !e.target.closest('#chat-pane')) return;
  const a = c.dataset.chat;
  if (a === 'u') selectChat(c.dataset.as ? { user: Number(c.dataset.id), as: Number(c.dataset.as) } : { user: Number(c.dataset.id) });
  else if (a === 'g') selectChat({ group: Number(c.dataset.id) });
  else if (a === 'back') { C.with = null; renderChatPane(false); reportPresence(); }
  else if (a === 'new-group') groupDialog(null);
  else if (a === 'hist') chatHistoryDialog();
  else if (a === 'video-group') vGroupCallDialog();
  else if (a === 'video') vStartCall(C.with);
  else if (a === 'sound') { const on = !chatSoundOn(); try { localStorage.setItem('chat_sound', on ? '1' : '0'); } catch { /* brak */ } renderChatPane(false); if (on) playChatSound(); toast(on ? '🔔 Dźwięk wiadomości włączony' : '🔕 Dźwięk wiadomości wyłączony'); }
  else if (a === 'today') { C.day = null; await loadConv(); renderChatPane(true); }
  else if (a === 'delday') {
    const d = C.day; if (!d || !(await confirmDialog(`Usunąć u siebie rozmowę z dnia ${dayLabel(d.from)}?`, 'Usuń'))) return;
    await api('/api/chat-clear', { method: 'POST', body: { ...C.with, from: d.from, to: d.to } }); C.day = null; await loadConv(); await loadChatLists(); renderChatPane(true); toast('Usunięto historię z tego dnia');
  }
  else if (a === 'members') groupDialog(C.groups.find((g) => g.id === C.with.group));
  else if (a === 'older') {
    const first = C.messages[0]; if (!first) return;
    const r = C.with.group ? await api(`/api/chat/groups/${C.with.group}/messages?before=${first.id}`) : await api(`/api/chat/${C.with.user}?before=${first.id}${C.with.as ? `&as=${C.with.as}` : ''}`);
    C.messages = [...r.messages, ...C.messages]; C.more = r.more; renderChatPane(false);
  }
});
// panel emotikon w czacie (mousedown – pole wiadomości nie traci kursora)
document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('#chat-pane')) return;
  const tg = e.target.closest('[data-emo-toggle]'); const tab = e.target.closest('[data-emo-tab]'); const em = e.target.closest('[data-emo]');
  if (!tg && !tab && !em) return;
  e.preventDefault();
  const ta = document.querySelector('.chat-input textarea');
  if (tg) { C.emoOpen = !C.emoOpen; const keep = ta?.value; renderChatPane(false); const t2 = document.querySelector('.chat-input textarea'); if (t2 && keep != null) t2.value = keep; if (!isMobile()) t2?.focus(); return; }
  if (tab) { C.emoTab = tab.dataset.emoTab; const pan = document.querySelector('[data-emo-pan]'); if (pan) pan.outerHTML = emojiPanelHtml(C.emoTab); return; }
  if (em && ta) emoInsert(ta, em.dataset.emo);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && C.emoOpen && e.target.closest?.('#chat-pane')) { C.emoOpen = false; document.querySelector('[data-emo-pan]')?.remove(); document.querySelector('[data-emo-toggle]')?.classList.remove('on'); } });
document.addEventListener('input', (e) => {
  const ta = e.target.closest('.chat-input textarea');
  if (!ta || !C.with) return;
  C.drafts[JSON.stringify(C.with)] = ta.value;
  ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px';
});
document.addEventListener('keydown', (e) => {
  if (e.target.matches?.('.chat-input textarea') && e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isMobile()) { e.preventDefault(); e.target.form.requestSubmit(); }
});
document.addEventListener('submit', async (e) => {
  if (!e.target.matches('[data-chat-send]')) return;
  e.preventDefault();
  const ta = e.target.querySelector('textarea');
  const body = ggConvert(ta.value.trim());
  if (!body || !C.with) return;
  if (C.emoOpen) { C.emoOpen = false; document.querySelector('[data-emo-pan]')?.remove(); document.querySelector('[data-emo-toggle]')?.classList.remove('on'); }
  const w = C.with;
  ta.value = ''; C.drafts[JSON.stringify(w)] = ''; ta.focus();
  if (C.day) { C.day = null; await loadConv().catch(() => {}); }
  try {
    const m = await api(w.group ? `/api/chat/groups/${w.group}/messages` : `/api/chat/${w.user}`, { method: 'POST', body: { body, ...(w.as ? { as: w.as } : {}) } });
    if (JSON.stringify(C.with) === JSON.stringify(w) && !C.messages.some((x) => x.id === m.id)) { C.messages.push(m); renderChatPane(true); }
  } catch (er) { ta.value = body; toast(er.message, true); }
});
/* Otwieranie adresu z powiadomienia (?client=, ?meeting=, ?chat=…) */
function openFromParams(d) {
  if (d.video) vAsk(d.video, d.chat ? { user: Number(d.chat) } : d.chatgroup ? { group: Number(d.chatgroup) } : null);
  if (d.chat) return openChatWith({ user: Number(d.chat) });
  if (d.chatgroup) return openChatWith({ group: Number(d.chatgroup) });
  if (d.mail) return openMail(Number(d.mail));
  if (d.meeting) return openMeeting(Number(d.meeting));
  if (d.complaint) { const s = S.cfg.sections.find((x) => x.type === 'complaints'); if (s) { go(s.id); setTimeout(() => openComplaint(Number(d.complaint)), 300); } return; }
  if (d.client) return openClient(Number(d.client));
  if (d.note) S.flashNote = Number(d.note);
  if (d.section === '__admin') { if (S.me.isAdmin) { S.adminTab = 'users'; if (S.view === '__admin') renderView(); else go('__admin'); } return; }
  if (d.section) { const s = S.cfg.sections.find((x) => x.type === d.section || x.id === d.section); if (s) { go(s.id); if (d.note) setTimeout(flashNoteScroll, 700); } return; }
  if (d.security) return securityDialog();
  const dash = S.cfg.sections.find((x) => x.type === 'dashboard'); if (dash) go(dash.id);
}
/* Powiadomienie, gdy CRM jest otwarty: baner w aplikacji + zapasowe powiadomienie systemowe */
const $banners = (() => { const el = document.createElement('div'); el.id = 'banners'; document.body.appendChild(el); return el; })();
function showBanner(p) {
  const b = document.createElement('div');
  b.className = 'banner glass-strong';
  b.innerHTML = `<img src="/icons/icon-192.png" alt=""><div class="grow"><b>${esc(p.title || 'RTM CRM')}</b><span>${esc(p.body || '')}</span></div><button class="icon-btn" aria-label="Zamknij">✕</button>`;
  b.addEventListener('click', (e) => {
    b.remove();
    if ($banners.querySelectorAll('.banner').length < 2) $banners.querySelector('.banners-clear')?.remove();
    if (e.target.closest('.icon-btn')) return;
    try { openFromParams(Object.fromEntries(new URL(p.url || '/', location.origin).searchParams)); } catch { /* ignoruj */ }
  });
  $banners.querySelector('.banners-clear')?.remove();
  $banners.prepend(b);
  while ($banners.querySelectorAll('.banner').length > 6) $banners.querySelector('.banner:last-of-type').remove();
  // powiadomienie zostaje, dopóki ktoś go nie kliknie albo nie zamknie
  if ($banners.querySelectorAll('.banner').length > 1) {
    const c = document.createElement('button');
    c.className = 'banners-clear btn sm'; c.textContent = 'Zamknij wszystkie';
    c.addEventListener('click', () => { $banners.innerHTML = ''; });
    $banners.appendChild(c);
  }
}
let hasPushSub = null;
async function checkPushSub() {
  try { const reg = await navigator.serviceWorker?.ready; hasPushSub = !!(await reg?.pushManager?.getSubscription()); } catch { hasPushSub = false; }
  return hasPushSub;
}
async function onNotify(p) {
  const isChat = String(p.tag || '').startsWith('chat');
  if (!isChat) showBanner(p); // czat ma własny dymek
  refreshBell();
  // zapasowe powiadomienie systemowe, gdy to urządzenie nie ma zapisanego pushu
  if (pushSupported && Notification.permission === 'granted' && (hasPushSub ?? await checkPushSub()) === false) {
    try {
      const reg = await navigator.serviceWorker.ready;
      reg.showNotification(p.title || 'RTM CRM', { body: p.body || '', tag: p.tag, renotify: !!p.tag, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { url: p.url || '/' } });
    } catch { /* ignoruj */ }
  }
}
navigator.serviceWorker?.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'open') openFromParams(d);
});

/* ================= Administracja ================= */
S.adminTab = 'sections';
const SECTION_TYPE_NAMES = { dashboard: 'Pulpit', team: 'Zespół (widok wszystkich – np. dla prezesa)', clients: 'Klienci', leads: 'Potencjalni klienci', clientlist: 'Lista klientów (filtr)', calendar: 'Kalendarz', tasks: 'Zadania', pubboard: 'Tablica ogólna (dla wszystkich)', board: 'Moja tablica (prywatna)', routes: 'Trasy i mapa', complaints: 'Reklamacje', files: 'Pliki', chat: 'Czat' };
const NOTE_KINDS = [['main', '📝 Notatki (zwykłe)'], ['bok', '🎧 Notatki BOK']];
const FEATURE_NAMES = [['export', 'Eksport do Excela'], ['import', 'Import z Excela'], ['deleteClients', 'Usuwanie klientów'], ['changeOwner', 'Zmiana opiekuna / opiekuna BOK'], ['addNotes', 'Dodawanie notatek u widocznych klientów (także przy podglądzie)']];
async function renderAdmin(v) {
  await loadConfig(); renderNav(); // licznik próśb o konto przy „Administracja”
  const tabs = [['sections', 'Sekcje (zakładki)'], ['columns', 'Kolumny'], ['groups', 'Grupy klientów'], ['perms', 'Uprawnienia'], ['users', `Użytkownicy${S.me.pendingUsers ? ` ⏳ ${S.me.pendingUsers}` : ''}`], ['regions', '🗺 Regiony'], ['other', 'Statusy i kolory'], ['log', 'Logowania i kopia']];
  v.innerHTML = `<div class="toolbar"><div class="seg wrap">${tabs.map(([k, l]) => `<button data-atab="${k}" class="${S.adminTab === k ? 'on' : ''}">${l}</button>`).join('')}</div></div><div id="admin-body"></div>`;
  const body = document.getElementById('admin-body');
  const fn = { sections: adminSections, columns: adminColumns, groups: adminGroups, perms: adminPerms, users: adminUsers, regions: adminRegions, other: adminOther, log: adminLog }[S.adminTab];
  await fn(body);
}
document.addEventListener('click', (e) => { const t = e.target.closest('[data-atab]'); if (t) { S.adminTab = t.dataset.atab; renderView(); } });
const moveIn = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return arr; const a = arr.slice(); [a[i], a[j]] = [a[j], a[i]]; return a; };

function adminSections(body) {
  let secs = (S.cfg.allSections || []).map((s) => ({ ...s }));
  const draw = () => {
    body.innerHTML = `<div class="card glass pad">
      <p class="muted">Kolejność zmieniasz strzałkami (albo przeciągając pozycje w menu bocznym). Nazwy i ikony edytujesz w polach. Zmiany zapisuje przycisk na dole.</p>
      <div class="adm-list">${secs.map((s, i) => `<div class="adm-row" data-i="${i}">
        <span class="ord"><button class="icon-btn" data-mv="-1" ${i === 0 ? 'disabled' : ''}>▲</button><button class="icon-btn" data-mv="1" ${i === secs.length - 1 ? 'disabled' : ''}>▼</button></span>
        <input class="ico" data-k="icon" value="${esc(s.icon)}" maxlength="4"><input data-k="name" value="${esc(s.name)}" maxlength="40">
        <span class="pill grey">${esc(SECTION_TYPE_NAMES[s.type])}</span>
        ${s.type === 'clientlist' ? `<span class="flt">
          <select data-f="country"><option value="">kraj: dowolny</option>${COUNTRIES.map((c) => `<option value="${c[0]}" ${s.filter?.country === c[0] ? 'selected' : ''}>${c[2]} ${c[1]}</option>`).join('')}</select>
          <select data-f="voivodeship"><option value="">woj.: dowolne</option>${S.cfg.voivodeships.map((x) => `<option ${s.filter?.voivodeship === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
          <input data-f="city" value="${esc(s.filter?.city || '')}" placeholder="miasto">
          <select data-f="group"><option value="">grupa: dowolna</option>${S.cfg.groups.map((g) => `<option value="${esc(g.key)}" ${s.filter?.group === g.key ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>
          <select data-f="bok">${userOpts(s.filter?.bok, (u) => u.role === 'bok' || u.role === 'admin', 'opiekun BOK: dowolny')}</select></span>` : ''}
        <button class="icon-btn del" data-rm title="Usuń sekcję">✕</button></div>`).join('')}</div>
      <div class="btn-row"><button class="btn sm" data-add="clientlist">＋ Lista klientów (z filtrem)</button><button class="btn sm" data-add="board">＋ Moja tablica (prywatna)</button>
        ${Object.keys(SECTION_TYPE_NAMES).filter((t) => !['clientlist', 'board'].includes(t) && !secs.some((s) => s.type === t)).map((t) => `<button class="btn sm" data-add="${t}">＋ ${SECTION_TYPE_NAMES[t]}</button>`).join('')}</div>
      <div class="btn-row end"><button class="btn pri" data-save>Zapisz sekcje</button></div></div>`;
  };
  draw();
  body.oninput = body.onchange = (e) => {
    const row = e.target.closest('[data-i]'); if (!row) return;
    const s = secs[Number(row.dataset.i)];
    if (e.target.dataset.k) s[e.target.dataset.k] = e.target.value;
    if (e.target.dataset.f) { s.filter ||= {}; s.filter[e.target.dataset.f] = e.target.value; }
  };
  body.onclick = async (e) => {
    const row = e.target.closest('[data-i]');
    if (e.target.closest('[data-mv]')) { secs = moveIn(secs, Number(row.dataset.i), Number(e.target.closest('[data-mv]').dataset.mv)); return draw(); }
    if (e.target.closest('[data-rm]')) { const s = secs[Number(row.dataset.i)]; if (await confirmDialog(`Usunąć sekcję „${s.name}” z menu? (dane nie zostaną usunięte)`)) { secs.splice(Number(row.dataset.i), 1); draw(); } return; }
    const add = e.target.closest('[data-add]');
    if (add) { const t = add.dataset.add; secs.push({ id: t === 'clientlist' || t === 'board' ? t[0] + Date.now().toString(36) : t, type: t, name: t === 'clientlist' ? 'Nowa lista klientów' : SECTION_TYPE_NAMES[t], icon: t === 'board' ? '▥' : t === 'clientlist' ? '★' : t === 'pubboard' ? '📌' : t === 'routes' ? '🚗' : t === 'team' ? '👥' : '•', filter: t === 'clientlist' ? {} : undefined }); return draw(); }
    if (e.target.closest('[data-save]')) { try { await saveSections(secs); } catch (er) { toast(er.message, true); } }
  };
}
function addSectionDialog() {
  const hidden = S.cfg.hiddenSections || [];
  const m = modal('Dodaj sekcję', `
    ${hidden.length ? `<h3>Usunięte z Twojego menu</h3><div class="btn-row">${hidden.map((h) => `<button type="button" class="btn sm" data-restore="${esc(h.id)}">↺ ${esc(h.icon || '')} ${esc(h.name)}</button>`).join('')}</div><h3>Nowa sekcja</h3>` : ''}
    <div class="seg full"><label><input type="radio" name="type" value="manual" checked> Lista klientów (dodajesz ręcznie)</label><label><input type="radio" name="type" value="clientlist"> Lista z filtrem (automatyczna)</label><label><input type="radio" name="type" value="board"> Tablica</label></div>
    <div data-hint-manual><p class="m small">Lista startuje <b>pusta</b> – klientów dodajesz przyciskiem „＋ Nowy klient”, „＋ Dodaj istniejących” albo zaznaczając ich w sekcji Klienci → „📋 Przenieś na listę”.</p>
      <p class="m small">Klienci na tej liście <b>nie pokazują się w sekcji „Klienci”</b>, dopóki ich tam nie przeniesiesz. Nowego klienta możesz dodać od razu na tę listę.</p></div>
    <label class="field"><span>Nazwa</span><input name="name" placeholder="np. Klienci – Austria" maxlength="40" required></label>
    <div class="grid2"><label class="field"><span>Ikona</span><input name="icon" value="★" maxlength="4"></label>
    <label class="field"><span>Kraj (filtr)</span><select name="country"><option value="">dowolny</option>${COUNTRIES.map((c) => `<option value="${c[0]}">${c[2]} ${c[1]}</option>`).join('')}</select></label>
    <label class="field"><span>Województwo (filtr)</span><select name="voivodeship"><option value="">dowolne</option>${S.cfg.voivodeships.map((x) => `<option>${x}</option>`).join('')}</select></label>
    <label class="field"><span>Grupa (filtr)</span><select name="group"><option value="">dowolna</option>${S.cfg.groups.map((g) => `<option value="${esc(g.key)}">${esc(g.name)}</option>`).join('')}</select></label></div>
    ${S.me.isAdmin ? '<label class="chk"><input type="checkbox" name="forAll"> dla wszystkich użytkowników (sekcja firmowa)</label>' : '<p class="m small">Sekcja pojawi się tylko w Twoim menu.</p>'}`, {
    submit: 'Dodaj', wide: true,
    onSubmit: async (fd) => {
      const manual = fd.get('type') === 'manual';
      const type = manual ? 'clientlist' : fd.get('type');
      const name = String(fd.get('name') || '').trim();
      if (!name) throw new Error('Podaj nazwę');
      const filter = {}; if (type === 'clientlist' && !manual) ['country', 'voivodeship', 'group'].forEach((k) => { if (fd.get(k)) filter[k] = fd.get(k); });
      if (type === 'clientlist' && !manual && !Object.keys(filter).length) throw new Error('Wybierz co najmniej jeden filtr (kraj, województwo lub grupę) albo wybierz listę ręczną');
      const icon = fd.get('icon') || (countryOf(filter.country)?.[2] ?? '★');
      if (fd.get('forAll')) {
        const id = type[0] + Date.now().toString(36);
        await saveSections([...(S.cfg.allSections || S.cfg.sections).filter((x) => !x.own), { id, type, name, icon, filter: type === 'clientlist' ? filter : undefined, manual: manual || undefined, exclusive: (manual && !!fd.get('exclusive')) || undefined }]);
        return go(id);
      }
      const menu = await loadMenu();
      const id = `u${S.me.id}${Date.now().toString(36)}`;
      await saveMenu({ own: [...(menu.own || []), { id, type, name, icon, filter, manual: manual || undefined, exclusive: (manual && !!fd.get('exclusive')) || undefined }] }, 'Dodano sekcję', { noRender: true });
      go(id);
    },
  });
  const syncType = () => {
    const t = m.form.querySelector('[name=type]:checked').value;
    ['country', 'voivodeship', 'group'].forEach((k) => { m.form.querySelector(`[name=${k}]`).closest('.field').hidden = t !== 'clientlist'; });
    m.form.querySelector('[data-hint-manual]').hidden = t !== 'manual';
  };
  m.form.addEventListener('change', (e) => { if (e.target.name === 'type') syncType(); });
  syncType();
  m.form.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
    const menu = await loadMenu(); m.close();
    await saveMenu({ hidden: (menu.hidden || []).filter((x) => x !== b.dataset.restore) }, 'Przywrócono sekcję');
  }));
}
function adminColumns(body) {
  let b = (S.cfg.allBuiltinColumns || []).map((c) => ({ ...c }));
  let cols = (S.cfg.allColumns || []).map((c) => ({ ...c }));
  const TYPES = [['text', 'tekst'], ['number', 'liczba'], ['date', 'data'], ['select', 'lista wyboru'], ['bool', 'tak / nie']];
  const draw = () => {
    body.innerHTML = `<div class="card glass pad">
      <h3>Kolumny standardowe</h3><p class="muted">Zmień nazwę, kolejność lub ukryj kolumnę w tabeli klientów.</p>
      <div class="adm-list">${b.map((c, i) => `<div class="adm-row" data-b="${i}"><span class="ord"><button class="icon-btn" data-bmv="-1">▲</button><button class="icon-btn" data-bmv="1">▼</button></span>
        <input data-bk="name" value="${esc(c.name)}"><label class="chk"><input type="checkbox" data-bk="hidden" ${c.hidden ? '' : 'checked'}> widoczna w tabeli</label></div>`).join('')}</div>
      <h3 class="mt">Własne kolumny</h3><p class="muted">Dodatkowe pola klienta – widoczne w tabeli i w szczegółach. Dostęp ustawisz w zakładce Uprawnienia.</p>
      <div class="adm-list">${cols.map((c, i) => `<div class="adm-row" data-c="${i}"><span class="ord"><button class="icon-btn" data-cmv="-1">▲</button><button class="icon-btn" data-cmv="1">▼</button></span>
        <input data-ck="name" value="${esc(c.name)}" placeholder="Nazwa kolumny"><select data-ck="type">${optList(TYPES, c.type)}</select>
        ${c.type === 'select' ? `<input data-ck="options" value="${esc((c.options || []).join(', '))}" placeholder="opcje, po przecinku" class="grow">` : ''}
        <label class="chk"><input type="checkbox" data-ck="inTable" ${c.inTable !== false ? 'checked' : ''}> w tabeli</label><button class="icon-btn del" data-crm>✕</button></div>`).join('') || '<p class="m">Brak własnych kolumn.</p>'}</div>
      <div class="btn-row"><button class="btn sm" data-cadd>＋ Kolumna</button></div>
      <div class="btn-row end"><button class="btn pri" data-save>Zapisz kolumny</button></div></div>`;
  };
  draw();
  body.oninput = body.onchange = (e) => {
    const t = e.target;
    const bi = t.closest('[data-b]'); const ci = t.closest('[data-c]');
    if (bi && t.dataset.bk) { const c = b[Number(bi.dataset.b)]; if (t.dataset.bk === 'hidden') c.hidden = !t.checked; else c.name = t.value; }
    if (ci && t.dataset.ck) {
      const c = cols[Number(ci.dataset.c)];
      if (t.dataset.ck === 'inTable') c.inTable = t.checked;
      else if (t.dataset.ck === 'options') c.options = t.value.split(',').map((x) => x.trim()).filter(Boolean);
      else { c[t.dataset.ck] = t.value; if (t.dataset.ck === 'type' && e.type === 'change') draw(); }
    }
  };
  body.onclick = async (e) => {
    const bi = e.target.closest('[data-b]'); const ci = e.target.closest('[data-c]');
    if (e.target.closest('[data-bmv]')) { b = moveIn(b, Number(bi.dataset.b), Number(e.target.closest('[data-bmv]').dataset.bmv)); return draw(); }
    if (e.target.closest('[data-cmv]')) { cols = moveIn(cols, Number(ci.dataset.c), Number(e.target.closest('[data-cmv]').dataset.cmv)); return draw(); }
    if (e.target.closest('[data-crm]')) { if (await confirmDialog(`Usunąć kolumnę „${cols[Number(ci.dataset.c)].name}”? Wpisane wartości przestaną być widoczne.`)) { cols.splice(Number(ci.dataset.c), 1); draw(); } return; }
    if (e.target.closest('[data-cadd]')) { cols.push({ name: 'Nowa kolumna', type: 'text', options: [], inTable: true }); return draw(); }
    if (e.target.closest('[data-save]')) {
      try { await api('/api/admin/config', { method: 'PUT', body: { builtinColumns: b, columns: cols } }); await loadConfig(); toast('Zapisano kolumny'); renderView(); } catch (er) { toast(er.message, true); }
    }
  };
}
function adminGroups(body) {
  let gs = S.cfg.groups.map((g) => ({ ...g }));
  const draw = () => {
    body.innerHTML = `<div class="card glass pad"><p class="muted">Grupy oznaczają klientów kolorową flagą (np. Ważni, Nowi). Można po nich filtrować i sortować.</p>
      <div class="adm-list">${gs.map((g, i) => `<div class="adm-row" data-i="${i}"><span class="flag big" style="background:${GROUP_COLORS[g.color]}"></span>
        <input data-k="name" value="${esc(g.name)}"><select data-k="color">${optList(Object.keys(GROUP_COLORS).map((c) => [c, { red: 'czerwony', orange: 'pomarańczowy', yellow: 'żółty', green: 'zielony', blue: 'niebieski', purple: 'fioletowy', grey: 'szary', navy: 'granatowy' }[c]]), g.color)}</select>
        <button class="icon-btn del" data-rm>✕</button></div>`).join('')}</div>
      <div class="btn-row"><button class="btn sm" data-add>＋ Grupa</button></div><div class="btn-row end"><button class="btn pri" data-save>Zapisz grupy</button></div></div>`;
  };
  draw();
  body.oninput = body.onchange = (e) => { const r = e.target.closest('[data-i]'); if (r && e.target.dataset.k) { gs[Number(r.dataset.i)][e.target.dataset.k] = e.target.value; if (e.target.dataset.k === 'color' && e.type === 'change') draw(); } };
  body.onclick = async (e) => {
    const r = e.target.closest('[data-i]');
    if (e.target.closest('[data-rm]')) { gs.splice(Number(r.dataset.i), 1); return draw(); }
    if (e.target.closest('[data-add]')) { gs.push({ key: '', name: 'Nowa grupa', color: 'blue' }); return draw(); }
    if (e.target.closest('[data-save]')) { try { await api('/api/admin/config', { method: 'PUT', body: { groups: gs } }); await loadConfig(); toast('Zapisano grupy'); renderView(); } catch (er) { toast(er.message, true); } }
  };
}
function adminPerms(body) {
  const p = JSON.parse(JSON.stringify(S.cfg.perms));
  const roles = (S.cfg.roles || []).filter((r) => r.key !== 'admin').map((r) => r.key);
  const span = roles.length + 1;
  const lv = (v) => optList([['full', '✔ pełny'], ['view', '👁 podgląd'], ['none', '✕ ukryte']], v);
  const cols = [...(S.cfg.allBuiltinColumns || []), ...(S.cfg.allColumns || [])];
  body.innerHTML = `<div class="card glass pad">
    <h3 style="margin-top:0">Role</h3>
    <p class="muted">Nazwy ról możesz zmienić (np. „Prezes” → „Zarząd”) i dodać własne. Nowa rola startuje z uprawnieniami wybranego wzoru – potem ustawisz je w tabeli poniżej.</p>
    <div class="adm-list" id="roles-ed">${(S.cfg.roles || []).map((r) => `<div class="adm-row" data-rk="${esc(r.key)}"><input data-rn value="${esc(r.name)}" maxlength="40" ${r.key === 'admin' ? 'disabled' : ''}>
      <span class="pill grey">${r.key === 'admin' ? 'pełny dostęp' : r.builtin ? 'wbudowana' : `własna · wzór: ${esc({ sales: 'Handlowiec', bok: 'BOK', boss: 'Prezes' }[r.base] || r.base)}`}</span>
      ${r.builtin ? '' : '<button class="icon-btn del" data-rdel title="Usuń rolę (osoby z tą rolą dostaną rolę Handlowiec)">✕</button>'}</div>`).join('')}</div>
    <div class="inline-add"><input id="role-new" placeholder="Nowa rola, np. Kierownik sprzedaży" maxlength="40"><select id="role-base">${optList([['sales', 'wzór: Handlowiec'], ['bok', 'wzór: BOK'], ['boss', 'wzór: Prezes (widzi wszystko)']], 'sales')}</select><button class="btn sm" data-radd>＋ Dodaj rolę</button><button class="btn sm pri" data-rsave>Zapisz nazwy ról</button></div>
    <h3 class="mt">Uprawnienia ról</h3>
    <p class="muted">Ustawienia dla ról. Administrator ma zawsze pełny dostęp. <b>Uprawnienia konkretnej osoby</b> (do każdej sekcji z osobna) ustawisz w zakładce <b>Użytkownicy → 🔑 Uprawnienia</b> – mają pierwszeństwo przed ustawieniami roli.</p>
    <div class="tbl-wrap"><table class="t matrix"><thead><tr><th></th>${roles.map((r) => `<th>${ROLE_NAMES[r]}</th>`).join('')}</tr></thead><tbody>
      <tr class="grp"><td colspan="${span}">Zakres klientów</td></tr>
      <tr><td>Widzi klientów</td>${roles.map((r) => `<td><select data-r="${r}" data-p="scope">${optList([['own', 'swoich (opiekun / opiekun BOK)'], ['all', 'wszystkich']], p[r].clientsScope)}</select></td>`).join('')}</tr>
      <tr class="grp"><td colspan="${span}">Sekcje</td></tr>
      ${(S.cfg.allSections || []).map((s) => `<tr><td>${esc(s.icon)} ${esc(s.name)}</td>${roles.map((r) => `<td><select data-r="${r}" data-p="sec" data-k="${esc(s.id)}">${lv(p[r].sections[s.id] || 'view')}</select></td>`).join('')}</tr>`).join('')}
      <tr class="grp"><td colspan="${span}">Notatki przy klientach</td></tr>
      ${NOTE_KINDS.map(([k, l]) => `<tr><td>${l}</td>${roles.map((r) => `<td><select data-r="${r}" data-p="note" data-k="${k}">${optList([['full', '✔ czyta i dodaje'], ['view', '👁 tylko czyta'], ['none', '✕ nie widzi']], p[r].notes?.[k] || 'full')}</select></td>`).join('')}</tr>`).join('')}
      <tr class="grp"><td colspan="${span}">Kolumny</td></tr>
      ${cols.map((c) => `<tr><td>${esc(c.name)}</td>${roles.map((r) => `<td><select data-r="${r}" data-p="col" data-k="${esc(c.key)}">${lv(p[r].columns[c.key] || 'full')}</select></td>`).join('')}</tr>`).join('')}
      <tr class="grp"><td colspan="${span}">Funkcje</td></tr>
      ${FEATURE_NAMES.map(([k, l]) => `<tr><td>${l}</td>${roles.map((r) => `<td><label class="chk"><input type="checkbox" data-r="${r}" data-p="feat" data-k="${k}" ${p[r].features[k] ? 'checked' : ''}> tak</label></td>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    <div class="btn-row end"><button class="btn pri" data-save>Zapisz uprawnienia</button></div></div>`;
  body.onchange = (e) => {
    const t = e.target; const r = t.dataset.r; if (!r) return;
    if (t.dataset.p === 'scope') p[r].clientsScope = t.value;
    if (t.dataset.p === 'sec') p[r].sections[t.dataset.k] = t.value;
    if (t.dataset.p === 'col') p[r].columns[t.dataset.k] = t.value;
    if (t.dataset.p === 'note') { p[r].notes ||= {}; p[r].notes[t.dataset.k] = t.value; }
    if (t.dataset.p === 'feat') p[r].features[t.dataset.k] = t.checked;
  };
  const rolesPayload = () => [...body.querySelectorAll('[data-rk]')].map((row) => { const r = S.cfg.roles.find((x) => x.key === row.dataset.rk); return { key: r.key, name: row.querySelector('[data-rn]').value, base: r.base }; }).filter((r) => r.key !== 'admin');
  const saveRoles = async (list, msg) => { await api('/api/admin/roles', { method: 'PUT', body: { roles: list } }); await loadConfig(); toast(msg); renderView(); };
  body.onclick = async (e) => {
    try {
      if (e.target.closest('[data-radd]')) { const n = body.querySelector('#role-new').value.trim(); if (!n) return toast('Wpisz nazwę roli', true); return await saveRoles([...rolesPayload(), { key: '', name: n, base: body.querySelector('#role-base').value }], `Dodano rolę „${n}”`); }
      if (e.target.closest('[data-rsave]')) return await saveRoles(rolesPayload(), 'Zapisano nazwy ról');
      const del = e.target.closest('[data-rdel]');
      if (del) { const k = del.closest('[data-rk]').dataset.rk; if (!(await confirmDialog(`Usunąć rolę „${ROLE_NAMES[k]}”? Osoby z tą rolą dostaną rolę Handlowiec.`))) return; return await saveRoles(rolesPayload().filter((r) => r.key !== k), 'Usunięto rolę'); }
    } catch (er) { return toast(er.message, true); }
    if (e.target.closest('[data-save]')) { try { await api('/api/admin/config', { method: 'PUT', body: { perms: p } }); await loadConfig(); toast('Zapisano uprawnienia'); } catch (er) { toast(er.message, true); } } };
}
async function adminUsers(body) {
  const all = await api('/api/users');
  // osoby na wspólnym koncie pokazujemy pod kontem
  const users = all.filter((u) => !u.parentId || !all.some((a) => a.id === u.parentId)).flatMap((u) => [u, ...all.filter((m) => m.parentId === u.id)]);
  body.innerHTML = `<div id="hub-priv"></div><div class="card glass pad">
    <div class="sec-h"><h3>Konta użytkowników (${users.length})</h3><span class="spacer"></span><button class="btn pri" data-u-new>＋ Nowe konto</button></div>
    <label class="chk wrap-chk"><input type="checkbox" data-regon ${S.cfg.allowRegister !== false ? 'checked' : ''}> <span>Na ekranie logowania pokazuj <b>„Utwórz nowe konto”</b> – nowe konta czekają na Twoje zatwierdzenie (dostaniesz powiadomienie)</span></label>
    ${users.some((u) => u.status === 'pending') ? `<div class="pend"><h3>⏳ Czekają na zatwierdzenie</h3>${users.filter((u) => u.status === 'pending').map((u) => `<div class="adm-row" data-uid="${u.id}"><span class="grow"><b>${esc(u.name)}</b> <small class="m">${esc(u.login)}${u.email ? ' · ' + esc(u.email) : ''} · ${fmtDT(u.createdAt)}</small></span>
      <select data-prole>${optList(Object.entries(ROLE_NAMES), 'sales')}</select><button class="btn sm pri" data-u="approve">✔ Zatwierdź</button><button class="btn sm danger" data-u="reject">Odrzuć</button></div>`).join('')}</div>` : ''}
    <div class="adm-list">${users.filter((u) => u.status !== 'pending').map((u) => u.hub ? `<div class="adm-row" data-uid="${u.id}"><span class="av" style="background:#002776">🔗</span>
      <span class="grow"><b>${esc(u.name)}</b> <small class="m">Panel centralny · konto techniczne</small> <span class="pill blue" title="Przez to konto Panel centralny wysyła zadania, ogłoszenia, prośby o spotkanie i pisze na czacie. Tworzy się samo – nie da się go usunąć. Nie jest widoczne w Zespole.">🔗 Panel centralny</span></span></div>` : `<div class="adm-row ${u.parentId ? 'member' : ''}" data-uid="${u.id}">${u.parentId ? '<span class="m">↳</span>' : ''}${avatar(u.id, false, C.online.has(u.id) || u.id === S.me.id ? 'on' : '')}
      <span class="grow"><b>${esc(u.name)}</b> <small class="m">${u.parentId ? 'loguje się przez wspólne konto' : esc(u.login)}</small>${u.members ? ` <span class="pill orange">👥 wspólne konto · ${u.members} os.</span>` : ''} ${u.totp ? '<span class="pill green">2FA</span>' : ''}${u.locked ? '<span class="pill orange">zablokowane</span>' : ''}${u.custom ? '<span class="pill blue" title="Ma indywidualne uprawnienia">🔑 indywidualne</span>' : ''}</span>
      ${u.role !== 'admin' ? `<select data-scope title="Do których klientów ma dostęp">${optList([['', 'klienci: wg roli'], ['own', 'klienci: swoi'], ['all', 'klienci: WSZYSCY']], u.clientsScope)}</select>` : ''}
      <select data-role ${u.id === S.me.id ? 'disabled' : ''}>${optList(Object.entries(ROLE_NAMES), u.role)}</select>
      ${u.role !== 'admin' && !u.parentId ? '<button class="btn sm" data-u="members">👥 Osoby</button>' : ''}
      ${u.role !== 'admin' ? '<button class="btn sm" data-u="perms">🔑 Uprawnienia</button>' : ''}
      ${!u.parentId ? `<button class="btn sm" data-u="team" title="Czy ta osoba jest widoczna w zakładce „Zespół” (np. dyrektor spoza zespołu można ukryć)">${u.hideTeam ? '🙈 Ukryty w Zespole' : '👥 Widoczny w Zespole'}</button>` : ''}
      ${u.locked ? '<button class="btn sm" data-u="unlock">Odblokuj</button>' : ''}${u.totp && u.id !== S.me.id ? '<button class="btn sm" data-u="2fa">Reset 2FA</button>' : ''}
      <button class="btn sm" data-u="pw">Hasło</button>${u.id === S.me.id ? '' : '<button class="icon-btn del" data-u="del" title="Usuń konto">✕</button>'}</div>`).join('')}</div>
    <p class="muted">Klienci usuniętego konta przechodzą do Ciebie – nic nie ginie.</p></div>`;
  body.onchange = async (e) => {
    if (e.target.matches('[data-regon]')) { try { await api('/api/admin/register', { method: 'PUT', body: { on: e.target.checked } }); S.cfg.allowRegister = e.target.checked; toast(e.target.checked ? 'Zakładanie kont włączone (z zatwierdzaniem)' : 'Zakładanie kont wyłączone'); } catch (er) { toast(er.message, true); } return; }
    const sc = e.target.closest('[data-scope]');
    if (sc) {
      try {
        const cur = (await api(`/api/users/${sc.closest('[data-uid]').dataset.uid}/perms`)).own || {};
        await api(`/api/users/${sc.closest('[data-uid]').dataset.uid}/perms`, { method: 'PUT', body: { perms: { ...cur, clientsScope: sc.value || undefined } } });
        toast(sc.value === 'all' ? 'Ta osoba widzi teraz wszystkich klientów' : 'Zapisano dostęp do klientów'); renderView();
      } catch (er) { toast(er.message, true); }
      return;
    }
    const s = e.target.closest('[data-role]'); if (!s) return;
    try { await api(`/api/users/${s.closest('[data-uid]').dataset.uid}`, { method: 'PATCH', body: { role: s.value } }); toast('Zmieniono rolę'); await loadConfig(); renderView(); } catch (er) { toast(er.message, true); }
  };
  body.onclick = async (e) => {
    if (e.target.closest('[data-u-new]')) return newUserDialog();
    const b = e.target.closest('[data-u]'); if (!b) return;
    const u = users.find((x) => x.id === Number(b.closest('[data-uid]').dataset.uid));
    try {
      if (b.dataset.u === 'perms') return userPermsDialog(u);
      if (b.dataset.u === 'approve') { const role = b.closest('[data-uid]').querySelector('[data-prole]').value; await api(`/api/users/${u.id}`, { method: 'PATCH', body: { status: 'active', role } }); toast(`Zatwierdzono konto: ${u.name}`); await loadConfig(); return renderView(); }
      if (b.dataset.u === 'reject') { if (!(await confirmDialog(`Odrzucić prośbę o konto „${u.name}”? Konto zostanie usunięte.`, 'Odrzuć'))) return; await api(`/api/users/${u.id}`, { method: 'DELETE' }); toast('Odrzucono'); return renderView(); }
      if (b.dataset.u === 'members') return membersDialog(u, all);
      if (b.dataset.u === 'team') { await api(`/api/users/${u.id}`, { method: 'PATCH', body: { hideTeam: !u.hideTeam } }); toast(u.hideTeam ? `${u.name} znów widoczny w zakładce „Zespół”` : `${u.name} ukryty w zakładce „Zespół”`); return renderView(); }
      if (b.dataset.u === 'unlock') { await api(`/api/users/${u.id}/unlock`, { method: 'POST' }); toast('Odblokowano'); }
      if (b.dataset.u === '2fa') { if (!(await confirmDialog(`Wyłączyć 2FA dla „${u.name}”? (np. gdy zgubił telefon)`, 'Wyłącz 2FA'))) return; await api(`/api/users/${u.id}/reset-2fa`, { method: 'POST' }); toast('Wyłączono 2FA'); }
      if (b.dataset.u === 'pw') { const pw = await promptDialog(`Nowe hasło: ${u.name}`, 'Nowe hasło (min. 8 znaków)'); if (!pw) return; await api(`/api/users/${u.id}/password`, { method: 'POST', body: { password: pw } }); toast('Hasło zmienione'); }
      if (b.dataset.u === 'del') { if (!(await confirmDialog(`Usunąć konto „${u.name}”? Jego klienci przejdą do Ciebie.`))) return; await api(`/api/users/${u.id}`, { method: 'DELETE' }); toast('Usunięto konto'); await loadConfig(); }
      renderView();
    } catch (er) { toast(er.message, true); }
  };
}
/* Wspólne konto: osoby, które logują się tym samym loginem i wybierają „Kto pracuje?” */
async function membersDialog(acc, all) {
  const mem = await api(`/api/users/${acc.id}/members`);
  const free = all.filter((u) => u.id !== acc.id && !u.parentId && u.role !== 'admin' && !u.members);
  const m = modal(`Osoby na koncie „${acc.name}”`, `
    <p class="muted">Te osoby logują się <b>wspólnym loginem „${esc(acc.login)}”</b> i hasłem tego konta, a po zalogowaniu wybierają „Kto pracuje?”. Każda osoba ma swoje imię przy notatkach i zadaniach, może być osobno opiekunem BOK klienta i dostaje własne powiadomienia. Wszystkie mają uprawnienia tak jak konto (rola: ${esc(ROLE_NAMES[acc.role] || acc.role)}) – w razie potrzeby ustawisz je osobno (🔑).</p>
    <div class="adm-list">${mem.map((x) => `<div class="adm-row"><span class="av" style="background:${AV_COLORS[x.id % AV_COLORS.length]}">${esc(initials(x.name))}</span><span class="grow"><b>${esc(x.name)}</b></span><button type="button" class="btn sm danger" data-mrm="${x.id}">Odłącz</button></div>`).join('') || '<p class="m">Brak osób – dodaj pierwszą poniżej.</p>'}</div>
    <h3>Dodaj osobę</h3>
    <div class="inline-add"><input name="pname" placeholder="Imię i nazwisko, np. Daria Kowalska" maxlength="100"><button type="button" class="btn sm pri" data-madd>＋ Dodaj</button></div>
    ${free.length ? `<p class="m small mt">…albo przypisz istniejące konto (np. jeśli wcześniej założyłeś Paulinie osobne konto – jej klienci i notatki zostaną):</p>
    <div class="inline-add"><select name="pexist"><option value="">— wybierz konto —</option>${free.map((u) => `<option value="${u.id}">${esc(u.name)} (${esc(u.login)})</option>`).join('')}</select><button type="button" class="btn sm" data-mexist>Przypisz</button></div>` : ''}`, { cancel: 'Zamknij', wide: true });
  const f = m.form;
  const reload = async (msg) => { toast(msg); await loadConfig(); membersDialog(acc, await api('/api/users')); };
  f.querySelector('[data-madd]').addEventListener('click', async () => {
    const name = f.querySelector('[name=pname]').value.trim(); if (!name) return toast('Wpisz imię i nazwisko', true);
    try { await api(`/api/users/${acc.id}/members`, { method: 'POST', body: { name } }); reload(`Dodano: ${name}`); } catch (e) { toast(e.message, true); }
  });
  f.querySelector('[data-mexist]')?.addEventListener('click', async () => {
    const id = f.querySelector('[name=pexist]').value; if (!id) return;
    try { await api(`/api/users/${acc.id}/members`, { method: 'POST', body: { userId: Number(id) } }); reload('Przypisano konto do wspólnego konta'); } catch (e) { toast(e.message, true); }
  });
  f.querySelectorAll('[data-mrm]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog('Odłączyć tę osobę od wspólnego konta? Jej notatki i klienci zostaną. Żeby mogła się logować samodzielnie, ustaw jej hasło (przycisk „Hasło”).', 'Odłącz'))) return;
    try { await api(`/api/users/${acc.id}/members/${b.dataset.mrm}`, { method: 'DELETE' }); toast('Odłączono'); renderView(); } catch (e) { toast(e.message, true); }
  }));
}
function newUserDialog() {
  modal('Nowe konto', `
    <div class="grid2">
      <label class="field"><span>Imię i nazwisko *</span><input name="name" required maxlength="100"></label>
      <label class="field"><span>Login *</span><input name="login" required autocapitalize="none" placeholder="np. jan.kowalski"></label>
      <label class="field"><span>Hasło startowe * (min. 8 znaków)</span><input name="password" minlength="8" required autocomplete="new-password"></label>
      <label class="field"><span>Rola</span><select name="role">${optList(Object.entries(ROLE_NAMES), 'sales')}</select></label>
    </div>
    ${areaNames().length ? `<label class="field"><span>Region kontrahentów</span><select name="region">${areaOpts('', '— bez regionu —')}</select><small class="m">Nowe konto od razu dostanie wszystkich kontrahentów z tego regionu.</small></label>` : ''}
    <p class="muted small">Login i hasło przekaż osobie osobiście. Po utworzeniu konta możesz ustawić jej dostęp do każdej sekcji (🔑 Uprawnienia).</p>
    <label class="chk"><input type="checkbox" name="perms" checked> od razu ustaw uprawnienia do sekcji</label>`, {
    submit: 'Utwórz konto', wide: true,
    onSubmit: async (fd) => {
      const b = Object.fromEntries(fd);
      const r = await api('/api/users', { method: 'POST', body: { name: b.name, login: b.login, password: b.password, role: b.role } });
      if (b.region) {
        const a = await api('/api/areas/assign', { method: 'POST', body: { name: b.region, ownerId: Number(r.id), apply: true } });
        toast(`Utworzono konto ✅ ${b.region}: przydzielono ${a.done} kontrahentów`); await loadClients(true);
      } else toast('Utworzono konto ✅');
      await loadConfig();
      if (b.perms && b.role !== 'admin') setTimeout(() => userPermsDialog({ id: Number(r.id), name: b.name, role: b.role }), 50); else renderView();
    },
  });
}
async function userPermsDialog(u) {
  const d = await api(`/api/users/${u.id}/perms`);
  const own = d.own || { sections: {}, columns: {}, features: {} };
  const lvName = { full: '✔ pełny', view: '👁 podgląd', none: '✕ ukryte' };
  const sel = (attr, val, base) => `<select ${attr}><option value="">wg roli (${lvName[base] || base})</option>${optList([['full', '✔ pełny'], ['view', '👁 podgląd'], ['none', '✕ ukryte']], val || '')}</select>`;
  const m = modal(`Uprawnienia: ${u.name}`, `
    <p class="muted">Rola: <b>${esc(ROLE_NAMES[d.role] || d.role)}</b>. „wg roli” = jak w zakładce Uprawnienia. Ustawienie tutaj dotyczy tylko tej osoby. Szybko: 
      <button type="button" class="btn sm" data-all="full">wszystko pełny</button> <button type="button" class="btn sm" data-all="view">wszystko podgląd</button> <button type="button" class="btn sm" data-all="">wszystko wg roli</button></p>
    <div class="tbl-wrap"><table class="t matrix"><tbody>
      <tr class="grp"><td colspan="2">Sekcje (zakładki w menu)</td></tr>
      ${d.sections.map((s) => `<tr><td>${esc(s.icon)} ${esc(s.name)} <small class="m">${esc(SECTION_TYPE_NAMES[s.type] || '')}</small></td><td>${sel(`data-ps="${esc(s.id)}"`, own.sections?.[s.id], d.base.sections[s.id] || 'view')}</td></tr>`).join('')}
      <tr class="grp"><td colspan="2">Zakres klientów</td></tr>
      <tr><td>Widzi klientów</td><td><select data-pscope><option value="">wg roli (${d.base.clientsScope === 'all' ? 'wszystkich' : 'swoich'})</option>${optList([['own', 'swoich (opiekun / opiekun BOK)'], ['all', '✔ WSZYSTKICH klientów każdego użytkownika']], own.clientsScope || '')}</select></td></tr>
      <tr data-of-row><td>Dodatkowo klienci tych osób<br><small class="m">gdy widzi tylko swoich</small></td><td><div class="of-list">${d.users.map((x) => `<label class="chk"><input type="checkbox" data-pof="${x.id}" ${(own.clientsOf || []).includes(x.id) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('')}</div></td></tr>
      <tr class="grp"><td colspan="2">Notatki przy klientach</td></tr>
      ${NOTE_KINDS.map(([k, l]) => { const b = d.base.notes?.[k] || 'full'; return `<tr><td>${l}</td><td><select data-pn="${k}"><option value="">wg roli (${{ full: '✔ czyta i dodaje', view: '👁 tylko czyta', none: '✕ nie widzi' }[b]})</option>${optList([['full', '✔ czyta i dodaje'], ['view', '👁 tylko czyta'], ['none', '✕ nie widzi']], own.notes?.[k] || '')}</select></td></tr>`; }).join('')}
      <tr class="grp"><td colspan="2">Funkcje</td></tr>
      ${FEATURE_NAMES.map(([k, l]) => `<tr><td>${l}</td><td><select data-pf="${k}"><option value="">wg roli (${d.base.features[k] ? 'tak' : 'nie'})</option>${optList([['1', 'tak'], ['0', 'nie']], own.features?.[k] === undefined ? '' : own.features[k] ? '1' : '0')}</select></td></tr>`).join('')}
      <tr class="grp"><td colspan="2">Kolumny</td></tr>
      ${d.columns.map((c) => `<tr><td>${esc(c.name)}</td><td>${sel(`data-pc="${esc(c.key)}"`, own.columns?.[c.key], d.base.columns[c.key] || 'full')}</td></tr>`).join('')}
    </tbody></table></div>`, {
    wide: true, submit: 'Zapisz uprawnienia',
    onSubmit: async (fd, form) => {
      const p = { sections: {}, columns: {}, features: {}, notes: {} };
      form.querySelectorAll('[data-pn]').forEach((x) => { if (x.value) p.notes[x.dataset.pn] = x.value; });
      form.querySelectorAll('[data-ps]').forEach((x) => { if (x.value) p.sections[x.dataset.ps] = x.value; });
      form.querySelectorAll('[data-pc]').forEach((x) => { if (x.value) p.columns[x.dataset.pc] = x.value; });
      form.querySelectorAll('[data-pf]').forEach((x) => { if (x.value) p.features[x.dataset.pf] = x.value === '1'; });
      const sc = form.querySelector('[data-pscope]').value; if (sc) p.clientsScope = sc;
      p.clientsOf = [...form.querySelectorAll('[data-pof]:checked')].map((x) => Number(x.dataset.pof));
      await api(`/api/users/${u.id}/perms`, { method: 'PUT', body: { perms: p } });
      toast(`Zapisano uprawnienia: ${u.name}`); renderView();
    },
  });
  m.form.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', () => m.form.querySelectorAll('[data-ps]').forEach((x) => { x.value = b.dataset.all; })));
}
/* ---------- Regiony kontrahentów (pole „Region”): kolor na mapie + konto, które je prowadzi ---------- */
async function areasCard(host) {
  let list = (await api('/api/areas')).map((a) => ({ ...a, was: a.name }));
  const collect = () => host.querySelectorAll('[data-ar]').forEach((r) => { const a = list[Number(r.dataset.ar)]; a.name = r.querySelector('[data-ar-n]').value.trim(); a.color = r.querySelector('[data-ar-c]').value; a.ownerId = Number(r.querySelector('[data-ar-o]').value) || null; });
  const draw = () => {
    host.innerHTML = `<div class="card glass pad reg" style="margin-bottom:14px"><h3 style="margin-top:0">Regiony kontrahentów</h3>
      <p class="m small">To pole „Region” u klienta (np. REGION A). Wybierz konto, które prowadzi region – po kliknięciu „Zapisz i przydziel” dostanie ono wszystkich kontrahentów z tego regionu. Kolor widać na mapie w Trasach.</p>
      <div class="ar-list">${list.map((a, i) => `<div class="ar-r" data-ar="${i}"><input type="color" data-ar-c value="${esc(a.color || '#1F6FEB')}" aria-label="Kolor regionu"><input data-ar-n value="${esc(a.name)}" maxlength="60" aria-label="Nazwa regionu">
        <select data-ar-o aria-label="Konto, które prowadzi region">${userOpts(a.ownerId || '', (u) => !u.parentId, '— bez konta —')}</select><small class="m">${a.count || 0} kontrahentów</small>
        ${a.count ? '' : `<button class="icon-btn del" data-ar-del="${i}" title="Usuń pusty region">✕</button>`}</div>`).join('') || '<p class="m">Nie ma jeszcze regionów. Pojawią się po imporcie pliku z kolumną „Region” albo dodaj je tutaj.</p>'}</div>
      <div class="btn-row mt"><button class="btn sm" data-ar-add>＋ Region</button><span class="spacer"></span><button class="btn" data-ar-save>Zapisz</button><button class="btn pri" data-ar-assign>Zapisz i przydziel kontrahentów</button></div></div>`;
  };
  draw();
  const save = async () => { collect(); list = (await api('/api/areas', { method: 'PUT', body: { areas: list } })).map((a) => ({ ...a, was: a.name })); await loadConfig(); await loadClients(true); draw(); };
  host.onclick = async (e) => {
    const t = e.target;
    try {
      if (t.closest('[data-ar-add]')) { collect(); list.push({ name: `REGION ${String.fromCharCode(65 + Math.min(25, list.length))}`, color: OWNER_COLORS[list.length % OWNER_COLORS.length], ownerId: null, count: 0 }); return draw(); }
      const d = t.closest('[data-ar-del]'); if (d) { collect(); list.splice(Number(d.dataset.arDel), 1); return draw(); }
      if (t.closest('[data-ar-save]')) { await save(); return toast('Zapisano regiony'); }
      if (t.closest('[data-ar-assign]')) {
        await save();
        const p = await api('/api/areas/assign', { method: 'POST', body: {} });
        const no = p.rows.filter((r) => !r.owner && r.count);
        if (!p.change) return toast(no.length === p.rows.length ? 'Najpierw wybierz konta przy regionach' : 'Zapisano. Wszyscy kontrahenci są już przydzieleni.');
        modal('Przydział kontrahentów do kont', `<table class="tbl"><thead><tr><th>Region</th><th>Konto</th><th>Kontrahentów</th><th>Zmieni opiekuna</th></tr></thead><tbody>${p.rows.filter((r) => r.count).map((r) => `<tr><td>${areaTag(r.name)}</td><td>${esc(r.owner) || '<span class="m">bez konta – bez zmian</span>'}</td><td>${r.count}</td><td><b>${r.change}</b></td></tr>`).join('')}</tbody></table>`, {
          submit: `Przydziel (${p.change})`, onSubmit: async () => { const r = await api('/api/areas/assign', { method: 'POST', body: { apply: true } }); await loadClients(true); S.detail.clear(); toast(`Przydzielono kontrahentów: ${r.done}`); draw(); },
        });
      }
    } catch (er) { toast(er.message, true); }
  };
}
/* ---------- Regiony sprzedaży: województwo → region → opiekun ---------- */
async function adminRegions(body) {
  const cfg = await api('/api/regions');
  const cityTxt = () => Object.entries(cfg.cities).map(([k, v]) => `${k} = ${cfg.regions.find((r) => r.key === v)?.name || v}`).join('\n');
  const draw = () => {
    body.innerHTML = `<div id="areas-card"></div><div class="card glass pad reg">
      <h3 style="margin-top:0">🗺 Podział według województw</h3>
      <p class="m small">Każdy klient trafia do regionu według województwa. CRM ustala je z kolumny „Województwo”, z położenia na mapie albo z kodu pocztowego. Opiekun regionu jest przypisywany przy imporcie (opcja w oknie importu) albo przyciskiem poniżej.</p>
      <div class="reg-regs">${cfg.regions.map((r, i) => `<div class="reg-r" style="--rc:${ownerColor ? ownerColor(r.ownerId) : '#1F6FEB'}"><input data-rg-name="${i}" value="${esc(r.name)}" maxlength="40" aria-label="Nazwa regionu">
        <label class="f">Opiekun<select data-rg-owner="${i}">${userOpts(r.ownerId || '', (u) => !u.parentId, '— nikt —')}</select></label>
        ${cfg.regions.length > 1 ? `<button class="icon-btn del" data-rg-del="${i}" title="Usuń region">✕</button>` : ''}</div>`).join('')}
        ${cfg.regions.length < 6 ? '<button class="btn sm" data-rg-add>＋ Region</button>' : ''}</div>
      <h4>Województwa</h4>
      <div class="reg-voiv">${cfg.voivodeships.map((v) => `<label class="reg-v"><span>${esc(v)}</span><select data-rg-v="${esc(v)}">${cfg.regions.map((r) => `<option value="${esc(r.key)}" ${cfg.voiv[v] === r.key ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>`).join('')}</div>
      <h4>Wyjątki dla miejscowości</h4>
      <p class="m small">Jedna w linii, np. <code>Słupsk = Zachód</code> – gdy miejscowość leży w województwie przypisanym do innego regionu.</p>
      <textarea data-rg-cities rows="4" placeholder="Słupsk = Zachód">${esc(cityTxt())}</textarea>
      <div class="btn-row end mt"><button class="btn pri" data-rg-save>Zapisz regiony</button></div>
    </div>
    <div class="card glass pad mt"><h3 style="margin-top:0">Przypisz opiekunów klientom w bazie</h3>
      <p class="m small">Najpierw zobaczysz podgląd (kto do kogo trafi), zmiany zapiszą się dopiero po zatwierdzeniu. Możesz też zaznaczyć wybranych klientów na liście i użyć przycisku „🗺 Wg regionu”.</p>
      <div class="btn-row"><button class="btn" data-rg-run="lead">🗺 Potencjalni klienci</button><button class="btn" data-rg-run="client">🗺 Klienci</button><button class="btn" data-rg-run="">🗺 Wszyscy</button></div></div>`;
    areasCard(body.querySelector('#areas-card')).catch((er) => toast(er.message, true));
  };
  const collect = () => {
    body.querySelectorAll('[data-rg-name]').forEach((x) => { cfg.regions[Number(x.dataset.rgName)].name = x.value; });
    body.querySelectorAll('[data-rg-owner]').forEach((x) => { cfg.regions[Number(x.dataset.rgOwner)].ownerId = Number(x.value) || null; });
    body.querySelectorAll('[data-rg-v]').forEach((x) => { cfg.voiv[x.dataset.rgV] = x.value; });
    const cities = {};
    String(body.querySelector('[data-rg-cities]').value).split('\n').forEach((l) => {
      const [c, r] = l.split('='); if (!c || !r) return;
      const reg = cfg.regions.find((x) => fold(x.name) === fold(r.trim()) || x.key === r.trim()); if (reg) cities[c.trim()] = reg.key;
    });
    cfg.cities = cities;
  };
  draw();
  body.onclick = async (e) => {
    const t = e.target;
    try {
      if (t.closest('[data-rg-add]')) { collect(); cfg.regions.push({ key: `r${Date.now().toString(36)}`, name: `Region ${cfg.regions.length + 1}`, ownerId: null }); return draw(); }
      const d = t.closest('[data-rg-del]'); if (d) { collect(); const k = cfg.regions[Number(d.dataset.rgDel)].key; cfg.regions.splice(Number(d.dataset.rgDel), 1); Object.keys(cfg.voiv).forEach((v) => { if (cfg.voiv[v] === k) cfg.voiv[v] = cfg.regions[0].key; }); return draw(); }
      if (t.closest('[data-rg-save]')) { collect(); Object.assign(cfg, await api('/api/regions', { method: 'PUT', body: cfg })); draw(); return toast('Zapisano regiony'); }
      const run = t.closest('[data-rg-run]'); if (run) { collect(); await api('/api/regions', { method: 'PUT', body: cfg }); return regionAssignDialog({ stage: run.dataset.rgRun }); }
    } catch (er) { toast(er.message, true); }
  };
}
async function regionAssignDialog(scope) {
  const p = await api('/api/regions/assign', { method: 'POST', body: scope });
  const rows = (list, extra) => list.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.city)}</td><td>${esc(x.voiv || '–')}${x.via ? `<br><small class="m">${esc(x.via)}</small>` : ''}</td>${extra(x)}</tr>`).join('');
  modal('🗺 Przypisanie opiekunów wg regionów', `
    <div class="kpis tkpis"><div class="kpi glass"><b>${p.changeCount}</b><span>zmieni opiekuna</span></div><div class="kpi glass"><b>${p.same}</b><span>już ma właściwego</span></div>
      <div class="kpi glass ${p.unknownCount ? 'red' : ''}"><b>${p.unknownCount}</b><span>nie ustalono regionu</span></div>${p.noOwner ? `<div class="kpi glass"><b>${p.noOwner}</b><span>region bez opiekuna</span></div>` : ''}</div>
    ${Object.keys(p.byTo).length ? `<p>${Object.entries(p.byTo).map(([n, c]) => `→ <b>${esc(n)}</b>: ${c}`).join(' · ')}</p>` : ''}
    ${p.changeCount ? `<details open><summary><b>Zmiany</b> (${p.changeCount})</summary><div class="tbl-wrap reg-tbl"><table class="tbl"><thead><tr><th>Klient</th><th>Miejscowość</th><th>Województwo</th><th>Opiekun teraz → po zmianie</th></tr></thead><tbody>${rows(p.change, (x) => `<td>${esc(x.from)} → <b>${esc(x.to)}</b></td>`)}</tbody></table></div></details>` : '<p class="m">Nie ma czego zmieniać.</p>'}
    ${p.unknownCount ? `<details><summary><b>Nie ustalono regionu</b> (${p.unknownCount}) – uzupełnij województwo, kod pocztowy lub poczekaj na mapę</summary><div class="tbl-wrap reg-tbl"><table class="tbl"><thead><tr><th>Klient</th><th>Miejscowość</th><th>Województwo</th><th>Opiekun</th></tr></thead><tbody>${rows(p.unknown, (x) => `<td>${esc(x.from)}</td>`)}</tbody></table></div></details>` : ''}`, {
    wide: true, submit: p.changeCount ? `Przypisz (${p.changeCount})` : null, cancel: 'Zamknij',
    onSubmit: p.changeCount ? async () => {
      const r = await api('/api/regions/assign', { method: 'POST', body: { ...scope, apply: true } });
      await loadClients(true); if (document.body.dataset.view !== 'admin') renderView();
      toast(`Przypisano opiekunów: ${r.changeCount}`);
    } : null,
  });
}
function adminOther(body) {
  body.innerHTML = `<div class="card glass pad">
    <label class="field"><span>Statusy klientów (każdy w nowej linii)</span><textarea name="statuses" rows="5">${esc(S.cfg.statuses.join('\n'))}</textarea></label>
    <h3>Znaczenie kolorów zadań</h3>
    <div class="grid3">${COLORS.map((k) => `<label class="field color-field"><span class="dot c-${k}"></span><input data-col="${k}" value="${esc(S.cfg.colors[k])}" maxlength="40"></label>`).join('')}</div>
    <div class="btn-row end"><button class="btn pri" data-save>Zapisz</button></div></div>`;
  body.onclick = async (e) => {
    if (!e.target.closest('[data-save]')) return;
    const colors = Object.fromEntries([...body.querySelectorAll('[data-col]')].map((i) => [i.dataset.col, i.value]));
    const statuses = body.querySelector('textarea').value.split('\n').map((x) => x.trim()).filter(Boolean);
    try { await api('/api/admin/config', { method: 'PUT', body: { colors, statuses } }); await loadConfig(); toast('Zapisano'); } catch (er) { toast(er.message, true); }
  };
}
/* Kopia zapasowa: karta w „Administracja” + pobranie po podaniu hasła */
const backupCard = (bk) => `<div class="card glass pad" style="margin-bottom:12px"><h3>Kopia zapasowa</h3>
    <p class="m">${bk.last ? `Ostatnia codzienna kopia bazy na serwerze: <b>${esc(bk.last.day.split('-').reverse().join('.'))}</b> (przechowywane: ${bk.count}).` : 'Na serwerze nie ma jeszcze codziennej kopii bazy.'}
    Pobieraj też kopię na swój komputer, np. raz w tygodniu. Plik zawiera wszystkie dane firmy – trzymaj go w bezpiecznym miejscu.</p>
    <div class="btn-row"><button class="btn pri" data-backup="1">Pobierz kopię z plikami</button><button class="btn" data-backup="0">Pobierz samą bazę</button></div></div>`;
function backupDialog(files) {
  modal('Pobierz kopię zapasową', `<p>${files ? 'Baza i wszystkie pliki (załączniki, zdjęcia). Pobieranie może potrwać kilka minut.' : 'Sama baza, bez załączników.'}</p>
    <label class="field"><span>Twoje hasło do CRM-u</span><input type="password" name="password" autocomplete="current-password" required></label>`, {
    submit: 'Pobierz', cancel: 'Anuluj',
    onSubmit: async (f) => {
      const r = await api('/api/admin/backup', { method: 'POST', body: { password: f.get('password'), files } });
      const a = document.createElement('a'); a.href = r.url; a.download = ''; document.body.append(a); a.click(); a.remove();
      toast('Przygotowuję kopię – pobieranie zaraz się zacznie');
    },
  });
}
async function adminLog(body) {
  body.onclick = (e) => { const b = e.target.closest('[data-backup]'); if (b) backupDialog(b.dataset.backup === '1'); };
  const [rows, bk] = await Promise.all([api('/api/admin/login-log'), api('/api/admin/backup')]);
  body.innerHTML = `${backupCard(bk)}<div class="card glass"><div class="log-list">${rows.map((r) => `<div class="log-row ${r.ok ? '' : 'bad'}"><span>${r.ok ? '✅' : '❌'}</span>
    <span class="grow"><b>${esc(r.name || r.login)}</b> · ${fmtDT(r.at)} · ${esc(r.device)} · IP ${esc(r.ip)}${r.reason ? ` · ${esc(r.reason)}` : ''}</span></div>`).join('') || '<p class="m pad">Brak wpisów.</p>'}</div></div>`;
}

/* ================= Okna ustawień: Google, Excel, Bezpieczeństwo ================= */
async function googleDialog() {
  const [st, ical] = await Promise.all([api('/api/google/status'), api('/api/ical')]);
  const webcal = ical.url.replace(/^https?:\/\//, 'webcal://');
  const m = modal('Synchronizacja kalendarza', `
    <p class="muted">Spotkania 🤝 i przypomnienia ⏰ z CRM trafiają do Twoich kalendarzy. Planujesz i zmieniasz je w CRM – kalendarze aktualizują się same.</p>
    <h3>📅 Kalendarz Google – automatycznie</h3>
    ${!st.configured ? '<div class="hint">Administrator musi najpierw skonfigurować klucze Google (instrukcja w README). Do tego czasu użyj subskrypcji poniżej.</div>'
      : st.connected ? `<p class="muted">✅ Połączono. Każde nowe, zmienione lub usunięte spotkanie i przypomnienie od razu pojawia się / znika w Twoim Kalendarzu Google.</p>
        <label class="chk" style="display:flex;gap:8px;align-items:flex-start;margin:6px 0 10px;white-space:normal"><input type="checkbox" data-gpull ${st.pull ? 'checked' : ''} style="flex:none;margin-top:3px"> <span style="flex:1;min-width:0;white-space:normal"><b>Również w drugą stronę:</b> wydarzenia, które dodasz, zmienisz lub usuniesz w Kalendarzu Google, pojawiają się w kalendarzu CRM (sprawdzane co ok. 3 min)${st.pull && st.pulledAt ? ` · ostatnio ${esc(fmtDT(st.pulledAt))}` : ''}</span></label>
        <div class="btn-row"><button type="button" class="btn sm" data-gsync>Synchronizuj teraz</button><button type="button" class="btn sm danger" data-gdisc>Odłącz konto Google</button></div>`
      : '<p class="muted">Połącz raz swoje konto Google – spotkania i przypomnienia będą dodawane automatycznie.</p><a class="btn pri" href="/api/google/connect">Połącz z Google</a>'}
    <h3>📱 Kalendarz w telefonie</h3>
    <p class="muted"><b>iPhone:</b> dotknij przycisku i potwierdź „Subskrybuj”.</p><a class="btn" href="${esc(webcal)}">🍏 Dodaj do kalendarza iPhone</a>
    <p class="muted"><b>Android:</b> kalendarz w telefonie pokazuje Kalendarz Google – wystarczy połączenie powyżej. Bez niego: w Kalendarzu Google na komputerze <b>Inne kalendarze → + → Z adresu URL</b> i wklej link:</p>
    <div class="inline-add"><input readonly value="${esc(ical.url)}" id="ical-url"><button type="button" class="btn sm" data-copy>Kopiuj</button></div>
    <p class="muted small">Nie udostępniaj tego linku. <a href="#" data-reset>Wygeneruj nowy link</a></p>`, { cancel: 'Zamknij', wide: true });
  const f = m.form;
  f.querySelector('[data-copy]').addEventListener('click', async () => { const i = f.querySelector('#ical-url'); i.select(); try { await navigator.clipboard.writeText(i.value); } catch { document.execCommand('copy'); } toast('Skopiowano link'); });
  f.querySelector('[data-reset]').addEventListener('click', async (e) => { e.preventDefault(); await api('/api/ical?reset=1'); googleDialog(); toast('Stary link przestał działać'); });
  const pulledTxt = (p) => (p ? ` · z Google: ${p.added} nowe, ${p.updated} zmienione, ${p.deleted} usunięte` : '');
  f.querySelector('[data-gsync]')?.addEventListener('click', async () => { try { const r = await api('/api/google/sync', { method: 'POST' }); toast(`Wysłano do Google: ${r.synced}${pulledTxt(r.pulled)}`); if (r.pulled && (r.pulled.added || r.pulled.updated || r.pulled.deleted)) renderView(); } catch (er) { toast(er.message, true); } });
  f.querySelector('[data-gpull]')?.addEventListener('change', async (e) => { try { const r = await api('/api/google/pull', { method: 'POST', body: { on: e.target.checked } }); toast(e.target.checked ? `Włączono pobieranie z Google${pulledTxt(r.pulled)}` : 'Wyłączono pobieranie z Google'); } catch (er) { toast(er.message, true); } });
  f.querySelector('[data-gdisc]')?.addEventListener('click', async () => { await api('/api/google/disconnect', { method: 'POST' }); toast('Odłączono Google'); googleDialog(); });
}
function excelDialog() {
  const base = `/api/ws/${S.me.id}/export`;
  const f = S.cfg.features;
  const sec = sectionById(S.view);
  const canLead = S.cfg.sections.some((x) => x.type === 'leads' && x.level === 'full');
  const canClient = S.cfg.sections.some((x) => ['clients', 'clientlist'].includes(x.type) && x.level === 'full');
  modal('Import / eksport (Excel)', `
    ${f.export ? `<h3>Eksport</h3><p class="muted">Wszyscy klienci, których widzisz: arkusze Klienci (z opiekunami, grupą, notatkami), Zadania i Przypomnienia.</p>
    <div class="btn-row"><a class="btn" href="${base}?format=xlsx">⇩ Excel (.xlsx)</a><a class="btn" href="${base}?format=csv">⇩ CSV (tylko klienci)</a></div>` : ''}
    ${f.import ? `<h3>Import – dodawanie i aktualizacja klientów</h3><p class="muted">Plik .xlsx lub .csv. Nagłówki: <b>Nazwa</b> (wymagana), Firma, NIP, Region, Status, Osoba kontaktowa, Telefon, E-mail, WWW, Adres, Kod pocztowy, Miasto, Województwo, Kraj, Notatki. <a href="${base}?template=1">Pobierz szablon</a></p>
    <label class="field"><span>Plik</span><input type="file" name="file" accept=".xlsx,.csv" required></label>
    <div class="grid2">
      <label class="field"><span>Dodaj nowych do</span><select name="stage">${canClient ? `<option value="client" ${sec?.type !== 'leads' ? 'selected' : ''}>Klienci</option>` : ''}${canLead ? `<option value="lead" ${sec?.type === 'leads' ? 'selected' : ''}>Potencjalni klienci</option>` : ''}</select></label>
      <label class="field"><span>Grupa dla nowych</span><select name="group"><option value="">— bez grupy —</option>${S.cfg.groups.map((g) => `<option value="${esc(g.key)}">${esc(g.name)}</option>`).join('')}</select></label>
      ${f.changeOwner ? `<label class="field"><span>Opiekun nowych</span><select name="ownerId">${userOpts(S.me.id, () => true, '— ja —')}</select></label>
      <label class="field"><span>Opiekun BOK nowych</span><select name="bokId">${userOpts(S.me.role === 'bok' ? S.me.id : '', (u) => u.role === 'bok' || u.role === 'admin')}</select></label>` : ''}
    </div>
    <p class="muted small">Najpierw zobaczysz podgląd. Klienci o nazwie podobnej w co najmniej 65% do już istniejących zostaną oznaczeni – dla każdego zdecydujesz: pomiń, dodaj jako nowego albo uzupełnij istniejącego.</p>` : ''}`, {
    cancel: 'Zamknij', wide: true, submit: 'Dalej – podgląd',
    onSubmit: f.import ? async (fd) => {
      if (!fd.get('file')?.size) throw new Error('Wybierz plik');
      const opts = { stage: fd.get('stage') || 'client', group: fd.get('group') || '', ownerId: fd.get('ownerId') || '', bokId: fd.get('bokId') || '' };
      const send = new FormData(); send.append('file', fd.get('file'));
      const p = await api('/api/import/preview', { method: 'POST', body: send });
      setTimeout(() => importPreviewDialog(p, opts), 30);
    } : undefined,
  });
}
function importPreviewDialog(p, opts) {
  const flagged = p.rows.filter((r) => r.matches.length || r.dupInFile.length);
  const clean = p.rows.length - flagged.length;
  const decisions = {};
  // ta sama nazwa (≥ 95%) u klienta, którego mogę edytować → od razu „Uzupełnij”
  p.rows.forEach((r) => { const best = r.matches[0]; decisions[r.i] = best?.canEdit && best.score >= 95 ? `update:${best.id}` : r.matches.length || r.dupInFile.length ? '' : 'add'; });
  const hasAddr = ['postal', 'city', 'voivodeship', 'address'].some((k) => p.columns?.includes(k));
  const nUpd = p.rows.filter((r) => String(decisions[r.i]).startsWith('update:')).length;
  // przy dużych plikach: najpierw wiersze do decyzji, a z rozpoznanych na pewno pokazuję pierwsze 200
  const open = flagged.filter((r) => !decisions[r.i]); const sure = flagged.filter((r) => decisions[r.i]);
  const shown = [...open, ...sure.slice(0, 200)];
  const rowHtml = (r) => `<div class="imp-row" data-ir="${r.i}">
    <div class="imp-n"><b>${esc(r.name)}</b><small class="m">wiersz ${r.row}${r.city ? ' · ' + esc(r.city) : ''}${r.phone ? ' · ' + esc(r.phone) : ''}</small></div>
    <div class="imp-w">${r.matches.map((m) => `<div>⚠ podobny w <b>${m.score}%</b> do: <b>${esc(m.name)}</b>${m.city ? ` (${esc(m.city)})` : ''} <span class="m">· opiekun ${esc(m.owner || '–')}</span></div>`).join('')}
      ${r.dupInFile.map((x) => `<div>⚠ powtarza się w pliku (${x.score}%): wiersz ${x.row} „${esc(x.name)}”</div>`).join('')}</div>
    <select data-dec="${r.i}" data-best="${r.matches[0]?.canEdit ? r.matches[0].score : 0}" class="${decisions[r.i] ? '' : 'need'}"><option value="">— wybierz —</option><option value="skip" ${decisions[r.i] === 'skip' ? 'selected' : ''}>Pomiń</option><option value="add">Dodaj jako nowego</option>
      ${r.matches.filter((m) => m.canEdit).map((m) => `<option value="update:${m.id}" ${decisions[r.i] === `update:${m.id}` ? 'selected' : ''}>Uzupełnij: ${esc(m.name)}</option>`).join('')}</select>
  </div>`;
  const m = modal('Podgląd importu', `
    <div class="imp-sum"><span class="pill green">✔ nowi bez konfliktu: ${clean}</span>${p.rows.filter((r) => String(decisions[r.i]).startsWith('update:')).length ? `<span class="pill blue">↻ już są w CRM – uzupełnię: ${p.rows.filter((r) => String(decisions[r.i]).startsWith('update:')).length}</span>` : ''}${flagged.filter((r) => !decisions[r.i]).length ? `<span class="pill orange">⚠ do decyzji: ${flagged.filter((r) => !decisions[r.i]).length}</span>` : ''}
      ${p.tasks ? `<span class="pill grey">zadania: ${p.tasks}</span>` : ''}${p.reminders ? `<span class="pill grey">przypomnienia: ${p.reminders}</span>` : ''}${p.skippedEmpty ? `<span class="pill grey">puste wiersze: ${p.skippedEmpty}</span>` : ''}</div>
    <label class="chk imp-only wrap-chk"><input type="checkbox" name="onlyUpdate" data-only-upd> <span><b>↻ Tylko zaktualizuj klientów, którzy już są w CRM</b> – nowych nie dodawaj (pominę ${p.rows.length - nUpd} spoza CRM; podobne nazwy możesz nadal wybrać niżej)</span></label>
    <p class="muted">Nowi klienci trafią do: <b>${opts.stage === 'lead' ? 'Potencjalni klienci' : 'Klienci'}</b>${opts.group ? `, grupa: <b>${esc(groupOf(opts.group)?.name || '')}</b>` : ''}.</p>
    ${p.keyed ? '<p class="m small">Nazwa klienta pochodzi z kolumny <b>Kod</b> (nazwa lokalu), a kolumna <b>Nazwa</b> trafia do pola „Firma”.</p>' : ''}
    ${p.areas?.length ? `<div class="hint mt"><b>Regiony z pliku</b> – trafią do pola „Region” i na mapę:<div class="imp-areas">${p.areas.map((a) => `<span>${areaTag(a.name)} <b>${a.count}</b>${a.owner ? ` → ${esc(a.owner)}` : ''}</span>`).join('')}</div>
      <label class="chk wrap-chk"><input type="checkbox" name="byArea" checked> <span>opiekunem zostaje konto, które prowadzi region${p.areas.some((a) => a.owner) ? '' : ' <span class="m">(żaden region nie ma jeszcze konta – kontrahenci trafią do opiekuna wybranego wcześniej, a konta przydzielisz później w Administracja → Regiony)</span>'}</span></label></div>` : ''}
    ${p.extra?.length ? `<div class="mt"><b>Pozostałe kolumny z pliku</b> <span class="m small">– zaznaczone zapiszę jako pola na karcie klienta</span><div class="imp-areas">${p.extra.map((x) => `<label class="chk"><input type="checkbox" data-xcol="${esc(x.label)}" ${x.attr ? 'checked' : ''}> ${esc(x.label)} <small class="m">(${x.count})</small></label>`).join('')}</div></div>` : ''}
    ${(p.owners.length || p.boks.length) && (S.cfg.features.changeOwner || S.me.role === 'bok') ? `<h3>Osoby z pliku → konta w CRM</h3>
      <p class="m small">Sprawdź, czy wpisy z pliku są dopasowane do właściwych osób. Niedopasowane wybierz ręcznie.</p>
      <div class="imp-people">
        ${S.cfg.features.changeOwner ? p.owners.map((o) => `<label class="imp-p"><span><span class="pill grey">Opiekun</span> <b>${esc(o.value)}</b> <small class="m">(${o.count})</small></span><select data-pmap="owner" data-v="${esc(o.value)}" class="${o.userId ? '' : 'need'}">${userOpts(o.userId, () => true, '— nie przypisuj —')}</select></label>`).join('') : ''}
        ${p.boks.map((o) => `<label class="imp-p"><span><span class="pill orange">Opiekun BOK</span> <b>${esc(o.value)}</b> <small class="m">(${o.count})</small></span><select data-pmap="bok" data-v="${esc(o.value)}" class="${o.userId ? '' : 'need'}">${userOpts(o.userId, () => true, '— nie przypisuj —')}</select></label>`).join('')}
      </div>
      <label class="chk"><input type="checkbox" name="peopleExisting" checked> ustaw opiekuna i opiekuna BOK z pliku także u klientów, których uzupełniasz (istniejących)</label>` : ''}
    ${flagged.length ? `<h3>Podobne nazwy – zdecyduj dla każdego</h3>
      <div class="btn-row"><button type="button" class="btn sm pri" data-all-dec="update">① Identyczne nazwy (≥ 95%): uzupełnij istniejącego</button><button type="button" class="btn sm" data-all-dec="addrest">② Pozostałe niewybrane: dodaj jako nowych</button><button type="button" class="btn sm" data-all-dec="skip">Wszystkie: pomiń</button></div>
      <p class="m small">Np. „AKU” i „AKU TCZEW” to podobne nazwy, ale różni klienci – dlatego uzupełniane są tylko nazwy niemal identyczne. Resztę możesz dodać przyciskiem ② albo wybrać pojedynczo.</p>
      <div class="imp-list">${shown.map(rowHtml).join('')}</div>${flagged.length > shown.length ? `<p class="m small">…oraz ${flagged.length - shown.length} klientów rozpoznanych na pewno (zostaną uzupełnieni).</p>` : ''}` : '<div class="hint">✅ Nie znaleziono podobnych nazw – wszyscy zostaną dodani jako nowi.</div>'}
    ${p.regions ? `<div class="hint mt"><label class="chk"><input type="checkbox" name="byRegion" checked> <b>🗺 Przypisz opiekuna według regionu</b> (gdy w pliku nie ma kolumny „Opiekun”)</label>
      <div class="m small">${Object.entries(p.regions.by).map(([n, c]) => `→ <b>${esc(n)}</b>: ${c}`).join(' · ')}${p.regions.unknown ? ` · <span class="red-hint">nie ustalono regionu: ${p.regions.unknown}</span> (dostaną opiekuna wybranego wyżej – później użyj „🗺 Wg regionu”)` : ''}</div></div>` : ''}
    ${(S.cfg.categories || []).length ? `<label class="field mt"><span>🏷 Kategoria asortymentu dla importowanych${p.columns?.includes('category') ? ' (gdy w pliku kolumna „Kategoria” jest pusta)' : ''}</span><select name="category"><option value="">— bez kategorii —</option>${S.cfg.categories.map((c) => `<option value="${esc(c.key)}" ${S.view && filtersFor(S.view).cat === c.key ? 'selected' : ''}>${esc((c.icon ? c.icon + ' ' : '') + c.name)}</option>`).join('')}</select></label>` : ''}
    ${hasAddr ? `<label class="chk mt"><input type="checkbox" name="overwriteAddr" checked> przy „Uzupełnij” <b>zastąp dane adresowe danymi z pliku</b> – ulica, kod pocztowy, miejscowość, ${p.columns?.includes('voivodeship') ? 'województwo / land, ' : ''}kraj (pozostałe pola: tylko puste)</label>` : ''}
    <label class="chk mt"><input type="checkbox" name="overwrite"> przy „Uzupełnij” nadpisuj <b>wszystkie</b> dane, które już są wpisane (domyślnie uzupełniane są tylko puste pola)</label>`, {
    xwide: true, submit: 'Importuj',
    onSubmit: async (fd) => {
      // tryb „tylko aktualizuj”: wszystko, co nie jest „Uzupełnij”, zostaje pominięte
      if (fd.get('onlyUpdate')) Object.keys(decisions).forEach((k) => { if (!String(decisions[k]).startsWith('update:')) decisions[k] = 'skip'; });
      const missing = Object.entries(decisions).filter(([, v]) => !v);
      if (missing.length) {
        m.form.querySelectorAll('select.need').forEach((x) => x.classList.add('err'));
        throw new Error(`Wybierz, co zrobić z ${missing.length} podobnymi klientami (pomiń / dodaj / uzupełnij).`);
      }
      const ownerMap = {}; const bokMap = {};
      m.form.querySelectorAll('[data-pmap]').forEach((x) => { if (x.value) (x.dataset.pmap === 'owner' ? ownerMap : bokMap)[x.dataset.v] = Number(x.value); });
      const r = await api('/api/import/commit', { method: 'POST', body: { token: p.token, decisions, overwrite: !!fd.get('overwrite'), overwriteAddr: !!fd.get('overwriteAddr'), ownerMap, bokMap, peopleExisting: !!fd.get('peopleExisting'), byRegion: !!fd.get('byRegion'), byArea: !p.areas || !!fd.get('byArea'), extra: [...m.form.querySelectorAll('[data-xcol]:checked')].map((x) => x.dataset.xcol), category: fd.get('category') || '', ...opts } });
      S.detail.clear(); await loadConfig(); await loadClients(true); renderView();
      setTimeout(() => modal('Import zakończony', `<p class="muted">Dodani: <b>${r.added}</b><br>Uzupełnieni: <b>${r.updated}</b><br>Pominięci: <b>${r.skipped}</b>${r.tasks ? `<br>Zadania: <b>${r.tasks}</b>` : ''}${r.reminders ? `<br>Przypomnienia: <b>${r.reminders}</b>` : ''}</p>`, { cancel: 'OK' }), 30);
    },
  });
  m.form.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-dec]'); if (!sel) return;
    decisions[sel.dataset.dec] = sel.value; sel.classList.toggle('need', !sel.value); sel.classList.remove('err');
  });
  m.form.querySelectorAll('[data-all-dec]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.allDec === 'skip') sure.forEach((r) => { decisions[r.i] = 'skip'; }); m.form.querySelectorAll('[data-dec]').forEach((x) => {
    let v = b.dataset.allDec;
    if (v === 'update') { if (Number(x.dataset.best) < 95) return; const opt = [...x.options].find((o) => o.value.startsWith('update:')); if (!opt) return; v = opt.value; }
    if (v === 'addrest') { if (x.value) return; v = 'add'; }
    x.value = v; decisions[x.dataset.dec] = v; x.classList.remove('need', 'err');
  }); }));
  m.form.addEventListener('change', (e) => {
    if (!e.target.matches('[data-only-upd]')) return;
    const on = e.target.checked;
    // w trybie aktualizacji „Dodaj jako nowego” znika z wyboru, a niewybrane nie są błędem
    m.form.querySelectorAll('[data-dec]').forEach((x) => { const add = x.querySelector('option[value=add]'); if (add) add.hidden = on; if (on && x.value === 'add') { x.value = ''; decisions[x.dataset.dec] = ''; } x.classList.toggle('need', !on && !x.value); x.classList.remove('err'); });
    m.form.querySelectorAll('[data-all-dec="addrest"]').forEach((b) => { b.hidden = on; });
  });
  m.form.addEventListener('change', (e) => { if (e.target.matches('[data-pmap]')) e.target.classList.toggle('need', !e.target.value); });
}
async function securityDialog() {
  const d = await api('/api/security');
  const m = modal('Bezpieczeństwo konta', `
    <h3>🔐 Weryfikacja dwuetapowa (2FA)</h3>
    ${d.totpEnabled ? '<p class="muted">✅ <b>Włączona.</b> Przy logowaniu CRM prosi o kod z aplikacji w telefonie.</p><button type="button" class="btn sm danger" data-2fa-off>Wyłącz 2FA</button>'
      : '<p class="muted">Zalecane. Oprócz hasła CRM poprosi o 6-cyfrowy kod z aplikacji <b>Google Authenticator</b> lub <b>Microsoft Authenticator</b>.</p><button type="button" class="btn pri sm" data-2fa-on>Włącz 2FA</button>'}
    <h3>💻 Zalogowane urządzenia</h3>
    ${d.sessions.map((x) => `<div class="adm-row"><span class="grow"><b>${esc(x.device)}</b>${x.current ? ' <span class="pill green">to urządzenie</span>' : ''}<br><small class="m">IP ${esc(x.ip || '–')} · ostatnio ${fmtDT(x.lastSeen || x.createdAt)}</small></span>
      ${x.current ? '' : `<button type="button" class="btn sm danger" data-revoke="${esc(x.id)}">Wyloguj</button>`}</div>`).join('')}
    ${d.sessions.length > 1 ? '<button type="button" class="btn sm danger" data-revoke-others>Wyloguj wszystkie inne urządzenia</button>' : ''}
    <h3>📋 Ostatnie logowania</h3>
    <div class="log-list">${d.events.map((e) => `<div class="log-row ${e.ok ? '' : 'bad'}"><span>${e.ok ? '✅' : '❌'}</span><span class="grow">${fmtDT(e.at)} · ${esc(e.device)} · IP ${esc(e.ip)}${e.reason ? ` · <b>${esc(e.reason)}</b>` : ''}</span></div>`).join('') || '<p class="m pad">Brak wpisów.</p>'}</div>`, { cancel: 'Zamknij', wide: true });
  const f = m.form;
  f.querySelector('[data-2fa-on]')?.addEventListener('click', enable2fa);
  f.querySelector('[data-2fa-off]')?.addEventListener('click', () => modal('Wyłącz 2FA', '<label class="field"><span>Potwierdź hasłem</span><input type="password" name="password" required></label>', {
    submit: 'Wyłącz', danger: true, onSubmit: async (fd) => { await api('/api/security/totp/disable', { method: 'POST', body: { password: fd.get('password') } }); toast('Wyłączono 2FA'); },
  }));
  f.querySelectorAll('[data-revoke]').forEach((b) => b.addEventListener('click', async () => { await api('/api/security/sessions/revoke', { method: 'POST', body: { id: b.dataset.revoke } }); toast('Wylogowano urządzenie'); securityDialog(); }));
  f.querySelector('[data-revoke-others]')?.addEventListener('click', async () => { await api('/api/security/sessions/revoke', { method: 'POST', body: { others: true } }); toast('Wylogowano pozostałe urządzenia'); securityDialog(); });
}
async function enable2fa() {
  const t = await api('/api/security/totp/setup', { method: 'POST' });
  modal('Włącz weryfikację dwuetapową', `
    <ol class="muted"><li>Zainstaluj w telefonie <b>Google Authenticator</b> lub <b>Microsoft Authenticator</b>.</li><li>W aplikacji: <b>+</b> → <b>Zeskanuj kod QR</b>.</li><li>Wpisz 6-cyfrowy kod z aplikacji.</li></ol>
    <div class="qr"><img src="${t.qr}" alt="Kod QR" width="200" height="200"></div>
    <p class="muted center">Albo wpisz klucz ręcznie: <code class="secret">${esc(t.secret)}</code>${/Android|iPhone|iPad/.test(navigator.userAgent) ? `<br><a href="${esc(t.uri)}">dodaj do aplikacji</a>` : ''}</p>
    <label class="field"><span>Kod z aplikacji</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label>`, {
    submit: 'Włącz 2FA',
    onSubmit: async (fd) => { await api('/api/security/totp/enable', { method: 'POST', body: { code: fd.get('code') } }); toast('Weryfikacja dwuetapowa włączona ✅'); securityDialog(); return true; },
  });
}

/* ================= Start ================= */
boot().catch((e) => {
  $app.innerHTML = `<div class="auth-wrap"><div class="auth-card glass"><h1>Błąd</h1><p>${esc(e.message)}</p><button class="btn pri" id="reload-btn">Odśwież</button></div></div>`;
  document.getElementById('reload-btn').addEventListener('click', () => location.reload());
});

/* ---------- Administracja → Użytkownicy: co widzi Panel centralny (kierownictwo) ---------- */
const HUBPRIV = [
  ['general', 'Ogólnie', 'terminy spotkań (bez nazwy klienta i notatek), nieobecności, trasy (z nazwami klientów), liczba otwartych reklamacji, klienci tylko jako punkty na mapie i liczby na handlowca (bez nazw). Bez notatek, ofert, raportów.'],
  ['medium', 'Średnio', 'jak wyżej, a do tego lista i mapa klientów (nazwa, miasto, opiekun, etap, status, data ostatniego kontaktu) i nazwa klienta przy spotkaniach. Reklamacje bez opisów. Dalej bez notatek, telefonów i ofert.'],
  ['full', 'Wszystko', 'pełny wgląd: klienci, notatki, oferty, raporty z rozbiciem na osoby, opisy reklamacji.'],
];
async function hubPrivBox() {
  const box = document.getElementById('hub-priv'); if (!box) return;
  let p; try { p = await api('/api/hub-privacy'); } catch { return; }
  if (!p.enabled) return;
  box.innerHTML = `<div class="card glass pad hubpriv"><div class="sec-h"><h3>🔗 Co widzi Panel centralny (kierownictwo)</h3></div>
    <p class="m small" style="margin-top:0">Decyduje administrator tego CRM-u. Panel nigdy nie widzi rozmów handlowców na czacie – tylko swoje własne rozmowy.</p>
    ${HUBPRIV.map(([k, n, d]) => `<label class="chk wrap-chk"><input type="radio" name="hubpriv" value="${k}" ${p.level === k ? 'checked' : ''}> <span><b>${n}</b>${k === 'general' ? ' (zalecane)' : ''} – ${d}</span></label>`).join('')}</div>`;
  box.querySelectorAll('input[name=hubpriv]').forEach((i) => i.addEventListener('change', async () => {
    try { await api('/api/hub-privacy', { method: 'PUT', body: { level: i.value } }); toast('Zapisano – panel zobaczy zmianę w ciągu 2 minut'); } catch (er) { toast(er.message, true); }
  }));
}
new MutationObserver(() => { const b = document.getElementById('hub-priv'); if (b && !b.dataset.done) { b.dataset.done = 1; hubPrivBox(); } }).observe(document.body, { childList: true, subtree: true });

/* ======================= Wideorozmowy (Jitsi na własnym serwerze) ======================= */
const VID = { on: false, ringing: null };
const V_RE = /\[\[wideo:([a-z0-9-]{10,64})\]\]/;
const vRoom = (s) => V_RE.exec(String(s || ''))?.[1] || '';
const vText = (s) => (vRoom(s) ? '📹 Wideorozmowa' : s);
/** po zalogowaniu (wywołuje start aplikacji) */
const vInit = () => api('/api/video/config').then((c) => { VID.on = !!c.enabled; if (VID.on) renderView(); }).catch(() => {});
/** Okno rozmowy wewnątrz CRM-u: duże / pomniejszone w rogu / pełny ekran; rozmowa trwa przy przechodzeniu między sekcjami */
const vRoomOfUrl = (u) => { try { return new URL(u).pathname.replace(/^\//, '').toLowerCase(); } catch { return ''; } };
function vDock(url) {
  let el = document.querySelector('.vdock');
  if (el && !confirm('Trwa inna wideorozmowa. Zakończyć ją i przejść do nowej?')) return;
  el?.remove();
  el = document.createElement('div'); el.className = 'vdock';
  el.innerHTML = `<div class="vdock-bar"><b>📹 Wideorozmowa</b><span class="vdock-sp"></span>
    <button type="button" data-vd="min" title="Pomniejsz / powiększ">▁</button><button type="button" data-vd="full" title="Pełny ekran">⛶</button>
    <button type="button" data-vd="tab" title="Otwórz w nowej karcie">↗</button><button type="button" data-vd="end" class="vdock-end" title="Zakończ rozmowę">Zakończ</button></div>
    <iframe allow="camera; microphone; display-capture; fullscreen; autoplay; clipboard-write; screen-wake-lock" allowfullscreen></iframe>`;
  el.querySelector('iframe').src = url;
  document.body.appendChild(el);
  el.querySelector('.vdock-bar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-vd]');
    if (!b) { if (el.classList.contains('min')) el.classList.remove('min'); return; }
    const a = b.dataset.vd;
    if (a === 'min') el.classList.toggle('min');
    else if (a === 'full') { el.classList.remove('min'); (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.())?.catch?.(() => {}); }
    else if (a === 'tab') { window.open(url, '_blank'); el.remove(); }
    else if (a === 'end') { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); el.remove(); const rm = vRoomOfUrl(url); if (rm) api(`/api/video/ring/${rm}/cancel`, { method: 'POST' }).catch(() => {}); }
  });
}
/** Dołącza do pokoju: okno rozmowy w CRM-ie */
async function vJoin(room) {
  api(`/api/video/ring/${room}/answer`, { method: 'POST' }).catch(() => {});
  try {
    const r = await api('/api/video/join', { method: 'POST', body: { room } });
    vDock(r.url);
  } catch (e) { toast(e.message, true); }
}
function vCard(m, mine) {
  const room = vRoom(m.body);
  const who = mine ? 'Zaprosiłeś(-aś) do wideorozmowy' : `${esc(m.fromName || userName(m.from))} zaprasza do wideorozmowy`;
  return `<div class="vinv"><b>📹 Wideorozmowa</b><small>${who} · ${hm(m.at)}</small><button type="button" class="btn sm pri" data-vjoin="${room}">Dołącz</button></div>`;
}
async function vStartCall(w) {
  if (!w) return;
  try {
    const { room } = await api('/api/video/room', { method: 'POST' });
    const m = await api(w.group ? `/api/chat/groups/${w.group}/messages` : `/api/chat/${w.user}`, { method: 'POST', body: { body: `📹 Zaproszenie na wideorozmowę [[wideo:${room}]]`, ...(w.as ? { as: w.as } : {}) } });
    if (JSON.stringify(C.with) === JSON.stringify(w) && !C.messages.some((x) => x.id === m.id)) { C.messages.push(m); renderChatPane(true); }
    const r = await api('/api/video/join', { method: 'POST', body: { room } });
    vDock(r.url);
  } catch (e) { toast(e.message, true); }
}
/** Rozmowa grupowa „na szybko”: wybierasz osoby i dzwonisz – grupa się nie zapisuje (każdy dostaje zaproszenie w swojej rozmowie) */
function vGroupCallDialog() {
  const ppl = S.cfg.users.filter((u) => u.id !== S.me.id && !u.blocked).sort((a, b) => String(a.name).localeCompare(String(b.name), 'pl'));
  modal('📹 Rozmowa grupowa', `
    <p class="m" style="margin-top:0">Zaznacz osoby – zadzwonimy do wszystkich naraz. Grupa się nie zapisuje.</p>
    <label class="field"><span>Szukaj</span><input data-vgq placeholder="Imię lub nazwisko…" autocomplete="off"></label>
    <div class="field"><div class="chk-grid">${ppl.map((u) => `<label data-vgn="${esc(String(u.name).toLowerCase())}"><input type="checkbox" name="m" value="${u.id}"> ${esc(u.name)}</label>`).join('')}</div></div>`, {
    submit: '📹 Zadzwoń', cancel: 'Anuluj',
    onSubmit: async (fd) => {
      const ids = fd.getAll('m').map(Number);
      if (!ids.length) throw new Error('Zaznacz co najmniej jedną osobę');
      const { room } = await api('/api/video/room', { method: 'POST' });
      const names = ids.map((id) => userName(id)).join(', ');
      await Promise.all(ids.map((id) => api(`/api/chat/${id}`, { method: 'POST', body: { body: `📹 Rozmowa grupowa (${names}) [[wideo:${room}]]` } }).catch(() => null)));
      vJoin(room);
    },
  });
  $modal.querySelector('[data-vgq]')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    $modal.querySelectorAll('[data-vgn]').forEach((l) => { l.style.display = !q || l.dataset.vgn.includes(q) || l.querySelector('input').checked ? '' : 'none'; });
  });
}
/** Dzwonek połączenia: melodyjka w pętli + wibracje (Android), aż do odebrania / odrzucenia / rezygnacji dzwoniącego */
const VT = { ctx: null, timer: null };
function vToneStart() {
  vToneStop();
  try { VT.ctx = VT.ctx || new (window.AudioContext || window.webkitAudioContext)(); VT.ctx.resume?.(); } catch { VT.ctx = null; }
  const play = () => {
    const c = VT.ctx;
    if (!c || c.state !== 'running') { try { playChatSound(); } catch { /* brak dźwięku */ } }
    else {
      const t0 = c.currentTime + 0.02;
      [[659, 0], [784, 0.17], [1047, 0.34], [659, 0.75], [784, 0.92], [1047, 1.09]].forEach(([f, d]) => {
        const o = c.createOscillator(); const g = c.createGain(); o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + d); g.gain.linearRampToValueAtTime(0.35, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t0 + d + 0.33);
        o.connect(g).connect(c.destination); o.start(t0 + d); o.stop(t0 + d + 0.36);
      });
    }
    try { navigator.vibrate?.([700, 300, 700]); } catch { /* brak wibracji */ }
  };
  play(); VT.timer = setInterval(play, 2800);
}
function vToneStop() { clearInterval(VT.timer); VT.timer = null; try { navigator.vibrate?.(0); } catch { /* brak */ } }
/** Połączenie przychodzące: okno z dzwonkiem – dzwoni do 45 s */
function vRing(m) {
  const room = vRoom(m.body); if (!room || VID.ringing === room) return;
  VID.ringing = room;
  document.querySelector('.vring')?.remove();
  const el = document.createElement('div'); el.className = 'vring';
  el.innerHTML = `<div class="vring-c glass-strong"><div class="vring-av">${esc(initials(m.fromName || userName(m.from)))}</div><h3>${esc(m.fromName || userName(m.from))}</h3>
    <p>${m.groupName ? `dzwoni do grupy „${esc(m.groupName)}” – wideorozmowa 📹` : /Rozmowa grupowa \(/.test(m.body || '') ? `dzwoni – rozmowa grupowa 📹<br><small class="m">${esc((/Rozmowa grupowa \(([^)]*)\)/.exec(m.body) || [])[1] || '')}</small>` : 'dzwoni – wideorozmowa 📹'}</p>
    <div class="vring-b"><button class="btn danger" data-vr="no">Odrzuć</button><button class="btn pri" data-vr="yes">📹 Odbierz</button></div></div>`;
  document.body.appendChild(el);
  const end = () => { vToneStop(); clearInterval(poll); clearTimeout(limit); el.remove(); if (VID.ringing === room) VID.ringing = null; };
  vToneStart();
  const limit = setTimeout(end, Math.max(5000, 45000 - (Date.now() - (m.at || Date.now()))));
  // dzwoniący zrezygnował albo odebrano na innym urządzeniu – przestań dzwonić
  const poll = setInterval(() => { api(`/api/video/ring/${room}`).then((s) => { if (s.state !== 'ringing' && s.state !== 'none') end(); }).catch(() => {}); }, 3000);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-vr]'); if (!b) return;
    end();
    if (b.dataset.vr === 'yes') vJoin(room);
    else api(`/api/video/ring/${room}/decline`, { method: 'POST' }).catch(() => {});
  });
}
/** Wejście z powiadomienia (?video=pokój) – przycisk potrzebny, żeby przeglądarka pozwoliła otworzyć kartę */
function vAsk(room, w) {
  if (!/^[a-z0-9-]{10,64}$/.test(room)) return;
  if (w) openChatWith(w);
  modal('📹 Wideorozmowa', '<p>Dołączyć teraz do wideorozmowy?</p><p class="m">Rozmowa otworzy się w okienku w CRM-ie – możesz je pomniejszyć i dalej pracować.</p>', { submit: '📹 Dołącz', onSubmit: () => { vJoin(room); } });
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-vjoin]'); if (b) { e.preventDefault(); vJoin(b.dataset.vjoin); } });
