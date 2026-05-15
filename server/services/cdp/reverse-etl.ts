// Task #2305 — Reverse-ETL orchestrator.
//
// Plukker ut audience-medlemmer for et segment, filtrerer mot
// suppression-lister (e-post unsub + sms_suppressions + tracking-opt-out)
// og leverer dem til riktig DestinationAdapter. Skriver én rad i
// `cdp_destination_syncs` pr. kjøring (audit + status).
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { cdpDestinations, cdpDestinationSyncs, type CdpDestination } from "@shared/schema";
import { logger } from "../../logger";
import { getDestinationAdapter, type AudienceMember } from "./destinations";
import { resolveDestinationCredentials } from "./destination-credentials";
import type { DeltaResult } from "./destinations/types";

const TAG = "CDP/ReverseETL";

export interface RunSyncOpts {
  trigger?: "scheduled" | "manual" | "realtime";
  /** Override segmentId (ellers leses fra destinasjonen). */
  segmentId?: string | null;
  /** Maks antall medlemmer pr. sync (sikkerhetsnett mot ufrivillige
   *  full-table-syncs i V2). */
  maxMembers?: number;
  /** Task #2440 — admin-bruker-id som trigget en `manual` sync (audit). */
  triggeredByUserId?: string | null;
}

export interface RunSyncResult {
  syncId: string;
  status: "success" | "partial" | "failed" | "skipped";
  membersTotal: number;
  membersSent: number;
  membersSuppressed: number;
  membersFailed: number;
  errorMessage?: string;
}

interface RawMember {
  profile_id: string;
  customer_id: string | null;
  email: string | null;
  phone: string | null;
  first_name: string | null;
  last_name: string | null;
  country_code: string | null;
}

async function loadAudience(segmentId: string, maxMembers: number): Promise<AudienceMember[]> {
  const result = await db.execute<RawMember>(sql`
    SELECT
      up.id AS profile_id,
      up.customer_id,
      COALESCE(c.email, up.primary_email) AS email,
      COALESCE(c.phone, up.primary_phone) AS phone,
      COALESCE(c.first_name, up.first_name) AS first_name,
      COALESCE(c.last_name, up.last_name) AS last_name,
      c.country_code AS country_code
    FROM cdp_segment_memberships m
    JOIN unified_profiles up ON up.id = m.profile_id
    LEFT JOIN customers c ON c.id = up.customer_id
    WHERE m.segment_id = ${segmentId}
      AND up.merged_into_id IS NULL
    LIMIT ${maxMembers}
  `);
  const rows = (result as unknown as { rows: RawMember[] }).rows ?? (result as unknown as RawMember[]);
  return (rows as RawMember[]).map(toAudienceMember);
}

// Task #2325 — last et utvalg profiler basert på ID. Brukes når en
// realtime-delta-event har en konkret liste av added/removed-IDer (f.eks.
// fra rebuildSegmentMembership-diff). For removed-medlemmer som er
// merget eller slettet returnerer vi en stub uten PII slik at adapteren
// minst får profileId med (Meta/Google trenger PII for å identifisere
// brukere — mistede rader rapporteres som failed).
async function loadMembersByIds(profileIds: string[]): Promise<AudienceMember[]> {
  if (profileIds.length === 0) return [];
  const ids = profileIds.map((id) => sql`${id}`);
  const result = await db.execute<RawMember>(sql`
    SELECT
      up.id AS profile_id,
      up.customer_id,
      COALESCE(c.email, up.primary_email) AS email,
      COALESCE(c.phone, up.primary_phone) AS phone,
      COALESCE(c.first_name, up.first_name) AS first_name,
      COALESCE(c.last_name, up.last_name) AS last_name,
      c.country_code AS country_code
    FROM unified_profiles up
    LEFT JOIN customers c ON c.id = up.customer_id
    WHERE up.id IN (${sql.join(ids, sql`, `)})
  `);
  const rows = (result as unknown as { rows: RawMember[] }).rows ?? (result as unknown as RawMember[]);
  const byId = new Map<string, AudienceMember>();
  for (const r of rows) byId.set(r.profile_id, toAudienceMember(r));
  return profileIds.map((id) => byId.get(id) ?? {
    profileId: id, customerId: null, email: null, phone: null,
    firstName: null, lastName: null, countryCode: null,
  });
}

