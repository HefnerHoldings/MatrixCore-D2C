// Task #229 (T8) — `KlarnaAdapter`.
//
// Implementerer `PaymentProvider`-interface mot Klarna Checkout v3 +
// Order Management v1. Det finnes ingen offisiell Node-SDK; vi bygger
// en tynn klient over `fetch`. Klarna har INGEN egen recurring/agreement-
// modell på samme måte som Vipps eller Stripe — `createSubscription`
// kaster derfor `PaymentProviderError` med klar feilmelding. Renewal
// håndteres da som vanlig faktura/checkout-bestilling.

import crypto from "crypto";
import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { payments } from "@shared/schema/payments";
import { bnplMetadataField } from "../bnpl-config";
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

export type KlarnaRegion = "eu" | "na" | "oc";
export type KlarnaProductCode = "pay_now" | "pay_later" | "pay_over_time";

export interface KlarnaAdapterDeps {
  frontId: string | null;
  providerAccountId: string;
  mode: PaymentProviderMode;
  username: string;                 // = paymentProviders.publishableKey
  password: string;                 // = paymentProviders.secretKey
  webhookSecret: string;            // shared bearer token for push-callback
  region: KlarnaRegion;
  enabledProducts: KlarnaProductCode[];
}

const API_BASE: Record<PaymentProviderMode, Record<KlarnaRegion, string>> = {
  test: {
    eu: "https://api.playground.klarna.com",
    na: "https://api-na.playground.klarna.com",
    oc: "https://api-oc.playground.klarna.com",
  },
  live: {
    eu: "https://api.klarna.com",
    na: "https://api-na.klarna.com",
    oc: "https://api-oc.klarna.com",
  },
};

/**
 * Mapper Klarna order-status til vår interne `PaymentStatus`.
 *  - AUTHORIZED  : kunden har bekreftet, men varer er ikke sendt enda.
 *                  Kreditbeslutning godkjent → `requires_action` markerer
 *                  at vi må capture (vanligvis ved sending) før penger
 *                  bevegelser. Ved `pay_now` (Sofort) er state direkte
 *                  CAPTURED.
 *  - PART_CAPTURED / CAPTURED : `succeeded`.
 *  - CANCELLED    : `cancelled`.
 *  - EXPIRED      : `cancelled`.
 *  - REJECTED     : `failed`.
 */
export function mapKlarnaStatus(status: string | undefined | null): PaymentStatus {
  switch ((status ?? "").toUpperCase()) {
    case "AUTHORIZED":
      return "requires_action";
    case "CAPTURED":
    case "PART_CAPTURED":
      return "succeeded";
    case "CANCELLED":
    case "EXPIRED":
      return "cancelled";
    case "REJECTED":
      return "failed";
    default:
      return "pending";
  }
}

const PRODUCT_CATEGORY: Record<KlarnaProductCode, string> = {
  pay_now: "pay_now",
  pay_later: "pay_later",
  pay_over_time: "pay_over_time",
};

export class KlarnaAdapter implements PaymentProvider, BillingProviderAdapter {
  readonly name = "klarna";
  readonly mode: PaymentProviderMode;
  private readonly frontId: string | null;
  private readonly providerAccountId: string;
  private readonly username: string;
  private readonly password: string;
  private readonly webhookSecret: string;
  private readonly region: KlarnaRegion;
  private readonly enabledProducts: KlarnaProductCode[];

  constructor(deps: KlarnaAdapterDeps) {
    if (!deps.username || !deps.password) {
      throw new PaymentProviderError(
        "klarna credentials missing (username + password required)",
        "klarna_credentials_missing",
        500,
      );
    }
    this.frontId = deps.frontId;
    this.providerAccountId = deps.providerAccountId;
    this.mode = deps.mode;
    this.username = deps.username;
    this.password = deps.password;
    this.webhookSecret = deps.webhookSecret;
    this.region = deps.region;
    this.enabledProducts = deps.enabledProducts.length > 0
      ? deps.enabledProducts
      : ["pay_now", "pay_later", "pay_over_time"];
  }

  private get baseUrl(): string {
    return API_BASE[this.mode][this.region];
  }

  private get authHeader(): string {
    const token = Buffer.from(`${this.username}:${this.password}`).toString("base64");
    return `Basic ${token}`;
  }

  /**
   * Public GET-helper brukt av payouts-service for å hente Settlement-rapporter
   * fra `/settlements/v1/payouts`. Returnerer rå JSON.
   */
  async getRaw(path: string): Promise<unknown> {
    return this.klarnaFetch(path, { method: "GET" });
  }

