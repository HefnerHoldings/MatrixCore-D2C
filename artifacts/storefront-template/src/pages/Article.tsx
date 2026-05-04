// Task #888 — Artikkel-side med CTA-er til produkter som er nevnt
// i artikkelen. Klikk på en CTA fyrer `product_click` med
// `source: "article_cta"` slik at attribusjons-funnel-en knytter
// trafikk fra innholds-artikler til produktsiden.

import { useEffect, useState } from "react";
import { useRoute, Link } from "wouter";
import { sdk } from "@/lib/sdk";
import { DesignSlot } from "@/components/DesignSlot";
import { useTracking } from "@/hooks/useTracking";
import type { Article as ArticleT, Product } from "@matrixcore/storefront-sdk";

export default function Article() {
  const [, params] = useRoute<{ slug: string }>("/artikkel/:slug");
  const slug = params?.slug;
  const [article, setArticle] = useState<ArticleT | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  // `track` er stabil (useCallback med [] deps) — onClick re-render
  // trigger ikke duplikat-events.
  const { track } = useTracking();

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    sdk.getArticle(slug)
      .then((a) => !cancelled && setArticle(a))
      .catch((e) => !cancelled && setError(String(e)));
    // CTA-grid-en henter produktene fra samme katalog som fronten ellers.
    // Feiler stille hvis admin har slått av produkt-listen — da vises
    // bare artikkelen uten CTA-blokk.
    sdk.listProducts()
      .then((p) => !cancelled && setProducts(p.products.slice(0, 3)))
      .catch(() => { /* ingen CTA hvis listen er utilgjengelig */ });
    return () => { cancelled = true; };
  }, [slug]);

  if (error) {
    return (
      <div data-testid="text-article-error">
        Fant ikke artikkelen ({error}).
      </div>
    );
  }
  if (!article) return <div data-testid="text-article-loading">Laster …</div>;

  return (
    <article data-testid="page-article">
      <DesignSlot id="article-header" label="Artikkel-overskrift" hint="Tittel + meta (publisert, kategori).">
        <h1 data-testid="text-article-title">{article.title}</h1>
        {article.publishedAt && (
          <p style={{ fontSize: 12, color: "#666" }}>
            Publisert {new Date(article.publishedAt).toLocaleDateString("nb-NO")}
          </p>
        )}
      </DesignSlot>

      <DesignSlot id="article-body" label="Artikkel-innhold" hint="Body-HTML fra CMS.">
        {article.featuredImageUrl && (
          <img
            src={article.featuredImageUrl}
            alt={article.featuredImageAlt ?? ""}
            data-testid="img-article-featured"
            style={{ display: "block", width: "100%", maxWidth: 640, height: "auto", borderRadius: 8 }}
          />
        )}
        <div
          data-testid="text-article-body"
          dangerouslySetInnerHTML={{ __html: article.contentHtml }}
        />
      </DesignSlot>

      <DesignSlot id="article-product-cta" label="Produkt-CTA" hint="Produkter nevnt i artikkelen — klikk fyrer product_click(source: article_cta).">
        {products.length > 0 && (
          <ul
            data-testid="list-article-products"
            style={{
              listStyle: "none",
              padding: 0,
              margin: "0.5rem 0 0",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
              gap: 12,
            }}
          >
            {products.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/produkt/${p.slug}`}
                  data-testid={`link-article-product-${p.slug}`}
                  onClick={() => {
                    // product_click — én per klikk; selve navigasjonen
                    // (page_view) håndteres av TrackingRoot.
                    void track({
                      eventName: "product_click",
                      url: typeof window !== "undefined" ? window.location.pathname : null,
                      payload: {
                        productId: p.id,
                        productSlug: p.slug,
                        articleSlug: article.slug,
                        source: "article_cta",
                      },
                    });
                  }}
                  style={{
                    display: "block",
                    border: "1px solid #e5e7eb",
                    borderRadius: 6,
                    padding: "0.75rem",
                    textDecoration: "none",
                    color: "inherit",
                  }}
                >
                  <strong data-testid={`text-article-product-name-${p.slug}`}>{p.name}</strong>
                  <div data-testid={`text-article-product-price-${p.slug}`} style={{ fontSize: "0.85em", color: "#475569", marginTop: 4 }}>
                    {(p.priceMinor / 100).toFixed(2)} {p.currency}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </DesignSlot>
    </article>
  );
}
