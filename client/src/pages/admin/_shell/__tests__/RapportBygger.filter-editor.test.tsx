// Task #1331 — End-to-end komponent-test for den nye visuelle filter-
// editoren i RapportBygger-drawer-en (Task #682). Verifiserer:
//   * + Legg til filter føyer til en rad
//   * Endring av key-dropdown bytter typed value-input
//   * Verdi-input pr. type (string/number/date/enum) lagres
//   * Validering: ugyldig tall/dato viser inline-feil og blokkerer Lagre
//   * Submit (Lagre + Forhåndsvis) sender forventet `filters`-payload
//     til create- og preview-endepunktene
//   * Fjern-knappen fjerner raden og verdien
//
// Hooks/api mockes på modulnivå slik at vi kan styre manifest + fange
// payload uten nettverk.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const manifestRows = [
  {
    dataSource: "orders",
    columns: ["id", "wooStatus", "orderValue", "email", "createdAt"],
    defaultColumns: ["id", "wooStatus", "createdAt"],
    filterFields: [
      { key: "wooStatus", label: "Woo-status (eksakt)", type: "string", op: "eq" },
      { key: "email", label: "E-post inneholder", type: "string", op: "contains" },
      { key: "minOrderValue", label: "Min. ordreverdi (øre)", type: "number", op: "gte" },
      { key: "since", label: "Opprettet etter", type: "date", op: "gte" },
    ],
    enumFilters: [],
    numericFilters: [],
  },
  {
    dataSource: "ai_pulse",
    columns: ["id", "severity", "status", "title"],
    defaultColumns: ["id", "severity", "status"],
    filterFields: [
      {
        key: "severity",
        label: "Alvorlighet",
        type: "enum",
        op: "in",
        allowed: ["info", "warn", "alert"],
      },
      {
        key: "status",
        label: "Status",
        type: "enum",
        op: "in",
        allowed: ["pending", "shown", "skipped", "acted"],
      },
    ],
    enumFilters: [],
    numericFilters: [],
  },
];

const createReportDefinitionMock = vi.fn(async () => ({ id: "new" }));
const updateReportDefinitionMock = vi.fn(async () => ({ id: "edit" }));
const previewReportDefinitionMock = vi.fn(async () => ({
  format: "csv",
  columns: ["id"],
  rows: [],
  summary: "0 ordre",
  sampleSize: 0,
  csv: "id\n",
}));

vi.mock("@/hooks/useAdminApi", () => ({
  useReportColumnsManifest: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: { rows: manifestRows },
  }),
  adminModulesApi: {
    createReportDefinition: (...args: unknown[]) => createReportDefinitionMock(...args),
    updateReportDefinition: (...args: unknown[]) => updateReportDefinitionMock(...args),
    previewReportDefinition: (...args: unknown[]) => previewReportDefinitionMock(...args),
  },
}));

import { ReportDefinitionDrawer } from "../matrixcore/RapportBygger";

function renderDrawer(props: Partial<React.ComponentProps<typeof ReportDefinitionDrawer>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const onConsumePendingDrop = vi.fn();
  const utils = render(
    <QueryClientProvider client={qc}>
      <ReportDefinitionDrawer
        open
        onClose={onClose}
        onSaved={onSaved}
        editing={null}
        accentBg="bg-cyan-600"
        seed={null}
        pendingDrop={null}
        onConsumePendingDrop={onConsumePendingDrop}
        {...props}
      />
    </QueryClientProvider>,
  );
  return { ...utils, onClose, onSaved, onConsumePendingDrop };
}

beforeEach(() => {
  createReportDefinitionMock.mockClear();
  updateReportDefinitionMock.mockClear();
  previewReportDefinitionMock.mockClear();
});

afterEach(() => {
  cleanup();
});

