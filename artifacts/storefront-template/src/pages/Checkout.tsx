import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import {
  isFeatureDisabled,
  type CheckoutDraftResponse,
  type FrontCapabilities,
} from "@matrixcore/storefront-sdk";
import { BundleBlock, type BundleViewModel } from "@/components/BundleBlock";
import { formatRelativeFetched } from "@/components/LocalePicker";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";
import { RecommendationBlock } from "@/components/RecommendationBlock";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { useAdminPreview } from "@/hooks/useAdminPreview";
import { useBundles } from "@/hooks/useBundles";
import { useTracking } from "@/hooks/useTracking";
import { useI18n } from "@/lib/i18n";
import {
  getCart,
  removeCartLine,
  clearCart,
  addBundleToCart,
  type CartSnapshot,
} from "@/lib/cart";

interface RedeemPreview {
  available: boolean;
  balance: number;
  acceptedPoints: number;
  discountOre: number;
  maxRedeemableOre: number;
  maxRedeemPct: number;
  valueOrePerPoint: number;
}

interface DiscountApplied {
  code: string;
  discountAmount: number;
  freeShipping: boolean;
}

interface GiftCardApplied {
  code: string;
  balanceOre: number;
  applicableOre: number;
  currency: string;
  expiresAt: string | null;
}

