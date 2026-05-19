// Task #2303 — Admin-API for merchandising-regler, AI-synonymer,
// startpakker, indeks-katalog og co-purchase-rebuild.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  listRules,
  createRule,
  updateRule,
  deleteRule,
  type CreateRuleInput,
} from "../services/search/merchandising";
import {
  SYNONYM_STARTER_PACKS,
  installStarterPack,
  listInstalledPacks,
} from "../services/search/synonym-starter-packs";
import {
  listAiSuggestions,
  decideAiSuggestion,
  runSynonymAiSuggestionLoop,
} from "../services/search/synonym-ai-suggest";
import {
  rebuildProductIndex,
  getSearchIndexCatalog,
} from "../services/search/indexer";
import { rebuildCoPurchaseMatrix } from "../services/recommendations/co-purchase";
import {
  refreshProductEmbeddings,
  getEmbeddingsStatus,
} from "../services/recommendations/embeddings";

const TAG = "AdminSearchMerch";

const ruleSchema = z.object({
  frontId: z.string().nullable(),
  tenantId: z.string().nullable().optional(),
  queryNorm: z.string().min(1).max(256).transform((s) => s.trim().toLowerCase()),
  action: z.enum(["pin", "boost", "bury"]),
  productIds: z.array(z.string().min(1)).max(100),
  // Task #2499 — kategori-targeting (regelen gjelder alle produkter i
  // listede kategorier i tillegg til evt. produkt-IDer).
  categoryIds: z.array(z.string().min(1)).max(50).optional(),
  weight: z.number().min(0).max(10).optional(),
  priority: z.number().int().min(0).max(1_000_000).optional(),
  validFrom: z.string().datetime().nullable().optional(),
  validTo: z.string().datetime().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

function parseRuleBody(body: unknown): CreateRuleInput {
  const parsed = ruleSchema.parse(body);
  return {
    frontId: parsed.frontId,
    tenantId: parsed.tenantId ?? null,
    queryNorm: parsed.queryNorm,
    action: parsed.action,
    productIds: parsed.productIds,
    categoryIds: parsed.categoryIds ?? [],
    weight: parsed.weight,
    priority: parsed.priority,
    validFrom: parsed.validFrom ? new Date(parsed.validFrom) : null,
    validTo: parsed.validTo ? new Date(parsed.validTo) : null,
    note: parsed.note ?? null,
  };
}

export function registerAdminSearchMerchandisingRoutes(app: Express): void {
  // -------- Merchandising rules --------
  app.get("/api/admin/search/merchandising-rules", requireAdmin, async (req: Request, res: Response) => {
    try {
      const frontIdRaw = typeof req.query.frontId === "string" ? req.query.frontId : undefined;
      const queryNorm = typeof req.query.queryNorm === "string" ? req.query.queryNorm.trim().toLowerCase() : null;
      // Task #2499 — `frontId="all"` (eller helt utelatt) = ingen filter,
      // `frontId="null"` = kun globale regler, ellers konkret front-ID.
      let frontFilter: string | null | undefined;
      if (frontIdRaw === undefined || frontIdRaw === "all") frontFilter = undefined;
      else if (frontIdRaw === "" || frontIdRaw === "null") frontFilter = null;
      else frontFilter = frontIdRaw;
      const rules = await listRules({
        frontId: frontFilter,
        queryNorm: queryNorm || null,
      });
      res.json({ rules });
    } catch (err) {
      logger.warn(TAG, "list-rules feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/search/merchandising-rules", requireAdmin, async (req: Request, res: Response) => {
    try {
      const input = parseRuleBody(req.body);
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      const created = await createRule({ ...input, createdBy: userId });
      res.status(201).json({ rule: created });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "validation_failed", issues: err.issues });
        return;
      }
      logger.warn(TAG, "create-rule feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.patch("/api/admin/search/merchandising-rules/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const partial = ruleSchema.partial().parse(req.body);
      const updated = await updateRule(id, {
        ...partial,
        validFrom: partial.validFrom ? new Date(partial.validFrom) : partial.validFrom === null ? null : undefined,
        validTo: partial.validTo ? new Date(partial.validTo) : partial.validTo === null ? null : undefined,
        note: partial.note ?? undefined,
      } as Partial<CreateRuleInput>);
      if (!updated) { res.status(404).json({ error: "not_found" }); return; }
      res.json({ rule: updated });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "validation_failed", issues: err.issues });
        return;
      }
      logger.warn(TAG, "update-rule feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.delete("/api/admin/search/merchandising-rules/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const ok = await deleteRule(req.params.id);
      if (!ok) { res.status(404).json({ error: "not_found" }); return; }
      res.json({ ok: true });
    } catch (err) {
      logger.warn(TAG, "delete-rule feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // -------- Synonym starter packs --------
  app.get("/api/admin/search/synonym-packs", requireAdmin, async (_req: Request, res: Response) => {
    res.json({
      packs: Object.values(SYNONYM_STARTER_PACKS).map((p) => ({
        key: p.key,
        label: p.label,
        description: p.description,
        groupCount: p.groups.length,
      })),
    });
  });

  app.post("/api/admin/search/synonym-packs/install", requireAdmin, async (req: Request, res: Response) => {
    const schema = z.object({
      packKey: z.string().min(1),
      tenantId: z.string().min(1).optional(),
      locale: z.string().min(2).max(10).optional(),
      frontId: z.string().nullable().optional(),
    });
    try {
      const parsed = schema.parse(req.body ?? {});
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      const tenantId = parsed.tenantId ?? req.tenantContext?.tenantId ?? null;
      if (!tenantId) { res.status(400).json({ error: "tenant_required" }); return; }
      const result = await installStarterPack({
        tenantId,
        packKey: parsed.packKey,
        locale: parsed.locale,
        frontId: parsed.frontId ?? null,
        createdBy: userId,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "validation_failed", issues: err.issues });
        return;
      }
      logger.warn(TAG, "install-pack feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error", message: String(err) });
    }
  });

  app.get("/api/admin/search/synonym-packs/installed", requireAdmin, async (req: Request, res: Response) => {
    const tenantId = (typeof req.query.tenantId === "string" && req.query.tenantId)
      || req.tenantContext?.tenantId
      || "";
    if (!tenantId) { res.status(400).json({ error: "tenant_required" }); return; }
    res.json({ installed: await listInstalledPacks(tenantId) });
  });

  // -------- AI synonym suggestions --------
  app.get("/api/admin/search/synonym-ai-suggestions", requireAdmin, async (req: Request, res: Response) => {
    const status = req.query.status as "pending" | "approved" | "rejected" | undefined;
    const frontId = typeof req.query.frontId === "string" ? req.query.frontId : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    try {
      res.json({ suggestions: await listAiSuggestions({ status, frontId, limit }) });
    } catch (err) {
      logger.warn(TAG, "list-ai-suggestions feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/search/synonym-ai-suggestions/run", requireAdmin, async (req: Request, res: Response) => {
    try {
      const body = z.object({
        frontId: z.string().nullable().optional(),
        tenantId: z.string().nullable().optional(),
        maxQueries: z.number().int().min(1).max(50).optional(),
      }).parse(req.body ?? {});
      const result = await runSynonymAiSuggestionLoop(body);
      res.json(result);
    } catch (err) {
      logger.warn(TAG, "run-ai-suggestions feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error", message: String(err) });
    }
  });

  app.post("/api/admin/search/synonym-ai-suggestions/:id/decide", requireAdmin, async (req: Request, res: Response) => {
    try {
      const decision = z.object({ decision: z.enum(["approved", "rejected"]) }).parse(req.body).decision;
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      const r = await decideAiSuggestion({ id: req.params.id, decision, decidedBy: userId });
      if (!r.ok) { res.status(404).json({ error: "not_found" }); return; }
      res.json(r);
    } catch (err) {
      logger.warn(TAG, "decide-ai-suggestion feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // -------- Search index catalog --------
  app.get("/api/admin/search/indexes", requireAdmin, async (_req: Request, res: Response) => {
    try {
      res.json({ indexes: await getSearchIndexCatalog() });
    } catch (err) {
      logger.warn(TAG, "list-indexes feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/search/indexes/rebuild", requireAdmin, async (req: Request, res: Response) => {
    try {
      const tenantId = typeof req.body?.tenantId === "string" ? req.body.tenantId : null;
      const result = await rebuildProductIndex(tenantId);
      res.json(result);
    } catch (err) {
      logger.warn(TAG, "rebuild-index feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error", message: String(err) });
    }
  });

  // -------- Recommendations: co-purchase + embeddings --------
  app.post("/api/admin/recommendations/co-purchase/rebuild", requireAdmin, async (_req: Request, res: Response) => {
    try {
      res.json(await rebuildCoPurchaseMatrix());
    } catch (err) {
      logger.warn(TAG, "co-purchase-rebuild feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error", message: String(err) });
    }
  });

  app.get("/api/admin/recommendations/embeddings/status", requireAdmin, async (_req: Request, res: Response) => {
    try {
      res.json(await getEmbeddingsStatus());
    } catch (err) {
      logger.warn(TAG, "embeddings-status feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/recommendations/embeddings/refresh", requireAdmin, async (req: Request, res: Response) => {
    try {
      const limit = req.body?.limit ? Number(req.body.limit) : 200;
      const force = req.body?.force === true;
      const r = await refreshProductEmbeddings({ limit, force });
      res.json(r);
    } catch (err) {
      logger.warn(TAG, "embeddings-refresh feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error", message: String(err) });
    }
  });
}
