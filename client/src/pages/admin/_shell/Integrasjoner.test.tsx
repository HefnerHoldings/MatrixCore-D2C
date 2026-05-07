import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("./_shell", () => ({
  ACCENTS: { cyan: { soft: "#aaa", strong: "#fff" } },
  Card: ({ title, children }: { title?: string; children: ReactNode }) => (
    <section>
      {title ? <h3>{title}</h3> : null}
      {children}
    </section>
  ),
  StatusPill: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  NerveShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  koblingerNav: () => [],
}));

vi.mock("./useKoblingerNav", () => ({
  useKoblingerNav: () => [],
}));

vi.mock("./_states", () => ({
  ErrorBanner: ({ detail }: { detail: string }) => <div role="alert">{detail}</div>,
  LoadingPanel: ({ label }: { label: string }) => <div>{label}</div>,
}));

import { Integrasjoner } from "./Integrasjoner";

import { useTranslation } from "react-i18next";
const ALARM_CONNECTOR_ID = "conn-alarm";
const OTHER_CONNECTOR_ID = "conn-other";
const MAPPING_ID = "map-1";

const AVAILABLE = {
  connectors: [
    {
      kind: "email_marketing",
      provider: "resend",
      displayName: "Resend",
      description: "Resend transaktionell e-post",
      category: "Email",
      supportsWebhooks: true,
      supportsTest: true,
      requiredConfigFields: [],
    },
    {
      kind: "sms",
      provider: "twilio",
      displayName: "Twilio",
      description: "Twilio SMS",
      category: "SMS",
      supportsWebhooks: true,
      supportsTest: true,
      requiredConfigFields: [],
    },
  ],
};

const INSTALLED = {
  installed: [
    {
      id: OTHER_CONNECTOR_ID,
      frontId: null,
      kind: "sms",
      provider: "twilio",
      displayName: "Twilio prod",
      status: "active",
      config: {},
      lastTestAt: null,
      lastTestOk: null,
      lastTestMessage: null,
    },
    {
      id: ALARM_CONNECTOR_ID,
      frontId: null,
      kind: "email_marketing",
      provider: "resend",
      displayName: "Resend prod",
      status: "active",
      config: {},
      lastTestAt: null,
      lastTestOk: null,
      lastTestMessage: null,
    },
  ],
};

const HEALTH_SUMMARY = {
  summaries: [
    {
      connectorId: ALARM_CONNECTOR_ID,
      alertCount: 1,
      alerts: [
        {
          alertId: "alert-1",
          mappingId: MAPPING_ID,
          sourceEventType: "*",
          sourcePath: "$.data.email_id",
          targetEvent: "order.created.id",
          transform: "identity",
          isActive: true,
          hitRate: 0.2,
          threshold: 0.8,
          evaluated: 50,
          hits: 10,
          triggeredAt: "2026-05-04T10:00:00.000Z",
          ackedAt: null,
          ackedBy: null,
          ackComment: null,
          snoozeUntil: null,
        },
      ],
    },
  ],
};

const HEALTH_ALERTS = {
  config: { threshold: 0.8, recoveryBuffer: 0.05, minEvaluated: 5 },
  alerts: [],
};

const HEALTH_RECURRING = {
  items: [],
  days: 7,
  limit: 10,
  since: "2026-04-27T00:00:00.000Z",
  connectorId: null,
  includeAcked: false,
};

const HEALTH_HISTORY = { items: [], limit: 25 };

const MAPPINGS = {
  mappings: [
    {
      id: MAPPING_ID,
      connectorId: ALARM_CONNECTOR_ID,
      sourceEventType: "*",
      sourcePath: "$.data.email_id",
      targetEvent: "order.created.id",
      transform: "identity",
      isActive: true,
    },
  ],
};

function ok(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function setupFetch() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const fullUrl = typeof input === "string" ? input : input.toString();
    const path = fullUrl.split("?")[0];
    switch (path) {
      case "/api/admin/connectors/available":
        return ok(AVAILABLE);
      case "/api/admin/connectors/installed":
        return ok(INSTALLED);
      case "/api/admin/connectors/mappings/health-summary":
        return ok(HEALTH_SUMMARY);
      case "/api/admin/connectors/mappings/health-alerts":
        return ok(HEALTH_ALERTS);
      case "/api/admin/connectors/mappings/health-alerts/recurring":
        return ok(HEALTH_RECURRING);
      case "/api/admin/connectors/mappings/health-alerts/history":
        return ok(HEALTH_HISTORY);
      case `/api/admin/connectors/${ALARM_CONNECTOR_ID}/mappings`:
        return ok(MAPPINGS);
      case `/api/admin/connectors/${ALARM_CONNECTOR_ID}/mappings/health`:
        return ok({ totalInbox: 50, health: [] });
      case `/api/admin/connectors/${ALARM_CONNECTOR_ID}/inbox`:
        return ok({ inbox: [] });
      case `/api/admin/connectors/${ALARM_CONNECTOR_ID}/secrets`:
        return ok({ secrets: [] });
      case `/api/admin/connectors/${OTHER_CONNECTOR_ID}/mappings`:
        return ok({ mappings: [] });
      case `/api/admin/connectors/${OTHER_CONNECTOR_ID}/mappings/health`:
        return ok({ totalInbox: 0, health: [] });
      case `/api/admin/connectors/${OTHER_CONNECTOR_ID}/inbox`:
        return ok({ inbox: [] });
      case `/api/admin/connectors/${OTHER_CONNECTOR_ID}/secrets`:
        return ok({ secrets: [] });
      default:
        throw new Error(`Unexpected fetch URL in test: ${fullUrl}`);
    }
  });
}

function renderShell() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <Integrasjoner />
    </QueryClientProvider>,
  );
}

describe("<Integrasjoner /> — openMappingForEdit", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", setupFetch());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it(t("integrasjoner.test:klikkPaaAlarmRadBytter"), async () => {
    renderShell();

    const helseTab = await screen.findByTestId("tab-mapping-helse");
    fireEvent.click(helseTab);

    const alertRow = await screen.findByTestId(`row-helse-alert-${MAPPING_ID}`);
    expect(alertRow).toBeInTheDocument();
    const openButton = await screen.findByTestId(`button-open-mapping-${MAPPING_ID}`);
    fireEvent.click(openButton);

    const connectorsTab = await screen.findByTestId("tab-connectors");
    await waitFor(() => {
      expect(connectorsTab).toHaveStyle({ fontWeight: "600" });
    });
    expect(helseTab).toHaveStyle({ fontWeight: "400" });

    const detail = await screen.findByTestId(`detail-connector-${ALARM_CONNECTOR_ID}`);
    expect(detail).toBeInTheDocument();
    expect(
      screen.queryByTestId(`detail-connector-${OTHER_CONNECTOR_ID}`),
    ).not.toBeInTheDocument();

    const mappingRow = await screen.findByTestId(`row-mapping-${MAPPING_ID}`);
    expect(mappingRow).toBeInTheDocument();

    await waitFor(
      () => {
        const bg = (mappingRow as HTMLElement).style.background;
        expect(bg === "#3a2e14" || bg === "rgb(58, 46, 20)").toBe(true);
      },
      { timeout: 4000 },
    );

    await waitFor(
      () => {
        const bg = (mappingRow as HTMLElement).style.background;
        expect(bg === "#3a2e14" || bg === "rgb(58, 46, 20)").toBe(false);
      },
      { timeout: 3000 },
    );
  });
});
