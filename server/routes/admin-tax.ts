// Task #2493 — Admin REST for tax-engine.
// Endepunkter:
//   GET    /api/admin/tax/config           — list tenant_tax_configs (egen tenant)
//   PUT    /api/admin/tax/config/:country  — upsert provider/registreringsnr
//   DELETE /api/admin/tax/config/:country  — slå av (soft disable)
//   GET    /api/admin/tax/rates            — cached tax_rates
//   POST   /api/admin/tax/rates/refresh    — bumper sats-tabell-versjon
//   POST   /api/admin/tax/calculate        — preview-beregning (debug-verktøy)
//   POST   /api/admin/tax/vat/validate     — slå opp VAT-nr
//   GET    /api/admin/tax/oss-reports      — kvartalsrapporter (egen tenant)
//   POST   /api/admin/tax/oss-reports      — manuell generering (year, quarter)
//   GET    /api/admin/tax/oss-reports/:id/xml — XML-eksport (re-render fra raden)
//   GET    /api/admin/tax/customs-declarations — listing per ordre

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { logAudit } from "../audit";
import { tenantScopeMiddleware } from "../middleware/tenant-scope";
import {
  tenantTaxConfigs, taxRates, taxOssReports, customsDeclarations,
  TAX_PROVIDER_IDS, TAX_PRODUCT_CATEGORIES,
} from "@shared/schema/tax";
import {
  calculateTaxes, refreshTaxRates, validateVatNumber,
  generateOssReport,
} from "../services/tax";

function getTenantId(req: Request): string | null {
  return req.tenantContext?.tenantId ?? null;
}

const upsertConfigSchema = z.object({
  providerId: z.enum(TAX_PROVIDER_IDS),
  registrationNumber: z.string().max(64).nullable().optional(),
  manualOverrideBasisPoints: z.number().int().min(0).max(10_000).nullable().optional(),
  isEnabled: z.boolean().default(true),
  notes: z.string().max(2000).nullable().optional(),
});

const calculateSchema = z.object({
  countryCode: z.string().length(2),
  region: z.string().nullable().optional(),
  postalCode: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  isB2B: z.boolean().default(false),
  customerVatNumber: z.string().nullable().optional(),
  lines: z.array(z.object({
    orderItemId: z.string().nullable().optional(),
    productCategory: z.enum(TAX_PRODUCT_CATEGORIES).optional(),
    taxableAmountOre: z.number().int().min(0),
    quantity: z.number().int().positive().optional(),
  })).min(1),
});

const validateVatSchema = z.object({
  countryCode: z.string().length(2),
  vatNumber: z.string().min(2).max(32),
});

const generateOssSchema = z.object({
  year: z.number().int().min(2020).max(2100),
  quarter: z.number().int().min(1).max(4),
  scheme: z.enum(["eu_oss", "eu_ioss"]).default("eu_oss"),
});

