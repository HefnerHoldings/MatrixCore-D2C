import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { sdk } from "@/lib/sdk";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";
import { ReferralShareCard } from "@/components/ReferralShareCard";
import { RatesFreshness } from "@/components/RatesFreshness";
import { useI18n } from "@/lib/i18n";
import type { OrderConfirmationResponse, OrderRecommendation } from "@matrixcore/storefront-sdk";

export default function Takk() {
  const [, params] = useRoute<{ orderId: string }>("/takk/:orderId");
  const orderId = params?.orderId;
  const [order, setOrder] = useState<OrderConfirmationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { formatPrice, t } = useI18n();
  useEffect(() => {
    if (!orderId) return;
    sdk.getOrderConfirmation(orderId).then(setOrder).catch((e) => setError(String(e)));
  }, [orderId]);
  if (error) return <div>Fant ikke ordren.</div>;
  if (!order) return <div>Laster ordrebekreftelse …</div>;
  return (
    <DesignSlotsProvider surface="page:takk">
    <section data-testid="page-takk">
      <DesignSlot id="takk-summary" label="Ordrebekreftelse" hint="Takke-melding + ordre-detaljer.">
        <h1>Takk for bestillingen!</h1>
        <p>Ordrenummer: <strong>{order.orderNumber}</strong></p>
        <p>Status: {order.status}</p>
        <p data-testid="text-order-total">
          Total: {formatPrice(order.totalMinor, order.currency)}
          {order.displayCurrency && order.displayCurrency !== order.currency && (
            <span data-testid="text-takk-display-currency" style={{ marginLeft: 6, color: "#666", fontSize: "0.9em" }}>
              (vist som {order.displayCurrency} i kassen)
            </span>
          )}
        </p>
        {/* Task #828 — informér eksplisitt at bokført valuta er ordrens
            (kan avvike fra det kunden ser hvis de har valgt visnings-
            valuta). */}
        <p data-testid="text-order-currency-notice" style={{ fontSize: "0.85em", color: "#666" }}>
          {t("checkout.order_currency_notice", { currency: order.currency })}
        </p>
      </DesignSlot>

      <DesignSlot id="takk-next-steps" label="Neste steg" hint="Hva skjer videre — sporing, e-post, kontakt." />

      <DesignSlot id="takk-upsell" label="Same-order-upsell" hint="Forslag som kan legges til samme ordre.">
        <SameOrderUpsell
          currency={order.currency}
          orderId={order.orderId}
          orderNumber={order.orderNumber}
          canAddLines={order.canAddLines}
          recommendations={order.recommendations}
          onOrderUpdated={setOrder}
        />
      </DesignSlot>

      <DesignSlot id="takk-share" label="Del / referral" hint="Inviter venner / del på sosiale medier.">
        <ReferralCardForOrder
          orderId={order.orderId}
          referralToken={order.referralToken}
          referralCode={order.referralCode}
          firstName={order.customer.firstName}
        />
      </DesignSlot>
    </section>
    </DesignSlotsProvider>
  );
}

