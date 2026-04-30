// Task #454 — Innboks SLA-monitor.
//
// Skanner åpne saker (communication_logs.status NOT IN ('resolved','failed'))
// mot konfigurerte SLA-er per kategori. For hver sak som har brutt
// `firstResponseMinutes` eller `resolutionMinutes` registrerer vi et
// drifts-varsel via logger + `drift_job_runs.output` slik at vakthavende
// kan plukke det opp i Drift-konsollen → Jobber-fanen.
//
// Eskalering er i denne første runden et logg-varsel. Når et eget
// notifikasjons-modul finnes (#465) kan vi her også sende e-post/SMS til
// dem som er konfigurert i innboks-SLA-en.

import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import { communicationLogs, inboxSlaConfigs, type InboxSlaConfig } from "@shared/schema";
import { logger } from "../logger";

export interface InboxSlaMonitorResult {
  scanned: number;
  configured: number;
  breached: number;
  escalated: number;
  breaches: Array<{
    logId: string;
    category: string;
    ageMinutes: number;
    firstResponseBreached: boolean;
    resolutionBreached: boolean;
    escalated: boolean;
  }>;
}

export async function runInboxSlaMonitor(): Promise<InboxSlaMonitorResult> {
  const slaRows = await db.select().from(inboxSlaConfigs);
  const slaByCat = new Map<string, InboxSlaConfig>();
  for (const s of slaRows) slaByCat.set(s.category, s);
  const fallback = slaByCat.get("default") ?? null;

  if (slaByCat.size === 0) {
    logger.info("InboxSLA", "Ingen SLA-konfigurasjon — hopper over skann.");
    return { scanned: 0, configured: 0, breached: 0, escalated: 0, breaches: [] };
  }

  // Vi ser bare på saker fra siste 30 dager: eldre saker som ikke er
  // markert resolved kan trygt ignoreres her, monitor-siden er for live-
  // overvåkning.
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const openLogs = await db.select().from(communicationLogs)
    .where(and(
      sql`${communicationLogs.status} NOT IN ('resolved', 'failed')`,
      sql`${communicationLogs.createdAt} >= ${since}`,
    ))
    .orderBy(desc(communicationLogs.createdAt))
    .limit(500);

  const now = Date.now();
  const breaches: InboxSlaMonitorResult["breaches"] = [];
  let escalated = 0;

  for (const log of openLogs) {
    const sla = slaByCat.get(log.type) ?? fallback;
    if (!sla) continue;
    const ageMs = now - new Date(log.createdAt).getTime();
    const ageMinutes = Math.round(ageMs / 60_000);
    const firstResponseBreached = ageMs > sla.firstResponseMinutes * 60_000;
    const resolutionBreached = ageMs > sla.resolutionMinutes * 60_000;
    if (!firstResponseBreached && !resolutionBreached) continue;

    const shouldEscalate = sla.escalateOnBreach && resolutionBreached;
    if (shouldEscalate) {
      escalated += 1;
      logger.warn(
        "InboxSLA",
        `Sak ${log.id} (kategori=${log.type}) har brutt løsnings-SLA (${sla.resolutionMinutes} min). Alder: ${ageMinutes} min. Eskalerer.`,
      );
    } else {
      logger.info(
        "InboxSLA",
        `Sak ${log.id} (kategori=${log.type}) har brutt SLA. Alder: ${ageMinutes} min. (firstResponseBreached=${firstResponseBreached}, resolutionBreached=${resolutionBreached})`,
      );
    }
    breaches.push({
      logId: log.id,
      category: log.type,
      ageMinutes,
      firstResponseBreached,
      resolutionBreached,
      escalated: shouldEscalate,
    });
  }

  return {
    scanned: openLogs.length,
    configured: slaRows.length,
    breached: breaches.length,
    escalated,
    breaches: breaches.slice(0, 50),
  };
}
