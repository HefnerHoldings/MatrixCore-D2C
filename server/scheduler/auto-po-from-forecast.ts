// Task #1972 — Daglig auto-generering av draft-PO-er fra demand-forecast.
//
// For hvert (sku, warehouse) med innstillinger i `inventory_settings_per_sku_warehouse`:
//   1) Hent dagene-til-tomt fra demand-forecast (P50) + nåværende beholdning + in-transit.
//   2) Bestem ledetid: `leadTimeDaysOverride` ?? supplier.leadTimeMaxDays ?? 30.
//   3) Hvis (dager-til-tomt < ledetid + safety_days) ⇒ lag draft-PO som
//      bestiller opp til `max_stock` (eller `2 × reorder_point` hvis ikke
//      satt). Generer EN konsolidert PO pr. (warehouse, supplier).
// Idempotent pr. UTC-dag via `automation_runs` (kind=`auto_po_from_forecast`).
// Eksisterende åpne draft-PO-er for samme (warehouse, supplier, sku) hopper
// vi over så vi ikke produserer duplikater.

import { db } from "../db";
import { sql, eq, and, inArray } from "drizzle-orm";
import {
  inventorySettingsPerSkuWarehouse,
  suppliers,
  purchaseOrders,
  purchaseOrderLines,
  stockPerWarehouse,
  warehouses,
} from "@shared/schema/inventory-ext";
import { productInventory, automationRuns } from "@shared/schema";
import { getLatestDemandForecast } from "../services/demand-forecast";
import { suggestTransportMode, TRANSPORT_DEFAULTS } from "../services/transport-strategy";
import { ensureInventoryExtTables } from "../services/inventory-ext-ensure";
import { logger } from "../logger";

const TAG = "AutoPoFromForecast";
const RUN_KIND = "auto_po_from_forecast";

interface SkuPlan {
  sku: string;
  warehouseId: string;
  supplierId: string | null;
  currentStock: number;
  inTransit: number;
  reorderPoint: number;
  safetyStock: number;
  maxStock: number | null;
  leadTimeDays: number;
  daysToEmpty: number;
  reorderQty: number;
  transportMode: ReturnType<typeof suggestTransportMode>;
}

function makeReference(): string {
  const d = new Date();
  const yy = d.getFullYear().toString().slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const rand = Math.floor(Math.random() * 10000).toString().padStart(4, "0");
  return `PO-${yy}${mm}${dd}-${rand}`;
}

