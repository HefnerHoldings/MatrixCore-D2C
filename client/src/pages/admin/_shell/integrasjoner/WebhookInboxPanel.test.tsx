// Task #1059 — Komponent-tester for `WebhookInboxPanel` (global
// webhook-innboks på tvers av connectors). Backend-laget for
// `/inbox` og `/inbox/{id}/replay` er allerede dekket av
// integration-tester, men selve UI-flyten — at innboksen rendres med
// riktig connector-label og status-pill, at "Vis"-knappen utvider
// raden med rå payload, og at "Prøv igjen" POST-er replay-endepunktet
// og viser status-resultatet — har til nå bare vært verifisert
// manuelt.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  act,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { WebhookInboxPanel } from "./WebhookInboxPanel";
import type { InboxItem, InstalledConnector } from "./types";

import { useTranslation } from "react-i18next";
// ----------------------------------------------------------------------
// Test-fixtures
// ----------------------------------------------------------------------
const CONNECTOR_ID = "conn-1";

const installed: InstalledConnector[] = [
  {
    id: CONNECTOR_ID,
    frontId: "front-1",
    kind: "data",
    provider: "test-stub",
    displayName: "Test Connector",
    status: "active",
    config: {},
    lastTestAt: null,
    lastTestOk: null,
    lastTestMessage: null,
  },
];
const installedById = new Map(installed.map((c) => [c.id, c]));

const FAILED_ITEM: InboxItem = {
  id: "inbox-failed",
  connectorId: CONNECTOR_ID,
  kind: "data",
  provider: "test-stub",
  status: "failed",
  retries: 2,
  eventType: "order.created",
  externalEventId: "ext-1",
  lastError: "boom: target dispatcher rejected payload",
  rawHeaders: { "x-test": "yes" },
  rawPayload: { id: 4711, total: "1499.00" },
  createdAt: "2026-05-01T10:00:00.000Z",
};

const PROCESSED_ITEM: InboxItem = {
  ...FAILED_ITEM,
  id: "inbox-processed",
  status: "processed",
  retries: 0,
  lastError: null,
  externalEventId: "ext-2",
};

// ----------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------

interface FetchCall {
  url: string;
  method: string;
}

function makeFetchStub(opts?: {
  replayStatus?: "processed" | "failed" | "dead";
}) {
  const calls: FetchCall[] = [];
  let replayCount = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url, method });

    // POST /inbox/{id}/replay — etter replay returnerer vi status,
    // og bumper en intern teller slik at neste GET /inbox kan
    // reflektere f.eks. en endret status hvis testen ber om det.
    if (url.includes("/inbox/") && url.endsWith("/replay") && method === "POST") {
      replayCount += 1;
      const status = opts?.replayStatus ?? "processed";
      return {
        ok: true,
        status: 200,
        json: async () => ({ status }),
      } as unknown as Response;
    }

    // GET /inbox — returner begge fixturene; replay-counter brukes
    // ikke for å mutere lista, men er tilgjengelig om vi senere vil
    // teste at "processed" raden ikke lenger viser "Prøv igjen".
    if (url.startsWith("/api/admin/connectors/inbox")) {
      void replayCount;
      return {
        ok: true,
        status: 200,
        json: async () => ({ inbox: [FAILED_ITEM, PROCESSED_ITEM] }),
      } as unknown as Response;
    }

    return {
      ok: true,
      status: 200,
      json: async () => ({}),
    } as unknown as Response;
  });
  return { fetchMock, calls };
}

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <WebhookInboxPanel
        installed={installed}
        installedById={installedById}
      />
    </QueryClientProvider>,
  );
}

// ----------------------------------------------------------------------

describe("<WebhookInboxPanel /> — listing, expand, retry", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it(t("webhookInboxPanel.test:rendrerRaderForHverInnboks"), async () => {
    const { fetchMock } = makeFetchStub();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderPanel();

    // Begge radene skal komme inn så snart inbox-fetchen resolver.
    await waitFor(() => {
      expect(
        screen.getByTestId(`row-inbox-${FAILED_ITEM.id}`),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId(`row-inbox-${PROCESSED_ITEM.id}`),
      ).toBeInTheDocument();
    });

    // Failed-raden viser last-error-tekst — det er kjernesignalet til
    // drift om hva som krasjet.
    expect(
      screen.getByTestId(`text-inbox-error-${FAILED_ITEM.id}`),
    ).toHaveTextContent("boom: target dispatcher rejected payload");

    // "Prøv igjen" skal kun vises på rader som ikke er processed.
    expect(
      screen.getByTestId(`button-inbox-retry-${FAILED_ITEM.id}`),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId(`button-inbox-retry-${PROCESSED_ITEM.id}`),
    ).not.toBeInTheDocument();
  });

  it(t("webhookInboxPanel.test:togglerRaaPayloadVisningNaar"), async () => {
    const { fetchMock } = makeFetchStub();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderPanel();

    await waitFor(() => {
      expect(
        screen.getByTestId(`row-inbox-${FAILED_ITEM.id}`),
      ).toBeInTheDocument();
    });

    // Default: payload-pre er ikke i DOM-en (kollapset).
    expect(
      screen.queryByTestId(`pre-inbox-payload-${FAILED_ITEM.id}`),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId(`button-inbox-toggle-${FAILED_ITEM.id}`));

    // Etter klikk skal payload-pre være synlig med JSON-en pent
    // formatert.
    const pre = screen.getByTestId(`pre-inbox-payload-${FAILED_ITEM.id}`);
    expect(pre).toBeInTheDocument();
    expect(pre.textContent).toContain("4711");
    expect(pre.textContent).toContain("1499.00");
  });

  it(t("webhookInboxPanel.test:pOSTErInboxIdReplay"), async () => {
    const { fetchMock, calls } = makeFetchStub({ replayStatus: "processed" });
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderPanel();

    await waitFor(() => {
      expect(
        screen.getByTestId(`button-inbox-retry-${FAILED_ITEM.id}`),
      ).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(
        screen.getByTestId(`button-inbox-retry-${FAILED_ITEM.id}`),
      );
    });

    // Replay-endpointet må kalles med POST.
    await waitFor(() => {
      const replay = calls.find(
        (c) =>
          c.method === "POST" &&
          c.url ===
            `/api/admin/connectors/inbox/${FAILED_ITEM.id}/replay`,
      );
      expect(replay).toBeDefined();
    });

    // Resultatet (status) skal vises inline under raden — drift
    // trenger umiddelbar tilbakemelding på om replay lyktes.
    await waitFor(() => {
      const result = screen.getByTestId(
        `text-inbox-replay-result-${FAILED_ITEM.id}`,
      );
      expect(result).toHaveTextContent("Resultat: processed");
    });
  });

  it(t("webhookInboxPanel.test:merkerReplayResultatetSomFeilet"), async () => {
    const { fetchMock } = makeFetchStub({ replayStatus: "failed" });
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderPanel();

    await waitFor(() => {
      expect(
        screen.getByTestId(`button-inbox-retry-${FAILED_ITEM.id}`),
      ).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(
        screen.getByTestId(`button-inbox-retry-${FAILED_ITEM.id}`),
      );
    });

    await waitFor(() => {
      const result = screen.getByTestId(
        `text-inbox-replay-result-${FAILED_ITEM.id}`,
      );
      expect(result).toHaveTextContent("Resultat: failed");
    });
  });
});