  private async klarnaFetch(path: string, init: { method?: string; body?: unknown }): Promise<unknown> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: init.method ?? "POST",
      headers: {
        "Authorization": this.authHeader,
        "Content-Type": "application/json",
        "Accept": "application/json",
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const text = await res.text();
    let json: unknown = null;
    if (text) { try { json = JSON.parse(text); } catch { /* keep text */ } }
    if (!res.ok) {
      const err = json as { error_code?: string; error_messages?: string[] } | null;
      const code = err?.error_code ?? `klarna_http_${res.status}`;
      const msg = err?.error_messages?.join("; ") ?? text ?? `Klarna ${res.status}`;
      throw new PaymentProviderError(msg, code, res.status >= 500 ? 502 : res.status);
    }
    return json;
  }

  // ------------------------------------------------------------------
  // PaymentProvider implementation
  // ------------------------------------------------------------------

  async createPaymentIntent(args: CreatePaymentIntentArgs): Promise<CreatePaymentIntentResult> {
    if (args.amount <= 0) {
      throw new PaymentProviderError("amount must be > 0", "invalid_amount", 400);
    }
    if (args.offSession) {
      throw new PaymentProviderError(
        "klarna har ingen off-session belasting — bruk Order Management for å fakturere kunden",
        "klarna_offsession_unsupported",
        400,
      );
    }
    // Klarna har ingen "intent uten omdirigering" — vi rerouterer til
    // createCheckoutSession som returnerer redirect-URL i `clientSecret`.
    const checkout = await this.createCheckoutSession({
      orderId: args.orderId,
      amount: args.amount,
      currency: args.currency,
      customer: args.customer,
      successUrl: (args.metadata?.successUrl as string | undefined) ?? "https://example.com/success?orderId={checkout.order.id}",
      cancelUrl: (args.metadata?.cancelUrl as string | undefined) ?? "https://example.com/cancel?orderId={checkout.order.id}",
      description: args.description,
      metadata: Object.fromEntries(Object.entries(args.metadata ?? {}).filter(([, v]) => typeof v === "string")) as Record<string, string>,
    });
    return {
      paymentId: checkout.paymentId,
      providerPaymentIntentId: checkout.providerCheckoutSessionId,
      clientSecret: checkout.redirectUrl,
      status: "pending",
      amount: args.amount,
      currency: args.currency.toUpperCase(),
    };
  }

  async createCheckoutSession(args: CreateCheckoutSessionArgs): Promise<CreateCheckoutSessionResult> {
    const purchaseCountry = args.metadata?.purchase_country ?? this.defaultCountry();
    const locale = args.metadata?.locale ?? this.defaultLocale(purchaseCountry);
    const created = await this.klarnaFetch("/checkout/v3/orders", {
      method: "POST",
      body: {
        purchase_country: purchaseCountry,
        purchase_currency: args.currency.toUpperCase(),
        locale,
        order_amount: args.amount,
        order_tax_amount: 0,
        order_lines: [{
          type: "physical",
          name: args.description ?? `Ordre ${args.orderId}`,
          quantity: 1,
          unit_price: args.amount,
          tax_rate: 0,
          total_amount: args.amount,
          total_tax_amount: 0,
          reference: args.orderId,
        }],
        merchant_urls: {
          terms: args.metadata?.termsUrl ?? `${args.successUrl}?terms=1`,
          checkout: args.successUrl,
          confirmation: args.successUrl,
          push: args.metadata?.pushUrl ?? "",
        },
        customer: args.customer?.email ? { email: args.customer.email } : undefined,
        shipping_address: args.customer?.email ? { email: args.customer.email } : undefined,
        merchant_reference1: args.orderId,
        merchant_data: JSON.stringify({ orderId: args.orderId, frontId: this.frontId }),
        allowed_customer_types: ["person"],
        options: {
          allowed_customer_types: ["person"],
          // Task #822 — eksplisitt liste over Klarna-produkter vi tillater
          // i widget-en. Klarna kombinert med admin-konfig: vi sender bare
          // de produktene som er aktivert per-front. Klarna ignorerer
          // ukjente verdier; vi mapper til Klarnas kategori-koder.
          allowed_payment_methods: (() => {
            // Task #822 — hvis kassen sender en spesifikk bnplMethod (kunden
            // har valgt f.eks. "Del opp i 3" i UI), låser vi widget-en til
            // det produktet alene. Ellers tilbys hele per-front-listen.
            const sel = args.metadata?.bnplMethod;
            if (sel === "klarna_pay_now") return [PRODUCT_CATEGORY.pay_now];
            if (sel === "klarna_pay_later") return [PRODUCT_CATEGORY.pay_later];
            if (sel === "klarna_pay_over_time") return [PRODUCT_CATEGORY.pay_over_time];
            return this.enabledProducts.map((p) => PRODUCT_CATEGORY[p]);
          })(),
        },
      },
    }) as { order_id?: string; html_snippet?: string; status?: string };

    if (!created.order_id) {
      throw new PaymentProviderError("klarna did not return order_id", "klarna_order_failed", 502);
    }

    const inserted = await db
      .insert(payments)
      .values({
        orderId: args.orderId,
        frontId: this.frontId ?? null,
        provider: "klarna",
        providerAccountId: this.providerAccountId,
        status: "pending",
        amount: args.amount,
        currency: args.currency.toUpperCase(),
        providerCheckoutSessionId: created.order_id,
        providerPaymentIntentId: created.order_id,
        metadata: {
          mode: this.mode,
          region: this.region,
          enabledProducts: this.enabledProducts,
          htmlSnippet: created.html_snippet,
          ...(args.metadata ?? {}),
          // Task #836 — eksplisitt persistering av valgt BNPL-metode.
          // Spreaden over inkluderer den allerede via `args.metadata`,
          // men `bnplMetadataField` validerer mot `BNPL_METHODS` og
          // sikrer at `kpi-bnpl-puls`-aggregatet (som leser
          // `payments.metadata->>'bnplMethod'`) aldri blir stille brutt
          // av en framtidig refaktor som filtrerer `args.metadata`.
          ...bnplMetadataField(args),
        },
      })
      .returning({ id: payments.id });

    return {
      paymentId: inserted[0].id,
      providerCheckoutSessionId: created.order_id,
      // Klarna er widget-basert — `redirectUrl` er en URL hvor vi
      // injiserer html_snippet. Resten av plattformen treats det som
      // `clientSecret` for Klarna.
      redirectUrl: args.successUrl.replace("{checkout.order.id}", created.order_id),
      htmlSnippet: created.html_snippet,
    };
  }

