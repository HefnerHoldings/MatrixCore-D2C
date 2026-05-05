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
import { eq, and, asc, desc, sql } from "drizzle-orm";
import {
  frontFeatureFlags,
  frontFeatureFlagEvents,
  STOREFRONT_FEATURE_CATALOG,
  STOREFRONT_FEATURE_KEYS,
  type FrontFeatureFlag,
  type FrontFeatureEventValue,
  type StorefrontFeatureKey,
  type StorefrontFeatureSeverity,
} from "@shared/schema";
import { users } from "@shared/schema";
import { logger } from "../logger";

const TTL_MS = 30_000;
interface FlagEntry {
  isEnabled: boolean;
  disabledMessage: string | null;
  // Task #574 — butikk-spesifikk under-tekst på av-banneret. Null = bruk
  // default-fallback.
  disabledDescription: string | null;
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
//
// Task #708 — Sørger nå også for at `front_feature_flag_events`-tabellen
// finnes (audit-strøm for toggles). Begge er idempotente og trygge å
// kalle ved oppstart, så vi gjør dem i samme funksjon for å holde
// `server/routes.ts` ryddig.
let ensurePromise: Promise<void> | null = null;
export function ensureFrontFeatureDisabledMessageColumn(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(
        sql`ALTER TABLE front_feature_flags ADD COLUMN IF NOT EXISTS disabled_message TEXT`,
      );
      // Task #574 — butikk-spesifikk under-tekst i av-banneret.
      await db.execute(
        sql`ALTER TABLE front_feature_flags ADD COLUMN IF NOT EXISTS disabled_description TEXT`,
      );
    } catch (err) {
      // Hvis tabellen ikke finnes ennå (frisk db før første push), bare logg
      // og la db:push opprette den. Vi skal ikke kræsje oppstart.
      logger.warn("FrontFeatures", "ensureDisabledMessageColumn skipped", {
        error: String(err),
      });
    }
    // Task #708 — opprett audit-tabellen hvis den mangler. Holder samme
    // skjema som drizzle-definisjonen i shared/schema/fronts.ts.
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS front_feature_flag_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          feature_key TEXT NOT NULL,
          from_value TEXT NOT NULL,
          to_value TEXT NOT NULL,
          disabled_message TEXT,
          disabled_description TEXT,
          actor_id VARCHAR,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS front_feature_flag_events_front_idx
          ON front_feature_flag_events(front_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS front_feature_flag_events_front_key_idx
          ON front_feature_flag_events(front_id, feature_key)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS front_feature_flag_events_created_idx
          ON front_feature_flag_events(created_at)
      `);
      // Task #574 — under-tekst-snapshot for eldre audit-tabeller.
      await db.execute(
        sql`ALTER TABLE front_feature_flag_events ADD COLUMN IF NOT EXISTS disabled_description TEXT`,
      );
    } catch (err) {
      logger.warn("FrontFeatures", "ensureFrontFeatureFlagEventsTable skipped", {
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
      disabledDescription: r.disabledDescription ?? null,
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
 * Task #574 — Returner alle butikk-spesifikke under-tekster for en front.
 * Samme form som `getFrontDisabledMessages` men leser
 * `disabledDescription`-kolonnen. Brukes av /capabilities-endepunktet for å
 * eksponere feltet til mal-fronten.
 */
export async function getFrontDisabledDescriptions(
  frontId: string,
): Promise<Record<string, string>> {
  const map = await loadFrontFlags(frontId);
  const out: Record<string, string> = {};
  for (const [key, row] of map.entries()) {
    if (row.disabledDescription && row.disabledDescription.trim().length > 0) {
      out[key] = row.disabledDescription;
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
  // Task #574 — butikk-spesifikk under-tekst i av-banneret. Null betyr
  // "bruk default-fallback" ("Butikken har slått av denne funksjonen.").
  disabledDescription: string | null;
  // Task #723 — kritisk vs valgfri-merking, eksponeres til admin-UI så
  // utrullings-gap-kortet og FunksjonerPerFront-tabellen kan sortere og
  // filtrere på prioritet uten å duplisere katalog-data i klienten.
  severity: StorefrontFeatureSeverity;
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
      disabledDescription: row?.disabledDescription ?? null,
      severity: meta.severity,
    };
  });
}

/**
 * Set/clear én feature for en front. `isEnabled === null` fjerner overriden
 * og lar default ta over. `disabledMessage` er valgfri; sett null/undefined
 * for å la default-tekst stå, sett tom streng for å nullstille.
 *
 * Task #708 — skriver i tillegg én rad til `front_feature_flag_events` hvis
 * verdien faktisk endret seg, slik at admin kan se historikken.
 */
export async function setFrontFeature(
  frontId: string,
  key: StorefrontFeatureKey,
  isEnabled: boolean | null,
  updatedBy: string | null,
  disabledMessage?: string | null,
  disabledDescription?: string | null,
): Promise<void> {
  await setFrontFeaturesBulk(
    frontId,
    [{ key, isEnabled, disabledMessage, disabledDescription }],
    updatedBy,
  );
}

/**
 * Bulk-versjon for "Funksjoner per front"-skjermen. Skriver alle endringer
 * i én transaksjon og invaliderer cachen én gang etterpå.
 */
export interface BulkFeatureUpdate {
  key: StorefrontFeatureKey;
  isEnabled: boolean | null;
  disabledMessage?: string | null;
  // Task #574 — valgfri butikk-spesifikk under-tekst. Ikke-satt = uendret;
  // null/tom streng = nullstill overstyringen.
  disabledDescription?: string | null;
}

export async function setFrontFeaturesBulk(
  frontId: string,
  updates: Array<BulkFeatureUpdate>,
  updatedBy: string | null,
): Promise<void> {
  // Task #708 — les eksisterende rader FØR vi skriver, slik at vi kan
  // beregne fromValue per nøkkel og bare skrive event-rader for ekte
  // endringer (idempotente PATCH-er fra UI gir da ingen «støy» i loggen).
  const before = await loadFrontFlags(frontId);

  await db.transaction(async (tx) => {
    for (const u of updates) {
      if (!STOREFRONT_FEATURE_KEYS.includes(u.key)) continue;
      const prev = before.get(u.key);
      const fromValue: FrontFeatureEventValue = prev
        ? prev.isEnabled
          ? "on"
          : "off"
        : "default";
      const toValue: FrontFeatureEventValue =
        u.isEnabled === null ? "default" : u.isEnabled ? "on" : "off";
      const normalizedMessage =
        u.isEnabled === null ? null : normalizeDisabledMessage(u.disabledMessage);
      const prevMessage = prev?.disabledMessage ?? null;
      const messageChanged = (prevMessage ?? null) !== (normalizedMessage ?? null);
      // Task #574 — håndter under-teksten symmetrisk med hovedteksten.
      const normalizedDescription =
        u.isEnabled === null ? null : normalizeDisabledMessage(u.disabledDescription);
      const prevDescription = prev?.disabledDescription ?? null;
      const descriptionChanged =
        (prevDescription ?? null) !== (normalizedDescription ?? null);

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
            disabledMessage: normalizedMessage,
            disabledDescription: normalizedDescription,
            updatedBy: updatedBy ?? null,
          })
          .onConflictDoUpdate({
            target: [frontFeatureFlags.frontId, frontFeatureFlags.featureKey],
            set: {
              isEnabled: u.isEnabled,
              disabledMessage: normalizedMessage,
              disabledDescription: normalizedDescription,
              updatedBy: updatedBy ?? null,
              updatedAt: new Date(),
            },
          });
      }

      // Skriv kun et event når noe faktisk endret seg — enten
      // tristate-verdien, hovedteksten eller (Task #574) under-teksten.
      if (fromValue !== toValue || messageChanged || descriptionChanged) {
        await tx.insert(frontFeatureFlagEvents).values({
          frontId,
          featureKey: u.key,
          fromValue,
          toValue,
          disabledMessage: normalizedMessage,
          disabledDescription: normalizedDescription,
          actorId: updatedBy ?? null,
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

/**
 * Task #708 — Resolved audit-event for visning i Aktiver-veiviseren.
 * `actorLabel` er enten brukerens displayName/username eller "System" når
 * actorId er null. UI-en bruker den som-er fra backend slik at den ikke
 * trenger en parallell users-spørring.
 */
export interface FrontFeatureEvent {
  id: string;
  featureKey: string;
  featureLabel: string;
  fromValue: FrontFeatureEventValue;
  toValue: FrontFeatureEventValue;
  disabledMessage: string | null;
  // Task #574 — under-tekst-snapshot, samme rolle som disabledMessage.
  disabledDescription: string | null;
  actorId: string | null;
  actorLabel: string;
  createdAt: string;
}

const FEATURE_LABEL_MAP: ReadonlyMap<string, string> = new Map(
  STOREFRONT_FEATURE_CATALOG.map((m) => [m.key, m.label]),
);

/**
 * Hent de siste `limit` toggle-eventene for en front. Resultatet er
 * sortert nyeste-først og inkluderer en menneskelesbar `actorLabel` som
 * UI-laget kan vise direkte. Trygg å kalle selv om audit-tabellen ikke
 * eksisterer — vi feiler stille og returnerer en tom liste så
 * Aktiver-veiviseren ikke krasjer på eldre installasjoner.
 */
export async function listFrontFeatureEvents(
  frontId: string,
  limit = 5,
): Promise<FrontFeatureEvent[]> {
  const safeLimit = Math.max(1, Math.min(limit, 100));
  let rows: Array<{
    id: string;
    featureKey: string;
    fromValue: string;
    toValue: string;
    disabledMessage: string | null;
    disabledDescription: string | null;
    actorId: string | null;
    createdAt: Date;
    actorUsername: string | null;
    actorDisplayName: string | null;
  }> = [];
  try {
    rows = await db
      .select({
        id: frontFeatureFlagEvents.id,
        featureKey: frontFeatureFlagEvents.featureKey,
        fromValue: frontFeatureFlagEvents.fromValue,
        toValue: frontFeatureFlagEvents.toValue,
        disabledMessage: frontFeatureFlagEvents.disabledMessage,
        disabledDescription: frontFeatureFlagEvents.disabledDescription,
        actorId: frontFeatureFlagEvents.actorId,
        createdAt: frontFeatureFlagEvents.createdAt,
        actorUsername: users.username,
        actorDisplayName: users.displayName,
      })
      .from(frontFeatureFlagEvents)
      .leftJoin(users, eq(users.id, frontFeatureFlagEvents.actorId))
      .where(eq(frontFeatureFlagEvents.frontId, frontId))
      .orderBy(desc(frontFeatureFlagEvents.createdAt))
      .limit(safeLimit);
  } catch (err) {
    logger.warn("FrontFeatures", "listFrontFeatureEvents feilet", {
      error: String(err),
      frontId,
    });
    return [];
  }
  return rows.map((r) => ({
    id: r.id,
    featureKey: r.featureKey,
    featureLabel: FEATURE_LABEL_MAP.get(r.featureKey) ?? r.featureKey,
    fromValue: r.fromValue as FrontFeatureEventValue,
    toValue: r.toValue as FrontFeatureEventValue,
    disabledMessage: r.disabledMessage ?? null,
    disabledDescription: r.disabledDescription ?? null,
    actorId: r.actorId ?? null,
    actorLabel: r.actorId
      ? (r.actorDisplayName ?? r.actorUsername ?? "Ukjent bruker")
      : "System",
    createdAt: (r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt)).toISOString(),
  }));
}

/**
 * Task #720 — Stream hele toggle-historikken for en front i kronologisk
 * rekkefølge (eldste først). Brukes av CSV-eksport-endepunktet for revisjon
 * og GDPR-utlevering. Itererer i sider med `pageSize` rader for ikke å
 * laste hele tabellen i minnet på en gang. Hver yield er allerede normalisert
 * til samme form som `listFrontFeatureEvents` slik at CSV-laget bare trenger
 * å mappe felter til kolonner.
 */
export async function* streamAllFrontFeatureEvents(
  frontId: string,
  pageSize = 500,
): AsyncGenerator<FrontFeatureEvent> {
  let offset = 0;
  for (;;) {
    let rows: Array<{
      id: string;
      featureKey: string;
      fromValue: string;
      toValue: string;
      disabledMessage: string | null;
      disabledDescription: string | null;
      actorId: string | null;
      createdAt: Date;
      actorUsername: string | null;
      actorDisplayName: string | null;
    }> = [];
    try {
      rows = await db
        .select({
          id: frontFeatureFlagEvents.id,
          featureKey: frontFeatureFlagEvents.featureKey,
          fromValue: frontFeatureFlagEvents.fromValue,
          toValue: frontFeatureFlagEvents.toValue,
          disabledMessage: frontFeatureFlagEvents.disabledMessage,
          disabledDescription: frontFeatureFlagEvents.disabledDescription,
          actorId: frontFeatureFlagEvents.actorId,
          createdAt: frontFeatureFlagEvents.createdAt,
          actorUsername: users.username,
          actorDisplayName: users.displayName,
        })
        .from(frontFeatureFlagEvents)
        .leftJoin(users, eq(users.id, frontFeatureFlagEvents.actorId))
        .where(eq(frontFeatureFlagEvents.frontId, frontId))
        .orderBy(asc(frontFeatureFlagEvents.createdAt), asc(frontFeatureFlagEvents.id))
        .limit(pageSize)
        .offset(offset);
    } catch (err) {
      logger.warn("FrontFeatures", "streamAllFrontFeatureEvents feilet", {
        error: String(err),
        frontId,
      });
      return;
    }
    if (rows.length === 0) return;
    for (const r of rows) {
      yield {
        id: r.id,
        featureKey: r.featureKey,
        featureLabel: FEATURE_LABEL_MAP.get(r.featureKey) ?? r.featureKey,
        fromValue: r.fromValue as FrontFeatureEventValue,
        toValue: r.toValue as FrontFeatureEventValue,
        disabledMessage: r.disabledMessage ?? null,
        disabledDescription: r.disabledDescription ?? null,
        actorId: r.actorId ?? null,
        actorLabel: r.actorId
          ? (r.actorDisplayName ?? r.actorUsername ?? "Ukjent bruker")
          : "System",
        createdAt: (r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt)).toISOString(),
      };
    }
    if (rows.length < pageSize) return;
    offset += rows.length;
  }
}
