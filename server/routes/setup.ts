// Setup-wizard og system-settings ruter. Eksponerer:
//   GET  /api/setup/health             — sjekkliste over setup-stegene.
//   GET  /api/admin/system-settings    — alle system_settings rader.
//   PATCH /api/admin/system-settings   — bulk-oppdater nøkler.
//   GET  /api/admin/setup/progress     — kort status for wizard-banner.
//   POST /api/admin/setup/step/:id     — marker steg som ferdig/skipped.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import * as fronts from "../storage/fronts";
import { invalidateFrontCache } from "../services/front-resolver";
import { SETUP_STEPS, SYSTEM_SETTING_KEYS, PLATFORM_MODES, type SetupStepId } from "@shared/schema";

const SETUP_STEP_IDS = SETUP_STEPS.map((s) => s.id) as readonly string[];
const stepIdSchema = z.enum(SETUP_STEP_IDS as [string, ...string[]]);

const stepUpdateSchema = z.object({
  done: z.boolean().optional(),
  skipped: z.boolean().optional(),
  data: z.record(z.unknown()).optional(),
});

const settingsPatchSchema = z.record(z.unknown());

interface ProgressEntry {
  done: boolean;
  skipped: boolean;
  completedAt?: string;
  data?: Record<string, unknown>;
}

async function loadProgress(): Promise<Record<string, ProgressEntry>> {
  const raw = await fronts.getSystemSetting<Record<string, ProgressEntry>>(SYSTEM_SETTING_KEYS.SETUP_PROGRESS);
  return raw ?? {};
}

export function registerSetupRoutes(app: Express): void {
  // Helse-sjekk for setup. Returnerer alle stegene + status. Ingen auth —
  // brukes av SetupBanner på alle sider for å vite om noe står ufullstendig.
  app.get("/api/setup/health", asyncHandler(async (_req: Request, res: Response) => {
    const [progress, defaultFront, companies, senders] = await Promise.all([
      loadProgress(),
      fronts.getDefaultFront(),
      fronts.getCompanyProfiles(),
      fronts.getEmailSenderProfiles(),
    ]);
    const platformModeSetting = await fronts.getSystemSetting<{ mode: string }>(SYSTEM_SETTING_KEYS.PLATFORM_MODE);
    const steps = SETUP_STEPS.map((s) => {
      const entry = progress[s.id];
      // Auto-utled status fra faktisk DB-tilstand for de viktigste stegene.
      let auto = false;
      if (s.id === "company") auto = companies.length > 0;
      if (s.id === "email") auto = senders.length > 0;
      if (s.id === "platform") auto = !!platformModeSetting?.mode;
      if (s.id === "front") auto = !!defaultFront;
      const done = !!entry?.done || auto;
      return {
        id: s.id,
        label: s.label,
        required: s.required,
        done,
        skipped: !!entry?.skipped,
        completedAt: entry?.completedAt ?? null,
      };
    });
    const requiredOutstanding = steps.filter((s) => s.required && !s.done && !s.skipped).length;
    const totalDone = steps.filter((s) => s.done).length;
    res.json({
      ok: requiredOutstanding === 0,
      requiredOutstanding,
      totalDone,
      totalSteps: steps.length,
      platformMode: platformModeSetting?.mode ?? null,
      defaultFrontId: defaultFront?.id ?? null,
      steps,
    });
  }));

  app.get("/api/admin/system-settings", requireAdmin, asyncHandler(async (_req, res) => {
    const all = await fronts.listSystemSettings();
    res.json(all);
  }));

  app.patch("/api/admin/system-settings", requireAdmin, asyncHandler(async (req, res) => {
    const body = settingsPatchSchema.parse(req.body);
    const updated: Array<{ key: string; value: unknown }> = [];
    for (const [key, value] of Object.entries(body)) {
      // Valider plattform-modus mot enum.
      if (key === SYSTEM_SETTING_KEYS.PLATFORM_MODE) {
        const v = (value as { mode?: string })?.mode;
        if (!v || !PLATFORM_MODES.includes(v as typeof PLATFORM_MODES[number])) {
          return res.status(400).json({ error: `Ugyldig platform_mode. Må være en av: ${PLATFORM_MODES.join(", ")}` });
        }
      }
      const row = await fronts.setSystemSetting(key, value);
      updated.push({ key: row.key, value: row.value });
    }
    invalidateFrontCache();
    res.json({ updated });
  }));

  app.get("/api/admin/setup/progress", requireAdmin, asyncHandler(async (_req, res) => {
    const progress = await loadProgress();
    res.json(progress);
  }));

  app.post("/api/admin/setup/step/:id", requireAdmin, asyncHandler(async (req, res) => {
    const stepId = stepIdSchema.parse(req.params.id) as SetupStepId;
    const body = stepUpdateSchema.parse(req.body ?? {});
    const progress = await loadProgress();
    const prev = progress[stepId] ?? { done: false, skipped: false };
    const next: ProgressEntry = {
      done: body.done ?? prev.done,
      skipped: body.skipped ?? prev.skipped,
      data: body.data ?? prev.data,
      completedAt: body.done ? new Date().toISOString() : prev.completedAt,
    };
    progress[stepId] = next;
    await fronts.setSystemSetting(SYSTEM_SETTING_KEYS.SETUP_PROGRESS, progress);
    res.json({ stepId, ...next });
  }));
}
