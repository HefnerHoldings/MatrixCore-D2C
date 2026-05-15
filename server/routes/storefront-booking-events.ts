// Task #2298 — Public storefront-API for booking + events.
//
// Endepunkter (alle på `/api/v1/...` for konsistens med eksisterende
// storefront-API). `frontId` er PÅKREVD på listings for å hindre
// cross-tenant lekkasje.
//
//   GET    /api/v1/services?frontId=...
//   GET    /api/v1/services/:id/availability?from=YYYY-MM-DD&to=YYYY-MM-DD
//   POST   /api/v1/bookings/payment-intent     (deposit/full Stripe-prepayment)
//   POST   /api/v1/bookings
//   POST   /api/v1/bookings/:id/cancel?token=...
//   POST   /api/v1/bookings/:id/confirm?token=...
//   GET    /api/v1/bookings/:id/confirm?token=...      (1-klikks fra e-post)
//   GET    /api/v1/bookings/:id/cancel?token=...       (1-klikks fra e-post)
//   GET    /api/v1/events?frontId=...
//   GET    /api/v1/events/:id?frontId=...
//   POST   /api/v1/events/:id/tickets/payment-intent
//   POST   /api/v1/events/:id/tickets

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, eq, gte } from "drizzle-orm";
import { db } from "../db";
import { asyncHandler, publicLimiter } from "./shared";
import {
  services,
  events,
  ticketTypes,
} from "@shared/schema";
import { computeAvailableSlots } from "../services/booking/availability";
import { createBooking, confirmBooking, cancelBooking } from "../services/booking/bookings";
import { createBookingPaymentIntent } from "../services/booking/payments";
import { issueTicketsForIntent } from "../services/events/tickets";

