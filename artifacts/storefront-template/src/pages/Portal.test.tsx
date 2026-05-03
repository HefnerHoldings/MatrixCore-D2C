import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const getCapabilitiesMock = vi.fn();
const getMyReferralCodeMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getCapabilities: (...args: unknown[]) => getCapabilitiesMock(...args),
    getMyReferralCode: (...args: unknown[]) => getMyReferralCodeMock(...args),
  },
}));

import Portal from "./Portal";

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Portal />
    </Router>,
  );
}

describe("<Portal /> — disabledMessages-overstyring", () => {
  beforeEach(() => {
    getCapabilitiesMock.mockReset();
    getMyReferralCodeMock.mockReset();
    getMyReferralCodeMock.mockRejectedValue(new Error("auth_required"));
  });

  afterEach(() => {
    cleanup();
  });

  it("bruker butikkens egendefinerte tekst for customer_portal når den finnes", async () => {
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo",
      features: { customer_portal: false, loyalty: false },
      disabledMessages: {
        customer_portal: "Min side kommer snart — følg oss på Instagram!",
      },
    });

    renderAt("/min-side");

    const banner = await screen.findByTestId("banner-customer_portal-disabled");
    expect(banner).toHaveTextContent("Min side kommer snart — følg oss på Instagram!");
  });

  it("bruker butikkens egendefinerte tekst for loyalty når den finnes", async () => {
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo",
      features: { customer_portal: true, loyalty: false },
      disabledMessages: {
        loyalty: "Vårt poengprogram er pause — bli med på nyhetsbrevet for å være først ute.",
      },
    });

    renderAt("/min-side");

    const banner = await screen.findByTestId("banner-loyalty-disabled");
    expect(banner).toHaveTextContent("Vårt poengprogram er pause — bli med på nyhetsbrevet for å være først ute.");
  });

  it("faller tilbake til default-tekst når disabledMessages mangler nøkkelen", async () => {
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo",
      features: { customer_portal: false, loyalty: true },
      disabledMessages: {},
    });

    renderAt("/min-side");

    const banner = await screen.findByTestId("banner-customer_portal-disabled");
    expect(banner).toHaveTextContent("Kunde-portal er ikke tilgjengelig på denne butikken.");
  });

  it("ignorerer tomme/whitespace-overstyringer og viser default-tekst", async () => {
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo",
      features: { customer_portal: true, loyalty: false },
      disabledMessages: { loyalty: "   " },
    });

    renderAt("/min-side");

    const banner = await screen.findByTestId("banner-loyalty-disabled");
    expect(banner).toHaveTextContent("Lojalitet er ikke tilgjengelig på denne butikken.");
  });

  it("viser ingen disabled-bannere når begge features er på", async () => {
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo",
      features: { customer_portal: true, loyalty: true },
      disabledMessages: {},
    });

    renderAt("/min-side");

    await screen.findByTestId("text-loyalty-placeholder");
    await waitFor(() => {
      expect(screen.queryByTestId("banner-customer_portal-disabled")).not.toBeInTheDocument();
      expect(screen.queryByTestId("banner-loyalty-disabled")).not.toBeInTheDocument();
    });
  });

  it("viser banner-customer_portal-disabled når sdk.getCapabilities kaster FeatureDisabledError('customer_portal')", async () => {
    getCapabilitiesMock.mockRejectedValue(
      new FeatureDisabledError("customer_portal", "demo-front", "Av"),
    );

    renderAt("/min-side");

    expect(
      await screen.findByTestId("banner-customer_portal-disabled"),
    ).toBeInTheDocument();
  });

  it("viser banner også når feilen er et plain object (cross-bundle)", async () => {
    getCapabilitiesMock.mockRejectedValue({
      name: "FeatureDisabledError",
      feature: "customer_portal",
      front: "demo-front",
      message: "Av",
    });

    renderAt("/min-side");

    expect(
      await screen.findByTestId("banner-customer_portal-disabled"),
    ).toBeInTheDocument();
  });

  it("viser ikke customer_portal-banneret når feature_disabled gjelder en annen feature", async () => {
    getCapabilitiesMock.mockRejectedValue(
      new FeatureDisabledError("reviews", "demo-front"),
    );

    renderAt("/min-side");

    await waitFor(() => expect(getCapabilitiesMock).toHaveBeenCalled());
    expect(
      await screen.findByTestId("text-portal-error"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("banner-customer_portal-disabled"),
    ).not.toBeInTheDocument();
  });
});