  async createSubscription(_args: CreateSubscriptionArgs): Promise<CreateSubscriptionResult> {
    throw new PaymentProviderError(
      "Klarna har ingen native recurring-subscription — bruk createCheckoutSession per fornyelse, eller velg Vipps/Stripe for abonnement.",
      "klarna_recurring_unsupported",
      501,
    );
  }

  async cancelSubscription(_providerSubscriptionId: string): Promise<void> {
    throw new PaymentProviderError(
      "Klarna har ingen native recurring-subscription å kansellere.",
      "klarna_recurring_unsupported",
      501,
    );
  }

  async refund(args: RefundArgs): Promise<RefundResult> {
    const [row] = await db.select().from(payments).where(eq(payments.id, args.paymentId)).limit(1);
    if (!row) throw new PaymentProviderError("payment not found", "payment_not_found", 404);
    if (row.provider !== "klarna") {
      throw new PaymentProviderError("payment not klarna", "payment_wrong_provider", 400);
    }
    const remaining = Number(row.amount) - Number(row.refundedAmount);
    const requested = args.amount ?? remaining;
    if (requested <= 0 || requested > remaining) {
      throw new PaymentProviderError("invalid refund amount", "refund_amount_invalid", 400);
    }
    if (!row.providerPaymentIntentId) {
      throw new PaymentProviderError("missing klarna order_id", "missing_order_id", 400);
    }
    await this.klarnaFetch(`/ordermanagement/v1/orders/${encodeURIComponent(row.providerPaymentIntentId)}/refunds`, {
      method: "POST",
      body: {
        refunded_amount: requested,
        description: args.reason ?? "refund",
      },
    });

    const newRefunded = Number(row.refundedAmount) + requested;
    const newStatus = newRefunded >= Number(row.amount) ? "refunded" : "partially_refunded";
    await db.update(payments).set({
      refundedAmount: newRefunded,
      status: newStatus,
      updatedAt: new Date(),
    }).where(eq(payments.id, args.paymentId));

    return {
      refundId: `klarna:refund:${row.providerPaymentIntentId}:${requested}`,
      amountRefunded: requested,
      status: "succeeded",
    };
  }

  /**
   * Capture en autorisert Klarna-ordre. Brukes vanligvis ved sending av
   * fysiske varer (eller umiddelbart for `pay_now`/SOFORT). Eksponert som
   * en hjelpemetode siden den ikke er en del av `PaymentProvider`.
   */
  async captureOrder(orderId: string, amount: number): Promise<void> {
    await this.klarnaFetch(`/ordermanagement/v1/orders/${encodeURIComponent(orderId)}/captures`, {
      method: "POST",
      body: { captured_amount: amount, description: "capture on shipment" },
    });
  }

  /**
   * Hent ordre fra Klarna. Brukes av webhook-handler for å oversette
   * push-notifications (som er signalbaserte uten payload) til
   * konkrete state-overganger.
   */
  async fetchOrder(orderId: string): Promise<{ status?: string; captured_amount?: number; refunded_amount?: number; fraud_status?: string } | null> {
    try {
      const json = await this.klarnaFetch(`/ordermanagement/v1/orders/${encodeURIComponent(orderId)}`, {
        method: "GET",
      }) as { status?: string; captured_amount?: number; refunded_amount?: number; fraud_status?: string };
      return json;
    } catch (err: unknown) {
      if (err instanceof PaymentProviderError && err.code === "klarna_http_404") return null;
      throw err;
    }
  }

