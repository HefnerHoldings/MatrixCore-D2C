import type { Express } from "express";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { db } from "../db";
import { articles } from "@shared/schema";
import { logger } from "../logger";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const DEFAULT_MODEL = "claude-sonnet-4-20250514";

export const auditRequestSchema = z.object({
  content: z.string().min(1),
  title: z.string().min(1),
  metaTitle: z.string().optional(),
  metaDescription: z.string().optional(),
  keywords: z.string().optional(),
  featuredImageUrl: z.string().optional(),
  featuredImageAlt: z.string().optional(),
  excerpt: z.string().optional(),
});

export const suggestionSchema = z.object({
  id: z.string(),
  type: z.string().optional(),
  description: z.string(),
  priority: z.enum(["high", "medium", "low"]).optional().default("medium"),
  action: z.object({
    type: z.string(),
    payload: z.record(z.unknown()).optional().default({}),
  }),
});

export const applySuggestionSchema = z.object({
  articleId: z.string().min(1),
  suggestion: suggestionSchema,
});

export interface AuditCategory {
  id: string;
  label: string;
  score: number;
  maxScore: number;
  status: "good" | "warning" | "bad";
  suggestions: Array<z.infer<typeof suggestionSchema>>;
}

export interface AuditResult {
  categories: AuditCategory[];
  overallScore: number;
}

export function getScoreStatus(score: number, max: number): "good" | "warning" | "bad" {
  const pct = max > 0 ? (score / max) * 100 : 0;
  if (pct >= 70) return "good";
  if (pct >= 40) return "warning";
  return "bad";
}

export const SEO_FIX_TYPE_MAP: Record<string, string> = {
  "Tittel": "meta_title",
  "Meta-beskrivelse": "meta_description",
  "Overskriftsstruktur": "headings",
  "Nøkkelord": "keyword_density",
  "Internlenker": "internal_links",
  "Eksternlenker": "external_links",
  "Bilder": "image_alt",
  "Strukturerte data": "faq",
};

export const LLM_FIX_TYPE_MAP: Record<string, string> = {
  "Kort svar (Short Answer)": "short_answer",
  "Faktatetthet": "fact_density",
  "Definisjoner": "definitions",
  "Kildehenvisninger": "citations",
  "FAQ-seksjon": "faq",
};

export function mapDetailToFixType(detailName: string, category: "seo" | "llm"): string | null {
  if (category === "seo") return SEO_FIX_TYPE_MAP[detailName] || null;
  if (category === "llm") return LLM_FIX_TYPE_MAP[detailName] || null;
  return null;
}

