// Task #2764 — Admin-API for App marketplace + extensions (kategori N).
// Endepunktene støtter katalog-lesing, installasjons-flyt, scope-grants,
// theme-marketplace og payout-oversikt. Sandbox-runtime/Stripe-utbetaling
// er gated bak `APP_MARKETPLACE_ENABLED` per policy
// (`docs/architecture/22-app-marketplace-policy.md`).

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, eq, desc, isNull } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  marketplaceApps,
  marketplaceAppVersions,
  marketplaceAppInstallations,
  marketplaceAppScopeGrants,
  marketplaceThemeBundles,
  marketplaceAppPayouts,
  APP_INSTALLATION_STATUSES,
  type MarketplaceAppInstallation,
} from "@shared/schema";
import { ensureAppMarketplaceTables } from "../services/app-marketplace/ensure-tables";
import {
  invokeSandbox,
  SANDBOX_CPU_LIMIT_MS,
  SANDBOX_MEMORY_LIMIT_BYTES,
  SANDBOX_RATE_LIMIT_PER_MIN,
} from "../services/app-marketplace/sandbox-runner";
import { issueScopeToken } from "../services/app-marketplace/scope-tokens";

function tenantIdFor(req: Request): string {
  const ctx = (req as Request & { tenantContext?: { tenantId?: string } }).tenantContext;
  return ctx?.tenantId ?? (req.session as { tenantId?: string } | undefined)?.tenantId ?? "default";
}

function bad(res: Response, status: number, error: string, details?: unknown) {
  return res.status(status).json({ error, details });
}

function marketplaceEnabled(): boolean {
  return process.env.APP_MARKETPLACE_ENABLED === "true";
}

function policyState() {
  return {
    enabled: marketplaceEnabled(),
    flag: "APP_MARKETPLACE_ENABLED",
    policyDoc: "docs/architecture/22-app-marketplace-policy.md",
    reason:
      "Sikkerhets-policy må signeres ut før sandbox-runtime, Stripe Connect-payouts og iframe-extension-points kan aktiveres.",
  };
}

async function installationBelongsToTenant(id: string, tenantId: string): Promise<MarketplaceAppInstallation | null> {
  const rows = await db
    .select()
    .from(marketplaceAppInstallations)
    .where(and(eq(marketplaceAppInstallations.id, id), eq(marketplaceAppInstallations.tenantId, tenantId)))
    .limit(1);
  return rows[0] ?? null;
}

