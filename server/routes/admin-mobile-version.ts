// Task #2871 — Admin-API for app-versjon-policy.
//
// Endepunkter:
//   GET    /api/admin/mobile/version-policies          — liste
//   POST   /api/admin/mobile/version-policies          — opprett/upsert
//   PATCH  /api/admin/mobile/version-policies/:id      — oppdater
//   DELETE /api/admin/mobile/version-policies/:id      — deaktiver
//
// Tenant-admin kan styre "minste støttede versjon" og "siste publiserte"
// pr (bundle, os) for å trigge force-upgrade eller myk oppgraderings-
// banner i native-appen — uten app-utgivelse.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";

function asyncHandler(fn: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response) => {
    fn(req, res).catch((err) => {
      logger.error("admin-mobile-version", "Handler failed", { url: req.url, error: String(err) });
      if (!res.headersSent) res.status(500).json({ error: String(err) });
    });
  };
}

function tenantOf(req: Request): string {
  return req.tenantContext?.tenantId ?? "matrixcore";
}

const semverRegex = /^\d+\.\d+\.\d+(-[\w.]+)?$/;

const createSchema = z.object({
  appBundleId: z.string().max(128).optional().nullable(),
  os: z.enum(["ios", "android", "web"]),
  minSupportedVersion: z.string().regex(semverRegex, "Må være semver (f.eks. 1.2.3)"),
  latestVersion: z.string().regex(semverRegex).optional().nullable(),
  upgradeUrl: z.string().url().optional().nullable(),
  message: z.string().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
});

const patchSchema = createSchema.partial();

export function registerAdminMobileVersionRoutes(app: Express): void {
  app.get(
    "/api/admin/mobile/version-policies",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const r = await db.execute(sql`
        SELECT id, app_bundle_id, os, min_supported_version, latest_version,
               upgrade_url, message, is_active, updated_by, created_at, updated_at
        FROM app_version_policies
        WHERE tenant_id = ${tenantId}
        ORDER BY os ASC, app_bundle_id NULLS LAST
      `);
      res.json({ policies: ((r as unknown as { rows?: unknown[] }).rows) ?? [] });
    }),
  );

  app.post(
    "/api/admin/mobile/version-policies",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const p = parsed.data;
      const userId = req.session?.userId ?? null;
      const r = await db.execute(sql`
        INSERT INTO app_version_policies (
          tenant_id, app_bundle_id, os, min_supported_version, latest_version,
          upgrade_url, message, is_active, updated_by
        ) VALUES (
          ${tenantId}, ${p.appBundleId ?? null}, ${p.os}, ${p.minSupportedVersion},
          ${p.latestVersion ?? null}, ${p.upgradeUrl ?? null}, ${p.message ?? null},
          ${p.isActive ?? true}, ${userId}
        )
        ON CONFLICT (tenant_id, app_bundle_id, os) DO UPDATE SET
          min_supported_version = EXCLUDED.min_supported_version,
          latest_version = EXCLUDED.latest_version,
          upgrade_url = EXCLUDED.upgrade_url,
          message = EXCLUDED.message,
          is_active = EXCLUDED.is_active,
          updated_by = EXCLUDED.updated_by,
          updated_at = NOW()
        RETURNING *
      `);
      const row = ((r as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
      await logAudit(req, "upsert", "app_version_policy", String(row?.id ?? ""), {
        os: p.os, minSupportedVersion: p.minSupportedVersion,
      });
      res.json({ policy: row });
    }),
  );

  app.patch(
    "/api/admin/mobile/version-policies/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const parsed = patchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const p = parsed.data;
      const userId = req.session?.userId ?? null;
      const r = await db.execute(sql`
        UPDATE app_version_policies SET
          min_supported_version = COALESCE(${p.minSupportedVersion ?? null}, min_supported_version),
          latest_version = COALESCE(${p.latestVersion ?? null}, latest_version),
          upgrade_url = COALESCE(${p.upgradeUrl ?? null}, upgrade_url),
          message = COALESCE(${p.message ?? null}, message),
          is_active = COALESCE(${p.isActive ?? null}, is_active),
          updated_by = ${userId},
          updated_at = NOW()
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId}
        RETURNING *
      `);
      const row = ((r as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
      if (!row) return res.status(404).json({ error: "policy_not_found" });
      await logAudit(req, "update", "app_version_policy", req.params.id, p as Record<string, unknown>);
      res.json({ policy: row });
    }),
  );

  app.delete(
    "/api/admin/mobile/version-policies/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const r = await db.execute(sql`
        UPDATE app_version_policies SET is_active = false, updated_at = NOW()
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId}
        RETURNING id
      `);
      const rows = ((r as unknown as { rows?: Array<{ id: string }> }).rows) ?? [];
      if (rows.length === 0) return res.status(404).json({ error: "policy_not_found" });
      await logAudit(req, "deactivate", "app_version_policy", req.params.id, {});
      res.status(204).send();
    }),
  );
}
