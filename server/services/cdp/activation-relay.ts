// Task #3014 — Server-side conversion-relay.
//
// Abonnerer på `customerEventBus` og leverer eventer videre til alle
// aktive event-destinasjoner (Meta CAPI, TikTok Events, Google Enhanced
// Conversions, Klaviyo) i tenanten. Hver levering:
//
//   1. ConsentGate (fail-closed) — droppes hvis kunden mangler purpose
//   2. Dedupe på (destinationId, eventId) i `cdp_destination_syncs`
//   3. Telemetri (bucket-tellere i cdp_destination_metrics)
//   4. Bruker post-commit-mønsteret fra #2976: relay-feil ruller ALDRI
//      tilbake checkouten, fordi alt er asynkront fra outbox-en.
import { sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { db } from "../../db";
import { logger } from "../../logger";
import { gateEvent, type ConsentPurpose } from "./consent-gate";
import { customerEventBus } from "./customer-event-bus";
import { getEventDestinationAdapter } from "./destinations/events-registry";
import { resolveDestinationCredentials } from "./destination-credentials";
import { recordDestinationActivation, logCustomerActivation } from "./activation-telemetry";
import {
  holdBackConversion,
  publishInvoiceLeadFallback,
  shouldHoldBackConversion,
} from "./conversion-holdback";
import {
  requiredConsentForEvent,
  type CustomerEvent,
  type DestinationActivationEvent,
} from "@shared/contracts/cdp-activation";

const TAG = "CDP/ActivationRelay";

interface DestRow {
  id: string;
  tenant_id: string | null;
  type: string;
  settings: Record<string, unknown>;
  credentials: Record<string, unknown>;
  credentials_ref: string | null;
  status: string;
}

let started = false;

export function startActivationRelay(): void {
  if (started) return;
  started = true;
  customerEventBus.subscribe((event) => {
    void relayEvent(event).catch((err) => {
      logger.warn(TAG, "relay feilet", { error: String(err) });
    });
  });
  customerEventBus.startPublisher();
  logger.info(TAG, "Activation-relay startet");
}

export async function relayEvent(event: CustomerEvent): Promise<void> {
  const required = requiredConsentForEvent(event.eventName);
  const gate = await gateEvent(event, required as ConsentPurpose[]);
  if (!gate.allowed) {
    await recordDropForAllDestinations(event, "consent");
    return;
  }

  // Task #3034 — Fraud-gate på konverterings-relay. Sjekkes ETTER consent
  // (consent-drop er en høyere-prioritet beslutning), men FØR vi treffer
  // destinasjonene. Returnerer en beslutning hvis eventet må holdes
  // tilbake (høy fraud-score) eller mellom-stoppes på faktura-policy.
  const holdback = await shouldHoldBackConversion(event);
  if (holdback) {
    const inserted = await holdBackConversion(event, holdback);
    if (inserted.created) {
      await recordHoldBackForAllDestinations(event);
      if (holdback.reason === "invoice_pending") {
        // Faktura-fallback: send lead-signal nå slik at ad-modellene får
        // ENGASJEMENT mens vi venter på betaling. purchase publiseres
        // (= released) først når markInvoicePaid kaller release.
        const orderId = typeof event.payload?.orderId === "string" ? event.payload.orderId : null;
        if (orderId) await publishInvoiceLeadFallback(event, orderId);
      }
      logger.info(TAG, "purchase holdt tilbake av fraud-gate", {
        eventId: event.eventId, reason: holdback.reason, fraudScore: holdback.fraudScore,
      });
    }
    return;
  }

  // Strikt tenant-scope: et event tilhører kun ÉN tenant. Et event uten
  // tenantId leveres kun til tenant-null (system-default) destinasjoner.
  // Et event med tenantId leveres til den tenanten + tenant-null
  // (system-default brukes som plattform-katalog).
  const destRows = (await db.execute<DestRow>(sql`
    SELECT id, tenant_id, type, settings, credentials, credentials_ref, status
      FROM cdp_destinations
     WHERE status = 'active'
       AND (
         (${event.tenantId}::text IS NULL AND tenant_id IS NULL)
         OR (${event.tenantId}::text IS NOT NULL AND (tenant_id = ${event.tenantId} OR tenant_id IS NULL))
       )
  `)).rows ?? [];

  for (const row of destRows) {
    const adapter = getEventDestinationAdapter(row.type);
    if (!adapter) continue; // sync-only-destinasjoner ignoreres her
    await deliverToDestination(adapter, row, event);
  }
}

async function deliverToDestination(
  adapter: ReturnType<typeof getEventDestinationAdapter>,
  row: DestRow,
  event: CustomerEvent,
): Promise<void> {
  if (!adapter) return;
  // Dedupe via cdp_destination_syncs (partiell unique på
  // (destination_id, realtime_event_id) WHERE realtime_event_id IS NOT NULL
  // — se ensure-tables.ts). Postgres må få samme predikat i
  // ON CONFLICT for å kunne infere det partielle indekset; ellers feiler
  // konfliktoppløsningen og dedupe blir stille no-op.
  try {
    const inserted = await db.execute<{ id: string }>(sql`
      INSERT INTO cdp_destination_syncs (destination_id, segment_id, trigger, status, members_total, members_sent, members_suppressed, members_failed, realtime_event_id)
      VALUES (${row.id}, NULL, 'realtime', 'running', 1, 0, 0, 0, ${event.eventId})
      ON CONFLICT (destination_id, realtime_event_id) WHERE realtime_event_id IS NOT NULL DO NOTHING
      RETURNING id
    `);
    const rows = (inserted as unknown as { rows: Array<{ id: string }> }).rows ?? [];
    if (rows.length === 0) {
      // Allerede prosessert (samme eventId) — registrer som dedupe-drop
      // og stopp, ikke send på nytt.
      await recordDestinationActivation({
        destinationId: row.id, tenantId: row.tenant_id, kind: "dedupe", latencyMs: 0,
      });
      await logPerCustomer(event, row, "dropped", "dedupe", 0);
      return;
    }
  } catch (err) {
    // Hvis insertet feiler kan vi ikke garantere dedupe — da stopper vi
    // heller leveringen enn å risikere dobbel-send mot ad-plattformer.
    logger.error(TAG, "dedupe-insert feilet — stopper levering", {
      destinationId: row.id, eventId: event.eventId, error: String(err),
    });
    await recordDestinationActivation({
      destinationId: row.id, tenantId: row.tenant_id, kind: "failed", latencyMs: 0,
    });
    await logPerCustomer(event, row, "failed", "dedupe_insert_failed", 0);
    return;
  }

  try {
    const credentials = await resolveDestinationCredentials({
      ...row, settings: row.settings, credentials: row.credentials,
    } as never);
    const destinationWithCreds = { ...row, credentials } as never;
    adapter.validate(destinationWithCreds);

    const activation: DestinationActivationEvent = {
      ...event,
      destinationId: row.id,
      destinationType: row.type,
      hashedEmail: event.payload?.email ? sha256(String(event.payload.email).trim().toLowerCase()) : null,
      hashedPhone: event.payload?.phone ? sha256(String(event.payload.phone).replace(/[^\d+]/g, "")) : null,
      conversion: extractConversion(event),
    };
    // Task #3034 — purchase_excluded rutes til adapter.trackExclude hvis
    // implementert (Meta/TikTok/Google/Klaviyo har alle exclude-mappinger).
    // Hvis adapteren mangler det, fall tilbake til trackEvent — adaptere
    // som ikke vet hva purchase_excluded er svarer da `not_supported` og
    // vi logger som excluded:not_supported i stedet for å feile lydløst.
    const isExclude = event.eventName === "purchase_excluded";
    const result = isExclude && adapter.trackExclude
      ? await adapter.trackExclude(destinationWithCreds, activation)
      : await adapter.trackEvent(destinationWithCreds, activation);

    const successKind = isExclude ? "excluded" : "sent";
    await recordDestinationActivation({
      destinationId: row.id,
      tenantId: row.tenant_id,
      kind: result.ok ? successKind : "failed",
      latencyMs: result.latencyMs,
    });
    await logPerCustomer(
      event, row,
      result.ok ? "sent" : "failed",
      result.ok ? (isExclude ? "purchase_excluded" : null) : (result.error ?? "adapter_failed"),
      result.latencyMs,
    );
  } catch (err) {
    logger.warn(TAG, "trackEvent feilet", { destinationId: row.id, error: String(err) });
    await recordDestinationActivation({
      destinationId: row.id, tenantId: row.tenant_id, kind: "failed", latencyMs: 0,
    });
    await logPerCustomer(event, row, "failed", String(err).slice(0, 200), 0);
  }
}

// Task #3017 — skriv per-kunde aktiverings-rad. Hopper over events som
// ikke har customerId (anonyme) — disse er allerede dekket av aggregert
// telemetri i cdp_destination_metrics.
async function logPerCustomer(
  event: CustomerEvent,
  row: { id: string; type: string; tenant_id: string | null },
  status: "sent" | "failed" | "dropped",
  reason: string | null,
  latencyMs: number,
): Promise<void> {
  if (!event.customerId) return;
  try {
    await logCustomerActivation({
      tenantId: row.tenant_id ?? event.tenantId ?? null,
      customerId: event.customerId,
      destinationId: row.id,
      destinationType: row.type,
      eventName: event.eventName,
      eventId: event.eventId,
      status, reason, latencyMs,
    });
  } catch (err) {
    logger.warn(TAG, "logCustomerActivation feilet", {
      destinationId: row.id, customerId: event.customerId, error: String(err),
    });
  }
}

function extractConversion(event: CustomerEvent): DestinationActivationEvent["conversion"] {
  if (event.eventName !== "purchase" && event.eventName !== "subscription_started") return null;
  const p = event.payload ?? {};
  const orderId = typeof p.orderId === "string" ? p.orderId : null;
  const valueOre = Number(p.valueOre ?? p.amountOre ?? 0);
  const currency = typeof p.currency === "string" && p.currency.length === 3 ? p.currency : "NOK";
  if (!orderId || valueOre <= 0) return null;
  return { orderId, valueOre, currency };
}

async function recordHoldBackForAllDestinations(event: CustomerEvent): Promise<void> {
  await recordOutcomeForAllDestinations(event, "held_back", "held_back");
}

export async function recordReleasedForAllDestinations(event: CustomerEvent): Promise<void> {
  await recordOutcomeForAllDestinations(event, "released", "released");
}

export async function recordExcludedForAllDestinations(event: CustomerEvent): Promise<void> {
  await recordOutcomeForAllDestinations(event, "excluded", "excluded");
}

async function recordOutcomeForAllDestinations(
  event: CustomerEvent,
  kind: "held_back" | "released" | "excluded",
  reasonLabel: string,
): Promise<void> {
  const destRows = (await db.execute<{ id: string; tenant_id: string | null; type: string }>(sql`
    SELECT id, tenant_id, type FROM cdp_destinations
     WHERE status = 'active'
       AND (
         (${event.tenantId}::text IS NULL AND tenant_id IS NULL)
         OR (${event.tenantId}::text IS NOT NULL AND (tenant_id = ${event.tenantId} OR tenant_id IS NULL))
       )
  `)).rows ?? [];
  for (const r of destRows) {
    if (!getEventDestinationAdapter(r.type)) continue;
    await recordDestinationActivation({
      destinationId: r.id, tenantId: r.tenant_id, kind, latencyMs: 0,
    });
    await logPerCustomer(event, r, kind === "held_back" ? "dropped" : "sent", reasonLabel, 0);
  }
}

async function recordDropForAllDestinations(event: CustomerEvent, reason: "consent" | "fraud"): Promise<void> {
  // Samme tenant-scope som leveringskvalget i relayEvent — ellers
  // forurenses andre tenanters telemetri av drops fra dette eventet.
  const destRows = (await db.execute<{ id: string; tenant_id: string | null; type: string }>(sql`
    SELECT id, tenant_id, type FROM cdp_destinations
     WHERE status = 'active'
       AND (
         (${event.tenantId}::text IS NULL AND tenant_id IS NULL)
         OR (${event.tenantId}::text IS NOT NULL AND (tenant_id = ${event.tenantId} OR tenant_id IS NULL))
       )
  `)).rows ?? [];
  for (const r of destRows) {
    if (!getEventDestinationAdapter(r.type)) continue;
    await recordDestinationActivation({
      destinationId: r.id, tenantId: r.tenant_id, kind: reason, latencyMs: 0,
    });
    await logPerCustomer(event, r, "dropped", reason, 0);
  }
  logger.info(TAG, "event droppet av gate", { eventId: event.eventId, reason });
}

// Task #3031 — Manuell re-sending av ett event til én spesifikk destinasjon.
// Kalles fra admin-endepunktet /api/admin/cdp/activation/resend.
// event.eventId skal være et NYTT UUID slik at dedupe-mekanismen ikke
// blokkerer leveringen; kobling til opprinnelig event lagres av kalleren
// i audit_logs.
export async function resendEventToDestination(
  event: CustomerEvent,
  destinationId: string,
): Promise<{ delivered: boolean; status: "sent" | "failed" | "not_found"; reason?: string }> {
  const destRows = (await db.execute<DestRow>(sql`
    SELECT id, tenant_id, type, settings, credentials, credentials_ref, status
      FROM cdp_destinations
     WHERE id = ${destinationId}
     LIMIT 1
  `)).rows ?? [];
  if (destRows.length === 0) return { delivered: false, status: "not_found", reason: "destination_not_found" };
  const row = destRows[0];
  const adapter = getEventDestinationAdapter(row.type);
  if (!adapter) return { delivered: false, status: "not_found", reason: "no_event_adapter" };
  try {
    await deliverToDestination(adapter, row, event);
    return { delivered: true, status: "sent" };
  } catch (err) {
    logger.warn(TAG, "resendEventToDestination feilet", { destinationId, error: String(err) });
    return { delivered: false, status: "failed", reason: String(err).slice(0, 200) };
  }
}

function sha256(v: string): string { return createHash("sha256").update(v).digest("hex"); }
