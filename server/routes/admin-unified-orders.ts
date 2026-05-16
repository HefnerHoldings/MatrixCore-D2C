// Task #2490 — Booking & events MVP-1.
//
// Unified order list: vare-ordre + tjeneste-bookinger + event-billetter
// rendret i samme tabell med en `kind`-tag, så admin kan se alt salg
// på ett sted. Bookings og tickets bor i egne tabeller (de er ikke
// "ekte" rader i `orders`), men her projiseres de til en felles
// `UnifiedOrderRow`-form.

import type { Express, Request, Response } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import {
  orders,
  bookings,
  services,
  tickets,
  ticketTypes,
  events,
  tenants,
} from "@shared/schema";

export type UnifiedOrderKind = "product" | "booking" | "ticket";

export interface UnifiedOrderRow {
  kind: UnifiedOrderKind;
  id: string;
  reference: string;          // ordre-nr / booking-id / billett-id
  createdAt: string;          // ISO
  scheduledFor?: string | null;
  customerName: string;
  customerEmail: string | null;
  totalOre: number;
  currency: string;
  status: string;
  productOrServiceName: string;
  tenantId: string;
  frontId?: string | null;
}

async function resolveTenantId(req: Request): Promise<string | null> {
  const fromCtx = req.tenantContext?.tenantId;
  if (fromCtx) return fromCtx;
  const [t] = await db.select({ id: tenants.id }).from(tenants).orderBy(asc(tenants.createdAt)).limit(1);
  return t?.id ?? null;
}

export function registerAdminUnifiedOrdersRoutes(app: Express): void {
  app.get(
    "/api/admin/orders/unified",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.json({ items: [] });
      const limit = Math.min(Number(req.query.limit ?? 100) || 100, 500);

      // Vare-ordre.
      const productRows = await db
        .select()
        .from(orders)
        .where(eq(orders.tenantId, tenantId))
        .orderBy(desc(orders.createdAt))
        .limit(limit);

      // Tjeneste-bookinger (join service for navn).
      const bookingRows = await db
        .select({ booking: bookings, serviceName: services.name })
        .from(bookings)
        .innerJoin(services, eq(services.id, bookings.serviceId))
        .where(eq(bookings.tenantId, tenantId))
        .orderBy(desc(bookings.createdAt))
        .limit(limit);

      // Event-billetter (join ticketType + event for navn).
      const ticketRows = await db
        .select({ ticket: tickets, type: ticketTypes, event: events })
        .from(tickets)
        .innerJoin(ticketTypes, eq(ticketTypes.id, tickets.ticketTypeId))
        .innerJoin(events, eq(events.id, tickets.eventId))
        .where(eq(events.tenantId, tenantId))
        .orderBy(desc(tickets.createdAt))
        .limit(limit);

      const items: UnifiedOrderRow[] = [];

      for (const o of productRows) {
        items.push({
          kind: "product",
          id: o.id,
          reference: o.id,
          createdAt: (o.createdAt ?? new Date()).toISOString(),
          customerName: [o.firstName, o.lastName].filter(Boolean).join(" ").trim(),
          customerEmail: o.email,
          totalOre: o.orderValue ?? 0,
          currency: o.currency ?? "NOK",
          status: o.status ?? "pending",
          productOrServiceName: "Ordre",
          tenantId: o.tenantId,
        });
      }

      for (const { booking, serviceName } of bookingRows) {
        items.push({
          kind: "booking",
          id: booking.id,
          reference: booking.id,
          createdAt: booking.createdAt.toISOString(),
          scheduledFor: booking.scheduledFor.toISOString(),
          customerName: booking.contactName,
          customerEmail: booking.contactEmail,
          totalOre: Math.max(booking.totalPaidOre ?? 0, booking.depositPaidOre ?? 0),
          currency: "NOK",
          status: booking.status,
          productOrServiceName: serviceName,
          tenantId: booking.tenantId,
          frontId: booking.frontId,
        });
      }

      for (const { ticket, type, event } of ticketRows) {
        items.push({
          kind: "ticket",
          id: ticket.id,
          reference: ticket.id,
          createdAt: (ticket.createdAt ?? new Date()).toISOString(),
          scheduledFor: event.startsAt.toISOString(),
          customerName: ticket.holderName,
          customerEmail: ticket.holderEmail,
          totalOre: ticket.pricePaidOre ?? type.priceOre,
          currency: "NOK",
          status: ticket.status,
          productOrServiceName: `${event.name} — ${type.name}`,
          tenantId: event.tenantId,
          frontId: event.frontId,
        });
      }

      // Sorter samlet, nyeste først.
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ items: items.slice(0, limit) });
    }),
  );
}
