// Lexi skill-katalog. Hver skill har:
//  - id (stabil identifier brukt i invocations + audit)
//  - label / dangerLevel for UI
//  - paramsSchema (zod) for validering
//  - buildPreview(params) → norsk én-setning oppsummering for brukeren
//  - readBeforeState(params) → snapshot FØR utførelse (for audit)
//  - execute(params, ctx) → utfører faktisk endring, returnerer { afterState, result }
//  - navigatePathFor(result) → hvor brukeren skal sendes etter ferdig
//
// Skill-ene kaller eksisterende service-/storage-funksjoner direkte (samme
// auth-grense som admin allerede har). De duplikerer IKKE ekstern-integrasjon
// (Meta/Google/Stripe) — for ad-pause oppdaterer vi kun lokal status og lar
// scheduler-en synce. Dette er bevisst: Lexi skal være rask og trygg, og det
// er enklere å rulle tilbake en lokal flagging enn et publisert kall.
import { z } from "zod";
import { db } from "../../db";
import { eq, and, desc, sql } from "drizzle-orm";
import { storage } from "../../storage";
import {
  orders,
  customers,
  productReviews,
  refunds,
  adCreatives,
  adCampaigns,
  purchaseOrders,
  purchaseOrderLines,
  shipments,
  subscriptions,
} from "@shared/schema";
import { SkillError } from "./skill-executor";
import {
  pauseSubscription as svcPauseSubscription,
  resumeSubscription as svcResumeSubscription,
  type ActionActor,
} from "../subscription-actions";
import { sendSmsRaw } from "../../sms";

export type DangerLevel = "safe" | "low" | "high";

export interface SkillContext {
  userId: string;
  userEmail?: string | null;
  actor?: ActionActor;
  // Multi-front authz: skills må sjekke at ressursens frontId matcher
  // brukerens frontId (eller at brukeren er superadmin).
  userFrontId?: string | null;
  role?: string | null;
}

// Front-scope-vakt: kaster 403 hvis admin-brukeren ikke har tilgang til
// ressursen sin front. Mirrors `userCanAccessFront` i server/auth.ts:
//   - superadmin uten frontId → all tilgang
//   - bruker med samme frontId som ressursen → tilgang
//   - eldre ressurser uten frontId (NULL) → tilgang for alle admin (legacy)
//   - ellers nektet
export function assertFrontAccess(ctx: SkillContext, resourceFrontId: string | null | undefined): void {
  const userFrontId = ctx.userFrontId ?? null;
  const role = ctx.role ?? null;
  if (role === "superadmin" && !userFrontId) return;
  if (!resourceFrontId) return;
  if (userFrontId === resourceFrontId) return;
  throw new SkillError("forbidden_front", "Du har ikke tilgang til denne ressursen (annen front).", 403);
}

async function authorizeOrderFront(orderId: string, ctx: SkillContext): Promise<void> {
  const [o] = await db.select({ frontId: orders.frontId }).from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!o) throw new SkillError("not_found", "Ordren ble ikke funnet", 404);
  assertFrontAccess(ctx, o.frontId);
}

async function authorizeSubscriptionFront(subscriptionId: string, ctx: SkillContext): Promise<void> {
  const [s] = await db.select({ frontId: subscriptions.frontId }).from(subscriptions).where(eq(subscriptions.id, subscriptionId)).limit(1);
  if (!s) throw new SkillError("not_found", "Abonnementet ble ikke funnet", 404);
  assertFrontAccess(ctx, s.frontId);
}

async function authorizeAdCreativeFront(creativeId: string, ctx: SkillContext): Promise<void> {
  const [row] = await db.select({ frontId: adCampaigns.frontId })
    .from(adCreatives)
    .innerJoin(adCampaigns, eq(adCreatives.campaignId, adCampaigns.id))
    .where(eq(adCreatives.id, creativeId)).limit(1);
  if (!row) throw new SkillError("not_found", "Annonsen ble ikke funnet", 404);
  assertFrontAccess(ctx, row.frontId);
}

export interface SkillExecutionResult {
  afterState: unknown;
  result: Record<string, unknown> & { navigatePath?: string };
}

