import type { Express } from "express";
import { z } from "zod";
import { eq, and, desc, ne } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { db } from "../db";
import {
  articleBlueprints,
  contentPlanItems,
  topicClusters,
  articles,
  type ArticleBlueprint,
  type BlueprintAngleAlternative,
  type BlueprintImageConcept,
  type BlueprintInternalLink,
  type BlueprintExternalSource,
  BLUEPRINT_FUNNEL_STAGES,
  BLUEPRINT_INTENT_TYPES,
  BLUEPRINT_CLUSTER_ROLES,
} from "@shared/schema";
import { logger } from "../logger";
import { routeModelCall, parseJsonArray } from "../engines/model-router";

const SOURCE_LIBRARY: Array<{ name: string; url: string; authority: number; tags: string[] }> = [
  { name: "PubMed", url: "https://pubmed.ncbi.nlm.nih.gov", authority: 95, tags: ["betakaroten", "vitamin", "carotenoid", "klinisk", "studie", "forskning"] },
  { name: "EFSA", url: "https://www.efsa.europa.eu", authority: 92, tags: ["sikkerhet", "tilsetningsstoff", "kosttilskudd", "regulering", "betakaroten"] },
  { name: "FHI Folkehelseinstituttet", url: "https://www.fhi.no", authority: 90, tags: ["folkehelse", "norge", "anbefaling", "ernæring", "vitamin"] },
  { name: "Helsenorge", url: "https://www.helsenorge.no", authority: 85, tags: ["helse", "norge", "anbefaling"] },
  { name: "Helsedirektoratet", url: "https://www.helsedirektoratet.no", authority: 88, tags: ["kostråd", "norge", "anbefaling"] },
  { name: "NIH Office of Dietary Supplements", url: "https://ods.od.nih.gov", authority: 93, tags: ["kosttilskudd", "vitamin", "mineral", "carotenoid"] },
  { name: "Cochrane Library", url: "https://www.cochranelibrary.com", authority: 94, tags: ["meta-analyse", "evidens", "studie"] },
  { name: "Mattilsynet", url: "https://www.mattilsynet.no", authority: 88, tags: ["mat", "norge", "tilsetningsstoff"] },
  { name: "Healthline", url: "https://www.healthline.com", authority: 70, tags: ["helse", "vitamin", "kosttilskudd"] },
  { name: "VKM (Vitenskapskomiteen)", url: "https://vkm.no", authority: 86, tags: ["norge", "risikovurdering", "ernæring"] },
];

const WIDGET_SUGGESTIONS: Record<string, string[]> = {
  informational: ["FAQ", "Definitions", "Stats", "TableOfContents"],
  commercial: ["FAQ", "ProsCons", "Comparison", "CTA"],
  transactional: ["CTA", "ProsCons", "Checklist", "Stats"],
  navigational: ["TableOfContents", "FAQ"],
};

function detectIntent(keyword: string): "informational" | "commercial" | "transactional" {
  const k = keyword.toLowerCase();
  if (/(kjøp|bestill|pris|tilbud|rabatt|levering|nettbutikk)/.test(k)) return "transactional";
  if (/(beste|test|sammenligning|anmeldelse|review|topp \d|vs|alternativ)/.test(k)) return "commercial";
  return "informational";
}

function detectFunnelStage(keyword: string, intent: string): "TOFU" | "MOFU" | "BOFU" {
  if (intent === "transactional") return "BOFU";
  if (intent === "commercial") return "MOFU";
  const k = keyword.toLowerCase();
  if (/(hva er|guide|introduksjon|forklart|nybegynner|grunnleggende)/.test(k)) return "TOFU";
  return "MOFU";
}

function pickSources(keyword: string): BlueprintExternalSource[] {
  const k = keyword.toLowerCase();
  const tokens = k.split(/\s+/).filter(t => t.length > 3);
  const scored = SOURCE_LIBRARY.map(src => {
    let score = 0;
    for (const tag of src.tags) {
      for (const tok of tokens) {
        if (tok.includes(tag) || tag.includes(tok)) score += 1;
      }
    }
    return { src, score };
  }).sort((a, b) => (b.score - a.score) || (b.src.authority - a.src.authority));

  return scored.slice(0, 5).map(({ src, score }) => ({
    name: src.name,
    url: src.url,
    authority: src.authority,
    approved: score > 0 || src.authority >= 88,
    reason: score > 0 ? `Matcher ${score} signal(er) i søkeordet` : `Høy autoritet (${src.authority})`,
  }));
}

