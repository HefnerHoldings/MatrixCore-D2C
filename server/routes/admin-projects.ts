// Task #2965 — Base-API for Prosjekter & Oppgaver.
//
// Endepunkter:
//   GET    /api/admin/projects                       — liste (egne + medlem)
//   POST   /api/admin/projects                       — opprett
//   GET    /api/admin/projects/:id                   — detalj
//   PATCH  /api/admin/projects/:id                   — oppdater
//   DELETE /api/admin/projects/:id                   — kun owner i denne fasen
//
//   GET    /api/admin/tasks?view=mine|project&projectId=…  — liste
//   POST   /api/admin/tasks                          — opprett
//   GET    /api/admin/tasks/:id                      — detalj
//   PATCH  /api/admin/tasks/:id                      — endre tittel/status/prio/due
//   DELETE /api/admin/tasks/:id                      — slett
//
// Alt scopes via `req.tenantContext` og kjøres i `withTenantScope`-tx for
// RLS-håndhevelse. Brukeren ser kun egne personlige oppgaver og oppgaver
// i prosjekter de er medlem av.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, eq, or, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { withTenantScope } from "../db-scope";
import { logAudit } from "../audit";
import {
  projects,
  projectMembers,
  tasks,
  PROJECT_STATUSES,
  PROJECT_MEMBER_ROLES,
  TASK_STATUSES,
  TASK_KINDS,
  TASK_SOURCE_KINDS,
} from "@shared/schema";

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

async function userIsProjectMember(projectId: string, userId: string): Promise<boolean> {
  // Owner ELLER medlem. Tenant-sjekken er allerede gjort av kall-stedet
  // (vi har lest prosjektet med tenantId-filter). Brukes for å validere
  // assignee — assignee må ha tilgang for at vi ikke skal lekke
  // task-metadata ut av membership-grafen.
  const owner = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.ownerUserId, userId)))
    .limit(1);
  if (owner.length) return true;
  const mem = await db
    .select({ id: projectMembers.id })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
    .limit(1);
  return mem.length > 0;
}

async function userCanReadProject(ctx: TenantCtx, projectId: string): Promise<boolean> {
  const rows = await db
    .select({ id: projects.id, ownerUserId: projects.ownerUserId })
    .from(projects)
    .leftJoin(
      projectMembers,
      and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, ctx.userId)),
    )
    .where(
      and(
        eq(projects.id, projectId),
        eq(projects.tenantId, ctx.tenantId),
        or(eq(projects.ownerUserId, ctx.userId), eq(projectMembers.userId, ctx.userId)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

const createProjectSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(4000).optional().nullable(),
  organizationId: z.string().optional().nullable(),
  brandId: z.string().optional().nullable(),
  frontId: z.string().optional().nullable(),
  color: z.string().max(32).optional().nullable(),
  icon: z.string().max(64).optional().nullable(),
  slug: z.string().max(120).optional().nullable(),
});

const patchProjectSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(4000).optional().nullable(),
  status: z.enum(PROJECT_STATUSES).optional(),
  color: z.string().max(32).optional().nullable(),
  icon: z.string().max(64).optional().nullable(),
});

const createTaskSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(8000).optional().nullable(),
  projectId: z.string().optional().nullable(),
  bucketId: z.string().optional().nullable(),
  kind: z.enum(TASK_KINDS).optional(),
  sourceKind: z.enum(TASK_SOURCE_KINDS).optional(),
  priorityUrgent: z.boolean().optional(),
  priorityImportant: z.boolean().optional(),
  assigneeUserId: z.string().optional().nullable(),
  dueAt: z.string().datetime().optional().nullable(),
  startAt: z.string().datetime().optional().nullable(),
  labels: z.array(z.string()).optional(),
});

const patchTaskSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  description: z.string().max(8000).optional().nullable(),
  status: z.enum(TASK_STATUSES).optional(),
  priorityUrgent: z.boolean().optional(),
  priorityImportant: z.boolean().optional(),
  assigneeUserId: z.string().optional().nullable(),
  dueAt: z.string().datetime().optional().nullable(),
  startAt: z.string().datetime().optional().nullable(),
  bucketId: z.string().optional().nullable(),
  sortOrder: z.number().int().optional(),
  labels: z.array(z.string()).optional(),
});

