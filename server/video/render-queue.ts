type QueuedJob<T> = {
  id: string;
  execute: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: any) => void;
  addedAt: number;
};

const MAX_CONCURRENT = 2;
const QUEUE_TIMEOUT_MS = 300_000;
const CANCEL_TTL_MS = 60_000;

let queue: QueuedJob<any>[] = [];
let activeCount = 0;
const activeJobs = new Set<string>();
const cancelled = new Map<string, number>();

export class RenderCancelledError extends Error {
  constructor(message = "Render-jobb avbrutt") {
    super(message);
    this.name = "RenderCancelledError";
  }
}

function pruneCancelled() {
  const now = Date.now();
  for (const [id, expireAt] of cancelled) {
    if (expireAt < now) cancelled.delete(id);
  }
}

function processNext() {
  while (activeCount < MAX_CONCURRENT && queue.length > 0) {
    const job = queue.shift()!;
    if (cancelled.has(job.id)) {
      job.reject(new RenderCancelledError());
      continue;
    }
    const elapsed = Date.now() - job.addedAt;
    if (elapsed > QUEUE_TIMEOUT_MS) {
      job.reject(new Error(`Render-jobb tidsavbrudd i kø etter ${Math.round(elapsed / 1000)}s`));
      continue;
    }
    activeCount++;
    activeJobs.add(job.id);
    Promise.resolve()
      .then(() => job.execute())
      .then(job.resolve)
      .catch(job.reject)
      .finally(() => {
        activeJobs.delete(job.id);
        activeCount--;
        processNext();
      });
  }
}

export function enqueueRender<T>(id: string, execute: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (cancelled.has(id)) {
      reject(new RenderCancelledError());
      return;
    }
    queue.push({ id, execute, resolve, reject, addedAt: Date.now() });
    processNext();
  });
}

export function getQueuePosition(id: string): number {
  const idx = queue.findIndex((j) => j.id === id);
  return idx === -1 ? 0 : idx + 1;
}

export function getQueueStats(): { pending: number; active: number } {
  return { pending: queue.length, active: activeCount };
}

/**
 * Mark one or more queue ids as cancelled. Pending jobs are removed from the
 * queue and rejected immediately. Active jobs are flagged so the surrounding
 * worker can detect cancellation between phases via `isCancelled`.
 */
export function cancelRender(ids: string | string[]): { removed: number; flagged: number } {
  pruneCancelled();
  const list = Array.isArray(ids) ? ids : [ids];
  let removed = 0;
  let flagged = 0;
  const expireAt = Date.now() + CANCEL_TTL_MS;
  for (const id of list) {
    cancelled.set(id, expireAt);
    const idx = queue.findIndex((j) => j.id === id);
    if (idx !== -1) {
      const [job] = queue.splice(idx, 1);
      job.reject(new RenderCancelledError());
      removed++;
    } else if (activeJobs.has(id)) {
      flagged++;
    }
  }
  return { removed, flagged };
}

export function isCancelled(id: string | string[]): boolean {
  const list = Array.isArray(id) ? id : [id];
  return list.some((i) => cancelled.has(i));
}

export function clearCancellation(id: string | string[]): void {
  const list = Array.isArray(id) ? id : [id];
  for (const i of list) cancelled.delete(i);
}
