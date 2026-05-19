// Task #2328 — Offline-kø for POS-PWA.
//
// Hver registrert tx får en `clientUuid` (idempotency-nøkkel) før den sendes
// til serveren. Hvis nettet er nede legges payloaden i en IndexedDB-kø som
// drenes når `navigator.onLine` blir true igjen — eller manuelt fra UIet.
//
// Server-API (`/api/pos/public/transactions`) er idempotent på `clientUuid`,
// så dobbel-sending under retry/race er trygt.
//
// Task #2456 — Vi cacher også de siste N produkt-oppslagene lokalt slik at
// staff kan skanne kjente varer offline. LRU via `lastUsedAt`-timestamp.

const DB_NAME = "matrixcore-pos";
const STORE = "tx-queue";
const PRODUCT_STORE = "product-cache";
const VERSION = 2;

const PRODUCT_CACHE_MAX = 500;

export interface QueuedTx {
  clientUuid: string;
  payload: Record<string, unknown>;
  queuedAt: number;
  attempts: number;
  lastError?: string;
}

export interface CachedProduct {
  barcode: string;
  productId?: string;
  name: string;
  priceOre: number;
  cachedAt: number;
  lastUsedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "clientUuid" });
      }
      if (!db.objectStoreNames.contains(PRODUCT_STORE)) {
        const s = db.createObjectStore(PRODUCT_STORE, { keyPath: "barcode" });
        s.createIndex("lastUsedAt", "lastUsedAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    const r = fn(s);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function newClientUuid(): string {
  // crypto.randomUUID er tilgjengelig i moderne nettlesere.
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueueTx(clientUuid: string, payload: Record<string, unknown>): Promise<void> {
  const item: QueuedTx = { clientUuid, payload, queuedAt: Date.now(), attempts: 0 };
  await tx("readwrite", (s) => s.put(item));
}

export async function listQueue(): Promise<QueuedTx[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, "readonly");
    const s = t.objectStore(STORE);
    const r = s.getAll();
    r.onsuccess = () => resolve((r.result as QueuedTx[]) ?? []);
    r.onerror = () => reject(r.error);
  });
}

export async function removeFromQueue(clientUuid: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(clientUuid));
}

async function bumpAttempt(item: QueuedTx, error: string): Promise<void> {
  await tx("readwrite", (s) => s.put({ ...item, attempts: item.attempts + 1, lastError: error }));
}

export interface FlushResult { sent: number; failed: number; remaining: number }

export async function flushQueue(authToken: string): Promise<FlushResult> {
  const items = await listQueue();
  let sent = 0;
  let failed = 0;
  for (const item of items) {
    try {
      const res = await fetch("/api/pos/public/transactions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ ...item.payload, clientUuid: item.clientUuid }),
      });
      if (res.ok) {
        await removeFromQueue(item.clientUuid);
        sent += 1;
      } else if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 409) {
        // Permanent feil (validering/forbud) — fjern fra kø, marker oppgitt.
        await removeFromQueue(item.clientUuid);
        failed += 1;
      } else {
        await bumpAttempt(item, `HTTP ${res.status}`);
        failed += 1;
      }
    } catch (err) {
      await bumpAttempt(item, err instanceof Error ? err.message : String(err));
      failed += 1;
    }
  }
  return { sent, failed, remaining: (await listQueue()).length };
}

// ---- Produkt-lookup-cache (Task #2456) ---------------------------------

export async function getCachedProduct(barcode: string): Promise<CachedProduct | null> {
  const db = await openDb();
  return new Promise<CachedProduct | null>((resolve, reject) => {
    const t = db.transaction(PRODUCT_STORE, "readonly");
    const s = t.objectStore(PRODUCT_STORE);
    const r = s.get(barcode);
    r.onsuccess = () => resolve((r.result as CachedProduct | undefined) ?? null);
    r.onerror = () => reject(r.error);
  });
}

export async function cacheProduct(entry: Omit<CachedProduct, "cachedAt" | "lastUsedAt"> & { cachedAt?: number }): Promise<void> {
  const db = await openDb();
  const now = Date.now();
  const row: CachedProduct = {
    barcode: entry.barcode,
    productId: entry.productId,
    name: entry.name,
    priceOre: entry.priceOre,
    cachedAt: entry.cachedAt ?? now,
    lastUsedAt: now,
  };
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(PRODUCT_STORE, "readwrite");
    const s = t.objectStore(PRODUCT_STORE);
    const r = s.put(row);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
  // Best-effort prune: hold cachen under MAX. Bruk lastUsedAt-indeks så vi
  // dropper de minst nylig brukte først (LRU).
  await prune();
}

export async function touchCachedProduct(barcode: string): Promise<void> {
  const existing = await getCachedProduct(barcode);
  if (!existing) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(PRODUCT_STORE, "readwrite");
    const s = t.objectStore(PRODUCT_STORE);
    const r = s.put({ ...existing, lastUsedAt: Date.now() });
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

export async function listCachedProducts(): Promise<CachedProduct[]> {
  const db = await openDb();
  return new Promise<CachedProduct[]>((resolve, reject) => {
    const t = db.transaction(PRODUCT_STORE, "readonly");
    const s = t.objectStore(PRODUCT_STORE);
    const r = s.getAll();
    r.onsuccess = () => resolve((r.result as CachedProduct[]) ?? []);
    r.onerror = () => reject(r.error);
  });
}

export async function removeCachedProduct(barcode: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(PRODUCT_STORE, "readwrite");
    const s = t.objectStore(PRODUCT_STORE);
    const r = s.delete(barcode);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

export async function clearCachedProducts(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(PRODUCT_STORE, "readwrite");
    const s = t.objectStore(PRODUCT_STORE);
    const r = s.clear();
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

export async function countCachedProducts(): Promise<number> {
  const db = await openDb();
  return new Promise<number>((resolve, reject) => {
    const t = db.transaction(PRODUCT_STORE, "readonly");
    const s = t.objectStore(PRODUCT_STORE);
    const r = s.count();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function prune(): Promise<void> {
  const db = await openDb();
  const total = await new Promise<number>((resolve, reject) => {
    const t = db.transaction(PRODUCT_STORE, "readonly");
    const r = t.objectStore(PRODUCT_STORE).count();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  if (total <= PRODUCT_CACHE_MAX) return;
  const toDelete = total - PRODUCT_CACHE_MAX;
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(PRODUCT_STORE, "readwrite");
    const s = t.objectStore(PRODUCT_STORE);
    const idx = s.index("lastUsedAt");
    const req = idx.openCursor();
    let removed = 0;
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor || removed >= toDelete) return resolve();
      cursor.delete();
      removed += 1;
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
    t.oncomplete = () => resolve();
  });
}
