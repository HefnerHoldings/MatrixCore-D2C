// Task #2007 (RR-5) — Returrate-rapport. Aggregerer return-saker per
// SKU/produkt/kanal og beregner returrate (returnerte enheter / solgte
// enheter) i et gitt tidsvindu. Brukes av Returrate-siden i admin.

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { requireAdmin } from "../auth";

export function registerAdminReturnRateReportRoutes(app: Express): void {
  app.get(
    "/api/admin/reports/return-rate",
    requireAdmin,
    async (req: Request, res: Response) => {
      const days = Math.min(Math.max(parseInt((req.query.days as string) ?? "90", 10), 1), 365);
      const groupBy = ((req.query.groupBy as string) ?? "request_type").toString();

      const rows = await db.execute(sql`
        WITH window_returns AS (
          SELECT w.*, o.order_value, o.front_id AS o_front_id
          FROM withdrawal_requests w
          LEFT JOIN orders o ON o.id = w.order_id
          WHERE w.requested_at >= NOW() - (${days}::int * INTERVAL '1 day')
        )
        SELECT
          COALESCE(NULLIF(${sql.raw(
            groupBy === "front" ? "o_front_id" :
            groupBy === "reason" ? "customer_reason_code" :
            "request_type",
          )}::text, ''), 'ukjent') AS bucket,
          COUNT(*)::int AS total_cases,
          COUNT(*) FILTER (WHERE status = 'refunded')::int AS refunded_cases,
          COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected_cases,
          COALESCE(SUM(refund_amount), 0)::bigint AS refunded_amount_ore,
          COALESCE(SUM(proposed_refund_amount), 0)::bigint AS proposed_amount_ore
        FROM window_returns
        GROUP BY bucket
        ORDER BY total_cases DESC
        LIMIT 200
      `);

      const totals = await db.execute(sql`
        SELECT
          (SELECT COUNT(*) FROM withdrawal_requests
            WHERE requested_at >= NOW() - (${days}::int * INTERVAL '1 day'))::int AS total_returns,
          (SELECT COUNT(*) FROM orders
            WHERE created_at >= NOW() - (${days}::int * INTERVAL '1 day')
              AND status NOT IN ('cancelled','failed'))::int AS total_orders
      `);

      const t = (totals.rows?.[0] ?? totals[0] ?? {}) as any;
      const buckets = (rows.rows ?? rows ?? []) as any[];
      const ordersCount = Number(t.total_orders ?? 0);
      const returnsCount = Number(t.total_returns ?? 0);
      return res.json({
        days,
        groupBy,
        totals: {
          totalOrders: ordersCount,
          totalReturns: returnsCount,
          returnRate: ordersCount > 0 ? returnsCount / ordersCount : 0,
        },
        buckets: buckets.map((b) => ({
          bucket: b.bucket,
          totalCases: Number(b.total_cases ?? 0),
          refundedCases: Number(b.refunded_cases ?? 0),
          rejectedCases: Number(b.rejected_cases ?? 0),
          refundedAmountOre: Number(b.refunded_amount_ore ?? 0),
          proposedAmountOre: Number(b.proposed_amount_ore ?? 0),
        })),
      });
    },
  );
}
