import { db } from "../db";
import { eq, ne, desc, and, gte, lte, sql, count, isNull, or, gt, asc, inArray } from "drizzle-orm";
import {
  type Site, type InsertSite, sites,
  type ApiKey, type InsertApiKey, apiKeys,
  type Webhook, type InsertWebhook, webhooks,
  type WebhookDelivery, webhookDeliveries,
  type ProductReview, type InsertProductReview, productReviews,
  type VideoReview, type InsertVideoReview, videoReviews,
  type ReviewHelpfulVote, reviewHelpfulVotes,
  type AiConversation, type InsertAiConversation, aiConversations,
  type AiReminder, type InsertAiReminder, aiReminders,
  aiContextSnapshots,
  type AuditLog, type InsertAuditLog, auditLogs,
  productReviewLinkAudits, type ProductReviewLinkAudit,
  type SiteSetting, siteSettings,
  type AdminNotification, type InsertAdminNotification, adminNotifications,
  type CommunicationLog, type InsertCommunicationLog, communicationLogs,
  type EmailTemplate, type InsertEmailTemplate, emailTemplates,
  type SmsTemplate, type InsertSmsTemplate, smsTemplates,
  type UserInvite, type InsertUserInvite, userInvites,
  type DiscountCode, type InsertDiscountCode, discountCodes,
  discountCodeUses, type DiscountCodeUse,
  type EmailEvent, type InsertEmailEvent, emailEvents,
  type SmsLog, type InsertSmsLog, smsLog,
  type SmsSuppression, smsSuppressions,
  emailOutbox,
  orderItems,
  orders,
  products,
} from "@shared/schema";

export async function getSites(): Promise<Site[]> {
  return db.select().from(sites).orderBy(desc(sites.createdAt));
}

export async function getSiteById(id: string): Promise<Site | undefined> {
  const [site] = await db.select().from(sites).where(eq(sites.id, id));
  return site;
}

export async function getSiteByName(name: string): Promise<Site | undefined> {
  const [site] = await db.select().from(sites).where(eq(sites.name, name));
  return site;
}

export async function createSite(site: InsertSite): Promise<Site> {
  const [created] = await db.insert(sites).values(site).returning();
  return created;
}

export async function updateSite(id: string, site: Partial<InsertSite>): Promise<Site | undefined> {
  const [updated] = await db.update(sites)
    .set({ ...site, updatedAt: new Date() })
    .where(eq(sites.id, id))
    .returning();
  return updated;
}

export async function deleteSite(id: string): Promise<boolean> {
  await db.delete(sites).where(eq(sites.id, id));
  return true;
}

export async function getApiKeys(): Promise<ApiKey[]> {
  return db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt));
}

export async function getApiKeyById(id: string): Promise<ApiKey | undefined> {
  const [key] = await db.select().from(apiKeys).where(eq(apiKeys.id, id));
  return key;
}

export async function getApiKeyByHash(keyHash: string): Promise<ApiKey | undefined> {
  const [key] = await db.select().from(apiKeys).where(eq(apiKeys.keyHash, keyHash));
  return key;
}

export async function createApiKey(key: InsertApiKey): Promise<ApiKey> {
  const [created] = await db.insert(apiKeys).values(key).returning();
  return created;
}

export async function updateApiKey(id: string, key: Partial<InsertApiKey>): Promise<ApiKey | undefined> {
  const [updated] = await db.update(apiKeys)
    .set(key)
    .where(eq(apiKeys.id, id))
    .returning();
  return updated;
}

export async function updateApiKeyLastUsed(id: string): Promise<void> {
  await db.update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiKeys.id, id));
}

export async function deleteApiKey(id: string): Promise<boolean> {
  await db.delete(apiKeys).where(eq(apiKeys.id, id));
  return true;
}

export async function getWebhooks(): Promise<Webhook[]> {
  return db.select().from(webhooks).orderBy(desc(webhooks.createdAt));
}

export async function getWebhookById(id: string): Promise<Webhook | undefined> {
  const [webhook] = await db.select().from(webhooks).where(eq(webhooks.id, id));
  return webhook;
}

export async function getActiveWebhooksForEvent(event: string): Promise<Webhook[]> {
  return db.select().from(webhooks)
    .where(and(
      eq(webhooks.isActive, true),
      sql`${event} = ANY(${webhooks.events})`
    ));
}

export async function createWebhook(webhook: InsertWebhook): Promise<Webhook> {
  const [created] = await db.insert(webhooks).values(webhook).returning();
  return created;
}

export async function updateWebhook(id: string, webhook: Partial<InsertWebhook>): Promise<Webhook | undefined> {
  const [updated] = await db.update(webhooks)
    .set(webhook)
    .where(eq(webhooks.id, id))
    .returning();
  return updated;
}

export async function updateWebhookStatus(id: string, success: boolean): Promise<void> {
  if (success) {
    await db.update(webhooks)
      .set({ lastTriggeredAt: new Date(), failureCount: 0 })
      .where(eq(webhooks.id, id));
  } else {
    await db.update(webhooks)
      .set({ lastTriggeredAt: new Date(), failureCount: sql`${webhooks.failureCount} + 1` })
      .where(eq(webhooks.id, id));
  }
}

export async function deleteWebhook(id: string): Promise<boolean> {
  await db.delete(webhookDeliveries).where(eq(webhookDeliveries.webhookId, id));
  await db.delete(webhooks).where(eq(webhooks.id, id));
  return true;
}

export async function createWebhookDelivery(delivery: Omit<WebhookDelivery, 'id' | 'createdAt'>): Promise<WebhookDelivery> {
  const [created] = await db.insert(webhookDeliveries).values(delivery).returning();
  return created;
}

export async function getWebhookDeliveries(webhookId: string, limit: number = 50): Promise<WebhookDelivery[]> {
  return db.select().from(webhookDeliveries)
    .where(eq(webhookDeliveries.webhookId, webhookId))
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(limit);
}

export async function getProductReviews(options?: {
  status?: string;
  limit?: number;
  // Task #1057 — `missingProductLink` lar admin-vyen filtrere på
  // anmeldelser som mangler produkt-tilknytning og ennå ikke er
  // vurdert manuelt. Vi krever begge betingelsene fordi en moderator
  // som har valgt "ingen tilknytning" allerede har behandlet raden,
  // og den skal da ut av køen selv om `productSlug` fortsatt er null.
  missingProductLink?: boolean;
}): Promise<ProductReview[]> {
  const excludePending = ne(productReviews.status, "token_pending");
  const filters = [] as Array<ReturnType<typeof eq>>;
  if (options?.status) {
    filters.push(eq(productReviews.status, options.status));
  } else {
    filters.push(excludePending);
  }
  if (options?.missingProductLink) {
    filters.push(isNull(productReviews.productSlug));
    filters.push(eq(productReviews.productLinkReviewed, false));
  }
  let q = db.select().from(productReviews)
    .where(filters.length === 1 ? filters[0] : and(...filters))
    .orderBy(desc(productReviews.createdAt));
  if (options?.limit) {
    q = q.limit(options.limit) as typeof q;
  }
  return q;
}

// Task #1057 — Henter de produkt-valgene en moderator skal kunne velge
// mellom når en anmeldelse uten `productSlug` skal lenkes manuelt.
//
// Returnerer to lister:
//   - `orderProducts`: distinkte produkt-slugs som faktisk lå på
//     anmeldelsens ordre (fra `order_items`). Dette er anbefalte valg
//     fordi attribusjonen mest sannsynlig hører til ett av disse.
//   - `allProducts`: hele aktive katalogen, brukt som "free pick"-
//     fallback når anmeldelsen ikke har orderId, eller når moderator
//     vet at ordren mangler den faktiske produkt-linjen.
//
// Begge listene leverer `{ slug, name }` så UI kan vise lesbare navn.
export interface ReviewProductOption {
  slug: string;
  name: string;
  // Task #1066 — kvantum og snapshot-enhetspris (i kroner) fra
  // `order_items`, slik at moderator kan skille like navn på samme
  // ordre. Aggregert per distinkt slug: quantity er sum over linjer,
  // unitPrice er prisen på første linje med slugen (alle linjer for
  // samme slug har normalt samme snapshot-pris).
  quantity: number;
  unitPrice: number;
}
// Task #1066 — Sammendrag av ordren anmeldelsen tilhører, brukt i
// "Knytt til produkt"-dialogen så moderator får ordrekontekst.
// `missing` settes når anmeldelsen har en `orderId`, men ordren er
// slettet (FK på review-raden er nullable / soft-detached).
export interface ReviewOrderSummary {
  id: string;
  orderNumber: string | null;
  createdAt: string;
  total: number;
  currency: string | null;
  missing: boolean;
}
export async function getReviewProductOptions(reviewId: string): Promise<{
  review: ProductReview | undefined;
  order: ReviewOrderSummary | null;
  orderProducts: ReviewProductOption[];
  allProducts: ReviewProductOption[];
}> {
  const [review] = await db.select().from(productReviews).where(eq(productReviews.id, reviewId));
  if (!review) {
    return { review: undefined, order: null, orderProducts: [], allProducts: [] };
  }

  // Slå opp alle linjer på ordren via `order_items.product_slug` og
  // berik med katalog-navn der vi har det. Vi tar bare distinkte slugs
  // og hopper over linjer uten slug (snapshot fra fri-tekst-import).
  // Task #1066 — Aggregerer kvantum per slug og holder snapshot-pris
  // fra første linje, slik at UI kan vise "2 × 199 kr" pr. produkt.
  let orderProducts: ReviewProductOption[] = [];
  let order: ReviewOrderSummary | null = null;
  if (review.orderId) {
    const [orderRow] = await db
      .select({
        id: orders.id,
        wooOrderId: orders.wooOrderId,
        createdAt: orders.createdAt,
        orderValue: orders.orderValue,
        currency: orders.currency,
      })
      .from(orders)
      .where(eq(orders.id, review.orderId));
    if (orderRow) {
      order = {
        id: orderRow.id,
        orderNumber: orderRow.wooOrderId,
        createdAt: orderRow.createdAt instanceof Date
          ? orderRow.createdAt.toISOString()
          : String(orderRow.createdAt),
        total: Number(orderRow.orderValue ?? 0),
        currency: orderRow.currency,
        missing: false,
      };
    } else {
      // Task #1066 — anmeldelsen peker på en ordre som ikke lenger
      // finnes (slettet). Vi returnerer en tom skall så UI kan vise
      // "ordren er slettet" uten å feile.
      order = {
        id: review.orderId,
        orderNumber: null,
        createdAt: "",
        total: 0,
        currency: null,
        missing: true,
      };
    }

    const itemRows = await db
      .select({
        slug: orderItems.productSlug,
        snapshotName: orderItems.productName,
        quantity: orderItems.quantity,
        unitPrice: orderItems.unitPrice,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, review.orderId));
    const bySlug = new Map<string, ReviewProductOption>();
    for (const it of itemRows) {
      if (!it.slug) continue;
      const existing = bySlug.get(it.slug);
      if (existing) {
        existing.quantity += Number(it.quantity ?? 0);
      } else {
        bySlug.set(it.slug, {
          slug: it.slug,
          name: it.snapshotName || it.slug,
          quantity: Number(it.quantity ?? 0),
          unitPrice: Number(it.unitPrice ?? 0),
        });
      }
    }
    orderProducts = Array.from(bySlug.values());
    if (orderProducts.length > 0) {
      const catalog = await db
        .select({ slug: products.slug, name: products.name })
        .from(products)
        .where(sql`${products.slug} = ANY(${orderProducts.map((p) => p.slug)})`);
      const byCatalog = new Map(catalog.map((p) => [p.slug, p.name]));
      orderProducts = orderProducts.map((p) => ({
        ...p,
        name: byCatalog.get(p.slug) ?? p.name,
      }));
    }
  }

  const allRows = await db
    .select({ slug: products.slug, name: products.name })
    .from(products)
    .where(eq(products.status, "active"))
    .orderBy(asc(products.name));
  const allProducts: ReviewProductOption[] = allRows.map((r) => ({
    slug: r.slug,
    name: r.name,
    quantity: 0,
    unitPrice: 0,
  }));

  return { review, order, orderProducts, allProducts };
}

