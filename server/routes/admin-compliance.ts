// Task #2755 — Admin-API for Modul J (Compliance).
//
// Eksponerer:
//   * GET    /api/admin/compliance/wcag-runs[?frontId=]  — siste skann pr. front
//   * POST   /api/admin/compliance/wcag-scan             — trigger manuell skann
//   * GET    /api/admin/compliance/dpa-templates         — alle aktive maler
//   * GET    /api/admin/compliance/dpa-acceptances       — signaturer for aktiv tenant
//   * POST   /api/admin/compliance/dpa-acceptances       — signer en mal
//   * GET    /api/admin/compliance/residency             — current tenant region
//   * PATCH  /api/admin/compliance/residency             — sett region
//
// Alt scoper på `req.tenantContext`. Platform-superadmin kan velge tenant
// via `?tenantId=` query for å se på vegne av en annen tenant.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { wcagScanRuns, fronts } from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { runWcagScan } from "../services/compliance/wcag-scan";
import { getOwnerRecipients, maybeSendWcagAlert } from "../services/compliance/wcag-alert-email";
import {
  listActiveTemplates,
  listAcceptancesForTenant,
  acceptDpa,
  getActiveTemplateForProvider,
  listRecentBlockedActivations,
} from "../services/compliance/dpa";
import {
  getTenantResidency,
  setTenantResidency,
  isValidRegion,
} from "../services/compliance/residency";

type WcagScanRunRow = typeof wcagScanRuns.$inferSelect;

const TAG = "AdminCompliance";

function resolveTenantId(req: Request): string | null {
  const ctx = (req as Request & { tenantContext?: { tenantId?: string | null; roles?: string[] } }).tenantContext;
  const isPlatformSuper = ctx?.roles?.includes("platform_super_admin") ?? false;
  const queryTenant = typeof req.query.tenantId === "string" ? req.query.tenantId : null;
  if (isPlatformSuper && queryTenant) return queryTenant;
  return ctx?.tenantId ?? null;
}

