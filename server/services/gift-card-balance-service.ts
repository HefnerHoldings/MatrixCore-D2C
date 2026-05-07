// Multi-front gavekort-saldo-engine.

import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
  giftCards,
  giftCardTransactions,
  automationRuns,
  type GiftCard,
  type GiftCardTransaction,
  type GiftCardStatus,
  type GiftCardScope,
} from "@shared/schema";

// Eksportert slik at orders.ts og storage-laget kan typete transaksjons-
// parametere uten å falle tilbake til `as unknown`-cast.
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
// En "executor" er enten `db` eller en aktiv transaksjon — begge støtter
// .insert() med samme signatur, så storage-funksjoner kan ta enten/eller.
export type DbOrTx = typeof db | Tx;
import { logger } from "../logger";
import { ensureGiftCardBalanceTables } from "./gift-card-balance-ensure";

// Lazy schema-ensure: hvis boot-ensure feilet eller racer med første
// request får vi en deterministisk DDL-runde før første DB-treff. Selve
// ensureGiftCardBalanceTables er memoisert og no-op etter første kall.
async function ensureTablesOnce(): Promise<void> {
  await ensureGiftCardBalanceTables();
}

const TAG = "GiftCardBalance";

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const DEFAULT_EXPIRY_MONTHS = 12;

