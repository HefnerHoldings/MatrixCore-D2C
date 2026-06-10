// Task #229 (T8) — `VippsAdapter`.
//
// Implementerer `PaymentProvider`-interface mot Vipps ePayment v1 + Recurring
// v3. Det finnes ingen offisiell Node-SDK; vi bygger en tynn klient over
// `fetch`. Alle credentials hentes via `payment-provider-registry.ts` per
// front. Kasser `PaymentProviderError` på all feil så ruter-/UI-laget kan
// returnere riktig HTTP-status.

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
  type CapturePaymentArgs,
  type CapturePaymentResult,
  PaymentProviderError,
} from "./payment-provider";

export interface VippsAdapterDeps {
  frontId: string | null;
  providerAccountId: string;
  mode: PaymentProviderMode;
  clientId: string;
  clientSecret: string;            // = paymentProviders.secretKey
  subscriptionKey: string;
  merchantSerialNumber: string;
  webhookSecret: string;
}

const API_BASE: Record<PaymentProviderMode, string> = {
  test: "https://apitest.vipps.no",
  live: "https://api.vipps.no",
};

interface AccessTokenCacheEntry {
  token: string;
  expiresAt: number;
}

/**
 * Robust 404-deteksjon for feil kastet av `vippsFetch`. Kan ikke bare
 * sjekke `code === "vipps_http_404"` fordi Vipps' problem-payload kan
 * sette en typed `type`-felt som overstyrer fallback-koden. Vi leser derfor
 * også rå-status fra `cause.status` (satt av `vippsFetch`).
 */
function isVippsNotFound(err: unknown): boolean {
  if (!(err instanceof PaymentProviderError)) return false;
  if (err.code === "vipps_http_404") return true;
  const causeStatus = (err.cause as { status?: number } | undefined)?.status;
  return causeStatus === 404;
}

/**
 * Mapper Vipps ePayment-status til vår interne `PaymentStatus`. Listen er
 * komplett mht. v1-states; ukjent status faller tilbake til `pending`.
 */
export function mapVippsState(state: string | undefined | null): PaymentStatus {
  switch ((state ?? "").toUpperCase()) {
    case "AUTHORIZED":
      return "requires_action"; // venter på capture i fanger-flyt
    case "CAPTURED":
      return "succeeded";
    case "REFUNDED":
      return "refunded";
    case "PARTIALLY_REFUNDED":
      return "partially_refunded";
    case "ABORTED":
    case "EXPIRED":
    case "TERMINATED":
      return "cancelled";
    case "FAILED":
      return "failed";
    case "CREATED":
    default:
      return "pending";
  }
}

export class VippsAdapter implements PaymentProvider {
  readonly name = "vipps";
  readonly mode: PaymentProviderMode;
  private readonly frontId: string | null;
  private readonly providerAccountId: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly subscriptionKey: string;
  private readonly merchantSerialNumber: string;
  private readonly webhookSecret: string;
  private tokenCache: AccessTokenCacheEntry | null = null;

