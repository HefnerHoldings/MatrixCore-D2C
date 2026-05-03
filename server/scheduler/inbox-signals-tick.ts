// Task #784 — 15-minutters tick for `generateInboxSignals`. Kalles
// fra runQuickTasks (5-min cadence) og bruker en intern timestamp-
// guard slik at den ikke faktisk skanner DB hyppigere enn hvert 15.
// minutt. Holdes utenfor `inbox-signal-generator.ts` slik at testene
// kan kalle generatoren rett uten at guard-tilstanden henger igjen.

import { logger } from "../logger";
import { generateInboxSignals } from "../services/inbox-signal-generator";

export const INBOX_SIGNALS_INTERVAL_MS = 15 * 60 * 1000;
let lastRunAt = 0;
let inFlight = false;

export async function runInboxSignalsTick(now: number = Date.now()): Promise<void> {
  if (inFlight) return;
  if (now - lastRunAt < INBOX_SIGNALS_INTERVAL_MS) return;
  inFlight = true;
  lastRunAt = now;
  try {
    await generateInboxSignals();
  } catch (e) {
    logger.warn(
      "InboxSignalsTick",
      `generation failed: ${e instanceof Error ? e.message : String(e)}`,
    );
  } finally {
    inFlight = false;
  }
}

// Test-only reset så vi kan trigge gjentatte kjøringer.
export function __resetInboxSignalsTick(): void {
  lastRunAt = 0;
  inFlight = false;
}
