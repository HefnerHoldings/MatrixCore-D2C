// Storage layer for the internal subscription engine v1.
// See docs/subscription-engine-v1.md.

import { db } from "../db";
import { eq, and, lte, desc, asc, isNull, or, gte, lt, sql, inArray, ilike } from "drizzle-orm";
import {
  type Subscription, type InsertSubscription, type UpdateSubscription, subscriptions,
  type SubscriptionPlan, type InsertSubscriptionPlan, subscriptionPlans,
  type SubscriptionPlanPhase, type InsertSubscriptionPlanPhase, subscriptionPlanPhases,
  type LoyaltyTier, type InsertLoyaltyTier, loyaltyTiers,
    type SubscriptionPlanTemplate, type InsertSubscriptionPlanTemplate, subscriptionPlanTemplates,
  type MultiSubscriptionDiscountRule, type InsertMultiSubscriptionDiscountRule, multiSubscriptionDiscountRules,
type SubscriptionEvent, type InsertSubscriptionEvent, subscriptionEvents,
  type Order, type InsertOrder, orders,
  type InsertOrderItem, orderItems,
  subscriptionRenewalKeys,
  type RenewalRun, type InsertRenewalRun, renewalRuns,
  customers,
  subscriptionCancellationResponses,
} from "@shared/schema";
import { assertSubscriptionMetadata } from "@shared/schema/subscription-metadata";

// Task #1868 — sentral write-time validering. Kalles fra alle veier som
// skriver `subscriptions.metadata` (storage-mutators + create-from-order).
// Caster `ZodError` som routes-laget oversetter til 400 — slik at en
// Vipps-rad uten agreementId aldri kan persisteres i utgangspunktet,
// uavhengig av om den kommer fra admin-API, PSP-callback eller intern
// migrasjon. Tom metadata håndteres som `none`-PSP via skjemaet.
function validateMetadataIfPresent(data: { metadata?: unknown } | undefined | null): void {
  if (!data || data.metadata === undefined) return;
  if (data.metadata === null) return;
  // Tom payload = legacy/none — skjemaet aksepterer { psp: 'none' } men
  // tillater ikke en bar `{}`. Vi normaliserer til `none`-varianten her
  // så caller ikke trenger å huske det.
  if (typeof data.metadata === "object" && Object.keys(data.metadata as object).length === 0) {
    (data as { metadata: unknown }).metadata = { psp: "none" };
    return;
  }
  assertSubscriptionMetadata(data.metadata);
}

// ----- plans -----

export async function listSubscriptionPlans(): Promise<SubscriptionPlan[]> {
  return db.select().from(subscriptionPlans).orderBy(desc(subscriptionPlans.createdAt));
}

export async function getSubscriptionPlan(id: string): Promise<SubscriptionPlan | undefined> {
  const [plan] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, id));
  return plan;
}

export async function getSubscriptionPlanBySlug(slug: string): Promise<SubscriptionPlan | undefined> {
  const [plan] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.slug, slug));
  return plan;
}

export async function createSubscriptionPlan(data: InsertSubscriptionPlan): Promise<SubscriptionPlan> {
  const [created] = await db.insert(subscriptionPlans).values(data).returning();
  return created;
}

export async function updateSubscriptionPlan(id: string, data: Partial<InsertSubscriptionPlan>): Promise<SubscriptionPlan | undefined> {
  const [updated] = await db.update(subscriptionPlans).set({ ...data, updatedAt: new Date() }).where(eq(subscriptionPlans.id, id)).returning();
  return updated;
}

export async function deleteSubscriptionPlan(id: string): Promise<boolean> {
  const result = await db.delete(subscriptionPlans).where(eq(subscriptionPlans.id, id)).returning({ id: subscriptionPlans.id });
  return result.length > 0;
}

// ----- phases -----

export async function listPlanPhases(planId: string): Promise<SubscriptionPlanPhase[]> {
  return db.select().from(subscriptionPlanPhases)
    .where(eq(subscriptionPlanPhases.planId, planId))
    .orderBy(asc(subscriptionPlanPhases.sequence));
}

export async function createPlanPhase(data: InsertSubscriptionPlanPhase): Promise<SubscriptionPlanPhase> {
  const [created] = await db.insert(subscriptionPlanPhases).values(data).returning();
  return created;
}

export async function replacePlanPhases(planId: string, phases: Omit<InsertSubscriptionPlanPhase, "planId">[]): Promise<SubscriptionPlanPhase[]> {
  return db.transaction(async (tx) => {
    await tx.delete(subscriptionPlanPhases).where(eq(subscriptionPlanPhases.planId, planId));
    if (phases.length === 0) return [];
    return tx.insert(subscriptionPlanPhases).values(phases.map(p => ({ ...p, planId }))).returning();
  });
}

export async function deletePlanPhase(id: string): Promise<boolean> {
  const result = await db.delete(subscriptionPlanPhases).where(eq(subscriptionPlanPhases.id, id)).returning({ id: subscriptionPlanPhases.id });
  return result.length > 0;
}

// ----- loyalty tiers -----

export async function listLoyaltyTiers(planId: string): Promise<LoyaltyTier[]> {
  return db.select().from(loyaltyTiers)
    .where(eq(loyaltyTiers.planId, planId))
    .orderBy(asc(loyaltyTiers.sequence));
}

export async function createLoyaltyTier(data: InsertLoyaltyTier): Promise<LoyaltyTier> {
  const [created] = await db.insert(loyaltyTiers).values(data).returning();
  return created;
}

export async function replaceLoyaltyTiers(planId: string, tiers: Omit<InsertLoyaltyTier, "planId">[]): Promise<LoyaltyTier[]> {
  return db.transaction(async (tx) => {
    await tx.delete(loyaltyTiers).where(eq(loyaltyTiers.planId, planId));
    if (tiers.length === 0) return [];
    return tx.insert(loyaltyTiers).values(tiers.map(t => ({ ...t, planId }))).returning();
  });
}

export async function deleteLoyaltyTier(id: string): Promise<boolean> {
  const result = await db.delete(loyaltyTiers).where(eq(loyaltyTiers.id, id)).returning({ id: loyaltyTiers.id });
  return result.length > 0;
}

// Aggregate active-subscription counts per plan. Used by the admin
// plan-editor to (a) display "antall aktive" in the listevisning og
// (b) blokkere sletting når en plan har aktive abonnementer. We treat
// 'active', 'paused' og 'on-hold' som "i bruk" — alle disse vil bli
// rammet av en plan-sletting fordi planId er en FK.
export async function countActiveSubscriptionsByPlan(): Promise<Record<string, number>> {
  const rows = await db
    .select({
      planId: subscriptions.planId,
      count: sql<number>`count(*)::int`,
    })
    .from(subscriptions)
    .where(and(
      eq(subscriptions.engine, "internal"),
      inArray(subscriptions.status, ["active", "paused", "on-hold", "pending-cancel"]),
    ))
    .groupBy(subscriptions.planId);
  const result: Record<string, number> = {};
  for (const row of rows) {
    if (row.planId) result[row.planId] = row.count;
  }
  return result;
}

export async function countActiveSubscriptionsForPlan(planId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(subscriptions)
    .where(and(
      eq(subscriptions.planId, planId),
      eq(subscriptions.engine, "internal"),
      inArray(subscriptions.status, ["active", "paused", "on-hold", "pending-cancel"]),
    ));
  return row?.count ?? 0;
}

// ----- subscriptions (admin queries) -----

