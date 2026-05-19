// Task #2861 — Admin-endepunkter for outbound WooCommerce-push.
//
// Disse endepunktene driver "to-veis sync"-seksjonen i WooCommerceTab:
// status per site, bulk resync, enkelt-resync, konflikt-liste og
// konflikt-resolusjon. Mounter samme måte som woo-connection-routene
// (registerWooPushRoutes kalt fra `server/routes.ts`).

import type { Express } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { sites } from "@shared/schema/system";
import {
  bulkResync,
  getSitePushStatus,
  listConflicts,
  pushProductToSite,
  resolveConflict,
} from "../services/woocommerce/push-sync";
import {
  requireAdmin,
  requireSection,
  requireEditPermission,
} from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";

const TAG = "WooPush";

const modeSchema = z.object({
  mode: z.enum(["consumer", "master"]),
});

const resyncSchema = z.object({
  siteId: z.string().min(1),
  productIds: z.array(z.string().min(1)).optional(),
  force: z.boolean().optional(),
});

const singleResyncSchema = z.object({
  siteId: z.string().min(1),
  productId: z.string().min(1),
  force: z.boolean().optional(),
});

const resolveSchema = z.object({
  resolution: z.enum(["keep_external", "overwrite"]),
});

export function registerWooPushRoutes(app: Express): void {
  // Status per site — KPI'er for to-veis sync-panelet.
  app.get(
    "/api/admin/woo/push-status",
    requireAdmin,
    requireSection("system"),
    async (_req, res) => {
      try {
        const status = await getSitePushStatus();
        res.json(status);
      } catch (err) {
        logger.error(TAG, "Push-status feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Klarte ikke å hente push-status" });
      }
    },
  );

  // Toggle sync-modus per site (consumer ↔ master).
  app.patch(
    "/api/admin/woo/sites/:id/sync-mode",
    requireAdmin,
    requireSection("system"),
    requireEditPermission,
    async (req, res) => {
      const parsed = modeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ error: parsed.error.errors[0]?.message ?? "Ugyldig data" });
      }
      try {
        const [updated] = await db
          .update(sites)
          .set({ wooSyncMode: parsed.data.mode, updatedAt: new Date() })
          .where(eq(sites.id, req.params.id))
          .returning({ id: sites.id, wooSyncMode: sites.wooSyncMode });
        if (!updated) return res.status(404).json({ error: "Site finnes ikke" });
        await logAudit(req, "woo.sync_mode_changed", "site", req.params.id, {
          mode: parsed.data.mode,
        });
        res.json(updated);
      } catch (err) {
        logger.error(TAG, "Sync-modus-endring feilet", {
          siteId: req.params.id,
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Klarte ikke å endre modus" });
      }
    },
  );

  // Bulk resync — pusher alle aktive produkter for en site.
  app.post(
    "/api/admin/woo/push/resync",
    requireAdmin,
    requireSection("system"),
    requireEditPermission,
    async (req, res) => {
      const parsed = resyncSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ error: parsed.error.errors[0]?.message ?? "Ugyldig data" });
      }
      try {
        const summary = await bulkResync(parsed.data.siteId, {
          productIds: parsed.data.productIds,
          force: parsed.data.force,
        });
        await logAudit(req, "woo.bulk_resync", "site", parsed.data.siteId, {
          scanned: summary.scanned,
          pushed: summary.pushed,
          conflicts: summary.conflicts,
          errors: summary.errors,
          force: !!parsed.data.force,
        });
        res.json(summary);
      } catch (err) {
        logger.error(TAG, "Bulk resync feilet", {
          siteId: parsed.data.siteId,
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Bulk resync feilet" });
      }
    },
  );

  // Enkelt produkt-resync.
  app.post(
    "/api/admin/woo/push/product",
    requireAdmin,
    requireSection("system"),
    requireEditPermission,
    async (req, res) => {
      const parsed = singleResyncSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ error: parsed.error.errors[0]?.message ?? "Ugyldig data" });
      }
      try {
        const result = await pushProductToSite(
          parsed.data.siteId,
          parsed.data.productId,
          { forceOverwrite: parsed.data.force },
        );
        await logAudit(req, "woo.product_resync", "product", parsed.data.productId, {
          siteId: parsed.data.siteId,
          status: result.status,
          force: !!parsed.data.force,
        });
        res.json(result);
      } catch (err) {
        logger.error(TAG, "Enkelt-resync feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Enkelt-resync feilet" });
      }
    },
  );

  // Liste over åpne konflikter (alle sites eller filtrert).
  app.get(
    "/api/admin/woo/push/conflicts",
    requireAdmin,
    requireSection("system"),
    async (req, res) => {
      const siteId = typeof req.query.siteId === "string" ? req.query.siteId : undefined;
      const limit = Math.max(1, Math.min(Number(req.query.limit ?? 50) || 50, 200));
      try {
        const items = await listConflicts(siteId, limit);
        res.json(items);
      } catch (err) {
        logger.error(TAG, "Konflikt-liste feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Klarte ikke å hente konflikter" });
      }
    },
  );

  // Løs én konflikt: behold ekstern eller overskriv Woo.
  app.post(
    "/api/admin/woo/push/conflicts/:id/resolve",
    requireAdmin,
    requireSection("system"),
    requireEditPermission,
    async (req, res) => {
      const parsed = resolveSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ error: parsed.error.errors[0]?.message ?? "Ugyldig data" });
      }
      try {
        const result = await resolveConflict(req.params.id, parsed.data.resolution);
        await logAudit(req, "woo.conflict_resolved", "woo_sync_state", req.params.id, {
          resolution: parsed.data.resolution,
          status: result.status,
        });
        res.json(result);
      } catch (err) {
        logger.error(TAG, "Konflikt-resolusjon feilet", {
          id: req.params.id,
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Klarte ikke å løse konflikt" });
      }
    },
  );
}
