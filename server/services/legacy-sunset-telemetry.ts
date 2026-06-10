// Task #987 — In-memory telemetri for legacy-endepunkter som er hard
// 410 Gone via `legacyGone`-middleware (`/api/order/create`,
// `/api/reviews`, `/api/consent`).
//
// Ditt Produkt-fronten skal ikke lenger treffe disse, men vi vil vite om
// en tredjeparts-integrasjon eller cachet bot-trafikk fortsatt prøver.
// Vi holder en rullerende 24-timers serie (24 timesbøtter) per legacy-
// sti og en monoton totalteller siden prosess-start. State er per
// prosess — bevisst, drift trenger ikke historikk lenger enn 24t for å
// vurdere om en klient sitter fast på gammelt API.
//
// Speiler `legacy-forwarding-telemetry.ts` (Task #585) i form og API.
// Snapshot eksponeres via `/api/admin/storefront-legacy-sunset` og
// brukes av `legacy-sunset-watch.ts`-scheduleren for terskel-alarm.

const HOURS = 24;
const MS_PER_HOUR = 3_600_000;

const buckets: Map<string, number[]> = new Map();
const totals: Map<string, number> = new Map();
const lastHitAt: Map<string, number> = new Map();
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

export function recordLegacySunsetHit(path: string): void {
  if (!path) return;
  rotate();
  let arr = buckets.get(path);
  if (!arr) {
    arr = new Array(HOURS).fill(0);
    buckets.set(path, arr);
  }
  arr[HOURS - 1] = (arr[HOURS - 1] ?? 0) + 1;
  totals.set(path, (totals.get(path) ?? 0) + 1);
  lastHitAt.set(path, Date.now());
}

export interface LegacySunsetEndpointSnapshot {
  path: string;
  lastHour: number;
  last24h: number;
  total: number;
  hourly: number[];
  lastHitAt: string | null;
}

export interface LegacySunsetSnapshot {
  startedAt: string;
  hours: number;
  endpoints: LegacySunsetEndpointSnapshot[];
}

export function snapshotLegacySunsetHits(): LegacySunsetSnapshot {
  rotate();
  const endpoints: LegacySunsetEndpointSnapshot[] = Array.from(buckets.entries()).map(
    ([path, arr]) => ({
      path,
      lastHour: arr[HOURS - 1] ?? 0,
      last24h: arr.reduce((a, b) => a + b, 0),
      total: totals.get(path) ?? 0,
      hourly: [...arr],
      lastHitAt: lastHitAt.has(path) ? new Date(lastHitAt.get(path)!).toISOString() : null,
    }),
  );
  endpoints.sort(
    (a, b) => b.last24h - a.last24h || a.path.localeCompare(b.path),
  );
  return {
    startedAt: new Date(startedAt).toISOString(),
    hours: HOURS,
    endpoints,
  };
}

export function _resetLegacySunsetTelemetryForTests(): void {
  buckets.clear();
  totals.clear();
  lastHitAt.clear();
  baseHour = currentHourEpoch();
}
