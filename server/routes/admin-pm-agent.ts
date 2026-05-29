// Task #2967 — PM-agent admin-API.
//
// Endepunkter:
//   GET    /api/admin/pm-agent/inbox                        — auto-genererte tasks ventende godkjenning
//   POST   /api/admin/pm-agent/inbox/:id/approve            — godkjenn (evt. flytt til prosjekt)
//   POST   /api/admin/pm-agent/inbox/:id/reject             — avvis (status=cancelled)
//   GET    /api/admin/pm-agent/agents                       — agent-registry + siste 10 kjøringer + snitt-kost/-tid
//   POST   /api/admin/pm-agent/plan                         — kjør PM-planner (scope=all|project|mine)
//   POST   /api/admin/pm-agent/run-signals                  — manuell trigger av alle signal-adaptere
//   POST   /api/admin/pm-agent/meeting-notes                — lim inn notater → AI-action-items + tasks
//   POST   /api/admin/pm-agent/meeting-notes/transcribe     — lyd-opplasting → Whisper-transkripsjon
//   POST   /api/admin/pm-agent/tasks/:id/run                — kjør spesifikk capability på en oppgave
//
// Alle skopes via req.tenantContext (samme mønster som admin-projects).

import type { Express, Request, Response } from "express";
import multer from "multer";
import OpenAI from "openai";
import { z } from "zod";
import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { tasks, agentCapabilities, taskAgentRuns, projects } from "@shared/schema";
import { runAgentTask, runPlanner, runAllSignals } from "../services/pm-agent";
import { extractActionItemsFromNotes } from "../services/pm-agent/signals/meeting-notes";

interface TenantCtx { tenantId: string; userId: string }

function ctxFor(req: Request): TenantCtx | null {
  const ctx = (req as Request & { tenantContext?: { tenantId?: string; userId?: string } }).tenantContext;
  const sessionUser = (req as Request & { user?: { id?: string } }).user;
  const userId = ctx?.userId ?? sessionUser?.id;
  const tenantId = ctx?.tenantId;
  if (!tenantId || !userId) return null;
  return { tenantId, userId };
}

function bad(res: Response, status: number, error: string, details?: unknown) {
  return res.status(status).json({ error, details });
}

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /audio\//i.test(file.mimetype) || /\.(mp3|m4a|mp4|wav|webm|ogg|flac)$/i.test(file.originalname);
    cb(null, ok);
  },
});