export async function listSubscriptions(options?: { engine?: string; status?: string; planId?: string; limit?: number }): Promise<Subscription[]> {
  const conds = [];
  if (options?.engine) conds.push(eq(subscriptions.engine, options.engine));
  if (options?.status) conds.push(eq(subscriptions.status, options.status));
  if (options?.planId) conds.push(eq(subscriptions.planId, options.planId));
  const q = db.select().from(subscriptions);
  if (conds.length > 0) {
    return q.where(and(...conds)).orderBy(desc(subscriptions.createdAt)).limit(options?.limit || 100);
  }
  return q.orderBy(desc(subscriptions.createdAt)).limit(options?.limit || 100);
}

// Task #384 — Pure helper: gjør om "neste-fornying-vindu"-filteret fra UI-en
// til et tidsintervall som kan brukes mot `next_billing_at`. Returnerer null
// for ukjent eller manglende vindu. Eksportert separat for å være lett å
// regresjonsteste uten DB.
export type NextWindow = "today" | "next7" | "next30" | "overdue";

export interface NextWindowRange {
  // Inkluderende start (>=) på filteret. Null betyr ingen nedre grense
  // (brukes for "overdue" der vi vil ha alt før now).
  start: Date | null;
  // Eksklusiv slutt (<). Null betyr ingen øvre grense.
  end: Date | null;
}

export function buildNextWindowRange(window: NextWindow | undefined | null, now: Date): NextWindowRange | null {
  if (!window) return null;
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startOfTomorrow = new Date(startOfToday);
  startOfTomorrow.setUTCDate(startOfTomorrow.getUTCDate() + 1);
  switch (window) {
    case "today":
      return { start: startOfToday, end: startOfTomorrow };
    case "next7": {
      const end = new Date(startOfToday);
      end.setUTCDate(end.getUTCDate() + 8); // inkluder dag 0..7
      return { start: startOfToday, end };
    }
    case "next30": {
      const end = new Date(startOfToday);
      end.setUTCDate(end.getUTCDate() + 31);
      return { start: startOfToday, end };
    }
    case "overdue":
      return { start: null, end: startOfToday };
    default:
      return null;
  }
}

// Task #384 — Pure helper: parse + clamp paginering- og filter-paramene fra
// `req.query`. Eksportert for unit-testing uten å trenge en Express-app.
export interface AdminListParams {
  status?: string;
  planId?: string;
  search?: string;
  nextWindow?: NextWindow;
  limit: number;
  offset: number;
}

const VALID_STATUSES = new Set(["active", "paused", "on-hold", "pending-cancel", "cancelled", "expired"]);
const VALID_WINDOWS: ReadonlySet<NextWindow> = new Set(["today", "next7", "next30", "overdue"] as NextWindow[]);

