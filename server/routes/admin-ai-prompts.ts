// Task #843 — Admin-API for AI-prompt-templates.
//
//   GET    /api/admin/ai-prompts                         → liste alle (siste pr key)
//   GET    /api/admin/ai-prompts/:key/versions           → versjons-historikk
//   POST   /api/admin/ai-prompts/:key/versions           → ny versjon (auto-aktiv)
//   POST   /api/admin/ai-prompts/:key/activate           → rollback til en versjon
//   POST   /api/admin/ai-prompts/:key/test               → kjør utkast mot OpenAI
//   GET    /api/admin/ai-prompts/:key/stats?days=30      → kost/latens/n
//
// Krever superadmin (alle prompts er globale, ikke per-front). Vi
// gjenbruker requireAdmin + sjekker `session.role === "superadmin"` for
// mutasjoner; lese-endepunkter er åpne for vanlig admin.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { inArray } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { db } from "../db";
import {
  ensureAiPromptTables,
  listTemplates,
  listVersionsForKey,
  createNewVersion,
  activateVersion,
  activateLatestVersion,
  deactivateKey,
  getActiveTemplate,
  getPromptStats,
  runTemplate,
} from "../services/ai-prompts-store";
import {
  AI_PROMPT_MODELS,
  SEEDED_PROMPT_KEYS,
  users,
  type AiPromptTemplate,
} from "@shared/schema";

const TAG = "AdminAiPrompts";

async function resolveUserNames(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((v): v is string => typeof v === "string" && v.length > 0)));
  if (unique.length === 0) return new Map();
  try {
    const rows = await db
      .select({ id: users.id, displayName: users.displayName, username: users.username, email: users.email })
      .from(users)
      .where(inArray(users.id, unique));
    const map = new Map<string, string>();
    for (const r of rows) {
      map.set(r.id, r.displayName || r.username || r.email || r.id);
    }
    return map;
  } catch (e) {
    logger.warn(TAG, "resolveUserNames failed", { e: String(e) });
    return new Map();
  }
}

function withCreatedByName<T extends AiPromptTemplate>(row: T, names: Map<string, string>): T & { createdByName: string | null } {
  const name = row.createdBy ? names.get(row.createdBy) ?? null : null;
  return { ...row, createdByName: name };
}

interface SessionShape { isAdmin?: boolean; role?: string; userId?: string }

function requireSuperadmin(req: Request, res: Response): boolean {
  const session = (req as Request & { session?: SessionShape }).session ?? {};
  if (session.role !== "superadmin" && session.isAdmin !== true) {
    res.status(403).json({ error: "superadmin_required" });
    return false;
  }
  return true;
}

const versionBody = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  model: z.enum(AI_PROMPT_MODELS),
  systemPrompt: z.string().min(1).max(20000),
  userPromptTemplate: z.string().min(1).max(20000),
  temperature: z.number().min(0).max(2),
  setActive: z.boolean().optional(),
});

const activateBody = z.object({
  version: z.number().int().min(1),
});

const patchBody = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  model: z.enum(AI_PROMPT_MODELS).optional(),
  systemPrompt: z.string().min(1).max(20000).optional(),
  userPromptTemplate: z.string().min(1).max(20000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  isActive: z.boolean().optional(),
});

const testBody = z.object({
  variables: z.record(z.unknown()).default({}),
  // Hvis utkast medfølger kjører vi med utkastet uten å persistere det.
  draft: versionBody.partial().optional(),
  expectJson: z.boolean().optional(),
});

