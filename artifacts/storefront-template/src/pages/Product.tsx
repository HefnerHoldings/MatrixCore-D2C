import { useEffect, useRef, useState } from "react";
import { useRoute, useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { BundleBlock, type BundleViewModel } from "@/components/BundleBlock";
import { CurrencyPill } from "@/components/CurrencyPill";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";
import { ProductStars } from "@/components/ProductStars";
import { TryOnModal } from "@/components/TryOnModal";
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
          {/* Task #919 — diskret valuta-pille rett ved pris-elementet
              som åpner samme picker som headeren/kassen. Skjult når
              fronten kun støtter én valuta (CurrencyPill håndterer
              gating selv). */}
          <CurrencyPill testIdSuffix="product" />
        </p>

        {/* Task #622 — stjerne-visning per produkt. Server returnerer
            null når det ikke finnes godkjente anmeldelser; vi skiller
            "ingen data" fra "0/5" ved å rett og slett ikke rendre
            blokken når raten mangler. */}
        {product.rating && (
          <ProductStars average={product.rating.average} count={product.rating.count} />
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
              note: `Royal Tan — ${shade.label}`,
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
      </DesignSlot>

      <DesignSlot id="product-bundles" label="Kjøpes ofte sammen" hint="Bundle-blokk med kompatible produkter.">
        <BundlesForProduct productId={product.id} />
      </DesignSlot>

      <DesignSlot id="product-recommendations" label="AI-anbefalinger" hint="Personaliserte produktanbefalinger.">
        <h2>Anbefalt for deg</h2>
        {caps && caps.features.ai_recommendations === false
          ? <FeatureOffBanner feature="ai_recommendations" title={aiRecsCustomMessage} description={aiRecsCustomDescription} />
          : <p data-testid="text-recommendations-placeholder"><em>Personaliserte produktanbefalinger kommer her.</em></p>}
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
  const fallbackImage =
    gallery.length === 0 && product.imageUrl
      ? [{ url: product.imageUrl, alt: product.imageAlt ?? null }]
      : gallery;
  const safeIdx = Math.min(Math.max(activeIdx, 0), Math.max(fallbackImage.length - 1, 0));
  const active = fallbackImage[safeIdx] ?? null;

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
      <img
        src={active.url}
        alt={active.alt ?? product.name}
        data-testid={`img-product-${product.slug}`}
        style={{
          display: "block",
          width: "100%",
          maxWidth: 640,
          height: "auto",
          borderRadius: 8,
          objectFit: "cover",
        }}
      />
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
            return (
              <button
                key={`${img.url}-${idx}`}
                type="button"
                onClick={() => onSelectIdx(idx)}
                data-testid={`button-thumb-${product.slug}-${idx}`}
                aria-label={`Vis bilde ${idx + 1} av ${fallbackImage.length}`}
                aria-pressed={isActive}
                style={{
                  padding: 0,
                  border: isActive ? "2px solid #0f172a" : "2px solid transparent",
                  background: "transparent",
                  borderRadius: 6,
                  cursor: "pointer",
                  width: 64,
                  height: 64,
                  overflow: "hidden",
                  outline: "none",
                }}
              >
                <img
                  src={img.url}
                  alt={img.alt ?? `${product.name} – bilde ${idx + 1}`}
                  style={{
                    display: "block",
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                  }}
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function BundlesForProduct({ productId }: { productId: string }) {
  const { bundles, loading, disabled } = useBundles({ forProductId: productId });
  const [, setLocation] = useLocation();
  // `track` er stabil (useCallback med [] deps i useTracking) så vi
  // kan trygt referere den her uten å trigge re-render-løkker.
  const { track } = useTracking();
  if (loading || disabled) return null;

  const onAddBundle = (b: BundleViewModel) => {
    addBundleToCart({
      bundleId: b.id,
      bundleSku: b.bundleSku,
      bundlePriceMinor: b.bundlePriceMinor ?? null,
      components: b.components.map((c) => ({
        componentSku: c.componentSku,
        quantity: c.quantity,
        name: c.name ?? null,
        unitPriceMinor: c.unitPriceMinor ?? null,
      })),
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
        total: { label: "Royal Tan", amount: { currency: draft.currency, value: totalKr } },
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
