'use strict';
/* Co osoba ma teraz na ekranie – dla okna Krisa (agent.js wysyła to razem z pytaniem, gdy osoba nie wyłączyła podglądu).
   Tylko: nazwa sekcji, otwarty klient, zaznaczeni klienci, oferta w edycji i treść otwartego okna e-maila. */
window.krisScreen = () => {
  if (!S.me) return null;
  const name = (id) => { const c = S.clients?.find((x) => x.id === id); return c ? c.name || c.company || '' : S.detail?.get(id)?.name || ''; };
  const sec = S.view === '__find' ? 'Wyszukiwarka kontaktów' : S.view === '__admin' ? 'Administracja' : sectionById(S.view)?.name || '';
  const out = { section: sec };
  const mail = typeof EM === 'object' && EM.open?.form.isConnected ? EM.open : null;
  // kolejność: okno e-maila → pełna karta → klienci rozwinięci na liście (ostatnio otwarty pierwszy)
  const ids = mail ? [mail.cid] : S.cardId ? [S.cardId] : S.view === '__email' ? [ML.cid].filter(Boolean) : [...(S.expanded || [])].reverse().filter((id) => document.querySelector(`#view [data-client="${id}"]`));
  const cl = ids.slice(0, 5).map((id) => ({ id, name: mail?.cid === id ? mail.name : name(id) })).filter((x) => x.id); if (cl.length) out.clients = cl;
  if (mail) out.mail = { subject: mail.form.elements.subject.value, body: mail.form.elements.body.value.slice(0, 6000) };
  if (!mail && !S.cardId && S.selected?.size) out.selected = [...S.selected].slice(0, 100);
  if (S.of?.draft && sectionById(S.view)?.type === 'offers' && ['new', 'sim'].includes(S.of.tab)) out.offer = { number: S.of.draft.number || '', client: S.of.draft.clientName || '', clientId: Number(S.of.draft.clientId) || null };
  return out;
};
/** Kris przygotował e-mail: otwiera okno e-maila; gdy to okno już jest otwarte, pokazuje tekst jako propozycję */
window.krisMail = async (cid) => {
  if (EM.open?.form.isConnected && EM.open.cid === cid) { const { draft: d } = await api(`/api/clients/${cid}/emails`); if (d) EM.open.offer(d.prop || { subject: d.subject, body: d.body }); return; }
  if ($modal.firstElementChild) { toast('Szkic e-maila czeka na karcie klienta: przycisk „E-mail”'); return; } // nie zamykamy komuś otwartego formularza
  await emCompose(cid);
};
