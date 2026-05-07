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
import { VippsAdapter } from "./vipps-adapter";
import { KustomAdapter } from "./kustom-adapter";
import { KlarnaAdapter, type KlarnaRegion, type KlarnaProductCode } from "./klarna-adapter";
import { VippsSenereAdapter } from "./vipps-senere-adapter";
import {
  type PaymentProvider,
  type PaymentProviderMode,
  PaymentProviderError,
} from "./payment-provider";
import { logger } from "../../logger";
import { getSecrets } from "../connectors/secret-store";

const TAG = "PaymentProviderRegistry";

interface ResolvedConfig {
  providerAccountId: string;
  mode: PaymentProviderMode;
  publishableKey: string | null;
  secretKey: string;
  webhookSecret: string;
  config: Record<string, unknown>;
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

/** Task #488 — Slå sammen klartekst-secrets fra SecretStore inn i en
 *  payment_providers-rad. SecretStore er kilde-på-sannhet etter at
 *  migreringen har kjørt; legacy-kolonnene `secretKey`/`webhookSecret`
 *  brukes som fallback under overgangsperioden. Provider-spesifikke
 *  config-secrets (Vipps `subscriptionKey`) merges også inn i `config`-
 *  objektet slik at de eksisterende konsumentene under leser samme sti
 *  som før. */
async function mergeRowWithSecretStore(
  row: typeof paymentProviders.$inferSelect,
): Promise<{ secretKey: string | null; webhookSecret: string | null; config: Record<string, unknown> }> {
  const baseConfig: Record<string, unknown> = (row.config as Record<string, unknown> | null) ?? {};
  const wantedKeys = ["secret_key", "webhook_secret", "subscriptionKey"];
  const stored = await getSecrets(row.id, wantedKeys);
  const mergedConfig = { ...baseConfig };
  if (stored.subscriptionKey) mergedConfig.subscriptionKey = stored.subscriptionKey;
  return {
    secretKey: stored.secret_key ?? row.secretKey ?? null,
    webhookSecret: stored.webhook_secret ?? row.webhookSecret ?? null,
    config: mergedConfig,
  };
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
      const merged = await mergeRowWithSecretStore(r);
      if (merged.secretKey && merged.webhookSecret) {
        return {
          providerAccountId: r.id,
          mode: (r.mode as PaymentProviderMode) ?? "test",
          publishableKey: r.publishableKey ?? null,
          secretKey: merged.secretKey,
          webhookSecret: merged.webhookSecret,
          config: merged.config,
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
    const merged = await mergeRowWithSecretStore(r);
    if (merged.secretKey && merged.webhookSecret) {
      return {
        providerAccountId: r.id,
        mode: (r.mode as PaymentProviderMode) ?? "test",
        publishableKey: r.publishableKey ?? null,
        secretKey: merged.secretKey,
        webhookSecret: merged.webhookSecret,
        config: merged.config,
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
        config: {},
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
        config: {},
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

  let cfg = await loadConfig(frontId, provider);
  if (!cfg && provider === "vipps_senere") {
    // Task #835 — Vipps Senere uten konfigurasjons-rad faller tilbake til
    // en stub-adapter (alle PSP-kall returnerer 501). Når admin har lagt
    // inn ekte Vipps-creds (clientId/secret/MSN/subscriptionKey) i
    // `payment_providers` → vipps_senere, brukes ekte API-kall mot Vipps.
    cfg = {
      providerAccountId: `stub:vipps_senere:${frontId ?? "default"}`,
      mode: "test",
      publishableKey: null,
      secretKey: "",
      webhookSecret: "",
      config: {},
      frontId,
    };
  }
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
  } else if (provider === "vipps") {
    const c = cfg.config ?? {};
    adapter = new VippsAdapter({
      frontId: cfg.frontId,
      providerAccountId: cfg.providerAccountId,
      mode: cfg.mode,
      clientId: String(c.clientId ?? ""),
      clientSecret: cfg.secretKey,
      subscriptionKey: String(c.subscriptionKey ?? ""),
      merchantSerialNumber: String(c.merchantSerialNumber ?? ""),
      webhookSecret: cfg.webhookSecret,
    });
  } else if (provider === "kustom") {
    // Task #753 — Kustom Checkout (etterfølger til Vipps Checkout). Bruker
    // samme `payment_providers`-rad-mønster: `secretKey` = Kustom API-nøkkel,
    // `config.merchantId` = Kustom merchant-id.
    const c = cfg.config ?? {};
    adapter = new KustomAdapter({
      frontId: cfg.frontId,
      providerAccountId: cfg.providerAccountId,
      mode: cfg.mode,
      apiKey: cfg.secretKey,
      merchantId: String(c.merchantId ?? ""),
      webhookSecret: cfg.webhookSecret,
    });
  } else if (provider === "klarna") {
    const c = cfg.config ?? {};
    const region = (c.region as KlarnaRegion | undefined) ?? "eu";
    const baseProducts = Array.isArray(c.enabledProducts)
      ? (c.enabledProducts as KlarnaProductCode[])
      : (["pay_now", "pay_later", "pay_over_time"] as KlarnaProductCode[]);
    // Task #822 — krysser med per-front BNPL-konfig: hvis admin har slått av
    // klarna_pay_later/klarna_pay_over_time i Delbetaling og senere, skal
    // Klarna-widget'en ikke tilby den metoden uansett hva PSP-rad-konfigen sier.
    // pay_now styres ikke av BNPL-konfig (det er ikke en BNPL-metode).
    let enabledProducts: KlarnaProductCode[] = baseProducts;
    if (cfg.frontId) {
      try {
        const { listBnplConfigForFront } = await import("../bnpl-config");
        const bnpl = await listBnplConfigForFront(cfg.frontId);
        const klarnaEnabled = new Set(
          bnpl.filter((b) => b.enabled && b.method.startsWith("klarna_")).map((b) => b.method.replace("klarna_", "")),
        );
        enabledProducts = baseProducts.filter((p) => p === "pay_now" || klarnaEnabled.has(p));
        if (enabledProducts.length === 0) enabledProducts = baseProducts;
      } catch {
        // Ved feil — behold baseProducts (fail-open).
      }
    }
    adapter = new KlarnaAdapter({
      frontId: cfg.frontId,
      providerAccountId: cfg.providerAccountId,
      mode: cfg.mode,
      username: cfg.publishableKey ?? "",
      password: cfg.secretKey,
      webhookSecret: cfg.webhookSecret,
      region,
      enabledProducts,
    });
  } else if (provider === "vipps_senere") {
    // Task #835 — Vipps Senere bruker samme Vipps ePayment v1-API som
    // den vanlige Vipps-adapteren. Hvis full credentials er konfigurert
    // (clientId + clientSecret + subscriptionKey + MSN), gjør adapteren
    // ekte HTTP-kall mot Vipps. Mangler noen, faller adapteren tilbake
    // til stub-modus (501 på alle PSP-metoder) — samme atferd som før
    // produktet var åpnet for vår merchant.
    const c = cfg.config ?? {};
    adapter = new VippsSenereAdapter({
      frontId: cfg.frontId,
      providerAccountId: cfg.providerAccountId,
      mode: cfg.mode,
      clientId: String(c.clientId ?? ""),
      clientSecret: cfg.secretKey,
      subscriptionKey: String(c.subscriptionKey ?? ""),
      merchantSerialNumber: String(c.merchantSerialNumber ?? ""),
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

/** Hent vendor-spesifikk public-config (uten secrets) — brukes av klient-init for Vipps/Klarna. */
export async function getProviderPublicConfig(
  frontId: string | null,
  provider: string,
): Promise<{ configured: boolean; mode: PaymentProviderMode | null; config: Record<string, unknown> }> {
  const cfg = await loadConfig(frontId, provider);
  if (!cfg) return { configured: false, mode: null, config: {} };
  // Filtrer bort alt som ligner på secrets ut fra `config`. Vi vet at vår
  // egne nøkler er trygge, men vi er forsiktige hvis fremtidige felter
  // legges til.
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cfg.config ?? {})) {
    if (/secret|password|token|private/i.test(k)) continue;
    safe[k] = v;
  }
  return { configured: true, mode: cfg.mode, config: safe };
}
