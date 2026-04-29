// Task #265 — Native lager-decrement for standalone-modus.
//
// I `standalone`-modus eier matrixCORE hele lager-livssyklusen — Woo
// synkroniserer ikke. Da må vi selv dekrementere `product_inventory`
// når en standalone-ordre transitionerer til "paid", og restorere
// igjen ved full refund. I `woo_only`/`hybrid`-modus skal denne
// modulen være en no-op fordi Woo fortsatt eier lageret.
//
// Idempotens: vi bruker `payment_events.providerEventId` med en
// syntetisk nøkkel (`inventory_decrement:<orderId>` /
// `inventory_restore:<orderId>`) og UNIQUE-constraintet på den
// kolonnen som dedupe-mekanisme. Slik er to webhook-retries (eller
// to forskjellige webhook-events for samme ordre) trygt — kun første
// kall går igjennom, alle påfølgende returnerer `deduped: true`.
//
// Oversell-policy: vi blokkerer ALDRI betalingen (den er allerede
// mottatt). Hvis dekrementet ville sendt lageret under null, klamper
// vi til 0 via `GREATEST(0, ...)` og logger ERROR med ordreId+sku
// så det fanges opp i admin-loggen.

import { db } from "../db";
import { eq, sql } from "drizzle-orm";
import { orders, orderItems, type OrderItem } from "@shared/schema/orders";
import { paymentEvents } from "@shared/schema/fronts";
import { productInventory, systemSettings } from "@shared/schema";
import { logger } from "../logger";

const TAG = "InventoryService";

export type StockMode = "woo_only" | "hybrid" | "standalone";

export type InventoryResult =
  | { ok: true; deduped: boolean; mode: StockMode; adjustments: AdjustmentLog[] }
  | { ok: true; skipped: true; reason: "not_standalone"; mode: StockMode }
  | { ok: false; error: string };

export interface AdjustmentLog {
  sku: string;
  productInventoryId: string | null;
  requested: number;
  applied: number;
  newStock: number;
  oversell: boolean;
  belowThreshold: boolean;
}

/**
 * Bygger den syntetiske dedupe-id-en vi lagrer som
 * `payment_events.providerEventId`. Holdes som ren funksjon slik at
 * idempotens-kontrakten er regresjons-testbar uten DB.
 *
 * Kontrakt:
 *  - Decrement og restore har separate id-rom så vi kan dekrementere én
 *    gang OG senere restorere én gang for samme ordre.
 *  - Id-en er deterministisk fra (kind, orderId) — ingen `Date.now()`,
 *    ingen tilfeldighet, ellers bryter den UNIQUE-dedupe.
 */
export function buildInventoryEventId(
  kind: "decrement" | "restore",
  orderId: string,
): string {
  return `inventory_${kind}:${orderId}`;
}

/**
 * Aggregerer ordrelinjer til { sku → totalQuantity }. Linjer uten sku
 * filtreres bort fordi `product_inventory.sku` er nøkkelen vi slår opp
 * mot. Linjer med duplikat sku slås sammen så samme produkt bare gir
 * én UPDATE.
 *
 * Holdes ren slik at den kan regresjons-testes uten DB.
 */
export function aggregateBySku(
  items: Array<Pick<OrderItem, "sku" | "quantity">>,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const it of items) {
    if (!it.sku) continue;
    const qty = Number(it.quantity ?? 0);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    out.set(it.sku, (out.get(it.sku) ?? 0) + qty);
  }
  return out;
}

async function loadPlatformMode(): Promise<StockMode> {
  const [row] = await db.select().from(systemSettings)
    .where(eq(systemSettings.key, "platform_mode")).limit(1);
  if (!row) return "hybrid";
  const value = row.value as { mode?: string } | null;
  const mode = value?.mode;
  if (mode === "woo_only" || mode === "hybrid" || mode === "standalone") return mode;
  return "hybrid";
}

/**
 * Forsøker å reservere idempotens-slottet for (`kind`, `orderId`) ved å
 * sette inn en payment_events-rad med syntetisk providerEventId. Returnerer
 * `true` hvis dette er første gang vi gjør det (vi skal kjøre side-effekten),
 * `false` hvis raden allerede finnes (deduplisert).
 *
 * UNIQUE-constraintet `payment_events_provider_event_uq` på
 * `provider_event_id` er det som gjør dette atomisk og trygt mot race.
 */
async function reserveIdempotencySlot(
  kind: "decrement" | "restore",
  orderId: string,
  frontId: string | null,
): Promise<boolean> {
  const eventId = buildInventoryEventId(kind, orderId);
  try {
    await db.insert(paymentEvents).values({
      orderId,
      frontId,
      eventType: `inventory_${kind}`,
      providerEventId: eventId,
      reference: orderId,
      rawPayload: { kind, orderId } as unknown as Record<string, unknown>,
    });
    return true;
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
      return false;
    }
    throw err;
  }
}

/**
 * Reduserer `product_inventory.stockQuantity` for hver ordrelinje med
 * antallet bestilt. Ren no-op i ikke-standalone modus. Idempotent per
 * ordreId via `payment_events`-slottet — andre kall returnerer
 * `deduped: true` uten å røre lageret.
 */