export function normalizeAdminListParams(query: Record<string, unknown>): AdminListParams {
  const pickStr = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const limitRaw = Number.parseInt(String(query.limit ?? "25"), 10);
  const offsetRaw = Number.parseInt(String(query.offset ?? "0"), 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 25;
  const offset = Number.isFinite(offsetRaw) ? Math.max(offsetRaw, 0) : 0;
  const status = pickStr(query.status);
  const planId = pickStr(query.planId);
  const search = pickStr(query.search);
  const nextWindowRaw = pickStr(query.nextWindow);
  const nextWindow = nextWindowRaw && VALID_WINDOWS.has(nextWindowRaw as NextWindow)
    ? (nextWindowRaw as NextWindow)
    : undefined;
  return {
    status: status && VALID_STATUSES.has(status) ? status : undefined,
    planId,
    search,
    nextWindow,
    limit,
    offset,
  };
}

// Task #384 — Hent paginert admin-liste over abonnementer joinet med
// kunde-info (navn, e-post, telefon, RFM). Returnerer både rader og total
// for paginerings-UI.
export interface AdminSubscriptionRow {
  id: string;
  status: string;
  cancelAtPeriodEnd: boolean | null;
  cancelledDate: Date | null;
  nextBillingAt: Date | null;
  recurringAmount: number | null;
  billingPeriod: string | null;
  totalRenewals: number | null;
  engine: string;
  planId: string | null;
  startDate: Date | null;
  updatedAt: Date | null;
  createdAt: Date | null;
  customerId: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  rfmSegment: string | null;
  clv: number | null;
}

export interface AdminSubscriptionsPage {
  rows: AdminSubscriptionRow[];
  total: number;
  limit: number;
  offset: number;
}

export async function listSubscriptionsForAdmin(
  params: AdminListParams & { engine?: string; now?: Date },
): Promise<AdminSubscriptionsPage> {
  const conds = [] as ReturnType<typeof eq>[];
  if (params.engine) conds.push(eq(subscriptions.engine, params.engine));
  if (params.status) conds.push(eq(subscriptions.status, params.status));
  if (params.planId) conds.push(eq(subscriptions.planId, params.planId));
  if (params.search) {
    const term = `%${params.search.replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
    conds.push(or(
      ilike(customers.firstName, term),
      ilike(customers.lastName, term),
      ilike(customers.email, term),
      ilike(customers.phone, term),
      ilike(subscriptions.phone, term),
      sql`(${customers.firstName} || ' ' || ${customers.lastName}) ILIKE ${term}`,
    )!);
  }
  const range = buildNextWindowRange(params.nextWindow, params.now ?? new Date());
  if (range) {
    if (range.start && range.end) {
      conds.push(and(gte(subscriptions.nextBillingAt, range.start), lt(subscriptions.nextBillingAt, range.end))!);
    } else if (range.end) {
      conds.push(and(lt(subscriptions.nextBillingAt, range.end), inArray(subscriptions.status, ["active", "on-hold"]))!);
    } else if (range.start) {
      conds.push(gte(subscriptions.nextBillingAt, range.start));
    }
  }

  const whereExpr = conds.length > 0 ? and(...conds) : undefined;

  const baseRowsQ = db.select({
    id: subscriptions.id,
    status: subscriptions.status,
    cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
    cancelledDate: subscriptions.cancelledDate,
    nextBillingAt: subscriptions.nextBillingAt,
    recurringAmount: subscriptions.recurringAmount,
    billingPeriod: subscriptions.billingPeriod,
    totalRenewals: subscriptions.totalRenewals,
    engine: subscriptions.engine,
    planId: subscriptions.planId,
    startDate: subscriptions.startDate,
    updatedAt: subscriptions.updatedAt,
    createdAt: subscriptions.createdAt,
    customerId: customers.id,
    firstName: customers.firstName,
    lastName: customers.lastName,
    email: customers.email,
    phone: customers.phone,
    rfmSegment: customers.rfmSegment,
    clv: customers.clv,
    hasSurvey: sql<boolean>`(${subscriptionCancellationResponses.id} IS NOT NULL)`,
    surveyReason: subscriptionCancellationResponses.reason,
  })
    .from(subscriptions)
    .leftJoin(customers, eq(customers.id, subscriptions.customerId))
    .leftJoin(
      subscriptionCancellationResponses,
      eq(subscriptionCancellationResponses.subscriptionId, subscriptions.id),
    );

  const rowsQ = whereExpr ? baseRowsQ.where(whereExpr) : baseRowsQ;
  const rows = await rowsQ
    .orderBy(desc(subscriptions.updatedAt))
    .limit(params.limit)
    .offset(params.offset);

  const baseCountQ = db.select({ value: sql<number>`count(*)::int` })
    .from(subscriptions)
    .leftJoin(customers, eq(customers.id, subscriptions.customerId));
  const countQ = whereExpr ? baseCountQ.where(whereExpr) : baseCountQ;
  const [countRow] = await countQ;

  return {
    rows: rows as AdminSubscriptionRow[],
    total: countRow?.value ?? 0,
    limit: params.limit,
    offset: params.offset,
  };
}

export async function getSubscription(id: string): Promise<Subscription | undefined> {
  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.id, id));
  return sub;
}

export async function updateSubscription(id: string, data: UpdateSubscription): Promise<Subscription | undefined> {
  validateMetadataIfPresent(data as { metadata?: unknown });
  const [updated] = await db.update(subscriptions).set({ ...data, updatedAt: new Date() }).where(eq(subscriptions.id, id)).returning();
  return updated;
}

// Task #1868 — atomisk oppdatering + audit-event i én transaksjon. Bruker
// fra `subscription-actions.ts` så pause/resume/cancel/swap aldri kan
// commite halve endringer hvis prosessen krasjer mellom UPDATE og INSERT.
export async function updateSubscriptionWithEvent(
  id: string,
  updates: UpdateSubscription,
  event: Omit<InsertSubscriptionEvent, "subscriptionId">,
): Promise<Subscription | undefined> {
  validateMetadataIfPresent(updates as { metadata?: unknown });
  return db.transaction(async (tx) => {
    const [updated] = await tx.update(subscriptions)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(subscriptions.id, id))
      .returning();
    if (!updated) return undefined;
    await tx.insert(subscriptionEvents).values({ ...event, subscriptionId: id });
    return updated;
  });
}

// Task #1868 — én aggregert SQL for plan-listen: leser alle planer +
// telt antall aktive abos via LEFT JOIN GROUP BY i ett kall, og henter
// alle phases/loyalty-tiers i to batch-queries (én pr. tabell). Erstatter
// tidligere N+1 (Promise.all over hver plan).
export interface SubscriptionPlanListRow extends SubscriptionPlan {
  activeSubscriptionsCount: number;
  phases: SubscriptionPlanPhase[];
  loyaltyTiers: LoyaltyTier[];
}

export async function listSubscriptionPlansWithCounts(): Promise<SubscriptionPlanListRow[]> {
  const planRows = await db
    .select({
      plan: subscriptionPlans,
      activeSubscriptionsCount: sql<number>`coalesce(count(${subscriptions.id}) filter (where ${subscriptions.engine} = 'internal' and ${subscriptions.status} in ('active','paused','on-hold','pending-cancel')), 0)::int`,
    })
    .from(subscriptionPlans)
    .leftJoin(subscriptions, eq(subscriptions.planId, subscriptionPlans.id))
    .groupBy(subscriptionPlans.id)
    .orderBy(desc(subscriptionPlans.createdAt));

  if (planRows.length === 0) return [];

  const planIds = planRows.map((r) => r.plan.id);
  const [phaseRows, tierRows] = await Promise.all([
    db.select().from(subscriptionPlanPhases)
      .where(inArray(subscriptionPlanPhases.planId, planIds))
      .orderBy(asc(subscriptionPlanPhases.sequence)),
    db.select().from(loyaltyTiers)
      .where(inArray(loyaltyTiers.planId, planIds))
      .orderBy(asc(loyaltyTiers.sequence)),
  ]);

  const phasesByPlan = new Map<string, SubscriptionPlanPhase[]>();
  for (const p of phaseRows) {
    const arr = phasesByPlan.get(p.planId) ?? [];
    arr.push(p);
    phasesByPlan.set(p.planId, arr);
  }
  const tiersByPlan = new Map<string, LoyaltyTier[]>();
  for (const t of tierRows) {
    const arr = tiersByPlan.get(t.planId) ?? [];
    arr.push(t);
    tiersByPlan.set(t.planId, arr);
  }

  return planRows.map((r) => ({
    ...r.plan,
    activeSubscriptionsCount: r.activeSubscriptionsCount,
    phases: phasesByPlan.get(r.plan.id) ?? [],
    loyaltyTiers: tiersByPlan.get(r.plan.id) ?? [],
  }));
}

// Task #1868 — Streamet eksport. Henter abonnements-rader i sider på 500,
// joiner inn kunde-info, og yielder rad-for-rad slik at routes-laget kan
// `res.write(...)` direkte uten å laste hele resultatet i minnet.
export async function* streamSubscriptionsForExport(
  params: AdminListParams & { engine?: string; now?: Date; frontId?: string | null },
): AsyncGenerator<AdminSubscriptionRow> {
  const conds = [] as ReturnType<typeof eq>[];
  if (params.engine) conds.push(eq(subscriptions.engine, params.engine));
  if (params.status) conds.push(eq(subscriptions.status, params.status));
  if (params.planId) conds.push(eq(subscriptions.planId, params.planId));
  if (params.frontId) conds.push(eq(subscriptions.frontId, params.frontId));
  if (params.search) {
    const term = `%${params.search.replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
    conds.push(or(
      ilike(customers.firstName, term),
      ilike(customers.lastName, term),
      ilike(customers.email, term),
      ilike(customers.phone, term),
      ilike(subscriptions.phone, term),
      sql`(${customers.firstName} || ' ' || ${customers.lastName}) ILIKE ${term}`,
    )!);
  }
  const range = buildNextWindowRange(params.nextWindow, params.now ?? new Date());
  if (range) {
    if (range.start && range.end) {
      conds.push(and(gte(subscriptions.nextBillingAt, range.start), lt(subscriptions.nextBillingAt, range.end))!);
    } else if (range.end) {
      conds.push(and(lt(subscriptions.nextBillingAt, range.end), inArray(subscriptions.status, ["active", "on-hold"]))!);
    } else if (range.start) {
      conds.push(gte(subscriptions.nextBillingAt, range.start));
    }
  }
  const whereExpr = conds.length > 0 ? and(...conds) : undefined;

  const PAGE = 500;
  const HARD_CAP = 50_000;
  let offset = 0;
  let yielded = 0;
  while (yielded < HARD_CAP) {
    const baseQ = db.select({
      id: subscriptions.id,
      status: subscriptions.status,
      cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
      cancelledDate: subscriptions.cancelledDate,
      nextBillingAt: subscriptions.nextBillingAt,
      recurringAmount: subscriptions.recurringAmount,
      billingPeriod: subscriptions.billingPeriod,
      totalRenewals: subscriptions.totalRenewals,
      engine: subscriptions.engine,
      planId: subscriptions.planId,
      startDate: subscriptions.startDate,
      updatedAt: subscriptions.updatedAt,
      createdAt: subscriptions.createdAt,
      customerId: customers.id,
      firstName: customers.firstName,
      lastName: customers.lastName,
      email: customers.email,
      phone: customers.phone,
      rfmSegment: customers.rfmSegment,
      clv: customers.clv,
    })
      .from(subscriptions)
      .leftJoin(customers, eq(customers.id, subscriptions.customerId));
    const q = whereExpr ? baseQ.where(whereExpr) : baseQ;
    const rows = await q.orderBy(desc(subscriptions.updatedAt)).limit(PAGE).offset(offset);
    if (rows.length === 0) break;
    for (const row of rows) {
      yield row as AdminSubscriptionRow;
      yielded++;
      if (yielded >= HARD_CAP) return;
    }
    if (rows.length < PAGE) break;
    offset += rows.length;
  }
}

// Compute the next billing date for a cycle config relative to a base date.
export function computeNextBillingAt(base: Date, unit: string, value: number): Date {
  const d = new Date(base);
  const v = Math.max(1, value | 0);
  switch (unit) {
    case "day": d.setUTCDate(d.getUTCDate() + v); break;
    case "week": d.setUTCDate(d.getUTCDate() + v * 7); break;
    case "month": d.setUTCMonth(d.getUTCMonth() + v); break;
    case "year": d.setUTCFullYear(d.getUTCFullYear() + v); break;
    default: d.setUTCMonth(d.getUTCMonth() + v); break;
  }
  return d;
}

// Create an internal subscription tied to an existing order. This is what the
// checkout integration calls when a planSlug is present in the order payload.
// When `subscriptionCampaignId` is provided (task #194) it's stored on both
// the subscription and the parent order so renewals can inherit it. When
// `startPhaseId` is provided it's persisted on the subscription so the
// renewal pricing engine begins phase walking from that phase (skipping any
// earlier ones).
//
// When `tx` is supplied the writes execute inside the caller's transaction
// so order + items + subscription can be atomic (used by
// `createOrderWithSubscription` below). When omitted the function opens its
// own transaction, preserving backwards compatibility.
export async function createSubscriptionFromOrder(args: {
  plan: SubscriptionPlan;
  order: Order;
  customerId: string | null;
  subscriptionCampaignId?: string | null;
  startPhaseId?: string | null;
  // Task #1868 — Valgfri PSP-metadata satt ved opprettelse (Vipps callback
  // setter agreementId her). Valideres mot diskriminert union før insert
  // — manglende agreementId for Vipps gir ZodError som routes-laget
  // returnerer som 400.
  metadata?: unknown;
  tx?: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
}): Promise<Subscription> {
  const { plan, order, customerId, subscriptionCampaignId = null, startPhaseId = null, metadata, tx: outerTx } = args;
  const validatedMetadata = metadata !== undefined
    ? assertSubscriptionMetadata(metadata)
    : undefined;
  const startDate = order.createdAt ?? new Date();
  const nextBillingAt = computeNextBillingAt(startDate, plan.cycleFrequencyUnit, plan.cycleFrequencyValue);

  // Task #1866: Nye abonnement pinnes til nyeste plan-versjon. Hvis planen
  // (mot formodning) ikke har noen versjon ennå, freezes en v1 nå slik at
  // renewal-resolveren alltid finner et snapshot. Bevarer grandfathering-
  // kontrakten: et eksisterende abo bytter aldri versjon uten eksplisitt
  // migrate-kall.
  let pinnedVersion = await getLatestSubscriptionPlanVersion(plan.id);
  if (!pinnedVersion) {
    pinnedVersion = await createSubscriptionPlanVersionSnapshot(plan.id, {
      notes: "Auto-snapshot ved første abo (Task #1866)",
      createdBy: "system",
    });
  }

  const run = async (tx: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0]): Promise<Subscription> => {
    const [created] = await tx.insert(subscriptions).values({
      customerId,
      phone: order.phone,
      status: "active",
      startDate,
      nextPaymentDate: nextBillingAt,
      billingPeriod: plan.cycleFrequencyUnit,
      billingInterval: plan.cycleFrequencyValue,
      totalRenewals: 0,
      recurringAmount: plan.basePriceOre,
      engine: "internal",
      planId: plan.id,
      planVersionId: pinnedVersion.id,
      sourceOrderId: order.id,
      cycleFrequencyUnit: plan.cycleFrequencyUnit,
      cycleFrequencyValue: plan.cycleFrequencyValue,
      quantityPerDelivery: plan.quantityPerDelivery,
      currentCycleNumber: 0,
      nextBillingAt,
      cancelAtPeriodEnd: false,
      subscriptionCampaignId,
      startPhaseId,
      ...(validatedMetadata !== undefined ? { metadata: validatedMetadata } : {}),
    }).returning();

    // Tag the parent order so the chain is queryable in both directions.
    // Also persist subscriptionCampaignId so renewals inherit it via the
    // parent order copy below in `recordRenewalOrder`.
    await tx.update(orders)
      .set({
        subscriptionId: created.id,
        sourceKind: "new",
        ...(subscriptionCampaignId ? { subscriptionCampaignId } : {}),
      })
      .where(eq(orders.id, order.id));

    await tx.insert(subscriptionEvents).values({
      subscriptionId: created.id,
      kind: "subscription_created",
      payload: { planId: plan.id, planSlug: plan.slug, sourceOrderId: order.id, subscriptionCampaignId, startPhaseId },
      actor: "system",
    });

    return created;
  };

  if (outerTx) return run(outerTx);
  return db.transaction(run);
}

/**
 * Atomically create the order, its order_items snapshot, and (optionally)
 * the internal subscription that owns it — all inside a single DB
 * transaction. Either everything commits or nothing does, so a
 * subscription failure can never leave a stranded order behind.
 *
 * Used by `POST /api/order/create` whenever a campaign offer or explicit
 * plan slug was attached to the request. Non-subscription orders continue
 * to use `createOrder` + `createOrderItems` directly.
 */
export async function createOrderWithSubscription(args: {
  order: InsertOrder;
  items: Omit<InsertOrderItem, "orderId">[];
  subscription?: {
    plan: SubscriptionPlan;
    customerId: string | null;
    subscriptionCampaignId?: string | null;
    startPhaseId?: string | null;
  } | null;
  // Atomisk gavekort-debet i samme tx som ordre+abo. Hvis
  // satt: redeemGiftCardInTx kalles inne i tx-en så kort, ordre og
  // ledger-rad enten alle committes eller alle rulles tilbake.
  giftCardRedemption?: {
    code: string;
    amountOre: number;
    frontId: string | null;
    customerId?: string | null;
    performedBy?: string | null;
    note?: string | null;
  } | null;
}): Promise<{ order: Order; subscription: Subscription | null }> {
  return db.transaction(async (tx) => {
    const [createdOrder] = await tx.insert(orders).values(args.order as any).returning();
    if (args.items.length > 0) {
      await tx.insert(orderItems).values(args.items.map(i => ({ ...i, orderId: createdOrder.id } as any)));
    }
    let createdSub: Subscription | null = null;
    if (args.subscription) {
      createdSub = await createSubscriptionFromOrder({
        plan: args.subscription.plan,
        order: createdOrder,
        customerId: args.subscription.customerId,
        subscriptionCampaignId: args.subscription.subscriptionCampaignId ?? null,
        startPhaseId: args.subscription.startPhaseId ?? null,
        tx,
      });
    }
    if (args.giftCardRedemption) {
      const { redeemGiftCardInTx } = await import("../services/gift-card-balance-service");
      await redeemGiftCardInTx(tx, {
        code: args.giftCardRedemption.code,
        amountOre: args.giftCardRedemption.amountOre,
        frontId: args.giftCardRedemption.frontId,
        customerId: args.giftCardRedemption.customerId ?? null,
        orderId: createdOrder.id,
        performedBy: args.giftCardRedemption.performedBy ?? null,
        note: args.giftCardRedemption.note ?? "Innløst i kassen",
      });
    }
    return { order: createdOrder, subscription: createdSub };
  });
}

// Find subscriptions whose next billing date has passed and are eligible
// for renewal. Skips paused / cancelled / completed.
export async function findDueSubscriptions(now: Date, limit = 100): Promise<Subscription[]> {
  return db.select().from(subscriptions)
    .where(and(
      eq(subscriptions.engine, "internal"),
      eq(subscriptions.status, "active"),
      lte(subscriptions.nextBillingAt, now),
    ))
    .orderBy(asc(subscriptions.nextBillingAt))
    .limit(limit);
}

// Resume any paused subscriptions whose `pausedUntil` has elapsed. Used by
// the renewal scheduler to pick them up on the next pass.
export async function resumeExpiredPauses(now: Date): Promise<number> {
  const rows = await db.update(subscriptions).set({
    status: "active",
    pausedUntil: null,
    updatedAt: new Date(),
  })
    .where(and(
      eq(subscriptions.engine, "internal"),
      eq(subscriptions.status, "paused"),
      lte(subscriptions.pausedUntil, now),
    ))
    .returning({ id: subscriptions.id });
  return rows.length;
}

// ----- events / audit log -----

export async function recordSubscriptionEvent(data: InsertSubscriptionEvent): Promise<SubscriptionEvent> {
  const [created] = await db.insert(subscriptionEvents).values(data).returning();
  return created;
}

export async function listSubscriptionEvents(subscriptionId: string, limit = 100): Promise<SubscriptionEvent[]> {
  return db.select().from(subscriptionEvents)
    .where(eq(subscriptionEvents.subscriptionId, subscriptionId))
    .orderBy(desc(subscriptionEvents.createdAt))
    .limit(limit);
}

// ----- renewal runs (Task #387) -----
//
// Hver gang fornyelses-jobben kjøres logger vi en rad så kundeservice kan
// se i admin når jobben sist gikk og hva utfallet ble.

export async function recordRenewalRun(data: InsertRenewalRun): Promise<RenewalRun> {
  const [created] = await db.insert(renewalRuns).values(data).returning();
  return created;
}

export async function listRenewalRuns(limit = 20): Promise<RenewalRun[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit) || 20));
  return db.select().from(renewalRuns)
    .orderBy(desc(renewalRuns.startedAt))
    .limit(safeLimit);
}

