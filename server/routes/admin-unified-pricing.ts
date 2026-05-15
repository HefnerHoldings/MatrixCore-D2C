// Task #2411 — Unified prislister-admin (Steg 6 fra Task #2375).
//
// CRUD for `unified_price_lists` + items + assignments. Erstatter de
// to gamle endepunktene `/api/admin/sales/price-lists` og
// `/api/admin/b2b/price-lists` ved å eksponere én felles modell som
// dekker B2C, B2B, abonnement, kampanje og wholesale-cross-org.
//
// I tillegg: per-linje pricing-rules-evaluering (mustBlock/hasWarn) for
// linjer som har en konkret `productId`, slik at admin ser advarsler
// uten å gå inn i hver enkelt prisliste.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, eq, desc, sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  unifiedPriceLists,
  unifiedPriceListItems,
  unifiedPriceListAssignments,
  insertUnifiedPriceListSchema,
  insertUnifiedPriceListItemSchema,
  insertUnifiedPriceListAssignmentSchema,
  UNIFIED_PRICE_LIST_CHANNELS,
  PROFIT_CHANNELS,
  FULFILLMENT_METHODS,
  customers,
  businessAccounts,
  organizations,
  brands,
} from "@shared/schema";
import { ensureUnifiedPricingTables } from "../services/profit-engine/ensure-unified-pricing";
import { evaluatePricingRules, summarizePricingRules } from "../services/profit-engine";

function tenantIdFor(req: Request): string {
  const ctx = (req as Request & { tenantContext?: { tenantId?: string } }).tenantContext;
  return ctx?.tenantId ?? req.session?.tenantId ?? "default";
}

function bad(res: Response, status: number, error: string, details?: unknown) {
  return res.status(status).json({ error, details });
}

async function listBelongsToTenant(id: string, tenantId: string): Promise<boolean> {
  const rows = await db.select({ id: unifiedPriceLists.id, tenantId: unifiedPriceLists.tenantId })
    .from(unifiedPriceLists).where(eq(unifiedPriceLists.id, id)).limit(1);
  if (rows.length === 0) return false;
  const t = rows[0].tenantId;
  return t == null || t === tenantId;
}

async function itemListId(itemId: string): Promise<string | null> {
  const rows = await db.select({ priceListId: unifiedPriceListItems.priceListId })
    .from(unifiedPriceListItems).where(eq(unifiedPriceListItems.id, itemId)).limit(1);
  return rows[0]?.priceListId ?? null;
}

async function assignmentListId(assignmentId: string): Promise<string | null> {
  const rows = await db.select({ priceListId: unifiedPriceListAssignments.priceListId })
    .from(unifiedPriceListAssignments).where(eq(unifiedPriceListAssignments.id, assignmentId)).limit(1);
  return rows[0]?.priceListId ?? null;
}

const createListSchema = insertUnifiedPriceListSchema.extend({
  channel: z.enum(UNIFIED_PRICE_LIST_CHANNELS),
}).omit({ tenantId: true, createdBy: true });

const updateListSchema = createListSchema.partial();

const itemSchema = insertUnifiedPriceListItemSchema.omit({ priceListId: true }).extend({
  fulfillmentMethod: z.enum(FULFILLMENT_METHODS).default("all"),
});

const assignmentSchema = insertUnifiedPriceListAssignmentSchema.omit({ priceListId: true });

