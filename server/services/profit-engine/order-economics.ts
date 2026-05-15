// Task #2373 — Lønnsomhetsmotor Fase 2: snapshot av faktisk margin per ordre.
//
// PER-LINJE snapshot. Én rad pr. (order_id, product_id) i
// `orders_actual_economics`. Linje-spesifikke kost-ledd (cogs, inbound,
// fulfillment, return_reserve, overhead) skaleres med qty. Ordre-nivå
// kost-ledd (outbound_freight, psp_fee, marketing_cac, return_cost)
// apportioneres på linjene etter revenue-andel slik at produkt- og
// brand-rapporter blir presise for flerpunkt-ordre.
//
// Tre offentlige hooks:
//   - attachMarketingCac(orderId)   — UTM ↔ ad_spend (samme dag).
//   - snapshotOrderEconomics(orderId) — ved fulfillment/levering.
//   - recomputeOrderEconomics(orderId) — ved retur (godkjent/refundert).
//
// Pluss `processOrderEconomicsBackfill()` som backfiller terminale ordre
// uten snapshot. Loggføres via `automation_runs`.
//
// MERK: `orders` har INGEN `updatedAt`. Vi skriver snapshot-tilstand i
// egen tabell og kun de nye `marketing_acquisition_cost_ore`/
// `fulfillment_cost_ore`-kolonnene på orders.
import { sql, eq, and, gte, lte, inArray } from "drizzle-orm";
import { db } from "../../db";
import {
  orders,
  orderItems,
  withdrawalRequests,
  adSpend,
  products,
} from "@shared/schema";
import { logger } from "../../logger";
import { resolveCostStack, resolvePspFee, type ProfitScenario, type CostStack } from "./index";
import { withRunHistory } from "../automation/run-history";

const TAG = "OrderEconomics";

function pickChannel(order: typeof orders.$inferSelect): ProfitScenario["channel"] {
  if (order.subscriptionId || order.isRenewal) return "subscription";
  if (order.kind === "b2b" || order.priceListId) return "b2b";
  if (order.subscriptionCampaignId) return "campaign";
  return "b2c";
}

async function pickFulfillmentMethod(warehouseId: string | null): Promise<ProfitScenario["fulfillmentMethod"]> {
  if (!warehouseId) return "own_warehouse";
  try {
    const rows = await db.execute(sql`SELECT fulfillment_kind FROM warehouses WHERE id = ${warehouseId} LIMIT 1`);
    const kind = (rows.rows[0] as { fulfillment_kind?: string } | undefined)?.fulfillment_kind;
    switch (kind) {
      case "threepl": return "threepl";
      case "dropship_production": return "dropship_production";
      case "dropship_supplier": return "dropship_supplier";
      case "cross_dock": return "cross_dock";
      default: return "own_warehouse";
    }
  } catch {
    return "own_warehouse";
  }
}

function pickCycleIndex(order: typeof orders.$inferSelect): number | null {
  if (!(order.subscriptionId || order.isRenewal)) return null;
  if (order.sourceKind === "new" && !order.isRenewal) return 1;
  return 2;
}

function pspFromOrder(order: typeof orders.$inferSelect): { provider: string; scheme: string; currency: string } | null {
  if (!order.paymentMethod) return null;
  const pm = String(order.paymentMethod).toLowerCase();
  let provider = pm;
  let scheme = "card";
  if (pm.includes("vipps")) { provider = "vipps"; scheme = "wallet"; }
  else if (pm.includes("klarna")) { provider = "klarna"; scheme = "invoice"; }
  else if (pm.includes("invoice") || pm.includes("faktura")) { provider = "invoice"; scheme = "invoice"; }
  else if (pm.includes("stripe") || pm.includes("card")) { provider = "stripe"; scheme = "card"; }
  return { provider, scheme, currency: order.currency ?? "NOK" };
}

function sumStackByType(stack: CostStack): {
  cogs: number; inbound: number; fulfillment: number; shipping: number;
  pspFee: number; returnReserve: number; overhead: number;
} {
  let cogs = 0, inbound = 0, fulfillment = 0, shipping = 0, pspFee = 0, returnReserve = 0, overhead = 0;
  for (const l of stack.lines) {
    switch (l.componentType) {
      case "cogs": cogs += l.amountOre; break;
      case "inbound_freight": inbound += l.amountOre; break;
      case "fulfillment": fulfillment += l.amountOre; break;
      case "return_reserve": returnReserve += l.amountOre; break;
      case "overhead_allocation": overhead += l.amountOre; break;
      case "psp_fee":
      case "psp_fee_resolved": pspFee += l.amountOre; break;
      case "shipping_resolved": shipping += l.amountOre; break;
    }
  }
  return { cogs, inbound, fulfillment, shipping, pspFee, returnReserve, overhead };
}

