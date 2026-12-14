/* global BUILD, FILES */
// The app's own files kept on the device, so Fennl opens with no connection (phase C4b).
//
// vite.config.ts writes this file into the build as /sw.js, with two values put in front:
// BUILD (changes whenever any file does) and FILES (the app's files: scripts, styles, fonts,
// icons). Recipes aren't here: they're in the local database (app/sync/), and the account on
// the server is what counts.
//
// - Installing keeps every file of this build, plus the app's page ("/").
// - Opening a page tries the network first, so a visit on a good connection gets the newest
//   release. With no connection, or no answer within PAGE_WAIT_MS (a weak signal, which can take
//   many seconds to fail), the kept page is used, so Fennl opens at once (the app then shows the
//   requested page itself, and offers to reload when a newer release is live, app/sync/version.ts).
// - The app's files come from what's kept, falling back to the network. Lookups ignore "Vary":
//   scripts and fonts are requested with an Origin header the kept copies were saved without.
// - The API, the admin area, the front page (under /site in previews) and the trial pages are
//   never kept or answered from here: their pages aren't the app's.
// - A new build's worker takes over straight away and removes the old files. An open page then
//   offers to reload (app/sync/version.ts).
// - Timer alerts (U10, app/timers/timerAlerts.ts): a push from the server is shown as a
//   notification, and tapping it brings Fennl back.

const CACHE = `fennl-app-${BUILD}`;
const PAGE = "/";
const NEVER = [
  /^\/api\//,
  /^\/admin(\/|$)/,
  /^\/site(\/|$)/,
  /^\/(storage|photo|ingredient)-trial/,
  /^\/sw\.js$/,
];
// How long opening a page waits for the network before using the kept page. A good connection
// answers well within it.
const PAGE_WAIT_MS = 1500;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll([PAGE, ...FILES]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith("fennl-app-") && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER.some((pattern) => pattern.test(url.pathname))) return;

  if (request.mode === "navigate") {
    event.respondWith(openPage(request));
    return;
  }
  event.respondWith(
    caches
      .match(request, { cacheName: CACHE, ignoreVary: true })
      .then((kept) => kept ?? fetch(request)),
  );
});

/** A page: the network's if it answers within PAGE_WAIT_MS, else the kept one. */
async function openPage(request) {
  const network = fetch(request);
  const kept = await caches.match(PAGE, { cacheName: CACHE, ignoreVary: true });
  // Nothing kept yet (the first visit): wait for the network, however long it takes.
  if (!kept) return network.catch(() => Response.error());
  // A late answer or failure after the kept page was used is simply dropped.
  network.catch(() => undefined);
  let timer;
  const waited = new Promise((resolve) => {
    timer = setTimeout(() => resolve(kept), PAGE_WAIT_MS);
  });
  try {
    return await Promise.race([network, waited]);
  } catch {
    return kept;
  } finally {
    clearTimeout(timer);
  }
}

// A timer alert from the server (U10). Every push must show a notification (browsers stop
// delivering them otherwise). When Fennl is on screen the timer has rung there already (timers
// ring on every page, U9), so the notification is taken away again straight after, except
// through Apple's push service: Apple ends the subscription of a site whose pushes show
// nothing, and doesn't say whether one taken away counts, so there it stays.
self.addEventListener("push", (event) => {
  let alert = null;
  try {
    alert = event.data ? event.data.json() : null;
  } catch {
    alert = null;
  }
  const title = (alert && alert.title) || "Fennl";
  const path = (alert && typeof alert.path === "string" && alert.path) || "/";
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, {
        body: (alert && alert.body) || "",
        tag: (alert && alert.tag) || undefined,
        data: { path },
        // Where the browser shows buttons (Chrome; on a Mac under Options), one back to the step.
        actions: alert && alert.test ? [] : [{ action: "show", title: "Show step" }],
      });
      // Noted as arrived, so Fennl knows its notifications reach this device (app/timers/
      // arrivals.ts reads it: the self-checking test, and a timer's notification that never came).
      if (alert && alert.tag) {
        try {
          const arrivals = await caches.open("fennl-timer-arrivals");
          await arrivals.put(
            `/__arrived/${encodeURIComponent(alert.tag)}`,
            new Response(String(Date.now())),
          );
        } catch {
          // Not noted: at worst Fennl says one didn't arrive.
        }
      }
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const ringing = windows.some(
        (client) =>
          client.visibilityState === "visible" &&
          !new URL(client.url).pathname.startsWith("/admin"),
      );
      const subscription = await self.registration.pushManager.getSubscription();
      const apple = Boolean(
        subscription && /\.push\.apple\.com$/.test(new URL(subscription.endpoint).hostname),
      );
      // A test from Settings is meant to be seen, on screen or not.
      if (ringing && !apple && alert && alert.tag && !alert.test) {
        const shown = await self.registration.getNotifications({ tag: alert.tag });
        for (const notification of shown) notification.close();
      }
    })(),
  );
});

// Tapping an alert, or its Show step (owner's request 2026-10-29): back to the step that started
// the timer, marked on the recipe page or its screen in cook mode. A Fennl window already open is
// brought forward and told where to go (app/timers/timersView.ts, listenForShowStep); otherwise
// Fennl opens there.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.path) || "/";
  const url = new URL(path, self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = (
        await self.clients.matchAll({ type: "window", includeUncontrolled: true })
      ).filter((client) => !new URL(client.url).pathname.startsWith("/admin"));
      const open =
        windows.find((client) => new URL(client.url).pathname === url.pathname) ?? windows[0];
      if (!open) return self.clients.openWindow(url.href);
      const focused = await open.focus().catch(() => null);
      (focused ?? open).postMessage({ type: "fennl:show-step", path: url.pathname + url.hash });
    })(),
  );
});
