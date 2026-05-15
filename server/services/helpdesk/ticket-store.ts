// Task #2445 — HelpdeskTicket CRUD with sequential ticket_number per tenant.
import { sql, and, eq, desc } from "drizzle-orm";
import { db } from "../../db";
import {
  helpdeskTickets, helpdeskTicketMessages, helpdeskInboundIdempotency, customers,
} from "@shared/schema";
import type { HelpdeskTicket, TicketMessage } from "@shared/schema";
import { applySlaToNewTicket } from "./sla-clock";
import { helpdeskEventBus } from "./helpdesk-event-bus";

export interface CreateTicketInput {
  tenantId: string;
  organizationId?: string | null;
  brandId?: string | null;
  frontId?: string | null;
  subject: string;
  channel: string;
  channelExternalId?: string | null;
  priority?: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  contactHandle?: string | null;
  contactName?: string | null;
  customerId?: string | null;
  intent?: string | null;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

async function nextTicketNumber(tenantId: string): Promise<number> {
  const rows = await db.execute(sql`
    SELECT COALESCE(MAX(ticket_number), 0) + 1 AS next
    FROM helpdeskTickets WHERE tenant_id = ${tenantId}
  `);
  const data = (rows as unknown as { rows: Array<{ next: number | string }> }).rows ?? [];
  return Number(data[0]?.next ?? 1);
}

export async function findCustomerForTicket(tenantId: string, email?: string | null, phone?: string | null): Promise<string | null> {
  if (email) {
    const r = await db.select({ id: customers.id }).from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.email, email))).limit(1);
    if (r[0]) return r[0].id;
  }
  if (phone) {
    const r = await db.select({ id: customers.id }).from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.phone, phone))).limit(1);
    if (r[0]) return r[0].id;
  }
  return null;
}

export async function createTicket(input: CreateTicketInput): Promise<HelpdeskTicket> {
  let attempts = 0;
  while (attempts < 5) {
    attempts++;
    const num = await nextTicketNumber(input.tenantId);
    try {
      const [row] = await db.insert(helpdeskTickets).values({
        tenantId: input.tenantId,
        organizationId: input.organizationId ?? null,
        brandId: input.brandId ?? null,
        frontId: input.frontId ?? null,
        ticketNumber: num,
        subject: input.subject,
        status: "new",
        priority: input.priority ?? "normal",
        channel: input.channel,
        channelExternalId: input.channelExternalId ?? null,
        customerId: input.customerId ?? null,
        contactEmail: input.contactEmail ?? null,
        contactPhone: input.contactPhone ?? null,
        contactHandle: input.contactHandle ?? null,
        contactName: input.contactName ?? null,
        intent: input.intent ?? null,
        tags: input.tags ?? [],
        metadata: input.metadata ?? {},
      }).returning();
      // Set SLA targets best-effort.
      try { await applySlaToNewTicket(row); } catch { /* non-fatal */ }
      helpdeskEventBus.publish({
        kind: "ticket.created",
        tenantId: row.tenantId,
        ticketId: row.id,
        payload: { channel: row.channel, subject: row.subject, status: row.status },
      });
      return row;
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err);
      if (msg.includes("tickets_tenant_number_uq") && attempts < 5) continue;
      throw err;
    }
  }
  throw new Error("failed to allocate ticket_number after retries");
}

export interface AppendMessageInput {
  tenantId: string;
  ticketId: string;
  authorKind: "customer" | "agent" | "orb" | "system";
  authorUserId?: string | null;
  bodyText: string;
  bodyHtml?: string | null;
  channelMessageId?: string | null;
  isInternalNote?: boolean;
  orbMeta?: Record<string, unknown> | null;
  attachments?: unknown[];
}

