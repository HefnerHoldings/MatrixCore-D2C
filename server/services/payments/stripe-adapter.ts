// Task #226 (T5) — `StripeAdapter`.
//
// Implementerer `PaymentProvider`-interface mot Stripe-SDK. Holder all
// Stripe-spesifikk kode på ett sted; resten av kodebasen er PSP-agnostisk.
// Per-front credentials hentes via `payment-provider-registry.ts`.

import Stripe from "stripe";
import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { payments } from "@shared/schema/payments";
import {
  type PaymentProvider,
  type PaymentProviderMode,
  type CreatePaymentIntentArgs,
  type CreatePaymentIntentResult,
  type CreateCheckoutSessionArgs,
  type CreateCheckoutSessionResult,
  type CreateSubscriptionArgs,
  type CreateSubscriptionResult,
  type RefundArgs,
  type RefundResult,
  type VerifyWebhookResult,
  type PaymentStatus,
  PaymentProviderError,
} from "./payment-provider";
import type {
  BillingProviderAdapter,
  SubscriptionSummary,
  InvoiceSummary,
  EntitlementSyncResult,
} from "../billing-adapter";
import { BillingProviderUnsupportedError } from "../billing-adapter";

interface StripeAdapterDeps {
  frontId: string | null;
  providerAccountId: string;
  mode: PaymentProviderMode;
  secretKey: string;
  webhookSecret: string;
}

function mapPaymentIntentStatus(status: Stripe.PaymentIntent.Status | string): PaymentStatus {
  switch (status) {
    case "succeeded": return "succeeded";
    case "requires_action":
    case "requires_confirmation":
    case "requires_payment_method":
    case "requires_capture":
    case "processing":
      return status === "requires_action" ? "requires_action" : "pending";
    case "canceled": return "cancelled";
    default: return "pending";
  }
}

export class StripeAdapter implements PaymentProvider, BillingProviderAdapter {
  readonly name = "stripe";
  readonly mode: PaymentProviderMode;
  private readonly client: Stripe;
  private readonly frontId: string | null;
  // Task #447: payouts/disputes-tjenester trenger råtilgang til Stripe-klienten
  // og payments_providers-id'en. Holder feltene private men eksponerer
  // les-only accessors slik at adapter-grensa ikke blir lekkende.
  readonly providerAccountId: string;
  private readonly webhookSecret: string;

  /** Task #447 — eksponerer underliggende Stripe-klient for sync-jobber. */
  getRawClient(): Stripe {
    return this.client;
  }

  constructor(deps: StripeAdapterDeps) {
    if (!deps.secretKey || deps.secretKey.length < 8) {
      throw new PaymentProviderError("stripe secret key missing", "stripe_secret_missing", 500);
    }
    this.frontId = deps.frontId;
    this.providerAccountId = deps.providerAccountId;
    this.mode = deps.mode;
    this.webhookSecret = deps.webhookSecret;
    this.client = new Stripe(deps.secretKey, {
      typescript: true,
      appInfo: { name: "RoyalTan-Matrixcore", version: "1.0.0" },
    });
  }

