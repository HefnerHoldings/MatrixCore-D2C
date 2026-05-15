// Task #2300 — Deterministisk identity-resolver.
//
// Slår opp eksisterende profil basert på e-post / telefon / anonymous_id /
// customer_id INNENFOR samme tenant. Oppretter ny profil ellers. Merger
// to profiler hvis et nytt identifier knytter dem sammen.
//
// V1 er KUN deterministisk — samme normaliserte e-post eller telefon
// (innen samme tenant) ⇒ samme profil. Probabilistisk merging kommer i
// V2 (per-tenant opt-in).
//
// SIKKERHET: Alle oppslag scopes på `tenant_id`. To ulike tenanter med
// samme e-post må aldri ende opp i samme unified profile. NULL tenant
// representeres som sentinelen "__null__" i DB (NULL-er regnes ikke som
// like i Postgres unique-indekser, så vi trenger en konkret verdi).
import { sql } from "drizzle-orm";
import { db } from "../../db";
import {
  unifiedProfiles,
  identityLinks,
  identityMergeLog,
  type UnifiedProfile,
  type IdentityLinkType,
} from "@shared/schema";
import { logger } from "../../logger";
import { runRealtimeForProfileMerge } from "./reverse-etl";

const NULL_TENANT = "__null__";

export interface IdentifyInput {
  tenantId?: string | null;
  frontId?: string | null;
  anonymousId?: string | null;
  email?: string | null;
  phone?: string | null;
  customerId?: string | null;
  traits?: Record<string, unknown>;
  firstName?: string | null;
  lastName?: string | null;
}

export interface ResolvedProfile {
  profile: UnifiedProfile;
  created: boolean;
  merged: boolean;
}

function tenantKey(tenantId: string | null | undefined): string {
  return tenantId && tenantId.length > 0 ? tenantId : NULL_TENANT;
}

function normalizeEmail(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed || null;
}

function normalizePhone(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.replace(/[^\d+]/g, "");
  return cleaned || null;
}

function normalizeAnon(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed || null;
}

interface IdentifierTuple {
  type: IdentityLinkType;
  value: string;
}

function buildIdentifiers(input: IdentifyInput): IdentifierTuple[] {
  const out: IdentifierTuple[] = [];
  const email = normalizeEmail(input.email);
  if (email) out.push({ type: "email", value: email });
  const phone = normalizePhone(input.phone);
  if (phone) out.push({ type: "phone", value: phone });
  const anon = normalizeAnon(input.anonymousId);
  if (anon) out.push({ type: "anonymous_id", value: anon });
  if (input.customerId) out.push({ type: "customer_id", value: input.customerId });
  return out;
}

async function findProfilesByIdentifiers(
  tenantId: string,
  idents: IdentifierTuple[],
): Promise<string[]> {
  if (idents.length === 0) return [];
  const rows = await db
    .select({ profileId: identityLinks.profileId })
    .from(identityLinks)
    .where(
      sql`${identityLinks.tenantId} = ${tenantId} AND (${sql.join(
        idents.map((i) => sql`(${identityLinks.identifierType} = ${i.type} AND ${identityLinks.identifierValue} = ${i.value})`),
        sql` OR `,
      )})`,
    );
  const ids = new Set<string>();
  for (const r of rows) ids.add(r.profileId);
  return [...ids];
}

async function loadProfile(id: string): Promise<UnifiedProfile | null> {
  const rows = await db
    .select()
    .from(unifiedProfiles)
    .where(sql`${unifiedProfiles.id} = ${id}`)
    .limit(1);
  return rows[0] ?? null;
}

export async function resolveSurvivor(profileId: string): Promise<UnifiedProfile | null> {
  let current = await loadProfile(profileId);
  let hops = 0;
  while (current && current.mergedIntoId && hops < 10) {
    current = await loadProfile(current.mergedIntoId);
    hops++;
  }
  return current;
}

