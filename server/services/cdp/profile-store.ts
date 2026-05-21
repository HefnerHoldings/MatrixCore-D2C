// Task #2300 — Unified Customer Profile read-model.
//
// Returnerer profil + identifiers + timeline (siste N events) + segmenter
// pr. profilId. Følger merged_into_id-pekere så caller alltid får
// overlevende profil.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import {
  unifiedProfiles,
  identityLinks,
  cdpEvents,
  cdpSegments,
  cdpSegmentMemberships,
  cdpPredictions,
  identityMergeLog,
  type UnifiedProfile,
  type IdentityLink,
  type CdpEvent,
  type CdpSegment,
  type CdpPrediction,
  type IdentityMergeLog,
} from "@shared/schema";
import { resolveSurvivor } from "./identity-resolver";
import { getComputedTraits } from "./computed-traits";
import type { ComputedTraits } from "@shared/contracts/cdp-activation";

export interface UnifiedProfileView {
  profile: UnifiedProfile;
  identifiers: IdentityLink[];
  timeline: CdpEvent[];
  segments: Pick<CdpSegment, "id" | "name">[];
  predictions: CdpPrediction[];
  mergeLog: IdentityMergeLog[];
  // Task #3014 — Computed Traits eksponeres som en del av Unified
  // Profile-kontrakten slik at alle aktiverings-konsumenter (storefront,
  // e-post, push, ads) får samme bilde uten å rope traits-endepunktet
  // separat. Null hvis profilen ikke har en koblet customer-id.
  computedTraits: ComputedTraits | null;
}

export async function getUnifiedProfile(
  profileId: string,
  opts: { timelineLimit?: number } = {},
): Promise<UnifiedProfileView | null> {
  const survivor = await resolveSurvivor(profileId);
  if (!survivor) return null;

  const [identifiers, timeline, segments, predictions, mergeLog] = await Promise.all([
    db
      .select()
      .from(identityLinks)
      .where(sql`${identityLinks.profileId} = ${survivor.id}`)
      .orderBy(sql`${identityLinks.linkedAt} DESC`),
    db
      .select()
      .from(cdpEvents)
      .where(sql`${cdpEvents.profileId} = ${survivor.id}`)
      .orderBy(sql`${cdpEvents.occurredAt} DESC`)
      .limit(opts.timelineLimit ?? 100),
    db
      .select({ id: cdpSegments.id, name: cdpSegments.name })
      .from(cdpSegmentMemberships)
      .innerJoin(cdpSegments, sql`${cdpSegments.id} = ${cdpSegmentMemberships.segmentId}`)
      .where(sql`${cdpSegmentMemberships.profileId} = ${survivor.id}`),
    db
      .select()
      .from(cdpPredictions)
      .where(sql`${cdpPredictions.profileId} = ${survivor.id}`)
      .orderBy(sql`${cdpPredictions.model}`),
    db
      .select()
      .from(identityMergeLog)
      .where(sql`${identityMergeLog.survivingProfileId} = ${survivor.id} OR ${identityMergeLog.mergedProfileId} = ${survivor.id}`)
      .orderBy(sql`${identityMergeLog.mergedAt} DESC`)
      .limit(50),
  ]);

  let computedTraits: ComputedTraits | null = null;
  if (survivor.customerId) {
    try {
      computedTraits = await getComputedTraits(survivor.customerId);
    } catch {
      computedTraits = null;
    }
  }

  return { profile: survivor, identifiers, timeline, segments, predictions, mergeLog, computedTraits };
}

export interface ProfileSearchOpts {
  q?: string;
  tenantId?: string | null;
  limit?: number;
  offset?: number;
}

export async function searchProfiles(opts: ProfileSearchOpts): Promise<UnifiedProfile[]> {
  const limit = Math.min(opts.limit ?? 50, 200);
  const offset = opts.offset ?? 0;
  const q = opts.q?.trim() ?? "";
  const where: ReturnType<typeof sql>[] = [sql`${unifiedProfiles.mergedIntoId} IS NULL`];
  if (opts.tenantId) where.push(sql`${unifiedProfiles.tenantId} = ${opts.tenantId}`);
  if (q) {
    const like = `%${q.toLowerCase()}%`;
    where.push(sql`(
      LOWER(${unifiedProfiles.primaryEmail}) LIKE ${like}
      OR ${unifiedProfiles.primaryPhone} LIKE ${`%${q}%`}
      OR LOWER(COALESCE(${unifiedProfiles.firstName}, '') || ' ' || COALESCE(${unifiedProfiles.lastName}, '')) LIKE ${like}
    )`);
  }
  const rows = await db
    .select()
    .from(unifiedProfiles)
    .where(sql.join(where, sql` AND `))
    .orderBy(sql`${unifiedProfiles.lastSeenAt} DESC`)
    .limit(limit)
    .offset(offset);
  return rows;
}
