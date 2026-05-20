// Task #2968 (T-A) + Task #2976 (transaksjonell forretningslogikk) —
// Webhook-idempotens-helper.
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
// hele kjeden på nytt.
//
// Task #2976 — `processWebhookEventTx` wrapper hele forretningslogikken
// i `withTenantScope(SENTINEL, tx => …)` slik at ordre-status-update,
// faktura-nummerering (Fase A av `issueInvoiceTx`), lager-trekket
// (`decrementStockForOrderTx`) OG dedupe-raden i `payment_events`
// committes ATOMISK. Krasj mellom delstegene → hele tx-en rulles
// tilbake → ingen partial state, ingen orphan faktura-nummer, ingen
// dedupe-rad som blokkerer retry.
//
// Tunge eksterne kall som holder pool-klienten lenge (PDF-rendering,
// arkiv-upload, e-post-enqueue, paymentEventBus.publish) er flyttet ut
// av tx-en og kjøres via `postCommit`-køen ETTER at tx-en har committet.
//
// To defensive lag mot races:
//   1. Pre-sjekk (utenfor tx): SELECT på `provider_event_id` før vi
//      åpner tx-en — sparer rundturer hvis PSP-en hammer oss med raske
//      retries av samme event.
//   2. Post-sjekk (inni tx): INSERT vs UNIQUE-constraint — hvis to
//      parallelle requests slipper forbi pre-sjekken og rusher mot
//      `payment_events_provider_event_uq`, kaster den tapende tx-en
//      ved insert, hele tx-en rulles tilbake, og vi rapporterer
//      "deduped" til kalleren.

import { sql } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import { db } from "../../db";
import { paymentEvents } from "@shared/schema/fronts";
import { withTenantScope, PLATFORM_SUPERADMIN_TENANT_SENTINEL } from "../../db-scope";
import { logger } from "../../logger";

const TAG = "WebhookIdempotency";

export type WebhookTx = PgTransaction<any, any, any>;
export type PostCommitTask = () => Promise<unknown> | unknown;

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

async function preCheck(providerEventId: string): Promise<boolean> {
  try {
    const existing = await db.execute(sql`
      SELECT 1 FROM payment_events WHERE provider_event_id = ${providerEventId} LIMIT 1
    `);
    return (existing.rows?.length ?? 0) > 0;
  } catch (err) {
    logger.warn(TAG, `pre-check feilet (fortsetter)`, {
      providerEventId,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

async function insertDedupeRow(
  tx: WebhookTx | typeof db,
  input: WebhookEventInput,
): Promise<{ ok: true } | { ok: false; deduped: boolean; error: string }> {
  try {
    await tx.insert(paymentEvents).values({
      frontId: input.frontId,
      paymentMethodCode: input.paymentMethodCode,
      eventType: input.eventType,
      providerEventId: input.providerEventId,
      reference: input.reference,
      rawPayload: input.rawPayload,
    });
    return { ok: true };
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
      return { ok: false, deduped: true, error: msg };
    }
    return { ok: false, deduped: false, error: msg };
  }
}

/**
 * Task #2976 — Kjør forretningslogikken `fn(tx, postCommit)` ATOMISK
 * sammen med dedupe-rad-skrivingen i samme `withTenantScope`-tx.
 *
 * Kontrakt:
 *   1. Pre-sjekk på `provider_event_id` — hvis allerede sett, returner
 *      `deduped: true` uten å åpne tx.
 *   2. Åpne `withTenantScope(SENTINEL, tx)` (PSP-webhooks har ingen
 *      tenant — sentinel sikrer at RLS slipper systemet gjennom).
 *   3. Kjør `fn(tx, postCommit)`. Alle DB-mutasjoner skal gå via `tx`,
 *      og tunge post-commit-side-effekter (PDF, paymentEventBus, cache-
 *      invalidate, e-post) skal legges på `postCommit`-køen.
 *   4. Insert dedupe-raden via samme `tx` som siste DB-operasjon. Hvis
 *      `fn` har kastet rulles ALT tilbake — inkludert eventuelle delvis
 *      committede statuser. Hvis insert kolliderer på UNIQUE er det en
 *      parallell-race; vi kaster en sentinel som ruller tilbake tx-en
 *      og rapporterer `deduped: true`.
 *   5. Etter at tx-en er committet, kjør `postCommit`-tasks i rekkefølge.
 *      Feil i en task logges men returnerer ikke `ok: false` — dedupe-
 *      raden er allerede skrevet og forretningstilstanden er korrekt.
 */
export async function processWebhookEventTx<T>(
  input: WebhookEventInput,
  fn: (tx: WebhookTx, postCommit: PostCommitTask[]) => Promise<T>,
): Promise<ProcessResult<T>> {
  if (await preCheck(input.providerEventId)) {
    logger.info(TAG, `dedup (pre-check) ${input.providerEventId} (${input.eventType})`);
    return { ok: true, deduped: true };
  }

  const postCommit: PostCommitTask[] = [];
  let value: T;
  // Sentinel-feil som signaliserer "rull tx tilbake fordi UNIQUE-race
  // tapte" — fanges utenfor `withTenantScope`-kallet.
  class DedupeRace extends Error { constructor() { super("dedupe_race"); } }

  try {
    value = await withTenantScope(PLATFORM_SUPERADMIN_TENANT_SENTINEL, async (tx) => {
      const v = await fn(tx, postCommit);
      const dedupe = await insertDedupeRow(tx, input);
      if (!dedupe.ok) {
        if (dedupe.deduped) throw new DedupeRace();
        // Audit-skriving feilet av annen grunn — rull tilbake hele
        // forretningstx-en så PSP-en retry-er.
        throw new Error(dedupe.error);
      }
      return v;
    });
  } catch (err: unknown) {
    if (err instanceof DedupeRace) {
      logger.info(TAG, `dedup (post-insert race) ${input.providerEventId} (${input.eventType})`);
      return { ok: true, deduped: true };
    }
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `forretningslogikk feilet — tx rullet tilbake, ingen dedupe-rad skrevet`, {
      providerEventId: input.providerEventId,
      eventType: input.eventType,
      error: msg,
    });
    return { ok: false, error: msg };
  }

  // Tx er committet — kjør post-commit-tasks (PDF, paymentEventBus,
  // cache-invalidate, e-post-enqueue, accounting-connector-attach).
  for (const task of postCommit) {
    try {
      await task();
    } catch (err) {
      logger.warn(TAG, `post-commit task feilet`, {
        providerEventId: input.providerEventId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { ok: true, deduped: false, value };
}

/**
 * Kompat-wrapper for den eldre callback-formen `async () => …` som
 * brukes av webhook-idempotency.test.ts og audit-only-stiene i Klarna-
 * handleren (push uten order_id / 404). Tx-en åpnes, fn kjøres UTEN
 * tx-handle (fn bruker db direkte), dedupe-raden skrives i tx-en.
 *
 * Merk: forretningslogikk som ikke bruker tx-handle får IKKE
 * atomisitets-garantien fra Task #2976. Bruk `processWebhookEventTx`
 * for nye kall.
 */
export async function processWebhookEvent<T>(
  input: WebhookEventInput,
  fn: () => Promise<T>,
): Promise<ProcessResult<T>> {
  return processWebhookEventTx(input, async () => fn());
}
