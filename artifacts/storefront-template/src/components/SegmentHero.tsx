// SegmentHero: hero-blokk som velger variant basert på
// segment-flagget fra `useSegment`. Admin konfigurerer tre varianter
// per blokk (Standard / Returnerende / Abonnent) i landingsside-byggeren;
// her er kun render-laget. Faller alltid tilbake til "anonymous"-
// varianten hvis segment ikke er konfigurert.

import { useSegment, type Segment } from "@/hooks/useSegment";

export interface SegmentHeroVariant {
  title: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
  /** Valgfri "trust"-rad — vises som mindre tekst under CTA. */
  trust?: string;
}

export type SegmentHeroVariants = Partial<Record<Segment, SegmentHeroVariant>> & {
  anonymous: SegmentHeroVariant;
};

export interface SegmentHeroProps {
  variants: SegmentHeroVariants;
  /** Override segment for snapshot/admin-preview. Default = useSegment(). */
  forceSegment?: Segment;
}

export function SegmentHero({ variants, forceSegment }: SegmentHeroProps) {
  const detected = useSegment();
  const segment = forceSegment ?? detected;
  const variant = variants[segment] ?? variants.anonymous;

  return (
    <section data-testid="hero-segment" data-segment={segment}>
      <h1 data-testid="text-hero-title">{variant.title}</h1>
      <p data-testid="text-hero-body">{variant.body}</p>
      <p>
        <a href={variant.ctaHref} data-testid="link-hero-cta">{variant.ctaLabel}</a>
      </p>
      {variant.trust && (
        <p data-testid="text-hero-trust" style={{ fontSize: "0.85em", color: "#475569" }}>
          {variant.trust}
        </p>
      )}
    </section>
  );
}

export const DEFAULT_HERO_VARIANTS: SegmentHeroVariants = {
  anonymous: {
    title: "Velkommen — bygg din bronse uten sol",
    body: "Naturlig brunfarge på 24 timer. Fri retur i 30 dager.",
    ctaLabel: "Se utvalget",
    ctaHref: "/kategori/self-tan",
    trust: "Trygg betaling · 4,8/5 fra 1 240 kunder",
  },
  returning: {
    title: "Velkommen tilbake!",
    body: "Vi har en ny dråpe-formel siden sist — testet av ditt favoritt-team.",
    ctaLabel: "Se hva som er nytt",
    ctaHref: "/kategori/nyheter",
    trust: "Takk for at du handler hos oss igjen.",
  },
  subscriber: {
    title: "Klar for et oppgrader-tilbud?",
    body: "Som abonnent får du 20 % rabatt på Bronze Glow Drops i én uke.",
    ctaLabel: "Bytt opp abonnementet",
    ctaHref: "/portal/abonnement",
    trust: "Tilbudet gjelder kun aktive abonnenter.",
  },
};
