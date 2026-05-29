// Task #2966 — Team-prosjekter + multi-view + samarbeid.
//
// Utvider Task #2965-fundamentet med:
//   - Medlems-styring (invite/role/remove)
//   - Buckets / seksjoner (kanban-kolonner)
//   - Kommentarer + @mentions (gjenbruker createAdminNotification)
//   - Vedlegg (uploads/-prefiks, samme orphan-cleanup som Studio)
//   - Sjekkliste-items
//   - Task dependencies + critical-path
//   - Recurring-regel patch (scheduler materialiserer)
//   - Aktivitets-feed (leser audit_logs filtrert)
//   - Cmd+K palette-søk (project + task fuzzy match)
//
// Alt scopes per tenant og medlemskap. Tilgangsfunksjonene importeres
// fra admin-projects.ts som har den kanoniske implementasjonen.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, desc, eq, inArray, ilike, or, sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { withTenantScope } from "../db-scope";
import { logAudit } from "../audit";
import { createAdminNotification } from "../notifications";
import {
  projects,
  projectMembers,
  projectBuckets,
  projectSavedViews,
  tasks,
  taskComments,
  taskAttachments,
  taskChecklistItems,
  taskDependencies,
  PROJECT_MEMBER_ROLES,
  PROJECT_MEMBER_WRITE_ROLES,
  TASK_DEPENDENCY_TYPES,
  recurringRuleSchema,
  savedViewFiltersSchema,
} from "@shared/schema";
import { auditLogs, users } from "@shared/schema";

interface TenantCtx {
  tenantId: string;
  userId: string;
}

function ctxFor(req: Request): TenantCtx | null {
  const ctx = (req as Request & {
    tenantContext?: { tenantId?: string; userId?: string };
  }).tenantContext;
  const sessionUser = (req as Request & { user?: { id?: string } }).user;
  const userId = ctx?.userId ?? sessionUser?.id;
  const tenantId = ctx?.tenantId;
  if (!tenantId || !userId) return null;
  return { tenantId, userId };
}

function bad(res: Response, status: number, error: string, details?: unknown) {
  return res.status(status).json({ error, details });
}

async function getMembership(projectId: string, userId: string) {
  const [project] = await db
    .select({ id: projects.id, ownerUserId: projects.ownerUserId, tenantId: projects.tenantId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) return null;
  if (project.ownerUserId === userId) {
    return { project, role: "owner" as const };
  }
  const [mem] = await db
    .select({ role: projectMembers.role })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
    .limit(1);
  if (!mem) return null;
  return { project, role: mem.role as (typeof PROJECT_MEMBER_ROLES)[number] };
}

function canWrite(role: string): boolean {
  return (PROJECT_MEMBER_WRITE_ROLES as readonly string[]).includes(role);
}

async function assertReadAccess(ctx: TenantCtx, projectId: string) {
  const mem = await getMembership(projectId, ctx.userId);
  if (!mem) return null;
  if (mem.project.tenantId !== ctx.tenantId) return null;
  return mem;
}

// =====================================================================
// MEMBERS
// =====================================================================
const inviteMemberSchema = z
  .object({
    userId: z.string().min(1).optional(),
    email: z.string().email().optional(),
    role: z.enum(PROJECT_MEMBER_ROLES).default("contributor"),
  })
  .refine((d) => !!(d.userId || d.email), { message: "userId_or_email_required" });

const patchMemberSchema = z.object({
  role: z.enum(PROJECT_MEMBER_ROLES),
});

// =====================================================================
// BUCKETS
// =====================================================================
const createBucketSchema = z.object({
  name: z.string().min(1).max(120),
  color: z.string().max(32).optional().nullable(),
  isDoneBucket: z.boolean().optional(),
});

const patchBucketSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  color: z.string().max(32).optional().nullable(),
  position: z.number().int().optional(),
  isDoneBucket: z.boolean().optional(),
});

const reorderBucketsSchema = z.object({
  order: z.array(z.string().min(1)).min(1),
});

// =====================================================================
// COMMENTS
// =====================================================================
const commentSchema = z.object({
  body: z.string().min(1).max(8000),
  mentions: z.array(z.string()).optional(),
});

// =====================================================================
// ATTACHMENTS
// =====================================================================
const attachmentSchema = z.object({
  name: z.string().min(1).max(500),
  url: z.string().min(1).max(2000),
  mimeType: z.string().max(200).optional().nullable(),
  sizeBytes: z.number().int().optional().nullable(),
});

// Task #2970 — Body for å signere en PUT-URL til prosjekt-vedlegg.
const attachmentUploadUrlSchema = z.object({
  name: z.string().min(1).max(500),
  size: z.number().int().nonnegative().optional().nullable(),
  contentType: z.string().max(200).optional().nullable(),
});

// =====================================================================
// CHECKLIST
// =====================================================================
const checklistItemSchema = z.object({
  title: z.string().min(1).max(500),
  position: z.number().int().optional(),
});

const patchChecklistItemSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  done: z.boolean().optional(),
  position: z.number().int().optional(),
});

// =====================================================================
// DEPENDENCIES
// =====================================================================
const dependencySchema = z.object({
  fromTaskId: z.string().min(1),
  type: z.enum(TASK_DEPENDENCY_TYPES).optional(),
});

// =====================================================================
// CRITICAL PATH — enkel forward-pass per prosjekt.
// =====================================================================
type CriticalPathOut = {
  earliestStart: Record<string, number>;
  totalLengthMinutes: number;
  criticalTaskIds: string[];
};

// Re-eksporterer den delte beregneren slik at vi har én sann kilde.
import { computeCriticalPathLocal } from "./admin-projects-critical";
export const computeCriticalPath = computeCriticalPathLocal;

function _unusedComputeCriticalPath(
  tasksRows: { id: string; estimatedMinutes: number | null; isMilestone: boolean }[],
  deps: { fromTaskId: string; toTaskId: string }[],
): CriticalPathOut {
  // edges: blocked_by → fromTaskId blokkerer toTaskId, dvs. toTask må
  // vente på fromTask. earliestStart[to] = max(earliestStart[from] +
  // duration(from)).
  const dur = new Map<string, number>();
  for (const t of tasksRows) {
    dur.set(t.id, t.isMilestone ? 0 : Math.max(0, t.estimatedMinutes ?? 0));
  }
  const incoming = new Map<string, string[]>();
  for (const t of tasksRows) incoming.set(t.id, []);
  for (const d of deps) {
    if (!incoming.has(d.toTaskId)) incoming.set(d.toTaskId, []);
    incoming.get(d.toTaskId)!.push(d.fromTaskId);
  }
  const earliest: Record<string, number> = {};
  const visiting = new Set<string>();
  function visit(id: string): number {
    if (id in earliest) return earliest[id];
    if (visiting.has(id)) return 0; // sykel — gi opp, returner 0
    visiting.add(id);
    const preds = incoming.get(id) ?? [];
    let best = 0;
    for (const p of preds) {
      const v = visit(p) + (dur.get(p) ?? 0);
      if (v > best) best = v;
    }
    visiting.delete(id);
    earliest[id] = best;
    return best;
  }
  for (const t of tasksRows) visit(t.id);
  let total = 0;
  for (const t of tasksRows) {
    const end = (earliest[t.id] ?? 0) + (dur.get(t.id) ?? 0);
    if (end > total) total = end;
  }
  const critical: string[] = [];
  for (const t of tasksRows) {
    const end = (earliest[t.id] ?? 0) + (dur.get(t.id) ?? 0);
    if (end === total && total > 0) critical.push(t.id);
  }
  return { earliestStart: earliest, totalLengthMinutes: total, criticalTaskIds: critical };
}

// =====================================================================
// RECURRING — neste forekomst.
// =====================================================================
export function computeNextOccurrence(
  rule: z.infer<typeof recurringRuleSchema>,
  fromIso: string | null,
): Date | null {
  const base = fromIso ? new Date(fromIso) : new Date();
  const interval = Math.max(1, rule.interval ?? 1);
  let next = new Date(base);
  if (rule.freq === "daily") {
    next.setDate(next.getDate() + interval);
  } else if (rule.freq === "weekly") {
    if (rule.byWeekday && rule.byWeekday.length > 0) {
      // Finn neste dag i base + 1..14 som matcher en byWeekday-verdi.
      const days = new Set(rule.byWeekday);
      next = new Date(base);
      for (let i = 1; i <= 14; i++) {
        const c = new Date(base);
        c.setDate(base.getDate() + i);
        const dow = (c.getDay() + 6) % 7; // mandag=0
        if (days.has(dow)) {
          next = c;
          break;
        }
      }
    } else {
      next.setDate(next.getDate() + 7 * interval);
    }
  } else if (rule.freq === "monthly") {
    next.setMonth(next.getMonth() + interval);
  }
  if (rule.until && next > new Date(rule.until)) return null;
  return next;
}

