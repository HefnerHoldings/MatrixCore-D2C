// Task #812 — Frontend-verifikasjon av at venstremenyen og hub-strippen
// faktisk skjuler hubs/sider basert på `/api/admin/feature-toggles/effective`.
//
// Server-evaluatoren har 18 enhetstester, men det er front-en som faktisk
// rendrer/skjuler nav-elementer per innlogget bruker. Disse testene mocker
// `/api/admin/feature-toggles/effective` (via react-query `setQueryData`)
// og asserter at:
//   * superadmin alltid ser alt (også når `hub:*`/`page:*` er false)
//   * vanlig admin ikke ser hub-fanen når `modules["hub:<key>"] === false`
//   * vanlig admin ikke ser nav-raden når `pages["page:<menuId>"] === false`
//   * nav-rader uten katalog-rad alltid er synlige (ingen toggle = synlig)
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// Heavy children mockes ut — vi vil bare verifisere hub-strip + sidemeny.
// Disse modulene drar ofte inn ekstra hooks (useQuery mot ekte endepunkter,
// portaler, animasjoner …) som blåser opp jsdom-runs unødvendig.
vi.mock("../shared/_HjelpTour", () => ({ default: () => null }));
vi.mock("../matrixcore/FrontProvisioningWizard", () => ({ default: () => null }));
vi.mock("../shared/NotifPanel", () => ({
  NotifPanel: () => null,
  useNotifUnreadCount: () => 0,
}));
vi.mock("../../matrixcore-logos/WordmarkRule", () => ({
  WordmarkRule: () => null,
}));
vi.mock("@/hooks/useAdminApi", () => ({
  useSidebarCounts: () => ({ counts: {}, isError: false, isLoading: false }),
  useGlobalSearchV2: () => ({ data: undefined, isFetching: false }),
  // Task #799 — sidebar leser også badge-counts og action-items for å
  // kunne vise rødt feil-punktum når disse svarer 4xx/5xx. Mockene må
  // returnere et query-lignende objekt for at NerveShell skal mounte.
  useBadgeCounts: () => ({ data: undefined, isError: false, isLoading: false }),
  useActionItems: () => ({ data: undefined, isError: false, isLoading: false }),
  // Task #1111 — shell-paletten leser nå brukerens favoritter / nylig
  // besøkte ruter via useAdminUserPrefs og kan stjernemerke ruter via
  // toggleFavoriteRoute. Mockene returnerer tomme prefs slik at NerveShell
  // mountes uten å treffe nettverket.
  useAdminUserPrefs: () => ({ data: { favorites: [], recentRoutes: [] }, isLoading: false, isError: false }),
  toggleFavoriteRoute: async () => {},
}));
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: () => {}, dismiss: () => {} }),
  toast: () => {},
}));

import {
  NerveShell,
  ACCENTS,
  type HubKey,
  type NavSection,
  type NerveAdminUser,
} from "../shared/_shell";

const SUPERADMIN: NerveAdminUser = {
  id: "u-super",
  name: "Super Admin",
  email: "super@matrixcore.test",
  initials: "SA",
  role: "superadmin",
  roleLabel: "Superadmin",
  frontId: null,
};

const REGULAR_ADMIN: NerveAdminUser = {
  id: "u-1",
  name: "Vanlig Admin",
  email: "admin@royaltan.test",
  initials: "VA",
  role: "admin",
  roleLabel: "Admin",
  frontId: "front-1",
};

type Effective = {
  modules: Record<string, boolean>;
  pages: Record<string, boolean>;
};

function makeNav(): NavSection[] {
  // En kompakt nav som dekker både katalogiserte og ikke-katalogiserte
  // menuId-er. ADMIN_PAGE_CATALOG inneholder bl.a. `mcp-klienter` og
  // `ai-copilot`(menuId `ai`) — disse kan filtreres bort. `puls` finnes
  // ikke i katalogen og skal alltid være synlig.
  return [
    {
      label: "OVERSIKT",
      items: [
        { id: "puls", label: "Dashboard", icon: <span>⌂</span> },
        { id: "mcp-klienter", label: "MCP-klienter", icon: <span>◌</span> },
        { id: "ai", label: "AI-copilot", icon: <span>✦</span> },
      ],
    },
  ];
}

function renderShell({
  user,
  effective,
  activeHub = "innhold" as HubKey,
}: {
  user: NerveAdminUser | null;
  effective: Effective;
  activeHub?: HubKey;
}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  // Pre-fyll cache slik at NerveShell sin useQuery returnerer data
  // synkront ved første render — uten å treffe network/fetch.
  queryClient.setQueryData(
    ["/api/admin/feature-toggles/effective"],
    effective,
  );

  return render(
    <QueryClientProvider client={queryClient}>
      <NerveShell
        brand="MatrixCore"
        productName="Admin"
        pageCrumbs={["Test"]}
        pageTitle="Test"
        pageSubtitle="Test-subtittel"
        nav={makeNav()}
        accent={ACCENTS.blue}
        activeHub={activeHub}
        user={user}
      >
        <div data-testid="shell-children">content</div>
      </NerveShell>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  // Hindre at HjelpTour auto-vises (vi mocker komponenten, men shellet
  // setter også localStorage-flagg ved første mount — pre-set er trygt).
  try {
    window.localStorage.setItem("matrix_tour_seen", "1");
  } catch {
    /* jsdom kan i sjeldne tilfeller mangle localStorage; ignorer */
  }
});

afterEach(() => {
  cleanup();
});

