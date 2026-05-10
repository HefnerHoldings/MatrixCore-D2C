// Task #1970 — Stykk-forecast per SKU per warehouse.
//
// Bygger P50/P90-prognose i ANTALL ENHETER (ikke kroner) for et gitt SKU
// — eventuelt avgrenset til ett warehouse — og persisterer resultatet i
// `demand_forecasts`. Modellen er den samme Holt-Winters-kjernen som
// `income-forecast.ts` bruker for omsetning, men vi mater den med
// daglig stykk-salg fra `order_items` (gating på `orders.created_at`),
// pluss et deterministisk abo-bidrag basert på aktive abonnementer som
// peker på SKU-en via `subscription_plans.product_id`.
//
// Per-warehouse-fordeling: vi har enda ikke `warehouse_id` på
// `order_items`/`orders` (L-3-task), så vi bruker `stock_per_warehouse`
// som proxy: hvor stor andel av nåværende beholdning av SKU-en ligger
// på dette lageret. Hvis ingen warehouse har positiv beholdning av
// SKU-en, faller vi tilbake til lik fordeling mellom warehouses som
// SKU-en finnes på.
//
// I tillegg gjør vi ABC/XYZ-klassifisering av alle SKU-er (skrives på
// `product_inventory.abc_class` / `xyz_class`) — A/B/C basert på
// Pareto-andel av enhets-omsetning siste 90 dager, X/Y/Z basert på
// coefficient-of-variation på ukentlig stykk-etterspørsel.

import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "../db";
import {
  orders,
  orderItems,
  subscriptions,
  subscriptionPlans,
  products,
  productInventory,
  subscriptionCampaigns,
} from "@shared/schema";
import {
  stockPerWarehouse,
  warehouses,
  demandForecasts,
  inventorySettingsPerSkuWarehouse,
  suppliers,
  purchaseOrders,
  purchaseOrderLines,
} from "@shared/schema/inventory-ext";
import {
  fitHoltWinters,
  bootstrapBandsHoltWinters,
} from "./income-forecast";
import { logger } from "../logger";
import { ensureInventoryExtTables } from "./inventory-ext-ensure";

const TAG = "DemandForecast";
const HISTORY_DAYS = 90;
const TZ = "Europe/Oslo";

// ---------------------------------------------------------------------------
// Date helpers — speiler income-forecast så vi får samme bucket-kant.
// ---------------------------------------------------------------------------
function osloDateKey(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function dayOfWeekOslo(d: Date): number {
  const wd = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, weekday: "short",
  }).format(d);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd);
}
function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

// ---------------------------------------------------------------------------
// Datafetching: daglig stykk-salg per SKU.
// ---------------------------------------------------------------------------

export interface UnitsHistory {
  dates: string[];
  units: number[];   // engangs-salg (ikke renewals) — modellens treningssett
  dows: number[];
}

async function fetchUnitsHistory(sku: string, days: number = HISTORY_DAYS): Promise<UnitsHistory> {
  const today = new Date();
  const dates: string[] = [];
  const dows: number[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(today, -i);
    dates.push(osloDateKey(d));
    dows.push(dayOfWeekOslo(d));
  }
  const units = Array(days).fill(0);
  const start = new Date(`${dates[0]}T00:00:00Z`);
  const end = addDays(new Date(`${dates[dates.length - 1]}T00:00:00Z`), 1);

  let rows: Array<{ createdAt: Date; quantity: number; isRenewal: boolean | null }> = [];
  try {
    rows = await db
      .select({
        createdAt: orders.createdAt,
        quantity: orderItems.quantity,
        isRenewal: orders.isRenewal,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(
        eq(orderItems.sku, sku),
        gte(orders.createdAt, start),
        lte(orders.createdAt, end),
        sql`${orders.status} NOT IN ('cancelled', 'failed')`,
      ));
  } catch (err) {
    logger.warn(TAG, "units history fetch failed", { sku, error: String(err) });
  }

  const idx = new Map(dates.map((d, i) => [d, i]));
  for (const r of rows) {
    // Bare engangs-salg trener modellen — abo-bidrag legges på toppen
    // deterministisk fra aktive subscriptions så vi ikke dobbelt-teller.
    if (r.isRenewal) continue;
    const i = idx.get(osloDateKey(r.createdAt));
    if (i === undefined) continue;
    units[i] += r.quantity ?? 0;
  }
  return { dates, units, dows };
}

// ---------------------------------------------------------------------------
// Abo-bidrag: aktive subscriptions × quantityPerDelivery / cycle-dager.
// Mappes til SKU via subscription_plans.product_id → product_inventory.sku.
// ---------------------------------------------------------------------------

function cycleToDays(unit: string | null, value: number | null): number {
  const v = Math.max(1, value ?? 1);
  switch ((unit ?? "month").toLowerCase()) {
    case "day": return v;
    case "week": return v * 7;
    case "month": return v * 30;
    case "year": return v * 365;
    default: return v * 30;
  }
}

async function fetchSubscriptionUnitsPerDay(sku: string): Promise<number> {
  // Finn produkt-id for SKU.
  let productId: string | null = null;
  try {
    const inv = await db
      .select({ productId: productInventory.productId })
      .from(productInventory)
      .where(eq(productInventory.sku, sku))
      .limit(1);
    productId = inv[0]?.productId ?? null;
  } catch (err) {
    logger.warn(TAG, "product lookup for SKU failed", { sku, error: String(err) });
  }
  if (!productId) return 0;

  let planRows: Array<{
    planId: string;
    cycleUnit: string | null;
    cycleValue: number | null;
    qtyPerDelivery: number | null;
  }> = [];
  try {
    planRows = await db
      .select({
        planId: subscriptionPlans.id,
        cycleUnit: subscriptionPlans.cycleFrequencyUnit,
        cycleValue: subscriptionPlans.cycleFrequencyValue,
        qtyPerDelivery: subscriptionPlans.quantityPerDelivery,
      })
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.productId, productId));
  } catch (err) {
    logger.warn(TAG, "subscription plans lookup failed", { sku, error: String(err) });
  }
  if (planRows.length === 0) return 0;

  let total = 0;
  for (const plan of planRows) {
    let activeCount = 0;
    try {
      const r = await db
        .select({ c: sql<number>`count(*)::int` })
        .from(subscriptions)
        .where(and(
          eq(subscriptions.planId, plan.planId),
          sql`${subscriptions.status} IN ('active', 'paused')`,
        ));
      activeCount = r[0]?.c ?? 0;
    } catch (err) {
      logger.warn(TAG, "active sub count failed", { sku, error: String(err) });
    }
    if (activeCount === 0) continue;
    const qty = Math.max(1, plan.qtyPerDelivery ?? 1);
    const days = cycleToDays(plan.cycleUnit, plan.cycleValue);
    total += (activeCount * qty) / days;
  }
  return total;
}