export async function getLastRenewalRun(): Promise<RenewalRun | undefined> {
  const [last] = await db.select().from(renewalRuns)
    .where(eq(renewalRuns.dryRun, false))
    .orderBy(desc(renewalRuns.startedAt))
    .limit(1);
  return last;
}

// ----- renewal recording -----

// Atomic renewal step. Inserts an idempotency key first (subId, cycleNumber);
// if that conflicts, returns null and we know another worker is on it.
// Otherwise creates the order + order_items, advances the subscription
// pointers, logs an event, and returns the new order.
export async function recordRenewalOrder(args: {
  subscription: Subscription;
  parentOrder: Order;
  unitPrice: number;
  quantity: number;
  productName: string;
  productSlug: string | null;
  productId: string | null;
  cycleNumber: number;
  nextBillingAt: Date;
  discountBreakdown: Array<{ kind: string; label: string; amount?: number; pct?: number }>;
}): Promise<{ order: Order; alreadyExisted: boolean } | null> {
  const { subscription, parentOrder, unitPrice, quantity, productName, productSlug, productId, cycleNumber, nextBillingAt, discountBreakdown } = args;

  return db.transaction(async (tx) => {
    // Idempotency: insert key first.
    try {
      await tx.insert(subscriptionRenewalKeys).values({
        subscriptionId: subscription.id,
        cycleNumber,
      });
    } catch (err) {
      // unique violation — another worker already produced this renewal.
      const [existingKey] = await tx.select().from(subscriptionRenewalKeys)
        .where(and(eq(subscriptionRenewalKeys.subscriptionId, subscription.id), eq(subscriptionRenewalKeys.cycleNumber, cycleNumber)));
      if (existingKey?.orderId) {
        const [existingOrder] = await tx.select().from(orders).where(eq(orders.id, existingKey.orderId));
        if (existingOrder) return { order: existingOrder, alreadyExisted: true };
      }
      return null;
    }

    const orderValue = unitPrice * quantity;

    const [newOrder] = await tx.insert(orders).values({
      firstName: parentOrder.firstName,
      lastName: parentOrder.lastName,
      email: parentOrder.email,
      phone: parentOrder.phone,
      address: parentOrder.address,
      zipCode: parentOrder.zipCode,
      city: parentOrder.city,
      orderValue,
      status: "pending",
      currency: parentOrder.currency || "NOK",
      customerId: parentOrder.customerId,
      utmSource: parentOrder.utmSource,
      utmMedium: parentOrder.utmMedium,
      utmCampaign: parentOrder.utmCampaign,
      parentOrderId: parentOrder.id,
      sourceKind: "renewal",
      subscriptionId: subscription.id,
      // Task #194: inherit attribution from the subscription (preferred) or
      // the parent order so renewal contributions stay grouped with the
      // original sales offer in Kampanje-Hub.
      subscriptionCampaignId: subscription.subscriptionCampaignId ?? parentOrder.subscriptionCampaignId ?? null,
    }).returning();

    // Task #1977 — Bundle B-4: når subscription.productId peker på en
    // aktiv bundle, ekspander komponentene som egne `order_items`-rader
    // (med `parent_bundle_id` + `bundle_instance_id`) slik at fornyelser
    // speiler den opprinnelige bundle-strukturen. Komponentens
    // default-SKU brukes — varianter velges ikke automatisk på fornyelse
    // (kunden valgte dem på første ordre, og vi har ikke et UI for å
    // overstyre per cycle ennå). Pris fordeles proporsjonalt mot
    // komponent-summen så hver linje har en "rimelig" enhetspris;
    // bundle-totalen forblir uendret. Ingen bundle ⇒ legacy single-line.
    let bundleRow: { id: string; status: string } | null = null;
    let bundleComps: Array<{ id: string; componentSku: string; quantity: number; productId: string | null; isOptional: boolean | null }> = [];
    if (productId) {
      try {
        const { bundles, bundleComponents } = await import("@shared/schema");
        const [b] = await tx.select({ id: bundles.id, status: bundles.status })
          .from(bundles).where(eq(bundles.id, productId));
        if (b && b.status === "active") {
          bundleRow = b;
          bundleComps = await tx.select({
            id: bundleComponents.id,
            componentSku: bundleComponents.componentSku,
            quantity: bundleComponents.quantity,
            productId: bundleComponents.productId,
            isOptional: bundleComponents.isOptional,
          }).from(bundleComponents).where(eq(bundleComponents.bundleId, b.id));
        }
      } catch {
        // Bundle-oppslag er best-effort — feiler vi her, faller vi
        // tilbake til legacy single-line slik at fornyelse ikke
        // blokkeres av en transient DB-feil.
        bundleRow = null;
      }
    }

    if (bundleRow && bundleComps.length > 0) {
      const required = bundleComps.filter((c) => !c.isOptional);
      const totalUnits = required.reduce((s, c) => s + c.quantity, 0) || 1;
      const ts = Date.now().toString(36);
      const instanceId = `bi_renew_${ts}_${Math.random().toString(36).slice(2, 10)}`;
      // unitPrice (KR) er bundle-totalen pr. enhet × quantity = bundle-totalen.
      // Fordel proporsjonalt: per_unit_kr = round(unitPrice / totalUnits).
      const perUnitKr = Math.max(1, Math.round(unitPrice / totalUnits));
      for (const c of required) {
        await tx.insert(orderItems).values({
          orderId: newOrder.id,
          productId: c.productId,
          productName: `${productName} — ${c.componentSku}`,
          productSlug,
          quantity: c.quantity * quantity,
          unitPrice: perUnitKr,
          parentBundleId: bundleRow.id,
          bundleInstanceId: instanceId,
          bundleComponentId: c.id,
        });
      }
    } else {
      await tx.insert(orderItems).values({
        orderId: newOrder.id,
        productId,
        productName,
        productSlug,
        quantity,
        unitPrice,
      });
    }

    await tx.update(subscriptionRenewalKeys).set({ orderId: newOrder.id })
      .where(and(eq(subscriptionRenewalKeys.subscriptionId, subscription.id), eq(subscriptionRenewalKeys.cycleNumber, cycleNumber)));

    // Advance subscription pointers + clear one-shot price override.
    await tx.update(subscriptions).set({
      currentCycleNumber: cycleNumber,
      totalRenewals: (subscription.totalRenewals || 0) + 1,
      nextBillingAt,
      nextPaymentDate: nextBillingAt,
      nextPriceOverride: null,
      // Cancel-at-period-end terminates the sub once the renewal lands.
      status: subscription.cancelAtPeriodEnd ? "cancelled" : subscription.status,
      cancelledDate: subscription.cancelAtPeriodEnd ? new Date() : subscription.cancelledDate,
      updatedAt: new Date(),
    }).where(eq(subscriptions.id, subscription.id));

    await tx.insert(subscriptionEvents).values({
      subscriptionId: subscription.id,
      kind: "renewal_created",
      payload: { cycleNumber, orderId: newOrder.id, unitPrice, quantity, orderValue, discountBreakdown },
      actor: "scheduler",
    });

    return { order: newOrder, alreadyExisted: false };
  });
}

