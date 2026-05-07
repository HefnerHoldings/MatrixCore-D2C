// Task #1015 — Komponent-tester for `RecurringAlertsSection` (topp
// gjentakende mapping-alarmer i Integrasjoner-fanen).
//
// Bakgrunnen: backend-laget for "Inkluder kvitterte" er allerede dekket
// av integration-testene under
// `server/routes/admin-connectors-mapping-health-recurring.test.ts`,
// men selve UI-oppførselen — at toggle-en faktisk sender `includeAcked`
// til API-et, at status-merket ("Kvittert" / "Friskmeldt") rendres
// riktig pr. rad, at tomtilstand-teksten endres med toggle, og at
// CSV-eksporten speiler valget — har til nå bare vært testet manuelt.
// Denne suiten dekker disse interaksjonene slik at det blir vanskelig
// å bryte topplisten uten at testene fanger det.
//
// Task #1019 — etter splittingen importerer vi `RecurringAlertsSection`
// direkte fra sin egen modul. Komponenten bruker en lokal `Card` fra
// `./integrasjoner/ui` (ikke `_shell`-versjonen) nettopp for å unngå at
// isolerte komponent-tester må mocke hele admin-NerveShell-en.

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

import {
  RecurringAlertsSection,
  buildRecurringCsv,
} from "./integrasjoner/RecurringAlertsSection";
import type {
  InstalledConnector,
  RecurringAlertItem,
} from "./integrasjoner/types";

// ----------------------------------------------------------------------
// Test-fixtures
// ----------------------------------------------------------------------
const CONNECTOR_ID = "conn-1";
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

const friskmeldtItem: RecurringAlertItem = {
  mappingId: "map-friskmeldt",
  connectorId: CONNECTOR_ID,
  sourceEventType: "*",
  sourcePath: "$.data.foo",
  targetEvent: "x.foo",
  isActive: true,
  alertCount: 3,
  resolvedCount: 3,
  ackedCount: 0,
  avgDurationMs: 120_000,
  lastResolvedAt: "2026-05-01T10:00:00.000Z",
  ackedAt: null,
  lastEventAt: "2026-05-01T10:00:00.000Z",
  status: "friskmeldt",
};

const kvittertItem: RecurringAlertItem = {
  mappingId: "map-kvittert",
  connectorId: CONNECTOR_ID,
  sourceEventType: "order.created",
  sourcePath: "$.data.bar",
  targetEvent: "x.bar",
  isActive: true,
  alertCount: 5,
  resolvedCount: 1,
  ackedCount: 4,
  avgDurationMs: 60_000,
  lastResolvedAt: null,
  ackedAt: "2026-05-02T10:00:00.000Z",
  lastEventAt: "2026-05-02T10:00:00.000Z",
  status: "kvittert",
};

// ----------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------

/**
 * Bygger en `fetch`-stub som returnerer en gitt liste avhengig av
 * `includeAcked`-paramen i URL-en. Returnerer også et register over
 * alle URL-ene som ble kalt, så testen kan asserte på hva toggle-en
 * faktisk sendte til serveren.
 */
function makeFetchStub(opts: {
  withAcked?: RecurringAlertItem[];
  withoutAcked?: RecurringAlertItem[];
}): {
  fetchMock: ReturnType<typeof vi.fn>;
  calls: string[];
} {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const includeAcked = url.includes("includeAcked=1");
    const items = includeAcked
      ? opts.withAcked ?? []
      : opts.withoutAcked ?? [];
    return {
      ok: true,
      status: 200,
      json: async () => ({
        items,
        days: 7,
        limit: 10,
        since: "2026-05-01T00:00:00.000Z",
        connectorId: null,
        includeAcked,
      }),
    } as unknown as Response;
  });
  return { fetchMock, calls };
}

function renderSection(): { onOpenMapping: ReturnType<typeof vi.fn> } {
  const onOpenMapping = vi.fn();
  // Egen QueryClient pr. test for full isolasjon (ingen cache-lekkasje
  // av items mellom toggle av/på-tester). retry=false så feilende
  // queries failer umiddelbart i stedet for å spise testtid.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <RecurringAlertsSection
        installedById={installedById}
        onOpenMapping={onOpenMapping}
      />
    </QueryClientProvider>,
  );
  return { onOpenMapping };
}

// ----------------------------------------------------------------------

