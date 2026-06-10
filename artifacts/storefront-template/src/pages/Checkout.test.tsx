import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const createCheckoutDraftMock = vi.fn();
const listBundlesMock = vi.fn();
const getCapabilitiesMock = vi.fn();
const getLocalesMock = vi.fn();
const getI18nStringsMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    createCheckoutDraft: (...args: unknown[]) => createCheckoutDraftMock(...args),
    listBundles: (...args: unknown[]) => listBundlesMock(...args),
    getCapabilities: (...args: unknown[]) => getCapabilitiesMock(...args),
    getLocales: (...args: unknown[]) => getLocalesMock(...args),
    getI18nStrings: (...args: unknown[]) => getI18nStringsMock(...args),
  },
}));

import Checkout from "./Checkout";
import { I18nProvider } from "@/lib/i18n";

// Cart-linje-shape (uten å importere modulen direkte) — vi
// pre-populerer sessionStorage før render slik at Checkout-komponenten
// "ser" en abonnements-kurv idet den mountes.
function seedSubscriptionCart(opts?: { intervalWeeks?: number }) {
  sessionStorage.setItem(
    "mc_cart_pending",
    JSON.stringify([
      {
        id: "sub-line-1",
        sku: "ROYAL-TAN-SUB",
        productId: "11111111-1111-4111-8111-111111111111",
        qty: 1,
        unitPriceMinor: 22800,
        name: "Ditt Produkt Betakaroten+ — abonnement",
        fromBundleSku: null,
        fromBundleId: null,
        fromBundleInstanceId: null,
        isSubscription: true,
        subscriptionIntervalWeeks: opts?.intervalWeeks,
      },
    ]),
  );
}

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Checkout />
    </Router>,
  );
}

async function clickStart() {
  const btn = await screen.findByTestId("button-checkout-start");
  fireEvent.click(btn);
}

