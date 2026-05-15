// Task #2445 — SLA clock for helpdesk helpdeskTickets.
// computeDueAt() respects business hours when policy.pauseOutsideBusinessHours.
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { helpdeskSlaPolicies, helpdeskTickets } from "@shared/schema";
import type { HelpdeskSlaPolicy, HelpdeskTicket } from "@shared/schema";
import { addBusinessMinutes, getBusinessHours } from "./business-hours";

export interface SlaTargets { firstResponseMin: number; resolutionMin: number }
export interface SlaTargetsByPriority {
  low?: SlaTargets; normal?: SlaTargets; high?: SlaTargets; urgent?: SlaTargets;
}

export const DEFAULT_TARGETS: Required<SlaTargetsByPriority> = {
  low: { firstResponseMin: 24 * 60, resolutionMin: 5 * 24 * 60 },
  normal: { firstResponseMin: 4 * 60, resolutionMin: 2 * 24 * 60 },
  high: { firstResponseMin: 60, resolutionMin: 24 * 60 },
  urgent: { firstResponseMin: 5, resolutionMin: 4 * 60 },
};

export async function getDefaultPolicy(tenantId: string): Promise<HelpdeskSlaPolicy | null> {
  const rows = await db.select().from(helpdeskSlaPolicies)
    .where(and(eq(helpdeskSlaPolicies.tenantId, tenantId), eq(helpdeskSlaPolicies.isDefault, true)))
    .limit(1);
  return rows[0] ?? null;
}

export async function ensureDefaultPolicy(tenantId: string): Promise<HelpdeskSlaPolicy> {
  const existing = await getDefaultPolicy(tenantId);
  if (existing) return existing;
  const [row] = await db.insert(helpdeskSlaPolicies).values({
    tenantId,
    name: "Standard",
    isDefault: true,
    targets: DEFAULT_TARGETS,
    pauseOutsideBusinessHours: true,
  }).returning();
  return row;
}

export function targetsFor(policy: HelpdeskSlaPolicy, priority: string): SlaTargets {
  const t = (policy.targets as SlaTargetsByPriority) ?? {};
  return (t[priority as keyof SlaTargetsByPriority] ?? DEFAULT_TARGETS.normal) as SlaTargets;
}

export async function computeDueAt(
  tenantId: string,
  fromUtc: Date,
  minutes: number,
  pauseOutsideHours: boolean,
): Promise<Date> {
  if (!pauseOutsideHours) return new Date(fromUtc.getTime() + minutes * 60_000);
  const hours = await getBusinessHours(tenantId);
  return addBusinessMinutes(hours, fromUtc, minutes);
}

export async function applySlaToNewTicket(ticket: HelpdeskTicket): Promise<{ firstResponseDueAt: Date; resolutionDueAt: Date; policyId: string }> {
  const policy = await ensureDefaultPolicy(ticket.tenantId);
  const t = targetsFor(policy, ticket.priority);
  const start = ticket.createdAt instanceof Date ? ticket.createdAt : new Date(ticket.createdAt as unknown as string);
  const firstResponseDueAt = await computeDueAt(ticket.tenantId, start, t.firstResponseMin, policy.pauseOutsideBusinessHours);
  const resolutionDueAt = await computeDueAt(ticket.tenantId, start, t.resolutionMin, policy.pauseOutsideBusinessHours);
  await db.update(helpdeskTickets)
    .set({ firstResponseDueAt, resolutionDueAt, slaPolicyId: policy.id, updatedAt: new Date() })
    .where(eq(helpdeskTickets.id, ticket.id));
  return { firstResponseDueAt, resolutionDueAt, policyId: policy.id };
}

export interface SlaState {
  isBreached: boolean;
  isWarning: boolean; // <15% remaining
  remainingMs: number | null;
  dueAt: Date | null;
  paused: boolean;
}

export function evaluateSlaState(ticket: Pick<HelpdeskTicket, "firstResponseAt" | "firstResponseDueAt" | "slaPausedSince" | "status">): SlaState {
  const due = ticket.firstResponseDueAt;
  const paused = ticket.slaPausedSince != null;
  if (ticket.firstResponseAt || !due) {
    return { isBreached: false, isWarning: false, remainingMs: null, dueAt: due ?? null, paused };
  }
  const now = Date.now();
  const dueMs = (due as Date).getTime();
  const remainingMs = dueMs - now;
  return {
    isBreached: remainingMs < 0,
    isWarning: remainingMs >= 0 && remainingMs < 15 * 60 * 1000,
    remainingMs,
    dueAt: due as Date,
    paused,
  };
}
