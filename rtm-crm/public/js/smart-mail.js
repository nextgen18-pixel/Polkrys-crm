'use strict';
/* Zakładka „Pisanie e-maili”.
   Nowy e-mail: osoba mówi albo pisze w skrócie, o co chodzi → gotowa treść. Odpowiedź: przeciągnięty lub wklejony e-mail klienta → o co mu chodzi i gotowa odpowiedź, wskazówki niekonieczne.
   Z klientem z listy (AI zna jego kartę, tekst można przenieść do okna wysyłki) albo bez klienta (sama treść do skopiowania).
   Mój styl: AI uczy się, jak ta osoba pisze. Słownik: słowa branżowe firmy, które Scribe i Kris mają rozumieć w mowie.
   Ten sam plik w obu CRM-ach; silnik jest w panelu (mail-draft.js, mail-style.js, words.js). Niczego nie wysyła. */
const mlNew = () => ({ ask: '', said: '', orig: '', read: null, rbusy: '', rver: 0, files: [], out: null, old: null, busy: '', err: '', at: '', ver: 0 });
const ML = { tab: 'new', cid: 0, cname: '', auto: false, lang: '', stt: null, new: mlNew(), reply: mlNew(), style: null, own: null, paste: '', sbusy: '', serr: '', words: null, wq: '', we: null, werr: '' };
/** tekst wpisany przez osobę w polu e-maila, którego AI jeszcze nie ruszała */
const mlOwn = (o) => !!o && o.ai === undefined;
const mlS = () => (ML.tab === 'reply' ? ML.reply : ML.new);
const ML_ORIG = 20000; // tyle znaków e-maila przyjmuje serwer
const mlHost = () => document.getElementById('ml');
const mlGaps = (t) => [...String(t).matchAll(/\[uzupełnij:?\s*([^\]]*)\]/giu)].map((m) => m[1].trim() || 'brakująca informacja');
const mlGapsHtml = (t) => { const g = mlGaps(t); return g.length ? `<b>Uzupełnij przed wysłaniem:</b> ${g.map(esc).join('; ')}` : ''; };
/** poprawiony przez osobę tekst jest wzorem jej stylu; serwer sam odrzuca niezmienione i powtórzone */
const mlLearn = (body, ai) => { if (body && body.trim() !== String(ai || '').trim()) tlCall('mail-style', { action: 'add', body, ai: ai || '' }).then((r) => { ML.style = r; }).catch(() => {}); };

