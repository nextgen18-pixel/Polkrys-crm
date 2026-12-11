'use strict';
/* Usługi zewnętrzne: NIP → GUS / biała lista VAT, SMS (SMSAPI), firmy z Google na mapie tras */
S.integr = {};
async function loadIntegr() { try { S.integr = await api('/api/integrations'); } catch { S.integr = {}; } return S.integr; }

/* ---------------- NIP → dane firmy ---------------- */
const nipDigits = (v) => String(v || '').replace(/\D/g, '');
async function nipFetch(nip) {
  const n = nipDigits(nip);
  if (n.length !== 10) throw new Error('Wpisz 10 cyfr NIP');
  return api(`/api/nip/${n}`);
}
const nipInfo = (g) => [g.vat ? `VAT: ${g.vat}` : '', g.regon ? `REGON ${g.regon}` : '', g.krs ? `KRS ${g.krs}` : '', g.ended ? `⚠ działalność zakończona ${g.ended}` : '', `źródło: ${g.sources.join(' + ')}`].filter(Boolean).join(' · ');
/** okno „Nowy klient”: przycisk przy NIP uzupełnia formularz */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-gus-form]'); if (!b) return;
  e.preventDefault();
  const f = b.closest('form');
  b.disabled = true; const old = b.textContent; b.textContent = '⏳ Szukam…';
  try {
    const g = await nipFetch(f.elements.nip.value);
    const set = (n, v) => { if (v && f.elements[n]) f.elements[n].value = v; };
    if (!f.elements.name.value.trim()) set('name', g.name);
    set('company', g.name); set('address', g.street); set('postal', g.postal); set('city', g.city);
    if (f.elements.country) { f.elements.country.value = 'PL'; f.elements.country.dispatchEvent(new Event('change', { bubbles: true })); }
    if (g.voivodeship && f.elements.voivodeship) { if (![...f.elements.voivodeship.options].some((o) => o.value === g.voivodeship)) f.elements.voivodeship.add(new Option(g.voivodeship, g.voivodeship)); f.elements.voivodeship.value = g.voivodeship; }
    const info = f.querySelector('[data-gus-info]'); if (info) info.innerHTML = `✓ <b>${esc(g.name)}</b><br>${esc(nipInfo(g))}`;
  } catch (er) { toast(er.message, true); } finally { b.disabled = false; b.textContent = old; }
});
/** karta klienta: „Pobierz z GUS” – pokazuje dane i po potwierdzeniu zapisuje */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-gus-client]'); if (!b) return;
  e.preventDefault();
  const cid = Number(b.dataset.gusClient);
  const inp = b.parentElement.querySelector('[data-cf="nip"]');
  try {
    b.disabled = true;
    const g = await nipFetch(inp?.value);
    const d = S.detail?.get(cid) || {};
    const rows = [['Pełna nazwa', 'company', g.name], ['Adres', 'address', g.street], ['Kod pocztowy', 'postal', g.postal], ['Miejscowość', 'city', g.city], ['Województwo', 'voivodeship', g.voivodeship]].filter((r) => r[2]);
    modal('Dane firmy z rejestru', `<p class="m small">${esc(nipInfo(g))}</p>
      ${g.accounts?.length ? `<p class="m small">Konta w białej liście: ${g.accounts.map(esc).join(', ')}</p>` : ''}
      <table class="tbl"><tbody>${rows.map(([l, k, v]) => `<tr><td><label class="chk"><input type="checkbox" name="${k}" ${d[k] && d[k] !== v ? '' : 'checked'}> ${l}</label></td><td><b>${esc(v)}</b>${d[k] && d[k] !== v ? `<br><small class="m">teraz: ${esc(d[k])}</small>` : ''}</td></tr>`).join('')}</tbody></table>`, {
      submit: 'Zapisz zaznaczone',
      onSubmit: async (fd) => {
        const body = { nip: nipDigits(inp.value), country: 'PL' };
        rows.forEach(([, k, v]) => { if (fd.get(k)) body[k] = v; });
        await api(`/api/clients/${cid}`, { method: 'PATCH', body });
        toast('Zapisano dane z rejestru'); await loadClients(true); refreshClient(cid);
      },
    });
  } catch (er) { toast(er.message, true); } finally { b.disabled = false; }
});

