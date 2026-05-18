// Task #2298 — Admin-API for events + billetter.
//
// Endepunkter:
//   GET    /api/admin/events
//   POST   /api/admin/events
//   PUT    /api/admin/events/:id
//   DELETE /api/admin/events/:id
//   GET    /api/admin/events/:id/ticket-types
//   POST   /api/admin/events/:id/ticket-types
//   PUT    /api/admin/events/:id/ticket-types/:ttid
//   DELETE /api/admin/events/:id/ticket-types/:ttid
//   GET    /api/admin/events/:id/tickets
//   POST   /api/admin/tickets/scan                 (scan-app)
//   GET    /api/admin/season-passes
//   POST   /api/admin/season-passes

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { randomBytes } from "node:crypto";
import {
  events,
  ticketTypes,
  tickets,
  seasonPasses,
  insertEventSchema,
  insertTicketTypeSchema,
  insertSeasonPassSchema,
  tenants,
  customers,
} from "@shared/schema";
import { scanTicket } from "../services/events/tickets";
import { sendTicketConfirmationEmail } from "../services/events/ticket-email";

async function resolveTenantId(req: Request): Promise<string | null> {
  const fromCtx = req.tenantContext?.tenantId;
  if (fromCtx) return fromCtx;
  const [t] = await db.select({ id: tenants.id }).from(tenants).orderBy(asc(tenants.createdAt)).limit(1);
  return t?.id ?? null;
}

async function assertEventTenant(id: string, tenantId: string): Promise<boolean> {
  const [r] = await db.select({ id: events.id }).from(events)
    .where(and(eq(events.id, id), eq(events.tenantId, tenantId)));
  return !!r;
}
async function assertTicketTypeBelongsToEvent(ttid: string, eventId: string): Promise<boolean> {
  const [r] = await db.select({ id: ticketTypes.id }).from(ticketTypes)
    .where(and(eq(ticketTypes.id, ttid), eq(ticketTypes.eventId, eventId)));
  return !!r;
}

