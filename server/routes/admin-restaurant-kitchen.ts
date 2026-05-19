// Task #2790 — Admin-API for kjøkken-skjerm.
//
// Endepunkter:
//   GET    /api/admin/restaurant/kitchen?date=YYYY-MM-DD
//   POST   /api/admin/restaurant/kitchen
//   POST   /api/admin/restaurant/kitchen/:id/status   { status }
//   POST   /api/admin/restaurant/kitchen/seed-demo
//
// Tenant-scope-filtrering: bruker `req.tenantContext.tenantId`, faller
// tilbake til første tenant i DB.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, eq, gte, lt } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import {
  restaurantKitchenOrders,
  kitchenOrderItemSchema,
  KITCHEN_ORDER_STATUSES,
  tenants,
  type KitchenOrderStatus,
} from "@shared/schema";
import { restaurantKitchenBus } from "../services/restaurant-kitchen/event-bus";

const TAG = "AdminRestaurantKitchen";

async function resolveTenantId(req: Request): Promise<string | null> {
  const fromCtx = req.tenantContext?.tenantId;
  if (fromCtx) return fromCtx;
  const [t] = await db.select({ id: tenants.id }).from(tenants).orderBy(asc(tenants.createdAt)).limit(1);
  return t?.id ?? null;
}

const statusEnum = z.enum(KITCHEN_ORDER_STATUSES);

const NEXT_STATUS: Record<KitchenOrderStatus, KitchenOrderStatus> = {
  venter: "i_gang",
  i_gang: "klar",
  klar: "servert",
  servert: "servert",
};

const createSchema = z.object({
  bookingId: z.string().optional().nullable(),
  tableLabel: z.string().min(1),
  guests: z.number().int().min(0).max(99).default(0),
  arrivalAt: z.string().min(1),
  items: z.array(kitchenOrderItemSchema).min(1),
  notes: z.string().optional().nullable(),
  frontId: z.string().optional().nullable(),
});

const DEMO_MENU = [
  { id: "m1", name: "Råmarinert kveite", category: "forrett" },
  { id: "m2", name: "Sellerirot-velouté", category: "forrett" },
  { id: "m3", name: "Lammecarré", category: "hovedrett" },
  { id: "m4", name: "Torsk fra Lofoten", category: "hovedrett" },
  { id: "m5", name: "Sopprisotto", category: "hovedrett" },
  { id: "m6", name: "Sjokoladefondant", category: "dessert" },
  { id: "m7", name: "Ostetallerken", category: "dessert" },
  { id: "m9", name: "Vinpakke 3 glass", category: "drikke" },
] as const;

function buildArrival(today: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(":").map((s) => parseInt(s, 10));
  const d = new Date(today);
  d.setHours(h, m, 0, 0);
  return d;
}

function pickMenu(id: string) {
  return DEMO_MENU.find((d) => d.id === id)!;
}

function demoSeed(today: Date) {
  return [
    {
      tableLabel: "3", guests: 4, arrivalAt: buildArrival(today, "18:30"), status: "i_gang" as const,
      items: [
        { ...pickMenu("m1"), quantity: 2 },
        { ...pickMenu("m2"), quantity: 2 },
        { ...pickMenu("m3"), quantity: 2 },
        { ...pickMenu("m4"), quantity: 2, note: "Glutenfri" },
      ],
    },
    {
      tableLabel: "7", guests: 6, arrivalAt: buildArrival(today, "19:00"), status: "venter" as const,
      items: [
        { ...pickMenu("m1"), quantity: 3 },
        { ...pickMenu("m3"), quantity: 3 },
        { ...pickMenu("m5"), quantity: 3 },
        { ...pickMenu("m9"), quantity: 2 },
      ],
    },
    {
      tableLabel: "8", guests: 8, arrivalAt: buildArrival(today, "19:00"), status: "venter" as const,
      items: [
        { ...pickMenu("m2"), quantity: 4 },
        { ...pickMenu("m4"), quantity: 4 },
        { ...pickMenu("m5"), quantity: 4 },
        { ...pickMenu("m6"), quantity: 6 },
      ],
    },
    {
      tableLabel: "5", guests: 4, arrivalAt: buildArrival(today, "19:30"), status: "venter" as const,
      items: [
        { ...pickMenu("m1"), quantity: 2, note: "Uten fennikel" },
        { ...pickMenu("m3"), quantity: 4 },
        { ...pickMenu("m7"), quantity: 2 },
      ],
    },
    {
      tableLabel: "4", guests: 4, arrivalAt: buildArrival(today, "20:00"), status: "venter" as const,
      items: [
        { ...pickMenu("m2"), quantity: 2 },
        { ...pickMenu("m4"), quantity: 4 },
        { ...pickMenu("m6"), quantity: 4 },
      ],
    },
  ];
}

