// Task #393 — Bakgrunnsjobb som pinger alle aktive kilders konfig-endepunkter
// og skriver ny rad i `source_health_checks`. Hvis siste status går fra
// `ok` → `crit`, opprettes en `system_event` av type `source_health_critical`.
//
// Kjører normalt hver 10. minutt fra `runQuickTasks` i scheduler. Eksporterer
// også `runSourceHealthCheckForId` som brukes synkront av "Test kobling nå"-
// knappen i `KoblingerHub` og `KildeDetalj`.

import { sql, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { sourceHealthChecks, type SourceHealthCheck } from "@shared/schema/admin-modules";
import { systemEvents, sites } from "@shared/schema/system";
import { adPlatformConnections } from "@shared/schema/marketing";

export type HealthStatus = "ok" | "warn" | "crit";

export interface SourceHealthResult {
  sourceId: string;
  sourceName: string;
  status: HealthStatus;
  note: string;
  durationMs: number;
}

interface SourceTarget {
  sourceId: string;
  sourceName: string;
  kind: "site" | "connection";
  url?: string | null;
  consecutiveErrors?: number | null;
  status?: string | null;
}

const PING_TIMEOUT_MS = 3500;

async function listActiveTargets(): Promise<SourceTarget[]> {
  const targets: SourceTarget[] = [];

  // 1. Aktive sites (butikker / fronts) — har en faktisk URL vi kan HEADe.
  try {
    const siteRows = await db
      .select()
      .from(sites)
      .where(eq(sites.isActive, true));
    for (const s of siteRows) {
      targets.push({
        sourceId: `site-${s.id}`,
        sourceName: s.displayName ?? s.name,
        kind: "site",
        url: s.baseUrl,
      });
    }
  } catch (err) {
    logger.warn("SourceHealthCheck", "Listing admin sites failed", { error: String(err) });
  }

  // 2. Aktive markedsførings-koblinger — har ikke alltid URL, så vi avleder
  // status fra consecutive-error-telleren og kobling-status.
  try {
    const conns = await db.select().from(adPlatformConnections);
    for (const c of conns) {
      // Bare ta med koblinger som er forventet å være levende.
      if (c.status === "disconnected") continue;
      targets.push({
        sourceId: `conn-${c.id}`,
        sourceName: `${c.platform}-kobling${c.accountName ? ` (${c.accountName})` : ""}`,
        kind: "connection",
        consecutiveErrors: c.consecutiveErrors ?? 0,
        status: c.status,
      });
    }
  } catch (err) {
    logger.warn("SourceHealthCheck", "Listing ad platform connections failed", { error: String(err) });
  }

  return targets;
}

async function pingSiteUrl(rawUrl: string): Promise<{ status: HealthStatus; note: string }> {
  let url = rawUrl;
  try {
    // Tillat baseUrl uten skjema (`example.com`) — anta https.
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    const u = new URL(url);
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), PING_TIMEOUT_MS);
    try {
      const res = await fetch(u.toString(), {
        method: "HEAD",
        redirect: "follow",
        signal: ctrl.signal,
      });
      if (res.ok) return { status: "ok", note: `HEAD ${res.status}` };
      if (res.status >= 500) return { status: "crit", note: `HEAD ${res.status}` };
      return { status: "warn", note: `HEAD ${res.status}` };
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Timeout / DNS / nett-feil regnes som kritisk for en aktiv kilde.
    return { status: "crit", note: `Uoppnåelig: ${msg.slice(0, 120)}` };
  }
}

function deriveConnectionStatus(target: SourceTarget): { status: HealthStatus; note: string } {
  const errs = target.consecutiveErrors ?? 0;
  if (errs >= 3) {
    return { status: "crit", note: `${errs} feil på rad — autentisering/quota?` };
  }
  if (errs > 0) {
    return { status: "warn", note: `${errs} feil på rad — overvåk` };
  }
  if (target.status && target.status !== "connected" && target.status !== "active") {
    return { status: "warn", note: `Status: ${target.status}` };
  }
  return { status: "ok", note: "Tilkobling ser frisk ut" };
}

async function getLatestStatus(sourceId: string): Promise<HealthStatus | null> {
  const rows = await db
    .select()
    .from(sourceHealthChecks)
    .where(eq(sourceHealthChecks.sourceId, sourceId))
    .orderBy(desc(sourceHealthChecks.lastRunAt))
    .limit(1);
  const r = rows[0] as SourceHealthCheck | undefined;
  if (!r) return null;
  if (r.status === "ok" || r.status === "warn" || r.status === "crit") return r.status;
  return null;
}

async function recordResult(
  target: SourceTarget,
  result: { status: HealthStatus; note: string },
): Promise<void> {
  const previous = await getLatestStatus(target.sourceId);
  await db.insert(sourceHealthChecks).values({
    sourceId: target.sourceId,
    label: `Auto-sjekk: ${target.sourceName}`,
    status: result.status,
    note: result.note,
  });
  // Strikt ok→crit-overgang per spec — ikke trigger ny event når vi går
  // fra warn→crit eller første gang vi ser kilden (previous = null).
  if (previous === "ok" && result.status === "crit") {
    try {
      await db.insert(systemEvents).values({
        type: "source_health_critical",
        title: `Kilde nede: ${target.sourceName}`,
        detail: result.note,
        severity: "error",
      });
      logger.warn("SourceHealthCheck", `Status ok→crit for ${target.sourceId}: ${result.note}`);
    } catch (err) {
      logger.warn("SourceHealthCheck", "Failed to write system_event", { error: String(err) });
    }
  }
}

