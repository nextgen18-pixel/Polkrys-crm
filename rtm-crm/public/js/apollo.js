'use strict';
/* Apollo na karcie klienta: osoby decyzyjne → e-mail / telefon → zapis w osobach kontaktowych. Ten sam plik w obu CRM-ach.
   Przycisk widzi tylko osoba z licencją (klasa has-apollo ustawiana w agent.js). Do Apollo idzie sama domena albo nazwa firmy. */
const AP_GROUPS = [['decision', 'Decydenci'], ['buyers', 'Zakupy i logistyka'], ['all', 'Wszyscy']];
const apDomain = (v) => { let d = String(v || '').trim().toLowerCase(); if (d.includes('@')) d = d.split('@').pop(); d = d.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:\s]/)[0]; return /\.[a-z]{2,}$/.test(d) && !/^(gmail|wp|o2|onet|op|interia|poczta|tlen|vp|gazeta|yahoo|hotmail|outlook|live|icloud|gmx|web|t-online|me|int)\./.test(d) ? d : ''; };
const apCall = (what, body) => api(`/api/kris/apollo/${what}`, { method: 'POST', body });
/** cid = karta klienta; albo ext = firma z wyszukiwarki kontaktów { name, website, email, save(osoba) } */
function apolloDialog(cid, ext) {
  const d = ext || S.detail.get(cid); if (!d) return;
  const st = { domain: apDomain(d.website) || apDomain(d.email) || (d.contacts || []).map((c) => apDomain(c.email)).find(Boolean) || '', group: 'decision', page: 1, people: null, total: 0, firms: null, got: new Map(), busy: '', err: '', cr: null };
  const m = modal(ext?.title || 'Osoby decyzyjne – Apollo', `${ext?.hint ? `<p class="small">${esc(ext.hint)}</p>` : ''}<div class="ap" data-ap></div>`, { cancel: ext?.cancel || 'Zamknij', wide: true });
  const host = m.form.querySelector('[data-ap]'); const alive = () => document.contains(host);
  const credits = async () => { try { st.cr = await api('/api/kris/apollo'); draw(); } catch { /* bez licznika */ } };
  const card = (p) => {
    const g = st.got.get(p.id); const b = st.busy === p.id;
    return `<div class="ap-p" data-apid="${esc(p.id)}"><div class="ap-n"><b>${esc(g?.name || p.name || '–')}</b><span class="m">${esc([g?.title || p.title, p.company].filter(Boolean).join(' · '))}</span>
      ${g ? `<span>${g.email ? `✉ <a href="mailto:${esc(g.email)}">${esc(g.email)}</a>` : '<span class="m">Apollo nie ma e-maila</span>'}</span>
        ${g.mobile ? `<span>📱 <a href="tel:${esc(g.mobile)}">${esc(g.mobile)}</a></span>` : g.phoneState === 'pending' ? '<span class="m">📱 Apollo szuka numeru… (do kilku minut)</span>' : g.phoneState === 'none' ? '<span class="m">📱 numeru komórkowego nie znaleziono</span>' : ''}
        ${g.companyPhone ? `<span class="m">telefon firmy: ${esc(g.companyPhone)}</span>` : ''}${g.linkedin ? `<a href="${esc(g.linkedin)}" target="_blank" rel="noopener noreferrer">LinkedIn</a>` : ''}`
        : `<span class="m small">${[p.hasEmail ? 'jest e-mail' : 'brak e-maila', p.hasPhone ? 'jest telefon' : ''].filter(Boolean).join(' · ')}</span>`}</div>
      <div class="ap-b">${b ? '<span class="m">Pobieram…</span>' : g ? `<button type="button" class="btn sm pri" data-apb="save" ${g.saved ? 'disabled' : ''}>${g.saved ? 'Zapisane' : ext ? 'Zapisz przy firmie' : 'Dodaj do klienta'}</button>${!g.phoneState ? '<button type="button" class="btn sm" data-apb="phone">+ telefon (do 9 kredytów)</button>' : ''}`
        : p.have ? '<button type="button" class="btn sm" data-apb="mail">Pokaż (już pobrane)</button>' : `<button type="button" class="btn sm" data-apb="mail" ${p.hasEmail ? '' : 'disabled'}>E-mail (1 kredyt)</button>${p.hasPhone ? '<button type="button" class="btn sm" data-apb="phone">E-mail i telefon (do 9)</button>' : ''}`}</div></div>`;
  };
  function draw() {
    if (!alive()) return;
    const typed = host.querySelector('[data-apd]')?.value; if (typed !== undefined) st.domain = typed;
    host.innerHTML = `<label class="field"><span>Strona firmy</span><input type="text" data-apd value="${esc(st.domain)}" placeholder="np. firma.pl" autocapitalize="off" spellcheck="false"></label>
      <div class="ap-bar"><div class="seg wrap">${AP_GROUPS.map(([k, l]) => `<button type="button" data-apg="${k}" class="${st.group === k ? 'on' : ''}">${l}</button>`).join('')}</div><button type="button" class="btn pri" data-apb="search" ${st.busy ? 'disabled' : ''}>Szukaj osób (bezpłatnie)</button></div>
      ${st.err ? `<p class="error">${esc(st.err)}</p>` : ''}
      ${st.firms ? `<div class="ap-l">${st.firms.length ? st.firms.map((f) => `<button type="button" class="ap-f" data-apf="${esc(f.domain)}" ${f.domain ? '' : 'disabled'}><b>${esc(f.name)}</b><span class="m">${esc([f.domain || 'bez strony', f.city, f.country, f.employees ? `ok. ${f.employees} os.` : ''].filter(Boolean).join(' · '))}</span></button>`).join('') : '<p class="m">Apollo nie zna firmy o tej nazwie.</p>'}</div>` : ''}
      ${st.busy === 'search' ? '<p class="m">Szukam…</p>' : st.people ? (st.people.length ? `<p class="m small">Znaleziono: ${st.total}. Sprawdź nazwę firmy przy osobie – lista może obejmować byłych pracowników.</p><div class="ap-l">${st.people.map(card).join('')}</div>${st.people.length < st.total ? '<button type="button" class="btn ghost sm" data-apb="more">Pokaż więcej</button>' : ''}` : '<p class="m">Brak osób w tej grupie. Spróbuj „Wszyscy”.</p>') : ''}
      ${!st.people && !st.firms && st.busy !== 'search' ? `<p class="m">Nie znasz strony? <button type="button" class="btn ghost sm" data-apb="firms">Znajdź firmę po nazwie „${esc(d.name)}” (1 kredyt)</button></p>` : ''}
      <p class="m small">${st.cr ? `Kredyty w tym miesiącu: ${st.cr.used} z ${st.cr.limit}. ` : ''}Przy pierwszym kontakcie powiedz, skąd masz dane (RODO).</p>`;
  }
  const run = async (busy, fn) => { if (st.busy) return; st.busy = busy; st.err = ''; draw(); try { await fn(); } catch (e) { st.err = e.message; } st.busy = ''; draw(); };
  const search = (more) => run('search', async () => { if (!more) { st.page = 1; st.people = null; } st.firms = null; const r = await apCall('search', { domain: st.domain, group: st.group, page: more ? st.page + 1 : 1 }); st.page = r.page; const have = new Set((st.people || []).map((p) => p.id)); st.people = [...(st.people || []), ...r.people.filter((p) => !have.has(p.id))]; st.total = r.people.length ? r.total : st.people.length; });
  async function poll(id) { // numer przychodzi z opóźnieniem; pytamy tylko, gdy okno jest otwarte (najwyżej ok. 5 minut)
    for (let i = 0; i < 30 && alive(); i++) {
      await new Promise((r) => setTimeout(r, Math.min(30, st.got.get(id)?.retry || 10) * 1000)); if (!alive()) return;
      try { const c = await apCall('phone', { id }); const was = st.got.get(id); st.got.set(id, { ...c, saved: was?.saved && !c.mobile }); if (c.phoneState !== 'pending') { credits(); return draw(); } } catch (e) { st.err = e.message; return draw(); }
    }
  }
  async function save(id) {
    const g = st.got.get(id); if (ext) { await ext.save(g); g.saved = true; return toast('Zapisano osobę przy tej firmie'); }
    const fresh = await api(`/api/clients/${cid}`); const cs = fresh.contacts || []; const nn = (t) => String(t || '').trim().toLowerCase(); const phone = g.mobile || g.companyPhone || '';
    const at = cs.findIndex((x) => (g.email && nn(x.email) === nn(g.email)) || (g.name && nn(x.name) === nn(g.name)));
    if (at < 0 && cs.length >= 20) throw new Error('Ten klient ma już 20 osób kontaktowych');
    const contacts = at < 0 ? [...cs, { name: g.name, role: String(g.title || '').slice(0, 80), phone, email: g.email }] : cs.map((x, k) => (k === at ? { ...x, role: x.role || String(g.title || '').slice(0, 80), phone: x.phone || phone, email: x.email || g.email } : x));
    await api(`/api/clients/${cid}`, { method: 'PATCH', body: { contacts } }); g.saved = true; (S.openContact ||= new Set()).add(cid); await refreshClient(cid); toast(at < 0 ? 'Dodano osobę kontaktową' : 'Uzupełniono osobę kontaktową');
  }
  host.addEventListener('click', (e) => {
    const g = e.target.closest('[data-apg]'); if (g) { st.group = g.dataset.apg; if (st.people) return search(); return draw(); }
    const f = e.target.closest('[data-apf]'); if (f) { host.querySelector('[data-apd]').value = f.dataset.apf; st.domain = f.dataset.apf; return search(); }
    const b = e.target.closest('[data-apb]'); if (!b) return; const id = b.closest('[data-apid]')?.dataset.apid; const a = b.dataset.apb;
    if (a === 'search') { st.domain = host.querySelector('[data-apd]').value; return search(); }
    if (a === 'more') return search(true);
    if (a === 'firms') return run('search', async () => { st.firms = (await apCall('search', { what: 'companies', name: d.name })).companies; credits(); });
    if (a === 'save') return run(id, () => save(id));
    return run(id, async () => { const c = await apCall('reveal', { id, phone: a === 'phone' }); st.got.set(id, { ...c, saved: false }); if (c.phoneState === 'pending') poll(id); credits(); });
  });
  host.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-apd]')) { e.preventDefault(); st.domain = e.target.value; search(); } });
  draw(); credits(); if (st.domain) search(); return m;
}