export function registerAdminUnifiedPricingRoutes(app: Express) {
  ensureUnifiedPricingTables().catch((err) =>
    logger.warn("[admin-unified-pricing/ensure] " + (err as Error).message),
  );

  // ---------------- LISTS ----------------
  app.get("/api/admin/unified-pricing/lists", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    try {
      const rows = await db
        .select()
        .from(unifiedPriceLists)
        .where(sql`${unifiedPriceLists.tenantId} = ${tenantId} OR ${unifiedPriceLists.tenantId} IS NULL`)
        .orderBy(desc(unifiedPriceLists.createdAt));

      const ids = rows.map((r) => r.id);
      const counts = ids.length === 0 ? [] : await db.execute(sql`
        SELECT pl.id,
          (SELECT COUNT(*)::int FROM unified_price_list_items WHERE price_list_id = pl.id) AS item_count,
          (SELECT COUNT(*)::int FROM unified_price_list_assignments WHERE price_list_id = pl.id) AS assignment_count
        FROM unified_price_lists pl
        WHERE pl.id IN (${sql.join(ids.map((i) => sql`${i}`), sql`,`)})
      `);
      type CountRow = { id: string; item_count: number; assignment_count: number };
      const map = new Map<string, { itemCount: number; assignmentCount: number }>();
      for (const r of (counts as { rows: CountRow[] }).rows ?? []) {
        map.set(r.id, { itemCount: Number(r.item_count) || 0, assignmentCount: Number(r.assignment_count) || 0 });
      }

      // Slå opp navn på org/brand for visning.
      const orgIds = Array.from(new Set(rows.map((r) => r.organizationId).filter(Boolean) as string[]));
      const brandIds = Array.from(new Set(rows.map((r) => r.brandId).filter(Boolean) as string[]));
      const orgRows = orgIds.length === 0 ? [] : await db.select({ id: organizations.id, name: organizations.name }).from(organizations).where(sql`${organizations.id} IN (${sql.join(orgIds.map((i) => sql`${i}`), sql`,`)})`);
      const brandRows = brandIds.length === 0 ? [] : await db.select({ id: brands.id, name: brands.name }).from(brands).where(sql`${brands.id} IN (${sql.join(brandIds.map((i) => sql`${i}`), sql`,`)})`);
      const orgMap = new Map(orgRows.map((o) => [o.id, o.name]));
      const brandMap = new Map(brandRows.map((b) => [b.id, b.name]));

      res.json({
        lists: rows.map((r) => ({
          ...r,
          itemCount: map.get(r.id)?.itemCount ?? 0,
          assignmentCount: map.get(r.id)?.assignmentCount ?? 0,
          organizationName: r.organizationId ? orgMap.get(r.organizationId) ?? null : null,
          brandName: r.brandId ? brandMap.get(r.brandId) ?? null : null,
        })),
      });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  app.post("/api/admin/unified-pricing/lists", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const parsed = createListSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const session = req.session as { userId?: string } | undefined;
    try {
      const [row] = await db.insert(unifiedPriceLists).values({
        ...parsed.data,
        tenantId,
        createdBy: session?.userId ?? null,
      }).returning();
      res.status(201).json({ list: row });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  app.patch("/api/admin/unified-pricing/lists/:id", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await listBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    const parsed = updateListSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const [row] = await db.update(unifiedPriceLists)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(unifiedPriceLists.id, req.params.id))
        .returning();
      res.json({ list: row });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  app.delete("/api/admin/unified-pricing/lists/:id", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await listBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    try {
      await db.delete(unifiedPriceLists).where(eq(unifiedPriceLists.id, req.params.id));
      res.status(204).end();
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  // ---------------- DETAIL (items + assignments + pricing-rules) ----------------
  app.get("/api/admin/unified-pricing/lists/:id", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await listBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    try {
      const [list] = await db.select().from(unifiedPriceLists).where(eq(unifiedPriceLists.id, req.params.id));
      const items = await db.select().from(unifiedPriceListItems).where(eq(unifiedPriceListItems.priceListId, req.params.id));
      const assignments = await db.select().from(unifiedPriceListAssignments).where(eq(unifiedPriceListAssignments.priceListId, req.params.id));

      // Resolve customer/business account display names for assignments.
      const customerIds = Array.from(new Set(assignments.map((a) => a.customerId).filter(Boolean) as string[]));
      const accountIds = Array.from(new Set(assignments.map((a) => a.businessAccountId).filter(Boolean) as string[]));
      const custRows = customerIds.length === 0 ? [] : await db.select({
        id: customers.id, firstName: customers.firstName, lastName: customers.lastName,
        email: customers.email, companyName: customers.companyName,
      }).from(customers).where(sql`${customers.id} IN (${sql.join(customerIds.map((i) => sql`${i}`), sql`,`)})`);
      const acctRows = accountIds.length === 0 ? [] : await db.select({
        id: businessAccounts.id, companyName: businessAccounts.companyName, orgNumber: businessAccounts.orgNumber,
      }).from(businessAccounts).where(sql`${businessAccounts.id} IN (${sql.join(accountIds.map((i) => sql`${i}`), sql`,`)})`);
      const custMap = new Map(custRows.map((c) => [c.id, c]));
      const acctMap = new Map(acctRows.map((a) => [a.id, a]));

      // Pricing-rules pr. linje (kun for items med productId — ellers
      // har vi ingen kontekst å evaluere mot).
      // Channel matcher unified.list.channel; "all"/"campaign"/"wholesale_cross_org"
      // kollapses ned til en eksisterende ProfitChannel hvis nødvendig.
      const channel = (() => {
        const c = list?.channel;
        if (c === "all" || !c) return "b2c";
        return c as (typeof PROFIT_CHANNELS)[number];
      })();

      const itemsWithRules = await Promise.all(items.map(async (it) => {
        if (!it.productId) return { ...it, pricingRules: null };
        try {
          const evals = await evaluatePricingRules(it.productId, {
            channel: channel === "all" ? "b2c" : channel,
            fulfillmentMethod: (it.fulfillmentMethod ?? "all") as (typeof FULFILLMENT_METHODS)[number],
            cycleIndex: it.cycleIndexMin ?? undefined,
          }, it.priceOre);
          return { ...it, pricingRules: summarizePricingRules(evals) };
        } catch {
          return { ...it, pricingRules: null };
        }
      }));

      res.json({
        list,
        items: itemsWithRules,
        assignments: assignments.map((a) => {
          const c = a.customerId ? custMap.get(a.customerId) : null;
          const acct = a.businessAccountId ? acctMap.get(a.businessAccountId) : null;
          return {
            ...a,
            customerLabel: c
              ? (c.companyName ?? (`${c.firstName ?? ""} ${c.lastName ?? ""}`.trim() || c.email))
              : null,
            businessAccountLabel: acct ? `${acct.companyName} (${acct.orgNumber ?? "—"})` : null,
          };
        }),
      });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  // ---------------- ITEMS ----------------
  app.post("/api/admin/unified-pricing/lists/:id/items", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await listBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    const parsed = itemSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    if (!parsed.data.productId && !parsed.data.productSlug && !parsed.data.sku) {
      return bad(res, 400, "Linjen må ha enten productId, productSlug eller sku");
    }
    try {
      const [row] = await db.insert(unifiedPriceListItems).values({
        ...parsed.data,
        priceListId: req.params.id,
      }).returning();
      res.status(201).json({ item: row });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  app.patch("/api/admin/unified-pricing/items/:id", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const listId = await itemListId(req.params.id);
    if (!listId || !(await listBelongsToTenant(listId, tenantId))) return bad(res, 404, "Ikke funnet");
    const parsed = itemSchema.partial().safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const [row] = await db.update(unifiedPriceListItems)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(unifiedPriceListItems.id, req.params.id))
        .returning();
      res.json({ item: row });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  app.delete("/api/admin/unified-pricing/items/:id", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const listId = await itemListId(req.params.id);
    if (!listId || !(await listBelongsToTenant(listId, tenantId))) return bad(res, 404, "Ikke funnet");
    try {
      await db.delete(unifiedPriceListItems).where(eq(unifiedPriceListItems.id, req.params.id));
      res.status(204).end();
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  // ---------------- ASSIGNMENTS ----------------
  app.post("/api/admin/unified-pricing/lists/:id/assignments", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    if (!(await listBelongsToTenant(req.params.id, tenantId))) return bad(res, 404, "Ikke funnet");
    const parsed = assignmentSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    if (!parsed.data.customerId && !parsed.data.businessAccountId && !parsed.data.segmentKey && !parsed.data.orgNumber) {
      return bad(res, 400, "Tildeling må ha enten customerId, businessAccountId, segmentKey eller orgNumber");
    }
    try {
      const [row] = await db.insert(unifiedPriceListAssignments).values({
        ...parsed.data,
        priceListId: req.params.id,
      }).returning();
      res.status(201).json({ assignment: row });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  app.delete("/api/admin/unified-pricing/assignments/:id", requireAdmin, async (req, res) => {
    const tenantId = tenantIdFor(req);
    const listId = await assignmentListId(req.params.id);
    if (!listId || !(await listBelongsToTenant(listId, tenantId))) return bad(res, 404, "Ikke funnet");
    try {
      await db.delete(unifiedPriceListAssignments).where(eq(unifiedPriceListAssignments.id, req.params.id));
      res.status(204).end();
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });
}
