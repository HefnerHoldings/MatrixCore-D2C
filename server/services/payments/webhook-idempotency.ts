// Task #2968 (T-A) — Webhook-idempotens-helper.
//
// Problem som denne fila løser:
// De originale PSP-webhook-handlerne (Stripe/Vipps/Klarna) skrev
// `payment_events`-dedupe-raden FØR forretningslogikken (faktura, lager,
// ordre-status). Hvis logikken feilet etterpå, kom neste PSP-retry inn,
// så dedupe-raden og hoppet rett over — ordren ble stående uten faktura
// og lageret ble ikke trukket.
//
// `processWebhookEvent` snur rekkefølgen: forretningslogikken kjører
// først, og dedupe-raden skrives først NÅR `fn()` har returnert. Hvis
// `fn()` kaster, skrives ingen dedupe-rad — neste retry får da kjøre
// hele kjeden på nytt. Idempotens på de tunge delstegene
// (`issueInvoice`, `markInvoicePaid`, `decrementStockForOrder`,
// `mirrorPspRefund`, …) sørger for at en re-kjøring ikke produserer
// dobbel faktura, dobbel e-post eller dobbelt lager-trekk.
//
// Designet med to defensive lag:
//   1. Pre-sjekk: SELECT på `provider_event_id` før vi kjører fn — sparer
//      rundturer hvis PSP-en hammer oss med retries av samme event mens
//      forrige kall fortsatt prosesserer.
//   2. Post-sjekk: INSERT ON CONFLICT-håndtering — hvis to parallelle
//      requests slipper forbi pre-sjekken og rusher mot UNIQUE-constraintet
//      på `payment_events.providerEventId`, vinner én og den andre
//      registreres som "deduped".
//
// Vi har bevisst IKKE wrappet `fn()` i en eksplisitt `db.transaction()`-
// blokk, fordi de eksisterende underliggende tjenestene (`issueInvoice`
// gjør PDF-rendering + arkiv-upload, `assignNextInvoiceNumber` bruker
// advisory-lock, `decrementStockForOrder` bruker
// `reserveIdempotencySlot`) selv åpner egne transaksjoner / advisory-
// locks. En ytterligere ytre transaksjon ville (a) holdt en pool-klient
// gjennom hele PDF/HTTP-arbeidet, og (b) krasjet med interne nestede
// transaksjoner. Den funksjonelle kontrakten — "ingen dedupe-rad uten
// vellykket forretningslogikk" — får vi like fullt.

import { sql } from "drizzle-orm";
import { db } from "../../db";
import { paymentEvents } from "@shared/schema/fronts";
import { logger } from "../../logger";

const TAG = "WebhookIdempotency";

export interface WebhookEventInput {
  providerEventId: string;
  paymentMethodCode: string;
  eventType: string;
  reference: string | null;
  rawPayload: Record<string, unknown>;
  frontId: string | null;
}

export type ProcessResult<T> =
  | { ok: true; deduped: false; value: T }
  | { ok: true; deduped: true }
  | { ok: false; error: string };

/**
 * Kjør forretningslogikken `fn()` idempotent for et webhook-event.
 *
 *   1. Hvis vi allerede har en `payment_events`-rad for
 *      `providerEventId`, returneres `deduped: true` umiddelbart
 *      (forretningslogikken kjøres ikke en gang til).
 *   2. Ellers kjøres `fn()`. Hvis den kaster, propageres feilen og INGEN
 *      dedupe-rad skrives — neste PSP-retry får da prosessere eventet
 *      på nytt.
 *   3. Hvis `fn()` returnerer, inserter vi dedupe-raden. Hvis innsetting
 *      treffer UNIQUE-constraintet (race med en parallell request),
 *      regnes dette som "deduped" — den vinnende requesten har allerede
 *      tatt eierskap.
 *
 * Post-commit-arbeid (f.eks. `paymentEventBus.publish`) skal kalles
 * ETTER at denne funksjonen har returnert med `ok: true, deduped: false`
 * — aldri inne i `fn()`, fordi feilende dedupe-insert ikke skal trigge
 * varsler om en betaling som så ruller tilbake i logikken.
 */
export async function processWebhookEvent<T>(
  input: WebhookEventInput,
  fn: () => Promise<T>,
): Promise<ProcessResult<T>> {
  // 1) Pre-sjekk. Sparer en rundtur når PSP-er retry-hamrer raskt.
  try {
    const existing = await db.execute(sql`
      SELECT 1 FROM payment_events WHERE provider_event_id = ${input.providerEventId} LIMIT 1
    `);
    if ((existing.rows?.length ?? 0) > 0) {
      logger.info(TAG, `dedup (pre-check) ${input.providerEventId} (${input.eventType})`);
      return { ok: true, deduped: true };
    }
  } catch (err) {
    // Pre-sjekken er kun en optimalisering — fortsetter videre selv ved
    // feil. UNIQUE-constraintet i post-sjekken fanger uansett.
    logger.warn(TAG, `pre-check feilet (fortsetter)`, {
      providerEventId: input.providerEventId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // 2) Kjør forretningslogikken FØRST. Feiler den, kommer vi aldri til
  //    dedupe-skriv → neste retry får prosessere hele kjeden på nytt.
  let value: T;
  try {
    value = await fn();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `forretningslogikk feilet — ingen dedupe-rad skrevet`, {
      providerEventId: input.providerEventId,
      eventType: input.eventType,
      error: msg,
    });
    return { ok: false, error: msg };
  }

  // 3) Skriv dedupe-rad SISTE steg. Race med parallell request → UNIQUE
  //    fanger, vi rapporterer som "deduped".
  try {
    await db.insert(paymentEvents).values({
      frontId: input.frontId,
      paymentMethodCode: input.paymentMethodCode,
      eventType: input.eventType,
      providerEventId: input.providerEventId,
      reference: input.reference,
      rawPayload: input.rawPayload,
    });
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
      logger.info(TAG, `dedup (post-insert race) ${input.providerEventId} (${input.eventType})`);
      return { ok: true, deduped: true };
    }
    // Audit-skriving feilet av annen grunn (DB nede, …). Forretningslogikken
    // har allerede kjørt; vi rapporterer feil slik at PSP-en retry-er, og
    // delsteg-idempotensen tar dobbeltkjøringen.
    logger.error(TAG, `audit-insert feilet etter vellykket forretningslogikk`, {
      providerEventId: input.providerEventId,
      error: msg,
    });
    return { ok: false, error: msg };
  }

  return { ok: true, deduped: false, value };
}