export interface SkillDef<P = any> {
  id: string;
  label: string;
  description: string;
  dangerLevel: DangerLevel;
  rateLimitPerHour: number; // 0 = ingen rate-limit
  paramsSchema: z.ZodType<P, z.ZodTypeDef, any>;
  buildPreview: (params: P) => Promise<string> | string;
  readBeforeState: (params: P) => Promise<unknown>;
  // Multi-front authz: kjøres FØR readBeforeState/buildPreview i prepare
  // og FØR execute i confirm. Skal kaste SkillError(403) hvis brukeren
  // ikke har tilgang til ressursens front. Symmetrisk tilgangskontroll
  // hindrer at ressurs-eksistens og preview-data lekker mellom fronter.
  authorize?: (params: P, ctx: SkillContext) => Promise<void> | void;
  execute: (params: P, ctx: SkillContext) => Promise<SkillExecutionResult>;
}

// ============================================================================
// 1) refund_order — full eller delvis refusjon på en ordre.
// ============================================================================
const refundParamsSchema = z.object({
  orderId: z.string().uuid(),
  amountOre: z.number().int().positive().optional(),
  reason: z.string().min(1).max(500).default("requested_by_customer"),
});

const refundSkill: SkillDef<z.infer<typeof refundParamsSchema>> = {
  id: "refund_order",
  label: "Refunder ordre",
  description: "Opprett refusjon på en ordre (full eller delvis)",
  dangerLevel: "high",
  rateLimitPerHour: 10,
  paramsSchema: refundParamsSchema,
  authorize: ({ orderId }, ctx) => authorizeOrderFront(orderId, ctx),
  buildPreview: async ({ orderId, amountOre }) => {
    const [o] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!o) return "Ordren ble ikke funnet.";
    const total = amountOre ?? o.orderValue ?? 0;
    const kr = (total / 100).toFixed(2).replace(".", ",");
    return `Refunder ${kr} kr på ordre ${orderId.slice(0, 8)}. Si "bekreft" for å gjennomføre.`;
  },
  readBeforeState: async ({ orderId }) => {
    const [o] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!o) return null;
    return { id: o.id, status: o.status, orderValue: o.orderValue, currency: o.currency, frontId: o.frontId };
  },
  execute: async ({ orderId, amountOre, reason }, ctx) => {
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) throw new Error("Ordren ble ikke funnet");
    assertFrontAccess(ctx, order.frontId);
    const totalOre = amountOre ?? order.orderValue ?? 0;
    if (totalOre <= 0) throw new Error("Refusjonsbeløpet må være større enn 0");

    const [refund] = await db.insert(refunds).values({
      orderId: order.id,
      customerId: order.customerId ?? null,
      amountOre: totalOre,
      currency: order.currency ?? "NOK",
      type: amountOre ? "partial" : "full",
      reason,
      reasonText: `Initiert av Lexi (bruker ${ctx.userEmail ?? ctx.userId})`,
      status: "open",
      createdBy: ctx.userEmail ?? `lexi:${ctx.userId}`,
      frontId: order.frontId ?? null,
    }).returning();

    return {
      afterState: { refundId: refund.id, amountOre: totalOre, status: refund.status },
      result: {
        message: `Refusjon på ${(totalOre / 100).toFixed(2).replace(".", ",")} kr opprettet og venter på godkjenning.`,
        refundId: refund.id,
        navigatePath: `/admin/okonomi/refusjoner`,
      },
    };
  },
};

// ============================================================================
// 2) pause_subscription / 3) resume_subscription
// ============================================================================
const pauseSubParamsSchema = z.object({
  subscriptionId: z.string().min(1),
  untilIso: z.string().datetime().optional(),
});

const pauseSubSkill: SkillDef<z.infer<typeof pauseSubParamsSchema>> = {
  id: "pause_subscription",
  label: "Pause abonnement",
  description: "Pause et internt abonnement, eventuelt frem til en gitt dato",
  dangerLevel: "low",
  rateLimitPerHour: 50,
  paramsSchema: pauseSubParamsSchema,
  authorize: ({ subscriptionId }, ctx) => authorizeSubscriptionFront(subscriptionId, ctx),
  buildPreview: async ({ subscriptionId, untilIso }) => {
    const tail = untilIso ? ` til ${untilIso.slice(0, 10)}` : " inntil videre";
    return `Pause abonnement ${subscriptionId.slice(0, 8)}${tail}. Si "bekreft".`;
  },
  readBeforeState: async ({ subscriptionId }) => {
    const [sub] = await db.select({ id: subscriptions.id, status: subscriptions.status })
      .from(subscriptions).where(eq(subscriptions.id, subscriptionId)).limit(1);
    return sub ?? null;
  },
  execute: async ({ subscriptionId, untilIso }, ctx) => {
    const [sub] = await db.select({ frontId: subscriptions.frontId }).from(subscriptions).where(eq(subscriptions.id, subscriptionId)).limit(1);
    if (!sub) throw new Error("Abonnementet ble ikke funnet");
    assertFrontAccess(ctx, sub.frontId);
    const result = await svcPauseSubscription(subscriptionId, {
      until: untilIso ? new Date(untilIso) : null,
      actor: ctx.actor ?? { userId: ctx.userId, label: ctx.userEmail ?? `lexi:${ctx.userId}` },
    });
    if (!result.ok) throw new Error(result.error ?? "Pause feilet");
    return {
      afterState: { id: subscriptionId, status: "paused", pausedUntil: untilIso ?? null },
      result: { message: "Abonnementet er pauset.", navigatePath: `/admin/abo/${subscriptionId}` },
    };
  },
};

