/*
 * TruOffers service worker: makes the site installable as an app, keeps an offline page, and shows web push
 * notifications ("New offer from a takeaway you follow", and paid deals with a button to turn them off). Bump VERSION when the offline page or the
 * precached files change, so old caches are cleared.
 */
const VERSION = 'v1';
const STATIC_CACHE = `truoffers-static-${VERSION}`;
const OFFLINE_URL = '/offline';
const PRECACHE = [OFFLINE_URL, '/icon.svg', '/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('truoffers-') && k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Pages: always from the network (offers change by the minute); the offline page when there is none.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL).then((r) => r || Response.error())));
    return;
  }

  // Next's hashed build files never change under the same name: cache first.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(request).then(
          (hit) =>
            hit ||
            fetch(request).then((res) => {
              if (res.ok) cache.put(request, res.clone());
              return res;
            }),
        ),
      ),
    );
  }
  // Everything else (the API, images, RSC data) goes straight to the network.
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'TruOffers';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || 'A takeaway you follow posted a new offer.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag,
      renotify: !!data.tag,
      data: { url: data.url || '/following', offUrl: data.offUrl },
      // Browsers without buttons on notifications leave it out; the page a tap opens has one too
      ...(data.offUrl ? { actions: [{ action: 'off', title: 'Turn off these alerts' }] } : {}),
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url, offUrl } = event.notification.data || {};
  const target = new URL((event.action === 'off' && offUrl) || url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if (w.url === target && 'focus' in w) return w.focus();
      }
      const open = windows.find((w) => 'navigate' in w);
      if (open) return open.navigate(target).then((w) => (w ? w.focus() : self.clients.openWindow(target)));
      return self.clients.openWindow(target);
    }),
  );
});
