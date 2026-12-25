// Shows alerts and opens the calendar when one is tapped. Deliberately caches nothing.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let msg = {};
  try { msg = event.data.json(); } catch {}
  event.waitUntil(self.registration.showNotification(msg.title || 'Check your pills', {
    body: msg.body || 'Tap to open your calendar',
    icon: 'pillicon2.png', tag: msg.tag || 'pills', renotify: true,
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    return open ? open.focus() : self.clients.openWindow('./');
  })());
});
