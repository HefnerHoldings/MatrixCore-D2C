import { db } from "../db";
import { eq, desc, and, gte, lt, sql, count, inArray } from "drizzle-orm";
import {
  type AdCampaign, type InsertAdCampaign, adCampaigns,
  type AdCreative, type InsertAdCreative, adCreatives,
  type AdCreativeVariant, type InsertAdCreativeVariant, adCreativeVariants,
  type AdPerformanceSnapshot, type InsertAdPerformanceSnapshot, adPerformanceSnapshots,
  type AdmarketSyncLog, type InsertAdmarketSyncLog, admarketSyncLog,
  type ImpressionEvent, type InsertImpressionEvent, impressionEvents,
  type AdSet, type InsertAdSet, adSets,
  type CampaignLandingPage, type InsertCampaignLandingPage, campaignLandingPages,
  type ClickEvent, type InsertClickEvent, clickEvents,
  type CreativeProject, type InsertCreativeProject, creativeProjects,
  type CreativeAsset, type InsertCreativeAsset, creativeAssets,
  type ProductReferenceImage, type InsertProductReferenceImage, productReferenceImages,
  type VideoRenderJob, type InsertVideoRenderJob, videoRenderJobs,
  type CampaignPack, type InsertCampaignPack, campaignPacks,
  type CreativeFeedback, type InsertCreativeFeedback, creativeFeedback,
} from "@shared/schema";

export async function createAdCampaign(data: InsertAdCampaign): Promise<AdCampaign> {
  const [campaign] = await db.insert(adCampaigns).values(data).returning();
  return campaign;
}

export async function getAdCampaigns(): Promise<AdCampaign[]> {
  return db.select().from(adCampaigns).orderBy(desc(adCampaigns.createdAt));
}

export async function getAdCampaign(id: string): Promise<AdCampaign | undefined> {
  const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, id));
  return campaign;
}

export async function updateAdCampaign(id: string, data: Partial<InsertAdCampaign>): Promise<AdCampaign | undefined> {
  const [updated] = await db.update(adCampaigns)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(adCampaigns.id, id))
    .returning();
  return updated;
}

export async function deleteAdCampaign(id: string): Promise<boolean> {
  await db.delete(adPerformanceSnapshots).where(
    inArray(adPerformanceSnapshots.variantId,
      db.select({ id: adCreativeVariants.id }).from(adCreativeVariants).where(eq(adCreativeVariants.campaignId, id))
    )
  );
  await db.delete(adCreativeVariants).where(eq(adCreativeVariants.campaignId, id));
  await db.delete(adCreatives).where(eq(adCreatives.campaignId, id));
  await db.delete(adCampaigns).where(eq(adCampaigns.id, id));
  return true;
}

export async function createAdCreative(data: InsertAdCreative): Promise<AdCreative> {
  const [creative] = await db.insert(adCreatives).values(data).returning();
  return creative;
}

export async function getAdCreatives(): Promise<AdCreative[]> {
  return db.select().from(adCreatives).orderBy(desc(adCreatives.createdAt));
}

export async function getAdCreative(id: string): Promise<AdCreative | undefined> {
  const [creative] = await db.select().from(adCreatives).where(eq(adCreatives.id, id));
  return creative;
}

export async function updateAdCreative(id: string, data: Partial<InsertAdCreative>): Promise<AdCreative | undefined> {
  const [updated] = await db.update(adCreatives)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(adCreatives.id, id))
    .returning();
  return updated;
}

export async function deleteAdCreative(id: string): Promise<boolean> {
  await db.delete(adPerformanceSnapshots).where(
    inArray(adPerformanceSnapshots.variantId,
      db.select({ id: adCreativeVariants.id }).from(adCreativeVariants).where(eq(adCreativeVariants.creativeId, id))
    )
  );
  await db.delete(adCreativeVariants).where(eq(adCreativeVariants.creativeId, id));
  await db.delete(adCreatives).where(eq(adCreatives.id, id));
  return true;
}

