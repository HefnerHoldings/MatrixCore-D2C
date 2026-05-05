import { db } from "../db";
import { eq, ne, desc, and, gte, lte, sql, count, ilike, or, inArray, isNotNull, isNull } from "drizzle-orm";
import {
  type MediaAsset, type InsertMediaAsset, mediaAssets,
  type MediaUsage, type InsertMediaUsage, mediaUsage,
  type MediaRendition, type InsertMediaRendition, mediaRenditions,
  type StructuredData, type InsertStructuredData, structuredData,
  type ContentSchedule, type InsertContentSchedule, contentSchedules,
  type ScheduleRun, type InsertScheduleRun, scheduleRuns,
  type ScheduleRunSuggestion,
  type ArticleVersion, type InsertArticleVersion, articleVersions,
  type AiArticleChange, type InsertAiArticleChange, aiArticleChanges,
  type Redirect, type InsertRedirect, redirects,
  type AiAuditLog, type InsertAiAuditLog, aiAuditLogs,
  type NewsletterSubscriber, type InsertNewsletterSubscriber, newsletterSubscribers,
  type ArticleTemplate, type InsertArticleTemplate, articleTemplates,
  type ContentProposal, type InsertContentProposal, contentProposals,
  type TopicCluster, type InsertTopicCluster, topicClusters,
  type PipelineSettings, pipelineSettings, pipelineSettingsChanges,
  articles,
  contentCosts,
  imageVariants,
} from "@shared/schema";

export async function getMediaAssets(options?: { type?: string; search?: string; limit?: number }): Promise<MediaAsset[]> {
  let query = db.select().from(mediaAssets);
  
  const conditions = [];
  if (options?.type && options.type !== "all") {
    conditions.push(eq(mediaAssets.type, options.type));
  }
  if (options?.search) {
    conditions.push(or(
      ilike(mediaAssets.filename, `%${options.search}%`),
      ilike(mediaAssets.title, `%${options.search}%`),
      ilike(mediaAssets.altText, `%${options.search}%`)
    ));
  }
  
  if (conditions.length > 0) {
    query = query.where(and(...conditions)) as typeof query;
  }
  
  query = query.orderBy(desc(mediaAssets.createdAt)) as typeof query;
  
  if (options?.limit) {
    query = query.limit(options.limit) as typeof query;
  }
  
  return query;
}

export async function getMediaAssetById(id: string): Promise<MediaAsset | undefined> {
  const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id));
  return asset;
}

export async function createMediaAsset(asset: InsertMediaAsset): Promise<MediaAsset> {
  const [newAsset] = await db.insert(mediaAssets).values(asset).returning();
  return newAsset;
}

export async function updateMediaAsset(id: string, data: Partial<InsertMediaAsset>): Promise<MediaAsset | undefined> {
  const [updated] = await db.update(mediaAssets)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(mediaAssets.id, id))
    .returning();
  return updated;
}

export async function deleteMediaAsset(id: string): Promise<boolean> {
  await db.delete(mediaAssets).where(eq(mediaAssets.id, id));
  return true;
}

export async function getMediaUsage(mediaAssetId: string): Promise<MediaUsage[]> {
  return db.select()
    .from(mediaUsage)
    .where(eq(mediaUsage.mediaAssetId, mediaAssetId))
    .orderBy(desc(mediaUsage.createdAt));
}

export async function trackMediaUsage(usage: InsertMediaUsage): Promise<MediaUsage> {
  const existing = await db.select()
    .from(mediaUsage)
    .where(and(
      eq(mediaUsage.mediaAssetId, usage.mediaAssetId),
      eq(mediaUsage.entityId, usage.entityId),
      eq(mediaUsage.entityType, usage.entityType)
    ));
  
  if (existing.length > 0) {
    return existing[0];
  }

  const [created] = await db.insert(mediaUsage).values(usage).returning();
  return created;
}

export async function removeMediaUsage(mediaAssetId: string, entityId: string, entityType: string): Promise<boolean> {
  await db.delete(mediaUsage).where(
    and(
      eq(mediaUsage.mediaAssetId, mediaAssetId),
      eq(mediaUsage.entityId, entityId),
      eq(mediaUsage.entityType, entityType)
    )
  );
  return true;
}

export async function getMediaUsedIn(entityId: string, entityType: string): Promise<MediaAsset[]> {
  const usages = await db.select()
    .from(mediaUsage)
    .where(and(
      eq(mediaUsage.entityId, entityId),
      eq(mediaUsage.entityType, entityType)
    ));
  
  if (usages.length === 0) return [];

  const assetIds = usages.map(u => u.mediaAssetId);
  return db.select()
    .from(mediaAssets)
    .where(inArray(mediaAssets.id, assetIds));
}

