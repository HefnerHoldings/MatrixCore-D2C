// Task #2499 — Storefront-widget for produkt-anbefalinger.
//
// Henter rec-data fra `/api/storefront/v1/products/:idOrSlug/recommendations`
// (variant: bought-together / similar / personalized) eller fra
// `/api/storefront/v1/recommendations/trending` (rullende 7d). Logger
// impressions + klikk via tracking-hook med eventuell A/B-variant så
// lift kan måles per variant i admin.

import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useTracking } from "@/hooks/useTracking";

type RecKind = "bought-together" | "similar" | "personalized" | "trending";

interface RecItem {
  productId: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  priceMinor: number | null;
  score: number;
  source: string;
}

interface RecResponse {
  items: RecItem[];
  experimentId: string | null;
  variantKey: string | null;
}

function apiBase(): string {
  const w = window as unknown as { __MATRIXCORE__?: { baseUrl?: string } };
  return (w.__MATRIXCORE__?.baseUrl ?? "").replace(/\/$/, "") + "/api/storefront/v1";
}

function blockTypeOf(kind: RecKind): "bought_together" | "similar" | "personalized" | "trending" {
  return kind === "bought-together" ? "bought_together" : kind;
}

function titleFor(kind: RecKind): string {
  switch (kind) {
    case "bought-together": return "Kjøpt sammen";
    case "similar": return "Lignende produkter";
    case "personalized": return "Personlig for deg";
    case "trending": return "Trender nå";
  }
}

function formatPrice(minor: number | null): string {
  if (minor == null) return "";
  return `kr ${(minor / 100).toLocaleString("nb-NO", { minimumFractionDigits: 0 })}`;
}

export interface RecommendationBlockProps {
  kind: RecKind;
  /** Påkrevd for bought-together / similar / personalized; ignorert for trending. */
  productIdOrSlug?: string;
  limit?: number;
  title?: string;
  className?: string;
  testId?: string;
}

export function RecommendationBlock({
  kind,
  productIdOrSlug,
  limit = 6,
  title,
  className,
  testId,
}: RecommendationBlockProps) {
  const [items, setItems] = useState<RecItem[]>([]);
  const [meta, setMeta] = useState<{ experimentId: string | null; variantKey: string | null }>({ experimentId: null, variantKey: null });
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const { track } = useTracking();
  const impressionsLogged = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    setItems([]);
    impressionsLogged.current = false;
    // Personalized uten kilde-produkt → eget endpoint som rangerer kun på
    // kunde-/visitor-signaler. Med kilde-produkt rutes vi via product-rec-
    // endpointet slik at "kjøpt sammen"-vekt teller med.
    const url =
      kind === "trending"
        ? `${apiBase()}/recommendations/trending?limit=${limit}`
        : kind === "personalized" && !productIdOrSlug
          ? `${apiBase()}/recommendations/personalized?limit=${limit}`
          : `${apiBase()}/products/${encodeURIComponent(productIdOrSlug ?? "")}/recommendations?type=${kind}&limit=${limit}`;
    if (kind !== "trending" && kind !== "personalized" && !productIdOrSlug) {
      setState("empty");
      return;
    }
    fetch(url, { credentials: "include" })
      .then((r) => (r.ok ? r.json() as Promise<RecResponse> : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        if (cancelled) return;
        setItems(data.items ?? []);
        setMeta({ experimentId: data.experimentId ?? null, variantKey: data.variantKey ?? null });
        setState((data.items ?? []).length === 0 ? "empty" : "ready");
      })
      .catch(() => {
        if (cancelled) return;
        setState("error");
      });
    return () => { cancelled = true; };
  }, [kind, productIdOrSlug, limit]);

  // Logg impressions kun én gang per render-batch.
  useEffect(() => {
    if (state !== "ready" || impressionsLogged.current || items.length === 0) return;
    impressionsLogged.current = true;
    items.forEach((it, idx) => {
      track({
        eventName: "recommendation_impression",
        payload: {
          blockType: blockTypeOf(kind),
          sourceProductId: kind === "trending" ? null : (productIdOrSlug ?? null),
          productId: it.productId,
          position: idx,
          experimentId: meta.experimentId,
          variantKey: meta.variantKey,
          recSource: it.source,
        },
      }).catch(() => {});
    });
  }, [state, items, meta, kind, productIdOrSlug, track]);

  function handleClick(it: RecItem, idx: number) {
    track({
      eventName: "recommendation_click",
      payload: {
        blockType: blockTypeOf(kind),
        sourceProductId: kind === "trending" ? null : (productIdOrSlug ?? null),
        productId: it.productId,
        position: idx,
        experimentId: meta.experimentId,
        variantKey: meta.variantKey,
        recSource: it.source,
      },
    }).catch(() => {});
  }

  if (state === "loading" || state === "empty" || state === "error") {
    return null;
  }

  return (
    <section
      className={className}
      data-testid={testId ?? `recommendation-block-${kind}`}
      data-experiment-id={meta.experimentId ?? undefined}
      data-variant-key={meta.variantKey ?? undefined}
      style={{ marginTop: 24, marginBottom: 24 }}
    >
      <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }} data-testid={`text-rec-title-${kind}`}>
        {title ?? titleFor(kind)}
      </h3>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
          gap: 12,
        }}
        data-testid={`grid-rec-${kind}`}
      >
        {items.map((it, idx) => (
          <Link
            key={it.productId}
            href={`/produkt/${it.slug}`}
            data-testid={`link-rec-${kind}-${it.productId}`}
            onClick={() => handleClick(it, idx)}
            style={{ display: "block", textDecoration: "none", color: "inherit" }}
          >
            <div style={{
              aspectRatio: "1 / 1",
              background: "#f5f5f5",
              borderRadius: 6,
              overflow: "hidden",
              marginBottom: 6,
            }}>
              {it.imageUrl && (
                <img
                  src={it.imageUrl}
                  alt={it.name}
                  loading="lazy"
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              )}
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.3 }} data-testid={`text-rec-name-${it.productId}`}>
              {it.name}
            </div>
            <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }} data-testid={`text-rec-price-${it.productId}`}>
              {formatPrice(it.priceMinor)}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

export default RecommendationBlock;
