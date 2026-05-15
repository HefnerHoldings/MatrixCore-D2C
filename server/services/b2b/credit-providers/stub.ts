// Task #2377 — Deterministisk stub-provider for dev/test og fallback når
// ingen ekte provider er konfigurert. Score utledes fra org-nummer slik
// at tester får forutsigbare verdier.

import type { CreditProvider, ProviderCheckResult, CheckRequest } from "./types";
import { bandFromScore, recommendedLimitFromScore } from "./types";

export const stubProvider: CreditProvider = {
  key: "stub",
  displayName: "Stub (dev)",
  defaultCacheSeconds() {
    // Stub-resultater er gratis å regenerere — kort cache så vi alltid
    // ser fersk historikk i admin.
    return 60 * 60; // 1 time
  },
  isConfigured() {
    return true;
  },
  async check(req: CheckRequest): Promise<ProviderCheckResult> {
    if (!req.orgNumber || !/^\d{9}$/.test(req.orgNumber)) {
      return {
        provider: "stub",
        score: null,
        recommendedLimitOre: null,
        riskBand: "unknown",
        paymentHistory: { source: "stub" },
        status: "no_data",
        raw: { reason: "invalid_or_missing_org_number" },
      };
    }
    const seed = Number(req.orgNumber.slice(-3));
    const score = 40 + (seed % 60); // 40–99
    return {
      provider: "stub",
      score,
      recommendedLimitOre: recommendedLimitFromScore(score),
      riskBand: bandFromScore(score),
      paymentHistory: {
        source: "stub",
        totalReports: 0,
        onTime: 0,
        late: 0,
        defaults: 0,
        collections: 0,
        averagePaymentDays: null,
      },
      status: score >= 50 ? "ok" : "high_risk",
      raw: { stub: true, seed, score },
    };
  },
};