export function registerAdminComplianceRoutes(app: Express): void {
  // ----------------------------- WCAG -----------------------------
  app.get("/api/admin/compliance/wcag-runs", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = resolveTenantId(req);
      const ctx = (req as Request & { tenantContext?: { roles?: string[] } }).tenantContext;
      const isPlatformSuper = ctx?.roles?.includes("platform_super_admin") ?? false;
      const frontIdFilter = typeof req.query.frontId === "string" ? req.query.frontId : null;
      const conds = [] as ReturnType<typeof eq>[];
      if (frontIdFilter) conds.push(eq(wcagScanRuns.frontId, frontIdFilter));
      if (!isPlatformSuper && tenantId) conds.push(eq(wcagScanRuns.tenantId, tenantId));
      const rows = await db.select().from(wcagScanRuns)
        .where(conds.length > 0 ? and(...conds) : undefined as never)
        .orderBy(desc(wcagScanRuns.startedAt))
        .limit(100);
      res.json({ runs: rows });
    } catch (err) {
      logger.error(TAG, "wcag-runs list failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  const scanSchema = z.object({
    frontId: z.string().min(1),
    url: z.string().url().optional(),
  });
  app.post("/api/admin/compliance/wcag-scan", requireAdmin, async (req: Request, res: Response) => {
    try {
      const parsed = scanSchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "invalid_request" });
      const [front] = await db.select().from(fronts).where(eq(fronts.id, parsed.data.frontId)).limit(1);
      if (!front) return res.status(404).json({ error: "front_not_found" });
      const url = parsed.data.url ?? (front.domain
        ? (front.domain.startsWith("http") ? front.domain : `https://${front.domain}`)
        : null);
      if (!url) return res.status(400).json({ error: "no_url" });
      const result = await runWcagScan(front.id, url, "admin");
      await logAudit(req, "compliance.wcag.scan", "wcag_scan_run", result.runId, {
        frontId: front.id, url, score: result.score, violations: result.violationCount,
      }).catch(() => undefined);
      res.json(result);
    } catch (err) {
      logger.error(TAG, "wcag-scan trigger failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #2797 — Front-detalj-sammendrag for tilgjengelighet:
  // siste skann, sist sendte varsel og hvilke eiere som vil få et nytt
  // varsel. Brukes av front-detaljvisningen for å forstå hvorfor en
  // re-test ikke trigger nytt varsel (throttling).
  app.get("/api/admin/compliance/wcag-front-summary", requireAdmin, async (req: Request, res: Response) => {
    try {
      const frontId = typeof req.query.frontId === "string" ? req.query.frontId : "";
      if (!frontId) return res.status(400).json({ error: "frontId_required" });

      const tenantId = resolveTenantId(req);
      const ctx = (req as Request & { tenantContext?: { roles?: string[] } }).tenantContext;
      const isPlatformSuper = ctx?.roles?.includes("platform_super_admin") ?? false;

      const baseConds: ReturnType<typeof eq>[] = [eq(wcagScanRuns.frontId, frontId)];
      if (!isPlatformSuper && tenantId) baseConds.push(eq(wcagScanRuns.tenantId, tenantId));

      const [latest] = await db.select().from(wcagScanRuns)
        .where(and(...baseConds))
        .orderBy(desc(wcagScanRuns.startedAt))
        .limit(1);

      const alertedConds = [...baseConds, sql`${wcagScanRuns.alertEmailSentAt} IS NOT NULL`];
      const [lastAlerted] = await db.select().from(wcagScanRuns)
        .where(and(...alertedConds))
        .orderBy(desc(wcagScanRuns.alertEmailSentAt))
        .limit(1);

      const recipients = await getOwnerRecipients(frontId);
      res.json({
        latest: latest ?? null,
        lastAlerted: lastAlerted ?? null,
        recipients,
      });
    } catch (err) {
      logger.error(TAG, "wcag-front-summary failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  const resendSchema = z.object({ frontId: z.string().min(1) });
  app.post("/api/admin/compliance/wcag-alert/resend", requireAdmin, async (req: Request, res: Response) => {
    try {
      const parsed = resendSchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

      const tenantId = resolveTenantId(req);
      const ctx = (req as Request & { tenantContext?: { roles?: string[] } }).tenantContext;
      const isPlatformSuper = ctx?.roles?.includes("platform_super_admin") ?? false;

      const conds: ReturnType<typeof eq>[] = [
        eq(wcagScanRuns.frontId, parsed.data.frontId),
        eq(wcagScanRuns.status, "completed"),
      ];
      if (!isPlatformSuper && tenantId) conds.push(eq(wcagScanRuns.tenantId, tenantId));

      const [run] = await db.select().from(wcagScanRuns)
        .where(and(...conds))
        .orderBy(desc(wcagScanRuns.startedAt))
        .limit(1);

      if (!run) return res.status(404).json({ error: "no_completed_scan" });

      const findingsRaw = Array.isArray(run.findings) ? run.findings : [];
      const findings = findingsRaw as Array<{
        id?: string; impact?: string | null; help?: string | null;
        helpUrl?: string | null; description?: string | null; nodeCount?: number;
      }>;
      const result = await maybeSendWcagAlert({
        runId: run.id,
        frontId: run.frontId,
        url: run.url,
        score: run.score,
        criticalCount: run.criticalCount,
        violationCount: run.violationCount,
        findings,
        force: true,
      });

      await logAudit(req, "compliance.wcag.alert_resend", "wcag_scan_run", run.id, {
        frontId: run.frontId, status: result.status,
        recipients: result.status === "sent" ? result.recipients.length : 0,
      }).catch(() => undefined);
      res.json(result);
    } catch (err) {
      logger.error(TAG, "wcag-alert resend failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // ----------------------------- DPA ------------------------------
  app.get("/api/admin/compliance/dpa-templates", requireAdmin, async (_req, res) => {
    try {
      const templates = await listActiveTemplates();
      res.json({ templates });
    } catch (err) {
      logger.error(TAG, "dpa-templates failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get("/api/admin/compliance/dpa-acceptances", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const acceptances = await listAcceptancesForTenant(tenantId);
      res.json({ acceptances });
    } catch (err) {
      logger.error(TAG, "dpa-acceptances list failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  const acceptSchema = z.object({
    templateId: z.string().min(1).optional(),
    provider: z.string().min(1).optional(),
    acceptedByName: z.string().max(200).optional(),
    acceptedByEmail: z.string().email().optional(),
    acceptedByRole: z.string().max(100).optional(),
  }).refine((d) => Boolean(d.templateId) || Boolean(d.provider), {
    message: "templateId_or_provider_required",
  });

  app.post("/api/admin/compliance/dpa-acceptances", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const parsed = acceptSchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "invalid_request", details: parsed.error.flatten() });

      let templateId = parsed.data.templateId ?? null;
      if (!templateId && parsed.data.provider) {
        const tpl = await getActiveTemplateForProvider(parsed.data.provider);
        if (!tpl) return res.status(404).json({ error: "no_active_template_for_provider" });
        templateId = tpl.id;
      }
      if (!templateId) return res.status(400).json({ error: "invalid_request" });

      const sessionUserId = req.session?.userId ?? null;
      const result = await acceptDpa({
        tenantId,
        templateId,
        acceptedByUserId: sessionUserId ?? undefined,
        acceptedByName: parsed.data.acceptedByName,
        acceptedByEmail: parsed.data.acceptedByEmail,
        acceptedByRole: parsed.data.acceptedByRole,
        ip: req.ip,
        userAgent: req.get("user-agent") ?? undefined,
      });
      await logAudit(
        req,
        result.alreadyAccepted ? "compliance.dpa.already_accepted" : "compliance.dpa.accept",
        "dpa_acceptance",
        result.id,
        { tenantId, templateId },
      ).catch(() => undefined);
      res.json(result);
    } catch (err) {
      logger.error(TAG, "dpa-acceptances accept failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // -------------------------- Residency ---------------------------
  app.get("/api/admin/compliance/residency", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const region = await getTenantResidency(tenantId);
      res.json({ tenantId, region });
    } catch (err) {
      logger.error(TAG, "residency get failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  const residencySchema = z.object({
    region: z.enum(["EU", "US", "global"]),
  });
  app.patch("/api/admin/compliance/residency", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = resolveTenantId(req);
      if (!tenantId) return res.status(400).json({ error: "no_tenant_context" });
      const parsed = residencySchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "invalid_request" });
      if (!isValidRegion(parsed.data.region)) return res.status(400).json({ error: "invalid_region" });
      await setTenantResidency(tenantId, parsed.data.region);
      await logAudit(req, "compliance.residency.set", "tenant", tenantId, {
        region: parsed.data.region,
      }).catch(() => undefined);
      res.json({ tenantId, region: parsed.data.region });
    } catch (err) {
      logger.error(TAG, "residency set failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #2780 — siste connector-aktiveringer som ble blokkert pga.
  // manglende DPA-signatur. UI-en dypelinkjer fra hvert blokk til riktig
  // mal-signering nedenfor.
  app.get("/api/admin/compliance/blocked-activations", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = resolveTenantId(req);
      if (!tenantId) return res.json({ blocked: [] });
      res.json({ blocked: listRecentBlockedActivations(tenantId) });
    } catch (err) {
      logger.error(TAG, "blocked-activations list failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Helse-status — bedømmer hvor compliance-køen står for valgt tenant.
  app.get("/api/admin/compliance/summary", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = resolveTenantId(req);
      const region = tenantId ? await getTenantResidency(tenantId) : "EU";
      const templates = await listActiveTemplates();
      const acceptances = tenantId ? await listAcceptancesForTenant(tenantId) : [];
      const acceptedTemplateIds = new Set(acceptances.map((a) => a.templateId));
      const pending = templates.filter((t) => !acceptedTemplateIds.has(t.id));

      const ctx = (req as Request & { tenantContext?: { roles?: string[] } }).tenantContext;
      const isPlatformSuper = ctx?.roles?.includes("platform_super_admin") ?? false;
      let latestScanRows: WcagScanRunRow[] = [];
      try {
        const conds = isPlatformSuper || !tenantId ? [] : [eq(wcagScanRuns.tenantId, tenantId)];
        latestScanRows = await db.select().from(wcagScanRuns)
          .where(conds.length > 0 ? and(...conds) : undefined as never)
          .orderBy(desc(wcagScanRuns.startedAt))
          .limit(20);
      } catch { /* tom hvis tabellen aldri har blitt skrevet til */ }

      const avgScore = latestScanRows.length > 0
        ? Math.round(latestScanRows.reduce((s, r) => s + r.score, 0) / latestScanRows.length)
        : null;

      res.json({
        tenantId,
        residency: region,
        dpa: {
          totalTemplates: templates.length,
          accepted: acceptances.length,
          pending: pending.map((p) => ({ id: p.id, provider: p.provider, title: p.title, version: p.version })),
        },
        wcag: {
          recentRuns: latestScanRows.length,
          avgScore,
          worst: latestScanRows.slice(0, 5).map((r) => ({
            id: r.id, frontId: r.frontId, url: r.url, score: r.score,
            violationCount: r.violationCount, startedAt: r.startedAt,
          })),
        },
      });
    } catch (err) {
      logger.error(TAG, "summary failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #2865 — Per-tenant DPA-dokument. Renderer en samlet DPA med
  // alle leverandører + tenant-detaljer. Brukes av Compliance-skjermen
  // for å laste ned eller forhåndsvise tenantens DPA-pakke.
  app.get("/api/admin/compliance/dpa-document", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = resolveTenantId(req);
      if (!tenantId) {
        res.status(400).json({ error: "tenant_id_required" });
        return;
      }
      const { renderTenantDpa, persistTenantDpaDocument } = await import("../services/compliance/dpa-generator");
      const doc = await renderTenantDpa(tenantId);
      await persistTenantDpaDocument(tenantId, doc).catch((e) =>
        logger.warn(TAG, "dpa persist failed", { tenantId, error: String(e) }),
      );
      if (req.query.format === "markdown") {
        res.setHeader("Content-Type", "text/markdown; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="dpa-${tenantId.slice(0, 8)}.md"`);
        res.send(doc.markdown);
        return;
      }
      res.json(doc);
    } catch (err) {
      logger.error(TAG, "dpa-document failed", { error: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });
}
