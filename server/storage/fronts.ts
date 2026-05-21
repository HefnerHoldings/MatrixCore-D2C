// Storage-laget for multi-front fundament. Tynne CRUD-funksjoner over
// Drizzle. Front-resolver-tjenesten lenger oppe slår sammen disse til
// effektiv per-request konfigurasjon. Se docs/architecture/02-data-model.md.
import { db } from "../db";
import { eq, desc, sql, and, isNull } from "drizzle-orm";
import {
  systemSettings, type SystemSetting, type InsertSystemSetting,
  fronts, type Front, type InsertFront,
  companyProfiles, type CompanyProfile, type InsertCompanyProfile,
  trackingProfiles, type TrackingProfile, type InsertTrackingProfile,
  emailSenderProfiles, type EmailSenderProfile, type InsertEmailSenderProfile,
  termsVersions, type TermsVersion, type InsertTermsVersion,
  customerConsents, type CustomerConsent, type InsertCustomerConsent,
  paymentMethods, type PaymentMethod, type InsertPaymentMethod,
  invoices, type Invoice, type InsertInvoice,
  emailOutbox, type EmailOutbox, type InsertEmailOutbox,
  themes, type Theme, type InsertTheme,
  frontThemeOverrides, type FrontThemeOverride, type InsertFrontThemeOverride,
  blockDefinitions, type BlockDefinition, type InsertBlockDefinition,
  blockVariants, type BlockVariant, type InsertBlockVariant,
  storefrontHealthProbes, type StorefrontHealthProbe, type InsertStorefrontHealthProbe,
  SYSTEM_SETTING_KEYS,
} from "@shared/schema";

