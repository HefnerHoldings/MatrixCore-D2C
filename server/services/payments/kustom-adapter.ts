// Task #753 — KustomAdapter (Vipps Checkout → Kustom-migrasjon).
// Implementerer PaymentProvider for Kustom Checkout. Vipps Recurring/ePayment
// fortsetter via vipps-adapter.ts og er ikke berørt.
import { db } from "../../db";
import { eq } from "drizzle-orm";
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
  PaymentProviderError,
} from "./payment-provider";
import { logger } from "../../logger";
import crypto from "crypto";

const TAG = "KustomAdapter";

const KUSTOM_BASE_URL: Record<PaymentProviderMode, string> = {
  test: "https://api.sandbox.kustom.co",
  live: "https://api.kustom.co",
};

export interface KustomAdapterDeps {
  frontId: string | null;
  providerAccountId: string;
  mode: PaymentProviderMode;
  apiKey: string;
  merchantId: string;
  webhookSecret: string;
}

export class KustomAdapter implements PaymentProvider {
  readonly name = "kustom";
  readonly mode: PaymentProviderMode;
  private readonly frontId: string | null;
  private readonly providerAccountId: string;
  private readonly apiKey: string;
  private readonly merchantId: string;
  private readonly webhookSecret: string;
  private readonly baseUrl: string;

  constructor(deps: KustomAdapterDeps) {
    this.mode = deps.mode;
    this.frontId = deps.frontId;
    this.providerAccountId = deps.providerAccountId;
    this.apiKey = deps.apiKey;
    this.merchantId = deps.merchantId;
    this.webhookSecret = deps.webhookSecret;
    this.baseUrl = KUSTOM_BASE_URL[deps.mode];
    if (!this.apiKey || !this.merchantId) {
      throw new PaymentProviderError(
        "kustom credentials incomplete (apiKey/merchantId required)",
        "kustom_credentials_missing",
        500,
      );
    }
  }

  async createPaymentIntent(_args: CreatePaymentIntentArgs): Promise<CreatePaymentIntentResult> {
    throw new PaymentProviderError(
      "kustom støtter kun checkout-session-flyt — bruk createCheckoutSession",
      "kustom_intent_unsupported",
      400,
    );
  }

  async createCheckoutSession(args: CreateCheckoutSessionArgs): Promise<CreateCheckoutSessionResult> {
    const reference = `${args.orderId}-${Date.now().toString(36)}`.replace(/[^A-Za-z0-9-]/g, "").slice(0, 64);
    const created = await this.kustomFetch("/checkout/v1/sessions", {
      method: "POST",
      body: {
        merchant_id: this.merchantId,
        reference,
        order: {
          amount: args.amount,
          currency: args.currency.toUpperCase(),
          description: args.description ?? `Ordre ${args.orderId}`,
        },
        customer: args.customer
          ? {
              email: args.customer.email ?? null,
              phone: args.customer.phone ?? null,
              name: args.customer.name ?? null,
            }
          : undefined,
        urls: {
          success: args.successUrl,
          cancel: args.cancelUrl,
        },
        metadata: { ...(args.metadata ?? {}), orderId: args.orderId, frontId: this.frontId ?? "" },
      },
    }) as { redirect_url?: string; session_id?: string };

    if (!created.session_id || !created.redirect_url) {
      throw new PaymentProviderError(
        "kustom session creation returned incomplete response (session_id/redirect_url missing)",
        "kustom_session_invalid_response",
        502,
      );
    }
    const sessionId = created.session_id;
    const inserted = await db
      .insert(payments)
      .values({
        orderId: args.orderId,
        frontId: this.frontId ?? null,
        provider: "kustom",
        providerAccountId: this.providerAccountId,
        status: "pending",
        amount: args.amount,
        currency: args.currency.toUpperCase(),
        providerCheckoutSessionId: sessionId,
        providerPaymentIntentId: reference,
        metadata: { mode: this.mode, redirectUrl: created.redirect_url, reference, ...(args.metadata ?? {}) },
      })
      .returning({ id: payments.id });

    return {
      paymentId: inserted[0].id,
      providerCheckoutSessionId: sessionId,
      redirectUrl: created.redirect_url,
    };
  }