export function registerAdminAiPromptsRoutes(app: Express): void {
  let ensured = false;
  async function ensure() {
    if (ensured) return;
    await ensureAiPromptTables();
    ensured = true;
  }

  app.get("/api/admin/ai-prompts", requireAdmin, async (_req: Request, res: Response) => {
    try {
      await ensure();
      const rows = await listTemplates();
      // Reduser til siste versjon per key + meta.
      const byKey = new Map<string, typeof rows[number]>();
      for (const r of rows) {
        const cur = byKey.get(r.key);
        if (!cur || r.version > cur.version) byKey.set(r.key, r);
      }
      const templates = Array.from(byKey.values()).sort((a, b) => a.key.localeCompare(b.key));
      const names = await resolveUserNames(templates.map((t) => t.createdBy));
      res.json({
        templates: templates.map((t) => withCreatedByName(t, names)),
        seededKeys: SEEDED_PROMPT_KEYS,
      });
    } catch (e) {
      logger.error(TAG, "list failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get("/api/admin/ai-prompts/:key/versions", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const versions = await listVersionsForKey(req.params.key);
      const names = await resolveUserNames(versions.map((v) => v.createdBy));
      const enriched = versions.map((v) => withCreatedByName(v, names));
      const active = enriched.find((v) => v.isActive) ?? null;
      res.json({ key: req.params.key, active, versions: enriched });
    } catch (e) {
      logger.error(TAG, "versions failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/ai-prompts/:key/versions", requireAdmin, async (req: Request, res: Response) => {
    if (!requireSuperadmin(req, res)) return;
    try {
      await ensure();
      const body = versionBody.parse(req.body);
      const session = (req as Request & { session?: SessionShape }).session ?? {};
      const created = await createNewVersion({
        key: req.params.key,
        name: body.name,
        description: body.description ?? null,
        model: body.model,
        systemPrompt: body.systemPrompt,
        userPromptTemplate: body.userPromptTemplate,
        temperature: body.temperature,
        setActive: body.setActive !== false,
        createdBy: session.userId ?? null,
      });
      res.status(201).json({ template: created });
    } catch (e) {
      if (e instanceof z.ZodError) {
        res.status(400).json({ error: "invalid_body", details: e.flatten() });
        return;
      }
      logger.error(TAG, "create version failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.patch("/api/admin/ai-prompts/:key", requireAdmin, async (req: Request, res: Response) => {
    if (!requireSuperadmin(req, res)) return;
    try {
      await ensure();
      const body = patchBody.parse(req.body);
      const active = await getActiveTemplate(req.params.key);
      const allVersions = await listVersionsForKey(req.params.key);
      if (allVersions.length === 0) {
        res.status(404).json({ error: "prompt_not_found" });
        return;
      }
      const base = active ?? allVersions[0];

      const contentChanged =
        (body.name !== undefined && body.name !== base.name) ||
        (body.description !== undefined && (body.description ?? null) !== (base.description ?? null)) ||
        (body.model !== undefined && body.model !== base.model) ||
        (body.systemPrompt !== undefined && body.systemPrompt !== base.systemPrompt) ||
        (body.userPromptTemplate !== undefined && body.userPromptTemplate !== base.userPromptTemplate) ||
        (body.temperature !== undefined && body.temperature !== base.temperature);

      let result: typeof base | null = base;

      if (contentChanged) {
        const session = (req as Request & { session?: SessionShape }).session ?? {};
        // Bevar nåværende aktiv-status med mindre klienten eksplisitt
        // sender en ny verdi for `isActive`. En inaktiv prompt skal ikke
        // re-aktiveres bare fordi noen redigerer innholdet.
        const setActive =
          body.isActive !== undefined ? body.isActive : base.isActive;
        result = await createNewVersion({
          key: req.params.key,
          name: body.name ?? base.name,
          description: body.description !== undefined ? body.description : base.description,
          model: body.model ?? base.model,
          systemPrompt: body.systemPrompt ?? base.systemPrompt,
          userPromptTemplate: body.userPromptTemplate ?? base.userPromptTemplate,
          temperature: body.temperature ?? base.temperature,
          setActive,
          createdBy: session.userId ?? null,
        });
      } else if (body.isActive !== undefined) {
        if (body.isActive) {
          result = active ?? (await activateLatestVersion(req.params.key));
        } else {
          await deactivateKey(req.params.key);
          result = null;
        }
      }

      res.json({ template: result });
    } catch (e) {
      if (e instanceof z.ZodError) {
        res.status(400).json({ error: "invalid_body", details: e.flatten() });
        return;
      }
      logger.error(TAG, "patch failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/ai-prompts/:key/activate", requireAdmin, async (req: Request, res: Response) => {
    if (!requireSuperadmin(req, res)) return;
    try {
      await ensure();
      const body = activateBody.parse(req.body);
      const updated = await activateVersion(req.params.key, body.version);
      if (!updated) {
        res.status(404).json({ error: "version_not_found" });
        return;
      }
      res.json({ template: updated });
    } catch (e) {
      if (e instanceof z.ZodError) {
        res.status(400).json({ error: "invalid_body", details: e.flatten() });
        return;
      }
      logger.error(TAG, "activate failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/ai-prompts/:key/test", requireAdmin, async (req: Request, res: Response) => {
    if (!requireSuperadmin(req, res)) return;
    try {
      await ensure();
      const body = testBody.parse(req.body);
      let override = undefined;
      if (body.draft && body.draft.systemPrompt && body.draft.userPromptTemplate) {
        const active = await getActiveTemplate(req.params.key);
        override = {
          id: active?.id ?? "draft",
          key: req.params.key,
          version: (active?.version ?? 0) + 1,
          name: body.draft.name ?? "Utkast",
          description: body.draft.description ?? null,
          model: body.draft.model ?? active?.model ?? "gpt-4o-mini",
          systemPrompt: body.draft.systemPrompt,
          userPromptTemplate: body.draft.userPromptTemplate,
          temperature: body.draft.temperature ?? active?.temperature ?? 0.4,
          isActive: false,
          createdBy: null,
          createdAt: new Date(),
        } as Awaited<ReturnType<typeof getActiveTemplate>>;
      }
      const result = await runTemplate({
        key: req.params.key,
        variables: body.variables,
        expectJson: body.expectJson ?? true,
        overrideTemplate: override ?? undefined,
      });
      res.json({
        text: result.text,
        parsed: result.parsed,
        latencyMs: result.latencyMs,
        costOre: result.costOre,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
      });
    } catch (e) {
      if (e instanceof z.ZodError) {
        res.status(400).json({ error: "invalid_body", details: e.flatten() });
        return;
      }
      logger.error(TAG, "test failed", { e: String(e) });
      res.status(502).json({ error: "ai_call_failed", message: String(e instanceof Error ? e.message : e) });
    }
  });

  app.get("/api/admin/ai-prompts/:key/stats", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const days = Math.min(365, Math.max(1, Number.parseInt(String(req.query.days ?? "30"), 10) || 30));
      const stats = await getPromptStats(req.params.key, days);
      res.json({ key: req.params.key, days, stats });
    } catch (e) {
      logger.error(TAG, "stats failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });
}
