// Only for push notifications; no offline caching.
self.addEventListener('push', (event) => {
  const { title, body } = event.data ? event.data.json() : { title: 'Schlummer', body: '' }
  event.waitUntil(self.registration.showNotification(title, { body, icon: '/apple-touch-icon.png', tag: title }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('/'))),
  )
})
