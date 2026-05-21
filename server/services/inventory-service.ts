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
import type { PgTransaction } from "drizzle-orm/pg-core";
import { orders, orderItems, type OrderItem } from "@shared/schema/orders";
import { paymentEvents } from "@shared/schema/fronts";
import { productInventory, systemSettings } from "@shared/schema";
import { stockAdjustments } from "@shared/schema/inventory-ext";
import { logger } from "../logger";

type Executor = typeof db | PgTransaction<any, any, any>;
// Task #1883 — alle stier som muterer product_inventory må bumpe
// storefront-list-cachen, ellers viser fronten gammel lager-status i
// opp til 60s etter en ordre-decrement / refund-restore.
import { invalidateStorefrontProductsCache } from "../storage/storefront";

// Re-eksporteres så webhook-handlerne (Task #2976) kan legge cache-
// invalidate på post-commit-køen uten å importere transport-laget direkte.
export { invalidateStorefrontProductsCache };

const TAG = "InventoryService";

/**
 * Task #1883 — Optimistic-locking-feil. Kastes av `applyStockMovement` når
 * `expectedVersion` er satt og ikke matcher gjeldende
 * `product_inventory.version`. Routes mapper dette til
 * 409 Conflict + `error_code: "INVENTORY_VERSION_MISMATCH"` så klienter
 * kan re-fetche og vise en konflikt-dialog istedenfor å overskrive en
 * parallell endring.
 */
export class InventoryVersionMismatchError extends Error {
  readonly sku: string;
  readonly expectedVersion: number;
  readonly currentVersion: number;
  constructor(sku: string, expectedVersion: number, currentVersion: number) {
    super(
      `Lager-versjon for SKU '${sku}' har endret seg ` +
      `(forventet ${expectedVersion}, er nå ${currentVersion}). ` +
      `Last inn på nytt og prøv igjen.`,
    );
    this.name = "InventoryVersionMismatchError";
    this.sku = sku;
    this.expectedVersion = expectedVersion;
    this.currentVersion = currentVersion;
  }
}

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

// ---------------------------------------------------------------------------
// Task #450 — Bundle-ekspandering + warehouse-helpere.
// ---------------------------------------------------------------------------
//
// Et bundle er en SKU som ved bestilling skal trekke fra komponentenes
// SKU-er, ikke bundle-SKU-en selv. Vi løser det rent funksjonelt: ta inn
// en aggregert (sku → qty)-Map og en bundle-tabell, returner ny Map der
// bundles er erstattet med komponent-SKU-ene multiplisert med antall.
// Holdes ren slik at den kan regresjons-testes uten DB.

export interface BundleDefinition {
  bundleSku: string;
  components: Array<{ sku: string; quantity: number }>;
}

