// Task #454 — Drift-konsoll API. Samler endepunkter for feature flags,
// status/incidents, jobber, backup, innboks-makroer/SLA, CSAT og KB.
//
// Alle admin-stier krever requireAdmin. Public-stier (/api/status,
// /api/csat/submit) er åpne så status-siden og CSAT-skjemaet kan kalles
// fra utlogget kontekst.
import type { Express, Request, Response } from "express";
import { and, desc, eq, ilike, isNull, or, sql, gte } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  featureFlags,
  insertFeatureFlagSchema,
  statusComponents,
  insertStatusComponentSchema,
  incidents,
  insertIncidentSchema,
  incidentUpdates,
  insertIncidentUpdateSchema,
  driftJobs,
  driftJobRuns,
  backupJobs,
  inboxMacros,
  insertInboxMacroSchema,
  inboxSlaConfigs,
  insertInboxSlaConfigSchema,
  csatResponses,
  insertCsatResponseSchema,
  kbArticles,
  insertKbArticleSchema,
  STATUS_COMPONENT_LEVELS,
  INCIDENT_STATUSES,
  INCIDENT_SEVERITIES,
  BACKUP_KINDS,
  type BackupKind,
  type StatusComponentLevel,
} from "@shared/schema";
import {
  invalidateFeatureFlagCache,
  isEnabled,
  bulkEnabled,
  listFlagKeys,
} from "../services/feature-flags";
import {
  ensureJobsSeeded,
  listJobDefinitions,
  runJob,
  getJobDefinition,
} from "../services/drift-job-registry";
import {
  getBackupContent,
  getLatestBackupPerKind,
  runBackup,
} from "../services/drift-backup";
import { z } from "zod";
import crypto from "crypto";
import { communicationLogs, supportThreads } from "@shared/schema";

function getFrontId(req: Request): string | null {
  return req.front?.front?.id ?? null;
}

// HMAC-signerte CSAT-tokens. Lar oss åpne /api/csat/submit uten innlogging
// men hindre tilfeldige innsendinger / spam: kun den som har fått URL-en
// fra "Marker som løst" kan svare, og kun før utløp.
const CSAT_SECRET = process.env.SESSION_SECRET || "csat-fallback-secret-change-me";
const CSAT_TTL_DAYS = 14;

function signCsatToken(payload: { ticketRef: string; expiresAt: number }): string {
  const body = `${payload.ticketRef}.${payload.expiresAt}`;
  const sig = crypto.createHmac("sha256", CSAT_SECRET).update(body).digest("base64url");
  return Buffer.from(`${body}.${sig}`).toString("base64url");
}

function verifyCsatToken(token: string): { ticketRef: string } | null {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const parts = decoded.split(".");
    if (parts.length !== 3) return null;
    const [ticketRef, expiresAtStr, sig] = parts;
    const body = `${ticketRef}.${expiresAtStr}`;
    const expected = crypto.createHmac("sha256", CSAT_SECRET).update(body).digest("base64url");
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const expiresAt = Number(expiresAtStr);
    if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
    return { ticketRef };
  } catch {
    return null;
  }
}

function fail(res: Response, scope: string, err: unknown, status = 500): void {
  const msg = err instanceof Error ? err.message : String(err);
  logger.error("DriftKonsoll", `${scope}: ${msg}`);
  res.status(status).json({ error: msg });
}

function getActorEmail(req: Request): string | null {
  // Sesjonen lagrer userId — for utskrift av "postedBy" tar vi det som er
  // tilgjengelig uten ekstra DB-spørring. Ekte brukernavn populeres ved
  // visning på klientsiden via /api/admin/me hvis ønskelig.
  return (req.session as { userId?: string }).userId ?? null;
}

