import { Switch, Route, Link } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Component, Suspense, lazy, useEffect } from "react";
import type { ErrorInfo, ReactNode } from "react";
import NotFound from "@/pages/not-found";
// Task #1668 — Admin i18n: synker brukerens lagrede UI-språk-preferanse
// fra /api/admin/me inn i i18n-instansen ved første innlogging på en
// ny enhet. Storefront-fronten påvirkes ikke (egen Vite-app).
import { useTranslation } from "react-i18next";
import { AdminLocaleSync } from "./i18n/LocaleSync";
import { MatrixCoreLoader } from "./pages/admin/MatrixCoreLoader";
// Task #1672 — Synker brukerens lagrede tidssone og datoformat fra
// admin-profilen inn i admin-formatters (display preferences).
import { DisplayPreferencesSync } from "./lib/DisplayPreferencesSync";

// ---------------------------------------------------------------------
// Task #528 — Ditt Produkt-fronten ut av admin
//
// Den publikum-vendte storefronten lever nå som egen Vite-app under
// `artifacts/storefront-royal-tan/` og deployes uavhengig. Admin-shellet
// her har KUN ansvar for `/admin/*` + et par staff-/transaksjons-ruter
// (tokenisert kvittering, rapport, csat, accept-invite). Alt annet er
// flyttet ut.
//
// Hvis du leter etter `home.tsx`, `blogg.tsx`, `bestill.tsx`, `lp/*` osv.
// så ligger de i `artifacts/storefront-royal-tan/src/pages/` — og bruker
// `@matrixcore/storefront-sdk` i stedet for direkte `/api/*`-fetches.
// ---------------------------------------------------------------------

// Admin-only ruter
import {
  default as AdminPage,
  AdminRootPage,
  AdminHubPage,
  AdminHubSubPage,
  AdminHubSubStepPage,
} from "@/pages/admin/Page";
const AdminLoginPage = lazy(() => import("@/pages/admin/login"));
const SsoTwoFactorPage = lazy(() => import("@/pages/admin/sso-2fa"));
const CoreOrbContainer = lazy(() => import("@/components/core-orb/CoreOrbContainer").then(m => ({ default: m.CoreOrbContainer })));
const ArticleHub = lazy(() => import("@/pages/admin/ArticleHub"));
const ClusterMap = lazy(() => import("@/pages/admin/ClusterMap"));
const KampanjeHubPage = lazy(() => import("@/pages/admin/KampanjeHubPage"));
const BlueprintEditor = lazy(() => import("@/pages/admin/BlueprintEditor"));
const FraudProfiles = lazy(() => import("@/pages/admin/_shell/nettbutikk/FraudProfiles"));
const FraudSignatures = lazy(() => import("@/pages/admin/_shell/nettbutikk/FraudSignatures"));
const HoldBackKo = lazy(() => import("@/pages/admin/_shell/nettbutikk/HoldBackKo"));
const LexiAuditPage = lazy(() => import("@/pages/admin/LexiAuditPage"));
const MatrixCoreStudio = lazy(() => import("@/pages/admin/_shell/matrixcore/MatrixCoreStudio"));
// Task #2492 — Vendor-portal (Marketplace MVP-1).
const VendorLoginPage = lazy(() => import("@/pages/vendor/VendorLogin"));
const VendorActivatePage = lazy(() => import("@/pages/vendor/VendorActivate"));
const VendorPortalPage = lazy(() => import("@/pages/vendor/VendorPortal"));

// Staff-/transaksjons-ruter (ikke storefront-publikum, ikke admin-shell):
// disse blir i admin-bundlen fordi de er korte tokeniserte stier som
// staff/automasjon/e-post bruker direkte.
const WaasConfiguratorDemo = lazy(() => import("@/pages/admin/WaasConfiguratorDemo"));
const RapportPage = lazy(() => import("@/pages/RapportPage"));
const StatusPage = lazy(() => import("@/pages/StatusPage"));
const TenantStatusPage = lazy(() => import("@/pages/TenantStatusPage"));
const CsatSubmitPage = lazy(() => import("@/pages/CsatSubmitPage"));
const AcceptInvitePage = lazy(() => import("@/pages/AcceptInvite"));
const PublicOfferPage = lazy(() => import("@/pages/PublicOffer"));
// Task #2328 — Standalone POS-PWA. Egen rute uten admin-shell, kun
// pairing-token + PIN. Service worker registreres ved boot.
const PosPwa = lazy(() => import("@/pages/pos/PosPwa"));
// Task #2495 — Kiosk-modus PWA. Fullskjerm, 60s auto-reset, Stripe Terminal.
const KioskPwa = lazy(() => import("@/pages/kiosk/KioskPwa"));


interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class AdminErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Admin loading error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return <AdminErrorFallback error={this.state.error} onRetry={() => { this.setState({ hasError: false, error: null }); window.location.reload(); }} />;
    }
    return this.props.children;
  }
}

function AdminErrorFallback({ error, onRetry }: { error: Error | null; onRetry: () => void }) {
  // Task #1668 — Egen funksjons-komponent for å kunne bruke i18n-hook
  // (klassekomponenter kan ikke bruke hooks).
  const { t } = useTranslation();
  // Hvis admin-shellet feiler under lazy-load skal vi fjerne HTML-splashen
  // umiddelbart — ellers henger den til 6 s hard-fallback og brukeren ser
  // bare loading-skjerm uten å vite at noe er galt.
  useEffect(() => {
    const ready = (window as unknown as { __mcAdminReady?: () => void }).__mcAdminReady;
    if (typeof ready === "function") ready();
  }, []);
  return (
    <div className="min-h-screen bg-stone-100 flex items-center justify-center" data-testid="admin-error">
      <div className="text-center p-8">
        <p className="text-red-600 font-medium mb-2">{t("errors.loadingAdmin")}</p>
        <p className="text-stone-500 text-sm mb-4">{error?.message}</p>
        <button
          onClick={onRetry}
          className="px-4 py-2 bg-[#D4AF37] text-black rounded hover:bg-[#C4A030] transition-colors"
          data-testid="button-admin-retry"
        >
          {t("common.tryAgain")}
        </button>
      </div>
    </div>
  );
}

/**
 * Vises når noen i dev-modus treffer en gammel storefront-sti i admin-
 * shellet. I produksjon bør reverse-proxy/CDN sende disse rutene til
 * royaltan.no (eller hvilken som helst storefront-deployment), men i
 * lokal dev har vi ikke det laget — så vi viser en eksplisitt melding
 * heller enn en mystisk 404.
 */
function MovedToStorefront() {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-stone-100 flex items-center justify-center p-8" data-testid="page-moved-to-storefront">
      <div className="max-w-lg text-center">
        <p className="text-xs uppercase tracking-widest text-stone-500 mb-2">Task #528</p>
        <h1 className="text-2xl font-medium mb-3">{t("shell.movedTitle")}</h1>
        <p className="text-stone-600 mb-6">
          {t("shell.movedBody").split("<code>")[0]}
          <code className="bg-stone-200 px-1 rounded">artifacts/storefront-royal-tan/</code>
          {t("shell.movedBody").split("</code>")[1] ?? ""}
        </p>
        <Link
          href="/admin"
          className="inline-block px-5 py-2 bg-stone-800 text-white rounded hover:bg-stone-700"
          data-testid="link-go-admin"
        >
          {t("shell.goAdmin")}
        </Link>
      </div>
    </div>
  );
}

