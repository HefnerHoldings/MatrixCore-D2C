// Task #2440 — Admin-API for CDP MVP-1.
//
// - Source-keys CRUD (list/create/revoke).
// - Customer-Hub: siste 100 cdp_events for én kunde.
// - Event-stream: live-feed (sist N events for tenant, polling).
// - "Eksporter segment": henter destinasjoner koblet til segmentet og
//   trigger manuell sync — gjenbruker `runDestinationSync` med
//   `triggeredByUserId` for full audit-trail.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  cdpDestinations,
  cdpDestinationSyncs,
  cdpEvents,
  cdpSourceKeys,
} from "@shared/schema";
import { requireTenantContext, type TenantContext } from "../middleware/tenant-scope";
import { createSourceKey, revokeSourceKey, listSourceKeys } from "../services/cdp/source-keys";
import { runDestinationSync } from "../services/cdp/reverse-etl";

interface ScopedAdmin { ctx: TenantContext; isSuperAdmin: boolean }
function scopedAdmin(req: Request, res: Response): ScopedAdmin | null {
  const ctx = requireTenantContext(req);
  if (!ctx) { res.status(403).json({ error: "tenant_context_required" }); return null; }
  if (!ctx.tenantId && !ctx.roles.includes("platform_super_admin")) {
    res.status(403).json({ error: "tenant_required" }); return null;
  }
  return { ctx, isSuperAdmin: ctx.roles.includes("platform_super_admin") };
}

function tenantFilterSql(scope: ScopedAdmin, column: string) {
  if (scope.isSuperAdmin && !scope.ctx.tenantId) return sql`TRUE`;
  const tid = scope.ctx.tenantId ?? null;
  return tid === null
    ? sql.raw(`${column} IS NULL`)
    : sql`${sql.raw(column)} = ${tid}`;
}

