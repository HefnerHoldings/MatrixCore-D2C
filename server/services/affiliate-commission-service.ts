// Task #453 — Affiliate-kommisjons- og utbetalings-engine.
//
// Tre hovedoperasjoner:
//   1. recordCommission: opprett en kommisjons-rad når en ordre attribueres
//      til en partner via UTM-source.
//   2. listForAdmin / listForPartner: lese-veier som speiler samme datasett
//      til admin og partner-portal i sann tid.
//   3. createPayoutForPeriod / markPayoutPaid: utbetalings-flow med
//      fakturagrunnlag (org.nr/personnr).

import { and, desc, eq, gte, inArray, lte, sql, sum } from "drizzle-orm";
import { db } from "../db";
import {
  affiliateCommissions,
  affiliatePartnerConfigs,
  affiliatePayouts,
  partners,
  orders,
  type AffiliateCommission,
  type AffiliatePayout,
  type AffiliatePartnerConfig,
} from "@shared/schema";
import { logger } from "../logger";

export const DEFAULT_COMMISSION_RATE_BPS = 1000; // 10 %

function periodKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function periodBounds(yearMonth: string): { start: Date; end: Date } {
  const [yStr, mStr] = yearMonth.split("-");
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 1, 0, 0, 0));
  return { start, end };
}

// Henter (eller oppretter under panne) konfigurasjon for en partner. Default-
// satsen er 10 % og utbetalingsdag den 15. — kan endres i admin.
export async function ensurePartnerConfig(partnerId: string): Promise<AffiliatePartnerConfig> {
  const existing = await db
    .select()
    .from(affiliatePartnerConfigs)
    .where(eq(affiliatePartnerConfigs.partnerId, partnerId))
    .limit(1);
  if (existing[0]) return existing[0];
  const [created] = await db
    .insert(affiliatePartnerConfigs)
    .values({ partnerId, commissionRateBps: DEFAULT_COMMISSION_RATE_BPS, payoutDayOfMonth: 15 })
    .returning();
  return created;
}

export interface RecordCommissionInput {
  partnerId: string;
  orderId: string;
  baseAmountOre: number;
  utmSource?: string | null;
  rateBpsOverride?: number;
  occurredAt?: Date;
}

// Idempotent — én kommisjon per (partnerId, orderId).
export async function recordCommission(input: RecordCommissionInput): Promise<AffiliateCommission | null> {
  if (input.baseAmountOre <= 0) return null;
  const dup = await db
    .select({ id: affiliateCommissions.id })
    .from(affiliateCommissions)
    .where(and(eq(affiliateCommissions.partnerId, input.partnerId), eq(affiliateCommissions.orderId, input.orderId)))
    .limit(1);
  if (dup[0]) return null;

  const config = await ensurePartnerConfig(input.partnerId);
  const rateBps = input.rateBpsOverride ?? config.commissionRateBps ?? DEFAULT_COMMISSION_RATE_BPS;
  const commissionAmountOre = Math.round((input.baseAmountOre * rateBps) / 10000);
  const period = periodKey(input.occurredAt ?? new Date());

  const [row] = await db
    .insert(affiliateCommissions)
    .values({
      partnerId: input.partnerId,
      orderId: input.orderId,
      baseAmountOre: input.baseAmountOre,
      commissionRateBps: rateBps,
      commissionAmountOre,
      status: "pending",
      periodYearMonth: period,
      utmSource: input.utmSource ?? null,
    })
    .returning();
  return row;
}

// Match en ordre mot alle partnere via utmSource-array på partners-tabellen.
// Returnerer 0 hvis ingen match (vanlig — de fleste ordre er organic/owned).
export async function attributeOrderToPartner(args: {
  orderId: string;
  utmSource: string | null | undefined;
  baseAmountOre: number;
  occurredAt?: Date;
}): Promise<AffiliateCommission | null> {
  if (!args.utmSource) return null;
  const utm = args.utmSource.trim().toLowerCase();
  if (!utm) return null;
  const partnerRows = await db
    .select({ id: partners.id, utmSources: partners.utmSources })
    .from(partners)
    .where(eq(partners.isActive, true));
  const match = partnerRows.find((p) =>
    (p.utmSources ?? []).some((s) => (s ?? "").toLowerCase().trim() === utm),
  );
  if (!match) return null;
  return recordCommission({
    partnerId: match.id,
    orderId: args.orderId,
    baseAmountOre: args.baseAmountOre,
    utmSource: utm,
    occurredAt: args.occurredAt,
  });
}

