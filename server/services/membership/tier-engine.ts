// Task #2442 — Tier-engine for Membership MVP-1.
//
// Sannhets-kilde for tier-bytter, kanselleringer og pro-rata-beregning.
// Brukes både fra admin-routes (`/api/admin/membership/memberships/:id/...`)
// og fra storefront-self-service (`/api/storefront/v1/membership/...`).
//
// Pro-rata-formel (gjenbrukes uavhengig av PSP):
//   ubrukt-kreditt-ore = round(gammel_pris * (gjenstående_dager / periode_dager))
//   ny-kostnad-ore     = round(ny_pris    * (gjenstående_dager / periode_dager))
//   netto              = ny-kostnad - ubrukt-kreditt
// Positiv = kunden skal betale ekstra (oppgrader). Negativ = kunden får
// kreditt (nedgrader). 0 = like dyre tiers eller ingen periode-info.
//
// Lifecycle-events skrives uansett — disse driver scheduler, audit og
// community-bridges. Audit-loggen får en separat `b2c_membership_change`-
// rad så vi kan svare på "hvem byttet hva og når".

import { db } from "../../db";
import { logger } from "../../logger";
import { logAuditSystem } from "../../audit";
import * as membershipStore from "../../storage/membership";
import {
  memberships, membershipTiers, membershipLifecycleEvents,
  type Membership, type MembershipTier, type InsertMembershipLifecycleEvent,
} from "@shared/schema";
import { and, eq } from "drizzle-orm";

const DAY_MS = 24 * 60 * 60 * 1000;

// =====================================================================
// Pro-rata
// =====================================================================

export interface ProrationResult {
  proratedAmountOre: number;
  daysRemaining: number;
  cycleDays: number;
  unusedCreditOre: number;
  newChargeOre: number;
}

export function computeProration(args: {
  fromTier: Pick<MembershipTier, "priceOre" | "billingInterval">;
  toTier: Pick<MembershipTier, "priceOre" | "billingInterval">;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  now?: Date;
}): ProrationResult {
  const now = args.now ?? new Date();
  // Lifetime/manuelt opprettede medlemskap har ofte ingen periode-info — da er
  // pro-rata umulig å regne på en meningsfull måte. Returner 0.
  if (!args.currentPeriodStart || !args.currentPeriodEnd) {
    return { proratedAmountOre: 0, daysRemaining: 0, cycleDays: 0, unusedCreditOre: 0, newChargeOre: 0 };
  }
  const cycleMs = args.currentPeriodEnd.getTime() - args.currentPeriodStart.getTime();
  const remainingMs = Math.max(0, args.currentPeriodEnd.getTime() - now.getTime());
  const cycleDays = Math.max(1, Math.round(cycleMs / DAY_MS));
  const daysRemaining = Math.max(0, Math.round(remainingMs / DAY_MS));
  const ratio = cycleMs > 0 ? Math.max(0, Math.min(1, remainingMs / cycleMs)) : 0;
  const unusedCreditOre = Math.round((args.fromTier.priceOre ?? 0) * ratio);
  const newChargeOre = Math.round((args.toTier.priceOre ?? 0) * ratio);
  return {
    proratedAmountOre: newChargeOre - unusedCreditOre,
    daysRemaining,
    cycleDays,
    unusedCreditOre,
    newChargeOre,
  };
}

// =====================================================================
// Lifecycle event recording
// =====================================================================

export type LifecycleEventType =
  | "created"
  | "tier_changed"
  | "paused"
  | "resumed"
  | "cancelled"
  | "expired"
  | "reactivated"
  | "renewed"
  | "payment_failed"
  | "grace_started"
  | "downgraded_to_free"
  | "gift_email_sent"
  | "transfer_email_sent";

export async function recordLifecycleEvent(input: {
  tenantId: string;
  // Task #2772 — Kan være null for gave-flyten (ingen membership ennå).
  membershipId: string | null;
  customerId: string;
  eventType: LifecycleEventType;
  fromTierId?: string | null;
  toTierId?: string | null;
  payload?: Record<string, unknown>;
}): Promise<void> {
  const row: InsertMembershipLifecycleEvent = {
    tenantId: input.tenantId,
    membershipId: input.membershipId,
    customerId: input.customerId,
    eventType: input.eventType,
    fromTierId: input.fromTierId ?? null,
    toTierId: input.toTierId ?? null,
    payload: (input.payload ?? {}) as Record<string, unknown>,
    bridgeStatus: {} as Record<string, unknown>,
  };
  await db.insert(membershipLifecycleEvents).values(row);
}

