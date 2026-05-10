// Task #1997 (S-1) — Segment-recompute-tjenesten.
//
// For ETT segment:
//   1. Last segment-rad. Skip hvis frozen (medlemmer skal ikke endres) eller
//      live (skal ikke materialiseres — `member_count` blir oppdatert ad-hoc
//      når brukeren ber om det).
//   2. Evaluer reglene mot dagens kunde-base (querySegmentCustomers gir oss
//      phone-baserte rader; vi mapper til customers.id via phone).
//   3. Diff mot eksisterende rader i `audience_segment_members`:
//        — ID som finnes nå men ikke før  → INSERT + emit 'entered'
//        — ID som fantes før men ikke nå  → DELETE + emit 'exited'
//   4. Oppdater `member_count` + `last_computed_at` på segment-raden.
//
// Recompute-tjenesten emitter til `audience_segment_events`-tabellen som
// fungerer som trigger-bus for marketing-orchestration (S-3+ vil koble
// disse på automation-flows-runner sin trigger-traversal).

import { db } from "../db";
import { sql, eq, and, inArray } from "drizzle-orm";
import {
  audienceSegments,
  audienceSegmentMembers,
  audienceSegmentEvents,
  audienceSegmentTriggers,
  customers,
} from "@shared/schema";
import { logger } from "../logger";
import { querySegmentCustomers, recordSegmentSizeSnapshot } from "./segment-service";

const TAG = "SegmentRecompute";

export type SegmentRecomputeStatus =
  | "completed"
  | "skipped_frozen"
  | "skipped_live"
  | "skipped_inactive"
  | "not_found"
  | "failed";

export interface SegmentRecomputeResult {
  segmentId: string;
  status: SegmentRecomputeStatus;
  matched: number;
  entered: number;
  exited: number;
  errorMessage?: string;
}

/**
 * Resolve customer IDs for the rows returned by `querySegmentCustomers`.
 * Det service-laget returnerer er phone-basert; vi joiner mot `customers`
 * via phone for å få stabile UUIDer som overlever phone-rewrites.
 */
async function mapPhonesToCustomerIds(phones: string[]): Promise<string[]> {
  if (phones.length === 0) return [];
  const rows = await db
    .select({ id: customers.id })
    .from(customers)
    .where(inArray(customers.phone, phones));
  return rows.map((r) => r.id);
}

/**
 * Recompute ETT segment. Idempotent — kan kalles flere ganger på rad uten
 * å produsere falske entered/exited-events.
 */
