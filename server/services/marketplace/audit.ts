// Task #2873 — Marketplace payout audit-log.
// Liten wrapper rundt `marketplace_payout_audit_log`. Brukes både av
// vendor-payouts (Modul M) og app-marketplace-payouts (Modul N) via
// `subjectKind`-diskriminator. Feilende writes svelges (best-effort) —
// audit-skriving skal aldri blokkere payout-flyt.

import { and, desc, eq } from "drizzle-orm";
import { db } from "../../db";
import {
  marketplacePayoutAuditLog,
  type MarketplacePayoutAudit,
  type PayoutAuditAction,
  type PayoutAuditSubjectKind,
} from "@shared/schema";
import { logger } from "../../logger";

export interface PayoutAuditEntry {
  tenantId: string;
  subjectKind: PayoutAuditSubjectKind;
  subjectId: string;
  payoutId?: string | null;
  action: PayoutAuditAction;
  actorId?: string | null;
  amountOre?: number | null;
  currency?: string | null;
  reason?: string | null;
  details?: Record<string, unknown> | null;
}

export async function recordPayoutAudit(entry: PayoutAuditEntry): Promise<void> {
  try {
    await db.insert(marketplacePayoutAuditLog).values({
      tenantId: entry.tenantId,
      subjectKind: entry.subjectKind,
      subjectId: entry.subjectId,
      payoutId: entry.payoutId ?? null,
      action: entry.action,
      actorId: entry.actorId ?? null,
      amountOre: entry.amountOre ?? null,
      currency: entry.currency ?? null,
      reason: entry.reason ?? null,
      details: entry.details ?? null,
    });
  } catch (err) {
    logger.warn("marketplace/audit", `audit write failed: ${(err as Error).message}`);
  }
}

export async function listPayoutAudit(
  tenantId: string,
  filter?: { subjectKind?: PayoutAuditSubjectKind; subjectId?: string; payoutId?: string },
  limit = 200,
): Promise<MarketplacePayoutAudit[]> {
  const conds = [eq(marketplacePayoutAuditLog.tenantId, tenantId)];
  if (filter?.subjectKind) conds.push(eq(marketplacePayoutAuditLog.subjectKind, filter.subjectKind));
  if (filter?.subjectId) conds.push(eq(marketplacePayoutAuditLog.subjectId, filter.subjectId));
  if (filter?.payoutId) conds.push(eq(marketplacePayoutAuditLog.payoutId, filter.payoutId));
  return db.select().from(marketplacePayoutAuditLog)
    .where(and(...conds))
    .orderBy(desc(marketplacePayoutAuditLog.createdAt))
    .limit(Math.min(1000, Math.max(1, limit)));
}