function ReferralCardForOrder({
  orderId,
  referralToken,
  referralCode,
  firstName,
}: { orderId: string; referralToken?: string; referralCode?: string; firstName: string }) {
  // Task #805 — verve-koden er nå opprettet permanent ved ordre-fullføring
  // og kommer i ordrebekreftelses-responsen. Vi bruker den direkte når den
  // finnes; ellers faller vi tilbake til /referral/me-kallet (gamle ordrer
  // før hooken, eller ordrer uten kjent kunde-id).
  const [code, setCode] = useState<string | null>(referralCode ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (referralCode) {
      setCode(referralCode);
      return;
    }
    if (!referralToken) {
      setError("missing-token");
      return;
    }
    let cancelled = false;
    sdk.getMyReferralCode(orderId, referralToken)
      .then((r) => { if (!cancelled) setCode(r.code); })
      .catch((e) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, [orderId, referralToken, referralCode]);
  if (error) {
    return <p data-testid="text-referral-unavailable" style={{ fontSize: 12, color: "#888" }}>Verve-kode er ikke tilgjengelig for denne ordren ennå.</p>;
  }
  if (!code) return <p data-testid="text-referral-loading" style={{ fontSize: 12, color: "#888" }}>Henter verve-kode …</p>;
  return <ReferralShareCard code={code} firstName={firstName} />;
}

// Task #767 — Same-order-add.
//
// Anbefalingene kommer fra serveren (top-sellere siste 90 dager
// eksklusive produkter som allerede ligger på ordren) og knappen
// kaller POST /orders/:id/add-line. Server-svaret er hele den
// oppdaterte ordrebekreftelsen, så vi løfter den opp til Takk-siden
// via `onOrderUpdated` slik at totalen og linjene oppdateres uten
// ekstra runde.
function SameOrderUpsell({
  currency,
  orderId,
  orderNumber,
  canAddLines,
  recommendations,
  onOrderUpdated,
}: {
  currency: string;
  orderId: string;
  orderNumber: string;
  canAddLines: boolean;
  recommendations: OrderRecommendation[];
  onOrderUpdated: (order: OrderConfirmationResponse) => void;
}) {
  const { formatPrice } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!canAddLines) {
    return (
      <p data-testid="text-upsell-locked" style={{ fontSize: 12, color: "#888" }}>
        Ordren er allerede klargjort for forsendelse — vi kan ikke legge til flere
        varer på samme faktura nå.
      </p>
    );
  }
  if (recommendations.length === 0) {
    return (
      <p data-testid="text-upsell-empty" style={{ fontSize: 12, color: "#888" }}>
        Ingen tilleggs-forslag akkurat nå.
      </p>
    );
  }
  async function addToOrder(rec: OrderRecommendation) {
    setBusy(rec.productId);
    setError(null);
    try {
      const updated = await sdk.addOrderLine(orderId, {
        productId: rec.productId,
        qty: 1,
      });
      onOrderUpdated(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <aside
      data-testid="panel-same-order-upsell"
      style={{
        marginTop: 24,
        padding: "16px 18px",
        border: "1px solid #e5e5e5",
        borderRadius: 8,
        background: "#fafaf8",
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 4 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>
          Legg til i samme ordre
        </div>
        {/* Task #1415 — "Kurs sist oppdatert"-trust-signal også på
            same-order-upsell-kortene. Skjules på base-valuta. */}
        <RatesFreshness testIdSuffix="upsell" style={{ fontSize: 11 }} />
      </div>
      <div style={{ fontSize: 12, color: "#666", marginBottom: 12 }}>
        Disse går rett på samme faktura — ingen ny kasse, ingen nye fraktgebyr.
      </div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        {recommendations.map((rec) => (
          <li
            key={rec.productId}
            data-testid={`row-upsell-${rec.productId}`}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              background: "white",
              padding: "10px 12px",
              border: "1px solid #ececec",
              borderRadius: 6,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{rec.name}</div>
              <div style={{ fontSize: 11, color: "#777" }}>{rec.reason}</div>
              <div style={{ fontSize: 12, marginTop: 2 }}>
                {formatPrice(rec.priceMinor, currency)}
              </div>
            </div>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => addToOrder(rec)}
              data-testid={`button-add-${rec.productId}`}
              style={{
                background: "white",
                color: "#1c4f3a",
                border: "1px solid #1c4f3a",
                padding: "8px 14px",
                borderRadius: 6,
                fontSize: 13,
                fontWeight: 600,
                cursor: busy !== null ? "wait" : "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {busy === rec.productId ? "Legger til…" : "Legg til i ordren"}
            </button>
          </li>
        ))}
      </ul>
      <div style={{ fontSize: 10, color: "#999", marginTop: 10 }}>
        Ordre #{orderNumber} — varer som legges til havner på samme faktura.
      </div>
      {error && <p data-testid="text-upsell-error" style={{ fontSize: 11, color: "#a33", marginTop: 6 }}>{error}</p>}
    </aside>
  );
}
