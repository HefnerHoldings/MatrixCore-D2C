// Task #2445 — Agent queue: claim/release/assign helpdeskTickets.
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { helpdeskTickets, helpdeskChatSessions } from "@shared/schema";
import type { HelpdeskTicket } from "@shared/schema";
import { helpdeskEventBus } from "./helpdesk-event-bus";
import { appendMessage, maybeDispatchCsatOnClose } from "./ticket-store";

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

// Task #2913 — "Ta over fra Orb": agent overtar en pågående web_chat-sesjon
// med ett klikk. Setter ticket til in_progress + claim på agent, flytter
// tilhørende chat-sesjon til with_agent slik at Orb slutter å svare, og
// poster en system-melding som vises i widgeten hos kunden.
export interface TakeoverResult {
  ticket: HelpdeskTicket;
  chatSessionId: string | null;
}

export async function takeoverChatTicket(
  tenantId: string,
  ticketId: string,
  userId: string,
  openingReply?: string | null,
): Promise<TakeoverResult | null> {
  const [existing] = await db.select().from(helpdeskTickets)
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .limit(1);
  if (!existing) return null;
  if (existing.channel !== "web_chat") {
    throw new Error("not_web_chat");
  }

  const [ticket] = await db.update(helpdeskTickets).set({
    assigneeUserId: userId,
    assignedAt: new Date(),
    status: "in_progress",
    updatedAt: new Date(),
  })
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  if (!ticket) return null;

  const [session] = await db.update(helpdeskChatSessions).set({
    status: "with_agent",
    lastActivityAt: new Date(),
  })
    .where(and(
      eq(helpdeskChatSessions.tenantId, tenantId),
      eq(helpdeskChatSessions.ticketId, ticketId),
    ))
    .returning();

  await appendMessage({
    tenantId,
    ticketId,
    authorKind: "system",
    bodyText: "En kollega har overtatt samtalen.",
  });

  // Task #2918 — agent kan sende et åpningssvar i samme handling så
  // kunden ikke må vente på en tom samtale rett etter system-meldingen.
  const trimmedOpening = typeof openingReply === "string" ? openingReply.trim() : "";
  if (trimmedOpening.length > 0) {
    await appendMessage({
      tenantId,
      ticketId,
      authorKind: "agent",
      authorUserId: userId,
      bodyText: trimmedOpening,
    });
  }

  emitUpdate(ticket, { change: "takeover" });
  if (session) {
    helpdeskEventBus.publish({
      kind: "chat.session.updated",
      tenantId,
      sessionId: session.id,
      ticketId,
      payload: { status: "with_agent", takeover: true },
    });
  }

  return { ticket, chatSessionId: session?.id ?? null };
}

export async function setTicketPriority(tenantId: string, ticketId: string, priority: string): Promise<HelpdeskTicket | null> {
  const [row] = await db.update(helpdeskTickets).set({ priority, updatedAt: new Date() })
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId)))
    .returning();
  emitUpdate(row ?? null, { change: "priority" });
  return row ?? null;
}
