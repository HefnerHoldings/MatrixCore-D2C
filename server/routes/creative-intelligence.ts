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
  insertCreativeFeedbackSchema,
} from "@shared/schema";
import { storage } from "../storage";
import { invalidateStorefrontProductsCache } from "../storage/storefront";
import { callAI, OPENAI_FALLBACK_MODEL } from "../ai-provider";
import * as productEngine from "../engines/product-engine";
import * as brandbookEngine from "../engines/brandbook-engine";
import * as strategyEngine from "../engines/strategy-engine";
import * as orchestrator from "../engines/orchestrator";
import { getAllModelConfigs, getEngineTierMap } from "../engines/model-router";
import { z } from "zod";
import { runAnglePhase, runFullPipeline, buildCreativeDNA, type PipelineInput } from "../engines/orchestrator";
import { generatePlatformCopy, rewriteCopy, compressCopy } from "../engines/copy-engine";
import { buildVisualPlan } from "../engines/visual-engine";
import { runFullComplianceCheck } from "../engines/compliance-engine";
import { runFullCritic } from "../engines/critic-engine";
import type { GeneratedAngle } from "../engines/angle-engine";
import { runCampaignAnalysisFlow, runProductAnalysisFlow, getAnalysisHistory } from "../engines/orchestrator";
import { buildProductLearningSummary, getAllPlaybooks, getPlaybook } from "../engines/playbook-engine";
import { generateStrategyBrief, buildStrategyContext } from "../engines/strategy-engine";
import { runReadOnlyAnalysis } from "../engines/analysis-engine";
import * as brandResearch from "../engines/brand-research-engine";
import * as galleryAi from "../engines/gallery-ai-engine";
import { brandGalleryAssets, brandResearchScans, generationEngines, qualityGateEvaluations, generationAttempts } from "@shared/schema";
import {
  getAvailableEngines, getAllEngines, getEngineBySlug, seedDefaultEngines,
  runGenerationPipeline, getGenerationHistory, getEngineStats,
  type GenerationRequest,
} from "../engines/generation-router";
import { desc as descOrder } from "drizzle-orm";

const generateBriefSchema = z.object({
  productId: z.string().min(1),
  goal: z.string().min(1),
  funnelStage: z.string().min(1),
  targetAudience: z.string().optional(),
});

const DEFAULT_PRODUCT_PROFILE = {
  name: "Ditt Produkt",
  description: "Norsk premium betakarotentilskudd som gir naturlig, gylden glød innenfra. Inneholder betakaroten (20mg), kollagen (300mg), vitamin C, E, sink, biotin og kobber.",
  ingredients: "Betakaroten 20mg, Kollagen 300mg, Vitamin C 200mg, Vitamin E 12mg, Sink 10mg, Biotin 200µg, Selen 100µg, Piperin 1.5mg, Kobber 1mg",
  price: "349,- (intro 179,-)",
  usp: "Den eneste betakaroten-formelen med kollagen og svart gulrot for dyp, gylden brunfarge uten oransje skjær",
};

