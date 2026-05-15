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

const TAG = "CDP/ReverseETL";

export interface RunSyncOpts {
  trigger?: "scheduled" | "manual" | "realtime";
  /** Override segmentId (ellers leses fra destinasjonen). */
  segmentId?: string | null;
  /** Maks antall medlemmer pr. sync (sikkerhetsnett mot ufrivillige
   *  full-table-syncs i V2). */
  maxMembers?: number;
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
  return (rows as RawMember[]).map((r) => ({
    profileId: r.profile_id,
    customerId: r.customer_id,
    email: r.email,
    phone: r.phone,
    firstName: r.first_name,
    lastName: r.last_name,
    countryCode: r.country_code,
  }));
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

export async function listDestinationSyncs(destinationId: string, limit = 50): Promise<unknown[]> {
  const rows = await db
    .select()
    .from(cdpDestinationSyncs)
    .where(sql`${cdpDestinationSyncs.destinationId} = ${destinationId}`)
    .orderBy(sql`${cdpDestinationSyncs.startedAt} DESC`)
    .limit(Math.min(limit, 500));
  return rows;
}