describe("buildRecurringCsv (Task #1013) — varianter pr. toggle-state", () => {
  it("default (includeAcked=false): bakoverkompatibel header uten status-kolonne", () => {
    const csv = buildRecurringCsv([friskmeldtItem], installedById, {
      includeAcked: false,
    });
    const [headerLine, dataLine] = csv.split("\r\n");
    // Bakoverkompatibel header — drift har CSV-importer som forventer
    // disse kolonnene, så de må ikke endres ved en feiltagelse.
    expect(headerLine).toBe(
      "connector;source_path;target_event;antall_alarmer;snittvarighet_sekunder;sist_friskmeldt",
    );
    expect(headerLine).not.toContain("status");
    expect(headerLine).not.toContain("antall_kvitterte");
    // Data-linja skal speile friskmeldt-raden vår.
    expect(dataLine.startsWith("Test Connector;")).toBe(true);
    expect(dataLine).toContain(";3;"); // antall_alarmer
  });

  it("includeAcked=true: utvidet header med status og delkolonner", () => {
    const csv = buildRecurringCsv(
      [friskmeldtItem, kvittertItem],
      installedById,
      { includeAcked: true },
    );
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(
      "connector;source_path;target_event;status;antall_alarmer;antall_friskmeldte;antall_kvitterte;snittvarighet_sekunder;sist_hendelse",
    );
    // Friskmeldt-raden skal merkes "friskmeldt" og kvittert-raden
    // "kvittert" — dette er kjernen i "speiler valget"-kravet.
    expect(lines[1]).toContain(";friskmeldt;");
    expect(lines[2]).toContain(";kvittert;");
  });
});

