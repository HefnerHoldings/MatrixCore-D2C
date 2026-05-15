// Task #2300 — Event-ingest. Mottar track/identify/page-events fra
// storefront-SDK + server-side. Oppretter/finner profil deterministisk
// og lagrer event-row.
import { db } from "../../db";
import { cdpEvents, type CdpEvent, type CdpEventType } from "@shared/schema";
import { resolveOrCreateProfile, type IdentifyInput } from "./identity-resolver";
import { z } from "zod";

export const cdpEventInputSchema = z.object({
  type: z.enum(["track", "identify", "page", "screen", "group"]).default("track"),
  eventName: z.string().min(1).max(120),
  anonymousId: z.string().max(120).nullable().optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  customerId: z.string().max(64).nullable().optional(),
  firstName: z.string().max(120).nullable().optional(),
  lastName: z.string().max(120).nullable().optional(),
  traits: z.record(z.unknown()).optional(),
  properties: z.record(z.unknown()).optional(),
  context: z.record(z.unknown()).optional(),
  occurredAt: z.string().datetime().optional(),
  frontId: z.string().nullable().optional(),
  tenantId: z.string().nullable().optional(),
});
export type CdpEventInput = z.infer<typeof cdpEventInputSchema>;

export interface IngestResult {
  event: CdpEvent;
  profileId: string | null;
}

/**
 * Felles inngangspunkt for både `/track` og `/identify`. `identify`-events
 * skal oppdatere profil-traits men ikke nødvendigvis lagre event-row hvis
 * caller ikke vil — vi lagrer alltid for full audit-trail.
 */
export async function ingestEvent(input: CdpEventInput): Promise<IngestResult> {
  const idInput: IdentifyInput = {
    tenantId: input.tenantId ?? null,
    anonymousId: input.anonymousId ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    customerId: input.customerId ?? null,
    firstName: input.firstName ?? null,
    lastName: input.lastName ?? null,
    traits: input.traits,
  };

  let profileId: string | null = null;
  // Bare resolve hvis vi har minst én identifier ELLER traits å lagre.
  const hasIdent =
    !!input.anonymousId || !!input.email || !!input.phone || !!input.customerId;
  if (hasIdent || input.type === "identify") {
    const resolved = await resolveOrCreateProfile(idInput);
    profileId = resolved.profile.id;
  }

  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  const inserted = await db
    .insert(cdpEvents)
    .values({
      tenantId: input.tenantId ?? null,
      profileId,
      anonymousId: input.anonymousId ?? null,
      type: input.type,
      eventName: input.eventName,
      properties: input.properties ?? {},
      context: input.context ?? {},
      frontId: input.frontId ?? null,
      occurredAt,
    })
    .returning();

  return { event: inserted[0]!, profileId };
}

/**
 * `identify` uten event-data — bare oppdater profilen. Brukes når SDK
 * ringer `identify()` og det ikke er noe meningsfylt event-navn.
 */
export async function identifyProfile(input: IdentifyInput): Promise<{ profileId: string; created: boolean; merged: boolean }> {
  const resolved = await resolveOrCreateProfile(input);
  // Lag også en "identify"-event-row for audit/timeline.
  await db.insert(cdpEvents).values({
    tenantId: input.tenantId ?? null,
    frontId: input.frontId ?? null,
    profileId: resolved.profile.id,
    anonymousId: input.anonymousId ?? null,
    type: "identify",
    eventName: "identify",
    properties: { traits: input.traits ?? {} },
    context: {},
  });
  return { profileId: resolved.profile.id, created: resolved.created, merged: resolved.merged };
}
