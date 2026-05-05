// Task #783 — Admin-API for Funksjons-bryter 2.0.
import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import {
  applyPreset,
  applyToggleUpdates,
  evaluateToggle,
  getAdminModuleCatalog,
  getAdminPageCatalog,
  getFeaturePresets,
  listToggleAudit,
  listToggles,
  RequiresSetupError,
} from "../services/feature-toggles";
import { setupChecks } from "../services/setup-checks";
import {
  FEATURE_TOGGLE_MODES,
  FEATURE_TOGGLE_SCOPES,
  type FeatureToggleScope,
} from "@shared/schema";

const scopeEnum = z.enum(FEATURE_TOGGLE_SCOPES as unknown as [FeatureToggleScope, ...FeatureToggleScope[]]);
const modeEnum = z.enum(FEATURE_TOGGLE_MODES as unknown as [
  (typeof FEATURE_TOGGLE_MODES)[number],
  ...(typeof FEATURE_TOGGLE_MODES)[number][],
]);

const updateSchema = z.object({
  scope: scopeEnum,
  targetId: z.string().nullable().optional(),
  key: z.string().min(1),
  mode: modeEnum,
  rolloutPercent: z.number().int().min(0).max(100).optional(),
  targetSegments: z.array(z.string()).optional(),
  testUserIds: z.array(z.string()).optional(),
  testCustomerIds: z.array(z.string()).optional(),
  requiresSetupKeys: z.array(z.string()).optional(),
  disabledMessage: z.string().max(500).nullable().optional(),
});

// Vi tar IKKE imot `satisfiedSetupKeys` fra klienten — det ville la
// admin omgå "krever oppsett"-blokken ved å sende inn nøkler selv.
// Server resolver alltid disse maskinelt via setupChecks.
const putBodySchema = z.object({
  updates: z.array(updateSchema).min(1),
});

const presetBodySchema = z.object({
  presetId: z.string().min(1),
  targetId: z.string().nullable().optional(),
});

export function registerFeatureTogglesAdminRoutes(app: Express): void {
  // Catalog
  app.get(
    "/api/admin/feature-toggles/catalog",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      // Task #1074 — Send med setup-status slik at admin-UI-en kan
      // disable mode-velger/lagre-knapp for toggles der oppsettet ikke
      // er gjort, og lenke admin direkte til riktig oppsett-side.
      const setupStatus = await setupChecks.listStatus();
      res.json({
        adminModules: getAdminModuleCatalog(),
        adminPages: getAdminPageCatalog(),
        presets: getFeaturePresets(),
        scopes: FEATURE_TOGGLE_SCOPES,
        modes: FEATURE_TOGGLE_MODES,
        setupStatus,
      });
    }),
  );

  // List effektive toggles for en (scope, targetId)-kombo.
  app.get(
    "/api/admin/feature-toggles",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const scope = scopeEnum.safeParse(req.query.scope);
      if (!scope.success) {
        res.status(400).json({ error: "invalid_scope" });
        return;
      }
      const targetIdRaw = typeof req.query.targetId === "string" ? req.query.targetId : null;
      const targetId = targetIdRaw && targetIdRaw.length > 0 ? targetIdRaw : null;
      const rows = await listToggles(scope.data, targetId);
      res.json({ scope: scope.data, targetId, rows });
    }),
  );

  // Bulk-skriv
  app.put(
    "/api/admin/feature-toggles",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const parsed = putBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
        return;
      }
      const actorId = (req.user as { id?: string } | undefined)?.id ?? null;
      // Server resolver alltid setup-status maskinelt; klient-input
      // er aldri en del av tillit-grunnlaget.
      const satisfiedSetupKeys = Array.from(await setupChecks.resolveSatisfied());
      try {
        await applyToggleUpdates(
          parsed.data.updates.map((u) => ({
            ...u,
            targetId: u.targetId ?? null,
          })),
          actorId,
          { satisfiedSetupKeys },
        );
      } catch (err) {
        if (err instanceof RequiresSetupError) {
          res.status(409).json({
            error: "requires_setup",
            key: err.key,
            missing: err.missing,
            message: err.message,
          });
          return;
        }
        throw err;
      }
      res.json({ ok: true, applied: parsed.data.updates.length });
    }),
  );

  // Apply preset (atomisk batch).
  app.post(
    "/api/admin/feature-toggles/apply-preset",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const parsed = presetBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
        return;
      }
      const actorId = (req.user as { id?: string } | undefined)?.id ?? null;
      const satisfiedSetupKeys = Array.from(await setupChecks.resolveSatisfied());
      try {
        const result = await applyPreset(
          parsed.data.presetId,
          parsed.data.targetId ?? null,
          actorId,
          satisfiedSetupKeys,
        );
        res.json({ ok: true, presetId: result.preset.id, applied: result.applied });
      } catch (err) {
        if (err instanceof RequiresSetupError) {
          res.status(409).json({
            error: "requires_setup",
            key: err.key,
            missing: err.missing,
            message: err.message,
          });
          return;
        }
        if (err instanceof Error && err.message.includes("finnes ikke")) {
          res.status(404).json({ error: "preset_not_found" });
          return;
        }
        throw err;
      }
    }),
  );

  // Audit per nøkkel
  app.get(
    "/api/admin/feature-toggles/audit/:key",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const limitRaw = Number.parseInt(String(req.query.limit ?? "25"), 10);
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 25;
      const events = await listToggleAudit(req.params.key, limit);
      res.json({ key: req.params.key, events });
    }),
  );

  // Effektiv liste for innlogget bruker — brukt av venstremeny-filteret.
  app.get(
    "/api/admin/feature-toggles/effective",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const userId = (req.user as { id?: string } | undefined)?.id ?? null;
      const isSuperAdmin = Boolean(
        (req.user as { role?: string; isSuperAdmin?: boolean } | undefined)?.isSuperAdmin,
      ) || (req.user as { role?: string } | undefined)?.role === "superadmin";
      const ctx = { userId, visitorId: userId, isSuperAdmin };
      const modules: Record<string, boolean> = {};
      const pages: Record<string, boolean> = {};
      for (const m of getAdminModuleCatalog()) {
        const r = await evaluateToggle("admin_module", null, m.key, ctx);
        modules[m.key] = r.enabled;
      }
      for (const p of getAdminPageCatalog()) {
        const r = await evaluateToggle("admin_page", null, p.key, ctx);
        pages[p.key] = r.enabled;
      }
      res.json({ modules, pages });
    }),
  );
}