export function registerStorefrontBookingEventsRoutes(app: Express): void {
  // ----- Services list (public, krever frontId for å unngå tenant-lekkasje) -----
  app.get(
    "/api/v1/services",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : null;
      if (!frontId) return res.status(400).json({ error: "frontId_required" });
      const rows = await db
        .select()
        .from(services)
        .where(and(eq(services.isActive, true), eq(services.frontId, frontId)))
        .orderBy(asc(services.name));
      res.json({
        services: rows.map((s) => ({
          id: s.id,
          slug: s.slug,
          name: s.name,
          description: s.description,
          durationMinutes: s.durationMinutes,
          priceOre: s.priceOre,
          depositOre: s.depositOre,
          paymentMode: s.paymentMode,
        })),
      });
    }),
  );

  app.get(
    "/api/v1/services/:id/availability",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const from = String(req.query.from || "");
      const to = String(req.query.to || from);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) {
        return res.status(400).json({ error: "from required (YYYY-MM-DD)" });
      }
      // frontId-filter: tjenesten må tilhøre den opplyste fronten.
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : null;
      const [svc] = await db.select().from(services).where(eq(services.id, req.params.id)).limit(1);
      if (!svc || !svc.isActive) return res.status(404).json({ error: "not_found" });
      if (frontId && svc.frontId !== frontId) return res.status(404).json({ error: "not_found" });
      const slots = await computeAvailableSlots({
        serviceId: req.params.id,
        fromDateIso: from,
        toDateIso: /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : from,
      });
      res.json({
        slots: slots.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt })),
      });
    }),
  );

  // ----- Booking-prepayment (Stripe PaymentIntent) -----
  const intentSchema = z.object({ serviceId: z.string().min(1) });
  app.post(
    "/api/v1/bookings/payment-intent",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const body = intentSchema.parse(req.body);
        const [svc] = await db.select().from(services).where(eq(services.id, body.serviceId)).limit(1);
        if (!svc || !svc.isActive) return res.status(404).json({ error: "not_found" });
        if (svc.paymentMode === "on_site") {
          return res.status(400).json({ error: "service_does_not_require_prepayment" });
        }
        const amount = svc.paymentMode === "full" ? svc.priceOre : (svc.depositOre || svc.priceOre);
        if (amount <= 0) return res.status(400).json({ error: "service_has_no_price" });
        const intent = await createBookingPaymentIntent({
          amountOre: amount,
          description: `Forhåndsbetaling: ${svc.name}`,
          metadata: { kind: "booking_prepayment", serviceId: svc.id, tenantId: svc.tenantId },
        });
        res.json(intent);
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  const createBookingSchema = z.object({
    serviceId: z.string().min(1),
    startsAt: z.string().min(1),
    contactName: z.string().min(1).max(200),
    contactEmail: z.string().email(),
    contactPhone: z.string().max(40).optional().nullable(),
    notes: z.string().max(2000).optional().nullable(),
    stripePaymentIntentId: z.string().optional().nullable(),
  });

  app.post(
    "/api/v1/bookings",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const body = createBookingSchema.parse(req.body);
        const created = await createBooking({
          ...body,
          startsAt: new Date(body.startsAt),
        });
        res.json({
          booking: {
            id: created.id,
            scheduledFor: created.scheduledFor,
            endAt: created.endAt,
            status: created.status,
            confirmToken: created.confirmToken,
            cancelToken: created.cancelToken,
          },
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        res.status(400).json({ error: msg });
      }
    }),
  );

  // 1-klikks bekreft/avbestill fra e-post — støtter både GET (lenke i
  // mail) og POST (programmatisk klient).
  const handleConfirm = asyncHandler(async (req: Request, res: Response) => {
    const token = String(req.query.token || req.body?.token || "");
    try {
      const updated = await confirmBooking(req.params.id, token);
      if (req.method === "GET") {
        res.type("html").send(
          `<html><body style="font-family:system-ui;padding:40px;text-align:center"><h2>Time bekreftet</h2><p>Vi sees ${updated.scheduledFor.toLocaleString("nb-NO")}.</p></body></html>`,
        );
      } else {
        res.json({ booking: updated });
      }
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
  app.get("/api/v1/bookings/:id/confirm", publicLimiter, handleConfirm);
  app.post("/api/v1/bookings/:id/confirm", publicLimiter, handleConfirm);

  const handleCancel = asyncHandler(async (req: Request, res: Response) => {
    const token = String(req.query.token || req.body?.token || "");
    try {
      const updated = await cancelBooking(req.params.id, { byToken: token, reason: "customer_cancelled" });
      if (req.method === "GET") {
        res.type("html").send(
          `<html><body style="font-family:system-ui;padding:40px;text-align:center"><h2>Time avbestilt</h2><p>Velkommen tilbake en annen gang.</p></body></html>`,
        );
      } else {
        res.json({ booking: updated });
      }
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
  app.get("/api/v1/bookings/:id/cancel", publicLimiter, handleCancel);
  app.post("/api/v1/bookings/:id/cancel", publicLimiter, handleCancel);

  // ----- Events (frontId påkrevd for listings) -----
  app.get(
    "/api/v1/events",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : null;
      if (!frontId) return res.status(400).json({ error: "frontId_required" });
      const rows = await db
        .select()
        .from(events)
        .where(
          and(
            eq(events.status, "published"),
            gte(events.startsAt, new Date()),
            eq(events.frontId, frontId),
          ),
        )
        .orderBy(asc(events.startsAt));
      res.json({ events: rows });
    }),
  );

  app.get(
    "/api/v1/events/:id",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : null;
      const [ev] = await db.select().from(events).where(eq(events.id, req.params.id)).limit(1);
      if (!ev || ev.status !== "published") return res.status(404).json({ error: "not_found" });
      if (frontId && ev.frontId !== frontId) return res.status(404).json({ error: "not_found" });
      const types = await db
        .select()
        .from(ticketTypes)
        .where(and(eq(ticketTypes.eventId, ev.id), eq(ticketTypes.isActive, true)))
        .orderBy(asc(ticketTypes.priceOre));
      res.json({
        event: ev,
        ticketTypes: types.map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          priceOre: t.priceOre,
          remaining: t.maxQuantity > 0 ? Math.max(0, t.maxQuantity - t.soldQuantity) : null,
        })),
      });
    }),
  );

  // ----- Ticket-prepayment (Stripe PaymentIntent) -----
  const ticketIntentSchema = z.object({
    ticketTypeId: z.string().min(1),
    quantity: z.number().int().min(1).max(10).default(1),
  });
  app.post(
    "/api/v1/events/:id/tickets/payment-intent",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const body = ticketIntentSchema.parse(req.body);
        const [tt] = await db.select().from(ticketTypes).where(eq(ticketTypes.id, body.ticketTypeId)).limit(1);
        if (!tt || tt.eventId !== req.params.id) return res.status(404).json({ error: "not_found" });
        if (!tt.isActive || tt.priceOre <= 0) {
          return res.status(400).json({ error: "ticket_type_not_payable" });
        }
        const [ev] = await db.select().from(events).where(eq(events.id, tt.eventId)).limit(1);
        if (!ev || ev.status !== "published") return res.status(404).json({ error: "not_found" });
        const intent = await createBookingPaymentIntent({
          amountOre: tt.priceOre * body.quantity,
          description: `${ev.name} (${body.quantity}x ${tt.name})`,
          metadata: {
            kind: "ticket_purchase",
            ticketTypeId: tt.id,
            eventId: ev.id,
            tenantId: ev.tenantId,
            quantity: String(body.quantity),
          },
        });
        res.json(intent);
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );

  const buyTicketSchema = z.object({
    ticketTypeId: z.string().min(1),
    holderName: z.string().min(1).max(200),
    holderEmail: z.string().email(),
    quantity: z.number().int().min(1).max(10).default(1),
    stripePaymentIntentId: z.string().optional().nullable(),
  });

  app.post(
    "/api/v1/events/:id/tickets",
    publicLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      try {
        const body = buyTicketSchema.parse(req.body);
        // Verifiser at ticket-type tilhører event-id i URL (hindrer at
        // man bruker en intent for et annet event).
        const [tt] = await db.select().from(ticketTypes).where(eq(ticketTypes.id, body.ticketTypeId)).limit(1);
        if (!tt || tt.eventId !== req.params.id) return res.status(404).json({ error: "not_found" });
        // Purchase-level utstedelse: verifiserer ÉN intent for
        // amount >= priceOre * quantity og hindrer at samme intent
        // gjenbrukes for å lage flere billetter.
        const issued = await issueTicketsForIntent({
          ticketTypeId: body.ticketTypeId,
          holderName: body.holderName,
          holderEmail: body.holderEmail,
          quantity: body.quantity,
          stripePaymentIntentId: body.stripePaymentIntentId ?? null,
        });
        res.json({
          tickets: issued.map((t) => ({ id: t.id, qrToken: t.qrToken, status: t.status })),
        });
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }),
  );
}