export function generateGiftCardCode(): string {
  let body = "";
  for (let i = 0; i < 12; i++) {
    body += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return `GC-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

export function normalizeGiftCardCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export function maskCode(code: string): string {
  const n = normalizeGiftCardCode(code);
  if (n.length <= 7) return "GC-****-****-****";
  return `${n.slice(0, 7)}-****-****`;
}

export function defaultExpiryFromNow(now: Date = new Date()): Date {
  const out = new Date(now);
  out.setMonth(out.getMonth() + DEFAULT_EXPIRY_MONTHS);
  return out;
}

export class GiftCardError extends Error {
  constructor(public reason: GiftCardErrorReason, message: string) {
    super(message);
    this.name = "GiftCardError";
  }
}

export type GiftCardErrorReason =
  | "not_found"
  | "expired"
  | "blocked"
  | "voided"
  | "exhausted"
  | "insufficient_balance"
  | "invalid_amount"
  | "currency_mismatch"
  | "front_not_allowed"
  | "reservation_not_found"
  | "reservation_already_finalized";

export interface IssueInput {
  amountOre: number;
  issuedFrontId?: string | null;
  customerId?: string | null;
  recipientEmail?: string | null;
  recipientName?: string | null;
  designId?: string | null;
  purchaseOrderId?: string | null;
  expiresAt?: Date | null;
  note?: string | null;
  performedBy?: string | null;
  frontScope?: GiftCardScope;
  frontIds?: string[];
  issueSource?: string | null;
  sourceId?: string | null;
  metadata?: Record<string, unknown>;
  code?: string;
}

export async function issueGiftCard(input: IssueInput): Promise<GiftCard> {
  await ensureTablesOnce();
  const amount = Math.trunc(input.amountOre);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new GiftCardError("invalid_amount", "Gavekort-beløp må være > 0 øre");
  }
  if (input.issueSource && input.sourceId) {
    const [existing] = await db
      .select()
      .from(giftCards)
      .where(and(eq(giftCards.issueSource, input.issueSource), eq(giftCards.sourceId, input.sourceId)))
      .limit(1);
    if (existing) {
      logger.info(TAG, `Idempotens-treff på (${input.issueSource}, ${input.sourceId}) → returnerer eksisterende kort ${maskCode(existing.code)}`);
      return existing;
    }
  }
  const expiresAt = input.expiresAt === undefined ? defaultExpiryFromNow() : input.expiresAt;
  const frontScope: GiftCardScope = input.frontScope ?? "global";
  const frontIds = input.frontIds ?? [];
  if (frontScope === "fronts" && frontIds.length === 0) {
    throw new GiftCardError("invalid_amount", "frontScope=fronts krever minst én frontId");
  }
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = input.code ? normalizeGiftCardCode(input.code) : generateGiftCardCode();
    try {
      const card = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(giftCards)
          .values({
            code,
            initialBalanceOre: amount,
            currentBalanceOre: amount,
            status: "active",
            frontScope,
            frontIds,
            issuedFrontId: input.issuedFrontId ?? null,
            customerId: input.customerId ?? null,
            recipientEmail: input.recipientEmail ?? null,
            recipientName: input.recipientName ?? null,
            designId: input.designId ?? null,
            purchaseOrderId: input.purchaseOrderId ?? null,
            issueSource: input.issueSource ?? null,
            sourceId: input.sourceId ?? null,
            metadata: input.metadata ?? {},
            expiresAt,
            note: input.note ?? null,
          })
          .returning();
        await tx.insert(giftCardTransactions).values({
          giftCardId: created.id,
          kind: "issue",
          amountOre: amount,
          balanceAfterOre: amount,
          frontId: input.issuedFrontId ?? null,
          orderId: input.purchaseOrderId ?? null,
          customerId: input.customerId ?? null,
          performedBy: input.performedBy ?? null,
          note: input.note ?? null,
        });
        return created;
      });
      logger.info(TAG, `Utstedte gavekort ${maskCode(card.code)} (${amount} øre, scope=${frontScope})`, {
        cardId: card.id,
        issuedFrontId: input.issuedFrontId ?? null,
      });
      return card;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (input.issueSource && input.sourceId && /gift_cards_source_uq/i.test(msg)) {
        const [existing] = await db
          .select()
          .from(giftCards)
          .where(and(eq(giftCards.issueSource, input.issueSource), eq(giftCards.sourceId, input.sourceId)))
          .limit(1);
        if (existing) return existing;
      }
      if (input.code) throw err;
    }
  }
  throw lastErr ?? new Error("Kunne ikke generere unik gavekort-kode etter 5 forsøk");
}

export interface CardLookupResult {
  card: GiftCard;
  balanceOre: number;
  redeemable: boolean;
}

async function lookupCardByCodeInternal(rawCode: string): Promise<CardLookupResult | null> {
  const code = normalizeGiftCardCode(rawCode);
  if (!code) return null;
  const [card] = await db.select().from(giftCards).where(eq(giftCards.code, code)).limit(1);
  if (!card) return null;
  const now = new Date();
  const isExpired = card.expiresAt ? card.expiresAt.getTime() <= now.getTime() : false;
  const redeemable =
    card.status === "active" && !isExpired && card.currentBalanceOre > 0;
  return { card, balanceOre: card.currentBalanceOre, redeemable };
}

function assertFrontAllowed(card: GiftCard, frontId: string | null | undefined): void {
  if (card.frontScope === "fronts") {
    if (!frontId || !(card.frontIds as string[]).includes(frontId)) {
      throw new GiftCardError(
        "front_not_allowed",
        "Gavekortet kan ikke brukes på denne butikken",
      );
    }
  }
}

export async function lookupCardForFront(rawCode: string, frontId: string | null): Promise<CardLookupResult | null> {
  await ensureTablesOnce();
  const result = await lookupCardByCodeInternal(rawCode);
  if (!result) return null;
  if (result.card.frontScope === "fronts") {
    if (!frontId || !(result.card.frontIds as string[]).includes(frontId)) {
      return null;
    }
  }
  return result;
}

export interface ReservationInput {
  code: string;
  amountOre: number;
  frontId: string | null;
  customerId?: string | null;
  performedBy?: string | null;
  note?: string | null;
}

export interface ReservationResult {
  card: GiftCard;
  amountReservedOre: number;
  balanceAfterOre: number;
  reservationToken: string;
  transactionId: string;
}

export async function reserveRedemption(input: ReservationInput): Promise<ReservationResult> {
  await ensureTablesOnce();
  const amount = Math.trunc(input.amountOre);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new GiftCardError("invalid_amount", "Innløsnings-beløp må være > 0 øre");
  }
  const code = normalizeGiftCardCode(input.code);
  const reservationToken = `rsv_${crypto.randomBytes(12).toString("hex")}`;
  return await db.transaction(async (tx) => {
    const [card] = await tx.select().from(giftCards).where(eq(giftCards.code, code)).limit(1);
    if (!card) throw new GiftCardError("not_found", "Gavekort finnes ikke");
    if (card.status === "blocked") throw new GiftCardError("blocked", "Gavekortet er sperret");
    if (card.status === "voided") throw new GiftCardError("voided", "Gavekortet er annullert");
    if (card.status === "expired") throw new GiftCardError("expired", "Gavekortet er utløpt");
    const now = new Date();
    if (card.expiresAt && card.expiresAt.getTime() <= now.getTime()) {
      throw new GiftCardError("expired", "Gavekortet er utløpt");
    }
    if (card.status === "exhausted" || card.currentBalanceOre <= 0) {
      throw new GiftCardError("exhausted", "Gavekortet er brukt opp");
    }
    assertFrontAllowed(card, input.frontId);
    if (amount > card.currentBalanceOre) {
      throw new GiftCardError(
        "insufficient_balance",
        `Saldo (${card.currentBalanceOre} øre) er mindre enn forsøkt trekk (${amount} øre)`,
      );
    }
    const newBalance = card.currentBalanceOre - amount;
    const newStatus: GiftCardStatus = newBalance === 0 ? "exhausted" : (card.status as GiftCardStatus);
    const updated = await tx
      .update(giftCards)
      .set({ currentBalanceOre: newBalance, status: newStatus, updatedAt: new Date() })
      .where(
        and(
          eq(giftCards.id, card.id),
          eq(giftCards.currentBalanceOre, card.currentBalanceOre),
        ),
      )
      .returning();
    if (updated.length === 0) {
      throw new GiftCardError(
        "insufficient_balance",
        "Saldo ble endret av en annen transaksjon — prøv igjen",
      );
    }
    const noteWithToken = input.note ? `${input.note} [${reservationToken}]` : `[${reservationToken}]`;
    const [tx_row] = await tx
      .insert(giftCardTransactions)
      .values({
        giftCardId: card.id,
        kind: "redeem",
        amountOre: -amount,
        balanceAfterOre: newBalance,
        frontId: input.frontId,
        orderId: null,
        customerId: input.customerId ?? null,
        performedBy: input.performedBy ?? null,
        note: noteWithToken,
      })
      .returning();
    return {
      card: updated[0],
      amountReservedOre: amount,
      balanceAfterOre: newBalance,
      reservationToken,
      transactionId: tx_row.id,
    };
  });
}

// Atomisk innløsning som kjøres INNI ordre-transaksjonen. Dette
// erstatter reserve+finalize-paret for kasse-flowet og garanterer at
// gavekort-debet og ordre-rad enten begge committes eller begge
// rulles tilbake — ingen orphan-vinduer, ingen 500-er som kan etterlate
// rabattert ordre uten matching ledger-rad.
export interface InTxRedemptionInput {
  code: string;
  amountOre: number;
  frontId: string | null;
  customerId?: string | null;
  orderId: string;
  performedBy?: string | null;
  note?: string | null;
}

export interface InTxRedemptionResult {
  giftCardId: string;
  amountOre: number;
  balanceAfterOre: number;
  transactionId: string;
}

export async function redeemGiftCardInTx(
  tx: Tx,
  input: InTxRedemptionInput,
): Promise<InTxRedemptionResult> {
  const amount = Math.trunc(input.amountOre);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new GiftCardError("invalid_amount", "Innløsnings-beløp må være > 0 øre");
  }
  const code = normalizeGiftCardCode(input.code);
  const [card] = await tx.select().from(giftCards).where(eq(giftCards.code, code)).limit(1);
  if (!card) throw new GiftCardError("not_found", "Gavekort finnes ikke");
  if (card.status === "blocked") throw new GiftCardError("blocked", "Gavekortet er sperret");
  if (card.status === "voided") throw new GiftCardError("voided", "Gavekortet er annullert");
  if (card.status === "expired") throw new GiftCardError("expired", "Gavekortet er utløpt");
  const now = new Date();
  if (card.expiresAt && card.expiresAt.getTime() <= now.getTime()) {
    throw new GiftCardError("expired", "Gavekortet er utløpt");
  }
  if (card.status === "exhausted" || card.currentBalanceOre <= 0) {
    throw new GiftCardError("exhausted", "Gavekortet er brukt opp");
  }
  assertFrontAllowed(card, input.frontId);
  if (amount > card.currentBalanceOre) {
    throw new GiftCardError(
      "insufficient_balance",
      `Saldo (${card.currentBalanceOre} øre) er mindre enn forsøkt trekk (${amount} øre)`,
    );
  }
  const newBalance = card.currentBalanceOre - amount;
  const newStatus: GiftCardStatus = newBalance === 0 ? "exhausted" : (card.status as GiftCardStatus);
  const updated = await tx
    .update(giftCards)
    .set({ currentBalanceOre: newBalance, status: newStatus, updatedAt: new Date() })
    .where(
      and(
        eq(giftCards.id, card.id),
        eq(giftCards.currentBalanceOre, card.currentBalanceOre),
      ),
    )
    .returning();
  if (updated.length === 0) {
    throw new GiftCardError(
      "insufficient_balance",
      "Saldo ble endret av en annen transaksjon — prøv igjen",
    );
  }
  const [tx_row] = await tx
    .insert(giftCardTransactions)
    .values({
      giftCardId: card.id,
      kind: "redeem",
      amountOre: -amount,
      balanceAfterOre: newBalance,
      frontId: input.frontId,
      orderId: input.orderId,
      customerId: input.customerId ?? null,
      performedBy: input.performedBy ?? null,
      note: input.note ?? null,
    })
    .returning();
  return {
    giftCardId: card.id,
    amountOre: amount,
    balanceAfterOre: newBalance,
    transactionId: tx_row.id,
  };
}

export async function finalizeRedemption(reservationToken: string, orderId: string): Promise<void> {
  const result = await db
    .update(giftCardTransactions)
    .set({ orderId })
    .where(
      and(
        sql`${giftCardTransactions.note} LIKE ${`%[${reservationToken}]%`}`,
        eq(giftCardTransactions.kind, "redeem"),
        isNull(giftCardTransactions.orderId),
      ),
    )
    .returning({ id: giftCardTransactions.id });
  if (result.length === 0) {
    const [existing] = await db
      .select()
      .from(giftCardTransactions)
      .where(sql`${giftCardTransactions.note} LIKE ${`%[${reservationToken}]%`}`)
      .limit(1);
    if (!existing) {
      throw new GiftCardError("reservation_not_found", `Reservasjon ${reservationToken} finnes ikke`);
    }
  }
}

export async function releaseReservation(reservationToken: string, reason: string, frontId: string | null): Promise<void> {
  await db.transaction(async (tx) => {
    const [redeemTx] = await tx
      .select()
      .from(giftCardTransactions)
      .where(
        and(
          sql`${giftCardTransactions.note} LIKE ${`%[${reservationToken}]%`}`,
          eq(giftCardTransactions.kind, "redeem"),
        ),
      )
      .limit(1);
    if (!redeemTx) return;
    const releasedMarker = `[released:${reservationToken}]`;
    const [alreadyReleased] = await tx
      .select()
      .from(giftCardTransactions)
      .where(
        and(
          sql`${giftCardTransactions.note} LIKE ${`%${releasedMarker}%`}`,
          eq(giftCardTransactions.kind, "refund"),
        ),
      )
      .limit(1);
    if (alreadyReleased) return;
    const refundAmount = Math.abs(redeemTx.amountOre);
    const [card] = await tx.select().from(giftCards).where(eq(giftCards.id, redeemTx.giftCardId)).limit(1);
    if (!card) return;
    const newBalance = card.currentBalanceOre + refundAmount;
    const newStatus: GiftCardStatus = card.status === "exhausted" ? "active" : (card.status as GiftCardStatus);
    await tx
      .update(giftCards)
      .set({ currentBalanceOre: newBalance, status: newStatus, updatedAt: new Date() })
      .where(eq(giftCards.id, card.id));
    await tx.insert(giftCardTransactions).values({
      giftCardId: card.id,
      kind: "refund",
      amountOre: refundAmount,
      balanceAfterOre: newBalance,
      frontId,
      orderId: null,
      customerId: redeemTx.customerId,
      performedBy: null,
      note: `${reason} ${releasedMarker}`,
    });
  });
}

export async function refundGiftCard(input: {
  giftCardId: string;
  amountOre: number;
  frontId?: string | null;
  orderId?: string | null;
  customerId?: string | null;
  performedBy?: string | null;
  note?: string | null;
}): Promise<{ balanceAfterOre: number }> {
  await ensureTablesOnce();
  const amount = Math.trunc(input.amountOre);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new GiftCardError("invalid_amount", "Refusjons-beløp må være > 0 øre");
  }
  return await db.transaction(async (tx) => {
    const [card] = await tx
      .select()
      .from(giftCards)
      .where(eq(giftCards.id, input.giftCardId))
      .limit(1);
    if (!card) throw new GiftCardError("not_found", "Gavekort finnes ikke");
    const newBalance = card.currentBalanceOre + amount;
    const newStatus: GiftCardStatus = card.status === "exhausted" ? "active" : (card.status as GiftCardStatus);
    await tx
      .update(giftCards)
      .set({ currentBalanceOre: newBalance, status: newStatus, updatedAt: new Date() })
      .where(eq(giftCards.id, card.id));
    await tx.insert(giftCardTransactions).values({
      giftCardId: card.id,
      kind: "refund",
      amountOre: amount,
      balanceAfterOre: newBalance,
      frontId: input.frontId ?? null,
      orderId: input.orderId ?? null,
      customerId: input.customerId ?? null,
      performedBy: input.performedBy ?? null,
      note: input.note ?? null,
    });
    return { balanceAfterOre: newBalance };
  });
}

export async function adjustGiftCard(input: {
  giftCardId: string;
  deltaOre: number;
  performedBy: string | null;
  note: string | null;
}): Promise<GiftCard> {
  await ensureTablesOnce();
  const delta = Math.trunc(input.deltaOre);
  if (!Number.isFinite(delta) || delta === 0) {
    throw new GiftCardError("invalid_amount", "Justerings-delta må være ulik 0");
  }
  return await db.transaction(async (tx) => {
    const [card] = await tx.select().from(giftCards).where(eq(giftCards.id, input.giftCardId)).limit(1);
    if (!card) throw new GiftCardError("not_found", "Gavekort finnes ikke");
    const newBalance = card.currentBalanceOre + delta;
    if (newBalance < 0) {
      throw new GiftCardError("insufficient_balance", "Justering ville gitt negativ saldo");
    }
    const newStatus: GiftCardStatus =
      newBalance === 0 ? "exhausted" : card.status === "exhausted" ? "active" : (card.status as GiftCardStatus);
    const [updated] = await tx
      .update(giftCards)
      .set({ currentBalanceOre: newBalance, status: newStatus, updatedAt: new Date() })
      .where(eq(giftCards.id, card.id))
      .returning();
    await tx.insert(giftCardTransactions).values({
      giftCardId: card.id,
      kind: "adjust",
      amountOre: delta,
      balanceAfterOre: newBalance,
      performedBy: input.performedBy,
      note: input.note,
    });
    return updated;
  });
}

export async function setGiftCardStatus(
  giftCardId: string,
  status: GiftCardStatus,
  opts: { performedBy: string | null; note: string | null },
): Promise<GiftCard> {
  await ensureTablesOnce();
  if (status === "voided") {
    throw new GiftCardError("invalid_amount", "Bruk voidGiftCard for å annullere et kort");
  }
  return await db.transaction(async (tx) => {
    const [card] = await tx.select().from(giftCards).where(eq(giftCards.id, giftCardId)).limit(1);
    if (!card) throw new GiftCardError("not_found", "Gavekort finnes ikke");
    if (card.status === "voided") {
      throw new GiftCardError("voided", "Annullerte kort kan ikke endres");
    }
    const [updated] = await tx
      .update(giftCards)
      .set({ status, updatedAt: new Date() })
      .where(eq(giftCards.id, giftCardId))
      .returning();
    await tx.insert(giftCardTransactions).values({
      giftCardId,
      kind: "adjust",
      amountOre: 0,
      balanceAfterOre: updated.currentBalanceOre,
      performedBy: opts.performedBy,
      note: opts.note ?? `status → ${status}`,
    });
    return updated;
  });
}

export async function voidGiftCard(
  giftCardId: string,
  opts: { performedBy: string | null; note: string | null },
): Promise<GiftCard> {
  await ensureTablesOnce();
  return await db.transaction(async (tx) => {
    const [card] = await tx.select().from(giftCards).where(eq(giftCards.id, giftCardId)).limit(1);
    if (!card) throw new GiftCardError("not_found", "Gavekort finnes ikke");
    if (card.status === "voided") return card;
    const previousBalance = card.currentBalanceOre;
    const [updated] = await tx
      .update(giftCards)
      .set({ status: "voided", currentBalanceOre: 0, updatedAt: new Date() })
      .where(eq(giftCards.id, giftCardId))
      .returning();
    if (previousBalance > 0) {
      await tx.insert(giftCardTransactions).values({
        giftCardId,
        kind: "void",
        amountOre: -previousBalance,
        balanceAfterOre: 0,
        performedBy: opts.performedBy,
        note: opts.note ?? "Annullert av admin",
      });
    }
    return updated;
  });
}

export async function linkRedemptionToOrder(transactionId: string, orderId: string): Promise<void> {
  await db
    .update(giftCardTransactions)
    .set({ orderId })
    .where(and(eq(giftCardTransactions.id, transactionId), isNull(giftCardTransactions.orderId)));
}

export async function listCardsForCustomer(customerId: string): Promise<GiftCard[]> {
  await ensureTablesOnce();
  return db
    .select()
    .from(giftCards)
    .where(eq(giftCards.customerId, customerId))
    .orderBy(desc(giftCards.createdAt));
}

// Min-side-oppslag: returner kort som er bundet til kundens id ELLER
// kort utstedt til kundens verifiserte session-epost (men hvor admin
// ikke knyttet customerId ved utstedelse). Dette dekker det vanligste
// admin-flowet (admin skriver bare e-post i utstedelses-skjemaet) og
// hindrer at kortene blir usynlige på Min side.
export async function listCardsForCustomerOrEmail(
  customerId: string,
  email: string | null,
): Promise<GiftCard[]> {
  await ensureTablesOnce();
  const normalizedEmail = email ? email.trim().toLowerCase() : null;
  if (!normalizedEmail) {
    return listCardsForCustomer(customerId);
  }
  return db
    .select()
    .from(giftCards)
    .where(
      or(
        eq(giftCards.customerId, customerId),
        and(
          isNull(giftCards.customerId),
          sql`lower(${giftCards.recipientEmail}) = ${normalizedEmail}`,
        ),
      ),
    )
    .orderBy(desc(giftCards.createdAt));
}

// ---------------------------------------------------------------------
// Re-autentisert visning av full gavekort-kode (Task #1444).
//
// Min side viser bare en maskert kode (GC-XXXX-****-****). For å
// hindre lekkasje hvis skjermen står åpen krever vi en frisk
// engangskode (SMS eller e-post) før vi avslører hele koden.
// Avsløringen logges i `gift_cards.metadata.revealAudit` slik at
// admin kan se i audit-loggen at og når kunden hentet ut full kode.
//
// Engangskoden lagres bcrypt-hashet i `gift_cards.metadata.reveal`
// med 5 minutters levetid og maks 5 forsøk. Etter vellykket
// verifisering forventer klienten at full kode kun vises i 60
// sekunder før den maskeres igjen — dette håndheves av UI-en.
// ---------------------------------------------------------------------
export const GIFT_CARD_REVEAL_CODE_TTL_MS = 5 * 60 * 1000;
export const GIFT_CARD_REVEAL_MAX_ATTEMPTS = 5;
export const GIFT_CARD_REVEAL_WINDOW_SEC = 60;

export type GiftCardRevealChannel = "sms" | "email";

interface RevealCodeRecord {
  codeHash: string;
  expiresAt: string;
  attempts: number;
  channel: GiftCardRevealChannel;
  destination: string;
  createdAt: string;
}

interface RevealAuditEntry {
  at: string;
  channel: GiftCardRevealChannel;
  destination: string;
  ipAddress: string | null;
}

interface GiftCardMetadataWithReveal {
  reveal?: RevealCodeRecord;
  revealAudit?: RevealAuditEntry[];
  [k: string]: unknown;
}

function readRevealMetadata(card: GiftCard): GiftCardMetadataWithReveal {
  const meta = (card.metadata ?? {}) as GiftCardMetadataWithReveal;
  return { ...meta };
}

function maskDestination(channel: GiftCardRevealChannel, destination: string): string {
  if (channel === "sms") {
    const last = destination.slice(-2);
    return `***${last}`;
  }
  const at = destination.indexOf("@");
  if (at <= 1) return destination;
  const local = destination.slice(0, at);
  const domain = destination.slice(at);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***${domain}`;
}

export async function getGiftCardOwnedByCustomer(
  giftCardId: string,
  customerId: string,
  customerEmail: string | null,
): Promise<GiftCard | null> {
  await ensureTablesOnce();
  const [card] = await db.select().from(giftCards).where(eq(giftCards.id, giftCardId)).limit(1);
  if (!card) return null;
  if (card.customerId === customerId) return card;
  if (!card.customerId && customerEmail && card.recipientEmail) {
    if (card.recipientEmail.trim().toLowerCase() === customerEmail.trim().toLowerCase()) return card;
  }
  return null;
}

export interface RequestRevealCodeResult {
  channel: GiftCardRevealChannel;
  destination: string;
  maskedDestination: string;
  rawCode: string;
  expiresAt: Date;
}

export async function startGiftCardReveal(input: {
  giftCardId: string;
  channel: GiftCardRevealChannel;
  destination: string;
}): Promise<RequestRevealCodeResult> {
  await ensureTablesOnce();
  const dest = input.destination.trim();
  if (!dest) throw new GiftCardError("invalid_amount", "Mangler destinasjon for engangskode");
  const [card] = await db.select().from(giftCards).where(eq(giftCards.id, input.giftCardId)).limit(1);
  if (!card) throw new GiftCardError("not_found", "Fant ikke gavekortet");

  const rawCode = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const codeHash = await bcrypt.hash(rawCode, 10);
  const expiresAt = new Date(Date.now() + GIFT_CARD_REVEAL_CODE_TTL_MS);

  const meta = readRevealMetadata(card);
  meta.reveal = {
    codeHash,
    expiresAt: expiresAt.toISOString(),
    attempts: 0,
    channel: input.channel,
    destination: dest,
    createdAt: new Date().toISOString(),
  };

  await db
    .update(giftCards)
    .set({ metadata: meta as unknown as Record<string, unknown>, updatedAt: new Date() })
    .where(eq(giftCards.id, card.id));

  return {
    channel: input.channel,
    destination: dest,
    maskedDestination: maskDestination(input.channel, dest),
    rawCode,
    expiresAt,
  };
}

export type RevealVerifyError =
  | "no_active_code"
  | "expired"
  | "too_many_attempts"
  | "code_mismatch";

export interface RevealVerifyResult {
  ok: true;
  code: string;
  revealExpiresAt: Date;
  channel: GiftCardRevealChannel;
}

export interface RevealVerifyFailure {
  ok: false;
  reason: RevealVerifyError;
  attemptsRemaining: number;
}

export async function verifyGiftCardReveal(input: {
  giftCardId: string;
  rawCode: string;
  ipAddress: string | null;
}): Promise<RevealVerifyResult | RevealVerifyFailure> {
  await ensureTablesOnce();
  const [card] = await db.select().from(giftCards).where(eq(giftCards.id, input.giftCardId)).limit(1);
  if (!card) throw new GiftCardError("not_found", "Fant ikke gavekortet");

  const meta = readRevealMetadata(card);
  const reveal = meta.reveal;
  if (!reveal) return { ok: false, reason: "no_active_code", attemptsRemaining: 0 };

  const now = new Date();
  const expiresAt = new Date(reveal.expiresAt);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) {
    delete meta.reveal;
    await db
      .update(giftCards)
      .set({ metadata: meta as unknown as Record<string, unknown>, updatedAt: new Date() })
      .where(eq(giftCards.id, card.id));
    return { ok: false, reason: "expired", attemptsRemaining: 0 };
  }

  if (reveal.attempts >= GIFT_CARD_REVEAL_MAX_ATTEMPTS) {
    delete meta.reveal;
    await db
      .update(giftCards)
      .set({ metadata: meta as unknown as Record<string, unknown>, updatedAt: new Date() })
      .where(eq(giftCards.id, card.id));
    return { ok: false, reason: "too_many_attempts", attemptsRemaining: 0 };
  }

  const matches = await bcrypt.compare(input.rawCode, reveal.codeHash);
  if (!matches) {
    const nextAttempts = reveal.attempts + 1;
    meta.reveal = { ...reveal, attempts: nextAttempts };
    await db
      .update(giftCards)
      .set({ metadata: meta as unknown as Record<string, unknown>, updatedAt: new Date() })
      .where(eq(giftCards.id, card.id));
    return {
      ok: false,
      reason: "code_mismatch",
      attemptsRemaining: Math.max(0, GIFT_CARD_REVEAL_MAX_ATTEMPTS - nextAttempts),
    };
  }

  // Suksess: fjern engangskoden og logg avsløringen i audit-trailen.
  const auditEntry: RevealAuditEntry = {
    at: now.toISOString(),
    channel: reveal.channel,
    destination: maskDestination(reveal.channel, reveal.destination),
    ipAddress: input.ipAddress,
  };
  const audit = Array.isArray(meta.revealAudit) ? meta.revealAudit.slice(-49) : [];
  audit.push(auditEntry);
  delete meta.reveal;
  meta.revealAudit = audit;
  await db
    .update(giftCards)
    .set({ metadata: meta as unknown as Record<string, unknown>, updatedAt: new Date() })
    .where(eq(giftCards.id, card.id));

  logger.info(TAG, `Gavekort ${maskCode(card.code)} avslørt for kunde via ${reveal.channel}`, {
    cardId: card.id,
    channel: reveal.channel,
  });

  return {
    ok: true,
    code: card.code,
    revealExpiresAt: new Date(now.getTime() + GIFT_CARD_REVEAL_WINDOW_SEC * 1000),
    channel: reveal.channel,
  };
}

