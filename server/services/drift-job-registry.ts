// Task #454 — Registry over jobber drift kan trigge manuelt.
//
// Hver entry kobler en stabil nøkkel mot en runner-funksjon og menneskelig
// metadata. Når admin trykker "Kjør nå" i Jobber-siden:
//   1) vi setter drift_jobs.lastStatus = "running"
//   2) inserter en ny drift_job_runs-rad
//   3) kaller runner og fanger duration + output
//   4) oppdaterer drift_jobs med ferdig-status og siste output/error
//
// Registry-en er bevisst kort — vi peker mot allerede eksisterende
// scheduler-funksjoner heller enn å duplisere logikk. Nye jobber legges
// til ved å registrere dem her og pushe seedede rader til drift_jobs.

import { db } from "../db";
import { eq } from "drizzle-orm";
import { driftJobs, driftJobRuns, type DriftJob } from "@shared/schema";
import { logger } from "../logger";

export interface JobRunContext {
  triggeredBy: "manual" | "schedule" | "api";
  triggeredByUser?: string | null;
}

export interface JobRunResult {
  /** Kort menneskelig oppsummering ("21 ordre eksportert"). */
  summary?: string;
  /** Strukturerte detaljer for drift-loggen (1-3 linjer). */
  detail?: Record<string, unknown>;
}

export type JobRunner = (ctx: JobRunContext) => Promise<JobRunResult | void>;

export interface JobDefinition {
  key: string;
  label: string;
  description: string;
  schedule: string;
  category: "innhold" | "marked" | "ordre" | "integrasjon" | "drift" | "annet";
  run: JobRunner;
}

const REGISTRY: Map<string, JobDefinition> = new Map();

function register(def: JobDefinition): void {
  REGISTRY.set(def.key, def);
}

// ---------------------------------------------------------------------
// Job-definisjoner. Vi laster runner-funksjonene lazy via dynamic import
// så denne modulen kan importeres uten å dra inn hele schedulerens
// avhengighetstre (test- og migrasjons-stier).
// ---------------------------------------------------------------------
register({
  key: "scheduler.run-all",
  label: "Kjør hele scheduler-passet",
  description: "Trigger en full runde av automatiserings-scheduleren. Brukes når en manuell synk er ønsket utenfor neste planlagte slot.",
  schedule: "Hvert 60. sekund",
  category: "drift",
  async run() {
    const mod = await import("../scheduler");
    if (typeof mod.runScheduler === "function") {
      await mod.runScheduler();
      return { summary: "Scheduler-pass fullført" };
    }
    return { summary: "Scheduler ikke tilgjengelig (ingen runScheduler eksportert)" };
  },
});

register({
  key: "ecommerce.review-requests",
  label: "Send anmeldelses-forespørsler",
  description: "Plukker fullførte ordre og sender ut review-request-e-poster for de som er klare for ny henvendelse.",
  schedule: "Daglig 09:15",
  category: "ordre",
  async run() {
    const { processReviewRequests } = await import("../scheduler/ecommerce-jobs");
    await processReviewRequests();
    return { summary: "Review-requests behandlet" };
  },
});

register({
  key: "ecommerce.abandoned-carts",
  label: "Forlatte handlekurver",
  description: "Skanner forlatte handlekurver og kjøre abandoned-cart-flowen.",
  schedule: "Hver 30. min",
  category: "ordre",
  async run() {
    const { processAbandonedCartsJob } = await import("../scheduler/ecommerce-jobs");
    await processAbandonedCartsJob();
    return { summary: "Forlatte handlekurver kjørt" };
  },
});

register({
  key: "ecommerce.inventory-sync",
  label: "Lagersynk",
  description: "Synkroniserer lagernivåer mot eksterne kilder (Woo, 3PL).",
  schedule: "Hver 2. time",
  category: "integrasjon",
  async run() {
    const { processInventorySync } = await import("../scheduler/ecommerce-jobs");
    await processInventorySync();
    return { summary: "Lagersynk kjørt" };
  },
});

register({
  key: "ecommerce.expired-checkouts",
  label: "Rydd utløpte checkouts",
  description: "Markerer checkout-drafts som er eldre enn TTL-en som expired og frigjør reservert lager.",
  schedule: "Hver 15. min",
  category: "ordre",
  async run() {
    const { processExpiredCheckouts } = await import("../scheduler/ecommerce-jobs");
    await processExpiredCheckouts();
    return { summary: "Utløpte checkouts ryddet" };
  },
});

register({
  key: "drift.driftsko-alerts",
  label: "Driftskø-alarmer",
  description: "Skanner driftskø for nye feil og sender e-post/SMS til drift hvis terskler er overskredet.",
  schedule: "Hver 5. min",
  category: "drift",
  async run() {
    const { processDriftskoAlerts } = await import("./notifications/driftsko-alerts");
    const result = await processDriftskoAlerts({ force: true });
    return { summary: `Skann ferdig: ${result?.dispatched ?? 0} varsler sendt`, detail: result as Record<string, unknown> };
  },
});

