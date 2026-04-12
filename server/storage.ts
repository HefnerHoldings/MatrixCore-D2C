import { db } from "./db";
import { eq, ne, desc, and, gte, lte, sql, count, ilike, or, inArray, isNull } from "drizzle-orm";
import { 
  type User, type InsertUser, users,
  type Category, type InsertCategory, categories,
  type Article, type InsertArticle, articles,
  type KeywordSuggestion, type InsertKeywordSuggestion, keywordSuggestions,
  type Session, type InsertSession, sessions,
  type PageView, type InsertPageView, pageViews,
  type Conversion, type InsertConversion, conversions,
  type PageSeo, type InsertPageSeo, pageSeo,
  type Order, type InsertOrder, orders,
  type KeywordRanking, type InsertKeywordRanking, keywordRankings,
  type FunnelEvent, type InsertFunnelEvent, funnelEvents,
  type AiRecommendation, type InsertAiRecommendation, aiRecommendations,
  type ArticleSeoAnalysis, type InsertArticleSeoAnalysis, articleSeoAnalysis,
  type MediaAsset, type InsertMediaAsset, mediaAssets,
  type MediaUsage, type InsertMediaUsage, mediaUsage,
  type MediaRendition, type InsertMediaRendition, mediaRenditions,
  type StructuredData, type InsertStructuredData, structuredData,
  type ContentSchedule, type InsertContentSchedule, contentSchedules,
  type ScheduleRun, type InsertScheduleRun, scheduleRuns,
  type ArticleVersion, type InsertArticleVersion, articleVersions,
  type Redirect, type InsertRedirect, redirects,
  type AiAuditLog, type InsertAiAuditLog, aiAuditLogs,
  type NewsletterSubscriber, type InsertNewsletterSubscriber, newsletterSubscribers,
  type ArticleTemplate, type InsertArticleTemplate, articleTemplates,
  type Site, type InsertSite, sites,
  type ApiKey, type InsertApiKey, apiKeys,
  type Webhook, type InsertWebhook, webhooks,
  type WebhookDelivery, webhookDeliveries,
  type ProductReview, type InsertProductReview, productReviews,
  type VideoReview, type InsertVideoReview, videoReviews,
  type ReviewHelpfulVote, reviewHelpfulVotes,
  type ContentProposal, type InsertContentProposal, contentProposals,
  type PipelineSettings, pipelineSettings,
  type Customer, type InsertCustomer, type UpdateCustomer, customers,
  type CustomerAddress, type InsertCustomerAddress, customerAddresses,
  type Touchpoint, type InsertTouchpoint, touchpoints,
  type FbEventLog, type InsertFbEventLog, fbEventLog,
  type PendingConversion, type InsertPendingConversion, pendingConversions,
  type FraudProfile, type InsertFraudProfile, fraudProfiles,
  type WooSyncLog, type InsertWooSyncLog, wooSyncLog,
  type VisitorProfile, type InsertVisitorProfile, visitorProfiles,
  type AbandonedCart, type InsertAbandonedCart, abandonedCarts,
  type AdCampaign, type InsertAdCampaign, adCampaigns,
  type AdCreative, type InsertAdCreative, adCreatives,
  type AdCreativeVariant, type InsertAdCreativeVariant, adCreativeVariants,
  type AdPerformanceSnapshot, type InsertAdPerformanceSnapshot, adPerformanceSnapshots,
  type AdmarketSyncLog, type InsertAdmarketSyncLog, admarketSyncLog,
  type AiConversation, type InsertAiConversation, aiConversations,
  type AiReminder, type InsertAiReminder, aiReminders,
  aiContextSnapshots,
  type AuditLog, type InsertAuditLog, auditLogs,
  type SiteSetting, siteSettings,
  type AiArticleChange, type InsertAiArticleChange, aiArticleChanges,
  type ImpressionEvent, type InsertImpressionEvent, impressionEvents,
  type AdminNotification, type InsertAdminNotification, adminNotifications,
  type CreativeProject, type InsertCreativeProject, creativeProjects,
  type CreativeAsset, type InsertCreativeAsset, creativeAssets,
  type ProductReferenceImage, type InsertProductReferenceImage, productReferenceImages,
  type VideoRenderJob, type InsertVideoRenderJob, videoRenderJobs,
} from "@shared/schema";

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  
  getCategories(): Promise<Category[]>;
  getCategoryBySlug(slug: string): Promise<Category | undefined>;
  getCategoryById(id: string): Promise<Category | undefined>;
  getChildCategories(parentId: string): Promise<Category[]>;
  getTopLevelCategories(): Promise<Category[]>;
  createCategory(category: InsertCategory): Promise<Category>;
  updateCategory(id: string, category: Partial<InsertCategory>): Promise<Category | undefined>;
  deleteCategory(id: string): Promise<boolean>;
  
  getArticles(options?: { status?: string; categoryId?: string; limit?: number; includeDeleted?: boolean }): Promise<Article[]>;
  getDeletedArticles(): Promise<Article[]>;
  getArticleBySlug(slug: string, publishedOnly?: boolean): Promise<Article | undefined>;
  getArticleById(id: string): Promise<Article | undefined>;
  getArticlesByCategory(categorySlug: string): Promise<Article[]>;
  createArticle(article: InsertArticle): Promise<Article>;
  updateArticle(id: string, article: Partial<InsertArticle>): Promise<Article | undefined>;
  updateArticleWithVersionCheck(id: string, article: Partial<InsertArticle>, expectedVersion: number): Promise<{ success: boolean; article?: Article; conflict?: boolean }>;
  deleteArticle(id: string): Promise<boolean>;
  restoreArticle(id: string): Promise<Article | undefined>;
  permanentlyDeleteArticle(id: string): Promise<boolean>;
  incrementArticleViews(id: string): Promise<number>;
  getScheduledArticles(): Promise<Article[]>;
  publishScheduledArticles(): Promise<number>;
  getArticlesToUnpublish(): Promise<Article[]>;
  unpublishScheduledArticles(): Promise<number>;
  
  getKeywordSuggestions(options?: { used?: boolean }): Promise<KeywordSuggestion[]>;
  createKeywordSuggestion(keyword: InsertKeywordSuggestion): Promise<KeywordSuggestion>;
  markKeywordAsUsed(id: string): Promise<void>;
  deleteKeywordSuggestion(id: string): Promise<boolean>;
  
  getArticleStats(): Promise<{ totalArticles: number; publishedArticles: number; draftArticles: number; scheduledArticles: number; totalViews: number }>;
  
  // Analytics
  createSession(session: InsertSession): Promise<Session>;
  getSession(id: string): Promise<Session | undefined>;
  getSessionByVisitorId(visitorId: string): Promise<Session | undefined>;
  updateSessionLastSeen(id: string): Promise<void>;
  updateSessionAttribution(id: string, attrs: { utmSource?: string | null; utmMedium?: string | null; utmCampaign?: string | null; utmContent?: string | null; utmTerm?: string | null; utmId?: string | null }): Promise<void>;
  
  createPageView(pageView: InsertPageView): Promise<PageView>;
  updatePageViewDuration(url: string, visitorId: string | null, sessionId: string | null, duration: number): Promise<void>;
  getPageViews(options?: { startDate?: Date; endDate?: Date; limit?: number }): Promise<PageView[]>;
  
  createConversion(conversion: InsertConversion): Promise<Conversion>;
  getConversions(options?: { startDate?: Date; endDate?: Date }): Promise<Conversion[]>;
  
  getAnalyticsOverview(days?: number): Promise<{
    totalPageViews: number;
    uniqueVisitors: number;
    totalConversions: number;
    conversionRate: number;
    topSources: { source: string; count: number }[];
    topPages: { url: string; count: number }[];
  }>;
  
  // Page SEO
  getPageSeo(path: string): Promise<PageSeo | undefined>;
  getAllPageSeo(): Promise<PageSeo[]>;
  upsertPageSeo(seo: InsertPageSeo): Promise<PageSeo>;
  
  // Orders
  createOrder(order: InsertOrder): Promise<Order>;
  getOrders(options?: { limit?: number; startDate?: Date }): Promise<Order[]>;
  getOrderByWooOrderId(wooOrderId: string): Promise<Order | undefined>;
  getOrderById(id: string): Promise<Order | undefined>;
  updateOrderStatus(id: string, status: string): Promise<Order | undefined>;
  getOrderStats(days?: number): Promise<{
    totalOrders: number;
    completedOrders: number;
    pendingOrders: number;
    cancelledOrders: number;
    failedOrders: number;
    totalRevenue: number;
    pendingRevenue: number;
    averageOrderValue: number;
    ordersBySource: { source: string; count: number; revenue: number }[];
    ordersByStatus: { status: string; count: number }[];
  }>;

  // Funnel Events
  createFunnelEvent(event: InsertFunnelEvent): Promise<FunnelEvent>;
  getFunnelStats(days?: number): Promise<{
    landing: number;
    productView: number;
    checkoutStart: number;
    checkoutComplete: number;
    dropOffRates: { step: string; rate: number }[];
  }>;

  // Keyword Rankings
  createKeywordRanking(ranking: InsertKeywordRanking): Promise<KeywordRanking>;
  getKeywordRankings(): Promise<KeywordRanking[]>;
  getKeywordRankingHistory(keyword: string, days?: number): Promise<KeywordRanking[]>;

  // AI Recommendations
  createAiRecommendation(rec: InsertAiRecommendation): Promise<AiRecommendation>;
  getAiRecommendations(section?: string): Promise<AiRecommendation[]>;
  updateAiRecommendationStatus(id: string, status: string): Promise<AiRecommendation | undefined>;
  dismissAiRecommendation(id: string): Promise<void>;

  // Article SEO Analysis
  createArticleSeoAnalysis(analysis: InsertArticleSeoAnalysis): Promise<ArticleSeoAnalysis>;
  getArticleSeoAnalysis(articleId: string): Promise<ArticleSeoAnalysis | undefined>;
  getAllArticleSeoAnalyses(): Promise<ArticleSeoAnalysis[]>;

  // Media Assets
  getMediaAssets(options?: { type?: string; search?: string; limit?: number }): Promise<MediaAsset[]>;
  getMediaAssetById(id: string): Promise<MediaAsset | undefined>;
  createMediaAsset(asset: InsertMediaAsset): Promise<MediaAsset>;
  updateMediaAsset(id: string, data: Partial<InsertMediaAsset>): Promise<MediaAsset | undefined>;
  deleteMediaAsset(id: string): Promise<boolean>;

  // Media Usage Tracking
  getMediaUsage(mediaAssetId: string): Promise<MediaUsage[]>;
  trackMediaUsage(usage: InsertMediaUsage): Promise<MediaUsage>;
  removeMediaUsage(mediaAssetId: string, entityId: string, entityType: string): Promise<boolean>;
  getMediaUsedIn(entityId: string, entityType: string): Promise<MediaAsset[]>;

  // Media Renditions
  getMediaRenditions(mediaAssetId: string): Promise<MediaRendition[]>;
  createMediaRendition(rendition: InsertMediaRendition): Promise<MediaRendition>;
  deleteMediaRenditions(mediaAssetId: string): Promise<boolean>;

  // Structured Data
  getStructuredData(options?: { pageType?: string; pagePath?: string }): Promise<StructuredData[]>;
  getStructuredDataById(id: string): Promise<StructuredData | undefined>;
  createStructuredData(data: InsertStructuredData): Promise<StructuredData>;
  updateStructuredData(id: string, data: Partial<InsertStructuredData>): Promise<StructuredData | undefined>;
  deleteStructuredData(id: string): Promise<boolean>;

  // Content Schedules
  getContentSchedules(): Promise<ContentSchedule[]>;
  getContentScheduleById(id: string): Promise<ContentSchedule | undefined>;
  getDueSchedules(): Promise<ContentSchedule[]>;
  createContentSchedule(schedule: InsertContentSchedule): Promise<ContentSchedule>;
  updateContentSchedule(id: string, schedule: Partial<InsertContentSchedule>): Promise<ContentSchedule | undefined>;
  deleteContentSchedule(id: string): Promise<boolean>;
  updateScheduleNextRun(id: string, nextRunAt: Date, lastRunAt?: Date): Promise<void>;

  // Schedule Runs
  createScheduleRun(run: InsertScheduleRun): Promise<ScheduleRun>;
  updateScheduleRun(id: string, data: Partial<InsertScheduleRun>): Promise<ScheduleRun | undefined>;
  getScheduleRuns(scheduleId?: string, limit?: number): Promise<ScheduleRun[]>;

  // Article Versions
  getArticleVersions(articleId: string): Promise<ArticleVersion[]>;
  createArticleVersion(version: InsertArticleVersion): Promise<ArticleVersion>;
  getLatestVersionNumber(articleId: string): Promise<number>;
  getArticleVersionById(id: string): Promise<ArticleVersion | undefined>;

  // AI Article Changes
  getAiArticleChanges(articleId: string, limit?: number): Promise<AiArticleChange[]>;
  createAiArticleChange(change: InsertAiArticleChange): Promise<AiArticleChange>;

  // Redirects
  getRedirects(options?: { isActive?: boolean; limit?: number }): Promise<Redirect[]>;
  getRedirectByFromPath(fromPath: string): Promise<Redirect | undefined>;
  createRedirect(redirect: InsertRedirect): Promise<Redirect>;
  updateRedirect(id: string, data: Partial<InsertRedirect>): Promise<Redirect | undefined>;
  deleteRedirect(id: string): Promise<boolean>;
  incrementRedirectHitCount(id: string): Promise<void>;
  createAutoRedirect(fromPath: string, toPath: string, articleId?: string, categoryId?: string): Promise<Redirect>;

  // AI Audit Logs
  createAiAuditLog(log: InsertAiAuditLog): Promise<AiAuditLog>;
  getAiAuditLogs(options?: { articleId?: string; limit?: number }): Promise<AiAuditLog[]>;
  markAuditLogApplied(id: string): Promise<void>;

  // Newsletter
  getNewsletterSubscribers(options?: { status?: string; limit?: number; offset?: number }): Promise<NewsletterSubscriber[]>;
  getNewsletterSubscriberByEmail(email: string): Promise<NewsletterSubscriber | undefined>;
  createNewsletterSubscriber(subscriber: InsertNewsletterSubscriber): Promise<NewsletterSubscriber>;
  updateNewsletterSubscriber(id: string, subscriber: Partial<InsertNewsletterSubscriber>): Promise<NewsletterSubscriber | undefined>;
  deleteNewsletterSubscriber(id: string): Promise<boolean>;
  getNewsletterStats(): Promise<{ total: number; active: number; unsubscribed: number }>;

  // Article Templates
  getArticleTemplates(): Promise<ArticleTemplate[]>;
  getArticleTemplateById(id: string): Promise<ArticleTemplate | undefined>;
  createArticleTemplate(template: InsertArticleTemplate): Promise<ArticleTemplate>;
  updateArticleTemplate(id: string, template: Partial<InsertArticleTemplate>): Promise<ArticleTemplate | undefined>;
  deleteArticleTemplate(id: string): Promise<boolean>;
  incrementTemplateUsage(id: string): Promise<void>;

  // Product Reviews
  getProductReviews(options?: { status?: string; limit?: number }): Promise<ProductReview[]>;
  getProductReviewById(id: string): Promise<ProductReview | undefined>;
  createProductReview(review: InsertProductReview): Promise<ProductReview>;
  updateProductReview(id: string, review: Partial<InsertProductReview>): Promise<ProductReview | undefined>;
  approveProductReview(id: string, rewardCode: string): Promise<ProductReview | undefined>;
  rejectProductReview(id: string, reason: string): Promise<ProductReview | undefined>;
  deleteProductReview(id: string): Promise<boolean>;
  voteReviewHelpful(reviewId: string, visitorId: string, isHelpful: boolean): Promise<void>;
  getReviewStats(): Promise<{
    totalReviews: number;
    approvedReviews: number;
    pendingReviews: number;
    averageRating: number;
    attributeAverages: {
      gyllenGlod: number;
      hudkvalitet: number;
      opplevdVerdi: number;
      brukervennlighet: number;
      villeAnbefalt: number;
    };
  }>;
  getProductReviewByToken(token: string): Promise<ProductReview | undefined>;

  // Video Reviews
  getVideoReviews(options?: { status?: string; limit?: number }): Promise<VideoReview[]>;
  getVideoReviewById(id: string): Promise<VideoReview | undefined>;
  createVideoReview(review: InsertVideoReview): Promise<VideoReview>;
  updateVideoReview(id: string, review: Partial<InsertVideoReview>): Promise<VideoReview | undefined>;
  approveVideoReview(id: string, giftCardCode: string): Promise<VideoReview | undefined>;
  rejectVideoReview(id: string, reason: string): Promise<VideoReview | undefined>;
  deleteVideoReview(id: string): Promise<boolean>;
  markProductReviewRewardSent(id: string): Promise<ProductReview | undefined>;
  markVideoReviewGiftSent(id: string): Promise<VideoReview | undefined>;

  // Content Pipeline
  getContentProposals(options?: { status?: string; limit?: number }): Promise<ContentProposal[]>;
  getContentProposalById(id: string): Promise<ContentProposal | undefined>;
  createContentProposal(proposal: InsertContentProposal): Promise<ContentProposal>;
  updateContentProposal(id: string, data: Partial<InsertContentProposal>): Promise<ContentProposal | undefined>;
  deleteContentProposal(id: string): Promise<boolean>;
  getContentProposalsByDateRange(start: Date, end: Date): Promise<ContentProposal[]>;
  getPipelineSettings(): Promise<PipelineSettings | undefined>;
  upsertPipelineSettings(settings: Partial<PipelineSettings>): Promise<PipelineSettings>;

  // Customers
  getCustomers(options?: { limit?: number; search?: string; rfmSegment?: string; minFraudScore?: number }): Promise<Customer[]>;
  getCustomerById(id: string): Promise<Customer | undefined>;
  getCustomerByPhone(phone: string): Promise<Customer | undefined>;
  upsertCustomerByPhone(data: InsertCustomer): Promise<Customer>;
  updateCustomer(id: string, data: UpdateCustomer): Promise<Customer | undefined>;
  getCustomerStats(): Promise<{ total: number; champions: number; loyal: number; atRisk: number; blocked: number }>;

  // Customer Addresses
  getCustomerAddresses(customerId: string): Promise<CustomerAddress[]>;
  upsertCustomerAddress(data: InsertCustomerAddress): Promise<CustomerAddress>;
  getAddressesByHash(addressHash: string): Promise<CustomerAddress[]>;

  // Touchpoints
  createTouchpoint(data: InsertTouchpoint): Promise<Touchpoint>;
  getTouchpointsByVisitor(visitorId: string, limit?: number): Promise<Touchpoint[]>;
  getRecentTouchpoints(limit?: number): Promise<Touchpoint[]>;

  // Facebook Event Log
  createFbEventLog(data: InsertFbEventLog): Promise<FbEventLog>;
  getFbEventLogs(options?: { eventName?: string; success?: boolean; limit?: number; startDate?: Date }): Promise<FbEventLog[]>;
  getFbEmqStats(days?: number): Promise<{ eventName: string; count: number; avgParams: number; successRate: number }[]>;

  // Pending Conversions
  createPendingConversion(data: InsertPendingConversion): Promise<PendingConversion>;
  getPendingConversionByWooOrderId(wooOrderId: string): Promise<PendingConversion | undefined>;
  getPendingConversionByOrderId(orderId: string): Promise<PendingConversion | undefined>;
  updatePendingConversionStatus(id: string, status: string, extra?: Partial<PendingConversion>): Promise<PendingConversion | undefined>;
  getPendingConversions(status?: string): Promise<PendingConversion[]>;

  // Fraud Profiles
  createFraudProfile(data: InsertFraudProfile): Promise<FraudProfile>;
  getFraudProfiles(options?: { isActive?: boolean; limit?: number }): Promise<FraudProfile[]>;
  getFraudProfilesByPhone(phone: string): Promise<FraudProfile[]>;
  getFraudProfilesByEmail(email: string): Promise<FraudProfile[]>;
  getFraudProfilesByIp(ip: string): Promise<FraudProfile[]>;
  getFraudProfilesByAddressHash(hash: string): Promise<FraudProfile[]>;
  deactivateFraudProfile(id: string): Promise<void>;

  // WooCommerce Sync Log
  createWooSyncLog(data: InsertWooSyncLog): Promise<WooSyncLog>;
  updateWooSyncLog(id: string, data: Partial<WooSyncLog>): Promise<WooSyncLog | undefined>;
  getWooSyncLogs(limit?: number): Promise<WooSyncLog[]>;

  // Order extensions
  markOrderFraudReviewed(id: string): Promise<Order | undefined>;
  updateOrderFraud(id: string, data: { fraudScore: number; fraudFlags: string; status?: string; customerId?: string }): Promise<Order | undefined>;
  updateOrderWooStatus(id: string, wooStatus: string): Promise<Order | undefined>;
  updateOrderFbPurchase(id: string, firedAt: Date): Promise<Order | undefined>;
  getHighRiskOrders(minScore?: number): Promise<Order[]>;
  getOrdersByCustomerId(customerId: string): Promise<Order[]>;
  getRecentOrdersByPhone(phone: string, hours?: number): Promise<Order[]>;
  getOrdersByStatus(status: string): Promise<Order[]>;
  updateOrderWooId(id: string, wooOrderId: string): Promise<Order | undefined>;
  incrementOrderRetryCount(id: string): Promise<void>;

  // Visitor Profiles
  upsertVisitorProfile(visitorId: string, data: Record<string, unknown>): Promise<void>;
  getVisitorProfiles(limit: number, offset: number): Promise<VisitorProfile[]>;
  getVisitorProfileCount(): Promise<number>;
  getVisitorProfileByVisitorId(visitorId: string): Promise<VisitorProfile | undefined>;
  getAdBlockerStats(): Promise<{ total: number; blocked: number; percentage: number }>;
  getVpnStats(): Promise<{ total: number; vpnSuspected: number; percentage: number }>;

  // Abandoned Carts
  createAbandonedCart(data: InsertAbandonedCart): Promise<AbandonedCart>;
  getAbandonedCartByToken(token: string): Promise<AbandonedCart | undefined>;
  getAbandonedCartsByEmail(email: string): Promise<AbandonedCart[]>;
  getCartsNeedingEmail(minutesOld: number): Promise<AbandonedCart[]>;
  getCartsNeedingSms(minutesOld: number): Promise<AbandonedCart[]>;
  markCartEmailSent(id: string): Promise<void>;
  markCartSmsSent(id: string): Promise<void>;
  markCartRecovered(id: string, orderId: string): Promise<void>;
  getAbandonedCartStats(): Promise<{ total: number; emailSent: number; smsSent: number; recovered: number; recoveryRate: number }>;

  // Data Retention / Cleanup
  cleanupOldTrackingData(retentionDays?: number): Promise<{ pageViews: number; fbEvents: number; touchpoints: number; sessions: number }>;

  // Ad Campaigns
  createAdCampaign(data: InsertAdCampaign): Promise<AdCampaign>;
  getAdCampaigns(): Promise<AdCampaign[]>;
  getAdCampaign(id: string): Promise<AdCampaign | undefined>;
  updateAdCampaign(id: string, data: Partial<InsertAdCampaign>): Promise<AdCampaign | undefined>;
  deleteAdCampaign(id: string): Promise<boolean>;

  // Ad Creatives
  createAdCreative(data: InsertAdCreative): Promise<AdCreative>;
  getAdCreatives(): Promise<AdCreative[]>;
  getAdCreative(id: string): Promise<AdCreative | undefined>;
  updateAdCreative(id: string, data: Partial<InsertAdCreative>): Promise<AdCreative | undefined>;
  deleteAdCreative(id: string): Promise<boolean>;
  getAdCreativesByCampaign(campaignId: string): Promise<AdCreative[]>;

  // Ad Creative Variants
  createAdVariant(data: InsertAdCreativeVariant): Promise<AdCreativeVariant>;
  getAdVariants(): Promise<AdCreativeVariant[]>;
  getAdVariant(id: string): Promise<AdCreativeVariant | undefined>;
  updateAdVariant(id: string, data: Partial<InsertAdCreativeVariant>): Promise<AdCreativeVariant | undefined>;
  deleteAdVariant(id: string): Promise<boolean>;
  getAdVariantsByCreative(creativeId: string): Promise<AdCreativeVariant[]>;
  getAdVariantsByCampaign(campaignId: string): Promise<AdCreativeVariant[]>;
  getAdVariantByUtmContent(utmContent: string): Promise<AdCreativeVariant | undefined>;

  // Ad Performance Snapshots
  createPerformanceSnapshot(data: InsertAdPerformanceSnapshot): Promise<AdPerformanceSnapshot>;
  getPerformanceSnapshots(variantId: string): Promise<AdPerformanceSnapshot[]>;
  getVariantPerformanceHistory(variantId: string, days?: number): Promise<AdPerformanceSnapshot[]>;
  getPerformanceSnapshotsByPlatform(platform: string, days?: number): Promise<AdPerformanceSnapshot[]>;

  // Admarket Sync Log
  createAdmarketSyncLog(data: InsertAdmarketSyncLog): Promise<AdmarketSyncLog>;
  getLatestAdmarketSync(): Promise<AdmarketSyncLog | undefined>;
  getAdmarketSyncHistory(limit?: number): Promise<AdmarketSyncLog[]>;

  // Impression Events (pixel tracking)
  createImpressionEvent(data: InsertImpressionEvent): Promise<ImpressionEvent>;
  getImpressionEventsByVariant(variantId: string, days?: number): Promise<ImpressionEvent[]>;
  getImpressionEventsByCampaign(campaignId: string, days?: number): Promise<ImpressionEvent[]>;

  // Campaign share token
  getAdCampaignByShareToken(token: string): Promise<AdCampaign | undefined>;
  updateAdCampaignShareToken(id: string, token: string): Promise<AdCampaign | undefined>;

  // Campaign rapport aggregation
  getSessionsByUtmCampaign(campaignName: string, days?: number): Promise<Session[]>;
  getOrdersByUtmContents(utmContents: string[], days?: number): Promise<Order[]>;

  // Ad Analytics
  getTopPerformingVariants(limit: number, metric: string): Promise<AdCreativeVariant[]>;
  getAdKnowledgeBase(): Promise<{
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
  }>;

  // AI Conversations
  createAiConversation(msg: InsertAiConversation): Promise<AiConversation>;
  getAiConversationsBySession(sessionId: string, limit?: number): Promise<AiConversation[]>;

  // AI Reminders
  createAiReminder(reminder: InsertAiReminder): Promise<AiReminder>;
  getAiReminders(status?: string): Promise<AiReminder[]>;
  updateAiReminderStatus(id: number, status: string): Promise<AiReminder | undefined>;

  // AI Context Snapshots
  createAiContextSnapshot(snapshotType: string, data: Record<string, unknown>): Promise<void>;
  getLatestAiContextSnapshot(snapshotType: string): Promise<{ id: number; snapshotType: string; data: unknown; createdAt: Date } | undefined>;

  // Audit Logs
  createAuditLog(log: InsertAuditLog): Promise<AuditLog>;
  getAuditLogs(options?: { action?: string; entityType?: string; adminUser?: string; startDate?: Date; endDate?: Date; limit?: number; offset?: number }): Promise<AuditLog[]>;
  getAuditLogCount(options?: { action?: string; entityType?: string; adminUser?: string; startDate?: Date; endDate?: Date }): Promise<number>;

  // Site Settings
  getSiteSettings(): Promise<Record<string, string | null>>;
  getSiteSetting(key: string): Promise<string | null>;
  upsertSiteSetting(key: string, value: string | null): Promise<SiteSetting>;
  upsertSiteSettings(settings: Record<string, string | null>): Promise<void>;

  getAdminNotifications(limit?: number): Promise<AdminNotification[]>;
  getAdminNotificationUnreadCount(): Promise<number>;
  markAdminNotificationRead(id: string): Promise<AdminNotification | undefined>;
  markAllAdminNotificationsRead(): Promise<void>;
  createAdminNotification(data: InsertAdminNotification): Promise<AdminNotification>;

  createCreativeProject(data: InsertCreativeProject): Promise<CreativeProject>;
  getCreativeProjects(): Promise<CreativeProject[]>;
  getCreativeProject(id: string): Promise<CreativeProject | undefined>;
  updateCreativeProject(id: string, data: Partial<InsertCreativeProject>): Promise<CreativeProject | undefined>;
  deleteCreativeProject(id: string): Promise<boolean>;

  createCreativeAsset(data: InsertCreativeAsset): Promise<CreativeAsset>;
  getCreativeAssets(projectId?: string): Promise<CreativeAsset[]>;
  getCreativeAssetsByProject(projectId: string): Promise<CreativeAsset[]>;
  getCreativeAsset(id: string): Promise<CreativeAsset | undefined>;
  deleteCreativeAsset(id: string): Promise<boolean>;

  createProductReferenceImage(data: InsertProductReferenceImage): Promise<ProductReferenceImage>;
  getProductReferenceImages(): Promise<ProductReferenceImage[]>;
  getProductReferenceImage(id: string): Promise<ProductReferenceImage | undefined>;
  deleteProductReferenceImage(id: string): Promise<boolean>;

  createVideoRenderJob(data: InsertVideoRenderJob): Promise<VideoRenderJob>;
  getVideoRenderJob(id: string): Promise<VideoRenderJob | undefined>;
  updateVideoRenderJob(id: string, data: Partial<InsertVideoRenderJob>): Promise<VideoRenderJob | undefined>;
  getVideoRenderJobs(limit?: number): Promise<VideoRenderJob[]>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async getCategories(): Promise<Category[]> {
    return db.select().from(categories).orderBy(categories.sortOrder, categories.name);
  }

  async getCategoryBySlug(slug: string): Promise<Category | undefined> {
    const [category] = await db.select().from(categories).where(eq(categories.slug, slug));
    return category;
  }

  async getCategoryById(id: string): Promise<Category | undefined> {
    const [category] = await db.select().from(categories).where(eq(categories.id, id));
    return category;
  }

  async getChildCategories(parentId: string): Promise<Category[]> {
    return db.select().from(categories)
      .where(eq(categories.parentId, parentId))
      .orderBy(categories.sortOrder, categories.name);
  }

  async getTopLevelCategories(): Promise<Category[]> {
    return db.select().from(categories)
      .where(sql`${categories.parentId} IS NULL`)
      .orderBy(categories.sortOrder, categories.name);
  }

  async createCategory(category: InsertCategory): Promise<Category> {
    const [newCategory] = await db.insert(categories).values(category).returning();
    return newCategory;
  }

  async updateCategory(id: string, category: Partial<InsertCategory>): Promise<Category | undefined> {
    const [updated] = await db.update(categories).set(category).where(eq(categories.id, id)).returning();
    return updated;
  }

  async deleteCategory(id: string): Promise<boolean> {
    const result = await db.delete(categories).where(eq(categories.id, id));
    return true;
  }

  async getArticles(options?: { status?: string; categoryId?: string; limit?: number; includeDeleted?: boolean }): Promise<Article[]> {
    let query = db.select().from(articles);
    
    const conditions = [];
    if (!options?.includeDeleted) {
      conditions.push(sql`${articles.deletedAt} IS NULL`);
    }
    if (options?.status) {
      conditions.push(eq(articles.status, options.status));
    }
    if (options?.categoryId) {
      conditions.push(eq(articles.categoryId, options.categoryId));
    }
    
    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as typeof query;
    }
    
    query = query.orderBy(desc(articles.createdAt)) as typeof query;
    
    if (options?.limit) {
      query = query.limit(options.limit) as typeof query;
    }
    
    return query;
  }

  async getDeletedArticles(): Promise<Article[]> {
    return db.select().from(articles)
      .where(sql`${articles.deletedAt} IS NOT NULL`)
      .orderBy(desc(articles.deletedAt));
  }

  async getArticleBySlug(slug: string, publishedOnly: boolean = true): Promise<Article | undefined> {
    if (publishedOnly) {
      const [article] = await db.select().from(articles)
        .where(and(eq(articles.slug, slug), eq(articles.status, "published"), isNull(articles.deletedAt)));
      return article;
    }
    const [article] = await db.select().from(articles).where(and(eq(articles.slug, slug), isNull(articles.deletedAt)));
    return article;
  }

  async getArticleById(id: string): Promise<Article | undefined> {
    const [article] = await db.select().from(articles).where(eq(articles.id, id));
    return article;
  }

  async getArticlesByCategory(categorySlug: string): Promise<Article[]> {
    const category = await this.getCategoryBySlug(categorySlug);
    if (!category) return [];
    
    return db.select()
      .from(articles)
      .where(and(
        eq(articles.categoryId, category.id),
        eq(articles.status, "published"),
        isNull(articles.deletedAt)
      ))
      .orderBy(desc(articles.publishedAt));
  }

  async createArticle(article: InsertArticle): Promise<Article> {
    const [newArticle] = await db.insert(articles).values({
      ...article,
      updatedAt: new Date(),
    }).returning();
    return newArticle;
  }

  async updateArticle(id: string, article: Partial<InsertArticle>): Promise<Article | undefined> {
    const [updated] = await db.update(articles).set({
      ...article,
      updatedAt: new Date(),
    }).where(eq(articles.id, id)).returning();
    return updated;
  }

  async deleteArticle(id: string): Promise<boolean> {
    const [updated] = await db.update(articles)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(articles.id, id))
      .returning({ id: articles.id });
    return !!updated;
  }

  async restoreArticle(id: string): Promise<Article | undefined> {
    const [restored] = await db.update(articles)
      .set({ deletedAt: null, updatedAt: new Date() })
      .where(eq(articles.id, id))
      .returning();
    return restored;
  }

  async permanentlyDeleteArticle(id: string): Promise<boolean> {
    const result = await db.delete(articles).where(eq(articles.id, id)).returning({ id: articles.id });
    return result.length > 0;
  }

  async incrementArticleViews(id: string): Promise<number> {
    const [updated] = await db.update(articles)
      .set({ views: sql`${articles.views} + 1` })
      .where(eq(articles.id, id))
      .returning({ views: articles.views });
    return updated?.views || 0;
  }

  async getScheduledArticles(): Promise<Article[]> {
    const now = new Date();
    return db.select()
      .from(articles)
      .where(and(
        eq(articles.status, "scheduled"),
        lte(articles.scheduledAt, now)
      ));
  }

  async publishScheduledArticles(): Promise<number> {
    const now = new Date();
    const result = await db.update(articles)
      .set({ status: "published", publishedAt: now, updatedAt: now })
      .where(and(eq(articles.status, "scheduled"), lte(articles.scheduledAt, now)))
      .returning({ id: articles.id, slug: articles.slug });

    if (result.length > 0) {
      const slugs = result.map(r => r.slug).filter(Boolean);
      if (slugs.length > 0) {
        import("./indexnow").then(m =>
          m.notifyContentChange(slugs, 'publish')
        ).catch(e => console.error('[IndexNow] publishScheduledArticles notify error:', e));
      }
    }

    return result.length;
  }

  async getArticlesToUnpublish(): Promise<Article[]> {
    const now = new Date();
    return db.select()
      .from(articles)
      .where(and(
        eq(articles.status, "published"),
        lte(articles.unpublishAt, now)
      ));
  }

  async unpublishScheduledArticles(): Promise<number> {
    const now = new Date();
    const result = await db.update(articles)
      .set({ status: "archived", unpublishAt: null, updatedAt: now })
      .where(and(eq(articles.status, "published"), lte(articles.unpublishAt, now)))
      .returning({ id: articles.id, slug: articles.slug });

    if (result.length > 0) {
      const slugs = result.map(r => r.slug).filter(Boolean);
      if (slugs.length > 0) {
        import("./indexnow").then(m =>
          m.notifyContentChange(slugs, 'unpublish')
        ).catch(e => console.error('[IndexNow] unpublishScheduledArticles notify error:', e));
      }
    }

    return result.length;
  }

  async updateArticleWithVersionCheck(
    id: string, 
    article: Partial<InsertArticle>, 
    expectedVersion: number
  ): Promise<{ success: boolean; article?: Article; conflict?: boolean }> {
    const current = await this.getArticleById(id);
    if (!current) return { success: false };
    
    if (current.version !== expectedVersion) {
      return { success: false, conflict: true, article: current };
    }
    
    const [updated] = await db.update(articles).set({
      ...article,
      version: current.version + 1,
      updatedAt: new Date(),
    }).where(and(
      eq(articles.id, id),
      eq(articles.version, expectedVersion)
    )).returning();
    
    if (!updated) {
      const latest = await this.getArticleById(id);
      return { success: false, conflict: true, article: latest };
    }
    
    return { success: true, article: updated };
  }

  async getKeywordSuggestions(options?: { used?: boolean }): Promise<KeywordSuggestion[]> {
    if (options?.used !== undefined) {
      return db.select()
        .from(keywordSuggestions)
        .where(eq(keywordSuggestions.used, options.used))
        .orderBy(desc(keywordSuggestions.createdAt));
    }
    return db.select().from(keywordSuggestions).orderBy(desc(keywordSuggestions.createdAt));
  }

  async createKeywordSuggestion(keyword: InsertKeywordSuggestion): Promise<KeywordSuggestion> {
    const [newKeyword] = await db.insert(keywordSuggestions).values(keyword).returning();
    return newKeyword;
  }

  async markKeywordAsUsed(id: string): Promise<void> {
    await db.update(keywordSuggestions)
      .set({ used: true })
      .where(eq(keywordSuggestions.id, id));
  }

  async deleteKeywordSuggestion(id: string): Promise<boolean> {
    await db.delete(keywordSuggestions).where(eq(keywordSuggestions.id, id));
    return true;
  }

  async getArticleStats(): Promise<{ totalArticles: number; publishedArticles: number; draftArticles: number; scheduledArticles: number; totalViews: number }> {
    const allArticles = await db.select().from(articles);
    
    return {
      totalArticles: allArticles.length,
      publishedArticles: allArticles.filter((a: Article) => a.status === "published").length,
      draftArticles: allArticles.filter((a: Article) => a.status === "draft").length,
      scheduledArticles: allArticles.filter((a: Article) => a.status === "scheduled").length,
      totalViews: allArticles.reduce((sum: number, a: Article) => sum + (a.views || 0), 0),
    };
  }

  // Analytics - Sessions
  async createSession(session: InsertSession): Promise<Session> {
    const [newSession] = await db.insert(sessions).values(session).returning();
    return newSession;
  }

  async getSession(id: string): Promise<Session | undefined> {
    const [session] = await db.select().from(sessions).where(eq(sessions.id, id));
    return session;
  }

  async getSessionByVisitorId(visitorId: string): Promise<Session | undefined> {
    const [session] = await db.select()
      .from(sessions)
      .where(eq(sessions.visitorId, visitorId))
      .orderBy(desc(sessions.lastSeen))
      .limit(1);
    return session;
  }

  async updateSessionLastSeen(id: string): Promise<void> {
    await db.update(sessions)
      .set({ lastSeen: new Date() })
      .where(eq(sessions.id, id));
  }

  async updateSessionAttribution(id: string, attrs: { utmSource?: string | null; utmMedium?: string | null; utmCampaign?: string | null; utmContent?: string | null; utmTerm?: string | null; utmId?: string | null }): Promise<void> {
    const updates: Record<string, unknown> = {};
    if (attrs.utmSource) updates.utmSource = attrs.utmSource;
    if (attrs.utmMedium) updates.utmMedium = attrs.utmMedium;
    if (attrs.utmCampaign) updates.utmCampaign = attrs.utmCampaign;
    if (attrs.utmContent) updates.utmContent = attrs.utmContent;
    if (attrs.utmTerm) updates.utmTerm = attrs.utmTerm;
    if (attrs.utmId) updates.utmId = attrs.utmId;
    if (Object.keys(updates).length > 0) {
      await db.update(sessions).set(updates).where(eq(sessions.id, id));
    }
  }

  // Analytics - Page Views
  async createPageView(pageView: InsertPageView): Promise<PageView> {
    const [newPageView] = await db.insert(pageViews).values(pageView).returning();
    return newPageView;
  }

  async updatePageViewDuration(url: string, visitorId: string | null, sessionId: string | null, duration: number): Promise<void> {
    const conditions = [eq(pageViews.url, url)];
    if (visitorId) conditions.push(eq(pageViews.visitorId, visitorId));
    if (sessionId) conditions.push(eq(pageViews.sessionId, sessionId));
    await db.update(pageViews)
      .set({ duration })
      .where(and(...conditions));
  }

  async getPageViews(options?: { startDate?: Date; endDate?: Date; limit?: number }): Promise<PageView[]> {
    let query = db.select().from(pageViews);
    const conditions = [];
    
    if (options?.startDate) {
      conditions.push(gte(pageViews.createdAt, options.startDate));
    }
    if (options?.endDate) {
      conditions.push(lte(pageViews.createdAt, options.endDate));
    }
    
    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as typeof query;
    }
    
    query = query.orderBy(desc(pageViews.createdAt)) as typeof query;
    
    if (options?.limit) {
      query = query.limit(options.limit) as typeof query;
    }
    
    return query;
  }

  // Analytics - Conversions
  async createConversion(conversion: InsertConversion): Promise<Conversion> {
    const [newConversion] = await db.insert(conversions).values(conversion).returning();
    return newConversion;
  }

  async getConversions(options?: { startDate?: Date; endDate?: Date }): Promise<Conversion[]> {
    let query = db.select().from(conversions);
    const conditions = [];
    
    if (options?.startDate) {
      conditions.push(gte(conversions.createdAt, options.startDate));
    }
    if (options?.endDate) {
      conditions.push(lte(conversions.createdAt, options.endDate));
    }
    
    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as typeof query;
    }
    
    return query.orderBy(desc(conversions.createdAt));
  }

  // Analytics - Overview
  async getAnalyticsOverview(days: number = 30): Promise<{
    totalPageViews: number;
    uniqueVisitors: number;
    totalConversions: number;
    conversionRate: number;
    topSources: { source: string; count: number }[];
    topPages: { url: string; count: number }[];
  }> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const [pvStats] = await db
      .select({
        total: count(),
        unique: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
      })
      .from(pageViews)
      .where(gte(pageViews.createdAt, startDate));

    const totalPageViews = pvStats?.total ?? 0;
    const uniqueVisitors = pvStats?.unique ?? 0;

    const [convStats] = await db
      .select({ total: count() })
      .from(conversions)
      .where(gte(conversions.createdAt, startDate));

    const totalConversions = convStats?.total ?? 0;

    const topSourcesRaw = await db
      .select({
        source: sql<string>`COALESCE(${sessions.utmSource}, ${sessions.referrer}, 'direct')`,
        count: count(),
      })
      .from(sessions)
      .where(gte(sessions.firstSeen, startDate))
      .groupBy(sql`COALESCE(${sessions.utmSource}, ${sessions.referrer}, 'direct')`)
      .orderBy(sql`count(*) DESC`)
      .limit(10);

    const topPagesRaw = await db
      .select({
        url: pageViews.url,
        count: count(),
      })
      .from(pageViews)
      .where(gte(pageViews.createdAt, startDate))
      .groupBy(pageViews.url)
      .orderBy(sql`count(*) DESC`)
      .limit(10);

    const conversionRate = uniqueVisitors > 0
      ? Math.round(((totalConversions / uniqueVisitors) * 100) * 100) / 100
      : 0;

    return {
      totalPageViews,
      uniqueVisitors,
      totalConversions,
      conversionRate,
      topSources: topSourcesRaw.map(s => ({ source: s.source, count: Number(s.count) })),
      topPages: topPagesRaw.map(p => ({ url: p.url, count: Number(p.count) })),
    };
  }

  // Page SEO
  async getPageSeo(path: string): Promise<PageSeo | undefined> {
    const [seo] = await db.select().from(pageSeo).where(eq(pageSeo.path, path));
    return seo;
  }

  async getAllPageSeo(): Promise<PageSeo[]> {
    return db.select().from(pageSeo).orderBy(pageSeo.path);
  }

  async upsertPageSeo(seo: InsertPageSeo): Promise<PageSeo> {
    const existing = await this.getPageSeo(seo.path);
    if (existing) {
      const [updated] = await db.update(pageSeo)
        .set({ ...seo, updatedAt: new Date() })
        .where(eq(pageSeo.path, seo.path))
        .returning();
      return updated;
    }
    const [newSeo] = await db.insert(pageSeo).values(seo).returning();
    return newSeo;
  }

  // Orders
  async createOrder(order: InsertOrder): Promise<Order> {
    const [newOrder] = await db.insert(orders).values(order).returning();
    return newOrder;
  }

  async getOrders(options?: { limit?: number; startDate?: Date }): Promise<Order[]> {
    const conditions = [];
    if (options?.startDate) {
      conditions.push(gte(orders.createdAt, options.startDate));
    }
    
    const query = db.select().from(orders);
    if (conditions.length > 0) {
      return query.where(and(...conditions)).orderBy(desc(orders.createdAt)).limit(options?.limit || 100);
    }
    return query.orderBy(desc(orders.createdAt)).limit(options?.limit || 100);
  }

  async getOrderByWooOrderId(wooOrderId: string): Promise<Order | undefined> {
    const [order] = await db.select().from(orders).where(eq(orders.wooOrderId, wooOrderId));
    return order;
  }

  async getOrderById(id: string): Promise<Order | undefined> {
    const [order] = await db.select().from(orders).where(eq(orders.id, id));
    return order;
  }

  async updateOrderStatus(id: string, status: string): Promise<Order | undefined> {
    const existing = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    const prevStatus = existing[0]?.status;
    const [updated] = await db.update(orders).set({ status }).where(eq(orders.id, id)).returning();
    if (updated) {
      await this.adjustRevenueOnStatusChange(updated, prevStatus || '', status);
    }
    return updated;
  }

  async getOrderStats(days: number = 30): Promise<{
    totalOrders: number;
    completedOrders: number;
    pendingOrders: number;
    cancelledOrders: number;
    failedOrders: number;
    totalRevenue: number;
    pendingRevenue: number;
    averageOrderValue: number;
    ordersBySource: { source: string; count: number; revenue: number }[];
    ordersByStatus: { status: string; count: number }[];
  }> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const allOrders = await this.getOrders({ startDate });
    
    const cancelledStatuses = ["cancelled", "refunded", "fraud_held", "failed", "woo_failed", "woo_failed_permanent"];
    const cancelledOrders = allOrders.filter(o => cancelledStatuses.includes(o.status || ""));
    const activeOrders = allOrders.filter(o => !cancelledStatuses.includes(o.status || ""));
    const completedOrders = allOrders.filter(o => o.status === "completed");
    const pendingStatuses = ["pending", "woo_created", "processing"];
    const pendingOrders = allOrders.filter(o => pendingStatuses.includes(o.status || ""));
    const failedOrders = allOrders.filter(o => o.status === "failed");
    const totalRevenue = activeOrders.reduce((sum, o) => sum + (o.orderValue || 0), 0);
    const pendingRevenue = 0;
    const averageOrderValue = activeOrders.length > 0 ? totalRevenue / activeOrders.length : 0;

    const sourceStats: Record<string, { count: number; revenue: number }> = {};
    allOrders.forEach(order => {
      const source = order.utmSource || "direct";
      if (!sourceStats[source]) {
        sourceStats[source] = { count: 0, revenue: 0 };
      }
      sourceStats[source].count++;
      if (!cancelledStatuses.includes(order.status || "")) {
        sourceStats[source].revenue += order.orderValue || 0;
      }
    });

    const statusCounts: Record<string, number> = {};
    allOrders.forEach(order => {
      const status = order.status || "pending";
      statusCounts[status] = (statusCounts[status] || 0) + 1;
    });

    return {
      totalOrders: allOrders.length,
      completedOrders: completedOrders.length,
      pendingOrders: pendingOrders.length,
      cancelledOrders: cancelledOrders.length,
      failedOrders: failedOrders.length,
      totalRevenue,
      pendingRevenue,
      averageOrderValue: Math.round(averageOrderValue),
      ordersBySource: Object.entries(sourceStats)
        .map(([source, data]) => ({ source, ...data }))
        .sort((a, b) => b.count - a.count),
      ordersByStatus: Object.entries(statusCounts)
        .map(([status, count]) => ({ status, count }))
        .sort((a, b) => b.count - a.count),
    };
  }

  // Funnel Events
  async createFunnelEvent(event: InsertFunnelEvent): Promise<FunnelEvent> {
    const [newEvent] = await db.insert(funnelEvents).values(event).returning();
    return newEvent;
  }

  async getFunnelStats(days: number = 30): Promise<{
    landing: number;
    productView: number;
    checkoutStart: number;
    formPhoneEntered: number;
    formDetailsShown: number;
    formSubmitted: number;
    checkoutComplete: number;
    dropOffRates: { step: string; rate: number }[];
  }> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const rows = await db.select({
      step: funnelEvents.step,
      cnt: count(),
    }).from(funnelEvents)
      .where(gte(funnelEvents.createdAt, startDate))
      .groupBy(funnelEvents.step);

    const c = (step: string) => rows.find(r => r.step === step)?.cnt ?? 0;

    const stepCounts = {
      landing: c("landing"),
      productView: c("product_view"),
      checkoutStart: c("checkout_start"),
      formPhoneEntered: c("form_phone_entered"),
      formDetailsShown: c("form_details_shown"),
      formSubmitted: c("form_submitted"),
      checkoutComplete: c("checkout_complete") + c("purchase"),
    };

    const dropOff = (from: number, to: number) => from > 0 ? Math.round((1 - to / from) * 100) : 0;

    const dropOffRates = [
      { step: "Landing → Produkt", rate: dropOff(stepCounts.landing, stepCounts.productView) },
      { step: "Produkt → Bestillingsside", rate: dropOff(stepCounts.productView, stepCounts.checkoutStart) },
      { step: "Bestillingsside → Telefon", rate: dropOff(stepCounts.checkoutStart, stepCounts.formPhoneEntered) },
      { step: "Telefon → Skjema vist", rate: dropOff(stepCounts.formPhoneEntered, stepCounts.formDetailsShown) },
      { step: "Skjema vist → Sendt", rate: dropOff(stepCounts.formDetailsShown, stepCounts.formSubmitted) },
      { step: "Sendt → Fullført kjøp", rate: dropOff(stepCounts.formSubmitted, stepCounts.checkoutComplete) },
    ];

    return { ...stepCounts, dropOffRates };
  }

  // Keyword Rankings
  async createKeywordRanking(ranking: InsertKeywordRanking): Promise<KeywordRanking> {
    const [newRanking] = await db.insert(keywordRankings).values(ranking).returning();
    return newRanking;
  }

  async getKeywordRankings(): Promise<KeywordRanking[]> {
    return db.select().from(keywordRankings).orderBy(desc(keywordRankings.checkedAt));
  }

  async getKeywordRankingHistory(keyword: string, days: number = 30): Promise<KeywordRanking[]> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    
    return db.select().from(keywordRankings)
      .where(and(
        eq(keywordRankings.keyword, keyword),
        gte(keywordRankings.checkedAt, startDate)
      ))
      .orderBy(desc(keywordRankings.checkedAt));
  }

  // AI Recommendations
  async createAiRecommendation(rec: InsertAiRecommendation): Promise<AiRecommendation> {
    const [newRec] = await db.insert(aiRecommendations).values(rec).returning();
    return newRec;
  }

  async getAiRecommendations(section?: string): Promise<AiRecommendation[]> {
    if (section) {
      return db.select().from(aiRecommendations)
        .where(and(
          eq(aiRecommendations.section, section),
          eq(aiRecommendations.status, "pending")
        ))
        .orderBy(desc(aiRecommendations.createdAt));
    }
    return db.select().from(aiRecommendations)
      .where(eq(aiRecommendations.status, "pending"))
      .orderBy(desc(aiRecommendations.createdAt));
  }

  async updateAiRecommendationStatus(id: string, status: string): Promise<AiRecommendation | undefined> {
    const [updated] = await db.update(aiRecommendations)
      .set({ status, appliedAt: status === "applied" ? new Date() : null })
      .where(eq(aiRecommendations.id, id))
      .returning();
    return updated;
  }

  async dismissAiRecommendation(id: string): Promise<void> {
    await db.update(aiRecommendations)
      .set({ status: "dismissed" })
      .where(eq(aiRecommendations.id, id));
  }

  // Article SEO Analysis
  async createArticleSeoAnalysis(analysis: InsertArticleSeoAnalysis): Promise<ArticleSeoAnalysis> {
    const existing = analysis.articleId ? await this.getArticleSeoAnalysis(analysis.articleId) : null;
    if (existing) {
      const [updated] = await db.update(articleSeoAnalysis)
        .set({ ...analysis, analyzedAt: new Date() })
        .where(eq(articleSeoAnalysis.articleId, analysis.articleId!))
        .returning();
      return updated;
    }
    const [newAnalysis] = await db.insert(articleSeoAnalysis).values(analysis).returning();
    return newAnalysis;
  }

  async getArticleSeoAnalysis(articleId: string): Promise<ArticleSeoAnalysis | undefined> {
    const [analysis] = await db.select().from(articleSeoAnalysis)
      .where(eq(articleSeoAnalysis.articleId, articleId));
    return analysis;
  }

  async getAllArticleSeoAnalyses(): Promise<ArticleSeoAnalysis[]> {
    return db.select().from(articleSeoAnalysis).orderBy(desc(articleSeoAnalysis.analyzedAt));
  }

  // Media Assets
  async getMediaAssets(options?: { type?: string; search?: string; limit?: number }): Promise<MediaAsset[]> {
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

  async getMediaAssetById(id: string): Promise<MediaAsset | undefined> {
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id));
    return asset;
  }

  async createMediaAsset(asset: InsertMediaAsset): Promise<MediaAsset> {
    const [newAsset] = await db.insert(mediaAssets).values(asset).returning();
    return newAsset;
  }

  async updateMediaAsset(id: string, data: Partial<InsertMediaAsset>): Promise<MediaAsset | undefined> {
    const [updated] = await db.update(mediaAssets)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(mediaAssets.id, id))
      .returning();
    return updated;
  }

  async deleteMediaAsset(id: string): Promise<boolean> {
    await db.delete(mediaAssets).where(eq(mediaAssets.id, id));
    return true;
  }

  // Media Usage Tracking
  async getMediaUsage(mediaAssetId: string): Promise<MediaUsage[]> {
    return db.select()
      .from(mediaUsage)
      .where(eq(mediaUsage.mediaAssetId, mediaAssetId))
      .orderBy(desc(mediaUsage.createdAt));
  }

  async trackMediaUsage(usage: InsertMediaUsage): Promise<MediaUsage> {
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

  async removeMediaUsage(mediaAssetId: string, entityId: string, entityType: string): Promise<boolean> {
    await db.delete(mediaUsage).where(
      and(
        eq(mediaUsage.mediaAssetId, mediaAssetId),
        eq(mediaUsage.entityId, entityId),
        eq(mediaUsage.entityType, entityType)
      )
    );
    return true;
  }

  async getMediaUsedIn(entityId: string, entityType: string): Promise<MediaAsset[]> {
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

  // Media Renditions
  async getMediaRenditions(mediaAssetId: string): Promise<MediaRendition[]> {
    return db.select()
      .from(mediaRenditions)
      .where(eq(mediaRenditions.mediaAssetId, mediaAssetId))
      .orderBy(mediaRenditions.name);
  }

  async createMediaRendition(rendition: InsertMediaRendition): Promise<MediaRendition> {
    const [created] = await db.insert(mediaRenditions).values(rendition).returning();
    return created;
  }

  async deleteMediaRenditions(mediaAssetId: string): Promise<boolean> {
    await db.delete(mediaRenditions).where(eq(mediaRenditions.mediaAssetId, mediaAssetId));
    return true;
  }

  // Structured Data
  async getStructuredData(options?: { pageType?: string; pagePath?: string }): Promise<StructuredData[]> {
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

  async getStructuredDataById(id: string): Promise<StructuredData | undefined> {
    const [data] = await db.select().from(structuredData).where(eq(structuredData.id, id));
    return data;
  }

  async createStructuredData(data: InsertStructuredData): Promise<StructuredData> {
    const [newData] = await db.insert(structuredData).values(data).returning();
    return newData;
  }

  async updateStructuredData(id: string, data: Partial<InsertStructuredData>): Promise<StructuredData | undefined> {
    const [updated] = await db.update(structuredData)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(structuredData.id, id))
      .returning();
    return updated;
  }

  async deleteStructuredData(id: string): Promise<boolean> {
    await db.delete(structuredData).where(eq(structuredData.id, id));
    return true;
  }

  // Content Schedules
  async getContentSchedules(): Promise<ContentSchedule[]> {
    return db.select().from(contentSchedules).orderBy(desc(contentSchedules.createdAt));
  }

  async getContentScheduleById(id: string): Promise<ContentSchedule | undefined> {
    const [schedule] = await db.select().from(contentSchedules).where(eq(contentSchedules.id, id));
    return schedule;
  }

  async getDueSchedules(): Promise<ContentSchedule[]> {
    const now = new Date();
    return db.select().from(contentSchedules)
      .where(and(
        eq(contentSchedules.isActive, true),
        lte(contentSchedules.nextRunAt, now)
      ));
  }

  async createContentSchedule(schedule: InsertContentSchedule): Promise<ContentSchedule> {
    const [newSchedule] = await db.insert(contentSchedules).values(schedule).returning();
    return newSchedule;
  }

  async updateContentSchedule(id: string, schedule: Partial<InsertContentSchedule>): Promise<ContentSchedule | undefined> {
    const [updated] = await db.update(contentSchedules)
      .set({ ...schedule, updatedAt: new Date() })
      .where(eq(contentSchedules.id, id))
      .returning();
    return updated;
  }

  async deleteContentSchedule(id: string): Promise<boolean> {
    await db.delete(contentSchedules).where(eq(contentSchedules.id, id));
    return true;
  }

  async updateScheduleNextRun(id: string, nextRunAt: Date, lastRunAt?: Date): Promise<void> {
    const updateData: Record<string, Date> = { nextRunAt, updatedAt: new Date() };
    if (lastRunAt) {
      updateData.lastRunAt = lastRunAt;
    }
    await db.update(contentSchedules)
      .set(updateData)
      .where(eq(contentSchedules.id, id));
  }

  // Schedule Runs
  async createScheduleRun(run: InsertScheduleRun): Promise<ScheduleRun> {
    const [newRun] = await db.insert(scheduleRuns).values(run).returning();
    return newRun;
  }

  async updateScheduleRun(id: string, data: Partial<InsertScheduleRun>): Promise<ScheduleRun | undefined> {
    const [updated] = await db.update(scheduleRuns)
      .set(data)
      .where(eq(scheduleRuns.id, id))
      .returning();
    return updated;
  }

  async getScheduleRuns(scheduleId?: string, limit: number = 50): Promise<ScheduleRun[]> {
    let query = db.select().from(scheduleRuns);
    
    if (scheduleId) {
      query = query.where(eq(scheduleRuns.scheduleId, scheduleId)) as typeof query;
    }
    
    return query.orderBy(desc(scheduleRuns.startedAt)).limit(limit);
  }

  // Article Versions
  async getArticleVersions(articleId: string): Promise<ArticleVersion[]> {
    return db.select().from(articleVersions)
      .where(eq(articleVersions.articleId, articleId))
      .orderBy(desc(articleVersions.versionNumber));
  }

  async createArticleVersion(version: InsertArticleVersion): Promise<ArticleVersion> {
    const [newVersion] = await db.insert(articleVersions).values(version).returning();
    return newVersion;
  }

  async getLatestVersionNumber(articleId: string): Promise<number> {
    const versions = await db.select({ versionNumber: articleVersions.versionNumber })
      .from(articleVersions)
      .where(eq(articleVersions.articleId, articleId))
      .orderBy(desc(articleVersions.versionNumber))
      .limit(1);
    return versions.length > 0 ? versions[0].versionNumber : 0;
  }

  async getArticleVersionById(id: string): Promise<ArticleVersion | undefined> {
    const [version] = await db.select().from(articleVersions).where(eq(articleVersions.id, id));
    return version;
  }

  // AI Article Changes
  async getAiArticleChanges(articleId: string, limit: number = 10): Promise<AiArticleChange[]> {
    return db.select().from(aiArticleChanges)
      .where(eq(aiArticleChanges.articleId, articleId))
      .orderBy(desc(aiArticleChanges.createdAt))
      .limit(limit);
  }

  async createAiArticleChange(change: InsertAiArticleChange): Promise<AiArticleChange> {
    const [newChange] = await db.insert(aiArticleChanges).values(change).returning();
    return newChange;
  }

  // Redirects
  async getRedirects(options?: { isActive?: boolean; limit?: number }): Promise<Redirect[]> {
    let query = db.select().from(redirects);
    
    if (options?.isActive !== undefined) {
      query = query.where(eq(redirects.isActive, options.isActive)) as typeof query;
    }
    
    return query.orderBy(desc(redirects.createdAt)).limit(options?.limit || 100);
  }

  async getRedirectByFromPath(fromPath: string): Promise<Redirect | undefined> {
    const normalizedPath = fromPath.startsWith('/') ? fromPath : `/${fromPath}`;
    const [redirect] = await db.select().from(redirects)
      .where(and(
        eq(redirects.fromPath, normalizedPath),
        eq(redirects.isActive, true)
      ));
    return redirect;
  }

  async createRedirect(redirect: InsertRedirect): Promise<Redirect> {
    const normalizedRedirect = {
      ...redirect,
      fromPath: redirect.fromPath.startsWith('/') ? redirect.fromPath : `/${redirect.fromPath}`,
      toPath: redirect.toPath.startsWith('/') ? redirect.toPath : `/${redirect.toPath}`,
    };
    const [newRedirect] = await db.insert(redirects).values(normalizedRedirect).returning();
    return newRedirect;
  }

  async updateRedirect(id: string, data: Partial<InsertRedirect>): Promise<Redirect | undefined> {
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

  async deleteRedirect(id: string): Promise<boolean> {
    const result = await db.delete(redirects).where(eq(redirects.id, id));
    return true;
  }

  async incrementRedirectHitCount(id: string): Promise<void> {
    await db.update(redirects)
      .set({ 
        hitCount: sql`${redirects.hitCount} + 1`,
        lastHitAt: new Date()
      })
      .where(eq(redirects.id, id));
  }

  async createAutoRedirect(fromPath: string, toPath: string, articleId?: string, categoryId?: string): Promise<Redirect> {
    const normalizedFrom = fromPath.startsWith('/') ? fromPath : `/${fromPath}`;
    const normalizedTo = toPath.startsWith('/') ? toPath : `/${toPath}`;
    
    // Check if redirect already exists
    const existing = await db.select().from(redirects)
      .where(eq(redirects.fromPath, normalizedFrom));
    
    if (existing.length > 0) {
      // Update existing redirect to point to new destination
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
    
    // Create new redirect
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

  // AI Audit Logs
  async createAiAuditLog(log: InsertAiAuditLog): Promise<AiAuditLog> {
    const [created] = await db.insert(aiAuditLogs).values(log).returning();
    return created;
  }

  async getAiAuditLogs(options?: { articleId?: string; limit?: number }): Promise<AiAuditLog[]> {
    let query = db.select().from(aiAuditLogs);
    
    if (options?.articleId) {
      query = query.where(eq(aiAuditLogs.articleId, options.articleId)) as typeof query;
    }
    
    return query.orderBy(desc(aiAuditLogs.createdAt)).limit(options?.limit || 50);
  }

  async markAuditLogApplied(id: string): Promise<void> {
    await db.update(aiAuditLogs)
      .set({ wasApplied: true })
      .where(eq(aiAuditLogs.id, id));
  }

  // Newsletter
  async getNewsletterSubscribers(options?: { status?: string; limit?: number; offset?: number }): Promise<NewsletterSubscriber[]> {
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

  async getNewsletterSubscriberByEmail(email: string): Promise<NewsletterSubscriber | undefined> {
    const [subscriber] = await db.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.email, email.toLowerCase()));
    return subscriber;
  }

  async createNewsletterSubscriber(subscriber: InsertNewsletterSubscriber): Promise<NewsletterSubscriber> {
    const [created] = await db.insert(newsletterSubscribers).values({
      ...subscriber,
      email: subscriber.email.toLowerCase(),
    }).returning();
    return created;
  }

  async updateNewsletterSubscriber(id: string, subscriber: Partial<InsertNewsletterSubscriber>): Promise<NewsletterSubscriber | undefined> {
    const [updated] = await db.update(newsletterSubscribers)
      .set({ ...subscriber, updatedAt: new Date() })
      .where(eq(newsletterSubscribers.id, id))
      .returning();
    return updated;
  }

  async deleteNewsletterSubscriber(id: string): Promise<boolean> {
    await db.delete(newsletterSubscribers).where(eq(newsletterSubscribers.id, id));
    return true;
  }

  async getNewsletterStats(): Promise<{ total: number; active: number; unsubscribed: number }> {
    const all = await db.select({ count: count() }).from(newsletterSubscribers);
    const active = await db.select({ count: count() }).from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.status, 'active'));
    const unsubscribed = await db.select({ count: count() }).from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.status, 'unsubscribed'));
    
    return {
      total: all[0]?.count || 0,
      active: active[0]?.count || 0,
      unsubscribed: unsubscribed[0]?.count || 0,
    };
  }

  // Article Templates
  async getArticleTemplates(): Promise<ArticleTemplate[]> {
    return db.select().from(articleTemplates).orderBy(desc(articleTemplates.usageCount));
  }

  async getArticleTemplateById(id: string): Promise<ArticleTemplate | undefined> {
    const [template] = await db.select().from(articleTemplates).where(eq(articleTemplates.id, id));
    return template;
  }

  async createArticleTemplate(template: InsertArticleTemplate): Promise<ArticleTemplate> {
    const [created] = await db.insert(articleTemplates).values(template).returning();
    return created;
  }

  async updateArticleTemplate(id: string, template: Partial<InsertArticleTemplate>): Promise<ArticleTemplate | undefined> {
    const [updated] = await db.update(articleTemplates)
      .set({ ...template, updatedAt: new Date() })
      .where(eq(articleTemplates.id, id))
      .returning();
    return updated;
  }

  async deleteArticleTemplate(id: string): Promise<boolean> {
    await db.delete(articleTemplates).where(eq(articleTemplates.id, id));
    return true;
  }

  async incrementTemplateUsage(id: string): Promise<void> {
    await db.update(articleTemplates)
      .set({ usageCount: sql`${articleTemplates.usageCount} + 1` })
      .where(eq(articleTemplates.id, id));
  }

  // Sites
  async getSites(): Promise<Site[]> {
    return db.select().from(sites).orderBy(desc(sites.createdAt));
  }

  async getSiteById(id: string): Promise<Site | undefined> {
    const [site] = await db.select().from(sites).where(eq(sites.id, id));
    return site;
  }

  async getSiteByName(name: string): Promise<Site | undefined> {
    const [site] = await db.select().from(sites).where(eq(sites.name, name));
    return site;
  }

  async createSite(site: InsertSite): Promise<Site> {
    const [created] = await db.insert(sites).values(site).returning();
    return created;
  }

  async updateSite(id: string, site: Partial<InsertSite>): Promise<Site | undefined> {
    const [updated] = await db.update(sites)
      .set({ ...site, updatedAt: new Date() })
      .where(eq(sites.id, id))
      .returning();
    return updated;
  }

  async deleteSite(id: string): Promise<boolean> {
    await db.delete(sites).where(eq(sites.id, id));
    return true;
  }

  // API Keys
  async getApiKeys(): Promise<ApiKey[]> {
    return db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt));
  }

  async getApiKeyById(id: string): Promise<ApiKey | undefined> {
    const [key] = await db.select().from(apiKeys).where(eq(apiKeys.id, id));
    return key;
  }

  async getApiKeyByHash(keyHash: string): Promise<ApiKey | undefined> {
    const [key] = await db.select().from(apiKeys).where(eq(apiKeys.keyHash, keyHash));
    return key;
  }

  async createApiKey(key: InsertApiKey): Promise<ApiKey> {
    const [created] = await db.insert(apiKeys).values(key).returning();
    return created;
  }

  async updateApiKey(id: string, key: Partial<InsertApiKey>): Promise<ApiKey | undefined> {
    const [updated] = await db.update(apiKeys)
      .set(key)
      .where(eq(apiKeys.id, id))
      .returning();
    return updated;
  }

  async updateApiKeyLastUsed(id: string): Promise<void> {
    await db.update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, id));
  }

  async deleteApiKey(id: string): Promise<boolean> {
    await db.delete(apiKeys).where(eq(apiKeys.id, id));
    return true;
  }

  // Webhooks
  async getWebhooks(): Promise<Webhook[]> {
    return db.select().from(webhooks).orderBy(desc(webhooks.createdAt));
  }

  async getWebhookById(id: string): Promise<Webhook | undefined> {
    const [webhook] = await db.select().from(webhooks).where(eq(webhooks.id, id));
    return webhook;
  }

  async getActiveWebhooksForEvent(event: string): Promise<Webhook[]> {
    return db.select().from(webhooks)
      .where(and(
        eq(webhooks.isActive, true),
        sql`${event} = ANY(${webhooks.events})`
      ));
  }

  async createWebhook(webhook: InsertWebhook): Promise<Webhook> {
    const [created] = await db.insert(webhooks).values(webhook).returning();
    return created;
  }

  async updateWebhook(id: string, webhook: Partial<InsertWebhook>): Promise<Webhook | undefined> {
    const [updated] = await db.update(webhooks)
      .set(webhook)
      .where(eq(webhooks.id, id))
      .returning();
    return updated;
  }

  async updateWebhookStatus(id: string, success: boolean): Promise<void> {
    if (success) {
      await db.update(webhooks)
        .set({ lastTriggeredAt: new Date(), failureCount: 0 })
        .where(eq(webhooks.id, id));
    } else {
      await db.update(webhooks)
        .set({ lastTriggeredAt: new Date(), failureCount: sql`${webhooks.failureCount} + 1` })
        .where(eq(webhooks.id, id));
    }
  }

  async deleteWebhook(id: string): Promise<boolean> {
    await db.delete(webhookDeliveries).where(eq(webhookDeliveries.webhookId, id));
    await db.delete(webhooks).where(eq(webhooks.id, id));
    return true;
  }

  // Webhook Deliveries
  async createWebhookDelivery(delivery: Omit<WebhookDelivery, 'id' | 'createdAt'>): Promise<WebhookDelivery> {
    const [created] = await db.insert(webhookDeliveries).values(delivery).returning();
    return created;
  }

  async getWebhookDeliveries(webhookId: string, limit: number = 50): Promise<WebhookDelivery[]> {
    return db.select().from(webhookDeliveries)
      .where(eq(webhookDeliveries.webhookId, webhookId))
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(limit);
  }

  // Product Reviews
  async getProductReviews(options?: { status?: string; limit?: number }): Promise<ProductReview[]> {
    const excludePending = ne(productReviews.status, "token_pending");

    if (options?.status && options?.limit) {
      return db.select().from(productReviews)
        .where(eq(productReviews.status, options.status))
        .orderBy(desc(productReviews.createdAt))
        .limit(options.limit);
    }
    if (options?.status) {
      return db.select().from(productReviews)
        .where(eq(productReviews.status, options.status))
        .orderBy(desc(productReviews.createdAt));
    }
    if (options?.limit) {
      return db.select().from(productReviews)
        .where(excludePending)
        .orderBy(desc(productReviews.createdAt))
        .limit(options.limit);
    }
    return db.select().from(productReviews).where(excludePending).orderBy(desc(productReviews.createdAt));
  }

  async getProductReviewById(id: string): Promise<ProductReview | undefined> {
    const [review] = await db.select().from(productReviews).where(eq(productReviews.id, id));
    return review;
  }

  async createProductReview(review: InsertProductReview): Promise<ProductReview> {
    const [created] = await db.insert(productReviews).values(review).returning();
    return created;
  }

  async updateProductReview(id: string, review: Partial<InsertProductReview>): Promise<ProductReview | undefined> {
    const [updated] = await db.update(productReviews)
      .set(review)
      .where(eq(productReviews.id, id))
      .returning();
    return updated;
  }

  async approveProductReview(id: string, rewardCode: string): Promise<ProductReview | undefined> {
    const [approved] = await db.update(productReviews)
      .set({
        status: 'approved',
        rewardCode: rewardCode,
        approvedAt: new Date(),
      })
      .where(eq(productReviews.id, id))
      .returning();
    return approved;
  }

  async rejectProductReview(id: string, reason: string): Promise<ProductReview | undefined> {
    const [rejected] = await db.update(productReviews)
      .set({
        status: 'rejected',
        rejectionReason: reason,
      })
      .where(eq(productReviews.id, id))
      .returning();
    return rejected;
  }

  async deleteProductReview(id: string): Promise<boolean> {
    await db.delete(reviewHelpfulVotes).where(eq(reviewHelpfulVotes.reviewId, id));
    await db.delete(productReviews).where(eq(productReviews.id, id));
    return true;
  }

  async voteReviewHelpful(reviewId: string, visitorId: string, isHelpful: boolean): Promise<void> {
    // Check if already voted
    const [existingVote] = await db.select().from(reviewHelpfulVotes)
      .where(and(
        eq(reviewHelpfulVotes.reviewId, reviewId),
        eq(reviewHelpfulVotes.visitorId, visitorId)
      ));

    if (existingVote) {
      // Update existing vote
      if (existingVote.isHelpful !== isHelpful) {
        await db.update(reviewHelpfulVotes)
          .set({ isHelpful })
          .where(eq(reviewHelpfulVotes.id, existingVote.id));
        
        // Update counts
        if (isHelpful) {
          await db.update(productReviews)
            .set({
              helpfulCount: sql`${productReviews.helpfulCount} + 1`,
              notHelpfulCount: sql`${productReviews.notHelpfulCount} - 1`
            })
            .where(eq(productReviews.id, reviewId));
        } else {
          await db.update(productReviews)
            .set({
              helpfulCount: sql`${productReviews.helpfulCount} - 1`,
              notHelpfulCount: sql`${productReviews.notHelpfulCount} + 1`
            })
            .where(eq(productReviews.id, reviewId));
        }
      }
    } else {
      // Create new vote
      await db.insert(reviewHelpfulVotes).values({
        reviewId,
        visitorId,
        isHelpful
      });
      
      // Update counts
      if (isHelpful) {
        await db.update(productReviews)
          .set({ helpfulCount: sql`${productReviews.helpfulCount} + 1` })
          .where(eq(productReviews.id, reviewId));
      } else {
        await db.update(productReviews)
          .set({ notHelpfulCount: sql`${productReviews.notHelpfulCount} + 1` })
          .where(eq(productReviews.id, reviewId));
      }
    }
  }

  async getReviewStats(): Promise<{
    totalReviews: number;
    approvedReviews: number;
    pendingReviews: number;
    averageRating: number;
    attributeAverages: {
      gyllenGlod: number;
      hudkvalitet: number;
      opplevdVerdi: number;
      brukervennlighet: number;
      villeAnbefalt: number;
    };
  }> {
    const allReviews = await db.select().from(productReviews);
    const submittedReviews = allReviews.filter(r => r.status !== 'token_pending');
    const approvedReviews = allReviews.filter(r => r.status === 'approved');
    const pendingReviews = allReviews.filter(r => r.status === 'pending');

    const avgRating = approvedReviews.length > 0
      ? approvedReviews.reduce((sum, r) => sum + r.rating, 0) / approvedReviews.length
      : 0;

    const getAvg = (field: keyof ProductReview) => {
      const values = approvedReviews.filter(r => r[field] !== null).map(r => r[field] as number);
      return values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    };

    return {
      totalReviews: submittedReviews.length,
      approvedReviews: approvedReviews.length,
      pendingReviews: pendingReviews.length,
      averageRating: Math.round(avgRating * 10) / 10,
      attributeAverages: {
        gyllenGlod: Math.round(getAvg('gyllenGlod') * 10) / 10,
        hudkvalitet: Math.round(getAvg('hudkvalitet') * 10) / 10,
        opplevdVerdi: Math.round(getAvg('opplevdVerdi') * 10) / 10,
        brukervennlighet: Math.round(getAvg('brukervennlighet') * 10) / 10,
        villeAnbefalt: Math.round(getAvg('villeAnbefalt') * 10) / 10,
      }
    };
  }

  async getProductReviewByToken(token: string): Promise<ProductReview | undefined> {
    const [review] = await db.select().from(productReviews).where(eq(productReviews.reviewToken, token)).limit(1);
    return review;
  }

  // Video Reviews
  async getVideoReviews(options?: { status?: string; limit?: number }): Promise<VideoReview[]> {
    if (options?.status && options?.limit) {
      return db.select().from(videoReviews)
        .where(eq(videoReviews.status, options.status))
        .orderBy(desc(videoReviews.createdAt))
        .limit(options.limit);
    }
    if (options?.status) {
      return db.select().from(videoReviews)
        .where(eq(videoReviews.status, options.status))
        .orderBy(desc(videoReviews.createdAt));
    }
    if (options?.limit) {
      return db.select().from(videoReviews)
        .orderBy(desc(videoReviews.createdAt))
        .limit(options.limit);
    }
    return db.select().from(videoReviews).orderBy(desc(videoReviews.createdAt));
  }

  async getVideoReviewById(id: string): Promise<VideoReview | undefined> {
    const [review] = await db.select().from(videoReviews).where(eq(videoReviews.id, id));
    return review;
  }

  async createVideoReview(review: InsertVideoReview): Promise<VideoReview> {
    const [created] = await db.insert(videoReviews).values(review).returning();
    return created;
  }

  async updateVideoReview(id: string, review: Partial<InsertVideoReview>): Promise<VideoReview | undefined> {
    const [updated] = await db.update(videoReviews)
      .set(review)
      .where(eq(videoReviews.id, id))
      .returning();
    return updated;
  }

  async approveVideoReview(id: string, giftCardCode: string): Promise<VideoReview | undefined> {
    const [approved] = await db.update(videoReviews)
      .set({
        status: 'approved',
        giftCardCode: giftCardCode,
        approvedAt: new Date(),
      })
      .where(eq(videoReviews.id, id))
      .returning();
    return approved;
  }

  async rejectVideoReview(id: string, reason: string): Promise<VideoReview | undefined> {
    const [rejected] = await db.update(videoReviews)
      .set({
        status: 'rejected',
        rejectionReason: reason,
      })
      .where(eq(videoReviews.id, id))
      .returning();
    return rejected;
  }

  async deleteVideoReview(id: string): Promise<boolean> {
    await db.delete(videoReviews).where(eq(videoReviews.id, id));
    return true;
  }

  async markProductReviewRewardSent(id: string): Promise<ProductReview | undefined> {
    const [updated] = await db.update(productReviews)
      .set({
        rewardSent: true,
        rewardSentAt: new Date(),
      })
      .where(eq(productReviews.id, id))
      .returning();
    return updated;
  }

  async markVideoReviewGiftSent(id: string): Promise<VideoReview | undefined> {
    const [updated] = await db.update(videoReviews)
      .set({
        giftCardSent: true,
        giftCardSentAt: new Date(),
      })
      .where(eq(videoReviews.id, id))
      .returning();
    return updated;
  }

  async getContentProposals(options?: { status?: string; limit?: number }): Promise<ContentProposal[]> {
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

  async getContentProposalById(id: string): Promise<ContentProposal | undefined> {
    const [proposal] = await db.select().from(contentProposals).where(eq(contentProposals.id, id));
    return proposal;
  }

  async createContentProposal(proposal: InsertContentProposal): Promise<ContentProposal> {
    const [created] = await db.insert(contentProposals).values(proposal).returning();
    return created;
  }

  async updateContentProposal(id: string, data: Partial<InsertContentProposal>): Promise<ContentProposal | undefined> {
    const [updated] = await db.update(contentProposals)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(contentProposals.id, id))
      .returning();
    return updated;
  }

  async deleteContentProposal(id: string): Promise<boolean> {
    await db.delete(contentProposals).where(eq(contentProposals.id, id));
    return true;
  }

  async getContentProposalsByDateRange(start: Date, end: Date): Promise<ContentProposal[]> {
    return db.select().from(contentProposals)
      .where(and(
        gte(contentProposals.scheduledDate, start),
        lte(contentProposals.scheduledDate, end)
      ))
      .orderBy(contentProposals.scheduledDate);
  }

  async getPipelineSettings(): Promise<PipelineSettings | undefined> {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    return settings;
  }

  async upsertPipelineSettings(settings: Partial<PipelineSettings>): Promise<PipelineSettings> {
    const existing = await this.getPipelineSettings();
    if (existing) {
      const [updated] = await db.update(pipelineSettings)
        .set({ ...settings, updatedAt: new Date() })
        .where(eq(pipelineSettings.id, existing.id))
        .returning();
      return updated;
    }
    const [created] = await db.insert(pipelineSettings)
      .values(settings)
      .returning();
    return created;
  }

  async getCustomers(options?: { limit?: number; search?: string; rfmSegment?: string; minFraudScore?: number }): Promise<Customer[]> {
    const conditions = [];
    if (options?.search) {
      conditions.push(or(
        ilike(customers.phone, `%${options.search}%`),
        ilike(customers.email, `%${options.search}%`),
        ilike(customers.firstName, `%${options.search}%`),
        ilike(customers.lastName, `%${options.search}%`)
      ));
    }
    if (options?.rfmSegment) conditions.push(eq(customers.rfmSegment, options.rfmSegment));
    if (options?.minFraudScore) conditions.push(gte(customers.fraudScore, options.minFraudScore));

    const query = db.select().from(customers);
    if (conditions.length > 0) {
      return query.where(and(...conditions)).orderBy(desc(customers.lastOrderAt)).limit(options?.limit || 100);
    }
    return query.orderBy(desc(customers.lastOrderAt)).limit(options?.limit || 100);
  }

  async getCustomerById(id: string): Promise<Customer | undefined> {
    const [customer] = await db.select().from(customers).where(eq(customers.id, id));
    return customer;
  }

  async getCustomerByPhone(phone: string): Promise<Customer | undefined> {
    const [customer] = await db.select().from(customers).where(eq(customers.phone, phone));
    return customer;
  }

  async upsertCustomerByPhone(data: InsertCustomer): Promise<Customer> {
    const existing = await this.getCustomerByPhone(data.phone);
    if (existing) {
      const updateData: UpdateCustomer = { updatedAt: new Date() };
      if (data.email && !existing.email) updateData.email = data.email;
      if (data.firstName && !existing.firstName) updateData.firstName = data.firstName;
      if (data.lastName && !existing.lastName) updateData.lastName = data.lastName;
      updateData.totalOrders = (existing.totalOrders || 0) + 1;
      updateData.totalRevenue = (existing.totalRevenue || 0) + (data.totalRevenue || 0);
      updateData.clv = (existing.totalRevenue || 0) + (data.totalRevenue || 0);
      updateData.lastOrderAt = new Date();
      updateData.lastUtmSource = data.lastUtmSource;
      updateData.lastUtmMedium = data.lastUtmMedium;
      updateData.lastUtmCampaign = data.lastUtmCampaign;
      if (!existing.firstUtmSource && data.firstUtmSource) {
        updateData.firstUtmSource = data.firstUtmSource;
        updateData.firstUtmMedium = data.firstUtmMedium;
        updateData.firstUtmCampaign = data.firstUtmCampaign;
        updateData.firstLandingPage = data.firstLandingPage;
        updateData.firstReferrer = data.firstReferrer;
      }
      const [updated] = await db.update(customers).set(updateData).where(eq(customers.id, existing.id)).returning();
      return updated;
    }
    const [created] = await db.insert(customers).values({
      ...data,
      totalOrders: 1,
      firstOrderAt: new Date(),
      lastOrderAt: new Date(),
    }).returning();
    return created;
  }

  async updateCustomer(id: string, data: UpdateCustomer): Promise<Customer | undefined> {
    const updatePayload: UpdateCustomer = { ...data, updatedAt: new Date() };
    const [updated] = await db.update(customers).set(updatePayload).where(eq(customers.id, id)).returning();
    return updated;
  }

  private async adjustRevenueOnStatusChange(order: Order, prevStatus: string, newStatus: string): Promise<void> {
    try {
      const customerId = order.customerId;
      if (!customerId) {
        const customer = await this.getCustomerByPhone(order.phone);
        if (!customer) return;
        await this.adjustCustomerRevenue(customer.id, order, prevStatus, newStatus);
      } else {
        await this.adjustCustomerRevenue(customerId, order, prevStatus, newStatus);
      }
    } catch (err) {
      console.error('[Storage] Failed to adjust customer revenue on status change:', err);
    }
  }

  private async adjustCustomerRevenue(customerId: string, order: Order, prevStatus: string, newStatus: string): Promise<void> {
    const excludedStatuses = ['cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent'];
    const wasExcluded = excludedStatuses.includes(prevStatus);
    const isNowExcluded = excludedStatuses.includes(newStatus);
    const orderValue = order.orderValue || 0;

    if (wasExcluded && !isNowExcluded) {
      await db.update(customers).set({
        totalRevenue: sql`GREATEST(COALESCE(${customers.totalRevenue}, 0) + ${orderValue}, 0)`,
        clv: sql`GREATEST(COALESCE(${customers.totalRevenue}, 0) + ${orderValue}, 0)`,
        updatedAt: new Date(),
      }).where(eq(customers.id, customerId));
    } else if (!wasExcluded && isNowExcluded) {
      await db.update(customers).set({
        totalRevenue: sql`GREATEST(COALESCE(${customers.totalRevenue}, 0) - ${orderValue}, 0)`,
        clv: sql`GREATEST(COALESCE(${customers.totalRevenue}, 0) - ${orderValue}, 0)`,
        updatedAt: new Date(),
      }).where(eq(customers.id, customerId));
    }
  }

  async getCustomerStats(): Promise<{ total: number; champions: number; loyal: number; atRisk: number; blocked: number }> {
    const allCustomers = await db.select().from(customers);
    return {
      total: allCustomers.length,
      champions: allCustomers.filter(c => c.rfmSegment === 'champion').length,
      loyal: allCustomers.filter(c => c.rfmSegment === 'loyal').length,
      atRisk: allCustomers.filter(c => c.rfmSegment === 'at_risk').length,
      blocked: allCustomers.filter(c => c.isBlocked).length,
    };
  }

  async getCustomerAddresses(customerId: string): Promise<CustomerAddress[]> {
    return db.select().from(customerAddresses).where(eq(customerAddresses.customerId, customerId));
  }

  async upsertCustomerAddress(data: InsertCustomerAddress): Promise<CustomerAddress> {
    if (data.addressHash) {
      const [existing] = await db.select().from(customerAddresses)
        .where(and(eq(customerAddresses.addressHash, data.addressHash), eq(customerAddresses.phone, data.phone)));
      if (existing) {
        const existingNames: string[] = existing.names ? JSON.parse(existing.names) : [];
        const fullName = `${data.names || ''}`.trim();
        if (fullName && !existingNames.includes(fullName)) existingNames.push(fullName);
        const [updated] = await db.update(customerAddresses).set({
          timesUsed: (existing.timesUsed || 0) + 1,
          lastUsedAt: new Date(),
          names: JSON.stringify(existingNames),
        }).where(eq(customerAddresses.id, existing.id)).returning();
        return updated;
      }
    }
    const [created] = await db.insert(customerAddresses).values(data).returning();
    return created;
  }

  async getAddressesByHash(addressHash: string): Promise<CustomerAddress[]> {
    return db.select().from(customerAddresses).where(eq(customerAddresses.addressHash, addressHash));
  }

  async createTouchpoint(data: InsertTouchpoint): Promise<Touchpoint> {
    const [touchpoint] = await db.insert(touchpoints).values(data).returning();
    return touchpoint;
  }

  async getTouchpointsByVisitor(visitorId: string, limit?: number): Promise<Touchpoint[]> {
    return db.select().from(touchpoints)
      .where(eq(touchpoints.visitorId, visitorId))
      .orderBy(desc(touchpoints.createdAt))
      .limit(limit || 50);
  }

  async getRecentTouchpoints(limit?: number): Promise<Touchpoint[]> {
    return db.select().from(touchpoints)
      .orderBy(desc(touchpoints.createdAt))
      .limit(limit || 200);
  }

  async createFbEventLog(data: InsertFbEventLog): Promise<FbEventLog> {
    const [log] = await db.insert(fbEventLog).values(data).returning();
    return log;
  }

  async getFbEventLogs(options?: { eventName?: string; success?: boolean; limit?: number; startDate?: Date }): Promise<FbEventLog[]> {
    const conditions = [];
    if (options?.eventName) conditions.push(eq(fbEventLog.eventName, options.eventName));
    if (options?.success !== undefined) conditions.push(eq(fbEventLog.success, options.success));
    if (options?.startDate) conditions.push(gte(fbEventLog.createdAt, options.startDate));

    const query = db.select().from(fbEventLog);
    if (conditions.length > 0) {
      return query.where(and(...conditions)).orderBy(desc(fbEventLog.createdAt)).limit(options?.limit || 100);
    }
    return query.orderBy(desc(fbEventLog.createdAt)).limit(options?.limit || 100);
  }

  async getFbEmqStats(days?: number): Promise<{ eventName: string; count: number; avgParams: number; successRate: number }[]> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - (days || 7));

    const results = await db.select({
      eventName: fbEventLog.eventName,
      count: count(),
      avgParams: sql<number>`AVG(${fbEventLog.paramCount})`,
      successCount: sql<number>`SUM(CASE WHEN ${fbEventLog.success} THEN 1 ELSE 0 END)`,
    }).from(fbEventLog)
      .where(gte(fbEventLog.createdAt, startDate))
      .groupBy(fbEventLog.eventName);

    return results.map(r => ({
      eventName: r.eventName,
      count: Number(r.count),
      avgParams: Number(r.avgParams) || 0,
      successRate: r.count > 0 ? (Number(r.successCount) / Number(r.count)) * 100 : 0,
    }));
  }

  async createPendingConversion(data: InsertPendingConversion): Promise<PendingConversion> {
    const [conv] = await db.insert(pendingConversions).values(data).returning();
    return conv;
  }

  async getPendingConversionByWooOrderId(wooOrderId: string): Promise<PendingConversion | undefined> {
    const [conv] = await db.select().from(pendingConversions).where(eq(pendingConversions.wooOrderId, wooOrderId));
    return conv;
  }

  async getPendingConversionByOrderId(orderId: string): Promise<PendingConversion | undefined> {
    const [conv] = await db.select().from(pendingConversions).where(eq(pendingConversions.orderId, orderId));
    return conv;
  }

  async updatePendingConversionStatus(id: string, status: string, extra?: Partial<PendingConversion>): Promise<PendingConversion | undefined> {
    const updateData: Record<string, unknown> = { status };
    if (status === 'fired') updateData.firedAt = new Date();
    if (status === 'cancelled') updateData.cancelledAt = new Date();
    if (extra) Object.assign(updateData, extra);
    const [updated] = await db.update(pendingConversions).set(updateData).where(eq(pendingConversions.id, id)).returning();
    return updated;
  }

  async getPendingConversions(status?: string): Promise<PendingConversion[]> {
    if (status) {
      return db.select().from(pendingConversions).where(eq(pendingConversions.status, status)).orderBy(desc(pendingConversions.createdAt));
    }
    return db.select().from(pendingConversions).orderBy(desc(pendingConversions.createdAt));
  }

  async createFraudProfile(data: InsertFraudProfile): Promise<FraudProfile> {
    const [profile] = await db.insert(fraudProfiles).values(data).returning();
    return profile;
  }

  async getFraudProfiles(options?: { isActive?: boolean; limit?: number }): Promise<FraudProfile[]> {
    const conditions = [];
    if (options?.isActive !== undefined) conditions.push(eq(fraudProfiles.isActive, options.isActive));
    const query = db.select().from(fraudProfiles);
    if (conditions.length > 0) {
      return query.where(and(...conditions)).orderBy(desc(fraudProfiles.createdAt)).limit(options?.limit || 100);
    }
    return query.orderBy(desc(fraudProfiles.createdAt)).limit(options?.limit || 100);
  }

  async getFraudProfilesByPhone(phone: string): Promise<FraudProfile[]> {
    return db.select().from(fraudProfiles).where(and(eq(fraudProfiles.phone, phone), eq(fraudProfiles.isActive, true)));
  }

  async getFraudProfilesByEmail(email: string): Promise<FraudProfile[]> {
    return db.select().from(fraudProfiles).where(and(eq(fraudProfiles.email, email), eq(fraudProfiles.isActive, true)));
  }

  async getFraudProfilesByIp(ip: string): Promise<FraudProfile[]> {
    return db.select().from(fraudProfiles).where(and(eq(fraudProfiles.ipAddress, ip), eq(fraudProfiles.isActive, true)));
  }

  async getFraudProfilesByAddressHash(hash: string): Promise<FraudProfile[]> {
    return db.select().from(fraudProfiles).where(and(eq(fraudProfiles.addressHash, hash), eq(fraudProfiles.isActive, true)));
  }

  async deactivateFraudProfile(id: string): Promise<void> {
    await db.update(fraudProfiles).set({ isActive: false }).where(eq(fraudProfiles.id, id));
  }

  async createWooSyncLog(data: InsertWooSyncLog): Promise<WooSyncLog> {
    const [log] = await db.insert(wooSyncLog).values(data).returning();
    return log;
  }

  async updateWooSyncLog(id: string, data: Partial<WooSyncLog>): Promise<WooSyncLog | undefined> {
    const [updated] = await db.update(wooSyncLog).set(data).where(eq(wooSyncLog.id, id)).returning();
    return updated;
  }

  async getWooSyncLogs(limit?: number): Promise<WooSyncLog[]> {
    return db.select().from(wooSyncLog).orderBy(desc(wooSyncLog.startedAt)).limit(limit || 50);
  }

  async markOrderFraudReviewed(id: string): Promise<Order | undefined> {
    const [updated] = await db.update(orders).set({ fraudReviewed: true, fraudReviewedAt: new Date() }).where(eq(orders.id, id)).returning();
    return updated;
  }

  async updateOrderFraud(id: string, data: { fraudScore: number; fraudFlags: string; status?: string; customerId?: string }): Promise<Order | undefined> {
    const updateData: Record<string, unknown> = {
      fraudScore: data.fraudScore,
      fraudFlags: data.fraudFlags,
    };
    if (data.status) updateData.status = data.status;
    if (data.customerId) updateData.customerId = data.customerId;
    const [updated] = await db.update(orders).set(updateData).where(eq(orders.id, id)).returning();
    return updated;
  }

  async updateOrderWooStatus(id: string, wooStatus: string): Promise<Order | undefined> {
    const updateData: Record<string, unknown> = { wooStatus, wooSyncedAt: new Date() };
    if (wooStatus === "processing") {
      const [existing] = await db.select({ processingStartedAt: orders.processingStartedAt }).from(orders).where(eq(orders.id, id)).limit(1);
      if (existing && !existing.processingStartedAt) {
        updateData.processingStartedAt = new Date();
      }
    }
    const [updated] = await db.update(orders).set(updateData).where(eq(orders.id, id)).returning();
    return updated;
  }

  async updateOrderFbPurchase(id: string, firedAt: Date): Promise<Order | undefined> {
    const [updated] = await db.update(orders).set({ fbPurchaseFired: true, fbPurchaseFiredAt: firedAt }).where(eq(orders.id, id)).returning();
    return updated;
  }

  async getHighRiskOrders(minScore?: number): Promise<Order[]> {
    return db.select().from(orders)
      .where(gte(orders.fraudScore, minScore || 31))
      .orderBy(desc(orders.createdAt));
  }

  async getOrdersByCustomerId(customerId: string): Promise<Order[]> {
    return db.select().from(orders).where(eq(orders.customerId, customerId)).orderBy(desc(orders.createdAt));
  }

  async getRecentOrdersByPhone(phone: string, hours?: number): Promise<Order[]> {
    const since = new Date();
    since.setHours(since.getHours() - (hours || 24));
    return db.select().from(orders)
      .where(and(eq(orders.phone, phone), gte(orders.createdAt, since)))
      .orderBy(desc(orders.createdAt));
  }

  async getOrdersByStatus(status: string): Promise<Order[]> {
    return db.select().from(orders).where(eq(orders.status, status)).orderBy(desc(orders.createdAt));
  }

  async updateOrderWooId(id: string, wooOrderId: string): Promise<Order | undefined> {
    const [updated] = await db.update(orders).set({ wooOrderId }).where(eq(orders.id, id)).returning();
    return updated;
  }

  async incrementOrderRetryCount(id: string): Promise<void> {
    await db.execute(sql`UPDATE orders SET retry_count = COALESCE(retry_count, 0) + 1 WHERE id = ${id}`);
  }
  async upsertVisitorProfile(visitorId: string, data: Record<string, unknown>): Promise<void> {
    const existing = await db.select().from(visitorProfiles).where(eq(visitorProfiles.visitorId, visitorId)).limit(1);
    const profileData = { ...data, visitorId, updatedAt: new Date() };
    if (existing.length > 0) {
      await db.update(visitorProfiles).set(profileData).where(eq(visitorProfiles.visitorId, visitorId));
    } else {
      await db.insert(visitorProfiles).values(profileData as any);
    }
  }

  async getVisitorProfiles(limit: number, offset: number): Promise<VisitorProfile[]> {
    return db.select().from(visitorProfiles).orderBy(desc(visitorProfiles.updatedAt)).limit(limit).offset(offset);
  }

  async getVisitorProfileCount(): Promise<number> {
    const [result] = await db.select({ count: count() }).from(visitorProfiles);
    return Number(result?.count || 0);
  }

  async getVisitorProfileByVisitorId(visitorId: string): Promise<VisitorProfile | undefined> {
    const [profile] = await db.select().from(visitorProfiles).where(eq(visitorProfiles.visitorId, visitorId)).limit(1);
    return profile;
  }

  async getAdBlockerStats(): Promise<{ total: number; blocked: number; percentage: number }> {
    const [totalResult] = await db.select({ count: count() }).from(visitorProfiles);
    const total = Number(totalResult?.count || 0);
    const [blockedResult] = await db.select({ count: count() }).from(visitorProfiles).where(eq(visitorProfiles.adBlocker, true));
    const blocked = Number(blockedResult?.count || 0);
    const percentage = total > 0 ? Math.round((blocked / total) * 100) : 0;
    return { total, blocked, percentage };
  }

  async getVpnStats(): Promise<{ total: number; vpnSuspected: number; percentage: number }> {
    const [totalResult] = await db.select({ count: count() }).from(visitorProfiles);
    const total = Number(totalResult?.count || 0);
    const [vpnResult] = await db.select({ count: count() }).from(visitorProfiles).where(eq(visitorProfiles.vpnSuspected, true));
    const vpnSuspected = Number(vpnResult?.count || 0);
    const percentage = total > 0 ? Math.round((vpnSuspected / total) * 100) : 0;
    return { total, vpnSuspected, percentage };
  }

  async cleanupOldTrackingData(retentionDays: number = 90): Promise<{ pageViews: number; fbEvents: number; touchpoints: number; sessions: number }> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

    const pvResult = await db.delete(pageViews).where(
      sql`${pageViews.createdAt} < ${cutoffDate}`
    ).returning({ id: pageViews.id });

    const fbResult = await db.delete(fbEventLog).where(
      sql`${fbEventLog.createdAt} < ${cutoffDate}`
    ).returning({ id: fbEventLog.id });

    const tpResult = await db.delete(touchpoints).where(
      sql`${touchpoints.createdAt} < ${cutoffDate}`
    ).returning({ id: touchpoints.id });

    const sessResult = await db.delete(sessions).where(
      sql`${sessions.firstSeen} < ${cutoffDate}`
    ).returning({ id: sessions.id });

    return {
      pageViews: pvResult.length,
      fbEvents: fbResult.length,
      touchpoints: tpResult.length,
      sessions: sessResult.length,
    };
  }

  async createAbandonedCart(data: InsertAbandonedCart): Promise<AbandonedCart> {
    const [cart] = await db.insert(abandonedCarts).values(data).returning();
    return cart;
  }

  async getAbandonedCartByToken(token: string): Promise<AbandonedCart | undefined> {
    const [cart] = await db.select().from(abandonedCarts)
      .where(eq(abandonedCarts.recoveryToken, token));
    return cart;
  }

  async getAbandonedCartsByEmail(email: string): Promise<AbandonedCart[]> {
    return db.select().from(abandonedCarts)
      .where(eq(abandonedCarts.email, email))
      .orderBy(desc(abandonedCarts.createdAt));
  }

  async getCartsNeedingEmail(minutesOld: number): Promise<AbandonedCart[]> {
    const cutoff = new Date(Date.now() - minutesOld * 60 * 1000);
    return db.select().from(abandonedCarts)
      .where(and(
        eq(abandonedCarts.emailSent, false),
        eq(abandonedCarts.recovered, false),
        lte(abandonedCarts.createdAt, cutoff),
        gte(abandonedCarts.expiresAt, new Date()),
      ))
      .orderBy(abandonedCarts.createdAt);
  }

  async getCartsNeedingSms(minutesOld: number): Promise<AbandonedCart[]> {
    const cutoff = new Date(Date.now() - minutesOld * 60 * 1000);
    return db.select().from(abandonedCarts)
      .where(and(
        eq(abandonedCarts.emailSent, true),
        eq(abandonedCarts.smsSent, false),
        eq(abandonedCarts.recovered, false),
        lte(abandonedCarts.createdAt, cutoff),
        gte(abandonedCarts.expiresAt, new Date()),
      ))
      .orderBy(abandonedCarts.createdAt);
  }

  async markCartEmailSent(id: string): Promise<void> {
    await db.update(abandonedCarts)
      .set({ emailSent: true, emailSentAt: new Date() })
      .where(eq(abandonedCarts.id, id));
  }

  async markCartSmsSent(id: string): Promise<void> {
    await db.update(abandonedCarts)
      .set({ smsSent: true, smsSentAt: new Date() })
      .where(eq(abandonedCarts.id, id));
  }

  async markCartRecovered(id: string, orderId: string): Promise<void> {
    await db.update(abandonedCarts)
      .set({ recovered: true, recoveredAt: new Date(), convertedOrderId: orderId })
      .where(eq(abandonedCarts.id, id));
  }

  async getAbandonedCartStats(): Promise<{ total: number; emailSent: number; smsSent: number; recovered: number; recoveryRate: number }> {
    const [totalResult] = await db.select({ count: count() }).from(abandonedCarts);
    const [emailResult] = await db.select({ count: count() }).from(abandonedCarts).where(eq(abandonedCarts.emailSent, true));
    const [smsResult] = await db.select({ count: count() }).from(abandonedCarts).where(eq(abandonedCarts.smsSent, true));
    const [recoveredResult] = await db.select({ count: count() }).from(abandonedCarts).where(eq(abandonedCarts.recovered, true));
    const total = totalResult?.count || 0;
    const recovered = recoveredResult?.count || 0;
    return {
      total,
      emailSent: emailResult?.count || 0,
      smsSent: smsResult?.count || 0,
      recovered,
      recoveryRate: total > 0 ? Math.round((recovered / total) * 100) : 0,
    };
  }

  async createAdCampaign(data: InsertAdCampaign): Promise<AdCampaign> {
    const [campaign] = await db.insert(adCampaigns).values(data).returning();
    return campaign;
  }

  async getAdCampaigns(): Promise<AdCampaign[]> {
    return db.select().from(adCampaigns).orderBy(desc(adCampaigns.createdAt));
  }

  async getAdCampaign(id: string): Promise<AdCampaign | undefined> {
    const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, id));
    return campaign;
  }

  async updateAdCampaign(id: string, data: Partial<InsertAdCampaign>): Promise<AdCampaign | undefined> {
    const [updated] = await db.update(adCampaigns)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(adCampaigns.id, id))
      .returning();
    return updated;
  }

  async deleteAdCampaign(id: string): Promise<boolean> {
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

  async createAdCreative(data: InsertAdCreative): Promise<AdCreative> {
    const [creative] = await db.insert(adCreatives).values(data).returning();
    return creative;
  }

  async getAdCreatives(): Promise<AdCreative[]> {
    return db.select().from(adCreatives).orderBy(desc(adCreatives.createdAt));
  }

  async getAdCreative(id: string): Promise<AdCreative | undefined> {
    const [creative] = await db.select().from(adCreatives).where(eq(adCreatives.id, id));
    return creative;
  }

  async updateAdCreative(id: string, data: Partial<InsertAdCreative>): Promise<AdCreative | undefined> {
    const [updated] = await db.update(adCreatives)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(adCreatives.id, id))
      .returning();
    return updated;
  }

  async deleteAdCreative(id: string): Promise<boolean> {
    await db.delete(adPerformanceSnapshots).where(
      inArray(adPerformanceSnapshots.variantId,
        db.select({ id: adCreativeVariants.id }).from(adCreativeVariants).where(eq(adCreativeVariants.creativeId, id))
      )
    );
    await db.delete(adCreativeVariants).where(eq(adCreativeVariants.creativeId, id));
    await db.delete(adCreatives).where(eq(adCreatives.id, id));
    return true;
  }

  async getAdCreativesByCampaign(campaignId: string): Promise<AdCreative[]> {
    return db.select().from(adCreatives)
      .where(eq(adCreatives.campaignId, campaignId))
      .orderBy(desc(adCreatives.createdAt));
  }

  async createAdVariant(data: InsertAdCreativeVariant): Promise<AdCreativeVariant> {
    const [variant] = await db.insert(adCreativeVariants).values(data).returning();
    return variant;
  }

  async getAdVariants(): Promise<AdCreativeVariant[]> {
    return db.select().from(adCreativeVariants).orderBy(desc(adCreativeVariants.createdAt));
  }

  async getAdVariant(id: string): Promise<AdCreativeVariant | undefined> {
    const [variant] = await db.select().from(adCreativeVariants).where(eq(adCreativeVariants.id, id));
    return variant;
  }

  async updateAdVariant(id: string, data: Partial<InsertAdCreativeVariant>): Promise<AdCreativeVariant | undefined> {
    const [updated] = await db.update(adCreativeVariants)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(adCreativeVariants.id, id))
      .returning();
    return updated;
  }

  async deleteAdVariant(id: string): Promise<boolean> {
    await db.delete(adPerformanceSnapshots).where(eq(adPerformanceSnapshots.variantId, id));
    await db.delete(adCreativeVariants).where(eq(adCreativeVariants.id, id));
    return true;
  }

  async getAdVariantsByCreative(creativeId: string): Promise<AdCreativeVariant[]> {
    return db.select().from(adCreativeVariants)
      .where(eq(adCreativeVariants.creativeId, creativeId))
      .orderBy(adCreativeVariants.variantLabel);
  }

  async getAdVariantsByCampaign(campaignId: string): Promise<AdCreativeVariant[]> {
    return db.select().from(adCreativeVariants)
      .where(eq(adCreativeVariants.campaignId, campaignId))
      .orderBy(adCreativeVariants.variantLabel);
  }

  async getAdVariantByUtmContent(utmContent: string): Promise<AdCreativeVariant | undefined> {
    const [variant] = await db.select().from(adCreativeVariants)
      .where(eq(adCreativeVariants.utmContent, utmContent));
    return variant;
  }

  async createPerformanceSnapshot(data: InsertAdPerformanceSnapshot): Promise<AdPerformanceSnapshot> {
    const [snapshot] = await db.insert(adPerformanceSnapshots).values(data).returning();
    return snapshot;
  }

  async getPerformanceSnapshots(variantId: string): Promise<AdPerformanceSnapshot[]> {
    return db.select().from(adPerformanceSnapshots)
      .where(eq(adPerformanceSnapshots.variantId, variantId))
      .orderBy(desc(adPerformanceSnapshots.date));
  }

  async getVariantPerformanceHistory(variantId: string, days: number = 30): Promise<AdPerformanceSnapshot[]> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    return db.select().from(adPerformanceSnapshots)
      .where(and(
        eq(adPerformanceSnapshots.variantId, variantId),
        gte(adPerformanceSnapshots.date, startDate)
      ))
      .orderBy(adPerformanceSnapshots.date);
  }

  async getPerformanceSnapshotsByPlatform(platform: string, days: number = 30): Promise<AdPerformanceSnapshot[]> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    return db.select().from(adPerformanceSnapshots)
      .where(and(
        eq(adPerformanceSnapshots.platform, platform),
        gte(adPerformanceSnapshots.date, startDate)
      ))
      .orderBy(desc(adPerformanceSnapshots.date));
  }

  async createAdmarketSyncLog(data: InsertAdmarketSyncLog): Promise<AdmarketSyncLog> {
    const [log] = await db.insert(admarketSyncLog).values(data).returning();
    return log;
  }

  async getLatestAdmarketSync(): Promise<AdmarketSyncLog | undefined> {
    const [log] = await db.select().from(admarketSyncLog)
      .orderBy(desc(admarketSyncLog.createdAt))
      .limit(1);
    return log;
  }

  async getAdmarketSyncHistory(limit: number = 10): Promise<AdmarketSyncLog[]> {
    return db.select().from(admarketSyncLog)
      .orderBy(desc(admarketSyncLog.createdAt))
      .limit(limit);
  }

  async createImpressionEvent(data: InsertImpressionEvent): Promise<ImpressionEvent> {
    const [event] = await db.insert(impressionEvents).values(data).returning();
    return event;
  }

  async getImpressionEventsByVariant(variantId: string, days: number = 30): Promise<ImpressionEvent[]> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    return db.select().from(impressionEvents)
      .where(and(
        eq(impressionEvents.variantId, variantId),
        gte(impressionEvents.createdAt, startDate)
      ))
      .orderBy(desc(impressionEvents.createdAt));
  }

  async getImpressionEventsByCampaign(campaignId: string, days: number = 30): Promise<ImpressionEvent[]> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    return db.select().from(impressionEvents)
      .where(and(
        eq(impressionEvents.campaignId, campaignId),
        gte(impressionEvents.createdAt, startDate)
      ))
      .orderBy(desc(impressionEvents.createdAt));
  }

  async getAdCampaignByShareToken(token: string): Promise<AdCampaign | undefined> {
    const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.shareToken, token));
    return campaign;
  }

  async updateAdCampaignShareToken(id: string, token: string): Promise<AdCampaign | undefined> {
    const [updated] = await db.update(adCampaigns)
      .set({ shareToken: token, updatedAt: new Date() })
      .where(eq(adCampaigns.id, id))
      .returning();
    return updated;
  }

  async getSessionsByUtmCampaign(campaignName: string, days: number = 30): Promise<Session[]> {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const slug = campaignName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
    return db.select().from(sessions)
      .where(and(
        sql`lower(${sessions.utmCampaign}) like ${"%" + slug + "%"}`,
        gte(sessions.firstSeen, since),
      ));
  }

  async getOrdersByUtmContents(utmContents: string[], days: number = 30): Promise<Order[]> {
    if (utmContents.length === 0) return [];
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    return db.select().from(orders)
      .where(and(
        inArray(orders.utmContent, utmContents),
        gte(orders.createdAt, since),
      ));
  }

  async getTopPerformingVariants(limit: number = 10, metric: string = 'conversions'): Promise<AdCreativeVariant[]> {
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

  async getAdKnowledgeBase(): Promise<{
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

  async createAiConversation(msg: InsertAiConversation): Promise<AiConversation> {
    const [row] = await db.insert(aiConversations).values(msg).returning();
    return row;
  }

  async getAiConversationsBySession(sessionId: string, limit = 50): Promise<AiConversation[]> {
    return db.select().from(aiConversations)
      .where(eq(aiConversations.sessionId, sessionId))
      .orderBy(desc(aiConversations.createdAt))
      .limit(limit);
  }

  async createAiReminder(reminder: InsertAiReminder): Promise<AiReminder> {
    const [row] = await db.insert(aiReminders).values(reminder).returning();
    return row;
  }

  async getAiReminders(status?: string): Promise<AiReminder[]> {
    if (status) {
      return db.select().from(aiReminders)
        .where(eq(aiReminders.status, status))
        .orderBy(desc(aiReminders.dueAt));
    }
    return db.select().from(aiReminders).orderBy(desc(aiReminders.dueAt));
  }

  async updateAiReminderStatus(id: number, status: string): Promise<AiReminder | undefined> {
    const updates: Record<string, unknown> = { status };
    if (status === "completed") updates.completedAt = new Date();
    const [row] = await db.update(aiReminders).set(updates).where(eq(aiReminders.id, id)).returning();
    return row;
  }

  async createAiContextSnapshot(snapshotType: string, data: Record<string, unknown>): Promise<void> {
    await db.insert(aiContextSnapshots).values({ snapshotType, data });
  }

  async getLatestAiContextSnapshot(snapshotType: string) {
    const [row] = await db.select().from(aiContextSnapshots)
      .where(eq(aiContextSnapshots.snapshotType, snapshotType))
      .orderBy(desc(aiContextSnapshots.createdAt))
      .limit(1);
    return row;
  }

  async createAuditLog(log: InsertAuditLog): Promise<AuditLog> {
    const [row] = await db.insert(auditLogs).values(log).returning();
    return row;
  }

  async getAuditLogs(options?: { action?: string; entityType?: string; adminUser?: string; startDate?: Date; endDate?: Date; limit?: number; offset?: number }): Promise<AuditLog[]> {
    const conditions = [];
    if (options?.action) conditions.push(eq(auditLogs.action, options.action));
    if (options?.entityType) conditions.push(eq(auditLogs.entityType, options.entityType));
    if (options?.adminUser) conditions.push(eq(auditLogs.adminUser, options.adminUser));
    if (options?.startDate) conditions.push(gte(auditLogs.createdAt, options.startDate));
    if (options?.endDate) conditions.push(lte(auditLogs.createdAt, options.endDate));

    const query = db.select().from(auditLogs);
    const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
    return withWhere
      .orderBy(desc(auditLogs.createdAt))
      .limit(options?.limit || 100)
      .offset(options?.offset || 0);
  }

  async getAuditLogCount(options?: { action?: string; entityType?: string; adminUser?: string; startDate?: Date; endDate?: Date }): Promise<number> {
    const conditions = [];
    if (options?.action) conditions.push(eq(auditLogs.action, options.action));
    if (options?.entityType) conditions.push(eq(auditLogs.entityType, options.entityType));
    if (options?.adminUser) conditions.push(eq(auditLogs.adminUser, options.adminUser));
    if (options?.startDate) conditions.push(gte(auditLogs.createdAt, options.startDate));
    if (options?.endDate) conditions.push(lte(auditLogs.createdAt, options.endDate));

    const query = db.select({ count: count() }).from(auditLogs);
    const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
    const [result] = await withWhere;
    return Number(result?.count || 0);
  }

  async getSiteSettings(): Promise<Record<string, string | null>> {
    const rows = await db.select().from(siteSettings);
    const result: Record<string, string | null> = {};
    for (const row of rows) {
      result[row.key] = row.value;
    }
    return result;
  }

  async getSiteSetting(key: string): Promise<string | null> {
    const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, key));
    return row?.value ?? null;
  }

  async upsertSiteSetting(key: string, value: string | null): Promise<SiteSetting> {
    const [row] = await db.insert(siteSettings)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: { value, updatedAt: new Date() },
      })
      .returning();
    return row;
  }

  async upsertSiteSettings(settings: Record<string, string | null>): Promise<void> {
    for (const [key, value] of Object.entries(settings)) {
      await this.upsertSiteSetting(key, value);
    }
  }

  async getAdminNotifications(limit: number = 50): Promise<AdminNotification[]> {
    return db.select().from(adminNotifications).orderBy(desc(adminNotifications.createdAt)).limit(limit);
  }

  async getAdminNotificationUnreadCount(): Promise<number> {
    const [result] = await db.select({ count: count() }).from(adminNotifications).where(eq(adminNotifications.isRead, false));
    return result?.count || 0;
  }

  async markAdminNotificationRead(id: string): Promise<AdminNotification | undefined> {
    const [updated] = await db.update(adminNotifications).set({ isRead: true }).where(eq(adminNotifications.id, id)).returning();
    return updated;
  }

  async markAllAdminNotificationsRead(): Promise<void> {
    await db.update(adminNotifications).set({ isRead: true }).where(eq(adminNotifications.isRead, false));
  }

  async createAdminNotification(data: InsertAdminNotification): Promise<AdminNotification> {
    const [notif] = await db.insert(adminNotifications).values(data).returning();
    return notif;
  }

  async createCreativeProject(data: InsertCreativeProject): Promise<CreativeProject> {
    const [project] = await db.insert(creativeProjects).values(data).returning();
    return project;
  }

  async getCreativeProjects(): Promise<CreativeProject[]> {
    return db.select().from(creativeProjects).orderBy(desc(creativeProjects.createdAt));
  }

  async getCreativeProject(id: string): Promise<CreativeProject | undefined> {
    const [project] = await db.select().from(creativeProjects).where(eq(creativeProjects.id, id));
    return project;
  }

  async updateCreativeProject(id: string, data: Partial<InsertCreativeProject>): Promise<CreativeProject | undefined> {
    const [updated] = await db.update(creativeProjects).set({ ...data, updatedAt: new Date() }).where(eq(creativeProjects.id, id)).returning();
    return updated;
  }

  async deleteCreativeProject(id: string): Promise<boolean> {
    const result = await db.delete(creativeProjects).where(eq(creativeProjects.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  async createCreativeAsset(data: InsertCreativeAsset): Promise<CreativeAsset> {
    const [asset] = await db.insert(creativeAssets).values(data).returning();
    return asset;
  }

  async getCreativeAssets(projectId?: string): Promise<CreativeAsset[]> {
    if (projectId) {
      return db.select().from(creativeAssets).where(eq(creativeAssets.projectId, projectId)).orderBy(desc(creativeAssets.createdAt));
    }
    return db.select().from(creativeAssets).orderBy(desc(creativeAssets.createdAt));
  }

  async getCreativeAssetsByProject(projectId: string): Promise<CreativeAsset[]> {
    return db.select().from(creativeAssets).where(eq(creativeAssets.projectId, projectId)).orderBy(desc(creativeAssets.createdAt));
  }

  async getCreativeAsset(id: string): Promise<CreativeAsset | undefined> {
    const [asset] = await db.select().from(creativeAssets).where(eq(creativeAssets.id, id));
    return asset;
  }

  async deleteCreativeAsset(id: string): Promise<boolean> {
    const result = await db.delete(creativeAssets).where(eq(creativeAssets.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  async createProductReferenceImage(data: InsertProductReferenceImage): Promise<ProductReferenceImage> {
    const [img] = await db.insert(productReferenceImages).values(data).returning();
    return img;
  }

  async getProductReferenceImages(): Promise<ProductReferenceImage[]> {
    return db.select().from(productReferenceImages).orderBy(desc(productReferenceImages.createdAt));
  }

  async getProductReferenceImage(id: string): Promise<ProductReferenceImage | undefined> {
    const [img] = await db.select().from(productReferenceImages).where(eq(productReferenceImages.id, id));
    return img;
  }

  async deleteProductReferenceImage(id: string): Promise<boolean> {
    const result = await db.delete(productReferenceImages).where(eq(productReferenceImages.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  async createVideoRenderJob(data: InsertVideoRenderJob): Promise<VideoRenderJob> {
    const [job] = await db.insert(videoRenderJobs).values(data).returning();
    return job;
  }

  async getVideoRenderJob(id: string): Promise<VideoRenderJob | undefined> {
    const [job] = await db.select().from(videoRenderJobs).where(eq(videoRenderJobs.id, id));
    return job;
  }

  async updateVideoRenderJob(id: string, data: Partial<InsertVideoRenderJob>): Promise<VideoRenderJob | undefined> {
    const [updated] = await db.update(videoRenderJobs).set({ ...data, updatedAt: new Date() }).where(eq(videoRenderJobs.id, id)).returning();
    return updated;
  }

  async getVideoRenderJobs(limit: number = 50): Promise<VideoRenderJob[]> {
    return db.select().from(videoRenderJobs).orderBy(desc(videoRenderJobs.createdAt)).limit(limit);
  }
}

export const storage = new DatabaseStorage();