// Task #1057 — Setter `productSlug` (eller bekrefter "ingen tilknytning"
// ved å sende `null`) på en anmeldelse, og markerer raden som vurdert
// så den fjernes fra "mangler produkt"-køen. Returnerer den oppdaterte
// raden, eller undefined hvis id-en ikke finnes.
export async function linkReviewProduct(
  id: string,
  productSlug: string | null,
  // Task #1067 — Aktør (admin user id) er påkrevd: hvert kall skal
  // kunne tilbakeføres til en konkret moderator. Kall fra
  // bakgrunnsjobber/backfills uten innlogget bruker skal IKKE bruke
  // denne funksjonen — de skriver direkte til `productReviews` og
  // setter ingen audit-rad.
  actorId: string,
): Promise<ProductReview | undefined> {
  if (!actorId) {
    // Defensivt: en tom streng ville lekt forbi TS hvis ringere ignorerer
    // typene. Vi feiler heller fail-fast så vi ikke skaper "ukjent
    // moderator"-rader i historikken.
    throw new Error("linkReviewProduct krever actorId for audit-loggen");
  }
  return db.transaction(async (tx) => {
    const [before] = await tx.select({ slug: productReviews.productSlug })
      .from(productReviews).where(eq(productReviews.id, id));
    if (!before) {
      return undefined;
    }
    const [updated] = await tx
      .update(productReviews)
      .set({
        productSlug,
        productLinkReviewed: true,
        productLinkReviewedBy: actorId,
        productLinkReviewedAt: new Date(),
      })
      .where(eq(productReviews.id, id))
      .returning();
    // Skriv audit-rad i samme transaksjon så vi aldri ender opp med
    // en oppdatert review uten matchende historikk.
    await tx.insert(productReviewLinkAudits).values({
      reviewId: id,
      actorId,
      previousSlug: before.slug ?? null,
      newSlug: productSlug,
    });
    return updated;
  });
}

// Task #1067 — Henter full historikk for hvem som har endret
// produkt-tilknytning på en anmeldelse, nyeste først. Brukes av
// admin-UI når moderator vil se mer enn bare *siste* handling.
export async function getReviewLinkAuditTrail(reviewId: string): Promise<ProductReviewLinkAudit[]> {
  return db.select().from(productReviewLinkAudits)
    .where(eq(productReviewLinkAudits.reviewId, reviewId))
    .orderBy(desc(productReviewLinkAudits.createdAt));
}

// Task #1057 — Antall anmeldelser som fortsatt venter på manuell
// produkt-tilknytning (NULL slug og ikke vurdert). Brukes til badge i
// admin-UI så moderatorer ser køen vokse.
export async function countReviewsMissingProductLink(): Promise<number> {
  const [row] = await db
    .select({ cnt: sql<number>`COUNT(*)::int` })
    .from(productReviews)
    .where(and(
      ne(productReviews.status, "token_pending"),
      isNull(productReviews.productSlug),
      eq(productReviews.productLinkReviewed, false),
    ));
  return Number(row?.cnt ?? 0);
}

export async function getProductReviewById(id: string): Promise<ProductReview | undefined> {
  const [review] = await db.select().from(productReviews).where(eq(productReviews.id, id));
  return review;
}

export async function createProductReview(review: InsertProductReview): Promise<ProductReview> {
  const [created] = await db.insert(productReviews).values(review).returning();
  return created;
}

export async function updateProductReview(id: string, review: Partial<InsertProductReview>): Promise<ProductReview | undefined> {
  const [updated] = await db.update(productReviews)
    .set(review)
    .where(eq(productReviews.id, id))
    .returning();
  return updated;
}

export async function approveProductReview(id: string, rewardCode: string): Promise<ProductReview | undefined> {
  const [approved] = await db.update(productReviews)
    .set({
      status: 'approved',
      rewardCode: rewardCode,
      approvedAt: new Date(),
    })
    .where(eq(productReviews.id, id))
    .returning();
  return approved;
}

export async function rejectProductReview(id: string, reason: string): Promise<ProductReview | undefined> {
  const [rejected] = await db.update(productReviews)
    .set({
      status: 'rejected',
      rejectionReason: reason,
    })
    .where(eq(productReviews.id, id))
    .returning();
  return rejected;
}

export async function deleteProductReview(id: string): Promise<boolean> {
  await db.delete(reviewHelpfulVotes).where(eq(reviewHelpfulVotes.reviewId, id));
  await db.delete(productReviews).where(eq(productReviews.id, id));
  return true;
}

export async function voteReviewHelpful(reviewId: string, visitorId: string, isHelpful: boolean): Promise<void> {
  const [existingVote] = await db.select().from(reviewHelpfulVotes)
    .where(and(
      eq(reviewHelpfulVotes.reviewId, reviewId),
      eq(reviewHelpfulVotes.visitorId, visitorId)
    ));

  if (existingVote) {
    if (existingVote.isHelpful !== isHelpful) {
      await db.update(reviewHelpfulVotes)
        .set({ isHelpful })
        .where(eq(reviewHelpfulVotes.id, existingVote.id));
      
      if (isHelpful) {
        await db.update(productReviews)
          .set({
            helpfulCount: sql`${productReviews.helpfulCount} + 1`,
            notHelpfulCount: sql`${productReviews.notHelpfulCount} - 1`
          })
          .where(eq(productReviews.id, reviewId));
      } else {
        await db.update(productReviews)
          .set({
            helpfulCount: sql`${productReviews.helpfulCount} - 1`,
            notHelpfulCount: sql`${productReviews.notHelpfulCount} + 1`
          })
          .where(eq(productReviews.id, reviewId));
      }
    }
  } else {
    await db.insert(reviewHelpfulVotes).values({
      reviewId,
      visitorId,
      isHelpful
    });
    
    if (isHelpful) {
      await db.update(productReviews)
        .set({ helpfulCount: sql`${productReviews.helpfulCount} + 1` })
        .where(eq(productReviews.id, reviewId));
    } else {
      await db.update(productReviews)
        .set({ notHelpfulCount: sql`${productReviews.notHelpfulCount} + 1` })
        .where(eq(productReviews.id, reviewId));
    }
  }
}

export async function getReviewStats(): Promise<{
  totalReviews: number;
  approvedReviews: number;
  pendingReviews: number;
  averageRating: number;
  attributeAverages: {
    gyllenGlod: number;
    hudkvalitet: number;
    opplevdVerdi: number;
    brukervennlighet: number;
    villeAnbefalt: number;
  };
}> {
  const allReviews = await db.select().from(productReviews);
  const submittedReviews = allReviews.filter(r => r.status !== 'token_pending');
  const approvedReviews = allReviews.filter(r => r.status === 'approved');
  const pendingReviews = allReviews.filter(r => r.status === 'pending');

  const avgRating = approvedReviews.length > 0
    ? approvedReviews.reduce((sum, r) => sum + r.rating, 0) / approvedReviews.length
    : 0;

  const getAvg = (field: keyof ProductReview) => {
    const values = approvedReviews.filter(r => r[field] !== null).map(r => r[field] as number);
    return values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  };

  return {
    totalReviews: submittedReviews.length,
    approvedReviews: approvedReviews.length,
    pendingReviews: pendingReviews.length,
    averageRating: Math.round(avgRating * 10) / 10,
    attributeAverages: {
      gyllenGlod: Math.round(getAvg('gyllenGlod') * 10) / 10,
      hudkvalitet: Math.round(getAvg('hudkvalitet') * 10) / 10,
      opplevdVerdi: Math.round(getAvg('opplevdVerdi') * 10) / 10,
      brukervennlighet: Math.round(getAvg('brukervennlighet') * 10) / 10,
      villeAnbefalt: Math.round(getAvg('villeAnbefalt') * 10) / 10,
    }
  };
}

export async function getProductReviewByToken(token: string): Promise<ProductReview | undefined> {
  const [review] = await db.select().from(productReviews).where(eq(productReviews.reviewToken, token)).limit(1);
  return review;
}

export async function getVideoReviews(options?: { status?: string; limit?: number }): Promise<VideoReview[]> {
  if (options?.status && options?.limit) {
    return db.select().from(videoReviews)
      .where(eq(videoReviews.status, options.status))
      .orderBy(desc(videoReviews.createdAt))
      .limit(options.limit);
  }
  if (options?.status) {
    return db.select().from(videoReviews)
      .where(eq(videoReviews.status, options.status))
      .orderBy(desc(videoReviews.createdAt));
  }
  if (options?.limit) {
    return db.select().from(videoReviews)
      .orderBy(desc(videoReviews.createdAt))
      .limit(options.limit);
  }
  return db.select().from(videoReviews).orderBy(desc(videoReviews.createdAt));
}

export async function getVideoReviewById(id: string): Promise<VideoReview | undefined> {
  const [review] = await db.select().from(videoReviews).where(eq(videoReviews.id, id));
  return review;
}

export async function createVideoReview(review: InsertVideoReview): Promise<VideoReview> {
  const [created] = await db.insert(videoReviews).values(review).returning();
  return created;
}

export async function updateVideoReview(id: string, review: Partial<InsertVideoReview>): Promise<VideoReview | undefined> {
  const [updated] = await db.update(videoReviews)
    .set(review)
    .where(eq(videoReviews.id, id))
    .returning();
  return updated;
}

// Task #2224 — Admin-styrt visning av godkjente video-anmeldelser på
// storefronten. Egen helper (i stedet for utvidet `updateVideoReview`)
// fordi disse feltene er bevisst utelatt fra `InsertVideoReview` så
// publikum ikke kan sette dem ved innsending.
export async function updateVideoReviewDisplay(
  id: string,
  patch: { featured?: boolean; sortOrder?: number; hiddenFromStorefront?: boolean },
): Promise<VideoReview | undefined> {
  const set: Record<string, unknown> = {};
  if (typeof patch.featured === "boolean") set.featured = patch.featured;
  if (typeof patch.sortOrder === "number" && Number.isFinite(patch.sortOrder)) {
    set.sortOrder = Math.trunc(patch.sortOrder);
  }
  if (typeof patch.hiddenFromStorefront === "boolean") set.hiddenFromStorefront = patch.hiddenFromStorefront;
  if (Object.keys(set).length === 0) {
    const [current] = await db.select().from(videoReviews).where(eq(videoReviews.id, id));
    return current;
  }
  const [updated] = await db.update(videoReviews)
    .set(set)
    .where(eq(videoReviews.id, id))
    .returning();
  return updated;
}

export async function approveVideoReview(id: string, giftCardCode: string): Promise<VideoReview | undefined> {
  const [approved] = await db.update(videoReviews)
    .set({
      status: 'approved',
      giftCardCode: giftCardCode,
      approvedAt: new Date(),
    })
    .where(eq(videoReviews.id, id))
    .returning();
  return approved;
}

export async function rejectVideoReview(id: string, reason: string): Promise<VideoReview | undefined> {
  const [rejected] = await db.update(videoReviews)
    .set({
      status: 'rejected',
      rejectionReason: reason,
    })
    .where(eq(videoReviews.id, id))
    .returning();
  return rejected;
}

export async function deleteVideoReview(id: string): Promise<boolean> {
  await db.delete(videoReviews).where(eq(videoReviews.id, id));
  return true;
}

export async function markProductReviewRewardSent(id: string): Promise<ProductReview | undefined> {
  const [updated] = await db.update(productReviews)
    .set({
      rewardSent: true,
      rewardSentAt: new Date(),
    })
    .where(eq(productReviews.id, id))
    .returning();
  return updated;
}

export async function markVideoReviewGiftSent(id: string): Promise<VideoReview | undefined> {
  const [updated] = await db.update(videoReviews)
    .set({
      giftCardSent: true,
      giftCardSentAt: new Date(),
    })
    .where(eq(videoReviews.id, id))
    .returning();
  return updated;
}

export async function createAiConversation(msg: InsertAiConversation): Promise<AiConversation> {
  const [row] = await db.insert(aiConversations).values(msg).returning();
  return row;
}

