import type { Express } from "express";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const DEFAULT_MODEL = "claude-sonnet-4-20250514";

const auditRequestSchema = z.object({
  content: z.string().min(1),
  title: z.string().min(1),
  metaTitle: z.string().optional(),
  metaDescription: z.string().optional(),
  keywords: z.string().optional(),
  featuredImageUrl: z.string().optional(),
  featuredImageAlt: z.string().optional(),
  excerpt: z.string().optional(),
});

const suggestionSchema = z.object({
  id: z.string(),
  type: z.string().optional(),
  description: z.string(),
  priority: z.enum(["high", "medium", "low"]).optional().default("medium"),
  action: z.object({
    type: z.string(),
    payload: z.record(z.unknown()).optional().default({}),
  }),
});

const applySuggestionSchema = z.object({
  articleId: z.string().min(1),
  suggestion: suggestionSchema,
});

const batchOptimizeSchema = z.object({
  articleId: z.string().min(1),
  suggestions: z.array(suggestionSchema).min(1),
});

interface AuditCategory {
  id: string;
  label: string;
  score: number;
  maxScore: number;
  status: "good" | "warning" | "bad";
  suggestions: Array<z.infer<typeof suggestionSchema>>;
}

interface AuditResult {
  categories: AuditCategory[];
  overallScore: number;
}

function getScoreStatus(score: number, max: number): "good" | "warning" | "bad" {
  const pct = max > 0 ? (score / max) * 100 : 0;
  if (pct >= 70) return "good";
  if (pct >= 40) return "warning";
  return "bad";
}