register({
  key: "drift.backup-orders",
  label: "Backup: ordre",
  description: "Eksporterer alle ordrer (siste 90 dager) til CSV som drift kan laste ned.",
  schedule: "Daglig 03:00",
  category: "drift",
  async run(ctx) {
    const { runBackup } = await import("./drift-backup");
    const r = await runBackup("orders", ctx.triggeredBy);
    return { summary: `${r.rowCount} rader eksportert`, detail: { backupId: r.id, sizeBytes: r.sizeBytes } };
  },
});

register({
  key: "drift.backup-customers",
  label: "Backup: kunder",
  description: "Eksporterer kundetabellen til CSV.",
  schedule: "Daglig 03:10",
  category: "drift",
  async run(ctx) {
    const { runBackup } = await import("./drift-backup");
    const r = await runBackup("customers", ctx.triggeredBy);
    return { summary: `${r.rowCount} rader eksportert`, detail: { backupId: r.id, sizeBytes: r.sizeBytes } };
  },
});

register({
  key: "drift.backup-accounting",
  label: "Backup: regnskap",
  description: "Eksporterer regnskapsbilag (siste 12 måneder) til CSV.",
  schedule: "Daglig 03:20",
  category: "drift",
  async run(ctx) {
    const { runBackup } = await import("./drift-backup");
    const r = await runBackup("accounting", ctx.triggeredBy);
    return { summary: `${r.rowCount} rader eksportert`, detail: { backupId: r.id, sizeBytes: r.sizeBytes } };
  },
});

register({
  key: "fronts.ssl-issuance",
  label: "SSL-utstedelse (ACME / Let's Encrypt)",
  description: "Plukker opp jobber fra ssl_issuance_queue og utsteder ekte sertifikater via ACME (Let's Encrypt). Suksess setter sslStatus=active + sslCertExpiresAt; feil retries opp til SSL_QUEUE_MAX_ATTEMPTS før entry forkastes og sslStatus=failed.",
  schedule: "Hver 5. min (auto via scheduler)",
  category: "drift",
  async run() {
    const { processSslIssuanceQueue } = await import("./ssl-issuance-worker");
    const r = await processSslIssuanceQueue();
    return {
      summary: `${r.scanned} jobb(er) behandlet — ${r.succeeded} ok, ${r.retried} retry, ${r.abandoned} forkastet`,
      detail: r as unknown as Record<string, unknown>,
    };
  },
});

register({
  key: "store-import.process-pending",
  label: "Import: kjør neste pending butikk-import",
  description: "Plukker neste `pending` rad i store_import_jobs og kjører den (Woo eller Shopify). Failed jobber retries automatisk inntil 3 ganger; deretter må admin trykke 'Prøv på nytt' i wizarden eller drift-konsollen.",
  schedule: "Hver 60. sekund (auto via scheduler)",
  category: "integrasjon",
  async run() {
    const { processPendingImportJobs, purgeExpiredPreviews } = await import("./store-import");
    const purged = await purgeExpiredPreviews();
    const r = await processPendingImportJobs();
    if (r.status === "noop") {
      return { summary: purged > 0 ? `Ingen ventende import. ${purged} utløpte preview-rader ryddet.` : "Ingen ventende import." };
    }
    if (r.status === "failed") {
      return {
        summary: `Import-jobb ${r.startedJobId} feilet: ${r.errorMessage ?? "ukjent feil"}`,
        detail: { jobId: r.startedJobId, error: r.errorMessage, purgedPreviews: purged },
      };
    }
    return {
      summary: `Import-jobb ${r.startedJobId} fullført.`,
      detail: { jobId: r.startedJobId, purgedPreviews: purged },
    };
  },
});

register({
  key: "cdp.destination-drift-alert",
  label: "CDP-aktivering: drift-watcher",
  description: "Skanner cdp_destination_metrics (siste 60 min) og varsler drift når en destinasjon bryter terskel for drop-rate (>10%), success-rate (<80%) eller p95-latens (>5000 ms). Per-destinasjon snooze i system_settings.cdp_activation_alert_snoozes, cooldown via orb_notifications.",
  schedule: "Hver 5. min (auto via scheduler)",
  category: "drift",
  async run() {
    const { processCdpDestinationDriftAlerts } = await import("../scheduler/cdp-destination-drift-alert");
    const r = await processCdpDestinationDriftAlerts();
    return {
      summary: `${r.scanned} destinasjon(er) skannet — ${r.breached} brudd, ${r.dispatched} varslet, ${r.snoozed} snoozet, ${r.skipped} i cooldown`,
      detail: r as unknown as Record<string, unknown>,
    };
  },
});