export async function getAiConversationsBySession(sessionId: string, limit = 50): Promise<AiConversation[]> {
  return db.select().from(aiConversations)
    .where(eq(aiConversations.sessionId, sessionId))
    .orderBy(desc(aiConversations.createdAt))
    .limit(limit);
}

export async function createAiReminder(reminder: InsertAiReminder): Promise<AiReminder> {
  const [row] = await db.insert(aiReminders).values(reminder).returning();
  return row;
}

export async function getAiReminders(status?: string): Promise<AiReminder[]> {
  if (status) {
    return db.select().from(aiReminders)
      .where(eq(aiReminders.status, status))
      .orderBy(desc(aiReminders.dueAt));
  }
  return db.select().from(aiReminders).orderBy(desc(aiReminders.dueAt));
}

export async function updateAiReminderStatus(id: number, status: string): Promise<AiReminder | undefined> {
  const updates: Record<string, unknown> = { status };
  if (status === "completed") updates.completedAt = new Date();
  const [row] = await db.update(aiReminders).set(updates).where(eq(aiReminders.id, id)).returning();
  return row;
}

export async function createAiContextSnapshot(snapshotType: string, data: Record<string, unknown>): Promise<void> {
  await db.insert(aiContextSnapshots).values({ snapshotType, data });
}

export async function getLatestAiContextSnapshot(snapshotType: string) {
  const [row] = await db.select().from(aiContextSnapshots)
    .where(eq(aiContextSnapshots.snapshotType, snapshotType))
    .orderBy(desc(aiContextSnapshots.createdAt))
    .limit(1);
  return row;
}

export async function createAuditLog(log: InsertAuditLog): Promise<AuditLog> {
  const [row] = await db.insert(auditLogs).values(log).returning();
  return row;
}

export async function getAuditLogs(options?: { action?: string; actionsIn?: string[]; entityType?: string; adminUser?: string; startDate?: Date; endDate?: Date; limit?: number; offset?: number }): Promise<AuditLog[]> {
  const conditions = [];
  if (options?.action) conditions.push(eq(auditLogs.action, options.action));
  if (options?.actionsIn && options.actionsIn.length > 0) conditions.push(inArray(auditLogs.action, options.actionsIn));
  if (options?.entityType) conditions.push(eq(auditLogs.entityType, options.entityType));
  if (options?.adminUser) conditions.push(eq(auditLogs.adminUser, options.adminUser));
  if (options?.startDate) conditions.push(gte(auditLogs.createdAt, options.startDate));
  if (options?.endDate) conditions.push(lte(auditLogs.createdAt, options.endDate));

  const query = db.select().from(auditLogs);
  const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
  return withWhere
    .orderBy(desc(auditLogs.createdAt))
    .limit(options?.limit || 100)
    .offset(options?.offset || 0);
}

export async function getAuditLogCount(options?: { action?: string; actionsIn?: string[]; entityType?: string; adminUser?: string; startDate?: Date; endDate?: Date }): Promise<number> {
  const conditions = [];
  if (options?.action) conditions.push(eq(auditLogs.action, options.action));
  if (options?.actionsIn && options.actionsIn.length > 0) conditions.push(inArray(auditLogs.action, options.actionsIn));
  if (options?.entityType) conditions.push(eq(auditLogs.entityType, options.entityType));
  if (options?.adminUser) conditions.push(eq(auditLogs.adminUser, options.adminUser));
  if (options?.startDate) conditions.push(gte(auditLogs.createdAt, options.startDate));
  if (options?.endDate) conditions.push(lte(auditLogs.createdAt, options.endDate));

  const query = db.select({ count: count() }).from(auditLogs);
  const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
  const [result] = await withWhere;
  return Number(result?.count || 0);
}

export async function getSiteSettings(): Promise<Record<string, string | null>> {
  const rows = await db.select().from(siteSettings);
  const result: Record<string, string | null> = {};
  for (const row of rows) {
    result[row.key] = row.value;
  }
  return result;
}

export async function getSiteSetting(key: string): Promise<string | null> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, key));
  return row?.value ?? null;
}

export async function upsertSiteSetting(key: string, value: string | null): Promise<SiteSetting> {
  const [row] = await db.insert(siteSettings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value, updatedAt: new Date() },
    })
    .returning();
  return row;
}

export async function upsertSiteSettings(settings: Record<string, string | null>): Promise<void> {
  for (const [key, value] of Object.entries(settings)) {
    await upsertSiteSetting(key, value);
  }
}

export async function getAdminNotifications(limit: number = 50): Promise<AdminNotification[]> {
  return db.select().from(adminNotifications).orderBy(desc(adminNotifications.createdAt)).limit(limit);
}

export async function getAdminNotificationUnreadCount(): Promise<number> {
  const [result] = await db.select({ count: count() }).from(adminNotifications).where(eq(adminNotifications.isRead, false));
  return result?.count || 0;
}

export async function markAdminNotificationRead(id: string): Promise<AdminNotification | undefined> {
  const [updated] = await db.update(adminNotifications).set({ isRead: true }).where(eq(adminNotifications.id, id)).returning();
  return updated;
}

export async function markAllAdminNotificationsRead(): Promise<void> {
  await db.update(adminNotifications).set({ isRead: true }).where(eq(adminNotifications.isRead, false));
}

export async function createAdminNotification(data: InsertAdminNotification): Promise<AdminNotification> {
  const [notif] = await db.insert(adminNotifications).values(data).returning();
  return notif;
}

export async function createCommunicationLog(data: InsertCommunicationLog): Promise<CommunicationLog> {
  const [log] = await db.insert(communicationLogs).values(data).returning();
  return log;
}

// Task #468 — engasjement-nivå-filter for utboks. "high" = e-post som er
// åpnet/klikket (eller SMS som er levert ifølge Twilio DLR). "low" = e-post
// som er sendt men ikke åpnet (eller SMS som feilet/ikke ble levert).
// Implementeres som EXISTS-subquery mot email_events / sms_log basert på
// metadata->>'providerMessageId' / metadata->>'providerSid' som logAndSend
// hhv. sendSms skriver inn i communicationLogs.metadata.
function buildEngagementLevelCondition(
  level: "high" | "low",
  channel: string | undefined,
): ReturnType<typeof sql> | null {
  const ch = channel ?? "email";
  if (ch === "email") {
    if (level === "high") {
      return sql`EXISTS (
        SELECT 1 FROM email_events ee
         WHERE ee.message_id = ${communicationLogs.metadata} ->> 'providerMessageId'
           AND ee.event_type IN ('opened','clicked')
      )`;
    }
    // low: sendt, men ingen open/click registrert
    return sql`(
      ${communicationLogs.status} = 'sent'
      AND NOT EXISTS (
        SELECT 1 FROM email_events ee
         WHERE ee.message_id = ${communicationLogs.metadata} ->> 'providerMessageId'
           AND ee.event_type IN ('opened','clicked')
      )
    )`;
  }
  if (ch === "sms") {
    if (level === "high") {
      return sql`EXISTS (
        SELECT 1 FROM sms_log sl
         WHERE sl.provider_sid = ${communicationLogs.metadata} ->> 'providerSid'
           AND sl.dlr_status = 'delivered'
      )`;
    }
    // low: alt som IKKE er bekreftet levert (eksplisitt failed/undelivered
    // ELLER mangler success-DLR ennå). Speiler review-tilbakemeldingen om
    // at "lavt" engasjement skal dekke både failed og sent-uten-DLR.
    return sql`(
      ${communicationLogs.status} IN ('sent','failed','queued')
      AND NOT EXISTS (
        SELECT 1 FROM sms_log sl
         WHERE sl.provider_sid = ${communicationLogs.metadata} ->> 'providerSid'
           AND sl.dlr_status = 'delivered'
      )
    )`;
  }
  return null;
}

export async function getCommunicationLogs(options?: {
  channel?: string;
  type?: string;
  status?: string;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
  limit?: number;
  offset?: number;
  permanentlyFailed?: boolean;
  engagementLevel?: "high" | "low";
}): Promise<CommunicationLog[]> {
  const conditions = [];
  if (options?.channel) conditions.push(eq(communicationLogs.channel, options.channel));
  if (options?.type) conditions.push(eq(communicationLogs.type, options.type));
  if (options?.status) conditions.push(eq(communicationLogs.status, options.status));
  if (options?.dateFrom) conditions.push(gte(communicationLogs.createdAt, options.dateFrom));
  if (options?.dateTo) conditions.push(lte(communicationLogs.createdAt, options.dateTo));
  if (options?.search) {
    conditions.push(sql`(${communicationLogs.recipientAddress} ILIKE ${'%' + options.search + '%'} OR ${communicationLogs.subject} ILIKE ${'%' + options.search + '%'} OR ${communicationLogs.recipientName} ILIKE ${'%' + options.search + '%'})`);
  }
  // Task #1146 — Filter "Permanent feilet" speiler daily-alert-kriteriene:
  // status='failed' OG retryCount >= MAX_ATTEMPTS (3). Brukes av Utboks-UIet
  // for å gruppere rader som flush-jobben har gitt opp.
  if (options?.permanentlyFailed) {
    conditions.push(eq(communicationLogs.status, "failed"));
    conditions.push(sql`${communicationLogs.retryCount} >= 3`);
  }
  if (options?.engagementLevel) {
    const c = buildEngagementLevelCondition(options.engagementLevel, options.channel);
    if (c) conditions.push(c);
  }

  const query = db.select({
    id: communicationLogs.id,
    channel: communicationLogs.channel,
    type: communicationLogs.type,
    recipientAddress: communicationLogs.recipientAddress,
    recipientName: communicationLogs.recipientName,
    senderAddress: communicationLogs.senderAddress,
    subject: communicationLogs.subject,
    htmlContent: sql<string | null>`NULL`.as("html_content"),
    textContent: sql<string | null>`NULL`.as("text_content"),
    status: communicationLogs.status,
    errorMessage: communicationLogs.errorMessage,
    relatedEntityType: communicationLogs.relatedEntityType,
    relatedEntityId: communicationLogs.relatedEntityId,
    metadata: communicationLogs.metadata,
    // Task #1146 — eksponer retry-state så Utboks-UIet kan vise
    // "Gitt opp"-badge for rader med retryCount >= MAX_ATTEMPTS.
    retryCount: communicationLogs.retryCount,
    nextRetryAt: communicationLogs.nextRetryAt,
    sentAt: communicationLogs.sentAt,
    createdAt: communicationLogs.createdAt,
  }).from(communicationLogs);

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const result = whereClause
    ? await query.where(whereClause).orderBy(desc(communicationLogs.createdAt)).limit(options?.limit ?? 50).offset(options?.offset ?? 0)
    : await query.orderBy(desc(communicationLogs.createdAt)).limit(options?.limit ?? 50).offset(options?.offset ?? 0);

  return result as CommunicationLog[];
}

export async function getCommunicationLogById(id: string): Promise<CommunicationLog | undefined> {
  const [log] = await db.select().from(communicationLogs).where(eq(communicationLogs.id, id));
  return log;
}

