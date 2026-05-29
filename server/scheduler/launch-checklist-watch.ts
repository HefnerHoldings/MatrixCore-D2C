// Task #3104 — Drift-varsel når et lansering-krav blir rødt.
//
// Kjøres som del av runHourlyTasks(). Kaller buildLaunchChecklist() og
// diff'er mot forrige snapshot (in-memory). Nye crit-rader dispatchres
// til drift-innboksen; rader som har gått grønn igjen får varselet
// auto-lukket (resolved_at settes i orb_notifications).
//
// Dedup-nøkkel: "launch-check:crit:<row-id>"
// Cooldown: 2 timer — tillater re-varsling ved langvarig crit uten å
// spamme ved hvert hourly-tikk.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { buildLaunchChecklist, type LaunchStatus } from "../services/launch-checklist";
import { dispatch } from "../services/notifications/dispatch";

const TAG = "Scheduler/LaunchChecklistWatch";
const DEDUP_PREFIX = "launch-check:crit:";
const COOLDOWN_HOURS = 2;

// In-memory snapshot: row-id → siste kjente status.
// Null = aldri kjørt (ingen forrige snapshot).
let lastSnapshot: Map<string, LaunchStatus> | null = null;

function dedupKey(rowId: string): string {
  return `${DEDUP_PREFIX}${rowId}`;
}

/** Lukker åpne drift-varsler for rader som ikke lenger er crit. */
async function autoResolveRow(rowId: string): Promise<void> {
  const key = dedupKey(rowId);
  try {
    await db.execute(sql`
      UPDATE orb_notifications
      SET    resolved_at = NOW()
      WHERE  dedup_key   = ${key}
        AND  resolved_at IS NULL
    `);
  } catch (err) {
    logger.warn(TAG, `Auto-resolve feilet for ${rowId}`, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function processLaunchChecklistWatch(): Promise<void> {
  let checklist;
  try {
    checklist = await buildLaunchChecklist();
  } catch (err) {
    logger.warn(TAG, "buildLaunchChecklist() feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  const current = new Map<string, LaunchStatus>(
    checklist.rows.map((r) => [r.id, r.status]),
  );

  const prev = lastSnapshot;

  // Finn rader som gikk til crit (var ikke crit, eller ingen snapshot ennå).
  const newlyCrit = checklist.rows.filter((r) => {
    if (r.status !== "crit") return false;
    if (prev === null) return true; // første kjøring — alert alle crit
    return prev.get(r.id) !== "crit";
  });

  // Finn rader som var crit men ikke lenger er det.
  const resolvedRows: string[] = [];
  if (prev !== null) {
    for (const [id, prevStatus] of prev) {
      if (prevStatus === "crit" && current.get(id) !== "crit") {
        resolvedRows.push(id);
      }
    }
  }

  // Auto-lukk varsler for rader som ikke lenger er crit.
  for (const rowId of resolvedRows) {
    await autoResolveRow(rowId);
    logger.info(TAG, `Auto-resolved drift-varsel for ${rowId}`);
  }

  // Dispatch nye crit-varsler.
  for (const row of newlyCrit) {
    try {
      const result = await dispatch({
        tenantId: null,
        category: "drift",
        kind: `launch-check:${row.id}`,
        severity: row.severity === "blocker" ? "critical" : "warning",
        title: `Lansering-krav rødt: ${row.label}`,
        body: `[${row.category}] ${row.detail}${row.hint ? ` Hint: ${row.hint}` : ""}`,
        dedupKey: dedupKey(row.id),
        cooldownHours: COOLDOWN_HOURS,
        sourceUrl: "/admin/launch-checklist",
        metadata: {
          checkId: row.id,
          checkCategory: row.category,
          checkSeverity: row.severity,
          ...(row.docLink ? { docLink: row.docLink } : {}),
        },
      });

      if (result.skippedDedup) {
        logger.info(TAG, `Dedup-skip for ${row.id} — varsel allerede aktivt`);
      } else if (result.inboxWritten) {
        logger.info(TAG, `Drift-varsel sendt for crit-rad: ${row.id}`);
      } else {
        logger.warn(TAG, `Dispatch for ${row.id} returnerte ingen inbox-skriving`, {
          errors: result.errors,
        });
      }
    } catch (err) {
      logger.warn(TAG, `Dispatch feilet for ${row.id}`, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Oppdater snapshot.
  lastSnapshot = current;

  if (newlyCrit.length > 0 || resolvedRows.length > 0) {
    logger.info(TAG, `Kjørt: ${newlyCrit.length} nye crit-varsler, ${resolvedRows.length} auto-resolved`);
  }
}
