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
  baasApiKeys, baasWebhookEndpoints, baasOauthClients, baasOauthTokens,
  BAAS_SCOPES, BAAS_EVENT_TYPES,
} from "@shared/schema";
import { generateApiKey } from "../api-public/middleware/api-key-auth";
import { logAudit } from "../audit";
import {
  generateClientId, generateClientSecret, sha256Hex,
} from "../api-public/oauth/tokens";
import { processPendingWebhookDeliveries, replayWebhookDelivery, replayDeadLetterForEndpoint, discardDeadLetterForEndpoint } from "../services/webhook-dispatcher";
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
  notifyOnFailure: z.boolean().default(true),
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
      await logAudit(req, "baas_api_key_created", "baas_api_key", inserted[0].id, {
        tenantId, name: parsed.data.name, scopes: parsed.data.scopes, environment: parsed.data.environment,
      });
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
      await logAudit(req, "baas_api_key_revoked", "baas_api_key", req.params.id, { tenantId });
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
        notifyOnFailure: parsed.data.notifyOnFailure,
      } as never).returning();
      await logAudit(req, "baas_webhook_endpoint_created", "baas_webhook_endpoint", inserted[0].id, {
        tenantId, url: parsed.data.url, eventTypes: parsed.data.eventTypes,
      });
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
        notifyOnFailure: z.boolean().optional(),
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
          notify_on_failure = COALESCE(${set.data.notifyOnFailure ?? null}::boolean, notify_on_failure),
          consecutive_failures = CASE WHEN COALESCE(${set.data.enabled ?? null}::boolean, enabled) = true
                                       AND ${set.data.enabled ?? null}::boolean IS NOT NULL
                                  THEN 0 ELSE consecutive_failures END,
          disabled_reason = CASE WHEN ${set.data.enabled ?? null}::boolean = true THEN NULL ELSE disabled_reason END,
          notified_near_threshold_at = CASE WHEN ${set.data.enabled ?? null}::boolean = true
                                            THEN NULL ELSE notified_near_threshold_at END,
          notified_disabled_at = CASE WHEN ${set.data.enabled ?? null}::boolean = true
                                       THEN NULL ELSE notified_disabled_at END,
          updated_at = NOW()
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId}
        RETURNING *
      `);
      const rows = (updated as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [];
      if (!rows.length) return res.status(404).json({ error: "not_found" });
      const r = rows[0];
      delete r.secret;
      await logAudit(req, "baas_webhook_endpoint_updated", "baas_webhook_endpoint", req.params.id, {
        tenantId, changes: set.data,
      });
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
      await logAudit(req, "baas_webhook_endpoint_deleted", "baas_webhook_endpoint", req.params.id, { tenantId });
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

  // Sanntids-tellere for "Leveringer"-fanen — pending / delivered / failed /
  // dead_letter siste 24 timer, pluss antall endepunkter nær BROKEN_THRESHOLD
  // (10 påfølgende feil — se webhook-dispatcher.ts).
  app.get(
    "/api/admin/developer/deliveries/stats",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const counts = await db.execute(sql`
        SELECT
          SUM(CASE WHEN status = 'pending'     THEN 1 ELSE 0 END)::int AS pending,
          SUM(CASE WHEN status = 'delivered'   THEN 1 ELSE 0 END)::int AS delivered,
          SUM(CASE WHEN status = 'failed'      THEN 1 ELSE 0 END)::int AS failed,
          SUM(CASE WHEN status = 'dead_letter' THEN 1 ELSE 0 END)::int AS dead_letter
        FROM baas_webhook_deliveries
        WHERE tenant_id = ${tenantId} AND created_at > NOW() - INTERVAL '24 hours'
      `);
      const failing = await db.execute(sql`
        SELECT COUNT(*)::int AS endpoints_near_broken
        FROM baas_webhook_endpoints
        WHERE tenant_id = ${tenantId} AND consecutive_failures > 5
      `);
      const c = ((counts as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0] ?? {};
      const f = ((failing as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0] ?? {};
      res.json({
        data: {
          pending: Number(c.pending ?? 0),
          delivered: Number(c.delivered ?? 0),
          failed: Number(c.failed ?? 0),
          dead_letter: Number(c.dead_letter ?? 0),
          endpoints_near_broken: Number(f.endpoints_near_broken ?? 0),
        },
      });
    }),
  );

  // Task #2542 — time-series for trend-graf i Leveringer-fanen.
  // Grupperer leveranser pr. time siste 24 timer, per status.
  // generate_series sikrer at hver time finnes selv om ingen leveranser
  // ble registrert i timen (gir en kontinuerlig x-akse i fronten).
  app.get(
    "/api/admin/developer/deliveries/stats/timeseries",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const rows = await db.execute(sql`
        WITH hours AS (
          SELECT generate_series(
            date_trunc('hour', NOW() - INTERVAL '23 hours'),
            date_trunc('hour', NOW()),
            INTERVAL '1 hour'
          ) AS bucket
        ),
        buckets AS (
          SELECT date_trunc('hour', created_at) AS bucket,
                 status,
                 COUNT(*)::int AS n
          FROM baas_webhook_deliveries
          WHERE tenant_id = ${tenantId}
            AND created_at > NOW() - INTERVAL '24 hours'
          GROUP BY 1, 2
        )
        SELECT h.bucket AS bucket,
               COALESCE(SUM(CASE WHEN b.status = 'pending'     THEN b.n END), 0)::int AS pending,
               COALESCE(SUM(CASE WHEN b.status = 'delivered'   THEN b.n END), 0)::int AS delivered,
               COALESCE(SUM(CASE WHEN b.status = 'failed'      THEN b.n END), 0)::int AS failed,
               COALESCE(SUM(CASE WHEN b.status = 'dead_letter' THEN b.n END), 0)::int AS dead_letter
        FROM hours h
        LEFT JOIN buckets b ON b.bucket = h.bucket
        GROUP BY h.bucket
        ORDER BY h.bucket ASC
      `);
      const data = ((rows as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? []).map((r) => ({
        bucket: r.bucket instanceof Date ? r.bucket.toISOString() : String(r.bucket),
        pending: Number(r.pending ?? 0),
        delivered: Number(r.delivered ?? 0),
        failed: Number(r.failed ?? 0),
        dead_letter: Number(r.dead_letter ?? 0),
      }));
      res.json({ data });
    }),
  );

  // Dead-letter-kø gruppert per endpoint. Brukes av Oversikt-fanen for å
  // vise "Replay alle"-knappen per endpoint som har dead_letter-leveringer.
  app.get(
    "/api/admin/developer/deliveries/dead-letter-by-endpoint",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const rows = await db.execute(sql`
        SELECT
          e.id AS endpoint_id,
          e.url AS endpoint_url,
          e.enabled AS endpoint_enabled,
          COUNT(d.id)::int AS dead_letter_count,
          MAX(d.updated_at) AS last_failed_at
        FROM baas_webhook_deliveries d
        JOIN baas_webhook_endpoints e ON e.id = d.endpoint_id
        WHERE d.tenant_id = ${tenantId} AND d.status = 'dead_letter'
        GROUP BY e.id, e.url, e.enabled
        ORDER BY dead_letter_count DESC
        LIMIT 50
      `);
      res.json({ data: (rows as unknown as { rows?: unknown[] }).rows ?? [] });
    }),
  );

  // Replay alle dead_letter-leveringer for ett endpoint på én knapp.
  app.post(
    "/api/admin/developer/webhooks/:id/replay-dead-letter",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const owned = await db.execute(sql`
        SELECT id FROM baas_webhook_endpoints
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId} LIMIT 1
      `);
      const ownedRows = (owned as unknown as { rows?: Array<{ id: string }> }).rows ?? [];
      if (!ownedRows.length) return res.status(404).json({ error: "not_found" });
      const result = await replayDeadLetterForEndpoint(req.params.id, tenantId);
      res.json({ data: result });
    }),
  );

  // Forkast alle dead_letter-leveringer for ett endpoint på én knapp. Setter
  // status='discarded' så rader forsvinner fra dead-letter-listene uten å
  // spilles av. Brukes når et endpoint var nede lenge og gamle events er
  // irrelevante. Returnerer antall forkastede rader.
  app.post(
    "/api/admin/developer/webhooks/:id/discard-dead-letter",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const owned = await db.execute(sql`
        SELECT id FROM baas_webhook_endpoints
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId} LIMIT 1
      `);
      const ownedRows = (owned as unknown as { rows?: Array<{ id: string }> }).rows ?? [];
      if (!ownedRows.length) return res.status(404).json({ error: "not_found" });
      const result = await discardDeadLetterForEndpoint(req.params.id, tenantId);
      res.json({ data: result });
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

  // ===== OAuth clients (Task #2304) =====
  app.get(
    "/api/admin/developer/oauth-clients",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const rows = await db.select({
        id: baasOauthClients.id,
        clientId: baasOauthClients.clientId,
        name: baasOauthClients.name,
        description: baasOauthClients.description,
        type: baasOauthClients.type,
        redirectUris: baasOauthClients.redirectUris,
        scopes: baasOauthClients.scopes,
        grantTypes: baasOauthClients.grantTypes,
        revokedAt: baasOauthClients.revokedAt,
        createdAt: baasOauthClients.createdAt,
      })
        .from(baasOauthClients)
        .where(sql`${baasOauthClients.tenantId} = ${tenantId}`)
        .orderBy(sql`${baasOauthClients.createdAt} DESC`);
      res.json({ data: rows });
    }),
  );

  const createClientSchema = z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(500).optional(),
    type: z.enum(["public", "confidential"]),
    redirectUris: z.array(z.string().url()).default([]),
    scopes: z.array(z.enum(BAAS_SCOPES)).min(1),
    grantTypes: z.array(z.enum(["authorization_code", "refresh_token", "client_credentials"]))
      .min(1).default(["authorization_code", "refresh_token"]),
  });

  app.post(
    "/api/admin/developer/oauth-clients",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      const ctx = req.tenantContext;
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const parsed = createClientSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({ error: "validation_error", issues: parsed.error.issues });
      }
      const data = parsed.data;
      // SSRF-vurdering på redirect-URI-er (samme guard som webhooks).
      for (const u of data.redirectUris) {
        try { await assertSafeWebhookUrl(u); }
        catch (err) {
          return res.status(400).json({ error: "unsafe_redirect_uri", url: u, message: (err as Error).message });
        }
      }
      const clientId = generateClientId();
      const secret = data.type === "confidential" ? generateClientSecret() : null;
      const inserted = await db.insert(baasOauthClients).values({
        tenantId,
        clientId,
        clientSecretHash: secret?.hash ?? null,
        name: data.name,
        description: data.description ?? null,
        type: data.type,
        redirectUris: data.redirectUris,
        scopes: data.scopes,
        grantTypes: data.grantTypes,
        createdByUserId: ctx?.userId ?? null,
      } as never).returning();
      await logAudit(req, "oauth_client_created", "baas_oauth_client", inserted[0].id, {
        tenantId, clientId, name: data.name, type: data.type, scopes: data.scopes, grantTypes: data.grantTypes,
      });
      res.status(201).json({
        data: { ...inserted[0], client_id: clientId, client_secret: secret?.raw ?? null },
      });
    }),
  );

  app.post(
    "/api/admin/developer/oauth-clients/:id/rotate-secret",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const rows = await db.select().from(baasOauthClients)
        .where(sql`${baasOauthClients.id} = ${req.params.id} AND ${baasOauthClients.tenantId} = ${tenantId}`)
        .limit(1);
      const c = rows[0];
      if (!c) return res.status(404).json({ error: "not_found" });
      if (c.type !== "confidential") return res.status(400).json({ error: "public_client_has_no_secret" });
      const secret = generateClientSecret();
      await db.execute(sql`
        UPDATE baas_oauth_clients SET client_secret_hash = ${secret.hash}, updated_at = NOW()
        WHERE id = ${c.id}
      `);
      // Revoker eksisterende tokens på roterte secret (CC-tokens er da
      // umiddelbart ugyldig — de må re-issue).
      await db.execute(sql`
        UPDATE baas_oauth_tokens SET revoked_at = NOW()
        WHERE client_id = ${c.id} AND grant_type = 'client_credentials' AND revoked_at IS NULL
      `);
      await logAudit(req, "oauth_client_secret_rotated", "baas_oauth_client", c.id, {
        tenantId, clientId: c.clientId,
      });
      res.json({ data: { client_secret: secret.raw } });
    }),
  );

  app.delete(
    "/api/admin/developer/oauth-clients/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      await db.execute(sql`
        UPDATE baas_oauth_clients SET revoked_at = NOW(), updated_at = NOW()
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId} AND revoked_at IS NULL
      `);
      // Revoker alle tokens utstedt av denne klienten.
      await db.execute(sql`
        UPDATE baas_oauth_tokens SET revoked_at = NOW()
        WHERE client_id = ${req.params.id} AND tenant_id = ${tenantId} AND revoked_at IS NULL
      `);
      await logAudit(req, "oauth_client_revoked", "baas_oauth_client", req.params.id, { tenantId });
      res.status(204).end();
    }),
  );

  // Aktive tokens for tenant-en — admin kan revokere enkelt-tokens.
  app.get(
    "/api/admin/developer/oauth-tokens",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const rows = await db.execute(sql`
        SELECT t.id, t.client_id, c.name AS client_name, c.client_id AS client_public_id,
               t.user_id, t.scopes, t.grant_type, t.expires_at, t.revoked_at, t.last_used_at, t.created_at
        FROM baas_oauth_tokens t
        JOIN baas_oauth_clients c ON c.id = t.client_id
        WHERE t.tenant_id = ${tenantId}
        ORDER BY t.created_at DESC
        LIMIT 200
      `);
      res.json({ data: (rows as unknown as { rows?: unknown[] }).rows ?? [] });
    }),
  );

  app.delete(
    "/api/admin/developer/oauth-tokens/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const tenantId = getTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      await db.execute(sql`
        UPDATE baas_oauth_tokens SET revoked_at = NOW()
        WHERE id = ${req.params.id} AND tenant_id = ${tenantId} AND revoked_at IS NULL
      `);
      await logAudit(req, "oauth_token_revoked", "baas_oauth_token", req.params.id, {
        tenantId, revokedBy: "admin",
      });
      res.status(204).end();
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
