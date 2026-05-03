// Task #748 — Etter-kjøp-engasjement: enkel intern kreditt-saldo per kunde.
//
// Dette er en flat ledger over `customer_credits`. Saldo regnes som
// SUM(amount) per kunde — positive rader er utbetalte kreditter
// (anmeldelser, referrals, manuell justering), negative er innløsning
// ved kjøp. Innløsning er kun tillatt på kjøp i kassen, ikke på
// abonnements-fornying — det håndheves ved at kun checkout-kallene
// kaller `redeemCredit()` med en `orderId`.
//
// PENGEENHETER: alle beløp lagres i ØRE (minor units) for å være
// konsistente med `orders.orderValue`, `checkoutSubmitSchema.orderAmount`
// og resten av betalings-pipelinen. UI-/email-formatering deler på
// 100 for å vise kroner.
//
// Når et fullverdig lojalitets-/poengsystem er på plass kan dette
// erstattes uten å endre kallsteder ved at vi reservar `getBalance`/
// `addCredit`/`redeemCredit`-API-et.

import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { customerCredits, type CustomerCredit, type InsertCustomerCredit } from "@shared/schema";
import { logger } from "../logger";

// Beløp i øre (1 NOK = 100 øre).
export const REVIEW_TEXT_CREDIT = 10000;     // 100 kr
export const REVIEW_VIDEO_CREDIT = 50000;    // 500 kr
export const REFERRAL_CREDIT_DEFAULT = 10000; // 100 kr

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbOrTx = typeof db | DbTx;

export async function getBalance(customerId: string, tx: DbOrTx = db): Promise<number> {
  if (!customerId) return 0;
  const rows = await tx
    .select({ total: sql<number>`COALESCE(SUM(${customerCredits.amount}), 0)::int` })
    .from(customerCredits)
    .where(eq(customerCredits.customerId, customerId));
  return rows[0]?.total ?? 0;
}

export async function listForCustomer(customerId: string, limit = 50): Promise<CustomerCredit[]> {
  if (!customerId) return [];
  return db
    .select()
    .from(customerCredits)
    .where(eq(customerCredits.customerId, customerId))
    .orderBy(desc(customerCredits.createdAt))
    .limit(limit);
}

export async function addCredit(args: {
  customerId: string;
  amount: number;
  kind: InsertCustomerCredit["kind"];
  note?: string;
  orderId?: string | null;
  reviewId?: string | null;
  videoReviewId?: string | null;
  referralId?: string | null;
  /** Hvis satt: hopp over hvis vi allerede har en rad med samme kind + reviewId/videoReviewId/referralId. */
  idempotent?: boolean;
}): Promise<CustomerCredit | null> {
  if (!args.customerId || !args.amount || args.amount <= 0) return null;

  if (args.idempotent) {
    const where = [eq(customerCredits.customerId, args.customerId), eq(customerCredits.kind, args.kind)];
    if (args.reviewId) where.push(eq(customerCredits.reviewId, args.reviewId));
    else if (args.videoReviewId) where.push(eq(customerCredits.videoReviewId, args.videoReviewId));
    else if (args.referralId) where.push(eq(customerCredits.referralId, args.referralId));
    if (where.length >= 3) {
      const existing = await db.select().from(customerCredits).where(and(...where)).limit(1);
      if (existing[0]) return existing[0];
    }
  }

  try {
    const [row] = await db
      .insert(customerCredits)
      .values({
        customerId: args.customerId,
        amount: args.amount,
        kind: args.kind,
        note: args.note ?? null,
        orderId: args.orderId ?? null,
        reviewId: args.reviewId ?? null,
        videoReviewId: args.videoReviewId ?? null,
        referralId: args.referralId ?? null,
      })
      .returning();
    return row;
  } catch (err) {
    logger.error("CreditService", `addCredit failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * Trekk kreditt mot en bestilling (ikke abo-fornying). Beløp i øre.
 * Kappes automatisk mot tilgjengelig saldo og innsendt orderTotal slik
 * at saldo ikke kan gå under 0 og kreditten ikke kan overskride
 * ordreverdien. Returnerer faktisk innløst beløp (i øre).
 *
 * Når den brukes inne i en transaksjon (anbefalt fra checkout-pipeline):
 * sender inn `tx`. Da kjøres balance-sjekk og debit-insert i samme
 * transaksjon med en serialiserende `pg_advisory_xact_lock` på
 * customerId — to parallelle checkouts mot samme kunde kan ikke
 * begge "se" full saldo før den ene har skrevet debit.
 */
export async function redeemCredit(args: {
  customerId: string;
  orderId: string;
  requestedAmount: number;
  orderTotal: number;
}, tx: DbOrTx = db): Promise<number> {
  if (!args.customerId || !args.orderId) return 0;
  // Lås customerId for resten av transaksjonen (no-op utenfor txn).
  // hashtext(uuid) → int → advisory-lås-key. Per-kunde, slik at ulike
  // kunder kan checkoutte parallelt.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${args.customerId})::bigint)`);
  const balance = await getBalance(args.customerId, tx);
  if (balance <= 0) return 0;
  const cap = Math.max(0, Math.min(balance, Math.floor(args.requestedAmount), Math.floor(args.orderTotal)));
  if (cap <= 0) return 0;
  await tx.insert(customerCredits).values({
    customerId: args.customerId,
    amount: -cap,
    kind: "redeem",
    note: `Innløst ved kjøp ordre ${args.orderId}`,
    orderId: args.orderId,
  });
  return cap;
}
