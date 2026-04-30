import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { sdk } from "@/lib/sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import {
  isFeatureDisabled,
  type FrontCapabilities,
  type Product as ProductT,
  type ReviewListResponse,
} from "@matrixcore/storefront-sdk";

export default function Product() {
  const [, params] = useRoute<{ slug: string }>("/produkt/:slug");
  const slug = params?.slug;
  const [product, setProduct] = useState<ProductT | null>(null);
  const [reviews, setReviews] = useState<ReviewListResponse | "disabled" | null>(null);
  const [caps, setCaps] = useState<FrontCapabilities | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    sdk.getProduct(slug).then((p) => !cancelled && setProduct(p)).catch((e) => !cancelled && setError(String(e)));
    // Task #537 — hent capabilities for å få butikk-spesifikke
    // disabled-meldinger. Defensiv typeof-sjekk så testene kan mocke en
    // sdk uten getCapabilities; UI faller tilbake til default-tekst.
    if (typeof (sdk as { getCapabilities?: () => Promise<FrontCapabilities> }).getCapabilities === "function") {
      (sdk as { getCapabilities: () => Promise<FrontCapabilities> })
        .getCapabilities()
        .then((c) => !cancelled && setCaps(c))
        .catch((e) => !cancelled && console.warn("capabilities failed", e));
    }
    sdk.listReviews()
      .then((r) => !cancelled && setReviews(r))
      .catch((e) => {
        if (cancelled) return;
        if (isFeatureDisabled(e, "reviews")) {
          setReviews("disabled");
        } else {
          console.warn("reviews failed", e);
        }
      });
    return () => { cancelled = true; };
  }, [slug]);

  if (error) return <div data-testid="text-product-error">Fant ikke produktet ({error}).</div>;
  if (!product) return <div data-testid="text-product-loading">Laster …</div>;

  // Task #537 — bruk butikkens egen melding hvis admin har satt en, ellers
  // default-banner. Trim for å beskytte mot tomme-streng-overrides.
  const reviewsCustomMessage = caps?.disabledMessages?.reviews?.trim() || undefined;
  const aiRecsCustomMessage = caps?.disabledMessages?.ai_recommendations?.trim() || undefined;

  return (
    <article>
      <h1 data-testid="text-product-name">{product.name}</h1>
      <p data-testid="text-product-description">{product.shortDescription}</p>
      <p><strong data-testid="text-product-price">{(product.priceMinor / 100).toFixed(2)} {product.currency}</strong></p>

      <h2>Anmeldelser</h2>
      {reviews === "disabled" && (
        <FeatureOffBanner feature="reviews" title={reviewsCustomMessage} />
      )}
      {reviews && reviews !== "disabled" && (
        reviews.reviews.length === 0
          ? <p data-testid="text-reviews-empty">Ingen anmeldelser ennå.</p>
          : <ul data-testid="list-reviews">{reviews.reviews.map((r) => <li key={r.id} data-testid={`item-review-${r.id}`}>{r.rating}/5 — {r.body}</li>)}</ul>
      )}

      <h2>Anbefalt for deg</h2>
      {caps && caps.features.ai_recommendations === false
        ? <FeatureOffBanner feature="ai_recommendations" title={aiRecsCustomMessage} />
        : <p data-testid="text-recommendations-placeholder"><em>Personaliserte produktanbefalinger kommer her.</em></p>}
    </article>
  );
}
