import type { Express } from "express";
import { z } from "zod";
import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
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

const ALLOWED_MODES = ["weekly", "single", "campaign", "manual", "scheduled"] as const;
const ALLOWED_STATUSES = ["queued", "scheduled", "dispatching", "running", "completed", "failed", "cancelled"] as const;

function parseCsv(value: unknown, allowed: readonly string[]): string[] {
  if (typeof value !== "string" || !value.trim()) return [];
  return value
    .split(",")
    .map((v) => v.trim())
    .filter((v) => allowed.includes(v));
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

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
        ? Math.min(limitRaw, 200)
        : 10;
      const offsetRaw = Number.parseInt(String(req.query.offset ?? ""), 10);
      const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;

      const modes = parseCsv(req.query.mode, ALLOWED_MODES);
      const statuses = parseCsv(req.query.status, ALLOWED_STATUSES);
      const dateFrom = parseDate(req.query.dateFrom);
      const dateTo = parseDate(req.query.dateTo);
      const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

      const conditions = [] as ReturnType<typeof eq>[];
      if (modes.length > 0) conditions.push(inArray(scheduleRuns.mode, modes) as any);
      if (statuses.length > 0) conditions.push(inArray(scheduleRuns.status, statuses) as any);
      if (dateFrom) conditions.push(gte(scheduleRuns.startedAt, dateFrom) as any);
      if (dateTo) conditions.push(lte(scheduleRuns.startedAt, dateTo) as any);
      if (q.length > 0) {
        const pattern = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
        conditions.push(
          or(
            ilike(scheduleRuns.keyword, pattern),
            ilike(articles.title, pattern),
          ) as any,
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const wantsTotal =
        offset > 0 ||
        modes.length > 0 ||
        statuses.length > 0 ||
        dateFrom !== null ||
        dateTo !== null ||
        q.length > 0 ||
        req.query.withTotal === "1";

      const fetchRows = async () => {
        const baseQuery = db
          .select({
            id: scheduleRuns.id,
            scheduleId: scheduleRuns.scheduleId,
            status: scheduleRuns.status,
            articleId: scheduleRuns.articleId,
            keyword: scheduleRuns.keyword,
            categoryId: scheduleRuns.categoryId,
            imageGenerated: scheduleRuns.imageGenerated,
            errorMessage: scheduleRuns.errorMessage,
            mode: scheduleRuns.mode,
            settingsSnapshot: scheduleRuns.settingsSnapshot,
            costEstimatedNok: scheduleRuns.costEstimatedNok,
            costActualNok: scheduleRuns.costActualNok,
            qualityAvg: scheduleRuns.qualityAvg,
            imageQualityAvg: scheduleRuns.imageQualityAvg,
            manualEditsCount: scheduleRuns.manualEditsCount,
            suggestionsGenerated: scheduleRuns.suggestionsGenerated,
            suggestionsAccepted: scheduleRuns.suggestionsAccepted,
            startedAt: scheduleRuns.startedAt,
            completedAt: scheduleRuns.completedAt,
            articleTitle: articles.title,
            articleSlug: articles.slug,
            articleStatus: articles.status,
          })
          .from(scheduleRuns)
          .leftJoin(articles, eq(scheduleRuns.articleId, articles.id));

        return whereClause
          ? await baseQuery
              .where(whereClause)
              .orderBy(desc(scheduleRuns.startedAt))
              .limit(limit)
              .offset(offset)
          : await baseQuery
              .orderBy(desc(scheduleRuns.startedAt))
              .limit(limit)
              .offset(offset);
      };

      let rows = await fetchRows();

      // Backfill any completed-but-unaggregated rows so the panel always shows
      // estimated vs faktisk consistently — also for older runs.
      const needsBackfill = rows
        .filter((r) => r.status === "completed" && r.articleId && r.costActualNok == null)
        .map((r) => r.id);
      if (needsBackfill.length > 0) {
        try {
          await storage.backfillScheduleRunAggregates({ runIds: needsBackfill, limit: needsBackfill.length });
          rows = await fetchRows();
        } catch (aggErr) {
          logger.warn("ScheduleRuns", "Backfill on list failed", { error: String(aggErr) });
        }
      }

      if (!wantsTotal) {
        // Backward compatible array response for existing callers.
        return res.json(rows);
      }

      const totalRow = whereClause
        ? await db
            .select({ value: sql<number>`count(*)::int` })
            .from(scheduleRuns)
            .leftJoin(articles, eq(scheduleRuns.articleId, articles.id))
            .where(whereClause)
        : await db
            .select({ value: sql<number>`count(*)::int` })
            .from(scheduleRuns);

      const total = totalRow[0]?.value ?? 0;
      res.json({ items: rows, total, limit, offset });
    } catch (err: unknown) {
      logger.error("ScheduleRuns", "Failed to list schedule runs", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente kjøringer" });
    }
  });

  // Task #436 — Historikk for en planlagt jobb.
  // Returnerer de siste ~10 kjøringene som tilhører samme "planlagte jobb"
  // som den valgte raden, slik at operatører i Driftskø-skuffen kan se om
  // en feil er gjentakende eller en engangshendelse.
  //
  // Grupperingsnøkkel — i prioritert rekkefølge:
  //   1) `schedule_id` (samme cron/plan-rad)
  //   2) `article_id`  (samme artikkel re-prosessert flere ganger)
  //   3) `keyword` + `mode` (best-effort for ad-hoc/manuelle kjøringer
  //      uten plan-id eller artikkel-id)
  // Den valgte raden ekskluderes fra resultatet. Maks 10 elementer,
  // sortert med nyeste først.
  app.get("/api/admin/schedule-runs/:id/history", requireAdmin, async (req, res) => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!id) return res.status(400).json({ error: "Mangler id" });

      const [current] = await db
        .select({
          id: scheduleRuns.id,
          scheduleId: scheduleRuns.scheduleId,
          articleId: scheduleRuns.articleId,
          keyword: scheduleRuns.keyword,
          mode: scheduleRuns.mode,
        })
        .from(scheduleRuns)
        .where(eq(scheduleRuns.id, id));
      if (!current) return res.status(404).json({ error: "Kjøringen finnes ikke" });

      let groupCondition: SQL | undefined;
      let groupKey: "scheduleId" | "articleId" | "keyword" | "none" = "none";
      if (current.scheduleId) {
        groupCondition = eq(scheduleRuns.scheduleId, current.scheduleId);
        groupKey = "scheduleId";
      } else if (current.articleId) {
        groupCondition = eq(scheduleRuns.articleId, current.articleId);
        groupKey = "articleId";
      } else if (current.keyword && current.mode) {
        groupCondition = and(
          eq(scheduleRuns.keyword, current.keyword),
          eq(scheduleRuns.mode, current.mode),
        );
        groupKey = "keyword";
      }

      if (!groupCondition) {
        // Ingen identifiserbar gruppe — denne kjøringen står alene.
        return res.json({ groupKey, items: [] });
      }

      const whereClause = and(
        groupCondition,
        sql`${scheduleRuns.id} <> ${id}`,
      );

      const rows = await db
        .select({
          id: scheduleRuns.id,
          status: scheduleRuns.status,
          mode: scheduleRuns.mode,
          articleId: scheduleRuns.articleId,
          articleTitle: articles.title,
          articleSlug: articles.slug,
          articleStatus: articles.status,
          keyword: scheduleRuns.keyword,
          errorMessage: scheduleRuns.errorMessage,
          costActualNok: scheduleRuns.costActualNok,
          costEstimatedNok: scheduleRuns.costEstimatedNok,
          qualityAvg: scheduleRuns.qualityAvg,
          settingsSnapshot: scheduleRuns.settingsSnapshot,
          startedAt: scheduleRuns.startedAt,
          completedAt: scheduleRuns.completedAt,
        })
        .from(scheduleRuns)
        .leftJoin(articles, eq(scheduleRuns.articleId, articles.id))
        .where(whereClause)
        .orderBy(desc(scheduleRuns.startedAt))
        .limit(10);

      res.json({ groupKey, items: rows });
    } catch (err: unknown) {
      logger.error("ScheduleRuns", "Failed to fetch run history", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente historikk" });
    }
  });

  // Task #429 — Retry av en feilet schedule-run.
  // Resetter raden til status='scheduled' med scheduledFor = now slik at den
  // eksisterende `processScheduledRuns`-jobben plukker den opp ved neste tick.
  // Tømmer errorMessage og completedAt så aggregat-backfill ikke "ser" den
  // som ferdig før den faktisk er kjørt på nytt. `startedAt` er notNull i
  // skjemaet (defaultNow); scheduleren overskriver feltet til ny `now()`
  // når kjøringen faktisk starter, så vi rører den ikke her.
  app.post("/api/admin/schedule-runs/:id/retry", requireAdmin, async (req, res) => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!id) return res.status(400).json({ error: "Mangler id" });

      const [existing] = await db
        .select()
        .from(scheduleRuns)
        .where(eq(scheduleRuns.id, id));
      if (!existing) return res.status(404).json({ error: "Kjøringen finnes ikke" });
      if (existing.status !== "failed") {
        return res.status(409).json({ error: `Kan kun prøve på nytt feilete kjøringer (status='${existing.status}')` });
      }

      const [updated] = await db
        .update(scheduleRuns)
        .set({
          status: "scheduled",
          scheduledFor: new Date(),
          errorMessage: null,
          completedAt: null,
        })
        .where(eq(scheduleRuns.id, id))
        .returning({ id: scheduleRuns.id, status: scheduleRuns.status });

      res.json({ id: updated.id, status: updated.status });
    } catch (err: unknown) {
      logger.error("ScheduleRuns", "Failed to retry schedule run", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke prøve kjøringen på nytt" });
    }
  });

  // Task #438 — Avbryt en (eller flere) schedule-runs.
  // Setter status='cancelled' kun fra ikke-terminale tilstander
  // (queued/scheduled/dispatching/running). Sletter scheduledFor så
  // scheduleren ikke plukker den opp igjen ved neste tick. Setter
  // completedAt = now() for å markere terminering. errorMessage rører vi
  // bevisst ikke — eventuelle feilmeldinger fra tidligere phaser forblir
  // synlige for postmortem.
  const CANCELLABLE_STATUSES = ["queued", "scheduled", "dispatching", "running"] as const;

  async function cancelOne(id: string): Promise<{
    id: string;
    ok: boolean;
    status: string;
    reason?: string;
  }> {
    const [existing] = await db
      .select({ id: scheduleRuns.id, status: scheduleRuns.status })
      .from(scheduleRuns)
      .where(eq(scheduleRuns.id, id));
    if (!existing) {
      return { id, ok: false, status: "missing", reason: "Kjøringen finnes ikke" };
    }
    if (!(CANCELLABLE_STATUSES as readonly string[]).includes(existing.status)) {
      return {
        id,
        ok: false,
        status: existing.status,
        reason: `Kan ikke avbryte status='${existing.status}'`,
      };
    }
    const [updated] = await db
      .update(scheduleRuns)
      .set({
        status: "cancelled",
        completedAt: new Date(),
        scheduledFor: null,
      })
      .where(
        and(
          eq(scheduleRuns.id, id),
          inArray(scheduleRuns.status, CANCELLABLE_STATUSES as unknown as string[]),
        ),
      )
      .returning({ id: scheduleRuns.id, status: scheduleRuns.status });
    if (!updated) {
      // Rasebetingelse: status endret seg mellom select og update.
      return { id, ok: false, status: "raced", reason: "Status endret seg under avbrytelsen" };
    }
    return { id: updated.id, ok: true, status: updated.status };
  }

  app.post("/api/admin/schedule-runs/:id/cancel", requireAdmin, async (req, res) => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!id) return res.status(400).json({ error: "Mangler id" });
      const result = await cancelOne(id);
      if (!result.ok) {
        if (result.status === "missing") return res.status(404).json({ error: result.reason });
        return res.status(409).json({ error: result.reason, status: result.status });
      }
      res.json({ id: result.id, status: result.status });
    } catch (err: unknown) {
      logger.error("ScheduleRuns", "Failed to cancel schedule run", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke avbryte kjøringen" });
    }
  });

  const bulkCancelSchema = z.object({
    ids: z.array(z.string().min(1)).min(1).max(100),
  });

  app.post("/api/admin/schedule-runs/cancel-bulk", requireAdmin, async (req, res) => {
    try {
      const parsed = bulkCancelSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
      }
      const uniqueIds = Array.from(new Set(parsed.data.ids.map((s) => s.trim()).filter(Boolean)));
      const results = await Promise.all(uniqueIds.map((id) => cancelOne(id)));
      const cancelled = results.filter((r) => r.ok).map((r) => r.id);
      const skipped = results
        .filter((r) => !r.ok)
        .map((r) => ({ id: r.id, status: r.status, reason: r.reason ?? "" }));
      res.json({
        requested: uniqueIds.length,
        cancelled: cancelled.length,
        cancelledIds: cancelled,
        skipped,
      });
    } catch (err: unknown) {
      logger.error("ScheduleRuns", "Failed bulk cancel", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke avbryte kjøringene" });
    }
  });
}
