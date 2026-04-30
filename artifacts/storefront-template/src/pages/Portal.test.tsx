import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const getCapabilitiesMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getCapabilities: (...args: unknown[]) => getCapabilitiesMock(...args),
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
});
