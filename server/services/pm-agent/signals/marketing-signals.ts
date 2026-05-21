// Task #2967 — Marketing-signal-adapter. To kilder:
//   1) Autopilot-review-køen (signals som krever menneskelig vurdering)
//   2) Trending produkter — produkter med høyere salgs-vekst enn N% siste 7d
// Begge blir inbox-tasks så marketing-teamet får ferdig-prioriterte
// handlinger.

import { db } from "../../../db";
import { sql } from "drizzle-orm";
import { tasks } from "@shared/schema";
import { logger } from "../../../logger";

const TAG = "pm-agent/signals/marketing-signals";

export interface SignalRunResult { scanned: number; created: number; errors: number }

export async function runMarketingSignal(): Promise<SignalRunResult> {
  const result: SignalRunResult = { scanned: 0, created: 0, errors: 0 };

  // 1) Autopilot-review-køen.
  try {
    const rows = (
      await db.execute(sql`
        SELECT id, tenant_id, signal_type, payload, created_at
        FROM autopilot_signal_queue
        WHERE status = 'review'
          AND created_at > NOW() - INTERVAL '7 days'
        LIMIT 100
      `)
    ).rows as Array<{ id: string; tenant_id: string; signal_type: string; payload: Record<string, unknown>; created_at: string }>;
    result.scanned += rows.length;
    for (const row of rows) {
      try {
        const exists = (
          await db.execute(sql`
            SELECT id FROM tasks
            WHERE tenant_id = ${row.tenant_id}
              AND source_kind = 'autopilot_review'
              AND source_ref = ${row.id}
            LIMIT 1
          `)
        ).rows;
        if (exists.length) continue;
        await db.insert(tasks).values({
          tenantId: row.tenant_id,
          ownerUserId: "system:pm-agent",
          title: `Autopilot vil ha review: ${row.signal_type}`,
          description: `Signal-payload: ${JSON.stringify(row.payload).slice(0, 1000)}`,
          status: "todo",
          kind: "marketing",
          sourceKind: "autopilot_review",
          sourceRef: row.id,
          sourceMeta: { signalType: row.signal_type, payload: row.payload },
          priorityImportant: true,
          labels: ["marked", "autopilot"],
        });
        result.created++;
      } catch (e) {
        result.errors++;
        logger.warn(TAG, `Autopilot-ingest feilet ${row.id}: ${String(e)}`);
      }
    }
  } catch (e) {
    logger.info(TAG, `Skipper autopilot-review-kø: ${String(e).slice(0, 200)}`);
  }

  // 2) Trending produkter — siste 7 dager vs forrige 7 dager.
  try {
    const rows = (
      await db.execute(sql`
        SELECT p.id AS product_id, p.tenant_id, p.name AS product_name,
               COUNT(oi.id) FILTER (WHERE o.created_at > NOW() - INTERVAL '7 days')::int AS recent_qty,
               COUNT(oi.id) FILTER (WHERE o.created_at > NOW() - INTERVAL '14 days'
                                    AND o.created_at <= NOW() - INTERVAL '7 days')::int AS prev_qty
        FROM products p
        JOIN order_items oi ON oi.product_id = p.id
        JOIN orders o ON o.id = oi.order_id
        WHERE o.created_at > NOW() - INTERVAL '14 days'
        GROUP BY p.id, p.tenant_id, p.name
        HAVING COUNT(oi.id) FILTER (WHERE o.created_at > NOW() - INTERVAL '7 days') >
               COALESCE(COUNT(oi.id) FILTER (WHERE o.created_at > NOW() - INTERVAL '14 days'
                                              AND o.created_at <= NOW() - INTERVAL '7 days'), 0) * 1.5 + 5
        LIMIT 20
      `)
    ).rows as Array<{ product_id: string; tenant_id: string; product_name: string; recent_qty: number; prev_qty: number }>;
    result.scanned += rows.length;
    for (const row of rows) {
      try {
        const exists = (
          await db.execute(sql`
            SELECT id FROM tasks
            WHERE tenant_id = ${row.tenant_id}
              AND source_kind = 'trending_product'
              AND source_ref = ${row.product_id}
              AND created_at > NOW() - INTERVAL '7 days'
            LIMIT 1
          `)
        ).rows;
        if (exists.length) continue;
        await db.insert(tasks).values({
          tenantId: row.tenant_id,
          ownerUserId: "system:pm-agent",
          title: `Trending: ${row.product_name} (+${row.recent_qty - row.prev_qty} stk)`,
          description: `Solgt ${row.recent_qty} siste 7d mot ${row.prev_qty} forrige 7d. Vurder ekstra annonse / lager-buffer.`,
          status: "todo",
          kind: "marketing",
          sourceKind: "trending_product",
          sourceRef: row.product_id,
          sourceMeta: { recentQty: row.recent_qty, prevQty: row.prev_qty },
          priorityImportant: true,
          labels: ["marked", "trending"],
        });
        result.created++;
      } catch (e) {
        result.errors++;
        logger.warn(TAG, `Trending-ingest feilet ${row.product_id}: ${String(e)}`);
      }
    }
  } catch (e) {
    logger.info(TAG, `Skipper trending-produkter: ${String(e).slice(0, 200)}`);
  }

  return result;
}