export async function appendMessage(input: AppendMessageInput): Promise<HelpdeskTicketMessage> {
  const [row] = await db.insert(helpdeskTicketMessages).values({
    tenantId: input.tenantId,
    ticketId: input.ticketId,
    authorKind: input.authorKind,
    authorUserId: input.authorUserId ?? null,
    bodyText: input.bodyText,
    bodyHtml: input.bodyHtml ?? null,
    channelMessageId: input.channelMessageId ?? null,
    isInternalNote: input.isInternalNote ?? false,
    orbMeta: input.orbMeta ?? null,
    attachments: input.attachments ?? [],
  }).returning();

  // Update ticket: bump updatedAt, transition new→open on first inbound,
  // record first_response_at on first agent reply.
  const [t] = await db.select().from(helpdeskTickets).where(eq(helpdeskTickets.id, input.ticketId)).limit(1);
  if (t) {
    const upd: Partial<HelpdeskTicket> = { updatedAt: new Date() };
    if (input.authorKind === "agent" && !t.firstResponseAt && !input.isInternalNote) {
      upd.firstResponseAt = new Date();
    }
    if (t.status === "new" && (input.authorKind === "agent" || input.authorKind === "customer")) {
      upd.status = "open";
    }
    await db.update(helpdeskTickets).set(upd).where(eq(helpdeskTickets.id, input.ticketId));
  }
  helpdeskEventBus.publish({
    kind: "ticket.message",
    tenantId: input.tenantId,
    ticketId: input.ticketId,
    payload: {
      messageId: row.id,
      authorKind: row.authorKind,
      isInternalNote: row.isInternalNote,
      sentAt: row.sentAt,
    },
  });
  return row;
}

export async function findTicketByExternalId(tenantId: string, channel: string, externalId: string): Promise<HelpdeskTicket | null> {
  const rows = await db.select().from(helpdeskTickets)
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.channel, channel), eq(helpdeskTickets.channelExternalId, externalId)))
    .limit(1);
  return rows[0] ?? null;
}

// Idempotency helpers — return true if this is the first time we see the
// (tenant, channel, externalId) tuple. Subsequent calls return false.
export async function reserveInboundIdempotencyKey(tenantId: string, channel: string, externalId: string): Promise<boolean> {
  try {
    await db.insert(helpdeskInboundIdempotency).values({ tenantId, channel, externalId });
    return true;
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err);
    if (msg.includes("helpdesk_inbound_idem_uq")) return false;
    throw err;
  }
}

export async function listTickets(args: {
  tenantId: string;
  status?: string;
  assigneeUserId?: string | null;
  channel?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ tickets: HelpdeskTicket[]; total: number }> {
  const limit = Math.min(200, args.limit ?? 50);
  const offset = args.offset ?? 0;
  const conds = [eq(helpdeskTickets.tenantId, args.tenantId)];
  if (args.status) conds.push(eq(helpdeskTickets.status, args.status));
  if (args.assigneeUserId !== undefined && args.assigneeUserId !== null) conds.push(eq(helpdeskTickets.assigneeUserId, args.assigneeUserId));
  if (args.channel) conds.push(eq(helpdeskTickets.channel, args.channel));

  const rows = await db.select().from(helpdeskTickets)
    .where(and(...conds))
    .orderBy(desc(helpdeskTickets.createdAt))
    .limit(limit)
    .offset(offset);

  const totalRow = await db.execute(sql`
    SELECT COUNT(*)::int AS n FROM helpdeskTickets WHERE tenant_id = ${args.tenantId}
    ${args.status ? sql`AND status = ${args.status}` : sql``}
    ${args.channel ? sql`AND channel = ${args.channel}` : sql``}
  `);
  const total = (totalRow as unknown as { rows: Array<{ n: number }> }).rows?.[0]?.n ?? rows.length;

  let filtered = rows;
  if (args.search) {
    const q = args.search.toLowerCase();
    filtered = rows.filter((r) =>
      r.subject.toLowerCase().includes(q) ||
      (r.contactEmail ?? "").toLowerCase().includes(q) ||
      (r.contactName ?? "").toLowerCase().includes(q) ||
      String(r.ticketNumber).includes(q),
    );
  }
  return { tickets: filtered, total };
}

export async function getTicketWithMessages(tenantId: string, ticketId: string): Promise<{ ticket: HelpdeskTicket; messages: TicketMessage[] } | null> {
  const tRows = await db.select().from(helpdeskTickets)
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId))).limit(1);
  const ticket = tRows[0];
  if (!ticket) return null;
  const messages = await db.select().from(helpdeskTicketMessages)
    .where(eq(helpdeskTicketMessages.ticketId, ticketId))
    .orderBy(helpdeskTicketMessages.sentAt);
  return { ticket, messages };
}
