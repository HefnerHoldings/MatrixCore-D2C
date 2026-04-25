import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Component, useEffect, Suspense, lazy } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { useEnhancedTracking } from "@/hooks/useEnhancedTracking";
import { useAnalytics } from "@/hooks/useAnalytics";
import { VisitorScoreProvider } from "@/contexts/VisitorScoreContext";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import { ExitIntentChat } from "@/components/ExitIntentChat";

const SupportPage = lazy(() => import("@/pages/support"));
const HistorierPage = lazy(() => import("@/pages/historier"));
const ArtikkelPage = lazy(() => import("@/pages/artikkel"));
const KategoriPage = lazy(() => import("@/pages/kategori"));
const CaseStudyPage = lazy(() => import("@/pages/case-study"));
const StoryLenePage = lazy(() => import("@/pages/story-lene"));
const Logos = lazy(() => import("@/pages/logos"));
const ArticlePage = lazy(() => import("@/pages/article"));
const CategoryPage = lazy(() => import("@/pages/category"));
const VilkarPage = lazy(() => import("@/pages/vilkar"));
const IntegritetspolicyPage = lazy(() => import("@/pages/integritetspolicy"));
const AngrerettReturPage = lazy(() => import("@/pages/angrerett-retur"));
const TeknologiPage = lazy(() => import("@/pages/teknologi"));
const VirkestofferPage = lazy(() => import("@/pages/virkestoffer"));
const SlikFungererDetPage = lazy(() => import("@/pages/slik-fungerer-det"));
const BestillPage = lazy(() => import("@/pages/bestill"));
const MaksimalOpptakPage = lazy(() => import("@/pages/maksimal-opptak"));
const TakkPage = lazy(() => import("@/pages/takk"));
const BlogPage = lazy(() => import("@/pages/blogg"));
const RetargetPage = lazy(() => import("@/pages/retarget"));
const SolklarPage = lazy(() => import("@/pages/landing/SolklarPage"));
const NaturligGlodPage = lazy(() => import("@/pages/landing/NaturligGlodPage"));
const TilbudPage = lazy(() => import("@/pages/landing/TilbudPage"));
const VitenskapPage = lazy(() => import("@/pages/landing/VitenskapPage"));
const VGArtikelPage = lazy(() => import("@/pages/landing/VGArtikelPage"));
const VGVideoPage = lazy(() => import("@/pages/landing/VGVideoPage"));
const DynamicCampaignPage = lazy(() => import("@/pages/landing/DynamicCampaignPage"));
const FilmPage = lazy(() => import("@/pages/landing/FilmPage"));
const ErfaringerPage = lazy(() => import("@/pages/erfaringer"));
const VideoomtalePage = lazy(() => import("@/pages/videoomtale"));
const VilkarProduktomtalerPage = lazy(() => import("@/pages/vilkar-produktomtaler"));
import AdminDashboard from "@/pages/admin/index";
const AdminPage = lazy(() => import("@/pages/admin/Page"));
const ArticleHub = lazy(() => import("@/pages/admin/ArticleHub"));
const BlueprintEditor = lazy(() => import("@/pages/admin/BlueprintEditor"));
const RapportPage = lazy(() => import("@/pages/RapportPage"));
const PortalApp = lazy(() => import("@/pages/portal/PortalApp"));
const PartnerPortal = lazy(() => import("@/pages/partner/PartnerPortal"));
const AnmeldelsePage = lazy(() => import("@/pages/anmeldelse"));

function PageLoader() {
  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-5">
      <div className="relative w-14 h-14">
        <div className="absolute inset-0 rounded-full border-2 border-primary/20" />
        <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-primary border-r-primary/40 animate-spin" />
      </div>
      <p className="font-serif text-primary/70 tracking-widest text-sm uppercase">Royal Tan</p>
    </div>
  );
}