// ----- reports -----

export async function getSubscriptionReport(): Promise<{
  active: number;
  paused: number;
  cancelled: number;
  mrrOre: number;
  expectedNext30DaysOre: number;
  renewalsLast30Days: number;
  renewalSuccessRate: number;
  churnLast30Days: number;
}> {
  const [counts] = await db.select({
    active: sql<number>`count(*) filter (where ${subscriptions.status} = 'active' and ${subscriptions.engine} = 'internal')::int`,
    paused: sql<number>`count(*) filter (where ${subscriptions.status} = 'paused' and ${subscriptions.engine} = 'internal')::int`,
    cancelled: sql<number>`count(*) filter (where ${subscriptions.status} = 'cancelled' and ${subscriptions.engine} = 'internal')::int`,
    mrrOre: sql<number>`coalesce(sum(${subscriptions.recurringAmount}) filter (where ${subscriptions.status} = 'active' and ${subscriptions.engine} = 'internal'), 0)::int`,
  }).from(subscriptions);

  const next30 = new Date();
  next30.setUTCDate(next30.getUTCDate() + 30);
  const [exp] = await db.select({
    expectedNext30DaysOre: sql<number>`coalesce(sum(${subscriptions.recurringAmount}), 0)::int`,
  })
    .from(subscriptions)
    .where(and(
      eq(subscriptions.engine, "internal"),
      eq(subscriptions.status, "active"),
      lte(subscriptions.nextBillingAt, next30),
    ));

  const last30 = new Date();
  last30.setUTCDate(last30.getUTCDate() - 30);
  const [renewalRow] = await db.select({
    total: sql<number>`count(*)::int`,
    successful: sql<number>`count(*) filter (where ${orders.status} not in ('failed','woo_failed','woo_failed_permanent','cancelled','refunded'))::int`,
  })
    .from(orders)
    .where(and(
      eq(orders.sourceKind, "renewal"),
      gte(orders.createdAt, last30),
    ));

  const [churnRow] = await db.select({
    churn: sql<number>`count(*) filter (where ${subscriptions.cancelledDate} >= ${last30} and ${subscriptions.engine} = 'internal')::int`,
  }).from(subscriptions);

  const total = Number(renewalRow?.total || 0);
  const successful = Number(renewalRow?.successful || 0);

  return {
    active: Number(counts?.active || 0),
    paused: Number(counts?.paused || 0),
    cancelled: Number(counts?.cancelled || 0),
    mrrOre: Number(counts?.mrrOre || 0),
    expectedNext30DaysOre: Number(exp?.expectedNext30DaysOre || 0),
    renewalsLast30Days: total,
    renewalSuccessRate: total > 0 ? Math.round((successful / total) * 1000) / 10 : 0,
    churnLast30Days: Number(churnRow?.churn || 0),
  };
}

