// Task #1988 — Auto-rerute ordrer når lager er tomt eller satt inaktivt.
// Task #2010 — Konfig (enabled, batchSize, perFrontEnabled) leses fra
// `system_settings.warehouse_reroute_settings`. Admin kan trigge passet
// manuelt via `POST /api/admin/warehouse-reroute/run` og siste-pass-
// telleverket persisteres slik at admin-UI viser rerouted/alerted/failed.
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
import {
  getWarehouseRerouteSettings,
  recordWarehouseRerouteRun,
  type WarehouseRerouteSettings,
} from "../services/warehouse-reroute-settings";

const TAG = "RerouteStaleWarehouseAssignments";

const OPEN_STATUSES = ["pending", "processing"] as const;
const SENT_SHIPMENT_STATUSES = ["shipped", "delivered"] as const;
const DEFAULT_BATCH_LIMIT = 200;

export type RerouteReason = "inactive_warehouse" | "out_of_stock";

export interface RerouteStaleResult {
  evaluated: number;
  rerouted: number;
  unchanged: number;
  alerted: number;
  failed: number;
  skipped?: "disabled";
}

export interface RerouteStaleOptions {
  triggerSource?: "scheduler" | "manual";
  /** Override `enabled` skipping for manuelle trigger fra admin. */
  forceEnabled?: boolean;
  /** Eksplisitt batch-grense (overstyrer settings.batchSize). */
  batchSize?: number;
}

/**
 * Hourly tick. Returnerer telleverk for tester/logging.
 */
export async function processRerouteStaleWarehouseAssignments(
  opts: RerouteStaleOptions = {},
): Promise<RerouteStaleResult> {
  const triggerSource = opts.triggerSource ?? "scheduler";
  const result: RerouteStaleResult = {
    evaluated: 0,
    rerouted: 0,
    unchanged: 0,
    alerted: 0,
    failed: 0,
  };

  let settings: WarehouseRerouteSettings;
  try {
    settings = await getWarehouseRerouteSettings();
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente settings — bruker defaults", { error: String(err) });
    settings = {
      enabled: true,
      batchSize: DEFAULT_BATCH_LIMIT,
      perFrontEnabled: {},
      lastRunAt: null,
      lastTriggerSource: null,
      lastResult: null,
      lastError: null,
    };
  }

  if (!settings.enabled && !opts.forceEnabled) {
    return { ...result, skipped: "disabled" };
  }

  const batchLimit = Math.max(1, Math.min(opts.batchSize ?? settings.batchSize ?? DEFAULT_BATCH_LIMIT, 5_000));

  try {
    // 1) Finn åpne ordrer som har et lager satt og som ikke alt har
    //    en sendt/levert shipment. Vi joiner ut shipments-statusen
    //    via NOT EXISTS for å slippe å laste hele shipments-tabellen.
    //
    //    Per-front-toggle filtreres på SQL-nivå (`front_id NOT IN
    //    (...disabled)`) FØR LIMIT, slik at en stor backlog på en
    //    avskrudd front ikke spiser opp batch-vinduet og sulter
    //    ordrer fra aktive fronter. NULL-front_id (legacy/global)
    //    regnes alltid som aktiv (matcher `isFrontEnabled`-defaulten).
    const disabledFrontIds = Object.entries(settings.perFrontEnabled)
      .filter(([, enabled]) => enabled === false)
      .map(([id]) => id);
    const disabledFilter = disabledFrontIds.length > 0
      ? sql`AND (o.front_id IS NULL OR o.front_id NOT IN (${sql.join(disabledFrontIds.map((id) => sql`${id}`), sql`, `)}))`
      : sql``;
    const candidateRows = await db.execute(sql`
      SELECT o.id AS "id",
             o.warehouse_id AS "warehouseId",
             o.country_code AS "countryCode",
             o.zip_code AS "zipCode",
             o.front_id AS "frontId"
        FROM orders o
       WHERE o.warehouse_id IS NOT NULL
         AND o.status IN ('pending','processing')
         ${disabledFilter}
         AND NOT EXISTS (
           SELECT 1 FROM shipments s
            WHERE s.order_id = o.id
              AND s.status IN ('shipped','delivered')
         )
       ORDER BY o.created_at ASC
       LIMIT ${batchLimit}
    `);

    const candidates = candidateRows.rows as Array<{
      id: string;
      warehouseId: string;
      countryCode: string | null;
      zipCode: string | null;
      frontId: string | null;
    }>;

    if (candidates.length === 0) {
      await recordWarehouseRerouteRun(
        { evaluated: 0, rerouted: 0, unchanged: 0, alerted: 0, failed: 0 },
        triggerSource,
        null,
      );
      return result;
    }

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
            triggerSource,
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
      logger.info(TAG, "Pass fullført", { ...result, triggerSource });
    }
    await recordWarehouseRerouteRun(
      {
        evaluated: result.evaluated,
        rerouted: result.rerouted,
        unchanged: result.unchanged,
        alerted: result.alerted,
        failed: result.failed,
      },
      triggerSource,
      null,
    );
    return result;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Pass feilet", { error: errMsg });
    await recordWarehouseRerouteRun(
      {
        evaluated: result.evaluated,
        rerouted: result.rerouted,
        unchanged: result.unchanged,
        alerted: result.alerted,
        failed: result.failed,
      },
      triggerSource,
      errMsg,
    );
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
  DEFAULT_BATCH_LIMIT,
  OPEN_STATUSES,
  SENT_SHIPMENT_STATUSES,
};