async function runForTarget(target: SourceTarget): Promise<SourceHealthResult> {
  const t0 = Date.now();
  let result: { status: HealthStatus; note: string };
  if (target.kind === "site" && target.url) {
    result = await pingSiteUrl(target.url);
  } else {
    result = deriveConnectionStatus(target);
  }
  await recordResult(target, result);
  return {
    sourceId: target.sourceId,
    sourceName: target.sourceName,
    status: result.status,
    note: result.note,
    durationMs: Date.now() - t0,
  };
}

let lastRun = 0;
const TEN_MIN = 10 * 60 * 1000;

/**
 * Kjøres fra scheduler hvert 5. min, men selv-throttler til hvert 10. min slik
 * at vi får en stabil tikk uavhengig av hvor ofte caller blir invokert.
 */
export async function processSourceHealthChecks(): Promise<void> {
  const now = Date.now();
  if (now - lastRun < TEN_MIN) return;
  lastRun = now;
  try {
    const targets = await listActiveTargets();
    if (targets.length === 0) return;
    const results = await Promise.allSettled(targets.map(runForTarget));
    const ok = results.filter((r) => r.status === "fulfilled" && (r.value as SourceHealthResult).status === "ok").length;
    const warn = results.filter((r) => r.status === "fulfilled" && (r.value as SourceHealthResult).status === "warn").length;
    const crit = results.filter((r) => r.status === "fulfilled" && (r.value as SourceHealthResult).status === "crit").length;
    const failed = results.filter((r) => r.status === "rejected").length;
    logger.info(
      "SourceHealthCheck",
      `Ran ${results.length} sjekker — ok:${ok} warn:${warn} crit:${crit} feil:${failed}`,
    );
  } catch (err) {
    logger.error("SourceHealthCheck", "Run failed", { error: String(err) });
  }
}

/**
 * Synkron sjekk for en spesifikk kilde — brukt av "Test kobling nå"-knappen.
 * Hopper over throttling og returnerer resultatet til caller. Hvis sourceId
 * ikke finnes blant aktive kilder, behandles den fortsatt som en site uten URL
 * (gir warn-status) for å gi brukeren tilbakemelding.
 */
export async function runSourceHealthCheckForId(sourceId: string): Promise<SourceHealthResult> {
  const targets = await listActiveTargets();
  const target = targets.find((t) => t.sourceId === sourceId);
  if (target) return runForTarget(target);
  // Ukjent sourceId — registrer en advarsel slik at brukeren ser at det ble
  // kjørt en sjekk, men at vi ikke kjenner kilden.
  const fallback: SourceTarget = {
    sourceId,
    sourceName: sourceId,
    kind: "site",
  };
  return runForTarget(fallback);
}

/**
 * Helsesammendrag — siste sjekk-rad per source_id, med antall consecutive
 * crit-rader i samme sekvens og siste sjekk-tid. Brukes av Koblinger-hub for
 * å rendre HealthDot ved hvert kilde-kort, og av sidebar-counts.
 */
export interface SourceHealthSummaryRow {
  sourceId: string;
  status: HealthStatus | "unknown";
  consecutiveErrors: number;
  lastRunAt: string | null;
  note: string | null;
  label: string | null;
}

export async function getSourceHealthSummary(): Promise<SourceHealthSummaryRow[]> {
  // Hent siste rad per source_id ved hjelp av DISTINCT ON.
  const rows = (await db.execute(sql`
    SELECT DISTINCT ON (source_id)
      source_id, status, last_run_at, note, label
    FROM source_health_checks
    ORDER BY source_id, last_run_at DESC
  `)).rows as Array<{
    source_id: string;
    status: string;
    last_run_at: string | Date | null;
    note: string | null;
    label: string | null;
  }>;

  if (rows.length === 0) return [];

  // For hver source_id, beregn antall ikke-ok-rader siden siste ok.
  // Bruker en IN-liste bygd via sql.join for å unngå array-literal-parsing-feil
  // i pg-driveren (ANY($1) feiler når Drizzle serialiserer text[]).
  const sourceIds = rows.map((r) => r.source_id);
  const idList = sql.join(
    sourceIds.map((id) => sql`${id}`),
    sql`, `,
  );
  const errorRuns = (await db.execute(sql`
    SELECT source_id, COUNT(*)::int AS errs FROM (
      SELECT
        source_id,
        status,
        last_run_at,
        SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END)
          OVER (PARTITION BY source_id ORDER BY last_run_at DESC) AS ok_seen
      FROM source_health_checks
      WHERE source_id IN (${idList})
    ) t
    WHERE ok_seen = 0 AND status <> 'ok'
    GROUP BY source_id
  `)).rows as Array<{ source_id: string; errs: number }>;
  const errMap = new Map<string, number>(errorRuns.map((e) => [e.source_id, Number(e.errs)]));

  return rows.map((r) => {
    const status: SourceHealthSummaryRow["status"] =
      r.status === "ok" || r.status === "warn" || r.status === "crit" ? r.status : "unknown";
    const lastRunAt = r.last_run_at
      ? r.last_run_at instanceof Date
        ? r.last_run_at.toISOString()
        : new Date(r.last_run_at).toISOString()
      : null;
    return {
      sourceId: r.source_id,
      status,
      consecutiveErrors: errMap.get(r.source_id) ?? 0,
      lastRunAt,
      note: r.note,
      label: r.label,
    };
  });
}

export async function countSourceHealthCritical(): Promise<number> {
  const rows = (await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM (
      SELECT DISTINCT ON (source_id) source_id, status
      FROM source_health_checks
      ORDER BY source_id, last_run_at DESC
    ) t
    WHERE status = 'crit'
  `)).rows as Array<{ c: number }>;
  return Number(rows[0]?.c ?? 0);
}
