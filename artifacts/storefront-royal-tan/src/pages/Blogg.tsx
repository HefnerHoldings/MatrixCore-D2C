import { useEffect, useState } from "react";
import { Link } from "wouter";
import { sdk } from "@/lib/sdk";
import type { ArticleSummary } from "@matrixcore/storefront-sdk";

export default function Blogg() {
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    sdk.listArticles(50)
      .then((r) => setArticles(r.articles))
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="rt-card">Laster artikler …</div>;
  if (error) return <div className="rt-error" data-testid="text-blogg-error">{error}</div>;

  return (
    <section data-testid="page-blogg">
      <h1>Blogg</h1>
      <p className="rt-muted">Tips, vitenskap og inspirasjon om naturlig brunfarge.</p>

      {articles.length === 0 ? (
        <p>Ingen artikler publisert ennå.</p>
      ) : (
        <div className="rt-grid">
          {articles.map((a) => (
            <Link key={a.id} href={`/blogg/${a.slug}`} className="rt-card" data-testid={`link-article-${a.id}`}>
              {a.featuredImageUrl && (
                <img src={a.featuredImageUrl} alt={a.featuredImageAlt ?? ""} style={{ width: "100%", borderRadius: 4 }} />
              )}
              <h3>{a.title}</h3>
              {a.excerpt && <p className="rt-muted">{a.excerpt}</p>}
              {a.publishedAt && (
                <p className="rt-muted" style={{ fontSize: "0.8rem" }}>
                  {new Date(a.publishedAt).toLocaleDateString("nb-NO")}
                </p>
              )}
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