export async function listTransactionsForCard(giftCardId: string): Promise<GiftCardTransaction[]> {
  await ensureTablesOnce();
  return db
    .select()
    .from(giftCardTransactions)
    .where(eq(giftCardTransactions.giftCardId, giftCardId))
    .orderBy(desc(giftCardTransactions.createdAt));
}

// Marker forfalte gavekort som utløpt OG bokfør utløpet i ledger-en
// slik at liability-rapporten faktisk reflekterer at saldoen ikke
// lenger er en forpliktelse. For hvert kort skriver vi én `expire`-
// transaksjon med amount = -currentBalance og setter saldo til 0 i
// samme tx. Idempotent via UNIQUE-indexen på (kort, ordre, type) +
// status-guarden i WHERE.
// Trigger-kilden brukes til å skille kjøringer i admin-rapporten —
// `scheduler` er den nattlige jobben (Task #847), `liability_report`
// er kjøring trigget av at admin åpner liability-rapporten, og
// `manual` brukes av eventuelle ad hoc-kjøringer (test/CLI).
export type GiftCardExpiryTrigger = "scheduler" | "liability_report" | "manual";

export interface GiftCardAutoExpiryRun {
  startedAt: Date;
  finishedAt: Date | null;
  expiredCount: number;
  trigger: GiftCardExpiryTrigger;
}

