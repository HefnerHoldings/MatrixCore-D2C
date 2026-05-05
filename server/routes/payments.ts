// Task #226 (T5) — Stripe webhook + PSP-session + refusjon-endepunkter.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import Stripe from "stripe";
import { db } from "../db";
import { eq, and, desc } from "drizzle-orm";
import { payments, paymentProviders } from "@shared/schema/payments";
import { orders } from "@shared/schema/orders";
import { paymentEvents } from "@shared/schema/fronts";
import { decrementStockForOrder, restoreStockForOrder } from "../services/inventory-service";
import { issueInvoice, markInvoicePaid, creditInvoice } from "../services/billing/invoice-service";
import { fire as fireTracking } from "../services/tracking-dispatcher";
import { sql as drizzleSql } from "drizzle-orm";
import { resolveProvider, getPublishableKey, getProviderPublicConfig } from "../services/payments/registry";
import { handleStripeEvent } from "../services/payments/stripe-webhook-handler";
import { handleVippsEvent } from "../services/payments/vipps-webhook-handler";
import { handleVippsSenereEvent } from "../services/payments/vipps-senere-webhook-handler";
import { handleKlarnaEvent } from "../services/payments/klarna-webhook-handler";
import { KlarnaAdapter } from "../services/payments/klarna-adapter";
import { KustomAdapter } from "../services/payments/kustom-adapter";
import { PaymentProviderError } from "../services/payments/payment-provider";
import { resolveCheckoutProvider, recordCheckoutSuccess } from "../checkout/checkout-provider-resolver";
import { requireAdmin, userCanAccessFront, currentSessionFrontId } from "../auth";
import { logAdminAccess } from "../admin-audit";
import { logger } from "../logger";
import { asyncHandler } from "./shared";

const TAG = "PaymentsRoutes";

