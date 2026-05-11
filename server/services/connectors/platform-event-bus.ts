// Task #1966 — Plattform-event-buss for connector-registry.
//
// Lar interne flyter (f.eks. checkout-pipeline ved rabatt-innløsning)
// emitte PII-frie hendelser som de installerte connectorene kan reagere
// på. Implementasjonen er bevisst minimal: in-process subscriber-liste
// + audit-log. Hver provider kan registrere en handler i `providers/`-
// init og deretter POSTe videre til vendor-API. Defaulten i denne
// task-en er audit-only (logger + connector-audit-rad), slik at
// out-of-the-box deploys ikke fyrer ukjente HTTP-kall, men admin kan
// se i auditen at hendelsen ble dispatchet.

import { logger } from "../../logger";

export const PLATFORM_EVENT_TYPES = [
  "discount_code_redeemed",
] as const;
export type PlatformEventType = (typeof PLATFORM_EVENT_TYPES)[number];

export interface DiscountCodeRedeemedPayload {
  /** Discount-code-rad-ID (ikke selve kode-strengen). */
  discountCodeId: string;
  /** Selve kode-strengen — trygt å eksponere; kunden taster den selv. */
  code: string;
  /** Ordre-ID som ble innløst — internt ID, ikke ordre-nummer. */
  orderId: string;
  /** Beløp innløst (ØRE). */
  amountOre: number;
  /** Front (multi-front) — null = global. */
  frontId: string | null;
  /** ISO-tidsstempel for når innløsningen committet. */
  occurredAt: string;
}

export type PlatformEventPayloads = {
  discount_code_redeemed: DiscountCodeRedeemedPayload;
};

export type PlatformEventHandler<T extends PlatformEventType> = (
  payload: PlatformEventPayloads[T],
) => Promise<void> | void;

const subscribers: { [K in PlatformEventType]: Array<{ name: string; handler: PlatformEventHandler<K> }> } = {
  discount_code_redeemed: [],
};

export function subscribePlatformEvent<T extends PlatformEventType>(
  type: T,
  name: string,
  handler: PlatformEventHandler<T>,
): void {
  // Idempotent — samme (type, name) erstatter eksisterende handler.
  const list = subscribers[type] as Array<{ name: string; handler: PlatformEventHandler<T> }>;
  const existingIdx = list.findIndex((s) => s.name === name);
  if (existingIdx >= 0) list.splice(existingIdx, 1);
  list.push({ name, handler });
}

export function listSubscribers(type: PlatformEventType): string[] {
  return subscribers[type].map((s) => s.name);
}

/** Dispatch til alle subscribers. Best-effort: feil i én handler stopper
 *  ikke de andre, og caller kan trygt `void`-e returverdien. */
export async function dispatchPlatformEvent<T extends PlatformEventType>(
  type: T,
  payload: PlatformEventPayloads[T],
): Promise<void> {
  const list = subscribers[type] as Array<{ name: string; handler: PlatformEventHandler<T> }>;
  if (list.length === 0) {
    logger.info("PlatformEventBus", `Ingen subscribers for ${type}`, { type });
    return;
  }
  await Promise.allSettled(
    list.map(async ({ name, handler }) => {
      try {
        await handler(payload);
      } catch (err) {
        logger.warn("PlatformEventBus", `Subscriber ${name} feilet for ${type}`, {
          type,
          subscriber: name,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }),
  );
}

/** Reset for tester. */
export function _resetPlatformEventBusForTests(): void {
  subscribers.discount_code_redeemed = [];
}
