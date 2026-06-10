import type { Express, Request, Response } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { publicLimiter, reviewSchema, videoReviewSchema, helpfulVoteSchema, clampInt } from "./shared";
import { db } from "../db";
import { eq, and, sql } from "drizzle-orm";
import { productEconomics, customers, orderItems, products, users } from "@shared/schema";
import { inArray } from "drizzle-orm";
import { ObjectStorageService } from "../replit_integrations/object_storage/objectStorage";
import { logger } from "../logger";
import { sendVideoApprovedEmail } from "../email";
import { awardReviewPoints, awardVideoReviewPoints } from "../services/loyalty-service";
import { invalidateRatingAggregateCache } from "../storage/storefront";

// Task #1052 — Når en anmeldelse skifter status (approve/reject/delete)
// må vi invalidere stjerne-aggregat-cachen for produktet anmeldelsen
// gjelder, ellers vil storefront-listen vise utdaterte tall i opp til
// 60 sekunder. Slugen finnes på `productReviews.product_slug` for nye
// rader; for eldre rader uten slug må vi slå opp via `order_items`.
// Hvis vi ikke finner en slug i det hele tatt invaliderer vi hele
// cachen — bedre enn å feile stille og servere stale data.
async function invalidateReviewRatingCache(review: {
  productSlug?: string | null;
  orderId?: string | null;
}): Promise<void> {
  try {
    if (review.productSlug) {
      invalidateRatingAggregateCache(review.productSlug);
      return;
    }
    if (review.orderId) {
      const rows = await db
        .select({ slug: orderItems.productSlug })
        .from(orderItems)
        .where(eq(orderItems.orderId, review.orderId));
      const slugs = rows.map((r) => r.slug).filter((s): s is string => !!s);
      if (slugs.length > 0) {
        for (const slug of slugs) invalidateRatingAggregateCache(slug);
        return;
      }
    }
    invalidateRatingAggregateCache();
  } catch (err) {
    logger.warn("Reviews", "Kunne ikke invalidere rating-cache", { error: String(err) });
    invalidateRatingAggregateCache();
  }
}

// Task #1058 — Henter distinkte (slug, produktnavn)-par fra `order_items`
// for en gitt ordre. Brukes både av token-verify-endpointet (så fronten
// kan rendre radio når ordren har flere produkter) og av selve
// review-submit-handleren (for å avvise innsending der `productSlug`
// mangler men ordren har > 1 distinkt slug). Linjer uten `product_slug`
// hoppes over — uten slug kan vi uansett ikke binde anmeldelsen til et
// produkt på en stabil nøkkel.
async function getDistinctOrderProducts(
  orderId: string | null | undefined,
): Promise<Array<{ productSlug: string; productName: string }>> {
  if (!orderId) return [];
  try {
    const rows = await db
      .select({ slug: orderItems.productSlug, name: orderItems.productName })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId));
    const seen = new Map<string, string>();
    for (const r of rows) {
      if (!r.slug) continue;
      if (!seen.has(r.slug)) seen.set(r.slug, r.name ?? r.slug);
    }
    return Array.from(seen.entries()).map(([productSlug, productName]) => ({
      productSlug,
      productName,
    }));
  } catch (err) {
    logger.warn("Reviews", "Kunne ikke hente distinkte produkter for ordre", {
      orderId,
      error: String(err),
    });
    return [];
  }
}

async function findCustomerIdByEmail(email: string | null | undefined): Promise<string | null> {
  if (!email) return null;
  const [row] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.email, email.trim().toLowerCase()))
    .limit(1);
  return row?.id ?? null;
}