// ---------------------------------------------------------------------------
// Warehouse-andel for SKU.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Kampanje-signal: hent aktive subscription_campaigns som overlapper
// horisonten og hvis plan peker på SKU-ens produkt. Hver overlappende
// kampanje gir et lite multiplikativt løft (15 %), capped på 50 % totalt.
// Dette er en deterministisk, konservativ proxy inntil vi har egne
// product-campaign-windows; uten den får forecast'en ingen forhåndssignal
// om planlagt markedstrykk.
// ---------------------------------------------------------------------------
async function fetchCampaignUplift(
  sku: string,
  horizonStart: Date,
  horizonEnd: Date,
): Promise<number> {
  let productId: string | null = null;
  try {
    const inv = await db
      .select({ productId: productInventory.productId })
      .from(productInventory)
      .where(eq(productInventory.sku, sku))
      .limit(1);
    productId = inv[0]?.productId ?? null;
  } catch (err) {
    logger.warn(TAG, "campaign uplift product lookup failed", { sku, error: String(err) });
  }
  if (!productId) return 0;

  try {
    const rows = await db
      .select({ id: subscriptionCampaigns.id })
      .from(subscriptionCampaigns)
      .innerJoin(subscriptionPlans, eq(subscriptionCampaigns.planId, subscriptionPlans.id))
      .where(and(
        eq(subscriptionPlans.productId, productId),
        eq(subscriptionCampaigns.status, "active"),
        sql`(${subscriptionCampaigns.validFrom} IS NULL OR ${subscriptionCampaigns.validFrom} <= ${horizonEnd})`,
        sql`(${subscriptionCampaigns.validUntil} IS NULL OR ${subscriptionCampaigns.validUntil} >= ${horizonStart})`,
      ));
    // 15 % per overlappende kampanje, capped på 50 %.
    return Math.min(0.5, rows.length * 0.15);
  } catch (err) {
    logger.warn(TAG, "campaign uplift fetch failed", { sku, error: String(err) });
    return 0;
  }
}

async function fetchWarehouseShare(sku: string, warehouseId: string): Promise<number> {
  try {
    const rows = await db
      .select({ warehouseId: stockPerWarehouse.warehouseId, quantity: stockPerWarehouse.quantity })
      .from(stockPerWarehouse)
      .where(eq(stockPerWarehouse.sku, sku));
    if (rows.length === 0) return 1; // ingen distribusjons-data → all etterspørsel mot warehouse
    const positive = rows.filter((r) => (r.quantity ?? 0) > 0);
    if (positive.length > 0) {
      const total = positive.reduce((s, r) => s + (r.quantity ?? 0), 0);
      const wh = positive.find((r) => r.warehouseId === warehouseId);
      if (!wh || total === 0) return 0;
      return (wh.quantity ?? 0) / total;
    }
    // Fallback: lik fordeling mellom warehouses som har SKU registrert.
    const has = rows.find((r) => r.warehouseId === warehouseId);
    if (!has) return 0;
    return 1 / rows.length;
  } catch (err) {
    logger.warn(TAG, "warehouse share lookup failed", { sku, warehouseId, error: String(err) });
    return 1;
  }
}