  async createPaymentIntent(args: CreatePaymentIntentArgs): Promise<CreatePaymentIntentResult> {
    if (args.amount <= 0) {
      throw new PaymentProviderError("amount must be > 0", "invalid_amount", 400);
    }
    try {
      // 1) Sørg for Stripe-customer. Off-session krever eksisterende
      //    customerId (gjenbruk) — ellers oppretter vi via e-post.
      let stripeCustomerId: string | undefined = args.customerId ?? undefined;
      if (!stripeCustomerId && args.customer?.email) {
        const cust = await this.client.customers.create(
          {
            email: args.customer.email,
            name: args.customer.name ?? undefined,
            phone: args.customer.phone ?? undefined,
            metadata: { internalCustomerId: args.customer.customerId ?? "" },
          },
          { idempotencyKey: `cust:${args.orderId}:${args.customer.email}` },
        );
        stripeCustomerId = cust.id;
      }

      // 2) Opprett PaymentIntent. For off-session: bruk lagret
      //    payment-method, sett `off_session: true` og `confirm: true`
      //    slik at Stripe forsøker å belaste umiddelbart.
      const cleanMetadata: Record<string, string> = { orderId: args.orderId, frontId: this.frontId ?? "" };
      for (const [k, v] of Object.entries(args.metadata ?? {})) {
        if (typeof v === "string" && v.length > 0) cleanMetadata[k] = v;
      }
      const intentParams: Stripe.PaymentIntentCreateParams = {
        amount: args.amount,
        currency: args.currency.toLowerCase(),
        description: args.description,
        customer: stripeCustomerId,
        metadata: cleanMetadata,
      };
      if (args.offSession && args.paymentMethodId) {
        intentParams.payment_method = args.paymentMethodId;
        intentParams.off_session = true;
        intentParams.confirm = true;
      } else {
        intentParams.automatic_payment_methods = { enabled: true };
      }
      const intent = await this.client.paymentIntents.create(
        intentParams,
        { idempotencyKey: args.idempotencyKey ?? `pi:${args.orderId}` },
      );

      // 3) Persistér `payments`-rad. ON CONFLICT (provider, intent_id) =
      //    return eksisterende.
      const inserted = await db
        .insert(payments)
        .values({
          orderId: args.orderId,
          frontId: this.frontId ?? null,
          provider: "stripe",
          providerAccountId: this.providerAccountId,
          status: mapPaymentIntentStatus(intent.status),
          amount: args.amount,
          currency: args.currency,
          providerPaymentIntentId: intent.id,
          providerCustomerId: stripeCustomerId ?? null,
          metadata: { mode: this.mode, ...(args.metadata ?? {}) },
        })
        .onConflictDoUpdate({
          target: [payments.provider, payments.providerPaymentIntentId],
          set: { status: mapPaymentIntentStatus(intent.status), updatedAt: new Date() },
        })
        .returning({ id: payments.id });

      return {
        paymentId: inserted[0].id,
        providerPaymentIntentId: intent.id,
        clientSecret: intent.client_secret,
        status: mapPaymentIntentStatus(intent.status),
        amount: args.amount,
        currency: args.currency,
      };
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async createCheckoutSession(args: CreateCheckoutSessionArgs): Promise<CreateCheckoutSessionResult> {
    try {
      const session = await this.client.checkout.sessions.create(
        {
          mode: "payment",
          payment_method_types: ["card"],
          line_items: [{
            price_data: {
              currency: args.currency.toLowerCase(),
              product_data: { name: args.description ?? `Ordre ${args.orderId}` },
              unit_amount: args.amount,
            },
            quantity: 1,
          }],
          customer_email: args.customer?.email ?? undefined,
          success_url: args.successUrl,
          cancel_url: args.cancelUrl,
          metadata: {
            orderId: args.orderId,
            frontId: this.frontId ?? "",
            ...(args.metadata ?? {}),
          },
        },
        { idempotencyKey: `cs:${args.orderId}` },
      );

      const inserted = await db
        .insert(payments)
        .values({
          orderId: args.orderId,
          frontId: this.frontId ?? null,
          provider: "stripe",
          providerAccountId: this.providerAccountId,
          status: "pending",
          amount: args.amount,
          currency: args.currency,
          providerCheckoutSessionId: session.id,
          providerPaymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : null,
          metadata: { mode: this.mode, ...(args.metadata ?? {}) },
        })
        .returning({ id: payments.id });

      return {
        paymentId: inserted[0].id,
        providerCheckoutSessionId: session.id,
        redirectUrl: session.url ?? "",
      };
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async createSubscription(args: CreateSubscriptionArgs): Promise<CreateSubscriptionResult> {
    try {
      // 1) Stripe Customer (idempotent på e-post + intern id)
      const customer = await this.client.customers.create(
        {
          email: args.customer.email ?? undefined,
          name: args.customer.name ?? undefined,
          phone: args.customer.phone ?? undefined,
          metadata: {
            internalSubscriptionId: args.subscriptionId,
            internalCustomerId: args.customer.customerId ?? "",
          },
        },
        { idempotencyKey: `sub-cust:${args.subscriptionId}` },
      );

      // 2) Subscription mot price-id
      const sub = await this.client.subscriptions.create(
        {
          customer: customer.id,
          items: [{ price: args.planRef }],
          payment_behavior: "default_incomplete",
          expand: ["latest_invoice.payment_intent"],
          metadata: {
            subscriptionId: args.subscriptionId,
            frontId: this.frontId ?? "",
            ...(args.metadata ?? {}),
          },
        },
        { idempotencyKey: `sub:${args.subscriptionId}` },
      );

      const latestInvoice = sub.latest_invoice as (Stripe.Invoice & { payment_intent?: Stripe.PaymentIntent | string | null }) | null;
      const intent = (latestInvoice && typeof latestInvoice.payment_intent === "object" ? latestInvoice.payment_intent : null) as Stripe.PaymentIntent | null;

      let paymentId: string | null = null;
      if (intent) {
        const inserted = await db
          .insert(payments)
          .values({
            subscriptionId: args.subscriptionId,
            frontId: this.frontId ?? null,
            provider: "stripe",
            providerAccountId: this.providerAccountId,
            status: mapPaymentIntentStatus(intent.status),
            amount: intent.amount,
            currency: (intent.currency ?? "nok").toUpperCase(),
            providerPaymentIntentId: intent.id,
            providerCustomerId: customer.id,
            providerSubscriptionId: sub.id,
            metadata: { mode: this.mode, cycle: "initial" },
          })
          .onConflictDoUpdate({
            target: [payments.provider, payments.providerPaymentIntentId],
            set: { status: mapPaymentIntentStatus(intent.status), updatedAt: new Date() },
          })
          .returning({ id: payments.id });
        paymentId = inserted[0].id;
      }

      return {
        paymentId,
        providerSubscriptionId: sub.id,
        providerCustomerId: customer.id,
        status: sub.status,
      };
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async cancelSubscription(providerSubscriptionId: string): Promise<void> {
    try {
      await this.client.subscriptions.cancel(providerSubscriptionId);
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        // 404 = allerede kansellert; idempotent.
        if (err.code === "resource_missing") return;
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async refund(args: RefundArgs): Promise<RefundResult> {
    const [row] = await db.select().from(payments).where(eq(payments.id, args.paymentId)).limit(1);
    if (!row) throw new PaymentProviderError("payment not found", "payment_not_found", 404);
    if (row.provider !== "stripe") {
      throw new PaymentProviderError("payment not stripe", "payment_wrong_provider", 400);
    }
    const remaining = Number(row.amount) - Number(row.refundedAmount);
    const requested = args.amount ?? remaining;
    if (requested <= 0 || requested > remaining) {
      throw new PaymentProviderError("invalid refund amount", "refund_amount_invalid", 400);
    }
    if (!row.providerPaymentIntentId) {
      throw new PaymentProviderError("missing payment intent id", "missing_intent", 400);
    }

    try {
      const refund = await this.client.refunds.create(
        {
          payment_intent: row.providerPaymentIntentId,
          amount: requested,
          reason: args.reason as Stripe.RefundCreateParams.Reason | undefined,
        },
        { idempotencyKey: `refund:${args.paymentId}:${requested}:${args.reason ?? "none"}` },
      );

      // payments-status oppdateres i webhook (charge.refunded), men vi
      // setter en optimistisk pre-status så admin-UI viser status straks.
      const newRefunded = Number(row.refundedAmount) + requested;
      const newStatus = newRefunded >= Number(row.amount) ? "refunded" : "partially_refunded";
      await db.update(payments).set({
        refundedAmount: newRefunded,
        status: newStatus,
        updatedAt: new Date(),
      }).where(eq(payments.id, args.paymentId));

      return {
        refundId: refund.id,
        amountRefunded: requested,
        status: refund.status === "succeeded" ? "succeeded" : refund.status === "pending" ? "pending" : "failed",
      };
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  /**
   * Task #760 — henter live status for en Checkout Session direkte fra
   * Stripe. MCP-verktøyet `checkout_status` bruker dette til å la
   * AI-agenter polle status uten å vente på webhook (Stripe Express Checkout
   * brukes som alternativ til Vipps i agentic-handel-flyten).
   */
  async getCheckoutSessionStatus(sessionId: string): Promise<{
    state: string;
    status: PaymentStatus;
    redirectUrl: string | null;
  }> {
    try {
      const session = await this.client.checkout.sessions.retrieve(sessionId);
      // `payment_status`: 'paid' | 'unpaid' | 'no_payment_required'.
      // `status`: 'open' | 'complete' | 'expired'.
      let mapped: PaymentStatus = "pending";
      if (session.payment_status === "paid" || session.payment_status === "no_payment_required") {
        mapped = "succeeded";
      } else if (session.status === "expired") {
        mapped = "cancelled";
      }
      const stateLabel = `${session.status ?? "open"}:${session.payment_status ?? "unpaid"}`;
      return {
        state: stateLabel.toUpperCase(),
        status: mapped,
        redirectUrl: session.url ?? null,
      };
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        if (err.code === "resource_missing") {
          return { state: "NOT_FOUND", status: "failed", redirectUrl: null };
        }
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  verifyWebhook(rawBody: Buffer | string, signature: string): VerifyWebhookResult {
    try {
      const event = this.client.webhooks.constructEvent(rawBody, signature, this.webhookSecret);
      return {
        eventId: event.id,
        eventType: event.type,
        occurredAt: new Date((event.created ?? Date.now() / 1000) * 1000),
        data: event,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new PaymentProviderError(`webhook signature failed: ${msg}`, "webhook_signature_invalid", 400, err);
    }
  }

  // =====================================================================
  // Task #3143 — BillingProviderAdapter implementation
  // =====================================================================

  async getSubscription(providerSubscriptionId: string): Promise<SubscriptionSummary> {
    try {
      const sub = await this.client.subscriptions.retrieve(providerSubscriptionId);
      // Stripe does not set sub.status = "paused" when using pause_collection.
      // Normalise so admin UI can reliably gate the Resume button.
      const normalizedStatus: string = sub.pause_collection ? "paused" : sub.status;
      return {
        providerSubscriptionId: sub.id,
        status: normalizedStatus,
        currentPeriodStart: sub.current_period_start ? new Date(sub.current_period_start * 1000) : null,
        currentPeriodEnd: sub.current_period_end ? new Date(sub.current_period_end * 1000) : null,
        cancelAtPeriodEnd: sub.cancel_at_period_end,
        metadata: (sub.metadata ?? {}) as Record<string, unknown>,
      };
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async listSubscriptions(providerCustomerId: string): Promise<SubscriptionSummary[]> {
    try {
      const list = await this.client.subscriptions.list({ customer: providerCustomerId, limit: 100 });
      return list.data.map((sub) => ({
        providerSubscriptionId: sub.id,
        status: sub.status,
        currentPeriodStart: sub.current_period_start ? new Date(sub.current_period_start * 1000) : null,
        currentPeriodEnd: sub.current_period_end ? new Date(sub.current_period_end * 1000) : null,
        cancelAtPeriodEnd: sub.cancel_at_period_end,
        metadata: (sub.metadata ?? {}) as Record<string, unknown>,
      }));
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async pauseSubscription(providerSubscriptionId: string, until?: Date): Promise<void> {
    try {
      const params: Stripe.SubscriptionUpdateParams = {
        pause_collection: { behavior: "void", resumes_at: until ? Math.floor(until.getTime() / 1000) : undefined },
      };
      await this.client.subscriptions.update(providerSubscriptionId, params);
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async resumeSubscription(providerSubscriptionId: string): Promise<void> {
    try {
      await this.client.subscriptions.update(providerSubscriptionId, { pause_collection: "" as unknown as Stripe.Emptyable<Stripe.SubscriptionUpdateParams.PauseCollection> });
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async applyDiscount(providerSubscriptionId: string, couponOrPromotionCode: string): Promise<void> {
    try {
      await this.client.subscriptions.update(providerSubscriptionId, { coupon: couponOrPromotionCode });
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async createPaymentUpdateLink(
    providerSubscriptionId: string,
    returnUrl: string,
  ): Promise<{ url: string; expiresAt: Date | null }> {
    try {
      const sub = await this.client.subscriptions.retrieve(providerSubscriptionId);
      const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
      if (!customerId) {
        throw new PaymentProviderError("subscription har ingen customer", "stripe_no_customer", 400);
      }
      const session = await this.client.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
      });
      return { url: session.url, expiresAt: null };
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async listInvoices(providerSubscriptionId: string, limit = 25): Promise<InvoiceSummary[]> {
    try {
      const list = await this.client.invoices.list({ subscription: providerSubscriptionId, limit: Math.min(limit, 100) });
      return list.data.map((inv) => ({
        providerInvoiceId: inv.id ?? "",
        amount: inv.amount_paid ?? inv.amount_due ?? 0,
        currency: (inv.currency ?? "nok").toUpperCase(),
        status: inv.status ?? "unknown",
        dueDate: inv.due_date ? new Date(inv.due_date * 1000) : null,
        paidAt: inv.status_transitions?.paid_at ? new Date(inv.status_transitions.paid_at * 1000) : null,
        hostedUrl: inv.hosted_invoice_url ?? null,
      }));
    } catch (err: unknown) {
      if (err instanceof Stripe.errors.StripeError) {
        throw new PaymentProviderError(err.message, `stripe_${err.code ?? err.type}`, 400, err);
      }
      throw err;
    }
  }

  async syncEntitlements(providerSubscriptionId: string): Promise<EntitlementSyncResult> {
    const sub = await this.getSubscription(providerSubscriptionId);
    const entitlements: Record<string, boolean | string | number> = {
      status: sub.status,
      active: sub.status === "active" || sub.status === "trialing",
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    };
    if (sub.currentPeriodEnd) {
      entitlements.currentPeriodEnd = sub.currentPeriodEnd.toISOString();
    }
    return {
      provider: "stripe",
      subscriptionId: providerSubscriptionId,
      entitlements,
      syncedAt: new Date(),
    };
  }
}

export { mapPaymentIntentStatus };
