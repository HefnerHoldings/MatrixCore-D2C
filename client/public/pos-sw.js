// Task #2328 — Service worker for POS-PWA.
//
// Strategi:
//   - App-shell (/pos, vite-bundle): network-first med cache-fallback,
//     slik at tablet-en kan boote PWA-en uten nett.
//   - /api/pos/public/me + me-respons cachet (stale-while-revalidate) for
//     å vise terminal-info offline.
//   - POST/PUT/DELETE: aldri cachet. PWA-en har egen IndexedDB-kø
//     (`posOffline.ts`) som retryer mot nettet når `online`-eventet skjer.
//
// Vi rører ALDRI noe utenfor /pos eller /api/pos/public/* — admin-shellet
// har egen registrering (eller ingen).

const CACHE_NAME = "matrixcore-pos-v1";
const APP_SHELL = ["/pos", "/pos-manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL).catch(() => null)),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return; // mutasjoner håndteres av app-laget

  const url = new URL(req.url);
  const inScope = url.pathname.startsWith("/pos")
    || url.pathname === "/pos-manifest.webmanifest"
    || url.pathname.startsWith("/api/pos/public/me");

  if (!inScope) return;

  // Network-first med cache-fallback (typisk PWA-shell-strategi).
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => null);
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => hit || caches.match("/pos")),
      ),
  );
});

// Lytt etter en SKIP_WAITING-melding fra appen ved deploy av ny versjon.
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});
