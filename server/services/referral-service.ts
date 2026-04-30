// Task #453 — Verv-en-venn-engine.
//
// Genererer personlige verve-koder for hver kunde og håndterer konvertering
// (når den vervede kunden gjør sin første ordre). Konvertering fyrer av
// dobbel belønning: både referrer og referee får poeng.

import { and, eq, isNull, or, desc } from "drizzle-orm";
import { db } from "../db";
import { referrals, type Referral } from "@shared/schema";
import { recordEvent, getActiveProgram } from "./loyalty-service";
import { logger } from "../logger";

// Default-belønning kan justeres senere via tier-config eller program-settings.
// Tallene er valgt så de gir en synlig "double-reward"-effekt uten å overstige
// den vanlige opptjening fra en bestilling.
export const REFERRAL_REWARD_REFERRER_DEFAULT = 200;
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

// Hent eller lag personlig kode for kunden. Idempotent: én aktiv kode per
// kunde. Hvis koden tilfeldigvis kolliderer prøver vi noen ekstra suffix.
export async function getOrCreateReferralCode(customerId: string): Promise<{ code: string; createdNew: boolean }> {
  const existing = await db
    .select({ code: referrals.code })
    .from(referrals)
    .where(and(eq(referrals.referrerCustomerId, customerId), isNull(referrals.refereeCustomerId)))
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

// Marker en referral som "konvertert" når den vervede kunden gjør sin første
// ordre. Idempotent: hvis referralen allerede er konvertert returnerer vi
// uten å dele ut nye poeng. `refereeCustomerId` må samsvare med faktisk kunde.
export async function convertReferral(args: {
  code: string;
  refereeCustomerId: string;
  refereeOrderId: string;
}): Promise<{ converted: boolean; referrerPoints: number; refereePoints: number; referrerId: string | null }> {
  const referral = await findReferralByCode(args.code);
  if (!referral) {
    return { converted: false, referrerPoints: 0, refereePoints: 0, referrerId: null };
  }
  if (referral.status === "converted" || referral.refereeCustomerId === args.refereeCustomerId) {
    // Allerede konvertert (eller samme referee — idempotent retry).
    if (referral.status !== "converted") {
      return { converted: false, referrerPoints: 0, refereePoints: 0, referrerId: referral.referrerCustomerId };
    }
    return {
      converted: true,
      referrerPoints: referral.rewardPointsReferrer,
      refereePoints: referral.rewardPointsReferee,
      referrerId: referral.referrerCustomerId,
    };
  }
  if (referral.referrerCustomerId === args.refereeCustomerId) {
    // En kunde kan ikke verve seg selv.
    return { converted: false, referrerPoints: 0, refereePoints: 0, referrerId: referral.referrerCustomerId };
  }

  const program = await getActiveProgram();
  if (!program) {
    return { converted: false, referrerPoints: 0, refereePoints: 0, referrerId: referral.referrerCustomerId };
  }

  // Marker konvertert først; hvis poeng-utdelinga svikter gir vi opp uten å
  // rulle tilbake — ledgerne er audit-able og admin kan korrigere.
  await db
    .update(referrals)
    .set({
      refereeCustomerId: args.refereeCustomerId,
      convertedOrderId: args.refereeOrderId,
      convertedAt: new Date(),
      status: "converted",
    })
    .where(eq(referrals.id, referral.id));

  // Dobbel belønning — én ledger-rad per part så historikken er tydelig.
  try {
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
  } catch (err) {
    logger.error("Referral", `Failed to award conversion points: ${(err as Error).message}`);
  }

  return {
    converted: true,
    referrerPoints: referral.rewardPointsReferrer,
    refereePoints: referral.rewardPointsReferee,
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
