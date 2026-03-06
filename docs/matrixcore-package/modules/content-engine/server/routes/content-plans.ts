import type { Express } from "express";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import { isValidId } from "./shared";
import { db } from "../db";
import { eq, desc, and, sql, inArray } from "drizzle-orm";
import {
  pipelineSettings,
  keywordSuggestions,
  contentPlans,
  contentPlanItems,
  aiFeedbackRules,
  categories,
  articles,
} from "@shared/schema";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { logger } from "../logger";

const pipelineSettingsSchema = z.object({
  articlesPerWeek: z.number().int().min(1).max(20).optional(),
  publishDays: z.string().max(500).optional(),
  categoryDistribution: z.string().max(2000).optional(),
  autoPublish: z.boolean().optional(),
  defaultTone: z.string().max(100).optional(),
  defaultLength: z.string().max(50).optional(),
  targetAudience: z.string().max(500).optional(),
  brandVoice: z.string().max(2000).optional(),
  autoGenerateImages: z.boolean().optional(),
  imageStyle: z.string().max(200).optional(),
  seoMinScore: z.number().int().min(0).max(100).optional(),
  readabilityMinScore: z.number().int().min(0).max(100).optional(),
}).passthrough();

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function generateSearchTermsAI(categoryName: string, existingKeywords: string[], count: number = 20) {
  const existingList = existingKeywords.length > 0
    ? `\n\nUnngå disse eksisterende søkeordene:\n${existingKeywords.slice(0, 50).join("\n")}`
    : "";

  const prompt = `Du er en SEO-ekspert for det norske markedet. Generer ${count} long-tail søkefraser for kategorien "${categoryName}" relatert til betakaroten, hudpleie og kosttilskudd.

For hver frase, estimer:
- Månedlig søkevolum i Norge (realistisk, 50-20000)
- Vanskelighetsgrad (1-100, der 100 er hardest)
- Relevans for Royal Tan-kunder (1-10)
- Søkeintensjon (informational/commercial/transactional)
- Estimert månedlig trafikk (søkevolum * estimert CTR basert på ranking)

Fokuser på:
- Naturlig norsk bokmål
- Spørsmål folk søker etter ("hvordan...", "hva er...", "beste...")
- Sesongbaserte søk
- Sammensatte fraser (3+ ord = long-tail)${existingList}

Returner JSON-array:
[{"keyword":"...", "searchVolume":..., "difficulty":..., "relevanceScore":..., "searchIntent":"...", "estimatedTraffic":..., "isLongTail":true}]`;

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 4096,
    messages: [{ role: "user", content: prompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  const jsonMatch = responseText.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse AI-respons");
  }
  return JSON.parse(jsonMatch[0]) as Array<{
    keyword: string;
    searchVolume: number;
    difficulty: number;
    relevanceScore: number;
    searchIntent: string;
    estimatedTraffic: number;
    isLongTail: boolean;
  }>;
}

function getPublishDatesInMonth(year: number, month: number, publishDays: string[]): Date[] {
  const dayMap: Record<string, number> = {
    sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
    thursday: 4, friday: 5, saturday: 6,
  };
  const targetDays = publishDays.map(d => dayMap[d.toLowerCase()]).filter(d => d !== undefined);
  const dates: Date[] = [];
  const daysInMonth = new Date(year, month, 0).getDate();

  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(year, month - 1, day);
    if (targetDays.includes(date.getDay())) {
      dates.push(date);
    }
  }
  return dates;
}

