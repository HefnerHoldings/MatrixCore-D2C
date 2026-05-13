// Task #2006 (RR-4) — Auto-utløp av returer.
//
// To regler kjøres hver time fra `runHourlyTasks`:
//
//  A) `approved` (eller `in_transit` uten `received_at`) eldre enn
//     `policy.approvedExpiryDays` → flippes til `expired` og kunden
//     varsles med `withdrawal_expired`-mal. Kunden har da 21 dager (default)
//     på seg fra approve til pakken må være på vei.
//
//  B) `in_transit` eldre enn `policy.inTransitStaleDays` (default 30) som
//     IKKE har ankommet lager → opprett en admin-alert (audit_log + warn-log)
//     slik at kundeservice kan ta tak (transportør-sak / sporings-feil).
//     Vi flipper IKKE statusen automatisk — det krever manuell vurdering.
//
// Hele jobben er idempotent: vi rate-limit'er på `automation_runs` med
// kind=`return_auto_expiry` så samme time-vindu kan kjøres flere ganger
// uten dobbel-effekter.

import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "../db";
import { withdrawalRequests, orders, automationRuns, auditLogs } from "@shared/schema";
import { logger } from "../logger";
import { getReturnPolicy } from "../services/return-policy";
import { sendOrderEmail } from "../services/email/dispatcher";
import { buildReturnStatusUrl } from "../services/return-status-token";

const TAG = "ReturnExpiry";

function fmt(date: Date | null): string {
  if (!date) return "for en stund siden";
  return date.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
}

