// Task #783 — Funksjons-bryter 2.0 service.
//
// Enhetlig evaluator + CRUD for `feature_toggles`. Modes:
//   - on       → alltid true
//   - off      → alltid false
//   - rollout  → deterministisk hash(visitorId|userId|key) % 100 < percent
//   - test     → kun for test-bruker/test-customer-id
//
// Alle DB-kall feiler stille → vi faller tilbake på katalog-default slik
// at en ny installasjon (uten tabellen) ikke krasjer admin-shell-en.

import { createHash } from "node:crypto";
import { db } from "../db";
import { eq, and, desc, sql } from "drizzle-orm";
import {
  featureToggles,
  featureToggleEvents,
  type FeatureToggle,
  type FeatureToggleMode,
  type FeatureToggleScope,
} from "@shared/schema";
import {
  ADMIN_MODULE_CATALOG,
  type AdminModuleMeta,
} from "../../shared/feature-catalogs/admin-modules";
import {
  ADMIN_PAGE_CATALOG,
  type AdminPageMeta,
} from "../../shared/feature-catalogs/admin-pages";
import {
  FEATURE_PRESETS,
  getPresetById,
  type FeaturePreset,
} from "../../shared/feature-catalogs/presets";
import {
  STOREFRONT_FEATURE_CATALOG,
  type StorefrontFeatureMeta,
} from "../../shared/schema/fronts";
import { logger } from "../logger";
import { getSatisfiedSetupKeys } from "./setup-checks";

const TTL_MS = 30_000;
interface CacheEntry {
  rows: FeatureToggle[];
  expiresAt: number;
}
const cache = new Map<string, CacheEntry>();

function cacheKey(scope: FeatureToggleScope, targetId: string | null): string {
  return `${scope}::${targetId ?? "_"}`;
}

export function invalidateFeatureToggleCache(
  scope?: FeatureToggleScope,
  targetId?: string | null,
): void {
  if (!scope) {
    cache.clear();
    return;
  }
  cache.delete(cacheKey(scope, targetId ?? null));
}

let ensurePromise: Promise<void> | null = null;
/**
 * Task #783 — Backfill: kopier eksisterende `front_feature_flags`-rader
 * (legacy storefront-flagg, scope=front, key=feature_key) over i den nye
 * `feature_toggles`-tabellen som scope=front-rader. Idempotent: hopper over
 * rader som allerede finnes i `feature_toggles`. Kjøres én gang ved
 * server-oppstart, etter at `ensureFeatureTogglesTables` har gått.
 *
 * Vi bruker `INSERT … ON CONFLICT DO NOTHING` for å unngå å overskrive
 * admin-justerte rader. `enabled=false` → mode=`off`, `enabled=true` → `on`.
 */
export async function backfillFromLegacyFrontFlags(): Promise<{ migrated: number }> {
  try {
    // Bruker NOT EXISTS i stedet for ON CONFLICT siden den unike indexen
    // er på COALESCE(target_id, '') og dermed ikke matcher en enkel
    // konflikt-spesifikasjon (scope, target_id, key).
    const result = await db.execute(sql`
      INSERT INTO feature_toggles (
        scope, target_id, key, mode, rollout_percent,
        test_user_ids, test_customer_ids, requires_setup_keys,
        disabled_message, updated_at, updated_by
      )
      SELECT
        'front'::text,
        ff.front_id,
        ff.feature_key,
        CASE WHEN ff.enabled THEN 'on' ELSE 'off' END,
        100,
        ARRAY[]::text[],
        ARRAY[]::text[],
        ARRAY[]::text[],
        NULL,
        COALESCE(ff.updated_at, NOW()),
        ff.updated_by
      FROM front_feature_flags ff
      WHERE NOT EXISTS (
        SELECT 1 FROM feature_toggles ft
        WHERE ft.scope = 'front'
          AND ft.target_id = ff.front_id
          AND ft.key = ff.feature_key
      )
    `);
    const rows = (result as unknown as { rowCount?: number }).rowCount ?? 0;
    return { migrated: rows };
  } catch (err) {
    // Tabell finnes ikke ennå (fresh DB) eller andre feil — backfill er
    // best-effort, ikke fatal.
    return { migrated: 0 };
  }
}

