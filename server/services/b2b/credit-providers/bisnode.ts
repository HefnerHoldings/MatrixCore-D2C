// Task #2377 — Bisnode (Dun & Bradstreet Nordic) credit-provider.
//
// Vi går mot Bisnode Connect/Risk-API. Selve detaljerte schema-mappingen
// varierer pr. kunde-kontrakt, så vi gjør en generisk + defensiv mapping:
//   1. OAuth2 client_credentials → access_token
//   2. GET creditreport for org-nr
//   3. Map "rating" + "creditLimit" + "paymentBehaviour" til normalisert.
//
// Credentials hentes fra env-vars med prefix fra `secretRef`. Default-
// prefix er "BISNODE", så variablene `BISNODE_CLIENT_ID`,
// `BISNODE_CLIENT_SECRET` og evt. `BISNODE_API_BASE_URL` brukes.
//
// Token-cachen er process-lokal og lever til `expires_in - 60s`.

import type {
  CheckRequest,
  CreditProvider,
  PaymentHistory,
  ProviderCheckResult,
  ProviderCredentials,
} from "./types";
import { bandFromScore, recommendedLimitFromScore } from "./types";
import { logger } from "../../../logger";

interface BisnodeCreds {
  clientId: string;
  clientSecret: string;
  baseUrl: string;
  market: string;
}

const TOKEN_CACHE = new Map<string, { token: string; expiresAt: number }>();

function readCreds(c: ProviderCredentials): BisnodeCreds | null {
  const prefix = (c.secretRef ?? "BISNODE").trim();
  const clientId = process.env[`${prefix}_CLIENT_ID`] ?? process.env[`${prefix}_API_KEY`];
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`] ?? process.env[`${prefix}_API_SECRET`];
  if (!clientId || !clientSecret) return null;
  const baseUrl =
    process.env[`${prefix}_API_BASE_URL`] ??
    (typeof c.settings.baseUrl === "string" ? (c.settings.baseUrl as string) : null) ??
    "https://api.bisnode.com";
  const market =
    process.env[`${prefix}_MARKET`] ??
    (typeof c.settings.market === "string" ? (c.settings.market as string) : null) ??
    "NO";
  return { clientId, clientSecret, baseUrl, market };
}

async function getAccessToken(creds: BisnodeCreds): Promise<string> {
  const cached = TOKEN_CACHE.get(creds.clientId);
  if (cached && cached.expiresAt > Date.now() + 5_000) return cached.token;
  const body = new URLSearchParams({ grant_type: "client_credentials", scope: "creditreport" });
  const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64");
  const res = await fetch(`${creds.baseUrl}/oauth/token`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${basic}`,
    },
    body: body.toString(),
  });
  if (!res.ok) {
    throw new Error(`Bisnode oauth ${res.status}: ${await res.text().catch(() => "")}`);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error("Bisnode oauth: ingen access_token i respons");
  const ttl = (data.expires_in ?? 3600) * 1000 - 60_000;
  TOKEN_CACHE.set(creds.clientId, { token: data.access_token, expiresAt: Date.now() + ttl });
  return data.access_token;
}

interface BisnodeReport {
  rating?: { score?: number | string; class?: string };
  creditLimit?: { value?: number; currency?: string };
  paymentBehaviour?: {
    averageDaysLate?: number;
    onTimePayments?: number;
    latePayments?: number;
    defaults?: number;
    collections?: number;
    lastReportedAt?: string;
  };
  registration?: { country?: string; orgNumber?: string };
}

function normalizeScore(rating: BisnodeReport["rating"]): number | null {
  if (!rating) return null;
  if (typeof rating.score === "number" && Number.isFinite(rating.score)) {
    // Bisnode rating er 0-100 i mange markeder; klipp til [0,100].
    return Math.max(0, Math.min(100, Math.round(rating.score)));
  }
  if (typeof rating.score === "string") {
    const n = Number.parseInt(rating.score, 10);
    if (Number.isFinite(n)) return Math.max(0, Math.min(100, n));
  }
  // Class-mapping (AAA/AA/A/AN/B/C) → grov score.
  switch ((rating.class ?? "").toUpperCase()) {
    case "AAA": return 95;
    case "AA": return 85;
    case "A": return 75;
    case "AN": return 60;
    case "B": return 40;
    case "C": return 20;
    default: return null;
  }
}

