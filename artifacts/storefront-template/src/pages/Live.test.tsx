import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const getLiveShowMock = vi.fn();
const getLiveShowLiveMock = vi.fn();
const sendLiveShowEventMock = vi.fn();
const getCapabilitiesMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getLiveShow: (...args: unknown[]) => getLiveShowMock(...args),
    getLiveShowLive: (...args: unknown[]) => getLiveShowLiveMock(...args),
    sendLiveShowEvent: (...args: unknown[]) => sendLiveShowEventMock(...args),
    getCapabilities: (...args: unknown[]) => getCapabilitiesMock(...args),
  },
}));

import Live from "./Live";

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Live />
    </Router>,
  );
}

describe("<Live /> — disabledMessages-overstyring (Task #1486)", () => {
  beforeEach(() => {
    getLiveShowMock.mockReset();
    getLiveShowLiveMock.mockReset();
    sendLiveShowEventMock.mockReset();
    getCapabilitiesMock.mockReset();
    sendLiveShowEventMock.mockResolvedValue(undefined);
    getLiveShowLiveMock.mockResolvedValue({ participants: 0, messages: [], reactions: [], hostMessages: [], pinnedHostMessage: null });
    getLiveShowMock.mockRejectedValue(
      new FeatureDisabledError("live_shopping", "demo-front", "Av"),
    );
  });

  afterEach(() => {
    cleanup();
  });

  it("bruker butikkens egendefinerte tittel og beskrivelse for live_shopping når de finnes", async () => {
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo",
      features: { live_shopping: false },
      disabledMessages: {
        live_shopping: "Vår live-shopping er pause — følg oss på Instagram!",
      },
      disabledDescriptions: {
        live_shopping: "Vi er tilbake med ny sending neste mandag.",
      },
    });

    renderAt("/live/demo");

    const banner = await screen.findByTestId("banner-live_shopping-disabled");
    expect(banner).toHaveTextContent("Vår live-shopping er pause — følg oss på Instagram!");
    expect(banner).toHaveTextContent("Vi er tilbake med ny sending neste mandag.");
  });

  it("faller tilbake til default-tekst når disabledMessages mangler nøkkelen", async () => {
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo",
      features: { live_shopping: false },
      disabledMessages: {},
      disabledDescriptions: {},
    });

    renderAt("/live/demo");

    const banner = await screen.findByTestId("banner-live_shopping-disabled");
    expect(banner).toHaveTextContent("Live-shopping er ikke tilgjengelig på denne butikken.");
    expect(banner).toHaveTextContent("Butikken har slått av denne funksjonen.");
  });

  it("ignorerer tomme/whitespace-overstyringer og viser default-tekst", async () => {
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo",
      features: { live_shopping: false },
      disabledMessages: { live_shopping: "   " },
      disabledDescriptions: { live_shopping: "   " },
    });

    renderAt("/live/demo");

    const banner = await screen.findByTestId("banner-live_shopping-disabled");
    expect(banner).toHaveTextContent("Live-shopping er ikke tilgjengelig på denne butikken.");
    expect(banner).toHaveTextContent("Butikken har slått av denne funksjonen.");
  });

  it("viser banner-live_shopping-disabled selv når getCapabilities feiler", async () => {
    getCapabilitiesMock.mockRejectedValue(new Error("network"));

    renderAt("/live/demo");

    const banner = await screen.findByTestId("banner-live_shopping-disabled");
    expect(banner).toHaveTextContent("Live-shopping er ikke tilgjengelig på denne butikken.");
  });
});
