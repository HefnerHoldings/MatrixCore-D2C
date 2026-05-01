// Task #487 — Per-front feature toggling.
// Task #537 — Per-front "disabled message" overstyring.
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
//
// Task #537: hver rad kan også ha en valgfri `disabledMessage` som
// /capabilities-endepunktet eksponerer slik at fronten kan vise butikk-
// spesifikk tekst i stedet for default-banneret.

import { db } from "../db";
import { eq, and, sql } from "drizzle-orm";
import {
  frontFeatureFlags,
  STOREFRONT_FEATURE_CATALOG,
  STOREFRONT_FEATURE_KEYS,
  type FrontFeatureFlag,
  type StorefrontFeatureKey,
} from "@shared/schema";
import { logger } from "../logger";

const TTL_MS = 30_000;
interface FlagEntry {
  isEnabled: boolean;
  disabledMessage: string | null;
}
interface CacheEntry {
  flags: Map<string, FlagEntry>;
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

// Task #537 — Sørg for at `disabled_message`-kolonnen finnes på eldre
// installasjoner som har tabellen, men er på et schema fra før Task #537.
// Idempotent (ADD COLUMN IF NOT EXISTS). Trygg å kalle ved oppstart.
let ensurePromise: Promise<void> | null = null;
export function ensureFrontFeatureDisabledMessageColumn(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(
        sql`ALTER TABLE front_feature_flags ADD COLUMN IF NOT EXISTS disabled_message TEXT`,
      );
    } catch (err) {
      // Hvis tabellen ikke finnes ennå (frisk db før første push), bare logg
      // og la db:push opprette den. Vi skal ikke kræsje oppstart.
      logger.warn("FrontFeatures", "ensureDisabledMessageColumn skipped", {
        error: String(err),
      });
      ensurePromise = null;
    }
  })();
  return ensurePromise;
}

async function loadFrontFlags(frontId: string): Promise<Map<string, FlagEntry>> {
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
  const map = new Map<string, FlagEntry>();
  for (const r of rows) {
    map.set(r.featureKey, {
      isEnabled: Boolean(r.isEnabled),
      disabledMessage: r.disabledMessage ?? null,
    });
  }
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
  const row = map.get(key);
  if (row) return row.isEnabled;
  return DEFAULTS.get(key) ?? false;
}

/**
 * Task #537 — Returner alle butikk-spesifikke "disabled"-meldinger for en
 * front. Inkluderer kun nøkler som faktisk har en ikke-tom melding satt;
 * kall-stedet (capabilities-endepunktet) kan trygt spread-e dette inn i
 * et `Record<string, string>`.
 */
export async function getFrontDisabledMessages(
  frontId: string,
): Promise<Record<string, string>> {
  const map = await loadFrontFlags(frontId);
  const out: Record<string, string> = {};
  for (const [key, row] of map.entries()) {
    if (row.disabledMessage && row.disabledMessage.trim().length > 0) {
      out[key] = row.disabledMessage;
    }
  }
  return out;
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
  // Task #537 — butikk-spesifikk tekst som vises i fronten når featuren
  // er av. Null betyr "bruk default-banner".
  disabledMessage: string | null;
}

export async function listFrontFeatures(frontId: string): Promise<ResolvedFeatureRow[]> {
  const map = await loadFrontFlags(frontId);
  return STOREFRONT_FEATURE_CATALOG.map((meta) => {
    const row = map.get(meta.key);
    const hasOverride = !!row;
    return {
      key: meta.key,
      label: meta.label,
      description: meta.description,
      isEnabled: hasOverride ? row!.isEnabled : meta.defaultEnabled,
      source: hasOverride ? "override" : "default",
      defaultEnabled: meta.defaultEnabled,
      disabledMessage: row?.disabledMessage ?? null,
    };
  });
}

/**
 * Set/clear én feature for en front. `isEnabled === null` fjerner overriden
 * og lar default ta over. `disabledMessage` er valgfri; sett null/undefined
 * for å la default-tekst stå, sett tom streng for å nullstille.
 */
export async function setFrontFeature(
  frontId: string,
  key: StorefrontFeatureKey,
  isEnabled: boolean | null,
  updatedBy: string | null,
  disabledMessage?: string | null,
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
    const normalizedMessage = normalizeDisabledMessage(disabledMessage);
    await db
      .insert(frontFeatureFlags)
      .values({
        frontId,
        featureKey: key,
        isEnabled,
        disabledMessage: normalizedMessage,
        updatedBy: updatedBy ?? null,
      })
      .onConflictDoUpdate({
        target: [frontFeatureFlags.frontId, frontFeatureFlags.featureKey],
        set: {
          isEnabled,
          disabledMessage: normalizedMessage,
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
export interface BulkFeatureUpdate {
  key: StorefrontFeatureKey;
  isEnabled: boolean | null;
  disabledMessage?: string | null;
}

export async function setFrontFeaturesBulk(
  frontId: string,
  updates: Array<BulkFeatureUpdate>,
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
        const normalizedMessage = normalizeDisabledMessage(u.disabledMessage);
        await tx
          .insert(frontFeatureFlags)
          .values({
            frontId,
            featureKey: u.key,
            isEnabled: u.isEnabled,
            disabledMessage: normalizedMessage,
            updatedBy: updatedBy ?? null,
          })
          .onConflictDoUpdate({
            target: [frontFeatureFlags.frontId, frontFeatureFlags.featureKey],
            set: {
              isEnabled: u.isEnabled,
              disabledMessage: normalizedMessage,
              updatedBy: updatedBy ?? null,
              updatedAt: new Date(),
            },
          });
      }
    }
  });
  invalidateFrontFeatureCache(frontId);
}

function normalizeDisabledMessage(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  // Hold meldingen kort nok til å passe i en banner — admin kan skrive
  // lenger, men vi kapper for å beskytte fronten.
  return trimmed.slice(0, 500);
}

/**
 * Returnerer hele katalogen så admin-UI kan vise label + description selv
 * uten å duplisere konstanter.
 */
export function getStorefrontFeatureCatalog() {
  return STOREFRONT_FEATURE_CATALOG;
}
