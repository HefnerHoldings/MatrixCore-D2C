// Task #226 (T5) — Stripe webhook + PSP-session + refusjon-endepunkter.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import Stripe from "stripe";
import { db } from "../db";
import { eq, and, desc } from "drizzle-orm";
import { payments, paymentProviders } from "@shared/schema/payments";
import { orders } from "@shared/schema/orders";
import { resolveProvider, getPublishableKey } from "../services/payments/registry";
import { handleStripeEvent } from "../services/payments/stripe-webhook-handler";
import { PaymentProviderError } from "../services/payments/payment-provider";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { asyncHandler } from "./shared";

const TAG = "PaymentsRoutes";

export function registerPaymentRoutes(app: Express): void {
  // ===================================================================
  // Webhook — Stripe pinger oss her. URL: /api/webhooks/stripe/:frontId
  // (frontId kan være "default" for system-default).
  // ===================================================================
  app.post(
    "/api/webhooks/stripe/:frontId",
    asyncHandler(async (req: Request, res: Response) => {
      const frontIdParam = req.params.frontId;
      const frontId = frontIdParam === "default" ? null : frontIdParam;
      const signature = req.headers["stripe-signature"] as string | undefined;
      if (!signature) {
        res.status(400).json({ ok: false, error: "missing stripe-signature header" });
        return;
      }

      let provider;
      try {
        provider = await resolveProvider(frontId, "stripe");
      } catch (err: unknown) {
        const code = err instanceof PaymentProviderError ? err.code : "unknown";
        logger.error(TAG, `webhook resolve failed`, { frontId, code, error: String(err) });
        res.status(503).json({ ok: false, error: code });
        return;
      }

      // rawBody ble lagret av JSON-middleware i server/index.ts
      const rawBody = req.rawBody as Buffer | string | undefined;
      if (!rawBody) {
        res.status(400).json({ ok: false, error: "raw body unavailable" });
        return;
      }

      let verified;
      try {
        verified = provider.verifyWebhook(rawBody, signature);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(TAG, `webhook signature failed`, { frontId, error: msg });
        res.status(400).json({ ok: false, error: "signature_invalid" });
        return;
      }

      const event = verified.data as Stripe.Event;
      const result = await handleStripeEvent(event, frontId);
      if (!result.ok) {
        // 5xx → Stripe retrier
        res.status(500).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, deduped: result.deduped, eventType: result.eventType });
    }),
  );

  // ===================================================================
  // POST /api/checkout/psp-session — opprett PaymentIntent eller
  // Checkout-redirect for en eksisterende ordre. Brukes når
  // CheckoutPipeline returnerte requirePsp:true, eller når kunden
  // initielt valgte stripe.
  // ===================================================================
  const pspSessionSchema = z.object({
    orderId: z.string(),
    mode: z.enum(["intent", "redirect"]).default("intent"),
    successUrl: z.string().url().optional(),
    cancelUrl: z.string().url().optional(),
  });
  app.post(
    "/api/checkout/psp-session",
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = pspSessionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message ?? "invalid" });
        return;
      }
      const [order] = await db.select().from(orders).where(eq(orders.id, parsed.data.orderId)).limit(1);
      if (!order) {
        res.status(404).json({ ok: false, error: "order_not_found" });
        return;
      }

      try {
        const provider = await resolveProvider(order.frontId ?? null, "stripe");
        const amount = Number(order.orderValue ?? 0);
        if (amount <= 0) {
          res.status(400).json({ ok: false, error: "invalid_amount" });
          return;
        }
        const customer = {
          customerId: order.customerId,
          email: order.email,
          name: [order.firstName, order.lastName].filter(Boolean).join(" ") || null,
          phone: order.phone,
        };

        if (parsed.data.mode === "redirect") {
          const session = await provider.createCheckoutSession({
            orderId: order.id,
            amount,
            currency: order.currency ?? "NOK",
            customer,
            successUrl: parsed.data.successUrl ?? `${req.protocol}://${req.get("host")}/checkout/success?orderId=${order.id}`,
            cancelUrl: parsed.data.cancelUrl ?? `${req.protocol}://${req.get("host")}/checkout/cancelled?orderId=${order.id}`,
            description: `Ordre ${order.id}`,
          });
          res.json({
            ok: true,
            mode: "redirect",
            paymentId: session.paymentId,
            redirectUrl: session.redirectUrl,
            sessionId: session.providerCheckoutSessionId,
          });
          return;
        }

        const intent = await provider.createPaymentIntent({
          orderId: order.id,
          amount,
          currency: order.currency ?? "NOK",
          customer,
          description: `Ordre ${order.id}`,
        });
        const publishableKey = await getPublishableKey(order.frontId ?? null, "stripe");
        res.json({
          ok: true,
          mode: "intent",
          paymentId: intent.paymentId,
          paymentIntentId: intent.providerPaymentIntentId,
          clientSecret: intent.clientSecret,
          publishableKey,
          status: intent.status,
        });
      } catch (err: unknown) {
        if (err instanceof PaymentProviderError) {
          res.status(err.httpStatus).json({ ok: false, error: err.code, message: err.message });
          return;
        }
        logger.error(TAG, `psp-session failed`, { error: String(err) });
        res.status(500).json({ ok: false, error: "internal" });
      }
    }),
  );

  // ===================================================================
  // GET /api/checkout/psp-config?frontId= — gi klienten publishable-key
  // og hvilke PSP-er som er konfigurert.
  // ===================================================================
  app.get(
    "/api/checkout/psp-config",
    asyncHandler(async (req: Request, res: Response) => {
      const frontId = (req.query.frontId as string) || req.front?.front?.id || null;
      const publishableKey = await getPublishableKey(frontId, "stripe").catch(() => null);
      res.json({
        ok: true,
        frontId,
        stripe: { configured: Boolean(publishableKey), publishableKey },
      });
    }),
  );

  // ===================================================================
  // POST /api/admin/orders/:id/refund — full eller delvis refusjon.
  // ===================================================================
  const refundSchema = z.object({
    amount: z.number().int().positive().optional(),
    reason: z.enum(["duplicate", "fraudulent", "requested_by_customer", "other"]).optional(),
  });
  app.post(
    "/api/admin/orders/:id/refund",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = refundSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message ?? "invalid" });
        return;
      }
      const orderId = req.params.id;
      // Velg siste suksessrike payment for ordren.
      const [payment] = await db.select().from(payments).where(
        and(eq(payments.orderId, orderId)),
      ).orderBy(desc(payments.createdAt)).limit(1);
      if (!payment) {
        res.status(404).json({ ok: false, error: "no_payment" });
        return;
      }
      if (payment.status !== "succeeded" && payment.status !== "partially_refunded") {
        res.status(400).json({ ok: false, error: `payment_status_${payment.status}` });
        return;
      }
      try {
        const provider = await resolveProvider(payment.frontId ?? null, payment.provider);
        const result = await provider.refund({
          paymentId: payment.id,
          amount: parsed.data.amount,
          reason: parsed.data.reason,
        });
        res.json({ ok: true, refund: result });
      } catch (err: unknown) {
        if (err instanceof PaymentProviderError) {
          res.status(err.httpStatus).json({ ok: false, error: err.code, message: err.message });
          return;
        }
        logger.error(TAG, `refund failed`, { orderId, error: String(err) });
        res.status(500).json({ ok: false, error: "internal" });
      }
    }),
  );

  // ===================================================================
  // GET /api/admin/payments/:id — detaljvisning
  // ===================================================================
  app.get(
    "/api/admin/payments/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const [row] = await db.select().from(payments).where(eq(payments.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ ok: false }); return; }
      res.json({ ok: true, payment: row });
    }),
  );

  // ===================================================================
  // GET /api/admin/payments?orderId=&frontId=&status=
  // ===================================================================
  app.get(
    "/api/admin/payments",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const orderId = req.query.orderId as string | undefined;
      const frontId = req.query.frontId as string | undefined;
      const status = req.query.status as string | undefined;
      const provider = req.query.provider as string | undefined;
      const limitRaw = parseInt((req.query.limit as string) ?? "200", 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 500) : 200;
      const conds = [] as ReturnType<typeof eq>[];
      if (orderId) conds.push(eq(payments.orderId, orderId));
      if (frontId) conds.push(eq(payments.frontId, frontId));
      if (status) conds.push(eq(payments.status, status));
      if (provider) conds.push(eq(payments.provider, provider));
      const rows = await db.select().from(payments)
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(payments.createdAt))
        .limit(limit);
      res.json({ ok: true, payments: rows });
    }),
  );

  // ===================================================================
  // PSP-konfig admin: liste, opprett, oppdater, slett, test-ping.
  // ===================================================================
  const upsertProviderSchema = z.object({
    id: z.string().optional(),
    frontId: z.string().nullable().optional(),
    provider: z.string().default("stripe"),
    mode: z.enum(["test", "live"]).default("test"),
    accountLabel: z.string().optional().nullable(),
    publishableKey: z.string().optional().nullable(),
    secretKey: z.string().optional().nullable(),
    webhookSecret: z.string().optional().nullable(),
    markets: z.array(z.string()).default([]),
    isActive: z.boolean().default(true),
  });

  function maskedView(row: typeof paymentProviders.$inferSelect) {
    return {
      id: row.id,
      frontId: row.frontId,
      provider: row.provider,
      mode: row.mode,
      accountLabel: row.accountLabel,
      publishableKey: row.publishableKey,
      secretKeyLast4: row.secretKey ? `••••${row.secretKey.slice(-4)}` : null,
      webhookSecretLast4: row.webhookSecret ? `••••${row.webhookSecret.slice(-4)}` : null,
      markets: row.markets ?? [],
      isActive: row.isActive,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  app.get("/api/admin/payment-providers", requireAdmin, asyncHandler(async (req, res) => {
    const provider = req.query.provider as string | undefined;
    const rows = await db.select().from(paymentProviders).where(
      provider ? eq(paymentProviders.provider, provider) : undefined,
    );
    res.json({ ok: true, providers: rows.map(maskedView) });
  }));

  app.post("/api/admin/payment-providers", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = upsertProviderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message ?? "invalid" });
      return;
    }
    const { id, ...values } = parsed.data;
    const normFrontId = values.frontId ?? null;

    if (id) {
      // Update — bevar eksisterende secrets hvis ikke oppgitt
      const [existing] = await db.select().from(paymentProviders).where(eq(paymentProviders.id, id)).limit(1);
      if (!existing) { res.status(404).json({ ok: false, error: "not_found" }); return; }
      const updated = await db.update(paymentProviders).set({
        frontId: normFrontId,
        provider: values.provider,
        mode: values.mode,
        accountLabel: values.accountLabel ?? existing.accountLabel,
        publishableKey: values.publishableKey ?? existing.publishableKey,
        secretKey: values.secretKey || existing.secretKey,
        webhookSecret: values.webhookSecret || existing.webhookSecret,
        markets: values.markets,
        isActive: values.isActive,
        updatedAt: new Date(),
      }).where(eq(paymentProviders.id, id)).returning();
      const { clearProviderCache } = await import("../services/payments/registry");
      clearProviderCache(normFrontId, values.provider);
      res.json({ ok: true, provider: maskedView(updated[0]) });
      return;
    }

    if (!values.secretKey || !values.webhookSecret) {
      res.status(400).json({ ok: false, error: "secretKey og webhookSecret er pålagt for nye konfig" });
      return;
    }

    try {
      const inserted = await db.insert(paymentProviders).values({
        frontId: normFrontId,
        provider: values.provider,
        mode: values.mode,
        accountLabel: values.accountLabel ?? null,
        publishableKey: values.publishableKey ?? null,
        secretKey: values.secretKey,
        webhookSecret: values.webhookSecret,
        markets: values.markets,
        isActive: values.isActive,
      }).returning();
      const { clearProviderCache } = await import("../services/payments/registry");
      clearProviderCache(normFrontId, values.provider);
      res.json({ ok: true, provider: maskedView(inserted[0]) });
    } catch (err: unknown) {
      const msg = String(err);
      if (msg.includes("payment_providers_front_provider_uq")) {
        res.status(409).json({ ok: false, error: "already_configured_for_front" });
        return;
      }
      throw err;
    }
  }));

  app.delete("/api/admin/payment-providers/:id", requireAdmin, asyncHandler(async (req, res) => {
    const [existing] = await db.select().from(paymentProviders).where(eq(paymentProviders.id, req.params.id)).limit(1);
    if (!existing) { res.status(404).json({ ok: false }); return; }
    await db.delete(paymentProviders).where(eq(paymentProviders.id, req.params.id));
    const { clearProviderCache } = await import("../services/payments/registry");
    clearProviderCache(existing.frontId ?? null, existing.provider);
    res.json({ ok: true });
  }));
}
