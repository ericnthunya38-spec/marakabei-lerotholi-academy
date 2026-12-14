// Service worker: makes the portal installable and keeps it usable on weak connections.
// Pages and scripts always try the network first (so updates show immediately) and fall back to the saved copy.
const CACHE = 'portal-v1';
const SHELL = ['./', 'index.html', 'css/style.css', 'js/app.js', 'images/logo.jpg', 'manifest.json'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => Promise.all(SHELL.map(u => cache.add(u).catch(() => null))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // never interfere with the database / sign-in traffic
  if (/googleapis\.com$/.test(url.hostname) && !/fonts\./.test(url.hostname)) return;
  if (/firebaseio\.com$|identitytoolkit|securetoken|firebaseinstallations|emailjs\.com$/.test(url.hostname)) return;

  const sameOrigin = url.origin === self.location.origin;
  const isPage = req.mode === 'navigate' || /\.(html|js|css|json)$/.test(url.pathname) || url.pathname.endsWith('/');

  if (sameOrigin && isPage) {
    event.respondWith(
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
    );
    return;
  }

  // images, fonts and shared libraries: show the saved copy instantly, refresh it quietly
  event.respondWith(
    caches.match(req).then(cached => {
      const fresh = fetch(req).then(res => {
        if (res && (res.status === 200 || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || fresh;
    })
  );
});
