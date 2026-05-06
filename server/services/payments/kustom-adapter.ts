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

/** Maks tillatt avvik mellom Kustom-timestamp og vår klokke for å
 *  godkjenne en webhook (sekunder). 5 min er samme toleranse som Stripe
 *  bruker — nok til å tåle reasonable klokke-skew, men kort nok til at
 *  en lekket signert payload ikke kan replays etter en kort periode. */
const MAX_TIMESTAMP_SKEW_SECONDS = 300;

/** Parser et Kustom-signaturheader-felt og returnerer hex-digesten +
 *  evt. timestamp som ble brukt i HMAC-input.
 *
 *  Støttede formater:
 *   - `sha256=<hex>`
 *   - `t=<unix>,v1=<hex>` (Stripe-stil; flere `vN`-segmenter tillates,
 *     vi velger første `v1`)
 *   - `<hex>` (rå)
 *
 *  Returnerer `{ hex: "", timestamp: null }` hvis input ikke matcher
 *  noe gjenkjent format — kalleren validerer hex-formatet etterpå og
 *  kaster en strukturert feil.
 */
export function parseKustomSignatureHeader(header: string): {
  hex: string;
  timestamp: number | null;
} {
  const trimmed = header.trim();
  if (!trimmed) return { hex: "", timestamp: null };

  // Stripe-stil: t=...,v1=...,v0=...
  if (trimmed.includes("=") && trimmed.includes(",")) {
    const parts = trimmed.split(",").map((p) => p.trim());
    let ts: number | null = null;
    let hex = "";
    for (const p of parts) {
      const eq = p.indexOf("=");
      if (eq < 0) continue;
      const k = p.slice(0, eq).trim().toLowerCase();
      const v = p.slice(eq + 1).trim();
      if (k === "t") ts = Number.parseInt(v, 10);
      else if (k === "v1" && !hex) hex = v;
    }
    if (hex || ts !== null) return { hex, timestamp: ts };
  }

  // GitHub-stil: sha256=<hex>
  const m = /^sha256=(.+)$/i.exec(trimmed);
  if (m) return { hex: m[1].trim(), timestamp: null };

  // Rå hex
  return { hex: trimmed, timestamp: null };
}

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
      idempotencyKey: `session:${args.orderId}`,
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
      idempotencyKey: `refund:${args.paymentId}:${requested}`,
      body: {
        amount: requested,
        reason: args.reason ?? "requested_by_customer",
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

  /**
   * Verifiserer en innkommende Kustom Checkout webhook. Kustom signerer
   * rå-bodyen med HMAC-SHA256(merchantSecret, rawBody) og legger hex-
   * digesten i `X-Kustom-Signature`-headeren (eller `Kustom-Signature`).
   *
   * Vi støtter tre header-formater for å være robuste mot mindre
   * format-endringer fra Kustom og for kompatibilitet med generiske
   * webhook-leverandør-stiler:
   *   1. `<hex>`                    — rå hex-digest
   *   2. `sha256=<hex>`             — GitHub-stil prefix
   *   3. `t=<unix>,v1=<hex>`        — Stripe-stil med timestamp
   *
   * For variant 3 skal `<hex>` matche HMAC over `<unix>.<rawBody>`, og
   * vi avviser timestamps eldre enn `MAX_TIMESTAMP_SKEW_SECONDS` for å
   * blokkere replay-angrep.
   *
   * Alle feil kaster `PaymentProviderError` med `httpStatus=401` slik at
   * route-laget kan returnere 401 uten å ha mutert order-state.
   */
  verifyWebhook(rawBody: Buffer | string, signature: string): VerifyWebhookResult {
    if (!this.webhookSecret) {
      throw new PaymentProviderError("kustom webhook secret missing", "kustom_webhook_secret_missing", 500);
    }
    const sig = (signature ?? "").trim();
    if (!sig) {
      throw new PaymentProviderError("kustom webhook signature missing", "kustom_webhook_unsigned", 401);
    }
    const bodyBuf = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
    if (bodyBuf.length === 0) {
      throw new PaymentProviderError("kustom webhook body empty", "kustom_webhook_body_empty", 401);
    }

    const { hex: providedHex, timestamp } = parseKustomSignatureHeader(sig);
    if (!providedHex || !/^[0-9a-f]+$/i.test(providedHex) || providedHex.length % 2 !== 0) {
      throw new PaymentProviderError(
        "kustom webhook signature malformed",
        "webhook_signature_invalid",
        401,
      );
    }

    if (timestamp !== null) {
      const nowSec = Math.floor(Date.now() / 1000);
      if (!Number.isFinite(timestamp) || Math.abs(nowSec - timestamp) > MAX_TIMESTAMP_SKEW_SECONDS) {
        throw new PaymentProviderError(
          "kustom webhook timestamp outside tolerance window (replay protection)",
          "webhook_signature_invalid",
          401,
        );
      }
    }

    const hmac = crypto.createHmac("sha256", this.webhookSecret);
    if (timestamp !== null) {
      hmac.update(`${timestamp}.`);
    }
    hmac.update(bodyBuf);
    const expectedHex = hmac.digest("hex");

    const expectedBuf = Buffer.from(expectedHex, "hex");
    const providedBuf = Buffer.from(providedHex, "hex");
    if (
      expectedBuf.length === 0
      || providedBuf.length !== expectedBuf.length
      || !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new PaymentProviderError(
        "kustom webhook signature invalid",
        "webhook_signature_invalid",
        401,
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyBuf.toString("utf8"));
    } catch {
      throw new PaymentProviderError("kustom webhook body not JSON", "kustom_webhook_invalid", 400);
    }
    const evt = parsed as { id?: string; type?: string; created?: string; data?: unknown };
    if (!evt.id || typeof evt.id !== "string") {
      // Kustom dokumenterer at hver event har en stabil `id`. Uten den
      // mister vi dedupe-evnen i `payment_events`-UNIQUE-indexet, så vi
      // avviser heller enn å lage en `Date.now()`-basert id som ville
      // gjort retries til distinkte rader.
      throw new PaymentProviderError(
        "kustom webhook payload missing event id",
        "kustom_webhook_invalid",
        401,
      );
    }
    return {
      eventId: evt.id,
      eventType: evt.type ?? "unknown",
      occurredAt: evt.created ? new Date(evt.created) : new Date(),
      data: evt.data ?? evt,
    };
  }

  private async kustomFetch(
    path: string,
    init: { method?: string; body?: unknown; idempotencyKey?: string },
  ): Promise<unknown> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
      "Kustom-Merchant-Id": this.merchantId,
    };
    if (init.idempotencyKey) {
      headers["Idempotency-Key"] = init.idempotencyKey;
    }
    const res = await fetch(url, {
      method: init.method ?? "GET",
      headers,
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