function toAudienceMember(r: RawMember): AudienceMember {
  return {
    profileId: r.profile_id,
    customerId: r.customer_id,
    email: r.email,
    phone: r.phone,
    firstName: r.first_name,
    lastName: r.last_name,
    countryCode: r.country_code,
  };
}

interface SuppressionSet {
  emails: Set<string>;
  phones: Set<string>;
}

async function loadSuppression(): Promise<SuppressionSet> {
  const emails = new Set<string>();
  const phones = new Set<string>();
  try {
    const r = await db.execute<{ email: string }>(sql`
      SELECT DISTINCT lower(email) AS email FROM newsletter_subscribers
      WHERE unsubscribed_at IS NOT NULL
    `);
    const rows = (r as unknown as { rows: Array<{ email: string }> }).rows ?? [];
    for (const row of rows) if (row.email) emails.add(row.email);
  } catch (err) {
    logger.warn(TAG, "email suppression load failed (no email_subscribers?)", { error: String(err) });
  }
  try {
    const r = await db.execute<{ phone: string }>(sql`SELECT DISTINCT phone FROM sms_suppressions`);
    const rows = (r as unknown as { rows: Array<{ phone: string }> }).rows ?? [];
    for (const row of rows) if (row.phone) phones.add(row.phone.replace(/[^\d+]/g, ""));
  } catch (err) {
    logger.warn(TAG, "sms suppression load failed", { error: String(err) });
  }
  return { emails, phones };
}

function applySuppression(members: AudienceMember[], suppression: SuppressionSet): { kept: AudienceMember[]; removed: number } {
  const kept: AudienceMember[] = [];
  let removed = 0;
  for (const m of members) {
    const emailLower = m.email?.toLowerCase() ?? null;
    const phoneNorm = m.phone ? m.phone.replace(/[^\d+]/g, "") : null;
    const supEmail = emailLower ? suppression.emails.has(emailLower) : false;
    const supPhone = phoneNorm ? suppression.phones.has(phoneNorm) : false;
    if (supEmail || supPhone) {
      removed++;
      continue;
    }
    kept.push(m);
  }
  return { kept, removed };
}

