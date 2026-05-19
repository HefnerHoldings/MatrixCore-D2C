import { useEffect, useRef, useState } from "react";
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

  // Task #1514 — Scroll-engasjement-tracking. Speiler mønsteret fra
  // storefront-template/Article.tsx, men royal-tan har ingen useTracking-
  // hook — vi kaller `sdk.trackEvent` direkte (samme mønster som
  // Bestill.tsx). `view_article` fyrer én gang per artikkel-mount;
  // `view_article_scroll` fyrer på 50 % og 90 %, maksimalt én gang per
  // terskel per mount.
  const viewArticleSentForRef = useRef<string | null>(null);
  const scrollSentForRef = useRef<{ key: string; thresholds: Set<number> } | null>(null);

  useEffect(() => {
    if (!slug) return;
    setArticle(null);
    setError(null);
    sdk.getArticle(slug)
      .then(setArticle)
      .catch((e) => setError(String(e)));
  }, [slug]);

  useEffect(() => {
    if (!article || !slug) return;
    if (article.slug !== slug) return;
    const key = `${slug}|${article.id}`;
    if (viewArticleSentForRef.current === key) return;
    viewArticleSentForRef.current = key;
    void sdk.trackEvent({
      eventName: "view_article",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      payload: {
        articleId: article.id,
        articleSlug: article.slug,
      },
    }).catch(() => { /* tracking-feil skal aldri blokkere lesing */ });
  }, [article, slug]);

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
      if (scrollable <= 0) return -1;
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
          void sdk.trackEvent({
            eventName: "view_article_scroll",
            url: window.location.pathname,
            payload: {
              articleId: article!.id,
              articleSlug: article!.slug,
              threshold: t,
            },
          }).catch(() => { /* stille feil — beacon */ });
        }
      }
    }

    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check, { passive: true });
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [article, slug]);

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
      {article.paywall?.required && (
        <div
          className="rt-card"
          data-testid="card-article-paywall"
          style={{
            marginTop: 24,
            padding: 24,
            textAlign: "center",
            background: "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.04) 100%)",
            border: "1px solid #d4c4a8",
          }}
        >
          <h2 style={{ marginTop: 0 }} data-testid="text-paywall-title">
            Resten er for medlemmer
          </h2>
          <p style={{ marginBottom: 16 }} data-testid="text-paywall-message">
            {article.paywall.authenticated
              ? "Du må oppgradere medlemskapet ditt for å lese resten av denne artikkelen."
              : "Logg inn eller bli medlem for å lese hele artikkelen."}
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            <Link href="/medlemskap" className="rt-button" data-testid="link-paywall-membership">
              {article.paywall.authenticated ? "Se medlemskap" : "Bli medlem"}
            </Link>
            {!article.paywall.authenticated && (
              <Link href="/min-side" className="rt-button rt-button-secondary" data-testid="link-paywall-login">
                Logg inn
              </Link>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
