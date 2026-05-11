// Task #2007 (RR-5) — Service Worker for retur-inspeksjon-PWA.
// Cache-first for shell, network-first for /api/*. Failed POST mot
// /api/admin/return-inspection blir lagt i en IndexedDB-kø og spilt
// av igjen når nettverket kommer tilbake (best-effort).

const CACHE = "rma-inspeksjon-v1";
const SHELL = ["/admin/nettbutikk/rma/inspeksjon", "/manifest-inspector.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

function openQueueDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("rma-inspeksjon-queue", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("queue", { keyPath: "id", autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function enqueueRequest(url, body) {
  try {
    const db = await openQueueDb();
    await new Promise((res, rej) => {
      const tx = db.transaction("queue", "readwrite");
      tx.objectStore("queue").add({ url, body, at: Date.now() });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    // best-effort
  }
}

async function flushQueue() {
  try {
    const db = await openQueueDb();
    const items = await new Promise((res, rej) => {
      const tx = db.transaction("queue", "readonly");
      const req = tx.objectStore("queue").getAll();
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    for (const item of items) {
      try {
        const r = await fetch(item.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: item.body,
        });
        if (r.ok) {
          await new Promise((res) => {
            const tx = db.transaction("queue", "readwrite");
            tx.objectStore("queue").delete(item.id);
            tx.oncomplete = () => res();
          });
        }
      } catch {
        break;
      }
    }
  } catch {
    // best-effort
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === "rma-inspeksjon-flush") {
    event.waitUntil(flushQueue());
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname.startsWith("/admin/nettbutikk/rma/")) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const network = fetch(req).then((res) => {
          caches.open(CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
          return res;
        }).catch(() => cached);
        return cached || network;
      }),
    );
    return;
  }
  if (req.method === "POST" && url.pathname.startsWith("/api/admin/return-inspection")) {
    event.respondWith(
      req.clone().text().then(async (body) => {
        try {
          const res = await fetch(req);
          if (res.ok) flushQueue();
          return res;
        } catch {
          await enqueueRequest(req.url, body);
          return new Response(JSON.stringify({ queued: true }), {
            status: 202,
            headers: { "Content-Type": "application/json" },
          });
        }
      }),
    );
  }
});
