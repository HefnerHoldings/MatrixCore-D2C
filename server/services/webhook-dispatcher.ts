// Task #2295 — Webhook dispatcher for BaaS-events.
//
// Public API:
//   dispatchWebhookEvent({ tenantId, eventType, data, eventId? })
//     → finder alle aktive endpoints i tenant-en som matcher event-typen,
//       lager en delivery-rad (status=pending), og kicker første attempt
//       i bakgrunnen. Idempotent på (endpointId, eventId): hvis samme
//       eventId allerede er pushet til samme endpoint, no-op.
//
//   processPendingWebhookDeliveries()
//     → kalles av scheduler hvert minutt; plukker opp pending+failed
//       leveranser med next_retry_at <= NOW og forsøker å levere på
//       nytt. Exponential backoff (5m, 30m, 2h, 6h, 16h ≈ 24t). Etter 5
//       feilede attempts → status="exhausted" og endpoint-counter
//       bumpes; ved 10 påfølgende feil disables endpoint.
//
// Signering: HMAC-SHA256 over `${timestamp}.${body}` med endpoint-secret.
//   Header: `X-Matrixcore-Signature: t=…,v1=…`
//           `X-Matrixcore-Timestamp: <unix-seconds>`
//           `X-Matrixcore-Event: <type>` `X-Matrixcore-Event-Id: <id>`
import { createHmac, randomUUID } from "crypto";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { baasRealtimeBus, channelForEventType } from "../api-public/realtime/event-bus";
import { sendWebhookEndpointAlert } from "./notifications/webhook-endpoint-alerts";
import { claimHeavyJob, releaseHeavyJob } from "../scheduler/run-claim";

interface DispatchInput {
  tenantId: string;
  eventType: string;
  data: unknown;
  eventId?: string;
}

// Task #2494 — utvidet til 5 forsøk over ~24t (kumulativt) slik BaaS v2-
// kontrakten lover ("retry med exponential backoff, 5 forsøk over 24t").
const RETRY_SCHEDULE_MS = [
  5 * 60_000,        // 5m
  30 * 60_000,       // 30m
  2 * 60 * 60_000,   // 2h
  6 * 60 * 60_000,   // 6h
  16 * 60 * 60_000,  // 16h  (kumulativt ≈ 24t 35m)
];
const MAX_ATTEMPTS = RETRY_SCHEDULE_MS.length;
const BROKEN_THRESHOLD = 10;
const REQUEST_TIMEOUT_MS = 10_000;

function nextRetryAt(attempt: number): Date | null {
  if (attempt >= RETRY_SCHEDULE_MS.length) return null;
  return new Date(Date.now() + RETRY_SCHEDULE_MS[attempt]);
}

