// Task #2445 — HelpdeskTicket CRUD with sequential ticket_number per tenant.
import crypto from "crypto";
import { sql, and, eq, desc } from "drizzle-orm";
import { db } from "../../db";
import {
  helpdeskTickets, helpdeskTicketMessages, helpdeskInboundIdempotency, customers,
  helpdeskTicketCsat,
} from "@shared/schema";
import type { HelpdeskTicket, TicketMessage } from "@shared/schema";
import { applySlaToNewTicket } from "./sla-clock";
import { helpdeskEventBus } from "./helpdesk-event-bus";
import { logger } from "../../logger";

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
      // Task #3019 — Publiser `ticket_opened` til CDP-aktiveringsbussen
      // slik at lookalike-bygger / churn-risk-modell / Orb-AI kan reagere
      // i sanntid. Deterministisk eventId så re-publish dedupes.
      try {
        const { publishCustomerEvent } = await import("../cdp/customer-event-bus");
        const { readConsentState } = await import("../cdp/consent-gate");
        const consent = await readConsentState(row.customerId ?? null);
        await publishCustomerEvent({
          tenantId: row.tenantId,
          frontId: row.frontId ?? null,
          customerId: row.customerId ?? null,
          email: row.contactEmail ?? null,
          phone: row.contactPhone ?? null,
          eventName: "ticket_opened",
          eventId: `ticket:${row.id}:opened`,
          payload: {
            ticketId: row.id,
            ticketNumber: row.ticketNumber,
            channel: row.channel,
            subject: row.subject,
            priority: row.priority,
            intent: row.intent ?? null,
          },
          consent,
        });
      } catch (err) {
        logger.warn("Helpdesk", "CDP publish ticket_opened feilet (soft)", {
          ticketId: row.id, error: err instanceof Error ? err.message : String(err),
        });
      }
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
  // Task #2828 — outbound dispatch-resultat (DM/email). Settes for agent-
  // svar som har blitt forsøkt sendt via ekstern kanal slik at UI-et
  // kan vise dry-run / feilet-status direkte i tråden.
  dispatchMeta?: Record<string, unknown> | null;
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
    dispatchMeta: input.dispatchMeta ?? null,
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

    // Task #2485 — når agenten sender et ikke-internt svar på en sak
    // som har en besvart CSAT uten oppfølging registrert, markeres
    // oppfølgingen automatisk slik at lav-CSAT-widgeten ikke fortsetter
    // å vise saken. Vi krever at CSAT faktisk er besvart (`answeredAt`)
    // og ikke allerede flagget (`followUpAt IS NULL`).
    if (input.authorKind === "agent" && !input.isInternalNote) {
      try {
        await db.update(helpdeskTicketCsat).set({
          followUpAt: new Date(),
          followUpBy: input.authorUserId ?? null,
        }).where(and(
          eq(helpdeskTicketCsat.tenantId, input.tenantId),
          eq(helpdeskTicketCsat.ticketId, input.ticketId),
          sql`${helpdeskTicketCsat.answeredAt} IS NOT NULL`,
          sql`${helpdeskTicketCsat.followUpAt} IS NULL`,
        ));
      } catch (err) {
        logger.warn("HelpdeskCsat", "auto follow-up mark failed", { ticketId: input.ticketId, error: String(err) });
      }
    }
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
  // Task #2483 — filter på saker som har et CSAT-svar (score != null).
  // `csatScoreMax` setter en øvre grense på scoren (f.eks. 2 for "lave svar").
  csatAnsweredOnly?: boolean;
  csatScoreMax?: number;
}): Promise<{ tickets: HelpdeskTicket[]; total: number }> {
  const limit = Math.min(200, args.limit ?? 50);
  const offset = args.offset ?? 0;
  const conds = [eq(helpdeskTickets.tenantId, args.tenantId)];
  if (args.status) conds.push(eq(helpdeskTickets.status, args.status));
  if (args.assigneeUserId !== undefined && args.assigneeUserId !== null) conds.push(eq(helpdeskTickets.assigneeUserId, args.assigneeUserId));
  if (args.channel) conds.push(eq(helpdeskTickets.channel, args.channel));

  const useCsatJoin = args.csatAnsweredOnly === true || typeof args.csatScoreMax === "number";
  let rows: HelpdeskTicket[];
  let total: number;

  if (useCsatJoin) {
    const csatConds = [sql`${helpdeskTicketCsat.score} IS NOT NULL`];
    if (typeof args.csatScoreMax === "number") {
      csatConds.push(sql`${helpdeskTicketCsat.score} <= ${args.csatScoreMax}`);
    }
    const joined = await db.select({ ticket: helpdeskTickets })
      .from(helpdeskTickets)
      .innerJoin(helpdeskTicketCsat, and(
        eq(helpdeskTicketCsat.ticketId, helpdeskTickets.id),
        eq(helpdeskTicketCsat.tenantId, helpdeskTickets.tenantId),
      ))
      .where(and(...conds, ...csatConds))
      .orderBy(desc(helpdeskTickets.createdAt))
      .limit(limit)
      .offset(offset);
    rows = joined.map((j) => j.ticket);
    const totalJoined = await db.select({ n: sql<number>`COUNT(*)::int` })
      .from(helpdeskTickets)
      .innerJoin(helpdeskTicketCsat, and(
        eq(helpdeskTicketCsat.ticketId, helpdeskTickets.id),
        eq(helpdeskTicketCsat.tenantId, helpdeskTickets.tenantId),
      ))
      .where(and(...conds, ...csatConds));
    total = totalJoined[0]?.n ?? rows.length;
  } else {
    rows = await db.select().from(helpdeskTickets)
      .where(and(...conds))
      .orderBy(desc(helpdeskTickets.createdAt))
      .limit(limit)
      .offset(offset);

    const totalRow = await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM helpdeskTickets WHERE tenant_id = ${args.tenantId}
      ${args.status ? sql`AND status = ${args.status}` : sql``}
      ${args.channel ? sql`AND channel = ${args.channel}` : sql``}
    `);
    total = (totalRow as unknown as { rows: Array<{ n: number }> }).rows?.[0]?.n ?? rows.length;
  }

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

// ---------------------------------------------------------------------
// Task #2465 — CSAT-utsendelse ved status-overgang til resolved/closed.
//
// Idempotent: unique-index på (ticket_id) hindrer dobbel utsending hvis en
// agent toggler status frem og tilbake. Token er HMAC-signert (samme
// mekanisme som /csat/<token>) og bruker prefiks `helpdesk:<ticket-id>`
// så `/api/csat/submit` kan både skrive til csat_responses og oppdatere
// helpdesk_ticket_csat-raden.
// ---------------------------------------------------------------------
const CSAT_TAG = "HelpdeskCsat";
const CSAT_SECRET = process.env.SESSION_SECRET || "csat-fallback-secret-change-me";
const CSAT_TTL_DAYS = 14;

function signCsatToken(ticketRef: string, expiresAt: number): string {
  const body = `${ticketRef}.${expiresAt}`;
  const sig = crypto.createHmac("sha256", CSAT_SECRET).update(body).digest("base64url");
  return Buffer.from(`${body}.${sig}`).toString("base64url");
}

export function helpdeskCsatTicketRef(ticketId: string): string {
  return `helpdesk:${ticketId}`;
}

export interface DispatchCsatResult {
  status: "sent" | "skipped" | "duplicate" | "failed";
  reason?: string;
  recipient?: string;
  url?: string;
}

export interface DispatchCsatOptions {
  // Task #2471 — true betyr at CSAT-raden allerede finnes (sendt tidligere)
  // og vi sender en påminnelse i stedet. Vi gjenbruker token-mekanismen,
  // men holder oss innenfor den opprinnelige 14-dagers TTL-en (regnet
  // fra original `sentAt`) så påminnelsen ikke forlenger linken.
  isReminder?: boolean;
}

export async function dispatchCsatForTicket(
  tenantId: string,
  ticketId: string,
  options: DispatchCsatOptions = {},
): Promise<DispatchCsatResult> {
  const isReminder = options.isReminder === true;
  const [ticket] = await db.select().from(helpdeskTickets)
    .where(and(eq(helpdeskTickets.tenantId, tenantId), eq(helpdeskTickets.id, ticketId))).limit(1);
  if (!ticket) return { status: "skipped", reason: "ticket_not_found" };

  // For påminnelse må eksisterende CSAT-rad finnes; ellers skipper vi.
  let existingCsat: typeof helpdeskTicketCsat.$inferSelect | null = null;
  if (isReminder) {
    const rows = await db.select().from(helpdeskTicketCsat)
      .where(and(eq(helpdeskTicketCsat.tenantId, tenantId), eq(helpdeskTicketCsat.ticketId, ticket.id))).limit(1);
    existingCsat = rows[0] ?? null;
    if (!existingCsat) return { status: "skipped", reason: "csat_row_missing" };
    if (existingCsat.answeredAt) return { status: "skipped", reason: "already_answered" };
    if (existingCsat.remindedAt) return { status: "duplicate", reason: "already_reminded" };
  }

  // Token TTL: for første utsending = nå + 14 d. For påminnelse =
  // original sentAt + 14 d (så vi ikke forlenger lenken utover original
  // TTL — kunden skal ikke kunne svare på en sak som er gammel uten ende).
  const baseSentAt = isReminder && existingCsat ? new Date(existingCsat.sentAt).getTime() : Date.now();
  const expiresAt = baseSentAt + CSAT_TTL_DAYS * 24 * 60 * 60 * 1000;
  const ticketRef = helpdeskCsatTicketRef(ticket.id);
  const token = signCsatToken(ticketRef, expiresAt);
  const recipient = (isReminder ? existingCsat?.recipient : null) ?? ticket.contactEmail ?? null;

  if (!recipient) return { status: "skipped", reason: "no_email" };
  if (ticket.channel && ticket.channel !== "email") {
    // MVP: vi sender CSAT kun via e-post inntil SMS-malen er klargjort.
    // Tickets uten contactEmail havner i "no_email" over.
  }

  let inserted = false;
  if (!isReminder) {
    try {
      await db.insert(helpdeskTicketCsat).values({
        tenantId,
        ticketId: ticket.id,
        channel: "email",
        recipient,
      });
      inserted = true;
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err);
      if (msg.includes("helpdesk_ticket_csat_ticket_uq")) {
        return { status: "duplicate", reason: "already_sent", recipient };
      }
      logger.error(CSAT_TAG, "insert csat row failed", { ticketId: ticket.id, error: msg });
      return { status: "failed", reason: msg };
    }
  }

  // Send invitasjon. Vi bruker dispatcher.sendCustomerEmail når customerId
  // finnes (full per-front mal-arv). For anonyme saker faller vi tilbake
  // til en direkte send med default-malen.
  const baseUrl = process.env.STOREFRONT_PUBLIC_URL || "";
  const csatUrl = `${baseUrl.replace(/\/$/, "")}/csat/${token}`;
  const variables: Record<string, string> = {
    firstName: ticket.contactName?.split(" ")[0] ?? "",
    ticketNumber: String(ticket.ticketNumber),
    subject: ticket.subject,
    csatUrl,
  };

  const templateKind = isReminder ? "helpdesk_csat_reminder" : "helpdesk_csat_invite";
  const markReminded = async () => {
    if (!isReminder) return;
    try {
      await db.update(helpdeskTicketCsat)
        .set({ remindedAt: new Date() })
        .where(eq(helpdeskTicketCsat.ticketId, ticket.id));
    } catch (err) {
      logger.warn(CSAT_TAG, "reminded_at update failed", { ticketId: ticket.id, error: String(err) });
    }
  };

  try {
    if (ticket.customerId) {
      const { sendCustomerEmail } = await import("../email/dispatcher");
      const result = await sendCustomerEmail({
        kind: templateKind,
        customerId: ticket.customerId,
        frontId: ticket.frontId ?? null,
        variables,
        recipientOverride: recipient,
      });
      if (result.status === "failed") {
        if (inserted) await db.delete(helpdeskTicketCsat).where(eq(helpdeskTicketCsat.ticketId, ticket.id));
        return { status: "failed", reason: result.reason ?? "dispatch_failed" };
      }
      await markReminded();
      return { status: "sent", recipient, url: csatUrl };
    }
    // Fallback for anonyme saker — direkte send via Resend + default-mal.
    const { getDefaultTemplate, interpolateTemplate } = await import("../../email-templates-defaults");
    const tpl = getDefaultTemplate(templateKind);
    if (!tpl) {
      if (inserted) await db.delete(helpdeskTicketCsat).where(eq(helpdeskTicketCsat.ticketId, ticket.id));
      return { status: "failed", reason: "no_template" };
    }
    const fullVars = { ...variables, brandName: "Ditt Produkt" };
    const subject = interpolateTemplate(tpl.subject, fullVars);
    const html = interpolateTemplate(tpl.htmlContent, fullVars);
    const { makeResend } = await import("../../lib/outbound-guard");
    const { requireConnectorSettings } = await import("../../lib/replit-connector");
    const settings = await requireConnectorSettings("resend").catch(() => null);
    if (!settings?.api_key) {
      logger.warn(CSAT_TAG, "resend not configured — csat invite not sent", { ticketId: ticket.id, isReminder });
      // La raden stå — vi har allerede markert sentAt; admin kan re-trigge manuelt senere.
      // Påminnelse: ikke sett remindedAt her, ellers spinner vi ikke neste dag når Resend kommer tilbake.
      return { status: "sent", recipient, url: csatUrl, reason: "resend_unavailable" };
    }
    const client = makeResend(settings.api_key);
    await client.emails.send({
      from: settings.from_email ?? "Ditt Produkt <noreply@betakaroten.plus>",
      to: recipient,
      subject,
      html,
    });
    await markReminded();
    return { status: "sent", recipient, url: csatUrl };
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err);
    logger.error(CSAT_TAG, "send csat invite failed", { ticketId: ticket.id, isReminder, error: msg });
    if (inserted) {
      try { await db.delete(helpdeskTicketCsat).where(eq(helpdeskTicketCsat.ticketId, ticket.id)); } catch { /* ignore */ }
    }
    return { status: "failed", reason: msg };
  }
}

/**
 * Kalles fra queue-service.setTicketStatus når en ticket går til en
 * terminal-status (resolved/closed/solved). Best-effort — feiler ikke
 * status-overgangen hvis CSAT-utsendingen feiler.
 */
export async function maybeDispatchCsatOnClose(tenantId: string, ticketId: string, newStatus: string, previousStatus: string): Promise<void> {
  const TERMINAL = new Set(["resolved", "closed", "solved"]);
  if (!TERMINAL.has(newStatus)) return;
  if (TERMINAL.has(previousStatus)) return; // allerede terminal — ikke send på nytt
  try {
    await dispatchCsatForTicket(tenantId, ticketId);
  } catch (err) {
    logger.error(CSAT_TAG, "maybeDispatchCsatOnClose failed", { ticketId, error: String(err) });
  }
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