export async function getCommunicationLogCount(options?: {
  channel?: string;
  type?: string;
  status?: string;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
  permanentlyFailed?: boolean;
  engagementLevel?: "high" | "low";
}): Promise<number> {
  const conditions = [];
  if (options?.channel) conditions.push(eq(communicationLogs.channel, options.channel));
  if (options?.type) conditions.push(eq(communicationLogs.type, options.type));
  if (options?.status) conditions.push(eq(communicationLogs.status, options.status));
  if (options?.dateFrom) conditions.push(gte(communicationLogs.createdAt, options.dateFrom));
  if (options?.dateTo) conditions.push(lte(communicationLogs.createdAt, options.dateTo));
  if (options?.search) {
    conditions.push(sql`(${communicationLogs.recipientAddress} ILIKE ${'%' + options.search + '%'} OR ${communicationLogs.subject} ILIKE ${'%' + options.search + '%'} OR ${communicationLogs.recipientName} ILIKE ${'%' + options.search + '%'})`);
  }
  // Task #1146 — speil "Permanent feilet"-filteret i list-funksjonen.
  if (options?.permanentlyFailed) {
    conditions.push(eq(communicationLogs.status, "failed"));
    conditions.push(sql`${communicationLogs.retryCount} >= 3`);
  }
  if (options?.engagementLevel) {
    const c = buildEngagementLevelCondition(options.engagementLevel, options.channel);
    if (c) conditions.push(c);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const query = db.select({ count: count() }).from(communicationLogs);
  const [result] = whereClause ? await query.where(whereClause) : await query;
  return result?.count ?? 0;
}

export async function getCommunicationLogStats(): Promise<{
  totalSent: number;
  totalFailed: number;
  failureRate: number;
  last24h: number;
  last7d: number;
}> {
  const now = new Date();
  const h24 = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const d7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [totalSentResult] = await db.select({ count: count() }).from(communicationLogs).where(eq(communicationLogs.status, "sent"));
  const [totalFailedResult] = await db.select({ count: count() }).from(communicationLogs).where(eq(communicationLogs.status, "failed"));
  const [last24hResult] = await db.select({ count: count() }).from(communicationLogs).where(gte(communicationLogs.createdAt, h24));
  const [last7dResult] = await db.select({ count: count() }).from(communicationLogs).where(gte(communicationLogs.createdAt, d7));

  const sent = totalSentResult?.count ?? 0;
  const failed = totalFailedResult?.count ?? 0;
  const total = sent + failed;
  const failureRate = total > 0 ? Math.round((failed / total) * 10000) / 100 : 0;

  return {
    totalSent: sent,
    totalFailed: failed,
    failureRate,
    last24h: last24hResult?.count ?? 0,
    last7d: last7dResult?.count ?? 0,
  };
}

export async function getEmailTemplates(): Promise<EmailTemplate[]> {
  return db.select().from(emailTemplates).orderBy(emailTemplates.type);
}

export async function getEmailTemplateByType(type: string): Promise<EmailTemplate | undefined> {
  const [template] = await db.select().from(emailTemplates).where(eq(emailTemplates.type, type));
  return template;
}

export async function upsertEmailTemplate(data: InsertEmailTemplate): Promise<EmailTemplate> {
  const existing = await getEmailTemplateByType(data.type);
  if (existing) {
    const [updated] = await db.update(emailTemplates)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(emailTemplates.type, data.type))
      .returning();
    return updated;
  }
  const [created] = await db.insert(emailTemplates).values(data).returning();
  return created;
}

export async function deleteEmailTemplate(type: string): Promise<void> {
  await db.delete(emailTemplates).where(eq(emailTemplates.type, type));
}

export async function setEmailTemplateActive(type: string, isActive: boolean, defaults: { name: string; subject: string; htmlContent: string; variables: string[] }): Promise<EmailTemplate> {
  const existing = await getEmailTemplateByType(type);
  if (existing) {
    const [updated] = await db.update(emailTemplates)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(emailTemplates.type, type))
      .returning();
    return updated;
  }
  const [created] = await db.insert(emailTemplates).values({
    type,
    name: defaults.name,
    subject: defaults.subject,
    htmlContent: defaults.htmlContent,
    variables: defaults.variables,
    isActive,
  }).returning();
  return created;
}

// =====================================================================
// SMS templates (Task #633) — admin-overstyrte SMS-maler. Mirror av
// e-post-malenes lagrings-API, men uten subject/html.
// =====================================================================

export async function getSmsTemplates(): Promise<SmsTemplate[]> {
  return db.select().from(smsTemplates).orderBy(smsTemplates.type);
}

export async function getSmsTemplateByType(type: string): Promise<SmsTemplate | undefined> {
  const [template] = await db.select().from(smsTemplates).where(eq(smsTemplates.type, type));
  return template;
}

export async function upsertSmsTemplate(data: InsertSmsTemplate): Promise<SmsTemplate> {
  const existing = await getSmsTemplateByType(data.type);
  if (existing) {
    const [updated] = await db.update(smsTemplates)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(smsTemplates.type, data.type))
      .returning();
    return updated;
  }
  const [created] = await db.insert(smsTemplates).values(data).returning();
  return created;
}

export async function deleteSmsTemplate(type: string): Promise<void> {
  await db.delete(smsTemplates).where(eq(smsTemplates.type, type));
}

export async function setSmsTemplateActive(type: string, isActive: boolean, defaults: { name: string; body: string; variables: string[] }): Promise<SmsTemplate> {
  const existing = await getSmsTemplateByType(type);
  if (existing) {
    const [updated] = await db.update(smsTemplates)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(smsTemplates.type, type))
      .returning();
    return updated;
  }
  const [created] = await db.insert(smsTemplates).values({
    type,
    name: defaults.name,
    body: defaults.body,
    variables: defaults.variables,
    isActive,
  }).returning();
  return created;
}

// =====================================================================
// User invites
// =====================================================================

export async function listUserInvites(): Promise<UserInvite[]> {
  return db.select().from(userInvites).orderBy(desc(userInvites.createdAt));
}

export async function getPendingUserInvites(): Promise<UserInvite[]> {
  const now = new Date();
  return db
    .select()
    .from(userInvites)
    .where(
      and(
        isNull(userInvites.acceptedAt),
        isNull(userInvites.revokedAt),
        gt(userInvites.expiresAt, now),
      ),
    )
    .orderBy(desc(userInvites.createdAt));
}

export async function getUserInviteByToken(token: string): Promise<UserInvite | undefined> {
  const [invite] = await db.select().from(userInvites).where(eq(userInvites.token, token));
  return invite;
}

export async function getUserInviteById(id: string): Promise<UserInvite | undefined> {
  const [invite] = await db.select().from(userInvites).where(eq(userInvites.id, id));
  return invite;
}

export async function getActiveInviteByEmail(email: string): Promise<UserInvite | undefined> {
  const now = new Date();
  const [invite] = await db
    .select()
    .from(userInvites)
    .where(
      and(
        eq(userInvites.email, email),
        isNull(userInvites.acceptedAt),
        isNull(userInvites.revokedAt),
        gt(userInvites.expiresAt, now),
      ),
    )
    .orderBy(desc(userInvites.createdAt));
  return invite;
}

export async function createUserInvite(data: InsertUserInvite): Promise<UserInvite> {
  const [invite] = await db.insert(userInvites).values(data).returning();
  return invite;
}

export async function markInviteEmailSent(id: string): Promise<void> {
  await db.update(userInvites).set({ emailSentAt: new Date() }).where(eq(userInvites.id, id));
}

// Task #2945 — Tillat superadmin å redigere en utestående invitasjon uten
// å invalidere tokenet. Kun hvit-listede felter (rolle, displayName, title,
// team, frontRoles) kan oppdateres — token/email/expiresAt/status er bevisst
// utelatt så lenken som allerede er sendt fortsatt fungerer.
export async function updateUserInvite(
  id: string,
  patch: {
    role?: string;
    displayName?: string | null;
    title?: string | null;
    team?: string | null;
    frontRoles?: unknown;
  },
): Promise<UserInvite | undefined> {
  const set: Record<string, unknown> = {};
  if (patch.role !== undefined) set.role = patch.role;
  if (patch.displayName !== undefined) set.displayName = patch.displayName;
  if (patch.title !== undefined) set.title = patch.title;
  if (patch.team !== undefined) set.team = patch.team;
  if (patch.frontRoles !== undefined) set.frontRoles = patch.frontRoles;
  if (Object.keys(set).length === 0) {
    return getUserInviteById(id);
  }
  const [invite] = await db
    .update(userInvites)
    .set(set)
    .where(eq(userInvites.id, id))
    .returning();
  return invite;
}

export async function revokeUserInvite(id: string): Promise<UserInvite | undefined> {
  const [invite] = await db
    .update(userInvites)
    .set({ revokedAt: new Date() })
    .where(eq(userInvites.id, id))
    .returning();
  return invite;
}

export async function acceptUserInvite(id: string, userId: string): Promise<void> {
  await db
    .update(userInvites)
    .set({ acceptedAt: new Date(), acceptedByUserId: userId })
    .where(eq(userInvites.id, id));
}

// =====================================================================
// Discount codes
// =====================================================================

export async function listDiscountCodes(): Promise<DiscountCode[]> {
  return db.select().from(discountCodes).orderBy(desc(discountCodes.createdAt));
}

export async function getDiscountCodeById(id: string): Promise<DiscountCode | undefined> {
  const [code] = await db.select().from(discountCodes).where(eq(discountCodes.id, id));
  return code;
}

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbOrTx = typeof db | DbTx;

// Task #1963 — Front-aware oppslag. Etter at unique-indeksen ble endret
// til `(code, COALESCE(front_id, '__global__'))` kan samme kode-streng
// eksistere på flere fronter samtidig. Denne funksjonen må derfor
// disambigueres pr. front, ellers returnerer den vilkårlig rad.
//
// Presedens når `frontId` er oppgitt: eksakt front-match først,
// deretter global (front_id IS NULL) som fallback. Dette matcher
// hvordan apply-/checkout-flytene resonerer rundt scope.
//
// Når `frontId` er null/undefined returnerer vi kun globale koder
// (front_id IS NULL) — å plukke en vilkårlig front-bundet kode i en
// kontekst uten front ville være en authz-bug.
//
// Admin-oppretting/duplikat-sjekk: callere som vil sjekke "finnes
// koden ALLEREDE noen sted?" må bruke `getDiscountCodeByCodeAnywhere`
// (under) — vi tar den bevisste lookup-bredden eksplisitt.
export async function getDiscountCodeByCode(
  code: string,
  frontId: string | null | undefined,
  executor: DbOrTx = db,
): Promise<DiscountCode | undefined> {
  if (frontId) {
    const [exact] = await executor
      .select()
      .from(discountCodes)
      .where(and(eq(discountCodes.code, code), eq(discountCodes.frontId, frontId)));
    if (exact) return exact;
  }
  const [global] = await executor
    .select()
    .from(discountCodes)
    .where(and(eq(discountCodes.code, code), sql`${discountCodes.frontId} IS NULL`));
  return global;
}

// Task #1963 — Eksplisitt "finnes koden i det hele tatt?"-oppslag for
// admin-duplikat-sjekk på opprett/oppdater. Returnerer alle rader med
// samme kode-streng på tvers av fronter.
export async function getDiscountCodesByCodeAnywhere(
  code: string,
  executor: DbOrTx = db,
): Promise<DiscountCode[]> {
  return executor.select().from(discountCodes).where(eq(discountCodes.code, code));
}

export async function createDiscountCode(data: InsertDiscountCode): Promise<DiscountCode> {
  const [created] = await db.insert(discountCodes).values(data).returning();
  return created;
}

export async function updateDiscountCode(
  id: string,
  data: Partial<InsertDiscountCode>,
): Promise<DiscountCode | undefined> {
  const [updated] = await db
    .update(discountCodes)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(discountCodes.id, id))
    .returning();
  return updated;
}

export async function deleteDiscountCode(id: string): Promise<void> {
  await db.delete(discountCodes).where(eq(discountCodes.id, id));
}

// Atomisk inkrement av usesCount når en kode innløses i checkout.
// WHERE-klausulen sikrer at vi ikke overstiger maxUses ved samtidige
// requests. Aksepterer en valgfri tx slik at increment kan kjøre i samme
// transaksjon som ordre-inserten — hvis ordren ruller tilbake, gjør også
// usesCount-økningen det.
//
// Task #1963 — Hvis `audit` er satt skriver vi i tillegg en rad til
// `discount_code_uses` med samme transaksjon. Det gir oss
// refund-aware telleverk + kunde-historikk pr. kode. UNIQUE-indeksen
// (discount_code_id, order_id) gjør innsettingen idempotent: en retry
// med samme orderId vil feile, men ettersom inserten skjer inne i
// samme tx som ordre-opprettelsen kan den i praksis ikke kollidere.
// Task #1963 — Typed error så callere kan mappe avvisning til
// kontrakt-koden `BRUKT_MAKS_PER_KUNDE` (i stedet for å parse strenger).
// Selve `maxUses`-grensen returnerer fortsatt `undefined` (samme API som
// før Task #1963) — race-resultatet "koden ble brukt opp like før deg"
// er semantisk forskjellig fra "DU har brukt den før".
export class DiscountPerCustomerLimitError extends Error {
  readonly code = "BRUKT_MAKS_PER_KUNDE" as const;
  constructor() {
    super("Du har allerede brukt denne rabatt-koden");
    this.name = "DiscountPerCustomerLimitError";
  }
}

