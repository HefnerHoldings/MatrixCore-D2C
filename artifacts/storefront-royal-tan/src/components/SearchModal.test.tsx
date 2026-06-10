// Task #2012 (SS-2) — verifiserer at header-søke-modalen i Ditt Produkt
// debouncer suggest-kallet, viser forslag, og navigerer til /sok?q=…
// ved Enter eller forslag-klikk.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, act } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const searchSuggestMock = vi.fn();
const fetchTrendingMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    searchSuggest: (...args: unknown[]) => searchSuggestMock(...args),
    fetchTrending: (...args: unknown[]) => fetchTrendingMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import SearchModal from "./SearchModal";

function renderModal() {
  const { hook, history } = memoryLocation({ path: "/", record: true });
  const onClose = vi.fn();
  const utils = render(
    <Router hook={hook}>
      <SearchModal open={true} onClose={onClose} />
    </Router>,
  );
  return { ...utils, onClose, history };
}

describe("<SearchModal /> — autocomplete", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    searchSuggestMock.mockReset();
    fetchTrendingMock.mockReset();
    trackEventMock.mockReset();
    searchSuggestMock.mockResolvedValue({
      suggestions: [
        { kind: "product", text: "Ditt Produkt", slug: "royal-tan" },
        { kind: "query", text: "selvbruning", slug: null },
      ],
    });
    fetchTrendingMock.mockResolvedValue({
      queries: [
        { query: "selvbruning", searches: 42 },
        { query: "ansikt", searches: 17 },
      ],
    });
    trackEventMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  // Hjelper: vent på at en mikro-tick har kjørt slik at promise-callbacks
  // (sdk.searchSuggest().then(...)) får oppdatert state, mens vi
  // fortsatt har fake-timers aktive.
  async function flush() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it("debouncer (~200 ms) før den kaller searchSuggest, og viser forslag", async () => {
    renderModal();
    const input = screen.getByTestId("input-search-modal");
    fireEvent.change(input, { target: { value: "ro" } });

    expect(searchSuggestMock).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(220);
    });
    await flush();

    expect(searchSuggestMock).toHaveBeenCalledTimes(1);
    expect(searchSuggestMock.mock.calls[0][0]).toMatchObject({ q: "ro" });

    expect(screen.getByTestId("button-suggestion-0")).toBeTruthy();
    expect(screen.getByTestId("button-suggestion-1")).toBeTruthy();
  });

  it("Enter på input navigerer til /sok?q=… og lukker modal", async () => {
    const { history, onClose } = renderModal();
    const input = screen.getByTestId("input-search-modal");
    fireEvent.change(input, { target: { value: "tan" } });
    const form = input.closest("form")!;
    fireEvent.submit(form);

    expect(onClose).toHaveBeenCalled();
    expect(history[history.length - 1]).toBe("/sok?q=tan");
  });

  it("klikk på query-forslag navigerer til /sok?q=…", async () => {
    const { history, onClose } = renderModal();
    const input = screen.getByTestId("input-search-modal");
    fireEvent.change(input, { target: { value: "se" } });
    await act(async () => {
      vi.advanceTimersByTime(220);
    });
    await flush();
    fireEvent.click(screen.getByTestId("button-suggestion-1"));

    expect(onClose).toHaveBeenCalled();
    expect(history[history.length - 1]).toBe("/sok?q=selvbruning");
  });

  it("klikk på produkt-forslag navigerer til /bestill?produkt=slug", async () => {
    const { history, onClose } = renderModal();
    const input = screen.getByTestId("input-search-modal");
    fireEvent.change(input, { target: { value: "ro" } });
    await act(async () => {
      vi.advanceTimersByTime(220);
    });
    await flush();
    fireEvent.click(screen.getByTestId("button-suggestion-0"));

    expect(onClose).toHaveBeenCalled();
    expect(history[history.length - 1]).toBe("/bestill?produkt=royal-tan");
  });

  it("kort prefiks (< 2 tegn) trigger ikke suggest-kall", async () => {
    renderModal();
    const input = screen.getByTestId("input-search-modal");
    fireEvent.change(input, { target: { value: "r" } });
    await act(async () => {
      vi.advanceTimersByTime(220);
    });
    await flush();
    expect(searchSuggestMock).not.toHaveBeenCalled();
  });

  it("viser trending-forslag når input er tomt", async () => {
    renderModal();
    await flush();
    expect(fetchTrendingMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("region-search-trending")).toBeTruthy();
    expect(screen.getByTestId("button-trending-suggestion-0")).toBeTruthy();
    expect(screen.getByTestId("button-trending-suggestion-1")).toBeTruthy();
  });

  it("trending er skjult når prefiks er ≥ 2 tegn", async () => {
    renderModal();
    await flush();
    const input = screen.getByTestId("input-search-modal");
    fireEvent.change(input, { target: { value: "ro" } });
    await act(async () => {
      vi.advanceTimersByTime(220);
    });
    await flush();
    expect(screen.queryByTestId("region-search-trending")).toBeNull();
  });

  it("klikk på trending-forslag fyrer search_performed med source=trending_suggest og navigerer", async () => {
    const { history, onClose } = renderModal();
    await flush();
    fireEvent.click(screen.getByTestId("button-trending-suggestion-1"));

    expect(trackEventMock).toHaveBeenCalledTimes(1);
    expect(trackEventMock.mock.calls[0][0]).toMatchObject({
      eventName: "search_performed",
      payload: { query: "ansikt", source: "trending_suggest" },
    });
    expect(onClose).toHaveBeenCalled();
    expect(history[history.length - 1]).toBe("/sok?q=ansikt");
  });

  // Task #2070
  it("husker brukerens søk i localStorage og viser dem som 'Nylige søk' over trending", async () => {
    window.localStorage.setItem(
      "royaltan:recent-searches",
      JSON.stringify(["mousse", "krem"]),
    );
    renderModal();
    await flush();

    expect(screen.getByTestId("region-search-recent")).toBeTruthy();
    expect(screen.getByTestId("button-recent-suggestion-0").textContent).toContain("mousse");
    expect(screen.getByTestId("button-recent-suggestion-1").textContent).toContain("krem");

    // Recent skal stå over trending i DOM-rekkefølge.
    const recent = screen.getByTestId("region-search-recent");
    const trending = screen.getByTestId("region-search-trending");
    expect(recent.compareDocumentPosition(trending) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("legger til søkte spørringer i nylige søk (unik, maks 5, mest nylig først)", async () => {
    const { onClose } = renderModal();
    const input = screen.getByTestId("input-search-modal");
    fireEvent.change(input, { target: { value: "tan" } });
    fireEvent.submit(input.closest("form")!);
    expect(onClose).toHaveBeenCalled();

    const stored = JSON.parse(window.localStorage.getItem("royaltan:recent-searches") || "[]");
    expect(stored).toEqual(["tan"]);
  });

  it("dedupliserer (case-insensitive) og begrenser til 5", async () => {
    window.localStorage.setItem(
      "royaltan:recent-searches",
      JSON.stringify(["a", "b", "c", "d", "e"]),
    );
    renderModal();
    const input = screen.getByTestId("input-search-modal");
    fireEvent.change(input, { target: { value: "B" } });
    fireEvent.submit(input.closest("form")!);

    const stored = JSON.parse(window.localStorage.getItem("royaltan:recent-searches") || "[]");
    expect(stored).toEqual(["B", "a", "c", "d", "e"]);
  });

  it("klikk på nylig søk fyrer search_performed med source=recent_suggest og navigerer", async () => {
    window.localStorage.setItem(
      "royaltan:recent-searches",
      JSON.stringify(["mousse"]),
    );
    const { history, onClose } = renderModal();
    await flush();
    fireEvent.click(screen.getByTestId("button-recent-suggestion-0"));

    expect(trackEventMock).toHaveBeenCalledTimes(1);
    expect(trackEventMock.mock.calls[0][0]).toMatchObject({
      eventName: "search_performed",
      payload: { query: "mousse", source: "recent_suggest" },
    });
    expect(onClose).toHaveBeenCalled();
    expect(history[history.length - 1]).toBe("/sok?q=mousse");
  });

  it("'Tøm'-knappen rydder historikken", async () => {
    window.localStorage.setItem(
      "royaltan:recent-searches",
      JSON.stringify(["mousse", "krem"]),
    );
    renderModal();
    await flush();

    fireEvent.click(screen.getByTestId("button-recent-clear"));

    expect(screen.queryByTestId("region-search-recent")).toBeNull();
    const stored = JSON.parse(window.localStorage.getItem("royaltan:recent-searches") || "[]");
    expect(stored).toEqual([]);
  });

  it("nylige søk er skjult når prefiks er ≥ 2 tegn", async () => {
    window.localStorage.setItem(
      "royaltan:recent-searches",
      JSON.stringify(["mousse"]),
    );
    renderModal();
    await flush();
    const input = screen.getByTestId("input-search-modal");
    fireEvent.change(input, { target: { value: "ro" } });
    await act(async () => {
      vi.advanceTimersByTime(220);
    });
    await flush();
    expect(screen.queryByTestId("region-search-recent")).toBeNull();
  });
});
