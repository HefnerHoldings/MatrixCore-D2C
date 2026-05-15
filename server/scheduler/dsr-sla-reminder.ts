// Task #2488 — DSR SLA-overvåkning.
//
// Kjøres i hourly-bøtten. Sender mottak-bekreftelse for DSR-er som ikke
// har fått ack innen 72 t (GDPR art. 12) og varsler admin om saker som
// nærmer seg 30-dagers SLA-deadline. Idempotent — markerer ackedAt så
// neste tikk ikke re-sender.

import { db } from "../db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { dsarRequests } from "@shared/schema";
import { sendDsrAck } from "../services/gdpr/email";
import { logAuditSystem } from "../audit";
import { logger } from "../logger";

const TAG = "DsrSlaReminder";

export async function processDsrSlaReminders(): Promise<{ acked: number; nearDeadline: number }> {
  let acked = 0;
  let nearDeadline = 0;

  // 1) Mangler ack > 72 t etter request → send bekreftelse nå.
  const ackCutoff = new Date(Date.now() - 72 * 3600_000);
  const unacked = await db.select().from(dsarRequests).where(and(
    sql`${dsarRequests.ackedAt} IS NULL`,
    sql`${dsarRequests.requestedAt} < ${ackCutoff}`,
    inArray(dsarRequests.status, ["pending", "in_progress"]),
  )).limit(50);

  for (const dsr of unacked) {
    const ok = await sendDsrAck(dsr);
    if (ok) {
      await db.update(dsarRequests).set({ ackedAt: new Date(), updatedAt: new Date() }).where(eq(dsarRequests.id, dsr.id));
      await logAuditSystem({
        actor: "system:dsr-sla-reminder",
        action: "dsr.ack.late",
        entityType: "dsar_request",
        entityId: dsr.id,
        details: { tenantId: dsr.tenantId, hoursLate: 72 },
      });
      acked++;
    }
  }

  // 2) Nærmer seg 30-dagers deadline (< 5 dager igjen) — admin-audit.
  const soon = new Date(Date.now() + 5 * 86400_000);
  const near = await db.select().from(dsarRequests).where(and(
    sql`${dsarRequests.slaDeadline} < ${soon}`,
    inArray(dsarRequests.status, ["pending", "in_progress"]),
  )).limit(50);
  for (const dsr of near) {
    await logAuditSystem({
      actor: "system:dsr-sla-reminder",
      action: "dsr.sla.near_deadline",
      entityType: "dsar_request",
      entityId: dsr.id,
      details: { tenantId: dsr.tenantId, slaDeadline: dsr.slaDeadline, kind: dsr.kind },
    });
    nearDeadline++;
  }

  if (acked > 0 || nearDeadline > 0) {
    logger.info(TAG, "DSR SLA tick", { acked, nearDeadline });
  }
  return { acked, nearDeadline };
}
