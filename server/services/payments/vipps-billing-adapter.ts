// VippsBillingAdapter — bro mellom subscription-renewal-scheduler og
// PSP-laget. Når en abo-fornyelse genererer en ny ordre, blir denne
// adapteren kalt for å belaste kunden via Vipps Recurring Agreement.
//
// Strategi:
//   1. Vi finner forrige Vipps-belastning på samme `subscriptionId` for å
//      hente `providerSubscriptionId` (= Vipps `agreementId`).
//   2. Vi kaller `chargeAgreement` på adapteren for å lage en ny charge
//      mot agreementen.
//   3. Vi skriver en ny rad i `payments` med status `pending` — webhook
//      (`recurring.charge.captured.v1` / `.failed.v1`) avgjør finalen.
//
// Hvis ingen Vipps-konfig finnes, eller subscription ikke har en
// `providerSubscriptionId`, returnerer vi `{ ok: true, reference: "noop-…" }`
// så den eksisterende faktura-/Stripe-flyten tar over.

import { logger } from "../../logger";
import { db } from "../../db";
import { eq, and, desc } from "drizzle-orm";
import type { Order } from "@shared/schema";
import { payments } from "@shared/schema/payments";
import type {
  BillingAdapter,
  BillingAdapterResult,
  BillingProviderAdapter,
  SubscriptionSummary,
  InvoiceSummary,
  EntitlementSyncResult,
} from "../billing-adapter";
import { BillingProviderUnsupportedError } from "../billing-adapter";
import { resolveProvider } from "./registry";
import { PaymentProviderError } from "./payment-provider";
import { VippsAdapter } from "./vipps-adapter";

const TAG = "VippsBilling";

export class VippsBillingAdapter implements BillingAdapter, BillingProviderAdapter {
  readonly name = "vipps";
  // Task #3143 — frontId brukes av BillingProviderAdapter-metoder (getSubscription
  // m.fl.) for å resolve riktig Vipps-konfig via registry. Valgfri for å beholde
  // bakoverkompatibilitet med eksisterende `new VippsBillingAdapter()` uten args.
  private readonly frontId: string | null;

  constructor(opts?: { frontId?: string | null }) {
    this.frontId = opts?.frontId ?? null;
  }