export interface CommissionRow extends AffiliateCommission {
  partnerName: string | null;
  orderTotalAmount: number | null;
  orderCreatedAt: Date | null;
}

// Hydrert listing for admin — joiner inn partner-navn og ordre-info så
// front-endet slipper å gjøre N+1-oppslag.
export async function listCommissions(filters: { partnerId?: string; period?: string; status?: string; reviewState?: string; limit?: number } = {}): Promise<CommissionRow[]> {
  const conds = [
    filters.partnerId ? eq(affiliateCommissions.partnerId, filters.partnerId) : undefined,
    filters.period ? eq(affiliateCommissions.periodYearMonth, filters.period) : undefined,
    filters.status ? eq(affiliateCommissions.status, filters.status) : undefined,
    filters.reviewState ? eq(affiliateCommissions.reviewState, filters.reviewState) : undefined,
  ].filter(Boolean) as any[];
  const rows = await db
    .select({
      commission: affiliateCommissions,
      partnerName: partners.name,
      orderTotalAmount: orders.orderValue,
      orderCreatedAt: orders.createdAt,
    })
    .from(affiliateCommissions)
    .leftJoin(partners, eq(partners.id, affiliateCommissions.partnerId))
    .leftJoin(orders, eq(orders.id, affiliateCommissions.orderId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(affiliateCommissions.createdAt))
    .limit(Math.min(500, filters.limit ?? 200));
  return rows.map((r) => ({
    ...r.commission,
    partnerName: r.partnerName,
    orderTotalAmount: r.orderTotalAmount as unknown as number | null,
    orderCreatedAt: r.orderCreatedAt,
  }));
}

// Aggregert "live mirror" til partner-portal: per-periode totaler.
export interface PartnerCommissionSummary {
  period: string;
  totalAmountOre: number;
  count: number;
  paidAmountOre: number;
  pendingAmountOre: number;
}

export async function summarizeForPartner(partnerId: string, months = 12): Promise<PartnerCommissionSummary[]> {
  const rows = await db
    .select({
      period: affiliateCommissions.periodYearMonth,
      total: sql<number>`coalesce(sum(${affiliateCommissions.commissionAmountOre})::int, 0)`,
      count: sql<number>`count(*)::int`,
      paid: sql<number>`coalesce(sum(case when ${affiliateCommissions.status} = 'paid' then ${affiliateCommissions.commissionAmountOre} else 0 end)::int, 0)`,
      pending: sql<number>`coalesce(sum(case when ${affiliateCommissions.status} in ('pending','approved','included') then ${affiliateCommissions.commissionAmountOre} else 0 end)::int, 0)`,
    })
    .from(affiliateCommissions)
    .where(eq(affiliateCommissions.partnerId, partnerId))
    .groupBy(affiliateCommissions.periodYearMonth)
    .orderBy(desc(affiliateCommissions.periodYearMonth))
    .limit(months);
  return rows.map((r) => ({
    period: r.period,
    totalAmountOre: r.total,
    count: r.count,
    paidAmountOre: r.paid,
    pendingAmountOre: r.pending,
  }));
}

// Bygg et utbetalings-grunnlag for én partner og én periode. Plukker alle
// pending/approved-kommisjoner inn i ett payout-objekt og setter status
// til "included" på dem så de ikke regnes med i neste utbetaling.
export async function createPayoutForPeriod(args: {
  partnerId: string;
  period: string;
  invoiceNumber?: string | null;
  notes?: string | null;
}): Promise<{ payout: AffiliatePayout | null; included: number; totalOre: number }> {
  const config = await ensurePartnerConfig(args.partnerId);
  const { start, end } = periodBounds(args.period);

  const open = await db
    .select()
    .from(affiliateCommissions)
    .where(
      and(
        eq(affiliateCommissions.partnerId, args.partnerId),
        eq(affiliateCommissions.periodYearMonth, args.period),
        inArray(affiliateCommissions.status, ["pending", "approved"]),
      ),
    );

  if (open.length === 0) {
    return { payout: null, included: 0, totalOre: 0 };
  }
  const totalOre = open.reduce((s, c) => s + c.commissionAmountOre, 0);

  return await db.transaction(async (tx) => {
    const [payout] = await tx
      .insert(affiliatePayouts)
      .values({
        partnerId: args.partnerId,
        periodYearMonth: args.period,
        periodStart: start,
        periodEnd: end,
        totalAmountOre: totalOre,
        commissionCount: open.length,
        status: "draft",
        recipientName: config.recipientName ?? null,
        orgNumber: config.orgNumber ?? null,
        personalNumber: config.personalNumber ?? null,
        bankAccount: config.bankAccount ?? null,
        invoiceNumber: args.invoiceNumber ?? null,
        notes: args.notes ?? null,
      })
      .returning();
    await tx
      .update(affiliateCommissions)
      .set({ status: "included", payoutId: payout.id, updatedAt: new Date() })
      .where(inArray(affiliateCommissions.id, open.map((c) => c.id)));
    return { payout, included: open.length, totalOre };
  });
}

export async function markPayout(args: {
  payoutId: string;
  status: "draft" | "issued" | "paid" | "void";
  invoiceNumber?: string | null;
  paidAt?: Date | null;
  recipientName?: string | null;
  orgNumber?: string | null;
  personalNumber?: string | null;
  bankAccount?: string | null;
  notes?: string | null;
}): Promise<AffiliatePayout> {
  const patch: Partial<typeof affiliatePayouts.$inferInsert> = { status: args.status, updatedAt: new Date() };
  if (args.invoiceNumber !== undefined) patch.invoiceNumber = args.invoiceNumber;
  if (args.recipientName !== undefined) patch.recipientName = args.recipientName;
  if (args.orgNumber !== undefined) patch.orgNumber = args.orgNumber;
  if (args.personalNumber !== undefined) patch.personalNumber = args.personalNumber;
  if (args.bankAccount !== undefined) patch.bankAccount = args.bankAccount;
  if (args.notes !== undefined) patch.notes = args.notes;
  if (args.status === "issued" && !args.paidAt) patch.invoiceIssuedAt = new Date();
  if (args.status === "paid") patch.paidAt = args.paidAt ?? new Date();

  const [updated] = await db
    .update(affiliatePayouts)
    .set(patch)
    .where(eq(affiliatePayouts.id, args.payoutId))
    .returning();

  // Når en payout markeres som betalt, "låser" vi alle kommisjonene til
  // status=paid så vi har en enkel revisjons-kjede.
  if (args.status === "paid") {
    await db
      .update(affiliateCommissions)
      .set({ status: "paid", updatedAt: new Date() })
      .where(eq(affiliateCommissions.payoutId, args.payoutId));
  } else if (args.status === "void") {
    // Frigjør kommisjonene til neste utbetaling.
    await db
      .update(affiliateCommissions)
      .set({ status: "pending", payoutId: null, updatedAt: new Date() })
      .where(eq(affiliateCommissions.payoutId, args.payoutId));
  }
  return updated;
}

export async function listPayouts(filters: { partnerId?: string; status?: string; limit?: number } = {}): Promise<Array<AffiliatePayout & { partnerName: string | null }>> {
  const conds = [
    filters.partnerId ? eq(affiliatePayouts.partnerId, filters.partnerId) : undefined,
    filters.status ? eq(affiliatePayouts.status, filters.status) : undefined,
  ].filter(Boolean) as any[];
  const rows = await db
    .select({ payout: affiliatePayouts, partnerName: partners.name })
    .from(affiliatePayouts)
    .leftJoin(partners, eq(partners.id, affiliatePayouts.partnerId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(affiliatePayouts.createdAt))
    .limit(Math.min(200, filters.limit ?? 100));
  return rows.map((r) => ({ ...r.payout, partnerName: r.partnerName }));
}
