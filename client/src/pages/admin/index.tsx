import { useState, useEffect, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AdminDataProvider } from "@/contexts/AdminDataContext";
import { 
  LayoutDashboard, 
  ShoppingCart,
  FileText,
  Target,
  TrendingUp,
  Cpu,
  LogOut,
  ChevronDown,
  Menu,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import AdminLogin from "./login";
import { ArticleStudio } from "./ArticleStudio";
import { DashboardTab } from "@/components/admin/DashboardTab";
import { SalgSeksjon } from "@/components/admin/SalgSeksjon";
import { InnholdSeksjon } from "@/components/admin/InnholdSeksjon";
import { MarkedsforingSeksjon } from "@/components/admin/MarkedsforingSeksjon";
import { AnalyseSeksjon } from "@/components/admin/AnalyseSeksjon";
import { SystemSeksjon } from "@/components/admin/SystemSeksjon";
import { ContentReviewPage } from "@/components/admin/ContentReviewPage";
import { CommandChat } from "@/components/admin/CommandChat";
import { apiRequest } from "@/lib/admin-utils";

interface Article {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  keywords?: string | null;
  status: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt?: string;
  views: number;
  categoryId: string | null;
  authorId?: string | null;
  ctaHeadline?: string | null;
  ctaSubheadline?: string | null;
  ctaCallToAction?: string | null;
  featuredImageUrl?: string | null;
  featuredImageAlt?: string | null;
}

type ActiveTab = 
  | "dashboard"
  | "salg"
  | "innhold"
  | "markedsforing"
  | "analyse"
  | "system"
  | "content-review";

const VALID_TABS: ActiveTab[] = [
  "dashboard", "salg", "innhold", "markedsforing", "analyse", "system", "content-review"
];

function resolveInitialTab(initialTab?: string, initialReviewArticleId?: string): ActiveTab {
  if (initialReviewArticleId) return "content-review";
  if (!initialTab) return "dashboard";

  const legacyMap: Record<string, ActiveTab> = {
    dashboard: "dashboard",
    ordre: "salg",
    orders: "salg",
    salg: "salg",
    kunder: "salg",
    customers: "salg",
    svindel: "salg",
    fraud: "salg",
    utm: "salg",
    attribution: "salg",
    innhold: "innhold",
    articles: "innhold",
    produksjon: "innhold",
    pipeline: "innhold",
    generate: "innhold",
    seo: "innhold",
    calendar: "innhold",
    pages: "innhold",
    markedsforing: "markedsforing",
    marketing: "markedsforing",
    kampanjer: "markedsforing",
    kampanjebygger: "markedsforing",
    "marketing-center": "markedsforing",
    senter: "markedsforing",
    "ads-manager": "markedsforing",
    annonsestudio: "markedsforing",
    "ab-testing": "markedsforing",
    audiences: "markedsforing",
    malgrupper: "markedsforing",
    newsletter: "markedsforing",
    nyhetsbrev: "markedsforing",
    ytelse: "analyse",
    "content-analytics": "analyse",
    "content-budget": "analyse",
    analyse: "analyse",
    analytics: "analyse",
    "advanced-analytics": "analyse",
    avansert: "analyse",
    besokere: "analyse",
    visitors: "analyse",
    sporing: "analyse",
    tracking: "analyse",
    anmeldelser: "analyse",
    reviews: "analyse",
    drift: "system",
    woocommerce: "system",
    innstillinger: "system",
    settings: "system",
    media: "system",
    redirects: "system",
    integrations: "system",
    users: "system",
    brukere: "system",
    aktivitetslogg: "system",
    system: "system",
    "content-review": "content-review",
  };

  return legacyMap[initialTab] ?? "dashboard";
}

function resolveSubSection(initialTab?: string): string | null {
  if (!initialTab) return null;
  const subMap: Record<string, string> = {
    ordre: "ordre",
    orders: "ordre",
    kunder: "kunder",
    customers: "kunder",
    svindel: "svindel",
    fraud: "svindel",
    utm: "utm",
    attribution: "utm",
    produksjon: "produksjon",
    pipeline: "produksjon",
    generate: "produksjon",
    seo: "seo",
    calendar: "kalender",
    pages: "sider",
    kampanjer: "kampanjer",
    kampanjebygger: "kampanjer",
    "marketing-center": "kampanjer",
    senter: "kampanjer",
    "ads-manager": "annonsestudio",
    annonsestudio: "annonsestudio",
    "ab-testing": "ab-testing",
    audiences: "malgrupper",
    malgrupper: "malgrupper",
    nyhetsbrev: "nyhetsbrev",
    newsletter: "nyhetsbrev",
    ytelse: "innholdsytelse",
    "content-analytics": "innholdsytelse",
    "content-budget": "innholdsytelse",
    anmeldelser: "anmeldelser",
    reviews: "anmeldelser",
    besokere: "besokere",
    visitors: "besokere",
    sporing: "sporing",
    tracking: "sporing",
    avansert: "trafikk",
    "advanced-analytics": "trafikk",
    drift: "drift",
    woocommerce: "drift",
    innstillinger: "innstillinger",
    settings: "innstillinger",
    media: "innstillinger",
    redirects: "innstillinger",
    integrations: "innstillinger",
    users: "innstillinger",
    brukere: "innstillinger",
    aktivitetslogg: "innstillinger",
  };
  return subMap[initialTab] ?? null;
}

export default function AdminDashboard({ initialTab, initialReviewArticleId }: { initialTab?: string; initialReviewArticleId?: string } = {}) {
  const [activeTab, setActiveTabState] = useState<ActiveTab>(resolveInitialTab(initialTab, initialReviewArticleId));
  const [showArticleStudio, setShowArticleStudio] = useState(false);
  const [studioArticle, setStudioArticle] = useState<Article | null>(null);
  const [reviewArticleId, setReviewArticleId] = useState<string | null>(initialReviewArticleId || null);
  const [selectedArticleIds, setSelectedArticleIds] = useState<Set<string>>(new Set());
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [location, setLocation] = useLocation();
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tabFilter, setTabFilter] = useState<{ search?: string; prefillSegment?: any } | null>(null);
  const [subSection, setSubSection] = useState<string | null>(resolveSubSection(initialTab));

  const setActiveTab = useCallback((tab: ActiveTab) => {
    setActiveTabState(tab);
    const urlPath = tab === "dashboard" ? "/admin" : `/admin/${tab}`;
    setLocation(urlPath, { replace: false });
  }, [setLocation]);

  useEffect(() => {
    const resolved = resolveInitialTab(initialTab, initialReviewArticleId);
    if (resolved !== activeTab) {
      setActiveTabState(resolved);
    }
    const sub = resolveSubSection(initialTab);
    setSubSection(sub);
  }, [initialTab, initialReviewArticleId]);
  
  const queryClient = useQueryClient();
  const isSuperAdmin = userRole === "superadmin";

  useEffect(() => {
    fetch("/api/admin/session")
      .then(res => res.json())
      .then(data => {
        setIsAuthenticated(data.isAdmin);
        setUserRole(data.role || null);
      })
      .catch(() => setIsAuthenticated(false));
  }, []);

  useEffect(() => {
    setSelectedArticleIds(new Set());
  }, [activeTab]);

  const handleLogout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    setIsAuthenticated(false);
    setLocation("/admin");
  };

  const { data: articles } = useQuery<Article[]>({
    queryKey: ["articles"],
    queryFn: () => apiRequest<Article[]>("/api/articles"),
    enabled: isAuthenticated === true,
  });

  const toggleGroup = useCallback((label: string) => {
    setCollapsedGroups(prev => ({ ...prev, [label]: !prev[label] }));
  }, []);

  const { data: badgeCounts } = useQuery({
    queryKey: ["admin-badge-counts"],
    queryFn: async () => {
      const res = await fetch("/api/admin/badge-counts", { credentials: "include" });
      if (!res.ok) return {};
      return res.json();
    },
    refetchInterval: 60000,
    enabled: isAuthenticated === true,
  });

  const handleNavigate = useCallback((tab: string, filter?: any) => {
    const tabMap: Record<string, ActiveTab> = {
      dashboard: "dashboard",
      orders: "salg",
      ordre: "salg",
      customers: "salg",
      kunder: "salg",
      salg: "salg",
      svindel: "salg",
      fraud: "salg",
      utm: "salg",
      attribution: "salg",
      articles: "innhold",
      innhold: "innhold",
      calendar: "innhold",
      pages: "innhold",
      pipeline: "innhold",
      produksjon: "innhold",
      generate: "innhold",
      seo: "innhold",
      marketing: "markedsforing",
      markedsforing: "markedsforing",
      "ads-manager": "markedsforing",
      kampanjer: "markedsforing",
      kampanjebygger: "markedsforing",
      "marketing-center": "markedsforing",
      senter: "markedsforing",
      "ab-testing": "markedsforing",
      audiences: "markedsforing",
      malgrupper: "markedsforing",
      newsletter: "markedsforing",
      nyhetsbrev: "markedsforing",
      annonsestudio: "markedsforing",
      "content-analytics": "analyse",
      "content-budget": "analyse",
      ytelse: "analyse",
      analytics: "analyse",
      "advanced-analytics": "analyse",
      avansert: "analyse",
      tracking: "analyse",
      sporing: "analyse",
      visitors: "analyse",
      besokere: "analyse",
      analyse: "analyse",
      reviews: "analyse",
      anmeldelser: "analyse",
      woocommerce: "system",
      drift: "system",
      media: "system",
      redirects: "system",
      integrations: "system",
      users: "system",
      brukere: "system",
      aktivitetslogg: "system",
      innstillinger: "system",
      settings: "system",
      system: "system",
    };

    const subSectionMap: Record<string, string> = {
      customers: "kunder",
      kunder: "kunder",
      orders: "ordre",
      ordre: "ordre",
      visitors: "besokere",
      besokere: "besokere",
      tracking: "sporing",
      sporing: "sporing",
      avansert: "trafikk",
      "advanced-analytics": "trafikk",
      fraud: "svindel",
      svindel: "svindel",
      utm: "utm",
      attribution: "utm",
      "content-budget": "innholdsytelse",
      "content-analytics": "innholdsytelse",
      ytelse: "innholdsytelse",
      "ads-manager": "annonsestudio",
      kampanjer: "kampanjer",
      kampanjebygger: "kampanjer",
      annonsestudio: "annonsestudio",
      "marketing-center": "kampanjer",
      senter: "kampanjer",
      "ab-testing": "ab-testing",
      audiences: "malgrupper",
      malgrupper: "malgrupper",
      reviews: "anmeldelser",
      anmeldelser: "anmeldelser",
      nyhetsbrev: "nyhetsbrev",
      newsletter: "nyhetsbrev",
      pipeline: "produksjon",
      produksjon: "produksjon",
      generate: "produksjon",
      seo: "seo",
      calendar: "kalender",
      pages: "sider",
      drift: "drift",
      woocommerce: "drift",
      innstillinger: "innstillinger",
      settings: "innstillinger",
      media: "innstillinger",
      redirects: "innstillinger",
      integrations: "innstillinger",
      users: "innstillinger",
      brukere: "innstillinger",
      aktivitetslogg: "innstillinger",
    };

    const mapped = tabMap[tab] || "dashboard";
    setActiveTab(mapped);
    setTabFilter(filter || null);
    setSubSection(subSectionMap[tab] || null);
  }, [setActiveTab]);

  const menuGroups: { label: string; items: { id: ActiveTab; label: string; icon: any; badge?: string }[] }[] = [
    {
      label: "NAVIGASJON",
      items: [
        { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
        { id: "salg", label: "Salg", icon: ShoppingCart, badge: "orders" },
        { id: "innhold", label: "Innhold", icon: FileText },
        { id: "markedsforing", label: "Markedsføring", icon: Target },
        { id: "analyse", label: "Analyse", icon: TrendingUp },
        { id: "system", label: "System", icon: Cpu, badge: "fraud" },
      ]
    },
  ];

  if (isAuthenticated === null) {
    return (
      <div className="min-h-screen bg-[#1C1C1C] flex items-center justify-center">
        <div className="animate-pulse text-white">Laster...</div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AdminLogin onLogin={() => setIsAuthenticated(true)} />;
  }

  if (showArticleStudio) {
    return (
      <ArticleStudio 
        article={studioArticle}
        onClose={() => {
          setShowArticleStudio(false);
          setStudioArticle(null);
        }}
        onSave={() => {
          setShowArticleStudio(false);
          setStudioArticle(null);
          queryClient.invalidateQueries({ queryKey: ["articles"] });
        }}
      />
    );
  }

  return (
    <AdminDataProvider>
    <div className="admin-panel min-h-screen bg-stone-100 font-sans">
      <div className="flex">
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="fixed top-4 left-4 z-50 lg:hidden bg-[#1C1C1C] text-white p-2 rounded-lg shadow-lg"
          data-testid="button-mobile-menu"
        >
          <Menu size={20} />
        </button>

        {mobileMenuOpen && (
          <div 
            className="fixed inset-0 bg-black/50 z-30 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        <aside className={`w-64 bg-[#1C1C1C] h-screen fixed flex flex-col overflow-hidden z-40 transition-transform duration-200 ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}>
          <div className="p-5 pb-3 border-b border-white/5">
            <Link href="/">
              <h1 className="text-lg font-serif text-white flex items-center gap-2">
                <span className="text-[#D4AF37]">Royal Tan</span> 
                <span className="text-xs font-sans text-stone-500 bg-white/5 px-1.5 py-0.5 rounded">MatrixCORE</span>
              </h1>
            </Link>
          </div>
          
          <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-1" style={{ scrollbarWidth: 'thin', scrollbarColor: '#444 transparent' }}>
            {menuGroups.map((group) => {
              const isCollapsed = collapsedGroups[group.label] ?? false;
              const hasActiveItem = group.items.some(item => item.id === activeTab);
              return (
                <div key={group.label}>
                  <button
                    onClick={() => toggleGroup(group.label)}
                    className="w-full flex items-center justify-between px-3 py-2 text-[10px] font-semibold text-stone-500 uppercase tracking-widest hover:text-stone-400 transition-colors"
                    data-testid={`button-group-${group.label}`}
                  >
                    <span className="flex items-center gap-2">
                      {group.label}
                      {hasActiveItem && isCollapsed && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />
                      )}
                    </span>
                    <ChevronDown size={12} className={`transition-transform duration-200 ${isCollapsed ? '-rotate-90' : ''}`} />
                  </button>
                  {!isCollapsed && (
                    <div className="space-y-0.5 mb-2">
                      {group.items.map(tab => {
                        const badgeCount = tab.badge && badgeCounts ? (badgeCounts as Record<string, number>)[tab.badge] : undefined;
                        return (
                          <button
                            key={tab.id}
                            onClick={() => { setActiveTab(tab.id); setTabFilter(null); setSubSection(null); setMobileMenuOpen(false); }}
                            className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm text-left transition-all ${
                              activeTab === tab.id 
                                ? "bg-[#D4AF37]/15 text-[#D4AF37] font-medium border-l-2 border-[#D4AF37]" 
                                : "text-stone-500 hover:text-white hover:bg-white/5"
                            }`}
                            data-testid={`button-tab-${tab.id}`}
                          >
                            <tab.icon size={16} className={activeTab === tab.id ? 'text-[#D4AF37]' : ''} />
                            <span className="flex-1">{tab.label}</span>
                            {badgeCount !== undefined && badgeCount > 0 && (
                              <span className="min-w-[20px] h-5 flex items-center justify-center text-[10px] font-bold bg-red-500 text-white rounded-full px-1.5">
                                {badgeCount > 99 ? '99+' : badgeCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
          
          <div className="p-3 border-t border-white/5">
            <button
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm text-left text-stone-500 hover:text-red-400 hover:bg-red-500/5 transition-all"
              data-testid="button-logout"
            >
              <LogOut size={16} />
              Logg ut
            </button>
          </div>
        </aside>

        <main className="lg:ml-64 flex-1 p-4 lg:p-8 pt-16 lg:pt-8">
          {activeTab === "dashboard" && (
            <DashboardTab onNavigate={(tab, filter) => handleNavigate(tab, filter)} onReviewArticle={(articleId) => { setReviewArticleId(articleId); setActiveTab("content-review"); }} />
          )}

          {activeTab === "salg" && (
            <SalgSeksjon
              initialSection={subSection || undefined}
              initialSearch={tabFilter?.search}
              onNavigate={(tab, filter) => handleNavigate(tab, filter)}
            />
          )}

          {activeTab === "innhold" && (
            <InnholdSeksjon
              initialSection={subSection || undefined}
              articles={articles}
              selectedArticleIds={selectedArticleIds}
              setSelectedArticleIds={setSelectedArticleIds}
              onEditArticle={(article) => {
                setStudioArticle(article);
                setShowArticleStudio(true);
              }}
              onNewArticle={() => {
                setStudioArticle(null);
                setShowArticleStudio(true);
              }}
              onReviewArticle={(articleId) => {
                setReviewArticleId(articleId);
                setActiveTab("content-review");
              }}
            />
          )}

          {activeTab === "markedsforing" && (
            <MarkedsforingSeksjon
              initialSection={subSection || undefined}
              prefillSegment={tabFilter?.prefillSegment}
            />
          )}

          {activeTab === "analyse" && (
            <AnalyseSeksjon
              initialSection={subSection || undefined}
              initialSearch={tabFilter?.search}
            />
          )}

          {activeTab === "system" && (
            <SystemSeksjon
              initialSection={subSection || undefined}
              isSuperAdmin={isSuperAdmin}
              onNavigate={(tab, filter) => handleNavigate(tab, filter)}
            />
          )}

          {activeTab === "content-review" && reviewArticleId && (
            <ContentReviewPage
              articleId={reviewArticleId}
              onBack={() => { setReviewArticleId(null); setActiveTab("innhold"); }}
            />
          )}
        </main>
      </div>

      <CommandChat activeTab={activeTab} expandedView={subSection} onNavigate={handleNavigate} />
    </div>
    </AdminDataProvider>
  );
}
