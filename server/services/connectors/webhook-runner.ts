// Task #481 — Webhook-runner. Felles motor for webhook-mottak: dedupe,
// signaturverifisering, retry og dead-letter. Kalles av
// `routes/webhooks-connector.ts` etter at raden er lagret i webhook_inbox.
//
// Retry-policy:
//   - Eksponentiell backoff: 30s, 2m, 10m, 1h, 6h.
//   - Max 5 forsøk → status 'dead' og `connector_audit_log`-rad.
//
// Dispatch er stubbet til en hook-funksjon — den interne event-bussen
// kobler seg på via `setDispatchHandler()` (omitteres i denne tasken;
// `webhook_inbox` lagres uansett så ingen events tapes).

import { createHash } from "node:crypto";
import { db } from "../../db";
import { eq, and, lte, sql, inArray } from "drizzle-orm";
import { webhookInbox, connectorsInstalled, webhookMappings } from "@shared/schema/connectors";
import type { BaseConnector, ConnectorContext, ParsedWebhookEvent } from "./base-connector";
import { ConnectorError } from "./base-connector";
import { getConnector } from "./registry";
import { getSecrets } from "./secret-store";
import { applyMappings, type MappingRule, type Transform } from "./mapping-evaluator";
import { recordAudit } from "./audit";
import { ensureCriticalConnectorIndexes } from "./schema-self-heal";
import { logger } from "../../logger";

const TAG = "WebhookRunner";

const MAX_ATTEMPTS = 5;
const BACKOFF_MS = [30_000, 120_000, 600_000, 3_600_000, 21_600_000];

type DispatchHandler = (event: ParsedWebhookEvent & { mapped: Record<string, unknown>; connectorId: string; provider: string; kind: string }) => Promise<void>;

let dispatchHandler: DispatchHandler | null = null;

/** Den interne event-bussen kan registrere en dispatcher her. Default er en
 *  no-op — innkomne events lagres uansett i webhook_inbox så ingen tapes. */
export function setDispatchHandler(h: DispatchHandler | null): void {
  dispatchHandler = h;
}

interface IngestArgs {
  kind: string;
  connectorId: string;
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
}

export interface IngestResult {
  status: "accepted" | "duplicate" | "rejected";
  inboxId?: string;
  message?: string;
}

/** Hovedinngangspunkt fra HTTP-route. Returnerer 200/400/401-vennlig
 *  resultat som callsiten kan oversette til status-kode. Kaster aldri
 *  uventet — alle feil mappes til status='rejected'. */
