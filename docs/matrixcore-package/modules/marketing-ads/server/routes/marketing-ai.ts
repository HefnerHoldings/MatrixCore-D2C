import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import {
  marketingKnowledgeBase,
  insertMarketingKnowledgeBaseSchema,
  aiStrategyProposals,
  marketingResearchLog,
  marketingExperiments,
} from "@shared/schema";
import { eq, desc, sql, and, ilike, or } from "drizzle-orm";
import { z } from "zod";

export function registerMarketingAiRoutes(app: Express) {
  app.get("/api/admin/marketing/knowledge-base", requireAdmin, async (req, res) => {
    try {
      const category = req.query.category as string | undefined;
      const active = req.query.active !== "false";
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 500);
      const offset = parseInt(req.query.offset as string) || 0;

      const conditions = [];
      if (active) conditions.push(eq(marketingKnowledgeBase.isActive, true));
      if (category) conditions.push(eq(marketingKnowledgeBase.category, category));

      const entries = await db.select()
        .from(marketingKnowledgeBase)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(marketingKnowledgeBase.createdAt))
        .limit(limit)
        .offset(offset);

      res.json(entries);
    } catch (error) {
      console.error("[marketing-ai] Knowledge base list error:", error);
      res.status(500).json({ error: "Kunne ikke hente kunnskapsbase" });
    }
  });

  app.get("/api/admin/marketing/knowledge-base/search", requireAdmin, async (req, res) => {
    try {
      const q = req.query.q as string;
      if (!q || q.trim().length < 2) {
        return res.status(400).json({ error: "Søkeord må være minst 2 tegn" });
      }

      const searchTerm = `%${q.trim()}%`;
      const results = await db.select()
        .from(marketingKnowledgeBase)
        .where(
          and(
            eq(marketingKnowledgeBase.isActive, true),
            or(
              ilike(marketingKnowledgeBase.title, searchTerm),
              ilike(marketingKnowledgeBase.content, searchTerm)
            )
          )
        )
        .orderBy(desc(marketingKnowledgeBase.createdAt))
        .limit(50);

      res.json(results);
    } catch (error) {
      console.error("[marketing-ai] Knowledge base search error:", error);
      res.status(500).json({ error: "Søk feilet" });
    }
  });

  app.post("/api/admin/marketing/knowledge-base", requireAdmin, async (req, res) => {
    try {
      const body = insertMarketingKnowledgeBaseSchema.parse(req.body);
      const [entry] = await db.insert(marketingKnowledgeBase)
        .values(body)
        .returning();
      res.status(201).json(entry);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validering feilet", details: error.errors });
      }
      console.error("[marketing-ai] Knowledge base create error:", error);
      res.status(500).json({ error: "Kunne ikke opprette kunnskapsoppføring" });
    }
  });

  app.put("/api/admin/marketing/knowledge-base/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const [updated] = await db.update(marketingKnowledgeBase)
        .set({ ...updates, updatedAt: new Date() })
        .where(eq(marketingKnowledgeBase.id, id))
        .returning();
      if (!updated) {
        return res.status(404).json({ error: "Oppføring ikke funnet" });
      }
      res.json(updated);
    } catch (error) {
      console.error("[marketing-ai] Knowledge base update error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere oppføring" });
    }
  });

  app.get("/api/admin/marketing/ai-proposals", requireAdmin, async (req, res) => {
    try {
      const status = req.query.status as string | undefined;
      const conditions = [];
      if (status) conditions.push(eq(aiStrategyProposals.status, status));

      const proposals = await db.select()
        .from(aiStrategyProposals)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(aiStrategyProposals.createdAt))
        .limit(100);

      res.json(proposals);
    } catch (error) {
      console.error("[marketing-ai] AI proposals list error:", error);
      res.status(500).json({ error: "Kunne ikke hente AI-forslag" });
    }
  });

  app.get("/api/admin/marketing/research-log", requireAdmin, async (_req, res) => {
    try {
      const logs = await db.select()
        .from(marketingResearchLog)
        .orderBy(desc(marketingResearchLog.createdAt))
        .limit(50);
      res.json(logs);
    } catch (error) {
      console.error("[marketing-ai] Research log error:", error);
      res.status(500).json({ error: "Kunne ikke hente research-logg" });
    }
  });

  app.post("/api/admin/marketing/ai/analyze-now", requireAdmin, async (_req, res) => {
    try {
      const { runWeeklyStrategyReview } = await import("../marketing-strategist");
      const result = await runWeeklyStrategyReview();
      res.json({
        success: true,
        message: `Analyse fullført: ${result.knowledgeEntries} nye kunnskapsoppføringer, ${result.proposals} nye forslag`,
        ...result,
      });
    } catch (error: any) {
      console.error("[marketing-ai] Manual analysis error:", error);
      res.status(500).json({ error: error.message || "Analyse feilet" });
    }
  });

  app.post("/api/admin/marketing/ai/research-now", requireAdmin, async (_req, res) => {
    try {
      const { runMarketResearch } = await import("../marketing-strategist");
      const result = await runMarketResearch();
      res.json({
        success: true,
        message: `Research fullført: ${result.knowledgeEntries} nye kunnskapsoppføringer, ${result.proposals} nye forslag`,
        ...result,
      });
    } catch (error: any) {
      console.error("[marketing-ai] Manual research error:", error);
      res.status(500).json({ error: error.message || "Research feilet" });
    }
  });

  app.post("/api/admin/marketing/ai/chat", requireAdmin, async (req, res) => {
    try {
      const { message, history } = req.body;
      if (!message || typeof message !== "string") {
        return res.status(400).json({ error: "Melding er påkrevd" });
      }

      const { chatWithStrategist } = await import("../marketing-strategist");
      const reply = await chatWithStrategist(message, history || []);
      res.json({ reply });
    } catch (error: any) {
      console.error("[marketing-ai] Chat error:", error);
      res.status(500).json({ error: error.message || "Chat feilet" });
    }
  });

  app.put("/api/v1/marketing/ai-proposals/:id/review", async (req, res) => {
    try {
      const { id } = req.params;
      const { status, feedback, reviewedBy } = req.body;

      if (!status || !["approved", "rejected"].includes(status)) {
        return res.status(400).json({ error: "Status must be 'approved' or 'rejected'" });
      }

      const [updated] = await db.update(aiStrategyProposals)
        .set({
          status,
          feedback: feedback || null,
          reviewedBy: reviewedBy || "matrix",
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(aiStrategyProposals.id, id))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "Proposal not found" });
      }

      res.json(updated);
    } catch (error) {
      console.error("[marketing-ai] Review proposal error:", error);
      res.status(500).json({ error: "Could not review proposal" });
    }
  });

  app.post("/api/v1/marketing/ai-proposals/:id/implement", async (req, res) => {
    try {
      const { id } = req.params;
      const [proposal] = await db.select()
        .from(aiStrategyProposals)
        .where(eq(aiStrategyProposals.id, id));

      if (!proposal) {
        return res.status(404).json({ error: "Proposal not found" });
      }

      if (proposal.status !== "approved") {
        return res.status(400).json({ error: "Proposal must be approved before implementation" });
      }

      const action = proposal.proposedAction as any || {};
      const [experiment] = await db.insert(marketingExperiments).values({
        name: action.name || proposal.title,
        description: proposal.rationale,
        status: "planned",
        productSlug: action.productSlug || "royal-tan",
        platforms: action.platforms || [],
        landingPages: action.landingPages || [],
        adTypes: action.adTypes || [],
        weeklyBudget: action.weeklyBudget || null,
        totalBudget: action.totalBudget || null,
        plannedDurationWeeks: action.durationWeeks || null,
        goalDescription: action.goalDescription || null,
        goalMetric: action.goalMetric || null,
        goalTarget: action.goalTarget || null,
        createdBy: "ai",
        aiProposalId: id,
      }).returning();

      await db.update(aiStrategyProposals)
        .set({
          status: "approved",
          implementedExperimentId: experiment.id,
          updatedAt: new Date(),
        })
        .where(eq(aiStrategyProposals.id, id));

      res.json({ proposal: { ...proposal, implementedExperimentId: experiment.id }, experiment });
    } catch (error) {
      console.error("[marketing-ai] Implement proposal error:", error);
      res.status(500).json({ error: "Could not implement proposal" });
    }
  });

  app.post("/api/v1/marketing/experiments/:id/activate", async (req, res) => {
    try {
      const { id } = req.params;
      const [experiment] = await db.select()
        .from(marketingExperiments)
        .where(eq(marketingExperiments.id, id));

      if (!experiment) {
        return res.status(404).json({ error: "Experiment not found" });
      }

      if (experiment.status !== "planned") {
        return res.status(400).json({ error: `Cannot activate experiment with status '${experiment.status}'` });
      }

      const [updated] = await db.update(marketingExperiments)
        .set({
          status: "active",
          startDate: new Date(),
          approvedBy: req.body.approvedBy || "matrix",
          approvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(marketingExperiments.id, id))
        .returning();

      res.json(updated);
    } catch (error) {
      console.error("[marketing-ai] Activate experiment error:", error);
      res.status(500).json({ error: "Could not activate experiment" });
    }
  });
}
