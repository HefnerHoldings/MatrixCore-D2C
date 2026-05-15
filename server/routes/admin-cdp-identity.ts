// Task #2500 — Admin-API for probabilistisk identity-merge-kø + utvidet
// event-explorer (filter + CSV-eksport).
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  cdpIdentityMatchCandidates,
  identityMergeLog,
} from "@shared/schema";
import {
  requireTenantContext,
  type TenantContext,
} from "../middleware/tenant-scope";
import {
  runProbabilisticIdentityMatch,
  markCandidateStatus,
} from "../services/cdp/probabilistic-matcher";
import { manualMergeProfiles } from "../services/cdp/identity-resolver";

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

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = typeof value === "string" ? value : JSON.stringify(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function registerAdminCdpIdentityRoutes(app: Express): void {
  // ---------- Probabilistic identity-merge candidate queue ----------
  app.get("/api/admin/cdp/identity-candidates", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const allowedStatus = new Set(["pending", "approved", "rejected", "merged", "expired"]);
      const rawStatus = typeof req.query.status === "string" ? req.query.status : "pending";
      if (!allowedStatus.has(rawStatus)) {
        return res.status(400).json({ error: "invalid_status", allowed: [...allowedStatus] });
      }
      const status = rawStatus;
      const limit = Math.min(Number(req.query.limit ?? 100) || 100, 500);
      const tenantSql = tenantFilterSql(scope, "c.tenant_id");
      const r = await db.execute<{
        id: string; tenant_id: string | null;
        anonymous_profile_id: string; known_profile_id: string;
        score_bp: number; signals: Record<string, unknown> | null;
        status: string; reviewed_at: Date | null; review_note: string | null;
        created_at: Date;
        anon_last_seen: Date | null;
        known_email: string | null; known_phone: string | null;
        known_customer_id: string | null;
      }>(sql`
        SELECT c.id, c.tenant_id, c.anonymous_profile_id, c.known_profile_id,
               c.score_bp, c.signals, c.status, c.reviewed_at, c.review_note, c.created_at,
               anon.last_seen_at AS anon_last_seen,
               known.primary_email AS known_email,
               known.primary_phone AS known_phone,
               known.customer_id   AS known_customer_id
        FROM cdp_identity_match_candidates c
        LEFT JOIN unified_profiles anon ON anon.id = c.anonymous_profile_id
        LEFT JOIN unified_profiles known ON known.id = c.known_profile_id
        WHERE c.status = ${status}
          AND ${tenantSql}
        ORDER BY c.score_bp DESC, c.created_at DESC
        LIMIT ${limit}
      `);
      const rows = (r as unknown as { rows: Array<Record<string, unknown>> }).rows ?? [];
      res.json({
        candidates: rows.map((row) => ({
          id: row.id,
          tenantId: row.tenant_id,
          anonymousProfileId: row.anonymous_profile_id,
          knownProfileId: row.known_profile_id,
          scorePct: Math.round(((row.score_bp as number) ?? 0) / 100),
          scoreBp: row.score_bp,
          signals: row.signals ?? {},
          status: row.status,
          reviewedAt: row.reviewed_at,
          reviewNote: row.review_note,
          createdAt: row.created_at,
          anonLastSeenAt: row.anon_last_seen,
          knownEmail: row.known_email,
          knownPhone: row.known_phone,
          knownCustomerId: row.known_customer_id,
        })),
      });
    } catch (err) {
      logger.error("AdminCDP", "list identity candidates failed", { error: String(err) });
      res.status(500).json({ error: "list_failed" });
    }
  });

  const reviewBody = z.object({
    note: z.string().max(500).optional(),
  });
  app.post("/api/admin/cdp/identity-candidates/:id/approve", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    const parsed = reviewBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "invalid_body" });
    try {
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      const rows = await db.select().from(cdpIdentityMatchCandidates)
        .where(sql`${cdpIdentityMatchCandidates.id} = ${req.params.id}`).limit(1);
      const candidate = rows[0];
      if (!candidate) return res.status(404).json({ error: "not_found" });
      if (!scope.isSuperAdmin && (candidate.tenantId ?? null) !== (scope.ctx.tenantId ?? null)) {
        return res.status(403).json({ error: "out_of_scope" });
      }
      if (candidate.status !== "pending") {
        return res.status(409).json({ error: "not_pending", status: candidate.status });
      }
      // Survivor = known (kjent kunde-profil); merget = anonym.
      await manualMergeProfiles(
        candidate.knownProfileId,
        candidate.anonymousProfileId,
        userId ?? "system",
        `probabilistic_merge:${candidate.scoreBp}bp`,
      );
      // Hent siste merge-log for paret.
      const logRows = await db.select().from(identityMergeLog)
        .where(sql`${identityMergeLog.survivingProfileId} = ${candidate.knownProfileId}
              AND ${identityMergeLog.mergedProfileId} = ${candidate.anonymousProfileId}`)
        .orderBy(sql`${identityMergeLog.mergedAt} DESC`)
        .limit(1);
      const mergeLogId = logRows[0]?.id ?? null;
      await markCandidateStatus(candidate.id, "merged", userId, parsed.data.note ?? null, mergeLogId);
      res.json({ ok: true, mergeLogId });
    } catch (err) {
      logger.error("AdminCDP", "approve identity candidate failed", { error: String(err) });
      res.status(500).json({ error: "approve_failed" });
    }
  });

  app.post("/api/admin/cdp/identity-candidates/:id/reject", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    const parsed = reviewBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "invalid_body" });
    try {
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      const rows = await db.select().from(cdpIdentityMatchCandidates)
        .where(sql`${cdpIdentityMatchCandidates.id} = ${req.params.id}`).limit(1);
      const candidate = rows[0];
      if (!candidate) return res.status(404).json({ error: "not_found" });
      if (!scope.isSuperAdmin && (candidate.tenantId ?? null) !== (scope.ctx.tenantId ?? null)) {
        return res.status(403).json({ error: "out_of_scope" });
      }
      if (candidate.status !== "pending") {
        return res.status(409).json({ error: "not_pending", status: candidate.status });
      }
      await markCandidateStatus(candidate.id, "rejected", userId, parsed.data.note ?? null);
      res.json({ ok: true });
    } catch (err) {
      logger.error("AdminCDP", "reject identity candidate failed", { error: String(err) });
      res.status(500).json({ error: "reject_failed" });
    }
  });

  app.post("/api/admin/cdp/identity-candidates/scan", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const tenantId = scope.isSuperAdmin && !scope.ctx.tenantId ? null : (scope.ctx.tenantId ?? null);
      const result = await runProbabilisticIdentityMatch(tenantId);
      res.json({ ok: true, ...result });
    } catch (err) {
      logger.error("AdminCDP", "identity scan failed", { error: String(err) });
      res.status(500).json({ error: "scan_failed" });
    }
  });

  // ---------- Utvidet event-explorer (filter + CSV) ----------
  function buildEventFilters(req: Request, scope: ScopedAdmin) {
    const eventName = typeof req.query.eventName === "string" && req.query.eventName ? req.query.eventName : null;
    const type = typeof req.query.type === "string" && req.query.type ? req.query.type : null;
    const profileId = typeof req.query.profileId === "string" && req.query.profileId ? req.query.profileId : null;
    const anonymousId = typeof req.query.anonymousId === "string" && req.query.anonymousId ? req.query.anonymousId : null;
    const fromIso = typeof req.query.from === "string" ? req.query.from : null;
    const toIso = typeof req.query.to === "string" ? req.query.to : null;
    const propsContains = typeof req.query.q === "string" && req.query.q ? req.query.q : null;
    const tenantSql = tenantFilterSql(scope, "tenant_id");
    const conditions = [tenantSql];
    if (eventName) conditions.push(sql`event_name = ${eventName}`);
    if (type) conditions.push(sql`type = ${type}`);
    if (profileId) conditions.push(sql`profile_id = ${profileId}`);
    if (anonymousId) conditions.push(sql`anonymous_id = ${anonymousId}`);
    if (fromIso) {
      const d = new Date(fromIso);
      if (!Number.isNaN(d.getTime())) conditions.push(sql`occurred_at >= ${d.toISOString()}`);
    }
    if (toIso) {
      const d = new Date(toIso);
      if (!Number.isNaN(d.getTime())) conditions.push(sql`occurred_at <= ${d.toISOString()}`);
    }
    if (propsContains) {
      conditions.push(sql`(properties::text ILIKE ${"%" + propsContains + "%"} OR context::text ILIKE ${"%" + propsContains + "%"})`);
    }
    return sql.join(conditions, sql` AND `);
  }

  app.get("/api/admin/cdp/events/search", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const limit = Math.min(Number(req.query.limit ?? 200) || 200, 1000);
      const where = buildEventFilters(req, scope);
      const r = await db.execute<{
        id: string; type: string; event_name: string;
        front_id: string | null; profile_id: string | null;
        anonymous_id: string | null;
        properties: Record<string, unknown> | null;
        context: Record<string, unknown> | null;
        occurred_at: Date;
      }>(sql`
        SELECT id, type, event_name, front_id, profile_id, anonymous_id,
               properties, context, occurred_at
        FROM cdp_events
        WHERE ${where}
        ORDER BY occurred_at DESC
        LIMIT ${limit}
      `);
      const rows = (r as unknown as { rows: Array<Record<string, unknown>> }).rows ?? [];
      res.json({
        events: rows.map((row) => ({
          id: row.id, type: row.type, eventName: row.event_name,
          frontId: row.front_id, profileId: row.profile_id,
          anonymousId: row.anonymous_id,
          properties: row.properties ?? {}, context: row.context ?? {},
          occurredAt: row.occurred_at,
        })),
      });
    } catch (err) {
      logger.error("AdminCDP", "event search failed", { error: String(err) });
      res.status(500).json({ error: "search_failed" });
    }
  });

  app.get("/api/admin/cdp/events/export.csv", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const limit = Math.min(Number(req.query.limit ?? 10_000) || 10_000, 50_000);
      const where = buildEventFilters(req, scope);
      const r = await db.execute<{
        id: string; type: string; event_name: string;
        front_id: string | null; profile_id: string | null;
        anonymous_id: string | null;
        properties: Record<string, unknown> | null;
        context: Record<string, unknown> | null;
        occurred_at: Date;
      }>(sql`
        SELECT id, type, event_name, front_id, profile_id, anonymous_id,
               properties, context, occurred_at
        FROM cdp_events
        WHERE ${where}
        ORDER BY occurred_at DESC
        LIMIT ${limit}
      `);
      const rows = (r as unknown as { rows: Array<Record<string, unknown>> }).rows ?? [];
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="cdp-events-${new Date().toISOString().slice(0, 10)}.csv"`);
      const header = ["occurred_at", "id", "type", "event_name", "profile_id", "anonymous_id", "front_id", "properties", "context"].join(",");
      res.write(header + "\n");
      for (const row of rows) {
        const occurred = row.occurred_at instanceof Date ? row.occurred_at.toISOString() : String(row.occurred_at);
        const line = [
          csvEscape(occurred),
          csvEscape(row.id),
          csvEscape(row.type),
          csvEscape(row.event_name),
          csvEscape(row.profile_id),
          csvEscape(row.anonymous_id),
          csvEscape(row.front_id),
          csvEscape(row.properties ?? {}),
          csvEscape(row.context ?? {}),
        ].join(",");
        res.write(line + "\n");
      }
      res.end();
    } catch (err) {
      logger.error("AdminCDP", "event csv export failed", { error: String(err) });
      if (!res.headersSent) res.status(500).json({ error: "export_failed" });
      else res.end();
    }
  });
}
