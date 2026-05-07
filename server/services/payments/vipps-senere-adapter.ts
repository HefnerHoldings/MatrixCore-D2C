// Task #835 — Vipps Senere adapter (ekte Vipps API).
//
// Vipps Senere er Vipps' "Pay Later"-produkt. Det selges av Vipps som et
// merchant-onboarded BNPL-tilbud over den vanlige ePayment v1-API-en
// (kunden velger "Senere" i Vipps-appen etter redirect). Adapteren her
// gjør derfor ekte HTTP-kall mot Vipps når full Vipps-credentials er
// konfigurert i `payment_providers`-raden.
//
// Når raden mangler creds (admin har trykket "aktiver" i Delbetaling og
// senere uten å fylle inn Vipps-API-creds, eller produktet ikke er åpnet
// for merchant ennå), faller adapteren tilbake til en stub som kaster
// `vipps_senere_not_implemented` (501). Det bevarer atferden fra
// Task #822 og lar admin-toggle/feature-gating fortsette å virke uten
// at kassen krasjer.
//
// Webhook-håndtering: signaturverifisering speiler `VippsAdapter`
// (HMAC-SHA256 over rå body). Selve event-dispatchen skjer i
// `vipps-senere-webhook-handler.ts` som gjenbruker `handleVippsEvent`
// med `provider="vipps_senere"` slik at lookups i `payments`-tabellen
// treffer Senere-radene istedenfor de vanlige Vipps-radene.

import crypto from "crypto";
import { db } from "../../db";
import { eq, and } from "drizzle-orm";
import { payments } from "@shared/schema/payments";
import { bnplMetadataField } from "../bnpl-config";
import {
  type PaymentProvider,
  type PaymentProviderMode,
  type PaymentStatus,
  type CreatePaymentIntentArgs,
  type CreatePaymentIntentResult,
  type CreateCheckoutSessionArgs,
  type CreateCheckoutSessionResult,
  type CreateSubscriptionArgs,
  type CreateSubscriptionResult,
  type RefundArgs,
  type RefundResult,
  type VerifyWebhookResult,
  type CapturePaymentArgs,
  type CapturePaymentResult,
  PaymentProviderError,
} from "./payment-provider";
import { mapVippsState } from "./vipps-adapter";

export interface VippsSenereAdapterDeps {
  frontId: string | null;
  providerAccountId: string;
  mode: PaymentProviderMode;
  // Når alle Vipps-creds er satt, brukes ekte API. Hvis noen mangler,
  // oppfører adapteren seg som en stub (501 på alle PSP-kall).
  clientId?: string;
  clientSecret?: string;
  subscriptionKey?: string;
  merchantSerialNumber?: string;
  webhookSecret?: string;
}

const API_BASE: Record<PaymentProviderMode, string> = {
  test: "https://apitest.vipps.no",
  live: "https://api.vipps.no",
};

interface AccessTokenCacheEntry {
  token: string;
  expiresAt: number;
}

const NOT_IMPLEMENTED = (op: string): PaymentProviderError =>
  new PaymentProviderError(
    `Vipps Senere er ikke konfigurert (${op}). Fyll inn Vipps API-creds i admin (Delbetaling og senere → Vipps Senere) når Vipps har åpnet produktet for vår merchant.`,
    "vipps_senere_not_implemented",
    501,
  );

export class VippsSenereAdapter implements PaymentProvider {
  readonly name = "vipps_senere";
  readonly mode: PaymentProviderMode;
  private readonly frontId: string | null;
  private readonly providerAccountId: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly subscriptionKey: string;
  private readonly merchantSerialNumber: string;
  private readonly webhookSecret: string;
  private readonly stub: boolean;
  private tokenCache: AccessTokenCacheEntry | null = null;

