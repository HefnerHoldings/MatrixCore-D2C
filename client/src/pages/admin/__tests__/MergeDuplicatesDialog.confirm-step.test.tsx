// Task #2421 — Sammenslåing av duplikat-kunder skal aldri kunne trigges
// utilsiktet. MergeDuplicatesDialog ble bygget om til to faser
// (utvalg → bekreftelse) i Task #2386. Denne testen låser at:
//   1) Klikk på primær-knappen i utvalgs-fasen ("Gå videre") IKKE fyrer
//      av selve merge-mutationen — POST /api/admin/customers/merge skal
//      ikke ha vært kalt på dette tidspunktet.
//   2) "Tilbake" i bekreftelses-fasen returnerer til utvalg uten å miste
//      hvilke duplikater som var huket av.
//   3) Det er først når brukeren eksplisitt klikker bekreft-knappen at
//      DELETE/merge-kallet faktisk går.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { MergeDuplicatesDialog } from "../CustomerHub";

const PRIMARY_ID = "cust-primary";
const DUP_A = { id: "dup-a", phone: "+4790000001", email: "a@example.com", firstName: "Anne", lastName: "A", totalOrders: 2, totalRevenue: 12345, cancelledOrders: 0, clv: 0, fraudScore: 0, fraudFlags: null, isBlocked: false, firstUtmSource: null };
const DUP_B = { id: "dup-b", phone: "+4790000002", email: "b@example.com", firstName: "Bjørn", lastName: "B", totalOrders: 1, totalRevenue: 999, cancelledOrders: 0, clv: 0, fraudScore: 0, fraudFlags: null, isBlocked: false, firstUtmSource: null };

type FetchCall = { url: string; method: string; body: string | null };
const calls: FetchCall[] = [];

function mockFetchOk(payload: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
  } as Response;
}

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? init.body : null;
    calls.push({ url, method, body });
    if (url.endsWith(`/api/admin/customers/${PRIMARY_ID}/duplicates`) && method === "GET") {
      return mockFetchOk([DUP_A, DUP_B]);
    }
    if (url.endsWith(`/api/admin/customers/merge`) && method === "POST") {
      return mockFetchOk({ ok: true });
    }
    throw new Error(`Uventet fetch i test: ${method} ${url}`);
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderDialog(onMerged = vi.fn(), onOpenChange = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: qc }, children);
  const utils = render(
    createElement(MergeDuplicatesDialog, {
      customerId: PRIMARY_ID,
      open: true,
      onOpenChange,
      onMerged,
    }),
    { wrapper },
  );
  return { ...utils, onMerged, onOpenChange };
}

const mergeCalls = () =>
  calls.filter(c => c.url.endsWith("/api/admin/customers/merge") && c.method === "POST");

describe("MergeDuplicatesDialog — bekreftelses-flyt", () => {
  it("'Gå videre' fyrer ikke merge-kallet — kun bekreft-knappen gjør det", async () => {
    const { onMerged } = renderDialog();

    // Vent til duplikat-listen er hentet og rendret.
    const checkbox = await screen.findByTestId(`checkbox-duplicate-${DUP_A.id}`);
    expect(mergeCalls()).toHaveLength(0);

    // Velg ett duplikat og klikk "Gå videre".
    fireEvent.click(checkbox);
    fireEvent.click(screen.getByTestId("button-merge-next"));

    // Vi skal nå være i bekreftelses-fasen, men INGEN merge-POST skal ha gått.
    expect(screen.getByTestId("panel-merge-confirm")).toBeInTheDocument();
    expect(screen.getByTestId(`row-confirm-${DUP_A.id}`)).toBeInTheDocument();
    expect(mergeCalls()).toHaveLength(0);
    expect(onMerged).not.toHaveBeenCalled();

    // Eksplisitt bekreftelse trigger merge-mutationen.
    fireEvent.click(screen.getByTestId("button-merge-confirm"));
    await waitFor(() => expect(mergeCalls()).toHaveLength(1));
    const sent = mergeCalls()[0];
    expect(sent.body).toBeTruthy();
    const parsed = JSON.parse(sent.body as string);
    expect(parsed).toEqual({ primaryId: PRIMARY_ID, duplicateIds: [DUP_A.id] });
    await waitFor(() => expect(onMerged).toHaveBeenCalledTimes(1));
  });

  it("'Tilbake' fra bekreftelses-fasen bevarer utvalget og fyrer ikke merge", async () => {
    renderDialog();

    const checkboxA = await screen.findByTestId(`checkbox-duplicate-${DUP_A.id}`);
    const checkboxB = screen.getByTestId(`checkbox-duplicate-${DUP_B.id}`) as HTMLInputElement;
    fireEvent.click(checkboxA);
    fireEvent.click(checkboxB);
    expect((checkboxA as HTMLInputElement).checked).toBe(true);
    expect(checkboxB.checked).toBe(true);

    fireEvent.click(screen.getByTestId("button-merge-next"));
    expect(screen.getByTestId("panel-merge-confirm")).toBeInTheDocument();
    expect(screen.getByTestId(`row-confirm-${DUP_A.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`row-confirm-${DUP_B.id}`)).toBeInTheDocument();
    expect(mergeCalls()).toHaveLength(0);

    // Tilbake til utvalgs-fasen — begge avhukinger skal fortsatt være satt.
    fireEvent.click(screen.getByTestId("button-merge-back"));
    const checkboxAAfter = await screen.findByTestId(`checkbox-duplicate-${DUP_A.id}`) as HTMLInputElement;
    const checkboxBAfter = screen.getByTestId(`checkbox-duplicate-${DUP_B.id}`) as HTMLInputElement;
    expect(checkboxAAfter.checked).toBe(true);
    expect(checkboxBAfter.checked).toBe(true);

    // Knappen skal fortsatt vise riktig antall valgte (2).
    expect(screen.getByTestId("button-merge-next").textContent).toContain("2");

    // Fortsatt ingen merge-POST.
    expect(mergeCalls()).toHaveLength(0);
  });
});
