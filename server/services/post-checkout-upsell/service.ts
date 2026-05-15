// Task #2301 — `PostCheckoutUpsellService`.
//
// Eier state-maskinen for `checkout_sessions` + `upsell_offers` +
// `psp_adapter_state` og delegerer til riktig adapter pr. PSP. Bygger
// også oppsalg-køen ved å se på `front_brand_assortment` (cross-brand
// innen samme org) og en enkel scoring (top-sellere ekskl. produktene
// som allerede ligger på ordren).

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  checkoutSessions,
  upsellOffers,
  pspAdapterState,
  frontBrandAssortment,
  type CheckoutSession,
  type UpsellOffer,
  type CheckoutSessionPsp,
  type CheckoutSessionStatus,
} from "@shared/schema";
import { logger } from "../../logger";
import { isFrontCapabilityEnabled, getFrontCapabilityConfig } from "../front-capabilities";
import {
  type PostCheckoutUpsellAdapter,
  type UpsellChargeOutcome,
} from "./adapter";
import { rowsOf } from "./db-utils";
import { fakturaUpsellAdapter } from "./adapters/faktura";
import { stripeUpsellAdapter } from "./adapters/stripe";
import { vippsUpsellAdapter } from "./adapters/vipps";
import { klarnaUpsellAdapter } from "./adapters/klarna";

const TAG = "PostCheckoutUpsell";

const ADAPTERS: Record<CheckoutSessionPsp, PostCheckoutUpsellAdapter> = {
  faktura: fakturaUpsellAdapter,
  stripe: stripeUpsellAdapter,
  vipps: vippsUpsellAdapter,
  klarna: klarnaUpsellAdapter,
};

let ensurePromise: Promise<void> | null = null;

