'use strict';
/* Polkrys CRM v2 – baza: pomocnicze, okna, logowanie, szkielet aplikacji, nawigacja */

const $app = document.getElementById('app');
const $modal = document.getElementById('modal-root');
const $toast = document.getElementById('toast');

const S = {
  cfg: null, me: null,
  view: null,              // id aktualnej sekcji
  clients: [], clientsAt: 0,
  expanded: new Set(), detail: new Map(),
  filters: {},             // per sekcja
  sort: { key: 'name', dir: 1 },
  q: '',
  lists: [], listsAt: 0,
  calMonth: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(),
  full: null,              // otwarte spotkanie / lista na pełnym ekranie
  dash: { days: 1, scope: 'mine', owner: '', bok: '' },
  sideOpen: false,
};

/* ---------------- Pomocnicze ---------------- */
/* Oznaczenia @osoba: podświetlenie w tekście (tekst już zabezpieczony esc) */
function hlMentions(html) {
  const users = (S.cfg?.users || []).slice().sort((a, b) => b.name.length - a.name.length);
  if (!users.length || !html.includes('@')) return html;
  const reEsc = (x) => esc(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`@(${users.flatMap((u) => [reEsc(u.name), reEsc(u.login)]).join('|')})(?![\\p{L}\\d])`, 'giu');
  return html.replace(re, (m) => `<b class="mention">${m}</b>`);
}
/* Podpowiadanie osób po wpisaniu „@” w polach z atrybutem data-mention */
const $mention = (() => { const el = document.createElement('div'); el.className = 'mention-pop glass-strong'; el.hidden = true; document.body.appendChild(el); return el; })();
let mentionCtx = null;
function mentionQuery(el) {
  const pos = el.selectionStart ?? el.value.length;
  const before = el.value.slice(0, pos);
  const m = before.match(/(?:^|\s)@([\p{L}\d._-]*(?: [\p{L}]*)?)$/u);
  return m ? { start: pos - m[1].length - 1, q: m[1].toLowerCase(), end: pos } : null;
}
function showMentions(el) {
  const ctx = mentionQuery(el);
  const list = ctx ? (S.cfg?.users || []).filter((u) => u.id !== S.me?.id && (u.name.toLowerCase().includes(ctx.q) || u.login.toLowerCase().startsWith(ctx.q))).slice(0, 6) : [];
  if (!ctx || !list.length) { $mention.hidden = true; mentionCtx = null; return; }
  mentionCtx = { el, ctx, list, sel: 0 };
  $mention.innerHTML = '<div class="mp-h">Oznacz osobę – dostanie powiadomienie</div>' + list.map((u, i) => `<button type="button" data-mi="${i}" class="${i === 0 ? 'on' : ''}">${avatar(u.id)} ${esc(u.name)} <small>@${esc(u.login)}</small></button>`).join('');
  const r = el.getBoundingClientRect();
  $mention.style.left = `${Math.min(r.left, innerWidth - 270)}px`;
  $mention.style.top = `${Math.min(r.bottom + 4, innerHeight - 220)}px`;
  $mention.hidden = false;
}
function pickMention(i) {
  if (!mentionCtx) return;
  const { el, ctx, list } = mentionCtx;
  const u = list[i];
  el.value = `${el.value.slice(0, ctx.start)}@${u.name} ${el.value.slice(ctx.end)}`;
  const p = ctx.start + u.name.length + 2;
  el.focus(); el.setSelectionRange(p, p);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  $mention.hidden = true; mentionCtx = null;
}
document.addEventListener('input', (e) => { if (e.target.matches?.('[data-mention]')) showMentions(e.target); });
document.addEventListener('keydown', (e) => {
  if (!mentionCtx || $mention.hidden || e.target !== mentionCtx.el) return;
  const btns = $mention.querySelectorAll('[data-mi]');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mentionCtx.sel = (mentionCtx.sel + (e.key === 'ArrowDown' ? 1 : btns.length - 1)) % btns.length; btns.forEach((b, i) => b.classList.toggle('on', i === mentionCtx.sel)); }
  else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); pickMention(mentionCtx.sel); }
  else if (e.key === 'Escape') { $mention.hidden = true; mentionCtx = null; }
}, true);
$mention.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-mi]'); if (b) { e.preventDefault(); pickMention(Number(b.dataset.mi)); } });
document.addEventListener('focusout', (e) => { if (mentionCtx && e.target === mentionCtx.el) setTimeout(() => { $mention.hidden = true; mentionCtx = null; }, 150); });

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const DAYS = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb'];
function fmtDate(ms) { if (!ms) return ''; const d = new Date(ms); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; }
function fmtDT(ms) { if (!ms) return ''; const d = new Date(ms); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
const hm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function fmtWhen(ms, withTime = true) {
  const d = new Date(ms);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - t) / 864e5);
  const day = diff === 0 ? 'dziś' : diff === 1 ? 'jutro' : diff === -1 ? 'wczoraj'
    : `${DAYS[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}${d.getFullYear() !== t.getFullYear() ? '.' + d.getFullYear() : ''}`;
  return withTime ? `${day} · ${hm(ms)}` : day;
}
function fmtAgo(ms) {
  if (!ms) return '–';
  const m = Math.round((Date.now() - ms) / 60e3);
  if (m < 1) return 'przed chwilą';
  if (m < 60) return `${m} min temu`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} godz. temu`;
  const d = Math.round(h / 24);
  return d < 45 ? `${d} dni temu` : fmtDate(ms);
}
function toLocalInput(d) { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
const fmtSize = (b) => (b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b / 1048576).toFixed(1) + ' MB');
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase() || '').join('');
const userById = (id) => S.cfg?.users.find((u) => u.id === id);
const userName = (id) => userById(id)?.name || '';
const ROLE_NAMES = { admin: 'Administrator', sales: 'Handlowiec', bok: 'BOK' };
const AV_COLORS = ['#002776', '#579ADE', '#2E9E6E', '#8E4EC6', '#E6643E', '#3F7AB6', '#B8860B'];
function avatar(id, small = true, extra = '') {
  const u = userById(id);
  if (!u) return '';
  const c = u.role === 'bok' ? '#E6643E' : AV_COLORS[id % AV_COLORS.length];
  return `<span class="av ${small ? 's' : ''} ${extra}" style="background:${c}" title="${esc(u.name)}">${esc(initials(u.name))}</span>`;
}
const GROUP_COLORS = { red: '#E94F37', orange: '#F28C28', yellow: '#E2B700', green: '#2E9E6E', blue: '#579ADE', purple: '#8E4EC6', grey: '#B7BDCA', navy: '#002776' };
const groupOf = (key) => S.cfg?.groups.find((g) => g.key === key);
const flag = (key) => { const g = groupOf(key); return g ? `<span class="flag" style="background:${GROUP_COLORS[g.color]}"></span>` : ''; };
/** Województwo (PL) albo land (DE, AT): etykieta i opcje listy */
const regionLabel = (cc) => (cc === 'PL' || !cc ? 'Województwo' : S.cfg?.lands?.[cc] ? 'Land' : 'Region');
const landName = (cc, v) => { const l = (S.cfg?.lands?.[cc] || []).find((x) => x[0] === v); return l && l[1] !== l[0] ? `${l[0]} (${l[1]})` : v; };
function regionOptions(cc, val) {
  const list = !cc || cc === 'PL' ? S.cfg.voivodeships.map((x) => [x, x]) : (S.cfg.lands?.[cc] || []).map(([de]) => [de, landName(cc, de)]);
  if (val && !list.some((x) => x[0] === val)) list.push([val, val]);
  return `<option value=""></option>${list.map(([v, l]) => `<option value="${esc(v)}" ${val === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}`;
}
const hasRegionList = (cc) => !cc || cc === 'PL' || !!S.cfg?.lands?.[cc];
const COUNTRIES = [['PL', 'Polska', '🇵🇱', '+48'], ['DE', 'Niemcy', '🇩🇪', '+49'], ['AT', 'Austria', '🇦🇹', '+43'], ['CZ', 'Czechy', '🇨🇿', '+420'],
  ['SK', 'Słowacja', '🇸🇰', '+421'], ['LT', 'Litwa', '🇱🇹', '+370'], ['LV', 'Łotwa', '🇱🇻', '+371'], ['EE', 'Estonia', '🇪🇪', '+372'], ['UA', 'Ukraina', '🇺🇦', '+380'], ['NL', 'Holandia', '🇳🇱', '+31'],
  ['BE', 'Belgia', '🇧🇪', '+32'], ['FR', 'Francja', '🇫🇷', '+33'], ['IT', 'Włochy', '🇮🇹', '+39'], ['ES', 'Hiszpania', '🇪🇸', '+34'], ['GB', 'Wielka Brytania', '🇬🇧', '+44'],
  ['IE', 'Irlandia', '🇮🇪', '+353'], ['DK', 'Dania', '🇩🇰', '+45'], ['SE', 'Szwecja', '🇸🇪', '+46'], ['NO', 'Norwegia', '🇳🇴', '+47'], ['FI', 'Finlandia', '🇫🇮', '+358'],
  ['CH', 'Szwajcaria', '🇨🇭', '+41'], ['HU', 'Węgry', '🇭🇺', '+36'], ['RO', 'Rumunia', '🇷🇴', '+40'], ['BG', 'Bułgaria', '🇧🇬', '+359'], ['HR', 'Chorwacja', '🇭🇷', '+385'],
  ['SI', 'Słowenia', '🇸🇮', '+386'], ['US', 'USA', '🇺🇸', '+1']];
const countryOf = (code) => COUNTRIES.find((c) => c[0] === code);
const ctry = (code) => { const c = countryOf(code); return c ? `${c[2]} ${c[0]}` : esc(code || ''); };
const REMIND_OPTS = [['', 'bez przypomnienia'], [0, 'w momencie terminu'], [60, '1 godz. przed'], [120, '2 godz. przed'], [1440, '1 dzień przed'], [2880, '2 dni przed'], [10080, '1 tydzień przed']];
const remindLabel = (v) => (v === null || v === undefined ? '' : (REMIND_OPTS.find((o) => o[0] === v)?.[1] || `${v} min przed`));
const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
const optList = (opts, val) => opts.map(([v, l]) => `<option value="${esc(v)}" ${String(val ?? '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('');
const userOpts = (val, filter = () => true, empty = '— brak —') => `<option value="">${empty}</option>` + (S.cfg?.users || []).filter(filter).map((u) => `<option value="${u.id}" ${Number(val) === u.id ? 'selected' : ''}>${esc(u.name)}${u.role === 'bok' ? ' (BOK)' : ''}</option>`).join('');
const clientOpts = (val, empty = '— wybierz klienta —') => `<option value="">${empty}</option>` + S.clients.slice().sort((a, b) => a.name.localeCompare(b.name, 'pl')).map((c) => `<option value="${c.id}" ${Number(val) === c.id ? 'selected' : ''}>${esc(c.name)}${c.stage === 'lead' ? ' (potencjalny)' : ''}</option>`).join('');

/* Wybór klienta: z listy CRM albo nazwa wpisana ręcznie (np. oferta dla kogoś, kogo jeszcze nie ma w bazie) */
const MANUAL_CL = '__manual';
const NONE_CL = '__none';
// anon: undefined – opcja „bez nazwy” niedostępna; true/false – dostępna (np. w ofertach)
const clientPickHtml = (selAttrs, inpAttrs, id, name, anon) => {
  const man = !id && !!name && !anon;
  const extra = `<option value="${MANUAL_CL}" ${man ? 'selected' : ''}>✏️ Wpisz nazwę ręcznie (klient spoza bazy)…</option>${anon !== undefined ? `<option value="${NONE_CL}" ${anon ? 'selected' : ''}>— bez nazwy klienta —</option>` : ''}`;
  return `<span class="cpick"><select ${selAttrs}>${clientOpts(id).replace('</option>', `</option>${extra}`)}</select><input ${inpAttrs} class="cpick-in" placeholder="Nazwa klienta / firmy" maxlength="200" value="${esc(name || '')}" ${man ? '' : 'hidden'}></span>`;
};
document.addEventListener('change', (e) => {
  const s = e.target; if (!s.matches?.('.cpick select')) return;
  const i = s.parentElement.querySelector('.cpick-in'); i.hidden = s.value !== MANUAL_CL; if (!i.hidden) i.focus(); else if (s.value === NONE_CL) i.value = '';
}, true);
let toastTimer;
function toast(msg, err) {
  $toast.textContent = msg;
  $toast.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($toast.className = ''), 2800);
}
async function api(path, opts = {}) {
  const o = { credentials: 'same-origin', ...opts, headers: { ...(opts.headers || {}) } };
  if (o.body && !(o.body instanceof FormData)) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.body); }
  // keepalive: zapis dochodzi do serwera nawet wtedy, gdy strona jest właśnie odświeżana lub zamykana
  if (o.method && o.method !== 'GET' && typeof o.body === 'string' && o.body.length < 60000 && o.keepalive === undefined) o.keepalive = true;
  const r = await fetch(path, o);
  let data = null;
  try { data = await r.json(); } catch { /* brak JSON */ }
  if (r.status === 401 && path !== '/api/login') { S.me = null; renderAuth(false, true); throw new Error(data?.error || 'Zaloguj się'); }
  if (!r.ok) throw new Error(data?.error || `Błąd ${r.status}`);
  return data;
}
const debouncers = new Map();
const pendingSaves = new Map();
function save(key, fn, ms = 600) {
  pendingSaves.set(key, fn);
  clearTimeout(debouncers.get(key));
  debouncers.set(key, setTimeout(() => { debouncers.delete(key); pendingSaves.delete(key); fn(); }, ms));
}
/* Pola kalkulatorów zapisują się w trakcie pisania (po chwili przerwy), a nie dopiero po wyjściu z pola –
   wpisana wartość nie ginie po odświeżeniu strony. Zdarzenie „change” z detail = 'auto' nie przeformatowuje pola. */
const AUTOSAVE_SEL = '#lita input[data-lf], #lita input[data-lgf], #lita input[data-lfx], #calc-tbl input[data-cf], input[data-cgtr]';
document.addEventListener('input', (e) => {
  const t = e.target; if (!t.matches?.(AUTOSAVE_SEL)) return;
  save(t, () => { if (t.isConnected) t.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: 'auto' })); }, 900);
});
document.addEventListener('change', (e) => { if (e.detail !== 'auto' && e.target.matches?.(AUTOSAVE_SEL)) { clearTimeout(debouncers.get(e.target)); debouncers.delete(e.target); pendingSaves.delete(e.target); } }, true);
function flushSaves() { for (const [k, t] of debouncers) { clearTimeout(t); debouncers.delete(k); const f = pendingSaves.get(k); pendingSaves.delete(k); f?.(); } }
window.addEventListener('pagehide', flushSaves);
window.addEventListener('beforeunload', flushSaves);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSaves(); });

/* ---------------- Okna dialogowe ---------------- */
function modal(title, bodyHtml, { submit = 'Zapisz', onSubmit, cancel = 'Anuluj', danger = false, wide = false, xwide = false } = {}) {
  $modal.innerHTML = `
    <div class="modal-bg"><form class="modal ${wide ? 'wide' : ''} ${xwide ? 'xwide' : ''}" novalidate>
      <div class="modal-h"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Zamknij">✕</button></div>
      <div class="modal-body">${bodyHtml}</div>
      <div class="error" data-err></div>
      <div class="actions">
        ${cancel ? `<button type="button" class="btn" data-close>${esc(cancel)}</button>` : ''}
        ${onSubmit ? `<button class="btn ${danger ? 'danger-solid' : 'pri'}">${esc(submit)}</button>` : ''}
      </div>
    </form></div>`;
  const form = $modal.querySelector('form');
  const close = () => ($modal.innerHTML = '');
  $modal.querySelector('.modal-bg').addEventListener('mousedown', (e) => { if (e.target.classList.contains('modal-bg')) close(); });
  form.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return close();
    const btn = form.querySelector('.actions .btn.pri, .actions .btn.danger-solid');
    try {
      if (btn) btn.disabled = true;
      const keep = await onSubmit(new FormData(form), form);
      if (keep !== true) close();
    } catch (err) { form.querySelector('[data-err]').textContent = err.message; } finally { if (btn) btn.disabled = false; }
  });
  const first = form.querySelector('.modal-body input:not([type=hidden]):not([type=checkbox]):not([type=radio]),.modal-body select,.modal-body textarea');
  if (first && matchMedia('(min-width: 821px)').matches) first.focus();
  return { form, close };
}
function confirmDialog(text, okLabel = 'Usuń') {
  return new Promise((resolve) => {
    const m = modal('Na pewno?', `<p class="muted">${esc(text)}</p>`, { submit: okLabel, danger: true, onSubmit: () => resolve(true) });
    m.form.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => resolve(false)));
  });
}
function promptDialog(title, label, value = '', { submit = 'Zapisz', multiline = false, mention = false } = {}) {
  return new Promise((resolve) => {
    const mt = mention ? ' data-mention' : '';
    const m = modal(title, `<label class="field"><span>${esc(label)}</span>${multiline ? `<textarea name="v" rows="${value.length > 300 ? 10 : 5}"${mt}>${esc(value)}</textarea>` : `<input type="text" name="v" value="${esc(value)}"${mt}>`}</label>${multiline ? `<div class="btn-row">${dictateBtn()}</div>` : ''}`,
      { submit, onSubmit: (fd) => resolve(String(fd.get('v') || '').trim()) });
    m.form.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => resolve(null)));
  });
}

/* ---------------- Dyktowanie głosowe (mowa → tekst) ----------------
 * Przycisk 🎤 z data-dictate wpisuje do najbliższego pola tekstowego (w tym samym .note-add / oknie).
 * Rozpoznawanie mowy przeglądarki (Chrome, Edge, Safari, Android); polskie słowa „kropka”, „przecinek”,
 * „znak zapytania”, „wykrzyknik”, „nowa linia” zamieniane na znaki. */
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
const dictateBtn = (extra = '') => `<button type="button" class="btn sm dict-btn ${extra}" data-dictate title="Dyktuj głosowo – kliknij, mów, kliknij ponownie, aby zakończyć">🎤 <span>Dyktuj</span></button>`;
let DICT = null; // { rec, btn, ta }
function dictPunct(s) {
  return s.replace(/\s*\b(kropka)\b/gi, '.').replace(/\s*\b(przecinek)\b/gi, ',').replace(/\s*\bznak zapytania\b/gi, '?')
    .replace(/\s*\bwykrzyknik\b/gi, '!').replace(/\s*\bdwukropek\b/gi, ':').replace(/\s*\b(nowa linia|nowy wiersz|enter)\b\s*/gi, '\n');
}
function dictInsert(ta, text) {
  text = dictPunct(text.trim());
  if (!text) return;
  const v = ta.value; const pos = ta.selectionStart ?? v.length; const before = v.slice(0, pos); const after = v.slice(pos);
  const start = !before.trim() || /[.!?\n]\s*$/.test(before);
  if (start) text = text.charAt(0).toUpperCase() + text.slice(1);
  const sep = before && !/[\s\n]$/.test(before) && !/^[.,!?:]/.test(text) ? ' ' : '';
  ta.value = before + sep + text + after;
  const np = (before + sep + text).length; try { ta.setSelectionRange(np, np); } catch { /* */ }
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}
function dictStop() {
  if (!DICT) return;
  const d = DICT; DICT = null;
  try { d.rec.stop(); } catch { /* */ }
  d.btn.classList.remove('rec'); d.btn.querySelector('span').textContent = 'Dyktuj';
  d.ta.closest('.note-add, .field, .modal')?.querySelector('.dict-live')?.remove();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-dictate]');
  if (!b) return;
  e.preventDefault();
  if (DICT) { const same = DICT.btn === b; dictStop(); if (same) return; }
  const ta = b.closest('.note-add, .modal, .dict-wrap')?.querySelector('textarea');
  if (!ta) return;
  if (!SpeechRec) return toast(isIOS ? 'Tu dyktowanie nie działa – użyj mikrofonu 🎤 na klawiaturze iPhone’a (obok spacji).' : 'Ta przeglądarka nie obsługuje dyktowania – użyj Chrome / Edge albo mikrofonu na klawiaturze telefonu.', true);
  const rec = new SpeechRec();
  rec.lang = 'pl-PL'; rec.continuous = true; rec.interimResults = true;
  const live = document.createElement('div'); live.className = 'dict-live m small'; live.textContent = '🎙 Słucham… mów teraz';
  ta.insertAdjacentElement('afterend', live);
  rec.onresult = (ev) => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const res = ev.results[i];
      if (res.isFinal) dictInsert(ta, res[0].transcript); else interim += res[0].transcript;
    }
    live.textContent = interim ? `🎙 ${interim}` : '🎙 Słucham…';
  };
  rec.onerror = (ev) => {
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') toast('Brak zgody na mikrofon – zezwól w ustawieniach przeglądarki (ikona kłódki przy adresie).', true);
    else if (ev.error === 'network') toast('Dyktowanie wymaga internetu (rozpoznawanie mowy działa w chmurze przeglądarki).', true);
    else if (ev.error !== 'no-speech' && ev.error !== 'aborted') toast(`Dyktowanie: ${ev.error}`, true);
  };
  rec.onend = () => { if (DICT?.rec === rec) dictStop(); };
  try { rec.start(); } catch (er) { live.remove(); return toast(er.message, true); }
  DICT = { rec, btn: b, ta };
  b.classList.add('rec'); b.querySelector('span').textContent = 'Zakończ';
  if (document.activeElement !== ta) { const e2 = ta.value.length; ta.focus(); try { ta.setSelectionRange(e2, e2); } catch { /* */ } } // dopisuj na końcu
});
document.addEventListener('click', (e) => { if (DICT && e.target.closest('[data-close], .modal .actions .btn.pri, [data-a="note-add"]')) dictStop(); }, true);

/* ---------------- Tryb aplikacji ---------------- */
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const IS_APP = (() => {
  try {
    const p = new URLSearchParams(location.search).get('app');
    if (p === '1') localStorage.setItem('crm_app_mode', '1');
    if (p === '0') localStorage.removeItem('crm_app_mode');
    return isStandalone || localStorage.getItem('crm_app_mode') === '1';
  } catch { return isStandalone; }
})();
document.documentElement.classList.toggle('is-app', IS_APP);
const isMobile = () => matchMedia('(max-width: 900px)').matches;

/* ---------------- Logowanie ---------------- */
function renderAuth(needsSetup, allowRegister) {
  $app.innerHTML = `
    <div class="auth-wrap"><form class="auth-card glass" id="auth">
      <img class="auth-logo" src="/brand/logo.svg" alt="Polkrys">
      <h1>${needsSetup ? 'Pierwsze uruchomienie' : 'Logowanie do CRM'}</h1>
      <p class="muted">${needsSetup ? 'Utwórz konto administratora.' : 'Zaloguj się loginem i hasłem.'}</p>
      ${needsSetup ? '<label class="field"><span>Imię i nazwisko</span><input type="text" name="name" required></label>' : ''}
      <label class="field"><span>Login</span><input type="text" name="login" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
      <label class="field"><span>Hasło${needsSetup ? ' (min. 8 znaków)' : ''}</span><input type="password" name="password" autocomplete="${needsSetup ? 'new-password' : 'current-password'}" required></label>
      <label class="field" id="code-field" hidden><span>Kod z aplikacji uwierzytelniającej (6 cyfr)</span><input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7"></label>
      <div class="error" id="auth-err"></div>
      <button class="btn pri block">${needsSetup ? 'Utwórz konto' : 'Zaloguj'}</button>
      ${!needsSetup && allowRegister ? '<p class="center small mt">Nie masz konta? <button type="button" class="link" id="reg-open">Utwórz nowe konto</button></p>' : ''}
    </form></div>`;
  document.getElementById('reg-open')?.addEventListener('click', renderRegister);
  document.getElementById('auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      const r = await api(needsSetup ? '/api/setup' : '/api/login', { method: 'POST', body: f });
      if (r?.need2fa) {
        const cf = document.getElementById('code-field');
        cf.hidden = false; cf.querySelector('input').focus();
        document.getElementById('auth-err').textContent = 'Wpisz 6-cyfrowy kod z aplikacji (Google / Microsoft Authenticator).';
        return;
      }
      await boot();
    } catch (err) { document.getElementById('auth-err').textContent = err.message; }
  });
}

/* ---------------- Start ---------------- */
async function loadConfig() {
  S.cfg = await api('/api/config');
  S.me = S.cfg.me;
  if (typeof loadIntegr === 'function') await loadIntegr();
  applyTheme(S.me.theme || 'classic');
  // nazwy ról (także własnych, np. „Prezes”) ustawia administrator
  Object.keys(ROLE_NAMES).forEach((k) => delete ROLE_NAMES[k]);
  (S.cfg.roles || []).forEach((r) => { ROLE_NAMES[r.key] = r.name; });
}
/* Prośba o konto – konto aktywuje administrator */
function renderRegister() {
  $app.innerHTML = `
    <div class="auth-wrap"><form class="auth-card glass" id="reg">
      <img class="auth-logo" src="/brand/logo.svg" alt="Polkrys">
      <h1>Nowe konto</h1>
      <p class="muted">Wypełnij formularz. Konto zacznie działać, gdy zatwierdzi je administrator – dostaniesz wtedy informację.</p>
      <label class="field"><span>Imię i nazwisko</span><input type="text" name="name" required maxlength="100"></label>
      <label class="field"><span>E-mail (opcjonalnie)</span><input type="email" name="email" maxlength="200"></label>
      <label class="field"><span>Login (litery, cyfry, . _ -)</span><input type="text" name="login" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
      <label class="field"><span>Hasło (min. 8 znaków)</span><input type="password" name="password" autocomplete="new-password" minlength="8" required></label>
      <label class="field"><span>Powtórz hasło</span><input type="password" name="password2" autocomplete="new-password" required></label>
      <div class="error" id="reg-err"></div>
      <button class="btn pri block">Wyślij prośbę o konto</button>
      <p class="center small mt"><button type="button" class="link" id="reg-back">← Wróć do logowania</button></p>
    </form></div>`;
  document.getElementById('reg-back').addEventListener('click', () => boot());
  document.getElementById('reg').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const err = document.getElementById('reg-err');
    if (f.password !== f.password2) { err.textContent = 'Hasła nie są takie same'; return; }
    try {
      await api('/api/register', { method: 'POST', body: { name: f.name, email: f.email, login: f.login, password: f.password } });
      $app.innerHTML = `<div class="auth-wrap"><div class="auth-card glass"><img class="auth-logo" src="/brand/logo.svg" alt="Polkrys"><h1>Prośba wysłana ✅</h1>
        <p class="muted">Administrator dostał powiadomienie. Gdy zatwierdzi konto, zalogujesz się loginem <b>${esc(f.login)}</b> i swoim hasłem.</p>
        <button class="btn pri block" id="reg-done">Wróć do logowania</button></div></div>`;
      document.getElementById('reg-done').addEventListener('click', () => boot());
    } catch (er) { err.textContent = er.message; }
  });
}
async function loadClients(force) {
  if (!force && S.clientsAt && Date.now() - S.clientsAt < 15e3) return S.clients;
  [S.clients, S.members] = await Promise.all([api('/api/clients'), api('/api/sections/members').catch(() => ({}))]);
  S.clientsAt = Date.now();
  if (document.getElementById('nav')) renderNav();
  return S.clients;
}
async function loadLists(force) {
  if (!force && S.listsAt && Date.now() - S.listsAt < 15e3) return S.lists;
  S.lists = await api('/api/lists/mine');
  S.listsAt = Date.now();
  return S.lists;
}

/* Wspólne konto (np. BOK): wybór osoby po zalogowaniu */
function renderWhoWorks(sh) {
  $app.innerHTML = `<div class="auth-wrap"><div class="auth-card glass who-card">
    <img src="/brand/logo.svg" alt="Polkrys" class="auth-logo">
    <h1>Kto pracuje?</h1><p class="muted">Konto <b>${esc(sh.name)}</b> jest wspólne. Wybierz siebie – notatki, zadania i powiadomienia będą podpisane Twoim imieniem.</p>
    <div class="who-grid">${sh.members.map((m) => `<button class="who" data-who="${m.id}"><span class="av" style="background:${AV_COLORS[m.id % AV_COLORS.length]}">${esc(initials(m.name))}</span><b>${esc(m.name)}</b></button>`).join('')}</div>
    <button class="btn ghost sm" data-who-logout>↩ Wyloguj</button>
  </div></div>`;
  $app.querySelectorAll('[data-who]').forEach((b) => b.addEventListener('click', async () => {
    try { await api('/api/session/as', { method: 'POST', body: { userId: Number(b.dataset.who) } }); try { localStorage.setItem('crm_who', b.dataset.who); } catch { /* brak */ } location.reload(); } catch (e) { toast(e.message, true); }
  }));
  $app.querySelector('[data-who-logout]').addEventListener('click', logout);
}
async function switchPerson() {
  try { await api('/api/session/as', { method: 'POST', body: { userId: S.shared.id } }); location.reload(); } catch (e) { toast(e.message, true); }
}
async function boot() {
  const st = await api('/api/status');
  if (!st.user) return renderAuth(st.needsSetup, st.allowRegister);
  S.shared = st.shared;
  if (st.shared?.choosing) return renderWhoWorks(st.shared);
  await loadConfig();
  await loadClients(true).catch(() => {});
  renderShell();
  const params = new URLSearchParams(location.search);
  const sec = params.get('section');
  const [fromHash, , cardFromHash] = location.hash.replace(/^#\/?/, '').split('/');
  const first = S.cfg.sections[0]?.id;
  if (sec === '__admin' && S.me.isAdmin) S.adminTab = 'users'; // powiadomienie o prośbie o konto → od razu lista do zatwierdzenia
  go(sec === '__admin' && S.me.isAdmin ? '__admin' : S.cfg.sections.some((s) => s.id === sec) ? sec : S.cfg.sections.some((s) => s.id === fromHash) || ['__find', '__trans', '__email', '__news'].includes(fromHash) ? fromHash : (localStorage.getItem('crm_view') || first), true);
  const cl = Number(params.get('client'));
  if (cl) openClient(cl);
  else if (Number(cardFromHash) && S.view === fromHash) openClientCard(Number(cardFromHash), true);
  const mt = Number(params.get('meeting'));
  if (mt) openMeeting(mt);
  const ch = Number(params.get('chat')); const cg = Number(params.get('chatgroup'));
  const cas = Number(params.get('as'));
  if (ch || cg) openChatWith(ch ? (cas ? { user: ch, as: cas } : { user: ch }) : { group: cg });
  const vd = params.get('video');
  if (vd && typeof vAsk === 'function') setTimeout(() => vAsk(vd, null), 400);
  const g = params.get('google');
  if (g) toast(g === 'ok' ? 'Połączono z Kalendarzem Google ✅' : 'Nie udało się połączyć z Google', g !== 'ok');
  if (params.get('security')) setTimeout(securityDialog, 300);
  if ([...params.keys()].length) history.replaceState(null, '', location.pathname + location.hash);
  if (typeof vInit === 'function') vInit();
  registerSW();
  connectEvents();
  refreshUnread();
}


/* ---------------- Motywy kolorystyczne (wybór każdego użytkownika) ---------------- */
const THEMES = [
  // [id, nazwa, opis, [menu, menu-tekst, tło, kafelek, akcent, akcent2]]
  ['classic', 'Klasyczny', 'Obecny wygląd: szkło, gołąbki origami; jasny/ciemny jak w systemie', ['#EAF1FA', '#002776', '#E3ECF8', '#FFFFFF', '#579ADE', '#002776']],
  ['biz', 'Biznesowy jasny', 'Dużo bieli, granat Polkrys, kanciaste kafelki', ['#FFFFFF', '#002776', '#F4F6F9', '#FFFFFF', '#002776', '#1F6FD1']],
  ['night', 'Nocny', 'Ciemny – do pracy wieczorem i w nocy', ['#121821', '#B5BFD0', '#0E131B', '#161D28', '#5B9BE6', '#7FB2F0']],
  ['rose', 'Pudrowy róż', 'Biel z pudrowym różem i malinowym akcentem', ['#FFFFFF', '#A63D66', '#FBF6F7', '#FFFFFF', '#A63D66', '#C9658B']],
  ['purple', 'Purpura', 'Ciemnofioletowe menu, purpura z różem', ['#2E1A47', '#E4D9F0', '#F8F5FB', '#FFFFFF', '#8A4FC8', '#D0628E']],
  ['burgund', 'Burgund', 'Bordowe menu ze złotym akcentem', ['#3E101C', '#EFDDE1', '#F8F5F4', '#FFFFFF', '#7A1F35', '#C9A15A']],
];
function applyTheme(t) {
  if (!THEMES.some((x) => x[0] === t)) t = 'classic';
  const h = document.documentElement;
  if (t === 'classic') delete h.dataset.theme; else h.dataset.theme = t;
  try { localStorage.setItem('crm_theme', t); } catch { /* bez pamięci przeglądarki */ }
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = { classic: '#002776', biz: '#FFFFFF', night: '#121821', rose: '#FFFFFF', purple: '#2E1A47', burgund: '#3E101C' }[t];
}
function themeDialog() {
  const cur = document.documentElement.dataset.theme || 'classic';
  const sw = (c) => `<span class="tswatch" style="background:${c[2]}"><span class="s" style="background:${c[0]};color:${c[1]}"><i></i><i></i><i></i><i></i></span><span class="b"><i style="background:${c[3]};border-color:${c[4]}"></i><i style="background:${c[3]};border-color:${c[5]}"></i><em style="background:${c[4]}"></em></span></span>`;
  modal('Motyw kolorystyczny', `<p class="m small" style="margin-top:0">Motyw jest zapisywany na Twoim koncie – inni użytkownicy mają swój. Kliknij, żeby zobaczyć podgląd.</p>
    <div class="tpick">${THEMES.map(([id, nm, ds, c]) => `<label><input type="radio" name="theme" value="${id}" ${id === cur ? 'checked' : ''}>${sw(c)}<b>${esc(nm)}</b><small>${esc(ds)}</small></label>`).join('')}</div>`, {
    wide: true,
    onSubmit: async (fd) => {
      const t = fd.get('theme') || 'classic';
      applyTheme(t);
      await api('/api/me/state/theme', { method: 'PUT', body: { t } });
      if (S.me) S.me.theme = t;
      toast('Zapisano motyw');
    },
  });
  $modal.querySelectorAll('input[name=theme]').forEach((r) => r.addEventListener('change', () => applyTheme(r.value)));
  // „Anuluj” / zamknięcie bez zapisu → wracamy do zapisanego motywu
  const back = () => { const keep = S.me?.theme || cur; if ((document.documentElement.dataset.theme || 'classic') !== keep) applyTheme(keep); };
  $modal.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', back));
  $modal.querySelector('.modal-bg')?.addEventListener('mousedown', (e) => { if (e.target.classList.contains('modal-bg')) back(); });
}
/* ikony konturowe do menu (widoczne w nowych motywach; w „Klasycznym” zostają emoji) */
document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
 <symbol id="ti-projects" viewBox="0 0 24 24"><path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/></symbol>
 <symbol id="ti-dashboard" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9"/><rect x="14" y="3" width="7" height="5"/><rect x="14" y="12" width="7" height="9"/><rect x="3" y="16" width="7" height="5"/></symbol>
 <symbol id="ti-team" viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.5 3.5 5.2"/></symbol>
 <symbol id="ti-clients" viewBox="0 0 24 24"><rect x="4" y="3" width="11" height="18"/><path d="M15 9h5v12h-5M8 7h3M8 11h3M8 15h3M3 21h18"/></symbol>
 <symbol id="ti-leads" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/></symbol>
 <symbol id="ti-news" viewBox="0 0 24 24"><path d="M4 5h12v14H6a2 2 0 0 1-2-2zM16 9h4v8a2 2 0 0 1-4 0M7 9h6M7 12.5h6M7 16h4"/></symbol>
<symbol id="ti-mailpen" viewBox="0 0 24 24"><path d="M21 9V6a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h6M3 7l9 6 5-3.3M14 20l.6-2.8 5.2-5.2 2.2 2.2-5.2 5.2z"/></symbol>
 <symbol id="ti-lang" viewBox="0 0 24 24"><path d="M3 6h10M8 3v3M11 6c-1 4-4 7-7 8M6 9c1 2.4 3 4.3 5.5 5.3M12 21l4.5-10L21 21M13.7 17.5h5.6"/></symbol>
 <symbol id="ti-globe" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"/></symbol>
 <symbol id="ti-list" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></symbol>
 <symbol id="ti-offers" viewBox="0 0 24 24"><path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></symbol>
 <symbol id="ti-calendar" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4M7 14h3M7 17h3M13 14h3"/></symbol>
 <symbol id="ti-tasks" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18"/><path d="m8 12 3 3 5-6"/></symbol>
 <symbol id="ti-pubboard" viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17"/><path d="M9 4V2.5h6V4M8.5 10h7M8.5 14h7M8.5 18h4"/></symbol>
 <symbol id="ti-board" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18"/><path d="M9 3v18M15 3v18"/></symbol>
 <symbol id="ti-routes" viewBox="0 0 24 24"><circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16"/></symbol>
 <symbol id="ti-complaints" viewBox="0 0 24 24"><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.01"/></symbol>
 <symbol id="ti-files" viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v12H3z"/></symbol>
 <symbol id="ti-mail" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></symbol>
 <symbol id="ti-chat" viewBox="0 0 24 24"><path d="M4 4h16v12H9l-5 4z"/><path d="M8 9h8M8 12h5"/></symbol>
 <symbol id="ti-meet" viewBox="0 0 24 24"><path d="M4 5h11v8H8l-4 3z"/><path d="M15 9h5v8l-3-2.5h-6V13"/></symbol>
 <symbol id="ti-admin" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/></symbol>
 <symbol id="ti-alarm" viewBox="0 0 24 24"><circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 1.5M4 4.5 6.5 2.5M20 4.5 17.5 2.5"/></symbol>
 <symbol id="ti-meet2" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4"/><circle cx="12" cy="14.3" r="1.6"/><path d="M9 18.5c.5-1.4 1.6-2.2 3-2.2s2.5.8 3 2.2"/></symbol>
 <symbol id="ti-clip" viewBox="0 0 24 24"><path d="M20 11.5 12 19.5a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4L15 7"/></symbol>
 <symbol id="ti-check" viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></symbol>
 <symbol id="ti-note" viewBox="0 0 24 24"><path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="m9 16 .5-2 4.5-4.5 1.5 1.5L11 15.5z"/></symbol>
 <symbol id="ti-car" viewBox="0 0 24 24"><path d="M3 16v-4l2-5h14l2 5v4H3z"/><path d="M3 12h18"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/></symbol>
 <symbol id="ti-phone" viewBox="0 0 24 24"><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/></symbol>
 <symbol id="ti-mail" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14"/><path d="m3 6 9 7 9-7"/></symbol>
 <symbol id="ti-pdf" viewBox="0 0 24 24"><path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 17v-4h1.5a1.3 1.3 0 0 1 0 2.6H9"/></symbol>
 <symbol id="ti-xls" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18"/><path d="M3 9h18M3 15h18M9 3v18"/></symbol>
 <symbol id="ti-edit" viewBox="0 0 24 24"><path d="m4 20 1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/></symbol>
 <symbol id="ti-copy" viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13"/><path d="M16 8V3H3v13h5"/></symbol>
 <symbol id="ti-sync" viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/></symbol>
 <symbol id="ti-cube" viewBox="0 0 24 24"><path d="M12 3 3 7.5v9L12 21l9-4.5v-9z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></symbol>
 <symbol id="ti-trash" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></symbol>
 <symbol id="ti-pin" viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></symbol>
 <symbol id="ti-calc" viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18"/><path d="M8 7h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15v3M8 18h.01M12 18h.01"/></symbol>
 <symbol id="ti-download" viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M4 20h16"/></symbol>
 <symbol id="ti-upload" viewBox="0 0 24 24"><path d="M12 20V9M7 14l5-5 5 5M4 4h16"/></symbol>
 <symbol id="ti-eye" viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></symbol>
 <symbol id="ti-lock" viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></symbol>
 <symbol id="ti-key" viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/></symbol>
 <symbol id="ti-mobile" viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20"/><path d="M11 18h2"/></symbol>
 <symbol id="ti-star" viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z"/></symbol>
 <symbol id="ti-truck" viewBox="0 0 24 24"><path d="M2 6h12v10H2zM14 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></symbol>
 <symbol id="ti-box" viewBox="0 0 24 24"><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9M7.5 5.3l9 4.5"/></symbol>
 <symbol id="ti-money" viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12"/><circle cx="12" cy="12" r="3"/><path d="M6 9v.01M18 15v.01"/></symbol>
 <symbol id="ti-image" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/></symbol>
 <symbol id="ti-mic" viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></symbol>
 <symbol id="ti-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></symbol>
 <symbol id="ti-flag" viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></symbol>
 <symbol id="ti-video" viewBox="0 0 24 24"><rect x="2" y="6" width="13" height="12"/><path d="m15 11 7-4v10l-7-4"/></symbol>
 <symbol id="ti-undo" viewBox="0 0 24 24"><path d="M9 5 4 10l5 5"/><path d="M4 10h10a6 6 0 0 1 0 12h-3"/></symbol>
 <symbol id="ti-tag" viewBox="0 0 24 24"><path d="M3 3h9l9 9-9 9-9-9z"/><path d="M8 8h.01"/></symbol>
 <symbol id="ti-flask" viewBox="0 0 24 24"><path d="M9 3h6M10 3v6L4 20h16L14 9V3M7 15h10"/></symbol>
 <symbol id="ti-theme" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 8l6-2M12 13l8.500-2.500M12 18l6-2"/></symbol>
 <symbol id="ti-link" viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l1-1"/></symbol>
 <symbol id="ti-headset" viewBox="0 0 24 24"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6"/><rect x="17" y="14" width="4" height="6"/></symbol>
 <symbol id="ti-block" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/></symbol>
 <symbol id="ti-archive" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="5"/><path d="M5 9v11h14V9M10 13h4"/></symbol>
 <symbol id="ti-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/></symbol>
 <symbol id="ti-bulb" viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M8 15a6.500 6.500 0 1 1 8 0v1H8z"/></symbol>
 <symbol id="ti-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
 <symbol id="ti-bell" viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5h4"/></symbol>
</svg>`);

/* Ikony konturowe zamiast emoji w przyciskach, zakładkach i nagłówkach – we wszystkich motywach.
 * Zamieniany jest wyłącznie znak na początku tekstu elementu; oryginał zostaje w data-emo. */
const EMO_ICON = {
  '⏰': 'alarm', '⏱': 'alarm', '🤝': 'meet2', '📎': 'clip', '⚑': 'complaints', '⚠': 'complaints', '❗': 'complaints', '✓': 'check', '✔': 'check', '✅': 'check', '☑': 'check',
  '📝': 'note', '🚗': 'car', '📞': 'phone', '☎': 'phone', '✉': 'mail', '📧': 'mail', '📨': 'mail', '📄': 'pdf', '📃': 'offers', '📊': 'xls', '✎': 'edit', '✏': 'edit', '⧉': 'copy',
  '🔄': 'sync', '↻': 'sync', '🎨': 'cube', '🧊': 'cube', '🗑': 'trash', '📅': 'calendar', '📆': 'calendar', '🗓': 'calendar', '📌': 'pin', '📍': 'pin', '👥': 'team', '👤': 'team',
  '🔔': 'bell', '🔐': 'lock', '🔒': 'lock', '🔑': 'key', '📱': 'mobile', '⚙': 'admin', '🧮': 'calc', '⇩': 'download', '⬇': 'download', '📥': 'download', '⇧': 'upload', '⬆': 'upload', '📤': 'upload',
  '👁': 'eye', '⭐': 'star', '☆': 'star', '★': 'star', '🚚': 'truck', '📦': 'box', '💰': 'money', '💶': 'money', '🖼': 'image', '📷': 'image', '🎤': 'mic', '🔍': 'search', '⌕': 'search', '⚐': 'flag',
  '🏢': 'clients', '🗂': 'files', '📁': 'files', '💬': 'chat', '🎯': 'leads', '🌍': 'globe', '🗺': 'routes', '🛣': 'routes', '📋': 'pubboard', '🧾': 'offers',
  '📹': 'video', '💡': 'bulb', '↺': 'undo', '↩': 'undo', '🏷': 'tag', '🧪': 'flask', '◐': 'theme', '🔗': 'link', '🎧': 'headset', '🚫': 'block', '🗄': 'archive', '🌴': 'sun', '⏳': 'alarm', '🏁': 'flag', '🎙': 'mic', '🔎': 'search', '⇪': 'upload',
};
const EMO_RE = new RegExp(`^(\\s*)(${Object.keys(EMO_ICON).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\uFE0F?`, 'u');
const EI_SEL = 'button, .btn, h2, h3, h4, .pill, .fchip, .chip, .sec-h, .ntb-x, .tab, summary, legend, .of-tab, .kpi span, .chip i, .ev-b b, .cal-who, .seg label, .cat-t';
function iconizeEl(el) {
  if (el.dataset.ei || el.closest('.ntb, .emo-grid, .emo-tabs, .nav, [contenteditable], .bn-body')) return;
  const t = [...el.childNodes].find((x) => x.nodeType === 3 ? x.textContent.trim() : x.tagName !== 'INPUT');
  if (!t || t.nodeType !== 3) return;
  const m = t.textContent.match(EMO_RE); if (!m) return;
  el.dataset.ei = '1';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'ei'); svg.setAttribute('aria-hidden', 'true'); svg.dataset.emo = m[0];
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', `#ti-${EMO_ICON[m[2]]}`); svg.appendChild(use);
  t.textContent = t.textContent.slice(m[0].length).replace(/^\s*/, ' ');
  el.insertBefore(svg, t);
}
function iconize(root) {
  if (!root?.querySelectorAll) return;
  if (root.matches?.(EI_SEL)) iconizeEl(root);
  root.querySelectorAll(EI_SEL).forEach(iconizeEl);
}
new MutationObserver((ms) => {
  for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) iconize(n); else if (n.nodeType === 3 && n.parentElement?.matches?.(EI_SEL)) { delete n.parentElement.dataset.ei; iconizeEl(n.parentElement); }
}).observe(document.body, { childList: true, subtree: true });
function navSvg(s) {
  const ids = ['dashboard', 'team', 'clients', 'leads', 'offers', 'calendar', 'tasks', 'projects', 'pubboard', 'board', 'routes', 'complaints', 'files', 'chat', 'mail', 'admin'];
  const k = s.type === 'clientlist' ? (s.filter?.country ? 'globe' : 'list') : ids.includes(s.type) ? s.type : 'list';
  return `<svg class="ics" aria-hidden="true"><use href="#ti-${k}"/></svg>`;
}

