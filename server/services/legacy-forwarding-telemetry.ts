// Task #585 — In-memory telemetri for v1-endepunkter som fortsatt
// "round-tripper" gjennom legacy-koden via `callLegacy`.
//
// Vi holder en rullerende 24-timers serie (24 timesbøtter) per endepunkt-
// nøkkel, samt en monoton totalteller siden prosess-start. Counterne
// nullstilles naturlig ved restart (in-memory) — det er bevisst, drift
// trenger ikke historikk lenger enn 24t for å vurdere om et endepunkt
// kan løftes ut av legacy-stien.
//
// Endepunkt-nøkkelen er v1-rutens metode + path (uten query), f.eks.
// "POST /api/storefront/v1/portal/auth/request". `callLegacy` fanger
// `req.originalUrl` FØR den muterer den til legacy-URL-en og sender
// nøkkelen hit.

const HOURS = 24;
const MS_PER_HOUR = 3_600_000;

const buckets: Map<string, number[]> = new Map();
const totals: Map<string, number> = new Map();
const startedAt = Date.now();
let baseHour = currentHourEpoch();

function currentHourEpoch(): number {
  return Math.floor(Date.now() / MS_PER_HOUR);
}

function rotate(): void {
  const now = currentHourEpoch();
  const delta = now - baseHour;
  if (delta <= 0) return;
  for (const arr of buckets.values()) {
    if (delta >= HOURS) {
      arr.fill(0);
    } else {
      arr.splice(0, delta);
      while (arr.length < HOURS) arr.push(0);
    }
  }
  baseHour = now;
}

export function recordLegacyForward(endpoint: string): void {
  if (!endpoint) return;
  rotate();
  let arr = buckets.get(endpoint);
  if (!arr) {
    arr = new Array(HOURS).fill(0);
    buckets.set(endpoint, arr);
  }
  arr[HOURS - 1] = (arr[HOURS - 1] ?? 0) + 1;
  totals.set(endpoint, (totals.get(endpoint) ?? 0) + 1);
}

export interface LegacyForwardEndpointSnapshot {
  endpoint: string;
  lastHour: number;
  last24h: number;
  total: number;
  hourly: number[];
}

export interface LegacyForwardSnapshot {
  startedAt: string;
  hours: number;
  endpoints: LegacyForwardEndpointSnapshot[];
}

export function snapshotLegacyForwards(): LegacyForwardSnapshot {
  rotate();
  const endpoints: LegacyForwardEndpointSnapshot[] = Array.from(buckets.entries()).map(
    ([endpoint, arr]) => ({
      endpoint,
      lastHour: arr[HOURS - 1] ?? 0,
      last24h: arr.reduce((a, b) => a + b, 0),
      total: totals.get(endpoint) ?? 0,
      hourly: [...arr],
    }),
  );
  endpoints.sort(
    (a, b) => b.last24h - a.last24h || a.endpoint.localeCompare(b.endpoint),
  );
  return {
    startedAt: new Date(startedAt).toISOString(),
    hours: HOURS,
    endpoints,
  };
}

export function _resetLegacyForwardsForTests(): void {
  buckets.clear();
  totals.clear();
  baseHour = currentHourEpoch();
}
