import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { scheduleRuns } from "@shared/schema";
import { logger } from "../logger";

const createSchema = z.object({
  mode: z.enum(["weekly", "campaign", "single"]),
  status: z.string().min(1).max(64).default("queued"),
  keyword: z.string().max(500).optional().nullable(),
  categoryId: z.string().max(64).optional().nullable(),
  scheduleId: z.string().max(64).optional().nullable(),
  costEstimatedNok: z.number().nonnegative().optional().nullable(),
  settingsSnapshot: z.record(z.unknown()).optional().nullable(),
});

export function registerScheduleRunRoutes(app: Express): void {
  app.post("/api/admin/schedule-runs", requireAdmin, async (req, res) => {
    try {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
      }
      const data = parsed.data;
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
        })
        .returning({ id: scheduleRuns.id });
      res.json({ id: created.id });
    } catch (err: unknown) {
      logger.error("ScheduleRuns", "Failed to create schedule run", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke opprette schedule run" });
    }
  });
}