// Task #753 — Kustom event-dispatch (mirrors Vipps captured/failed/cancelled/refunded).
// Eksportert (Task #754) slik at integrasjonstestene kan asserte at suksess-
// grenen kaller `recordCheckoutSuccess(frontId, "kustom")` uten å booted hele
// HTTP-laget. Routen over (`/api/webhooks/kustom/:frontId`) er fortsatt
// eneste produksjons-caller — eksporten er kun for testbarhet.
export async function handleKustomEvent(
  eventType: string,
  sessionRef: string | null,
  merchantRef: string | null,
  eventAmount: number | null,
  frontId: string | null,
): Promise<{ handled: boolean }> {
  if (!sessionRef && !merchantRef) return { handled: false };
  // Kustom-webhooks kan identifisere ordren enten via session_id (vår
  // providerCheckoutSessionId) eller via merchant `reference` (vår
  // providerPaymentIntentId). Slå opp på begge for å være robust.
  const conditions = [];
  if (sessionRef) conditions.push(eq(payments.providerCheckoutSessionId, sessionRef));
  if (merchantRef) conditions.push(eq(payments.providerPaymentIntentId, merchantRef));
  const orExpr = conditions.length === 1 ? conditions[0] : drizzleSql`(${conditions[0]} OR ${conditions[1]})`;
  const [row] = await db.select().from(payments).where(
    and(eq(payments.provider, "kustom"), orExpr),
  ).limit(1);
  if (!row) {
    logger.info(TAG, `kustom event ${eventType} for ukjent ref session=${sessionRef} merchant=${merchantRef}`);
    return { handled: false };
  }
  const lookupRef = sessionRef ?? merchantRef ?? row.providerCheckoutSessionId ?? "";

  const isSuccess = eventType === "payment.succeeded" || eventType === "session.completed" || eventType === "payment.captured";
  const isFailed = eventType === "payment.failed";
  const isCancelled = eventType === "payment.cancelled" || eventType === "session.cancelled";
  const isRefunded = eventType === "payment.refunded" || eventType === "refund.succeeded";

  if (isSuccess) {
    const terminal = ["succeeded", "refunded", "partially_refunded", "failed", "cancelled"];
    if (terminal.includes(row.status)) return { handled: true };
    await db.update(payments).set({ status: "succeeded", updatedAt: new Date() }).where(eq(payments.id, row.id));
    try { await recordCheckoutSuccess(row.frontId ?? frontId, "kustom"); }
    catch (err: unknown) { logger.error(TAG, `recordCheckoutSuccess feilet`, { error: String(err) }); }
    if (!row.orderId) return { handled: true };

    await db.update(orders).set({
      paymentStatus: "paid",
      status: drizzleSql`CASE WHEN ${orders.status} IN ('pending', 'awaiting_payment') THEN 'paid' ELSE ${orders.status} END`,
    }).where(eq(orders.id, row.orderId));

    if (row.invoiceId) {
      try { await markInvoicePaid(row.invoiceId, Number(row.amount), `kustom:${lookupRef}`); }
      catch (err: unknown) { logger.error(TAG, `markInvoicePaid feilet`, { invoiceId: row.invoiceId, error: String(err) }); }
    } else {
      const [order] = await db.select({
        id: orders.id, deliveryMethod: orders.deliveryMethod,
      }).from(orders).where(eq(orders.id, row.orderId)).limit(1);
      if (order && (order.deliveryMethod ?? "portal_only") !== "email") {
        try {
          const issued = await issueInvoice(order.id);
          await db.update(payments).set({ invoiceId: issued.invoice.id, updatedAt: new Date() })
            .where(eq(payments.id, row.id));
          await markInvoicePaid(issued.invoice.id, Number(row.amount), `kustom:${lookupRef}`);
        } catch (err: unknown) {
          logger.error(TAG, `issueInvoice feilet`, { orderId: order.id, error: String(err) });
        }
      }
    }

    for (const eventKind of ["purchase_pixel", "purchase_capi"] as const) {
      try {
        await fireTracking({
          orderId: row.orderId,
          eventKind,
          payload: {
            orderId: row.orderId,
            amount: Number(row.amount),
            currency: row.currency,
            provider: "kustom",
            paymentIntentId: lookupRef,
          },
        });
      } catch (err: unknown) {
        logger.error(TAG, `tracking-dispatcher feilet`, { orderId: row.orderId, eventKind, error: String(err) });
      }
    }

    try { await decrementStockForOrder(row.orderId); }
    catch (err: unknown) { logger.error(TAG, `decrementStockForOrder feilet`, { orderId: row.orderId, error: String(err) }); }
    return { handled: true };
  }

  if (isFailed) {
    await db.update(payments).set({
      status: "failed",
      failureCode: "kustom_failed",
      failureMessage: eventType,
      updatedAt: new Date(),
    }).where(eq(payments.id, row.id));
    if (row.orderId) {
      await db.update(orders).set({ paymentStatus: "psp_failed" }).where(eq(orders.id, row.orderId));
    }
    return { handled: true };
  }

  if (isCancelled) {
    await db.update(payments).set({ status: "cancelled", updatedAt: new Date() }).where(eq(payments.id, row.id));
    return { handled: true };
  }

  if (isRefunded) {
    const refundAmount = eventAmount ?? Number(row.amount) - Number(row.refundedAmount);
    const newRefunded = Math.min(Number(row.refundedAmount) + refundAmount, Number(row.amount));
    const isFull = newRefunded >= Number(row.amount);
    await db.update(payments).set({
      refundedAmount: newRefunded,
      status: isFull ? "refunded" : "partially_refunded",
      updatedAt: new Date(),
    }).where(eq(payments.id, row.id));
    if (row.orderId) {
      await db.update(orders).set({
        paymentStatus: isFull ? "refunded" : "partially_refunded",
      }).where(eq(orders.id, row.orderId));
    }
    if (isFull && row.invoiceId) {
      try { await creditInvoice(row.invoiceId, `Kustom full refund ${lookupRef}`); }
      catch (err: unknown) { logger.error(TAG, `creditInvoice feilet`, { invoiceId: row.invoiceId, error: String(err) }); }
    }
    if (isFull && row.orderId) {
      try { await restoreStockForOrder(row.orderId); }
      catch (err: unknown) { logger.error(TAG, `restoreStockForOrder feilet`, { orderId: row.orderId, error: String(err) }); }
    }
    return { handled: true };
  }

  return { handled: false };
}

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
  // Webhook — Vipps. URL: /api/webhooks/vipps/:frontId
  // Signatur i `Authorization: HMAC <base64>` (vi støtter også
  // `vipps-signature`-header for kompatibilitet).
  // ===================================================================
  app.post(
    "/api/webhooks/vipps/:frontId",
    asyncHandler(async (req: Request, res: Response) => {
      const frontIdParam = req.params.frontId;
      const frontId = frontIdParam === "default" ? null : frontIdParam;
      const signature = (req.headers["authorization"] as string | undefined)
        ?? (req.headers["vipps-signature"] as string | undefined);
      if (!signature) {
        res.status(400).json({ ok: false, error: "missing signature header" });
        return;
      }
      let provider;
      try {
        provider = await resolveProvider(frontId, "vipps");
      } catch (err: unknown) {
        const code = err instanceof PaymentProviderError ? err.code : "unknown";
        logger.error(TAG, `vipps webhook resolve failed`, { frontId, code, error: String(err) });
        res.status(503).json({ ok: false, error: code });
        return;
      }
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
        logger.error(TAG, `vipps webhook signature failed`, { frontId, error: msg });
        res.status(400).json({ ok: false, error: "signature_invalid" });
        return;
      }
      const event = verified.data as Record<string, unknown>;
      const result = await handleVippsEvent({ ...event, id: verified.eventId } as never, frontId);
      if (!result.ok) {
        res.status(500).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, deduped: result.deduped, eventType: result.eventType });
    }),
  );

  // ===================================================================
  // Webhook — Vipps Senere. URL: /api/webhooks/vipps-senere/:frontId
  // Task #835. Bruker samme HMAC-SHA256 (`Authorization: HMAC <base64>`)
  // som vanlig Vipps og delegerer til `handleVippsSenereEvent` slik at
  // dispatcher-laget gjenbrukes mens `payments`-lookup treffer rader
  // med `provider="vipps_senere"`.
  // ===================================================================
  app.post(
    "/api/webhooks/vipps-senere/:frontId",
    asyncHandler(async (req: Request, res: Response) => {
      const frontIdParam = req.params.frontId;
      const frontId = frontIdParam === "default" ? null : frontIdParam;
      const signature = (req.headers["authorization"] as string | undefined)
        ?? (req.headers["vipps-signature"] as string | undefined);
      if (!signature) {
        res.status(400).json({ ok: false, error: "missing signature header" });
        return;
      }
      let provider;
      try {
        provider = await resolveProvider(frontId, "vipps_senere");
      } catch (err: unknown) {
        const code = err instanceof PaymentProviderError ? err.code : "unknown";
        logger.error(TAG, `vipps_senere webhook resolve failed`, { frontId, code, error: String(err) });
        res.status(503).json({ ok: false, error: code });
        return;
      }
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
        logger.error(TAG, `vipps_senere webhook signature failed`, { frontId, error: msg });
        res.status(400).json({ ok: false, error: "signature_invalid" });
        return;
      }
      const event = verified.data as Record<string, unknown>;
      const result = await handleVippsSenereEvent({ ...event, id: verified.eventId } as never, frontId);
      if (!result.ok) {
        res.status(500).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, deduped: result.deduped, eventType: result.eventType });
    }),
  );

  // ===================================================================
  // Webhook — Kustom Checkout. URL: /api/webhooks/kustom/:frontId
  // Task #753. HMAC-SHA256 signatur i `kustom-signature`-header.
  // ===================================================================
  app.post(
    "/api/webhooks/kustom/:frontId",
    asyncHandler(async (req: Request, res: Response) => {
      const frontIdParam = req.params.frontId;
      const frontId = frontIdParam === "default" ? null : frontIdParam;
      const signature = (req.headers["kustom-signature"] as string | undefined)
        ?? (req.headers["x-kustom-signature"] as string | undefined);
      if (!signature || !signature.trim()) {
        // Task #755 — Kustom webhook-verifisering må returnere 401 på
        // manglende/ugyldige signaturer slik at en angriper aldri kan
        // trigge state-overganger uten gyldig HMAC-signatur. Vi muterer
        // ALDRI ordre-state før `verifyWebhook` har returnert OK.
        // Task #1077 — logg også missing-header-401 i payment_events så
        // admin-tellerne fanger alle 401-signaturfeil, ikke bare de som
        // når frem til verifyWebhook.
        try {
          await db.insert(paymentEvents).values({
            frontId,
            paymentMethodCode: "kustom",
            eventType: "webhook_signature_failed",
            rawPayload: { error: "missing kustom-signature header", status: 401 } as Record<string, unknown>,
          });
        } catch (logErr) {
          logger.error(TAG, `kustom missing-signature-event-insert feilet`, { frontId, error: String(logErr) });
        }
        res.status(401).json({ ok: false, error: "missing kustom-signature header" });
        return;
      }
      let provider;
      try {
        provider = await resolveProvider(frontId, "kustom");
      } catch (err: unknown) {
        const code = err instanceof PaymentProviderError ? err.code : "unknown";
        logger.error(TAG, `kustom webhook resolve failed`, { frontId, code, error: String(err) });
        res.status(503).json({ ok: false, error: code });
        return;
      }
      if (!(provider instanceof KustomAdapter)) {
        res.status(503).json({ ok: false, error: "kustom_provider_invalid" });
        return;
      }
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
        const status = err instanceof PaymentProviderError ? err.httpStatus : 401;
        logger.error(TAG, `kustom webhook signature failed`, { frontId, error: msg, status });
        // Task #1077 — logg signaturfeil i payment_events slik at admin-
        // panelet kan vise teller for siste 24t uten å scanne server-loggen.
        try {
          await db.insert(paymentEvents).values({
            frontId,
            paymentMethodCode: "kustom",
            eventType: "webhook_signature_failed",
            rawPayload: { error: msg, status } as Record<string, unknown>,
          });
        } catch (logErr) {
          logger.error(TAG, `kustom signature_failed-event-insert feilet`, { frontId, error: String(logErr) });
        }
        // Task #755 — alltid returner 401 for signaturfeil (selv om
        // verifyWebhook teknisk kan kaste 400 for "body not JSON"). En
        // angriper skal ikke klare å skille mellom "signatur OK, men
        // body ugyldig" og "signatur ugyldig" via status-koden.
        res.status(status === 500 ? 500 : 401).json({ ok: false, error: "signature_invalid" });
        return;
      }

      const evtData = verified.data as { session_id?: string; reference?: string; amount?: number } | undefined;
      const sessionRef = evtData?.session_id ?? null;
      const merchantRef = evtData?.reference ?? null;
      const eventType = verified.eventType;

      try {
        await db.insert(paymentEvents).values({
          frontId,
          paymentMethodCode: "kustom",
          eventType,
          providerEventId: verified.eventId,
          reference: sessionRef ?? merchantRef,
          rawPayload: verified.data as Record<string, unknown>,
        });
      } catch (err: unknown) {
        const msg = String(err);
        if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
          res.json({ ok: true, deduped: true, eventType, eventId: verified.eventId });
          return;
        }
        throw err;
      }

      const result = await handleKustomEvent(eventType, sessionRef, merchantRef, evtData?.amount ?? null, frontId);
      res.json({ ok: true, eventType, eventId: verified.eventId, ...result });
    }),
  );

  // ===================================================================
  // Webhook — Klarna. URL: /api/webhooks/klarna/:frontId
  // Signatur: shared bearer-token i `Authorization`-header.
  // ===================================================================
  app.post(
    "/api/webhooks/klarna/:frontId",
    asyncHandler(async (req: Request, res: Response) => {
      const frontIdParam = req.params.frontId;
      const frontId = frontIdParam === "default" ? null : frontIdParam;
      const signature = (req.headers["authorization"] as string | undefined)
        ?? (req.query.token ? `Bearer ${req.query.token as string}` : undefined);
      if (!signature) {
        res.status(401).json({ ok: false, error: "missing authorization" });
        return;
      }
      let provider;
      try {
        provider = await resolveProvider(frontId, "klarna");
      } catch (err: unknown) {
        const code = err instanceof PaymentProviderError ? err.code : "unknown";
        logger.error(TAG, `klarna webhook resolve failed`, { frontId, code, error: String(err) });
        res.status(503).json({ ok: false, error: code });
        return;
      }
      if (!(provider instanceof KlarnaAdapter)) {
        res.status(503).json({ ok: false, error: "klarna_provider_invalid" });
        return;
      }
      const rawBody = (req.rawBody as Buffer | string | undefined) ?? "";
      let verified;
      try {
        verified = provider.verifyWebhook(rawBody, signature);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(TAG, `klarna webhook signature failed`, { frontId, error: msg });
        res.status(401).json({ ok: false, error: "signature_invalid" });
        return;
      }
      // Klarna sender ofte order_id som path-/query-parameter når URL-en er
      // konfigurert med `{checkout.order.id}` placeholder. Slå sammen begge.
      const queryOrder = (req.query.order_id as string | undefined)
        ?? (req.query.orderId as string | undefined);
      const data = (verified.data as Record<string, unknown>) ?? {};
      if (queryOrder && !data.order_id) data.order_id = queryOrder;
      const result = await handleKlarnaEvent(
        { eventId: verified.eventId, eventType: verified.eventType, data },
        frontId,
        provider,
      );
      if (!result.ok) {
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
    // Stripe støtter intent + redirect; Vipps/Klarna/Kustom/Vipps Senere er redirect-only.
    provider: z.enum(["stripe", "vipps", "klarna", "kustom", "vipps_senere"]).default("stripe"),
    mode: z.enum(["intent", "redirect"]).default("intent"),
    successUrl: z.string().url().optional(),
    cancelUrl: z.string().url().optional(),
    // Task #822 — valgt BNPL-metode. Brukes til å snevre Klarnas
    // allowed_payment_methods og til å persistere bnplMethod i
    // payments.metadata for BNPL-puls-rapporten.
    bnplMethod: z.enum(["klarna_pay_now", "klarna_pay_later", "klarna_pay_over_time", "vipps_senere"]).nullable().optional(),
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
        let providerKey = parsed.data.provider;
        // Task #753: Vipps Checkout-trafikk rutes til Kustom når
        // fronten er migrert. Vipps Recurring (subscriptions) går ikke
        // via dette endepunktet og er uberørt.
        let provider;
        if (providerKey === "vipps") {
          const resolved = await resolveCheckoutProvider(order.frontId ?? null);
          provider = resolved.provider;
          if (resolved.configuredProvider === "kustom") providerKey = "kustom";
        } else {
          provider = await resolveProvider(order.frontId ?? null, providerKey);
        }
        const effectiveMode = providerKey === "stripe" ? parsed.data.mode : "redirect";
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

        if (effectiveMode === "redirect") {
          // Klarna trenger en push-URL slik at vi får ordrebekreftelsen
          // (Klarna sender ingen client-side callback ved iframe-flyt —
          // det er push-meldingen som flipper status til paid via
          // klarna-webhook-handler).
          const sessionMetadata: Record<string, string> = {};
          if (providerKey === "klarna") {
            const frontIdSegment = order.frontId ?? "default";
            sessionMetadata.pushUrl =
              `${req.protocol}://${req.get("host")}/api/webhooks/klarna/${encodeURIComponent(frontIdSegment)}`;
          }
          // Task #822 — revaliderer kundens BNPL-valg mot front_bnpl_config +
          // bnpl_methods-feature før det forwardes. Ugyldige verdier ignoreres
          // stille (Klarna faller tilbake til full per-front-liste).
          if (parsed.data.bnplMethod) {
            try {
              const { evaluateBnplForCheckout } = await import("../services/bnpl-config");
              const { isFrontFeatureEnabled } = await import("../services/front-features");
              const featureOn = order.frontId ? await isFrontFeatureEnabled(order.frontId, "bnpl_methods") : false;
              if (featureOn && order.frontId) {
                const eligible = await evaluateBnplForCheckout({
                  frontId: order.frontId,
                  orderTotalMinor: amount,
                  orderLines: 0,
                  segments: order.customerId ? ["authed"] : [],
                });
                if (eligible.some((o) => o.method === parsed.data.bnplMethod)) {
                  sessionMetadata.bnplMethod = parsed.data.bnplMethod;
                }
              }
            } catch {
              // fail-open — bnplMethod-metadata droppes ved feil
            }
          }
          const session = await provider.createCheckoutSession({
            orderId: order.id,
            amount,
            currency: order.currency ?? "NOK",
            customer,
            successUrl: parsed.data.successUrl ?? `${req.protocol}://${req.get("host")}/checkout/success?orderId=${order.id}`,
            cancelUrl: parsed.data.cancelUrl ?? `${req.protocol}://${req.get("host")}/checkout/cancelled?orderId=${order.id}`,
            description: `Ordre ${order.id}`,
            metadata: sessionMetadata,
          });
          res.json({
            ok: true,
            provider: providerKey,
            mode: "redirect",
            paymentId: session.paymentId,
            redirectUrl: session.redirectUrl,
            sessionId: session.providerCheckoutSessionId,
            // Klarna leverer hele checkout-widget-en som html_snippet —
            // klienten injiserer den i en container slik at kunden kan
            // betale uten å forlate vår fasade. Andre PSP-er sender
            // null/undefined her.
            htmlSnippet: session.htmlSnippet ?? null,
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
        const publishableKey = await getPublishableKey(order.frontId ?? null, providerKey);
        res.json({
          ok: true,
          provider: providerKey,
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
      // Sjekk om hver PSP er konfigurert ved å se etter en aktiv provider-rad
      // (front-spesifikk med fallback til null-frontId).
      async function isConfigured(provider: "stripe" | "vipps" | "klarna" | "kustom"): Promise<boolean> {
        try {
          await resolveProvider(frontId, provider);
          return true;
        } catch {
          return false;
        }
      }
      const [stripeOk, vippsOk, klarnaOk, kustomOk] = await Promise.all([
        isConfigured("stripe"),
        isConfigured("vipps"),
        isConfigured("klarna"),
        isConfigured("kustom"),
      ]);
      const publishableKey = stripeOk
        ? await getPublishableKey(frontId, "stripe").catch(() => null)
        : null;
      // Task #753: rapporter aktiv checkout-provider for fronten slik at
      // storefront kan velge riktig knapp uten å stole på provider-navn.
      let activeCheckoutProvider: "vipps_checkout" | "kustom" = "vipps_checkout";
      try {
        const r = await resolveCheckoutProvider(frontId);
        activeCheckoutProvider = r.configuredProvider;
      } catch { /* ignore */ }
      // Når en front er migrert til Kustom (activeCheckoutProvider="kustom"),
      // behandler routingen i /api/checkout/psp-session paymentMethod="vipps"
      // som en Kustom-redirect. Storefront-knappen for "Vipps Checkout" skal
      // derfor være tilgjengelig så lenge enten Vipps _eller_ Kustom er
      // konfigurert — vippsCheckoutAvailable speiler dette eksplisitt slik
      // at klienten ikke skjuler knappen på en Kustom-only front.
      const vippsCheckoutAvailable =
        vippsOk || (activeCheckoutProvider === "kustom" && kustomOk);
      res.json({
        ok: true,
        frontId,
        stripe: { configured: stripeOk, publishableKey },
        vipps: { configured: vippsOk, checkoutAvailable: vippsCheckoutAvailable },
        klarna: { configured: klarnaOk },
        kustom: { configured: kustomOk },
        activeCheckoutProvider,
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
      // Task #332: front-isolering — admin må tilhøre samme front som
      // ordren/betalingen (eller være global superadmin).
      if (!userCanAccessFront(req, payment.frontId ?? null)) {
        res.status(403).json({ ok: false, error: "front_mismatch" });
        void logAdminAccess(req, {
          outcome: "denied",
          reason: "front_mismatch",
          resourceType: "payment",
          resourceId: payment.id,
          details: { resourceFrontId: payment.frontId ?? null, action: "refund" },
        });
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

        // Task #739 — speil PSP-refusjonen til `refunds`-tabellen så
        // Refusjoner-skjermen og økonomi-rapporter ser dette uten å
        // proxy-e fra `orders.status`. Best-effort: PSP-flyten er
        // fremdeles autoritativ, vi logger bare hvis innsetting feiler.
        try {
          const { ensureRefundsTables } = await import("../services/refunds-ensure");
          await ensureRefundsTables();
          const { refunds } = await import("@shared/schema");
          const { logAudit } = await import("../audit");
          const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
          // Beløp: prøv adapterens svar (i øre) først, fall tilbake til
          // request-amount eller hele ordrens orderValue.
          const resAny = result as unknown as { amount?: number; id?: string; reference?: string };
          const refundedOre = typeof resAny.amount === "number" && resAny.amount > 0
            ? resAny.amount
            : parsed.data.amount ?? Number(order?.orderValue ?? 0);
          const isFull = !parsed.data.amount || refundedOre >= Number(order?.orderValue ?? 0);
          const adminUser = req.session?.userId ?? "admin";
          // Map PSP-reason til vår enum.
          const reasonMap: Record<string, string> = {
            duplicate: "duplicate",
            fraudulent: "fraudulent",
            requested_by_customer: "requested_by_customer",
            other: "other",
          };
          const [created] = await db.insert(refunds).values({
            orderId,
            frontId: order?.frontId ?? payment.frontId ?? null,
            customerId: order?.customerId ?? null,
            type: isFull ? "full" : "partial",
            amountOre: refundedOre,
            currency: "NOK",
            reason: reasonMap[parsed.data.reason ?? "other"] ?? "other",
            status: "done",
            createdBy: adminUser,
            approvedBy: adminUser,
            approvedAt: new Date(),
            pspRefundReference: resAny.id ?? resAny.reference ?? null,
            pspRefundedAt: new Date(),
          }).returning();
          await logAudit(req, "refund.psp_executed", "refund", created.id, {
            orderId,
            paymentId: payment.id,
            provider: payment.provider,
            amountOre: refundedOre,
            type: isFull ? "full" : "partial",
            pspRefundReference: created.pspRefundReference,
          });
        } catch (auditErr: unknown) {
          logger.error(TAG, "refunds-row insert failed", { orderId, error: String(auditErr) });
        }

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
  // Task #262 — GET /api/admin/payments/needs-action
  // Aggregat: hvor mange Vipps/Stripe/Klarna-betalinger venter på manuell
  // capture (status `requires_action`)? Brukes av admin-dashboard og
  // PSP-fanene for å vise et "Trenger handling"-tall.
  // ===================================================================
  app.get(
    "/api/admin/payments/needs-action",
    requireAdmin,
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await db.select().from(payments).where(eq(payments.status, "requires_action"));
      const byProvider: Record<string, number> = {};
      let oldestAt: string | null = null;
      for (const r of rows) {
        byProvider[r.provider] = (byProvider[r.provider] ?? 0) + 1;
        const ts = (r.updatedAt ?? r.createdAt).toISOString();
        if (!oldestAt || ts < oldestAt) oldestAt = ts;
      }
      res.json({
        ok: true,
        total: rows.length,
        byProvider,
        oldestAt,
      });
    }),
  );

  // ===================================================================
  // Task #262 — POST /api/admin/payments/:id/capture
  // Manuell capture av en autorisert betaling. Bruker adapter for valgt
  // provider; støttet av Vipps i dag (Stripe/Klarna kommer ved behov).
  // ===================================================================
  const captureSchema = z.object({
    amount: z.number().int().positive().optional(),
  });
  app.post(
    "/api/admin/payments/:id/capture",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = captureSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message ?? "invalid" });
        return;
      }
      const [payment] = await db.select().from(payments).where(eq(payments.id, req.params.id)).limit(1);
      if (!payment) { res.status(404).json({ ok: false, error: "not_found" }); return; }
      // Task #332: front-isolering på manuell capture.
      if (!userCanAccessFront(req, payment.frontId ?? null)) {
        res.status(403).json({ ok: false, error: "front_mismatch" });
        void logAdminAccess(req, {
          outcome: "denied",
          reason: "front_mismatch",
          resourceType: "payment",
          resourceId: payment.id,
          details: { resourceFrontId: payment.frontId ?? null, action: "capture" },
        });
        return;
      }
      try {
        const provider = await resolveProvider(payment.frontId ?? null, payment.provider);
        if (typeof provider.capturePayment !== "function") {
          res.status(400).json({ ok: false, error: "capture_not_supported", message: `${payment.provider} støtter ikke manuell capture` });
          return;
        }
        const result = await provider.capturePayment({
          paymentId: payment.id,
          amount: parsed.data.amount,
        });
        res.json({ ok: true, capture: result });
      } catch (err: unknown) {
        if (err instanceof PaymentProviderError) {
          res.status(err.httpStatus).json({ ok: false, error: err.code, message: err.message });
          return;
        }
        logger.error(TAG, `capture failed`, { paymentId: payment.id, error: String(err) });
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
      // Task #332: front-isolering på detaljvisning.
      if (!userCanAccessFront(req, row.frontId ?? null)) {
        res.status(403).json({ ok: false, error: "front_mismatch" });
        void logAdminAccess(req, {
          outcome: "denied",
          reason: "front_mismatch",
          resourceType: "payment",
          resourceId: row.id,
          details: { resourceFrontId: row.frontId ?? null, action: "view" },
        });
        return;
      }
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
      const frontIdQuery = req.query.frontId as string | undefined;
      const status = req.query.status as string | undefined;
      const provider = req.query.provider as string | undefined;
      const limitRaw = parseInt((req.query.limit as string) ?? "200", 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 500) : 200;
      // Task #332: front-isolering på liste. Hvis admin-brukeren er
      // bundet til en spesifikk front, tving filteret til den fronten
      // (og avvis hvis klienten har bedt om en annen).
      const sessionFrontId = currentSessionFrontId(req);
      let effectiveFrontId = frontIdQuery;
      if (sessionFrontId) {
        if (frontIdQuery && frontIdQuery !== sessionFrontId) {
          res.status(403).json({ ok: false, error: "front_mismatch" });
          void logAdminAccess(req, {
            outcome: "denied",
            reason: "front_mismatch",
            resourceType: "payment_list",
            details: { sessionFrontId, requestedFrontId: frontIdQuery },
          });
          return;
        }
        effectiveFrontId = sessionFrontId;
      }
      const conds = [] as ReturnType<typeof eq>[];
      if (orderId) conds.push(eq(payments.orderId, orderId));
      if (effectiveFrontId) conds.push(eq(payments.frontId, effectiveFrontId));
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
    provider: z.enum(["stripe", "vipps", "klarna", "kustom"]).default("stripe"),
    mode: z.enum(["test", "live"]).default("test"),
    accountLabel: z.string().optional().nullable(),
    publishableKey: z.string().optional().nullable(),
    secretKey: z.string().optional().nullable(),
    webhookSecret: z.string().optional().nullable(),
    markets: z.array(z.string()).default([]),
    isActive: z.boolean().default(true),
    // vendor-spesifikk konfig — fri jsonb. Vi maskerer ut alt som heter
    // *secret*/*password*/*token*/*private*/*key* i `maskedView`. Vi
    // maskerer eksplisitt alle felt som inneholder "key" (subscriptionKey,
    // apiKey, accessKey o.l.) for å aldri returnere rå hemmeligheter.
    config: z.record(z.string(), z.unknown()).default({}),
  });

  // Felt-navn vi anser som hemmelige i `payment_providers.config`.
  // OBS: `key` matcher subscriptionKey/apiKey/accessKey etc. — `clientId`,
  // `username`, `merchantSerialNumber` matcher ikke.
  // Task #332: utvidet til å også maskere `app_id`/`appId` og
  // `partner_id`/`partnerId` siden disse identifiserer integrasjonen og
  // kan brukes til misbruk hvis eksponert via admin-UI.
  const SENSITIVE_CONFIG_KEY = /secret|password|token|private|key|app[_-]?id|partner[_-]?id/i;
  const MIN_VISIBLE_LEN = 16;

  // Task #332: Maskerings-hjelper. For korte hemmeligheter (<16 tegn)
  // viser vi bare '•••' uten å avsløre siste 4 tegn — siste 4 av en
  // 8-tegns nøkkel lekker halve nøkkelen.
  function maskSecret(value: string | null | undefined): string | null {
    if (!value) return null;
    if (value.length < MIN_VISIBLE_LEN) return "•••";
    return `••••${value.slice(-4)}`;
  }

  function maskedView(row: typeof paymentProviders.$inferSelect) {
    const rawConfig = (row.config as Record<string, unknown> | null) ?? {};
    const safeConfig: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawConfig)) {
      if (SENSITIVE_CONFIG_KEY.test(k) && typeof v === "string" && v.length > 0) {
        safeConfig[k] = maskSecret(v);
      } else {
        safeConfig[k] = v;
      }
    }
    return {
      id: row.id,
      frontId: row.frontId,
      provider: row.provider,
      mode: row.mode,
      accountLabel: row.accountLabel,
      publishableKey: row.publishableKey,
      secretKeyLast4: maskSecret(row.secretKey),
      webhookSecretLast4: maskSecret(row.webhookSecret),
      config: safeConfig,
      markets: row.markets ?? [],
      isActive: row.isActive,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  function mergeConfig(
    existing: Record<string, unknown> | null,
    incoming: Record<string, unknown>,
  ): Record<string, unknown> {
    const base = { ...(existing ?? {}) };
    for (const [k, v] of Object.entries(incoming)) {
      // Hvis verdien er en maskert "••••xxxx"-streng, bevarer vi gammel
      // verdi. Tom streng = behold også.
      if (typeof v === "string" && (v.startsWith("••••") || v.length === 0)) continue;
      base[k] = v;
    }
    return base;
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
      const mergedConfig = mergeConfig(existing.config as Record<string, unknown> | null, values.config);
      const updated = await db.update(paymentProviders).set({
        frontId: normFrontId,
        provider: values.provider,
        mode: values.mode,
        accountLabel: values.accountLabel ?? existing.accountLabel,
        publishableKey: values.publishableKey ?? existing.publishableKey,
        secretKey: values.secretKey || existing.secretKey,
        webhookSecret: values.webhookSecret || existing.webhookSecret,
        config: mergedConfig,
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
    // Per-vendor påkrevde felter
    if (values.provider === "vipps") {
      const c = values.config ?? {};
      if (!c.clientId || !c.subscriptionKey || !c.merchantSerialNumber) {
        res.status(400).json({ ok: false, error: "vipps krever clientId, subscriptionKey og merchantSerialNumber i config" });
        return;
      }
    }
    if (values.provider === "klarna" && !values.publishableKey) {
      res.status(400).json({ ok: false, error: "klarna krever username (publishableKey)" });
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
        config: values.config,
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

  // ===================================================================
  // Task #260 — Webhook-replay-API.
  //
  // Lar admin lime inn (eller laste fra checked-in fixture) en rå JSON-
  // body, velge PSP + frontId, og kjøre handleren mot lokal DB. Markeres
  // tydelig som `replay:` i payment_events. Ikke en erstatning for ekte
  // sandbox-kjøring (Vipps MT-app + Klarna playground), men nok til å
  // fange regresjoner i payload-parsing, idempotens og DB-skriving uten
  // den manuelle telefon-runden.
  // ===================================================================
  app.get("/api/admin/payments/replay/fixtures", requireAdmin, asyncHandler(async (_req, res) => {
    const { loadFixtures } = await import("../services/payments/__fixtures__");
    const fixtures = await loadFixtures();
    res.json({ ok: true, fixtures });
  }));

  const replayBodySchema = z.object({
    provider: z.enum(["vipps", "klarna"]),
    frontId: z.string().min(1).nullable().optional(),
    body: z.string().min(1, "rå JSON-body er påkrevd"),
    signature: z.string().optional().nullable(),
    // Klarna: simulert Order Management-respons (ellers prøver handleren
    // å treffe Klarna playground-API-et — det vil typisk feile med 401
    // eller 404 i replay-flyten).
    mockKlarnaOrder: z.object({
      status: z.string().optional(),
      captured_amount: z.number().optional(),
      refunded_amount: z.number().optional(),
      fraud_status: z.string().optional(),
    }).optional().nullable(),
  });

  app.post("/api/admin/payments/replay", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = replayBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message ?? "invalid_body" });
      return;
    }
    const { provider: providerName, frontId, body: rawBodyString, signature } = parsed.data;
    let { mockKlarnaOrder } = parsed.data;
    const normFrontId = frontId ?? null;
    // Task #332: aldri tillat at mockKlarnaOrder fra request-body styrer
    // hva handleren skriver til DB i produksjon — det åpner for at en
    // angriper med admin-tilgang kan smelle inn forfalsket Klarna-data
    // (status, captured_amount) ved å replay-e en signert webhook.
    if (mockKlarnaOrder) {
      if (process.env.NODE_ENV === "production") {
        logger.warn(TAG, "mockKlarnaOrder ignorert i produksjon", {
          provider: providerName,
          frontId: normFrontId,
        });
        mockKlarnaOrder = null;
      } else {
        logger.warn(TAG, "mockKlarnaOrder brukt i replay (kun tillatt utenfor produksjon)", {
          provider: providerName,
          frontId: normFrontId,
        });
      }
    }

    // Forsøk å parse JSON før vi sender til handleren — gir bedre feilmelding.
    let parsedBody: Record<string, unknown>;
    try {
      parsedBody = JSON.parse(rawBodyString);
    } catch (err: unknown) {
      res.status(400).json({ ok: false, error: `body er ikke gyldig JSON: ${String(err)}` });
      return;
    }

    // Snapshot av relevante DB-rader FØR replay slik at vi kan vise hva
    // som faktisk endret seg.
    const beforeEvents = await db.select().from((await import("@shared/schema/fronts")).paymentEvents)
      .where(eq((await import("@shared/schema/fronts")).paymentEvents.paymentMethodCode, providerName))
      .orderBy(desc((await import("@shared/schema/fronts")).paymentEvents.createdAt))
      .limit(1);
    const beforeMostRecentTs = beforeEvents[0]?.createdAt ?? new Date(0);

    const replayTag = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    let handlerResult: { ok: true; deduped: boolean; eventType: string } | { ok: false; error: string };
    let signatureChecked: "skipped" | "ok" | "failed" = "skipped";
    let signatureError: string | null = null;
    let derivedEventId: string | null = null;
    let derivedEventType: string | null = null;

    try {
      if (providerName === "vipps") {
        // Hvis signatur er oppgitt, kjør den gjennom adapterens verify-
        // funksjon for å matche ekte runtime så tett som mulig.
        if (signature && signature.trim().length > 0) {
          try {
            const provider = await resolveProvider(normFrontId, "vipps");
            const verified = provider.verifyWebhook(rawBodyString, signature);
            signatureChecked = "ok";
            derivedEventId = verified.eventId;
            derivedEventType = verified.eventType;
          } catch (err: unknown) {
            signatureChecked = "failed";
            signatureError = err instanceof Error ? err.message : String(err);
          }
        }
        // Selve dispatch — kjøres uavhengig av signaturresultatet slik
        // at man kan teste handler-pipeline også når signatur er ukjent
        // (den vanligste situasjonen ved replay av lagrede payloads).
        handlerResult = await handleVippsEvent(parsedBody as never, normFrontId, { tag: replayTag });
      } else {
        // Klarna
        let klarnaAdapter: KlarnaAdapter | null = null;
        if (signature && signature.trim().length > 0) {
          try {
            const provider = await resolveProvider(normFrontId, "klarna");
            if (!(provider instanceof KlarnaAdapter)) {
              throw new Error("klarna_provider_invalid");
            }
            const verified = provider.verifyWebhook(rawBodyString, signature);
            signatureChecked = "ok";
            derivedEventId = verified.eventId;
            derivedEventType = verified.eventType;
            klarnaAdapter = provider;
          } catch (err: unknown) {
            signatureChecked = "failed";
            signatureError = err instanceof Error ? err.message : String(err);
          }
        }
        // Hent en Klarna-adapter for handler-signaturen — selv om vi ikke
        // skal bruke den (mockKlarnaOrder bypasser fetchOrder). Hvis det
        // ikke finnes en konfigurert Klarna-konto, lager vi en throw-only
        // stub. Handleren vil kun kalle adapter.fetchOrder hvis mocken
        // mangler — da er det forventet at det feiler.
        if (!klarnaAdapter) {
          try {
            const provider = await resolveProvider(normFrontId, "klarna");
            if (provider instanceof KlarnaAdapter) klarnaAdapter = provider;
          } catch {
            // ignore — vi kan kjøre uten ekte adapter når mock er tilgjengelig
          }
        }
        const adapterForHandler = klarnaAdapter ?? ({
          fetchOrder: async () => {
            throw new Error(
              "Ingen Klarna-konto konfigurert for denne fronten. Lever en mockKlarnaOrder for å kjøre replay uten å treffe Klarna API.",
            );
          },
        } as unknown as KlarnaAdapter);

        // Bygg eventId likt som verifyWebhook ville gjort, slik at
        // replays uten signatur også får dedupe-bevarende id.
        const klarnaBody = parsedBody as { order_id?: string; event_type?: string; eventId?: string; status?: string; fraud_status?: string };
        const fallbackOrderId = klarnaBody.order_id ?? "";
        const fallbackType = klarnaBody.event_type ?? "klarna.order.push";
        const fallbackFraud = String(klarnaBody.fraud_status ?? "").toUpperCase();
        const fallbackStatus = String(klarnaBody.status ?? "").toUpperCase();
        const eventId = derivedEventId
          ?? klarnaBody.eventId
          ?? `klarna:${fallbackOrderId}:${fallbackType}:${fallbackFraud || fallbackStatus || "noop"}`;
        const eventType = derivedEventType ?? fallbackType;

        handlerResult = await handleKlarnaEvent(
          { eventId, eventType, data: { ...klarnaBody, _orderId: fallbackOrderId } },
          normFrontId,
          adapterForHandler,
          { tag: replayTag, mockKlarnaOrder: mockKlarnaOrder ?? undefined },
        );
      }
    } catch (err: unknown) {
      handlerResult = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    // Hent ut alle payment_events skrevet etter snapshot-tidspunktet med
    // vår replayTag — det er disse vi vil vise i UI.
    const { paymentEvents } = await import("@shared/schema/fronts");
    const writtenRows = await db.select().from(paymentEvents)
      .where(and(
        eq(paymentEvents.paymentMethodCode, providerName),
      ))
      .orderBy(desc(paymentEvents.createdAt))
      .limit(20);
    const replayRows = writtenRows.filter((r) => {
      const tsAfter = r.createdAt ? r.createdAt > beforeMostRecentTs : false;
      const taggedId = (r.providerEventId ?? "").startsWith(`replay:${replayTag}:`);
      return tsAfter && taggedId;
    });

    // Task #797 — webhook-replay er en sensitiv handling som kan trigge
    // ekte sideeffekter (status-endring, capture). Logg vellykket bruk.
    void logAdminAccess(req, {
      outcome: "allowed",
      reason: "webhook_replay",
      endpoint: "/api/admin/payments/replay",
      resourceType: "payment_replay",
      resourceId: replayTag,
      details: {
        provider: providerName,
        frontId: normFrontId,
        signatureChecked,
        eventsWritten: replayRows.length,
        handlerOk: handlerResult.ok,
      },
    });
    res.json({
      ok: true,
      replay: {
        tag: replayTag,
        provider: providerName,
        frontId: normFrontId,
        signature: { checked: signatureChecked, error: signatureError },
        handler: handlerResult,
        eventsWritten: replayRows.map((r) => ({
          id: r.id,
          eventType: r.eventType,
          providerEventId: r.providerEventId,
          reference: r.reference,
          createdAt: r.createdAt,
        })),
      },
    });
  }));
}
