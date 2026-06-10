// Admin-API for undersøkelser:
//   GET    /api/admin/surveys                 → liste
//   POST   /api/admin/surveys                 → opprett (draft)
//   GET    /api/admin/surveys/:id             → med versjoner + checklist
//   PUT    /api/admin/surveys/:id             → oppdater metadata + draft-graf
//   POST   /api/admin/surveys/:id/publish     → ny immutable versjon
//   POST   /api/admin/surveys/:id/invitations → opprett invitasjon(er)
//   GET    /api/admin/surveys/:id/responses   → liste svar
//
// Pre-publish-checklist håndheves: alle 4 boksene må være krysset av FØR
// vi tillater publish. Front-eierskap håndheves på hver rute via
// userCanAccessFront — ingen cross-front-tilgang ved kjent id.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { eq, and, desc, asc } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin, userCanAccessFront } from "../auth";
import {
  surveys,
  surveyVersions,
  surveyInvitations,
  surveyResponses,
  surveyChecklist,
  surveySubjectVariant,
  surveySubjectVariantAudit,
  type SurveySubjectVariant,
} from "@shared/schema";
import { sql as dsql } from "drizzle-orm";
import { ensureSurveyTables } from "../services/surveys-ensure";
import { createSurveyToken } from "../services/survey-token";
import { validateSurveyGraph, parseSurveyGraph } from "../services/surveys-graph";
import { isFrontFeatureEnabled } from "../services/front-features";
import {
  suggestQuestions,
  suggestFlow,
  improveFlow,
} from "../services/survey-ai-assistant";
import {
  computeSurveyInsights,
  buildSurveyInsightsCsv,
  computeSurveyTrend,
  type SurveyTrendWindow,
} from "../services/survey-insights-service";

const TAG = "AdminSurveys";

interface SessionShape { isAdmin?: boolean; role?: string; frontId?: string | null; userId?: string }

function frontOf(req: Request): string | null {
  const session = (req as Request & { session?: SessionShape }).session ?? {};
  return session.frontId ?? null;
}

async function loadOwnedSurvey(req: Request, res: Response, id: string) {
  const [survey] = await db.select().from(surveys).where(eq(surveys.id, id));
  if (!survey) {
    res.status(404).json({ error: "not_found" });
    return null;
  }
  if (!userCanAccessFront(req, survey.frontId)) {
    res.status(403).json({ error: "forbidden" });
    return null;
  }
  return survey;
}

async function ensureFeatureEnabled(req: Request, res: Response, frontId: string | null): Promise<boolean> {
  if (!frontId) return true;
  try {
    const enabled = await isFrontFeatureEnabled(frontId, "survey_builder");
    if (!enabled) {
      res.status(403).json({ error: "feature_disabled" });
      return false;
    }
  } catch {
    // ved feil — vær restriktiv (modulen er bak feature-flagg)
    res.status(503).json({ error: "feature_check_failed" });
    return false;
  }
  return true;
}

const createSurveyBody = z.object({
  slug: z.string().min(1).max(120).regex(/^[a-z0-9-]+$/, "kun a-z, 0-9 og bindestrek"),
  title: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
});

const updateSurveyBody = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(1000).nullable().optional(),
  draftGraph: z.unknown().optional(),
  draftChecklist: z.unknown().optional(),
});

const publishBody = z.object({
  graph: z.unknown(),
  checklist: surveyChecklist,
});

const invitationsBody = z.object({
  recipients: z.array(z.object({
    email: z.string().email().max(200).optional(),
    phone: z.string().min(4).max(32).optional(),
    customerId: z.string().max(80).optional(),
    productId: z.string().max(80).optional(),
  })).min(1).max(500),
  expiresInDays: z.number().int().min(1).max(60).default(14),
  productId: z.string().max(80).optional(),
});

