import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { useRoute, useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { BundleBlock, type BundleViewModel } from "@/components/BundleBlock";
import { CurrencyPill } from "@/components/CurrencyPill";
import { RatesFreshness } from "@/components/RatesFreshness";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";
import { ProductStars } from "@/components/ProductStars";
import { RecommendationBlock } from "@/components/RecommendationBlock";
import { TryOnModal } from "@/components/TryOnModal";
import VideoReviews from "@/components/VideoReviews";
import { useAdminPreview } from "@/hooks/useAdminPreview";
import { useBundles } from "@/hooks/useBundles";
import { useTracking } from "@/hooks/useTracking";
import { addBundleToCart, addProductToCart } from "@/lib/cart";
import { useI18n } from "@/lib/i18n";
import {
  isFeatureDisabled,
  type FrontCapabilities,
  type Product as ProductT,
  type ReviewListResponse,
} from "@matrixcore/storefront-sdk";

export default function Product() {
  const [, params] = useRoute<{ slug: string }>("/produkt/:slug");
  const slug = params?.slug;
  const [product, setProduct] = useState<ProductT | null>(null);
  const [reviews, setReviews] = useState<ReviewListResponse | "disabled" | null>(null);
  const [caps, setCaps] = useState<FrontCapabilities | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tryOnOpen, setTryOnOpen] = useState(false);
  // Task #899 — index inn i `product.gallery` for hovedbildet. Resettes
  // når produkt-slug skifter slik at vi alltid starter på primær-bildet.
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [, setLocation] = useLocation();
  const { track } = useTracking();
  const adminPreview = useAdminPreview();
  const { formatPrice } = useI18n();
  // Task #887 — view_item skal fyre én gang per produkt-side-mount når
  // produktet er lastet. Vi gater på `${slug}|${productId}` slik at
  // re-render ikke duplikerer kallet, men en faktisk navigasjon til et
  // annet produkt (samme komponent-instans, ny slug) sender et nytt
  // event. `useTracking` håndterer tracking_pixels-feature-gaten.
  const viewItemSentForRef = useRef<string | null>(null);
  // Task #921 — scroll-depth-tracking. Fyrer `view_item_scroll` på 50%
  // og 90% av produkt-siden, maksimalt én gang per terskel per
  // produkt-mount. Refen holder hvilke terskler som er fyrt for
  // gjeldende `${slug}|${productId}`-nøkkel; den nullstilles når
  // produktet (eller slug) bytter slik at neste produkt får friske
  // terskler. Vi gater på samme nøkkel som `view_item` for å unngå at
  // en mellom-render under route-bytte sender event med utdatert
  // payload.
  const scrollSentForRef = useRef<{ key: string; thresholds: Set<number> } | null>(null);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setActiveImageIdx(0);
    sdk.getProduct(slug).then((p) => !cancelled && setProduct(p)).catch((e) => !cancelled && setError(String(e)));
    if (typeof (sdk as { getCapabilities?: () => Promise<FrontCapabilities> }).getCapabilities === "function") {
      (sdk as { getCapabilities: () => Promise<FrontCapabilities> })
        .getCapabilities()
        .then((c) => !cancelled && setCaps(c))
        .catch((e) => !cancelled && console.warn("capabilities failed", e));
    }
    sdk.listReviews()
      .then((r) => !cancelled && setReviews(r))
      .catch((e) => {
        if (cancelled) return;
        if (isFeatureDisabled(e, "reviews")) {
          setReviews("disabled");
        } else {
          console.warn("reviews failed", e);
        }
      });
    return () => { cancelled = true; };
  }, [slug]);

  // view_item — fyrer én gang per produkt-side-mount, så snart produktet
  // er lastet. Guard på `${slug}|${product.id}` så re-render ikke
  // duplikerer kallet, samtidig som faktisk produktbytte (samme komponent
  // re-brukt med ny slug) sender et nytt event. Vi krever også at
  // `product.slug === slug` for å unngå at en mellom-render under
  // route-bytte (ny slug, men `product` peker fortsatt på forrige
  // produkt) fyrer et event med utdatert payload.
  useEffect(() => {
    if (!product || !slug) return;
    if (product.slug !== slug) return;
    const key = `${slug}|${product.id}`;
    if (viewItemSentForRef.current === key) return;
    viewItemSentForRef.current = key;
    void track({
      eventName: "view_item",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      valueMinor: product.priceMinor,
      currency: product.currency,
      payload: {
        productId: product.id,
        productSlug: product.slug,
      },
    });
  }, [product, slug, track]);

  // Task #921 — scroll-depth-tracking. Setter opp en scroll-listener
  // når produktet er lastet og fyrer `view_item_scroll` på 50% og 90%
  // av side-høyden. Hver terskel fyres maksimalt én gang per
  // produkt-mount; navigasjon til et annet produkt (samme
  // komponent-instans) gir nye, ferske terskler. `useTracking`
  // håndterer tracking_pixels-feature-gaten — er den slått av blir
  // alle videre kall no-ops.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!product || !slug) return;
    if (product.slug !== slug) return;
    const key = `${slug}|${product.id}`;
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
      if (scrollable <= 0) {
        // Siden er kortere enn viewporten — det er ingen reell
        // scroll-interaksjon å spore, så vi returnerer -1 for å
        // markere "ikke målbar". Data-teamet vil ikke ha kunstige
        // 100%-events som skiller "engasjert leser" fra "korte sider".
        return -1;
      }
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
          void track({
            eventName: "view_item_scroll",
            url: window.location.pathname,
            valueMinor: product!.priceMinor,
            currency: product!.currency,
            payload: {
              productId: product!.id,
              productSlug: product!.slug,
              threshold: t,
            },
          });
        }
      }
    }

    // Vi sjekker IKKE ved mount — `view_item_scroll` skal måle reell
    // scroll-engasjement, ikke bare det at sida ble lastet (der har
    // vi allerede `view_item`). Første reelle scroll/resize utløser
    // sjekk og terskel-fyring.
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check, { passive: true });
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [product, slug, track]);

  if (error) return <div data-testid="text-product-error">Fant ikke produktet ({error}).</div>;
  if (!product) return <div data-testid="text-product-loading">Laster …</div>;

  const reviewsCustomMessage = caps?.disabledMessages?.reviews?.trim() || undefined;
  const aiRecsCustomMessage = caps?.disabledMessages?.ai_recommendations?.trim() || undefined;
  // Task #574 — under-tekst-overstyring; faller tilbake til default-fallback
  // i FeatureOffBanner når undefined.
  const reviewsCustomDescription =
    caps?.disabledDescriptions?.reviews?.trim() || undefined;
  const aiRecsCustomDescription =
    caps?.disabledDescriptions?.ai_recommendations?.trim() || undefined;

  // Task #746 — Express-betaling. Vises kun når fronten har en
  // betalings-policy som ikke er "kun faktura". Capabilities-flagget
  // `invoice_only` settes av admin når fronten kun kan ta imot faktura
  // (f.eks. B2B-fronter); da skal vi falle tilbake til skjema-flyten.
  // `express_checkout=false` lar admin også slå av eksplisitt.
  const expressEnabled =
    caps != null &&
    caps.features.express_checkout !== false &&
    caps.features.invoice_only !== true;

  // Task #971 — Abonnement-vs-engangs-veksler. Default er "engangskjøp"
  // slik at en ukjent capabilities-respons (f.eks. mens den henter)
  // aldri ender opp med å sende en uønsket recurring-linje til kurven.
  // Velgeren skjules helt når fronten har slått av "subscriptions",
  // samme caps-mønster som `expressEnabled`/AI-recs lenger ned.
  const subscriptionsEnabled = caps?.features.subscriptions !== false;

  return (
    <DesignSlotsProvider surface="page:product">
    <article>
      <DesignSlot id="product-gallery" label="Produkt-galleri" hint="Bilder/video-galleri øverst på siden.">
        <ProductGallery
          product={product}
          activeIdx={activeImageIdx}
          onSelectIdx={setActiveImageIdx}
        />
      </DesignSlot>

      <DesignSlot id="product-summary" label="Produkt-sammendrag" hint="Navn, kort beskrivelse, pris og hovedhandling.">
        <h1 data-testid="text-product-name">{product.name}</h1>
        <p data-testid="text-product-description">{product.shortDescription}</p>
        <p style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <strong data-testid="text-product-price">{formatPrice(product.priceMinor, product.currency)}</strong>
          {/* Task #1952 — Når serveren har overstyrt prisen via en
              kunde-tildelt prisliste (`priceSource.kind === "price_list"`)
              viser vi over-streket base-pris og et tydelig
              "Din avtalepris"-badge i stedet for et generisk salgsmerke.
              Compare-pris kan også være satt for vanlige kampanjer; i
              det tilfellet rendrer vi kun strek-over-prisen uten badge. */}
          {product.comparePriceMinor != null && product.comparePriceMinor > product.priceMinor && (
            <span
              data-testid="text-product-compare-price"
              style={{ color: "#64748b", textDecoration: "line-through", fontSize: "0.9em" }}
            >
              {formatPrice(product.comparePriceMinor, product.currency)}
            </span>
          )}
          {product.priceSource?.kind === "price_list" && (
            <span
              data-testid="badge-product-price-list"
              title={`Pris: ${product.priceSource.priceListName ?? ""}`}
              style={{
                fontSize: "0.78em",
                fontWeight: 600,
                padding: "2px 8px",
                borderRadius: 999,
                background: "#0f172a",
                color: "#f8fafc",
                letterSpacing: 0.2,
              }}
            >
              Din avtalepris
            </span>
          )}
          {/* Task #919 — diskret valuta-pille rett ved pris-elementet
              som åpner samme picker som headeren/kassen. Skjult når
              fronten kun støtter én valuta (CurrencyPill håndterer
              gating selv). */}
          <CurrencyPill testIdSuffix="product" />
          {/* Task #1415 — "Kurs sist oppdatert"-trust-signal rett ved
              pris-elementet. Skjules på base-valuta og når fronten
              kjører manuell rateMode. */}
          <RatesFreshness testIdSuffix="product" />
        </p>

        {/* Task #622 — stjerne-visning per produkt. Server returnerer
            null når det ikke finnes godkjente anmeldelser; vi skiller
            "ingen data" fra "0/5" ved å rett og slett ikke rendre
            blokken når raten mangler. */}
        {product.rating && (
          <ProductStars average={product.rating.average} count={product.rating.count} />
        )}

        {/* I admin-preview viser vi et FeatureOffBanner når try_on er
            av, så pilot-redaktører ser at "Se på meg" er skrudd av —
            sluttkunder får fortsatt ingenting. */}
        {adminPreview && caps?.features.try_on === false && (
          <FeatureOffBanner feature="try_on" />
        )}
        {/* "Se på meg"-knapp gated på try_on-feature. */}
        {caps?.features.try_on === true && (
          <button
            type="button"
            data-testid="button-open-try-on"
            onClick={() => setTryOnOpen(true)}
            style={{
              padding: "10px 20px",
              border: "1px solid #0f172a",
              background: "white",
              color: "#0f172a",
              borderRadius: 6,
              cursor: "pointer",
              fontWeight: 600,
              marginRight: 8,
            }}
          >
            Se på meg
          </button>
        )}

        {expressEnabled && (
          <ExpressCheckoutButtons
            priceText={formatPrice(product.priceMinor, product.currency)}
            productId={product.id}
          />
        )}

        {/* Task #971 — Veksler mellom engangskjøp og abonnement, og
            "Legg i kurv"-CTA. Når fronten har slått av "subscriptions"
            via capabilities, skjules abonnements-valget helt og kunden
            ser kun engangs-CTA. Linjen får `isSubscription: true` slik
            at kassen kan vise FeatureOffBanner / sende recurring-flagg
            videre til ordre-pipelinen (Task #572-flyten). */}
        <PurchaseTypeAndAddToCart
          product={product}
          subscriptionsEnabled={subscriptionsEnabled}
        />
      </DesignSlot>

      {tryOnOpen && (
        <TryOnModal
          productId={product.id}
          onClose={() => setTryOnOpen(false)}
          onAddToCart={(shade) => {
            addProductToCart({
              productId: product.id,
              name: product.name,
              unitPriceMinor: product.priceMinor,
              note: `Ditt Produkt — ${shade.label}`,
            });
            void track({
              eventName: "add_to_cart",
              url: typeof window !== "undefined" ? window.location.pathname : null,
              valueMinor: product.priceMinor,
              currency: product.currency,
              payload: {
                productId: product.id,
                productSlug: product.slug,
                qty: 1,
                source: "try_on",
                shadeId: shade.id,
              },
            });
            setLocation(`/kasse?from=try-on&product=${encodeURIComponent(product.id)}`);
          }}
        />
      )}

      <DesignSlot id="product-reviews" label="Anmeldelser" hint="Liste over kundenes anmeldelser, eller off-banner.">
        <h2>Anmeldelser</h2>
        {/* Task #591 — i admin-iframen viser vi tomt-tilstands-banneret
            allerede ut fra capabilities (uten å vente på at listReviews
            kaster). Live storefront beholder dagens flyt: banneret
            vises kun når sdk.listReviews returnerer feature_disabled. */}
        {(reviews === "disabled" ||
          (adminPreview && caps?.features.reviews === false)) && (
          <FeatureOffBanner feature="reviews" title={reviewsCustomMessage} description={reviewsCustomDescription} />
        )}
        {reviews && reviews !== "disabled" && (
          reviews.reviews.length === 0
            ? <p data-testid="text-reviews-empty">Ingen anmeldelser ennå.</p>
            : <ul data-testid="list-reviews">{reviews.reviews.map((r) => <li key={r.id} data-testid={`item-review-${r.id}`}>{r.rating}/5 — {r.body}</li>)}</ul>
        )}
        {/* Task #2223 — Video-anmeldelser. Skjuler seg selv ved
            feature_disabled eller tom liste, så vi trenger ikke
            ekstra gating her. */}
        {reviews !== "disabled" && caps?.features.reviews !== false && (
          <VideoReviews />
        )}
      </DesignSlot>

      <DesignSlot id="product-bundles" label="Kjøpes ofte sammen" hint="Bundle-blokk med kompatible produkter.">
        <BundlesForProduct productId={product.id} />
      </DesignSlot>

      <DesignSlot id="product-recommendations" label="AI-anbefalinger" hint="Personaliserte produktanbefalinger.">
        {caps && caps.features.ai_recommendations === false ? (
          <>
            <h2>Anbefalt for deg</h2>
            <FeatureOffBanner feature="ai_recommendations" title={aiRecsCustomMessage} description={aiRecsCustomDescription} />
          </>
        ) : (
          <>
            {/* Task #2499 — bytter ut placeholder med ekte anbefalings-widgets. */}
            <RecommendationBlock kind="bought-together" productIdOrSlug={product.slug} title="Kjøpt sammen" />
            <RecommendationBlock kind="similar" productIdOrSlug={product.slug} title="Lignende produkter" />
            <RecommendationBlock kind="personalized" productIdOrSlug={product.slug} title="Personlig for deg" />
          </>
        )}
      </DesignSlot>
    </article>
    </DesignSlotsProvider>
  );
}