  constructor(deps: VippsAdapterDeps) {
    if (!deps.clientSecret || !deps.clientId || !deps.subscriptionKey || !deps.merchantSerialNumber) {
      throw new PaymentProviderError(
        "vipps credentials incomplete (clientId/clientSecret/subscriptionKey/msn required)",
        "vipps_credentials_missing",
        500,
      );
    }
    this.frontId = deps.frontId;
    this.providerAccountId = deps.providerAccountId;
    this.mode = deps.mode;
    this.clientId = deps.clientId;
    this.clientSecret = deps.clientSecret;
    this.subscriptionKey = deps.subscriptionKey;
    this.merchantSerialNumber = deps.merchantSerialNumber;
    this.webhookSecret = deps.webhookSecret;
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
        `vipps token-exchange failed (${res.status}): ${body}`,
        "vipps_auth_failed",
        res.status >= 500 ? 502 : 400,
      );
    }
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      throw new PaymentProviderError("vipps token response missing access_token", "vipps_auth_failed", 502);
    }
    const ttlMs = (Number(json.expires_in ?? 3600) - 60) * 1000;
    this.tokenCache = { token: json.access_token, expiresAt: now + Math.max(ttlMs, 60_000) };
    return json.access_token;
  }

  /**
   * Public GET-helper brukt av payouts-service for Settlement Reports
   * (`/report/v1/...`). Returnerer rå JSON.
   */
  async getRaw(path: string): Promise<unknown> {
    return this.vippsFetch(path, { method: "GET" });
  }

  /**
   * Task #2773 — Engangs ePayment for membership-gaver. Skiller seg fra
   * `createPaymentIntent` ved at den ikke er bundet til en ordre — vi
   * sender vilkårlig metadata (inkl. giftId) videre slik at webhook-
   * handleren kan slå opp gaven, og persistering av `payments`-raden
   * gjøres av kalleren (gifting.startGiftCheckout).
   */
  async createGiftOneOffPayment(args: {
    reference: string;
    amountOre: number;
    currency: string;
    description?: string;
    returnUrl: string;
    metadata: Record<string, string>;
    customerPhone?: string | null;
  }): Promise<{ reference: string; redirectUrl: string | null }> {
    if (args.amountOre <= 0) {
      throw new PaymentProviderError("amount must be > 0", "invalid_amount", 400);
    }
    const reference = args.reference.replace(/[^A-Za-z0-9-]/g, "").slice(0, 50);
    const created = await this.vippsFetch("/epayment/v1/payments", {
      method: "POST",
      idempotencyKey: reference,
      body: {
        reference,
        amount: { value: args.amountOre, currency: args.currency.toUpperCase() },
        paymentMethod: { type: "WALLET" },
        customer: args.customerPhone
          ? { phoneNumber: args.customerPhone.replace(/^\+/, "") }
          : undefined,
        userFlow: "WEB_REDIRECT",
        returnUrl: args.returnUrl,
        paymentDescription: args.description ?? `Gave ${reference}`,
        metadata: args.metadata,
      },
    }) as { redirectUrl?: string };
    return { reference, redirectUrl: created.redirectUrl ?? null };
  }

  private async vippsFetch(path: string, init: { method?: string; body?: unknown; idempotencyKey?: string }): Promise<unknown> {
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
      const errCode = (json as { type?: string; detail?: string } | null)?.type ?? `vipps_http_${res.status}`;
      const errMsg = (json as { detail?: string; title?: string } | null)?.detail
        ?? (json as { title?: string } | null)?.title
        ?? text
        ?? `Vipps ${res.status}`;
      // Eksponer rå HTTP-status via `cause` så callere kan skille 404 fra
      // andre 4xx selv når Vipps' problem-payload setter `type` (som blir
      // `code`) til noe annet enn `vipps_http_404` (Task #267 review).
      throw new PaymentProviderError(errMsg, errCode, res.status >= 500 ? 502 : 400, { status: res.status });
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
      // Vipps ePayment har ingen off-session — det krever Recurring.
      throw new PaymentProviderError(
        "vipps off-session belasting krever Recurring Agreement (bruk createSubscription + chargeAgreement)",
        "vipps_offsession_unsupported",
        400,
      );
    }
    // Generér en kort, unik `reference` (Vipps krever 8-50 alphanumeric tegn).
    const reference = (args.idempotencyKey ?? `${args.orderId}-${Date.now().toString(36)}`).replace(/[^A-Za-z0-9-]/g, "").slice(0, 50);
    const created = await this.vippsFetch("/epayment/v1/payments", {
      method: "POST",
      idempotencyKey: reference,
      body: {
        reference,
        amount: { value: args.amount, currency: args.currency.toUpperCase() },
        paymentMethod: { type: "WALLET" },
        customer: args.customer?.phone ? { phoneNumber: args.customer.phone.replace(/^\+/, "") } : undefined,
        userFlow: "WEB_REDIRECT",
        returnUrl: (args.metadata?.returnUrl as string | undefined) ?? "https://example.com/return",
        paymentDescription: args.description ?? `Ordre ${args.orderId}`,
        metadata: {
          orderId: args.orderId,
          frontId: this.frontId ?? "",
        },
      },
    }) as { redirectUrl?: string; reference?: string };

    const inserted = await db
      .insert(payments)
      .values({
        orderId: args.orderId,
        frontId: this.frontId ?? null,
        provider: "vipps",
        providerAccountId: this.providerAccountId,
        status: "pending",
        amount: args.amount,
        currency: args.currency.toUpperCase(),
        providerPaymentIntentId: reference,
        metadata: {
          mode: this.mode,
          redirectUrl: created.redirectUrl,
          ...(args.metadata ?? {}),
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
      // Vipps har ikke client-secret-konsept som Stripe; redirect er kanalen.
      clientSecret: created.redirectUrl ?? null,
      status: "pending",
      amount: args.amount,
      currency: args.currency.toUpperCase(),
    };
  }

  async createCheckoutSession(args: CreateCheckoutSessionArgs): Promise<CreateCheckoutSessionResult> {
    // Vipps ePayment er én og samme "session" som intent — vi bruker
    // `WEB_REDIRECT` userFlow med returnUrl satt til kundens success-URL.
    const reference = `${args.orderId}-${Date.now().toString(36)}`.replace(/[^A-Za-z0-9-]/g, "").slice(0, 50);
    // Task #1369 — Express-start (storefront-express-start) lager en
    // placeholder-ordre med stub-navn/-e-post/-telefon. For at webhook-
    // handleren skal kunne hente ekte kundedata fra Vipps userInfo må
    // betalingen opprettes med `profile`-scope. For vanlige (ikke-express)
    // betalinger ber vi ikke om profile, så Vipps-arket viser minst mulig
    // ekstra steg for kunden som allerede har fylt inn data i kassen.
    const isExpress = args.metadata?.express === "true" || args.metadata?.express === true;
    const created = await this.vippsFetch("/epayment/v1/payments", {
      method: "POST",
      idempotencyKey: reference,
      body: {
        reference,
        amount: { value: args.amount, currency: args.currency.toUpperCase() },
        paymentMethod: { type: "WALLET" },
        customer: args.customer?.phone ? { phoneNumber: args.customer.phone.replace(/^\+/, "") } : undefined,
        userFlow: "WEB_REDIRECT",
        returnUrl: args.successUrl,
        paymentDescription: args.description ?? `Ordre ${args.orderId}`,
        ...(isExpress
          ? { profile: { scope: "name address email phoneNumber" } }
          : {}),
        metadata: {
          orderId: args.orderId,
          frontId: this.frontId ?? "",
          cancelUrl: args.cancelUrl,
        },
      },
    }) as { redirectUrl?: string };

    const inserted = await db
      .insert(payments)
      .values({
        orderId: args.orderId,
        frontId: this.frontId ?? null,
        provider: "vipps",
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
          // Task #836 — eksplisitt persistering av valgt BNPL-metode
          // (Vipps Senere). Spreaden over inkluderer den allerede via
          // `args.metadata`, men `bnplMetadataField` validerer mot
          // `BNPL_METHODS` slik at `kpi-bnpl-puls` (som leser
          // `payments.metadata->>'bnplMethod'`) ikke kan brytes stille
          // av en framtidig refaktor av `args.metadata`-håndteringen.
          ...bnplMetadataField(args),
        },
      })
      .returning({ id: payments.id });

    return {
      paymentId: inserted[0].id,
      providerCheckoutSessionId: reference,
      redirectUrl: created.redirectUrl ?? "",
    };
  }

  async createSubscription(args: CreateSubscriptionArgs): Promise<CreateSubscriptionResult> {
    // planRef-format: "<intervalUnit>:<intervalCount>:<priceOere>:<productName>"
    // f.eks. "MONTH:1:39900:Ditt Produkt Premium"
    const [unit, countStr, priceStr, ...nameParts] = args.planRef.split(":");
    const intervalCount = Number.parseInt(countStr ?? "1", 10);
    const price = Number.parseInt(priceStr ?? "0", 10);
    const productName = nameParts.join(":") || `Abonnement ${args.subscriptionId}`;
    if (!unit || !["MONTH", "WEEK", "YEAR"].includes(unit) || price <= 0) {
      throw new PaymentProviderError(
        `vipps planRef må være "<MONTH|WEEK|YEAR>:<count>:<priceOere>:<navn>" (fikk "${args.planRef}")`,
        "vipps_planref_invalid",
        400,
      );
    }

    const initialChargeAmount = price; // krev første betaling sammen med agreement
    const merchantAgreementUrl = (args.metadata?.merchantAgreementUrl as string | undefined)
      ?? `https://example.com/agreement/${args.subscriptionId}`;
    const merchantRedirectUrl = (args.metadata?.merchantRedirectUrl as string | undefined)
      ?? `https://example.com/agreement/${args.subscriptionId}/done`;

    const created = await this.vippsFetch("/recurring/v3/agreements", {
      method: "POST",
      idempotencyKey: `agr:${args.subscriptionId}`,
      body: {
        pricing: { type: "LEGACY", amount: price, currency: "NOK" },
        interval: { unit, count: intervalCount },
        merchantAgreementUrl,
        merchantRedirectUrl,
        productName,
        productDescription: productName,
        phoneNumber: args.customer.phone?.replace(/^\+/, "") ?? undefined,
        scope: "name address email phoneNumber",
        initialCharge: {
          amount: initialChargeAmount,
          description: `Første belasting ${productName}`,
          transactionType: "DIRECT_CAPTURE",
        },
        externalId: args.subscriptionId,
      },
    }) as { agreementId?: string; vippsConfirmationUrl?: string; chargeId?: string };

    if (!created.agreementId) {
      throw new PaymentProviderError("vipps did not return agreementId", "vipps_agreement_failed", 502);
    }

    let paymentId: string | null = null;
    if (created.chargeId) {
      const inserted = await db
        .insert(payments)
        .values({
          subscriptionId: args.subscriptionId,
          frontId: this.frontId ?? null,
          provider: "vipps",
          providerAccountId: this.providerAccountId,
          status: "pending",
          amount: initialChargeAmount,
          currency: "NOK",
          providerPaymentIntentId: created.chargeId,
          providerSubscriptionId: created.agreementId,
          metadata: { mode: this.mode, cycle: "initial", confirmationUrl: created.vippsConfirmationUrl ?? null },
        })
        .onConflictDoUpdate({
          target: [payments.provider, payments.providerPaymentIntentId],
          set: { updatedAt: new Date() },
        })
        .returning({ id: payments.id });
      paymentId = inserted[0].id;
    }

    return {
      paymentId,
      providerSubscriptionId: created.agreementId,
      providerCustomerId: args.customer.phone ?? args.customer.email ?? "",
      status: "PENDING_CONFIRMATION",
    };
  }

  /**
   * Henter en eksisterende Recurring Agreement fra Vipps. Brukes av
   * `vipps-reconcile.ts` for å oppdage avtaler som er EXPIRED/STOPPED hos
   * Vipps men fortsatt står som `active` internt (Task #267).
   *
   * Returnerer `{ status: "NOT_FOUND" }` hvis Vipps svarer 404, slik at
   * caller kan behandle det som en terminal-tilstand uten å throwe.
   */
  async getAgreement(agreementId: string): Promise<{ status: string }> {
    try {
      const agreement = await this.vippsFetch(
        `/recurring/v3/agreements/${encodeURIComponent(agreementId)}`,
        { method: "GET" },
      ) as { status?: string } | null;
      return { status: (agreement?.status ?? "").toUpperCase() };
    } catch (err: unknown) {
      if (isVippsNotFound(err)) return { status: "NOT_FOUND" };
      throw err;
    }
  }

  async cancelSubscription(providerSubscriptionId: string): Promise<void> {
    try {
      await this.vippsFetch(`/recurring/v3/agreements/${encodeURIComponent(providerSubscriptionId)}`, {
        method: "PATCH",
        body: { status: "STOPPED" },
      });
    } catch (err: unknown) {
      if (isVippsNotFound(err)) return;
      throw err;
    }
  }

  /**
   * Task #262 — manuell capture av en Vipps ePayment som er AUTHORIZED.
   * Vipps krever et eksplisitt POST `/epayment/v1/payments/{ref}/capture`
   * med `modificationAmount` for å trekke pengene. Recurring-charges
   * (DIRECT_CAPTURE) fanges automatisk og trenger ingen manuell capture.
   */
  async capturePayment(args: CapturePaymentArgs): Promise<CapturePaymentResult> {
    const [row] = await db.select().from(payments).where(eq(payments.id, args.paymentId)).limit(1);
    if (!row) throw new PaymentProviderError("payment not found", "payment_not_found", 404);
    if (row.provider !== "vipps") {
      throw new PaymentProviderError("payment not vipps", "payment_wrong_provider", 400);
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
    if (row.providerSubscriptionId) {
      // Recurring charges går via DIRECT_CAPTURE — admin skal ikke trenge
      // å capture manuelt. Vi feiler eksplisitt for å unngå dobbel-trekk.
      throw new PaymentProviderError(
        "recurring agreement charges captures automatisk",
        "vipps_recurring_no_capture",
        400,
      );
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

  /**
   * Task #760 — henter live ePayment-status fra Vipps for en gitt
   * `reference` (= `providerPaymentIntentId`). Brukes av MCP-verktøyet
   * `checkout_status` for å la AI-agenter polle om kunden har godkjent
   * Vipps-betalingen i appen, uten å vente på webhook-en. Returnerer
   * mappet `PaymentStatus` + rå Vipps-state og siste oppdaterte
   * redirectUrl/deep-link slik at agenten kan vise QR-kode på nytt.
   */
  async getEpaymentStatus(reference: string): Promise<{
    state: string;
    status: PaymentStatus;
    aggregate?: { authorizedAmount?: { value: number }; capturedAmount?: { value: number }; refundedAmount?: { value: number } } | null;
    redirectUrl: string | null;
  }> {
    try {
      const data = await this.vippsFetch(
        `/epayment/v1/payments/${encodeURIComponent(reference)}`,
        { method: "GET" },
      ) as {
        state?: string;
        redirectUrl?: string;
        aggregate?: {
          authorizedAmount?: { value: number };
          capturedAmount?: { value: number };
          refundedAmount?: { value: number };
        };
      };
      return {
        state: (data.state ?? "").toUpperCase(),
        status: mapVippsState(data.state),
        aggregate: data.aggregate ?? null,
        redirectUrl: data.redirectUrl ?? null,
      };
    } catch (err: unknown) {
      if (isVippsNotFound(err)) {
        return { state: "NOT_FOUND", status: "failed", aggregate: null, redirectUrl: null };
      }
      throw err;
    }
  }

  /**
   * Task #1369 — Hent `profile.sub` for en gjennomført ePayment. Vipps
   * returnerer `sub` på `GET /epayment/v1/payments/{ref}` når payment-en
   * ble opprettet med `profile.scope`. Brukes av webhook-handleren for å
   * deretter hente ekte navn/adresse via `/vipps-userinfo-api/userinfo`
   * og overskrive express-stub-feltene på ordren.
   */
  async getEpaymentProfileSub(reference: string): Promise<string | null> {
    try {
      const data = await this.vippsFetch(
        `/epayment/v1/payments/${encodeURIComponent(reference)}`,
        { method: "GET" },
      ) as { profile?: { sub?: string } } | null;
      return data?.profile?.sub ?? null;
    } catch (err: unknown) {
      if (isVippsNotFound(err)) return null;
      throw err;
    }
  }

  /**
   * Task #1369 — Henter Vipps userInfo for en gitt `sub` (OIDC-subject)
   * via `/vipps-userinfo-api/userinfo/{sub}`. Returnerer rå claims
   * (name/given_name/family_name/email/phone_number/address). Returnerer
   * null hvis Vipps ikke kjenner sub-en eller scope-en var for snever.
   */
  async getUserInfo(sub: string): Promise<{
    sub?: string;
    name?: string;
    given_name?: string;
    family_name?: string;
    email?: string;
    phone_number?: string;
    address?: {
      street_address?: string;
      postal_code?: string;
      region?: string;
      country?: string;
      formatted?: string;
    };
    other_addresses?: Array<{
      address_type?: string;
      street_address?: string;
      postal_code?: string;
      region?: string;
      country?: string;
      formatted?: string;
    }>;
  } | null> {
    try {
      const data = await this.vippsFetch(
        `/vipps-userinfo-api/userinfo/${encodeURIComponent(sub)}`,
        { method: "GET" },
      ) as Record<string, unknown> | null;
      if (!data || typeof data !== "object") return null;
      const pickStr = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
      const pickAddr = (raw: unknown) => {
        if (!raw || typeof raw !== "object") return undefined;
        const r = raw as Record<string, unknown>;
        return {
          street_address: pickStr(r.street_address),
          postal_code: pickStr(r.postal_code),
          region: pickStr(r.region),
          country: pickStr(r.country),
          formatted: pickStr(r.formatted),
        };
      };
      const others = Array.isArray(data.other_addresses)
        ? (data.other_addresses as unknown[])
            .map((a) => {
              const base = pickAddr(a);
              if (!base) return undefined;
              const r = a as Record<string, unknown>;
              return { address_type: pickStr(r.address_type), ...base };
            })
            .filter((x): x is NonNullable<typeof x> => Boolean(x))
        : undefined;
      return {
        sub: pickStr(data.sub),
        name: pickStr(data.name),
        given_name: pickStr(data.given_name),
        family_name: pickStr(data.family_name),
        email: pickStr(data.email),
        phone_number: pickStr(data.phone_number),
        address: pickAddr(data.address),
        other_addresses: others,
      };
    } catch (err: unknown) {
      if (isVippsNotFound(err)) return null;
      throw err;
    }
  }

  /**
   * Off-session belasting av en eksisterende Recurring Agreement. Brukes
   * av `VippsBillingAdapter` ved abo-fornyelse.
   */
  async chargeAgreement(args: {
    agreementId: string;
    amount: number;
    orderId: string;
    description: string;
    subscriptionId?: string;
  }): Promise<{ chargeId: string }> {
    const due = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10); // dueAt minst 2 dager fram per Vipps-krav
    const created = await this.vippsFetch(
      `/recurring/v3/agreements/${encodeURIComponent(args.agreementId)}/charges`,
      {
        method: "POST",
        idempotencyKey: `charge:${args.orderId}`,
        body: {
          amount: args.amount,
          description: args.description.slice(0, 45),
          due,
          retryDays: 5,
          orderId: args.orderId,
          transactionType: "DIRECT_CAPTURE",
        },
      },
    ) as { chargeId?: string };
    if (!created.chargeId) {
      throw new PaymentProviderError("vipps did not return chargeId", "vipps_charge_failed", 502);
    }
    return { chargeId: created.chargeId };
  }

  async refund(args: RefundArgs): Promise<RefundResult> {
    const [row] = await db.select().from(payments).where(eq(payments.id, args.paymentId)).limit(1);
    if (!row) throw new PaymentProviderError("payment not found", "payment_not_found", 404);
    if (row.provider !== "vipps") {
      throw new PaymentProviderError("payment not vipps", "payment_wrong_provider", 400);
    }
    const remaining = Number(row.amount) - Number(row.refundedAmount);
    const requested = args.amount ?? remaining;
    if (requested <= 0 || requested > remaining) {
      throw new PaymentProviderError("invalid refund amount", "refund_amount_invalid", 400);
    }
    if (!row.providerPaymentIntentId) {
      throw new PaymentProviderError("missing payment reference", "missing_reference", 400);
    }

    const isAgreement = Boolean(row.providerSubscriptionId);
    let refund: { reference?: string; chargeId?: string };
    if (isAgreement && row.providerSubscriptionId) {
      // Recurring charge refund
      refund = await this.vippsFetch(
        `/recurring/v3/agreements/${encodeURIComponent(row.providerSubscriptionId)}/charges/${encodeURIComponent(row.providerPaymentIntentId)}/refund`,
        {
          method: "POST",
          idempotencyKey: `refund:${args.paymentId}:${requested}`,
          body: { amount: requested, description: args.reason ?? "refund" },
        },
      ) as { chargeId?: string };
    } else {
      // ePayment refund
      refund = await this.vippsFetch(
        `/epayment/v1/payments/${encodeURIComponent(row.providerPaymentIntentId)}/refund`,
        {
          method: "POST",
          idempotencyKey: `refund:${args.paymentId}:${requested}`,
          body: { modificationAmount: { value: requested, currency: row.currency.toUpperCase() } },
        },
      ) as { reference?: string };
    }

    const newRefunded = Number(row.refundedAmount) + requested;
    const newStatus = newRefunded >= Number(row.amount) ? "refunded" : "partially_refunded";
    await db.update(payments).set({
      refundedAmount: newRefunded,
      status: newStatus,
      updatedAt: new Date(),
    }).where(eq(payments.id, args.paymentId));

    return {
      refundId: refund.reference ?? refund.chargeId ?? `vipps:refund:${args.paymentId}`,
      amountRefunded: requested,
      status: "succeeded",
    };
  }

  /**
   * Verifiserer en innkommende Vipps webhook. Vipps signerer body med
   * HMAC-SHA256(secret, rawBody) og legger base64 i `Authorization`-headeren
   * som "HMAC <base64>". Vi støtter også `vipps-signature`-header for å
   * være kompatibel med eldre testverktøy.
   */
  verifyWebhook(rawBody: Buffer | string, signature: string): VerifyWebhookResult {
    if (!this.webhookSecret) {
      throw new PaymentProviderError("vipps webhook secret missing", "webhook_secret_missing", 500);
    }
    const provided = signature.replace(/^HMAC\s+/i, "").trim();
    const buf = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
    const expected = crypto.createHmac("sha256", this.webhookSecret).update(buf).digest("base64");
    if (provided.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) {
      throw new PaymentProviderError("vipps webhook signature mismatch", "webhook_signature_invalid", 400);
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
      chargeId?: string;
      agreementId?: string;
    };
    try {
      event = JSON.parse(buf.toString("utf8"));
    } catch (err: unknown) {
      throw new PaymentProviderError("vipps webhook body is not JSON", "webhook_body_invalid", 400, err);
    }
    // Task #248: Foretrekk Vipps `idempotencyKey` (kanonisk retry-id) som
    // dedupe-id; så `id`/`eventId`. Aldri bruk `Date.now()` her, det ville
    // gjort retries til distinct events. `name` er state for ePayment v1
    // og event-type for Recurring v3 — bruk den om ingenting annet finnes.
    // Task #258 (Discrepancy #1): Recurring agreement-events har bare
    // `agreementId`; uten den som fallback ble `reference` tom for hele
    // agreement-livsløpet, og dedupe-fallback-keyen mistet diskrimineringsevne.
    const reference = event.reference ?? event.chargeId ?? event.pspReference ?? event.agreementId ?? "";
    const eventType = event.eventType ?? event.type ?? event.name ?? "unknown";
    const eventId = event.idempotencyKey
      ?? event.id
      ?? event.eventId
      ?? `${reference}:${eventType}:${event.timestamp ?? "no-ts"}`;
    const occurredAt = event.timestamp ? new Date(event.timestamp) : new Date();
    return { eventId, eventType, occurredAt, data: event };
  }
}
