// Task #1059 — Komponent-tester for `MappingHealthAlertsPanel` (global
// drift-oversikt over mapping-helse-alarmer). Backend-laget for
// `/health-alerts`, `/health-summary` og `/ack` er allerede dekket av
// integration-tester, men selve UI-flyten — at alarm-listen rendres
// fra summary-prop'en, at "Kvitter ut" åpner ack-dialogen, at submit i
// dialogen PATCH-er ack-endpointet med riktig body, og at alarmen
// merkes som kvittert etter en re-fetch — har til nå bare vært
// verifisert manuelt.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  act,
} from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";

import { MappingHealthAlertsPanel } from "./MappingHealthAlertsPanel";
import { useTranslation } from "react-i18next";
import {
  api,
  type ConnectorHealthAlert,
  type ConnectorHealthSummary,
  type InstalledConnector,
} from "./types";

// ----------------------------------------------------------------------
// Test-fixtures
// ----------------------------------------------------------------------
const CONNECTOR_ID = "conn-1";
const ALERT_ID = "alert-1";
const MAPPING_ID = "map-1";

const installedById = new Map<string, InstalledConnector>([
  [
    CONNECTOR_ID,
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
  ],
]);

const ACTIVE_ALERT: ConnectorHealthAlert = {
  alertId: ALERT_ID,
  mappingId: MAPPING_ID,
  sourceEventType: "*",
  sourcePath: "$.data.foo",
  targetEvent: "x.foo",
  transform: "identity",
  isActive: true,
  hitRate: 0.2,
  threshold: 0.5,
  evaluated: 50,
  hits: 10,
  triggeredAt: "2026-05-01T10:00:00.000Z",
  ackedAt: null,
  ackedBy: null,
  ackComment: null,
  snoozeUntil: null,
};

const SUMMARY: ConnectorHealthSummary = {
  connectorId: CONNECTOR_ID,
  alertCount: 1,
  alerts: [ACTIVE_ALERT],
};

// ----------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------

interface FetchCall {
  url: string;
  method: string;
  body: string | null;
}

/**
 * Bygger en fetch-stub. `summaryAfterAck` lar oss returnere en mutert
 * summary etter at ack-endpointet er kalt — speiler hvordan backend
 * vil svare på neste health-summary-spørring.
 */
