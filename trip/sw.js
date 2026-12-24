// Shows the arrival alert when this page is closed. It is only installed when someone asks for the
// alert, and does nothing else: no caching, no requests.

self.addEventListener('push', (event) => {
  const { title, body, tag, navigate } = event.data.json().notification;
  event.waitUntil(self.registration.showNotification(title, {
    body, tag, icon: '/assets/images/apple-touch-icon.png', data: { url: navigate },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url } = event.notification.data;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window' });
    const page = open.find((client) => client.url === url);
    return page ? page.focus() : self.clients.openWindow(url);
  })());
});
