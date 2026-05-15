// Task #2445 — Agent queue: claim/release/assign helpdeskTickets.
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { helpdeskTickets } from "@shared/schema";
import type { HelpdeskTicket } from "@shared/schema";
import { helpdeskEventBus } from "./helpdesk-event-bus";
import { maybeDispatchCsatOnClose } from "./ticket-store";

function emitUpdate(row: HelpdeskTicket | null, change: Record<string, unknown>): void {
  if (!row) return;
  helpdeskEventBus.publish({
    kind: "ticket.updated",
    tenantId: row.tenantId,
    ticketId: row.id,
    payload: { status: row.status, assigneeUserId: row.assigneeUserId, priority: row.priority, ...change },
  });
}

export async function claimTicket(tenantId: string, ticketId: string, userId: string): Promise<HelpdeskTicket | null> {
  const [row] = await db.update(helpdeskTickets)
    .set({ assigneeUserId: userId, assignedAt: new Date(), status: sql`CASE WHEN status IN ('new','awaiting_agent') THEN 'open' ELSE status END`, updatedAt: new Date() })
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  emitUpdate(row ?? null, { change: "claim" });
  return row ?? null;
}

export async function releaseTicket(tenantId: string, ticketId: string): Promise<HelpdeskTicket | null> {
  const [row] = await db.update(helpdeskTickets)
    .set({ assigneeUserId: null, assignedAt: null, updatedAt: new Date() })
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  emitUpdate(row ?? null, { change: "release" });
  return row ?? null;
}

export async function assignTicket(tenantId: string, ticketId: string, userId: string | null): Promise<HelpdeskTicket | null> {
  const [row] = await db.update(helpdeskTickets)
    .set({ assigneeUserId: userId, assignedAt: userId ? new Date() : null, updatedAt: new Date() })
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  emitUpdate(row ?? null, { change: "assign" });
  return row ?? null;
}

export async function setTicketStatus(tenantId: string, ticketId: string, status: string): Promise<HelpdeskTicket | null> {
  // Les forrige status først så vi kan oppdage terminal-overgang og
  // trigge CSAT (Task #2465) kun ved første lukking.
  const [prev] = await db.select({ status: helpdeskTickets.status }).from(helpdeskTickets)
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId))).limit(1);
  const previousStatus = prev?.status ?? "";

  const upd: Record<string, unknown> = { status, updatedAt: new Date() };
  if (status === "solved" || status === "closed" || status === "resolved") upd.resolvedAt = new Date();
  const [row] = await db.update(helpdeskTickets).set(upd)
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  emitUpdate(row ?? null, { change: "status" });
  if (row) {
    // Best-effort CSAT-utsending — ingen await-feil bobler opp.
    void maybeDispatchCsatOnClose(tenantId, ticketId, status, previousStatus);
  }
  return row ?? null;
}

export async function setTicketPriority(tenantId: string, ticketId: string, priority: string): Promise<HelpdeskTicket | null> {
  const [row] = await db.update(helpdeskTickets).set({ priority, updatedAt: new Date() })
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  emitUpdate(row ?? null, { change: "priority" });
  return row ?? null;
}
