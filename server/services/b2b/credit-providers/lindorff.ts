// Task #2377 — Skjelett for Lindorff/Lowell Credit API.
// Implementeres på ekte når en kunde ber om det. Returnerer
// `not_configured` slik at admin ser tydelig at adapteren mangler.

import type { CreditProvider, CheckRequest, ProviderCheckResult } from "./types";

export const lindorffProvider: CreditProvider = {
  key: "lindorff",
  displayName: "Lindorff/Lowell (skjelett)",
  defaultCacheSeconds() {
    return 60 * 60 * 24 * 30;
  },
  isConfigured() {
    return false;
  },
  async check(_req: CheckRequest): Promise<ProviderCheckResult> {
    return {
      provider: "lindorff",
      score: null,
      recommendedLimitOre: null,
      riskBand: "unknown",
      paymentHistory: { source: "lindorff" },
      status: "not_configured",
      errorMessage: "Lindorff-adapter er ikke implementert ennå (skjelett — bestill aktivering for prod-bruk)",
      raw: {},
    };
  },
};
