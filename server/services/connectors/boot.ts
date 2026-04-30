// Task #481 — Boot-hook for connector-fundamentet. Kalles fra
// `server/index.ts` ved oppstart for å registrere alle bro-baserte
// connectors i base-registry-en og starte bakgrunnskøen som plukker
// opp webhook-rader i status='failed'/'pending' og prøver dispatch
// på nytt med eksponentiell backoff.

import { registerAccountingBridges } from "./bridges/accounting-bridge";
import { registerPaymentBridges } from "./bridges/payments-bridge";
import { registerRoundOneProviders } from "./providers";
import { logger } from "../../logger";
import { listConnectors } from "./registry";
import { processRetryQueue } from "./webhook-runner";

const TAG = "ConnectorBoot";

// Hvert 30. sekund — kort nok til at retries føles "raske" for admin,
// langt nok til at vi ikke spammer DB. Hvert kall begrenser seg selv
// til 25 rader (default i processRetryQueue).
const RETRY_INTERVAL_MS = 30_000;

let retryTimer: NodeJS.Timeout | null = null;

export function bootConnectorRegistry(): void {
  registerAccountingBridges();
  registerPaymentBridges();
  registerRoundOneProviders();
  logger.info(TAG, `registrert ${listConnectors().length} connectors i base-registry`);

  // Start retry-kø én gang per prosess. Hopp over i tester (NODE_ENV=test)
  // for å unngå støy og DB-forespørsler i isolerte test-runs.
  if (retryTimer === null && process.env.NODE_ENV !== "test") {
    retryTimer = setInterval(() => {
      processRetryQueue().catch((err) => {
        logger.warn(TAG, "retry queue feilet", { error: String(err) });
      });
    }, RETRY_INTERVAL_MS);
    // Ikke hold prosessen i live kun pga timeren.
    if (typeof retryTimer.unref === "function") retryTimer.unref();
    logger.info(TAG, `webhook-retry-kø startet (intervall ${RETRY_INTERVAL_MS}ms)`);
  }
}

export function stopConnectorRetryQueueForTests(): void {
  if (retryTimer) {
    clearInterval(retryTimer);
    retryTimer = null;
  }
}
