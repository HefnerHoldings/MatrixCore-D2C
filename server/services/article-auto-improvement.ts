// Task #2382 (sub-step 7) — Auto-forbedrings-motor
//
// Kjøres etter at en pipeline-kjøring har generert eller oppdatert en
// artikkel. Henter siste kvalitetsrapport (eller kjører critic on-demand
// hvis ingen finnes) og — hvis overall < terskel — kaller
// `generateArticleRefresh` for å forbedre teksten en gang. Lagrer alltid
// resultatet som en ny ArticleQualityReport-rad slik at vi kan vise
// før/etter i Hub.
//
// Designet konservativt: maks ÉN auto-iterasjon per kjøring (ellers
// risikerer vi loop + ukontrollert AI-kost). Bruker `applyHumanPass` på
// outputen før den skrives tilbake til artikkelen.
import { db } from "../db";
import { eq, desc } from "drizzle-orm";
import { articles, articleQualityReports, aiAuditLogs } from "@shared/schema";
import { runFullCritic, type CriticInput } from "../engines/critic-engine";
import { generateArticleRefresh } from "../anthropic";
import { applyHumanPassWithDiff, logHumanPassAudit } from "./content-human-pass";
import { logger } from "../logger";

const TAG = "ArticleAutoImprovement";
const DEFAULT_THRESHOLD = 65;

function buildCriticInput(article: typeof articles.$inferSelect): CriticInput {
  return {
    title: article.title ?? "",
    content: article.content ?? "",
    metaTitle: article.metaTitle ?? "",
    metaDescription: article.metaDescription ?? "",
    keywords: article.keywords ?? "",
    excerpt: article.excerpt ?? "",
  };
}

export interface AutoImproveResult {
  ran: boolean;
  reason?: string;
  beforeScore?: number;
  afterScore?: number;
  improved?: boolean;
}

export async function runAutoImprovementForArticle(
  articleId: string,
  opts: { threshold?: number } = {},
): Promise<AutoImproveResult> {
  const threshold = opts.threshold ?? DEFAULT_THRESHOLD;
  try {
    const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
    if (!article) return { ran: false, reason: "article_not_found" };

    // 1) Kjør kritikeren og lagre baseline-rapporten.
    const baseline = await runFullCritic(buildCriticInput(article));
    await db.insert(articleQualityReports).values({
      articleId,
      overallScore: baseline.overallScore,
      hookStrength: baseline.hookStrength,
      genericityScore: baseline.genericityScore,
      clarityScore: baseline.clarityScore,
      funnelFitScore: baseline.funnelFitScore,
      verdict: baseline.verdict,
      report: baseline as unknown as Record<string, unknown>,
      generatedBy: null,
    });

    if (baseline.overallScore >= threshold) {
      return { ran: false, reason: "above_threshold", beforeScore: baseline.overallScore };
    }

    // 2) Be AI om en forbedret versjon basert på svakhetene.
    const refreshed = await generateArticleRefresh({
      existingTitle: article.title ?? "",
      existingContent: article.content ?? "",
      existingExcerpt: article.excerpt ?? "",
      existingMetaTitle: article.metaTitle ?? "",
      existingMetaDescription: article.metaDescription ?? "",
      keywords: article.keywords ?? "",
      weaknesses: baseline.weaknessReport ?? [],
      improvementSuggestions: baseline.improvementSuggestions ?? [],
    });

    const humanPassDiff = applyHumanPassWithDiff(refreshed.content);
    const polished = humanPassDiff.polishedHtml;

    // 3) Skriv tilbake. `articles` har ikke `updated_at` i schema, men
    //    Drizzle har defaultNow så det settes automatisk her.
    await db.update(articles).set({
      title: refreshed.title,
      content: polished,
      excerpt: refreshed.excerpt,
      metaTitle: refreshed.metaTitle,
      metaDescription: refreshed.metaDescription,
      shortAnswer: refreshed.shortAnswer || article.shortAnswer,
      updatedAt: new Date(),
    }).where(eq(articles.id, articleId));

    // 4) Re-kjør kritikeren og lagre etter-rapporten.
    const after = await runFullCritic({
      ...buildCriticInput(article),
      title: refreshed.title,
      content: polished,
      metaTitle: refreshed.metaTitle,
      metaDescription: refreshed.metaDescription,
      excerpt: refreshed.excerpt,
    });
    await db.insert(articleQualityReports).values({
      articleId,
      overallScore: after.overallScore,
      hookStrength: after.hookStrength,
      genericityScore: after.genericityScore,
      clarityScore: after.clarityScore,
      funnelFitScore: after.funnelFitScore,
      verdict: after.verdict,
      report: after as unknown as Record<string, unknown>,
      generatedBy: null,
    });

    // Task #2414 — Logg human-pass-diffen separat så redaktøren kan
    // se og evt. rulle tilbake fyllord-fjerningen uten å re-generere.
    await logHumanPassAudit({
      articleId,
      diff: humanPassDiff,
      source: "auto_improvement",
    });

    await db.insert(aiAuditLogs).values({
      articleId,
      action: "auto_improvement",
      userMessage: null,
      aiResponse: `Auto-forbedring kjørt: ${baseline.overallScore} → ${after.overallScore}`,
      suggestionType: "auto_improvement",
      suggestionPreview: `Score gikk fra ${baseline.overallScore} til ${after.overallScore}`,
      wasApplied: true,
      metadata: JSON.stringify({
        before: { overall: baseline.overallScore, verdict: baseline.verdict },
        after: { overall: after.overallScore, verdict: after.verdict },
        threshold,
      }),
    });

    return {
      ran: true,
      beforeScore: baseline.overallScore,
      afterScore: after.overallScore,
      improved: after.overallScore > baseline.overallScore,
    };
  } catch (error) {
    logger.warn(TAG, "Auto-improvement feilet", { articleId, error: String(error) });
    return { ran: false, reason: `error: ${String(error)}` };
  }
}