export function registerArticleAuditRoutes(app: Express) {

  app.get("/api/admin/articles/fix-opportunities", requireAdmin, async (req, res) => {
    try {
      const { scoreArticle } = await import("../seo-scorer");

      const allArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        status: articles.status,
        content: articles.content,
        metaTitle: articles.metaTitle,
        metaDescription: articles.metaDescription,
        keywords: articles.keywords,
        featuredImageUrl: articles.featuredImageUrl,
        featuredImageAlt: articles.featuredImageAlt,
        faqSchema: articles.faqSchema,
        shortAnswer: articles.shortAnswer,
        definitions: articles.definitions,
        howToSteps: articles.howToSteps,
        citations: articles.citations,
        seoScore: articles.seoScore,
        llmScore: articles.llmScore,
        readabilityScore: articles.readabilityScore,
      }).from(articles);

      const result = allArticles.map((article) => {
        const scores = scoreArticle({
          content: article.content || "",
          title: article.title,
          metaTitle: article.metaTitle,
          metaDescription: article.metaDescription,
          keywords: article.keywords,
          featuredImageUrl: article.featuredImageUrl,
          featuredImageAlt: article.featuredImageAlt,
          faqSchema: article.faqSchema,
          shortAnswer: article.shortAnswer,
          definitions: article.definitions,
          howToSteps: article.howToSteps,
          citations: article.citations,
        });

        const fixes: Array<{
          id: string;
          fixType: string;
          category: string;
          description: string;
          severity: "critical" | "warning";
          detailName: string;
        }> = [];

        (scores.seoDetails || [])
          .filter((d: { status: string }) => d.status === "bad" || d.status === "warning")
          .forEach((d: { name: string; suggestion?: string; score?: number; maxScore?: number; status: string }) => {
            const fixType = mapDetailToFixType(d.name, "seo");
            if (!fixType) return;
            fixes.push({
              id: `${article.id}_seo_${fixType}`,
              fixType,
              category: "SEO",
              description: d.suggestion || `Forbedre ${d.name} (${d.score}/${d.maxScore} poeng)`,
              severity: d.status === "bad" ? "critical" : "warning",
              detailName: d.name,
            });
          });

        (scores.llmDetails || [])
          .filter((d: { status: string }) => d.status === "bad" || d.status === "warning")
          .forEach((d: { name: string; suggestion?: string; score?: number; maxScore?: number; status: string }) => {
            const fixType = mapDetailToFixType(d.name, "llm");
            if (!fixType) return;
            fixes.push({
              id: `${article.id}_llm_${fixType}`,
              fixType,
              category: "LLM",
              description: d.suggestion || `Forbedre ${d.name} (${d.score}/${d.maxScore} poeng)`,
              severity: d.status === "bad" ? "critical" : "warning",
              detailName: d.name,
            });
          });

        const improvementPotential = (
          (100 - (scores.seoScore ?? 50)) * 0.5 +
          (100 - (scores.llmScore ?? 50)) * 0.3 +
          (fixes.filter(f => f.severity === "critical").length * 5)
        );

        return {
          id: article.id,
          title: article.title,
          slug: article.slug,
          status: article.status,
          seoScore: scores.seoScore,
          llmScore: scores.llmScore,
          readabilityScore: scores.readabilityScore,
          conversionScore: (scores as Record<string, unknown>).conversionScore ?? null,
          fixes,
          fixCount: fixes.length,
          criticalCount: fixes.filter(f => f.severity === "critical").length,
          improvementPotential,
        };
      });

      result.sort((a, b) => b.improvementPotential - a.improvementPotential);

      res.json(result);
    } catch (error: unknown) {
      logger.error("ArticleAudit", "Fix opportunities error", { error: String(error) });
      res.status(500).json({ error: "Could not calculate fix opportunities" });
    }
  });

  app.get("/api/ai/article-changes/:articleId", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!articleId) {
        return res.status(400).json({ error: "articleId required" });
      }
      const changes = await storage.getAiArticleChanges(articleId, 10);
      res.json({ changes });
    } catch (error: unknown) {
      logger.error("ArticleAudit", "Get AI changes error", { error: String(error) });
      res.status(500).json({ error: "Could not fetch AI changes" });
    }
  });

  app.post("/api/ai/article-audit", requireAdmin, async (req, res) => {
    try {
      const parsed = auditRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const { content, title, metaTitle, metaDescription, keywords, featuredImageUrl, featuredImageAlt, excerpt } = parsed.data;

      const prompt = `Du er en ekspert innholdsrevisor for et norsk kosttilskuddselskap (Royal Tan / betakaroten).
Analyser følgende artikkel grundig og gi en strukturert vurdering med forbedringsforslag.

**Artikkel-tittel:** ${title}
**Meta-tittel:** ${metaTitle || "(mangler)"}
**Meta-beskrivelse:** ${metaDescription || "(mangler)"}
**Nøkkelord:** ${keywords || "(ingen)"}
**Utdrag:** ${excerpt || "(mangler)"}
**Hovedbilde:** ${featuredImageUrl ? "Ja" : "Nei"}
**Alt-tekst hovedbilde:** ${featuredImageAlt || "(mangler)"}

**Innhold (HTML):**
${content.substring(0, 8000)}

Vurder artikkelen i disse 7 kategoriene og gi score 0-100 + konkrete forbedringsforslag:

1. **innhold** - Innholdskvalitet: Dybde, faktabasert, engasjerende, ordtelling, tone
2. **bilder** - Bildestrategi: Antall bilder, alt-tekster, kontekstuelle bilder, visuell appell
3. **lenker** - Lenkestrategi: Interne lenker, eksterne lenker, ankertekster, autoritative kilder
4. **struktur** - Strukturvurdering: H2/H3-hierarki, avsnittslengde, lister, tabeller, FAQ
5. **seo** - SEO-teknisk: Tittel-lengde, meta-beskrivelse, nøkkelord-plassering, canonical
6. **llm** - LLM/GEO-optimalisering: Kort svar, definisjoner, faktatetthet, modulær struktur, siterbarhet
7. **salg** - Salgstriggere/konvertering: CTAs, produktreferanser, social proof, prisnevning, urgency, tilbudsspråk

For hvert forslag, spesifiser en action-type:
- "rewrite_section" - Omskriv en seksjon (payload: { sectionHeading, instruction })
- "add_content" - Legg til nytt innhold (payload: { position, instruction })
- "improve_meta" - Forbedre meta-data (payload: { field, suggestion })
- "add_links" - Legg til lenker (payload: { instruction })
- "improve_structure" - Forbedre struktur (payload: { instruction })
- "add_cta" - Legg til CTA (payload: { instruction })
- "improve_seo" - Forbedre SEO-element (payload: { instruction })

Returner KUN JSON (ingen markdown):
{
  "categories": [
    {
      "id": "innhold",
      "label": "Innholdskvalitet",
      "score": 65,
      "maxScore": 100,
      "suggestions": [
        {
          "id": "innhold-1",
          "type": "rewrite_section",
          "description": "Kort, konkret beskrivelse av forslaget",
          "priority": "high",
          "action": {
            "type": "rewrite_section",
            "payload": { "sectionHeading": "Hva er betakaroten?", "instruction": "Gjør avsnittet mer engasjerende med tall og fakta" }
          }
        }
      ]
    }
  ],
  "overallScore": 62
}

Gi 1-3 forslag per kategori. Prioriter de viktigste forbedringene. Vær konkret og handlingsbar.`;

      const message = await anthropic.messages.create({
        model: DEFAULT_MODEL,
        max_tokens: 4096,
        messages: [{ role: "user", content: prompt }],
      });

      const responseText = message.content[0].type === "text" ? message.content[0].text : "";
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return res.status(500).json({ error: "Could not parse AI response" });
      }

      const result: AuditResult = JSON.parse(jsonMatch[0]);

      result.categories.forEach(cat => {
        cat.status = getScoreStatus(cat.score, cat.maxScore);
      });

      res.json(result);
    } catch (error: unknown) {
      logger.error("ArticleAudit", "Article audit error", { error: String(error) });
      res.status(500).json({ error: "Could not audit article" });
    }
  });

  app.post("/api/ai/apply-suggestion", requireAdmin, async (req, res) => {
    try {
      const parsed = applySuggestionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const { articleId, suggestion } = parsed.data;

      const article = await storage.getArticleById(articleId);
      if (!article) {
        return res.status(404).json({ error: "Article not found" });
      }

      const latestVersion = await storage.getLatestVersionNumber(articleId);

      const actionType = suggestion.action?.type || suggestion.type;
      const payload = suggestion.action?.payload || {};
      const description = suggestion.description || "";

      let instruction = "";
      switch (actionType) {
        case "rewrite_section":
          instruction = `Omskriv seksjonen under overskriften "${payload.sectionHeading || ""}". ${payload.instruction || description}`;
          break;
        case "add_content":
          instruction = `Legg til nytt innhold. Plassering: ${payload.position || "der det passer best"}. ${payload.instruction || description}`;
          break;
        case "improve_meta":
          instruction = `Forbedre meta-feltet "${payload.field || ""}". Forslag: ${payload.suggestion || description}`;
          break;
        case "add_links":
          instruction = `Legg til lenker i artikkelen. ${payload.instruction || description}`;
          break;
        case "improve_structure":
          instruction = `Forbedre strukturen i artikkelen. ${payload.instruction || description}`;
          break;
        case "add_cta":
          instruction = `Legg til en call-to-action. ${payload.instruction || description}`;
          break;
        case "improve_seo":
          instruction = `Forbedre SEO-elementene. ${payload.instruction || description}`;
          break;
        default:
          instruction = description;
      }

      const prompt = `Du er en ekspert innholdsredaktør for et norsk kosttilskuddselskap (Royal Tan / betakaroten).

Utfør følgende forbedring på artikkelen:

**Instruksjon:** ${instruction}

**Nåværende artikkel-tittel:** ${article.title}
**Nåværende innhold (HTML):**
${article.content}

Returner den OPPDATERTE artikkelen med HTML-formatering. Behold alt eksisterende innhold, men utfør forbedringen.
Returner KUN HTML-innholdet, ingen ekstra tekst eller markdown.`;

      const message = await anthropic.messages.create({
        model: DEFAULT_MODEL,
        max_tokens: 8192,
        messages: [{ role: "user", content: prompt }],
      });

      let updatedContent = message.content[0].type === "text" ? message.content[0].text : "";

      updatedContent = updatedContent.replace(/^```html?\n?/i, "").replace(/\n?```$/i, "").trim();

      let updatedTitle = article.title;
      let updatedMetaTitle = article.metaTitle;
      let updatedMetaDescription = article.metaDescription;

      if (actionType === "improve_meta") {
        const field = payload.field as string;
        if (field === "title" || field === "metaTitle") {
          const metaPrompt = `Generer en forbedret meta-tittel (maks 60 tegn) for artikkelen "${article.title}". Forslag: ${payload.suggestion || description}. Returner KUN tittelen, ingen ekstra tekst.`;
          const metaMsg = await anthropic.messages.create({
            model: DEFAULT_MODEL,
            max_tokens: 100,
            messages: [{ role: "user", content: metaPrompt }],
          });
          const newMeta = metaMsg.content[0].type === "text" ? metaMsg.content[0].text.trim() : "";
          if (newMeta) updatedMetaTitle = newMeta;
          updatedContent = article.content;
        } else if (field === "metaDescription") {
          const metaPrompt = `Generer en forbedret meta-beskrivelse (120-160 tegn) for artikkelen "${article.title}". Forslag: ${payload.suggestion || description}. Returner KUN beskrivelsen, ingen ekstra tekst.`;
          const metaMsg = await anthropic.messages.create({
            model: DEFAULT_MODEL,
            max_tokens: 200,
            messages: [{ role: "user", content: metaPrompt }],
          });
          const newMeta = metaMsg.content[0].type === "text" ? metaMsg.content[0].text.trim() : "";
          if (newMeta) updatedMetaDescription = newMeta;
          updatedContent = article.content;
        }
      }

      const version = await storage.createArticleVersion({
        articleId,
        title: article.title,
        content: article.content,
        excerpt: article.excerpt || "",
        versionNumber: latestVersion + 1,
        createdBy: null,
      });

      await storage.updateArticle(articleId, {
        content: updatedContent,
        metaTitle: updatedMetaTitle,
        metaDescription: updatedMetaDescription,
      });

      const aiChange = await storage.createAiArticleChange({
        articleId,
        versionId: version.id,
        description,
        actionType: actionType || "unknown",
      });

      res.json({
        content: updatedContent,
        title: updatedTitle,
        metaTitle: updatedMetaTitle,
        metaDescription: updatedMetaDescription,
        versionNumber: latestVersion + 1,
        changeDescription: description,
        changeId: aiChange.id,
        changeTimestamp: aiChange.createdAt,
      });
    } catch (error: unknown) {
      logger.error("ArticleAudit", "Apply suggestion error", { error: String(error) });
      res.status(500).json({ error: "Could not apply suggestion" });
    }
  });
}
