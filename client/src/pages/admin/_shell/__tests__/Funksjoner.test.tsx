// Task #1072 — Tester for Funksjoner-siden (`Funksjoner.tsx`).
//
// Funksjoner-siden er DER admins faktisk skrur hubs/sider av/på via
// `/api/admin/feature-toggles`. Task #812 verifiserte at NerveShell
// respekterer toggles, men ikke at selve admin-sida:
//   1) renderer riktige rader fra `ADMIN_MODULE_CATALOG` +
//      `ADMIN_PAGE_CATALOG` (via `ToggleListResponse`-payloaden),
//   2) sender forventet PUT til `/api/admin/feature-toggles` når en
//      bryter klikkes (med riktig scope/key/mode/rolloutPercent), og
//   3) reflekterer `requiresSetupKeys`-blokkeringer i UI-en (via
//      "KREVER OPPSETT"-badgen som vises når oppsett mangler og mode != off).
//
// Vi mocker react-query ved å pre-fylle cache (samme mønster som
// Task #812 sin `_shell.feature-toggles.test.tsx`) og overstyrer
// `apiRequest` for å fange PUT-payloaden uten å treffe nettverk.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// ---------------------------------------------------------------------------
// Mocks — vi vil isolere AdminTab fra NerveShell, FunksjonerPerFront og
// nettverkslag. Ingen av disse trengs for at AdminTab skal rendres riktig.
// ---------------------------------------------------------------------------

vi.mock("../_shell", async () => {
  const actual = await vi.importActual<typeof import("../_shell")>("../_shell");
  return {
    ...actual,
    // NerveShell er en tung komponent som drar inn portaler, hub-strip,
    // sidemeny og localStorage-hooks. For Funksjoner-testen vil vi bare
    // verifisere innholdet (TabStrip + AdminTab) — ikke shell-chrome.
    NerveShell: ({ children }: { children: ReactNode }) => (
      <div data-testid="mock-nerveshell">{children}</div>
    ),
    matrixcoreNav: () => [],
  };
});

vi.mock("../FunksjonerPerFront", () => ({
  default: () => <div data-testid="mock-per-front">storefront</div>,
}));

const apiRequestMock = vi.fn();
vi.mock("@/lib/queryClient", () => ({
  apiRequest: (...args: unknown[]) => apiRequestMock(...args),
}));

// fetchJson kalles bare hvis cache mangler — vi setter cache i renderHelper,
// så queryFn aldri trigges. Likevel mocker vi ut den for å fange evt. uventet
// nettverkskall (test ville ellers gå mot localhost:5000 i jsdom).
const fetchJsonMock = vi.fn();
vi.mock("@/hooks/useAdminApi", () => ({
  fetchJson: (...args: unknown[]) => fetchJsonMock(...args),
}));

import Funksjoner from "../Funksjoner";
import type {
  FeatureToggleMode,
  FeatureToggleScope,
} from "@shared/schema";

// ---------------------------------------------------------------------------
// Hjelpere
// ---------------------------------------------------------------------------

interface ResolvedToggleFix {
  scope: FeatureToggleScope;
  targetId: string | null;
  key: string;
  label: string;
  description: string;
  mode: FeatureToggleMode;
  defaultMode: FeatureToggleMode;
  rolloutPercent: number;
  targetSegments: string[];
  testUserIds: string[];
  testCustomerIds: string[];
  requiresSetupKeys: string[];
  disabledMessage: string | null;
  source: "override" | "default";
}

function makeRow(partial: Partial<ResolvedToggleFix> & {
  scope: FeatureToggleScope;
  key: string;
  label: string;
}): ResolvedToggleFix {
  return {
    targetId: null,
    description: `Beskrivelse for ${partial.key}`,
    mode: "on",
    defaultMode: "on",
    rolloutPercent: 0,
    targetSegments: [],
    testUserIds: [],
    testCustomerIds: [],
    requiresSetupKeys: [],
    disabledMessage: null,
    source: "default",
    ...partial,
  };
}

interface SetupKeyStatusFix {
  key: string;
  label: string;
  setupHref: string | null;
  satisfied: boolean;
}

interface RenderArgs {
  modules?: ResolvedToggleFix[];
  pages?: ResolvedToggleFix[];
  setupStatus?: SetupKeyStatusFix[];
}

