import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup, waitFor } from "@testing-library/react";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import { useTracking } from "./useTracking";

const sampleEvent = {
  eventName: "page_view",
  url: "/",
};

describe("useTracking — feature_disabled-håndtering", () => {
  beforeEach(() => {
    trackEventMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("starter med status='idle' og lastError=null", () => {
    const { result } = renderHook(() => useTracking());
    expect(result.current.status).toBe("idle");
    expect(result.current.lastError).toBeNull();
  });

  it("setter status='ok' når sdk.trackEvent lykkes", async () => {
    trackEventMock.mockResolvedValue({});

    const { result } = renderHook(() => useTracking());
    await act(async () => {
      await result.current.track(sampleEvent);
    });

    await waitFor(() => expect(result.current.status).toBe("ok"));
    expect(result.current.lastError).toBeNull();
    expect(trackEventMock).toHaveBeenCalledTimes(1);
  });

  it("setter status='disabled' når sdk.trackEvent kaster FeatureDisabledError('tracking_pixels')", async () => {
    trackEventMock.mockRejectedValue(
      new FeatureDisabledError("tracking_pixels", "demo-front", "Av"),
    );

    const { result } = renderHook(() => useTracking());
    await act(async () => {
      await result.current.track(sampleEvent);
    });

    await waitFor(() => expect(result.current.status).toBe("disabled"));
  });

  it("blir låst etter 'disabled' — fremtidige track-kall sender ingen ny request (ingen retry-storm)", async () => {
    trackEventMock.mockRejectedValueOnce(
      new FeatureDisabledError("tracking_pixels", "demo-front", "Av"),
    );

    const { result } = renderHook(() => useTracking());
    await act(async () => {
      await result.current.track(sampleEvent);
    });
    await waitFor(() => expect(result.current.status).toBe("disabled"));

    // Etter at hooken er disabled skal nye kall være no-ops uansett
    // hvor mange ganger de kalles.
    await act(async () => {
      await result.current.track(sampleEvent);
      await result.current.track(sampleEvent);
      await result.current.track({ eventName: "purchase" });
    });

    expect(trackEventMock).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("disabled");
  });

  it("blir låst også når feilen er et plain object (cross-bundle)", async () => {
    trackEventMock.mockRejectedValue({
      name: "FeatureDisabledError",
      feature: "tracking_pixels",
      front: "demo-front",
      message: "Av",
    });

    const { result } = renderHook(() => useTracking());
    await act(async () => {
      await result.current.track(sampleEvent);
    });

    await waitFor(() => expect(result.current.status).toBe("disabled"));

    await act(async () => {
      await result.current.track(sampleEvent);
    });
    expect(trackEventMock).toHaveBeenCalledTimes(1);
  });

  it("låser ikke hooken når feature_disabled gjelder en annen feature", async () => {
    trackEventMock
      .mockRejectedValueOnce(new FeatureDisabledError("reviews", "demo-front"))
      .mockResolvedValueOnce({});

    const { result } = renderHook(() => useTracking());
    await act(async () => {
      await result.current.track(sampleEvent);
    });

    await waitFor(() => expect(result.current.status).toBe("error"));

    // Neste kall skal faktisk gå gjennom (hooken er ikke låst).
    await act(async () => {
      await result.current.track(sampleEvent);
    });
    await waitFor(() => expect(result.current.status).toBe("ok"));
    expect(trackEventMock).toHaveBeenCalledTimes(2);
  });

  it("setter status='error' og lastError ved nettverks-/serverfeil uten å låse hooken", async () => {
    const boom = new Error("network down");
    trackEventMock.mockRejectedValueOnce(boom).mockResolvedValueOnce({});

    const { result } = renderHook(() => useTracking());
    await act(async () => {
      await result.current.track(sampleEvent);
    });

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.lastError).toBe(boom);

    await act(async () => {
      await result.current.track(sampleEvent);
    });
    await waitFor(() => expect(result.current.status).toBe("ok"));
    expect(trackEventMock).toHaveBeenCalledTimes(2);
  });
});