function makeFetchStub(opts?: {
  ackResponse?: { ok: boolean; status: number };
}) {
  const calls: FetchCall[] = [];
  let ackHasBeenCalled = false;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({
      url,
      method,
      body: typeof init?.body === "string" ? init.body : null,
    });

    if (url.includes("/health-alerts/") && url.endsWith("/ack") && method === "PATCH") {
      ackHasBeenCalled = true;
      const ack = opts?.ackResponse ?? { ok: true, status: 200 };
      return {
        ok: ack.ok,
        status: ack.status,
        json: async () => ({ ok: ack.ok }),
      } as unknown as Response;
    }

    if (url.includes("/health-alerts/recurring")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [], days: 7, limit: 10, since: "2026-04-24T00:00:00.000Z", connectorId: null, includeAcked: false }),
      } as unknown as Response;
    }

    if (url.includes("/health-alerts/history")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [], days: 7, limit: 50, since: "2026-04-24T00:00:00.000Z", connectorId: null }),
      } as unknown as Response;
    }

    if (url.includes("/health-alerts")) {
      // Lista av rå alarmer brukes for `config`-merket; dataene er
      // ikke selve kjerneflyten her.
      return {
        ok: true,
        status: 200,
        json: async () => ({
          config: { threshold: 0.5, recoveryBuffer: 0.1, minEvaluated: 20 },
          alerts: [],
        }),
      } as unknown as Response;
    }

    if (url.includes("/weekly-report/settings")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          settings: { enabled: false, recipients: [], emptyBehavior: "skip" },
        }),
      } as unknown as Response;
    }

    if (url.includes("/health-summary")) {
      // Speil ack: etter at ack-PATCH er gått igjennom returneres
      // alarmen som kvittert. Brukes ikke som default i suiten — vi
      // sender summary inn via `healthSummaryQ`-prop'en — men
      // sikkerhetsnett hvis komponenten queryer den selv.
      const summary: ConnectorHealthSummary = ackHasBeenCalled
        ? {
            ...SUMMARY,
            alerts: [
              {
                ...ACTIVE_ALERT,
                ackedAt: "2026-05-02T08:00:00.000Z",
                ackedBy: "drift",
                ackComment: t("mappingHealthAlertsPanel.test:settPaa"),
              },
            ],
          }
        : SUMMARY;
      return {
        ok: true,
        status: 200,
        json: async () => ({ summaries: [summary] }),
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

/**
 * Liten wrapper som speiler hvordan Integrasjoner.tsx selv bygger
 * `healthSummaryQ` via useQuery og sender den inn i panelet. Vi gjør
 * det via en wrapper slik at vi kan beholde den samme prop-formen.
 */
function PanelWithSummaryQuery({
  onOpenMapping,
}: {
  onOpenMapping: (connectorId: string, mappingId: string) => void;
}) {
  const healthSummaryQ = useQuery<{ summaries: ConnectorHealthSummary[] }>({
    queryKey: ["/api/admin/connectors/mappings/health-summary"],
    queryFn: () => api("/api/admin/connectors/mappings/health-summary"),
    refetchInterval: false,
  });
  return (
    <MappingHealthAlertsPanel
      installedById={installedById}
      healthSummaryQ={healthSummaryQ}
      onOpenMapping={onOpenMapping}
    />
  );
}

function renderPanel(): { onOpenMapping: ReturnType<typeof vi.fn> } {
  const onOpenMapping = vi.fn();
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <PanelWithSummaryQuery onOpenMapping={onOpenMapping} />
    </QueryClientProvider>,
  );
  return { onOpenMapping };
}

// ----------------------------------------------------------------------

describe("<MappingHealthAlertsPanel /> — alarm-rendering, ack-dialog, PATCH", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("rendrer aktiv alarm-rad med connector-label og treffrate", async () => {
    const { fetchMock } = makeFetchStub();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderPanel();

    // Selve alarm-raden skal komme inn så snart summary-fetchen
    // resolver — uten det er det ingenting å kvittere ut.
    await waitFor(() => {
      expect(
        screen.getByTestId(`row-helse-alert-${MAPPING_ID}`),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByTestId(`text-helse-alert-connector-${MAPPING_ID}`),
    ).toHaveTextContent("Test Connector");
    expect(
      screen.getByTestId(`text-helse-alert-hitrate-${MAPPING_ID}`),
    ).toHaveTextContent("20%");
    // Aktiv alarm skal vise "Kvitter ut"-knappen, ikke "Fjern kvittering".
    expect(
      screen.getByTestId(`button-ack-${MAPPING_ID}`),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId(`button-unack-${MAPPING_ID}`),
    ).not.toBeInTheDocument();
  });

  it(t("mappingHealthAlertsPanel.test:aapnerAckDialogMedConnector"), async () => {
    const { fetchMock } = makeFetchStub();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderPanel();

    await waitFor(() => {
      expect(
        screen.getByTestId(`button-ack-${MAPPING_ID}`),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId(`button-ack-${MAPPING_ID}`));

    // Dialogen skal være åpen med alle UI-elementene admin trenger.
    expect(screen.getByTestId("dialog-ack-alert")).toBeInTheDocument();
    expect(screen.getByTestId("input-ack-comment")).toBeInTheDocument();
    expect(screen.getByTestId("button-ack-submit")).toBeInTheDocument();
  });

  it("PATCH-er /ack med kommentar og valgt snooze-varighet ved submit", async () => {
    const { fetchMock, calls } = makeFetchStub();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderPanel();

    await waitFor(() => {
      expect(
        screen.getByTestId(`button-ack-${MAPPING_ID}`),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId(`button-ack-${MAPPING_ID}`));

    // Skriv kommentar og velg "4 timer"-snooze (overstyrer
    // default 24-t).
    fireEvent.change(screen.getByTestId("input-ack-comment"), {
      target: { value: t("mappingHealthAlertsPanel.test:varsletLeverandoer") },
    });
    fireEvent.click(screen.getByTestId("button-snooze-4"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("button-ack-submit"));
    });

    // Verifiser at riktig PATCH-kall ble gjort med riktig body.
    await waitFor(() => {
      const ackCall = calls.find(
        (c) =>
          c.method === "PATCH" &&
          c.url ===
            `/api/admin/connectors/mappings/health-alerts/${ALERT_ID}/ack`,
      );
      expect(ackCall).toBeDefined();
      const body = JSON.parse(ackCall!.body!);
      expect(body).toMatchObject({
        comment: t("mappingHealthAlertsPanel.test:varsletLeverandoer"),
        snoozeHours: 4,
      });
    });

    // Etter suksess skal dialogen lukkes (mutationens onSuccess).
    await waitFor(() => {
      expect(
        screen.queryByTestId("dialog-ack-alert"),
      ).not.toBeInTheDocument();
    });
  });
});
