import type { Dispatch, SetStateAction } from "react";
import type { Platform, PlatformCopyData } from "./PlatformCopyEditor";
import type { PreviewPlatform, AdPreviewData } from "./AdPreviewMockup";

export type Step = 1 | 2 | 3 | 4;

export interface AngleFormState {
  productContext: string;
  targetAudience: string;
  seasonOrSituation: string;
  campaignGoal: string;
}

export interface AdAngle {
  type: string;
  hook: string;
  recommendedPlatform: string;
  recommendedCTA: string;
}

export interface GeneratedVariant {
  primaryText: string;
  headline: string;
  description: string;
  callToAction: string;
}

export interface GeneratedImage {
  imageUrl: string;
  imagePath: string;
  filename: string;
  style: string;
  format: string;
}

export type MediaMode = "image" | "video";

export type VideoTemplate = "ken-burns" | "story-ad" | "product-hero";
export type VideoFormat = "9:16" | "1:1" | "16:9";
export type VideoDuration = 6 | 10 | 15;

export interface VideoSettings {
  template: VideoTemplate;
  format: VideoFormat;
  duration: VideoDuration;
}

export interface VideoRenderJob {
  id: string;
  status: "processing" | "completed" | "failed";
  outputUrl?: string | null;
  outputPath?: string | null;
  error?: string | null;
}

export interface GeneratedVideo {
  videoUrl: string;
  videoPath: string;
  jobId: string;
  template: VideoTemplate;
  format: VideoFormat;
  duration: VideoDuration;
}

export interface Campaign {
  id: string;
  name: string;
  objective: string;
}

export interface AdCreativeStudioTabProps {
  onBack: () => void;
}

export interface FullCampaign {
  id: string;
  name: string;
  platform: string;
  status: string;
  totalSpend: number;
  totalRevenue: number;
  totalConversions: number;
  goalType: string | null;
  goalValue: number | null;
  startDate: string | null;
  endDate: string | null;
}

export interface VariantData {
  id: string;
  campaignId: string;
  variantLabel: string;
  utmId: string | null;
  utmContent: string;
  headline: string | null;
  imageUrl: string | null;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  spend: number;
  status: string;
}

export interface FunnelStat {
  campaignId: string;
  landing: number;
  productView: number;
  checkoutStart: number;
  formSubmitted: number;
  checkoutComplete: number;
  ordersCount: number;
  ordersRevenue: number;
}

export interface ParsedVariant {
  label: string;
  headline: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmId: string;
  utmContent: string;
  landingPageUrl: string;
  imageUrl: string;
}

export type SchibstedValidation =
  | { status: "idle" }
  | { status: "valid" }
  | { status: "invalid"; errors: string[] };

export const PLATFORM_BADGE: Record<string, string> = {
  vg: "VG", facebook: "FB", google: "GGL", instagram: "IG", tiktok: "TT",
};

export const STATUS_DOT: Record<string, string> = {
  active: "bg-[#D4AF37]", paused: "bg-stone-400", draft: "bg-stone-500", completed: "bg-stone-400", scaling: "bg-[#D4AF37]",
};

export const OVERVIEW_PLATFORMS = [
  { value: "vg", label: "VG Native" },
  { value: "facebook", label: "Facebook" },
  { value: "google", label: "Google" },
  { value: "tiktok", label: "TikTok" },
  { value: "custom", label: "Egendefinert" },
];

export type { Platform, PlatformCopyData, PreviewPlatform, AdPreviewData, Dispatch, SetStateAction };
