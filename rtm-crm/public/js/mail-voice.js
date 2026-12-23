'use strict';
/* E-mail z głosu: osoba mówi w skrócie, co ma być w e-mailu → tekst mowy → Kris układa z tego e-mail (email.js).
   Mowa na tekst: ElevenLabs Scribe przez serwer firmy (te same bilety i limity co rozmowa z Krisem), a gdy niedostępny –
   rozpoznawanie mowy przeglądarki. Pauzy nie kończą nagrania: kończy je „Gotowe” albo Enter. Plik identyczny w obu CRM-ach. */
const MV = { ctx: null, cur: null, MAX: 5 * 60e3 };
const MV_CTX = window.AudioContext || window.webkitAudioContext;
/** wołać od razu po kliknięciu – iPhone odblokowuje dźwięk tylko w reakcji na dotknięcie */
function mvUnlock() {
  if (!MV_CTX) return;
  if (!MV.ctx || MV.ctx.state === 'closed' || MV.ctx.state === 'interrupted') { try { MV.ctx = new MV_CTX(); } catch { MV.ctx = null; } }
  MV.ctx?.resume().catch(() => {});
}
/** przeglądarka na Androidzie oddaje czasem to samo zdanie kilka razy, coraz dłuższe – zostaje ostatnia wersja */
function mvJoin(parts) {
  const out = [];
  for (const x of parts) { const t = String(x).trim(); if (!t) continue; const p = out[out.length - 1]; if (p && t.toLowerCase().startsWith(p.toLowerCase())) out[out.length - 1] = t; else out.push(t); }
  return out.join(' ');
}
/** stt = status.stt z /api/kris/status; show(tekst, stan) – na bieżąco; done(tekst) – po zakończeniu; fail(komunikat) */
function mvStart({ stt, show, done, fail }) {
  mvStop(false); if (typeof dictStop === 'function') dictStop();
  const v = { acc: '', cur: '', t0: Date.now(), state: 'wait', note: '', sc: null, rec: null, ended: false, starts: 0 }; MV.cur = v;
  const text = () => `${v.acc} ${v.cur}`.replace(/\s+/g, ' ').trim();
  const tell = () => { if (!v.ended) show(text(), v.state, v.note, v.state === 'wait' ? '' : v.sc ? 'Słucha Scribe, ten sam co u Krisa.' : 'Słucha przeglądarka, nie Scribe.'); };
  const drop = () => { const c = v.sc; v.sc = null; if (c) { try { c.proc.onaudioprocess = null; c.proc.disconnect(); c.src.disconnect(); } catch { /* już odłączone */ } c.stream.getTracks().forEach((t) => t.stop()); try { c.ws.onclose = null; c.ws.close(); } catch { /* już zamknięte */ } } const r = v.rec; v.rec = null; try { r?.abort(); } catch { /* już zakończone */ } };
  const close = (msg) => { if (v.ended) return; v.ended = true; clearInterval(v.iv); const t = text(); drop(); if (MV.cur === v) MV.cur = null; if (msg) fail(msg, t); else done(t); };
  const browser = (note) => {
    if (v.ended) return; drop(); if (v.cur) { v.acc = text(); v.cur = ''; } if (note) v.note = note;
    if (!SpeechRec) return close(isIOS ? 'Nagrywanie tu nie działa. Użyj mikrofonu na klawiaturze iPhone’a w polu poniżej.' : 'Ta przeglądarka nie rozpoznaje mowy. Użyj Chrome albo Edge.');
    const r = new SpeechRec(); v.rec = r; v.starts++; r.lang = 'pl-PL'; r.continuous = true; r.interimResults = true;
    r.onstart = () => { v.state = 'on'; tell(); };
    r.onresult = (e) => { if (v.rec !== r) return; v.cur = mvJoin([...e.results].map((x) => x[0].transcript)); tell(); };
    r.onerror = (e) => {
      if (v.rec !== r) return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') close('Brak zgody na mikrofon. Zezwól na niego w ustawieniach przeglądarki.');
      else if (e.error === 'audio-capture') close('Nie znaleziono mikrofonu.'); else if (e.error === 'network') close('Rozpoznawanie mowy wymaga internetu.');
    };
    // przeglądarka sama kończy po ciszy → słuchamy dalej, aż osoba kliknie „Gotowe”
    r.onend = () => { if (v.rec !== r || v.ended) return; v.acc = text(); v.cur = ''; if (v.state === 'end') return close(); if (v.starts < 60) setTimeout(() => { if (!v.ended && v.rec === r && v.state !== 'end') browser(); }, 150); else close(); };
    try { r.start(); } catch (e) { close(`Mikrofon: ${e.message}`); }
  };
  const scribe = async () => {
    const j = await api('/api/kris/stt-start', { method: 'POST', body: {} }); if (v.ended) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
    if (v.ended) return stream.getTracks().forEach((t) => t.stop());
    const ctx = MV.ctx; try { await ctx.resume(); } catch { /* bez wznowienia */ }
    const src = ctx.createMediaStreamSource(stream); const proc = ctx.createScriptProcessor(4096, 1, 1); const ratio = ctx.sampleRate / 16000;
    const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/kris/stt-ws?t=${encodeURIComponent(j.ticket)}`); ws.binaryType = 'arraybuffer';
    v.sc = { ws, proc, src, stream }; v.frames = 0; v.peak = 0;
    proc.onaudioprocess = (e) => {
      const inp = e.inputBuffer.getChannelData(0); v.frames++; for (let i = 0; i < inp.length; i += 16) v.peak = Math.max(v.peak, Math.abs(inp[i]));
      if (ws.readyState !== 1) return; const n = Math.floor(inp.length / ratio); const out = new Int16Array(n);
      for (let i = 0; i < n; i++) { const a = Math.floor(i * ratio); const b = Math.min(inp.length, Math.floor((i + 1) * ratio)); let s = 0; for (let k = a; k < b; k++) s += inp[k]; const x = Math.max(-1, Math.min(1, s / Math.max(1, b - a))); out[i] = x < 0 ? x * 0x8000 : x * 0x7fff; }
      ws.send(out.buffer);
    };
    src.connect(proc); proc.connect(ctx.destination);
    ws.onmessage = (e) => {
      if (v.ended) return; let o; try { o = JSON.parse(e.data); } catch { return; }
      if (o.type === 'ready') { v.state = v.state === 'end' ? 'end' : 'on'; v.ready = Date.now(); } else if (o.type === 'partial') v.cur = o.text; else if (o.type === 'final') { v.acc = `${v.acc} ${o.text}`.trim(); v.cur = ''; if (v.state === 'end') return close(); } else if (o.type === 'error') v.err = o.error;
      tell();
    };
    // połączenie padło w trakcie: tekst zostaje, słuchamy dalej przez przeglądarkę
    ws.onclose = () => { if (v.ended) return; if (v.state === 'end') return close(); browser(v.err || 'Połączenie z rozpoznawaniem mowy przerwane, słucham dalej przez przeglądarkę.'); };
  };
  v.finish = () => {
    if (v.ended || v.state === 'end') return; const was = v.state; v.state = 'end'; tell();
    if (was === 'wait') return close();
    if (v.sc) { const c = v.sc; setTimeout(() => { if (v.ended || v.sc !== c) return; c.proc.onaudioprocess = null; c.stream.getTracks().forEach((t) => t.stop()); setTimeout(() => { if (v.ended) return; if (!v.cur.trim()) return close(); try { c.ws.send(JSON.stringify({ commit: true })); } catch { return close(); } }, 700); }, 250); } // ostatnie słowo dochodzi z opóźnieniem
    else try { v.rec.stop(); } catch { return close(); }
    setTimeout(() => close(), 3800);
  };
  v.cancel = () => { if (v.ended) return; v.ended = true; clearInterval(v.iv); drop(); if (MV.cur === v) MV.cur = null; };
  v.iv = setInterval(() => {
    if (v.sc && v.ready && v.state === 'on' && !text() && Date.now() - v.ready > 4000 && (!v.frames || v.peak < 1e-5)) return browser('Mikrofon nie podawał dźwięku, próbuję przez przeglądarkę.');
    if (Date.now() - v.t0 > MV.MAX) return v.finish(); tell();
  }, 500);
  tell();
  if (stt?.ready && stt.on && MV_CTX && MV.ctx && window.WebSocket && navigator.mediaDevices?.getUserMedia) scribe().catch((e) => { if (v.ended) return; if (e.name === 'NotAllowedError') return close('Brak zgody na mikrofon. Zezwól na niego w ustawieniach przeglądarki.'); if (e.name === 'NotFoundError') return close('Nie znaleziono mikrofonu.'); browser(e.message); });
  else browser();
  return v;
}
/** kończy bieżące nagranie: true = z wynikiem, false = bez */
function mvStop(ok) { const v = MV.cur; if (!v) return; if (ok) v.finish(); else v.cancel(); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && MV.cur) { MV.cur.hidden = true; mvStop(true); } });

/** okienko nagrywania w elemencie host: licznik, tekst na żywo, „Gotowe” i „Anuluj”. done(tekst, czyPrzerwanePrzezUkrycieStrony), fail(komunikat, tekst), toggle(widoczne) */
function mvPanel(host, { stt, okText, toggle, done, fail }) {
  const hide = () => { host.hidden = true; host.innerHTML = ''; toggle?.(false); }; const t0 = Date.now(); let v = null;
  host.innerHTML = `<div class="em-vt"><i class="rec-dot"></i><b data-t>Łączę…</b><span class="muted small" data-c>0:00</span></div><p class="em-vx" data-x></p><p class="small muted" data-n></p><div class="btn-row"><button type="button" class="btn pri" data-mv-ok>${esc(okText)}</button><button type="button" class="btn" data-mv-no>Anuluj</button></div>`;
  host.hidden = false; toggle?.(true); host.scrollIntoView({ block: 'nearest' }); const V = (k) => host.querySelector(`[data-${k}]`);
  host.onclick = (e) => { if (e.target.closest('[data-mv-ok]')) v?.finish(); else if (e.target.closest('[data-mv-no]')) { v?.cancel(); hide(); } };
  v = mvStart({ stt,
    show: (t, state, note, who) => {
      if (!host.isConnected) return mvStop(false); if (!V('t')) return; const s = Math.floor((Date.now() - t0) / 1000);
      V('t').textContent = state === 'wait' ? 'Łączę…' : state === 'end' ? 'Kończę…' : 'Słucham, mów'; V('c').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} z 5:00`;
      const x = V('x'); if (x.textContent !== t) { x.textContent = t; x.scrollTop = x.scrollHeight; }
      V('n').textContent = [note || who, state === 'on' && !t ? 'Możesz robić przerwy. Nagranie kończysz przyciskiem albo klawiszem Enter.' : ''].filter(Boolean).join(' '); if (state === 'end') host.querySelectorAll('button').forEach((y) => { y.disabled = true; });
    },
    done: (t) => { if (!host.isConnected) return; hide(); done(t, !!v?.hidden); },
    fail: (m, t) => { if (!host.isConnected) return; hide(); fail(m, t); } });
}
