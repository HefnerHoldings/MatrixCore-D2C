import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, cleanup, act } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import { TrackingRoot } from "./TrackingRoot";

describe("<TrackingRoot /> — auto page_view ved navigasjon", () => {
  beforeEach(() => {
    trackEventMock.mockReset();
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
});