// ---------------------------------------------------------------------------
// Hoved-API: bygg forecast for ett SKU (eventuelt avgrenset til warehouse).
// ---------------------------------------------------------------------------

export interface DemandForecastResult {
  sku: string;
  warehouseId: string | null;
  horizonDays: number;
  modelVersion: string;
  generatedAt: Date;
  historyDates: string[];
  historyUnits: number[];
  forecastDates: string[];
  forecastP50: number[];
  forecastP90: number[];
  total30P50: number;
  total30P90: number;
  total60P50: number;
  total90P50: number;
  total90P90: number;
  avgDailySubscriptionUnits: number;
  avgDailyOneTimeUnits: number;
}

export async function buildDemandForecast(
  sku: string,
  warehouseId: string | null,
  horizonDays: number = 90,
): Promise<DemandForecastResult> {
  const horizon = Math.max(7, Math.min(180, Math.round(horizonDays)));
  const history = await fetchUnitsHistory(sku);
  const subUnitsPerDay = await fetchSubscriptionUnitsPerDay(sku);
  const share = warehouseId ? await fetchWarehouseShare(sku, warehouseId) : 1;
  const horizonStart = new Date();
  const horizonEnd = addDays(horizonStart, horizon);
  const campaignUplift = await fetchCampaignUplift(sku, horizonStart, horizonEnd);

  // Skaler historikk og abo-bidrag med lager-andelen.
  const scaledHistory = history.units.map((v) => v * share);
  const scaledSubPerDay = subUnitsPerDay * share;

  // Tren modellen på engangs-salgs-historikk (ikke abo) for å unngå
  // dobbelttelling: abo legges på toppen som fast tikk.
  const today = new Date();
  const forecastDates: string[] = [];
  const forecastDows: number[] = [];
  for (let i = 1; i <= horizon; i++) {
    const d = addDays(today, i);
    forecastDates.push(osloDateKey(d));
    forecastDows.push(dayOfWeekOslo(d));
  }

  let p50: number[] = Array(horizon).fill(0);
  let p90: number[] = Array(horizon).fill(0);
  // Bootstrap krever ≥14 dagers historikk — ellers degraderer vi til
  // ren naive (mean of last N + sub-bidrag) så små SKU-er ikke krasjer.
  const nonZero = scaledHistory.filter((v) => v > 0).length;
  if (nonZero >= 14) {
    try {
      const model = fitHoltWinters(scaledHistory, history.dows);
      const bands = bootstrapBandsHoltWinters(model, forecastDows);
      p50 = bands.p50;
      // bootstrapBandsHoltWinters gir P10/P50/P90 — vi vil ha P90 (øvre).
      p90 = bands.p90;
    } catch (err) {
      logger.warn(TAG, "Holt-Winters fit failed, using naive fallback", { sku, error: String(err) });
    }
  }
  if (nonZero < 14 || p50.every((v) => v === 0)) {
    // Naive: gjennomsnittet av siste 14 dager (eller all historikk).
    const tail = scaledHistory.slice(-14);
    const mean = tail.reduce((s, v) => s + v, 0) / Math.max(1, tail.length);
    p50 = Array(horizon).fill(mean);
    // P90 = mean × 1.5 + 1 enhet sikkerhetsmargin når data er tynt.
    p90 = Array(horizon).fill(mean * 1.5 + 1);
  }

  // Legg på abo-bidrag (deterministisk, jevnt fordelt per dag) og
  // kampanje-uplift (multiplikativt) på baseline-engangs-salg.
  const dailySub = scaledSubPerDay;
  const upliftMul = 1 + campaignUplift;
  for (let i = 0; i < horizon; i++) {
    p50[i] = Math.max(0, p50[i] * upliftMul + dailySub);
    p90[i] = Math.max(p50[i], p90[i] * upliftMul + dailySub);
  }

  const sum = (arr: number[], n: number) =>
    Math.round(arr.slice(0, n).reduce((s, v) => s + v, 0));

  const total30P50 = sum(p50, 30);
  const total30P90 = sum(p90, 30);
  const total60P50 = sum(p50, 60);
  const total90P50 = sum(p50, 90);
  const total90P90 = sum(p90, 90);

  const avgDailyOneTime = scaledHistory.length
    ? scaledHistory.reduce((s, v) => s + v, 0) / scaledHistory.length
    : 0;

  return {
    sku,
    warehouseId,
    horizonDays: horizon,
    modelVersion: "holt-winters-v1",
    generatedAt: new Date(),
    historyDates: history.dates,
    historyUnits: scaledHistory.map((v) => Math.round(v * 100) / 100),
    forecastDates,
    forecastP50: p50.map((v) => Math.max(0, Math.round(v * 100) / 100)),
    forecastP90: p90.map((v) => Math.max(0, Math.round(v * 100) / 100)),
    total30P50,
    total30P90,
    total60P50,
    total90P50,
    total90P90,
    avgDailySubscriptionUnits: Math.round(dailySub * 100) / 100,
    avgDailyOneTimeUnits: Math.round(avgDailyOneTime * 100) / 100,
  };
}