async function suggestInternalLinksForKeyword(keyword: string, categoryId: string | null): Promise<BlueprintInternalLink[]> {
  const stop = new Set(["og", "i", "er", "det", "en", "et", "på", "for", "med", "som", "av", "til", "den", "de", "har", "kan", "om", "fra"]);
  const tokens = keyword.toLowerCase().split(/\s+/).filter(t => t.length > 3 && !stop.has(t));
  const baseQuery = db.select({
    id: articles.id,
    title: articles.title,
    slug: articles.slug,
    keywords: articles.keywords,
    excerpt: articles.excerpt,
    categoryId: articles.categoryId,
    pillarArticleId: articles.pillarArticleId,
    clusterRole: articles.clusterRole,
  }).from(articles).where(eq(articles.status, "published"));

  const all = await baseQuery;
  if (all.length === 0) return [];

  const scored = all.map(a => {
    let score = 0;
    const reasons: string[] = [];
    const haystack = `${a.title} ${a.keywords || ""} ${a.excerpt || ""}`.toLowerCase();
    let kwHits = 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) kwHits += 1;
    }
    if (kwHits > 0) {
      score += kwHits * 1.5;
      reasons.push(`${kwHits} nøkkelord-treff`);
    }
    if (categoryId && a.categoryId === categoryId) {
      score += 2;
      reasons.push("Samme kategori");
    }
    if (a.clusterRole === "pillar") {
      score += 1;
      reasons.push("Pillar-artikkel");
    }

    let suggestedAnchor = a.title;
    if (a.keywords) {
      const firstKw = a.keywords.split(",")[0].trim();
      if (firstKw.length > 5 && firstKw.length < 60) {
        suggestedAnchor = firstKw.charAt(0).toUpperCase() + firstKw.slice(1);
      }
    }

    return {
      slug: a.slug,
      title: a.title,
      relevanceScore: Math.round(score * 100) / 100,
      reason: reasons.join(", ") || "Relatert tema",
      suggestedAnchor,
      approved: false,
    } as BlueprintInternalLink;
  }).filter(s => s.relevanceScore > 0).sort((a, b) => b.relevanceScore - a.relevanceScore).slice(0, 7);

  if (scored.length > 0) {
    scored.slice(0, 4).forEach(s => { s.approved = true; });
  }
  return scored;
}

async function generateAngleAlternatives(keyword: string, audience: string | null, intent: string, funnel: string): Promise<BlueprintAngleAlternative[]> {
  try {
    const prompt = `Du er en SEO-strateg for Royal Tan (premium betakaroten-kosttilskudd).
Generer 3 ulike redaksjonelle vinklinger for en artikkel om "${keyword}".

Kontekst:
- Målgruppe: ${audience || "Norske voksne 30-55 år som vil ha trygg, jevn brunfarge og hudglød"}
- Søkeintensjon: ${intent}
- Funnel-stadie: ${funnel}
- Tone: nordisk minimalisme, faktabasert, premium luksus, ingen medisinske påstander

Returner kun JSON-array med 3 objekter:
[{
  "title": "Foreslått artikkeltittel",
  "hook": "Førstesetning eller åpningskrok som fanger leseren",
  "rationale": "Kort begrunnelse for hvorfor denne vinklingen passer målgruppen og søkeintensjonen"
}]`;

    const response = await routeModelCall({ tier: "fast", userPrompt: prompt, maxTokens: 1500 });
    const parsed = parseJsonArray(response.text) as Array<Record<string, unknown>>;
    return parsed.slice(0, 3).map(p => ({
      title: String(p.title || ""),
      hook: String(p.hook || ""),
      rationale: String(p.rationale || ""),
    })).filter(a => a.title.length > 0);
  } catch (err: unknown) {
    logger.warn("Blueprints", "Angle generation failed, using fallbacks", { error: String(err) });
    return [
      { title: `${keyword}: alt du trenger å vite`, hook: `Komplett, kildebelagt guide til ${keyword} for nordiske lesere.`, rationale: "Bred informasjons-vinkling som dekker funnel-toppen." },
      { title: `Slik velger du riktig ${keyword}`, hook: `Praktisk veileder for ${keyword} med konkrete beslutningskriterier.`, rationale: "Beslutnings-orientert vinkling som matcher kommersiell intent." },
      { title: `${keyword} — myter og fakta`, hook: `Vi rydder opp i de vanligste misforståelsene om ${keyword}.`, rationale: "Engasjerende vinkling som bygger tillit gjennom faktasjekk." },
    ];
  }
}

