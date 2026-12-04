'use strict';
/* Motyw kolorystyczny – ustawiany jak najwcześniej (w <head>), żeby nie mignął domyślny wygląd.
 * Ostatni wybór z tego urządzenia; po zalogowaniu poprawiany ustawieniem z konta (base.js → applyTheme). */
(function () {
  try {
    const t = localStorage.getItem('crm_theme');
    if (t && t !== 'classic') document.documentElement.dataset.theme = t;
  } catch { /* brak dostępu do pamięci przeglądarki */ }
}());
