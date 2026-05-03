// Task #453 — Verv-en-venn-engine.
//
// Genererer personlige verve-koder for hver kunde og håndterer konvertering
// (når den vervede kunden gjør sin første ordre). Konvertering fyrer av
// dobbel belønning: både referrer og referee får poeng.

import { eq, desc } from "drizzle-orm";
import { db } from "../db";
import { referrals, type Referral } from "@shared/schema";
import { recordEvent, getActiveProgram } from "./loyalty-service";
import { logger } from "../logger";

// Default-belønning kan justeres senere via tier-config eller program-settings.
// Tallene er valgt så de gir en synlig "double-reward"-effekt uten å overstige
// den vanlige opptjening fra en bestilling.
export const REFERRAL_REWARD_REFERRER_DEFAULT = 500;
export const REFERRAL_REWARD_REFEREE_DEFAULT = 200;

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generateCode(seed: string): string {
  // Lag en 8-tegns kode som er lett å lese (ingen 0/O/1/I) og deterministisk
  // i hash-form for samme seed (kunde-id), så vi kan slå opp uten å lese
  // en hel tabell.
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += ALPHABET[hash % ALPHABET.length];
    hash = Math.floor(hash / ALPHABET.length) || (hash * 17 + i + 7) >>> 0;
  }
  return out;
}

// Hent eller lag personlig kode for kunden. Task #805 — koden er
// PERMANENT per kunde og kan brukes om igjen for et ubegrenset antall
// konverteringer. Vi slår derfor opp på `referrerCustomerId` alene
// (uten å kreve at `refereeCustomerId` er null) — konvertering muterer
// ikke lenger denne raden, så den eldste raden er fortsatt kundens
// gjeldende kode.
export async function getOrCreateReferralCode(customerId: string): Promise<{ code: string; createdNew: boolean }> {
  const existing = await db
    .select({ code: referrals.code })
    .from(referrals)
    .where(eq(referrals.referrerCustomerId, customerId))
    .orderBy(desc(referrals.createdAt))
    .limit(1);
  if (existing[0]) return { code: existing[0].code, createdNew: false };

  for (let attempt = 0; attempt < 5; attempt++) {
    const seed = attempt === 0 ? customerId : `${customerId}-${attempt}`;
    const code = generateCode(seed);
    try {
      await db.insert(referrals).values({
        referrerCustomerId: customerId,
        code,
        status: "pending",
        rewardPointsReferrer: REFERRAL_REWARD_REFERRER_DEFAULT,
        rewardPointsReferee: REFERRAL_REWARD_REFEREE_DEFAULT,
      });
      return { code, createdNew: true };
    } catch (err) {
      // Unique-violation → prøv en ny seed.
      if (attempt === 4) throw err;
    }
  }
  throw new Error("Kunne ikke generere unik verve-kode");
}

// Slå opp en kode (case-insensitive), returnerer null hvis ikke funnet.
export async function findReferralByCode(code: string): Promise<Referral | null> {
  const trimmed = code.trim().toUpperCase();
  if (!trimmed) return null;
  const rows = await db.select().from(referrals).where(eq(referrals.code, trimmed)).limit(1);
  return rows[0] ?? null;
}

// Konverter en referral når den vervede kunden får ordren sin LEVERT
// (Task #805 — flyttet fra checkout-tid til delivery-tid). Verver-koden
// er permanent; vi muterer derfor IKKE registry-raden i `referrals`.
// Idempotency håndteres av `addCredit({ idempotent: true })` som dedup-er
// på (customerId, kind='referral', referralId) — så samme referee+kode
// kan trygt prøve igjen uten å dobbel-kreditere. En ny referee med
// samme kode får sin egen unike (refereeCustomerId, referralId)-kombo
// og krediteres som ventet.
export async function convertReferral(args: {
  code: string;
  refereeCustomerId: string;
  refereeOrderId: string;
}): Promise<{ converted: boolean; referrerPoints: number; refereePoints: number; referrerId: string | null }> {
  const referral = await findReferralByCode(args.code);
  if (!referral) {
    return { converted: false, referrerPoints: 0, refereePoints: 0, referrerId: null };
  }
  if (referral.referrerCustomerId === args.refereeCustomerId) {
    // En kunde kan ikke verve seg selv.
    return { converted: false, referrerPoints: 0, refereePoints: 0, referrerId: referral.referrerCustomerId };
  }

  // Lojalitets-poeng (kun hvis program er aktivt). recordEvent er ikke
  // idempotent, så vi gjør en lett pre-sjekk via ledger for å unngå
  // dobbel utdeling ved retry.
  const program = await getActiveProgram();
  let referrerPoints = 0;
  let refereePoints = 0;
  if (program) {
    try {
      const { loyaltyPointsLedger } = await import("@shared/schema");
      const { and: andOp } = await import("drizzle-orm");
      const already = await db
        .select({ id: loyaltyPointsLedger.id })
        .from(loyaltyPointsLedger)
        .where(andOp(
          eq(loyaltyPointsLedger.referralId, referral.id),
          eq(loyaltyPointsLedger.customerId, args.refereeCustomerId),
        ))
        .limit(1);
      if (already.length === 0) {
        await recordEvent({
          programId: program.programId,
          customerId: referral.referrerCustomerId,
          eventKind: "referral_completed",
          points: referral.rewardPointsReferrer,
          referralId: referral.id,
          orderId: args.refereeOrderId,
          note: `Verve-bonus for konvertering`,
        });
        await recordEvent({
          programId: program.programId,
          customerId: args.refereeCustomerId,
          eventKind: "referral_signup",
          points: referral.rewardPointsReferee,
          referralId: referral.id,
          orderId: args.refereeOrderId,
          note: `Velkomst-bonus fra verve-lenke`,
        });
        referrerPoints = referral.rewardPointsReferrer;
        refereePoints = referral.rewardPointsReferee;
      }
    } catch (err) {
      logger.error("Referral", `Failed to award conversion points: ${(err as Error).message}`);
    }
  }

  // Task #748/#805 — flat 100 kr kreditt til BÅDE verver og vervet kunde
  // ved leveranse. Idempotent på (customerId, kind='referral', referralId)
  // i credit-service.
  try {
    const creditSvc = await import("./credit-service");
    const REFERRAL_CREDIT_KR = creditSvc.REFERRAL_CREDIT_DEFAULT;
    await creditSvc.addCredit({
      customerId: referral.referrerCustomerId,
      amount: REFERRAL_CREDIT_KR,
      kind: "referral",
      note: `Verve-bonus — kode ${referral.code}`,
      referralId: referral.id,
      orderId: args.refereeOrderId,
      idempotent: true,
    });
    await creditSvc.addCredit({
      customerId: args.refereeCustomerId,
      amount: REFERRAL_CREDIT_KR,
      kind: "referral",
      note: `Velkomst-bonus fra verve-lenke ${referral.code}`,
      referralId: referral.id,
      orderId: args.refereeOrderId,
      idempotent: true,
    });
  } catch (err) {
    logger.error("Referral", `Failed to grant referral credit: ${(err as Error).message}`);
  }

  return {
    converted: true,
    referrerPoints,
    refereePoints,
    referrerId: referral.referrerCustomerId,
  };
}

// List alle referrals der en kunde er referrer — brukes på Min-side.
export async function listReferralsForCustomer(customerId: string): Promise<Referral[]> {
  return db
    .select()
    .from(referrals)
    .where(eq(referrals.referrerCustomerId, customerId))
    .orderBy(desc(referrals.createdAt))
    .limit(50);
}