export async function getMediaRenditions(mediaAssetId: string): Promise<MediaRendition[]> {
  return db.select()
    .from(mediaRenditions)
    .where(eq(mediaRenditions.mediaAssetId, mediaAssetId))
    .orderBy(mediaRenditions.name);
}

export async function createMediaRendition(rendition: InsertMediaRendition): Promise<MediaRendition> {
  const [created] = await db.insert(mediaRenditions).values(rendition).returning();
  return created;
}

export async function deleteMediaRenditions(mediaAssetId: string): Promise<boolean> {
  await db.delete(mediaRenditions).where(eq(mediaRenditions.mediaAssetId, mediaAssetId));
  return true;
}

export async function getStructuredData(options?: { pageType?: string; pagePath?: string }): Promise<StructuredData[]> {
  let query = db.select().from(structuredData);
  
  const conditions = [];
  if (options?.pageType) {
    conditions.push(eq(structuredData.pageType, options.pageType));
  }
  if (options?.pagePath) {
    conditions.push(eq(structuredData.pagePath, options.pagePath));
  }
  
  if (conditions.length > 0) {
    query = query.where(and(...conditions)) as typeof query;
  }
  
  return query.orderBy(desc(structuredData.createdAt));
}

export async function getStructuredDataById(id: string): Promise<StructuredData | undefined> {
  const [data] = await db.select().from(structuredData).where(eq(structuredData.id, id));
  return data;
}

export async function createStructuredData(data: InsertStructuredData): Promise<StructuredData> {
  const [newData] = await db.insert(structuredData).values(data).returning();
  return newData;
}

export async function updateStructuredData(id: string, data: Partial<InsertStructuredData>): Promise<StructuredData | undefined> {
  const [updated] = await db.update(structuredData)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(structuredData.id, id))
    .returning();
  return updated;
}

export async function deleteStructuredData(id: string): Promise<boolean> {
  await db.delete(structuredData).where(eq(structuredData.id, id));
  return true;
}

export async function getContentSchedules(): Promise<ContentSchedule[]> {
  return db.select().from(contentSchedules).orderBy(desc(contentSchedules.createdAt));
}

export async function getContentScheduleById(id: string): Promise<ContentSchedule | undefined> {
  const [schedule] = await db.select().from(contentSchedules).where(eq(contentSchedules.id, id));
  return schedule;
}

export async function getDueSchedules(): Promise<ContentSchedule[]> {
  const now = new Date();
  return db.select().from(contentSchedules)
    .where(and(
      eq(contentSchedules.isActive, true),
      lte(contentSchedules.nextRunAt, now)
    ));
}

export async function createContentSchedule(schedule: InsertContentSchedule): Promise<ContentSchedule> {
  const [newSchedule] = await db.insert(contentSchedules).values(schedule).returning();
  return newSchedule;
}

export async function updateContentSchedule(id: string, schedule: Partial<InsertContentSchedule>): Promise<ContentSchedule | undefined> {
  const [updated] = await db.update(contentSchedules)
    .set({ ...schedule, updatedAt: new Date() })
    .where(eq(contentSchedules.id, id))
    .returning();
  return updated;
}

export async function deleteContentSchedule(id: string): Promise<boolean> {
  await db.delete(contentSchedules).where(eq(contentSchedules.id, id));
  return true;
}

export async function updateScheduleNextRun(id: string, nextRunAt: Date, lastRunAt?: Date): Promise<void> {
  const updateData: Record<string, Date> = { nextRunAt, updatedAt: new Date() };
  if (lastRunAt) {
    updateData.lastRunAt = lastRunAt;
  }
  await db.update(contentSchedules)
    .set(updateData)
    .where(eq(contentSchedules.id, id));
}

export async function createScheduleRun(run: InsertScheduleRun): Promise<ScheduleRun> {
  const [newRun] = await db.insert(scheduleRuns).values(run).returning();
  return newRun;
}

export async function updateScheduleRun(id: string, data: Partial<InsertScheduleRun> & { completedAt?: Date | null }): Promise<ScheduleRun | undefined> {
  const [updated] = await db.update(scheduleRuns)
    .set(data)
    .where(eq(scheduleRuns.id, id))
    .returning();
  return updated;
}

export async function getScheduleRuns(scheduleId?: string, limit: number = 50): Promise<ScheduleRun[]> {
  let query = db.select().from(scheduleRuns);

  if (scheduleId) {
    query = query.where(eq(scheduleRuns.scheduleId, scheduleId)) as typeof query;
  }

  return query.orderBy(desc(scheduleRuns.startedAt)).limit(limit);
}

