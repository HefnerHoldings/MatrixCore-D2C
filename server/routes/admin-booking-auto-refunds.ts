// Task #2616 — Admin-API for revisjon av auto-refusjoner.
//
// Endepunkter:
//   GET /api/admin/booking/auto-refunds?from=&to=&status=&service=&frontId=&tenantId=&limit=
//
// Returnerer paginert liste + telleverk per service/event-kind/status slik
// at drift kan se hvor ofte auto-refusjoner skjer, hvilke tjenester/events
// som feiler mest, og om noen refusjoner selv feilet og krever manuell
// oppfølging.

import type { Express, Request, Response } from "express";
import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { bookingAutoRefunds, services, events, tenants } from "@shared/schema";

const REFUND_STATUSES = new Set([
  "refunded",
  "intent_cancelled",
  "not_charged",
  "stripe_error",
  "stripe_not_configured",
]);

const SERVICES = new Set(["booking", "ticket", "unknown"]);

function parseDate(input: unknown): Date | null {
  if (typeof input !== "string" || !input) return null;
  const d = new Date(input);
  return isNaN(d.getTime()) ? null : d;
}

async function resolveTenantId(req: Request): Promise<string | null> {
  const fromCtx = req.tenantContext?.tenantId;
  if (fromCtx) return fromCtx;
  return null;
}

export function registerAdminBookingAutoRefundsRoutes(app: Express): void {
  app.get(
    "/api/admin/booking/auto-refunds",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);
      const from = parseDate(req.query.from);
      const to = parseDate(req.query.to);
      const status = typeof req.query.status === "string" && REFUND_STATUSES.has(req.query.status)
        ? req.query.status
        : null;
      const service = typeof req.query.service === "string" && SERVICES.has(req.query.service)
        ? req.query.service
        : null;
      const frontFilter = typeof req.query.frontId === "string" && req.query.frontId
        ? req.query.frontId
        : null;
      // Tenant-scope: super-admin kan eksplisitt sette tenantId-filter eller
      // be om "alle" via ?tenantId=all. Vanlig admin er låst til sin egen
      // tenant via tenantContext.
      const isSuper = req.session?.role === "superadmin";
      const requestedTenant = typeof req.query.tenantId === "string" ? req.query.tenantId : null;
      let tenantFilter: string | null = null;
      if (isSuper) {
        tenantFilter = requestedTenant && requestedTenant !== "all" ? requestedTenant : null;
      } else {
        tenantFilter = await resolveTenantId(req);
        if (!tenantFilter) {
          return res.json({
            rows: [],
            counts: { total: 0, byStatus: {}, byService: {}, byEventKind: {}, byResource: [] },
            tenants: [],
          });
        }
      }

      const where = and(
        tenantFilter ? eq(bookingAutoRefunds.tenantId, tenantFilter) : undefined,
        frontFilter ? eq(bookingAutoRefunds.frontId, frontFilter) : undefined,
        status ? eq(bookingAutoRefunds.refundStatus, status) : undefined,
        service ? eq(bookingAutoRefunds.service, service) : undefined,
        from ? gte(bookingAutoRefunds.createdAt, from) : undefined,
        to ? lte(bookingAutoRefunds.createdAt, to) : undefined,
      );

      const rows = await db
        .select()
        .from(bookingAutoRefunds)
        .where(where)
        .orderBy(desc(bookingAutoRefunds.createdAt))
        .limit(limit);

      // Berik med tjeneste-/event-navn for å gjøre UI lesbart uten et til
      // round-trip pr rad.
      const serviceIds = Array.from(
        new Set(rows.filter((r) => r.service === "booking" && r.resourceId).map((r) => r.resourceId as string)),
      );
      const eventIds = Array.from(
        new Set(rows.filter((r) => r.service === "ticket" && r.resourceId).map((r) => r.resourceId as string)),
      );
      const svcRows = serviceIds.length
        ? await db.select({ id: services.id, name: services.name }).from(services)
            .where(inArray(services.id, serviceIds))
        : [];
      const evRows = eventIds.length
        ? await db.select({ id: events.id, name: events.name }).from(events)
            .where(inArray(events.id, eventIds))
        : [];
      const nameMap = new Map<string, string>();
      svcRows.forEach((r) => nameMap.set(r.id, r.name));
      evRows.forEach((r) => nameMap.set(r.id, r.name));

      // Telleverk over filtrert set — gjør det enkelt å se "hvilke
      // events/tjenester feiler oftest" og "hvor mange refusjoner feilet
      // og må håndteres manuelt".
      const byStatus: Record<string, number> = {};
      const byService: Record<string, number> = {};
      const byEventKind: Record<string, number> = {};
      const byResourceMap = new Map<string, { resourceId: string; service: string; name: string; count: number }>();
      rows.forEach((r) => {
        byStatus[r.refundStatus] = (byStatus[r.refundStatus] ?? 0) + 1;
        byService[r.service] = (byService[r.service] ?? 0) + 1;
        byEventKind[r.eventKind] = (byEventKind[r.eventKind] ?? 0) + 1;
        if (r.resourceId) {
          const key = `${r.service}:${r.resourceId}`;
          const cur = byResourceMap.get(key);
          if (cur) {
            cur.count += 1;
          } else {
            byResourceMap.set(key, {
              resourceId: r.resourceId,
              service: r.service,
              name: nameMap.get(r.resourceId) ?? r.resourceId,
              count: 1,
            });
          }
        }
      });
      const byResource = Array.from(byResourceMap.values()).sort((a, b) => b.count - a.count).slice(0, 20);

      // Tenant-velger for super-admin.
      const tenantList = isSuper
        ? await db.select({ id: tenants.id, name: tenants.name }).from(tenants).orderBy(tenants.name)
        : [];

      res.json({
        rows: rows.map((r) => ({
          ...r,
          resourceName: r.resourceId ? nameMap.get(r.resourceId) ?? null : null,
        })),
        counts: {
          total: rows.length,
          byStatus,
          byService,
          byEventKind,
          byResource,
        },
        tenants: tenantList,
        filters: {
          isSuper,
          tenantFilter,
          frontFilter,
          status,
          service,
          from: from?.toISOString() ?? null,
          to: to?.toISOString() ?? null,
        },
      });
    }),
  );
}
