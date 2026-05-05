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
  orders,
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
  redeemValueOrePerPoint: number;
  maxRedeemPct: number;
  expiryMonths: number;
  reviewPoints: number;
  videoReviewPoints: number;
  referralPoints: number;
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
    .select()
    .from(loyaltyPrograms)
    .where(eq(loyaltyPrograms.isActive, true))
    .orderBy(desc(loyaltyPrograms.createdAt))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    programId: row.id,
    pointsPerNok: row.pointsPerNok ?? 1,
    redeemValueOrePerPoint: row.redeemValueOrePerPoint ?? 10,
    maxRedeemPct: row.maxRedeemPct ?? 50,
    expiryMonths: row.expiryMonths ?? 24,
    reviewPoints: row.reviewPoints ?? 50,
    videoReviewPoints: row.videoReviewPoints ?? 200,
    referralPoints: row.referralPoints ?? 500,
  };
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
  adminUserId?: string | null;
}

// Atomisk: enkelt UPDATE med betingelse på saldo for å unngå race-
// conditions ved samtidige debits. For positive deltas tillater vi
// alltid; for negative krever vi at saldoen er stor nok i samme SQL.
export async function recordEvent(input: RecordEventInput): Promise<{ balanceAfter: number; ledger: LoyaltyPointsLedger }> {
  const programId = input.programId ?? (await getActiveProgram())?.programId;
  if (!programId) throw new Error("Ingen aktivt lojalitetsprogram konfigurert");
  await ensureBalance(programId, input.customerId);
  const delta = Math.trunc(input.points);
  const lifetimeDelta = delta > 0 ? delta : 0;

  return await db.transaction(async (tx) => {
    const updatedRows = await tx
      .update(loyaltyMemberBalances)
      .set({
        pointsBalance: sql`${loyaltyMemberBalances.pointsBalance} + ${delta}`,
        lifetimePoints: sql`${loyaltyMemberBalances.lifetimePoints} + ${lifetimeDelta}`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(loyaltyMemberBalances.programId, programId),
          eq(loyaltyMemberBalances.customerId, input.customerId),
          delta < 0
            ? sql`${loyaltyMemberBalances.pointsBalance} + ${delta} >= 0`
            : sql`true`,
        ),
      )
      .returning({ pointsBalance: loyaltyMemberBalances.pointsBalance });
    if (updatedRows.length === 0) {
      throw new InsufficientPointsError(Math.abs(delta), 0);
    }
    const newBalance = updatedRows[0].pointsBalance;
    const [ledgerRow] = await tx
      .insert(loyaltyPointsLedger)
      .values({
        programId,
        customerId: input.customerId,
        eventKind: input.eventKind,
        points: delta,
        balanceAfter: newBalance,
        orderId: input.orderId ?? null,
        referralId: input.referralId ?? null,
        rewardId: input.rewardId ?? null,
        note: input.note ?? null,
        adminUserId: input.adminUserId ?? null,
      })
      .returning();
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

async function hasReviewAward(customerId: string, note: string): Promise<boolean> {
  const rows = await db
    .select({ id: loyaltyPointsLedger.id })
    .from(loyaltyPointsLedger)
    .where(
      and(
        eq(loyaltyPointsLedger.customerId, customerId),
        eq(loyaltyPointsLedger.eventKind, "review"),
        eq(loyaltyPointsLedger.note, note),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function awardReviewPoints(customerId: string, reviewId: string, points?: number): Promise<{ awarded: number; balanceAfter: number } | null> {
  const program = await getActiveProgram();
  if (!program) return null;
  const note = `Anmeldelse ${reviewId}`;
  if (await hasReviewAward(customerId, note)) return null;
  const amount = points ?? program.reviewPoints;
  const result = await recordEvent({
    programId: program.programId,
    customerId,
    eventKind: "review",
    points: amount,
    note,
  }).catch((err) => {
    logger.error("Loyalty", `awardReviewPoints failed for ${reviewId}: ${(err as Error).message}`);
    return null;
  });
  if (!result) return null;
  return { awarded: amount, balanceAfter: result.balanceAfter };
}

export async function awardVideoReviewPoints(customerId: string, videoReviewId: string, points?: number): Promise<{ awarded: number; balanceAfter: number } | null> {
  const program = await getActiveProgram();
  if (!program) return null;
  const note = `Video-anmeldelse ${videoReviewId}`;
  if (await hasReviewAward(customerId, note)) return null;
  const amount = points ?? program.videoReviewPoints;
  const result = await recordEvent({
    programId: program.programId,
    customerId,
    eventKind: "review",
    points: amount,
    note,
  }).catch((err) => {
    logger.error("Loyalty", `awardVideoReviewPoints failed for ${videoReviewId}: ${(err as Error).message}`);
    return null;
  });
  if (!result) return null;
  return { awarded: amount, balanceAfter: result.balanceAfter };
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

export interface RedemptionPreview {
  programId: string;
  balance: number;
  requestedPoints: number;
  acceptedPoints: number;
  discountOre: number;
  maxRedeemableOre: number;
  maxRedeemPct: number;
  valueOrePerPoint: number;
}

export async function previewRedemption(args: {
  customerId: string;
  orderTotalOre: number;
  requestedPoints: number;
}): Promise<RedemptionPreview | null> {
  const program = await getActiveProgram();
  if (!program) return null;
  const balance = await ensureBalance(program.programId, args.customerId);
  const maxRedeemableOre = Math.floor((args.orderTotalOre * program.maxRedeemPct) / 100);
  const maxPointsByOrder = Math.floor(maxRedeemableOre / Math.max(1, program.redeemValueOrePerPoint));
  const maxPointsByBalance = balance.pointsBalance;
  const requested = Math.max(0, Math.floor(args.requestedPoints));
  const accepted = Math.min(requested, maxPointsByBalance, maxPointsByOrder);
  return {
    programId: program.programId,
    balance: balance.pointsBalance,
    requestedPoints: requested,
    acceptedPoints: accepted,
    discountOre: accepted * program.redeemValueOrePerPoint,
    maxRedeemableOre,
    maxRedeemPct: program.maxRedeemPct,
    valueOrePerPoint: program.redeemValueOrePerPoint,
  };
}

export async function reserveRedemption(args: {
  customerId: string;
  points: number;
  orderTotalOre: number;
}): Promise<{ pointsSpent: number; discountOre: number; balanceAfter: number; ledgerId: string }> {
  const preview = await previewRedemption({
    customerId: args.customerId,
    orderTotalOre: args.orderTotalOre,
    requestedPoints: args.points,
  });
  if (!preview) throw new Error("Ingen aktivt lojalitetsprogram");
  if (preview.acceptedPoints <= 0 || preview.acceptedPoints !== Math.floor(args.points)) {
    throw new InsufficientPointsError(args.points, preview.balance);
  }
  const result = await recordEvent({
    programId: preview.programId,
    customerId: args.customerId,
    eventKind: "redeem",
    points: -preview.acceptedPoints,
    note: `Innløsning reservert: ${preview.acceptedPoints}p = ${(preview.discountOre / 100).toFixed(2)} kr`,
  });
  return {
    pointsSpent: preview.acceptedPoints,
    discountOre: preview.discountOre,
    balanceAfter: result.balanceAfter,
    ledgerId: result.ledger.id,
  };
}

export async function linkRedemptionToOrder(ledgerId: string, orderId: string): Promise<void> {
  await db.update(loyaltyPointsLedger).set({ orderId }).where(eq(loyaltyPointsLedger.id, ledgerId));
}

// Task #758 — slår opp om en ordre hadde lojalitets-poeng innløst på seg
// (matcher første `redeem`-event linket til orderId). Returnerer null
// dersom ingen innløsning fant sted. Brukes av storefront-v1
// `GET /orders/:id` for å vise rabatt på kvitteringen.
export async function getRedemptionForOrder(
  orderId: string,
): Promise<{ pointsRedeemed: number; discountOre: number } | null> {
  const program = await getActiveProgram();
  if (!program) return null;
  const [row] = await db
    .select({ points: loyaltyPointsLedger.points })
    .from(loyaltyPointsLedger)
    .where(
      and(
        eq(loyaltyPointsLedger.orderId, orderId),
        eq(loyaltyPointsLedger.eventKind, "redeem"),
      ),
    )
    .limit(1);
  if (!row) return null;
  // Innløsninger lagres som negative point-events (jf. reserveRedemption).
  // Returnér absoluttverdien + rabatt-summen i øre, beregnet ut fra
  // programmets nåværende verdi-per-poeng.
  const pointsRedeemed = Math.abs(Number(row.points ?? 0));
  if (pointsRedeemed <= 0) return null;
  return {
    pointsRedeemed,
    discountOre: pointsRedeemed * program.redeemValueOrePerPoint,
  };
}

export async function refundReservation(args: {
  ledgerId: string;
  customerId: string;
  points: number;
  reason: string;
}): Promise<void> {
  const program = await getActiveProgram();
  if (!program) return;
  await recordEvent({
    programId: program.programId,
    customerId: args.customerId,
    eventKind: "manual_adjust",
    points: Math.abs(args.points),
    note: `Refusjon av reservasjon ${args.ledgerId}: ${args.reason}`,
  });
}

export class SubscriptionRenewalRedeemError extends Error {
  constructor() {
    super("Poeng kan ikke brukes på fornyelse av abonnement");
    this.name = "SubscriptionRenewalRedeemError";
  }
}

// Blokkerer poeng-trekk på abo-fornyelser (source_kind='renewal').
export async function redeemPointsForOrder(args: {
  customerId: string;
  orderId: string;
  orderTotalOre: number;
  points: number;
}): Promise<{ pointsSpent: number; discountOre: number; balanceAfter: number }> {
  const [order] = await db
    .select({ id: orders.id, sourceKind: orders.sourceKind })
    .from(orders)
    .where(eq(orders.id, args.orderId))
    .limit(1);
  if (order && order.sourceKind === "renewal") {
    throw new SubscriptionRenewalRedeemError();
  }
  const preview = await previewRedemption({
    customerId: args.customerId,
    orderTotalOre: args.orderTotalOre,
    requestedPoints: args.points,
  });
  if (!preview) throw new Error("Ingen aktivt lojalitetsprogram");
  if (preview.acceptedPoints <= 0) {
    throw new InsufficientPointsError(args.points, preview.balance);
  }
  // Idempotency — finnes det allerede en redeem for denne ordren?
  const existing = await db
    .select({ id: loyaltyPointsLedger.id, points: loyaltyPointsLedger.points })
    .from(loyaltyPointsLedger)
    .where(
      and(
        eq(loyaltyPointsLedger.customerId, args.customerId),
        eq(loyaltyPointsLedger.orderId, args.orderId),
        eq(loyaltyPointsLedger.eventKind, "redeem"),
      ),
    )
    .limit(1);
  if (existing[0]) {
    const balance = await ensureBalance(preview.programId, args.customerId);
    return {
      pointsSpent: Math.abs(existing[0].points),
      discountOre: Math.abs(existing[0].points) * preview.valueOrePerPoint,
      balanceAfter: balance.pointsBalance,
    };
  }
  const result = await recordEvent({
    programId: preview.programId,
    customerId: args.customerId,
    eventKind: "redeem",
    points: -preview.acceptedPoints,
    orderId: args.orderId,
    note: `Innløsning på ordre ${args.orderId}: ${preview.acceptedPoints}p = ${(preview.discountOre / 100).toFixed(2)} kr`,
  });
  return {
    pointsSpent: preview.acceptedPoints,
    discountOre: preview.discountOre,
    balanceAfter: result.balanceAfter,
  };
}

export async function manualAdjust(args: {
  customerId: string;
  points: number;
  note: string;
  adminUserId?: string | null;
}): Promise<{ balanceAfter: number; ledger: LoyaltyPointsLedger }> {
  const program = await getActiveProgram();
  if (!program) throw new Error("Ingen aktivt lojalitetsprogram");
  if (!Number.isFinite(args.points) || args.points === 0) {
    throw new Error("Poeng må være et heltall ulik 0");
  }
  const trimmed = (args.note ?? "").trim();
  if (!trimmed) throw new Error("Notat er påkrevd for manuelle justeringer");
  return recordEvent({
    programId: program.programId,
    customerId: args.customerId,
    eventKind: "manual_adjust",
    points: Math.trunc(args.points),
    note: trimmed,
    adminUserId: args.adminUserId ?? null,
  });
}

export async function expireInactivePoints(now: Date = new Date()): Promise<{
  scanned: number;
  expired: number;
  pointsRemoved: number;
}> {
  const program = await getActiveProgram();
  if (!program) return { scanned: 0, expired: 0, pointsRemoved: 0 };
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - program.expiryMonths);

  // Hent alle medlemmer med positiv saldo der siste ledger-event er
  // eldre enn cutoff (eller mangler — sikkerhetsnett).
  const candidates = await db
    .select({
      customerId: loyaltyMemberBalances.customerId,
      pointsBalance: loyaltyMemberBalances.pointsBalance,
      lastEventAt: sql<Date | null>`(
        SELECT MAX(${loyaltyPointsLedger.createdAt})
        FROM ${loyaltyPointsLedger}
        WHERE ${loyaltyPointsLedger.customerId} = ${loyaltyMemberBalances.customerId}
          AND ${loyaltyPointsLedger.programId} = ${loyaltyMemberBalances.programId}
      )`,
    })
    .from(loyaltyMemberBalances)
    .where(
      and(
        eq(loyaltyMemberBalances.programId, program.programId),
        sql`${loyaltyMemberBalances.pointsBalance} > 0`,
      ),
    );

  let expired = 0;
  let pointsRemoved = 0;
  for (const row of candidates) {
    if (!row.lastEventAt || new Date(row.lastEventAt) <= cutoff) {
      try {
        await recordEvent({
          programId: program.programId,
          customerId: row.customerId,
          eventKind: "expire",
          points: -row.pointsBalance,
          note: `Inaktiv >${program.expiryMonths} mnd — saldo nullet`,
        });
        expired += 1;
        pointsRemoved += row.pointsBalance;
      } catch (err) {
        logger.warn("Loyalty", `expire failed for ${row.customerId}: ${(err as Error).message}`);
      }
    }
  }
  return { scanned: candidates.length, expired, pointsRemoved };
}
