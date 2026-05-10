// Task #1988 — Auto-rerute ordrer når lager er tomt eller satt inaktivt.
//
// `pickWarehouseForOrder` velger lager når en fraktlapp bestilles eller en
// 3PL-pull skjer. Hvis admin etterpå setter et lager inaktivt, eller den
// tilgjengelige beholdningen for SKU-ene faller under behovet, blir
// ordren stående med et `warehouse_id` som ikke kan brukes til å pakke.
// Denne hourly-jobben re-evaluerer åpne ordrer (status pending/processing)
// uten en sendt shipment, og:
//   1. Lar ordren være i fred hvis nåværende lager fortsatt er aktivt
//      og dekker hele ordren.
//   2. Re-ruter via `pickWarehouseForOrder` (med `warehouseId=null` så
//      engine'en starter på nytt) hvis lageret er inaktivt eller mangler
//      stock. Setter `orders.warehouse_id` til det nye valget.
//   3. Oppretter `order_event` `warehouse_auto_rerouted` med før/etter +
//      grunn (`inactive_warehouse` | `out_of_stock`).
//   4. Hvis routeren ikke finner et gyldig lager (returnerer null eller
//      faller tilbake til samme inaktive/utsolgte lager), opprettes et
//      `automation_failed`-admin-varsel slik at drift får varsling.
//
// Idempotens: Hvis en ordre allerede er rutet til et gyldig lager,
// no-op. En `warehouse_auto_rerouted`-event opprettes kun når
// `warehouse_id` faktisk endres.

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { orders, orderItems, orderEvents } from "@shared/schema/orders";
import {
  warehouses,
  stockPerWarehouse,
  type Warehouse,
} from "@shared/schema/inventory-ext";

const TAG = "RerouteStaleWarehouseAssignments";

const OPEN_STATUSES = ["pending", "processing"] as const;
const SENT_SHIPMENT_STATUSES = ["shipped", "delivered"] as const;
const BATCH_LIMIT = 200;

export type RerouteReason = "inactive_warehouse" | "out_of_stock";

export interface RerouteStaleResult {
  evaluated: number;
  rerouted: number;
  unchanged: number;
  alerted: number;
  failed: number;
}

/**
 * Hourly tick. Returnerer telleverk for tester/logging.
 */
