import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import { portalFetch, portalFetchRaw } from "@/lib/portalFetch";
import type { Product, CheckoutSubmitRequest } from "@matrixcore/storefront-sdk";
import { PhoneVerificationPanel, type VerifiedResult } from "@/components/PhoneVerificationPanel";
import VideoReviews from "../components/VideoReviews";

interface CustomerForm {
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  address: string;
  zipCode: string;
  city: string;
}

const EMPTY_CUSTOMER: CustomerForm = {
  email: "",
  firstName: "",
  lastName: "",
  phone: "",
  address: "",
  zipCode: "",
  city: "",
};

// Task #758 — kunde-portal-rutene (login + lojalitets-preview) ligger
// på admin-host-en, ikke på storefront-en.
// Task #1686 — alle kunde-portal-kall fra checkout går nå gjennom
// `portalFetch`/`portalFetchRaw` (samme wrapper som MinSide bruker
// fra Task #1560), slik at `credentials: "include"` og tenant-
// headeren `x-front-slug` settes konsekvent. Lint-guarden
// `scripts/check-min-side-no-naked-fetch.mjs` håndhever dette.

interface PortalMe {
  customer: { id: string; email?: string | null };
}

// Task #1980 — Auto-promotions (R-3) som matcher den aktuelle kurven.
// Kalles på cart-render slik at kunden ser "Aktive tilbud" + beløp pr.
// promo, og avslag-årsaker for de som var nær treff.
interface AutoPromotionMatch {
  id: string;
  code: string | null;
  name: string | null;
  discountType: string;
  discountValue: number;
  appliesTo: string;
  priority: number;
}

interface AutoPromotionNearMiss extends AutoPromotionMatch {
  reasons: { rule: string; ok: boolean; reason: string }[];
}

interface AutoPromotionResponse {
  ok: boolean;
  matches: AutoPromotionMatch[];
  nearMisses: AutoPromotionNearMiss[];
}

interface LoyaltyPreview {
  available: boolean;
  balance: number;
  acceptedPoints: number;
  discountOre: number;
  maxRedeemableOre: number;
  maxRedeemPct: number;
  valueOrePerPoint: number;
}

