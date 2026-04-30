// Task #487 — Per-front feature toggling.
//
// Tjeneste-laget for `front_feature_flags`-tabellen. Gir et enkelt API for
// å sjekke om en feature er på for en gitt front, samt CRUD-funksjoner som
// admin-UI ("Funksjoner per front") bruker. Resultatet caches kort
// (in-memory) for å holde hot-paten i `/api/storefront/v1/*`-middlewaren
// rask.
//
// Logikken er:
//   1. Hvis det finnes en eksplisitt rad for (frontId, featureKey) → bruk den.
//   2. Ellers → bruk `defaultEnabled` fra STOREFRONT_FEATURE_CATALOG.
//
// Når et flagg er av, returnerer kontrakt-API-et 404 med `feature_disabled`,
// IKKE 500. Det er kontrakt-bevisst feilhåndtering — fronten vet at den
// ikke skal vise UI for funksjonen i stedet for å "krasje".

import { db } from "../db";
import { eq, and } from "drizzle-orm";
import {
  frontFeatureFlags,
  STOREFRONT_FEATURE_CATALOG,
  STOREFRONT_FEATURE_KEYS,
  type FrontFeatureFlag,
  type StorefrontFeatureKey,
} from "@shared/schema";
import { logger } from "../logger";

const TTL_MS = 30_000;
interface CacheEntry {
  flags: Map<string, boolean>;
  expiresAt: number;
}
const cache = new Map<string, CacheEntry>();

const DEFAULTS: ReadonlyMap<StorefrontFeatureKey, boolean> = new Map(
  STOREFRONT_FEATURE_CATALOG.map((m) => [m.key, m.defaultEnabled]),
);

export function invalidateFrontFeatureCache(frontId?: string): void {
  if (frontId) cache.delete(frontId);
  else cache.clear();
}

async function loadFrontFlags(frontId: string): Promise<Map<string, boolean>> {
  const cached = cache.get(frontId);
  if (cached && cached.expiresAt > Date.now()) return cached.flags;
  let rows: FrontFeatureFlag[] = [];
  try {
    rows = await db
      .select()
      .from(frontFeatureFlags)
      .where(eq(frontFeatureFlags.frontId, frontId));
  } catch (err) {
    // Hvis tabellen mangler (før migrasjon), behandler vi alle som default-på
    // for å ikke ta ned eksisterende fronter.
    logger.warn("FrontFeatures", "load feilet, faller tilbake til default", {
      error: String(err),
      frontId,
    });
  }
  const map = new Map<string, boolean>();
  for (const r of rows) map.set(r.featureKey, Boolean(r.isEnabled));
  cache.set(frontId, { flags: map, expiresAt: Date.now() + TTL_MS });
  return map;
}

/**
 * Hovedinngangen brukt av middleware. Returnerer true hvis featuren er på
 * for fronten (eller default-på når ingen rad finnes).
 */
export async function isFrontFeatureEnabled(
  frontId: string,
  key: StorefrontFeatureKey,
): Promise<boolean> {
  const map = await loadFrontFlags(frontId);
  if (map.has(key)) return map.get(key)!;
  return DEFAULTS.get(key) ?? false;
}

/**
 * Hent en effektiv liste over alle features for en front, med kilde
 * (`override` eller `default`). Brukt av admin-UI.
 */
export interface ResolvedFeatureRow {
  key: StorefrontFeatureKey;
  label: string;
  description: string;
  isEnabled: boolean;
  source: "override" | "default";
  defaultEnabled: boolean;
}

export async function listFrontFeatures(frontId: string): Promise<ResolvedFeatureRow[]> {
  const map = await loadFrontFlags(frontId);
  return STOREFRONT_FEATURE_CATALOG.map((meta) => {
    const hasOverride = map.has(meta.key);
    return {
      key: meta.key,
      label: meta.label,
      description: meta.description,
      isEnabled: hasOverride ? map.get(meta.key)! : meta.defaultEnabled,
      source: hasOverride ? "override" : "default",
      defaultEnabled: meta.defaultEnabled,
    };
  });
}

/**
 * Set/clear én feature for en front. `isEnabled === null` fjerner overriden
 * og lar default ta over.
 */
export async function setFrontFeature(
  frontId: string,
  key: StorefrontFeatureKey,
  isEnabled: boolean | null,
  updatedBy: string | null,
): Promise<void> {
  if (!STOREFRONT_FEATURE_KEYS.includes(key)) {
    throw new Error(`Ukjent feature key: ${key}`);
  }
  if (isEnabled === null) {
    await db
      .delete(frontFeatureFlags)
      .where(
        and(
          eq(frontFeatureFlags.frontId, frontId),
          eq(frontFeatureFlags.featureKey, key),
        ),
      );
  } else {
    await db
      .insert(frontFeatureFlags)
      .values({
        frontId,
        featureKey: key,
        isEnabled,
        updatedBy: updatedBy ?? null,
      })
      .onConflictDoUpdate({
        target: [frontFeatureFlags.frontId, frontFeatureFlags.featureKey],
        set: {
          isEnabled,
          updatedBy: updatedBy ?? null,
          updatedAt: new Date(),
        },
      });
  }
  invalidateFrontFeatureCache(frontId);
}

/**
 * Bulk-versjon for "Funksjoner per front"-skjermen. Skriver alle endringer
 * i én transaksjon og invaliderer cachen én gang etterpå.
 */
export async function setFrontFeaturesBulk(
  frontId: string,
  updates: Array<{ key: StorefrontFeatureKey; isEnabled: boolean | null }>,
  updatedBy: string | null,
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const u of updates) {
      if (!STOREFRONT_FEATURE_KEYS.includes(u.key)) continue;
      if (u.isEnabled === null) {
        await tx
          .delete(frontFeatureFlags)
          .where(
            and(
              eq(frontFeatureFlags.frontId, frontId),
              eq(frontFeatureFlags.featureKey, u.key),
            ),
          );
      } else {
        await tx
          .insert(frontFeatureFlags)
          .values({
            frontId,
            featureKey: u.key,
            isEnabled: u.isEnabled,
            updatedBy: updatedBy ?? null,
          })
          .onConflictDoUpdate({
            target: [frontFeatureFlags.frontId, frontFeatureFlags.featureKey],
            set: {
              isEnabled: u.isEnabled,
              updatedBy: updatedBy ?? null,
              updatedAt: new Date(),
            },
          });
      }
    }
  });
  invalidateFrontFeatureCache(frontId);
}

/**
 * Returnerer hele katalogen så admin-UI kan vise label + description selv
 * uten å duplisere konstanter.
 */
export function getStorefrontFeatureCatalog() {
  return STOREFRONT_FEATURE_CATALOG;
}
