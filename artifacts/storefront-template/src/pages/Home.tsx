import { useEffect, useMemo, useState } from "react";
import { sdk } from "@/lib/sdk";
import { SegmentHero, DEFAULT_HERO_VARIANTS, type SegmentHeroVariants } from "@/components/SegmentHero";
import { useSegmentHero } from "@/hooks/useSegmentHero";
import type { Theme, ArticleSummary } from "@matrixcore/storefront-sdk";

// Task #746 — Message-match-render-laget. Leser UTM-parametere fra
// nåværende URL og matcher mot reglene som landings-byggeren persisterer
// (samme localStorage-nøkkel som MessageMatchSection bruker). Første
// regel som matcher alle ikke-tomme felter (case-insensitiv) vinner.
// Persistens flyttes til front-kontrakten i samme task-pipeline; inntil
// da deler builder og storefront den lokale nøkkelen så preview funker.
const MESSAGE_MATCH_STORAGE_KEY = "landings:messageMatch:v1";
type MatchRule = {
  id: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  heroOverride: string;
  ctaOverride: string;
};
function loadMatchRules(): MatchRule[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(MESSAGE_MATCH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((r): r is MatchRule => r && typeof r.id === "string");
  } catch {
    return [];
  }
}
function pickMatchedRule(rules: MatchRule[], search: string): MatchRule | null {
  const params = new URLSearchParams(search);
  const src = (params.get("utm_source") ?? "").toLowerCase();
  const med = (params.get("utm_medium") ?? "").toLowerCase();
  const cmp = (params.get("utm_campaign") ?? "").toLowerCase();
  for (const rule of rules) {
    if (rule.utmSource && rule.utmSource.toLowerCase() !== src) continue;
    if (rule.utmMedium && rule.utmMedium.toLowerCase() !== med) continue;
    if (rule.utmCampaign && rule.utmCampaign.toLowerCase() !== cmp) continue;
    if (!rule.utmSource && !rule.utmMedium && !rule.utmCampaign) continue;
    return rule;
  }
  return null;
}

export default function Home() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const segmentHero = useSegmentHero();

  const matchedRule = useMemo(() => {
    if (typeof window === "undefined") return null;
    return pickMatchedRule(loadMatchRules(), window.location.search);
  }, []);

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

  const variants: SegmentHeroVariants = segmentHero.data
    ? {
        anonymous: segmentHero.data.variants.anonymous,
        ...(segmentHero.data.variants.returning ? { returning: segmentHero.data.variants.returning } : {}),
        ...(segmentHero.data.variants.subscriber ? { subscriber: segmentHero.data.variants.subscriber } : {}),
      }
    : DEFAULT_HERO_VARIANTS;
  const forceSegment = segmentHero.data?.enabled === false ? "anonymous" : segmentHero.data?.segment;

  const heroOverride = matchedRule?.heroOverride?.trim() || null;
  const ctaLabel = matchedRule?.ctaOverride?.trim() || null;

  return (
    <div>
      {heroOverride ? (
        <h1
          style={{ color: theme.primaryColor ?? undefined }}
          data-testid="text-hero-title"
          data-match-rule={matchedRule?.id}
        >
          {heroOverride}
        </h1>
      ) : (
        <SegmentHero variants={variants} forceSegment={forceSegment} />
      )}
      <p style={{ color: theme.primaryColor ?? undefined }}>
        Storefront-template kjører for fronten <code>{theme.frontSlug}</code>.
      </p>
      {ctaLabel && (
        <button type="button" data-testid="button-hero-cta" style={{ padding: "10px 18px", borderRadius: 6, border: 0, background: theme.primaryColor ?? "#1c4f3a", color: "white", fontWeight: 600 }}>
          {ctaLabel}
        </button>
      )}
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
