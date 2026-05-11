import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import type { Theme, ArticleSummary, Product, TrendingSearchResponse } from "@matrixcore/storefront-sdk";

export default function Home() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [trending, setTrending] = useState<TrendingSearchResponse["queries"]>([]);
  const [error, setError] = useState<string | null>(null);
  const [, navigate] = useLocation();

  useEffect(() => {
    let cancelled = false;
    Promise.all([sdk.getTheme(), sdk.listArticles(6), sdk.listProducts()])
      .then(([t, a, p]) => {
        if (cancelled) return;
        setTheme(t);
        setArticles(a.articles);
        setProducts(p.products);
      })
      .catch((e) => !cancelled && setError(String(e)));
    // Task #2057 — Trending nå-widget over folden. Egen kjede så
    // hovedlasten ikke blokkeres av en evt. trending-feil.
    sdk.fetchTrending({ limit: 5 })
      .then((r) => { if (!cancelled) setTrending(r.queries); })
      .catch(() => { /* nice-to-have */ });
    return () => { cancelled = true; };
  }, []);

  if (error) return <div className="rt-error" data-testid="text-home-error">Klarte ikke å laste fronten: {error}</div>;
  if (!theme) return <div className="rt-card">Laster …</div>;

  return (
    <div data-testid="page-home">
      <section className="rt-hero">
        <h1 style={{ color: theme.primaryColor ?? undefined }} data-testid="text-hero-title">{theme.frontName}</h1>
        <p>Norges naturlige selvbruning. Utviklet av kjemikere, sertifisert COSMOS, brukt av tusenvis.</p>
        <Link href="/bestill" className="rt-button" data-testid="link-bestill-hero">Bestill nå</Link>
      </section>

      {/* Task #2057 — Trending nå-widget over folden. Klikk navigerer
          til /sok?q=… og fyrer `search_performed` med
          `source: "trending"` så vi kan måle effekten i SS-4-rapporten. */}
      {trending.length > 0 && (
        <section data-testid="region-home-trending" style={{ margin: "16px 0" }}>
          <p className="rt-muted" style={{ margin: "0 0 6px", fontSize: 13 }}>Trending nå</p>
          <ul
            data-testid="list-home-trending"
            style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexWrap: "wrap", gap: 8 }}
          >
            {trending.map((tq) => (
              <li key={tq.query}>
                <button
                  type="button"
                  data-testid={`button-home-trending-${tq.query}`}
                  onClick={() => {
                    void sdk.trackEvent({
                      eventName: "search_performed",
                      url: typeof window !== "undefined" ? window.location.pathname : null,
                      payload: { query: tq.query, source: "trending" },
                    }).catch(() => undefined);
                    navigate(`/sok?q=${encodeURIComponent(tq.query)}`);
                  }}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 999,
                    border: "1px solid #d8c8a8",
                    background: "#fdf8ef",
                    color: "#3f2a16",
                    fontSize: 13,
                    cursor: "pointer",
                  }}
                >
                  {tq.query}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>Våre produkter</h2>
        {products.length === 0 ? (
          <p className="rt-muted">Ingen produkter publisert ennå.</p>
        ) : (
          <div className="rt-grid">
            {products.map((p) => (
              <article key={p.id} className="rt-card" data-testid={`card-product-${p.id}`}>
                {p.imageUrl && <img src={p.imageUrl} alt={p.imageAlt ?? p.name} style={{ width: "100%", borderRadius: 4 }} />}
                <h3>{p.name}</h3>
                {p.shortDescription && <p className="rt-muted">{p.shortDescription}</p>}
                <p style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong>{(p.priceMinor / 100).toFixed(0)} {p.currency}</strong>
                  {p.comparePriceMinor != null && p.comparePriceMinor > p.priceMinor && (
                    <span
                      data-testid={`text-product-compare-price-${p.id}`}
                      style={{ color: "#8a7a64", textDecoration: "line-through", fontSize: "0.9em" }}
                    >
                      {(p.comparePriceMinor / 100).toFixed(0)} {p.currency}
                    </span>
                  )}
                  {/* Task #1952 — "Din avtalepris"-badge når serveren har
                      overstyrt prisen via kundens tildelte prisliste. */}
                  {p.priceSource?.kind === "price_list" && (
                    <span
                      data-testid={`badge-product-price-list-${p.id}`}
                      title={`Prisliste: ${p.priceSource.priceListName}`}
                      style={{ fontSize: "0.72em", fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: "#3f2a16", color: "#f5e9d6" }}
                    >
                      Din avtalepris
                    </span>
                  )}
                </p>
                <Link href={`/bestill?produkt=${p.slug}`} className="rt-button" data-testid={`link-bestill-${p.id}`}>Bestill</Link>
              </article>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2>Siste fra bloggen</h2>
        {articles.length === 0 ? (
          <p className="rt-muted">Ingen artikler publisert ennå.</p>
        ) : (
          <div className="rt-grid">
            {articles.map((a) => (
              <Link key={a.id} href={`/blogg/${a.slug}`} className="rt-card" data-testid={`link-article-${a.id}`}>
                {a.featuredImageUrl && <img src={a.featuredImageUrl} alt={a.featuredImageAlt ?? ""} style={{ width: "100%", borderRadius: 4 }} />}
                <h3>{a.title}</h3>
                {a.excerpt && <p className="rt-muted">{a.excerpt}</p>}
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
