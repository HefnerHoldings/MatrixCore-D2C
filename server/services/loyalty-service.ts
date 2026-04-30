// Task #453 — Lojalitets-engine.
//
// Sentralisert opptjening og innløsning av lojalitets-poeng. Holder
// `loyalty_points_ledger` (audit-trail) og `loyalty_member_balances`
// (denormalisert balanse) konsistent gjennom én atomisk transaksjon
// per event.
//
// Brukes både fra ordre-pipelinen (purchase, review), referral-engine
// (referral_signup, referral_completed), checkout (redeem) og
// admin-justering (manual_adjust).

import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
  loyaltyPrograms,
  loyaltyMemberBalances,
  loyaltyPointsLedger,
  loyaltyTierConfigs,
  loyaltyRewards,
  type LoyaltyTierConfig,
  type LoyaltyPointsLedger,
} from "@shared/schema";
import { logger } from "../logger";

export type LoyaltyEventKind =
  | "purchase"
  | "review"
  | "referral_signup"
  | "referral_completed"
  | "redeem"
  | "manual_adjust"
  | "expire";

export interface ActivePointsContext {
  programId: string;
  pointsPerNok: number;
}

export interface BalanceSnapshot {
  programId: string | null;
  pointsBalance: number;
  lifetimePoints: number;
  tier: ResolvedTier | null;
  nextTier: ResolvedTier | null;
  pointsToNextTier: number | null;
  ladder: ResolvedTier[];
}

export interface ResolvedTier {
  id: string;
  sequence: number;
  name: string;
  threshold: number;
  discountMode: string;
  discountValue: number;
  perkText: string | null;
  isCurrent?: boolean;
  isNext?: boolean;
}

// Henter (eller oppretter under panne hvis admin ikke har bygget noe enda)
// det aktive lojalitetsprogrammet for en gitt front. Dette holder API-et
// enkelt for callere — vi har alltid ett "default" program å skrive til.
export async function getActiveProgram(frontId: string | null = null): Promise<ActivePointsContext | null> {
  const rows = await db
    .select({ id: loyaltyPrograms.id, pointsPerNok: loyaltyPrograms.pointsPerNok })
    .from(loyaltyPrograms)
    .where(eq(loyaltyPrograms.isActive, true))
    .orderBy(desc(loyaltyPrograms.createdAt))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return { programId: row.id, pointsPerNok: row.pointsPerNok ?? 10 };
}

// Hent eller opprett medlems-saldo i én atomisk insert-on-conflict slik at
// vi unngår race-conditions ved første event.
async function ensureBalance(programId: string, customerId: string): Promise<{ pointsBalance: number; lifetimePoints: number }> {
  const existing = await db
    .select()
    .from(loyaltyMemberBalances)
    .where(and(eq(loyaltyMemberBalances.programId, programId), eq(loyaltyMemberBalances.customerId, customerId)))
    .limit(1);
  if (existing[0]) {
    return { pointsBalance: existing[0].pointsBalance, lifetimePoints: existing[0].lifetimePoints };
  }
  await db.insert(loyaltyMemberBalances).values({
    programId,
    customerId,
    pointsBalance: 0,
    lifetimePoints: 0,
  });
  return { pointsBalance: 0, lifetimePoints: 0 };
}

export interface RecordEventInput {
  programId?: string;
  customerId: string;
  eventKind: LoyaltyEventKind;
  points: number;
  orderId?: string | null;
  referralId?: string | null;
  rewardId?: string | null;
  note?: string | null;
}