export async function runAutoPoFromForecast(opts: {
  now?: Date;
} = {}): Promise<{ posCreated: number; skusEvaluated: number; skipped: string }> {
  await ensureInventoryExtTables();
  const now = opts.now ?? new Date();
  const todayUtc = now.toISOString().slice(0, 10);

  // Idempotens: én vellykket kjøring pr. UTC-dag.
  const existing = await db.select({ id: automationRuns.id })
    .from(automationRuns)
    .where(and(
      eq(automationRuns.kind, RUN_KIND),
      eq(automationRuns.referenceId, todayUtc),
      eq(automationRuns.status, "completed"),
    ))
    .limit(1);
  if (existing.length > 0) {
    return { posCreated: 0, skusEvaluated: 0, skipped: "already_ran_today" };
  }

  const [run] = await db.insert(automationRuns).values({
    kind: RUN_KIND,
    referenceId: todayUtc,
    status: "running",
    details: {},
  }).returning();

  let posCreated = 0;
  let skusEvaluated = 0;
  try {
    const settings = await db.select().from(inventorySettingsPerSkuWarehouse)
      .where(sql`reorder_point IS NOT NULL AND reorder_point > 0`);

    if (settings.length === 0) {
      await db.update(automationRuns).set({
        status: "completed",
        finishedAt: new Date(),
        details: { reason: "no_settings" },
      }).where(eq(automationRuns.id, run.id));
      return { posCreated: 0, skusEvaluated: 0, skipped: "no_settings" };
    }

    // Last warehouses + suppliers en gang.
    const whIds = Array.from(new Set(settings.map((s) => s.warehouseId)));
    const whRows = await db.select().from(warehouses).where(inArray(warehouses.id, whIds));
    const whById = new Map(whRows.map((w) => [w.id, w]));

    // Gruppe-bucket: (warehouseId × supplierId) → skuPlans[]
    const buckets = new Map<string, SkuPlan[]>();

    for (const s of settings) {
      skusEvaluated++;
      const reorderPoint = s.reorderPoint ?? 0;
      const safetyStock = s.safetyStock ?? 0;
      if (reorderPoint <= 0) continue;

      // 1) Nåværende stock på dette lageret.
      const [stockRow] = await db.select({ qty: stockPerWarehouse.quantity })
        .from(stockPerWarehouse)
        .where(and(eq(stockPerWarehouse.sku, s.sku), eq(stockPerWarehouse.warehouseId, s.warehouseId)))
        .limit(1);
      const currentStock = stockRow?.qty ?? 0;

      // 2) In-transit (åpne PO-er som ennå ikke er fullt mottatt) for samme sku+wh.
      const inTransitRows = await db.execute<{ in_transit: number }>(sql`
        SELECT COALESCE(SUM(pol.quantity - pol.received_quantity), 0)::int AS in_transit
        FROM purchase_order_lines pol
        JOIN purchase_orders po ON po.id = pol.purchase_order_id
        WHERE pol.sku = ${s.sku}
          AND po.warehouse_id = ${s.warehouseId}
          AND po.status IN ('draft', 'sent', 'partially_received')
      `);
      const inTransit = Number(inTransitRows.rows[0]?.in_transit ?? 0);

      // 3) Forecast — daglig P50 fra siste forecast.
      const forecast = await getLatestDemandForecast(s.sku, s.warehouseId, 90)
        ?? await getLatestDemandForecast(s.sku, null, 90);
      const dailyP50 = forecast && forecast.total30P50 > 0
        ? forecast.total30P50 / 30
        : 0;

      const projectedStock = currentStock + inTransit;
      const daysToEmpty = dailyP50 > 0 ? projectedStock / dailyP50 : Infinity;

      // 4) Lead-time — fra supplier eller per-SKU-override.
      // Vi henter supplier ad-hoc hvis nødvendig (typisk ett oppslag pr. SKU).
      let supplierId: string | null = null;
      let leadTimeDays = s.leadTimeDaysOverride ?? 30;
      let supplierCtx: { defaultTransportModes: ReturnType<typeof suggestTransportMode>["mode"][] | null; leadTimeMaxDays: number | null } = {
        defaultTransportModes: null,
        leadTimeMaxDays: null,
      };
      // Heuristisk supplier-binding: bruk siste PO på samme sku for å finne supplier.
      const [recentPo] = await db.execute<{ supplier_id: string | null }>(sql`
        SELECT po.supplier_id
        FROM purchase_orders po
        JOIN purchase_order_lines pol ON pol.purchase_order_id = po.id
        WHERE pol.sku = ${s.sku}
        ORDER BY po.created_at DESC
        LIMIT 1
      `).then((r) => r.rows as Array<{ supplier_id: string | null }>);
      supplierId = recentPo?.supplier_id ?? null;
      if (supplierId) {
        const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
        if (sup) {
          if (s.leadTimeDaysOverride == null && sup.leadTimeMaxDays) {
            leadTimeDays = sup.leadTimeMaxDays;
          }
          supplierCtx = {
            defaultTransportModes: (sup.defaultTransportModes ?? null) as typeof supplierCtx.defaultTransportModes,
            leadTimeMaxDays: sup.leadTimeMaxDays,
          };
        }
      }

      // 5) Trigger-kriterium: dager-til-tomt < ledetid + safety-buffer (i dager).
      const safetyDays = dailyP50 > 0 ? safetyStock / dailyP50 : 0;
      const trigger = daysToEmpty < (leadTimeDays + safetyDays);
      if (!trigger) continue;

      // 6) Re-bestillings-mengde: dekk opp til max_stock eller 2×reorderPoint.
      const targetStock = s.maxStock ?? reorderPoint * 2;
      const reorderQty = Math.max(1, targetStock - projectedStock);

      // 7) Hopp over hvis det allerede finnes en åpen draft-PO med dette SKUet
      // for samme warehouse (ikke spam med duplikater).
      const [existingDraft] = await db.execute<{ id: string }>(sql`
        SELECT po.id
        FROM purchase_orders po
        JOIN purchase_order_lines pol ON pol.purchase_order_id = po.id
        WHERE pol.sku = ${s.sku}
          AND po.warehouse_id = ${s.warehouseId}
          AND po.status = 'draft'
          AND po.notes LIKE 'Auto-generert%'
        LIMIT 1
      `).then((r) => r.rows as Array<{ id: string }>);
      if (existingDraft) continue;

      const transportMode = suggestTransportMode(leadTimeDays, supplierCtx);

      const bucketKey = `${s.warehouseId}::${supplierId ?? "_unknown"}`;
      const arr = buckets.get(bucketKey) ?? [];
      arr.push({
        sku: s.sku,
        warehouseId: s.warehouseId,
        supplierId,
        currentStock,
        inTransit,
        reorderPoint,
        safetyStock,
        maxStock: s.maxStock,
        leadTimeDays,
        daysToEmpty: Number.isFinite(daysToEmpty) ? Math.round(daysToEmpty) : 999,
        reorderQty,
        transportMode,
      });
      buckets.set(bucketKey, arr);
    }

    // 8) Lag én draft-PO pr. bucket.
    for (const [bucketKey, plans] of buckets) {
      const [warehouseId, supplierIdRaw] = bucketKey.split("::");
      const supplierId = supplierIdRaw === "_unknown" ? null : supplierIdRaw;
      const wh = whById.get(warehouseId);
      let supplierName = "Ukjent leverandør";
      let supplierEmail: string | null = null;
      let currency = "NOK";
      if (supplierId) {
        const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
        if (sup) {
          supplierName = sup.name;
          supplierEmail = sup.contactEmail;
          currency = sup.currency ?? "NOK";
        }
      }

      // Hent siste enhetspris fra `productInventory.priceOre` som default —
      // admin justerer manuelt før send.
      const skus = plans.map((p) => p.sku);
      const inv = skus.length
        ? await db.select({
            sku: productInventory.sku,
            name: productInventory.productName,
            priceOre: productInventory.priceOre,
          }).from(productInventory).where(inArray(productInventory.sku, skus))
        : [];
      const invBySku = new Map(inv.map((r) => [r.sku, r]));

      const lines = plans.map((p) => {
        const item = invBySku.get(p.sku);
        return {
          sku: p.sku,
          productName: item?.name ?? p.sku,
          quantity: p.reorderQty,
          unitPriceOre: item?.priceOre ?? 0,
        };
      });
      const totalOre = lines.reduce((s, l) => s + l.quantity * l.unitPriceOre, 0);

      // Velg dominant transport-modus = den modusen flest planer foreslår.
      const modeCount = new Map<string, number>();
      for (const p of plans) {
        modeCount.set(p.transportMode.mode, (modeCount.get(p.transportMode.mode) ?? 0) + 1);
      }
      const dominantMode = Array.from(modeCount.entries())
        .sort((a, b) => b[1] - a[1])[0]?.[0] ?? "sea_freight";
      const modeDef = TRANSPORT_DEFAULTS[dominantMode as keyof typeof TRANSPORT_DEFAULTS];
      const eta = modeDef
        ? new Date(now.getTime() + modeDef.leadTimeDays * 86400_000)
        : null;

      const note = [
        `Auto-generert ${todayUtc} av forecast-jobb.`,
        `Lager: ${wh?.name ?? warehouseId}.`,
        ...plans.map((p) =>
          `• ${p.sku}: stock=${p.currentStock}, in-transit=${p.inTransit}, ` +
          `dager-til-tomt=${p.daysToEmpty}, ledetid=${p.leadTimeDays}d, ` +
          `bestilt=${p.reorderQty}.`,
        ),
      ].join("\n");

      const [created] = await db.insert(purchaseOrders).values({
        poNumber: makeReference(),
        supplierName,
        supplierEmail,
        supplierContact: null,
        supplierId,
        warehouseId,
        status: "draft",
        transportMode: dominantMode as never,
        eta,
        expectedDelivery: eta,
        totalOre,
        currency,
        notes: note,
        createdBy: "system:auto-po",
      }).returning();

      if (lines.length > 0) {
        await db.insert(purchaseOrderLines).values(lines.map((l) => ({
          purchaseOrderId: created.id,
          sku: l.sku,
          productName: l.productName,
          quantity: l.quantity,
          unitPriceOre: l.unitPriceOre,
        })));
      }
      posCreated++;
    }

    await db.update(automationRuns).set({
      status: "completed",
      finishedAt: new Date(),
      details: { posCreated, skusEvaluated },
    }).where(eq(automationRuns.id, run.id));

    logger.info(TAG, "auto-PO run complete", { posCreated, skusEvaluated });
    return { posCreated, skusEvaluated, skipped: "" };
  } catch (err) {
    await db.update(automationRuns).set({
      status: "failed",
      finishedAt: new Date(),
      errorMessage: err instanceof Error ? err.message : String(err),
    }).where(eq(automationRuns.id, run.id));
    logger.error(TAG, "auto-PO run failed", { err: String(err) });
    throw err;
  }
}
