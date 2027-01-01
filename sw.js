// App shell only, so Abba opens and he can write without a connection. Never touches the backend.
const VERSION = 'abba-v5';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'core.js', 'talk.js', 'remember.js', 'pile.js', 'sheets.js', 'more.js', 'reminders.js', 'store.js',
  'auth.js', 'api.js', 'bible.js', 'config.js', 'manifest.webmanifest', 'fonts/hanken-grotesk.woff2', 'fonts/gentium-book-plus.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const urls = new Set(SHELL.map((p) => new URL(p, self.location).href));

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((p) => new Request(p, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('abba-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  url.search = ''; url.hash = '';
  if (!urls.has(url.href)) return;
  const net = fetch(e.request.url, { cache: 'no-cache' }).then(async (r) => {
    if (r.ok && !r.redirected) await (await caches.open(VERSION)).put(url.href, r.clone());
    return r;
  });
  const cached = () => caches.match(url.href, { cacheName: VERSION });
  const late = new Promise((res) => setTimeout(res, 3000)).then(cached);
  e.respondWith(Promise.race([net, late.then((r) => r || net)]).then((r) => (r.ok ? r : cached().then((c) => c || r))).catch(() => cached().then((r) => r || Response.error())));
  e.waitUntil(net.catch(() => {}));
});

// Reminders arrive empty, so the words are picked here, by this device's own hour.
self.addEventListener('push', (e) => {
  const h = new Date().getHours();
  const [title, body] = h < 11 ? ['Good morning', 'Start the day with Him. What is on your heart?']
    : h <= 15 ? ['Pause for a moment', 'Talk to Him about how today is going.']
      : ['Before you sleep', 'Tell Him about your day. What happened, and what are you thankful for?'];
  e.waitUntil(self.registration.showNotification(title, { body, tag: 'abba', renotify: true, icon: 'icons/icon-192.png' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope));
    if (!open) return self.clients.openWindow(self.registration.scope);
    open.postMessage({ open: 'talk' });
    return open.focus();
  }));
});
