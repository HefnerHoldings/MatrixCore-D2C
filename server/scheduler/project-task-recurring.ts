// Task #2966 — Recurring project-task materialiser.
//
// Plukker tasks med `recurring_rule != null` der neste forekomst
// (computeNextOccurrence) er ≤ nå, og oppretter en kopi-task med ny
// due_at. Idempotent via `automation_runs.referenceId = "<taskId>:<isoTs>"`
// med kind='project_task_recurring' — finnes raden, dropper vi.

import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { tasks, automationRuns, recurringRuleSchema } from "@shared/schema";
import { computeNextOccurrence } from "../routes/admin-projects-collab";

export async function processProjectTaskRecurring(): Promise<{ created: number; skipped: number }> {
  let created = 0;
  let skipped = 0;
  try {
    const candidates = await db
      .select()
      .from(tasks)
      .where(and(isNotNull(tasks.recurringRule)));
    const now = new Date();
    for (const t of candidates) {
      try {
        const parsed = recurringRuleSchema.safeParse(t.recurringRule ?? {});
        if (!parsed.success) continue;
        const rule = parsed.data;
        const lastMat = rule.lastMaterializedAt ?? t.dueAt?.toISOString() ?? t.createdAt.toISOString();
        const next = computeNextOccurrence(rule, lastMat);
        if (!next || next > now) {
          skipped++;
          continue;
        }
        const refId = `${t.id}:${next.toISOString()}`;
        // Idempotens-sjekk
        const existing = await db
          .select({ id: automationRuns.id })
          .from(automationRuns)
          .where(
            and(eq(automationRuns.kind, "project_task_recurring"), eq(automationRuns.referenceId, refId)),
          )
          .limit(1);
        if (existing.length) {
          skipped++;
          continue;
        }
        await db.transaction(async (tx) => {
          // Lås via insert i automation_runs først — UNIQUE-conflict ville
          // ha trumfet, men vi har ingen unique-index, så sekvensiell kjøring
          // pr scheduler-prosess + select-først er "good enough" for nattlig
          // kadens.
          await tx.insert(automationRuns).values({
            kind: "project_task_recurring",
            referenceId: refId,
            frontId: t.frontId ?? null,
            status: "completed",
            details: { sourceTaskId: t.id, materializedDueAt: next.toISOString() },
            finishedAt: new Date(),
          });
          await tx.insert(tasks).values({
            tenantId: t.tenantId,
            organizationId: t.organizationId,
            brandId: t.brandId,
            frontId: t.frontId,
            projectId: t.projectId,
            bucketId: t.bucketId,
            title: t.title,
            description: t.description,
            kind: t.kind,
            sourceKind: t.sourceKind,
            priorityUrgent: t.priorityUrgent,
            priorityImportant: t.priorityImportant,
            ownerUserId: t.ownerUserId,
            createdByUserId: t.createdByUserId ?? t.ownerUserId,
            assigneeUserId: t.assigneeUserId,
            dueAt: next,
            startAt: t.startAt,
            estimatedMinutes: t.estimatedMinutes,
            isMilestone: t.isMilestone,
            labels: t.labels,
            sourceRef: `recurring:${t.id}`,
          });
          // Bumper rule.lastMaterializedAt på templaten.
          await tx
            .update(tasks)
            .set({
              recurringRule: { ...rule, lastMaterializedAt: next.toISOString() } as object,
            })
            .where(eq(tasks.id, t.id));
        });
        created++;
      } catch (innerErr) {
        logger.warn("project-task-recurring/item", "" + (innerErr as Error).message);
      }
    }
  } catch (err) {
    logger.error("project-task-recurring", "" + (err as Error).message);
  }
  return { created, skipped };
}
