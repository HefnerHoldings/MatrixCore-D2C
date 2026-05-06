import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, cleanup, act } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const trackEventMock = vi.fn();
const getCapabilitiesMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
    getCapabilities: (...args: unknown[]) => getCapabilitiesMock(...args),
  },
}));

import { TrackingRoot } from "./TrackingRoot";

describe("<TrackingRoot /> — auto page_view ved navigasjon", () => {
  beforeEach(() => {
    trackEventMock.mockReset();
    getCapabilitiesMock.mockReset();
    getCapabilitiesMock.mockResolvedValue({
      features: {},
      disabledMessages: {},
      disabledDescriptions: {},
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("sender én page_view ved første mount med initial URL", async () => {
    trackEventMock.mockResolvedValue({});
    const { hook } = memoryLocation({ path: "/" });

    render(
      <Router hook={hook}>
        <TrackingRoot />
      </Router>,
    );

    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(1));
    expect(trackEventMock).toHaveBeenCalledWith({
      eventName: "page_view",
      url: "/",
    });
  });

  it("sender én ny page_view per nytt URL ved navigasjon", async () => {
    trackEventMock.mockResolvedValue({});
    const { hook, navigate } = memoryLocation({ path: "/" });

    render(
      <Router hook={hook}>
        <TrackingRoot />
      </Router>,
    );

    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(1));

    await act(async () => {
      navigate("/produkt/abc");
    });

    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(2));
    expect(trackEventMock).toHaveBeenLastCalledWith({
      eventName: "page_view",
      url: "/produkt/abc",
    });

    await act(async () => {
      navigate("/kasse");
    });

    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(3));
    expect(trackEventMock).toHaveBeenLastCalledWith({
      eventName: "page_view",
      url: "/kasse",
    });
  });

  it("sender ikke duplikat page_view når samme URL settes på nytt", async () => {
    trackEventMock.mockResolvedValue({});
    const { hook, navigate } = memoryLocation({ path: "/" });

    render(
      <Router hook={hook}>
        <TrackingRoot />
      </Router>,
    );
    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(1));

    await act(async () => {
      navigate("/");
    });

    // Ingen ekstra kall — useEffect-deps har ikke endret seg.
    expect(trackEventMock).toHaveBeenCalledTimes(1);
  });

  it("låser tracking etter første FeatureDisabledError('tracking_pixels') — fremtidige navigasjoner sender ingen request", async () => {
    trackEventMock.mockRejectedValue(
      new FeatureDisabledError("tracking_pixels", "demo-front", "Av"),
    );
    const { hook, navigate } = memoryLocation({ path: "/" });

    render(
      <Router hook={hook}>
        <TrackingRoot />
      </Router>,
    );

    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(1));

    await act(async () => {
      navigate("/produkt/abc");
    });
    await act(async () => {
      navigate("/kasse");
    });
    await act(async () => {
      navigate("/portal");
    });

    // useTracking-hooken skal ha låst seg etter første disabled-svar.
    expect(trackEventMock).toHaveBeenCalledTimes(1);
  });

  it("rendrer ingenting i DOM-en", async () => {
    trackEventMock.mockResolvedValue({});
    const { hook } = memoryLocation({ path: "/" });

    const { container } = render(
      <Router hook={hook}>
        <TrackingRoot />
      </Router>,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("viser banner-tracking_pixels-disabled når previewDisabled=true og useTracking().status === 'disabled'", async () => {
    trackEventMock.mockRejectedValue(
      new FeatureDisabledError("tracking_pixels", "demo-front", "Av"),
    );
    const { hook } = memoryLocation({ path: "/" });

    const { findByTestId } = render(
      <Router hook={hook}>
        <TrackingRoot previewDisabled />
      </Router>,
    );

    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(1));
    const banner = await findByTestId("banner-tracking_pixels-disabled");
    expect(banner).toBeInTheDocument();
  });

  it("rendrer fortsatt null når sporing er av men previewDisabled ikke er satt (prod-default)", async () => {
    trackEventMock.mockRejectedValue(
      new FeatureDisabledError("tracking_pixels", "demo-front", "Av"),
    );
    const { hook } = memoryLocation({ path: "/" });

    const { container, queryByTestId } = render(
      <Router hook={hook}>
        <TrackingRoot />
      </Router>,
    );

    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(1));
    expect(queryByTestId("banner-tracking_pixels-disabled")).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });
});

// Task #591 — Auto-detekt admin-preview også for tracking_pixels.
function setAdminPreviewFlag(value: boolean | undefined): void {
  const w = window as unknown as { __MATRIXCORE__?: { adminPreview?: boolean } };
  if (value === undefined) {
    delete w.__MATRIXCORE__;
    return;
  }
  w.__MATRIXCORE__ = { ...(w.__MATRIXCORE__ ?? {}), adminPreview: value };
}