async function computeReturnCost(orderId: string): Promise<number> {
  const rows = await db
    .select({
      refundAmount: withdrawalRequests.refundAmount,
      proposed: withdrawalRequests.proposedRefundAmount,
      status: withdrawalRequests.status,
    })
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.orderId, orderId));
  let total = 0;
  for (const r of rows) {
    if (r.status === "refunded" || r.status === "received" || r.status === "approved") {
      total += r.refundAmount ?? r.proposed ?? 0;
    }
  }
  return total;
}

export interface SnapshotResult {
  orderId: string;
  rows: number;
  grossRevenueOre: number;
  totalCostOre: number;
  contributionMarginOre: number;
  contributionMarginPct: number;
}

export async function snapshotOrderEconomics(orderId: string): Promise<SnapshotResult | null> {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return null;

  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const itemsWithProduct = items.filter((i) => i.productId);
  if (itemsWithProduct.length === 0) {
    // Ingen produkt-linjer å snapshote (legacy/tjeneste-ordre).
    return null;
  }

  const channel = pickChannel(order);
  const fulfillmentMethod = await pickFulfillmentMethod(order.warehouseId ?? null);
  const cycleIndex = pickCycleIndex(order);
  const paymentMethod = pspFromOrder(order) ?? undefined;

  const baseScenario: ProfitScenario = {
    channel,
    fulfillmentMethod,
    cycleIndex,
    paymentMethod,
    shippingZone: order.countryCode ?? "NO",
    originWarehouseId: order.warehouseId ?? null,
    originCountry: "NO",
  };

  // Per-linje resolve.
  type LineWork = {
    item: typeof items[number];
    productId: string;
    qty: number;
    grossOre: number;
    cogs: number; inbound: number; fulfillment: number;
    returnReserve: number; overhead: number;
    estimatedMargin: number;
    landed: number;
  };
  const lineWorks: LineWork[] = [];
  let grossRevenue = 0;
  for (const item of itemsWithProduct) {
    const productId = item.productId!;
    const stack = await resolveCostStack(productId, baseScenario, { priceForPctOre: item.unitPrice });
    const sums = sumStackByType(stack);
    const qty = item.quantity ?? 1;
    const grossOre = item.unitPrice * qty;
    const lw: LineWork = {
      item, productId, qty, grossOre,
      cogs: sums.cogs * qty,
      inbound: sums.inbound * qty,
      fulfillment: sums.fulfillment * qty,
      returnReserve: sums.returnReserve * qty,
      overhead: sums.overhead * qty,
      estimatedMargin: grossOre - (sums.cogs + sums.inbound + sums.fulfillment + sums.shipping + sums.pspFee + sums.returnReserve + sums.overhead) * qty,
      landed: (sums.cogs + sums.inbound) * qty,
    };
    lineWorks.push(lw);
    grossRevenue += grossOre;

    try {
      await db.update(orderItems)
        .set({
          landedCostOre: lw.landed,
          fulfillmentMethod,
          originWarehouseId: order.warehouseId ?? null,
        })
        .where(eq(orderItems.id, item.id));
    } catch (err) {
      logger.warn(TAG, "order_items snapshot update failed", { orderId, itemId: item.id, error: String(err) });
    }
  }

  // Order-level kost-ledd som skal apportioneres.
  let outboundFreight = 0;
  if (lineWorks.length > 0) {
    const stack = await resolveCostStack(lineWorks[0].productId, baseScenario, { priceForPctOre: order.orderValue ?? grossRevenue });
    outboundFreight = sumStackByType(stack).shipping;
  }
  let pspFee = 0;
  if (paymentMethod) {
    const pspLine = await resolvePspFee(grossRevenue, paymentMethod, order.tenantId ?? null);
    if (pspLine) pspFee = pspLine.amountOre;
  }
  const marketingCac = order.marketingAcquisitionCostOre ?? 0;
  const returnCost = await computeReturnCost(orderId);

  // Brand-id pr. produkt (én SQL-spørring).
  const productIds = Array.from(new Set(lineWorks.map((l) => l.productId)));
  const brandRows = await db
    .select({ id: products.id, brandId: products.brandId })
    .from(products)
    .where(inArray(products.id, productIds));
  const brandByProduct = new Map(brandRows.map((r) => [r.id, r.brandId ?? null]));

  // Apportionering + UPSERT pr. linje.
  const vatRate = order.vatRateOverride ?? 25;

  // Slett rader for produkter som ikke lenger er på ordren (f.eks. linje
  // ble fjernet før recompute) — holder snapshotten konsistent.
  // Drop rader for produkter som ikke lenger ligger på ordren — bygges
  // som parametrert IN-liste (pg-node tolker ikke `ALL(${array})`).
  if (productIds.length > 0) {
    const placeholders = sql.join(productIds.map((p) => sql`${p}`), sql`, `);
    await db.execute(sql`
      DELETE FROM orders_actual_economics
      WHERE order_id = ${orderId}
        AND product_id NOT IN (${placeholders})
    `);
  }

  let totalSnappedCost = 0;
  let totalSnappedMargin = 0;
  for (const lw of lineWorks) {
    const share = grossRevenue > 0 ? lw.grossOre / grossRevenue : 1 / lineWorks.length;
    const lineOutbound = Math.round(outboundFreight * share);
    const linePsp = Math.round(pspFee * share);
    const lineCac = Math.round(marketingCac * share);
    const lineReturnCost = Math.round(returnCost * share);

    const lineGross = lw.grossOre;
    const lineVat = Math.round((lineGross * vatRate) / (100 + vatRate));
    const lineNet = lineGross - lineVat;
    const lineCost = lw.cogs + lw.inbound + lw.fulfillment + lw.returnReserve + lw.overhead
      + lineOutbound + linePsp + lineCac + lineReturnCost;
    const lineMargin = lineNet - lineCost;
    const linePct = lineNet > 0 ? (lineMargin / lineNet) * 100 : 0;
    const estimatedPct = lineGross > 0 ? (lw.estimatedMargin / lineGross) * 100 : 0;
    totalSnappedCost += lineCost;
    totalSnappedMargin += lineMargin;

    await db.execute(sql`
      INSERT INTO orders_actual_economics (
        order_id, product_id, tenant_id, front_id, brand_id, channel, fulfillment_method,
        cycle_index, quantity,
        cogs_ore, inbound_freight_ore, fulfillment_ore, outbound_freight_ore,
        psp_fee_ore, marketing_cac_ore, return_reserve_ore, return_cost_ore,
        overhead_allocation_ore,
        gross_revenue_ore, vat_ore, net_revenue_ore, total_cost_ore,
        contribution_margin_ore, contribution_margin_pct,
        estimated_margin_ore, estimated_margin_pct,
        scenario_snapshot, computed_at, recomputed_at
      ) VALUES (
        ${orderId}, ${lw.productId}, ${order.tenantId ?? null}, ${order.frontId ?? null},
        ${brandByProduct.get(lw.productId) ?? null},
        ${channel}, ${fulfillmentMethod}, ${cycleIndex}, ${lw.qty},
        ${lw.cogs}, ${lw.inbound}, ${lw.fulfillment}, ${lineOutbound},
        ${linePsp}, ${lineCac}, ${lw.returnReserve}, ${lineReturnCost},
        ${lw.overhead},
        ${lineGross}, ${lineVat}, ${lineNet}, ${lineCost},
        ${lineMargin}, ${linePct.toFixed(4)},
        ${lw.estimatedMargin}, ${estimatedPct.toFixed(4)},
        ${JSON.stringify(baseScenario)}::jsonb, now(), NULL
      )
      ON CONFLICT (order_id, product_id) DO UPDATE SET
        tenant_id = EXCLUDED.tenant_id,
        front_id = EXCLUDED.front_id,
        brand_id = EXCLUDED.brand_id,
        channel = EXCLUDED.channel,
        fulfillment_method = EXCLUDED.fulfillment_method,
        cycle_index = EXCLUDED.cycle_index,
        quantity = EXCLUDED.quantity,
        cogs_ore = EXCLUDED.cogs_ore,
        inbound_freight_ore = EXCLUDED.inbound_freight_ore,
        fulfillment_ore = EXCLUDED.fulfillment_ore,
        outbound_freight_ore = EXCLUDED.outbound_freight_ore,
        psp_fee_ore = EXCLUDED.psp_fee_ore,
        marketing_cac_ore = EXCLUDED.marketing_cac_ore,
        return_reserve_ore = EXCLUDED.return_reserve_ore,
        return_cost_ore = EXCLUDED.return_cost_ore,
        overhead_allocation_ore = EXCLUDED.overhead_allocation_ore,
        gross_revenue_ore = EXCLUDED.gross_revenue_ore,
        vat_ore = EXCLUDED.vat_ore,
        net_revenue_ore = EXCLUDED.net_revenue_ore,
        total_cost_ore = EXCLUDED.total_cost_ore,
        contribution_margin_ore = EXCLUDED.contribution_margin_ore,
        contribution_margin_pct = EXCLUDED.contribution_margin_pct,
        estimated_margin_ore = EXCLUDED.estimated_margin_ore,
        estimated_margin_pct = EXCLUDED.estimated_margin_pct,
        scenario_snapshot = EXCLUDED.scenario_snapshot,
        recomputed_at = now()
    `);
  }

  // Snapshot fulfillment_cost_ore på orders (frakt-ut + fulfillment-kost
  // for hele ordren). Ingen updated_at!
  try {
    const orderFulfillment = lineWorks.reduce((s, l) => s + l.fulfillment, 0) + outboundFreight;
    await db.execute(sql`
      UPDATE orders SET fulfillment_cost_ore = ${orderFulfillment}
      WHERE id = ${orderId}
    `);
  } catch (err) {
    logger.warn(TAG, "orders.fulfillment_cost_ore update failed", { orderId, error: String(err) });
  }

  return {
    orderId,
    rows: lineWorks.length,
    grossRevenueOre: grossRevenue,
    totalCostOre: totalSnappedCost,
    contributionMarginOre: totalSnappedMargin,
    contributionMarginPct: grossRevenue > 0 ? (totalSnappedMargin / Math.max(1, grossRevenue - Math.round((grossRevenue * vatRate) / (100 + vatRate)))) * 100 : 0,
  };
}

