// Task #2248 — Aggregator + faktura-skaper for plattform-fakturering.
//
// Per-tenant: én faktura per (tenantId, periodStart, periodEnd). Default
// tenant er "default" siden hver admin-deploy normalt har én tenant — men
// schema og service er tenant-bevisst slik at multi-tenant SaaS-bruk er
// rett-fram. Plan-pris og MVA hentes fra `system_settings.platform_billing`.

import { sql, eq, and, gte, lt } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  platformInvoices,
  platformInvoiceLines,
  platformUsagePeriods,
  platformInvoiceEvents,
  PLATFORM_BILLING_DEFAULT_TENANT,
  type PlatformInvoice,
  type PlatformInvoiceLine,
  type PlatformInvoiceEvent,
} from "@shared/schema/platform-billing";
import { aiAuditLogs, mediaAssets } from "@shared/schema/content";
import { apiRequestCounts, communicationLogs } from "@shared/schema/system";
import { systemSettings, fronts } from "@shared/schema/fronts";
import { users } from "@shared/schema/core";
import { orders } from "@shared/schema/orders";
import { inArray } from "drizzle-orm";

const TAG = "PlatformBilling";

// ===================================================================
// ensureTables — idempotent CREATE TABLE IF NOT EXISTS.
// Tilfører tenant_id-kolonner og bytter unique-indekser hvis tabeller
// finnes fra før uten tenant-scope.
// ===================================================================
let ensurePromise: Promise<void> | null = null;
export function ensurePlatformBillingTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS platform_invoices (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id TEXT NOT NULL DEFAULT 'default',
          invoice_number TEXT NOT NULL UNIQUE,
          period_start TIMESTAMP NOT NULL,
          period_end TIMESTAMP NOT NULL,
          subtotal_ore BIGINT NOT NULL DEFAULT 0,
          vat_ore BIGINT NOT NULL DEFAULT 0,
          total_ore BIGINT NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'NOK',
          status TEXT NOT NULL DEFAULT 'issued',
          kid TEXT,
          due_at TIMESTAMP,
          paid_at TIMESTAMP,
          paid_reference TEXT,
          notified_at TIMESTAMP,
          meta JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      // Backfill-kolonner om tabellen finnes fra før.
      await db.execute(sql`ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default'`);
      await db.execute(sql`ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS notified_at TIMESTAMP`);
      // Bytt ut globalt unique mot tenant-scope unique.
      await db.execute(sql`DROP INDEX IF EXISTS platform_invoices_period_uq`);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS platform_invoices_tenant_period_uq
          ON platform_invoices(tenant_id, period_start, period_end)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS platform_invoices_status_idx
          ON platform_invoices(status)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS platform_invoices_tenant_idx
          ON platform_invoices(tenant_id)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS platform_invoice_lines (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          invoice_id VARCHAR NOT NULL,
          kind TEXT NOT NULL,
          description TEXT NOT NULL,
          metric TEXT,
          quantity INTEGER NOT NULL DEFAULT 1,
          unit_price_ore BIGINT NOT NULL DEFAULT 0,
          amount_ore BIGINT NOT NULL DEFAULT 0,
          vat_rate INTEGER NOT NULL DEFAULT 25,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS platform_invoice_lines_invoice_idx
          ON platform_invoice_lines(invoice_id)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS platform_usage_periods (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id TEXT NOT NULL DEFAULT 'default',
          period_start TIMESTAMP NOT NULL,
          period_end TIMESTAMP NOT NULL,
          invoice_id VARCHAR,
          ai_generations INTEGER NOT NULL DEFAULT 0,
          api_calls BIGINT NOT NULL DEFAULT 0,
          emails_sent INTEGER NOT NULL DEFAULT 0,
          sms_sent INTEGER NOT NULL DEFAULT 0,
          storage_bytes BIGINT NOT NULL DEFAULT 0,
          active_users INTEGER NOT NULL DEFAULT 0,
          measured_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`ALTER TABLE platform_usage_periods ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default'`);
      await db.execute(sql`DROP INDEX IF EXISTS platform_usage_periods_uq`);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS platform_usage_periods_tenant_uq
          ON platform_usage_periods(tenant_id, period_start, period_end)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS platform_invoice_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          invoice_id VARCHAR NOT NULL,
          kind TEXT NOT NULL,
          message TEXT,
          meta JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS platform_invoice_events_invoice_idx
          ON platform_invoice_events(invoice_id)
      `);
    } catch (err) {
      logger.warn(TAG, "ensurePlatformBillingTables feilet", { err: String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}

// ===================================================================
// Konfigurasjon — leses fra system_settings.platform_billing
// ===================================================================
export interface PlatformBillingConfig {
  basePlanCode: string;
  basePlanName: string;
  basePlanPriceOre: number;
  vatRate: number;
  aiOveragePerUnitOre: number;
  apiOveragePerUnitOre: number;
  smsOveragePerUnitOre: number;
  emailOveragePerUnitOre: number;
  storageOveragePerGbOre: number;
  usageLimits: {
    aiGenerations: number | null;
    apiCalls: number | null;
    smsSent: number | null;
    emailsSent: number | null;
    storageGb: number | null;
    users: number | null;
  };
  paymentDueDays: number;
}

const DEFAULT_CONFIG: PlatformBillingConfig = {
  basePlanCode: "enterprise",
  basePlanName: "MatrixCore Enterprise-plan",
  basePlanPriceOre: 1_840_000,
  vatRate: 25,
  aiOveragePerUnitOre: 100,
  apiOveragePerUnitOre: 1,
  smsOveragePerUnitOre: 60,
  emailOveragePerUnitOre: 5,
  storageOveragePerGbOre: 1000,
  usageLimits: {
    aiGenerations: null,
    apiCalls: null,
    smsSent: null,
    emailsSent: null,
    storageGb: null,
    users: null,
  },
  paymentDueDays: 14,
};

// Task #2249 — UPSERT av hele plattform-billing-konfigurasjonen via admin-UI.
// Slår sammen med eksisterende verdier (cardBrand/cardLast4/nextInvoiceAt
// settes andre steder) slik at vi ikke nuller dem ut når operatør lagrer
// plan-pris/forbruks-tak.
export async function setPlatformBillingConfig(
  next: PlatformBillingConfig,
): Promise<PlatformBillingConfig> {
  const { setSystemSetting } = await import("../storage/fronts");
  const [row] = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, "platform_billing"))
    .limit(1);
  const previous = (row?.value ?? {}) as Record<string, unknown>;
  // Behold ukjente felter (f.eks. cardBrand, cardLast4, nextInvoiceAt) som
  // settes av andre flyter, og synk legacy-felt `monthlyAmountOre`/`plan`
  // slik at det eksisterende /api/admin/platform-billing-endepunktet
  // fortsatt returnerer riktig pris/plan-navn.
  const merged = {
    ...previous,
    basePlanCode: next.basePlanCode,
    basePlanName: next.basePlanName,
    basePlanPriceOre: next.basePlanPriceOre,
    monthlyAmountOre: next.basePlanPriceOre,
    plan: next.basePlanName,
    vatRate: next.vatRate,
    aiOveragePerUnitOre: next.aiOveragePerUnitOre,
    apiOveragePerUnitOre: next.apiOveragePerUnitOre,
    smsOveragePerUnitOre: next.smsOveragePerUnitOre,
    emailOveragePerUnitOre: next.emailOveragePerUnitOre,
    storageOveragePerGbOre: next.storageOveragePerGbOre,
    paymentDueDays: next.paymentDueDays,
    usageLimits: next.usageLimits,
  };
  await setSystemSetting("platform_billing", merged);
  return next;
}

export async function getPlatformBillingConfig(): Promise<PlatformBillingConfig> {
  try {
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, "platform_billing"))
      .limit(1);
    const stored = (row?.value ?? {}) as Partial<PlatformBillingConfig> & {
      monthlyAmountOre?: number;
      plan?: string;
      usageLimits?: Partial<PlatformBillingConfig["usageLimits"]>;
    };
    return {
      ...DEFAULT_CONFIG,
      ...stored,
      basePlanPriceOre: typeof stored.monthlyAmountOre === "number"
        ? stored.monthlyAmountOre
        : (stored.basePlanPriceOre ?? DEFAULT_CONFIG.basePlanPriceOre),
      basePlanName: stored.basePlanName ?? (stored.plan ? `MatrixCore ${stored.plan}-plan` : DEFAULT_CONFIG.basePlanName),
      usageLimits: {
        ...DEFAULT_CONFIG.usageLimits,
        ...(stored.usageLimits ?? {}),
      },
    };
  } catch (err) {
    logger.warn(TAG, "getPlatformBillingConfig fallback", { err: String(err) });
    return DEFAULT_CONFIG;
  }
}

// ===================================================================
// Periode-helpers — kalendermåned (UTC).
// ===================================================================
export function monthStartUtc(year: number, month: number): Date {
  return new Date(Date.UTC(year, month, 1));
}

export function previousMonthRange(now: Date = new Date()): { start: Date; end: Date } {
  const start = monthStartUtc(now.getUTCFullYear(), now.getUTCMonth() - 1);
  const end = monthStartUtc(now.getUTCFullYear(), now.getUTCMonth());
  return { start, end };
}

export function currentMonthRange(now: Date = new Date()): { start: Date; end: Date } {
  const start = monthStartUtc(now.getUTCFullYear(), now.getUTCMonth());
  const end = monthStartUtc(now.getUTCFullYear(), now.getUTCMonth() + 1);
  return { start, end };
}

function dateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// ===================================================================
// Aggregator — måler forbruk for en gitt periode.
// ===================================================================
export interface UsageSnapshot {
  periodStart: Date;
  periodEnd: Date;
  aiGenerations: number;
  apiCalls: number;
  emailsSent: number;
  smsSent: number;
  storageBytes: number;
  activeUsers: number;
}

// Slår opp hvilke front-ider en gitt tenant eier. Mappingen lagres i
// `system_settings.platform_tenant_fronts` som JSON: { "<tenantId>": ["<frontSlug>", ...] }.
// "default"-tenanten har implisitt eierskap til alt usage som IKKE er
// attribuert til en navngitt tenant — derfor returnerer vi `null`.
// For navngitte tenants returnerer vi listen av front-id-er (UUID).
// Tom liste = tenant er kjent men har ingen fronts ennå (⇒ ingen usage).
export async function getTenantFrontIds(tenantId: string): Promise<string[] | null> {
  if (tenantId === PLATFORM_BILLING_DEFAULT_TENANT) return null;
  try {
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, "platform_tenant_fronts"))
      .limit(1);
    const raw = row?.value as unknown;
    const map = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, string[]> | null;
    const slugs = Array.isArray(map?.[tenantId]) ? map![tenantId] : [];
    if (slugs.length === 0) return [];
    const frontRows = await db
      .select({ id: fronts.id })
      .from(fronts)
      .where(inArray(fronts.slug, slugs));
    return frontRows.map((r) => r.id);
  } catch (err) {
    logger.warn(TAG, "getTenantFrontIds fallback", { tenantId, err: String(err) });
    return [];
  }
}

export async function measureUsage(
  periodStart: Date,
  periodEnd: Date,
  tenantId: string = PLATFORM_BILLING_DEFAULT_TENANT,
): Promise<UsageSnapshot> {
  const tenantFrontIds = await getTenantFrontIds(tenantId);
  // Navngitt tenant uten mappede fronts ⇒ null usage. Hindrer
  // dobbel-fakturering: bare default-tenanten plukker opp ikke-attribuert
  // forbruk.
  if (tenantFrontIds !== null && tenantFrontIds.length === 0) {
    return {
      periodStart, periodEnd,
      aiGenerations: 0, apiCalls: 0, emailsSent: 0, smsSent: 0,
      storageBytes: 0, activeUsers: 0,
    };
  }

  // For navngitte tenants: filtrer e-post/SMS via JOIN mot orders
  // (related_entity_type='order'). aiAuditLogs/apiRequestCounts/mediaAssets/users
  // har ikke front-attribusjon i skjemaet (verken kolonne eller relasjon),
  // så de aggregeres kun for default-tenanten — navngitte tenants får 0
  // til vi legger på front_id-kolonner og backfill (planlagt oppfølging).
  const isNamedTenant = tenantFrontIds !== null;

  // Task #2248 — for default-tenanten: ekskludér forbruk som er knyttet
  // til en front som eies av en navngitt tenant, for å unngå dobbel-
  // fakturering når både default og navngitt tenant kjører for samme
  // periode. Vi henter alle UUID-er som er mappet til en navngitt tenant
  // i system_settings.platform_tenant_fronts.
  let attributedFrontIds: string[] = [];
  if (!isNamedTenant) {
    try {
      const [row] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, "platform_tenant_fronts"))
        .limit(1);
      const raw = row?.value as unknown;
      const map = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown> | null;
      const slugs = new Set<string>();
      if (map && typeof map === "object") {
        for (const v of Object.values(map)) {
          if (Array.isArray(v)) for (const s of v) if (typeof s === "string") slugs.add(s);
        }
      }
      if (slugs.size > 0) {
        const frontRows = await db
          .select({ id: fronts.id })
          .from(fronts)
          .where(inArray(fronts.slug, Array.from(slugs)));
        attributedFrontIds = frontRows.map((r) => r.id);
      }
    } catch (err) {
      logger.warn(TAG, "default-tenant attribution lookup feilet", { err: String(err) });
    }
  }

  const defaultExclusionSql = attributedFrontIds.length > 0
    ? sql`(${communicationLogs.relatedEntityType} IS DISTINCT FROM 'order'
           OR ${communicationLogs.relatedEntityId} NOT IN
             (SELECT id FROM ${orders} WHERE ${inArray(orders.frontId, attributedFrontIds)}))`
    : sql`true`;

  const emailWhere = isNamedTenant
    ? and(
        eq(communicationLogs.channel, "email"),
        gte(communicationLogs.createdAt, periodStart),
        lt(communicationLogs.createdAt, periodEnd),
        eq(communicationLogs.relatedEntityType, "order"),
        sql`${communicationLogs.relatedEntityId} IN (SELECT id FROM ${orders} WHERE ${inArray(orders.frontId, tenantFrontIds!)})`,
      )
    : and(
        eq(communicationLogs.channel, "email"),
        gte(communicationLogs.createdAt, periodStart),
        lt(communicationLogs.createdAt, periodEnd),
        defaultExclusionSql,
      );
  const smsWhere = isNamedTenant
    ? and(
        eq(communicationLogs.channel, "sms"),
        gte(communicationLogs.createdAt, periodStart),
        lt(communicationLogs.createdAt, periodEnd),
        eq(communicationLogs.relatedEntityType, "order"),
        sql`${communicationLogs.relatedEntityId} IN (SELECT id FROM ${orders} WHERE ${inArray(orders.frontId, tenantFrontIds!)})`,
      )
    : and(
        eq(communicationLogs.channel, "sms"),
        gte(communicationLogs.createdAt, periodStart),
        lt(communicationLogs.createdAt, periodEnd),
        defaultExclusionSql,
      );

  const zero = Promise.resolve([{ c: 0, b: 0 }] as Array<{ c?: number; b?: number }>);
  const [aiRows, apiRows, emailRows, smsRows, storageRows, userRows] = await Promise.all([
    isNamedTenant
      ? zero
      : db
          .select({ c: sql<number>`count(*)::int` })
          .from(aiAuditLogs)
          .where(and(gte(aiAuditLogs.createdAt, periodStart), lt(aiAuditLogs.createdAt, periodEnd))),
    isNamedTenant
      ? zero
      : db
          .select({ c: sql<number>`coalesce(sum(${apiRequestCounts.count}), 0)::bigint` })
          .from(apiRequestCounts)
          .where(and(gte(apiRequestCounts.date, dateOnly(periodStart)), lt(apiRequestCounts.date, dateOnly(periodEnd)))),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(communicationLogs)
      .where(emailWhere),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(communicationLogs)
      .where(smsWhere),
    isNamedTenant
      ? zero
      : db
          .select({ b: sql<number>`coalesce(sum(${mediaAssets.size}), 0)::bigint` })
          .from(mediaAssets),
    isNamedTenant
      ? zero
      : db
          .select({ c: sql<number>`count(*)::int` })
          .from(users)
          .where(eq(users.active, true)),
  ]);
  return {
    periodStart,
    periodEnd,
    aiGenerations: Number(aiRows[0]?.c ?? 0),
    apiCalls: Number(apiRows[0]?.c ?? 0),
    emailsSent: Number(emailRows[0]?.c ?? 0),
    smsSent: Number(smsRows[0]?.c ?? 0),
    storageBytes: Number(storageRows[0]?.b ?? 0),
    activeUsers: Number(userRows[0]?.c ?? 0),
  };
}

// ===================================================================
// Linje-bygger.
// ===================================================================
export interface DraftLine {
  kind: "plan" | "overage" | "adjustment" | "discount";
  description: string;
  metric?: string;
  quantity: number;
  unitPriceOre: number;
  amountOre: number;
  vatRate: number;
  sortOrder: number;
}

export function buildLines(
  snapshot: UsageSnapshot,
  config: PlatformBillingConfig,
  periodLabel: string,
): DraftLine[] {
  const lines: DraftLine[] = [];
  lines.push({
    kind: "plan",
    description: `${config.basePlanName} ${periodLabel}`,
    quantity: 1,
    unitPriceOre: config.basePlanPriceOre,
    amountOre: config.basePlanPriceOre,
    vatRate: config.vatRate,
    sortOrder: 0,
  });
  const limits = config.usageLimits;
  const storageGb = Math.round((snapshot.storageBytes / (1024 * 1024 * 1024)) * 10) / 10;
  type Overage = { metric: string; description: string; used: number; limit: number | null; perUnitOre: number };
  const checks: Overage[] = [
    { metric: "ai_generations", description: "AI-forbruk over plan", used: snapshot.aiGenerations, limit: limits.aiGenerations, perUnitOre: config.aiOveragePerUnitOre },
    { metric: "api_calls", description: "API-kall over plan", used: snapshot.apiCalls, limit: limits.apiCalls, perUnitOre: config.apiOveragePerUnitOre },
    { metric: "sms", description: "SMS over plan", used: snapshot.smsSent, limit: limits.smsSent, perUnitOre: config.smsOveragePerUnitOre },
    { metric: "emails", description: "E-post over plan", used: snapshot.emailsSent, limit: limits.emailsSent, perUnitOre: config.emailOveragePerUnitOre },
    { metric: "storage_gb", description: "Lagring over plan (GB)", used: storageGb, limit: limits.storageGb, perUnitOre: config.storageOveragePerGbOre },
  ];
  let sort = 1;
  for (const c of checks) {
    if (c.limit == null || c.limit <= 0) continue;
    const overage = c.used - c.limit;
    if (overage <= 0) continue;
    const qty = Math.ceil(overage);
    lines.push({
      kind: "overage",
      description: c.description,
      metric: c.metric,
      quantity: qty,
      unitPriceOre: c.perUnitOre,
      amountOre: qty * c.perUnitOre,
      vatRate: config.vatRate,
      sortOrder: sort++,
    });
  }
  return lines;
}

// ===================================================================
// KID + faktura-nummer.
// ===================================================================
function mod10(input: string): string {
  const weights = [2, 1];
  let sum = 0;
  let wIdx = 0;
  for (let i = input.length - 1; i >= 0; i--) {
    const digit = parseInt(input.charAt(i), 10);
    const product = digit * weights[wIdx];
    sum += Math.floor(product / 10) + (product % 10);
    wIdx = (wIdx + 1) % weights.length;
  }
  const ctrl = (10 - (sum % 10)) % 10;
  return String(ctrl);
}

export function generateKid(invoiceNumber: string): string {
  const digits = invoiceNumber.replace(/\D/g, "");
  const padded = digits.padStart(8, "0");
  return padded + mod10(padded);
}

function formatInvoiceNumber(periodStart: Date, tenantId: string): string {
  const yyyy = periodStart.getUTCFullYear();
  const mm = String(periodStart.getUTCMonth() + 1).padStart(2, "0");
  if (tenantId === PLATFORM_BILLING_DEFAULT_TENANT) return `FAK-${yyyy}-${mm}`;
  const slug = tenantId.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8);
  return `FAK-${slug}-${yyyy}-${mm}`;
}

function formatPeriodLabel(periodStart: Date): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Des"];
  return `${months[periodStart.getUTCMonth()]} ${periodStart.getUTCFullYear()}`;
}

// ===================================================================
// Events
// ===================================================================
export async function recordInvoiceEvent(
  invoiceId: string,
  kind: string,
  message?: string | null,
  meta: Record<string, unknown> = {},
): Promise<void> {
  await ensurePlatformBillingTables();
  try {
    await db.insert(platformInvoiceEvents).values({
      invoiceId,
      kind,
      message: message ?? null,
      meta,
    });
  } catch (err) {
    logger.warn(TAG, "recordInvoiceEvent feilet", { err: String(err) });
  }
}

export async function listInvoiceEvents(invoiceId: string): Promise<PlatformInvoiceEvent[]> {
  await ensurePlatformBillingTables();
  return db
    .select()
    .from(platformInvoiceEvents)
    .where(eq(platformInvoiceEvents.invoiceId, invoiceId))
    .orderBy(platformInvoiceEvents.createdAt);
}

// ===================================================================
// createInvoiceForPeriod — idempotent på (tenantId, periodStart, periodEnd).
// ===================================================================
export interface CreatedInvoice {
  invoice: PlatformInvoice;
  lines: PlatformInvoiceLine[];
  snapshot: UsageSnapshot;
  created: boolean;
}

export interface CreateInvoiceOptions {
  config?: PlatformBillingConfig;
  now?: Date;
  tenantId?: string;
}

export async function createInvoiceForPeriod(
  periodStart: Date,
  periodEnd: Date,
  options: CreateInvoiceOptions = {},
): Promise<CreatedInvoice> {
  await ensurePlatformBillingTables();
  const tenantId = options.tenantId ?? PLATFORM_BILLING_DEFAULT_TENANT;

  const [existing] = await db
    .select()
    .from(platformInvoices)
    .where(and(
      eq(platformInvoices.tenantId, tenantId),
      eq(platformInvoices.periodStart, periodStart),
      eq(platformInvoices.periodEnd, periodEnd),
    ))
    .limit(1);
  if (existing) {
    const lines = await db
      .select()
      .from(platformInvoiceLines)
      .where(eq(platformInvoiceLines.invoiceId, existing.id))
      .orderBy(platformInvoiceLines.sortOrder);
    const snapshot = await measureUsage(periodStart, periodEnd, tenantId);
    return { invoice: existing, lines, snapshot, created: false };
  }

  const config = options.config ?? (await getPlatformBillingConfig());
  const snapshot = await measureUsage(periodStart, periodEnd, tenantId);
  const periodLabel = formatPeriodLabel(periodStart);
  const draftLines = buildLines(snapshot, config, periodLabel);
  const subtotalOre = draftLines.reduce((s, l) => s + l.amountOre, 0);
  const vatOre = Math.round((subtotalOre * config.vatRate) / 100);
  const totalOre = subtotalOre + vatOre;

  const invoiceNumber = formatInvoiceNumber(periodStart, tenantId);
  const kid = generateKid(invoiceNumber);
  const now = options.now ?? new Date();
  const dueAt = new Date(periodEnd.getTime() + config.paymentDueDays * 24 * 60 * 60 * 1000);

  // Task #2248 — fang UNIQUE-konflikter (parallel scheduler/manuell run)
  // og returner eksisterende faktura idempotent i stedet for å kaste.
  let inserted: PlatformInvoice;
  try {
    const [row] = await db
      .insert(platformInvoices)
      .values({
        tenantId,
        invoiceNumber,
        periodStart,
        periodEnd,
        subtotalOre,
        vatOre,
        totalOre,
        currency: "NOK",
        status: "issued",
        kid,
        dueAt,
        meta: {
          planCode: config.basePlanCode,
          vatRate: config.vatRate,
          generatedAt: now.toISOString(),
          periodLabel,
          tenantId,
        },
      })
      .returning();
    inserted = row;
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "23505") {
      const [conflict] = await db
        .select()
        .from(platformInvoices)
        .where(and(
          eq(platformInvoices.tenantId, tenantId),
          eq(platformInvoices.periodStart, periodStart),
          eq(platformInvoices.periodEnd, periodEnd),
        ))
        .limit(1);
      if (conflict) {
        const lines = await db
          .select()
          .from(platformInvoiceLines)
          .where(eq(platformInvoiceLines.invoiceId, conflict.id))
          .orderBy(platformInvoiceLines.sortOrder);
        return { invoice: conflict, lines, snapshot, created: false };
      }
    }
    throw err;
  }

  const insertedLines: PlatformInvoiceLine[] = [];
  for (const l of draftLines) {
    const [row] = await db
      .insert(platformInvoiceLines)
      .values({
        invoiceId: inserted.id,
        kind: l.kind,
        description: l.description,
        metric: l.metric ?? null,
        quantity: l.quantity,
        unitPriceOre: l.unitPriceOre,
        amountOre: l.amountOre,
        vatRate: l.vatRate,
        sortOrder: l.sortOrder,
      })
      .returning();
    insertedLines.push(row);
  }

  await db.insert(platformUsagePeriods).values({
    tenantId,
    periodStart,
    periodEnd,
    invoiceId: inserted.id,
    aiGenerations: snapshot.aiGenerations,
    apiCalls: snapshot.apiCalls,
    emailsSent: snapshot.emailsSent,
    smsSent: snapshot.smsSent,
    storageBytes: snapshot.storageBytes,
    activeUsers: snapshot.activeUsers,
  });

  await recordInvoiceEvent(inserted.id, "created", `Faktura ${invoiceNumber} opprettet (${periodLabel})`, {
    totalOre, tenantId, periodLabel,
  });
  await recordInvoiceEvent(inserted.id, "issued", `Status satt til 'issued'`, { dueAt: dueAt.toISOString() });

  logger.info(TAG, `Opprettet plattform-faktura ${invoiceNumber} (${formatPeriodLabel(periodStart)}) — total ${totalOre} øre`);
  return { invoice: inserted, lines: insertedLines, snapshot, created: true };
}

// ===================================================================
// Mark-paid.
// ===================================================================
export async function markInvoicePaid(invoiceId: string, reference: string | null = null): Promise<PlatformInvoice | null> {
  await ensurePlatformBillingTables();
  const now = new Date();
  const [updated] = await db
    .update(platformInvoices)
    .set({ status: "paid", paidAt: now, paidReference: reference, updatedAt: now })
    .where(eq(platformInvoices.id, invoiceId))
    .returning();
  if (updated) {
    await recordInvoiceEvent(invoiceId, "paid", `Markert betalt${reference ? ` (ref: ${reference})` : ""}`, {
      reference,
    });
  }
  return updated ?? null;
}

export async function markInvoiceNotified(invoiceId: string, recipients: string[]): Promise<void> {
  await ensurePlatformBillingTables();
  const now = new Date();
  await db
    .update(platformInvoices)
    .set({ notifiedAt: now, updatedAt: now })
    .where(eq(platformInvoices.id, invoiceId));
  await recordInvoiceEvent(invoiceId, "notified", `Sendt til ${recipients.length} mottaker(e)`, { recipients });
}

// ===================================================================
// List + get.
// ===================================================================
// `tenantId === "__all__"` ⇒ returnerer fakturaer for ALLE tenants
// (superadmin-vidd visning). Default = "default".
export const PLATFORM_BILLING_ALL_TENANTS = "__all__";
export async function listInvoices(tenantId?: string | null): Promise<PlatformInvoice[]> {
  await ensurePlatformBillingTables();
  const tid = tenantId ?? PLATFORM_BILLING_DEFAULT_TENANT;
  const q = db.select().from(platformInvoices);
  const filtered = tid === PLATFORM_BILLING_ALL_TENANTS
    ? q
    : q.where(eq(platformInvoices.tenantId, tid));
  return filtered.orderBy(sql`${platformInvoices.periodStart} DESC`);
}

export async function getInvoiceWithLines(id: string): Promise<{ invoice: PlatformInvoice; lines: PlatformInvoiceLine[]; events: PlatformInvoiceEvent[] } | null> {
  await ensurePlatformBillingTables();
  const [invoice] = await db
    .select()
    .from(platformInvoices)
    .where(eq(platformInvoices.id, id))
    .limit(1);
  if (!invoice) return null;
  const [lines, events] = await Promise.all([
    db
      .select()
      .from(platformInvoiceLines)
      .where(eq(platformInvoiceLines.invoiceId, id))
      .orderBy(platformInvoiceLines.sortOrder),
    listInvoiceEvents(id),
  ]);
  return { invoice, lines, events };
}

// ===================================================================
// PDF-rendering — enkel HTML som nettleser kan skrive ut til PDF.
// ===================================================================
export function renderInvoiceHtml(
  invoice: PlatformInvoice,
  lines: PlatformInvoiceLine[],
  brandName: string,
  brandUrl: string,
): string {
  const fmt = (ore: number) =>
    new Intl.NumberFormat("nb-NO", { style: "currency", currency: invoice.currency || "NOK" })
      .format(ore / 100);
  const periodStart = invoice.periodStart instanceof Date ? invoice.periodStart : new Date(invoice.periodStart);
  const periodEnd = invoice.periodEnd instanceof Date ? invoice.periodEnd : new Date(invoice.periodEnd);
  const dueAt = invoice.dueAt instanceof Date ? invoice.dueAt : invoice.dueAt ? new Date(invoice.dueAt) : null;
  const lineRows = lines.map((l) => `
    <tr>
      <td>${escapeHtml(l.description)}</td>
      <td style="text-align:right">${l.quantity}</td>
      <td style="text-align:right">${fmt(Number(l.unitPriceOre))}</td>
      <td style="text-align:right">${fmt(Number(l.amountOre))}</td>
    </tr>`).join("");
  return `<!doctype html><html lang="nb"><head><meta charset="utf-8" />
    <title>${escapeHtml(invoice.invoiceNumber)}</title>
    <style>
      body { font-family: -apple-system, system-ui, sans-serif; max-width: 760px; margin: 40px auto; color: #1a1a1a; }
      h1 { margin: 0 0 4px; font-size: 28px; }
      .muted { color: #666; }
      table { width: 100%; border-collapse: collapse; margin-top: 24px; }
      th, td { padding: 10px 8px; border-bottom: 1px solid #eee; font-size: 14px; }
      th { text-align: left; background: #fafafa; }
      .totals { margin-top: 16px; text-align: right; }
      .totals div { margin: 4px 0; }
      .totals strong { font-size: 18px; }
      .meta { display: flex; justify-content: space-between; margin-top: 24px; gap: 24px; font-size: 13px; }
      .meta div { flex: 1; }
    </style></head><body>
    <header>
      <h1>${escapeHtml(brandName)}</h1>
      <div class="muted">${escapeHtml(brandUrl)}</div>
    </header>
    <h2>Faktura ${escapeHtml(invoice.invoiceNumber)}</h2>
    <div class="meta">
      <div>
        <strong>Periode</strong><br>
        ${periodStart.toISOString().slice(0,10)} – ${periodEnd.toISOString().slice(0,10)}
      </div>
      <div>
        <strong>Forfaller</strong><br>
        ${dueAt ? dueAt.toISOString().slice(0,10) : "—"}
      </div>
      <div>
        <strong>KID</strong><br>
        ${escapeHtml(invoice.kid ?? "—")}
      </div>
      <div>
        <strong>Status</strong><br>
        ${escapeHtml(invoice.status)}
      </div>
    </div>
    <table>
      <thead><tr><th>Beskrivelse</th><th style="text-align:right">Ant.</th><th style="text-align:right">Pris</th><th style="text-align:right">Sum</th></tr></thead>
      <tbody>${lineRows}</tbody>
    </table>
    <div class="totals">
      <div>Subtotal: ${fmt(Number(invoice.subtotalOre))}</div>
      <div>MVA: ${fmt(Number(invoice.vatOre))}</div>
      <div><strong>Totalt: ${fmt(Number(invoice.totalOre))}</strong></div>
    </div>
  </body></html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

// ===================================================================
// Task #2250 — PDF-rendering via Puppeteer som rendrer den samme
// FakturaPdfMal-HTML-en som /api/admin/platform/invoices/:id/pdf
// genererer i nettleseren. Brukes av scheduler-utsendingen så
// PDF-vedlegget i e-posten ser identisk ut med admin-forhåndsvisningen.
// Faller tilbake til jsPDF-rendreren under hvis Puppeteer ikke kan
// starte (f.eks. manglende Chromium-binær i test-env).
// ===================================================================
export async function renderInvoicePdfViaPuppeteer(
  invoice: PlatformInvoice,
  lines: PlatformInvoiceLine[],
  brandName: string,
  brandUrl: string,
): Promise<Buffer> {
  const html = renderInvoiceHtml(invoice, lines, brandName, brandUrl);
  const puppeteer = await import("puppeteer");
  const browser = await puppeteer.default.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--single-process",
    ],
    timeout: 30000,
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 30000 });
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "16mm", right: "16mm", bottom: "16mm", left: "16mm" },
    });
    return Buffer.from(pdf);
  } finally {
    await browser.close().catch(() => undefined);
  }
}

