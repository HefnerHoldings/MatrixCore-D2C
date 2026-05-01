import { useState } from "react";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled, type CheckoutDraftResponse } from "@matrixcore/storefront-sdk";

export default function Checkout() {
  const [draft, setDraft] = useState<CheckoutDraftResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [disabled, setDisabled] = useState(false);

  async function startDraft() {
    setBusy(true);
    setError(null);
    try {
      const d = await sdk.createCheckoutDraft({
        lines: [{ productId: "demo-product", qty: 1, unitPriceMinor: 19900 }],
        customer: {},
      });
      setDraft(d);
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
      <button type="button" onClick={startDraft} disabled={busy} data-testid="button-checkout-start">Start checkout-draft</button>
      {error && <p style={{ color: "crimson" }} data-testid="text-checkout-error">{error}</p>}
      {draft && <pre data-testid="text-checkout-draft">{JSON.stringify(draft, null, 2)}</pre>}
      <p><em>Submit krever fortsatt legacy /api/order/create — se docs/architecture/14-front-vs-admin.md.</em></p>
    </section>
  );
}