// ----- storefront_health_probes (Task #910) -----
//
// Hver kjøring av live-statussjekken (`processStorefrontHealthCheck`)
// skriver én rad her, og rader eldre enn 30 dager trimmes etter hver
// skriv. Brukes av StorefrontDeploy-panelet til å vise tidslinje og
// uptime siste 24t/7d.
//
// Tabellen opprettes også av `migrations/0027_storefront_health_probes.sql`
// for miljøer som kjører `drizzle-kit migrate`. Denne ensure-funksjonen
// er for miljøer som kun bruker `db:push` eller hopper over migreringer
// (typisk førstegangs-deploy etter at task #910 lander).
export async function ensureStorefrontHealthProbesTable(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "storefront_health_probes" (
      "id"          varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      "probed_at"   timestamp NOT NULL DEFAULT now(),
      "ok"          boolean NOT NULL,
      "status"      integer,
      "error"       text,
      "duration_ms" integer,
      "url"         text
    )
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS "storefront_health_probes_probed_at_idx"
    ON "storefront_health_probes" ("probed_at")
  `);
}

export async function insertStorefrontHealthProbe(
  data: InsertStorefrontHealthProbe,
): Promise<StorefrontHealthProbe> {
  const [row] = await db.insert(storefrontHealthProbes).values(data).returning();
  return row;
}

export async function listStorefrontHealthProbes(limit = 50): Promise<StorefrontHealthProbe[]> {
  return db
    .select()
    .from(storefrontHealthProbes)
    .orderBy(desc(storefrontHealthProbes.probedAt))
    .limit(limit);
}

export async function trimStorefrontHealthProbes(retentionDays = 30): Promise<number> {
  const result = await db.execute(sql`
    DELETE FROM storefront_health_probes
    WHERE probed_at < NOW() - (${retentionDays} || ' days')::interval
  `);
  return (result as { rowCount?: number }).rowCount ?? 0;
}

export async function computeStorefrontHealthUptime(): Promise<{
  last24h: { total: number; ok: number; uptime: number | null };
  last7d:  { total: number; ok: number; uptime: number | null };
}> {
  const rows = await db.execute(sql`
    SELECT
      COUNT(*) FILTER (WHERE probed_at >= NOW() - INTERVAL '24 hours')                              AS total_24h,
      COUNT(*) FILTER (WHERE probed_at >= NOW() - INTERVAL '24 hours' AND ok = true)                AS ok_24h,
      COUNT(*) FILTER (WHERE probed_at >= NOW() - INTERVAL '7 days')                                AS total_7d,
      COUNT(*) FILTER (WHERE probed_at >= NOW() - INTERVAL '7 days'  AND ok = true)                 AS ok_7d
    FROM storefront_health_probes
  `);
  const r = (rows as { rows: Array<Record<string, unknown>> }).rows[0] ?? {};
  const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0));
  const t24 = num(r.total_24h);
  const o24 = num(r.ok_24h);
  const t7  = num(r.total_7d);
  const o7  = num(r.ok_7d);
  return {
    last24h: { total: t24, ok: o24, uptime: t24 > 0 ? o24 / t24 : null },
    last7d:  { total: t7,  ok: o7,  uptime: t7  > 0 ? o7  / t7  : null },
  };
}

// ----- system_settings -----
export async function getSystemSetting<T = unknown>(key: string): Promise<T | null> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, key));
  return (row?.value as T) ?? null;
}

export async function getSystemSettingsBulk(keys: string[]): Promise<Record<string, unknown>> {
  if (keys.length === 0) return {};
  const rows = await db.select().from(systemSettings).where(sql`${systemSettings.key} = ANY(${keys})`);
  const out: Record<string, unknown> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export async function setSystemSetting(key: string, value: unknown): Promise<SystemSetting> {
  const [row] = await db.insert(systemSettings)
    .values({ key, value: value as InsertSystemSetting["value"] })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: value as InsertSystemSetting["value"], updatedAt: new Date() },
    })
    .returning();
  return row;
}

export async function listSystemSettings(): Promise<SystemSetting[]> {
  return db.select().from(systemSettings).orderBy(systemSettings.key);
}

// ----- fronts -----
export async function getFronts(): Promise<Front[]> {
  return db.select().from(fronts).orderBy(desc(fronts.isDefault), fronts.name);
}

export async function getFrontById(id: string): Promise<Front | undefined> {
  const [row] = await db.select().from(fronts).where(eq(fronts.id, id));
  return row;
}

export async function getFrontBySlug(slug: string): Promise<Front | undefined> {
  const [row] = await db.select().from(fronts).where(eq(fronts.slug, slug));
  return row;
}

export async function getFrontByDomain(domain: string): Promise<Front | undefined> {
  const lower = domain.toLowerCase();
  // Match either primary domain or any host alias.
  const [row] = await db.select().from(fronts)
    .where(sql`(lower(${fronts.domain}) = ${lower}) OR (${lower} = ANY(${fronts.hostAliases}))`)
    .limit(1);
  return row;
}

export async function getDefaultFront(): Promise<Front | undefined> {
  const [row] = await db.select().from(fronts).where(eq(fronts.isDefault, true)).limit(1);
  if (row) return row;
  // Fallback: hvis ingen er markert som default, ta første aktive.
  const [first] = await db.select().from(fronts).where(eq(fronts.isActive, true)).orderBy(fronts.createdAt).limit(1);
  return first;
}

export async function createFront(data: InsertFront): Promise<Front> {
  const [row] = await db.insert(fronts).values(data).returning();
  return row;
}

export async function updateFront(id: string, data: Partial<InsertFront>): Promise<Front | undefined> {
  const [row] = await db.update(fronts)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(fronts.id, id))
    .returning();
  return row;
}

export async function deleteFront(id: string): Promise<boolean> {
  // Default-fronten kan ikke slettes.
  const [target] = await db.select().from(fronts).where(eq(fronts.id, id));
  if (!target || target.isDefault) return false;
  await db.delete(fronts).where(eq(fronts.id, id));
  return true;
}

// Atomisk default-bytte: nullstill alle default-flags og sett valgt rad.
export async function setDefaultFront(id: string): Promise<Front | undefined> {
  await db.transaction(async (tx) => {
    await tx.update(fronts).set({ isDefault: false, updatedAt: new Date() });
    await tx.update(fronts).set({ isDefault: true, updatedAt: new Date() }).where(eq(fronts.id, id));
  });
  return getFrontById(id);
}

// Task #483 — Sørg for at Task #483-kolonnene finnes på `fronts`. Idempotent
// (bruker IF NOT EXISTS). Kalles ved oppstart fra `registerRoutes`.
export async function ensureFrontProvisioningColumns(): Promise<void> {
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS custom_admin_domain TEXT`);
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS ssl_status TEXT DEFAULT 'pending'`);
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS ssl_cert_expires_at TIMESTAMP`);
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS provisioning_progress JSONB DEFAULT '{}'::jsonb`);
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS white_label_config JSONB DEFAULT '{}'::jsonb`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS fronts_admin_domain_idx ON fronts (custom_admin_domain)`);
  // Task #638 — Hello-Front kontrakt-status persisteres på fronten slik at
  // Temaer-flaten kan vise "sist sjekket"-tidspunkt uten å re-kjøre smoke-en.
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS contract_checked_at TIMESTAMP`);
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS contract_status TEXT`);
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS contract_detail TEXT`);
  // Task #1024 — per-front varslings-konfig (lavt-lager osv).
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS alert_settings JSONB DEFAULT '{}'::jsonb`);
  // Task #2175 — eksplisitt «catch-all»-flagg for default-fronten.
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS is_catch_all BOOLEAN DEFAULT false`);
}

// =====================================================================
// Task #2175 — Rydd opp i fronts og front_feature_flags.
// =====================================================================

// Slugs som ble laget under SSL-/domene-test og skal ryddes vekk. Vi
// DEAKTIVERER fronter (ikke sletter) slik at FK-er fra historiske ordre/
// abonnement ikke blir orphan-rader. Hvis admin vil slette helt, må
// DELETE-flowen brukes (med 409-blokkering på FK-referanser).
export interface FrontCleanupSummary {
  deactivated: number;
  /** Slugs som matchet men allerede var inaktive — for logging. */
  alreadyInactive: number;
  matchedSlugs: string[];
}

