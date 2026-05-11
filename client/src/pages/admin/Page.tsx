import { Suspense, lazy, useCallback, useEffect, useMemo, type ComponentType, type ReactNode } from "react";
import { useLocation, useRoute, Link } from "wouter";
import {
  NerveAdminUserProvider,
  NerveHubSelectProvider,
  NerveNavSelectProvider,
  NervePaletteSelectProvider,
} from "@admin-nerve/_shell";
import { AdminAuthGate } from "./AdminAuthGate";
import AdminSegmentOverlayHost from "./AdminSegmentOverlayHost";
import {
  useAdminHubStripSelect,
  useAdminNavSelect,
  useAdminPaletteSelect,
} from "./navBridge";
import { resolveAdminRoute } from "./_routes";
import { useAdminMe } from "@/hooks/useAdminMe";
import { recordRecentRoute } from "@/hooks/useAdminApi";
import { AdminPageNameContext } from "./_shell/_states";
import { useFeatureMode } from "@/hooks/useFeatureToggle";
import { ADMIN_PAGE_CATALOG } from "@shared/feature-catalogs/admin-pages";

import { useTranslation } from "react-i18next";
/**
 * Task #783 — Bygg reverse-mapping fra component-navn (slik
 * `_routes.ts` bruker) → catalog-key. F.eks. komponenten "McpKlienter"
 * eksponeres på `/admin/matrixcore/mcp-klienter` og er katalogisert som
 * `page:mcp-klienter`. Når en bruker (ikke superadmin) treffer URL-en
 * direkte og siden er av, render vi en "ikke aktivert"-panel istedet for
 * selve komponenten — slik at server-side toggles ikke kan omgås ved å
 * bare kjenne URL-en.
 */
const COMPONENT_TO_PAGE_KEY: Record<string, string> = (() => {
  // Kjører bare én gang — bygger fra `_routes.ts` HUB_ROUTES + katalogen.
  const out: Record<string, string> = {};
  // Vi tar denne uten direkte require — leser fra _routes.ts via dynamic
  // ESM-import er overkill her; statisk lookup er trygt fordi mengden er liten.
  const STATIC_LOOKUP: Array<[string, string]> = [
    ["BestillingsPrognose", "page:bestilling-prognose"],
    ["McpKlienter", "page:mcp-klienter"],
    ["AiAssistent", "page:ai-copilot"],
    ["AiCopilot", "page:ai-copilot"],
    ["CheckoutMigrasjon", "page:checkout-migrasjon"],
    ["DesignerOversikt", "page:designer"],
    ["AutomatiseringsBygger", "page:autobygger"],
    ["NattRapporter", "page:nattrapporter"],
    ["InntektsPrognose", "page:inntekts-prognose"],
    ["TomtSnart", "page:tomt-snart"],
    ["RebestillingsInvitasjoner", "page:rebestillings-invitasjoner"],
    ["AiPrompts", "page:ai-prompts"],
  ];
  for (const [comp, key] of STATIC_LOOKUP) {
    if (ADMIN_PAGE_CATALOG.some((p) => p.key === key)) out[comp] = key;
  }
  return out;
})();

const OrbWidget = lazy(() =>
  import("@/components/admin/OrbWidget").then((m) => ({ default: m.OrbWidget })),
);

const KNOWN_HUBS = new Set(["matrixcore", "nettbutikk", "innhold", "marked", "koblinger"]);

function AdminOrbAssistant() {
  const [location, setLocation] = useLocation();

  const orbActiveTab = useMemo(() => {
    const m = location.match(/^\/admin\/([^/]+)/);
    if (!m) return "dashboard";
    const seg = m[1];
    if (seg === "p" || seg === "artikkel" || seg === "blueprint") return "dashboard";
    return seg;
  }, [location]);

  const handleOrbNavigate = useCallback((tab: string, _filter?: unknown, _briefData?: unknown) => {
    if (!tab) return;
    if (tab === "dashboard" || tab === "start" || tab === "matrixcore") {
      setLocation("/admin");
    } else if (KNOWN_HUBS.has(tab)) {
      setLocation(`/admin/${tab}`);
    } else if (tab.startsWith("/")) {
      setLocation(tab);
    } else {
      setLocation(`/admin/p/${tab}`);
    }
  }, [setLocation]);

  return (
    <Suspense fallback={null}>
      <OrbWidget
        activeTab={orbActiveTab}
        onNavigate={handleOrbNavigate}
        snapToEdge
      />
    </Suspense>
  );
}

