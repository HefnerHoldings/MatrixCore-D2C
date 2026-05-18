// Task #2321 — PSP-binding for memberships.
//
// Når en kunde tegner et BETALT tier (priceOre > 0) må vi ikke aktivere
// medlemskapet før PSP har bekreftet første belasting. Denne tjenesten
// driver hele flowen:
//
//   1) Opprett en `memberships`-rad med status='incomplete' så vi har en
//      stabil id å sende til PSP som metadata.
//   2) Kall riktig PSP-adapter (Stripe Subscription / Vipps Recurring
//      Agreement) med `metadata.membershipId` satt (Vipps krever også
//      `agreementId` i payments.providerSubscriptionId — adapteren
//      gjør det).
//   3) Skriv tilbake PSP-ref på medlemskapet og logg en rad i
//      `membership_psp_sync_log` (idempotency-mønster fra #2376).
//   4) Returner klienten det den trenger for å fullføre: Stripe
//      `clientSecret` (Elements / PaymentSheet) eller Vipps
//      `vippsConfirmationUrl` (redirect).
//
// Webhook-handlerne (`stripe-webhook-handler.ts` /
// `vipps-webhook-handler.ts`) plukker opp aktivering, fornyelse og feil.

import { db } from "../../db";
import { and, eq, sql as drizzleSql } from "drizzle-orm";
import {
  memberships,
  membershipPspSyncLog,
} from "@shared/schema/membership";
import { payments } from "@shared/schema/payments";
import * as membershipStore from "../../storage/membership";
import { resolveProvider } from "../payments/registry";
import { PaymentProviderError } from "../payments/payment-provider";
import { StripeAdapter } from "../payments/stripe-adapter";
import { VippsAdapter } from "../payments/vipps-adapter";
import { recordLifecycleEvent } from "./tier-engine";
import { logger } from "../../logger";

const TAG = "MembershipPspBinding";

export type MembershipPspProvider = "stripe" | "vipps";

export interface StartCheckoutInput {
  tenantId: string;
  customerId: string;
  tierId: string;
  brandId?: string | null;
  frontId?: string | null;
  provider: MembershipPspProvider;
  // Kundedata sendes til PSP for å opprette/oppdatere customer / agreement.
  customer: {
    email?: string | null;
    name?: string | null;
    phone?: string | null;
  };
  // Vipps trenger merchantAgreementUrl/merchantRedirectUrl (hvor kunden
  // returneres etter signering). Stripe ignorerer disse.
  merchantAgreementUrl?: string;
  merchantRedirectUrl?: string;
}

export interface StartCheckoutResult {
  membershipId: string;
  provider: MembershipPspProvider;
  // Stripe Elements/PaymentSheet flow:
  clientSecret?: string | null;
  stripeSubscriptionId?: string;
  // Vipps Recurring redirect-flow:
  vippsConfirmationUrl?: string;
  agreementId?: string;
  status: string;
}

/**
 * Bygg Vipps `planRef` ut fra tier-felter. Vipps Recurring v3 støtter
 * MONTH/WEEK/YEAR — lifetime tiers kan ikke selges via Vipps recurring.
 */
function buildVippsPlanRef(tier: {
  name: string;
  priceOre: number;
  billingInterval: string;
}): string {
  const unit = tier.billingInterval === "year"
    ? "YEAR"
    : tier.billingInterval === "month"
      ? "MONTH"
      : null;
  if (!unit) {
    throw new PaymentProviderError(
      `vipps recurring krever month/year billingInterval (fikk "${tier.billingInterval}")`,
      "vipps_interval_invalid",
      400,
    );
  }
  // Format: "<MONTH|WEEK|YEAR>:<count>:<priceOere>:<navn>"
  return `${unit}:1:${tier.priceOre}:${tier.name}`;
}

/**
 * Idempotent log-write til `membership_psp_sync_log`. Returnerer true
 * hvis raden ble lagt til, false hvis (tenant, membership, kind, key)
 * allerede fantes (caller skal da kort-skuttle).
 */
