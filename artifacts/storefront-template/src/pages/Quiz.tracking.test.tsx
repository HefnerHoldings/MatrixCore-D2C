// Task #888 — verifiserer at Quiz fyrer product_click med
// source: recommendation når kunden klikker "Se produktet"-lenken
// på resultat-siden.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const getQuizMock = vi.fn();
const startQuizMock = vi.fn();
const submitQuizAnswersMock = vi.fn();
const getProductBySlugMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getQuiz: (...args: unknown[]) => getQuizMock(...args),
    startQuiz: (...args: unknown[]) => startQuizMock(...args),
    submitQuizAnswers: (...args: unknown[]) => submitQuizAnswersMock(...args),
    getProductBySlug: (...args: unknown[]) => getProductBySlugMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import Quiz from "./Quiz";

const quizFixture = {
  slug: "skintype",
  title: "Finn riktig produkt",
  intro: "Svar på 1 spørsmål.",
  questions: [
    {
      id: "q1",
      prompt: "Hvilken hudtype har du?",
      options: [
        { value: "dry", label: "Tørr" },
        { value: "oily", label: "Fet" },
      ],
    },
  ],
};

const recommendation = {
  productSlug: "vare-en",
  headline: "Vi anbefaler dette",
  body: null,
};

const recommendedProduct = {
  id: "p1",
  slug: "vare-en",
  sku: "SKU-1",
  name: "Vare én",
  priceMinor: 12900,
};

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Quiz />
    </Router>,
  );
}

describe("<Quiz /> — product_click-tracking på anbefalingen", () => {
  beforeEach(() => {
    getQuizMock.mockReset();
    startQuizMock.mockReset();
    submitQuizAnswersMock.mockReset();
    getProductBySlugMock.mockReset();
    trackEventMock.mockReset();
    getQuizMock.mockResolvedValue(quizFixture);
    startQuizMock.mockResolvedValue({});
    submitQuizAnswersMock.mockResolvedValue({
      answerId: "ans-1",
      recommendation,
      discount: null,
    });
    getProductBySlugMock.mockResolvedValue(recommendedProduct);
    trackEventMock.mockResolvedValue({});
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("sender product_click én gang når 'Se produktet' klikkes", async () => {
    renderAt("/quiz");
    // Velg et svar og send inn.
    const opt = await screen.findByTestId("button-quiz-option-q1-dry");
    fireEvent.click(opt);
    const submit = await screen.findByTestId("button-quiz-submit");
    fireEvent.click(submit);
    // Vent på at anbefalings-lenken kommer, og deretter på at recProduct
    // er hentet — knappen er disabled inntil getProductBySlug har løst
    // (se Quiz.tsx). Da har vi også produktets id i payload-en.
    const link = await screen.findByTestId("link-quiz-rec-vare-en");
    await waitFor(() => {
      const btn = screen.getByTestId("button-quiz-buy-recommended") as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
    });
    fireEvent.click(link);
    await waitFor(() => {
      const clicks = trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      );
      expect(clicks).toHaveLength(1);
    });
    const call = trackEventMock.mock.calls.find(
      (c) => (c[0] as { eventName: string }).eventName === "product_click",
    )!;
    expect(call[0]).toMatchObject({
      eventName: "product_click",
      payload: {
        productId: "p1",
        productSlug: "vare-en",
        quizSlug: "skintype",
        source: "recommendation",
      },
    });
  });

  it("re-render uten klikk sender ikke product_click", async () => {
    const { hook } = memoryLocation({ path: "/quiz", static: true });
    const { rerender } = render(
      <Router hook={hook}>
        <Quiz />
      </Router>,
    );
    const opt = await screen.findByTestId("button-quiz-option-q1-dry");
    fireEvent.click(opt);
    const submit = await screen.findByTestId("button-quiz-submit");
    fireEvent.click(submit);
    await screen.findByTestId("link-quiz-rec-vare-en");
    rerender(
      <Router hook={hook}>
        <Quiz />
      </Router>,
    );
    expect(
      trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      ),
    ).toHaveLength(0);
  });
});