export async function getAdCreativesByCampaign(campaignId: string): Promise<AdCreative[]> {
  return db.select().from(adCreatives)
    .where(eq(adCreatives.campaignId, campaignId))
    .orderBy(desc(adCreatives.createdAt));
}

export async function createAdVariant(data: InsertAdCreativeVariant): Promise<AdCreativeVariant> {
  const [variant] = await db.insert(adCreativeVariants).values(data).returning();
  return variant;
}

export async function getAdVariants(): Promise<AdCreativeVariant[]> {
  return db.select().from(adCreativeVariants).orderBy(desc(adCreativeVariants.createdAt));
}

export async function getAdVariant(id: string): Promise<AdCreativeVariant | undefined> {
  const [variant] = await db.select().from(adCreativeVariants).where(eq(adCreativeVariants.id, id));
  return variant;
}

export async function updateAdVariant(id: string, data: Partial<InsertAdCreativeVariant>): Promise<AdCreativeVariant | undefined> {
  const [updated] = await db.update(adCreativeVariants)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(adCreativeVariants.id, id))
    .returning();
  return updated;
}

export async function deleteAdVariant(id: string): Promise<boolean> {
  await db.delete(adPerformanceSnapshots).where(eq(adPerformanceSnapshots.variantId, id));
  await db.delete(adCreativeVariants).where(eq(adCreativeVariants.id, id));
  return true;
}

export async function getAdVariantsByCreative(creativeId: string): Promise<AdCreativeVariant[]> {
  return db.select().from(adCreativeVariants)
    .where(eq(adCreativeVariants.creativeId, creativeId))
    .orderBy(adCreativeVariants.variantLabel);
}

export async function getAdVariantsByCampaign(campaignId: string): Promise<AdCreativeVariant[]> {
  return db.select().from(adCreativeVariants)
    .where(eq(adCreativeVariants.campaignId, campaignId))
    .orderBy(adCreativeVariants.variantLabel);
}

export async function getAdVariantByUtmContent(utmContent: string): Promise<AdCreativeVariant | undefined> {
  const [variant] = await db.select().from(adCreativeVariants)
    .where(eq(adCreativeVariants.utmContent, utmContent));
  return variant;
}

export async function createPerformanceSnapshot(data: InsertAdPerformanceSnapshot): Promise<AdPerformanceSnapshot> {
  const [snapshot] = await db.insert(adPerformanceSnapshots).values(data).returning();
  return snapshot;
}

export async function getPerformanceSnapshots(variantId: string): Promise<AdPerformanceSnapshot[]> {
  return db.select().from(adPerformanceSnapshots)
    .where(eq(adPerformanceSnapshots.variantId, variantId))
    .orderBy(desc(adPerformanceSnapshots.date));
}

export async function getVariantPerformanceHistory(variantId: string, days: number = 30): Promise<AdPerformanceSnapshot[]> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  return db.select().from(adPerformanceSnapshots)
    .where(and(
      eq(adPerformanceSnapshots.variantId, variantId),
      gte(adPerformanceSnapshots.date, startDate)
    ))
    .orderBy(adPerformanceSnapshots.date);
}

export async function getPerformanceSnapshotsByPlatform(platform: string, days: number = 30): Promise<AdPerformanceSnapshot[]> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  return db.select().from(adPerformanceSnapshots)
    .where(and(
      eq(adPerformanceSnapshots.platform, platform),
      gte(adPerformanceSnapshots.date, startDate)
    ))
    .orderBy(desc(adPerformanceSnapshots.date));
}

export async function createAdmarketSyncLog(data: InsertAdmarketSyncLog): Promise<AdmarketSyncLog> {
  const [log] = await db.insert(admarketSyncLog).values(data).returning();
  return log;
}

export async function getLatestAdmarketSync(): Promise<AdmarketSyncLog | undefined> {
  const [log] = await db.select().from(admarketSyncLog)
    .orderBy(desc(admarketSyncLog.createdAt))
    .limit(1);
  return log;
}