export async function ingestWebhook(args: IngestArgs): Promise<IngestResult> {
  const { connectorId, rawBody, headers, kind } = args;

  // 1) Slå opp installasjon
  const installed = await db
    .select()
    .from(connectorsInstalled)
    .where(eq(connectorsInstalled.id, connectorId))
    .limit(1);
  if (!installed[0]) {
    return { status: "rejected", message: "ukjent connector-id" };
  }
  const row = installed[0];
  if (row.kind !== kind) {
    return { status: "rejected", message: `kind mismatch: forventet ${row.kind}, fikk ${kind}` };
  }

  const connector = getConnector(row.kind as BaseConnector["kind"], row.provider);
  if (!connector) {
    return { status: "rejected", message: `provider ${row.provider} ikke registrert` };
  }

  // 2) Gate: kun connectors som eksplisitt støtter webhooks OG har en
  //    verifyWebhookSignature-implementasjon får skrive til inbox via denne
  //    ruten. Dette forhindrer at uautentiserte kall mot vilkårlige
  //    connector-IDer kan injisere inbox-rader for providere som ikke
  //    har signaturlogikk på plass enda (f.eks. payment-broer).
  if (!connector.supportsWebhooks || typeof connector.verifyWebhookSignature !== "function") {
    logger.warn(TAG, "rejected: webhook ikke støttet av connector", {
      connectorId, kind, provider: row.provider,
      supportsWebhooks: !!connector.supportsWebhooks,
      hasVerify: typeof connector.verifyWebhookSignature === "function",
    });
    return { status: "rejected", message: "connector støtter ikke webhooks" };
  }

  // 3) Verifiser signatur
  const secretKeys = connector.requiredConfigFields.filter((f) => f.isSecret).map((f) => f.key);
  const secrets = await getSecrets(connectorId, secretKeys);

  let ok = false;
  try {
    ok = await connector.verifyWebhookSignature({ rawBody, headers, secrets });
  } catch (err: unknown) {
    logger.warn(TAG, "signature verify threw", { connectorId, error: String(err) });
    ok = false;
  }
  if (!ok) {
    // Bevisst INGEN audit-rad — dette kan være en angriper. Vi logger lavt.
    logger.warn(TAG, "rejected: invalid signature", { connectorId, kind, provider: row.provider });
    return { status: "rejected", message: "ugyldig signatur" };
  }

  // 3) Parse for å hente event-id (for dedupe). Hvis parse feiler lagrer vi
  //    likevel rå payload — så admin kan replay-e etter at parser er fikset.
  const ctx: ConnectorContext = {
    connectorId,
    frontId: row.frontId,
    config: (row.config as Record<string, unknown>) ?? {},
    secrets,
  };

  let parsed: ParsedWebhookEvent | null = null;
  let parseError: string | null = null;
  if (connector.parseWebhookEvent) {
    try { parsed = await connector.parseWebhookEvent(rawBody, headers, ctx); }
    catch (err: unknown) { parseError = err instanceof Error ? err.message : String(err); }
  }

  let payload: unknown;
  try { payload = JSON.parse(rawBody.toString("utf8")); }
  catch { payload = { _raw: rawBody.toString("base64") }; }

  // 4) Insert i inbox med dedupe på (connectorId, externalEventId).
  //    nextAttemptAt settes til now() umiddelbart slik at retry-køen
  //    kan fange opp raden hvis prosessen krasjer mellom insert og det
  //    første dispatch-forsøket (deterministisk crash-recovery).
  //    Task #601 — sikre at unique-indexen som ON CONFLICT lener seg på
  //    faktisk finnes i DB før vi forsøker upserten. Memoisert, så bare
  //    første kall i prosessen koster noe.
  await ensureCriticalConnectorIndexes();
  const externalEventId = parsed?.eventId ?? deriveDedupeId(rawBody);
  try {
    const inserted = await db
      .insert(webhookInbox)
      .values({
        connectorId,
        kind: row.kind,
        provider: row.provider,
        externalEventId,
        eventType: parsed?.eventType ?? null,
        status: "pending",
        rawHeaders: headersToJson(headers),
        rawPayload: payload as Record<string, unknown>,
        parsedEvent: parsed ? (parsed as unknown as Record<string, unknown>) : null,
        lastError: parseError,
        nextAttemptAt: new Date(),
      })
      .onConflictDoNothing({ target: [webhookInbox.connectorId, webhookInbox.externalEventId] })
      .returning({ id: webhookInbox.id });

    if (inserted.length === 0) {
      return { status: "duplicate", message: "allerede mottatt" };
    }
    const inboxId = inserted[0].id;

    // 5) Forsøk dispatch umiddelbart i samme request — feiler vi, blir
    //    raden liggende på status='pending' for retry-kjøring.
    void runDispatchAttempt(inboxId).catch((err) => {
      logger.warn(TAG, "background dispatch failed", { inboxId, error: String(err) });
    });

    await recordAudit({
      connectorId,
      action: "webhook_received",
      details: { inboxId, eventType: parsed?.eventType ?? null },
    });

    return { status: "accepted", inboxId };
  } catch (err: unknown) {
    logger.error(TAG, "inbox insert failed", { connectorId, error: String(err) });
    return { status: "rejected", message: "lagring feilet" };
  }
}

function deriveDedupeId(rawBody: Buffer): string {
  // Stabil hash av payload — så samme retry fra vendor blir dedupet selv om
  // de ikke gir oss en event-id. createHash importeres som ESM-symbol på
  // toppen av filen siden runtime kjører som ESM (`"type": "module"`).
  return "sha256:" + createHash("sha256").update(rawBody).digest("hex");
}

function headersToJson(headers: Record<string, string | string[] | undefined>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined) continue;
    // Hopp over noisy auth-headere; vi vil ikke lagre Bearer-tokens i klartekst.
    if (k.toLowerCase() === "authorization" || k.toLowerCase() === "cookie") continue;
    out[k] = v;
  }
  return out;
}

/** Kjør ett dispatch-forsøk for en inbox-rad. Brukes både av første-forsøk-i-
 *  request og av retry-kjøreren. */