export function ensureFeatureTogglesTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS feature_toggles (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          scope TEXT NOT NULL,
          target_id VARCHAR,
          key TEXT NOT NULL,
          mode TEXT NOT NULL DEFAULT 'off',
          rollout_percent INTEGER NOT NULL DEFAULT 0,
          target_segments TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          test_user_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          test_customer_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          requires_setup_keys TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          disabled_message TEXT,
          updated_by VARCHAR,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS feature_toggles_scope_target_key_uq
          ON feature_toggles(scope, COALESCE(target_id, ''), key)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS feature_toggles_scope_idx ON feature_toggles(scope)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS feature_toggles_key_idx ON feature_toggles(key)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS feature_toggle_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          scope TEXT NOT NULL,
          target_id VARCHAR,
          key TEXT NOT NULL,
          from_mode TEXT NOT NULL,
          to_mode TEXT NOT NULL,
          from_rollout_percent INTEGER,
          to_rollout_percent INTEGER,
          preset_id TEXT,
          actor_id VARCHAR,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS feature_toggle_events_scope_key_idx
          ON feature_toggle_events(scope, key)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS feature_toggle_events_target_idx
          ON feature_toggle_events(target_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS feature_toggle_events_created_idx
          ON feature_toggle_events(created_at)
      `);
    } catch (err) {
      logger.warn("FeatureToggles", "ensureTables skipped", { error: String(err) });
      ensurePromise = null;
    }
  })();
  return ensurePromise;
}

async function loadScopeRows(
  scope: FeatureToggleScope,
  targetId: string | null,
): Promise<FeatureToggle[]> {
  const ck = cacheKey(scope, targetId);
  const hit = cache.get(ck);
  if (hit && hit.expiresAt > Date.now()) return hit.rows;
  let rows: FeatureToggle[] = [];
  try {
    const where = targetId
      ? and(eq(featureToggles.scope, scope), eq(featureToggles.targetId, targetId))
      : and(eq(featureToggles.scope, scope), sql`${featureToggles.targetId} IS NULL`);
    rows = await db.select().from(featureToggles).where(where);
  } catch (err) {
    logger.warn("FeatureToggles", "load failed, returning empty", {
      error: String(err),
      scope,
      targetId,
    });
  }
  cache.set(ck, { rows, expiresAt: Date.now() + TTL_MS });
  return rows;
}

// =====================================================================
// Catalogs
// =====================================================================
export function getAdminModuleCatalog(): ReadonlyArray<AdminModuleMeta> {
  return ADMIN_MODULE_CATALOG;
}
export function getAdminPageCatalog(): ReadonlyArray<AdminPageMeta> {
  return ADMIN_PAGE_CATALOG;
}
export function getFeaturePresets(): ReadonlyArray<FeaturePreset> {
  return FEATURE_PRESETS;
}

function catalogRequiresSetupKeys(scope: FeatureToggleScope, key: string): ReadonlyArray<string> {
  if (scope === "admin_module") {
    return ADMIN_MODULE_CATALOG.find((m) => m.key === key)?.requiresSetupKeys ?? [];
  }
  if (scope === "admin_page") {
    return ADMIN_PAGE_CATALOG.find((m) => m.key === key)?.requiresSetupKeys ?? [];
  }
  return [];
}

function defaultModeForKey(scope: FeatureToggleScope, key: string): FeatureToggleMode {
  if (scope === "admin_module") {
    const m = ADMIN_MODULE_CATALOG.find((m) => m.key === key);
    return m?.defaultEnabled ? "on" : "off";
  }
  if (scope === "admin_page") {
    const m = ADMIN_PAGE_CATALOG.find((m) => m.key === key);
    return m?.defaultEnabled ? "on" : "off";
  }
  if (scope === "front") {
    const m: StorefrontFeatureMeta | undefined = STOREFRONT_FEATURE_CATALOG.find((m) => m.key === key);
    return m?.defaultEnabled ? "on" : "off";
  }
  return "off";
}

// =====================================================================
// Evaluator
// =====================================================================
export interface ToggleEvaluationContext {
  /** Stabil identifikator for besøkende (visitor_id eller user_id). */
  visitorId?: string | null;
  /** Innlogget admin/customer-id (for `mode=test`). */
  userId?: string | null;
  /** Innlogget customer-id (for `mode=test` mot test_customer_ids). */
  customerId?: string | null;
  /** Segmenter besøkende tilhører (mobile, subscriber, returning, ...). */
  segments?: ReadonlyArray<string>;
  /** Superadmin-bypass — alltid på, uavhengig av mode. */
  isSuperAdmin?: boolean;
}

export interface ToggleEvaluation {
  enabled: boolean;
  mode: FeatureToggleMode;
  source: "override" | "default";
  reason: string;
}

function deterministicHashPercent(seed: string): number {
  const h = createHash("sha1").update(seed).digest();
  // Bruk fire bytes som unsigned int → mod 100. Deterministisk per seed.
  const n = (h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3];
  return Math.abs(n >>> 0) % 100;
}

export function evaluateModeWithRow(
  row: Pick<
    FeatureToggle,
    "mode" | "rolloutPercent" | "testUserIds" | "testCustomerIds" | "targetSegments"
  > | null,
  defaultMode: FeatureToggleMode,
  key: string,
  ctx: ToggleEvaluationContext,
): ToggleEvaluation {
  if (ctx.isSuperAdmin) {
    return {
      enabled: true,
      mode: row?.mode as FeatureToggleMode ?? defaultMode,
      source: row ? "override" : "default",
      reason: "superadmin_bypass",
    };
  }
  const mode = (row?.mode as FeatureToggleMode | undefined) ?? defaultMode;
  const source: "override" | "default" = row ? "override" : "default";
  switch (mode) {
    case "on":
      return { enabled: true, mode, source, reason: "mode_on" };
    case "off":
      return { enabled: false, mode, source, reason: "mode_off" };
    case "test": {
      const uid = ctx.userId ?? "";
      const cid = ctx.customerId ?? "";
      const inUsers = !!uid && (row?.testUserIds ?? []).includes(uid);
      const inCustomers = !!cid && (row?.testCustomerIds ?? []).includes(cid);
      return {
        enabled: inUsers || inCustomers,
        mode,
        source,
        reason: inUsers || inCustomers ? "test_user_match" : "test_user_no_match",
      };
    }
    case "rollout": {
      // Hvis target_segments er satt og besøkende ikke matcher, av.
      const segs = row?.targetSegments ?? [];
      if (segs.length > 0) {
        const inSeg = (ctx.segments ?? []).some((s) => segs.includes(s));
        if (!inSeg) {
          return { enabled: false, mode, source, reason: "rollout_segment_miss" };
        }
      }
      const seed = `${key}::${ctx.visitorId ?? ctx.userId ?? "_anon_"}`;
      const bucket = deterministicHashPercent(seed);
      const pct = Math.max(0, Math.min(100, row?.rolloutPercent ?? 0));
      const enabled = bucket < pct;
      return {
        enabled,
        mode,
        source,
        reason: enabled ? "rollout_in_bucket" : "rollout_out_of_bucket",
      };
    }
    default:
      return { enabled: false, mode: "off", source, reason: "unknown_mode" };
  }
}

export async function evaluateToggle(
  scope: FeatureToggleScope,
  targetId: string | null,
  key: string,
  ctx: ToggleEvaluationContext = {},
): Promise<ToggleEvaluation> {
  const rows = await loadScopeRows(scope, targetId);
  const row = rows.find((r) => r.key === key) ?? null;
  return evaluateModeWithRow(row, defaultModeForKey(scope, key), key, ctx);
}

// =====================================================================
// CRUD / list / audit
// =====================================================================

export interface ResolvedToggle {
  scope: FeatureToggleScope;
  targetId: string | null;
  key: string;
  label: string;
  description: string;
  mode: FeatureToggleMode;
  defaultMode: FeatureToggleMode;
  rolloutPercent: number;
  targetSegments: string[];
  testUserIds: string[];
  testCustomerIds: string[];
  requiresSetupKeys: string[];
  disabledMessage: string | null;
  source: "override" | "default";
  updatedAt: string | null;
  updatedBy: string | null;
}

function metaForKey(scope: FeatureToggleScope, key: string): { label: string; description: string } {
  if (scope === "admin_module") {
    const m = ADMIN_MODULE_CATALOG.find((m) => m.key === key);
    return { label: m?.label ?? key, description: m?.description ?? "" };
  }
  if (scope === "admin_page") {
    const m = ADMIN_PAGE_CATALOG.find((m) => m.key === key);
    return { label: m?.label ?? key, description: m?.description ?? "" };
  }
  if (scope === "front") {
    const m = STOREFRONT_FEATURE_CATALOG.find((m) => m.key === key);
    return { label: m?.label ?? key, description: m?.description ?? "" };
  }
  return { label: key, description: "" };
}

export async function listToggles(
  scope: FeatureToggleScope,
  targetId: string | null,
): Promise<ResolvedToggle[]> {
  const rows = await loadScopeRows(scope, targetId);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const catalog =
    scope === "admin_module"
      ? ADMIN_MODULE_CATALOG.map((m) => m.key)
      : scope === "admin_page"
        ? ADMIN_PAGE_CATALOG.map((m) => m.key)
        : scope === "front"
          ? STOREFRONT_FEATURE_CATALOG.map((m) => m.key)
          : Array.from(byKey.keys());

  return catalog.map((key) => {
    const row = byKey.get(key) ?? null;
    const defaultMode = defaultModeForKey(scope, key);
    const meta = metaForKey(scope, key);
    return {
      scope,
      targetId,
      key,
      label: meta.label,
      description: meta.description,
      mode: (row?.mode as FeatureToggleMode | undefined) ?? defaultMode,
      defaultMode,
      rolloutPercent: row?.rolloutPercent ?? 0,
      targetSegments: row?.targetSegments ?? [],
      testUserIds: row?.testUserIds ?? [],
      testCustomerIds: row?.testCustomerIds ?? [],
      // Hvis ingen rad finnes ennå må vi fortsatt vise katalog-deklarerte
      // krav, slik at admin-UI-en kan rendre "krever oppsett"-merker
      // _før_ noen har trykket lagre på en override.
      requiresSetupKeys: row?.requiresSetupKeys ?? Array.from(catalogRequiresSetupKeys(scope, key)),
      disabledMessage: row?.disabledMessage ?? null,
      source: row ? "override" : "default",
      updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null,
      updatedBy: row?.updatedBy ?? null,
    };
  });
}

export interface ToggleUpdate {
  scope: FeatureToggleScope;
  targetId: string | null;
  key: string;
  mode: FeatureToggleMode;
  rolloutPercent?: number;
  targetSegments?: string[];
  testUserIds?: string[];
  testCustomerIds?: string[];
  requiresSetupKeys?: string[];
  disabledMessage?: string | null;
}

/** "Krever oppsett"-blokkering. UI-en har lov å fortelle backend hvilke
 * setup-nøkler som er fullført (via apply-payload), men vi blokkerer her
 * når mode!=off og det fortsatt finnes uoppfylte requires_setup_keys. */
export class RequiresSetupError extends Error {
  constructor(
    public readonly key: string,
    public readonly missing: string[],
  ) {
    super(`Featuren "${key}" krever oppsett (${missing.join(", ")}).`);
    this.name = "RequiresSetupError";
  }
}

export async function applyToggleUpdates(
  updates: ToggleUpdate[],
  actorId: string | null,
  options: { satisfiedSetupKeys?: string[]; presetId?: string | null } = {},
): Promise<void> {
  // Task #811 — Server-verifiserte setup-nøkler hentes ALLTID inn i tillegg
  // til (potensiell) klient-input. Slik kan en caller ikke "lyve på" en
  // bryter ved å sende inn falske `satisfiedSetupKeys`, og vi blokkerer
  // også når en caller bare glemmer å sende dem inn (defaults til {}).
  const verified = await getSatisfiedSetupKeys();
  const satisfied = new Set<string>([
    ...verified,
    ...(options.satisfiedSetupKeys ?? []).filter((k) => verified.has(k)),
  ]);
  // Pre-load eksisterende rader (per (scope, targetId)) for diff/audit.
  const groups = new Map<string, FeatureToggle[]>();
  for (const u of updates) {
    const ck = cacheKey(u.scope, u.targetId ?? null);
    if (!groups.has(ck)) {
      groups.set(ck, await loadScopeRows(u.scope, u.targetId ?? null));
    }
  }

  await db.transaction(async (tx) => {
    for (const u of updates) {
      const existingRows = groups.get(cacheKey(u.scope, u.targetId ?? null)) ?? [];
      const prev = existingRows.find((r) => r.key === u.key);
      // Krevd-oppsett-nøkler hentes fra (a) eksplisitt payload, (b) tidligere
      // rad, og (c) katalogens deklarerte krav — vi unionerer alle tre slik
      // at admin ikke kan "lyve på" en feature ved å droppe katalog-kravene.
      const reqKeys = Array.from(
        new Set([
          ...(u.requiresSetupKeys ?? []),
          ...(prev?.requiresSetupKeys ?? []),
          ...catalogRequiresSetupKeys(u.scope, u.key),
        ]),
      );
      if (u.mode !== "off" && reqKeys.length > 0) {
        const missing = reqKeys.filter((k) => !satisfied.has(k));
        if (missing.length > 0) {
          throw new RequiresSetupError(u.key, missing);
        }
      }
      const rolloutPercent = Math.max(0, Math.min(100, u.rolloutPercent ?? prev?.rolloutPercent ?? 0));
      const values = {
        scope: u.scope,
        targetId: u.targetId ?? null,
        key: u.key,
        mode: u.mode,
        rolloutPercent,
        targetSegments: u.targetSegments ?? prev?.targetSegments ?? [],
        testUserIds: u.testUserIds ?? prev?.testUserIds ?? [],
        testCustomerIds: u.testCustomerIds ?? prev?.testCustomerIds ?? [],
        requiresSetupKeys: reqKeys,
        disabledMessage: u.disabledMessage ?? prev?.disabledMessage ?? null,
        updatedBy: actorId ?? null,
      };

      if (prev) {
        await tx
          .update(featureToggles)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(featureToggles.id, prev.id));
      } else {
        await tx.insert(featureToggles).values(values);
      }

      const fromMode = (prev?.mode as FeatureToggleMode | undefined) ?? defaultModeForKey(u.scope, u.key);
      const fromPct = prev?.rolloutPercent ?? null;
      if (fromMode !== u.mode || fromPct !== rolloutPercent || options.presetId) {
        await tx.insert(featureToggleEvents).values({
          scope: u.scope,
          targetId: u.targetId ?? null,
          key: u.key,
          fromMode,
          toMode: u.mode,
          fromRolloutPercent: fromPct,
          toRolloutPercent: rolloutPercent,
          presetId: options.presetId ?? null,
          actorId: actorId ?? null,
        });
      }
    }
  });
  // Invalider alle berørte (scope, targetId)-bøtter.
  for (const u of updates) {
    invalidateFeatureToggleCache(u.scope, u.targetId ?? null);
  }
  // Task #2937 — admin-module-toggle påvirker perTenantEnabled-feltet i
  // matrixCORE-modul-helse-snapshotet. Invalider den shared cachen så
  // admin-UI-et ser den nye statusen umiddelbart i stedet for å vente på
  // 45s TTL-utløp. Best-effort: feiler stille hvis modulen ikke kan
  // lastes (ingen sirkulær import i praksis, men import er dynamisk for
  // å holde feature-toggles fri for matrixcore-avhengighet).
  if (updates.some((u) => u.scope === "admin_module")) {
    try {
      const mod = await import("./matrixcore/modules-health");
      mod.invalidateModulesHealthCache();
    } catch (err) {
      logger.warn("FeatureToggles", "invalidateModulesHealthCache feilet", {
        error: String(err),
      });
    }
  }
}

export async function applyPreset(
  presetId: string,
  targetId: string | null,
  actorId: string | null,
  satisfiedSetupKeys: string[] = [],
): Promise<{ preset: FeaturePreset; applied: number }> {
  const preset = getPresetById(presetId);
  if (!preset) throw new Error(`Preset "${presetId}" finnes ikke.`);
  // Når et preset setter mode=test, seeder vi automatisk admin-en som
  // anvender presetet som test-bruker. Det matcher semantikken
  // "test-modus mot navngitte brukere" og hindrer at toggles havner i
  // en tilstand der ingen (utenom superadmin) kan se dem.
  const updates: ToggleUpdate[] = preset.toggles.map((t) => ({
    scope: t.scope,
    targetId: t.scope === "platform" ? null : t.scope === "front" ? targetId : null,
    key: t.key,
    mode: t.mode,
    rolloutPercent: t.rolloutPercent,
    testUserIds: t.mode === "test" && actorId ? [actorId] : undefined,
  }));
  await applyToggleUpdates(updates, actorId, { satisfiedSetupKeys, presetId });
  return { preset, applied: updates.length };
}

export interface ToggleAuditEntry {
  id: string;
  scope: FeatureToggleScope;
  targetId: string | null;
  key: string;
  fromMode: FeatureToggleMode;
  toMode: FeatureToggleMode;
  fromRolloutPercent: number | null;
  toRolloutPercent: number | null;
  presetId: string | null;
  actorId: string | null;
  createdAt: string;
}

export async function listToggleAudit(
  key: string,
  limit = 25,
): Promise<ToggleAuditEntry[]> {
  const safeLimit = Math.max(1, Math.min(limit, 200));
  let rows: Array<typeof featureToggleEvents.$inferSelect> = [];
  try {
    rows = await db
      .select()
      .from(featureToggleEvents)
      .where(eq(featureToggleEvents.key, key))
      .orderBy(desc(featureToggleEvents.createdAt))
      .limit(safeLimit);
  } catch (err) {
    logger.warn("FeatureToggles", "listAudit failed", { error: String(err), key });
    return [];
  }
  return rows.map((r) => ({
    id: r.id,
    scope: r.scope as FeatureToggleScope,
    targetId: r.targetId ?? null,
    key: r.key,
    fromMode: r.fromMode as FeatureToggleMode,
    toMode: r.toMode as FeatureToggleMode,
    fromRolloutPercent: r.fromRolloutPercent ?? null,
    toRolloutPercent: r.toRolloutPercent ?? null,
    presetId: r.presetId ?? null,
    actorId: r.actorId ?? null,
    createdAt: (r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt)).toISOString(),
  }));
}

// Eksponer hash-helperen for tester (deterministikk-sjekk).
export const __test_only__ = { deterministicHashPercent, defaultModeForKey };
