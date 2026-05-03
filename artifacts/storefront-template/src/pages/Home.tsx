import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import { SegmentHero, DEFAULT_HERO_VARIANTS, type SegmentHeroVariants } from "@/components/SegmentHero";
import { useSegmentHero } from "@/hooks/useSegmentHero";
import type { Theme, ArticleSummary } from "@matrixcore/storefront-sdk";

export default function Home() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const segmentHero = useSegmentHero();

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

  // Server-side klassifisert segment + admin-persistente
  // varianter. Hvis admin har slått av segment_personalization, eller
  // ingen variant er konfigurert ennå, faller vi tilbake til template-
  // ens DEFAULT_HERO_VARIANTS så fronten aldri står tom.
  const variants: SegmentHeroVariants = segmentHero.data
    ? {
        anonymous: segmentHero.data.variants.anonymous,
        ...(segmentHero.data.variants.returning ? { returning: segmentHero.data.variants.returning } : {}),
        ...(segmentHero.data.variants.subscriber ? { subscriber: segmentHero.data.variants.subscriber } : {}),
      }
    : DEFAULT_HERO_VARIANTS;
  const forceSegment = segmentHero.data?.enabled === false ? "anonymous" : segmentHero.data?.segment;

  return (
    <div>
      <SegmentHero variants={variants} forceSegment={forceSegment} />
      <p style={{ color: theme.primaryColor ?? undefined }}>
        Storefront-template kjører for fronten <code>{theme.frontSlug}</code>.
      </p>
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
