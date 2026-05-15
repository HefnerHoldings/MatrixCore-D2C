import { storage } from "../storage";
import { generateArticle, generateArticleCTA, generateArticleComplete, generatePerformanceInsights, generateArticleRefresh, enhanceWithInternalLinks } from "../anthropic";
import { generateArticleFeaturedImage, processArticleImages } from "../image-pipeline";
import type { ContentSchedule } from "@shared/schema";
import { contentPlanItems, articles, magicLinks, pipelineSettings, users, aiFeedbackRules, pageViews } from "@shared/schema";
import { db } from "../db";
import { eq, and, lte, sql, gte, inArray, lt } from "drizzle-orm";
import { sendReviewEmail } from "../email";
import crypto from "crypto";
import { logger } from "../logger";
import {
  selectNextWritingStyle,
  selectNextImageStyle,
  recordContentCost,
  calculateNextRunTime,
  getRandomKeyword,
  getRandomCategoryId,
} from "./content-pipeline";

export async function processContentPlanItemById(itemId: string): Promise<{ success: boolean; articleId?: string; error?: string }> {
  // Task #643 — test-injection-seam. Integrasjonstester for
  // content-pipelines-runner installerer en stub via test-stubs-
  // registret slik at vi kan verifisere runner-glue uten å invokere
  // ekte LLM-kall. Catch-en dekker BARE selve dynamiske importen —
  // feil i stub-kallet skal forplante seg videre slik at testen
  // tydelig viser at stuben feilet.
  let stub: ReturnType<typeof import("../services/automation/test-stubs").getRuntimeStub<"contentGen">> = null;
  try {
    const mod = await import("../services/automation/test-stubs");
    stub = mod.getRuntimeStub("contentGen");
  } catch { /* registry-modulen kunne ikke lastes — fall through */ }
  if (stub) return await stub(itemId);
  const [item] = await db.select().from(contentPlanItems).where(eq(contentPlanItems.id, itemId)).limit(1);
  if (!item) return { success: false, error: "Planoppføring ikke funnet" };

  const allowedStatuses = ["approved", "planned", "failed"];
  if (!allowedStatuses.includes(item.status)) {
    return { success: false, error: `Kan ikke generere for status: ${item.status}` };
  }

  const updateResult = await db.update(contentPlanItems)
    .set({ status: "generating", lastError: null, generationStage: "Starter..." })
    .where(and(eq(contentPlanItems.id, itemId), inArray(contentPlanItems.status, allowedStatuses)))
    .returning({ id: contentPlanItems.id });

  if (updateResult.length === 0) {
    return { success: false, error: "Oppføringen er allerede under generering" };
  }

  const setStage = async (stage: string) => {
    await db.update(contentPlanItems).set({ generationStage: stage }).where(eq(contentPlanItems.id, itemId));
  };

  // Snapshot run row for this single-item generation.
  const [snapshotSettings] = await db.select().from(pipelineSettings).limit(1);
  const estimatedCost = await storage.getEstimatedRunCostNok();
  const runRecord = await storage.createScheduleRun({
    scheduleId: null,
    status: "running",
    articleId: null,
    keyword: item.searchPhrase,
    categoryId: item.categoryId ?? null,
    imageGenerated: false,
    errorMessage: null,
    mode: "single",
    settingsSnapshot: {
      planItemId: item.id,
      defaultTone: snapshotSettings?.defaultTone ?? null,
      defaultLength: snapshotSettings?.defaultLength ?? null,
      defaultAudience: snapshotSettings?.defaultAudience ?? null,
      brandMentionLevel: snapshotSettings?.brandMentionLevel ?? null,
      imagePreference: snapshotSettings?.imagePreference ?? null,
      autoPublish: snapshotSettings?.autoPublish ?? null,
      publishDate: item.publishDate ? new Date(item.publishDate).toISOString() : null,
      template: item.articleTemplate ?? null,
      toneOverride: item.toneOverride ?? null,
      articleLengthOverride: item.articleLengthOverride ?? null,
    },
    costEstimatedNok: estimatedCost > 0 ? estimatedCost : null,
    costActualNok: null,
    qualityAvg: null,
    imageQualityAvg: null,
    manualEditsCount: 0,
    suggestionsGenerated: [],
    suggestionsAccepted: [],
  });

  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);

    // Blueprint takes precedence over per-item overrides which take precedence over pipeline defaults.
    let activeBlueprint: import("@shared/schema").ArticleBlueprint | null = null;
    try {
      const { getActiveBlueprintForPlanItem } = await import("../routes/blueprints");
      activeBlueprint = await getActiveBlueprintForPlanItem(itemId);
    } catch (e: unknown) { logger.warn("Scheduler", "Blueprint lookup failed", { error: String(e) }); }

    const targetAudience = activeBlueprint?.audienceSegment || item.targetAudienceOverride || settings?.defaultAudience || undefined;
    const tone = activeBlueprint?.toneOverride || item.toneOverride || settings?.defaultTone || undefined;
    const articleLength = ((activeBlueprint?.articleLengthOverride || item.articleLengthOverride || settings?.defaultLength) as "short" | "medium" | "long") || "medium";

    let styleIndex = settings?.lastUsedStyleIndex ?? 0;
    let imageStyleIndex = settings?.lastUsedImageStyleIndex ?? 0;

    const existingArticles = await storage.getArticlesSummary();
    const existingTitles = existingArticles.map(a => ({ title: a.title, slug: a.slug }));

    const { style: writingStyle, nextIndex: nextStyleIdx } = selectNextWritingStyle(styleIndex);
    const { style: imageStyle, nextIndex: nextImageIdx } = selectNextImageStyle(imageStyleIndex);
    styleIndex = nextStyleIdx;
    imageStyleIndex = nextImageIdx;

    if (settings?.id) {
      await db.update(pipelineSettings).set({
        lastUsedStyleIndex: styleIndex,
        lastUsedImageStyleIndex: imageStyleIndex,
      }).where(eq(pipelineSettings.id, settings.id));
    }

    const keyword = item.searchPhrase;
    const blueprintTone = activeBlueprint?.toneOverride;
    const effectiveTone = blueprintTone
      ? blueprintTone
      : item.toneOverride
        ? item.toneOverride
        : `${writingStyle.tone} ${writingStyle.openingStyle}`;

    let onDemandLinksText = "";
    const blueprintApprovedLinks = (activeBlueprint?.internalLinks || []).filter(l => l.approved);
    if (blueprintApprovedLinks.length > 0) {
      const linkLines = blueprintApprovedLinks.map(l => `- ${l.suggestedAnchor || l.title} (/blogg/${l.slug})`).join("\n");
      onDemandLinksText = `\nPLANLAGTE INTERNE LENKER FRA BLUEPRINT (prioriter disse):\n${linkLines}`;
    } else if (item.plannedInternalLinks) {
      try {
        const linkArr = JSON.parse(item.plannedInternalLinks);
        if (Array.isArray(linkArr) && linkArr.length > 0) {
          const linkLines = linkArr.map((l: Record<string, unknown>) => `- ${l.title || l.slug || l} (${l.slug || ""})`).join("\n");
          onDemandLinksText = `\nPLANLAGTE INTERNE LENKER (prioriter disse i artikkelen):\n${linkLines}`;
        }
      } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }
    }

    const blueprintBriefParts: string[] = [];
    if (activeBlueprint) {
      if (activeBlueprint.angleTitle) blueprintBriefParts.push(`VINKLING (BLUEPRINT): ${activeBlueprint.angleTitle}`);
      if (activeBlueprint.angleHook) blueprintBriefParts.push(`ÅPNINGSKROK: ${activeBlueprint.angleHook}`);
      if (activeBlueprint.audienceSegment) blueprintBriefParts.push(`MÅLGRUPPE: ${activeBlueprint.audienceSegment}`);
      if (activeBlueprint.funnelStage) blueprintBriefParts.push(`FUNNEL-STADIE: ${activeBlueprint.funnelStage}`);
      if (activeBlueprint.intentType) blueprintBriefParts.push(`SØKEINTENSJON: ${activeBlueprint.intentType}`);
      if (activeBlueprint.suggestedWidgets && activeBlueprint.suggestedWidgets.length > 0) {
        blueprintBriefParts.push(`ANBEFALTE WIDGETS: ${activeBlueprint.suggestedWidgets.join(", ")}`);
      }
      const approvedSources = (activeBlueprint.externalSources || []).filter(s => s.approved);
      if (approvedSources.length > 0) {
        const lines = approvedSources.map(s => `- ${s.name} (${s.url}, autoritet ${s.authority})`).join("\n");
        blueprintBriefParts.push(`GODKJENTE EKSTERNE KILDER (referer minst 2 i teksten):\n${lines}`);
      }
      if (activeBlueprint.imageConcept) {
        const ic = activeBlueprint.imageConcept;
        blueprintBriefParts.push(`BILDEKONSEPT: ${ic.description} (motiv: ${ic.motif}, komposisjon: ${ic.composition}, lys: ${ic.lighting}, fargetone: ${ic.colorTone})`);
      }
      if (activeBlueprint.outline && activeBlueprint.outline.length > 0) {
        const outlineLines = activeBlueprint.outline
          .map(s => s.level === "H3" ? `  - ${s.heading}` : `- ${s.heading}`)
          .join("\n");
        blueprintBriefParts.push(`FORESLÅTT DISPOSISJON (bruk som utgangspunkt for H2/H3-struktur — du kan justere lett, men hold rekkefølgen og dekningen):\n${outlineLines}`);
      }
      if (activeBlueprint.variantLabel) {
        blueprintBriefParts.push(`VARIANT: ${activeBlueprint.variantLabel}`);
      }
      if (activeBlueprint.variantInstructions && activeBlueprint.variantInstructions.length > 0) {
        blueprintBriefParts.push(`VARIANT-INSTRUKSJONER: ${activeBlueprint.variantInstructions.join(" | ")}`);
      }
      if (activeBlueprint.notes) blueprintBriefParts.push(`BLUEPRINT-NOTAT: ${activeBlueprint.notes}`);
    }

    const onDemandNotes = [
      blueprintBriefParts.join("\n"),
      item.contentBrief ? `INNHOLDSBRIEF: ${item.contentBrief}` : "",
      item.llmFocus ? `FOKUS-INSTRUKSJON: ${item.llmFocus}` : "",
      onDemandLinksText,
      item.notes || "",
    ].filter(Boolean).join("\n\n") || undefined;

    let effectiveLength = articleLength;
    if (item.articleTemplate) {
      try {
        const { getTemplateConfig } = await import("../cold-start-strategy");
        const tmplConfig = getTemplateConfig(item.articleTemplate as import("../cold-start-strategy").ArticleTemplate);
        effectiveLength = tmplConfig.lengthSetting;
      } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }
    }
    if (item.articleLengthOverride) {
      effectiveLength = item.articleLengthOverride as "short" | "medium" | "long";
    }

    await setStage("Skriver artikkel...");
    const fullArticle = await generateArticleComplete(
      keyword,
      keyword,
      existingTitles,
      effectiveLength,
      targetAudience,
      effectiveTone,
      onDemandNotes,
      undefined,
      item.articleTemplate || undefined,
    );

    await setStage("Lagrer utkast...");
    const article = await storage.createArticle({
      title: fullArticle.title,
      slug: fullArticle.slug,
      excerpt: fullArticle.excerpt,
      content: fullArticle.content,
      metaTitle: fullArticle.metaTitle,
      metaDescription: fullArticle.metaDescription,
      keywords: fullArticle.keywords,
      categoryId: item.categoryId || null,
      status: "draft",
      publishedAt: item.publishDate,
      reviewStatus: "pending_review",
    });

    try {
      const { createAdminNotification } = await import("../notifications");
      await createAdminNotification(
        'article_review',
        `Artikkel klar for review`,
        `«${fullArticle.title}» er generert og venter på gjennomgang.`,
        `/admin/innhold?sub=bibliotek&articleId=${article.id}`,
      );
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    if (fullArticle.usage) {
      await recordContentCost(article.id, "ai_generation", fullArticle.usage, "Manuell generering fra innholdsplan (kombinert artikkel + CTA)");
    }

    // Task #2414 — logg human-pass-diff for tilbakestilling fra AI-historikken.
    let humanPassAuditId: string | null = null;
    if (fullArticle.humanPassDiff) {
      try {
        const { logHumanPassAudit } = await import("../services/content-human-pass");
        humanPassAuditId = await logHumanPassAudit({
          articleId: article.id,
          diff: fullArticle.humanPassDiff,
          source: "manual_pipeline_generation",
        });
      } catch (e: unknown) { logger.warn("Scheduler", "Human-pass audit log failed", { error: String(e) }); }
    }

    await storage.updateArticle(article.id, {
      ctaHeadline: fullArticle.ctaHeadline,
      ctaSubheadline: fullArticle.ctaSubheadline,
      ctaCallToAction: fullArticle.ctaCallToAction,
    });

    let featuredImageOk = false;
    let contextualImagesOk = true;
    let currentContent = fullArticle.content;

    await setStage("Genererer forsidebilde...");
    try {
      const imgResult = await generateArticleFeaturedImage(article.id, fullArticle.title, fullArticle.excerpt, fullArticle.slug, fullArticle.keywords);
      featuredImageOk = !!imgResult;
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    await setStage("Genererer innholdsbilder...");
    try {
      const enrichedContent = await processArticleImages(article.id, currentContent, fullArticle.slug, fullArticle.title);
      if (enrichedContent !== currentContent) {
        currentContent = enrichedContent;
        await storage.updateArticle(article.id, { content: currentContent });
      }
      const remainingWidgets = (currentContent.match(/data-widget="contextual-image"/g) || []).length;
      if (remainingWidgets > 0) contextualImagesOk = false;
    } catch {
      contextualImagesOk = false;
    }

    const imageStatus = featuredImageOk && contextualImagesOk ? "complete"
      : featuredImageOk || contextualImagesOk ? "partial"
      : "failed";
    await storage.updateArticle(article.id, { imageStatus });

    // Task #2414 — synk human-pass-audit-rad mot endelig artikkel-content
    // (etter image-enrichment) så rollback kan finne polishedHtml exact-match.
    if (humanPassAuditId) {
      try {
        const { updateHumanPassAuditFinalContent } = await import("../services/content-human-pass");
        await updateHumanPassAuditFinalContent(humanPassAuditId, currentContent);
      } catch (e: unknown) { logger.warn("Scheduler", "Human-pass audit sync failed", { error: String(e) }); }
    }

    // Task #637 — novelty-sjekk + smart widget-anbefaler. Felles helper
    // brukes av både denne flyten og auto-pipelinen i content-pipeline.ts
    // slik at scheduler-genererte artikler ikke omgår kvalitets-laget.
    {
      const { runNoveltyAndWidgetPostprocess } = await import("./novelty-widget-postprocess");
      const result = await runNoveltyAndWidgetPostprocess({
        articleId: article.id,
        title: fullArticle.title,
        content: currentContent,
        setStage,
      });
      currentContent = result.content;
    }

    await setStage("Beregner SEO-score...");
    try {
      const { scoreArticle } = await import("../seo-scorer");
      const scores = scoreArticle({
        content: currentContent,
        title: fullArticle.title,
        metaTitle: fullArticle.metaTitle,
        metaDescription: fullArticle.metaDescription,
        keywords: fullArticle.keywords,
        featuredImageUrl: null,
        featuredImageAlt: null,
        faqSchema: fullArticle.faqSchema,
        shortAnswer: fullArticle.shortAnswer,
      });
      await db.update(articles).set({
        seoScore: scores.seoScore,
        readabilityScore: scores.readabilityScore,
        llmScore: scores.llmScore,
      }).where(eq(articles.id, article.id));
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    await db.update(contentPlanItems).set({
      status: "generated",
      articleId: article.id,
      lastError: null,
    }).where(eq(contentPlanItems.id, itemId));

    if (activeBlueprint) {
      try {
        const { markBlueprintUsed } = await import("../routes/blueprints");
        await markBlueprintUsed(activeBlueprint.id, article.id);
      } catch (e: unknown) { logger.warn("Scheduler", "Mark blueprint used failed", { error: String(e) }); }
    }

    try {
      await storage.updateScheduleRun(runRecord.id, {
        status: "completed",
        articleId: article.id,
        imageGenerated: featuredImageOk,
        completedAt: new Date(),
      });
      await storage.aggregateScheduleRun(runRecord.id);
    } catch (aggErr) {
      logger.warn("Scheduler", "Schedule run aggregation failed", { error: String(aggErr) });
    }

    // Task #636: auto-utløs forslag-motoren etter en vellykket kjøring.
    try {
      const { generateSuggestionsForRun } = await import("../services/automation/post-run-suggestions");
      await generateSuggestionsForRun(runRecord.id);
    } catch (sugErr) {
      logger.warn("Scheduler", "Auto-suggestions failed", { error: String(sugErr) });
    }

    return { success: true, articleId: article.id };
  } catch (err: unknown) {
    const errMsg = String((err instanceof Error ? err.message : err)).slice(0, 500);
    await db.update(contentPlanItems).set({ status: "failed", lastError: errMsg }).where(eq(contentPlanItems.id, itemId));
    try {
      await storage.updateScheduleRun(runRecord.id, {
        status: "failed",
        errorMessage: errMsg,
        completedAt: new Date(),
      });
    } catch (e) { logger.warn("Scheduler", "Schedule run failure update failed", { error: String(e) }); }
    return { success: false, error: errMsg };
  }
}

export async function processScheduledPublishing(): Promise<void> {
  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    if (!settings?.autoPublish) return;

    const now = new Date();

    const readyItems = await db
      .select()
      .from(contentPlanItems)
      .where(
        and(
          eq(contentPlanItems.status, "generated"),
          lte(contentPlanItems.publishDate, now)
        )
      )
      .limit(5);

    if (readyItems.length === 0) return;

    logger.info("Scheduler", `Auto-publish: ${readyItems.length} generated item(s) with past publish date`);

    for (const item of readyItems) {
      if (!item.articleId) continue;

      try {
        const article = await storage.getArticleById(item.articleId);
        if (!article) {
          logger.warn("Scheduler", `Auto-publish: article ${item.articleId} not found`);
          continue;
        }

        if (article.status === "published") {
          await db.update(contentPlanItems).set({ status: "published" }).where(eq(contentPlanItems.id, item.id));
          continue;
        }

        await storage.updateArticle(item.articleId, {
          status: "published",
          publishedAt: item.publishDate || now,
          reviewStatus: "approved",
        });

        await db.update(contentPlanItems).set({ status: "published" }).where(eq(contentPlanItems.id, item.id));

        try {
          const { notifyContentChange } = await import("../indexnow");
          await notifyContentChange([article.slug], 'publish');
        } catch (indexErr: unknown) {
          logger.error("Scheduler", `IndexNow notify failed for "${article.title}"`, { error: String(indexErr) });
        }

        try {
          const { generateCampaignDraftFromArticle } = await import("../services/campaign-draft-service");
          // Task #733 — Arve frontId fra artikkelen så schedulert
          // publisering også havner på riktig front (partner/default).
          await generateCampaignDraftFromArticle({
            id: article.id,
            title: article.title,
            keywords: article.keywords || null,
            excerpt: article.excerpt || null,
            content: article.content || "",
            slug: article.slug,
            frontId: article.frontId ?? null,
          });
        } catch (draftErr: unknown) {
          logger.error("Scheduler", `Campaign draft generation failed for "${article.title}"`, { error: String(draftErr) });
        }

        logger.info("Scheduler", `Auto-published: "${article.title}" (article ${item.articleId})`);
      } catch (pubErr: unknown) {
        logger.error("Scheduler", `Auto-publish failed for item ${item.id}`, { error: String(pubErr) });
      }
    }
  } catch (error: unknown) {
    logger.error("Scheduler", "Scheduled publishing error", { error: String(error) });
  }
}

