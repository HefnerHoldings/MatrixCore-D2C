import { useQuery } from "@tanstack/react-query";

export async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status} ${res.statusText}${text ? ` — ${text}` : ""}`);
  }
  return res.json() as Promise<T>;
}

export interface CustomerStats {
  total: number;
  champions: number;
  loyal: number;
  atRisk: number;
  blocked: number;
}

export interface CustomerRow {
  id: string;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  totalOrders: number;
  totalRevenue: number;
  cancelledOrders: number;
  rfmSegment: string | null;
  rfmRecency: number | null;
  rfmFrequency: number | null;
  rfmMonetary: number | null;
  fraudScore: number;
  isBlocked: boolean;
  lastOrderAt: string | null;
  createdAt: string;
}

export interface OrderStats {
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
}

export interface OrderRow {
  id: string;
  orderNumber: string | null;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  orderValue: number;
  status: string;
  source: string | null;
  utmSource: string | null;
  itemCount: number | null;
  createdAt: string;
}

export interface ProductRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductStats {
  total: number;
  active: number;
  draft: number;
  archived: number;
}

export function useCustomerStats() {
  return useQuery<CustomerStats>({
    queryKey: ["/api/admin/customers/stats"],
    queryFn: () => fetchJson<CustomerStats>("/api/admin/customers/stats"),
  });
}

export function useCustomers(opts?: { limit?: number; rfmSegment?: string; search?: string }) {
  const params = new URLSearchParams();
  if (opts?.limit) params.set("limit", String(opts.limit));
  if (opts?.rfmSegment) params.set("rfmSegment", opts.rfmSegment);
  if (opts?.search) params.set("search", opts.search);
  const qs = params.toString();
  const url = `/api/admin/customers${qs ? `?${qs}` : ""}`;
  return useQuery<CustomerRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<CustomerRow[]>(url),
  });
}

export function useOrderStats(days = 30) {
  return useQuery<OrderStats>({
    queryKey: [`/api/orders/stats?days=${days}`],
    queryFn: () => fetchJson<OrderStats>(`/api/orders/stats?days=${days}`),
  });
}

export function useOrders(opts?: { limit?: number }) {
  const params = new URLSearchParams();
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/orders${qs ? `?${qs}` : ""}`;
  return useQuery<OrderRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<OrderRow[]>(url),
  });
}

export function useProducts(opts?: { limit?: number }) {
  const params = new URLSearchParams();
  if (opts?.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const url = `/api/admin/products${qs ? `?${qs}` : ""}`;
  return useQuery<ProductRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<ProductRow[]>(url),
  });
}

export function useProductStats() {
  return useQuery<ProductStats>({
    queryKey: ["/api/admin/products/stats"],
    queryFn: () => fetchJson<ProductStats>("/api/admin/products/stats"),
  });
}

export interface ActivityEvent {
  id: string;
  kind: "order" | "customer" | "review";
  ts: string;
  label: string;
  sub: string;
  hub: "nettbutikk" | "innhold";
  link: string;
}

export function useActivityStream(limit = 20) {
  const url = `/api/admin/activity-stream?limit=${limit}`;
  return useQuery<ActivityEvent[]>({
    queryKey: [url],
    queryFn: () => fetchJson<ActivityEvent[]>(url),
  });
}

export interface TopProductTrendPoint {
  day: string;
  units: number;
  revenue: number;
}

export interface TopProductRow {
  id: string;
  name: string;
  slug: string;
  category: string;
  units: number;
  revenue: number;
  trend: TopProductTrendPoint[];
  stockStatus: "unknown" | "ok" | "low" | "out";
}

export interface TopProductsResponse {
  range: string;
  days: number;
  products: TopProductRow[];
}

export function useTopProducts(opts?: { range?: "today" | "week" | "month"; limit?: number }) {
  const params = new URLSearchParams();
  params.set("range", opts?.range ?? "week");
  if (opts?.limit) params.set("limit", String(opts.limit));
  const url = `/api/analytics/top-products?${params.toString()}`;
  return useQuery<TopProductsResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<TopProductsResponse>(url),
  });
}

export interface ChannelSplitRow {
  channel: string;
  orders: number;
  revenue: number;
  share: number;
  deltaRevenue: number;
}

export interface ChannelSplitResponse {
  days: number;
  totalOrders: number;
  totalRevenue: number;
  channels: ChannelSplitRow[];
}

export function useChannelSplit(days = 30) {
  const url = `/api/analytics/channel-split?days=${days}`;
  return useQuery<ChannelSplitResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<ChannelSplitResponse>(url),
  });
}