async function renderSmartMail(v) {
  if (MV.cur) mvStop(false);
  v.innerHTML = '<div class="tl" id="ml"><p class="m">Wczytuję…</p></div>';
  const kr = await api('/api/kris/status').catch(() => null); if (S.view !== '__email' || !mlHost()) return;
  if (!kr?.enabled) { mlHost().innerHTML = '<div class="card glass empty">E-maile pisze asystent AI, a na Twoim koncie jest on wyłączony. Włączy go administrator CRM-u.</div>'; return; }
  ML.stt = kr.stt; mlDraw(); if (ML.tab === 'style') mlStyle({}); if (ML.tab === 'words') mlWords({});
}
/** pole e-maila jest dostępne od razu: osoba pisze w nim sama, choćby skrótem, a AI zamienia to w gotowy tekst */
function mlOut(s) {
  const o = s.out || { subject: '', body: '' }; const has = !!s.out && !mlOwn(s.out); const dis = s.busy ? 'disabled' : ''; const re = ML.tab === 'reply';
  const other = o.cid && o.cid !== ML.cid ? `<p class="small em-bad">Ten e-mail powstał dla: ${esc(o.cname)}. Sprawdź zwroty i ustalenia albo napisz go od nowa.</p>` : '';
  return `${o.gist && !s.read ? `<p class="tl-gist"><b>Klient pisze:</b> ${esc(o.gist)}</p>` : ''}${other}<label class="field"><span>Temat</span><input type="text" data-ml-in="subject" maxlength="300" value="${esc(o.subject)}" ${dis}></label>
    <label class="field"><span>Treść</span><textarea class="tl-edit" data-ml-in="body" rows="${Math.min(20, Math.max(10, o.body.split('\n').length + 3))}" maxlength="20000" ${dis} placeholder="${re ? 'Napisz odpowiedź sam, choćby skrótem i po polsku, np. „cena 0,92, wysyłka w środę, rabatu nie”. AI zrobi z tego gotowy e-mail w języku klienta.' : 'Napisz e-mail sam, choćby skrótem, np. „dzięki za spotkanie, próbki w środę”. AI zrobi z tego gotową treść.'}">${esc(o.body)}</textarea></label>
    ${s.busy ? `<p class="m">${s.busy}</p>` : ''}${s.at === 'out' && s.err ? `<p class="small em-bad" role="alert" data-ml-err>${esc(s.err)}</p>` : ''}<p class="small em-bad" data-ml-gaps>${mlGapsHtml(o.body)}</p>${o.warn ? `<p class="small em-bad">Sprawdź: ${esc(o.warn)}</p>` : ''}${o.pl ? `<details class="em-pl small" open><summary>Co to znaczy po polsku</summary><div class="em-t">${esc(o.pl)}</div></details>` : ''}
    <div class="btn-row"><button type="button" class="btn ${has ? '' : 'pri'}" data-ml="ai" ${dis}>${has ? 'Popraw z AI' : 'Napisz z AI'}</button><span data-ml-vs="fix"><button type="button" class="btn" data-ml-rec="fix" ${dis}>🎤 ${has ? 'Powiedz, co zmienić' : 'Powiedz AI, co napisać'}</button></span>${s.old ? `<button type="button" class="lnk" data-ml="undo" ${dis}>Cofnij</button>` : ''}</div><div class="em-vr" data-ml-vr="fix" hidden></div>
    ${has ? `<div class="btn-row">${EM_TWEAK.map(([k, t]) => `<button type="button" class="btn sm" data-ml-tw="${k}" ${dis}>${t}</button>`).join('')}</div>` : ''}
    <div class="btn-row"><button type="button" class="btn ${has ? 'pri' : ''}" data-ml="copy" ${dis}>Kopiuj treść</button><button type="button" class="btn" data-ml="subj" ${dis}>Kopiuj temat</button><button type="button" class="btn" data-ml="send" ${dis}>Otwórz do wysłania</button></div>
    <p class="small muted">Skopiowana treść nie ma podpisu. W oknie wysyłania CRM doda go sam.</p>`;
}
/** omówienie e-maila klienta; odświeżane osobno, żeby nie zabierać kursora osobie, która już pisze wskazówki */
function mlRead() {
  const s = ML.reply; const r = s.read; const files = s.files.length ? `<p class="small muted">Załączników nie czytam: ${esc(s.files.join(', '))}</p>` : '';
  if (s.rbusy) return `<p class="m">${s.rbusy}</p>${files}`; if (!r) return files; if (r.err) return `<p class="error" role="alert">${esc(r.err)}</p>${files}`;
  const l = (h, a) => (a.length ? `<p class="ml-rh">${h}</p><ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  return `<div class="ml-read"><p class="ml-rh">O co chodzi klientowi</p><p>${esc(r.gist)}</p>${r.alert ? `<p class="em-bad"><b>Uwaga:</b> ${esc(r.alert)}</p>` : ''}${l('Czego oczekuje', r.wants)}${l('Konkrety z e-maila', r.facts)}${l('Ustal przed odpowiedzią', r.todo)}</div>${files}`;
}
const mlReadDraw = () => { const h = mlHost()?.querySelector('[data-ml-read]'); if (h) h.innerHTML = mlRead(); };
async function mlAnalyse() {
  const s = ML.reply; const orig = s.orig.trim(); if (!orig) { s.read = { err: 'Najpierw przeciągnij albo wklej e-mail od klienta' }; return mlReadDraw(); }
  const n = ++s.rver; s.read = null; s.rbusy = 'Sprawdzam, o co chodzi klientowi…'; mlReadDraw(); let r;
  try { r = await tlCall('mail-read', { orig }); } catch (e) { r = { err: e.message }; } if (n !== s.rver) return; s.read = r; s.rbusy = ''; mlReadDraw();
}
/** klient z CRM-u po adresie nadawcy; po samej domenie tylko firmowej i tylko gdy pasuje dokładnie jeden */
function mlWho(email) {
  const e = String(email || '').trim().toLowerCase(); const d = e.split('@')[1]; if (!d) return null; const of = (c) => String(c.email || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
  const a = S.clients.filter((c) => of(c).includes(e)); if (a.length) return a.length === 1 ? a[0] : null; if (/^(gmail|googlemail|wp|o2|onet|op|interia|poczta|tlen|vp|gazeta|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|aol|gmx|web|t-online|freenet|mail|email|seznam|proton|protonmail|orange|free|libero|virgilio|laposte|buziaczek)\./.test(d)) return null;
  const b = S.clients.filter((c) => of(c).some((x) => x.split('@')[1] === d)); return b.length === 1 ? b[0] : null;
}
/** wiadomość z pliku albo z przeciągniętego tekstu: nowa sprawa, więc poprzednia odpowiedź znika */
async function mlTake(get) {
  let m; try { m = await get(); } catch (e) { if (ML.tab === 'style' || ML.tab === 'words') return toast(e.message, true); ML.tab = 'reply'; ML.reply.at = ''; ML.reply.err = e.message; return mlDraw(); }
  if (!mlHost()) return; if (ML.tab === 'style') { ML.paste = m.text.slice(0, 6000); mlDraw(); return toast('Sprawdź treść i kliknij „Dodaj jako wzór”'); }
  const old = ML.reply; const head = [m.name || m.email ? `Od: ${[m.name === m.email ? '' : m.name, m.email && `<${m.email}>`].filter(Boolean).join(' ')}` : '', m.date ? `Data: ${m.date.toLocaleString('pl-PL', { dateStyle: 'long', timeStyle: 'short' })}` : '', m.subject ? `Temat: ${m.subject}` : '', m.files?.length ? `Załączniki: ${m.files.slice(0, 20).join(', ')}`.slice(0, 600) : ''].filter(Boolean).join('\n').slice(0, 2500);
  let text = [head, m.text].filter(Boolean).join('\n\n'); const cut = text.length > ML_ORIG; if (cut) text = text.slice(0, ML_ORIG); old.ver++; old.rver++;
  ML.reply = { ...mlNew(), ver: old.ver, rver: old.rver, orig: text, files: m.files || [], out: mlOwn(old.out) && !old.orig.trim() ? old.out : null }; ML.tab = 'reply'; const c = mlWho(m.email); if (c) { ML.cid = c.id; ML.cname = c.name; ML.auto = true; } else if (ML.auto) { ML.cid = 0; ML.cname = ''; ML.auto = false; }
  if (!m.text) { ML.reply.read = { err: 'Ta wiadomość nie ma tekstu. Treść może być na zdjęciu albo w załączniku, a tych nie czytam.' }; return mlDraw(); }
  mlDraw(); if (cut) toast('Długa korespondencja: biorę najnowszą część'); mlAnalyse();
}
function mlWrite() {
  const s = mlS(); const re = ML.tab === 'reply'; const dis = s.busy ? 'disabled' : '';
  const lang = `<select data-ml-in="lang" aria-label="Język e-maila">${EM_LANG.map(([k, t]) => `<option value="${k}" ${k === ML.lang ? 'selected' : ''}>${k || !re ? t : 'Język klienta'}</option>`).join('')}</select>`;
  const go = `<div class="tl-bar">${lang}<button type="button" class="btn pri" data-ml="go" ${dis}>${s.out && !mlOwn(s.out) ? 'Napisz od nowa' : re ? 'Przygotuj odpowiedź' : 'Napisz e-mail'}</button>${s.ask || s.orig || s.out ? '<button type="button" class="lnk" data-ml="clear">Wyczyść</button>' : ''}</div>`;
  const ask = (label, ph, rows) => `<label class="field tl-ask"><span>${label}</span><textarea data-ml-in="ask" rows="${rows}" maxlength="8000" placeholder="${ph}">${esc(s.ask)}</textarea></label>`;
  const rec = (t, cls) => `<div data-ml-vs="ask"><button type="button" class="btn ${cls}" data-ml-rec="ask" ${dis}>🎤 ${t}</button></div><div class="em-vr" data-ml-vr="ask" hidden></div>${mlEar()}`;
  return `<div class="tl-g"><section class="card glass pad">
      ${re ? `<div class="ml-drop"><span class="ml-dn"><b>Przeciągnij tu e-mail od klienta</b><small>z Outlooka albo plik .msg lub .eml z folderu</small></span><button type="button" class="btn sm" data-ml="file">Wybierz plik e-maila</button><input type="file" data-ml-file accept=".eml,.msg,.txt,.html,message/rfc822,application/vnd.ms-outlook" hidden></div>
      <label class="field"><span>Albo wklej jego treść</span><textarea data-ml-in="orig" rows="9" maxlength="20000" placeholder="Wiadomość klienta, w dowolnym języku">${esc(s.orig)}</textarea></label><button type="button" class="btn sm" data-ml="read">Sprawdź, o co chodzi klientowi</button><div data-ml-read aria-live="polite">${mlRead()}</div>` : ''}
      <p class="tl-h">${re ? 'Kto napisał' : 'Do kogo'}</p>
      <div class="ml-cl">${ML.cid ? `<b>${esc(ML.cname)}</b>${ML.auto ? '<small class="muted">rozpoznany po adresie nadawcy</small>' : ''}<button type="button" class="btn sm" data-ml="pick" ${dis}>Zmień</button><button type="button" class="btn sm ghost" data-ml="nocl" ${dis}>Bez klienta</button>` : `<button type="button" class="btn" data-ml="pick" ${dis}>Wybierz klienta z listy</button><small class="muted">Niekonieczne. Bez klienta dostaniesz samą treść do skopiowania.</small>`}</div>
      ${re ? `${ask('Wskazówki (niekonieczne)', 'np. zgadzamy się na termin, cena 0,92 zł, rabatu nie dajemy', 3)}${rec('Powiedz, co odpowiedzieć', '')}<div class="ml-go">${go}</div>` : `${rec('Powiedz, co ma być w e-mailu', 'pri ml-rec')}${ask('Albo napisz w skrócie', 'np. podziękuj za spotkanie, próbki wyślemy w środę, zapytaj o ilości na styczeń', 5)}${go}`}
      <p class="error" role="alert">${s.at === 'out' ? '' : esc(s.err)}</p></section>
    <section class="card glass pad" data-ml-res><p class="tl-h">${re ? 'Twoja odpowiedź' : 'Twój e-mail'}</p>${mlOut(s)}</section></div>`;
}
/** czym słucha nagrywanie: Scribe (ten sam co u Krisa) albo przeglądarka, i dlaczego */
function mlEar() {
  const s = ML.stt || {}; const dict = '<button type="button" class="lnk" data-ml="words">Źle rozumie jakieś słowo? Dodaj je do słownika</button>';
  if (s.ready && s.on) return `<p class="small muted ml-ear">${dict}</p>`;
  return `<p class="small muted ml-ear">Mowę rozpoznaje teraz przeglądarka, nie Scribe. ${s.ready ? '<button type="button" class="lnk" data-ml="scribe">Włącz Scribe</button>' : `${esc(s.why || 'Scribe jest niedostępny')}.`} ${dict}</p>`;
}
const mlWList = () => {
  const q = ML.wq.trim().toLowerCase(); const l = ML.words.words.filter((x) => !q || `${x.word} ${x.heard} ${x.tr.map((t) => t.term).join(' ')}`.toLowerCase().includes(q));
  return l.length ? l.map((x) => `<div class="tl-w"><span><b>${esc(x.word)}</b>${x.live ? '' : '<small>starsze słowo: zna je Kris, ale nie Scribe</small>'}</span><span>${x.heard ? `<small>słyszane jako: ${esc(x.heard)}</small>` : ''}${x.tr.map((t) => `<small>${esc(tlName(t.lang))}: ${esc(t.term)}</small>`).join('')}</span><span class="tl-wb">${x.mine ? `<button type="button" class="btn sm ghost" data-ml-wed="${x.id}">Zmień</button><button type="button" class="btn sm ghost" data-ml-wdel="${x.id}" aria-label="Usuń słowo ${esc(x.word)}">Usuń</button>` : `<small>${esc(x.by)}</small>`}</span></div>`).join('') : `<p class="m">${q ? 'Nie ma takiego słowa.' : 'Nie ma jeszcze żadnych słów. Dodaj te, które asystent najczęściej myli.'}</p>`;
};
function mlWordsHtml() {
  const s = ML.words; const e = ML.we || {}; if (!s) return `<p class="m">${esc(ML.werr) || 'Wczytuję…'}</p>`;
  return `<section class="card glass pad"><p class="tl-h">${e.id ? 'Zmień słowo' : 'Dodaj słowo branżowe'}</p><p class="small muted">Scribe i Kris będą je lepiej rozumieć, gdy mówisz. Słownik jest wspólny dla całej firmy, w Polkrys i w RTM.</p>
    <form class="tl-form ml-wf" data-ml-wform><label class="field"><span>Słowo albo nazwa</span><input type="text" name="word" maxlength="50" value="${esc(e.word || '')}" placeholder="np. BOBST" autocapitalize="off"></label><label class="field"><span>Słyszane jako (niekonieczne)</span><input type="text" name="heard" maxlength="300" value="${esc(e.heard || '')}" placeholder="np. bob, bost, popst" autocapitalize="off"></label>
    <label class="field"><span>Tłumaczenie do e-maili (niekonieczne)</span><input type="text" name="term" maxlength="160" value="${esc(e.term || '')}" placeholder="np. Faltkarton"></label><label class="field"><span>Język tłumaczenia</span><select name="lang">${tlOpts(e.lang || 'de', 'Wybierz')}</select></label>
    <div class="btn-row"><button class="btn pri">${e.id ? 'Zapisz' : 'Dodaj'}</button>${e.id ? '<button type="button" class="btn" data-ml="wcancel">Anuluj</button>' : ''}</div></form><p class="error" role="alert">${esc(ML.werr)}</p></section>
    <section class="card glass pad"><div class="tl-find"><input type="text" data-ml-in="wq" value="${esc(ML.wq)}" placeholder="Szukaj w słowniku" aria-label="Szukaj w słowniku"></div><div data-ml-wlist>${mlWList()}</div>
      <details class="small"><summary>Słowa, które asystent zna od początku (${s.known.length})</summary><p class="muted">${esc(s.known.join(', '))}. Zna też nazwy klientów z CRM-u.</p></details>
      <p class="small muted">Nazwy w innych językach (${s.terms}) są w zakładce Tłumacz. <button type="button" class="lnk" data-ml="trans">Otwórz słownik tłumaczeń</button></p></section>`;
}
async function mlWords(body) {
  ML.werr = ''; let ok = false;
  try { ML.words = await tlCall('words', { action: 'list', ...body }); ok = true; if (body.action === 'save') { ML.we = null; toast('Zapisano w słowniku ✓'); } } catch (e) { ML.werr = e.message; if (body.action === 'save') ML.we = body; }
  if (ML.tab === 'words') { mlDraw(); if (ok && body.action === 'save' && innerWidth > 900) mlHost()?.querySelector('[name=word]')?.focus(); }
}
function mlStyleHtml() {
  const s = ML.style; const dis = ML.sbusy ? 'disabled' : ''; if (!s) return `<p class="m">${esc(ML.serr) || 'Wczytuję…'}</p>`;
  const left = Math.max(0, s.every - s.fresh);
  return `<div class="tl-g"><section class="card glass pad"><p class="tl-h">Twój styl</p>
      ${s.auto ? `<div class="em-t">${esc(s.auto)}</div>` : `<p class="m">Jeszcze go nie znam. Wklej 3 swoje wcześniejsze e-maile albo po prostu pisz i poprawiaj: opis powstanie sam.</p>`}
      <p class="small muted">Wzory: ${s.samples}. ${s.fresh && left ? `Następne uczenie po kolejnych: ${left}.` : ''}</p>
      <div class="btn-row"><button type="button" class="btn sm" data-ml="learn" ${s.samples ? dis : 'disabled'}>Naucz się teraz</button>${s.samples || s.auto ? `<button type="button" class="btn sm ghost" data-ml="forget" ${dis}>Zapomnij mój styl</button>` : ''}</div>
      ${ML.sbusy ? `<p class="m">${ML.sbusy}</p>` : ''}<p class="error" role="alert">${esc(ML.serr)}</p>
      <label class="chk"><input type="checkbox" data-ml-learn ${s.learn ? 'checked' : ''}> Ucz się z e-maili, które poprawiam przed skopiowaniem albo wysyłam z CRM-u</label>
      <p class="small muted">Styl widzisz tylko Ty. Asystent dostaje sam opis, bez nazw, cen i ustaleń z Twoich e-maili.</p></section>
    <section class="card glass pad"><label class="field"><span>Wklej swój wcześniejszy e-mail</span><textarea data-ml-in="paste" rows="8" maxlength="6000" placeholder="Najlepiej taki, z którego jesteś zadowolony">${esc(ML.paste)}</textarea></label><button type="button" class="btn pri" data-ml="addpaste" ${dis}>Dodaj jako wzór</button>
      <label class="field tl-ask"><span>Moje zasady</span><textarea data-ml-in="own" rows="4" maxlength="1500" placeholder="np. kończ „Pozdrawiam serdecznie”, bez wykrzykników, pisz krótko">${esc(ML.own ?? s.own)}</textarea></label><button type="button" class="btn" data-ml="saveown" ${dis}>Zapisz zasady</button></section></div>`;
}
function mlDraw() {
  const h = mlHost(); if (!h) return;
  h.innerHTML = `<div class="fd-tabs seg wrap" role="tablist">${[['new', 'Nowy e-mail'], ['reply', 'Odpowiedź'], ['style', 'Mój styl'], ['words', 'Słownik']].map(([k, l]) => `<button type="button" role="tab" aria-selected="${ML.tab === k}" data-ml-tab="${k}" class="${ML.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>${ML.tab === 'style' ? mlStyleHtml() : ML.tab === 'words' ? mlWordsHtml() : mlWrite()}`;
}
/** ver: odpowiedź na zapytanie, które osoba w międzyczasie wyczyściła, nie wraca na ekran.
    edit: polecenie dotyczy tekstu w polu; własny tekst osoby (draft) idzie do AI jako szkic, nigdy nie jest po cichu zastępowany */
async function mlGo({ ask = mlS().ask.trim(), voice = !!mlS().said && mlS().ask.trim() === mlS().said, edit = false, at = '' } = {}) {
  const s = mlS(); if (s.busy) return; const re = s === ML.reply; const old = s.out; const text = old?.body.trim() || ''; const draft = mlOwn(old) && !!text; const cur = draft || (edit && !!text); s.at = at || (edit ? 'out' : '');
  const orig = re ? ((!draft && cur && old.orig) || s.orig.trim()) : ''; const no = (m) => { s.err = m; mlDraw(); };
  if (!cur && re && !orig) return no('Najpierw wklej e-mail od klienta'); if (!cur && !re && !ask) return no(s.at ? 'Napisz w polu, choćby skrótem, albo powiedz, co ma być w e-mailu' : 'Powiedz albo napisz w skrócie, co ma być w e-mailu');
  const n = ++s.ver; const same = cur && !draft; const cid = same ? old.cid : ML.cid; const cname = same ? old.cname : ML.cname;
  s.err = ''; s.busy = same ? 'Poprawiam…' : re ? 'Czytam wiadomość i piszę odpowiedź…' : 'Piszę e-mail…'; mlDraw();
  try {
    const r = await tlCall('mail-draft', { client_id: cid || undefined, free: !cid, ask, voice, lang: ML.lang, ...(orig ? { orig } : {}), ...(cur ? { subject: old.subject, body: old.body } : {}), ...(draft ? { draft: true } : {}) }); if (n !== s.ver) return;
    s.old = text ? old : null; s.out = { subject: r.subject, body: r.body, ai: r.body, pl: r.pl || '', warn: r.warn || '', gist: r.gist || (same ? old.gist : '') || '', cid, cname, orig };
  } catch (e) { if (n !== s.ver) return; s.err = e.message; }
  s.busy = ''; if (mlS() !== s || ML.tab === 'style' || ML.tab === 'words') return; mlDraw(); if (!s.err && !at && !edit && innerWidth <= 900) mlHost()?.querySelector('[data-ml-res]')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
async function mlStyle(body, busy = '') {
  ML.serr = ''; ML.sbusy = busy; if (busy) mlDraw(); let ok = false;
  try { ML.style = await tlCall('mail-style', body); ML.serr = ML.style.error || ''; ok = true; } catch (e) { ML.serr = e.message; }
  ML.sbusy = ''; if (ML.tab === 'style') mlDraw(); return ok;
}
function mlVoice(key) {
  const s = mlS(); if (MV.cur || s.busy) return; const q = (k) => mlHost().querySelector(`[data-ml-${k}="${key}"]`); const vs = q('vs'); const re = s === ML.reply;
  mvPanel(q('vr'), { stt: ML.stt, okText: key === 'fix' && s.out?.body.trim() ? 'Gotowe, popraw' : re ? 'Gotowe, napisz odpowiedź' : 'Gotowe, napisz e-mail', toggle: (on) => { vs.hidden = on; },
    done: (t, hidden) => { if (!t) { s.at = key === 'fix' ? 'out' : ''; s.err = 'Nic nie usłyszałem. Nagraj jeszcze raz albo napisz.'; return mlDraw(); } if (key === 'ask' || hidden) { s.ask = t; s.said = t; } if (hidden) return mlDraw(); mlGo({ ask: t, voice: true, edit: key === 'fix', at: key === 'fix' ? 'out' : '' }); },
    fail: (m, t) => { if (t) { s.ask = t; s.said = t; } s.at = key === 'fix' ? 'out' : ''; s.err = m; mlDraw(); } });
}
/** przenosi tekst do okna e-maila klienta; gdy klient ma tam już swój szkic, tekst czeka obok jako propozycja */
async function mlSend(cid) { const o = { ai: '', ...mlS().out }; // ai: '' = własny tekst osoby, też wzór jej stylu
  await emCompose(cid); if (EM.open?.cid === cid && EM.open.form.isConnected) EM.open.offer({ subject: o.subject, body: o.body, ai: o.ai }); }
document.addEventListener('input', (e) => {
  const k = e.target.closest?.('#ml [data-ml-in]')?.dataset.mlIn; if (!k) return; const s = mlS(); const v = e.target.value;
  if (k === 'lang' || k === 'paste' || k === 'own') { ML[k] = v; return; } if (k === 'wq') { ML.wq = v; mlHost().querySelector('[data-ml-wlist]').innerHTML = mlWList(); return; } if (k === 'ask' || k === 'orig') { s[k] = v; if (k === 'orig' && (s.read || s.rbusy || s.files.length)) { s.rver++; s.read = null; s.rbusy = ''; s.files = []; mlReadDraw(); } return; } // omówienie dotyczyło poprzedniej treści
  if (!s.out) s.out = { subject: '', body: '' }; s.out[k] = v; if (s.at === 'out' && s.err) { s.err = ''; mlHost().querySelector('[data-ml-err]')?.remove(); } if (k === 'body') { s.out.pl = ''; mlHost().querySelector('details')?.remove(); mlHost().querySelector('[data-ml-gaps]').innerHTML = mlGapsHtml(v); } // po ręcznej zmianie polska wersja byłaby nieaktualna
});
/* przeciąganie: e-mail można upuścić gdziekolwiek na stronie tej zakładki; bez tego przeglądarka otworzyłaby plik zamiast CRM-u */
const mlDrag = (e) => !!mlHost() && !e.target.closest?.('.modal, #ag') && [...(e.dataTransfer?.types || [])];
const mlDropOn = (on) => mlHost()?.classList.toggle('drop', on);
document.addEventListener('dragover', (e) => { const t = mlDrag(e); if (!t || !(t.includes('Files') || (t.includes('text/plain') && !e.target.closest?.('textarea, input')))) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; mlDropOn(true); });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) mlDropOn(false); });
document.addEventListener('drop', (e) => {
  const t = mlDrag(e); mlDropOn(false); if (!t) return; const d = e.dataTransfer; const f = d.files[0];
  if (f) { e.preventDefault(); return mlTake(() => mfRead(f)); } if (e.target.closest?.('textarea, input')) return; const text = d.getData('text/plain').trim(); e.preventDefault();
  mlTake(async () => { if (text.length < 40 || /^\S+$/.test(text)) throw new Error('Ten program pocztowy nie oddał treści e-maila. Zapisz wiadomość na dysku i przeciągnij plik albo skopiuj i wklej jej treść.'); return { text }; });
});
document.addEventListener('change', (e) => { if (e.target.matches?.('#ml [data-ml-file]')) { const f = e.target.files[0]; if (f) mlTake(() => mfRead(f)); return; } if (e.target.matches?.('#ml [data-ml-learn]')) mlStyle({ action: 'save', learn: e.target.checked }); });
document.addEventListener('submit', (e) => { const f = e.target.closest?.('[data-ml-wform]'); if (!f) return; e.preventDefault(); const x = f.elements; mlWords({ action: 'save', id: ML.we?.id, word: x.word.value, heard: x.heard.value, term: x.term.value, lang: x.lang.value }); });
document.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || !mlHost()) return; if (MV.cur && !e.shiftKey && !e.target.closest?.('.modal, #ag, [data-mv-no]')) { e.preventDefault(); return mvStop(true); } if ((e.ctrlKey || e.metaKey) && e.target.matches('[data-ml-in=ask], [data-ml-in=orig]')) { e.preventDefault(); mlGo(); } else if ((e.ctrlKey || e.metaKey) && e.target.matches('[data-ml-in=body]')) { e.preventDefault(); mlHost().querySelector('[data-ml=ai]').click(); } });
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('#ml button'); if (!b) return; const D = b.dataset; const a = D.ml; const s = mlS();
  if (D.mlRec) { mvUnlock(); return mlVoice(D.mlRec); }
  if (MV.cur && !b.matches('[data-mv-ok], [data-mv-no]')) mvStop(false);
  if (D.mlTab || a === 'words') { ML.tab = D.mlTab || 'words'; ML.serr = ''; ML.werr = ''; mlDraw(); if (ML.tab === 'style') mlStyle({}); if (ML.tab === 'words') mlWords({}); return; }
  if (D.mlWed) { ML.we = ML.words.words.find((x) => x.id === Number(D.mlWed)); ML.werr = ''; mlDraw(); mlHost().scrollIntoView({ block: 'start' }); return; }
  if (D.mlWdel) { const t = ML.words.words.find((x) => x.id === Number(D.mlWdel)); if (await confirmDialog(`Usunąć ze słownika „${t.word}”? Tłumaczenia tego słowa zostaną.`)) mlWords({ action: 'del', id: t.id }); return; }
  if (a === 'wcancel') { ML.we = null; ML.werr = ''; return mlDraw(); } if (a === 'trans') { TL.tab = 'terms'; return go('__trans'); }
  if (a === 'scribe') { try { await tlCall('prefs', { stt_on: true }); ML.stt = (await api('/api/kris/status')).stt; toast('Scribe włączony ✓'); } catch (x) { toast(x.message, true); } return mlDraw(); }
  if (D.mlTw) return mlGo({ ask: EM_TWEAK.find((x) => x[0] === D.mlTw)[2], voice: false, edit: true });
  if (a === 'file') return mlHost().querySelector('[data-ml-file]').click(); if (a === 'read') return mlAnalyse();
  if (a === 'go') return mlGo(); if (a === 'ai') return mlGo({ ask: mlOwn(s.out) || !s.out?.body.trim() ? s.ask.trim() : '', voice: false, edit: true, at: 'out' });
  if (['subj', 'copy', 'send'].includes(a) && !(a === 'subj' ? s.out?.subject : s.out?.body)?.trim()) { s.at = 'out'; s.err = a === 'subj' ? 'Temat jest pusty' : 'Treść jest pusta'; return mlDraw(); }
  if (a === 'subj') return tlCopy(s.out.subject);
  if (a === 'copy') { const g = mlGaps(s.out.body).length; await tlCopy(s.out.body); if (g) toast(`Skopiowano. Do uzupełnienia: ${g}`); else mlLearn(s.out.body, s.out.ai); return; }
  if (a === 'pick') return emPick((c) => { ML.cid = c.id; ML.cname = c.name; ML.auto = false; mlDraw(); }); if (a === 'nocl') { ML.cid = 0; ML.cname = ''; ML.auto = false; return mlDraw(); }
  if (a === 'undo') { s.out = s.old; s.old = null; s.err = ''; return mlDraw(); }
  if (a === 'send') { const go1 = (id) => mlSend(id).catch((x) => toast(x.message, true)); if (ML.cid) return go1(ML.cid); return emPick((c) => { ML.cid = c.id; ML.cname = c.name; mlDraw(); go1(c.id); }); }
  if (a === 'clear') { s.ver++; s.rver++; ML[ML.tab] = { ...mlNew(), ver: s.ver, rver: s.rver }; if (ML.auto) { ML.cid = 0; ML.cname = ''; ML.auto = false; } return mlDraw(); }
  if (a === 'learn') return mlStyle({ action: 'learn' }, 'Czytam wzory i opisuję Twój styl…');
  if (a === 'addpaste') { if (await mlStyle({ action: 'add', src: 'paste', body: ML.paste }, 'Dodaję wzór…')) { ML.paste = ''; mlDraw(); toast('Dodano wzór ✓'); } return; }
  if (a === 'saveown') { if (await mlStyle({ action: 'save', own: ML.own ?? ML.style.own })) { ML.own = null; mlDraw(); toast('Zapisano zasady ✓'); } return; }
  if (a === 'forget' && await confirmDialog('Zapomnieć Twój styl? Znikną wzory i opis. Twoje zasady zostaną.', 'Zapomnij')) mlStyle({ action: 'forget' });
});