function renderFunksjoner({
  modules = [],
  pages = [],
  setupStatus = [],
}: RenderArgs = {}) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });
  // Pre-fyll cache slik at useQuery returnerer dataene synkront ved
  // første render — ingen fetch trigges.
  qc.setQueryData(["/api/admin/feature-toggles/catalog"], {
    adminModules: [],
    adminPages: [],
    presets: [],
    setupStatus,
  });
  qc.setQueryData(
    ["/api/admin/feature-toggles", "admin_module", null],
    { scope: "admin_module", targetId: null, rows: modules },
  );
  qc.setQueryData(
    ["/api/admin/feature-toggles", "admin_page", null],
    { scope: "admin_page", targetId: null, rows: pages },
  );

  const utils = render(
    <QueryClientProvider client={qc}>
      <Funksjoner />
    </QueryClientProvider>,
  );
  // Bytt til admin-fanen — default-fanen er "storefront" som bare
  // delegerer til den mockede FunksjonerPerFront-komponenten.
  fireEvent.click(screen.getAllByTestId("tab-admin")[0]);
  return utils;
}

beforeEach(() => {
  apiRequestMock.mockReset();
  fetchJsonMock.mockReset();
  // Default-svar for apiRequest (PUT-mutasjonen leser .json()).
  apiRequestMock.mockResolvedValue({
    json: () => Promise.resolve({ ok: true, written: 1 }),
  });
});

afterEach(() => {
  cleanup();
});

// ---------------------------------------------------------------------------
// 1) Rendering: ToggleListResponse → rader for hubs + sider
// ---------------------------------------------------------------------------

