// Task #226 (T5) — `PaymentProviderRegistry`.
//
// Resolver per-front PSP-konnektor. Caching i prosess pr. (frontId, provider)
// så Stripe-klienten ikke gjenopprettes pr. forespørsel.
//
// Lookup-rekkefølge:
//   1) `payment_providers` med matchende frontId + provider + isActive.
//   2) `payment_providers` med frontId=NULL (system-default) + provider.
//   3) Sites-fallback (legacy `sites.stripeSecretKey`) — kun for stripe.
//   4) Env-fallback (`STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET`).

import { db } from "../../db";
import { eq, and, isNull, sql } from "drizzle-orm";
import { paymentProviders } from "@shared/schema/payments";
import { sites } from "@shared/schema/system";
import { StripeAdapter } from "./stripe-adapter";
import {
  type PaymentProvider,
  type PaymentProviderMode,
  PaymentProviderError,
} from "./payment-provider";
import { logger } from "../../logger";

const TAG = "PaymentProviderRegistry";

interface ResolvedConfig {
  providerAccountId: string;
  mode: PaymentProviderMode;
  publishableKey: string | null;
  secretKey: string;
  webhookSecret: string;
  frontId: string | null;
}

const cache = new Map<string, PaymentProvider>();

function cacheKey(frontId: string | null, provider: string): string {
  return `${frontId ?? "_default"}::${provider}`;
}

export function clearProviderCache(frontId?: string | null, provider?: string): void {
  if (!frontId && !provider) { cache.clear(); return; }
  for (const key of Array.from(cache.keys())) {
    if (provider && !key.endsWith(`::${provider}`)) continue;
    if (frontId && !key.startsWith(`${frontId}::`)) continue;
    cache.delete(key);
  }
}

async function loadConfig(frontId: string | null, provider: string): Promise<ResolvedConfig | null> {
  // 1) front-spesifikk rad
  if (frontId) {
    const rows = await db.select().from(paymentProviders).where(
      and(
        eq(paymentProviders.frontId, frontId),
        eq(paymentProviders.provider, provider),
        eq(paymentProviders.isActive, true),
      ),
    ).limit(1);
    if (rows[0]) {
      const r = rows[0];
      if (r.secretKey && r.webhookSecret) {
        return {
          providerAccountId: r.id,
          mode: (r.mode as PaymentProviderMode) ?? "test",
          publishableKey: r.publishableKey ?? null,
          secretKey: r.secretKey,
          webhookSecret: r.webhookSecret,
          frontId,
        };
      }
    }
  }

  // 2) system-default rad (frontId IS NULL)
  const defaults = await db.select().from(paymentProviders).where(
    and(
      isNull(paymentProviders.frontId),
      eq(paymentProviders.provider, provider),
      eq(paymentProviders.isActive, true),
    ),
  ).limit(1);
  if (defaults[0]) {
    const r = defaults[0];
    if (r.secretKey && r.webhookSecret) {
      return {
        providerAccountId: r.id,
        mode: (r.mode as PaymentProviderMode) ?? "test",
        publishableKey: r.publishableKey ?? null,
        secretKey: r.secretKey,
        webhookSecret: r.webhookSecret,
        frontId: null,
      };
    }
  }

  // 3) legacy sites-rad (kun for stripe). Brukes kun når payment_providers
  //    ikke er konfigurert ennå.
  if (provider === "stripe") {
    const siteRows = await db.select().from(sites).where(eq(sites.stripeEnabled, true)).limit(1);
    if (siteRows[0]?.stripeSecretKey && siteRows[0]?.stripeWebhookSecret) {
      return {
        providerAccountId: `legacy:site:${siteRows[0].id}`,
        mode: "test",
        publishableKey: siteRows[0].stripePublishableKey ?? null,
        secretKey: siteRows[0].stripeSecretKey,
        webhookSecret: siteRows[0].stripeWebhookSecret,
        frontId: null,
      };
    }

    // 4) env-fallback
    if (process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET) {
      return {
        providerAccountId: "env:stripe",
        mode: process.env.STRIPE_SECRET_KEY.startsWith("sk_live_") ? "live" : "test",
        publishableKey: process.env.STRIPE_PUBLISHABLE_KEY ?? null,
        secretKey: process.env.STRIPE_SECRET_KEY,
        webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
        frontId: null,
      };
    }
  }

  return null;
}

export async function resolveProvider(frontId: string | null, provider: string): Promise<PaymentProvider> {
  const key = cacheKey(frontId, provider);
  const cached = cache.get(key);
  if (cached) return cached;

  const cfg = await loadConfig(frontId, provider);
  if (!cfg) {
    throw new PaymentProviderError(
      `${provider} not configured for front ${frontId ?? "(default)"}`,
      "provider_not_configured",
      503,
    );
  }

  let adapter: PaymentProvider;
  if (provider === "stripe") {
    adapter = new StripeAdapter({
      frontId: cfg.frontId,
      providerAccountId: cfg.providerAccountId,
      mode: cfg.mode,
      secretKey: cfg.secretKey,
      webhookSecret: cfg.webhookSecret,
    });
  } else {
    throw new PaymentProviderError(`provider ${provider} not implemented`, "provider_not_implemented", 501);
  }

  cache.set(key, adapter);
  logger.info(TAG, `resolved ${provider} for front ${frontId ?? "(default)"} (mode=${cfg.mode})`);
  return adapter;
}

/** Hent publishable-key for klient-side init (uten å eksponere secret). */
export async function getPublishableKey(frontId: string | null, provider: string): Promise<string | null> {
  const cfg = await loadConfig(frontId, provider);
  return cfg?.publishableKey ?? null;
}
