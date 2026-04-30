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
import { migrateExistingSecrets } from "./migrate-existing-secrets";

const TAG = "ConnectorBoot";

// Hvert 30. sekund — kort nok til at retries føles "raske" for admin,
// langt nok til at vi ikke spammer DB. Hvert kall begrenser seg selv
// til 25 rader (default i processRetryQueue).
const RETRY_INTERVAL_MS = 30_000;

let retryTimer: NodeJS.Timeout | null = null;
let migrationStarted = false;

export function bootConnectorRegistry(): void {
  registerAccountingBridges();
  registerPaymentBridges();
  registerRoundOneProviders();
  logger.info(TAG, `registrert ${listConnectors().length} connectors i base-registry`);

  // Task #488 — engangs-migrering av eksisterende API-nøkler inn i den
  // krypterte hvelven. Skjuler bak feature-flagget
  // `MIGRATE_CONNECTOR_SECRETS_ON_BOOT=true` slik at deploys uten
  // forventning ikke endrer rader. Migreringen er idempotent, så en
  // ekstra kjøring etter forventet tidspunkt er trygt.
  const migrateFlag = (process.env.MIGRATE_CONNECTOR_SECRETS_ON_BOOT ?? "").toLowerCase();
  const migrateEnabled = migrateFlag === "1" || migrateFlag === "true" || migrateFlag === "yes";
  if (migrateEnabled && !migrationStarted && process.env.NODE_ENV !== "test") {
    migrationStarted = true;
    // Asynkront — vi blokkerer ikke server-oppstart på dette.
    migrateExistingSecrets()
      .then((report) => {
        logger.info(TAG, "secret-migrering rapport", {
          scannedRows: report.scannedRows,
          migrated: report.migratedFields,
          already: report.alreadyMigratedFields,
          empty: report.emptyFields,
          failed: report.failedFields,
        });
      })
      .catch((err) => {
        logger.error(TAG, "secret-migrering kastet", { error: String(err) });
      });
  } else if (!migrateEnabled) {
    logger.info(TAG, "secret-migrering hoppet over (MIGRATE_CONNECTOR_SECRETS_ON_BOOT ikke satt)");
  }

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
