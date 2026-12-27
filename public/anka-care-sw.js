// Anka Care messaging worker: shows push notifications only. It caches nothing and has no fetch handler.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = {}; }
  event.waitUntil(self.registration.showNotification(data.title || 'Anka Care', {
    body: data.body || 'Ada pembaruan kamar.',
    icon: '/anka-care-192.png',
    badge: '/anka-care-badge.png',
    tag: data.tag || 'anka-care',
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: data.url || '/profil' },
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/profil';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find(client => new URL(client.url).pathname.startsWith('/profil'));
    if (open) return open.focus();
    return self.clients.openWindow(url);
  })());
});