const resumeSubParamsSchema = z.object({ subscriptionId: z.string().min(1) });
const resumeSubSkill: SkillDef<z.infer<typeof resumeSubParamsSchema>> = {
  id: "resume_subscription",
  label: "Gjenoppta abonnement",
  description: "Gjenoppta et pauset abonnement",
  dangerLevel: "low",
  rateLimitPerHour: 50,
  paramsSchema: resumeSubParamsSchema,
  buildPreview: ({ subscriptionId }) => `Gjenoppta abonnement ${subscriptionId.slice(0, 8)}. Si "bekreft".`,
  readBeforeState: async ({ subscriptionId }) => {
    const [sub] = await db.select({ id: subscriptions.id, status: subscriptions.status })
      .from(subscriptions).where(eq(subscriptions.id, subscriptionId)).limit(1);
    return sub ?? null;
  },
  execute: async ({ subscriptionId }, ctx) => {
    const [sub] = await db.select({ frontId: subscriptions.frontId }).from(subscriptions).where(eq(subscriptions.id, subscriptionId)).limit(1);
    if (!sub) throw new Error("Abonnementet ble ikke funnet");
    assertFrontAccess(ctx, sub.frontId);
    const result = await svcResumeSubscription(subscriptionId, {
      actor: ctx.actor ?? { userId: ctx.userId, label: ctx.userEmail ?? `lexi:${ctx.userId}` },
    });
    if (!result.ok) throw new Error(result.error ?? "Gjenopptaking feilet");
    return {
      afterState: { id: subscriptionId, status: "active" },
      result: { message: "Abonnementet er aktivt igjen.", navigatePath: `/admin/abo/${subscriptionId}` },
    };
  },
};

// ============================================================================
// 4) resend_tracking_sms — sender ny tracking-SMS til kunden på en ordre.
// ============================================================================
const trackSmsParamsSchema = z.object({ orderId: z.string().uuid() });
const trackSmsSkill: SkillDef<z.infer<typeof trackSmsParamsSchema>> = {
  id: "resend_tracking_sms",
  label: "Send tracking-SMS på nytt",
  description: "Send tracking-lenke til kunden på SMS",
  dangerLevel: "safe",
  rateLimitPerHour: 30,
  paramsSchema: trackSmsParamsSchema,
  authorize: ({ orderId }, ctx) => authorizeOrderFront(orderId, ctx),
  buildPreview: async ({ orderId }) => {
    const [o] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!o) return "Ordren ble ikke funnet.";
    return `Send tracking-SMS til kunden på ordre ${orderId.slice(0, 8)}. Si "bekreft".`;
  },
  readBeforeState: async ({ orderId }) => {
    const [o] = await db.select({ id: orders.id, phone: orders.phone })
      .from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!o) return null;
    const [ship] = await db.select({ trackingNumber: shipments.trackingNumber, trackingUrl: shipments.trackingUrl })
      .from(shipments).where(eq(shipments.orderId, orderId)).orderBy(desc(shipments.createdAt)).limit(1);
    return { ...o, ...(ship ?? {}) };
  },
  execute: async ({ orderId }, ctx) => {
    const [o] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!o) throw new Error("Ordren ble ikke funnet");
    assertFrontAccess(ctx, o.frontId);
    const phone = o.phone;
    if (!phone) throw new Error("Ordren har ikke registrert telefonnummer");
    const [ship] = await db.select().from(shipments)
      .where(eq(shipments.orderId, orderId))
      .orderBy(desc(shipments.createdAt)).limit(1);
    const link = ship?.trackingUrl ?? ship?.trackingNumber
      ? `Spor pakken din: ${ship?.trackingUrl ?? ship?.trackingNumber}`
      : "Vi sender deg sporingslenke så snart pakken er hentet av frakt.";
    const body = `Hei! Her er sporingsinfo for din ordre ${orderId.slice(0, 8)}: ${link} - Ditt Produkt`;
    const sms = await sendSmsRaw({ to: phone, body });
    await storage.createCommunicationLog?.({
      channel: "sms",
      type: "tracking_resend_lexi",
      recipientAddress: phone,
      textContent: body,
      status: "sent",
      relatedEntityType: "order",
      relatedEntityId: o.id,
      metadata: { providerSid: (sms as { providerSid?: string } | null)?.providerSid, sentBy: `lexi:${ctx.userId}` },
    }).catch(() => undefined);
    return {
      afterState: { providerSid: (sms as { providerSid?: string } | null)?.providerSid, sentAt: new Date().toISOString() },
      result: { message: `Tracking-SMS sendt til kunden.`, navigatePath: `/admin/ordre/${o.id}` },
    };
  },
};

