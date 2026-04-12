import type { Express } from "express";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { logger } from "../logger";
import { suggestionSchema } from "./article-audit";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const DEFAULT_MODEL = "claude-sonnet-4-20250514";

const batchOptimizeSchema = z.object({
  articleId: z.string().min(1),
  suggestions: z.array(suggestionSchema).min(1),
});

export function registerArticleOptimizeRoutes(app: Express) {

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

          if (actionType === "meta_title") {
            const metaPrompt = `Generer en forbedret meta-tittel for artikkelen "${currentArticle.title}".
Krav: 30-60 tegn, inkluder nøkkelord, engasjerende.
Kontekst: ${description}
Returner KUN den nye meta-tittelen, ingen annen tekst.`;
            const metaMsg = await anthropic.messages.create({
              model: DEFAULT_MODEL,
              max_tokens: 120,
              messages: [{ role: "user", content: metaPrompt }],
            });
            const newMetaTitle = metaMsg.content[0].type === "text" ? metaMsg.content[0].text.trim().replace(/^["']|["']$/g, "") : "";
            if (newMetaTitle) {
              const version = await storage.createArticleVersion({
                articleId,
                title: currentArticle.title,
                content: currentArticle.content,
                excerpt: currentArticle.excerpt || "",
                versionNumber: latestVersion + 1,
                createdBy: null,
              });
              await storage.updateArticle(articleId, { metaTitle: newMetaTitle });
              await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            }
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "meta_description") {
            const metaPrompt = `Generer en forbedret meta-beskrivelse for artikkelen "${currentArticle.title}".
Krav: 120-160 tegn, inkluder nøkkelord, tydelig verdiforslag med gjerne spørsmål eller tall.
Kontekst: ${description}
Returner KUN den nye meta-beskrivelsen, ingen annen tekst.`;
            const metaMsg = await anthropic.messages.create({
              model: DEFAULT_MODEL,
              max_tokens: 200,
              messages: [{ role: "user", content: metaPrompt }],
            });
            const newMetaDesc = metaMsg.content[0].type === "text" ? metaMsg.content[0].text.trim().replace(/^["']|["']$/g, "") : "";
            if (newMetaDesc) {
              const version = await storage.createArticleVersion({
                articleId,
                title: currentArticle.title,
                content: currentArticle.content,
                excerpt: currentArticle.excerpt || "",
                versionNumber: latestVersion + 1,
                createdBy: null,
              });
              await storage.updateArticle(articleId, { metaDescription: newMetaDesc });
              await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            }
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "internal_links") {
            const { enhanceWithInternalLinks } = await import("../anthropic");
            const otherArticles = await storage.getArticles({ status: "published" });
            const linkSuggestions = otherArticles
              .filter(a => a.id !== articleId)
              .slice(0, 5)
              .map(a => ({ slug: a.slug, title: a.title, anchor: a.title }));
            if (linkSuggestions.length > 0) {
              const { content: enhancedContent } = await enhanceWithInternalLinks(currentArticle.content || "", linkSuggestions);
              const cleaned = enhancedContent.replace(/^```html?\n?/i, "").replace(/\n?```$/i, "").trim();
              const version = await storage.createArticleVersion({
                articleId,
                title: currentArticle.title,
                content: currentArticle.content,
                excerpt: currentArticle.excerpt || "",
                versionNumber: latestVersion + 1,
                createdBy: null,
              });
              await storage.updateArticle(articleId, { content: cleaned });
              await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            }
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "headings") {
            const { improveArticle } = await import("../anthropic");
            const improved = await improveArticle(
              currentArticle.content || "",
              "Restruktur H2/H3-overskriftene for bedre SEO og lesbarhet. Bruk minst 3 H2-overskrifter, gjerne som spørsmål. Sørg for at nøkkelord er inkludert i overskriftene. Behold all tekst og innhold."
            );
            const cleaned = improved.replace(/^```html?\n?/i, "").replace(/\n?```$/i, "").trim();
            const version = await storage.createArticleVersion({
              articleId,
              title: currentArticle.title,
              content: currentArticle.content,
              excerpt: currentArticle.excerpt || "",
              versionNumber: latestVersion + 1,
              createdBy: null,
            });
            await storage.updateArticle(articleId, { content: cleaned });
            await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "faq") {
            const faqPrompt = `Du er en ekspert på norsk innholdsproduksjon for kosttilskudd og helse.
Artikkelen handler om: "${currentArticle.title}"

Generer 5 vanlige spørsmål og svar (FAQ) for denne artikkelen. Svarene skal være 40-100 ord hver.
Svarene skal være faktabaserte, konkrete og hjelpsomme.

Returner KUN JSON i dette formatet (ingen annen tekst):
[
  {"question": "Spørsmål?", "answer": "Svar her..."},
  {"question": "Spørsmål 2?", "answer": "Svar her..."}
]`;
            const faqMsg = await anthropic.messages.create({
              model: DEFAULT_MODEL,
              max_tokens: 1500,
              messages: [{ role: "user", content: faqPrompt }],
            });
            const faqText = faqMsg.content[0].type === "text" ? faqMsg.content[0].text.trim() : "";
            const jsonMatch = faqText.match(/\[[\s\S]*\]/);
            if (jsonMatch) {
              const faqItems = JSON.parse(jsonMatch[0]);
              const version = await storage.createArticleVersion({
                articleId,
                title: currentArticle.title,
                content: currentArticle.content,
                excerpt: currentArticle.excerpt || "",
                versionNumber: latestVersion + 1,
                createdBy: null,
              });
              await storage.updateArticle(articleId, { faqSchema: faqItems });
              await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            }
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "short_answer") {
            const saPrompt = `Artikkelen handler om: "${currentArticle.title}"

Innledning av artikkelen:
${(currentArticle.content || "").substring(0, 1500)}

Skriv et kortfattet, direkte svar (30-80 ord) på det viktigste spørsmålet artikkelen besvarer.
Inkluder gjerne konkrete tall, tidsrammer eller mengder hvis relevant.
Returner KUN det korte svaret, ingen annen tekst eller overskrift.`;
            const saMsg = await anthropic.messages.create({
              model: DEFAULT_MODEL,
              max_tokens: 200,
              messages: [{ role: "user", content: saPrompt }],
            });
            const shortAnswer = saMsg.content[0].type === "text" ? saMsg.content[0].text.trim() : "";
            if (shortAnswer) {
              const version = await storage.createArticleVersion({
                articleId,
                title: currentArticle.title,
                content: currentArticle.content,
                excerpt: currentArticle.excerpt || "",
                versionNumber: latestVersion + 1,
                createdBy: null,
              });
              await storage.updateArticle(articleId, { shortAnswer });
              await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            }
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "definitions") {
            const defPrompt = `Artikkelen handler om: "${currentArticle.title}"

Generer 3-5 klare definisjoner av nøkkelbegreper som leserne av denne artikkelen bør kjenne til.
Definisjoner skal være 20-50 ord hver og veldig konkrete.

Returner KUN JSON i dette formatet (ingen annen tekst):
[
  {"term": "Begrep", "definition": "Definisjon her..."},
  {"term": "Begrep 2", "definition": "Definisjon her..."}
]`;
            const defMsg = await anthropic.messages.create({
              model: DEFAULT_MODEL,
              max_tokens: 800,
              messages: [{ role: "user", content: defPrompt }],
            });
            const defText = defMsg.content[0].type === "text" ? defMsg.content[0].text.trim() : "";
            const jsonMatch = defText.match(/\[[\s\S]*\]/);
            if (jsonMatch) {
              const defItems = JSON.parse(jsonMatch[0]);
              const version = await storage.createArticleVersion({
                articleId,
                title: currentArticle.title,
                content: currentArticle.content,
                excerpt: currentArticle.excerpt || "",
                versionNumber: latestVersion + 1,
                createdBy: null,
              });
              await storage.updateArticle(articleId, { definitions: defItems });
              await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            }
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "citations") {
            const citPrompt = `Artikkelen handler om: "${currentArticle.title}"

Generer 3-5 relevante kildehenvisninger til autoritative norske eller internasjonale kilder (FHI, EFSA, WHO, PubMed, Helsedirektoratet, Mattilsynet).
Kildene skal være relevante for temaet i artikkelen.

Returner KUN JSON i dette formatet (ingen annen tekst):
[
  {"title": "Kildetittel", "url": "https://...", "publisher": "Utgiver", "year": 2024},
  {"title": "Kildetittel 2", "url": "https://...", "publisher": "Utgiver", "year": 2023}
]`;
            const citMsg = await anthropic.messages.create({
              model: DEFAULT_MODEL,
              max_tokens: 800,
              messages: [{ role: "user", content: citPrompt }],
            });
            const citText = citMsg.content[0].type === "text" ? citMsg.content[0].text.trim() : "";
            const jsonMatch = citText.match(/\[[\s\S]*\]/);
            if (jsonMatch) {
              const citItems = JSON.parse(jsonMatch[0]);
              const version = await storage.createArticleVersion({
                articleId,
                title: currentArticle.title,
                content: currentArticle.content,
                excerpt: currentArticle.excerpt || "",
                versionNumber: latestVersion + 1,
                createdBy: null,
              });
              await storage.updateArticle(articleId, { citations: citItems });
              await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            }
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "fact_density") {
            const { improveArticle } = await import("../anthropic");
            const improved = await improveArticle(
              currentArticle.content || "",
              "Berik artikkelen med flere konkrete tall, statistikker, mengder og fakta. Legg til spesifikke prosenter, studieresultater, mg/µg-verdier, tidsrammer og andre målbare data der det er naturlig. Bruk <strong> rundt viktige tall. Behold eksisterende innhold."
            );
            const cleaned = improved.replace(/^```html?\n?/i, "").replace(/\n?```$/i, "").trim();
            const version = await storage.createArticleVersion({
              articleId,
              title: currentArticle.title,
              content: currentArticle.content,
              excerpt: currentArticle.excerpt || "",
              versionNumber: latestVersion + 1,
              createdBy: null,
            });
            await storage.updateArticle(articleId, { content: cleaned });
            await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "external_links") {
            const { enhanceWithExternalLinks } = await import("../anthropic");
            const keyword = currentArticle.keywords?.split(",")[0]?.trim() || currentArticle.title;
            const { content: enhancedContent } = await enhanceWithExternalLinks(currentArticle.content || "", keyword);
            const cleaned = enhancedContent.replace(/^```html?\n?/i, "").replace(/\n?```$/i, "").trim();
            const version = await storage.createArticleVersion({
              articleId,
              title: currentArticle.title,
              content: currentArticle.content,
              excerpt: currentArticle.excerpt || "",
              versionNumber: latestVersion + 1,
              createdBy: null,
            });
            await storage.updateArticle(articleId, { content: cleaned });
            await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "image_alt") {
            const altPrompt = `Artikkelen handler om: "${currentArticle.title}"
${currentArticle.keywords ? `Nøkkelord: ${currentArticle.keywords}` : ""}

Generer en beskrivende og SEO-optimert alt-tekst for artikkelens forsidebilde.
Krav: 80-125 tegn, inkluder nøkkelord, beskriv hva bildet typisk ville vise for dette temaet.
Returner KUN alt-teksten, ingen annen tekst eller anførsels\u00ADtegn.`;
            const altMsg = await anthropic.messages.create({
              model: DEFAULT_MODEL,
              max_tokens: 150,
              messages: [{ role: "user", content: altPrompt }],
            });
            const newAlt = altMsg.content[0].type === "text" ? altMsg.content[0].text.trim().replace(/^["']|["']$/g, "") : "";
            if (newAlt) {
              const version = await storage.createArticleVersion({
                articleId,
                title: currentArticle.title,
                content: currentArticle.content,
                excerpt: currentArticle.excerpt || "",
                versionNumber: latestVersion + 1,
                createdBy: null,
              });
              await storage.updateArticle(articleId, { featuredImageAlt: newAlt });
              await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            }
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
          }

          if (actionType === "keyword_density") {
            const { improveArticle } = await import("../anthropic");
            const primaryKeyword = currentArticle.keywords?.split(",")[0]?.trim() || "";
            const kwInstruction = primaryKeyword
              ? `Inkluder søkeordet "${primaryKeyword}" mer naturlig i artikkelen. Legg det til i innledningen, ett eller to avsnitt og avslutningen der det passer organisk. Ikke overdriv — maks 1-2 ganger per avsnitt. Behold alt eksisterende innhold.`
              : "Optimaliser nøkkelordtetthet ved å inkludere artikkelens hovedtema mer naturlig og konsekvent gjennom teksten. Behold alt eksisterende innhold.";
            const improved = await improveArticle(currentArticle.content || "", kwInstruction);
            const cleaned = improved.replace(/^```html?\n?/i, "").replace(/\n?```$/i, "").trim();
            const version = await storage.createArticleVersion({
              articleId,
              title: currentArticle.title,
              content: currentArticle.content,
              excerpt: currentArticle.excerpt || "",
              versionNumber: latestVersion + 1,
              createdBy: null,
            });
            await storage.updateArticle(articleId, { content: cleaned });
            await storage.createAiArticleChange({ articleId, versionId: version.id, description, actionType });
            results.push({ suggestionId: suggestion.id, success: true });
            continue;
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
        } catch (err: unknown) {
          logger.error("ArticleOptimize", `Batch optimize error for suggestion ${suggestion.id}`, { error: String(err) });
          results.push({ suggestionId: suggestion.id, success: false, error: "AI-feil" });
        }
      }

      const finalArticle = await storage.getArticleById(articleId);

      let updatedScores: { seoScore?: number; llmScore?: number; readabilityScore?: number } = {};
      if (finalArticle && results.some(r => r.success)) {
        try {
          const { scoreArticle } = await import("../seo-scorer");
          const scores = scoreArticle({
            content: finalArticle.content || "",
            title: finalArticle.title,
            metaTitle: finalArticle.metaTitle,
            metaDescription: finalArticle.metaDescription,
            keywords: finalArticle.keywords,
            featuredImageUrl: finalArticle.featuredImageUrl,
            featuredImageAlt: finalArticle.featuredImageAlt,
            faqSchema: finalArticle.faqSchema,
            shortAnswer: finalArticle.shortAnswer,
            definitions: finalArticle.definitions,
            howToSteps: finalArticle.howToSteps,
            citations: finalArticle.citations,
          });
          updatedScores = {
            seoScore: scores.seoScore,
            llmScore: scores.llmScore,
            readabilityScore: scores.readabilityScore,
          };
          await storage.updateArticle(articleId, {
            seoScore: scores.seoScore,
            llmScore: scores.llmScore,
            readabilityScore: scores.readabilityScore,
            seoDetails: scores.seoDetails as unknown as typeof scores.seoDetails,
            llmDetails: scores.llmDetails as unknown as typeof scores.llmDetails,
            lastScoredAt: new Date(),
          });
        } catch (scoreErr: unknown) {
          logger.error("ArticleOptimize", "Score recalculation error", { error: String(scoreErr) });
        }
      }

      res.json({
        results,
        article: finalArticle ? {
          content: finalArticle.content,
          title: finalArticle.title,
          metaTitle: finalArticle.metaTitle,
          metaDescription: finalArticle.metaDescription,
        } : null,
        updatedScores,
        applied: results.filter(r => r.success).length,
        failed: results.filter(r => !r.success).length,
      });
    } catch (error: unknown) {
      logger.error("ArticleOptimize", "Batch optimize error", { error: String(error) });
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
      } catch (e: unknown) { logger.warn("ArticleOptimize", "Optional operation failed", { error: String(e) }); }
      res.json({ articleId: article.id, title: article.title, excerpt: article.excerpt, seoScore });
    } catch (error: unknown) {
      logger.error("ArticleOptimize", "Generate from outline error", { error: String(error) });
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

      const text = ((msg.content[0] as { type: string; text?: string }).text || "").trim();
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error("Ingen JSON i svar");
      const parsed = JSON.parse(jsonMatch[0]);
      res.json({
        title: parsed.title || keyword,
        excerpt: parsed.excerpt || "",
        outline: Array.isArray(parsed.outline) ? parsed.outline.slice(0, 8) : [],
      });
    } catch (error: unknown) {
      logger.error("ArticleOptimize", "Preview outline error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere forhåndsvisning" });
    }
  });
}