// Order chain for a subscription — parent + all renewal orders.
export async function listSubscriptionOrders(subscriptionId: string): Promise<Order[]> {
  return db.select().from(orders)
    .where(eq(orders.subscriptionId, subscriptionId))
    .orderBy(asc(orders.createdAt));
}

// =====================================================================
// Task #1866 — Plan-versjonering.
// `subscriptionPlanVersions` lagrer en frosset snapshot av grunnpris,
// faser og lojalitetsnivåer for en plan. `subscriptions.plan_version_id`
// peker på en versjon når abonnementet er grandfathered. Renewal-motoren
// leser snapshot-en når feltet er satt — se `subscription-renewals.ts`.
// =====================================================================

import {
  subscriptionPlanVersions,
  type SubscriptionPlanVersion,
  type InsertSubscriptionPlanVersion,
} from "@shared/schema";

export type PlanVersionPhaseSnapshot = {
  sequence: number;
  kind: string;
  cycles: number | null;
  priceMode: string;
  value: number;
  label: string | null;
  id?: string;
};

export type PlanVersionTierSnapshot = {
  sequence: number;
  name: string | null;
  thresholdKind: string;
  threshold: number;
  discountMode: string;
  value: number;
  id?: string;
};

export type PlanVersionRow = {
  id: string;
  planId: string;
  versionNumber: number;
  basePriceOre: number;
  phases: PlanVersionPhaseSnapshot[];
  loyaltyTiers: PlanVersionTierSnapshot[];
  notes: string | null;
  createdBy: string | null;
  createdAt: Date;
  activeSubscriptionsCount?: number;
};

