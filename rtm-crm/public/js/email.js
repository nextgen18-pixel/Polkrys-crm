'use strict';
/* E-mail do klienta z karty klienta: okno pisania, załączniki, skrzynka, historia (serwer: email.js).
   Kris (AI) może napisać treść – wysyła zawsze człowiek przyciskiem „Wyślij e-mail”. */
// przycisk jest zawsze: gdy klient nie ma adresu, wpisuje się go w oknie w polu „Do”
const emailBtn = (d) => `<button type="button" class="btn sm" data-email="${d.id}" title="Napisz e-mail do klienta">✉️ E-mail</button><button type="button" class="btn sm" data-email="${d.id}" data-email-voice title="Powiedz w skrócie, co ma być w e-mailu – asystent go napisze">🎤 E-mail głosem</button>`;
const EM = {};
const emSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const EM_LANG = [['', 'Język: automatycznie'], ['pl', 'Polski'], ['en', 'Angielski'], ['de', 'Niemiecki'], ['fr', 'Francuski'], ['it', 'Włoski'], ['es', 'Hiszpański'], ['cs', 'Czeski'], ['sk', 'Słowacki'], ['nl', 'Niderlandzki'], ['sv', 'Szwedzki'], ['da', 'Duński'], ['uk', 'Ukraiński'], ['lt', 'Litewski'], ['hu', 'Węgierski'], ['ro', 'Rumuński'], ['pt', 'Portugalski'], ['no', 'Norweski'], ['fi', 'Fiński'], ['lv', 'Łotewski'], ['et', 'Estoński'], ['sl', 'Słoweński'], ['hr', 'Chorwacki'], ['sr', 'Serbski'], ['bg', 'Bułgarski'], ['el', 'Grecki'], ['tr', 'Turecki']];
/** język podpowiadany w tłumaczu według kraju klienta */
const EM_CTRY = { DE: 'de', AT: 'de', CH: 'de', LI: 'de', FR: 'fr', LU: 'fr', IT: 'it', ES: 'es', CZ: 'cs', SK: 'sk', NL: 'nl', BE: 'nl', SE: 'sv', DK: 'da', UA: 'uk', LT: 'lt', HU: 'hu', RO: 'ro', PT: 'pt', NO: 'no', FI: 'fi', LV: 'lv', EE: 'et', SI: 'sl', HR: 'hr', RS: 'sr', BG: 'bg', GR: 'el', TR: 'tr', GB: 'en', IE: 'en', US: 'en', CA: 'en', AU: 'en' };

/** szybkie poprawki pod gotową treścią */
const EM_TWEAK = [['short', 'Krócej', 'Skróć obecną treść mniej więcej o połowę. Zostaw wszystkie konkrety: liczby, ceny, terminy, ustalenia i prośby.'], ['formal', 'Bardziej oficjalnie', 'Zmień ton obecnej treści na bardziej oficjalny, bez zmiany sensu i bez wydłużania.'], ['warm', 'Swobodniej', 'Zmień ton obecnej treści na swobodniejszy i cieplejszy, nadal profesjonalny, bez zmiany sensu.']];

/** pasek z przyciskami zawsze widoczny na dole, komunikaty tuż nad nimi */
const emBar = (form) => { form.classList.add('em-modal'); form.querySelector('.actions').prepend(form.querySelector('[data-err]')); };