export async function markExpiredGiftCards(
  now: Date = new Date(),
  trigger: GiftCardExpiryTrigger = "manual",
): Promise<number> {
  await ensureTablesOnce();
  const candidates = await db
    .select({ id: giftCards.id, balanceOre: giftCards.currentBalanceOre })
    .from(giftCards)
    .where(
      and(
        or(eq(giftCards.status, "active"), eq(giftCards.status, "blocked")),
        sql`${giftCards.expiresAt} IS NOT NULL`,
        sql`${giftCards.expiresAt} <= ${now}`,
      ),
    );

  let expired = 0;
  for (const c of candidates) {
    await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(giftCards)
        .set({ status: "expired", currentBalanceOre: 0, updatedAt: new Date() })
        .where(
          and(
            eq(giftCards.id, c.id),
            or(eq(giftCards.status, "active"), eq(giftCards.status, "blocked")),
          ),
        )
        .returning({ id: giftCards.id });
      if (!updated) return;
      if (c.balanceOre > 0) {
        await tx.insert(giftCardTransactions).values({
          giftCardId: c.id,
          kind: "expire",
          amountOre: -c.balanceOre,
          balanceAfterOre: 0,
          frontId: null,
          orderId: null,
          customerId: null,
          performedBy: null,
          note: "Auto-utløpt etter expires_at",
        });
      }
      expired++;
    });
  }
  if (expired > 0) {
    logger.info(TAG, `Markerte ${expired} kort som utløpt`);
  }
  // Task #926 — logg hver kjøring (også 0-treff) som en
  // automation_runs-rad slik at admin-UI kan vise "Sist auto-utløp"
  // i liability-rapporten. Egen `kind = 'gift_card_expiry'` (utenfor
  // run-history.ts sin AutomationRunKind-enum siden denne kjøringen
  // ikke er en konfigurerbar referanse, men en singleton-jobb).
  try {
    await db.insert(automationRuns).values({
      kind: "gift_card_expiry",
      referenceId: "gift_card_expiry",
      status: "completed",
      startedAt: now,
      finishedAt: new Date(),
      details: { count: expired, trigger } as Record<string, unknown>,
    });
  } catch (err) {
    logger.warn(TAG, `Kunne ikke logge gift_card_expiry-run: ${(err as Error).message}`);
  }
  return expired;
}