export function registerAdminAppMarketplaceRoutes(app: Express) {
  ensureAppMarketplaceTables().catch((err) =>
    logger.warn("admin-app-marketplace/ensure", "" + (err as Error).message),
  );

  // -------------------------------------------------------------------
  // Policy-status — UI bruker dette til å vise gate-banner.
  // -------------------------------------------------------------------
  app.get("/api/admin/app-marketplace/policy", requireAdmin, async (_req, res) => {
    res.json(policyState());
  });

  // -------------------------------------------------------------------
  // KATALOG — alle godkjente apper.
  // -------------------------------------------------------------------
  app.get("/api/admin/app-marketplace/apps", requireAdmin, async (_req, res) => {
    try {
      const items = await db
        .select()
        .from(marketplaceApps)
        .where(eq(marketplaceApps.status, "approved"))
        .orderBy(desc(marketplaceApps.updatedAt));
      res.json({ items });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  app.get("/api/admin/app-marketplace/apps/:id", requireAdmin, async (req, res) => {
    try {
      const [app1] = await db.select().from(marketplaceApps).where(eq(marketplaceApps.id, req.params.id)).limit(1);
      if (!app1) return bad(res, 404, "not_found");
      const versions = await db
        .select()
        .from(marketplaceAppVersions)
        .where(eq(marketplaceAppVersions.appId, app1.id))
        .orderBy(desc(marketplaceAppVersions.createdAt));
      res.json({ app: app1, versions });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  // -------------------------------------------------------------------
  // INSTALLASJONER — per tenant.
  // -------------------------------------------------------------------
  app.get("/api/admin/app-marketplace/installations", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const items = await db
        .select()
        .from(marketplaceAppInstallations)
        .where(eq(marketplaceAppInstallations.tenantId, tenantId))
        .orderBy(desc(marketplaceAppInstallations.installedAt));
      res.json({ items });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  const installBodySchema = z.object({
    appId: z.string().min(1),
    versionId: z.string().min(1),
    scopes: z.array(z.string().min(1)).default([]),
    settings: z.record(z.unknown()).optional(),
  });

  app.post("/api/admin/app-marketplace/installations", requireAdmin, async (req, res) => {
    try {
      if (!marketplaceEnabled()) {
        return res.status(503).json({ error: "app_marketplace_disabled", policy: policyState() });
      }
      const parsed = installBodySchema.safeParse(req.body);
      if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
      const tenantId = tenantIdFor(req);
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;

      const [version] = await db
        .select()
        .from(marketplaceAppVersions)
        .where(and(eq(marketplaceAppVersions.id, parsed.data.versionId), eq(marketplaceAppVersions.appId, parsed.data.appId)))
        .limit(1);
      if (!version) return bad(res, 404, "version_not_found");

      const [row] = await db
        .insert(marketplaceAppInstallations)
        .values({
          tenantId,
          appId: parsed.data.appId,
          versionId: parsed.data.versionId,
          installedByUserId: userId ?? undefined,
          status: "active",
          settings: parsed.data.settings ?? {},
        })
        .returning();

      if (parsed.data.scopes.length > 0) {
        await db
          .insert(marketplaceAppScopeGrants)
          .values(
            parsed.data.scopes.map((scope) => ({
              installationId: row.id,
              tenantId,
              scope,
              grantedByUserId: userId ?? undefined,
            })),
          )
          .onConflictDoNothing();
      }
      res.status(201).json({ installation: row });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  app.post("/api/admin/app-marketplace/installations/:id/uninstall", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const inst = await installationBelongsToTenant(req.params.id, tenantId);
      if (!inst) return bad(res, 404, "not_found");
      await db
        .update(marketplaceAppInstallations)
        .set({ status: "uninstalled", uninstalledAt: new Date(), updatedAt: new Date() })
        .where(eq(marketplaceAppInstallations.id, inst.id));
      await db
        .update(marketplaceAppScopeGrants)
        .set({ revokedAt: new Date() })
        .where(and(eq(marketplaceAppScopeGrants.installationId, inst.id), isNull(marketplaceAppScopeGrants.revokedAt)));
      res.json({ ok: true });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  app.post("/api/admin/app-marketplace/installations/:id/status", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const inst = await installationBelongsToTenant(req.params.id, tenantId);
      if (!inst) return bad(res, 404, "not_found");
      const schema = z.object({
        status: z.enum(APP_INSTALLATION_STATUSES),
        reason: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
      await db
        .update(marketplaceAppInstallations)
        .set({
          status: parsed.data.status,
          suspendedReason: parsed.data.status === "suspended" ? parsed.data.reason ?? null : null,
          updatedAt: new Date(),
        })
        .where(eq(marketplaceAppInstallations.id, inst.id));
      res.json({ ok: true });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  // -------------------------------------------------------------------
  // SCOPES per installasjon.
  // -------------------------------------------------------------------
  app.get("/api/admin/app-marketplace/installations/:id/scopes", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const inst = await installationBelongsToTenant(req.params.id, tenantId);
      if (!inst) return bad(res, 404, "not_found");
      const items = await db
        .select()
        .from(marketplaceAppScopeGrants)
        .where(eq(marketplaceAppScopeGrants.installationId, inst.id))
        .orderBy(desc(marketplaceAppScopeGrants.grantedAt));
      res.json({ items });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  app.post("/api/admin/app-marketplace/installations/:id/scopes/:scope/revoke", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const inst = await installationBelongsToTenant(req.params.id, tenantId);
      if (!inst) return bad(res, 404, "not_found");
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      await db
        .update(marketplaceAppScopeGrants)
        .set({ revokedAt: new Date(), revokedByUserId: userId ?? undefined })
        .where(
          and(
            eq(marketplaceAppScopeGrants.installationId, inst.id),
            eq(marketplaceAppScopeGrants.scope, req.params.scope),
            isNull(marketplaceAppScopeGrants.revokedAt),
          ),
        );
      res.json({ ok: true });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  // -------------------------------------------------------------------
  // SANDBOX-RUNTIME — Steg 2 i Task #2764 (Task #2792).
  // -------------------------------------------------------------------
  app.post("/api/admin/app-marketplace/installations/:id/scope-token", requireAdmin, async (req, res) => {
    try {
      if (!marketplaceEnabled()) {
        return res.status(503).json({ error: "app_marketplace_disabled", policy: policyState() });
      }
      const tenantId = tenantIdFor(req);
      const inst = await installationBelongsToTenant(req.params.id, tenantId);
      if (!inst) return bad(res, 404, "not_found");
      const grants = await db
        .select({ scope: marketplaceAppScopeGrants.scope })
        .from(marketplaceAppScopeGrants)
        .where(
          and(
            eq(marketplaceAppScopeGrants.installationId, inst.id),
            isNull(marketplaceAppScopeGrants.revokedAt),
          ),
        );
      const issued = issueScopeToken({
        installationId: inst.id,
        tenantId,
        scopes: grants.map((g) => g.scope),
      });
      res.json({
        token: issued.token,
        expiresAt: new Date(issued.expiresAt).toISOString(),
        scopes: grants.map((g) => g.scope),
      });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  const invokeBodySchema = z.object({
    code: z.string().min(1).max(50_000),
    input: z.unknown().optional(),
    token: z.string().optional(),
  });

  app.post("/api/admin/app-marketplace/installations/:id/invoke", requireAdmin, async (req, res) => {
    try {
      if (!marketplaceEnabled()) {
        return res.status(503).json({ error: "app_marketplace_disabled", policy: policyState() });
      }
      const tenantId = tenantIdFor(req);
      const inst = await installationBelongsToTenant(req.params.id, tenantId);
      if (!inst) return bad(res, 404, "not_found");
      const parsed = invokeBodySchema.safeParse(req.body);
      if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
      const result = await invokeSandbox({
        installationId: inst.id,
        code: parsed.data.code,
        input: parsed.data.input,
        token: parsed.data.token,
      });
      res.json({
        ...result,
        limits: {
          cpuMs: SANDBOX_CPU_LIMIT_MS,
          memoryBytes: SANDBOX_MEMORY_LIMIT_BYTES,
          callsPerMinute: SANDBOX_RATE_LIMIT_PER_MIN,
        },
      });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  // -------------------------------------------------------------------
  // THEME-MARKETPLACE — godkjente theme-bundles.
  // -------------------------------------------------------------------
  app.get("/api/admin/app-marketplace/themes", requireAdmin, async (_req, res) => {
    try {
      const items = await db
        .select()
        .from(marketplaceThemeBundles)
        .where(eq(marketplaceThemeBundles.status, "approved"))
        .orderBy(desc(marketplaceThemeBundles.updatedAt));
      res.json({ items });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });

  // -------------------------------------------------------------------
  // PAYOUTS per tenant.
  // -------------------------------------------------------------------
  app.get("/api/admin/app-marketplace/payouts", requireAdmin, async (req, res) => {
    try {
      const tenantId = tenantIdFor(req);
      const items = await db
        .select()
        .from(marketplaceAppPayouts)
        .where(eq(marketplaceAppPayouts.tenantId, tenantId))
        .orderBy(desc(marketplaceAppPayouts.periodEnd));
      res.json({ items });
    } catch (err) {
      bad(res, 500, (err as Error).message);
    }
  });
}