export async function recomputeSegment(
  segmentId: string,
  opts: { force?: boolean } = {},
): Promise<SegmentRecomputeResult> {
  const [segment] = await db
    .select()
    .from(audienceSegments)
    .where(eq(audienceSegments.id, segmentId))
    .limit(1);

  if (!segment) {
    return { segmentId, status: "not_found", matched: 0, entered: 0, exited: 0 };
  }

  if (!segment.isActive && !opts.force) {
    return { segmentId, status: "skipped_inactive", matched: 0, entered: 0, exited: 0 };
  }

  const mode = segment.computationMode ?? "live";

  // Frosne segmenter beholder medlemslista uendret. Vi nuller likevel ikke
  // last_computed_at — det forblir tidspunktet segmentet ble frosset.
  if (mode === "frozen") {
    return { segmentId, status: "skipped_frozen", matched: segment.memberCount ?? 0, entered: 0, exited: 0 };
  }

  // Live-segmenter materialiseres ikke. Recompute er en no-op for dem
  // (member_count fylles i live-evalueringen som driver listesiden).
  if (mode === "live" && !opts.force) {
    return { segmentId, status: "skipped_live", matched: 0, entered: 0, exited: 0 };
  }

  try {
    const matchedCustomers = await querySegmentCustomers(
      segment.rules as any,
      segment.includeCustomerValue ?? false,
    );
    const phones = matchedCustomers
      .map((c: any) => (typeof c.phone === "string" ? c.phone : null))
      .filter((p: string | null): p is string => Boolean(p));
    const uniquePhones = Array.from(new Set(phones));
    const matchedIds = await mapPhonesToCustomerIds(uniquePhones);
    const matchedSet = new Set(matchedIds);

    // For 'cached' / og force-kjøring på 'live': bare oppdater telleren.
    if (mode === "cached") {
      await db
        .update(audienceSegments)
        .set({
          memberCount: matchedSet.size,
          estimatedSize: matchedSet.size,
          lastComputedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(audienceSegments.id, segmentId));
      // Task #1998 (S-2) — driftet snapshot for listesidens drift-flagg.
      await recordSegmentSizeSnapshot(segmentId, matchedSet.size);
      return { segmentId, status: "completed", matched: matchedSet.size, entered: 0, exited: 0 };
    }

    // Materialized: full diff mot eksisterende medlemskap.
    const existing = await db
      .select({ customerId: audienceSegmentMembers.customerId })
      .from(audienceSegmentMembers)
      .where(eq(audienceSegmentMembers.segmentId, segmentId));
    const existingSet = new Set(existing.map((r) => r.customerId));

    const enteredIds: string[] = [];
    for (const id of matchedSet) {
      if (!existingSet.has(id)) enteredIds.push(id);
    }
    const exitedIds: string[] = [];
    for (const id of existingSet) {
      if (!matchedSet.has(id)) exitedIds.push(id);
    }

    // Skriv diff i én transaksjon så vi ikke ender opp med medlemskap uten
    // tilhørende event (eller motsatt) hvis recompute-en avbrytes.
    await db.transaction(async (tx) => {
      if (enteredIds.length > 0) {
        // Bulk-insert medlemskap. ON CONFLICT DO NOTHING beskytter mot at
        // en parallell recompute-tick rakk å sette inn samme rad.
        const memberRows = enteredIds.map((customerId) => ({ segmentId, customerId }));
        await tx
          .insert(audienceSegmentMembers)
          .values(memberRows)
          .onConflictDoNothing();
        const eventRows = enteredIds.map((customerId) => ({ segmentId, customerId, kind: "entered" }));
        await tx.insert(audienceSegmentEvents).values(eventRows);
      }

      if (exitedIds.length > 0) {
        await tx
          .delete(audienceSegmentMembers)
          .where(
            and(
              eq(audienceSegmentMembers.segmentId, segmentId),
              inArray(audienceSegmentMembers.customerId, exitedIds),
            ),
          );
        const eventRows = exitedIds.map((customerId) => ({ segmentId, customerId, kind: "exited" }));
        await tx.insert(audienceSegmentEvents).values(eventRows);
      }

      await tx
        .update(audienceSegments)
        .set({
          memberCount: matchedSet.size,
          estimatedSize: matchedSet.size,
          lastComputedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(audienceSegments.id, segmentId));
    });

    // Task #1998 (S-2) — snapshot etter materialiseringen.
    await recordSegmentSizeSnapshot(segmentId, matchedSet.size);

    // Task #1999 (S-3) — kjør konfigurerte triggers for entered/exited.
    if (enteredIds.length > 0 || exitedIds.length > 0) {
      try {
        await dispatchSegmentTriggers(segmentId, enteredIds, exitedIds);
      } catch (err) {
        logger.warn(TAG, `dispatchSegmentTriggers failed for ${segmentId}: ${String(err)}`);
      }
    }

    return {
      segmentId,
      status: "completed",
      matched: matchedSet.size,
      entered: enteredIds.length,
      exited: exitedIds.length,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `Recompute failed for ${segmentId}`, { error: errorMessage });
    return { segmentId, status: "failed", matched: 0, entered: 0, exited: 0, errorMessage };
  }
}

/**
 * Task #1999 (S-3) — Plukk opp konfigurerte triggers for et segment
 * og start tilknyttet flow for hver kunde som har enter/exit-et.
 *
 * Idempotens: events markeres som `consumedAt = now` KUN etter at
 * runner-en returnerer ok. Hvis runner kaster eller returnerer feil,
 * blir events liggende uconsumed slik at neste recompute-runde kan
 * forsøke på nytt. Hver enkelt-kunde-feil stopper ikke resten av
 * batchen — feil logges per trigger.
 */
export async function dispatchSegmentTriggers(
  segmentId: string,
  enteredIds: string[],
  exitedIds: string[],
): Promise<void> {
  const triggers = await db
    .select()
    .from(audienceSegmentTriggers)
    .where(and(
      eq(audienceSegmentTriggers.segmentId, segmentId),
      eq(audienceSegmentTriggers.isActive, true),
    ));
  if (triggers.length === 0) return;

  const now = new Date();
  for (const trig of triggers) {
    const ids = trig.eventType === "entered" ? enteredIds : trig.eventType === "exited" ? exitedIds : [];
    if (ids.length === 0) continue;

    let runnerOk = false;
    try {
      // VIKTIG: begge flow-typer kjøres som RECIPIENT-SCOPED — vi sender
      // KUN til kundene som faktisk har enter/exit-et segmentet, ikke til
      // hele flow-ens audience. Bruk av `runAutomationFlowNow` her ville
      // utløst en bulk-send for hele flowens audience-regel ved hver
      // segment-delta — alvorlig privacy/comm-control-feil.
      if (trig.flowKind === "automation") {
        const { runAutomationFlowForRecipients } = await import("./marketing-flow-executor");
        const result = await runAutomationFlowForRecipients(trig.flowId, ids);
        runnerOk = !!result?.ok;
        if (!runnerOk) logger.warn(TAG, `automation flow ${trig.flowId} returned not-ok: ${result?.error ?? "send failures"}`);
      } else if (trig.flowKind === "marketing") {
        const { runMarketingFlowForRecipients } = await import("./marketing-flow-executor");
        const result = await runMarketingFlowForRecipients(trig.flowId, ids);
        runnerOk = !!result?.ok;
        if (!runnerOk) logger.warn(TAG, `marketing flow ${trig.flowId} returned not-ok: ${result?.error ?? "send failures"}`);
      }
    } catch (err) {
      logger.warn(TAG, `Trigger ${trig.id} runner crashed: ${String(err)}`);
      runnerOk = false;
    }

    if (!runnerOk) {
      logger.warn(TAG, `Trigger ${trig.id} (${trig.eventType}) → ${trig.flowKind}:${trig.flowId} dispatch failed; events will be retried`);
      continue;
    }

    // Bare ved suksess: marker eventene som consumed + bump telleverket.
    await db
      .update(audienceSegmentEvents)
      .set({ consumedAt: now })
      .where(and(
        eq(audienceSegmentEvents.segmentId, segmentId),
        eq(audienceSegmentEvents.kind, trig.eventType),
        inArray(audienceSegmentEvents.customerId, ids),
        sql`${audienceSegmentEvents.consumedAt} IS NULL`,
      ));

    await db
      .update(audienceSegmentTriggers)
      .set({
        lastConsumedAt: now,
        consumedCount: (trig.consumedCount ?? 0) + ids.length,
      })
      .where(eq(audienceSegmentTriggers.id, trig.id));

    logger.info(TAG, `Trigger ${trig.id} (${trig.eventType}) → flow ${trig.flowKind}:${trig.flowId} dispatched for ${ids.length} customer(s)`);
  }
}

/**
 * Frys et segment — bevarer eksisterende medlemskap og hopper over
 * fremtidige recompute-kjøringer. Kalles fra admin "Frys segment"-knappen.
 */
export async function freezeSegment(segmentId: string): Promise<void> {
  await db
    .update(audienceSegments)
    .set({
      computationMode: "frozen",
      frozenAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(audienceSegments.id, segmentId));
}

/**
 * Tin opp et frosset segment. Setter modus tilbake til 'materialized'
 * (rimelig default — segmentet hadde tidligere materialiserte medlemmer).
 */
export async function unfreezeSegment(segmentId: string, mode: "live" | "cached" | "materialized" = "materialized"): Promise<void> {
  await db
    .update(audienceSegments)
    .set({
      computationMode: mode,
      frozenAt: null,
      updatedAt: new Date(),
    })
    .where(eq(audienceSegments.id, segmentId));
}

/**
 * Hent segmenter som er "due" for en given refresh-frekvens. Kalles fra
 * scheduler-jobben.
 *
 * Eligible-betingelser:
 *   - is_active = true
 *   - computation_mode in ('cached','materialized')
 *   - refresh_schedule = ønsket frekvens (eller 'realtime' som vi også tar i hourly-vinduet for å være sikker)
 *   - last_computed_at NULL eller eldre enn vinduet (slipper dobbelt-kjøring)
 */
export async function listSegmentsDueForRecompute(refreshSchedule: "hourly" | "daily" | "realtime"): Promise<Array<{ id: string }>> {
  const intervalSql =
    refreshSchedule === "hourly"
      ? sql`interval '55 minutes'`
      : refreshSchedule === "daily"
      ? sql`interval '23 hours'`
      : sql`interval '5 minutes'`;

  const rows = await db.execute(sql`
    SELECT id FROM audience_segments
    WHERE is_active = true
      AND computation_mode IN ('cached','materialized')
      AND refresh_schedule = ${refreshSchedule}
      AND (last_computed_at IS NULL OR last_computed_at < NOW() - ${intervalSql})
    ORDER BY COALESCE(last_computed_at, '1970-01-01'::timestamp) ASC
    LIMIT 200
  `);
  return ((rows as any).rows ?? rows) as Array<{ id: string }>;
}
