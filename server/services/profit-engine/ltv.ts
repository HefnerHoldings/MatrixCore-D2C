// Task #2374 — Lønnsomhetsmotor Fase 3: LTV-segmenter, CAC-justering og
// abo-pris-validering.
//
// `recomputeLtvSegments(tenantId)` kjøres nattlig fra scheduler. Den leser
// rolling 6 mnd ordre-historikk, grupperer kunder i segmenter og oppdaterer
// `ltv_segments`-tabellen.
//
// `computeLtvAdjustedCac(productId, segment, channel, cycleIndex?)` returnerer
// hva man maks kan bruke på CAC for et produkt i en kanal, gitt observert
// segment-LTV og COGS-stack.
//
// `validateSubscriptionPrice(productId, priceOre, segment)` sjekker om
// abo-pris × forventet syklus-antall dekker CAC + COGS.
import { sql, eq } from "drizzle-orm";
import { db } from "../../db";
import {
  ltvSegments,
  productSegmentOverrides,
  type LtvSegment,
} from "@shared/schema/profit-engine";
import { resolveCostStack, type ProfitScenario } from "./index";

export const DEFAULT_LTV_SEGMENTS = [
  "b2c-active",
  "b2c-churned",
  "b2b-vip",
  "b2b-standard",
  "subscription-cycle1",
  "subscription-cycle3plus",
] as const;
export type DefaultLtvSegment = (typeof DEFAULT_LTV_SEGMENTS)[number];

interface OrderRow {
  customer_id: string | null;
  email: string;
  is_b2b: boolean;
  is_subscription: boolean;
  is_renewal: boolean;
  cycle: number | null;
  order_value: number;
  created_at: Date;
  delivered_count: number | null;
  status: string;
}

// Klassifisér en ordre i et segment basert på enkle, deterministiske regler.
// Disse kan justeres i framtiden, men dekker de viktigste konversjons-vinklene.
export function classifyOrderSegment(row: {
  isB2b: boolean;
  isSubscription: boolean;
  cycleNumber: number | null;
  hasRecentActivity: boolean;
}): DefaultLtvSegment {
  if (row.isSubscription) {
    return (row.cycleNumber ?? 1) >= 3 ? "subscription-cycle3plus" : "subscription-cycle1";
  }
  if (row.isB2b) {
    return row.hasRecentActivity ? "b2b-vip" : "b2b-standard";
  }
  return row.hasRecentActivity ? "b2c-active" : "b2c-churned";
}

export interface LtvCohortAggregate {
  segmentKey: string;
  cohortSize: number;
  avgOrdersPerLifetime: number;
  avgOrderValueOre: number;
  observedRetentionMonths: number;
  churnRate: number;
  confidence: number;
}

// Pure-helper for cohort-aggregering. Gjør det enkelt å unit-teste uten DB.
export function aggregateCohort(rows: Array<{
  customerKey: string;
  segmentKey: string;
  orderValueOre: number;
  monthsSinceFirst: number;
  isActive: boolean;
}>): LtvCohortAggregate[] {
  const bySegment = new Map<string, Map<string, { orders: number; value: number; maxMonth: number; active: boolean }>>();
  for (const r of rows) {
    if (!bySegment.has(r.segmentKey)) bySegment.set(r.segmentKey, new Map());
    const customers = bySegment.get(r.segmentKey)!;
    const cur = customers.get(r.customerKey) ?? { orders: 0, value: 0, maxMonth: 0, active: false };
    cur.orders += 1;
    cur.value += r.orderValueOre;
    if (r.monthsSinceFirst > cur.maxMonth) cur.maxMonth = r.monthsSinceFirst;
    if (r.isActive) cur.active = true;
    customers.set(r.customerKey, cur);
  }
  const out: LtvCohortAggregate[] = [];
  for (const [segmentKey, customers] of bySegment) {
    const list = Array.from(customers.values());
    const cohortSize = list.length;
    if (cohortSize === 0) continue;
    const totalOrders = list.reduce((s, c) => s + c.orders, 0);
    const totalValue = list.reduce((s, c) => s + c.value, 0);
    const totalRetention = list.reduce((s, c) => s + c.maxMonth, 0);
    const activeCount = list.filter((c) => c.active).length;
    const avgOrders = totalOrders / cohortSize;
    const avgValue = totalOrders > 0 ? Math.round(totalValue / totalOrders) : 0;
    const avgRetention = totalRetention / cohortSize;
    const churnRate = cohortSize > 0 ? 1 - activeCount / cohortSize : 0;
    // Konfidens: skalerer med cohort-størrelse, kapt på 1.0 ved n=200.
    const confidence = Math.min(1, cohortSize / 200);
    out.push({
      segmentKey,
      cohortSize,
      avgOrdersPerLifetime: Number(avgOrders.toFixed(3)),
      avgOrderValueOre: avgValue,
      observedRetentionMonths: Number(avgRetention.toFixed(2)),
      churnRate: Number(churnRate.toFixed(3)),
      confidence: Number(confidence.toFixed(3)),
    });
  }
  return out;
}