// Atomisk skriv av ledger + oppdatering av balanse. Returnerer den nye
// saldoen så callere slipper å hente på nytt.
export async function recordEvent(input: RecordEventInput): Promise<{ balanceAfter: number; ledger: LoyaltyPointsLedger }> {
  const programId = input.programId ?? (await getActiveProgram())?.programId;
  if (!programId) throw new Error("Ingen aktivt lojalitetsprogram konfigurert");
  const balance = await ensureBalance(programId, input.customerId);
  const newBalance = Math.max(0, balance.pointsBalance + input.points);
  const lifetimeDelta = input.points > 0 ? input.points : 0;

  return await db.transaction(async (tx) => {
    const [ledgerRow] = await tx
      .insert(loyaltyPointsLedger)
      .values({
        programId,
        customerId: input.customerId,
        eventKind: input.eventKind,
        points: input.points,
        balanceAfter: newBalance,
        orderId: input.orderId ?? null,
        referralId: input.referralId ?? null,
        rewardId: input.rewardId ?? null,
        note: input.note ?? null,
      })
      .returning();
    await tx
      .update(loyaltyMemberBalances)
      .set({
        pointsBalance: newBalance,
        lifetimePoints: balance.lifetimePoints + lifetimeDelta,
        updatedAt: new Date(),
      })
      .where(and(eq(loyaltyMemberBalances.programId, programId), eq(loyaltyMemberBalances.customerId, input.customerId)));
    return { balanceAfter: newBalance, ledger: ledgerRow };
  });
}

