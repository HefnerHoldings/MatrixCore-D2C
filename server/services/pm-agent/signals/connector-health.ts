// Task #2967 — Connector-health-signal. Leser SourceHealthCheck-rader
// og lager driftstask når status=crit (eller warn over en terskel).

import { db } from "../../../db";
import { sql } from "drizzle-orm";
import { tasks } from "@shared/schema";
import { logger } from "../../../logger";

const TAG = "pm-agent/signals/connector-health";

export interface SignalRunResult { scanned: number; created: number; errors: number }

export async function runConnectorHealthSignal(): Promise<SignalRunResult> {
  const result: SignalRunResult = { scanned: 0, created: 0, errors: 0 };
  try {
    const rows = (
      await db.execute(sql`
        SELECT id, tenant_id, source_id, source_name, status, message, last_run_at
        FROM source_health_checks
        WHERE status IN ('crit','warn')
          AND last_run_at > NOW() - INTERVAL '24 hours'
        ORDER BY last_run_at DESC
        LIMIT 100
      `)
    ).rows as Array<{
      id: string;
      tenant_id: string;
      source_id: string;
      source_name: string | null;
      status: string;
      message: string | null;
      last_run_at: string;
    }>;
    result.scanned = rows.length;
    for (const row of rows) {
      try {
        const existing = (
          await db.execute(sql`
            SELECT id FROM tasks
            WHERE tenant_id = ${row.tenant_id}
              AND source_kind = 'connector_health'
              AND source_ref = ${row.source_id}
              AND status NOT IN ('done','archived','cancelled')
            LIMIT 1
          `)
        ).rows;
        if (existing.length) continue;
        const isCrit = row.status === "crit";
        await db.insert(tasks).values({
          tenantId: row.tenant_id,
          ownerUserId: "system:pm-agent",
          title: `Connector ${row.status.toUpperCase()}: ${row.source_name ?? row.source_id}`,
          description: row.message ?? `Health-status er ${row.status} siden ${row.last_run_at}.`,
          status: "todo",
          kind: "ops",
          sourceKind: "connector_health",
          sourceRef: row.source_id,
          sourceMeta: { status: row.status, lastRunAt: row.last_run_at, healthId: row.id },
          priorityUrgent: isCrit,
          priorityImportant: true,
          labels: ["drift", "connector"],
        });
        result.created++;
      } catch (e) {
        result.errors++;
        logger.warn(TAG, `Klarte ikke ingeste source ${row.source_id}: ${String(e)}`);
      }
    }
  } catch (e) {
    logger.info(TAG, `Skipper connector-health-signal: ${String(e).slice(0, 200)}`);
  }
  return result;
}