export function registerAdminProjectsCollabRoutes(app: Express): void {
  // ============================== MEMBERS ============================
  app.get("/api/admin/projects/:id/members", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem) return bad(res, 404, "not_found");
      const rows = await db
        .select({
          id: projectMembers.id,
          userId: projectMembers.userId,
          role: projectMembers.role,
          addedAt: projectMembers.addedAt,
          addedByUserId: projectMembers.addedByUserId,
          displayName: users.displayName,
          email: users.email,
        })
        .from(projectMembers)
        .leftJoin(users, eq(users.id, projectMembers.userId))
        .where(eq(projectMembers.projectId, req.params.id));
      return res.json({ members: rows });
    } catch (err) {
      logger.error("projects/members/list", "" + (err as Error).message);
      return bad(res, 500, "list_failed");
    }
  });

  app.post("/api/admin/projects/:id/members", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = inviteMemberSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem || mem.role !== "owner") return bad(res, 403, "only_owner_can_invite");
      let targetId: string | null = parsed.data.userId ?? null;
      if (!targetId && parsed.data.email) {
        const [u] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, parsed.data.email))
          .limit(1);
        if (!u) return bad(res, 404, "user_not_found");
        targetId = u.id;
      }
      if (!targetId) return bad(res, 400, "missing_user");
      const [target] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, targetId))
        .limit(1);
      if (!target) return bad(res, 404, "user_not_found");
      const [created] = await db
        .insert(projectMembers)
        .values({
          projectId: req.params.id,
          userId: targetId,
          role: parsed.data.role,
          addedByUserId: ctx.userId,
        })
        .onConflictDoUpdate({
          target: [projectMembers.projectId, projectMembers.userId],
          set: { role: parsed.data.role },
        })
        .returning();
      await logAudit(req, "project.member.added", "project", req.params.id, {
        userId: targetId,
        role: parsed.data.role,
      });
      return res.status(201).json({ member: created });
    } catch (err) {
      logger.error("projects/members/add", "" + (err as Error).message);
      return bad(res, 500, "add_failed");
    }
  });

  app.patch("/api/admin/projects/:id/members/:memberId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = patchMemberSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem || mem.role !== "owner") return bad(res, 403, "only_owner");
      const [updated] = await db
        .update(projectMembers)
        .set({ role: parsed.data.role })
        .where(and(eq(projectMembers.id, req.params.memberId), eq(projectMembers.projectId, req.params.id)))
        .returning();
      if (!updated) return bad(res, 404, "not_found");
      await logAudit(req, "project.member.role_changed", "project", req.params.id, {
        memberId: req.params.memberId,
        role: parsed.data.role,
      });
      return res.json({ member: updated });
    } catch (err) {
      logger.error("projects/members/patch", "" + (err as Error).message);
      return bad(res, 500, "patch_failed");
    }
  });

  app.delete("/api/admin/projects/:id/members/:memberId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem || mem.role !== "owner") return bad(res, 403, "only_owner");
      await db
        .delete(projectMembers)
        .where(and(eq(projectMembers.id, req.params.memberId), eq(projectMembers.projectId, req.params.id)));
      await logAudit(req, "project.member.removed", "project", req.params.id, {
        memberId: req.params.memberId,
      });
      return res.json({ ok: true });
    } catch (err) {
      logger.error("projects/members/delete", "" + (err as Error).message);
      return bad(res, 500, "delete_failed");
    }
  });

  // ============================== BUCKETS ============================
  app.get("/api/admin/projects/:id/buckets", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem) return bad(res, 404, "not_found");
      const rows = await db
        .select()
        .from(projectBuckets)
        .where(eq(projectBuckets.projectId, req.params.id))
        .orderBy(projectBuckets.position);
      return res.json({ buckets: rows });
    } catch (err) {
      logger.error("projects/buckets/list", "" + (err as Error).message);
      return bad(res, 500, "list_failed");
    }
  });

  app.post("/api/admin/projects/:id/buckets", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = createBucketSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem || !canWrite(mem.role)) return bad(res, 403, "read_only");
      const [{ max }] = await db
        .select({ max: sql<number>`COALESCE(MAX(${projectBuckets.position}), -1)` })
        .from(projectBuckets)
        .where(eq(projectBuckets.projectId, req.params.id));
      const [created] = await db
        .insert(projectBuckets)
        .values({
          projectId: req.params.id,
          name: parsed.data.name,
          color: parsed.data.color ?? null,
          isDoneBucket: parsed.data.isDoneBucket ?? false,
          position: Number(max ?? -1) + 1,
        })
        .returning();
      return res.status(201).json({ bucket: created });
    } catch (err) {
      logger.error("projects/buckets/create", "" + (err as Error).message);
      return bad(res, 500, "create_failed");
    }
  });

  app.patch("/api/admin/projects/:id/buckets/:bucketId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = patchBucketSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem || !canWrite(mem.role)) return bad(res, 403, "read_only");
      const [updated] = await db
        .update(projectBuckets)
        .set(parsed.data)
        .where(and(eq(projectBuckets.id, req.params.bucketId), eq(projectBuckets.projectId, req.params.id)))
        .returning();
      if (!updated) return bad(res, 404, "not_found");
      return res.json({ bucket: updated });
    } catch (err) {
      logger.error("projects/buckets/patch", "" + (err as Error).message);
      return bad(res, 500, "patch_failed");
    }
  });

  app.delete("/api/admin/projects/:id/buckets/:bucketId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem || !canWrite(mem.role)) return bad(res, 403, "read_only");
      await db
        .delete(projectBuckets)
        .where(and(eq(projectBuckets.id, req.params.bucketId), eq(projectBuckets.projectId, req.params.id)));
      return res.json({ ok: true });
    } catch (err) {
      logger.error("projects/buckets/delete", "" + (err as Error).message);
      return bad(res, 500, "delete_failed");
    }
  });

  app.post("/api/admin/projects/:id/buckets/reorder", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = reorderBucketsSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem || !canWrite(mem.role)) return bad(res, 403, "read_only");
      await db.transaction(async (tx) => {
        for (let i = 0; i < parsed.data.order.length; i++) {
          await tx
            .update(projectBuckets)
            .set({ position: i })
            .where(and(eq(projectBuckets.id, parsed.data.order[i]), eq(projectBuckets.projectId, req.params.id)));
        }
      });
      return res.json({ ok: true });
    } catch (err) {
      logger.error("projects/buckets/reorder", "" + (err as Error).message);
      return bad(res, 500, "reorder_failed");
    }
  });

  // ============================== COMMENTS ===========================
  async function getTaskAndProject(taskId: string, ctx: TenantCtx) {
    const [t] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.tenantId, ctx.tenantId)))
      .limit(1);
    if (!t) return null;
    if (t.projectId) {
      const mem = await assertReadAccess(ctx, t.projectId);
      if (!mem) return null;
      return { task: t, role: mem.role };
    }
    if (t.ownerUserId !== ctx.userId && t.assigneeUserId !== ctx.userId) return null;
    return { task: t, role: "owner" as const };
  }

  app.get("/api/admin/tasks/:taskId/comments", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      const rows = await db
        .select({
          id: taskComments.id,
          taskId: taskComments.taskId,
          authorUserId: taskComments.authorUserId,
          body: taskComments.body,
          mentions: taskComments.mentions,
          createdAt: taskComments.createdAt,
          editedAt: taskComments.editedAt,
          authorName: users.displayName,
        })
        .from(taskComments)
        .leftJoin(users, eq(users.id, taskComments.authorUserId))
        .where(eq(taskComments.taskId, req.params.taskId))
        .orderBy(taskComments.createdAt);
      return res.json({ comments: rows });
    } catch (err) {
      logger.error("tasks/comments/list", "" + (err as Error).message);
      return bad(res, 500, "list_failed");
    }
  });

  app.post("/api/admin/tasks/:taskId/comments", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      if (access.task.projectId && !canWrite(access.role)) return bad(res, 403, "read_only");
      // Parse @mentions fra body — username eller @userId
      const mentionMatches = Array.from(parsed.data.body.matchAll(/@([a-zA-Z0-9._-]+)/g))
        .map((m) => m[1]);
      const explicit = parsed.data.mentions ?? [];
      const mentions = Array.from(new Set([...explicit, ...mentionMatches]));
      const [created] = await db
        .insert(taskComments)
        .values({
          taskId: req.params.taskId,
          authorUserId: ctx.userId,
          body: parsed.data.body,
          mentions,
        })
        .returning();
      // Notification per mention som faktisk er en bruker-id eller match
      // mot username/email i `users`. Best-effort — feiler ikke kallet.
      if (mentions.length) {
        try {
          const candidates = await db
            .select({ id: users.id, username: users.username, email: users.email })
            .from(users)
            .where(
              or(
                inArray(users.id, mentions),
                inArray(users.username, mentions),
                inArray(users.email, mentions),
              ),
            );
          for (const u of candidates) {
            if (u.id === ctx.userId) continue;
            await createAdminNotification(
              "task_mention",
              "Du ble nevnt i en oppgave",
              parsed.data.body.slice(0, 200),
              access.task.projectId
                ? `/admin/prosjekter/detalj?p=${access.task.projectId}&task=${req.params.taskId}`
                : `/admin/prosjekter/mine?task=${req.params.taskId}`,
            );
          }
        } catch (notifErr) {
          logger.warn("tasks/comments/notify", "" + (notifErr as Error).message);
        }
      }
      await logAudit(req, "task.comment.added", "task", req.params.taskId, {
        commentId: created.id,
        mentions,
      });
      return res.status(201).json({ comment: created });
    } catch (err) {
      logger.error("tasks/comments/create", "" + (err as Error).message);
      return bad(res, 500, "create_failed");
    }
  });

  app.patch("/api/admin/tasks/:taskId/comments/:commentId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const [existing] = await db
        .select()
        .from(taskComments)
        .where(eq(taskComments.id, req.params.commentId))
        .limit(1);
      if (!existing || existing.taskId !== req.params.taskId) return bad(res, 404, "not_found");
      if (existing.authorUserId !== ctx.userId) return bad(res, 403, "not_author");
      const [updated] = await db
        .update(taskComments)
        .set({ body: parsed.data.body, editedAt: new Date() })
        .where(eq(taskComments.id, req.params.commentId))
        .returning();
      return res.json({ comment: updated });
    } catch (err) {
      logger.error("tasks/comments/patch", "" + (err as Error).message);
      return bad(res, 500, "patch_failed");
    }
  });

  app.delete("/api/admin/tasks/:taskId/comments/:commentId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const [existing] = await db
        .select()
        .from(taskComments)
        .where(eq(taskComments.id, req.params.commentId))
        .limit(1);
      if (!existing || existing.taskId !== req.params.taskId) return bad(res, 404, "not_found");
      if (existing.authorUserId !== ctx.userId) return bad(res, 403, "not_author");
      await db.delete(taskComments).where(eq(taskComments.id, req.params.commentId));
      return res.json({ ok: true });
    } catch (err) {
      logger.error("tasks/comments/delete", "" + (err as Error).message);
      return bad(res, 500, "delete_failed");
    }
  });

  // ============================== ATTACHMENTS ========================
  // Task #2970 — Signer en PUT-URL slik at klienten kan laste opp en fil
  // direkte til object-storage før den registreres som vedlegg. Stien er
  // `uploads/projects/<projectId>/<taskId>/<filnavn>` og tagges med
  // `x-goog-meta-source: projects` slik at orphan-cleanup-jobben kan
  // rapportere kilde-fordelingen.
  app.post("/api/admin/tasks/:taskId/attachments/upload-url", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = attachmentUploadUrlSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      if (access.task.projectId && !canWrite(access.role)) return bad(res, 403, "read_only");
      const { ObjectStorageService, UPLOAD_SOURCE_HEADER } = await import(
        "../replit_integrations/object_storage/objectStorage"
      );
      const svc = new ObjectStorageService();
      const projectId = access.task.projectId ?? access.task.id;
      const signed = await svc.getTaskAttachmentUploadURL(
        projectId,
        access.task.id,
        parsed.data.name,
      );
      return res.json({
        uploadURL: signed.uploadURL,
        objectPath: signed.objectPath,
        safeName: signed.safeName,
        requiredHeaders: { [UPLOAD_SOURCE_HEADER]: "projects" },
      });
    } catch (err) {
      logger.error("tasks/attachments/upload-url", "" + (err as Error).message);
      return bad(res, 500, "sign_failed");
    }
  });

  app.get("/api/admin/tasks/:taskId/attachments", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      const rows = await db
        .select()
        .from(taskAttachments)
        .where(eq(taskAttachments.taskId, req.params.taskId))
        .orderBy(desc(taskAttachments.createdAt));
      return res.json({ attachments: rows });
    } catch (err) {
      logger.error("tasks/attachments/list", "" + (err as Error).message);
      return bad(res, 500, "list_failed");
    }
  });

  app.post("/api/admin/tasks/:taskId/attachments", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = attachmentSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      if (access.task.projectId && !canWrite(access.role)) return bad(res, 403, "read_only");
      // URL skal ligge under uploads/-prefiks så Studio's orphan-cleanup
      // (#2605/#2609) plukker den opp ved sletting (konvensjon i taskens
      // "Architectural constraints").
      if (!/\/uploads\//.test(parsed.data.url) && !parsed.data.url.startsWith("https://")) {
        return bad(res, 400, "url_must_be_uploads_or_https");
      }
      const [created] = await db
        .insert(taskAttachments)
        .values({
          taskId: req.params.taskId,
          uploadedByUserId: ctx.userId,
          name: parsed.data.name,
          url: parsed.data.url,
          mimeType: parsed.data.mimeType ?? null,
          sizeBytes: parsed.data.sizeBytes ?? null,
        })
        .returning();
      await logAudit(req, "task.attachment.added", "task", req.params.taskId, {
        attachmentId: created.id,
        name: parsed.data.name,
      });
      return res.status(201).json({ attachment: created });
    } catch (err) {
      logger.error("tasks/attachments/create", "" + (err as Error).message);
      return bad(res, 500, "create_failed");
    }
  });

  app.delete("/api/admin/tasks/:taskId/attachments/:attachmentId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      if (access.task.projectId && !canWrite(access.role)) return bad(res, 403, "read_only");
      await db
        .delete(taskAttachments)
        .where(and(eq(taskAttachments.id, req.params.attachmentId), eq(taskAttachments.taskId, req.params.taskId)));
      return res.json({ ok: true });
    } catch (err) {
      logger.error("tasks/attachments/delete", "" + (err as Error).message);
      return bad(res, 500, "delete_failed");
    }
  });

  // ============================== CHECKLIST ==========================
  app.get("/api/admin/tasks/:taskId/checklist", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      const rows = await db
        .select()
        .from(taskChecklistItems)
        .where(eq(taskChecklistItems.taskId, req.params.taskId))
        .orderBy(taskChecklistItems.position);
      return res.json({ items: rows });
    } catch (err) {
      logger.error("tasks/checklist/list", "" + (err as Error).message);
      return bad(res, 500, "list_failed");
    }
  });

  app.post("/api/admin/tasks/:taskId/checklist", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = checklistItemSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      if (access.task.projectId && !canWrite(access.role)) return bad(res, 403, "read_only");
      const [{ max }] = await db
        .select({ max: sql<number>`COALESCE(MAX(${taskChecklistItems.position}), -1)` })
        .from(taskChecklistItems)
        .where(eq(taskChecklistItems.taskId, req.params.taskId));
      const [created] = await db
        .insert(taskChecklistItems)
        .values({
          taskId: req.params.taskId,
          title: parsed.data.title,
          position: parsed.data.position ?? Number(max ?? -1) + 1,
        })
        .returning();
      return res.status(201).json({ item: created });
    } catch (err) {
      logger.error("tasks/checklist/create", "" + (err as Error).message);
      return bad(res, 500, "create_failed");
    }
  });

  app.patch("/api/admin/tasks/:taskId/checklist/:itemId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = patchChecklistItemSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      if (access.task.projectId && !canWrite(access.role)) return bad(res, 403, "read_only");
      const updates: Record<string, unknown> = { ...parsed.data };
      if (parsed.data.done === true) updates.completedAt = new Date();
      if (parsed.data.done === false) updates.completedAt = null;
      const [updated] = await db
        .update(taskChecklistItems)
        .set(updates)
        .where(and(eq(taskChecklistItems.id, req.params.itemId), eq(taskChecklistItems.taskId, req.params.taskId)))
        .returning();
      if (!updated) return bad(res, 404, "not_found");
      return res.json({ item: updated });
    } catch (err) {
      logger.error("tasks/checklist/patch", "" + (err as Error).message);
      return bad(res, 500, "patch_failed");
    }
  });

  app.delete("/api/admin/tasks/:taskId/checklist/:itemId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      if (access.task.projectId && !canWrite(access.role)) return bad(res, 403, "read_only");
      await db
        .delete(taskChecklistItems)
        .where(and(eq(taskChecklistItems.id, req.params.itemId), eq(taskChecklistItems.taskId, req.params.taskId)));
      return res.json({ ok: true });
    } catch (err) {
      logger.error("tasks/checklist/delete", "" + (err as Error).message);
      return bad(res, 500, "delete_failed");
    }
  });

  // ============================== DEPENDENCIES =======================
  app.get("/api/admin/tasks/:taskId/dependencies", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      const rows = await db
        .select()
        .from(taskDependencies)
        .where(or(eq(taskDependencies.toTaskId, req.params.taskId), eq(taskDependencies.fromTaskId, req.params.taskId)));
      return res.json({ dependencies: rows });
    } catch (err) {
      logger.error("tasks/deps/list", "" + (err as Error).message);
      return bad(res, 500, "list_failed");
    }
  });

  app.post("/api/admin/tasks/:taskId/dependencies", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = dependencySchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      if (access.task.projectId && !canWrite(access.role)) return bad(res, 403, "read_only");
      if (parsed.data.fromTaskId === req.params.taskId) return bad(res, 400, "self_dependency");
      const fromAccess = await getTaskAndProject(parsed.data.fromTaskId, ctx);
      if (!fromAccess) return bad(res, 404, "from_task_not_found");
      const [created] = await db
        .insert(taskDependencies)
        .values({
          fromTaskId: parsed.data.fromTaskId,
          toTaskId: req.params.taskId,
          type: parsed.data.type ?? "blocks",
          createdByUserId: ctx.userId,
        })
        .onConflictDoNothing()
        .returning();
      await logAudit(req, "task.dependency.added", "task", req.params.taskId, {
        fromTaskId: parsed.data.fromTaskId,
        type: parsed.data.type ?? "blocks",
      });
      return res.status(201).json({ dependency: created });
    } catch (err) {
      logger.error("tasks/deps/create", "" + (err as Error).message);
      return bad(res, 500, "create_failed");
    }
  });

  app.delete("/api/admin/tasks/:taskId/dependencies/:depId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      if (access.task.projectId && !canWrite(access.role)) return bad(res, 403, "read_only");
      await db.delete(taskDependencies).where(eq(taskDependencies.id, req.params.depId));
      return res.json({ ok: true });
    } catch (err) {
      logger.error("tasks/deps/delete", "" + (err as Error).message);
      return bad(res, 500, "delete_failed");
    }
  });

  // ============================== RECURRING ==========================
  app.patch("/api/admin/tasks/:taskId/recurring", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const body = req.body?.rule === null
      ? { rule: null }
      : { rule: recurringRuleSchema.parse(req.body?.rule ?? {}) };
    try {
      const access = await getTaskAndProject(req.params.taskId, ctx);
      if (!access) return bad(res, 404, "not_found");
      if (access.task.projectId && !canWrite(access.role)) return bad(res, 403, "read_only");
      const [updated] = await db
        .update(tasks)
        .set({ recurringRule: body.rule as object | null })
        .where(eq(tasks.id, req.params.taskId))
        .returning();
      return res.json({ task: updated });
    } catch (err) {
      logger.error("tasks/recurring/patch", "" + (err as Error).message);
      return bad(res, 500, "patch_failed");
    }
  });

  // ============================== TIMELINE ==========================
  // Critical-path + dependency-graf for et helt prosjekt.
  app.get("/api/admin/projects/:id/timeline", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem) return bad(res, 404, "not_found");
      const taskRows = await db
        .select({
          id: tasks.id,
          title: tasks.title,
          status: tasks.status,
          isMilestone: tasks.isMilestone,
          estimatedMinutes: tasks.estimatedMinutes,
          startAt: tasks.startAt,
          dueAt: tasks.dueAt,
        })
        .from(tasks)
        .where(and(eq(tasks.projectId, req.params.id), eq(tasks.tenantId, ctx.tenantId)));
      const ids = taskRows.map((t) => t.id);
      const depRows = ids.length
        ? await db
            .select()
            .from(taskDependencies)
            .where(and(inArray(taskDependencies.fromTaskId, ids), inArray(taskDependencies.toTaskId, ids)))
        : [];
      const cp = computeCriticalPath(taskRows, depRows);
      return res.json({ tasks: taskRows, dependencies: depRows, criticalPath: cp });
    } catch (err) {
      logger.error("projects/timeline", "" + (err as Error).message);
      return bad(res, 500, "timeline_failed");
    }
  });

  // ============================== ACTIVITY ==========================
  app.get("/api/admin/projects/:id/activity", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem) return bad(res, 404, "not_found");
      const taskIds = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(eq(tasks.projectId, req.params.id));
      const ids = taskIds.map((t) => t.id);
      // Project-events + task-events for prosjektets oppgaver.
      const rows = await db
        .select()
        .from(auditLogs)
        .where(
          or(
            and(eq(auditLogs.entityType, "project"), eq(auditLogs.entityId, req.params.id)),
            ids.length
              ? and(eq(auditLogs.entityType, "task"), inArray(auditLogs.entityId, ids))
              : sql`FALSE`,
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(200);
      return res.json({ activity: rows });
    } catch (err) {
      logger.error("projects/activity", "" + (err as Error).message);
      return bad(res, 500, "activity_failed");
    }
  });

  // ============================== SEARCH (Cmd+K) =====================
  app.get("/api/admin/projects-search", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const q = String(req.query.q ?? "").trim();
    if (q.length < 1) return res.json({ projects: [], tasks: [] });
    try {
      const memberRows = await db
        .select({ projectId: projectMembers.projectId })
        .from(projectMembers)
        .where(eq(projectMembers.userId, ctx.userId));
      const memberIds = memberRows.map((r) => r.projectId);
      const projWhere = memberIds.length
        ? and(
            eq(projects.tenantId, ctx.tenantId),
            ilike(projects.name, `%${q}%`),
            or(eq(projects.ownerUserId, ctx.userId), inArray(projects.id, memberIds)),
          )
        : and(
            eq(projects.tenantId, ctx.tenantId),
            ilike(projects.name, `%${q}%`),
            eq(projects.ownerUserId, ctx.userId),
          );
      const projRows = await db
        .select({ id: projects.id, name: projects.name, status: projects.status })
        .from(projects)
        .where(projWhere)
        .limit(10);
      const projIds = projRows.map((p) => p.id);
      const taskWhere = and(
        eq(tasks.tenantId, ctx.tenantId),
        ilike(tasks.title, `%${q}%`),
        or(
          eq(tasks.ownerUserId, ctx.userId),
          eq(tasks.assigneeUserId, ctx.userId),
          projIds.length ? inArray(tasks.projectId, projIds) : sql`FALSE`,
        ),
      );
      const taskRows = await db
        .select({
          id: tasks.id,
          title: tasks.title,
          status: tasks.status,
          projectId: tasks.projectId,
        })
        .from(tasks)
        .where(taskWhere)
        .limit(15);
      return res.json({ projects: projRows, tasks: taskRows });
    } catch (err) {
      logger.error("projects/search", "" + (err as Error).message);
      return bad(res, 500, "search_failed");
    }
  });

  // ============================== SAVED VIEWS ========================
  // Task #2972 — per-bruker lagrede filter-kombinasjoner per prosjekt.
  // Task #2989 — scope='project' = teamvisning (alle ser den; bare
  //              owner kan endre/slette). scope='user' = privat (default).
  const createSavedViewSchema = z.object({
    name: z.string().min(1).max(120),
    viewMode: z.string().max(40).optional().nullable(),
    filters: savedViewFiltersSchema.default({}),
    scope: z.enum(["user", "project"]).default("user"),
  });
  const patchSavedViewSchema = z.object({
    name: z.string().min(1).max(120).optional(),
    viewMode: z.string().max(40).optional().nullable(),
    filters: savedViewFiltersSchema.optional(),
  });

  app.get("/api/admin/projects/:id/saved-views", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem) return bad(res, 404, "not_found");
      // Returner egne visninger + alle teamvisninger for dette prosjektet.
      const rows = await db
        .select()
        .from(projectSavedViews)
        .where(
          and(
            eq(projectSavedViews.projectId, req.params.id),
            eq(projectSavedViews.tenantId, ctx.tenantId),
            or(
              eq(projectSavedViews.userId, ctx.userId),
              eq(projectSavedViews.scope, "project"),
            ),
          ),
        )
        .orderBy(projectSavedViews.scope, projectSavedViews.createdAt);
      return res.json({ views: rows });
    } catch (err) {
      logger.error("projects/saved-views/list", "" + (err as Error).message);
      return bad(res, 500, "list_failed");
    }
  });

  app.post("/api/admin/projects/:id/saved-views", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = createSavedViewSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem) return bad(res, 404, "not_found");
      // Bare owner kan opprette teamvisninger.
      if (parsed.data.scope === "project" && mem.role !== "owner") {
        return bad(res, 403, "only_owner_can_share");
      }
      const [created] = await db
        .insert(projectSavedViews)
        .values({
          tenantId: ctx.tenantId,
          projectId: req.params.id,
          userId: ctx.userId,
          scope: parsed.data.scope,
          name: parsed.data.name,
          viewMode: parsed.data.viewMode ?? null,
          filters: parsed.data.filters ?? {},
        })
        .onConflictDoUpdate({
          target: [projectSavedViews.projectId, projectSavedViews.userId, projectSavedViews.name],
          set: {
            scope: parsed.data.scope,
            viewMode: parsed.data.viewMode ?? null,
            filters: parsed.data.filters ?? {},
          },
        })
        .returning();
      return res.status(201).json({ view: created });
    } catch (err) {
      logger.error("projects/saved-views/create", "" + (err as Error).message);
      return bad(res, 500, "create_failed");
    }
  });

  app.patch("/api/admin/projects/:id/saved-views/:viewId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = patchSavedViewSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem) return bad(res, 404, "not_found");
      // Sjekk at visningen finnes og at brukeren har lov til å endre den.
      const [existingView] = await db
        .select({ id: projectSavedViews.id, userId: projectSavedViews.userId, scope: projectSavedViews.scope })
        .from(projectSavedViews)
        .where(
          and(
            eq(projectSavedViews.id, req.params.viewId),
            eq(projectSavedViews.projectId, req.params.id),
            eq(projectSavedViews.tenantId, ctx.tenantId),
          ),
        )
        .limit(1);
      if (!existingView) return bad(res, 404, "not_found");
      const isOwn = existingView.userId === ctx.userId;
      const isTeamViewAndOwner = existingView.scope === "project" && mem.role === "owner";
      if (!isOwn && !isTeamViewAndOwner) return bad(res, 403, "forbidden");
      const patch: Record<string, unknown> = {};
      if (parsed.data.name !== undefined) patch.name = parsed.data.name;
      if (parsed.data.viewMode !== undefined) patch.viewMode = parsed.data.viewMode;
      if (parsed.data.filters !== undefined) patch.filters = parsed.data.filters;
      const [updated] = await db
        .update(projectSavedViews)
        .set(patch)
        .where(eq(projectSavedViews.id, req.params.viewId))
        .returning();
      if (!updated) return bad(res, 404, "not_found");
      return res.json({ view: updated });
    } catch (err) {
      logger.error("projects/saved-views/patch", "" + (err as Error).message);
      return bad(res, 500, "patch_failed");
    }
  });

  app.delete("/api/admin/projects/:id/saved-views/:viewId", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const mem = await assertReadAccess(ctx, req.params.id);
      if (!mem) return bad(res, 404, "not_found");
      // Sjekk at visningen finnes og at brukeren har lov til å slette den.
      const [existingView] = await db
        .select({ id: projectSavedViews.id, userId: projectSavedViews.userId, scope: projectSavedViews.scope })
        .from(projectSavedViews)
        .where(
          and(
            eq(projectSavedViews.id, req.params.viewId),
            eq(projectSavedViews.projectId, req.params.id),
            eq(projectSavedViews.tenantId, ctx.tenantId),
          ),
        )
        .limit(1);
      if (!existingView) return bad(res, 404, "not_found");
      const isOwn = existingView.userId === ctx.userId;
      const isTeamViewAndOwner = existingView.scope === "project" && mem.role === "owner";
      if (!isOwn && !isTeamViewAndOwner) return bad(res, 403, "forbidden");
      await db
        .delete(projectSavedViews)
        .where(eq(projectSavedViews.id, req.params.viewId));
      return res.json({ ok: true });
    } catch (err) {
      logger.error("projects/saved-views/delete", "" + (err as Error).message);
      return bad(res, 500, "delete_failed");
    }
  });
}