export function registerDriftKonsollRoutes(app: Express): void {
  // =================================================================
  // 1. FEATURE FLAGS
  // =================================================================
  app.get("/api/admin/feature-flags", requireAdmin, async (_req, res) => {
    try {
      const rows = await db.select().from(featureFlags).orderBy(featureFlags.key, featureFlags.frontId);
      res.json({ rows });
    } catch (err) { fail(res, "GET feature-flags", err); }
  });

  app.get("/api/admin/feature-flags/keys", requireAdmin, async (_req, res) => {
    try { res.json({ keys: await listFlagKeys() }); }
    catch (err) { fail(res, "GET feature-flags/keys", err); }
  });

  app.post("/api/admin/feature-flags", requireAdmin, async (req, res) => {
    try {
      const parsed = insertFeatureFlagSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      // Upsert på (key, frontId, segment) så flippe-fra-UI er idempotent.
      const existing = await db.select().from(featureFlags)
        .where(and(
          eq(featureFlags.key, parsed.data.key),
          parsed.data.frontId ? eq(featureFlags.frontId, parsed.data.frontId) : isNull(featureFlags.frontId),
          parsed.data.segment ? eq(featureFlags.segment, parsed.data.segment) : isNull(featureFlags.segment),
        ));
      let row;
      if (existing[0]) {
        [row] = await db.update(featureFlags)
          .set({ ...parsed.data, updatedAt: new Date() })
          .where(eq(featureFlags.id, existing[0].id))
          .returning();
      } else {
        [row] = await db.insert(featureFlags).values(parsed.data).returning();
      }
      invalidateFeatureFlagCache();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST feature-flags", err); }
  });

  app.patch("/api/admin/feature-flags/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertFeatureFlagSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(featureFlags)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(featureFlags.id, req.params.id))
        .returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      invalidateFeatureFlagCache();
      res.json(row);
    } catch (err) { fail(res, "PATCH feature-flags", err); }
  });

  app.delete("/api/admin/feature-flags/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(featureFlags).where(eq(featureFlags.id, req.params.id));
      invalidateFeatureFlagCache();
      res.json({ ok: true });
    } catch (err) { fail(res, "DELETE feature-flags", err); }
  });

  // Test-eval: kall med ?key=foo&subjectId=...&frontId=...&segment=...
  app.get("/api/admin/feature-flags/eval", requireAdmin, async (req, res) => {
    try {
      const key = String(req.query.key ?? "");
      if (!key) return res.status(400).json({ error: "key er påkrevd" });
      const enabled = await isEnabled(key, {
        subjectId: (req.query.subjectId as string) ?? null,
        frontId: (req.query.frontId as string) ?? null,
        segment: (req.query.segment as string) ?? null,
      });
      res.json({ key, enabled });
    } catch (err) { fail(res, "GET feature-flags/eval", err); }
  });

  // Public API for klient-koden — krever ingen admin-sesjon, men leser
  // alltid med kontekst fra request (front auto-detected, subjekt fra
  // optional ?subjectId=).
  app.post("/api/feature-flags/check", async (req, res) => {
    try {
      const keys = Array.isArray(req.body?.keys) ? req.body.keys.filter((k: unknown) => typeof k === "string") : [];
      const ctx = {
        subjectId: typeof req.body?.subjectId === "string" ? req.body.subjectId : null,
        frontId: getFrontId(req),
        segment: typeof req.body?.segment === "string" ? req.body.segment : null,
      };
      const flags = await bulkEnabled(keys, ctx);
      res.json({ flags });
    } catch (err) { fail(res, "POST feature-flags/check", err); }
  });

  // =================================================================
  // 2. STATUS-PAGE: COMPONENTS + INCIDENTS
  // =================================================================
  app.get("/api/admin/status/components", requireAdmin, async (_req, res) => {
    try {
      const rows = await db.select().from(statusComponents)
        .orderBy(statusComponents.sortOrder, statusComponents.name);
      res.json({ rows });
    } catch (err) { fail(res, "GET status/components", err); }
  });

  app.post("/api/admin/status/components", requireAdmin, async (req, res) => {
    try {
      const parsed = insertStatusComponentSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(statusComponents).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST status/components", err); }
  });

  app.patch("/api/admin/status/components/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertStatusComponentSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(statusComponents)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(statusComponents.id, req.params.id))
        .returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH status/components", err); }
  });

  app.delete("/api/admin/status/components/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(statusComponents).where(eq(statusComponents.id, req.params.id));
      res.json({ ok: true });
    } catch (err) { fail(res, "DELETE status/components", err); }
  });

  app.get("/api/admin/status/incidents", requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? 50), 10) || 50));
      const rows = await db.select().from(incidents)
        .orderBy(desc(incidents.startedAt))
        .limit(limit);
      const ids = rows.map((r) => r.id);
      const updates = ids.length
        ? await db.select().from(incidentUpdates)
            .where(sql`${incidentUpdates.incidentId} = ANY(${ids})`)
            .orderBy(desc(incidentUpdates.postedAt))
        : [];
      const byIncident: Record<string, typeof updates> = {};
      for (const u of updates) {
        (byIncident[u.incidentId] ||= []).push(u);
      }
      res.json({
        rows: rows.map((r) => ({ ...r, updates: byIncident[r.id] ?? [] })),
      });
    } catch (err) { fail(res, "GET status/incidents", err); }
  });

  app.post("/api/admin/status/incidents", requireAdmin, async (req, res) => {
    try {
      const parsed = insertIncidentSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(incidents).values(parsed.data).returning();
      // Første update = opprettelse.
      await db.insert(incidentUpdates).values({
        incidentId: row.id,
        status: row.status,
        message: req.body.firstMessage ?? `Hendelsen er åpnet (${row.status}).`,
        postedBy: getActorEmail(req),
      });
      // Sett komponentene til 'degraded' hvis ikke admin har spesifisert noe.
      if (row.componentKeys && row.componentKeys.length > 0) {
        const target = req.body.componentStatus as StatusComponentLevel | undefined;
        const setTo: StatusComponentLevel = target && STATUS_COMPONENT_LEVELS.includes(target) ? target : (row.severity === "critical" ? "major" : "degraded");
        await db.update(statusComponents)
          .set({ currentStatus: setTo, updatedAt: new Date() })
          .where(sql`${statusComponents.key} = ANY(${row.componentKeys})`);
      }
      res.status(201).json(row);
    } catch (err) { fail(res, "POST status/incidents", err); }
  });

  app.patch("/api/admin/status/incidents/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertIncidentSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const patch: Partial<typeof incidents.$inferInsert> = { ...parsed.data, updatedAt: new Date() };
      if (parsed.data.status === "resolved" && !parsed.data.resolvedAt) {
        patch.resolvedAt = new Date();
      }
      const [row] = await db.update(incidents)
        .set(patch)
        .where(eq(incidents.id, req.params.id))
        .returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      // Når incident løses: sett komponentene tilbake til operational hvis
      // ingen andre aktive incidents bruker dem.
      if (row.status === "resolved" && row.componentKeys && row.componentKeys.length > 0) {
        for (const key of row.componentKeys) {
          const stillAffected = await db.select({ id: incidents.id }).from(incidents)
            .where(and(
              sql`${key} = ANY(${incidents.componentKeys})`,
              sql`${incidents.status} <> 'resolved'`,
            ));
          if (stillAffected.length === 0) {
            await db.update(statusComponents)
              .set({ currentStatus: "operational", updatedAt: new Date() })
              .where(eq(statusComponents.key, key));
          }
        }
      }
      res.json(row);
    } catch (err) { fail(res, "PATCH status/incidents", err); }
  });

  app.post("/api/admin/status/incidents/:id/updates", requireAdmin, async (req, res) => {
    try {
      const parsed = insertIncidentUpdateSchema.omit({ incidentId: true, postedBy: true }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(incidentUpdates).values({
        ...parsed.data,
        incidentId: req.params.id,
        postedBy: getActorEmail(req),
      }).returning();
      // Speil status til selve incident-en så listevisning og status-side
      // alltid speiler siste post.
      await db.update(incidents)
        .set({ status: parsed.data.status, updatedAt: new Date(), ...(parsed.data.status === "resolved" ? { resolvedAt: new Date() } : {}) })
        .where(eq(incidents.id, req.params.id));
      res.status(201).json(row);
    } catch (err) { fail(res, "POST status/incidents/:id/updates", err); }
  });

  // PUBLIC: /api/status — drives av offentlig /status-side. Ingen auth.
  app.get("/api/status", async (_req, res) => {
    try {
      const components = await db.select().from(statusComponents)
        .where(eq(statusComponents.isActive, true))
        .orderBy(statusComponents.sortOrder, statusComponents.name);
      const active = await db.select().from(incidents)
        .where(sql`${incidents.status} <> 'resolved'`)
        .orderBy(desc(incidents.startedAt));
      const recent = await db.select().from(incidents)
        .where(and(
          eq(incidents.status, "resolved"),
          gte(incidents.startedAt, sql`NOW() - INTERVAL '14 days'`),
        ))
        .orderBy(desc(incidents.startedAt))
        .limit(10);
      const allIds = [...active, ...recent].map((r) => r.id);
      const updates = allIds.length
        ? await db.select().from(incidentUpdates)
            .where(sql`${incidentUpdates.incidentId} = ANY(${allIds})`)
            .orderBy(desc(incidentUpdates.postedAt))
        : [];
      const byIncident: Record<string, typeof updates> = {};
      for (const u of updates) (byIncident[u.incidentId] ||= []).push(u);

      // Toppnivå: verste component-status.
      const order: Record<string, number> = { operational: 0, degraded: 1, partial: 2, major: 3 };
      const overall = components.reduce((worst, c) =>
        (order[c.currentStatus] ?? 0) > (order[worst] ?? 0) ? c.currentStatus : worst,
        "operational",
      );

      res.json({
        overall,
        updatedAt: new Date().toISOString(),
        components: components.map((c) => ({
          key: c.key, name: c.name, description: c.description,
          status: c.currentStatus, updatedAt: c.updatedAt,
        })),
        activeIncidents: active.map((i) => ({ ...i, updates: byIncident[i.id] ?? [] })),
        recentIncidents: recent.map((i) => ({ ...i, updates: byIncident[i.id] ?? [] })),
      });
    } catch (err) { fail(res, "GET /api/status", err); }
  });

  // =================================================================
  // 3. JOBBER
  // =================================================================
  app.get("/api/admin/drift-jobs", requireAdmin, async (_req, res) => {
    try {
      await ensureJobsSeeded();
      const rows = await db.select().from(driftJobs).orderBy(driftJobs.label);
      const defs = listJobDefinitions();
      const meta: Record<string, { description: string; schedule: string; category: string }> = {};
      for (const d of defs) meta[d.key] = { description: d.description, schedule: d.schedule, category: d.category };
      res.json({ rows: rows.map((r) => ({ ...r, ...meta[r.key] })) });
    } catch (err) { fail(res, "GET drift-jobs", err); }
  });

  app.get("/api/admin/drift-jobs/:key/runs", requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? 25), 10) || 25));
      const rows = await db.select().from(driftJobRuns)
        .where(eq(driftJobRuns.jobKey, req.params.key))
        .orderBy(desc(driftJobRuns.startedAt))
        .limit(limit);
      res.json({ rows });
    } catch (err) { fail(res, "GET drift-jobs/:key/runs", err); }
  });

  app.post("/api/admin/drift-jobs/:key/run", requireAdmin, async (req, res) => {
    try {
      const def = getJobDefinition(req.params.key);
      if (!def) return res.status(404).json({ error: "Ukjent jobb" });
      const [job] = await db.select().from(driftJobs).where(eq(driftJobs.key, req.params.key));
      if (job && !job.isEnabled) return res.status(409).json({ error: "Jobben er deaktivert" });
      const updated = await runJob(req.params.key, {
        triggeredBy: "manual",
        triggeredByUser: getActorEmail(req),
      });
      res.json(updated);
    } catch (err) { fail(res, "POST drift-jobs/:key/run", err); }
  });

  app.patch("/api/admin/drift-jobs/:key", requireAdmin, async (req, res) => {
    try {
      const enabled = req.body?.isEnabled;
      if (typeof enabled !== "boolean") return res.status(400).json({ error: "isEnabled (bool) påkrevd" });
      const [row] = await db.update(driftJobs)
        .set({ isEnabled: enabled, updatedAt: new Date() })
        .where(eq(driftJobs.key, req.params.key))
        .returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH drift-jobs", err); }
  });

  // =================================================================
  // 4. BACKUP
  // =================================================================
  app.get("/api/admin/backups", requireAdmin, async (_req, res) => {
    try {
      const latest = await getLatestBackupPerKind();
      const recent = await db.select({
        id: backupJobs.id,
        kind: backupJobs.kind,
        status: backupJobs.status,
        fileName: backupJobs.fileName,
        sizeBytes: backupJobs.sizeBytes,
        rowCount: backupJobs.rowCount,
        triggeredBy: backupJobs.triggeredBy,
        startedAt: backupJobs.startedAt,
        completedAt: backupJobs.completedAt,
        error: backupJobs.error,
      }).from(backupJobs).orderBy(desc(backupJobs.startedAt)).limit(50);
      // Varsel hvis ingen ok-backup siste 24t per kind.
      const warnings: string[] = [];
      const dayMs = 24 * 60 * 60 * 1000;
      for (const kind of BACKUP_KINDS) {
        const last = latest[kind];
        if (!last || last.status !== "ok" || !last.completedAt) {
          warnings.push(`Ingen vellykket ${kind}-backup siste 24t`);
          continue;
        }
        if (Date.now() - new Date(last.completedAt).getTime() > dayMs) {
          warnings.push(`${kind}-backup er over 24 timer gammel`);
        }
      }
      res.json({ latest, recent, warnings });
    } catch (err) { fail(res, "GET backups", err); }
  });

  app.post("/api/admin/backups/:kind/run", requireAdmin, async (req, res) => {
    try {
      const kind = req.params.kind as BackupKind;
      if (!BACKUP_KINDS.includes(kind)) return res.status(400).json({ error: "Ukjent backup-type" });
      const job = await runBackup(kind, "manual");
      res.json(job);
    } catch (err) { fail(res, "POST backups/:kind/run", err); }
  });

  app.get("/api/admin/backups/:id/download", requireAdmin, async (req, res) => {
    try {
      const data = await getBackupContent(req.params.id);
      if (!data) return res.status(404).json({ error: "Ingen filinnhold tilgjengelig" });
      res.set("Content-Type", "text/csv; charset=utf-8");
      res.set("Content-Disposition", `attachment; filename="${data.fileName}"`);
      res.send(data.content);
    } catch (err) { fail(res, "GET backups/:id/download", err); }
  });

  // =================================================================
  // 5. INNBOKS-MAKROER + SLA
  // =================================================================
  app.get("/api/admin/inbox/macros", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const search = (req.query.search as string)?.trim();
      const cond = and(
        frontId ? or(eq(inboxMacros.frontId, frontId), isNull(inboxMacros.frontId)) : undefined,
        search ? ilike(inboxMacros.title, `%${search}%`) : undefined,
      );
      const rows = await db.select().from(inboxMacros)
        .where(cond)
        .orderBy(desc(inboxMacros.usageCount), inboxMacros.title);
      res.json({ rows });
    } catch (err) { fail(res, "GET inbox/macros", err); }
  });

  app.post("/api/admin/inbox/macros", requireAdmin, async (req, res) => {
    try {
      const body = { ...req.body, frontId: req.body.frontId ?? getFrontId(req) };
      const parsed = insertInboxMacroSchema.safeParse(body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(inboxMacros).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST inbox/macros", err); }
  });

  app.patch("/api/admin/inbox/macros/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertInboxMacroSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(inboxMacros)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(inboxMacros.id, req.params.id))
        .returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH inbox/macros", err); }
  });

  app.delete("/api/admin/inbox/macros/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(inboxMacros).where(eq(inboxMacros.id, req.params.id));
      res.json({ ok: true });
    } catch (err) { fail(res, "DELETE inbox/macros", err); }
  });

  app.post("/api/admin/inbox/macros/:id/use", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.update(inboxMacros)
        .set({ usageCount: sql`${inboxMacros.usageCount} + 1`, updatedAt: new Date() })
        .where(eq(inboxMacros.id, req.params.id))
        .returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "POST inbox/macros/:id/use", err); }
  });

  app.get("/api/admin/inbox/sla", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const cond = frontId ? or(eq(inboxSlaConfigs.frontId, frontId), isNull(inboxSlaConfigs.frontId)) : undefined;
      const rows = await db.select().from(inboxSlaConfigs)
        .where(cond)
        .orderBy(inboxSlaConfigs.category);
      res.json({ rows });
    } catch (err) { fail(res, "GET inbox/sla", err); }
  });

  app.post("/api/admin/inbox/sla", requireAdmin, async (req, res) => {
    try {
      const body = { ...req.body, frontId: req.body.frontId ?? getFrontId(req) };
      const parsed = insertInboxSlaConfigSchema.safeParse(body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      // Upsert på (frontId, category).
      const existing = await db.select().from(inboxSlaConfigs)
        .where(and(
          parsed.data.frontId ? eq(inboxSlaConfigs.frontId, parsed.data.frontId) : isNull(inboxSlaConfigs.frontId),
          eq(inboxSlaConfigs.category, parsed.data.category),
        ));
      let row;
      if (existing[0]) {
        [row] = await db.update(inboxSlaConfigs)
          .set({ ...parsed.data, updatedAt: new Date() })
          .where(eq(inboxSlaConfigs.id, existing[0].id))
          .returning();
      } else {
        [row] = await db.insert(inboxSlaConfigs).values(parsed.data).returning();
      }
      res.status(201).json(row);
    } catch (err) { fail(res, "POST inbox/sla", err); }
  });

  app.delete("/api/admin/inbox/sla/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(inboxSlaConfigs).where(eq(inboxSlaConfigs.id, req.params.id));
      res.json({ ok: true });
    } catch (err) { fail(res, "DELETE inbox/sla", err); }
  });

  // =================================================================
  // 6. CSAT (admin: stats + last responses; public: submit)
  // =================================================================
  app.get("/api/admin/csat", requireAdmin, async (req, res) => {
    try {
      const days = Math.min(180, Math.max(1, parseInt(String(req.query.days ?? 30), 10) || 30));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const rows = await db.select().from(csatResponses)
        .where(gte(csatResponses.submittedAt, since))
        .orderBy(desc(csatResponses.submittedAt))
        .limit(200);
      const total = rows.length;
      const sum = rows.reduce((acc, r) => acc + r.score, 0);
      const avg = total > 0 ? sum / total : 0;
      const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      for (const r of rows) dist[r.score] = (dist[r.score] ?? 0) + 1;
      res.json({ rows, stats: { total, average: Number(avg.toFixed(2)), distribution: dist } });
    } catch (err) { fail(res, "GET csat", err); }
  });

  // Public submit. Krever HMAC-signert token fra "Marker som løst"-flyten
  // for å unngå spam og data-forurensning fra utlogget kontekst. Token
  // binder ticketRef til submit, så agent kan ikke endre hvilken sak svaret
  // gjelder, og er kortlivet (14 dager).
  const submitSchema = insertCsatResponseSchema.extend({
    token: z.string().min(10),
  });
  app.post("/api/csat/submit", async (req, res) => {
    try {
      const parsed = submitSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      if (parsed.data.score < 1 || parsed.data.score > 5) return res.status(400).json({ error: "score må være 1..5" });
      const verified = verifyCsatToken(parsed.data.token);
      if (!verified) return res.status(401).json({ error: "Ugyldig eller utløpt CSAT-token" });
      if (verified.ticketRef !== parsed.data.ticketRef) {
        return res.status(401).json({ error: "Token matcher ikke ticketRef" });
      }
      // Idempotens på ticketRef: tillat kun ett svar per sak.
      const existing = await db.select({ id: csatResponses.id }).from(csatResponses)
        .where(eq(csatResponses.ticketRef, parsed.data.ticketRef)).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: "Du har allerede svart på denne saken." });
      }
      const { token: _t, ...row } = parsed.data;
      const [inserted] = await db.insert(csatResponses).values(row).returning();
      // Task #2465 — CSAT-svar på helpdesk-saker speiles til
      // helpdesk_ticket_csat så admin-rapporten i HelpdeskInnboks viser
      // svaret pr. ticket. Prefiks `helpdesk:<ticketId>` settes ved
      // utsending i `dispatchCsatForTicket`.
      try {
        if (parsed.data.ticketRef.startsWith("helpdesk:")) {
          const ticketId = parsed.data.ticketRef.slice("helpdesk:".length);
          const { helpdeskTicketCsat, helpdeskTickets } = await import("@shared/schema");
          await db.update(helpdeskTicketCsat).set({
            score: parsed.data.score,
            comment: parsed.data.comment ?? null,
            answeredAt: new Date(),
          }).where(eq(helpdeskTicketCsat.ticketId, ticketId));

          // Task #2480 — varsle agenten direkte når kunden gir lav CSAT (1–2)
          // så hen kan reagere raskt med oppfølging eller læring. Vi publiserer
          // en orb-notifikasjon adressert til assignee_user_id; bell-dot og
          // orb `notification.new`-event plukker den opp automatisk.
          if (parsed.data.score <= 2) {
            try {
              const [ticket] = await db.select({
                id: helpdeskTickets.id,
                ticketNumber: helpdeskTickets.ticketNumber,
                subject: helpdeskTickets.subject,
                assigneeUserId: helpdeskTickets.assigneeUserId,
              }).from(helpdeskTickets).where(eq(helpdeskTickets.id, ticketId)).limit(1);
              if (ticket?.assigneeUserId) {
                const { createOrbNotification } = await import("../orb-memory");
                const title = `Lav CSAT (${parsed.data.score}/5) på sak #${ticket.ticketNumber}`;
                const commentSnippet = parsed.data.comment
                  ? ` — "${parsed.data.comment.slice(0, 140)}${parsed.data.comment.length > 140 ? "…" : ""}"`
                  : "";
                const message = `Kunden ga ${parsed.data.score}/5 på "${ticket.subject}".${commentSnippet}`;
                await createOrbNotification(
                  "helpdesk_csat_low",
                  title,
                  message,
                  parsed.data.score === 1 ? "critical" : "warning",
                  {
                    ticketId: ticket.id,
                    ticketNumber: ticket.ticketNumber,
                    score: parsed.data.score,
                    link: `/admin/helpdesk/innboks?ticket=${ticket.id}`,
                  },
                  ticket.assigneeUserId,
                );
              }
            } catch (notifyErr) {
              logger.error("DriftKonsoll", `csat-low-notify: ${String(notifyErr)}`);
            }
          }
        }
      } catch (mirrorErr) {
        logger.error("DriftKonsoll", `csat-helpdesk-mirror: ${String(mirrorErr)}`);
      }
      res.status(201).json({ ok: true, id: inserted.id });
    } catch (err) { fail(res, "POST /api/csat/submit", err); }
  });

  // Front-end kaller denne for å sjekke at en token er gyldig før skjemaet
  // vises. Slik unngår vi at kunden fyller ut og taper svar på utløpt link.
  app.get("/api/csat/verify", async (req, res) => {
    const token = String(req.query.token ?? "");
    const verified = verifyCsatToken(token);
    if (!verified) return res.status(401).json({ ok: false });
    const existing = await db.select({ id: csatResponses.id }).from(csatResponses)
      .where(eq(csatResponses.ticketRef, verified.ticketRef)).limit(1);
    res.json({ ok: true, ticketRef: verified.ticketRef, alreadyAnswered: existing.length > 0 });
  });

  // =================================================================
  // 6b. Innboks: lukk sak + dispatch CSAT-invitasjon
  // =================================================================
  // Wire-up for "Marker som løst". Vi bruker communication_logs som
  // sak-proxy inntil et eget ticket-modul finnes. status="resolved"
  // brukes av SLA-monitoren for å filtrere ut lukkede saker.
  // Task #1891 — backward-compat shim. Den nye veien er
  // POST /api/admin/support/threads/:id/close. Vi beholder denne én
  // release-syklus så gamle UI-bygg ikke faller. I tillegg til å
  // sette communication_logs.status='resolved' lukker vi også tråden
  // som inneholder denne loggen, slik at SLA-monitoren ikke ser den.
  app.post("/api/admin/inbox/cases/:logId/close", requireAdmin, async (req, res) => {
    try {
      const id = req.params.logId;
      const ticketRef = `log:${id}`;
      const [updated] = await db.update(communicationLogs)
        .set({ status: "resolved" })
        .where(eq(communicationLogs.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: "Sak ikke funnet" });
      try {
        const { closeThreadByLogId } = await import("./admin-support-threads");
        await closeThreadByLogId(id);
      } catch (err) {
        logger.warn("Inbox", `Klarte ikke å lukke parallell support_thread for log ${id}: ${err}`);
      }
      const expiresAt = Date.now() + CSAT_TTL_DAYS * 24 * 60 * 60 * 1000;
      const token = signCsatToken({ ticketRef, expiresAt });
      const csatPath = `/csat/${token}`;
      logger.info("Inbox", `Sak ${id} markert som løst (legacy shim), CSAT-token utstedt (utløper ${new Date(expiresAt).toISOString()})`);
      res.json({ ok: true, ticketRef, csatPath, expiresAt });
    } catch (err) { fail(res, "POST inbox/cases/:logId/close", err); }
  });

  // Returnerer åpne saker (status != resolved/failed) sammen med beregnet
  // SLA-rest per sak. Brukes både av Innboks-UI for live-countdown og av
  // scheduler-jobben "inbox-sla-monitor".
  app.get("/api/admin/inbox/sla-status", requireAdmin, async (req, res) => {
    try {
      // Task #1893 — Unified SLA-status: bygger nå direkte på
      // support_threads.slaCategory (samme kilde som inbox-sla-monitor)
      // i stedet for communication_logs.type. Returnerer både threadId
      // (kanonisk) og logId (= metadata.firstLogId) for bakoverkompat
      // med eksisterende UI-mapping.
      const frontId = getFrontId(req);
      const slas = await db.select().from(inboxSlaConfigs)
        .where(frontId ? or(eq(inboxSlaConfigs.frontId, frontId), isNull(inboxSlaConfigs.frontId)) : undefined);
      const slaByCat = new Map(slas.map((s) => [s.category, s]));
      const openThreads = await db.select().from(supportThreads)
        .where(sql`${supportThreads.status} NOT IN ('resolved', 'closed', 'failed')`)
        .orderBy(desc(supportThreads.createdAt))
        .limit(200);
      const now = Date.now();
      const items = openThreads.map((th) => {
        const sla = slaByCat.get(th.slaCategory) ?? slaByCat.get("default") ?? null;
        const meta = (th.metadata ?? {}) as Record<string, unknown>;
        const firstLogId = (meta.firstLogId as string | undefined) ?? null;
        if (!sla) return { threadId: th.id, logId: firstLogId, slaCategory: th.slaCategory, sla: null };
        // Task #1893 — første-svar-SLA måles fra siste kunde-melding
        // (eller tråd-opprettelse hvis vi enda ikke har en innkommende
        // melding loggført). Speiler inbox-sla-monitor.
        const anchor = th.lastCustomerMessageAt ?? th.createdAt;
        const ageMs = now - new Date(anchor).getTime();
        const respDeadlineMs = sla.firstResponseMinutes * 60 * 1000;
        const resDeadlineMs = sla.resolutionMinutes * 60 * 1000;
        return {
          threadId: th.id,
          logId: firstLogId,
          slaCategory: th.slaCategory,
          sla: {
            category: sla.category,
            firstResponseMinutes: sla.firstResponseMinutes,
            resolutionMinutes: sla.resolutionMinutes,
            ageMinutes: Math.round(ageMs / 60_000),
            firstResponseRemainingMinutes: Math.round((respDeadlineMs - ageMs) / 60_000),
            resolutionRemainingMinutes: Math.round((resDeadlineMs - ageMs) / 60_000),
            firstResponseBreached: th.firstResponseAt ? false : ageMs > respDeadlineMs,
            resolutionBreached: th.resolvedAt ? false : ageMs > resDeadlineMs,
            escalateOnBreach: sla.escalateOnBreach,
          },
        };
      });
      res.json({ items, configured: slas.length });
    } catch (err) { fail(res, "GET inbox/sla-status", err); }
  });

  // =================================================================
  // 7. KUNNSKAPSBASE
  // =================================================================
  app.get("/api/admin/kb", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const search = (req.query.search as string)?.trim();
      const cond = and(
        frontId ? or(eq(kbArticles.frontId, frontId), isNull(kbArticles.frontId)) : undefined,
        search ? or(ilike(kbArticles.title, `%${search}%`), ilike(kbArticles.body, `%${search}%`)) : undefined,
      );
      const rows = await db.select().from(kbArticles)
        .where(cond)
        .orderBy(desc(kbArticles.updatedAt));
      res.json({ rows });
    } catch (err) { fail(res, "GET kb", err); }
  });

  app.post("/api/admin/kb", requireAdmin, async (req, res) => {
    try {
      const body = { ...req.body, frontId: req.body.frontId ?? getFrontId(req) };
      const parsed = insertKbArticleSchema.safeParse(body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(kbArticles).values(parsed.data).returning();
      res.status(201).json(row);
    } catch (err) { fail(res, "POST kb", err); }
  });

  app.patch("/api/admin/kb/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertKbArticleSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.update(kbArticles)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(kbArticles.id, req.params.id))
        .returning();
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json(row);
    } catch (err) { fail(res, "PATCH kb", err); }
  });

  app.delete("/api/admin/kb/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(kbArticles).where(eq(kbArticles.id, req.params.id));
      res.json({ ok: true });
    } catch (err) { fail(res, "DELETE kb", err); }
  });

  // Task #1894 — Eksplisitt "brukt"-teller når agenten faktisk setter
  // inn et KB-svar i et utkast. Kalles fra SakDetaljDrawer "Sett inn"-knapp.
  // Holdes adskilt fra /kb/search auto-counter slik at ekte bruks-rate
  // måles uten støy fra eksplorative søk.
  app.post("/api/admin/kb/:id/used", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.update(kbArticles)
        .set({ usageCount: sql`${kbArticles.usageCount} + 1`, updatedAt: new Date() })
        .where(eq(kbArticles.id, req.params.id))
        .returning({ id: kbArticles.id, usageCount: kbArticles.usageCount });
      if (!row) return res.status(404).json({ error: "Ikke funnet" });
      res.json({ ok: true, usageCount: row.usageCount });
    } catch (err) { fail(res, "POST kb/:id/used", err); }
  });

  // Søke-endepunkt brukt av AI-assistenten i innboksen.
  app.get("/api/admin/kb/search", requireAdmin, async (req, res) => {
    try {
      const q = (req.query.q as string)?.trim() ?? "";
      const limit = Math.min(20, Math.max(1, parseInt(String(req.query.limit ?? 5), 10) || 5));
      if (!q) return res.json({ rows: [] });
      const rows = await db.select().from(kbArticles)
        .where(and(
          eq(kbArticles.isActive, true),
          or(ilike(kbArticles.title, `%${q}%`), ilike(kbArticles.body, `%${q}%`)),
        ))
        .orderBy(desc(kbArticles.usageCount), desc(kbArticles.updatedAt))
        .limit(limit);
      // Tell bruk i bakgrunnen så vi vet hvilke artikler som faktisk
      // hjelper. Drift kan deretter pusse opp/arkivere svake artikler.
      if (rows.length > 0) {
        await db.update(kbArticles)
          .set({ usageCount: sql`${kbArticles.usageCount} + 1` })
          .where(sql`${kbArticles.id} = ANY(${rows.map((r) => r.id)})`);
      }
      res.json({ rows });
    } catch (err) { fail(res, "GET kb/search", err); }
  });
}