// ============================================================================
// 5) mark_customer_vip — legg til "VIP"-tag på kunden.
// ============================================================================
const vipParamsSchema = z.object({ customerId: z.string().min(1) });
const vipSkill: SkillDef<z.infer<typeof vipParamsSchema>> = {
  id: "mark_customer_vip",
  label: "Marker som VIP",
  description: "Legg til VIP-tag på kunden",
  dangerLevel: "low",
  rateLimitPerHour: 50,
  paramsSchema: vipParamsSchema,
  buildPreview: ({ customerId }) => `Marker kunde ${customerId.slice(0, 8)} som VIP. Si "bekreft".`,
  readBeforeState: async ({ customerId }) => {
    const [c] = await db.select({ id: customers.id, tags: customers.tags }).from(customers).where(eq(customers.id, customerId)).limit(1);
    return c ?? null;
  },
  execute: async ({ customerId }) => {
    const [c] = await db.select({ id: customers.id, tags: customers.tags }).from(customers).where(eq(customers.id, customerId)).limit(1);
    if (!c) throw new Error("Kunde ikke funnet");
    const existing = Array.isArray(c.tags) ? c.tags as string[] : [];
    if (existing.includes("VIP")) {
      return {
        afterState: { id: customerId, tags: existing },
        result: { message: "Kunden er allerede VIP.", navigatePath: `/admin/kunder/${customerId}` },
      };
    }
    const next = Array.from(new Set([...existing, "VIP"]));
    await db.update(customers).set({ tags: next, updatedAt: new Date() }).where(eq(customers.id, customerId));
    return {
      afterState: { id: customerId, tags: next },
      result: { message: "Kunden er nå merket som VIP.", navigatePath: `/admin/kunder/${customerId}` },
    };
  },
};

// ============================================================================
// 6) pause_ad_creative / 7) resume_ad_creative
// ============================================================================
const adParamsSchema = z.object({ creativeId: z.string().min(1) });

const pauseAdSkill: SkillDef<z.infer<typeof adParamsSchema>> = {
  id: "pause_ad_creative",
  label: "Pause annonse",
  description: "Pause en publisert annonse-kreativ lokalt",
  dangerLevel: "low",
  rateLimitPerHour: 30,
  paramsSchema: adParamsSchema,
  authorize: ({ creativeId }, ctx) => authorizeAdCreativeFront(creativeId, ctx),
  buildPreview: ({ creativeId }) => `Pause annonse ${creativeId.slice(0, 8)}. Si "bekreft".`,
  readBeforeState: async ({ creativeId }) => {
    const [c] = await db.select({ id: adCreatives.id, publishStatus: adCreatives.publishStatus, externalAdId: adCreatives.externalAdId }).from(adCreatives).where(eq(adCreatives.id, creativeId)).limit(1);
    return c ?? null;
  },
  execute: async ({ creativeId }, ctx) => {
    const [withFront] = await db.select({ frontId: adCampaigns.frontId })
      .from(adCreatives)
      .innerJoin(adCampaigns, eq(adCreatives.campaignId, adCampaigns.id))
      .where(eq(adCreatives.id, creativeId)).limit(1);
    assertFrontAccess(ctx, withFront?.frontId ?? null);
    const updated = await storage.updateAdCreative(creativeId, { publishStatus: "paused" });
    if (!updated) throw new Error("Annonsen ble ikke funnet");
    return {
      afterState: { id: creativeId, publishStatus: "paused" },
      result: { message: "Annonsen er flagget som pauset. Plattform-sync skjer i bakgrunnen.", navigatePath: `/admin/marked/annonser/${creativeId}` },
    };
  },
};

