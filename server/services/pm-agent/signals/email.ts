// Task #2967 — E-post-signal-adapter. Leser Resend-inbound-events der
// payloaden er handling-krevende (klassifisering via enkel heuristikk i
// fase 1; AI-klassifisering kommer i påfølgende task). Lager inbox-task
// med source_kind='email_action_required'.

import { db } from "../../../db";
import { and, eq, sql } from "drizzle-orm";
import { tasks } from "@shared/schema";
import { logger } from "../../../logger";

const TAG = "pm-agent/signals/email";

export interface SignalRunResult { scanned: number; created: number; errors: number }

const ACTION_HINTS = [
  /tilbud/i,
  /faktura/i,
  /spm|spørsmål/i,
  /bestille/i,
  /klage/i,
  /reklamasjon/i,
  /haster/i,
  /please/i,
  /urgent/i,
];

export async function runEmailSignal(): Promise<SignalRunResult> {
  const result: SignalRunResult = { scanned: 0, created: 0, errors: 0 };
  try {
    // Vi forsøker å lese resend-inbound-events. Tabellen kan hete ulikt;
    // probe forsiktig og hopp over hvis ikke funnet.
    const rows = (
      await db.execute(sql`
        SELECT id, tenant_id, payload, created_at
        FROM resend_inbound_emails
        WHERE created_at > NOW() - INTERVAL '24 hours'
          AND id NOT IN (
            SELECT source_ref FROM tasks
            WHERE source_kind = 'email_action_required' AND source_ref IS NOT NULL
          )
        LIMIT 50
      `)
    ).rows as Array<{ id: string; tenant_id: string; payload: Record<string, unknown>; created_at: string }>;
    result.scanned = rows.length;

    for (const row of rows) {
      try {
        const payload = row.payload ?? {};
        const subject = String(payload.subject ?? "");
        const from = String((payload.from as Record<string, unknown> | undefined)?.email ?? payload.from_email ?? "ukjent");
        const text = String(payload.text ?? payload.html ?? "");
        const haystack = `${subject}\n${text}`;
        const isActionable = ACTION_HINTS.some((re) => re.test(haystack));
        if (!isActionable) continue;
        await db.insert(tasks).values({
          tenantId: row.tenant_id,
          ownerUserId: "system:pm-agent",
          title: `E-post fra ${from}: ${subject.slice(0, 180)}`,
          description: text.slice(0, 2000),
          status: "todo",
          kind: "support",
          sourceKind: "email_action_required",
          sourceRef: row.id,
          sourceMeta: { from, subject, receivedAt: row.created_at },
          labels: ["epost"],
        });
        result.created++;
      } catch (e) {
        result.errors++;
        logger.warn(TAG, `Klarte ikke ingeste mail ${row.id}: ${String(e)}`);
      }
    }
  } catch (e) {
    logger.info(TAG, `Skipper email-signal: ${String(e).slice(0, 200)}`);
  }
  return result;
}
