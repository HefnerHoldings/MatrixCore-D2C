// Task #2788 — Admin-API for restaurant sal-plan (dining layouts + bord).
//
// Endepunkter:
//   GET    /api/admin/booking/dining/layouts
//   POST   /api/admin/booking/dining/layouts
//   GET    /api/admin/booking/dining/layouts/:id
//   PUT    /api/admin/booking/dining/layouts/:id
//   DELETE /api/admin/booking/dining/layouts/:id
//
//   POST   /api/admin/booking/dining/layouts/:id/tables
//   PUT    /api/admin/booking/dining/tables/:id
//   DELETE /api/admin/booking/dining/tables/:id
//
//   GET    /api/admin/booking/dining/tables/availability
//          ?layoutId=&from=ISO&to=ISO&minSeats=
//
// Tenant-scope: bruker `req.tenantContext.tenantId` med fallback til
// første tenant (samme mønster som admin-booking.ts).

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import {
  diningLayouts,
  diningTables,
  insertDiningLayoutSchema,
  insertDiningTableSchema,
  tenants,
} from "@shared/schema";
import { findFreeDiningTables } from "../services/booking/availability";

async function resolveTenantId(req: Request): Promise<string | null> {
  const fromCtx = req.tenantContext?.tenantId;
  if (fromCtx) return fromCtx;
  const [t] = await db
    .select({ id: tenants.id })
    .from(tenants)
    .orderBy(asc(tenants.createdAt))
    .limit(1);
  return t?.id ?? null;
}

async function assertLayoutTenant(id: string, tenantId: string): Promise<boolean> {
  const [r] = await db
    .select({ id: diningLayouts.id })
    .from(diningLayouts)
    .where(and(eq(diningLayouts.id, id), eq(diningLayouts.tenantId, tenantId)));
  return !!r;
}

async function assertTableTenant(id: string, tenantId: string): Promise<boolean> {
  const [r] = await db
    .select({ id: diningTables.id })
    .from(diningTables)
    .where(and(eq(diningTables.id, id), eq(diningTables.tenantId, tenantId)));
  return !!r;
}

const layoutCreateSchema = insertDiningLayoutSchema.omit({ tenantId: true });
const layoutPatchSchema = insertDiningLayoutSchema
  .partial()
  .omit({ tenantId: true });

const tableCreateSchema = insertDiningTableSchema.omit({
  tenantId: true,
  layoutId: true,
});
const tablePatchSchema = insertDiningTableSchema
  .partial()
  .omit({ tenantId: true, layoutId: true });

export function registerAdminBookingDiningRoutes(app: Express): void {
  // ---------------- Layouts ------------------------------------------
  app.get(
    "/api/admin/booking/dining/layouts",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.json({ layouts: [] });
      const rows = await db
        .select()
        .from(diningLayouts)
        .where(eq(diningLayouts.tenantId, tenantId))
        .orderBy(asc(diningLayouts.name));
      const ids = rows.map((r) => r.id);
      const tables = ids.length
        ? await db
            .select()
            .from(diningTables)
            .where(inArray(diningTables.layoutId, ids))
            .orderBy(asc(diningTables.name))
        : [];
      res.json({
        layouts: rows.map((l) => ({
          ...l,
          tables: tables.filter((t) => t.layoutId === l.id),
        })),
      });
    }),
  );

  app.post(
    "/api/admin/booking/dining/layouts",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const parsed = layoutCreateSchema.parse(req.body);
      const [created] = await db
        .insert(diningLayouts)
        .values({ ...parsed, tenantId })
        .returning();
      res.json({ layout: created });
    }),
  );

  app.get(
    "/api/admin/booking/dining/layouts/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertLayoutTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const [layout] = await db
        .select()
        .from(diningLayouts)
        .where(eq(diningLayouts.id, req.params.id));
      const tables = await db
        .select()
        .from(diningTables)
        .where(eq(diningTables.layoutId, req.params.id))
        .orderBy(asc(diningTables.name));
      res.json({ layout: { ...layout, tables } });
    }),
  );

  app.put(
    "/api/admin/booking/dining/layouts/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertLayoutTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const patch = layoutPatchSchema.parse(req.body);
      const [updated] = await db
        .update(diningLayouts)
        .set({ ...patch, updatedAt: new Date() })
        .where(
          and(
            eq(diningLayouts.id, req.params.id),
            eq(diningLayouts.tenantId, tenantId),
          ),
        )
        .returning();
      res.json({ layout: updated });
    }),
  );

  app.delete(
    "/api/admin/booking/dining/layouts/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertLayoutTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      await db
        .delete(diningLayouts)
        .where(
          and(
            eq(diningLayouts.id, req.params.id),
            eq(diningLayouts.tenantId, tenantId),
          ),
        );
      res.json({ ok: true });
    }),
  );

  // ---------------- Tables -------------------------------------------
  app.post(
    "/api/admin/booking/dining/layouts/:id/tables",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertLayoutTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "layout_not_found" });
      }
      const parsed = tableCreateSchema.parse(req.body);
      const [created] = await db
        .insert(diningTables)
        .values({ ...parsed, tenantId, layoutId: req.params.id })
        .returning();
      res.json({ table: created });
    }),
  );

  app.put(
    "/api/admin/booking/dining/tables/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertTableTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      const patch = tablePatchSchema.parse(req.body);
      const [updated] = await db
        .update(diningTables)
        .set({ ...patch, updatedAt: new Date() })
        .where(
          and(
            eq(diningTables.id, req.params.id),
            eq(diningTables.tenantId, tenantId),
          ),
        )
        .returning();
      res.json({ table: updated });
    }),
  );

  app.delete(
    "/api/admin/booking/dining/tables/:id",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId || !(await assertTableTenant(req.params.id, tenantId))) {
        return res.status(404).json({ error: "not_found" });
      }
      await db
        .delete(diningTables)
        .where(
          and(
            eq(diningTables.id, req.params.id),
            eq(diningTables.tenantId, tenantId),
          ),
        );
      res.json({ ok: true });
    }),
  );

  // ---------------- Bord-tilgjengelighet -----------------------------
  const availabilityQuerySchema = z.object({
    layoutId: z.string().optional(),
    from: z.string().min(1),
    to: z.string().min(1),
    minSeats: z.coerce.number().int().min(1).max(50).optional(),
  });

  app.get(
    "/api/admin/booking/dining/tables/availability",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const parsed = availabilityQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ error: "invalid_query", details: parsed.error.flatten() });
      }
      const startsAt = new Date(parsed.data.from);
      const endsAt = new Date(parsed.data.to);
      if (isNaN(startsAt.getTime()) || isNaN(endsAt.getTime()) || endsAt <= startsAt) {
        return res.status(400).json({ error: "invalid_time_range" });
      }
      const free = await findFreeDiningTables({
        tenantId,
        layoutId: parsed.data.layoutId,
        startsAt,
        endsAt,
        minSeats: parsed.data.minSeats,
      });
      res.json({ tables: free });
    }),
  );
}
