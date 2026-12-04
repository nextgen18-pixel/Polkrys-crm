/* Panel centralny – service worker: pozwala zainstalować panel na telefonie. Dane zawsze z sieci (bez pamięci podręcznej). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
