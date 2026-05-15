// Task #2377 — Felles typer for kreditt-providere.
//
// Hver provider implementerer `CreditProvider` og returnerer en
// normalisert `ProviderCheckResult`. Selve persistens (cache, audit) +
// fallback-håndtering ligger i `server/services/b2b/credit.ts` slik at
// providerne kun trenger å mappe API-responsen.

import type { CreditCheckProvider, CreditRiskBand } from "@shared/schema";

export interface ProviderCredentials {
  // Pekes på via `b2b_credit_provider_config.credentials_secret_ref`.
  // Tjenesten leser env-vars med dette som prefix før den kaller
  // provider-API-et. F.eks. ref="BISNODE" ⇒ BISNODE_API_KEY,
  // BISNODE_USERNAME, BISNODE_PASSWORD osv.
  secretRef: string | null;
  settings: Record<string, unknown>;
}

export interface CheckRequest {
  tenantId: string;
  businessAccountId: string;
  orgNumber: string | null;
  countryCode: string | null;
  credentials: ProviderCredentials;
}

export interface PaymentHistory {
  // Strukturen er provider-uavhengig — bare felter alle kan svare på.
  totalReports?: number;
  onTime?: number;
  late?: number;
  defaults?: number;
  collections?: number;
  averagePaymentDays?: number | null;
  lastReportedAt?: string | null;
  source?: string;
}

export interface ProviderCheckResult {
  provider: CreditCheckProvider;
  // 0–100, høyere = bedre kreditt. `null` når provider ikke ga score.
  score: number | null;
  recommendedLimitOre: number | null;
  riskBand: CreditRiskBand;
  paymentHistory: PaymentHistory;
  // Fail-soft status. Cache lagrer status også — `not_configured` /
  // `error` skal IKKE caches lenge.
  status: "ok" | "high_risk" | "no_data" | "not_configured" | "error";
  errorMessage?: string;
  // Råpayload fra provider (sanitisert — ingen credentials).
  raw: unknown;
}

export interface CreditProvider {
  readonly key: CreditCheckProvider;
  readonly displayName: string;
  // Hvor lenge kan dette resultatet caches. Returnerer `null` for å
  // bruke tenant-konfigurasjonens `cacheTtlSeconds`.
  defaultCacheSeconds(): number | null;
  // Returnerer true hvis provider kan kjøre med gitte credentials.
  // Brukes til å markere `not_configured` uten å gjøre HTTP-kall.
  isConfigured(creds: ProviderCredentials): boolean;
  check(req: CheckRequest): Promise<ProviderCheckResult>;
}

export function bandFromScore(score: number | null): CreditRiskBand {
  if (score === null || Number.isNaN(score)) return "unknown";
  if (score >= 70) return "white";
  if (score >= 50) return "yellow";
  return "red";
}

export function recommendedLimitFromScore(score: number | null): number | null {
  if (score === null) return null;
  if (score < 50) return 0;
  // Enkel tommelfingerregel: kr 1 000 pr. score-poeng over 50.
  // Konverteres til øre. Provider kan overstyre via egen logikk.
  return (score - 49) * 1_000 * 100;
}