/* ---------------- SMS ---------------- */
const SMS_TPL = [
  'Dzień dobry, potwierdzam jutrzejszą wizytę. Pozdrawiam, {ja}',
  'Dzień dobry, będę u Państwa za ok. 20 minut. {ja}',
  'Dzień dobry, wysłałem ofertę na e-mail. W razie pytań proszę o kontakt. {ja}',
  'Dzień dobry, próbowałem się dodzwonić – proszę o kontakt w wolnej chwili. {ja}',
];
const smsGsm = (t) => /^[\x20-\x7E\n\r£¥èéùìòÇØøÅå_ÆæßÉ¤¡ÄÖÑÜ§¿äöñüà]*$/.test(t);
function smsCount(t, normalize) {
  const txt = normalize ? fold(t) : t;
  const gsm = smsGsm(txt);
  const one = gsm ? 160 : 70; const multi = gsm ? 153 : 67;
  const parts = txt.length <= one ? 1 : Math.ceil(txt.length / multi);
  return { len: txt.length, parts, gsm };
}
async function smsDialog(cid) {
  const [d, c] = await Promise.all([api(`/api/clients/${cid}/sms`), Promise.resolve(S.clients.find((x) => x.id === cid))]);
  if (!d.phones.length) return toast('Klient nie ma numeru telefonu – dopisz go w danych klienta', true);
  const me = (S.me.name || '').split(' ')[0];
  const hist = d.messages.slice(0, 20).map((m) => `<div class="sms-m ${m.dir}"><div>${esc(m.body)}</div><small>${m.dir === 'in' ? '📩 od klienta' : `📱 ${esc(m.by)}`} · +${esc(m.phone)} · ${esc(fmtDT(m.at))}</small></div>`).join('');
  modal(`SMS · ${c?.name || ''}`, `
    <label class="field"><span>Do</span><select name="phone">${d.phones.map((p) => `<option value="${esc(p.phone)}">${esc(p.label)} · +${esc(p.phone)}</option>`).join('')}</select></label>
    <div class="btn-row sms-tpl">${SMS_TPL.map((t, i) => `<button type="button" class="btn sm ghost" data-sms-tpl="${i}">${esc(t.split(/[,.–]/)[1]?.trim().slice(0, 26) || 'Szablon')}…</button>`).join('')}</div>
    <label class="field"><span>Treść</span><textarea name="body" rows="4" maxlength="900" required data-sms-body></textarea></label>
    <div class="m small" data-sms-cnt>0 znaków · 1 SMS</div>
    <p class="m small">${S.integr.smsReplies ? '📩 Klient może odpowiedzieć – odpowiedź pojawi się w notatkach klienta i dostaniesz powiadomienie.' : `Nadawca: <b>${esc(S.integr.smsFrom)}</b> – na taki SMS klient nie może odpowiedzieć.`}</p>
    ${hist ? `<div class="sub-h">Ostatnie SMS-y</div><div class="sms-hist">${hist}</div>` : ''}`, {
    submit: '📱 Wyślij SMS',
    onSubmit: async (fd) => {
      const r = await api(`/api/clients/${cid}/sms`, { method: 'POST', body: { phone: fd.get('phone'), body: fd.get('body') } });
      toast(`Wysłano SMS${r.parts > 1 ? ` (${r.parts} części)` : ''} ✓`);
      if (S.detail?.has(cid)) refreshClient(cid);
    },
  });
  const ta = document.querySelector('[data-sms-body]');
  const upd = () => { const k = smsCount(ta.value, true); document.querySelector('[data-sms-cnt]').textContent = `${k.len} znaków · ${k.parts} SMS${k.parts > 1 ? ' (płatne za każdą część)' : ''}`; };
  ta.addEventListener('input', upd);
  document.querySelectorAll('[data-sms-tpl]').forEach((b) => b.addEventListener('click', () => { ta.value = SMS_TPL[Number(b.dataset.smsTpl)].replace('{ja}', me); upd(); ta.focus(); }));
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-sms]'); if (!b) return;
  e.preventDefault(); smsDialog(Number(b.dataset.sms)).catch((er) => toast(er.message, true));
});
const smsBtn = (d) => (S.integr.sms && (d.phone || d.contacts?.some((x) => x.phone)) ? `<button type="button" class="btn sm" data-sms="${d.id}" title="Wyślij SMS do klienta">📱 SMS</button>` : '');

