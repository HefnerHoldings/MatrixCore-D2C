// Task #1064 — frontend-test for multi-produkt-anmeldelse på Ditt Produkt.
//
// Sikrer at radio-valget for produkt vises kun når token-en peker på en
// ordre med >1 distinkt produkt, at "Send anmeldelse" er disabled inntil
// brukeren har valgt, og at SDK-kallet sender med riktig productSlug.
// Den motsatte stien (én-produkts-ordre) skal IKKE rendre radio-en og
// skal kalle SDK uten productSlug.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const submitReviewMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    submitReview: (...a: unknown[]) => submitReviewMock(...a),
  },
}));

import Anmeldelse from "./Anmeldelse";

function renderAnmeldelse(token = "tok-multi") {
  const { hook } = memoryLocation({ path: `/anmeldelse/${token}`, static: true });
  return render(
    <Router hook={hook}>
      <Anmeldelse />
    </Router>,
  );
}

function mockVerifyToken(payload: Record<string, unknown>) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => payload,
  } as Response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("<Anmeldelse /> — multi-produkt-valg", () => {
  beforeEach(() => {
    submitReviewMock.mockReset();
    submitReviewMock.mockResolvedValue(undefined);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("viser radio for >1 produkt, blokkerer send til valg er gjort, og sender productSlug", async () => {
    mockVerifyToken({
      valid: true,
      alreadySubmitted: false,
      customerName: "Ola Nordmann",
      customerEmail: "ola@example.com",
      products: [
        { productSlug: "royal-tan", productName: "Ditt Produkt" },
        { productSlug: "betakaroten", productName: "Betakaroten 30" },
      ],
    });

    renderAnmeldelse("tok-multi");

    // Radio-gruppen rendres når det er >1 produkt.
    await waitFor(() => expect(screen.getByTestId("group-product-choice")).toBeTruthy());
    expect(screen.getByTestId("radio-product-royal-tan")).toBeTruthy();
    expect(screen.getByTestId("radio-product-betakaroten")).toBeTruthy();

    // Fyll ut resten av skjemaet (navn/e-post auto-fyltes fra token-svar).
    fireEvent.change(screen.getByTestId("textarea-body"), {
      target: { value: "Veldig fornøyd med produktet." },
    });

    // Send-knappen skal være disabled så lenge ingen produkt er valgt.
    const submitBtn = screen.getByTestId("button-submit-review") as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    // Velg produkt — knappen skal nå bli aktiv.
    fireEvent.click(screen.getByTestId("radio-product-betakaroten"));
    await waitFor(() => expect(submitBtn.disabled).toBe(false));

    fireEvent.click(submitBtn);

    await waitFor(() => expect(submitReviewMock).toHaveBeenCalledTimes(1));
    const payload = submitReviewMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.productSlug).toBe("betakaroten");
    expect(payload.orderToken).toBe("tok-multi");
    expect(payload.customerName).toBe("Ola Nordmann");
    expect(payload.customerEmail).toBe("ola@example.com");
  });

  it("rendrer ikke radio for én-produkts-ordre og sender uten productSlug", async () => {
    mockVerifyToken({
      valid: true,
      alreadySubmitted: false,
      customerName: "Kari Hansen",
      customerEmail: "kari@example.com",
      products: [
        { productSlug: "royal-tan", productName: "Ditt Produkt" },
      ],
    });

    renderAnmeldelse("tok-single");

    // Vent til token-fetch er ferdig — auto-fyllt navn er det synlige
    // signalet på at verify-token-svaret har blitt prosessert.
    await waitFor(() => {
      const nameInput = screen.getByTestId("input-name") as HTMLInputElement;
      expect(nameInput.value).toBe("Kari Hansen");
    });

    // Ingen radio skal vises for én-produkts-ordrer.
    expect(screen.queryByTestId("group-product-choice")).toBeNull();
    expect(screen.queryByTestId("radio-product-royal-tan")).toBeNull();

    fireEvent.change(screen.getByTestId("textarea-body"), {
      target: { value: "Funker fint for meg." },
    });

    const submitBtn = screen.getByTestId("button-submit-review") as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);
    fireEvent.click(submitBtn);

    await waitFor(() => expect(submitReviewMock).toHaveBeenCalledTimes(1));
    const payload = submitReviewMock.mock.calls[0][0] as Record<string, unknown>;
    // Ingen radio betyr ingen UI-tvang — sluggen utelates fra
    // payloaden, og server auto-utleder den fra ordrelinjen.
    expect(payload.productSlug).toBeUndefined();
    expect(payload.orderToken).toBe("tok-single");
  });
});