export function registerReviewRoutes(app: Express) {

  const objectStorageService = new ObjectStorageService();

  // ============ PRODUCT REVIEWS ============

  const ALLOWED_REVIEW_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime"];
  const MAX_REVIEW_FILE_SIZE = 100 * 1024 * 1024;

  app.post("/api/reviews/upload", publicLimiter, async (req, res) => {
    try {
      const { name, size, contentType } = req.body;
      if (!name || !contentType) {
        return res.status(400).json({ error: "Filnavn og type er påkrevd" });
      }
      if (!ALLOWED_REVIEW_MEDIA_TYPES.includes(contentType)) {
        return res.status(400).json({ error: "Kun JPG, PNG, WebP, MP4 og MOV er tillatt" });
      }
      if (size && size > MAX_REVIEW_FILE_SIZE) {
        return res.status(400).json({ error: "Filen er for stor (maks 100MB)" });
      }

      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);

      // Task #2866 — Storage-cost emittes POST-upload via canonical
      // ACL-finalize-flyt (`trySetObjectEntityAclPolicy`), ikke ved
      // URL-generering. Det forhindrer dobbeltelling og inflasjon fra
      // forlatte uploads. Wiring av finalize-call gjøres i follow-up.

      res.json({
        uploadURL,
        objectPath,
        url: `/objects${objectPath}`,
        metadata: { name, size, contentType },
      });
    } catch (error: unknown) {
      logger.error("Reviews", "Review upload URL error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere opplastings-URL" });
    }
  });

  app.get("/api/reviews", async (req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      const limit = clampInt(req.query.limit as string | undefined, 10, 1, 1000);
      const reviews = await storage.getProductReviews({ status: "approved", limit });
      const publicReviews = reviews.map(r => ({
        id: r.id,
        customerName: r.customerName,
        rating: r.rating,
        title: r.title,
        content: r.content,
        gyllenGlod: r.gyllenGlod,
        hudkvalitet: r.hudkvalitet,
        opplevdVerdi: r.opplevdVerdi,
        brukervennlighet: r.brukervennlighet,
        villeAnbefalt: r.villeAnbefalt,
        verifiedPurchase: r.verifiedPurchase,
        helpfulCount: r.helpfulCount,
        images: r.images ? JSON.parse(r.images) : [],
        createdAt: r.createdAt,
      }));
      res.json(publicReviews);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke hente anmeldelser", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente anmeldelser" });
    }
  });

  app.get("/api/reviews/stats", async (req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      const stats = await storage.getReviewStats();
      res.json(stats);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke hente statistikk", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  app.get("/api/product-info", async (req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=600, stale-while-revalidate=120');
      // Task #333 — bruk faktisk pris fra product_economics. Hvis raden
      // mangler, svar 503 så frontend ikke viser hardkodet "399"-pris
      // som kanskje er feil. Ingen stille fallback.
      const [pe] = await db.select().from(productEconomics).limit(1);
      if (!pe) {
        logger.error("ProductInfo", "product_economics-tabell er tom — kan ikke vise pris");
        return res.status(503).json({
          error: "Pris ikke konfigurert",
          code: "missing_product_economics",
        });
      }
      const stats = await storage.getReviewStats();

      const price = String(pe.introPrice);
      const aggregateRating = stats.approvedReviews > 0
        ? { ratingValue: String(stats.averageRating), reviewCount: String(stats.approvedReviews) }
        : null;

      res.json({ price, currency: "NOK", aggregateRating });
    } catch (error: unknown) {
      logger.error("ProductInfo", "Kunne ikke hente produktinfo", { error: String(error) });
      res.status(500).json({
        error: "Kunne ikke hente produktinfo",
        details: String(error),
      });
    }
  });

  app.get("/api/video-reviews", async (req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      const reviews = await storage.getVideoReviews({ status: "approved" });
      const publicReviews = reviews.map(r => ({
        id: r.id,
        firstName: r.firstName,
        videoUrl: r.videoUrl,
        thumbnailUrl: r.thumbnailUrl,
        duration: r.duration || undefined,
        createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : undefined,
      }));
      res.json(publicReviews);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke hente videoanmeldelser", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente videoanmeldelser" });
    }
  });

  app.get("/api/admin/reviews", requireAdmin, async (req, res) => {
    try {
      const { status, limit, missingProductLink } = req.query;
      const options: { status?: string; limit?: number; missingProductLink?: boolean } = {};
      if (status && typeof status === "string") options.status = status;
      if (limit && typeof limit === "string") options.limit = parseInt(limit);
      // Task #1057 — Filter for "anmeldelser uten produkt-tilknytning".
      // Aksepterer både "1", "true" og "yes" så fronten kan bruke det
      // som passer enklest med URLSearchParams.
      if (typeof missingProductLink === "string" && /^(1|true|yes)$/i.test(missingProductLink)) {
        options.missingProductLink = true;
      }
      const reviews = await storage.getProductReviews(options);
      // Task #1067 — Berik hver anmeldelse med visningsnavn på admin
      // som lenket den til et produkt (eller bekreftet "ingen
      // tilknytning"). UI bruker dette til "Lenket av X den Y".
      // Vi henter bare de unike user-id-ene som faktisk forekommer.
      const reviewerIds = Array.from(
        new Set(reviews.map((r) => r.productLinkReviewedBy).filter((v): v is string => !!v)),
      );
      let displayNameById = new Map<string, string>();
      if (reviewerIds.length > 0) {
        const rows = await db
          .select({ id: users.id, email: users.email, displayName: users.displayName })
          .from(users)
          .where(inArray(users.id, reviewerIds));
        displayNameById = new Map(rows.map((u) => [u.id, u.displayName || u.email]));
      }
      const enriched = reviews.map((r) => ({
        ...r,
        productLinkReviewedByName: r.productLinkReviewedBy
          ? displayNameById.get(r.productLinkReviewedBy) ?? null
          : null,
      }));
      res.json(enriched);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke hente anmeldelser", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente anmeldelser" });
    }
  });

  // Task #1057 — Tellere for admin-UI: hvor mange anmeldelser venter på
  // manuell produkt-tilknytning. Endepunktet er bevisst lett (ren
  // COUNT) så det kan polles uten å trekke hele review-tabellen.
  app.get("/api/admin/reviews/missing-product-link/count", requireAdmin, async (_req, res) => {
    try {
      const count = await storage.countReviewsMissingProductLink();
      res.json({ count });
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke telle anmeldelser uten produkt", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke telle anmeldelser uten produkt" });
    }
  });

  // Task #1057 — Henter produkt-valg for manuell tilknytning. Fronten
  // bruker `orderProducts` som anbefalte valg (dropdown) og faller
  // tilbake til `allProducts` når ordren mangler eller ikke har
  // matchende linjer.
  app.get("/api/admin/reviews/:id/product-options", requireAdmin, async (req, res) => {
    try {
      const { review, order, orderProducts, allProducts } = await storage.getReviewProductOptions(req.params.id);
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      res.json({
        reviewId: review.id,
        currentProductSlug: review.productSlug,
        productLinkReviewed: review.productLinkReviewed,
        orderId: review.orderId,
        // Task #1066 — sammendrag av ordren (nummer, dato, totalsum)
        // så moderator får ekstra kontekst i link-dialogen.
        order,
        orderProducts,
        allProducts,
      });
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke hente produkt-valg", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente produkt-valg" });
    }
  });

  // Task #1057 — Setter manuell produkt-tilknytning på en anmeldelse.
  // `productSlug: null` (eller tom streng) = "ingen tilknytning".
  // I begge tilfeller markeres raden som vurdert slik at den ikke
  // dukker opp igjen i "mangler produkt"-køen.
  app.post("/api/admin/reviews/:id/link-product", requireAdmin, async (req, res) => {
    try {
      const raw = req.body?.productSlug;
      let productSlug: string | null;
      if (raw === null || raw === undefined || raw === "") {
        productSlug = null;
      } else if (typeof raw === "string") {
        productSlug = raw.trim() || null;
      } else {
        return res.status(400).json({ error: "productSlug må være en streng eller null" });
      }
      // Hvis en slug er gitt: valider at den faktisk finnes i katalogen
      // så vi ikke linker mot tomme/typo-slugs som faller ut av
      // storefront-aggregatet.
      if (productSlug) {
        const [hit] = await db.select({ slug: products.slug }).from(products).where(eq(products.slug, productSlug)).limit(1);
        if (!hit) {
          return res.status(400).json({ error: "Ukjent produkt-slug", slug: productSlug });
        }
      }
      // Hent gammel slug før oppdatering så vi kan invalidere
      // rating-cachen for begge produktene (Task #1052-cache).
      const before = await storage.getProductReviewById(req.params.id);
      // Task #1067 — Audit-trail krever konkret aktør. `requireAdmin`
      // setter normalt `session.userId`, men dev-auto-login kan i
      // teorien feile uten å nekte requesten — vi avviser i så fall
      // for å unngå "ukjent moderator"-rader i historikken.
      const actorId = req.session.userId;
      if (!actorId) {
        return res.status(401).json({ error: "Mangler aktiv admin-session for audit-logg" });
      }
      const updated = await storage.linkReviewProduct(req.params.id, productSlug, actorId);
      if (!updated) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      // Cachen i `getRatingAggregates` må refreshes både for det gamle
      // og det nye produktet, ellers viser storefront stale stjerner i
      // opp til 60 sekunder etter manuell tilknytning.
      if (before?.productSlug && before.productSlug !== updated.productSlug) {
        invalidateRatingAggregateCache(before.productSlug);
      }
      if (updated.productSlug) {
        invalidateRatingAggregateCache(updated.productSlug);
      } else if (!before?.productSlug) {
        // Begge er null (bekreftet "ingen tilknytning") — ingenting å
        // invalidere, raden var og blir utenfor aggregatet.
      }
      res.json(updated);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke lenke anmeldelse til produkt", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lenke anmeldelse til produkt" });
    }
  });

  app.get("/api/admin/reviews/stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getReviewStats();
      res.json(stats);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke hente statistikk", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  app.get("/api/admin/reviews/:id", requireAdmin, async (req, res) => {
    try {
      const review = await storage.getProductReviewById(req.params.id);
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke hente anmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente anmeldelse" });
    }
  });

  app.post("/api/reviews/verify-order", publicLimiter, async (req, res) => {
    try {
      const { email, orderNumber } = req.body;
      if (!email || !orderNumber) {
        return res.status(400).json({ error: "E-post og ordrenummer er påkrevd" });
      }

      const { orders } = await import("@shared/schema");
      const normalizedEmail = email.trim().toLowerCase();
      const orderStr = String(orderNumber).trim();

      const [order] = await db
        .select()
        .from(orders)
        .where(
          sql`LOWER(${orders.email}) = ${normalizedEmail}
            AND (${orders.wooOrderId} = ${orderStr} OR ${orders.id} = ${orderStr})`
        )
        .limit(1);

      if (!order) {
        return res.status(404).json({ error: "Fant ingen bestilling med denne e-postadressen og ordrenummeret" });
      }

      res.json({
        valid: true,
        customerName: `${order.firstName} ${order.lastName}`.trim(),
        customerEmail: order.email,
        orderId: order.id,
      });
    } catch (error: unknown) {
      logger.error("Reviews", "Order verification error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke verifisere bestilling" });
    }
  });

  app.get("/api/reviews/verify-token/:token", publicLimiter, async (req, res) => {
    try {
      const { token } = req.params;
      if (!token || token.length < 10) return res.status(400).json({ error: "Ugyldig token" });

      const pendingReview = await storage.getProductReviewByToken(token);
      if (!pendingReview) {
        return res.status(404).json({ error: "Ugyldig eller utløpt token" });
      }

      if (pendingReview.status !== "token_pending") {
        return res.json({
          valid: true,
          alreadySubmitted: true,
          customerName: pendingReview.customerName,
          customerEmail: pendingReview.customerEmail,
        });
      }

      // Task #1058 — eksponér de distinkte produktene på den koblede
      // ordren slik at fronten kan vise et radio-valg når ordren har
      // mer enn én linje. Server-siden krever uansett `productSlug`
      // ved POST når antallet > 1, men å returnere listen her sparer
      // klienten et ekstra rundtur og lar UI rendre radio direkte.
      const products = await getDistinctOrderProducts(pendingReview.orderId);

      res.json({
        valid: true,
        alreadySubmitted: false,
        customerName: pendingReview.customerName,
        customerEmail: pendingReview.customerEmail,
        orderId: pendingReview.orderId,
        reviewId: pendingReview.id,
        products,
      });
    } catch (error: unknown) {
      logger.error("Reviews", "Token verification error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke verifisere token" });
    }
  });


  // Task #570 — Legacy POST /api/reviews er fjernet. Ditt Produkt-fronten er
  // migrert til SDK + /api/storefront/v1/reviews; v1-handler-en kaller
  // `handleStorefrontReviewSubmit` direkte. Den gamle URL-en mountes som
  // hard 410 Gone i server/routes.ts via `legacyGone`-middleware.

  app.put("/api/admin/reviews/:id", requireAdmin, async (req, res) => {
    try {
      const review = await storage.updateProductReview(req.params.id, req.body);
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke oppdatere anmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere anmeldelse" });
    }
  });

  app.post("/api/admin/reviews/:id/approve", requireAdmin, async (req, res) => {
    try {
      const rewardCode = `RT100-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      const review = await storage.approveProductReview(req.params.id, rewardCode);
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      // Task #1052 — godkjenning endrer storefront-aggregatet → invalider cache.
      await invalidateReviewRatingCache(review);
      // Task #748 — utbetal 100 kr i intern kreditt for godkjent tekstanmeldelse.
      try {
        const creditSvc = await import("../services/credit-service");
        let creditCustomerId: string | null = null;
        if (review.orderId) {
          const { db } = await import("../db");
          const { orders } = await import("@shared/schema");
          const { eq } = await import("drizzle-orm");
          const [order] = await db.select({ customerId: orders.customerId }).from(orders).where(eq(orders.id, review.orderId)).limit(1);
          creditCustomerId = order?.customerId ?? null;
        }
        if (creditCustomerId) {
          await creditSvc.addCredit({
            customerId: creditCustomerId,
            amount: creditSvc.REVIEW_TEXT_CREDIT,
            kind: "review_text",
            note: `Tekstanmeldelse #${review.id} godkjent`,
            reviewId: review.id,
            idempotent: true,
          });
        }
      } catch (creditErr) {
        logger.error("Reviews", "Kunne ikke utbetale kreditt for anmeldelse", { error: String(creditErr) });
      }
      const customerId = await findCustomerIdByEmail(review.customerEmail);
      if (customerId) {
        await awardReviewPoints(customerId, review.id).catch((err) =>
          logger.warn("Reviews", `Loyalty award failed for review ${review.id}: ${String(err)}`),
        );
      }
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke godkjenne anmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke godkjenne anmeldelse" });
    }
  });

  app.post("/api/admin/reviews/:id/reject", requireAdmin, async (req, res) => {
    try {
      const { reason } = req.body;
      const review = await storage.rejectProductReview(req.params.id, reason || "Ikke godkjent");
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      // Task #1052 — avvisning fjerner anmeldelsen fra aggregatet → invalider cache.
      await invalidateReviewRatingCache(review);
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke avvise anmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke avvise anmeldelse" });
    }
  });

  app.delete("/api/admin/reviews/:id", requireAdmin, async (req, res) => {
    try {
      // Task #1052 — slå opp slug FØR sletting så vi kan invalidere
      // riktig cache-entry uten å måtte fall back til full invalidation.
      const existing = await storage.getProductReviewById(req.params.id);
      await storage.deleteProductReview(req.params.id);
      if (existing) {
        await invalidateReviewRatingCache(existing);
      } else {
        invalidateRatingAggregateCache();
      }
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke slette anmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette anmeldelse" });
    }
  });

  app.post("/api/reviews/:id/helpful", publicLimiter, async (req, res) => {
    try {
      const parsed = helpfulVoteSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig data" });
      const { visitorId, isHelpful } = parsed.data;
      await storage.voteReviewHelpful(req.params.id, visitorId, isHelpful === true);
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke registrere stemme", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke registrere stemme" });
    }
  });

  // ============ VIDEO REVIEWS ============

  app.get("/api/admin/video-reviews", requireAdmin, async (req, res) => {
    try {
      const { status, limit } = req.query;
      const options: { status?: string; limit?: number } = {};
      if (status && typeof status === "string") options.status = status;
      if (limit && typeof limit === "string") options.limit = parseInt(limit);
      const reviews = await storage.getVideoReviews(options);
      res.json(reviews);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke hente videoanmeldelser", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente videoanmeldelser" });
    }
  });

  app.get("/api/admin/video-reviews/:id", requireAdmin, async (req, res) => {
    try {
      const review = await storage.getVideoReviewById(req.params.id);
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke hente videoanmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente videoanmeldelse" });
    }
  });

  app.post("/api/video-reviews", publicLimiter, async (req, res) => {
    try {
      const parsed = videoReviewSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig videoanmeldelsedata", details: parsed.error.flatten() });
      if (!parsed.data.termsAccepted || !parsed.data.ageConfirmed) {
        return res.status(400).json({ error: "Du må godta vilkårene og bekrefte at du er over 18 år" });
      }
      const review = await storage.createVideoReview(parsed.data);
      // Task #2866 — post-upload confirmed cost-emit (idempotent
      // pr. objectPath). Tenant resolves via front-resolveren.
      try {
        const tenantId = (req.front?.front as { tenantId?: string | null } | undefined)?.tenantId ?? null;
        const frontId = (req.front?.front as { id?: string } | undefined)?.id ?? null;
        const orgId = (req.front?.front as { organizationId?: string | null } | undefined)?.organizationId ?? null;
        if (tenantId) {
          const { recordObjectStorageCostByPathBestEffort } = await import(
            "../services/observability/tenant-cost-emitter"
          );
          const paths: string[] = [];
          const d = parsed.data as { videoUrl?: string; thumbnailUrl?: string };
          if (d.videoUrl) paths.push(d.videoUrl);
          if (d.thumbnailUrl) paths.push(d.thumbnailUrl);
          for (const p of paths) {
            if (p && p.startsWith("/objects/")) {
              void recordObjectStorageCostByPathBestEffort({
                tenantId, frontId, organizationId: orgId,
                objectPath: p, subCategory: "video_review",
              });
            }
          }
        }
      } catch { /* best-effort */ }
      res.status(201).json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke opprette videoanmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette videoanmeldelse" });
    }
  });

  app.put("/api/admin/video-reviews/:id", requireAdmin, async (req, res) => {
    try {
      const review = await storage.updateVideoReview(req.params.id, req.body);
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke oppdatere videoanmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere videoanmeldelse" });
    }
  });

  // Task #2224 — Admin kan styre rekkefølge, fremheve eller skjule
  // godkjente video-anmeldelser fra storefronten uten å avvise/slette dem.
  app.patch("/api/admin/video-reviews/:id/display", requireAdmin, async (req, res) => {
    try {
      const body = req.body ?? {};
      const patch: { featured?: boolean; sortOrder?: number; hiddenFromStorefront?: boolean } = {};
      if (typeof body.featured === "boolean") patch.featured = body.featured;
      if (typeof body.sortOrder === "number" && Number.isFinite(body.sortOrder)) {
        patch.sortOrder = Math.trunc(body.sortOrder);
      }
      if (typeof body.hiddenFromStorefront === "boolean") patch.hiddenFromStorefront = body.hiddenFromStorefront;
      const review = await storage.updateVideoReviewDisplay(req.params.id, patch);
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke oppdatere visnings-felter", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere videoanmeldelse" });
    }
  });

  app.post("/api/admin/video-reviews/:id/approve", requireAdmin, async (req, res) => {
    try {
      const giftCardCode = `RTVIDEO500-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      const review = await storage.approveVideoReview(req.params.id, giftCardCode);
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      if (review.email) {
        sendVideoApprovedEmail({
          customerEmail: review.email,
          firstName: review.firstName || "Kunde",
          giftCardCode,
        }).catch(err => logger.error("Reviews", "Kunne ikke sende video-godkjennings-e-post", { error: String(err) }));
      }
      // Task #748 — utbetal 500 kr i intern kreditt for godkjent videoanmeldelse.
      try {
        const creditSvc = await import("../services/credit-service");
        const { db } = await import("../db");
        const { customers } = await import("@shared/schema");
        const { eq } = await import("drizzle-orm");
        if (review.email) {
          const [cust] = await db.select({ id: customers.id }).from(customers).where(eq(customers.email, review.email)).limit(1);
          if (cust?.id) {
            await creditSvc.addCredit({
              customerId: cust.id,
              amount: creditSvc.REVIEW_VIDEO_CREDIT,
              kind: "review_video",
              note: `Videoanmeldelse #${review.id} godkjent`,
              videoReviewId: review.id,
              idempotent: true,
            });
          }
        }
      } catch (creditErr) {
        logger.error("Reviews", "Kunne ikke utbetale kreditt for videoanmeldelse", { error: String(creditErr) });
      }
      const customerId = await findCustomerIdByEmail(review.email);
      if (customerId) {
        await awardVideoReviewPoints(customerId, review.id).catch((err) =>
          logger.warn("Reviews", `Loyalty award failed for video ${review.id}: ${String(err)}`),
        );
      }
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke godkjenne videoanmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke godkjenne videoanmeldelse" });
    }
  });

  app.post("/api/admin/video-reviews/:id/reject", requireAdmin, async (req, res) => {
    try {
      const { reason } = req.body;
      const review = await storage.rejectVideoReview(req.params.id, reason || "Ikke godkjent");
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke avvise videoanmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke avvise videoanmeldelse" });
    }
  });

  app.delete("/api/admin/video-reviews/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteVideoReview(req.params.id);
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke slette videoanmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette videoanmeldelse" });
    }
  });

  app.patch("/api/reviews/supplement", publicLimiter, async (req, res) => {
    try {
      const { reviewToken, opplevdVerdi, brukervennlighet, abonnementOpplevelse, ekstraKommentar } = req.body;
      if (!reviewToken) return res.status(400).json({ error: "Token er påkrevd" });

      const review = await storage.getProductReviewByToken(reviewToken);
      if (!review) return res.status(404).json({ error: "Anmeldelse ikke funnet" });

      const updates: Record<string, unknown> = {};
      if (opplevdVerdi) updates.opplevdVerdi = clampInt(opplevdVerdi, 1, 5);
      if (brukervennlighet) updates.brukervennlighet = clampInt(brukervennlighet, 1, 5);

      const supplementParts: string[] = [];
      if (abonnementOpplevelse) supplementParts.push(`Abonnementsopplevelse: ${clampInt(abonnementOpplevelse, 1, 5)}/5`);
      if (ekstraKommentar) supplementParts.push(`Ekstra kommentar: ${ekstraKommentar}`);

      if (supplementParts.length > 0) {
        const existingContent = review.content || "";
        updates.content = existingContent + `\n\n[SERVICE] ${supplementParts.join(" | ")}`;
      }

      if (Object.keys(updates).length > 0) {
        await storage.updateProductReview(review.id, updates);
      }

      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Reviews", "Supplement save error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre tilleggsinformasjon" });
    }
  });

  app.post("/api/reviews/bonus-interest", publicLimiter, async (req, res) => {
    try {
      const { reviewToken, videoInterest, interviewInterest, phone, contactTime } = req.body;
      if (!reviewToken) return res.status(400).json({ error: "Token er påkrevd" });

      const review = await storage.getProductReviewByToken(reviewToken);
      if (!review) return res.status(404).json({ error: "Anmeldelse ikke funnet" });

      const bonusNotes: string[] = [];
      if (videoInterest) bonusNotes.push("VIDEO_INTEREST");
      if (interviewInterest) {
        bonusNotes.push("INTERVIEW_INTEREST");
        if (phone) bonusNotes.push(`PHONE:${phone}`);
        if (contactTime) bonusNotes.push(`CONTACT_TIME:${contactTime}`);
      }

      if (bonusNotes.length > 0) {
        const existingContent = review.content || "";
        const bonusTag = `\n\n[BONUS] ${bonusNotes.join(" | ")}`;
        await storage.updateProductReview(review.id, {
          content: existingContent + bonusTag,
        });
      }

      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Reviews", "Bonus interest save error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre bonusinteresse" });
    }
  });

  app.post("/api/admin/reviews/:id/mark-reward-sent", requireAdmin, async (req, res) => {
    try {
      const review = await storage.markProductReviewRewardSent(req.params.id);
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke oppdatere belønningsstatus", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere belønningsstatus" });
    }
  });

  app.post("/api/admin/video-reviews/:id/mark-gift-sent", requireAdmin, async (req, res) => {
    try {
      const review = await storage.markVideoReviewGiftSent(req.params.id);
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke oppdatere gavekort-status", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere gavekort-status" });
    }
  });
}
// Task #570 / #986 — Eksportert review-submit-handler. Eneste prod-kaller
// er nå `/api/storefront/v1/reviews` som påkaller den direkte via
// `callExtractedHandler`. Den tidligere legacy-URL-en `/api/reviews`
// returnerer 410 Gone (mountet i `server/routes.ts`). v1-laget bygger en
// `legacyBody` med samme felt-navn (name, email, content, reviewToken …)
// fordi vi gjenbruker hele token-/multi-produkt-/verifisert-kjøp-pipelinen
// uten duplikering.
export async function handleStorefrontReviewSubmit(req: Request, res: Response): Promise<void> {
    try {
      const parsed = reviewSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig anmeldelsedata" });
      const { name, email, images, gyllenGlod, hudkvalitet, opplevdVerdi, brukervennlighet, villeAnbefalt, orderId, reviewToken, interviewInterest, interviewPhone, interviewPreferredTime, ...rest } = parsed.data;

      const imageStr = images && images.length > 0 ? JSON.stringify(images) : null;

      // Task #1058 — Krev `productSlug` når den koblede ordren har > 1
      // distinkt `order_items.product_slug`. Uten dette ville en
      // anmeldelse på en multi-linje-ordre måtte velges via
      // auto-utleding nedstrøms (Task #1050), og rader uten slug
      // forsvinner fra rating-aggregatet. Vi avviser tidlig (400) her
      // i stedet for å la rad-en bli skrevet og falle ut senere.
      // Single-linje-ordrer beholder dagens auto-utleding.
      async function requireSlugIfMultiProduct(
        targetOrderId: string | null | undefined,
      ): Promise<{ ok: true } | { ok: false; products: Array<{ productSlug: string; productName: string }> }> {
        if (!targetOrderId) return { ok: true };
        if (rest.productSlug) return { ok: true };
        const products = await getDistinctOrderProducts(targetOrderId);
        if (products.length > 1) return { ok: false, products };
        return { ok: true };
      }

      if (reviewToken) {
        const existing = await storage.getProductReviewByToken(reviewToken);
        if (!existing) {
          return res.status(400).json({ error: "Ugyldig anmeldelsestoken" });
        }
        if (existing.status !== "token_pending") {
          return res.status(409).json({ error: "Denne anmeldelsen er allerede sendt inn" });
        }
        const slugCheck = await requireSlugIfMultiProduct(existing.orderId);
        if (!slugCheck.ok) {
          return res.status(400).json({
            error: "product_slug_required",
            message: "Ordren har flere produkter — velg hvilket produkt anmeldelsen gjelder.",
            products: slugCheck.products,
          });
        }
        const updated = await storage.updateProductReview(existing.id, {
          customerName: name,
          customerEmail: email || existing.customerEmail,
          rating: rest.rating,
          title: rest.title || "",
          content: rest.content,
          images: imageStr,
          gyllenGlod: gyllenGlod ?? null,
          hudkvalitet: hudkvalitet ?? null,
          opplevdVerdi: opplevdVerdi ?? null,
          brukervennlighet: brukervennlighet ?? null,
          villeAnbefalt: villeAnbefalt ?? null,
          interviewInterest: interviewInterest ?? false,
          interviewPhone: interviewPhone ?? null,
          interviewPreferredTime: interviewPreferredTime ?? null,
          // Task #1058 — persistér eksplisitt produktvalg på pending-
          // raden. Uten dette ville radene bli liggende med
          // `product_slug = NULL` selv etter at kunden har valgt
          // produkt, og dermed falle ut av per-produkt-aggregatet.
          // Hvis ingen ny verdi er gitt, beholdes eventuell
          // pre-utfylt slug fra token-opprettelsen.
          productSlug: rest.productSlug ?? existing.productSlug ?? null,
          status: "pending",
          verifiedPurchase: true,
        });
        return res.status(201).json(updated);
      }

      let isVerifiedPurchase = false;
      let validatedOrderId: string | null = null;

      if (orderId && email) {
        const { orders } = await import("@shared/schema");
        const [order] = await db
          .select()
          .from(orders)
          .where(eq(orders.id, orderId))
          .limit(1);
        if (order && order.email?.toLowerCase() === email.trim().toLowerCase()) {
          // Task #1058 — Multi-linje-ordre må ha eksplisitt
          // produktvalg. Sjekken kjører ETTER vi har bekreftet at
          // ordren finnes og e-posten matcher (slik at vi ikke
          // lekker info om eksistens av ordrer til ukjente).
          const slugCheck = await requireSlugIfMultiProduct(order.id);
          if (!slugCheck.ok) {
            return res.status(400).json({
              error: "product_slug_required",
              message: "Ordren har flere produkter — velg hvilket produkt anmeldelsen gjelder.",
              products: slugCheck.products,
            });
          }
          isVerifiedPurchase = true;
          validatedOrderId = order.id;

          const { productReviews } = await import("@shared/schema");
          const [existingPending] = await db
            .select()
            .from(productReviews)
            .where(and(eq(productReviews.orderId, order.id), eq(productReviews.status, "token_pending")))
            .limit(1);
          if (existingPending) {
            const updated = await storage.updateProductReview(existingPending.id, {
              customerName: name,
              customerEmail: email,
              rating: rest.rating,
              title: rest.title || "",
              content: rest.content,
              images: imageStr,
              gyllenGlod: gyllenGlod ?? null,
              hudkvalitet: hudkvalitet ?? null,
              opplevdVerdi: opplevdVerdi ?? null,
              brukervennlighet: brukervennlighet ?? null,
              villeAnbefalt: villeAnbefalt ?? null,
              interviewInterest: interviewInterest ?? false,
              interviewPhone: interviewPhone ?? null,
              interviewPreferredTime: interviewPreferredTime ?? null,
              // Task #1058 — persistér eksplisitt produktvalg (se
              // tilsvarende kommentar i reviewToken-grenen over).
              productSlug: rest.productSlug ?? existingPending.productSlug ?? null,
              status: "pending",
              verifiedPurchase: true,
            });
            return res.status(201).json(updated);
          }
        }
      }

      const review = await storage.createProductReview({
        ...rest,
        customerName: name,
        customerEmail: email || "",
        title: rest.title || "",
        images: imageStr,
        gyllenGlod: gyllenGlod ?? null,
        hudkvalitet: hudkvalitet ?? null,
        opplevdVerdi: opplevdVerdi ?? null,
        brukervennlighet: brukervennlighet ?? null,
        villeAnbefalt: villeAnbefalt ?? null,
        interviewInterest: interviewInterest ?? false,
        interviewPhone: interviewPhone ?? null,
        interviewPreferredTime: interviewPreferredTime ?? null,
        orderId: validatedOrderId,
        verifiedPurchase: isVerifiedPurchase,
      });
      // Task #3019 — Publiser `review_submitted` til CDP-aktiveringsbussen.
      // Best-effort: en feil her må aldri rulle tilbake review-raden.
      try {
        const { publishCustomerEvent } = await import("../services/cdp/customer-event-bus");
        const { readConsentState } = await import("../services/cdp/consent-gate");
        const tenantId = ((req as { front?: { front?: { tenantId?: string | null } } }).front?.front?.tenantId) ?? null;
        const frontId = ((req as { front?: { front?: { id?: string | null } } }).front?.front?.id) ?? null;
        const consent = await readConsentState(null);
        await publishCustomerEvent({
          tenantId,
          frontId,
          customerId: null,
          email: email ?? null,
          eventName: "review_submitted",
          eventId: `review:${review.id}:submitted`,
          payload: {
            reviewId: review.id,
            productId: rest.productId ?? null,
            productSlug: rest.productSlug ?? null,
            rating: rest.rating ?? null,
            orderId: validatedOrderId,
            verifiedPurchase: isVerifiedPurchase,
          },
          consent,
        });
      } catch (err) {
        logger.warn("Reviews", "CDP publish review_submitted feilet (soft)", {
          reviewId: review.id, error: err instanceof Error ? err.message : String(err),
        });
      }
      res.status(201).json(review);
    } catch (error: unknown) {
      logger.error("Reviews", "Kunne ikke opprette anmeldelse", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette anmeldelse" });
    }
}
