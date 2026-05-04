import { useEffect, useState } from "react";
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

export default function Bestill() {
  const [, setLocation] = useLocation();
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [customer, setCustomer] = useState<CustomerForm>(EMPTY_CUSTOMER);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const selectedProduct = products.find((p) => p.slug === selectedSlug) ?? null;
  const totalMinor = selectedProduct ? selectedProduct.priceMinor * qty : 0;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedProduct) return;
    setBusy(true);
    setError(null);
    try {
      const submit: CheckoutSubmitRequest = {
        lines: [{ productId: selectedProduct.id, qty, unitPriceMinor: selectedProduct.priceMinor }],
        customer: { ...customer, country: "NO" },
      };
      const idempotencyKey = `royal-tan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const result = await sdk.submitCheckout(submit, idempotencyKey);
      sdk.trackEvent({
        eventName: "Purchase",
        eventId: result.orderId,
        valueMinor: result.totalMinor,
        currency: result.currency,
      }).catch(() => { /* tracking skal aldri blokkere kvitteringen */ });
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
              onChange={(e) => setSelectedSlug(e.target.value)}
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
          {selectedProduct && selectedProduct.imageUrl && (
            <div style={{ marginTop: 12 }} data-testid="wrap-product-image">
              <img
                src={selectedProduct.imageUrl}
                alt={selectedProduct.imageAlt ?? selectedProduct.name}
                data-testid={`img-product-${selectedProduct.slug}`}
                style={{
                  display: "block",
                  width: "100%",
                  maxWidth: 320,
                  height: "auto",
                  borderRadius: 8,
                  objectFit: "cover",
                }}
              />
            </div>
          )}
          {selectedProduct && (
            <p data-testid="text-total"><strong>Total:</strong> {(totalMinor / 100).toFixed(2)} {selectedProduct.currency}</p>
          )}
        </div>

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
