// Task #1861 — Audit-spor for sensitive ordre-mutasjoner. Skriver til
// `order_events`-tabellen (definert i `shared/schema/orders.ts`) i tillegg
// til den eksisterende `audit_logs`-loggen. Kollapsen i én ordre-sentrert
// tidslinje brukes av OrdreDetalj-drawer (egen klient-sak).
import type { Request } from "express";
import { db } from "../db";
import { orderEvents } from "@shared/schema/orders";
import { users } from "@shared/schema/core";
import { eq } from "drizzle-orm";
import { logger } from "../logger";

export type OrderEventKind =
  | "label_generated"
  | "label_resent"
  | "tracking_refreshed"
  | "refund_issued"
  | "status_changed"
  | "export_run"
  // Task #1988 — Auto-rerute-jobben skrev `warehouse_auto_rerouted` da en
  // åpen ordre ble flyttet fra et inaktivt/utsolgt lager til et gyldig
  // valg. `warehouse_auto_reroute_failed` skrives når routing-engine
  // ikke fant noe gyldig erstatningslager (admin-varsel går samtidig).
  | "warehouse_auto_rerouted"
  | "warehouse_auto_reroute_failed";

export interface LogOrderEventOpts {
  // Task #1861 — `orderId` kan være null for audit-rader som ikke binder
  // seg til én konkret ordre (eks: `kind="export_run"` for CSV-eksport av
  // flere ordrer). For alle ordre-spesifikke kinds (label_*, refund_issued,
  // status_changed, tracking_refreshed) skal det alltid være en ekte UUID.
  orderId: string | null;
  kind: OrderEventKind;
  payload?: Record<string, unknown> | null;
}

export async function logOrderEvent(req: Request, opts: LogOrderEventOpts): Promise<void> {
  try {
    const actorId = req.session?.userId ?? null;
    let actorEmail: string | null = null;
    if (actorId) {
      try {
        const [u] = await db
          .select({ email: users.email })
          .from(users)
          .where(eq(users.id, actorId))
          .limit(1);
        actorEmail = u?.email ?? null;
      } catch (err) {
        logger.warn("OrderEvents", "Failed to resolve actor email", {
          actorId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    await db.insert(orderEvents).values({
      orderId: opts.orderId ?? null,
      kind: opts.kind,
      actorId,
      actorEmail,
      payload: opts.payload ?? null,
    });
  } catch (err) {
    logger.error("OrderEvents", "Failed to write order_event", {
      orderId: opts.orderId,
      kind: opts.kind,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
