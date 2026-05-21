import type {
  User, InsertUser,
  Category, InsertCategory,
  Article, InsertArticle, ArticleSummary,
  KeywordSuggestion, InsertKeywordSuggestion,
  Session, InsertSession,
  PageView, InsertPageView,
  Conversion, InsertConversion,
  PageSeo, InsertPageSeo,
  Order, InsertOrder,
  OrderItem, InsertOrderItem,
  KeywordRanking, InsertKeywordRanking,
  FunnelEvent, InsertFunnelEvent,
  AiRecommendation, InsertAiRecommendation,
  ArticleSeoAnalysis, InsertArticleSeoAnalysis,
  MediaAsset, InsertMediaAsset,
  MediaUsage, InsertMediaUsage,
  MediaRendition, InsertMediaRendition,
  StructuredData, InsertStructuredData,
  ContentSchedule, InsertContentSchedule,
  ScheduleRun, InsertScheduleRun,
  ArticleVersion, InsertArticleVersion,
  Redirect, InsertRedirect,
  AiAuditLog, InsertAiAuditLog,
  NewsletterSubscriber, InsertNewsletterSubscriber,
  ArticleTemplate, InsertArticleTemplate,
  Site, InsertSite,
  ApiKey, InsertApiKey,
  Webhook, InsertWebhook,
  WebhookDelivery,
  ProductReview, InsertProductReview,
  VideoReview, InsertVideoReview,
  ContentProposal, InsertContentProposal,
  TopicCluster, InsertTopicCluster,
  PipelineSettings,
  Customer, InsertCustomer, UpdateCustomer,
  CustomerAddress, InsertCustomerAddress,
  Touchpoint, InsertTouchpoint,
  FbEventLog, InsertFbEventLog,
  PendingConversion, InsertPendingConversion,
  FraudProfile, InsertFraudProfile,
  WooSyncLog, InsertWooSyncLog,
  VisitorProfile,
  AbandonedCart, InsertAbandonedCart,
  AdCampaign, InsertAdCampaign,
  AdCreative, InsertAdCreative,
  AdCreativeVariant, InsertAdCreativeVariant,
  AdPerformanceSnapshot, InsertAdPerformanceSnapshot,
  AdmarketSyncLog, InsertAdmarketSyncLog,
  AiConversation, InsertAiConversation,
  AiReminder, InsertAiReminder,
  AuditLog, InsertAuditLog,
  SiteSetting,
  AiArticleChange, InsertAiArticleChange,
  ImpressionEvent, InsertImpressionEvent,
  AdSet, InsertAdSet,
  CampaignLandingPage, InsertCampaignLandingPage,
  ClickEvent, InsertClickEvent,
  AdminNotification, InsertAdminNotification,
  CreativeProject, InsertCreativeProject,
  CreativeAsset, InsertCreativeAsset,
  ProductReferenceImage, InsertProductReferenceImage,
  VideoRenderJob, InsertVideoRenderJob,
  CampaignPack, InsertCampaignPack,
  CreativeFeedback, InsertCreativeFeedback,
  CommunicationLog, InsertCommunicationLog,
  EmailTemplate, InsertEmailTemplate,
  OrderStatusValue,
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
  getArticlesSummary(options?: { status?: string; categoryId?: string; limit?: number; includeDeleted?: boolean }): Promise<ArticleSummary[]>;
  getDeletedArticles(): Promise<Article[]>;
  getDeletedArticlesSummary(): Promise<ArticleSummary[]>;
  getArticleBySlug(slug: string, publishedOnly?: boolean): Promise<Article | undefined>;
  getArticleById(id: string): Promise<Article | undefined>;
  getArticlesByCategory(categorySlug: string): Promise<Article[]>;
  getArticlesByCategorySummary(categorySlug: string): Promise<ArticleSummary[]>;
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
  
  getPageSeo(path: string): Promise<PageSeo | undefined>;
  getAllPageSeo(): Promise<PageSeo[]>;
  upsertPageSeo(seo: InsertPageSeo): Promise<PageSeo>;
  
  createOrder(order: InsertOrder, executor?: import("../services/gift-card-balance-service").DbOrTx): Promise<Order>;
  createOrderItems(items: InsertOrderItem[], executor?: import("../services/gift-card-balance-service").DbOrTx): Promise<OrderItem[]>;
  replaceOrderItemsForOrder(orderId: string, items: InsertOrderItem[]): Promise<OrderItem[]>;
  getOrderItemsByOrderId(orderId: string): Promise<OrderItem[]>;
  getWooOrderIdsMissingItems(limit?: number): Promise<Array<{ id: string; wooOrderId: string }>>;
  getTopProductsBySales(startDate: Date, excludedStatuses: string[]): Promise<Array<{ productId: string | null; productName: string; productSlug: string | null; units: number; revenue: number }>>;
  getProductSalesTrend(startDate: Date, excludedStatuses: string[]): Promise<Array<{ productId: string | null; productSlug: string | null; day: string; units: number; revenue: number }>>;
  getOrders(options?: { limit?: number; startDate?: Date }): Promise<Order[]>;
  listOrdersForAdmin(options?: import("./orders").ListOrdersForAdminOptions): Promise<import("./orders").AdminOrdersResult>;
  getOrderByWooOrderId(wooOrderId: string): Promise<Order | undefined>;
  getOrderById(id: string): Promise<Order | undefined>;
  updateOrderStatus(id: string, status: OrderStatusValue): Promise<Order | undefined>;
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
    previous: {
      totalOrders: number;
      completedOrders: number;
      cancelledOrders: number;
      averageOrderValue: number;
    } | null;
    aovDeltaPct: number | null;
    cancelledDeltaPct: number | null;
  }>;

  createFunnelEvent(event: InsertFunnelEvent): Promise<FunnelEvent>;
  getFunnelStats(days?: number): Promise<{
    landing: number;
    productView: number;
    checkoutStart: number;
    checkoutComplete: number;
    dropOffRates: { step: string; rate: number }[];
  }>;

  createKeywordRanking(ranking: InsertKeywordRanking): Promise<KeywordRanking>;
  getKeywordRankings(): Promise<KeywordRanking[]>;
  getKeywordRankingHistory(keyword: string, days?: number): Promise<KeywordRanking[]>;

  createAiRecommendation(rec: InsertAiRecommendation): Promise<AiRecommendation>;
  getAiRecommendations(section?: string): Promise<AiRecommendation[]>;
  updateAiRecommendationStatus(id: string, status: string): Promise<AiRecommendation | undefined>;
  dismissAiRecommendation(id: string): Promise<void>;

  createArticleSeoAnalysis(analysis: InsertArticleSeoAnalysis): Promise<ArticleSeoAnalysis>;
  getArticleSeoAnalysis(articleId: string): Promise<ArticleSeoAnalysis | undefined>;
  getAllArticleSeoAnalyses(): Promise<ArticleSeoAnalysis[]>;

  getMediaAssets(options?: { type?: string; search?: string; limit?: number }): Promise<MediaAsset[]>;
  getMediaAssetById(id: string): Promise<MediaAsset | undefined>;
  createMediaAsset(asset: InsertMediaAsset): Promise<MediaAsset>;
  updateMediaAsset(id: string, data: Partial<InsertMediaAsset>): Promise<MediaAsset | undefined>;
  deleteMediaAsset(id: string): Promise<boolean>;

  getMediaUsage(mediaAssetId: string): Promise<MediaUsage[]>;
  trackMediaUsage(usage: InsertMediaUsage): Promise<MediaUsage>;
  removeMediaUsage(mediaAssetId: string, entityId: string, entityType: string): Promise<boolean>;
  getMediaUsedIn(entityId: string, entityType: string): Promise<MediaAsset[]>;

  getMediaRenditions(mediaAssetId: string): Promise<MediaRendition[]>;
  createMediaRendition(rendition: InsertMediaRendition): Promise<MediaRendition>;
  deleteMediaRenditions(mediaAssetId: string): Promise<boolean>;

  getStructuredData(options?: { pageType?: string; pagePath?: string }): Promise<StructuredData[]>;
  getStructuredDataById(id: string): Promise<StructuredData | undefined>;
  createStructuredData(data: InsertStructuredData): Promise<StructuredData>;
  updateStructuredData(id: string, data: Partial<InsertStructuredData>): Promise<StructuredData | undefined>;
  deleteStructuredData(id: string): Promise<boolean>;

  getContentSchedules(): Promise<ContentSchedule[]>;
  getContentScheduleById(id: string): Promise<ContentSchedule | undefined>;
  getDueSchedules(): Promise<ContentSchedule[]>;
  createContentSchedule(schedule: InsertContentSchedule): Promise<ContentSchedule>;
  updateContentSchedule(id: string, schedule: Partial<InsertContentSchedule>): Promise<ContentSchedule | undefined>;
  deleteContentSchedule(id: string): Promise<boolean>;
  updateScheduleNextRun(id: string, nextRunAt: Date, lastRunAt?: Date): Promise<void>;

  createScheduleRun(run: InsertScheduleRun): Promise<ScheduleRun>;
  updateScheduleRun(id: string, data: Partial<InsertScheduleRun>): Promise<ScheduleRun | undefined>;
  getScheduleRuns(scheduleId?: string, limit?: number): Promise<ScheduleRun[]>;

  getArticleVersions(articleId: string): Promise<ArticleVersion[]>;
  createArticleVersion(version: InsertArticleVersion): Promise<ArticleVersion>;
  getLatestVersionNumber(articleId: string): Promise<number>;
  getArticleVersionById(id: string): Promise<ArticleVersion | undefined>;

  getAiArticleChanges(articleId: string, limit?: number): Promise<AiArticleChange[]>;
  createAiArticleChange(change: InsertAiArticleChange): Promise<AiArticleChange>;

  getRedirects(options?: { isActive?: boolean; limit?: number }): Promise<Redirect[]>;
  getRedirectByFromPath(fromPath: string): Promise<Redirect | undefined>;
  createRedirect(redirect: InsertRedirect): Promise<Redirect>;
  updateRedirect(id: string, data: Partial<InsertRedirect>): Promise<Redirect | undefined>;
  deleteRedirect(id: string): Promise<boolean>;
  incrementRedirectHitCount(id: string): Promise<void>;
  createAutoRedirect(fromPath: string, toPath: string, articleId?: string, categoryId?: string): Promise<Redirect>;

  createAiAuditLog(log: InsertAiAuditLog): Promise<AiAuditLog>;
  getAiAuditLogs(options?: { articleId?: string; limit?: number }): Promise<AiAuditLog[]>;
  markAuditLogApplied(id: string): Promise<void>;

  getNewsletterSubscribers(options?: { status?: string; limit?: number; offset?: number }): Promise<NewsletterSubscriber[]>;
  getNewsletterSubscriberByEmail(email: string): Promise<NewsletterSubscriber | undefined>;
  createNewsletterSubscriber(subscriber: InsertNewsletterSubscriber): Promise<NewsletterSubscriber>;
  updateNewsletterSubscriber(id: string, subscriber: Partial<InsertNewsletterSubscriber>): Promise<NewsletterSubscriber | undefined>;
  deleteNewsletterSubscriber(id: string): Promise<boolean>;
  getNewsletterStats(): Promise<{ total: number; active: number; unsubscribed: number }>;

  getArticleTemplates(): Promise<ArticleTemplate[]>;
  getArticleTemplateById(id: string): Promise<ArticleTemplate | undefined>;
  createArticleTemplate(template: InsertArticleTemplate): Promise<ArticleTemplate>;
  updateArticleTemplate(id: string, template: Partial<InsertArticleTemplate>): Promise<ArticleTemplate | undefined>;
  deleteArticleTemplate(id: string): Promise<boolean>;
  incrementTemplateUsage(id: string): Promise<void>;

  getSites(): Promise<Site[]>;
  getSiteById(id: string): Promise<Site | undefined>;
  getSiteByName(name: string): Promise<Site | undefined>;
  createSite(site: InsertSite): Promise<Site>;
  updateSite(id: string, site: Partial<InsertSite>): Promise<Site | undefined>;
  deleteSite(id: string): Promise<boolean>;

  getApiKeys(): Promise<ApiKey[]>;
  getApiKeyById(id: string): Promise<ApiKey | undefined>;
  getApiKeyByHash(keyHash: string): Promise<ApiKey | undefined>;
  createApiKey(key: InsertApiKey): Promise<ApiKey>;
  updateApiKey(id: string, key: Partial<InsertApiKey>): Promise<ApiKey | undefined>;
  updateApiKeyLastUsed(id: string): Promise<void>;
  deleteApiKey(id: string): Promise<boolean>;

  getWebhooks(): Promise<Webhook[]>;
  getWebhookById(id: string): Promise<Webhook | undefined>;
  getActiveWebhooksForEvent(event: string): Promise<Webhook[]>;
  createWebhook(webhook: InsertWebhook): Promise<Webhook>;
  updateWebhook(id: string, webhook: Partial<InsertWebhook>): Promise<Webhook | undefined>;
  updateWebhookStatus(id: string, success: boolean): Promise<void>;
  deleteWebhook(id: string): Promise<boolean>;
  createWebhookDelivery(delivery: Omit<WebhookDelivery, 'id' | 'createdAt'>): Promise<WebhookDelivery>;
  getWebhookDeliveries(webhookId: string, limit?: number): Promise<WebhookDelivery[]>;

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

  getVideoReviews(options?: { status?: string; limit?: number }): Promise<VideoReview[]>;
  getVideoReviewById(id: string): Promise<VideoReview | undefined>;
  createVideoReview(review: InsertVideoReview): Promise<VideoReview>;
  updateVideoReview(id: string, review: Partial<InsertVideoReview>): Promise<VideoReview | undefined>;
  updateVideoReviewDisplay(id: string, patch: { featured?: boolean; sortOrder?: number; hiddenFromStorefront?: boolean }): Promise<VideoReview | undefined>;
  approveVideoReview(id: string, giftCardCode: string): Promise<VideoReview | undefined>;
  rejectVideoReview(id: string, reason: string): Promise<VideoReview | undefined>;
  deleteVideoReview(id: string): Promise<boolean>;
  markProductReviewRewardSent(id: string): Promise<ProductReview | undefined>;
  markVideoReviewGiftSent(id: string): Promise<VideoReview | undefined>;

  getContentProposals(options?: { status?: string; limit?: number }): Promise<ContentProposal[]>;
  getContentProposalById(id: string): Promise<ContentProposal | undefined>;
  createContentProposal(proposal: InsertContentProposal): Promise<ContentProposal>;
  updateContentProposal(id: string, data: Partial<InsertContentProposal>): Promise<ContentProposal | undefined>;
  deleteContentProposal(id: string): Promise<boolean>;
  getContentProposalsByDateRange(start: Date, end: Date): Promise<ContentProposal[]>;

  getTopicClusters(): Promise<Array<TopicCluster & { spokeCount: number; pillarTitle: string | null; pillarSlug: string | null; totalViews: number; statusMix: Record<string, number> }>>;
  getTopicCluster(id: string): Promise<(TopicCluster & {
    pillar: { id: string; title: string; slug: string; status: string; views: number } | null;
    spokes: Array<{ id: string; title: string; slug: string; status: string; views: number; clusterRole: string | null }>;
  }) | undefined>;
  createTopicCluster(data: InsertTopicCluster): Promise<TopicCluster>;
  updateTopicCluster(id: string, data: Partial<InsertTopicCluster>): Promise<TopicCluster | undefined>;
  deleteTopicCluster(id: string): Promise<boolean>;
  assignArticleToCluster(articleId: string, payload: { clusterRole: "pillar" | "spoke" | "standalone"; pillarArticleId: string | null }): Promise<{ id: string; clusterRole: string | null; pillarArticleId: string | null } | undefined>;

  getPipelineSettings(): Promise<PipelineSettings | undefined>;
  upsertPipelineSettings(settings: Partial<PipelineSettings>): Promise<PipelineSettings>;

  getCustomers(options?: import("./orders").GetCustomersOptions): Promise<Customer[]>;
  getCustomerById(id: string): Promise<Customer | undefined>;
  getCustomerByPhone(phone: string): Promise<Customer | undefined>;
  upsertCustomerByPhone(data: InsertCustomer): Promise<Customer>;
  updateCustomer(id: string, data: UpdateCustomer): Promise<Customer | undefined>;
  getCustomerStats(): Promise<{ total: number; champions: number; loyal: number; atRisk: number; blocked: number }>;

  getCustomerAddresses(customerId: string): Promise<CustomerAddress[]>;
  upsertCustomerAddress(data: InsertCustomerAddress): Promise<CustomerAddress>;
  getAddressesByHash(addressHash: string): Promise<CustomerAddress[]>;

  createTouchpoint(data: InsertTouchpoint): Promise<Touchpoint>;
  getTouchpointsByVisitor(visitorId: string, limit?: number): Promise<Touchpoint[]>;
  getRecentTouchpoints(limit?: number): Promise<Touchpoint[]>;

  createFbEventLog(data: InsertFbEventLog): Promise<FbEventLog>;
  getFbEventLogs(options?: { eventName?: string; success?: boolean; limit?: number; startDate?: Date }): Promise<FbEventLog[]>;
  getFbEmqStats(days?: number): Promise<{ eventName: string; count: number; avgParams: number; successRate: number }[]>;

  createPendingConversion(data: InsertPendingConversion): Promise<PendingConversion>;
  getPendingConversionByWooOrderId(wooOrderId: string): Promise<PendingConversion | undefined>;
  getPendingConversionByOrderId(orderId: string): Promise<PendingConversion | undefined>;
  updatePendingConversionStatus(id: string, status: string, extra?: Partial<PendingConversion>): Promise<PendingConversion | undefined>;
  getPendingConversions(status?: string): Promise<PendingConversion[]>;
  getPendingConversionStats(since?: Date): Promise<{ pending: number; fired: number; failed: number; cancelled: number; expired: number; fraud_blocked: number; total: number; }>;

  createFraudProfile(data: InsertFraudProfile): Promise<FraudProfile>;
  getFraudProfiles(options?: { isActive?: boolean; limit?: number }): Promise<FraudProfile[]>;
  getFraudProfilesByPhone(phone: string): Promise<FraudProfile[]>;
  getFraudProfilesByEmail(email: string): Promise<FraudProfile[]>;
  getFraudProfilesByIp(ip: string): Promise<FraudProfile[]>;
  getFraudProfilesByAddressHash(hash: string): Promise<FraudProfile[]>;
  deactivateFraudProfile(id: string): Promise<void>;

  createWooSyncLog(data: InsertWooSyncLog): Promise<WooSyncLog>;
  updateWooSyncLog(id: string, data: Partial<WooSyncLog>): Promise<WooSyncLog | undefined>;
  getWooSyncLogs(limit?: number, since?: Date): Promise<WooSyncLog[]>;
  getWooSyncTrend(since: Date, granularity?: "hour" | "day"): Promise<Array<{ bucket: string; total: number; successful: number; failed: number }>>;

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

  upsertVisitorProfile(visitorId: string, data: Record<string, unknown>): Promise<void>;
  getVisitorProfiles(limit: number, offset: number): Promise<VisitorProfile[]>;
  getVisitorProfileCount(): Promise<number>;
  getVisitorProfileByVisitorId(visitorId: string): Promise<VisitorProfile | undefined>;
  getAdBlockerStats(): Promise<{ total: number; blocked: number; percentage: number }>;
  getVpnStats(): Promise<{ total: number; vpnSuspected: number; percentage: number }>;

  createAbandonedCart(data: InsertAbandonedCart): Promise<AbandonedCart>;
  getAbandonedCartByToken(token: string): Promise<AbandonedCart | undefined>;
  getAbandonedCartsByEmail(email: string): Promise<AbandonedCart[]>;
  getCartsNeedingEmail(minutesOld: number): Promise<AbandonedCart[]>;
  getCartsNeedingSms(minutesOld: number): Promise<AbandonedCart[]>;
  markCartEmailSent(id: string): Promise<void>;
  markCartSmsSent(id: string): Promise<void>;
  markCartRecovered(id: string, orderId: string): Promise<void>;
  getAbandonedCartStats(): Promise<{ total: number; emailSent: number; smsSent: number; recovered: number; recoveryRate: number }>;

  cleanupOldTrackingData(retentionDays?: number): Promise<{ pageViews: number; fbEvents: number; touchpoints: number; sessions: number }>;

  createAdCampaign(data: InsertAdCampaign): Promise<AdCampaign>;
  getAdCampaigns(): Promise<AdCampaign[]>;
  getAdCampaign(id: string): Promise<AdCampaign | undefined>;
  updateAdCampaign(id: string, data: Partial<InsertAdCampaign>): Promise<AdCampaign | undefined>;
  deleteAdCampaign(id: string): Promise<boolean>;

  createAdCreative(data: InsertAdCreative): Promise<AdCreative>;
  getAdCreatives(): Promise<AdCreative[]>;
  getAdCreative(id: string): Promise<AdCreative | undefined>;
  updateAdCreative(id: string, data: Partial<InsertAdCreative>): Promise<AdCreative | undefined>;
  deleteAdCreative(id: string): Promise<boolean>;
  getAdCreativesByCampaign(campaignId: string): Promise<AdCreative[]>;

  createAdVariant(data: InsertAdCreativeVariant): Promise<AdCreativeVariant>;
  getAdVariants(): Promise<AdCreativeVariant[]>;
  getAdVariant(id: string): Promise<AdCreativeVariant | undefined>;
  updateAdVariant(id: string, data: Partial<InsertAdCreativeVariant>): Promise<AdCreativeVariant | undefined>;
  deleteAdVariant(id: string): Promise<boolean>;
  getAdVariantsByCreative(creativeId: string): Promise<AdCreativeVariant[]>;
  getAdVariantsByCampaign(campaignId: string): Promise<AdCreativeVariant[]>;
  getAdVariantByUtmContent(utmContent: string): Promise<AdCreativeVariant | undefined>;

  createPerformanceSnapshot(data: InsertAdPerformanceSnapshot): Promise<AdPerformanceSnapshot>;
  getPerformanceSnapshots(variantId: string): Promise<AdPerformanceSnapshot[]>;
  getVariantPerformanceHistory(variantId: string, days?: number): Promise<AdPerformanceSnapshot[]>;
  getPerformanceSnapshotsByPlatform(platform: string, days?: number): Promise<AdPerformanceSnapshot[]>;

  createAdmarketSyncLog(data: InsertAdmarketSyncLog): Promise<AdmarketSyncLog>;
  getLatestAdmarketSync(): Promise<AdmarketSyncLog | undefined>;
  getAdmarketSyncHistory(limit?: number): Promise<AdmarketSyncLog[]>;

  createImpressionEvent(data: InsertImpressionEvent): Promise<ImpressionEvent>;
  getImpressionEventsByVariant(variantId: string, days?: number): Promise<ImpressionEvent[]>;
  getImpressionEventsByCampaign(campaignId: string, days?: number): Promise<ImpressionEvent[]>;
  getImpressionByImpressionId(impressionId: string, withinHours?: number, variantId?: string): Promise<ImpressionEvent | undefined>;

  createAdSet(data: InsertAdSet): Promise<AdSet>;
  getAdSets(): Promise<AdSet[]>;
  getAdSet(id: string): Promise<AdSet | undefined>;
  getAdSetsByCampaign(campaignId: string): Promise<AdSet[]>;
  updateAdSet(id: string, data: Partial<InsertAdSet>): Promise<AdSet | undefined>;
  deleteAdSet(id: string): Promise<boolean>;

  createCampaignLandingPage(data: InsertCampaignLandingPage): Promise<CampaignLandingPage>;
  getCampaignLandingPages(campaignId: string): Promise<CampaignLandingPage[]>;
  getCampaignLandingPage(id: string): Promise<CampaignLandingPage | undefined>;
  updateCampaignLandingPage(id: string, data: Partial<InsertCampaignLandingPage>): Promise<CampaignLandingPage | undefined>;
  deleteCampaignLandingPage(id: string): Promise<boolean>;

  createClickEvent(data: InsertClickEvent): Promise<ClickEvent>;

  getAdCampaignByShareToken(token: string): Promise<AdCampaign | undefined>;
  updateAdCampaignShareToken(id: string, token: string): Promise<AdCampaign | undefined>;

  getSessionsByUtmCampaign(campaignName: string, days?: number): Promise<Session[]>;
  getOrdersByUtmContents(utmContents: string[], days?: number): Promise<Order[]>;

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

  createAiConversation(msg: InsertAiConversation): Promise<AiConversation>;
  getAiConversationsBySession(sessionId: string, limit?: number): Promise<AiConversation[]>;

  createAiReminder(reminder: InsertAiReminder): Promise<AiReminder>;
  getAiReminders(status?: string): Promise<AiReminder[]>;
  updateAiReminderStatus(id: number, status: string): Promise<AiReminder | undefined>;

  createAiContextSnapshot(snapshotType: string, data: Record<string, unknown>): Promise<void>;
  getLatestAiContextSnapshot(snapshotType: string): Promise<{ id: number; snapshotType: string; data: unknown; createdAt: Date } | undefined>;

  createAuditLog(log: InsertAuditLog): Promise<AuditLog>;
  getAuditLogs(options?: { action?: string; entityType?: string; adminUser?: string; startDate?: Date; endDate?: Date; limit?: number; offset?: number }): Promise<AuditLog[]>;
  getAuditLogCount(options?: { action?: string; entityType?: string; adminUser?: string; startDate?: Date; endDate?: Date }): Promise<number>;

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
  getVideoRenderJobs(filtersOrLimit?: number | {
    status?: string;
    template?: string;
    campaignId?: string;
    limit?: number;
    offset?: number;
  }): Promise<VideoRenderJob[]>;
  deleteVideoRenderJob(id: string): Promise<boolean>;
  bulkDeleteVideoRenderJobs(opts: { olderThan: Date; status?: string }): Promise<VideoRenderJob[]>;
  getVideoRenderJobCounts(opts?: { since24h?: boolean }): Promise<{
    pending: number;
    processing: number;
    active: number;
    completed24h: number;
    failed24h: number;
    cancelled24h: number;
  }>;

  createCampaignPack(data: InsertCampaignPack): Promise<CampaignPack>;
  getCampaignPack(id: string): Promise<CampaignPack | undefined>;
  updateCampaignPack(id: string, data: Partial<InsertCampaignPack>): Promise<CampaignPack | undefined>;
  cleanupStuckCampaignPacks(): Promise<number>;

  createCreativeFeedback(data: InsertCreativeFeedback): Promise<CreativeFeedback>;
  getFeedbackByCreative(creativeId: string): Promise<CreativeFeedback[]>;
  getFeedbackSummaryByCreative(creativeId: string): Promise<{
    count: number;
    averageRating: number;
    averageJudgeScore: number | null;
    ratingHistogram: Record<number, number>;
  }>;
  updateCreativeFeedbackJudge(
    id: string,
    data: { judgeScore: number | null; judgeNotes: string | null; judgeModel: string | null },
  ): Promise<CreativeFeedback | undefined>;

  createCommunicationLog(data: InsertCommunicationLog): Promise<CommunicationLog>;
  getCommunicationLogs(options?: { channel?: string; type?: string; status?: string; dateFrom?: Date; dateTo?: Date; search?: string; limit?: number; offset?: number; permanentlyFailed?: boolean }): Promise<CommunicationLog[]>;
  getCommunicationLogById(id: string): Promise<CommunicationLog | undefined>;
  getCommunicationLogCount(options?: { channel?: string; type?: string; status?: string; dateFrom?: Date; dateTo?: Date; search?: string; permanentlyFailed?: boolean }): Promise<number>;
  getCommunicationLogStats(): Promise<{ totalSent: number; totalFailed: number; failureRate: number; last24h: number; last7d: number }>;
  // Task #395 — E-post-utboks
  getEmailOutboxStats(windowMs: number): Promise<{
    windowMs: number;
    queued: number;
    sent: number;
    bouncing: number;
    failed: number;
    totalInWindow: number;
    bounceRate: number;
    avgDeliveryMs: number | null;
  }>;
  getEmailOutboxFailedLast24h(): Promise<number>;
  findRetryableLogs(opts: { status: string; olderThanMs?: number; channel?: string; limit?: number }): Promise<CommunicationLog[]>;
  markCommunicationLogRetrying(id: string): Promise<CommunicationLog | undefined>;
  // Task #1146 — Manuell re-trigger for "gitt opp"-rader (resetter retryCount=0).
  requeueFinalFailedCommunicationLog(id: string): Promise<CommunicationLog | undefined>;
  // Task #1150 — Bulk-variant: re-trigger alle "gitt opp"-rader (med limit).
  requeueAllFinalFailedCommunicationLogs(opts: { channel?: string; type?: string; limit?: number }): Promise<{ updated: number }>;
  markCommunicationLogResult(id: string, args: { status: "sent" | "failed"; messageId?: string | null; errorMessage?: string | null }): Promise<void>;
  applyWebhookEventToCommunicationLog(args: { messageId: string; type: "delivered" | "bounced" | "complained" | "delivery_delayed"; occurredAt?: Date }): Promise<CommunicationLog | null>;

  getEmailTemplates(): Promise<EmailTemplate[]>;
  getEmailTemplateByType(type: string): Promise<EmailTemplate | undefined>;
  upsertEmailTemplate(data: InsertEmailTemplate): Promise<EmailTemplate>;
  deleteEmailTemplate(type: string): Promise<void>;
  setEmailTemplateActive(type: string, isActive: boolean, defaults: { name: string; subject: string; htmlContent: string; variables: string[] }): Promise<EmailTemplate>;

  // Multi-front fundament (Task #222) — se server/storage/fronts.ts og
  // docs/architecture/01-multi-front.md.
  getSystemSetting<T = unknown>(key: string): Promise<T | null>;
  setSystemSetting(key: string, value: unknown): Promise<unknown>;
  listSystemSettings(): Promise<unknown[]>;
  getFronts(): Promise<unknown[]>;
  getFrontById(id: string): Promise<unknown | undefined>;
  getFrontBySlug(slug: string): Promise<unknown | undefined>;
  getFrontByDomain(domain: string): Promise<unknown | undefined>;
  getDefaultFront(): Promise<unknown | undefined>;
  createFront(data: Record<string, unknown>): Promise<unknown>;
  updateFront(id: string, data: Record<string, unknown>): Promise<unknown | undefined>;
  setDefaultFront(id: string): Promise<unknown | undefined>;
  deleteFront(id: string): Promise<boolean>;
  ensureDefaultFront(): Promise<{ frontId: string; created: boolean }>;

  // Task #610 — storefront-v1 lese-helpers (se server/storage/storefront.ts).
  // Task #621 — `imageUrl`/`imageAlt` populeres fra `product_images`-tabellen
  // (primær-bildet, eller laveste sortOrder hvis ingen er flagget primær).
  getStorefrontProducts(opts?: { limit?: number }): Promise<Array<{
    id: string;
    slug: string;
    name: string;
    description: string | null;
    status: string;
    priceMinor: number;
    comparePriceMinor: number | null;
    // Task #1706 — eksplisitt abonnement-rabatt (overstyrer compare-pris-
    // avledningen i storefront-v1 sin `deriveSubscriptionVm`). NULL =
    // ikke satt; fronten faller tilbake på dagens compare-pris-modell.
    subscriptionDiscountPercent: number | null;
    inStock: boolean;
    imageUrl: string | null;
    imageAlt: string | null;
    // Task #899 — hele billed-galleriet i sortert rekkefølge
    // (primær først). Tomt array når produktet ikke har bilder.
    gallery: Array<{ url: string; alt: string | null }>;
  }>>;
  getStorefrontProductBySlug(slug: string): Promise<{
    id: string;
    slug: string;
    name: string;
    description: string | null;
    status: string;
    priceMinor: number;
    comparePriceMinor: number | null;
    // Task #1706 — eksplisitt abonnement-rabatt (se kommentar over).
    subscriptionDiscountPercent: number | null;
    inStock: boolean;
    imageUrl: string | null;
    imageAlt: string | null;
    gallery: Array<{ url: string; alt: string | null }>;
  } | undefined>;
  getStorefrontLandingPageBySlug(slug: string): Promise<{
    slug: string;
    title: string;
    blocks: Array<{
      kind: string;
      props: Record<string, unknown>;
      styling?: Record<string, unknown>;
      // Task #765 — Per-segment overstyring av blokk-props.
      propsBySegment?: {
        returning?: Record<string, unknown> | null;
        subscriber?: Record<string, unknown> | null;
      };
    }>;
    seo: { metaTitle: string | null; metaDescription: string | null; ogImage: string | null };
  } | undefined>;
  // Task #621 — produktbilder (admin).
  listProductImages(productId: string): Promise<Array<{
    id: string;
    productId: string;
    url: string;
    alt: string | null;
    isPrimary: boolean;
    sortOrder: number;
    createdAt: string;
  }>>;
  listProductImagesBySlug(slug: string): Promise<Array<{
    id: string;
    productId: string;
    url: string;
    alt: string | null;
    isPrimary: boolean;
    sortOrder: number;
    createdAt: string;
  }>>;
  addProductImage(input: {
    productId: string;
    url: string;
    alt?: string | null;
    isPrimary?: boolean;
    sortOrder?: number;
  }): Promise<{
    id: string;
    productId: string;
    url: string;
    alt: string | null;
    isPrimary: boolean;
    sortOrder: number;
    createdAt: string;
  }>;
  setPrimaryProductImage(productId: string, imageId: string): Promise<boolean>;
  deleteProductImage(productId: string, imageId: string): Promise<boolean>;
  // Task #1448 — admin kan redigere alt-tekst på produktbilder.
  updateProductImage(productId: string, imageId: string, patch: { alt?: string | null }): Promise<{
    id: string;
    productId: string;
    url: string;
    alt: string | null;
    isPrimary: boolean;
    sortOrder: number;
    createdAt: string;
  } | null>;
  // Task #1589 — bulk-oversikt over alt-tekster på tvers av produkter.
  listAllProductImagesWithProduct(opts?: {
    missingAltOnly?: boolean;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<Array<{
    id: string;
    productId: string;
    url: string;
    alt: string | null;
    isPrimary: boolean;
    sortOrder: number;
    createdAt: string;
    productName: string;
    productSlug: string;
  }>>;
  // Task #1589 (review-fix) — sann SQL-aggregat for SEO-dekning, uavhengig
  // av paginerings-grense og filter på listen.
  getProductImageAltCoverage(opts?: { search?: string }): Promise<{
    total: number;
    withAlt: number;
    matching: number;
  }>;
  // Task #898 — drag-and-drop reorder av produktbilder.
  reorderProductImages(productId: string, orderedImageIds: string[]): Promise<
    | { ok: true; updated: number }
    | { ok: false; reason: "missing" | "mismatch" }
  >;

  getStorefrontReviews(opts?: { limit?: number }): Promise<{
    reviews: Array<{
      id: string;
      customerName: string;
      rating: number;
      title: string | null;
      body: string;
      isVerifiedBuyer: boolean;
      publishedAt: string;
    }>;
    total: number;
    averageRating: number;
  }>;

  // Task #2204 — Godkjente video-anmeldelser for storefront-visning.
  getStorefrontVideoReviews(opts?: { limit?: number }): Promise<{
    reviews: Array<{
      id: string;
      customerName: string;
      videoUrl: string;
      thumbnailUrl: string | null;
      durationSec: number | null;
      publishedAt: string;
    }>;
    total: number;
  }>;
}
