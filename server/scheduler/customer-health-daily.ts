// Task #1983 — Daglig scheduler-jobb som beregner health_score,
// predicted_next_order_at og predicted_clv_12m_ore for alle kunder, samt
// denormaliserer siste NPS-svar og persisterer en dagsnapshot per kunde i
// `customer_health_history`. Idempotent pr. UTC-dag via UNIQUE
// (customer_id, snapshot_date) — re-kjøring oppdaterer eksisterende rad.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import {
  computeHealthForCustomer,
  loadHealthWeights,
  persistHealthSnapshot,
} from "../services/customer-health-service";

const RUN_KIND = "customer_health_daily";

export async function processCustomerHealthDaily(now: Date = new Date()): Promise<{
  processed: number;
  failed: number;
  skipped: boolean;
}> {
  const dayKey = now.toISOString().split("T")[0];
  // Idempotens pr. UTC-dag — `reference_id` brukes som dagsnøkkel siden
  // jobben er global (ikke pr. front/flow). Sjekker etter en completed
  // run i dag før vi kjører igjen.
  try {
    const existing = (await db.execute(sql`
      SELECT id FROM automation_runs
      WHERE kind = ${RUN_KIND}
        AND reference_id = ${dayKey}
        AND status = 'completed'
      LIMIT 1
    `)).rows;
    if (existing.length > 0) {
      logger.info("CustomerHealthDaily", `Allerede kjørt for ${dayKey} — hopper over`);
      return { processed: 0, failed: 0, skipped: true };
    }
  } catch {
    // automation_runs kan mangle i en frisk DB; fortsett uten guard.
  }

  const weights = await loadHealthWeights();
  let processed = 0;
  let failed = 0;
  const batchSize = 500;
  let offset = 0;

  while (true) {
    const idRows = (await db.execute(sql`
      SELECT id FROM customers
      ORDER BY created_at ASC
      LIMIT ${batchSize} OFFSET ${offset}
    `)).rows as Array<{ id: string }>;
    if (idRows.length === 0) break;
    for (const { id } of idRows) {
      try {
        const snap = await computeHealthForCustomer(id, weights);
        if (!snap) continue;
        await persistHealthSnapshot(snap, now);
        processed += 1;
      } catch (err) {
        failed += 1;
        logger.warn("CustomerHealthDaily", "Kunde feilet", {
          customerId: id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    offset += idRows.length;
    if (idRows.length < batchSize) break;
  }

  try {
    await db.execute(sql`
      INSERT INTO automation_runs (kind, reference_id, status, details, finished_at)
      VALUES (${RUN_KIND}, ${dayKey}, 'completed',
              ${JSON.stringify({ processed, failed, weights })}::jsonb,
              NOW())
    `);
  } catch {
    // automation_runs ikke kritisk — log only.
  }

  logger.info(
    "CustomerHealthDaily",
    `Ferdig ${dayKey}: ${processed} oppdatert, ${failed} feilet`,
  );
  return { processed, failed, skipped: false };
}
