// Endepunkter for AI-copilot. Alle bak requireAdmin.
import type { Express, Request } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import type { UserRole } from "@shared/permissions";
import { logger } from "../logger";
import {
  CopilotError,
  dismissSuggestion,
  executeSuggestion,
  generateSuggestions,
  getHardLimits,
  getPendingSuggestions,
  listEffectivePolicy,
  listWhitelist,
  previewSuggestion,
  revertSuggestion,
  updatePolicy,
  REVERT_WINDOW_MS,
} from "../ai-copilot";

function ipFor(req: Request): string | null {
  return (
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    null
  );
}

const idSchema = z.string().min(8).max(64);
const revertBodySchema = z.object({ reversalToken: z.string().min(8).max(128) });
const executeBodySchema = z
  .object({
    overrides: z.record(z.unknown()).optional(),
  })
  .optional();

function statusFromError(e: CopilotError): number {
  switch (e.code) {
    case "not_found":
      return 404;
    case "forbidden_role":
      return 403;
    case "wrong_status":
    case "bad_token":
    case "window_expired":
    case "not_whitelisted":
      return 409;
    default:
      return 500;
  }
}

function roleFor(req: Request): UserRole | null {
  const r = req.session?.role;
  return (r as UserRole | undefined) ?? null;
}

export function registerAiCopilotRoutes(app: Express): void {
  app.get("/api/admin/ai-copilot/suggestions", requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "5"), 10) || 5, 1), 10);
      // Generer billig — duplikater hindres av unique-indexen.
      const result = await generateSuggestions();
      const suggestions = await getPendingSuggestions(limit);
      res.json({
        suggestions,
        generated: result.inserted,
        skipped: result.skipped,
        revertWindowMs: REVERT_WINDOW_MS,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ai-copilot", `list suggestions failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke hente AI-forslag" });
    }
  });

  app.get("/api/admin/ai-copilot/whitelist", requireAdmin, async (_req, res) => {
    res.json({ whitelist: listWhitelist(), limits: getHardLimits() });
  });

  app.get("/api/admin/ai-copilot/limits", requireAdmin, async (_req, res) => {
    res.json({ limits: getHardLimits(), revertWindowMs: REVERT_WINDOW_MS });
  });

  app.get("/api/admin/ai-copilot/policy", requireAdmin, async (_req, res) => {
    try {
      res.json({ policy: await listEffectivePolicy() });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ai-copilot", `policy get failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke hente policy" });
    }
  });

  app.put("/api/admin/ai-copilot/policy", requireAdmin, async (req, res) => {
    if (roleFor(req) !== "superadmin") {
      return res.status(403).json({ error: "Kun superadmin kan endre policy" });
    }
    const parse = z
      .object({
        policy: z.record(
          z.object({
            allowedRoles: z.array(z.enum(["superadmin", "admin"])).optional(),
            thresholds: z.record(z.number()).optional(),
          }),
        ),
      })
      .safeParse(req.body);
    if (!parse.success) return res.status(400).json({ error: "Ugyldig policy-body" });
    try {
      const updated = await updatePolicy(parse.data.policy);
      res.json({ policy: updated });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ai-copilot", `policy update failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke lagre policy" });
    }
  });

  app.post("/api/admin/ai-copilot/:id/execute", requireAdmin, async (req, res) => {
    const idParse = idSchema.safeParse(req.params.id);
    if (!idParse.success) return res.status(400).json({ error: "Ugyldig id" });
    const bodyParse = executeBodySchema.safeParse(req.body ?? {});
    if (!bodyParse.success) return res.status(400).json({ error: "Ugyldig body" });
    try {
      const adminUserId = req.session?.userId ?? "unknown";
      const out = await executeSuggestion({
        id: idParse.data,
        adminUserId,
        adminRole: roleFor(req),
        ipAddress: ipFor(req),
        overrides: bodyParse.data?.overrides,
      });
      res.json({
        suggestion: out.suggestion,
        reversalToken: out.reversalToken,
        message: out.message,
        revertableUntil: out.suggestion.executedAt
          ? new Date(out.suggestion.executedAt.getTime() + REVERT_WINDOW_MS).toISOString()
          : null,
      });
    } catch (e) {
      if (e instanceof CopilotError) {
        return res.status(statusFromError(e)).json({ error: e.message, code: e.code });
      }
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ai-copilot", `execute route failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke utføre forslaget" });
    }
  });

  app.post("/api/admin/ai-copilot/previews", requireAdmin, async (req, res) => {
    const parse = z
      .object({ ids: z.array(idSchema).min(1).max(20) })
      .safeParse(req.body ?? {});
    if (!parse.success) return res.status(400).json({ error: "Ugyldig body" });
    const previews: Record<string, { count: number; examples: string[]; warning?: string } | { error: string }> = {};
    await Promise.all(
      parse.data.ids.map(async (id) => {
        try {
          previews[id] = await previewSuggestion({ id, adminRole: roleFor(req) });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          previews[id] = { error: msg };
        }
      }),
    );
    res.json({ previews });
  });

  app.post("/api/admin/ai-copilot/:id/preview", requireAdmin, async (req, res) => {
    const idParse = idSchema.safeParse(req.params.id);
    if (!idParse.success) return res.status(400).json({ error: "Ugyldig id" });
    const bodyParse = executeBodySchema.safeParse(req.body ?? {});
    if (!bodyParse.success) return res.status(400).json({ error: "Ugyldig body" });
    try {
      const result = await previewSuggestion({
        id: idParse.data,
        adminRole: roleFor(req),
        overrides: bodyParse.data?.overrides,
      });
      res.json(result);
    } catch (e) {
      if (e instanceof CopilotError) {
        return res.status(statusFromError(e)).json({ error: e.message, code: e.code });
      }
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ai-copilot", `preview route failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke forhåndsvise forslaget" });
    }
  });

  app.post("/api/admin/ai-copilot/:id/dismiss", requireAdmin, async (req, res) => {
    const idParse = idSchema.safeParse(req.params.id);
    if (!idParse.success) return res.status(400).json({ error: "Ugyldig id" });
    try {
      const adminUserId = req.session?.userId ?? "unknown";
      const suggestion = await dismissSuggestion({
        id: idParse.data,
        adminUserId,
        adminRole: roleFor(req),
        ipAddress: ipFor(req),
      });
      res.json({ suggestion });
    } catch (e) {
      if (e instanceof CopilotError) {
        return res.status(statusFromError(e)).json({ error: e.message, code: e.code });
      }
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ai-copilot", `dismiss route failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke avvise forslaget" });
    }
  });

  app.post("/api/admin/ai-copilot/:id/revert", requireAdmin, async (req, res) => {
    const idParse = idSchema.safeParse(req.params.id);
    if (!idParse.success) return res.status(400).json({ error: "Ugyldig id" });
    const bodyParse = revertBodySchema.safeParse(req.body);
    if (!bodyParse.success) return res.status(400).json({ error: "Mangler reversalToken" });
    try {
      const adminUserId = req.session?.userId ?? "unknown";
      const out = await revertSuggestion({
        id: idParse.data,
        reversalToken: bodyParse.data.reversalToken,
        adminUserId,
        adminRole: roleFor(req),
        ipAddress: ipFor(req),
      });
      res.json({ suggestion: out.suggestion, message: out.message });
    } catch (e) {
      if (e instanceof CopilotError) {
        return res.status(statusFromError(e)).json({ error: e.message, code: e.code });
      }
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("ai-copilot", `revert route failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke reversere forslaget" });
    }
  });
}