export async function listLifecycleEvents(tenantId: string, opts: {
  membershipId?: string;
  customerId?: string;
  limit?: number;
} = {}): Promise<Array<typeof membershipLifecycleEvents.$inferSelect>> {
  const { desc } = await import("drizzle-orm");
  const conditions = [eq(membershipLifecycleEvents.tenantId, tenantId)];
  if (opts.membershipId) conditions.push(eq(membershipLifecycleEvents.membershipId, opts.membershipId));
  if (opts.customerId) conditions.push(eq(membershipLifecycleEvents.customerId, opts.customerId));
  return db.select().from(membershipLifecycleEvents)
    .where(and(...conditions))
    .orderBy(desc(membershipLifecycleEvents.createdAt))
    .limit(opts.limit ?? 200);
}

// =====================================================================
// changeTier — pro-rata + lifecycle + audit. Brukes både fra admin og
// kunde-self-service. PSP-binding stubbes for MVP-1: vi oppdaterer
// `tier_changes` med beregnet beløp og lifecycle-events; faktisk
// avregning skjer ved neste subscription-renewal. Stripe pro-rata
// `create_prorations` er native og krever bare tier-bytte i deres API
// (kommer i neste task når PSP-binders implementeres).
// =====================================================================

export interface ChangeTierResult {
  membership: Membership;
  proration: ProrationResult;
  fromTier: MembershipTier;
  toTier: MembershipTier;
}

export async function changeTier(args: {
  tenantId: string;
  membershipId: string;
  toTierId: string;
  reason?: string | null;
  changedByUserId?: string | null;
  // Hvis caller sender egen pro-rata (legacy admin-flate) bruker vi den
  // i stedet for å beregne. Sett ALDRI denne fra storefront-flate.
  overrideProratedAmountOre?: number;
}): Promise<ChangeTierResult> {
  const membership = await membershipStore.getMembership(args.tenantId, args.membershipId);
  if (!membership) throw new Error("membership_not_found");
  if (membership.tierId === args.toTierId) throw new Error("same_tier");
  const [fromTier, toTier] = await Promise.all([
    membershipStore.getTier(args.tenantId, membership.tierId),
    membershipStore.getTier(args.tenantId, args.toTierId),
  ]);
  if (!toTier) throw new Error("tier_not_in_tenant");
  if (!fromTier) throw new Error("from_tier_missing");

  const proration = computeProration({
    fromTier,
    toTier,
    currentPeriodStart: membership.currentPeriodStart,
    currentPeriodEnd: membership.currentPeriodEnd,
  });
  const proratedAmountOre = typeof args.overrideProratedAmountOre === "number"
    ? args.overrideProratedAmountOre
    : proration.proratedAmountOre;

  await membershipStore.recordTierChange({
    membershipId: membership.id,
    fromTierId: membership.tierId,
    toTierId: args.toTierId,
    proratedAmountOre,
    reason: args.reason ?? null,
    changedByUserId: args.changedByUserId ?? null,
  });
  const updated = await membershipStore.updateMembership(args.tenantId, membership.id, {
    tierId: args.toTierId,
  });
  if (!updated) throw new Error("membership_update_failed");

  await recordLifecycleEvent({
    tenantId: args.tenantId,
    membershipId: membership.id,
    customerId: membership.customerId,
    eventType: "tier_changed",
    fromTierId: membership.tierId,
    toTierId: args.toTierId,
    payload: {
      proratedAmountOre,
      cycleDays: proration.cycleDays,
      daysRemaining: proration.daysRemaining,
      reason: args.reason ?? null,
    },
  });

  await logAuditSystem({
    actor: args.changedByUserId ?? "system",
    action: "membership.tier_changed",
    entityType: "membership",
    entityId: membership.id,
    details: {
      tenantId: args.tenantId,
      customerId: membership.customerId,
      fromTierId: membership.tierId,
      toTierId: args.toTierId,
      proratedAmountOre,
    },
  }).catch((e) => logger.warn("MembershipTierEngine", "audit failed", { error: String(e) }));

  // Task #2498 — best-effort sync av roller til Discord/Slack/Discourse.
  // Vi blokkerer ikke admin/checkout-flyten på dette; en feilet adapter
  // logges som warning og tas igjen ved neste lifecycle-tikk eller
  // manuelt admin-resync.
  void (async () => {
    try {
      const { syncMembershipRoles } = await import("./community-bridge");
      await syncMembershipRoles(args.tenantId, membership.customerId);
    } catch (err) {
      logger.warn("MembershipTierEngine", "community sync etter tier-bytte feilet", {
        membershipId: membership.id, error: err instanceof Error ? err.message : String(err),
      });
    }
  })();

  return { membership: updated, proration: { ...proration, proratedAmountOre }, fromTier, toTier };
}