function Router() {
  // Den ytre Suspensen fanger lazy-importer for public/vendor/pos/kiosk-
  // ruter. Disse skal IKKE vise MatrixCore-loaderen (den er admin-brandet).
  // Admin-ruter har egen indre Suspense med <MatrixCoreLoader />.
  return (
    <Suspense fallback={null}>
      <Switch>
        {/* Eksplisitt login-side. Brukes både som direkte URL og som
            redirect-target når en intern admin-hook (f.eks. useAdminMe)
            ser at sesjonen har utløpt. ?return=... peker på siden brukeren
            kom fra slik at vi kan sende dem tilbake etter ny innlogging. */}
        <Route path="/admin/innlogging/2fa">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <SsoTwoFactorPage />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/innlogging">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <AdminLoginPage onLogin={() => { /* AdminLoginPage håndterer egen redirect via ?return */ }} />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        {/* Power-user fallback: any `_shell/`-component by name. */}
        <Route path="/admin/p/:component">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <AdminPage />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        {/* Per-article workspace (ArticleHub) — moved from /admin/innhold/:id
            so it does not collide with the new /admin/innhold/:page hub route. */}
        <Route path="/admin/artikkel/:articleId">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <ArticleHub />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        {/* Task #650 — alias så drill-downer fra Kvalitets-dashboardet
            (og evt. andre referanser i admin-UIet) kan bruke det
            "kanoniske" article-hub-URL-mønsteret. */}
        <Route path="/admin/innhold/article-hub/:articleId">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <ArticleHub />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        {/* Task #2382 (sub-step 4) — visuelt klynge-kart. */}
        <Route path="/admin/innhold/cluster-map">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <ClusterMap />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        {/* Task #1606 — Kanonisk route for KampanjeHub. Brukes av
            orb-varsler (cross_front_repush_auto_paused) slik at lenken
            til sporings-panelet faktisk treffer en eksisterende route. */}
        <Route path="/admin/marked/kampanje-hub/:campaignId">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <KampanjeHubPage />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        {/* Task #301 — adferds-motor admin (alias for /admin/nettbutikk/fraud-*). */}
        <Route path="/admin/fraud/profiles">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <FraudProfiles />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/fraud/signatures">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <FraudSignatures />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        {/* Task #3034 — Hold-back-kø for konverterings-relay. */}
        <Route path="/admin/nettbutikk/holdback">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <HoldBackKo />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        {/* Per-blueprint editor for content-plan items. */}
        <Route path="/admin/drift/lexi-audit">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <LexiAuditPage />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/blueprint/:planItemId">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <BlueprintEditor />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        {/* MatrixCore AI Studio */}
        <Route path="/admin/studio">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <MatrixCoreStudio />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        {/* Hub-aware routing — canonical user-facing URLs.
            Tre-segments-rute (e.g. /admin/matrixcore/setup/company) MÅ stå
            før den to-segments — wouter Switch tar første treff. */}
        <Route path="/admin/:hub/:page/:step">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <AdminHubSubStepPage />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/:hub/:page">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <AdminHubSubPage />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/:hub">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <AdminHubPage />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<MatrixCoreLoader />}>
                <AdminRootPage />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>

        {/* Task #000 - Interactive UI prototype for the WaaS Pricing/Packaging */}
        <Route path="/waas-demo">
          {() => (
            <Suspense fallback={<MatrixCoreLoader />}>
              <WaasConfiguratorDemo />
            </Suspense>
          )}
        </Route>

        {/* Staff-/transaksjons-ruter (tokeniserte URL-er fra e-post) */}
        <Route path="/status" component={StatusPage} />
        <Route path="/status/:slug" component={TenantStatusPage} />
        <Route path="/csat/:token" component={CsatSubmitPage} />
        <Route path="/rapport/:token" component={RapportPage} />
        <Route path="/accept-invite/:token" component={AcceptInvitePage} />
        {/* Task #1939 — Public side for kunde-tilgjengelige tilbud. */}
        <Route path="/tilbud/:token" component={PublicOfferPage} />
        {/* Task #2328 — POS-PWA. Standalone, pairing-token + PIN. */}
        <Route path="/pos" component={PosPwa} />
        {/* Task #2492 — Vendor-portal (Marketplace). Egen sesjon på
            /api/vendor; UI bor utenfor admin-shellet. */}
        <Route path="/vendor/aktiver/:token" component={VendorActivatePage} />
        <Route path="/vendor/login" component={VendorLoginPage} />
        <Route path="/vendor/:rest*" component={VendorPortalPage} />
        {/* Task #2495 — Kiosk-modus. Fullskjerm selvbetjening med auto-reset. */}
        <Route path="/kiosk" component={KioskPwa} />
        {/* Task #2443 — alias for å matche acceptance-spec
            (`/admin/salg/kanaler/...`). Eksisterende sider bor under
            `/admin/nettbutikk/kanaler` og `/admin/nettbutikk/kanal/:id`. */}
        <Route path="/admin/salg/kanaler/:rest*">
          {(params) => {
            if (typeof window !== "undefined") {
              const rest = (params as { rest?: string } | undefined)?.rest ?? "";
              const target = rest
                ? `/admin/nettbutikk/kanal/${rest}`
                : "/admin/nettbutikk/kanaler";
              window.location.replace(target);
            }
            return <MatrixCoreLoader />;
          }}
        </Route>

        {/* Fallback for gamle storefront-stier. */}
        <Route path="/">
          {() => {
            if (typeof window !== "undefined") {
              window.location.replace("/admin");
            }
            return <MatrixCoreLoader />;
          }}
        </Route>
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {/* Task #1668 — Adopterer brukerens lagrede UI-språk-preferanse
            ved første innlogging på en ny enhet. Krever QueryClientProvider
            (kaller useAdminMe internt). */}
        <AdminLocaleSync />
        {/* Task #1672 — Adopterer brukerens lagrede tidssone og
            datoformat på en ny enhet, slik at admin-formatters viser
            tidsstempler i riktig sone og format. */}
        <DisplayPreferencesSync />
        <Toaster />
        <Router />
        {/* Lexi voice-orb — eneste orb i admin */}
        <Suspense fallback={null}>
          <CoreOrbContainer />
        </Suspense>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