describe("Funksjoner — admin-fane: rendering av katalog-rader", () => {
  it("renderer både admin-hubs og admin-sider fra ToggleListResponse", () => {
    renderFunksjoner({
      modules: [
        makeRow({
          scope: "admin_module",
          key: "hub:nettbutikk",
          label: "Nettbutikk",
          description: "Produkter, ordrer, betaling og lager.",
        }),
        makeRow({
          scope: "admin_module",
          key: "hub:innhold",
          label: "Innhold & SEO",
          description: "Artikler, sider, brandbook og innholds-AI.",
          mode: "off",
        }),
      ],
      pages: [
        makeRow({
          scope: "admin_page",
          key: "page:mcp-klienter",
          label: "MCP-klienter (AI)",
          description: "Agentic-handel via MCP. Eksperimentelt.",
          mode: "off",
          defaultMode: "off",
          requiresSetupKeys: ["mcp.signing_key"],
        }),
      ],
    });

    // Hub-rader
    expect(
      screen.getByTestId("text-toggle-label-hub:nettbutikk"),
    ).toHaveTextContent("Nettbutikk");
    expect(
      screen.getByTestId("text-toggle-label-hub:innhold"),
    ).toHaveTextContent("Innhold & SEO");
    // Side-rader
    expect(
      screen.getByTestId("text-toggle-label-page:mcp-klienter"),
    ).toHaveTextContent("MCP-klienter (AI)");
    // Hver rad har en mode-velger og en lagre-knapp
    expect(
      screen.getByTestId("select-mode-hub:nettbutikk"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("button-save-hub:nettbutikk"),
    ).toBeInTheDocument();
  });

  it("viser 'Ingen oppføringer i katalog.' når lista er tom", () => {
    renderFunksjoner({ modules: [], pages: [] });
    // Begge kort viser tom-tekst (en for hubs, en for sider).
    const empties = screen.getAllByText("Ingen oppføringer i katalog.");
    expect(empties.length).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// 2) Save-mutasjon: riktig PUT med scope/key/mode/rolloutPercent
// ---------------------------------------------------------------------------

describe("Funksjoner — admin-fane: save-mutasjonen", () => {
  it("sender PUT /api/admin/feature-toggles med riktig payload når en hub togges av", async () => {
    renderFunksjoner({
      modules: [
        makeRow({
          scope: "admin_module",
          key: "hub:nettbutikk",
          label: "Nettbutikk",
          mode: "on",
        }),
      ],
    });

    // Endre mode → "off" (gjør raden dirty slik at lagre-knappen aktiveres).
    fireEvent.change(screen.getByTestId("select-mode-hub:nettbutikk"), {
      target: { value: "off" },
    });
    const saveBtn = screen.getByTestId(
      "button-save-hub:nettbutikk",
    ) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
    fireEvent.click(saveBtn);

    await waitFor(() => expect(apiRequestMock).toHaveBeenCalledTimes(1));
    expect(apiRequestMock).toHaveBeenCalledWith(
      "PUT",
      "/api/admin/feature-toggles",
      {
        updates: [
          {
            scope: "admin_module",
            targetId: null,
            key: "hub:nettbutikk",
            mode: "off",
            rolloutPercent: 0,
          },
        ],
      },
    );
  });

  it("sender admin_page-scope og rolloutPercent når en side togges til rollout", async () => {
    renderFunksjoner({
      pages: [
        makeRow({
          scope: "admin_page",
          key: "page:mcp-klienter",
          label: "MCP-klienter (AI)",
          mode: "off",
          defaultMode: "off",
        }),
      ],
    });

    fireEvent.change(screen.getByTestId("select-mode-page:mcp-klienter"), {
      target: { value: "rollout" },
    });
    // Når mode blir "rollout" dukker range-slideren opp.
    const slider = screen.getByTestId(
      "range-rollout-page:mcp-klienter",
    ) as HTMLInputElement;
    fireEvent.change(slider, { target: { value: "25" } });
    fireEvent.click(screen.getByTestId("button-save-page:mcp-klienter"));

    await waitFor(() => expect(apiRequestMock).toHaveBeenCalledTimes(1));
    expect(apiRequestMock).toHaveBeenCalledWith(
      "PUT",
      "/api/admin/feature-toggles",
      {
        updates: [
          {
            scope: "admin_page",
            targetId: null,
            key: "page:mcp-klienter",
            mode: "rollout",
            rolloutPercent: 25,
          },
        ],
      },
    );
  });

  it("lagre-knappen er disabled så lenge raden er uendret (ikke dirty)", () => {
    renderFunksjoner({
      modules: [
        makeRow({
          scope: "admin_module",
          key: "hub:nettbutikk",
          label: "Nettbutikk",
          mode: "on",
        }),
      ],
    });
    const saveBtn = screen.getByTestId(
      "button-save-hub:nettbutikk",
    ) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    fireEvent.click(saveBtn);
    expect(apiRequestMock).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 3) requiresSetupKeys-blokkering reflekteres i UI-en
// ---------------------------------------------------------------------------

describe("Funksjoner — admin-fane: requiresSetupKeys-reflektering", () => {
  it("viser 'KREVER OPPSETT'-badge når requiresSetupKeys er ikke-tom og mode != off", () => {
    renderFunksjoner({
      pages: [
        makeRow({
          scope: "admin_page",
          key: "page:mcp-klienter",
          label: "MCP-klienter (AI)",
          mode: "on", // != off ⇒ badge skal vises
          requiresSetupKeys: ["mcp.signing_key"],
        }),
      ],
    });
    const badge = screen.getByTestId(
      "badge-requires-setup-page:mcp-klienter",
    );
    expect(badge).toHaveTextContent("KREVER OPPSETT");
    // Tooltip oppgir hvilke setup-nøkler som mangler.
    expect(badge.getAttribute("title")).toContain("mcp.signing_key");
  });

  it("skjuler 'KREVER OPPSETT'-badge når mode = off (ingen blokkering relevant)", () => {
    renderFunksjoner({
      pages: [
        makeRow({
          scope: "admin_page",
          key: "page:mcp-klienter",
          label: "MCP-klienter (AI)",
          mode: "off",
          requiresSetupKeys: ["mcp.signing_key"],
        }),
      ],
    });
    expect(
      screen.queryByTestId("badge-requires-setup-page:mcp-klienter"),
    ).toBeNull();
  });

  it("badgen reflekterer endring i mode-velgeren live (off → on viser badge)", () => {
    renderFunksjoner({
      pages: [
        makeRow({
          scope: "admin_page",
          key: "page:bnpl",
          label: "Delbetaling og senere",
          mode: "off",
          requiresSetupKeys: ["klarna.api_keys"],
        }),
      ],
      // Setup må være fullført her — ellers er mode-velgeren disabled
      // (Task #1074) og admin kan ikke endre den i det hele tatt. Vi
      // tester her live-oppdatering av badge-en, ikke disabled-flyten.
      setupStatus: [
        {
          key: "klarna.api_keys",
          label: "Klarna API-nøkler satt",
          setupHref: "/admin/koblinger/klarna",
          satisfied: true,
        },
      ],
    });
    expect(
      screen.queryByTestId("badge-requires-setup-page:bnpl"),
    ).toBeNull();

    fireEvent.change(screen.getByTestId("select-mode-page:bnpl"), {
      target: { value: "on" },
    });
    expect(
      screen.getByTestId("badge-requires-setup-page:bnpl"),
    ).toBeInTheDocument();
  });

  it("disabler mode-velger og Lagre-knapp når oppsett mangler (Task #1074)", () => {
    renderFunksjoner({
      pages: [
        makeRow({
          scope: "admin_page",
          key: "page:mcp-klienter",
          label: "MCP-klienter (AI)",
          mode: "off",
          requiresSetupKeys: ["mcp.signing_key"],
        }),
      ],
      setupStatus: [
        {
          key: "mcp.signing_key",
          label: "MCP signerings-nøkkel satt",
          setupHref: "/admin/matrixcore/mcp-klienter",
          satisfied: false,
        },
      ],
    });
    const select = screen.getByTestId(
      "select-mode-page:mcp-klienter",
    ) as HTMLSelectElement;
    const saveBtn = screen.getByTestId(
      "button-save-page:mcp-klienter",
    ) as HTMLButtonElement;
    expect(select.disabled).toBe(true);
    expect(saveBtn.disabled).toBe(true);
    // Klikk på lagre må aldri trigge en PUT i denne tilstanden.
    fireEvent.click(saveBtn);
    expect(apiRequestMock).not.toHaveBeenCalled();
  });

  it("viser klikkbar lenke til oppsett-siden når en nøkkel mangler (Task #1074)", () => {
    renderFunksjoner({
      pages: [
        makeRow({
          scope: "admin_page",
          key: "page:mcp-klienter",
          label: "MCP-klienter (AI)",
          mode: "off",
          requiresSetupKeys: ["mcp.signing_key"],
        }),
      ],
      setupStatus: [
        {
          key: "mcp.signing_key",
          label: "MCP signerings-nøkkel satt",
          setupHref: "/admin/matrixcore/mcp-klienter",
          satisfied: false,
        },
      ],
    });
    const link = screen.getByTestId(
      "link-setup-page:mcp-klienter-mcp.signing_key",
    ) as HTMLAnchorElement;
    expect(link).toHaveTextContent("MCP signerings-nøkkel satt");
    expect(link.getAttribute("href")).toBe("/admin/matrixcore/mcp-klienter");
    // Hjelpetekst som forklarer hvorfor bryteren er sperret.
    expect(
      screen.getByTestId("text-setup-missing-page:mcp-klienter"),
    ).toHaveTextContent("Mangler oppsett");
  });

  it("aktiverer mode-velger og Lagre-knapp når oppsettet er fullført (Task #1074)", () => {
    renderFunksjoner({
      pages: [
        makeRow({
          scope: "admin_page",
          key: "page:mcp-klienter",
          label: "MCP-klienter (AI)",
          mode: "off",
          requiresSetupKeys: ["mcp.signing_key"],
        }),
      ],
      setupStatus: [
        {
          key: "mcp.signing_key",
          label: "MCP signerings-nøkkel satt",
          setupHref: "/admin/matrixcore/mcp-klienter",
          satisfied: true,
        },
      ],
    });
    const select = screen.getByTestId(
      "select-mode-page:mcp-klienter",
    ) as HTMLSelectElement;
    expect(select.disabled).toBe(false);
    // Hjelpe-banneret skal heller ikke vises.
    expect(
      screen.queryByTestId("text-setup-missing-page:mcp-klienter"),
    ).toBeNull();
  });

  it("ukjente setup-nøkler (uten registrert sjekk) blokkerer også bryteren (Task #1074)", () => {
    renderFunksjoner({
      pages: [
        makeRow({
          scope: "admin_page",
          key: "page:bnpl",
          label: "Delbetaling og senere",
          mode: "off",
          requiresSetupKeys: ["unknown.key"],
        }),
      ],
      // Tom setupStatus — nøkkelen er ukjent for serveren.
      setupStatus: [],
    });
    const select = screen.getByTestId(
      "select-mode-page:bnpl",
    ) as HTMLSelectElement;
    const saveBtn = screen.getByTestId(
      "button-save-page:bnpl",
    ) as HTMLButtonElement;
    expect(select.disabled).toBe(true);
    expect(saveBtn.disabled).toBe(true);
    // Vi viser fortsatt label (= key) når vi ikke har metadata for nøkkelen.
    expect(
      screen.getByTestId("text-setup-missing-page:bnpl"),
    ).toHaveTextContent("unknown.key");
  });

  it("rader uten requiresSetupKeys får aldri badge (uavhengig av mode)", () => {
    renderFunksjoner({
      modules: [
        makeRow({
          scope: "admin_module",
          key: "hub:nettbutikk",
          label: "Nettbutikk",
          mode: "on",
          requiresSetupKeys: [],
        }),
      ],
    });
    expect(
      screen.queryByTestId("badge-requires-setup-hub:nettbutikk"),
    ).toBeNull();
  });
});