export default function Checkout() {
  const [draft, setDraft] = useState<CheckoutDraftResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [disabled, setDisabled] = useState(false);
  // Task #572 — settes hvis sdk.createCheckoutDraft kaster
  // FeatureDisabledError("subscriptions"). Vises bare når kurven faktisk
  // har en abonnements-linje, slik at engangs-ordre ikke ser banneret.
  const [subscriptionsForcedDisabled, setSubscriptionsForcedDisabled] = useState(false);
  const [cart, setCart] = useState<CartSnapshot>(() => getCart());
  const { bundles: suggestedBundles, disabled: bundlesDisabled } = useBundles();
  const [, setLocation] = useLocation();
  const [caps, setCaps] = useState<FrontCapabilities | null>(null);
  const adminPreview = useAdminPreview();
  // Tracking — `track` er stabil (useCallback med [] deps i useTracking)
  // så useEffect-trigger kun ved mount, og purchase fyrer etter at
  // draft-svaret faktisk har kommet tilbake.
  const { track } = useTracking();
  // Guard mot dobbel begin_checkout: én per komponent-lifecycle, uavhengig
  // av re-renders eller side-eksterne useEffect-deps som måtte endre seg.
  const beginCheckoutSentRef = useRef(false);
  const [points, setPoints] = useState(0);
  const [preview, setPreview] = useState<RedeemPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  // Rabattkode-state: rå input + preview-resultatet fra /apply.
  const [discountInput, setDiscountInput] = useState("");
  const [discount, setDiscount] = useState<DiscountApplied | null>(null);
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [discountBusy, setDiscountBusy] = useState(false);
  // gavekort-state: kunde skriver inn kode, vi pre-validerer
  // mot /api/storefront/v1/gift-card/apply for å vise saldo + applicable
  // beløp. Faktisk debet skjer atomisk på server-siden ved submit.
  const [giftCardInput, setGiftCardInput] = useState("");
  const [giftCard, setGiftCard] = useState<GiftCardApplied | null>(null);
  const [giftCardError, setGiftCardError] = useState<string | null>(null);
  const [giftCardBusy, setGiftCardBusy] = useState(false);
  const {
    locale,
    currency: displayCurrency,
    baseCurrency,
    supportedCurrencies,
    setCurrency,
    formatPrice,
    ratesFetchedAt,
    t,
  } = useI18n();
  // Task #940 — vis "Kurs sist oppdatert"-merket også i kurv-blokken og
  // i totals-summary, samme trust-signal som currency-velgeren bruker.
  // Skjul når vi viser base-valutaen eller fronten kjører manuell rateMode
  // (ratesFetchedAt = null), slik at det ikke flikker for NOK-kunder.
  const showRatesFreshness =
    !!ratesFetchedAt &&
    displayCurrency !== baseCurrency &&
    supportedCurrencies.length > 1;
  const ratesFetchedRelative = ratesFetchedAt
    ? formatRelativeFetched(ratesFetchedAt)
    : "";
  const ratesFetchedAbsolute = ratesFetchedAt
    ? new Date(ratesFetchedAt).toLocaleString("nb-NO")
    : "";
  const ratesFreshnessTitle = showRatesFreshness
    ? `Kursen ble sist oppdatert ${ratesFetchedRelative} (${ratesFetchedAbsolute})`
    : undefined;
  const fmt = (minor: number, fromCurrency = "NOK") => formatPrice(minor, fromCurrency);
  // Pre-applied kode fra Quiz-trakten — ligger i sessionStorage og
  // skal automatisk fylle ut feltet og forsøke å validere én gang
  // når komponenten mounter.
  // Task #1964 — Forhåndsvisning fra admin: ?preview_code=XXX gir admin
  // mulighet til å åpne storefront med en spesifikk kode forhånds-applisert.
  // Vi prefererer URL-param over sessionStorage (Quiz-trakt), siden admin
  // som tester typisk åpner i ny fane / inkognito der storage ofte er tom.
  const [pendingQuizCode, setPendingQuizCode] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const previewCode = params.get("preview_code");
      if (previewCode && previewCode.trim()) return previewCode.trim().toUpperCase();
      return sessionStorage.getItem("mc_pending_discount_code");
    } catch { return null; }
  });

  useEffect(() => { setCart(getCart()); }, []);

  // begin_checkout — fyrer én gang per kasse-mount så lenge kurven har
  // minst én linje (ellers er det ingen "checkout" å begynne på).
  // Re-renders trigger ikke nytt event fordi vi gater på en ref.
  useEffect(() => {
    if (beginCheckoutSentRef.current) return;
    if (cart.lines.length === 0) return;
    beginCheckoutSentRef.current = true;
    void track({
      eventName: "begin_checkout",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      valueMinor: cart.totalMinor,
      payload: { lineCount: cart.lines.length },
    });
  }, [cart.lines.length, cart.totalMinor, track]);
  useEffect(() => {
    if (!pendingQuizCode) return;
    setDiscountInput(pendingQuizCode);
    try { sessionStorage.removeItem("mc_pending_discount_code"); } catch { /* ignorer */ }
  }, [pendingQuizCode]);
  useEffect(() => {
    let cancelled = false;
    if (typeof (sdk as { getCapabilities?: () => Promise<FrontCapabilities> }).getCapabilities === "function") {
      (sdk as { getCapabilities: () => Promise<FrontCapabilities> })
        .getCapabilities()
        .then((c) => !cancelled && setCaps(c))
        .catch(() => { /* express-blokken faller bort hvis capabilities mangler */ });
    }
    return () => { cancelled = true; };
  }, []);

  const expressEnabled =
    caps != null &&
    caps.features.express_checkout !== false &&
    caps.features.invoice_only !== true;

  const orderTotalOre = cart.totalMinor || 0;

  // Task #822 — BNPL-metoder fra /api/checkout/policy (filtrert per beløp).
  interface BnplOption { method: string; label: string; minOrderMinor: number; maxOrderMinor: number; installmentMonths: number; monthlyEstimateMinor: number | null }
  const [bnplOptions, setBnplOptions] = useState<BnplOption[]>([]);
  const [selectedBnpl, setSelectedBnpl] = useState<string | null>(null);
  useEffect(() => {
    if (orderTotalOre <= 0 || !caps?.frontId) {
      setBnplOptions([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/checkout/policy?frontId=${encodeURIComponent(caps.frontId!)}&orderTotalMinor=${orderTotalOre}&orderLines=${cart.lines.length}`,
          { credentials: "include" },
        );
        if (!res.ok) return;
        const data = (await res.json()) as { bnplMethods?: BnplOption[] };
        if (!cancelled) setBnplOptions(Array.isArray(data.bnplMethods) ? data.bnplMethods : []);
      } catch {
        if (!cancelled) setBnplOptions([]);
      }
    })();
    return () => { cancelled = true; };
  }, [caps?.frontId, orderTotalOre, cart.lines.length]);

  // Auto-apply pending Quiz-trakt-kode når kurven har minst én linje.
  // Bruker `discount`-state og `pendingQuizCode` som guards så vi bare
  // kaller serveren én gang.
  useEffect(() => {
    if (!pendingQuizCode) return;
    if (orderTotalOre <= 0) return;
    if (discount !== null || discountBusy) return;
    void applyDiscount(pendingQuizCode).then(() => setPendingQuizCode(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuizCode, orderTotalOre]);

  useEffect(() => {
    if (orderTotalOre <= 0) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/customer-portal/loyalty/preview-redemption", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderTotalOre, points }),
        });
        if (!res.ok) {
          if (!cancelled) setPreviewError(res.status === 401 ? "Logg inn for å bruke poeng" : "Kunne ikke hente saldo");
          return;
        }
        const data = (await res.json()) as RedeemPreview;
        if (!cancelled) {
          setPreview(data);
          setPreviewError(null);
        }
      } catch {
        if (!cancelled) setPreviewError("Kunne ikke hente saldo");
      }
    })();
    return () => { cancelled = true; };
  }, [points, orderTotalOre]);

  // Preview-validering mot /api/discount-codes/apply (ingen innløsning).
  async function applyDiscount(codeOverride?: string) {
    const override = typeof codeOverride === "string" ? codeOverride : undefined;
    const code = (override ?? discountInput).trim();
    if (!code) return;
    setDiscountBusy(true);
    setDiscountError(null);
    try {
      // Scope-validering på serveren matcher mot product UUID — bruk
      // productId fra cart-linjen og fall tilbake til SKU bare for eldre
      // (bundle-) linjer som ikke har lagret produkt-id.
      const productIds = cart.lines
        .map((l) => l.productId ?? l.sku)
        .filter((s): s is string => !!s);
      const res = await fetch("/api/discount-codes/apply", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          orderAmount: orderTotalOre,
          frontId: caps?.frontId ?? null,
          productIds,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        code?: string;
        discountAmount?: number;
        freeShipping?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setDiscount(null);
        setDiscountError(data.error ?? "Ugyldig rabattkode");
        return;
      }
      setDiscount({
        code: data.code ?? code.toUpperCase(),
        discountAmount: data.discountAmount ?? 0,
        freeShipping: data.freeShipping ?? false,
      });
    } catch {
      setDiscount(null);
      setDiscountError("Kunne ikke validere rabattkode");
    } finally {
      setDiscountBusy(false);
    }
  }

  function clearDiscount() {
    setDiscount(null);
    setDiscountError(null);
    setDiscountInput("");
  }

  // pre-validerer gavekort-koden mot serveren. Returnerer
  // saldo + applicable beløp (lavest av saldo og ordretotal). Ingen
  // debet skjer her — kortet trekkes atomisk i ordre-tx på submit.
  async function applyGiftCard() {
    const code = giftCardInput.trim();
    if (!code) return;
    setGiftCardBusy(true);
    setGiftCardError(null);
    try {
      const res = await fetch("/api/storefront/v1/gift-card/apply", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, orderTotalOre: orderTotalOre }),
      });
      if (!res.ok) {
        setGiftCard(null);
        setGiftCardError(res.status === 404 ? "Gavekortet finnes ikke eller er ikke gyldig" : "Kunne ikke validere gavekort");
        return;
      }
      const data = (await res.json()) as GiftCardApplied;
      setGiftCard(data);
    } catch {
      setGiftCard(null);
      setGiftCardError("Kunne ikke validere gavekort");
    } finally {
      setGiftCardBusy(false);
    }
  }

  function clearGiftCard() {
    setGiftCard(null);
    setGiftCardError(null);
    setGiftCardInput("");
  }

  async function startDraft() {
    if (cart.lines.length === 0) {
      setError("Handlekurven er tom. Legg til minst ett produkt før du går til kassen.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const lines = cart.lines.map((l) => ({
        productId: l.sku,
        qty: l.qty,
        unitPriceMinor: l.unitPriceMinor ?? 0,
        bundleId: l.fromBundleId ?? null,
        bundleSku: l.fromBundleSku ?? null,
        bundleInstanceId: l.fromBundleInstanceId ?? null,
      }));
      const d = await sdk.createCheckoutDraft({
        lines,
        customer: {},
        discountCode: discount?.code ?? null,
        // sender gavekort-koden + ønsket trekk. Server-siden
        // re-validerer og kaller redeemGiftCardInTx atomisk i ordre-tx.
        giftCardCode: giftCard?.code ?? null,
        appliedAmountOre: giftCard?.applicableOre ?? null,
        bnplMethod: selectedBnpl as "klarna_pay_later" | "klarna_pay_over_time" | "vipps_senere" | null,
        // Task #828 — fortell serveren hvilken valuta + locale kunden så
        // i kassen, så `orders.display_currency`/`display_locale` kan
        // lagres for kvitteringer/fronts som veksler valuta visuelt.
        displayCurrency,
        displayLocale: locale,
      });
      setDraft(d);
      // purchase — fyrer én gang per vellykket bestilling. Vi bruker
      // draft-svaret som kvittering siden submit fortsatt går mot
      // legacy /api/order/create (se note nederst); draftId er en
      // gyldig UUID og passerer trackingEventRequest.orderId-felten.
      void track({
        eventName: "purchase",
        url: typeof window !== "undefined" ? window.location.pathname : null,
        orderId: d.draftId,
        valueMinor: d.totalMinor,
        currency: d.currency,
        payload: {
          draftId: d.draftId,
          lineCount: cart.lines.length,
          discountCode: discount?.code ?? null,
          giftCardCode: giftCard?.code ?? null,
        },
      });
      if (cart.lines.length > 0) {
        clearCart();
        setCart(getCart());
      }
    } catch (e) {
      if (isFeatureDisabled(e, "checkout")) setDisabled(true);
      else if (isFeatureDisabled(e, "subscriptions")) setSubscriptionsForcedDisabled(true);
      else setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  function removeLine(id: string) {
    removeCartLine(id);
    setCart(getCart());
  }

  function onAddSuggestedBundle(b: BundleViewModel) {
    // Task #1977 — Bundle B-4: forward variant-valg fra BundleCard
    // (samme mønster som PDP) inkludert `bundleComponentId`.
    const selected = (b as unknown as {
      _selectedVariants?: Record<string, { variantSku: string; priceAdjustmentMinor: number | null }>;
    })._selectedVariants ?? {};
    addBundleToCart({
      bundleId: b.id,
      bundleSku: b.bundleSku,
      bundlePriceMinor: b.bundlePriceMinor ?? null,
      components: b.components.map((c, i) => {
        const cid = c.bundleComponentId ?? `${c.componentSku}-${i}`;
        const sel = selected[cid];
        return {
          bundleComponentId: c.bundleComponentId ?? "",
          componentSku: c.componentSku,
          quantity: c.quantity,
          name: c.name ?? null,
          unitPriceMinor: c.unitPriceMinor ?? null,
          variantSku: sel?.variantSku || null,
          variantPriceAdjustmentMinor: sel?.priceAdjustmentMinor ?? null,
        };
      }),
    });
    setCart(getCart());
    setLocation("/kasse");
  }

  // Task #591 — i admin-iframen avgjør vi tomt-tilstand allerede fra
  // capabilities-svaret (uten å vente på at kunden faktisk klikker
  // "start checkout"), så pilot-redaktører ser at kassen er av per
  // front. Live storefront beholder dagens flyt: banneret vises først
  // når sdk.createCheckoutDraft kaster FeatureDisabledError("checkout").
  const checkoutDisabled =
    disabled || (adminPreview && caps?.features.checkout === false);
  if (checkoutDisabled) {
    return (
      <section>
        <h1>{t("checkout.title")}</h1>
        <FeatureOffBanner feature="checkout" />
      </section>
    );
  }

  const maxPts = preview?.available ? Math.floor(preview.maxRedeemableOre / Math.max(1, preview.valueOrePerPoint)) : 0;
  const accepted = preview?.acceptedPoints ?? 0;
  const discountOre = preview?.discountOre ?? 0;
  const codeDiscountOre = discount?.discountAmount ?? 0;
  // gavekort-trekket cappes mot ordretotal etter alle andre
  // rabatter (server gjør samme cap autoritativt i ordre-tx).
  const giftCardAppliedOre = giftCard
    ? Math.min(giftCard.applicableOre, Math.max(0, orderTotalOre - discountOre - codeDiscountOre))
    : 0;
  const totalAfterOre = Math.max(0, orderTotalOre - discountOre - codeDiscountOre - giftCardAppliedOre);

  // Task #572 — har kurven minst én abonnements-linje? Banneret skal
  // bare vises i abonnements-flyten; engangs-ordre er ikke berørt av
  // at fronten har skrudd av "subscriptions"-featuren.
  const hasSubscriptionLine = cart.lines.some((l) => l.isSubscription === true);
  const subscriptionsCapDisabled = caps?.features.subscriptions === false;
  const subscriptionsBlocked =
    hasSubscriptionLine && (subscriptionsCapDisabled || subscriptionsForcedDisabled);
  // Trim for å beskytte mot tomme strenger / kun-mellomrom-overrides;
  // FeatureOffBanner faller tilbake til default-tekst når title=undefined.
  const subscriptionsCustomMessage =
    caps?.disabledMessages?.subscriptions?.trim() || undefined;
  // Task #574 — under-tekst-overstyring; FeatureOffBanner faller tilbake
  // til default-fallback ("Butikken har slått av denne funksjonen.") når
  // undefined.
  const subscriptionsCustomDescription =
    caps?.disabledDescriptions?.subscriptions?.trim() || undefined;

  return (
    <DesignSlotsProvider surface="page:checkout">
    <section data-testid="page-checkout">
      <h1 data-testid="text-checkout-title">{t("checkout.title")}</h1>
      {subscriptionsBlocked && (
        <FeatureOffBanner
          feature="subscriptions"
          title={subscriptionsCustomMessage}
          description={subscriptionsCustomDescription}
        />
      )}
      <DesignSlot id="checkout-trust" label="Kasse-trust-strip" hint="Trygghets-elementer (sikker betaling, fri retur, kontakt)." />

      {/* Task #894 — Visningsvaluta-velger i kassen. Render-gated på
          antall støttede valutaer (samme mønster som <LocalePicker />)
          slik at fronter med kun én valuta ikke får en støy-kontroll.
          Endring oppdaterer `useI18n().currency` som både brukes til
          formatPrice (visuell omregning av cart/totaler) og til
          `displayCurrency` i sdk.createCheckoutDraft-payloaden, så
          ordren får riktig `display_currency` server-side. */}
      {supportedCurrencies.length > 1 && (
        <DesignSlot id="checkout-currency" label="Visningsvaluta" hint="Kunden velger hvilken valuta priser skal vises i. Ordren bokføres fortsatt i base-valutaen.">
          <article
            data-testid="card-display-currency"
            style={{ border: "1px solid #e3e3e0", borderRadius: 6, padding: "0.75rem 1rem", margin: "0.75rem 0" }}
          >
            <label
              data-testid="label-checkout-currency"
              style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}
            >
              <span style={{ fontWeight: 600 }}>{t("checkout.currency_label")}</span>
              <select
                data-testid="select-checkout-currency"
                value={displayCurrency}
                onChange={(e) => setCurrency(e.target.value)}
                style={{ padding: "6px 10px", borderRadius: 4, border: "1px solid #ccc", minWidth: 100 }}
              >
                {supportedCurrencies.map((c) => (
                  <option key={c} value={c} data-testid={`option-checkout-currency-${c}`}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            {displayCurrency !== baseCurrency && (
              <p
                data-testid="text-checkout-currency-notice"
                style={{ margin: "0.5rem 0 0", fontSize: "0.85em", color: "#475569" }}
              >
                {t("checkout.order_currency_notice", { currency: baseCurrency })}
              </p>
            )}
          </article>
        </DesignSlot>
      )}
      {expressEnabled && (
        <DesignSlot id="checkout-express" label="Express-betaling" hint="Vipps / Apple Pay-knapper øverst i kassen.">
          <CheckoutExpressBlock />
        </DesignSlot>
      )}

      <DesignSlot id="checkout-cart" label="Kurv" hint="Linjer i kurven med pris og fjern-knapp.">
      {cart.lines.length > 0 ? (
        <div data-testid="block-cart">
          <h2>{t("checkout.cart_title")}</h2>
          <ul data-testid="list-cart-lines" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {cart.lines.map((l) => (
              <li key={l.id} data-testid={`row-cart-${l.id}`} style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #eee", padding: "0.4rem 0" }}>
                <span>
                  {l.name ?? l.sku} × {l.qty}
                  {l.fromBundleSku && (
                    <em data-testid={`text-cart-from-bundle-${l.id}`} style={{ marginLeft: 8, color: "#475569", fontSize: "0.85em" }}>
                      (bundle {l.fromBundleSku})
                    </em>
                  )}
                  {l.isSubscription && (
                    <em
                      data-testid={`text-cart-subscription-interval-${l.id}`}
                      style={{ marginLeft: 8, color: "#475569", fontSize: "0.85em" }}
                    >
                      {typeof l.subscriptionIntervalWeeks === "number"
                        ? `(abonnement · fornyes hver ${l.subscriptionIntervalWeeks}. uke)`
                        : "(abonnement)"}
                    </em>
                  )}
                </span>
                <span>
                  <span data-testid={`text-cart-line-price-${l.id}`} style={{ marginRight: 12 }}>
                    {fmt((l.unitPriceMinor ?? 0) * l.qty)}
                  </span>
                  <button type="button" data-testid={`button-cart-remove-${l.id}`} onClick={() => removeLine(l.id)}>Fjern</button>
                </span>
              </li>
            ))}
          </ul>
          <p>
            <strong data-testid="text-cart-total">{t("checkout.cart_sum")}: {fmt(cart.totalMinor)}</strong>
          </p>
          {showRatesFreshness && (
            <p
              data-testid="text-cart-rates-fetched-at"
              title={ratesFreshnessTitle}
              aria-label={ratesFreshnessTitle}
              style={{ margin: "0.25rem 0 0", fontSize: "0.8em", color: "#666" }}
            >
              Kurs sist oppdatert {ratesFetchedRelative}
            </p>
          )}
        </div>
      ) : (
        <p data-testid="text-cart-empty"><em>{t("checkout.cart_empty")}</em></p>
      )}
      </DesignSlot>

      {/* Task #2499 — "Kjøpt sammen" basert på første linje i kurven, slik
          at vi får upsell midt i kassen uten å forstyrre selve betalingen. */}
      {cart.lines.length > 0 && cart.lines[0].productId ? (
        <DesignSlot id="checkout-bought-together" label="Kjøpt sammen" hint="Anbefalinger basert på første produkt i kurven.">
          <RecommendationBlock
            kind="bought-together"
            productIdOrSlug={cart.lines[0].productId}
            limit={4}
            testId="recommendation-block-checkout-bought-together"
          />
        </DesignSlot>
      ) : null}

      <DesignSlot id="checkout-loyalty" label="Lojalitet" hint="Slider for å løse inn poeng som rabatt.">
      {cart.lines.length > 0 && preview?.available ? (
        <article data-testid="card-loyalty-redeem" style={{ border: "1px solid #e3e3e0", borderRadius: 6, padding: "0.75rem 1rem", margin: "0.75rem 0" }}>
          <h2 style={{ margin: 0 }}>{t("checkout.loyalty_title")}</h2>
          <p style={{ margin: "0.25rem 0 0.75rem", fontSize: "0.9em", opacity: 0.8 }}>
            Saldo: <strong data-testid="text-loyalty-balance">{preview.balance} poeng</strong>{" "}
            · maks {preview.maxRedeemPct}% av ordren
          </p>
          <input
            type="range"
            min={0}
            max={Math.min(preview.balance, maxPts)}
            step={10}
            value={points}
            onChange={(e) => setPoints(Number(e.target.value))}
            style={{ width: "100%" }}
            data-testid="slider-loyalty-points"
            aria-label="Poeng å bruke"
          />
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85em" }}>
            <span data-testid="text-points-current">
              {accepted} poeng = {fmt(discountOre)} rabatt
            </span>
            <span data-testid="text-points-max">{Math.min(preview.balance, maxPts)}</span>
          </div>
        </article>
      ) : previewError && cart.lines.length > 0 ? (
        <p data-testid="text-loyalty-unavailable" style={{ fontSize: "0.9em", opacity: 0.7 }}>{previewError}</p>
      ) : null}
      </DesignSlot>

      <DesignSlot id="checkout-discount" label="Rabattkode" hint="Kunden kan løse inn en kampanjekode.">
        <article data-testid="card-discount-code" style={{ border: "1px solid #e3e3e0", borderRadius: 6, padding: "0.75rem 1rem", margin: "0.75rem 0" }}>
          <h2 style={{ margin: 0 }}>{t("checkout.discount_title")}</h2>
          <div style={{ display: "flex", gap: 8, marginTop: "0.5rem", flexWrap: "wrap" }}>
            <input
              type="text"
              value={discountInput}
              onChange={(e) => setDiscountInput(e.target.value)}
              placeholder="F.eks. VELKOMMEN10"
              data-testid="input-discount-code"
              aria-label="Rabattkode"
              disabled={discountBusy || discount !== null}
              style={{ flex: 1, minWidth: 180, padding: "6px 10px", borderRadius: 4, border: "1px solid #ccc" }}
            />
            {discount === null ? (
              <button
                type="button"
                onClick={() => { void applyDiscount(); }}
                disabled={discountBusy || discountInput.trim().length === 0}
                data-testid="button-apply-discount"
              >
                {discountBusy ? "Validerer…" : "Bruk kode"}
              </button>
            ) : (
              <button
                type="button"
                onClick={clearDiscount}
                data-testid="button-remove-discount"
              >
                Fjern
              </button>
            )}
          </div>
          {discount && (
            <p data-testid="text-discount-applied" style={{ color: "#117a3a", marginTop: "0.5rem", marginBottom: 0 }}>
              Koden <strong>{discount.code}</strong> er anvendt
              {discount.freeShipping ? " (inkluderer fri frakt)" : ""}.
            </p>
          )}
          {discountError && (
            <p data-testid="text-discount-error" style={{ color: "crimson", marginTop: "0.5rem", marginBottom: 0 }}>
              {discountError}
            </p>
          )}
        </article>
      </DesignSlot>

      <DesignSlot id="checkout-giftcard" label="Gavekort" hint="Kunden kan løse inn et gavekort som dekker hele eller deler av ordren.">
        <article data-testid="card-gift-card" style={{ border: "1px solid #e3e3e0", borderRadius: 6, padding: "0.75rem 1rem", margin: "0.75rem 0" }}>
          <h2 style={{ margin: 0 }}>{t("checkout.giftcard_title")}</h2>
          <div style={{ display: "flex", gap: 8, marginTop: "0.5rem", flexWrap: "wrap" }}>
            <input
              type="text"
              value={giftCardInput}
              onChange={(e) => setGiftCardInput(e.target.value)}
              placeholder="Skriv inn gavekort-kode"
              data-testid="input-gift-card-code"
              aria-label="Gavekort-kode"
              disabled={giftCardBusy || giftCard !== null}
              style={{ flex: 1, minWidth: 180, padding: "6px 10px", borderRadius: 4, border: "1px solid #ccc" }}
            />
            {giftCard === null ? (
              <button
                type="button"
                onClick={applyGiftCard}
                disabled={giftCardBusy || giftCardInput.trim().length === 0 || orderTotalOre <= 0}
                data-testid="button-apply-gift-card"
              >
                {giftCardBusy ? "Validerer…" : "Bruk gavekort"}
              </button>
            ) : (
              <button
                type="button"
                onClick={clearGiftCard}
                data-testid="button-remove-gift-card"
              >
                Fjern
              </button>
            )}
          </div>
          {giftCard && (
            <p data-testid="text-gift-card-applied" style={{ color: "#117a3a", marginTop: "0.5rem", marginBottom: 0 }}>
              {t("checkout.giftcard_title")} <strong>{giftCard.code}</strong> · saldo {fmt(giftCard.balanceOre)} · brukes nå {fmt(giftCardAppliedOre)}
            </p>
          )}
          {giftCardError && (
            <p data-testid="text-gift-card-error" style={{ color: "crimson", marginTop: "0.5rem", marginBottom: 0 }}>
              {giftCardError}
            </p>
          )}
        </article>
      </DesignSlot>

      <DesignSlot id="checkout-totals" label="Totaler" hint="Sum-radene før knappen.">
      {cart.lines.length > 0 && (
        <dl data-testid="list-totals" style={{ border: "1px solid #e3e3e0", borderRadius: 6, padding: "0.75rem 1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <dt>{t("checkout.totals_subtotal")}</dt>
            <dd data-testid="text-total-gross">{fmt(orderTotalOre)}</dd>
          </div>
          {discountOre > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", color: "#117a3a" }}>
              <dt>Poeng-rabatt</dt>
              <dd data-testid="text-total-discount">−{fmt(discountOre)}</dd>
            </div>
          )}
          {discount && codeDiscountOre > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", color: "#117a3a" }}>
              <dt>{t("checkout.discount_title")} {discount.code}</dt>
              <dd data-testid="text-total-code-discount">−{fmt(codeDiscountOre)}</dd>
            </div>
          )}
          {discount?.freeShipping && (
            <div style={{ display: "flex", justifyContent: "space-between", color: "#117a3a" }}>
              <dt>Frakt</dt>
              <dd data-testid="text-total-free-shipping">Fri frakt</dd>
            </div>
          )}
          {giftCard && giftCardAppliedOre > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", color: "#117a3a" }}>
              <dt>{t("checkout.giftcard_title")} {giftCard.code}</dt>
              <dd data-testid="text-total-gift-card">−{fmt(giftCardAppliedOre)}</dd>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600, marginTop: "0.25rem" }}>
            <dt>{t("checkout.totals_total")}</dt>
            <dd data-testid="text-total-net">{fmt(totalAfterOre)}</dd>
          </div>
          {showRatesFreshness && (
            <div
              data-testid="text-totals-rates-fetched-at"
              title={ratesFreshnessTitle}
              aria-label={ratesFreshnessTitle}
              style={{ marginTop: "0.4rem", fontSize: "0.8em", color: "#666", textAlign: "right" }}
            >
              Kurs sist oppdatert {ratesFetchedRelative}
            </div>
          )}
        </dl>
      )}
      </DesignSlot>

      <DesignSlot id="checkout-bnpl" label="Delbetaling og senere" hint="BNPL-valg: Klarna pay_later/pay_over_time + Vipps Senere.">
        {bnplOptions.length > 0 && (
          <article data-testid="card-bnpl" style={{ border: "1px solid #e3e3e0", borderRadius: 6, padding: "0.75rem 1rem", margin: "0.75rem 0" }}>
            <h2 style={{ margin: 0 }}>{t("checkout.bnpl_title")}</h2>
            <p style={{ margin: "0.25rem 0 0.75rem", fontSize: "0.85em", opacity: 0.75 }}>
              Velg en delbetalingsmetode. Endelig godkjenning skjer hos leverandøren.
            </p>
            <ul data-testid="list-bnpl-options" style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
              {bnplOptions.map((o) => (
                <li key={o.method}>
                  <label data-testid={`option-bnpl-${o.method}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", border: "1px solid #d9d9d9", borderRadius: 4, padding: "8px 12px", cursor: "pointer" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input
                        type="radio"
                        name="bnpl-method"
                        value={o.method}
                        checked={selectedBnpl === o.method}
                        onChange={() => setSelectedBnpl(o.method)}
                        data-testid={`input-bnpl-${o.method}`}
                      />
                      <strong>{o.label}</strong>
                      {o.method === "vipps_senere" && (
                        <em data-testid={`badge-bnpl-stub-${o.method}`} style={{ fontSize: "0.75em", color: "#a16207", background: "#fef3c7", padding: "2px 6px", borderRadius: 3 }}>
                          kommer snart
                        </em>
                      )}
                    </span>
                    {o.monthlyEstimateMinor != null && o.installmentMonths > 0 && (
                      <span data-testid={`text-bnpl-monthly-${o.method}`} style={{ fontSize: "0.85em", color: "#374151" }}>
                        ca. {fmt(o.monthlyEstimateMinor)}/mnd × {o.installmentMonths}
                      </span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
            {selectedBnpl === "vipps_senere" && (
              <p data-testid="text-bnpl-vipps-stub" style={{ marginTop: 8, fontSize: "0.85em", color: "#a16207" }}>
                Vipps Senere er ikke åpnet for vår merchant ennå. Velg en annen metode for å fullføre nå.
              </p>
            )}
          </article>
        )}
      </DesignSlot>

      <DesignSlot id="checkout-submit" label="Send-knapp" hint="Hovedknapp som starter draft og fullføring.">
        <p style={{ marginTop: "1rem" }}>
          <button
            type="button"
            onClick={startDraft}
            disabled={busy || subscriptionsBlocked}
            data-testid="button-checkout-start"
          >
            Start checkout-draft
          </button>
        </p>
        {subscriptionsBlocked && (
          <p
            data-testid="text-subscriptions-blocked-cta"
            style={{ marginTop: "0.5rem", fontSize: "0.9em", color: "#475569" }}
          >
            Fjern abonnement-linjen fra kurven (eller bytt til engangs-kjøp) for å fortsette.
          </p>
        )}
        {error && <p style={{ color: "crimson" }} data-testid="text-checkout-error">{error}</p>}
        {draft && <pre data-testid="text-checkout-draft">{JSON.stringify(draft, null, 2)}</pre>}
      </DesignSlot>

      <DesignSlot id="checkout-bundles" label="Bundle-upsell" hint="Foreslåtte bundles før fullføring.">
        {/* Render BundleBlock også når `bundlesDisabled=true` med tom
            liste, slik at admin-preview kan vise FeatureOffBanner for
            "bundles" i kassen. Sluttkunder ser fortsatt ingenting —
            vi gater wrapperen på `adminPreview` så vi ikke får en
            tom div med marginTop i live storefront. */}
        {(suggestedBundles.length > 0 || (bundlesDisabled && adminPreview)) && (
          <div data-testid="block-checkout-bundles" style={{ marginTop: 24 }}>
            <BundleBlock bundles={suggestedBundles} disabled={bundlesDisabled} heading="Legg til før du fullfører" onAddBundle={onAddSuggestedBundle} />
          </div>
        )}
      </DesignSlot>

      <DesignSlot id="checkout-legal" label="Juridisk note" hint="Lenker til vilkår, retur, personvern under knappen.">
        <p style={{ marginTop: 16 }}>
          <em>Submit krever fortsatt legacy /api/order/create — se docs/architecture/14-front-vs-admin.md.</em>
        </p>
      </DesignSlot>
    </section>
    </DesignSlotsProvider>
  );
}

// Task #746 — Express-betaling i kassen. Bygger en draft fra eksisterende
// kurv (her: demo-product-stub i påvente av kurv-state-hooken) og hopper
// rett til wallet-flyten. Apple Pay vises bare på enheter som støtter
// PaymentRequest, så vi unngår død-knapp på Android/desktop.
function CheckoutExpressBlock() {
  const [busy, setBusy] = useState<"vipps" | "applepay" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [, setLocation] = useLocation();
  const { locale, currency: displayCurrency } = useI18n();
  // Task #766 — Apple Pay-knappen er midlertidig deaktivert til vi har
  // en PSP-adapter som faktisk autoriserer wallet-token (se Product.tsx
  // for full begrunnelse). Implementasjonen ligger igjen bak flagget
  // slik at den kan reaktiveres uten ny rewrite.
  const APPLE_PAY_BACKEND_READY = false;
  const applePaySupported =
    APPLE_PAY_BACKEND_READY &&
    typeof window !== "undefined" &&
    typeof window.PaymentRequest === "function";

  // Demo-produkt som lever i kassens mock-kurv. I en ekte storefront ville
  // disse linjene komme fra kurv-state-hooken.
  const demoLines = [{ productId: "demo-product", qty: 1, unitPriceMinor: 19900 }];

  async function startVipps() {
    setBusy("vipps");
    setMsg(null);
    setErr(null);
    try {
      const draft = await sdk.createCheckoutDraft({
        lines: demoLines,
        customer: {},
        displayCurrency,
        displayLocale: locale,
      });
      const result = await sdk.startExpressCheckout({
        // Send linjene MED unitPriceMinor — det er denne autoritative
        // prisen draft-en ble bygget av, og server bruker samme verdi
        // ved re-prising for å validere mot expectedTotalMinor.
        lines: demoLines,
        provider: "vipps",
        expectedTotalMinor: draft.totalMinor,
        successPath: "/takk/:orderId",
        cancelPath: "/kasse",
        displayCurrency,
        displayLocale: locale,
      });
      setMsg(`Vipps hurtigkjøp — draft ${draft.draftId}, sender deg til Vipps…`);
      window.location.href = result.redirectUrl;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  async function startApplePay() {
    setBusy("applepay");
    setMsg(null);
    setErr(null);
    try {
      const draft = await sdk.createCheckoutDraft({
        lines: demoLines,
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
        total: { label: "Ditt Produkt", amount: { currency: draft.currency, value: totalKr } },
      };
      const pr = new window.PaymentRequest(methods, details, {
        requestPayerName: true,
        requestPayerEmail: true,
        requestPayerPhone: true,
        requestShipping: true,
        shippingType: "shipping",
      });
      const response = await pr.show();
      const ship = response.shippingAddress as PaymentAddress | null;
      const fullName = ship?.recipient ?? response.payerName ?? "Apple Pay-kunde";
      const [firstName, ...rest] = fullName.split(" ");
      const lastName = rest.join(" ") || firstName;
      const submit = await sdk.submitCheckout({
        lines: demoLines,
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
      setErr(e instanceof Error ? e.message : String(e));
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
      data-testid="cart-express-checkout"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: "12px 0",
        borderBottom: "1px solid #eee",
        marginBottom: 12,
      }}
    >
      <div style={{ fontSize: 12, color: "#666", textTransform: "uppercase", letterSpacing: "0.05em" }}>
        Hopp over skjemaet
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => start("vipps")}
          disabled={busy !== null}
          data-testid="button-cart-express-vipps"
          style={{ background: "#FF5B24", color: "white", border: 0, padding: "10px 20px", borderRadius: 6, fontWeight: 600, minWidth: 160, cursor: busy ? "default" : "pointer" }}
        >
          {busy === "vipps" ? "Kobler til Vipps…" : "Vipps hurtigkjøp"}
        </button>
        {applePaySupported && (
          <button
            type="button"
            onClick={() => start("applepay")}
            disabled={busy !== null}
            data-testid="button-cart-express-applepay"
            style={{ background: "black", color: "white", border: 0, padding: "10px 20px", borderRadius: 6, fontWeight: 600, minWidth: 160, cursor: busy ? "default" : "pointer" }}
          >
            {busy === "applepay" ? "Apple Pay …" : "Apple Pay"}
          </button>
        )}
      </div>
      {msg && <p data-testid="text-cart-express-msg" style={{ fontSize: 12, color: "#444", margin: 0 }}>{msg}</p>}
      {err && <p data-testid="text-cart-express-error" style={{ fontSize: 12, color: "#a33", margin: 0 }}>{err}</p>}
    </div>
  );
}
