// Task #513 — Mapping-helse-monitor.
//
// Periodisk jobb som vurderer hver aktiv webhook-mapping mot de siste
// N webhook-postene i `webhook_inbox` og sender et internt admin-varsel
// når regelens treffrate faller under en konfigurerbar terskel. Bygger
// på samme evaluator-logikk som `GET /api/admin/connectors/:id/mappings/health`
// (Task #495), men kjører i bakgrunnen så drift fanger problemet uten å
// måtte åpne UI-et.
//
// Designvalg:
//   - **Sample-vindu:** siste 100 webhook-poster pr. connector. Match-filtrering
//     på `sourceEventType` gjør at en `*`-regel og en spesifikk-event-regel
//     vurderes på relevant subset hver for seg.
//   - **Minimum sample:** vi venter til en regel har blitt evaluert mot
//     minst MIN_EVALUATED webhooks før vi vurderer å varsle. Ellers ville
//     en regel som tilfeldigvis bommet på sin første webhook utløse alarm.
//   - **De-dup:** `connector_mapping_alerts` har én rad pr. `mappingId` så
//     lenge regelen er i alarmtilstand. Ny alarm sendes IKKE før raden
//     fjernes — og raden fjernes når hitRate krysser tilbake over
//     terskelen (med en liten "recovery"-buffer for å unngå flapping).
//   - **Recovery-varsel:** når en regel friskner sender vi et eget
//     "friskmeldt"-varsel slik at drift vet at problemet er løst.
//   - **Konfigurerbart:** terskel og minimum-sample kan styres via
//     env-variabler uten kodeendring.

import { db } from "../../db";
import { and, eq, desc, inArray, lt, sql } from "drizzle-orm";
import {
  connectorsInstalled,
  webhookInbox,
  webhookMappings,
  connectorMappingAlerts,
  connectorMappingAlertHistory,
} from "@shared/schema/connectors";
import { adminNotifications } from "@shared/schema/system";
import { extractValue, applyTransform, type Transform } from "./mapping-evaluator";
import { recordAudit } from "./audit";
import { ensureCriticalConnectorIndexes } from "./schema-self-heal";
import { logger } from "../../logger";

const TAG = "MappingHealthMonitor";

const SAMPLE_WINDOW = 100;

