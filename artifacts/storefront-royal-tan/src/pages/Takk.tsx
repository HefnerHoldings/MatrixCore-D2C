import { useEffect, useState } from "react";
import { useRoute, Link } from "wouter";
import { sdk, FRONT_SLUG } from "@/lib/sdk";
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

  // Task #284 — når ordren tilhører en annen front enn den lokalt-
  // rendrede storefront-appen (Ditt Produkt), bytter vi ut den RT-spesifikke
  // rammen med en front-spesifikk visning: navnet på fronten i hilsen,
  // primærfargen som aksent, logo om tilgjengelig, og hjem-lenken peker
  // til fronten sitt eget domene istedenfor lokal `/`. I tillegg leser vi
  // facade-driven `confirmationContent` (hero-bilde, FAQ-seksjon, kryss-
  // salgs-produkter, frakt-/betalings-logoer) fra `front.confirmation
  // Content` og rendrer dem rundt selve ordrebekreftelsen. Ditt Produkt-
  // flyten er visuelt uendret så lenge det ikke ligger en
  // `confirmationContent`-konfig på Ditt Produkt-fronten.
  const front = order.front ?? null;
  const isCrossFront = front !== null && front.slug !== FRONT_SLUG;
  const frontName = front?.name ?? null;
  const frontHomeHref = isCrossFront && front?.domain ? `https://${front.domain}/` : "/";
  const accentColor = isCrossFront && front?.primaryColor ? front.primaryColor : undefined;
  const headingStyle = accentColor ? { color: accentColor } : undefined;
  const content = front?.confirmationContent ?? null;
  const hero = content?.hero ?? null;
  const faq = content?.faq ?? [];
  const crossSell = content?.crossSell ?? [];
  const paymentLogos = content?.paymentLogos ?? [];
  const shippingLogos = content?.shippingLogos ?? [];

  return (
    <section data-testid="page-takk" data-front-slug={front?.slug ?? FRONT_SLUG}>
      {isCrossFront && front?.logoUrl && (
        <img
          src={front.logoUrl}
          alt={frontName ?? ""}
          data-testid="img-takk-front-logo"
          style={{ maxHeight: 48, marginBottom: 12 }}
        />
      )}
      {hero && (hero.imageUrl || hero.title || hero.subtitle) && (
        <div
          data-testid="block-takk-hero"
          style={{
            marginBottom: 16,
            borderRadius: 8,
            overflow: "hidden",
            border: "1px solid var(--rt-line, #ececec)",
            background: "#fafaf8",
          }}
        >
          {hero.imageUrl && (
            <img
              src={hero.imageUrl}
              alt={hero.title ?? frontName ?? ""}
              data-testid="img-takk-hero"
              style={{ display: "block", width: "100%", height: "auto" }}
            />
          )}
          {(hero.title || hero.subtitle) && (
            <div style={{ padding: "12px 16px" }}>
              {hero.title && (
                <div data-testid="text-takk-hero-title" style={{ fontWeight: 600, fontSize: 18, ...(accentColor ? { color: accentColor } : {}) }}>
                  {hero.title}
                </div>
              )}
              {hero.subtitle && (
                <div data-testid="text-takk-hero-subtitle" style={{ fontSize: 14, color: "#555", marginTop: 4 }}>
                  {hero.subtitle}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <h1 style={headingStyle}>Takk, {order.customer.firstName}!</h1>
      <p data-testid="text-takk-greeting">
        {isCrossFront && frontName
          ? `Vi har mottatt bestillingen din hos ${frontName}.`
          : "Vi har mottatt bestillingen din."}
      </p>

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

      {(paymentLogos.length > 0 || shippingLogos.length > 0) && (
        <div
          data-testid="block-takk-logos"
          style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "center", margin: "16px 0" }}
        >
          {paymentLogos.length > 0 && (
            <div data-testid="block-takk-payment-logos" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#777" }}>Betaling:</span>
              {paymentLogos.map((logo, i) => (
                <img
                  key={`pay-${i}`}
                  src={logo.url}
                  alt={logo.alt}
                  data-testid={`img-takk-payment-logo-${i}`}
                  style={{ maxHeight: 24, width: "auto" }}
                />
              ))}
            </div>
          )}
          {shippingLogos.length > 0 && (
            <div data-testid="block-takk-shipping-logos" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#777" }}>Frakt:</span>
              {shippingLogos.map((logo, i) => (
                <img
                  key={`ship-${i}`}
                  src={logo.url}
                  alt={logo.alt}
                  data-testid={`img-takk-shipping-logo-${i}`}
                  style={{ maxHeight: 24, width: "auto" }}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {crossSell.length > 0 && (
        <section
          data-testid="block-takk-cross-sell"
          aria-label="Andre forslag"
          style={{ margin: "24px 0", padding: "16px 18px", border: "1px solid var(--rt-line, #ececec)", borderRadius: 8, background: "#fff" }}
        >
          <h3 style={{ marginTop: 0, marginBottom: 12, fontSize: 16, ...(accentColor ? { color: accentColor } : {}) }}>
            {isCrossFront && frontName ? `Mer fra ${frontName}` : "Du kan også like"}
          </h3>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 12 }}>
            {crossSell.map((item) => {
              const inner = (
                <>
                  {item.imageUrl && (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      data-testid={`img-takk-cross-sell-${item.productSlug}`}
                      style={{ width: "100%", height: "auto", display: "block", borderRadius: 6, marginBottom: 6 }}
                    />
                  )}
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{item.name}</div>
                </>
              );
              return (
                <li key={item.productSlug} data-testid={`item-takk-cross-sell-${item.productSlug}`}>
                  {item.href ? (
                    <a
                      href={item.href}
                      data-testid={`link-takk-cross-sell-${item.productSlug}`}
                      style={{ textDecoration: "none", color: "inherit" }}
                    >
                      {inner}
                    </a>
                  ) : (
                    inner
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {faq.length > 0 && (
        <section data-testid="block-takk-faq" style={{ margin: "24px 0" }}>
          <h3 style={{ marginBottom: 8, fontSize: 16, ...(accentColor ? { color: accentColor } : {}) }}>
            Vanlige spørsmål
          </h3>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {faq.map((item, i) => (
              <li
                key={`faq-${i}`}
                data-testid={`item-takk-faq-${i}`}
                style={{ border: "1px solid var(--rt-line, #ececec)", borderRadius: 6, padding: "10px 12px", background: "#fafaf8" }}
              >
                <details>
                  <summary
                    data-testid={`text-takk-faq-question-${i}`}
                    style={{ cursor: "pointer", fontWeight: 600, fontSize: 14 }}
                  >
                    {item.question}
                  </summary>
                  <div
                    data-testid={`text-takk-faq-answer-${i}`}
                    style={{ marginTop: 8, fontSize: 13, color: "#555", whiteSpace: "pre-wrap" }}
                  >
                    {item.answer}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isCrossFront ? (
        <a
          href={frontHomeHref}
          className="rt-button rt-button-secondary"
          data-testid="link-takk-front-home"
          style={accentColor ? { borderColor: accentColor, color: accentColor } : undefined}
        >
          Tilbake til {frontName ?? "forsiden"}
        </a>
      ) : (
        <Link href="/" className="rt-button rt-button-secondary" data-testid="link-takk-home">
          Tilbake til forsiden
        </Link>
      )}
    </section>
  );
}