// Nattlig recompute pr. tenant. Idempotent (UPSERT).
export async function recomputeLtvSegments(tenantId: string | null = null): Promise<{
  tenantId: string | null;
  segments: LtvCohortAggregate[];
  upserted: number;
}> {
  // Vindu: rolling 12 mnd. Vi tar med opp til 24 mnd for å regne retention.
  const windowMonths = 24;
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - windowMonths);
  const recencyCutoff = new Date();
  recencyCutoff.setMonth(recencyCutoff.getMonth() - 6);

  // Hent ordre-rader fra DB. Vi trenger customer-id eller email som kunde-nøkkel,
  // ordre-verdi i øre, opprettelses-dato, abo-flagg, og om kunden er B2B
  // (knyttet til en bedriftskonto). business_accounts har ingen direkte
  // e-post-kolonne for innkjøperne — bruker derfor business_users → customers
  // for å matche bestillerens e-post, og faller tilbake til bedriftens
  // billing_email for bestillinger fra hovedkontoen.
  const rows = await db.execute(sql`
    SELECT
      o.customer_id,
      o.email,
      o.order_value,
      o.created_at,
      COALESCE(o.is_renewal, false) as is_renewal,
      o.subscription_id,
      o.status,
      (
        EXISTS(
          SELECT 1
          FROM business_users bu
          JOIN customers c ON c.id = bu.customer_id
          JOIN business_accounts ba ON ba.id = bu.business_account_id
          WHERE bu.is_active = true
            AND LOWER(c.email) = LOWER(o.email)
            ${tenantId ? sql`AND ba.tenant_id = ${tenantId}` : sql``}
        )
        OR EXISTS(
          SELECT 1 FROM business_accounts ba
          WHERE LOWER(ba.billing_email) = LOWER(o.email)
            ${tenantId ? sql`AND ba.tenant_id = ${tenantId}` : sql``}
        )
      ) as is_b2b
    FROM orders o
    WHERE o.created_at >= ${cutoff}
      ${tenantId ? sql`AND o.tenant_id = ${tenantId}` : sql``}
      AND o.order_value IS NOT NULL
      AND o.status NOT IN ('cancelled', 'failed', 'refunded')
  `);

  const aggInput: Array<{ customerKey: string; segmentKey: string; orderValueOre: number; monthsSinceFirst: number; isActive: boolean }> = [];
  // Vi trenger første-ordre pr. kundenøkkel for å regne maxMonth.
  const firstSeen = new Map<string, Date>();
  type DbOrderRow = {
    customer_id: string | null;
    email: string;
    order_value: number;
    created_at: string | Date;
    is_renewal: boolean;
    subscription_id: string | null;
    status: string;
    is_b2b: boolean;
  };
  const orderRows = (rows as { rows?: DbOrderRow[] }).rows ?? (rows as unknown as DbOrderRow[]);

  // Pre-pass: regn first-seen per kundenøkkel.
  for (const r of orderRows) {
    const key = r.customer_id || r.email.toLowerCase();
    const created = new Date(r.created_at);
    const existing = firstSeen.get(key);
    if (!existing || created < existing) firstSeen.set(key, created);
  }
  const now = new Date();
  // Beregn cycle pr. kunde for abo-segmenter (telle abo-ordre pr. kundenøkkel).
  const cycleCounter = new Map<string, number>();
  for (const r of orderRows) {
    const key = r.customer_id || r.email.toLowerCase();
    if (r.subscription_id) {
      cycleCounter.set(key, (cycleCounter.get(key) ?? 0) + 1);
    }
  }

  for (const r of orderRows) {
    const key = r.customer_id || r.email.toLowerCase();
    const first = firstSeen.get(key) ?? new Date(r.created_at);
    const monthsSinceFirst = Math.max(
      0,
      (now.getTime() - first.getTime()) / (1000 * 60 * 60 * 24 * 30),
    );
    const created = new Date(r.created_at);
    const isActive = created >= recencyCutoff;
    const segmentKey = classifyOrderSegment({
      isB2b: !!r.is_b2b,
      isSubscription: !!r.subscription_id,
      cycleNumber: cycleCounter.get(key) ?? null,
      hasRecentActivity: isActive,
    });
    aggInput.push({
      customerKey: key,
      segmentKey,
      orderValueOre: Number(r.order_value) || 0,
      monthsSinceFirst,
      isActive,
    });
  }

  const segments = aggregateCohort(aggInput);

  // Sørg for at alle default-segmenter finnes (med 0-rad om ingen data) så UI har noe å vise.
  const seen = new Set(segments.map((s) => s.segmentKey));
  for (const def of DEFAULT_LTV_SEGMENTS) {
    if (!seen.has(def)) {
      segments.push({
        segmentKey: def,
        cohortSize: 0,
        avgOrdersPerLifetime: 0,
        avgOrderValueOre: 0,
        observedRetentionMonths: 0,
        churnRate: 0,
        confidence: 0,
      });
    }
  }

  let upserted = 0;
  for (const s of segments) {
    await db.execute(sql`
      INSERT INTO ltv_segments
        (tenant_id, segment_key, avg_orders_per_lifetime, avg_order_value_ore,
         observed_retention_months, churn_rate, cohort_size, confidence, computed_at)
      VALUES
        (${tenantId}, ${s.segmentKey}, ${s.avgOrdersPerLifetime}, ${s.avgOrderValueOre},
         ${s.observedRetentionMonths}, ${s.churnRate}, ${s.cohortSize}, ${s.confidence}, now())
      ON CONFLICT (tenant_id, segment_key) DO UPDATE SET
        avg_orders_per_lifetime = EXCLUDED.avg_orders_per_lifetime,
        avg_order_value_ore = EXCLUDED.avg_order_value_ore,
        observed_retention_months = EXCLUDED.observed_retention_months,
        churn_rate = EXCLUDED.churn_rate,
        cohort_size = EXCLUDED.cohort_size,
        confidence = EXCLUDED.confidence,
        computed_at = now()
    `);
    upserted += 1;
  }

  return { tenantId, segments, upserted };
}