export function registerAdminTaxRoutes(app: Express): void {
  app.use("/api/admin/tax", tenantScopeMiddleware);

  app.get("/api/admin/tax/manifest", requireAdmin, (_req, res) => {
    res.json({ providerIds: TAX_PROVIDER_IDS, productCategories: TAX_PRODUCT_CATEGORIES });
  });

  // ===== Tenant config =====
  app.get("/api/admin/tax/config", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.json({ configs: [] });
    const rows = await db.select().from(tenantTaxConfigs).where(eq(tenantTaxConfigs.tenantId, tenantId));
    res.json({ configs: rows });
  }));

  app.put("/api/admin/tax/config/:country", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.status(400).json({ error: "tenant_required" });
    const country = String(req.params.country ?? "").toUpperCase();
    if (country.length !== 2) return res.status(400).json({ error: "invalid_country" });
    const parsed = upsertConfigSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.issues });

    const [existing] = await db.select().from(tenantTaxConfigs)
      .where(and(eq(tenantTaxConfigs.tenantId, tenantId), eq(tenantTaxConfigs.countryCode, country)))
      .limit(1);
    if (existing) {
      const [row] = await db.update(tenantTaxConfigs).set({
        providerId: parsed.data.providerId,
        registrationNumber: parsed.data.registrationNumber ?? null,
        manualOverrideBasisPoints: parsed.data.manualOverrideBasisPoints ?? null,
        isEnabled: parsed.data.isEnabled,
        notes: parsed.data.notes ?? null,
        updatedAt: new Date(),
      }).where(eq(tenantTaxConfigs.id, existing.id)).returning();
      await logAudit(req, "tax_config_updated", "tenant_tax_config", row.id, { country, providerId: parsed.data.providerId });
      return res.json({ config: row });
    }
    const [row] = await db.insert(tenantTaxConfigs).values({
      tenantId,
      countryCode: country,
      providerId: parsed.data.providerId,
      registrationNumber: parsed.data.registrationNumber ?? null,
      manualOverrideBasisPoints: parsed.data.manualOverrideBasisPoints ?? null,
      isEnabled: parsed.data.isEnabled,
      notes: parsed.data.notes ?? null,
    }).returning();
    await logAudit(req, "tax_config_created", "tenant_tax_config", row.id, { country, providerId: parsed.data.providerId });
    res.json({ config: row });
  }));

  app.delete("/api/admin/tax/config/:country", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.status(400).json({ error: "tenant_required" });
    const country = String(req.params.country ?? "").toUpperCase();
    const [row] = await db.update(tenantTaxConfigs)
      .set({ isEnabled: false, updatedAt: new Date() })
      .where(and(eq(tenantTaxConfigs.tenantId, tenantId), eq(tenantTaxConfigs.countryCode, country)))
      .returning();
    if (!row) return res.status(404).json({ error: "not_found" });
    await logAudit(req, "tax_config_disabled", "tenant_tax_config", row.id, { country });
    res.json({ config: row });
  }));

  // ===== Rate-cache =====
  app.get("/api/admin/tax/rates", requireAdmin, asyncHandler(async (_req, res) => {
    const rows = await db.select().from(taxRates).orderBy(desc(taxRates.validFrom)).limit(500);
    res.json({ rates: rows });
  }));

  app.post("/api/admin/tax/rates/refresh", requireAdmin, asyncHandler(async (req, res) => {
    const r = await refreshTaxRates();
    await logAudit(req, "tax_rates_refreshed", "tax_rates", null, r);
    res.json(r);
  }));

  // ===== Preview-kalkyle =====
  app.post("/api/admin/tax/calculate", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = calculateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.issues });
    const tenantId = getTenantId(req);
    const result = await calculateTaxes({
      tenantId,
      address: {
        countryCode: parsed.data.countryCode,
        region: parsed.data.region ?? null,
        postalCode: parsed.data.postalCode ?? null,
        city: parsed.data.city ?? null,
      },
      lines: parsed.data.lines,
      isB2B: parsed.data.isB2B,
      customerVatNumber: parsed.data.customerVatNumber ?? null,
    });
    res.json(result);
  }));

  // ===== VAT-validering =====
  app.post("/api/admin/tax/vat/validate", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = validateVatSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.issues });
    const result = await validateVatNumber(parsed.data);
    await logAudit(req, "vat_number_validated", "vat_validation", null, {
      country: parsed.data.countryCode, valid: result.isValid, cached: result.cached,
    });
    res.json(result);
  }));

  // ===== OSS-rapporter =====
  app.get("/api/admin/tax/oss-reports", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.json({ reports: [] });
    const rows = await db.select().from(taxOssReports)
      .where(eq(taxOssReports.tenantId, tenantId))
      .orderBy(desc(taxOssReports.year), desc(taxOssReports.quarter));
    res.json({ reports: rows });
  }));

  app.post("/api/admin/tax/oss-reports", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.status(400).json({ error: "tenant_required" });
    const parsed = generateOssSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.issues });
    const r = await generateOssReport({
      tenantId,
      year: parsed.data.year,
      quarter: parsed.data.quarter as 1 | 2 | 3 | 4,
      scheme: parsed.data.scheme,
      generatedBy: req.session?.userId ?? "admin",
    });
    await logAudit(req, "oss_report_generated", "tax_oss_report", r.report.id, {
      year: parsed.data.year, quarter: parsed.data.quarter, reused: r.reused, totalTaxOre: r.report.totalTaxOre,
    });
    res.json({ report: r.report, reused: r.reused, xmlPreviewBytes: r.xml.length });
  }));

  app.get("/api/admin/tax/oss-reports/:id/xml", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.status(400).json({ error: "tenant_required" });
    const [row] = await db.select().from(taxOssReports)
      .where(and(eq(taxOssReports.id, String(req.params.id)), eq(taxOssReports.tenantId, tenantId)))
      .limit(1);
    if (!row) return res.status(404).json({ error: "not_found" });
    const r = await generateOssReport({
      tenantId,
      year: row.year,
      quarter: row.quarter as 1 | 2 | 3 | 4,
      scheme: row.scheme as "eu_oss" | "eu_ioss",
    });
    res.type("application/xml").send(r.xml);
  }));

  // ===== Customs declarations =====
  // Tenant-scoping: customs_declarations har ingen tenantId-kolonne, så vi
  // joiner mot orders.tenant_id og filtrerer der. Verdi-/vekt-felter
  // returneres som de lagres (totalValueEurCents, totalWeightGrams).
  app.get("/api/admin/tax/customs-declarations", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.json({ declarations: [] });
    const orderId = req.query.orderId ? String(req.query.orderId) : null;

    if (orderId) {
      // Verifiser at ordren tilhører denne tenanten før vi returnerer rader.
      const owns = await db.execute<{ ok: number }>(sql`
        SELECT 1 AS ok FROM orders WHERE id = ${orderId} AND tenant_id = ${tenantId} LIMIT 1
      `);
      if ((owns.rows ?? []).length === 0) return res.status(404).json({ error: "not_found" });
      const rows = await db.select().from(customsDeclarations).where(eq(customsDeclarations.orderId, orderId));
      return res.json({ declarations: rows });
    }

    const rows = await db.execute<typeof customsDeclarations.$inferSelect>(sql`
      SELECT cd.*
        FROM customs_declarations cd
        JOIN orders o ON o.id = cd.order_id
       WHERE o.tenant_id = ${tenantId}
       ORDER BY cd.created_at DESC
       LIMIT 200
    `);
    res.json({ declarations: rows.rows ?? [] });
  }));
}