export async function cleanupSslTestFronts(): Promise<FrontCleanupSummary> {
  // Finn matchende fronter (men aldri default — den er aldri en test-rest).
  const matched = await db.execute<{ id: string; slug: string; is_active: boolean | null }>(sql`
    SELECT id, slug, is_active
      FROM fronts
     WHERE is_default = false
       AND (slug LIKE 'ssl-test-%' OR slug LIKE 't856-%')
  `);
  const rows = matched.rows ?? [];
  if (rows.length === 0) {
    return { deactivated: 0, alreadyInactive: 0, matchedSlugs: [] };
  }
  const toDeactivate = rows.filter((r) => r.is_active !== false).map((r) => r.id);
  if (toDeactivate.length > 0) {
    // Bygg en parametrisert IN-liste — drizzles sql-template binder array
    // som postgres-record som default, så vi splitter til enkeltparametere.
    const params = sql.join(toDeactivate.map((id) => sql`${id}`), sql`, `);
    await db.execute(sql`
      UPDATE fronts
         SET is_active = false, updated_at = NOW()
       WHERE id IN (${params})
    `);
  }
  return {
    deactivated: toDeactivate.length,
    alreadyInactive: rows.length - toDeactivate.length,
    matchedSlugs: rows.map((r) => r.slug),
  };
}

/**
 * Fjerner front_feature_flags-rader som dupliserer katalog-defaulten
 * (samme is_enabled, ingen butikk-spesifikk melding/under-tekst). Disse
 * radene er støy — fronten oppfører seg likt med eller uten dem, men
 * admin-UI viser dem som «overstyringer».
 *
 * Idempotent: andre kall finner ingen flere kandidater.
 */
export async function pruneRedundantFrontFeatureFlags(): Promise<{
  removed: number;
  perKey: Array<{ key: string; removed: number }>;
}> {
  // Importerer katalogen fra schema for å unngå duplikat-konstanter.
  const { STOREFRONT_FEATURE_CATALOG } = await import("@shared/schema");
  const perKey: Array<{ key: string; removed: number }> = [];
  let total = 0;
  for (const meta of STOREFRONT_FEATURE_CATALOG) {
    let result;
    try {
      result = await db.execute(sql`
        DELETE FROM front_feature_flags
         WHERE feature_key = ${meta.key}
           AND is_enabled = ${meta.defaultEnabled}
           AND (disabled_message IS NULL OR disabled_message = '')
           AND (disabled_description IS NULL OR disabled_description = '')
      `);
    } catch {
      // Tabellen finnes kanskje ikke ennå (frisk db) — ignorer.
      continue;
    }
    const n = (result as { rowCount?: number }).rowCount ?? 0;
    if (n > 0) perKey.push({ key: meta.key, removed: n });
    total += n;
  }
  return { removed: total, perKey };
}

// =====================================================================
// Task #2175 — FK-aware delete-preview.
//
// `deleteFront` slettet før uten å fortelle admin hvilke ordre/abonnement
// som ville mistet sin front_id. Nå kan admin be om en preview først så
// hen ser hvor mange referanser som blokkerer. Tabellene under er de som
// holder front-bundet brukerdata; teknisk konfig (theme overrides, feature
// flags, conversion config, front_users) ryddes uansett ved slett siden
// de er per-front-konfig som ikke har verdi uten fronten.
// =====================================================================
export interface FrontDeletionBlocker {
  table: string;
  label: string;
  count: number;
}

export interface FrontDeletionPreview {
  frontId: string;
  blockers: FrontDeletionBlocker[];
  /** Sum av alle blockers — 0 = trygt å slette uten kraft. */
  totalBlocking: number;
  /** Default-fronten kan aldri slettes. */
  isDefault: boolean;
}

const DELETE_BLOCKER_TABLES: Array<{ table: string; column: string; label: string }> = [
  { table: "orders",          column: "front_id", label: "Ordre" },
  { table: "subscriptions",   column: "front_id", label: "Abonnementer" },
  { table: "invoices",        column: "front_id", label: "Fakturaer" },
  { table: "ad_campaigns",    column: "front_id", label: "Annonse-kampanjer" },
  { table: "marketing_flows", column: "front_id", label: "Marketing-flows" },
  { table: "surveys",         column: "front_id", label: "Undersøkelser" },
  { table: "sales_offers",    column: "front_id", label: "Salgs-tilbud" },
];