// Henter siste auto-utløp-kjøring for liability-rapporten. Returnerer
// null hvis jobben aldri har kjørt (f.eks. helt ny installasjon før
// scheduler har fyrt første gang).
export async function getLastGiftCardAutoExpiryRun(): Promise<GiftCardAutoExpiryRun | null> {
  await ensureTablesOnce();
  const [row] = await db
    .select({
      startedAt: automationRuns.startedAt,
      finishedAt: automationRuns.finishedAt,
      details: automationRuns.details,
    })
    .from(automationRuns)
    .where(eq(automationRuns.kind, "gift_card_expiry"))
    .orderBy(desc(automationRuns.startedAt))
    .limit(1);
  if (!row) return null;
  const details = (row.details ?? {}) as { count?: number; trigger?: string };
  const trigger: GiftCardExpiryTrigger =
    details.trigger === "scheduler" || details.trigger === "liability_report"
      ? details.trigger
      : "manual";
  return {
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    expiredCount: Number(details.count ?? 0),
    trigger,
  };
}

export interface LiabilityRow {
  frontId: string | null;
  cardCount: number;
  initialBalanceOre: number;
  outstandingBalanceOre: number;
}

export interface LiabilityMonthRow {
  month: string;
  status: string;
  cardCount: number;
  outstandingBalanceOre: number;
}

