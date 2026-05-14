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
import { runMappingHealthMonitor } from "./mapping-health-monitor";
import { ensureCriticalConnectorIndexes } from "./schema-self-heal";
import { subscribePlatformEvent } from "./platform-event-bus";

const TAG = "ConnectorBoot";

// Hvert 30. sekund — kort nok til at retries føles "raske" for admin,
// langt nok til at vi ikke spammer DB. Hvert kall begrenser seg selv
// til 25 rader (default i processRetryQueue).
const RETRY_INTERVAL_MS = 30_000;

// Task #513 — mapping-helse skannes sjeldnere fordi det er en betydelig
// tyngre evaluator-løkke (per-mapping × per-inbox-rad), og fordi varslene
// uansett er "frem-i-tid"-orienterte snarere enn realtids-recovery.
const MAPPING_HEALTH_INTERVAL_MS = 5 * 60 * 1000;

let retryTimer: NodeJS.Timeout | null = null;
let mappingHealthTimer: NodeJS.Timeout | null = null;
let migrationStarted = false;

export function bootConnectorRegistry(): void {
  registerAccountingBridges();
  registerPaymentBridges();
  registerRoundOneProviders();
  // Task #1966 — Default audit-subscriber for plattform-event-bussen
  // (`discount_code_redeemed`). Vendor-spesifikke connectors
  // (Klaviyo/HubSpot/regnskap) registreres med subscribePlatformEvent
  // i sin egen provider-init når de aktiveres pr. tenant. Default-
  // subscriberen sørger for at admin uansett ser dispatch-logg.
  try {
    // Static ESM-import (server kjører ESM via tsx; require() er ikke definert).
    // Verifisert at platform-event-bus ikke importerer tilbake til boot, så
    // tidligere "lazy-require for å unngå sirkulær avhengighet" var unødvendig.
    subscribePlatformEvent("discount_code_redeemed", "audit-log", (payload) => {
      logger.info(TAG, "discount_code_redeemed", {
        code: payload.code,
        orderId: payload.orderId,
        amountOre: payload.amountOre,
        frontId: payload.frontId,
      });
    });
  } catch (err) {
    logger.warn(TAG, "Kunne ikke registrere default platform-event-subscriber", { error: String(err) });
  }
  logger.info(TAG, `registrert ${listConnectors().length} connectors i base-registry`);

  // Task #601 — proaktivt sørge for at kritiske connector-indekser finnes
  // før retry-køen og helse-monitoren begynner å gjøre upserts. Idempotent
  // og memoisert; runtime-stier (webhook-ingest, secret-store, mapping-
  // alerts) gjør samme sjekk lazy så en kald boot ikke er en forutsetning.
  // Vi venter ikke på løftet — på samme måte som migrateExistingSecrets
  // skal ikke server-oppstart blokkeres på at indeksene blir provisjonert.
  if (process.env.NODE_ENV !== "test") {
    ensureCriticalConnectorIndexes().catch((err) => {
      logger.warn(TAG, "ensureCriticalConnectorIndexes feilet ved boot", { error: String(err) });
    });
  }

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

  // Task #513 — mapping-helse-monitor: skanner alle aktive mappinger og
  // sender admin-varsel når en regels treffrate faller under terskelen
  // (default 50%). De-dupes via `connector_mapping_alerts` så samme
  // alarm ikke gjentas før helsen forbedres.
  if (mappingHealthTimer === null && process.env.NODE_ENV !== "test") {
    mappingHealthTimer = setInterval(() => {
      runMappingHealthMonitor().catch((err) => {
        logger.warn(TAG, "mapping-helse-monitor feilet", { error: String(err) });
      });
    }, MAPPING_HEALTH_INTERVAL_MS);
    if (typeof mappingHealthTimer.unref === "function") mappingHealthTimer.unref();
    logger.info(TAG, `mapping-helse-monitor startet (intervall ${MAPPING_HEALTH_INTERVAL_MS}ms)`);
  }
}

export function stopConnectorRetryQueueForTests(): void {
  if (retryTimer) {
    clearInterval(retryTimer);
    retryTimer = null;
  }
  if (mappingHealthTimer) {
    clearInterval(mappingHealthTimer);
    mappingHealthTimer = null;
  }
}
