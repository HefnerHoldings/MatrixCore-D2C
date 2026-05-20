// Task #2975 — Idempotens-helper for WooCommerce inbound-webhook.
//
// Speilet av `processWebhookEvent` for PSP-webhookene (Stripe/Vipps/
// Klarna) i `server/services/payments/webhook-idempotency.ts`. Den
// gamle Woo-flyten skrev INGEN dedupe-rad i det hele tatt, så vi
// risikerte å prosessere samme delivery to ganger ved WC-retries.
// Audit-rapporten (`docs/architecture/20-webhook-stability-audit.md`)
// nevner samtidig at hvis vi LA inn en dedupe-rad uten å passe på
// rekkefølgen, kunne vi falle i samme fellen som PSP-handlerne gjorde
// før T-A: dedupe FØR upsert ⇒ feilet upsert ⇒ raden er allerede skrevet
// ⇒ WC-retry hopper over.
//
// Kontrakten her er identisk med `processWebhookEvent`:
//   1. Pre-sjekk på `delivery_id` — sparer rundtur ved retry-hammer.
//   2. Kjør forretningslogikken FØRST. Hvis den kaster, propageres
//      feilen og INGEN dedupe-rad skrives ⇒ neste WC-retry får
//      prosessere hele kjeden på nytt.
//   3. Insert dedupe-raden som siste steg. UNIQUE-constraintet på
//      `delivery_id` håndterer racet mellom to parallelle requests.
//
// Vi bruker `x-wc-webhook-delivery-id` som dedupe-nøkkel fordi WC sender
// samme delivery-id ved retries av samme event (jf. WC' egen webhook-
// retry-doc). `webhookId` og `topic` lagres som audit-info.

import { sql } from "drizzle-orm";
import { db } from "../../db";
import { wcInboundEvents } from "@shared/schema/orders";

const TAG = "WooInboundIdempotency";

export interface WooInboundEventInput {
  deliveryId: string;
  webhookId: string | null;
  topic: string;
  resourceId: string | null;
  rawPayload: Record<string, unknown>;
}

export type WooProcessResult<T> =
  | { ok: true; deduped: false; value: T }
  | { ok: true; deduped: true }
  | { ok: false; error: string };

export async function processWooInboundEvent<T>(
  input: WooInboundEventInput,
  fn: () => Promise<T>,
): Promise<WooProcessResult<T>> {
  // 1) Pre-sjekk — best-effort optimalisering.
  try {
    const existing = await db.execute(sql`
      SELECT 1 FROM wc_inbound_events WHERE delivery_id = ${input.deliveryId} LIMIT 1
    `);
    if ((existing.rows?.length ?? 0) > 0) {
      console.log(`[${TAG}] dedup (pre-check) delivery=${input.deliveryId} topic=${input.topic}`);
      return { ok: true, deduped: true };
    }
  } catch (err) {
    // Pre-sjekken er kun en optimalisering — fall videre. UNIQUE i
    // post-sjekken fanger uansett.
    console.warn(`[${TAG}] pre-check feilet (fortsetter)`, {
      deliveryId: input.deliveryId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // 2) Forretningslogikken FØRST. Feiler den, kommer vi aldri til
  //    dedupe-skriv ⇒ neste WC-retry får full kjede.
  let value: T;
  try {
    value = await fn();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[${TAG}] forretningslogikk feilet — ingen dedupe-rad skrevet`, {
      deliveryId: input.deliveryId,
      topic: input.topic,
      error: msg,
    });
    return { ok: false, error: msg };
  }

  // 3) Skriv dedupe-rad SISTE steg.
  try {
    await db.insert(wcInboundEvents).values({
      deliveryId: input.deliveryId,
      webhookId: input.webhookId,
      topic: input.topic,
      resourceId: input.resourceId,
      rawPayload: input.rawPayload,
    });
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes("wc_inbound_events_delivery_id") || msg.includes("duplicate key")) {
      console.log(`[${TAG}] dedup (post-insert race) delivery=${input.deliveryId} topic=${input.topic}`);
      return { ok: true, deduped: true };
    }
    // Audit-skriving feilet av annen grunn. Forretningslogikken har
    // allerede kjørt — vi rapporterer feil slik at WC retry-er. Underliggende
    // upserts er idempotente på `wooOrderId`/`wooCustomerId`.
    console.error(`[${TAG}] audit-insert feilet etter vellykket forretningslogikk`, {
      deliveryId: input.deliveryId,
      error: msg,
    });
    return { ok: false, error: msg };
  }

  return { ok: true, deduped: false, value };
}
