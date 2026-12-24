/* RTM CRM – service worker: działanie jako aplikacja, powiadomienia push */
const CACHE = 'rtm-crm-v81';
const SHELL = ['/', '/style.css', '/intro.css', '/themes.css', '/js/theme.js', '/js/intro.js', '/js/base.js', '/js/clients.js', '/js/work.js', '/js/boards.js', '/js/projects.js', '/js/team.js', '/js/areas.js', '/js/routes.js', '/js/integr.js', '/js/mail-voice.js', '/js/email.js', '/js/translator.js', '/js/mail-file.js', '/js/smart-mail.js', '/js/news.js', '/js/kris-view.js', '/js/apollo.js', '/js/plpick.js', '/js/finder.js', '/js/emoji.js', '/js/more.js', '/js/hub.js', '/js/mail.js', '/agent.js', '/agent.css', '/vendor/leaflet/leaflet.js', '/vendor/leaflet/leaflet.css', '/manifest.webmanifest', '/icons/icon-192.png', '/brand/logo.svg', '/brand/znak.svg', '/brand/romby-1.svg', '/brand/romby-2.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Pliki aplikacji: najpierw sieć, w razie braku – kopia z pamięci. API zawsze z sieci.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/ical/')) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok && SHELL.includes(url.pathname)) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('/')))
  );
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'RTM CRM', body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'RTM CRM', {
    body: d.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: d.tag,
    renotify: !!d.tag,
    requireInteraction: d.sticky !== false,
    vibrate: [200, 100, 200],
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || '/', location.origin);
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = all.find((c) => new URL(c.url).origin === location.origin);
    if (win) {
      await win.focus();
      win.postMessage({ type: 'open', ...Object.fromEntries(target.searchParams) });
    } else {
      await self.clients.openWindow(target.href);
    }
  })());
});
