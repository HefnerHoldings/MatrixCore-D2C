// Task #2300 — Admin CDP API: /api/admin/cdp/*
//
// Endepunkter for profil-søk, profil-detaljer, manuell merge, segment-CRUD,
// live-count-preview og rebuild.
//
// Tenant-scoping: alle reads/writes filtreres på `req.tenantContext.tenantId`.
// Kun `platform_super_admin` (eksplisitt cross-tenant-rolle) kan se data fra
// andre tenants. tenantScopeMiddleware mountes på /api/admin/* via
// registerAdminMultiTenantRoutes — vi leser konteksten her og avviser
// requests som mangler tenant.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { cdpSegments, unifiedProfiles, type CdpSegment, type UnifiedProfile } from "@shared/schema";
import { searchProfiles, getUnifiedProfile } from "../services/cdp/profile-store";
import { manualMergeProfiles, resolveSurvivor } from "../services/cdp/identity-resolver";
import {
  countSegmentMembers,
  rebuildSegmentMembership,
  rebuildAllSegments,
  segmentDefinitionSchema,
  listSegments,
  getSegment,
  listSegmentMembers,
  type SegmentDefinition,
} from "../services/cdp/segments";
import { backfillProfilesFromCustomers } from "../services/cdp/backfill";
import { requireTenantContext, tenantScopeMiddleware, type TenantContext } from "../middleware/tenant-scope";
import { splitProfile } from "../services/cdp/identity-resolver";

function parsePositiveInt(value: unknown, fallback: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(Math.floor(n), max);
}

interface ScopedAdmin {
  ctx: TenantContext;
  isSuperAdmin: boolean;
}

function scopedAdmin(req: Request, res: Response): ScopedAdmin | null {
  const ctx = requireTenantContext(req);
  if (!ctx) {
    res.status(403).json({ error: "tenant_context_required" });
    return null;
  }
  if (!ctx.tenantId && !ctx.roles.includes("platform_super_admin")) {
    res.status(403).json({ error: "tenant_required" });
    return null;
  }
  return { ctx, isSuperAdmin: ctx.roles.includes("platform_super_admin") };
}

function profileBelongsToScope(profile: Pick<UnifiedProfile, "tenantId">, scope: ScopedAdmin): boolean {
  if (scope.isSuperAdmin) return true;
  return (profile.tenantId ?? null) === (scope.ctx.tenantId ?? null);
}

function segmentBelongsToScope(segment: Pick<CdpSegment, "tenantId">, scope: ScopedAdmin): boolean {
  if (scope.isSuperAdmin) return true;
  return (segment.tenantId ?? null) === (scope.ctx.tenantId ?? null);
}

