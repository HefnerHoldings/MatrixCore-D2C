// Task #835 — Vipps Senere webhook event-handler.
//
// Vipps Senere bruker samme ePayment v1 webhook-kontrakt som vanlig Vipps
// (state-navn i `name`, `idempotencyKey` for dedupe, HMAC-SHA256-signert
// body). Vi gjenbruker derfor `handleVippsEvent`-dispatcheren, men med
// `provider="vipps_senere"` i `payments`-lookup slik at vi treffer
// Senere-radene istedenfor de vanlige Vipps-radene.
//
// Implementasjonen er en tynn wrapper som setter en provider-override
// før dispatch og rydder opp etterpå. Det holder rute-tabell og
// idempotency-logikk delt mellom de to flytene (DRY) og sikrer at
// fremtidige fixes i `vipps-webhook-handler.ts` automatisk dekker
// Senere-stien også.

import { handleVippsEvent, type VippsEvent, type HandleResult } from "./vipps-webhook-handler";
import { setVippsProviderOverride } from "./vipps-provider-override";

export type { VippsEvent, HandleResult };

export async function handleVippsSenereEvent(
  event: VippsEvent & { id?: string },
  frontId: string | null,
): Promise<HandleResult> {
  const release = setVippsProviderOverride("vipps_senere");
  try {
    return await handleVippsEvent(event, frontId);
  } finally {
    release();
  }
}