const resumeAdSkill: SkillDef<z.infer<typeof adParamsSchema>> = {
  id: "resume_ad_creative",
  label: "Aktiver annonse",
  description: "Aktiver en pauset annonse-kreativ lokalt",
  dangerLevel: "low",
  rateLimitPerHour: 30,
  paramsSchema: adParamsSchema,
  authorize: ({ creativeId }, ctx) => authorizeAdCreativeFront(creativeId, ctx),
  buildPreview: ({ creativeId }) => `Aktiver annonse ${creativeId.slice(0, 8)}. Si "bekreft".`,
  readBeforeState: async ({ creativeId }) => {
    const [c] = await db.select({ id: adCreatives.id, publishStatus: adCreatives.publishStatus }).from(adCreatives).where(eq(adCreatives.id, creativeId)).limit(1);
    return c ?? null;
  },
  execute: async ({ creativeId }, ctx) => {
    const [withFront] = await db.select({ frontId: adCampaigns.frontId })
      .from(adCreatives)
      .innerJoin(adCampaigns, eq(adCreatives.campaignId, adCampaigns.id))
      .where(eq(adCreatives.id, creativeId)).limit(1);
    assertFrontAccess(ctx, withFront?.frontId ?? null);
    const updated = await storage.updateAdCreative(creativeId, { publishStatus: "published" });
    if (!updated) throw new Error("Annonsen ble ikke funnet");
    return {
      afterState: { id: creativeId, publishStatus: "published" },
      result: { message: "Annonsen er flagget som aktiv. Plattform-sync skjer i bakgrunnen.", navigatePath: `/admin/marked/annonser/${creativeId}` },
    };
  },
};

// ============================================================================
// 8) approve_review / 9) reject_review
// ============================================================================
const approveReviewSchema = z.object({ reviewId: z.string().min(1) });
const approveReviewSkill: SkillDef<z.infer<typeof approveReviewSchema>> = {
  id: "approve_review",
  label: "Godkjenn anmeldelse",
  description: "Godkjenn produkt-anmeldelse og generer belønningskode",
  dangerLevel: "low",
  rateLimitPerHour: 60,
  paramsSchema: approveReviewSchema,
  buildPreview: ({ reviewId }) => `Godkjenn anmeldelse ${reviewId.slice(0, 8)}. Si "bekreft".`,
  readBeforeState: async ({ reviewId }) => {
    const [r] = await db.select({ id: productReviews.id, status: productReviews.status }).from(productReviews).where(eq(productReviews.id, reviewId)).limit(1);
    return r ?? null;
  },
  execute: async ({ reviewId }) => {
    const rewardCode = `RT100-${Date.now().toString(36).toUpperCase()}-LEXI`;
    const review = await storage.approveProductReview(reviewId, rewardCode);
    if (!review) throw new Error("Anmeldelsen ble ikke funnet");
    return {
      afterState: { id: review.id, status: review.status, rewardCode },
      result: { message: `Anmeldelse godkjent. Kunden får belønningskode ${rewardCode}.`, navigatePath: `/admin/anmeldelser` },
    };
  },
};

const rejectReviewSchema = z.object({ reviewId: z.string().min(1), reason: z.string().min(2).max(500).default("Ikke godkjent") });
const rejectReviewSkill: SkillDef<z.infer<typeof rejectReviewSchema>> = {
  id: "reject_review",
  label: "Avvis anmeldelse",
  description: "Avvis en produkt-anmeldelse",
  dangerLevel: "low",
  rateLimitPerHour: 60,
  paramsSchema: rejectReviewSchema,
  buildPreview: ({ reviewId, reason }) => `Avvis anmeldelse ${reviewId.slice(0, 8)} (årsak: ${reason}). Si "bekreft".`,
  readBeforeState: async ({ reviewId }) => {
    const [r] = await db.select({ id: productReviews.id, status: productReviews.status }).from(productReviews).where(eq(productReviews.id, reviewId)).limit(1);
    return r ?? null;
  },
  execute: async ({ reviewId, reason }) => {
    const review = await storage.rejectProductReview(reviewId, reason);
    if (!review) throw new Error("Anmeldelsen ble ikke funnet");
    return {
      afterState: { id: review.id, status: review.status, rejectReason: reason },
      result: { message: "Anmeldelse avvist.", navigatePath: `/admin/anmeldelser` },
    };
  },
};

