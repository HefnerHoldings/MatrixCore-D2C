// Task #3073 — CRUD for tenant-definerte mottakere av AI-helpdesk-agent
// budsjett-alarmer. Eksponeres via admin-API og brukes av driftsko-alerts
// ved dispatch av `helpdesk_agent_cost_per_ticket_high`.
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import {
  helpdeskAgentAlertRecipients,
  type HelpdeskAgentAlertRecipient,
} from "@shared/schema";

export type { HelpdeskAgentAlertRecipient };

export async function listAlertRecipients(
  tenantId: string,
): Promise<HelpdeskAgentAlertRecipient[]> {
  return db.select().from(helpdeskAgentAlertRecipients)
    .where(eq(helpdeskAgentAlertRecipients.tenantId, tenantId))
    .orderBy(helpdeskAgentAlertRecipients.createdAt);
}

export async function addAlertRecipient(args: {
  tenantId: string;
  channel: "email" | "sms";
  address: string;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  createdBy?: string | null;
}): Promise<HelpdeskAgentAlertRecipient> {
  const [row] = await db.insert(helpdeskAgentAlertRecipients).values({
    tenantId: args.tenantId,
    channel: args.channel,
    address: args.address.trim(),
    enabled: true,
    quietHoursStart: args.quietHoursStart ?? null,
    quietHoursEnd: args.quietHoursEnd ?? null,
    createdBy: args.createdBy ?? null,
  }).returning();
  return row;
}

export async function toggleAlertRecipient(
  tenantId: string,
  id: string,
  enabled: boolean,
): Promise<HelpdeskAgentAlertRecipient | null> {
  const [row] = await db.update(helpdeskAgentAlertRecipients)
    .set({ enabled })
    .where(and(
      eq(helpdeskAgentAlertRecipients.tenantId, tenantId),
      eq(helpdeskAgentAlertRecipients.id, id),
    ))
    .returning();
  return row ?? null;
}

export async function updateAlertRecipientQuietHours(
  tenantId: string,
  id: string,
  quietHoursStart: string | null,
  quietHoursEnd: string | null,
): Promise<HelpdeskAgentAlertRecipient | null> {
  const [row] = await db.update(helpdeskAgentAlertRecipients)
    .set({ quietHoursStart, quietHoursEnd })
    .where(and(
      eq(helpdeskAgentAlertRecipients.tenantId, tenantId),
      eq(helpdeskAgentAlertRecipients.id, id),
    ))
    .returning();
  return row ?? null;
}

export async function deleteAlertRecipient(
  tenantId: string,
  id: string,
): Promise<boolean> {
  const result = await db.delete(helpdeskAgentAlertRecipients)
    .where(and(
      eq(helpdeskAgentAlertRecipients.tenantId, tenantId),
      eq(helpdeskAgentAlertRecipients.id, id),
    ))
    .returning({ id: helpdeskAgentAlertRecipients.id });
  return result.length > 0;
}

// ---------------------------------------------------------------------------
// Quiet-hours check (speiler logikken i dispatch.ts)
// ---------------------------------------------------------------------------
function isInQuietHours(
  now: Date,
  start: string | null | undefined,
  end: string | null | undefined,
): boolean {
  if (!start || !end) return false;
  const m = (s: string): number | null => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
    if (!match) return null;
    const h = Number(match[1]);
    const mi = Number(match[2]);
    if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return h * 60 + mi;
  };
  const startM = m(start);
  const endM = m(end);
  if (startM == null || endM == null) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  if (startM === endM) return false;
  if (startM < endM) return cur >= startM && cur < endM;
  return cur >= startM || cur < endM;
}

export interface EnabledRecipient {
  channel: "email" | "sms";
  address: string;
}

export async function getActiveAlertRecipients(
  tenantId: string,
  now: Date = new Date(),
): Promise<EnabledRecipient[]> {
  const all = await listAlertRecipients(tenantId);
  return all
    .filter((r) => r.enabled)
    .filter((r) => !isInQuietHours(now, r.quietHoursStart, r.quietHoursEnd))
    .map((r) => ({ channel: r.channel as "email" | "sms", address: r.address }));
}