export async function getAdmarketSyncHistory(limit: number = 10): Promise<AdmarketSyncLog[]> {
  return db.select().from(admarketSyncLog)
    .orderBy(desc(admarketSyncLog.createdAt))
    .limit(limit);
}

export async function createImpressionEvent(data: InsertImpressionEvent): Promise<ImpressionEvent> {
  const [event] = await db.insert(impressionEvents).values(data).returning();
  return event;
}

export async function getImpressionEventsByVariant(variantId: string, days: number = 30): Promise<ImpressionEvent[]> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  return db.select().from(impressionEvents)
    .where(and(
      eq(impressionEvents.variantId, variantId),
      gte(impressionEvents.createdAt, startDate)
    ))
    .orderBy(desc(impressionEvents.createdAt));
}

export async function getImpressionEventsByCampaign(campaignId: string, days: number = 30): Promise<ImpressionEvent[]> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  return db.select().from(impressionEvents)
    .where(and(
      eq(impressionEvents.campaignId, campaignId),
      gte(impressionEvents.createdAt, startDate)
    ))
    .orderBy(desc(impressionEvents.createdAt));
}

export async function getAdCampaignByShareToken(token: string): Promise<AdCampaign | undefined> {
  const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.shareToken, token));
  return campaign;
}

export async function updateAdCampaignShareToken(id: string, token: string): Promise<AdCampaign | undefined> {
  const [updated] = await db.update(adCampaigns)
    .set({ shareToken: token, updatedAt: new Date() })
    .where(eq(adCampaigns.id, id))
    .returning();
  return updated;
}

export async function getTopPerformingVariants(limit: number = 10, metric: string = 'conversions'): Promise<AdCreativeVariant[]> {
  let orderByCol;
  switch (metric) {
    case 'cpa':
      orderByCol = adCreativeVariants.cpa;
      break;
    case 'ctr':
      orderByCol = adCreativeVariants.ctr;
      break;
    case 'roas':
      orderByCol = adCreativeVariants.roas;
      break;
    case 'revenue':
      orderByCol = adCreativeVariants.revenue;
      break;
    case 'clicks':
      orderByCol = adCreativeVariants.clicks;
      break;
    default:
      orderByCol = adCreativeVariants.conversions;
  }

  if (metric === 'cpa') {
    return db.select().from(adCreativeVariants)
      .where(sql`${adCreativeVariants.conversions} > 0`)
      .orderBy(adCreativeVariants.cpa)
      .limit(limit);
  }

  return db.select().from(adCreativeVariants)
    .orderBy(desc(orderByCol))
    .limit(limit);
}