  constructor(deps: VippsSenereAdapterDeps) {
    this.frontId = deps.frontId;
    this.providerAccountId = deps.providerAccountId;
    this.mode = deps.mode;
    this.clientId = deps.clientId ?? "";
    this.clientSecret = deps.clientSecret ?? "";
    this.subscriptionKey = deps.subscriptionKey ?? "";
    this.merchantSerialNumber = deps.merchantSerialNumber ?? "";
    this.webhookSecret = deps.webhookSecret ?? "";
    // Stub-mode: minst én cred mangler. Vi krever alle fire for å snakke
    // med Vipps' API. webhookSecret er separat (signatur-verifisering).
    this.stub = !(
      this.clientId &&
      this.clientSecret &&
      this.subscriptionKey &&
      this.merchantSerialNumber
    );
  }

  private get baseUrl(): string {
    return API_BASE[this.mode];
  }

  private async getAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.tokenCache && this.tokenCache.expiresAt > now + 30_000) {
      return this.tokenCache.token;
    }
    const res = await fetch(`${this.baseUrl}/accesstoken/get`, {
      method: "POST",
      headers: {
        "client_id": this.clientId,
        "client_secret": this.clientSecret,
        "Ocp-Apim-Subscription-Key": this.subscriptionKey,
        "Merchant-Serial-Number": this.merchantSerialNumber,
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new PaymentProviderError(
        `vipps_senere token-exchange failed (${res.status}): ${body}`,
        "vipps_senere_auth_failed",
        res.status >= 500 ? 502 : 400,
      );
    }
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      throw new PaymentProviderError(
        "vipps_senere token response missing access_token",
        "vipps_senere_auth_failed",
        502,
      );
    }
    const ttlMs = (Number(json.expires_in ?? 3600) - 60) * 1000;
    this.tokenCache = { token: json.access_token, expiresAt: now + Math.max(ttlMs, 60_000) };
    return json.access_token;
  }

  private async vippsFetch(
    path: string,
    init: { method?: string; body?: unknown; idempotencyKey?: string },
  ): Promise<unknown> {
    const token = await this.getAccessToken();
    const headers: Record<string, string> = {
      "Authorization": `Bearer ${token}`,
      "Ocp-Apim-Subscription-Key": this.subscriptionKey,
      "Merchant-Serial-Number": this.merchantSerialNumber,
      "Vipps-System-Name": "RoyalTan-Matrixcore",
      "Vipps-System-Version": "1.0.0",
      "Content-Type": "application/json",
    };
    if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: init.method ?? "POST",
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const text = await res.text();
    let json: unknown = null;
    if (text) {
      try { json = JSON.parse(text); } catch { /* leave as text */ }
    }
    if (!res.ok) {
      const errCode = (json as { type?: string } | null)?.type ?? `vipps_senere_http_${res.status}`;
      const errMsg =
        (json as { detail?: string } | null)?.detail ??
        (json as { title?: string } | null)?.title ??
        text ??
        `Vipps Senere ${res.status}`;
      throw new PaymentProviderError(errMsg, errCode, res.status >= 500 ? 502 : 400, { status: res.status });
    }
    return json;
  }

  // ------------------------------------------------------------------
  // PaymentProvider implementation
  // ------------------------------------------------------------------

  async createPaymentIntent(args: CreatePaymentIntentArgs): Promise<CreatePaymentIntentResult> {
    if (this.stub) throw NOT_IMPLEMENTED("createPaymentIntent");
    if (args.amount <= 0) {
      throw new PaymentProviderError("amount must be > 0", "invalid_amount", 400);
    }
    if (args.offSession) {
      throw new PaymentProviderError(
        "vipps_senere støtter ikke off-session belasting",
        "vipps_senere_offsession_unsupported",
        400,
      );
    }
    const reference = (args.idempotencyKey ?? `${args.orderId}-${Date.now().toString(36)}`)
      .replace(/[^A-Za-z0-9-]/g, "")
      .slice(0, 50);
    const created = await this.vippsFetch("/epayment/v1/payments", {
      method: "POST",
      idempotencyKey: reference,
      body: {
        reference,
        amount: { value: args.amount, currency: args.currency.toUpperCase() },
        // Vipps Senere er en sub-flow av WALLET; kunden velger "Senere" i
        // Vipps-appen etter redirect. Sub-typen settes i metadata slik at
        // vi kan filtrere `payments`-radene på BNPL-puls.
        paymentMethod: { type: "WALLET" },
        customer: args.customer?.phone
          ? { phoneNumber: args.customer.phone.replace(/^\+/, "") }
          : undefined,
        userFlow: "WEB_REDIRECT",
        returnUrl: (args.metadata?.returnUrl as string | undefined) ?? "https://example.com/return",
        paymentDescription: args.description ?? `Ordre ${args.orderId}`,
        metadata: {
          orderId: args.orderId,
          frontId: this.frontId ?? "",
          bnplMethod: "vipps_senere",
        },
      },
    }) as { redirectUrl?: string; reference?: string };

    const inserted = await db
      .insert(payments)
      .values({
        orderId: args.orderId,
        frontId: this.frontId ?? null,
        provider: "vipps_senere",
        providerAccountId: this.providerAccountId,
        status: "pending",
        amount: args.amount,
        currency: args.currency.toUpperCase(),
        providerPaymentIntentId: reference,
        metadata: {
          mode: this.mode,
          redirectUrl: created.redirectUrl,
          ...(args.metadata ?? {}),
          bnplMethod: "vipps_senere",
        },
      })
      .onConflictDoUpdate({
        target: [payments.provider, payments.providerPaymentIntentId],
        set: { updatedAt: new Date() },
      })
      .returning({ id: payments.id });

    return {
      paymentId: inserted[0].id,
      providerPaymentIntentId: reference,
      clientSecret: created.redirectUrl ?? null,
      status: "pending",
      amount: args.amount,
      currency: args.currency.toUpperCase(),
    };
  }

  async createCheckoutSession(args: CreateCheckoutSessionArgs): Promise<CreateCheckoutSessionResult> {
    if (this.stub) throw NOT_IMPLEMENTED("createCheckoutSession");
    const reference = `${args.orderId}-${Date.now().toString(36)}`
      .replace(/[^A-Za-z0-9-]/g, "")
      .slice(0, 50);
    const created = await this.vippsFetch("/epayment/v1/payments", {
      method: "POST",
      idempotencyKey: reference,
      body: {
        reference,
        amount: { value: args.amount, currency: args.currency.toUpperCase() },
        paymentMethod: { type: "WALLET" },
        customer: args.customer?.phone
          ? { phoneNumber: args.customer.phone.replace(/^\+/, "") }
          : undefined,
        userFlow: "WEB_REDIRECT",
        returnUrl: args.successUrl,
        paymentDescription: args.description ?? `Ordre ${args.orderId}`,
        metadata: {
          orderId: args.orderId,
          frontId: this.frontId ?? "",
          cancelUrl: args.cancelUrl,
          bnplMethod: "vipps_senere",
        },
      },
    }) as { redirectUrl?: string };

    const inserted = await db
      .insert(payments)
      .values({
        orderId: args.orderId,
        frontId: this.frontId ?? null,
        provider: "vipps_senere",
        providerAccountId: this.providerAccountId,
        status: "pending",
        amount: args.amount,
        currency: args.currency.toUpperCase(),
        providerCheckoutSessionId: reference,
        providerPaymentIntentId: reference,
        metadata: {
          mode: this.mode,
          redirectUrl: created.redirectUrl,
          ...(args.metadata ?? {}),
          // bnplMetadataField sørger for at `bnplMethod`-feltet er
          // validert mot `BNPL_METHODS` (samme kontrakt som Klarna/Vipps
          // — se Task #836).
          ...bnplMetadataField(args),
          bnplMethod: "vipps_senere",
        },
      })
      .returning({ id: payments.id });

    return {
      paymentId: inserted[0].id,
      providerCheckoutSessionId: reference,
      redirectUrl: created.redirectUrl ?? "",
    };
  }

  async createSubscription(_args: CreateSubscriptionArgs): Promise<CreateSubscriptionResult> {
    // Senere er en single-purchase BNPL og støtter ikke abonnement.
    throw new PaymentProviderError(
      "vipps_senere støtter ikke abonnement (Recurring). Bruk vipps-adapteren for agreements.",
      "vipps_senere_subscription_unsupported",
      400,
    );
  }

  async cancelSubscription(_providerSubscriptionId: string): Promise<void> {
    throw new PaymentProviderError(
      "vipps_senere har ingen subscriptions å kansellere",
      "vipps_senere_subscription_unsupported",
      400,
    );
  }

  async capturePayment(args: CapturePaymentArgs): Promise<CapturePaymentResult> {
    if (this.stub) throw NOT_IMPLEMENTED("capturePayment");
    const [row] = await db.select().from(payments).where(eq(payments.id, args.paymentId)).limit(1);
    if (!row) throw new PaymentProviderError("payment not found", "payment_not_found", 404);
    if (row.provider !== "vipps_senere") {
      throw new PaymentProviderError("payment not vipps_senere", "payment_wrong_provider", 400);
    }
    if (row.status !== "requires_action" && row.status !== "pending") {
      throw new PaymentProviderError(
        `payment status ${row.status} kan ikke captures`,
        "payment_not_capturable",
        400,
      );
    }
    if (!row.providerPaymentIntentId) {
      throw new PaymentProviderError("missing payment reference", "missing_reference", 400);
    }
    const requested = args.amount ?? Number(row.amount);
    if (requested <= 0 || requested > Number(row.amount)) {
      throw new PaymentProviderError("invalid capture amount", "capture_amount_invalid", 400);
    }
    await this.vippsFetch(
      `/epayment/v1/payments/${encodeURIComponent(row.providerPaymentIntentId)}/capture`,
      {
        method: "POST",
        idempotencyKey: `capture:${args.paymentId}:${requested}`,
        body: { modificationAmount: { value: requested, currency: row.currency.toUpperCase() } },
      },
    );
    await db.update(payments).set({
      status: "succeeded",
      updatedAt: new Date(),
    }).where(eq(payments.id, args.paymentId));
    return { paymentId: args.paymentId, amountCaptured: requested, status: "succeeded" };
  }

  async refund(args: RefundArgs): Promise<RefundResult> {
    if (this.stub) throw NOT_IMPLEMENTED("refund");
    const [row] = await db.select().from(payments).where(eq(payments.id, args.paymentId)).limit(1);
    if (!row) throw new PaymentProviderError("payment not found", "payment_not_found", 404);
    if (row.provider !== "vipps_senere") {
      throw new PaymentProviderError("payment not vipps_senere", "payment_wrong_provider", 400);
    }
    const remaining = Number(row.amount) - Number(row.refundedAmount);
    const requested = args.amount ?? remaining;
    if (requested <= 0 || requested > remaining) {
      throw new PaymentProviderError("invalid refund amount", "refund_amount_invalid", 400);
    }
    if (!row.providerPaymentIntentId) {
      throw new PaymentProviderError("missing payment reference", "missing_reference", 400);
    }
    const refund = await this.vippsFetch(
      `/epayment/v1/payments/${encodeURIComponent(row.providerPaymentIntentId)}/refund`,
      {
        method: "POST",
        idempotencyKey: `refund:${args.paymentId}:${requested}`,
        body: { modificationAmount: { value: requested, currency: row.currency.toUpperCase() } },
      },
    ) as { reference?: string };

    const newRefunded = Number(row.refundedAmount) + requested;
    const newStatus = newRefunded >= Number(row.amount) ? "refunded" : "partially_refunded";
    await db.update(payments).set({
      refundedAmount: newRefunded,
      status: newStatus,
      updatedAt: new Date(),
    }).where(eq(payments.id, args.paymentId));

    return {
      refundId: refund.reference ?? `vipps_senere:refund:${args.paymentId}`,
      amountRefunded: requested,
      status: "succeeded",
    };
  }

  /**
   * Verifiserer en Vipps Senere webhook. Vipps signerer body med
   * HMAC-SHA256(secret, rawBody) og legger base64 i `Authorization`-
   * headeren som "HMAC <base64>" (samme kontrakt som vanlig Vipps
   * ePayment v1). Stub-modus støtter ikke verifikasjon — vi kaster
   * 501 så ruter-laget kan returnere en tydelig feil.
   */
  verifyWebhook(rawBody: Buffer | string, signature: string): VerifyWebhookResult {
    if (!this.webhookSecret) {
      throw new PaymentProviderError(
        "vipps_senere webhook secret missing",
        "webhook_secret_missing",
        500,
      );
    }
    const provided = signature.replace(/^HMAC\s+/i, "").trim();
    const buf = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
    const expected = crypto.createHmac("sha256", this.webhookSecret).update(buf).digest("base64");
    if (
      provided.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
    ) {
      throw new PaymentProviderError(
        "vipps_senere webhook signature mismatch",
        "webhook_signature_invalid",
        400,
      );
    }
    let event: {
      id?: string;
      eventId?: string;
      idempotencyKey?: string;
      eventType?: string;
      type?: string;
      name?: string;
      timestamp?: string;
      reference?: string;
      pspReference?: string;
    };
    try {
      event = JSON.parse(buf.toString("utf8"));
    } catch (err: unknown) {
      throw new PaymentProviderError(
        "vipps_senere webhook body is not JSON",
        "webhook_body_invalid",
        400,
        err,
      );
    }
    const reference = event.reference ?? event.pspReference ?? "";
    const eventType = event.eventType ?? event.type ?? event.name ?? "unknown";
    const eventId = event.idempotencyKey
      ?? event.id
      ?? event.eventId
      ?? `${reference}:${eventType}:${event.timestamp ?? "no-ts"}`;
    const occurredAt = event.timestamp ? new Date(event.timestamp) : new Date();
    return { eventId, eventType, occurredAt, data: event };
  }

  /**
   * Task #1365 — henter live ePayment-status fra Vipps for en gitt
   * `reference` (= `providerPaymentIntentId`). Brukes av nattlig
   * Senere-reconcile (`vipps-senere-reconcile.ts`) for å speile statusen
   * til Senere-rader hvis webhooks har gått tapt. Returnerer mappet
   * `PaymentStatus` + rå Vipps-state slik at reconcileren kan logge
   * avviket presist. Mirror av `VippsAdapter.getEpaymentStatus`.
   *
   * I stub-modus (manglende creds) kaster vi 501 så reconcileren kan
   * telle raden som "skipped" og admin ser tydelig at adapteren ikke
   * er fullt konfigurert.
   */
  async getEpaymentStatus(reference: string): Promise<{
    state: string;
    status: PaymentStatus;
  }> {
    if (this.stub) throw NOT_IMPLEMENTED("getEpaymentStatus");
    try {
      const data = await this.vippsFetch(
        `/epayment/v1/payments/${encodeURIComponent(reference)}`,
        { method: "GET" },
      ) as { state?: string };
      return {
        state: (data.state ?? "").toUpperCase(),
        status: mapVippsState(data.state),
      };
    } catch (err: unknown) {
      const causeStatus = (err as { cause?: { status?: number }; code?: string })?.cause?.status;
      const code = (err as { code?: string })?.code;
      if (causeStatus === 404 || code === "vipps_senere_http_404") {
        return { state: "NOT_FOUND", status: "failed" };
      }
      throw err;
    }
  }

  describe(): { frontId: string | null; providerAccountId: string; stub: boolean } {
    return { frontId: this.frontId, providerAccountId: this.providerAccountId, stub: this.stub };
  }
}
