// Task #2301 — Per-front capability-mix.
//
// Eier `front_capabilities`-tabellen og oversetter mellom database-rader
// og presets. Caches kort (in-memory) for å holde storefront-middleware
// rask.

import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
  frontCapabilities,
  FRONT_CAPABILITY_CATALOG,
  FRONT_CAPABILITY_KEYS,
  FRONT_CAPABILITY_PRESET_CATALOG,
  type FrontCapability,
  type FrontCapabilityKey,
  type FrontCapabilityPreset,
} from "@shared/schema";
import { logger } from "../logger";

const TTL_MS = 30_000;

interface CacheEntry {
  rows: FrontCapability[];
  expiresAt: number;
}
const cache = new Map<string, CacheEntry>();

export function invalidateFrontCapabilityCache(frontId?: string): void {
  if (frontId) cache.delete(frontId);
  else cache.clear();
}

let ensurePromise: Promise<void> | null = null;
export function ensureFrontCapabilitiesTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS front_capabilities (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          capability_key TEXT NOT NULL,
          config JSONB DEFAULT '{}'::jsonb,
          applied_preset TEXT,
          updated_by VARCHAR,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS front_capabilities_front_key_uq
        ON front_capabilities (front_id, capability_key)
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS front_capabilities_front_idx ON front_capabilities (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS front_capabilities_key_idx ON front_capabilities (capability_key)`);
    } catch (err) {
      logger.error("FrontCapabilities", "ensureFrontCapabilitiesTable failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
  return ensurePromise;
}

export interface ResolvedFrontCapability {
  key: FrontCapabilityKey;
  label: string;
  description: string;
  isEnabled: boolean;
  config: Record<string, unknown>;
}

export async function listFrontCapabilities(frontId: string): Promise<ResolvedFrontCapability[]> {
  const cached = cache.get(frontId);
  if (cached && cached.expiresAt > Date.now()) {
    return mergeWithCatalog(cached.rows);
  }
  const rows = await db
    .select()
    .from(frontCapabilities)
    .where(eq(frontCapabilities.frontId, frontId));
  cache.set(frontId, { rows, expiresAt: Date.now() + TTL_MS });
  return mergeWithCatalog(rows);
}

function mergeWithCatalog(rows: FrontCapability[]): ResolvedFrontCapability[] {
  const byKey = new Map<string, FrontCapability>();
  for (const r of rows) byKey.set(r.capabilityKey, r);
  return FRONT_CAPABILITY_CATALOG.map((meta) => {
    const row = byKey.get(meta.key);
    return {
      key: meta.key,
      label: meta.label,
      description: meta.description,
      isEnabled: !!row,
      config: (row?.config as Record<string, unknown> | null) ?? {},
    };
  });
}

export async function isFrontCapabilityEnabled(
  frontId: string,
  key: FrontCapabilityKey,
): Promise<boolean> {
  const rows = await listFrontCapabilities(frontId);
  return rows.find((r) => r.key === key)?.isEnabled ?? false;
}

export async function getFrontCapabilityConfig(
  frontId: string,
  key: FrontCapabilityKey,
): Promise<Record<string, unknown>> {
  const rows = await listFrontCapabilities(frontId);
  return rows.find((r) => r.key === key)?.config ?? {};
}

export interface CapabilityUpdate {
  key: FrontCapabilityKey;
  isEnabled: boolean;
  config?: Record<string, unknown>;
}

export async function setFrontCapabilitiesBulk(
  frontId: string,
  updates: ReadonlyArray<CapabilityUpdate>,
  updatedBy: string | null,
  appliedPreset: FrontCapabilityPreset | null = null,
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const u of updates) {
      if (!u.isEnabled) {
        await tx.delete(frontCapabilities).where(and(
          eq(frontCapabilities.frontId, frontId),
          eq(frontCapabilities.capabilityKey, u.key),
        ));
        continue;
      }
      const existing = await tx
        .select()
        .from(frontCapabilities)
        .where(and(
          eq(frontCapabilities.frontId, frontId),
          eq(frontCapabilities.capabilityKey, u.key),
        ))
        .limit(1);
      const config = u.config ?? (existing[0]?.config as Record<string, unknown> | null) ?? {};
      if (existing[0]) {
        await tx
          .update(frontCapabilities)
          .set({
            config,
            appliedPreset,
            updatedBy,
            updatedAt: new Date(),
          })
          .where(eq(frontCapabilities.id, existing[0].id));
      } else {
        await tx.insert(frontCapabilities).values({
          frontId,
          capabilityKey: u.key,
          config,
          appliedPreset,
          updatedBy,
        });
      }
    }
  });
  invalidateFrontCapabilityCache(frontId);
}

export async function applyPresetToFront(
  frontId: string,
  preset: FrontCapabilityPreset,
  updatedBy: string | null,
): Promise<void> {
  const meta = FRONT_CAPABILITY_PRESET_CATALOG.find((p) => p.key === preset);
  if (!meta) throw new Error(`Unknown preset: ${preset}`);
  const enabled = new Set<FrontCapabilityKey>(meta.capabilities);
  const updates: CapabilityUpdate[] = FRONT_CAPABILITY_KEYS.map((k) => ({
    key: k,
    isEnabled: enabled.has(k),
  }));
  await setFrontCapabilitiesBulk(frontId, updates, updatedBy, preset);
}

// Backfill — kjøres ved oppstart hvis fronten ikke har noen capabilities
// satt. Vi tipper "webshop" for fronter som har checkout-feature, ellers
// "website".
export async function backfillFrontCapabilitiesIfMissing(
  frontId: string,
  hint: { hasCheckoutFeature: boolean },
): Promise<void> {
  const existing = await db
    .select({ id: frontCapabilities.id })
    .from(frontCapabilities)
    .where(eq(frontCapabilities.frontId, frontId))
    .limit(1);
  if (existing.length > 0) return;
  const preset: FrontCapabilityPreset = hint.hasCheckoutFeature ? "webshop" : "website";
  try {
    await applyPresetToFront(frontId, preset, null);
    logger.info("FrontCapabilities", "Backfilled capabilities for front", { frontId, preset });
  } catch (err) {
    logger.error("FrontCapabilities", "Backfill failed", {
      frontId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export function getFrontCapabilityCatalog() {
  return FRONT_CAPABILITY_CATALOG;
}

export function getFrontCapabilityPresetCatalog() {
  return FRONT_CAPABILITY_PRESET_CATALOG;
}