export interface InventoryAlert {
  productId: string;
  productName: string;
  slug: string;
  stock: number;
  threshold: number;
  severity: "low" | "out" | "expiring";
}

export interface InventoryAlertsResponse {
  synced: boolean;
  alerts: InventoryAlert[];
  lastSyncedAt: string | null;
  message?: string;
}

export function useInventoryAlerts() {
  return useQuery<InventoryAlertsResponse>({
    queryKey: ["/api/admin/inventory/alerts"],
    queryFn: () => fetchJson<InventoryAlertsResponse>("/api/admin/inventory/alerts"),
  });
}

export interface ContentStats {
  totalArticles: number;
  published: number;
  drafts: number;
  queued: number;
  needsReview: number;
  lastPublished: { title: string; slug: string; publishedAt: string | null } | null;
}

export function useContentStats() {
  return useQuery<ContentStats>({
    queryKey: ["/api/admin/content/stats"],
    queryFn: () => fetchJson<ContentStats>("/api/admin/content/stats"),
  });
}

export interface MarketingStats {
  activeCampaigns: number;
  openAds: number;
  totalSpend30d: number;
  roas: number;
  cumulativeRevenue: number;
  totalConversions: number;
  activeEmailFlows: number;
}

export function useMarketingStats() {
  return useQuery<MarketingStats>({
    queryKey: ["/api/admin/marketing/stats"],
    queryFn: () => fetchJson<MarketingStats>("/api/admin/marketing/stats"),
  });
}

export interface AdCampaign {
  id: string;
  name: string;
  platform: string;
  campaignType?: string | null;
  objective?: string | null;
  status: string;
  budget: number | null;
  spent: number | null;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export function useAdCampaigns() {
  return useQuery<AdCampaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
    queryFn: () => fetchJson<AdCampaign[]>("/api/admin/ads/campaigns"),
  });
}

export function useAdCampaign(id: string | null | undefined) {
  return useQuery<AdCampaign>({
    queryKey: [`/api/admin/ads/campaigns/${id}`],
    queryFn: () => fetchJson<AdCampaign>(`/api/admin/ads/campaigns/${id}`),
    enabled: !!id,
  });
}

export interface AdCreative {
  id: string;
  campaignId: string;
  name: string;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToAction: string | null;
  imageUrl: string | null;
  imagePath: string | null;
  landingPageUrl: string | null;
  aiGenerated: boolean;
  copyFramework: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function useAdCreatives(opts?: { campaignId?: string }) {
  const params = new URLSearchParams();
  if (opts?.campaignId) params.set("campaignId", opts.campaignId);
  const qs = params.toString();
  const url = `/api/admin/ads/creatives${qs ? `?${qs}` : ""}`;
  return useQuery<AdCreative[]>({
    queryKey: [url],
    queryFn: () => fetchJson<AdCreative[]>(url),
  });
}

export interface AdVariant {
  id: string;
  creativeId: string;
  campaignId: string;
  variantLabel: string | null;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToAction: string | null;
  imageUrl: string | null;
  utmContent: string | null;
  trackingUrl: string | null;
  impressions: number | null;
  clicks: number | null;
  spend: number | null;
  conversions: number | null;
  revenue: number | null;
  ctr: number | null;
  cpa: number | null;
  roas: number | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function useAdVariants(opts?: { campaignId?: string; creativeId?: string }) {
  const params = new URLSearchParams();
  if (opts?.campaignId) params.set("campaignId", opts.campaignId);
  if (opts?.creativeId) params.set("creativeId", opts.creativeId);
  const qs = params.toString();
  const url = `/api/admin/ads/variants${qs ? `?${qs}` : ""}`;
  return useQuery<AdVariant[]>({
    queryKey: [url],
    queryFn: () => fetchJson<AdVariant[]>(url),
  });
}

export interface AttributionTouchRow {
  source: string;
  orders: number;
  revenue: number;
}

export interface AttributionTimeRow {
  source: string;
  avgSeconds: number;
  conversions: number;
}

export interface AttributionReturnRow {
  source: string;
  totalVisitors: number;
  returningVisitors: number;
  returnRate: number;
}

export interface AttributionResponse {
  firstTouch: AttributionTouchRow[];
  lastTouch: AttributionTouchRow[];
  timeToConvert: AttributionTimeRow[];
  returnRate: AttributionReturnRow[];
}

export function useAttribution(days = 30) {
  const url = `/api/analytics/attribution?days=${days}`;
  return useQuery<AttributionResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<AttributionResponse>(url),
  });
}

export interface EmailTemplateRow {
  type: string;
  name: string;
  subject: string;
  htmlContent: string;
  designJson: unknown;
  variables: string[];
  isActive: boolean;
  isCustomized: boolean;
  updatedAt: string | null;
}

