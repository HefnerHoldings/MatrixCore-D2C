export interface PlatformSpend {
  platform: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  reach: number;
  cpc: number;
  ctr: number;
}

export interface Campaign {
  platform: string;
  campaignId: string | null;
  campaignName: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  cpc: number;
  ctr: number;
}

export interface DailySpend {
  date: string;
  platform: string;
  spend: number;
  clicks: number;
  impressions: number;
}

export interface AdSpendData {
  byPlatform: PlatformSpend[];
  campaigns: Campaign[];
  daily: DailySpend[];
}

export interface ComparisonStats {
  current: { revenue: number; orders: number };
  previous: { revenue: number; orders: number };
}

export interface WebhookKey {
  id: string;
  label: string;
  keyPrefix: string;
  platform: string | null;
  isActive: boolean;
  lastUsedAt: string | null;
  requestCount: number;
  createdAt: string;
}

export interface SyncLogEntry {
  id: string;
  keyId: string | null;
  platform: string;
  entriesImported: number;
  entriesUpdated: number;
  entriesErrored: number;
  errorDetails: string[] | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface PlatformConnection {
  id: string;
  platform: string;
  status: string;
  lastSyncAt: string | null;
  syncError: string | null;
}

export function platformLabel(p: string): string {
  const labels: Record<string, string> = {
    meta: "Meta Ads",
    google: "Google Ads",
    tiktok: "TikTok Ads",
    snapchat: "Snapchat Ads",
    pinterest: "Pinterest Ads",
    linkedin: "LinkedIn Ads",
    twitter: "Twitter/X Ads",
  };
  return labels[p] || p;
}

export function platformColor(p: string): string {
  const colors: Record<string, string> = {
    meta: "bg-stone-500",
    google: "bg-stone-500",
    tiktok: "bg-stone-800",
    snapchat: "bg-stone-500",
    pinterest: "bg-stone-600",
    linkedin: "bg-stone-700",
    twitter: "bg-sky-500",
  };
  return colors[p] || "bg-stone-400";
}

export function platformTextColor(p: string): string {
  const colors: Record<string, string> = {
    meta: "text-stone-600",
    google: "text-stone-500",
    tiktok: "text-stone-800",
    snapchat: "text-stone-500",
    pinterest: "text-stone-600",
    linkedin: "text-stone-800",
    twitter: "text-sky-600",
  };
  return colors[p] || "text-stone-500";
}
