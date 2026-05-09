// Tracking-poller for shipments + retur-pakker (Task #615).
//
// Henter alle aktive shipments (status='shipped'|'picking') og alle
// open withdrawal_requests med tracking-nummer, og kaller PostNord/
// Bring via shippingService.getTracking. Resultatet dyttes inn i
// `shipment_tracking_events` (dedup på rawId) og oppdaterer hhv.
// shipments.status / withdrawal_requests.carrierState.
//
// Cron: hver 30. minutt (kjøres fra server/scheduler/index.ts).
//
// Stub-modus: når en carrier ikke er konfigurert (mangler env-keys)
// returnerer adapteret en deterministisk tom respons så vi ikke
// crasher i lokal/CI-miljø — vi logger bare og hopper videre.

import { db } from "../../db";
import { eq, inArray, and, sql } from "drizzle-orm";
import {
  shipments, withdrawalRequests, shipmentTrackingEvents,
} from "@shared/schema";
import { appendTrackingEvents, buildTrackingEventFingerprint } from "./shipment-service";
import { shippingService, type CarrierId } from "../shipping";
import { sendOrderEmail } from "../email/dispatcher";
import { sendOrderSms } from "../sms/dispatcher";
import { logger } from "../../logger";

const TAG = "TrackingPoller";

function normalizeCarrier(raw: string | null | undefined): CarrierId | null {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "postnord" || v === "bring") return v;
  return null;
}

interface PollResult {
  shipmentsUpdated: number;
  withdrawalsUpdated: number;
}

/**
 * Hovedinngang. Returnerer aggregert telling per kategori.
 */
export async function pollAllShipmentTracking(): Promise<PollResult> {
  const [shipUpdated, wdUpdated] = await Promise.all([
    pollShipments(),
    pollWithdrawals(),
  ]);
  if (shipUpdated > 0 || wdUpdated > 0) {
    logger.info(TAG, "tracking poll done", { shipmentsUpdated: shipUpdated, withdrawalsUpdated: wdUpdated });
  }
  return { shipmentsUpdated: shipUpdated, withdrawalsUpdated: wdUpdated };
}

async function pollShipments(): Promise<number> {
  // Task #1862 — Den nye 10-min auto-polleren håndterer "ferske"
  // shipped-rader (shippedAt innenfor lookbackDays). For å unngå at
  // begge jobbene treffer carrier-API-et på samme rader skipper vi
  // dem her og lar hourly-jobben bare ta seg av:
  //   - status='picking' (auto-poll dekker ikke disse)
  //   - status='shipped' med shippedAt eldre enn auto-poll-vinduet
  //     (carrier-events er sjeldne her, men vi vil fortsatt fange
  //     en sen "delivered"-overgang).
  // Vi respekterer også samme persistente cooldown via
  // `last_tracking_poll_at` slik at restart eller manuell refresh
  // ikke trigger umiddelbar re-poll.
  const { getTrackingAutoPollSettings } = await import("../../scheduler/tracking-auto-poll");
  const autoPoll = await getTrackingAutoPollSettings();
  const now = Date.now();
  const freshCutoff = new Date(now - autoPoll.lookbackDays * 24 * 60 * 60 * 1000);
  const cooldownCutoff = new Date(now - autoPoll.perShipmentCooldownMs);

  const active = await db.select().from(shipments)
    .where(and(
      inArray(shipments.status, ["shipped", "picking"]),
      sql`${shipments.trackingNumber} IS NOT NULL`,
      sql`(${shipments.status} = 'picking' OR ${shipments.shippedAt} IS NULL OR ${shipments.shippedAt} < ${freshCutoff})`,
      sql`(${shipments.lastTrackingPollAt} IS NULL OR ${shipments.lastTrackingPollAt} < ${cooldownCutoff})`,
    ));

  let updated = 0;
  for (const s of active) {
    const carrier = normalizeCarrier(s.carrier);
    if (!carrier || !s.trackingNumber) continue;
    try {
      // Persister cooldown FØR carrier-call (matcher auto-poll-mønsteret).
      await db.update(shipments)
        .set({ lastTrackingPollAt: new Date() })
        .where(eq(shipments.id, s.id));
      const resp = await shippingService.getTracking(carrier, s.trackingNumber);
      if (!resp.events || resp.events.length === 0) continue;
      const beforeEventCount = Array.isArray(s.events) ? s.events.length : 0;
      const beforeStatus = s.status;
      const result = await appendTrackingEvents({
        shipmentId: s.id,
        carrier,
        events: resp.events.map((ev) => ({
          type: ev.type,
          occurredAt: ev.occurredAt,
          location: ev.location,
          description: ev.description,
          rawId: ev.rawId,
          status: resp.status,
          raw: ev,
        })),
      });
      // Tell kun reelle endringer — enten nye events skrevet inn eller
      // status-overgang (delivered) — slik at metric ikke blåses opp av
      // poll-iterasjoner der carrier ikke har noe nytt.
      const afterEventCount = Array.isArray(result.events) ? result.events.length : 0;
      if (afterEventCount > beforeEventCount || result.status !== beforeStatus) {
        updated++;
      }
    } catch (err: unknown) {
      logger.warn(TAG, "shipment tracking fetch failed", {
        shipmentId: s.id, carrier, error: String(err),
      });
    }
  }
  return updated;
}