export function registerAdminCdpMvp1Routes(app: Express): void {
  // ---------- Source-keys ----------
  app.get("/api/admin/cdp/source-keys", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const rows = await listSourceKeys(scope.isSuperAdmin && !scope.ctx.tenantId ? null : (scope.ctx.tenantId ?? null));
      res.json({ keys: rows.map((k) => ({
        id: k.id, name: k.name, prefix: k.prefix, status: k.status,
        frontId: k.frontId, lastUsedAt: k.lastUsedAt,
        createdAt: k.createdAt, revokedAt: k.revokedAt,
      })) });
    } catch (err) {
      logger.error("AdminCDP", "list source keys failed", { error: String(err) });
      res.status(500).json({ error: "list_failed" });
    }
  });

  const createKeyBody = z.object({
    name: z.string().min(1).max(120),
    frontId: z.string().nullable().optional(),
  });
  app.post("/api/admin/cdp/source-keys", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    const parsed = createKeyBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid_body", issues: parsed.error.issues });
    try {
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      const generated = await createSourceKey({
        tenantId: scope.ctx.tenantId ?? null,
        frontId: parsed.data.frontId ?? null,
        name: parsed.data.name,
        createdByUserId: userId,
      });
      // Plaintext returneres KUN her — vi lagrer aldri klartekst.
      res.json({
        id: generated.row.id,
        name: generated.row.name,
        prefix: generated.row.prefix,
        plaintext: generated.plaintext,
        createdAt: generated.row.createdAt,
      });
    } catch (err) {
      logger.error("AdminCDP", "create source key failed", { error: String(err) });
      res.status(500).json({ error: "create_failed" });
    }
  });

  app.post("/api/admin/cdp/source-keys/:id/revoke", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const rows = await db.select().from(cdpSourceKeys).where(sql`${cdpSourceKeys.id} = ${req.params.id}`).limit(1);
      const row = rows[0];
      if (!row) return res.status(404).json({ error: "not_found" });
      if (!scope.isSuperAdmin && (row.tenantId ?? null) !== (scope.ctx.tenantId ?? null)) {
        return res.status(403).json({ error: "out_of_scope" });
      }
      await revokeSourceKey(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      logger.error("AdminCDP", "revoke source key failed", { error: String(err) });
      res.status(500).json({ error: "revoke_failed" });
    }
  });

  // ---------- Customer-Hub: siste 100 cdp_events for kunde ----------
  app.get("/api/admin/customers/:id/cdp-events", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const customerId = req.params.id;
      const limit = Math.min(Number(req.query.limit ?? 100) || 100, 500);
      // Profiler kobles via customer_id eller via identity_links.
      const result = await db.execute<{
        id: string; type: string; event_name: string;
        properties: Record<string, unknown> | null;
        context: Record<string, unknown> | null;
        front_id: string | null; profile_id: string | null;
        anonymous_id: string | null; tenant_id: string | null;
        occurred_at: Date;
      }>(sql`
        SELECT e.id, e.type, e.event_name, e.properties, e.context,
               e.front_id, e.profile_id, e.anonymous_id, e.tenant_id, e.occurred_at
        FROM cdp_events e
        WHERE e.profile_id IN (
          SELECT id FROM unified_profiles WHERE customer_id = ${customerId}
          UNION
          SELECT profile_id FROM identity_links
          WHERE identifier_type = 'customer_id' AND identifier_value = ${customerId}
        )
        ORDER BY e.occurred_at DESC
        LIMIT ${limit}
      `);
      const rows = (result as unknown as { rows: Array<{
        id: string; type: string; event_name: string;
        properties: Record<string, unknown> | null;
        context: Record<string, unknown> | null;
        front_id: string | null; profile_id: string | null;
        anonymous_id: string | null; tenant_id: string | null;
        occurred_at: Date;
      }> }).rows ?? [];
      // Cross-tenant guard: drop rows som ikke matcher scopet.
      const filtered = scope.isSuperAdmin
        ? rows
        : rows.filter((r) => (r.tenant_id ?? null) === (scope.ctx.tenantId ?? null));
      res.json({ events: filtered.map((r) => ({
        id: r.id, type: r.type, eventName: r.event_name,
        properties: r.properties ?? {}, context: r.context ?? {},
        frontId: r.front_id, profileId: r.profile_id,
        anonymousId: r.anonymous_id, occurredAt: r.occurred_at,
      })) });
    } catch (err) {
      logger.error("AdminCDP", "customer cdp events failed", { error: String(err) });
      res.status(500).json({ error: "events_failed" });
    }
  });

  // ---------- Live event-feed (admin) ----------
  app.get("/api/admin/cdp/events/stream", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const limit = Math.min(Number(req.query.limit ?? 200) || 200, 500);
      const since = typeof req.query.since === "string" ? new Date(req.query.since) : null;
      const eventName = typeof req.query.eventName === "string" ? req.query.eventName : null;
      const tenantSql = tenantFilterSql(scope, "tenant_id");
      const sinceSql = since && !Number.isNaN(since.getTime())
        ? sql`AND occurred_at > ${since.toISOString()}` : sql``;
      const nameSql = eventName ? sql`AND event_name = ${eventName}` : sql``;
      const result = await db.execute<{
        id: string; type: string; event_name: string;
        front_id: string | null; profile_id: string | null;
        anonymous_id: string | null; properties: Record<string, unknown> | null;
        occurred_at: Date;
      }>(sql`
        SELECT id, type, event_name, front_id, profile_id, anonymous_id, properties, occurred_at
        FROM cdp_events
        WHERE ${tenantSql} ${sinceSql} ${nameSql}
        ORDER BY occurred_at DESC
        LIMIT ${limit}
      `);
      const rows = (result as unknown as { rows: Array<{
        id: string; type: string; event_name: string;
        front_id: string | null; profile_id: string | null;
        anonymous_id: string | null; properties: Record<string, unknown> | null;
        occurred_at: Date;
      }> }).rows ?? [];
      res.json({ events: rows.map((r) => ({
        id: r.id, type: r.type, eventName: r.event_name,
        frontId: r.front_id, profileId: r.profile_id,
        anonymousId: r.anonymous_id, properties: r.properties ?? {},
        occurredAt: r.occurred_at,
      })) });
    } catch (err) {
      logger.error("AdminCDP", "event stream failed", { error: String(err) });
      res.status(500).json({ error: "stream_failed" });
    }
  });

  // ---------- Eksporter segment til alle koblede destinasjoner ----------
  app.get("/api/admin/cdp/segments/:id/destinations", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const segmentId = req.params.id;
      const rows = await db
        .select()
        .from(cdpDestinations)
        .where(sql`${cdpDestinations.segmentId} = ${segmentId}`);
      const filtered = scope.isSuperAdmin
        ? rows
        : rows.filter((r) => (r.tenantId ?? null) === (scope.ctx.tenantId ?? null));
      res.json({ destinations: filtered.map((r) => ({
        id: r.id, name: r.name, type: r.type, status: r.status,
        syncFrequency: r.syncFrequency, lastSyncAt: r.lastSyncAt,
        lastSyncStatus: r.lastSyncStatus,
      })) });
    } catch (err) {
      logger.error("AdminCDP", "segment destinations failed", { error: String(err) });
      res.status(500).json({ error: "list_failed" });
    }
  });

  app.post("/api/admin/cdp/segments/:id/export", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const segmentId = req.params.id;
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      const targets = await db
        .select()
        .from(cdpDestinations)
        .where(sql`${cdpDestinations.segmentId} = ${segmentId} AND ${cdpDestinations.status} != 'paused'`);
      const inScope = scope.isSuperAdmin
        ? targets
        : targets.filter((r) => (r.tenantId ?? null) === (scope.ctx.tenantId ?? null));
      if (inScope.length === 0) {
        return res.status(409).json({ error: "no_destinations_for_segment" });
      }
      const results: Array<{ destinationId: string; name: string; status: string; syncId?: string; error?: string }> = [];
      for (const t of inScope) {
        try {
          const r = await runDestinationSync(t.id, { trigger: "manual", segmentId, triggeredByUserId: userId });
          results.push({ destinationId: t.id, name: t.name, status: r.status, syncId: r.syncId });
        } catch (err) {
          results.push({ destinationId: t.id, name: t.name, status: "failed", error: err instanceof Error ? err.message : String(err) });
        }
      }
      res.json({ ok: true, exported: results.length, results });
    } catch (err) {
      logger.error("AdminCDP", "export segment failed", { error: String(err) });
      res.status(500).json({ error: "export_failed" });
    }
  });

  // ---------- Audit-trail: siste sync-runs for et segment ----------
  app.get("/api/admin/cdp/segments/:id/syncs", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const segmentId = req.params.id;
      const limit = Math.min(Number(req.query.limit ?? 50) || 50, 200);
      const rows = await db
        .select()
        .from(cdpDestinationSyncs)
        .where(sql`${cdpDestinationSyncs.segmentId} = ${segmentId}`)
        .orderBy(sql`${cdpDestinationSyncs.startedAt} DESC`)
        .limit(limit);
      res.json({ syncs: rows.map((r) => ({
        id: r.id, destinationId: r.destinationId, trigger: r.trigger,
        status: r.status, membersTotal: r.membersTotal, membersSent: r.membersSent,
        membersSuppressed: r.membersSuppressed, membersFailed: r.membersFailed,
        errorMessage: r.errorMessage, triggeredByUserId: r.triggeredByUserId,
        startedAt: r.startedAt, finishedAt: r.finishedAt,
      })) });
    } catch (err) {
      logger.error("AdminCDP", "segment syncs failed", { error: String(err) });
      res.status(500).json({ error: "list_failed" });
    }
  });
}
