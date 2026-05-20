// Task #2953 — E2E-test for den omarbeidede Moduler-flyten (#2950).
//
// Eksisterende test (`Moduler.routes.test.ts`) sjekker bare at modul-
// katalogen er konsistent — ikke at UI-flyten faktisk virker. Denne
// suiten render-test'er de fire nye interaktive elementene:
//
//   1) Kategori-navigator filtrerer kort-grid og oppdaterer URL (?kat=).
//   2) Progressive disclosure: klikk på `kategori-toggle-*` ekspanderer
//      raden og oppdaterer URL (?aapne=).
//   3) Backend-drawer: "Se backend-oversikt"-knappen åpner Sheet med
//      A–O-listen, og "Detaljer" åpner riktig A–O-dialog.
//   4) Trenger-oppmerksomhet-stripen vises når health-mock returnerer
//      en feil.
//
// Vi mocker `wouter` (useLocation + useSearch) og `../shared/_shell`
// (NerveShell stripes ned til en passthrough) på samme måte som de
// andre admin-rendertestene, og stub'er `fetch` for å levere health-
// data uten å treffe nettverk.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const setLocationSpy = vi.fn();

vi.mock("wouter", async () => {
  const actual = await vi.importActual<typeof import("wouter")>("wouter");
  return {
    ...actual,
    useLocation: () =>
      ["/admin/matrixcore/moduler", setLocationSpy] as const,
    useSearch: () => "",
    Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  };
});

vi.mock(
  "@/pages/admin/_shell/shared/_shell",
  async () => {
    const actual = await vi.importActual<
      typeof import("../_shell/shared/_shell")
    >("../_shell/shared/_shell");
    return {
      ...actual,
      NerveShell: ({ children }: { children: ReactNode }) => (
        <div data-testid="mock-nerveshell">{children}</div>
      ),
      matrixcoreNav: () => [],
    };
  },
);

import Moduler from "../_shell/matrixcore/Moduler";

// `nettbutikk-ordre` ligger i "ehandel"-kategorien (META i Moduler.tsx).
// `matrixcore-jobber` ligger i "drift". Vi bruker disse to som probe-
// kort for å bekrefte at kategori-filteret faktisk skiller dem.
const EHANDEL_CARD = "card-modul-nettbutikk-ordre";
const DRIFT_CARD = "card-modul-matrixcore-jobber";