describe("<Checkout /> — feature_disabled-banner", () => {
  beforeEach(() => {
    createCheckoutDraftMock.mockReset();
    listBundlesMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    // Default: ingen caps tilgjengelig — eldre tester regner med
    // `caps === null`, så vi rejecter (Checkout svelger feilen).
    getCapabilitiesMock.mockRejectedValue(new Error("caps unavailable"));
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("viser banner-checkout-disabled når sdk.createCheckoutDraft kaster FeatureDisabledError('checkout')", async () => {
    createCheckoutDraftMock.mockRejectedValue(
      new FeatureDisabledError("checkout", "demo-front", "Av"),
    );

    seedSubscriptionCart();
    renderAt("/kasse");
    await clickStart();

    expect(
      await screen.findByTestId("banner-checkout-disabled"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("text-checkout-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-checkout-draft")).not.toBeInTheDocument();
  });

  it("viser banner også når feilen er et plain object (cross-bundle)", async () => {
    createCheckoutDraftMock.mockRejectedValue({
      name: "FeatureDisabledError",
      feature: "checkout",
      front: "demo-front",
      message: "Av",
    });

    seedSubscriptionCart();
    renderAt("/kasse");
    await clickStart();

    expect(
      await screen.findByTestId("banner-checkout-disabled"),
    ).toBeInTheDocument();
  });

  it("viser ikke banneret når feature_disabled gjelder en annen feature", async () => {
    createCheckoutDraftMock.mockRejectedValue(
      new FeatureDisabledError("reviews", "demo-front"),
    );

    seedSubscriptionCart();
    renderAt("/kasse");
    await clickStart();

    await waitFor(() => expect(createCheckoutDraftMock).toHaveBeenCalled());
    expect(
      await screen.findByTestId("text-checkout-error"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("banner-checkout-disabled"),
    ).not.toBeInTheDocument();
  });

  it("viser draft-respons når createCheckoutDraft lykkes", async () => {
    createCheckoutDraftMock.mockResolvedValue({
      draftId: "d1",
      totalMinor: 19900,
      currency: "NOK",
      expiresAt: "2026-12-31T23:59:59Z",
    });

    seedSubscriptionCart();
    renderAt("/kasse");
    await clickStart();

    expect(await screen.findByTestId("text-checkout-draft")).toBeInTheDocument();
    expect(
      screen.queryByTestId("banner-checkout-disabled"),
    ).not.toBeInTheDocument();
  });
});

// Rabattkode-flyten i kassen. Vi verifiserer at preview-validering mot
// /api/discount-codes/apply oppdaterer totals, at klienten ALDRI ber om
// commit (det ville vært en DoS-flate på et offentlig endepunkt), og at
// koden videresendes til SDK-en så den når /api/checkout/submit der
// pipelinen innløser usesCount atomisk inni ordre-transaksjonen.
describe("<Checkout /> — rabattkode", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let originalFetch: typeof fetch;

  beforeEach(() => {
    createCheckoutDraftMock.mockReset();
    listBundlesMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    getCapabilitiesMock.mockRejectedValue(new Error("caps unavailable"));
    sessionStorage.clear();
    originalFetch = global.fetch;
    fetchMock = vi.fn();
    (global as { fetch: typeof fetch }).fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    cleanup();
    (global as { fetch: typeof fetch }).fetch = originalFetch;
  });

  function jsonResponse(body: unknown, ok = true, status = 200) {
    return Promise.resolve({
      ok,
      status,
      json: () => Promise.resolve(body),
    } as unknown as Response);
  }

  it("validerer kode mot /api/discount-codes/apply og viser rabatt + fri frakt", async () => {
    fetchMock.mockImplementation((_url: string) =>
      jsonResponse({ ok: true, code: "VELKOMMEN10", discountAmount: 5000, freeShipping: true }),
    );

    renderAt("/kasse");

    const input = await screen.findByTestId("input-discount-code");
    fireEvent.change(input, { target: { value: "velkommen10" } });
    fireEvent.click(screen.getByTestId("button-apply-discount"));

    const applied = await screen.findByTestId("text-discount-applied");
    expect(applied).toHaveTextContent("VELKOMMEN10");
    expect(applied).toHaveTextContent("fri frakt");
    const callBody = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { code: string; commit?: boolean };
    expect(callBody.code).toBe("velkommen10");
    expect(callBody.commit).toBeUndefined();
  });

  it("viser feilmelding når /apply returnerer ok:false", async () => {
    fetchMock.mockImplementation(() =>
      jsonResponse({ ok: false, error: "Koden er utløpt" }, false, 400),
    );

    renderAt("/kasse");
    fireEvent.change(await screen.findByTestId("input-discount-code"), { target: { value: "GAMMEL" } });
    fireEvent.click(screen.getByTestId("button-apply-discount"));

    expect(await screen.findByTestId("text-discount-error")).toHaveTextContent("Koden er utløpt");
    expect(screen.queryByTestId("text-discount-applied")).not.toBeInTheDocument();
  });

  it("videresender koden via SDK-draft uten å be om commit på /apply", async () => {
    createCheckoutDraftMock.mockResolvedValue({
      draftId: "d1",
      totalMinor: 19900,
      currency: "NOK",
      expiresAt: "2026-12-31T23:59:59Z",
    });
    fetchMock.mockImplementation(() =>
      jsonResponse({ ok: true, code: "VELKOMMEN10", discountAmount: 1990, freeShipping: false }),
    );

    seedSubscriptionCart();
    renderAt("/kasse");
    fireEvent.change(await screen.findByTestId("input-discount-code"), { target: { value: "VELKOMMEN10" } });
    fireEvent.click(screen.getByTestId("button-apply-discount"));
    await screen.findByTestId("text-discount-applied");

    await clickStart();

    await waitFor(() => expect(createCheckoutDraftMock).toHaveBeenCalled());
    // Klienten må ALDRI sende commit:true — det offentlige /apply skal
    // bare gjøre preview, og atomisk innløsning skjer server-side i
    // /api/checkout/submit-pipelinen.
    const commitCall = fetchMock.mock.calls.find((c) => {
      const body = (c[1] as { body?: string } | undefined)?.body;
      if (typeof body !== "string" || body.length === 0) return false;
      try {
        return (JSON.parse(body) as { commit?: boolean }).commit === true;
      } catch {
        return false;
      }
    });
    expect(commitCall).toBeUndefined();
    const draftArg = createCheckoutDraftMock.mock.calls[0][0] as { discountCode?: string };
    expect(draftArg.discountCode).toBe("VELKOMMEN10");
  });

  it("SDK-skjemaet beholder discountCode (overlever Zod-strip)", async () => {
    // Regression: tidligere stripet contracts/sdk-skjemaet ukjente felt så
    // discountCode aldri nådde server. Vi importerer det ekte skjemaet og
    // verifiserer at parse() bevarer feltet.
    const { checkoutDraftRequest, checkoutSubmitRequest } = await import(
      "@matrixcore/storefront-sdk"
    );
    const draftParsed = checkoutDraftRequest.parse({
      lines: [{ productId: "p1", qty: 1, unitPriceMinor: 19900 }],
      customer: {},
      discountCode: "VELKOMMEN10",
    });
    expect(draftParsed.discountCode).toBe("VELKOMMEN10");
    const submitParsed = checkoutSubmitRequest.parse({
      lines: [{ productId: "p1", qty: 1, unitPriceMinor: 19900 }],
      customer: {
        email: "x@y.no",
        firstName: "A",
        lastName: "B",
        phone: "9999",
        address: "v 1",
        zipCode: "0001",
        city: "Oslo",
      },
      discountCode: "VELKOMMEN10",
    });
    expect(submitParsed.discountCode).toBe("VELKOMMEN10");
  });
});

// Task #572 — abonnements-banner i kassen.
//
// Når fronten har slått av "subscriptions"-featuren skal kunder som
// faktisk prøver å bestille et abonnement få butikkens egen
// disabled-message (ikke et stille submit-feil). Engangs-ordre er
// upåvirket og skal ikke se banneret.
describe("<Checkout /> — subscriptions feature_disabled-banner", () => {
  beforeEach(() => {
    createCheckoutDraftMock.mockReset();
    listBundlesMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("viser butikkens egen disabledMessages.subscriptions når abonnement er av og kurven har en abo-linje", async () => {
    seedSubscriptionCart();
    getCapabilitiesMock.mockResolvedValue({
      frontId: "22222222-2222-4222-8222-222222222222",
      frontSlug: "demo",
      features: { subscriptions: false },
      disabledMessages: {
        subscriptions: "Vi tar pause med abonnementer i sommer — bestill som engangskjøp.",
      },
    });

    renderAt("/kasse");

    const banner = await screen.findByTestId("banner-subscriptions-disabled");
    expect(banner).toHaveTextContent(
      "Vi tar pause med abonnementer i sommer — bestill som engangskjøp.",
    );
  });

  it("faller tilbake til default-tekst når disabledMessages.subscriptions ikke er satt", async () => {
    seedSubscriptionCart();
    getCapabilitiesMock.mockResolvedValue({
      frontId: "22222222-2222-4222-8222-222222222222",
      frontSlug: "demo",
      features: { subscriptions: false },
      disabledMessages: {},
    });

    renderAt("/kasse");

    const banner = await screen.findByTestId("banner-subscriptions-disabled");
    // FeatureOffBanner sin default-tekst slår inn når title=undefined.
    expect(banner).toHaveTextContent("Abonnementer er ikke tilgjengelig på denne butikken.");
  });

  it("faller tilbake til default-tekst når disabledMessages.subscriptions kun er whitespace", async () => {
    seedSubscriptionCart();
    getCapabilitiesMock.mockResolvedValue({
      frontId: "22222222-2222-4222-8222-222222222222",
      frontSlug: "demo",
      features: { subscriptions: false },
      disabledMessages: { subscriptions: "   " },
    });

    renderAt("/kasse");

    const banner = await screen.findByTestId("banner-subscriptions-disabled");
    expect(banner).toHaveTextContent("Abonnementer er ikke tilgjengelig på denne butikken.");
  });

  it("viser ikke banneret for engangs-ordre selv om subscriptions er av", async () => {
    // Ingen seedSubscriptionCart() — kurven er tom (engangs-flyt
    // bruker demo-product-stub i startDraft).
    getCapabilitiesMock.mockResolvedValue({
      frontId: "22222222-2222-4222-8222-222222222222",
      frontSlug: "demo",
      features: { subscriptions: false },
      disabledMessages: { subscriptions: "Skal ikke vises her." },
    });

    renderAt("/kasse");

    // Vent på at caps faktisk er lastet inn så vi ikke tester en
    // race der banneret bare ikke har rukket å rendre ennå.
    await waitFor(() => expect(getCapabilitiesMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("banner-subscriptions-disabled"),
    ).not.toBeInTheDocument();
  });

  it("viser banner-checkout-disabled i admin-preview når caps.features.checkout=false (uten klikk)", async () => {
    // Task #591 — pilot-redaktører skal se banneret upfront, uten å
    // måtte klikke 'start checkout' for å trigge feature_disabled.
    const w = window as unknown as { __MATRIXCORE__?: { adminPreview?: boolean } };
    w.__MATRIXCORE__ = { adminPreview: true };
    try {
      getCapabilitiesMock.mockResolvedValue({
        frontId: "f1",
        frontSlug: "demo",
        features: { checkout: false },
        disabledMessages: {},
      });

      renderAt("/kasse");

      expect(
        await screen.findByTestId("banner-checkout-disabled"),
      ).toBeInTheDocument();
      // Knappen for å starte checkout skal ikke være rendret når
      // banneret tar over hele siden.
      expect(screen.queryByTestId("button-checkout-start")).not.toBeInTheDocument();
    } finally {
      delete w.__MATRIXCORE__;
    }
  });

  it("viser banner-bundles-disabled i admin-preview når sdk.listBundles kaster FeatureDisabledError('bundles')", async () => {
    // Task #1277 — pilot-redaktører skal se i kassen at bundle-
    // upsellen er av, selv om suggestedBundles-listen er tom.
    const w = window as unknown as { __MATRIXCORE__?: { adminPreview?: boolean } };
    w.__MATRIXCORE__ = { adminPreview: true };
    try {
      listBundlesMock.mockReset();
      listBundlesMock.mockRejectedValue(
        new FeatureDisabledError("bundles", "demo", "Av"),
      );
      getCapabilitiesMock.mockRejectedValue(new Error("caps unavailable"));

      renderAt("/kasse");

      expect(
        await screen.findByTestId("banner-bundles-disabled"),
      ).toBeInTheDocument();
    } finally {
      delete w.__MATRIXCORE__;
    }
  });

  it("viser ikke banner-bundles-disabled i live storefront (adminPreview=false) selv om bundles er av", async () => {
    listBundlesMock.mockReset();
    listBundlesMock.mockRejectedValue(
      new FeatureDisabledError("bundles", "demo", "Av"),
    );
    getCapabilitiesMock.mockRejectedValue(new Error("caps unavailable"));

    renderAt("/kasse");

    await waitFor(() => expect(listBundlesMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("banner-bundles-disabled"),
    ).not.toBeInTheDocument();
  });

  it("viser ikke banneret i live storefront (adminPreview=false) selv om caps.features.checkout=false", async () => {
    // Live oppførsel: banneret skal kun komme etter at server faktisk
    // avviser createCheckoutDraft — slik at ingen pilot-banner lekker
    // til sluttkunder.
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo",
      features: { checkout: false },
      disabledMessages: {},
    });

    renderAt("/kasse");

    await waitFor(() => expect(getCapabilitiesMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("banner-checkout-disabled"),
    ).not.toBeInTheDocument();
  });

  it("viser banneret etter at sdk.createCheckoutDraft kaster FeatureDisabledError('subscriptions')", async () => {
    seedSubscriptionCart();
    // Caps er ikke tilgjengelig opp-front; banneret skal likevel
    // dukke opp etter at submit avvises av server.
    getCapabilitiesMock.mockRejectedValue(new Error("caps unavailable"));
    createCheckoutDraftMock.mockRejectedValue(
      new FeatureDisabledError("subscriptions", "demo", "Av"),
    );

    renderAt("/kasse");
    await clickStart();

    const banner = await screen.findByTestId("banner-subscriptions-disabled");
    expect(banner).toBeInTheDocument();
    // Den generelle checkout-disabled-banneret skal ikke vises samtidig.
    expect(
      screen.queryByTestId("banner-checkout-disabled"),
    ).not.toBeInTheDocument();
  });

  // Task #972 — knappen skal deaktiveres når subscriptionsBlocked er
  // sann, og en sekundær CTA skal forklare kunden at hen må fjerne
  // abonnement-linjen for å komme videre. Engangs-ordre er upåvirket.
  it("deaktiverer button-checkout-start når subscriptions er av og kurven har en abo-linje", async () => {
    seedSubscriptionCart();
    getCapabilitiesMock.mockResolvedValue({
      frontId: "22222222-2222-4222-8222-222222222222",
      frontSlug: "demo",
      features: { subscriptions: false },
      disabledMessages: {},
    });

    renderAt("/kasse");

    // Vent til banneret rendrer (caps er lastet) før vi sjekker knappen.
    await screen.findByTestId("banner-subscriptions-disabled");
    const btn = screen.getByTestId("button-checkout-start") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(
      screen.getByTestId("text-subscriptions-blocked-cta"),
    ).toBeInTheDocument();
  });

  it("lar button-checkout-start være enabled for engangs-ordre selv om subscriptions er av", async () => {
    // Ingen seedSubscriptionCart() — kurven er tom (engangs-flyt).
    getCapabilitiesMock.mockResolvedValue({
      frontId: "22222222-2222-4222-8222-222222222222",
      frontSlug: "demo",
      features: { subscriptions: false },
      disabledMessages: {},
    });

    renderAt("/kasse");

    await waitFor(() => expect(getCapabilitiesMock).toHaveBeenCalled());
    const btn = screen.getByTestId("button-checkout-start") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(
      screen.queryByTestId("text-subscriptions-blocked-cta"),
    ).not.toBeInTheDocument();
  });
});

// Task #1623 — Fornyelses-intervall vises på abonnements-linjer i kurven.
describe("<Checkout /> — abonnements-intervall vises i kurven", () => {
  beforeEach(() => {
    createCheckoutDraftMock.mockReset();
    listBundlesMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    getCapabilitiesMock.mockRejectedValue(new Error("caps unavailable"));
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("viser '(abonnement · fornyes hver 4. uke)' når linjen har subscriptionIntervalWeeks=4", async () => {
    seedSubscriptionCart({ intervalWeeks: 4 });
    renderAt("/kasse");

    const tag = await screen.findByTestId(
      "text-cart-subscription-interval-sub-line-1",
    );
    expect(tag).toHaveTextContent("fornyes hver 4. uke");
  });

  it("viser intervallet (6 uker) når kunden valgte 6 uker på produktsiden", async () => {
    seedSubscriptionCart({ intervalWeeks: 6 });
    renderAt("/kasse");

    const tag = await screen.findByTestId(
      "text-cart-subscription-interval-sub-line-1",
    );
    expect(tag).toHaveTextContent("fornyes hver 6. uke");
  });

  it("faller tilbake til '(abonnement)' når intervallet mangler (eldre kurv-linje)", async () => {
    seedSubscriptionCart();
    renderAt("/kasse");

    const tag = await screen.findByTestId(
      "text-cart-subscription-interval-sub-line-1",
    );
    expect(tag).toHaveTextContent("(abonnement)");
    expect(tag).not.toHaveTextContent("fornyes hver");
  });
});

// Task #920 — visningsvaluta-velgeren i kassen.
//
// Vi sender `displayCurrency` til `sdk.createCheckoutDraft` så
// `orders.display_currency` blir lagret med kundens valgte valuta. Disse
// testene hindrer en regresjon der en framtidig refaktor av
// `useI18n`/picker-render-gating stille kunne droppe feltet og lagre
// `displayCurrency=null` igjen.
describe("<Checkout /> — valuta-velger lagres på ordren", () => {
  const MULTI_CURRENCY_CFG = {
    defaultLocale: "nb-NO",
    baseCurrency: "NOK",
    supportedLocales: ["nb-NO"],
    supportedCurrencies: ["NOK", "EUR"],
    priceSuffix: {},
    rates: [
      { base: "NOK", quote: "EUR", rate: 0.085, fetchedAt: "2026-05-04T12:00:00.000Z" },
    ],
    ratesFetchedAt: "2026-05-04T12:00:00.000Z",
  };

  const SINGLE_CURRENCY_CFG = {
    defaultLocale: "nb-NO",
    baseCurrency: "NOK",
    supportedLocales: ["nb-NO"],
    supportedCurrencies: ["NOK"],
    priceSuffix: {},
    rates: [],
    ratesFetchedAt: null,
  };

  beforeEach(() => {
    createCheckoutDraftMock.mockReset();
    listBundlesMock.mockReset();
    getCapabilitiesMock.mockReset();
    getLocalesMock.mockReset();
    getI18nStringsMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    getCapabilitiesMock.mockRejectedValue(new Error("caps unavailable"));
    getI18nStringsMock.mockResolvedValue({ locale: "nb-NO", strings: {} });
    sessionStorage.clear();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  function renderWithI18n(path: string) {
    const { hook } = memoryLocation({ path, static: true });
    return render(
      <I18nProvider>
        <Router hook={hook}>
          <Checkout />
        </Router>
      </I18nProvider>,
    );
  }

  it("sender valgt valuta (EUR) til sdk.createCheckoutDraft etter picker-endring", async () => {
    getLocalesMock.mockResolvedValue(MULTI_CURRENCY_CFG);
    createCheckoutDraftMock.mockResolvedValue({
      draftId: "d1",
      totalMinor: 19900,
      currency: "NOK",
      expiresAt: "2026-12-31T23:59:59Z",
    });

    seedSubscriptionCart();
    renderWithI18n("/kasse");

    // Vent til I18nProvider har lastet konfig — picker rendres først da.
    const select = await screen.findByTestId("select-checkout-currency");
    fireEvent.change(select, { target: { value: "EUR" } });

    await clickStart();

    await waitFor(() => expect(createCheckoutDraftMock).toHaveBeenCalled());
    const draftArg = createCheckoutDraftMock.mock.calls[0][0] as {
      displayCurrency?: string;
      displayLocale?: string;
    };
    expect(draftArg.displayCurrency).toBe("EUR");
    expect(draftArg.displayLocale).toBe("nb-NO");
  });

  it("viser text-checkout-currency-notice kun når valgt valuta ≠ base-valuta", async () => {
    getLocalesMock.mockResolvedValue(MULTI_CURRENCY_CFG);

    renderWithI18n("/kasse");

    const select = await screen.findByTestId("select-checkout-currency");
    // Default = base-valuta (NOK) → notice skal være skjult.
    expect(
      screen.queryByTestId("text-checkout-currency-notice"),
    ).not.toBeInTheDocument();

    fireEvent.change(select, { target: { value: "EUR" } });
    expect(
      await screen.findByTestId("text-checkout-currency-notice"),
    ).toBeInTheDocument();

    // Bytter tilbake til base — notice forsvinner igjen.
    fireEvent.change(select, { target: { value: "NOK" } });
    await waitFor(() =>
      expect(
        screen.queryByTestId("text-checkout-currency-notice"),
      ).not.toBeInTheDocument(),
    );
  });

  it("rendrer ikke picker når fronten kun har én støttet valuta", async () => {
    getLocalesMock.mockResolvedValue(SINGLE_CURRENCY_CFG);

    renderWithI18n("/kasse");

    // Vent på at konfig er lastet, og bekreft at picker forblir skjult.
    await waitFor(() => expect(getLocalesMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("select-checkout-currency"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("text-checkout-currency-notice"),
    ).not.toBeInTheDocument();
  });
});