export function registerAdminPmAgentRoutes(app: Express): void {
  // --------------------------- INBOX ----------------------------------
  app.get("/api/admin/pm-agent/inbox", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const sourceFilter = typeof req.query.source === "string" ? req.query.source : null;
    try {
      const where = sourceFilter
        ? and(
            eq(tasks.tenantId, ctx.tenantId),
            eq(tasks.status, "todo"),
            eq(tasks.sourceKind, sourceFilter as any),
          )
        : and(
            eq(tasks.tenantId, ctx.tenantId),
            eq(tasks.status, "todo"),
          );
      const rows = await db
        .select()
        .from(tasks)
        .where(and(where, sql`${tasks.sourceKind} <> 'manual'`, isNull(tasks.projectId)))
        .orderBy(desc(tasks.createdAt))
        .limit(200);
      return res.json({ tasks: rows });
    } catch (err) {
      logger.error("pm-agent/inbox", "" + (err as Error).message);
      return bad(res, 500, "list_failed");
    }
  });

  const approveSchema = z.object({
    projectId: z.string().optional().nullable(),
    assigneeUserId: z.string().optional().nullable(),
  });
  app.post("/api/admin/pm-agent/inbox/:id/approve", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = approveSchema.safeParse(req.body ?? {});
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const [existing] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, req.params.id), eq(tasks.tenantId, ctx.tenantId)))
        .limit(1);
      if (!existing) return bad(res, 404, "not_found");
      const updates: Record<string, unknown> = {
        ownerUserId: parsed.data.assigneeUserId ?? ctx.userId,
        assigneeUserId: parsed.data.assigneeUserId ?? ctx.userId,
        statusChangedAt: new Date(),
      };
      if (parsed.data.projectId) {
        updates.projectId = parsed.data.projectId;
        updates.kind = "team";
      }
      const [updated] = await db.update(tasks).set(updates).where(eq(tasks.id, req.params.id)).returning();
      return res.json({ task: updated });
    } catch (err) {
      logger.error("pm-agent/inbox-approve", "" + (err as Error).message);
      return bad(res, 500, "approve_failed");
    }
  });

  app.post("/api/admin/pm-agent/inbox/:id/reject", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const [existing] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, req.params.id), eq(tasks.tenantId, ctx.tenantId)))
        .limit(1);
      if (!existing) return bad(res, 404, "not_found");
      const [updated] = await db
        .update(tasks)
        .set({ status: "cancelled", statusChangedAt: new Date() })
        .where(eq(tasks.id, req.params.id))
        .returning();
      return res.json({ task: updated });
    } catch (err) {
      logger.error("pm-agent/inbox-reject", "" + (err as Error).message);
      return bad(res, 500, "reject_failed");
    }
  });

  // ---------------------------- AGENTS --------------------------------
  app.get("/api/admin/pm-agent/agents", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const capsRaw = await db
        .select()
        .from(agentCapabilities)
        .where(or(isNull(agentCapabilities.tenantId), eq(agentCapabilities.tenantId, ctx.tenantId)))
        .orderBy(agentCapabilities.category, agentCapabilities.slug);
      // Task #3102 — dedup på slug: tenant-spesifikk override skygger
      // for global mal (enabled=false skal faktisk pause for tenanten).
      const capsBySlug = new Map<string, typeof capsRaw[number]>();
      for (const c of capsRaw) {
        const existing = capsBySlug.get(c.slug);
        if (!existing || (c.tenantId && !existing.tenantId)) capsBySlug.set(c.slug, c);
      }
      const caps = Array.from(capsBySlug.values());

      // Aggregat-stats pr capability — siste 30d. Task #3102: ta også
      // med siste-run-tidspunkt slik at admin-UI kan vise helse-prikk.
      const stats = (
        await db.execute(sql`
          SELECT capability_slug,
                 COUNT(*)::int AS run_count,
                 AVG(cost_ore)::int AS avg_cost_ore,
                 AVG(duration_ms)::int AS avg_duration_ms,
                 COUNT(*) FILTER (WHERE status = 'success')::int AS success_count,
                 COUNT(*) FILTER (WHERE status = 'failure')::int AS failure_count,
                 MAX(r.created_at) AS last_run_at
          FROM task_agent_runs r
          JOIN tasks t ON t.id = r.task_id
          WHERE t.tenant_id = ${ctx.tenantId}
            AND r.created_at > NOW() - INTERVAL '30 days'
          GROUP BY capability_slug
        `)
      ).rows as Array<{
        capability_slug: string;
        run_count: number;
        avg_cost_ore: number | null;
        avg_duration_ms: number | null;
        success_count: number;
        failure_count: number;
        last_run_at: string | Date | null;
      }>;
      const statsBySlug = new Map(stats.map((s) => [s.capability_slug, s]));

      // Siste 10 kjøringer på tvers — for "siste aktivitet"-panel.
      const recent = (
        await db.execute(sql`
          SELECT r.id, r.task_id, r.capability_slug, r.status, r.cost_ore, r.duration_ms,
                 r.created_at, t.title
          FROM task_agent_runs r
          JOIN tasks t ON t.id = r.task_id
          WHERE t.tenant_id = ${ctx.tenantId}
          ORDER BY r.created_at DESC
          LIMIT 10
        `)
      ).rows;

      return res.json({
        agents: caps.map((c) => ({
          ...c,
          stats: statsBySlug.get(c.slug) ?? {
            run_count: 0,
            avg_cost_ore: 0,
            avg_duration_ms: 0,
            success_count: 0,
            failure_count: 0,
          },
        })),
        recent,
      });
    } catch (err) {
      logger.error("pm-agent/agents", "" + (err as Error).message);
      return bad(res, 500, "agents_failed");
    }
  });

  // Task #3102 — pause/aktiver agent (admin-handling).
  // For å unngå at en tenant-admin kan mutere globale (tenant_id NULL)
  // capability-rader på tvers av tenants, oppretter vi/oppdaterer en
  // tenant-spesifikk override-rad. Planner/agent-registry-respons
  // foretrekker tenant-raden hvis den finnes (jf. tenant-shadow-logikk
  // i planner.ts og GET /agents under).
  const toggleSchema = z.object({ enabled: z.boolean() });
  app.patch("/api/admin/pm-agent/agents/:slug", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = toggleSchema.safeParse(req.body ?? {});
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      // Eksisterende tenant-rad?
      const [existingTenantRow] = await db
        .select()
        .from(agentCapabilities)
        .where(
          and(
            eq(agentCapabilities.slug, req.params.slug),
            eq(agentCapabilities.tenantId, ctx.tenantId),
          ),
        )
        .limit(1);
      if (existingTenantRow) {
        const [updated] = await db
          .update(agentCapabilities)
          .set({ enabled: parsed.data.enabled })
          .where(eq(agentCapabilities.id, existingTenantRow.id))
          .returning();
        return res.json({ agent: updated });
      }
      // Ingen tenant-rad — finn global mal for å speile metadata.
      const [globalRow] = await db
        .select()
        .from(agentCapabilities)
        .where(
          and(
            eq(agentCapabilities.slug, req.params.slug),
            isNull(agentCapabilities.tenantId),
          ),
        )
        .limit(1);
      if (!globalRow) return bad(res, 404, "not_found");
      const [created] = await db
        .insert(agentCapabilities)
        .values({
          tenantId: ctx.tenantId,
          slug: globalRow.slug,
          name: globalRow.name,
          description: globalRow.description,
          category: globalRow.category,
          inputSchema: globalRow.inputSchema,
          outputSchema: globalRow.outputSchema,
          enabled: parsed.data.enabled,
        })
        .returning();
      return res.json({ agent: created });
    } catch (err) {
      logger.error("pm-agent/agent-toggle", "" + (err as Error).message);
      return bad(res, 500, "toggle_failed");
    }
  });

  // Task #3102 — siste 50 events for én capability (agent-logg).
  app.get("/api/admin/pm-agent/agents/:slug/runs", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "50"), 10) || 50, 1), 200);
    try {
      const rows = (
        await db.execute(sql`
          SELECT r.id, r.task_id, r.capability_slug, r.status, r.cost_ore,
                 r.duration_ms, r.error_message, r.created_at,
                 r.started_at, r.finished_at, t.title
          FROM task_agent_runs r
          JOIN tasks t ON t.id = r.task_id
          WHERE t.tenant_id = ${ctx.tenantId}
            AND r.capability_slug = ${req.params.slug}
          ORDER BY r.created_at DESC
          LIMIT ${limit}
        `)
      ).rows;
      return res.json({ runs: rows });
    } catch (err) {
      logger.error("pm-agent/agent-runs", "" + (err as Error).message);
      return bad(res, 500, "runs_failed");
    }
  });

  // ---------------------------- PLAN ----------------------------------
  const planSchema = z.object({
    scope: z.enum(["all", "project", "mine"]).default("all"),
    projectId: z.string().optional().nullable(),
  });
  app.post("/api/admin/pm-agent/plan", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = planSchema.safeParse(req.body ?? {});
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const plan = await runPlanner({
        tenantId: ctx.tenantId,
        triggeredByUserId: ctx.userId,
        scope: parsed.data.scope,
        projectId: parsed.data.projectId ?? null,
        userId: ctx.userId,
      });
      return res.json({ plan });
    } catch (err) {
      logger.error("pm-agent/plan", "" + (err as Error).message);
      return bad(res, 500, "plan_failed");
    }
  });

  // -------------------------- RUN SIGNALS -----------------------------
  app.post("/api/admin/pm-agent/run-signals", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const result = await runAllSignals();
      return res.json(result);
    } catch (err) {
      logger.error("pm-agent/run-signals", "" + (err as Error).message);
      return bad(res, 500, "run_signals_failed");
    }
  });

  // -------------------- MEETING NOTES / TRANSCRIBE -------------------
  // Task #2982 — lyd-opplasting → Whisper → transkripsjon.
  // Returnerer kun teksten; selve action-item-ekstraksjon skjer via
  // den eksisterende POST /meeting-notes-ruten nedenfor.
  app.post(
    "/api/admin/pm-agent/meeting-notes/transcribe",
    requireAdmin,
    audioUpload.single("audio"),
    async (req, res) => {
      if (!req.file) return bad(res, 400, "no_audio_file");
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) return bad(res, 500, "missing_openai_key");
      try {
        const openai = new OpenAI({ apiKey });
        const audioFile = new File(
          [req.file.buffer],
          req.file.originalname || "audio.mp3",
          { type: req.file.mimetype || "audio/mpeg" },
        );
        const result = await openai.audio.transcriptions.create({
          file: audioFile,
          model: "whisper-1",
          language: "no",
        });
        return res.json({ text: result.text });
      } catch (err) {
        logger.error("pm-agent/transcribe", "" + (err as Error).message);
        return bad(res, 500, "transcription_failed");
      }
    },
  );

  // ------------------------- MEETING NOTES ----------------------------
  const notesSchema = z.object({
    notes: z.string().min(1).max(20_000),
    projectId: z.string().optional().nullable(),
  });
  app.post("/api/admin/pm-agent/meeting-notes", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = notesSchema.safeParse(req.body ?? {});
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const extracted = await extractActionItemsFromNotes(parsed.data.notes);
      const created: Array<{ id: string; title: string }> = [];
      for (const item of extracted.items) {
        const dueAt = item.dueHint ? parseFuzzyDue(item.dueHint) : null;
        const [row] = await db
          .insert(tasks)
          .values({
            tenantId: ctx.tenantId,
            ownerUserId: ctx.userId,
            assigneeUserId: ctx.userId,
            projectId: parsed.data.projectId ?? null,
            title: item.title,
            description: item.notes ?? null,
            status: "todo",
            kind: parsed.data.projectId ? "team" : "personal",
            sourceKind: "meeting_notes",
            sourceMeta: { ownerHint: item.ownerHint ?? null, dueHint: item.dueHint ?? null },
            dueAt,
            labels: ["møte"],
          })
          .returning({ id: tasks.id, title: tasks.title });
        created.push(row);
      }
      return res.json({ extracted: extracted.items, created, costOre: extracted.costOre });
    } catch (err) {
      logger.error("pm-agent/meeting-notes", "" + (err as Error).message);
      return bad(res, 500, "meeting_notes_failed");
    }
  });

  // -------------------------- RUN AGENT -------------------------------
  const runAgentSchema = z.object({
    capabilitySlug: z.string().min(1),
    input: z.record(z.unknown()).optional(),
    idempotencyKey: z.string().optional().nullable(),
  });
  app.post("/api/admin/pm-agent/tasks/:id/run", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = runAgentSchema.safeParse(req.body ?? {});
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const [task] = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.id, req.params.id), eq(tasks.tenantId, ctx.tenantId)))
        .limit(1);
      if (!task) return bad(res, 404, "not_found");
      const result = await runAgentTask({
        taskId: req.params.id,
        capabilitySlug: parsed.data.capabilitySlug,
        input: parsed.data.input ?? {},
        idempotencyKey: parsed.data.idempotencyKey ?? null,
        triggeredByUserId: ctx.userId,
      });
      return res.json({ result });
    } catch (err) {
      logger.error("pm-agent/run-agent", "" + (err as Error).message);
      return bad(res, 500, "run_failed");
    }
  });

  // -------------------- BUDGET-PATCH PÅ PROSJEKT ----------------------
  const budgetSchema = z.object({
    budgetOre: z.number().int().nonnegative().nullable(),
    budgetMinutes: z.number().int().nonnegative().nullable(),
  });
  app.patch("/api/admin/projects/:id/budget", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = budgetSchema.safeParse(req.body ?? {});
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const [updated] = await db
        .update(projects)
        .set({ budgetOre: parsed.data.budgetOre, budgetMinutes: parsed.data.budgetMinutes })
        .where(and(eq(projects.id, req.params.id), eq(projects.tenantId, ctx.tenantId)))
        .returning();
      if (!updated) return bad(res, 404, "not_found");
      return res.json({ project: updated });
    } catch (err) {
      logger.error("pm-agent/budget-patch", "" + (err as Error).message);
      return bad(res, 500, "budget_failed");
    }
  });
}

// Best-effort norsk fuzzy-due parser. Returnerer null hvis vi ikke
// finner noe. Sentral dato-håndtering bor i client/src/lib/parseNorskDato.ts;
// her tar vi bare absolutt-datoer på ISO eller dd.mm.yyyy-form.
function parseFuzzyDue(input: string): Date | null {
  const trim = input.trim();
  if (!trim) return null;
  const iso = Date.parse(trim);
  if (!isNaN(iso)) return new Date(iso);
  const m = trim.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) {
    const [, d, mo, y] = m;
    return new Date(Number(y), Number(mo) - 1, Number(d), 12, 0, 0);
  }
  return null;
}