export function registerAdminRestaurantKitchenRoutes(app: Express): void {
  // Hent dagens (eller valgt dato) kjøkken-feed.
  app.get(
    "/api/admin/restaurant/kitchen",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.json({ orders: [] });
      const dateStr = typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : new Date().toISOString().slice(0, 10);
      const dayStart = new Date(`${dateStr}T00:00:00`);
      const dayEnd = new Date(dayStart);
      dayEnd.setDate(dayEnd.getDate() + 1);
      const rows = await db
        .select()
        .from(restaurantKitchenOrders)
        .where(
          and(
            eq(restaurantKitchenOrders.tenantId, tenantId),
            gte(restaurantKitchenOrders.arrivalAt, dayStart),
            lt(restaurantKitchenOrders.arrivalAt, dayEnd),
          ),
        )
        .orderBy(asc(restaurantKitchenOrders.arrivalAt));
      res.json({ orders: rows, date: dateStr });
    }),
  );

  // Opprett en ny kjøkken-ordre manuelt (eller for testing).
  app.post(
    "/api/admin/restaurant/kitchen",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const parsed = createSchema.parse(req.body);
      const [created] = await db
        .insert(restaurantKitchenOrders)
        .values({
          tenantId,
          frontId: parsed.frontId ?? null,
          bookingId: parsed.bookingId ?? null,
          tableLabel: parsed.tableLabel,
          guests: parsed.guests,
          arrivalAt: new Date(parsed.arrivalAt),
          items: parsed.items,
          notes: parsed.notes ?? null,
        })
        .returning();
      restaurantKitchenBus.publish({
        kind: "kitchen.order.created",
        tenantId,
        orderId: created.id,
        payload: { tableLabel: created.tableLabel, status: created.status },
      });
      res.json({ order: created });
    }),
  );

  // Oppdater status (eller avanser ett steg hvis ingen status sendes).
  app.post(
    "/api/admin/restaurant/kitchen/:id/status",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const [existing] = await db
        .select()
        .from(restaurantKitchenOrders)
        .where(
          and(
            eq(restaurantKitchenOrders.id, req.params.id),
            eq(restaurantKitchenOrders.tenantId, tenantId),
          ),
        );
      if (!existing) return res.status(404).json({ error: "not_found" });
      const desired = req.body?.status
        ? statusEnum.parse(req.body.status)
        : NEXT_STATUS[existing.status as KitchenOrderStatus];
      const [updated] = await db
        .update(restaurantKitchenOrders)
        .set({ status: desired, updatedAt: new Date() })
        .where(eq(restaurantKitchenOrders.id, existing.id))
        .returning();
      restaurantKitchenBus.publish({
        kind: "kitchen.order.updated",
        tenantId,
        orderId: updated.id,
        payload: { status: updated.status, tableLabel: updated.tableLabel },
      });
      res.json({ order: updated });
    }),
  );

  // Seed demo-data for dagens dato (idempotent for samme bord+tid).
  app.post(
    "/api/admin/restaurant/kitchen/seed-demo",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = await resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant" });
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const seeds = demoSeed(today);
      let inserted = 0;
      for (const s of seeds) {
        const [existing] = await db
          .select({ id: restaurantKitchenOrders.id })
          .from(restaurantKitchenOrders)
          .where(
            and(
              eq(restaurantKitchenOrders.tenantId, tenantId),
              eq(restaurantKitchenOrders.tableLabel, s.tableLabel),
              eq(restaurantKitchenOrders.arrivalAt, s.arrivalAt),
            ),
          );
        if (existing) continue;
        const [created] = await db
          .insert(restaurantKitchenOrders)
          .values({
            tenantId,
            tableLabel: s.tableLabel,
            guests: s.guests,
            arrivalAt: s.arrivalAt,
            status: s.status,
            items: s.items,
          })
          .returning();
        restaurantKitchenBus.publish({
          kind: "kitchen.order.created",
          tenantId,
          orderId: created.id,
          payload: { tableLabel: created.tableLabel, status: created.status },
        });
        inserted += 1;
      }
      logger.info(TAG, `seed-demo ferdig (tenant=${tenantId}, inserted=${inserted})`);
      res.json({ inserted });
    }),
  );
}
