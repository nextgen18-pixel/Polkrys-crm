/* Asystent AI „Kris” – okno czatu. Ten sam plik w Panelu centralnym (/api/agent) i w obu CRM-ach (/api/kris –
   <script src="/agent.js" data-api="/api/kris" data-key="j" defer>). Treść powitania, podpowiedzi i uprawnienia przychodzą z /status. */
(() => {
  'use strict';
  const ME = document.currentScript;
  const BASE = ME?.dataset.api || '/api/agent';
  const HOTKEY = (ME?.dataset.key || 'k').toLowerCase();
  const IN_CRM = BASE !== '/api/agent';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const st = { conv: null, busy: false, status: null, speak: localStorage.getItem('ag_speak') === '1', wide: localStorage.getItem('ag_wide') === '1', view: 'chat', att: [], voice: null, car: localStorage.getItem('ag_car') === '1' };
  /* ikony liniowe (SVG, kolor z tekstu) – zamiast emotek */
  const P = {
    cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', car: '<path d="M5 16V11l2-5h10l2 5v5M3 16h18v3H3zM7 19v1M17 19v1"/><circle cx="7.5" cy="13" r=".8"/><circle cx="16.5" cy="13" r=".8"/>', repeat: '<path d="M17 2l3 3-3 3M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 01-4 4H4"/>', brain: '<path d="M9 4a3 3 0 00-3 3 3 3 0 00-2 5 3 3 0 002 5 3 3 0 006 0V4a3 3 0 00-3 0zM15 4a3 3 0 013 3 3 3 0 012 5 3 3 0 01-2 5 3 3 0 01-6 0"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
    vol: '<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13"/>', volOff: '<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M16 9l5 6M21 9l-5 6"/>',
    wide: '<path d="M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4"/>', clip: '<path d="M21 11.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l8.6-8.6a3.7 3.7 0 015.2 5.2l-8.6 8.6a1.8 1.8 0 01-2.6-2.6l7.9-7.9"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3M8 21h8"/>', send: '<path d="M5 12h13M12 5l7 7-7 7"/>',
    down: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
    file: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M21.5 20a6.5 6.5 0 00-4-6"/>', book: '<path d="M4 4h11a3 3 0 013 3v13H7a3 3 0 01-3-3z"/><path d="M4 17a3 3 0 013-3h11"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', check: '<path d="M5 12.5l4.5 4.5L19 7"/>', alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>', play: '<path d="M7 5l12 7-12 7z"/>',
    task: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12l2.5 2.5 4.5-5"/>', cal: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>', note: '<path d="M5 4h14v16H5z"/><path d="M8.5 9h7M8.5 13h7M8.5 17h4"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5L12 13l8.5-6.5"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>', megaphone: '<path d="M3 10v4h4l8 5V5L7 10z"/><path d="M19 9a4 4 0 010 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>',
  };
  const ic = (n, cls = '') => `<svg class="ag-i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || P.file}</svg>`;
  /** emotki z tekstów serwera i modelu → usuwane (styl biznesowy) */
  const noEmo = (t) => String(t ?? '').replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]+[ \t]?/gu, '').replace(/^\s+/, '');
  const ACT_IC = { email_draft: 'mail', add_task: 'task', post_announcement: 'megaphone', request_slot: 'clock', add_meeting: 'cal', send_chat: 'chat', add_note: 'note', send_email: 'mail', add_client: 'person', add_complaint: 'megaphone', add_reminder: 'clock', add_event: 'cal', create_offer: 'file', add_leads: 'person' };
  const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const ftype = (f) => (/pdf/.test(f.mime) ? 'PDF' : /sheet|excel/.test(f.mime) ? 'XLS' : /csv/.test(f.mime) ? 'CSV' : /image/.test(f.mime) ? 'IMG' : /word/.test(f.mime) ? 'DOC' : 'TXT');
  const ficon = (f) => `<span class="ag-ft-t t-${ftype(f)}">${ftype(f)}</span>`;
  /** plik do pobrania (utworzony przez asystenta) */
  const fileCard = (f) => `<div class="ag-file"><span class="ag-fi">${ficon(f)}</span><span class="ag-fn"><b>${esc(f.name)}</b><small>${kb(f.size)}</small></span>
    ${/pdf|image|html|text\/plain/.test(f.mime) ? `<a class="ag-btn sec" href="${BASE}/files/${f.id}?view=1" target="_blank" rel="noopener">${ic('open')}<span>Otwórz</span></a>` : ''}<a class="ag-btn" href="${BASE}/files/${f.id}" download="${esc(f.name)}">${ic('down')}<span>Pobierz</span></a></div>`;
  const filesHtml = (fs) => (fs && fs.length ? `<div class="ag-files">${fs.map(fileCard).join('')}</div>` : '');
  /** załączniki w dymku użytkownika */
  const attHtml = (fs) => (fs && fs.length ? `<div class="ag-att">${fs.map((f) => `<span>${ic('file')} ${esc(f.name)}</span>`).join('')}</div>` : '');
  const SAY_BTN = `<button type="button" class="ag-say" data-say title="Przeczytaj na głos">${P.vol ? `<svg class="ag-i" viewBox="0 0 24 24" aria-hidden="true">${P.vol}</svg>` : ''}<span>Przeczytaj</span></button>`;
  const SUG0 = [
    'Kto z handlowców nie miał w tym tygodniu żadnej wizyty?',
    'Pokaż klientów RTM z Mazowsza bez kontaktu od 45 dni.',
    'Jakie reklamacje są otwarte i od kiedy?',
    'Nowe restauracje i pizzerie zarejestrowane w tym tygodniu w kujawsko-pomorskim i wielkopolskim.',
    'Jakie są otwarte przetargi na opakowania, jednorazówki i chemię w całej Polsce?',
    'Sprawdź na LinkedIn i Facebooku, co ostatnio publikuje Pizzeria Roma (nowe lokale, inwestycje).',
    'Przygotuj zadanie dla handlowca: zadzwonić do 5 największych klientów przed świętami.',
  ];

  /* ---------- markdown → HTML (bezpiecznie: najpierw escape) ---------- */
  function md(src) {
    const inl = (s) => esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<i>$2</i>')
      .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
    const L = noEmo(src).replace(/\r/g, '').split('\n');
    const h = []; let i = 0;
    while (i < L.length) {
      const l = L[i];
      if (/^```/.test(l)) { const b = []; i++; while (i < L.length && !/^```/.test(L[i])) b.push(L[i++]); i++; h.push(`<pre>${esc(b.join('\n'))}</pre>`); continue; }
      if (/^\s*\|.*\|\s*$/.test(l)) {
        const rows = []; while (i < L.length && /^\s*\|.*\|\s*$/.test(L[i])) rows.push(L[i++]);
        const cells = (r) => r.trim().slice(1, -1).split('|').map((c) => c.trim());
        const sep = rows.length > 1 && /^[\s|:-]+$/.test(rows[1]);
        const head = sep ? `<tr>${cells(rows[0]).map((c) => `<th>${inl(c)}</th>`).join('')}</tr>` : '';
        h.push(`<table>${head}${rows.slice(sep ? 2 : 0).map((r) => `<tr>${cells(r).map((c) => `<td>${inl(c)}</td>`).join('')}</tr>`).join('')}</table>`);
        continue;
      }
      const hm = l.match(/^(#{1,4})\s+(.*)/);
      if (hm) { const n = Math.min(hm[1].length + 1, 4); h.push(`<h${n}>${inl(hm[2])}</h${n}>`); i++; continue; }
      if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
        const ord = /^\s*\d/.test(l); const it = [];
        while (i < L.length && /^\s*([-*•]|\d+[.)])\s+/.test(L[i])) it.push(L[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
        h.push(`<${ord ? 'ol' : 'ul'}>${it.map((x) => `<li>${inl(x)}</li>`).join('')}</${ord ? 'ol' : 'ul'}>`);
        continue;
      }
      if (!l.trim()) { i++; continue; }
      const p = []; while (i < L.length && L[i].trim() && !/^(```|#{1,4}\s|\s*\||\s*([-*•]|\d+[.)])\s+)/.test(L[i])) p.push(L[i++]);
      if (!p.length) p.push(L[i++]);
      h.push(`<p>${p.map(inl).join('<br>')}</p>`);
    }
    return h.join('');
  }

  /* ---------- API ---------- */
  async function api(path, opt = {}) {
    const r = await fetch(path.replace(/^\/api\/agent/, BASE), { credentials: 'same-origin', ...opt, headers: { 'Content-Type': 'application/json', ...(opt.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || `Błąd ${r.status}`), { status: r.status });
    return j;
  }

  /* ---------- szkielet ---------- */
  function mount() {
    if ($('#ag')) return;
    document.head.insertAdjacentHTML('beforeend', '<meta name="ag" content="1">');
    document.body.insertAdjacentHTML('beforeend', `
<button class="ag-fab" id="agFab" title="${esc(st.status?.name || 'Asystent AI')} (Ctrl+${HOTKEY.toUpperCase()})"><span class="ag-fabav"><i class="ag-mono" id="agFabMono">${esc(mono())}</i><svg class="ag-spark" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5c.5 4.9 2.6 7 7.5 7.5v1c-4.9.5-7 2.6-7.5 7.5h-1c-.5-4.9-2.6-7-7.5-7.5V9c4.9-.5 7-2.6 7.5-7.5z"/></svg><i class="ag-dot" id="agDot" hidden></i></span><span class="ag-lbl"><b id="agFabLbl">${esc(st.status?.name || 'Asystent')}</b><small>Asystent AI</small></span></button>
<aside class="ag" id="ag" aria-label="Asystent AI">
  <div class="ag-hd">
    <button class="ag-ib" data-ag="list" title="Rozmowy i menu">${ic('menu')}</button>
    <i class="ag-av" id="agMono">${esc(mono())}</i><b><span id="agTitle">${esc(st.status?.name || 'Asystent AI')}</span><small id="agSub">${esc(st.status?.sub || 'Polkrys · RTM · panel · internet')}</small></b>
    <button class="ag-ib" data-ag="new" title="Nowa rozmowa">${ic('plus')}</button>
    <button class="ag-ib" data-ag="speak" title="Czytaj wszystkie odpowiedzi na głos (wł./wył.)">${ic('volOff')}</button>
    <button class="ag-ib" data-ag="settings" title="Imię i głos asystenta">${ic('gear')}</button>
    <button class="ag-ib" data-ag="wide" title="Szerzej / węziej">${ic('wide')}</button>
    <button class="ag-ib" data-ag="close" title="Zamknij">${ic('x')}</button>
  </div>
  <div class="ag-body" id="agBody"></div>
  <div class="ag-drop" aria-hidden="true"><b>Upuść tutaj</b><span>e-mail, plik, zdjęcie albo tekst</span></div>
  <div class="ag-sbar" id="agSbar" hidden>${ic('vol')}<b>Czytam na głos…</b><button type="button" class="ag-btn" data-ag="shush">${ic('stop')}<span>Zatrzymaj</span></button></div>
  <div class="ag-vbar" id="agVbar" hidden><i class="ag-vdot"></i><b id="agVtxt">Słucham…</b><button type="button" class="ag-btn" data-ag="vsend">Wyślij teraz</button><button type="button" class="ag-btn sec" data-ag="vcancel">Anuluj</button></div>
  <div class="ag-scr" id="agScr"></div>
  <div class="ag-pend" id="agPend"></div>
  <form class="ag-ft" id="agForm">
    <button type="button" class="ag-ib ag-att-b" data-ag="attach" title="Dołącz plik (e-mail, PDF, zdjęcie, Excel, Word), maks. 20 MB">${ic('clip')}<small>Plik</small></button>
    <button type="button" class="ag-ib ag-cam-b" data-ag="cam" title="Zdjęcie wizytówki, szyldu albo dokumentu – odczytam i zaproponuję dodanie firmy">${ic('cam')}<small>Zdjęcie</small></button>
    <input type="file" id="agCam" hidden accept="image/*" capture="environment">
    <button type="button" class="ag-ib ag-mic" data-ag="mic" title="Mów – wyślę sam po 5 s przerwy, odpowiedź przeczytam na głos">${ic('mic')}<small>Mów</small></button>
    <input type="file" id="agFile" multiple hidden accept=".msg,.eml,.pdf,.png,.jpg,.jpeg,.gif,.webp,.xlsx,.xlsm,.docx,.txt,.csv,.md,.json,application/pdf,image/*">
    <textarea id="agIn" rows="1" placeholder="Zapytaj o cokolwiek…"></textarea>
    <button class="ag-btn" id="agSend" title="Wyślij">${ic('send')}<small>Wyślij</small></button>
  </form>
</aside>`);
    if (IN_CRM) { $('#agFab').classList.add('ag-crm'); $('#ag').classList.add('ag-crm'); }
    applyLook(st.status?.look || localStorage.getItem('ag_look') || 'a');
    dragFab($('#agFab'));
    $('#ag').addEventListener('click', onClick);
    $('#agForm').addEventListener('submit', (e) => { e.preventDefault(); unlockSpeech(); send(); });
    const ta = $('#agIn');
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); unlockSpeech(); send(); } });
    ta.addEventListener('input', () => { grow(); if (vs) stopVoice(false); });
    // Enter w trakcie dyktowania = wyślij od razu (także gdy kursor jest na przycisku „Mów”)
    document.addEventListener('keydown', (e) => {
      if (!vs || e.key !== 'Enter' || e.shiftKey || e.isComposing || !document.body.classList.contains('ag-open')) return;
      if (e.target.closest?.('input,select,.ag-list,.ag-set') && e.target.id !== 'agIn') return;
      e.preventDefault(); e.stopPropagation(); unlockSpeech(); stopVoice(true);
    }, true);
    document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === HOTKEY) { e.preventDefault(); toggle(!document.body.classList.contains('ag-open')); } if (e.key === 'Escape' && document.body.classList.contains('ag-open') && !st.busy) toggle(false); });
    speakBtn();
    $('#agFile').addEventListener('change', (e) => { [...e.target.files].forEach(upload); e.target.value = ''; });
    // zdjęcie z aparatu: wizytówka / szyld → od razu prośba o dodanie firmy (można dopisać polecenie w polu)
    $('#agCam').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      await upload(f);
      const own = $('#agIn').value.trim(); $('#agIn').value = '';
      send(own || CAM_PROMPT);
    });
    badge(); setInterval(poll, 120000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { remember(); return; }
      if (st.busy && st.ctl) st.ctl.abort(); // zamrożone połączenie → dociągnij z serwera
      else if (st.conv && document.body.classList.contains('ag-open') && st.view === 'chat') resume();
      poll();
    });
    // powrót po przeładowaniu: to samo okno i ta sama rozmowa (do 30 min)
    try { const L = JSON.parse(localStorage.getItem('ag_last') || 'null'); if (L?.open && Date.now() - L.t < 30 * 60e3 && !new URLSearchParams(location.search).get('kris')) { toggle(true); if (L.conv) { st.conv = L.conv; resume(); } } } catch { /* brak */ }
    // powiadomienie z telefonu („Zadanie: …”) otwiera tę rozmowę
    const q = new URLSearchParams(location.search).get('kris');
    if (/^\d+$/.test(q || '')) { toggle(true); openConv(Number(q)); const u = new URL(location.href); u.searchParams.delete('kris'); history.replaceState(null, '', u); }
    $('#ag').addEventListener('paste', (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); fs.forEach(upload); } });
    dropZone();
    if ('speechSynthesis' in window) { speechSynthesis.getVoices(); speechSynthesis.addEventListener?.('voiceschanged', () => speechSynthesis.getVoices()); }
    $('#ag').classList.toggle('wide', st.wide);
    if (!('webkitSpeechRecognition' in window || 'SpeechRecognition' in window)) $('[data-ag=mic]').style.display = 'none';
  }
  const grow = () => { const t = $('#agIn'); t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 180)}px`; };
  function toggle(on) {
    document.body.classList.toggle('ag-open', on); remember();
    if (on) { scrShow(); if (!st.loaded) { st.loaded = true; hello(); if (st.speak) say(greeting()); } if (!matchMedia('(pointer:coarse)').matches) setTimeout(() => $('#agIn').focus(), 200); }
  }
  const body = () => $('#agBody');
  const scroll = () => { const b = body(); b.scrollTop = b.scrollHeight; };
  const aname = () => st.status?.name || 'Asystent AI';
  function mono() { return (st.status?.name || 'K').trim().charAt(0).toUpperCase(); }
  /** po zmianie imienia: nagłówek, przycisk, powitanie */
  /** przycisk można przesuwać: myszką od razu, na telefonie po przytrzymaniu (0,4 s); miejsce zapamiętane na tym urządzeniu */
  function dragFab(fab) {
    const KEY = 'ag_fab_pos';
    const place = () => {
      let p = null; try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
      if (!p) { fab.style.left = fab.style.top = fab.style.right = fab.style.bottom = ''; return; }
      const w = fab.offsetWidth || 70; const h = fab.offsetHeight || 80;
      const x = Math.min(Math.max(4, p.x * innerWidth), innerWidth - w - 4); const y = Math.min(Math.max(4, p.y * innerHeight), innerHeight - h - 4);
      Object.assign(fab.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
    };
    // przycisk nie zasłania innych przycisków: gdy pod nim coś jest, odsuwa się w górę (albo w bok) i sam wraca
    const HIT = 'a[href],button,input,select,textarea,summary,label,[role=button],[contenteditable=true]';
    const taken = (x, y, w, h) => {
      for (const [dx, dy] of [[.5, .5], [.02, .02], [.98, .02], [.02, .98], [.98, .98], [.5, .02], [.5, .98], [.02, .5], [.98, .5]]) {
        const el = document.elementsFromPoint(x + w * dx, y + h * dy).find((q) => !fab.contains(q));
        if (el?.closest(HIT)) return true;
      }
      return false;
    };
    const dodge = () => {
      if (st0 || document.hidden || document.body.classList.contains('ag-open') || fab.matches(':hover') || !fab.offsetWidth) return;
      place();
      const r = fab.getBoundingClientRect(); const { width: w, height: h } = r;
      if (!taken(r.left, r.top, w, h)) return;
      const right = r.left + w / 2 > innerWidth / 2;
      for (const side of [0, w + 12]) for (let up = side ? 0 : 14; up < innerHeight * .6; up += 14) {
        const x = right ? r.left - side : r.left + side; const y = r.top - up;
        if (y < 60 || x < 4 || x + w > innerWidth - 4) break;
        if (!taken(x, y, w, h)) { Object.assign(fab.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' }); return; }
      }
    };
    let dt = 0; const later = (ms) => { clearTimeout(dt); dt = setTimeout(dodge, ms); };
    addEventListener('scroll', () => later(250), { capture: true, passive: true }); addEventListener('hashchange', () => later(400));
    document.addEventListener('click', () => later(450)); setInterval(dodge, 2000); later(600);
    place(); addEventListener('resize', () => { place(); later(250); });
    let st0 = null; let moved = false; let timer = 0;
    const start = (e) => {
      if (e.button > 0) return;
      const r = fab.getBoundingClientRect();
      st0 = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, on: e.pointerType === 'mouse' };
      moved = false;
      if (st0.on) { try { fab.setPointerCapture(e.pointerId); } catch {} }
      if (!st0.on) timer = setTimeout(() => { if (st0) { st0.on = true; fab.classList.add('ag-drag'); navigator.vibrate?.(30); } }, 400);
    };
    const move = (e) => {
      if (!st0 || e.pointerId !== st0.id) return;
      const far = Math.hypot(e.clientX - st0.x, e.clientY - st0.y) > 6;
      if (!st0.on) { if (far) { clearTimeout(timer); st0 = null; } return; } // na telefonie zwykłe przewinięcie strony
      if (!moved && !far) return;
      if (!moved) { moved = true; fab.classList.add('ag-drag'); try { fab.setPointerCapture(e.pointerId); } catch {} }
      e.preventDefault();
      const w = fab.offsetWidth; const h = fab.offsetHeight;
      const x = Math.min(Math.max(4, e.clientX - st0.dx), innerWidth - w - 4); const y = Math.min(Math.max(4, e.clientY - st0.dy), innerHeight - h - 4);
      Object.assign(fab.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
    };
    const end = (e) => {
      if (!st0 || e.pointerId !== st0.id) return;
      clearTimeout(timer); const held = st0.on && e.pointerType !== 'mouse'; st0 = null; fab.classList.remove('ag-drag');
      if (moved || held) {
        const r = fab.getBoundingClientRect();
        if (moved) localStorage.setItem(KEY, JSON.stringify({ x: r.left / innerWidth, y: r.top / innerHeight }));
        fab.dataset.skip = '1'; setTimeout(() => delete fab.dataset.skip, 50);
      }
    };
    fab.addEventListener('pointerdown', start);
    // pierwsze dotknięcie gdziekolwiek odblokowuje odtwarzacz naturalnego głosu
    for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => unlockSpeech(), { once: true, capture: true });
    fab.addEventListener('pointermove', move);
    fab.addEventListener('pointerup', end); fab.addEventListener('pointercancel', (e) => { clearTimeout(timer); if (st0 && e.pointerId === st0.id) { st0 = null; fab.classList.remove('ag-drag'); } });
    fab.addEventListener('contextmenu', (e) => e.preventDefault());
    fab.addEventListener('touchmove', (e) => { if (st0 && st0.on) e.preventDefault(); }, { passive: false }); // po przytrzymaniu palec przesuwa przycisk, nie stronę
    fab.addEventListener('click', (e) => { if (fab.dataset.skip) { e.preventDefault(); return; } toggle(true); });
    fab.addEventListener('dblclick', () => { localStorage.removeItem(KEY); place(); });
  }
  function rename() {
    if (st.status?.look) applyLook(st.status.look);
    $('#agMono').textContent = mono(); $('#agFabMono').textContent = mono(); $('#agFabLbl').textContent = aname();
    $('#agFab').title = `${aname()} (Ctrl+${HOTKEY.toUpperCase()})`; if (!st.conv && st.view === 'chat') hello();
  }
  const setTitle = (t) => { $('#agTitle').textContent = t || aname(); };

  /** powitanie po imieniu z konta panelu, zależne od pory dnia */
  function greeting() {
    const h = new Date().getHours(); const first = st.status?.user?.first;
    const hi = h >= 5 && h < 10 ? 'Dzień dobry' : h >= 18 || h < 5 ? 'Dobry wieczór' : 'Cześć';
    return first ? `${hi}, ${first}! W czym mogę Ci dzisiaj pomóc?` : `${hi}! W czym mogę pomóc?`;
  }
  function hello() {
    st.conv = null; st.view = 'chat'; setTitle(); $('.ag-list')?.remove();
    const s = st.status;
    body().innerHTML = `<div class="ag-hello"><h3>${esc(greeting())}</h3>
      ${s?.name ? `Jestem ${esc(s.name)}. ` : ''}${esc(s?.intro || 'Widzę oba CRM-y (Polkrys i RTM), dane panelu, pliki i internet. Zmiany najpierw pokazuję do zatwierdzenia.')}
      ${s?.readOnly ? '<div class="ag-res" style="margin-top:8px">Masz konto „Tylko podgląd” – mogę odpowiadać na pytania, ale nie proponuję zmian.</div>' : ''}
      ${s && !s.enabled ? `<div class="ag-err" style="margin-top:10px">${s.error ? esc(s.error) : IN_CRM ? 'Asystent nie jest jeszcze skonfigurowany w Panelu centralnym (klucz AI).' : 'Asystent nie jest jeszcze skonfigurowany: brak <b>ANTHROPIC_API_KEY</b> w pliku .env panelu (instrukcja w INSTRUKCJA.txt).'}</div>` : ''}
      <div class="ag-sug">${(s?.suggestions || SUG0).map((x) => `<button data-sug="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`;
  }

  /* ---------- renderowanie ---------- */
  /* szkic e-maila: „Kopiuj” bierze samą treść (bez „Klient / Do / Temat”), do wklejenia w Outlooku czy Gmailu */
  const mailTxt = new Map();
  async function copyMail(btn) {
    const t = mailTxt.get(btn.dataset.id); if (!t) return; let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch {
      const x = document.createElement('textarea'); x.value = t; x.readOnly = true; x.style.cssText = 'position:fixed;top:0;left:0;opacity:0'; document.body.appendChild(x); x.select(); x.setSelectionRange(0, t.length);
      try { ok = document.execCommand('copy'); } catch { /* */ } x.remove();
    }
    btn.textContent = ok ? 'Skopiowano' : 'Nie udało się'; setTimeout(() => { btn.textContent = 'Kopiuj'; }, 2000);
  }
  const actHtml = (a) => {
    if (a.mailBody) mailTxt.set(String(a.id), a.mailBody);
    const cp = a.mailBody ? `<button class="ag-btn sec" data-ag="mailcopy" data-id="${a.id}">Kopiuj</button>` : '';
    const stTxt = { pending: '', running: `${ic('clock')} Wykonuję…`, done: `${ic('check')} Wykonano${a.result ? `: ${esc(noEmo(a.result))}` : ''}`, error: `${ic('alert')} Błąd: ${esc(noEmo(a.result))}`, cancelled: `${ic('x')} Anulowano` }[a.status] || esc(a.status);
    return `<div class="ag-act ${a.status}" data-act="${a.id}"><h5><span class="ag-acti">${ic(ACT_IC[a.tool] || 'task')}</span>${esc(noEmo(a.label))} <small>#${a.id}</small></h5><pre>${esc(noEmo(a.summary))}</pre>
      ${filesHtml(a.files)}${a.status === 'pending' ? `<div class="ag-btns"><button class="ag-btn" data-run="${a.id}">${a.mail ? 'Otwórz e-mail' : 'Wykonaj'}</button>${cp}<button class="ag-btn sec" data-cancel="${a.id}">Anuluj</button></div>` : `<div class="ag-res">${stTxt}</div>${cp ? `<div class="ag-btns">${a.status === 'done' && window.krisMail ? `<button class="ag-btn sec" data-ag="mail" data-cid="${a.mail}">Otwórz e-mail</button>` : ''}${cp}</div>` : ''}`}</div>`;
  };
  const putAct = (a) => { const old = body().querySelector(`[data-act="${a.id}"]`); if (old) old.outerHTML = actHtml(a); else body().insertAdjacentHTML('beforeend', actHtml(a)); };
  /** szkic e-maila zapisany → okno e-maila w CRM-ie; okno Krisa się chowa, żeby go nie zasłaniać */
  const openMail = (cid) => { if (!window.krisMail) return; toggle(false); window.krisMail(Number(cid)).catch((x) => alert(x.message)); };
  /* podgląd ekranu CRM-u (kris-view.js): osoba widzi, co Kris wie o ekranie, i może to wyłączyć */
  const scrOn = () => !!window.krisScreen && localStorage.getItem('ag_screen') !== '0';
  const scr = () => { if (!scrOn()) return null; try { return window.krisScreen(); } catch { return null; } };
  function scrShow() {
    const el = $('#agScr'); if (!el || !window.krisScreen) return; const s = scr(); const c = s?.clients;
    const t = !scrOn() ? 'Podgląd ekranu wyłączony' : `Widzę: ${s?.mail ? 'e-mail · ' : ''}${c?.length ? c.map((x) => x.name).join(', ') : s?.offer?.client ? `oferta · ${s.offer.client}` : s?.selected ? `zaznaczeni klienci (${s.selected.length})` : s?.section || 'CRM'}`;
    const h = `<span title="${esc(t)}">${esc(t)}</span><button type="button" data-ag="screen">${scrOn() ? 'Wyłącz' : 'Włącz'}</button>`; if (el.dataset.t !== t) { el.dataset.t = t; el.innerHTML = h; }
  }
  setInterval(() => { if (document.body.classList.contains('ag-open')) scrShow(); }, 1000);
  const toolsHtml = (t) => (t && t.length ? `<div class="ag-tools">${[...new Set(t)].map((x) => `<span class="ag-chip">${esc(noEmo(x))}</span>`).join('')}</div>` : '');

  async function openConv(id, quiet) {
    setTimeout(poll, 800);
    st.view = 'chat'; $('.ag-list')?.remove(); st.loaded = true; remember();
    if (!quiet) body().innerHTML = '<div class="ag-think"><i></i><i></i><i></i></div>';
    try {
      const j = await api(`/api/agent/convs/${id}`);
      st.conv = j.conv.id; setTitle(j.conv.title);
      body().innerHTML = j.items.map((x) => (x.role === 'user' ? `<div class="ag-m ag-u">${attHtml(x.files)}${esc(x.text)}</div>`
        : x.role === 'action' ? actHtml(x.action) : `<div class="ag-m ag-a">${toolsHtml(x.tools)}${md(x.text)}${filesHtml(x.files)}${x.text.trim() ? SAY_BTN : ''}</div>`)).join('')
        + (j.conv.full ? '<div class="ag-err">Ta rozmowa jest już bardzo długa. Zacznij nową (przycisk +), żeby asystent działał szybko.</div>' : '')
        + (j.conv.busy ? '<div class="ag-m ag-a ag-wait"><small>Kris jeszcze pracuje – odpowiedź pojawi się tutaj…</small><div class="ag-think"><i></i><i></i><i></i></div></div>' : '');
      scroll();
      return j;
    } catch (e) { if (!quiet) body().innerHTML = `<div class="ag-err">${esc(e.message)}</div>`; return null; }
  }
  /* Telefon zamraża stronę po zminimalizowaniu – połączenie się urywa, ale Kris kończy pracę na serwerze.
     Po powrocie dociągamy rozmowę z serwera (co 3 s, aż Kris skończy). */
  async function resume() {
    if (!st.conv || st.resuming) return;
    st.resuming = true;
    try {
      for (let i = 0; i < 200; i++) {
        const j = await openConv(st.conv, true);
        if (j?.conv.busy) (st.queue || []).forEach(queued); // odświeżenie rozmowy usuwa dymki czekających wiadomości
        if (!j || !j.conv.busy) {
          if (j && st.queue?.length) { setTimeout(sendQueued, 50); break; }
          if (j && st.lostVoice) { const a = lastAnswer(); if (a) say(a, preset(), st.car ? listenOn : null, st.car ? 'car' : 'auto'); }
          break;
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
    } finally { st.resuming = false; st.lostVoice = false; }
  }
  /* wiadomości wpisane w trakcie odpowiedzi: czekają i wychodzą po kolei */
  function queued(text) { body().insertAdjacentHTML('beforeend', `<div class="ag-m ag-u ag-q">${esc(text)}<small>wyślę po odpowiedzi</small></div>`); scroll(); }
  function sendQueued() { if (st.busy || !st.queue?.length) return; body().querySelector('.ag-q')?.remove(); send(st.queue.shift()); }
  /* tryb jazdy: po odpowiedzi słucham dalej */
  function listenOn() { if (!st.busy && !vs && document.body.classList.contains('ag-open')) startVoice(); }
  // okno i rozmowa zostają otwarte także po przeładowaniu aplikacji przez telefon
  function remember() { try { localStorage.setItem('ag_last', JSON.stringify({ open: document.body.classList.contains('ag-open'), conv: st.conv, t: Date.now() })); } catch { /* brak miejsca */ } }

  /* ---------- zużycie i limit kosztu ---------- */
  const PER = { day: 'dzisiaj', week: 'w tym tygodniu', month: 'w tym miesiącu' };
  const money = (usd, pln) => `${usd.toFixed(2).replace('.', ',')} USD <small>(ok. ${(usd * (pln || 4)).toFixed(2).replace('.', ',')} zł)</small>`;
  const tokTxt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} mln` : n >= 1e3 ? `${Math.round(n / 1e3)} tys.` : String(n));
  function usageHtml(u, compact) {
    if (!u) return '';
    const pct = u.limit > 0 ? Math.min(100, Math.round((u.used / u.limit) * 100)) : 0;
    const lvl = pct >= 100 ? 'full' : pct >= 80 ? 'warn' : '';
    const reset = new Date(u.to).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
    return `<div class="ag-use ${lvl} ${compact ? 'cmp' : ''}">
      <div class="ag-use-t"><b>Twoje zużycie ${PER[u.period] || ''}</b><span>${money(u.used, u.pln)}</span></div>
      ${u.limit > 0 ? `<div class="ag-use-bar"><i style="width:${pct}%"></i></div>
      <div class="ag-use-s"><span>Limit: ${money(u.limit, u.pln)}</span><span>${pct >= 100 ? 'wyczerpany' : `zostało ${money(Math.max(0, u.limit - u.used), u.pln)}`}</span></div>`
    : '<div class="ag-use-s"><span>Bez limitu</span></div>'}
      ${compact ? '' : `<div class="ag-use-s"><span>${tokTxt(u.tokens)} tokenów · ${u.calls} zapytań do AI</span><span>${u.limit > 0 ? `odnowi się ${reset}` : ''}</span></div>`}
    </div>`;
  }

  async function showList() {
    if ($('.ag-list')) { $('.ag-list').remove(); return; }
    const wrap = document.createElement('div'); wrap.className = 'ag-list'; wrap.innerHTML = '<div class="ag-think"><i></i><i></i><i></i></div>';
    $('#ag').appendChild(wrap);
    try {
      const [list, stt] = await Promise.all([api('/api/agent/convs'), api('/api/agent/status').catch(() => null)]);
      if (stt) st.status = { ...st.status, ...stt };
      const d = (ms) => new Date(ms).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
      wrap.innerHTML = `${usageHtml(st.status?.usage, true)}<button class="ag-c" data-ag="new">${ic('plus')}<span>Nowa rozmowa</span></button>
        <button class="ag-c" data-ag="settings">${ic('gear')}<span>Ustawienia: imię, głos, tryb jazdy, zadania, pamięć</span></button>
        ${st.status?.adminSettings ? `<button class="ag-c" data-ag="admin">${ic('gear')}<span>Ustawienia administratora: model, limity wyszukiwań</span></button>` : ''}
        ${st.status?.voiceAdmin ? `<button class="ag-c" data-ag="voices">${ic('gear')}<span>Głos Krisa (ElevenLabs)</span></button>` : ''}
        ${st.status?.apolloAdmin ? `<button class="ag-c" data-ag="apollo">${ic('gear')}<span>Apollo – licencje i kredyty</span></button>` : ''}
        ${st.status?.canManage ? `<button class="ag-c" data-ag="access">${ic('users')}<span>Dostęp do asystenta (kto i jaki poziom)</span></button>` : ''}
        ${st.status?.log ? `<button class="ag-c" data-ag="log">${ic('book')}<span>Dziennik wykonanych akcji</span></button>` : ''}
        ${st.status?.email && st.status?.report && !st.status?.readOnly ? `<button class="ag-c" data-ag="report">${ic('chart')}<span>Raport tygodniowy teraz (e-mail)</span></button>` : ''}
        <h4>Rozmowy</h4>${list.length ? list.map((c) => `<button class="ag-c ${c.id === st.conv ? 'cur' : ''} ${c.unread ? 'unread' : ''}" data-conv="${c.id}"><span>${c.unread ? '<i class="ag-new">nowe</i> ' : ''}${esc(noEmo(c.title) || 'Rozmowa')}</span><small>${d(c.updatedAt)}</small><i class="ag-ib" data-del="${c.id}" title="Usuń">${ic('trash')}</i></button>`).join('') : '<p class="ag-hello" style="padding:0 10px">Brak rozmów.</p>'}`;
    } catch (e) { wrap.innerHTML = `<div class="ag-err">${esc(e.message)}</div>`; }
  }
  async function showLog() {
    $('.ag-list')?.remove(); st.view = 'log'; setTitle('Dziennik akcji asystenta');
    try {
      const rows = await api('/api/agent/log');
      body().innerHTML = rows.length ? `<table class="ag-log">${rows.map((r) => `<tr><td style="white-space:nowrap">${new Date(r.at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}</td><td><b>${esc(r.action.split('\n')[0])}</b><br>${esc(r.result)}${r.prompt ? `<br><small style="color:var(--mut)">„${esc(r.prompt.slice(0, 140))}”</small>` : ''}</td></tr>`).join('')}</table>` : '<p class="ag-hello">Asystent nie wykonał jeszcze żadnej akcji.</p>';
    } catch (e) { body().innerHTML = `<div class="ag-err">${esc(e.message)}</div>`; }
  }

  /** administrator CRM-u: kto ma asystenta i na jakim poziomie */
  async function showAccess() {
    $('.ag-list')?.remove(); st.view = 'access'; setTitle('Dostęp do asystenta');
    body().innerHTML = '<div class="ag-think"><i></i><i></i><i></i></div>';
    try {
      const j = await api('/api/kris/access');
      const opt = (u) => `<select data-lvl="${u.id}" style="max-width:100%"><option value="">Domyślny (${u.admin ? 'administrator: rozszerzony' : 'brak'})</option>${j.levels.map((l) => `<option value="${l.key}" ${u.set === l.key ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>`;
      body().innerHTML = `<div class="ag-hello" style="padding-bottom:6px"><b>Poziomy:</b> <b>Brak</b> – nie widzi asystenta; <b>Podstawowy</b> – wszystko, co dotyczy pracy w CRM-ie i sprzedaży (dane, które ta osoba widzi w CRM-ie, dodawanie klientów, oferty, spotkania, e-maile; internet i media społecznościowe tylko do szukania i sprawdzania klientów), bez innych tematów; <b>Rozszerzony</b> – rozmowa na każdy temat, oba CRM-y, pliki i internet (dla kierownictwa). Zmiana działa od następnego pytania.</div>
        <table class="ag-log">${j.users.map((u) => `<tr><td><b>${esc(u.name)}</b><br><small style="color:var(--mut)">${esc(u.login)}${u.admin ? ' · administrator' : ''}</small></td><td style="width:48%">${opt(u)}</td></tr>`).join('')}</table>`;
      body().querySelectorAll('[data-lvl]').forEach((sel) => sel.addEventListener('change', async () => {
        sel.disabled = true;
        try { await api(`/api/kris/access/${sel.dataset.lvl}`, { method: 'PUT', body: JSON.stringify({ level: sel.value }) }); } catch (x) { alert(x.message); }
        sel.disabled = false;
      }));
    } catch (e) { body().innerHTML = `<div class="ag-err">${esc(e.message)}</div>`; }
  }

  /** administrator panelu: ustawienia Krisa dla całej firmy (panel i oba CRM-y) */
  /* Głosy ElevenLabs (administrator panelu albo Polkrys CRM): głos firmy + głosy, z których każdy wybiera swój */
  /** przycisk „Znajdź osoby (Apollo)” na karcie klienta widzi tylko osoba z licencją */
  const markApollo = () => { document.documentElement.classList.toggle('has-apollo', !!st.status?.apollo); document.documentElement.classList.toggle('has-finder', !!st.status?.finder); };
  /** administrator: komu przydzielono licencje Apollo, limit kredytów */
  async function showApollo(data) {
    $('.ag-list')?.remove(); st.view = 'apollo'; setTitle('Apollo');
    let j = data;
    if (!j) { body().innerHTML = '<div class="ag-think"><i></i><i></i><i></i></div>'; try { j = await api('/api/agent/apollo/access'); } catch (x) { body().innerHTML = `<div class="ag-set"><p class="ag-hello">${esc(x.message)}</p></div>`; return; } }
    body().innerHTML = `<div class="ag-set">
      <div class="ag-hello" style="padding-bottom:4px">Apollo znajduje osoby decyzyjne w firmach: stanowisko, służbowy e-mail, telefon. Korzystasz z tego w rozmowie z asystentem i na karcie klienta.</div>
      ${j.key ? '' : '<p class="ag-hello" style="color:var(--err,#b42318)">Brakuje klucza Apollo. W Apollo: Settings → Integrations → API Keys → nowy klucz typu master. Wpisz go w pliku .env panelu jako APOLLO_API_KEY i uruchom panel ponownie. Nie wklejaj klucza na czacie.</p>'}
      <h4>Kredyty w tym miesiącu</h4>
      <p class="ag-hello">Wykorzystano <b>${j.used}</b> z <b>${j.limit}</b>. Szukanie osób 0, szukanie firm 1, e-mail 1, telefon komórkowy dodatkowo 8.</p>
      <label class="ag-adm"><span><b>Miesięczny limit kredytów</b><small>Dla całej firmy. Po przekroczeniu asystent nic nie pobiera. 0 = blokada.</small></span><input type="number" id="agApLim" min="0" max="1000000" step="1" value="${j.limit}" inputmode="numeric"></label>
      <h4>Licencje (${j.taken} z ${j.seats})</h4>
      <label class="ag-adm"><span><b>Wykupione licencje</b><small>Tyle, ile osób masz opłaconych w Apollo.</small></span><input type="number" id="agApSeats" min="0" max="500" step="1" value="${j.seats}" inputmode="numeric"></label>
      <p class="ag-hello">Regulamin Apollo sprzedaje licencje na osobę i zabrania ich współdzielenia, także na zmianę. Zaznacz tylko osoby, które mają własną licencję. Konta tej samej osoby w kilku programach liczą się jako jedna.</p>
      ${j.people.map((p) => `<label class="ag-vo ${p.on ? 'cur' : ''}"><input type="checkbox" data-apo="${esc(p.owner)}" ${p.on ? 'checked' : ''}><span><b>${esc(p.name)}</b><small>${p.on ? `ma licencję · ${p.used} kredytów w tym miesiącu` : p.used ? `${p.used} kredytów w tym miesiącu` : 'bez dostępu'}</small></span></label>`).join('')}
    </div>`;
    const save = async (b, msg) => {
      const y = body().scrollTop;
      try { const r = await api('/api/agent/apollo/access', { method: 'POST', body: JSON.stringify(b) }); st.status = { ...st.status, ...(await api('/api/agent/status')) }; markApollo(); if (st.view === 'apollo') { showApollo(r); body().scrollTop = y; } flash(msg); } catch (x) { flash(x.message); if (st.view === 'apollo') { showApollo(j); body().scrollTop = y; } }
    };
    const num = (el) => (/^\d+$/.test(el.value.trim()) ? Number(el.value) : -1);
    $('#agApLim').addEventListener('change', (e) => save({ limit: num(e.target) }, 'Limit kredytów zapisany'));
    $('#agApSeats').addEventListener('change', (e) => save({ seats: num(e.target) }, 'Liczba licencji zapisana'));
    body().querySelectorAll('[data-apo]').forEach((c) => c.addEventListener('change', () => save({ owner: c.dataset.apo, on: c.checked }, c.checked ? 'Dostęp do Apollo włączony' : 'Dostęp do Apollo wyłączony')));
  }
  async function showVoices() {
    $('.ag-list')?.remove(); st.view = 'voices'; setTitle('Głos Krisa');
    body().innerHTML = '<div class="ag-think"><i></i><i></i><i></i></div>';
    let j;
    try { j = await api('/api/agent/admin-voices'); } catch (x) { body().innerHTML = `<div class="ag-set"><p class="ag-hello">${esc(x.message)}</p></div>`; return; }
    const info = (v) => [v.gender === 'male' ? 'męski' : v.gender === 'female' ? 'damski' : '', v.lang, v.desc, v.category === 'premade' ? 'gotowy' : v.category === 'cloned' ? 'sklonowany' : v.category === 'professional' ? 'profesjonalny' : v.category === 'generated' ? 'wygenerowany' : ''].filter(Boolean).join(' · ');
    // moje głosy = zapisana lista administratora (+ obecny głos, jeśli go na niej nie ma)
    const mine = (j.list || []).map((x) => ({ ...x }));
    if (j.company && !mine.some((v) => v.id === j.company)) mine.unshift({ id: j.company, name: (j.el.find((v) => v.id === j.company)?.name) || 'Obecny głos' });
    let active = j.company || mine[0]?.id || '';
    let expr = Number.isInteger(j.expr) ? j.expr : 50; let emo = j.emotions !== false;
    const exTxt = (n) => (n < 25 ? 'Spokojny – równy, rzeczowy ton' : n < 70 ? 'Naturalny – lekkie emocje' : 'Żywy – wyraźne emocje i charakter');
    const keep = () => body().querySelectorAll('[data-vrow]').forEach((r) => { const m = mine.find((x) => x.id === r.dataset.vrow); if (m) m.name = r.querySelector('[data-vname]').value.trim() || m.name; });
    const draw = () => {
      const rest = j.el.filter((v) => !mine.some((m) => m.id === v.id));
      body().innerHTML = `<div class="ag-set">
      <div class="ag-hello" style="padding-bottom:4px">Kris mówi do wszystkich <b>jednym głosem</b> – tym zaznaczonym. Trzymaj tu kilka swoich głosów i przełączaj między nimi, kiedy chcesz. Użytkownicy nie wybierają głosu.</div>
      ${j.elError ? `<p class="ag-hello" style="color:var(--err,#b42318)">${esc(j.elError)}</p>` : ''}
      <h4>Moje głosy (${mine.length} z ${j.max})</h4>
      ${mine.length ? mine.map((v) => `<div class="ag-vo ${active === v.id ? 'cur' : ''}" data-vrow="${esc(v.id)}" style="flex-wrap:wrap;gap:8px">
        <input type="radio" name="agCompany" value="${esc(v.id)}" ${active === v.id ? 'checked' : ''} aria-label="Używany głos">
        <span style="flex:1;min-width:150px"><input data-vname value="${esc(v.name)}" maxlength="40" style="width:100%;font-weight:600"><small>${j.company === v.id ? 'używany teraz · ' : active === v.id ? 'wybrany – zapisuję… · ' : ''}${esc(v.id)}</small></span>
        <button type="button" class="ag-btn sec" data-vtry="${esc(v.id)}">Posłuchaj</button>
        <button type="button" class="ag-ib" data-vdel="${esc(v.id)}" title="Usuń z moich głosów">${ic('trash')}</button></div>`).join('') : '<p class="ag-hello">Nie masz jeszcze zapisanych głosów – dodaj je niżej.</p>'}
      <h4>Ekspresja głosu</h4>
      <div class="ag-vo cur" style="flex-direction:column;align-items:stretch;gap:6px">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><b id="agExprT">${exTxt(expr)}</b><span id="agExprN" style="font-variant-numeric:tabular-nums">${expr}%</span></div>
        <input type="range" id="agExpr" min="0" max="100" step="5" value="${expr}" aria-label="Ekspresja głosu" style="width:100%;accent-color:var(--ag-acc,#1f3b73);height:28px">
        <div style="display:flex;justify-content:space-between;font-size:12px;opacity:.7"><span>spokojny</span><span>naturalny</span><span>żywy</span></div></div>
      <label class="ag-vo ${emo ? 'cur' : ''}" style="margin-top:6px"><input type="checkbox" id="agEmo" ${emo ? 'checked' : ''}><span><b>Automatyczne emocje</b><small>${j.tags ? 'ton dopasowany do treści: radośnie przy „gotowe, zapisane”, z troską przy zaległościach i problemach, ciepło przy powitaniu' : 'wymaga modelu v4, v4 Turbo albo v3 (ustawienia administratora → model głosu)'}</small></span></label>
      <p class="ag-hello" style="padding:2px 0 6px">Zmiany głosu, suwaka i emocji zapisują się od razu. „Posłuchaj” gra głos z ustawioną ekspresją.</p>
      <label class="ag-adm" style="display:block;margin-top:10px"><span><b>Dodaj głos po ID</b><small>„nazwa: ID”, np. „Oskar – ciepły męski: AbCd1234EfGh5678IjKl” (ElevenLabs → ⋯ → „Kopiuj ID głosu”).</small></span><div style="display:flex;gap:8px"><input id="agVadd" placeholder="nazwa: ID" maxlength="90" autocapitalize="off" spellcheck="false" style="flex:1"><button type="button" class="ag-btn sec" id="agVaddBt">Dodaj</button></div></label>
      <div class="ag-row" style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 4px"><button class="ag-btn" id="agVsave">Zapisz</button></div>
      ${rest.length ? `<h4>Z konta ElevenLabs („Moje Głosy”)</h4>${rest.map((v) => `<div class="ag-vo" style="flex-wrap:wrap;gap:8px"><span style="flex:1;min-width:150px"><b>${esc(v.name)}</b><small>${esc(info(v) || v.id)}</small></span>
        <button type="button" class="ag-btn sec" data-vtry="${esc(v.id)}" data-vnm="${esc(v.name)}">Posłuchaj</button><button type="button" class="ag-btn sec" data-vpick="${esc(v.id)}">Dodaj</button></div>`).join('')}` : ''}
    </div>`;
      body().querySelectorAll('input[name=agCompany]').forEach((r) => r.addEventListener('change', () => { keep(); active = r.value; draw(); save(); }));
      $('#agExpr').addEventListener('change', () => save());
      $('#agExpr').addEventListener('input', (e) => { expr = Number(e.target.value); $('#agExprT').textContent = exTxt(expr); $('#agExprN').textContent = `${expr}%`; });
      $('#agEmo').addEventListener('change', (e) => { emo = e.target.checked; e.target.closest('label').classList.toggle('cur', emo); save(); });
      body().querySelectorAll('[data-vdel]').forEach((bt) => bt.addEventListener('click', (e) => { e.preventDefault(); keep(); const i = mine.findIndex((x) => x.id === bt.dataset.vdel); if (i >= 0) mine.splice(i, 1); if (active === bt.dataset.vdel) active = mine[0]?.id || ''; draw(); }));
      body().querySelectorAll('[data-vpick]').forEach((bt) => bt.addEventListener('click', (e) => {
        e.preventDefault(); keep(); if (mine.length >= j.max) { flash(`Najwyżej ${j.max} głosów`); return; }
        const v = j.el.find((x) => x.id === bt.dataset.vpick); mine.push({ id: v.id, name: v.name.slice(0, 40) }); if (!active) active = v.id; draw(); flash('Dodano – kliknij Zapisz');
      }));
      $('#agVaddBt').onclick = (e) => {
        e.preventDefault(); keep(); const add = $('#agVadd').value.trim();
        const m = add.match(/^(.*?)[\s:=|–-]+([A-Za-z0-9]{10,40})$/) || (add.match(/^([A-Za-z0-9]{10,40})$/) && ['', 'Głos', add]);
        if (!m) { flash('Wpisz „nazwa: ID”'); return; }
        if (mine.some((x) => x.id === m[2])) { flash('Ten głos już jest'); return; }
        if (mine.length >= j.max) { flash(`Najwyżej ${j.max} głosów`); return; }
        mine.push({ id: m[2], name: (m[1].trim() || 'Głos').slice(0, 40) }); if (!active) active = m[2]; draw(); flash('Dodano – kliknij Zapisz');
      };
      body().querySelectorAll('[data-vtry]').forEach((bt) => bt.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation(); unlockSpeech(); shush(); st.elTry = bt.dataset.vtry; st.elExpr = { expr, emotions: emo };
        const nm = bt.dataset.vnm || bt.closest('[data-vrow]')?.querySelector('[data-vname]')?.value || '';
        say(`Dzień dobry, tu ${nm.split(/[–-]/)[0].trim() || 'Kris'}. Gotowe, oferta zapisana! Uwaga, jeden klient ma fakturę po terminie. Czy przypomnieć mu o płatności?`, null, () => { st.elTry = null; st.elExpr = null; }, 'read');
        setTimeout(() => { st.elTry = null; st.elExpr = null; }, 15000);
      }));
      $('#agVsave').onclick = () => save();
    };
    const save = async () => {
      keep(); if (!active) { flash('Dodaj i zaznacz głos'); return; }
      try {
        await api('/api/agent/admin-voices', { method: 'POST', body: JSON.stringify({ list: mine, company: active, expr, emotions: emo }) });
        st.status = await api('/api/agent/status'); j.company = active; j.list = mine.map((x) => ({ ...x }));
        flash(`Zapisano – Kris mówi teraz głosem: ${mine.find((x) => x.id === active)?.name || 'wybranym'}`); const y = body().scrollTop; draw(); body().scrollTop = y;
      } catch (x) { flash(x.message); }
    };
    draw();
  }
  async function showAdmin() {
    $('.ag-list')?.remove(); st.view = 'admin'; setTitle('Ustawienia administratora');
    body().innerHTML = '<div class="ag-think"><i></i><i></i><i></i></div>';
    try {
      const j = await api('/api/agent/admin-settings');
      const mn = (m) => esc(String(m).replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/^./, (c) => c.toUpperCase()));
      const num = (k, label, hint) => `<label class="ag-adm"><span><b>${label}</b><small>${hint} Domyślnie ${j.def[k]}.</small></span><input type="number" min="1" max="30" step="1" data-k="${k}" value="${j[k]}" inputmode="numeric"></label>`;
      body().innerHTML = `<div class="ag-set"><div class="ag-hello" style="padding-bottom:4px">Te ustawienia działają dla wszystkich: w panelu i w obu CRM-ach. Zmiana obowiązuje od następnego pytania.</div>
        <h4>Model AI</h4>
        ${j.canRoute ? `<label class="ag-vo ${j.routing ? 'cur' : ''}"><input type="checkbox" data-k="routing" ${j.routing ? 'checked' : ''}><span><b>Automatyczny wybór modelu</b><small>Zaczyna ${mn(j.modelFast)} (taniej, szybciej), a trudne zadania – analizy, strategię, negocjacje, umowy – sam przekazuje do ${mn(j.model)}. Wyłączone: zawsze ${mn(j.model)} – lepiej, ale ok. 2× drożej.</small></span></label>` : `<div class="ag-hello">Model: ${mn(j.model)} (w .env oba modele są takie same, więc automatyczny wybór jest niedostępny).</div>`}
        <label class="ag-adm"><span><b>Staranność myślenia</b><small>Niska – szybciej i taniej, wysoka – dokładniej, ale wolniej i drożej. Domyślnie ${j.def.effort === 'low' ? 'niska' : j.def.effort === 'high' ? 'wysoka' : 'średnia'}.</small></span>
          <select data-k="effort">${[['low', 'Niska'], ['medium', 'Średnia'], ['high', 'Wysoka']].map(([v, t]) => `<option value="${v}" ${j.effort === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <h4>Limity na jedno pytanie (1–30)</h4>
        <div class="ag-hello" style="padding:0 0 4px">Każde wyszukiwanie to ok. 1 cent plus czytanie wyników przez AI. Wyższy limit – więcej wyników, ale droższe pytania.</div>
        ${num('web_searches', 'Wyszukiwania w internecie', 'W zwykłej rozmowie.')}
        ${num('web_fetches', 'Otwarcia stron', 'W zwykłej rozmowie.')}
        ${num('social_searches', 'Wyszukiwania w mediach społecznościowych', 'Przy przeszukiwaniu Facebooka, Instagrama, LinkedIn itd.')}
        ${num('social_fetches', 'Otwarcia profili i postów', 'Przy przeszukiwaniu mediów społecznościowych.')}
        <h4>Limit kosztu na osobę</h4>
        <div class="ag-hello" style="padding:0 0 4px">Każdy widzi swoje zużycie i limit w oknie asystenta. Po wyczerpaniu limitu asystent tej osoby nie odpowiada do początku następnego okresu. 0 = bez limitu.</div>
        <label class="ag-adm"><span><b>Okres limitu</b><small>Liczony w czasie polskim; tydzień od poniedziałku.</small></span>
          <select data-k="limit_period">${[['day', 'Dzień'], ['week', 'Tydzień'], ['month', 'Miesiąc']].map(([v, t]) => `<option value="${v}" ${j.limit_period === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="ag-adm"><span><b>Limit domyślny (USD)</b><small>Dla każdego, kto nie ma własnego limitu. 1 USD ≈ ${String(j.pln).replace('.', ',')} zł.</small></span><input type="number" min="0" max="10000" step="0.5" data-k="limit_usd" data-usd="1" value="${j.limit_usd}" inputmode="decimal"></label>
        <h4>Naturalny głos (ElevenLabs)</h4>
        ${j.ttsKey ? `<div class="ag-hello" style="padding:0 0 4px">Klucz ElevenLabs jest w .env panelu. Koszt: ok. ${String(j.ttsModel.usd).replace('.', ',')} USD za 1000 znaków (ok. 1 minuta mowy). Bez naturalnego głosu Kris czyta bezpłatnym głosem urządzenia.</div>
        <label class="ag-vo ${j.tts_enabled ? 'cur' : ''}"><input type="checkbox" data-k="tts_enabled" ${j.tts_enabled ? 'checked' : ''}><span><b>Naturalny głos włączony w firmie</b><small>Wyłączone: nikt nie korzysta z ElevenLabs.</small></span></label>
        <label class="ag-vo ${j.tts_all ? 'cur' : ''}"><input type="checkbox" data-k="tts_all" ${j.tts_all ? 'checked' : ''}><span><b>Dla wszystkich</b><small>Wyłączone: tylko osoby, którym włączysz go na liście niżej.</small></span></label>
        <label class="ag-adm"><span><b>Model głosu (ID)</b><small>Wybierz z listy albo wpisz ID nowego modelu z ElevenLabs (Docs → Models). Teraz: ${esc(j.ttsModel.name)}, ok. ${String(j.ttsModel.usd).replace('.', ',')} USD / 1000 znaków.</small></span>
          <input data-k="tts_model" list="agTtsModels" value="${esc(j.ttsModel.id)}" maxlength="60" autocapitalize="off" spellcheck="false" style="width:180px"><datalist id="agTtsModels">${Object.entries(j.ttsModels).map(([id, m]) => `<option value="${id}">${esc(m.name)} · ${String(m.usd).replace('.', ',')} USD</option>`).join('')}</datalist></label>
        <label class="ag-adm"><span><b>ID głosu firmy</b><small>ElevenLabs → Voices → głos → „Copy voice ID”. Jeden głos dla wszystkich – wygodniej wybrać go w menu ☰ → „Głos Krisa”.</small></span><input data-k="tts_voice" value="${esc(j.tts_voice)}" placeholder="np. 21m00Tcm4TlvDq8ikWAM" maxlength="40" autocapitalize="off" spellcheck="false"></label>
        <label class="ag-adm"><span><b>Miesięczny limit znaków na osobę</b><small>Domyślny dla każdego. 100 000 znaków ≈ 100 minut mowy ≈ ${(100 * j.ttsModel.usd).toFixed(0)} USD. 0 = bez limitu.</small></span><input type="number" min="0" max="2000000" step="1000" data-k="tts_chars" data-chars="1" value="${j.tts_chars}" inputmode="numeric" style="width:120px"></label>`
        : '<div class="ag-hello" style="padding:0 0 4px">Wyłączony: w pliku .env panelu nie ma ELEVENLABS_API_KEY. Instrukcja w INSTRUKCJA.txt (rozdział „Naturalny głos”).</div>'}
        ${j.ttsKey ? `<h4>Rozpoznawanie mowy (ElevenLabs Scribe)</h4>
        <div class="ag-hello" style="padding:0 0 4px">Dyktowanie przez serwer panelu: telefon → serwer → ElevenLabs. Lepiej rozpoznaje nazwy (słownik niżej + klienci z CRM-u + skróty produktów). Koszt ok. 0,30 USD za godzinę nagrania (z hasłami słownika). Przy błędzie albo po limicie – dyktowanie przez telefon.</div>
        <label class="ag-vo ${j.stt_enabled ? 'cur' : ''}"><input type="checkbox" data-k="stt_enabled" ${j.stt_enabled ? 'checked' : ''}><span><b>Rozpoznawanie mowy włączone w firmie</b><small>Wyłączone: wszyscy dyktują przez telefon.</small></span></label>
        <label class="ag-vo ${j.stt_all ? 'cur' : ''}"><input type="checkbox" data-k="stt_all" ${j.stt_all ? 'checked' : ''}><span><b>Dla wszystkich</b><small>Wyłączone: tylko osoby, którym włączysz je na liście niżej.</small></span></label>
        <label class="ag-adm"><span><b>Miesięczny limit minut na osobę</b><small>Liczy się czas nagrania. 0 = bez limitu.</small></span><input type="number" min="0" max="10000" step="10" data-k="stt_minutes" data-min="1" value="${j.stt_minutes}" inputmode="numeric" style="width:100px"></label>
        <label class="ag-adm"><span><b>Cisza kończąca wypowiedź (s)</b><small>Po tylu sekundach ciszy wiadomość się wysyła. Domyślnie 1,5.</small></span><input type="number" min="0.3" max="3" step="0.1" data-k="stt_silence" data-sec="1" value="${j.stt_silence}" inputmode="decimal" style="width:80px"></label>
        <label class="ag-adm"><span><b>Model rozpoznawania (ID)</b><small>scribe_v2_realtime (domyślny) albo scribe_v3_live.</small></span><input data-k="stt_model" list="agSttModels" value="${esc(j.stt_model)}" maxlength="60" autocapitalize="off" spellcheck="false" style="width:180px"><datalist id="agSttModels"><option value="scribe_v2_realtime"></option><option value="scribe_v3_live"></option></datalist></label>
        <label class="ag-adm" style="display:block"><span><b>Słownik nazw</b><small>Hasła, które często są źle rozumiane – po przecinku, maks. 1000 znaków, np. „BOBST, EBSK, Huhtamaki, Pizzeria Roma”. Nazwy klientów z CRM-u dochodzą same.</small></span><textarea data-k="stt_terms" maxlength="1000" rows="3" style="width:100%;margin-top:6px">${esc(j.stt_terms)}</textarea></label>` : ''}
        <div class="ag-row" style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 4px"><button class="ag-btn" id="agAdmSave">Zapisz</button><button class="ag-btn sec" id="agAdmReset">Przywróć domyślne (.env)</button></div>
        <h4>Zużycie osób ${PER[j.limit_period]}</h4>
        ${j.people.length ? `<table class="ag-log ag-ppl"><tr><th>Osoba</th><th>Zużyte</th><th>Własny limit</th></tr>${j.people.map((u) => `<tr><td><b>${esc(u.name)}</b><br><small style="color:var(--mut)">${tokTxt(u.tokens)} tokenów</small></td><td style="white-space:nowrap">${u.used.toFixed(2).replace('.', ',')} USD${u.limit > 0 ? `<br><small style="color:var(--mut)">z ${u.limit.toFixed(2).replace('.', ',')}</small>` : ''}</td><td><input type="number" min="0" max="10000" step="0.5" inputmode="decimal" data-own="${esc(u.owner)}" value="${u.custom ? u.limit : ''}" placeholder="domyślny"></td></tr>`).join('')}</table>
        <div class="ag-hello" style="padding:4px 0">Własny limit zapisuje się po wyjściu z pola. Puste pole = limit domyślny. Osoba pojawia się tu po pierwszym pytaniu do asystenta.</div>` : '<div class="ag-hello">Nikt jeszcze nie korzystał z asystenta w tym okresie.</div>'}
        ${j.ttsKey && j.people.length ? `<h4>Naturalny głos – osoby (w tym miesiącu)</h4>
        <table class="ag-log ag-ppl"><tr><th>Osoba</th><th>Głos</th><th>Limit znaków</th></tr>${j.people.map((u) => `<tr><td><b>${esc(u.name)}</b><br><small style="color:var(--mut)">${u.tts.used.toLocaleString('pl-PL')} znaków${u.tts.limit > 0 ? ` z ${u.tts.limit.toLocaleString('pl-PL')}` : ''}</small></td>
          <td><select data-tts-allow="${esc(u.owner)}" style="width:108px"><option value="" ${!u.tts.customAllowed ? 'selected' : ''}>Wg firmy</option><option value="1" ${u.tts.customAllowed && u.tts.allowed ? 'selected' : ''}>Tak</option><option value="0" ${u.tts.customAllowed && !u.tts.allowed ? 'selected' : ''}>Nie</option></select></td>
          <td><input type="number" min="0" max="2000000" step="1000" data-tts-chars="${esc(u.owner)}" value="${u.tts.custom ? u.tts.limit : ''}" placeholder="${j.tts_chars}" inputmode="numeric" style="width:88px"></td></tr>`).join('')}</table>
        <div class="ag-hello" style="padding:4px 0">„Wg firmy” = ${j.tts_all ? 'tak (dla wszystkich)' : 'nie (tylko osoby z „Tak”)'}. Zmiany zapisują się po wyjściu z pola. Puste pole = wartość domyślna. Osoba pojawia się tu po pierwszym pytaniu do asystenta.</div>` : ''}
        ${j.ttsKey && j.people.length ? `<h4>Rozpoznawanie mowy – osoby (w tym miesiącu)</h4>
        <table class="ag-log ag-ppl"><tr><th>Osoba</th><th>Dostęp</th><th>Limit minut</th></tr>${j.people.map((u) => `<tr><td><b>${esc(u.name)}</b><br><small style="color:var(--mut)">${Math.round(u.stt.used / 60)} min${u.stt.limit > 0 ? ` z ${u.stt.limit}` : ''}</small></td>
          <td><select data-stt-allow="${esc(u.owner)}" style="width:108px"><option value="" ${!u.stt.customAllowed ? 'selected' : ''}>Wg firmy</option><option value="1" ${u.stt.customAllowed && u.stt.allowed ? 'selected' : ''}>Tak</option><option value="0" ${u.stt.customAllowed && !u.stt.allowed ? 'selected' : ''}>Nie</option></select></td>
          <td><input type="number" min="0" max="10000" step="10" data-stt-min="${esc(u.owner)}" value="${u.stt.custom ? u.stt.limit : ''}" placeholder="${j.stt_minutes}" inputmode="numeric" style="width:88px"></td></tr>`).join('')}</table>
        <div class="ag-hello" style="padding:4px 0">„Wg firmy” = ${j.stt_all ? 'tak (dla wszystkich)' : 'nie (tylko osoby z „Tak”)'}. Puste pole = limit domyślny.</div>` : ''}
        ${j.autoUsed > 0 ? `<div class="ag-hello">Zadania automatyczne panelu (raport tygodniowy): ${j.autoUsed.toFixed(2).replace('.', ',')} USD, bez limitu.</div>` : ''}</div>`;
      const save = async (payload, msg) => {
        try { await api('/api/agent/admin-settings', { method: 'POST', body: JSON.stringify(payload) }); st.status = await api('/api/agent/status'); flash(msg); showAdmin(); } catch (x) { flash(x.message); }
      };
      $('#agAdmSave').onclick = () => {
        const p = {};
        for (const el of body().querySelectorAll('[data-k]')) {
          const k = el.dataset.k;
          if (el.type === 'checkbox') p[k] = el.checked;
          else if (el.dataset.chars) { const n = Number(el.value); if (!Number.isInteger(n) || n < 0 || n > 2000000) { flash('Limit znaków: liczba od 0 do 2 000 000'); el.focus(); return; } p[k] = n; }
          else if (el.dataset.vlist) {
            const list = [];
            for (const line of el.value.split('\n').map((x) => x.trim()).filter(Boolean)) {
              const m = line.match(/^(.*?)[\s:=|–-]+([A-Za-z0-9]{10,40})$/);
              if (!m || !m[1].trim()) { flash(`Głosy: zapisz jako „nazwa: ID” – popraw linię „${line.slice(0, 40)}”`); el.focus(); return; }
              list.push({ name: m[1].trim().replace(/[\s:=|–-]+$/, '').slice(0, 40), id: m[2] });
            }
            p[k] = list;
          }
          else if (el.dataset.min) { const n = Number(el.value); if (!Number.isInteger(n) || n < 0 || n > 10000) { flash('Limit minut: liczba od 0 do 10 000'); el.focus(); return; } p[k] = n; }
          else if (el.dataset.sec) { const n = Number(String(el.value).replace(',', '.')); if (!(n >= 0.3 && n <= 3)) { flash('Cisza: od 0,3 do 3 sekund'); el.focus(); return; } p[k] = n; }
          else if (el.dataset.usd) { const n = Number(String(el.value).replace(',', '.')); if (!(n >= 0 && n <= 10000)) { flash('Limit kosztu: kwota od 0 do 10000 USD'); el.focus(); return; } p[k] = n; }
          else if (el.type === 'number') { const n = Number(el.value); if (!Number.isInteger(n) || n < 1 || n > 30) { flash('Limity: liczba od 1 do 30'); el.focus(); return; } p[k] = n; }
          else p[k] = el.value;
        }
        save(p, 'Zapisano ustawienia Krisa');
      };
      const ttsSave = async (owner, patch, msg) => { try { await api('/api/agent/admin-tts', { method: 'POST', body: JSON.stringify({ owner, ...patch }) }); flash(msg); const y = body().scrollTop; await showAdmin(); body().scrollTop = y; } catch (x) { flash(x.message); } };
      body().querySelectorAll('[data-tts-allow]').forEach((el) => el.addEventListener('change', () => ttsSave(el.dataset.ttsAllow, { allowed: el.value === '' ? null : el.value === '1' }, 'Zapisano dostęp do naturalnego głosu')));
      body().querySelectorAll('[data-stt-allow]').forEach((el) => el.addEventListener('change', () => ttsSave(el.dataset.sttAllow, { stt_allowed: el.value === '' ? null : el.value === '1' }, 'Zapisano dostęp do rozpoznawania mowy')));
      body().querySelectorAll('[data-stt-min]').forEach((el) => el.addEventListener('change', () => { const v = String(el.value).trim(); if (v !== '' && !(Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 10000)) { flash('Limit minut: liczba od 0 do 10 000'); return; } ttsSave(el.dataset.sttMin, { stt_minutes: v === '' ? null : Number(v) }, 'Zapisano limit minut'); }));
      body().querySelectorAll('[data-tts-chars]').forEach((el) => el.addEventListener('change', () => { const v = String(el.value).trim(); if (v !== '' && !(Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 2000000)) { flash('Limit znaków: liczba od 0 do 2 000 000'); return; } ttsSave(el.dataset.ttsChars, { chars: v === '' ? null : Number(v) }, v === '' ? 'Limit domyślny' : 'Zapisano limit znaków'); }));
      body().querySelectorAll('[data-tts-voice]').forEach((el) => el.addEventListener('change', () => ttsSave(el.dataset.ttsVoice, { voice: String(el.value).trim() }, String(el.value).trim() ? 'Zapisano głos osoby' : 'Głos firmy')));
      body().querySelectorAll('[data-own]').forEach((el) => el.addEventListener('change', async () => {
        const v = String(el.value).trim().replace(',', '.');
        if (v !== '' && !(Number(v) >= 0 && Number(v) <= 10000)) { flash('Limit kosztu: kwota od 0 do 10000 USD'); return; }
        try { await api('/api/agent/admin-limits', { method: 'POST', body: JSON.stringify({ owner: el.dataset.own, usd: v === '' ? null : Number(v) }) }); flash(v === '' ? 'Limit domyślny' : `Zapisano limit: ${v} USD`); const y = body().scrollTop; await showAdmin(); body().scrollTop = y; } catch (x) { flash(x.message); }
      }));
      $('#agAdmReset').onclick = () => { if (confirm('Przywrócić wartości z pliku .env na serwerze?')) save({ reset: true }, 'Przywrócono ustawienia domyślne'); };
      body().querySelector('[data-k="routing"]')?.addEventListener('change', (e) => e.target.closest('label').classList.toggle('cur', e.target.checked));
    } catch (e) { body().innerHTML = `<div class="ag-err">${esc(e.message)}</div>`; }
  }

  /* ---------- wysyłanie i strumień odpowiedzi ---------- */
  async function send(textArg) {
    const ta = $('#agIn');
    if (vs && textArg === undefined) { stopVoice(true); return; }
    const text = (textArg ?? ta.value).trim();
    if (st.att.some((a) => !a.id)) { flash('Poczekaj, aż załącznik się wyśle…'); return; }
    const att = st.att.filter((a) => a.id);
    if (!text && !att.length) return;
    // Kris jeszcze odpowiada → wiadomość czeka w kolejce i wyśle się sama zaraz po odpowiedzi
    if (st.busy) { if (text) { st.queue = [...(st.queue || []), text]; ta.value = ''; grow(); queued(text); } return; }
    const voice = textArg === undefined && st.voice ? st.voice : null; st.voice = null;
    if (text && !att.length && READ_ONLY_RE.test(text) && !st.busy) {
      const last = lastAnswer();
      if (last) { ta.value = ''; grow(); unlockSpeech(); say(last, preset(), null, 'read'); const b = [...body().querySelectorAll('.ag-say')].pop(); b?.classList.add('on'); return; }
    }
    const readIt = READ_RE.test(text);
    st.att = []; pend(); ta.placeholder = 'Zapytaj o cokolwiek…';
    if (st.view !== 'chat') { st.view = 'chat'; if (!st.conv) body().innerHTML = ''; }
    $('.ag-list')?.remove();
    if (!st.conv) body().innerHTML = '';
    ta.value = ''; grow();
    st.busy = true; const screen = scr();
    body().insertAdjacentHTML('beforeend', `<div class="ag-m ag-u">${attHtml(att)}${esc(text)}</div>`);
    let cur = null; let raw = ''; let tools = []; let files = [];
    const newBubble = () => { raw = ''; tools = []; files = []; body().insertAdjacentHTML('beforeend', '<div class="ag-m ag-a"><div class="ag-think"><i></i><i></i><i></i> myślę…</div></div>'); cur = body().lastElementChild; };
    const paint = (thinking) => { if (cur) cur.innerHTML = toolsHtml(tools) + md(raw) + filesHtml(files) + (thinking ? '<div class="ag-think"><i></i><i></i><i></i></div>' : raw.trim() ? SAY_BTN : ''); scroll(); };
    newBubble(); scroll();
    let all = ''; let done = false; let started = false;
    const ctl = (st.ctl = new AbortController());
    try {
      const r = await fetch(`${BASE}/chat`, { signal: ctl.signal, method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conv: st.conv, text, files: att.map((a) => a.id), ...(voice ? { voice } : {}), ...(screen ? { screen } : {}) }) });
      if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `Błąd ${r.status}`); }
      const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done: eof } = await rd.read();
        if (eof) break;
        buf += dec.decode(value, { stream: true });
        let k;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, k); buf = buf.slice(k + 2);
          const ev = (chunk.match(/^event: (.*)$/m) || [])[1]; const dl = (chunk.match(/^data: (.*)$/m) || [])[1];
          if (!ev || !dl) continue;
          const d = JSON.parse(dl);
          if (ev === 'conv') { st.conv = d.id; started = true; setTitle(d.title); remember(); }
          else if (ev === 'done') done = true;
          else if (ev === 'text') { raw += d.delta; all += d.delta; paint(true); }
          else if (ev === 'tool') { tools.push(d.label); paint(true); }
          else if (ev === 'file') { files.push(d); paint(true); }
          else if (ev === 'action') {
            if (body().querySelector(`[data-act="${d.id}"]`)) { putAct(d); if (d.mail && d.status === 'done') openMail(d.mail); }
            else { paint(false); putAct(d); newBubble(); paint(true); }
          } else if (ev === 'error') { paint(false); body().insertAdjacentHTML('beforeend', `<div class="ag-err">${esc(d.message)}</div>`); }
        }
      }
    } catch (e) {
      // połączenie zerwane (telefon zminimalizował aplikację) – Kris pracuje dalej na serwerze
      if (!(started && st.conv)) body().insertAdjacentHTML('beforeend', `<div class="ag-err">${esc(ctl.signal.aborted ? 'Przerwano połączenie' : e.message)}</div>`);
    } finally {
      st.ctl = null;
      if (!done && started && st.conv) { st.lostVoice = !!(st.speak || voice || readIt); st.busy = false; $('#agSend').disabled = false; resume(); return; }
      paint(false);
      if (cur && !raw.trim() && !tools.length && !files.length) cur.remove();
      st.busy = false; $('#agSend').disabled = false; scroll();
      if (st.queue?.length) { setTimeout(sendQueued, 50); return; }
      // pytanie zadane głosem → odpowiedź też głosem (albo zawsze, gdy włączony głośnik)
      // tryb jazdy: po odpowiedzi na pytanie głosowe słucham dalej
      const again = st.car && voice ? listenOn : null;
      if ((st.speak || voice || readIt) && all.trim()) say(all, preset(), again, st.car && voice ? 'car' : readIt ? 'read' : 'auto'); else if (again) again();
    }
  }

  /* ---------- głos ---------- */
  const speakBtn = () => { const b = $('[data-ag=speak]'); if (!b) return; b.classList.toggle('on', st.speak); b.innerHTML = ic(st.speak ? 'vol' : 'volOff'); };
  /** iOS/Safari pozwala mówić tylko po geście użytkownika – „odblokowanie” przy kliknięciu */
  function unlockSpeech() {
    // naturalny głos: jeden odtwarzacz „odblokowany” gestem – później może grać sam (np. w trybie jazdy)
    if (!st.au && window.Audio) { try { st.au = new Audio(); st.au.preload = 'auto'; st.au.src = SILENT; st.au.play().catch(() => {}); } catch { /* bez odtwarzacza */ } }
    if (!('speechSynthesis' in window) || st.unlocked) return;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); st.unlocked = true; } catch { /* bez głosu */ }
  }
  /* Głosy: każdy użytkownik wybiera swój (zapisany na koncie). Brzmienie = polski głos urządzenia (damski/męski)
     + wysokość i tempo. Głos urządzenia można też wskazać ręcznie (zapamiętany na tym telefonie/komputerze). */
  const VOICES = [
    { k: 'f-calm', g: 'f', n: 'Anna', d: 'spokojna, rzeczowa', pitch: 1, rate: 1.02 },
    { k: 'f-soft', g: 'f', n: 'Ola', d: 'łagodna, ciepła', pitch: 1.12, rate: 0.9 },
    { k: 'f-warm', g: 'f', n: 'Ewa', d: 'niska, zmysłowa', pitch: 0.82, rate: 0.84 },
    { k: 'f-bright', g: 'f', n: 'Zuza', d: 'energiczna, wesoła', pitch: 1.3, rate: 1.12 },
    { k: 'f-fun', g: 'f', n: 'Basia', d: 'zabawna, piskliwa', pitch: 1.75, rate: 1.2 },
    { k: 'm-pro', g: 'm', n: 'Marek', d: 'rzeczowy, biznesowy', pitch: 0.95, rate: 1.02 },
    { k: 'm-deep', g: 'm', n: 'Tomasz', d: 'głęboki, spokojny', pitch: 0.7, rate: 0.9 },
    { k: 'm-rough', g: 'm', n: 'Jacek', d: 'bardzo niski, chropowaty', pitch: 0.45, rate: 0.9 },
    { k: 'm-cheer', g: 'm', n: 'Bartek', d: 'wesoły, szybki', pitch: 1.2, rate: 1.15 },
    { k: 'x-robot', g: 'm', n: 'Robot', d: 'śmieszny, mechaniczny', pitch: 0.05, rate: 0.95 },
    { k: 'x-squirrel', g: 'f', n: 'Wiewiórka', d: 'śmieszna, bardzo wysoka', pitch: 2, rate: 1.35 },
  ];
  const MALE = /krzysztof|adam|marek|jacek|jan\b|piotr|tomasz|male|mężczy|bmg|jmk|\bm\d\b/i;
  const FEMALE = /zosia|ewa|paulina|agnieszka|zofia|maja|female|kobiet|afb|oda|zfg|\bf\d\b/i;
  const plVoices = () => ('speechSynthesis' in window ? speechSynthesis.getVoices().filter((x) => /^pl/i.test(x.lang)) : []);
  const good = (vs) => vs.find((x) => /enhanced|premium|natural|neural|rozszerz/i.test(x.name)) || vs.find((x) => /google/i.test(x.name)) || vs[0];
  const preset = () => null; // jeden standardowy głos – bez stylów
  /** głos urządzenia + wysokość/tempo dla wybranego profilu */
  function voiceFor(p) {
    const vs = plVoices(); const dev = null; try { localStorage.removeItem('ag_dev_voice'); } catch { /* prywatny tryb */ }
    const pick = dev && vs.find((x) => x.voiceURI === dev);
    if (pick) return { v: pick, pitch: p?.pitch ?? 1, rate: p?.rate ?? 1.05 };
    if (!p) return { v: good(vs), pitch: 1, rate: 1.05 };
    const male = vs.filter((x) => MALE.test(x.name)); const fem = vs.filter((x) => FEMALE.test(x.name) && !MALE.test(x.name));
    const list = p.g === 'm' ? male : fem.length ? fem : vs.filter((x) => !MALE.test(x.name));
    // brak polskiego głosu męskiego na tym urządzeniu → głos ogólny, obniżony
    if (p.g === 'm' && !male.length) return { v: good(vs), pitch: Math.max(0, p.pitch * 0.62), rate: p.rate };
    return { v: good(list.length ? list : vs), pitch: p.pitch, rate: p.rate };
  }
  const sbar = (on) => { const b = $('#agSbar'); if (b) b.hidden = !on; };
  const SILENT = 'data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  /** czy czytać naturalnym głosem (ElevenLabs): why = car (tryb jazdy) | read („przeczytaj na głos”, przycisk Czytaj) | auto */
  // naturalny głos zawsze, gdy włączony i gotowy – jeden głos dla wszystkich (bez głosu urządzenia przy autoczytaniu)
  const natural = () => { const t = st.status?.tts; if (st.elTry && st.view === 'voices' && st.status?.voiceAdmin) return true; return !!(t && t.ready && t.on); };
  const speaking = () => ('speechSynthesis' in window && speechSynthesis.speaking) || !!(st.au && !st.au.paused && st.au.src !== SILENT);
  /** tekst do czytania: bez znaczników, linków i tabel; dzielony na zdania (długie wypowiedzi przeglądarki ucinają) */
  function say(t, p = preset(), then = null, why = 'auto') {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (st.au && st.au.src !== SILENT) st.au.pause();
    const plain = noEmo(String(t || '')).replace(/```[\s\S]*?```/g, ' ').replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, ' ').replace(/\|/g, ', ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, 'link').replace(/[#*_`>•]/g, '').replace(/\n+/g, '. ').replace(/\s*\.\s*\./g, '.').replace(/\s+/g, ' ').trim().slice(0, 40000);
    if (!plain) return;
    if (natural(why)) { natSay(plain, p, then, why); return; }
    devSay(plain, p, then);
  }
  /** naturalny głos: kawałki do ~1800 znaków, następny pobierany w trakcie czytania; błąd → dalej głosem urządzenia */
  function natSay(plain, p, then, why) {
    const chunks = []; let cur = '';
    for (const x of plain.split(/(?<=[.!?…;:])\s+/)) { if ((cur + ' ' + x).length > 1800 && cur) { chunks.push(cur); cur = x; } else cur = cur ? `${cur} ${x}` : x; }
    if (cur) chunks.push(cur);
    if (!st.au) unlockSpeech();
    const tok = (st.sayTok = (st.sayTok || 0) + 1); const au = st.au;
    const get = (txt) => fetch(`${BASE}/tts`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: txt, why, ...(st.elTry ? { voice: st.elTry, ...(st.elExpr || {}) } : {}) }) })
      .then(async (r) => { if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.error || `Błąd ${r.status}`), { status: r.status }); } return URL.createObjectURL(await r.blob()); });
    const done = () => { if (st.sayTok !== tok) return; sbar(false); body().querySelectorAll('.ag-say.on').forEach((b) => b.classList.remove('on')); refreshTts(); if (then) setTimeout(then, 400); };
    const fallback = (k, e) => { if (st.sayTok !== tok) return; flash(`${e.message} – czytam głosem urządzenia`); refreshTts(); devSay(chunks.slice(k).join(' '), p, then); };
    let next = get(chunks[0]);
    const play = (k) => {
      next.then((url) => {
        if (st.sayTok !== tok) { URL.revokeObjectURL(url); return; }
        if (k + 1 < chunks.length) next = get(chunks[k + 1]);
        au.onended = () => { URL.revokeObjectURL(url); if (k + 1 < chunks.length) play(k + 1); else done(); };
        au.onerror = () => { URL.revokeObjectURL(url); fallback(k, new Error('Nie udało się odtworzyć nagrania')); };
        // przeglądarka blokuje dźwięk przed pierwszym dotknięciem – nie przełączaj na inny głos, tylko poproś o dotknięcie
        au.src = url; au.play().catch((e) => { if (e.name === 'NotAllowedError') { URL.revokeObjectURL(url); flash('Dotknij ekranu, żeby włączyć dźwięk'); done(); } else fallback(k, e); });
      }).catch((e) => fallback(k, e));
    };
    sbar(true); play(0);
  }
  async function refreshTts() { try { const s = await api('/api/agent/status'); if (s.tts) st.status = { ...st.status, tts: s.tts }; } catch { /* offline */ } }
  function devSay(plain, p = preset(), then = null) {
    if (!('speechSynthesis' in window)) { flash('Ta przeglądarka nie umie czytać na głos'); return; }
    const parts = []; let cur = '';
    for (const s of plain.split(/(?<=[.!?…;:])\s+/)) { if ((cur + ' ' + s).length > 220 && cur) { parts.push(cur); cur = s; } else cur = cur ? `${cur} ${s}` : s; }
    if (cur) parts.push(cur);
    const { v, pitch, rate } = voiceFor(p);
    const tok = (st.sayTok = (st.sayTok || 0) + 1);
    parts.forEach((x, k) => {
      const u = new SpeechSynthesisUtterance(x); u.lang = 'pl-PL'; u.rate = rate; u.pitch = pitch; if (v) u.voice = v;
      if (k === parts.length - 1) u.onend = u.onerror = () => { if (st.sayTok === tok) { sbar(false); body().querySelectorAll('.ag-say.on').forEach((b) => b.classList.remove('on')); if (then) setTimeout(then, 400); } };
      speechSynthesis.speak(u);
    });
    sbar(true);
  }
  function shush() { if ('speechSynthesis' in window) speechSynthesis.cancel(); if (st.au && st.au.src !== SILENT) st.au.pause(); st.sayTok = (st.sayTok || 0) + 1; sbar(false); body().querySelectorAll('.ag-say.on').forEach((b) => b.classList.remove('on')); }
  /** „przeczytaj to na głos”, „przeczytaj głośno” – sama komenda czyta ostatnią odpowiedź (bez pytania AI) */
  const READ_ONLY_RE = /^\s*(proszę\s+|kris\s*,?\s*)?(prz?eczytaj|czytaj|powiedz|powtórz)(\s+(mi|nam))?(\s+(to|tę|tą|tamto|ostatni[aąe]?|poprzedni[aąe]?|całość|cał[aąy]|swoj[aąą]|odpowiedź|wiadomość|tekst|ofertę|maila|e-maila|wszystko))*(\s+(na\s+głos|głośno|na\s+głośno|jeszcze\s+raz))+\s*(proszę)?[.!?]*\s*$/i;
  const READ_RE = /(prz?eczytaj|czytaj|powiedz)[^.?!]*(na\s+głos|głośno)|przeczytaj\s+mi\b/i;
  function lastAnswer() { const a = [...body().querySelectorAll('.ag-m.ag-a')].pop(); if (!a) return null; const c = a.cloneNode(true); c.querySelectorAll('.ag-tools,.ag-files,.ag-say,.ag-think').forEach((x) => x.remove()); return c.innerText.trim() || null; }

  /* ---------- ustawienia: imię i głos ---------- */
  function showSettings() {
    $('.ag-list')?.remove(); st.view = 'settings'; setTitle('Ustawienia asystenta');
    const s = st.status || {};
    body().innerHTML = `<div class="ag-set">
      ${s.usage ? `<h4>Zużycie i limit</h4>${usageHtml(s.usage)}<p class="ag-hello">Koszt liczony według cennika AI (w dolarach). Limit ustawia administrator panelu.</p>` : ''}
      <h4>Wygląd okna</h4>
      <div class="ag-looks">${LOOKS.map((l) => `<label class="ag-look ${(st.status?.look || 'a') === l.k ? 'cur' : ''}"><input type="radio" name="agLook" value="${l.k}" ${(st.status?.look || 'a') === l.k ? 'checked' : ''}><span class="ag-lkp ${l.k}"><i></i><i class="u"></i><i></i></span><b>${esc(l.n)}</b><small>${esc(l.d)}</small></label>`).join('')}</div>
      <p class="ag-hello">Tylko dla Ciebie. Kolory zawsze dopasowują się do motywu (panel, Polkrys, RTM, jasny i ciemny).</p>
      <h4>Imię asystenta</h4>
      ${s.customNames === false ? `<p class="ag-hello">Administrator ustawił wspólne imię: <b>${esc(s.defaultName)}</b>.</p>` : `<div class="ag-row"><input id="agName" maxlength="20" value="${esc(s.name && s.name !== s.defaultName ? s.name : '')}" placeholder="${esc(s.defaultName || 'Kris')}" autocomplete="off"><button type="button" class="ag-btn" data-ag="savename">Zapisz</button></div>
      <p class="ag-hello">Tylko dla Ciebie – inni widzą swoje imię asystenta. Puste pole = ${esc(s.defaultName || 'Kris')}.</p>`}
      ${ttsHtml()}
      ${sttHtml()}
      ${st.status?.modelFast ? `<h4>Model AI</h4>
      <label class="ag-vo ${st.status.precise ? 'cur' : ''}"><input type="checkbox" id="agPrecise" ${st.status.precise ? 'checked' : ''}><span><b>Dokładniej</b><small>zawsze najmocniejszy model – lepsze analizy, ale wolniej i drożej. Wyłączone: proste pytania obsługuje szybszy model, trudne (analizy, oferty, raporty, nowe firmy, pliki) mocniejszy.</small></span></label>` : ''}
      ${s.offerCheck ? `<h4>Oferty</h4>
      <label class="ag-vo"><input type="checkbox" id="agOfChk" disabled><span><b>Sprawdzaj ofertę przed pobraniem</b><small>odzywam się tylko, gdy coś wygląda na pomyłkę: cena, nadruk, koszty wewnętrzne, termin. Niczego sam nie zmieniam.</small></span></label>` : ''}
      <h4>Tryb jazdy</h4>
      <label class="ag-vo ${st.car ? 'cur' : ''}"><input type="checkbox" id="agCar" ${st.car ? 'checked' : ''}><span><b>Rozmowa bez rąk</b><small>po przeczytaniu odpowiedzi sam słucham dalej (gdy zaczniesz od „Mów”); „tak” zatwierdza propozycję, „koniec” kończy rozmowę</small></span></label>
      <h4>Zadania cykliczne</h4>
      <div id="agJobs"><div class="ag-think"><i></i><i></i><i></i></div></div>
      <p class="ag-hello">Nowe zadanie najprościej ustawić, mówiąc albo pisząc do mnie, np. „codziennie o 8:00 znajdź mi 3 nowe pizzerie w Olsztynie” albo „w piątek o 9 przypomnij mi o raportach”.</p>
      <h4>Pamięć</h4>
      <div id="agMem"></div>
      <p class="ag-hello">Powiedz „zapamiętaj, że …”, a będę o tym pamiętać w każdej rozmowie.</p>
    </div>`;
    $('#agCar').addEventListener('change', (e) => { st.car = e.target.checked; localStorage.setItem('ag_car', st.car ? '1' : '0'); e.target.closest('label').classList.toggle('cur', st.car); flash(st.car ? 'Tryb jazdy włączony – dotknij „Mów”' : 'Tryb jazdy wyłączony'); });
    $('#agPrecise')?.addEventListener('change', (e) => { e.target.closest('label').classList.toggle('cur', e.target.checked); savePrefs({ precise: e.target.checked }, e.target.checked ? 'Dokładniej: zawsze najmocniejszy model' : 'Model dobierany automatycznie'); });
    loadJobs();
    if ($('#agOfChk')) { // ustawienie w CRM-ie (działa też bez asystenta), nie w panelu
      const el = $('#agOfChk'); const set = (on) => { el.checked = on; el.closest('label').classList.toggle('cur', on); };
      const call = (opt) => fetch('/api/offers/check-pref', { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opt }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Błąd'); return j; });
      call().then((j) => { set(j.on); el.disabled = false; }).catch(() => { el.closest('label').previousElementSibling.remove(); el.closest('label').remove(); });
      el.addEventListener('change', () => call({ method: 'PUT', body: JSON.stringify({ on: el.checked }) }).then((j) => { set(j.on); flash(j.on ? 'Sprawdzanie ofert włączone' : 'Sprawdzanie ofert wyłączone'); }).catch((e) => { set(!el.checked); flash(e.message); }));
    }
    $('#agSttOn')?.addEventListener('change', (e) => savePrefs({ stt_on: e.target.checked }, e.target.checked ? 'Dokładne rozpoznawanie mowy włączone' : 'Dyktowanie przez telefon'));
    $('#agTtsOn')?.addEventListener('change', (e) => { unlockSpeech(); savePrefs({ tts_on: e.target.checked }, e.target.checked ? 'Naturalny głos włączony' : 'Naturalny głos wyłączony – czytam głosem urządzenia'); });
    $('#agTtsTry')?.addEventListener('click', (e) => { e.preventDefault(); unlockSpeech(); say(`Cześć${st.status?.user?.first ? `, ${st.status.user.first}` : ''}! Tak brzmi mój naturalny głos.`, preset(), null, 'read'); });
    body().querySelectorAll('input[name=agLook]').forEach((r) => r.addEventListener('change', () => { applyLook(r.value); savePrefs({ look: r.value }, 'Wygląd zapisany'); }));
    $('#agName')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveName(); } });
  }
  async function loadJobs() {
    const el = $('#agJobs'); if (!el) return;
    try {
      const j = await api('/api/agent/jobs');
      el.innerHTML = (j.jobs.length ? j.jobs.map((x) => `<div class="ag-job ${x.active ? '' : 'off'}"><span><b>${esc(x.title)}</b><small>${esc(x.when)} · najbliżej: ${esc(x.active ? x.next : 'wstrzymane')}${x.last ? ` · ostatnio: ${esc(x.last)}` : ''}</small><small class="ag-jp">${esc(x.prompt)}</small></span>
        <span class="ag-jb"><button type="button" class="ag-btn sec" data-job-run="${x.id}">Uruchom teraz</button><button type="button" class="ag-btn sec" data-job-tog="${x.id}" data-on="${x.active ? 0 : 1}">${x.active ? 'Wstrzymaj' : 'Wznów'}</button><button type="button" class="ag-ib" data-job-del="${x.id}" title="Usuń">${ic('trash')}</button></span></div>`).join('') : '<p class="ag-hello">Brak zadań.</p>')
        + (st.status?.readOnly ? '' : `<div class="ag-presets"><small>Szybko dodaj:</small><button type="button" class="ag-btn sec" data-preset="brief">Poranny brief (dni robocze 7:30)</button><button type="button" class="ag-btn sec" data-preset="leads">Nowi klienci (dni robocze 8:00)</button><button type="button" class="ag-btn sec" data-preset="followup">Oferty bez odpowiedzi (pon. 9:00)</button></div>`);
      const m = $('#agMem');
      if (m) m.innerHTML = [...(j.company || []).map((x) => ({ ...x, text: `Wiedza firmowa (${x.co === 'rtm' ? 'RTM' : 'Polkrys'}, dla wszystkich): ${x.text}` })), ...j.memory].length ? [...(j.company || []).map((x) => ({ ...x, text: `Wiedza firmowa (${x.co === 'rtm' ? 'RTM' : 'Polkrys'}, dla wszystkich): ${x.text}` })), ...j.memory].map((x) => `<div class="ag-job"><span>${esc(x.text)}</span><span class="ag-jb"><button type="button" class="ag-ib" data-mem-del="${x.id}" title="Zapomnij">${ic('trash')}</button></span></div>`).join('') : '<p class="ag-hello">Nic nie zapamiętałem.</p>';
    } catch (e) { el.innerHTML = `<div class="ag-err">${esc(e.message)}</div>`; }
  }
  async function jobDo(path, method, body, msg) { try { await api(path, { method, body: body && JSON.stringify(body) }); flash(msg); loadJobs(); } catch (e) { flash(e.message); } }
  const LOOKS = [
    { k: 'a', n: 'A. Miękki biznes', d: 'zaokrąglone dymki, odpowiedzi na kartach' },
    { k: 'b', n: 'B. Nowoczesny asystent', d: 'odpowiedzi jak tekst, pływające pole' },
    { k: 'c', n: 'C. Komunikator', d: 'kolorowy nagłówek, dymki jak w czacie' },
    { k: 'd', n: 'D. Głos najpierw', d: 'wielki mikrofon – do auta' },
  ];
  function applyLook(k) {
    const el = $('#ag'); if (!el) return;
    k = ['a', 'b', 'c', 'd'].includes(k) ? k : (st.status?.look || 'a');
    el.classList.remove('ag-look-a', 'ag-look-b', 'ag-look-c', 'ag-look-d'); el.classList.add(`ag-look-${k}`);
    try { localStorage.setItem('ag_look', k); } catch { /* prywatny tryb */ }
  }
  /** ustawienia naturalnego głosu (ElevenLabs) – widoczne, gdy administrator go uruchomił */
  function ttsHtml() {
    const t = st.status?.tts; if (!t || !t.configured) return '';
    const n = (x) => Number(x).toLocaleString('pl-PL');
    const pct = t.limit > 0 ? Math.min(100, Math.round((t.used / t.limit) * 100)) : 0;
    const min = (c) => Math.round(c / 1000);
    const until = new Date(t.to).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: 'long' });
    if (!t.allowed) return `<h4>Naturalny głos</h4><p class="ag-hello">${esc(t.why)}. Do tej pory czytam głosem urządzenia.</p>`;
    return `<h4>Naturalny głos (ElevenLabs)</h4>
      <label class="ag-vo ${t.on ? 'cur' : ''}"><input type="checkbox" id="agTtsOn" ${t.on ? 'checked' : ''}><span><b>Naturalny głos</b><small>brzmi jak człowiek; wyłączony – czytam bezpłatnym głosem urządzenia</small></span><button type="button" class="ag-btn sec" id="agTtsTry">Posłuchaj</button></label>
      <div class="ag-use ${t.limit > 0 && pct >= 100 ? 'full' : pct >= 80 ? 'warn' : ''}"><div class="ag-use-t"><b>Wykorzystane w tym miesiącu</b><span>${n(t.used)}${t.limit > 0 ? ` z ${n(t.limit)}` : ''} znaków</span></div>
        ${t.limit > 0 ? `<div class="ag-use-bar"><i style="width:${pct}%"></i></div>` : ''}
        <div class="ag-use-s"><span>ok. ${min(t.used)} min mowy${t.limit > 0 ? ` z ${min(t.limit)} min` : ' · bez limitu'}</span><span>limit odnowi się ${until}</span></div></div>
      ${t.ready ? '' : `<p class="ag-hello">${esc(t.why)}.</p>`}`;
  }
  function sttHtml() {
    const s = st.status?.stt; if (!s || !s.configured) return '';
    if (!s.allowed) return `<h4>Rozpoznawanie mowy</h4><p class="ag-hello">${esc(s.why)}. Dyktowanie działa przez telefon.</p>`;
    const usedMin = Math.round(s.used / 60); const pct = s.limit > 0 ? Math.min(100, Math.round((s.used / (s.limit * 60)) * 100)) : 0;
    const until = new Date(s.to).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: 'long' });
    return `<h4>Rozpoznawanie mowy (ElevenLabs)</h4>
      <label class="ag-vo ${s.on ? 'cur' : ''}"><input type="checkbox" id="agSttOn" ${s.on ? 'checked' : ''}><span><b>Dokładne rozpoznawanie mowy</b><small>lepiej rozumie nazwy klientów i produktów (BOBST, EBSK…); tekst pojawia się na bieżąco, a wiadomość wysyła się po krótkiej ciszy (ok. 1,5 s). Wyłączone – dyktowanie przez telefon</small></span></label>
      <div class="ag-use ${s.limit > 0 && pct >= 100 ? 'full' : pct >= 80 ? 'warn' : ''}"><div class="ag-use-t"><b>Wykorzystane w tym miesiącu</b><span>${usedMin}${s.limit > 0 ? ` z ${s.limit}` : ''} min</span></div>
        ${s.limit > 0 ? `<div class="ag-use-bar"><i style="width:${pct}%"></i></div>` : ''}
        <div class="ag-use-s"><span>liczy się czas nagrania${s.limit > 0 ? '' : ' · bez limitu'}</span><span>limit odnowi się ${until}</span></div></div>
      ${s.ready ? '' : `<p class="ag-hello">${esc(s.why)}.</p>`}`;
  }
  async function savePrefs(p, msg) {
    try { st.status = { ...st.status, ...(await api('/api/agent/prefs', { method: 'POST', body: JSON.stringify(p) })) }; rename(); flash(msg); if (st.view === 'settings') { const y = body().scrollTop; showSettings(); body().scrollTop = y; } } catch (e) { flash(e.message); }
  }
  const saveName = () => savePrefs({ name: $('#agName').value.trim() }, 'Imię zapisane');
  function tryVoice(k) {
    unlockSpeech(); const p = VOICES.find((v) => v.k === k) || null;
    say(`Cześć${st.status?.user?.first ? `, ${st.status.user.first}` : ''}! Jestem ${aname()}. Tak brzmi głos ${p ? p.n : 'domyślny'}.`, p);
  }
  const CAM_PROMPT = 'Odczytaj to zdjęcie (wizytówka, szyld, ulotka albo dokument firmy). Wypisz dane firmy i osoby kontaktowej, sprawdź w internecie i w rejestrach brakujące dane (adres, NIP, telefon), sprawdź, czy nie ma jej już w CRM-ie, i zaproponuj dodanie jej jako potencjalnego klienta.';
  function badge() { const d = $('#agDot'); if (d) d.hidden = !st.status?.unread; }
  async function poll() { try { const s = await api('/api/agent/status'); st.status = { ...st.status, unread: s.unread }; badge(); } catch { /* offline */ } }
  const flash = (m) => { const el = $('#agPend'); if (!el) return; const n = document.createElement('span'); n.className = 'ag-flash'; n.textContent = m; el.appendChild(n); setTimeout(() => n.remove(), 3500); };

  /* ---------- załączniki ---------- */
  function pend() {
    const el = $('#agPend'); if (!el) return; const fl = [...el.querySelectorAll('.ag-flash')]; // komunikat o błędzie ma zostać widoczny
    el.innerHTML = st.att.map((a, k) => `<span class="ag-chipf ${a.id ? '' : 'up'}">${ficon(a)} ${esc(a.name)}${a.id ? '' : ' (wysyłam…)'}<i data-unatt="${k}" title="Usuń">${ic('x')}</i></span>`).join(''); el.append(...fl);
  }
  /* przeciąganie do okna (i na zamknięty przycisk): pliki, e-maile z Outlooka, zaznaczony tekst */
  function dropZone() {
    const ag = $('#ag'); const fab = $('#agFab'); let t = 0;
    const kind = (e) => { const x = [...(e.dataTransfer?.types || [])]; return x.includes('Files') ? 'f' : x.includes('text/plain') ? 't' : ''; };
    const off = () => { clearTimeout(t); ag.classList.remove('ag-dropping'); };
    const over = (e) => { const k = kind(e); if (!k || (k === 't' && e.target.id === 'agIn')) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; ag.classList.add('ag-dropping'); clearTimeout(t); t = setTimeout(off, 400); };
    const drop = (e) => {
      const k = kind(e); off(); if (!k || (k === 't' && e.target.id === 'agIn')) return; e.preventDefault(); e.stopPropagation();
      const fs = [...(e.dataTransfer.files || [])]; if (fs.length) { fs.forEach(upload); $('#agIn').focus(); return; }
      if (k === 'f') { flash('Program pocztowy nie oddał pliku. Zapisz wiadomość na dysku i przeciągnij plik albo wklej jej treść.'); return; }
      const x = e.dataTransfer.getData('text/plain').trim(); if (x) { const i = $('#agIn'); i.value = [i.value.trim(), x].filter(Boolean).join('\n\n').slice(0, 20000); grow(); i.focus(); }
    };
    ag.addEventListener('dragover', over); ag.addEventListener('drop', drop);
    fab.addEventListener('dragover', (e) => { if (!kind(e)) return; e.preventDefault(); if (!document.documentElement.classList.contains('ag-open') && !document.body.classList.contains('ag-open')) fab.click(); });
    fab.addEventListener('drop', drop);
  }
  async function upload(file) {
    if (st.att.length >= 10) { flash('Maksymalnie 10 plików naraz'); return; }
    if (file.size > 20 * 1024 * 1024) { flash(`${file.name}: plik jest większy niż 20 MB`); return; }
    const a = { name: file.name || 'plik', mime: file.type || '', size: file.size, id: null };
    st.att.push(a); pend();
    try {
      const r = await fetch(`${BASE}/files`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(a.name), 'X-File-Type': file.type || '' }, body: file });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Błąd ${r.status}`);
      const { extra = [], ...own } = j; Object.assign(a, own);
      // załączniki z e-maila (zdjęcia, PDF-y) jako osobne pliki – można usunąć niepotrzebne
      const room = Math.max(0, 10 - st.att.length); st.att.splice(st.att.indexOf(a) + 1, 0, ...extra.slice(0, room)); if (extra.length > room) flash(`Limit 10 plików: nie dodano ${extra.length - room} z e-maila`);
      if (j.mail) $('#agIn').placeholder = 'Kliknij Wyślij albo dopisz, co zrobić';
    } catch (e) { st.att = st.att.filter((x) => x !== a); flash(`${a.name}: ${e.message}`); }
    pend();
  }
  /* Dyktowanie: słucha, aż zrobisz 5 s przerwy, i wtedy sam wysyła (bez klikania „Wyślij”).
     Dotknięcie 🎤 albo „Anuluj” przerywa (tekst zostaje w polu), „Wyślij teraz” wysyła od razu. */
  const SILENCE_MS = 5000;
  let rec = null; let vs = null;
  /* iPhone/iPad: aplikacja z ekranu głównego pyta o mikrofon przy każdym nowym starcie rozpoznawania mowy.
     Dlatego: jeden strumień mikrofonu trzymany przez całą rozmowę głosową (i 3 min po niej) – Safari nie pyta
     ponownie, dopóki strumień działa; w tle (aplikacja schowana) strumień jest zwalniany. */
  const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let hold = null; let holdT = 0;
  async function micHold() {
    clearTimeout(holdT);
    if (!IOS || !navigator.mediaDevices?.getUserMedia) return;
    if (hold && hold.getAudioTracks().some((t) => t.readyState === 'live' && !t.muted && t.enabled)) return;
    hold?.getTracks().forEach((t) => t.stop()); hold = null;
    try { hold = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { hold = null; }
  }
  function micRelease(now) {
    clearTimeout(holdT);
    const go = () => { if (vs) return; hold?.getTracks().forEach((t) => t.stop()); hold = null; };
    if (now) go(); else holdT = setTimeout(go, 3 * 60e3);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') micRelease(true); });
  const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
  function vbar() {
    const bar = $('#agVbar'); if (!bar) return;
    bar.hidden = !vs; $('[data-ag=mic]')?.classList.toggle('rec', !!vs); $('#ag').classList.toggle('ag-listen', !!vs);
    if (!vs) return;
    const idle = Date.now() - (vs.last || vs.t0);
    if (vs.scribe) { $('#agVtxt').textContent = !vs.ready ? 'Łączę…' : !vs.heard ? 'Słucham… mów' : 'Słucham…'; return; }
    $('#agVtxt').textContent = !vs.heard ? 'Słucham… mów' : idle < 900 ? 'Słucham…' : `Wyślę za ${Math.max(1, Math.ceil((SILENCE_MS - idle) / 1000))} s`;
  }
  function listen() {
    const r = new (SR())(); r.lang = 'pl-PL'; r.interimResults = true; r.continuous = true; r.maxAlternatives = 5;
    r.onresult = (e) => {
      if (!vs || rec !== r) return;
      const res = [...e.results]; const best = res.map((x) => x[0].transcript).join('');
      if (best.trim()) { vs.heard = true; vs.last = Date.now(); }
      vs.cur = best;
      $('#agIn').value = `${vs.base}${vs.acc}${best}`.replace(/\s+/g, ' ').trimStart(); grow();
      // inne warianty rozpoznania (pomagają odgadnąć źle usłyszane nazwy klientów)
      vs.salts = []; res.forEach((x, k) => { if (x.isFinal) for (let j = 1; j < x.length && vs.salts.length < 6; j++) vs.salts.push(`${vs.base}${vs.acc}${res.map((y, m) => (m === k ? x[j].transcript : y[0].transcript)).join('')}`.trim()); });
      vbar();
    };
    r.onerror = (ev) => {
      if (!vs || rec !== r) return;
      if ((ev.error === 'not-allowed' || ev.error === 'service-not-allowed') && vs.starts <= 1) { flash('Brak dostępu do mikrofonu – zezwól na mikrofon w przeglądarce'); stopVoice(false); }
      else if (ev.error === 'audio-capture') { flash('Nie znaleziono mikrofonu'); stopVoice(false); }
    };
    r.onend = () => {
      if (rec !== r) return;
      rec = null;
      if (!vs) return;
      if (vs.cur) { vs.acc += `${vs.cur} `; vs.cur = ''; }
      vs.alts.push(...(vs.salts || [])); vs.salts = [];
      // przeglądarka sama kończy po krótkiej ciszy → słuchamy dalej, aż minie 5 s przerwy
      if (vs.starts < 40) { try { vs.starts++; rec = listen(); } catch { /* telefon nie pozwala wznowić – czekamy na koniec odliczania */ } }
    };
    r.start();
    return r;
  }
  /* Rozpoznawanie mowy ElevenLabs Scribe (przez serwer firmy): dźwięk 16 kHz → WebSocket → tekst na bieżąco.
     Koniec zdania wykrywa ElevenLabs (ok. 1,5 s ciszy) i wtedy wiadomość się wysyła. Przy błędzie – zwykłe dyktowanie telefonu. */
  const ACtx = window.AudioContext || window.webkitAudioContext;
  const useScribe = () => { const s = st.status?.stt; return !!(s && s.ready && s.on && window.WebSocket && ACtx && navigator.mediaDevices?.getUserMedia); };
  async function scribeStart(v) {
    const j = await api('/api/agent/stt-start', { method: 'POST', body: '{}' });
    if (vs !== v) return;
    let stream = null; let own = false;
    if (IOS && hold && hold.getAudioTracks().some((t) => t.readyState === 'live' && !t.muted && t.enabled)) stream = hold;
    else { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); own = true; }
    if (vs !== v) { if (own) stream.getTracks().forEach((t) => t.stop()); return; }
    const ctx = st.actx; try { await ctx.resume(); } catch { /* bez wznowienia */ }
    v.lastFrame = 0; v.peak = 0; v.readyAt = 0;
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${BASE}/stt-ws?t=${encodeURIComponent(j.ticket)}`); ws.binaryType = 'arraybuffer';
    v.sc = { ws, proc, src, stream, own };
    const ratio = ctx.sampleRate / 16000;
    proc.onaudioprocess = (e) => {
      const inp = e.inputBuffer.getChannelData(0);
      v.lastFrame = Date.now(); for (let i = 0; i < inp.length; i += 16) { const a = Math.abs(inp[i]); if (a > v.peak) v.peak = a; }
      if (ws.readyState !== 1) return; const n = Math.floor(inp.length / ratio); const out = new Int16Array(n);
      for (let i = 0; i < n; i++) {
        const a = Math.floor(i * ratio); const b = Math.min(inp.length, Math.floor((i + 1) * ratio)); let sum = 0;
        for (let k = a; k < b; k++) sum += inp[k];
        const x = Math.max(-1, Math.min(1, sum / Math.max(1, b - a))); out[i] = x < 0 ? x * 0x8000 : x * 0x7fff;
      }
      ws.send(out.buffer);
    };
    src.connect(proc); proc.connect(ctx.destination);
    const show = () => { $('#agIn').value = `${v.base}${v.acc}${v.cur}`.replace(/\s+/g, ' ').trimStart(); grow(); vbar(); };
    ws.onmessage = (ev) => {
      if (vs !== v) return; let o; try { o = JSON.parse(ev.data); } catch { return; }
      if (o.type === 'ready') { v.ready = true; v.readyAt = Date.now(); vbar(); } else if (o.type === 'partial') { if (o.text.trim()) { v.heard = true; v.last = Date.now(); } v.cur = o.text; show(); } else if (o.type === 'final') {
        if (o.text.trim()) { v.acc += `${o.text.trim()} `; v.heard = true; v.last = Date.now(); v.final = Date.now(); }
        v.cur = ''; show();
      } else if (o.type === 'error') v.scErr = o.error;
    };
    ws.onclose = () => { if (vs === v) scribeFail(v, v.scErr || (v.heard ? '' : 'Połączenie z rozpoznawaniem mowy przerwane')); };
  }
  function scribeStop(v) {
    const c = v.sc; v.sc = null; if (!c) return;
    try { c.proc.onaudioprocess = null; c.proc.disconnect(); c.src.disconnect(); } catch { /* już odłączone */ }
    if (c.own) c.stream.getTracks().forEach((t) => t.stop());
    try { c.ws.onclose = null; c.ws.close(); } catch { /* już zamknięte */ }
  }
  /** ElevenLabs niedostępny → dalej zwykłe dyktowanie telefonu (tekst w polu zostaje) */
  function scribeFail(v, msg) {
    if (vs !== v) return;
    scribeStop(v); v.scribe = false; v.cur = '';
    if (msg) flash(msg);
    if (st.status?.stt && msg) st.status.stt.ready = false; // do odświeżenia stanu – dyktowanie przez telefon
    if (!SR()) { stopVoice(false); return; }
    try { v.starts = 1; v.t0 = Date.now(); rec = listen(); vbar(); } catch { stopVoice(false); }
  }
  async function startVoice() {
    const sc = useScribe();
    if (!sc && !SR()) { flash('Ta przeglądarka nie obsługuje dyktowania – użyj Chrome albo Safari'); return; }
    // dźwięk dla ElevenLabs: jeden „odblokowany” dotknięciem kontekst audio na całą sesję (iPhone wymaga gestu)
    if (sc && st.actx && (st.actx.state === 'closed' || st.actx.state === 'interrupted')) { try { st.actx.close().catch(() => {}); } catch { /* już zamknięty */ } st.actx = null; }
    if (sc && !st.actx) { try { st.actx = new ACtx(); } catch { /* bez dźwięku */ } }
    if (sc && st.actx) st.actx.resume().catch(() => {});
    unlockSpeech();
    shush();
    await micHold();
    const v = $('#agIn').value.trim();
    vs = { base: v ? `${v} ` : '', acc: '', cur: '', alts: [], heard: false, t0: Date.now(), last: 0, starts: 1 };
    if (sc && st.actx) { const me = vs; me.scribe = true; scribeStart(me).catch((e) => scribeFail(me, e.message)); }
    else { try { rec = listen(); } catch (e) { vs = null; flash(`Mikrofon: ${e.message}`); return; } }
    // na komputerze kursor wraca do pola tekstu – Enter wysyła, można też poprawić tekst
    if (!matchMedia('(pointer:coarse)').matches) $('#agIn').focus();
    vs.iv = setInterval(() => {
      if (!vs) return;
      const idle = Date.now() - (vs.last || vs.t0);
      if (vs.scribe && vs.ready && !vs.heard && vs.readyAt && Date.now() - vs.readyAt > 3000 && (!vs.lastFrame || Date.now() - vs.lastFrame > 1500 || vs.peak < 1e-5)) {
        const me = vs; me.retry = (me.retry || 0) + 1; scribeFail(me, null); flash('Mikrofon nie podawał dźwięku – słucham przez telefon'); return;
      }
      if (!vs.heard && idle > 12000) { flash('Nic nie usłyszałem – dotknij „Mów” i powiedz jeszcze raz'); stopVoice(false); return; }
      // ElevenLabs zakończył zdanie (cisza ok. 1,5 s) i nic nowego nie słychać → wysyłam
      if (vs.scribe && vs.final && !vs.cur.trim() && Date.now() - vs.last >= 700) { stopVoice(true); return; }
      if (vs.heard && idle >= SILENCE_MS) { stopVoice(true); return; }
      vbar();
    }, 250);
    vbar();
  }
  function stopVoice(sendIt) {
    if (!vs) return;
    const v = vs; vs = null; clearInterval(v.iv);
    scribeStop(v);
    const r = rec; rec = null; try { r?.abort(); } catch { /* już zakończone */ }
    micRelease(false);
    vbar();
    const text = $('#agIn').value.trim();
    v.alts.push(...(v.salts || []));
    if (sendIt && text && st.car && /^(koniec|stop|wystarczy|to wszystko|dziękuję|dzięki|zakończ)[\s.!,]*$/i.test(text)) { $('#agIn').value = ''; grow(); flash('Koniec rozmowy głosowej'); say('Dobrze, kończę.'); return; }
    if (sendIt && text) { st.voice = { alts: [...new Set(v.alts)].filter((x) => x && x !== text).slice(0, 5) }; send(); }
    else if (text) st.voice = { alts: [...new Set(v.alts)].filter((x) => x && x !== text).slice(0, 5) };
  }
  function mic() { if (vs) stopVoice(false); else startVoice(); }

  /* ---------- kliknięcia ---------- */
  async function onClick(e) {
    const t = e.target.closest('[data-ag],[data-sug],[data-conv],[data-del],[data-run],[data-cancel],[data-say],[data-unatt],[data-try],[data-job-run],[data-job-tog],[data-job-del],[data-mem-del],[data-preset]');
    if (!t) return;
    if (t.dataset.ag === 'mailcopy') return copyMail(t);
    if (t.dataset.ag === 'mail') return openMail(t.dataset.cid);
    if (t.dataset.ag === 'screen') { try { localStorage.setItem('ag_screen', scrOn() ? '0' : '1'); } catch { /* */ } return scrShow(); }
    if (t.dataset.jobRun) return jobDo(`/api/agent/jobs/${t.dataset.jobRun}`, 'POST', { run: true }, 'Uruchomione – wynik pojawi się w rozmowie „Zadanie: …”');
    if (t.dataset.jobTog) return jobDo(`/api/agent/jobs/${t.dataset.jobTog}`, 'POST', { active: t.dataset.on === '1' }, t.dataset.on === '1' ? 'Wznowione' : 'Wstrzymane');
    if (t.dataset.jobDel) { if (confirm('Usunąć to zadanie?')) jobDo(`/api/agent/jobs/${t.dataset.jobDel}`, 'DELETE', null, 'Usunięte'); return; }
    if (t.dataset.memDel) return jobDo(`/api/agent/memory/${t.dataset.memDel}`, 'DELETE', null, 'Zapomniane');
    if (t.dataset.preset) return jobDo('/api/agent/jobs', 'POST', { preset: t.dataset.preset }, 'Zadanie dodane');
    if (t.dataset.try !== undefined) { e.preventDefault(); tryVoice(t.dataset.try); return; }
    if (t.dataset.unatt !== undefined) { st.att.splice(Number(t.dataset.unatt), 1); pend(); return; }
    if (t.dataset.say !== undefined) {
      unlockSpeech();
      if (speaking() && t.classList.contains('on')) { shush(); return; }
      const c = t.closest('.ag-m').cloneNode(true); c.querySelectorAll('.ag-tools,.ag-files,.ag-say').forEach((x) => x.remove());
      body().querySelectorAll('.ag-say.on').forEach((x) => x.classList.remove('on')); t.classList.add('on');
      say(c.innerText, preset(), null, 'read'); return;
    }
    if (t.dataset.del) {
      e.stopPropagation();
      if (!confirm('Usunąć tę rozmowę?')) return;
      await api(`/api/agent/convs/${t.dataset.del}`, { method: 'DELETE' }).catch((x) => alert(x.message));
      if (Number(t.dataset.del) === st.conv) hello();
      $('.ag-list')?.remove(); showList(); return;
    }
    if (t.dataset.sug) return send(t.dataset.sug);
    if (t.dataset.conv) return openConv(Number(t.dataset.conv));
    if (t.dataset.run || t.dataset.cancel) {
      const id = t.dataset.run || t.dataset.cancel;
      t.closest('.ag-act').querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try { const a = await api(`/api/agent/actions/${id}/${t.dataset.run ? 'run' : 'cancel'}`, { method: 'POST' }); putAct(a); if (a.mail && a.status === 'done') openMail(a.mail); } catch (x) { alert(x.message); t.closest('.ag-act').querySelectorAll('button').forEach((b) => { b.disabled = false; }); }
      return;
    }
    const a = t.dataset.ag;
    if (a === 'close') { stopVoice(false); shush(); toggle(false); }
    else if (a === 'new') { if (!st.busy) hello(); }
    else if (a === 'list') showList();
    else if (a === 'log') showLog();
    else if (a === 'access') showAccess();
    else if (a === 'admin') showAdmin();
    else if (a === 'voices') showVoices();
    else if (a === 'apollo') showApollo();
    else if (a === 'settings') showSettings();
    else if (a === 'savename') saveName();
    else if (a === 'shush') shush();
    else if (a === 'mic') mic();
    else if (a === 'attach') $('#agFile').click();
    else if (a === 'cam') $('#agCam').click();
    else if (a === 'vsend') stopVoice(true);
    else if (a === 'vcancel') stopVoice(false);
    else if (a === 'speak') {
      st.speak = !st.speak; localStorage.setItem('ag_speak', st.speak ? '1' : '0'); speakBtn();
      if (st.speak) { unlockSpeech(); flash('Odpowiedzi będą czytane na głos'); } else shush();
    }
    else if (a === 'wide') { st.wide = !st.wide; localStorage.setItem('ag_wide', st.wide ? '1' : '0'); $('#ag').classList.toggle('wide', st.wide); }
    else if (a === 'report') {
      $('.ag-list')?.remove(); body().innerHTML = '<div class="ag-hello">Przygotowuję raport tygodniowy (może potrwać 1–3 minuty)…</div><div class="ag-think"><i></i><i></i><i></i></div>';
      try { const j = await api('/api/agent/report', { method: 'POST' }); if (j.conv) openConv(j.conv); } catch (x) { body().innerHTML = `<div class="ag-err">${esc(x.message)}</div>`; }
    }
  }

  /* ---------- start: przycisk pokazuje się dopiero po zalogowaniu ---------- */
  async function check() {
    try {
      st.status = await api('/api/agent/status');
      markApollo();
      // w CRM-ie: bez dostępu do asystenta przycisk się nie pokazuje (administrator zawsze widzi, żeby móc nadać dostęp)
      if (IN_CRM && st.status.level === 'none' && !st.status.canManage) return true;
      mount();
      return true;
    } catch { return false; }
  }
  (async () => {
    if (await check()) return;
    const iv = setInterval(async () => { if (await check()) clearInterval(iv); }, 4000);
  })();
  window.agentAsk = (q) => { if (!$('#ag')) return; toggle(true); send(q); };
})();