export async function getAdKnowledgeBase(): Promise<{
  totalCampaigns: number;
  totalCreatives: number;
  totalVariants: number;
  totalSpend: number;
  totalConversions: number;
  totalRevenue: number;
  avgCpa: number;
  avgRoas: number;
  topVariants: AdCreativeVariant[];
  frameworkPerformance: { framework: string; avgCpa: number; avgCtr: string; count: number }[];
}> {
  const [campaignCount, creativeCount, variantCount] = await Promise.all([
    db.select({ count: count() }).from(adCampaigns).then(r => r[0]),
    db.select({ count: count() }).from(adCreatives).then(r => r[0]),
    db.select({ count: count() }).from(adCreativeVariants).then(r => r[0]),
  ]);

  const [aggregates] = await db.select({
    totalSpend: sql<number>`COALESCE(SUM(${adCreativeVariants.spend}), 0)`,
    totalConversions: sql<number>`COALESCE(SUM(${adCreativeVariants.conversions}), 0)`,
    totalRevenue: sql<number>`COALESCE(SUM(${adCreativeVariants.revenue}), 0)`,
  }).from(adCreativeVariants);

  const totalSpend = Number(aggregates?.totalSpend || 0);
  const totalConversions = Number(aggregates?.totalConversions || 0);
  const totalRevenue = Number(aggregates?.totalRevenue || 0);
  const avgCpa = totalConversions > 0 ? Math.round(totalSpend / totalConversions) : 0;
  const avgRoas = totalSpend > 0 ? Number((totalRevenue / totalSpend).toFixed(2)) : 0;

  const topVariants = await db.select().from(adCreativeVariants)
    .where(sql`${adCreativeVariants.conversions} > 0`)
    .orderBy(desc(adCreativeVariants.conversions))
    .limit(10);

  const frameworkRows = await db.select({
    framework: adCreatives.copyFramework,
    avgCpa: sql<number>`CASE WHEN SUM(${adCreativeVariants.conversions}) > 0 THEN ROUND(SUM(${adCreativeVariants.spend})::numeric / SUM(${adCreativeVariants.conversions})) ELSE 0 END`,
    avgCtr: sql<string>`CASE WHEN SUM(${adCreativeVariants.impressions}) > 0 THEN ROUND((SUM(${adCreativeVariants.clicks})::numeric / SUM(${adCreativeVariants.impressions})) * 100, 2)::text ELSE '0' END`,
    count: count(),
  }).from(adCreativeVariants)
    .innerJoin(adCreatives, eq(adCreativeVariants.creativeId, adCreatives.id))
    .groupBy(adCreatives.copyFramework);

  return {
    totalCampaigns: Number(campaignCount?.count || 0),
    totalCreatives: Number(creativeCount?.count || 0),
    totalVariants: Number(variantCount?.count || 0),
    totalSpend,
    totalConversions,
    totalRevenue,
    avgCpa,
    avgRoas,
    topVariants,
    frameworkPerformance: frameworkRows.map(r => ({
      framework: r.framework || 'unknown',
      avgCpa: Number(r.avgCpa || 0),
      avgCtr: String(r.avgCtr || '0'),
      count: Number(r.count),
    })),
  };
}

export async function createCreativeProject(data: InsertCreativeProject): Promise<CreativeProject> {
  const [project] = await db.insert(creativeProjects).values(data).returning();
  return project;
}

export async function getCreativeProjects(): Promise<CreativeProject[]> {
  return db.select().from(creativeProjects).orderBy(desc(creativeProjects.createdAt));
}

export async function getCreativeProject(id: string): Promise<CreativeProject | undefined> {
  const [project] = await db.select().from(creativeProjects).where(eq(creativeProjects.id, id));
  return project;
}

export async function updateCreativeProject(id: string, data: Partial<InsertCreativeProject>): Promise<CreativeProject | undefined> {
  const [updated] = await db.update(creativeProjects).set({ ...data, updatedAt: new Date() }).where(eq(creativeProjects.id, id)).returning();
  return updated;
}

export async function deleteCreativeProject(id: string): Promise<boolean> {
  const result = await db.delete(creativeProjects).where(eq(creativeProjects.id, id));
  return (result.rowCount ?? 0) > 0;
}

export async function createCreativeAsset(data: InsertCreativeAsset): Promise<CreativeAsset> {
  const [asset] = await db.insert(creativeAssets).values(data).returning();
  return asset;
}

export async function getCreativeAssets(projectId?: string): Promise<CreativeAsset[]> {
  if (projectId) {
    return db.select().from(creativeAssets).where(eq(creativeAssets.projectId, projectId)).orderBy(desc(creativeAssets.createdAt));
  }
  return db.select().from(creativeAssets).orderBy(desc(creativeAssets.createdAt));
}

export async function getCreativeAssetsByProject(projectId: string): Promise<CreativeAsset[]> {
  return db.select().from(creativeAssets).where(eq(creativeAssets.projectId, projectId)).orderBy(desc(creativeAssets.createdAt));
}

export async function getCreativeAsset(id: string): Promise<CreativeAsset | undefined> {
  const [asset] = await db.select().from(creativeAssets).where(eq(creativeAssets.id, id));
  return asset;
}