async function mergeProfiles(
  survivingId: string,
  mergedId: string,
  reason: string,
  source: string,
  byUserId?: string | null,
): Promise<void> {
  if (survivingId === mergedId) return;
  const surviving = await loadProfile(survivingId);
  const merged = await loadProfile(mergedId);
  if (!merged || !surviving) return;
  // Tenant-isolasjon — aldri merge på tvers av tenanter.
  if ((surviving.tenantId ?? null) !== (merged.tenantId ?? null)) {
    logger.warn("CDP", "Refusing cross-tenant merge", {
      survivingId, mergedId,
      survivingTenant: surviving.tenantId, mergedTenant: merged.tenantId,
    });
    return;
  }

  // Task #2335 — fang segment-medlemskap FØR vi flytter radene, så vi kan
  // pushe realtime-delta til destinasjonene etter at merge er commited.
  const segmentRowsBefore = await db.execute<{ profile_id: string; segment_id: string }>(sql`
    SELECT profile_id, segment_id FROM cdp_segment_memberships
    WHERE profile_id = ${mergedId} OR profile_id = ${survivingId}
  `);
  const segRows = (segmentRowsBefore as unknown as { rows?: { profile_id: string; segment_id: string }[] }).rows
    ?? (segmentRowsBefore as unknown as { profile_id: string; segment_id: string }[]);
  const segmentsMergedHad: string[] = [];
  const segmentsSurvivorHad: string[] = [];
  for (const row of segRows ?? []) {
    if (row.profile_id === mergedId) segmentsMergedHad.push(row.segment_id);
    else if (row.profile_id === survivingId) segmentsSurvivorHad.push(row.segment_id);
  }

  await db.execute(sql`
    UPDATE identity_links SET profile_id = ${survivingId} WHERE profile_id = ${mergedId}
  `);
  await db.execute(sql`
    UPDATE cdp_events SET profile_id = ${survivingId} WHERE profile_id = ${mergedId}
  `);
  await db.execute(sql`
    DELETE FROM cdp_segment_memberships
    WHERE profile_id = ${mergedId}
      AND segment_id IN (SELECT segment_id FROM cdp_segment_memberships WHERE profile_id = ${survivingId})
  `);
  await db.execute(sql`
    UPDATE cdp_segment_memberships SET profile_id = ${survivingId} WHERE profile_id = ${mergedId}
  `);
  await db.execute(sql`
    UPDATE unified_profiles
    SET merged_into_id = ${survivingId}, updated_at = now()
    WHERE id = ${mergedId}
  `);
  await db.execute(sql`
    UPDATE unified_profiles
    SET version = version + 1, updated_at = now()
    WHERE id = ${survivingId}
  `);
  await db.insert(identityMergeLog).values({
    survivingProfileId: survivingId,
    mergedProfileId: mergedId,
    reason,
    source,
    mergedByUserId: byUserId ?? null,
    snapshot: merged as unknown as Record<string, unknown>,
  });
  logger.info("CDP", "Profiles merged", { survivingId, mergedId, reason, source });

  // Task #2335 — fyrer realtime-delta mot destinasjonene fire-and-forget,
  // slik at Meta/Google/Klaviyo m.fl. får remove for taps-id og add for
  // survivor i de segmentene der det er relevant. Skal ikke velte merge-
  // operasjonen hvis adapter feiler.
  if (segmentsMergedHad.length > 0) {
    void runRealtimeForProfileMerge({
      survivingId,
      mergedId,
      segmentsMergedHad,
      segmentsSurvivorHad,
      reason: `profile_merged:${source}`,
    }).catch((err) => logger.warn("CDP", "realtime merge dispatch failed", {
      survivingId, mergedId, error: String(err),
    }));
  }
}

export async function resolveOrCreateProfile(input: IdentifyInput): Promise<ResolvedProfile> {
  const idents = buildIdentifiers(input);
  const tenantId = tenantKey(input.tenantId);
  let merged = false;

  if (idents.length === 0) {
    const inserted = await db
      .insert(unifiedProfiles)
      .values({
        tenantId: input.tenantId ?? null,
        traits: input.traits ?? {},
      })
      .returning();
    return { profile: inserted[0]!, created: true, merged: false };
  }

  const matchedIds = await findProfilesByIdentifiers(tenantId, idents);

  let survivorId: string | null = null;
  let created = false;

  if (matchedIds.length === 0) {
    const inserted = await db
      .insert(unifiedProfiles)
      .values({
        tenantId: input.tenantId ?? null,
        customerId: input.customerId ?? null,
        primaryEmail: normalizeEmail(input.email),
        primaryPhone: normalizePhone(input.phone),
        firstName: input.firstName ?? null,
        lastName: input.lastName ?? null,
        traits: input.traits ?? {},
      })
      .returning();
    survivorId = inserted[0]!.id;
    created = true;
  } else {
    const survivors = new Set<string>();
    for (const id of matchedIds) {
      const s = await resolveSurvivor(id);
      // Tenant-sjekk på tvers av "merged into"-pekere.
      if (s && (s.tenantId ?? null) === (input.tenantId ?? null)) {
        survivors.add(s.id);
      }
    }
    if (survivors.size === 0) {
      const inserted = await db
        .insert(unifiedProfiles)
        .values({ tenantId: input.tenantId ?? null })
        .returning();
      survivorId = inserted[0]!.id;
      created = true;
    } else if (survivors.size === 1) {
      survivorId = [...survivors][0]!;
    } else {
      const all = await db
        .select()
        .from(unifiedProfiles)
        .where(sql`${unifiedProfiles.id} = ANY(${sql.raw(`ARRAY[${[...survivors].map((id) => `'${id.replace(/'/g, "''")}'`).join(",")}]::varchar[]`)})`);
      all.sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0));
      survivorId = all[0]!.id;
      for (const p of all.slice(1)) {
        await mergeProfiles(survivorId, p.id, "deterministic merge via shared identifier", "auto:deterministic");
        merged = true;
      }
    }
  }

  // Insert identity-links — tenant-scoped unique-conflict.
  for (const i of idents) {
    await db.execute(sql`
      INSERT INTO identity_links (tenant_id, profile_id, identifier_type, identifier_value)
      VALUES (${tenantId}, ${survivorId}, ${i.type}, ${i.value})
      ON CONFLICT (tenant_id, identifier_type, identifier_value)
      DO UPDATE SET profile_id = EXCLUDED.profile_id
        WHERE identity_links.profile_id != EXCLUDED.profile_id
    `);
  }

  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const traits = input.traits ?? {};
  await db.execute(sql`
    UPDATE unified_profiles
    SET
      primary_email = COALESCE(primary_email, ${email}),
      primary_phone = COALESCE(primary_phone, ${phone}),
      first_name = COALESCE(first_name, ${input.firstName ?? null}),
      last_name = COALESCE(last_name, ${input.lastName ?? null}),
      customer_id = COALESCE(customer_id, ${input.customerId ?? null}),
      tenant_id = COALESCE(tenant_id, ${input.tenantId ?? null}),
      traits = traits || ${JSON.stringify(traits)}::jsonb,
      last_seen_at = now(),
      updated_at = now()
    WHERE id = ${survivorId}
  `);

  const profile = await loadProfile(survivorId!);
  return { profile: profile!, created, merged };
}