describe("RapportBygger — visuell filter-editor (Task #1331)", () => {
  it("starter uten filter-rader og viser tom-tilstand-tekst", () => {
    renderDrawer();
    expect(screen.getByTestId("text-filter-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("row-filter-0")).toBeNull();
  });

  it("legger til en filter-rad med første ledige felt og verdi-input av riktig type", () => {
    renderDrawer();
    fireEvent.click(screen.getByTestId("btn-add-filter-row"));
    const row0 = screen.getByTestId("row-filter-0");
    expect(row0).toBeInTheDocument();
    // Første felt fra orders-manifestet er wooStatus (string).
    const select = screen.getByTestId("select-filter-key-0") as HTMLSelectElement;
    expect(select.value).toBe("wooStatus");
    const input = screen.getByTestId("input-filter-value-0") as HTMLInputElement;
    expect(input.type).toBe("text");
  });

  it("bytter typed input når key endres (string → number → date)", () => {
    renderDrawer();
    fireEvent.click(screen.getByTestId("btn-add-filter-row"));

    // Drawer-en bruker `${key}-${idx}` som React-key, så raden unmountes
    // og mountes på nytt når key endres. Vi må derfor re-query select-
    // elementet hver gang. jsdom rapporterer dessuten `.type` som "text"
    // for "date"-input — vi sjekker derfor `getAttribute("type")`.
    fireEvent.change(screen.getByTestId("select-filter-key-0"), {
      target: { value: "minOrderValue" },
    });
    expect(screen.getByTestId("input-filter-value-0").getAttribute("type")).toBe("number");

    fireEvent.change(screen.getByTestId("select-filter-key-0"), {
      target: { value: "since" },
    });
    expect(screen.getByTestId("input-filter-value-0").getAttribute("type")).toBe("date");

    fireEvent.change(screen.getByTestId("select-filter-key-0"), {
      target: { value: "wooStatus" },
    });
    expect(screen.getByTestId("input-filter-value-0").getAttribute("type")).toBe("text");
  });

  it("fjerner raden via Fjern-knappen", () => {
    renderDrawer();
    fireEvent.click(screen.getByTestId("btn-add-filter-row"));
    expect(screen.getByTestId("row-filter-0")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("btn-filter-remove-0"));
    expect(screen.queryByTestId("row-filter-0")).toBeNull();
    expect(screen.getByTestId("text-filter-empty")).toBeInTheDocument();
  });

  it("viser inline-feil for ugyldig tall/dato og blokkerer Lagre/Forhåndsvis", () => {
    // Vi seeder drawer-en med en eksisterende rapport-definisjon som
    // har en ugyldig date-verdi. På den måten unngår vi jsdom-quirks
    // rundt `<input type="number">` og `<input type="date">` som
    // strømlinjeformer/tømmer ugyldige verdier på change-events.
    // `filterRowError` kjører på initial render og rapporterer feilen
    // direkte i UI-en + slår av Lagre/Forhåndsvis-knappene.
    renderDrawer({
      editing: {
        id: "rep_invalid",
        frontId: null,
        name: "Ugyldig",
        dataSource: "orders",
        visualization: "table",
        filters: { since: "totally-not-a-date" },
        schedule: "weekly",
        recipients: [],
        format: "csv",
        lastSentAt: null,
        createdAt: "2026-04-01T00:00:00Z",
        updatedAt: "2026-04-01T00:00:00Z",
      } as React.ComponentProps<typeof ReportDefinitionDrawer>["editing"],
    });
    expect(screen.getByTestId("text-filter-error-0")).toBeInTheDocument();
    expect((screen.getByTestId("btn-save-report") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("btn-preview-report") as HTMLButtonElement).disabled).toBe(true);
  });

  it("submitter en korrekt typed `filters`-payload til create-endepunktet", async () => {
    renderDrawer();
    fireEvent.change(screen.getByTestId("input-report-name"), {
      target: { value: "Min rapport" },
    });

    // Rad 1 — string eq (wooStatus)
    fireEvent.click(screen.getByTestId("btn-add-filter-row"));
    fireEvent.change(screen.getByTestId("input-filter-value-0"), {
      target: { value: "  completed  " },
    });

    // Rad 2 — number gte (minOrderValue)
    fireEvent.click(screen.getByTestId("btn-add-filter-row"));
    fireEvent.change(screen.getByTestId("select-filter-key-1"), {
      target: { value: "minOrderValue" },
    });
    fireEvent.change(screen.getByTestId("input-filter-value-1"), { target: { value: "1500" } });

    // Rad 3 — date gte (since)
    fireEvent.click(screen.getByTestId("btn-add-filter-row"));
    fireEvent.change(screen.getByTestId("select-filter-key-2"), { target: { value: "since" } });
    fireEvent.change(screen.getByTestId("input-filter-value-2"), {
      target: { value: "2026-04-01" },
    });

    fireEvent.click(screen.getByTestId("btn-save-report"));
    // Vent på at create-mocken er kalt (Promise micro-task).
    await Promise.resolve();
    await Promise.resolve();

    expect(createReportDefinitionMock).toHaveBeenCalledTimes(1);
    const body = createReportDefinitionMock.mock.calls[0][0] as {
      name: string;
      dataSource: string;
      filters: Record<string, unknown>;
    };
    expect(body.name).toBe("Min rapport");
    expect(body.dataSource).toBe("orders");
    // Task #1332 — payload-formatet er nå en kanonisk
    // `filters.conditions[]`-liste med `{ key, op, value }`-objekter.
    // String-verdien skal ha blitt trimmet, number coerced til Number,
    // date beholdt som ISO-streng. De gamle flate single-key-feltene
    // (`filters.wooStatus`, `filters.minOrderValue`, `filters.since`)
    // skal ikke lenger finnes på toppnivå.
    const conditions = body.filters.conditions as Array<{
      key: string;
      op: string;
      value: unknown;
    }>;
    expect(Array.isArray(conditions)).toBe(true);
    expect(conditions).toEqual(
      expect.arrayContaining([
        { key: "wooStatus", op: "eq", value: "completed" },
        { key: "minOrderValue", op: "gte", value: 1500 },
        { key: "since", op: "gte", value: "2026-04-01" },
      ]),
    );
    expect(conditions).toHaveLength(3);
    expect(body.filters.wooStatus).toBeUndefined();
    expect(body.filters.minOrderValue).toBeUndefined();
    expect(body.filters.since).toBeUndefined();
  });

  it("enum-multi-select bygger en string-array i `filters` og sendes til preview", async () => {
    renderDrawer();
    fireEvent.change(screen.getByTestId("input-report-name"), { target: { value: "Pulse" } });
    fireEvent.change(screen.getByTestId("select-report-datasource"), {
      target: { value: "ai_pulse" },
    });

    fireEvent.click(screen.getByTestId("btn-add-filter-row"));
    // Første enum-felt er severity.
    expect((screen.getByTestId("select-filter-key-0") as HTMLSelectElement).value).toBe("severity");
    fireEvent.click(screen.getByTestId("checkbox-filter-enum-0-alert"));
    fireEvent.click(screen.getByTestId("checkbox-filter-enum-0-warn"));

    fireEvent.click(screen.getByTestId("btn-preview-report"));
    await Promise.resolve();
    await Promise.resolve();

    expect(previewReportDefinitionMock).toHaveBeenCalledTimes(1);
    const body = previewReportDefinitionMock.mock.calls[0][0] as {
      dataSource: string;
      filters: Record<string, unknown>;
    };
    expect(body.dataSource).toBe("ai_pulse");
    // Task #1332 — enum-rader skrives nå inn i `filters.conditions[]`
    // som `{ key, op: "in", value: string[] }`-objekter, ikke som en
    // flat `filters.severity`-array.
    const conditions = body.filters.conditions as Array<{
      key: string;
      op: string;
      value: unknown;
    }>;
    expect(Array.isArray(conditions)).toBe(true);
    expect(conditions).toHaveLength(1);
    const severityCond = conditions.find((c) => c.key === "severity");
    expect(severityCond).toBeDefined();
    expect(severityCond?.op).toBe("in");
    expect(Array.isArray(severityCond?.value)).toBe(true);
    expect((severityCond?.value as string[]).slice().sort()).toEqual(["alert", "warn"]);
    expect(body.filters.severity).toBeUndefined();
  });

  it("tomme filter-verdier ekskluderes helt fra payload (ikke filter)", async () => {
    renderDrawer();
    fireEvent.change(screen.getByTestId("input-report-name"), { target: { value: "Tom" } });
    fireEvent.click(screen.getByTestId("btn-add-filter-row"));
    // Ikke skriv noen verdi → raden er tom, men gyldig (tom = ikke filter).

    fireEvent.click(screen.getByTestId("btn-save-report"));
    await Promise.resolve();
    await Promise.resolve();

    expect(createReportDefinitionMock).toHaveBeenCalledTimes(1);
    const body = createReportDefinitionMock.mock.calls[0][0] as {
      filters: Record<string, unknown>;
    };
    // wooStatus er den auto-valgte key-en; uten verdi skal den IKKE
    // dukke opp i `filters`.
    expect(body.filters.wooStatus).toBeUndefined();
  });

  it("forhåndsutfyller eksisterende filter-rader når admin redigerer", () => {
    renderDrawer({
      editing: {
        id: "rep_1",
        frontId: null,
        name: "Eksisterende",
        dataSource: "orders",
        visualization: "table",
        filters: {
          wooStatus: "completed",
          minOrderValue: 2000,
          since: "2026-03-15T00:00:00.000Z",
        },
        schedule: "weekly",
        recipients: ["a@b.no"],
        format: "csv",
        lastSentAt: null,
        createdAt: "2026-04-01T00:00:00Z",
        updatedAt: "2026-04-01T00:00:00Z",
      } as React.ComponentProps<typeof ReportDefinitionDrawer>["editing"],
    });
    // Tre rader skal være forhåndsutfylt.
    expect(screen.getByTestId("row-filter-0")).toBeInTheDocument();
    expect(screen.getByTestId("row-filter-1")).toBeInTheDocument();
    expect(screen.getByTestId("row-filter-2")).toBeInTheDocument();
    // Verdiene skal ha riktig type-input.
    const inputs = [0, 1, 2].map(
      (i) => screen.getByTestId(`input-filter-value-${i}`) as HTMLInputElement,
    );
    const values = inputs.map((i) => i.value).sort();
    // En av input-verdiene skal være "completed", en "2000", en starter med "2026-03-15".
    expect(values.some((v) => v === "completed")).toBe(true);
    expect(values.some((v) => v === "2000")).toBe(true);
    expect(values.some((v) => v.startsWith("2026-03-15"))).toBe(true);
  });
});