export async function deleteCreativeAsset(id: string): Promise<boolean> {
  const result = await db.delete(creativeAssets).where(eq(creativeAssets.id, id));
  return (result.rowCount ?? 0) > 0;
}

export async function createProductReferenceImage(data: InsertProductReferenceImage): Promise<ProductReferenceImage> {
  const [img] = await db.insert(productReferenceImages).values(data).returning();
  return img;
}

export async function getProductReferenceImages(): Promise<ProductReferenceImage[]> {
  return db.select().from(productReferenceImages).orderBy(desc(productReferenceImages.createdAt));
}

export async function getProductReferenceImage(id: string): Promise<ProductReferenceImage | undefined> {
  const [img] = await db.select().from(productReferenceImages).where(eq(productReferenceImages.id, id));
  return img;
}

export async function deleteProductReferenceImage(id: string): Promise<boolean> {
  const result = await db.delete(productReferenceImages).where(eq(productReferenceImages.id, id));
  return (result.rowCount ?? 0) > 0;
}

export async function createVideoRenderJob(data: InsertVideoRenderJob): Promise<VideoRenderJob> {
  const [job] = await db.insert(videoRenderJobs).values(data).returning();
  return job;
}

export async function getVideoRenderJob(id: string): Promise<VideoRenderJob | undefined> {
  const [job] = await db.select().from(videoRenderJobs).where(eq(videoRenderJobs.id, id));
  return job;
}

export async function updateVideoRenderJob(id: string, data: Partial<InsertVideoRenderJob>): Promise<VideoRenderJob | undefined> {
  const [updated] = await db.update(videoRenderJobs).set({ ...data, updatedAt: new Date() }).where(eq(videoRenderJobs.id, id)).returning();
  return updated;
}

export type VideoRenderJobFilters = {
  status?: string;
  template?: string;
  campaignId?: string;
  limit?: number;
  offset?: number;
};

export async function getVideoRenderJobs(
  filtersOrLimit: VideoRenderJobFilters | number = 50,
): Promise<VideoRenderJob[]> {
  const filters: VideoRenderJobFilters =
    typeof filtersOrLimit === "number" ? { limit: filtersOrLimit } : filtersOrLimit;
  const conditions: any[] = [];
  if (filters.status) conditions.push(eq(videoRenderJobs.status, filters.status));
  if (filters.template) conditions.push(eq(videoRenderJobs.templateId, filters.template));
  if (filters.campaignId) conditions.push(eq(videoRenderJobs.campaignId, filters.campaignId));

  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 500);
  const offset = Math.max(filters.offset ?? 0, 0);

  let query = db.select().from(videoRenderJobs).$dynamic();
  if (conditions.length > 0) {
    query = query.where(and(...conditions));
  }
  return query.orderBy(desc(videoRenderJobs.createdAt)).limit(limit).offset(offset);
}

export async function deleteVideoRenderJob(id: string): Promise<boolean> {
  const result = await db.delete(videoRenderJobs).where(eq(videoRenderJobs.id, id));
  return (result.rowCount ?? 0) > 0;
}

