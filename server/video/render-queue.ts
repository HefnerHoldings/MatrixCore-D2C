type QueuedJob<T> = {
  id: string;
  execute: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: any) => void;
  addedAt: number;
};

const MAX_CONCURRENT = 2;
const QUEUE_TIMEOUT_MS = 300_000;

let queue: QueuedJob<any>[] = [];
let activeCount = 0;

function processNext() {
  while (activeCount < MAX_CONCURRENT && queue.length > 0) {
    const job = queue.shift()!;
    const elapsed = Date.now() - job.addedAt;
    if (elapsed > QUEUE_TIMEOUT_MS) {
      job.reject(new Error(`Render-jobb tidsavbrudd i kø etter ${Math.round(elapsed / 1000)}s`));
      continue;
    }
    activeCount++;
    Promise.resolve()
      .then(() => job.execute())
      .then(job.resolve)
      .catch(job.reject)
      .finally(() => {
        activeCount--;
        processNext();
      });
  }
}

export function enqueueRender<T>(id: string, execute: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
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