async function logPspSync(input: {
  tenantId: string;
  membershipId: string;
  kind: string;
  idempotencyKey: string;
  provider: string;
  providerRef?: string | null;
  status?: "pending" | "success" | "failed";
  lastError?: string | null;
}): Promise<void> {
  await db.insert(membershipPspSyncLog).values({
    tenantId: input.tenantId,
    membershipId: input.membershipId,
    kind: input.kind,
    idempotencyKey: input.idempotencyKey,
    provider: input.provider,
    providerRef: input.providerRef ?? null,
    status: input.status ?? "pending",
    attempts: 1,
    lastError: input.lastError ?? null,
    completedAt: input.status && input.status !== "pending" ? new Date() : null,
  }).onConflictDoNothing();
}

export async function startMembershipCheckout(input: StartCheckoutInput): Promise<StartCheckoutResult> {
  const tier = await membershipStore.getTier(input.tenantId, input.tierId);
  if (!tier) throw new PaymentProviderError("tier_not_in_tenant", "tier_not_found", 404);
  if (tier.status !== "active") throw new PaymentProviderError("tier_not_available", "tier_not_active", 404);
  if (tier.priceOre <= 0) {
    throw new PaymentProviderError(
      "free tier — bruk /api/storefront/v1/membership/subscribe",
      "free_tier_no_psp",
      400,
    );
  }
  if (tier.billingInterval === "lifetime") {
    throw new PaymentProviderError(
      "lifetime tier kan ikke selges via recurring PSP",
      "lifetime_tier_no_psp",
      400,
    );
  }

  // Hindre dobbelt-tegning — én aktiv membership pr (tenant, kunde).
  const existing = await membershipStore.getActiveMembershipForCustomer(
    input.tenantId,
    input.customerId,
  );
  if (existing) {
    throw new PaymentProviderError("already_subscribed", "already_subscribed", 409);
  }

  // 1) Opprett incomplete medlemskap. Entitlement-resolver godtar bare
  //    trialing/active/past_due/paused, så 'incomplete' gir ingen tilgang.
  const created = await membershipStore.createMembership({
    tenantId: input.tenantId,
    customerId: input.customerId,
    tierId: input.tierId,
    brandId: input.brandId ?? null,
    frontId: input.frontId ?? null,
    status: "incomplete",
    startedAt: new Date(),
    metadata: {
      pspProvider: input.provider,
      tierSlug: tier.slug,
      priceOre: tier.priceOre,
      billingInterval: tier.billingInterval,
    } as Record<string, unknown>,
  });

  // 2) Kall PSP. Feil ⇒ rull tilbake medlemskapet (slett raden) så vi
  //    ikke etterlater en "incomplete" som aldri blir aktivert.
  try {
    await logPspSync({
      tenantId: input.tenantId,
      membershipId: created.id,
      kind: "create_subscription",
      idempotencyKey: `start:${created.id}`,
      provider: input.provider,
      status: "pending",
    });

    const provider = await resolveProvider(input.frontId ?? null, input.provider);

    if (input.provider === "stripe") {
      if (!(provider instanceof StripeAdapter)) {
        throw new PaymentProviderError("resolved provider is not stripe", "provider_mismatch", 500);
      }
      if (!tier.pspPriceRef) {
        throw new PaymentProviderError(
          "tier mangler stripe pspPriceRef (price_…) — admin må konfigurere",
          "stripe_price_ref_missing",
          409,
        );
      }
      const result = await provider.createSubscription({
        // Vi gjenbruker membership.id som "subscriptionId" — adapteren
        // bruker den til idempotency-key og payments.subscription_id.
        // Det er ingen FK på payments.subscription_id, så vi kan trygt
        // bruke membership.id der.
        subscriptionId: created.id,
        planRef: tier.pspPriceRef,
        customer: {
          customerId: input.customerId,
          email: input.customer.email ?? null,
          name: input.customer.name ?? null,
          phone: input.customer.phone ?? null,
        },
        metadata: {
          membershipId: created.id,
          tenantId: input.tenantId,
          tierId: input.tierId,
          tierSlug: tier.slug,
        },
      });

      // Hent clientSecret fra den nyopprettede payments-raden adapteren
      // satte inn (latest_invoice.payment_intent.client_secret er ikke
      // direkte returnert — vi gjør et oppslag).
      let clientSecret: string | null = null;
      const intentRows = await db.select().from(payments).where(
        and(
          eq(payments.provider, "stripe"),
          eq(payments.providerSubscriptionId, result.providerSubscriptionId),
        ),
      ).limit(1);
      if (intentRows[0]?.providerPaymentIntentId) {
        try {
          const stripe = provider.getRawClient();
          const intent = await stripe.paymentIntents.retrieve(intentRows[0].providerPaymentIntentId);
          clientSecret = intent.client_secret ?? null;
        } catch (err) {
          logger.warn(TAG, "klarte ikke hente Stripe clientSecret", {
            membershipId: created.id, error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      await membershipStore.updateMembership(input.tenantId, created.id, {
        providerSubscriptionRef: result.providerSubscriptionId,
        subscriptionId: created.id,
      });

      await logPspSync({
        tenantId: input.tenantId,
        membershipId: created.id,
        kind: "create_subscription",
        idempotencyKey: `done:${created.id}`,
        provider: "stripe",
        providerRef: result.providerSubscriptionId,
        status: "success",
      });

      return {
        membershipId: created.id,
        provider: "stripe",
        clientSecret,
        stripeSubscriptionId: result.providerSubscriptionId,
        status: result.status,
      };
    }

    // Vipps
    if (!(provider instanceof VippsAdapter)) {
      throw new PaymentProviderError("resolved provider is not vipps", "provider_mismatch", 500);
    }
    const planRef = buildVippsPlanRef({
      name: tier.name,
      priceOre: tier.priceOre,
      billingInterval: tier.billingInterval,
    });
    const result = await provider.createSubscription({
      subscriptionId: created.id,
      planRef,
      customer: {
        customerId: input.customerId,
        email: input.customer.email ?? null,
        name: input.customer.name ?? null,
        phone: input.customer.phone ?? null,
      },
      metadata: {
        membershipId: created.id,
        tenantId: input.tenantId,
        tierId: input.tierId,
        tierSlug: tier.slug,
        merchantAgreementUrl: input.merchantAgreementUrl ?? "",
        merchantRedirectUrl: input.merchantRedirectUrl ?? "",
      },
    });

    await membershipStore.updateMembership(input.tenantId, created.id, {
      providerSubscriptionRef: result.providerSubscriptionId,
      subscriptionId: created.id,
    });

    // Vipps-confirmation URL ligger lagret i payments.metadata.confirmationUrl
    // (adapteren skriver den dit). Hent den ut.
    let vippsConfirmationUrl: string | undefined;
    const payRows = await db.select().from(payments).where(
      and(
        eq(payments.provider, "vipps"),
        eq(payments.providerSubscriptionId, result.providerSubscriptionId),
      ),
    ).limit(1);
    const md = payRows[0]?.metadata as Record<string, unknown> | null;
    if (md && typeof md.confirmationUrl === "string") {
      vippsConfirmationUrl = md.confirmationUrl;
    }

    await logPspSync({
      tenantId: input.tenantId,
      membershipId: created.id,
      kind: "create_subscription",
      idempotencyKey: `done:${created.id}`,
      provider: "vipps",
      providerRef: result.providerSubscriptionId,
      status: "success",
    });

    return {
      membershipId: created.id,
      provider: "vipps",
      vippsConfirmationUrl,
      agreementId: result.providerSubscriptionId,
      status: result.status,
    };
  } catch (err) {
    // Rull tilbake medlemskapet ved PSP-feil. Best-effort — feiler dette
    // også logger vi og lar admin rydde manuelt.
    try {
      await db.delete(memberships).where(
        and(eq(memberships.tenantId, input.tenantId), eq(memberships.id, created.id)),
      );
    } catch (delErr) {
      logger.error(TAG, "rollback av incomplete membership feilet", {
        membershipId: created.id,
        error: delErr instanceof Error ? delErr.message : String(delErr),
      });
    }
    await logPspSync({
      tenantId: input.tenantId,
      membershipId: created.id,
      kind: "create_subscription",
      idempotencyKey: `failed:${created.id}`,
      provider: input.provider,
      status: "failed",
      lastError: err instanceof Error ? err.message : String(err),
    }).catch(() => undefined);
    throw err;
  }
}

// =====================================================================
// Aktivering / fornyelse — kalt fra webhook-handlerne.
// =====================================================================

const DAY_MS = 24 * 60 * 60 * 1000;

function computePeriodEnd(billingInterval: string, from: Date): Date {
  const periodMs = billingInterval === "year" ? 365 * DAY_MS : 30 * DAY_MS;
  return new Date(from.getTime() + periodMs);
}

/**
 * Slå opp medlemskap basert på provider-subscription-ref. Brukes av
 * webhook-handlerne. Returnerer null hvis vi ikke finner noen match
 * (eventet gjelder f.eks. en ren e-handels-subscription).
 */
export async function findMembershipByProviderRef(
  provider: MembershipPspProvider,
  providerRef: string,
): Promise<typeof memberships.$inferSelect | null> {
  const rows = await db.select().from(memberships).where(
    and(
      eq(memberships.providerSubscriptionRef, providerRef),
      // Provider-feltet er ikke direkte på memberships — vi disambiguerer
      // implisitt via providerRef-format (Stripe sub_… vs Vipps GUID).
      // Likevel: filtrer på metadata.pspProvider for sikkerhet.
      drizzleSql`(${memberships.metadata}->>'pspProvider') = ${provider}`,
    ),
  ).limit(1);
  return rows[0] ?? null;
}

/**
 * Aktiver et incomplete-medlemskap når PSP bekrefter første belasting.
 * Idempotent — hvis status allerede er aktiv/trialing oppdateres bare
 * periode-feltene.
 */
export async function activateMembershipFromPsp(input: {
  membership: typeof memberships.$inferSelect;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  providerRef?: string | null;
  isRenewal?: boolean;
}): Promise<void> {
  const { membership } = input;
  const wasIncomplete = membership.status === "incomplete" || membership.status === "past_due";
  await db.update(memberships).set({
    status: "active",
    currentPeriodStart: input.currentPeriodStart,
    currentPeriodEnd: input.currentPeriodEnd,
    trialEndsAt: null,
    updatedAt: new Date(),
  }).where(and(
    eq(memberships.tenantId, membership.tenantId),
    eq(memberships.id, membership.id),
  ));

  await recordLifecycleEvent({
    tenantId: membership.tenantId,
    membershipId: membership.id,
    customerId: membership.customerId,
    eventType: input.isRenewal && !wasIncomplete ? "renewed" : "created",
    toTierId: membership.tierId,
    payload: {
      providerRef: input.providerRef ?? membership.providerSubscriptionRef,
      currentPeriodStart: input.currentPeriodStart.toISOString(),
      currentPeriodEnd: input.currentPeriodEnd.toISOString(),
      source: "psp_webhook",
    },
  });
}

/** Sett medlemskap til past_due ved PSP-payment-failure. */
export async function markMembershipPastDue(input: {
  membership: typeof memberships.$inferSelect;
  failureCode?: string | null;
  failureMessage?: string | null;
}): Promise<void> {
  const { membership } = input;
  // Hvis allerede cancelled/expired — ikke gjenåpne.
  if (["cancelled", "expired"].includes(membership.status)) return;
  await db.update(memberships).set({
    status: "past_due",
    updatedAt: new Date(),
  }).where(and(
    eq(memberships.tenantId, membership.tenantId),
    eq(memberships.id, membership.id),
  ));
  await recordLifecycleEvent({
    tenantId: membership.tenantId,
    membershipId: membership.id,
    customerId: membership.customerId,
    eventType: "payment_failed",
    toTierId: membership.tierId,
    payload: {
      failureCode: input.failureCode ?? null,
      failureMessage: input.failureMessage ?? null,
      providerRef: membership.providerSubscriptionRef,
    },
  });
}

/** PSP melder at sub/agreement er kansellert/expired. */
export async function cancelMembershipFromPsp(input: {
  membership: typeof memberships.$inferSelect;
  reason?: string | null;
}): Promise<void> {
  const { membership } = input;
  if (["cancelled", "expired"].includes(membership.status)) return;
  await db.update(memberships).set({
    status: "cancelled",
    cancelledAt: new Date(),
    updatedAt: new Date(),
  }).where(and(
    eq(memberships.tenantId, membership.tenantId),
    eq(memberships.id, membership.id),
  ));
  await recordLifecycleEvent({
    tenantId: membership.tenantId,
    membershipId: membership.id,
    customerId: membership.customerId,
    eventType: "cancelled",
    fromTierId: membership.tierId,
    toTierId: membership.tierId,
    payload: {
      reason: input.reason ?? "psp_cancelled",
      providerRef: membership.providerSubscriptionRef,
      source: "psp_webhook",
    },
  });
}

// Hjelp-eksport for renewal-perioder.
export { computePeriodEnd };