function AdminLoader() {
  return (
    <div className="min-h-screen bg-stone-100 flex flex-col items-center justify-center gap-4">
      <div className="relative w-10 h-10">
        <div className="absolute inset-0 rounded-full border-2 border-stone-200" />
        <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-stone-500 animate-spin" />
      </div>
      <p className="text-stone-400 text-sm tracking-wider">Laster MatrixCORE...</p>
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class PublicErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Public page error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-background flex items-center justify-center" data-testid="public-error">
          <div className="text-center p-8 max-w-md">
            <h2 className="text-xl font-serif text-primary mb-2">Noe gikk galt</h2>
            <p className="text-muted-foreground text-sm mb-6">Beklager, det oppstod en uventet feil. Vennligst prøv å laste siden på nytt.</p>
            <button
              onClick={() => { this.setState({ hasError: false, error: null }); window.location.reload(); }}
              className="px-6 py-2.5 bg-primary text-primary-foreground rounded hover:opacity-90 transition-opacity font-medium"
              data-testid="button-public-retry"
            >
              Prøv igjen
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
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
      return (
        <div className="min-h-screen bg-stone-100 flex items-center justify-center" data-testid="admin-error">
          <div className="text-center p-8">
            <p className="text-red-600 font-medium mb-2">Noe gikk galt ved lasting av admin</p>
            <p className="text-stone-500 text-sm mb-4">{this.state.error?.message}</p>
            <button
              onClick={() => { this.setState({ hasError: false, error: null }); window.location.reload(); }}
              className="px-4 py-2 bg-[#D4AF37] text-black rounded hover:bg-[#C4A030] transition-colors"
              data-testid="button-admin-retry"
            >
              Prøv igjen
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ScrollToTop() {
  const [location] = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location]);
  return null;
}

const STATIC_ROUTES = [
  "/",
  "/slik-fungerer-det",
  "/virkestoffer",
  "/teknologi",
  "/support",
  "/historier",
  "/historier/marianne",
  "/historier/lene",
  "/logos",
  "/admin",
  "/admin/dashboard",
  "/admin/salg",
  "/admin/innhold",
  "/admin/markedsforing",
  "/admin/analyse",
  "/admin/innsikt",
  "/admin/system",
  "/admin/ordre",
  "/admin/produksjon",
  "/admin/kampanjer",
  "/admin/nyhetsbrev",
  "/admin/ytelse",
  "/admin/anmeldelser",
  "/admin/drift",
  "/admin/markedsforing/drift",
  "/admin/markedsforing/kampanjer",
  "/admin/seo",
  "/admin/innstillinger",
  "/admin/begreper",
  "/admin/content-review",
  "/admin/review",
  "/erfaringer",
  "/anmeldelse",
  "/videoomtale",
  "/vilkar-produktomtaler",
  "/maksimal-opptak",
  "/bestill",
  "/takk",
  "/vilkar",
  "/integritetspolicy",
  "/angrerett-retur",
  "/blogg",
  "/retarget",
  "/anmeldelse",
  "/videoomtale",
  "/vilkar-produktomtaler",
  "/lp/solklar",
  "/lp/naturlig-glod",
  "/lp/tilbud",
  "/lp/vitenskap",
  "/lp/vg-artikel",
  "/lp/vg-video",
  "/lp/film",
  "/rapport",
  "/partner",
];


function Router() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/slik-fungerer-det" component={SlikFungererDetPage} />
        <Route path="/virkestoffer" component={VirkestofferPage} />
        <Route path="/teknologi" component={TeknologiPage} />
        <Route path="/support" component={SupportPage} />
        <Route path="/historier" component={HistorierPage} />
        <Route path="/historier/marianne" component={CaseStudyPage} />
        <Route path="/historier/lene" component={StoryLenePage} />
        <Route path="/anmeldelse/:token" component={AnmeldelsePage} />
        <Route path="/erfaringer" component={ErfaringerPage} />
        <Route path="/videoomtale" component={VideoomtalePage} />
        <Route path="/vilkar-produktomtaler" component={VilkarProduktomtalerPage} />
        <Route path="/artikkel/:slug" component={ArtikkelPage} />
        <Route path="/kategori/:slug" component={KategoriPage} />
        <Route path="/logos" component={Logos} />
        <Route path="/admin/review/:articleId">
          {(params) => (
            <AdminErrorBoundary>
              <Suspense fallback={<AdminLoader />}>
                <AdminDashboard initialTab="content-review" initialReviewArticleId={params.articleId} />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/innhold/:articleId">
          {(params) => (
            <AdminErrorBoundary>
              <Suspense fallback={<AdminLoader />}>
                <ArticleHub />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/blueprint/:planItemId">
          {(params) => (
            <AdminErrorBoundary>
              <Suspense fallback={<AdminLoader />}>
                <BlueprintEditor />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/markedsforing/kampanjer/:id">
          {(params) => (
            <AdminErrorBoundary>
              <Suspense fallback={<AdminLoader />}>
                <AdminDashboard initialTab="markedsforing" initialCampaignHubId={params.id} />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/markedsforing/drift">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<AdminLoader />}>
                <AdminDashboard initialTab="markedsforing" initialDriftView />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/salg/kunder/:id">
          {(params) => (
            <AdminErrorBoundary>
              <Suspense fallback={<AdminLoader />}>
                <AdminDashboard initialTab="kunder" initialCustomerHubId={params.id} />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/p/:component">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<AdminLoader />}>
                <AdminPage />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin/:tab">
          {(params) => (
            <AdminErrorBoundary>
              <Suspense fallback={<AdminLoader />}>
                <AdminDashboard initialTab={params.tab} />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/admin">
          {() => (
            <AdminErrorBoundary>
              <Suspense fallback={<AdminLoader />}>
                <AdminDashboard />
              </Suspense>
            </AdminErrorBoundary>
          )}
        </Route>
        <Route path="/maksimal-opptak" component={MaksimalOpptakPage} />
        <Route path="/bestill" component={BestillPage} />
        <Route path="/takk" component={TakkPage} />
        <Route path="/vilkar" component={VilkarPage} />
        <Route path="/integritetspolicy" component={IntegritetspolicyPage} />
        <Route path="/angrerett-retur" component={AngrerettReturPage} />
        <Route path="/retarget" component={RetargetPage} />
        <Route path="/lp/solklar" component={SolklarPage} />
        <Route path="/lp/naturlig-glod" component={NaturligGlodPage} />
        <Route path="/lp/tilbud" component={TilbudPage} />
        <Route path="/lp/vitenskap" component={VitenskapPage} />
        <Route path="/lp/vg-artikel" component={VGArtikelPage} />
        <Route path="/lp/vg-video" component={VGVideoPage} />
        <Route path="/lp/film" component={FilmPage} />
        <Route path="/lp/:slug" component={DynamicCampaignPage} />
        <Route path="/partner/:section*" component={PartnerPortal} />
        <Route path="/partner" component={PartnerPortal} />
        <Route path="/app/:rest*" component={PortalApp} />
        <Route path="/app" component={PortalApp} />
        <Route path="/blogg" component={BlogPage} />
        <Route path="/rapport/:token" component={RapportPage} />
        <Route path="/blogg/:slug">
          {() => <ArticlePage />}
        </Route>
        <Route path="/:slug">
          {(params) => {
            if (STATIC_ROUTES.includes(`/${params.slug}`)) {
              return <NotFound />;
            }
            return <DynamicRoute slug={params.slug} />;
          }}
        </Route>
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function DynamicRoute({ slug }: { slug: string }) {
  const { data: articleCheck, isLoading: articleLoading } = useQuery({
    queryKey: ["article-exists", slug],
    queryFn: async () => {
      const res = await fetch(`/api/articles/exists/${slug}`);
      if (!res.ok) return { exists: false };
      return res.json();
    },
    retry: false,
    staleTime: 60_000,
  });
  const { data: categoryCheck, isLoading: categoryLoading } = useQuery({
    queryKey: ["category-exists", slug],
    queryFn: async () => {
      const res = await fetch(`/api/categories/exists/${slug}`);
      if (!res.ok) return { exists: false };
      return res.json();
    },
    retry: false,
    staleTime: 60_000,
  });

  if (articleLoading || categoryLoading) {
    return <PageLoader />;
  }

  if (articleCheck?.exists) {
    return <ArticlePage />;
  }

  if (categoryCheck?.exists) {
    return <CategoryPage />;
  }

  return <NotFound />;
}

function AnalyticsWrapper({ children }: { children: React.ReactNode }) {
  useAnalytics();
  useUtmCapture();
  useEnhancedTracking();
  return <>{children}</>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <VisitorScoreProvider>
          <ScrollToTop />
          <Toaster />
          <PublicErrorBoundary>
            <AnalyticsWrapper>
              <Router />
              <ExitIntentChat />
            </AnalyticsWrapper>
          </PublicErrorBoundary>
        </VisitorScoreProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
