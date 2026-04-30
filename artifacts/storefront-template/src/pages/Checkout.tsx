import { useState } from "react";
import { sdk } from "@/lib/sdk";
import type { CheckoutDraftResponse } from "@matrixcore/storefront-sdk";

export default function Checkout() {
  const [draft, setDraft] = useState<CheckoutDraftResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>Kassen</h1>
      <button type="button" onClick={startDraft} disabled={busy}>Start checkout-draft</button>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      {draft && <pre>{JSON.stringify(draft, null, 2)}</pre>}
      <p><em>Submit krever fortsatt legacy /api/order/create — se docs/architecture/14-front-vs-admin.md.</em></p>
    </section>
  );
}