describe("NerveShell — hub-strip filter via feature-toggles/effective", () => {
  it("vanlig admin ser ikke hub-fanen når `hub:nettbutikk` er false", () => {
    renderShell({
      user: REGULAR_ADMIN,
      effective: {
        modules: { "hub:nettbutikk": false },
        pages: {},
      },
    });

    expect(screen.queryByTestId("hub-tab-nettbutikk")).toBeNull();
    // Andre hubs (uten eksplisitt false) skal fortsatt være synlige.
    expect(screen.getByTestId("hub-tab-innhold")).toBeInTheDocument();
    expect(screen.getByTestId("hub-tab-marked")).toBeInTheDocument();
    expect(screen.getByTestId("hub-tab-koblinger")).toBeInTheDocument();
    expect(screen.getByTestId("hub-tab-matrixcore")).toBeInTheDocument();
  });

  it("vanlig admin ser ikke MatrixCore-fanen når `hub:matrix-core` er false (key-mapping)", () => {
    // MatrixCore-hub-en bruker katalog-key `hub:matrix-core` (med bindestrek),
    // ikke `hub:matrixcore`. Dette er en stille feilkilde vi vil låse i test.
    renderShell({
      user: REGULAR_ADMIN,
      effective: {
        modules: { "hub:matrix-core": false },
        pages: {},
      },
    });

    expect(screen.queryByTestId("hub-tab-matrixcore")).toBeNull();
    expect(screen.getByTestId("hub-tab-nettbutikk")).toBeInTheDocument();
  });

  it("vanlig admin ser hub-fanen når `hub:<key>` er true (eller mangler)", () => {
    renderShell({
      user: REGULAR_ADMIN,
      effective: {
        modules: { "hub:nettbutikk": true },
        pages: {},
      },
    });

    expect(screen.getByTestId("hub-tab-nettbutikk")).toBeInTheDocument();
    // Hub uten eksplisitt rad → behandles som synlig (default-on).
    expect(screen.getByTestId("hub-tab-marked")).toBeInTheDocument();
  });

  it("superadmin ser alle hub-faner selv når toggles er false", () => {
    renderShell({
      user: SUPERADMIN,
      effective: {
        modules: {
          "hub:matrix-core": false,
          "hub:nettbutikk": false,
          "hub:innhold": false,
          "hub:marked": false,
          "hub:koblinger": false,
        },
        pages: {},
      },
    });

    expect(screen.getByTestId("hub-tab-matrixcore")).toBeInTheDocument();
    expect(screen.getByTestId("hub-tab-nettbutikk")).toBeInTheDocument();
    expect(screen.getByTestId("hub-tab-innhold")).toBeInTheDocument();
    expect(screen.getByTestId("hub-tab-marked")).toBeInTheDocument();
    expect(screen.getByTestId("hub-tab-koblinger")).toBeInTheDocument();
  });
});

describe("NerveShell — sidemeny-filter via feature-toggles/effective", () => {
  it("vanlig admin ser ikke nav-raden når `page:mcp-klienter` er false", () => {
    renderShell({
      user: REGULAR_ADMIN,
      effective: {
        modules: {},
        pages: { "page:mcp-klienter": false },
      },
    });

    expect(screen.queryByTestId("nav-mcp-klienter")).toBeNull();
    // Andre rader i samme seksjon skal fortsatt være synlige.
    expect(screen.getByTestId("nav-puls")).toBeInTheDocument();
    expect(screen.getByTestId("nav-ai")).toBeInTheDocument();
  });

  it("vanlig admin ser ikke nav-raden når katalogiserte menuId-er mappes via `page:<key>` (ai → page:ai-copilot)", () => {
    // ADMIN_PAGE_CATALOG mapper menuId `ai` → key `page:ai-copilot`. Dette
    // er en stille feilkilde (katalogen bruker en annen key enn nav-id-en),
    // så vi tester eksplisitt at filtret slår til på riktig key.
    renderShell({
      user: REGULAR_ADMIN,
      effective: {
        modules: {},
        pages: { "page:ai-copilot": false },
      },
    });

    expect(screen.queryByTestId("nav-ai")).toBeNull();
    expect(screen.getByTestId("nav-mcp-klienter")).toBeInTheDocument();
  });

  it("vanlig admin ser nav-raden når katalogisert side er true", () => {
    renderShell({
      user: REGULAR_ADMIN,
      effective: {
        modules: {},
        pages: { "page:mcp-klienter": true, "page:ai-copilot": true },
      },
    });

    expect(screen.getByTestId("nav-mcp-klienter")).toBeInTheDocument();
    expect(screen.getByTestId("nav-ai")).toBeInTheDocument();
  });

  it("vanlig admin ser nav-rad som ikke har katalog-rad (ingen toggle = synlig)", () => {
    // `puls` finnes ikke i ADMIN_PAGE_CATALOG → ingen toggle å sjekke,
    // og raden skal være synlig uavhengig av effective-payloaden.
    renderShell({
      user: REGULAR_ADMIN,
      effective: {
        modules: {},
        pages: { "page:puls": false },
      },
    });

    expect(screen.getByTestId("nav-puls")).toBeInTheDocument();
  });

  it("superadmin ser alle nav-rader selv når toggles er false", () => {
    renderShell({
      user: SUPERADMIN,
      effective: {
        modules: {},
        pages: {
          "page:mcp-klienter": false,
          "page:ai-copilot": false,
        },
      },
    });

    expect(screen.getByTestId("nav-puls")).toBeInTheDocument();
    expect(screen.getByTestId("nav-mcp-klienter")).toBeInTheDocument();
    expect(screen.getByTestId("nav-ai")).toBeInTheDocument();
  });
});
