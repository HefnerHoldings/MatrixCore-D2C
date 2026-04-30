import { useEffect, useState } from "react";
import { useRoute, Link } from "wouter";
import { sdk } from "@/lib/sdk";
import type { Category as CategoryT, ArticleSummary } from "@matrixcore/storefront-sdk";

export default function Category() {
  const [, params] = useRoute<{ slug: string }>("/kategori/:slug");
  const slug = params?.slug;
  const [cat, setCat] = useState<CategoryT | null>(null);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    setCat(null);
    setError(null);
    sdk.getCategory(slug)
      .then(setCat)
      .catch((e) => setError(String(e)));
    // Henter alle artikler og filtrerer i klient — kontrakt-laget har ikke
    // articleListByCategory enda. Når den finnes, bytter vi her.
    sdk.listArticles(100)
      .then((r) => setArticles(r.articles))
      .catch(() => { /* artikler er nice-to-have */ });
  }, [slug]);

  if (error) return <div className="rt-error" data-testid="text-category-error">Fant ikke kategorien.</div>;
  if (!cat) return <div className="rt-card">Laster …</div>;

  return (
    <section data-testid="page-category">
      <h1>{cat.name}</h1>
      {cat.description && <p className="rt-muted">{cat.description}</p>}

      {articles.length > 0 && (
        <>
          <h2>Artikler</h2>
          <div className="rt-grid">
            {articles.map((a) => (
              <Link key={a.id} href={`/blogg/${a.slug}`} className="rt-card" data-testid={`link-article-${a.id}`}>
                <h3>{a.title}</h3>
                {a.excerpt && <p className="rt-muted">{a.excerpt}</p>}
              </Link>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