let lastContentRefreshRun: string | null = null;

export async function processContentRefresh(): Promise<void> {
  try {
    const now = new Date();
    const dayOfWeek = now.getDay();
    if (dayOfWeek !== 1) return;

    const todayStr = now.toISOString().split("T")[0];
    if (lastContentRefreshRun === todayStr) return;

    logger.info("Scheduler", "Running content refresh check...");

    const { scoreArticle } = await import("../seo-scorer");

    const publishedArticles = await db
      .select()
      .from(articles)
      .where(eq(articles.status, "published"));

    if (publishedArticles.length === 0) {
      lastContentRefreshRun = todayStr;
      return;
    }

    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const fifteenDaysAgo = new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000);

    const slugs = publishedArticles.map(a => `/blogg/${a.slug}`);

    const [currentViewsBatch, previousViewsBatch] = await Promise.all([
      slugs.length > 0
        ? db.select({ url: pageViews.url, viewCount: sql<number>`COUNT(*)` })
            .from(pageViews)
            .where(and(inArray(pageViews.url, slugs), gte(pageViews.createdAt, fifteenDaysAgo)))
            .groupBy(pageViews.url)
        : [],
      slugs.length > 0
        ? db.select({ url: pageViews.url, viewCount: sql<number>`COUNT(*)` })
            .from(pageViews)
            .where(and(inArray(pageViews.url, slugs), gte(pageViews.createdAt, thirtyDaysAgo), lt(pageViews.createdAt, fifteenDaysAgo)))
            .groupBy(pageViews.url)
        : [],
    ]);

    const currentMap = new Map(currentViewsBatch.map(v => [v.url, Number(v.viewCount)]));
    const previousMap = new Map(previousViewsBatch.map(v => [v.url, Number(v.viewCount)]));

    const candidates: {
      article: typeof publishedArticles[0];
      improvementScore: number;
      issues: string[];
    }[] = [];

    for (const article of publishedArticles) {
      const articleUrl = `/blogg/${article.slug}`;
      const currentViews = currentMap.get(articleUrl) || 0;
      const previousViews = previousMap.get(articleUrl) || 0;
      const trafficDecline = previousViews > 0
        ? ((currentViews - previousViews) / previousViews) * 100
        : 0;

      const issues: string[] = [];
      if ((article.seoScore || 0) < 60) issues.push("Lav SEO-score");
      if ((article.readabilityScore || 0) > 45) issues.push("For vanskelig lesbarhet (LIX)");
      if ((article.readabilityScore || 0) < 25 && (article.readabilityScore || 0) > 0) issues.push("For enkelt språk (LIX)");
      if ((article.llmScore || 0) < 50) issues.push("Lav LLM/GEO-score");
      if (trafficDecline < -20) issues.push(`Trafikknedgang ${Math.round(trafficDecline)}%`);

      const improvementScore = (
        Math.max(0, 100 - (article.seoScore || 0)) * 0.3 +
        Math.max(0, 100 - (article.llmScore || 0)) * 0.3 +
        Math.abs(Math.min(0, trafficDecline)) * 0.4
      );

      if (improvementScore > 60 && issues.length > 0) {
        candidates.push({ article, improvementScore, issues });
      }
    }

    candidates.sort((a, b) => b.improvementScore - a.improvementScore);
    const topCandidates = candidates.slice(0, 2);

    if (topCandidates.length === 0) {
      logger.info("Scheduler", "Content refresh: no candidates with score > 60");
      lastContentRefreshRun = todayStr;
      return;
    }

    logger.info("Scheduler", `Content refresh: processing ${topCandidates.length} candidate(s)`);

    const [settings] = await db.select().from(pipelineSettings).limit(1);

    for (const candidate of topCandidates) {
      try {
        const article = candidate.article;

        const scores = scoreArticle({
          content: article.content,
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

        const seoWeaknesses = Object.entries(scores.seoDetails || {})
          .filter(([, v]: [string, any]) => v.score < v.max * 0.6)
          .map(([k, v]: [string, any]) => `${k}: ${v.score}/${v.max} - ${v.suggestion || "Trenger forbedring"}`);

        const llmWeaknesses = Object.entries(scores.llmDetails || {})
          .filter(([, v]: [string, any]) => v.score < v.max * 0.6)
          .map(([k, v]: [string, any]) => `${k}: ${v.score}/${v.max} - ${v.suggestion || "Trenger forbedring"}`);

        const allWeaknesses = [...seoWeaknesses, ...llmWeaknesses, ...candidate.issues];

        const refreshResult = await generateArticleRefresh({
          existingTitle: article.title,
          existingContent: article.content,
          existingExcerpt: article.excerpt || "",
          existingMetaTitle: article.metaTitle || "",
          existingMetaDescription: article.metaDescription || "",
          keywords: article.keywords || "",
          weaknesses: allWeaknesses,
          improvementSuggestions: candidate.issues,
        });

        await db.update(articles).set({
          title: refreshResult.title,
          content: refreshResult.content,
          excerpt: refreshResult.excerpt,
          metaTitle: refreshResult.metaTitle,
          metaDescription: refreshResult.metaDescription,
          shortAnswer: refreshResult.shortAnswer,
          status: "draft",
          reviewStatus: "pending_review",
          refreshedAt: now,
          refreshCount: sql`COALESCE(${articles.refreshCount}, 0) + 1`,
          updatedAt: now,
        }).where(eq(articles.id, article.id));

        try {
          const { createAdminNotification } = await import("../notifications");
          await createAdminNotification(
            'article_review',
            `Artikkel oppdatert — klar for review`,
            `«${article.title}» er fornyet og venter på gjennomgang.`,
            `/admin/innhold?sub=bibliotek&articleId=${article.id}`,
          );
        } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

        if (refreshResult.usage) {
          await recordContentCost(article.id, "ai_refresh", refreshResult.usage, "Automatisk artikkelfornyelse");
        }

        const reviewEmail = settings?.reviewerEmail || null;
        if (reviewEmail) {
          const [adminUser] = await db.select().from(users).where(eq(users.role, "admin")).limit(1);
          if (adminUser) {
            const token = crypto.randomBytes(32).toString("hex");
            const hashedToken = crypto.createHash("sha256").update(token).digest("hex");
            const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

            await db.insert(magicLinks).values({
              token: hashedToken,
              userId: adminUser.id,
              articleId: article.id,
              expiresAt,
            });

            await db.update(articles).set({
              reviewToken: token,
              reviewTokenExpires: expiresAt,
            }).where(eq(articles.id, article.id));

            const baseUrl = process.env.SITE_URL || "https://betakaroten.plus";

            const refreshedContent = refreshResult.content || "";
            const sectionCount = (refreshedContent.match(/<h2[\s>]|<h3[\s>]|<figure[\s>]/gi) || []).length + 1;

            sendReviewEmail({
              adminEmail: reviewEmail,
              articleTitle: `[Oppdatert] ${refreshResult.title}`,
              articleExcerpt: refreshResult.excerpt || "",
              publishDate: "Venter på godkjenning",
              magicLinkUrl: `${baseUrl}/api/auth/magic/${token}`,
              sectionCount,
            }).catch(err => logger.error("Scheduler", "Refresh review email failed", { error: String(err) }));
          }
        }

        logger.info("Scheduler", `Content refresh: updated article "${article.title}" (score: ${Math.round(candidate.improvementScore)})`);
      } catch (err: unknown) {
        logger.error("Scheduler", `Content refresh failed for article ${candidate.article.id}`, { error: String(err) });
      }
    }

    lastContentRefreshRun = todayStr;
    logger.info("Scheduler", `Content refresh: completed ${topCandidates.length} refresh(es)`);
  } catch (error: unknown) {
    logger.error("Scheduler", "Content refresh error", { error: String(error) });
  }
}

let lastPerformanceMemoryRun: string | null = null;

export async function processPerformanceMemory(): Promise<void> {
  try {
    const now = new Date();
    const dayOfWeek = now.getDay();
    if (dayOfWeek !== 0) return;

    const hour = now.getHours();
    if (hour < 7) return;

    const todayStr = now.toISOString().split("T")[0];
    if (lastPerformanceMemoryRun === todayStr) return;

    logger.info("Scheduler", "Running Layer 3 Performance Memory generation...");

    const insights = await generatePerformanceInsights();

    if (insights.length === 0) {
      logger.info("Scheduler", "Performance Memory: no data to generate insights from");
      lastPerformanceMemoryRun = todayStr;
      return;
    }

    await db.update(aiFeedbackRules)
      .set({ isActive: false })
      .where(and(eq(aiFeedbackRules.ruleType, "performance"), eq(aiFeedbackRules.isActive, true)));

    for (const insight of insights) {
      await db.insert(aiFeedbackRules).values({
        rule: insight.rule,
        ruleType: "performance",
        sourceType: "performance_analysis",
        category: insight.category,
        weight: insight.weight,
        isActive: true,
        timesApplied: 0,
      });
    }

    lastPerformanceMemoryRun = todayStr;
    logger.info("Scheduler", `Performance Memory: generated ${insights.length} new rules`);
  } catch (error: unknown) {
    logger.error("Scheduler", "Performance Memory error", { error: String(error) });
  }
}

export async function processSchedule(schedule: ContentSchedule): Promise<void> {
  const [snapshotSettings] = await db.select().from(pipelineSettings).limit(1);
  const estimatedCost = await storage.getEstimatedRunCostNok();
  const runRecord = await storage.createScheduleRun({
    scheduleId: schedule.id,
    status: 'running',
    keyword: null,
    categoryId: null,
    imageGenerated: false,
    errorMessage: null,
    mode: "scheduled",
    settingsSnapshot: {
      scheduleName: schedule.name,
      tone: schedule.tone ?? snapshotSettings?.defaultTone ?? null,
      length: schedule.articleLength ?? snapshotSettings?.defaultLength ?? null,
      targetAudience: schedule.targetAudience ?? snapshotSettings?.defaultAudience ?? null,
      generateImage: schedule.generateImage ?? false,
      publishImmediately: schedule.publishImmediately ?? false,
    },
    costEstimatedNok: estimatedCost > 0 ? estimatedCost : null,
    costActualNok: null,
    qualityAvg: null,
    imageQualityAvg: null,
    manualEditsCount: 0,
    suggestionsGenerated: [],
    suggestionsAccepted: [],
  });

  try {
    const keyword = schedule.keywords ? getRandomKeyword(schedule.keywords) : 'betakaroten fordeler';
    const categoryId = schedule.categoryIds ? getRandomCategoryId(schedule.categoryIds) : null;

    await storage.updateScheduleRun(runRecord.id, { keyword, categoryId });

    const generatedArticle = await generateArticle({
      keyword,
      targetAudience: schedule.targetAudience || undefined,
      tone: schedule.tone || undefined,
      length: (schedule.articleLength as 'short' | 'medium' | 'long') || 'medium',
    });

    const article = await storage.createArticle({
      title: generatedArticle.title,
      slug: generatedArticle.slug + '-' + Date.now(),
      excerpt: generatedArticle.excerpt,
      content: generatedArticle.content,
      metaTitle: generatedArticle.metaTitle,
      metaDescription: generatedArticle.metaDescription,
      keywords: generatedArticle.keywords,
      categoryId: categoryId,
      status: schedule.publishImmediately ? 'published' : 'draft',
      publishedAt: schedule.publishImmediately ? new Date() : null,
    });

    if (generatedArticle.usage) {
      await recordContentCost(article.id, "ai_generation", generatedArticle.usage, "Automatisk artikkelgenerering (scheduler)");
    }

    // Task #2414 — logg human-pass-diff for tilbakestilling fra AI-historikken.
    let scheduledRunHumanPassAuditId: string | null = null;
    if (generatedArticle.humanPassDiff) {
      try {
        const { logHumanPassAudit } = await import("../services/content-human-pass");
        scheduledRunHumanPassAuditId = await logHumanPassAudit({
          articleId: article.id,
          diff: generatedArticle.humanPassDiff,
          source: "scheduled_generation",
        });
      } catch (e: unknown) { logger.warn("Scheduler", "Human-pass audit log failed", { error: String(e) }); }
    }

    try {
      const cta = await generateArticleCTA(
        generatedArticle.title,
        generatedArticle.excerpt,
        generatedArticle.content
      );
      await storage.updateArticle(article.id, {
        ctaHeadline: cta.headline,
        ctaSubheadline: cta.subheadline,
        ctaCallToAction: cta.callToAction,
      });
    } catch (ctaError: unknown) {
      logger.error("Scheduler", "Failed to generate CTA for article", { error: String(ctaError) });
    }

    if (schedule.generateImage) {
      try {
        const imageResult = await generateArticleFeaturedImage(
          article.id,
          generatedArticle.title,
          generatedArticle.excerpt,
          generatedArticle.slug,
          generatedArticle.keywords
        );
        if (imageResult) {
          await storage.updateScheduleRun(runRecord.id, { imageGenerated: true });
        }
      } catch (imgErr: unknown) {
        logger.error("Scheduler", "Image generation failed for schedule article", { error: String(imgErr) });
      }
    }

    let scheduledFinalContent = generatedArticle.content;
    try {
      const enrichedContent = await processArticleImages(
        article.id,
        generatedArticle.content,
        generatedArticle.slug,
        generatedArticle.title
      );
      if (enrichedContent !== generatedArticle.content) {
        scheduledFinalContent = enrichedContent;
        await storage.updateArticle(article.id, { content: enrichedContent });
      }
    } catch (ctxImgErr: unknown) {
      logger.error("Scheduler", "Contextual image processing failed", { error: String(ctxImgErr) });
    }

    // Task #2414 — synk human-pass-audit-rad mot endelig content (etter image-enrichment).
    if (scheduledRunHumanPassAuditId) {
      try {
        const { updateHumanPassAuditFinalContent } = await import("../services/content-human-pass");
        await updateHumanPassAuditFinalContent(scheduledRunHumanPassAuditId, scheduledFinalContent);
      } catch (e: unknown) { logger.warn("Scheduler", "Human-pass audit sync failed", { error: String(e) }); }
    }

    await storage.updateScheduleRun(runRecord.id, {
      status: 'completed',
      articleId: article.id,
      completedAt: new Date(),
    });
    try { await storage.aggregateScheduleRun(runRecord.id); } catch (e) {
      logger.warn("Scheduler", "Schedule run aggregation failed", { error: String(e) });
    }
    // Task #636: auto-utløs forslag-motoren etter en vellykket kjøring.
    try {
      const { generateSuggestionsForRun } = await import("../services/automation/post-run-suggestions");
      await generateSuggestionsForRun(runRecord.id);
    } catch (sugErr) {
      logger.warn("Scheduler", "Auto-suggestions failed", { error: String(sugErr) });
    }

    logger.info("Scheduler", `Successfully created article "${article.title}" for schedule "${schedule.name}"`);

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logger.error("Scheduler", `Failed to process schedule "${schedule.name}"`, { error: String(error) });

    await storage.updateScheduleRun(runRecord.id, {
      status: 'failed',
      errorMessage,
      completedAt: new Date(),
    });
  }

  const nextRunAt = calculateNextRunTime(schedule);
  await storage.updateScheduleNextRun(schedule.id, nextRunAt, new Date());
}

export async function runScheduleNow(scheduleId: string): Promise<{ success: boolean; message: string; articleId?: string }> {
  const schedule = await storage.getContentScheduleById(scheduleId);

  if (!schedule) {
    return { success: false, message: 'Schedule not found' };
  }

  const [snapshotSettings] = await db.select().from(pipelineSettings).limit(1);
  const estimatedCost = await storage.getEstimatedRunCostNok();
  const runRecord = await storage.createScheduleRun({
    scheduleId: schedule.id,
    status: 'running',
    keyword: null,
    categoryId: null,
    imageGenerated: false,
    errorMessage: null,
    mode: "manual",
    settingsSnapshot: {
      scheduleName: schedule.name,
      tone: schedule.tone ?? snapshotSettings?.defaultTone ?? null,
      length: schedule.articleLength ?? snapshotSettings?.defaultLength ?? null,
      targetAudience: schedule.targetAudience ?? snapshotSettings?.defaultAudience ?? null,
      generateImage: schedule.generateImage ?? false,
      publishImmediately: schedule.publishImmediately ?? false,
    },
    costEstimatedNok: estimatedCost > 0 ? estimatedCost : null,
    costActualNok: null,
    qualityAvg: null,
    imageQualityAvg: null,
    manualEditsCount: 0,
    suggestionsGenerated: [],
    suggestionsAccepted: [],
  });

  try {
    const keyword = schedule.keywords ? getRandomKeyword(schedule.keywords) : 'betakaroten fordeler';
    const categoryId = schedule.categoryIds ? getRandomCategoryId(schedule.categoryIds) : null;

    await storage.updateScheduleRun(runRecord.id, { keyword, categoryId });

    const generatedArticle = await generateArticle({
      keyword,
      targetAudience: schedule.targetAudience || undefined,
      tone: schedule.tone || undefined,
      length: (schedule.articleLength as 'short' | 'medium' | 'long') || 'medium',
    });

    const article = await storage.createArticle({
      title: generatedArticle.title,
      slug: generatedArticle.slug + '-' + Date.now(),
      excerpt: generatedArticle.excerpt,
      content: generatedArticle.content,
      metaTitle: generatedArticle.metaTitle,
      metaDescription: generatedArticle.metaDescription,
      keywords: generatedArticle.keywords,
      categoryId: categoryId,
      status: schedule.publishImmediately ? 'published' : 'draft',
      publishedAt: schedule.publishImmediately ? new Date() : null,
    });

    if (generatedArticle.usage) {
      await recordContentCost(article.id, "ai_generation", generatedArticle.usage, "Manuell kjøring (Kjør nå)");
    }

    // Task #2414 — logg human-pass-diff for tilbakestilling fra AI-historikken.
    let runNowHumanPassAuditId: string | null = null;
    if (generatedArticle.humanPassDiff) {
      try {
        const { logHumanPassAudit } = await import("../services/content-human-pass");
        runNowHumanPassAuditId = await logHumanPassAudit({
          articleId: article.id,
          diff: generatedArticle.humanPassDiff,
          source: "run_now_generation",
        });
      } catch (e: unknown) { logger.warn("Scheduler", "Human-pass audit log failed", { error: String(e) }); }
    }

    try {
      const cta = await generateArticleCTA(
        generatedArticle.title,
        generatedArticle.excerpt,
        generatedArticle.content
      );
      await storage.updateArticle(article.id, {
        ctaHeadline: cta.headline,
        ctaSubheadline: cta.subheadline,
        ctaCallToAction: cta.callToAction,
      });
    } catch (ctaError: unknown) {
      logger.error("Scheduler", "Failed to generate CTA", { error: String(ctaError) });
    }

    if (schedule.generateImage) {
      try {
        const imageResult = await generateArticleFeaturedImage(
          article.id,
          generatedArticle.title,
          generatedArticle.excerpt,
          generatedArticle.slug,
          generatedArticle.keywords
        );
        if (imageResult) {
          await storage.updateScheduleRun(runRecord.id, { imageGenerated: true });
        }
      } catch (imgErr: unknown) {
        logger.error("Scheduler", "Image generation failed", { error: String(imgErr) });
      }
    }

    let runNowFinalContent = generatedArticle.content;
    try {
      const enrichedContent = await processArticleImages(
        article.id,
        generatedArticle.content,
        generatedArticle.slug,
        generatedArticle.title
      );
      if (enrichedContent !== generatedArticle.content) {
        runNowFinalContent = enrichedContent;
        await storage.updateArticle(article.id, { content: enrichedContent });
      }
    } catch (ctxImgErr: unknown) {
      logger.error("Scheduler", "Contextual image processing failed", { error: String(ctxImgErr) });
    }

    // Task #2414 — synk human-pass-audit-rad mot endelig content (etter image-enrichment).
    if (runNowHumanPassAuditId) {
      try {
        const { updateHumanPassAuditFinalContent } = await import("../services/content-human-pass");
        await updateHumanPassAuditFinalContent(runNowHumanPassAuditId, runNowFinalContent);
      } catch (e: unknown) { logger.warn("Scheduler", "Human-pass audit sync failed", { error: String(e) }); }
    }

    await storage.updateScheduleRun(runRecord.id, {
      status: 'completed',
      articleId: article.id,
      completedAt: new Date(),
    });
    try { await storage.aggregateScheduleRun(runRecord.id); } catch (e) {
      logger.warn("Scheduler", "Schedule run aggregation failed", { error: String(e) });
    }
    // Task #636: auto-utløs forslag-motoren etter en vellykket kjøring.
    try {
      const { generateSuggestionsForRun } = await import("../services/automation/post-run-suggestions");
      await generateSuggestionsForRun(runRecord.id);
    } catch (sugErr) {
      logger.warn("Scheduler", "Auto-suggestions failed", { error: String(sugErr) });
    }

    const currentNextRun = schedule.nextRunAt ? new Date(schedule.nextRunAt) : new Date();
    await storage.updateScheduleNextRun(schedule.id, currentNextRun, new Date());

    return {
      success: true,
      message: `Artikkel "${article.title}" opprettet`,
      articleId: article.id
    };

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    await storage.updateScheduleRun(runRecord.id, {
      status: 'failed',
      errorMessage,
      completedAt: new Date(),
    });

    return { success: false, message: errorMessage };
  }
}