// Task #899 — Produkt-galleri med thumbnail-strip. Hovedbildet
// kommer fra `product.gallery[activeIdx]` (eller `product.imageUrl`
// som fall-back om galleriet er tomt — det skjer for kunder som
// fortsatt bruker en eldre admin-oppsett uten `product_images`-rader).
// Klikk på en thumbnail bytter hovedbildet uten å re-laste sida.
// Task #929 — Klikk på hovedbildet åpner lightbox (zoom + navigasjon).
function ProductGallery({
  product,
  activeIdx,
  onSelectIdx,
}: {
  product: ProductT;
  activeIdx: number;
  onSelectIdx: (idx: number) => void;
}) {
  const gallery = product.gallery ?? [];
  const fallbackImage: Array<{
    url: string;
    alt: string | null;
    kind?: "image" | "video" | "spin360";
    posterUrl?: string | null;
    frameCount?: number | null;
  }> =
    gallery.length === 0 && product.imageUrl
      ? [{ url: product.imageUrl, alt: product.imageAlt ?? null, kind: "image" }]
      : gallery;
  const safeIdx = Math.min(Math.max(activeIdx, 0), Math.max(fallbackImage.length - 1, 0));
  const active = fallbackImage[safeIdx] ?? null;
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const mainBtnRef = useRef<HTMLButtonElement | null>(null);
  const openLightbox = () => setLightboxOpen(true);
  const closeLightbox = () => {
    setLightboxOpen(false);
    // Returner fokus til hovedbildet — kreves for tilgjengelighet.
    requestAnimationFrame(() => mainBtnRef.current?.focus());
  };

  if (!active) {
    return (
      <div
        data-testid={`placeholder-product-image-${product.slug}`}
        style={{
          width: "100%",
          maxWidth: 640,
          aspectRatio: "1 / 1",
          background: "linear-gradient(135deg, #f1f5f9, #e2e8f0)",
          borderRadius: 8,
          display: "grid",
          placeItems: "center",
          color: "#64748b",
          fontSize: 14,
        }}
      >
        Bilde kommer
      </div>
    );
  }

  return (
    <div data-testid={`product-gallery-${product.slug}`}>
      {(active.kind ?? "image") === "image" ? (
        <button
          ref={mainBtnRef}
          type="button"
          onClick={openLightbox}
          data-testid={`button-open-lightbox-${product.slug}`}
          aria-label={`Åpne større visning av ${active.alt ?? product.name}`}
          style={{
            display: "block",
            padding: 0,
            margin: 0,
            border: 0,
            background: "transparent",
            width: "100%",
            maxWidth: 640,
            cursor: "zoom-in",
            borderRadius: 8,
            overflow: "hidden",
          }}
        >
          <GalleryStage item={active} productSlug={product.slug} productName={product.name} />
        </button>
      ) : (
        <GalleryStage item={active} productSlug={product.slug} productName={product.name} />
      )}
      {fallbackImage.length > 1 && (
        <div
          data-testid={`thumbs-product-${product.slug}`}
          style={{
            display: "flex",
            gap: 8,
            marginTop: 8,
            flexWrap: "wrap",
          }}
        >
          {fallbackImage.map((img, idx) => {
            const isActive = idx === safeIdx;
            const kind = img.kind ?? "image";
            const thumbSrc = img.posterUrl ?? (kind === "image" ? img.url : "");
            return (
              <button
                key={`${img.url}-${idx}`}
                type="button"
                onClick={() => onSelectIdx(idx)}
                data-testid={`button-thumb-${product.slug}-${idx}`}
                data-kind={kind}
                aria-label={`Vis ${kind === "video" ? "video" : kind === "spin360" ? "360°-visning" : "bilde"} ${idx + 1} av ${fallbackImage.length}`}
                aria-pressed={isActive}
                style={{
                  position: "relative",
                  padding: 0,
                  border: isActive ? "2px solid #0f172a" : "2px solid transparent",
                  background: thumbSrc ? "transparent" : "#0f172a",
                  borderRadius: 6,
                  cursor: "pointer",
                  width: 64,
                  height: 64,
                  overflow: "hidden",
                  outline: "none",
                }}
              >
                {thumbSrc ? (
                  <img
                    src={thumbSrc}
                    alt={img.alt ?? `${product.name} – ${kind} ${idx + 1}`}
                    style={{
                      display: "block",
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                    }}
                  />
                ) : null}
                {kind === "video" && (
                  <span
                    aria-hidden="true"
                    data-testid={`badge-video-${product.slug}-${idx}`}
                    style={{
                      position: "absolute",
                      inset: 0,
                      display: "grid",
                      placeItems: "center",
                      background: "rgba(0,0,0,0.35)",
                      color: "white",
                      fontSize: 22,
                      lineHeight: 1,
                    }}
                  >
                    ▶
                  </span>
                )}
                {kind === "spin360" && (
                  <span
                    aria-hidden="true"
                    data-testid={`badge-spin360-${product.slug}-${idx}`}
                    style={{
                      position: "absolute",
                      right: 4,
                      bottom: 4,
                      padding: "1px 6px",
                      borderRadius: 999,
                      background: "rgba(15,23,42,0.85)",
                      color: "white",
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: "0.04em",
                    }}
                  >
                    360°
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {lightboxOpen && (
        <ProductLightbox
          images={fallbackImage}
          activeIdx={safeIdx}
          onSelectIdx={onSelectIdx}
          onClose={closeLightbox}
          productName={product.name}
        />
      )}
    </div>
  );
}

// Task #929 — Lightbox med tastatur-/sveip-navigasjon, hover-zoom på
// desktop og pinch-zoom på touch. Fokus-felle holder Tab inne i
// dialogen, ESC og bakgrunnsklikk lukker, og fokus returneres til
// hovedbildet i kallende komponent.
function ProductLightbox({
  images,
  activeIdx,
  onSelectIdx,
  onClose,
  productName,
}: {
  images: { url: string; alt: string | null }[];
  activeIdx: number;
  onSelectIdx: (idx: number) => void;
  onClose: () => void;
  productName: string;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const zoomWrapRef = useRef<HTMLDivElement | null>(null);
  const zoomImgRef = useRef<HTMLImageElement | null>(null);
  const [hoverZoom, setHoverZoom] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const [pinchScale, setPinchScale] = useState(1);
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const total = images.length;
  const current = images[activeIdx];

  const goPrev = () => onSelectIdx((activeIdx - 1 + total) % total);
  const goNext = () => onSelectIdx((activeIdx + 1) % total);

  // Tastatur: ESC lukker, piler navigerer, Tab er fokus-fellet.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "ArrowLeft" && total > 1) {
        e.preventDefault();
        goPrev();
        return;
      }
      if (e.key === "ArrowRight" && total > 1) {
        e.preventDefault();
        goNext();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const activeEl = document.activeElement as HTMLElement | null;
        if (e.shiftKey && activeEl === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && activeEl === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [activeIdx, total, onClose]);

  // Lås body-scroll mens dialogen er åpen, og sett initial fokus.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Reset zoom når brukeren bytter bilde.
  useEffect(() => {
    setPinchScale(1);
    setZoomPos({ x: 50, y: 50 });
  }, [activeIdx]);

  function onMouseMove(e: ReactMouseEvent<HTMLDivElement>) {
    if (!zoomWrapRef.current) return;
    const rect = zoomWrapRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setZoomPos({
      x: Math.max(0, Math.min(100, x)),
      y: Math.max(0, Math.min(100, y)),
    });
  }

  function onTouchStart(e: ReactTouchEvent<HTMLDivElement>) {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = {
        dist: Math.hypot(dx, dy),
        scale: pinchScale,
      };
      swipeStartRef.current = null;
    } else if (e.touches.length === 1) {
      swipeStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
    }
  }

  function onTouchMove(e: ReactTouchEvent<HTMLDivElement>) {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / pinchStartRef.current.dist;
      const next = Math.max(1, Math.min(4, pinchStartRef.current.scale * ratio));
      setPinchScale(next);
    }
  }

  function onTouchEnd(e: ReactTouchEvent<HTMLDivElement>) {
    if (e.touches.length === 0 && pinchStartRef.current) {
      pinchStartRef.current = null;
      return;
    }
    // Sveip — kun når vi ikke er i pinch-zoom-modus.
    if (
      pinchScale === 1 &&
      swipeStartRef.current &&
      e.changedTouches.length > 0 &&
      total > 1
    ) {
      const dx = e.changedTouches[0].clientX - swipeStartRef.current.x;
      const dy = e.changedTouches[0].clientY - swipeStartRef.current.y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) goNext();
        else goPrev();
      }
      swipeStartRef.current = null;
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Forstørret visning av ${productName}`}
      data-testid="lightbox-product"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.92)",
        zIndex: 1000,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <button
        ref={closeBtnRef}
        type="button"
        onClick={onClose}
        data-testid="button-lightbox-close"
        aria-label="Lukk forstørret visning"
        style={{
          position: "absolute",
          top: 12,
          right: 12,
          width: 40,
          height: 40,
          borderRadius: 20,
          border: "1px solid rgba(255,255,255,0.4)",
          background: "rgba(0,0,0,0.4)",
          color: "white",
          fontSize: 20,
          cursor: "pointer",
        }}
      >
        ×
      </button>
      {total > 1 && (
        <button
          type="button"
          onClick={goPrev}
          data-testid="button-lightbox-prev"
          aria-label="Forrige bilde"
          style={{
            position: "absolute",
            left: 12,
            top: "50%",
            transform: "translateY(-50%)",
            width: 44,
            height: 44,
            borderRadius: 22,
            border: "1px solid rgba(255,255,255,0.4)",
            background: "rgba(0,0,0,0.4)",
            color: "white",
            fontSize: 22,
            cursor: "pointer",
          }}
        >
          ‹
        </button>
      )}
      <div
        ref={zoomWrapRef}
        onMouseEnter={() => setHoverZoom(true)}
        onMouseLeave={() => setHoverZoom(false)}
        onMouseMove={onMouseMove}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        data-testid="lightbox-zoom-area"
        style={{
          maxWidth: "min(90vw, 1100px)",
          maxHeight: "85vh",
          overflow: "hidden",
          touchAction: "none",
          cursor: hoverZoom ? "zoom-out" : "zoom-in",
          background: "#000",
          borderRadius: 8,
        }}
      >
        <img
          ref={zoomImgRef}
          src={current.url}
          alt={current.alt ?? productName}
          data-testid="img-lightbox-active"
          style={{
            display: "block",
            maxWidth: "min(90vw, 1100px)",
            maxHeight: "85vh",
            width: "auto",
            height: "auto",
            transition: pinchScale === 1 ? "transform 120ms ease-out" : "none",
            transform: hoverZoom
              ? `scale(2)`
              : pinchScale > 1
                ? `scale(${pinchScale})`
                : "scale(1)",
            transformOrigin: hoverZoom
              ? `${zoomPos.x}% ${zoomPos.y}%`
              : "center center",
          }}
        />
      </div>
      {total > 1 && (
        <button
          type="button"
          onClick={goNext}
          data-testid="button-lightbox-next"
          aria-label="Neste bilde"
          style={{
            position: "absolute",
            right: 12,
            top: "50%",
            transform: "translateY(-50%)",
            width: 44,
            height: 44,
            borderRadius: 22,
            border: "1px solid rgba(255,255,255,0.4)",
            background: "rgba(0,0,0,0.4)",
            color: "white",
            fontSize: 22,
            cursor: "pointer",
          }}
        >
          ›
        </button>
      )}
      {total > 1 && (
        <div
          data-testid="text-lightbox-counter"
          style={{
            position: "absolute",
            bottom: 16,
            color: "white",
            fontSize: 13,
            background: "rgba(0,0,0,0.5)",
            padding: "4px 10px",
            borderRadius: 12,
          }}
        >
          {activeIdx + 1} / {total}
        </div>
      )}
    </div>
  );
}

// Task #971 — Velger mellom engangskjøp og abonnement og legger linjen
// i kurv. `subscriptionsEnabled=false` skjuler abonnementsvalget helt,
// og default-valget er alltid "engangskjøp" slik at kunder som ikke tar
// stilling ikke ender opp med en recurring-linje.
function PurchaseTypeAndAddToCart({
  product,
  subscriptionsEnabled,
}: {
  product: ProductT;
  subscriptionsEnabled: boolean;
}) {
  const [purchaseType, setPurchaseType] = useState<"one_time" | "subscription">(
    "one_time",
  );
  // Task #1623 — Fornyelses-intervall (uker). Default 4 — det er den
  // mest brukte kadensen for Ditt Produkt-abonnementer i dag og matcher
  // hva tidligere flyt sendte serveren implisitt. Velgeren vises kun
  // når kunden har valgt "Abonnement"; engangs-ordre lagrer ingen
  // intervall i kurv-linjen.
  const [intervalWeeks, setIntervalWeeks] = useState<4 | 6 | 8>(4);
  const [, setLocation] = useLocation();
  const { track } = useTracking();
  const { formatPrice } = useI18n();
  const isSubscription = subscriptionsEnabled && purchaseType === "subscription";

  // Task #1622 — Vis "Abonner og spar X%" + ny pris rett i radioen.
  // `subscription.discountPercent` kommer fra storefront-kontrakten;
  // server returnerer `null` når det ikke finnes noen rabatt og vi
  // faller da tilbake til ren "Abonnement"-tekst (gammel oppførsel).
  const discountPercent =
    product.subscription?.discountPercent != null &&
    product.subscription.discountPercent > 0
      ? product.subscription.discountPercent
      : null;
  const cadenceLabel = product.subscription?.cadenceLabel ?? null;
  const subscriptionPriceMinor =
    discountPercent != null
      ? Math.round(product.priceMinor * (1 - discountPercent / 100))
      : null;
  const subscriptionLabel =
    discountPercent != null
      ? `Abonner og spar ${discountPercent}%`
      : "Abonnement";
  const subscriptionSubLabel =
    discountPercent != null && subscriptionPriceMinor != null
      ? `${formatPrice(subscriptionPriceMinor, product.currency)}${cadenceLabel ? ` · ${cadenceLabel}` : ""}`
      : cadenceLabel;

  function onAdd() {
    addProductToCart({
      productId: product.id,
      name: product.name,
      unitPriceMinor: product.priceMinor,
      isSubscription,
      subscriptionIntervalWeeks: isSubscription ? intervalWeeks : undefined,
    });
    void track({
      eventName: "add_to_cart",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      valueMinor: product.priceMinor,
      currency: product.currency,
      payload: {
        productId: product.id,
        productSlug: product.slug,
        qty: 1,
        source: "product_page",
        purchaseType: isSubscription ? "subscription" : "one_time",
        ...(isSubscription
          ? { subscriptionIntervalWeeks: intervalWeeks }
          : {}),
      },
    });
    setLocation("/kasse");
  }

  return (
    <div
      data-testid="purchase-type-block"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: "12px 0",
      }}
    >
      {subscriptionsEnabled && (
        <div
          role="radiogroup"
          aria-label="Velg kjøpstype"
          data-testid="radiogroup-purchase-type"
          style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        >
          <PurchaseTypeOption
            value="one_time"
            label="Engangskjøp"
            checked={purchaseType === "one_time"}
            onSelect={() => setPurchaseType("one_time")}
          />
          <PurchaseTypeOption
            value="subscription"
            label={subscriptionLabel}
            subLabel={subscriptionSubLabel}
            badge={
              discountPercent != null ? `-${discountPercent}%` : null
            }
            checked={purchaseType === "subscription"}
            onSelect={() => setPurchaseType("subscription")}
          />
        </div>
      )}
      {isSubscription && (
        <div
          data-testid="subscription-interval-block"
          style={{ display: "flex", flexDirection: "column", gap: 6 }}
        >
          <span
            id="label-subscription-interval"
            data-testid="label-subscription-interval"
            style={{ fontSize: 13, color: "#475569", fontWeight: 600 }}
          >
            Fornyes hver
          </span>
          <div
            role="radiogroup"
            aria-labelledby="label-subscription-interval"
            data-testid="radiogroup-subscription-interval"
            style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
          >
            {([4, 6, 8] as const).map((weeks) => {
              const checked = intervalWeeks === weeks;
              return (
                <label
                  key={weeks}
                  data-testid={`option-subscription-interval-${weeks}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "8px 12px",
                    border: checked
                      ? "2px solid #0f172a"
                      : "1px solid #cbd5e1",
                    borderRadius: 6,
                    cursor: "pointer",
                    background: checked ? "#f1f5f9" : "white",
                  }}
                >
                  <input
                    type="radio"
                    name="subscription-interval"
                    value={weeks}
                    checked={checked}
                    onChange={() => setIntervalWeeks(weeks)}
                    data-testid={`radio-subscription-interval-${weeks}`}
                  />
                  <span>{weeks}. uke</span>
                </label>
              );
            })}
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={onAdd}
        data-testid="button-add-to-cart"
        data-purchase-type={isSubscription ? "subscription" : "one_time"}
        style={{
          background: "#0f172a",
          color: "white",
          border: 0,
          padding: "12px 22px",
          borderRadius: 6,
          fontWeight: 600,
          cursor: "pointer",
          alignSelf: "flex-start",
        }}
      >
        {isSubscription ? "Abonner og legg i kurv" : "Legg i kurv"}
      </button>
    </div>
  );
}