function signBody(secret: string, timestamp: number, body: string): string {
  const mac = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${mac}`;
}

export async function dispatchWebhookEvent(input: DispatchInput): Promise<void> {
  const { tenantId, eventType, data } = input;
  const eventId = input.eventId ?? randomUUID();
  // Find matching endpoints: enabled, tenant matches, and event_types
  // either contains "*" or the specific eventType.
  const endpoints = await db.execute(sql`
    SELECT id, url, secret, event_types, consecutive_failures
    FROM baas_webhook_endpoints
    WHERE tenant_id = ${tenantId}
      AND enabled = true
      AND ( '*' = ANY(event_types) OR ${eventType} = ANY(event_types) )
  `);
  const rows = (endpoints as unknown as { rows?: Array<{ id: string; url: string; secret: string }> }).rows ?? [];
  if (!rows.length) return;

  const payload = { id: eventId, type: eventType, created_at: new Date().toISOString(), data };

  // Task #2304 — Speil event til realtime-bussen så WS/SSE-abonnenter
  // får dem i sanntid, uavhengig av om noen webhook-endpoints er
  // konfigurert.
  try {
    const channel = channelForEventType(eventType);
    if (channel) {
      baasRealtimeBus().publish({ channel, type: eventType, tenantId, data: payload });
    }
  } catch (err) {
    logger.warn("WebhookDispatcher", "realtime bus publish failed", {
      err: err instanceof Error ? err.message : String(err),
    });
  }

  for (const ep of rows) {
    // Insert delivery row (skip if (endpoint, event_id) already exists).
    const inserted = await db.execute(sql`
      INSERT INTO baas_webhook_deliveries
        (endpoint_id, tenant_id, event_id, event_type, payload, status, attempt, next_retry_at)
      VALUES (${ep.id}, ${tenantId}, ${eventId}, ${eventType}, ${JSON.stringify(payload)}::jsonb,
              'pending', 0, NOW())
      ON CONFLICT (endpoint_id, event_id) DO NOTHING
      RETURNING id
    `);
    const insRows = (inserted as unknown as { rows?: Array<{ id: string }> }).rows ?? [];
    if (!insRows.length) continue;
    // Fire first attempt async — don't await.
    void attemptDelivery(insRows[0].id, ep.url, ep.secret, payload).catch((err) => {
      logger.warn("WebhookDispatcher", "first attempt failed", { err: String(err) });
    });
  }
}

async function attemptDelivery(
  deliveryId: string,
  url: string,
  secret: string,
  payload: { id: string; type: string; created_at: string; data: unknown },
): Promise<void> {
  const body = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  const signature = signBody(secret, ts, body);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let status = 0;
  let respText = "";
  let errMsg: string | null = null;
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Matrixcore-Signature": signature,
        "X-Matrixcore-Timestamp": String(ts),
        "X-Matrixcore-Event": payload.type,
        "X-Matrixcore-Event-Id": payload.id,
        "User-Agent": "MatrixCORE-Webhooks/1.0",
      },
      body,
      signal: controller.signal,
    });
    status = resp.status;
    respText = (await resp.text()).slice(0, 4096);
  } catch (err) {
    errMsg = err instanceof Error ? err.message : String(err);
  } finally {
    clearTimeout(timer);
  }

  const success = status >= 200 && status < 300;
  await finalizeAttempt(deliveryId, { success, status, respText, errMsg });
}

async function finalizeAttempt(
  deliveryId: string,
  result: { success: boolean; status: number; respText: string; errMsg: string | null },
): Promise<void> {
  // Read current attempt + endpoint to compute next state.
  const cur = await db.execute(sql`
    SELECT attempt, endpoint_id FROM baas_webhook_deliveries WHERE id = ${deliveryId} LIMIT 1
  `);
  const row = ((cur as unknown as { rows?: Array<{ attempt: number; endpoint_id: string }> }).rows ?? [])[0];
  if (!row) return;
  const newAttempt = row.attempt + 1;

  if (result.success) {
    await db.execute(sql`
      UPDATE baas_webhook_deliveries SET
        status = 'delivered', attempt = ${newAttempt},
        response_code = ${result.status}, response_body = ${result.respText},
        delivered_at = NOW(), next_retry_at = NULL, error_message = NULL,
        updated_at = NOW()
      WHERE id = ${deliveryId}
    `);
    // Task #2653 — Når en levering går gjennom igjen, "lukker" vi
    // varslings-episoden ved å nullstille begge varsel-stemplene. Hvis
    // endepunktet starter å feile på nytt senere får utvikleren et nytt
    // varsel ved neste passering av terskelen.
    await db.execute(sql`
      UPDATE baas_webhook_endpoints SET
        consecutive_failures = 0, disabled_reason = NULL,
        notified_near_threshold_at = NULL, notified_disabled_at = NULL,
        updated_at = NOW()
      WHERE id = ${row.endpoint_id}
    `);
    return;
  }

  // Status-enum aligned med admin-UI: pending → failed → dead_letter.
  // `dead_letter` markerer at retry-skjemaet er brukt opp.
  const next = nextRetryAt(newAttempt);
  const exhausted = next === null;
  await db.execute(sql`
    UPDATE baas_webhook_deliveries SET
      status = ${exhausted ? "dead_letter" : "failed"}, attempt = ${newAttempt},
      response_code = ${result.status || null}, response_body = ${result.respText || null},
      error_message = ${result.errMsg}, next_retry_at = ${next ? next.toISOString() : null},
      updated_at = NOW()
    WHERE id = ${deliveryId}
  `);
  // Bump endpoint failure counter; disable if past threshold.
  // Returnerer post-bump-tilstanden + de tidligere notify-stemplene slik
  // at vi kan avgjøre om dette er FØRSTE gang counter passerer terskelen
  // (=> sender varsel) eller bare nok en retry i samme episode (=> hopper
  // over slik at vi ikke spammer).
  const bumped = await db.execute(sql`
    UPDATE baas_webhook_endpoints SET
      consecutive_failures = consecutive_failures + 1,
      enabled = CASE WHEN consecutive_failures + 1 >= ${BROKEN_THRESHOLD} THEN false ELSE enabled END,
      disabled_reason = CASE WHEN consecutive_failures + 1 >= ${BROKEN_THRESHOLD}
        THEN ${`auto-disabled after ${BROKEN_THRESHOLD} consecutive failures`} ELSE disabled_reason END,
      updated_at = NOW()
    WHERE id = ${row.endpoint_id}
    RETURNING id, tenant_id, url, description, consecutive_failures,
              notify_on_failure, notified_near_threshold_at, notified_disabled_at
  `);
  const bumpedRow = ((bumped as unknown as { rows?: Array<{
    id: string; tenant_id: string; url: string; description: string | null;
    consecutive_failures: number; notify_on_failure: boolean;
    notified_near_threshold_at: string | Date | null;
    notified_disabled_at: string | Date | null;
  }> }).rows ?? [])[0];
  if (!bumpedRow) return;

  // Task #2653 — Varsling. Begge stemplene fungerer som dedup: vi setter
  // dem først (atomisk WHERE … IS NULL) og sender varsel KUN hvis vi
  // faktisk tok stemplet. Det forhindrer dobbel-varsling ved parallelle
  // retries og ved race conditions mellom dispatcher-workere.
  if (!bumpedRow.notify_on_failure) return;

  const failures = bumpedRow.consecutive_failures;
  const endpointInfo = {
    id: bumpedRow.id,
    tenantId: bumpedRow.tenant_id,
    url: bumpedRow.url,
    description: bumpedRow.description,
    consecutiveFailures: failures,
    errorMessage: result.errMsg,
    responseCode: result.status || null,
  };

  if (failures >= BROKEN_THRESHOLD && !bumpedRow.notified_disabled_at) {
    const claim = await db.execute(sql`
      UPDATE baas_webhook_endpoints
      SET notified_disabled_at = NOW(), updated_at = NOW()
      WHERE id = ${row.endpoint_id} AND notified_disabled_at IS NULL
      RETURNING id
    `);
    if (((claim as unknown as { rows?: unknown[] }).rows ?? []).length > 0) {
      await sendWebhookEndpointAlert("auto_disabled", endpointInfo);
    }
  } else if (failures > 5 && failures < BROKEN_THRESHOLD && !bumpedRow.notified_near_threshold_at) {
    const claim = await db.execute(sql`
      UPDATE baas_webhook_endpoints
      SET notified_near_threshold_at = NOW(), updated_at = NOW()
      WHERE id = ${row.endpoint_id} AND notified_near_threshold_at IS NULL
      RETURNING id
    `);
    if (((claim as unknown as { rows?: unknown[] }).rows ?? []).length > 0) {
      await sendWebhookEndpointAlert("near_threshold", endpointInfo);
    }
  }
}

export async function processPendingWebhookDeliveries(limit = 50): Promise<{ attempted: number }> {
  const runId = await claimHeavyJob('webhook-deliveries');
  if (runId === null) return { attempted: 0 };

  let attempted = 0;
  try {
    // Pick up due retries (and any pending stuck rows older than 5m).
    const due = await db.execute(sql`
      SELECT d.id, d.payload, e.url, e.secret
      FROM baas_webhook_deliveries d
      JOIN baas_webhook_endpoints e ON e.id = d.endpoint_id
      WHERE (d.status = 'failed' AND d.next_retry_at IS NOT NULL AND d.next_retry_at <= NOW())
         OR (d.status = 'pending' AND d.created_at < NOW() - INTERVAL '5 minutes')
      ORDER BY d.next_retry_at NULLS FIRST, d.created_at ASC
      LIMIT ${limit}
    `);
    const rows = (due as unknown as { rows?: Array<{ id: string; payload: unknown; url: string; secret: string }> }).rows ?? [];
    for (const r of rows) {
      try {
        await attemptDelivery(r.id, r.url, r.secret, r.payload as never);
      } catch (err) {
        logger.warn("WebhookDispatcher", "retry failed", { err: String(err) });
      }
    }
    attempted = rows.length;
  } finally {
    await releaseHeavyJob(runId, 'completed');
  }
  return { attempted };
}

// Replay alle dead_letter-leveringer for et bestemt endpoint i tenant-en.
// Brukes av "Replay alle"-knappen i utvikler-konsollens Oversikt-fane når
// et endpoint har mange uttømte leveringer i køen.
export async function replayDeadLetterForEndpoint(
  endpointId: string,
  tenantId: string,
): Promise<{ replayed: number }> {
  const found = await db.execute(sql`
    SELECT d.id, d.payload, e.url, e.secret
    FROM baas_webhook_deliveries d
    JOIN baas_webhook_endpoints e ON e.id = d.endpoint_id
    WHERE d.endpoint_id = ${endpointId}
      AND d.tenant_id = ${tenantId}
      AND d.status = 'dead_letter'
  `);
  const rows = (found as unknown as {
    rows?: Array<{ id: string; payload: unknown; url: string; secret: string }>;
  }).rows ?? [];
  if (!rows.length) return { replayed: 0 };
  const ids = rows.map((r) => r.id);
  await db.execute(sql`
    UPDATE baas_webhook_deliveries
    SET status = 'pending', next_retry_at = NOW(), updated_at = NOW()
    WHERE id = ANY(${ids}::uuid[])
  `);
  for (const r of rows) {
    void attemptDelivery(r.id, r.url, r.secret, r.payload as never).catch(() => {});
  }
  return { replayed: rows.length };
}

// Forkast alle dead_letter-leveringer for et bestemt endpoint i tenant-en.
// Brukes av "Forkast alle"-knappen i utvikler-konsollens Oversikt-fane når
// admin vil rydde i køen uten å spille av (typisk for endpoints som var
// nede lenge og hvor gamle events er irrelevante).
export async function discardDeadLetterForEndpoint(
  endpointId: string,
  tenantId: string,
): Promise<{ discarded: number }> {
  const result = await db.execute(sql`
    UPDATE baas_webhook_deliveries
    SET status = 'discarded', updated_at = NOW(), next_retry_at = NULL
    WHERE endpoint_id = ${endpointId}
      AND tenant_id = ${tenantId}
      AND status = 'dead_letter'
  `);
  const count = (result as unknown as { rowCount?: number }).rowCount ?? 0;
  return { discarded: count };
}

// Send a synthetic `webhook.test` payload to a single endpoint, bypassing
// the event_types filter. Used by the tenant-facing
// `POST /api/v1/webhooks/:id/test` route so utviklere kan verifisere
// signering og mottak uten å vente på en ekte forretnings-event.
export async function dispatchTestWebhookToEndpoint(
  endpointId: string,
  tenantId: string,
): Promise<{ deliveryId: string } | null> {
  const found = await db.execute(sql`
    SELECT id, url, secret FROM baas_webhook_endpoints
    WHERE id = ${endpointId} AND tenant_id = ${tenantId} AND enabled = true
    LIMIT 1
  `);
  const ep = ((found as unknown as { rows?: Array<{ id: string; url: string; secret: string }> }).rows ?? [])[0];
  if (!ep) return null;
  const eventId = randomUUID();
  const payload = {
    id: eventId,
    type: "webhook.test",
    created_at: new Date().toISOString(),
    data: { message: "MatrixCORE webhook test", endpoint_id: endpointId },
  };
  const inserted = await db.execute(sql`
    INSERT INTO baas_webhook_deliveries
      (endpoint_id, tenant_id, event_id, event_type, payload, status, attempt, next_retry_at)
    VALUES (${ep.id}, ${tenantId}, ${eventId}, 'webhook.test',
            ${JSON.stringify(payload)}::jsonb, 'pending', 0, NOW())
    RETURNING id
  `);
  const insRows = (inserted as unknown as { rows?: Array<{ id: string }> }).rows ?? [];
  if (!insRows.length) return null;
  void attemptDelivery(insRows[0].id, ep.url, ep.secret, payload).catch(() => {});
  return { deliveryId: insRows[0].id };
}

// Replay a previous delivery (admin-trigger). Re-uses the same payload
// but bumps attempts and resets status to pending so dispatcher will
// try once more right away.
export async function replayWebhookDelivery(deliveryId: string, tenantId: string): Promise<boolean> {
  const found = await db.execute(sql`
    SELECT d.id, d.payload, e.url, e.secret
    FROM baas_webhook_deliveries d
    JOIN baas_webhook_endpoints e ON e.id = d.endpoint_id
    WHERE d.id = ${deliveryId} AND d.tenant_id = ${tenantId} LIMIT 1
  `);
  const row = ((found as unknown as { rows?: Array<{ id: string; payload: unknown; url: string; secret: string }> }).rows ?? [])[0];
  if (!row) return false;
  await db.execute(sql`
    UPDATE baas_webhook_deliveries
    SET status = 'pending', next_retry_at = NOW(), updated_at = NOW()
    WHERE id = ${deliveryId}
  `);
  void attemptDelivery(row.id, row.url, row.secret, row.payload as never).catch(() => {});
  return true;
}