const DEFAULT_BRAND_RULES = {
  tone: "Premium men tilgjengelig, troverdig og naturlig",
  forbiddenClaims: [
    "kurerer", "helbreder", "behandler", "medisinsk", "vil bli brun",
    "garantert resultat", "erstatter solkrem", "100% effektiv",
    "klinisk bevist", "mirakel", "revolusjonerende",
  ],
  approvedClaims: [
    "bidrar til normal hud", "bidrar til beskyttelse av celler mot oksidativt stress",
    "bidrar til normal pigmentering", "naturlig glød", "stråle innenfra",
    "hudens naturlige farge", "bidrar til normalt hår og negler",
  ],
  primaryColor: "#D4AF37",
  secondaryColor: "#1C1C1C",
  fontFamily: "Inter, sans-serif",
  productTopRule: true,
};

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
      invalidateStorefrontProductsCache();
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Failed to seed Ditt Produkt data" });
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

  // Task #624 — Vis genererte annonser som bruker hver Annonse-DNA-oppføring.
  //
  // Joiner `creative_dna` med `ad_creative_variants` (via variantId) og slår
  // opp ad_creatives + ad_campaigns for tittel/kontekst. Brukes av
  // Annonse-DNA-flata for å vise konkret hvilke annonser som ble generert med
  // hvert mønster, med deep-link inn i ad creative-studio (?variant=…).
  app.get("/api/creative-intelligence/creative-dna-with-variants", requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 50, 1), 200);
      const rows = (await db.execute(sql`
        SELECT
          dna.id              AS dna_id,
          dna.hook            AS dna_hook,
          dna.trigger         AS dna_trigger,
          dna.tone            AS dna_tone,
          dna.format_pattern  AS dna_format_pattern,
          dna.cta_type        AS dna_cta_type,
          dna.funnel_stage    AS dna_funnel_stage,
          dna.platform        AS dna_platform,
          dna.created_at      AS dna_created_at,
          v.id                AS variant_id,
          v.variant_label     AS variant_label,
          v.headline          AS variant_headline,
          v.primary_text      AS variant_primary_text,
          v.status            AS variant_status,
          v.image_url         AS variant_image_url,
          v.impressions       AS variant_impressions,
          v.clicks            AS variant_clicks,
          v.roas              AS variant_roas,
          c.id                AS creative_id,
          c.name              AS creative_name,
          camp.id             AS campaign_id,
          camp.name           AS campaign_name
        FROM creative_dna dna
        LEFT JOIN ad_creative_variants v ON v.id = dna.variant_id
        LEFT JOIN ad_creatives c          ON c.id = v.creative_id
        LEFT JOIN ad_campaigns  camp      ON camp.id = v.campaign_id
        ORDER BY dna.created_at DESC
        LIMIT ${limit}
      `)).rows as Array<Record<string, unknown>>;

      res.json(
        rows.map((r) => ({
          dnaId: r.dna_id as string,
          hook: r.dna_hook as string | null,
          trigger: r.dna_trigger as string | null,
          tone: r.dna_tone as string | null,
          formatPattern: r.dna_format_pattern as string | null,
          ctaType: r.dna_cta_type as string | null,
          funnelStage: r.dna_funnel_stage as string | null,
          platform: r.dna_platform as string | null,
          createdAt: r.dna_created_at as string,
          variant: r.variant_id
            ? {
                id: r.variant_id as string,
                label: r.variant_label as string | null,
                headline: r.variant_headline as string | null,
                primaryText: r.variant_primary_text as string | null,
                status: r.variant_status as string | null,
                imageUrl: r.variant_image_url as string | null,
                impressions: (r.variant_impressions as number | null) ?? 0,
                clicks: (r.variant_clicks as number | null) ?? 0,
                roas: r.variant_roas as string | null,
                creativeId: r.creative_id as string | null,
                creativeName: r.creative_name as string | null,
                campaignId: r.campaign_id as string | null,
                campaignName: r.campaign_name as string | null,
              }
            : null,
        })),
      );
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch creative DNA with variants" });
    }
  });

  // Task #1049 — Vis annonser uten DNA-kobling slik at admin kan fikse hull.
  //
  // Returnerer antall ad_creative_variants som IKKE har en tilhørende
  // creative_dna-rad, en sample-liste (id+headline) og en deep-link inn i
  // ad creative-studio som forhåndsfiltrerer på dna=null.
  app.get("/api/creative-intelligence/uncovered-variants", requireAdmin, async (req, res) => {
    try {
      const sampleLimit = Math.min(Math.max(parseInt(req.query.limit as string) || 20, 1), 100);
      // mode=ids: returnér komplette variantId-er for studio-filter
      // (uten å hente fulle rader). Default-mode returnerer sample for UI.
      const idsOnly = req.query.mode === "ids";

      const countRow = (await db.execute(sql`
        SELECT COUNT(*)::int AS count
        FROM ad_creative_variants v
        WHERE NOT EXISTS (
          SELECT 1 FROM creative_dna dna WHERE dna.variant_id = v.id
        )
      `)).rows[0] as { count: number } | undefined;

      if (idsOnly) {
        const idRows = (await db.execute(sql`
          SELECT v.id AS id
          FROM ad_creative_variants v
          WHERE NOT EXISTS (
            SELECT 1 FROM creative_dna dna WHERE dna.variant_id = v.id
          )
        `)).rows as Array<{ id: string }>;
        return res.json({
          count: countRow?.count ?? 0,
          linkTarget: "/admin/marked/studio?dna=null",
          variantIds: idRows.map((r) => r.id),
          sample: [],
        });
      }

      const sample = (await db.execute(sql`
        SELECT
          v.id          AS id,
          v.headline    AS headline,
          v.status      AS status,
          camp.name     AS campaign_name
        FROM ad_creative_variants v
        LEFT JOIN ad_campaigns camp ON camp.id = v.campaign_id
        WHERE NOT EXISTS (
          SELECT 1 FROM creative_dna dna WHERE dna.variant_id = v.id
        )
        ORDER BY v.created_at DESC
        LIMIT ${sampleLimit}
      `)).rows as Array<Record<string, unknown>>;

      res.json({
        count: countRow?.count ?? 0,
        linkTarget: "/admin/marked/studio?dna=null",
        variantIds: sample.map((r) => r.id as string),
        sample: sample.map((r) => ({
          id: r.id as string,
          headline: r.headline as string | null,
          status: r.status as string | null,
          campaignName: r.campaign_name as string | null,
        })),
      });
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch uncovered variants" });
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
      // Task #1061 — slettet produkt må forsvinne fra storefront-listen.
      invalidateStorefrontProductsCache();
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

  app.post("/api/admin/creative-intelligence/angles", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        objective: z.string().min(1),
        targetAudience: z.string().min(1),
        message: z.string().min(1),
        tone: z.string().default("professional"),
        platforms: z.array(z.string()).min(1),
        performancePatterns: z.string().optional(),
      });
      const params = schema.parse(req.body);

      const input: PipelineInput = {
        productProfile: DEFAULT_PRODUCT_PROFILE,
        brandRules: DEFAULT_BRAND_RULES,
        strategyBrief: {
          objective: params.objective,
          targetAudience: params.targetAudience,
          message: params.message,
          tone: params.tone,
          platforms: params.platforms,
        },
        mediaLibrary: [],
      };

      const angles = await runAnglePhase(input);
      res.json({ angles });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate angles:", error);
      res.status(500).json({ error: "Kunne ikke generere vinklinger" });
    }
  });

  app.post("/api/admin/creative-intelligence/copy", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        angle: z.object({
          id: z.string(),
          title: z.string(),
          hook: z.string(),
          hookCategory: z.string(),
          trigger: z.string(),
          summary: z.string(),
          recommendedPlatform: z.string(),
          score: z.number(),
          audienceMatch: z.string(),
        }),
        platforms: z.array(z.string()).min(1),
        tone: z.string().default("professional"),
        funnelStage: z.enum(["cold", "warm", "hot"]).default("warm"),
      });
      const params = schema.parse(req.body);

      const copySet = await generatePlatformCopy({
        angle: params.angle as GeneratedAngle,
        productProfile: {
          name: DEFAULT_PRODUCT_PROFILE.name,
          description: DEFAULT_PRODUCT_PROFILE.description,
          price: DEFAULT_PRODUCT_PROFILE.price,
        },
        toneRules: {
          tone: params.tone,
          language: "Norsk bokmål",
          approvedClaims: DEFAULT_BRAND_RULES.approvedClaims,
          forbiddenClaims: DEFAULT_BRAND_RULES.forbiddenClaims,
        },
        platforms: params.platforms,
        funnelStage: params.funnelStage,
      });

      res.json({ copySet });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate copy:", error);
      res.status(500).json({ error: "Kunne ikke generere tekst" });
    }
  });

  app.post("/api/admin/creative-intelligence/visual", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        angle: z.object({
          id: z.string(),
          title: z.string(),
          hook: z.string(),
          hookCategory: z.string(),
          trigger: z.string(),
          summary: z.string(),
          recommendedPlatform: z.string(),
          score: z.number(),
          audienceMatch: z.string(),
        }),
        platform: z.string().default("meta"),
      });
      const params = schema.parse(req.body);

      const visualPlan = buildVisualPlan({
        angle: params.angle as GeneratedAngle,
        platform: params.platform,
        mediaLibrary: [],
        brandRules: {
          primaryColor: DEFAULT_BRAND_RULES.primaryColor,
          secondaryColor: DEFAULT_BRAND_RULES.secondaryColor,
          fontFamily: DEFAULT_BRAND_RULES.fontFamily,
          productTopRule: DEFAULT_BRAND_RULES.productTopRule,
        },
      });

      res.json({ visualPlan });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to build visual plan:", error);
      res.status(500).json({ error: "Kunne ikke bygge visuell plan" });
    }
  });

  app.post("/api/admin/creative-intelligence/compliance", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        texts: z.record(z.string()),
        platform: z.string().default("meta"),
      });
      const params = schema.parse(req.body);

      const result = await runFullComplianceCheck({
        texts: params.texts,
        platform: params.platform,
        productRules: {
          forbiddenClaims: DEFAULT_BRAND_RULES.forbiddenClaims,
          approvedClaims: DEFAULT_BRAND_RULES.approvedClaims,
          disclaimerRequired: true,
          disclaimerText: "Kosttilskudd erstatter ikke et variert kosthold.",
        },
      });

      res.json({ compliance: result });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to run compliance check:", error);
      res.status(500).json({ error: "Kunne ikke kjøre compliance-sjekk" });
    }
  });

  app.post("/api/admin/creative-intelligence/critic", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        texts: z.record(z.string()),
        angle: z.object({
          hookCategory: z.string(),
          trigger: z.string(),
          title: z.string(),
        }),
        funnelStage: z.enum(["cold", "warm", "hot"]).default("warm"),
        platform: z.string().default("meta"),
      });
      const params = schema.parse(req.body);

      const result = await runFullCritic(params);
      res.json({ critic: result });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to run critic:", error);
      res.status(500).json({ error: "Kunne ikke kjøre kritikk" });
    }
  });

  app.post("/api/admin/creative-intelligence/rewrite", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        text: z.string().min(1),
        instruction: z.string().min(1),
      });
      const params = schema.parse(req.body);

      const rewritten = await rewriteCopy(params.text, params.instruction);
      res.json({ text: rewritten });
    } catch (error: any) {
      console.error("Failed to rewrite copy:", error);
      res.status(500).json({ error: "Kunne ikke omskrive tekst" });
    }
  });

  app.post("/api/admin/creative-intelligence/compress", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        text: z.string().min(1),
        maxChars: z.number().int().min(10).max(500),
      });
      const params = schema.parse(req.body);

      const compressed = await compressCopy(params.text, params.maxChars);
      res.json({ text: compressed });
    } catch (error: any) {
      console.error("Failed to compress copy:", error);
      res.status(500).json({ error: "Kunne ikke komprimere tekst" });
    }
  });

  app.post("/api/admin/creative-intelligence/pipeline", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        objective: z.string().min(1),
        targetAudience: z.string().min(1),
        message: z.string().min(1),
        tone: z.string().default("professional"),
        platforms: z.array(z.string()).min(1),
        selectedAngleIds: z.array(z.string()).optional(),
      });
      const params = schema.parse(req.body);

      const input: PipelineInput = {
        productProfile: DEFAULT_PRODUCT_PROFILE,
        brandRules: DEFAULT_BRAND_RULES,
        strategyBrief: {
          objective: params.objective,
          targetAudience: params.targetAudience,
          message: params.message,
          tone: params.tone,
          platforms: params.platforms,
        },
        mediaLibrary: [],
        selectedAngleIds: params.selectedAngleIds,
      };

      const result = await runFullPipeline(input);
      res.json(result);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to run pipeline:", error);
      res.status(500).json({ error: "Kunne ikke kjøre kreativ pipeline" });
    }
  });

  app.post("/api/admin/intelligence/analyze-campaign", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        campaignId: z.string().min(1),
        productSlug: z.string().optional(),
      });
      const { campaignId, productSlug } = schema.parse(req.body);
      const result = await runCampaignAnalysisFlow(campaignId, productSlug);
      res.json(result);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Campaign analysis failed:", error);
      res.status(500).json({ error: error.message || "Analyse feilet" });
    }
  });

  app.post("/api/admin/intelligence/analyze-product", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        productSlug: z.string().min(1),
      });
      const { productSlug } = schema.parse(req.body);
      const result = await runProductAnalysisFlow(productSlug);
      res.json(result);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Product analysis failed:", error);
      res.status(500).json({ error: error.message || "Produktanalyse feilet" });
    }
  });

  app.get("/api/admin/intelligence/playbooks", requireAdmin, async (_req, res) => {
    try {
      const playbooks = await getAllPlaybooks();
      res.json(playbooks);
    } catch (error) {
      console.error("Failed to get playbooks:", error);
      res.status(500).json({ error: "Kunne ikke hente playbooks" });
    }
  });

  app.get("/api/admin/intelligence/playbook/:productSlug", requireAdmin, async (req, res) => {
    try {
      const { productSlug } = req.params;
      const playbook = await getPlaybook(productSlug);
      if (!playbook) {
        return res.status(404).json({ error: "Playbook ikke funnet" });
      }
      res.json(playbook);
    } catch (error) {
      console.error("Failed to get playbook:", error);
      res.status(500).json({ error: "Kunne ikke hente playbook" });
    }
  });

  app.get("/api/admin/intelligence/learning-summary/:productSlug", requireAdmin, async (req, res) => {
    try {
      const { productSlug } = req.params;
      const summary = await buildProductLearningSummary(productSlug);
      res.json(summary);
    } catch (error) {
      console.error("Failed to get learning summary:", error);
      res.status(500).json({ error: "Kunne ikke hente læringsoversikt" });
    }
  });

  app.get("/api/admin/intelligence/recommendations/:productSlug", requireAdmin, async (req, res) => {
    try {
      const { productSlug } = req.params;
      const summary = await buildProductLearningSummary(productSlug);
      res.json({
        recommendations: summary.recommendations,
        topHooks: summary.topHooks,
        topCtas: summary.topCtas,
        avoidPatterns: summary.avoidPatterns,
      });
    } catch (error) {
      console.error("Failed to get recommendations:", error);
      res.status(500).json({ error: "Kunne ikke hente anbefalinger" });
    }
  });

  app.post("/api/admin/intelligence/strategy-brief", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        productSlug: z.string().min(1),
        objective: z.string().min(1),
        targetAudience: z.string().optional(),
        budget: z.number().optional(),
        platform: z.string().optional(),
      });
      const input = schema.parse(req.body);
      const brief = await generateStrategyBrief(input);
      const context = buildStrategyContext(brief);
      res.json({ brief, context });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Strategy brief failed:", error);
      res.status(500).json({ error: "Kunne ikke generere strategianbefaling" });
    }
  });

  app.get("/api/admin/intelligence/analysis-history", requireAdmin, async (req, res) => {
    try {
      const campaignId = req.query.campaignId as string | undefined;
      const productSlug = req.query.productSlug as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 20;
      const history = await getAnalysisHistory({ campaignId, productSlug, limit });
      res.json(history);
    } catch (error) {
      console.error("Failed to get analysis history:", error);
      res.status(500).json({ error: "Kunne ikke hente analysehistorikk" });
    }
  });

  app.get("/api/admin/intelligence/overview", requireAdmin, async (_req, res) => {
    try {
      const analysis = await runReadOnlyAnalysis();
      const playbooks = await getAllPlaybooks();
      res.json({
        analysis,
        playbooks,
        playbookCount: playbooks.length,
      });
    } catch (error) {
      console.error("Failed to get intelligence overview:", error);
      res.status(500).json({ error: "Kunne ikke hente oversikt" });
    }
  });

  app.get("/api/creative-intelligence/research/scans", requireAdmin, async (req, res) => {
    try {
      const productId = req.query.productId as string | undefined;
      const scans = productId
        ? await brandResearch.getScansByProductId(productId)
        : await brandResearch.getAllScans();
      res.json(scans);
    } catch (error) {
      console.error("Failed to get scans:", error);
      res.status(500).json({ error: "Kunne ikke hente skanninger" });
    }
  });

  app.get("/api/creative-intelligence/research/scans/:id", requireAdmin, async (req, res) => {
    try {
      const scan = await brandResearch.getScanById(req.params.id);
      if (!scan) return res.status(404).json({ error: "Skanning ikke funnet" });
      res.json(scan);
    } catch (error) {
      console.error("Failed to get scan:", error);
      res.status(500).json({ error: "Kunne ikke hente skanning" });
    }
  });

  app.post("/api/creative-intelligence/research/scan", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        domain: z.string().min(3),
        productId: z.string().optional(),
      });
      const { domain, productId } = schema.parse(req.body);
      const scan = await brandResearch.crawlDomain(domain, productId);
      res.json(scan);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Research scan failed:", error);
      res.status(500).json({ error: "Skanning feilet: " + error.message });
    }
  });

  app.post("/api/creative-intelligence/research/apply-to-brandbook", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        scanId: z.string().min(1),
        brandbookId: z.string().min(1),
      });
      const { scanId, brandbookId } = schema.parse(req.body);
      await brandResearch.applyResearchToBrandbook(scanId, brandbookId);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Apply research failed:", error);
      res.status(500).json({ error: "Kunne ikke overføre til brandbook: " + error.message });
    }
  });

  app.delete("/api/creative-intelligence/research/scans/:id", requireAdmin, async (req, res) => {
    try {
      await brandResearch.deleteScan(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete scan:", error);
      res.status(500).json({ error: "Kunne ikke slette skanning" });
    }
  });

  app.get("/api/creative-intelligence/gallery", requireAdmin, async (req, res) => {
    try {
      const productId = req.query.productId as string | undefined;
      const assets = await brandResearch.getAllGalleryAssets(productId);
      res.json(assets);
    } catch (error) {
      console.error("Failed to get gallery:", error);
      res.status(500).json({ error: "Kunne ikke hente galleri" });
    }
  });

  app.post("/api/creative-intelligence/gallery", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        productId: z.string().optional(),
        category: z.string().min(1),
        subCategory: z.string().optional(),
        name: z.string().min(1),
        url: z.string().min(1),
        objectPath: z.string().optional(),
        mimeType: z.string().optional(),
        fileSize: z.number().optional(),
        width: z.number().optional(),
        height: z.number().optional(),
        tags: z.array(z.string()).optional(),
        metadata: z.record(z.unknown()).optional(),
        approved: z.boolean().optional(),
        duration: z.number().optional(),
        thumbnailUrl: z.string().optional(),
        format: z.string().optional(),
      });
      const data = schema.parse(req.body);
      const asset = await brandResearch.createGalleryAsset(data);
      res.json(asset);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to create gallery asset:", error);
      res.status(500).json({ error: "Kunne ikke lagre asset" });
    }
  });

  app.put("/api/creative-intelligence/gallery/:id", requireAdmin, async (req, res) => {
    try {
      const asset = await brandResearch.updateGalleryAsset(req.params.id, req.body);
      res.json(asset);
    } catch (error) {
      console.error("Failed to update gallery asset:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere asset" });
    }
  });

  app.delete("/api/creative-intelligence/gallery/:id", requireAdmin, async (req, res) => {
    try {
      await brandResearch.deleteGalleryAsset(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete gallery asset:", error);
      res.status(500).json({ error: "Kunne ikke slette asset" });
    }
  });

  app.post("/api/creative-intelligence/gallery/:id/analyze", requireAdmin, async (req, res) => {
    try {
      const result = await galleryAi.analyzeAsset(req.params.id);
      res.json(result);
    } catch (error: any) {
      console.error("Failed to analyze asset:", error);
      res.status(500).json({ error: "AI-analyse feilet: " + error.message });
    }
  });

  app.post("/api/creative-intelligence/gallery/:id/apply-suggestions", requireAdmin, async (req, res) => {
    try {
      await galleryAi.applyAiSuggestions(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Failed to apply suggestions:", error);
      res.status(500).json({ error: "Kunne ikke anvende forslag: " + error.message });
    }
  });

  app.post("/api/creative-intelligence/gallery/:id/canonical", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        productId: z.string().min(1),
        angle: z.string().min(1),
      });
      const { productId, angle } = schema.parse(req.body);
      await galleryAi.setCanonicalReference(req.params.id, productId, angle);
      res.json({ success: true });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to set canonical:", error);
      res.status(500).json({ error: "Kunne ikke sette kanonisk referanse" });
    }
  });

  app.delete("/api/creative-intelligence/gallery/:id/canonical", requireAdmin, async (req, res) => {
    try {
      await galleryAi.removeCanonicalReference(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to remove canonical:", error);
      res.status(500).json({ error: "Kunne ikke fjerne kanonisk referanse" });
    }
  });

  app.get("/api/creative-intelligence/gallery/canonical/:productId", requireAdmin, async (req, res) => {
    try {
      const assets = await galleryAi.getCanonicalAssets(req.params.productId);
      res.json(assets);
    } catch (error) {
      console.error("Failed to get canonical assets:", error);
      res.status(500).json({ error: "Kunne ikke hente kanoniske referanser" });
    }
  });

  app.post("/api/creative-intelligence/gallery/bulk-update", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        ids: z.array(z.string()).min(1),
        data: z.object({
          category: z.string().optional(),
          subCategory: z.string().optional(),
          tags: z.array(z.string()).optional(),
          approved: z.boolean().optional(),
        }),
      });
      const { ids, data } = schema.parse(req.body);
      const results = await brandResearch.bulkUpdateGalleryAssets(ids, data);
      res.json(results);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to bulk update:", error);
      res.status(500).json({ error: "Bulk-oppdatering feilet" });
    }
  });

  app.post("/api/creative-intelligence/gallery/bulk-delete", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        ids: z.array(z.string()).min(1),
      });
      const { ids } = schema.parse(req.body);
      await brandResearch.bulkDeleteGalleryAssets(ids);
      res.json({ success: true });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to bulk delete:", error);
      res.status(500).json({ error: "Bulk-sletting feilet" });
    }
  });

  app.get("/api/creative-intelligence/engines", requireAdmin, async (req, res) => {
    try {
      const type = req.query.type as "image" | "video" | undefined;
      const engines = type ? await getAvailableEngines(type) : await getAllEngines();
      res.json(engines);
    } catch (error) {
      console.error("Failed to fetch engines:", error);
      res.status(500).json({ error: "Kunne ikke hente motorer" });
    }
  });

  app.post("/api/creative-intelligence/engines/seed", requireAdmin, async (_req, res) => {
    try {
      await seedDefaultEngines();
      const engines = await getAllEngines();
      res.json({ seeded: true, engines });
    } catch (error) {
      console.error("Failed to seed engines:", error);
      res.status(500).json({ error: "Kunne ikke initialisere motorer" });
    }
  });

  app.put("/api/creative-intelligence/engines/:slug", requireAdmin, async (req, res) => {
    try {
      const { slug } = req.params;
      const updateSchema = z.object({
        priority: z.number().optional(),
        available: z.enum(["active", "inactive", "maintenance"]).optional(),
        config: z.record(z.unknown()).optional(),
      });
      const parsed = updateSchema.parse(req.body);
      const [updated] = await db.update(generationEngines)
        .set({ ...parsed, updatedAt: new Date() } as any)
        .where(eq(generationEngines.slug, slug))
        .returning();
      if (!updated) return res.status(404).json({ error: "Motor ikke funnet" });
      res.json(updated);
    } catch (error: any) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      console.error("Failed to update engine:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere motor" });
    }
  });

  app.get("/api/creative-intelligence/engines/stats", requireAdmin, async (_req, res) => {
    try {
      const stats = await getEngineStats();
      res.json(stats);
    } catch (error) {
      console.error("Failed to fetch engine stats:", error);
      res.status(500).json({ error: "Kunne ikke hente motorstatistikk" });
    }
  });

  app.post("/api/creative-intelligence/generate", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        prompt: z.string().min(1),
        type: z.enum(["image", "video"]).default("image"),
        preferredEngine: z.string().optional(),
        width: z.number().optional(),
        height: z.number().optional(),
        quality: z.enum(["standard", "high"]).optional(),
        contentType: z.string().optional(),
        qualityGate: z.object({
          enabled: z.boolean().default(false),
          threshold: z.number().min(0).max(100).optional(),
          maxAttempts: z.number().min(1).max(5).optional(),
          targetAudience: z.string().optional(),
          intendedMessage: z.string().optional(),
        }).optional(),
      });

      const parsed = schema.parse(req.body);

      const request: GenerationRequest = {
        prompt: parsed.prompt,
        type: parsed.type,
        preferredEngine: parsed.preferredEngine,
        params: parsed.type === "image"
          ? {
              prompt: parsed.prompt,
              width: parsed.width,
              height: parsed.height,
              quality: parsed.quality,
              contentType: parsed.contentType,
            }
          : {
              prompt: parsed.prompt,
              mode: "text-to-video" as const,
            },
        qualityGateConfig: parsed.qualityGate
          ? {
              enabled: parsed.qualityGate.enabled,
              threshold: parsed.qualityGate.threshold,
              maxAttempts: parsed.qualityGate.maxAttempts,
              targetAudience: parsed.qualityGate.targetAudience,
              intendedMessage: parsed.qualityGate.intendedMessage,
            }
          : undefined,
      };

      const result = await runGenerationPipeline(request);
      res.json(result);
    } catch (error: any) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      console.error("Failed to run generation pipeline:", error);
      res.status(500).json({ error: "Generering feilet" });
    }
  });

  app.get("/api/creative-intelligence/quality-gate/history", requireAdmin, async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 20;
      const evaluations = await db.select().from(qualityGateEvaluations)
        .orderBy(descOrder(qualityGateEvaluations.createdAt))
        .limit(limit);
      res.json(evaluations);
    } catch (error) {
      console.error("Failed to fetch quality gate history:", error);
      res.status(500).json({ error: "Kunne ikke hente kvalitetshistorikk" });
    }
  });

  app.get("/api/creative-intelligence/generation-history/:groupId", requireAdmin, async (req, res) => {
    try {
      const history = await getGenerationHistory(req.params.groupId);
      res.json(history);
    } catch (error) {
      console.error("Failed to fetch generation history:", error);
      res.status(500).json({ error: "Kunne ikke hente genereringshistorikk" });
    }
  });

  app.put("/api/creative-intelligence/gallery/:id/reference", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const schema = z.object({
        isCanonicalReference: z.boolean(),
        referenceAngle: z.enum(["front", "side", "detail", "tablet", "label", "top"]).optional(),
        referenceType: z.enum(["product", "packaging", "ingredient", "lifestyle"]).optional(),
      });
      const parsed = schema.parse(req.body);

      await db.execute(
        sql`UPDATE brand_gallery_assets SET 
          is_canonical_reference = ${parsed.isCanonicalReference ? 'true' : 'false'},
          reference_angle = ${parsed.referenceAngle || null},
          reference_type = ${parsed.referenceType || null}
        WHERE id = ${id}`
      );

      const [updated] = await db.select().from(brandGalleryAssets).where(eq(brandGalleryAssets.id, id));
      res.json(updated);
    } catch (error: any) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      console.error("Failed to update reference status:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere referansestatus" });
    }
  });

  app.get("/api/creative-intelligence/product-references", requireAdmin, async (req, res) => {
    try {
      const productId = req.query.productId as string | undefined;
      const refs = await db.execute(
        sql`SELECT * FROM brand_gallery_assets WHERE is_canonical_reference = 'true' ${
          productId ? sql`AND product_id = ${productId}` : sql``
        } ORDER BY reference_angle, created_at DESC`
      );
      res.json(refs.rows || []);
    } catch (error) {
      console.error("Failed to fetch product references:", error);
      res.status(500).json({ error: "Kunne ikke hente produktreferanser" });
    }
  });

  // Task #360 — Kreativ-feedback-pipeline. Lagrer rating + valgfri judge-LLM-vurdering.
  app.post("/api/ai/creative/feedback", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCreativeFeedbackSchema.parse({
        ...req.body,
        raterId: req.body?.raterId ?? req.session.userId ?? null,
      });

      const creative = await storage.getAdCreative(parsed.creativeId);
      if (!creative) {
        return res.status(404).json({ error: "Kreativ ikke funnet" });
      }

      const feedback = await storage.createCreativeFeedback(parsed);

      const runJudge = req.body?.runJudge !== false && process.env.OPENAI_API_KEY;
      if (runJudge) {
        const judgeText = [
          `Headline: ${creative.headline ?? "(ingen)"}`,
          `Primær tekst: ${creative.primaryText ?? "(ingen)"}`,
          `Beskrivelse: ${creative.description ?? "(ingen)"}`,
          `CTA: ${creative.callToAction ?? "(ingen)"}`,
          `Reviewer-rating (1-5): ${parsed.rating}`,
          `Reviewer-notater: ${parsed.notes ?? "(ingen)"}`,
        ].join("\n");

        try {
          const result = await callAI({
            forceProvider: "openai",
            maxTokens: 400,
            temperature: 0.2,
            system:
              "Du er en streng kreativ direktør for premium norsk hudpleie. Vurder annonsekreativen på en skala 0-10 (heltall) basert på hook, klarhet, troverdighet og merkevareharmoni. Returner JSON: {\"score\": number, \"notes\": string}.",
            messages: [{ role: "user", content: judgeText }],
          });

          let score: number | null = null;
          let notes: string | null = result.text?.slice(0, 1000) ?? null;
          const jsonMatch = result.text.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            try {
              const parsedJson = JSON.parse(jsonMatch[0]);
              const rawScore = Number(parsedJson.score);
              if (Number.isFinite(rawScore)) {
                score = Math.max(0, Math.min(10, rawScore));
              }
              if (typeof parsedJson.notes === "string") {
                notes = parsedJson.notes.slice(0, 1000);
              }
            } catch {
              // beholder rå tekst
            }
          }

          if (score !== null || notes) {
            await storage.updateCreativeFeedbackJudge(feedback.id, {
              judgeScore: score,
              judgeNotes: notes,
              judgeModel: OPENAI_FALLBACK_MODEL,
            });
            return res.status(201).json({
              ...feedback,
              judgeScore: score,
              judgeNotes: notes,
              judgeModel: OPENAI_FALLBACK_MODEL,
            });
          }
        } catch (judgeError) {
          console.warn("[CreativeFeedback] Judge LLM failed:", judgeError);
        }
      }

      res.status(201).json(feedback);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to save creative feedback:", error);
      res.status(500).json({ error: "Kunne ikke lagre feedback" });
    }
  });

  app.get("/api/ai/creative/feedback", requireAdmin, async (req, res) => {
    try {
      const creativeId = (req.query.creativeId as string | undefined)?.trim();
      if (!creativeId) {
        return res.status(400).json({ error: "creativeId mangler" });
      }
      const [feedback, summary] = await Promise.all([
        storage.getFeedbackByCreative(creativeId),
        storage.getFeedbackSummaryByCreative(creativeId),
      ]);
      res.json({ feedback, summary });
    } catch (error) {
      console.error("Failed to fetch creative feedback:", error);
      res.status(500).json({ error: "Kunne ikke hente feedback" });
    }
  });

  seedDefaultEngines().catch(err => {
    console.error("[GenerationRouter] Failed to seed engines on startup:", err);
  });
}
