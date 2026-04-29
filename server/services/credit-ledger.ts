// Task #225 — invoice-ledger-spørring (stubbet).
//
// CreditPolicyService trenger live tall fra reskontroen for å vurdere
// om vi tør å gi faktura. T2 fyller ut faktiske aggregater i `invoices`-
// tabellen; her gir vi en safe-by-default implementasjon som leser
// direkte fra `invoices`-tabellen (som finnes fra T1) og returnerer
// tall som dekker alle policy-feltene.
//
// Hvis tabellen er tom eller en kunde er ukjent, returnerer vi 0/false
// — vi ønsker ikke å feil-blokkere en god kunde fordi reskontroen ikke
// er ferdig migrert. Det er en bevisst trygg-fallback.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

export interface InvoiceSummary {
  outstandingAmount: number;
  outstandingCount: number;
  overdueCount: number;
  hasInkassoHistory: boolean;
}

const EMPTY: InvoiceSummary = {
  outstandingAmount: 0,
  outstandingCount: 0,
  overdueCount: 0,
  hasInkassoHistory: false,
};

/**
 * Aggregér faktura-status for en kunde. Bruker `invoices`-tabellen som
 * finnes fra T1. T2 vil utvide med inkasso-feltet — i mellomtiden
 * leser vi fra `notes` ILIKE '%inkasso%' som best-effort signal.
 */
export async function getInvoiceSummary(customerId: string | null | undefined): Promise<InvoiceSummary> {
  if (!customerId) return EMPTY;
  try {
    const result = await db.execute(sql`
      SELECT
        COALESCE(SUM(CASE WHEN status IN ('issued', 'overdue') THEN amount ELSE 0 END), 0)::int AS "outstandingAmount",
        COUNT(*) FILTER (WHERE status IN ('issued', 'overdue'))::int AS "outstandingCount",
        COUNT(*) FILTER (WHERE status = 'overdue')::int AS "overdueCount",
        BOOL_OR(notes ILIKE '%inkasso%') AS "hasInkassoHistory"
      FROM invoices
      WHERE customer_id = ${customerId}
    `);
    const row = result.rows[0] as unknown as InvoiceSummary | undefined;
    if (!row) return EMPTY;
    return {
      outstandingAmount: Number(row.outstandingAmount ?? 0),
      outstandingCount: Number(row.outstandingCount ?? 0),
      overdueCount: Number(row.overdueCount ?? 0),
      hasInkassoHistory: Boolean(row.hasInkassoHistory),
    };
  } catch (err) {
    logger.warn("CreditLedger", "getInvoiceSummary failed — returning EMPTY", {
      customerId,
      error: err instanceof Error ? err.message : String(err),
    });
    return EMPTY;
  }
}
