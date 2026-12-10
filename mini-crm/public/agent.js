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
  const st = { conv: null, busy: false, status: null, speak: localStorage.getItem('ag_speak') === '1', wide: localStorage.getItem('ag_wide') === '1', view: 'chat', att: [], voice: null };
  const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const ficon = (f) => (/pdf/.test(f.mime) ? '📕' : /sheet|csv/.test(f.mime) ? '📊' : /image/.test(f.mime) ? '🖼️' : /word/.test(f.mime) ? '📘' : '📄');
  /** plik do pobrania (utworzony przez asystenta) */
  const fileCard = (f) => `<div class="ag-file"><span class="ag-fi">${ficon(f)}</span><span class="ag-fn"><b>${esc(f.name)}</b><small>${kb(f.size)}</small></span>
    ${/pdf|image|html|text\/plain/.test(f.mime) ? `<a class="ag-btn sec" href="${BASE}/files/${f.id}?view=1" target="_blank" rel="noopener">Otwórz</a>` : ''}<a class="ag-btn" href="${BASE}/files/${f.id}" download="${esc(f.name)}">⬇ Pobierz</a></div>`;
  const filesHtml = (fs) => (fs && fs.length ? `<div class="ag-files">${fs.map(fileCard).join('')}</div>` : '');
  /** załączniki w dymku użytkownika */
  const attHtml = (fs) => (fs && fs.length ? `<div class="ag-att">${fs.map((f) => `<span>${ficon(f)} ${esc(f.name)}</span>`).join('')}</div>` : '');
  const SAY_BTN = '<button type="button" class="ag-say" data-say title="Przeczytaj na głos">🔊</button>';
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
    const L = String(src || '').replace(/\r/g, '').split('\n');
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
<button class="ag-fab" id="agFab" title="${esc(st.status?.name || 'Asystent AI')} (Ctrl+${HOTKEY.toUpperCase()})"><span>✨</span><span class="ag-lbl" id="agFabLbl">${esc(st.status?.name || 'Asystent')}</span><i class="ag-dot"></i></button>
<aside class="ag" id="ag" aria-label="Asystent AI">
  <div class="ag-hd">
    <button class="ag-ib" data-ag="list" title="Rozmowy">☰</button>
    <i class="ag-av">✨</i><b><span id="agTitle">${esc(st.status?.name || 'Asystent AI')}</span><small id="agSub">${esc(st.status?.sub || 'Polkrys · RTM · panel · internet')}</small></b>
    <button class="ag-ib" data-ag="new" title="Nowa rozmowa">＋</button>
    <button class="ag-ib" data-ag="speak" title="Czytaj wszystkie odpowiedzi na głos (wł./wył.)">🔇</button>
    <button class="ag-ib" data-ag="wide" title="Szerzej / węziej">⇔</button>
    <button class="ag-ib" data-ag="close" title="Zamknij">✕</button>
  </div>
  <div class="ag-body" id="agBody"></div>
  <div class="ag-vbar" id="agVbar" hidden><i class="ag-vdot"></i><b id="agVtxt">Słucham…</b><button type="button" class="ag-btn" data-ag="vsend">Wyślij teraz</button><button type="button" class="ag-btn sec" data-ag="vcancel">Anuluj</button></div>
  <div class="ag-pend" id="agPend"></div>
  <form class="ag-ft" id="agForm">
    <button type="button" class="ag-ib ag-att-b" data-ag="attach" title="Dołącz plik (PDF, zdjęcie, Excel, Word) – maks. 20 MB">📎</button>
    <button type="button" class="ag-ib ag-mic" data-ag="mic" title="Mów – wyślę sam po 5 s przerwy, odpowiedź przeczytam na głos"><span>🎤</span><small>Mów</small></button>
    <input type="file" id="agFile" multiple hidden accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.xlsx,.xlsm,.docx,.txt,.csv,.md,.json,application/pdf,image/*">
    <textarea id="agIn" rows="1" placeholder="Zapytaj o cokolwiek…"></textarea>
    <button class="ag-btn" id="agSend" title="Wyślij">➤</button>
  </form>
</aside>`);
    if (IN_CRM) { $('#agFab').classList.add('ag-crm'); $('#ag').classList.add('ag-crm'); }
    $('#agFab').onclick = () => toggle(true);
    $('#ag').addEventListener('click', onClick);
    $('#agForm').addEventListener('submit', (e) => { e.preventDefault(); unlockSpeech(); send(); });
    const ta = $('#agIn');
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); unlockSpeech(); send(); } });
    ta.addEventListener('input', () => { grow(); if (vs) stopVoice(false); });
    document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === HOTKEY) { e.preventDefault(); toggle(!document.body.classList.contains('ag-open')); } if (e.key === 'Escape' && document.body.classList.contains('ag-open') && !st.busy) toggle(false); });
    speakBtn();
    $('#agFile').addEventListener('change', (e) => { [...e.target.files].forEach(upload); e.target.value = ''; });
    $('#ag').addEventListener('paste', (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); fs.forEach(upload); } });
    $('#ag').addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
    $('#ag').addEventListener('drop', (e) => { const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) { e.preventDefault(); fs.forEach(upload); } });
    if ('speechSynthesis' in window) { speechSynthesis.getVoices(); speechSynthesis.addEventListener?.('voiceschanged', () => speechSynthesis.getVoices()); }
    $('#ag').classList.toggle('wide', st.wide);
    if (!('webkitSpeechRecognition' in window || 'SpeechRecognition' in window)) $('[data-ag=mic]').style.display = 'none';
  }
  const grow = () => { const t = $('#agIn'); t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 180)}px`; };
  function toggle(on) {
    document.body.classList.toggle('ag-open', on);
    if (on) { if (!st.loaded) { st.loaded = true; hello(); if (st.speak) say(greeting()); } if (!matchMedia('(pointer:coarse)').matches) setTimeout(() => $('#agIn').focus(), 200); }
  }
  const body = () => $('#agBody');
  const scroll = () => { const b = body(); b.scrollTop = b.scrollHeight; };
  const aname = () => st.status?.name || 'Asystent AI';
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
  const actHtml = (a) => {
    const stTxt = { pending: '', running: '⏳ Wykonuję…', done: `✅ Wykonano${a.result ? `: ${esc(a.result)}` : ''}`, error: `⚠️ Błąd: ${esc(a.result)}`, cancelled: '✕ Anulowano' }[a.status] || esc(a.status);
    return `<div class="ag-act ${a.status}" data-act="${a.id}"><h5>${a.icon} ${esc(a.label)} <small style="color:var(--mut)">#${a.id}</small></h5><pre>${esc(a.summary)}</pre>
      ${filesHtml(a.files)}${a.status === 'pending' ? `<div class="ag-btns"><button class="ag-btn" data-run="${a.id}">Wykonaj</button><button class="ag-btn sec" data-cancel="${a.id}">Anuluj</button></div>` : `<div class="ag-res">${stTxt}</div>`}</div>`;
  };
  const putAct = (a) => { const old = body().querySelector(`[data-act="${a.id}"]`); if (old) old.outerHTML = actHtml(a); else body().insertAdjacentHTML('beforeend', actHtml(a)); };
  const toolsHtml = (t) => (t && t.length ? `<div class="ag-tools">${[...new Set(t)].map((x) => `<span class="ag-chip">${esc(x)}</span>`).join('')}</div>` : '');

  async function openConv(id) {
    st.view = 'chat'; $('.ag-list')?.remove();
    body().innerHTML = '<div class="ag-think"><i></i><i></i><i></i></div>';
    try {
      const j = await api(`/api/agent/convs/${id}`);
      st.conv = j.conv.id; setTitle(j.conv.title);
      body().innerHTML = j.items.map((x) => (x.role === 'user' ? `<div class="ag-m ag-u">${attHtml(x.files)}${esc(x.text)}</div>`
        : x.role === 'action' ? actHtml(x.action) : `<div class="ag-m ag-a">${toolsHtml(x.tools)}${md(x.text)}${filesHtml(x.files)}${x.text.trim() ? SAY_BTN : ''}</div>`)).join('')
        + (j.conv.full ? '<div class="ag-err">Ta rozmowa jest już bardzo długa. Zacznij nową (＋), żeby asystent działał szybko.</div>' : '');
      scroll();
    } catch (e) { body().innerHTML = `<div class="ag-err">${esc(e.message)}</div>`; }
  }

  async function showList() {
    if ($('.ag-list')) { $('.ag-list').remove(); return; }
    const wrap = document.createElement('div'); wrap.className = 'ag-list'; wrap.innerHTML = '<div class="ag-think"><i></i><i></i><i></i></div>';
    $('#ag').appendChild(wrap);
    try {
      const list = await api('/api/agent/convs');
      const d = (ms) => new Date(ms).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
      wrap.innerHTML = `<button class="ag-c" data-ag="new"><span>＋ Nowa rozmowa</span></button>
        ${st.status?.canManage ? '<button class="ag-c" data-ag="access"><span>👥 Dostęp do asystenta (kto i jaki poziom)</span></button>' : ''}
        ${st.status?.log ? '<button class="ag-c" data-ag="log"><span>📒 Dziennik wykonanych akcji</span></button>' : ''}
        ${st.status?.email && st.status?.report && !st.status?.readOnly ? '<button class="ag-c" data-ag="report"><span>📊 Raport tygodniowy teraz (e-mail)</span></button>' : ''}
        <h4>Rozmowy</h4>${list.length ? list.map((c) => `<button class="ag-c ${c.id === st.conv ? 'cur' : ''}" data-conv="${c.id}"><span>${esc(c.title || 'Rozmowa')}</span><small>${d(c.updatedAt)}</small><i class="ag-ib" data-del="${c.id}" title="Usuń">🗑</i></button>`).join('') : '<p class="ag-hello" style="padding:0 10px">Brak rozmów.</p>'}`;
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

  /* ---------- wysyłanie i strumień odpowiedzi ---------- */
  async function send(textArg) {
    const ta = $('#agIn');
    if (vs && textArg === undefined) { stopVoice(true); return; }
    const text = (textArg ?? ta.value).trim();
    if (st.att.some((a) => !a.id)) { flash('Poczekaj, aż załącznik się wyśle…'); return; }
    const att = st.att.filter((a) => a.id);
    if ((!text && !att.length) || st.busy) return;
    const voice = textArg === undefined && st.voice ? st.voice : null; st.voice = null;
    st.att = []; pend();
    if (st.view !== 'chat') { st.view = 'chat'; if (!st.conv) body().innerHTML = ''; }
    $('.ag-list')?.remove();
    if (!st.conv) body().innerHTML = '';
    ta.value = ''; grow();
    st.busy = true; $('#agSend').disabled = true;
    body().insertAdjacentHTML('beforeend', `<div class="ag-m ag-u">${attHtml(att)}${esc(text)}</div>`);
    let cur = null; let raw = ''; let tools = []; let files = [];
    const newBubble = () => { raw = ''; tools = []; files = []; body().insertAdjacentHTML('beforeend', '<div class="ag-m ag-a"><div class="ag-think"><i></i><i></i><i></i> myślę…</div></div>'); cur = body().lastElementChild; };
    const paint = (thinking) => { if (cur) cur.innerHTML = toolsHtml(tools) + md(raw) + filesHtml(files) + (thinking ? '<div class="ag-think"><i></i><i></i><i></i></div>' : raw.trim() ? SAY_BTN : ''); scroll(); };
    newBubble(); scroll();
    let all = '';
    try {
      const r = await fetch(`${BASE}/chat`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conv: st.conv, text, files: att.map((a) => a.id), ...(voice ? { voice } : {}) }) });
      if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `Błąd ${r.status}`); }
      const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let k;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, k); buf = buf.slice(k + 2);
          const ev = (chunk.match(/^event: (.*)$/m) || [])[1]; const dl = (chunk.match(/^data: (.*)$/m) || [])[1];
          if (!ev || !dl) continue;
          const d = JSON.parse(dl);
          if (ev === 'conv') { st.conv = d.id; setTitle(d.title); }
          else if (ev === 'text') { raw += d.delta; all += d.delta; paint(true); }
          else if (ev === 'tool') { tools.push(d.label); paint(true); }
          else if (ev === 'file') { files.push(d); paint(true); }
          else if (ev === 'action') {
            if (body().querySelector(`[data-act="${d.id}"]`)) putAct(d);
            else { paint(false); putAct(d); newBubble(); paint(true); }
          } else if (ev === 'error') { paint(false); body().insertAdjacentHTML('beforeend', `<div class="ag-err">${esc(d.message)}</div>`); }
        }
      }
    } catch (e) {
      body().insertAdjacentHTML('beforeend', `<div class="ag-err">${esc(e.message)}</div>`);
    } finally {
      paint(false);
      if (cur && !raw.trim() && !tools.length && !files.length) cur.remove();
      st.busy = false; $('#agSend').disabled = false; scroll();
      // pytanie zadane głosem → odpowiedź też głosem (albo zawsze, gdy włączony głośnik)
      if ((st.speak || voice) && all.trim()) say(all);
    }
  }

  /* ---------- głos ---------- */
  const speakBtn = () => { const b = $('[data-ag=speak]'); if (!b) return; b.classList.toggle('on', st.speak); b.textContent = st.speak ? '🔊' : '🔇'; };
  /** iOS/Safari pozwala mówić tylko po geście użytkownika – „odblokowanie” przy kliknięciu */
  function unlockSpeech() {
    if (!('speechSynthesis' in window) || st.unlocked) return;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); st.unlocked = true; } catch { /* bez głosu */ }
  }
  const plVoice = () => { const vs = speechSynthesis.getVoices().filter((x) => /^pl/i.test(x.lang)); return vs.find((x) => /enhanced|premium|natural|neural|google|zosia|ewa|paulina/i.test(x.name)) || vs[0]; };
  /** tekst do czytania: bez znaczników, linków i tabel; dzielony na zdania (długie wypowiedzi przeglądarki ucinają) */
  function say(t) {
    if (!('speechSynthesis' in window)) { flash('Ta przeglądarka nie umie czytać na głos'); return; }
    speechSynthesis.cancel();
    const plain = String(t || '').replace(/```[\s\S]*?```/g, ' ').replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, ' ').replace(/\|/g, ', ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, 'link').replace(/[#*_`>•]/g, '').replace(/\n+/g, '. ').replace(/\s*\.\s*\./g, '.').replace(/\s+/g, ' ').trim().slice(0, 6000);
    const parts = []; let cur = '';
    for (const s of plain.split(/(?<=[.!?…;:])\s+/)) { if ((cur + ' ' + s).length > 220 && cur) { parts.push(cur); cur = s; } else cur = cur ? `${cur} ${s}` : s; }
    if (cur) parts.push(cur);
    const v = plVoice();
    parts.forEach((p) => { const u = new SpeechSynthesisUtterance(p); u.lang = 'pl-PL'; u.rate = 1.05; if (v) u.voice = v; speechSynthesis.speak(u); });
  }
  const flash = (m) => { const el = $('#agPend'); if (!el) return; const n = document.createElement('span'); n.className = 'ag-flash'; n.textContent = m; el.appendChild(n); setTimeout(() => n.remove(), 3500); };

  /* ---------- załączniki ---------- */
  function pend() {
    const el = $('#agPend'); if (!el) return;
    el.innerHTML = st.att.map((a, k) => `<span class="ag-chipf ${a.id ? '' : 'up'}">${ficon(a)} ${esc(a.name)}${a.id ? '' : ' ⏳'}<i data-unatt="${k}" title="Usuń">✕</i></span>`).join('');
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
      Object.assign(a, j);
    } catch (e) { st.att = st.att.filter((x) => x !== a); flash(`${a.name}: ${e.message}`); }
    pend();
  }
  /* Dyktowanie: słucha, aż zrobisz 5 s przerwy, i wtedy sam wysyła (bez klikania „Wyślij”).
     Dotknięcie 🎤 albo „Anuluj” przerywa (tekst zostaje w polu), „Wyślij teraz” wysyła od razu. */
  const SILENCE_MS = 5000;
  let rec = null; let vs = null;
  const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
  function vbar() {
    const bar = $('#agVbar'); if (!bar) return;
    bar.hidden = !vs; $('[data-ag=mic]')?.classList.toggle('rec', !!vs); $('#ag').classList.toggle('ag-listen', !!vs);
    if (!vs) return;
    const idle = Date.now() - (vs.last || vs.t0);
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
  function startVoice() {
    if (!SR()) { flash('Ta przeglądarka nie obsługuje dyktowania – użyj Chrome albo Safari'); return; }
    unlockSpeech();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    const v = $('#agIn').value.trim();
    vs = { base: v ? `${v} ` : '', acc: '', cur: '', alts: [], heard: false, t0: Date.now(), last: 0, starts: 1 };
    try { rec = listen(); } catch (e) { vs = null; flash(`Mikrofon: ${e.message}`); return; }
    vs.iv = setInterval(() => {
      if (!vs) return;
      const idle = Date.now() - (vs.last || vs.t0);
      if (!vs.heard && idle > 12000) { flash('Nic nie usłyszałem – dotknij 🎤 i powiedz jeszcze raz'); stopVoice(false); return; }
      if (vs.heard && idle >= SILENCE_MS) { stopVoice(true); return; }
      vbar();
    }, 250);
    vbar();
  }
  function stopVoice(sendIt) {
    if (!vs) return;
    const v = vs; vs = null; clearInterval(v.iv);
    const r = rec; rec = null; try { r?.abort(); } catch { /* już zakończone */ }
    vbar();
    const text = $('#agIn').value.trim();
    v.alts.push(...(v.salts || []));
    if (sendIt && text) { st.voice = { alts: [...new Set(v.alts)].filter((x) => x && x !== text).slice(0, 5) }; send(); }
    else if (text) st.voice = { alts: [...new Set(v.alts)].filter((x) => x && x !== text).slice(0, 5) };
  }
  function mic() { if (vs) stopVoice(false); else startVoice(); }

  /* ---------- kliknięcia ---------- */
  async function onClick(e) {
    const t = e.target.closest('[data-ag],[data-sug],[data-conv],[data-del],[data-run],[data-cancel],[data-say],[data-unatt]');
    if (!t) return;
    if (t.dataset.unatt !== undefined) { st.att.splice(Number(t.dataset.unatt), 1); pend(); return; }
    if (t.dataset.say !== undefined) {
      unlockSpeech();
      if ('speechSynthesis' in window && speechSynthesis.speaking && t.classList.contains('on')) { speechSynthesis.cancel(); t.classList.remove('on'); return; }
      const c = t.closest('.ag-m').cloneNode(true); c.querySelectorAll('.ag-tools,.ag-files,.ag-say').forEach((x) => x.remove());
      body().querySelectorAll('.ag-say.on').forEach((x) => x.classList.remove('on')); t.classList.add('on');
      say(c.innerText); return;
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
      try { putAct(await api(`/api/agent/actions/${id}/${t.dataset.run ? 'run' : 'cancel'}`, { method: 'POST' })); } catch (x) { alert(x.message); t.closest('.ag-act').querySelectorAll('button').forEach((b) => { b.disabled = false; }); }
      return;
    }
    const a = t.dataset.ag;
    if (a === 'close') { stopVoice(false); toggle(false); }
    else if (a === 'new') { if (!st.busy) hello(); }
    else if (a === 'list') showList();
    else if (a === 'log') showLog();
    else if (a === 'access') showAccess();
    else if (a === 'mic') mic();
    else if (a === 'attach') $('#agFile').click();
    else if (a === 'vsend') stopVoice(true);
    else if (a === 'vcancel') stopVoice(false);
    else if (a === 'speak') {
      st.speak = !st.speak; localStorage.setItem('ag_speak', st.speak ? '1' : '0'); speakBtn();
      if (st.speak) { unlockSpeech(); flash('🔊 Odpowiedzi będą czytane na głos'); } else if ('speechSynthesis' in window) speechSynthesis.cancel();
    }
    else if (a === 'wide') { st.wide = !st.wide; localStorage.setItem('ag_wide', st.wide ? '1' : '0'); $('#ag').classList.toggle('wide', st.wide); }
    else if (a === 'report') {
      $('.ag-list')?.remove(); body().innerHTML = '<div class="ag-hello">📊 Przygotowuję raport tygodniowy (może potrwać 1–3 minuty)…</div><div class="ag-think"><i></i><i></i><i></i></div>';
      try { const j = await api('/api/agent/report', { method: 'POST' }); if (j.conv) openConv(j.conv); } catch (x) { body().innerHTML = `<div class="ag-err">${esc(x.message)}</div>`; }
    }
  }

  /* ---------- start: przycisk pokazuje się dopiero po zalogowaniu ---------- */
  async function check() {
    try {
      st.status = await api('/api/agent/status');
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