// Task #1963 — Atomisk innløsning. SELECT ... FOR UPDATE låser code-raden
// så samtidige checkout-kall serialiseres pr. kode. Innenfor låsen
// teller vi kundens aktive innløsninger og avbryter med
// `DiscountPerCustomerLimitError` hvis `maxUsesPerCustomer` ville blitt
// brutt — pre-check + increment kunne race-tape begge gjennom.
//
// Audit-rad og inkrement skjer i samme tx slik at en rollback fjerner
// alt samtidig. `executor` MÅ være en transaksjon når
// `enforceMaxUsesPerCustomer`/`audit` er satt; for "kun maxUses"-callere
// (eksisterende tester) faller vi tilbake til en intern tx hvis db-en
// gis direkte.
export async function incrementDiscountCodeUsesAtomic(
  id: string,
  executor: DbOrTx = db,
  audit?: {
    // orderId er valgfri: pipeline-flyten kjenner ikke ordren-id-en
    // før AFTER låsen er sluppet (den lager ordren etter), så da
    // skipper vi audit-row-skrivingen her og lar caller insert-e den
    // post-ordre. Legacy /api/orders-flyten har derimot ordren før
    // den kaller increment, og kan sende inn orderId her.
    orderId?: string;
    customerId?: string | null;
    customerEmailNorm?: string | null;
    customerPhoneNorm?: string | null;
    frontId?: string | null;
    amountOre: number;
    enforceMaxUsesPerCustomer?: boolean;
  },
): Promise<DiscountCode | undefined> {
  const run = async (tx: DbOrTx): Promise<DiscountCode | undefined> => {
    // 1) Lock code-raden for å serialisere samtidige innløsninger.
    //    Bruker Drizzle's `.for("update")` så vi får camelCase-kolonner
    //    (raw SELECT * gir snake_case og falsy `isActive`/`maxUses`).
    const [locked] = await tx
      .select()
      .from(discountCodes)
      .where(eq(discountCodes.id, id))
      .for("update");
    if (!locked) return undefined;

    // 2) Standard gating (samme som før, men nå mot låst rad).
    const now = Date.now();
    if (!locked.isActive) return undefined;
    if (locked.startsAt && locked.startsAt.getTime() > now) return undefined;
    if (locked.expiresAt && locked.expiresAt.getTime() < now) return undefined;
    if (locked.maxUses != null && locked.usesCount >= locked.maxUses) return undefined;

    // 3) Per-kunde-grense: kun hvis caller ber om håndhevelse OG vi har
    //    en identitet å telle på. Telles innenfor samme låste tx, så
    //    racen "to checkouts samtidig for samme e-post" kan ikke begge
    //    passere.
    if (
      audit?.enforceMaxUsesPerCustomer
      && locked.maxUsesPerCustomer != null
      && locked.maxUsesPerCustomer > 0
    ) {
      const idents: ReturnType<typeof sql>[] = [];
      if (audit.customerId) idents.push(sql`customer_id = ${audit.customerId}`);
      if (audit.customerEmailNorm) idents.push(sql`customer_email_norm = ${audit.customerEmailNorm}`);
      if (audit.customerPhoneNorm) idents.push(sql`customer_phone_norm = ${audit.customerPhoneNorm}`);
      if (idents.length > 0) {
        const orExpr = idents.reduce((acc, cur, i) => (i === 0 ? cur : sql`${acc} OR ${cur}`));
        const cnt = await tx.execute<{ c: number }>(sql`
          SELECT COUNT(*)::int AS c FROM discount_code_uses
          WHERE discount_code_id = ${id} AND status = 'active' AND (${orExpr})
        `);
        const c = Number(((cnt as { rows?: Array<{ c: number }> }).rows?.[0]
          ?? (Array.isArray(cnt) ? (cnt as Array<{ c: number }>)[0] : { c: 0 })).c ?? 0);
        if (c >= locked.maxUsesPerCustomer) {
          throw new DiscountPerCustomerLimitError();
        }
      }
    }

    // 4) Inkrement + audit i samme tx, mens låsen holdes.
    const [updated] = await tx
      .update(discountCodes)
      .set({ usesCount: sql`${discountCodes.usesCount} + 1`, updatedAt: new Date() })
      .where(eq(discountCodes.id, id))
      .returning();

    if (updated && audit?.orderId) {
      await tx.insert(discountCodeUses).values({
        discountCodeId: id,
        orderId: audit.orderId,
        customerId: audit.customerId ?? null,
        customerEmailNorm: audit.customerEmailNorm ?? null,
        customerPhoneNorm: audit.customerPhoneNorm ?? null,
        frontId: audit.frontId ?? null,
        amountOre: audit.amountOre,
        status: "active",
      });
    }
    return updated;
  };

  // Hvis vi allerede er i en tx, kjør direkte. Ellers åpner vi en så
  // FOR UPDATE-låsen faktisk har en tx å holde.
  if ((executor as typeof db).transaction) {
    return (executor as typeof db).transaction(run);
  }
  return run(executor);
}

// Task #1963 — Tell aktive (ikke-refunderte) innløsninger pr. kunde for
// en gitt kode. Brukes i checkout-pipelinen til å håndheve
// `maxUsesPerCustomer`. Matcher på customerId hvis vi har én, ellers
// faller vi tilbake til normalisert e-post / telefon slik at
// gjeste-kjøp uten kobling til en customer-rad også teller.
export async function countActiveDiscountCodeUsesForCustomer(
  discountCodeId: string,
  identity: { customerId?: string | null; emailNorm?: string | null; phoneNorm?: string | null },
  executor: DbOrTx = db,
): Promise<number> {
  const idents: ReturnType<typeof sql>[] = [];
  if (identity.customerId) idents.push(sql`${discountCodeUses.customerId} = ${identity.customerId}`);
  if (identity.emailNorm) idents.push(sql`${discountCodeUses.customerEmailNorm} = ${identity.emailNorm}`);
  if (identity.phoneNorm) idents.push(sql`${discountCodeUses.customerPhoneNorm} = ${identity.phoneNorm}`);
  if (idents.length === 0) return 0;
  const orExpr = idents.reduce((acc, cur, i) => (i === 0 ? cur : sql`${acc} OR ${cur}`));
  const [row] = await executor
    .select({ c: sql<number>`count(*)::int` })
    .from(discountCodeUses)
    .where(sql`${discountCodeUses.discountCodeId} = ${discountCodeId}
      AND ${discountCodeUses.status} = 'active'
      AND (${orExpr})`);
  return Number(row?.c ?? 0);
}

// Task #1963 — Marker innløsninger på en ordre som refundert/kansellert
// og dekrementer `usesCount` på koden tilsvarende. Idempotent: kjører
// kun for rader som fortsatt har status='active'. Returnerer antall
// rader som ble flyttet ut av aktiv-status. Brukes fra
// `updateOrderStatus` når ordren går til en refund/cancel-status, slik
// at koden frigjøres for ny bruk innenfor `maxUses`/`maxUsesPerCustomer`.
export async function refundDiscountCodeUsesForOrder(
  orderId: string,
  newStatus: "refunded" | "cancelled" = "refunded",
  executor: DbOrTx = db,
): Promise<number> {
  // Task #1963 — Single-statement, atomisk og idempotent. CTE-en flipper
  // status (med RETURNING) i ett UPDATE og brukes som driver for grupp-
  // dekrementeringen av telleren. Idempotent: kjører kun for rader som
  // fortsatt har status='active', så en retry finner null rader og
  // dekrementerer ingen ting. Concurrency-trygg: status-flippen er én
  // SQL og kan ikke overlappe — den andre samtidige kallen ser tom
  // RETURNING og dekrementerer 0.
  const result = await executor.execute<{ refunded: number }>(sql`
    WITH refunded AS (
      UPDATE discount_code_uses
      SET status = ${newStatus}, refunded_at = NOW()
      WHERE order_id = ${orderId} AND status = 'active'
      RETURNING discount_code_id
    ),
    counts AS (
      SELECT discount_code_id, COUNT(*)::int AS n
      FROM refunded
      GROUP BY discount_code_id
    ),
    decremented AS (
      UPDATE discount_codes dc
      SET uses_count = GREATEST(dc.uses_count - c.n, 0),
          updated_at = NOW()
      FROM counts c
      WHERE dc.id = c.discount_code_id
      RETURNING dc.id
    )
    SELECT (SELECT COUNT(*)::int FROM refunded) AS refunded
  `);
  const row = (result as { rows?: Array<{ refunded: number }> }).rows?.[0]
    ?? (Array.isArray(result) ? (result as Array<{ refunded: number }>)[0] : null);
  return Number(row?.refunded ?? 0);
}

// Task #1963 — Admin-oppslag for revisjon. Returnerer alle innløsninger
// av en gitt kode, sortert nyeste først.
export async function listDiscountCodeUses(discountCodeId: string): Promise<DiscountCodeUse[]> {
  return db
    .select()
    .from(discountCodeUses)
    .where(eq(discountCodeUses.discountCodeId, discountCodeId))
    .orderBy(desc(discountCodeUses.createdAt));
}