async function generateImageConcepts(keyword: string, angle: string): Promise<BlueprintImageConcept[]> {
  try {
    const prompt = `Du er en visuell direktør for Royal Tan (premium betakaroten — nordisk minimalisme, varm gyllen tone).
Foreslå 3 ulike bilde-konsept for forsidebildet til en artikkel.

Søkeord: "${keyword}"
Vinkling: ${angle}

For hvert konsept, velg fra disse alternativene:
- motiv: strand_kyst | basseng_spa | aktiv_utendors | mat_ingredienser | livsstil_venner | morgenrutine_bad | natur_solnedgang | tanning_sol
- composition: narbilde | vidvinkel | ovenfra | detalj_makro | portrett_miljo
- lighting: gyllen_morgen | hard_middag | myk_oversky | solnedgang_gyllen | blatime
- colorTone: varm_gyllen | kjolig_blagronn | jordfarger | pastellmyk | kontrast_frisk

Returner JSON-array med 3 objekter:
[{ "motif": "...", "composition": "...", "lighting": "...", "colorTone": "...", "description": "Kort 1-setnings beskrivelse av motivet" }]`;

    const response = await routeModelCall({ tier: "fast", userPrompt: prompt, maxTokens: 800 });
    const parsed = parseJsonArray(response.text) as Array<Record<string, unknown>>;
    return parsed.slice(0, 3).map(p => ({
      motif: String(p.motif || "morgenrutine_bad"),
      composition: String(p.composition || "narbilde"),
      lighting: String(p.lighting || "gyllen_morgen"),
      colorTone: String(p.colorTone || "varm_gyllen"),
      description: String(p.description || ""),
    }));
  } catch (err: unknown) {
    logger.warn("Blueprints", "Image concept generation failed, using fallbacks", { error: String(err) });
    return [
      { motif: "morgenrutine_bad", composition: "narbilde", lighting: "gyllen_morgen", colorTone: "varm_gyllen", description: "Nærbilde av kapsel i åpen håndflate på badet i morgenlys." },
      { motif: "strand_kyst", composition: "vidvinkel", lighting: "solnedgang_gyllen", colorTone: "varm_gyllen", description: "Nordisk strand i solnedgang som understreker varm hudtone." },
      { motif: "mat_ingredienser", composition: "ovenfra", lighting: "myk_oversky", colorTone: "jordfarger", description: "Skålet flatlay med gulrøtter, søtpotet og kapsler." },
    ];
  }
}

function estimateCost(lengthOverride: string | null, variantsCount: number): { costNok: number; minutes: number } {
  const baseLength = lengthOverride || "medium";
  const baseCost = baseLength === "long" ? 18 : baseLength === "short" ? 8 : 12;
  const baseMinutes = baseLength === "long" ? 7 : baseLength === "short" ? 3 : 5;
  return {
    costNok: baseCost * Math.max(1, variantsCount),
    minutes: baseMinutes * Math.max(1, variantsCount),
  };
}

