// Tracking-poller for shipments med carrier=postnord|bring|helthjem.
// Stub-implementasjoner — produksjon vil treffe carrier-API. Vi henter
// alle shipments med status='shipped' og kaller fetch-stub. Resultatet
// dyttes inn via appendTrackingEvents (dedup på rawId).
//
// Cron: hver 10. minutt. Kjøres fra server/scheduler/index.ts.

import { db } from "../../db";
import { eq, inArray, and, sql } from "drizzle-orm";
import { shipments, type Shipment } from "@shared/schema";
import { appendTrackingEvents } from "./shipment-service";
import { logger } from "../../logger";

const TAG = "TrackingPoller";

interface CarrierEvent {
  type: string;
  occurredAt: string;
  location?: string;
  rawId?: string;
  raw?: unknown;
}

interface CarrierAdapter {
  fetch(trackingNumber: string): Promise<CarrierEvent[]>;
}

// === Carrier-adaptere (stub) ===
const adapters: Record<string, CarrierAdapter> = {
  postnord: {
    async fetch(_trackingNumber: string): Promise<CarrierEvent[]> {
      // Real impl: GET https://api2.postnord.com/rest/shipment/v5/trackandtrace/findByIdentifier.json
      return [];
    },
  },
  bring: {
    async fetch(_trackingNumber: string): Promise<CarrierEvent[]> {
      // Real impl: GET https://tracking.bring.com/api/v2/tracking.json?q={ref}
      return [];
    },
  },
  helthjem: {
    async fetch(_trackingNumber: string): Promise<CarrierEvent[]> {
      // Real impl: GET https://helthjem.no/api/tracking/v1/{trackingNumber}
      return [];
    },
  },
};

/**
 * Poll alle aktive shipments. Returnerer antall shipments oppdatert.
 */
export async function pollAllShipmentTracking(): Promise<number> {
  const active = await db.select().from(shipments)
    .where(and(
      inArray(shipments.status, ["shipped", "picking"]),
      sql`${shipments.trackingNumber} IS NOT NULL`,
    ));

  let updated = 0;
  for (const s of active) {
    const carrier = (s.carrier ?? "").toLowerCase();
    const adapter = adapters[carrier];
    if (!adapter) continue;
    if (!s.trackingNumber) continue;
    try {
      const events = await adapter.fetch(s.trackingNumber);
      if (events.length > 0) {
        await appendTrackingEvents({ shipmentId: s.id, events });
        updated++;
      }
    } catch (err: unknown) {
      logger.warn(TAG, `Carrier ${carrier} fetch failed`, { shipmentId: s.id, error: String(err) });
    }
  }
  if (updated > 0) logger.info(TAG, `Updated tracking on ${updated} shipment(s)`);
  return updated;
}