// Bokførings-/likviditets-rapport for regnskap.
// Per måned: hvor mye som er utstedt, brukt (innløst), utløpt, refundert,
// netto endring, samt kumulativ åpen liability ved månedens slutt.
export interface LiabilityMonthlyTotal {
  month: string;
  issuedOre: number;
  redeemedOre: number;
  expiredOre: number;
  refundedOre: number;
  netChangeOre: number;
  openLiabilityOre: number;
}

export interface LiabilityReport {
  rows: LiabilityRow[];
  byMonth: LiabilityMonthRow[];
  monthlyTotals: LiabilityMonthlyTotal[];
  totalIssuedOre: number;
  totalRedeemedOre: number;
  totalExpiredOre: number;
  totalRefundedOre: number;
  totalOutstandingOre: number;
  // Task #926 — siste auto-utløp-kjøring (timestamp + antall + trigger).
  // Brukes av admin-UI for å vise "Sist auto-utløp"-pille i rapporten.
  lastAutoExpiryRun: GiftCardAutoExpiryRun | null;
}

export async function buildLiabilityReport(): Promise<LiabilityReport> {
  await ensureTablesOnce();
  await markExpiredGiftCards(new Date(), "liability_report");
  const lastAutoExpiryRun = await getLastGiftCardAutoExpiryRun();
  const rows = await db
    .select({
      frontId: giftCards.issuedFrontId,
      cardCount: sql<number>`count(*)::int`,
      initialBalanceOre: sql<number>`coalesce(sum(${giftCards.initialBalanceOre}), 0)::bigint`,
      outstandingBalanceOre: sql<number>`coalesce(sum(${giftCards.currentBalanceOre}), 0)::bigint`,
    })
    .from(giftCards)
    .where(or(eq(giftCards.status, "active"), eq(giftCards.status, "blocked")))
    .groupBy(giftCards.issuedFrontId);

  // Beholder eksisterende (status × utstedelses-måned)-snitt for
  // bakoverkompatibilitet med admin-tabellen som viser saldo per måned.
  const monthly = await db
    .select({
      month: sql<string>`to_char(date_trunc('month', ${giftCards.createdAt}), 'YYYY-MM')`,
      status: giftCards.status,
      cardCount: sql<number>`count(*)::int`,
      outstandingBalanceOre: sql<number>`coalesce(sum(${giftCards.currentBalanceOre}), 0)::bigint`,
    })
    .from(giftCards)
    .groupBy(sql`date_trunc('month', ${giftCards.createdAt})`, giftCards.status)
    .orderBy(sql`date_trunc('month', ${giftCards.createdAt}) desc`);

  // Aggregerer signed-amount fra ledger-en per måned. amountOre er
  // positiv for issue/refund, negativ for redeem/expire/void/adjust(-).
  // Vi snur fortegn på utgående poster slik at rapporten viser absolutte
  // beløp i hver kolonne (issued, redeemed, expired, refunded).
  const txMonthly = await db
    .select({
      month: sql<string>`to_char(date_trunc('month', ${giftCardTransactions.createdAt}), 'YYYY-MM')`,
      issuedOre: sql<number>`coalesce(sum(case when ${giftCardTransactions.kind} = 'issue' then ${giftCardTransactions.amountOre} else 0 end), 0)::bigint`,
      redeemedOre: sql<number>`coalesce(sum(case when ${giftCardTransactions.kind} = 'redeem' then -${giftCardTransactions.amountOre} else 0 end), 0)::bigint`,
      expiredOre: sql<number>`coalesce(sum(case when ${giftCardTransactions.kind} = 'expire' then -${giftCardTransactions.amountOre} else 0 end), 0)::bigint`,
      refundedOre: sql<number>`coalesce(sum(case when ${giftCardTransactions.kind} = 'refund' then ${giftCardTransactions.amountOre} else 0 end), 0)::bigint`,
      netChangeOre: sql<number>`coalesce(sum(${giftCardTransactions.amountOre}), 0)::bigint`,
    })
    .from(giftCardTransactions)
    .groupBy(sql`date_trunc('month', ${giftCardTransactions.createdAt})`)
    .orderBy(sql`date_trunc('month', ${giftCardTransactions.createdAt})`);

  let runningOpenOre = 0;
  const monthlyTotals: LiabilityMonthlyTotal[] = txMonthly.map((r) => {
    const issued = Number(r.issuedOre);
    const redeemed = Number(r.redeemedOre);
    const expired = Number(r.expiredOre);
    const refunded = Number(r.refundedOre);
    const net = Number(r.netChangeOre);
    runningOpenOre += net;
    return {
      month: r.month,
      issuedOre: issued,
      redeemedOre: redeemed,
      expiredOre: expired,
      refundedOre: refunded,
      netChangeOre: net,
      openLiabilityOre: runningOpenOre,
    };
  });

  const totalIssuedOre = monthlyTotals.reduce((s, m) => s + m.issuedOre, 0);
  const totalRedeemedOre = monthlyTotals.reduce((s, m) => s + m.redeemedOre, 0);
  const totalExpiredOre = monthlyTotals.reduce((s, m) => s + m.expiredOre, 0);
  const totalRefundedOre = monthlyTotals.reduce((s, m) => s + m.refundedOre, 0);
  const totalOutstandingOre = rows.reduce((s, r) => s + Number(r.outstandingBalanceOre), 0);

  return {
    rows: rows.map((r) => ({
      frontId: r.frontId,
      cardCount: Number(r.cardCount),
      initialBalanceOre: Number(r.initialBalanceOre),
      outstandingBalanceOre: Number(r.outstandingBalanceOre),
    })),
    byMonth: monthly.map((r) => ({
      month: r.month,
      status: r.status,
      cardCount: Number(r.cardCount),
      outstandingBalanceOre: Number(r.outstandingBalanceOre),
    })),
    monthlyTotals,
    totalIssuedOre,
    totalRedeemedOre,
    totalExpiredOre,
    totalRefundedOre,
    totalOutstandingOre,
    lastAutoExpiryRun,
  };
}

