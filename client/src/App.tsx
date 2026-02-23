import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useEffect, Suspense, lazy } from "react";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { useEnhancedTracking } from "@/hooks/useEnhancedTracking";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import SupportPage from "@/pages/support";
import HistorierPage from "@/pages/historier";
import ArtikkelPage from "@/pages/artikkel";
import KategoriPage from "@/pages/kategori";
import CaseStudyPage from "@/pages/case-study";
import StoryLenePage from "@/pages/story-lene";
import Logos from "@/pages/logos";
import ArticlePage from "@/pages/article";
import CategoryPage from "@/pages/category";
import VilkarPage from "@/pages/vilkar";
import IntegritetspolicyPage from "@/pages/integritetspolicy";
import AngrerettReturPage from "@/pages/angrerett-retur";
import TeknologiPage from "@/pages/teknologi";
import VirkestofferPage from "@/pages/virkestoffer";
import SlikFungererDetPage from "@/pages/slik-fungerer-det";
import BestillPage from "@/pages/bestill";
import MaksimalOpptakPage from "@/pages/maksimal-opptak";
import TakkPage from "@/pages/takk";
import BlogPage from "@/pages/blogg";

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
  "/admin/review",
  "/maksimal-opptak",
  "/bestill",
  "/takk",
  "/vilkar",
  "/integritetspolicy",
  "/angrerett-retur",
  "/blogg",
];

function Router() {
  return (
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
      <Route path="/admin">
        <Suspense fallback={<div className="min-h-screen bg-stone-100 flex items-center justify-center"><div className="animate-pulse text-stone-400">Laster admin...</div></div>}>
          <AdminDashboard />
        </Suspense>
      </Route>
      <Route path="/admin/review/:articleId">
        {(params) => (
          <Suspense fallback={<div className="min-h-screen bg-stone-100 flex items-center justify-center"><div className="animate-pulse text-stone-400">Laster admin...</div></div>}>
            <AdminReviewRoute articleId={params.articleId} />
          </Suspense>
        )}
      </Route>
      <Route path="/maksimal-opptak" component={MaksimalOpptakPage} />
      <Route path="/bestill" component={BestillPage} />
      <Route path="/takk" component={TakkPage} />
      <Route path="/vilkar" component={VilkarPage} />
      <Route path="/integritetspolicy" component={IntegritetspolicyPage} />
      <Route path="/angrerett-retur" component={AngrerettReturPage} />
      <Route path="/blogg" component={BlogPage} />
      <Route path="/blogg/:slug">
        {(params) => <ArticleBlogRoute slug={params.slug} />}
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
  );
}

function AdminReviewRoute({ articleId }: { articleId: string }) {
  const AdminDashboardComponent = lazy(() => import("@/pages/admin/index"));
  return (
    <Suspense fallback={<div className="min-h-screen bg-stone-100 flex items-center justify-center"><div className="animate-pulse text-stone-400">Laster...</div></div>}>
      <AdminDashboardComponent initialReviewArticleId={articleId} />
    </Suspense>
  );
}

function ArticleBlogRoute({ slug }: { slug: string }) {
  return <ArticlePage />;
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
  useEnhancedTracking();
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
