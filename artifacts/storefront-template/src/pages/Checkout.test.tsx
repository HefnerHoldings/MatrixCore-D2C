import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const createCheckoutDraftMock = vi.fn();
const listBundlesMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    createCheckoutDraft: (...args: unknown[]) => createCheckoutDraftMock(...args),
    listBundles: (...args: unknown[]) => listBundlesMock(...args),
  },
}));

import Checkout from "./Checkout";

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
    listBundlesMock.mockResolvedValue({ bundles: [] });
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("viser banner-checkout-disabled når sdk.createCheckoutDraft kaster FeatureDisabledError('checkout')", async () => {
    createCheckoutDraftMock.mockRejectedValue(
      new FeatureDisabledError("checkout", "demo-front", "Av"),
    );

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
    listBundlesMock.mockResolvedValue({ bundles: [] });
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

    renderAt("/kasse");
    fireEvent.change(await screen.findByTestId("input-discount-code"), { target: { value: "VELKOMMEN10" } });
    fireEvent.click(screen.getByTestId("button-apply-discount"));
    await screen.findByTestId("text-discount-applied");

    await clickStart();

    await waitFor(() => expect(createCheckoutDraftMock).toHaveBeenCalled());
    // Klienten må ALDRI sende commit:true — det offentlige /apply skal
    // bare gjøre preview, og atomisk innløsning skjer server-side i
    // /api/checkout/submit-pipelinen.
    const commitCall = fetchMock.mock.calls.find(
      (c) => JSON.parse((c[1] as { body: string }).body).commit === true,
    );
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