const upsertBlueprintSchema = z.object({
  contentPlanItemId: z.string().min(1),
  parentBlueprintId: z.string().nullable().optional(),
  variantLabel: z.string().nullable().optional(),
  topic: z.string().min(1),
  primaryKeyword: z.string().min(1),
  angleTitle: z.string().nullable().optional(),
  angleHook: z.string().nullable().optional(),
  angleAlternatives: z.array(z.object({ title: z.string(), hook: z.string(), rationale: z.string() })).nullable().optional(),
  audienceSegment: z.string().nullable().optional(),
  funnelStage: z.enum(BLUEPRINT_FUNNEL_STAGES).nullable().optional(),
  intentType: z.enum(BLUEPRINT_INTENT_TYPES).nullable().optional(),
  topicClusterId: z.string().nullable().optional(),
  clusterRole: z.enum(BLUEPRINT_CLUSTER_ROLES).nullable().optional(),
  toneOverride: z.string().nullable().optional(),
  articleLengthOverride: z.string().nullable().optional(),
  suggestedWidgets: z.array(z.string()).nullable().optional(),
  externalSources: z.array(z.object({
    name: z.string(),
    url: z.string(),
    authority: z.number(),
    approved: z.boolean(),
    reason: z.string().optional(),
  })).nullable().optional(),
  internalLinks: z.array(z.object({
    slug: z.string(),
    title: z.string(),
    relevanceScore: z.number(),
    reason: z.string(),
    suggestedAnchor: z.string(),
    approved: z.boolean(),
  })).nullable().optional(),
  imageConcept: z.object({
    motif: z.string(),
    composition: z.string(),
    lighting: z.string(),
    colorTone: z.string(),
    description: z.string(),
  }).nullable().optional(),
  imageConceptAlternatives: z.array(z.object({
    motif: z.string(),
    composition: z.string(),
    lighting: z.string(),
    colorTone: z.string(),
    description: z.string(),
  })).nullable().optional(),
  estimatedCostNok: z.number().nullable().optional(),
  estimatedTimeMinutes: z.number().nullable().optional(),
  variantsCount: z.number().int().min(1).max(5).nullable().optional(),
  variantInstructions: z.array(z.string()).nullable().optional(),
  notes: z.string().nullable().optional(),
  status: z.enum(["draft", "approved", "used", "archived"]).optional(),
});

