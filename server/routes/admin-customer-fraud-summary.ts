// Task #2007 (RR-5) — Retur-fraud-sammendrag for én kunde. Brukes av
// Kunde360-drawer-en til å vise et badge "N retur siste 90 d" + en
// liste over flagg fra `return_fraud_signals`-tabellen (hvis fylt).

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { sql, eq, and, gte } from "drizzle-orm";
import { withdrawalRequests } from "@shared/schema";
import { requireAdmin } from "../auth";

interface ReturnFraudSignalRow {
  signal_kind?: string | null;
  signalKind?: string | null;
  severity?: string | null;
  created_at?: string | Date | null;
  createdAt?: string | Date | null;
  details?: unknown;
}

interface ReturnFraudSummaryResponse {
  customerId: string;
  windowDays: number;
  totalReturns: number;
  refundedReturns: number;
  rejectedReturns: number;
  flagged: boolean;
  signals: Array<{
    kind: string | null;
    severity: string | null;
    at: string | null;
    details: unknown;
  }>;
}

export function registerAdminCustomerFraudSummaryRoutes(app: Express): void {
  app.get(
    "/api/admin/customers/:id/return-fraud-summary",
    requireAdmin,
    async (req: Request, res: Response) => {
      const id = req.params.id;
      const since = new Date(Date.now() - 90 * 24 * 3600 * 1000);
      const rows = await db
        .select()
        .from(withdrawalRequests)
        .where(
          and(eq(withdrawalRequests.customerId, id), gte(withdrawalRequests.requestedAt, since)),
        );

      let signals: ReturnFraudSignalRow[] = [];
      try {
        const r = await db.execute(sql`
          SELECT signal_kind, severity, created_at, details
          FROM return_fraud_signals
          WHERE customer_id = ${id}
            AND created_at >= NOW() - INTERVAL '90 days'
          ORDER BY created_at DESC
          LIMIT 50
        `);
        const rowsField = (r as { rows?: unknown }).rows;
        const candidates: unknown = Array.isArray(rowsField) ? rowsField : Array.isArray(r) ? r : [];
        signals = candidates as ReturnFraudSignalRow[];
      } catch {
        signals = [];
      }

      const refunded = rows.filter((r) => r.status === "refunded").length;
      const flaggedCount = signals.filter((s) => s.severity === "high").length;
      const payload: ReturnFraudSummaryResponse = {
        customerId: id,
        windowDays: 90,
        totalReturns: rows.length,
        refundedReturns: refunded,
        rejectedReturns: rows.filter((r) => r.status === "rejected").length,
        flagged: flaggedCount > 0 || rows.length >= 3,
        signals: signals.map((s) => {
          const at = s.created_at ?? s.createdAt ?? null;
          return {
            kind: s.signal_kind ?? s.signalKind ?? null,
            severity: s.severity ?? null,
            at: at instanceof Date ? at.toISOString() : at,
            details: s.details,
          };
        }),
      };
      return res.json(payload);
    },
  );
}