// Idempotent ALTER for nye discount_codes-kolonner (front_id, scope,
// scope_ids) slik at deployede miljøer som ikke har kjørt
// `npm run db:push` ennå ikke krasjer på SELECT/INSERT mot tabellen.
// Følger mønsteret fra `ensureLoyaltyProgramColumns`.
export async function ensureDiscountCodeColumns(): Promise<void> {
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS front_id VARCHAR`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'all'`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS scope_ids TEXT[] DEFAULT '{}'::text[]`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS discount_codes_front_idx ON discount_codes(front_id)`);
  // Task #813 — snapshot av anvendt rabattkode på ordren. Idempotent ALTER
  // så deployede miljøer som ikke har kjørt `npm run db:push` ennå ikke
  // krasjer på INSERT/SELECT mot orders.
  await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_code TEXT`);
  await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_amount INTEGER DEFAULT 0`);
  await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS free_shipping BOOLEAN DEFAULT false`);

  // Task #1963 — Unique-indeks (code, frontId) slik at samme kode kan
  // gjenbrukes på tvers av fronter, men ikke kollidere innenfor samme
  // front. NULL-fronter (globale koder) kollapses til en sentinel-verdi
  // via COALESCE så de fortsatt er unike som "global". Den eksisterende
  // UNIQUE-constrainten på `code` alene fjernes idempotent først.
  await db.execute(sql`ALTER TABLE discount_codes DROP CONSTRAINT IF EXISTS discount_codes_code_key`);
  await db.execute(sql`ALTER TABLE discount_codes DROP CONSTRAINT IF EXISTS discount_codes_code_unique`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS discount_codes_code_front_uidx
    ON discount_codes (code, COALESCE(front_id, '__global__'))`);

  // Task #1965 — Promotion-paraply (R-3) idempotente kolonner. db:push
  // legger dem i alle vanlige miljøer, men test-DB-en kjører ikke push
  // før denne funksjonen, og auto-promo-koder treffes uansett av
  // `apply`-endepunktet — så vi bærer dem her sammen med R-4.
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS trigger_kind TEXT NOT NULL DEFAULT 'code'`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS applies_to TEXT NOT NULL DEFAULT 'all'`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 0`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS stack_with TEXT[] DEFAULT '{}'::text[]`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS audience_rules JSONB`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS discount_codes_trigger_idx ON discount_codes(trigger_kind, is_active)`);

  // Task #1966 — Avanserte typer (R-4) + batch-spor.
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS tiers JSONB`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS buy_quantity INTEGER`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS get_quantity INTEGER`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS get_product_ids TEXT[] DEFAULT '{}'::text[]`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS bundle_product_ids TEXT[] DEFAULT '{}'::text[]`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS bundle_total_ore INTEGER`);
  await db.execute(sql`ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS batch_id VARCHAR`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS discount_codes_batch_idx ON discount_codes(batch_id)`);

  // Task #1963 — discount_code_uses-tabell. Idempotent CREATE så vi ikke
  // er avhengige av at `db:push` har kjørt før første ordre med
  // rabatt-kode lander.
  await db.execute(sql`CREATE TABLE IF NOT EXISTS discount_code_uses (
    id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
    discount_code_id VARCHAR NOT NULL REFERENCES discount_codes(id) ON DELETE CASCADE,
    order_id VARCHAR NOT NULL,
    customer_id VARCHAR,
    customer_email_norm TEXT,
    customer_phone_norm TEXT,
    front_id VARCHAR,
    amount_ore INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    refunded_at TIMESTAMP
  )`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS discount_code_uses_code_order_uidx
    ON discount_code_uses (discount_code_id, order_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS discount_code_uses_code_status_idx
    ON discount_code_uses (discount_code_id, status)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS discount_code_uses_customer_idx
    ON discount_code_uses (customer_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS discount_code_uses_email_idx
    ON discount_code_uses (customer_email_norm)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS discount_code_uses_phone_idx
    ON discount_code_uses (customer_phone_norm)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS discount_code_uses_order_idx
    ON discount_code_uses (order_id)`);

  // Task #1963 — Backfill historiske innløsninger fra `orders.discount_code`.
  // Idempotent (ON CONFLICT DO NOTHING + WHERE NOT EXISTS) så den kan
  // kjøres flere ganger ved oppstart uten å dobbel-skrive. Dekker BÅDE
  // audit-historikk OG `maxUsesPerCustomer`-håndhevelse for ordrer som
  // ble lagt før denne tabellen fantes.
  //
  // - Kobler ordre→kode på UPPER(code) (samme normalisering som apply-
  //   endepunktet bruker), og respekterer front-scope (`dc.front_id`
  //   må enten være NULL eller matche ordrens front_id) for å treffe
  //   riktig kode når samme strengen finnes på flere fronter.
  // - Refund/cancel-statuser markeres som 'refunded' så den ikke
  //   dekrementerer en teller som aldri ble inkrementert. Dette er
  //   safe: backfill-raden eksisterer KUN som historisk audit, og
  //   teller ikke mot maxUses (det gjør allerede `usesCount`-kolonnen
  //   som ble vedlikeholdt av `incrementDiscountCodeUsesAtomic` over tid).
  // Task #1963 — Backfill velger PRESIST én target-`discount_code_id`
  // pr. ordre via LATERAL + ORDER BY: eksakt front-match prefereres
  // (front_id = o.front_id sortert som 0), global (front_id IS NULL)
  // som fallback (sortert som 1). Tidligere JOIN-versjon kunne matche
  // BÅDE en global og en front-spesifikk kode med samme streng → to
  // audit-rader pr. ordre og overrapportert per-customer-tall.
  await db.execute(sql`
    INSERT INTO discount_code_uses
      (discount_code_id, order_id, customer_id, customer_email_norm,
       customer_phone_norm, front_id, amount_ore, status, created_at)
    SELECT
      dc.id,
      o.id,
      o.customer_id,
      LOWER(TRIM(c.email)),
      regexp_replace(COALESCE(c.phone, ''), '\D', '', 'g'),
      o.front_id,
      COALESCE(o.discount_amount, 0),
      CASE WHEN o.status IN ('refunded','cancelled','failed','woo_failed','woo_failed_permanent','fraud_held')
           THEN 'refunded' ELSE 'active' END,
      o.created_at
    FROM orders o
    LEFT JOIN customers c ON c.id = o.customer_id
    CROSS JOIN LATERAL (
      SELECT id
      FROM discount_codes d
      WHERE UPPER(d.code) = UPPER(o.discount_code)
        AND (d.front_id IS NULL OR d.front_id = o.front_id)
      ORDER BY (CASE WHEN d.front_id = o.front_id THEN 0 ELSE 1 END), d.created_at
      LIMIT 1
    ) AS dc
    WHERE o.discount_code IS NOT NULL
      AND o.discount_code <> ''
      AND NOT EXISTS (
        SELECT 1 FROM discount_code_uses u
        WHERE u.discount_code_id = dc.id AND u.order_id = o.id
      )
    ON CONFLICT (discount_code_id, order_id) DO NOTHING
  `);
}

// Task #1966 — Batch-opprettelse av rabatt-koder.
//
// Brukes av POST /api/admin/discount-codes/batch. Forskjellen fra
// flere enkeltvise createDiscountCode-kall: vi kjører alt i én
// transaksjon og deler en `batchId` mellom radene slik at admin kan
// liste/slette/disable hele settet senere. Kollisjoner (kode finnes
// allerede på samme front) returneres til caller.
export interface BatchCreateInput {
  template: Omit<InsertDiscountCode, "code">;
  codes: string[];
  batchId: string;
}
export interface BatchCreateResult {
  created: DiscountCode[];
  collisions: string[];
}
export async function createDiscountCodesBatch(
  input: BatchCreateInput,
): Promise<BatchCreateResult> {
  const { template, codes, batchId } = input;
  const targetFront = template.frontId ?? null;
  const collisions: string[] = [];
  const created: DiscountCode[] = [];
  await db.transaction(async (tx) => {
    for (const code of codes) {
      const existing = await tx
        .select({ id: discountCodes.id })
        .from(discountCodes)
        .where(and(
          eq(discountCodes.code, code),
          targetFront
            ? eq(discountCodes.frontId, targetFront)
            : sql`${discountCodes.frontId} IS NULL`,
        ))
        .limit(1);
      if (existing.length > 0) {
        collisions.push(code);
        continue;
      }
      const [row] = await tx
        .insert(discountCodes)
        .values({ ...template, code, batchId } as InsertDiscountCode)
        .returning();
      created.push(row);
    }
  });
  return { created, collisions };
}

// =====================================================================
// Task #395 — communication_logs utvidelse for E-post-utboks.
// ensureCommunicationLogColumns kjøres ved oppstart (server/routes.ts) og
// legger til retry-felter + komposit-indeks idempotent. Holdes her så
// schema-utvidelser bor sammen med øvrige communication-log-funksjoner.
// =====================================================================
export async function ensureCommunicationLogColumns(): Promise<void> {
  await db.execute(sql`ALTER TABLE communication_logs ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0`);
  await db.execute(sql`ALTER TABLE communication_logs ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMP`);
  await db.execute(sql`ALTER TABLE communication_logs ADD COLUMN IF NOT EXISTS sent_at TIMESTAMP`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS communication_logs_outbox_idx ON communication_logs(channel, status, created_at)`);
}

// Task #395 — Utboks-statistikk for KPI-rad. `windowMs` definerer
// glidende vindu (default 24t). Snitt-leveringstid er sent_at − created_at
// for sendte e-poster i vinduet.
export interface OutboxStats {
  windowMs: number;
  queued: number;
  sent: number;
  bouncing: number;
  failed: number;
  totalInWindow: number;
  bounceRate: number;
  avgDeliveryMs: number | null;
}

export async function getEmailOutboxStats(windowMs: number): Promise<OutboxStats> {
  const since = new Date(Date.now() - windowMs);
  const result = await db.execute<{
    queued: number;
    sent: number;
    bouncing: number;
    failed: number;
    total_in_window: number;
    avg_delivery_ms: number | null;
  }>(sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'queued')::int        AS queued,
      COUNT(*) FILTER (WHERE status = 'sent' AND created_at >= ${since})::int     AS sent,
      COUNT(*) FILTER (WHERE status = 'bouncing' AND created_at >= ${since})::int AS bouncing,
      COUNT(*) FILTER (WHERE status = 'failed' AND created_at >= ${since})::int   AS failed,
      COUNT(*) FILTER (WHERE created_at >= ${since})::int                         AS total_in_window,
      AVG(EXTRACT(EPOCH FROM (sent_at - created_at)) * 1000)
        FILTER (WHERE status = 'sent' AND sent_at IS NOT NULL AND created_at >= ${since})
        AS avg_delivery_ms
    FROM communication_logs
    WHERE channel = 'email'
  `);
  const row = (result as { rows?: Array<Record<string, unknown>> }).rows?.[0] ?? (Array.isArray(result) ? result[0] : null);
  const r = (row ?? {}) as {
    queued?: number; sent?: number; bouncing?: number; failed?: number;
    total_in_window?: number; avg_delivery_ms?: number | null;
  };
  const sent = Number(r.sent ?? 0);
  const bouncing = Number(r.bouncing ?? 0);
  const failed = Number(r.failed ?? 0);
  const totalInWindow = Number(r.total_in_window ?? 0);
  const eligibleForBounce = sent + bouncing + failed;
  const bounceRate = eligibleForBounce > 0
    ? Math.round((bouncing / eligibleForBounce) * 10000) / 100
    : 0;
  return {
    windowMs,
    queued: Number(r.queued ?? 0),
    sent,
    bouncing,
    failed,
    totalInWindow,
    bounceRate,
    avgDeliveryMs: r.avg_delivery_ms != null ? Math.round(Number(r.avg_delivery_ms)) : null,
  };
}

// Antall e-post-rader med status `failed` siste 24t — driver sidebar-badge.
export async function getEmailOutboxFailedLast24h(): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const result = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(communicationLogs)
    .where(and(
      eq(communicationLogs.channel, "email"),
      eq(communicationLogs.status, "failed"),
      gte(communicationLogs.createdAt, since),
    ));
  return Number(result[0]?.c ?? 0);
}

// Hent rader for bulk-retry. `olderThan` (ms) er nedre grense for createdAt
// (eldre enn nå minus olderThan), så driften kan målrette gamle, fastlåste
// e-poster uten å treffe nylige feil som retries automatisk.
export async function findRetryableLogs(opts: {
  status: string;
  olderThanMs?: number;
  channel?: string;
  limit?: number;
}): Promise<CommunicationLog[]> {
  const cutoff = opts.olderThanMs ? new Date(Date.now() - opts.olderThanMs) : null;
  const conditions = [eq(communicationLogs.status, opts.status)];
  if (opts.channel) conditions.push(eq(communicationLogs.channel, opts.channel));
  if (cutoff) conditions.push(lte(communicationLogs.createdAt, cutoff));
  return db
    .select()
    .from(communicationLogs)
    .where(and(...conditions))
    .orderBy(desc(communicationLogs.createdAt))
    .limit(opts.limit ?? 100);
}

// Task #1146 — Manuell re-trigger for rader som flush-jobben har gitt opp
// (status='failed' AND retryCount >= MAX_ATTEMPTS). Resetter retryCount til 0,
// nullstiller nextRetryAt/errorMessage og setter status='queued' så neste
// kjøring av outbox-flush-jobben plukker raden opp som ny. Brukes via
// "Prøv igjen"-knappen i Markedsføring → Utboks for "Gitt opp"-rader.
export async function requeueFinalFailedCommunicationLog(id: string): Promise<CommunicationLog | undefined> {
  const [row] = await db
    .update(communicationLogs)
    .set({
      status: "queued",
      retryCount: 0,
      nextRetryAt: null,
      errorMessage: null,
    })
    .where(eq(communicationLogs.id, id))
    .returning();
  return row;
}

