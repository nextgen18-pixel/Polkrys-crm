'use strict';
/* Zakładka „Pisanie e-maili”: osoba mówi albo pisze w skrócie, o co chodzi → gotowy e-mail.
   Z klientem z listy (AI zna jego kartę, tekst można przenieść do okna wysyłki) albo bez klienta (sama treść do skopiowania).
   Ten sam plik w obu CRM-ach; silnik jest w panelu (mail-draft.js). Niczego nie zapisuje i nie wysyła. */
const ML = { cid: 0, cname: '', ask: '', said: '', lang: '', out: null, old: null, busy: '', err: '', stt: null, ver: 0 };
const mlHost = () => document.getElementById('ml');
const mlOffer = (o) => ({ subject: o.subject, body: o.body, cid: o.cid, cname: o.cname });

async function renderSmartMail(v) {
  if (MV.cur) mvStop(false);
  v.innerHTML = '<div class="tl" id="ml"><p class="m">Wczytuję…</p></div>';
  const kr = await api('/api/kris/status').catch(() => null); if (S.view !== '__email' || !mlHost()) return;
  if (!kr?.enabled) { mlHost().innerHTML = '<div class="card glass empty">E-maile pisze asystent AI, a na Twoim koncie jest on wyłączony. Włączy go administrator CRM-u.</div>'; return; }
  ML.stt = kr.stt; mlDraw();
}
function mlOut() {
  const o = ML.out; const dis = ML.busy ? 'disabled' : '';
  if (!o) return `<p class="m">${ML.busy || 'Tu pojawi się gotowy e-mail. Możesz go poprawić, skopiować albo wysłać do klienta.'}</p>`;
  const other = o.cid && o.cid !== ML.cid ? `<p class="small em-bad">Ten e-mail powstał dla: ${esc(o.cname)}. Sprawdź zwroty i ustalenia albo napisz go od nowa.</p>` : '';
  return `${ML.busy ? `<p class="m">${ML.busy}</p>` : ''}${other}<label class="field"><span>Temat</span><input type="text" data-ml-in="subject" maxlength="300" value="${esc(o.subject)}"></label>
    <label class="field"><span>Treść</span><textarea class="tl-edit" data-ml-in="body" rows="${Math.min(20, Math.max(10, o.body.split('\n').length + 3))}" maxlength="20000">${esc(o.body)}</textarea></label>
    ${o.warn ? `<p class="small em-bad">Sprawdź: ${esc(o.warn)}</p>` : ''}${o.pl ? `<details class="em-pl small" open><summary>Co to znaczy po polsku</summary><div class="em-t">${esc(o.pl)}</div></details>` : ''}
    <div class="btn-row"><button type="button" class="btn pri" data-ml="copy" ${dis}>Kopiuj treść</button><button type="button" class="btn" data-ml="subj" ${dis}>Kopiuj temat</button><button type="button" class="btn" data-ml="send" ${dis}>Otwórz do wysłania</button></div>
    <div class="btn-row">${EM_TWEAK.map(([k, t]) => `<button type="button" class="btn sm" data-ml-tw="${k}" ${dis}>${t}</button>`).join('')}<span data-ml-vs="fix"><button type="button" class="btn sm" data-ml-rec="fix" ${dis}>🎤 Powiedz, co zmienić</button></span>${ML.old ? `<button type="button" class="lnk" data-ml="undo" ${dis}>Cofnij</button>` : ''}</div><div class="em-vr" data-ml-vr="fix" hidden></div>
    <p class="small muted">Skopiowana treść nie ma podpisu. W oknie wysyłania CRM doda go sam.</p>`;
}
function mlDraw() {
  const h = mlHost(); if (!h) return; const dis = ML.busy ? 'disabled' : '';
  h.innerHTML = `<div class="tl-g"><section class="card glass pad">
      <p class="tl-h">Do kogo</p>
      <div class="ml-cl">${ML.cid ? `<b>${esc(ML.cname)}</b><button type="button" class="btn sm" data-ml="pick" ${dis}>Zmień</button><button type="button" class="btn sm ghost" data-ml="nocl" ${dis}>Bez klienta</button>` : `<button type="button" class="btn" data-ml="pick" ${dis}>Wybierz klienta z listy</button><small class="muted">Niekonieczne. Bez klienta dostaniesz samą treść do skopiowania.</small>`}</div>
      <div data-ml-vs="ask"><button type="button" class="btn pri ml-rec" data-ml-rec="ask" ${dis}>🎤 Powiedz, co ma być w e-mailu</button></div><div class="em-vr" data-ml-vr="ask" hidden></div>
      <label class="field tl-ask"><span>Albo napisz w skrócie</span><textarea data-ml-in="ask" rows="5" maxlength="8000" placeholder="np. podziękuj za spotkanie, próbki wyślemy w środę, zapytaj o ilości na styczeń">${esc(ML.ask)}</textarea></label>
      <div class="tl-bar"><select data-ml-in="lang" aria-label="Język e-maila">${EM_LANG.map(([k, t]) => `<option value="${k}" ${k === ML.lang ? 'selected' : ''}>${t}</option>`).join('')}</select><button type="button" class="btn pri" data-ml="go" ${dis}>${ML.out ? 'Napisz od nowa' : 'Napisz e-mail'}</button>${ML.ask || ML.out ? `<button type="button" class="lnk" data-ml="clear">Wyczyść</button>` : ''}</div>
      <p class="error" role="alert">${esc(ML.err)}</p></section>
    <section class="card glass pad" aria-live="polite"><p class="tl-h">Gotowy e-mail</p>${mlOut()}</section></div>`;
}
/** ver: odpowiedź na zapytanie, które osoba w międzyczasie wyczyściła, nie wraca na ekran */
async function mlGo({ ask = ML.ask.trim(), voice = !!ML.said && ML.ask.trim() === ML.said, edit = false } = {}) {
  if (ML.busy) return; if (!ask) { ML.err = 'Powiedz albo napisz w skrócie, co ma być w e-mailu'; return mlDraw(); }
  const n = ++ML.ver; const old = ML.out; const cid = edit ? old.cid : ML.cid; const cname = edit ? old.cname : ML.cname;
  ML.err = ''; ML.busy = edit ? 'Poprawiam…' : 'Piszę e-mail…'; mlDraw();
  try {
    const r = await tlCall('mail-draft', { client_id: cid || undefined, free: !cid, ask, voice, lang: ML.lang, ...(edit ? { subject: old.subject, body: old.body } : {}) }); if (n !== ML.ver) return;
    ML.old = old; ML.out = { subject: r.subject, body: r.body, pl: r.pl || '', warn: r.warn || '', cid, cname };
  } catch (e) { if (n !== ML.ver) return; ML.err = e.message; }
  ML.busy = ''; mlDraw(); if (!ML.err && innerWidth <= 900) mlHost()?.querySelectorAll('section')[1]?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
function mlVoice(key) {
  if (MV.cur || ML.busy) return; const q = (k) => mlHost().querySelector(`[data-ml-${k}="${key}"]`); const vs = q('vs');
  mvPanel(q('vr'), { stt: ML.stt, okText: key === 'fix' ? 'Gotowe, popraw e-mail' : 'Gotowe, napisz e-mail', toggle: (on) => { vs.hidden = on; },
    done: (t, hidden) => { if (!t) { ML.err = 'Nic nie usłyszałem. Nagraj jeszcze raz albo napisz.'; return mlDraw(); } if (key === 'ask' || hidden) { ML.ask = t; ML.said = t; } if (hidden) return mlDraw(); mlGo({ ask: t, voice: true, edit: key === 'fix' }); },
    fail: (m, t) => { if (t) { ML.ask = t; ML.said = t; } ML.err = m; mlDraw(); } });
}
/** przenosi tekst do okna e-maila klienta; gdy klient ma tam już swój szkic, tekst czeka obok jako propozycja */
async function mlSend(cid) { const o = mlOffer(ML.out); await emCompose(cid); if (EM.open?.cid === cid && EM.open.form.isConnected) EM.open.offer({ subject: o.subject, body: o.body }); }
document.addEventListener('input', (e) => {
  const k = e.target.closest?.('#ml [data-ml-in]')?.dataset.mlIn; if (!k) return;
  if (k !== 'subject' && k !== 'body') { ML[k] = e.target.value; return; }
  if (!ML.out) return; ML.out[k] = e.target.value; if (k === 'body') { ML.out.pl = ''; mlHost().querySelector('details')?.remove(); } // po ręcznej zmianie polska wersja byłaby nieaktualna
});
document.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || !mlHost()) return; if (MV.cur && !e.shiftKey && !e.target.closest?.('.modal, #ag, [data-mv-no]')) { e.preventDefault(); return mvStop(true); } if ((e.ctrlKey || e.metaKey) && e.target.matches('[data-ml-in=ask]')) { e.preventDefault(); mlGo(); } });
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('#ml button'); if (!b) return; const D = b.dataset; const a = D.ml;
  if (D.mlRec) { mvUnlock(); return mlVoice(D.mlRec); }
  if (D.mlTw) return mlGo({ ask: EM_TWEAK.find((x) => x[0] === D.mlTw)[2], voice: false, edit: true });
  if (a && MV.cur) mvStop(false);
  if (a === 'go') return mlGo(); if (a === 'copy') return tlCopy(ML.out.body); if (a === 'subj') return tlCopy(ML.out.subject);
  if (a === 'pick') return emPick((c) => { ML.cid = c.id; ML.cname = c.name; mlDraw(); }); if (a === 'nocl') { ML.cid = 0; ML.cname = ''; return mlDraw(); }
  if (a === 'undo') { ML.out = ML.old; ML.old = null; ML.err = ''; return mlDraw(); }
  if (a === 'send') { const go1 = (id) => mlSend(id).catch((x) => toast(x.message, true)); if (ML.cid) return go1(ML.cid); return emPick((c) => { ML.cid = c.id; ML.cname = c.name; mlDraw(); go1(c.id); }); }
  if (a === 'clear') { ML.ver++; Object.assign(ML, { ask: '', said: '', out: null, old: null, busy: '', err: '' }); mlDraw(); }
});