export function useEmailTemplates() {
  return useQuery<EmailTemplateRow[]>({
    queryKey: ["/api/admin/email-templates"],
    queryFn: () => fetchJson<EmailTemplateRow[]>("/api/admin/email-templates"),
  });
}

export interface CreativeProjectRow {
  id: string;
  name: string;
  brief: unknown;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function useCreativeProjects() {
  return useQuery<CreativeProjectRow[]>({
    queryKey: ["/api/admin/studio/projects"],
    queryFn: () => fetchJson<CreativeProjectRow[]>("/api/admin/studio/projects"),
  });
}

export interface ReportRow {
  id: string;
  title: string;
  prompt: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function useReports() {
  return useQuery<ReportRow[]>({
    queryKey: ["/api/admin/reports"],
    queryFn: () => fetchJson<ReportRow[]>("/api/admin/reports"),
  });
}

export type IntegrationStatusBucket = "live" | "ok" | "warn" | "down";

export interface IntegrationsPlatform {
  platform: string;
  status: string;
  bucket: IntegrationStatusBucket;
  consecutiveErrors: number;
  lastSyncAt: string | null;
  lastSuccessfulSync: string | null;
}

export interface IntegrationsStats {
  statusCounts: Record<IntegrationStatusBucket, number>;
  platformStatusCounts: Record<IntegrationStatusBucket, number>;
  webhookStatusCounts: Record<IntegrationStatusBucket, number>;
  platforms: IntegrationsPlatform[];
  webhooksTotal: number;
  webhooksActive: number;
  syncErrors24h: number;
  lastSync: { syncType: string; status: string; startedAt: string | null } | null;
}

export function useIntegrationsStats() {
  return useQuery<IntegrationsStats>({
    queryKey: ["/api/admin/integrations/stats"],
    queryFn: () => fetchJson<IntegrationsStats>("/api/admin/integrations/stats"),
  });
}

export interface SystemStats {
  unreadNotifications: number;
  auditEvents24h: number;
  automationsActive: number;
  autopilot: { enabled: boolean; lastRunAt: string | null; nextRunAt: string | null };
  latestAudit: { action: string; entityType: string; adminUser: string; createdAt: string | null } | null;
}

export function useSystemStats() {
  return useQuery<SystemStats>({
    queryKey: ["/api/admin/system/stats"],
    queryFn: () => fetchJson<SystemStats>("/api/admin/system/stats"),
  });
}

export interface AdminWebhookRow {
  id: string;
  name: string;
  url: string;
  events: string[] | null;
  isActive: boolean;
  lastTriggeredAt: string | null;
  failureCount: number;
  createdAt: string;
}

export function useAdminWebhooks() {
  return useQuery<AdminWebhookRow[]>({
    queryKey: ["/api/admin/webhooks"],
    queryFn: () => fetchJson<AdminWebhookRow[]>("/api/admin/webhooks"),
  });
}

export interface AdminWebhookDelivery {
  id: string;
  webhookId: string;
  event: string;
  payload: string;
  responseStatus: number | null;
  responseBody: string | null;
  success: boolean;
  attemptCount: number;
  createdAt: string;
}

export function useAdminWebhookDeliveries(webhookId: string | null) {
  return useQuery<AdminWebhookDelivery[]>({
    queryKey: [`/api/admin/webhooks/${webhookId}/deliveries`],
    queryFn: () =>
      fetchJson<AdminWebhookDelivery[]>(
        `/api/admin/webhooks/${webhookId}/deliveries`,
      ),
    enabled: !!webhookId,
  });
}

export interface AdminApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  permissions: string[] | null;
  rateLimit: number | null;
  isActive: boolean;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export function useAdminApiKeys() {
  return useQuery<AdminApiKeyRow[]>({
    queryKey: ["/api/admin/api-keys"],
    queryFn: () => fetchJson<AdminApiKeyRow[]>("/api/admin/api-keys"),
  });
}

export interface AdminSiteRow {
  id: string;
  name: string;
  displayName: string | null;
  siteType: string | null;
  baseUrl: string;
  themeColor: string | null;
  isActive: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export function useAdminSites() {
  return useQuery<AdminSiteRow[]>({
    queryKey: ["/api/admin/sites"],
    queryFn: () => fetchJson<AdminSiteRow[]>("/api/admin/sites"),
  });
}

export interface CampaignPageRow {
  id: string;
  campaignId: string | null;
  pageType: string;
  title: string;
  slug: string;
  status: string;
  views: number | null;
  conversions: number | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

export function useCampaignPages() {
  return useQuery<CampaignPageRow[]>({
    queryKey: ["/api/campaign-pages"],
    queryFn: () => fetchJson<CampaignPageRow[]>("/api/campaign-pages"),
  });
}

export interface MarketingConnectionRow {
  id: string;
  platform: string;
  status: string | null;
  consecutiveErrors: number | null;
  lastSyncAt: string | null;
  lastSuccessfulSync: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export function useMarketingConnections() {
  return useQuery<MarketingConnectionRow[]>({
    queryKey: ["/api/marketing/connections"],
    queryFn: () => fetchJson<MarketingConnectionRow[]>("/api/marketing/connections"),
  });
}

export interface WooSyncLogRow {
  id: string;
  syncType: string;
  status: string;
  recordsProcessed: number | null;
  recordsCreated: number | null;
  recordsUpdated: number | null;
  errors: string | null;
  startedAt: string;
  completedAt: string | null;
  duration: number | null;
}

export function useWooSyncLog(opts?: { limit?: number; sinceIso?: string }) {
  const params = new URLSearchParams();
  if (opts?.limit) params.set("limit", String(opts.limit));
  if (opts?.sinceIso) params.set("since", opts.sinceIso);
  const qs = params.toString();
  const url = `/api/admin/woo/sync-log${qs ? `?${qs}` : ""}`;
  return useQuery<WooSyncLogRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<WooSyncLogRow[]>(url),
  });
}

export interface MarketingWebhookLogRow {
  id: string;
  platform: string | null;
  status: string;
  recordsProcessed: number | null;
  errorMessage: string | null;
  createdAt: string;
}

export function useMarketingWebhookLog() {
  return useQuery<MarketingWebhookLogRow[]>({
    queryKey: ["/api/marketing/webhook-log"],
    queryFn: () => fetchJson<MarketingWebhookLogRow[]>("/api/marketing/webhook-log"),
  });
}

export function formatNok(value: number): string {
  return new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(Math.round(value));
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Date.now() - then;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "akkurat nå";
  if (m < 60) return `for ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `for ${h} t`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} d`;
  const mo = Math.floor(d / 30);
  return `${mo} mnd`;
}

export function customerName(c: { firstName: string | null; lastName: string | null; phone: string }): string {
  const fn = (c.firstName || "").trim();
  const ln = (c.lastName || "").trim();
  const full = `${fn} ${ln}`.trim();
  return full || c.phone;
}

export function customerInitials(c: { firstName: string | null; lastName: string | null; phone: string }): string {
  const fn = (c.firstName || "").trim();
  const ln = (c.lastName || "").trim();
  if (fn || ln) {
    return `${fn[0] || ""}${ln[0] || ""}`.toUpperCase() || c.phone.slice(-2);
  }
  return c.phone.slice(-2);
}

// ─── MatrixCore-hub data ──────────────────────────────────────────────────

export interface AdminNotification {
  id: string;
  type: string;
  severity: "critical" | "warning" | "info" | string;
  source: string;
  title: string;
  message: string;
  read: boolean;
  actionUrl: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  readAt: string | null;
}

export function useAdminNotifications() {
  return useQuery<AdminNotification[]>({
    queryKey: ["/api/admin/notifications"],
    queryFn: () => fetchJson<AdminNotification[]>("/api/admin/notifications"),
  });
}

export function useAdminNotificationsUnreadCount() {
  return useQuery<{ count: number }>({
    queryKey: ["/api/admin/notifications/unread-count"],
    queryFn: () => fetchJson<{ count: number }>("/api/admin/notifications/unread-count"),
  });
}

export interface AuditLogEntry {
  id: string;
  adminUser: string;
  adminUsername: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string | null;
}

export interface AuditLogResponse {
  logs: AuditLogEntry[];
  total: number;
}

export interface AuditLogFilters {
  action?: string;
  entityType?: string;
  adminUser?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
  offset?: number;
}

export function useAuditLogs(filters: AuditLogFilters = {}) {
  const params = new URLSearchParams();
  if (filters.action) params.set("action", filters.action);
  if (filters.entityType) params.set("entityType", filters.entityType);
  if (filters.adminUser) params.set("adminUser", filters.adminUser);
  if (filters.startDate) params.set("startDate", filters.startDate);
  if (filters.endDate) params.set("endDate", filters.endDate);
  if (typeof filters.limit === "number") params.set("limit", String(filters.limit));
  if (typeof filters.offset === "number") params.set("offset", String(filters.offset));
  const qs = params.toString();
  const url = `/api/admin/audit-logs${qs ? `?${qs}` : ""}`;
  return useQuery<AuditLogResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<AuditLogResponse>(url),
  });
}

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  role: string;
  displayName: string | null;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export function useAdminUsers() {
  return useQuery<AdminUser[]>({
    queryKey: ["/api/admin/users"],
    queryFn: () => fetchJson<AdminUser[]>("/api/admin/users"),
  });
}

export interface SiteSettings {
  id?: string;
  siteName: string | null;
  tagline: string | null;
  companyName: string | null;
  logoUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  contactAddress: string | null;
  contactZipCode: string | null;
  contactCity: string | null;
  socialFacebook: string | null;
  socialInstagram: string | null;
  socialTiktok: string | null;
  socialYoutube: string | null;
  seoDefaultTitle: string | null;
  seoDefaultDescription: string | null;
  seoDefaultKeywords: string | null;
  seoOgImage: string | null;
}

export function useSiteSettings() {
  return useQuery<SiteSettings>({
    queryKey: ["/api/admin/site-settings"],
    queryFn: () => fetchJson<SiteSettings>("/api/admin/site-settings"),
  });
}

export interface GlobalSearchOrder {
  id: string;
  wooOrderId: number | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string;
  orderValue: number;
  status: string;
  createdAt: string;
}

export interface GlobalSearchArticle {
  id: string;
  title: string;
  slug: string;
  status: string;
  publishedAt: string | null;
  category: string | null;
}

export interface GlobalSearchCustomer {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string;
  totalOrders: number;
  totalRevenue: number;
  rfmSegment: string | null;
}

export interface GlobalSearchResponse {
  orders: GlobalSearchOrder[];
  articles: GlobalSearchArticle[];
  customers: GlobalSearchCustomer[];
}

export function useGlobalSearch(q: string) {
  const trimmed = q.trim();
  const enabled = trimmed.length >= 2;
  const url = `/api/admin/search?q=${encodeURIComponent(trimmed)}`;
  return useQuery<GlobalSearchResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<GlobalSearchResponse>(url),
    enabled,
  });
}