  async createSubscription(_args: CreateSubscriptionArgs): Promise<CreateSubscriptionResult> {
    throw new PaymentProviderError(
      "kustom håndterer ikke abonnementer — bruk Vipps Recurring",
      "kustom_subscriptions_unsupported",
      400,
    );
  }

  async cancelSubscription(_id: string): Promise<void> {
    throw new PaymentProviderError(
      "kustom håndterer ikke abonnementer — bruk Vipps Recurring",
      "kustom_subscriptions_unsupported",
      400,
    );
  }

  async refund(args: RefundArgs): Promise<RefundResult> {
    // args.paymentId er vår interne payments.id — slå opp providerens
    // sesjon-id før vi kaller Kustom.
    const [row] = await db.select().from(payments).where(eq(payments.id, args.paymentId)).limit(1);
    if (!row) throw new PaymentProviderError("payment not found", "payment_not_found", 404);
    if (row.provider !== "kustom") {
      throw new PaymentProviderError("payment not kustom", "payment_wrong_provider", 400);
    }
    const sessionRef = row.providerCheckoutSessionId ?? row.providerPaymentIntentId;
    if (!sessionRef) {
      throw new PaymentProviderError("missing kustom session reference", "missing_reference", 400);
    }
    const remaining = Number(row.amount) - Number(row.refundedAmount);
    const requested = args.amount ?? remaining;
    if (requested <= 0 || requested > remaining) {
      throw new PaymentProviderError("invalid refund amount", "refund_amount_invalid", 400);
    }
    const result = await this.kustomFetch(`/checkout/v1/sessions/${encodeURIComponent(sessionRef)}/refunds`, {
      method: "POST",
      body: {
        amount: requested,
        reason: args.reason ?? "requested_by_customer",
        idempotency_key: `refund:${args.paymentId}:${requested}`,
      },
    }) as { refund_id?: string; amount_refunded?: number; status?: string };

    // Lokal payments-tilstand oppdateres _kun_ via webhook (refund.succeeded)
    // for å unngå double-count: API-svaret etterfølges alltid av en webhook
    // med samme refund_id, og webhook-dedupe (payment_events UNIQUE) sørger
    // for nøyaktig én tilstands-overgang per refusjon.
    return {
      refundId: result.refund_id ?? `kustom-refund-${Date.now()}`,
      amountRefunded: result.amount_refunded ?? requested,
      status: result.status === "succeeded" ? "succeeded" : "pending",
    };
  }

  verifyWebhook(rawBody: Buffer | string, signature: string): VerifyWebhookResult {
    if (!this.webhookSecret) {
      throw new PaymentProviderError("kustom webhook secret missing", "kustom_webhook_secret_missing", 500);
    }
    if (!signature) {
      throw new PaymentProviderError("kustom webhook signature missing", "kustom_webhook_unsigned", 401);
    }
    const body = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
    const expected = crypto
      .createHmac("sha256", this.webhookSecret)
      .update(body)
      .digest("hex");
    const provided = signature.replace(/^sha256=/i, "").trim();
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(provided, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new PaymentProviderError("kustom webhook signature invalid", "webhook_signature_invalid", 401);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new PaymentProviderError("kustom webhook body not JSON", "kustom_webhook_invalid", 400);
    }
    const evt = parsed as { id?: string; type?: string; created?: string; data?: unknown };
    return {
      eventId: evt.id ?? `kustom-${Date.now()}`,
      eventType: evt.type ?? "unknown",
      occurredAt: evt.created ? new Date(evt.created) : new Date(),
      data: evt.data ?? evt,
    };
  }

  private async kustomFetch(path: string, init: { method?: string; body?: unknown }): Promise<unknown> {
    const url = `${this.baseUrl}${path}`;
    const res = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        "Kustom-Merchant-Id": this.merchantId,
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      logger.warn(TAG, `kustom ${init.method ?? "GET"} ${path} failed: ${res.status} ${text}`);
      throw new PaymentProviderError(
        `kustom ${path} failed (${res.status}): ${text}`,
        `kustom_http_${res.status}`,
        res.status >= 500 ? 502 : 400,
      );
    }
    if (res.status === 204) return {};
    return res.json();
  }
}
