// Task #225 — sentral checkout-API.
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
import { lookupPhone, redactInternalPii } from "../services/phone-lookup";
import { checkoutVerifications } from "@shared/schema/checkout";
import { normalizePhone as normalizePhoneFn } from "../checkout/normalize";
import { createCheckout } from "../services/checkout-pipeline";
import { approveOrderTracking, rejectOrderTracking } from "../services/tracking-dispatcher";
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
  // Returnerer også et REDACTED nummer-oppslag (kun fornavn, ingen adresse/
  // by/postnummer fra intern kunde-DB). Den fulle PII-en (adresse osv.) blir
  // først eksponert etter at SMS-koden er bekreftet — se /sms/confirm.
  app.post(
    "/api/checkout/sms/request",
    asyncHandler(async (req: Request, res: Response) => {
      const { phone, orderDraftId } = req.body ?? {};
      const result = await requestVerificationCode({
        phone: String(phone ?? ""),
        orderDraftId: orderDraftId ?? null,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
      });
      if (!result.ok) {
        res.status(429).json({ ok: false, code: result.code, message: result.reason });
        return;
      }
      // Best-effort: legg på lookup samtidig så fronten kan vise
      // "Hei Kari!" uten et ekstra roundtrip. Feiler aldri SMS-svaret.
      let lookupPublic: Omit<Awaited<ReturnType<typeof lookupPhone>>, "lookedUpAt"> | null = null;
      try {
        const raw = await lookupPhone(String(phone ?? ""));
        const redacted = redactInternalPii(raw);
        const { lookedUpAt: _omit, ...publicView } = redacted;
        void _omit;
        lookupPublic = publicView;
      } catch {
        // ignor
      }
      res.json({
        ok: true,
        verificationId: result.verificationId,
        phoneMasked: result.phoneMasked,
        expiresInSec: result.expiresInSec,
        lookup: lookupPublic,
      });
    }),
  );

  // GET /api/checkout/phone-lookup?phone=...&verificationId=...
  //
  // Sikkerhets-gating:
  //   - `verificationId` er PÅKREVD og må eksistere i checkout_verifications
  //   - tlf-en i query må matche tlf-en på verifiseringen (normalisert)
  //   - intern kunde-PII (etternavn/adresse/by) avsløres KUN etter at
  //     verifiseringen står som "consumed" (SMS-koden er bekreftet)
  //
  // Uten disse gatene kan en angriper iterere tlf-numre for å scrape
  // intern kunde-DB-en eller tappe Twilio-kreditt.
  app.get(
    "/api/checkout/phone-lookup",
    asyncHandler(async (req: Request, res: Response) => {
      const phone = String(req.query.phone ?? "");
      const verificationId = String(req.query.verificationId ?? "");
      if (!phone || phone.length < 4) {
        res.status(400).json({ ok: false, code: "invalid_phone" });
        return;
      }
      if (!verificationId) {
        res.status(400).json({ ok: false, code: "verification_required" });
        return;
      }

      // Verifiser at verificationId eksisterer og matcher tlf-en
      const phoneN = normalizePhoneFn(phone);
      const rows = await db
        .select({ phone: checkoutVerifications.phone, status: checkoutVerifications.status })
        .from(checkoutVerifications)
        .where(eq(checkoutVerifications.id, verificationId))
        .limit(1);
      const verif = rows[0];
      if (!verif || verif.phone !== phoneN) {
        res.status(403).json({ ok: false, code: "verification_mismatch" });
        return;
      }

      const raw = await lookupPhone(phone);
      // Hvis SMS-koden ikke er bekreftet ennå, redacter vi PII (samme nivå
      // som /sms/request returnerer).
      const lookup = verif.status === "consumed" ? raw : redactInternalPii(raw);
      const { lookedUpAt: _omit, ...publicView } = lookup;
      void _omit;
      res.json({ ok: true, lookup: publicView });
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
      const outcome = await createCheckout(req.body, {
        ipAddress: ip,
        ipCountry,
        userAgent: req.headers["user-agent"] ?? null,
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
              basePrice: number;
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
                basePrice: serialized.plan.basePrice,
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
    asyncHandler(async (req: Request, res: Response) => {
      const adminId = (req as Request & { user?: { id?: string; email?: string } }).user?.email ?? "admin";
      await approveOrderTracking(req.params.id, adminId);
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/admin/orders/:id/tracking/reject",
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

  app.get(
    "/api/admin/pending-tracking",
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await db.execute(sql`
        SELECT id, order_id AS "orderId", event_kind AS "eventKind", status,
               attempt_count AS "attempts", last_error AS "lastError", created_at AS "createdAt"
          FROM pending_tracking_queue
         ORDER BY created_at DESC LIMIT 100
      `);
      res.json({ ok: true, queue: rows.rows });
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