// Task #1150 — Bulk-variant av requeueFinalFailedCommunicationLog. Henter
// alle rader som matcher "permanent feilet"-kriteriene (status='failed' OG
// retryCount >= MAX_ATTEMPTS) og resetter dem i én DB-runde. Brukes av
// "Prøv igjen alle"-knappen i Markedsføring → Utboks når Resend har vært
// nede og det har samlet seg mange "gitt opp"-rader. `limit` er en
// sikkerhetsbrems så vi ikke ved et uhell re-trigger tusenvis av rader.
export async function requeueAllFinalFailedCommunicationLogs(opts: {
  channel?: string;
  type?: string;
  limit?: number;
}): Promise<{ updated: number }> {
  const limit = Math.max(1, Math.min(opts.limit ?? 200, 1000));
  const conditions = [
    eq(communicationLogs.status, "failed"),
    sql`${communicationLogs.retryCount} >= 3`,
  ];
  if (opts.channel) conditions.push(eq(communicationLogs.channel, opts.channel));
  if (opts.type) conditions.push(eq(communicationLogs.type, opts.type));
  // Hent id-er først (med limit), oppdater så bare disse — Drizzle/Postgres
  // støtter ikke LIMIT direkte i UPDATE.
  const targets = await db
    .select({ id: communicationLogs.id })
    .from(communicationLogs)
    .where(and(...conditions))
    .orderBy(desc(communicationLogs.createdAt))
    .limit(limit);
  if (targets.length === 0) return { updated: 0 };
  const ids = targets.map((r) => r.id);
  const updated = await db
    .update(communicationLogs)
    .set({
      status: "queued",
      retryCount: 0,
      nextRetryAt: null,
      errorMessage: null,
    })
    .where(sql`${communicationLogs.id} = ANY(${ids})`)
    .returning({ id: communicationLogs.id });
  return { updated: updated.length };
}

// Marker en utboks-rad som "sender på nytt" (retry-count++ og status=queued).
// Returnerer den oppdaterte raden så caller kan bruke samme payload videre.
export async function markCommunicationLogRetrying(id: string): Promise<CommunicationLog | undefined> {
  const [row] = await db
    .update(communicationLogs)
    .set({
      status: "queued",
      retryCount: sql`${communicationLogs.retryCount} + 1`,
      nextRetryAt: null,
      errorMessage: null,
    })
    .where(eq(communicationLogs.id, id))
    .returning();
  return row;
}

// Sett endelig status etter retry-forsøk. `messageId` lagres i metadata så
// webhook-mottak kan koble bounce/delivered-events tilbake til denne raden.
export async function markCommunicationLogResult(id: string, args: {
  status: "sent" | "failed";
  messageId?: string | null;
  errorMessage?: string | null;
}): Promise<void> {
  const existing = await getCommunicationLogById(id);
  const meta = (existing?.metadata as Record<string, unknown> | null) ?? {};
  const nextMeta: Record<string, unknown> = { ...meta };
  if (args.messageId) nextMeta.messageId = args.messageId;
  await db
    .update(communicationLogs)
    .set({
      status: args.status,
      sentAt: args.status === "sent" ? new Date() : existing?.sentAt ?? null,
      errorMessage: args.errorMessage ?? null,
      metadata: nextMeta,
    })
    .where(eq(communicationLogs.id, id));
}

// Webhook-håndtering: oppdater status basert på Resend-event for en gitt
// messageId. Returnerer raden hvis funnet — kalleren kan logge eller
// trigge fraud-signal.
export async function applyWebhookEventToCommunicationLog(args: {
  messageId: string;
  type: "delivered" | "bounced" | "complained" | "delivery_delayed";
  occurredAt?: Date;
}): Promise<CommunicationLog | null> {
  const [row] = await db
    .select()
    .from(communicationLogs)
    .where(sql`${communicationLogs.metadata} ->> 'messageId' = ${args.messageId}`)
    .limit(1);
  if (!row) return null;
  const updates: Partial<typeof communicationLogs.$inferInsert> = {};
  if (args.type === "delivered") {
    updates.status = "sent";
    updates.sentAt = args.occurredAt ?? new Date();
    updates.errorMessage = null;
  } else if (args.type === "bounced") {
    updates.status = "bouncing";
    updates.errorMessage = "Resend reported a hard bounce";
  } else if (args.type === "delivery_delayed") {
    updates.status = "queued";
    updates.nextRetryAt = new Date(Date.now() + 5 * 60 * 1000);
    updates.errorMessage = "Delivery delayed by Resend — venter på retry";
  } else if (args.type === "complained") {
    updates.status = "bouncing";
    updates.errorMessage = "Mottaker markerte som spam";
  }
  if (Object.keys(updates).length === 0) return row;
  const [updated] = await db
    .update(communicationLogs)
    .set(updates)
    .where(eq(communicationLogs.id, row.id))
    .returning();
  return updated ?? row;
}

// =====================================================================
// Task #448 — email_events / sms_log helpers.
// =====================================================================

export async function recordEmailEvent(args: {
  messageId: string;
  eventType: string;
  occurredAt: Date;
  url?: string | null;
  userAgent?: string | null;
  ipAddress?: string | null;
  rawPayload?: unknown;
}): Promise<EmailEvent | null> {
  // Slå opp email_outbox-rad for å speile kind + outbox_id på event-raden,
  // så aggregering per flow kan kjøre uten join.
  const [outboxRow] = await db
    .select({ id: emailOutbox.id, kind: emailOutbox.kind })
    .from(emailOutbox)
    .where(eq(emailOutbox.messageId, args.messageId))
    .limit(1);

  try {
    const [created] = await db
      .insert(emailEvents)
      .values({
        outboxId: outboxRow?.id ?? null,
        messageId: args.messageId,
        kind: outboxRow?.kind ?? null,
        eventType: args.eventType,
        occurredAt: args.occurredAt,
        url: args.url ?? null,
        userAgent: args.userAgent ?? null,
        ipAddress: args.ipAddress ?? null,
        rawPayload: (args.rawPayload as Record<string, unknown> | null) ?? null,
      })
      .returning();
    return created ?? null;
  } catch (err) {
    // unique-konflikt på (messageId, eventType, occurredAt) → idempotent.
    const errStr = String(err);
    if (errStr.includes("email_events_dedup_uq") || errStr.includes("duplicate key")) {
      return null;
    }
    throw err;
  }
}

export interface EmailEngagementStats {
  kind: string;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  openRate: number;
  clickRate: number;
}

export async function getEmailEngagementStatsByKind(
  windowMs: number = 30 * 24 * 60 * 60 * 1000,
): Promise<EmailEngagementStats[]> {
  const since = new Date(Date.now() - windowMs);
  // Antall sendte per kind hentes fra email_outbox (status='sent').
  const sentRows = await db
    .select({
      kind: emailOutbox.kind,
      sent: count(emailOutbox.id),
    })
    .from(emailOutbox)
    .where(and(eq(emailOutbox.status, "sent"), gte(emailOutbox.sentAt, since)))
    .groupBy(emailOutbox.kind);

  // Engagement-tellinger per kind: distinct messageId per eventType for å
  // unngå dobbeltteller ved flere åpninger/klikk på samme melding.
  const eventRows = await db
    .select({
      kind: emailEvents.kind,
      eventType: emailEvents.eventType,
      uniqMessages: sql<number>`COUNT(DISTINCT ${emailEvents.messageId})`,
    })
    .from(emailEvents)
    .where(gte(emailEvents.occurredAt, since))
    .groupBy(emailEvents.kind, emailEvents.eventType);

  const map = new Map<string, EmailEngagementStats>();
  for (const r of sentRows) {
    const k = r.kind ?? "(ukjent)";
    map.set(k, {
      kind: k,
      sent: Number(r.sent ?? 0),
      delivered: 0,
      opened: 0,
      clicked: 0,
      bounced: 0,
      complained: 0,
      openRate: 0,
      clickRate: 0,
    });
  }
  for (const r of eventRows) {
    const k = r.kind ?? "(ukjent)";
    if (!map.has(k)) {
      map.set(k, {
        kind: k,
        sent: 0,
        delivered: 0,
        opened: 0,
        clicked: 0,
        bounced: 0,
        complained: 0,
        openRate: 0,
        clickRate: 0,
      });
    }
    const stat = map.get(k)!;
    const v = Number(r.uniqMessages ?? 0);
    if (r.eventType === "delivered") stat.delivered = v;
    else if (r.eventType === "opened") stat.opened = v;
    else if (r.eventType === "clicked") stat.clicked = v;
    else if (r.eventType === "bounced") stat.bounced = v;
    else if (r.eventType === "complained") stat.complained = v;
  }
  for (const stat of map.values()) {
    const denom = stat.delivered > 0 ? stat.delivered : stat.sent;
    stat.openRate = denom > 0 ? Math.round((stat.opened / denom) * 1000) / 10 : 0;
    stat.clickRate = denom > 0 ? Math.round((stat.clicked / denom) * 1000) / 10 : 0;
  }
  return Array.from(map.values()).sort((a, b) => b.sent - a.sent);
}

export async function getEmailEventsForOutbox(
  outboxId: string,
): Promise<EmailEvent[]> {
  return db
    .select()
    .from(emailEvents)
    .where(eq(emailEvents.outboxId, outboxId))
    .orderBy(emailEvents.occurredAt);
}

// SMS-log: skrives ved første utsending, oppdateres av Twilio StatusCallback.

export async function upsertSmsLogOnSend(args: {
  providerSid: string;
  fromNumber: string | null;
  toNumber: string;
  type: string;
  body: string;
  initialStatus?: string;
  segmentCount?: number | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
}): Promise<SmsLog> {
  const now = new Date();
  const [row] = await db
    .insert(smsLog)
    .values({
      providerSid: args.providerSid,
      fromNumber: args.fromNumber,
      toNumber: args.toNumber,
      type: args.type,
      body: args.body,
      dlrStatus: args.initialStatus ?? "queued",
      segmentCount: args.segmentCount ?? null,
      relatedEntityType: args.relatedEntityType ?? null,
      relatedEntityId: args.relatedEntityId ?? null,
      sentAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: smsLog.providerSid,
      set: {
        toNumber: args.toNumber,
        body: args.body,
        sentAt: now,
        updatedAt: now,
      },
    })
    .returning();
  return row;
}

export async function applyTwilioDlr(args: {
  providerSid: string;
  status: string;
  errorCode?: string | null;
  errorMessage?: string | null;
  priceAmount?: number | null;
  priceCurrency?: string | null;
}): Promise<SmsLog | null> {
  const now = new Date();
  const updates: Partial<typeof smsLog.$inferInsert> = {
    dlrStatus: args.status,
    updatedAt: now,
  };
  if (args.errorCode !== undefined) updates.errorCode = args.errorCode;
  if (args.errorMessage !== undefined) updates.failedReason = args.errorMessage;
  if (args.priceAmount !== undefined && args.priceAmount !== null) updates.priceAmount = args.priceAmount;
  if (args.priceCurrency !== undefined && args.priceCurrency !== null) updates.priceCurrency = args.priceCurrency;
  if (args.status === "delivered") updates.deliveredAt = now;
  if (args.status === "failed" || args.status === "undelivered") updates.failedAt = now;

  const [updated] = await db
    .update(smsLog)
    .set(updates)
    .where(eq(smsLog.providerSid, args.providerSid))
    .returning();

  // Speil status til communication_logs så Markedsføring → SMS-flows viser
  // samme tall som DLR-tabellen.
  if (updated) {
    const newStatus =
      args.status === "delivered" ? "sent" :
      args.status === "failed" || args.status === "undelivered" ? "failed" :
      args.status === "queued" || args.status === "accepted" ? "queued" :
      "sent";
    const [logRow] = await db
      .select()
      .from(communicationLogs)
      .where(and(
        eq(communicationLogs.channel, "sms"),
        eq(communicationLogs.recipientAddress, updated.toNumber),
        sql`${communicationLogs.metadata} ->> 'providerSid' = ${args.providerSid}`,
      ))
      .limit(1);
    if (logRow) {
      await db
        .update(communicationLogs)
        .set({
          status: newStatus,
          errorMessage: args.errorMessage ?? logRow.errorMessage,
        })
        .where(eq(communicationLogs.id, logRow.id));
    }
  }

  return updated ?? null;
}

// Task #634 — sms_suppressions helpers. Single source of truth for opted-out
// MSISDNs. Brukes av sms-dispatcher (skip før Twilio-kall) og av Twilio-DLR-
// webhook (legg til ved STOP / ErrorCode 21610).

export async function isSmsSuppressed(phone: string): Promise<boolean> {
  if (!phone) return false;
  const [row] = await db
    .select({ phone: smsSuppressions.phone })
    .from(smsSuppressions)
    .where(eq(smsSuppressions.phone, phone))
    .limit(1);
  return !!row;
}