  /**
   * Verifiserer en Klarna push notification. Klarna selv signerer ikke
   * push-meldinger. Vi krever derfor en bearer-token i `Authorization`-
   * headeren som matcher `webhookSecret` (konfigureres som del av push-
   * URL-en i Klarna admin: `…?token=…` eller via egen header).
   */
  verifyWebhook(rawBody: Buffer | string, signature: string): VerifyWebhookResult {
    if (!this.webhookSecret) {
      throw new PaymentProviderError("klarna webhook secret missing", "webhook_secret_missing", 500);
    }
    const provided = signature.replace(/^Bearer\s+/i, "").trim();
    if (provided.length === 0
        || provided.length !== this.webhookSecret.length
        || !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(this.webhookSecret))) {
      throw new PaymentProviderError("klarna webhook auth mismatch", "webhook_signature_invalid", 401);
    }
    const buf = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
    let body: { order_id?: string; event_type?: string; eventId?: string; status?: string; timestamp?: string } = {};
    if (buf.length > 0) {
      try { body = JSON.parse(buf.toString("utf8")); }
      catch (err: unknown) {
        throw new PaymentProviderError("klarna webhook body is not JSON", "webhook_body_invalid", 400, err);
      }
    }
    const eventType = body.event_type ?? "klarna.order.push";
    const orderId = body.order_id ?? "";
    // Klarna sender ikke et stabilt event-id. Vi konstruerer en
    // deterministisk id fra (order_id, event_type, fraud_status,
    // status) — slik at Klarna sin retry av samme push gir samme id og
    // dedupes i `payment_events`. ALDRI bruk Date.now() her, da går
    // dedupe i stykker ved retry.
    const fraudStatus = String((body as { fraud_status?: string }).fraud_status ?? "").toUpperCase();
    const status = String(body.status ?? "").toUpperCase();
    const eventId = body.eventId
      ?? `klarna:${orderId}:${eventType}:${fraudStatus || status || "noop"}`;
    return {
      eventId,
      eventType,
      occurredAt: body.timestamp ? new Date(body.timestamp) : new Date(),
      data: { ...body, _orderId: orderId },
    };
  }

  private defaultCountry(): string {
    if (this.region === "na") return "US";
    if (this.region === "oc") return "AU";
    return "NO";
  }

  private defaultLocale(country: string): string {
    switch (country.toUpperCase()) {
      case "NO": return "nb-NO";
      case "SE": return "sv-SE";
      case "DK": return "da-DK";
      case "FI": return "fi-FI";
      case "DE": return "de-DE";
      case "GB": return "en-GB";
      case "US": return "en-US";
      case "AU": return "en-AU";
      default: return "en-GB";
    }
  }

  // =====================================================================
  // Task #3143 — BillingProviderAdapter implementation (noop-stubs)
  // Klarna har ingen recurring subscription-management API. Alle metoder
  // kaster BillingProviderUnsupportedError.
  // =====================================================================

  async getSubscription(_providerSubscriptionId: string): Promise<SubscriptionSummary> {
    throw new BillingProviderUnsupportedError("klarna", "getSubscription");
  }

  async listSubscriptions(_providerCustomerId: string): Promise<SubscriptionSummary[]> {
    throw new BillingProviderUnsupportedError("klarna", "listSubscriptions");
  }

  async pauseSubscription(_providerSubscriptionId: string, _until?: Date): Promise<void> {
    throw new BillingProviderUnsupportedError("klarna", "pauseSubscription");
  }

  async resumeSubscription(_providerSubscriptionId: string): Promise<void> {
    throw new BillingProviderUnsupportedError("klarna", "resumeSubscription");
  }

  async applyDiscount(_providerSubscriptionId: string, _couponOrPromotionCode: string): Promise<void> {
    throw new BillingProviderUnsupportedError("klarna", "applyDiscount");
  }

  async createPaymentUpdateLink(
    _providerSubscriptionId: string,
    _returnUrl: string,
  ): Promise<{ url: string; expiresAt: Date | null }> {
    throw new BillingProviderUnsupportedError("klarna", "createPaymentUpdateLink");
  }

  async listInvoices(_providerSubscriptionId: string, _limit?: number): Promise<InvoiceSummary[]> {
    throw new BillingProviderUnsupportedError("klarna", "listInvoices");
  }

  async syncEntitlements(_providerSubscriptionId: string): Promise<EntitlementSyncResult> {
    throw new BillingProviderUnsupportedError("klarna", "syncEntitlements");
  }
}