export interface AiProviderStatus {
  activeProvider: string;
  anthropicAvailable: boolean;
  lastError: string | null;
  fallbackCount?: number;
}

export function useAiProviderStatus() {
  return useQuery<AiProviderStatus>({
    queryKey: ["/api/admin/ai-provider-status"],
    queryFn: () => fetchJson<AiProviderStatus>("/api/admin/ai-provider-status"),
  });
}

export interface ChatStatsRow {
  total_chats: string | number;
  converted_chats: string | number;
  checkout_chats: string | number;
  continued_chats: string | number;
  closed_chats: string | number;
  avg_messages: string | number | null;
  engaged_chats: string | number;
}

export function useChatStats() {
  return useQuery<{ stats: ChatStatsRow | null }>({
    queryKey: ["/api/admin/chat/stats"],
    queryFn: () => fetchJson<{ stats: ChatStatsRow | null }>("/api/admin/chat/stats"),
  });
}

export interface AutopilotConfigRow {
  id: string;
  enabled: boolean;
  scheduleDayOfWeek: number;
  scheduleHour: number;
  textsPerRun: number;
  imagesPerRun: number;
  videosPerRun: number;
  landingPagesPerRun: number;
  qualityGateThreshold: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  updatedAt: string | null;
}

export interface AutopilotRunRow {
  id: string;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  textsGenerated: number | null;
  imagesGenerated: number | null;
  videosGenerated: number | null;
  landingPagesGenerated: number | null;
  qualityGatePassRate: number | null;
  errorMessage: string | null;
}

export interface AutopilotDashboard {
  config: AutopilotConfigRow;
  lastRun: AutopilotRunRow | null;
  pendingReviewCount: number;
  totalRunsCount: number;
  recentRuns: AutopilotRunRow[];
}

export function useAutopilotDashboard() {
  return useQuery<AutopilotDashboard>({
    queryKey: ["/api/autopilot/dashboard"],
    queryFn: () => fetchJson<AutopilotDashboard>("/api/autopilot/dashboard"),
  });
}

export function useAutopilotRuns(limit = 20) {
  const url = `/api/autopilot/runs?limit=${limit}`;
  return useQuery<AutopilotRunRow[]>({
    queryKey: [url],
    queryFn: () => fetchJson<AutopilotRunRow[]>(url),
  });
}

export function formatDateTimeNb(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatDateNb(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

export function formatTimeNb(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("nb-NO", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

import type { KeyboardEvent } from "react";

export function rowKeyboardProps(onActivate: () => void) {
  return {
    role: "button" as const,
    tabIndex: 0,
    onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivate();
      }
    },
  };
}
