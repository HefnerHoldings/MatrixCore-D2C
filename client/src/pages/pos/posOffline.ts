// Task #2328 — Offline-kø for POS-PWA.
//
// Hver registrert tx får en `clientUuid` (idempotency-nøkkel) før den sendes
// til serveren. Hvis nettet er nede legges payloaden i en IndexedDB-kø som
// drenes når `navigator.onLine` blir true igjen — eller manuelt fra UIet.
//
// Server-API (`/api/pos/public/transactions`) er idempotent på `clientUuid`,
// så dobbel-sending under retry/race er trygt.

const DB_NAME = "matrixcore-pos";
const STORE = "tx-queue";
const VERSION = 1;

export interface QueuedTx {
  clientUuid: string;
  payload: Record<string, unknown>;
  queuedAt: number;
  attempts: number;
  lastError?: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "clientUuid" });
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