export async function previewFrontDeletion(id: string): Promise<FrontDeletionPreview | null> {
  const front = await getFrontById(id);
  if (!front) return null;
  const blockers: FrontDeletionBlocker[] = [];
  for (const { table, column, label } of DELETE_BLOCKER_TABLES) {
    try {
      const r = await db.execute<{ n: string | number }>(sql`
        SELECT COUNT(*)::bigint AS n
          FROM ${sql.identifier(table)}
         WHERE ${sql.identifier(column)} = ${id}
      `);
      const n = Number(r.rows?.[0]?.n ?? 0);
      if (n > 0) blockers.push({ table, label, count: n });
    } catch {
      // Tabellen finnes kanskje ikke i alle miljøer — ignorer.
    }
  }
  return {
    frontId: id,
    blockers,
    totalBlocking: blockers.reduce((s, b) => s + b.count, 0),
    isDefault: front.isDefault === true,
  };
}

// =====================================================================
// Task #2175 — Helse-sammendrag for Multi-front-siden.
// =====================================================================
export interface FrontHealthSummaryRow {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  isDefault: boolean;
  isActive: boolean;
  isCatchAll: boolean;
  sslStatus: string | null;
  hostAliasCount: number;
  featureOverrideCount: number;
}

export interface FrontHealthSummary {
  fronts: FrontHealthSummaryRow[];
  missingDomain: string[];
  sslFailed: string[];
  totalOverrides: number;
}

export async function getFrontHealthSummary(): Promise<FrontHealthSummary> {
  const allFronts = await db.select().from(fronts).orderBy(desc(fronts.isDefault), fronts.name);
  let counts = new Map<string, number>();
  try {
    const rows = await db.execute<{ front_id: string; n: string | number }>(sql`
      SELECT front_id, COUNT(*)::bigint AS n
        FROM front_feature_flags
       GROUP BY front_id
    `);
    counts = new Map((rows.rows ?? []).map((r) => [r.front_id, Number(r.n)]));
  } catch {
    // Tabellen mangler — ignorer (alle fronter får 0 overstyringer).
  }
  const out: FrontHealthSummaryRow[] = allFronts.map((f) => ({
    id: f.id,
    slug: f.slug,
    name: f.name,
    domain: f.domain ?? null,
    isDefault: f.isDefault === true,
    isActive: f.isActive === true,
    isCatchAll: f.isCatchAll === true,
    sslStatus: f.sslStatus ?? null,
    hostAliasCount: Array.isArray(f.hostAliases) ? f.hostAliases.length : 0,
    featureOverrideCount: counts.get(f.id) ?? 0,
  }));
  return {
    fronts: out,
    missingDomain: out
      .filter((r) => r.isActive && !r.domain && r.hostAliasCount === 0 && !r.isCatchAll)
      .map((r) => r.id),
    sslFailed: out.filter((r) => r.sslStatus === "failed").map((r) => r.id),
    totalOverrides: out.reduce((s, r) => s + r.featureOverrideCount, 0),
  };
}

// Task #1024 — Patch per-front alert_settings (delvis merge på topp-nivå).
export async function patchFrontAlertSettings(
  id: string,
  patch: Record<string, unknown>,
): Promise<Front | undefined> {
  const existing = await getFrontById(id);
  if (!existing) return undefined;
  const merged = {
    ...((existing.alertSettings as Record<string, unknown> | null) ?? {}),
    ...patch,
  };
  const [row] = await db.update(fronts)
    .set({ alertSettings: merged, updatedAt: new Date() })
    .where(eq(fronts.id, id))
    .returning();
  return row;
}

// Task #483 — Patch provisjonerings-progress for én front. Merger inn de nye
// stegene over eksisterende (én SQL-operasjon med jsonb_set er overkill når
// vi uansett må lese for å vite hva som ligger der).
export async function patchFrontProvisioning(
  id: string,
  steps: Record<string, unknown>,
): Promise<Front | undefined> {
  const existing = await getFrontById(id);
  if (!existing) return undefined;
  const merged = {
    ...((existing.provisioningProgress as Record<string, unknown> | null) ?? {}),
    ...steps,
  };
  const [row] = await db.update(fronts)
    .set({ provisioningProgress: merged, updatedAt: new Date() })
    .where(eq(fronts.id, id))
    .returning();
  return row;
}

// Task #483 — Patch hvit-merket admin-config for én front (delvis merge).
export async function patchFrontWhiteLabel(
  id: string,
  patch: Record<string, unknown>,
): Promise<Front | undefined> {
  const existing = await getFrontById(id);
  if (!existing) return undefined;
  const merged = {
    ...((existing.whiteLabelConfig as Record<string, unknown> | null) ?? {}),
    ...patch,
  };
  const [row] = await db.update(fronts)
    .set({ whiteLabelConfig: merged, updatedAt: new Date() })
    .where(eq(fronts.id, id))
    .returning();
  return row;
}

// Task #483 — Sett SSL-status og evt. utløpsdato.
export async function setFrontSslStatus(
  id: string,
  status: string,
  expiresAt?: Date | null,
): Promise<Front | undefined> {
  const update: Record<string, unknown> = {
    sslStatus: status,
    updatedAt: new Date(),
  };
  if (expiresAt !== undefined) update.sslCertExpiresAt = expiresAt;
  const [row] = await db.update(fronts)
    .set(update)
    .where(eq(fronts.id, id))
    .returning();
  return row;
}