/* ---------------- Szkielet: menu boczne + górny pasek ---------------- */
function sectionById(id) { return S.cfg.sections.find((s) => s.id === id) || (id === '__chat' ? { id: '__chat', type: 'chat', name: 'Czat', level: 'full' } : id === '__mail' ? { id: '__mail', type: 'mail', name: 'Wiadomości', level: 'full' } : id === '__news' ? { id: '__news', type: 'news', name: 'Newsy', level: 'full' } : id === '__find' ? { id: '__find', type: 'finder', name: 'Wyszukiwarka kontaktów', level: 'full' } : id === '__email' ? { id: '__email', type: 'smartmail', name: 'Pisanie e-maili', level: 'full' } : id === '__trans' ? { id: '__trans', type: 'translator', name: 'Tłumacz', level: 'full' } : undefined); }
function renderShell() {
  const sideTop = document.querySelector('.side')?.scrollTop || 0; // przewinięcie menu zostaje po odświeżeniu
  $app.innerHTML = `
    <div class="shell ${S.sideOpen ? 'side-open' : ''}">
      <div class="side-scrim" data-act="side-close"></div>
      <aside class="side glass">
        <div class="brand"><img src="/brand/logo.svg" alt="Polkrys"><span class="tag">CRM</span></div>
        <div class="navg">Główne</div>
        <nav class="nav" id="nav"></nav>
        <button class="nav-add" data-act="add-section">＋ Dodaj sekcję</button>
        ${S.me.isAdmin ? '<div class="navg">Zarządzanie</div><nav class="nav"><a data-sec="__admin" href="#/__admin"><span class="ic">⚙</span>' + navSvg({ type: 'admin' }) + '<span class="nm">Administracja</span><span class="cnt red" id="adm-pend" title="Prośby o nowe konto – Administracja → Użytkownicy"' + (S.me.pendingUsers ? '' : ' hidden') + '>' + (S.me.pendingUsers || '') + '</span></a></nav>' : ''}
        <div class="side-bottom">
          <button class="me" data-act="me-menu">${avatar(S.me.id, false, 'on')}<span><b>${esc(S.me.name)}</b><small>${esc(ROLE_NAMES[S.me.role] || '')}</small></span><span class="dots">⋯</span></button>
          <div class="menu" id="me-menu">
            <button data-m="theme">◐ Motyw kolorystyczny</button>
            <button data-m="away">🌴 Nieobecność / urlop</button>
            <button data-m="push">🔔 Powiadomienia push</button>
            <button data-m="google">📅 Synchronizacja kalendarza</button>
            <button data-m="mailbox">✉️ Poczta e-mail (skrzynka)</button>
            ${S.cfg.features.export ? '<button data-m="excel">📊 Import / eksport Excel</button>' : ''}
            <button data-m="install">📱 Zainstaluj aplikację</button>
            <button data-m="security">🔐 Bezpieczeństwo (2FA, urządzenia)</button>
            <button data-m="minefirst">${S.me.mineFirst ? '☑' : '☐'} Na start tylko moje (klienci i kalendarz)</button>
            <button data-m="password">🔑 Zmień moje hasło</button>
            ${S.shared ? `<button data-m="who">👥 Zmień osobę (${esc(S.shared.name)})</button>` : ''}
            <button data-m="logout">↩ Wyloguj</button>
          </div>
        </div>
      </aside>
      <div class="main">
        <header class="top glass">
          <button class="icon-btn burger" data-act="side-toggle" aria-label="Menu">☰</button>
          <h1 id="view-title"></h1>
          <div class="search"><span>⌕</span><input type="search" id="gsearch" placeholder="Szukaj klienta, miasta, osoby…" autocomplete="off"></div>
          <button class="ibtn" data-act="bell" title="Zaległe"><span class="ic-emo">🔔</span><svg class="ics" aria-hidden="true"><use href="#ti-bell"/></svg><span class="bd" id="bell-bd" hidden></span></button>
          <button class="ibtn chatbtn mailbtn" data-act="mail" title="Wiadomości – wewnętrzna skrzynka" aria-label="Wiadomości"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1.4 2L12 12.2 19.6 7H4.4zM20 8.6l-7.4 5.1a1 1 0 0 1-1.2 0L4 8.6V17h16V8.6z" fill="currentColor"/></svg><span class="cb-l">Wiadomości</span><span class="bd red" id="mail-bd" hidden></span></button>
          <button class="ibtn chatbtn" data-act="chat" title="Czat – wiadomości" aria-label="Czat"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="currentColor"/><circle cx="8" cy="11" r="1.4" fill="#fff"/><circle cx="12" cy="11" r="1.4" fill="#fff"/><circle cx="16" cy="11" r="1.4" fill="#fff"/></svg><span class="cb-l">Czat</span><span class="bd red" id="chat-bd" hidden></span><span class="dot-on" id="online-bd" hidden></span></button>
        </header>
        <main id="view" class="view"></main>
      </div>
      <div class="plus-scrim" data-act="plus-close"></div><div class="plus-menu" id="plus-menu" role="menu"></div>
      <nav class="bbar" id="bbar" aria-label="Najczęściej używane"></nav>
    </div>`;
  renderNav();
  const gs = document.getElementById('gsearch');
  gs.value = S.q;
  gs.addEventListener('input', () => {
    S.q = gs.value.trim();
    const sec = sectionById(S.view);
    if (!sec || !['clients', 'leads', 'clientlist'].includes(sec.type)) {
      const target = S.cfg.sections.find((s) => s.type === 'clients') || S.cfg.sections.find((s) => ['leads', 'clientlist'].includes(s.type));
      if (target) go(target.id);
    } else renderClientRowsOnly();
  });
  if (sideTop) { const sd = document.querySelector('.side'); if (sd) sd.scrollTop = sideTop; }
  refreshBell();
}
function renderNav() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  nav.innerHTML = S.cfg.sections.map((s) => {
    const cnt = navCount(s);
    return `<a data-sec="${esc(s.id)}" href="#/${esc(s.id)}" draggable="true" class="${S.view === s.id ? 'act' : ''}">
      <span class="grip">⋮⋮</span><span class="ic">${esc(s.icon || '•')}</span>${navSvg(s)}<span class="nm">${esc(s.name)}</span>${cnt}<button class="nav-edit" data-nav-edit="${esc(s.id)}" title="Zmień nazwę / usuń" aria-label="Edytuj pozycję menu">✎</button></a>`;
  }).join('') + `<a data-sec="__news" href="#/__news" class="${S.view === '__news' ? 'act' : ''}"><span class="grip"></span><span class="ic">📰</span><svg class="ics" aria-hidden="true"><use href="#ti-news"/></svg><span class="nm">Newsy</span><span class="cnt red" id="news-bd" title="Nowe informacje" ${typeof NW !== 'undefined' && NW.unread ? '' : 'hidden'}>${typeof NW !== 'undefined' ? (NW.unread > 99 ? '99+' : NW.unread) : ''}</span></a>` + `<a data-sec="__find" href="#/__find" class="nav-find ${S.view === '__find' ? 'act' : ''}"><span class="grip"></span><span class="ic">🌍</span><svg class="ics" aria-hidden="true"><use href="#ti-globe"/></svg><span class="nm">Wyszukiwarka kontaktów</span></a>` + `<a data-sec="__email" href="#/__email" class="nav-find ${S.view === '__email' ? 'act' : ''}"><span class="grip"></span><span class="ic">✍️</span><svg class="ics" aria-hidden="true"><use href="#ti-mailpen"/></svg><span class="nm">Pisanie e-maili</span></a>` + `<a data-sec="__trans" href="#/__trans" class="nav-find ${S.view === '__trans' ? 'act' : ''}"><span class="grip"></span><span class="ic">🔤</span><svg class="ics" aria-hidden="true"><use href="#ti-lang"/></svg><span class="nm">Tłumacz</span></a>` + `<a data-sec="__mail" href="#/__mail" class="${S.view === '__mail' ? 'act' : ''}"><span class="grip"></span><span class="ic">✉️</span>${navSvg({ type: 'mail' })}<span class="nm">Wiadomości</span>${typeof M !== 'undefined' && M.unread ? `<span class="cnt red">${M.unread}</span>` : ''}</a>`;
  renderBottomBar();
  document.querySelectorAll('[data-sec="__admin"]').forEach((a) => a.classList.toggle('act', S.view === '__admin'));
  const ap = document.getElementById('adm-pend'); if (ap) { ap.hidden = !S.me?.pendingUsers; ap.textContent = S.me?.pendingUsers || ''; }
}
/** Telefon: dolny pasek z czterema najczęściej używanymi sekcjami i „＋” pośrodku (reszta w menu ☰) */
function renderBottomBar() {
  const bar = document.getElementById('bbar'); if (!bar) return;
  const pick = []; const add = (t) => { const s = S.cfg.sections.find((x) => x.type === t && !pick.includes(x)); if (s && pick.length < 4) pick.push(s); };
  ['dashboard', 'clients', 'calendar', 'routes'].forEach(add);
  if (pick.length < 4) ['tasks', 'leads', 'offers', 'board', 'projects', 'complaints', 'files'].forEach(add);
  const item = (s) => `<a data-sec="${esc(s.id)}" href="#/${esc(s.id)}" class="${S.view === s.id ? 'act' : ''}">${navSvg(s)}<span>${esc(s.name)}</span>${s.type === 'dashboard' && S.overdueCount ? `<i class="bd">${S.overdueCount}</i>` : ''}</a>`;
  bar.innerHTML = `${pick.slice(0, 2).map(item).join('')}<button type="button" class="bb-plus" data-act="plus" aria-label="Dodaj" aria-haspopup="menu"><svg class="ics" aria-hidden="true"><use href="#ti-plus"/></svg></button>${pick.slice(2).map(item).join('')}`;
}
/** sekcja, do której trafi nowy klient: otwarta lista klientów albo pierwsza, w której można dodawać */
function plusClientSec() {
  const cur = sectionById(S.view);
  if (cur && ['clients', 'leads'].includes(cur.type) && canEditSection(cur.id)) return cur;
  return S.cfg.sections.find((s) => s.type === 'clients' && canEditSection(s.id));
}
function togglePlus(on) {
  const m = document.getElementById('plus-menu'); if (!m) return;
  if (on) {
    const cs = plusClientSec();
    const pj = S.cfg.sections.find((s) => s.type === 'projects');
    const it = [['meet', 'meet2', 'Spotkanie'], ['task', 'tasks', 'Zadanie'], ['rem', 'alarm', 'Przypomnienie'], ['event', 'calendar', 'Wpis w kalendarzu']];
    if (cs) it.push(['client', 'clients', cs.type === 'leads' ? 'Potencjalny klient' : 'Klient']);
    if (S.clients.length) it.push(['email', 'mail', 'E-mail']);
    if (pj) it.push(['project', 'projects', 'Projekty']);
    m.innerHTML = it.map(([k, i, l]) => `<button type="button" role="menuitem" data-plus="${k}"><svg class="ics" aria-hidden="true"><use href="#ti-${i}"/></svg>${l}</button>`).join('');
  }
  document.querySelector('.shell')?.classList.toggle('plus-open', !!on);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-plus]'); if (!b) return;
  togglePlus(false); const k = b.dataset.plus;
  if (k === 'client') { const s = plusClientSec(); if (s) newClientDialog(s); } else if (k === 'email') { if (document.documentElement.classList.contains('has-finder')) go('__email'); else emPick(); } else if (k === 'project') { const s = S.cfg.sections.find((x) => x.type === 'projects'); if (s) go(s.id); } else eventDialog({ type: k });
});
function navCount(s) {
  if (['clients', 'leads', 'clientlist'].includes(s.type)) {
    const n = clientsForSection(s).length;
    return n ? `<span class="cnt">${n}</span>` : '';
  }
  if (s.type === 'dashboard' && S.overdueCount) return `<span class="cnt red">${S.overdueCount}</span>`;
  if (s.type === 'chat' && C.unread) return `<span class="cnt red">${C.unread}</span>`;
  if (s.type === 'files' && S.newFiles) return `<span class="cnt red" title="Nowe udostępnione pliki">${S.newFiles}</span>`;
  return '';
}
async function refreshBell() {
  try {
    if (S.cfg.sections.some((s) => s.type === 'files') && typeof refreshNewFiles === 'function') refreshNewFiles();
    if (typeof refreshMailUnread === 'function') refreshMailUnread();
    if (typeof refreshNews === 'function') refreshNews();
    if (!S.cfg.sections.some((s) => s.type === 'dashboard')) return;
    const d = await api('/api/dashboard?days=1');
    S.overdueCount = d.kpis.overdue;
    const b = document.getElementById('bell-bd');
    if (b) { b.hidden = !S.overdueCount; b.textContent = S.overdueCount; }
    renderNav();
  } catch { /* ignoruj */ }
}

