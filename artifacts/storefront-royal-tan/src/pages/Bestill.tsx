import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import type { Product, CheckoutSubmitRequest } from "@matrixcore/storefront-sdk";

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
// på admin-host-en, ikke på storefront-en. Bruker samme env-base som
// MinSide for å treffe riktig host i begge dev/prod.
const ADMIN_BASE = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MATRIXCORE_BASE_URL ?? "";

interface PortalMe {
  customer: { id: string; email?: string | null };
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

  // Sjekk innlogging mot kunde-portalen. 401 ⇒ ikke logget inn ⇒
  // slider skjules fullstendig (ingen "vis preview"-knapp som
  // anonyme kunder kan trykke på).
  useEffect(() => {
    let cancelled = false;
    fetch(`${ADMIN_BASE}/api/customer-portal/me`, { credentials: "include" })
      .then(async (r) => {
        if (cancelled) return;
        if (r.status === 401 || !r.ok) {
          setMe(null);
        } else {
          const body = (await r.json().catch(() => null)) as PortalMe | null;
          setMe(body?.customer ?? null);
        }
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
        const res = await fetch(`${ADMIN_BASE}/api/customer-portal/loyalty/preview-redemption`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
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
      <h1>Bestill Royal Tan</h1>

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
        </div>

        {meChecked && showLoyalty && preview?.available && preview.balance > 0 && (
          <LoyaltySliderCard
            preview={preview}
            redeemPoints={redeemPoints}
            onChange={setRedeemPoints}
            currency={selectedProduct?.currency ?? "NOK"}
            previewError={previewError}
          />
        )}

        <div className="rt-card">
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
          disabled={busy || !selectedProduct || !acceptedTerms}
          data-testid="button-submit"
        >
          {busy ? "Sender …" : `Bekreft bestilling — ${(totalMinor / 100).toFixed(2)} kr`}
        </button>
      </form>
    </section>
  );
}

// Task #899 — Bestill-side galleri. Viser hovedbildet (= valgt
// thumbnail) over en stripe med thumbnails for hele `product.gallery`.
// Faller tilbake til `imageUrl` hvis fronten ikke har levert et galleri
// (gamle admin-data uten `product_images`-rader).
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
  if (images.length === 0) return null;
  const safeIdx = Math.min(Math.max(activeIdx, 0), images.length - 1);
  const active = images[safeIdx];
  return (
    <div
      style={{ marginTop: 12 }}
      data-testid="wrap-product-image"
    >
      <img
        src={active.url}
        alt={active.alt ?? product.name}
        data-testid={`img-product-${product.slug}`}
        style={{
          display: "block",
          width: "100%",
          maxWidth: 320,
          height: "auto",
          borderRadius: 8,
          objectFit: "cover",
        }}
      />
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
            return (
              <button
                key={`${img.url}-${idx}`}
                type="button"
                onClick={() => onSelectIdx(idx)}
                data-testid={`button-thumb-${product.slug}-${idx}`}
                aria-label={`Vis bilde ${idx + 1} av ${images.length}`}
                aria-pressed={isActive}
                style={{
                  padding: 0,
                  border: isActive ? "2px solid #8a5a2a" : "2px solid transparent",
                  background: "transparent",
                  borderRadius: 6,
                  cursor: "pointer",
                  width: 56,
                  height: 56,
                  overflow: "hidden",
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