function makeFetch(healthBody: unknown) {
  return vi.fn((input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === "/api/admin/matrixcore/modules/health") {
      return Promise.resolve(
        new Response(JSON.stringify(healthBody), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }
    return Promise.resolve(new Response("not mocked: " + url, { status: 500 }));
  });
}

function Wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function renderModuler() {
  return render(
    <Wrapper>
      <Moduler />
    </Wrapper>,
  );
}

// Hjelper: setLocation kalles fra useEffect ved hver state-endring.
// Vi vil typisk asserte mot SISTE kall.
function lastNavigateTo(): string | undefined {
  const calls = setLocationSpy.mock.calls;
  if (calls.length === 0) return undefined;
  const [path] = calls[calls.length - 1];
  return typeof path === "string" ? path : undefined;
}

beforeEach(() => {
  setLocationSpy.mockClear();
  // Default: tom health-respons (available=false-grenen — ingen
  // trenger-oppmerksomhet-stripe vises).
  vi.stubGlobal("fetch", makeFetch({ modules: {} }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Moduler — kategori-filter", () => {
  it("klikk på kategori-knapp filtrerer kort-grid og oppdaterer URL", async () => {
    renderModuler();

    // Initial vy ("alle"): kort er kollapset bak progressive-disclosure-
    // radene, så ingen av probe-kortene er montert ennå.
    expect(screen.queryByTestId(EHANDEL_CARD)).toBeNull();
    expect(screen.queryByTestId(DRIFT_CARD)).toBeNull();

    // Klikk ehandel-kategorien for å filtrere.
    fireEvent.click(screen.getByTestId("filter-kategori-ehandel"));

    // Når en enkelt kategori er valgt rendres `kategori-{id}` med full
    // kort-grid (ingen ekspander). Da skal ehandel-kortet være synlig
    // og drift-kortet borte.
    await waitFor(() => {
      expect(screen.getByTestId("kategori-ehandel")).toBeInTheDocument();
      expect(screen.getByTestId(EHANDEL_CARD)).toBeInTheDocument();
      expect(screen.queryByTestId(DRIFT_CARD)).toBeNull();
    });

    // URL-state skal speile filteret som ?kat=ehandel.
    await waitFor(() => {
      expect(lastNavigateTo()).toBe(
        "/admin/matrixcore/moduler?kat=ehandel",
      );
    });
  });
});

describe("Moduler — progressive disclosure", () => {
  it("klikk på kategori-toggle ekspanderer raden og oppdaterer ?aapne=", async () => {
    renderModuler();

    // Vi er i "alle"-vy: kategori-radene finnes, men kortene inne i
    // dem er ikke montert før vi ekspanderer.
    expect(screen.getByTestId("kategori-row-ehandel")).toBeInTheDocument();
    expect(screen.queryByTestId(EHANDEL_CARD)).toBeNull();

    fireEvent.click(screen.getByTestId("kategori-toggle-ehandel"));

    // Etter klikk skal kortene inne i raden være synlige.
    await waitFor(() => {
      expect(screen.getByTestId(EHANDEL_CARD)).toBeInTheDocument();
    });

    // URL-state skal speile det åpne settet.
    await waitFor(() => {
      expect(lastNavigateTo()).toBe(
        "/admin/matrixcore/moduler?aapne=ehandel",
      );
    });

    // Andre klikk på samme toggle kollapser raden igjen og fjerner
    // ?aapne fra URL-en.
    fireEvent.click(screen.getByTestId("kategori-toggle-ehandel"));

    await waitFor(() => {
      expect(screen.queryByTestId(EHANDEL_CARD)).toBeNull();
    });
    await waitFor(() => {
      expect(lastNavigateTo()).toBe("/admin/matrixcore/moduler");
    });
  });
});

describe("Moduler — backend-drawer (A–O)", () => {
  it("åpner Sheet med A–O-liste og lar oss åpne riktig dialog via Detaljer", async () => {
    renderModuler();

    // Drawer-trigger ligger i søk-/filter-raden.
    fireEvent.click(screen.getByTestId("btn-backend-oversikt"));

    // Sheet-innholdet er portalisert; finn det fra document.
    const drawer = await screen.findByTestId("drawer-backend-oversikt");

    // A–O = 15 strategiske moduler. Vi sjekker både første (A=baas) og
    // siste (O=app-marketplace) for å vise at full listen rendres.
    expect(
      within(drawer).getByTestId("card-backend-baas"),
    ).toBeInTheDocument();
    expect(
      within(drawer).getByTestId("card-backend-app-marketplace"),
    ).toBeInTheDocument();

    // Klikk "Detaljer" på A=baas → A–O-dialog for baas skal åpne seg.
    fireEvent.click(within(drawer).getByTestId("btn-doku-baas"));

    await waitFor(() => {
      expect(screen.getByTestId("dialog-doku-baas")).toBeInTheDocument();
    });
  });
});

describe("Moduler — trenger-oppmerksomhet-stripe", () => {
  it("vises når health-mock returnerer en modul med feil", async () => {
    // Override default fetch-mock med en health-respons som har en
    // konkret feil på en kjent backend-modul-id.
    vi.unstubAllGlobals();
    vi.stubGlobal(
      "fetch",
      makeFetch({
        modules: {
          "matrixcore-utvikler": {
            lastRunAt: new Date().toISOString(),
            lastError: "Public API-nøkkel utløpt",
            envOk: true,
          },
        },
      }),
    );

    renderModuler();

    // Vi venter på at react-query har hentet health-dataen og at
    // stripen montereres.
    const stripe = await screen.findByTestId("needs-attention");
    expect(stripe).toBeInTheDocument();

    // Chip for modulen med feil skal være synlig inne i stripen.
    expect(
      within(stripe).getByTestId("needs-attention-chip-matrixcore-utvikler"),
    ).toBeInTheDocument();
  });
});
