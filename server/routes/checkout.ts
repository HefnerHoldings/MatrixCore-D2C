// Task #225 — sentral checkout-API.
import { requireAdmin } from "../auth";
//
// Endepunkter:
//   POST /api/checkout/draft           — opprett orderDraft (klient-state)
//   GET  /api/checkout/draft/:id       — hent draft (for facade-render)
//   GET  /api/checkout/policy          — resolved policy (productId/marketCode/frontId)
//   POST /api/checkout/sms/request     — be om SMS-kode
//   POST /api/checkout/sms/confirm     — bekreft SMS-kode → token
//   POST /api/checkout/submit          — kjør hele pipelinen
//   GET  /api/order/:id/tracking-state — browser tracking-guard polling
//
// `orderDraft` er en in-memory + DB lett state — vi gjenbruker
// `pendingTrackingQueue` IKKE, men bruker en dedikert `checkout_drafts`-
// pattern som lagres som JSON i `system_settings`-key `draft:<id>` for å
// unngå ny tabell. Kort levetid (1 time).
import type { Express, Request, Response } from "express";
import { z } from "zod";
import crypto from "crypto";
import { db } from "../db";
import { eq, sql } from "drizzle-orm";
import { orders } from "@shared/schema/orders";
import { systemSettings } from "@shared/schema/fronts";
import { resolveCheckoutPolicy } from "../checkout/policy";
import { requestVerificationCode, confirmVerificationCode } from "../services/sms-verification";
import { createCheckout } from "../services/checkout-pipeline";
import { requireAdmin } from "../auth";
import { approveOrderTracking, rejectOrderTracking } from "../services/tracking-dispatcher";
import {
  getFraudThresholds,
  setFraudThresholds,
  getFraudRules,
  setFraudRule,
  upsertFraudRule,
  getTrackingFirewallChannels,
  setTrackingFirewallChannels,
  fraudRuleSchema,
} from "../services/fraud-policy";
import { fraudDecisions, FRAUD_DECISION_ACTIONS } from "@shared/schema/checkout";
import { logger } from "../logger";
import { asyncHandler } from "./shared";

const DRAFT_TTL_MS = 60 * 60 * 1000;

function getClientIp(req: Request): string | null {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) return fwd.split(",")[0]?.trim() ?? null;
  return req.ip ?? null;
}

async function getIpCountry(ip: string | null): Promise<string | null> {
  // Stub — T6 vil koble inn ekte IP-geo-lookup (MaxMind/Cloudflare).
  // I mellomtiden: hvis IP er privat eller ukjent → null.
  if (!ip) return null;
  if (/^(10|192|172|127|::1|fc|fd)/i.test(ip)) return "NO";
  return null;
}

// =====================================================================
// /api/checkout/draft  — lett-vekts state-bevaring per skjema-økt
// =====================================================================
const draftSchema = z.object({
  productId: z.string().nullable().optional(),
  marketCode: z.string().min(2).max(2).default("NO"),
  frontId: z.string().nullable().optional(),
  paymentMethod: z.enum(["invoice", "vipps", "card", "klarna", "stripe"]).optional(),
  prefill: z.object({
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    address: z.string().optional(),
    zipCode: z.string().optional(),
    city: z.string().optional(),
  }).partial().optional(),
  items: z.array(z.object({
    productId: z.string().nullable().optional(),
    productName: z.string(),
    productSlug: z.string().nullable().optional(),
    sku: z.string().nullable().optional(),
    quantity: z.number().int().positive(),
    unitPrice: z.number().int().nonnegative(),
  })).default([]),
  orderAmount: z.number().int().nonnegative().default(0),
  // Task #813 — rabattkode kunden har skrevet inn. Vi snapshotter den i
  // draften så storefront-facaden kan rendere riktig totalt etter PSP-
  // redirect. Faktisk innløsning (usesCount-inkrement) skjer først i
  // /api/checkout/submit-pipelinen, ikke her.
  discountCode: z.string().min(1).max(50).nullable().optional(),
  // Task #822 — valgt BNPL-metode. Pipelinen revaliderer mot
  // front_bnpl_config + bnpl_methods-feature før den brukes.
  bnplMethod: z.enum(["klarna_pay_now", "klarna_pay_later", "klarna_pay_over_time", "vipps_senere"]).nullable().optional(),
});

// Task #822 — server-derivert kunde-segment. "authed" når portal-sesjonen
// holder customerId; "returning" når kunden har minst én tidligere ordre.
// Klienten kan ikke selv-erklære disse — det ville vært en policy-bypass.
async function deriveCheckoutSegments(req: Request): Promise<string[] | null> {
  const customerId = (req.session as { customerId?: string } | undefined)?.customerId ?? null;
  if (!customerId) return null;
  const segs = ["authed"];
  try {
    const r = await db.execute(sql`SELECT 1 FROM orders WHERE customer_id = ${customerId} LIMIT 1`);
    if ((r.rows ?? []).length > 0) segs.push("returning");
  } catch {
    // Audit-feil må ikke kollapse policy-resolveren.
  }
  return segs;
}

async function setDraft(id: string, value: unknown): Promise<void> {
  const key = `draft:${id}`;
  const payload = { value, expiresAt: Date.now() + DRAFT_TTL_MS };
  // Upsert via on conflict
  await db.execute(sql`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (${key}, ${JSON.stringify(payload)}::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `);
}