export function registerAdminProjectsRoutes(app: Express): void {
  // -------------------------- Projects --------------------------------
  app.get("/api/admin/projects", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const result = await withTenantScope(ctx.tenantId, async (tx) => {
        const memberRows = await tx
          .select({ projectId: projectMembers.projectId })
          .from(projectMembers)
          .where(eq(projectMembers.userId, ctx.userId));
        const memberIds = memberRows.map((r) => r.projectId);
        const where = memberIds.length
          ? and(
              eq(projects.tenantId, ctx.tenantId),
              or(eq(projects.ownerUserId, ctx.userId), inArray(projects.id, memberIds)),
            )
          : and(eq(projects.tenantId, ctx.tenantId), eq(projects.ownerUserId, ctx.userId));
        return tx.select().from(projects).where(where).orderBy(projects.createdAt);
      });
      return res.json({ projects: result });
    } catch (err) {
      logger.error("admin-projects/list", "" + (err as Error).message);
      return bad(res, 500, "list_failed");
    }
  });

  app.post("/api/admin/projects", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const project = await withTenantScope(ctx.tenantId, async (tx) => {
        const [created] = await tx
          .insert(projects)
          .values({
            tenantId: ctx.tenantId,
            ownerUserId: ctx.userId,
            name: parsed.data.name,
            description: parsed.data.description ?? null,
            organizationId: parsed.data.organizationId ?? null,
            brandId: parsed.data.brandId ?? null,
            frontId: parsed.data.frontId ?? null,
            color: parsed.data.color ?? null,
            icon: parsed.data.icon ?? null,
            slug: parsed.data.slug ?? null,
            status: "active",
          })
          .returning();
        await tx
          .insert(projectMembers)
          .values({
            projectId: created.id,
            userId: ctx.userId,
            role: "owner",
            addedByUserId: ctx.userId,
          })
          .onConflictDoNothing();
        return created;
      });
      return res.status(201).json({ project });
    } catch (err) {
      logger.error("admin-projects/create", "" + (err as Error).message);
      return bad(res, 500, "create_failed");
    }
  });

  app.get("/api/admin/projects/:id", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const allowed = await userCanReadProject(ctx, req.params.id);
      if (!allowed) return bad(res, 404, "not_found");
      const [project] = await db
        .select()
        .from(projects)
        .where(and(eq(projects.id, req.params.id), eq(projects.tenantId, ctx.tenantId)))
        .limit(1);
      if (!project) return bad(res, 404, "not_found");
      const memberRows = await db
        .select()
        .from(projectMembers)
        .where(eq(projectMembers.projectId, project.id));
      // Task #2966 — berik medlems-listen med visningsnavn/e-post.
      const { users } = await import("@shared/schema");
      const userIds = memberRows.map((m) => m.userId);
      const userInfo = userIds.length
        ? await db
            .select({ id: users.id, username: users.username, email: users.email })
            .from(users)
            .where(inArray(users.id, userIds))
        : [];
      const userMap = new Map(userInfo.map((u) => [u.id, u]));
      const members = memberRows.map((m) => ({
        ...m,
        displayName: userMap.get(m.userId)?.username ?? null,
        email: userMap.get(m.userId)?.email ?? null,
      }));
      const projectTasks = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.projectId, project.id), eq(tasks.tenantId, ctx.tenantId)))
        .orderBy(tasks.sortOrder, tasks.createdAt);
      // Task #2966 — buckets, dependencies, timeline & rolle/canManage.
      const { projectBuckets, taskDependencies } = await import("@shared/schema");
      const buckets = await db
        .select()
        .from(projectBuckets)
        .where(eq(projectBuckets.projectId, project.id))
        .orderBy(projectBuckets.position);
      const taskIds = projectTasks.map((t) => t.id);
      const dependencies = taskIds.length
        ? await db
            .select()
            .from(taskDependencies)
            .where(or(inArray(taskDependencies.fromTaskId, taskIds), inArray(taskDependencies.toTaskId, taskIds)))
        : [];
      const { computeCriticalPathLocal } = await import("./admin-projects-critical");
      const timeline = computeCriticalPathLocal(
        projectTasks.map((t) => ({ id: t.id, estimatedMinutes: t.estimatedMinutes ?? null, isMilestone: !!t.isMilestone })),
        dependencies.map((d) => ({ fromTaskId: d.fromTaskId, toTaskId: d.toTaskId })),
      );
      // Bestem rolle for innlogget bruker.
      let myRole: string = "viewer";
      if (project.ownerUserId === ctx.userId) myRole = "owner";
      else {
        const mine = memberRows.find((m) => m.userId === ctx.userId);
        if (mine) myRole = mine.role;
      }
      const canManage = myRole === "owner";
      return res.json({ project, members, tasks: projectTasks, buckets, dependencies, timeline, myRole, canManage });
    } catch (err) {
      logger.error("admin-projects/get", "" + (err as Error).message);
      return bad(res, 500, "get_failed");
    }
  });

  app.patch("/api/admin/projects/:id", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = patchProjectSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const allowed = await userCanReadProject(ctx, req.params.id);
      if (!allowed) return bad(res, 404, "not_found");
      const updates: Record<string, unknown> = { ...parsed.data, updatedAt: new Date() };
      if (parsed.data.status === "archived") updates.archivedAt = new Date();
      const [updated] = await db
        .update(projects)
        .set(updates)
        .where(and(eq(projects.id, req.params.id), eq(projects.tenantId, ctx.tenantId)))
        .returning();
      return res.json({ project: updated });
    } catch (err) {
      logger.error("admin-projects/patch", "" + (err as Error).message);
      return bad(res, 500, "patch_failed");
    }
  });

  app.delete("/api/admin/projects/:id", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const [project] = await db
        .select({ ownerUserId: projects.ownerUserId })
        .from(projects)
        .where(and(eq(projects.id, req.params.id), eq(projects.tenantId, ctx.tenantId)))
        .limit(1);
      if (!project) return bad(res, 404, "not_found");
      if (project.ownerUserId !== ctx.userId) return bad(res, 403, "only_owner_can_delete");
      await db.delete(projects).where(eq(projects.id, req.params.id));
      return res.json({ ok: true });
    } catch (err) {
      logger.error("admin-projects/delete", "" + (err as Error).message);
      return bad(res, 500, "delete_failed");
    }
  });

  // --------------------------- Tasks ----------------------------------
  app.get("/api/admin/tasks", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const view = String(req.query.view ?? "mine");
    const projectIdParam = req.query.projectId ? String(req.query.projectId) : null;
    try {
      const rows = await withTenantScope(ctx.tenantId, async (tx) => {
        if (view === "project" && projectIdParam) {
          const allowed = await userCanReadProject(ctx, projectIdParam);
          if (!allowed) return [];
          return tx
            .select()
            .from(tasks)
            .where(and(eq(tasks.tenantId, ctx.tenantId), eq(tasks.projectId, projectIdParam)))
            .orderBy(tasks.sortOrder, tasks.createdAt);
        }
        // view=mine — kun MINE oppgaver: personlige (owner ELLER assignee
        // uten projectId) + prosjekt-oppgaver der jeg er owner eller
        // assignee OG jeg faktisk er medlem av prosjektet. Vi viser ikke
        // teammates' oppgaver her — bruk view=project for prosjekt-flyt.
        const memberRows = await tx
          .select({ projectId: projectMembers.projectId })
          .from(projectMembers)
          .where(eq(projectMembers.userId, ctx.userId));
        const memberIds = memberRows.map((r) => r.projectId);
        const conds = [
          and(
            isNull(tasks.projectId),
            or(eq(tasks.ownerUserId, ctx.userId), eq(tasks.assigneeUserId, ctx.userId)),
          ),
        ];
        if (memberIds.length) {
          conds.push(
            and(
              inArray(tasks.projectId, memberIds),
              or(eq(tasks.ownerUserId, ctx.userId), eq(tasks.assigneeUserId, ctx.userId)),
            ),
          );
        }
        return tx
          .select()
          .from(tasks)
          .where(and(eq(tasks.tenantId, ctx.tenantId), or(...conds)))
          .orderBy(tasks.sortOrder, tasks.createdAt);
      });
      return res.json({ tasks: rows });
    } catch (err) {
      logger.error("admin-tasks/list", "" + (err as Error).message);
      return bad(res, 500, "list_failed");
    }
  });

  app.post("/api/admin/tasks", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      if (parsed.data.projectId) {
        const allowed = await userCanReadProject(ctx, parsed.data.projectId);
        if (!allowed) return bad(res, 403, "project_access_denied");
        // Assignee må også være medlem av prosjektet — ellers lekker vi
        // task-metadata til en bruker uten lese-tilgang via "Mine oppgaver".
        if (parsed.data.assigneeUserId && parsed.data.assigneeUserId !== ctx.userId) {
          const assigneeOk = await userIsProjectMember(parsed.data.projectId, parsed.data.assigneeUserId);
          if (!assigneeOk) return bad(res, 400, "assignee_not_project_member");
        }
      }
      const task = await withTenantScope(ctx.tenantId, async (tx) => {
        const [created] = await tx
          .insert(tasks)
          .values({
            tenantId: ctx.tenantId,
            ownerUserId: ctx.userId,
            createdByUserId: ctx.userId,
            title: parsed.data.title,
            description: parsed.data.description ?? null,
            projectId: parsed.data.projectId ?? null,
            bucketId: parsed.data.bucketId ?? null,
            kind: parsed.data.kind ?? (parsed.data.projectId ? "team" : "personal"),
            sourceKind: parsed.data.sourceKind ?? "manual",
            priorityUrgent: parsed.data.priorityUrgent ?? false,
            priorityImportant: parsed.data.priorityImportant ?? false,
            assigneeUserId: parsed.data.assigneeUserId ?? null,
            dueAt: parsed.data.dueAt ? new Date(parsed.data.dueAt) : null,
            startAt: parsed.data.startAt ? new Date(parsed.data.startAt) : null,
            labels: parsed.data.labels ?? [],
          })
          .returning();
        return created;
      });
      return res.status(201).json({ task });
    } catch (err) {
      logger.error("admin-tasks/create", "" + (err as Error).message);
      return bad(res, 500, "create_failed");
    }
  });

  app.get("/api/admin/tasks/:id", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const [task] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, req.params.id), eq(tasks.tenantId, ctx.tenantId)))
        .limit(1);
      if (!task) return bad(res, 404, "not_found");
      if (task.projectId) {
        const allowed = await userCanReadProject(ctx, task.projectId);
        if (!allowed) return bad(res, 404, "not_found");
      } else if (task.ownerUserId !== ctx.userId && task.assigneeUserId !== ctx.userId) {
        return bad(res, 404, "not_found");
      }
      return res.json({ task });
    } catch (err) {
      logger.error("admin-tasks/get", "" + (err as Error).message);
      return bad(res, 500, "get_failed");
    }
  });

  app.patch("/api/admin/tasks/:id", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    const parsed = patchTaskSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "invalid_body", parsed.error.flatten());
    try {
      const [existing] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, req.params.id), eq(tasks.tenantId, ctx.tenantId)))
        .limit(1);
      if (!existing) return bad(res, 404, "not_found");
      if (existing.projectId) {
        const allowed = await userCanReadProject(ctx, existing.projectId);
        if (!allowed) return bad(res, 404, "not_found");
      } else if (existing.ownerUserId !== ctx.userId && existing.assigneeUserId !== ctx.userId) {
        return bad(res, 404, "not_found");
      }

      const updates: Record<string, unknown> = {};
      if (parsed.data.title !== undefined) updates.title = parsed.data.title;
      if (parsed.data.description !== undefined) updates.description = parsed.data.description;
      if (parsed.data.priorityUrgent !== undefined) updates.priorityUrgent = parsed.data.priorityUrgent;
      if (parsed.data.priorityImportant !== undefined) updates.priorityImportant = parsed.data.priorityImportant;
      if (parsed.data.assigneeUserId !== undefined) {
        // Project-task: ny assignee må være medlem av prosjektet.
        if (existing.projectId && parsed.data.assigneeUserId && parsed.data.assigneeUserId !== ctx.userId) {
          const assigneeOk = await userIsProjectMember(existing.projectId, parsed.data.assigneeUserId);
          if (!assigneeOk) return bad(res, 400, "assignee_not_project_member");
        }
        updates.assigneeUserId = parsed.data.assigneeUserId;
      }
      if (parsed.data.bucketId !== undefined) updates.bucketId = parsed.data.bucketId;
      if (parsed.data.sortOrder !== undefined) updates.sortOrder = parsed.data.sortOrder;
      if (parsed.data.labels !== undefined) updates.labels = parsed.data.labels;
      if (parsed.data.dueAt !== undefined) updates.dueAt = parsed.data.dueAt ? new Date(parsed.data.dueAt) : null;
      if (parsed.data.startAt !== undefined) updates.startAt = parsed.data.startAt ? new Date(parsed.data.startAt) : null;
      if (parsed.data.status !== undefined && parsed.data.status !== existing.status) {
        updates.status = parsed.data.status;
        updates.statusChangedAt = new Date();
        if (parsed.data.status === "done") {
          updates.completedAt = new Date();
        } else if (existing.status === "done") {
          updates.completedAt = null;
        }
      }
      // NB: tasks har INGEN updated_at — vi setter aldri det her.
      const [updated] = await db
        .update(tasks)
        .set(updates)
        .where(eq(tasks.id, req.params.id))
        .returning();
      // Task #2966 — audit-spor per endring; aktivitets-feed leser herfra.
      try {
        const changed: Record<string, unknown> = {};
        for (const k of Object.keys(updates)) changed[k] = (updates as Record<string, unknown>)[k];
        await logAudit(req, "task.patched", "task", req.params.id, changed);
      } catch {}
      return res.json({ task: updated });
    } catch (err) {
      logger.error("admin-tasks/patch", "" + (err as Error).message);
      return bad(res, 500, "patch_failed");
    }
  });

  app.delete("/api/admin/tasks/:id", requireAdmin, async (req, res) => {
    const ctx = ctxFor(req);
    if (!ctx) return bad(res, 400, "missing_tenant_context");
    try {
      const [existing] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, req.params.id), eq(tasks.tenantId, ctx.tenantId)))
        .limit(1);
      if (!existing) return bad(res, 404, "not_found");
      if (existing.projectId) {
        const allowed = await userCanReadProject(ctx, existing.projectId);
        if (!allowed) return bad(res, 404, "not_found");
      } else if (existing.ownerUserId !== ctx.userId) {
        return bad(res, 403, "only_owner_can_delete");
      }
      await db.delete(tasks).where(eq(tasks.id, req.params.id));
      return res.json({ ok: true });
    } catch (err) {
      logger.error("admin-tasks/delete", "" + (err as Error).message);
      return bad(res, 500, "delete_failed");
    }
  });
}

export async function ensureProjectsExtras(): Promise<void> {
  // Drizzle-skjemaet er sannheten — denne funksjonen er en tom-no-op
  // utvidelsespunkt for fremtidige ensure-only-indekser/triggers vi
  // bevisst vil holde ute av Drizzle. Forhindrer at vi senere må flytte
  // logikk rundt hvis vi trenger noe (jf. konvensjonen i replit.md).
  try {
    // Plassholder: ingen ekstra DDL kreves enda. Indekser bor i Drizzle.
    await db.execute(sql`SELECT 1`);
  } catch (err) {
    logger.warn("projects/ensure-extras", "" + (err as Error).message);
  }
}
