import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { sdk } from "@/lib/sdk";
import { FeatureDisabledError, type Product as ProductT, type ReviewListResponse } from "@matrixcore/storefront-sdk";

export default function Product() {
  const [, params] = useRoute<{ slug: string }>("/produkt/:slug");
  const slug = params?.slug;
  const [product, setProduct] = useState<ProductT | null>(null);
  const [reviews, setReviews] = useState<ReviewListResponse | "disabled" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    sdk.getProduct(slug).then((p) => !cancelled && setProduct(p)).catch((e) => !cancelled && setError(String(e)));
    sdk.listReviews()
      .then((r) => !cancelled && setReviews(r))
      .catch((e) => {
        if (e instanceof FeatureDisabledError) setReviews("disabled");
        else if (!cancelled) console.warn("reviews failed", e);
      });
    return () => { cancelled = true; };
  }, [slug]);

  if (error) return <div>Fant ikke produktet ({error}).</div>;
  if (!product) return <div>Laster …</div>;

  return (
    <article>
      <h1>{product.name}</h1>
      <p>{product.shortDescription}</p>
      <p><strong>{(product.priceMinor / 100).toFixed(2)} {product.currency}</strong></p>
      <h2>Anmeldelser</h2>
      {reviews === "disabled" && <p><em>Anmeldelser er deaktivert for denne fronten.</em></p>}
      {reviews && reviews !== "disabled" && (
        reviews.reviews.length === 0
          ? <p>Ingen anmeldelser ennå.</p>
          : <ul>{reviews.reviews.map((r) => <li key={r.id}>{r.rating}/5 — {r.body}</li>)}</ul>
      )}
    </article>
  );
}