export async function listLtvSegments(tenantId: string | null = null): Promise<LtvSegment[]> {
  const rows = await db.select().from(ltvSegments).where(
    tenantId
      ? sql`(${ltvSegments.tenantId} = ${tenantId} OR ${ltvSegments.tenantId} IS NULL)`
      : sql`1=1`,
  );
  return rows;
}

export async function resolveSegmentForProduct(
  productId: string,
  tenantId: string | null,
  fallback: string,
): Promise<string> {
  const rows = await db.select().from(productSegmentOverrides).where(eq(productSegmentOverrides.productId, productId)).limit(1);
  if (rows[0]) return rows[0].segmentKey;
  return fallback;
}

export interface LtvAdjustedCac {
  segmentKey: string;
  ltvOre: number;
  avgOrdersPerLifetime: number;
  avgOrderValueOre: number;
  totalCogsOre: number;
  maxAllowedCacOre: number;
  confidence: number;
  status: "ok" | "no_data" | "low_confidence";
}

export async function computeLtvAdjustedCac(
  productId: string,
  segmentKey: string,
  scenario: ProfitScenario,
  targetMarginPct = 50,
): Promise<LtvAdjustedCac> {
  const rows = await db.select().from(ltvSegments).where(eq(ltvSegments.segmentKey, segmentKey)).limit(1);
  const seg = rows[0];
  const stack = await resolveCostStack(productId, scenario);
  if (!seg || seg.cohortSize === 0) {
    return {
      segmentKey,
      ltvOre: 0,
      avgOrdersPerLifetime: 0,
      avgOrderValueOre: 0,
      totalCogsOre: stack.totalCostOre * (Number(scenario.cycleIndex ?? 1)),
      maxAllowedCacOre: 0,
      confidence: 0,
      status: "no_data",
    };
  }
  const avgOrders = Number(seg.avgOrdersPerLifetime);
  const ltvOre = Math.round(seg.avgOrderValueOre * avgOrders);
  const totalCogsOre = Math.round(stack.totalCostOre * avgOrders);
  // Max CAC = LTV * (1 - margin) - COGS.
  const margin = Math.max(0, Math.min(1, targetMarginPct / 100));
  const maxAllowedCacOre = Math.max(0, Math.round(ltvOre * (1 - margin) - totalCogsOre));
  const confidence = Number(seg.confidence);
  const status: LtvAdjustedCac["status"] = confidence < 0.3 ? "low_confidence" : "ok";
  return {
    segmentKey,
    ltvOre,
    avgOrdersPerLifetime: avgOrders,
    avgOrderValueOre: seg.avgOrderValueOre,
    totalCogsOre,
    maxAllowedCacOre,
    confidence,
    status,
  };
}

