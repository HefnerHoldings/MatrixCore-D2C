// Task #2301 — Storefront-API for post-checkout-upsell.
//
// Mountes som del av `/api/storefront/v1`. Krever en aktiv
// `checkout_sessions`-rad og at fronten har `post_checkout_upsell`-
// capability. Alle endpoints fail-closer på front-mismatch slik at en
// kjent session-id ikke kan brukes fra en annen front.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
  buildUpsellQueue,
  listUpsellOffers,
  markOffersPresented,
  acceptUpsell,
  declineUpsell,
  closeUpsellWindow,
} from "../services/post-checkout-upsell/service";
import { isFrontCapabilityEnabled } from "../services/front-capabilities";
import { checkoutSessions, products } from "@shared/schema";
import { logger } from "../logger";

const TAG = "PostCheckoutUpsellRoutes";
const base = "/api/storefront/v1";

const queueRequestSchema = z.object({
  excludeProductIds: z.array(z.string()).default([]),
  maxOffers: z.number().int().min(1).max(10).optional(),
});

type LoadedSession = typeof checkoutSessions.$inferSelect;

async function loadSession(sessionId: string | undefined): Promise<LoadedSession | null> {
  if (!sessionId) return null;
  const [row] = await db.select().from(checkoutSessions).where(eq(checkoutSessions.id, sessionId)).limit(1);
  return row ?? null;
}

function frontIdFromReq(req: Request): string | null {
  return req.front?.front?.id ?? null;
}

/**
 * Felles auth-sjekk for alle upsell-endpoints. Returnerer sessionen kun
 * hvis den finnes OG fronten i request-konteksten matcher
 * `session.frontId`. Sender 404 hvis ukjent, 403 ved mismatch.
 */
async function requireOwnedSession(req: Request, res: Response): Promise<LoadedSession | null> {
  const session = await loadSession(req.params.sessionId);
  if (!session) {
    res.status(404).json({ error: "session_not_found" });
    return null;
  }
  const requestFrontId = frontIdFromReq(req);
  if (!requestFrontId || requestFrontId !== session.frontId) {
    res.status(403).json({ error: "front_mismatch" });
    return null;
  }
  return session;
}

/**
 * Krever at fronten har `post_checkout_upsell`-capability. Brukes på
 * accept/decline/close i tillegg til queue, så en avslått capability
 * stopper både visning OG mutasjon.
 */
async function requireUpsellCapability(frontId: string, res: Response): Promise<boolean> {
  const enabled = await isFrontCapabilityEnabled(frontId, "post_checkout_upsell");
  if (!enabled) {
    res.status(403).json({ error: "capability_disabled", capability: "post_checkout_upsell" });
    return false;
  }
  return true;
}

/**
 * Normaliser `db.execute(...)`-resultater. Pg-driveren returnerer
 * enten et array eller `{ rows: [...] }` avhengig av versjon.
 */
function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === "object" && Array.isArray((result as { rows?: unknown }).rows)) {
    return (result as { rows: T[] }).rows;
  }
  return [];
}

export function registerPostCheckoutUpsellStorefrontRoutes(app: Express): void {
  // POST /checkout-sessions/:sessionId/upsell-queue
  app.post(`${base}/checkout-sessions/:sessionId/upsell-queue`, async (req: Request, res: Response) => {
    try {
      const session = await requireOwnedSession(req, res);
      if (!session) return;
      const enabled = await isFrontCapabilityEnabled(session.frontId, "post_checkout_upsell");
      if (!enabled) { res.json({ sessionId: session.id, offers: [] }); return; }

      const parsed = queueRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
        return;
      }

      let offers = await listUpsellOffers(session.id);
      if (offers.length === 0) {
        offers = await buildUpsellQueue({
          sessionId: session.id,
          excludeProductIds: parsed.data.excludeProductIds,
          maxOffers: parsed.data.maxOffers,
        });
      }
      await markOffersPresented(session.id, offers.map((o) => o.id));

      const productIds = offers.map((o) => o.productId);
      const productRows = productIds.length === 0 ? [] : await db.select({
        id: products.id,
        name: products.name,
        slug: products.slug,
      }).from(products).where(inArray(products.id, productIds));
      const productMap = new Map(productRows.map((r) => [r.id, r]));

      const imageResult = productIds.length === 0 ? [] : await db.execute<{ product_id: string; image_url: string }>(sql`
        SELECT DISTINCT ON (product_id) product_id, image_url
        FROM product_images
        WHERE product_id = ANY(${productIds}::text[])
        ORDER BY product_id, COALESCE(is_primary, false) DESC, sort_order ASC NULLS LAST
      `);
      const imageRows = rowsOf<{ product_id: string; image_url: string }>(imageResult);
      const imageMap = new Map(imageRows.map((r) => [r.product_id, r.image_url]));

      res.json({
        sessionId: session.id,
        offers: offers.map((o) => {
          const p = productMap.get(o.productId);
          return {
            id: o.id,
            productId: o.productId,
            brandId: o.brandId,
            productSlug: p?.slug ?? null,
            productName: p?.name ?? null,
            productImage: imageMap.get(o.productId) ?? null,
            unitPriceMinor: o.unitPriceMinor,
            currency: o.currency,
            position: o.position,
          };
        }),
      });
    } catch (err) {
      logger.error(TAG, "upsell-queue failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // POST /checkout-sessions/:sessionId/upsell-offers/:offerId/accept
  app.post(`${base}/checkout-sessions/:sessionId/upsell-offers/:offerId/accept`, async (req: Request, res: Response) => {
    try {
      const session = await requireOwnedSession(req, res);
      if (!session) return;
      if (!(await requireUpsellCapability(session.frontId, res))) return;
      const result = await acceptUpsell(session.id, req.params.offerId);
      res.json({
        offerId: result.offer.id,
        outcome: result.outcome.kind,
        paymentId: result.outcome.paymentId ?? null,
        redirectUrl: result.outcome.redirectUrl ?? null,
        htmlSnippet: result.outcome.htmlSnippet ?? null,
        clientSecret: result.outcome.clientSecret ?? null,
        failureReason: result.outcome.failureReason ?? null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith("upsell_offer_not_found:")) {
        res.status(404).json({ error: "offer_not_found" });
        return;
      }
      logger.error(TAG, "accept failed", { error: msg });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // POST /checkout-sessions/:sessionId/upsell-offers/:offerId/decline
  app.post(`${base}/checkout-sessions/:sessionId/upsell-offers/:offerId/decline`, async (req: Request, res: Response) => {
    try {
      const session = await requireOwnedSession(req, res);
      if (!session) return;
      if (!(await requireUpsellCapability(session.frontId, res))) return;
      const offer = await declineUpsell(session.id, req.params.offerId);
      res.json({ offerId: offer.id, status: offer.status });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith("upsell_offer_not_found:")) {
        res.status(404).json({ error: "offer_not_found" });
        return;
      }
      logger.error(TAG, "decline failed", { error: msg });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // POST /checkout-sessions/:sessionId/upsell-close
  app.post(`${base}/checkout-sessions/:sessionId/upsell-close`, async (req: Request, res: Response) => {
    try {
      const session = await requireOwnedSession(req, res);
      if (!session) return;
      if (!(await requireUpsellCapability(session.frontId, res))) return;
      await closeUpsellWindow(session.id);
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "close failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });
}