export async function listAllCards(opts: {
  search?: string;
  status?: GiftCardStatus;
  frontId?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<{ rows: GiftCard[]; total: number }> {
  await ensureTablesOnce();
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500);
  const offset = Math.max(opts.offset ?? 0, 0);
  const conds = [] as Array<ReturnType<typeof eq>>;
  if (opts.status) conds.push(eq(giftCards.status, opts.status));
  if (opts.frontId) conds.push(eq(giftCards.issuedFrontId, opts.frontId));
  if (opts.search) {
    const code = normalizeGiftCardCode(opts.search);
    conds.push(eq(giftCards.code, code));
  }
  const where = conds.length > 0 ? and(...conds) : undefined;
  const [rows, [{ c }]] = await Promise.all([
    db.select().from(giftCards).where(where).orderBy(desc(giftCards.createdAt)).limit(limit).offset(offset),
    db.select({ c: sql<number>`count(*)::int` }).from(giftCards).where(where),
  ]);
  return { rows, total: Number(c) };
}

export async function verifyCardLedger(giftCardId: string): Promise<{
  ok: boolean;
  ledgerSumOre: number;
  currentBalanceOre: number;
}> {
  await ensureTablesOnce();
  const [card] = await db.select().from(giftCards).where(eq(giftCards.id, giftCardId)).limit(1);
  if (!card) throw new GiftCardError("not_found", "Gavekort finnes ikke");
  const [{ s }] = await db
    .select({ s: sql<number>`coalesce(sum(${giftCardTransactions.amountOre}), 0)::int` })
    .from(giftCardTransactions)
    .where(eq(giftCardTransactions.giftCardId, giftCardId));
  return {
    ok: Number(s) === card.currentBalanceOre,
    ledgerSumOre: Number(s),
    currentBalanceOre: card.currentBalanceOre,
  };
}
