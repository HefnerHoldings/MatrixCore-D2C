import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled, type CheckoutDraftResponse } from "@matrixcore/storefront-sdk";
import { BundleBlock, type BundleViewModel } from "@/components/BundleBlock";
import { useBundles } from "@/hooks/useBundles";
import {
  getCart,
  removeCartLine,
  clearCart,
  addBundleToCart,
  type CartSnapshot,
} from "@/lib/cart";

function fmt(minor: number, currency = "NOK"): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

export default function Checkout() {
  const [draft, setDraft] = useState<CheckoutDraftResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const [cart, setCart] = useState<CartSnapshot>(() => getCart());
  const { bundles: suggestedBundles } = useBundles();
  const [, setLocation] = useLocation();

  // Re-les kurv når komponenten mountes (kommer ofte fra produktside).
  useEffect(() => { setCart(getCart()); }, []);

  async function startDraft() {
    setBusy(true);
    setError(null);
    try {
      const lines = cart.lines.length > 0
        ? cart.lines.map((l) => ({
            productId: l.sku,
            qty: l.qty,
            unitPriceMinor: l.unitPriceMinor ?? 0,
            bundleId: l.fromBundleId ?? null,
            bundleSku: l.fromBundleSku ?? null,
            bundleInstanceId: l.fromBundleInstanceId ?? null,
          }))
        : [{ productId: "demo-product", qty: 1, unitPriceMinor: 19900 }];
      const d = await sdk.createCheckoutDraft({ lines, customer: {} });
      setDraft(d);
      // Tøm kurven etter vellykket draft-opprettelse.
      if (cart.lines.length > 0) {
        clearCart();
        setCart(getCart());
      }
    } catch (e) {
      if (isFeatureDisabled(e, "checkout")) {
        setDisabled(true);
      } else {
        setError(String(e));
      }
    } finally {
      setBusy(false);
    }
  }

  function removeLine(id: string) {
    removeCartLine(id);
    setCart(getCart());
  }

  function onAddSuggestedBundle(b: BundleViewModel) {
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
    setCart(getCart());
    // Hold brukeren på kasse-siden; lukk evt. naviger til seg selv for
    // å rydde query-params.
    setLocation("/kasse");
  }

  if (disabled) {
    return (
      <section>
        <h1>Kassen</h1>
        <aside
          role="status"
          data-testid="banner-checkout-disabled"
          style={{
            border: "1px solid #d9d9d9",
            background: "#f7f7f5",
            color: "#444",
            padding: "0.75rem 1rem",
            borderRadius: 6,
            margin: "0.5rem 0",
          }}
        >
          <strong>Kassen er ikke tilgjengelig på denne butikken.</strong>
          <div style={{ fontSize: "0.9em", opacity: 0.8, marginTop: "0.25rem" }}>
            Butikken har slått av denne funksjonen.
          </div>
        </aside>
      </section>
    );
  }

  return (
    <section>
      <h1>Kassen</h1>

      {cart.lines.length > 0 ? (
        <div data-testid="block-cart">
          <h2>Din kurv</h2>
          <ul data-testid="list-cart-lines" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {cart.lines.map((l) => (
              <li
                key={l.id}
                data-testid={`row-cart-${l.id}`}
                style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #eee", padding: "0.4rem 0" }}
              >
                <span>
                  {l.name ?? l.sku} × {l.qty}
                  {l.fromBundleSku && (
                    <em data-testid={`text-cart-from-bundle-${l.id}`} style={{ marginLeft: 8, color: "#475569", fontSize: "0.85em" }}>
                      (bundle {l.fromBundleSku})
                    </em>
                  )}
                </span>
                <span>
                  <span data-testid={`text-cart-line-price-${l.id}`} style={{ marginRight: 12 }}>
                    {fmt((l.unitPriceMinor ?? 0) * l.qty)}
                  </span>
                  <button
                    type="button"
                    data-testid={`button-cart-remove-${l.id}`}
                    onClick={() => removeLine(l.id)}
                  >
                    Fjern
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <p>
            <strong data-testid="text-cart-total">Sum: {fmt(cart.totalMinor)}</strong>
          </p>
        </div>
      ) : (
        <p data-testid="text-cart-empty"><em>Kurven er tom.</em></p>
      )}

      <button type="button" onClick={startDraft} disabled={busy} data-testid="button-checkout-start">
        Start checkout-draft
      </button>
      {error && <p style={{ color: "crimson" }} data-testid="text-checkout-error">{error}</p>}
      {draft && <pre data-testid="text-checkout-draft">{JSON.stringify(draft, null, 2)}</pre>}

      {suggestedBundles.length > 0 && (
        <div data-testid="block-checkout-bundles" style={{ marginTop: 24 }}>
          <BundleBlock
            bundles={suggestedBundles}
            heading="Legg til før du fullfører"
            onAddBundle={onAddSuggestedBundle}
          />
        </div>
      )}

      <p style={{ marginTop: 16 }}>
        <em>Submit krever fortsatt legacy /api/order/create — se docs/architecture/14-front-vs-admin.md.</em>
      </p>
    </section>
  );
}