  async chargeRenewal(order: Order): Promise<BillingAdapterResult> {
    const subscriptionId = order.subscriptionId;
    if (!subscriptionId) {
      return { ok: true, chargeMethod: "psp_charge", reference: "noop-no-subscription" };
    }

    const [prev] = await db
      .select()
      .from(payments)
      .where(and(
        eq(payments.subscriptionId, subscriptionId),
        eq(payments.provider, "vipps"),
      ))
      .orderBy(desc(payments.createdAt))
      .limit(1);

    if (!prev?.providerSubscriptionId) {
      logger.info(TAG, `Ingen Vipps-agreement for sub ${subscriptionId} — ikke vår å belaste`);
      return { ok: true, chargeMethod: "psp_charge", reference: "noop-no-vipps-agreement" };
    }

    let provider;
    try {
      provider = await resolveProvider(order.frontId ?? null, "vipps");
    } catch (err: unknown) {
      const code = err instanceof PaymentProviderError ? err.code : "unknown";
      logger.info(TAG, `Vipps ikke konfigurert for front ${order.frontId ?? "(default)"} (${code}) — fallback`);
      return { ok: true, chargeMethod: "psp_charge", reference: "noop-no-vipps-config" };
    }

    if (!(provider instanceof VippsAdapter)) {
      return { ok: false, chargeMethod: "psp_charge", error: "resolved provider is not VippsAdapter" };
    }

    try {
      const amountOere = Math.round(Number(order.orderValue) * 100);
      const charge = await provider.chargeAgreement({
        agreementId: prev.providerSubscriptionId,
        amount: amountOere,
        orderId: order.id,
        description: `Fornyelse ${order.id}`,
        subscriptionId,
      });

      await db.insert(payments).values({
        orderId: order.id,
        subscriptionId,
        frontId: order.frontId ?? null,
        provider: "vipps",
        status: "pending",
        amount: amountOere,
        currency: prev.currency ?? "NOK",
        providerPaymentIntentId: charge.chargeId,
        providerSubscriptionId: prev.providerSubscriptionId,
        metadata: { source: "renewal" },
      }).onConflictDoNothing();

      return { ok: true, chargeMethod: "psp_charge", reference: charge.chargeId };
    } catch (err: unknown) {
      const code = err instanceof PaymentProviderError ? err.code : "unknown";
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, `Vipps recurring charge feilet for sub ${subscriptionId}`, { code, msg });
      return { ok: false, chargeMethod: "psp_charge", error: `${code}: ${msg}` };
    }
  }

  // =====================================================================
  // Task #3143 — BillingProviderAdapter implementation (delvis)
  // Vipps eCom v2 / Recurring v3 har begrenset subscription-management API.
  // Metoder som ikke er støttet kaster BillingProviderUnsupportedError.
  // =====================================================================

  async getSubscription(providerSubscriptionId: string): Promise<SubscriptionSummary> {
    const provider = await resolveProvider(this.frontId ?? null, "vipps");
    if (!provider) throw new BillingProviderUnsupportedError("vipps", "getSubscription (ingen aktiv konfig)");
    const vipps = provider as VippsAdapter;
    const agreement = await vipps.getAgreement(providerSubscriptionId);
    return {
      providerSubscriptionId,
      status: agreement.status ?? "unknown",
      currentPeriodStart: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: agreement.status === "STOPPED",
      metadata: agreement as unknown as Record<string, unknown>,
    };
  }

  async listSubscriptions(_providerCustomerId: string): Promise<SubscriptionSummary[]> {
    throw new BillingProviderUnsupportedError("vipps", "listSubscriptions");
  }

  async pauseSubscription(_providerSubscriptionId: string, _until?: Date): Promise<void> {
    throw new BillingProviderUnsupportedError("vipps", "pauseSubscription");
  }

  async resumeSubscription(_providerSubscriptionId: string): Promise<void> {
    throw new BillingProviderUnsupportedError("vipps", "resumeSubscription");
  }

  async applyDiscount(_providerSubscriptionId: string, _couponOrPromotionCode: string): Promise<void> {
    throw new BillingProviderUnsupportedError("vipps", "applyDiscount");
  }

  async createPaymentUpdateLink(
    _providerSubscriptionId: string,
    _returnUrl: string,
  ): Promise<{ url: string; expiresAt: Date | null }> {
    throw new BillingProviderUnsupportedError("vipps", "createPaymentUpdateLink");
  }

  async listInvoices(_providerSubscriptionId: string, _limit?: number): Promise<InvoiceSummary[]> {
    throw new BillingProviderUnsupportedError("vipps", "listInvoices");
  }

  async syncEntitlements(providerSubscriptionId: string): Promise<EntitlementSyncResult> {
    const sub = await this.getSubscription(providerSubscriptionId);
    return {
      provider: "vipps",
      subscriptionId: providerSubscriptionId,
      entitlements: {
        status: sub.status,
        active: sub.status === "ACTIVE",
      },
      syncedAt: new Date(),
    };
  }
}

/**
 * Aktiverer Vipps billing-adapter hvis minst én Vipps-konfig er aktiv.
 * Returnerer true hvis aktivert.
 */
export async function maybeActivateVippsBilling(): Promise<boolean> {
  try {
    const { paymentProviders } = await import("@shared/schema/payments");
    const [row] = await db
      .select()
      .from(paymentProviders)
      .where(and(eq(paymentProviders.provider, "vipps"), eq(paymentProviders.isActive, true)))
      .limit(1);
    if (!row) {
      logger.info(TAG, "Ingen aktiv Vipps-konfig funnet — Vipps billing ikke aktivert.");
      return false;
    }
    return true; // selve registreringen håndteres i composite-billing-adapter
  } catch (err: unknown) {
    logger.warn(TAG, "Klarte ikke sjekke Vipps billing-konfig", { error: String(err) });
    return false;
  }
}
