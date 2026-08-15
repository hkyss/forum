/*
 * The forum's service worker. It exists for one reason: a browser will only hand a push
 * message to a worker, never to a page.
 *
 * Deliberately nothing else lives here — no caching, no offline shell. A forum is a reading
 * surface whose content changes under you, and a worker that serves stale pages would be a
 * worse bug than being offline.
 *
 * The version below is not used for anything; it is here to be changed. A worker outlives every
 * other thing a browser keeps: it is not cleared by clearing the cache, it survives the deploy
 * that was supposed to replace it, and nobody is going to be talked through unregistering one by
 * hand. So the install and activate handlers exist to make sure a new version can actually take
 * over — bump the version, ship the file, and every browser is running it by the next visit.
 * That is the only way a bad worker could ever be recalled, and it has to be in place before
 * there is one rather than after.
 */

const VERSION = 1;

// So that "which worker is this browser actually running?" has an answer from the console.
self.FORUM_SW_VERSION = VERSION;

self.addEventListener("install", () => {
  // Do not wait for the old worker's tabs to close: on a reading site they never do.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // This worker stores nothing, so anything in Cache Storage was left by a version that did
      // and is now serving nobody. Deleting it here is what makes a caching mistake recallable:
      // the fix ships as a worker, not as an instruction to the reader.
      const names = await caches.keys();
      await Promise.all(names.map((name) => caches.delete(name)));

      // Take over the tabs that are already open rather than only the ones opened from now on.
      await self.clients.claim();
    })()
  );
});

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