export function registerAdminEventsRoutes(app: Express): void {
  app.get(
    "/api/admin/events",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.json({ events: [] });
      const rows = await db
        .select()
        .from(events)
        .where(eq(events.tenantId, tenantId))
        .orderBy(desc(events.startsAt));
      res.json({ events: rows });
    }),
  );

  app.post(
    "/api/admin/events",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const body = insertEventSchema.omit({ tenantId: true }).parse({
        ...req.body,
        startsAt: req.body?.startsAt ? new Date(req.body.startsAt) : undefined,
        endsAt: req.body?.endsAt ? new Date(req.body.endsAt) : undefined,
      });
      const [created] = await db.insert(events).values({ ...body, tenantId }).returning();
      res.json({ event: created });
    }),
  );

  app.put(
    "/api/admin/events/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertEventTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const patch = insertEventSchema
        .partial()
        .omit({ tenantId: true })
        .parse({
          ...req.body,
          startsAt: req.body?.startsAt ? new Date(req.body.startsAt) : undefined,
          endsAt: req.body?.endsAt ? new Date(req.body.endsAt) : undefined,
        });
      const [updated] = await db
        .update(events)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(events.id, req.params.id), eq(events.tenantId, tenantId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "not_found" });
      res.json({ event: updated });
    }),
  );

  app.delete(
    "/api/admin/events/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertEventTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      await db.delete(events)
        .where(and(eq(events.id, req.params.id), eq(events.tenantId, tenantId)));
      res.json({ ok: true });
    }),
  );

  // ----- Ticket types -----
  app.get(
    "/api/admin/events/:id/ticket-types",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertEventTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const rows = await db
        .select()
        .from(ticketTypes)
        .where(eq(ticketTypes.eventId, req.params.id))
        .orderBy(asc(ticketTypes.priceOre));
      res.json({ ticketTypes: rows });
    }),
  );

  app.post(
    "/api/admin/events/:id/ticket-types",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertEventTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const body = insertTicketTypeSchema
        .omit({ eventId: true })
        .parse({
          ...req.body,
          salesOpenAt: req.body?.salesOpenAt ? new Date(req.body.salesOpenAt) : undefined,
          salesCloseAt: req.body?.salesCloseAt ? new Date(req.body.salesCloseAt) : undefined,
        });
      const [created] = await db
        .insert(ticketTypes)
        .values({ ...body, eventId: req.params.id })
        .returning();
      res.json({ ticketType: created });
    }),
  );

  app.put(
    "/api/admin/events/:id/ticket-types/:ttid",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (
        !tenantId ||
        !(await assertEventTenant(req.params.id, tenantId)) ||
        !(await assertTicketTypeBelongsToEvent(req.params.ttid, req.params.id))
      ) {
        return res.status(404).json({ error: "not_found" });
      }
      const patch = insertTicketTypeSchema
        .partial()
        .omit({ eventId: true })
        .parse({
          ...req.body,
          salesOpenAt: req.body?.salesOpenAt ? new Date(req.body.salesOpenAt) : undefined,
          salesCloseAt: req.body?.salesCloseAt ? new Date(req.body.salesCloseAt) : undefined,
        });
      const [updated] = await db
        .update(ticketTypes)
        .set(patch)
        .where(and(eq(ticketTypes.id, req.params.ttid), eq(ticketTypes.eventId, req.params.id)))
        .returning();
      if (!updated) return res.status(404).json({ error: "not_found" });
      res.json({ ticketType: updated });
    }),
  );

  app.delete(
    "/api/admin/events/:id/ticket-types/:ttid",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (
        !tenantId ||
        !(await assertEventTenant(req.params.id, tenantId)) ||
        !(await assertTicketTypeBelongsToEvent(req.params.ttid, req.params.id))
      ) {
        return res.status(404).json({ error: "not_found" });
      }
      await db.delete(ticketTypes)
        .where(and(eq(ticketTypes.id, req.params.ttid), eq(ticketTypes.eventId, req.params.id)));
      res.json({ ok: true });
    }),
  );

  // ----- Tickets list -----
  app.get(
    "/api/admin/events/:id/tickets",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertEventTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const rows = await db
        .select()
        .from(tickets)
        .where(eq(tickets.eventId, req.params.id))
        .orderBy(desc(tickets.createdAt));
      res.json({ tickets: rows });
    }),
  );

  // ----- Scan-app -----
  const scanSchema = z.object({
    qr: z.string().min(8),
    eventId: z.string().optional(),
  });

  app.post(
    "/api/admin/tickets/scan",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const { qr, eventId } = scanSchema.parse(req.body);
      const userId = req.session?.userId ?? null;
      const result = await scanTicket(qr, { eventId, userId });
      res.status(result.ok ? 200 : 409).json(result);
    }),
  );

  // Task #2547 — Detalj-visning for én billett. Brukes av BillettDetaljDrawer
  // når operatøren åpner en `kind === 'ticket'`-rad fra unified salg-listen.
  // Returnerer billett + event + type + (valgfri) kjøper-info i én respons.
  async function loadTicketForTenant(ticketId: string, tenantId: string) {
    const [row] = await db
      .select({ ticket: tickets, type: ticketTypes, event: events })
      .from(tickets)
      .innerJoin(ticketTypes, eq(ticketTypes.id, tickets.ticketTypeId))
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(and(eq(tickets.id, ticketId), eq(events.tenantId, tenantId)))
      .limit(1);
    return row ?? null;
  }

  app.get(
    "/api/admin/tickets/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(404).json({ error: "not_found" });
      const row = await loadTicketForTenant(req.params.id, tenantId);
      if (!row) return res.status(404).json({ error: "not_found" });
      let customer: typeof customers.$inferSelect | null = null;
      if (row.ticket.customerId) {
        const [c] = await db.select().from(customers).where(eq(customers.id, row.ticket.customerId)).limit(1);
        customer = c ?? null;
      }
      res.json({
        ticket: row.ticket,
        ticketType: row.type,
        event: row.event,
        customer,
      });
    }),
  );

  app.post(
    "/api/admin/tickets/:id/mark-scanned",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(404).json({ error: "not_found" });
      const row = await loadTicketForTenant(req.params.id, tenantId);
      if (!row) return res.status(404).json({ error: "not_found" });
      if (row.ticket.status === "cancelled" || row.ticket.status === "refunded") {
        return res.status(409).json({ error: "ticket_inactive", status: row.ticket.status });
      }
      const [updated] = await db
        .update(tickets)
        .set({ status: "scanned", scannedAt: new Date(), scannedByUserId: req.session?.userId ?? null })
        .where(eq(tickets.id, row.ticket.id))
        .returning();
      logger.info("AdminTickets", `Manuelt skannet ${updated.id}`, { userId: req.session?.userId });
      res.json({ ticket: updated });
    }),
  );

  app.post(
    "/api/admin/tickets/:id/mark-unscanned",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(404).json({ error: "not_found" });
      const row = await loadTicketForTenant(req.params.id, tenantId);
      if (!row) return res.status(404).json({ error: "not_found" });
      if (row.ticket.status !== "scanned") {
        return res.status(409).json({ error: "ticket_not_scanned", status: row.ticket.status });
      }
      const [updated] = await db
        .update(tickets)
        .set({ status: "valid", scannedAt: null, scannedByUserId: null })
        .where(eq(tickets.id, row.ticket.id))
        .returning();
      logger.info("AdminTickets", `Skanning angret ${updated.id}`, { userId: req.session?.userId });
      res.json({ ticket: updated });
    }),
  );

  app.post(
    "/api/admin/tickets/:id/block",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(404).json({ error: "not_found" });
      const row = await loadTicketForTenant(req.params.id, tenantId);
      if (!row) return res.status(404).json({ error: "not_found" });
      const [updated] = await db
        .update(tickets)
        .set({ status: "cancelled" })
        .where(eq(tickets.id, row.ticket.id))
        .returning();
      logger.info("AdminTickets", `Blokkert ${updated.id}`, { userId: req.session?.userId });
      res.json({ ticket: updated });
    }),
  );

  app.post(
    "/api/admin/tickets/:id/refund",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(404).json({ error: "not_found" });
      const row = await loadTicketForTenant(req.params.id, tenantId);
      if (!row) return res.status(404).json({ error: "not_found" });
      if (row.ticket.status === "refunded") {
        return res.status(409).json({ error: "already_refunded" });
      }
      // MVP: marker billett som refundert i DB. Faktisk PSP-refund kjøres
      // separat (orders refund-flyt for Stripe-intent) — vi roterer også
      // QR-tokenet slik at den gamle koden ikke kan brukes ved inngang.
      const [updated] = await db
        .update(tickets)
        .set({
          status: "refunded",
          qrToken: randomBytes(32).toString("base64url"),
        })
        .where(eq(tickets.id, row.ticket.id))
        .returning();
      // Frigjør kapasitet på ticket-type slik at en annen billett kan
      // selges. `soldQuantity` kan ikke gå under 0.
      await db
        .update(ticketTypes)
        .set({ soldQuantity: sql`GREATEST(${ticketTypes.soldQuantity} - 1, 0)` })
        .where(eq(ticketTypes.id, row.type.id));
      logger.info("AdminTickets", `Refundert ${updated.id}`, { userId: req.session?.userId });
      res.json({ ticket: updated });
    }),
  );

  app.post(
    "/api/admin/tickets/:id/resend",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(404).json({ error: "not_found" });
      const row = await loadTicketForTenant(req.params.id, tenantId);
      if (!row) return res.status(404).json({ error: "not_found" });
      if (!row.ticket.holderEmail) {
        return res.status(400).json({ error: "no_email" });
      }
      const sent = await sendTicketConfirmationEmail({
        to: row.ticket.holderEmail,
        holderName: row.ticket.holderName,
        eventName: row.event.name,
        eventStartsAt: row.event.startsAt,
        venueName: row.event.venueName,
        tickets: [{ id: row.ticket.id, qrToken: row.ticket.qrToken }],
      });
      if (!sent) return res.status(502).json({ error: "email_failed" });
      logger.info("AdminTickets", `Sendt på nytt ${row.ticket.id}`);
      res.json({ ok: true });
    }),
  );

  // ----- Season passes -----
  app.get(
    "/api/admin/season-passes",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.json({ seasonPasses: [] });
      const rows = await db
        .select()
        .from(seasonPasses)
        .where(eq(seasonPasses.tenantId, tenantId))
        .orderBy(desc(seasonPasses.createdAt));
      res.json({ seasonPasses: rows });
    }),
  );

  app.post(
    "/api/admin/season-passes",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const body = insertSeasonPassSchema
        .omit({ tenantId: true })
        .parse({
          ...req.body,
          validFrom: req.body?.validFrom ? new Date(req.body.validFrom) : undefined,
          validTo: req.body?.validTo ? new Date(req.body.validTo) : undefined,
        });
      const [created] = await db.insert(seasonPasses).values({ ...body, tenantId }).returning();
      res.json({ seasonPass: created });
    }),
  );
}