// =====================================================================
// cancelTier — atPeriodEnd vs immediate.
// =====================================================================

export async function cancelTier(args: {
  tenantId: string;
  membershipId: string;
  atPeriodEnd?: boolean;
  reason?: string | null;
  changedByUserId?: string | null;
}): Promise<Membership> {
  const membership = await membershipStore.getMembership(args.tenantId, args.membershipId);
  if (!membership) throw new Error("membership_not_found");
  const atPeriodEnd = args.atPeriodEnd ?? true;
  const updated = atPeriodEnd
    ? await membershipStore.updateMembership(args.tenantId, membership.id, { cancelAtPeriodEnd: true })
    : await membershipStore.updateMembership(args.tenantId, membership.id, {
        status: "cancelled",
        cancelledAt: new Date(),
      });
  if (!updated) throw new Error("membership_update_failed");

  // Task #2321 — be PSP om å stoppe abonnementet/avtalen. Best-effort:
  // webhook fra PSP vil uansett endelig synkronisere statusen, og vi vil
  // ikke at en transient PSP-feil skal blokkere kansellering i admin.
  if (membership.providerSubscriptionRef) {
    const pspProvider = (membership.metadata as Record<string, unknown> | null)?.pspProvider;
    if (pspProvider === "stripe" || pspProvider === "vipps") {
      try {
        const { resolveProvider } = await import("../payments/registry");
        const provider = await resolveProvider(membership.frontId ?? null, pspProvider);
        await provider.cancelSubscription(membership.providerSubscriptionRef);
      } catch (err) {
        logger.warn("MembershipTierEngine", "PSP cancel feilet (best-effort)", {
          membershipId: membership.id, pspProvider,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  await recordLifecycleEvent({
    tenantId: args.tenantId,
    membershipId: membership.id,
    customerId: membership.customerId,
    eventType: "cancelled",
    fromTierId: membership.tierId,
    toTierId: membership.tierId,
    payload: { atPeriodEnd, reason: args.reason ?? null },
  });

  await logAuditSystem({
    actor: args.changedByUserId ?? "system",
    action: "membership.cancelled",
    entityType: "membership",
    entityId: membership.id,
    details: {
      tenantId: args.tenantId,
      customerId: membership.customerId,
      atPeriodEnd,
      reason: args.reason ?? null,
    },
  }).catch((e) => logger.warn("MembershipTierEngine", "audit failed", { error: String(e) }));

  // Task #2498 — best-effort role-revocation ved kansellering. Hvis
  // atPeriodEnd=true beholder vi tilgang til perioden går ut og lar
  // lifecycle-tick fjerne roller når status flippes til 'expired'.
  if (!atPeriodEnd) {
    void (async () => {
      try {
        const { syncMembershipRoles } = await import("./community-bridge");
        await syncMembershipRoles(args.tenantId, membership.customerId);
      } catch (err) {
        logger.warn("MembershipTierEngine", "community sync etter cancel feilet", {
          membershipId: membership.id, error: err instanceof Error ? err.message : String(err),
        });
      }
    })();
  }

  return updated;
}

// =====================================================================
// startMembership — manuelt opprettet medlemskap (gratis tier eller
// admin-tildeling). PSP-binding skjer separat (Sprint 1).
// =====================================================================

export async function startMembership(args: {
  tenantId: string;
  customerId: string;
  tierId: string;
  brandId?: string | null;
  frontId?: string | null;
}): Promise<Membership> {
  const tier = await membershipStore.getTier(args.tenantId, args.tierId);
  if (!tier) throw new Error("tier_not_in_tenant");

  // Beregn periode for billable tiers — gratis/lifetime trenger ikke periode.
  let currentPeriodStart: Date | null = null;
  let currentPeriodEnd: Date | null = null;
  let trialEndsAt: Date | null = null;
  let status: string = tier.priceOre > 0 ? "active" : "active";
  const now = new Date();
  if (tier.billingInterval === "month" || tier.billingInterval === "year") {
    currentPeriodStart = now;
    const periodMs = tier.billingInterval === "year" ? 365 * DAY_MS : 30 * DAY_MS;
    currentPeriodEnd = new Date(now.getTime() + periodMs);
  }
  if (tier.trialDays > 0 && tier.priceOre > 0) {
    trialEndsAt = new Date(now.getTime() + tier.trialDays * DAY_MS);
    status = "trialing";
  }

  const created = await membershipStore.createMembership({
    tenantId: args.tenantId,
    customerId: args.customerId,
    tierId: args.tierId,
    brandId: args.brandId ?? null,
    frontId: args.frontId ?? null,
    status,
    startedAt: now,
    trialEndsAt,
    currentPeriodStart,
    currentPeriodEnd,
  });

  await recordLifecycleEvent({
    tenantId: args.tenantId,
    membershipId: created.id,
    customerId: args.customerId,
    eventType: "created",
    toTierId: args.tierId,
    payload: { tierSlug: tier.slug, priceOre: tier.priceOre, billingInterval: tier.billingInterval },
  });

  // Task #2323 — tildel community-roller umiddelbart hvis kunden
  // allerede har koblet Discord/Slack-konto før kjøp.
  void (async () => {
    try {
      const { syncMembershipRoles } = await import("./community-bridge");
      await syncMembershipRoles(args.tenantId, args.customerId);
    } catch (err) {
      logger.warn("MembershipTierEngine", "community sync ved nytt medlemskap feilet", {
        membershipId: created.id, error: err instanceof Error ? err.message : String(err),
      });
    }
  })();

  return created;
}

// =====================================================================
// processLifecycleTick — scheduler-tick. Idempotent. Gjør tre ting:
//
//   1. Renew: medlemskap der `currentPeriodEnd <= now` og status er
//      'active'/'trialing' og `cancelAtPeriodEnd=false` får ny periode
//      (samme intervall som tier). Etter renew: lifecycle 'renewed'.
//      MVP-1 antar PSP har trukket pengene — i Sprint 1 kobles dette
//      mot Stripe/Vipps og payment_failed flytter til past_due.
//
//   2. Expire (cancelAtPeriodEnd=true + periode gått): status -> expired.
//
//   3. Past_due grace: medlemskap som har vært i 'past_due' i mer enn
//      `GRACE_DAYS` blir auto-downgraded til gratis tier (hvis tenant
//      har en gratis tier; ellers cancelled).
// =====================================================================

const GRACE_DAYS = 7;

export async function processLifecycleTick(now: Date = new Date()): Promise<{
  renewed: number;
  expired: number;
  downgraded: number;
}> {
  let renewed = 0, expired = 0, downgraded = 0;

  // Hent due-rader. Vi skanner hele memberships-tabellen — er forventet
  // < 100k rader på MVP-stadiet; senere kan vi indeksere på currentPeriodEnd.
  const { lte, sql, inArray } = await import("drizzle-orm");
  const due = await db.select().from(memberships)
    .where(and(
      inArray(memberships.status, ["active", "trialing", "past_due"]),
      lte(memberships.currentPeriodEnd, now),
    ))
    .limit(500);

  for (const m of due) {
    try {
      // Hent tier for periode-intervall.
      const tier = await membershipStore.getTier(m.tenantId, m.tierId);
      if (!tier) continue;

      // Cancel-at-period-end -> expire.
      if (m.cancelAtPeriodEnd) {
        await membershipStore.updateMembership(m.tenantId, m.id, {
          status: "expired",
        });
        await recordLifecycleEvent({
          tenantId: m.tenantId,
          membershipId: m.id,
          customerId: m.customerId,
          eventType: "expired",
          fromTierId: m.tierId,
          payload: { reason: "cancel_at_period_end" },
        });
        // Task #2323 — fjern community-roller når perioden er ute.
        void (async () => {
          try {
            const { syncMembershipRoles } = await import("./community-bridge");
            await syncMembershipRoles(m.tenantId, m.customerId);
          } catch (err) {
            logger.warn("MembershipLifecycleTick", "community sync etter expire feilet", {
              membershipId: m.id, error: err instanceof Error ? err.message : String(err),
            });
          }
        })();
        expired += 1;
        continue;
      }

      // Past_due i mer enn GRACE_DAYS — finn gratis tier eller cancel.
      if (m.status === "past_due") {
        const sinceMs = now.getTime() - (m.currentPeriodEnd?.getTime() ?? now.getTime());
        if (sinceMs > GRACE_DAYS * DAY_MS) {
          const freeTiers = await db.select().from(membershipTiers)
            .where(and(
              eq(membershipTiers.tenantId, m.tenantId),
              eq(membershipTiers.priceOre, 0),
              eq(membershipTiers.status, "active"),
            )).limit(1);
          if (freeTiers[0] && freeTiers[0].id !== m.tierId) {
            await membershipStore.updateMembership(m.tenantId, m.id, {
              tierId: freeTiers[0].id,
              status: "active",
              currentPeriodStart: now,
              currentPeriodEnd: null,
            });
            await recordLifecycleEvent({
              tenantId: m.tenantId,
              membershipId: m.id,
              customerId: m.customerId,
              eventType: "downgraded_to_free",
              fromTierId: m.tierId,
              toTierId: freeTiers[0].id,
              payload: { graceDaysExpired: GRACE_DAYS },
            });
          } else {
            await membershipStore.updateMembership(m.tenantId, m.id, {
              status: "cancelled",
              cancelledAt: now,
            });
            await recordLifecycleEvent({
              tenantId: m.tenantId,
              membershipId: m.id,
              customerId: m.customerId,
              eventType: "cancelled",
              fromTierId: m.tierId,
              payload: { reason: "grace_expired_no_free_tier" },
            });
          }
          // Task #2323 — sync roller etter downgrade/cancel ved grace-utløp.
          void (async () => {
            try {
              const { syncMembershipRoles } = await import("./community-bridge");
              await syncMembershipRoles(m.tenantId, m.customerId);
            } catch (err) {
              logger.warn("MembershipLifecycleTick", "community sync etter grace feilet", {
                membershipId: m.id, error: err instanceof Error ? err.message : String(err),
              });
            }
          })();
          downgraded += 1;
        }
        continue;
      }

      // Vanlig renewal — kun for billable, ikke-lifetime tiers.
      if (tier.billingInterval === "month" || tier.billingInterval === "year") {
        const periodMs = tier.billingInterval === "year" ? 365 * DAY_MS : 30 * DAY_MS;
        const newStart = m.currentPeriodEnd ?? now;
        const newEnd = new Date(newStart.getTime() + periodMs);
        await db.update(memberships)
          .set({
            status: "active",
            currentPeriodStart: newStart,
            currentPeriodEnd: newEnd,
            trialEndsAt: null,
            updatedAt: now,
          })
          .where(and(eq(memberships.tenantId, m.tenantId), eq(memberships.id, m.id)));
        await recordLifecycleEvent({
          tenantId: m.tenantId,
          membershipId: m.id,
          customerId: m.customerId,
          eventType: "renewed",
          toTierId: m.tierId,
          payload: {
            newPeriodStart: newStart.toISOString(),
            newPeriodEnd: newEnd.toISOString(),
            billingInterval: tier.billingInterval,
          },
        });
        renewed += 1;
      }
      // Lifetime/free billing-interval: ingen periode-renewal nødvendig.
      // Touch updatedAt så vi ikke re-velger disse i neste tick.
      else {
        await db.update(memberships)
          .set({ updatedAt: now })
          .where(and(eq(memberships.tenantId, m.tenantId), eq(memberships.id, m.id)));
      }
    } catch (err: unknown) {
      logger.warn("MembershipLifecycleTick", "membership processing failed", {
        membershipId: m.id, error: String(err),
      });
    }
  }

  if (renewed + expired + downgraded > 0) {
    logger.info("MembershipLifecycleTick", "tick done", { renewed, expired, downgraded });
  }
  // Hindre unused-import-feil under tslint hvis sql ikke brukes.
  void sql;
  return { renewed, expired, downgraded };
}
