// Task #2377 — Skjelett for Experian Business Information API.
// Implementeres på ekte når en kunde ber om det. Ingen HTTP-kall enda —
// vi returnerer `not_configured` selv om credentials ligger der, slik at
// admin ser tydelig melding om at adapteren ikke er produksjons-klar.

import type { CreditProvider, CheckRequest, ProviderCheckResult } from "./types";

export const experianProvider: CreditProvider = {
  key: "experian",
  displayName: "Experian (skjelett)",
  defaultCacheSeconds() {
    return 60 * 60 * 24 * 30;
  },
  isConfigured() {
    // Even with API key set, adapteren er ikke ferdig — la rapporteringen
    // vise "not_configured" så vi ikke faker resultater.
    return false;
  },
  async check(_req: CheckRequest): Promise<ProviderCheckResult> {
    return {
      provider: "experian",
      score: null,
      recommendedLimitOre: null,
      riskBand: "unknown",
      paymentHistory: { source: "experian" },
      status: "not_configured",
      errorMessage: "Experian-adapter er ikke implementert ennå (skjelett — bestill aktivering for prod-bruk)",
      raw: {},
    };
  },
};
