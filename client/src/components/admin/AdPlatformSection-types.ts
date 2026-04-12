export interface SyncConnection {
  id: string;
  platform: string;
  status: string;
  accountId: string | null;
  accountName: string | null;
  lastSyncAt: string | null;
  lastSuccessfulSync: string | null;
  consecutiveErrors: number;
  syncError: string | null;
  syncFrequency: string | null;
}

export interface SyncStatus {
  connections: SyncConnection[];
  nextSync: string;
  syncSchedule: string;
}

export interface SearchTerm {
  id: string;
  searchTerm: string;
  campaignId: string | null;
  matchType: string | null;
  impressions: number;
  clicks: number;
  conversions: number;
  spend: number;
  ctr: string;
  conversionRate: string;
  date: string;
  isWasted: boolean;
  isOpportunity: boolean;
}

export interface AdPerformance {
  id: string;
  platform: string;
  campaignId: string | null;
  campaignName: string | null;
  adId: string;
  adName: string | null;
  headline: string | null;
  description: string | null;
  primaryText: string | null;
  imageUrl: string | null;
  impressions: number;
  clicks: number;
  conversions: number;
  spend: number;
  ctr: string;
  cpc: number;
  cpa: number;
  roas: string;
  date: string;
}

export interface OptimizationReport {
  summary: string;
  winnerPatterns: string[];
  loserPatterns: string[];
  suggestions: Array<{ headline: string; primaryText: string; reasoning: string }>;
  actionItems: string[];
}

export interface ConversionStats {
  stats: {
    last7d: { fired: number; pending: number; fraudBlocked: number; cancelled: number };
    last30d: { fired: number; pending: number; fraudBlocked: number; cancelled: number };
  };
  qualityScore: { last7d: number; last30d: number };
  config: {
    googleAdsConnected: boolean;
    googleTagId: string;
    googleAdsId: string;
    conversionLabel: string;
    enhancedConversions: boolean;
  };
}

export interface GoogleAdsAccount {
  customerId: string;
  descriptiveName: string;
  currencyCode: string;
  timeZone: string;
  isManager: boolean;
}

export interface GoogleAdsConfigStatus {
  config: { hasClientId: boolean; hasClientSecret: boolean; hasDeveloperToken: boolean; allSet: boolean };
  connection: { status: string; accountId: string | null; accountName: string | null; hasRefreshToken: boolean; lastSyncAt: string | null; lastSuccessfulSync: string | null; consecutiveErrors: number; syncError: string | null } | null;
  steps: { oauthCredentials: boolean; developerToken: boolean; oauthCompleted: boolean; accountSelected: boolean; fullyConnected: boolean };
}

export interface TrackingEvent {
  event: string;
  last24h: number | null;
  last7d: number | null;
  errors24h: number;
  errors7d: number;
  lastFired: string | null;
  lastError?: string | null;
  lastErrorMsg?: string | null;
  status: "active" | "idle" | "inactive" | "configured";
  type: "server" | "client";
  description?: string;
  pending?: number;
}

export interface TrackingHealthData {
  facebook: TrackingEvent[];
  google: TrackingEvent[];
  summary: {
    fbTotalSent7d: number;
    fbTotalErrors7d: number;
    fbHealthScore: number;
    gTotalFired7d: number;
    gTotalBlocked7d: number;
    gHealthScore: number;
  };
  config: {
    googleTagId: string;
    googleAdsId: string;
    conversionLabel: string;
    enhancedConversions: boolean;
    fbPixelId: string;
    googleAdsConnected: boolean;
  };
}