/**
 * Henter ekte admin-sesjon via `useAdminMe()` og pakker barna i
 * `NerveAdminUserProvider` slik at NerveShell-instansene kan vise
 * navn/initialer/rolle for innlogget bruker. Hvis sesjonen er utløpt (401)
 * redirecter vi til /admin/innlogging med return-url for å sende brukeren
 * tilbake til samme side etter ny innlogging.
 */
function AdminUserBoundary({ children }: { children: ReactNode }) {
  const { user, isUnauthorized } = useAdminMe();
  const [location, setLocation] = useLocation();

  useEffect(() => {
    if (!isUnauthorized) return;
    if (location.startsWith("/admin/innlogging")) return;
    const here = location || "/admin";
    setLocation(`/admin/innlogging?return=${encodeURIComponent(here)}`);
  }, [isUnauthorized, location, setLocation]);

  // Task #819 — global registrering av nylig besøkte admin-ruter slik at
  // Cmd+K-paletten kan vise «Sist besøkt» uavhengig av om brukeren navigerte
  // via sidefelt, hub-strip eller direkte URL. Hopper over login-siden og
  // selve hjemskjermen (start = "/admin").
  useEffect(() => {
    if (isUnauthorized) return;
    if (!location.startsWith("/admin")) return;
    if (location.startsWith("/admin/innlogging")) return;
    if (location === "/admin" || location === "/admin/") return;
    const t = setTimeout(() => { void recordRecentRoute(location); }, 400);
    return () => clearTimeout(t);
  }, [isUnauthorized, location]);

  return <NerveAdminUserProvider value={user}>{children}</NerveAdminUserProvider>;
}

type ModuleLoader = () => Promise<{ default: ComponentType<unknown> }>;

const modules = import.meta.glob<{ default: ComponentType<unknown> }>(
  "./_shell/*.tsx",
);

function pathFor(name: string): string {
  return `./_shell/${name}.tsx`;
}

function isLoader(value: unknown): value is ModuleLoader {
  return typeof value === "function";
}

function isAllowedComponentName(name: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]*$/.test(name) && !name.startsWith("_");
}

const FULLSCREEN_MOCKUPS_WITH_OWN_CLOSE = new Set(["KvitteringMal", "FakturaPdfMal"]);

interface AdminPageRendererProps {
  /** Resolved component name (in `_shell/`) to render. */
  componentName: string | null;
  /** When true, hide the floating "tilbake"-pill (e.g. for fullscreen mockups). */
  hideBackFloater?: boolean;
}

/**
 * Internal renderer used by both the legacy `/admin/p/:component` route and
 * the hub-aware `/admin/:hub[/:page]` routes. Wraps the resolved component in
 * NerveShell-context providers and the segment-overlay host.
 */