export function registerBlueprintRoutes(app: Express): void {
  // Aggregate suggestions for the blueprint editor (does NOT save)
  app.get("/api/admin/blueprints/aggregate/:planItemId", requireAdmin, async (req, res) => {
    try {
      const { planItemId } = req.params;
      const [item] = await db.select().from(contentPlanItems).where(eq(contentPlanItems.id, planItemId)).limit(1);
      if (!item) return res.status(404).json({ message: "Planoppføring ikke funnet" });

      const keyword = item.searchPhrase;
      const audience = item.targetAudienceOverride;
      const intent = item.searchIntent || detectIntent(keyword);
      const funnel = detectFunnelStage(keyword, intent);
      const widgets = WIDGET_SUGGESTIONS[intent] || WIDGET_SUGGESTIONS.informational;
      const sources = pickSources(keyword);
      const internalLinks = await suggestInternalLinksForKeyword(keyword, item.categoryId);

      const [angles, imageConcepts] = await Promise.all([
        generateAngleAlternatives(keyword, audience, intent, funnel),
        generateImageConcepts(keyword, keyword),
      ]);

      const clusters = await db.select({
        id: topicClusters.id,
        name: topicClusters.name,
        primaryKeyword: topicClusters.primaryKeyword,
      }).from(topicClusters).orderBy(desc(topicClusters.updatedAt));

      const cost = estimateCost(item.articleLengthOverride, item.variantsCount || 1);

      res.json({
        planItem: {
          id: item.id,
          searchPhrase: item.searchPhrase,
          categoryId: item.categoryId,
          articleId: item.articleId,
          status: item.status,
          publishDate: item.publishDate,
          articleTemplate: item.articleTemplate,
          contentBrief: item.contentBrief,
          notes: item.notes,
          variantsCount: item.variantsCount || 1,
          pillarArticleId: item.pillarArticleId,
          clusterRole: item.clusterRole,
          toneOverride: item.toneOverride,
          articleLengthOverride: item.articleLengthOverride,
          targetAudienceOverride: item.targetAudienceOverride,
        },
        suggestions: {
          angles,
          audienceSegment: audience || "Norske voksne 30-55 år, helsebevisste, premium-segment",
          funnelStage: funnel,
          intentType: intent,
          widgets,
          externalSources: sources,
          internalLinks,
          imageConcepts,
          clusters,
          estimatedCostNok: cost.costNok,
          estimatedTimeMinutes: cost.minutes,
        },
      });
    } catch (err: unknown) {
      logger.error("Blueprints", "Aggregate failed", { error: String(err) });
      res.status(500).json({ message: "Kunne ikke hente blueprint-forslag" });
    }
  });

  // Full blueprint history for a content plan item (all statuses, sorted nyest først)
  app.get("/api/admin/blueprints/history/:planItemId", requireAdmin, async (req, res) => {
    try {
      const { planItemId } = req.params;
      const rows = await db
        .select({
          id: articleBlueprints.id,
          contentPlanItemId: articleBlueprints.contentPlanItemId,
          articleId: articleBlueprints.articleId,
          parentBlueprintId: articleBlueprints.parentBlueprintId,
          variantLabel: articleBlueprints.variantLabel,
          angleTitle: articleBlueprints.angleTitle,
          angleHook: articleBlueprints.angleHook,
          status: articleBlueprints.status,
          notes: articleBlueprints.notes,
          createdAt: articleBlueprints.createdAt,
          updatedAt: articleBlueprints.updatedAt,
          approvedAt: articleBlueprints.approvedAt,
          usedAt: articleBlueprints.usedAt,
          articleTitle: articles.title,
          articleSlug: articles.slug,
          articleStatus: articles.status,
        })
        .from(articleBlueprints)
        .leftJoin(articles, eq(articleBlueprints.articleId, articles.id))
        .where(eq(articleBlueprints.contentPlanItemId, planItemId))
        .orderBy(desc(articleBlueprints.createdAt));
      res.json(rows);
    } catch (err: unknown) {
      logger.error("Blueprints", "History lookup failed", { error: String(err) });
      res.status(500).json({ message: "Kunne ikke hente blueprint-historikk" });
    }
  });

  // Get blueprint by content plan item id (returns existing or 404)
  app.get("/api/admin/blueprints/by-plan-item/:planItemId", requireAdmin, async (req, res) => {
    try {
      const { planItemId } = req.params;
      const [bp] = await db.select().from(articleBlueprints)
        .where(and(eq(articleBlueprints.contentPlanItemId, planItemId), ne(articleBlueprints.status, "archived")))
        .orderBy(desc(articleBlueprints.createdAt))
        .limit(1);
      if (!bp) return res.status(404).json({ message: "Ingen blueprint for denne planoppføringen" });
      res.json(bp);
    } catch (err: unknown) {
      logger.error("Blueprints", "Lookup failed", { error: String(err) });
      res.status(500).json({ message: "Kunne ikke hente blueprint" });
    }
  });

  // Get blueprint by article id (for hub integration)
  app.get("/api/admin/blueprints/by-article/:articleId", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      const [bp] = await db.select().from(articleBlueprints)
        .where(eq(articleBlueprints.articleId, articleId))
        .orderBy(desc(articleBlueprints.usedAt))
        .limit(1);
      if (!bp) return res.status(404).json({ message: "Ingen blueprint koblet til denne artikkelen" });
      res.json(bp);
    } catch (err: unknown) {
      logger.error("Blueprints", "By-article lookup failed", { error: String(err) });
      res.status(500).json({ message: "Kunne ikke hente blueprint" });
    }
  });

  // Get blueprint by id
  app.get("/api/admin/blueprints/:id", requireAdmin, async (req, res) => {
    try {
      const [bp] = await db.select().from(articleBlueprints).where(eq(articleBlueprints.id, req.params.id)).limit(1);
      if (!bp) return res.status(404).json({ message: "Blueprint ikke funnet" });
      res.json(bp);
    } catch (err: unknown) {
      logger.error("Blueprints", "Read failed", { error: String(err) });
      res.status(500).json({ message: "Kunne ikke hente blueprint" });
    }
  });

  // List sibling articles that share the same parent blueprint (for hub "andre artikler basert på samme blueprint")
  app.get("/api/admin/blueprints/:id/siblings", requireAdmin, async (req, res) => {
    try {
      const [bp] = await db.select().from(articleBlueprints).where(eq(articleBlueprints.id, req.params.id)).limit(1);
      if (!bp) return res.status(404).json({ message: "Blueprint ikke funnet" });
      const parentId = bp.parentBlueprintId || bp.id;
      const siblings = await db.select({
        id: articleBlueprints.id,
        variantLabel: articleBlueprints.variantLabel,
        articleId: articleBlueprints.articleId,
        angleTitle: articleBlueprints.angleTitle,
        status: articleBlueprints.status,
        usedAt: articleBlueprints.usedAt,
      }).from(articleBlueprints).where(
        and(
          ne(articleBlueprints.id, bp.id),
          eq(articleBlueprints.parentBlueprintId, parentId),
        )
      );
      res.json(siblings);
    } catch (err: unknown) {
      logger.error("Blueprints", "Siblings lookup failed", { error: String(err) });
      res.status(500).json({ message: "Kunne ikke hente søsken-blueprints" });
    }
  });

  // Create or update blueprint (upsert by contentPlanItemId for active drafts)
  app.post("/api/admin/blueprints", requireAdmin, async (req, res) => {
    try {
      const data = upsertBlueprintSchema.parse(req.body);

      const [planItem] = await db.select().from(contentPlanItems)
        .where(eq(contentPlanItems.id, data.contentPlanItemId)).limit(1);
      if (!planItem) return res.status(404).json({ message: "Planoppføring ikke funnet" });

      const [existing] = await db.select().from(articleBlueprints)
        .where(and(
          eq(articleBlueprints.contentPlanItemId, data.contentPlanItemId),
          ne(articleBlueprints.status, "used"),
          ne(articleBlueprints.status, "archived"),
        ))
        .orderBy(desc(articleBlueprints.createdAt))
        .limit(1);

      const cost = estimateCost(data.articleLengthOverride || planItem.articleLengthOverride, data.variantsCount || planItem.variantsCount || 1);

      if (existing) {
        const [updated] = await db.update(articleBlueprints).set({
          ...data,
          estimatedCostNok: data.estimatedCostNok ?? cost.costNok,
          estimatedTimeMinutes: data.estimatedTimeMinutes ?? cost.minutes,
          updatedAt: new Date(),
        }).where(eq(articleBlueprints.id, existing.id)).returning();
        return res.json(updated);
      }

      const [created] = await db.insert(articleBlueprints).values({
        ...data,
        estimatedCostNok: data.estimatedCostNok ?? cost.costNok,
        estimatedTimeMinutes: data.estimatedTimeMinutes ?? cost.minutes,
        status: data.status || "draft",
      }).returning();
      res.json(created);
    } catch (err: unknown) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: "Ugyldig data", errors: err.errors });
      logger.error("Blueprints", "Create failed", { error: String(err) });
      res.status(500).json({ message: "Kunne ikke lagre blueprint" });
    }
  });

  // Update existing blueprint
  app.patch("/api/admin/blueprints/:id", requireAdmin, async (req, res) => {
    try {
      const data = upsertBlueprintSchema.partial().parse(req.body);
      const [updated] = await db.update(articleBlueprints).set({
        ...data,
        updatedAt: new Date(),
      }).where(eq(articleBlueprints.id, req.params.id)).returning();
      if (!updated) return res.status(404).json({ message: "Blueprint ikke funnet" });
      res.json(updated);
    } catch (err: unknown) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: "Ugyldig data", errors: err.errors });
      logger.error("Blueprints", "Update failed", { error: String(err) });
      res.status(500).json({ message: "Kunne ikke oppdatere blueprint" });
    }
  });

  // Approve and start generation
  app.post("/api/admin/blueprints/:id/generate", requireAdmin, async (req, res) => {
    try {
      const [bp] = await db.select().from(articleBlueprints).where(eq(articleBlueprints.id, req.params.id)).limit(1);
      if (!bp) return res.status(404).json({ message: "Blueprint ikke funnet" });

      const [planItem] = await db.select().from(contentPlanItems)
        .where(eq(contentPlanItems.id, bp.contentPlanItemId)).limit(1);
      if (!planItem) return res.status(404).json({ message: "Planoppføring ikke funnet" });

      const allowedStatuses = ["approved", "planned", "failed"];
      if (!allowedStatuses.includes(planItem.status)) {
        return res.status(400).json({ message: `Kan ikke generere for status: ${planItem.status}` });
      }

      await db.update(articleBlueprints).set({
        status: "approved",
        approvedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(articleBlueprints.id, bp.id));

      // Variant mode: clone blueprint per requested variant.
      const variantCount = Math.min(Math.max(bp.variantsCount || 1, 1), 5);
      const variantInstructions = bp.variantInstructions || [];
      const childIds: string[] = [];

      if (variantCount > 1) {
        for (let i = 1; i < variantCount; i++) {
          const [child] = await db.insert(articleBlueprints).values({
            contentPlanItemId: bp.contentPlanItemId,
            parentBlueprintId: bp.id,
            variantLabel: `Variant ${i + 1}`,
            topic: bp.topic,
            primaryKeyword: bp.primaryKeyword,
            angleTitle: bp.angleTitle,
            angleHook: bp.angleHook,
            angleAlternatives: bp.angleAlternatives,
            audienceSegment: bp.audienceSegment,
            funnelStage: bp.funnelStage,
            intentType: bp.intentType,
            topicClusterId: bp.topicClusterId,
            clusterRole: bp.clusterRole,
            toneOverride: bp.toneOverride,
            articleLengthOverride: bp.articleLengthOverride,
            suggestedWidgets: bp.suggestedWidgets,
            externalSources: bp.externalSources,
            internalLinks: bp.internalLinks,
            imageConcept: bp.imageConcept,
            imageConceptAlternatives: bp.imageConceptAlternatives,
            estimatedCostNok: bp.estimatedCostNok,
            estimatedTimeMinutes: bp.estimatedTimeMinutes,
            variantsCount: 1,
            variantInstructions: variantInstructions[i] ? [variantInstructions[i]] : null,
            notes: variantInstructions[i] ? `Variant-instruksjon: ${variantInstructions[i]}` : bp.notes,
            status: "approved",
            approvedAt: new Date(),
          }).returning();
          if (child) childIds.push(child.id);
        }
        // Mark parent as variant 1
        await db.update(articleBlueprints).set({
          variantLabel: bp.variantLabel || "Variant 1",
        }).where(eq(articleBlueprints.id, bp.id));
      }

      // Trigger generation for the primary blueprint via the existing pipeline.
      const { processContentPlanItemById } = await import("../scheduler/content-generation");
      processContentPlanItemById(bp.contentPlanItemId).catch(err => {
        logger.error("Blueprints", `Background generation failed for ${bp.contentPlanItemId}`, { error: String(err) });
      });

      res.json({
        success: true,
        message: variantCount > 1
          ? `Generering startet (1 av ${variantCount} varianter — øvrige varianter kan kjøres separat)`
          : "Generering startet",
        blueprintId: bp.id,
        variantBlueprintIds: childIds,
      });
    } catch (err: unknown) {
      logger.error("Blueprints", "Generate failed", { error: String(err) });
      res.status(500).json({ message: "Kunne ikke starte generering" });
    }
  });

  // Archive blueprint
  app.delete("/api/admin/blueprints/:id", requireAdmin, async (req, res) => {
    try {
      const [archived] = await db.update(articleBlueprints).set({
        status: "archived",
        updatedAt: new Date(),
      }).where(eq(articleBlueprints.id, req.params.id)).returning();
      if (!archived) return res.status(404).json({ message: "Blueprint ikke funnet" });
      res.json({ success: true });
    } catch (err: unknown) {
      logger.error("Blueprints", "Archive failed", { error: String(err) });
      res.status(500).json({ message: "Kunne ikke arkivere blueprint" });
    }
  });
}

export async function getActiveBlueprintForPlanItem(planItemId: string): Promise<ArticleBlueprint | null> {
  const [bp] = await db.select().from(articleBlueprints)
    .where(and(
      eq(articleBlueprints.contentPlanItemId, planItemId),
      eq(articleBlueprints.status, "approved"),
    ))
    .orderBy(desc(articleBlueprints.approvedAt))
    .limit(1);
  return bp || null;
}

export async function markBlueprintUsed(blueprintId: string, articleId: string): Promise<void> {
  await db.update(articleBlueprints).set({
    status: "used",
    usedAt: new Date(),
    articleId,
    updatedAt: new Date(),
  }).where(eq(articleBlueprints.id, blueprintId));
}
