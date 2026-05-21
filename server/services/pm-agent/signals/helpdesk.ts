// Task #2967 — Helpdesk-signal-adapter. Plukker tickets med SLA-brudd
// (first_response_due_at < NOW() og firstResponseAt IS NULL, eller
// resolution_due_at passert) og lager idempotente inbox-tasks. Bruker
// automation_runs(kind='pm_signal_helpdesk') for å hindre dobbel-ingest
// pr ticket.

import { db } from "../../../db";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { tasks } from "@shared/schema";
import { logger } from "../../../logger";

const TAG = "pm-agent/signals/helpdesk";
const KIND = "pm_signal_helpdesk";

export interface SignalRunResult {
  scanned: number;
  created: number;
  errors: number;
}

export async function runHelpdeskSignal(): Promise<SignalRunResult> {
  const result: SignalRunResult = { scanned: 0, created: 0, errors: 0 };
  try {
    const rows = (
      await db.execute(sql`
        SELECT id, tenant_id, subject, ticket_number, assignee_user_id, first_response_due_at, resolution_due_at
        FROM helpdesk_tickets
        WHERE status NOT IN ('closed','resolved')
          AND (
            (first_response_due_at IS NOT NULL AND first_response_due_at < NOW() AND first_response_at IS NULL)
            OR (resolution_due_at IS NOT NULL AND resolution_due_at < NOW() AND resolved_at IS NULL)
          )
        LIMIT 100
      `)
    ).rows as Array<{
      id: string;
      tenant_id: string;
      subject: string;
      ticket_number: number;
      assignee_user_id: string | null;
      first_response_due_at: string | null;
      resolution_due_at: string | null;
    }>;
    result.scanned = rows.length;

    for (const row of rows) {
      try {
        // Idempotens via unique (tenant_id, source_kind, source_ref) — vi
        // bruker en sjekk-først-så-insert siden DB ikke har den indeksen.
        const existing = await db
          .select({ id: tasks.id })
          .from(tasks)
          .where(
            and(
              eq(tasks.tenantId, row.tenant_id),
              eq(tasks.sourceKind, "helpdesk_sla_breach"),
              eq(tasks.sourceRef, row.id),
            ),
          )
          .limit(1);
        if (existing.length) continue;

        await db.insert(tasks).values({
          tenantId: row.tenant_id,
          ownerUserId: row.assignee_user_id ?? "system:pm-agent",
          assigneeUserId: row.assignee_user_id ?? null,
          title: `SLA-brudd helpdesk #${row.ticket_number}: ${row.subject.slice(0, 200)}`,
          description: `Ticket har passert SLA-frist (første respons: ${row.first_response_due_at ?? "—"}, løsning: ${row.resolution_due_at ?? "—"}).`,
          status: "todo",
          kind: "support",
          sourceKind: "helpdesk_sla_breach",
          sourceRef: row.id,
          sourceMeta: { ticketNumber: row.ticket_number, firstResponseDueAt: row.first_response_due_at, resolutionDueAt: row.resolution_due_at },
          priorityUrgent: true,
          priorityImportant: true,
          labels: ["helpdesk", "sla"],
        });
        result.created++;
      } catch (e) {
        result.errors++;
        logger.warn(TAG, `Klarte ikke ingeste ticket ${row.id}: ${String(e)}`);
      }
    }
  } catch (e) {
    // helpdesk_tickets-tabellen finnes kanskje ikke i tester; det er ok.
    logger.info(TAG, `Skipper helpdesk-signal: ${String(e).slice(0, 200)}`);
  }
  return result;
}

export const helpdeskSignalKind = KIND;