export interface SubscriptionPriceValidation {
  ok: boolean;
  level: "ok" | "warn" | "block";
  reason: string;
  expectedCycles: number;
  expectedRevenueOre: number;
  estimatedCogsOre: number;
  estimatedCacOre: number;
}

// Sjekker abo-pris × forventet syklus-antall mot CAC + COGS.
// `level=block` brukes hvis pris × cycles ikke dekker COGS i det hele tatt.
export async function validateSubscriptionPrice(
  productId: string,
  priceOre: number,
  segmentKey: string,
  estimatedCacOre = 0,
): Promise<SubscriptionPriceValidation> {
  const stack = await resolveCostStack(productId, { channel: "subscription", fulfillmentMethod: "all", cycleIndex: 1 });
  const segRows = await db.select().from(ltvSegments).where(eq(ltvSegments.segmentKey, segmentKey)).limit(1);
  const seg = segRows[0];
  const expectedCycles = seg ? Math.max(1, Number(seg.avgOrdersPerLifetime)) : 1;
  const expectedRevenueOre = Math.round(priceOre * expectedCycles);
  const estimatedCogsOre = Math.round(stack.totalCostOre * expectedCycles);
  const total = estimatedCogsOre + estimatedCacOre;
  if (expectedRevenueOre < estimatedCogsOre) {
    return {
      ok: false,
      level: "block",
      reason: `Forventet inntekt ${expectedRevenueOre} øre dekker ikke COGS ${estimatedCogsOre} øre`,
      expectedCycles,
      expectedRevenueOre,
      estimatedCogsOre,
      estimatedCacOre,
    };
  }
  if (expectedRevenueOre < total) {
    return {
      ok: false,
      level: "warn",
      reason: `Forventet inntekt ${expectedRevenueOre} øre < CAC + COGS ${total} øre`,
      expectedCycles,
      expectedRevenueOre,
      estimatedCogsOre,
      estimatedCacOre,
    };
  }
  return {
    ok: true,
    level: "ok",
    reason: "Pris dekker CAC + COGS over forventet livssyklus",
    expectedCycles,
    expectedRevenueOre,
    estimatedCogsOre,
    estimatedCacOre,
  };
}

export async function setProductSegmentOverride(
  tenantId: string | null,
  productId: string,
  segmentKey: string,
  notes?: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO product_segment_overrides (tenant_id, product_id, segment_key, notes)
    VALUES (${tenantId}, ${productId}, ${segmentKey}, ${notes ?? null})
    ON CONFLICT (tenant_id, product_id) DO UPDATE SET
      segment_key = EXCLUDED.segment_key,
      notes = EXCLUDED.notes
  `);
}

export async function deleteProductSegmentOverride(
  tenantId: string | null,
  productId: string,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM product_segment_overrides
    WHERE product_id = ${productId}
      AND (tenant_id = ${tenantId} OR (tenant_id IS NULL AND ${tenantId} IS NULL))
  `);
}