// ---------------------------------------------------------------------------
// Persistering — UPSERT på (sku, warehouse_id, horizon_days).
// ---------------------------------------------------------------------------

type ExecuteResultLike = { rowCount?: number | null; rows?: unknown[] };

export async function persistDemandForecast(result: DemandForecastResult): Promise<void> {
  await ensureInventoryExtTables();
  // Bruker raw SQL for UPSERT siden de partielle UNIQUE-indeksene
  // (en for warehouse_id IS NULL, en for IS NOT NULL) ikke kan refereres
  // direkte i Drizzle's onConflictDoUpdate uten en konstruert constraint.
  // To-stegs flow: prøv UPDATE først; om 0 rader påvirket, INSERT.
  const updated = (await db.execute(sql`
    UPDATE demand_forecasts SET
      generated_at = ${result.generatedAt},
      model_version = ${result.modelVersion},
      history_dates = ${JSON.stringify(result.historyDates)}::jsonb,
      history_units = ${JSON.stringify(result.historyUnits)}::jsonb,
      forecast_dates = ${JSON.stringify(result.forecastDates)}::jsonb,
      forecast_p50 = ${JSON.stringify(result.forecastP50)}::jsonb,
      forecast_p90 = ${JSON.stringify(result.forecastP90)}::jsonb,
      total_30_p50 = ${result.total30P50},
      total_30_p90 = ${result.total30P90},
      total_60_p50 = ${result.total60P50},
      total_90_p50 = ${result.total90P50},
      total_90_p90 = ${result.total90P90},
      avg_daily_subscription_units = ${Math.round(result.avgDailySubscriptionUnits)},
      avg_daily_one_time_units = ${Math.round(result.avgDailyOneTimeUnits)}
    WHERE sku = ${result.sku}
      AND horizon_days = ${result.horizonDays}
      AND ${result.warehouseId === null
        ? sql`warehouse_id IS NULL`
        : sql`warehouse_id = ${result.warehouseId}`}
  `)) as unknown as ExecuteResultLike;
  // Drizzle/Neon returnerer enten `rowCount` (pg) eller en `rows`-array
  // (neon http). Vi behandler begge — uten any-escape.
  const affected =
    (typeof updated.rowCount === "number" ? updated.rowCount : null) ??
    (Array.isArray(updated.rows) ? updated.rows.length : 0);
  if (affected > 0) return;

  await db.insert(demandForecasts).values({
    sku: result.sku,
    warehouseId: result.warehouseId,
    horizonDays: result.horizonDays,
    generatedAt: result.generatedAt,
    modelVersion: result.modelVersion,
    historyDates: result.historyDates,
    historyUnits: result.historyUnits,
    forecastDates: result.forecastDates,
    forecastP50: result.forecastP50,
    forecastP90: result.forecastP90,
    total30P50: result.total30P50,
    total30P90: result.total30P90,
    total60P50: result.total60P50,
    total90P50: result.total90P50,
    total90P90: result.total90P90,
    avgDailySubscriptionUnits: Math.round(result.avgDailySubscriptionUnits),
    avgDailyOneTimeUnits: Math.round(result.avgDailyOneTimeUnits),
  });
}

export async function getLatestDemandForecast(
  sku: string,
  warehouseId: string | null,
  horizonDays: number = 90,
): Promise<DemandForecastResult | null> {
  await ensureInventoryExtTables();
  const rows = await db
    .select()
    .from(demandForecasts)
    .where(and(
      eq(demandForecasts.sku, sku),
      eq(demandForecasts.horizonDays, horizonDays),
      warehouseId === null
        ? sql`${demandForecasts.warehouseId} IS NULL`
        : eq(demandForecasts.warehouseId, warehouseId),
    ))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    sku: row.sku,
    warehouseId: row.warehouseId ?? null,
    horizonDays: row.horizonDays,
    modelVersion: row.modelVersion,
    generatedAt: row.generatedAt,
    historyDates: (row.historyDates as string[]) ?? [],
    historyUnits: (row.historyUnits as number[]) ?? [],
    forecastDates: (row.forecastDates as string[]) ?? [],
    forecastP50: (row.forecastP50 as number[]) ?? [],
    forecastP90: (row.forecastP90 as number[]) ?? [],
    total30P50: row.total30P50,
    total30P90: row.total30P90,
    total60P50: row.total60P50,
    total90P50: row.total90P50,
    total90P90: row.total90P90,
    avgDailySubscriptionUnits: row.avgDailySubscriptionUnits,
    avgDailyOneTimeUnits: row.avgDailyOneTimeUnits,
  };
}

// ---------------------------------------------------------------------------
// Daglig batch-job: forecast for topp-N SKUer per warehouse.
// ---------------------------------------------------------------------------

const DEFAULT_TOP_N_PER_WAREHOUSE = 50;