function normalizePlanVersion(row: SubscriptionPlanVersion): PlanVersionRow {
  return {
    id: row.id,
    planId: row.planId,
    versionNumber: row.versionNumber,
    basePriceOre: row.basePriceOre,
    phases: Array.isArray(row.phasesSnapshot) ? (row.phasesSnapshot as PlanVersionPhaseSnapshot[]) : [],
    loyaltyTiers: Array.isArray(row.loyaltyTiersSnapshot) ? (row.loyaltyTiersSnapshot as PlanVersionTierSnapshot[]) : [],
    notes: row.notes,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

export async function getSubscriptionPlanVersion(id: string): Promise<PlanVersionRow | null> {
  const [row] = await db.select().from(subscriptionPlanVersions).where(eq(subscriptionPlanVersions.id, id));
  return row ? normalizePlanVersion(row) : null;
}

export async function listSubscriptionPlanVersions(planId: string): Promise<PlanVersionRow[]> {
  const rows = await db.select().from(subscriptionPlanVersions)
    .where(eq(subscriptionPlanVersions.planId, planId))
    .orderBy(desc(subscriptionPlanVersions.versionNumber));
  // Tell aktive abonnement per versjon slik at admin ser hvor mange kunder
  // som ennå er på hver gamle versjon (for "migrer / behold"-vurdering).
  const counts = await db.execute(sql`
    SELECT plan_version_id, COUNT(*)::int AS n
    FROM subscriptions
    WHERE plan_version_id IS NOT NULL AND status IN ('active','past_due','paused')
    GROUP BY plan_version_id
  `);
  const countMap = new Map<string, number>();
  for (const r of counts.rows as Array<{ plan_version_id: string; n: number }>) {
    countMap.set(r.plan_version_id, Number(r.n));
  }
  return rows.map((r) => ({ ...normalizePlanVersion(r), activeSubscriptionsCount: countMap.get(r.id) ?? 0 }));
}

export async function getLatestSubscriptionPlanVersion(planId: string): Promise<PlanVersionRow | null> {
  const [row] = await db.select().from(subscriptionPlanVersions)
    .where(eq(subscriptionPlanVersions.planId, planId))
    .orderBy(desc(subscriptionPlanVersions.versionNumber))
    .limit(1);
  return row ? normalizePlanVersion(row) : null;
}

export async function createSubscriptionPlanVersionSnapshot(
  planId: string,
  opts?: { notes?: string | null; createdBy?: string | null },
): Promise<PlanVersionRow> {
  const plan = await getSubscriptionPlan(planId);
  if (!plan) throw new Error(`Plan ${planId} finnes ikke`);
  const [phases, tiers, latest] = await Promise.all([
    listPlanPhases(planId),
    listLoyaltyTiers(planId),
    getLatestSubscriptionPlanVersion(planId),
  ]);
  const nextVersion = (latest?.versionNumber ?? 0) + 1;
  const phasesSnapshot: PlanVersionPhaseSnapshot[] = phases.map((p) => ({
    sequence: p.sequence,
    kind: p.kind,
    cycles: p.cycles,
    priceMode: p.priceMode,
    value: p.value,
    label: p.label,
    id: p.id,
  }));
  const tiersSnapshot: PlanVersionTierSnapshot[] = tiers.map((t) => ({
    sequence: t.sequence,
    name: t.name,
    thresholdKind: t.thresholdKind,
    threshold: t.threshold,
    discountMode: t.discountMode,
    value: t.value,
    id: t.id,
  }));
  const [created] = await db.insert(subscriptionPlanVersions).values({
    planId,
    versionNumber: nextVersion,
    basePriceOre: plan.basePriceOre,
    phasesSnapshot,
    loyaltyTiersSnapshot: tiersSnapshot,
    notes: opts?.notes ?? null,
    createdBy: opts?.createdBy ?? null,
  } satisfies InsertSubscriptionPlanVersion).returning();
  return normalizePlanVersion(created);
}

/**
 * Migrer alle aktive abonnement på en plan til oppgitt versjon.
 *
 * Skriver én `subscription_events`-rad pr. flyttet abo med kind=
 * `plan_version_migrated` og payload som inneholder forrige snapshot-pris.
 * 30-dagers prisendrings-varselet leser disse eventene for å vite hvilke
 * (sub, ny-versjon)-par som skal varsles før første fornying.
 */
export async function migrateActiveSubscriptionsToVersion(
  planId: string,
  versionId: string,
): Promise<number> {
  const target = await getSubscriptionPlanVersion(versionId);
  if (!target) throw new Error(`Plan-versjon ${versionId} finnes ikke`);

  const candidates = await db.execute<{ id: string; plan_version_id: string | null }>(sql`
    SELECT id, plan_version_id FROM subscriptions
    WHERE plan_id = ${planId}
      AND status IN ('active','past_due','paused')
      AND (plan_version_id IS NULL OR plan_version_id <> ${versionId})
  `);

  let migrated = 0;
  for (const row of candidates.rows) {
    const fromVersionId = row.plan_version_id;
    const fromVersion = fromVersionId ? await getSubscriptionPlanVersion(fromVersionId) : null;
    await db.execute(sql`
      UPDATE subscriptions
      SET plan_version_id = ${versionId}, updated_at = NOW()
      WHERE id = ${row.id}
    `);
    await recordSubscriptionEvent({
      subscriptionId: row.id,
      kind: "plan_version_migrated",
      payload: {
        planId,
        fromVersionId,
        toVersionId: versionId,
        oldBasePriceOre: fromVersion?.basePriceOre ?? null,
        newBasePriceOre: target.basePriceOre,
        migratedAt: new Date().toISOString(),
      },
      actor: "admin",
    });
    migrated += 1;
  }
  return migrated;
}


  // ===== Task #M-2 — Plan-mal/instans-splitt — storage =====

  export async function listSubscriptionPlanTemplates(): Promise<SubscriptionPlanTemplate[]> {
    return db.select().from(subscriptionPlanTemplates).orderBy(desc(subscriptionPlanTemplates.createdAt));
  }

  export async function getSubscriptionPlanTemplate(id: string): Promise<SubscriptionPlanTemplate | undefined> {
    const [row] = await db.select().from(subscriptionPlanTemplates).where(eq(subscriptionPlanTemplates.id, id));
    return row;
  }

  export async function getSubscriptionPlanTemplateBySlug(slug: string): Promise<SubscriptionPlanTemplate | undefined> {
    const [row] = await db.select().from(subscriptionPlanTemplates).where(eq(subscriptionPlanTemplates.slug, slug));
    return row;
  }

  export async function createSubscriptionPlanTemplate(data: InsertSubscriptionPlanTemplate): Promise<SubscriptionPlanTemplate> {
    const [created] = await db.insert(subscriptionPlanTemplates).values(data).returning();
    return created;
  }

  export async function updateSubscriptionPlanTemplate(
    id: string,
    data: Partial<InsertSubscriptionPlanTemplate>,
  ): Promise<SubscriptionPlanTemplate | undefined> {
    const [updated] = await db.update(subscriptionPlanTemplates)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(subscriptionPlanTemplates.id, id))
      .returning();
    return updated;
  }

  export async function deleteSubscriptionPlanTemplate(id: string): Promise<boolean> {
    const result = await db.delete(subscriptionPlanTemplates)
      .where(eq(subscriptionPlanTemplates.id, id))
      .returning({ id: subscriptionPlanTemplates.id });
    return result.length > 0;
  }

  export async function countPlansForTemplate(templateId: string): Promise<number> {
    const [row] = await db.select({ count: sql<number>`count(*)::int` })
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.templateId, templateId));
    return row?.count ?? 0;
  }

  // ----- template-eide phases -----

  export async function listTemplatePhases(templateId: string): Promise<SubscriptionPlanPhase[]> {
    return db.select().from(subscriptionPlanPhases)
      .where(and(
        eq(subscriptionPlanPhases.templateId, templateId),
        isNull(subscriptionPlanPhases.planId),
      ))
      .orderBy(asc(subscriptionPlanPhases.sequence));
  }

  export async function replaceTemplatePhases(
    templateId: string,
    phases: Omit<InsertSubscriptionPlanPhase, "planId" | "templateId">[],
  ): Promise<SubscriptionPlanPhase[]> {
    return db.transaction(async (tx) => {
      await tx.delete(subscriptionPlanPhases).where(and(
        eq(subscriptionPlanPhases.templateId, templateId),
        isNull(subscriptionPlanPhases.planId),
      ));
      if (phases.length === 0) return [];
      return tx.insert(subscriptionPlanPhases)
        .values(phases.map(p => ({ ...p, planId: null, templateId })))
        .returning();
    });
  }

  // ----- template-eide loyalty tiers -----

  export async function listTemplateLoyaltyTiers(templateId: string): Promise<LoyaltyTier[]> {
    return db.select().from(loyaltyTiers)
      .where(and(
        eq(loyaltyTiers.templateId, templateId),
        isNull(loyaltyTiers.planId),
      ))
      .orderBy(asc(loyaltyTiers.sequence));
  }

  export async function replaceTemplateLoyaltyTiers(
    templateId: string,
    tiers: Omit<InsertLoyaltyTier, "planId" | "templateId">[],
  ): Promise<LoyaltyTier[]> {
    return db.transaction(async (tx) => {
      await tx.delete(loyaltyTiers).where(and(
        eq(loyaltyTiers.templateId, templateId),
        isNull(loyaltyTiers.planId),
      ));
      if (tiers.length === 0) return [];
      return tx.insert(loyaltyTiers)
        .values(tiers.map(t => ({ ...t, planId: null, templateId })))
        .returning();
    });
  }

  // ----- effektive lookup for scheduler/pricing -----
  // Hvis plan har templateId og malen har egne phases/tiers: bruk dem.
  // Ellers fall tilbake til legacy plan-eide rader (backfill 1:1).

  export async function getEffectivePhasesForPlan(plan: SubscriptionPlan): Promise<SubscriptionPlanPhase[]> {
    if (plan.templateId) {
      const tplPhases = await listTemplatePhases(plan.templateId);
      if (tplPhases.length > 0) return tplPhases;
    }
    return listPlanPhases(plan.id);
  }

  export async function getEffectiveLoyaltyTiersForPlan(plan: SubscriptionPlan): Promise<LoyaltyTier[]> {
    if (plan.templateId) {
      const tplTiers = await listTemplateLoyaltyTiers(plan.templateId);
      if (tplTiers.length > 0) return tplTiers;
    }
    return listLoyaltyTiers(plan.id);
  }


  // Task #M-4 — beregn pause-justert lojalitets-streak. Telleren begynner
  // paa subscription.startDate, og hvert pause-vindu trekkes fra dersom
  // pausen var KORTERE/LIK maxPauseDaysForLoyalty (default 180 dager fra
  // template). Vinduer over maks teller som streak-brudd: telleren resetes
  // til 0 fra resume-tidspunktet og fortsetter foroever derfra.
  //
  // Leser fra subscription_events.kind in ('paused','resumed'). Et abo regnes
  // som "i pause" mellom et 'paused'-event og det neste 'resumed'-eventet.
  // Algoritmen er deterministisk gitt event-historikken og er trygg aa kjoere
  // ved hver fornyelse.
  export async function computePauseAdjustedStreakDays(
    subscriptionId: string,
    startDate: Date,
    now: Date,
    maxPauseDaysForLoyalty: number,
  ): Promise<number> {
    const events = await db.select({
      kind: subscriptionEvents.kind,
      occurredAt: subscriptionEvents.createdAt,
    })
      .from(subscriptionEvents)
      .where(and(
        eq(subscriptionEvents.subscriptionId, subscriptionId),
        inArray(subscriptionEvents.kind, ["paused", "resumed"]),
      ))
      .orderBy(asc(subscriptionEvents.createdAt));

    const dayMs = 24 * 60 * 60 * 1000;
    let streakStart = startDate.getTime();
    let pauseStart: number | null = null;

    for (const ev of events) {
      const t = new Date(ev.occurredAt).getTime();
      if (ev.kind === "paused" && pauseStart == null) {
        pauseStart = t;
      } else if (ev.kind === "resumed" && pauseStart != null) {
        const pauseLen = t - pauseStart;
        const pauseDays = pauseLen / dayMs;
        if (pauseDays > maxPauseDaysForLoyalty) {
          streakStart = t;
        } else {
          streakStart += pauseLen;
        }
        pauseStart = null;
      }
    }
    let effectiveNow = now.getTime();
    if (pauseStart != null) {
      const pauseLen = effectiveNow - pauseStart;
      const pauseDays = pauseLen / dayMs;
      if (pauseDays > maxPauseDaysForLoyalty) return 0;
      effectiveNow -= pauseLen;
    }
    return Math.max(0, Math.floor((effectiveNow - streakStart) / dayMs));
  }

  export async function updateLoyaltyStreakDaysActive(subscriptionId: string, days: number): Promise<void> {
    await db.update(subscriptions)
      .set({ loyaltyStreakDaysActive: days, updatedAt: new Date() })
      .where(eq(subscriptions.id, subscriptionId));
  }


  // ===== Task #M-5 — Multi-abo-rabatt (kunde+front-niva) — storage =====
  //
  // Trapp av regler per front. Pricing teller customer's aktive abo paa samme
  // front og finner regelen med hoeyest min_active_subs som er truffet.

  export async function listMultiSubscriptionDiscountRules(frontId?: string): Promise<MultiSubscriptionDiscountRule[]> {
      if (frontId) {
        return db.select().from(multiSubscriptionDiscountRules)
          .where(eq(multiSubscriptionDiscountRules.frontId, frontId))
          .orderBy(asc(multiSubscriptionDiscountRules.minActiveSubs));
      }
      return db.select().from(multiSubscriptionDiscountRules)
        .orderBy(asc(multiSubscriptionDiscountRules.frontId), asc(multiSubscriptionDiscountRules.minActiveSubs));
    }
  
  export async function getMultiSubscriptionDiscountRule(id: string): Promise<MultiSubscriptionDiscountRule | undefined> {
    const [row] = await db.select().from(multiSubscriptionDiscountRules).where(eq(multiSubscriptionDiscountRules.id, id));
    return row;
  }

  export async function createMultiSubscriptionDiscountRule(data: InsertMultiSubscriptionDiscountRule): Promise<MultiSubscriptionDiscountRule> {
    const [created] = await db.insert(multiSubscriptionDiscountRules).values(data).returning();
    return created;
  }

  export async function updateMultiSubscriptionDiscountRule(
    id: string,
    data: Partial<InsertMultiSubscriptionDiscountRule>,
  ): Promise<MultiSubscriptionDiscountRule | undefined> {
    const [updated] = await db.update(multiSubscriptionDiscountRules)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(multiSubscriptionDiscountRules.id, id))
      .returning();
    return updated;
  }

  export async function deleteMultiSubscriptionDiscountRule(id: string): Promise<boolean> {
    const result = await db.delete(multiSubscriptionDiscountRules)
      .where(eq(multiSubscriptionDiscountRules.id, id))
      .returning({ id: multiSubscriptionDiscountRules.id });
    return result.length > 0;
  }

  // Teller customer's aktive abo paa samme front. Brukes som input til
  // pricing for aa finne riktig rabatt-trinn. Inkluderer 'paused' fordi
  // kunden fortsatt er forpliktet (skal ikke straffes for kort-pause som
  // bevarer streak — symmetri med M-4).
  export async function countActiveSubscriptionsForCustomerOnFront(
    customerId: string,
    frontId: string,
    excludeSubscriptionId?: string,
  ): Promise<number> {
    const conds = [
      eq(subscriptions.customerId, customerId),
      eq(subscriptions.frontId, frontId),
      inArray(subscriptions.status, ["active", "paused"]),
    ];
    if (excludeSubscriptionId) {
      // Tell ogsaa "seg selv" — vi ekskluderer ikke as default fordi regelen
      // skal trefffe paa total-portefoeljen. Ekskludering eksponeres for ad-
      // hoc-bruk (eks. when-checkout-vurderer-ny-abo).
    }
    const [row] = await db.select({ count: sql<number>`count(*)::int` })
      .from(subscriptions)
      .where(and(...conds));
    return row?.count ?? 0;
  }

  // Slaar opp regelen som matcher gitt antall aktive abo. Returnerer den med
  // hoeyest min_active_subs som er truffet (greatest matched threshold wins).
  export async function findApplicableMultiSubRule(
    frontId: string,
    activeSubsCount: number,
  ): Promise<MultiSubscriptionDiscountRule | null> {
    if (activeSubsCount < 2) return null; // krever minst 2 abo per definisjon
    const rules = await db.select().from(multiSubscriptionDiscountRules)
      .where(and(
        eq(multiSubscriptionDiscountRules.frontId, frontId),
        eq(multiSubscriptionDiscountRules.status, "active"),
        lte(multiSubscriptionDiscountRules.minActiveSubs, activeSubsCount),
      ))
      .orderBy(desc(multiSubscriptionDiscountRules.minActiveSubs))
      .limit(1);
    return rules[0] ?? null;
  }


