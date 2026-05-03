// Task #786 — tester for Rebestill-siden.
//
// Vi mocker `fetch` direkte og sjekker at lookup-, feil- og confirm-
// flytene rendres som forventet.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import Rebestill from "./Rebestill";

const ok = (body: unknown) =>
  ({ ok: true, json: async () => body }) as unknown as Response;
const fail = (status: number, code: string) =>
  ({ ok: false, status, json: async () => ({ error: code }) }) as unknown as Response;

const sampleLookup = {
  ok: true,
  product: {
    id: "prod-1",
    slug: "betakaroten-30",
    name: "Betakaroten 30",
    priceMinor: 39900,
    currency: "NOK",
    imageUrl: null,
  },
  quantity: 1,
  intervalDays: 28,
  shippingTo: {
    fullName: "Ola Nordmann",
    address: "Storgata 1",
    zipCode: "0150",
    city: "Oslo",
    phone: "+4790000000",
    email: "ola@example.com",
  },
  paymentMethod: { kind: "vipps_recurring", label: "Vipps", saved: true },
  expiresAt: "2026-05-10T00:00:00.000Z",
};

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Rebestill />
    </Router>,
  );
}

describe("<Rebestill />", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("viser produktnavn, adresse og betalingsmetode etter vellykket lookup", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(ok(sampleLookup));
    renderAt("/rebestill/abc123def456");
    await waitFor(() => screen.getByTestId("rebestill-root"));
    expect(screen.getByTestId("text-rebestill-title")).toHaveTextContent("Betakaroten 30");
    expect(screen.getByTestId("text-rebestill-address")).toHaveTextContent("Storgata 1");
    expect(screen.getByTestId("text-rebestill-payment")).toHaveTextContent("lagret Vipps");
  });

  it("viser feilmelding når lenken er utløpt (HTTP 410)", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(fail(410, "expired"));
    renderAt("/rebestill/expired-nonce");
    await waitFor(() => screen.getByTestId("rebestill-error"));
    expect(screen.getByTestId("rebestill-error")).toHaveTextContent("Lenken har gått ut");
  });

  it("viser feilmelding når lenken er brukt", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(fail(410, "already_used"));
    renderAt("/rebestill/used-nonce");
    await waitFor(() => screen.getByTestId("rebestill-error"));
    expect(screen.getByTestId("rebestill-error")).toHaveTextContent("allerede brukt");
  });

  it("sender confirm-request med override-adresse når brukeren redigerer", async () => {
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(ok(sampleLookup));
    fetchMock.mockResolvedValueOnce(
      ok({ ok: true, orderId: "ord-99", orderNumber: "RE-XYZ" }),
    );
    renderAt("/rebestill/abc123def456");
    await waitFor(() => screen.getByTestId("rebestill-root"));

    fireEvent.click(screen.getByTestId("button-edit-address"));
    const street = screen.getByTestId("input-address-street") as HTMLInputElement;
    fireEvent.change(street, { target: { value: "Nyveien 5" } });

    fireEvent.click(screen.getByTestId("button-confirm-reorder"));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const lastCall = fetchMock.mock.calls[1];
    expect(String(lastCall[0])).toContain("/reorder/abc123def456/confirm");
    const body = JSON.parse((lastCall[1] as RequestInit).body as string);
    expect(body.shippingTo.address).toBe("Nyveien 5");
  });
});
