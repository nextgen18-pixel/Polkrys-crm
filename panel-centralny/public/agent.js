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
  const st = { conv: null, busy: false, status: null, speak: localStorage.getItem('ag_speak') === '1', wide: localStorage.getItem('ag_wide') === '1', view: 'chat' };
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
    <b><span id="agTitle">${esc(st.status?.name || 'Asystent AI')}</span><small id="agSub">${esc(st.status?.sub || 'Polkrys · RTM · panel · internet')}</small></b>
    <button class="ag-ib" data-ag="new" title="Nowa rozmowa">＋</button>
    <button class="ag-ib" data-ag="speak" title="Czytaj odpowiedzi na głos">🔈</button>
    <button class="ag-ib" data-ag="wide" title="Szerzej / węziej">⇔</button>
    <button class="ag-ib" data-ag="close" title="Zamknij">✕</button>
  </div>
  <div class="ag-body" id="agBody"></div>
  <form class="ag-ft" id="agForm">
    <button type="button" class="ag-ib ag-mic" data-ag="mic" title="Mów (polski)">🎤</button>
    <textarea id="agIn" rows="1" placeholder="Zapytaj o cokolwiek…"></textarea>
    <button class="ag-btn" id="agSend" title="Wyślij">➤</button>
  </form>
</aside>`);
    if (IN_CRM) { $('#agFab').classList.add('ag-crm'); $('#ag').classList.add('ag-crm'); }
    $('#agFab').onclick = () => toggle(true);
    $('#ag').addEventListener('click', onClick);
    $('#agForm').addEventListener('submit', (e) => { e.preventDefault(); send(); });
    const ta = $('#agIn');
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    ta.addEventListener('input', grow);
    document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === HOTKEY) { e.preventDefault(); toggle(!document.body.classList.contains('ag-open')); } if (e.key === 'Escape' && document.body.classList.contains('ag-open') && !st.busy) toggle(false); });
    $('[data-ag=speak]').classList.toggle('on', st.speak);
    $('#ag').classList.toggle('wide', st.wide);
    if (!('webkitSpeechRecognition' in window || 'SpeechRecognition' in window)) $('[data-ag=mic]').style.display = 'none';
  }
  const grow = () => { const t = $('#agIn'); t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 180)}px`; };
  function toggle(on) {
    document.body.classList.toggle('ag-open', on);
    if (on) { if (!st.loaded) { st.loaded = true; hello(); if (st.speak) say(greeting()); } setTimeout(() => $('#agIn').focus(), 200); }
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
      ${a.status === 'pending' ? `<div class="ag-btns"><button class="ag-btn" data-run="${a.id}">Wykonaj</button><button class="ag-btn sec" data-cancel="${a.id}">Anuluj</button></div>` : `<div class="ag-res">${stTxt}</div>`}</div>`;
  };
  const putAct = (a) => { const old = body().querySelector(`[data-act="${a.id}"]`); if (old) old.outerHTML = actHtml(a); else body().insertAdjacentHTML('beforeend', actHtml(a)); };
  const toolsHtml = (t) => (t && t.length ? `<div class="ag-tools">${[...new Set(t)].map((x) => `<span class="ag-chip">${esc(x)}</span>`).join('')}</div>` : '');

  async function openConv(id) {
    st.view = 'chat'; $('.ag-list')?.remove();
    body().innerHTML = '<div class="ag-think"><i></i><i></i><i></i></div>';
    try {
      const j = await api(`/api/agent/convs/${id}`);
      st.conv = j.conv.id; setTitle(j.conv.title);
      body().innerHTML = j.items.map((x) => (x.role === 'user' ? `<div class="ag-m ag-u">${esc(x.text)}</div>`
        : x.role === 'action' ? actHtml(x.action) : `<div class="ag-m ag-a">${toolsHtml(x.tools)}${md(x.text)}</div>`)).join('')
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
    const text = (textArg ?? ta.value).trim();
    if (!text || st.busy) return;
    if (st.view !== 'chat') { st.view = 'chat'; if (!st.conv) body().innerHTML = ''; }
    $('.ag-list')?.remove();
    if (!st.conv) body().innerHTML = '';
    ta.value = ''; grow();
    st.busy = true; $('#agSend').disabled = true;
    body().insertAdjacentHTML('beforeend', `<div class="ag-m ag-u">${esc(text)}</div>`);
    let cur = null; let raw = ''; let tools = [];
    const newBubble = () => { raw = ''; tools = []; body().insertAdjacentHTML('beforeend', '<div class="ag-m ag-a"><div class="ag-think"><i></i><i></i><i></i> myślę…</div></div>'); cur = body().lastElementChild; };
    const paint = (thinking) => { if (cur) cur.innerHTML = toolsHtml(tools) + md(raw) + (thinking ? '<div class="ag-think"><i></i><i></i><i></i></div>' : ''); scroll(); };
    newBubble(); scroll();
    let all = '';
    try {
      const r = await fetch(`${BASE}/chat`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conv: st.conv, text }) });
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
      if (cur && !raw.trim() && !tools.length) cur.remove();
      st.busy = false; $('#agSend').disabled = false; scroll();
      if (st.speak && all.trim()) say(all);
    }
  }

  /* ---------- głos ---------- */
  function say(t) {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const plain = t.replace(/```[\s\S]*?```/g, '').replace(/\|/g, ' ').replace(/[#*_`>]/g, '').replace(/https?:\/\/\S+/g, 'link').slice(0, 3000);
    const u = new SpeechSynthesisUtterance(plain); u.lang = 'pl-PL';
    const v = speechSynthesis.getVoices().find((x) => /^pl/i.test(x.lang)); if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  let rec = null;
  function mic() {
    const btn = $('[data-ag=mic]');
    if (rec) { rec.stop(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    rec = new SR(); rec.lang = 'pl-PL'; rec.interimResults = true; rec.continuous = false;
    const base = $('#agIn').value ? `${$('#agIn').value.trim()} ` : '';
    rec.onresult = (e) => { $('#agIn').value = base + [...e.results].map((x) => x[0].transcript).join(''); grow(); };
    rec.onend = () => { btn.classList.remove('rec'); const auto = rec?.autoSend; rec = null; if (auto && $('#agIn').value.trim()) send(); };
    rec.onerror = () => { btn.classList.remove('rec'); };
    rec.autoSend = true;
    btn.classList.add('rec'); rec.start();
  }

  /* ---------- kliknięcia ---------- */
  async function onClick(e) {
    const t = e.target.closest('[data-ag],[data-sug],[data-conv],[data-del],[data-run],[data-cancel]');
    if (!t) return;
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
    if (a === 'close') toggle(false);
    else if (a === 'new') { if (!st.busy) hello(); }
    else if (a === 'list') showList();
    else if (a === 'log') showLog();
    else if (a === 'access') showAccess();
    else if (a === 'mic') mic();
    else if (a === 'speak') { st.speak = !st.speak; localStorage.setItem('ag_speak', st.speak ? '1' : '0'); t.classList.toggle('on', st.speak); if (!st.speak && 'speechSynthesis' in window) speechSynthesis.cancel(); }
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
