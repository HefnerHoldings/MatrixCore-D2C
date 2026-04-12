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

export interface Campaign {
  id: string;
  name: string;
  objective: string;
}

export interface AdCreativeStudioTabProps {
  onBack: () => void;
}

export type { Platform, PlatformCopyData, PreviewPlatform, AdPreviewData, Dispatch, SetStateAction };
