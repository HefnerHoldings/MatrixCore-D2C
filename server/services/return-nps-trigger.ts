// Task #2007 (RR-5) — Trigge NPS-undersøkelse etter at retur er lukket
// (refunded eller rejected). Best-effort: hvis undersøkelse-infra
// (`triggerSurveyForCustomer`) ikke er tilgjengelig, logger vi og
// fortsetter — selve retur-flyten skal aldri feile pga. NPS.

import { logger } from "../logger";

const TAG = "ReturnNpsTrigger";

export async function triggerReturnNpsSurvey(opts: {
  withdrawalId: string;
  customerId: string | null;
  orderId: string;
  outcome: "refunded" | "rejected";
}): Promise<void> {
  try {
    const mod = await import("./surveys/trigger-engine").catch(() => null as any);
    const fn = mod?.triggerSurveyForCustomer ?? mod?.triggerNpsForCustomer;
    if (!fn || !opts.customerId) {
      logger.info(TAG, "NPS-trigger hopper over (ingen survey-engine eller mangler customerId)", opts);
      return;
    }
    await fn({
      customerId: opts.customerId,
      triggerKind: "post_return",
      meta: { withdrawalId: opts.withdrawalId, orderId: opts.orderId, outcome: opts.outcome },
    });
  } catch (err) {
    logger.warn(TAG, "NPS-trigger feilet (best-effort)", { err: String(err), ...opts });
  }
}