export async function runDailyDemandForecastJob(opts: {
  topN?: number;
  horizonDays?: number;
} = {}): Promise<{ skusForecasted: number; warehousesProcessed: number }> {
  await ensureInventoryExtTables();
  const topN = opts.topN ?? DEFAULT_TOP_N_PER_WAREHOUSE;
  const horizon = opts.horizonDays ?? 90;

  // Aktive lagre.
  const whRows = await db
    .select({ id: warehouses.id })
    .from(warehouses)
    .where(eq(warehouses.isActive, true));
  let skusForecasted = 0;
  let warehousesProcessed = 0;

  for (const wh of whRows) {
    // Topp-N SKUer per warehouse målt på siste 30 dagers stykk-salg
    // (fallback: nåværende beholdning).
    const since = addDays(new Date(), -30);
    const topRows = await db
      .select({
        sku: orderItems.sku,
        units: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)::int`.as("units"),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(stockPerWarehouse, eq(stockPerWarehouse.sku, orderItems.sku))
      .where(and(
        eq(stockPerWarehouse.warehouseId, wh.id),
        gte(orders.createdAt, since),
        sql`${orderItems.sku} IS NOT NULL`,
      ))
      .groupBy(orderItems.sku)
      .orderBy(sql`SUM(${orderItems.quantity}) DESC NULLS LAST`)
      .limit(topN);

    let skus = topRows.map((r) => r.sku).filter((s): s is string => !!s);

    // Fallback: hvis ingen salg, ta SKUer med beholdning på lageret.
    if (skus.length === 0) {
      const stockRows = await db
        .select({ sku: stockPerWarehouse.sku })
        .from(stockPerWarehouse)
        .where(eq(stockPerWarehouse.warehouseId, wh.id))
        .limit(topN);
      skus = stockRows.map((r) => r.sku).filter((s): s is string => !!s);
    }

    for (const sku of skus) {
      try {
        const result = await buildDemandForecast(sku, wh.id, horizon);
        await persistDemandForecast(result);
        skusForecasted++;
      } catch (err) {
        logger.warn(TAG, "forecast for SKU failed", { sku, warehouseId: wh.id, error: String(err) });
      }
    }
    warehousesProcessed++;
  }

  // Lag også global forecast for samme SKU-univers (warehouse_id NULL).
  const globalSkusSet = new Set<string>();
  try {
    const since = addDays(new Date(), -30);
    const rows = await db
      .select({ sku: orderItems.sku })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(
        gte(orders.createdAt, since),
        sql`${orderItems.sku} IS NOT NULL`,
      ))
      .groupBy(orderItems.sku)
      .orderBy(sql`SUM(${orderItems.quantity}) DESC NULLS LAST`)
      .limit(topN);
    for (const r of rows) if (r.sku) globalSkusSet.add(r.sku);
  } catch (err) {
    logger.warn(TAG, "global SKU enumerate failed", { error: String(err) });
  }
  for (const sku of globalSkusSet) {
    try {
      const result = await buildDemandForecast(sku, null, horizon);
      await persistDemandForecast(result);
      skusForecasted++;
    } catch (err) {
      logger.warn(TAG, "global forecast for SKU failed", { sku, error: String(err) });
    }
  }

  logger.info(TAG, "daily demand forecast job complete", { skusForecasted, warehousesProcessed });
  return { skusForecasted, warehousesProcessed };
}

// ---------------------------------------------------------------------------
// Ukentlig ABC/XYZ-klassifisering.
//   ABC: rangér SKUer på enhets-omsetning (qty × unit_price) siste 90 dager.
//        A = topp 80% kumulativt, B = neste 15%, C = siste 5%.
//   XYZ: coefficient of variation av ukentlig stykk-etterspørsel.
//        X < 0.5, Y 0.5–1.0, Z > 1.0.
// ---------------------------------------------------------------------------

export async function runWeeklyAbcXyzClassification(): Promise<{ skusClassified: number }> {
  await ensureInventoryExtTables();
  const since = addDays(new Date(), -HISTORY_DAYS);

  // Aggregér enhets-omsetning og hent rå daglige enheter for CV.
  let aggRows: Array<{ sku: string | null; revenueOre: number | string | null }> = [];
  try {
    aggRows = await db
      .select({
        sku: orderItems.sku,
        revenueOre: sql<number>`COALESCE(SUM(${orderItems.quantity} * ${orderItems.unitPrice}), 0)::bigint`.as("rev"),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(
        gte(orders.createdAt, since),
        sql`${orderItems.sku} IS NOT NULL`,
        sql`${orders.status} NOT IN ('cancelled', 'failed')`,
      ))
      .groupBy(orderItems.sku);
  } catch (err) {
    logger.warn(TAG, "ABC aggregate failed", { error: String(err) });
    return { skusClassified: 0 };
  }

  const validRows = aggRows
    .filter((r): r is { sku: string; revenueOre: number | string | null } => !!r.sku)
    .map((r) => ({ sku: r.sku, revenueOre: Number(r.revenueOre ?? 0) }))
    .sort((a, b) => b.revenueOre - a.revenueOre);
  const totalRevenue = validRows.reduce((s, r) => s + r.revenueOre, 0);

  // ABC-cut: kumulativ andel.
  const abcMap = new Map<string, "A" | "B" | "C">();
  let cum = 0;
  for (const r of validRows) {
    cum += r.revenueOre;
    const share = totalRevenue > 0 ? cum / totalRevenue : 0;
    if (share <= 0.8) abcMap.set(r.sku, "A");
    else if (share <= 0.95) abcMap.set(r.sku, "B");
    else abcMap.set(r.sku, "C");
  }

  // XYZ: hent daglige enheter per SKU, bucket til uker, regn CV.
  let dailyRows: Array<{ sku: string | null; day: string; qty: number }> = [];
  try {
    dailyRows = await db
      .select({
        sku: orderItems.sku,
        day: sql<string>`to_char(${orders.createdAt} AT TIME ZONE 'Europe/Oslo', 'IYYY-IW')`.as("week"),
        qty: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)::int`.as("qty"),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(
        gte(orders.createdAt, since),
        sql`${orderItems.sku} IS NOT NULL`,
        sql`${orders.status} NOT IN ('cancelled', 'failed')`,
      ))
      .groupBy(
        orderItems.sku,
        sql`to_char(${orders.createdAt} AT TIME ZONE 'Europe/Oslo', 'IYYY-IW')`,
      );
  } catch (err) {
    logger.warn(TAG, "XYZ aggregate failed", { error: String(err) });
  }

  const skuWeekly = new Map<string, number[]>();
  for (const r of dailyRows) {
    if (!r.sku) continue;
    const arr = skuWeekly.get(r.sku) ?? [];
    arr.push(Number(r.qty) || 0);
    skuWeekly.set(r.sku, arr);
  }

  const xyzMap = new Map<string, "X" | "Y" | "Z">();
  for (const [sku, weekly] of skuWeekly) {
    if (weekly.length < 3) {
      xyzMap.set(sku, "Z"); // for lite data → erratisk inntil videre
      continue;
    }
    const mean = weekly.reduce((s, v) => s + v, 0) / weekly.length;
    if (mean <= 0) { xyzMap.set(sku, "Z"); continue; }
    const variance = weekly.reduce((s, v) => s + (v - mean) ** 2, 0) / weekly.length;
    const cv = Math.sqrt(variance) / mean;
    if (cv < 0.5) xyzMap.set(sku, "X");
    else if (cv <= 1.0) xyzMap.set(sku, "Y");
    else xyzMap.set(sku, "Z");
  }

  // Skriv tilbake til product_inventory. SKUer uten salg får null/null.
  const allSkus = new Set<string>([...abcMap.keys(), ...xyzMap.keys()]);
  let skusClassified = 0;
  for (const sku of allSkus) {
    const abc = abcMap.get(sku) ?? null;
    const xyz = xyzMap.get(sku) ?? null;
    try {
      await db.execute(sql`
        UPDATE product_inventory
        SET abc_class = ${abc},
            xyz_class = ${xyz},
            abc_xyz_classified_at = NOW()
        WHERE sku = ${sku}
      `);
      skusClassified++;
    } catch (err) {
      logger.warn(TAG, "ABC/XYZ write failed", { sku, error: String(err) });
    }
  }

  logger.info(TAG, "weekly ABC/XYZ classification complete", { skusClassified });
  return { skusClassified };
}