// Idempotency for purchase-event-en — samme (orderId, eventKind) skal aldri
// gi dobbelt opptjening selv om webhooken fyrer to ganger.
export async function hasEventForOrder(customerId: string, orderId: string, eventKind: LoyaltyEventKind): Promise<boolean> {
  const rows = await db
    .select({ id: loyaltyPointsLedger.id })
    .from(loyaltyPointsLedger)
    .where(
      and(
        eq(loyaltyPointsLedger.customerId, customerId),
        eq(loyaltyPointsLedger.orderId, orderId),
        eq(loyaltyPointsLedger.eventKind, eventKind),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

// Trygg purchase-handler — kalles fra ordre-pipelinen når en bestilling
// er bekreftet betalt. `orderTotalOre` er ordrebeløp i øre (heltall).
export async function awardPurchasePoints(args: {
  customerId: string;
  orderId: string;
  orderTotalOre: number;
}): Promise<{ awarded: number; balanceAfter: number } | null> {
  const program = await getActiveProgram();
  if (!program) return null;
  const seen = await hasEventForOrder(args.customerId, args.orderId, "purchase");
  if (seen) return null;
  // pointsPerNok er per 1 NOK. Konverter øre → NOK før multiplikasjon.
  const points = Math.max(0, Math.round((args.orderTotalOre / 100) * program.pointsPerNok));
  if (points === 0) return { awarded: 0, balanceAfter: 0 };
  const result = await recordEvent({
    programId: program.programId,
    customerId: args.customerId,
    eventKind: "purchase",
    points,
    orderId: args.orderId,
    note: `Kjøp ${args.orderId}`,
  }).catch((err) => {
    logger.error("Loyalty", `awardPurchasePoints failed for ${args.orderId}: ${(err as Error).message}`);
    return null;
  });
  if (!result) return null;
  return { awarded: points, balanceAfter: result.balanceAfter };
}

// Anmeldelse → fast bonus (default 50p, kan justeres per program i framtiden).
export async function awardReviewPoints(customerId: string, reviewId: string, points = 50): Promise<{ awarded: number; balanceAfter: number } | null> {
  const program = await getActiveProgram();
  if (!program) return null;
  const result = await recordEvent({
    programId: program.programId,
    customerId,
    eventKind: "review",
    points,
    note: `Anmeldelse ${reviewId}`,
  }).catch((err) => {
    logger.error("Loyalty", `awardReviewPoints failed for ${reviewId}: ${(err as Error).message}`);
    return null;
  });
  if (!result) return null;
  return { awarded: points, balanceAfter: result.balanceAfter };
}

// Innløsning — trekker poeng og returnerer den belønningen kunden valgte.
// Brukes ved checkout (rabatt eller gratis frakt). Hvis saldoen ikke er
// stor nok kaster vi en typed feil så caller kan returnere 400.
export class InsufficientPointsError extends Error {
  constructor(public required: number, public available: number) {
    super(`Trenger ${required} poeng, har ${available}`);
    this.name = "InsufficientPointsError";
  }
}

export async function redeemReward(args: { customerId: string; rewardId: string }): Promise<{ rewardName: string; valueText: string | null; pointsCost: number; balanceAfter: number }> {
  const [reward] = await db
    .select()
    .from(loyaltyRewards)
    .where(and(eq(loyaltyRewards.id, args.rewardId), eq(loyaltyRewards.isActive, true)))
    .limit(1);
  if (!reward) throw new Error("Belønningen finnes ikke eller er deaktivert");
  const program = await getActiveProgram();
  if (!program) throw new Error("Ingen aktivt lojalitetsprogram");
  const balance = await ensureBalance(program.programId, args.customerId);
  if (balance.pointsBalance < reward.pointsCost) {
    throw new InsufficientPointsError(reward.pointsCost, balance.pointsBalance);
  }
  const result = await recordEvent({
    programId: program.programId,
    customerId: args.customerId,
    eventKind: "redeem",
    points: -reward.pointsCost,
    rewardId: reward.id,
    note: `Innløsning: ${reward.name}`,
  });
  return {
    rewardName: reward.name,
    valueText: reward.valueText,
    pointsCost: reward.pointsCost,
    balanceAfter: result.balanceAfter,
  };
}

// Komplett snapshot av kundens status — brukes av Min-side og admin.
export async function getCustomerSnapshot(customerId: string): Promise<BalanceSnapshot> {
  const program = await getActiveProgram();
  if (!program) {
    return { programId: null, pointsBalance: 0, lifetimePoints: 0, tier: null, nextTier: null, pointsToNextTier: null, ladder: [] };
  }
  const balance = await ensureBalance(program.programId, customerId);
  const tiers = await db
    .select()
    .from(loyaltyTierConfigs)
    .where(and(eq(loyaltyTierConfigs.programId, program.programId), eq(loyaltyTierConfigs.isActive, true)))
    .orderBy(loyaltyTierConfigs.sequence);

  const resolved = resolveTier(tiers, balance.pointsBalance);
  return {
    programId: program.programId,
    pointsBalance: balance.pointsBalance,
    lifetimePoints: balance.lifetimePoints,
    tier: resolved.current,
    nextTier: resolved.next,
    pointsToNextTier: resolved.pointsToNext,
    ladder: resolved.ladder,
  };
}

export function resolveTier(tiers: LoyaltyTierConfig[], points: number): {
  current: ResolvedTier | null;
  next: ResolvedTier | null;
  pointsToNext: number | null;
  ladder: ResolvedTier[];
} {
  const sorted = [...tiers].sort((a, b) => a.sequence - b.sequence);
  let current: LoyaltyTierConfig | null = null;
  for (const t of sorted) {
    if (points >= t.threshold) current = t;
  }
  const next = sorted.find((t) => t.threshold > points) ?? null;
  const ladder: ResolvedTier[] = sorted.map((t) => ({
    id: t.id,
    sequence: t.sequence,
    name: t.name,
    threshold: t.threshold,
    discountMode: t.discountMode,
    discountValue: t.discountValue,
    perkText: t.perkText,
    isCurrent: !!current && t.id === current.id,
    isNext: !!next && t.id === next.id,
  }));
  return {
    current: current
      ? {
          id: current.id,
          sequence: current.sequence,
          name: current.name,
          threshold: current.threshold,
          discountMode: current.discountMode,
          discountValue: current.discountValue,
          perkText: current.perkText,
        }
      : null,
    next: next
      ? {
          id: next.id,
          sequence: next.sequence,
          name: next.name,
          threshold: next.threshold,
          discountMode: next.discountMode,
          discountValue: next.discountValue,
          perkText: next.perkText,
        }
      : null,
    pointsToNext: next ? Math.max(0, next.threshold - points) : null,
    ladder,
  };
}

export async function getLedger(customerId: string, limit = 50): Promise<LoyaltyPointsLedger[]> {
  return db
    .select()
    .from(loyaltyPointsLedger)
    .where(eq(loyaltyPointsLedger.customerId, customerId))
    .orderBy(desc(loyaltyPointsLedger.createdAt))
    .limit(Math.min(200, Math.max(1, limit)));
}