// Task #580 / Task #877 — selv-helbredende schema-sjekk for
// `connector_mapping_alerts` er nå konsolidert i `schema-self-heal.ts`
// sammen med alle andre kritiske connector-indekser. Den lokale ensure-
// funksjonen her dekker derfor KUN ack-kolonnene (Task #988), som ikke
// er en index og dermed ikke hører hjemme i `CRITICAL_CONNECTOR_INDEXES`.
// `runMappingHealthMonitor` kaller `ensureCriticalConnectorIndexes()`
// først for unique-indexen som ON CONFLICT lener seg på, og deretter
// `ensureMappingAlertColumns()` for ack-kolonnene. Begge er memoisert
// pr. prosess.
let columnsEnsured = false;
async function ensureMappingAlertColumns(): Promise<void> {
  if (columnsEnsured) return;
  try {
    // Task #988 — sørg for at ack-kolonnene finnes i miljøer der
    // `drizzle-kit push` ikke har rukket å oppdatere tabellen. Dette
    // gjør at ack-API-et virker på første request uten manuelt schema-
    // refresh.
    await db.execute(sql`
      ALTER TABLE connector_mapping_alerts
        ADD COLUMN IF NOT EXISTS acked_at timestamp,
        ADD COLUMN IF NOT EXISTS acked_by text,
        ADD COLUMN IF NOT EXISTS ack_comment text,
        ADD COLUMN IF NOT EXISTS snooze_until timestamp
    `);
    columnsEnsured = true;
  } catch (err) {
    // Ikke fatal — DB kan f.eks. mangle tabellen helt i et nyoppsatt miljø,
    // og da vil de senere insert-ene uansett feile på en mer talende måte.
    // Vi logger og lar runMappingHealthMonitor fortsette så feilen blir
    // synlig i samme telemetri som før.
    logger.warn(TAG, "ensureMappingAlertColumns feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function envFloat(key: string, fallback: number, min = 0, max = 1): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function envInt(key: string, fallback: number, min = 1, max = 10_000): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export interface MonitorConfig {
  /** Terskel for hitRate (0..1). Faller en regel under denne sender vi alarm. */
  threshold: number;
  /** Buffer over terskel som kreves for "friskmelding". Hindrer flapping. */
  recoveryBuffer: number;
  /** Minimum antall evaluerte webhooks før vi vurderer å varsle. */
  minEvaluated: number;
  /**
   * Task #1003 — retention for `connector_mapping_alert_history`. Rader med
   * `resolvedAt` eldre enn dette antall dager slettes av en periodisk
   * opprydningsjobb i monitoren. Default 90 dager.
   */
  historyRetentionDays: number;
}

export function getMonitorConfig(): MonitorConfig {
  const threshold = envFloat("CONNECTOR_MAPPING_HEALTH_THRESHOLD", 0.5);
  const minEvaluated = envInt("CONNECTOR_MAPPING_HEALTH_MIN_SAMPLES", 20, 1, SAMPLE_WINDOW);
  // Default 5 prosentpoengs hysterese: alarm < 50%, frisk >= 55%.
  const recoveryBuffer = envFloat("CONNECTOR_MAPPING_HEALTH_RECOVERY_BUFFER", 0.05);
  // Task #1003 — historikk-retention. Tillater 1..3650 dager (10 år) for
  // fleksibilitet i miljøer som vil holde lengre/kortere historikk.
  const historyRetentionDays = envInt("CONNECTOR_MAPPING_HEALTH_HISTORY_DAYS", 90, 1, 3650);
  return { threshold, minEvaluated, recoveryBuffer, historyRetentionDays };
}

interface MappingHealth {
  mappingId: string;
  connectorId: string;
  connectorLabel: string;
  sourceEventType: string;
  targetEvent: string;
  evaluated: number;
  hits: number;
  hitRate: number; // 0..1, uavhengig av evaluated > 0 (settes til 1 ved 0 for å ignorere)
}

/** Hjelpefunksjon: kalkulér helse for én mapping mot en gitt inbox-batch. */
function evaluateMapping(
  mapping: { id: string; connectorId: string; sourceEventType: string; sourcePath: string; targetEvent: string; transform: string },
  connectorLabel: string,
  inbox: Array<{ id: string; eventType: string | null; rawPayload: unknown }>,
): MappingHealth {
  let evaluated = 0;
  let hits = 0;
  for (const item of inbox) {
    if (mapping.sourceEventType !== "*" && mapping.sourceEventType !== item.eventType) continue;
    evaluated++;
    try {
      const raw = extractValue(item.rawPayload, mapping.sourcePath);
      const value = applyTransform(raw, mapping.transform as Transform);
      if (value !== undefined && value !== null) hits++;
    } catch {
      // Telles som miss — feil i evaluator betyr at regelen ikke kan
      // produsere en verdi for denne payloaden.
    }
  }
  const hitRate = evaluated > 0 ? hits / evaluated : 1;
  return {
    mappingId: mapping.id,
    connectorId: mapping.connectorId,
    connectorLabel,
    sourceEventType: mapping.sourceEventType,
    targetEvent: mapping.targetEvent,
    evaluated,
    hits,
    hitRate,
  };
}

export interface MonitorRunSummary {
  scannedConnectors: number;
  scannedMappings: number;
  newAlerts: number;
  recoveries: number;
  stillAlerting: number;
  /**
   * Task #999 — antall alarmer som hadde utløpt snooze (snoozeUntil < now)
   * mens ackedAt fortsatt var satt og regelen fortsatt var under terskel.
   * For disse er ack-feltene nullstilt og en oppfølgings-notification
   * sendt slik at drift faktisk får et nytt pling i stedet for at alarmen
   * stille kommer tilbake i default-listen.
   */
  snoozeExpiredReminders: number;
  /**
   * Task #1003 — antall historikk-rader som denne kjøringen ryddet bort
   * fordi de var eldre enn `historyRetentionDays`. 0 hvis kjøringen
   * hoppet over opprydningen pga. rate-limit.
   */
  historyRowsDeleted: number;
  config: MonitorConfig;
}

// Task #1003 — Cleanup-jobben er idempotent og billig (delete med indeks
// på resolved_at), men selve monitoren kjører hvert 5. minutt. Vi ønsker
// ikke å banke på DB-en med en delete så ofte når retention måles i dager.
// Rate-limit til maks én cleanup-kjøring per time per prosess. Tester kan
// tvinge en kjøring via `cleanupMappingAlertHistory({ force: true })`.
const HISTORY_CLEANUP_MIN_INTERVAL_MS = 60 * 60 * 1000;
let lastHistoryCleanupAt = 0;

/**
 * Task #1003 — slett mapping-alarm-historikk-rader eldre enn
 * `CONNECTOR_MAPPING_HEALTH_HISTORY_DAYS` (default 90). Returnerer antall
 * slettede rader. Rate-limites til en kjøring per time med mindre
 * `force: true`. Synlig som `historyRowsDeleted` i monitor-summaryen og
 * logget når noe faktisk ble slettet.
 */
export async function cleanupMappingAlertHistory(
  opts: { force?: boolean; now?: number } = {},
): Promise<number> {
  const { force = false, now = Date.now() } = opts;
  if (!force && now - lastHistoryCleanupAt < HISTORY_CLEANUP_MIN_INTERVAL_MS) {
    return 0;
  }
  lastHistoryCleanupAt = now;

  const retentionDays = envInt("CONNECTOR_MAPPING_HEALTH_HISTORY_DAYS", 90, 1, 3650);
  const cutoff = new Date(now - retentionDays * 24 * 60 * 60 * 1000);

  try {
    // Bruk node-postgres' rowCount fremfor `RETURNING id` for å unngå å
    // materialisere alle slettede ID-er i minnet ved første store
    // backlog-rydding (kommentert i Task #1003 code review).
    const result = await db
      .delete(connectorMappingAlertHistory)
      .where(lt(connectorMappingAlertHistory.resolvedAt, cutoff));
    const deleted = (result as { rowCount?: number | null }).rowCount ?? 0;
    if (deleted > 0) {
      logger.info(TAG, "ryddet gamle mapping-alarm-historikk-rader", {
        deleted,
        retentionDays,
        cutoff: cutoff.toISOString(),
      });
    }
    return deleted;
  } catch (err) {
    logger.warn(TAG, "cleanupMappingAlertHistory feilet", {
      error: err instanceof Error ? err.message : String(err),
      retentionDays,
    });
    return 0;
  }
}

/** Test-only: nullstill rate-limit-timestampet for cleanup-jobben. */
export function _resetHistoryCleanupRateLimitForTests(): void {
  lastHistoryCleanupAt = 0;
}

/** Skann alle aktive connectors og send alarm/friskmelding der det trengs. */
export async function runMappingHealthMonitor(): Promise<MonitorRunSummary> {
  const config = getMonitorConfig();
  const summary: MonitorRunSummary = {
    scannedConnectors: 0,
    scannedMappings: 0,
    newAlerts: 0,
    recoveries: 0,
    stillAlerting: 0,
    snoozeExpiredReminders: 0,
    historyRowsDeleted: 0,
    config,
  };

  // Task #1003 — rydd gammel alarm-historikk så tabellen ikke vokser i det
  // uendelige. Rate-limit i selve cleanup-funksjonen sørger for at vi
  // ikke kjører delete på hvert 5-minutters monitor-kall.
  summary.historyRowsDeleted = await cleanupMappingAlertHistory();

  // Task #580 / Task #877 — sørg for at unik-indeksen for ON CONFLICT-mål
  // eksisterer før vi gjør den første insert-en, samt at ack-kolonnene
  // (Task #988) finnes. Index-helperen er konsolidert i schema-self-heal.ts;
  // begge ensure-kallene er idempotente og memoisert pr. prosess.
  await ensureCriticalConnectorIndexes();
  await ensureMappingAlertColumns();

  const connectors = await db
    .select({
      id: connectorsInstalled.id,
      provider: connectorsInstalled.provider,
      kind: connectorsInstalled.kind,
      displayName: connectorsInstalled.displayName,
      status: connectorsInstalled.status,
    })
    .from(connectorsInstalled)
    .where(eq(connectorsInstalled.status, "active"));

  summary.scannedConnectors = connectors.length;

  for (const connector of connectors) {
    try {
      await scanConnector(connector, config, summary);
    } catch (err) {
      logger.warn(TAG, "scan av connector feilet", {
        connectorId: connector.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return summary;
}

async function scanConnector(
  connector: { id: string; provider: string; kind: string; displayName: string | null; status: string },
  config: MonitorConfig,
  summary: MonitorRunSummary,
): Promise<void> {
  const connectorLabel = connector.displayName?.trim() ? connector.displayName : `${connector.kind}/${connector.provider}`;

  const mappings = await db
    .select()
    .from(webhookMappings)
    .where(and(
      eq(webhookMappings.connectorId, connector.id),
      eq(webhookMappings.isActive, true),
    ));

  if (mappings.length === 0) {
    // Hvis det ikke finnes aktive mappinger lenger, rydd vekk evt. alarm-rader
    // så vi ikke beholder utdaterte alarmer for slettede regler.
    await db.delete(connectorMappingAlerts).where(eq(connectorMappingAlerts.connectorId, connector.id));
    return;
  }

  const inbox = await db
    .select({ id: webhookInbox.id, eventType: webhookInbox.eventType, rawPayload: webhookInbox.rawPayload })
    .from(webhookInbox)
    .where(eq(webhookInbox.connectorId, connector.id))
    .orderBy(desc(webhookInbox.createdAt))
    .limit(SAMPLE_WINDOW);

  if (inbox.length === 0) return; // Ingen webhook-historikk å vurdere mot.

  // Pre-last gjeldende alarm-state for connectoren slik at vi kan
  // sammenligne uten å spørre DB pr. mapping.
  const activeAlerts = await db
    .select()
    .from(connectorMappingAlerts)
    .where(eq(connectorMappingAlerts.connectorId, connector.id));
  const alertMap = new Map(activeAlerts.map((a) => [a.mappingId, a]));

  // Rydd alarmer for mappinger som er deaktivert/slettet — ellers ville
  // de blitt hengende som "uløste" alarmer for alltid.
  const activeMappingIds = new Set(mappings.map((m) => m.id));
  const orphanAlerts = activeAlerts.filter((a) => !activeMappingIds.has(a.mappingId));
  if (orphanAlerts.length > 0) {
    await db.delete(connectorMappingAlerts).where(
      inArray(connectorMappingAlerts.mappingId, orphanAlerts.map((a) => a.mappingId)),
    );
  }

  for (const m of mappings) {
    summary.scannedMappings++;
    const health = evaluateMapping(m, connectorLabel, inbox);
    const existingAlert = alertMap.get(m.id) ?? null;
    const recoveryThreshold = Math.min(1, config.threshold + config.recoveryBuffer);

    // Vi krever et minimum av evaluerte poster for *både* alarm og
    // friskmelding — ellers risikerer vi å friskmelde noe som bare
    // mangler nylige observasjoner (data-tørke).
    if (health.evaluated < config.minEvaluated) continue;

    const isUnhealthy = health.hitRate < config.threshold;
    const isHealthy = health.hitRate >= recoveryThreshold;

    if (isUnhealthy && !existingAlert) {
      await sendAlertNotification(connector, m, health, config);
      await db.insert(connectorMappingAlerts).values({
        mappingId: m.id,
        connectorId: connector.id,
        hitRate: Math.round(health.hitRate * 10_000),
        evaluated: health.evaluated,
        hits: health.hits,
        thresholdBp: Math.round(config.threshold * 10_000),
      }).onConflictDoNothing({ target: connectorMappingAlerts.mappingId });
      summary.newAlerts++;
      continue;
    }

    if (isUnhealthy && existingAlert) {
      // Task #999 — hvis drift har kvittert ut alarmen med en snooze, og
      // snoozen nå er utløpt mens regelen fortsatt er under terskel, så
      // sender vi en oppfølgings-notification og nullstiller ack-feltene
      // slik at alarmen er fersk igjen i default-listen. Uten dette ville
      // alarmen kommet stille tilbake og bare blitt synlig for noen som
      // tilfeldigvis åpnet fanen.
      const now = Date.now();
      const snoozeExpired = existingAlert.snoozeUntil != null
        && existingAlert.snoozeUntil.getTime() < now
        && existingAlert.ackedAt != null;
      if (snoozeExpired) {
        await sendSnoozeExpiredNotification(connector, m, health, config);
        await db
          .update(connectorMappingAlerts)
          .set({
            ackedAt: null,
            ackedBy: null,
            ackComment: null,
            snoozeUntil: null,
            // Oppdater også snapshot + triggeredAt slik at alarmen
            // fremstår som ny i UI-en (sortering på triggeredAt).
            hitRate: Math.round(health.hitRate * 10_000),
            evaluated: health.evaluated,
            hits: health.hits,
            thresholdBp: Math.round(config.threshold * 10_000),
            triggeredAt: new Date(now),
          })
          .where(eq(connectorMappingAlerts.mappingId, m.id));
        summary.snoozeExpiredReminders++;
        continue;
      }
      summary.stillAlerting++;
      continue;
    }

    if (isHealthy && existingAlert) {
      await sendRecoveryNotification(connector, m, health, existingAlert.thresholdBp);
      // Task #989 — skriv en historikk-rad før vi sletter den aktive
      // alarm-raden, slik at drift kan se mønstre i Mapping-helse-fanen
      // ("denne mappingen har alarmert tre ganger denne uken"). Vi
      // snapshotter både hitRate ved utløsning (fra alarm-raden) og ved
      // friskmelding (fra denne kjøringens helse-måling).
      try {
        await db.insert(connectorMappingAlertHistory).values({
          mappingId: m.id,
          connectorId: connector.id,
          thresholdBp: existingAlert.thresholdBp,
          hitRateAtTriggerBp: existingAlert.hitRate,
          hitRateAtRecoveryBp: Math.round(health.hitRate * 10_000),
          evaluatedAtTrigger: existingAlert.evaluated,
          hitsAtTrigger: existingAlert.hits,
          evaluatedAtRecovery: health.evaluated,
          hitsAtRecovery: health.hits,
          triggeredAt: existingAlert.triggeredAt,
        });
      } catch (err) {
        // Historikken er nice-to-have for drift; en feil her skal ikke
        // hindre selve friskmeldingen. Logges for synlighet.
        logger.warn(TAG, "kunne ikke skrive alarm-historikk", {
          connectorId: connector.id,
          mappingId: m.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      await db.delete(connectorMappingAlerts).where(eq(connectorMappingAlerts.mappingId, m.id));
      summary.recoveries++;
    }
  }
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(0)}%`;
}

async function sendAlertNotification(
  connector: { id: string; kind: string; provider: string; displayName: string | null },
  mapping: { id: string; sourceEventType: string; sourcePath: string; targetEvent: string },
  health: MappingHealth,
  config: MonitorConfig,
): Promise<void> {
  const title = `Mapping ute av synk: ${health.connectorLabel}`;
  const message = [
    `Regelen som mapper "${mapping.sourcePath}" → "${mapping.targetEvent}" treffer kun ${formatPercent(health.hitRate)} `
      + `av siste ${health.evaluated} webhooks (${health.hits}/${health.evaluated}).`,
    `Terskelen er ${formatPercent(config.threshold)}.`,
    `Sjekk om leverandøren har endret payload-struktur, eller juster mapping-regelen.`,
  ].join(" ");

  try {
    await db.insert(adminNotifications).values({
      type: "connector_mapping_health",
      title,
      message,
      link: `/admin/_shell/koblinger?connector=${connector.id}&tab=mappings`,
    });
  } catch (err) {
    logger.warn(TAG, "createAdminNotification feilet", { mappingId: mapping.id, error: String(err) });
  }

  await recordAudit({
    connectorId: connector.id,
    action: "mapping_updated",
    details: {
      reason: "mapping_health_alert",
      mappingId: mapping.id,
      sourceEventType: mapping.sourceEventType,
      sourcePath: mapping.sourcePath,
      targetEvent: mapping.targetEvent,
      hitRate: health.hitRate,
      evaluated: health.evaluated,
      hits: health.hits,
      threshold: config.threshold,
    },
  });

  logger.warn(TAG, "mapping under terskel — alarm sendt", {
    connectorId: connector.id,
    mappingId: mapping.id,
    hitRate: health.hitRate,
    threshold: config.threshold,
  });
}

async function sendSnoozeExpiredNotification(
  connector: { id: string; kind: string; provider: string; displayName: string | null },
  mapping: { id: string; sourceEventType: string; sourcePath: string; targetEvent: string },
  health: MappingHealth,
  config: MonitorConfig,
): Promise<void> {
  // Task #999 — egen "snooze utløpt" notification slik at drift skjønner
  // at det ikke er en helt ny alarm, men den samme regelen som de allerede
  // har sett på og kvittert ut for en periode. Bruker eget prefix i tittel
  // og en setning som forklarer at snoozen er utløpt.
  const title = `Snooze utløpt — fortsatt under terskel: ${health.connectorLabel}`;
  const message = [
    `Mapping-regelen "${mapping.sourcePath}" → "${mapping.targetEvent}" ble kvittert ut, men snoozen er utløpt `
      + `og treffer fortsatt kun ${formatPercent(health.hitRate)} `
      + `av siste ${health.evaluated} webhooks (${health.hits}/${health.evaluated}).`,
    `Terskelen er ${formatPercent(config.threshold)}.`,
    `Alarmen er gjort fersk igjen — ta en ny kikk eller eskaler til leverandøren.`,
  ].join(" ");

  try {
    await db.insert(adminNotifications).values({
      type: "connector_mapping_health",
      title,
      message,
      link: `/admin/_shell/koblinger?connector=${connector.id}&tab=mappings`,
    });
  } catch (err) {
    logger.warn(TAG, "createAdminNotification (snooze-expired) feilet", {
      mappingId: mapping.id,
      error: String(err),
    });
  }

  await recordAudit({
    connectorId: connector.id,
    action: "mapping_updated",
    details: {
      reason: "mapping_health_snooze_expired",
      mappingId: mapping.id,
      sourceEventType: mapping.sourceEventType,
      sourcePath: mapping.sourcePath,
      targetEvent: mapping.targetEvent,
      hitRate: health.hitRate,
      evaluated: health.evaluated,
      hits: health.hits,
      threshold: config.threshold,
    },
  });

  logger.warn(TAG, "snooze utløpt — påminnelse sendt", {
    connectorId: connector.id,
    mappingId: mapping.id,
    hitRate: health.hitRate,
    threshold: config.threshold,
  });
}

async function sendRecoveryNotification(
  connector: { id: string; kind: string; provider: string; displayName: string | null },
  mapping: { id: string; sourceEventType: string; sourcePath: string; targetEvent: string },
  health: MappingHealth,
  previousThresholdBp: number,
): Promise<void> {
  const title = `Mapping friskmeldt: ${health.connectorLabel}`;
  const message = [
    `Regelen "${mapping.sourcePath}" → "${mapping.targetEvent}" treffer nå ${formatPercent(health.hitRate)} `
      + `av siste ${health.evaluated} webhooks (${health.hits}/${health.evaluated}).`,
    `Tidligere alarm med terskel ${formatPercent(previousThresholdBp / 10_000)} er fjernet.`,
  ].join(" ");

  try {
    await db.insert(adminNotifications).values({
      type: "connector_mapping_health",
      title,
      message,
      link: `/admin/_shell/koblinger?connector=${connector.id}&tab=mappings`,
    });
  } catch (err) {
    logger.warn(TAG, "createAdminNotification (recovery) feilet", { mappingId: mapping.id, error: String(err) });
  }

  await recordAudit({
    connectorId: connector.id,
    action: "mapping_updated",
    details: {
      reason: "mapping_health_recovered",
      mappingId: mapping.id,
      sourcePath: mapping.sourcePath,
      targetEvent: mapping.targetEvent,
      hitRate: health.hitRate,
      evaluated: health.evaluated,
      hits: health.hits,
    },
  });

  logger.info(TAG, "mapping friskmeldt", {
    connectorId: connector.id,
    mappingId: mapping.id,
    hitRate: health.hitRate,
  });
}
