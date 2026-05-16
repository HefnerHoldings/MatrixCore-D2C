import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { sdk } from "@/lib/sdk";
import { SegmentHero, DEFAULT_HERO_VARIANTS, type SegmentHeroVariants } from "@/components/SegmentHero";
import { useSegmentHero } from "@/hooks/useSegmentHero";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { useAdminPreview } from "@/hooks/useAdminPreview";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";
import { RecommendationBlock } from "@/components/RecommendationBlock";
import { ProductStars } from "@/components/ProductStars";
import { useTracking } from "@/hooks/useTracking";
import type { Theme, ArticleSummary, Product } from "@matrixcore/storefront-sdk";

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
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const segmentHero = useSegmentHero();
  const adminPreview = useAdminPreview();
  // `track` er stabil (useCallback med [] deps) — vi kan trygt sende
  // den med i onClick uten at re-renders trigger duplikat-events.
  const { track } = useTracking();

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
    // Fremhevede produkter — feiler stille hvis endepunktet er av;
    // grid-en blir bare tom og resten av siden rendrer som før.
    sdk.listProducts()
      .then((p) => !cancelled && setProducts(p.products.slice(0, 6)))
      .catch(() => { /* ingen featured-grid hvis listen er utilgjengelig */ });
    return () => { cancelled = true; };
  }, []);

  if (error) return <div role="alert">Klarte ikke å laste fronten: {error}</div>;
  if (!theme) return <div>Laster …</div>;

  const normalizeVariant = (v: { title: string; body: string; ctaLabel: string; ctaHref: string; trust: string | null }) => ({
    ...v,
    trust: v.trust ?? undefined,
  });
  const variants: SegmentHeroVariants = segmentHero.data
    ? {
        anonymous: normalizeVariant(segmentHero.data.variants.anonymous),
        ...(segmentHero.data.variants.returning ? { returning: normalizeVariant(segmentHero.data.variants.returning) } : {}),
        ...(segmentHero.data.variants.subscriber ? { subscriber: normalizeVariant(segmentHero.data.variants.subscriber) } : {}),
      }
    : DEFAULT_HERO_VARIANTS;
  const forceSegment = segmentHero.data?.enabled === false ? "anonymous" : segmentHero.data?.segment;

  const heroOverride = matchedRule?.heroOverride?.trim() || null;
  const ctaLabel = matchedRule?.ctaOverride?.trim() || null;

  return (
    <DesignSlotsProvider surface="page:home">
    <div>
      <DesignSlot id="hero" label="Hero-banner" hint="Hovedbudskap øverst på siden — segment-aware når det er konfigurert.">
        {heroOverride ? (
          <h1
            style={{ color: theme.primaryColor ?? undefined }}
            data-testid="text-hero-title"
            data-match-rule={matchedRule?.id}
          >
            {heroOverride}
          </h1>
        ) : (
          <>
            {/* Når SDK-et returnerer `feature_disabled` for
                "segment_personalization" viser vi et FeatureOffBanner i
                admin-preview så pilot-redaktører ser at funksjonen er av
                — sluttkunder får fortsatt fallback-hero-en uten banner. */}
            {segmentHero.disabled && adminPreview && (
              <FeatureOffBanner feature="segment_personalization" />
            )}
            <SegmentHero variants={variants} forceSegment={forceSegment} />
          </>
        )}
        <p style={{ color: theme.primaryColor ?? undefined }}>
          Storefront-template kjører for fronten <code>{theme.frontSlug}</code>.
        </p>
        {ctaLabel && (
          <button type="button" data-testid="button-hero-cta" style={{ padding: "10px 18px", borderRadius: 6, border: 0, background: theme.primaryColor ?? "#1c4f3a", color: "white", fontWeight: 600 }}>
            {ctaLabel}
          </button>
        )}
      </DesignSlot>

      <DesignSlot id="usp-strip" label="USP-stripe" hint="3-5 fordeler (gratis frakt, fri retur, lokalt produsert)." />

      <DesignSlot id="featured-products" label="Fremhevede produkter" hint="3-6 produkter på fronten — manuelt eller AI-kuratert.">
        {products.length > 0 && (
          <ul
            data-testid="list-featured-products"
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
                  data-testid={`link-featured-product-${p.slug}`}
                  onClick={() => {
                    // product_click — én per klikk; navigasjonen til
                    // /produkt/:slug trigger deretter en page_view via
                    // TrackingRoot, så de to events har distinkte roller.
                    void track({
                      eventName: "product_click",
                      url: typeof window !== "undefined" ? window.location.pathname : null,
                      payload: {
                        productId: p.id,
                        productSlug: p.slug,
                        source: "home_featured",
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
                  <strong data-testid={`text-featured-product-name-${p.slug}`}>{p.name}</strong>
                  <div data-testid={`text-featured-product-price-${p.slug}`} style={{ fontSize: "0.85em", color: "#475569", marginTop: 4 }}>
                    {(p.priceMinor / 100).toFixed(2)} {p.currency}
                  </div>
                  {/* Task #1051 — Samme stjerne-blokk som på detalj-
                      siden. `product.rating` mangler når fronten ikke
                      har anmeldelser; da skipper vi blokken slik at
                      kortet ikke viser "0/5". */}
                  {p.rating && (
                    <ProductStars
                      average={p.rating.average}
                      count={p.rating.count}
                      size="sm"
                    />
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </DesignSlot>

      {/* Task #2499 — Trending-anbefalinger på Hjem (rullende 7d). Logger
          impressions + klikk med AB-variant så lift kan måles i admin. */}
      <DesignSlot id="trending-products" label="Trender nå" hint="Rullende 7 dagers bestselgere — automatisk fra purchase-events.">
        <RecommendationBlock kind="trending" limit={6} testId="recommendation-block-home-trending" />
      </DesignSlot>

      <DesignSlot id="latest-articles" label="Siste artikler" hint="Liste over nyeste innholds-artikler.">
        <h2>Siste artikler</h2>
        <ul>
          {articles.map((a) => (
            <li key={a.id}>{a.title}</li>
          ))}
          {articles.length === 0 && <li><em>Ingen artikler publisert ennå.</em></li>}
        </ul>
      </DesignSlot>

      <DesignSlot id="footer" label="Footer" hint="Lenker, kontakt-info, sosiale medier." />
    </div>
    </DesignSlotsProvider>
  );
}
