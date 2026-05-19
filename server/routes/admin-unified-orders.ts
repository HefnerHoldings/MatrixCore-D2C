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
import { withTenantScope, PLATFORM_SUPERADMIN_TENANT_SENTINEL } from "../db-scope";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import {
  orders,
  bookings,
  services,
  tickets,
  ticketTypes,
  events,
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

// Task #2867 — Fail-closed tenant-resolver. Krever `req.tenantContext`
// med tenantId (eller platform-superadmin-rolle). Tidligere fallback
// til "første tenant i DB" var fail-open og kunne lekke cross-tenant
// data hvis kontekst-middleware feilet.
interface ResolvedScope {
  filterTenantId: string | null; // null = ingen WHERE-filter (superadmin)
  scopeTenant: string;            // GUC-verdi
}
function resolveScope(req: Request): ResolvedScope | null {
  const ctx = req.tenantContext ?? null;
  const isSuper = ctx?.roles?.includes("platform_super_admin") ?? false;
  if (isSuper) {
    return { filterTenantId: null, scopeTenant: PLATFORM_SUPERADMIN_TENANT_SENTINEL };
  }
  if (!ctx?.tenantId) return null;
  return { filterTenantId: ctx.tenantId, scopeTenant: ctx.tenantId };
}

export function registerAdminUnifiedOrdersRoutes(app: Express): void {
  app.get(
    "/api/admin/orders/unified",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const scope = resolveScope(req);
      if (!scope) {
        res.status(403).json({ error: "tenant_context_required" });
        return;
      }
      const { filterTenantId, scopeTenant } = scope;
      const limit = Math.min(Number(req.query.limit ?? 100) || 100, 500);

      // Task #2867 — Kjør alle queries innenfor `withTenantScope` slik at
      // Postgres RLS-policy på orders/customers håndhever isolasjon når
      // RLS_ENFORCED=true. Den manuelle `eq(*.tenantId, …)`-en beholdes
      // som belt-and-suspenders for tabeller som ikke har policy enda
      // (bookings/events/tickets), og hoppes over for superadmin.
      const { productRows, bookingRows, ticketRows } = await withTenantScope(
        scopeTenant,
        async (tx) => {
          const productRows = await tx
            .select()
            .from(orders)
            .where(filterTenantId ? eq(orders.tenantId, filterTenantId) : undefined)
            .orderBy(desc(orders.createdAt))
            .limit(limit);

          const bookingRows = await tx
            .select({ booking: bookings, serviceName: services.name })
            .from(bookings)
            .innerJoin(services, eq(services.id, bookings.serviceId))
            .where(filterTenantId ? eq(bookings.tenantId, filterTenantId) : undefined)
            .orderBy(desc(bookings.createdAt))
            .limit(limit);

          const ticketRows = await tx
            .select({ ticket: tickets, type: ticketTypes, event: events })
            .from(tickets)
            .innerJoin(ticketTypes, eq(ticketTypes.id, tickets.ticketTypeId))
            .innerJoin(events, eq(events.id, tickets.eventId))
            .where(filterTenantId ? eq(events.tenantId, filterTenantId) : undefined)
            .orderBy(desc(tickets.createdAt))
            .limit(limit);

          return { productRows, bookingRows, ticketRows };
        },
      );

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