// ----- company_profiles -----
export async function getCompanyProfiles(): Promise<CompanyProfile[]> {
  return db.select().from(companyProfiles).orderBy(desc(companyProfiles.isDefault), companyProfiles.name);
}
export async function getCompanyProfileById(id: string): Promise<CompanyProfile | undefined> {
  const [row] = await db.select().from(companyProfiles).where(eq(companyProfiles.id, id));
  return row;
}
export async function getDefaultCompanyProfile(): Promise<CompanyProfile | undefined> {
  const [row] = await db.select().from(companyProfiles).where(eq(companyProfiles.isDefault, true)).limit(1);
  return row;
}
export async function createCompanyProfile(data: InsertCompanyProfile): Promise<CompanyProfile> {
  const [row] = await db.insert(companyProfiles).values(data).returning();
  return row;
}
export async function updateCompanyProfile(id: string, data: Partial<InsertCompanyProfile>): Promise<CompanyProfile | undefined> {
  const [row] = await db.update(companyProfiles).set({ ...data, updatedAt: new Date() }).where(eq(companyProfiles.id, id)).returning();
  return row;
}
export async function deleteCompanyProfile(id: string): Promise<boolean> {
  await db.delete(companyProfiles).where(eq(companyProfiles.id, id));
  return true;
}

// ----- tracking_profiles -----
export async function getTrackingProfiles(): Promise<TrackingProfile[]> {
  return db.select().from(trackingProfiles).orderBy(desc(trackingProfiles.isDefault), trackingProfiles.name);
}
export async function getTrackingProfileById(id: string): Promise<TrackingProfile | undefined> {
  const [row] = await db.select().from(trackingProfiles).where(eq(trackingProfiles.id, id));
  return row;
}
export async function getDefaultTrackingProfile(): Promise<TrackingProfile | undefined> {
  const [row] = await db.select().from(trackingProfiles).where(eq(trackingProfiles.isDefault, true)).limit(1);
  return row;
}
export async function createTrackingProfile(data: InsertTrackingProfile): Promise<TrackingProfile> {
  const [row] = await db.insert(trackingProfiles).values(data).returning();
  return row;
}
export async function updateTrackingProfile(id: string, data: Partial<InsertTrackingProfile>): Promise<TrackingProfile | undefined> {
  const [row] = await db.update(trackingProfiles).set({ ...data, updatedAt: new Date() }).where(eq(trackingProfiles.id, id)).returning();
  return row;
}
export async function deleteTrackingProfile(id: string): Promise<boolean> {
  await db.delete(trackingProfiles).where(eq(trackingProfiles.id, id));
  return true;
}

// ----- email_sender_profiles -----
export async function getEmailSenderProfiles(): Promise<EmailSenderProfile[]> {
  return db.select().from(emailSenderProfiles).orderBy(desc(emailSenderProfiles.isDefault), emailSenderProfiles.name);
}
export async function getEmailSenderProfileById(id: string): Promise<EmailSenderProfile | undefined> {
  const [row] = await db.select().from(emailSenderProfiles).where(eq(emailSenderProfiles.id, id));
  return row;
}
export async function getDefaultEmailSenderProfile(): Promise<EmailSenderProfile | undefined> {
  const [row] = await db.select().from(emailSenderProfiles).where(eq(emailSenderProfiles.isDefault, true)).limit(1);
  return row;
}
export async function createEmailSenderProfile(data: InsertEmailSenderProfile): Promise<EmailSenderProfile> {
  const [row] = await db.insert(emailSenderProfiles).values(data).returning();
  return row;
}
export async function updateEmailSenderProfile(id: string, data: Partial<InsertEmailSenderProfile>): Promise<EmailSenderProfile | undefined> {
  const [row] = await db.update(emailSenderProfiles).set({ ...data, updatedAt: new Date() }).where(eq(emailSenderProfiles.id, id)).returning();
  return row;
}
export async function deleteEmailSenderProfile(id: string): Promise<boolean> {
  await db.delete(emailSenderProfiles).where(eq(emailSenderProfiles.id, id));
  return true;
}

// ----- terms_versions -----
export async function getTermsVersions(opts?: { kind?: string; frontId?: string | null }): Promise<TermsVersion[]> {
  const filters = [];
  if (opts?.kind) filters.push(eq(termsVersions.kind, opts.kind));
  if (opts?.frontId === null) filters.push(isNull(termsVersions.frontId));
  else if (typeof opts?.frontId === "string") filters.push(eq(termsVersions.frontId, opts.frontId));
  const q = filters.length ? db.select().from(termsVersions).where(and(...filters)) : db.select().from(termsVersions);
  return q.orderBy(desc(termsVersions.effectiveAt));
}
export async function createTermsVersion(data: InsertTermsVersion): Promise<TermsVersion> {
  const [row] = await db.insert(termsVersions).values(data).returning();
  return row;
}

