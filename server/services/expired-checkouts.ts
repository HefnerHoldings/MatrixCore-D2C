// Task #266 — cleanup av forlatte PSP-pending ordre.
//
// Når en kunde starter checkout og blir sendt til Vipps/Klarna/Stripe blir
// ordren opprettet med `status='pending'` og `payment_status='psp_pending'`.
// Hvis kunden lukker PSP-vinduet uten å fullføre, blir ordren liggende slik
// for alltid. Denne jobben rydder opp:
//
//   - Ordre eldre enn TTL (default 30 min) som fortsatt er pending+psp_pending
//   - Race-beskyttelse: hopper over ordre der det finnes en `payment_events`-
//     rad som indikerer at betaling lyktes (succeeded/captured/authorized/paid).
//     Slike ordre logges som avvik — webhook-handleren burde ha promotert
//     status, så tilstanden krever manuell oppmerksomhet.
//   - Ordre som blir kansellert oppdateres til `status='cancelled'` og
//     `payment_status='psp_abandoned'`. Audit-grunnen lagres i `woo_notes`
//     slik at admin kan se hvorfor ordren ble kansellert.
//
// TTL er konfigurerbar via `PSP_PENDING_TTL_MINUTES` (default 30). Jobben
// behandler historiske gamle ordre likt — ingen spesialbehandling nødvendig.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "ExpiredCheckouts";
const DEFAULT_TTL_MINUTES = 30;
const MAX_BATCH = 500;

export const PSP_ABANDONED_REASON = "abandoned_psp_session";

export interface ExpiredCheckoutsResult {
  scanned: number;
  cancelled: number;
  skippedRace: number;
}

function getTtlMinutes(): number {
  const raw = process.env.PSP_PENDING_TTL_MINUTES;
  if (!raw) return DEFAULT_TTL_MINUTES;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TTL_MINUTES;
  return parsed;
}

// Event-typer som indikerer at betalingen lyktes hos PSP. Brukes til
// race-beskyttelse: hvis vi ser en slik event for ordren, har webhook
// vunnet kappløpet og ordren skal IKKE kanselleres. Mønsteret er løst
// (ILIKE) for å fange Vipps' "captured", Stripe's "payment_intent.succeeded",
// Klarna's "authorized" osv. uten å avhenge av eksakt strenger.
const SUCCESS_EVENT_PATTERNS = ["%captured%", "%succeeded%", "%authorized%", "%paid%"];

export async function processExpiredCheckouts(): Promise<ExpiredCheckoutsResult> {
  const ttlMinutes = getTtlMinutes();
  const cutoff = new Date(Date.now() - ttlMinutes * 60 * 1000);

  let scanned = 0;
  let cancelled = 0;
  let skippedRace = 0;

  try {
    // Plukk kandidater. Vi henter id + opprinnelig wooNotes så vi kan
    // appende en audit-linje uten å overskrive eksisterende informasjon.
    const candidates = (await db.execute(sql`
      SELECT id, woo_notes AS "wooNotes"
        FROM orders
       WHERE status = 'pending'
         AND payment_status = 'psp_pending'
         AND created_at < ${cutoff}
       ORDER BY created_at ASC
       LIMIT ${MAX_BATCH}
    `)).rows as Array<{ id: string; wooNotes: string | null }>;

    scanned = candidates.length;
    if (scanned === 0) {
      return { scanned: 0, cancelled: 0, skippedRace: 0 };
    }

    for (const order of candidates) {
      try {
        // Race-beskyttelse: er det kommet en sen webhook som markerer
        // betalingen som vellykket? Hvis ja → hopp over og logg avvik.
        const successEvents = (await db.execute(sql`
          SELECT id, event_type
            FROM payment_events
           WHERE order_id = ${order.id}
             AND (
               event_type ILIKE ${SUCCESS_EVENT_PATTERNS[0]}
               OR event_type ILIKE ${SUCCESS_EVENT_PATTERNS[1]}
               OR event_type ILIKE ${SUCCESS_EVENT_PATTERNS[2]}
               OR event_type ILIKE ${SUCCESS_EVENT_PATTERNS[3]}
             )
           LIMIT 1
        `)).rows as Array<{ id: string; event_type: string }>;

        if (successEvents.length > 0) {
          skippedRace++;
          logger.warn(
            TAG,
            `Order ${order.id} har 'psp_pending' men payment_events viser '${successEvents[0]?.event_type}' — webhook-promotering mangler, skipper kansellering`,
          );
          continue;
        }

        const auditNote = `[${new Date().toISOString()}] auto-cancelled: ${PSP_ABANDONED_REASON} (pending > ${ttlMinutes}min)`;
        const newNotes = order.wooNotes && order.wooNotes.length > 0
          ? `${order.wooNotes}\n${auditNote}`
          : auditNote;

        // Atomisk update — ekstra status-vakt så vi ikke kanselllerer en ordre
        // som nettopp ble promotert av en sen webhook (mellom SELECT og UPDATE).
        const updated = await db.execute(sql`
          UPDATE orders
             SET status = 'cancelled',
                 payment_status = 'psp_abandoned',
                 woo_notes = ${newNotes}
           WHERE id = ${order.id}
             AND status = 'pending'
             AND payment_status = 'psp_pending'
        `);

        // pg-driver returnerer rowCount; drizzle execute exposes it som rowCount.
        const rowCount = (updated as unknown as { rowCount?: number }).rowCount ?? 0;
        if (rowCount > 0) {
          cancelled++;
        }
      } catch (err: unknown) {
        logger.error(TAG, "Cleanup error for single order", {
          orderId: order.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  } catch (err: unknown) {
    logger.error(TAG, "Cleanup batch failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return { scanned, cancelled, skippedRace };
}
