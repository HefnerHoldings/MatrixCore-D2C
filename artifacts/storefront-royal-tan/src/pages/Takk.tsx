import { useEffect, useState } from "react";
import { useRoute, Link } from "wouter";
import { sdk } from "@/lib/sdk";
import type { OrderConfirmationResponse } from "@matrixcore/storefront-sdk";

interface SessionLoyalty {
  loyaltyDiscountMinor: number;
  loyaltyPointsRedeemed: number;
}

// Task #758 — leser hint Bestill.tsx skrev til sessionStorage rett
// før redirect. Dette gjør at kvitteringen kan vise rabatten umiddel-
// bart selv om orderConfirmation-kontrakten ikke ennå har rukket å
// returnere ledger-oppslaget. Når serveren også returnerer feltet
// foretrekker vi server-verdien (autoritativ).
function readSessionLoyalty(orderId: string): SessionLoyalty | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`royal-tan-loyalty-${orderId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionLoyalty>;
    const points = Number(parsed.loyaltyPointsRedeemed ?? 0);
    const discount = Number(parsed.loyaltyDiscountMinor ?? 0);
    if (!Number.isFinite(points) || !Number.isFinite(discount) || points <= 0) return null;
    return { loyaltyPointsRedeemed: points, loyaltyDiscountMinor: discount };
  } catch {
    return null;
  }
}

export default function Takk() {
  const [, params] = useRoute<{ orderId: string }>("/takk/:orderId");
  const orderId = params?.orderId;
  const [order, setOrder] = useState<OrderConfirmationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderId) return;
    sdk.getOrderConfirmation(orderId)
      .then(setOrder)
      .catch((e) => setError(String(e)));
  }, [orderId]);

  if (!orderId) {
    return (
      <section data-testid="page-takk-empty">
        <h1>Takk for bestillingen!</h1>
        <p>Du får en bekreftelse på e-post om kort tid.</p>
        <Link href="/" className="rt-button">Tilbake til forsiden</Link>
      </section>
    );
  }

  if (error) return <div className="rt-error" data-testid="text-takk-error">Fant ikke ordren ({error}).</div>;
  if (!order) return <div className="rt-card">Laster ordrebekreftelse …</div>;

  // Server-verdi (autoritativ) først, sessionStorage som fallback for å
  // unngå et kort vindu der serveren ikke har lest tilbake ennå.
  const sessionLoyalty = readSessionLoyalty(orderId);
  const loyaltyPointsRedeemed = order.loyaltyPointsRedeemed ?? sessionLoyalty?.loyaltyPointsRedeemed ?? 0;
  const loyaltyDiscountMinor = order.loyaltyDiscountMinor ?? sessionLoyalty?.loyaltyDiscountMinor ?? 0;
  const showLoyalty = loyaltyPointsRedeemed > 0 && loyaltyDiscountMinor > 0;
  const subtotalMinor = order.totalMinor + (showLoyalty ? loyaltyDiscountMinor : 0);

  return (
    <section data-testid="page-takk">
      <h1>Takk, {order.customer.firstName}!</h1>
      <p>Vi har mottatt bestillingen din.</p>

      <div className="rt-card">
        <h2 style={{ marginTop: 0 }}>Ordrenummer {order.orderNumber}</h2>
        <p className="rt-muted" data-testid="text-order-status">Status: {order.status}</p>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th align="left" style={{ padding: 8, borderBottom: "1px solid var(--rt-line)" }}>Produkt</th>
              <th align="right" style={{ padding: 8, borderBottom: "1px solid var(--rt-line)" }}>Antall</th>
              <th align="right" style={{ padding: 8, borderBottom: "1px solid var(--rt-line)" }}>Pris</th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((l, i) => (
              <tr key={i} data-testid={`row-orderline-${i}`}>
                <td style={{ padding: 8 }}>{l.name}</td>
                <td align="right" style={{ padding: 8 }}>{l.qty}</td>
                <td align="right" style={{ padding: 8 }}>{(l.unitPriceMinor * l.qty / 100).toFixed(2)} {order.currency}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {showLoyalty && (
              <>
                <tr data-testid="row-takk-subtotal">
                  <td colSpan={2} align="right" style={{ padding: 8 }}>Sum</td>
                  <td align="right" style={{ padding: 8 }} data-testid="text-takk-subtotal">
                    {(subtotalMinor / 100).toFixed(2)} {order.currency}
                  </td>
                </tr>
                <tr data-testid="row-takk-loyalty-discount">
                  <td colSpan={2} align="right" style={{ padding: 8 }}>
                    Lojalitets-poeng ({loyaltyPointsRedeemed.toLocaleString("nb-NO")} p)
                  </td>
                  <td align="right" style={{ padding: 8 }} data-testid="text-takk-loyalty-discount">
                    −{(loyaltyDiscountMinor / 100).toFixed(2)} {order.currency}
                  </td>
                </tr>
              </>
            )}
            <tr>
              <td colSpan={2} align="right" style={{ padding: 8, fontWeight: 600 }}>Total</td>
              <td align="right" style={{ padding: 8, fontWeight: 600 }} data-testid="text-takk-total">
                {(order.totalMinor / 100).toFixed(2)} {order.currency}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p className="rt-muted">
        En kvittering er sendt til {order.customer.email}.
      </p>
      <Link href="/" className="rt-button rt-button-secondary">Tilbake til forsiden</Link>
    </section>
  );
}
