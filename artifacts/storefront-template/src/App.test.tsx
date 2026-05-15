// Task #581 — verifiserer at <CookieBanner /> faktisk mountes globalt i
// App-treet slik at samtykke-dialogen vises på enhver storefront-rute.
// Vi mocker tunge sidevisninger og side-effekter (TrackingRoot,
// ExitIntentOverlay osv.) for å holde testen smal — fokus er kun at
// banneret er en del av app-treet, ikke at hele storefronten kjører.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const getCookieBannerMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getCookieBanner: (...args: unknown[]) => getCookieBannerMock(...args),
  },
}));

vi.mock("./components/TrackingRoot", () => ({
  TrackingRoot: () => null,
}));
vi.mock("./components/HelloFrontBanner", () => ({
  HelloFrontBanner: () => null,
}));
vi.mock("./components/ExitIntentOverlay", () => ({
  ExitIntentOverlay: () => null,
}));
vi.mock("./components/DesignChecklistOverlay", () => ({
  DesignChecklistOverlay: () => null,
}));
vi.mock("./components/ChatBubble", () => ({
  ChatBubble: () => null,
}));
vi.mock("./pages/Home", () => ({ default: () => <div>home</div> }));
vi.mock("./pages/Product", () => ({ default: () => <div>product</div> }));
vi.mock("./pages/Category", () => ({ default: () => <div>category</div> }));
vi.mock("./pages/Checkout", () => ({ default: () => <div>checkout</div> }));
vi.mock("./pages/Takk", () => ({ default: () => <div>takk</div> }));
vi.mock("./pages/Portal", () => ({ default: () => <div>portal</div> }));
vi.mock("./pages/Vilkar", () => ({ default: () => <div>vilkar</div> }));
vi.mock("./pages/Quiz", () => ({ default: () => <div>quiz</div> }));
vi.mock("./pages/Live", () => ({ default: () => <div>live</div> }));
vi.mock("./pages/Landing", () => ({ default: () => <div>landing</div> }));
vi.mock("./pages/OmOss", () => ({ default: () => <div>om-oss</div> }));
vi.mock("./pages/Kontakt", () => ({ default: () => <div>kontakt</div> }));
vi.mock("./pages/Rebestill", () => ({ default: () => <div>rebestill</div> }));
vi.mock("./pages/Forhandsfyll", () => ({
  default: () => <div>forhandsfyll</div>,
}));
vi.mock("./pages/Undersokelse", () => ({
  default: () => <div>undersokelse</div>,
}));

import App from "./App";

const sampleConfig = {
  enabled: true,
  position: "bottom" as const,
  acceptAllLabel: "Godta alle",
  rejectAllLabel: "Avvis",
  customizeLabel: "Tilpass",
  categories: [
    { key: "necessary", label: "Nødvendig", description: "", required: true },
  ],
};

describe("<App /> — CookieBanner mounting (Task #581)", () => {
  beforeEach(() => {
    getCookieBannerMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("mounter <CookieBanner /> globalt på rot-ruten ('/')", async () => {
    getCookieBannerMock.mockResolvedValue(sampleConfig);
    const { hook } = memoryLocation({ path: "/" });

    render(
      <Router hook={hook}>
        <App />
      </Router>,
    );

    expect(
      await screen.findByTestId("banner-cookie-content"),
    ).toBeInTheDocument();
    expect(getCookieBannerMock).toHaveBeenCalledTimes(1);
  });

  it("mounter <CookieBanner /> også på andre ruter (f.eks. /portal)", async () => {
    getCookieBannerMock.mockResolvedValue(sampleConfig);
    const { hook } = memoryLocation({ path: "/portal" });

    render(
      <Router hook={hook}>
        <App />
      </Router>,
    );

    expect(
      await screen.findByTestId("banner-cookie-content"),
    ).toBeInTheDocument();
  });
});
