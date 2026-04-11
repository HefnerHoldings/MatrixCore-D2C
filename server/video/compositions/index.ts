export type { ProductHeroProps } from "./ProductHero.js";
export type { StoryAdProps } from "./StoryAd.js";
export type { SplitScreenProps } from "./SplitScreen.js";

export const VIDEO_TEMPLATES = {
  "product-hero": {
    id: "product-hero",
    name: "Product Hero",
    description: "Produktbilde med subtil zoom/pan og tekst-overlay",
    requiredProps: ["imageUrl"],
    optionalProps: ["headline", "hookText", "ctaText", "brandColor", "textColor", "fontFamily", "zoomDirection", "textAnimation"],
  },
  "story-ad": {
    id: "story-ad",
    name: "Story Ad",
    description: "Fullskjerm bilde med animert tekst-sekvens (hook → budskap → CTA)",
    requiredProps: ["imageUrl"],
    optionalProps: ["hookText", "messageText", "ctaText", "brandColor", "textColor", "fontFamily", "overlayStyle"],
  },
  "split-screen": {
    id: "split-screen",
    name: "Split Screen",
    description: "To scener side om side eller i sekvens med overgang",
    requiredProps: ["imageUrl1", "imageUrl2"],
    optionalProps: ["headline1", "headline2", "ctaText", "brandColor", "textColor", "fontFamily", "transitionType", "layout"],
  },
} as const;

export type TemplateId = keyof typeof VIDEO_TEMPLATES;

export const FORMAT_DIMENSIONS: Record<string, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
};
