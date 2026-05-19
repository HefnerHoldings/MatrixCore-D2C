// Task #2377 — Registry for kreditt-providere.
//
// `getProvider(key)` returnerer adapter for en gitt provider-key.
// `chooseProviderForTenant(tenantId)` slår opp tenant-konfigen i
// `b2b_credit_provider_config` (default-rad), faller tilbake på env-vars
// og til slutt på stub-provider.

import { and, eq, desc } from "drizzle-orm";
import { db } from "../../../db";
import { b2bCreditProviderConfig, type CreditCheckProvider } from "@shared/schema";
import type { CreditProvider, ProviderCredentials } from "./types";
import { stubProvider } from "./stub";
import { bisnodeProvider } from "./bisnode";
import { experianProvider } from "./experian";
import { lindorffProvider } from "./lindorff";

// `manual` er ikke et auto-kall — vi har en eksplisitt non-runnable
// adapter som returnerer `not_configured`, slik at API-et aldri stille
// faller tilbake på stub når noen skriver `provider: "manual"`.
const manualProvider: CreditProvider = {
  key: "manual",
  displayName: "Manuell registrering",
  defaultCacheSeconds() { return null; },
  isConfigured() { return false; },
  async check() {
    return {
      provider: "manual" as const,
      score: null,
      recommendedLimitOre: null,
      riskBand: "unknown" as const,
      paymentHistory: { source: "manual" },
      status: "not_configured" as const,
      errorMessage: "Manuell-provider kan ikke kjøres automatisk — registrer en sjekk via egen import.",
      raw: {},
    };
  },
};

const REGISTRY: Record<CreditCheckProvider, CreditProvider> = {
  stub: stubProvider,
  bisnode: bisnodeProvider,
  experian: experianProvider,
  lindorff: lindorffProvider,
  manual: manualProvider,
};

// Stub er KUN tilgjengelig i dev/test. Eksponering i prod ville la en
// admin trigge fabrikkerte score via API/UI override.
export function stubAvailable(): boolean {
  if (process.env.B2B_CREDIT_ALLOW_STUB === "1") return true;
  return process.env.NODE_ENV !== "production";
}

export function isProviderAllowedForRuntime(key: CreditCheckProvider): boolean {
  if (key === "stub") return stubAvailable();
  if (key === "manual") return false; // aldri kjørbar via API
  return true;
}

export function getProvider(key: CreditCheckProvider): CreditProvider {
  return REGISTRY[key] ?? stubProvider;
}

export function listConfiguredProviders(): CreditProvider[] {
  return Object.values(REGISTRY).filter((p) => isProviderAllowedForRuntime(p.key));
}

// Task #2600 — Server-side sannhet for om en provider faktisk har
// kjørbare credentials i runtime. Vurderer tenantens config-rad først,
// faller tilbake på default env-prefix (provider-key i UPPERCASE), og
// spør adapteren via `isConfigured(creds)` — som leser de samme env-
// var-prefiksene som `check()` ville brukt. Slik kan admin-UI vise
// "OK"/"mangler" uten å gjette ut fra credentialsSecretRef alene.
export async function runtimeReadyForTenant(
  tenantId: string,
): Promise<Record<CreditCheckProvider, boolean>> {
  const rows = await db.select().from(b2bCreditProviderConfig)
    .where(eq(b2bCreditProviderConfig.tenantId, tenantId));
  const byProvider = new Map<CreditCheckProvider, typeof rows[number]>();
  for (const row of rows) byProvider.set(row.provider as CreditCheckProvider, row);

  const result = {} as Record<CreditCheckProvider, boolean>;
  for (const provider of Object.values(REGISTRY)) {
    if (!isProviderAllowedForRuntime(provider.key)) {
      result[provider.key] = false;
      continue;
    }
    const row = byProvider.get(provider.key);
    const creds: ProviderCredentials = row
      ? {
          secretRef: row.credentialsSecretRef ?? null,
          settings: (row.settings as Record<string, unknown> | null) ?? {},
        }
      : { secretRef: provider.key.toUpperCase(), settings: {} };
    try {
      result[provider.key] = provider.isConfigured(creds);
    } catch {
      result[provider.key] = false;
    }
  }
  return result;
}

export interface ResolvedProvider {
  provider: CreditProvider;
  credentials: ProviderCredentials;
  cacheTtlSeconds: number;
  source: "tenant_config" | "env_default" | "stub_fallback";
}