export function registerAdminSurveysRoutes(app: Express): void {
  let ensured = false;
  async function ensure() {
    if (ensured) return;
    await ensureSurveyTables();
    ensured = true;
  }

  app.get("/api/admin/surveys", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const frontId = frontOf(req);
      if (!await ensureFeatureEnabled(req, res, frontId)) return;
      const rows = frontId
        ? await db.select().from(surveys).where(eq(surveys.frontId, frontId)).orderBy(desc(surveys.updatedAt))
        : await db.select().from(surveys).orderBy(desc(surveys.updatedAt));
      res.json({ surveys: rows });
    } catch (e) {
      logger.error(TAG, "list failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/surveys", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const frontId = frontOf(req);
      if (!frontId) return res.status(400).json({ error: "missing_front" });
      if (!await ensureFeatureEnabled(req, res, frontId)) return;
      const body = createSurveyBody.parse(req.body);
      const session = (req as Request & { session?: SessionShape }).session ?? {};
      const [row] = await db.insert(surveys).values({
        frontId,
        slug: body.slug,
        title: body.title,
        description: body.description ?? null,
        createdBy: session.userId ?? null,
      }).returning();
      res.json({ survey: row });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "create failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get("/api/admin/surveys/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const versions = await db.select().from(surveyVersions)
        .where(eq(surveyVersions.surveyId, survey.id))
        .orderBy(asc(surveyVersions.version));
      res.json({ survey, versions });
    } catch (e) {
      logger.error(TAG, "get failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.put("/api/admin/surveys/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const body = updateSurveyBody.parse(req.body);
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (body.title !== undefined) patch.title = body.title;
      if (body.description !== undefined) patch.description = body.description;
      if (body.draftGraph !== undefined) {
        const parsed = parseSurveyGraph(body.draftGraph);
        const checklist = body.draftChecklist ? surveyChecklist.partial().parse(body.draftChecklist) : {};
        const [existingDraft] = await db.select().from(surveyVersions)
          .where(and(eq(surveyVersions.surveyId, survey.id), eq(surveyVersions.version, 0)));
        if (existingDraft) {
          await db.update(surveyVersions)
            .set({ graphJson: parsed, checklistJson: checklist })
            .where(eq(surveyVersions.id, existingDraft.id));
        } else {
          await db.insert(surveyVersions).values({
            surveyId: survey.id, version: 0, graphJson: parsed, checklistJson: checklist,
          });
        }
      }
      const [row] = await db.update(surveys).set(patch).where(eq(surveys.id, survey.id)).returning();
      res.json({ survey: row });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "update failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/surveys/:id/publish", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const body = publishBody.parse(req.body);
      const checklist = body.checklist;
      if (!checklist.consentText || !checklist.rewardUnder1000 || !checklist.ageGate18 || !checklist.termsPage) {
        return res.status(400).json({ error: "checklist_incomplete" });
      }
      const graph = parseSurveyGraph(body.graph);
      const validation = validateSurveyGraph(graph);
      if (!validation.ok) {
        return res.status(400).json({ error: "graph_invalid", issues: validation.issues });
      }
      const versions = await db.select().from(surveyVersions)
        .where(eq(surveyVersions.surveyId, survey.id))
        .orderBy(desc(surveyVersions.version));
      const nextVersion = Math.max(0, ...versions.map((v) => v.version)) + 1;
      const session = (req as Request & { session?: SessionShape }).session ?? {};
      const [version] = await db.insert(surveyVersions).values({
        surveyId: survey.id,
        version: nextVersion,
        graphJson: graph,
        checklistJson: checklist,
        publishedAt: new Date(),
        publishedBy: session.userId ?? null,
      }).returning();
      const [updated] = await db.update(surveys).set({
        status: "published", currentVersionId: version.id, updatedAt: new Date(),
      }).where(eq(surveys.id, survey.id)).returning();
      res.json({ survey: updated, version });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "publish failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.post("/api/admin/surveys/:id/invitations", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const body = invitationsBody.parse(req.body);
      if (!survey.currentVersionId) return res.status(400).json({ error: "not_published" });
      const expiresAt = new Date(Date.now() + body.expiresInDays * 86400_000);
      // Task #846 — A/B-emnefelt: velg variant deterministisk per mottaker.
      const { pickSubjectVariant } = await import("../services/survey-subject-variants");
      const rows = body.recipients.map((r) => {
        const { tokenId } = createSurveyToken();
        const recipientKey = `${survey.id}:${r.email ?? r.phone ?? r.customerId ?? tokenId}`;
        const variant = pickSubjectVariant({
          surveyConfig: (survey as { config?: unknown }).config ?? null,
          recipientKey,
        });
        return {
          surveyId: survey.id,
          versionId: survey.currentVersionId!,
          frontId: survey.frontId,
          tokenId,
          customerEmail: r.email ?? null,
          customerPhone: r.phone ?? null,
          customerId: r.customerId ?? null,
          productId: r.productId ?? body.productId ?? null,
          status: "pending",
          subjectVariantKey: variant.key,
          expiresAt,
        };
      });
      const inserted = await db.insert(surveyInvitations).values(rows).returning();
      res.json({ invitations: inserted, count: inserted.length });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "invitations failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get("/api/admin/surveys/:id/responses", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const rows = await db.select().from(surveyResponses)
        .where(eq(surveyResponses.surveyId, survey.id))
        .orderBy(desc(surveyResponses.completedAt));
      res.json({ responses: rows });
    } catch (e) {
      logger.error(TAG, "responses failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #851 — Tilfredshets-undersøkelses-innsikt: NPS, snitt per
  // kategori, fritekst-feed med sentiment-merker og konvertering på
  // tilbudene (300 / 500 / 5000 kr). Eksport til CSV for nedlasting.
  app.get("/api/admin/surveys/:id/insights", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const insights = await computeSurveyInsights(survey);
      res.json(insights);
    } catch (e) {
      logger.error(TAG, "insights failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #855 — NPS- og snitt-trend over tid (uke/måned-bøtter).
  // Vindu = "4w" (siste 4 uker, ukentlig) | "3m" (siste 3 mnd, ukentlig)
  // | "12m" (siste 12 mnd, månedlig). Default 3m.
  app.get("/api/admin/surveys/:id/insights/trend", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const raw = String(req.query.window ?? "3m");
      const window: SurveyTrendWindow = raw === "4w" || raw === "12m" ? raw : "3m";
      // Task #1358 — Valgfri `questionId` filtrerer trenden ned til ett
      // spørsmål/kategori. "alle" / tom verdi gir samlet trend som før.
      const qidRaw = typeof req.query.questionId === "string" ? req.query.questionId.trim() : "";
      const questionId = qidRaw && qidRaw !== "alle" ? qidRaw : undefined;
      const trend = await computeSurveyTrend(survey, window, questionId);
      res.json(trend);
    } catch (e) {
      logger.error(TAG, "insights trend failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get("/api/admin/surveys/:id/insights.csv", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const csv = await buildSurveyInsightsCsv(survey);
      const fileName = `tilfredshet-${survey.slug || survey.id}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
      res.send(csv);
    } catch (e) {
      logger.error(TAG, "insights csv failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #857 — Eier kan se / sette A/B-emnefelt-varianter direkte fra
  // admin (uten utvikler). Konfigen lagres på `surveys.config.subjectVariants`
  // og brukes både av invitations-handleren her og av Vita-Pura-trigger-en.
  // Variants beholdes (også deaktiverte) for at A/B-rapporten skal kunne
  // vise historikk. `pickSubjectVariant` filtrerer ut deaktiverte før
  // bucketing — så å sette enabled=false stopper nye utsendinger umiddelbart.
  app.get("/api/admin/surveys/:id/subject-variants", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      // Normaliser via parseSubjectVariants slik at evt. gamle/ufullstendige
      // rader får default-felt (særlig `enabled=true` for legacy konfig)
      // før de sendes til admin-UIet.
      const { parseSubjectVariants } = await import("../services/survey-subject-variants");
      const variants = parseSubjectVariants((survey as { config?: unknown }).config ?? null);
      res.json({ subjectVariants: variants });
    } catch (e) {
      logger.error(TAG, "subject-variants get failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  const subjectVariantsBody = z.object({
    subjectVariants: z.array(surveySubjectVariant).max(20),
  });
  app.put("/api/admin/surveys/:id/subject-variants", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const body = subjectVariantsBody.parse(req.body);
      // Krev at alle key-er er unike og at minst én aktiv variant har
      // vekt > 0 (ellers vil ingen invitasjoner sendes ut).
      const keys = body.subjectVariants.map((v) => v.key);
      if (new Set(keys).size !== keys.length) {
        return res.status(400).json({ error: "duplicate_keys" });
      }
      const totalActiveWeight = body.subjectVariants
        .filter((v) => v.enabled)
        .reduce((a, v) => a + v.weight, 0);
      if (body.subjectVariants.length > 0 && totalActiveWeight <= 0) {
        return res.status(400).json({ error: "no_active_weight" });
      }
      const existingConfig = ((survey as { config?: unknown }).config ?? {}) as Record<string, unknown>;
      const { parseSubjectVariants } = await import("../services/survey-subject-variants");
      const beforeVariants = parseSubjectVariants(existingConfig);
      const nextConfig = { ...existingConfig, subjectVariants: body.subjectVariants };
      const diff = diffSubjectVariants(beforeVariants, body.subjectVariants);
      const hasChange =
        diff.added.length + diff.removed.length + diff.changed.length > 0;
      const session = (req as Request & { session?: SessionShape }).session ?? {};
      // Task #867 — config-update + audit-insert i samme transaksjon, så
      // vi aldri ender opp med en endring uten audit-rad (eller omvendt).
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(surveys)
          .set({ config: nextConfig, updatedAt: new Date() })
          .where(eq(surveys.id, survey.id))
          .returning();
        if (hasChange) {
          await tx.insert(surveySubjectVariantAudit).values({
            surveyId: survey.id,
            frontId: survey.frontId,
            actorId: session.userId ?? null,
            actorName: (session as { userName?: string }).userName ?? null,
            beforeJson: beforeVariants,
            afterJson: body.subjectVariants,
            diffJson: diff,
          });
        }
        return row;
      });
      res.json({
        subjectVariants: ((updated as { config?: { subjectVariants?: unknown[] } }).config?.subjectVariants) ?? [],
      });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid", issues: e.issues });
      logger.error(TAG, "subject-variants put failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #867 — Hent audit-trail for endringer i subject-variants.
  app.get("/api/admin/surveys/:id/subject-variants/audit", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const limitRaw = Number(req.query.limit ?? 50);
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, Math.trunc(limitRaw))) : 50;
      const rows = await db
        .select()
        .from(surveySubjectVariantAudit)
        .where(eq(surveySubjectVariantAudit.surveyId, survey.id))
        .orderBy(desc(surveySubjectVariantAudit.createdAt))
        .limit(limit);
      res.json({
        events: rows.map((r) => ({
          id: r.id,
          createdAt: (r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt as unknown as string)).toISOString(),
          actorId: r.actorId,
          actorName: r.actorName,
          before: r.beforeJson,
          after: r.afterJson,
          diff: r.diffJson,
        })),
      });
    } catch (e) {
      logger.error(TAG, "subject-variants audit get failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  app.get("/api/admin/surveys/:id/invitations", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const survey = await loadOwnedSurvey(req, res, req.params.id);
      if (!survey) return;
      if (!await ensureFeatureEnabled(req, res, survey.frontId)) return;
      const rows = await db.select().from(surveyInvitations)
        .where(eq(surveyInvitations.surveyId, survey.id))
        .orderBy(desc(surveyInvitations.createdAt));
      res.json({ invitations: rows });
    } catch (e) {
      logger.error(TAG, "list invitations failed", { e: String(e) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #843 — AI-assistent (3 knapper i byggeren).
  // Krever både `survey_builder` OG `survey_ai_assistant` for fronten.
  async function ensureAiEnabled(req: Request, res: Response, frontId: string | null): Promise<boolean> {
    if (!await ensureFeatureEnabled(req, res, frontId)) return false;
    if (!frontId) return true;
    try {
      const enabled = await isFrontFeatureEnabled(frontId, "survey_ai_assistant");
      if (!enabled) {
        res.status(403).json({ error: "ai_assistant_disabled" });
        return false;
      }
    } catch {
      res.status(503).json({ error: "feature_check_failed" });
      return false;
    }
    return true;
  }

  const aiSuggestQuestionsBody = z.object({
    productCategory: z.string().min(1).max(120),
    extraPrompt: z.string().max(1000).nullable().optional(),
  });
  app.post("/api/admin/surveys/ai/suggest-questions", requireAdmin, async (req: Request, res: Response) => {
    try {
      const frontId = frontOf(req);
      if (!await ensureAiEnabled(req, res, frontId)) return;
      const body = aiSuggestQuestionsBody.parse(req.body);
      const result = await suggestQuestions(body.productCategory, body.extraPrompt ?? null, frontId);
      res.json(result);
    } catch (e) {
      if (e instanceof z.ZodError) { res.status(400).json({ error: "invalid_body", details: e.flatten() }); return; }
      logger.error(TAG, "ai suggest-questions failed", { e: String(e) });
      res.status(502).json({ error: "ai_call_failed", message: String(e instanceof Error ? e.message : e) });
    }
  });

  const aiSuggestFlowBody = z.object({
    goalDescription: z.string().min(4).max(2000),
    frontName: z.string().max(120).optional(),
  });
  app.post("/api/admin/surveys/ai/suggest-flow", requireAdmin, async (req: Request, res: Response) => {
    try {
      const frontId = frontOf(req);
      if (!await ensureAiEnabled(req, res, frontId)) return;
      const body = aiSuggestFlowBody.parse(req.body);
      const result = await suggestFlow(body.goalDescription, body.frontName ?? "", frontId);
      res.json(result);
    } catch (e) {
      if (e instanceof z.ZodError) { res.status(400).json({ error: "invalid_body", details: e.flatten() }); return; }
      logger.error(TAG, "ai suggest-flow failed", { e: String(e) });
      res.status(502).json({ error: "ai_call_failed", message: String(e instanceof Error ? e.message : e) });
    }
  });

  const aiImproveFlowBody = z.object({
    graph: z.unknown(),
    focusArea: z.string().max(500).nullable().optional(),
  });
  app.post("/api/admin/surveys/ai/improve-flow", requireAdmin, async (req: Request, res: Response) => {
    try {
      const frontId = frontOf(req);
      if (!await ensureAiEnabled(req, res, frontId)) return;
      const body = aiImproveFlowBody.parse(req.body);
      const result = await improveFlow(body.graph, body.focusArea ?? null, frontId);
      res.json(result);
    } catch (e) {
      if (e instanceof z.ZodError) { res.status(400).json({ error: "invalid_body", details: e.flatten() }); return; }
      logger.error(TAG, "ai improve-flow failed", { e: String(e) });
      res.status(502).json({ error: "ai_call_failed", message: String(e instanceof Error ? e.message : e) });
    }
  });

  // Task #852 — Ditt Selskap tilfredshets-undersøkelse: per-uke status
  // (invitasjoner sendt, påminnelser sendt, svar inn, før/etter
  // påminnelse). Brukes av admin-siden Marked → Undersøkelses-status.
  app.get("/api/admin/surveys/satisfaction-stats", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensure();
      const sessionFrontId = frontOf(req);
      const windowWeeksRaw = Number(req.query.windowWeeks ?? 8);
      const windowWeeks = Number.isFinite(windowWeeksRaw)
        ? Math.max(1, Math.min(52, Math.trunc(windowWeeksRaw)))
        : 8;
      const slug = String(req.query.slug ?? "tilfredshets-undersokelse-2026");
      const frontIdOverrideRaw = req.query.frontId;
      const frontIdOverride =
        typeof frontIdOverrideRaw === "string" && frontIdOverrideRaw.trim() !== ""
          ? frontIdOverrideRaw.trim()
          : null;
      // Override only allowed if user can access that front. Ellers fall
      // tilbake til session-fronten (eller global for superadmin).
      if (frontIdOverride && !userCanAccessFront(req, frontIdOverride)) {
        res.status(403).json({ error: "forbidden_front" });
        return;
      }
      const frontId = frontIdOverride ?? sessionFrontId;

      const surveyRows = await db.select().from(surveys).where(eq(surveys.slug, slug));
      const accessible = surveyRows.filter((s) => userCanAccessFront(req, s.frontId));
      const scoped = frontId ? accessible.filter((s) => s.frontId === frontId) : accessible;

      if (scoped.length === 0) {
        res.json({
          slug,
          frontId,
          windowWeeks,
          weeks: [],
          totals: {
            invitations: 0,
            reminders: 0,
            responses: 0,
            responsesBeforeReminder: 0,
            responsesAfterReminder: 0,
            responseRate: 0,
            reminderRate: 0,
          },
        });
        return;
      }

      const surveyIds = scoped.map((s) => s.id);

      // Per-uke aggregat. Bruker date_trunc('week', sent_at) (ISO-uke,
      // mandag) i tidssone Europe/Oslo for konsistens med UI.
      const aggSql = dsql<{
        week_start: Date;
        invitations: string;
        reminders: string;
        responses: string;
        responses_before_reminder: string;
        responses_after_reminder: string;
      }>`
        select
          date_trunc('week', (${surveyInvitations.sentAt} at time zone 'Europe/Oslo'))::date as week_start,
          count(*)::text as invitations,
          count(*) filter (where ${surveyInvitations.reminderSentAt} is not null)::text as reminders,
          count(*) filter (where ${surveyInvitations.answeredAt} is not null)::text as responses,
          count(*) filter (
            where ${surveyInvitations.answeredAt} is not null
              and (${surveyInvitations.reminderSentAt} is null
                   or ${surveyInvitations.answeredAt} < ${surveyInvitations.reminderSentAt})
          )::text as responses_before_reminder,
          count(*) filter (
            where ${surveyInvitations.answeredAt} is not null
              and ${surveyInvitations.reminderSentAt} is not null
              and ${surveyInvitations.answeredAt} >= ${surveyInvitations.reminderSentAt}
          )::text as responses_after_reminder
        from ${surveyInvitations}
        where ${surveyInvitations.surveyId} in (${dsql.join(surveyIds.map((id) => dsql`${id}`), dsql`, `)})
          and ${surveyInvitations.sentAt} is not null
          and ${surveyInvitations.sentAt} >= now() - (${windowWeeks}::int * interval '7 days')
        group by 1
        order by 1 desc
      `;
      const result = await db.execute(aggSql);
      const rows = (result as unknown as { rows?: Array<Record<string, unknown>> }).rows
        ?? (result as unknown as Array<Record<string, unknown>>);

      const weeks = (rows ?? []).map((r) => {
        const ws = r.week_start instanceof Date ? r.week_start : new Date(String(r.week_start));
        const invitations = Number(r.invitations ?? 0);
        const reminders = Number(r.reminders ?? 0);
        const responses = Number(r.responses ?? 0);
        const before = Number(r.responses_before_reminder ?? 0);
        const after = Number(r.responses_after_reminder ?? 0);
        return {
          weekStart: ws.toISOString().slice(0, 10),
          isoWeek: isoWeekLabel(ws),
          invitations,
          reminders,
          responses,
          responsesBeforeReminder: before,
          responsesAfterReminder: after,
          responseRate: invitations > 0 ? responses / invitations : 0,
          reminderRate: invitations > 0 ? reminders / invitations : 0,
        };
      });

      const totals = weeks.reduce(
        (acc, w) => {
          acc.invitations += w.invitations;
          acc.reminders += w.reminders;
          acc.responses += w.responses;
          acc.responsesBeforeReminder += w.responsesBeforeReminder;
          acc.responsesAfterReminder += w.responsesAfterReminder;
          return acc;
        },
        { invitations: 0, reminders: 0, responses: 0, responsesBeforeReminder: 0, responsesAfterReminder: 0 },
      );
      const responseRate = totals.invitations > 0 ? totals.responses / totals.invitations : 0;
      const reminderRate = totals.invitations > 0 ? totals.reminders / totals.invitations : 0;

      res.json({
        slug,
        frontId,
        windowWeeks,
        weeks,
        totals: { ...totals, responseRate, reminderRate },
      });
    } catch (e) {
      logger.error(TAG, "satisfaction-stats failed", { e: String(e) });
      res.status(500).json({ error: "internal_error", message: String(e instanceof Error ? e.message : e) });
    }
  });
}

// Task #867 — kompakt diff mellom to subject-variants-snapshots.
function diffSubjectVariants(
  before: SurveySubjectVariant[],
  after: SurveySubjectVariant[],
): {
  added: SurveySubjectVariant[];
  removed: SurveySubjectVariant[];
  changed: Array<{
    key: string;
    fields: string[];
    before: SurveySubjectVariant;
    after: SurveySubjectVariant;
  }>;
} {
  const beforeMap = new Map(before.map((v) => [v.key, v]));
  const afterMap = new Map(after.map((v) => [v.key, v]));
  const added = after.filter((v) => !beforeMap.has(v.key));
  const removed = before.filter((v) => !afterMap.has(v.key));
  const changed: Array<{
    key: string;
    fields: string[];
    before: SurveySubjectVariant;
    after: SurveySubjectVariant;
  }> = [];
  for (const a of after) {
    const b = beforeMap.get(a.key);
    if (!b) continue;
    const fields: string[] = [];
    if (b.subject !== a.subject) fields.push("subject");
    if (b.weight !== a.weight) fields.push("weight");
    if (b.enabled !== a.enabled) fields.push("enabled");
    if (fields.length > 0) changed.push({ key: a.key, fields, before: b, after: a });
  }
  return { added, removed, changed };
}

function isoWeekLabel(d: Date): string {
  // ISO-uke: torsdag i samme uke bestemmer år.
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${date.getUTCFullYear()}-U${String(weekNo).padStart(2, "0")}`;
}