// ---------------------------------------------------------------------------
// Task #1978 — Stockout-risiko + foreslått auto-påfyll.
//
// Bruker den persisterte (eller fersk-beregnede) prognosen til å regne
// "tom om X dager" for både P50 og P90, og foreslå et innkjøps-antall
// som dekker lead-time + sikkerhets-vindu på P90-nivå. Tjenesten leser
// per-SKU per-warehouse-overrides fra `inventory_settings_per_sku_warehouse`
// og faller tilbake til siste leverandørs lead-time (purchase_orders →
// suppliers.lead_time_max_days), så til en konservativ default på 14 dager.
// ---------------------------------------------------------------------------

export type StockoutRiskStatus = "ok" | "warn" | "critical";

export interface StockoutRisk {
  sku: string;
  warehouseId: string | null;
  currentStock: number;
  safetyStock: number | null;
  reorderPoint: number | null;
  maxStock: number | null;
  leadTimeDays: number;
  leadTimeSource: "override" | "supplier" | "default";
  // Antall dager før beholdningen treffer 0 (P50/P90). null = aldri innen
  // forecast-horisonten (f.eks. fordi etterspørsel ≈ 0).
  daysToStockoutP50: number | null;
  daysToStockoutP90: number | null;
  // Antall dager til vi treffer safety_stock (varsel før vi går tom).
  daysToSafetyP50: number | null;
  daysToSafetyP90: number | null;
  // Foreslått innkjøps-antall (stykk). Dekker P90-etterspørsel i
  // (lead_time + 30 dagers buffer), pluss safety_stock, minus nåværende
  // beholdning og åpne innkjøp på vei. Capped på max_stock hvis satt.
  suggestedReorderQty: number;
  // Diagnostikk for "hvor kom dette tallet fra":
  expectedDemandDuringLeadP90: number;
  openIncomingQty: number;
  status: StockoutRiskStatus;
  forecastGeneratedAt: Date;
  forecastSource: "cache" | "fresh";
}

