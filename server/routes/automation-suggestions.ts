import type { Express } from "express";
import { z } from "zod";
import { and, eq, inArray, sql } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { db } from "../db";
import {
  scheduleRuns,
  aiFeedbackRules,
  pipelineSettings,
  type ScheduleRunSuggestion,
} from "@shared/schema";
import { computeRunSuggestions } from "../services/automation/suggestions";
import { logger } from "../logger";

const isValidId = (s: string) => /^[A-Za-z0-9_\-]{6,64}$/.test(s);

const querySchema = z.object({
  mode: z.enum(["weekly", "campaign", "single"]).optional(),
  context: z.string().optional(),
  lastN: z.coerce.number().int().min(1).max(3).optional(),
});

const suggestionSchema = z.object({
  type: z.string().min(1),
  label: z.string().min(1),
  autoChecked: z.boolean(),
  payload: z.record(z.unknown()),
});

const acceptSchema = z.object({
  // Det NYE schedule_runs-id-en wizard nettopp opprettet (fremtidig kjøring).
  scheduleRunId: z.string().min(1),
  // Task #637 — id-er på de tidligere kjøringene som forslagene ble BEREGNET
  // fra. Aksepterte forslag persisteres på disse for å bevare semantikken
  // "siste kjøring som leverte data → forslag akseptert".
  analyzedRunIds: z.array(z.string().min(1)).max(3).optional(),
  suggestions: z.array(suggestionSchema).min(0).max(8),
});

export function registerAutomationSuggestionRoutes(app: Express): void {
  app.get("/api/admin/automation/suggestions", requireAdmin, async (req, res) => {
    try {
      const parsed = querySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig spørring", details: parsed.error.flatten() });
      }
      const { mode, context, lastN } = parsed.data;
      const result = await computeRunSuggestions({
        lastN,
        contextMode: mode,
        contextId: context ?? null,
      });
      res.json({
        scheduleRunIds: result.scheduleRunIds,
        suggestions: result.suggestions,
      });
    } catch (err: unknown) {
      logger.error("AutomationSuggestions", "Failed to compute suggestions", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke beregne forslag" });
    }
  });

  app.post("/api/admin/automation/suggestions/accept", requireAdmin, async (req, res) => {
    try {
      const parsed = acceptSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
      }
      const { scheduleRunId, analyzedRunIds, suggestions } = parsed.data;
      if (!isValidId(scheduleRunId)) {
        return res.status(400).json({ error: "Ugyldig scheduleRunId" });
      }
      const cleanAnalyzed = (analyzedRunIds ?? []).filter(id => isValidId(id));

      const [run] = await db
        .select({ id: scheduleRuns.id })
        .from(scheduleRuns)
        .where(eq(scheduleRuns.id, scheduleRunId))
        .limit(1);
      if (!run) {
        return res.status(404).json({ error: "Kjøring ikke funnet" });
      }

      const createdRules: Array<{ id: string; rule: string }> = [];
      let settingsSnapshot: Record<string, unknown> | null = null;

      for (const suggestion of suggestions) {
        // Task #637 — strategi-regler (manuell redigering ELLER novelty-diversifisering)
        // lagres som AI-regel i ai_feedback_rules.
        if (suggestion.type === "rule_manual_edit" || suggestion.type === "rule_novelty_diversify") {
          const ruleText = String(suggestion.payload.ruleText ?? suggestion.label);
          const category = typeof suggestion.payload.category === "string" ? suggestion.payload.category : null;
          const weight = typeof suggestion.payload.weight === "number" ? suggestion.payload.weight : 5;
          const ruleType = suggestion.type === "rule_novelty_diversify"
            ? "strategy"
            : category === "tone" ? "tone" : "style";

          const existing = await db
            .select({ id: aiFeedbackRules.id })
            .from(aiFeedbackRules)
            .where(and(
              sql`LOWER(${aiFeedbackRules.rule}) = LOWER(${ruleText})`,
              eq(aiFeedbackRules.isActive, true),
            ))
            .limit(1);
          if (existing.length > 0) continue;

          const [created] = await db
            .insert(aiFeedbackRules)
            .values({
              rule: ruleText,
              ruleType,
              sourceType: "run_suggestion",
              sourceId: scheduleRunId,
              category,
              weight,
              isActive: true,
            })
            .returning({ id: aiFeedbackRules.id, rule: aiFeedbackRules.rule });
          if (created) createdRules.push(created);
        } else if (suggestion.type === "config_image_variants" || suggestion.type === "config_novelty_threshold") {
          const settingKey = String(suggestion.payload.settingKey ?? "");
          if (!settingKey) continue;
          const toValue = Number(suggestion.payload.toValue);
          if (!Number.isFinite(toValue)) continue;

          const [current] = await db.select().from(pipelineSettings).limit(1);
          settingsSnapshot = {
            ...(settingsSnapshot ?? {}),
            ...(current ?? {}),
            [settingKey]: toValue,
          };
        }
        // Other suggestion types (e.g. plan_cluster_spokes) require no immediate write here —
        // they are surfaced to the wizard and persisted via suggestionsAccepted below.
      }

      // Task #637 — skriv aksepterte forslag både til den NYE kjøringen
      // (slik at fremtidig kjøring vet hvilke forslag den er konfigurert
      // med) og til de ANALYSERTE kjøringene (slik at vi har en gyldig
      // bevisbane: "denne kjøringen leverte data → forslag akseptert").
      await db
        .update(scheduleRuns)
        .set({ suggestionsAccepted: suggestions as ScheduleRunSuggestion[] })
        .where(eq(scheduleRuns.id, scheduleRunId));
      const persistedToAnalyzed: string[] = [];
      if (cleanAnalyzed.length > 0) {
        const targetIds = cleanAnalyzed.filter(id => id !== scheduleRunId);
        if (targetIds.length > 0) {
          await db
            .update(scheduleRuns)
            .set({ suggestionsAccepted: suggestions as ScheduleRunSuggestion[] })
            .where(inArray(scheduleRuns.id, targetIds));
          persistedToAnalyzed.push(...targetIds);
        }
      }

      res.json({
        ok: true,
        createdRules,
        settingsSnapshot,
        acceptedCount: suggestions.length,
        persistedToAnalyzed,
      });
    } catch (err: unknown) {
      logger.error("AutomationSuggestions", "Failed to accept suggestions", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke lagre aksepterte forslag" });
    }
  });
}
