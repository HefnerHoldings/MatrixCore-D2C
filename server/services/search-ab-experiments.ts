// Task #2016 (SS-6) — AB-eksperiment-rammeverk for søke-ranking.
//
// Brukes av `searchStorefrontProducts` for å:
//   1) Finne aktivt eksperiment for fronten (cache 30 s — søke-routen
//      kalles mye, og admin endrer status sjelden).
//   2) Tildele variant deterministisk per (visitor + experimentId) slik
//      at samme bruker alltid ser samme variant innenfor eksperimentet
//      (også på tvers av sesjoner).
//   3) Returnere ranking-vekter som søke-tjenesten kan bruke til å bygge
//      varianter (fts-rank-multiplier, trigram-multiplier,
//      personalized-clamp-multiplier).
//
// Trafikk-split: en visitor er "in eksperiment" hvis hash(visitor +
// expId + ":bucket") % 100 < trafficSplit. Visitors som er ute,
// får ingen ab_variant-tag (rent control, men ikke registrert som
// del av eksperimentet — gir oss et rent baseline-segment).
import { db } from "../db";
import { sql, and, eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { searchAbExperiments, type SearchAbExperiment } from "@shared/schema/admin-modules";
import { logger } from "../logger";

const TAG = "SearchAbExperiments";
const CACHE_TTL_MS = 30_000;

let ensurePromise: Promise<void> | null = null;

export async function ensureSearchAbExperimentsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS search_ab_experiments (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          name TEXT NOT NULL,
          description TEXT,
          variants JSONB NOT NULL,
          traffic_split INTEGER NOT NULL DEFAULT 100,
          status TEXT NOT NULL DEFAULT 'draft',
          starts_at TIMESTAMP,
          ends_at TIMESTAMP,
          created_by VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_ab_experiments_front_idx ON search_ab_experiments (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_ab_experiments_status_idx ON search_ab_experiments (status)`);
      // Task #2074 — auto-stopp ved klar vinner. Idempotente ALTER-er
      // for eksisterende deployments.
      await db.execute(sql`ALTER TABLE search_ab_experiments ADD COLUMN IF NOT EXISTS auto_stop_on_winner BOOLEAN NOT NULL DEFAULT FALSE`);
      await db.execute(sql`ALTER TABLE search_ab_experiments ADD COLUMN IF NOT EXISTS auto_stop_winner_key TEXT`);
      await db.execute(sql`ALTER TABLE search_ab_experiments ADD COLUMN IF NOT EXISTS auto_stop_decided_at TIMESTAMP`);
      // Task #2173 — auto-rollout av vinner-variantens weights som ny baseline.
      await db.execute(sql`ALTER TABLE search_ab_experiments ADD COLUMN IF NOT EXISTS auto_rollout_winner BOOLEAN NOT NULL DEFAULT FALSE`);
      await db.execute(sql`ALTER TABLE search_ab_experiments ADD COLUMN IF NOT EXISTS auto_rollout_applied_at TIMESTAMP`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS search_bot_flags (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          visitor_hash TEXT NOT NULL,
          unique_query_count INTEGER NOT NULL,
          window_started_at TIMESTAMP NOT NULL,
          reason TEXT NOT NULL DEFAULT 'query_burst',
          first_flagged_at TIMESTAMP DEFAULT NOW() NOT NULL,
          last_seen_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS search_bot_flags_visitor_unq ON search_bot_flags (visitor_hash, COALESCE(front_id,''))`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_bot_flags_front_idx ON search_bot_flags (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_bot_flags_last_seen_idx ON search_bot_flags (last_seen_at)`);
      logger.info(TAG, "search_ab_experiments + search_bot_flags ensured");
    } catch (err) {
      logger.error(TAG, "ensure failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}

interface ActiveCacheEntry {
  experiments: SearchAbExperiment[];
  expiresAt: number;
}
const activeCache = new Map<string, ActiveCacheEntry>();

export function _resetSearchAbCacheForTests(): void {
  activeCache.clear();
}

/**
 * Hent aktive eksperimenter for en front. Cachet i 30 s.
 * `frontId === null` => globale eksperimenter (ikke per-front).
 */
export async function getActiveSearchAbExperiments(frontId: string | null): Promise<SearchAbExperiment[]> {
  const key = frontId ?? "__global__";
  const now = Date.now();
  const hit = activeCache.get(key);
  if (hit && hit.expiresAt > now) return hit.experiments;
  await ensureSearchAbExperimentsTable();
  try {
    const rows = await db.select().from(searchAbExperiments).where(
      and(
        eq(searchAbExperiments.status, "active"),
        frontId ? eq(searchAbExperiments.frontId, frontId) : sql`front_id IS NULL`,
      ),
    );
    const inWindow = rows.filter((r) => {
      const s = r.startsAt ? new Date(r.startsAt).getTime() : 0;
      const e = r.endsAt ? new Date(r.endsAt).getTime() : Infinity;
      return s <= now && now < e;
    });
    activeCache.set(key, { experiments: inWindow, expiresAt: now + CACHE_TTL_MS });
    return inWindow;
  } catch (err) {
    logger.warn(TAG, "getActiveSearchAbExperiments feilet", { err: String(err) });
    return [];
  }
}

export interface AbAssignment {
  experimentId: string;
  variantKey: string;
  variantLabel: string;
  weights: { fts: number; trigram: number; personalized: number };
  /** Som lagres i `search_analytics_events.ab_variant`. */
  tag: string;
}

/**
 * Tildel variant for en gitt visitor i et eksperiment. Returnerer null
 * hvis visitor faller utenfor `trafficSplit`-vinduet (= ikke med i
 * eksperimentet) eller eksperimentet ikke har gyldige varianter.
 */
export function assignAbVariant(
  exp: SearchAbExperiment,
  visitorHash: string,
): AbAssignment | null {
  if (!exp.variants || exp.variants.length === 0) return null;
  const split = Math.max(0, Math.min(100, exp.trafficSplit ?? 100));
  if (split === 0) return null;
  // Trafikk-bucket først — hash(visitor + expId + ":bucket") % 100.
  const bucketHash = createHash("sha1")
    .update(`${visitorHash}|${exp.id}|bucket`)
    .digest();
  const bucket = bucketHash.readUInt32BE(0) % 100;
  if (bucket >= split) return null;
  // Variant-tildeling — jevnt fordelt over `variants`.
  const variantHash = createHash("sha1")
    .update(`${visitorHash}|${exp.id}|variant`)
    .digest();
  const idx = variantHash.readUInt32BE(0) % exp.variants.length;
  const v = exp.variants[idx];
  return {
    experimentId: exp.id,
    variantKey: v.key,
    variantLabel: v.label,
    weights: {
      fts: v.weights?.fts ?? 1,
      trigram: v.weights?.trigram ?? 1,
      personalized: v.weights?.personalized ?? 1,
    },
    tag: `${exp.id}::${v.key}`,
  };
}

/**
 * Bekvemmelighets-funksjon: hent aktivt eksperiment for front + tildel
 * variant. Returnerer første aktive eksperiment (for nå støtter vi kun
 * ett aktivt eksperiment om gangen — admin-UI håndhever dette).
 */
export async function resolveAbAssignment(
  frontId: string | null,
  visitorHash: string,
): Promise<AbAssignment | null> {
  if (!visitorHash) return null;
  const exps = await getActiveSearchAbExperiments(frontId);
  for (const exp of exps) {
    const a = assignAbVariant(exp, visitorHash);
    if (a) return a;
  }
  return null;
}

export function invalidateAbCache(): void {
  activeCache.clear();
}