function AdminPageRenderer({ componentName, hideBackFloater }: AdminPageRendererProps) {
  const { t } = useTranslation();
  const { user } = useAdminMe();
  // Task #783 — Server-side gate: hvis siden er katalogisert og av for
  // denne brukeren, render "ikke aktivert"-panel istedet for komponenten.
  // Superadmin bypasses i useFeatureMode → effective-endepunktet selv.
  const featureKey = componentName ? COMPONENT_TO_PAGE_KEY[componentName] : undefined;
  const featureMode = useFeatureMode(featureKey ?? "");
  const featureBlocked =
    featureKey !== undefined && user?.role !== "superadmin" && featureMode === "off";

  const handleNavSelect = useAdminNavSelect();
  const handleHubSelect = useAdminHubStripSelect();
  const handlePaletteSelect = useAdminPaletteSelect();

  const Component = useMemo(() => {
    if (!componentName || !isAllowedComponentName(componentName)) return null;
    const loader = modules[pathFor(componentName)];
    if (!isLoader(loader)) return null;
    return lazy(async () => {
      const mod = await loader();
      if (typeof mod.default !== "function") {
        throw new Error( t("page.ingenDefaultEksport", { componentName: componentName }));
      }
      return mod;
    });
  }, [componentName]);

  if (featureBlocked) {
    return (
      <div
        className="flex h-screen w-screen items-center justify-center bg-[#0B1220] text-slate-300"
        data-testid="admin-page-feature-disabled"
      >
        <div className="max-w-md rounded border border-slate-800 bg-[#0E1626] p-6 text-center">
          <p className="text-[11px] uppercase tracking-[0.18em] text-amber-400">
            ⊘ funksjon ikke aktivert
          </p>
          <p className="mt-3 text-sm">
            «{featureKey}» {t("page.erIkkeSkruddPaa")}
            {t("page.kontaktSuperadminAktivere")}
          </p>
          <Link
            href="/admin"
            className="mt-4 inline-block rounded border border-slate-700 px-3 py-1.5 text-[12px] text-slate-200 hover:bg-slate-800"
            data-testid="link-back-admin"
          >
            {"↶ tilbake til admin"}
          </Link>
        </div>
      </div>
    );
  }

  if (!Component) {
    return (
      <div
        className="flex h-screen w-screen items-center justify-center bg-[#0B1220] text-slate-300"
        data-testid="admin-page-not-found"
      >
        <div className="max-w-md rounded border border-slate-800 bg-[#0E1626] p-6 text-center">
          <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500">
            ! ikke funnet
          </p>
          <p className="mt-3 text-sm">Fant ikke siden «{componentName ?? "(ukjent)"}».</p>
          <Link
            href="/admin"
            className="mt-4 inline-block rounded border border-slate-700 px-3 py-1.5 text-[12px] text-slate-200 hover:bg-slate-800"
            data-testid="link-back-admin"
          >
            {"↶ tilbake til admin"}
          </Link>
        </div>
      </div>
    );
  }

  const showBackFloater =
    !hideBackFloater &&
    componentName !== null &&
    !FULLSCREEN_MOCKUPS_WITH_OWN_CLOSE.has(componentName);

  return (
    <div className="admin-nerve-scope relative h-screen w-screen overflow-y-auto bg-[#0B1220]" data-testid="admin-page-shell">
      <Suspense
        fallback={
          <div
            className="flex h-full items-center justify-center text-sm text-slate-400"
            data-testid="admin-page-loading"
          >
            <span className="animate-pulse">◐ laster …</span>
          </div>
        }
      >
        <AdminUserBoundary>
          <NerveNavSelectProvider value={handleNavSelect}>
            <NerveHubSelectProvider value={handleHubSelect}>
              <NervePaletteSelectProvider value={handlePaletteSelect}>
                <AdminPageNameContext.Provider value={componentName}>
                  <Component />
                  <AdminSegmentOverlayHost />
                  <AdminOrbAssistant />
                </AdminPageNameContext.Provider>
              </NervePaletteSelectProvider>
            </NerveHubSelectProvider>
          </NerveNavSelectProvider>
        </AdminUserBoundary>
      </Suspense>
      {showBackFloater && (
        <Link
          href="/admin"
          className="fixed bottom-4 right-4 z-[60] flex items-center gap-2 rounded border border-slate-600 bg-[#0E1626]/95 px-3 py-1.5 text-[11px] font-mono uppercase tracking-[0.16em] text-slate-200 shadow-lg backdrop-blur hover:bg-slate-800"
          data-testid="link-back-admin"
          title={t("page.tilbakeAdmin", { componentName: componentName })}
        >
          <span>↶</span>
          <span>{"tilbake"}</span>
        </Link>
      )}
    </div>
  );
}

/** Legacy entry point: `/admin/p/:component`. Used by navBridge for power-user
 * navigation to any `_shell/` component by name. The hub-aware routes below
 * are the canonical user-facing URLs.
 */
export default function AdminPage() {
  return (
    <AdminAuthGate>
      <AdminPageBody />
    </AdminAuthGate>
  );
}

/**
 * Task #1663 — Når Markedsføring → Innsikt ble konsolidert til 2
 * fane-baserte arbeidsflater ("Tilfredshet" m/2 faner, "Undersøkelser"
 * m/3 faner) skal legacy `/admin/p/<component>`-URL-er for de berørte
 * komponentene redirecte til den kanoniske `/admin/marked/<slug>`-URL-en
 * slik at brukeren lander på den nye tab-baserte UI-en og adresselinjen
 * speiler IA-en. Hver komponent peker på sin egen slug (ikke fane-hubens
 * default-fane) slik at deep-links bevarer kontekst.
 */
