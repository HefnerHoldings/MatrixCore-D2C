export { HeroBlokk, type HeroBlokkProps, type HeroVariant } from "./HeroBlokk";
export { USPStripe, type USPStripeProps } from "./USPStripe";
export { ProduktGrid, type ProduktGridProps, type ProduktGridVariant } from "./ProduktGrid";
export { BundleBlokk, type BundleBlokkProps } from "./BundleBlokk";
export { KategoriKort, type KategoriKortProps } from "./KategoriKort";
export {
  SegmentHero,
  type SegmentHeroProps,
  type SegmentHeroVariant,
} from "./SegmentHero";
export { AnmeldelsesStripe, type AnmeldelsesStripeProps } from "./AnmeldelsesStripe";
export { FAQTrekkspill, type FAQTrekkspillProps } from "./FAQTrekkspill";
export { LojalitetsWidget, type LojalitetsWidgetProps } from "./LojalitetsWidget";
export { ExitIntentOverlay, type ExitIntentOverlayProps } from "./ExitIntentOverlay";
export { CookieBanner, type CookieBannerProps } from "./CookieBanner";
export { Footer, type FooterProps } from "./Footer";
export { MegaMeny, type MegaMenyProps, type MegaMenyVariant } from "./MegaMeny";
export { QuizSteg, type QuizStegProps } from "./QuizSteg";
export { KvitteringsBlokk, type KvitteringsBlokkProps } from "./KvitteringsBlokk";
export { ReferralKortBlokk, type ReferralKortBlokkProps } from "./ReferralKortBlokk";
export { TryOnBlokk, type TryOnBlokkProps } from "./TryOnBlokk";

export const BLOCK_NAMES = [
  "HeroBlokk",
  "USPStripe",
  "ProduktGrid",
  "BundleBlokk",
  "KategoriKort",
  "SegmentHero",
  "AnmeldelsesStripe",
  "FAQTrekkspill",
  "LojalitetsWidget",
  "ExitIntentOverlay",
  "CookieBanner",
  "Footer",
  "MegaMeny",
  "QuizSteg",
  "KvitteringsBlokk",
  "ReferralKortBlokk",
  "TryOnBlokk",
] as const;

export type BlockName = (typeof BLOCK_NAMES)[number];