// Task #930 — viser hovedmediet (bilde, video eller 360°-spinn).
// Video spilles inline med browser-kontroller; 360° rendres som en
// sprite-strip som drag-roteres horisontalt (peker- og touch-events).
function GalleryStage({
  item,
  productSlug,
  productName,
}: {
  item: {
    url: string;
    alt: string | null;
    kind?: "image" | "video" | "spin360";
    posterUrl?: string | null;
    frameCount?: number | null;
  };
  productSlug: string;
  productName: string;
}) {
  const kind = item.kind ?? "image";
  const stageStyle: React.CSSProperties = {
    display: "block",
    width: "100%",
    maxWidth: 640,
    height: "auto",
    borderRadius: 8,
    objectFit: "cover",
  };
  if (kind === "video") {
    return (
      <video
        key={item.url}
        src={item.url}
        poster={item.posterUrl ?? undefined}
        controls
        playsInline
        preload="metadata"
        data-testid={`video-product-${productSlug}`}
        aria-label={item.alt ?? `${productName} – video`}
        style={stageStyle}
      />
    );
  }
  if (kind === "spin360") {
    return (
      <Spin360
        key={item.url}
        src={item.url}
        poster={item.posterUrl ?? null}
        alt={item.alt ?? `${productName} – 360°`}
        productSlug={productSlug}
        frameCount={item.frameCount ?? null}
      />
    );
  }
  return (
    <img
      src={item.url}
      alt={item.alt ?? productName}
      data-testid={`img-product-${productSlug}`}
      style={stageStyle}
    />
  );
}