/* ---------------- Nawigacja ---------------- */
function go(id, replace) {
  if (id !== '__admin' && !sectionById(id)) id = S.cfg.sections[0]?.id;
  if (id === '__admin' && !S.me.isAdmin) id = S.cfg.sections[0]?.id;
  flushSaves();
  S.cardId = null; // wyjście z karty klienta
  if (id !== S.view && sectionById(id)?.type === 'calendar' && typeof calDefault === 'function') S.calFilter = calDefault(); // wejście do kalendarza → mój kalendarz
  S.view = id;
  S.sideOpen = false;
  document.querySelector('.shell')?.classList.remove('side-open');
  try { localStorage.setItem('crm_view', id); } catch { /* prywatny tryb */ }
  const url = `#/${id}`;
  if (location.hash !== url) history[replace ? 'replaceState' : 'pushState'](null, '', url);
  renderNav();
  renderView();
}
window.addEventListener('popstate', () => {
  const [id, , card] = location.hash.replace(/^#\/?/, '').split('/');
  const cardId = Number(card) || null;
  if (id && (id !== S.view || cardId !== (S.cardId || null)) && (sectionById(id) || id === '__admin')) { S.view = id; S.cardId = cardId; renderNav(); renderView(); }
});
function setTitle(html, editable) {
  const t = document.getElementById('view-title');
  if (!t) return;
  t.innerHTML = html;
  t.classList.toggle('editable', !!editable);
  t.title = editable ? 'Dwuklik, aby zmienić nazwę lub usunąć sekcję z menu' : '';
}
async function renderView() {
  const v = document.getElementById('view');
  if (!v) return;
  const token = (S.renderToken = (S.renderToken || 0) + 1);
  v.dataset.rtoken = token;
  if (S.lastView !== S.view) { S.selected?.clear(); document.getElementById('bulk-bar')?.remove(); S.lastView = S.view; }
  if (typeof leaveRoutes === 'function' && S.view !== S.routesView) leaveRoutes();
  const sec = S.view === '__admin' ? { id: '__admin', type: 'admin', name: 'Administracja' } : sectionById(S.view);
  if (!sec) { v.innerHTML = '<div class="empty card glass">Brak dostępnych sekcji. Skontaktuj się z administratorem.</div>'; return; }
  setTitle(esc(sec.name), !['admin', 'finder', 'translator', 'smartmail', 'news'].includes(sec.type));
  document.body.dataset.view = sec.type;
  try {
    if (S.cardId && ['clients', 'leads', 'clientlist'].includes(sec.type)) return await renderClientCard(v, S.cardId);
    switch (sec.type) {
      case 'dashboard': return await renderDashboard(v, sec);
      case 'team': return await renderTeam(v, sec);
      case 'clients': case 'leads': case 'clientlist': return await renderClients(v, sec);
      case 'calendar': return await renderCalendar(v, sec);
      case 'tasks': case 'board': return await renderTasks(v, sec);
      case 'projects': return await renderProjects(v, sec);
      case 'pubboard': return await renderPubBoard(v, sec);
      case 'routes': return await renderRoutes(v, sec);
      case 'offers': return await renderOffers(v, sec);
      case 'complaints': return await renderComplaints(v, sec);
      case 'files': return await renderFiles(v, sec);
      case 'chat': return await renderChatPage(v, sec);
      case 'mail': return await renderMail(v, sec);
      case 'finder': return await renderFinder(v);
      case 'news': return await renderNews(v);
      case 'smartmail': return await renderSmartMail(v);
      case 'translator': return await renderTranslator(v);
      case 'admin': return await renderAdmin(v);
      default: v.innerHTML = '';
    }
  } catch (e) { v.innerHTML = `<div class="empty card glass">Błąd: ${esc(e.message)}</div>`; }
}
const levelOf = (secId) => (S.me.isAdmin && sectionById(secId)?.type !== 'team' ? 'full' : sectionById(secId)?.level || 'none');
const canEditSection = (secId) => levelOf(secId) === 'full';

/* Globalne kliknięcia szkieletu */
document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act]');
  const navA = e.target.closest('.nav a[data-sec], .bbar a[data-sec]');
  if (navA) { e.preventDefault(); togglePlus(false); go(navA.dataset.sec); return; }
  if (!a) {
    if (!e.target.closest('#me-menu') && !e.target.closest('[data-act="me-menu"]')) document.getElementById('me-menu')?.classList.remove('open');
    return;
  }
  const act = a.dataset.act;
  if (act === 'side-toggle') { S.sideOpen = !S.sideOpen; document.querySelector('.shell').classList.toggle('side-open', S.sideOpen); }
  else if (act === 'side-close') { S.sideOpen = false; document.querySelector('.shell').classList.remove('side-open'); }
  else if (act === 'plus') togglePlus(!document.querySelector('.shell').classList.contains('plus-open'));
  else if (act === 'plus-close') togglePlus(false);
  else if (act === 'me-menu') { e.stopPropagation(); document.getElementById('me-menu').classList.toggle('open'); }
  else if (act === 'bell') { const d = S.cfg.sections.find((s) => s.type === 'dashboard'); if (d) go(d.id); }
  else if (act === 'mail') { M.open = null; go('__mail'); }
  else if (act === 'chat') { const c = S.cfg.sections.find((s) => s.type === 'chat'); go(c ? c.id : '__chat'); } // czat działa także, gdy sekcji „Czat” nie ma w menu
  else if (act === 'add-section') addSectionDialog();
});
document.addEventListener('click', (e) => {
  const m = e.target.closest('#me-menu [data-m]');
  if (!m) return;
  document.getElementById('me-menu').classList.remove('open');
  ({ theme: themeDialog, push: pushDialog, google: googleDialog, mailbox: () => emBoxDialog(), excel: excelDialog, install: installDialog, security: securityDialog, password: passwordDialog, minefirst: toggleMineFirst, logout, who: switchPerson, away: () => awayDialog() })[m.dataset.m]();
});
/* Zmiana nazwy sekcji: dwuklik na tytule (administrator) */
document.addEventListener('dblclick', async (e) => {
  const t = e.target.closest('#view-title.editable');
  if (!t) return;
  navEditDialog(S.view);
});
/* ---------------- Własny układ menu (każdy użytkownik) ---------------- */
async function loadMenu() { return S.menuPrefs || (S.menuPrefs = await api('/api/me/menu')); }
async function saveMenu(patch, msg, { noRender = false } = {}) {
  const cur = await loadMenu();
  const next = { ...cur, ...patch };
  await api('/api/me/menu', { method: 'PUT', body: next });
  S.menuPrefs = next;
  await loadConfig(); renderNav();
  if (noRender) { if (msg) toast(msg); return; }
  if (!sectionById(S.view)) go(S.cfg.sections[0]?.id); else renderView();
  if (msg) toast(msg);
}
async function navEditDialog(id) {
  const sec = sectionById(id); if (!sec) return;
  const m = await loadMenu();
  const own = !!sec.own;
  const f = sec.filter || {};
  const d = modal(own ? 'Moja sekcja' : 'Pozycja menu', `
    <div class="grid2"><label class="field"><span>Nazwa</span><input name="name" value="${esc(sec.name)}" maxlength="40" required></label>
    <label class="field"><span>Ikona (emoji lub znak)</span><input name="icon" value="${esc(sec.icon || '')}" maxlength="4"></label></div>
    ${own && sec.type === 'clientlist' && !sec.manual ? `<div class="grid2">
      <label class="field"><span>Kraj</span><select name="country"><option value="">dowolny</option>${COUNTRIES.map((c) => `<option value="${c[0]}" ${f.country === c[0] ? 'selected' : ''}>${c[2]} ${c[1]}</option>`).join('')}</select></label>
      <label class="field"><span>Województwo</span><select name="voivodeship"><option value="">dowolne</option>${S.cfg.voivodeships.map((x) => `<option ${f.voivodeship === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label class="field"><span>Miasto</span><input name="city" value="${esc(f.city || '')}"></label>
      <label class="field"><span>Grupa</span><select name="group"><option value="">dowolna</option>${S.cfg.groups.map((g) => `<option value="${esc(g.key)}" ${f.group === g.key ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Opiekun</span><select name="owner">${userOpts(f.owner, () => true, 'dowolny')}</select></label>
      <label class="field"><span>Opiekun BOK</span><select name="bok">${userOpts(f.bok, (u) => u.role === 'bok' || u.role === 'admin', 'dowolny')}</select></label></div>` : ''}
    <p class="muted small">${own ? 'Tę sekcję widzisz tylko Ty.' : 'Zmiana nazwy i usunięcie dotyczą tylko Twojego menu – inni użytkownicy nadal widzą tę sekcję.'}${!own && sec.defaultName && sec.defaultName !== sec.name ? ` Nazwa domyślna: <b>${esc(sec.defaultName)}</b>.` : ''}</p>
    <div class="btn-row">
      ${!own && (m.names?.[id] || m.icons?.[id]) ? '<button type="button" class="btn sm" data-ne="reset">↺ Przywróć domyślną nazwę</button>' : ''}
      <button type="button" class="btn sm danger" data-ne="del">${own ? '🗑 Usuń sekcję' : '🗑 Usuń z mojego menu'}</button>
    </div>
    ${S.me.isAdmin && !own ? '<p class="m small">Jako administrator zmienisz nazwę lub usuniesz sekcję <b>dla wszystkich</b> w Administracja → Sekcje.</p>' : ''}`, {
    wide: own,
    onSubmit: async (fd) => {
      const name = String(fd.get('name') || '').trim(); const icon = String(fd.get('icon') || '').trim();
      if (!name) throw new Error('Podaj nazwę');
      if (own) {
        const filter = {}; ['country', 'voivodeship', 'city', 'group', 'owner', 'bok'].forEach((k) => { const v = fd.get(k); if (v) filter[k] = v; });
        await saveMenu({ own: (m.own || []).map((x) => (x.id === id ? { ...x, name, icon: icon || x.icon, ...(x.type === 'clientlist' ? { filter, exclusive: !!fd.get('exclusive') && !!sec.manual } : {}) } : x)) }, 'Zapisano');
      } else {
        await saveMenu({ names: { ...m.names, [id]: name === sec.defaultName ? undefined : name }, icons: { ...m.icons, [id]: icon || undefined } }, 'Zapisano');
      }
    },
  });
  d.form.querySelectorAll('[data-ne]').forEach((b) => b.addEventListener('click', async () => {
    try {
      if (b.dataset.ne === 'reset') { const names = { ...m.names }; const icons = { ...m.icons }; delete names[id]; delete icons[id]; d.close(); return saveMenu({ names, icons }, 'Przywrócono nazwę'); }
      if (!own && S.cfg.sections.length <= 1) return toast('Musi zostać co najmniej jedna sekcja', true);
      const ok = await confirmDialog(own ? `Usunąć sekcję „${sec.name}”? Klienci i dane nie zostaną usunięci.` : `Usunąć „${sec.name}” z Twojego menu? Przywrócisz ją w „＋ Dodaj sekcję”.`);
      if (!ok) return;
      if (own) await saveMenu({ own: (m.own || []).filter((x) => x.id !== id) }, 'Usunięto sekcję');
      else await saveMenu({ hidden: [...new Set([...(m.hidden || []), id])] }, 'Usunięto z menu');
    } catch (er) { toast(er.message, true); }
  }));
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-nav-edit]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  navEditDialog(b.dataset.navEdit);
}, true);
async function saveSections(sections) {
  await api('/api/admin/config', { method: 'PUT', body: { sections: sections.map(({ level, ...s }) => s) } });
  await loadConfig();
  renderNav();
  renderView();
  toast('Zapisano sekcje');
}
/* Przeciąganie sekcji w menu – własna kolejność każdego użytkownika */
let dragSec = null;
document.addEventListener('dragstart', (e) => { const a = e.target.closest?.('.nav a[data-sec]'); if (a && a.dataset.sec !== '__admin') { dragSec = a.dataset.sec; a.classList.add('dragging'); } });
document.addEventListener('dragend', (e) => { e.target.closest?.('.nav a')?.classList.remove('dragging'); });
document.addEventListener('dragover', (e) => { if (dragSec && e.target.closest?.('#nav a[data-sec]')) e.preventDefault(); });
document.addEventListener('drop', async (e) => {
  const over = e.target.closest?.('#nav a[data-sec]');
  if (!dragSec || !over) return;
  e.preventDefault();
  const ids = S.cfg.sections.map((s) => s.id);
  const from = ids.indexOf(dragSec); const to = ids.indexOf(over.dataset.sec);
  dragSec = null;
  if (from < 0 || to < 0 || from === to) return;
  const moved = ids.splice(from, 1)[0];
  ids.splice(to, 0, moved);
  try { await saveMenu({ order: ids }, 'Zapisano kolejność menu'); } catch (er) { toast(er.message, true); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if ($modal.innerHTML) $modal.innerHTML = '';
    else if (S.full) closeFull();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('gsearch')?.focus(); }
});

/* ---------------- Powiadomienia push ---------------- */
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try { await navigator.serviceWorker.register('/sw.js'); } catch (e) { console.warn('SW', e); }
  // przeglądarka mogła unieważnić subskrypcję – odnawiamy ją przy każdym otwarciu
  if (pushSupported && Notification.permission === 'granted') subscribePush().then(() => { hasPushSub = true; }).catch(() => { hasPushSub = false; });
}
function urlB64ToUint8(b64) {
  const p = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((ch) => ch.charCodeAt(0)));
}
async function subscribePush() {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { publicKey } = await api('/api/push/key');
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(publicKey) });
  }
  await api('/api/push/subscribe', { method: 'POST', body: sub.toJSON() });
}
let askedPush = false;
function maybeAskPush() {
  if (askedPush || !pushSupported || Notification.permission !== 'default') return;
  askedPush = true;
  pushDialog();
}
async function pushDialog() {
  if (isIOS && !isStandalone) {
    return modal('Powiadomienia na iPhonie', `
      <div class="hint">Na iPhonie powiadomienia działają tylko w zainstalowanej aplikacji (iOS 16.4+):</div>
      <ol class="muted"><li>Otwórz tę stronę w Safari</li><li>Stuknij <b>Udostępnij</b> ⎋</li><li>Wybierz <b>Do ekranu początkowego</b></li><li>Otwórz Polkrys CRM z ikony i włącz powiadomienia</li></ol>`, { cancel: 'OK' });
  }
  if (!pushSupported) return modal('Powiadomienia', '<p class="muted">Ta przeglądarka nie obsługuje powiadomień push.</p>', { cancel: 'OK' });
  const perm = Notification.permission;
  let sub = null;
  try { sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch { /* brak */ }
  let devices = [];
  try { devices = await api(`/api/push/status?endpoint=${encodeURIComponent(sub?.endpoint || '')}`); } catch { /* brak */ }
  const thisOk = perm === 'granted' && sub && devices.some((d) => d.current);
  const isWin = /Windows/.test(navigator.userAgent); const isMac = /Macintosh/.test(navigator.userAgent);
  const m = modal('Powiadomienia push', `
    <div class="hint">${thisOk ? '✅ <b>To urządzenie odbiera powiadomienia.</b>' : perm === 'denied' ? '⛔ <b>Powiadomienia są zablokowane w przeglądarce</b> dla tej strony.' : '⚠ <b>To urządzenie nie jest jeszcze zapisane do powiadomień.</b>'}</div>
    <p class="muted">Powiadomienia przychodzą: o przypomnieniach i terminach (także „⚠ Termin minął”), spotkaniach, wiadomościach z czatu (chyba że masz otwartą tę rozmowę), notatkach BOK, reklamacjach i udostępnionych plikach. Gdy CRM jest otwarty, dodatkowo pokazuje się baner w prawym górnym rogu.</p>
    <h3>Twoje urządzenia (${devices.length})</h3>
    ${devices.map((d) => `<div class="adm-row"><span class="grow"><b>${esc(d.device)}</b>${d.current ? ' <span class="pill green">to urządzenie</span>' : ''}<br>
      <small class="m">${d.lastOkAt ? 'ostatnio dostarczone ' + fmtDT(d.lastOkAt) : 'jeszcze nic nie wysłano'}${d.lastError ? ` · <b class="bok-t">błąd: ${esc(d.lastError)}</b>` : ''}</small></span></div>`).join('') || '<p class="m">Brak zapisanych urządzeń.</p>'}
    <div class="btn-row">
      ${perm === 'denied' ? '' : `<button type="button" class="btn sm pri" data-p="enable">${thisOk ? '↻ Odnów na tym urządzeniu' : '🔔 Włącz na tym urządzeniu'}</button>`}
      <button type="button" class="btn sm" data-p="test">Wyślij testowe teraz</button>
      <button type="button" class="btn sm" data-p="test10">Wyślij testowe za 10 s</button>
    </div>
    <p class="muted small">„Za 10 s” – zminimalizuj w tym czasie okno lub przejdź do innej aplikacji i sprawdź, czy pojawi się chmurka.</p>
    <h3>Nie widzisz chmurki?</h3>
    <ul class="muted small">
      ${isWin ? '<li><b>Windows:</b> Ustawienia → System → Powiadomienia → włącz dla <b>Chrome / Edge</b>; wyłącz <b>Nie przeszkadzać</b> / „Asystent skupienia”.</li><li>W Chrome: kłódka przy adresie → Ustawienia witryny → Powiadomienia: <b>Zezwalaj</b>.</li><li>Chrome musi działać w tle: Ustawienia Chrome → System → „Kontynuuj działanie aplikacji w tle po zamknięciu Google Chrome”.</li>' : ''}
      ${isMac ? '<li><b>macOS:</b> Ustawienia systemowe → Powiadomienia → Google Chrome / Safari → Zezwalaj; wyłącz tryb Skupienia.</li>' : ''}
      <li><b>Android:</b> Ustawienia → Aplikacje → Chrome (lub Polkrys CRM) → Powiadomienia: włączone; wyłącz oszczędzanie baterii dla Chrome.</li>
      <li><b>iPhone:</b> tylko w aplikacji z ekranu początkowego (iOS 16.4+); Ustawienia → Powiadomienia → Polkrys CRM.</li>
      <li>Każde urządzenie (komputer, telefon) włącza się osobno przyciskiem powyżej.</li>
    </ul>`, { cancel: 'Zamknij', wide: true });
  const f = m.form;
  const enable = async () => {
    if (Notification.permission !== 'granted') {
      const p = await Notification.requestPermission();
      if (p !== 'granted') throw new Error('Nie udzielono zgody na powiadomienia');
    }
    const reg = await navigator.serviceWorker.ready;
    const old = await reg.pushManager.getSubscription();
    if (old) { await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: old.endpoint } }).catch(() => {}); await old.unsubscribe().catch(() => {}); }
    await subscribePush();
    hasPushSub = true;
  };
  f.querySelector('[data-p="enable"]')?.addEventListener('click', async () => { try { await enable(); toast('Zapisano urządzenie ✅'); pushDialog(); } catch (e) { toast(e.message, true); } });
  f.querySelector('[data-p="test"]').addEventListener('click', async () => { try { const r = await api('/api/push/test', { method: 'POST' }); toast(r.devices ? `Wysłano na ${r.devices} urządz.` : 'Brak zapisanych urządzeń – włącz powiadomienia', !r.devices); } catch (e) { toast(e.message, true); } });
  f.querySelector('[data-p="test10"]').addEventListener('click', async () => { try { await api('/api/push/test', { method: 'POST', body: { delay: 10 } }); toast('Powiadomienie przyjdzie za 10 s – zminimalizuj okno'); } catch (e) { toast(e.message, true); } });
}
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
function installDialog() {
  if (isStandalone) return modal('Aplikacja', '<p class="muted">Polkrys CRM jest już zainstalowany i działa jako aplikacja ✅</p>', { cancel: 'OK' });
  if (installEvt) {
    return modal('Zainstaluj aplikację', '<p class="muted">Polkrys CRM zostanie dodany jako aplikacja na ekranie głównym / w menu Start.</p>', {
      submit: 'Zainstaluj', onSubmit: async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; },
    });
  }
  modal('Zainstaluj aplikację', `
    <p><b>iPhone / iPad (Safari):</b></p><p class="muted">Udostępnij ⎋ → <b>Do ekranu początkowego</b></p>
    <p><b>Android (Chrome):</b></p><p class="muted">Menu ⋮ → <b>Zainstaluj aplikację</b></p>
    <p><b>Komputer (Chrome / Edge):</b></p><p class="muted">Ikona instalacji ⊕ na pasku adresu</p>`, { cancel: 'OK' });
}
function passwordDialog() {
  modal(`Zmień hasło – ${esc(S.me?.name || '')}`, `
    <label class="field"><span>Obecne hasło</span><input type="password" name="current" autocomplete="current-password" required></label>
    <label class="field"><span>Nowe hasło (min. 8 znaków)</span><input type="password" name="password" autocomplete="new-password" minlength="8" required></label>
    <p class="muted">Po zmianie hasła pozostałe urządzenia zostaną wylogowane.</p>`, {
    onSubmit: async (fd) => { await api('/api/me/password', { method: 'POST', body: Object.fromEntries(fd) }); toast('Hasło zmienione'); },
  });
}
async function logout() {
  flushSaves();
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  location.href = '/';
}

