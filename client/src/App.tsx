import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useEffect, Suspense, lazy } from "react";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";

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
const AdminDashboard = lazy(() => import("@/pages/admin/index"));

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
  "/maksimal-opptak",
  "/bestill",
  "/takk",
  "/vilkar",
  "/integritetspolicy",
  "/angrerett-retur",
];

function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6]">
      <div className="flex flex-col items-center gap-3">
        <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
        <span className="text-stone-500 text-sm">Laster...</span>
      </div>
    </div>
  );
}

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
        <Route path="/admin" component={AdminDashboard} />
        <Route path="/maksimal-opptak" component={MaksimalOpptakPage} />
        <Route path="/bestill" component={BestillPage} />
        <Route path="/takk" component={TakkPage} />
        <Route path="/vilkar" component={VilkarPage} />
        <Route path="/integritetspolicy" component={IntegritetspolicyPage} />
        <Route path="/angrerett-retur" component={AngrerettReturPage} />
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
  return <ArticleOrCategoryPage slug={slug} />;
}

function ArticleOrCategoryPage({ slug }: { slug: string }) {
  const { data: articleCheck, isLoading: articleLoading } = useArticleExists(slug);
  const { data: categoryCheck, isLoading: categoryLoading } = useCategoryExists(slug);
  
  if (articleLoading || categoryLoading) {
    return <LoadingPage />;
  }
  
  if (articleCheck?.exists) {
    return <ArticlePage />;
  }
  
  if (categoryCheck?.exists) {
    return <CategoryPage />;
  }
  
  return <NotFound />;
}

function LoadingPage() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-pulse text-stone-500">Laster...</div>
    </div>
  );
}

import { useQuery } from "@tanstack/react-query";
import { useAnalytics } from "@/hooks/useAnalytics";

function AnalyticsWrapper({ children }: { children: React.ReactNode }) {
  useAnalytics();
  useUtmCapture();
  return <>{children}</>;
}

function useArticleExists(slug: string) {
  return useQuery({
    queryKey: ["article-exists", slug],
    queryFn: async () => {
      const res = await fetch(`/api/articles/exists/${slug}`);
      if (!res.ok) return { exists: false };
      return res.json();
    },
    retry: false,
  });
}

function useCategoryExists(slug: string) {
  return useQuery({
    queryKey: ["category-exists", slug],
    queryFn: async () => {
      const res = await fetch(`/api/categories/exists/${slug}`);
      if (!res.ok) return { exists: false };
      return res.json();
    },
    retry: false,
  });
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ScrollToTop />
        <Toaster />
        <AnalyticsWrapper>
          <Router />
        </AnalyticsWrapper>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
