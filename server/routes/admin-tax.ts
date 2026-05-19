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
  tenantTaxRateOverrides,
  TAX_PROVIDER_IDS, TAX_PRODUCT_CATEGORIES,
} from "@shared/schema/tax";
import {
  calculateTaxes, refreshTaxRates, validateVatNumber,
  generateOssReport, renderOssReportCsv,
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
  nokPerEurOverride: z.number().positive().max(100).optional(),
});

const upsertRateOverrideSchema = z.object({
  countryCode: z.string().length(2),
  region: z.string().max(16).nullable().optional(),
  productCategory: z.enum(TAX_PRODUCT_CATEGORIES),
  rateBasisPoints: z.number().int().min(0).max(10_000),
  reportingScheme: z.string().max(32).default("eu_oss"),
  notes: z.string().max(2000).nullable().optional(),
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
      nokPerEurOverride: parsed.data.nokPerEurOverride,
    });
    await logAudit(req, "oss_report_generated", "tax_oss_report", r.report.id, {
      year: parsed.data.year, quarter: parsed.data.quarter, reused: r.reused,
      totalTaxOre: r.report.totalTaxOre, nokPerEur: r.nokPerEur,
    });
    res.json({ report: r.report, reused: r.reused, xmlPreviewBytes: r.xml.length, nokPerEur: r.nokPerEur });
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

  // Task #2872 — CSV-eksport av OSS-rapport for Altinn/skv-innsending.
  // Regnskap kan sende `nokPerEur` som query-param for å låse kursen.
  app.get("/api/admin/tax/oss-reports/:id/csv", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.status(400).json({ error: "tenant_required" });
    const [row] = await db.select().from(taxOssReports)
      .where(and(eq(taxOssReports.id, String(req.params.id)), eq(taxOssReports.tenantId, tenantId)))
      .limit(1);
    if (!row) return res.status(404).json({ error: "not_found" });
    // Default: bruk persistert kurs slik at CSV matcher XML/sha256.
    // Eksplisitt override (?nokPerEur=...) brukes kun for re-beregning.
    const overrideRaw = req.query.nokPerEur ? Number(req.query.nokPerEur) : undefined;
    const explicitOverride = overrideRaw && Number.isFinite(overrideRaw) && overrideRaw > 0 ? overrideRaw : undefined;
    const storedRate = row.nokPerEurX10000 != null ? row.nokPerEurX10000 / 10_000 : undefined;
    const csv = await renderOssReportCsv(row, { nokPerEurOverride: explicitOverride ?? storedRate });
    res.type("text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="oss-${row.year}Q${row.quarter}.csv"`);
    res.send(csv);
  }));

  // ===== Per-tenant per-kategori MVA-overstyringer (Task #2872) =====
  app.get("/api/admin/tax/rate-overrides", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.json({ overrides: [] });
    const country = req.query.country ? String(req.query.country).toUpperCase() : null;
    const where = country
      ? and(eq(tenantTaxRateOverrides.tenantId, tenantId), eq(tenantTaxRateOverrides.countryCode, country))
      : eq(tenantTaxRateOverrides.tenantId, tenantId);
    const rows = await db.select().from(tenantTaxRateOverrides).where(where);
    res.json({ overrides: rows });
  }));

  app.put("/api/admin/tax/rate-overrides", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.status(400).json({ error: "tenant_required" });
    const parsed = upsertRateOverrideSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.issues });
    const country = parsed.data.countryCode.toUpperCase();
    const region = parsed.data.region ?? null;
    // Manuell upsert pga unique-index over (tenant, country, region NULLS).
    const existingRows = await db.select().from(tenantTaxRateOverrides)
      .where(and(
        eq(tenantTaxRateOverrides.tenantId, tenantId),
        eq(tenantTaxRateOverrides.countryCode, country),
        eq(tenantTaxRateOverrides.productCategory, parsed.data.productCategory),
        region ? eq(tenantTaxRateOverrides.region, region) : sql`region IS NULL`,
      ))
      .limit(1);
    if (existingRows[0]) {
      const [row] = await db.update(tenantTaxRateOverrides).set({
        rateBasisPoints: parsed.data.rateBasisPoints,
        reportingScheme: parsed.data.reportingScheme,
        notes: parsed.data.notes ?? null,
        updatedAt: new Date(),
      }).where(eq(tenantTaxRateOverrides.id, existingRows[0].id)).returning();
      await logAudit(req, "tax_rate_override_updated", "tenant_tax_rate_override", row.id, {
        country, region, productCategory: parsed.data.productCategory, rateBasisPoints: parsed.data.rateBasisPoints,
      });
      return res.json({ override: row });
    }
    const [row] = await db.insert(tenantTaxRateOverrides).values({
      tenantId,
      countryCode: country,
      region,
      productCategory: parsed.data.productCategory,
      rateBasisPoints: parsed.data.rateBasisPoints,
      reportingScheme: parsed.data.reportingScheme,
      notes: parsed.data.notes ?? null,
    }).returning();
    await logAudit(req, "tax_rate_override_created", "tenant_tax_rate_override", row.id, {
      country, region, productCategory: parsed.data.productCategory, rateBasisPoints: parsed.data.rateBasisPoints,
    });
    res.json({ override: row });
  }));

  app.delete("/api/admin/tax/rate-overrides/:id", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    if (!tenantId) return res.status(400).json({ error: "tenant_required" });
    const id = String(req.params.id);
    const [row] = await db.delete(tenantTaxRateOverrides)
      .where(and(eq(tenantTaxRateOverrides.id, id), eq(tenantTaxRateOverrides.tenantId, tenantId)))
      .returning();
    if (!row) return res.status(404).json({ error: "not_found" });
    await logAudit(req, "tax_rate_override_deleted", "tenant_tax_rate_override", row.id, {
      country: row.countryCode, productCategory: row.productCategory,
    });
    res.json({ deleted: true });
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