export async function getVideoRenderJobCounts(opts: { since24h?: boolean } = {}): Promise<{
  pending: number;
  processing: number;
  active: number;
  completed24h: number;
  failed24h: number;
  cancelled24h: number;
}> {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [pendingRows, processingRows, completedRows, failedRows, cancelledRows] = await Promise.all([
    db.select({ c: sql<number>`count(*)::int` }).from(videoRenderJobs).where(eq(videoRenderJobs.status, "pending")),
    db.select({ c: sql<number>`count(*)::int` }).from(videoRenderJobs).where(eq(videoRenderJobs.status, "processing")),
    opts.since24h
      ? db.select({ c: sql<number>`count(*)::int` }).from(videoRenderJobs).where(and(eq(videoRenderJobs.status, "completed"), gte(videoRenderJobs.updatedAt, dayAgo)))
      : Promise.resolve([{ c: 0 }]),
    opts.since24h
      ? db.select({ c: sql<number>`count(*)::int` }).from(videoRenderJobs).where(and(eq(videoRenderJobs.status, "failed"), gte(videoRenderJobs.updatedAt, dayAgo)))
      : Promise.resolve([{ c: 0 }]),
    opts.since24h
      ? db.select({ c: sql<number>`count(*)::int` }).from(videoRenderJobs).where(and(eq(videoRenderJobs.status, "cancelled"), gte(videoRenderJobs.updatedAt, dayAgo)))
      : Promise.resolve([{ c: 0 }]),
  ]);
  const pending = Number(pendingRows[0]?.c ?? 0);
  const processing = Number(processingRows[0]?.c ?? 0);
  return {
    pending,
    processing,
    active: pending + processing,
    completed24h: Number(completedRows[0]?.c ?? 0),
    failed24h: Number(failedRows[0]?.c ?? 0),
    cancelled24h: Number(cancelledRows[0]?.c ?? 0),
  };
}

export async function bulkDeleteVideoRenderJobs(opts: {
  olderThan: Date;
  status?: string;
}): Promise<VideoRenderJob[]> {
  const conditions: any[] = [lt(videoRenderJobs.createdAt, opts.olderThan)];
  if (opts.status) conditions.push(eq(videoRenderJobs.status, opts.status));
  const deleted = await db
    .delete(videoRenderJobs)
    .where(and(...conditions))
    .returning();
  return deleted;
}

export async function getImpressionByImpressionId(impressionId: string, withinHours: number = 1, variantId?: string): Promise<ImpressionEvent | undefined> {
  const cutoff = new Date(Date.now() - withinHours * 60 * 60 * 1000);
  const conditions = [eq(impressionEvents.impressionId, impressionId), gte(impressionEvents.createdAt, cutoff)];
  if (variantId) {
    conditions.push(eq(impressionEvents.variantId, variantId));
  }
  const [event] = await db.select().from(impressionEvents)
    .where(and(...conditions))
    .limit(1);
  return event;
}

export async function createAdSet(data: InsertAdSet): Promise<AdSet> {
  const [adSet] = await db.insert(adSets).values(data).returning();
  return adSet;
}

export async function getAdSets(): Promise<AdSet[]> {
  return db.select().from(adSets).orderBy(desc(adSets.createdAt));
}

export async function getAdSet(id: string): Promise<AdSet | undefined> {
  const [adSet] = await db.select().from(adSets).where(eq(adSets.id, id));
  return adSet;
}

export async function getAdSetsByCampaign(campaignId: string): Promise<AdSet[]> {
  return db.select().from(adSets).where(eq(adSets.campaignId, campaignId)).orderBy(desc(adSets.createdAt));
}

export async function updateAdSet(id: string, data: Partial<InsertAdSet>): Promise<AdSet | undefined> {
  const [updated] = await db.update(adSets).set({ ...data, updatedAt: new Date() }).where(eq(adSets.id, id)).returning();
  return updated;
}

export async function deleteAdSet(id: string): Promise<boolean> {
  const result = await db.delete(adSets).where(eq(adSets.id, id));
  return (result.rowCount ?? 0) > 0;
}

export async function createCampaignLandingPage(data: InsertCampaignLandingPage): Promise<CampaignLandingPage> {
  const [lp] = await db.insert(campaignLandingPages).values(data).returning();
  return lp;
}

export async function getCampaignLandingPages(campaignId: string): Promise<CampaignLandingPage[]> {
  return db.select().from(campaignLandingPages).where(eq(campaignLandingPages.campaignId, campaignId)).orderBy(desc(campaignLandingPages.createdAt));
}

export async function getCampaignLandingPage(id: string): Promise<CampaignLandingPage | undefined> {
  const [lp] = await db.select().from(campaignLandingPages).where(eq(campaignLandingPages.id, id));
  return lp;
}

