// Task #2441 (Kategori D) — Audit-logger for RFQ + quote-flow.
//
// Skriver én rad per hendelse til `rfq_audit` (egen tabell) OG en
// duplikat-rad til den globale `audit_logs` så standard admin-aktivitets-
// visning også fanger opp B2B-handlinger.

import { db } from "../../db";
import { rfqAudit, auditLogs, type RfqAuditAction } from "@shared/schema";
import { logger } from "../../logger";

export interface RfqAuditInput {
  tenantId: string;
  rfqId?: string | null;
  quoteId?: string | null;
  approvalId?: string | null;
  action: RfqAuditAction;
  actorUserId?: string | null;
  actorCustomerId?: string | null;
  details?: Record<string, unknown>;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function writeRfqAudit(input: RfqAuditInput, tx?: Tx): Promise<void> {
  const exec = tx ?? db;
  try {
    await exec.insert(rfqAudit).values({
      tenantId: input.tenantId,
      rfqId: input.rfqId ?? null,
      quoteId: input.quoteId ?? null,
      approvalId: input.approvalId ?? null,
      action: input.action,
      actorUserId: input.actorUserId ?? null,
      actorCustomerId: input.actorCustomerId ?? null,
      details: (input.details ?? {}) as Record<string, unknown>,
    });
    // Skriv til global audit_logs også (best-effort).
    const entityType = input.quoteId ? "b2b_quote" : input.rfqId ? "rfq_request" : "purchase_approval";
    const entityId = input.quoteId ?? input.rfqId ?? input.approvalId ?? null;
    await exec.insert(auditLogs).values({
      adminUser: input.actorUserId ?? input.actorCustomerId ?? "system",
      action: input.action,
      entityType,
      entityId,
      details: { tenantId: input.tenantId, ...input.details },
    });
  } catch (err) {
    // Audit må aldri felle hovedflyten.
    logger.warn("RfqAudit", "Klarte ikke skrive audit-rad", {
      error: err instanceof Error ? err.message : String(err),
      action: input.action,
    });
  }
}
