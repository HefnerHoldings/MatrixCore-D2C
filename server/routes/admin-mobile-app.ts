// Task #2491 — Admin-API for Mobil-app-fanen.
//
// Endepunkter:
//   GET    /api/admin/mobile/devices                 — liste registrerte enheter
//   POST   /api/admin/mobile/push                    — send push til device/user/segment
//   GET    /api/admin/mobile/config                  — hent remote-config-rader
//   POST   /api/admin/mobile/config                  — opprett ny config-key
//   PATCH  /api/admin/mobile/config/:id              — oppdater config-key
//   DELETE /api/admin/mobile/config/:id              — deaktiver config-key
//   GET    /api/admin/mobile/applinks/:frontId       — hent AASA + assetlinks
//   GET    /api/admin/mobile/metadata-export/:frontId.zip — App Store / Play metadata-eksport
//
// Audit: alle skriv-operasjoner på remote-config logges via `logAudit`.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import archiver from "archiver";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { sendPush, type PushTarget } from "../services/push";
import { buildAppleAppSiteAssociation, buildAssetLinks } from "../services/push/deep-links";
import { pushAppStoreMetadata } from "../services/app-store-sync";

function asyncHandler(fn: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response) => {
    fn(req, res).catch((err) => {
      logger.error("admin-mobile", "Handler failed", { url: req.url, error: String(err) });
      if (!res.headersSent) res.status(500).json({ error: String(err) });
    });
  };
}

function tenantOf(req: Request): string {
  return req.tenantContext?.tenantId ?? "matrixcore";
}

const configCreateSchema = z.object({
  key: z.string().min(1).max(128),
  value: z.unknown(),
  appBundleId: z.string().optional().nullable(),
  appVersionMin: z.string().optional().nullable(),
  appVersionMax: z.string().optional().nullable(),
  osFilter: z.enum(["ios", "android", "web"]).optional().nullable(),
  segmentId: z.string().optional().nullable(),
  ttlSeconds: z.number().int().positive().max(86400).optional(),
  isActive: z.boolean().optional(),
});

const configPatchSchema = configCreateSchema.partial();

const metadataCreateSchema = z.object({
  frontId: z.string().min(1),
  platform: z.enum(["apple", "google"]),
  locale: z.string().min(2).max(10),
  name: z.string().min(1).max(120),
  subtitle: z.string().max(30).optional().nullable(),
  shortDescription: z.string().max(80).optional().nullable(),
  description: z.string().max(4000).optional().nullable(),
  keywords: z.string().max(200).optional().nullable(),
  whatsNew: z.string().max(4000).optional().nullable(),
  screenshots: z.array(z.string().url()).optional(),
  privacyUrl: z.string().url().optional().nullable(),
  supportUrl: z.string().url().optional().nullable(),
  marketingUrl: z.string().url().optional().nullable(),
});

const metadataPatchSchema = metadataCreateSchema.partial();

const metadataSyncSchema = z.object({
  appBundleId: z.string().min(1),
  appVersion: z.string().min(1),
});

const pushSendSchema = z.object({
  target: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("device"), deviceId: z.string() }),
    z.object({ kind: z.literal("user"), userId: z.string() }),
    z.object({ kind: z.literal("segment"), segmentId: z.string() }),
  ]),
  payload: z.object({
    title: z.string().min(1).max(200),
    body: z.string().min(1).max(1000),
    link: z.string().url().optional(),
    data: z.record(z.string(), z.string()).optional(),
    sound: z.string().optional(),
    badge: z.number().int().nonnegative().optional(),
    category: z.string().optional(),
  }),
});