export async function getLatestScheduleRun(): Promise<ScheduleRun | undefined> {
  const [row] = await db.select().from(scheduleRuns)
    .orderBy(desc(scheduleRuns.startedAt))
    .limit(1);
  return row;
}

export async function getEstimatedRunCostNok(): Promise<number> {
  const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({ articleId: contentCosts.articleId, total: sql<number>`SUM(${contentCosts.amountNok})` })
    .from(contentCosts)
    .where(gte(contentCosts.createdAt, since))
    .groupBy(contentCosts.articleId);
  if (rows.length === 0) return 0;
  const totals = rows.map(r => Number(r.total) || 0).filter(n => n > 0);
  if (totals.length === 0) return 0;
  const avg = totals.reduce((a, b) => a + b, 0) / totals.length;
  return Math.round(avg);
}

/**
 * Aggregator — joins content_costs, image_variants, ai_audit_logs and the
 * article record to populate the new schedule_runs report fields. Idempotent
 * and safe to call multiple times for the same run.
 */
export async function aggregateScheduleRun(runId: string): Promise<ScheduleRun | undefined> {
  const [run] = await db.select().from(scheduleRuns).where(eq(scheduleRuns.id, runId)).limit(1);
  if (!run) return undefined;

  const articleId = run.articleId;
  if (!articleId) return run;

  // Each side-section is wrapped in its own try/catch so a failure in one
  // (e.g. a missing optional table in older deployments) doesn't prevent the
  // primary cost figure from being persisted. The cost aggregate is the most
  // important field — without it the panel can never red-mark cost overruns.
  let costActualNok: number = 0;
  try {
    const [costRow] = await db.select({
      total: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)`,
    }).from(contentCosts).where(eq(contentCosts.articleId, articleId));
    costActualNok = Math.round(Number(costRow?.total) || 0);
  } catch (e) {
    // Without cost data we cannot fill cost_actual_nok meaningfully — skip the
    // entire aggregation rather than overwriting with a misleading 0.
    return run;
  }

  let qualityAvg: number | null = null;
  try {
    const [article] = await db.select({
      aiQualityScore: articles.aiQualityScore,
      seoScore: articles.seoScore,
      readabilityScore: articles.readabilityScore,
      llmScore: articles.llmScore,
    }).from(articles).where(eq(articles.id, articleId)).limit(1);

    const qualityComponents: number[] = [];
    if (article?.aiQualityScore != null) qualityComponents.push(article.aiQualityScore);
    if (article?.seoScore != null) qualityComponents.push(article.seoScore);
    if (article?.llmScore != null) qualityComponents.push(article.llmScore);
    if (qualityComponents.length > 0) {
      qualityAvg = Math.round(qualityComponents.reduce((a, b) => a + b, 0) / qualityComponents.length);
    }
  } catch { /* leave null — column or table missing */ }

  let imageQualityAvg: number | null = null;
  try {
    const [imgRow] = await db.select({
      avgQuality: sql<number | null>`AVG(${imageVariants.qualityScore})`,
      avgBrand: sql<number | null>`AVG(${imageVariants.brandFitScore})`,
      avgRelevance: sql<number | null>`AVG(${imageVariants.relevanceScore})`,
    }).from(imageVariants).where(and(eq(imageVariants.articleId, articleId), eq(imageVariants.isSelected, true)));

    const imgComponents: number[] = [];
    if (imgRow?.avgQuality != null) imgComponents.push(Number(imgRow.avgQuality));
    if (imgRow?.avgBrand != null) imgComponents.push(Number(imgRow.avgBrand));
    if (imgRow?.avgRelevance != null) imgComponents.push(Number(imgRow.avgRelevance));
    if (imgComponents.length > 0) {
      imageQualityAvg = Math.round(imgComponents.reduce((a, b) => a + b, 0) / imgComponents.length);
    }
  } catch { /* leave null — image_variants may not exist in older envs */ }

  // Manual edits = AI audit log entries that were *not* applied automatically (i.e.
  // human-driven) plus any entry tagged as a manual_edit action.
  let manualEditsCount = 0;
  let suggestionsGenerated: ScheduleRunSuggestion[] = [];
  let suggestionsAccepted: ScheduleRunSuggestion[] = [];
  try {
    const [editsRow] = await db.select({ c: count() })
      .from(aiAuditLogs)
      .where(and(
        eq(aiAuditLogs.articleId, articleId),
        or(
          eq(aiAuditLogs.action, "manual_edit"),
          and(isNotNull(aiAuditLogs.suggestionType), eq(aiAuditLogs.wasApplied, true)),
        ),
      ));
    manualEditsCount = Number(editsRow?.c ?? 0);

    // Suggestions: rows in aiAuditLogs where suggestionType is set scoped to article.
    const genRows = await db.select({
      id: aiAuditLogs.id,
      suggestionType: aiAuditLogs.suggestionType,
      wasApplied: aiAuditLogs.wasApplied,
    }).from(aiAuditLogs)
      .where(and(
        eq(aiAuditLogs.articleId, articleId),
        isNotNull(aiAuditLogs.suggestionType),
      ));

    suggestionsGenerated = genRows.map((row) => ({
      type: row.suggestionType ?? "unknown",
      label: row.suggestionType ?? "Forslag",
      autoChecked: false,
      payload: { auditLogId: row.id },
    }));
    suggestionsAccepted = genRows
      .filter((row) => row.wasApplied)
      .map((row) => ({
        type: row.suggestionType ?? "unknown",
        label: row.suggestionType ?? "Forslag",
        autoChecked: true,
        payload: { auditLogId: row.id },
      }));
  } catch { /* ai_audit_logs missing — leave defaults */ }

  const [updated] = await db.update(scheduleRuns).set({
    costActualNok,
    qualityAvg,
    imageQualityAvg,
    manualEditsCount,
    suggestionsGenerated,
    suggestionsAccepted,
  }).where(eq(scheduleRuns.id, runId)).returning();

  return updated;
}

/**
 * Backfill aggregated metrics (cost_actual_nok, quality_avg, …) for completed
 * runs that never had aggregateScheduleRun executed against them. This makes
 * sure historical rows in the panel show estimated vs faktisk consistently
 * instead of stranded null values.
 *
 * Optionally pass a list of specific run IDs to backfill only those rows
 * (used by the listing endpoints to fix on-demand the rows the user is about
 * to see).
 */
export async function backfillScheduleRunAggregates(opts?: {
  limit?: number;
  runIds?: string[];
}): Promise<{ scanned: number; updated: number }> {
  const limit = Math.min(Math.max(opts?.limit ?? 200, 1), 1000);

  const conditions = [
    eq(scheduleRuns.status, "completed"),
    isNotNull(scheduleRuns.articleId),
    isNull(scheduleRuns.costActualNok),
  ];
  if (opts?.runIds && opts.runIds.length > 0) {
    conditions.push(inArray(scheduleRuns.id, opts.runIds));
  }

  const rows = await db
    .select({ id: scheduleRuns.id })
    .from(scheduleRuns)
    .where(and(...conditions))
    .orderBy(desc(scheduleRuns.startedAt))
    .limit(limit);

  let updated = 0;
  for (const row of rows) {
    try {
      const result = await aggregateScheduleRun(row.id);
      if (result?.costActualNok != null) updated += 1;
    } catch {
      // Best-effort — skip rows we cannot aggregate (missing article, etc.).
    }
  }

  return { scanned: rows.length, updated };
}

export async function getArticleVersions(articleId: string): Promise<ArticleVersion[]> {
  return db.select().from(articleVersions)
    .where(eq(articleVersions.articleId, articleId))
    .orderBy(desc(articleVersions.versionNumber));
}

export async function createArticleVersion(version: InsertArticleVersion): Promise<ArticleVersion> {
  const [newVersion] = await db.insert(articleVersions).values(version).returning();
  return newVersion;
}

export async function getLatestVersionNumber(articleId: string): Promise<number> {
  const versions = await db.select({ versionNumber: articleVersions.versionNumber })
    .from(articleVersions)
    .where(eq(articleVersions.articleId, articleId))
    .orderBy(desc(articleVersions.versionNumber))
    .limit(1);
  return versions.length > 0 ? versions[0].versionNumber : 0;
}

export async function getArticleVersionById(id: string): Promise<ArticleVersion | undefined> {
  const [version] = await db.select().from(articleVersions).where(eq(articleVersions.id, id));
  return version;
}

export async function getAiArticleChanges(articleId: string, limit: number = 10): Promise<AiArticleChange[]> {
  return db.select().from(aiArticleChanges)
    .where(eq(aiArticleChanges.articleId, articleId))
    .orderBy(desc(aiArticleChanges.createdAt))
    .limit(limit);
}

export async function createAiArticleChange(change: InsertAiArticleChange): Promise<AiArticleChange> {
  const [newChange] = await db.insert(aiArticleChanges).values(change).returning();
  return newChange;
}

export async function getRedirects(options?: { isActive?: boolean; limit?: number }): Promise<Redirect[]> {
  let query = db.select().from(redirects);
  
  if (options?.isActive !== undefined) {
    query = query.where(eq(redirects.isActive, options.isActive)) as typeof query;
  }
  
  return query.orderBy(desc(redirects.createdAt)).limit(options?.limit || 100);
}

export async function getRedirectByFromPath(fromPath: string): Promise<Redirect | undefined> {
  const normalizedPath = fromPath.startsWith('/') ? fromPath : `/${fromPath}`;
  const [redirect] = await db.select().from(redirects)
    .where(and(
      eq(redirects.fromPath, normalizedPath),
      eq(redirects.isActive, true)
    ));
  return redirect;
}

export async function createRedirect(redirect: InsertRedirect): Promise<Redirect> {
  const normalizedRedirect = {
    ...redirect,
    fromPath: redirect.fromPath.startsWith('/') ? redirect.fromPath : `/${redirect.fromPath}`,
    toPath: redirect.toPath.startsWith('/') ? redirect.toPath : `/${redirect.toPath}`,
  };
  const [newRedirect] = await db.insert(redirects).values(normalizedRedirect).returning();
  return newRedirect;
}

export async function updateRedirect(id: string, data: Partial<InsertRedirect>): Promise<Redirect | undefined> {
  const updateData: any = { ...data, updatedAt: new Date() };
  if (data.fromPath) {
    updateData.fromPath = data.fromPath.startsWith('/') ? data.fromPath : `/${data.fromPath}`;
  }
  if (data.toPath) {
    updateData.toPath = data.toPath.startsWith('/') ? data.toPath : `/${data.toPath}`;
  }
  const [updated] = await db.update(redirects)
    .set(updateData)
    .where(eq(redirects.id, id))
    .returning();
  return updated;
}

export async function deleteRedirect(id: string): Promise<boolean> {
  const result = await db.delete(redirects).where(eq(redirects.id, id));
  return true;
}

export async function incrementRedirectHitCount(id: string): Promise<void> {
  await db.update(redirects)
    .set({ 
      hitCount: sql`${redirects.hitCount} + 1`,
      lastHitAt: new Date()
    })
    .where(eq(redirects.id, id));
}

export async function createAutoRedirect(fromPath: string, toPath: string, articleId?: string, categoryId?: string): Promise<Redirect> {
  const normalizedFrom = fromPath.startsWith('/') ? fromPath : `/${fromPath}`;
  const normalizedTo = toPath.startsWith('/') ? toPath : `/${toPath}`;
  
  const existing = await db.select().from(redirects)
    .where(eq(redirects.fromPath, normalizedFrom));
  
  if (existing.length > 0) {
    const [updated] = await db.update(redirects)
      .set({ 
        toPath: normalizedTo, 
        updatedAt: new Date(),
        articleId: articleId || existing[0].articleId,
        categoryId: categoryId || existing[0].categoryId
      })
      .where(eq(redirects.id, existing[0].id))
      .returning();
    return updated;
  }
  
  const [newRedirect] = await db.insert(redirects).values({
    fromPath: normalizedFrom,
    toPath: normalizedTo,
    statusCode: 301,
    isActive: true,
    articleId,
    categoryId,
    createdBy: 'auto'
  }).returning();
  return newRedirect;
}

export async function createAiAuditLog(log: InsertAiAuditLog): Promise<AiAuditLog> {
  const [created] = await db.insert(aiAuditLogs).values(log).returning();
  return created;
}

export async function getAiAuditLogs(options?: { articleId?: string; limit?: number }): Promise<AiAuditLog[]> {
  let query = db.select().from(aiAuditLogs);
  
  if (options?.articleId) {
    query = query.where(eq(aiAuditLogs.articleId, options.articleId)) as typeof query;
  }
  
  return query.orderBy(desc(aiAuditLogs.createdAt)).limit(options?.limit || 50);
}

export async function markAuditLogApplied(id: string): Promise<void> {
  await db.update(aiAuditLogs)
    .set({ wasApplied: true })
    .where(eq(aiAuditLogs.id, id));
}

export async function getNewsletterSubscribers(options?: { status?: string; limit?: number; offset?: number }): Promise<NewsletterSubscriber[]> {
  let query = db.select().from(newsletterSubscribers);
  
  if (options?.status) {
    query = query.where(eq(newsletterSubscribers.status, options.status)) as typeof query;
  }
  
  query = query.orderBy(desc(newsletterSubscribers.createdAt)) as typeof query;
  
  if (options?.limit) {
    query = query.limit(options.limit) as typeof query;
  }
  if (options?.offset) {
    query = query.offset(options.offset) as typeof query;
  }
  
  return query;
}

export async function getNewsletterSubscriberByEmail(email: string): Promise<NewsletterSubscriber | undefined> {
  const [subscriber] = await db.select().from(newsletterSubscribers)
    .where(eq(newsletterSubscribers.email, email.toLowerCase()));
  return subscriber;
}

export async function createNewsletterSubscriber(subscriber: InsertNewsletterSubscriber): Promise<NewsletterSubscriber> {
  const [created] = await db.insert(newsletterSubscribers).values({
    ...subscriber,
    email: subscriber.email.toLowerCase(),
  }).returning();
  return created;
}

export async function updateNewsletterSubscriber(id: string, subscriber: Partial<InsertNewsletterSubscriber>): Promise<NewsletterSubscriber | undefined> {
  const [updated] = await db.update(newsletterSubscribers)
    .set({ ...subscriber, updatedAt: new Date() })
    .where(eq(newsletterSubscribers.id, id))
    .returning();
  return updated;
}

export async function deleteNewsletterSubscriber(id: string): Promise<boolean> {
  await db.delete(newsletterSubscribers).where(eq(newsletterSubscribers.id, id));
  return true;
}

export async function getNewsletterStats(): Promise<{ total: number; active: number; unsubscribed: number }> {
  const [stats] = await db.select({
    total: count(),
    active: sql<number>`count(*) filter (where ${newsletterSubscribers.status} = 'active')`,
    unsubscribed: sql<number>`count(*) filter (where ${newsletterSubscribers.status} = 'unsubscribed')`,
  }).from(newsletterSubscribers);
  
  return {
    total: stats?.total || 0,
    active: Number(stats?.active || 0),
    unsubscribed: Number(stats?.unsubscribed || 0),
  };
}

export async function getArticleTemplates(): Promise<ArticleTemplate[]> {
  return db.select().from(articleTemplates).orderBy(desc(articleTemplates.usageCount));
}

export async function getArticleTemplateById(id: string): Promise<ArticleTemplate | undefined> {
  const [template] = await db.select().from(articleTemplates).where(eq(articleTemplates.id, id));
  return template;
}

export async function createArticleTemplate(template: InsertArticleTemplate): Promise<ArticleTemplate> {
  const [created] = await db.insert(articleTemplates).values(template).returning();
  return created;
}

export async function updateArticleTemplate(id: string, template: Partial<InsertArticleTemplate>): Promise<ArticleTemplate | undefined> {
  const [updated] = await db.update(articleTemplates)
    .set({ ...template, updatedAt: new Date() })
    .where(eq(articleTemplates.id, id))
    .returning();
  return updated;
}

export async function deleteArticleTemplate(id: string): Promise<boolean> {
  await db.delete(articleTemplates).where(eq(articleTemplates.id, id));
  return true;
}

export async function incrementTemplateUsage(id: string): Promise<void> {
  await db.update(articleTemplates)
    .set({ usageCount: sql`${articleTemplates.usageCount} + 1` })
    .where(eq(articleTemplates.id, id));
}

export async function getContentProposals(options?: { status?: string; limit?: number }): Promise<ContentProposal[]> {
  const conditions = [];
  if (options?.status) {
    conditions.push(eq(contentProposals.status, options.status));
  }
  const query = db.select().from(contentProposals);
  if (conditions.length > 0) {
    return query.where(and(...conditions)).orderBy(desc(contentProposals.createdAt)).limit(options?.limit || 100);
  }
  return query.orderBy(desc(contentProposals.createdAt)).limit(options?.limit || 100);
}

export async function getContentProposalById(id: string): Promise<ContentProposal | undefined> {
  const [proposal] = await db.select().from(contentProposals).where(eq(contentProposals.id, id));
  return proposal;
}

export async function createContentProposal(proposal: InsertContentProposal): Promise<ContentProposal> {
  const [created] = await db.insert(contentProposals).values(proposal).returning();
  return created;
}

export async function updateContentProposal(id: string, data: Partial<InsertContentProposal>): Promise<ContentProposal | undefined> {
  const [updated] = await db.update(contentProposals)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(contentProposals.id, id))
    .returning();
  return updated;
}

export async function deleteContentProposal(id: string): Promise<boolean> {
  await db.delete(contentProposals).where(eq(contentProposals.id, id));
  return true;
}

export async function getContentProposalsByDateRange(start: Date, end: Date): Promise<ContentProposal[]> {
  return db.select().from(contentProposals)
    .where(and(
      gte(contentProposals.scheduledDate, start),
      lte(contentProposals.scheduledDate, end)
    ))
    .orderBy(contentProposals.scheduledDate);
}

export async function getPipelineSettings(): Promise<PipelineSettings | undefined> {
  const [settings] = await db.select().from(pipelineSettings).limit(1);
  return settings;
}

// Task #664 — felt vi anser som "pipeline-versjon"-relevante. Endringer
// her logges i `pipelineSettingsChanges` slik at kvalitets-dashbordet kan
// tegne en vertikal markørlinje på dagen endringen skjedde.
const TRACKED_PIPELINE_FIELDS: ReadonlyArray<keyof PipelineSettings> = [
  "promptNoveltyThreshold",
  "articleNoveltyThreshold",
  "noveltyRedAlertPct",
  "autoRegenSuccessFloor",
  "noveltyAlertCooldownHours",
  "useVisualEngineV2",
  "visualEngineV2Variants",
  "visualEngineV2SimilarityThreshold",
  "defaultTone",
  "defaultLength",
  "maxRevisionRounds",
  "imagePreference",
  "brandMentionLevel",
  "contentPhase",
  "styleGuide",
];

function formatPipelineValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "på" : "av";
  if (typeof value === "number") return String(value);
  const s = String(value);
  return s.length > 40 ? `${s.slice(0, 37)}…` : s;
}

export async function upsertPipelineSettings(settings: Partial<PipelineSettings>): Promise<PipelineSettings> {
  const existing = await getPipelineSettings();
  if (existing) {
    const [updated] = await db.update(pipelineSettings)
      .set({ ...settings, updatedAt: new Date() })
      .where(eq(pipelineSettings.id, existing.id))
      .returning();

    // Logg sporede felt-endringer som en pipeline-versjon-bytte. Vi
    // sammenligner mot den gamle radens verdier og hopper over felt som
    // er logisk uendret. En upsert som bare berører ikke-sporede felt
    // (f.eks. `lastProposalGeneratedAt`) gir ingen historikk-rad.
    const changedFields: Record<string, { from: unknown; to: unknown }> = {};
    const summaries: string[] = [];
    for (const field of TRACKED_PIPELINE_FIELDS) {
      const fieldKey = String(field);
      if (!(fieldKey in settings)) continue;
      const next = (settings as Record<string, unknown>)[fieldKey];
      const prev = (existing as Record<string, unknown>)[fieldKey];
      if (prev === next) continue;
      // Behandle null/undefined som likt for å unngå støy når UI sender
      // eksplisitt null der gammel verdi var undefined.
      if ((prev ?? null) === (next ?? null)) continue;
      changedFields[fieldKey] = { from: prev ?? null, to: next ?? null };
      summaries.push(`${fieldKey}: ${formatPipelineValue(prev)} → ${formatPipelineValue(next)}`);
    }
    if (summaries.length > 0) {
      try {
        await db.insert(pipelineSettingsChanges).values({
          summary: summaries.join("; "),
          changedFields,
        });
      } catch (error) {
        // Historikk er rådgivende — vi blokkerer ikke selve lagringen av
        // innstillingene hvis loggen feiler. Men vi MÅ logge feilen
        // strukturert, ellers blir mistet historikk usynlig (ingen
        // markørlinje vises i kvalitets-dashbordet og vi mister
        // sporbarheten av hvorfor en novelty-regresjon skjedde).
        // eslint-disable-next-line no-console
        console.error("[pipelineSettings] failed to persist change history", {
          error: error instanceof Error ? error.message : String(error),
          summaries,
        });
      }
    }
    return updated;
  }
  const [created] = await db.insert(pipelineSettings)
    .values(settings)
    .returning();
  return created;
}

export async function getTopicClusters() {
  const clusters = await db.select().from(topicClusters).orderBy(desc(topicClusters.updatedAt));
  if (clusters.length === 0) return [];

  const pillarIds = clusters.map(c => c.pillarArticleId).filter((x): x is string => Boolean(x));
  const pillarRows = pillarIds.length > 0
    ? await db.select({ id: articles.id, title: articles.title, slug: articles.slug }).from(articles).where(inArray(articles.id, pillarIds))
    : [];
  const pillarMap = new Map(pillarRows.map(p => [p.id, p]));

  const spokeRows = pillarIds.length > 0
    ? await db.select({
        id: articles.id,
        pillarArticleId: articles.pillarArticleId,
        status: articles.status,
        views: articles.views,
      }).from(articles).where(and(inArray(articles.pillarArticleId, pillarIds), eq(articles.clusterRole, "spoke")))
    : [];

  const byPillar = new Map<string, typeof spokeRows>();
  for (const s of spokeRows) {
    if (!s.pillarArticleId) continue;
    const arr = byPillar.get(s.pillarArticleId) || [];
    arr.push(s);
    byPillar.set(s.pillarArticleId, arr);
  }

  return clusters.map(c => {
    const pillar = c.pillarArticleId ? pillarMap.get(c.pillarArticleId) : undefined;
    const spokes = c.pillarArticleId ? (byPillar.get(c.pillarArticleId) || []) : [];
    const statusMix: Record<string, number> = {};
    let totalViews = 0;
    for (const s of spokes) {
      const k = s.status || "unknown";
      statusMix[k] = (statusMix[k] || 0) + 1;
      totalViews += s.views || 0;
    }
    return {
      ...c,
      spokeCount: spokes.length,
      pillarTitle: pillar?.title ?? null,
      pillarSlug: pillar?.slug ?? null,
      totalViews,
      statusMix,
    };
  });
}

export async function getTopicCluster(id: string) {
  const [cluster] = await db.select().from(topicClusters).where(eq(topicClusters.id, id));
  if (!cluster) return undefined;

  let pillar: { id: string; title: string; slug: string; status: string; views: number } | null = null;
  let spokes: Array<{ id: string; title: string; slug: string; status: string; views: number; clusterRole: string | null }> = [];

  if (cluster.pillarArticleId) {
    const [p] = await db.select({
      id: articles.id, title: articles.title, slug: articles.slug, status: articles.status, views: articles.views,
    }).from(articles).where(eq(articles.id, cluster.pillarArticleId));
    if (p) pillar = { ...p, status: p.status || "draft", views: p.views || 0 };

    spokes = (await db.select({
      id: articles.id, title: articles.title, slug: articles.slug, status: articles.status, views: articles.views, clusterRole: articles.clusterRole,
    }).from(articles).where(and(eq(articles.pillarArticleId, cluster.pillarArticleId), eq(articles.clusterRole, "spoke"))).orderBy(desc(articles.views)))
      .map(s => ({ ...s, status: s.status || "draft", views: s.views || 0 }));
  }

  return { ...cluster, pillar, spokes };
}

export async function createTopicCluster(data: InsertTopicCluster): Promise<TopicCluster> {
  const [created] = await db.insert(topicClusters).values(data).returning();

  if (created.pillarArticleId) {
    await db.update(articles)
      .set({ clusterRole: "pillar", pillarArticleId: null })
      .where(eq(articles.id, created.pillarArticleId));
  }
  return created;
}

export async function updateTopicCluster(id: string, data: Partial<InsertTopicCluster>): Promise<TopicCluster | undefined> {
  const [existing] = await db.select().from(topicClusters).where(eq(topicClusters.id, id));
  if (!existing) return undefined;

  const [updated] = await db.update(topicClusters)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(topicClusters.id, id))
    .returning();

  if (data.pillarArticleId !== undefined && data.pillarArticleId !== existing.pillarArticleId) {
    if (existing.pillarArticleId) {
      await db.update(articles)
        .set({ clusterRole: "standalone", pillarArticleId: null })
        .where(eq(articles.id, existing.pillarArticleId));
      await db.update(articles)
        .set({ pillarArticleId: data.pillarArticleId ?? null })
        .where(and(eq(articles.pillarArticleId, existing.pillarArticleId), eq(articles.clusterRole, "spoke")));
    }
    if (data.pillarArticleId) {
      await db.update(articles)
        .set({ clusterRole: "pillar", pillarArticleId: null })
        .where(eq(articles.id, data.pillarArticleId));
    }
  }
  return updated;
}

export async function deleteTopicCluster(id: string): Promise<boolean> {
  const [existing] = await db.select().from(topicClusters).where(eq(topicClusters.id, id));
  if (!existing) return false;

  if (existing.pillarArticleId) {
    await db.update(articles)
      .set({ clusterRole: "standalone", pillarArticleId: null })
      .where(or(eq(articles.id, existing.pillarArticleId), eq(articles.pillarArticleId, existing.pillarArticleId))!);
  }
  await db.delete(topicClusters).where(eq(topicClusters.id, id));
  return true;
}

export async function assignArticleToCluster(
  articleId: string,
  payload: { clusterRole: "pillar" | "spoke" | "standalone"; pillarArticleId: string | null }
) {
  const update: { clusterRole: string; pillarArticleId: string | null } = {
    clusterRole: payload.clusterRole,
    pillarArticleId: payload.clusterRole === "spoke" ? payload.pillarArticleId : null,
  };
  const [row] = await db.update(articles)
    .set(update)
    .where(eq(articles.id, articleId))
    .returning({ id: articles.id, clusterRole: articles.clusterRole, pillarArticleId: articles.pillarArticleId });
  return row;
}
