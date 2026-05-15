// Task #2445 — Agent queue: claim/release/assign helpdeskTickets.
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { helpdeskTickets } from "@shared/schema";
import type { HelpdeskTicket } from "@shared/schema";

export async function claimTicket(tenantId: string, ticketId: string, userId: string): Promise<HelpdeskTicket | null> {
  const [row] = await db.update(helpdeskTickets)
    .set({ assigneeUserId: userId, assignedAt: new Date(), status: sql`CASE WHEN status IN ('new','awaiting_agent') THEN 'open' ELSE status END`, updatedAt: new Date() })
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  return row ?? null;
}

export async function releaseTicket(tenantId: string, ticketId: string): Promise<HelpdeskTicket | null> {
  const [row] = await db.update(helpdeskTickets)
    .set({ assigneeUserId: null, assignedAt: null, updatedAt: new Date() })
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  return row ?? null;
}

export async function assignTicket(tenantId: string, ticketId: string, userId: string | null): Promise<HelpdeskTicket | null> {
  const [row] = await db.update(helpdeskTickets)
    .set({ assigneeUserId: userId, assignedAt: userId ? new Date() : null, updatedAt: new Date() })
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  return row ?? null;
}

export async function setTicketStatus(tenantId: string, ticketId: string, status: string): Promise<HelpdeskTicket | null> {
  const upd: Record<string, unknown> = { status, updatedAt: new Date() };
  if (status === "solved" || status === "closed") upd.resolvedAt = new Date();
  const [row] = await db.update(helpdeskTickets).set(upd)
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  return row ?? null;
}

export async function setTicketPriority(tenantId: string, ticketId: string, priority: string): Promise<HelpdeskTicket | null> {
  const [row] = await db.update(helpdeskTickets).set({ priority, updatedAt: new Date() })
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  return row ?? null;
}
