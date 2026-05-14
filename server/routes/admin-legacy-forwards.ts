// Task #585 — Admin-API for å lese telemetri om hvilke v1-endepunkter
// som fortsatt round-tripper gjennom legacy-koden via `callLegacy`.
//
// In-memory teller (rullerende 24t-vindu) inkrementeres inni `callLegacy`
// i `server/routes/storefront-v1.ts`. Dette endepunktet eksponerer en
// snapshot for admin-dashbordet (storefront-deploy-panelet) slik at
// drift kan se "i siste 1h/24h, hvor mange /portal/me-kall gikk
// fortsatt via legacy?". Når et endepunkt har 0 forwards over en
// lengre periode er det trygt å løfte ut av legacy-stien.
//
// Task #2270 — Eksponerer også retention-konfig for den nattlige
// `storefront_legacy_forwards_prune`-jobben (GET/PUT + manuell run-now)
// så drift kan justere retention fra admin-panelet uten å kjøre rå SQL.
// Mønster speiler `ai-suggestion-latency-retention` /
// `storefront-product-events-retention`-rutene.

import type { Express } from "express";
import { eq } from "drizzle-orm";
import { requireAdmin, requireSuperAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { db } from "../db";
import { users } from "@shared/schema";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { snapshotLegacyForwards } from "../services/legacy-forwarding-telemetry";
import {
  STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS,
  getStorefrontLegacyForwardsPruneLastRun,
  getStorefrontLegacyForwardsPruneLastSuccessAt,
  getStorefrontLegacyForwardsRetentionSettings,
  processStorefrontLegacyForwardsPrune,
  storefrontLegacyForwardsRetentionInputSchema,
  updateStorefrontLegacyForwardsRetentionSettings,
} from "../scheduler/storefront-legacy-forwards-prune";

export function registerAdminLegacyForwardsRoutes(app: Express): void {
  app.get(
    "/api/admin/storefront-legacy-forwards",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await snapshotLegacyForwards());
    }),
  );

  // Task #2269 — Prune-status (siste kjøring + stale-watch) for
  // `storefront_legacy_forwards_prune`-jobben. Drift bruker dette til å
  // bekrefte at den nattlige opprydningen faktisk kjører.
  app.get(
    "/api/admin/storefront-legacy-forwards/prune-status",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const [lastRun, lastSuccessAt] = await Promise.all([
        getStorefrontLegacyForwardsPruneLastRun(),
        getStorefrontLegacyForwardsPruneLastSuccessAt(),
      ]);
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS;
      res.json({
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS / 3_600_000),
      });
    }),
  );

  // Task #2272 — La drift trigge legacy-forwards-prunen manuelt fra admin
  // (uten å vente på den nattlige scheduleren) under prune-status-stien
  // som klienten (LegacyForwardsPruneStatusBlock) bruker. Speiler
  // `/api/admin/storefront-product-events-retention/run-now`. Superadmin-only.
  app.post(
    "/api/admin/storefront-legacy-forwards/prune-status/run-now",
    requireSuperAdmin,
    asyncHandler(async (req, res) => {
      try {
        const result = await processStorefrontLegacyForwardsPrune();
        await logAudit(
          req,
          "storefront_legacy_forwards_prune_run_now",
          "system_settings",
          "storefront_legacy_forwards_retention",
          { result },
        );
        const lastRun = await getStorefrontLegacyForwardsPruneLastRun();
        const ok = result.status !== "failed";
        res.json({
          ok,
          result,
          lastRun,
          ...(ok ? {} : { error: result.reason ?? "Prune-jobben rapporterte feil" }),
        });
      } catch (error) {
        logger.error("AdminLegacyForwards", "prune run-now feilet", { error: String(error) });
        res.status(500).json({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }),
  );

  // Task #2270 — Retention-config GET/PUT + manuell run-now.
  app.get("/api/admin/storefront-legacy-forwards/retention", requireAdmin, async (_req, res) => {
    try {
      const settings = await getStorefrontLegacyForwardsRetentionSettings();
      const lastRun = await getStorefrontLegacyForwardsPruneLastRun();
      const lastSuccessAt = await getStorefrontLegacyForwardsPruneLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS;
      res.json({
        settings,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS / 3_600_000),
      });
    } catch (error) {
      logger.error("AdminLegacyForwards", "Hente storefront-legacy-forwards-retention feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente konfig" });
    }
  });

  app.put("/api/admin/storefront-legacy-forwards/retention", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId, email: users.email })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan endre retention" });
      }
      const parsed = storefrontLegacyForwardsRetentionInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig konfig", issues: parsed.error.flatten() });
      }
      const next = await updateStorefrontLegacyForwardsRetentionSettings(parsed.data, u.email ?? userId);
      await logAudit(req, "storefront_legacy_forwards_retention_update", "system_settings", "storefront_legacy_forwards_retention", { next });
      const lastRun = await getStorefrontLegacyForwardsPruneLastRun();
      const lastSuccessAt = await getStorefrontLegacyForwardsPruneLastSuccessAt();
      const ageMs = lastSuccessAt ? Date.now() - new Date(lastSuccessAt).getTime() : null;
      const isStale = ageMs === null ? true : ageMs > STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS;
      res.json({
        settings: next,
        lastRun,
        lastSuccessAt,
        isStale,
        staleThresholdHours: Math.round(STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS / 3_600_000),
      });
    } catch (error) {
      logger.error("AdminLegacyForwards", "Oppdatere storefront-legacy-forwards-retention feilet", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere konfig" });
    }
  });

  app.post("/api/admin/storefront-legacy-forwards/retention/run-now", requireAdmin, async (req, res) => {
    try {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Ingen sesjon" });
      const [u] = await db.select({ frontId: users.frontId })
        .from(users).where(eq(users.id, userId)).limit(1);
      if (!u || u.frontId !== null) {
        return res.status(403).json({ error: "Kun superadmin kan kjøre prune manuelt" });
      }
      const result = await processStorefrontLegacyForwardsPrune();
      await logAudit(req, "storefront_legacy_forwards_retention_run_now", "system_settings", "storefront_legacy_forwards_retention", { result });
      const lastRun = await getStorefrontLegacyForwardsPruneLastRun();
      const ok = result.status !== "failed";
      res.json({
        ok,
        result,
        lastRun,
        ...(ok ? {} : { error: result.reason ?? "Prune-jobben rapporterte feil" }),
      });
    } catch (error) {
      logger.error("AdminLegacyForwards", "storefront-legacy-forwards-retention run-now feilet", { error: String(error) });
      res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  });
}
