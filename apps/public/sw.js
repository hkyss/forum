/*
 * The forum's service worker. It exists for one reason: a browser will only hand a push
 * message to a worker, never to a page.
 *
 * Deliberately nothing else lives here — no caching, no offline shell. A forum is a reading
 * surface whose content changes under you, and a worker that serves stale pages would be a
 * worse bug than being offline.
 */

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    return;
  }

  event.waitUntil(
    self.registration.showNotification(payload.title ?? "", {
      body: payload.body ?? "",
      // The address rides along so a click knows where to go; the tag collapses a burst of
      // messages about one topic into a single notification.
      data: { url: payload.url ?? "/" },
      tag: payload.url ?? "forum"
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url ?? "/";

  // An open tab on this forum is taken over rather than joined by a second one.
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