/* ---------- skrzynka pocztowa ---------- */
async function emBoxDialog(back) {
  let st = await api('/api/email');
  const accForm = (k, a, title, help) => `<section class="em-acc" data-acc="${k}"><h3>${title}</h3><p class="muted small">${help}</p>
    ${a ? `<p>✅ Połączona: <b>${esc(a.email)}</b></p>` : ''}
    <div class="grid2"><label class="field"><span>Adres e-mail</span><input type="email" name="${k}-email" value="${esc(a?.email || '')}" autocomplete="off" placeholder="np. imie@firma.pl"></label>
    <label class="field"><span>Hasło do skrzynki</span><input type="password" name="${k}-password" autocomplete="new-password" placeholder="${a ? 'bez zmian' : ''}"></label>
    <label class="field"><span>Nazwa nadawcy</span><input type="text" name="${k}-name" value="${esc(a?.name || (k === 'mine' ? S.me.name : ''))}"></label>
    <label class="field"><span>Login, jeśli inny niż adres</span><input type="text" name="${k}-login" value="${esc(a && a.login !== a.email ? a.login : '')}" autocomplete="off"></label></div>
    <div class="btn-row"><button type="button" class="btn pri" data-em-save="${k}">${a ? 'Sprawdź i zapisz' : 'Połącz skrzynkę'}</button>${a ? `<button type="button" class="btn danger" data-em-del="${k}">Odłącz</button>` : ''}</div></section>`;
  const html = () => `${st.admin ? `<section><h3>Serwer poczty firmy (SMTP)</h3><p class="muted small">Ustawia administrator, raz dla wszystkich. Adres podaje firma, u której jest poczta (hosting).</p>
      <div class="em-srv"><label class="field"><span>Serwer</span><input type="text" name="host" value="${esc(st.server?.host || '')}" placeholder="np. smtp.twojafirma.pl" autocapitalize="off"></label>
      <label class="field"><span>Port</span><select name="port">${[[465, '465 (SSL)'], [587, '587 (STARTTLS)']].map(([v, t]) => `<option value="${v}" ${Number(st.server?.port || 465) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <button type="button" class="btn" data-em-srv>Zapisz serwer</button></div></section>` : !st.server ? '<div class="hint">Administrator musi najpierw ustawić serwer poczty firmy.</div>' : ''}
    ${st.server ? `${accForm('mine', st.mine, 'Moja skrzynka', 'E-maile do klientów wychodzą z tego adresu, a odpowiedzi przychodzą na niego jak zwykle. Hasło jest sprawdzane i zapisywane w CRM-ie w postaci zaszyfrowanej, nikt go nie zobaczy.')}
    ${st.admin ? accForm('shared', st.shared, 'Skrzynka wspólna (niepotrzebna, gdy każdy ma swoją)', 'Mogą z niej pisać wszyscy, np. biuro@firma.pl. Odpowiedzi trafiają do skrzynki osoby, która wysłała, jeśli ją podłączyła.') : ''}` : ''}
    <section><h3>Mój podpis</h3><label class="field"><span>Dodawany na końcu każdego e-maila</span><textarea name="signature" rows="5" maxlength="2000" placeholder="Imię i nazwisko&#10;stanowisko, telefon&#10;firma, adres">${esc(st.signature)}</textarea></label><button type="button" class="btn" data-em-sig>Zapisz podpis</button></section>`;
  const { form } = modal('Poczta e-mail', `<div data-em-box>${html()}</div>`, { wide: true, cancel: back ? '' : 'Zamknij' });
  if (back) form.querySelector('.actions').innerHTML = '<button type="button" class="btn pri" data-em-back>← Wróć do e-maila</button>';
  emBar(form); form.classList.add('em-boxm');
  const host = form.querySelector('[data-em-box]'); const v = (n) => form.elements[n]?.value || ''; const err = (t) => { form.querySelector('[data-err]').textContent = t || ''; };
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });
  form.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return; const run = async (fn, ok) => { b.disabled = true; err(''); try { const sig = v('signature'); st = await fn(); if (!('sig' in b.dataset)) st = { ...st, signature: sig }; host.innerHTML = html(); toast(ok); } catch (x) { err(x.message); } finally { b.disabled = false; } };
    if (b.matches('[data-em-back]')) return emCompose(back).catch((x) => toast(x.message, true));
    if (b.matches('[data-em-srv]')) return run(() => api('/api/email/server', { method: 'PUT', body: { host: v('host'), port: Number(v('port')) } }), 'Zapisano serwer poczty ✓');
    if (b.matches('[data-em-sig]')) return run(() => api('/api/email/signature', { method: 'PUT', body: { text: v('signature') } }), 'Zapisano podpis ✓');
    const k = b.dataset.emSave; if (k) return run(() => api('/api/email/account', { method: 'POST', body: { shared: k === 'shared', email: v(`${k}-email`), password: v(`${k}-password`), name: v(`${k}-name`), login: v(`${k}-login`) } }), 'Skrzynka połączona ✓');
    const x = b.dataset.emDel; if (x) return run(() => api('/api/email/account/remove', { method: 'POST', body: { shared: x === 'shared' } }), 'Odłączono skrzynkę');
  });
}

/* ---------- okno pisania ---------- */
async function emCompose(cid, voice) {
  const [d, kr] = await Promise.all([api(`/api/clients/${cid}/emails`), api('/api/kris/status').catch(() => null)]);
  const dr = d.draft || {}; const box = d.box || {}; const kris = !!kr?.enabled; const kn = esc(kr?.name || 'Kris');
  const st = { files: (dr.files || []).slice(), att: new Set(dr.attachments || []), off: new Set(dr.offers || []), prop: dr.prop || null, undo: null, nonce: crypto.randomUUID(), sent: false, warned: '' };
  const from = [box.mine && ['mine', box.mine.email], box.shared && ['shared', box.shared.email]].filter(Boolean);
  const pick = (list, kind, set, row) => list.map((f) => `<label class="em-f"><input type="checkbox" data-em-pick="${kind}" value="${f.id}" ${set.has(f.id) ? 'checked' : ''}><span>${row(f)}</span></label>`).join('');
  const stTxt = { sent: '', error: '⚠ Nie wysłano', unknown: '⚠ Nie wiadomo, czy wysłano', sending: '… w trakcie wysyłania' };
  const hist = d.messages.map((m) => `<details class="em-m"><summary><b>${esc(m.subject)}</b><small>${fmtDT(m.at)} · ${esc(m.by)} → ${esc(m.to)}${m.files.length ? ` · 📎 ${m.files.length}` : ''}${stTxt[m.status] ? ` · <span class="em-bad">${stTxt[m.status]}</span>` : ''}</small></summary>${m.error ? `<p class="em-bad small">${esc(m.error)}</p>` : ''}<div class="em-t">${esc(m.body)}</div>${m.files.length ? `<p class="small">📎 ${m.files.map((f) => (f.id ? `<a href="/api/email/files/${f.id}">${esc(f.name)}</a>` : esc(f.name))).join(', ')}</p>` : ''}<button type="button" class="btn sm" data-em-again="${m.id}">Użyj tej treści</button></details>`).join('');
  const { form, close } = modal(`E-mail · ${d.client.name || 'klient'}`, `<div class="em">
    <div class="em-l">
      ${from.length ? `<label class="field"><span>Od</span>${from.length > 1 ? `<select name="from">${from.map(([k, m]) => `<option value="${k}" ${dr.from === k ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>` : `<b class="em-from">${esc(from[0][1])}</b>`}</label>`
        : `<div class="hint em-nobox"><span>${box.server ? 'Aby wysyłać, podłącz swoją skrzynkę pocztową. Treść możesz już napisać, zapisze się jako szkic.' : box.admin ? 'Aby wysyłać, ustaw serwer poczty firmy i podłącz skrzynkę.' : 'Administrator musi najpierw ustawić serwer poczty firmy. Treść możesz już napisać, zapisze się jako szkic.'}</span>${box.server || box.admin ? '<button type="button" class="btn sm pri" data-em-box-open>Podłącz skrzynkę</button>' : ''}</div>`}
      <label class="field"><span>Do</span><input type="text" name="to" value="${esc((dr.to?.length ? dr.to : d.people.slice(0, 1).map((x) => x.email)).join(', '))}" inputmode="email" autocapitalize="off" autocomplete="off" placeholder="adres e-mail odbiorcy">${d.people.length ? '' : '<small class="muted">Ten klient nie ma w CRM-ie adresu e-mail. Wpisz go tutaj.</small>'}</label>
      ${d.people.length > 1 ? `<div class="em-ppl">${d.people.map((p) => `<button type="button" class="btn sm ghost" data-em-to="${esc(p.email)}" title="${esc(p.email)}">+ ${esc(p.name)}</button>`).join('')}</div>` : ''}
      <label class="field"><span>Do wiadomości (DW)</span><input type="text" name="cc" value="${esc((dr.cc || []).join(', '))}" inputmode="email" autocapitalize="off" autocomplete="off"></label>
      <label class="field"><span>Temat</span><input type="text" name="subject" maxlength="300" value="${esc(dr.subject || '')}"></label>
      ${kris ? `<div class="em-ai"><div class="em-vs" data-em-vs><button type="button" class="btn pri" data-em-rec>🎤 Powiedz, co ma być w e-mailu</button><small class="muted">Mów w skrócie i po swojemu, po polsku. ${kn} ułoży z tego gotowy e-mail.</small></div><div class="em-vr" data-em-vr hidden></div>
        <label class="field"><span>Albo napisz w skrócie</span><textarea name="ask" rows="2" maxlength="8000" placeholder="np. zapytaj, czy próbki pudełek dotarły, i zaproponuj spotkanie w przyszłym tygodniu"></textarea></label>
        <div class="em-aib"><button type="button" class="btn sm" data-em-ai="fill">Napisz w treści</button><button type="button" class="btn sm" data-em-ai="show">Pokaż propozycję</button><button type="button" class="btn sm" data-em-ai="fix">Popraw mój tekst</button><select name="lang" aria-label="Język e-maila">${EM_LANG.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
        <div data-em-prop aria-live="polite"></div></div>` : ''}
      <label class="field"><span>Treść</span><textarea name="body" rows="13" maxlength="50000">${esc(dr.body || '')}</textarea></label>
      ${kris ? `<div class="em-tr"><div class="em-aib"><select name="trlang" aria-label="Język tłumaczenia"><option value="">Przetłumacz na…</option>${EM_LANG.slice(1).map(([k, t]) => `<option value="${k}" ${k === EM_CTRY[String(d.client.country).toUpperCase()] ? 'selected' : ''}>${t}</option>`).join('')}</select><button type="button" class="btn sm" data-em-tr>Przetłumacz i sprawdź</button></div><div data-em-trout aria-live="polite"></div></div>` : ''}
      <div class="em-sig muted small">${box.signature ? `Podpis dodany automatycznie:<br>${esc(box.signature).replace(/\n/g, '<br>')}` : 'Nie masz jeszcze podpisu.'} <button type="button" class="lnk" data-em-box-open>${box.signature ? 'Zmień' : 'Dodaj podpis'}</button></div>
      <label class="chk em-copy"><input type="checkbox" name="copy" checked> Wyślij kopię do mojej skrzynki</label>
    </div>
    <div class="em-r">
      <h3>Załączniki <small class="muted" data-em-sum></small></h3>
      <div data-em-files></div>
      <label class="btn sm upload">📎 Dodaj z komputera<input type="file" multiple data-em-up></label>
      ${d.offers.length ? `<details ${st.off.size ? 'open' : ''}><summary>Oferty klienta (${d.offers.length})</summary>${pick(d.offers, 'off', st.off, (o) => `${esc(o.number)} <small>${esc(o.title || '')} · ${fmtDate(o.at)} · PDF</small>${o.issues?.length ? `<small class="em-bad">⚠ ${esc(o.issues.join(' '))}</small>` : ''}`)}</details>` : ''}
      ${d.files.length ? `<details ${st.att.size ? 'open' : ''}><summary>Pliki klienta (${d.files.length})</summary><div class="em-fl">${pick(d.files, 'att', st.att, (f) => `${esc(f.name)} <small>${emSize(f.size)}</small>`)}</div></details>` : ''}
      <h3>Wysłane do klienta</h3>${hist || '<p class="muted small">Z CRM-u nie wysłano jeszcze żadnego e-maila.</p>'}
      <p class="muted small">Odpowiedzi klienta przychodzą do Twojej skrzynki pocztowej, nie do CRM-u.</p>
    </div></div>`, { xwide: true, cancel: 'Zamknij', submit: 'Wyślij e-mail', onSubmit: from.length ? send : undefined });
  emBar(form); const E = form.elements; const q = (s) => form.querySelector(s); const err = (t) => { q('[data-err]').textContent = t || ''; };
  const list = (s) => String(s).split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  const data = () => ({ to: list(E.to.value), cc: list(E.cc.value), subject: E.subject.value, body: E.body.value, files: st.files.map((f) => f.id), attachments: [...st.att], offers: [...st.off], from: E.from?.value || from[0]?.[0] || 'mine' });
  /* szkic zapisuje się sam: po chwili przerwy w pisaniu i przy zamknięciu okna */
  const key = `em${cid}`; const base = JSON.stringify(data()); let last = base;
  const persist = () => { if (st.sent) return; const x = data(); const j = JSON.stringify(x); if (j === last) return; last = j; const el = q('[data-em-st]'); api(`/api/clients/${cid}/email-draft`, { method: 'PUT', body: x }).then(() => { if (el) el.textContent = 'Szkic zapisany'; }).catch((e) => { last = ''; if (el) el.textContent = 'Szkic niezapisany'; console.warn(e); }); };
  const touch = () => { st.warned = ''; const el = q('[data-em-st]'); if (el && el.textContent) el.textContent = ''; save(key, persist, 1200); };
  q('.actions .error').insertAdjacentHTML('afterend', '<span class="em-st muted small" data-em-st></span>');
  if (d.draft) q('[data-em-st]').textContent = dr.kris ? 'Szkic przygotowany przez asystenta – sprawdź przed wysłaniem' : `Szkic z ${fmtDT(dr.at)}`;
  const files = () => {
    q('[data-em-files]').innerHTML = st.files.map((f) => `<div class="em-f"><span>📎 ${esc(f.name)} <small>${emSize(f.size)}</small></span><button type="button" class="icon-btn" data-em-rm="${f.id}" aria-label="Usuń załącznik ${esc(f.name)}">✕</button></div>`).join('');
    const n = st.files.length + st.att.size + st.off.size; const sum = st.files.reduce((a, f) => a + f.size, 0) + d.files.filter((f) => st.att.has(f.id)).reduce((a, f) => a + f.size, 0);
    q('[data-em-sum]').textContent = n ? `${n} · ${emSize(sum)}${st.off.size ? ' + oferty' : ''} z ${box.maxMb || 20} MB` : ''; q('[data-em-sum]').classList.toggle('em-bad', sum > (box.maxMb || 20) * 1048576);
  };
  const pol = (p) => (p.pl ? `<details class="em-pl"><summary>Co to znaczy po polsku</summary><div class="em-t">${esc(p.pl)}</div></details>` : '');
  const prop = () => { const h = q('[data-em-prop]'); if (!h) return; const p = st.prop; h.innerHTML = p ? `<div class="em-prop"><b>${esc(p.subject)}</b><div class="em-t">${esc(p.body)}</div>${p.warn ? `<p class="small em-bad">Sprawdź: ${esc(p.warn)}</p>` : ''}${pol(p)}<div class="btn-row"><button type="button" class="btn sm pri" data-em-use>Wstaw do e-maila</button><button type="button" class="btn sm" data-em-cp>Kopiuj</button><button type="button" class="btn sm ghost" data-em-drop>Odrzuć</button></div></div>`
    : st.undo ? `<div class="em-done small"><p>${st.undo.warn ? `<span class="em-bad">Sprawdź: ${esc(st.undo.warn)}</span> ` : 'Treść wstawiona. Przeczytaj ją przed wysłaniem. '}<button type="button" class="lnk" data-em-undo>Cofnij</button></p>${pol(st.undo)}${st.undo.ai ? `<div class="em-aib">${EM_TWEAK.map(([k, t]) => `<button type="button" class="btn sm" data-em-tw="${k}">${t}</button>`).join('')}<button type="button" class="btn sm" data-em-rec="fix">🎤 Powiedz, co zmienić</button><button type="button" class="btn sm" data-em-cpb>Kopiuj</button></div>` : ''}</div>` : ''; };
  const use = (p) => { st.undo = { subject: E.subject.value, body: E.body.value, warn: p.warn, pl: p.pl, ai: true, was: st.aiText }; st.aiText = p.ai ?? p.body; if (p.subject && (!E.subject.value.trim() || !E.body.value.trim())) E.subject.value = p.subject; E.body.value = p.body; st.prop = null; prop(); touch(); };
  /* tłumacz: AI tłumaczy, a potem osobno porównuje tłumaczenie z oryginałem; do e-maila trafia dopiero po „Wstaw” */
  const T = { p: null, src: null, put: null, lang: '', busy: '' }; const lname = (k) => (EM_LANG.find((x) => x[0] === k)?.[1] || '').toLowerCase();
  const trShow = () => {
    const h = q('[data-em-trout]'); const p = T.p; if (!h) return; form.querySelectorAll('[data-em-tr],[data-em-chk],[data-em-tput]').forEach((x) => { x.disabled = !!T.busy; });
    const chk = !p ? '' : T.busy ? '' : !p.checked ? '<p class="small em-bad">Tłumaczenie nie zostało sprawdzone.</p>' : p.fixes.length ? `<p class="small"><b>Sprawdzone z oryginałem, poprawiono: ${p.fixes.length}</b></p><ul class="em-fix">${p.fixes.map((f) => `<li>${f.from ? `<del>${esc(f.from)}</del> → ` : ''}<ins>${esc(f.to || 'usunięto')}</ins>${f.why ? ` <small>${esc(f.why)}</small>` : ''}</li>`).join('')}</ul>` : '<p class="small"><b>✓ Sprawdzone z oryginałem, bez błędów</b></p>';
    h.innerHTML = `${T.busy ? `<p class="small muted">${T.busy}</p>` : ''}${p ? `<div class="em-prop">${p.subject ? `<b>${esc(p.subject)}</b>` : ''}<div class="em-t" lang="${T.lang}">${esc(p.body)}</div>${chk}${p.warn && !T.busy ? `<p class="small em-bad">Sprawdź: ${esc(p.warn)}</p>` : ''}${p.back && !T.busy ? `<details><summary>Co to znaczy po polsku</summary><div class="em-t">${esc(p.back)}</div></details>` : ''}
      ${T.busy ? '' : `<div class="btn-row"><button type="button" class="btn sm pri" data-em-tput>Wstaw do e-maila</button><button type="button" class="btn sm" data-em-tcp>Kopiuj</button>${p.checked ? '' : '<button type="button" class="btn sm" data-em-chk>Sprawdź tłumaczenie</button>'}<button type="button" class="btn sm ghost" data-em-tdrop>Odrzuć</button></div>`}</div>`
      : T.put && !T.busy ? `<p class="small em-done">Wstawiono tłumaczenie (${esc(lname(T.lang))}). Podpis zostaje bez zmian. <button type="button" class="lnk" data-em-chk>Sprawdź jeszcze raz</button> · <button type="button" class="lnk" data-em-tback>Wróć do oryginału</button></p>` : ''}`;
  };
  const trCall = (mode, tr) => api('/api/kris/mail-translate', { method: 'POST', keepalive: false, body: { mode, lang: T.lang, subject: T.src.subject, body: T.src.body, tr_subject: tr?.subject, tr_body: tr?.body } });
  /** sprawdza tłumaczenie z okna propozycji albo to, które jest już w treści (np. po ręcznych poprawkach) */
  async function trCheck() {
    const tr = T.p || { subject: E.subject.value, body: E.body.value }; if (!tr.body.trim()) return err('Treść jest pusta');
    err(''); T.busy = 'AI porównuje tłumaczenie z oryginałem…'; T.p = tr; trShow(); try { T.p = { ...await trCall('check', tr), checked: true }; } catch (x) { err(x.message); } finally { T.busy = ''; trShow(); }
  }
  async function trRun() {
    const lang = E.trlang.value; if (!lang) { err('Wybierz język tłumaczenia'); return E.trlang.focus(); } if (!E.body.value.trim()) return err('Najpierw wpisz treść do przetłumaczenia');
    // treść to nasze wstawione tłumaczenie → tłumaczymy z oryginału, nie z przekładu
    if (!(T.put && T.src && E.body.value === T.put.body)) { T.src = { subject: E.subject.value, body: E.body.value }; T.put = null; }
    err(''); T.lang = lang; T.p = null; T.busy = 'Tłumaczę…'; trShow();
    try { T.p = await trCall('translate'); } catch (x) { err(x.message); } T.busy = ''; if (T.p) await trCheck(); else trShow();
  }
  /** o = { ask, voice }: polecenie spoza pola (nagranie, przycisk pod treścią); voice = mowa, nie tekst pisany */
  async function ai(kind, b, o = {}) {
    const ask = o.ask ?? E.ask.value.trim(); if (kind === 'fix' && !E.body.value.trim()) return err('Najpierw wpisz treść, którą mam poprawić'); if (kind !== 'fix' && !ask) { err('Napisz krótko, o czym ma być e-mail'); return E.ask.focus(); }
    err(''); const all = form.querySelectorAll('[data-em-ai],[data-em-rec],[data-em-tw]'); const t = b.innerHTML; all.forEach((x) => { x.disabled = true; }); b.textContent = 'Piszę…';
    const was = E.body.value;
    try {
      const x = data(); const r = await api('/api/kris/mail-draft', { method: 'POST', keepalive: false, body: { client_id: cid, ask, voice: !!(o.voice ?? (st.said && ask === st.said)), subject: x.subject, body: x.body, to: x.to.map((m) => { const p = d.people.find((y) => y.email.toLowerCase() === m.toLowerCase()); return p ? `${p.name} <${m}>` : m; }).join(', '), lang: E.lang.value, files: [...st.files.map((f) => f.name), ...d.files.filter((f) => st.att.has(f.id)).map((f) => f.name), ...d.offers.filter((o2) => st.off.has(o2.id)).map((o2) => `oferta ${o2.number} (PDF)`)] } });
      // jeśli ktoś w międzyczasie pisał, nic nie nadpisujemy – pokazujemy propozycję obok
      if (kind === 'show' || E.body.value !== was) { st.prop = r; st.undo = null; prop(); } else use(r);
      return true;
    } catch (x) { err(x.message); } finally { all.forEach((y) => { y.disabled = false; }); b.innerHTML = t; }
  }
  /* nagranie: tekst mowy trafia do pola polecenia (można poprawić i napisać od nowa), a z niego powstaje e-mail */
  const vr = q('[data-em-vr]'); const vs = q('[data-em-vs]');
  function rec(fix) {
    if (MV.cur || !vr) return; err(''); const edit = fix && !!E.body.value.trim(); const keep = (t) => { E.ask.value = t; st.said = t; };
    mvPanel(vr, { stt: kr?.stt, okText: edit ? 'Gotowe, popraw e-mail' : 'Gotowe, napisz e-mail', toggle: (on) => { vs.hidden = on; },
      done: (t, hidden) => { if (!t) return err('Nic nie usłyszałem. Nagraj jeszcze raz albo napisz w polu.'); if (!edit || hidden) keep(t); if (hidden) return; ai('fill', vs.querySelector('[data-em-rec]'), { ask: t, voice: true }).then((ok) => { if (!ok) keep(t); else q('[name=body]').scrollIntoView({ block: 'nearest' }); }); },
      fail: (m, t) => { if (t) keep(t); err(m); } });
  }
  async function send() {
    if (MV.cur) throw new Error('Najpierw zakończ nagrywanie'); dictStop(); const x = data(); if (!x.to.length) throw new Error('Podaj adres odbiorcy'); if (!x.subject.trim()) throw new Error('Wpisz temat'); if (!x.body.trim()) throw new Error('Wpisz treść e-maila');
    if (/\[uzupełnij/i.test(`${x.subject} ${x.body}`)) throw new Error('W treści został znacznik [uzupełnij: …]. Wpisz brakującą informację albo go usuń.');
    const n = x.files.length + x.attachments.length + x.offers.length;
    if (!n && st.warned !== 'att' && /załącz|w załącz|attach|anbei|im anhang|ci-joint|en pièce|allegat|adjunt/i.test(x.body)) { st.warned = 'att'; throw new Error('Treść wspomina o załączniku, a nic nie jest załączone. Dodaj plik albo kliknij „Wyślij e-mail” jeszcze raz.'); }
    const b = q('.actions .btn.pri'); b.textContent = 'Wysyłam…'; clearTimeout(debouncers.get(key)); debouncers.delete(key); pendingSaves.delete(key);
    try {
      const r = await api(`/api/clients/${cid}/emails`, { method: 'POST', keepalive: false, body: { ...x, copy: E.copy.checked, nonce: st.nonce } });
      if (!r.ok) throw new Error('Nie wiadomo, czy ten e-mail wyszedł. Sprawdź w skrzynce, zanim wyślesz ponownie.');
      // wysłany e-mail to wzór stylu tej osoby; przy starym szkicu nie wiadomo, czyj to tekst
      if (kris && (st.aiText !== undefined || !dr.body)) mlLearn(x.body, st.aiText);
      st.sent = true; toast(r.rejected?.length ? `Wysłano, ale serwer nie przyjął: ${r.rejected.join(', ')}` : 'E-mail wysłany ✓', !!r.rejected?.length); if (S.detail?.has(cid)) refreshClient(cid);
    } catch (e) { b.textContent = 'Wyślij e-mail'; last = ''; persist(); throw e; }
  }
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && MV.cur && !e.target.matches('[data-mv-no]')) { e.preventDefault(); return mvStop(true); } if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') e.preventDefault(); });
  form.addEventListener('input', (e) => { if (e.target.matches('[name=to],[name=cc],[name=subject],[name=body],[name=from]')) touch(); });
  form.addEventListener('change', async (e) => {
    const p = e.target.closest('[data-em-pick]'); if (p) { const s = p.dataset.emPick === 'off' ? st.off : st.att; if (p.checked) s.add(Number(p.value)); else s.delete(Number(p.value)); files(); return touch(); }
    if (!e.target.matches('[data-em-up]') || !e.target.files.length) return;
    const fd = new FormData(); const l = [...e.target.files]; e.target.value = ''; if (l.length > 10) return err('Najwyżej 10 plików naraz'); l.forEach((f) => fd.append('files', f)); err(''); q('[data-em-sum]').textContent = 'Wgrywam…';
    try { st.files.push(...await api(`/api/clients/${cid}/email-files`, { method: 'POST', body: fd })); touch(); } catch (x) { err(x.message); } files();
  });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const D = b.dataset;
    if (D.emTo) { const l = list(E.to.value); if (!l.some((x) => x.toLowerCase() === D.emTo.toLowerCase())) { l.push(D.emTo); E.to.value = l.join(', '); touch(); } return; }
    if (D.emAi) return ai(D.emAi, b); if ('emRec' in D) { mvUnlock(); return rec(D.emRec === 'fix'); }
    if (D.emTw) return ai('fill', b, { ask: EM_TWEAK.find((x) => x[0] === D.emTw)[2], voice: false }); if ('emCpb' in D) return navigator.clipboard.writeText(E.body.value).then(() => toast('Skopiowano ✓'), () => toast('Nie udało się skopiować', true));
    if (D.emRm) { const id = Number(D.emRm); st.files = st.files.filter((f) => f.id !== id); files(); touch(); api(`/api/email/files/${id}`, { method: 'DELETE' }).catch(() => {}); return; }
    if ('emTr' in D) return trRun(); if ('emChk' in D) return trCheck(); if ('emTdrop' in D) { T.p = null; return trShow(); }
    if ('emTcp' in D) return navigator.clipboard.writeText(T.p.body).then(() => toast('Skopiowano ✓'), () => toast('Nie udało się skopiować', true));
    if ('emTput' in D) { if (T.p.subject) E.subject.value = T.p.subject; E.body.value = T.p.body; T.put = { body: E.body.value, was: st.aiText }; st.aiText = T.p.body; T.p = null; st.undo = null; prop(); trShow(); return touch(); }
    if ('emTback' in D) { E.subject.value = T.src.subject; E.body.value = T.src.body; st.aiText = T.put?.was; T.put = null; trShow(); return touch(); }
    if ('emUse' in D) return use(st.prop); if ('emDrop' in D) { st.prop = null; prop(); last = ''; return touch(); }
    if ('emCp' in D) return navigator.clipboard.writeText(st.prop.body).then(() => toast('Skopiowano ✓'), () => toast('Nie udało się skopiować', true));
    if ('emUndo' in D) { E.subject.value = st.undo.subject; E.body.value = st.undo.body; st.aiText = st.undo.was; st.undo = null; prop(); return touch(); }
    if (D.emAgain) { const m = d.messages.find((x) => x.id === Number(D.emAgain)); st.undo = { subject: E.subject.value, body: E.body.value, was: st.aiText }; E.subject.value = m.subject; E.body.value = box.signature && m.body.endsWith(box.signature) ? m.body.slice(0, -box.signature.length).trim() : m.body; st.aiText = E.body.value; prop(); E.body.focus(); return touch(); }
    if ('emBoxOpen' in D) { flush(); return emBoxDialog(cid).catch((x) => toast(x.message, true)); }
  });
  const flush = () => { if (MV.cur) mvStop(false); clearTimeout(debouncers.get(key)); debouncers.delete(key); pendingSaves.delete(key); persist(); };
  form.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', flush, true));
  $modal.querySelector('.modal-bg').addEventListener('mousedown', (e) => { if (e.target.classList.contains('modal-bg')) flush(); }, true);
  EM.open = { cid, name: d.client.name, form, offer: (p) => { last = ''; if (E.body.value.trim()) { st.prop = p; st.undo = null; prop(); q('[data-em-prop]')?.scrollIntoView({ block: 'nearest' }); } else use(p); } };
  files(); if (st.prop) prop(); if (dr.body && E.body) E.body.scrollTop = 0;
  if (voice) { if (kris) rec(false); else err('Asystent nie jest włączony na Twoim koncie. Napisz e-mail ręcznie.'); }
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-email]'); if (!b) return; e.preventDefault(); const voice = 'emailVoice' in b.dataset; if (voice) mvUnlock(); emCompose(Number(b.dataset.email), voice).catch((x) => toast(x.message, true)); });

/** wybór klienta z listy; bez onPick otwiera od razu okno pisania */
function emPick(onPick) {
  const norm = (t) => String(t || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const all = S.clients.map((c) => ({ c, k: norm([c.name, c.company, c.city, c.email].filter(Boolean).join(' ')) })).sort((a, b) => a.c.name.localeCompare(b.c.name, 'pl'));
  const { form, close } = modal('E-mail do klienta', '<label class="field"><span>Wybierz klienta</span><input type="search" name="q" placeholder="nazwa, miasto albo adres e-mail" autocomplete="off"></label><div class="em-pick" data-em-pl></div>', { cancel: 'Anuluj' });
  emBar(form); const host = form.querySelector('[data-em-pl]');
  const draw = () => { const w = norm(form.elements.q.value).split(/\s+/).filter(Boolean); const hit = all.filter((x) => w.every((y) => x.k.includes(y))); host.innerHTML = hit.slice(0, 30).map(({ c }) => `<button type="button" data-em-go="${c.id}"><b>${esc(c.name)}</b><small>${esc([c.city, c.email || 'bez adresu e-mail'].filter(Boolean).join(' · '))}</small></button>`).join('') + (hit.length > 30 ? `<p class="muted small">Pokazuję 30 z ${hit.length}. Wpisz więcej, żeby zawęzić.</p>` : hit.length ? '' : '<p class="muted small">Nie ma takiego klienta.</p>'); };
  form.elements.q.addEventListener('input', draw); draw();
  form.addEventListener('submit', (e) => { e.preventDefault(); const b = host.querySelectorAll('[data-em-go]'); if (b.length === 1) b[0].click(); });
  form.addEventListener('click', (e) => { const b = e.target.closest('[data-em-go]'); if (!b) return; close(); const id = Number(b.dataset.emGo); if (onPick) return onPick(S.clients.find((c) => c.id === id)); emCompose(id).catch((x) => toast(x.message, true)); });
}