export async function updateCampaignLandingPage(id: string, data: Partial<InsertCampaignLandingPage>): Promise<CampaignLandingPage | undefined> {
  const [updated] = await db.update(campaignLandingPages).set(data).where(eq(campaignLandingPages.id, id)).returning();
  return updated;
}

export async function deleteCampaignLandingPage(id: string): Promise<boolean> {
  const result = await db.delete(campaignLandingPages).where(eq(campaignLandingPages.id, id));
  return (result.rowCount ?? 0) > 0;
}

export async function createClickEvent(data: InsertClickEvent): Promise<ClickEvent> {
  const [event] = await db.insert(clickEvents).values(data).returning();
  return event;
}

export async function createCampaignPack(data: InsertCampaignPack): Promise<CampaignPack> {
  const [pack] = await db.insert(campaignPacks).values(data).returning();
  return pack;
}

export async function getCampaignPack(id: string): Promise<CampaignPack | undefined> {
  const [pack] = await db.select().from(campaignPacks).where(eq(campaignPacks.id, id));
  return pack;
}

export async function updateCampaignPack(id: string, data: Partial<InsertCampaignPack>): Promise<CampaignPack | undefined> {
  const [updated] = await db.update(campaignPacks).set(data).where(eq(campaignPacks.id, id)).returning();
  return updated;
}

export async function createCreativeFeedback(data: InsertCreativeFeedback): Promise<CreativeFeedback> {
  const [feedback] = await db.insert(creativeFeedback).values(data).returning();
  return feedback;
}

export async function getFeedbackByCreative(creativeId: string): Promise<CreativeFeedback[]> {
  return db.select().from(creativeFeedback)
    .where(eq(creativeFeedback.creativeId, creativeId))
    .orderBy(desc(creativeFeedback.createdAt));
}

export async function getFeedbackSummaryByCreative(creativeId: string): Promise<{
  count: number;
  averageRating: number;
  averageJudgeScore: number | null;
  ratingHistogram: Record<number, number>;
}> {
  const rows = await db.select().from(creativeFeedback)
    .where(eq(creativeFeedback.creativeId, creativeId));
  const histogram: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let ratingSum = 0;
  let judgeSum = 0;
  let judgeCount = 0;
  for (const row of rows) {
    const rating = Number(row.rating);
    if (Number.isFinite(rating) && rating >= 1 && rating <= 5) {
      histogram[rating] = (histogram[rating] ?? 0) + 1;
      ratingSum += rating;
    }
    if (row.judgeScore !== null && row.judgeScore !== undefined) {
      const score = Number(row.judgeScore);
      if (Number.isFinite(score)) {
        judgeSum += score;
        judgeCount += 1;
      }
    }
  }
  return {
    count: rows.length,
    averageRating: rows.length > 0 ? Number((ratingSum / rows.length).toFixed(2)) : 0,
    averageJudgeScore: judgeCount > 0 ? Number((judgeSum / judgeCount).toFixed(2)) : null,
    ratingHistogram: histogram,
  };
}

export async function updateCreativeFeedbackJudge(
  id: string,
  data: { judgeScore: number | null; judgeNotes: string | null; judgeModel: string | null },
): Promise<CreativeFeedback | undefined> {
  const [updated] = await db.update(creativeFeedback)
    .set(data)
    .where(eq(creativeFeedback.id, id))
    .returning();
  return updated;
}

export async function cleanupStuckCampaignPacks(): Promise<number> {
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  const stuckStatuses = ["pending", "generating_angles", "generating_copy", "generating_image", "exporting_formats", "generating_videos"];
  const result = await db.update(campaignPacks)
    .set({ status: "failed", error: "Tidsavbrudd: jobb satt fast i over 2 timer" })
    .where(
      and(
        inArray(campaignPacks.status, stuckStatuses),
        lt(campaignPacks.createdAt, twoHoursAgo)
      )
    )
    .returning();
  return result.length;
}