describe("<TrackingRoot /> — auto-detekt admin-preview (Task #591)", () => {
  beforeEach(() => {
    trackEventMock.mockReset();
    getCapabilitiesMock.mockReset();
    getCapabilitiesMock.mockResolvedValue({
      features: {},
      disabledMessages: {},
      disabledDescriptions: {},
    });
    setAdminPreviewFlag(undefined);
  });

  afterEach(() => {
    cleanup();
    setAdminPreviewFlag(undefined);
  });

  it("viser banner-tracking_pixels-disabled i admin-preview når trackEvent kaster FeatureDisabledError", async () => {
    setAdminPreviewFlag(true);
    trackEventMock.mockRejectedValue(
      new FeatureDisabledError("tracking_pixels", "demo-front", "Av"),
    );
    const { hook } = memoryLocation({ path: "/" });

    const { findByTestId } = render(
      <Router hook={hook}>
        <TrackingRoot />
      </Router>,
    );

    expect(
      await findByTestId("banner-tracking_pixels-disabled"),
    ).toBeInTheDocument();
  });

  it("rendrer ingenting i live storefront (adminPreview=false) selv når tracking er av", async () => {
    setAdminPreviewFlag(false);
    trackEventMock.mockRejectedValue(
      new FeatureDisabledError("tracking_pixels", "demo-front", "Av"),
    );
    const { hook } = memoryLocation({ path: "/" });

    const { container, queryByTestId } = render(
      <Router hook={hook}>
        <TrackingRoot />
      </Router>,
    );

    await waitFor(() => expect(trackEventMock).toHaveBeenCalled());
    expect(queryByTestId("banner-tracking_pixels-disabled")).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });

  it("viser admin-overstyrt tekst i preview-banneret når frontCapabilities.disabledMessages.tracking_pixels er satt (Task #1278)", async () => {
    setAdminPreviewFlag(true);
    trackEventMock.mockRejectedValue(
      new FeatureDisabledError("tracking_pixels", "demo-front", "Av"),
    );
    getCapabilitiesMock.mockResolvedValue({
      features: {},
      disabledMessages: {
        tracking_pixels:
          "Sporing er midlertidig pauset i påvente av ny GDPR-vurdering.",
      },
      disabledDescriptions: {
        tracking_pixels:
          "Vi skrur den på igjen så snart personvernombudet har signert.",
      },
    });
    const { hook } = memoryLocation({ path: "/" });

    const { findByTestId } = render(
      <Router hook={hook}>
        <TrackingRoot />
      </Router>,
    );

    const banner = await findByTestId("banner-tracking_pixels-disabled");
    await waitFor(() =>
      expect(banner.textContent).toContain(
        "Sporing er midlertidig pauset i påvente av ny GDPR-vurdering.",
      ),
    );
    expect(banner.textContent).toContain(
      "Vi skrur den på igjen så snart personvernombudet har signert.",
    );
  });

  it("eksplisitt disabledTitle/disabledDescription-prop vinner over caps og default", async () => {
    setAdminPreviewFlag(true);
    trackEventMock.mockRejectedValue(
      new FeatureDisabledError("tracking_pixels", "demo-front", "Av"),
    );
    getCapabilitiesMock.mockResolvedValue({
      features: {},
      disabledMessages: { tracking_pixels: "Skal ikke vises." },
      disabledDescriptions: { tracking_pixels: "Skal heller ikke vises." },
    });
    const { hook } = memoryLocation({ path: "/" });

    const { findByTestId } = render(
      <Router hook={hook}>
        <TrackingRoot
          disabledTitle="Eksplisitt overskrift"
          disabledDescription="Eksplisitt under-tekst"
        />
      </Router>,
    );

    const banner = await findByTestId("banner-tracking_pixels-disabled");
    await waitFor(() =>
      expect(banner.textContent).toContain("Eksplisitt overskrift"),
    );
    expect(banner.textContent).toContain("Eksplisitt under-tekst");
    expect(banner.textContent).not.toContain("Skal ikke vises.");
  });

  it("rendrer ingenting i admin-preview når tracking faktisk fungerer", async () => {
    setAdminPreviewFlag(true);
    trackEventMock.mockResolvedValue({});
    const { hook } = memoryLocation({ path: "/" });

    const { container, queryByTestId } = render(
      <Router hook={hook}>
        <TrackingRoot />
      </Router>,
    );

    await waitFor(() => expect(trackEventMock).toHaveBeenCalled());
    expect(queryByTestId("banner-tracking_pixels-disabled")).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });
});