describe("<RecurringAlertsSection /> (Task #1013) — toggle, status-badge, tomtilstand, CSV", () => {
  let originalFetch: typeof globalThis.fetch;
  let createObjectURLMock: ReturnType<typeof vi.fn>;
  let revokeObjectURLMock: ReturnType<typeof vi.fn>;
  let downloadedBlobs: Blob[];

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    downloadedBlobs = [];
    createObjectURLMock = vi.fn((blob: Blob) => {
      downloadedBlobs.push(blob);
      return `blob:mock-${downloadedBlobs.length}`;
    });
    revokeObjectURLMock = vi.fn();
    // jsdom har ikke URL.createObjectURL — stubs lar oss verifisere at
    // CSV-eksporten faktisk pakker innholdet i en Blob med riktig form.
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: createObjectURLMock,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: revokeObjectURLMock,
    });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    try {
      window.localStorage.removeItem("admin:integrasjoner:recurring-filter:v1");
    } catch {
      /* ignore */
    }
  });

  it("Task #1012: husker valgt connector-filter og vindu mellom besøk via localStorage", async () => {
    const { fetchMock, calls } = makeFetchStub({
      withoutAcked: [friskmeldtItem],
      withAcked: [friskmeldtItem, kvittertItem],
    });
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    // Første besøk: default "Alle" + 7 dager.
    const first = renderSection();
    void first;
    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(1));
    expect(calls[0]).toContain("days=7");
    expect(calls[0]).not.toContain("connectorId=");

    // Velg en connector og bytt vindu til 30 dager.
    const select = screen.getByTestId(
      "select-recurring-connector-filter",
    ) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(select, { target: { value: CONNECTOR_ID } });
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("button-recurring-window-30"));
    });
    await waitFor(() => {
      const last = calls[calls.length - 1];
      expect(last).toContain(`connectorId=${CONNECTOR_ID}`);
      expect(last).toContain("days=30");
    });

    // Verifiser at valget er skrevet til localStorage.
    const stored = window.localStorage.getItem(
      "admin:integrasjoner:recurring-filter:v1",
    );
    expect(stored).not.toBeNull();
    expect(JSON.parse(stored!)).toEqual({
      connectorId: CONNECTOR_ID,
      days: 30,
    });

    // Simuler full sideoppdatering ved å unmounte og montere på nytt.
    cleanup();
    calls.length = 0;
    renderSection();

    // Default-fetchen etter "remount" må bruke det lagrede filteret.
    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(1));
    expect(calls[0]).toContain(`connectorId=${CONNECTOR_ID}`);
    expect(calls[0]).toContain("days=30");
    const selectAfter = screen.getByTestId(
      "select-recurring-connector-filter",
    ) as HTMLSelectElement;
    expect(selectAfter.value).toBe(CONNECTOR_ID);
  });

  it("Task #1012: faller tilbake til 'Alle' + 7 dager når localStorage er tom eller korrupt", async () => {
    window.localStorage.setItem(
      "admin:integrasjoner:recurring-filter:v1",
      "{ this is not json",
    );
    const { fetchMock, calls } = makeFetchStub({
      withoutAcked: [friskmeldtItem],
    });
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderSection();

    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(1));
    expect(calls[0]).toContain("days=7");
    expect(calls[0]).not.toContain("connectorId=");
    const select = screen.getByTestId(
      "select-recurring-connector-filter",
    ) as HTMLSelectElement;
    expect(select.value).toBe("");
  });

  it("sender includeAcked=1 til API-et først når toggle er PÅ (ikke i default-fetchen)", async () => {
    const { fetchMock, calls } = makeFetchStub({
      withoutAcked: [friskmeldtItem],
      withAcked: [friskmeldtItem, kvittertItem],
    });
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderSection();

    // Default-fetchen skal IKKE inneholde includeAcked.
    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(1));
    const firstCall = calls[0];
    expect(firstCall).toContain(
      "/api/admin/connectors/mappings/health-alerts/recurring",
    );
    expect(firstCall).toContain("days=7");
    expect(firstCall).not.toContain("includeAcked");

    // Skru toggle PÅ → ny fetch må inkludere includeAcked=1, ellers
    // blir status-badge "Kvittert" aldri synlig (server returnerer bare
    // historikken og dropper aktive ack-alarmer).
    const toggle = screen.getByTestId(
      "toggle-recurring-include-acked",
    ) as HTMLInputElement;
    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(toggle.checked).toBe(true);

    await waitFor(() => {
      const lastCall = calls[calls.length - 1];
      expect(lastCall).toContain("includeAcked=1");
    });
  });

  it("viser status-badge Friskmeldt/Kvittert riktig pr. rad når toggle er PÅ", async () => {
    const { fetchMock } = makeFetchStub({
      withoutAcked: [friskmeldtItem],
      withAcked: [friskmeldtItem, kvittertItem],
    });
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderSection();

    // Default: kun friskmeldt-raden, badgen viser "Friskmeldt".
    await waitFor(() => {
      expect(
        screen.getByTestId(`badge-helse-recurring-status-${friskmeldtItem.mappingId}`),
      ).toHaveTextContent("Friskmeldt");
    });
    expect(
      screen.queryByTestId(`badge-helse-recurring-status-${kvittertItem.mappingId}`),
    ).not.toBeInTheDocument();

    // Skru toggle PÅ → kvittert-raden dukker opp med "Kvittert"-badge.
    await act(async () => {
      fireEvent.click(screen.getByTestId("toggle-recurring-include-acked"));
    });
    await waitFor(() => {
      expect(
        screen.getByTestId(`badge-helse-recurring-status-${kvittertItem.mappingId}`),
      ).toHaveTextContent("Kvittert");
    });
    expect(
      screen.getByTestId(`badge-helse-recurring-status-${friskmeldtItem.mappingId}`),
    ).toHaveTextContent("Friskmeldt");
  });

  it("endrer tomtilstand-tekst basert på toggle (kun friskmeldt vs. inkl. kvitterte)", async () => {
    const { fetchMock } = makeFetchStub({
      withoutAcked: [],
      withAcked: [],
    });
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderSection();

    // Default empty: meldingen sier kun "friskmeldte".
    await waitFor(() => {
      expect(
        screen.getByTestId("text-mapping-helse-recurring-empty"),
      ).toHaveTextContent("Ingen friskmeldte alarmer registrert i perioden.");
    });

    // Skru toggle PÅ → tom-tekst inkluderer "kvitterte" i formuleringen.
    await act(async () => {
      fireEvent.click(screen.getByTestId("toggle-recurring-include-acked"));
    });
    await waitFor(() => {
      expect(
        screen.getByTestId("text-mapping-helse-recurring-empty"),
      ).toHaveTextContent(
        "Ingen friskmeldte eller kvitterte alarmer registrert i perioden.",
      );
    });
  });

  it("CSV-eksport speiler toggle: friskmeldt-variant default, alle-variant når toggle er PÅ", async () => {
    const { fetchMock } = makeFetchStub({
      withoutAcked: [friskmeldtItem],
      withAcked: [friskmeldtItem, kvittertItem],
    });
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderSection();

    // Vent på at default-fetch er inne, så CSV-knappen er enabled.
    const csvButton = (await screen.findByTestId(
      "button-recurring-export-csv",
    )) as HTMLButtonElement;
    await waitFor(() => expect(csvButton.disabled).toBe(false));

    // Default → kompakt CSV uten status-kolonne.
    await act(async () => {
      fireEvent.click(csvButton);
    });
    await waitFor(() => expect(downloadedBlobs.length).toBe(1));
    const friskmeldtCsv = await downloadedBlobs[0].text();
    expect(friskmeldtCsv).toContain(
      "connector;source_path;target_event;antall_alarmer;snittvarighet_sekunder;sist_friskmeldt",
    );
    expect(friskmeldtCsv).not.toContain("antall_kvitterte");
    expect(friskmeldtCsv).toContain("Test Connector");

    // Skru toggle PÅ og vent på at den nye fetchen er inne (gir oss
    // også kvittert-raden i items). Eksporter på nytt.
    await act(async () => {
      fireEvent.click(screen.getByTestId("toggle-recurring-include-acked"));
    });
    await waitFor(() =>
      expect(
        screen.getByTestId(`badge-helse-recurring-status-${kvittertItem.mappingId}`),
      ).toBeInTheDocument(),
    );
    await waitFor(() => expect(csvButton.disabled).toBe(false));
    await act(async () => {
      fireEvent.click(csvButton);
    });
    await waitFor(() => expect(downloadedBlobs.length).toBe(2));
    const alleCsv = await downloadedBlobs[1].text();
    // Utvidet header inkluderer status + delkolonner.
    expect(alleCsv).toContain(
      "connector;source_path;target_event;status;antall_alarmer;antall_friskmeldte;antall_kvitterte;snittvarighet_sekunder;sist_hendelse",
    );
    // Begge rader er med, og hver har sin status.
    expect(alleCsv).toContain(";friskmeldt;");
    expect(alleCsv).toContain(";kvittert;");
  });
});