/* ---------------- Google Places na mapie tras ---------------- */
function placesBarHtml() {
  if (!S.integr.places) return '';
  return `<form class="rt-places" data-places-form title="Szukaj firm z Google Maps w widocznym obszarze mapy"><input type="search" name="q" placeholder="🔎 Firmy z Google, np. piekarnia" value="${esc(S.rt.placesQ || '')}"><button class="btn sm">Szukaj</button>${S.rt.places?.length ? `<button type="button" class="btn sm ghost" data-places-clear>✕ ${S.rt.places.length}</button>` : ''}</form>`;
}
function drawPlaces() {
  const map = S.rt.map; if (!map) return;
  if (!S.rt.layers.places) S.rt.layers.places = L.layerGroup().addTo(map);
  S.rt.layers.places.clearLayers();
  (S.rt.places || []).forEach((p) => {
    const m = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'pin-wrap', html: `<span class="gpin ${p.clientId ? 'in' : ''}">G</span>`, iconSize: [18, 18], iconAnchor: [9, 9] }), title: `${p.name} · ${p.type || 'firma z Google'}${p.clientId ? ' · już w CRM' : ''}`, zIndexOffset: 200 });
    m.bindPopup(() => `<div class="pop"><b>${esc(p.name)}</b><br><span class="pop-cat g">Google${p.type ? ' · ' + esc(p.type) : ''}</span><br><span class="m">${esc(p.address)}</span>
      ${p.phone ? `<br><a href="tel:${esc(p.phone.replace(/\s/g, ''))}">📞 ${esc(p.phone)}</a>` : ''}${p.website ? `<br><a href="${esc(p.website)}" target="_blank" rel="noopener">🌐 strona www</a>` : ''}
      <div class="pop-b">${p.clientId ? `<button class="btn sm" data-pl-open="${p.clientId}">✓ Już w CRM – otwórz</button>` : `<button class="btn sm pri" data-pl-add="${esc(p.id)}">＋ Dodaj jako potencjalnego</button>`}
      ${p.url ? `<a class="btn sm ghost" href="${esc(p.url)}" target="_blank" rel="noopener">Google Maps ↗</a>` : ''}</div></div>`);
    S.rt.layers.places.addLayer(m);
  });
}
async function placesSearch(q) {
  const b = S.rt.map.getBounds();
  S.rt.placesQ = q;
  const r = await api('/api/places/search', { method: 'POST', body: { q, box: { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() } } });
  S.rt.places = r.places;
  drawPlaces();
  const bar = document.querySelector('[data-places-form]'); if (bar) bar.outerHTML = placesBarHtml();
  toast(r.places.length ? `Znaleziono ${r.places.length} firm${r.places.some((p) => p.clientId) ? ` (${r.places.filter((p) => p.clientId).length} już w CRM)` : ''} – szare „G” = już w CRM` : 'Nic nie znaleziono w tym obszarze – oddal mapę albo zmień frazę');
}
document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-places-form]'); if (!f) return;
  e.preventDefault();
  const q = f.elements.q.value.trim(); if (!q) return;
  if (S.rt.map.getZoom() < 9) return toast('Przybliż mapę do okolicy trasy (np. powiat), a potem szukaj', true);
  placesSearch(q).catch((er) => toast(er.message, true));
});
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-places-clear]')) { S.rt.places = []; drawPlaces(); const bar = document.querySelector('[data-places-form]'); if (bar) bar.outerHTML = placesBarHtml(); return; }
  const o = e.target.closest('[data-pl-open]'); if (o) { S.rt.map?.closePopup(); return openClientCard(Number(o.dataset.plOpen)); }
  const a = e.target.closest('[data-pl-add]'); if (!a) return;
  const p = (S.rt.places || []).find((x) => x.id === a.dataset.plAdd); if (!p) return;
  a.disabled = true;
  try {
    const { id } = await api('/api/places/add', { method: 'POST', body: p });
    p.clientId = id; S.rt.map?.closePopup();
    const mc = await api('/api/map/clients?geocode=0'); S.rt.clients = mc.clients;
    await loadClients(true);
    drawPlaces(); drawMap(false);
    toast(`Dodano „${p.name}” do potencjalnych klientów ✓`);
  } catch (er) { a.disabled = false; toast(er.message, true); }
});