export async function decrementStockForOrder(orderId: string): Promise<InventoryResult> {
  const mode = await loadPlatformMode();
  if (mode !== "standalone") {
    return { ok: true, skipped: true, reason: "not_standalone", mode };
  }

  const [order] = await db.select({ id: orders.id, frontId: orders.frontId })
    .from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return { ok: false, error: `order ${orderId} not found` };

  const reserved = await reserveIdempotencySlot("decrement", orderId, order.frontId ?? null);
  if (!reserved) {
    logger.info(TAG, `dedup decrement orderId=${orderId}`);
    return { ok: true, deduped: true, mode, adjustments: [] };
  }

  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const bySku = aggregateBySku(items);
  if (bySku.size === 0) {
    return { ok: true, deduped: false, mode, adjustments: [] };
  }

  const adjustments: AdjustmentLog[] = [];
  for (const [sku, qty] of bySku.entries()) {
    try {
      // CTE: snapper pre-lager FØR vi UPDATEr så vi kan rapportere både
      // applied vs requested og oppdage oversell-klamping (pre < qty).
      // Atomisk — én SQL-statement, ingen race mellom select og update.
      const result = await db.execute<{
        id: string; oldStock: number; newStock: number; lowStockThreshold: number;
      }>(sql`
        WITH old AS (
          SELECT id, stock_quantity AS old_stock
          FROM product_inventory
          WHERE sku = ${sku} AND manage_stock = true
          FOR UPDATE
        ),
        upd AS (
          UPDATE product_inventory pi
          SET stock_quantity = GREATEST(0, pi.stock_quantity - ${qty}),
              stock_status = CASE
                WHEN GREATEST(0, pi.stock_quantity - ${qty}) = 0 THEN 'outofstock'
                ELSE pi.stock_status
              END,
              updated_at = NOW()
          FROM old
          WHERE pi.id = old.id
          RETURNING pi.id, pi.stock_quantity AS new_stock,
                    pi.low_stock_threshold AS low_stock_threshold
        )
        SELECT upd.id AS "id",
               old.old_stock AS "oldStock",
               upd.new_stock AS "newStock",
               upd.low_stock_threshold AS "lowStockThreshold"
        FROM upd JOIN old ON old.id = upd.id
      `);
      const row = (result.rows as unknown as Array<{
        id: string; oldStock: number; newStock: number; lowStockThreshold: number;
      }>)[0];
      if (!row) {
        // Ingen inventory-rad eller manage_stock=false. Logg som info — det er
        // gyldig (digitale produkter, ikke-styrt lager) men nyttig sporing.
        logger.info(TAG, `no managed inventory for sku=${sku}`, { orderId, sku, qty });
        adjustments.push({
          sku, productInventoryId: null, requested: qty, applied: 0,
          newStock: 0, oversell: false, belowThreshold: false,
        });
        continue;
      }
      const oldStock = Number(row.oldStock);
      const newStock = Number(row.newStock);
      const applied = oldStock - newStock;
      const oversell = applied < qty;
      const belowThreshold = newStock <= Number(row.lowStockThreshold);
      adjustments.push({
        sku, productInventoryId: row.id, requested: qty, applied,
        newStock, oversell, belowThreshold,
      });
      if (oversell) {
        logger.error(TAG, `oversell detected — stock clamped to 0`, {
          orderId, sku, requested: qty, applied, oldStock, productInventoryId: row.id,
        });
      } else if (belowThreshold) {
        logger.info(TAG, `low stock after decrement`, {
          orderId, sku, newStock, threshold: row.lowStockThreshold, productInventoryId: row.id,
        });
      }
    } catch (err: unknown) {
      logger.error(TAG, `decrement failed for sku=${sku}`, { orderId, error: String(err) });
    }
  }

  return { ok: true, deduped: false, mode, adjustments };
}

/**
 * Speiler `decrementStockForOrder`. Kjøres ved full refund/kreditering
 * for å returnere lageret. Idempotent per ordreId via eget slot.
 */
export async function restoreStockForOrder(orderId: string): Promise<InventoryResult> {
  const mode = await loadPlatformMode();
  if (mode !== "standalone") {
    return { ok: true, skipped: true, reason: "not_standalone", mode };
  }

  const [order] = await db.select({ id: orders.id, frontId: orders.frontId })
    .from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return { ok: false, error: `order ${orderId} not found` };

  const reserved = await reserveIdempotencySlot("restore", orderId, order.frontId ?? null);
  if (!reserved) {
    logger.info(TAG, `dedup restore orderId=${orderId}`);
    return { ok: true, deduped: true, mode, adjustments: [] };
  }

  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const bySku = aggregateBySku(items);
  if (bySku.size === 0) {
    return { ok: true, deduped: false, mode, adjustments: [] };
  }

  const adjustments: AdjustmentLog[] = [];
  for (const [sku, qty] of bySku.entries()) {
    try {
      const result = await db.execute<{
        id: string; stockQuantity: number; lowStockThreshold: number;
      }>(sql`
        UPDATE product_inventory
        SET stock_quantity = stock_quantity + ${qty},
            stock_status = CASE WHEN stock_quantity + ${qty} > 0 THEN 'instock' ELSE stock_status END,
            updated_at = NOW()
        WHERE sku = ${sku} AND manage_stock = true
        RETURNING id, stock_quantity AS "stockQuantity",
                  low_stock_threshold AS "lowStockThreshold"
      `);
      const row = (result.rows as unknown as Array<{
        id: string; stockQuantity: number; lowStockThreshold: number;
      }>)[0];
      if (!row) {
        logger.info(TAG, `no managed inventory for sku=${sku} (restore)`, { orderId, sku, qty });
        adjustments.push({
          sku, productInventoryId: null, requested: qty, applied: 0,
          newStock: 0, oversell: false, belowThreshold: false,
        });
        continue;
      }
      adjustments.push({
        sku, productInventoryId: row.id, requested: qty, applied: qty,
        newStock: Number(row.stockQuantity), oversell: false,
        belowThreshold: false,
      });
    } catch (err: unknown) {
      logger.error(TAG, `restore failed for sku=${sku}`, { orderId, error: String(err) });
    }
  }

  return { ok: true, deduped: false, mode, adjustments };
}