export async function addSmsSuppression(args: {
  phone: string;
  reason: string;
  source?: string;
  providerSid?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<SmsSuppression> {
  const now = new Date();
  // Task #2335 — sjekk om nummeret allerede er supprimert FØR upsert,
  // slik at vi bare fyrer realtime-delta til CDP-destinasjonene én gang
  // (ikke på hver gjentatte STOP/21610-event).
  const wasSuppressed = await isSmsSuppressed(args.phone);
  const [row] = await db
    .insert(smsSuppressions)
    .values({
      phone: args.phone,
      reason: args.reason,
      source: args.source ?? "twilio_dlr",
      providerSid: args.providerSid ?? null,
      metadata: (args.metadata ?? {}) as Record<string, unknown>,
    })
    .onConflictDoUpdate({
      target: smsSuppressions.phone,
      set: {
        reason: args.reason,
        source: args.source ?? "twilio_dlr",
        providerSid: args.providerSid ?? null,
        updatedAt: now,
      },
    })
    .returning();

  if (!wasSuppressed) {
    // Fire-and-forget — destinasjons-push skal ikke blokkere DLR-handler.
    // Lazy import unngår sirkulær avhengighet (storage ↔ services/cdp).
    void (async () => {
      try {
        const reverseEtl = await import("../services/cdp/reverse-etl");
        const profileIds = await reverseEtl.findProfileIdsByPhone(args.phone);
        for (const pid of profileIds) {
          await reverseEtl.runRealtimeForProfileRemoval(pid, `sms_suppression:${args.source ?? "twilio_dlr"}`);
        }
      } catch (err) {
        // logger via dynamic import for å unngå topp-nivå koblinger
        try {
          const { logger } = await import("../logger");
          logger.warn("Storage", "realtime sms suppression dispatch failed", { error: String(err) });
        } catch {}
      }
    })();
  }

  return row;
}

export async function removeSmsSuppression(phone: string): Promise<boolean> {
  const result = await db
    .delete(smsSuppressions)
    .where(eq(smsSuppressions.phone, phone))
    .returning({ phone: smsSuppressions.phone });
  return result.length > 0;
}

export interface SmsDlrStats {
  fromNumber: string;
  total: number;
  delivered: number;
  failed: number;
  queued: number;
  deliveryRate: number;
}

export async function getSmsDlrStatsByNumber(
  windowMs: number = 30 * 24 * 60 * 60 * 1000,
): Promise<SmsDlrStats[]> {
  const since = new Date(Date.now() - windowMs);
  const rows = await db
    .select({
      fromNumber: smsLog.fromNumber,
      dlrStatus: smsLog.dlrStatus,
      cnt: count(smsLog.id),
    })
    .from(smsLog)
    .where(gte(smsLog.createdAt, since))
    .groupBy(smsLog.fromNumber, smsLog.dlrStatus);

  const map = new Map<string, SmsDlrStats>();
  for (const r of rows) {
    const k = r.fromNumber ?? "(ukjent)";
    if (!map.has(k)) {
      map.set(k, { fromNumber: k, total: 0, delivered: 0, failed: 0, queued: 0, deliveryRate: 0 });
    }
    const s = map.get(k)!;
    const c = Number(r.cnt ?? 0);
    s.total += c;
    if (r.dlrStatus === "delivered") s.delivered += c;
    else if (r.dlrStatus === "failed" || r.dlrStatus === "undelivered") s.failed += c;
    else if (r.dlrStatus === "queued" || r.dlrStatus === "sending" || r.dlrStatus === "accepted") s.queued += c;
  }
  for (const s of map.values()) {
    s.deliveryRate = s.total > 0 ? Math.round((s.delivered / s.total) * 1000) / 10 : 0;
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total);
}

export interface SmsDlrFlowStats {
  type: string;
  total: number;
  delivered: number;
  failed: number;
  queued: number;
  deliveryRate: number;
}

export async function getSmsDlrStatsByFlow(
  windowMs: number = 30 * 24 * 60 * 60 * 1000,
): Promise<SmsDlrFlowStats[]> {
  const since = new Date(Date.now() - windowMs);
  const rows = await db
    .select({
      type: smsLog.type,
      dlrStatus: smsLog.dlrStatus,
      cnt: count(smsLog.id),
    })
    .from(smsLog)
    .where(gte(smsLog.createdAt, since))
    .groupBy(smsLog.type, smsLog.dlrStatus);

  const map = new Map<string, SmsDlrFlowStats>();
  for (const r of rows) {
    const k = r.type ?? "(ukjent)";
    if (!map.has(k)) {
      map.set(k, { type: k, total: 0, delivered: 0, failed: 0, queued: 0, deliveryRate: 0 });
    }
    const s = map.get(k)!;
    const c = Number(r.cnt ?? 0);
    s.total += c;
    if (r.dlrStatus === "delivered") s.delivered += c;
    else if (r.dlrStatus === "failed" || r.dlrStatus === "undelivered") s.failed += c;
    else if (r.dlrStatus === "queued" || r.dlrStatus === "sending" || r.dlrStatus === "accepted") s.queued += c;
  }
  for (const s of map.values()) {
    s.deliveryRate = s.total > 0 ? Math.round((s.delivered / s.total) * 1000) / 10 : 0;
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total);
}

// =====================================================================
// Task #468 — Engasjement og DLR per artikkel/kampanje (per entity).
// Bruker `communication_logs.related_entity_type` + `related_entity_id`
// koblet til engagement-events via `metadata->>'providerMessageId'`
// (e-post) og `metadata->>'providerSid'` (SMS). Driver "Per relatert
// objekt"-tabellen i Markedsføring → Utboks og toppliste-kortene.
// =====================================================================

export interface EmailEngagementByEntityRow {
  entityType: string;
  entityId: string;
  type: string;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  openRate: number;
  clickRate: number;
}

export async function getEmailEngagementByEntity(
  windowMs: number = 30 * 24 * 60 * 60 * 1000,
  opts: { entityType?: string; limit?: number } = {},
): Promise<EmailEngagementByEntityRow[]> {
  const since = new Date(Date.now() - windowMs);
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 500));
  const entityFilter = opts.entityType
    ? sql`AND cl.related_entity_type = ${opts.entityType}`
    : sql``;
  const result = await db.execute<{
    entity_type: string;
    entity_id: string;
    type: string;
    sent: number;
    delivered: number;
    opened: number;
    clicked: number;
    bounced: number;
  }>(sql`
    SELECT
      cl.related_entity_type AS entity_type,
      cl.related_entity_id   AS entity_id,
      cl.type                AS type,
      COUNT(DISTINCT cl.id)::int AS sent,
      COUNT(DISTINCT ee.message_id) FILTER (WHERE ee.event_type = 'delivered')::int AS delivered,
      COUNT(DISTINCT ee.message_id) FILTER (WHERE ee.event_type = 'opened')::int    AS opened,
      COUNT(DISTINCT ee.message_id) FILTER (WHERE ee.event_type = 'clicked')::int   AS clicked,
      COUNT(DISTINCT ee.message_id) FILTER (WHERE ee.event_type = 'bounced')::int   AS bounced
    FROM communication_logs cl
    LEFT JOIN email_events ee
      ON ee.message_id = cl.metadata ->> 'providerMessageId'
    WHERE cl.channel = 'email'
      AND cl.related_entity_id IS NOT NULL
      AND cl.created_at >= ${since}
      ${entityFilter}
    GROUP BY cl.related_entity_type, cl.related_entity_id, cl.type
    ORDER BY sent DESC
    LIMIT ${limit}
  `);
  const rows = ((result as { rows?: Array<Record<string, unknown>> }).rows ?? []) as Array<{
    entity_type: string; entity_id: string; type: string;
    sent: number; delivered: number; opened: number; clicked: number; bounced: number;
  }>;
  return rows.map((r) => {
    const sent = Number(r.sent ?? 0);
    const delivered = Number(r.delivered ?? 0);
    const opened = Number(r.opened ?? 0);
    const clicked = Number(r.clicked ?? 0);
    const denom = delivered > 0 ? delivered : sent;
    return {
      entityType: r.entity_type ?? "",
      entityId: r.entity_id ?? "",
      type: r.type ?? "",
      sent,
      delivered,
      opened,
      clicked,
      bounced: Number(r.bounced ?? 0),
      openRate: denom > 0 ? Math.round((opened / denom) * 1000) / 10 : 0,
      clickRate: denom > 0 ? Math.round((clicked / denom) * 1000) / 10 : 0,
    };
  });
}

// Best/dårligst presterende e-poster siste N dager. Krever minimum antall
// sendte for å unngå at en enkelt e-post med 1 åpning tar topplisten.
export async function getEmailEngagementTop(
  windowMs: number = 30 * 24 * 60 * 60 * 1000,
  opts: { order: "best" | "worst"; limit?: number; minSent?: number } = { order: "best" },
): Promise<EmailEngagementByEntityRow[]> {
  const all = await getEmailEngagementByEntity(windowMs, { limit: 500 });
  const min = Math.max(1, opts.minSent ?? 5);
  const eligible = all.filter((r) => r.sent >= min);
  const sorted = [...eligible].sort((a, b) =>
    opts.order === "best" ? b.openRate - a.openRate : a.openRate - b.openRate,
  );
  return sorted.slice(0, Math.max(1, Math.min(opts.limit ?? 10, 50)));
}

export interface SmsDlrByEntityRow {
  entityType: string;
  entityId: string;
  type: string;
  total: number;
  delivered: number;
  failed: number;
  queued: number;
  deliveryRate: number;
}

export async function getSmsDlrByEntity(
  windowMs: number = 30 * 24 * 60 * 60 * 1000,
  opts: { entityType?: string; limit?: number } = {},
): Promise<SmsDlrByEntityRow[]> {
  const since = new Date(Date.now() - windowMs);
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 500));
  const entityFilter = opts.entityType
    ? sql`AND related_entity_type = ${opts.entityType}`
    : sql``;
  const result = await db.execute<{
    entity_type: string;
    entity_id: string;
    type: string;
    total: number;
    delivered: number;
    failed: number;
    queued: number;
  }>(sql`
    SELECT
      related_entity_type AS entity_type,
      related_entity_id   AS entity_id,
      type                AS type,
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE dlr_status = 'delivered')::int AS delivered,
      COUNT(*) FILTER (WHERE dlr_status IN ('failed','undelivered'))::int AS failed,
      COUNT(*) FILTER (WHERE dlr_status IN ('queued','sending','accepted'))::int AS queued
    FROM sms_log
    WHERE related_entity_id IS NOT NULL
      AND created_at >= ${since}
      ${entityFilter}
    GROUP BY related_entity_type, related_entity_id, type
    ORDER BY total DESC
    LIMIT ${limit}
  `);
  const rows = ((result as { rows?: Array<Record<string, unknown>> }).rows ?? []) as Array<{
    entity_type: string; entity_id: string; type: string;
    total: number; delivered: number; failed: number; queued: number;
  }>;
  return rows.map((r) => {
    const total = Number(r.total ?? 0);
    const delivered = Number(r.delivered ?? 0);
    return {
      entityType: r.entity_type ?? "",
      entityId: r.entity_id ?? "",
      type: r.type ?? "",
      total,
      delivered,
      failed: Number(r.failed ?? 0),
      queued: Number(r.queued ?? 0),
      deliveryRate: total > 0 ? Math.round((delivered / total) * 1000) / 10 : 0,
    };
  });
}

export async function getSmsDlrTop(
  windowMs: number = 30 * 24 * 60 * 60 * 1000,
  opts: { order: "best" | "worst"; limit?: number; minSent?: number } = { order: "best" },
): Promise<SmsDlrByEntityRow[]> {
  const all = await getSmsDlrByEntity(windowMs, { limit: 500 });
  const min = Math.max(1, opts.minSent ?? 5);
  const eligible = all.filter((r) => r.total >= min);
  const sorted = [...eligible].sort((a, b) =>
    opts.order === "best" ? b.deliveryRate - a.deliveryRate : a.deliveryRate - b.deliveryRate,
  );
  return sorted.slice(0, Math.max(1, Math.min(opts.limit ?? 10, 50)));
}