// ---------------------------------------------------------------------------
// Marketing CAC: utled fra UTM/kampanje + ad_spend ± samme dag.
// CAC = sum(spend) / antall ordre i samme vindu med samme utm_source.
// Konservativ tilnærming: ser på 24t-vinduet rundt order.createdAt.
// ---------------------------------------------------------------------------
export async function attachMarketingCac(orderId: string): Promise<number | null> {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order || !order.utmSource) return null;

  const platform = order.utmSource.toLowerCase();
  const day = new Date(order.createdAt);
  const dayStart = new Date(day);
  dayStart.setUTCHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

  const spendRows = await db
    .select()
    .from(adSpend)
    .where(and(
      gte(adSpend.date, dayStart),
      lte(adSpend.date, dayEnd),
      sql`LOWER(${adSpend.platform}) = ${platform}`,
    ));
  if (spendRows.length === 0) return null;
  const totalSpend = spendRows.reduce((s, r) => s + (r.spend ?? 0), 0);
  const totalConversions = spendRows.reduce((s, r) => s + (r.conversions ?? 0), 0);

  let denom = totalConversions;
  if (denom <= 0) {
    const orderCount = await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM orders
      WHERE LOWER(utm_source) = ${platform}
        AND created_at >= ${dayStart}
        AND created_at < ${dayEnd}
    `);
    denom = (orderCount.rows[0] as { n?: number } | undefined)?.n ?? 1;
  }
  if (denom <= 0) denom = 1;
  const cac = Math.round(totalSpend / denom);

  await db.execute(sql`
    UPDATE orders SET marketing_acquisition_cost_ore = ${cac} WHERE id = ${orderId}
  `);
  return cac;
}

export async function recomputeOrderEconomics(orderId: string): Promise<SnapshotResult | null> {
  try {
    await attachMarketingCac(orderId);
  } catch (err) {
    logger.warn(TAG, "attachMarketingCac during recompute failed", { orderId, error: String(err) });
  }
  return snapshotOrderEconomics(orderId);
}

// ---------------------------------------------------------------------------
// Backfill — terminale ordre uten snapshot, eller hvor snapshot er > 7 dager
// gammelt og uten recompute. Idempotent.
// ---------------------------------------------------------------------------
export async function processOrderEconomicsBackfill(opts: { batchSize?: number } = {}): Promise<{ processed: number; failed: number }> {
  const batchSize = Math.max(50, Math.min(2000, opts.batchSize ?? 500));
  return withRunHistory(
    { kind: "order_economics_backfill", referenceId: "scheduler", details: { batchSize } },
    async () => {
      const rows = await db.execute(sql`
        SELECT DISTINCT o.id FROM orders o
        LEFT JOIN orders_actual_economics e ON e.order_id = o.id
        WHERE o.status IN ('completed','shipped','delivered','refunded')
          AND (
            e.order_id IS NULL
            OR (e.recomputed_at IS NULL AND e.computed_at < now() - interval '7 days')
          )
        ORDER BY o.id
        LIMIT ${batchSize}
      `);
      let processed = 0, failed = 0;
      for (const row of rows.rows as Array<{ id: string }>) {
        try {
          await snapshotOrderEconomics(row.id);
          processed += 1;
        } catch (err) {
          failed += 1;
          logger.warn(TAG, "backfill snapshot failed", { orderId: row.id, error: String(err) });
        }
      }
      logger.info(TAG, `Backfill done: ${processed} ok, ${failed} failed`);
      return { processed, failed };
    },
  );
}