// ===================================================================
// Reell PDF-rendering via jspdf — brukes av /pdf-endepunktet.
// ===================================================================
export async function renderInvoicePdf(
  invoice: PlatformInvoice,
  lines: PlatformInvoiceLine[],
  brandName: string,
  brandUrl: string,
): Promise<Buffer> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const fmt = (ore: number) =>
    new Intl.NumberFormat("nb-NO", { style: "currency", currency: invoice.currency || "NOK" })
      .format(ore / 100);
  const periodStart = invoice.periodStart instanceof Date ? invoice.periodStart : new Date(invoice.periodStart);
  const periodEnd = invoice.periodEnd instanceof Date ? invoice.periodEnd : new Date(invoice.periodEnd);
  const dueAt = invoice.dueAt instanceof Date ? invoice.dueAt : invoice.dueAt ? new Date(invoice.dueAt) : null;

  // Header
  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.text(brandName, 40, 60);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(120);
  doc.text(brandUrl, 40, 78);
  doc.setTextColor(0);

  // Title
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(`Faktura ${invoice.invoiceNumber}`, 40, 120);

  // Meta
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const meta: Array<[string, string]> = [
    ["Periode", `${periodStart.toISOString().slice(0, 10)} – ${periodEnd.toISOString().slice(0, 10)}`],
    ["Forfaller", dueAt ? dueAt.toISOString().slice(0, 10) : "—"],
    ["KID", invoice.kid ?? "—"],
    ["Status", invoice.status],
  ];
  let y = 150;
  for (const [k, v] of meta) {
    doc.setFont("helvetica", "bold");
    doc.text(k, 40, y);
    doc.setFont("helvetica", "normal");
    doc.text(v, 130, y);
    y += 16;
  }

  // Linjer-tabell
  y += 16;
  doc.setFillColor(245, 245, 245);
  doc.rect(40, y - 12, 515, 20, "F");
  doc.setFont("helvetica", "bold");
  doc.text("Beskrivelse", 48, y);
  doc.text("Ant.", 360, y, { align: "right" });
  doc.text("Pris", 440, y, { align: "right" });
  doc.text("Sum", 545, y, { align: "right" });
  y += 12;
  doc.setFont("helvetica", "normal");
  for (const l of lines) {
    y += 18;
    if (y > 770) { doc.addPage(); y = 60; }
    doc.text(l.description.slice(0, 60), 48, y);
    doc.text(String(l.quantity), 360, y, { align: "right" });
    doc.text(fmt(Number(l.unitPriceOre)), 440, y, { align: "right" });
    doc.text(fmt(Number(l.amountOre)), 545, y, { align: "right" });
  }

  // Totaler
  y += 36;
  doc.setDrawColor(220);
  doc.line(360, y - 18, 555, y - 18);
  doc.text(`Subtotal: ${fmt(Number(invoice.subtotalOre))}`, 545, y, { align: "right" });
  y += 16;
  doc.text(`MVA: ${fmt(Number(invoice.vatOre))}`, 545, y, { align: "right" });
  y += 18;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(`Totalt: ${fmt(Number(invoice.totalOre))}`, 545, y, { align: "right" });

  // Task #2387 — KID-QR for kvittering. Koder en strukturert
  // betalings-streng ("KID:..;AMT:..;CUR:..") som kan leses av
  // betalings-app-er. Plasseres nederst-venstre under totaler.
  if (invoice.kid) {
    try {
      const QRCode = (await import("qrcode")).default;
      const totalKr = (Number(invoice.totalOre) / 100).toFixed(2);
      const payload = `KID:${invoice.kid};AMT:${totalKr};CUR:${invoice.currency || "NOK"};REF:${invoice.invoiceNumber}`;
      const dataUrl = await QRCode.toDataURL(payload, { margin: 1, width: 200 });
      doc.addImage(dataUrl, "PNG", 40, y - 12, 110, 110);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(120);
      doc.text("Skann for å betale med KID", 40, y + 108);
      doc.setTextColor(0);
    } catch (err) {
      logger.warn(TAG, "QR render failed", { err: String(err) });
    }
  }

  const ab = doc.output("arraybuffer");
  return Buffer.from(ab);
}