export function registerAdminMobileAppRoutes(app: Express): void {
  app.get(
    "/api/admin/mobile/devices",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const limit = Math.min(parseInt(String(req.query.limit ?? "100"), 10) || 100, 500);
      const r = await db.execute(sql`
        SELECT id, device_id, push_token IS NOT NULL AS has_push, os, os_version,
               app_version, app_bundle_id, locale, user_id, last_seen_at,
               unregistered_at, created_at
        FROM mobile_devices
        WHERE tenant_id = ${tenantId}
        ORDER BY last_seen_at DESC
        LIMIT ${limit}
      `);
      res.json({ devices: ((r as unknown as { rows?: unknown[] }).rows) ?? [] });
    }),
  );

  app.post(
    "/api/admin/mobile/push",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const parsed = pushSendSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const result = await sendPush(tenantId, parsed.data.target as PushTarget, parsed.data.payload);
      await logAudit(req, "send_push", "mobile_push", null, {
        target: parsed.data.target,
        title: parsed.data.payload.title,
        ...result,
      });
      res.json({ result });
    }),
  );

  app.get(
    "/api/admin/mobile/config",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const r = await db.execute(sql`
        SELECT id, app_bundle_id, key, value, app_version_min, app_version_max,
               os_filter, segment_id, ttl_seconds, is_active, updated_by,
               created_at, updated_at
        FROM app_remote_config
        WHERE tenant_id = ${tenantId}
        ORDER BY key ASC, app_version_min DESC NULLS LAST
      `);
      res.json({ configs: ((r as unknown as { rows?: unknown[] }).rows) ?? [] });
    }),
  );

  app.post(
    "/api/admin/mobile/config",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const parsed = configCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const c = parsed.data;
      const userId = req.session?.userId ?? null;
      const inserted = await db.execute(sql`
        INSERT INTO app_remote_config (
          tenant_id, app_bundle_id, key, value, app_version_min, app_version_max,
          os_filter, segment_id, ttl_seconds, is_active, updated_by
        ) VALUES (
          ${tenantId}, ${c.appBundleId ?? null}, ${c.key}, ${JSON.stringify(c.value)}::jsonb,
          ${c.appVersionMin ?? null}, ${c.appVersionMax ?? null},
          ${c.osFilter ?? null}, ${c.segmentId ?? null},
          ${c.ttlSeconds ?? 300}, ${c.isActive ?? true}, ${userId}
        )
        RETURNING *
      `);
      const row = ((inserted as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
      await logAudit(req, "create", "app_remote_config", String(row?.id ?? ""), { key: c.key, value: c.value });
      res.json({ config: row });
    }),
  );

  app.patch(
    "/api/admin/mobile/config/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const parsed = configPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const c = parsed.data;
      const userId = req.session?.userId ?? null;
      const updated = await db.execute(sql`
        UPDATE app_remote_config SET
          value = COALESCE(${c.value !== undefined ? JSON.stringify(c.value) : null}::jsonb, value),
          app_bundle_id = COALESCE(${c.appBundleId ?? null}, app_bundle_id),
          app_version_min = COALESCE(${c.appVersionMin ?? null}, app_version_min),
          app_version_max = COALESCE(${c.appVersionMax ?? null}, app_version_max),
          os_filter = COALESCE(${c.osFilter ?? null}, os_filter),
          segment_id = COALESCE(${c.segmentId ?? null}, segment_id),
          ttl_seconds = COALESCE(${c.ttlSeconds ?? null}, ttl_seconds),
          is_active = COALESCE(${c.isActive ?? null}, is_active),
          updated_by = ${userId},
          updated_at = NOW()
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId}
        RETURNING *
      `);
      const row = ((updated as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
      if (!row) return res.status(404).json({ error: "config_not_found" });
      await logAudit(req, "update", "app_remote_config", req.params.id, c as Record<string, unknown>);
      res.json({ config: row });
    }),
  );

  app.delete(
    "/api/admin/mobile/config/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const r = await db.execute(sql`
        UPDATE app_remote_config SET is_active = false, updated_at = NOW()
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId}
        RETURNING id
      `);
      const rows = ((r as unknown as { rows?: Array<{ id: string }> }).rows) ?? [];
      if (rows.length === 0) return res.status(404).json({ error: "config_not_found" });
      await logAudit(req, "deactivate", "app_remote_config", req.params.id, {});
      res.status(204).send();
    }),
  );

  // Universal links / app links ========================================
  // Returnerer JSON-strengen som skal serveres på storefront-domenet under
  // `/.well-known/`. Tenant kan kopiere ut, eller storefront kan hente
  // direkte ved request-tid.
  app.get(
    "/api/admin/mobile/applinks/:frontId",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const front = await db.execute(sql`
        SELECT id, settings FROM fronts
        WHERE id = ${req.params.frontId} AND tenant_id = ${tenantId}
        LIMIT 1
      `);
      const row = ((front as unknown as { rows?: Array<{ id: string; settings: Record<string, unknown> | null }> }).rows ?? [])[0];
      if (!row) return res.status(404).json({ error: "front_not_found" });
      const cfg = (row.settings as { mobileApp?: { appleAppIds?: string[]; androidApps?: Array<{ packageName: string; sha256Fingerprints: string[] }> } } | null)?.mobileApp ?? {};
      const linkCfg = {
        appleAppIds: cfg.appleAppIds ?? [],
        androidApps: cfg.androidApps ?? [],
      };
      res.json({
        aasa: buildAppleAppSiteAssociation(linkCfg),
        assetlinks: buildAssetLinks(linkCfg),
      });
    }),
  );

  // App Store metadata CRUD + sync =====================================
  app.get(
    "/api/admin/mobile/metadata",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const frontFilter = req.query.frontId ? String(req.query.frontId) : null;
      const r = await db.execute(sql`
        SELECT id, front_id, platform, locale, name, subtitle,
               short_description, description, keywords, whats_new,
               screenshots, privacy_url, support_url, marketing_url,
               sync_status, sync_error, last_synced_at, last_synced_version,
               created_at, updated_at
        FROM app_store_metadata
        WHERE tenant_id = ${tenantId}
          AND (${frontFilter}::text IS NULL OR front_id = ${frontFilter})
        ORDER BY front_id, platform, locale
      `);
      res.json({ metadata: ((r as unknown as { rows?: unknown[] }).rows) ?? [] });
    }),
  );

  app.post(
    "/api/admin/mobile/metadata",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const parsed = metadataCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const m = parsed.data;
      const inserted = await db.execute(sql`
        INSERT INTO app_store_metadata (
          tenant_id, front_id, platform, locale, name, subtitle,
          short_description, description, keywords, whats_new,
          screenshots, privacy_url, support_url, marketing_url,
          sync_status
        ) VALUES (
          ${tenantId}, ${m.frontId}, ${m.platform}, ${m.locale}, ${m.name},
          ${m.subtitle ?? null}, ${m.shortDescription ?? null},
          ${m.description ?? null}, ${m.keywords ?? null}, ${m.whatsNew ?? null},
          ${JSON.stringify(m.screenshots ?? [])}::jsonb,
          ${m.privacyUrl ?? null}, ${m.supportUrl ?? null}, ${m.marketingUrl ?? null},
          'pending'
        )
        ON CONFLICT (tenant_id, front_id, platform, locale) DO UPDATE SET
          name = EXCLUDED.name,
          subtitle = EXCLUDED.subtitle,
          short_description = EXCLUDED.short_description,
          description = EXCLUDED.description,
          keywords = EXCLUDED.keywords,
          whats_new = EXCLUDED.whats_new,
          screenshots = EXCLUDED.screenshots,
          privacy_url = EXCLUDED.privacy_url,
          support_url = EXCLUDED.support_url,
          marketing_url = EXCLUDED.marketing_url,
          sync_status = 'pending',
          updated_at = NOW()
        RETURNING *
      `);
      const row = ((inserted as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
      await logAudit(req, "upsert", "app_store_metadata", String(row?.id ?? ""), {
        frontId: m.frontId, platform: m.platform, locale: m.locale,
      });
      res.json({ metadata: row });
    }),
  );

  app.patch(
    "/api/admin/mobile/metadata/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const parsed = metadataPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const m = parsed.data;
      const updated = await db.execute(sql`
        UPDATE app_store_metadata SET
          name = COALESCE(${m.name ?? null}, name),
          subtitle = COALESCE(${m.subtitle ?? null}, subtitle),
          short_description = COALESCE(${m.shortDescription ?? null}, short_description),
          description = COALESCE(${m.description ?? null}, description),
          keywords = COALESCE(${m.keywords ?? null}, keywords),
          whats_new = COALESCE(${m.whatsNew ?? null}, whats_new),
          screenshots = COALESCE(${m.screenshots ? JSON.stringify(m.screenshots) : null}::jsonb, screenshots),
          privacy_url = COALESCE(${m.privacyUrl ?? null}, privacy_url),
          support_url = COALESCE(${m.supportUrl ?? null}, support_url),
          marketing_url = COALESCE(${m.marketingUrl ?? null}, marketing_url),
          sync_status = 'pending',
          updated_at = NOW()
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId}
        RETURNING *
      `);
      const row = ((updated as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
      if (!row) return res.status(404).json({ error: "metadata_not_found" });
      await logAudit(req, "update", "app_store_metadata", req.params.id, m as Record<string, unknown>);
      res.json({ metadata: row });
    }),
  );

  app.delete(
    "/api/admin/mobile/metadata/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const r = await db.execute(sql`
        DELETE FROM app_store_metadata
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId}
        RETURNING id
      `);
      const rows = ((r as unknown as { rows?: Array<{ id: string }> }).rows) ?? [];
      if (rows.length === 0) return res.status(404).json({ error: "metadata_not_found" });
      await logAudit(req, "delete", "app_store_metadata", req.params.id, {});
      res.status(204).send();
    }),
  );

  // Push lokalisert metadata til App Store Connect eller Google Play.
  // Caller oppgir appBundleId + appVersion eksplisitt (versjons-spesifikk
  // metadata er hovedregelen i begge stores).
  app.post(
    "/api/admin/mobile/metadata/:id/sync",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const parsed = metadataSyncSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const { appBundleId, appVersion } = parsed.data;
      const lookup = await db.execute(sql`
        SELECT id, platform, locale, name, subtitle, short_description,
               description, keywords, whats_new, privacy_url, support_url,
               marketing_url
        FROM app_store_metadata
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId}
        LIMIT 1
      `);
      const row = ((lookup as unknown as { rows?: Array<{
        id: string; platform: string; locale: string; name: string;
        subtitle: string | null; short_description: string | null;
        description: string | null; keywords: string | null;
        whats_new: string | null; privacy_url: string | null;
        support_url: string | null; marketing_url: string | null;
      }> }).rows ?? [])[0];
      if (!row) return res.status(404).json({ error: "metadata_not_found" });

      await db.execute(sql`
        UPDATE app_store_metadata SET sync_status = 'syncing', updated_at = NOW()
        WHERE id = ${row.id}
      `);

      const result = await pushAppStoreMetadata({
        appBundleId,
        platform: row.platform === "apple" ? "apple" : "google",
        locale: row.locale,
        appVersion,
        name: row.name,
        subtitle: row.subtitle,
        shortDescription: row.short_description,
        description: row.description,
        keywords: row.keywords,
        whatsNew: row.whats_new,
        privacyUrl: row.privacy_url,
        supportUrl: row.support_url,
        marketingUrl: row.marketing_url,
      });

      const newStatus = result.ok ? "synced" : "failed";
      await db.execute(sql`
        UPDATE app_store_metadata SET
          sync_status = ${newStatus},
          sync_error = ${result.ok ? null : (result.reason ?? "unknown")},
          last_synced_at = CASE WHEN ${result.ok} THEN NOW() ELSE last_synced_at END,
          last_synced_version = CASE WHEN ${result.ok} THEN ${appVersion} ELSE last_synced_version END,
          updated_at = NOW()
        WHERE id = ${row.id}
      `);

      await logAudit(req, "sync", "app_store_metadata", row.id, {
        platform: row.platform, locale: row.locale, appVersion,
        ok: result.ok, reason: result.reason,
      });

      if (!result.ok) {
        logger.warn("admin-mobile", "App store metadata sync failed", {
          tenantId, metadataId: row.id, reason: result.reason,
        });
        return res.status(502).json({ ok: false, reason: result.reason });
      }
      res.json({ ok: true, externalId: result.externalId });
    }),
  );

  // App Store / Play Console metadata-eksport som ZIP.
  app.get(
    "/api/admin/mobile/metadata-export/:frontId.zip",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = tenantOf(req);
      const front = await db.execute(sql`
        SELECT f.id, f.name, f.settings, f.brand_id, b.logo_url
        FROM fronts f
        LEFT JOIN brands b ON b.id = f.brand_id
        WHERE f.id = ${req.params.frontId} AND f.tenant_id = ${tenantId}
        LIMIT 1
      `);
      const frontRow = ((front as unknown as { rows?: Array<{ id: string; name: string; settings: Record<string, unknown> | null; brand_id: string | null; logo_url: string | null }> }).rows ?? [])[0];
      if (!frontRow) return res.status(404).json({ error: "front_not_found" });

      // Forsøk å bygge faktiske icon-PNG-er fra brand-logo via Sharp
      // (1024x1024 for App Store, 512x512 for Play Store). Hvis logo
      // mangler eller fetch/transform feiler faller vi tilbake til
      // README-stub slik at ZIP-en alltid genereres.
      const iconAssets: { appstore1024?: Buffer; playstore512?: Buffer; iconError?: string } = {};
      if (frontRow.logo_url) {
        try {
          // SSRF-vern: bruk safeFetchBuffer som blokkerer loopback,
          // private IP-er og .internal/.local. Bilder ≤ 5 MB.
          const { safeFetchBuffer } = await import("../services/safe-url-fetch");
          const sharp = (await import("sharp")).default;
          const fetched = await safeFetchBuffer(frontRow.logo_url, {
            allowInsecure: process.env.STOREFRONT_DEPLOY_ALLOW_INSECURE === "true",
            maxBytes: 5 * 1024 * 1024,
            timeoutMs: 10_000,
          });
          iconAssets.appstore1024 = await sharp(fetched.buffer)
            .resize(1024, 1024, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
            .png().toBuffer();
          iconAssets.playstore512 = await sharp(fetched.buffer)
            .resize(512, 512, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
            .png().toBuffer();
        } catch (err) {
          iconAssets.iconError = `icon_render_error:${String(err).slice(0, 80)}`;
        }
      } else {
        iconAssets.iconError = "no_brand_logo";
      }

      // Hent topp 8 produkter — kortbeskrivelser brukes som "What's New"-tekst
      // og produktbeskrivelser samles for screenshots-kontekst.
      const products = await db.execute(sql`
        SELECT id, name, description, image_url
        FROM products
        WHERE tenant_id = ${tenantId}
        ORDER BY created_at DESC
        LIMIT 8
      `);
      const productRows = ((products as unknown as { rows?: Array<{ name: string; description: string | null; image_url: string | null }> }).rows) ?? [];

      const metadata = {
        appName: frontRow.name,
        shortDescription: `${frontRow.name} — handle direkte i appen`,
        longDescription: productRows.map((p) => `${p.name}: ${p.description ?? ""}`).join("\n\n"),
        keywords: productRows.map((p) => p.name).slice(0, 10).join(","),
        privacyUrl: `${(frontRow.settings as { publicUrl?: string } | null)?.publicUrl ?? ""}/personvern`,
        supportUrl: `${(frontRow.settings as { publicUrl?: string } | null)?.publicUrl ?? ""}/min-side`,
      };

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="metadata-${frontRow.id}.zip"`);
      const zip = archiver("zip", { zlib: { level: 9 } });
      zip.pipe(res);
      zip.append(JSON.stringify(metadata, null, 2), { name: "appstore/metadata.json" });
      zip.append(metadata.longDescription, { name: "appstore/description.txt" });
      zip.append(metadata.shortDescription, { name: "appstore/promotional_text.txt" });
      zip.append(metadata.keywords, { name: "appstore/keywords.txt" });
      zip.append(JSON.stringify(metadata, null, 2), { name: "playstore/metadata.json" });
      zip.append(metadata.longDescription, { name: "playstore/full_description.txt" });
      zip.append(metadata.shortDescription, { name: "playstore/short_description.txt" });
      // Faktiske icon-PNG-er hvis brand-logo var tilgjengelig, ellers
      // README-stub med årsak.
      if (iconAssets.appstore1024) {
        zip.append(iconAssets.appstore1024, { name: "appstore/icon-1024.png" });
      } else {
        zip.append(`Auto-generering hoppet over: ${iconAssets.iconError ?? "unknown"}.\nDrop 1024x1024 app-icon.png her.\n`, { name: "appstore/icon-1024-README.txt" });
      }
      if (iconAssets.playstore512) {
        zip.append(iconAssets.playstore512, { name: "playstore/icon-512.png" });
      } else {
        zip.append(`Auto-generering hoppet over: ${iconAssets.iconError ?? "unknown"}.\nDrop 512x512 app-icon.png her.\n`, { name: "playstore/icon-512-README.txt" });
      }
      // Screenshots må fortsatt curates manuelt — verifisert tenant-spesifikt
      // visuelt innhold er utenfor scope for auto-generering.
      zip.append("Drop landscape screenshots her (1290x2796 / 2796x1290).\n", { name: "appstore/screenshots-README.txt" });
      zip.append("Drop 1024x500 feature-graphic + screenshots her.\n", { name: "playstore/graphics-README.txt" });
      await logAudit(req, "export", "mobile_metadata", req.params.frontId, { products: productRows.length });
      await zip.finalize();
    }),
  );
}
