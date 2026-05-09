// Task #1882 — Daglig PO-vektet-snitt-jobb for `products.cost_price_ore`.
// Vi tar siste 90 dager med PO-mottak (`po_receipts.received_at`) og
// regner et vektet snitt av `purchase_order_lines.unit_price_ore`
// (vekten er `received_quantity` på linjen). SKU-en mappes til produkt
// via `product_inventory.sku → product_id`.
//
// Jobben kjøres én gang pr. UTC-dag (idempotens-key i `automation_runs`).
// Produkter med `cost_basis_source = 'manual'` hoppes over så manuell
// override ikke blir overskrevet av jobben.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { updateProductPrice } from "../services/product-price-service";

const TAG = "ProductCostRecalc";
const KIND = "product_cost_recalc";

let lastRunDayKey: string | null = null;

function ensureAutomationRunsTable(): Promise<unknown> {
  return db.execute(sql`CREATE TABLE IF NOT EXISTS automation_runs (
    id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
    kind TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    payload JSONB,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE(kind, idempotency_key)
  )`);
}

export async function processProductCostRecalc(now: Date = new Date()): Promise<{ skipped: boolean; updated: number; reason?: string }> {
  const dayKey = now.toISOString().slice(0, 10);
  if (lastRunDayKey === dayKey) {
    return { skipped: true, updated: 0, reason: "in-process-throttle" };
  }

  await ensureAutomationRunsTable();

  // DB-lås: prøv å reservere dagens kjøring. UNIQUE(kind, idempotency_key)
  // gjør at parallelle noder ikke kan dobbelt-kjøre.
  const claim = await db.execute(sql`
    INSERT INTO automation_runs (kind, idempotency_key, payload)
    VALUES (${KIND}, ${dayKey}, ${JSON.stringify({ startedAt: now.toISOString() })}::jsonb)
    ON CONFLICT (kind, idempotency_key) DO NOTHING
    RETURNING id
  `);
  if ((claim.rows as unknown as Array<{ id: string }>).length === 0) {
    lastRunDayKey = dayKey;
    return { skipped: true, updated: 0, reason: "already-ran-today" };
  }

  // Vektet snitt pr. SKU over siste 90 dager. NB: `po_receipts.lines` er
  // jsonb-array av {lineId,sku,quantity}; vi joiner via unnest så vi kan
  // vekte med faktisk mottatt kvantum (ikke bare bestilt).
  const SQL = sql`
    WITH unnested AS (
      SELECT
        r.received_at,
        (line ->> 'sku')::text AS sku,
        ((line ->> 'quantity')::numeric) AS qty,
        pol.unit_price_ore
      FROM po_receipts r
      CROSS JOIN LATERAL jsonb_array_elements(r.lines) AS line
      JOIN purchase_order_lines pol
        ON pol.purchase_order_id = r.purchase_order_id
       AND pol.sku = (line ->> 'sku')::text
      WHERE r.received_at >= NOW() - INTERVAL '90 days'
    )
    SELECT
      sku,
      SUM(qty * unit_price_ore)::numeric / NULLIF(SUM(qty), 0) AS weighted_avg_ore
    FROM unnested
    WHERE qty > 0
    GROUP BY sku
  `;
  const result = await db.execute<{ sku: string; weighted_avg_ore: string | number | null }>(SQL);
  const rows = result.rows as unknown as Array<{ sku: string; weighted_avg_ore: string | number | null }>;

  if (rows.length === 0) {
    lastRunDayKey = dayKey;
    logger.info(TAG, "Ingen PO-mottak siste 90 dager — hopper over.");
    return { skipped: false, updated: 0, reason: "no-receipts" };
  }

  // Map SKU → produkt-id via product_inventory. Bruker rå SQL for å
  // unngå Drizzle import-syklus mot inventory-skjemaet.
  const skus = rows.map((r) => r.sku);
  const mapResult = await db.execute<{ sku: string; product_id: string; cost_basis_source: string }>(sql`
    SELECT pi.sku, pi.product_id, p.cost_basis_source
    FROM product_inventory pi
    JOIN products p ON p.id = pi.product_id
    WHERE pi.sku = ANY(${skus}::text[])
  `);
  const skuToProduct = new Map<string, { productId: string; costBasisSource: string }>();
  for (const m of mapResult.rows as unknown as Array<{ sku: string; product_id: string; cost_basis_source: string }>) {
    skuToProduct.set(m.sku, { productId: m.product_id, costBasisSource: m.cost_basis_source });
  }

  let updated = 0;
  for (const row of rows) {
    const mapping = skuToProduct.get(row.sku);
    if (!mapping) continue;
    if (mapping.costBasisSource === "manual") {
      logger.info(TAG, `Hopper over ${row.sku} (manual override)`);
      continue;
    }
    const avgOre = Math.round(Number(row.weighted_avg_ore ?? 0));
    if (avgOre <= 0) continue;
    try {
      const res = await updateProductPrice({
        productId: mapping.productId,
        costPriceOre: avgOre,
        costBasisSource: "po_weighted_avg",
        reason: `PO-vektet 90d snitt (${row.sku})`,
      });
      if (res.changed) updated++;
    } catch (err: unknown) {
      logger.warn(TAG, `Kunne ikke oppdatere ${row.sku}`, { error: err instanceof Error ? err.message : String(err) });
    }
  }

  lastRunDayKey = dayKey;
  logger.info(TAG, `Ferdig: ${updated} produkter oppdatert (av ${rows.length} SKU-er med PO-mottak siste 90d).`);
  return { skipped: false, updated };
}