// ----- customer_consents -----
export async function recordCustomerConsent(data: InsertCustomerConsent): Promise<CustomerConsent> {
  const [row] = await db.insert(customerConsents).values(data).returning();
  // Task #3014 — hvis kunden trekker et marketing/tracking-samtykke,
  // planlegg cleanup hos alle aktiverings-destinasjoner innen 5 min.
  // Best-effort; aldri kast (consent-skrivingen er allerede committet).
  try {
    if (data.customerId && data.granted === false && (data.kind === "marketing" || data.kind === "tracking")) {
      const { scheduleConsentCleanup } = await import("../services/cdp/consent-gate");
      scheduleConsentCleanup(data.customerId);
    }
  } catch {
    // ignorert — cleanup-feil må ikke bryte consent-skrivingen
  }
  return row;
}
export async function getCustomerConsents(customerId: string): Promise<CustomerConsent[]> {
  return db.select().from(customerConsents).where(eq(customerConsents.customerId, customerId)).orderBy(desc(customerConsents.createdAt));
}

// ----- payment_methods -----
export async function getPaymentMethods(): Promise<PaymentMethod[]> {
  return db.select().from(paymentMethods).orderBy(paymentMethods.label);
}
export async function getActivePaymentMethods(): Promise<PaymentMethod[]> {
  return db.select().from(paymentMethods).where(eq(paymentMethods.isActive, true)).orderBy(paymentMethods.label);
}
export async function upsertPaymentMethod(data: InsertPaymentMethod): Promise<PaymentMethod> {
  const [row] = await db.insert(paymentMethods)
    .values(data)
    .onConflictDoUpdate({
      target: paymentMethods.code,
      set: { label: data.label, provider: data.provider ?? null, config: data.config, isActive: data.isActive, updatedAt: new Date() },
    })
    .returning();
  return row;
}

// ----- invoices (skjelett — T2 utvider) -----
export async function getInvoices(opts?: { frontId?: string; limit?: number }): Promise<Invoice[]> {
  const limit = opts?.limit ?? 50;
  const q = opts?.frontId
    ? db.select().from(invoices).where(eq(invoices.frontId, opts.frontId))
    : db.select().from(invoices);
  return q.orderBy(desc(invoices.createdAt)).limit(limit);
}
export async function createInvoice(data: InsertInvoice): Promise<Invoice> {
  const [row] = await db.insert(invoices).values(data).returning();
  return row;
}

// ----- email_outbox (skjelett — T3 utvider) -----
export async function enqueueEmail(data: InsertEmailOutbox): Promise<EmailOutbox> {
  const [row] = await db.insert(emailOutbox).values(data).returning();
  return row;
}
export async function getEmailOutbox(opts?: { status?: string; limit?: number }): Promise<EmailOutbox[]> {
  const limit = opts?.limit ?? 50;
  const q = opts?.status
    ? db.select().from(emailOutbox).where(eq(emailOutbox.status, opts.status))
    : db.select().from(emailOutbox);
  return q.orderBy(desc(emailOutbox.createdAt)).limit(limit);
}

// =====================================================================
// Idempotent default-front backfill. Kalles ved oppstart. Sikrer at det
// alltid finnes en default-front + default-firma + default-avsender, og at
// alle eldre ordre/abonnement uten frontId peker på default-fronten.
// Trygg å kjøre flere ganger.
// =====================================================================
export async function ensureDefaultFront(): Promise<{ frontId: string; created: boolean }> {
  let front = await getDefaultFront();
  let created = false;
  if (!front) {
    // Finn (eller opprett) default-firma først så front kan referere det.
    let company = await getDefaultCompanyProfile();
    if (!company) {
      company = await createCompanyProfile({
        name: "Default firma",
        legalName: "Default firma AS",
        country: "NO",
        isDefault: true,
      });
    }
    let sender = await getDefaultEmailSenderProfile();
    if (!sender) {
      sender = await createEmailSenderProfile({
        name: "Default avsender",
        fromName: company.name,
        fromEmail: "noreply@example.com",
        provider: "resend",
        isDefault: true,
      });
    }
    let tracking = await getDefaultTrackingProfile();
    if (!tracking) {
      tracking = await createTrackingProfile({
        name: "Default tracking",
        isDefault: true,
      });
    }
    front = await createFront({
      slug: "default",
      name: "Default front",
      companyProfileId: company.id,
      emailSenderProfileId: sender.id,
      trackingProfileId: tracking.id,
      isDefault: true,
      isActive: true,
    });
    created = true;
  }
  // Backfill orders/subscriptions/invoices/email_outbox uten frontId.
  await db.execute(sql`UPDATE orders SET front_id = ${front.id} WHERE front_id IS NULL`);
  await db.execute(sql`UPDATE subscriptions SET front_id = ${front.id} WHERE front_id IS NULL`);
  await db.execute(sql`UPDATE invoices SET front_id = ${front.id} WHERE front_id IS NULL`);
  await db.execute(sql`UPDATE email_outbox SET front_id = ${front.id} WHERE front_id IS NULL`);

  // Lagre default-front-id i system_settings så front-resolver kan slå opp
  // uten å treffe fronts-tabellen først.
  await setSystemSetting(SYSTEM_SETTING_KEYS.DEFAULT_FRONT_ID, { id: front.id, slug: front.slug });

  return { frontId: front.id, created };
}

