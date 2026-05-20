// Task #2967 — Fraud-alert-signal. Plukker fraud_profiles med høy
// risk_score og lager fraud-investigate-task.

import { db } from "../../../db";
import { sql } from "drizzle-orm";
import { tasks } from "@shared/schema";
import { logger } from "../../../logger";

const TAG = "pm-agent/signals/fraud-alerts";

export interface SignalRunResult { scanned: number; created: number; errors: number }

export async function runFraudAlertSignal(): Promise<SignalRunResult> {
  const result: SignalRunResult = { scanned: 0, created: 0, errors: 0 };
  try {
    const rows = (
      await db.execute(sql`
        SELECT id, tenant_id, email, phone, risk_score, updated_at
        FROM fraud_profiles
        WHERE risk_score >= 70
          AND updated_at > NOW() - INTERVAL '24 hours'
        ORDER BY risk_score DESC
        LIMIT 50
      `)
    ).rows as Array<{ id: string; tenant_id: string; email: string | null; phone: string | null; risk_score: number; updated_at: string }>;
    result.scanned = rows.length;
    for (const row of rows) {
      try {
        const exists = (
          await db.execute(sql`
            SELECT id FROM tasks
            WHERE tenant_id = ${row.tenant_id}
              AND source_kind = 'fraud_alert'
              AND source_ref = ${row.id}
            LIMIT 1
          `)
        ).rows;
        if (exists.length) continue;
        await db.insert(tasks).values({
          tenantId: row.tenant_id,
          ownerUserId: "system:pm-agent",
          title: `Svindel-alert (score ${row.risk_score}): ${row.email ?? row.phone ?? "ukjent"}`,
          description: `Fraud-profil oppdatert ${row.updated_at}. Verifiser ordre + blokk om nødvendig.`,
          status: "todo",
          kind: "fraud",
          sourceKind: "fraud_alert",
          sourceRef: row.id,
          sourceMeta: { riskScore: row.risk_score, email: row.email, phone: row.phone },
          priorityUrgent: true,
          priorityImportant: true,
          labels: ["fraud"],
        });
        result.created++;
      } catch (e) {
        result.errors++;
        logger.warn(TAG, `Fraud-ingest feilet ${row.id}: ${String(e)}`);
      }
    }
  } catch (e) {
    logger.info(TAG, `Skipper fraud-signal: ${String(e).slice(0, 200)}`);
  }
  return result;
}
