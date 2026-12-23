'use strict';
/* Tłumacz: wklejony tekst → tłumaczenie (ze sprawdzeniem), odpowiedź w języku klienta (też z głosu) i słownik branżowy firmy.
   Ten sam plik w obu CRM-ach; silnik jest w panelu (mail-draft.js, terms.js). Niczego nie wysyła – tekst kopiuje człowiek. */
const TL = { tab: 'text', text: '', lang: localStorage.getItem('tl_lang') || 'pl', src: '', srcLang: '', to: '', out: null, busy: '', err: '', ask: '', said: '', rep: null, repOld: null, rbusy: '', rerr: '', terms: null, tq: '', tl: '', edit: null, terr: '', stt: null, ver: 0 };
const tlName = (k) => (k ? (EM_LANG.find((x) => x[0] === k)?.[1] || k).toLowerCase() : '');
const tlOpts = (cur, first) => `${first ? `<option value="">${first}</option>` : ''}${EM_LANG.slice(1).filter(([k]) => !first || k !== 'pl').map(([k, t]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${t}</option>`).join('')}`;
const tlHost = () => document.getElementById('tl');
const tlCall = (path, body) => api(`/api/kris/${path}`, { method: 'POST', keepalive: false, body });
const tlCopy = (t) => navigator.clipboard.writeText(t).then(() => toast('Skopiowano ✓'), () => toast('Nie udało się skopiować', true));

async function renderTranslator(v) {
  if (MV.cur) mvStop(false);
  v.innerHTML = '<div class="tl" id="tl"><p class="m">Wczytuję…</p></div>';
  const kr = await api('/api/kris/status').catch(() => null); if (S.view !== '__trans') return;
  if (!kr?.enabled) { tlHost().innerHTML = '<div class="card glass empty">Tłumacz korzysta z asystenta AI, a na Twoim koncie jest on wyłączony. Włączy go administrator CRM-u.</div>'; return; }
  TL.stt = kr.stt; tlDraw(); if (TL.tab === 'terms') tlTerms({});
}
const tlRec = (key, text) => `<div data-tl-vs="${key}"><button type="button" class="btn sm" data-tl-rec="${key}">🎤 ${text}</button></div>`;
function tlOut() {
  const o = TL.out; if (TL.busy && !o) return `<p class="m">${TL.busy}</p>`; if (!o) return '<p class="m">Tu pojawi się tłumaczenie.</p>';
  const chk = TL.busy ? `<p class="small muted">${TL.busy}</p>` : !o.checked ? '' : o.fixes.length ? `<p class="small"><b>Sprawdzone z oryginałem, poprawiono: ${o.fixes.length}</b></p><ul class="em-fix">${o.fixes.map((f) => `<li>${f.from ? `<del>${esc(f.from)}</del> → ` : ''}<ins>${esc(f.to || 'usunięto')}</ins>${f.why ? ` <small>${esc(f.why)}</small>` : ''}</li>`).join('')}</ul>` : '<p class="small"><b>✓ Sprawdzone z oryginałem, bez błędów</b></p>';
  return `${o.gist ? `<p class="tl-gist"><b>W skrócie:</b> ${esc(o.gist)}</p>` : ''}<div class="em-t tl-res" lang="${TL.to}">${esc(o.body)}</div>${chk}${o.warn && !TL.busy ? `<p class="small em-bad">Sprawdź: ${esc(o.warn)}</p>` : ''}${o.back && TL.to !== 'pl' && !TL.busy ? `<details class="em-pl small"><summary>Co to znaczy po polsku</summary><div class="em-t">${esc(o.back)}</div></details>` : ''}
    <div class="btn-row"><button type="button" class="btn sm pri" data-tl="copy">Kopiuj</button>${o.checked ? '' : `<button type="button" class="btn sm" data-tl="check" ${TL.busy ? 'disabled' : ''}>Sprawdź z oryginałem</button>`}<button type="button" class="lnk" data-tl="word">Dodaj słowo do słownika</button></div>`;
}
function tlReply() {
  const o = TL.out; const l = TL.srcLang; if (!o || !l || l === 'pl' || l === TL.to) return ''; const r = TL.rep; const n = EM_LANG.some((x) => x[0] === l) ? `Język odpowiedzi: ${tlName(l)}` : 'Odpowiedź będzie w języku wiadomości';
  return `<section class="card glass pad"><h3>Odpowiedz klientowi</h3><p class="small muted">Powiedz albo napisz po polsku, w skrócie, co przekazać. ${n}.</p>
    <div data-tl-vs="ask"><button type="button" class="btn pri" data-tl-rec="ask" ${TL.rbusy ? 'disabled' : ''}>🎤 Powiedz, co odpowiedzieć</button></div><div class="em-vr" data-tl-vr="ask" hidden></div>
    <label class="field tl-ask"><span>Albo napisz w skrócie</span><textarea data-tl-in="ask" rows="2" maxlength="8000" placeholder="np. próbki wyślemy w środę, cena 0,92 zł, niech potwierdzi ilość">${esc(TL.ask)}</textarea></label>
    <button type="button" class="btn sm" data-tl="reply" ${TL.rbusy ? 'disabled' : ''}>Napisz odpowiedź</button>
    ${TL.rbusy ? `<p class="m">${TL.rbusy}</p>` : ''}<p class="error" role="alert">${esc(TL.rerr)}</p>
    ${r ? `<div class="em-prop">${r.subject ? `<p class="small muted">Temat: <b>${esc(r.subject)}</b></p>` : ''}<textarea class="tl-edit" data-tl-in="rep" rows="${Math.min(18, Math.max(5, r.body.split('\n').length + 2))}" lang="${l}" aria-label="Treść odpowiedzi">${esc(r.body)}</textarea>${r.warn ? `<p class="small em-bad">Sprawdź: ${esc(r.warn)}</p>` : ''}${r.pl ? `<details class="em-pl small" open><summary>Co to znaczy po polsku</summary><div class="em-t">${esc(r.pl)}</div></details>` : ''}
      <div class="btn-row"><button type="button" class="btn sm pri" data-tl="rcopy">Kopiuj</button>${EM_TWEAK.map(([k, t]) => `<button type="button" class="btn sm" data-tl-tw="${k}" ${TL.rbusy ? 'disabled' : ''}>${t}</button>`).join('')}<span data-tl-vs="fix"><button type="button" class="btn sm" data-tl-rec="fix" ${TL.rbusy ? 'disabled' : ''}>🎤 Powiedz, co zmienić</button></span>${TL.repOld ? '<button type="button" class="lnk" data-tl="rundo">Cofnij</button>' : ''}</div><div class="em-vr" data-tl-vr="fix" hidden></div></div>` : ''}</section>`;
}
function tlTermsHtml() {
  const t = TL.terms; if (!t) return `<p class="m">${esc(TL.terr) || 'Wczytuję…'}</p>`; const e = TL.edit || {};
  return `<section class="card glass pad"><h3>${e.id ? 'Zmień hasło' : 'Dodaj hasło'}</h3><p class="small muted">Tłumacz i asystent użyją dokładnie tej nazwy. Słownik jest wspólny dla Polkrys i RTM.</p>
    <form class="tl-form" data-tl-form><label class="field"><span>Po polsku</span><input type="text" name="pl" maxlength="120" value="${esc(e.pl || '')}" placeholder="np. karton klapowy"></label><label class="field"><span>Język</span><select name="lang">${tlOpts(e.lang || (TL.to && TL.to !== 'pl' ? TL.to : TL.srcLang) || TL.tl || 'de', 'Wybierz')}</select></label>
    <label class="field"><span>Tłumaczenie</span><input type="text" name="term" maxlength="160" value="${esc(e.term || '')}" placeholder="np. Faltkarton"></label><label class="field"><span>Uwaga (niekonieczna)</span><input type="text" name="note" maxlength="200" value="${esc(e.note || '')}" placeholder="np. tylko dla klientów z Austrii"></label>
    <div class="btn-row"><button class="btn pri">${e.id ? 'Zapisz' : 'Dodaj'}</button>${e.id ? '<button type="button" class="btn" data-tl="tcancel">Anuluj</button>' : ''}</div></form><p class="error" role="alert">${esc(TL.terr)}</p></section>
    <section class="card glass pad"><div class="tl-find"><input type="text" data-tl-in="tq" value="${esc(TL.tq)}" placeholder="Szukaj w słowniku" aria-label="Szukaj w słowniku"><select data-tl-in="tl" aria-label="Język">${tlOpts(TL.tl, 'Wszystkie języki')}</select></div><div data-tl-list>${tlList(tlFiltered())}</div></section>`;
}
const tlList = (l) => (l.length ? l.map((x) => `<div class="tl-w"><span><b>${esc(x.pl)}</b><small>${esc(tlName(x.lang))}</small></span><span>${esc(x.term)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span><span class="tl-wb">${x.mine ? `<button type="button" class="btn sm ghost" data-tl-ed="${x.id}">Zmień</button><button type="button" class="btn sm ghost" data-tl-del="${x.id}" aria-label="Usuń hasło ${esc(x.pl)}">Usuń</button>` : `<small>${x.by ? esc(x.by) : 'hasło startowe'}</small>`}</span></div>`).join('') : '<p class="m">Brak haseł.</p>');
const tlFiltered = () => { const q = TL.tq.toLowerCase(); return (TL.terms || []).filter((x) => (!TL.tl || x.lang === TL.tl) && (!q || `${x.pl} ${x.term} ${x.note}`.toLowerCase().includes(q))); };
function tlDraw() {
  const h = tlHost(); if (!h) return;
  h.innerHTML = `<div class="fd-tabs seg wrap" role="tablist">${[['text', 'Tłumacz'], ['terms', 'Słownik']].map(([k, l]) => `<button type="button" role="tab" aria-selected="${TL.tab === k}" data-tl-tab="${k}" class="${TL.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${TL.tab === 'terms' ? tlTermsHtml() : `<div class="tl-g"><section class="card glass pad"><label class="field"><span>Tekst do przetłumaczenia</span><textarea data-tl-in="text" rows="12" maxlength="12000" placeholder="Wklej e-mail od klienta, wiadomość albo własny tekst. Język rozpoznam sam.">${esc(TL.text)}</textarea></label>
      <div class="em-vr" data-tl-vr="text" hidden></div><div class="tl-bar"><select data-tl-in="lang" aria-label="Przetłumacz na">${tlOpts(TL.lang)}</select><button type="button" class="btn pri" data-tl="go" ${TL.busy ? 'disabled' : ''}>Przetłumacz</button>${tlRec('text', 'Dyktuj po polsku')}${TL.text || TL.out ? '<button type="button" class="lnk" data-tl="clear">Wyczyść</button>' : ''}</div><p class="error" role="alert">${esc(TL.err)}</p></section>
      <section class="card glass pad" aria-live="polite"><p class="tl-h">Tłumaczenie${TL.out ? ` <small class="muted">${TL.srcLang ? `${esc(tlName(TL.srcLang))} → ` : ''}${esc(tlName(TL.to))}</small>` : ''}</p>${tlOut()}</section></div>${tlReply()}`}`;
}
/** ver: wynik zapytania, które osoba w międzyczasie zastąpiła innym, nie nadpisuje nowszego */
async function tlGo() {
  const body = TL.text.trim(); if (!body) { TL.err = 'Najpierw wklej albo wpisz tekst'; return tlDraw(); }
  const n = ++TL.ver; Object.assign(TL, { err: '', out: null, rep: null, repOld: null, rerr: '', rbusy: '', src: body, to: TL.lang, srcLang: '', busy: 'Tłumaczę…' }); tlDraw();
  try {
    const o = await tlCall('mail-translate', { mode: 'translate', kind: 'text', lang: TL.to, body }); if (n !== TL.ver) return;
    TL.srcLang = o.from || ''; TL.busy = '';
    if (o.from && o.from === TL.to) { TL.err = `Ten tekst jest już w tym języku (${tlName(o.from)}). Wybierz inny język.`; return tlDraw(); }
    TL.out = o; if (TL.to !== 'pl') return await tlCheck(n); // tekst dla klienta sprawdzamy od razu
  } catch (e) { if (n !== TL.ver) return; TL.err = e.message; TL.busy = ''; }
  tlDraw();
}
async function tlCheck(n = TL.ver) {
  const o = TL.out; if (!o) return; TL.err = ''; TL.busy = 'AI porównuje tłumaczenie z oryginałem…'; tlDraw();
  try { const r = await tlCall('mail-translate', { mode: 'check', kind: 'text', lang: TL.to, body: TL.src, tr_body: o.body }); if (n !== TL.ver) return; TL.out = { ...o, ...r, checked: true }; } catch (e) { if (n !== TL.ver) return; TL.err = `Tłumaczenie nie zostało sprawdzone: ${e.message}`; }
  TL.busy = ''; tlDraw();
}
async function tlAnswer({ ask = TL.ask.trim(), voice = !!TL.said && TL.ask.trim() === TL.said, edit = false } = {}) {
  if (TL.rbusy) return; if (!ask) { TL.rerr = 'Napisz krótko albo powiedz, co odpowiedzieć'; return tlDraw(); }
  const n = TL.ver; const old = TL.rep; TL.rerr = ''; TL.rbusy = edit ? 'Poprawiam…' : 'Piszę odpowiedź…'; tlDraw();
  try { const r = await tlCall('mail-reply', { orig: TL.src, ask, voice, lang: EM_LANG.some((x) => x[0] === TL.srcLang) ? TL.srcLang : '', cur: edit ? old?.body : '' }); if (n !== TL.ver) return; TL.repOld = old; TL.rep = r; } catch (e) { if (n !== TL.ver) return; TL.rerr = e.message; }
  TL.rbusy = ''; tlDraw();
}
async function tlTerms(body) { TL.terr = ''; try { TL.terms = (await tlCall('terms', { action: 'list', ...body })).terms; if (body.action === 'save') { TL.edit = null; toast('Zapisano w słowniku ✓'); } } catch (e) { TL.terr = e.message; if (body.action === 'save') TL.edit = body; } if (TL.tab === 'terms') tlDraw(); }
function tlVoice(key) {
  if (MV.cur) return; const vr = tlHost().querySelector(`[data-tl-vr="${key}"]`); const vs = tlHost().querySelector(`[data-tl-vs="${key}"]`);
  mvPanel(vr, { stt: TL.stt, okText: { text: 'Gotowe, przetłumacz', ask: 'Gotowe, napisz odpowiedź', fix: 'Gotowe, popraw odpowiedź' }[key], toggle: (on) => { vs.hidden = on; },
    done: (t, hidden) => {
      if (!t) { TL[key === 'text' ? 'err' : 'rerr'] = 'Nic nie usłyszałem. Nagraj jeszcze raz albo napisz.'; return tlDraw(); }
      if (key === 'text') { TL.text = `${TL.text.trim()} ${t}`.trim(); if (hidden || TL.lang === 'pl') { if (!hidden) TL.err = 'Wybierz język, na który przetłumaczyć'; return tlDraw(); } return tlGo(); }
      if (key === 'ask' || hidden) { TL.ask = t; TL.said = t; } if (hidden) return tlDraw(); tlAnswer({ ask: t, voice: true, edit: key === 'fix' });
    },
    fail: (m, t) => { if (t) { if (key === 'text') TL.text = `${TL.text.trim()} ${t}`.trim(); else { TL.ask = t; TL.said = t; } } TL[key === 'text' ? 'err' : 'rerr'] = m; tlDraw(); } });
}
document.addEventListener('input', (e) => {
  const k = e.target.closest?.('#tl [data-tl-in]')?.dataset.tlIn; if (!k) return;
  if (k === 'rep') { TL.rep.body = e.target.value; TL.rep.pl = ''; const d = e.target.parentElement.querySelector('details'); if (d) d.remove(); return; } // po ręcznej zmianie polska wersja byłaby nieaktualna
  TL[k] = e.target.value; if (k === 'lang') localStorage.setItem('tl_lang', TL.lang); if (k === 'tq' || k === 'tl') tlHost().querySelector('[data-tl-list]').innerHTML = tlList(tlFiltered());
});
document.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || !tlHost()) return; if (MV.cur && !e.shiftKey && !e.target.closest?.('.modal, #ag, [data-mv-no]')) { e.preventDefault(); return mvStop(true); } if ((e.ctrlKey || e.metaKey) && e.target.matches('[data-tl-in=text]')) { e.preventDefault(); tlGo(); } });
document.addEventListener('submit', (e) => { const f = e.target.closest?.('[data-tl-form]'); if (!f) return; e.preventDefault(); const x = f.elements; tlTerms({ action: 'save', id: TL.edit?.id, pl: x.pl.value, lang: x.lang.value, term: x.term.value, note: x.note.value }); });
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('#tl button'); if (!b) return; const D = b.dataset;
  if (D.tlTab) { if (MV.cur) mvStop(false); TL.tab = D.tlTab; TL.terr = ''; tlDraw(); if (TL.tab === 'terms') tlTerms({}); return; }
  if (D.tlRec) { mvUnlock(); return tlVoice(D.tlRec); }
  if (D.tlTw) return tlAnswer({ ask: EM_TWEAK.find((x) => x[0] === D.tlTw)[2], voice: false, edit: true });
  if (D.tlEd) { TL.edit = TL.terms.find((x) => x.id === Number(D.tlEd)); TL.terr = ''; tlDraw(); tlHost().scrollIntoView({ block: 'start' }); return; }
  if (D.tlDel) { const t = TL.terms.find((x) => x.id === Number(D.tlDel)); if (await confirmDialog(`Usunąć ze słownika „${t.pl} = ${t.term}”?`)) tlTerms({ action: 'del', id: t.id }); return; }
  const a = D.tl; if (a === 'go') return tlGo(); if (a === 'copy') return tlCopy(TL.out.body); if (a === 'check') return tlCheck(); if (a === 'reply') return tlAnswer(); if (a === 'rcopy') return tlCopy(TL.rep.body);
  if (a === 'rundo') { TL.rep = TL.repOld; TL.repOld = null; return tlDraw(); } if (a === 'tcancel') { TL.edit = null; TL.terr = ''; return tlDraw(); } if (a === 'word') { TL.tab = 'terms'; TL.edit = null; tlDraw(); return tlTerms({}); }
  if (a === 'clear') { TL.ver++; Object.assign(TL, { text: '', out: null, rep: null, repOld: null, ask: '', said: '', err: '', rerr: '', busy: '', rbusy: '', srcLang: '' }); tlDraw(); }
});