// ----- front_users (Task #480: per-front rolle-tilordning) -----
import { frontUsers, type FrontUser, type InsertFrontUser } from "@shared/schema";
import { users } from "@shared/schema";

export async function listFrontUsersByUser(userId: string): Promise<FrontUser[]> {
  return db.select().from(frontUsers).where(eq(frontUsers.userId, userId));
}

export async function listFrontUsersByFront(frontId: string): Promise<FrontUser[]> {
  return db.select().from(frontUsers).where(eq(frontUsers.frontId, frontId));
}

export async function listAllFrontUsers(): Promise<FrontUser[]> {
  return db.select().from(frontUsers);
}

export async function getFrontUser(userId: string, frontId: string): Promise<FrontUser | undefined> {
  const [row] = await db.select().from(frontUsers)
    .where(and(eq(frontUsers.userId, userId), eq(frontUsers.frontId, frontId)))
    .limit(1);
  return row;
}

export async function grantFrontAccess(data: InsertFrontUser): Promise<FrontUser> {
  const [row] = await db.insert(frontUsers)
    .values(data)
    .onConflictDoUpdate({
      target: [frontUsers.userId, frontUsers.frontId],
      set: { role: data.role, customLabel: data.customLabel ?? null, grantedBy: data.grantedBy ?? null },
    })
    .returning();
  return row;
}

export async function revokeFrontAccess(userId: string, frontId: string): Promise<boolean> {
  const result = await db.delete(frontUsers)
    .where(and(eq(frontUsers.userId, userId), eq(frontUsers.frontId, frontId)));
  return (result.rowCount ?? 0) > 0;
}

export async function userHasFrontAccess(userId: string, frontId: string): Promise<boolean> {
  const [row] = await db.select({ id: frontUsers.id }).from(frontUsers)
    .where(and(eq(frontUsers.userId, userId), eq(frontUsers.frontId, frontId)))
    .limit(1);
  return !!row;
}

// Backfill: gi eksisterende admin/superadmin-brukere "owner"-rolle på alle
// fronter. Kjøres som EN-GANG-migrasjon (sett system_settings-flagg når ferdig
// så vi aldri oppgraderer fremtidige roller utilsiktet).
//
// Sikkerhetshensyn (Task #480 code-review):
// - Begrenset til admin/superadmin (IKKE viewer/editor/marketer — disse skal
//   ha eksplisitte per-front-tildelinger fra invites for å unngå
//   privilegie-eskalering på senere oppstart).
// - `onConflictDoNothing` forhindrer at eksisterende ikke-owner-grants
//   oppgraderes til owner.
// - Idempotent flagg i system_settings (`front_users_backfill_done_at`)
//   hindrer re-kjøring etter første vellykket gjennomgang.
export async function backfillFrontUsersForExistingAdmins(): Promise<{ inserted: number; skipped: boolean }> {
  // Allerede kjørt? Hopp over for å unngå utilsiktede privilegie-endringer.
  const flag = await getSystemSetting<string>("front_users_backfill_done_at");
  if (flag) return { inserted: 0, skipped: true };

  const allFronts = await db.select({ id: fronts.id }).from(fronts);
  if (allFronts.length === 0) return { inserted: 0, skipped: false };

  // KUN admin/superadmin — andre roller får per-front-tildeling via invites.
  const adminUsers = await db.select({ id: users.id, role: users.role })
    .from(users)
    .where(and(eq(users.active, true), sql`${users.role} IN ('admin','superadmin')`));
  let inserted = 0;
  for (const u of adminUsers) {
    for (const f of allFronts) {
      const result = await db.insert(frontUsers)
        .values({ userId: u.id, frontId: f.id, role: "owner", grantedBy: null })
        .onConflictDoNothing({ target: [frontUsers.userId, frontUsers.frontId] })
        .returning({ id: frontUsers.id });
      if (result.length > 0) inserted++;
    }
  }
  // Marker som ferdig — heretter kreves manuell handling for nye tildelinger.
  await setSystemSetting("front_users_backfill_done_at", new Date().toISOString());
  return { inserted, skipped: false };
}

// =====================================================================
// THEMES & BLOCKS — Task #482
// =====================================================================

// ----- themes -----
export async function getThemes(): Promise<Theme[]> {
  return db.select().from(themes).orderBy(desc(themes.kind), themes.name);
}

