import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import type { Theme, ArticleSummary } from "@matrixcore/storefront-sdk";

export default function Home() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([sdk.getTheme(), sdk.listArticles(8)])
      .then(([t, a]) => {
        if (cancelled) return;
        setTheme(t);
        setArticles(a.articles);
      })
      .catch((e) => !cancelled && setError(String(e)));
    return () => { cancelled = true; };
  }, []);

  if (error) return <div role="alert">Klarte ikke å laste fronten: {error}</div>;
  if (!theme) return <div>Laster …</div>;

  return (
    <div>
      <h1 style={{ color: theme.primaryColor ?? undefined }}>{theme.frontName}</h1>
      <p>Storefront-template kjører for fronten <code>{theme.frontSlug}</code>.</p>
      <h2>Siste artikler</h2>
      <ul>
        {articles.map((a) => (
          <li key={a.id}>{a.title}</li>
        ))}
        {articles.length === 0 && <li><em>Ingen artikler publisert ennå.</em></li>}
      </ul>
    </div>
  );
}