export async function processRerouteStaleWarehouseAssignments(): Promise<RerouteStaleResult> {
  const result: RerouteStaleResult = {
    evaluated: 0,
    rerouted: 0,
    unchanged: 0,
    alerted: 0,
    failed: 0,
  };

  try {
    // 1) Finn åpne ordrer som har et lager satt og som ikke alt har
    //    en sendt/levert shipment. Vi joiner ut shipments-statusen
    //    via NOT EXISTS for å slippe å laste hele shipments-tabellen.
    const candidateRows = await db.execute(sql`
      SELECT o.id AS "id",
             o.warehouse_id AS "warehouseId",
             o.country_code AS "countryCode",
             o.zip_code AS "zipCode"
        FROM orders o
       WHERE o.warehouse_id IS NOT NULL
         AND o.status IN ('pending','processing')
         AND NOT EXISTS (
           SELECT 1 FROM shipments s
            WHERE s.order_id = o.id
              AND s.status IN ('shipped','delivered')
         )
       ORDER BY o.created_at ASC
       LIMIT ${BATCH_LIMIT}
    `);

    const candidates = candidateRows.rows as Array<{
      id: string;
      warehouseId: string;
      countryCode: string | null;
      zipCode: string | null;
    }>;
    if (candidates.length === 0) return result;

    result.evaluated = candidates.length;

    // 2) Last alle warehouses én gang — routeren trenger uansett listen
    //    og dette holder oss til O(1) DB-rundturer for warehouses.
    const allWarehouses = await db.select().from(warehouses);
    const whById = new Map<string, Warehouse>(allWarehouses.map((w) => [w.id, w]));

    // 3) Hent alle order_items for kandidatene i én runde.
    const candidateIds = candidates.map((c) => c.id);
    const items = await db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, candidateIds));
    const itemsByOrder = new Map<string, Array<{ sku: string | null; quantity: number }>>();
    for (const it of items) {
      const arr = itemsByOrder.get(it.orderId) ?? [];
      arr.push({ sku: it.sku, quantity: it.quantity });
      itemsByOrder.set(it.orderId, arr);
    }

    // 4) Per-ordre: sjekk gjeldende lager + re-rute hvis nødvendig.
    const { pickWarehouseForOrder } = await import("../services/warehouse-router");
    const { createAdminNotification } = await import("../notifications");

    for (const cand of candidates) {
      try {
        const orderItemsForOrder = itemsByOrder.get(cand.id) ?? [];
        const currentWh = whById.get(cand.warehouseId);

        const reason = await evaluateCurrentAssignment({
          warehouse: currentWh,
          items: orderItemsForOrder,
        });

        if (!reason) {
          result.unchanged += 1;
          continue;
        }

        // Re-rute uten å føre `warehouseId` videre — ellers ville
        // routeren bare ekko'et tilbake `manual_override`.
        const decision = await pickWarehouseForOrder({
          id: cand.id,
          countryCode: cand.countryCode,
          postalCode: cand.zipCode,
          items: orderItemsForOrder,
          warehouseId: null,
        });

        const newWarehouseId = decision.warehouseId;
        // Re-valider det foreslåtte lageret eksplisitt mot
        // `evaluateCurrentAssignment`. Routeren faller tilbake til
        // `country_priority_no_stock` / `default_fallback` når ingen
        // har lager — i de tilfellene er forslaget IKKE et gyldig
        // erstatningslager og må behandles som failure (alert + ingen
        // mutasjon av `orders.warehouse_id`).
        const proposedWh = newWarehouseId ? whById.get(newWarehouseId) : undefined;
        const proposedInvalid = newWarehouseId
          ? await evaluateCurrentAssignment({ warehouse: proposedWh, items: orderItemsForOrder })
          : "inactive_warehouse";
        if (!newWarehouseId || newWarehouseId === cand.warehouseId || proposedInvalid !== null) {
          // Ingen gyldig kandidat (eller samme lager som før, eller et
          // nytt lager som også er ugyldig) — varsle admin og la
          // ordren stå.
          await createAdminNotification(
            "automation_failed",
            "Kunne ikke auto-rerute ordre med ugyldig lager",
            `Ordre ${cand.id} er rutet til lager ${cand.warehouseId} som er ${
              reason === "inactive_warehouse" ? "satt inaktivt" : "tomt for nødvendige SKU-er"
            }, og routing-engine fant ingen gyldig erstatning. Sjekk lager-konfig og varebeholdning.`,
            `/admin/nettbutikk/ordre?focus=${cand.id}`,
          );
          await db.insert(orderEvents).values({
            orderId: cand.id,
            kind: "warehouse_auto_reroute_failed",
            actorId: null,
            actorEmail: null,
            payload: {
              reason,
              previousWarehouseId: cand.warehouseId,
              suggestion: decision.warehouseId,
              suggestionInvalidReason: proposedInvalid,
              decisionReason: decision.reason,
            },
          });
          result.alerted += 1;
          continue;
        }

        // Ekte re-rute: oppdater ordren + audit.
        await db
          .update(orders)
          .set({ warehouseId: newWarehouseId })
          .where(eq(orders.id, cand.id));
        await db.insert(orderEvents).values({
          orderId: cand.id,
          kind: "warehouse_auto_rerouted",
          actorId: null,
          actorEmail: null,
          payload: {
            reason,
            from: cand.warehouseId,
            to: newWarehouseId,
            decisionReason: decision.reason,
          },
        });
        result.rerouted += 1;
        logger.info(TAG, "Re-rutet ordre", {
          orderId: cand.id,
          from: cand.warehouseId,
          to: newWarehouseId,
          reason,
        });
      } catch (err) {
        result.failed += 1;
        logger.warn(TAG, "Re-rute feilet for ordre", {
          orderId: cand.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (result.rerouted > 0 || result.alerted > 0) {
      logger.info(TAG, "Hourly tick fullført", result);
    }
    return result;
  } catch (err) {
    logger.error(TAG, "Hourly tick feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
    return result;
  }
}

/**
 * Avgjør om gjeldende lager-tildeling fortsatt er gyldig. Returnerer
 * `null` hvis alt er bra, eller årsaken til at re-rute trengs.
 *
 * Eksportert for tester.
 */
export async function evaluateCurrentAssignment(args: {
  warehouse: Warehouse | undefined;
  items: Array<{ sku: string | null; quantity: number }>;
}): Promise<RerouteReason | null> {
  const { warehouse, items } = args;
  if (!warehouse || warehouse.isActive === false) {
    return "inactive_warehouse";
  }

  const skusNeeded = new Map<string, number>();
  for (const it of items) {
    const sku = (it.sku ?? "").trim();
    if (!sku) continue;
    skusNeeded.set(sku, (skusNeeded.get(sku) ?? 0) + Math.max(0, it.quantity || 0));
  }
  if (skusNeeded.size === 0) return null;

  const stockRows = await db
    .select()
    .from(stockPerWarehouse)
    .where(
      and(
        eq(stockPerWarehouse.warehouseId, warehouse.id),
        inArray(stockPerWarehouse.sku, Array.from(skusNeeded.keys())),
      ),
    );
  const availBySku = new Map<string, number>();
  for (const r of stockRows) {
    availBySku.set(r.sku, Math.max(0, (r.quantity ?? 0) - (r.reserved ?? 0)));
  }
  for (const [sku, need] of skusNeeded.entries()) {
    if ((availBySku.get(sku) ?? 0) < need) return "out_of_stock";
  }
  return null;
}

export const __testing = {
  BATCH_LIMIT,
  OPEN_STATUSES,
  SENT_SHIPMENT_STATUSES,
};
