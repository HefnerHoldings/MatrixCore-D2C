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
} from "@shared/schema";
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
  })).min(1).max(500),
  expiresInDays: z.number().int().min(1).max(60).default(14),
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
}