const DEFAULT_LEAD_TIME_DAYS = 14;
const SAFETY_BUFFER_DAYS_AFTER_LEAD = 30;

async function fetchCurrentStock(sku: string, warehouseId: string | null): Promise<number> {
  try {
    if (warehouseId) {
      const r = await db
        .select({ qty: stockPerWarehouse.quantity })
        .from(stockPerWarehouse)
        .where(and(eq(stockPerWarehouse.sku, sku), eq(stockPerWarehouse.warehouseId, warehouseId)))
        .limit(1);
      return r[0]?.qty ?? 0;
    }
    // Global: prøv sum på tvers av warehouses, fallback til product_inventory.
    const wh = await db
      .select({ qty: sql<number>`COALESCE(SUM(${stockPerWarehouse.quantity}),0)::int` })
      .from(stockPerWarehouse)
      .where(eq(stockPerWarehouse.sku, sku));
    const sum = wh[0]?.qty ?? 0;
    if (sum > 0) return sum;
    const inv = await db
      .select({ qty: productInventory.stockQuantity })
      .from(productInventory)
      .where(eq(productInventory.sku, sku))
      .limit(1);
    return inv[0]?.qty ?? 0;
  } catch (err) {
    logger.warn(TAG, "fetchCurrentStock failed", { sku, warehouseId, error: String(err) });
    return 0;
  }
}

async function fetchInventorySettings(
  sku: string,
  warehouseId: string | null,
): Promise<{ safetyStock: number | null; reorderPoint: number | null; maxStock: number | null; leadTimeDaysOverride: number | null }> {
  if (!warehouseId) return { safetyStock: null, reorderPoint: null, maxStock: null, leadTimeDaysOverride: null };
  try {
    const r = await db
      .select({
        safetyStock: inventorySettingsPerSkuWarehouse.safetyStock,
        reorderPoint: inventorySettingsPerSkuWarehouse.reorderPoint,
        maxStock: inventorySettingsPerSkuWarehouse.maxStock,
        leadTimeDaysOverride: inventorySettingsPerSkuWarehouse.leadTimeDaysOverride,
      })
      .from(inventorySettingsPerSkuWarehouse)
      .where(and(
        eq(inventorySettingsPerSkuWarehouse.sku, sku),
        eq(inventorySettingsPerSkuWarehouse.warehouseId, warehouseId),
      ))
      .limit(1);
    return {
      safetyStock: r[0]?.safetyStock ?? null,
      reorderPoint: r[0]?.reorderPoint ?? null,
      maxStock: r[0]?.maxStock ?? null,
      leadTimeDaysOverride: r[0]?.leadTimeDaysOverride ?? null,
    };
  } catch (err) {
    logger.warn(TAG, "fetchInventorySettings failed", { sku, warehouseId, error: String(err) });
    return { safetyStock: null, reorderPoint: null, maxStock: null, leadTimeDaysOverride: null };
  }
}

async function fetchSupplierLeadTimeForSku(sku: string): Promise<number | null> {
  try {
    const r = await db
      .select({ leadMax: suppliers.leadTimeMaxDays })
      .from(purchaseOrderLines)
      .innerJoin(purchaseOrders, eq(purchaseOrderLines.purchaseOrderId, purchaseOrders.id))
      .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
      .where(eq(purchaseOrderLines.sku, sku))
      .orderBy(sql`${purchaseOrders.createdAt} DESC NULLS LAST`)
      .limit(1);
    return r[0]?.leadMax ?? null;
  } catch (err) {
    logger.warn(TAG, "fetchSupplierLeadTimeForSku failed", { sku, error: String(err) });
    return null;
  }
}

async function fetchOpenIncomingQty(sku: string, warehouseId: string | null): Promise<number> {
  try {
    const conditions = [
      eq(purchaseOrderLines.sku, sku),
      sql`${purchaseOrders.status} IN ('draft', 'sent', 'partially_received')`,
    ];
    if (warehouseId) conditions.push(eq(purchaseOrders.warehouseId, warehouseId));
    const rows = await db
      .select({
        qty: purchaseOrderLines.quantity,
        received: purchaseOrderLines.receivedQuantity,
      })
      .from(purchaseOrderLines)
      .innerJoin(purchaseOrders, eq(purchaseOrderLines.purchaseOrderId, purchaseOrders.id))
      .where(and(...conditions));
    return rows.reduce((s, r) => s + Math.max(0, (r.qty ?? 0) - (r.received ?? 0)), 0);
  } catch (err) {
    logger.warn(TAG, "fetchOpenIncomingQty failed", { sku, warehouseId, error: String(err) });
    return 0;
  }
}

