import { useEffect, useState } from "react";
import { useRoute, Link } from "wouter";
import { sdk } from "@/lib/sdk";
import type { Article as ArticleT } from "@matrixcore/storefront-sdk";

export default function Article() {
  // Støtter både /blogg/:slug og /artikkel/:slug — wouter gir tom params hvis
  // mønstret ikke matcher, så vi prøver begge.
  const [, p1] = useRoute<{ slug: string }>("/blogg/:slug");
  const [, p2] = useRoute<{ slug: string }>("/artikkel/:slug");
  const slug = p1?.slug ?? p2?.slug;

  const [article, setArticle] = useState<ArticleT | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    setArticle(null);
    setError(null);
    sdk.getArticle(slug)
      .then(setArticle)
      .catch((e) => setError(String(e)));
  }, [slug]);

  if (error) {
    return (
      <div data-testid="text-article-error">
        <div className="rt-error">Fant ikke artikkelen.</div>
        <Link href="/blogg" className="rt-button rt-button-secondary">Tilbake til bloggen</Link>
      </div>
    );
  }
  if (!article) return <div className="rt-card">Laster …</div>;

  return (
    <article className="rt-article-prose" data-testid="page-article">
      {article.featuredImageUrl && (
        <img src={article.featuredImageUrl} alt={article.featuredImageAlt ?? ""} />
      )}
      <h1>{article.title}</h1>
      {article.publishedAt && (
        <p className="rt-muted" style={{ fontSize: "0.85rem" }}>
          Publisert {new Date(article.publishedAt).toLocaleDateString("nb-NO")}
          {article.category && (
            <> &middot; <Link href={`/kategori/${article.category.slug}`}>{article.category.name}</Link></>
          )}
        </p>
      )}
      <div dangerouslySetInnerHTML={{ __html: article.contentHtml }} />
    </article>
  );
}