export function registerArticleAiRoutes(app: Express) {

  app.get("/api/ai/article-changes/:articleId", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!articleId) {
        return res.status(400).json({ error: "articleId required" });
      }
      const changes = await storage.getAiArticleChanges(articleId, 10);
      res.json({ changes });
    } catch (error) {
      console.error("Get AI changes error:", error);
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
    } catch (error) {
      console.error("Article audit error:", error);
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
    } catch (error) {
      console.error("Apply suggestion error:", error);
      res.status(500).json({ error: "Could not apply suggestion" });
    }
  });

  app.post("/api/ai/batch-optimize", requireAdmin, async (req, res) => {
    try {
      const parsed = batchOptimizeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const { articleId, suggestions } = parsed.data;

      const article = await storage.getArticleById(articleId);
      if (!article) {
        return res.status(404).json({ error: "Article not found" });
      }

      const results: Array<{ suggestionId: string; success: boolean; error?: string }> = [];

      for (const suggestion of suggestions) {
        try {
          const currentArticle = await storage.getArticleById(articleId);
          if (!currentArticle) break;

          const latestVersion = await storage.getLatestVersionNumber(articleId);

          const actionType = suggestion.action?.type || suggestion.type;
          const payload = suggestion.action?.payload || {};
          const description = suggestion.description || "";

          let instruction = "";
          switch (actionType) {
            case "rewrite_section":
              instruction = `Omskriv seksjonen "${payload.sectionHeading || ""}". ${payload.instruction || description}`;
              break;
            case "add_content":
              instruction = `Legg til: ${payload.instruction || description}`;
              break;
            case "improve_meta":
              instruction = `Forbedre meta: ${payload.suggestion || description}`;
              break;
            case "add_links":
              instruction = `Lenker: ${payload.instruction || description}`;
              break;
            case "improve_structure":
              instruction = `Struktur: ${payload.instruction || description}`;
              break;
            case "add_cta":
              instruction = `CTA: ${payload.instruction || description}`;
              break;
            case "improve_seo":
              instruction = `SEO: ${payload.instruction || description}`;
              break;
            default:
              instruction = description;
          }

          if (actionType === "improve_meta") {
            const field = payload.field as string;
            if (field === "metaTitle" || field === "title") {
              const metaPrompt = `Generer en forbedret meta-tittel (maks 60 tegn) for "${currentArticle.title}". ${payload.suggestion || description}. Returner KUN tittelen.`;
              const metaMsg = await anthropic.messages.create({
                model: DEFAULT_MODEL,
                max_tokens: 100,
                messages: [{ role: "user", content: metaPrompt }],
              });
              const newMeta = metaMsg.content[0].type === "text" ? metaMsg.content[0].text.trim() : "";
              const version = await storage.createArticleVersion({
                articleId,
                title: currentArticle.title,
                content: currentArticle.content,
                excerpt: currentArticle.excerpt || "",
                versionNumber: latestVersion + 1,
                createdBy: null,
              });
              if (newMeta) await storage.updateArticle(articleId, { metaTitle: newMeta });
              await storage.createAiArticleChange({
                articleId,
                versionId: version.id,
                description,
                actionType: actionType || "unknown",
              });
            } else if (field === "metaDescription") {
              const metaPrompt = `Generer en forbedret meta-beskrivelse (120-160 tegn) for "${currentArticle.title}". ${payload.suggestion || description}. Returner KUN beskrivelsen.`;
              const metaMsg = await anthropic.messages.create({
                model: DEFAULT_MODEL,
                max_tokens: 200,
                messages: [{ role: "user", content: metaPrompt }],
              });
              const newMeta = metaMsg.content[0].type === "text" ? metaMsg.content[0].text.trim() : "";
              const version = await storage.createArticleVersion({
                articleId,
                title: currentArticle.title,
                content: currentArticle.content,
                excerpt: currentArticle.excerpt || "",
                versionNumber: latestVersion + 1,
                createdBy: null,
              });
              if (newMeta) await storage.updateArticle(articleId, { metaDescription: newMeta });
              await storage.createAiArticleChange({
                articleId,
                versionId: version.id,
                description,
                actionType: actionType || "unknown",
              });
            }

            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          const prompt = `Du er en ekspert innholdsredaktør for Royal Tan (norsk kosttilskuddselskap).

Utfør denne forbedringen:
**Instruksjon:** ${instruction}

**Artikkel-tittel:** ${currentArticle.title}
**Innhold (HTML):**
${currentArticle.content}

Returner den OPPDATERTE artikkelen med HTML. Behold alt eksisterende innhold, men utfør forbedringen.
Returner KUN HTML, ingen markdown eller ekstra tekst.`;

          const message = await anthropic.messages.create({
            model: DEFAULT_MODEL,
            max_tokens: 8192,
            messages: [{ role: "user", content: prompt }],
          });

          let updatedContent = message.content[0].type === "text" ? message.content[0].text : "";
          updatedContent = updatedContent.replace(/^```html?\n?/i, "").replace(/\n?```$/i, "").trim();

          const version = await storage.createArticleVersion({
            articleId,
            title: currentArticle.title,
            content: currentArticle.content,
            excerpt: currentArticle.excerpt || "",
            versionNumber: latestVersion + 1,
            createdBy: null,
          });

          await storage.updateArticle(articleId, { content: updatedContent });

          await storage.createAiArticleChange({
            articleId,
            versionId: version.id,
            description,
            actionType: actionType || "unknown",
          });

          results.push({ suggestionId: suggestion.id, success: true });
        } catch (err) {
          console.error(`Batch optimize error for suggestion ${suggestion.id}:`, err);
          results.push({ suggestionId: suggestion.id, success: false, error: "AI-feil" });
        }
      }

      const finalArticle = await storage.getArticleById(articleId);

      res.json({
        results,
        article: finalArticle ? {
          content: finalArticle.content,
          title: finalArticle.title,
          metaTitle: finalArticle.metaTitle,
          metaDescription: finalArticle.metaDescription,
        } : null,
        applied: results.filter(r => r.success).length,
        failed: results.filter(r => !r.success).length,
      });
    } catch (error) {
      console.error("Batch optimize error:", error);
      res.status(500).json({ error: "Could not batch optimize" });
    }
  });

  app.post("/api/content/generate-from-outline", requireAdmin, async (req, res) => {
    const { keyword, outline, title } = req.body;
    if (!keyword || typeof keyword !== "string") {
      return res.status(400).json({ error: "keyword required" });
    }
    try {
      const { generateArticleOutline, generateFullArticleFromOutline } = await import("../anthropic");
      const existingArticles = await storage.getArticles();
      const existingTitles = existingArticles.map(a => ({ title: a.title, slug: a.slug }));
      const effectiveOutline = outline && Array.isArray(outline) && outline.length > 0
        ? {
            title: title || keyword,
            metaTitle: title || keyword,
            metaDescription: "",
            outline: outline.map((s: string) => ({ heading: s, type: "h2" as const, description: "" })),
            internalLinkSuggestions: [],
            externalLinkSuggestions: [],
            faqItems: [],
            estimatedWordCount: 1200,
          }
        : await generateArticleOutline(keyword, keyword, existingTitles);
      const fullArticle = await generateFullArticleFromOutline(
        keyword, keyword, effectiveOutline, "medium", undefined, undefined, undefined, undefined, undefined,
      );
      const article = await storage.createArticle({
        title: fullArticle.title,
        slug: fullArticle.slug,
        excerpt: fullArticle.excerpt,
        content: fullArticle.content,
        metaTitle: fullArticle.metaTitle,
        metaDescription: fullArticle.metaDescription,
        keywords: fullArticle.keywords,
        categoryId: null,
        status: "draft",
        reviewStatus: "pending_review",
      });
      let seoScore = 0;
      try {
        const { scoreArticle } = await import("../seo-scorer");
        const scores = scoreArticle({
          content: fullArticle.content,
          title: fullArticle.title,
          metaTitle: fullArticle.metaTitle,
          metaDescription: fullArticle.metaDescription,
          keywords: fullArticle.keywords,
          featuredImageUrl: null,
          featuredImageAlt: null,
          faqSchema: fullArticle.faqSchema,
          shortAnswer: fullArticle.shortAnswer,
        });
        seoScore = scores.seoScore;
        const { db } = await import("../db");
        const { articles } = await import("../../shared/schema");
        const { eq } = await import("drizzle-orm");
        await db.update(articles).set({ seoScore: scores.seoScore }).where(eq(articles.id, article.id));
      } catch {}
      res.json({ articleId: article.id, title: article.title, excerpt: article.excerpt, seoScore });
    } catch (error: any) {
      console.error("Generate from outline error:", error);
      res.status(500).json({ error: "Kunne ikke generere artikkel" });
    }
  });

  app.post("/api/content/preview-outline", requireAdmin, async (req, res) => {
    const { keyword } = req.body;
    if (!keyword || typeof keyword !== "string") {
      return res.status(400).json({ error: "keyword required" });
    }
    try {
      const msg = await anthropic.messages.create({
        model: DEFAULT_MODEL,
        max_tokens: 600,
        messages: [{
          role: "user",
          content: `Du er en ekspert på norsk innholdsproduksjon for kosttilskudd og helse. Generer en kortfattet artikkelskisse for søkefrasen: "${keyword}".

Svar KUN med JSON i dette formatet (ingen annen tekst):
{
  "title": "SEO-optimalisert tittel på norsk",
  "excerpt": "1-2 setninger som beskriver artikkelen på norsk",
  "outline": ["Seksjon 1 tittel", "Seksjon 2 tittel", "Seksjon 3 tittel", "Seksjon 4 tittel", "Seksjon 5 tittel"]
}`,
        }],
      });

      const text = (msg.content[0] as any).text?.trim() || "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error("Ingen JSON i svar");
      const parsed = JSON.parse(jsonMatch[0]);
      res.json({
        title: parsed.title || keyword,
        excerpt: parsed.excerpt || "",
        outline: Array.isArray(parsed.outline) ? parsed.outline.slice(0, 8) : [],
      });
    } catch (error: any) {
      console.error("Preview outline error:", error);
      res.status(500).json({ error: "Kunne ikke generere forhåndsvisning" });
    }
  });
}