register({
  key: "push.provider-failure-alert",
  label: "Push-varsler: provider-feilrate-watcher",
  description: "Skanner push_delivery_log (siste 30 min) per (tenant, provider) og varsler drift + support-e-post når feil-rate > 25 % eller ≥ 10 absolutte feil. Dedup pr. (tenant, provider) i 60 min via orb_notifications.dedup_key.",
  schedule: "Hver 5. min (auto via scheduler, 60-min dedup)",
  category: "drift",
  async run() {
    const { processPushProviderFailureAlerts } = await import("../scheduler/push-provider-failure-alert");
    const r = await processPushProviderFailureAlerts();
    return {
      summary: `${r.scanned} (tenant, provider) skannet — ${r.breached} brudd, ${r.dispatched} varslet, ${r.skipped} hoppet over`,
      detail: r as unknown as Record<string, unknown>,
    };
  },
});

register({
  key: "inbox.sla-monitor",
  label: "Innboks: SLA-overvåkning",
  description: "Skanner åpne innboks-saker mot konfigurerte SLA-er. Saker som har brutt første-svar eller løsningsfrist (og som har escalateOnBreach=true) får et drift-varsel slik at vakthavende kan plukke dem opp.",
  schedule: "Hver 5. min",
  category: "drift",
  async run() {
    const { runInboxSlaMonitor } = await import("./inbox-sla-monitor");
    const r = await runInboxSlaMonitor();
    return {
      summary: `${r.breached} brudd / ${r.scanned} åpne saker / ${r.escalated} eskalert`,
      detail: r as unknown as Record<string, unknown>,
    };
  },
});

// ---------------------------------------------------------------------
// API
// ---------------------------------------------------------------------
export function listJobDefinitions(): JobDefinition[] {
  return Array.from(REGISTRY.values()).sort((a, b) => a.label.localeCompare(b.label, "nb"));
}

export function getJobDefinition(key: string): JobDefinition | undefined {
  return REGISTRY.get(key);
}

/**
 * Sørger for at alle definerte jobber finnes i drift_jobs-tabellen. Kjøres
 * ved oppstart fra server/index.ts og hver gang admin-UI åpner siden.
 */
export async function ensureJobsSeeded(): Promise<void> {
  const existing = await db.select().from(driftJobs);
  const existingKeys = new Set(existing.map((r) => r.key));
  for (const def of REGISTRY.values()) {
    if (existingKeys.has(def.key)) continue;
    await db.insert(driftJobs).values({
      key: def.key,
      label: def.label,
      description: def.description,
      schedule: def.schedule,
      category: def.category,
      isEnabled: true,
      lastStatus: "idle",
    }).onConflictDoNothing();
  }
}

/**
 * Kjør en jobb manuelt og persistér resultat. Throws hvis runner kaster.
 */
export async function runJob(key: string, ctx: JobRunContext): Promise<DriftJob> {
  const def = REGISTRY.get(key);
  if (!def) throw new Error(`Ukjent jobb: ${key}`);

  const startedAt = new Date();
  const [run] = await db.insert(driftJobRuns).values({
    jobKey: key,
    status: "running",
    startedAt,
    triggeredBy: ctx.triggeredBy,
    triggeredByUser: ctx.triggeredByUser ?? null,
  }).returning();

  await db.update(driftJobs)
    .set({ lastStatus: "running", lastRunAt: startedAt, updatedAt: new Date() })
    .where(eq(driftJobs.key, key));

  let status: "ok" | "failed" = "ok";
  let summary = "Fullført";
  let errorMsg: string | null = null;
  let detail: Record<string, unknown> | undefined;
  try {
    const result = await def.run(ctx);
    if (result?.summary) summary = result.summary;
    if (result?.detail) detail = result.detail;
  } catch (err) {
    status = "failed";
    errorMsg = err instanceof Error ? err.message : String(err);
    logger.error("DriftJobs", `Jobb ${key} feilet: ${errorMsg}`);
  }
  const endedAt = new Date();
  const durationMs = endedAt.getTime() - startedAt.getTime();
  const outputText = detail ? `${summary}\n${JSON.stringify(detail, null, 2)}` : summary;

  await db.update(driftJobRuns)
    .set({
      status,
      endedAt,
      durationMs,
      output: status === "ok" ? outputText : null,
      error: errorMsg,
    })
    .where(eq(driftJobRuns.id, run.id));

  const [updated] = await db.update(driftJobs)
    .set({
      lastStatus: status,
      lastRunAt: startedAt,
      lastDurationMs: durationMs,
      lastError: errorMsg,
      lastOutput: status === "ok" ? outputText : null,
      updatedAt: new Date(),
    })
    .where(eq(driftJobs.key, key))
    .returning();

  return updated;
}
