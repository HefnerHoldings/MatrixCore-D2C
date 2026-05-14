// Task #585 + #2267 — Telemetri for v1-endepunkter som fortsatt
// "round-tripper" gjennom legacy-koden via `callLegacy`.
//
// Tellerne brukes av drift for å prioritere hvilke endepunkter som bør
// migreres bort fra legacy-stien. Vi holder en rullerende 24-timers
// serie (24 timesbøtter) per endepunkt-nøkkel, samt en monoton total-
// teller siden første DB-bøtte.
//
// Task #2267: Tidligere lå tellerne kun i RAM og nullstilles hver gang
// admin-prosessen restartes — som er nettopp det som skjer hver gang
// noen bruker Storefront-deploy-panelet. Drift mistet derfor 24t-/7d-
// historikken sin akkurat når de trenger den mest. Nå skrives bøttene
// til `storefront_legacy_forward_buckets` (én rad pr (kind, time-bøtte))
// med UPSERT, slik at tellerne overlever restart. In-memory pending-
// bufferet beholdes for sub-second-latens og flushes hvert 60. sekund.
//
// Endepunkt-nøkkelen er v1-rutens metode + path (uten query), f.eks.
// "POST /api/storefront/v1/portal/auth/request". `callLegacy` fanger
// `req.originalUrl` FØR den muterer den til legacy-URL-en og sender
// nøkkelen hit.

import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { storefrontLegacyForwardBuckets } from "@shared/schema/storefront-legacy-forwards";

const TAG = "LegacyForwardTelemetry";
const HOURS = 24;
const MS_PER_HOUR = 3_600_000;
const FLUSH_INTERVAL_MS = 60_000;

// Pending in-memory teller: kind → bucketStart(ms) → count.
// Inkrementeres synkront av `recordLegacyForward` for sub-second-latens
// og tømmes ved hver flush.
const pending: Map<string, Map<number, number>> = new Map();

const processStartedAt = Date.now();
let flusherStarted = false;
let flusherTimer: NodeJS.Timeout | null = null;
let lastFlushAt = 0;
// Cache av MIN(bucket_start) fra DB. Settes ved første snapshot eller ved
// recordLegacyForward; brukes til å gi UI-en "Tellere siden …"-tekst som
// reflekterer faktisk DB-historikk i stedet for prosess-oppstart-tid.
let earliestBucketStartCache: Date | null = null;

function bucketStartForNow(): number {
  return Math.floor(Date.now() / MS_PER_HOUR) * MS_PER_HOUR;
}

function ensureFlusher(): void {
  if (flusherStarted) return;
  // Skip flusher i test-miljø der DATABASE_URL ikke er satt; testene
  // kaller flushPendingNow() eksplisitt.
  if (typeof setInterval !== "function") return;
  flusherStarted = true;
  flusherTimer = setInterval(() => {
    flushPendingNow().catch((err) => {
      logger.warn(TAG, "Auto-flush feilet", { error: String(err) });
    });
  }, FLUSH_INTERVAL_MS);
  // Ikke hold prosessen i live for denne timeren alene.
  if (typeof flusherTimer.unref === "function") flusherTimer.unref();
}

export function recordLegacyForward(endpoint: string): void {
  if (!endpoint) return;
  const bucket = bucketStartForNow();
  let perEndpoint = pending.get(endpoint);
  if (!perEndpoint) {
    perEndpoint = new Map();
    pending.set(endpoint, perEndpoint);
  }
  perEndpoint.set(bucket, (perEndpoint.get(bucket) ?? 0) + 1);
  ensureFlusher();
}

