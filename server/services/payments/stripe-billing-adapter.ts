// StripeBillingAdapter — bro mellom subscription-renewal-scheduler og
// PSP-laget. Når en abo-fornyelse genererer en ny ordre, blir denne
// adapteren kalt for å belaste kunden off-session.
//
// Strategi:
//   1. Vi finner forrige vellykkede betaling for samme `subscriptionId`.
//   2. Vi gjenbruker provider-customer + payment-method hvis tilgjengelig.
//   3. Vi oppretter en off-session PaymentIntent via StripeAdapter.
//   4. Vi skriver en ny rad i `payments` med status `processing` —
//      webhook (`payment_intent.succeeded` eller `.failed`) avgjør finalen.
//
// Hvis ingen Stripe-konto er konfigurert for fronten, eller hvis vi ikke
// finner en lagret betalingsmetode, returnerer vi `{ ok: true,
// reference: "noop-fallback" }` slik at den eksisterende faktura-flyten
// fortsatt tar over (samme adferd som NoopBillingAdapter).

import Stripe from "stripe";
import { logger } from "../../logger";
import { db } from "../../db";
import { eq, and, desc } from "drizzle-orm";
import type { Order } from "@shared/schema";
import { payments } from "@shared/schema/payments";
import type { BillingAdapter, BillingAdapterResult } from "../billing-adapter";
import { resolveProvider } from "./registry";
import { PaymentProviderError } from "./payment-provider";

const TAG = "StripeBilling";

export class StripeBillingAdapter implements BillingAdapter {
  readonly name = "stripe";

  async chargeRenewal(order: Order): Promise<BillingAdapterResult> {
    const subscriptionId = order.subscriptionId;
    if (!subscriptionId) {
      return { ok: true, chargeMethod: "psp_charge", reference: "noop-no-subscription" };
    }

    // Finn forrige vellykkede betaling for å gjenbruke customer/payment-method.
    const [prev] = await db
      .select()
      .from(payments)
      .where(and(
        eq(payments.subscriptionId, subscriptionId),
        eq(payments.provider, "stripe"),
        eq(payments.status, "succeeded"),
      ))
      .orderBy(desc(payments.createdAt))
      .limit(1);

    if (!prev || !prev.providerCustomerId) {
      logger.info(TAG, `Ingen tidligere Stripe-betaling for sub ${subscriptionId} — overlater til faktura-flyt`);
      return { ok: true, chargeMethod: "psp_charge", reference: "noop-no-prior-payment" };
    }

    let provider;
    try {
      provider = await resolveProvider(order.frontId ?? null, "stripe");
    } catch (err: unknown) {
      const code = err instanceof PaymentProviderError ? err.code : "unknown";
      logger.info(TAG, `Stripe ikke konfigurert for front ${order.frontId ?? "(default)"} (${code}) — faller tilbake til faktura`);
      return { ok: true, chargeMethod: "psp_charge", reference: "noop-no-stripe-config" };
    }

    const paymentMethodId = (prev.metadata as Record<string, unknown> | null)?.paymentMethodId as string | undefined;
    if (!paymentMethodId) {
      logger.info(TAG, `Ingen lagret payment_method for sub ${subscriptionId} — kan ikke belaste off-session`);
      return { ok: true, chargeMethod: "psp_charge", reference: "noop-no-payment-method" };
    }

    try {
      const intent = await provider.createPaymentIntent({
        amount: Math.round(Number(order.orderValue) * 100),
        currency: (prev.currency ?? "NOK").toUpperCase(),
        orderId: order.id,
        metadata: {
          subscriptionId,
          source: "renewal",
          parentOrderId: order.parentOrderId ?? undefined,
        },
        offSession: true,
        customerId: prev.providerCustomerId,
        paymentMethodId,
      });

      // Persistér i payments-tabellen — webhook oppdaterer endelig status.
      await db.insert(payments).values({
        orderId: order.id,
        subscriptionId,
        frontId: order.frontId ?? null,
        provider: "stripe",
        status: "processing",
        amount: Math.round(Number(order.orderValue) * 100),
        currency: (prev.currency ?? "NOK").toUpperCase(),
        providerPaymentIntentId: intent.providerPaymentIntentId,
        providerCustomerId: prev.providerCustomerId,
        providerSubscriptionId: prev.providerSubscriptionId,
        metadata: { source: "renewal", paymentMethodId },
      }).onConflictDoNothing();

      return { ok: true, chargeMethod: "psp_charge", reference: intent.providerPaymentIntentId };
    } catch (err: unknown) {
      const code = err instanceof PaymentProviderError ? err.code : "unknown";
      const msg = err instanceof Error ? err.message : String(err);

      // Task #3139 — Hent Stripe decline_code fra den opprinnelige Stripe-feilen
      // (tilgjengelig som `cause` på PaymentProviderError).
      let declineCode: string | undefined;
      const rawCause = err instanceof PaymentProviderError ? err.cause : err;
      if (rawCause instanceof Stripe.errors.StripeCardError) {
        declineCode = (rawCause as Stripe.errors.StripeCardError & { decline_code?: string }).decline_code
          ?? rawCause.code
          ?? undefined;
      } else if (rawCause instanceof Stripe.errors.StripeError) {
        declineCode = rawCause.code ?? undefined;
      }

      logger.error(TAG, `Off-session belasting feilet for sub ${subscriptionId}`, { code, msg, declineCode: declineCode ?? null });
      return { ok: false, chargeMethod: "psp_charge", error: `${code}: ${msg}`, declineCode };
    }
  }
}

/**
 * Aktiverer Stripe-billing-adapteren hvis minst én Stripe-konfig finnes
 * i `payment_providers`-tabellen. Kalles ved oppstart fra `server/index.ts`.
 */
export async function maybeActivateStripeBilling(): Promise<void> {
  try {
    const { paymentProviders } = await import("@shared/schema/payments");
    const [row] = await db
      .select()
      .from(paymentProviders)
      .where(and(eq(paymentProviders.provider, "stripe"), eq(paymentProviders.isActive, true)))
      .limit(1);
    if (!row) {
      logger.info(TAG, "Ingen aktiv Stripe-konfig funnet — beholder noop billing-adapter.");
      return;
    }
    const { setBillingAdapter } = await import("../billing-adapter");
    setBillingAdapter(new StripeBillingAdapter());
    logger.info(TAG, "Stripe billing-adapter aktivert for abo-fornyelser.");
  } catch (err: unknown) {
    logger.warn(TAG, "Klarte ikke aktivere Stripe billing-adapter", { error: String(err) });
  }
}