const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export function registerContentPlanRoutes(app: Express) {
  // === Pipeline Settings ===

  app.get("/api/admin/pipeline-settings", requireAdmin, async (_req, res) => {
    try {
      const [existing] = await db.select().from(pipelineSettings).limit(1);
      if (existing) {
        return res.json(existing);
      }
      const [created] = await db.insert(pipelineSettings).values({}).returning();
      res.json(created);
    } catch (error) {
      console.error("Get pipeline settings error:", error);
      res.status(500).json({ error: "Kunne ikke hente innstillinger" });
    }
  });

  app.put("/api/admin/pipeline-settings", requireAdmin, async (req, res) => {
    try {
      const parsed = pipelineSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const [existing] = await db.select().from(pipelineSettings).limit(1);
      if (!existing) {
        const [created] = await db.insert(pipelineSettings).values({
          ...parsed.data,
          updatedAt: new Date(),
        }).returning();
        return res.json(created);
      }
      const [updated] = await db.update(pipelineSettings)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(pipelineSettings.id, existing.id))
        .returning();
      res.json(updated);
    } catch (error) {
      logger.error("ContentPlans", "Update pipeline settings error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere innstillinger" });
    }
  });

  // === Search Terms ===

  app.post("/api/admin/search-terms/generate", requireAdmin, async (req, res) => {
    try {
      const { categoryId, count } = req.body;
      const termCount = Math.min(Math.max(count || 20, 5), 30);

      let categoryName = "generell";
      if (categoryId) {
        const [cat] = await db.select().from(categories).where(eq(categories.id, categoryId)).limit(1);
        if (cat) {
          categoryName = cat.name;
        }
      }

      const existingKw = await db.select({ keyword: keywordSuggestions.keyword }).from(keywordSuggestions);
      const existingKeywords = existingKw.map(k => k.keyword);

      const generated = await generateSearchTermsAI(categoryName, existingKeywords, termCount);

      const saved = [];
      for (const term of generated) {
        const [inserted] = await db.insert(keywordSuggestions).values({
          keyword: term.keyword,
          searchVolume: term.searchVolume,
          difficulty: term.difficulty,
          relevanceScore: term.relevanceScore,
          searchIntent: term.searchIntent,
          estimatedTraffic: term.estimatedTraffic,
          isLongTail: term.isLongTail,
          categoryId: categoryId || null,
          source: "ai_generated",
          approved: false,
          suggested: true,
          used: false,
        }).returning();
        saved.push(inserted);
      }

      res.json({ generated: saved.length, terms: saved });
    } catch (error) {
      console.error("Generate search terms error:", error);
      res.status(500).json({ error: "Kunne ikke generere søkefraser" });
    }
  });

  app.get("/api/admin/search-terms", requireAdmin, async (req, res) => {
    try {
      const { approved, categoryId, intent } = req.query;
      const conditions = [];

      if (approved !== undefined) {
        conditions.push(eq(keywordSuggestions.approved, approved === "true"));
      }
      if (categoryId && typeof categoryId === "string") {
        conditions.push(eq(keywordSuggestions.categoryId, categoryId));
      }
      if (intent && typeof intent === "string") {
        conditions.push(eq(keywordSuggestions.searchIntent, intent));
      }

      let query = db.select().from(keywordSuggestions);
      if (conditions.length > 0) {
        query = query.where(and(...conditions)) as typeof query;
      }
      query = query.orderBy(desc(keywordSuggestions.createdAt)) as typeof query;

      const results = await query;
      res.json(results);
    } catch (error) {
      console.error("Get search terms error:", error);
      res.status(500).json({ error: "Kunne ikke hente søkefraser" });
    }
  });

  app.put("/api/admin/search-terms/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        return res.status(400).json({ error: "Ugyldig ID" });
      }
      const [updated] = await db.update(keywordSuggestions)
        .set(req.body)
        .where(eq(keywordSuggestions.id, id))
        .returning();
      if (!updated) {
        return res.status(404).json({ error: "Søkefrase ikke funnet" });
      }
      res.json(updated);
    } catch (error) {
      console.error("Update search term error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere søkefrase" });
    }
  });

  app.delete("/api/admin/search-terms/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        return res.status(400).json({ error: "Ugyldig ID" });
      }
      await db.delete(keywordSuggestions).where(eq(keywordSuggestions.id, id));
      res.status(204).send();
    } catch (error) {
      console.error("Delete search term error:", error);
      res.status(500).json({ error: "Kunne ikke slette søkefrase" });
    }
  });

  app.post("/api/admin/search-terms/:id/approve", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        return res.status(400).json({ error: "Ugyldig ID" });
      }
      const [updated] = await db.update(keywordSuggestions)
        .set({ approved: true })
        .where(eq(keywordSuggestions.id, id))
        .returning();
      if (!updated) {
        return res.status(404).json({ error: "Søkefrase ikke funnet" });
      }
      res.json(updated);
    } catch (error) {
      console.error("Approve search term error:", error);
      res.status(500).json({ error: "Kunne ikke godkjenne søkefrase" });
    }
  });

  app.post("/api/admin/search-terms/:id/reject", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        return res.status(400).json({ error: "Ugyldig ID" });
      }
      const [updated] = await db.update(keywordSuggestions)
        .set({ approved: false })
        .where(eq(keywordSuggestions.id, id))
        .returning();
      if (!updated) {
        return res.status(404).json({ error: "Søkefrase ikke funnet" });
      }
      res.json(updated);
    } catch (error) {
      console.error("Reject search term error:", error);
      res.status(500).json({ error: "Kunne ikke avvise søkefrase" });
    }
  });

  app.post("/api/admin/search-terms/bulk-approve", requireAdmin, async (req, res) => {
    try {
      const { ids } = req.body;
      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: "Ingen ID-er oppgitt" });
      }
      await db.update(keywordSuggestions)
        .set({ approved: true })
        .where(inArray(keywordSuggestions.id, ids));
      res.json({ approved: ids.length });
    } catch (error) {
      console.error("Bulk approve search terms error:", error);
      res.status(500).json({ error: "Kunne ikke godkjenne søkefraser" });
    }
  });

  // === Content Plans ===

  app.post("/api/admin/content-plans/generate", requireAdmin, async (req, res) => {
    try {
      const { month, year } = req.body;
      if (!month || !year || month < 1 || month > 12) {
        return res.status(400).json({ error: "Ugyldig måned eller år" });
      }

      const [settings] = await db.select().from(pipelineSettings).limit(1);
      const articlesPerWeek = settings?.articlesPerWeek || 3;

      let publishDays: string[];
      try {
        publishDays = settings?.publishDays ? JSON.parse(settings.publishDays) : ["monday", "wednesday", "friday"];
      } catch {
        publishDays = ["monday", "wednesday", "friday"];
      }

      let categoryDistribution: Record<string, number>;
      try {
        categoryDistribution = settings?.categoryDistribution ? JSON.parse(settings.categoryDistribution) : {};
      } catch {
        categoryDistribution = {};
      }

      const allDates = getPublishDatesInMonth(year, month, publishDays);
      const weeksInMonth = Math.ceil(allDates.length / publishDays.length) || 4;
      const maxArticles = articlesPerWeek * weeksInMonth;
      const publishDates = allDates.slice(0, maxArticles);

      if (publishDates.length === 0) {
        return res.status(400).json({ error: "Ingen publiseringsdatoer funnet for valgt måned" });
      }

      const allCategories = await db.select().from(categories);
      const catMap = new Map(allCategories.map(c => [c.name.toLowerCase(), c.id]));
      const catIdMap = new Map(allCategories.map(c => [c.id, c.name]));

      const approvedKeywords = await db.select()
        .from(keywordSuggestions)
        .where(and(
          eq(keywordSuggestions.approved, true),
          eq(keywordSuggestions.used, false),
        ))
        .orderBy(sql`COALESCE(${keywordSuggestions.relevanceScore}, 0) * COALESCE(${keywordSuggestions.estimatedTraffic}, 0) DESC`);

      const hasDistribution = Object.keys(categoryDistribution).length > 0;
      let keywordsByCat: Map<string, typeof approvedKeywords> = new Map();

      if (hasDistribution) {
        for (const kw of approvedKeywords) {
          const catId = kw.categoryId || "uncategorized";
          if (!keywordsByCat.has(catId)) {
            keywordsByCat.set(catId, []);
          }
          keywordsByCat.get(catId)!.push(kw);
        }
      }

      const [plan] = await db.insert(contentPlans).values({
        month,
        year,
        status: "draft",
        totalArticles: publishDates.length,
      }).returning();

      const items = [];
      let keywordIndex = 0;

      for (let i = 0; i < publishDates.length; i++) {
        const pubDate = publishDates[i];
        const dayName = DAY_NAMES[pubDate.getDay()];

        let selectedKeyword = approvedKeywords[keywordIndex];
        let selectedCategoryId: string | null = null;

        if (hasDistribution) {
          const totalPct = Object.values(categoryDistribution).reduce((a, b) => a + b, 0);
          let cumPct = 0;
          const position = (i / publishDates.length) * totalPct;

          for (const [catName, pct] of Object.entries(categoryDistribution)) {
            cumPct += pct;
            if (position < cumPct) {
              const catId = catMap.get(catName.toLowerCase());
              if (catId) {
                selectedCategoryId = catId;
                const catKeywords = keywordsByCat.get(catId) || [];
                if (catKeywords.length > 0) {
                  selectedKeyword = catKeywords.shift()!;
                }
              }
              break;
            }
          }
        }

        if (!selectedKeyword && keywordIndex < approvedKeywords.length) {
          selectedKeyword = approvedKeywords[keywordIndex];
        }

        const difficulty = selectedKeyword?.difficulty;
        let competitionLabel: string | null = null;
        if (difficulty != null) {
          competitionLabel = difficulty < 30 ? "Lav" : difficulty <= 60 ? "Medium" : "Høy";
        }
        const estValue = selectedKeyword?.estimatedTraffic
          ? Math.round(selectedKeyword.estimatedTraffic * 2.5)
          : null;

        const [item] = await db.insert(contentPlanItems).values({
          planId: plan.id,
          keywordId: selectedKeyword?.id || null,
          searchPhrase: selectedKeyword?.keyword || `Artikkel ${i + 1}`,
          categoryId: selectedCategoryId || selectedKeyword?.categoryId || null,
          publishDate: pubDate,
          dayOfWeek: dayName,
          status: "planned",
          estimatedVolume: selectedKeyword?.searchVolume || null,
          estimatedTraffic: selectedKeyword?.estimatedTraffic || null,
          relevanceScore: selectedKeyword?.relevanceScore || null,
          competition: competitionLabel,
          estimatedValue: estValue,
        }).returning();

        items.push(item);

        if (selectedKeyword) {
          await db.update(keywordSuggestions)
            .set({ used: true })
            .where(eq(keywordSuggestions.id, selectedKeyword.id));
          keywordIndex++;
        }
      }

      res.json({ plan, items });
    } catch (error) {
      console.error("Generate content plan error:", error);
      res.status(500).json({ error: "Kunne ikke generere innholdsplan" });
    }
  });

  app.get("/api/admin/content-plans", requireAdmin, async (_req, res) => {
    try {
      const plans = await db.select()
        .from(contentPlans)
        .orderBy(desc(contentPlans.year), desc(contentPlans.month));
      res.json(plans);
    } catch (error) {
      console.error("Get content plans error:", error);
      res.status(500).json({ error: "Kunne ikke hente innholdsplaner" });
    }
  });

  app.get("/api/admin/content-plans/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        return res.status(400).json({ error: "Ugyldig ID" });
      }

      const [plan] = await db.select().from(contentPlans).where(eq(contentPlans.id, id)).limit(1);
      if (!plan) {
        return res.status(404).json({ error: "Innholdsplan ikke funnet" });
      }

      const rawItems = await db.select({
        item: contentPlanItems,
        category: categories,
        keyword: keywordSuggestions,
      })
        .from(contentPlanItems)
        .leftJoin(categories, eq(contentPlanItems.categoryId, categories.id))
        .leftJoin(keywordSuggestions, eq(contentPlanItems.keywordId, keywordSuggestions.id))
        .where(eq(contentPlanItems.planId, id))
        .orderBy(contentPlanItems.publishDate);

      const items = rawItems.map(row => ({
        ...row.item,
        competition: row.item.competition || row.keyword?.difficulty?.toString() || null,
        estimatedValue: row.item.estimatedValue ?? (row.keyword?.estimatedTraffic ? Math.round(row.keyword.estimatedTraffic * 2.5) : null),
      }));

      res.json({ plan, items });
    } catch (error) {
      console.error("Get content plan error:", error);
      res.status(500).json({ error: "Kunne ikke hente innholdsplan" });
    }
  });

  app.put("/api/admin/content-plans/:id/approve", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        return res.status(400).json({ error: "Ugyldig ID" });
      }

      const [updated] = await db.update(contentPlans)
        .set({
          status: "approved",
          approvedBy: req.session.userId || null,
          approvedAt: new Date(),
        })
        .where(eq(contentPlans.id, id))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "Innholdsplan ikke funnet" });
      }

      await db.update(contentPlanItems)
        .set({ status: "approved" })
        .where(and(
          eq(contentPlanItems.planId, id),
          eq(contentPlanItems.status, "planned")
        ));

      res.json(updated);
    } catch (error) {
      console.error("Approve content plan error:", error);
      res.status(500).json({ error: "Kunne ikke godkjenne innholdsplan" });
    }
  });

  app.put("/api/admin/content-plan-items/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        return res.status(400).json({ error: "Ugyldig ID" });
      }

      const allowedFields: Record<string, boolean> = {
        keywordId: true, searchPhrase: true, categoryId: true,
        publishDate: true, dayOfWeek: true, status: true,
        notes: true, estimatedVolume: true, estimatedTraffic: true,
        competition: true, relevanceScore: true, estimatedValue: true,
      };

      const updateData: Record<string, any> = {};
      for (const [key, value] of Object.entries(req.body)) {
        if (allowedFields[key]) {
          if (key === "publishDate" && value) {
            updateData[key] = new Date(value as string);
          } else {
            updateData[key] = value;
          }
        }
      }

      const [updated] = await db.update(contentPlanItems)
        .set(updateData)
        .where(eq(contentPlanItems.id, id))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "Planoppføring ikke funnet" });
      }
      res.json(updated);
    } catch (error) {
      console.error("Update content plan item error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere planoppføring" });
    }
  });

  app.delete("/api/admin/content-plan-items/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        return res.status(400).json({ error: "Ugyldig ID" });
      }
      await db.delete(contentPlanItems).where(eq(contentPlanItems.id, id));
      res.status(204).send();
    } catch (error) {
      console.error("Delete content plan item error:", error);
      res.status(500).json({ error: "Kunne ikke slette planoppføring" });
    }
  });

  // === AI Memory (Feedback Rules) ===

  app.get("/api/admin/ai-memory/rules", requireAdmin, async (_req, res) => {
    try {
      const rules = await db.select()
        .from(aiFeedbackRules)
        .orderBy(desc(aiFeedbackRules.weight), desc(aiFeedbackRules.createdAt));
      res.json(rules);
    } catch (error) {
      console.error("Get AI memory rules error:", error);
      res.status(500).json({ error: "Kunne ikke hente AI-regler" });
    }
  });

  app.post("/api/admin/ai-memory/rules", requireAdmin, async (req, res) => {
    try {
      const { rule, sourceType, sourceId, category, weight, isActive } = req.body;
      if (!rule || typeof rule !== "string" || rule.trim().length === 0) {
        return res.status(400).json({ error: "Regel er påkrevd" });
      }

      const ruleTypeMap: Record<string, string> = {
        tone: "tone", structure: "style", content: "content",
        images: "style", seo: "content",
      };

      const [created] = await db.insert(aiFeedbackRules).values({
        rule: rule.trim(),
        ruleType: ruleTypeMap[category || ""] || "style",
        sourceType: sourceType || "manual",
        sourceId: sourceId || null,
        category: category || null,
        weight: weight ?? 5,
        isActive: isActive ?? true,
      }).returning();

      res.status(201).json(created);
    } catch (error) {
      console.error("Create AI memory rule error:", error);
      res.status(500).json({ error: "Kunne ikke opprette AI-regel" });
    }
  });

  app.put("/api/admin/ai-memory/rules/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        return res.status(400).json({ error: "Ugyldig ID" });
      }

      const allowedFields: Record<string, boolean> = {
        rule: true, category: true, weight: true, isActive: true,
      };

      const updateData: Record<string, any> = {};
      for (const [key, value] of Object.entries(req.body)) {
        if (allowedFields[key]) {
          updateData[key] = value;
        }
      }

      const [updated] = await db.update(aiFeedbackRules)
        .set(updateData)
        .where(eq(aiFeedbackRules.id, id))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "AI-regel ikke funnet" });
      }
      res.json(updated);
    } catch (error) {
      console.error("Update AI memory rule error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere AI-regel" });
    }
  });

  app.delete("/api/admin/ai-memory/rules/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) {
        return res.status(400).json({ error: "Ugyldig ID" });
      }
      await db.delete(aiFeedbackRules).where(eq(aiFeedbackRules.id, id));
      res.status(204).send();
    } catch (error) {
      console.error("Delete AI memory rule error:", error);
      res.status(500).json({ error: "Kunne ikke slette AI-regel" });
    }
  });
}