export function expandBundlesInAggregate(
  bySku: Map<string, number>,
  bundles: BundleDefinition[],
): Map<string, number> {
  if (bundles.length === 0) return new Map(bySku);
  const bundleMap = new Map(bundles.map((b) => [b.bundleSku, b.components]));
  const out = new Map<string, number>();
  for (const [sku, qty] of bySku.entries()) {
    const components = bundleMap.get(sku);
    if (!components) {
      out.set(sku, (out.get(sku) ?? 0) + qty);
      continue;
    }
    for (const c of components) {
      const total = c.quantity * qty;
      if (total <= 0) continue;
      out.set(c.sku, (out.get(c.sku) ?? 0) + total);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Validatorer for warehouse-flytene (Task #450)
// ---------------------------------------------------------------------------
// Holdes som rene funksjoner her så de kan testes uten DB. Kall-stedene i
// server/routes/inventory-v2.ts gjør DB-lookup og overgir betrodde verdier
// til disse funksjonene før de bokfører noen lager-bevegelse.

export interface POLineState {
  id: string;
  sku: string;
  quantity: number;
  receivedQuantity: number;
}

export interface POReceiptInputLine {
  lineId: string;
  sku: string;
  quantity: number;
}

export type POReceiptValidation =
  | { ok: true; lines: POReceiptInputLine[] }
  | { ok: false; reason: string };

// Sjekker at hver klient-linje (a) tilhører den aktuelle PO-en, (b) har
// matchende SKU mot DB-staten, og (c) ikke overstiger gjenstående mengde
// (quantity − receivedQuantity). Aggregerer dupliserte lineId-oppføringer
// først — uten dette kunne en payload med samme lineId to ganger (f.eks.
// 2 + 2 mot remaining=3) sluppet gjennom og blitt bokført som over-mottak.
// Avviser hele forespørselen ved første brudd så vi ikke ender opp med
// delvis-bokførte mottak.
export function validatePOReceiptLines(
  dbLines: POLineState[],
  clientLines: POReceiptInputLine[],
): POReceiptValidation {
  const byId = new Map(dbLines.map((l) => [l.id, l]));
  // Aggreger klient-input per lineId. Hvis samme lineId nevnes flere
  // ganger må SKU være konsistent på tvers av oppføringene, ellers er
  // det en åpenbart ondsinnet payload.
  const summedById = new Map<string, { sku: string; quantity: number }>();
  for (const cl of clientLines) {
    const existing = summedById.get(cl.lineId);
    if (existing) {
      if (existing.sku !== cl.sku) return { ok: false, reason: `duplicate_line_sku_conflict:${cl.lineId}` };
      existing.quantity += cl.quantity;
    } else {
      summedById.set(cl.lineId, { sku: cl.sku, quantity: cl.quantity });
    }
  }
  const validated: POReceiptInputLine[] = [];
  for (const [lineId, agg] of summedById) {
    const dbLine = byId.get(lineId);
    if (!dbLine) return { ok: false, reason: `line_not_in_po:${lineId}` };
    if (dbLine.sku !== agg.sku) return { ok: false, reason: `sku_mismatch:${lineId}` };
    if (agg.quantity < 0) return { ok: false, reason: `negative_quantity:${lineId}` };
    const remaining = dbLine.quantity - dbLine.receivedQuantity;
    if (agg.quantity > remaining) return { ok: false, reason: `over_receive:${lineId}:${agg.quantity}>${remaining}` };
    validated.push({ lineId: dbLine.id, sku: dbLine.sku, quantity: agg.quantity });
  }
  return { ok: true, lines: validated };
}

// Lifecycle-overganger for PO. send: kun fra draft. cancel: fra draft eller
// sent (ikke etter mottak). receive: kun fra sent eller partially_received.
export type POStatus = "draft" | "sent" | "partially_received" | "received" | "cancelled";
export type POAction = "send" | "cancel" | "receive";

export function canTransitionPO(current: POStatus, action: POAction): boolean {
  if (action === "send") return current === "draft";
  if (action === "cancel") return current === "draft" || current === "sent";
  if (action === "receive") return current === "sent" || current === "partially_received";
  return false;
}

// Lifecycle-overganger for stock_transfers. ship: kun fra draft. receive:
// kun fra in_transit. cancel: fra draft eller in_transit (med revers av
// utgående bevegelse hvis in_transit).
export type TransferStatus = "draft" | "in_transit" | "received" | "cancelled";
export type TransferAction = "ship" | "receive" | "cancel";

export function canTransitionTransfer(current: TransferStatus, action: TransferAction): boolean {
  if (action === "ship") return current === "draft";
  if (action === "receive") return current === "in_transit";
  if (action === "cancel") return current === "draft" || current === "in_transit";
  return false;
}

// Sjekker stock-conservation for en utgående overføring: gitt available
// per SKU på fra-lokasjonen, returner alle SKU-er som ikke har dekning.
// Aggregerer linjene per SKU først — to linjer av samme SKU à 3 stk mot
// available=4 må feile, ikke slippe gjennom fordi hver linje individuelt
// har dekning.
export interface AvailabilityCheck {
  sku: string;
  needed: number;
  available: number;
}
export function findInsufficientStock(
  lines: Array<{ sku: string; quantity: number }>,
  available: Map<string, number>,
): AvailabilityCheck[] {
  const summed = new Map<string, number>();
  for (const l of lines) {
    summed.set(l.sku, (summed.get(l.sku) ?? 0) + l.quantity);
  }
  const out: AvailabilityCheck[] = [];
  for (const [sku, needed] of summed) {
    const have = available.get(sku) ?? 0;
    if (needed > have) out.push({ sku, needed, available: have });
  }
  return out;
}

async function loadBundlesForSkus(skus: string[]): Promise<BundleDefinition[]> {
  if (skus.length === 0) return [];
  try {
    const result = await db.execute<{ bundleSku: string; componentSku: string; quantity: number }>(sql`
      SELECT b.bundle_sku AS "bundleSku",
             bc.component_sku AS "componentSku",
             bc.quantity AS "quantity"
      FROM bundles b
      JOIN bundle_components bc ON bc.bundle_id = b.id
      WHERE b.bundle_sku = ANY(${skus})
        AND b.status = 'active'
    `);
    const rows = result.rows as unknown as Array<{ bundleSku: string; componentSku: string; quantity: number }>;
    const grouped = new Map<string, BundleDefinition>();
    for (const r of rows) {
      let entry = grouped.get(r.bundleSku);
      if (!entry) {
        entry = { bundleSku: r.bundleSku, components: [] };
        grouped.set(r.bundleSku, entry);
      }
      entry.components.push({ sku: r.componentSku, quantity: Number(r.quantity) });
    }
    return Array.from(grouped.values());
  } catch (err) {
    // Hvis bundle-tabellene ikke finnes ennå (gammelt miljø før Task #450
    // ble seedet) skal vi fallback til "ingen bundles" — IKKE crashe
    // betalings-flyten. Logges som info for synlighet.
    logger.info(TAG, "loadBundlesForSkus skipped (table missing or query failed)", {
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

async function loadPlatformMode(exec: Executor = db): Promise<StockMode> {
  const [row] = await exec.select().from(systemSettings)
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
  exec: Executor = db,
): Promise<boolean> {
  const eventId = buildInventoryEventId(kind, orderId);
  try {
    await exec.insert(paymentEvents).values({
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
  return await decrementStockForOrderTx(db, orderId);
}

/**
 * Task #2976 — tx-variant. Kjører hele dekrement-flyten (idempotens-slot,
 * loop over linjer, inventory_event-rader) i den medsendte tx-en. Storefront-
 * cache-bumpen utsettes til etter commit av ytre tx (kalles av webhook-
 * handleren via post-commit-køen). Brukes av webhook-handlerne så ordren,
 * fakturaen, lager-trekket og dedupe-raden alle committes atomisk.
 */
export async function decrementStockForOrderTx(
  exec: Executor,
  orderId: string,
): Promise<InventoryResult> {
  const mode = await loadPlatformMode(exec);
  if (mode !== "standalone") {
    return { ok: true, skipped: true, reason: "not_standalone", mode };
  }

  const [order] = await exec.select({ id: orders.id, frontId: orders.frontId, tenantId: orders.tenantId })
    .from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return { ok: false, error: `order ${orderId} not found` };

  const reserved = await reserveIdempotencySlot("decrement", orderId, order.frontId ?? null, exec);
  if (!reserved) {
    logger.info(TAG, `dedup decrement orderId=${orderId}`);
    return { ok: true, deduped: true, mode, adjustments: [] };
  }

  const items = await exec.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const rawBySku = aggregateBySku(items);
  if (rawBySku.size === 0) {
    return { ok: true, deduped: false, mode, adjustments: [] };
  }
  // Task #450: ekspander bundles til komponent-SKU-er. Hvis ingen bundles
  // er definert er dette en no-op (bySku === rawBySku semantisk).
  const bundleDefs = await loadBundlesForSkus(Array.from(rawBySku.keys()));
  const bySku = expandBundlesInAggregate(rawBySku, bundleDefs);

  const adjustments: AdjustmentLog[] = [];
  for (const [sku, qty] of bySku.entries()) {
    try {
      // CTE: snapper pre-lager FØR vi UPDATEr så vi kan rapportere både
      // applied vs requested og oppdage oversell-klamping (pre < qty).
      // Atomisk — én SQL-statement, ingen race mellom select og update.
      // Task #1887 — bumper også `version` (last-write-wins for ordrer)
      // og returnerer før/etter-versjon så vi kan logge til
      // `inventory_event` for full sporbarhet.
      const result = await exec.execute<{
        id: string; oldStock: number; newStock: number;
        lowStockThreshold: number; oldVersion: number; newVersion: number;
      }>(sql`
        WITH old AS (
          SELECT id, stock_quantity AS old_stock, version AS old_version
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
              version = pi.version + 1,
              updated_at = NOW()
          FROM old
          WHERE pi.id = old.id
          RETURNING pi.id, pi.stock_quantity AS new_stock,
                    pi.low_stock_threshold AS low_stock_threshold,
                    pi.version AS new_version
        )
        SELECT upd.id AS "id",
               old.old_stock AS "oldStock",
               upd.new_stock AS "newStock",
               upd.low_stock_threshold AS "lowStockThreshold",
               old.old_version AS "oldVersion",
               upd.new_version AS "newVersion"
        FROM upd JOIN old ON old.id = upd.id
      `);
      const row = (result.rows as unknown as Array<{
        id: string; oldStock: number; newStock: number;
        lowStockThreshold: number; oldVersion: number; newVersion: number;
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
      // Task #2390 — fire orb-/realtime-/webhook-varsel når lager
      // krysser terskel eller går tomt. Best-effort, kjøres i bakgrunn.
      // Tenant/front fra ordren — vi gjetter ALDRI tenant fra SKU.
      if (oversell || belowThreshold) {
        void import("./inventory-alerts").then(({ emitInventoryAlert }) =>
          emitInventoryAlert({
            orderId,
            tenantId: order.tenantId ?? null,
            frontId: order.frontId ?? null,
            sku,
            productInventoryId: row.id,
            productName: sku,
            newStock,
            threshold: Number(row.lowStockThreshold),
            oversell,
            belowThreshold,
          }),
        ).catch((err) => {
          logger.warn(TAG, "inventory-alert emit failed", { orderId, sku, err: String(err) });
        });
      }
      // Task #1842 — logg ordre-bevegelsen til stock_adjustments så
      // produkt-detalj kan vise faktiske lagerendringer over tid.
      // warehouseId=null fordi ordre-decrement opererer på den globale
      // product_inventory-totalen og ikke vet hvilken lokasjon plukket
      // varen. reason='order' med reference=orderId så raden kan kobles
      // tilbake til ordren. Beste-innsats: feiler ikke ordreflyten hvis
      // skrivingen feiler.
      if (applied > 0) {
        try {
          await exec.insert(stockAdjustments).values({
            warehouseId: null,
            sku,
            delta: -applied,
            reason: "order",
            reference: orderId,
            notes: oversell ? "oversell_clamped" : null,
            performedBy: "system:order",
          });
        } catch (logErr) {
          logger.error(TAG, `stock_adjustments insert failed (decrement)`, {
            orderId, sku, error: String(logErr),
          });
        }
        // Task #1887 — rikere audit i inventory_event (før/etter-snapshot
        // av qty + version) speilende applyStockMovement-pattern.
        try {
          await exec.execute(sql`
            INSERT INTO inventory_event
              (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
            VALUES
              (${"system:order"}, ${sku}, NULL, ${-applied},
               ${oldStock}, ${newStock},
               ${Number(row.oldVersion)}, ${Number(row.newVersion)},
               ${"order"}, ${orderId}, ${oversell ? "oversell_clamped" : null})
          `);
        } catch (logErr) {
          logger.error(TAG, `inventory_event insert failed (decrement)`, {
            orderId, sku, error: String(logErr),
          });
        }
      }
    } catch (err: unknown) {
      logger.error(TAG, `decrement failed for sku=${sku}`, { orderId, error: String(err) });
    }
  }

  // Task #1883 — bump storefront-list-cachen. KUN når kallt utenfor en
  // ytre tx (exec === db). Inne i webhook-tx: webhook-handleren legger
  // invalidateStorefrontProductsCache() på post-commit-køen så cachen
  // ikke flushes før Fase A er trygt committet.
  if (exec === db && adjustments.some((a) => a.applied > 0)) {
    invalidateStorefrontProductsCache();
  }

  return { ok: true, deduped: false, mode, adjustments };
}

/**
 * Speiler `decrementStockForOrder`. Kjøres ved full refund/kreditering
 * for å returnere lageret. Idempotent per ordreId via eget slot.
 */
export async function restoreStockForOrder(orderId: string): Promise<InventoryResult> {
  return await restoreStockForOrderTx(db, orderId);
}

/** Task #2976 — tx-variant av `restoreStockForOrder`. Se decrementStockForOrderTx. */
export async function restoreStockForOrderTx(
  exec: Executor,
  orderId: string,
): Promise<InventoryResult> {
  const mode = await loadPlatformMode(exec);
  if (mode !== "standalone") {
    return { ok: true, skipped: true, reason: "not_standalone", mode };
  }

  const [order] = await exec.select({ id: orders.id, frontId: orders.frontId })
    .from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return { ok: false, error: `order ${orderId} not found` };

  const reserved = await reserveIdempotencySlot("restore", orderId, order.frontId ?? null, exec);
  if (!reserved) {
    logger.info(TAG, `dedup restore orderId=${orderId}`);
    return { ok: true, deduped: true, mode, adjustments: [] };
  }

  const items = await exec.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const rawBySku = aggregateBySku(items);
  if (rawBySku.size === 0) {
    return { ok: true, deduped: false, mode, adjustments: [] };
  }
  // Task #450: bundle-ekspandering speiler decrement-flyten så restore
  // returnerer komponentene som faktisk ble trukket.
  const bundleDefs = await loadBundlesForSkus(Array.from(rawBySku.keys()));
  const bySku = expandBundlesInAggregate(rawBySku, bundleDefs);

  const adjustments: AdjustmentLog[] = [];
  for (const [sku, qty] of bySku.entries()) {
    try {
      // Task #1887 — bumper version + returnerer før/etter-snapshot
      // (qty + version) for inventory_event-loggen.
      const result = await exec.execute<{
        id: string; oldStock: number; stockQuantity: number;
        lowStockThreshold: number; oldVersion: number; newVersion: number;
      }>(sql`
        WITH old AS (
          SELECT id, stock_quantity AS old_stock, version AS old_version
          FROM product_inventory
          WHERE sku = ${sku} AND manage_stock = true
          FOR UPDATE
        ),
        upd AS (
          UPDATE product_inventory pi
          SET stock_quantity = pi.stock_quantity + ${qty},
              stock_status = CASE WHEN pi.stock_quantity + ${qty} > 0 THEN 'instock' ELSE pi.stock_status END,
              version = pi.version + 1,
              updated_at = NOW()
          FROM old
          WHERE pi.id = old.id
          RETURNING pi.id, pi.stock_quantity AS new_stock,
                    pi.low_stock_threshold AS low_stock_threshold,
                    pi.version AS new_version
        )
        SELECT upd.id AS "id",
               old.old_stock AS "oldStock",
               upd.new_stock AS "stockQuantity",
               upd.low_stock_threshold AS "lowStockThreshold",
               old.old_version AS "oldVersion",
               upd.new_version AS "newVersion"
        FROM upd JOIN old ON old.id = upd.id
      `);
      const row = (result.rows as unknown as Array<{
        id: string; oldStock: number; stockQuantity: number;
        lowStockThreshold: number; oldVersion: number; newVersion: number;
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
      // Task #1842 — logg restore-bevegelsen (positiv delta) så
      // refund/kreditering vises på produktets historikk-tidslinje.
      try {
        await exec.insert(stockAdjustments).values({
          warehouseId: null,
          sku,
          delta: qty,
          reason: "order_restore",
          reference: orderId,
          notes: null,
          performedBy: "system:order",
        });
      } catch (logErr) {
        logger.error(TAG, `stock_adjustments insert failed (restore)`, {
          orderId, sku, error: String(logErr),
        });
      }
      // Task #1887 — rikere audit i inventory_event (før/etter qty + version).
      try {
        await exec.execute(sql`
          INSERT INTO inventory_event
            (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
          VALUES
            (${"system:order"}, ${sku}, NULL, ${qty},
             ${Number(row.oldStock)}, ${Number(row.stockQuantity)},
             ${Number(row.oldVersion)}, ${Number(row.newVersion)},
             ${"order_restore"}, ${orderId}, NULL)
        `);
      } catch (logErr) {
        logger.error(TAG, `inventory_event insert failed (restore)`, {
          orderId, sku, error: String(logErr),
        });
      }
    } catch (err: unknown) {
      logger.error(TAG, `restore failed for sku=${sku}`, { orderId, error: String(err) });
    }
  }

  // Task #1883 — bump cachen etter restore. KUN når vi ikke kjører inne i
  // en ytre tx (se decrement-kommentaren over).
  if (exec === db && adjustments.some((a) => a.applied > 0)) {
    invalidateStorefrontProductsCache();
  }

  return { ok: true, deduped: false, mode, adjustments };
}