export default function Bestill() {
  const [, setLocation] = useLocation();
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [customer, setCustomer] = useState<CustomerForm>(EMPTY_CUSTOMER);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Task #899 — index inn i `selectedProduct.gallery` for hovedbildet.
  // Resettes når kunden velger et annet produkt fra dropdown-en.
  const [activeImageIdx, setActiveImageIdx] = useState(0);

  // Task #758 — lojalitets-poeng. Slideren vises bare for innloggede
  // kunder på engangskjøp; abo-renewals håndteres ikke fra denne
  // siden, men hvis det kommer en `?abo=...` query bruker vi det som
  // ekstra defensiv gating.
  const [me, setMe] = useState<PortalMe["customer"] | null>(null);
  const [meChecked, setMeChecked] = useState(false);
  const [redeemPoints, setRedeemPoints] = useState(0);
  const [preview, setPreview] = useState<LoyaltyPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewSeqRef = useRef(0);

  // 2-stegs faktura-verifisering: når fronten har skrudd på
  // `invoice_verification`-featuren viser vi PhoneVerificationPanel
  // som første steg — kunden taster mobil + SMS-kode, vi auto-fyller
  // navn/adresse fra nummer-oppslaget, og lagrer engangs-token-et som
  // sendes med på det endelige checkout-submit-kallet. Server-siden
  // re-validerer både featuren OG token-en før ordren opprettes.
  const [invoiceVerificationOn, setInvoiceVerificationOn] = useState<boolean | null>(null);
  const [verifiedToken, setVerifiedToken] = useState<string | null>(null);

  const isSubscriptionRenewal = (() => {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    // Eksplisitte hint som indikerer at siden brukes til abo-fornyelse.
    return params.has("abo") || params.has("renewal") || params.has("subscriptionId");
  })();

  useEffect(() => {
    sdk.listProducts()
      .then((r) => {
        setProducts(r.products);
        const params = new URLSearchParams(window.location.search);
        const fromUrl = params.get("produkt");
        if (fromUrl && r.products.find((p) => p.slug === fromUrl)) {
          setSelectedSlug(fromUrl);
        } else if (r.products.length > 0) {
          setSelectedSlug(r.products[0].slug);
        }
      })
      .catch((e) => setError(String(e)));
  }, []);

  // Hent capabilities for å avgjøre om vi skal kreve 2-stegs faktura-
  // verifisering på denne fronten. Default = av (samme som
  // shared/schema/fronts.ts) hvis kallet feiler — vi blokkerer aldri
  // kassen fordi capabilities-endepunktet er nede.
  useEffect(() => {
    let cancelled = false;
    sdk.getCapabilities()
      .then((cap) => {
        if (cancelled) return;
        setInvoiceVerificationOn(Boolean(cap.features?.invoice_verification));
      })
      .catch(() => {
        if (!cancelled) setInvoiceVerificationOn(false);
      });
    return () => { cancelled = true; };
  }, []);

  function handleVerified(result: VerifiedResult) {
    setVerifiedToken(result.token);
    setCustomer((prev) => ({
      ...prev,
      phone: result.phone || prev.phone,
      firstName: result.prefill.firstName ?? prev.firstName,
      lastName: result.prefill.lastName ?? prev.lastName,
      address: result.prefill.address ?? prev.address,
      zipCode: result.prefill.zipCode ?? prev.zipCode,
      city: result.prefill.city ?? prev.city,
      email: result.prefill.email ?? prev.email,
    }));
  }

  // Sjekk innlogging mot kunde-portalen. 401 ⇒ ikke logget inn ⇒
  // slider skjules fullstendig (ingen "vis preview"-knapp som
  // anonyme kunder kan trykke på).
  useEffect(() => {
    let cancelled = false;
    portalFetch<PortalMe>("/api/customer-portal/me")
      .then((body) => {
        if (cancelled) return;
        setMe(body?.customer ?? null);
      })
      .catch(() => { if (!cancelled) setMe(null); })
      .finally(() => { if (!cancelled) setMeChecked(true); });
    return () => { cancelled = true; };
  }, []);

  const selectedProduct = products.find((p) => p.slug === selectedSlug) ?? null;
  const baseTotalMinor = selectedProduct ? selectedProduct.priceMinor * qty : 0;
  const discountMinor = preview?.acceptedPoints && preview.acceptedPoints > 0 ? preview.discountOre : 0;
  const totalMinor = Math.max(0, baseTotalMinor - discountMinor);

  const showLoyalty = !!me && !isSubscriptionRenewal && baseTotalMinor > 0;

  // Task #1980 — Auto-promo-evaluering. Refetcher når kurven endres
  // (produkt/antall) eller når kunden logger inn slik at kunde-snapshot
  // (RFM/orders/segmenter) blir riktig. Anonyme kunder får også
  // matches mot "alle"-audience-regler.
  const [autoPromos, setAutoPromos] = useState<AutoPromotionResponse | null>(null);
  useEffect(() => {
    if (!selectedProduct || baseTotalMinor <= 0) {
      setAutoPromos(null);
      return;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/discount-codes/auto-applicable", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            customerId: me?.id ?? null,
            email: me?.email ?? null,
            context: isSubscriptionRenewal ? "subscription" : "one_time",
            orderAmount: baseTotalMinor,
          }),
          signal: ctrl.signal,
        });
        if (cancelled || !res.ok) return;
        const body = (await res.json()) as AutoPromotionResponse;
        if (!cancelled) setAutoPromos(body);
      } catch {
        /* stille feil — auto-promo-panelet er kun informasjonelt */
      }
    }, 200);
    return () => { cancelled = true; ctrl.abort(); clearTimeout(timer); };
  }, [selectedProduct, baseTotalMinor, me?.id, me?.email, isSubscriptionRenewal]);

  // Live-preview: hent ny preview når slider eller total endres.
  // Debouncer 200 ms for å unngå et kall per tastetrykk på slideren.
  // En sekvens-teller forkaster forsinkede svar (race-safety) slik at
  // den siste positive endringen alltid vinner.
  useEffect(() => {
    if (!showLoyalty) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    const seq = ++previewSeqRef.current;
    const timer = setTimeout(async () => {
      try {
        const res = await portalFetchRaw("/api/customer-portal/loyalty/preview-redemption", {
          method: "POST",
          body: JSON.stringify({ orderTotalOre: baseTotalMinor, points: redeemPoints }),
        });
        if (seq !== previewSeqRef.current) return;
        if (!res.ok) {
          const body = await res.text().catch(() => "");
          setPreviewError(body || `HTTP ${res.status}`);
          setPreview(null);
          return;
        }
        const body = (await res.json()) as LoyaltyPreview;
        setPreview(body);
        setPreviewError(null);
      } catch (err) {
        if (seq !== previewSeqRef.current) return;
        setPreviewError(String(err));
        setPreview(null);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [showLoyalty, baseTotalMinor, redeemPoints]);

  // Ved bytte av produkt eller antall: clamp slider-verdien til den
  // nye max-grensen så vi ikke sender flere poeng enn det nye
  // baseTotalMinor tillater.
  useEffect(() => {
    if (!preview) return;
    const maxPointsByOrder = preview.valueOrePerPoint > 0
      ? Math.floor(preview.maxRedeemableOre / preview.valueOrePerPoint)
      : 0;
    const ceiling = Math.min(preview.balance, maxPointsByOrder);
    if (redeemPoints > ceiling) setRedeemPoints(Math.max(0, ceiling));
  }, [preview, redeemPoints]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedProduct) return;
    setBusy(true);
    setError(null);
    try {
      const acceptedPoints = preview?.acceptedPoints ?? 0;
      const submit: CheckoutSubmitRequest = {
        lines: [{ productId: selectedProduct.id, qty, unitPriceMinor: selectedProduct.priceMinor }],
        customer: { ...customer, country: "NO" },
        ...(showLoyalty && acceptedPoints > 0 ? { redeemPoints: acceptedPoints } : {}),
        ...(verifiedToken ? { verificationToken: verifiedToken } : {}),
      };
      const idempotencyKey = `royal-tan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const result = await sdk.submitCheckout(submit, idempotencyKey);
      sdk.trackEvent({
        eventName: "Purchase",
        eventId: result.orderId,
        valueMinor: result.totalMinor,
        currency: result.currency,
      }).catch(() => { /* tracking skal aldri blokkere kvitteringen */ });
      // Task #758 — videresend lojalitets-rabatt til kvitteringen via
      // sessionStorage. orderConfirmation slår opp samme verdi server-
      // side, men direkte-rendering uten ekstra DB-spørring gir en
      // raskere første visning.
      if (typeof window !== "undefined" && (result.loyaltyPointsRedeemed ?? 0) > 0) {
        try {
          window.sessionStorage.setItem(
            `royal-tan-loyalty-${result.orderId}`,
            JSON.stringify({
              loyaltyDiscountMinor: result.loyaltyDiscountMinor ?? 0,
              loyaltyPointsRedeemed: result.loyaltyPointsRedeemed ?? 0,
            }),
          );
        } catch {
          /* sessionStorage kan være blokkert i private mode — ikke kritisk */
        }
      }
      setLocation(`/takk/${encodeURIComponent(result.orderId)}`);
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }

  if (error && products.length === 0) {
    return <div className="rt-error" data-testid="text-bestill-error">{error}</div>;
  }

  return (
    <section data-testid="page-bestill">
      <h1>Bestill Ditt Produkt</h1>

      <form onSubmit={handleSubmit}>
        <div className="rt-card">
          <h2 style={{ marginTop: 0 }}>Produkt</h2>
          <div className="rt-form-row">
            <label htmlFor="produkt">Velg produkt</label>
            <select
              id="produkt"
              className="rt-select"
              value={selectedSlug ?? ""}
              onChange={(e) => {
                setSelectedSlug(e.target.value);
                // Task #899 — nytt produkt → start på primær-bildet.
                setActiveImageIdx(0);
              }}
              data-testid="select-produkt"
            >
              {products.map((p) => (
                <option key={p.id} value={p.slug}>
                  {p.name} — {(p.priceMinor / 100).toFixed(0)} {p.currency}
                </option>
              ))}
            </select>
          </div>
          <div className="rt-form-row">
            <label htmlFor="qty">Antall</label>
            <input
              id="qty"
              type="number"
              min={1}
              max={10}
              value={qty}
              onChange={(e) => setQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
              className="rt-input"
              data-testid="input-qty"
            />
          </div>
          {selectedProduct && (
            <ProductGallery
              product={selectedProduct}
              activeIdx={activeImageIdx}
              onSelectIdx={setActiveImageIdx}
            />
          )}
          {selectedProduct && (
            <p data-testid="text-total"><strong>Total:</strong> {(totalMinor / 100).toFixed(2)} {selectedProduct.currency}</p>
          )}
          {/* Task #1952 — Tydelig markering når prisen kommer fra en
              tildelt prisliste (B2B-avtalepris) i stedet for vanlig
              kampanje. Vi viser også original base-pris over-streket
              slik at kunden ser besparelsen. */}
          {selectedProduct && selectedProduct.priceSource?.kind === "price_list" && (
            <p data-testid="text-price-list-notice" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span
                data-testid="badge-bestill-price-list"
                style={{ fontSize: "0.78em", fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: "#3f2a16", color: "#f5e9d6" }}
              >
                Din avtalepris
              </span>
              <span className="rt-muted" style={{ fontSize: "0.85em" }}>
                Pris fra prislisten «{selectedProduct.priceSource.priceListName}».
              </span>
              {selectedProduct.comparePriceMinor != null && selectedProduct.comparePriceMinor > selectedProduct.priceMinor && (
                <span style={{ color: "#8a7a64", textDecoration: "line-through", fontSize: "0.85em" }}>
                  Veil. {(selectedProduct.comparePriceMinor / 100).toFixed(0)} {selectedProduct.currency}
                </span>
              )}
            </p>
          )}
        </div>

        {autoPromos && (autoPromos.matches.length > 0 || autoPromos.nearMisses.length > 0) && selectedProduct && (
          <AutoPromotionsCard
            promos={autoPromos}
            baseTotalMinor={baseTotalMinor}
            currency={selectedProduct.currency}
          />
        )}

        {meChecked && showLoyalty && preview?.available && preview.balance > 0 && (
          <LoyaltySliderCard
            preview={preview}
            redeemPoints={redeemPoints}
            onChange={setRedeemPoints}
            currency={selectedProduct?.currency ?? "NOK"}
            previewError={previewError}
          />
        )}

        {invoiceVerificationOn && !verifiedToken && (
          <div className="rt-card" data-testid="card-invoice-verification">
            <h2 style={{ marginTop: 0 }}>Bekreft mobilnummer</h2>
            <PhoneVerificationPanel
              initialPhone={customer.phone}
              onVerified={handleVerified}
              title={null}
            />
          </div>
        )}

        {invoiceVerificationOn && verifiedToken && (
          <div className="rt-card" data-testid="card-invoice-verified">
            <p style={{ margin: 0 }}>
              <strong>✓ Mobilnummer bekreftet.</strong> Vi har fylt ut det vi fant fra
              nummer-oppslaget — sjekk og rett om noe stemmer dårlig.
            </p>
          </div>
        )}

        <div
          className="rt-card"
          style={
            invoiceVerificationOn && !verifiedToken
              ? { opacity: 0.5, pointerEvents: "none" }
              : undefined
          }
          aria-disabled={invoiceVerificationOn && !verifiedToken ? true : undefined}
        >
          <h2 style={{ marginTop: 0 }}>Dine opplysninger</h2>
          <div className="rt-form-row">
            <label htmlFor="firstName">Fornavn</label>
            <input id="firstName" required className="rt-input" value={customer.firstName}
              onChange={(e) => setCustomer({ ...customer, firstName: e.target.value })}
              data-testid="input-firstName" />
          </div>
          <div className="rt-form-row">
            <label htmlFor="lastName">Etternavn</label>
            <input id="lastName" required className="rt-input" value={customer.lastName}
              onChange={(e) => setCustomer({ ...customer, lastName: e.target.value })}
              data-testid="input-lastName" />
          </div>
          <div className="rt-form-row">
            <label htmlFor="email">E-post</label>
            <input id="email" type="email" required className="rt-input" value={customer.email}
              onChange={(e) => setCustomer({ ...customer, email: e.target.value })}
              data-testid="input-email" />
          </div>
          <div className="rt-form-row">
            <label htmlFor="phone">Mobilnummer</label>
            <input id="phone" type="tel" required className="rt-input" value={customer.phone}
              onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
              data-testid="input-phone" />
          </div>
          <div className="rt-form-row">
            <label htmlFor="address">Adresse</label>
            <input id="address" required className="rt-input" value={customer.address}
              onChange={(e) => setCustomer({ ...customer, address: e.target.value })}
              data-testid="input-address" />
          </div>
          <div className="rt-form-row" style={{ display: "grid", gridTemplateColumns: "100px 1fr", gap: 12 }}>
            <div>
              <label htmlFor="zipCode">Postnr.</label>
              <input id="zipCode" required className="rt-input" value={customer.zipCode}
                onChange={(e) => setCustomer({ ...customer, zipCode: e.target.value })}
                data-testid="input-zipCode" />
            </div>
            <div>
              <label htmlFor="city">Sted</label>
              <input id="city" required className="rt-input" value={customer.city}
                onChange={(e) => setCustomer({ ...customer, city: e.target.value })}
                data-testid="input-city" />
            </div>
          </div>
        </div>

        <div className="rt-card">
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              data-testid="checkbox-terms"
            />
            <span>Jeg har lest og godtar <a href="/vilkar" target="_blank" rel="noreferrer">vilkårene</a> og <a href="/integritetspolicy" target="_blank" rel="noreferrer">personvernerklæringen</a>.</span>
          </label>
        </div>

        {error && <div className="rt-error" data-testid="text-submit-error">{error}</div>}

        <button
          type="submit"
          className="rt-button"
          disabled={busy || !selectedProduct || !acceptedTerms || (invoiceVerificationOn === true && !verifiedToken)}
          data-testid="button-submit"
        >
          {busy ? "Sender …" : `Bekreft bestilling — ${(totalMinor / 100).toFixed(2)} kr`}
        </button>
      </form>

      {/* Task #2204 — Godkjente video-anmeldelser fra kunder, vist
          som horisontal thumbnail-stripe under bestillings-skjemaet.
          Komponenten skjuler seg selv hvis det ikke finnes godkjente
          videoer eller `reviews`-featuren er av. */}
      <VideoReviews />
    </section>
  );
}

// Task #899 — Bestill-side galleri. Viser hovedbildet (= valgt
// thumbnail) over en stripe med thumbnails for hele `product.gallery`.
// Faller tilbake til `imageUrl` hvis fronten ikke har levert et galleri
// (gamle admin-data uten `product_images`-rader).
// Task #929 — Klikk på hovedbildet åpner lightbox med zoom og
// navigasjon mellom alle bildene i galleriet.
function ProductGallery({
  product,
  activeIdx,
  onSelectIdx,
}: {
  product: Product;
  activeIdx: number;
  onSelectIdx: (idx: number) => void;
}) {
  const gallery = product.gallery ?? [];
  const images =
    gallery.length === 0 && product.imageUrl
      ? [{ url: product.imageUrl, alt: product.imageAlt ?? null }]
      : gallery;
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const mainBtnRef = useRef<HTMLButtonElement | null>(null);
  if (images.length === 0) return null;
  const safeIdx = Math.min(Math.max(activeIdx, 0), images.length - 1);
  const active = images[safeIdx];
  const closeLightbox = () => {
    setLightboxOpen(false);
    requestAnimationFrame(() => mainBtnRef.current?.focus());
  };
  const activeKind = active.kind ?? "image";
  return (
    <div
      style={{ marginTop: 12 }}
      data-testid="wrap-product-image"
    >
      {activeKind === "video" ? (
        <video
          key={active.url}
          src={active.url}
          poster={active.posterUrl ?? undefined}
          controls
          playsInline
          preload="metadata"
          data-testid={`video-product-${product.slug}`}
          aria-label={active.alt ?? `${product.name} – video`}
          style={{
            display: "block",
            width: "100%",
            maxWidth: 320,
            height: "auto",
            borderRadius: 8,
            objectFit: "cover",
          }}
        />
      ) : activeKind === "spin360" ? (
        <Spin360
          key={active.url}
          src={active.url}
          poster={active.posterUrl ?? null}
          alt={active.alt ?? `${product.name} – 360°`}
          productSlug={product.slug}
          frameCount={active.frameCount ?? null}
        />
      ) : (
        <button
          ref={mainBtnRef}
          type="button"
          onClick={() => setLightboxOpen(true)}
          data-testid={`button-open-lightbox-${product.slug}`}
          aria-label={`Åpne større visning av ${active.alt ?? product.name}`}
          style={{
            display: "block",
            padding: 0,
            margin: 0,
            border: 0,
            background: "transparent",
            width: "100%",
            maxWidth: 320,
            cursor: "zoom-in",
            borderRadius: 8,
            overflow: "hidden",
          }}
        >
          <img
            src={active.url}
            alt={active.alt ?? product.name}
            data-testid={`img-product-${product.slug}`}
            style={{
              display: "block",
              width: "100%",
              height: "auto",
              borderRadius: 8,
              objectFit: "cover",
            }}
          />
        </button>
      )}
      {images.length > 1 && (
        <div
          data-testid={`thumbs-product-${product.slug}`}
          style={{
            display: "flex",
            gap: 8,
            marginTop: 8,
            flexWrap: "wrap",
          }}
        >
          {images.map((img, idx) => {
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
                aria-label={`Vis ${kind === "video" ? "video" : kind === "spin360" ? "360°-visning" : "bilde"} ${idx + 1} av ${images.length}`}
                aria-pressed={isActive}
                style={{
                  position: "relative",
                  padding: 0,
                  border: isActive ? "2px solid #8a5a2a" : "2px solid transparent",
                  background: thumbSrc ? "transparent" : "#3f2a16",
                  borderRadius: 6,
                  cursor: "pointer",
                  width: 56,
                  height: 56,
                  overflow: "hidden",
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
                      fontSize: 20,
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
                      right: 3,
                      bottom: 3,
                      padding: "1px 5px",
                      borderRadius: 999,
                      background: "rgba(63,42,22,0.9)",
                      color: "white",
                      fontSize: 9,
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
          images={images}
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
// dialogen, ESC og bakgrunnsklikk lukker.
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
  const [hoverZoom, setHoverZoom] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const [pinchScale, setPinchScale] = useState(1);
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const total = images.length;
  const current = images[activeIdx];

  const goPrev = () => onSelectIdx((activeIdx - 1 + total) % total);
  const goNext = () => onSelectIdx((activeIdx + 1) % total);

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

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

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
        background: "rgba(20, 14, 8, 0.92)",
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

// Task #1432 — frame-basert 360°-spinn (samme implementasjon som i
// `storefront-template/src/pages/Product.tsx`): kontrakten kan bære
// `frameCount`, ellers utleder vi det fra `naturalWidth/naturalHeight`
// (kvadratiske frames). Strip-en skaleres slik at én frame fyller
// containeren, og translateX hopper til nærmeste frame — det fjerner
// kant-hopp og gir jevn snap. Når komponenten kommer i view spilles
// det av en kort auto-spin (én runde) inntil brukeren tar over.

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
  const endDrag = () => {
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
        maxWidth: 320,
        aspectRatio: "1 / 1",
        overflow: "hidden",
        borderRadius: 8,
        background: poster ? `center/cover no-repeat url(${JSON.stringify(poster)})` : "#f1efe8",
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
          left: 6,
          bottom: 6,
          padding: "2px 7px",
          borderRadius: 999,
          background: "rgba(63,42,22,0.9)",
          color: "white",
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: "0.04em",
        }}
      >
        Dra · 360°
      </span>
    </div>
  );
}

// Task #1980 — "Aktive tilbud"-panel under prisen. Viser navn + beløp
// pr. matchende auto-promo, og en mindre liste over promotions som
// var nær treff (avslag-årsaker fra audience-evalueringen). Ingen
// kupongkode lekkes — `_AUTO_*`-koder er allerede sanitert til null
// av server-route-en før responsen sendes.
function AutoPromotionsCard({
  promos,
  baseTotalMinor,
  currency,
}: {
  promos: AutoPromotionResponse;
  baseTotalMinor: number;
  currency: string;
}) {
  function discountAmountKr(p: AutoPromotionMatch): string | null {
    if (p.discountType === "percentage") {
      const ore = Math.round((baseTotalMinor * p.discountValue) / 100);
      return `−${(ore / 100).toFixed(2)} ${currency}`;
    }
    if (p.discountType === "fixed_amount") {
      const ore = Math.min(p.discountValue, baseTotalMinor);
      return `−${(ore / 100).toFixed(2)} ${currency}`;
    }
    if (p.discountType === "free_shipping") {
      return "Gratis frakt";
    }
    return null;
  }
  return (
    <div className="rt-card" data-testid="card-auto-promotions">
      <h2 style={{ marginTop: 0 }}>Aktive tilbud</h2>
      {promos.matches.length === 0 ? (
        <p className="rt-muted" data-testid="text-auto-promos-empty" style={{ margin: 0 }}>
          Ingen automatiske rabatter aktive på denne kurven akkurat nå.
        </p>
      ) : (
        <ul
          data-testid="list-auto-promo-matches"
          style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}
        >
          {promos.matches.map((p) => {
            const amount = discountAmountKr(p);
            return (
              <li
                key={p.id}
                data-testid={`item-auto-promo-${p.id}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  padding: "8px 12px",
                  borderRadius: 8,
                  background: "#3f2a16",
                  color: "#f5e9d6",
                }}
              >
                <span data-testid={`text-auto-promo-name-${p.id}`}>
                  {p.name ?? "Automatisk rabatt"}
                </span>
                {amount && (
                  <strong data-testid={`text-auto-promo-amount-${p.id}`}>{amount}</strong>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {promos.nearMisses.length > 0 && (
        <details style={{ marginTop: 12 }} data-testid="details-auto-promo-near-misses">
          <summary style={{ cursor: "pointer" }}>
            Du var nær {promos.nearMisses.length} {promos.nearMisses.length === 1 ? "tilbud" : "tilbud"}
          </summary>
          <ul
            data-testid="list-auto-promo-near-misses"
            style={{ listStyle: "none", padding: 0, marginTop: 8, display: "grid", gap: 8 }}
          >
            {promos.nearMisses.map((p) => (
              <li
                key={p.id}
                data-testid={`item-auto-promo-miss-${p.id}`}
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px dashed #8a7a64",
                }}
              >
                <div data-testid={`text-auto-promo-miss-name-${p.id}`} style={{ fontWeight: 600 }}>
                  {p.name ?? "Automatisk rabatt"}
                </div>
                {p.reasons.length > 0 && (
                  <ul
                    data-testid={`list-auto-promo-miss-reasons-${p.id}`}
                    style={{ margin: "4px 0 0 16px", padding: 0, fontSize: "0.9em", color: "#8a7a64" }}
                  >
                    {p.reasons.map((r, idx) => (
                      <li key={`${r.rule}-${idx}`} data-testid={`text-auto-promo-miss-reason-${p.id}-${idx}`}>
                        {r.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

interface LoyaltySliderCardProps {
  preview: LoyaltyPreview;
  redeemPoints: number;
  onChange: (n: number) => void;
  currency: string;
  previewError: string | null;
}

function LoyaltySliderCard({ preview, redeemPoints, onChange, currency, previewError }: LoyaltySliderCardProps) {
  const maxPointsByOrder = preview.valueOrePerPoint > 0
    ? Math.floor(preview.maxRedeemableOre / preview.valueOrePerPoint)
    : 0;
  const ceiling = Math.max(0, Math.min(preview.balance, maxPointsByOrder));
  const discountKr = (preview.discountOre / 100).toFixed(2);
  return (
    <div className="rt-card" data-testid="card-loyalty-slider">
      <h2 style={{ marginTop: 0 }}>Bruk lojalitets-poeng</h2>
      <p className="rt-muted" data-testid="text-loyalty-balance" style={{ marginBottom: 12 }}>
        Du har {preview.balance.toLocaleString("nb-NO")} poeng tilgjengelig.
        Du kan bruke maks {ceiling.toLocaleString("nb-NO")} poeng på denne bestillingen
        ({preview.maxRedeemPct}% av ordresummen).
      </p>
      <div className="rt-form-row">
        <label htmlFor="loyalty-points">Antall poeng å bruke</label>
        <input
          id="loyalty-points"
          type="range"
          min={0}
          max={ceiling}
          step={1}
          value={redeemPoints}
          onChange={(e) => onChange(Math.max(0, parseInt(e.target.value, 10) || 0))}
          className="rt-input"
          data-testid="slider-loyalty-points"
          disabled={ceiling <= 0}
        />
      </div>
      <p data-testid="text-loyalty-summary">
        <strong>{preview.acceptedPoints.toLocaleString("nb-NO")} poeng</strong> ={" "}
        <span data-testid="text-loyalty-discount">−{discountKr} {currency}</span>
      </p>
      {previewError && <div className="rt-error" data-testid="text-loyalty-error">{previewError}</div>}
    </div>
  );
}
