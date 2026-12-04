'use strict';
/*
 * Animacja startowa: gołąbek origami Polkrys odlatuje.
 * Pokazuje się przy każdym otwarciu CRM oraz po wznowieniu (powrót do aplikacji / karty),
 * gdy użytkownik był nieaktywny co najmniej INTRO_AFTER_MS (CRM w tle albo brak ruchu myszą /
 * dotyku / klawiatury) – także gdy jest zalogowany.
 * Pomijana przy włączonym „ograniczeniu ruchu” w systemie oraz z parametrem ?nointro.
 */
(function () {
  const INTRO_AFTER_MS = 10 * 60 * 1000; // 10 minut bezczynności
  const DURATION = 1450;
  const el = document.getElementById('intro');
  if (!el) return;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (new URLSearchParams(location.search).has('nointro')) { el.remove(); return; }
  let timer = null;
  function play() {
    if (reduced()) return;
    clearTimeout(timer);
    el.classList.remove('play');
    void el.offsetWidth; // restart animacji CSS
    el.classList.add('play');
    timer = setTimeout(() => el.classList.remove('play'), DURATION);
  }
  play();
  let lastActive = Date.now();
  const idleLong = () => Date.now() - lastActive >= INTRO_AFTER_MS;
  // powrót do karty / aplikacji po dłuższej nieobecności
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (idleLong()) play();
    lastActive = Date.now();
  });
  // okno otwarte, ale nikt go nie używał przez 10 min – animacja przy pierwszym ruchu
  const onActivity = () => {
    if (document.hidden) return;
    if (idleLong()) play();
    lastActive = Date.now();
  };
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((t) => addEventListener(t, onActivity, { passive: true, capture: true }));
  let lastMove = 0;
  addEventListener('mousemove', () => { const n = Date.now(); if (n - lastMove > 5000) { lastMove = n; onActivity(); } }, { passive: true });
  // iOS / przywrócenie strony z pamięci przeglądarki (wstecz / wznowienie)
  window.addEventListener('pageshow', (e) => { if (e.persisted) play(); });
}());