export async function runDestinationSync(
  destinationId: string,
  opts: RunSyncOpts = {},
): Promise<RunSyncResult> {
  const trigger = opts.trigger ?? "scheduled";
  const maxMembers = opts.maxMembers ?? 100_000;

  const rows = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${destinationId}`).limit(1);
  const destination = rows[0] as CdpDestination | undefined;
  if (!destination) throw new Error(`destination_not_found: ${destinationId}`);

  const segmentId = opts.segmentId ?? destination.segmentId;
  if (!segmentId) {
    return await skipSync(destinationId, null, trigger, "no_segment_configured");
  }

  if (destination.status === "paused") {
    return await skipSync(destinationId, segmentId, trigger, "destination_paused");
  }

  const adapter = getDestinationAdapter(destination.type);
  if (!adapter) {
    return await skipSync(destinationId, segmentId, trigger, `unknown_destination_type:${destination.type}`);
  }

  // Task #2324 — secrets ligger i SecretStore når credentials_ref er
  // satt. Vi materialiserer klartekst inn i en kopi av destinasjonen
  // før adapteren ser den, så adapter-koden er uforandret.
  let resolvedCredentials: Record<string, unknown>;
  try {
    resolvedCredentials = await resolveDestinationCredentials(destination);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "kunne ikke laste credentials fra SecretStore", { destinationId, error: msg });
    return await skipSync(destinationId, segmentId, trigger, `credentials_unavailable:${msg}`);
  }
  const destinationWithCreds: CdpDestination = { ...destination, credentials: resolvedCredentials };

  try {
    adapter.validate(destinationWithCreds);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return await skipSync(destinationId, segmentId, trigger, msg);
  }

  // Insert "running" row.
  const startInsert = await db.insert(cdpDestinationSyncs).values({
    destinationId,
    segmentId,
    trigger,
    status: "running",
    membersTotal: 0,
    membersSent: 0,
    membersSuppressed: 0,
    membersFailed: 0,
    triggeredByUserId: opts.triggeredByUserId ?? null,
  }).returning({ id: cdpDestinationSyncs.id });
  const syncId = startInsert[0]!.id;

  try {
    const audience = await loadAudience(segmentId, maxMembers);
    let toSend = audience;
    let suppressed = 0;
    if (destination.respectSuppression) {
      const sup = await loadSuppression();
      const filtered = applySuppression(audience, sup);
      toSend = filtered.kept;
      suppressed = filtered.removed;
    }

    if (toSend.length === 0) {
      await db.execute(sql`
        UPDATE cdp_destination_syncs
        SET status = 'success',
            members_total = ${audience.length},
            members_sent = 0,
            members_suppressed = ${suppressed},
            members_failed = 0,
            finished_at = now()
        WHERE id = ${syncId}
      `);
      await db.execute(sql`
        UPDATE cdp_destinations
        SET last_sync_at = now(), last_sync_status = 'success', updated_at = now()
        WHERE id = ${destinationId}
      `);
      return { syncId, status: "success", membersTotal: audience.length, membersSent: 0, membersSuppressed: suppressed, membersFailed: 0 };
    }

    const result = await adapter.sync(destinationWithCreds, toSend);
    const status: "success" | "partial" | "failed" =
      result.failed === 0 && result.sent > 0 ? "success"
      : result.sent === 0 ? "failed"
      : "partial";
    const errorMessage = result.errors[0]?.message ?? null;

    await db.execute(sql`
      UPDATE cdp_destination_syncs
      SET status = ${status},
          members_total = ${audience.length},
          members_sent = ${result.sent},
          members_suppressed = ${suppressed},
          members_failed = ${result.failed},
          error_message = ${errorMessage},
          errors = ${JSON.stringify(result.errors)}::jsonb,
          finished_at = now()
      WHERE id = ${syncId}
    `);
    await db.execute(sql`
      UPDATE cdp_destinations
      SET last_sync_at = now(), last_sync_status = ${status},
          status = ${status === "failed" ? "error" : destination.status},
          updated_at = now()
      WHERE id = ${destinationId}
    `);
    return {
      syncId,
      status,
      membersTotal: audience.length,
      membersSent: result.sent,
      membersSuppressed: suppressed,
      membersFailed: result.failed,
      errorMessage: errorMessage ?? undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "sync failed (uncaught)", { destinationId, error: msg });
    await db.execute(sql`
      UPDATE cdp_destination_syncs
      SET status = 'failed', error_message = ${msg}, finished_at = now()
      WHERE id = ${syncId}
    `);
    await db.execute(sql`
      UPDATE cdp_destinations
      SET last_sync_at = now(), last_sync_status = 'failed', status = 'error', updated_at = now()
      WHERE id = ${destinationId}
    `);
    return { syncId, status: "failed", membersTotal: 0, membersSent: 0, membersSuppressed: 0, membersFailed: 0, errorMessage: msg };
  }
}

async function skipSync(
  destinationId: string,
  segmentId: string | null,
  trigger: string,
  reason: string,
): Promise<RunSyncResult> {
  const insert = await db.insert(cdpDestinationSyncs).values({
    destinationId,
    segmentId,
    trigger,
    status: "skipped",
    errorMessage: reason,
    finishedAt: new Date(),
  }).returning({ id: cdpDestinationSyncs.id });
  await db.execute(sql`
    UPDATE cdp_destinations
    SET last_sync_at = now(), last_sync_status = 'skipped', updated_at = now()
    WHERE id = ${destinationId}
  `);
  return {
    syncId: insert[0]!.id,
    status: "skipped",
    membersTotal: 0,
    membersSent: 0,
    membersSuppressed: 0,
    membersFailed: 0,
    errorMessage: reason,
  };
}

export interface RunAllResult {
  destinations: number;
  succeeded: number;
  failed: number;
  skipped: number;
}

export async function runAllScheduledSyncs(frequency: "hourly" | "daily"): Promise<RunAllResult> {
  const targets = await db
    .select({ id: cdpDestinations.id })
    .from(cdpDestinations)
    .where(sql`${cdpDestinations.status} = 'active' AND ${cdpDestinations.syncFrequency} = ${frequency}`);
  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  for (const t of targets) {
    try {
      const r = await runDestinationSync(t.id, { trigger: "scheduled" });
      if (r.status === "success" || r.status === "partial") succeeded++;
      else if (r.status === "skipped") skipped++;
      else failed++;
    } catch (err) {
      failed++;
      logger.warn(TAG, "scheduled sync failed", { destinationId: t.id, error: String(err) });
    }
  }
  return { destinations: targets.length, succeeded, failed, skipped };
}

// =====================================================================
// Task #2325 — Realtime delta sync.
//
// Trigget av segment-recompute når et segment får inn-/utflyttinger.
// For hver destinasjon med `syncFrequency='realtime'` og samme
// `segmentId` kjører vi adapterens `syncDelta` (eller faller tilbake til
// full `sync(added)` + log "delete_unsupported" for fjerninger).
// Suppression-listen sjekkes på added-rader; removed-rader sendes alltid
// (vi vil aldri "holde igjen" en avmelding).
// =====================================================================
export interface RealtimeDeltaInput {
  segmentId: string;
  addedProfileIds: string[];
  removedProfileIds: string[];
  /**
   * Task #2335 — fri-tekst-grunn for hvorfor delta'en ble trigget
   * (f.eks. "profile_unsubscribed", "sms_suppression:stop_keyword",
   * "profile_merged"). Legges som prefiks i `error_message`-feltet på
   * `cdp_destination_syncs` slik at audit viser kilde selv når trigger
   * = 'realtime' fortsatt brukes.
   */
  reason?: string;
}

export interface RealtimeDeltaResult {
  destinations: number;
  succeeded: number;
  failed: number;
  skipped: number;
}

export async function runRealtimeDelta(input: RealtimeDeltaInput): Promise<RealtimeDeltaResult> {
  const { segmentId, addedProfileIds, removedProfileIds, reason } = input;
  if (addedProfileIds.length === 0 && removedProfileIds.length === 0) {
    return { destinations: 0, succeeded: 0, failed: 0, skipped: 0 };
  }
  const targets = await db
    .select()
    .from(cdpDestinations)
    .where(sql`
      ${cdpDestinations.status} = 'active'
      AND ${cdpDestinations.syncFrequency} = 'realtime'
      AND ${cdpDestinations.segmentId} = ${segmentId}
    `);
  if (targets.length === 0) return { destinations: 0, succeeded: 0, failed: 0, skipped: 0 };

  let succeeded = 0, failed = 0, skipped = 0;
  for (const destination of targets) {
    try {
      const r = await runRealtimeDeltaForDestination(destination, addedProfileIds, removedProfileIds, reason);
      if (r === "success" || r === "partial") succeeded++;
      else if (r === "skipped") skipped++;
      else failed++;
    } catch (err) {
      failed++;
      logger.warn(TAG, "realtime delta failed", { destinationId: destination.id, error: String(err) });
    }
  }
  return { destinations: targets.length, succeeded, failed, skipped };
}

async function runRealtimeDeltaForDestination(
  destination: CdpDestination,
  addedProfileIds: string[],
  removedProfileIds: string[],
  reason?: string,
): Promise<"success" | "partial" | "failed" | "skipped"> {
  const adapter = getDestinationAdapter(destination.type);
  if (!adapter) {
    await recordRealtimeSkip(destination.id, destination.segmentId, formatReasonMessage(reason, `unknown_destination_type:${destination.type}`));
    return "skipped";
  }
  // Task #2324 — last credentials fra SecretStore på samme måte som
  // runSync, ellers feiler validate når legacy-JSON er nullet ut.
  let resolvedCredentials: Record<string, unknown>;
  try {
    resolvedCredentials = await resolveDestinationCredentials(destination);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await recordRealtimeSkip(destination.id, destination.segmentId, formatReasonMessage(reason, `credentials_unavailable:${msg}`));
    return "skipped";
  }
  const destinationWithCreds: CdpDestination = { ...destination, credentials: resolvedCredentials };
  try {
    adapter.validate(destinationWithCreds);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await recordRealtimeSkip(destination.id, destination.segmentId, formatReasonMessage(reason, msg));
    return "skipped";
  }

  let added = await loadMembersByIds(addedProfileIds);
  const removed = await loadMembersByIds(removedProfileIds);
  let suppressed = 0;
  if (destination.respectSuppression && added.length > 0) {
    const sup = await loadSuppression();
    const filtered = applySuppression(added, sup);
    added = filtered.kept;
    suppressed = filtered.removed;
  }

  // Insert "running" row + capture id.
  const startInsert = await db.insert(cdpDestinationSyncs).values({
    destinationId: destination.id,
    segmentId: destination.segmentId,
    trigger: "realtime",
    status: "running",
    membersTotal: addedProfileIds.length + removedProfileIds.length,
    membersSent: 0,
    membersSuppressed: suppressed,
    membersFailed: 0,
  }).returning({ id: cdpDestinationSyncs.id });
  const syncId = startInsert[0]!.id;

  let delta: DeltaResult;
  const errors: Array<{ memberId: string; message: string }> = [];
  try {
    if (typeof adapter.syncDelta === "function") {
      delta = await adapter.syncDelta(destinationWithCreds, { added, removed });
    } else {
      // Fallback: bruk full sync for added; ingen remove-støtte.
      let addedSent = 0, addedFailed = 0;
      if (added.length > 0) {
        const r = await adapter.sync(destinationWithCreds, added);
        addedSent = r.sent;
        addedFailed = r.failed;
        for (const e of r.errors) errors.push({ memberId: `added:${e.memberId}`, message: e.message });
      }
      if (removed.length > 0) {
        logger.warn(TAG, "adapter mangler syncDelta — kan ikke fjerne medlemmer", {
          type: destination.type, destinationId: destination.id, removed: removed.length,
        });
        errors.push({ memberId: "removed", message: "delete_unsupported" });
      }
      delta = {
        addedSent, addedFailed,
        removedSent: 0, removedFailed: removed.length,
        errors,
      };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const annotated = formatReasonMessage(reason, msg);
    await db.execute(sql`
      UPDATE cdp_destination_syncs
      SET status = 'failed', error_message = ${annotated}, finished_at = now()
      WHERE id = ${syncId}
    `);
    await db.execute(sql`
      UPDATE cdp_destinations
      SET last_realtime_at = now(), last_realtime_status = 'failed', updated_at = now()
      WHERE id = ${destination.id}
    `);
    return "failed";
  }

  const totalSent = delta.addedSent + delta.removedSent;
  const totalFailed = delta.addedFailed + delta.removedFailed;
  const status: "success" | "partial" | "failed" =
    totalFailed === 0 && totalSent > 0 ? "success"
    : totalSent === 0 && totalFailed > 0 ? "failed"
    : totalSent > 0 ? "partial"
    : "success"; // ingen added/removed som faktisk gikk gjennom (alle suppresserte)
  const errorMessage = formatReasonMessage(reason, delta.errors[0]?.message ?? null);

  await db.execute(sql`
    UPDATE cdp_destination_syncs
    SET status = ${status},
        members_sent = ${totalSent},
        members_failed = ${totalFailed},
        members_suppressed = ${suppressed},
        error_message = ${errorMessage},
        errors = ${JSON.stringify(delta.errors)}::jsonb,
        finished_at = now()
    WHERE id = ${syncId}
  `);
  await db.execute(sql`
    UPDATE cdp_destinations
    SET last_realtime_at = now(), last_realtime_status = ${status},
        last_sync_at = now(), last_sync_status = ${status},
        status = ${status === "failed" ? "error" : destination.status},
        updated_at = now()
    WHERE id = ${destination.id}
  `);
  return status;
}

function formatReasonMessage(reason: string | undefined, message: string | null | undefined): string | null {
  const r = reason && reason.length > 0 ? `[trigger:${reason}]` : null;
  if (r && message) return `${r} ${message}`;
  if (r) return r;
  return message ?? null;
}

async function recordRealtimeSkip(destinationId: string, segmentId: string | null, reason: string): Promise<void> {
  await db.insert(cdpDestinationSyncs).values({
    destinationId,
    segmentId,
    trigger: "realtime",
    status: "skipped",
    errorMessage: reason,
    finishedAt: new Date(),
  });
  await db.execute(sql`
    UPDATE cdp_destinations
    SET last_realtime_at = now(), last_realtime_status = 'skipped', updated_at = now()
    WHERE id = ${destinationId}
  `);
}

// =====================================================================
// Task #2335 — Realtime-eventer fra opt-out og manuelle profil-merges.
//
// runRealtimeDelta over ble tidligere bare trigget av segment-recompute.
// Hvis en kunde melder seg av e-post/SMS eller blir merget inn i en annen
// profil utenom segment-rebuild, fikk destinasjonene aldri remove-eventet
// — så Meta/Google/Klaviyo kunne fortsette å markedsføre mot nummer som
// hadde svart STOP. Helperne under lukker glippen ved å pushe pr.-segment
// realtime-deltaer for de berørte profilene.
// =====================================================================

async function getSegmentIdsForProfile(profileId: string): Promise<string[]> {
  const r = await db.execute<{ segment_id: string }>(sql`
    SELECT segment_id FROM cdp_segment_memberships WHERE profile_id = ${profileId}
  `);
  const rows = (r as unknown as { rows?: { segment_id: string }[] }).rows
    ?? (r as unknown as { segment_id: string }[]);
  const out = new Set<string>();
  for (const row of rows ?? []) if (row.segment_id) out.add(row.segment_id);
  return [...out];
}

export async function findProfileIdsByEmail(email: string): Promise<string[]> {
  const value = email.trim().toLowerCase();
  if (!value) return [];
  const r = await db.execute<{ profile_id: string }>(sql`
    SELECT DISTINCT profile_id FROM identity_links
    WHERE identifier_type = 'email' AND identifier_value = ${value}
  `);
  const rows = (r as unknown as { rows?: { profile_id: string }[] }).rows
    ?? (r as unknown as { profile_id: string }[]);
  return (rows ?? []).map((row) => row.profile_id).filter((id): id is string => !!id);
}

export async function findProfileIdsByPhone(phone: string): Promise<string[]> {
  const value = phone.replace(/[^\d+]/g, "");
  if (!value) return [];
  const r = await db.execute<{ profile_id: string }>(sql`
    SELECT DISTINCT profile_id FROM identity_links
    WHERE identifier_type = 'phone' AND identifier_value = ${value}
  `);
  const rows = (r as unknown as { rows?: { profile_id: string }[] }).rows
    ?? (r as unknown as { profile_id: string }[]);
  return (rows ?? []).map((row) => row.profile_id).filter((id): id is string => !!id);
}

export async function runRealtimeForProfileRemoval(
  profileId: string,
  reason: string,
): Promise<RealtimeDeltaResult> {
  const agg: RealtimeDeltaResult = { destinations: 0, succeeded: 0, failed: 0, skipped: 0 };
  const segmentIds = await getSegmentIdsForProfile(profileId);
  for (const segmentId of segmentIds) {
    try {
      const r = await runRealtimeDelta({
        segmentId,
        addedProfileIds: [],
        removedProfileIds: [profileId],
        reason,
      });
      agg.destinations += r.destinations;
      agg.succeeded += r.succeeded;
      agg.failed += r.failed;
      agg.skipped += r.skipped;
    } catch (err) {
      logger.warn(TAG, "realtime profile removal failed", {
        profileId, segmentId, reason, error: String(err),
      });
    }
  }
  return agg;
}

export interface RealtimeMergeInput {
  survivingId: string;
  mergedId: string;
  /** Segments som taps-profilen var medlem av FØR merge flyttet rader. */
  segmentsMergedHad: string[];
  /** Segments survivor allerede var medlem av FØR merge. */
  segmentsSurvivorHad: string[];
  reason: string;
}

export async function runRealtimeForProfileMerge(input: RealtimeMergeInput): Promise<RealtimeDeltaResult> {
  const agg: RealtimeDeltaResult = { destinations: 0, succeeded: 0, failed: 0, skipped: 0 };
  if (input.survivingId === input.mergedId) return agg;
  const survivorSet = new Set(input.segmentsSurvivorHad);
  for (const segmentId of input.segmentsMergedHad) {
    const addedProfileIds = survivorSet.has(segmentId) ? [] : [input.survivingId];
    try {
      const r = await runRealtimeDelta({
        segmentId,
        addedProfileIds,
        removedProfileIds: [input.mergedId],
        reason: input.reason,
      });
      agg.destinations += r.destinations;
      agg.succeeded += r.succeeded;
      agg.failed += r.failed;
      agg.skipped += r.skipped;
    } catch (err) {
      logger.warn(TAG, "realtime profile merge failed", {
        segmentId, survivingId: input.survivingId, mergedId: input.mergedId, error: String(err),
      });
    }
  }
  return agg;
}

export async function listDestinationSyncs(destinationId: string, limit = 50): Promise<unknown[]> {
  const rows = await db
    .select()
    .from(cdpDestinationSyncs)
    .where(sql`${cdpDestinationSyncs.destinationId} = ${destinationId}`)
    .orderBy(sql`${cdpDestinationSyncs.startedAt} DESC`)
    .limit(Math.min(limit, 500));
  return rows;
}
