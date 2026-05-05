// Task #765 — Per-segment render-helper for landings-side-blokker.
//
// Storefront-v1 `/landing/:slug` returnerer hver blokk med en `props`
// (Standard/anonymous) og en valgfri `propsBySegment`-overstyring per
// returning/subscriber. Render-laget skal velge riktig variant ut fra
// `useSegment()` og falle tilbake til `props` når valgt segment ikke er
// konfigurert — samme mønster som SegmentHero-komponenten.
//
// Helperen er ren (ingen React-hooks) så den lett kan brukes både i
// komponent-render og i tester / SSR.

import type { Segment } from "@/hooks/useSegment";

export interface LandingPageBlock {
  kind: string;
  props: Record<string, unknown>;
  styling?: Record<string, unknown>;
  propsBySegment?: {
    returning?: Record<string, unknown> | null;
    subscriber?: Record<string, unknown> | null;
  };
}

export function selectBlockProps(
  block: LandingPageBlock,
  segment: Segment,
): Record<string, unknown> {
  if (segment === "anonymous") return block.props;
  const variant = block.propsBySegment?.[segment];
  if (variant && typeof variant === "object") return variant;
  return block.props;
}

export function resolveBlocksForSegment(
  blocks: readonly LandingPageBlock[],
  segment: Segment,
): Array<LandingPageBlock & { resolvedProps: Record<string, unknown>; resolvedSegment: Segment }> {
  return blocks.map((b) => {
    const resolvedProps = selectBlockProps(b, segment);
    const resolvedSegment: Segment = resolvedProps === b.props ? "anonymous" : segment;
    return { ...b, resolvedProps, resolvedSegment };
  });
}
