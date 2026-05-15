// Task #2295 — Admin-konsoll for BaaS (API-nøkler, webhooks, leveranser, audit).
//
// Alle endepunkter krever requireAdmin + tenantContext (super-admin kan ikke
// gjøre cross-tenant uten ?tenantId override). Lager- og leverings-listene
// returnerer KUN egen tenant.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import {
  baasApiKeys, baasWebhookEndpoints, BAAS_SCOPES, BAAS_EVENT_TYPES,
} from "@shared/schema";
import { generateApiKey } from "../api-public/middleware/api-key-auth";
import { processPendingWebhookDeliveries, replayWebhookDelivery } from "../services/webhook-dispatcher";
import { tenantScopeMiddleware } from "../middleware/tenant-scope";
import { assertSafeImportUrl, assertResolvedHostIsPublic } from "../services/store-import/url-guard";
import { randomBytes } from "crypto";

// Webhook-URL skal aldri kunne peke til intern IP eller cloud-metadata.
// Vi gjenbruker SSRF-guarden fra store-import (samme klasse trussel).
async function assertSafeWebhookUrl(rawUrl: string): Promise<void> {
  const parsed = assertSafeImportUrl(rawUrl);
  await assertResolvedHostIsPublic(parsed.hostname);
}

const createKeySchema = z.object({
  name: z.string().min(1).max(120),
  scopes: z.array(z.enum(BAAS_SCOPES)).min(1),
  environment: z.enum(["live", "test"]).default("live"),
  rateLimitPerMin: z.number().int().positive().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

const createEndpointSchema = z.object({
  url: z.string().url(),
  eventTypes: z.array(z.string()).min(1),
  description: z.string().optional(),
  enabled: z.boolean().default(true),
});

function getTenantId(req: Request): string | null {
  return req.tenantContext?.tenantId ?? null;
}

export function registerAdminDeveloperRoutes(app: Express): void {
  app.use("/api/admin/developer", tenantScopeMiddleware);

  // Manifest: scopes + event-types for admin-UI dropdowns.
  app.get("/api/admin/developer/manifest", requireAdmin, (_req, res) => {
    res.json({ scopes: BAAS_SCOPES, eventTypes: BAAS_EVENT_TYPES });
  });

  // ===== API keys =====
  app.get(
    "/api/admin/developer/api-keys",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const rows = await db.select({
        id: baasApiKeys.id,
        name: baasApiKeys.name,
        keyPrefix: baasApiKeys.keyPrefix,
        scopes: baasApiKeys.scopes,
        environment: baasApiKeys.environment,
        rateLimitPerMin: baasApiKeys.rateLimitPerMin,
        lastUsedAt: baasApiKeys.lastUsedAt,
        revokedAt: baasApiKeys.revokedAt,
        expiresAt: baasApiKeys.expiresAt,
        createdAt: baasApiKeys.createdAt,
      })
        .from(baasApiKeys)
        .where(sql`${baasApiKeys.tenantId} = ${tenantId}`)
        .orderBy(sql`${baasApiKeys.createdAt} DESC`);
      res.json({ data: rows });
    }),
  );

  app.post(
    "/api/admin/developer/api-keys",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      const ctx = req.tenantContext;
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const parsed = createKeySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const { raw, prefix, hash } = generateApiKey(parsed.data.environment);
      const inserted = await db.insert(baasApiKeys).values({
        tenantId,
        organizationId: ctx?.organizationId ?? null,
        name: parsed.data.name,
        keyPrefix: prefix,
        keyHash: hash,
        scopes: parsed.data.scopes,
        environment: parsed.data.environment,
        rateLimitPerMin: parsed.data.rateLimitPerMin ?? null,
        expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
        createdByUserId: ctx?.userId ?? null,
      } as never).returning();
      // Return raw key ONCE.
      res.status(201).json({ data: { ...inserted[0], key: raw } });
    }),
  );

  app.delete(
    "/api/admin/developer/api-keys/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const result = await db.execute(sql`
        UPDATE baas_api_keys SET revoked_at = NOW()
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId} AND revoked_at IS NULL
        RETURNING id
      `);
      const rows = (result as unknown as { rows?: Array<{ id: string }> }).rows ?? [];
      if (!rows.length) return res.status(404).json({ error: "not_found" });
      res.status(204).end();
    }),
  );

  // ===== Webhook endpoints =====
  app.get(
    "/api/admin/developer/webhooks",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const rows = await db.select().from(baasWebhookEndpoints)
        .where(sql`${baasWebhookEndpoints.tenantId} = ${tenantId}`)
        .orderBy(sql`${baasWebhookEndpoints.createdAt} DESC`);
      res.json({ data: rows.map((r) => ({ ...r, secret: undefined })) });
    }),
  );

  app.post(
    "/api/admin/developer/webhooks",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const parsed = createEndpointSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      try { await assertSafeWebhookUrl(parsed.data.url); }
      catch (e) { return res.status(422).json({ error: "unsafe_webhook_url", detail: String(e instanceof Error ? e.message : e) }); }
      const secret = `whsec_${randomBytes(24).toString("base64url")}`;
      const inserted = await db.insert(baasWebhookEndpoints).values({
        tenantId,
        url: parsed.data.url,
        secret,
        eventTypes: parsed.data.eventTypes,
        description: parsed.data.description,
        enabled: parsed.data.enabled,
      } as never).returning();
      res.status(201).json({ data: { ...inserted[0], secret } });
    }),
  );

  app.patch(
    "/api/admin/developer/webhooks/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const set = z.object({
        enabled: z.boolean().optional(),
        eventTypes: z.array(z.string()).min(1).optional(),
        url: z.string().url().optional(),
        description: z.string().optional(),
      }).safeParse(req.body);
      if (!set.success) return res.status(422).json({ error: "validation_error", issues: set.error.issues });
      if (set.data.url) {
        try { await assertSafeWebhookUrl(set.data.url); }
        catch (e) { return res.status(422).json({ error: "unsafe_webhook_url", detail: String(e instanceof Error ? e.message : e) }); }
      }
      const updated = await db.execute(sql`
        UPDATE baas_webhook_endpoints SET
          enabled = COALESCE(${set.data.enabled ?? null}::boolean, enabled),
          url = COALESCE(${set.data.url ?? null}, url),
          description = COALESCE(${set.data.description ?? null}, description),
          event_types = COALESCE(${set.data.eventTypes ? sql`${set.data.eventTypes}::text[]` : sql`NULL`}, event_types),
          consecutive_failures = CASE WHEN COALESCE(${set.data.enabled ?? null}::boolean, enabled) = true
                                       AND ${set.data.enabled ?? null}::boolean IS NOT NULL
                                  THEN 0 ELSE consecutive_failures END,
          disabled_reason = CASE WHEN ${set.data.enabled ?? null}::boolean = true THEN NULL ELSE disabled_reason END,
          updated_at = NOW()
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId}
        RETURNING *
      `);
      const rows = (updated as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [];
      if (!rows.length) return res.status(404).json({ error: "not_found" });
      const r = rows[0];
      delete r.secret;
      res.json({ data: r });
    }),
  );

  app.delete(
    "/api/admin/developer/webhooks/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const result = await db.execute(sql`
        DELETE FROM baas_webhook_endpoints WHERE id = ${req.params.id} AND tenant_id = ${tenantId} RETURNING id
      `);
      const rows = (result as unknown as { rows?: Array<{ id: string }> }).rows ?? [];
      if (!rows.length) return res.status(404).json({ error: "not_found" });
      res.status(204).end();
    }),
  );

  // ===== Webhook deliveries =====
  app.get(
    "/api/admin/developer/deliveries",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? 50), 10) || 50));
      const endpointId = req.query.endpointId ? String(req.query.endpointId) : null;
      const status = req.query.status ? String(req.query.status) : null;
      const rows = await db.execute(sql`
        SELECT id, endpoint_id, event_id, event_type, status, attempt, response_code,
               error_message, next_retry_at, delivered_at, created_at, updated_at
        FROM baas_webhook_deliveries
        WHERE tenant_id = ${tenantId}
          ${endpointId ? sql`AND endpoint_id = ${endpointId}` : sql``}
          ${status ? sql`AND status = ${status}` : sql``}
        ORDER BY created_at DESC
        LIMIT ${limit}
      `);
      res.json({ data: (rows as unknown as { rows?: unknown[] }).rows ?? [] });
    }),
  );

  app.post(
    "/api/admin/developer/deliveries/:id/replay",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const ok = await replayWebhookDelivery(req.params.id, tenantId);
      if (!ok) return res.status(404).json({ error: "not_found" });
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/admin/developer/deliveries/process-due",
    requireAdmin,
    asyncHandler(async (req, res) => {
      // Global jobb — påvirker alle tenanter — derfor restricted til
      // platform_super_admin. Vanlige tenant-admins venter på scheduleren.
      const roles = (req.tenantContext?.roles ?? []) as string[];
      if (!roles.includes("platform_super_admin")) {
        return res.status(403).json({ error: "forbidden", detail: "platform_super_admin required" });
      }
      const result = await processPendingWebhookDeliveries(50);
      res.json(result);
    }),
  );

  // ===== Audit log + activity stats =====
  app.get(
    "/api/admin/developer/audit",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const limit = Math.min(500, Math.max(1, parseInt(String(req.query.limit ?? 100), 10) || 100));
      const rows = await db.execute(sql`
        SELECT id, api_key_id, method, route, status, latency_ms, ip, request_id, error_code, created_at
        FROM baas_api_audit_log
        WHERE tenant_id = ${tenantId}
        ORDER BY created_at DESC
        LIMIT ${limit}
      `);
      res.json({ data: (rows as unknown as { rows?: unknown[] }).rows ?? [] });
    }),
  );

  app.get(
    "/api/admin/developer/stats",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const stats = await db.execute(sql`
        SELECT
          COUNT(*)::int AS calls,
          AVG(latency_ms)::int AS avg_latency_ms,
          SUM(CASE WHEN status >= 500 THEN 1 ELSE 0 END)::int AS errors_5xx,
          SUM(CASE WHEN status >= 400 AND status < 500 THEN 1 ELSE 0 END)::int AS errors_4xx,
          SUM(CASE WHEN status = 429 THEN 1 ELSE 0 END)::int AS rate_limited
        FROM baas_api_audit_log
        WHERE tenant_id = ${tenantId} AND created_at > NOW() - INTERVAL '24 hours'
      `);
      const byRoute = await db.execute(sql`
        SELECT route, method, COUNT(*)::int AS calls, AVG(latency_ms)::int AS avg_latency_ms,
               SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END)::int AS errors
        FROM baas_api_audit_log
        WHERE tenant_id = ${tenantId} AND created_at > NOW() - INTERVAL '24 hours'
        GROUP BY route, method
        ORDER BY calls DESC
        LIMIT 20
      `);
      const overall = ((stats as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0] ?? {};
      const routes = (byRoute as unknown as { rows?: unknown[] }).rows ?? [];
      res.json({ data: { last24h: overall, byRoute: routes } });
    }),
  );
}