async function pollWithdrawals(): Promise<number> {
  // Aktive retur-saker = har tracking-nummer + carrier vi støtter +
  // ikke "ferdig" (ikke refunded/rejected/received).
  const active = await db.select().from(withdrawalRequests)
    .where(and(
      sql`${withdrawalRequests.trackingNumber} IS NOT NULL`,
      sql`${withdrawalRequests.carrier} IS NOT NULL`,
      inArray(withdrawalRequests.status, ["pending", "approved", "in_transit"]),
    ));

  let updated = 0;
  for (const w of active) {
    const carrier = normalizeCarrier(w.carrier);
    if (!carrier || !w.trackingNumber) continue;
    try {
      const resp = await shippingService.getTracking(carrier, w.trackingNumber);
      if (!resp.events || resp.events.length === 0) continue;

      // Bygg deterministisk rawId for events uten id fra carrier
      // (Bring sender ikke id pr. event). UNIQUE-indeksen
      // (subjectType, subjectId, rawId) tar selve dedupen — vi
      // bruker onConflictDoNothing slik at gjentatte polls ikke
      // skaper duplikater. NB: Postgres dedupliserer ikke NULL,
      // derfor MÅ vi alltid sette en rawId.
      const normalized = resp.events.map((ev) => ({
        ...ev,
        rawId: ev.rawId ?? buildTrackingEventFingerprint({
          subjectType: "withdrawal",
          subjectId: w.id,
          carrier,
          type: ev.type,
          occurredAt: ev.occurredAt,
          location: ev.location ?? null,
          description: ev.description ?? null,
        }),
      }));

      // .returning() gir oss kun rader som faktisk ble satt inn
      // (onConflictDoNothing ekskluderer dupes). Det er sannheten for
      // hva som er "nytt" i denne polle-runden — brukes både til å
      // unngå doble kunde-varsler (Task #631) og til å bestemme om vi
      // faktisk skal rapportere updated++.
      let insertedTypes: string[] = [];
      try {
        const inserted = await db.insert(shipmentTrackingEvents).values(normalized.map((ev) => ({
          subjectType: "withdrawal",
          subjectId: w.id,
          carrier,
          type: ev.type,
          status: resp.status,
          occurredAt: new Date(ev.occurredAt),
          location: ev.location ?? null,
          description: ev.description ?? null,
          rawId: ev.rawId,
          raw: ev as unknown,
        }))).onConflictDoNothing().returning({ type: shipmentTrackingEvents.type });
        insertedTypes = inserted.map((r) => r.type);
      } catch (err: unknown) {
        logger.warn(TAG, "withdrawal tracking_events insert failed", { withdrawalId: w.id, error: String(err) });
        continue;
      }

      // Oppdater carrierState/carrierUpdatedAt fra siste event i tid.
      const sorted = [...resp.events].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
      const latest = sorted[0];
      const wasDelivered = resp.events.some((e) => e.type === "delivered");
      const newlyDelivered = insertedTypes.includes("delivered");

      const wdUpdates: Record<string, unknown> = {
        carrierState: latest?.description ?? latest?.type ?? resp.status,
        carrierUpdatedAt: new Date(),
        updatedAt: new Date(),
      };
      // Når retur-pakka når lager → marker som mottatt og sett
      // status='in_transit' → 'received' så Returbehandling vet at
      // refusjons-flyten kan trigges. Vi setter receivedAt kun hvis
      // ikke allerede satt manuelt av admin.
      if (wasDelivered) {
        if (!w.receivedAt) wdUpdates.receivedAt = new Date();
        if (w.status === "approved" || w.status === "in_transit" || w.status === "pending") {
          wdUpdates.status = "received";
        }
      } else if (w.status === "approved" || w.status === "pending") {
        // Kunden har skannet inn pakken (har events) → in_transit.
        wdUpdates.status = "in_transit";
      }

      await db.update(withdrawalRequests).set(wdUpdates).where(eq(withdrawalRequests.id, w.id));

      // Task #631 — varsle kunden når returpakken er ankommet lager
      // slik at de vet at refusjon vil bli behandlet. Vi binder e-
      // posten til ordren (ikke withdrawalId) for å gjenbruke
      // emailOutbox UNIQUE(orderId, kind) som idempotens-nøkkel.
      // Sender kun når delivered-event er ny i denne polle-runden,
      // ellers ville hver poll mens raden er "received" trigge på nytt.
      if (newlyDelivered && w.orderId) {
        try {
          await sendOrderEmail({
            kind: "withdrawal_returned_at_warehouse",
            orderId: w.orderId,
          });
        } catch (err: unknown) {
          logger.warn(TAG, "withdrawal_returned_at_warehouse email failed", {
            withdrawalId: w.id, orderId: w.orderId, error: String(err),
          });
        }
        // Task #1045 — speil SMS via sms_outbox UNIQUE(orderId, kind).
        try {
          await sendOrderSms({
            kind: "withdrawal_returned_at_warehouse_sms",
            orderId: w.orderId,
          });
        } catch (err: unknown) {
          logger.warn(TAG, "withdrawal_returned_at_warehouse sms failed", {
            withdrawalId: w.id, orderId: w.orderId, error: String(err),
          });
        }
      }
      updated++;
    } catch (err: unknown) {
      logger.warn(TAG, "withdrawal tracking fetch failed", {
        withdrawalId: w.id, carrier, error: String(err),
      });
    }
  }
  return updated;
}