const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 30;

function envProviderHint(): CreditCheckProvider | null {
  if (process.env.BISNODE_API_KEY || process.env.BISNODE_CLIENT_ID) return "bisnode";
  if (process.env.EXPERIAN_API_KEY) return "experian";
  if (process.env.LINDORFF_API_KEY) return "lindorff";
  return null;
}

// Stub-fallback skal ALDRI brukes silent i prod — det ville bety at en
// admin får fake "ok" eller "high_risk"-score uten å innse det. Kun
// eksplisitt opt-in via B2B_CREDIT_ALLOW_STUB=1 (vi setter det selv i
// test-miljø) eller NODE_ENV !== "production" tillater stub-fallback.
function stubFallbackAllowed(): boolean {
  if (process.env.B2B_CREDIT_ALLOW_STUB === "1") return true;
  return process.env.NODE_ENV !== "production";
}

export async function chooseProviderForTenant(tenantId: string): Promise<ResolvedProvider> {
  // 1. Tenant har eksplisitt valgt en default-provider.
  const [defaultRow] = await db.select().from(b2bCreditProviderConfig)
    .where(and(eq(b2bCreditProviderConfig.tenantId, tenantId), eq(b2bCreditProviderConfig.isDefault, true)))
    .orderBy(desc(b2bCreditProviderConfig.updatedAt))
    .limit(1);
  if (defaultRow) {
    const provider = getProvider(defaultRow.provider as CreditCheckProvider);
    return {
      provider,
      credentials: {
        secretRef: defaultRow.credentialsSecretRef ?? null,
        settings: (defaultRow.settings as Record<string, unknown> | null) ?? {},
      },
      cacheTtlSeconds: defaultRow.cacheTtlSeconds ?? provider.defaultCacheSeconds() ?? DEFAULT_TTL_SECONDS,
      source: "tenant_config",
    };
  }
  // 2. Env-hint — første provider som har credentials i miljøet.
  const hint = envProviderHint();
  if (hint) {
    const provider = getProvider(hint);
    return {
      provider,
      credentials: { secretRef: hint.toUpperCase(), settings: {} },
      cacheTtlSeconds: provider.defaultCacheSeconds() ?? DEFAULT_TTL_SECONDS,
      source: "env_default",
    };
  }
  // 3. Stub kun i dev/test. I prod faller vi tilbake på Bisnode-adapter
  // UTEN credentials — den returnerer `not_configured` så admin ser
  // tydelig at oppsettet mangler i stedet for å få et "ok"-svar fra stub.
  if (stubFallbackAllowed()) {
    return {
      provider: stubProvider,
      credentials: { secretRef: null, settings: {} },
      cacheTtlSeconds: stubProvider.defaultCacheSeconds() ?? DEFAULT_TTL_SECONDS,
      source: "stub_fallback",
    };
  }
  return {
    provider: bisnodeProvider,
    credentials: { secretRef: "BISNODE", settings: {} },
    cacheTtlSeconds: bisnodeProvider.defaultCacheSeconds() ?? DEFAULT_TTL_SECONDS,
    source: "env_default",
  };
}

export async function resolveProvider(
  tenantId: string,
  override?: CreditCheckProvider | null,
): Promise<ResolvedProvider> {
  if (!override) return chooseProviderForTenant(tenantId);
  // Hvis override-provider har en config-rad pr tenant — bruk den.
  const [row] = await db.select().from(b2bCreditProviderConfig)
    .where(and(eq(b2bCreditProviderConfig.tenantId, tenantId), eq(b2bCreditProviderConfig.provider, override)))
    .limit(1);
  const provider = getProvider(override);
  if (row) {
    return {
      provider,
      credentials: {
        secretRef: row.credentialsSecretRef ?? null,
        settings: (row.settings as Record<string, unknown> | null) ?? {},
      },
      cacheTtlSeconds: row.cacheTtlSeconds ?? provider.defaultCacheSeconds() ?? DEFAULT_TTL_SECONDS,
      source: "tenant_config",
    };
  }
  return {
    provider,
    credentials: { secretRef: override.toUpperCase(), settings: {} },
    cacheTtlSeconds: provider.defaultCacheSeconds() ?? DEFAULT_TTL_SECONDS,
    source: "env_default",
  };
}

export type { CreditProvider, ProviderCheckResult, CheckRequest, PaymentHistory } from "./types";
