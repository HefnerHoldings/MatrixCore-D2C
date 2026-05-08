// Task #888 — Artikkel-side med CTA-er til produkter som er nevnt
// i artikkelen. Klikk på en CTA fyrer `product_click` med
// `source: "article_cta"` slik at attribusjons-funnel-en knytter
// trafikk fra innholds-artikler til produktsiden.
//
// Task #1514 — Scroll-engasjement per artikkel. Vi speiler mønsteret
// fra `Product.tsx`: `view_article` fyrer én gang per artikkel-mount
// når artikkelen er lastet, og `view_article_scroll` fyrer på 50 % og
// 90 % scroll-dybde, maksimalt én gang per terskel per mount. Slik kan
// innholds-teamet rangere artikler etter "lese-fullføring" og
// prioritere oppdatering av artikler som mister leseren tidlig.

import { useEffect, useRef, useState } from "react";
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

  // Task #1514 — Gates `view_article` til én gang per artikkel-mount,
  // og `view_article_scroll`-terskler til én gang per mount per terskel.
  // Refene gates på `${slug}|${article.id}` så navigasjon til en ny
  // artikkel (samme komponent-instans) gir friske terskler/event.
  const viewArticleSentForRef = useRef<string | null>(null);
  const scrollSentForRef = useRef<{ key: string; thresholds: Set<number> } | null>(null);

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

  // view_article — fyrer én gang per artikkel-side-mount så snart
  // artikkelen er lastet. Guard på `${slug}|${article.id}` så re-render
  // ikke duplikerer kallet, og vi krever `article.slug === slug` for å
  // unngå at en mellom-render under route-bytte fyrer event med utdatert
  // payload.
  useEffect(() => {
    if (!article || !slug) return;
    if (article.slug !== slug) return;
    const key = `${slug}|${article.id}`;
    if (viewArticleSentForRef.current === key) return;
    viewArticleSentForRef.current = key;
    void track({
      eventName: "view_article",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      payload: {
        articleId: article.id,
        articleSlug: article.slug,
      },
    });
  }, [article, slug, track]);

  // view_article_scroll — setter opp en scroll-listener når artikkelen
  // er lastet og fyrer på 50 % og 90 % scroll-dybde. Hver terskel fyres
  // maksimalt én gang per mount; navigasjon til en annen artikkel
  // gir nye, ferske terskler. `useTracking` håndterer
  // tracking_pixels-feature-gaten — er den slått av blir alle videre
  // kall no-ops.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!article || !slug) return;
    if (article.slug !== slug) return;
    const key = `${slug}|${article.id}`;
    if (scrollSentForRef.current?.key !== key) {
      scrollSentForRef.current = { key, thresholds: new Set() };
    }

    const thresholds = [50, 90] as const;

    function computeDepthPct(): number {
      const doc = document.documentElement;
      const body = document.body;
      const scrollTop = window.scrollY || doc.scrollTop || body.scrollTop || 0;
      const viewport = window.innerHeight || doc.clientHeight || 0;
      const fullHeight = Math.max(
        doc.scrollHeight,
        body.scrollHeight,
        doc.offsetHeight,
        body.offsetHeight,
      );
      const scrollable = Math.max(fullHeight - viewport, 0);
      if (scrollable <= 0) {
        // Siden er kortere enn viewporten — det er ingen reell scroll-
        // interaksjon å spore. Returnerer -1 så vi ikke logger kunstige
        // 100 %-events; data-teamet vil ikke at "korte sider" skal se
        // ut som "engasjert leser".
        return -1;
      }
      const pct = ((scrollTop + viewport) / fullHeight) * 100;
      return Math.min(100, Math.max(0, pct));
    }

    function check() {
      const state = scrollSentForRef.current;
      if (!state || state.key !== key) return;
      const depth = computeDepthPct();
      for (const t of thresholds) {
        if (depth >= t && !state.thresholds.has(t)) {
          state.thresholds.add(t);
          void track({
            eventName: "view_article_scroll",
            url: window.location.pathname,
            payload: {
              articleId: article!.id,
              articleSlug: article!.slug,
              threshold: t,
            },
          });
        }
      }
    }

    // Vi sjekker IKKE ved mount — `view_article_scroll` skal måle reell
    // scroll-engasjement, ikke bare det at sida ble lastet (der har vi
    // allerede `view_article`). Første reelle scroll/resize utløser
    // sjekk og terskel-fyring.
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check, { passive: true });
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [article, slug, track]);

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
