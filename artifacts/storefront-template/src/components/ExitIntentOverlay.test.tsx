import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// Mock SDK før import — ExitIntentOverlay henter exit-intent-konfig via
// SDK i prod, og test-miljøet har ikke `VITE_MATRIXCORE_BASE_URL` satt.
vi.mock("@/lib/sdk", () => ({
  sdk: {
    getExitIntent: vi.fn().mockResolvedValue({
      enabled: true,
      title: "Trenger du å tenke litt?",
      body: "Få 10 % rabatt-kode på e-post — eller la AI-assistenten svare på spørsmål.",
      kind: "discount",
      ctaLabel: "Send meg rabattkoden",
      dismissLabel: "Nei takk",
      discountCode: "TENK10",
      aiHandlerUrl: null,
    }),
    submitExitIntentLead: vi
      .fn()
      .mockResolvedValue({ ok: true, code: "TENK10", consentId: "c-1" }),
  },
}));

import { ExitIntentOverlay, DEFAULT_EXIT_INTENT } from "./ExitIntentOverlay";
import { EXIT_INTENT_STORAGE_KEY } from "@/hooks/useExitIntent";

describe("<ExitIntentOverlay />", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it("rendrer ingenting før mouseleave", () => {
    const { container } = render(<ExitIntentOverlay />);
    expect(container).toBeEmptyDOMElement();
  });

  it("triggers ved mouseleave på toppen og setter sessionStorage-nøkkelen", async () => {
    render(<ExitIntentOverlay />);
    // Vent til SDK-konfigen er lastet inn (useEffect → setState).
    await screen.findByTestId(
      "overlay-exit-intent",
      undefined,
      { timeout: 500 },
    ).catch(() => null);
    fireEvent.mouseLeave(document, { clientY: 5 });
    expect(await screen.findByTestId("overlay-exit-intent")).toBeInTheDocument();
    expect(screen.getByTestId("text-exit-intent-title")).toHaveTextContent(DEFAULT_EXIT_INTENT.title);
    expect(sessionStorage.getItem(EXIT_INTENT_STORAGE_KEY)).toBe("1");
  });

  it("triggerer ikke når sessionStorage-flagget allerede er satt", () => {
    sessionStorage.setItem(EXIT_INTENT_STORAGE_KEY, "1");
    const { container } = render(<ExitIntentOverlay />);
    fireEvent.mouseLeave(document, { clientY: 1 });
    expect(container).toBeEmptyDOMElement();
  });

  it("dismiss lukker overlayet", async () => {
    render(<ExitIntentOverlay forceOpen config={DEFAULT_EXIT_INTENT} />);
    fireEvent.click(await screen.findByTestId("button-exit-intent-dismiss"));
    expect(screen.queryByTestId("overlay-exit-intent")).not.toBeInTheDocument();
  });

  it("accept uten gyldig e-post viser feilmelding", async () => {
    render(<ExitIntentOverlay forceOpen config={DEFAULT_EXIT_INTENT} />);
    fireEvent.click(await screen.findByTestId("button-exit-intent-accept"));
    expect(await screen.findByTestId("text-exit-intent-error")).toBeInTheDocument();
  });

  it("accept med gyldig e-post sender lead og viser bekreftelse med koden", async () => {
    const submitEmail = vi.fn().mockResolvedValue({ code: "TENK10" });
    render(
      <ExitIntentOverlay
        forceOpen
        config={DEFAULT_EXIT_INTENT}
        submitEmail={submitEmail}
      />,
    );
    fireEvent.change(await screen.findByTestId("input-exit-intent-email"), {
      target: { value: "kunde@eksempel.no" },
    });
    fireEvent.click(screen.getByTestId("button-exit-intent-accept"));
    expect(await screen.findByTestId("text-exit-intent-accepted")).toHaveTextContent("TENK10");
    expect(submitEmail).toHaveBeenCalledWith("kunde@eksempel.no", "TENK10");
    expect(submitEmail.mock.results[0]?.value).resolves.toEqual({ code: "TENK10" });
  });

  it("rendrer ingenting når enabled=false", () => {
    const { container } = render(
      <ExitIntentOverlay forceOpen config={{ ...DEFAULT_EXIT_INTENT, enabled: false }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("<ExitIntentOverlay /> — admin-preview FeatureOffBanner", () => {
  let getExitIntentMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    sessionStorage.clear();
    const sdkModule = await import("@/lib/sdk");
    getExitIntentMock = sdkModule.sdk.getExitIntent as ReturnType<typeof vi.fn>;
    getExitIntentMock.mockReset();
  });
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    if (typeof window !== "undefined") delete window.__MATRIXCORE__;
  });

  it("rendrer ingenting når SDK-et returnerer feature_disabled og previewDisabled ikke er satt", async () => {
    const { FeatureDisabledError } = await import("@matrixcore/storefront-sdk");
    getExitIntentMock.mockRejectedValue(
      new FeatureDisabledError("exit_intent", "demo-front", "Av"),
    );
    const { container } = render(<ExitIntentOverlay />);
    // Vent til hooken har satt state.
    await new Promise((r) => setTimeout(r, 0));
    expect(container).toBeEmptyDOMElement();
  });

  it("viser banner-exit_intent-disabled når feature_disabled og previewDisabled=true", async () => {
    const { FeatureDisabledError } = await import("@matrixcore/storefront-sdk");
    getExitIntentMock.mockRejectedValue(
      new FeatureDisabledError("exit_intent", "demo-front", "Av"),
    );
    render(<ExitIntentOverlay previewDisabled />);
    expect(await screen.findByTestId("banner-exit_intent-disabled")).toBeInTheDocument();
  });

  it("viser banner automatisk når window.__MATRIXCORE__.adminPreview = true", async () => {
    (window as Window).__MATRIXCORE__ = { adminPreview: true };
    const { FeatureDisabledError } = await import("@matrixcore/storefront-sdk");
    getExitIntentMock.mockRejectedValue(
      new FeatureDisabledError("exit_intent", "demo-front", "Av"),
    );
    render(<ExitIntentOverlay />);
    expect(await screen.findByTestId("banner-exit_intent-disabled")).toBeInTheDocument();
  });
});
