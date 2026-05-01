// Task #452 — Push-service-worker for Marked-huben.
// Holdes bevisst minimalt: kun push-event + click-håndtering.
// Egen scope ("/sw.js") slik at portal-sw.js (caching) ikke berøres.

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = { title: "Royal Tan", body: "Du har en ny melding." };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch (err) {
    if (event.data) payload.body = event.data.text();
  }
  const options = {
    body: payload.body,
    icon: payload.icon || "/favicon-192.png",
    badge: payload.badge || "/favicon-32.png",
    data: { url: payload.url || "/" },
    tag: payload.tag,
    requireInteraction: !!payload.requireInteraction,
  };
  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes(targetUrl) && "focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return null;
    })
  );
});