// Flusher pending in-memory tellere til DB via UPSERT (count = count + EXCLUDED.count).
// Returnerer antall (kind, bucket)-kombinasjoner som ble flushet.
export async function flushPendingNow(): Promise<number> {
  if (pending.size === 0) {
    lastFlushAt = Date.now();
    return 0;
  }
  // Snapshot pending så ingen events tapes hvis recordLegacyForward
  // kjører midt i flushen.
  const snapshot: Array<{ kind: string; bucketStart: Date; count: number }> = [];
  for (const [kind, perEndpoint] of pending.entries()) {
    for (const [bucketMs, count] of perEndpoint.entries()) {
      if (count > 0) snapshot.push({ kind, bucketStart: new Date(bucketMs), count });
    }
  }
  pending.clear();

  if (snapshot.length === 0) {
    lastFlushAt = Date.now();
    return 0;
  }

  try {
    const { db } = await import("../db");
    await ensureLegacyForwardsTable();
    // UPSERT batch — én rad pr (kind, bucket_start). On conflict legger
    // vi til count så samtidige flush-er fra flere prosesser akkumuleres
    // korrekt.
    await db
      .insert(storefrontLegacyForwardBuckets)
      .values(snapshot)
      .onConflictDoUpdate({
        target: [storefrontLegacyForwardBuckets.kind, storefrontLegacyForwardBuckets.bucketStart],
        set: {
          count: sql`${storefrontLegacyForwardBuckets.count} + EXCLUDED.count`,
        },
      });
    lastFlushAt = Date.now();
    // Invalidér earliest-cache slik at ny min plukkes opp etter prune.
    earliestBucketStartCache = null;
    return snapshot.length;
  } catch (err) {
    // Ved feil — push tilbake i pending for retry på neste flush-syklus.
    for (const row of snapshot) {
      let perEndpoint = pending.get(row.kind);
      if (!perEndpoint) {
        perEndpoint = new Map();
        pending.set(row.kind, perEndpoint);
      }
      const ms = row.bucketStart.getTime();
      perEndpoint.set(ms, (perEndpoint.get(ms) ?? 0) + row.count);
    }
    logger.warn(TAG, "Flush til DB feilet, beholder pending for retry", {
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

let ensurePromise: Promise<void> | null = null;
async function ensureLegacyForwardsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      const { db } = await import("../db");
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS storefront_legacy_forward_buckets (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          kind text NOT NULL,
          bucket_start timestamp NOT NULL,
          count integer NOT NULL DEFAULT 0,
          sample_meta jsonb,
          created_at timestamp NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS storefront_legacy_forward_buckets_kind_start_uq
          ON storefront_legacy_forward_buckets (kind, bucket_start)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS storefront_legacy_forward_buckets_start_idx
          ON storefront_legacy_forward_buckets (bucket_start)
      `);
    } catch (err) {
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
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

interface DbRow {
  kind: string;
  bucket_start: Date | string;
  count: number | string;
}

interface TotalsRow {
  kind: string;
  total: number | string;
  earliest: Date | string | null;
}

// Snapshot kombinerer DB-historikk (siste 24t hourly) med live in-memory
// pending-buffer for siste minutt. Format er identisk med den gamle in-
// memory-snapshot — UI og klient-kontrakt er uendret.
export async function snapshotLegacyForwards(): Promise<LegacyForwardSnapshot> {
  const nowHour = bucketStartForNow();
  const cutoff = new Date(nowHour - (HOURS - 1) * MS_PER_HOUR);

  let dbRows: DbRow[] = [];
  let totalsRows: TotalsRow[] = [];
  let earliestStart: Date | null = earliestBucketStartCache;

  try {
    const { db } = await import("../db");
    await ensureLegacyForwardsTable();
    const recent = await db.execute(sql`
      SELECT kind, bucket_start, count
      FROM storefront_legacy_forward_buckets
      WHERE bucket_start >= ${cutoff}
    `);
    dbRows = recent.rows as unknown as DbRow[];

    const totals = await db.execute(sql`
      SELECT kind, SUM(count)::bigint AS total, MIN(bucket_start) AS earliest
      FROM storefront_legacy_forward_buckets
      GROUP BY kind
    `);
    totalsRows = totals.rows as unknown as TotalsRow[];

    if (!earliestStart) {
      const [globalEarliest] = (await db.execute(sql`
        SELECT MIN(bucket_start) AS earliest
        FROM storefront_legacy_forward_buckets
      `)).rows as unknown as Array<{ earliest: Date | string | null }>;
      const e = globalEarliest?.earliest;
      earliestStart = e ? (e instanceof Date ? e : new Date(e)) : null;
      earliestBucketStartCache = earliestStart;
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke lese DB — viser kun in-memory pending", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // Bygg per-endpoint hourly-array fra DB-rader.
  const merged: Map<string, { hourly: number[]; total: number }> = new Map();
  function ensureEndpoint(kind: string): { hourly: number[]; total: number } {
    let m = merged.get(kind);
    if (!m) {
      m = { hourly: new Array<number>(HOURS).fill(0), total: 0 };
      merged.set(kind, m);
    }
    return m;
  }

  for (const row of dbRows) {
    const m = ensureEndpoint(row.kind);
    const bs = row.bucket_start instanceof Date ? row.bucket_start : new Date(row.bucket_start);
    const idx = HOURS - 1 - Math.round((nowHour - bs.getTime()) / MS_PER_HOUR);
    if (idx >= 0 && idx < HOURS) {
      m.hourly[idx] = (m.hourly[idx] ?? 0) + Number(row.count);
    }
  }

  // Merg in-memory pending (siste minutt) inn i siste hourly-bøtte.
  for (const [kind, perEndpoint] of pending.entries()) {
    const m = ensureEndpoint(kind);
    for (const [bucketMs, count] of perEndpoint.entries()) {
      const idx = HOURS - 1 - Math.round((nowHour - bucketMs) / MS_PER_HOUR);
      if (idx >= 0 && idx < HOURS) {
        m.hourly[idx] = (m.hourly[idx] ?? 0) + count;
      }
    }
  }

  // Total = DB-total + ufersket pending (alle bøtter, ikke bare siste 24t).
  for (const row of totalsRows) {
    const m = ensureEndpoint(row.kind);
    m.total = Number(row.total);
  }
  for (const [kind, perEndpoint] of pending.entries()) {
    const m = ensureEndpoint(kind);
    for (const count of perEndpoint.values()) {
      m.total += count;
    }
  }

  const endpoints: LegacyForwardEndpointSnapshot[] = Array.from(merged.entries()).map(
    ([endpoint, { hourly, total }]) => ({
      endpoint,
      lastHour: hourly[HOURS - 1] ?? 0,
      last24h: hourly.reduce((a, b) => a + b, 0),
      total,
      hourly,
    }),
  );
  endpoints.sort(
    (a, b) => b.last24h - a.last24h || a.endpoint.localeCompare(b.endpoint),
  );

  // startedAt = MIN(bucket_start) fra DB hvis vi har data, ellers
  // prosess-oppstart-tid som fallback.
  const startedAt = earliestStart
    ? earliestStart.toISOString()
    : new Date(processStartedAt).toISOString();

  return {
    startedAt,
    hours: HOURS,
    endpoints,
  };
}

export function _resetLegacyForwardsForTests(): void {
  pending.clear();
  earliestBucketStartCache = null;
  if (flusherTimer) {
    clearInterval(flusherTimer);
    flusherTimer = null;
  }
  flusherStarted = false;
  lastFlushAt = 0;
}

export function _getLastFlushAtForTests(): number {
  return lastFlushAt;
}

export { ensureLegacyForwardsTable as _ensureLegacyForwardsTableForTests };