export async function getThemeById(id: string): Promise<Theme | undefined> {
  const [row] = await db.select().from(themes).where(eq(themes.id, id));
  return row;
}

export async function getThemeBySlug(slug: string): Promise<Theme | undefined> {
  const [row] = await db.select().from(themes).where(eq(themes.slug, slug));
  return row;
}

export async function createTheme(data: InsertTheme): Promise<Theme> {
  const [row] = await db.insert(themes).values(data).returning();
  return row;
}

export async function updateTheme(id: string, data: Partial<InsertTheme>): Promise<Theme | undefined> {
  const [row] = await db.update(themes)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(themes.id, id))
    .returning();
  return row;
}

export async function deleteTheme(id: string): Promise<boolean> {
  const existing = await getThemeById(id);
  if (!existing) return false;
  if (existing.kind === "built_in") return false;
  await db.delete(themes).where(eq(themes.id, id));
  return true;
}

// ----- front_theme_overrides -----
export async function getFrontThemeOverrides(): Promise<FrontThemeOverride[]> {
  return db.select().from(frontThemeOverrides);
}

export async function getFrontThemeOverrideByFrontId(frontId: string): Promise<FrontThemeOverride | undefined> {
  const [row] = await db.select().from(frontThemeOverrides).where(eq(frontThemeOverrides.frontId, frontId));
  return row;
}

export async function upsertFrontThemeOverride(data: InsertFrontThemeOverride): Promise<FrontThemeOverride> {
  const [row] = await db.insert(frontThemeOverrides)
    .values(data)
    .onConflictDoUpdate({
      target: frontThemeOverrides.frontId,
      set: {
        themeId: data.themeId,
        overrides: data.overrides ?? {},
        blockOverrides: data.blockOverrides ?? {},
        updatedAt: new Date(),
      },
    })
    .returning();
  return row;
}

export async function deleteFrontThemeOverride(frontId: string): Promise<boolean> {
  const existing = await getFrontThemeOverrideByFrontId(frontId);
  if (!existing) return false;
  await db.delete(frontThemeOverrides).where(eq(frontThemeOverrides.frontId, frontId));
  return true;
}

// ----- block_definitions -----
export async function getBlockDefinitions(opts?: { activeOnly?: boolean }): Promise<BlockDefinition[]> {
  const rows = await db.select().from(blockDefinitions).orderBy(desc(blockDefinitions.isCore), blockDefinitions.label);
  if (opts?.activeOnly) return rows.filter((r) => r.isActive);
  return rows;
}

export async function getBlockDefinitionById(id: string): Promise<BlockDefinition | undefined> {
  const [row] = await db.select().from(blockDefinitions).where(eq(blockDefinitions.id, id));
  return row;
}

export async function getBlockDefinitionByKind(kind: string): Promise<BlockDefinition | undefined> {
  // Henter høyeste versjon for en gitt kind.
  const rows = await db.select().from(blockDefinitions).where(eq(blockDefinitions.kind, kind)).orderBy(desc(blockDefinitions.version));
  return rows[0];
}

export async function createBlockDefinition(data: InsertBlockDefinition): Promise<BlockDefinition> {
  const [row] = await db.insert(blockDefinitions).values(data).returning();
  return row;
}

export async function updateBlockDefinition(id: string, data: Partial<InsertBlockDefinition>): Promise<BlockDefinition | undefined> {
  const [row] = await db.update(blockDefinitions)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(blockDefinitions.id, id))
    .returning();
  return row;
}

export async function deleteBlockDefinition(id: string): Promise<boolean> {
  const existing = await getBlockDefinitionById(id);
  if (!existing) return false;
  if (existing.isCore) return false;
  await db.delete(blockDefinitions).where(eq(blockDefinitions.id, id));
  return true;
}

// ----- block_variants -----
export async function getBlockVariants(opts?: { baseBlockId?: string }): Promise<BlockVariant[]> {
  if (opts?.baseBlockId) {
    return db.select().from(blockVariants).where(eq(blockVariants.baseBlockId, opts.baseBlockId)).orderBy(blockVariants.name);
  }
  return db.select().from(blockVariants).orderBy(blockVariants.name);
}

export async function getBlockVariantById(id: string): Promise<BlockVariant | undefined> {
  const [row] = await db.select().from(blockVariants).where(eq(blockVariants.id, id));
  return row;
}

export async function createBlockVariant(data: InsertBlockVariant): Promise<BlockVariant> {
  const [row] = await db.insert(blockVariants).values(data).returning();
  return row;
}

export async function updateBlockVariant(id: string, data: Partial<InsertBlockVariant>): Promise<BlockVariant | undefined> {
  const [row] = await db.update(blockVariants)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(blockVariants.id, id))
    .returning();
  return row;
}

export async function deleteBlockVariant(id: string): Promise<boolean> {
  const existing = await getBlockVariantById(id);
  if (!existing) return false;
  await db.delete(blockVariants).where(eq(blockVariants.id, id));
  return true;
}
