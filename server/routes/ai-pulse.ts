// Task #612 — AI-pulsen / Insights-motor (Bolk 6).
//
// Tynne route-handlers som er klientens API mot insights-engine.
// Caching og signal-evaluering ligger i tjeneste-laget; her gjør vi
// kun input-validering, autorisasjon og response-mapping.
//
// Endepunkter (alle krever requireAdmin):
//   GET  /api/admin/ai-pulse/today           — dagens insight (oppretter hvis mangler)
//   POST /api/admin/ai-pulse/regenerate      — tving frisk generering (debug/cron)
//   POST /api/admin/ai-pulse/:id/skip        — bruker hoppet over
//   POST /api/admin/ai-pulse/:id/act         — bruker klikket primær-handling
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  getOrCreateTodaysInsight,
  regenerateInsight,
  markInsightShown,
  markInsightSkipped,
  markInsightActed,
  listInsightHistory,
} from "../services/insights-engine";
import {
  describeInsightThresholds,
  setInsightThresholds,
  validateThresholdsPartial,
} from "../services/insights-thresholds";

const idSchema = z.string().min(8).max(64);

function frontIdFromRequest(req: Request): string | null {
  // Admin-kontekst: vi følger samme kontrakt som resten av admin-API:et —
  // session-frontId vinner. front-middleware har allerede satt req.front
  // basert på dette, men vi bruker session direkte for å være eksplisitte.
  const sess = (req.session as { frontId?: string } | undefined)?.frontId ?? null;
  if (sess) return sess;
  return req.front?.front?.id ?? null;
}

function serializeInsight(insight: import("@shared/schema").AiPulseInsight) {
  return {
    id: insight.id,
    dateKey: insight.dateKey,
    signalType: insight.signalType,
    signalScore: insight.signalScore,
    severity: insight.severity,
    title: insight.title,
    message: insight.message,
    actionLabel: insight.actionLabel,
    actionTab: insight.actionTab,
    actionHub: insight.actionHub,
    status: insight.status,
    createdAt: insight.createdAt,
    shownAt: insight.shownAt,
    skippedAt: insight.skippedAt,
    actedAt: insight.actedAt,
    llmFallbackUsed: insight.llmFallbackUsed,
  };
}

export function registerAiPulseRoutes(app: Express): void {
  app.get("/api/admin/ai-pulse/today", requireAdmin, async (req: Request, res: Response) => {
    try {
      const frontId = frontIdFromRequest(req);
      const result = await getOrCreateTodaysInsight(frontId);
      // Markér som "vist" beste-effort — feil her skal ikke krasje GET.
      // Bruker samme frontId som ownership-skop slik at admin ikke kan
      // logge "shown" mot en annen fronts insight.
      let shownInsight = result.insight;
      try {
        const shown = await markInsightShown(result.insight.id, frontId);
        if (shown) shownInsight = shown;
      } catch { /* ignore */ }
      res.json({
        insight: serializeInsight(shownInsight),
        fromCache: result.fromCache,
      });
    } catch (err) {
      logger.error("ai-pulse", "GET /today failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente AI-pulsen" });
    }
  });

  // Task #619 — Historikk: nyeste anbefalinger for fronten med valgfri
  // status-filter. Brukes av "Historikk"-popoveren i PulseToppen 1C så
  // admin kan se hva motoren har foreslått tidligere og hva man gjorde
  // med det. Skoper på samme frontId som /today så listen er konsistent
  // med dagens anbefaling.
  app.get("/api/admin/ai-pulse/history", requireAdmin, async (req: Request, res: Response) => {
    try {
      const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : 30;
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(Math.floor(limitRaw), 100)) : 30;
      const statusRaw = typeof req.query.status === "string" ? req.query.status : null;
      const status = statusRaw === "acted" || statusRaw === "skipped" || statusRaw === "shown" || statusRaw === "pending"
        ? statusRaw
        : null;
      const frontId = frontIdFromRequest(req);
      const items = await listInsightHistory(frontId, { limit, status });
      res.json({ items: items.map(serializeInsight) });
    } catch (err) {
      logger.error("ai-pulse", "GET /history failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente historikk" });
    }
  });

  // Task #1280 — GET/PUT terskel-konfig per front. Skoper på samme
  // frontIdFromRequest som /today så admin justerer tersklene som
  // gjelder for sin aktive front.
  app.get("/api/admin/ai-pulse/thresholds", requireAdmin, async (req: Request, res: Response) => {
    try {
      const frontId = frontIdFromRequest(req);
      const resolved = await describeInsightThresholds(frontId);
      res.json(resolved);
    } catch (err) {
      logger.error("ai-pulse", "GET /thresholds failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente terskler" });
    }
  });

  app.put("/api/admin/ai-pulse/thresholds", requireAdmin, async (req: Request, res: Response) => {
    try {
      const frontId = frontIdFromRequest(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const actorId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      // `{ reset: true }` nullstiller alle overstyringer for fronten;
      // ellers validerer vi tidlig så caller får en pen 400 i stedet for 500.
      let payload: Parameters<typeof setInsightThresholds>[1];
      if (body && body.reset === true) {
        payload = { reset: true };
      } else {
        try {
          payload = validateThresholdsPartial(body);
        } catch (err) {
          return res.status(400).json({ error: String((err as Error).message) });
        }
      }
      const values = await setInsightThresholds(frontId, payload, actorId);
      const resolved = await describeInsightThresholds(frontId);
      res.json({ values, ...resolved });
    } catch (err) {
      logger.error("ai-pulse", "PUT /thresholds failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke lagre terskler" });
    }
  });

  app.post("/api/admin/ai-pulse/regenerate", requireAdmin, async (req: Request, res: Response) => {
    try {
      const frontId = frontIdFromRequest(req);
      const result = await regenerateInsight(frontId);
      res.json({
        insight: serializeInsight(result.insight),
        fromCache: false,
      });
    } catch (err) {
      logger.error("ai-pulse", "POST /regenerate failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke generere ny AI-puls" });
    }
  });

  app.post("/api/admin/ai-pulse/:id/skip", requireAdmin, async (req: Request, res: Response) => {
    try {
      const id = idSchema.parse(req.params.id);
      const frontId = frontIdFromRequest(req);
      // Skoper på (id, frontId) for å hindre at admin i én front-kontekst
      // muterer status på en annen fronts insight.
      const updated = await markInsightSkipped(id, frontId);
      if (!updated) return res.status(404).json({ error: "Innsikt ikke funnet" });
      res.json({ insight: serializeInsight(updated) });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig id" });
      }
      logger.error("ai-pulse", "POST /skip failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hoppe over anbefaling" });
    }
  });

  app.post("/api/admin/ai-pulse/:id/act", requireAdmin, async (req: Request, res: Response) => {
    try {
      const id = idSchema.parse(req.params.id);
      const frontId = frontIdFromRequest(req);
      const updated = await markInsightActed(id, frontId);
      if (!updated) return res.status(404).json({ error: "Innsikt ikke funnet" });
      res.json({ insight: serializeInsight(updated) });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig id" });
      }
      logger.error("ai-pulse", "POST /act failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke registrere handling" });
    }
  });
}
