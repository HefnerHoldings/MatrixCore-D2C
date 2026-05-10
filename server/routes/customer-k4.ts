// Task #1986 — Kunder K-4: B2B-kontakter, AR-aging, AI-insights,
// Journey Map, A/B-rapport, look-alike-segment.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { computeArAging } from "../services/customer-ar-aging";
import { generateAndCacheInsight, getCachedInsight } from "../services/customer-ai-insights";
import { buildJourneyMap } from "../services/customer-journey-map";
import { findLookalikesForSegment, findLookalikes } from "../services/customer-lookalike";
import {
  insertCustomerContactSchema,
  CONTACT_PORTAL_ROLES,
} from "@shared/schema/customer-extras";

export function registerCustomerK4Routes(app: Express) {
  // ===== B2B-kontaktpersoner =====
  app.get("/api/admin/customers/:id/contacts", requireAdmin, async (req: Request, res: Response) => {
    try {
      const rows = (await db.execute(sql`
        SELECT * FROM customer_contacts
        WHERE parent_customer_id = ${req.params.id}
        ORDER BY is_primary DESC, created_at ASC
      `)).rows;
      res.json({ contacts: rows });
    } catch (error) {
      logger.error("CustomerK4", "List contacts feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kontakter" });
    }
  });

  app.post("/api/admin/customers/:id/contacts", requireAdmin, async (req: Request, res: Response) => {
    try {
      const parsed = insertCustomerContactSchema.parse({
        ...req.body,
        parentCustomerId: req.params.id,
      });
      const inserted = (await db.execute(sql`
        INSERT INTO customer_contacts
          (parent_customer_id, linked_customer_id, first_name, last_name, email, phone,
           title, portal_role, order_approval_limit_ore, is_primary, is_active)
        VALUES
          (${parsed.parentCustomerId}, ${parsed.linkedCustomerId ?? null},
           ${parsed.firstName ?? null}, ${parsed.lastName ?? null},
           ${parsed.email ?? null}, ${parsed.phone ?? null},
           ${parsed.title ?? null}, ${parsed.portalRole},
           ${parsed.orderApprovalLimitOre ?? null},
           ${parsed.isPrimary ?? false}, ${parsed.isActive ?? true})
        RETURNING *
      `)).rows[0];
      res.json({ contact: inserted });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig input", details: error.flatten() });
      }
      logger.error("CustomerK4", "Create contact feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette kontakt" });
    }
  });

  app.patch("/api/admin/customers/:id/contacts/:contactId", requireAdmin, async (req: Request, res: Response) => {
    try {
      const patchSchema = insertCustomerContactSchema.partial().omit({ parentCustomerId: true });
      const patch = patchSchema.parse(req.body);
      // Per-felt UPDATE via COALESCE-trikk: NULL i input = behold gammel verdi.
      const has = (k: keyof typeof patch) => Object.prototype.hasOwnProperty.call(patch, k);
      const result = (await db.execute(sql`
        UPDATE customer_contacts SET
          first_name = ${has("firstName") ? (patch.firstName ?? null) : sql`first_name`},
          last_name = ${has("lastName") ? (patch.lastName ?? null) : sql`last_name`},
          email = ${has("email") ? (patch.email ?? null) : sql`email`},
          phone = ${has("phone") ? (patch.phone ?? null) : sql`phone`},
          title = ${has("title") ? (patch.title ?? null) : sql`title`},
          portal_role = ${has("portalRole") ? (patch.portalRole ?? "viewer") : sql`portal_role`},
          order_approval_limit_ore = ${has("orderApprovalLimitOre") ? (patch.orderApprovalLimitOre ?? null) : sql`order_approval_limit_ore`},
          is_primary = ${has("isPrimary") ? !!patch.isPrimary : sql`is_primary`},
          is_active = ${has("isActive") ? !!patch.isActive : sql`is_active`},
          linked_customer_id = ${has("linkedCustomerId") ? (patch.linkedCustomerId ?? null) : sql`linked_customer_id`},
          updated_at = NOW()
        WHERE id = ${req.params.contactId} AND parent_customer_id = ${req.params.id}
        RETURNING *
      `)).rows[0];
      if (!result) return res.status(404).json({ error: "Kontakt ikke funnet" });
      res.json({ contact: result });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig input", details: error.flatten() });
      }
      logger.error("CustomerK4", "Patch contact feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere kontakt" });
    }
  });

  app.delete("/api/admin/customers/:id/contacts/:contactId", requireAdmin, async (req: Request, res: Response) => {
    try {
      await db.execute(sql`
        DELETE FROM customer_contacts
        WHERE id = ${req.params.contactId} AND parent_customer_id = ${req.params.id}
      `);
      res.json({ ok: true });
    } catch (error) {
      logger.error("CustomerK4", "Delete contact feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette kontakt" });
    }
  });

  // ===== AR-aging =====
  app.get("/api/admin/customers/:id/ar-aging", requireAdmin, async (req: Request, res: Response) => {
    try {
      const result = await computeArAging(req.params.id);
      res.json(result);
    } catch (error) {
      logger.error("CustomerK4", "AR-aging feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke beregne AR-aging" });
    }
  });

  // ===== Bedrifts-hierarki (parent + children via org-nr) =====
  app.get("/api/admin/customers/:id/hierarchy", requireAdmin, async (req: Request, res: Response) => {
    try {
      const rootRows = (await db.execute(sql`
        SELECT id, company_name, org_number, customer_type, total_revenue, total_orders
        FROM customers WHERE id = ${req.params.id}
      `)).rows as Array<any>;
      const root = rootRows[0];
      if (!root) return res.status(404).json({ error: "Kunde ikke funnet" });

      // Søsken/barn = andre B2B-kunder med samme første 6 siffer av org.nr
      // (forenkling — i ekte produksjon bruker man Brønnøysund-data).
      let related: any[] = [];
      if (root.org_number && root.org_number.length >= 6) {
        const prefix = String(root.org_number).slice(0, 6);
        related = (await db.execute(sql`
          SELECT id, company_name, org_number, total_revenue, total_orders
          FROM customers
          WHERE customer_type = 'b2b' AND id != ${root.id}
            AND org_number IS NOT NULL
            AND substring(org_number from 1 for 6) = ${prefix}
          LIMIT 20
        `)).rows;
      }

      // Prisliste-info
      let priceList: any = null;
      const plRows = (await db.execute(sql`
        SELECT pl.id, pl.name, pl.currency, pl.default_discount_pct, pl.is_active
        FROM customers c
        LEFT JOIN price_lists pl ON pl.id = c.price_list_id
        WHERE c.id = ${root.id}
      `).catch(() => ({ rows: [] }))).rows as Array<any>;
      if (plRows[0]?.id) priceList = plRows[0];

      res.json({ root, related, priceList });
    } catch (error) {
      logger.error("CustomerK4", "Hierarchy feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente hierarki" });
    }
  });

  // ===== Journey Map =====
  app.get("/api/admin/customers/:id/journey-map", requireAdmin, async (req: Request, res: Response) => {
    try {
      const days = Math.max(1, Math.min(720, parseInt(String(req.query.days ?? "365"), 10) || 365));
      const map = await buildJourneyMap(req.params.id, days);
      res.json(map);
    } catch (error) {
      logger.error("CustomerK4", "Journey-map feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke bygge journey-map" });
    }
  });

  // ===== AI Customer Insights =====
  app.get("/api/admin/customers/:id/ai-insights", requireAdmin, async (req: Request, res: Response) => {
    try {
      const cached = await getCachedInsight(req.params.id);
      res.json({ insight: cached });
    } catch (error) {
      logger.error("CustomerK4", "Get AI-insight feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente AI-innsikt" });
    }
  });

  app.post("/api/admin/customers/:id/ai-insights/regenerate", requireAdmin, async (req: Request, res: Response) => {
    try {
      const insight = await generateAndCacheInsight(req.params.id, { force: true });
      if (!insight) return res.status(404).json({ error: "Kunde ikke funnet" });
      res.json({ insight });
    } catch (error) {
      logger.error("CustomerK4", "Regenerate AI-insight feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke regenerere AI-innsikt" });
    }
  });

  // ===== A/B-test-rapport pr. kunde =====
  app.get("/api/admin/customers/:id/ab-report", requireAdmin, async (req: Request, res: Response) => {
    try {
      // Bygger på orders.visitor_id → ab_test_impressions.visitor_id.
      const rows = (await db.execute(sql`
        WITH cust_visitors AS (
          SELECT DISTINCT visitor_id FROM orders
          WHERE customer_id = ${req.params.id} AND visitor_id IS NOT NULL
        )
        SELECT t.id AS test_id, t.name, t.page, t.element, t.status,
               t.winner_variant, i.variant, i.converted, i.created_at,
               i.visitor_id
        FROM ab_test_impressions i
        JOIN ab_tests t ON t.id = i.test_id
        WHERE i.visitor_id IN (SELECT visitor_id FROM cust_visitors)
        ORDER BY i.created_at DESC
        LIMIT 200
      `).catch(() => ({ rows: [] }))).rows as Array<any>;

      // Aggregér per test+variant
      const byTest = new Map<string, any>();
      for (const r of rows) {
        if (!byTest.has(r.test_id)) {
          byTest.set(r.test_id, {
            testId: r.test_id, name: r.name, page: r.page, element: r.element,
            status: r.status, winnerVariant: r.winner_variant,
            variants: new Map<string, { impressions: number; conversions: number; lastSeen: string }>(),
          });
        }
        const t = byTest.get(r.test_id);
        const v = t.variants.get(r.variant) ?? { impressions: 0, conversions: 0, lastSeen: r.created_at };
        v.impressions += 1;
        if (r.converted) v.conversions += 1;
        if (new Date(r.created_at) > new Date(v.lastSeen)) v.lastSeen = r.created_at;
        t.variants.set(r.variant, v);
      }
      const tests = Array.from(byTest.values()).map((t) => ({
        ...t,
        variants: Array.from(t.variants.entries()).map(([variant, stats]: [string, any]) => ({
          variant, ...stats,
          conversionRate: stats.impressions > 0 ? stats.conversions / stats.impressions : 0,
        })),
      }));
      res.json({ tests });
    } catch (error) {
      logger.error("CustomerK4", "A/B-rapport feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente A/B-rapport" });
    }
  });

  // ===== Look-alike for segment =====
  app.get("/api/admin/segments/:id/lookalike", requireAdmin, async (req: Request, res: Response) => {
    try {
      const topN = Math.max(5, Math.min(500, parseInt(String(req.query.limit ?? "50"), 10) || 50));
      const matches = await findLookalikesForSegment(req.params.id, topN);
      res.json({ matches });
    } catch (error) {
      logger.error("CustomerK4", "Look-alike feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke beregne look-alike" });
    }
  });

  // Look-alike basert på et eksplisitt seed-sett (uten å lagre segment).
  app.post("/api/admin/customers/lookalike", requireAdmin, async (req: Request, res: Response) => {
    try {
      const schema = z.object({
        seedCustomerIds: z.array(z.string()).min(1).max(2000),
        topN: z.number().int().min(5).max(500).optional(),
      });
      const { seedCustomerIds, topN } = schema.parse(req.body);
      const matches = await findLookalikes(seedCustomerIds, topN ?? 50);
      res.json({ matches });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig input", details: error.flatten() });
      }
      logger.error("CustomerK4", "Look-alike (seed) feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke beregne look-alike" });
    }
  });

  // Meta: tilgjengelige portal-roller (UI-konsistens).
  app.get("/api/admin/customer-contacts/portal-roles", requireAdmin, async (_req, res) => {
    res.json({ roles: CONTACT_PORTAL_ROLES });
  });
}