// ============================================================================
// 10) create_purchase_order — opprett innkjøpsordre i utkast-status.
// ============================================================================
const poParamsSchema = z.object({
  supplierName: z.string().min(2).max(200),
  supplierEmail: z.string().email().optional(),
  warehouseId: z.string().uuid().optional(),
  notes: z.string().max(2000).optional(),
  lines: z.array(z.object({
    sku: z.string().min(1).max(64),
    productName: z.string().min(1).max(200),
    quantity: z.number().int().positive().max(100000),
    unitPriceOre: z.number().int().nonnegative(),
  })).min(1).max(100),
});

function makePoNumber(): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `PO-${ymd}-${rand}`;
}

const createPoSkill: SkillDef<z.infer<typeof poParamsSchema>> = {
  id: "create_purchase_order",
  label: "Opprett innkjøpsordre",
  description: "Opprett en innkjøpsordre i utkast-status",
  dangerLevel: "low",
  rateLimitPerHour: 20,
  paramsSchema: poParamsSchema,
  buildPreview: ({ supplierName, lines }) => {
    const totalOre = lines.reduce((s, l) => s + l.quantity * l.unitPriceOre, 0);
    return `Opprett innkjøpsordre til ${supplierName} (${lines.length} linjer, ${(totalOre / 100).toFixed(2).replace(".", ",")} kr). Si "bekreft".`;
  },
  readBeforeState: async () => null,
  execute: async (params, ctx) => {
    const totalOre = params.lines.reduce((s, l) => s + l.quantity * l.unitPriceOre, 0);
    const poNumber = makePoNumber();
    const [created] = await db.insert(purchaseOrders).values({
      poNumber,
      supplierName: params.supplierName,
      supplierEmail: params.supplierEmail ?? null,
      warehouseId: params.warehouseId ?? null,
      status: "draft",
      totalOre,
      currency: "NOK",
      notes: params.notes ?? null,
      createdBy: ctx.userEmail ?? `lexi:${ctx.userId}`,
    }).returning();
    await db.insert(purchaseOrderLines).values(
      params.lines.map((l) => ({
        purchaseOrderId: created.id,
        sku: l.sku,
        productName: l.productName,
        quantity: l.quantity,
        unitPriceOre: l.unitPriceOre,
      })),
    );
    return {
      afterState: { id: created.id, poNumber, totalOre, lineCount: params.lines.length },
      result: {
        message: `Innkjøpsordre ${poNumber} opprettet i utkast.`,
        purchaseOrderId: created.id,
        navigatePath: `/admin/lager/innkjop/${created.id}`,
      },
    };
  },
};

// ============================================================================
// Registry
// ============================================================================
export const SKILLS: Record<string, SkillDef> = {
  refund_order: refundSkill as SkillDef,
  pause_subscription: pauseSubSkill as SkillDef,
  resume_subscription: resumeSubSkill as SkillDef,
  resend_tracking_sms: trackSmsSkill as SkillDef,
  mark_customer_vip: vipSkill as SkillDef,
  pause_ad_creative: pauseAdSkill as SkillDef,
  resume_ad_creative: resumeAdSkill as SkillDef,
  approve_review: approveReviewSkill as SkillDef,
  reject_review: rejectReviewSkill as SkillDef,
  create_purchase_order: createPoSkill as SkillDef,
};

export function listSkillsForPrompt(): Array<{ id: string; label: string; danger: DangerLevel; params: string }> {
  return Object.values(SKILLS).map((s) => ({
    id: s.id,
    label: s.label,
    danger: s.dangerLevel,
    params: paramsHint(s.id),
  }));
}

function paramsHint(id: string): string {
  switch (id) {
    case "refund_order": return "{orderId, amountOre?, reason?}";
    case "pause_subscription": return "{subscriptionId, untilIso?}";
    case "resume_subscription": return "{subscriptionId}";
    case "resend_tracking_sms": return "{orderId}";
    case "mark_customer_vip": return "{customerId}";
    case "pause_ad_creative": return "{creativeId}";
    case "resume_ad_creative": return "{creativeId}";
    case "approve_review": return "{reviewId}";
    case "reject_review": return "{reviewId, reason?}";
    case "create_purchase_order": return "{supplierName, lines:[{sku,productName,quantity,unitPriceOre}], supplierEmail?, warehouseId?, notes?}";
    default: return "{}";
  }
}