// ===================================================================
// Tenant-registry — list kjente tenant-ider for periodisk loop.
// ===================================================================
export async function listKnownTenantIds(): Promise<string[]> {
  await ensurePlatformBillingTables();
  try {
    const rows = await db.execute<{ tenant_id: string }>(
      sql`SELECT DISTINCT tenant_id FROM platform_invoices`,
    );
    const arr = (rows as unknown as { rows?: { tenant_id: string }[] }).rows
      ?? (rows as unknown as { tenant_id: string }[]);
    const ids = new Set<string>([PLATFORM_BILLING_DEFAULT_TENANT]);
    for (const r of arr ?? []) {
      if (r?.tenant_id) ids.add(r.tenant_id);
    }
    // Tenant-konfig kan også ligge i system_settings.platform_tenants
    // som JSON-array. Sammenslå.
    try {
      const [row] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, "platform_tenants"))
        .limit(1);
      const raw = row?.value as unknown;
      const list = Array.isArray(raw) ? raw : (typeof raw === "string" ? JSON.parse(raw) : []);
      for (const t of list as unknown[]) {
        if (typeof t === "string" && t.trim()) ids.add(t.trim());
      }
    } catch { /* best-effort */ }
    // Task #2248 — også hente nøkler fra platform_tenant_fronts-mappingen
    // slik at nye tenants kommer med på første kjøring uten manuell
    // registrering i platform_tenants.
    try {
      const [row] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, "platform_tenant_fronts"))
        .limit(1);
      const raw = row?.value as unknown;
      const map = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown> | null;
      if (map && typeof map === "object") {
        for (const k of Object.keys(map)) {
          if (k && k.trim()) ids.add(k.trim());
        }
      }
    } catch { /* best-effort */ }
    return Array.from(ids);
  } catch (err) {
    logger.warn(TAG, "listKnownTenantIds fallback", { err: String(err) });
    return [PLATFORM_BILLING_DEFAULT_TENANT];
  }
}
