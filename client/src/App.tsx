import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useEffect, Suspense, lazy } from "react";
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
const AdminDashboard = lazy(() => import("@/pages/admin/index"));

function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-pulse text-stone-500">Laster...</div>
    </div>
  );
}

function AdminLoader() {
  return (
    <div className="min-h-screen bg-stone-100 flex items-center justify-center">
      <div className="animate-pulse text-stone-400">Laster admin...</div>
    </div>
  );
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
  "/admin/ordre",
  "/admin/innhold",
  "/admin/produksjon",
  "/admin/markedsforing",
  "/admin/kampanjer",
  "/admin/nyhetsbrev",
  "/admin/ytelse",
  "/admin/analyse",
  "/admin/anmeldelser",
  "/admin/drift",
  "/admin/seo",
  "/admin/innstillinger",
  "/admin/content-review",
  "/admin/review",
  "/maksimal-opptak",
  "/bestill",
  "/takk",
  "/vilkar",
  "/integritetspolicy",
  "/angrerett-retur",
  "/blogg",
  "/retarget",
  "/lp/solklar",
  "/lp/naturlig-glod",
  "/lp/tilbud",
  "/lp/vitenskap",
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
        <Route path="/artikkel/:slug" component={ArtikkelPage} />
        <Route path="/kategori/:slug" component={KategoriPage} />
        <Route path="/logos" component={Logos} />
        <Route path="/admin/review/:articleId">
          {(params) => (
            <Suspense fallback={<AdminLoader />}>
              <AdminDashboard initialTab="content-review" initialReviewArticleId={params.articleId} />
            </Suspense>
          )}
        </Route>
        <Route path="/admin/:tab">
          {(params) => (
            <Suspense fallback={<AdminLoader />}>
              <AdminDashboard initialTab={params.tab} />
            </Suspense>
          )}
        </Route>
        <Route path="/admin" component={() => (
          <Suspense fallback={<AdminLoader />}>
            <AdminDashboard />
          </Suspense>
        )} />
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
        <Route path="/blogg" component={BlogPage} />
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
          <AnalyticsWrapper>
            <Router />
            <ExitIntentChat />
          </AnalyticsWrapper>
        </VisitorScoreProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
