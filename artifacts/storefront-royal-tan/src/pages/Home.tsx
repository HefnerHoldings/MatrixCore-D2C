import { useEffect, useState } from "react";
import { Link } from "wouter";
import { sdk } from "@/lib/sdk";
import type { Theme, ArticleSummary, Product } from "@matrixcore/storefront-sdk";

export default function Home() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);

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