export async function processReturnAutoExpiry(): Promise<{
  expired: number;
  inTransitAlerts: number;
}> {
  // Idempotens-guard: maks én kjøring per time. Bruker `referenceId`
  // (det eneste «nøkkel»-feltet på automation_runs) som tidsstempel-bøtte
  // ned til timeoppløsning — `(kind, referenceId)` har en egen index.
  const lockKey = `return_auto_expiry:${new Date().toISOString().slice(0, 13)}`;
  let lockId: string | null = null;
  try {
    const existing = await db.select({ id: automationRuns.id })
      .from(automationRuns)
      .where(and(
        eq(automationRuns.kind, "return_auto_expiry"),
        eq(automationRuns.referenceId, lockKey),
      ))
      .limit(1);
    if (existing.length > 0) {
      return { expired: 0, inTransitAlerts: 0 };
    }
    const [inserted] = await db.insert(automationRuns).values({
      kind: "return_auto_expiry",
      referenceId: lockKey,
      status: "running",
    }).returning({ id: automationRuns.id });
    lockId = inserted?.id ?? null;
  } catch (err) {
    logger.warn(TAG, "kunne ikke ta lock — fortsetter best-effort", { error: String(err) });
  }

  const policy = await getReturnPolicy();
  const now = new Date();
  const approvedCutoff = new Date(now.getTime() - policy.approvedExpiryDays * 24 * 60 * 60 * 1000);
  const inTransitCutoff = new Date(now.getTime() - policy.inTransitStaleDays * 24 * 60 * 60 * 1000);

  let expired = 0;
  let inTransitAlerts = 0;

  // ---------- (A) Auto-expire `approved` som ALDRI ble sendt ----------
  // Spec: bare `approved` flippes til `expired`. `in_transit` betyr at
  // pakka faktisk er underveis — den skal ALDRI auto-kanselleres,
  // den havner i sti (B) som admin-alert i stedet.
  //
  // Vi bruker en IMMUTABLE approval-timestamp — ikke `updatedAt` som
  // muteres av admin-notater og status-overganger. Konkret: COALESCE
  // av `autoDecisionAt` (auto-approve) og den eldste `withdrawal.approved`/
  // `return.auto_approved`-raden i `audit_logs` (manuell approve).
  // Fall-back til `requestedAt` er kun en backstop hvis ingen av de
  // immutable kildene finnes (legacy-rader fra før RR-4).
  try {
    const candidatesResult = await db.execute(sql`
      WITH approval_ts AS (
        SELECT al.entity_id AS withdrawal_id, MIN(al.created_at) AS approved_at
          FROM audit_logs al
         WHERE al.entity_type = 'withdrawal_request'
           AND al.action IN ('withdrawal.approved', 'return.auto_approved')
         GROUP BY al.entity_id
      )
      SELECT w.id, w.order_id AS "orderId", w.status,
             w.auto_decision_at AS "autoDecisionAt", w.requested_at AS "requestedAt",
             COALESCE(w.auto_decision_at, ats.approved_at, w.requested_at) AS "approvalAt"
        FROM withdrawal_requests w
   LEFT JOIN approval_ts ats ON ats.withdrawal_id = w.id
       WHERE w.status = 'approved'
         AND COALESCE(w.auto_decision_at, ats.approved_at, w.requested_at) < ${approvedCutoff.toISOString()}
       LIMIT 500
    `);
    const candidates = (Array.isArray(candidatesResult)
      ? candidatesResult
      : (candidatesResult as { rows?: unknown[] })?.rows ?? []) as Array<{
      id: string; orderId: string; status: string;
      autoDecisionAt: Date | null; requestedAt: Date | null; approvalAt: Date;
    }>;

    for (const c of candidates) {
      try {
        await db.update(withdrawalRequests)
          .set({ status: "expired", updatedAt: now })
          .where(eq(withdrawalRequests.id, c.id));
        try {
          await sendOrderEmail({
            kind: "withdrawal_expired",
            orderId: c.orderId,
            variables: {
              approvedAt: fmt(c.autoDecisionAt ?? c.requestedAt),
              statusUrl: buildReturnStatusUrl(c.id),
            },
          });
        } catch (err) {
          logger.warn(TAG, "expired-email feilet", { withdrawalId: c.id, error: String(err) });
        }
        try {
          await db.execute(sql`
            INSERT INTO audit_logs (action, entity_type, entity_id, admin_user, details)
            VALUES ('return.auto_expired', 'withdrawal_request', ${c.id}, NULL,
              ${JSON.stringify({ previousStatus: c.status, daysAfterApprove: policy.approvedExpiryDays })}::jsonb)
          `);
        } catch { /* ignore */ }
        expired += 1;
      } catch (err) {
        logger.warn(TAG, "expire-rad feilet", { withdrawalId: c.id, error: String(err) });
      }
    }
  } catch (err) {
    logger.error(TAG, "expired-spørring feilet", { error: String(err) });
  }

  // ---------- (B) Stale `in_transit` → admin-alert ----------
  try {
    const stale = await db.select({
      id: withdrawalRequests.id,
      orderId: withdrawalRequests.orderId,
      updatedAt: withdrawalRequests.updatedAt,
    })
      .from(withdrawalRequests)
      .where(and(
        eq(withdrawalRequests.status, "in_transit"),
        lt(withdrawalRequests.updatedAt, inTransitCutoff),
      ))
      .limit(500);

    for (const s of stale) {
      try {
        // Idempotens: vi har allerede et time-vindu-lock på hele jobben,
        // men i tillegg skipper vi alert hvis det ALLEREDE ligger en
        // alert for denne withdrawal-id-en innen samme stale-vindu — så
        // admin ikke får 24 dupliserte alerts for samme sak hvis jobben
        // kjører hver time i et døgn.
        const existingAlertResult = await db.execute(sql`
          SELECT id FROM audit_logs
           WHERE action = 'return.stale_in_transit_alert'
             AND entity_type = 'withdrawal_request'
             AND entity_id = ${s.id}
             AND created_at > ${inTransitCutoff.toISOString()}
           LIMIT 1
        `);
        const existingAlertRows = (Array.isArray(existingAlertResult)
          ? existingAlertResult
          : (existingAlertResult as { rows?: unknown[] })?.rows ?? []) as Array<{ id: string }>;
        if (existingAlertRows.length > 0) continue;
        // Bruk audit_logs som "alert"-skinne — Returbehandling-skjermen
        // i admin (RR-5) leser disse for å vise rødt flagg.
        await db.execute(sql`
          INSERT INTO audit_logs (action, entity_type, entity_id, admin_user, details)
          VALUES ('return.stale_in_transit_alert', 'withdrawal_request', ${s.id}, NULL,
            ${JSON.stringify({
              orderId: s.orderId,
              daysSinceUpdate: policy.inTransitStaleDays,
              detectedAt: now.toISOString(),
            })}::jsonb)
        `);
        logger.warn(TAG, `STALE in_transit > ${policy.inTransitStaleDays}d`, {
          withdrawalId: s.id,
          orderId: s.orderId,
          updatedAt: s.updatedAt,
        });
        inTransitAlerts += 1;
      } catch (err) {
        logger.warn(TAG, "stale-alert insert feilet", { withdrawalId: s.id, error: String(err) });
      }
    }
  } catch (err) {
    logger.error(TAG, "stale-spørring feilet", { error: String(err) });
  }

  // Avslutt lock-raden.
  if (lockId) {
    try {
      await db.update(automationRuns)
        .set({
          status: "completed",
          finishedAt: new Date(),
          details: { expired, inTransitAlerts } as Record<string, unknown>,
        })
        .where(eq(automationRuns.id, lockId));
    } catch { /* ignore */ }
  }

  if (expired > 0 || inTransitAlerts > 0) {
    logger.info(TAG, `tick: ${expired} expired, ${inTransitAlerts} stale-alerts`);
  }
  return { expired, inTransitAlerts };
}
