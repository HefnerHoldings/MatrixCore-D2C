// Task #3143 — PSP Webhook Event Ledger.
//
// Tynn service-wrapper rundt `psp_webhook_events`-tabellen.
// Alle PSP webhook-handlers kaller `logPspWebhookEvent` som
// aller første steg — FØR forretningslogikken — for å bygge
// et komplett revisjonsspor uavhengig av om prosesseringen lykkes.
//
// Dedupe via UNIQUE(provider, event_id): duplikater avvises stille
// (returnerer `{ alreadySeen: true }` uten feil).

import { db } from "../../db";
import { eq, and, desc, gte, lte, sql } from "drizzle-orm";
import { pspWebhookEvents, type PspWebhookEvent } from "@shared/schema/payments";
import { logger } from "../../logger";

const TAG = "PspWebhookEvents";

export interface LogEventInput {
  provider: string;
  eventId: string;
  eventType: string;
  customerId?: string | null;
  subscriptionId?: string | null;
  tenantId?: string | null;
  frontId?: string | null;
  rawPayload: Record<string, unknown>;
  normalizedPayload?: Record<string, unknown>;
  linkedActionId?: string | null;
}

export interface LogEventResult {
  id: string;
  alreadySeen: boolean;
}

/**
 * Logg en PSP-webhook-event i ledger. Idempotent på (provider, eventId).
 * Returnerer { alreadySeen: true } stille hvis eventet allerede er sett.
 */
export async function logPspWebhookEvent(input: LogEventInput): Promise<LogEventResult> {
  const dedupKey = `${input.provider}:${input.eventId}`;
  try {
    const [row] = await db
      .insert(pspWebhookEvents)
      .values({
        provider: input.provider,
        eventId: input.eventId,
        eventType: input.eventType,
        customerId: input.customerId ?? null,
        subscriptionId: input.subscriptionId ?? null,
        tenantId: input.tenantId ?? null,
        frontId: input.frontId ?? null,
        rawPayload: input.rawPayload,
        normalizedPayload: input.normalizedPayload ?? {},
        dedupKey,
        linkedActionId: input.linkedActionId ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: pspWebhookEvents.id });

    if (!row) {
      // ON CONFLICT DO NOTHING — raden fantes allerede.
      const [existing] = await db
        .select({ id: pspWebhookEvents.id })
        .from(pspWebhookEvents)
        .where(and(
          eq(pspWebhookEvents.provider, input.provider),
          eq(pspWebhookEvents.eventId, input.eventId),
        ))
        .limit(1);
      return { id: existing?.id ?? dedupKey, alreadySeen: true };
    }

    return { id: row.id, alreadySeen: false };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("psp_webhook_events_dedup_uq") || msg.includes("duplicate key")) {
      const [existing] = await db
        .select({ id: pspWebhookEvents.id })
        .from(pspWebhookEvents)
        .where(and(
          eq(pspWebhookEvents.provider, input.provider),
          eq(pspWebhookEvents.eventId, input.eventId),
        ))
        .limit(1);
      return { id: existing?.id ?? dedupKey, alreadySeen: true };
    }
    // Task #3143 — ikke-dedupe-feil kaster videre: "logg først" er fail-closed.
    // Webhook-handleren MÅ feile tydelig fremfor å prosessere uten revisjonsspor.
    logger.error(TAG, `logPspWebhookEvent feilet for ${dedupKey} — avbryter`, { error: msg });
    throw err;
  }
}

/**
 * Marker en event som prosessert (sett processedAt = now()).
 */
export async function markPspEventProcessed(
  id: string,
  linkedActionId?: string | null,
): Promise<void> {
  try {
    await db
      .update(pspWebhookEvents)
      .set({
        processedAt: new Date(),
        ...(linkedActionId !== undefined ? { linkedActionId } : {}),
      })
      .where(eq(pspWebhookEvents.id, id));
  } catch (err: unknown) {
    logger.warn(TAG, `markPspEventProcessed feilet for ${id}`, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Øk retry-teller for en event (brukes av replay-endepunktet).
 */
export async function incrementPspEventRetry(id: string): Promise<void> {
  await db
    .update(pspWebhookEvents)
    .set({ retryCount: sql`${pspWebhookEvents.retryCount} + 1` })
    .where(eq(pspWebhookEvents.id, id));
}

// =====================================================================
// Query-hjelpere for admin event-log
// =====================================================================

export interface ListPspEventsFilter {
  provider?: string;
  eventType?: string;
  processed?: boolean;
  fromTime?: Date;
  toTime?: Date;
  limit?: number;
  offset?: number;
}

export interface PspEventListRow {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  customerId: string | null;
  subscriptionId: string | null;
  tenantId: string | null;
  frontId: string | null;
  processedAt: string | null;
  retryCount: number;
  linkedActionId: string | null;
  createdAt: string;
}

export async function listPspWebhookEvents(
  filter: ListPspEventsFilter = {},
): Promise<{ rows: PspEventListRow[]; total: number }> {
  const limit = Math.min(filter.limit ?? 50, 200);
  const offset = filter.offset ?? 0;

  const conditions: ReturnType<typeof eq>[] = [];
  if (filter.provider) {
    conditions.push(eq(pspWebhookEvents.provider, filter.provider));
  }
  if (filter.eventType) {
    conditions.push(eq(pspWebhookEvents.eventType, filter.eventType));
  }
  if (filter.processed === true) {
    conditions.push(sql`${pspWebhookEvents.processedAt} IS NOT NULL` as unknown as ReturnType<typeof eq>);
  } else if (filter.processed === false) {
    conditions.push(sql`${pspWebhookEvents.processedAt} IS NULL` as unknown as ReturnType<typeof eq>);
  }
  if (filter.fromTime) {
    conditions.push(gte(pspWebhookEvents.createdAt, filter.fromTime));
  }
  if (filter.toTime) {
    conditions.push(lte(pspWebhookEvents.createdAt, filter.toTime));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [rows, totalResult] = await Promise.all([
    db
      .select({
        id: pspWebhookEvents.id,
        provider: pspWebhookEvents.provider,
        eventId: pspWebhookEvents.eventId,
        eventType: pspWebhookEvents.eventType,
        customerId: pspWebhookEvents.customerId,
        subscriptionId: pspWebhookEvents.subscriptionId,
        tenantId: pspWebhookEvents.tenantId,
        frontId: pspWebhookEvents.frontId,
        processedAt: pspWebhookEvents.processedAt,
        retryCount: pspWebhookEvents.retryCount,
        linkedActionId: pspWebhookEvents.linkedActionId,
        createdAt: pspWebhookEvents.createdAt,
      })
      .from(pspWebhookEvents)
      .where(whereClause)
      .orderBy(desc(pspWebhookEvents.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(pspWebhookEvents)
      .where(whereClause),
  ]);

  return {
    rows: rows.map((r) => ({
      ...r,
      processedAt: r.processedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
    total: totalResult[0]?.count ?? 0,
  };
}

export async function getPspWebhookEvent(id: string): Promise<PspWebhookEvent | null> {
  const [row] = await db
    .select()
    .from(pspWebhookEvents)
    .where(eq(pspWebhookEvents.id, id))
    .limit(1);
  return row ?? null;
}
