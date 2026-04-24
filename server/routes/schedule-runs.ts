import type { Express } from "express";
import { z } from "zod";
import { desc, inArray } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { scheduleRuns } from "@shared/schema";
import { articles } from "@shared/schema/core";
import { logger } from "../logger";
import { storage } from "../storage";

const createSchema = z.object({
  mode: z.enum(["weekly", "campaign", "single"]),
  status: z.string().min(1).max(64).default("queued"),
  keyword: z.string().max(500).optional().nullable(),
  categoryId: z.string().max(64).optional().nullable(),
  scheduleId: z.string().max(64).optional().nullable(),
  costEstimatedNok: z.number().nonnegative().optional().nullable(),
  settingsSnapshot: z.record(z.unknown()).optional().nullable(),
  // ISO timestamp (datetime-local from wizard) — when set, the run waits in `scheduled`
  // status until the background scheduler picks it up at/after this time.
  scheduledFor: z.string().datetime({ offset: true }).optional().nullable()
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/).optional().nullable()),
});

export function registerScheduleRunRoutes(app: Express): void {
  app.post("/api/admin/schedule-runs", requireAdmin, async (req, res) => {
    try {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
      }
      const data = parsed.data;

      let scheduledForDate: Date | null = null;
      if (data.scheduledFor) {
        const parsedDate = new Date(data.scheduledFor);
        if (Number.isNaN(parsedDate.getTime())) {
          return res.status(400).json({ error: "Ugyldig scheduledFor-tidspunkt" });
        }
        scheduledForDate = parsedDate;
      }

      // Guard: if status is "scheduled", scheduledFor MUST be set so the background
      // scheduler can pick the row up later. Without this we'd silently strand the run.
      if (data.status === "scheduled" && !scheduledForDate) {
        return res.status(400).json({
          error: "scheduledFor må være satt når status='scheduled'",
        });
      }

      const [created] = await db
        .insert(scheduleRuns)
        .values({
          mode: data.mode,
          status: data.status,
          keyword: data.keyword ?? null,
          categoryId: data.categoryId ?? null,
          scheduleId: data.scheduleId ?? null,
          costEstimatedNok: data.costEstimatedNok ?? null,
          settingsSnapshot: data.settingsSnapshot ?? null,
          scheduledFor: scheduledForDate,
        })
        .returning({ id: scheduleRuns.id });
      res.json({ id: created.id });
    } catch (err: unknown) {
      logger.error("ScheduleRuns", "Failed to create schedule run", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke opprette schedule run" });
    }
  });

  app.get("/api/admin/schedule-runs", requireAdmin, async (req, res) => {
    try {
      const limitRaw = Number.parseInt(String(req.query.limit ?? ""), 10);
      const limit = Number.isFinite(limitRaw) && limitRaw > 0
        ? Math.min(limitRaw, 100)
        : 10;

      let rows = await db
        .select()
        .from(scheduleRuns)
        .orderBy(desc(scheduleRuns.startedAt))
        .limit(limit);

      // Backfill any completed-but-unaggregated rows so the panel always shows
      // estimated vs faktisk consistently — also for older runs.
      const needsBackfill = rows
        .filter((r) => r.status === "completed" && r.articleId && r.costActualNok == null)
        .map((r) => r.id);
      if (needsBackfill.length > 0) {
        try {
          await storage.backfillScheduleRunAggregates({ runIds: needsBackfill, limit: needsBackfill.length });
          rows = await db
            .select()
            .from(scheduleRuns)
            .orderBy(desc(scheduleRuns.startedAt))
            .limit(limit);
        } catch (aggErr) {
          logger.warn("ScheduleRuns", "Backfill on list failed", { error: String(aggErr) });
        }
      }

      const articleIds = Array.from(
        new Set(rows.map((r) => r.articleId).filter((id): id is string => !!id)),
      );

      let articleMap = new Map<string, { title: string; slug: string; status: string }>();
      if (articleIds.length > 0) {
        const articleRows = await db
          .select({ id: articles.id, title: articles.title, slug: articles.slug, status: articles.status })
          .from(articles)
          .where(inArray(articles.id, articleIds));
        articleMap = new Map(
          articleRows.map((a) => [a.id, { title: a.title, slug: a.slug, status: a.status }]),
        );
      }

      const enriched = rows.map((row) => {
        const article = row.articleId ? articleMap.get(row.articleId) : undefined;
        return {
          ...row,
          articleTitle: article?.title ?? null,
          articleSlug: article?.slug ?? null,
          articleStatus: article?.status ?? null,
        };
      });

      res.json(enriched);
    } catch (err: unknown) {
      logger.error("ScheduleRuns", "Failed to list schedule runs", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente kjøringer" });
    }
  });
}