const LEGACY_COMPONENT_REDIRECTS: Record<string, string> = {
  TilfredshetsUndersokelse: "/admin/marked/tilfredshet",
  TilfredshetsRapport: "/admin/marked/tilfredshets-rapport",
  UndersokelseBygger: "/admin/marked/undersokelser",
  UndersokelseStatus: "/admin/marked/und-status",
  GodkjenningsKo: "/admin/marked/godkjennings-ko",
};

function AdminPageBody() {
  const [, params] = useRoute<{ component: string }>("/admin/p/:component");
  const [, setLocation] = useLocation();
  const name = params?.component ?? null;
  const base = name ? LEGACY_COMPONENT_REDIRECTS[name] : undefined;
  // Bevar querystring (f.eks. `?id=<surveyId>` til UndersokelseBygger-editoren)
  // slik at gamle deep-links ikke mister kontekst etter konsolideringen.
  const redirectTo = useMemo(() => {
    if (!base) return undefined;
    const search = typeof window !== "undefined" ? window.location.search : "";
    return search ? `${base}${search}` : base;
  }, [base]);
  useEffect(() => {
    if (redirectTo) setLocation(redirectTo, { replace: true });
  }, [redirectTo, setLocation]);
  if (redirectTo) return null;
  return <AdminPageRenderer componentName={name} />;
}

/** `/admin` → MatrixCorePanel (Start) — default landing for the platform. */
export function AdminRootPage() {
  return (
    <AdminAuthGate>
      <AdminPageRenderer componentName="HjemskjermRouter" hideBackFloater />
    </AdminAuthGate>
  );
}

/** `/admin/:hub` → hub start page (e.g. `/admin/nettbutikk` → Butikk-puls). */
export function AdminHubPage() {
  const [, params] = useRoute<{ hub: string }>("/admin/:hub");
  const componentName = resolveAdminRoute(params?.hub, null);
  return (
    <AdminAuthGate>
      <AdminPageRenderer componentName={componentName} hideBackFloater />
    </AdminAuthGate>
  );
}

/**
 * Task #2098 — Legacy hub-page-URL-er som skal redirecte til en kanonisk
 * URL i en annen hub. Brukes når sider er slått sammen (f.eks. «Tema»
 * under Innhold + «Temaer» under MatrixCore → felles flate med faner).
 */
const LEGACY_HUB_PAGE_REDIRECTS: Record<string, string> = {
  "innhold/tema": "/admin/matrixcore/temaer?tab=overrides",
};

/** `/admin/:hub/:page` → specific page within hub. */
export function AdminHubSubPage() {
  const [, params] = useRoute<{ hub: string; page: string }>("/admin/:hub/:page");
  const [, setLocation] = useLocation();
  const key = params?.hub && params?.page ? `${params.hub}/${params.page}` : null;
  const redirectTo = key ? LEGACY_HUB_PAGE_REDIRECTS[key] : undefined;
  useEffect(() => {
    if (redirectTo) setLocation(redirectTo, { replace: true });
  }, [redirectTo, setLocation]);
  if (redirectTo) return null;
  const componentName = resolveAdminRoute(params?.hub, params?.page);
  return (
    <AdminAuthGate>
      <AdminPageRenderer componentName={componentName} hideBackFloater />
    </AdminAuthGate>
  );
}

/** `/admin/:hub/:page/:step` → page med ekstra wizard-segment (Setup-flyten).
 *  Komponenten leser :step selv via useRoute.
 *
 *  Vi prøver først å treffe en `page/step`-kompositt-slug (f.eks.
 *  `betalinger/replay` → `WebhookReplay`, Task #260). Faller tilbake til
 *  ren `page`-slug for vanlige wizard-flyter (Setup-flyten leser :step
 *  selv inni komponenten). */
export function AdminHubSubStepPage() {
  const [, params] = useRoute<{ hub: string; page: string; step: string }>("/admin/:hub/:page/:step");
  const composite = params?.page && params?.step ? `${params.page}/${params.step}` : null;
  const componentName =
    (composite ? resolveAdminRoute(params?.hub, composite) : null)
    ?? resolveAdminRoute(params?.hub, params?.page);
  return (
    <AdminAuthGate>
      <AdminPageRenderer componentName={componentName} hideBackFloater />
    </AdminAuthGate>
  );
}
