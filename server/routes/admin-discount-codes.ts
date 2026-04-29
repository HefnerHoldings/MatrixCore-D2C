import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin, requireSection, requireEditPermission, requireDeletePermission } from "../auth";
import { z } from "zod";
import { logger } from "../logger";
import { logAudit } from "../audit";

const discountTypes = ["percentage", "fixed_amount", "free_shipping"] as const;

const dateField = z.union([z.string(), z.null()]).optional().transform(v => {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
});

const codeShape = {
  code: z.string().trim().min(2, "Kode må ha minst 2 tegn").max(50, "Maks 50 tegn"),
  description: z.string().max(500).nullable().optional(),
  discountType: z.enum(discountTypes).default("percentage"),
  discountValue: z.coerce.number().int().min(0).max(1000000).default(0),
  minOrderValue: z.coerce.number().int().min(0).max(10000000).nullable().optional(),
  maxUses: z.coerce.number().int().min(1).max(10000000).nullable().optional(),
  maxUsesPerCustomer: z.coerce.number().int().min(1).max(10000).nullable().optional(),
  startsAt: dateField,
  expiresAt: dateField,
  isActive: z.boolean().optional(),
  stackable: z.boolean().optional(),
  channels: z.array(z.string().max(40)).max(20).optional(),
  audience: z.string().max(100).nullable().optional(),
};

const createSchema = z.object(codeShape);
const updateSchema = z.object({
  ...codeShape,
  code: codeShape.code.optional(),
  discountType: codeShape.discountType.optional(),
  discountValue: codeShape.discountValue.optional(),
});

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, "");
}

export function registerAdminDiscountCodeRoutes(app: Express) {
  app.get("/api/admin/discount-codes", requireAdmin, requireSection("salg"), async (_req, res) => {
    try {
      const codes = await storage.listDiscountCodes();
      res.json(codes);
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente rabatt-koder", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente rabatt-koder" });
    }
  });

  app.get("/api/admin/discount-codes/:id", requireAdmin, requireSection("salg"), async (req, res) => {
    try {
      const code = await storage.getDiscountCodeById(req.params.id);
      if (!code) return res.status(404).json({ error: "Rabatt-kode ikke funnet" });
      res.json(code);
    } catch (error) {
      logger.error("Admin", "Kunne ikke hente rabatt-kode", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente rabatt-kode" });
    }
  });

  app.post("/api/admin/discount-codes", requireAdmin, requireSection("salg"), requireEditPermission, async (req, res) => {
    try {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const data = parsed.data;
      const code = normalizeCode(data.code);
      const existing = await storage.getDiscountCodeByCode(code);
      if (existing) return res.status(409).json({ error: "Koden finnes allerede" });

      const created = await storage.createDiscountCode({
        code,
        description: data.description ?? null,
        discountType: data.discountType,
        discountValue: data.discountValue,
        minOrderValue: data.minOrderValue ?? 0,
        maxUses: data.maxUses ?? null,
        maxUsesPerCustomer: data.maxUsesPerCustomer ?? 1,
        startsAt: data.startsAt ?? null,
        expiresAt: data.expiresAt ?? null,
        isActive: data.isActive ?? true,
        stackable: data.stackable ?? false,
        channels: data.channels ?? [],
        audience: data.audience ?? null,
        createdByUserId: req.session.userId ?? null,
      });
      logAudit(req, "create", "discount_code", created.id, { code: created.code });
      res.json(created);
    } catch (error) {
      logger.error("Admin", "Kunne ikke opprette rabatt-kode", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette rabatt-kode" });
    }
  });

  app.put("/api/admin/discount-codes/:id", requireAdmin, requireSection("salg"), requireEditPermission, async (req, res) => {
    try {
      const parsed = updateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const existing = await storage.getDiscountCodeById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Rabatt-kode ikke funnet" });

      const data = parsed.data;
      const update: Record<string, unknown> = {};
      if (data.code !== undefined) {
        const norm = normalizeCode(data.code);
        if (norm !== existing.code) {
          const dup = await storage.getDiscountCodeByCode(norm);
          if (dup) return res.status(409).json({ error: "Koden finnes allerede" });
          update.code = norm;
        }
      }
      if (data.description !== undefined) update.description = data.description;
      if (data.discountType !== undefined) update.discountType = data.discountType;
      if (data.discountValue !== undefined) update.discountValue = data.discountValue;
      if (data.minOrderValue !== undefined) update.minOrderValue = data.minOrderValue ?? 0;
      if (data.maxUses !== undefined) update.maxUses = data.maxUses;
      if (data.maxUsesPerCustomer !== undefined) update.maxUsesPerCustomer = data.maxUsesPerCustomer ?? 1;
      if (data.startsAt !== undefined) update.startsAt = data.startsAt;
      if (data.expiresAt !== undefined) update.expiresAt = data.expiresAt;
      if (data.isActive !== undefined) update.isActive = data.isActive;
      if (data.stackable !== undefined) update.stackable = data.stackable;
      if (data.channels !== undefined) update.channels = data.channels;
      if (data.audience !== undefined) update.audience = data.audience;

      const updated = await storage.updateDiscountCode(existing.id, update as never);
      logAudit(req, "update", "discount_code", existing.id, { code: existing.code });
      res.json(updated);
    } catch (error) {
      logger.error("Admin", "Kunne ikke oppdatere rabatt-kode", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere rabatt-kode" });
    }
  });

  app.delete("/api/admin/discount-codes/:id", requireAdmin, requireSection("salg"), requireDeletePermission, async (req, res) => {
    try {
      const existing = await storage.getDiscountCodeById(req.params.id);
      if (!existing) return res.status(404).json({ error: "Rabatt-kode ikke funnet" });
      await storage.deleteDiscountCode(existing.id);
      logAudit(req, "delete", "discount_code", existing.id, { code: existing.code });
      res.json({ success: true });
    } catch (error) {
      logger.error("Admin", "Kunne ikke slette rabatt-kode", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette rabatt-kode" });
    }
  });
}
