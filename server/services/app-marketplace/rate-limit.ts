// Task #2792 — In-process per-installasjon rate-limiter for sandbox-kall.
//
// Sliding-window counter: max 50 calls/min/installasjon jf. trussel-
// katalog T-N3. Holdes i process-minne — multi-node-tilfellet aksepteres
// (limit blir effektivt N * 50 ved N noder), men prod-kjøring bør
// kjøre sandbox-runneren på en dedikert worker. Vinduet er 60 s.

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_CALLS = 50;

const counters = new Map<string, number[]>();

export interface RateCheck {
  ok: boolean;
  count: number;
  limit: number;
  windowMs: number;
  retryAfterMs: number;
}

export function checkAndRecordCall(
  installationId: string,
  now: number = Date.now(),
  limit: number = DEFAULT_MAX_CALLS,
  windowMs: number = DEFAULT_WINDOW_MS,
): RateCheck {
  const cutoff = now - windowMs;
  const arr = counters.get(installationId) ?? [];
  const pruned = arr.filter((t) => t > cutoff);
  if (pruned.length >= limit) {
    counters.set(installationId, pruned);
    const oldest = pruned[0] ?? now;
    return {
      ok: false,
      count: pruned.length,
      limit,
      windowMs,
      retryAfterMs: Math.max(0, oldest + windowMs - now),
    };
  }
  pruned.push(now);
  counters.set(installationId, pruned);
  return { ok: true, count: pruned.length, limit, windowMs, retryAfterMs: 0 };
}

export function resetRateLimit(installationId?: string) {
  if (installationId) counters.delete(installationId);
  else counters.clear();
}