export function ensureCheckoutSessionTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS checkout_sessions (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          order_id VARCHAR,
          customer_id VARCHAR,
          psp TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          amount_minor BIGINT NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'NOK',
          upsell_window_expires_at TIMESTAMP,
          expires_at TIMESTAMP,
          metadata JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS checkout_sessions_front_idx ON checkout_sessions (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS checkout_sessions_order_idx ON checkout_sessions (order_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS checkout_sessions_status_idx ON checkout_sessions (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS checkout_sessions_window_idx ON checkout_sessions (upsell_window_expires_at)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS upsell_offers (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          source_session_id VARCHAR NOT NULL,
          brand_id VARCHAR,
          product_id VARCHAR NOT NULL,
          variant_id VARCHAR,
          position INTEGER NOT NULL DEFAULT 0,
          unit_price_minor BIGINT NOT NULL,
          currency TEXT NOT NULL DEFAULT 'NOK',
          status TEXT NOT NULL DEFAULT 'queued',
          score INTEGER NOT NULL DEFAULT 0,
          presented_at TIMESTAMP,
          accepted_at TIMESTAMP,
          declined_at TIMESTAMP,
          payment_id VARCHAR,
          failure_reason TEXT,
          metadata JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS upsell_offers_session_idx ON upsell_offers (source_session_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS upsell_offers_status_idx ON upsell_offers (status)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS upsell_offers_session_position_uq ON upsell_offers (source_session_id, position)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS psp_adapter_state (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          session_id VARCHAR NOT NULL,
          psp TEXT NOT NULL,
          raw_state JSONB DEFAULT '{}'::jsonb NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS psp_adapter_state_session_uq ON psp_adapter_state (session_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS psp_adapter_state_psp_idx ON psp_adapter_state (psp)`);
    } catch (err) {
      logger.error(TAG, "ensureCheckoutSessionTables failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
  return ensurePromise;
}

// ---------------------------------------------------------------------
// State-maskin
// ---------------------------------------------------------------------

const TRANSITIONS: Record<CheckoutSessionStatus, ReadonlyArray<CheckoutSessionStatus>> = {
  pending:    ["authorized", "captured", "cancelled", "expired"],
  authorized: ["captured", "extended", "cancelled", "expired"],
  captured:   ["extended"],
  extended:   ["captured", "expired"],
  cancelled:  [],
  expired:    [],
};

export function canTransition(from: CheckoutSessionStatus, to: CheckoutSessionStatus): boolean {
  if (from === to) return true;
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export interface CreateCheckoutSessionArgs {
  frontId: string;
  orderId?: string | null;
  customerId?: string | null;
  psp: CheckoutSessionPsp;
  amountMinor: number;
  currency?: string;
  upsellWindowMinutes?: number;
  metadata?: Record<string, unknown>;
}

export async function createCheckoutSession(args: CreateCheckoutSessionArgs): Promise<CheckoutSession> {
  const upsellWindowMinutes = args.upsellWindowMinutes ?? 10;
  const upsellWindowExpiresAt = new Date(Date.now() + upsellWindowMinutes * 60_000);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60_000);
  const [row] = await db.insert(checkoutSessions).values({
    frontId: args.frontId,
    orderId: args.orderId ?? null,
    customerId: args.customerId ?? null,
    psp: args.psp,
    status: "pending",
    amountMinor: args.amountMinor,
    currency: args.currency ?? "NOK",
    upsellWindowExpiresAt,
    expiresAt,
    metadata: args.metadata ?? {},
  }).returning();
  return row;
}

export async function transitionCheckoutSession(
  sessionId: string,
  toStatus: CheckoutSessionStatus,
  patch: Partial<{ orderId: string; metadata: Record<string, unknown>; upsellWindowExpiresAt: Date }> = {},
): Promise<CheckoutSession> {
  const [row] = await db.select().from(checkoutSessions).where(eq(checkoutSessions.id, sessionId)).limit(1);
  if (!row) throw new Error(`checkout_session_not_found:${sessionId}`);
  if (!canTransition(row.status as CheckoutSessionStatus, toStatus)) {
    throw new Error(`invalid_transition:${row.status}->${toStatus}`);
  }
  const [updated] = await db.update(checkoutSessions).set({
    status: toStatus,
    orderId: patch.orderId ?? row.orderId,
    metadata: patch.metadata ?? (row.metadata as Record<string, unknown>),
    upsellWindowExpiresAt: patch.upsellWindowExpiresAt ?? row.upsellWindowExpiresAt,
    updatedAt: new Date(),
  }).where(eq(checkoutSessions.id, sessionId)).returning();
  return updated;
}

// ---------------------------------------------------------------------
// PSP adapter state
// ---------------------------------------------------------------------

export async function getPspState(sessionId: string): Promise<Record<string, unknown>> {
  const [row] = await db.select().from(pspAdapterState).where(eq(pspAdapterState.sessionId, sessionId)).limit(1);
  return (row?.rawState as Record<string, unknown>) ?? {};
}

export async function setPspState(
  sessionId: string,
  psp: CheckoutSessionPsp,
  rawState: Record<string, unknown>,
): Promise<void> {
  const [existing] = await db.select().from(pspAdapterState).where(eq(pspAdapterState.sessionId, sessionId)).limit(1);
  if (existing) {
    await db.update(pspAdapterState)
      .set({ rawState, updatedAt: new Date() })
      .where(eq(pspAdapterState.sessionId, sessionId));
  } else {
    await db.insert(pspAdapterState).values({ sessionId, psp, rawState });
  }
}

// ---------------------------------------------------------------------
// Oppsalg-kø (cross-brand-aware)
// ---------------------------------------------------------------------

export interface BuildUpsellQueueArgs {
  sessionId: string;
  excludeProductIds?: string[];
  maxOffers?: number;
}

export async function buildUpsellQueue(args: BuildUpsellQueueArgs): Promise<UpsellOffer[]> {
  const [session] = await db.select().from(checkoutSessions).where(eq(checkoutSessions.id, args.sessionId)).limit(1);
  if (!session) throw new Error(`checkout_session_not_found:${args.sessionId}`);

  const enabled = await isFrontCapabilityEnabled(session.frontId, "post_checkout_upsell");
  if (!enabled) return [];

  const config = await getFrontCapabilityConfig(session.frontId, "post_checkout_upsell");
  const maxOffers = args.maxOffers ?? Number(config.maxOffers ?? 3);

  // Hvilke brands får denne fronten selge fra?
  const assortment = await db
    .select()
    .from(frontBrandAssortment)
    .where(and(
      eq(frontBrandAssortment.frontId, session.frontId),
      eq(frontBrandAssortment.status, "active"),
    ));
  const allowedBrandIds = assortment.map((a) => a.brandId);
  if (allowedBrandIds.length === 0) return [];

  // Plukk top-sellere fra disse brandene siste 90 dager, ekskluder
  // produkter som allerede ligger på ordren.
  const exclude = args.excludeProductIds ?? [];
  const candidatesResult = await db.execute<{
    id: string;
    brand_id: string | null;
    base_price_ore: number | null;
    currency: string | null;
    score: number;
  }>(sql`
    SELECT
      p.id,
      p.brand_id,
      p.base_price_ore,
      p.currency,
      COALESCE(stats.sold_count, 0)::int AS score
    FROM products p
    LEFT JOIN (
      SELECT product_id, COUNT(*)::int AS sold_count
      FROM order_items
      WHERE created_at > NOW() - INTERVAL '90 days'
      GROUP BY product_id
    ) stats ON stats.product_id = p.id
    WHERE p.brand_id = ANY(${allowedBrandIds}::text[])
      AND p.status = 'active'
      AND p.base_price_ore IS NOT NULL
      ${exclude.length > 0 ? sql`AND p.id <> ALL(${exclude}::text[])` : sql``}
    ORDER BY score DESC, p.created_at DESC
    LIMIT ${maxOffers * 3}
  `);
  const candidates = rowsOf<{
    id: string;
    brand_id: string | null;
    base_price_ore: number | null;
    currency: string | null;
    score: number;
  }>(candidatesResult);

  // Filtrer mot excludedProductIds fra assortment-radene.
  const blockedSet = new Set<string>();
  for (const a of assortment) {
    for (const id of (a.excludedProductIds ?? [])) blockedSet.add(id);
  }
  const filtered = candidates.filter((c) => !blockedSet.has(c.id)).slice(0, maxOffers);

  // Skriv inn som queued offers.
  const inserted: UpsellOffer[] = [];
  for (let i = 0; i < filtered.length; i += 1) {
    const c = filtered[i];
    try {
      const [row] = await db.insert(upsellOffers).values({
        sourceSessionId: session.id,
        brandId: c.brand_id,
        productId: c.id,
        position: i,
        unitPriceMinor: c.base_price_ore ?? 0,
        currency: c.currency ?? session.currency,
        status: "queued",
        score: c.score,
      }).onConflictDoNothing().returning();
      if (row) inserted.push(row);
    } catch (err) {
      logger.warn(TAG, "Failed to insert upsell offer", {
        error: err instanceof Error ? err.message : String(err),
        sessionId: session.id,
        productId: c.id,
      });
    }
  }
  return inserted;
}

export async function listUpsellOffers(sessionId: string): Promise<UpsellOffer[]> {
  return await db.select().from(upsellOffers)
    .where(eq(upsellOffers.sourceSessionId, sessionId))
    .orderBy(upsellOffers.position);
}

export async function markOffersPresented(sessionId: string, offerIds: string[]): Promise<void> {
  if (offerIds.length === 0) return;
  await db.update(upsellOffers)
    .set({ status: "presented", presentedAt: new Date(), updatedAt: new Date() })
    .where(and(
      eq(upsellOffers.sourceSessionId, sessionId),
      inArray(upsellOffers.id, offerIds),
      eq(upsellOffers.status, "queued"),
    ));
}

// ---------------------------------------------------------------------
// Aksept-flyt (orchestrasjon)
// ---------------------------------------------------------------------

export interface AcceptUpsellResult {
  outcome: UpsellChargeOutcome;
  offer: UpsellOffer;
}

export async function acceptUpsell(sessionId: string, offerId: string): Promise<AcceptUpsellResult> {
  const [session] = await db.select().from(checkoutSessions).where(eq(checkoutSessions.id, sessionId)).limit(1);
  if (!session) throw new Error(`checkout_session_not_found:${sessionId}`);
  const [offer] = await db.select().from(upsellOffers).where(and(
    eq(upsellOffers.id, offerId),
    eq(upsellOffers.sourceSessionId, sessionId),
  )).limit(1);
  if (!offer) throw new Error(`upsell_offer_not_found:${offerId}`);
  if (offer.status === "charged") {
    return { outcome: { kind: "charged", paymentId: offer.paymentId ?? undefined }, offer };
  }
  if (offer.status === "accepted") {
    // "accepted" betyr at vi har sendt kunden videre til PSP-bekreftelse
    // (Stripe 3DS / Vipps-app / ny Klarna-session) men capture er ikke
    // bekreftet ennå. Returner `requires_action` så fronten ikke tror at
    // beløpet er trukket.
    return {
      outcome: { kind: "requires_action", paymentId: offer.paymentId ?? undefined },
      offer,
    };
  }
  const adapter = ADAPTERS[session.psp as CheckoutSessionPsp];
  if (!adapter) {
    return {
      outcome: { kind: "unsupported", failureReason: `unsupported_psp:${session.psp}` },
      offer,
    };
  }
  const pspState = await getPspState(sessionId);
  const outcome = await adapter.chargeUpsell({ session, offer, pspState });

  // Persistér oppdatert state
  if (outcome.updatedState) {
    await setPspState(sessionId, session.psp as CheckoutSessionPsp, outcome.updatedState);
  }

  // Oppdater offer-status
  let newStatus: UpsellOffer["status"] = offer.status;
  let acceptedAt: Date | null = offer.acceptedAt;
  let paymentId = offer.paymentId;
  let failureReason: string | null = offer.failureReason;
  switch (outcome.kind) {
    case "charged":
      newStatus = "charged";
      acceptedAt = new Date();
      paymentId = outcome.paymentId ?? null;
      break;
    case "requires_action":
      newStatus = "accepted";
      acceptedAt = new Date();
      paymentId = outcome.paymentId ?? null;
      break;
    case "failed":
    case "unsupported":
      newStatus = "failed";
      failureReason = outcome.failureReason ?? "unknown";
      break;
  }
  const [updated] = await db.update(upsellOffers).set({
    status: newStatus,
    acceptedAt,
    paymentId,
    failureReason,
    updatedAt: new Date(),
  }).where(eq(upsellOffers.id, offer.id)).returning();

  // Forleng oppsalg-vinduet hvis vi er i `extended` eller `authorized`-status.
  if ((session.status === "authorized" || session.status === "extended") && outcome.kind === "charged") {
    try {
      await transitionCheckoutSession(sessionId, "extended");
    } catch {
      // Ignore — kan allerede være i extended.
    }
  }
  return { outcome, offer: updated };
}

export async function declineUpsell(sessionId: string, offerId: string): Promise<UpsellOffer> {
  const [updated] = await db.update(upsellOffers).set({
    status: "declined",
    declinedAt: new Date(),
    updatedAt: new Date(),
  }).where(and(
    eq(upsellOffers.id, offerId),
    eq(upsellOffers.sourceSessionId, sessionId),
  )).returning();
  if (!updated) {
    throw new Error(`upsell_offer_not_found:${offerId}`);
  }
  return updated;
}

// ---------------------------------------------------------------------
// Vindu-stenging (kalles av scheduler eller når kunden lukker tunnelen)
// ---------------------------------------------------------------------

export async function closeUpsellWindow(sessionId: string): Promise<void> {
  const [session] = await db.select().from(checkoutSessions).where(eq(checkoutSessions.id, sessionId)).limit(1);
  if (!session) return;
  const adapter = ADAPTERS[session.psp as CheckoutSessionPsp];
  if (!adapter) return;
  const pspState = await getPspState(sessionId);
  // Vi flytter sessionen til `captured` KUN hvis adapter-finalisering
  // lyktes. Hvis Klarna/Faktura-utstedelsen feiler, lar vi sessionen bli
  // stående i `authorized`/`extended` så en seinere retry kan fullføre.
  let finalizeOk = true;
  try {
    await adapter.finalizeWindow({ session, pspState });
  } catch (err) {
    finalizeOk = false;
    logger.warn(TAG, "finalizeWindow failed", {
      sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  if (finalizeOk && (session.status === "authorized" || session.status === "extended")) {
    try {
      await transitionCheckoutSession(sessionId, "captured");
    } catch {
      /* ignore */
    }
  }
  // Marker resterende offers som expired (uavhengig av finalize-utfall —
  // vi tilbyr ikke flere oppsalg etter at vinduet er forsøkt lukket).
  await db.update(upsellOffers).set({
    status: "expired",
    updatedAt: new Date(),
  }).where(and(
    eq(upsellOffers.sourceSessionId, sessionId),
    inArray(upsellOffers.status, ["queued", "presented"]),
  ));
}

export function getUpsellAdapter(psp: CheckoutSessionPsp): PostCheckoutUpsellAdapter | undefined {
  return ADAPTERS[psp];
}