export function registerAdminCdpRoutes(app: Express): void {
  // tenantScopeMiddleware er ellers mountet i registerAdminMultiTenantRoutes,
  // men den kjøres seinere i registerRoutes. Vi mounter den her også slik at
  // CDP-routene alltid får `req.tenantContext`. Middlewaren er idempotent
  // (no-op hvis konteksten allerede er attached).
  app.use("/api/admin/cdp", tenantScopeMiddleware);

  // ----- profil-søk + detaljer -----
  app.get("/api/admin/cdp/profiles", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const q = typeof req.query.q === "string" ? req.query.q : "";
      const limit = parsePositiveInt(req.query.limit, 50, 500);
      const offset = parsePositiveInt(req.query.offset, 0, 100000);
      const profiles = await searchProfiles({
        q,
        limit,
        offset,
        tenantId: scope.isSuperAdmin ? null : scope.ctx.tenantId,
      });
      res.json({ profiles });
    } catch (err) {
      logger.error("AdminCDP", "search failed", { error: String(err) });
      res.status(500).json({ error: "search_failed" });
    }
  });

  app.get("/api/admin/cdp/profiles/:id", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const view = await getUnifiedProfile(req.params.id, { timelineLimit: 200 });
      if (!view) return res.status(404).json({ error: "not_found" });
      if (!profileBelongsToScope(view.profile, scope)) {
        return res.status(404).json({ error: "not_found" });
      }
      res.json(view);
    } catch (err) {
      logger.error("AdminCDP", "get profile failed", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  // ----- manuell merge -----
  const mergeBody = z.object({
    survivingProfileId: z.string().min(1),
    mergedProfileId: z.string().min(1),
    reason: z.string().min(1).max(500),
  });
  app.post("/api/admin/cdp/profiles/merge", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const parsed = mergeBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    try {
      const [survivor, merged] = await Promise.all([
        resolveSurvivor(parsed.data.survivingProfileId),
        resolveSurvivor(parsed.data.mergedProfileId),
      ]);
      if (!survivor || !merged) return res.status(404).json({ error: "not_found" });
      if (!profileBelongsToScope(survivor, scope) || !profileBelongsToScope(merged, scope)) {
        return res.status(403).json({ error: "out_of_scope" });
      }
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? "admin";
      await manualMergeProfiles(survivor.id, merged.id, userId, parsed.data.reason);
      res.json({ ok: true });
    } catch (err) {
      logger.error("AdminCDP", "merge failed", { error: String(err) });
      res.status(500).json({ error: "merge_failed" });
    }
  });

  // ----- manuell split -----
  const splitBody = z.object({
    sourceProfileId: z.string().min(1),
    identifierType: z.enum(["email", "phone", "external_id", "customer_id", "anonymous_id"]),
    identifierValue: z.string().min(1),
    reason: z.string().min(1).max(500),
  });
  app.post("/api/admin/cdp/profiles/split", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const parsed = splitBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    try {
      const survivor = await resolveSurvivor(parsed.data.sourceProfileId);
      if (!survivor) return res.status(404).json({ error: "not_found" });
      if (!profileBelongsToScope(survivor, scope)) {
        return res.status(403).json({ error: "out_of_scope" });
      }
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? "admin";
      const result = await splitProfile({
        sourceProfileId: survivor.id,
        identifierType: parsed.data.identifierType,
        identifierValue: parsed.data.identifierValue,
        byUserId: userId,
        reason: parsed.data.reason,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "identifier_not_linked_to_source") {
        return res.status(400).json({ error: msg });
      }
      logger.error("AdminCDP", "split failed", { error: msg });
      res.status(500).json({ error: "split_failed" });
    }
  });

  // ----- segments CRUD -----
  app.get("/api/admin/cdp/segments", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const segments = await listSegments(scope.isSuperAdmin ? null : scope.ctx.tenantId);
      res.json({ segments });
    } catch (err) {
      logger.error("AdminCDP", "list segments failed", { error: String(err) });
      res.status(500).json({ error: "list_failed" });
    }
  });

  app.get("/api/admin/cdp/segments/:id", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const seg = await getSegment(req.params.id);
      if (!seg) return res.status(404).json({ error: "not_found" });
      if (!segmentBelongsToScope(seg, scope)) return res.status(404).json({ error: "not_found" });
      res.json(seg);
    } catch (err) {
      res.status(500).json({ error: "load_failed" });
    }
  });

  // tenantId i body ignoreres — vi tvinger inn scope.ctx.tenantId.
  const segmentBody = z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(500).nullable().optional(),
    definition: segmentDefinitionSchema,
  });
  app.post("/api/admin/cdp/segments", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const parsed = segmentBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    try {
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      const inserted = await db
        .insert(cdpSegments)
        .values({
          tenantId: scope.ctx.tenantId ?? null,
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          definition: parsed.data.definition as unknown as Record<string, unknown>,
          createdByUserId: userId,
        })
        .returning();
      await rebuildSegmentMembership(inserted[0]!.id);
      const seg = await getSegment(inserted[0]!.id);
      res.json(seg);
    } catch (err) {
      logger.error("AdminCDP", "create segment failed", { error: String(err) });
      res.status(500).json({ error: "create_failed" });
    }
  });

  app.put("/api/admin/cdp/segments/:id", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const parsed = segmentBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    try {
      const existing = await getSegment(req.params.id);
      if (!existing) return res.status(404).json({ error: "not_found" });
      if (!segmentBelongsToScope(existing, scope)) return res.status(403).json({ error: "out_of_scope" });
      await db.execute(sql`
        UPDATE cdp_segments
        SET name = ${parsed.data.name},
            description = ${parsed.data.description ?? null},
            definition = ${JSON.stringify(parsed.data.definition)}::jsonb,
            updated_at = now()
        WHERE id = ${req.params.id}
      `);
      await rebuildSegmentMembership(req.params.id);
      const seg = await getSegment(req.params.id);
      res.json(seg);
    } catch (err) {
      logger.error("AdminCDP", "update segment failed", { error: String(err) });
      res.status(500).json({ error: "update_failed" });
    }
  });

  app.delete("/api/admin/cdp/segments/:id", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const existing = await getSegment(req.params.id);
      if (!existing) return res.status(404).json({ error: "not_found" });
      if (!segmentBelongsToScope(existing, scope)) return res.status(403).json({ error: "out_of_scope" });
      await db.execute(sql`DELETE FROM cdp_segment_memberships WHERE segment_id = ${req.params.id}`);
      await db.execute(sql`DELETE FROM cdp_segments WHERE id = ${req.params.id}`);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: "delete_failed" });
    }
  });

  // ----- live count + preview -----
  const countBody = z.object({
    definition: segmentDefinitionSchema,
  });
  app.post("/api/admin/cdp/segments/preview-count", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const parsed = countBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    try {
      const count = await countSegmentMembers(
        parsed.data.definition as SegmentDefinition,
        scope.isSuperAdmin ? null : scope.ctx.tenantId,
      );
      res.json({ count });
    } catch (err) {
      logger.error("AdminCDP", "preview count failed", { error: String(err) });
      res.status(500).json({ error: "count_failed" });
    }
  });

  app.post("/api/admin/cdp/segments/:id/rebuild", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const existing = await getSegment(req.params.id);
      if (!existing) return res.status(404).json({ error: "not_found" });
      if (!segmentBelongsToScope(existing, scope)) return res.status(403).json({ error: "out_of_scope" });
      const result = await rebuildSegmentMembership(req.params.id);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: "rebuild_failed" });
    }
  });

  app.post("/api/admin/cdp/segments/rebuild-all", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    if (!scope.isSuperAdmin) return res.status(403).json({ error: "super_admin_only" });
    try {
      const result = await rebuildAllSegments();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: "rebuild_failed" });
    }
  });

  app.get("/api/admin/cdp/segments/:id/members", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const existing = await getSegment(req.params.id);
      if (!existing) return res.status(404).json({ error: "not_found" });
      if (!segmentBelongsToScope(existing, scope)) return res.status(404).json({ error: "not_found" });
      const limit = parsePositiveInt(req.query.limit, 100, 1000);
      const offset = parsePositiveInt(req.query.offset, 0, 100000);
      const members = await listSegmentMembers(req.params.id, { limit, offset });
      res.json({ members });
    } catch (err) {
      res.status(500).json({ error: "list_failed" });
    }
  });

  // ----- backfill -----
  // Bare platform_super_admin kan kjøre cross-tenant backfill. tenant_owner
  // får backfill scopet til egen tenant via `customers.tenant_id`-filter
  // (filteret håndteres i selve backfill-jobben i en seinere iterasjon).
  app.post("/api/admin/cdp/backfill", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    if (!scope.isSuperAdmin) return res.status(403).json({ error: "super_admin_only" });
    try {
      const batchSize = Number(req.body?.batchSize ?? 500);
      const result = await backfillProfilesFromCustomers({ batchSize });
      res.json(result);
    } catch (err) {
      logger.error("AdminCDP", "backfill failed", { error: String(err) });
      res.status(500).json({ error: "backfill_failed" });
    }
  });
}