async function getDraft(id: string): Promise<unknown | null> {
  const key = `draft:${id}`;
  const rows = await db.select().from(systemSettings).where(eq(systemSettings.key, key)).limit(1);
  const row = rows[0];
  if (!row) return null;
  const v = row.value as { value?: unknown; expiresAt?: number };
  if (!v?.expiresAt || v.expiresAt < Date.now()) {
    return null;
  }
  return v.value;
}

export function registerCheckoutRoutes(app: Express): void {
  // GET /api/checkout/policy?productId=&marketCode=&frontId=
  app.get(
    "/api/checkout/policy",
    asyncHandler(async (req: Request, res: Response) => {
      const productId = (req.query.productId as string) || null;
      const marketCode = (req.query.marketCode as string) || null;
      const frontId = (req.query.frontId as string) || req.front?.front?.id || null;
      const orderTotalMinor = req.query.orderTotalMinor != null ? Number(req.query.orderTotalMinor) : null;
      const orderLines = req.query.orderLines != null ? Number(req.query.orderLines) : null;
      // Segmenter avledes server-side fra portal-sesjonen — klienten kan
      // ikke selv-erklære "authed"/"returning" og dermed låse opp BNPL.
      const segments = await deriveCheckoutSegments(req);
      const policy = await resolveCheckoutPolicy({ productId, marketCode, frontId, orderTotalMinor, orderLines, segments });
      res.json(policy);
    }),
  );

  // POST /api/checkout/draft
  app.post(
    "/api/checkout/draft",
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = draftSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "ugyldig" });
        return;
      }
      const id = crypto.randomBytes(12).toString("hex");
      const draft = { ...parsed.data, frontId: parsed.data.frontId ?? req.front?.front?.id ?? null };
      await setDraft(id, draft);
      res.json({ ok: true, orderDraftId: id });
    }),
  );

  // GET /api/checkout/draft/:id
  app.get(
    "/api/checkout/draft/:id",
    asyncHandler(async (req: Request, res: Response) => {
      const draft = await getDraft(req.params.id);
      if (!draft) {
        res.status(404).json({ ok: false, message: "draft not found or expired" });
        return;
      }
      // Resolve policy også, så facade slipper et ekstra rundt-trippel
      const draftAny = draft as { productId?: string | null; marketCode?: string; frontId?: string | null };
      const policy = await resolveCheckoutPolicy({
        productId: draftAny.productId ?? null,
        marketCode: draftAny.marketCode ?? null,
        frontId: draftAny.frontId ?? req.front?.front?.id ?? null,
      });
      res.json({ ok: true, draft, policy });
    }),
  );

  // POST /api/checkout/sms/request
  //
  // Sender SMS-kode. Nummer-oppslag for navn/adresse går via det
  // eksisterende endepunktet `/api/order/lookup` (med signert engangs-
  // token fra `/api/order/lookup-token`) — vi dupliserer ikke den flyten
  // her.
  app.post(
    "/api/checkout/sms/request",
    asyncHandler(async (req: Request, res: Response) => {
      const { phone, orderDraftId, marketCode } = req.body ?? {};
      const result = await requestVerificationCode({
        phone: String(phone ?? ""),
        orderDraftId: orderDraftId ?? null,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        // Task #3100 — marked-default for E.164-konvertering når kunden
        // skriver lokalt format (SE/DK/FI/…). Default forblir NO.
        marketCode: typeof marketCode === "string" ? marketCode : null,
      });
      if (!result.ok) {
        res.status(429).json({ ok: false, code: result.code, message: result.reason });
        return;
      }
      res.json({
        ok: true,
        verificationId: result.verificationId,
        phoneMasked: result.phoneMasked,
        expiresInSec: result.expiresInSec,
      });
    }),
  );

  // POST /api/checkout/sms/confirm
  app.post(
    "/api/checkout/sms/confirm",
    asyncHandler(async (req: Request, res: Response) => {
      const { verificationId, code } = req.body ?? {};
      const result = await confirmVerificationCode({
        verificationId: String(verificationId ?? ""),
        code: String(code ?? ""),
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        res.status(422).json({ ok: false, code: result.code });
        return;
      }
      res.json({ ok: true, token: result.token, phone: result.phone });
    }),
  );

  // POST /api/checkout/submit
  app.post(
    "/api/checkout/submit",
    asyncHandler(async (req: Request, res: Response) => {
      const ip = getClientIp(req);
      const ipCountry = await getIpCountry(ip);
      // Task #1534 — Send med `mc_segment`-cookien fronten satte under
      // besøket, slik at checkout-pipelinen kan inkrementere
      // `campaign_pages.conversions_by_segment` på riktig segment etter
      // ordre-opprettelsen. Cookien er bruker-kontrollert (httpOnly=false),
      // så vi tolererer ugyldig URI-encoding og lar service-laget validere
      // mot tillatt enum.
      const cookieHeader = req.headers.cookie ?? "";
      const segMatch = /(?:^|;\s*)mc_segment=([^;]+)/.exec(cookieHeader)?.[1] ?? null;
      let segmentCookie: string | null = segMatch;
      if (segMatch) {
        try { segmentCookie = decodeURIComponent(segMatch); } catch { segmentCookie = segMatch; }
      }
      const outcome = await createCheckout(req.body, {
        ipAddress: ip,
        ipCountry,
        userAgent: req.headers["user-agent"] ?? null,
        segment: segmentCookie,
      });
      if (outcome.ok) {
        res.json({
          ok: true,
          orderId: outcome.orderId,
          trackingGateStatus: outcome.trackingGateStatus,
          verificationStatus: outcome.verificationStatus,
        });
        return;
      }
      res.status(outcome.httpStatus).json(outcome);
    }),
  );

  // GET /api/order/:id/tracking-state — browser-guard polling
  app.get(
    "/api/order/:id/tracking-state",
    asyncHandler(async (req: Request, res: Response) => {
      const rows = await db
        .select({
          id: orders.id,
          trackingGateStatus: orders.trackingGateStatus,
          trackingFiredAt: orders.trackingFiredAt,
          fraudScore: orders.fraudScore,
        })
        .from(orders)
        .where(eq(orders.id, req.params.id))
        .limit(1);
      const row = rows[0];
      if (!row) {
        res.status(404).json({ ok: false });
        return;
      }
      res.json({
        ok: true,
        orderId: row.id,
        trackingGateStatus: row.trackingGateStatus,
        firedAt: row.trackingFiredAt,
      });
    }),
  );

  // GET /api/order/:id/confirmation — Task #263.
  // Kunde-vendt ordrebekreftelse for takkesiden (`/c/takk/:orderId` og
  // legacy `/takk?orderId=…`). Eksponerer kun trygge felt — ingen
  // fraud-score, interne flagg eller IP-/UA-data. Tilgangen er bevisst
  // basert på ordreId (UUID) — samme modell som tracking-state-endepunktet
  // over, slik at PSP-redirect og e-post-lenker fungerer uten innlogging.
  app.get(
    "/api/order/:id/confirmation",
    asyncHandler(async (req: Request, res: Response) => {
      const id = req.params.id;
      // Valider at id ser ut som en uuid før vi prøver db-oppslaget,
      // ellers krasjer Postgres på `invalid input syntax for type uuid`.
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        res.status(404).json({ ok: false, message: "ordre ikke funnet" });
        return;
      }
      const rows = await db
        .select({
          id: orders.id,
          firstName: orders.firstName,
          lastName: orders.lastName,
          email: orders.email,
          phone: orders.phone,
          address: orders.address,
          zipCode: orders.zipCode,
          city: orders.city,
          orderValue: orders.orderValue,
          currency: orders.currency,
          // Task #829 — valutaen kunden så i kassen. Returneres så
          // takkesiden / kvitteringen kan vise opprinnelig valuta
          // selv om bokført currency er NOK.
          displayCurrency: orders.displayCurrency,
          status: orders.status,
          paymentMethod: orders.paymentMethod,
          paymentStatus: orders.paymentStatus,
          createdAt: orders.createdAt,
          subscriptionId: orders.subscriptionId,
          subscriptionCampaignId: orders.subscriptionCampaignId,
          frontId: orders.frontId,
        })
        .from(orders)
        .where(eq(orders.id, id))
        .limit(1);
      const row = rows[0];
      if (!row) {
        res.status(404).json({ ok: false, message: "ordre ikke funnet" });
        return;
      }
      const { getOrderItemsByOrderId } = await import("../storage/orders");
      const items = await getOrderItemsByOrderId(id);

      // Berik med abonnementsinfo (kampanje + plan + startfase) når
      // ordren er en abo-ordre. Dette lar takkesiden vise riktig
      // "Etter introperioden …"-tekst i PSP-retur-flyten der
      // sessionStorage normalt er tom.
      let subscription:
        | {
            id: string;
            campaign: { id: string; name: string; slug: string | null } | null;
            plan: {
              id: string;
              name: string;
              productName: string | null;
              cycleFrequencyUnit: string;
              cycleFrequencyValue: number;
              quantityPerDelivery: number;
              basePriceOre: number;
            } | null;
            display: { priceText: string; cycleText: string; termsText: string } | null;
          }
        | null = null;
      if (row.subscriptionCampaignId) {
        const campaignsStorage = await import("../storage/subscription-campaigns");
        const campaign = await campaignsStorage.getSubscriptionCampaign(row.subscriptionCampaignId);
        if (campaign) {
          const { resolveOfferForRequest, serializeOffer } = await import(
            "../services/subscription-campaign-resolver"
          );
          const offer = await resolveOfferForRequest({ slug: campaign.slug ?? undefined });
          if (offer) {
            const serialized = serializeOffer(offer);
            subscription = {
              id: row.subscriptionId ?? row.subscriptionCampaignId,
              campaign: {
                id: serialized.campaign.id,
                name: serialized.campaign.name,
                slug: serialized.campaign.slug,
              },
              plan: {
                id: serialized.plan.id,
                name: serialized.plan.name,
                productName: serialized.plan.productName,
                cycleFrequencyUnit: serialized.plan.cycleFrequencyUnit,
                cycleFrequencyValue: serialized.plan.cycleFrequencyValue,
                quantityPerDelivery: serialized.plan.quantityPerDelivery,
                basePriceOre: serialized.plan.basePriceOre,
              },
              display: serialized.display,
            };
          }
        }
      }

      res.setHeader("Cache-Control", "no-store");
      res.json({
        ok: true,
        order: {
          ...row,
          items: items.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            productSlug: it.productSlug,
            sku: it.sku,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
          })),
          subscription,
        },
      });
    }),
  );

  // Admin: godkjenn/avvis tracking for en ordre
  app.post(
    "/api/admin/orders/:id/tracking/approve",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const adminId = (req as Request & { user?: { id?: string; email?: string } }).user?.email ?? "admin";
      await approveOrderTracking(req.params.id, adminId);
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/admin/orders/:id/tracking/reject",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const adminId = (req as Request & { user?: { id?: string; email?: string } }).user?.email ?? "admin";
      const reason = String((req.body?.reason as string) ?? "manual_reject");
      await rejectOrderTracking(req.params.id, adminId, reason);
      res.json({ ok: true });
    }),
  );

  // ===== Admin oversikt =====
  app.get(
    "/api/admin/credit-policies",
    asyncHandler(async (_req: Request, res: Response) => {
      const { creditPolicies } = await import("@shared/schema/checkout");
      const rows = await db.select().from(creditPolicies).where(eq(creditPolicies.isActive, true)).limit(50);
      res.json({ ok: true, policies: rows });
    }),
  );

  app.get(
    "/api/admin/checkout-attempts",
    asyncHandler(async (req: Request, res: Response) => {
      const { checkoutAttempts } = await import("@shared/schema/checkout");
      const kind = (req.query.kind as string) || null;
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const rows = kind
        ? await db.execute(sql`
            SELECT * FROM checkout_attempts
             WHERE attempt_kind = ${kind} AND created_at > ${since}
             ORDER BY created_at DESC LIMIT 100
          `)
        : await db.execute(sql`
            SELECT * FROM checkout_attempts
             WHERE created_at > ${since}
             ORDER BY created_at DESC LIMIT 100
          `);
      res.json({ ok: true, attempts: rows.rows });
    }),
  );

  // Task #1758 — utvidet pending-tracking-endepunkt: joiner mot orders så
  // admin kan se score, kunde-kontekst og order-status pr. event uten
  // ekstra rundtur. Støtter filtre på kanal (event_kind), score-bånd, alder
  // og status.
  app.get(
    "/api/admin/pending-tracking",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      // Task #1758 — utvidet med filtere (status, eventKind, channel,
      // scoreMin/Max, ageDaysMax, frontId) + ordre-kontekst.
      const status = (req.query.status as string) || null;
      const kind = (req.query.eventKind as string) || null;
      const channel = (req.query.channel as string) || null;
      const frontId = (req.query.frontId as string) || null;
      const scoreMin = req.query.scoreMin ? Number(req.query.scoreMin) : null;
      const scoreMax = req.query.scoreMax ? Number(req.query.scoreMax) : null;
      const ageDaysMax = req.query.ageDaysMax ? Number(req.query.ageDaysMax) : null;
      const limit = Math.min(Number(req.query.limit) || 100, 500);
      const safe = (v: string) => v.replace(/'/g, "");
      const filters: string[] = [];
      if (status) filters.push(`q.status = '${safe(status)}'`);
      if (kind) filters.push(`q.event_kind = '${safe(kind)}'`);
      if (channel) {
        // map channel-key tilbake til event_kind-aliaser
        const map: Record<string, string[]> = {
          meta_capi: ["purchase_capi", "purchase_pixel"],
          google_ec: ["purchase_gads", "google_ec"],
          tiktok_capi: ["purchase_tiktok", "purchase_tt", "tiktok_capi"],
          ga4: ["purchase_ga4", "ga4"],
        };
        const kinds = (map[channel] ?? []).map((k) => `'${safe(k)}'`).join(",");
        if (kinds) filters.push(`q.event_kind IN (${kinds})`);
      }
      if (frontId) filters.push(`o.front_id = '${safe(frontId)}'`);
      if (scoreMin != null && Number.isFinite(scoreMin)) filters.push(`o.fraud_score >= ${Math.floor(scoreMin)}`);
      if (scoreMax != null && Number.isFinite(scoreMax)) filters.push(`o.fraud_score <= ${Math.floor(scoreMax)}`);
      if (ageDaysMax != null && Number.isFinite(ageDaysMax) && ageDaysMax > 0) {
        filters.push(`q.created_at > NOW() - INTERVAL '${Math.floor(ageDaysMax)} days'`);
      }
      const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
      const rows = await db.execute(sql.raw(`
        SELECT q.id, q.order_id AS "orderId", q.event_kind AS "eventKind", q.status,
               q.attempt_count AS "attempts", q.last_error AS "lastError",
               q.created_at AS "createdAt", q.original_event_time AS "originalEventTime",
               q.fired_at AS "firedAt",
               o.fraud_score AS "fraudScore", o.composite_fraud_score AS "compositeScore",
               o.tracking_gate_status AS "trackingGateStatus",
               o.first_name AS "firstName", o.last_name AS "lastName",
               o.order_value AS "orderValue", o.fraud_score AS "fraudScore",
               o.tracking_gate_status AS "gateStatus", o.status AS "orderStatus",
               o.front_id AS "frontId"
          FROM pending_tracking_queue q
          LEFT JOIN orders o ON o.id = q.order_id
         WHERE (${channel}::text = '' OR q.event_kind = ${channel})
           AND (${status}::text = '' OR q.status = ${status})
           AND (${ageHours}::int = 0 OR q.created_at >= NOW() - (${ageHours} || ' hours')::interval)
           AND (
             ${scoreBand}::text = '' OR
             (${scoreBand} = 'low'  AND o.fraud_score BETWEEN 61 AND 75) OR
             (${scoreBand} = 'mid'  AND o.fraud_score BETWEEN 76 AND 90) OR
             (${scoreBand} = 'high' AND o.fraud_score >= 91)
           )
         ORDER BY q.created_at DESC LIMIT 200
      `));
      res.json({ ok: true, queue: rows.rows });
    }),
  );

  // Task #1758-fix — separat audit-feed fra discarded_tracking_log
  // (ikke pending_tracking_queue.status='discarded'). Disse representerer
  // events som ble forkastet av firewall og er audit-grade evidence.
  app.get(
    "/api/admin/discarded-tracking",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const kind = (req.query.eventKind as string) || null;
      const reason = (req.query.reason as string) || null;
      const channel = (req.query.channel as string) || null;
      const frontId = (req.query.frontId as string) || null;
      const ageDaysMax = req.query.ageDaysMax ? Number(req.query.ageDaysMax) : 30;
      const limit = Math.min(Number(req.query.limit) || 100, 500);
      const safe = (v: string) => v.replace(/'/g, "");
      const filters: string[] = [];
      if (kind) filters.push(`d.event_kind = '${safe(kind)}'`);
      if (reason) filters.push(`d.reason = '${safe(reason)}'`);
      if (channel) {
        const map: Record<string, string[]> = {
          meta_capi: ["purchase_capi", "purchase_pixel"],
          google_ec: ["purchase_gads", "google_ec"],
          tiktok_capi: ["purchase_tiktok", "purchase_tt", "tiktok_capi"],
          ga4: ["purchase_ga4", "ga4"],
        };
        const kinds = (map[channel] ?? []).map((k) => `'${safe(k)}'`).join(",");
        if (kinds) filters.push(`d.event_kind IN (${kinds})`);
      }
      if (frontId) filters.push(`o.front_id = '${safe(frontId)}'`);
      if (ageDaysMax != null && Number.isFinite(ageDaysMax) && ageDaysMax > 0) {
        filters.push(`d.created_at > NOW() - INTERVAL '${Math.floor(ageDaysMax)} days'`);
      }
      const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
      const rows = await db.execute(sql.raw(`
        SELECT d.id, d.order_id AS "orderId", d.event_kind AS "eventKind",
               d.reason, d.rejected_by AS "rejectedBy", d.created_at AS "createdAt",
               o.fraud_score AS "fraudScore", o.front_id AS "frontId",
               o.first_name AS "firstName", o.last_name AS "lastName"
          FROM discarded_tracking_log d
          LEFT JOIN orders o ON o.id = d.order_id
          ${where}
         ORDER BY d.created_at DESC LIMIT ${limit}
      `));
      res.json({ ok: true, log: rows.rows });
    }),
  );

  // Task #1758 — bulk-handling på pending_tracking_queue
  app.post(
    "/api/admin/pending-tracking/bulk",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const orderIds = Array.isArray(req.body?.orderIds) ? (req.body.orderIds as string[]) : [];
      const action = String(req.body?.action ?? "");
      if (!["approve", "reject"].includes(action) || orderIds.length === 0) {
        return res.status(400).json({ ok: false, message: "ugyldig request" });
      }
      const adminId = (req as Request & { user?: { email?: string } }).user?.email ?? "admin";
      const reason = String(req.body?.reason ?? `bulk_${action}`);
      let count = 0;
      for (const id of orderIds.slice(0, 200)) {
        if (action === "approve") {
          await approveOrderTracking(id, adminId);
        } else {
          await rejectOrderTracking(id, adminId, reason);
        }
        count++;
      }
      res.json({ ok: true, count });
    }),
  );

  // Task #1758 — fraud-decisions: audit + ML-feedback
  app.post(
    "/api/admin/orders/:id/fraud-decision",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const orderId = req.params.id;
      const action = String(req.body?.action ?? "");
      const reason = String(req.body?.reason ?? "");
      if (!["approve", "reject", "escalate"].includes(action)) {
        return res.status(400).json({ ok: false, message: "ugyldig action" });
      }
      const adminId = (req as Request & { user?: { email?: string } }).user?.email ?? "admin";

      const orderRows = await db.execute(sql`
        SELECT id, status, fraud_score AS "fraudScore", customer_id AS "customerId"
          FROM orders WHERE id = ${orderId} LIMIT 1
      `);
      const order = orderRows.rows[0] as { id: string; status: string; fraudScore: number | null; customerId: string | null } | undefined;
      if (!order) return res.status(404).json({ ok: false, message: "ordre ikke funnet" });

      const oldStatus = order.status;
      let newStatus = oldStatus;

      // Task #1758 — TRULY ATOMIC: ordre-status-update + fraud_decisions
      // audit-insert + analyst_labels ML-feedback + tracking-gate-effekt
      // (orders.tracking_gate_status + pending_tracking_queue +
      // discarded_tracking_log) i én transaksjon. Hvis noen del feiler
      // ruller alt tilbake — gate kan ikke ende i inkonsistent tilstand
      // i forhold til ordre-status.
      const { fraudDecisions, analystLabels } = await import("@shared/schema/behavioral");
      const rejectReason = reason || "manual_admin_reject";
      try {
        await db.transaction(async (tx) => {
          if (action === "approve") {
            newStatus = "pending";
            await tx.execute(sql`UPDATE orders SET status = 'pending', tracking_gate_status = 'approved', tracking_approved_by = ${adminId} WHERE id = ${orderId}`);
            // queued events markeres klare for flush
            await tx.execute(sql`UPDATE pending_tracking_queue SET status = 'queued' WHERE order_id = ${orderId} AND status = 'queued'`);
          } else if (action === "reject") {
            newStatus = "fraud_held";
            await tx.execute(sql`UPDATE orders SET status = 'fraud_held', tracking_gate_status = 'rejected', tracking_approved_by = ${adminId} WHERE id = ${orderId}`);
            // alle queued events arkiveres som discarded
            await tx.execute(sql`
              INSERT INTO discarded_tracking_log (order_id, event_kind, payload, reason, rejected_by)
              SELECT order_id, event_kind, payload, ${rejectReason}, ${adminId}
                FROM pending_tracking_queue
               WHERE order_id = ${orderId} AND status = 'queued'
            `);
            await tx.execute(sql`UPDATE pending_tracking_queue SET status = 'discarded' WHERE order_id = ${orderId} AND status = 'queued'`);
          } else if (action === "escalate") {
            newStatus = "review";
            await tx.execute(sql`UPDATE orders SET status = 'review' WHERE id = ${orderId}`);
          }

          await tx.insert(fraudDecisions).values({
            orderId,
            adminId,
            action: action as "approve" | "reject" | "escalate",
            oldStatus,
            newStatus,
            reason: reason || null,
            scoreAtTime: order.fraudScore ?? null,
          });

          // Spec: behavioral-label-feedback for ML-retraining.
          const labelValue = action === "approve" ? "safe" : action === "reject" ? "fraud" : null;
          if (labelValue) {
            await tx.insert(analystLabels).values({
              referenceKind: "order",
              referenceId: orderId,
              label: labelValue,
              reason: "admin_override",
              labeledBy: adminId,
            });
          }
        });
      } catch (err) {
        logger.error("FraudDecision", "transaction failed", { orderId, error: err instanceof Error ? err.message : String(err) });
        return res.status(500).json({ ok: false, message: "transaction_failed" });
      }

      res.json({ ok: true, oldStatus, newStatus });
    }),
  );

  // Task #1758 — fraud-config (terskler + regler + firewall-channels +
  // auto-discard). Per-front via ?frontId=... (faller tilbake til global).
  app.get(
    "/api/admin/fraud/config",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const { getFraudThresholds, getFraudRules, getFirewallChannels, getAutoDiscard } = await import("../services/fraud-config");
      const frontId = (req.query.frontId as string) || null;
      const [thresholds, rules, channels, autoDiscard] = await Promise.all([
        getFraudThresholds(frontId), getFraudRules(frontId), getFirewallChannels(frontId), getAutoDiscard(frontId),
      ]);
      res.json({ ok: true, frontId, thresholds, rules, channels, autoDiscard });
    }),
  );
  app.put(
    "/api/admin/fraud/config",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const { setFraudThresholds, setFraudRules, setFirewallChannels, setAutoDiscard } = await import("../services/fraud-config");
      const frontId = (req.query.frontId as string) || (req.body?.frontId as string) || null;
      const out: Record<string, unknown> = { ok: true, frontId };
      if (req.body?.thresholds) out.thresholds = await setFraudThresholds(req.body.thresholds, frontId);
      if (Array.isArray(req.body?.rules)) out.rules = await setFraudRules(req.body.rules, frontId);
      if (req.body?.channels) out.channels = await setFirewallChannels(req.body.channels, frontId);
      if (req.body?.autoDiscard) out.autoDiscard = await setAutoDiscard(req.body.autoDiscard, frontId);
      res.json(out);
    }),
  );

  // Task #1758 — Eksporter-rapport: CSV med pending-tracking + decisions
  app.get(
    "/api/admin/fraud/export.csv",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
      const queue = await db.execute(sql`
        SELECT q.id, q.order_id, q.event_kind, q.status, q.attempt_count,
               q.created_at, q.fired_at, o.fraud_score, o.tracking_gate_status
          FROM pending_tracking_queue q
          LEFT JOIN orders o ON o.id = q.order_id
         WHERE q.created_at > NOW() - (${days}::int || ' days')::interval
         ORDER BY q.created_at DESC LIMIT 5000
      `);
      // Task #1758-fix — multi-section CSV: tracking-queue + fraud_decisions
      // for siste N dager (review-feedback: full svindel-rapport).
      const decisions = await db.execute(sql`
        SELECT id, order_id, admin_id, action, reason, score_at_time, created_at
          FROM fraud_decisions
         WHERE created_at > NOW() - (${days}::int || ' days')::interval
         ORDER BY created_at DESC LIMIT 5000
      `).catch(() => ({ rows: [] as Record<string, unknown>[] }));

      const csvCell = (v: unknown): string => {
        if (v == null) return "";
        const s = String(v).replace(/"/g, '""');
        return /[,"\n]/.test(s) ? `"${s}"` : s;
      };
      const lines: string[] = [];
      lines.push(`# section: tracking_queue (${days}d)`);
      lines.push("id,order_id,event_kind,status,attempts,created_at,fired_at,fraud_score,gate_status");
      for (const r of queue.rows) {
        const row = r as Record<string, unknown>;
        lines.push(["id","order_id","event_kind","status","attempt_count","created_at","fired_at","fraud_score","tracking_gate_status"].map((c) => csvCell(row[c])).join(","));
      }
      lines.push("");
      lines.push(`# section: fraud_decisions (${days}d)`);
      lines.push("id,order_id,admin_id,action,reason,score_at_time,created_at");
      for (const r of decisions.rows) {
        const row = r as Record<string, unknown>;
        lines.push(["id","order_id","admin_id","action","reason","score_at_time","created_at"].map((c) => csvCell(row[c])).join(","));
      }
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="fraud-rapport-${days}d.csv"`);
      res.send(lines.join("\n"));
    }),
  );

  // Task #1758 — KPI for SvindelSenter
  app.get(
    "/api/admin/fraud/kpi",
    requireAdmin,
    asyncHandler(async (_req: Request, res: Response) => {
      const queue = await db.execute(sql`
        SELECT
          COUNT(*) FILTER (WHERE status = 'queued')   AS queued,
          COUNT(*) FILTER (WHERE status = 'fired')    AS fired,
          COUNT(*) FILTER (WHERE status = 'discarded') AS discarded
          FROM pending_tracking_queue
         WHERE created_at > NOW() - INTERVAL '30 days'
      `);
      const decisions = await db.execute(sql`
        SELECT
          COUNT(*) FILTER (WHERE action = 'approve') AS approves,
          COUNT(*) FILTER (WHERE action = 'reject')  AS rejects
          FROM fraud_decisions
         WHERE created_at > NOW() - INTERVAL '30 days'
      `).catch(() => ({ rows: [{ approves: 0, rejects: 0 }] }));
      const series = await db.execute(sql`
        SELECT date_trunc('day', created_at) AS d,
               COUNT(*) FILTER (WHERE status = 'queued') AS queued,
               COUNT(*) FILTER (WHERE status = 'discarded') AS discarded
          FROM pending_tracking_queue
         WHERE created_at > NOW() - INTERVAL '14 days'
         GROUP BY 1 ORDER BY 1 ASC
      `);
      const q = queue.rows[0] as { queued: string; fired: string; discarded: string };
      const d = decisions.rows[0] as { approves: string; rejects: string };
      const approves = Number(d.approves || 0);
      const rejects = Number(d.rejects || 0);
      const falsePositiveRate = approves + rejects > 0 ? Math.round((approves / (approves + rejects)) * 1000) / 10 : 0;
      res.json({
        ok: true,
        queued: Number(q.queued || 0),
        fired: Number(q.fired || 0),
        discarded: Number(q.discarded || 0),
        approves,
        rejects,
        falsePositiveRate,
        sparkline: series.rows.map((r) => {
          const row = r as { d: string; queued: string; discarded: string };
          return { d: row.d, queued: Number(row.queued || 0), discarded: Number(row.discarded || 0) };
        }),
      });
    }),
  );

  // Task #1758 — bulk-decision for kø-handtering.
  app.post(
    "/api/admin/fraud-decisions/bulk",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const body = z.object({
        orderIds: z.array(z.string()).min(1).max(100),
        action: z.enum(FRAUD_DECISION_ACTIONS),
        reason: z.string().max(500).optional(),
      }).parse(req.body ?? {});
      const adminId = (req as Request & { user?: { email?: string } }).user?.email ?? "admin";
      let processed = 0;
      let failed = 0;
      for (const orderId of body.orderIds) {
        try {
          if (body.action === "approve") {
            await approveOrderTracking(orderId, adminId);
            await db.execute(sql`
              UPDATE orders SET status = 'processing'
               WHERE id = ${orderId} AND status IN ('fraud_held','review')
            `);
          } else if (body.action === "reject") {
            await rejectOrderTracking(orderId, adminId, body.reason ?? "bulk_reject");
            await db.execute(sql`UPDATE orders SET status = 'fraud_held' WHERE id = ${orderId}`);
          }
          await db.insert(fraudDecisions).values({
            orderId,
            action: body.action,
            reason: body.reason ?? "bulk",
            adminId,
            newGateStatus: body.action === "approve" ? "approved" : body.action === "reject" ? "rejected" : null,
          });
          // Task #1758 — feedback-løkke: oppdater behavioral_profiles.manual_label
          // også for bulk-handlinger (ellers lærer ikke ML-modellen).
          if (body.action === "approve" || body.action === "reject") {
            const visitorRows = await db.execute(sql`
              SELECT visitor_id AS "visitorId" FROM orders WHERE id = ${orderId} LIMIT 1
            `);
            const vid = (visitorRows.rows[0] as { visitorId: string | null } | undefined)?.visitorId;
            if (vid) {
              const label = body.action === "approve" ? "confirmed_safe" : "confirmed_fraud";
              await db.execute(sql`
                UPDATE behavioral_profiles
                   SET manual_label = ${label}, updated_at = NOW()
                 WHERE visitor_id = ${vid}
              `);
            }
          }
          processed++;
        } catch {
          failed++;
        }
      }
      res.json({ ok: true, processed, failed });
    }),
  );

  // Task #1758 — fraud-decisions historikk pr. ordre.
  app.get(
    "/api/admin/orders/:id/fraud-decisions",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const rows = await db.execute(sql`
        SELECT * FROM fraud_decisions WHERE order_id = ${req.params.id}
         ORDER BY created_at DESC LIMIT 50
      `);
      res.json({ ok: true, decisions: rows.rows });
    }),
  );

  // Task #1758 — terskel-konfig.
  app.get(
    "/api/admin/fraud-thresholds",
    requireAdmin,
    asyncHandler(async (_req: Request, res: Response) => {
      res.json({ ok: true, thresholds: await getFraudThresholds() });
    }),
  );
  app.patch(
    "/api/admin/fraud-thresholds",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const body = z.object({
        reviewBandMin: z.number().int().min(1).max(99),
        finalBlockScore: z.number().int().min(2).max(100),
      }).parse(req.body ?? {});
      const adminId = (req as Request & { user?: { email?: string } }).user?.email ?? "admin";
      const next = await setFraudThresholds(body, adminId);
      res.json({ ok: true, thresholds: next });
    }),
  );

  // Task #1758 — fraud-rules.
  app.get(
    "/api/admin/fraud-rules",
    requireAdmin,
    asyncHandler(async (_req: Request, res: Response) => {
      res.json({ ok: true, ...(await getFraudRules()) });
    }),
  );
  app.patch(
    "/api/admin/fraud-rules/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const body = z.object({ enabled: z.boolean() }).parse(req.body ?? {});
      const adminId = (req as Request & { user?: { email?: string } }).user?.email ?? "admin";
      try {
        const next = await setFraudRule(req.params.id, body.enabled, adminId);
        res.json({ ok: true, ...next });
      } catch (err) {
        res.status(400).json({ ok: false, message: err instanceof Error ? err.message : "ukjent feil" });
      }
    }),
  );
  app.post(
    "/api/admin/fraud-rules",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const body = fraudRuleSchema.parse(req.body ?? {});
      const adminId = (req as Request & { user?: { email?: string } }).user?.email ?? "admin";
      const next = await upsertFraudRule(body, adminId);
      res.json({ ok: true, ...next });
    }),
  );

  // Task #1758 — tracking-firewall-kanaler.
  app.get(
    "/api/admin/tracking-firewall-channels",
    requireAdmin,
    asyncHandler(async (_req: Request, res: Response) => {
      res.json({ ok: true, ...(await getTrackingFirewallChannels()) });
    }),
  );
  app.patch(
    "/api/admin/tracking-firewall-channels",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const body = z.object({
        channels: z.object({
          meta: z.boolean(),
          google: z.boolean(),
          tiktok: z.boolean(),
          ga4: z.boolean(),
        }),
        autoDiscardAfterDays: z.number().int().min(1).max(90),
      }).parse(req.body ?? {});
      const adminId = (req as Request & { user?: { email?: string } }).user?.email ?? "admin";
      const next = await setTrackingFirewallChannels(body, adminId);
      res.json({ ok: true, ...next });
    }),
  );

  // Task #1758 — CSV-eksport av risiko-kø + decisions siste N dager.
  app.get(
    "/api/admin/fraud/export.csv",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const days = Math.max(1, Math.min(90, Number(req.query.days ?? 30)));
      const rows = await db.execute(sql`
        SELECT o.id AS "orderId", o.created_at AS "createdAt", o.fraud_score AS "score",
               o.status, o.tracking_gate_status AS "gateStatus", o.order_value AS "orderValue",
               o.first_name AS "firstName", o.last_name AS "lastName", o.email,
               o.fraud_flags AS "flags",
               (SELECT action FROM fraud_decisions
                 WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1) AS "lastDecision"
          FROM orders o
         WHERE (o.fraud_score >= 50 OR o.status = 'fraud_held')
           AND o.created_at >= NOW() - (${days} || ' days')::interval
         ORDER BY o.created_at DESC LIMIT 5000
      `);
      const header = "orderId,createdAt,score,status,gateStatus,orderValueOre,firstName,lastName,email,flags,lastDecision\n";
      const csvBody = (rows.rows as Record<string, unknown>[])
        .map((r) =>
          [
            r.orderId, r.createdAt, r.score ?? "", r.status, r.gateStatus, r.orderValue ?? "",
            r.firstName ?? "", r.lastName ?? "", r.email ?? "",
            String(r.flags ?? "").replace(/[\r\n,;]/g, " "),
            r.lastDecision ?? "",
          ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","),
        )
        .join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="fraud-report-${days}d.csv"`);
      res.send(header + csvBody + "\n");
    }),
  );

  app.get(
    "/api/admin/phone-blacklist",
    asyncHandler(async (_req: Request, res: Response) => {
      const { phoneBlacklist } = await import("@shared/schema/checkout");
      const rows = await db.select().from(phoneBlacklist).where(eq(phoneBlacklist.isActive, true)).limit(200);
      res.json({ ok: true, entries: rows });
    }),
  );

  app.post(
    "/api/admin/phone-blacklist",
    asyncHandler(async (req: Request, res: Response) => {
      const { phoneBlacklist } = await import("@shared/schema/checkout");
      const { normalizePhone } = await import("../checkout/normalize");
      const phone = normalizePhone(String((req.body?.phone as string) ?? ""));
      const reason = String((req.body?.reason as string) ?? "manual_admin_block");
      if (!phone) {
        res.status(400).json({ ok: false, message: "ugyldig telefonnummer" });
        return;
      }
      const adminId = (req as Request & { user?: { email?: string } }).user?.email ?? "admin";
      await db.insert(phoneBlacklist).values({
        phone,
        reason,
        addedBy: adminId,
        isActive: true,
      }).onConflictDoNothing();
      res.json({ ok: true, phone });
    }),
  );

  logger.info("Routes", "Checkout routes registered (Task #225)");
}