function findDayWhenCumulativeReaches(daily: number[], target: number): number | null {
  if (target <= 0) return 0;
  let cum = 0;
  for (let i = 0; i < daily.length; i++) {
    cum += Math.max(0, daily[i] ?? 0);
    if (cum >= target) return i + 1; // dag-tall (1-indeksert) hvor terskelen passeres
  }
  return null;
}

function sumFirstN(arr: number[], n: number): number {
  let s = 0;
  const upper = Math.min(arr.length, n);
  for (let i = 0; i < upper; i++) s += Math.max(0, arr[i] ?? 0);
  return s;
}

export async function computeStockoutRisk(
  sku: string,
  warehouseId: string | null,
  opts: { horizonDays?: number } = {},
): Promise<StockoutRisk> {
  const horizon = opts.horizonDays ?? 90;
  // Hent (eller bygg) forecast.
  let forecastSource: "cache" | "fresh" = "cache";
  let forecast = await getLatestDemandForecast(sku, warehouseId, horizon);
  if (!forecast) {
    forecast = await buildDemandForecast(sku, warehouseId, horizon);
    forecastSource = "fresh";
  }

  const [currentStock, settings, openIncoming] = await Promise.all([
    fetchCurrentStock(sku, warehouseId),
    fetchInventorySettings(sku, warehouseId),
    fetchOpenIncomingQty(sku, warehouseId),
  ]);

  let leadTimeDays: number;
  let leadTimeSource: "override" | "supplier" | "default";
  if (settings.leadTimeDaysOverride && settings.leadTimeDaysOverride > 0) {
    leadTimeDays = settings.leadTimeDaysOverride;
    leadTimeSource = "override";
  } else {
    const supplierLead = await fetchSupplierLeadTimeForSku(sku);
    if (supplierLead && supplierLead > 0) {
      leadTimeDays = supplierLead;
      leadTimeSource = "supplier";
    } else {
      leadTimeDays = DEFAULT_LEAD_TIME_DAYS;
      leadTimeSource = "default";
    }
  }

  const safetyStock = settings.safetyStock;
  const safetyTarget = Math.max(0, currentStock - (safetyStock ?? 0));

  const daysToStockoutP50 = findDayWhenCumulativeReaches(forecast.forecastP50, currentStock);
  const daysToStockoutP90 = findDayWhenCumulativeReaches(forecast.forecastP90, currentStock);
  const daysToSafetyP50 = safetyStock != null
    ? findDayWhenCumulativeReaches(forecast.forecastP50, safetyTarget)
    : null;
  const daysToSafetyP90 = safetyStock != null
    ? findDayWhenCumulativeReaches(forecast.forecastP90, safetyTarget)
    : null;

  // Foreslått innkjøp: dekk P90 i (lead_time + buffer) + safety, minus
  // nåværende beholdning og åpne innkjøp på vei.
  const coverageDays = leadTimeDays + SAFETY_BUFFER_DAYS_AFTER_LEAD;
  const expectedDemandDuringLeadP90 = sumFirstN(forecast.forecastP90, leadTimeDays);
  const expectedDemandCoverageP90 = sumFirstN(forecast.forecastP90, coverageDays);
  let suggested = Math.ceil(expectedDemandCoverageP90 + (safetyStock ?? 0) - currentStock - openIncoming);
  if (suggested < 0) suggested = 0;
  if (settings.maxStock && settings.maxStock > 0) {
    const maxOrderable = Math.max(0, settings.maxStock - currentStock - openIncoming);
    suggested = Math.min(suggested, maxOrderable);
  }

  // Status: critical hvis tom (P90) før lead-time er over, warn hvis
  // P50-stockout innen lead-time + buffer eller hvis vi er under safety.
  let status: StockoutRiskStatus = "ok";
  const p90InLead = daysToStockoutP90 != null && daysToStockoutP90 <= leadTimeDays;
  const p50InCoverage = daysToStockoutP50 != null && daysToStockoutP50 <= coverageDays;
  const belowSafety = safetyStock != null && currentStock <= safetyStock;
  if (p90InLead || (belowSafety && (daysToStockoutP50 ?? Infinity) <= leadTimeDays)) {
    status = "critical";
  } else if (p50InCoverage || belowSafety) {
    status = "warn";
  }

  return {
    sku,
    warehouseId,
    currentStock,
    safetyStock,
    reorderPoint: settings.reorderPoint,
    maxStock: settings.maxStock,
    leadTimeDays,
    leadTimeSource,
    daysToStockoutP50,
    daysToStockoutP90,
    daysToSafetyP50,
    daysToSafetyP90,
    suggestedReorderQty: suggested,
    expectedDemandDuringLeadP90: Math.round(expectedDemandDuringLeadP90),
    openIncomingQty: openIncoming,
    status,
    forecastGeneratedAt: forecast.generatedAt,
    forecastSource,
  };
}