// Task #1432 — 360°-spinn rendres som en frame-basert sprite-strip:
// kontrakten kan bære `frameCount`, ellers utleder vi det fra
// `naturalWidth/naturalHeight` (kvadratiske frames antas). Strip-en
// skaleres slik at én frame fyller containeren, og translateX hopper
// til nærmeste frame i pikslerom — det fjerner kant-hopp og gir
// jevn snap. Når komponenten kommer i view spilles det av en kort
// auto-spin (én runde) inntil brukeren tar over.

// Task #1652 — eksportert som ren funksjon slik at modulo-logikken kan
// dekkes av enhetstester (negative og store positive verdier mappes
// inn i [0, frameCount)).
export function wrapFrame(n: number, frameCount: number): number {
  if (!Number.isFinite(frameCount) || frameCount <= 1) return 0;
  const c = Math.floor(frameCount);
  return ((Math.round(n) % c) + c) % c;
}

export function Spin360({
  src,
  poster,
  alt,
  productSlug,
  frameCount,
}: {
  src: string;
  poster: string | null;
  alt: string;
  productSlug: string;
  frameCount?: number | null;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [frameIndex, setFrameIndex] = useState<number>(0);
  const [userInteracted, setUserInteracted] = useState<boolean>(false);
  const [inView, setInView] = useState<boolean>(false);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startFrame: number;
    pointerId: number | null;
  }>({ active: false, startX: 0, startFrame: 0, pointerId: null });

  // Antall frames: bruk kontraktens verdi når satt, ellers utled fra
  // sprite-dimensjonene (kvadratiske frames antas — vanligste tilfelle
  // for 24/36-frame produkt-spinn).
  const effectiveFrameCount = (() => {
    if (frameCount && frameCount > 0) return frameCount;
    if (natural && natural.h > 0) {
      return Math.max(1, Math.round(natural.w / natural.h));
    }
    return 1;
  })();

  useEffect(() => {
    if (!containerRef.current) return;
    const update = () => {
      if (containerRef.current) setContainerWidth(containerRef.current.clientWidth);
    };
    update();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    if (ro && containerRef.current) ro.observe(containerRef.current);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      if (ro) ro.disconnect();
    };
  }, []);

  // IntersectionObserver for auto-spin når komponenten kommer i view.
  useEffect(() => {
    if (!containerRef.current || typeof IntersectionObserver === "undefined") return;
    const el = containerRef.current;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setInView(entry.isIntersecting);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Auto-spin: én runde med ~80 ms pr. frame så lenge komponenten er i
  // view og brukeren ikke har tatt over interaksjonen.
  useEffect(() => {
    if (userInteracted || !inView || effectiveFrameCount <= 1) return;
    let framesLeft = effectiveFrameCount;
    const id = window.setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % effectiveFrameCount);
      framesLeft -= 1;
      if (framesLeft <= 0) window.clearInterval(id);
    }, 80);
    return () => window.clearInterval(id);
  }, [inView, userInteracted, effectiveFrameCount]);

  const wrap = useCallback(
    (n: number) => wrapFrame(n, effectiveFrameCount),
    [effectiveFrameCount],
  );

  // Pikselbredde pr. frame i pekerrom: én container-bredde = full rotasjon.
  const pixelsPerFrame =
    containerWidth > 0 && effectiveFrameCount > 1 ? containerWidth / effectiveFrameCount : 0;

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    setUserInteracted(true);
    dragRef.current = {
      active: true,
      startX: event.clientX,
      startFrame: frameIndex,
      pointerId: event.pointerId,
    };
    containerRef.current.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || pixelsPerFrame <= 0) return;
    const dx = event.clientX - dragRef.current.startX;
    const delta = dx / pixelsPerFrame;
    setFrameIndex(wrap(dragRef.current.startFrame + delta));
  };
  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    if (containerRef.current && dragRef.current.pointerId != null) {
      try {
        containerRef.current.releasePointerCapture(dragRef.current.pointerId);
      } catch {
        /* allerede sluppet */
      }
    }
    dragRef.current.active = false;
  };

  // Strip-en skaleres slik at én frame fyller containeren.
  // Total bredde = containerWidth * effectiveFrameCount; translateX hopper
  // til nærmeste frame uten kant-hopp (modulo frame-count).
  const stripWidth = containerWidth * effectiveFrameCount;
  const translateX = -wrap(frameIndex) * containerWidth;

  return (
    <div
      ref={containerRef}
      data-testid={`spin360-product-${productSlug}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      style={{
        position: "relative",
        width: "100%",
        maxWidth: 640,
        aspectRatio: "1 / 1",
        overflow: "hidden",
        borderRadius: 8,
        background: poster ? `center/cover no-repeat url(${JSON.stringify(poster)})` : "#f1f5f9",
        cursor: "grab",
        touchAction: "none",
        userSelect: "none",
      }}
      role="img"
      aria-label={alt}
      data-frame-count={effectiveFrameCount}
      data-frame-index={wrap(frameIndex)}
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        onLoad={(e) =>
          setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
        }
        style={{
          display: "block",
          height: "100%",
          width: stripWidth > 0 ? `${stripWidth}px` : "auto",
          maxWidth: "none",
          transform: `translate3d(${translateX}px, 0, 0)`,
          transition: dragRef.current.active ? "none" : "transform 90ms linear",
          pointerEvents: "none",
        }}
      />
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 8,
          bottom: 8,
          padding: "2px 8px",
          borderRadius: 999,
          background: "rgba(15,23,42,0.85)",
          color: "white",
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: "0.04em",
        }}
      >
        Dra for å rotere · 360°
      </span>
    </div>
  );
}

function PurchaseTypeOption({
  value,
  label,
  subLabel,
  badge,
  checked,
  onSelect,
}: {
  value: "one_time" | "subscription";
  label: string;
  // Task #1622 — valgfri under-tekst (typisk ny pris + cadence) og
  // valgfri prosent-badge for sparingen. Begge er null/undefined for
  // engangs-valget og når server ikke har konfigurert noen rabatt.
  subLabel?: string | null;
  badge?: string | null;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <label
      data-testid={`option-purchase-${value}`}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "10px 14px",
        border: checked ? "2px solid #0f172a" : "1px solid #cbd5e1",
        borderRadius: 6,
        cursor: "pointer",
        background: checked ? "#f1f5f9" : "white",
      }}
    >
      <input
        type="radio"
        name="purchase-type"
        value={value}
        checked={checked}
        onChange={onSelect}
        data-testid={`radio-purchase-${value}`}
      />
      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span data-testid={`text-purchase-${value}-label`}>{label}</span>
          {badge ? (
            <span
              data-testid={`badge-purchase-${value}-discount`}
              style={{
                background: "#0f172a",
                color: "white",
                fontSize: 11,
                fontWeight: 600,
                padding: "2px 6px",
                borderRadius: 999,
                lineHeight: 1.2,
              }}
            >
              {badge}
            </span>
          ) : null}
        </span>
        {subLabel ? (
          <span
            data-testid={`text-purchase-${value}-sublabel`}
            style={{ fontSize: 12, color: "#475569" }}
          >
            {subLabel}
          </span>
        ) : null}
      </span>
    </label>
  );
}

function BundlesForProduct({ productId }: { productId: string }) {
  const { bundles, loading, disabled } = useBundles({ forProductId: productId });
  const [, setLocation] = useLocation();
  // `track` er stabil (useCallback med [] deps i useTracking) så vi
  // kan trygt referere den her uten å trigge re-render-løkker.
  const { track } = useTracking();
  if (loading) return null;
  // Når SDK-et returnerer `feature_disabled` for "bundles" lar vi
  // BundleBlock selv håndtere admin-preview-banneret (samme mønster
  // som CookieBanner/TrackingRoot — sluttkunden ser fortsatt ingenting).
  if (disabled) return <BundleBlock bundles={[]} disabled />;

  const onAddBundle = (b: BundleViewModel) => {
    // Task #1977 — BundleCard beriker kortet med `_selectedVariants`
    // (component-id → { variantSku, priceAdjustmentMinor }) før det
    // sendes hit; vi bruker det til å forwarde valgt variant pr.
    // komponent til cart-en. Komponenter uten varianter får tomme
    // felter (cart faller tilbake til komponent-SKU).
    const selected = (b as unknown as {
      _selectedVariants?: Record<string, { variantSku: string; priceAdjustmentMinor: number | null }>;
    })._selectedVariants ?? {};
    addBundleToCart({
      bundleId: b.id,
      bundleSku: b.bundleSku,
      bundlePriceMinor: b.bundlePriceMinor ?? null,
      components: b.components.map((c, i) => {
        const cid = c.bundleComponentId ?? `${c.componentSku}-${i}`;
        const sel = selected[cid];
        return {
          bundleComponentId: c.bundleComponentId ?? "",
          componentSku: c.componentSku,
          quantity: c.quantity,
          name: c.name ?? null,
          unitPriceMinor: c.unitPriceMinor ?? null,
          variantSku: sel?.variantSku || null,
          variantPriceAdjustmentMinor: sel?.priceAdjustmentMinor ?? null,
        };
      }),
    });
    const componentSum = b.components.reduce(
      (s, c) => s + (c.unitPriceMinor ?? 0) * c.quantity,
      0,
    );
    void track({
      eventName: "add_to_cart",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      valueMinor: b.bundlePriceMinor ?? componentSum,
      payload: {
        productId,
        bundleId: b.id,
        bundleSku: b.bundleSku,
        source: "bundle",
        componentCount: b.components.length,
      },
    });
    setLocation(`/kasse?from=bundle&bundleSku=${encodeURIComponent(b.bundleSku)}`);
  };

  // Task #888 — komponent-lenker i bundle-blokken sender product_click
  // med source: bundle_component. Lenken vises kun når katalogen har
  // satt productSlug på komponenten (se useBundles.toViewModel).
  const onComponentClick = (
    b: BundleViewModel,
    c: BundleViewModel["components"][number],
  ) => {
    void track({
      eventName: "product_click",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      payload: {
        ...(c.productId ? { productId: c.productId } : {}),
        ...(c.productSlug ? { productSlug: c.productSlug } : {}),
        componentSku: c.componentSku,
        bundleId: b.id,
        bundleSku: b.bundleSku,
        source: "bundle_component",
      },
    });
  };

  return (
    <BundleBlock
      bundles={bundles}
      onAddBundle={onAddBundle}
      onComponentClick={onComponentClick}
    />
  );
}

function ExpressCheckoutButtons({
  priceText,
  productId,
}: {
  priceText: string;
  productId: string;
}) {
  const [busy, setBusy] = useState<"vipps" | "applepay" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setLocation] = useLocation();
  const { locale, currency: displayCurrency } = useI18n();
  // Task #766 — Apple Pay-knappen er midlertidig deaktivert: vi har
  // implementert wallet-arket via Web PaymentRequest API, men ingen av
  // PSP-adaptrene (Stripe/Vipps/Klarna/Kustom) har enda en metode for
  // å autorisere et Apple Pay payment-token på serversiden. Å vise
  // knappen uten å faktisk belaste kortet ville vært å lyve overfor
  // kunden og brutt Apple sine retningslinjer. Knappen reaktiveres når
  // backend-wallet-integrasjonen er på plass (oppfølging #1370 utvidet
  // til å dekke hele wallet→PSP-flyten).
  const APPLE_PAY_BACKEND_READY = false;
  const applePaySupported =
    APPLE_PAY_BACKEND_READY &&
    typeof window !== "undefined" &&
    typeof window.PaymentRequest === "function";

  async function startVipps() {
    setBusy("vipps");
    setMsg(null);
    setError(null);
    try {
      // Først lager vi en checkout-draft slik at server-siden får logget
      // express-intensjonen og at klienten ser autoritativ totalpris før
      // brukeren sendes ut av siden.
      const draft = await sdk.createCheckoutDraft({
        lines: [{ productId, qty: 1 }],
        customer: {},
        displayCurrency,
        displayLocale: locale,
      });
      const result = await sdk.startExpressCheckout({
        lines: [{ productId, qty: 1 }],
        provider: "vipps",
        // Send draft-totalen som autoritativt beløp; server avviser hvis
        // re-prisingen ikke matcher.
        expectedTotalMinor: draft.totalMinor,
        successPath: "/takk/:orderId",
        cancelPath: "/produkt",
        displayCurrency,
        displayLocale: locale,
      });
      setMsg(`Vipps hurtigkjøp (${priceText}) — draft ${draft.draftId}, sender deg til Vipps…`);
      // Naviger ut av SPA — Vipps tar over og redirecter tilbake til
      // /takk/:orderId via successUrl ved fullført betaling.
      window.location.href = result.redirectUrl;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  async function startApplePay() {
    setBusy("applepay");
    setMsg(null);
    setError(null);
    try {
      const draft = await sdk.createCheckoutDraft({
        lines: [{ productId, qty: 1 }],
        customer: {},
        displayCurrency,
        displayLocale: locale,
      });
      if (typeof window.PaymentRequest !== "function") {
        throw new Error("Apple Pay er ikke tilgjengelig på denne enheten.");
      }
      const totalKr = (draft.totalMinor / 100).toFixed(2);
      const methods: PaymentMethodData[] = [
        {
          supportedMethods: "https://apple.com/apple-pay",
          data: {
            version: 3,
            merchantIdentifier: "merchant.matrixcore.royaltan",
            merchantCapabilities: ["supports3DS"],
            supportedNetworks: ["visa", "masterCard", "amex"],
            countryCode: "NO",
          },
        },
      ];
      const details: PaymentDetailsInit = {
        total: { label: "Ditt Produkt", amount: { currency: draft.currency, value: totalKr } },
      };
      const pr = new window.PaymentRequest(methods, details, {
        requestPayerName: true,
        requestPayerEmail: true,
        requestPayerPhone: true,
        requestShipping: true,
        shippingType: "shipping",
      });
      const response = await pr.show();
      // Plukk kontakt-/leverings-data fra wallet-arket og lever en ekte
      // ordre via vanlig submitCheckout — Apple Pay-arket er kun en
      // hurtig-vei rundt skjemaet, ikke rundt vår ordreflyt.
      const ship = response.shippingAddress as PaymentAddress | null;
      const fullName = ship?.recipient ?? response.payerName ?? "Apple Pay-kunde";
      const [firstName, ...rest] = fullName.split(" ");
      const lastName = rest.join(" ") || firstName;
      const submit = await sdk.submitCheckout({
        lines: [{ productId, qty: 1 }],
        customer: {
          email: response.payerEmail ?? "apple-pay@matrixcore.no",
          firstName: firstName || "Apple",
          lastName: lastName || "Pay",
          phone: response.payerPhone ?? "+47-APPLEPAY",
          address: ship?.addressLine?.join(", ") ?? "Apple Pay",
          zipCode: ship?.postalCode ?? "0000",
          city: ship?.city ?? "Oslo",
          country: ship?.country ?? "NO",
        },
        displayCurrency,
        displayLocale: locale,
      });
      await response.complete("success");
      setMsg(`Apple Pay fullført — ordre ${submit.orderId}.`);
      setLocation(`/takk/${encodeURIComponent(submit.orderId)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function start(provider: "vipps" | "applepay") {
    if (provider === "vipps") return startVipps();
    return startApplePay();
  }
  return (
    <div
      data-testid="express-checkout"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: "12px 0",
        borderTop: "1px solid #eee",
        borderBottom: "1px solid #eee",
        margin: "12px 0",
      }}
    >
      <div style={{ fontSize: 12, color: "#666", textTransform: "uppercase", letterSpacing: "0.05em" }}>
        Kjøp nå
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => start("vipps")}
          disabled={busy !== null}
          data-testid="button-express-vipps"
          style={{
            background: "#FF5B24",
            color: "white",
            border: 0,
            padding: "10px 20px",
            borderRadius: 6,
            fontWeight: 600,
            cursor: busy ? "default" : "pointer",
            minWidth: 160,
          }}
        >
          {busy === "vipps" ? "Kobler til Vipps…" : "Vipps hurtigkjøp"}
        </button>
        {applePaySupported && (
          <button
            type="button"
            onClick={() => start("applepay")}
            disabled={busy !== null}
            data-testid="button-express-applepay"
            style={{
              background: "black",
              color: "white",
              border: 0,
              padding: "10px 20px",
              borderRadius: 6,
              fontWeight: 600,
              cursor: busy ? "default" : "pointer",
              minWidth: 160,
            }}
          >
            {busy === "applepay" ? "Apple Pay …" : "Apple Pay"}
          </button>
        )}
      </div>
      {msg && <p data-testid="text-express-msg" style={{ fontSize: 12, color: "#444", margin: 0 }}>{msg}</p>}
      {error && <p data-testid="text-express-error" style={{ fontSize: 12, color: "#a33", margin: 0 }}>{error}</p>}
    </div>
  );
}