export async function runDispatchAttempt(inboxId: string): Promise<{ status: "processed" | "failed" | "dead" }> {
  const rows = await db.select().from(webhookInbox).where(eq(webhookInbox.id, inboxId)).limit(1);
  if (!rows[0]) return { status: "failed" };
  const row = rows[0];
  if (row.status === "processed" || row.status === "dead") return { status: row.status };

  await db.update(webhookInbox).set({ status: "processing", updatedAt: new Date() }).where(eq(webhookInbox.id, inboxId));

  try {
    // Last mappinger og kjør evaluator
    const ruleRows = await db
      .select()
      .from(webhookMappings)
      .where(and(eq(webhookMappings.connectorId, row.connectorId), eq(webhookMappings.isActive, true)));

    const rules: MappingRule[] = ruleRows.map((r) => ({
      sourceEventType: r.sourceEventType,
      sourcePath: r.sourcePath,
      targetEvent: r.targetEvent,
      transform: r.transform as Transform,
    }));

    const mapped = applyMappings(row.rawPayload, row.eventType ?? "*", rules);

    if (!dispatchHandler) {
      // Ingen dispatcher er konfigurert. Vi må ikke markere raden som
      // 'processed' — det ville skjult at hendelsen aldri faktisk ble
      // håndtert. Kast en ConnectorError slik at catch-blokken under
      // håndterer retries/dead-letter på samme måte som andre feil:
      // raden får status='failed' med backoff fram til MAX_ATTEMPTS,
      // deretter 'dead'. Dette sikrer at ingen rader blir hengende i
      // 'pending' for alltid hvis dispatcher aldri kobles på.
      throw new ConnectorError("ingen dispatcher registrert ved forsøk", "no_dispatcher");
    }

    await dispatchHandler({
      eventId: row.externalEventId ?? row.id,
      eventType: row.eventType ?? "unknown",
      occurredAt: row.createdAt,
      data: row.parsedEvent ?? row.rawPayload,
      mapped,
      connectorId: row.connectorId,
      provider: row.provider,
      kind: row.kind,
    });

    await db.update(webhookInbox).set({
      status: "processed",
      processedAt: new Date(),
      lastError: null,
      updatedAt: new Date(),
    }).where(eq(webhookInbox.id, inboxId));
    return { status: "processed" };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const newRetries = row.retries + 1;
    if (newRetries >= MAX_ATTEMPTS) {
      await db.update(webhookInbox).set({
        status: "dead",
        retries: newRetries,
        lastError: msg,
        nextAttemptAt: null,
        updatedAt: new Date(),
      }).where(eq(webhookInbox.id, inboxId));
      await recordAudit({
        connectorId: row.connectorId,
        action: "webhook_dead_lettered",
        details: { inboxId, error: msg, retries: newRetries },
      });
      return { status: "dead" };
    }
    const next = new Date(Date.now() + BACKOFF_MS[Math.min(row.retries, BACKOFF_MS.length - 1)]);
    await db.update(webhookInbox).set({
      status: "failed",
      retries: newRetries,
      lastError: msg,
      nextAttemptAt: next,
      updatedAt: new Date(),
    }).where(eq(webhookInbox.id, inboxId));
    return { status: "failed" };
  }
}

/** Kjøres periodisk fra en bakgrunnsjobb. Plukker opp 'failed'- OG
 *  'pending'-rader hvor nextAttemptAt har passert (eller er NULL) og
 *  prøver dispatch på nytt. 'pending' inkluderes fordi
 *  runDispatchAttempt() etterlater raden i 'pending' når ingen
 *  dispatcher er registrert eller når første-forsøket-i-request
 *  feiler. NULL-fallback fanger eventuelt eldre rader hvor
 *  nextAttemptAt ikke ble satt — slik at ingen webhook-rader kan bli
 *  hengende i 'pending' for alltid. */
export async function processRetryQueue(limit = 25): Promise<{ attempted: number; processed: number; dead: number }> {
  const due = await db
    .select({ id: webhookInbox.id })
    .from(webhookInbox)
    .where(and(
      inArray(webhookInbox.status, ["failed", "pending"]),
      sql`(${webhookInbox.nextAttemptAt} IS NULL OR ${webhookInbox.nextAttemptAt} <= now())`,
    ))
    .limit(limit);

  let processed = 0;
  let dead = 0;
  for (const r of due) {
    const res = await runDispatchAttempt(r.id);
    if (res.status === "processed") processed++;
    if (res.status === "dead") dead++;
  }
  return { attempted: due.length, processed, dead };
}

/** Manuell retry/replay fra admin-UI. */
export async function replayInboxItem(inboxId: string, actorUserId: string | null): Promise<{ status: "processed" | "failed" | "dead" }> {
  const res = await runDispatchAttempt(inboxId);
  await recordAudit({
    connectorId: null,
    action: "webhook_replayed",
    actorUserId,
    details: { inboxId, result: res.status },
  });
  return res;
}

export { ConnectorError };