function mapPaymentHistory(b: BisnodeReport["paymentBehaviour"]): PaymentHistory {
  if (!b) return { source: "bisnode" };
  return {
    source: "bisnode",
    onTime: b.onTimePayments,
    late: b.latePayments,
    defaults: b.defaults,
    collections: b.collections,
    averagePaymentDays: b.averageDaysLate ?? null,
    lastReportedAt: b.lastReportedAt ?? null,
    totalReports:
      (b.onTimePayments ?? 0) + (b.latePayments ?? 0) + (b.defaults ?? 0) + (b.collections ?? 0),
  };
}

export const bisnodeProvider: CreditProvider = {
  key: "bisnode",
  displayName: "Bisnode (Dun & Bradstreet)",
  defaultCacheSeconds() {
    return 60 * 60 * 24 * 30; // 30 dager
  },
  isConfigured(creds) {
    return readCreds(creds) !== null;
  },
  async check(req: CheckRequest): Promise<ProviderCheckResult> {
    const creds = readCreds(req.credentials);
    if (!creds) {
      return {
        provider: "bisnode",
        score: null,
        recommendedLimitOre: null,
        riskBand: "unknown",
        paymentHistory: { source: "bisnode" },
        status: "not_configured",
        errorMessage: "Bisnode-credentials mangler (sett BISNODE_CLIENT_ID / BISNODE_CLIENT_SECRET, eller juster credentials_secret_ref)",
        raw: {},
      };
    }
    if (!req.orgNumber) {
      return {
        provider: "bisnode",
        score: null,
        recommendedLimitOre: null,
        riskBand: "unknown",
        paymentHistory: { source: "bisnode" },
        status: "no_data",
        errorMessage: "Bedriftskonto mangler org-nummer",
        raw: {},
      };
    }
    try {
      const token = await getAccessToken(creds);
      const country = req.countryCode ?? creds.market;
      const url = `${creds.baseUrl}/creditreport/v3/${encodeURIComponent(country)}/${encodeURIComponent(req.orgNumber)}`;
      const res = await fetch(url, {
        method: "GET",
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
        },
      });
      if (res.status === 404) {
        return {
          provider: "bisnode",
          score: null,
          recommendedLimitOre: null,
          riskBand: "unknown",
          paymentHistory: { source: "bisnode" },
          status: "no_data",
          errorMessage: `Bisnode fant ingen rapport for org-nr ${req.orgNumber}`,
          raw: { httpStatus: 404 },
        };
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Bisnode creditreport ${res.status}: ${text.slice(0, 300)}`);
      }
      const report = (await res.json()) as BisnodeReport;
      const score = normalizeScore(report.rating);
      // Bisnode returnerer creditLimit i hovedvaluta — vi konverterer
      // til øre. Hvis valuta ikke matcher kontoens valuta lar vi
      // kalleren ta beslutningen (kun NOK forventet i vårt segment).
      let limitOre: number | null = null;
      if (typeof report.creditLimit?.value === "number" && Number.isFinite(report.creditLimit.value)) {
        limitOre = Math.round(report.creditLimit.value * 100);
      } else {
        limitOre = recommendedLimitFromScore(score);
      }
      const riskBand = bandFromScore(score);
      return {
        provider: "bisnode",
        score,
        recommendedLimitOre: limitOre,
        riskBand,
        paymentHistory: mapPaymentHistory(report.paymentBehaviour),
        status: score === null ? "no_data" : score >= 50 ? "ok" : "high_risk",
        raw: report as unknown,
      };
    } catch (err) {
      const msg = (err as Error).message;
      logger.warn("[B2B/credit/bisnode] failed", { err: msg });
      return {
        provider: "bisnode",
        score: null,
        recommendedLimitOre: null,
        riskBand: "unknown",
        paymentHistory: { source: "bisnode" },
        status: "error",
        errorMessage: msg,
        raw: {},
      };
    }
  },
};

export function _resetBisnodeTokenCacheForTests() {
  TOKEN_CACHE.clear();
}