/* Odświeżanie danych, gdy nic nie edytujesz */
function idleRefresh() {
  if (!S.me || document.hidden || $modal.innerHTML || debouncers.size) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(a.tagName)) && a.id !== 'gsearch') return;
  S.clientsAt = 0; S.listsAt = 0;
  refreshBell();
  const sec = sectionById(S.view);
  if (sec && ['dashboard', 'clients', 'leads', 'clientlist', 'calendar', 'complaints'].includes(sec.type) && !S.full) renderView();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) idleRefresh(); });
setInterval(idleRefresh, 90e3);

/* ---------- Podgląd plików w CRM (zamiast pobierania) ---------- */
async function pdfLib() {
  if (!window.pdfjsLib) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/vendor/pdfjs/pdf.min.js'; s.onload = ok; s.onerror = () => no(new Error('Nie udało się wczytać podglądu PDF')); document.head.appendChild(s); });
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.js';
  return window.pdfjsLib;
}
function closeViewer() { document.getElementById('fviewer')?.remove(); document.removeEventListener('keydown', viewerKey, true); }
function viewerKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeViewer(); } }
async function openFileViewer(url, fallbackName = '') {
  closeViewer();
  const el = document.createElement('div'); el.id = 'fviewer';
  el.innerHTML = `<div class="fv-bar"><b class="fv-name">${esc(fallbackName || 'Plik')}</b><span class="spacer"></span>
    <a class="btn sm" href="${url}?download=1" title="Pobierz na urządzenie">⬇ Pobierz</a><button class="icon-btn fv-x" title="Zamknij (Esc)">✕</button></div>
    <div class="fv-body"><p class="fv-msg">⏳ Otwieranie…</p></div>`;
  document.body.appendChild(el);
  document.addEventListener('keydown', viewerKey, true);
  el.querySelector('.fv-x').onclick = closeViewer;
  el.addEventListener('click', (e) => { if (e.target === el) closeViewer(); });
  const body = el.querySelector('.fv-body');
  try {
    const p = await api(`${url}/preview`);
    el.querySelector('.fv-name').textContent = p.name || fallbackName || 'Plik';
    if (p.kind === 'img') body.innerHTML = `<img class="fv-img" src="${url}" alt="">`;
    else if (p.kind === 'html') { const f = document.createElement('iframe'); f.className = 'fv-doc'; f.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox'); f.srcdoc = p.html; body.innerHTML = ''; body.appendChild(f); }
    else if (p.kind === 'pdf') {
      const lib = await pdfLib();
      const data = await (await fetch(url, { credentials: 'same-origin' })).arrayBuffer();
      const pdf = await lib.getDocument({ data }).promise;
      body.innerHTML = `<div class="fv-pages"></div>${pdf.numPages > 40 ? `<p class="fv-msg">Pokazano 40 z ${pdf.numPages} stron – całość po pobraniu.</p>` : ''}`;
      const wrap = body.querySelector('.fv-pages');
      const W = Math.min(body.clientWidth - 24, 1000);
      for (let i = 1; i <= Math.min(pdf.numPages, 40); i++) {
        if (!document.body.contains(el)) return;
        const page = await pdf.getPage(i); const vp0 = page.getViewport({ scale: 1 });
        const sc = (W / vp0.width) * (window.devicePixelRatio || 1); const vp = page.getViewport({ scale: sc });
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = `${W}px`;
        wrap.appendChild(c);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      }
    } else body.innerHTML = `<p class="fv-msg">${esc(p.reason || 'Podgląd niedostępny')}</p><p class="fv-msg"><a class="btn pri" href="${url}?download=1">⬇ Pobierz plik</a></p>`;
  } catch (er) { body.innerHTML = `<p class="fv-msg">${esc(er.message)}</p><p class="fv-msg"><a class="btn pri" href="${url}?download=1">⬇ Pobierz plik</a></p>`; }
}
// każdy link do pliku w CRM otwiera podgląd (Ctrl/⌘ + klik – jak dotąd w nowej karcie)
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  const m = a.getAttribute('href').match(/^\/api\/(attachments|files|complaint-files)\/\d+$/);
  if (!m) return;
  e.preventDefault(); e.stopPropagation();
  openFileViewer(m[0], a.textContent.replace(/^[\s📎🖼]+/u, '').trim());
}, true);

/** przełącznik w menu konta: lista klientów na start tylko z moimi klientami */
async function toggleMineFirst() {
  const on = !S.me.mineFirst;
  await api('/api/me/mine-first', { method: 'PUT', body: { on } });
  S.me.mineFirst = on;
  S.cfg.sections.filter((s) => ['clients', 'leads'].includes(s.type)).forEach((s) => { if (S.filters[s.id]) S.filters[s.id].owner = on ? String(S.me.id) : ''; });
  if (typeof calDefault === 'function') S.calFilter = calDefault();
  const b = document.querySelector('[data-m="minefirst"]'); if (b) b.textContent = `${on ? '☑' : '☐'} Na start tylko moje (klienci i kalendarz)`;
  toast(on ? 'Na start widzisz tylko swoich klientów i swój kalendarz (innych wybierzesz w filtrze „Opiekun” / „Wszyscy”)' : 'Na start widzisz wszystkich klientów i wszystkie kalendarze');
  renderView();
}
