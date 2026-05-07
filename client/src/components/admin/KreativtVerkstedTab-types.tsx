import { FileText, Sparkles, Type, Camera, Eye } from "lucide-react";
import { type PreviewPlatform } from "./AdPreviewMockup";

import { useTranslation } from "react-i18next";
export type Step = 1 | 2 | 3 | 4 | 5;

export interface BriefData {
  campaignName: string;
  targetAudience: string;
  message: string;
  platforms: string[];
  mediaType: "images" | "video" | "both";
  variantCount: number;
  tone: string;
  preferredEngine: string;
  qualityGateEnabled: boolean;
}

export interface AngleData {
  id: string;
  hook: string;
  description: string;
  emoji: string;
  recommendedPlatforms: string[];
  title?: string;
  hookCategory?: string;
  trigger?: string;
  summary?: string;
  score?: number;
  audienceMatch?: string;
}

export interface PlatformText {
  platform: string;
  text: string;
  charLimit: number;
}

export interface VariantContent {
  angleId: string;
  angleName: string;
  platformTexts: PlatformText[];
  visualDirection: {
    imageStyle: string;
    sceneDescription: string;
    productAngle: string;
  };
}

export interface ProductionAsset {
  variantIndex: number;
  type: "image" | "video";
  status: "pending" | "generating" | "done" | "error";
  progress: number;
  sceneUrl?: string;
  compositeUrl?: string;
  finalUrl?: string;
  videoTemplateId?: string;
}

export interface VariantReview {
  variantIndex: number;
  status: "pending" | "approved" | "rejected";
  complianceResult?: {
    complianceScore: number;
    passed: boolean;
    warnings: Array<{ field: string; text: string; severity: string; reason: string; suggestion: string }>;
    blockedClaims: string[];
    safeRewrites: Record<string, string>;
    manualReviewRequired: boolean;
  };
  criticResult?: {
    overallScore: number;
    hookStrength: number;
    genericityScore: number;
    clarityScore: number;
    funnelFitScore: number;
    weaknessReport: string[];
    improvementSuggestions: string[];
    verdict: string;
  };
  creativeDna?: {
    hookCategory: string;
    trigger: string;
    format: string;
    tone: string;
    funnelStage: string;
    ctaType: string;
    platform: string;
    angleId: string;
    complianceScore: number;
    criticScore: number;
  };
}

export interface Campaign {
  id: string;
  name: string;
  objective: string;
}

export const PLATFORMS = [
  { value: "meta", label: "Meta", icon: "📘" },
  { value: "vg", label: "VG", icon: "📰" },
  { value: "google", label: "Google", icon: "🔍" },
  { value: "snapchat", label: "Snapchat", icon: "👻" },
  { value: "tiktok", label: "TikTok", icon: "🎵" },
];

export const TONES = [
  { value: "professional", label: "Profesjonell" },
  { value: "playful", label: "Leken" },
  { value: "urgent", label: "Haster" },
  { value: "emotional", label: "Emosjonell" },
  { value: "educational", label: "Informativ" },
];

export const IMAGE_STYLES = [
  { value: "product", label: "Produktfoto" },
  { value: "lifestyle", label: "Livsstil" },
  { value: "minimalist", label: "Minimalist" },
  { value: "ugc", label: "UGC-look" },
];

export const PRODUCT_ANGLES = [
  { value: "front", label: "Forfra" },
  { value: "angle", label: "Vinkel" },
  { value: "closeup", label: t("kreativtVerkstedTabTypes:naerbilde") },
  { value: "context", label: "I kontekst" },
];

export const CHAR_LIMITS: Record<string, number> = {
  meta: 125,
  vg: 90,
  google: 90,
  snapchat: 80,
  tiktok: 100,
};

export const STEPS: { label: string; icon: React.ReactNode }[] = [
  { label: "Brief", icon: <FileText size={14} /> },
  { label: "Vinkler", icon: <Sparkles size={14} /> },
  { label: "Innhold", icon: <Type size={14} /> },
  { label: "Produksjon", icon: <Camera size={14} /> },
  { label: "Review", icon: <Eye size={14} /> },
];

export const PREVIEW_PLATFORM_MAP: Record<string, PreviewPlatform> = {
  meta: "facebook",
  vg: "vg",
  tiktok: "tiktok",
  snapchat: "instagram",
  google: "facebook",
};

export interface KreativtVerkstedTabProps {
  onBack: () => void;
  briefData?: Record<string, unknown> | null;
}

export function getAngleEmoji(type: string): string {
  const map: Record<string, string> = {
    "Vitenskaplig": "🔬",
    "Sosial bevis": "👥",
    t("kreativtVerkstedTabTypes:problemLoesning"): "💡",
    "Tidspress": "⏰",
    "UGC": "📱",
    "Emosjonell": "❤️",
    "Nyhet": "📢",
  };
  return map[type] || "✨";
}
