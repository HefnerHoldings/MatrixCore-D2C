import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { eq, desc } from "drizzle-orm";
import {
  products, productProfiles, brandbooks, brandRules,
  creativeDna, productPlaybooks, strategyBriefs, testHypotheses,
  llmRuns, orchestrationRuns,
  insertProductSchema, insertProductProfileSchema,
  insertBrandbookSchema, insertBrandRuleSchema,
  insertCreativeDnaSchema, insertProductPlaybookSchema,
  insertStrategyBriefSchema, insertTestHypothesisSchema,
  insertOrchestrationRunSchema,
} from "@shared/schema";
import * as productEngine from "../engines/product-engine";
import * as brandbookEngine from "../engines/brandbook-engine";
import * as strategyEngine from "../engines/strategy-engine";
import * as orchestrator from "../engines/orchestrator";
import { getAllModelConfigs, getEngineTierMap } from "../engines/model-router";
import { z } from "zod";

const generateBriefSchema = z.object({
  productId: z.string().min(1),
  goal: z.string().min(1),
  funnelStage: z.string().min(1),
  targetAudience: z.string().optional(),
});

export function registerCreativeIntelligenceRoutes(app: Express) {

  app.get("/api/creative-intelligence/products", requireAdmin, async (_req, res) => {
    try {
      const result = await productEngine.getAllProducts();
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch products" });
    }
  });

  app.post("/api/creative-intelligence/products", requireAdmin, async (req, res) => {
    try {
      const parsed = insertProductSchema.parse(req.body);
      const product = await productEngine.createProduct(parsed);
      res.json(product);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to create product" });
    }
  });

  app.put("/api/creative-intelligence/products/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertProductSchema.partial().parse(req.body);
      const product = await productEngine.updateProduct(req.params.id, parsed);
      if (!product) return res.status(404).json({ error: "Not found" });
      res.json(product);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update product" });
    }
  });

  app.get("/api/creative-intelligence/profiles", requireAdmin, async (_req, res) => {
    try {
      const result = await productEngine.getAllProfiles();
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch profiles" });
    }
  });

  app.get("/api/creative-intelligence/profiles/:productId", requireAdmin, async (req, res) => {
    try {
      const profile = await productEngine.getProfileByProductId(req.params.productId);
      if (!profile) return res.status(404).json({ error: "Not found" });
      res.json(profile);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch profile" });
    }
  });

  app.post("/api/creative-intelligence/profiles", requireAdmin, async (req, res) => {
    try {
      const parsed = insertProductProfileSchema.parse(req.body);
      const profile = await productEngine.createProfile(parsed);
      res.json(profile);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to create profile" });
    }
  });

  app.put("/api/creative-intelligence/profiles/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertProductProfileSchema.partial().parse(req.body);
      const profile = await productEngine.updateProfile(req.params.id, parsed);
      if (!profile) return res.status(404).json({ error: "Not found" });
      res.json(profile);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update profile" });
    }
  });

  app.post("/api/creative-intelligence/seed-royal-tan", requireAdmin, async (_req, res) => {
    try {
      const result = await db.transaction(async (tx) => {
        const seedResult = await productEngine.seedRoyalTanProfile(tx as any);
        const brandResult = await brandbookEngine.seedRoyalTanBrandbook(seedResult.product.id, tx as any);
        return { ...seedResult, brandbook: brandResult.brandbook, brandRulesCount: brandResult.rules.length };
      });
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to seed Royal Tan data" });
    }
  });

  app.get("/api/creative-intelligence/brandbooks", requireAdmin, async (_req, res) => {
    try {
      const result = await brandbookEngine.getAllBrandbooks();
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch brandbooks" });
    }
  });

  app.post("/api/creative-intelligence/brandbooks", requireAdmin, async (req, res) => {
    try {
      const parsed = insertBrandbookSchema.parse(req.body);
      const book = await brandbookEngine.createBrandbook(parsed);
      res.json(book);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to create brandbook" });
    }
  });

  app.put("/api/creative-intelligence/brandbooks/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertBrandbookSchema.partial().parse(req.body);
      const book = await brandbookEngine.updateBrandbook(req.params.id, parsed);
      if (!book) return res.status(404).json({ error: "Not found" });
      res.json(book);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update brandbook" });
    }
  });

  app.get("/api/creative-intelligence/brand-rules/:brandbookId", requireAdmin, async (req, res) => {
    try {
      const rules = await brandbookEngine.getRulesByBrandbookId(req.params.brandbookId);
      res.json(rules);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch brand rules" });
    }
  });

  app.post("/api/creative-intelligence/brand-rules", requireAdmin, async (req, res) => {
    try {
      const parsed = insertBrandRuleSchema.parse(req.body);
      const rule = await brandbookEngine.createBrandRule(parsed);
      res.json(rule);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to create brand rule" });
    }
  });

  app.put("/api/creative-intelligence/brand-rules/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertBrandRuleSchema.partial().parse(req.body);
      const rule = await brandbookEngine.updateBrandRule(req.params.id, parsed);
      if (!rule) return res.status(404).json({ error: "Not found" });
      res.json(rule);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update brand rule" });
    }
  });

  app.delete("/api/creative-intelligence/brand-rules/:id", requireAdmin, async (req, res) => {
    try {
      await brandbookEngine.deleteBrandRule(req.params.id);
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to delete brand rule" });
    }
  });

  app.get("/api/creative-intelligence/creative-dna", requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 50, 1), 200);
      const result = await db.select().from(creativeDna).orderBy(desc(creativeDna.createdAt)).limit(limit);
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch creative DNA" });
    }
  });

  app.post("/api/creative-intelligence/creative-dna", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCreativeDnaSchema.parse(req.body);
      const [dna] = await db.insert(creativeDna).values(parsed).returning();
      res.json(dna);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to create creative DNA" });
    }
  });

  app.put("/api/creative-intelligence/creative-dna/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCreativeDnaSchema.partial().parse(req.body);
      const [dna] = await db.update(creativeDna)
        .set({ ...parsed, updatedAt: new Date() } as any)
        .where(eq(creativeDna.id, req.params.id))
        .returning();
      if (!dna) return res.status(404).json({ error: "Not found" });
      res.json(dna);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update creative DNA" });
    }
  });

  app.delete("/api/creative-intelligence/creative-dna/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(creativeDna).where(eq(creativeDna.id, req.params.id));
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to delete creative DNA" });
    }
  });

  app.get("/api/creative-intelligence/playbooks", requireAdmin, async (_req, res) => {
    try {
      const result = await db.select().from(productPlaybooks);
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch playbooks" });
    }
  });

  app.get("/api/creative-intelligence/playbooks/:productId", requireAdmin, async (req, res) => {
    try {
      const [playbook] = await db.select().from(productPlaybooks).where(eq(productPlaybooks.productId, req.params.productId));
      if (!playbook) return res.status(404).json({ error: "Not found" });
      res.json(playbook);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch playbook" });
    }
  });

  app.post("/api/creative-intelligence/playbooks", requireAdmin, async (req, res) => {
    try {
      const parsed = insertProductPlaybookSchema.parse(req.body);
      const [playbook] = await db.insert(productPlaybooks).values(parsed as any).returning();
      res.json(playbook);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to create playbook" });
    }
  });

  app.put("/api/creative-intelligence/playbooks/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertProductPlaybookSchema.partial().parse(req.body);
      const [playbook] = await db.update(productPlaybooks)
        .set({ ...parsed, updatedAt: new Date() } as any)
        .where(eq(productPlaybooks.id, req.params.id))
        .returning();
      if (!playbook) return res.status(404).json({ error: "Not found" });
      res.json(playbook);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update playbook" });
    }
  });

  app.delete("/api/creative-intelligence/playbooks/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(productPlaybooks).where(eq(productPlaybooks.id, req.params.id));
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to delete playbook" });
    }
  });

  app.get("/api/creative-intelligence/strategy-briefs", requireAdmin, async (_req, res) => {
    try {
      const result = await strategyEngine.getAllStrategyBriefs();
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch strategy briefs" });
    }
  });

  app.post("/api/creative-intelligence/strategy-briefs", requireAdmin, async (req, res) => {
    try {
      const parsed = insertStrategyBriefSchema.parse(req.body);
      const brief = await strategyEngine.createStrategyBrief(parsed);
      res.json(brief);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to create strategy brief" });
    }
  });

  app.put("/api/creative-intelligence/strategy-briefs/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertStrategyBriefSchema.partial().parse(req.body);
      const brief = await strategyEngine.updateStrategyBrief(req.params.id, parsed);
      if (!brief) return res.status(404).json({ error: "Not found" });
      res.json(brief);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update strategy brief" });
    }
  });

  app.delete("/api/creative-intelligence/strategy-briefs/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(testHypotheses).where(eq(testHypotheses.strategyBriefId, req.params.id));
      await db.delete(strategyBriefs).where(eq(strategyBriefs.id, req.params.id));
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to delete strategy brief" });
    }
  });

  app.delete("/api/creative-intelligence/products/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(productProfiles).where(eq(productProfiles.productId, req.params.id));
      await db.delete(products).where(eq(products.id, req.params.id));
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to delete product" });
    }
  });

  app.post("/api/creative-intelligence/strategy-briefs/generate", requireAdmin, async (req, res) => {
    try {
      const { productId, goal, funnelStage, targetAudience } = generateBriefSchema.parse(req.body);
      const profile = await productEngine.getProfileByProductId(productId);
      if (!profile) return res.status(404).json({ error: "Product profile not found" });

      const bbooks = await brandbookEngine.getAllBrandbooks();
      const productBook = bbooks.find(b => b.productId === productId);
      const rules = productBook ? await brandbookEngine.getRulesByBrandbookId(productBook.id) : [];

      const [playbook] = await db.select().from(productPlaybooks).where(eq(productPlaybooks.productId, productId));

      const briefData = strategyEngine.buildStrategyBrief({
        goal,
        funnelStage,
        productProfile: profile,
        brandRules: rules,
        playbook: playbook || null,
        targetAudience,
      });

      const result = await db.transaction(async () => {
        const validatedBriefData = insertStrategyBriefSchema.parse({
          ...briefData,
          goal,
          funnelStage,
        });
        const brief = await strategyEngine.createStrategyBrief(validatedBriefData);
        const hypothesesData = strategyEngine.generateHypotheses(brief);
        const savedHypotheses = [];
        for (const h of hypothesesData) {
          const validatedH = insertTestHypothesisSchema.parse({
            ...h,
            hypothesis: h.hypothesis ?? "",
            variable: h.variable ?? "",
          });
          const saved = await strategyEngine.createTestHypothesis(validatedH);
          savedHypotheses.push(saved);
        }
        return { brief, hypotheses: savedHypotheses };
      });

      res.json(result);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to generate strategy brief" });
    }
  });

  app.get("/api/creative-intelligence/hypotheses", requireAdmin, async (_req, res) => {
    try {
      const result = await strategyEngine.getAllHypotheses();
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch hypotheses" });
    }
  });

  app.get("/api/creative-intelligence/hypotheses/:briefId", requireAdmin, async (req, res) => {
    try {
      const result = await strategyEngine.getHypothesesByBriefId(req.params.briefId);
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch hypotheses" });
    }
  });

  app.post("/api/creative-intelligence/hypotheses", requireAdmin, async (req, res) => {
    try {
      const parsed = insertTestHypothesisSchema.parse(req.body);
      const hyp = await strategyEngine.createTestHypothesis(parsed);
      res.json(hyp);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to create hypothesis" });
    }
  });

  app.put("/api/creative-intelligence/hypotheses/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertTestHypothesisSchema.partial().parse(req.body);
      const hyp = await strategyEngine.updateTestHypothesis(req.params.id, parsed);
      if (!hyp) return res.status(404).json({ error: "Not found" });
      res.json(hyp);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update hypothesis" });
    }
  });

  app.delete("/api/creative-intelligence/hypotheses/:id", requireAdmin, async (req, res) => {
    try {
      await strategyEngine.deleteTestHypothesis(req.params.id);
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to delete hypothesis" });
    }
  });

  app.get("/api/creative-intelligence/orchestration-runs", requireAdmin, async (_req, res) => {
    try {
      const result = await orchestrator.getAllOrchestrationRuns();
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch orchestration runs" });
    }
  });

  app.get("/api/creative-intelligence/orchestration-runs/:id", requireAdmin, async (req, res) => {
    try {
      const run = await orchestrator.getOrchestrationRunById(req.params.id);
      if (!run) return res.status(404).json({ error: "Not found" });
      res.json(run);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch orchestration run" });
    }
  });

  app.put("/api/creative-intelligence/orchestration-runs/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertOrchestrationRunSchema.partial().parse(req.body);
      const run = await orchestrator.updateOrchestrationRun(req.params.id, parsed as any);
      if (!run) return res.status(404).json({ error: "Not found" });
      res.json(run);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update orchestration run" });
    }
  });

  app.delete("/api/creative-intelligence/orchestration-runs/:id", requireAdmin, async (req, res) => {
    try {
      await orchestrator.deleteOrchestrationRun(req.params.id);
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to delete orchestration run" });
    }
  });

  app.get("/api/creative-intelligence/llm-runs", requireAdmin, async (_req, res) => {
    try {
      const result = await orchestrator.getRecentLlmRuns();
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch LLM runs" });
    }
  });

  app.get("/api/creative-intelligence/model-config", requireAdmin, async (_req, res) => {
    try {
      res.json({
        models: getAllModelConfigs(),
        engineMapping: getEngineTierMap(),
      });
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch model config" });
    }
  });

  app.get("/api/creative-intelligence/overview", requireAdmin, async (_req, res) => {
    try {
      const [productCount] = await db.select({ count: sql<number>`count(*)` }).from(products);
      const [profileCount] = await db.select({ count: sql<number>`count(*)` }).from(productProfiles);
      const [brandbookCount] = await db.select({ count: sql<number>`count(*)` }).from(brandbooks);
      const [dnaCount] = await db.select({ count: sql<number>`count(*)` }).from(creativeDna);
      const [playbookCount] = await db.select({ count: sql<number>`count(*)` }).from(productPlaybooks);
      const [briefCount] = await db.select({ count: sql<number>`count(*)` }).from(strategyBriefs);
      const [llmCount] = await db.select({ count: sql<number>`count(*)` }).from(llmRuns);

      res.json({
        products: Number(productCount.count),
        profiles: Number(profileCount.count),
        brandbooks: Number(brandbookCount.count),
        creativeDna: Number(dnaCount.count),
        playbooks: Number(playbookCount.count),
        strategyBriefs: Number(briefCount.count),
        llmRuns: Number(llmCount.count),
      });
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch overview" });
    }
  });
}