export async function manualMergeProfiles(
  survivingId: string,
  mergedId: string,
  byUserId: string,
  reason: string,
): Promise<void> {
  await mergeProfiles(survivingId, mergedId, reason || "manual merge", "manual", byUserId);
}

// Manuell split — peeler én identifier (e-post / telefon / external_id /
// customer_id / anonymous_id) av en eksisterende profil og knytter den til
// en NY tom profil. Brukes når en deterministisk merge har slått sammen to
// personer som deler en identifier feilaktig (f.eks. delt familie-mail).
//
// Operasjonen flytter:
//   - identity_links-raden for (type, value) over på den nye profilen.
//   - cdp_events for samme anonymousId (når peelet identifier er
//     anonymous_id) eller med matching `properties.email`/`phone` blir
//     IKKE flyttet automatisk i MVP — admin kan re-emit identify hvis
//     ønsket. Dette dokumenteres i audit-loggen.
//
// Audit: rad i `identity_merge_log` med `source = "manual:split"` og
// snapshot av peelet identifier.
export interface SplitProfileInput {
  sourceProfileId: string;
  identifierType: "email" | "phone" | "external_id" | "customer_id" | "anonymous_id";
  identifierValue: string;
  byUserId: string;
  reason: string;
}

export interface SplitProfileResult {
  newProfileId: string;
}

export async function splitProfile(input: SplitProfileInput): Promise<SplitProfileResult> {
  const survivor = await resolveSurvivor(input.sourceProfileId);
  if (!survivor) {
    throw new Error("source_profile_not_found");
  }
  const normalizedValue =
    input.identifierType === "email"
      ? (normalizeEmail(input.identifierValue) ?? input.identifierValue.toLowerCase())
      : input.identifierType === "phone"
        ? (normalizePhone(input.identifierValue) ?? input.identifierValue)
        : input.identifierValue;

  const tenantId = tenantKey(survivor.tenantId);

  // Finn eksisterende identity_link (må tilhøre survivor + tenant).
  const existing = await db.execute<{ id: string }>(sql`
    SELECT id FROM identity_links
    WHERE tenant_id = ${tenantId}
      AND profile_id = ${survivor.id}
      AND identifier_type = ${input.identifierType}
      AND identifier_value = ${normalizedValue}
    LIMIT 1
  `);
  const rows = (existing as unknown as { rows: { id: string }[] }).rows
    ?? (existing as unknown as { id: string }[]);
  const linkRow = Array.isArray(rows) ? rows[0] : (rows as { id: string } | undefined);
  if (!linkRow) {
    throw new Error("identifier_not_linked_to_source");
  }

  // Opprett ny tom profil i samme tenant.
  const inserted = await db
    .insert(unifiedProfiles)
    .values({
      tenantId: survivor.tenantId ?? null,
      primaryEmail: input.identifierType === "email" ? normalizedValue : null,
      primaryPhone: input.identifierType === "phone" ? normalizedValue : null,
    })
    .returning();
  const newProfileId = inserted[0]!.id;

  // Flytt identity-link til ny profil.
  await db.execute(sql`
    UPDATE identity_links SET profile_id = ${newProfileId}
    WHERE id = ${linkRow.id}
  `);

  // Bump version på opprinnelig profil.
  await db.execute(sql`
    UPDATE unified_profiles
    SET version = version + 1, updated_at = now()
    WHERE id = ${survivor.id}
  `);

  await db.insert(identityMergeLog).values({
    survivingProfileId: survivor.id,
    mergedProfileId: newProfileId,
    reason: input.reason || "manual split",
    source: "manual:split",
    mergedByUserId: input.byUserId,
    snapshot: {
      identifierType: input.identifierType,
      identifierValue: normalizedValue,
    } as unknown as Record<string, unknown>,
  });

  logger.info("CDP", "Profile split", {
    sourceProfileId: survivor.id,
    newProfileId,
    identifierType: input.identifierType,
  });

  return { newProfileId };
}
