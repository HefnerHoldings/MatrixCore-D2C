import { useState, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { 
  LayoutDashboard, 
  FileText, 
  Sparkles, 
  Tag, 
  Plus,
  Eye,
  Clock,
  CheckCircle,
  Edit,
  Trash2,
  Search,
  LogOut,
  BarChart3,
  Users,
  FileCode,
  ExternalLink,
  ShoppingCart,
  Mail,
  AlertTriangle,
  Target,
  Zap,
  Image,
  ChevronDown,
  Menu,
  Fingerprint,
  FileStack,
  Key,
  Webhook,
  Star,
  FlaskConical,
  Megaphone,
  TrendingUp,
  UsersRound,
  CalendarDays,
  PieChart,
  Wallet,
  SplitSquareVertical,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link, useLocation } from "wouter";
import AdminLogin from "./login";
import MediaLibrary from "@/components/MediaLibrary";
import { ArticleStudio } from "./ArticleStudio";
import { NewsletterTab } from "@/components/NewsletterTab";
import { TemplatesTab } from "@/components/TemplatesTab";
import { ContentCalendar } from "@/components/ContentCalendar";
import { IntegrationsTab } from "@/components/IntegrationsTab";
import { ReviewsTab } from "@/components/ReviewsTab";
import { ContentPipeline } from "@/components/ContentPipeline";
import { DashboardTab } from "@/components/admin/DashboardTab";
import { OrdersTab as EnhancedOrdersTab } from "@/components/admin/OrdersTab";
import { PagesTab as EnhancedPagesTab } from "@/components/admin/PagesTab";
import { ABTestingTab } from "@/components/admin/ABTestingTab";
import { CustomersTab } from "@/components/admin/CustomersTab";
import { FraudTab } from "@/components/admin/FraudTab";
import { WooCommerceTab } from "@/components/admin/WooCommerceTab";
import { TrackingTab } from "@/components/admin/TrackingTab";
import { VisitorsTab } from "@/components/admin/VisitorsTab";
import { MarketingTab } from "@/components/admin/MarketingTab";
import { SchedulesTab } from "@/components/admin/SchedulesTab";
import { RedirectsTab } from "@/components/admin/RedirectsTab";
import { UsersTab } from "@/components/admin/UsersTab";
import { CategoriesTab } from "@/components/admin/CategoriesTab";
import { AdvancedAnalyticsTab } from "@/components/admin/AdvancedAnalyticsTab";
import { AudiencesTab } from "@/components/admin/AudiencesTab";
import { ContentSettingsTab } from "@/components/admin/ContentSettingsTab";
import { ContentPlanTab } from "@/components/admin/ContentPlanTab";
import { ContentReviewPage } from "@/components/admin/ContentReviewPage";
import { ContentBudgetTab } from "@/components/admin/ContentBudgetTab";
import { AiMemoryTab } from "@/components/admin/AiMemoryTab";
import ContentAnalyticsTab from "@/components/admin/ContentAnalyticsTab";
import AdsManagerTab from "@/components/admin/AdsManagerTab";
import { MarketingCenterTab } from "@/components/admin/MarketingCenterTab";
import { apiRequest, getStatusBadgeClass, getStatusLabel } from "@/lib/admin-utils";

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

interface Stats {
  totalArticles: number;
  publishedArticles: number;
  draftArticles: number;
  scheduledArticles: number;
  totalViews: number;
}

type ActiveTab = "dashboard" | "articles" | "categories" | "analytics" | "pages" | "orders" | "media" | "schedules" | "redirects" | "newsletter" | "templates" | "calendar" | "integrations" | "reviews" | "users" | "pipeline" | "ab-testing" | "customers" | "fraud" | "woocommerce" | "tracking" | "visitors" | "marketing" | "advanced-analytics" | "audiences" | "content-settings" | "content-plans" | "content-budget" | "ai-memory" | "content-review" | "content-analytics" | "ads-manager" | "marketing-center";


export default function AdminDashboard({ initialReviewArticleId }: { initialReviewArticleId?: string } = {}) {
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialReviewArticleId ? "content-review" : "dashboard");
  const [showArticleStudio, setShowArticleStudio] = useState(false);
  const [studioArticle, setStudioArticle] = useState<Article | null>(null);
  const [reviewArticleId, setReviewArticleId] = useState<string | null>(initialReviewArticleId || null);
  const [selectedArticleIds, setSelectedArticleIds] = useState<Set<string>>(new Set());
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [, setLocation] = useLocation();
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  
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

  const deleteArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  const bulkPublishMutation = useMutation({
    mutationFn: (ids: string[]) => apiRequest("/api/articles/bulk/publish", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const bulkArchiveMutation = useMutation({
    mutationFn: (ids: string[]) => apiRequest("/api/articles/bulk/archive", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) => apiRequest("/api/articles/bulk/delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const publishArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}/publish`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  const generateCtaMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/ai/generate-cta/${id}`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
    },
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

  const menuGroups: { label: string; items: { id: ActiveTab; label: string; icon: any; badge?: string }[] }[] = [
    {
      label: "Oversikt",
      items: [
        { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
        { id: "calendar", label: "Kalender", icon: CalendarDays },
      ]
    },
    {
      label: "Innhold",
      items: [
        { id: "articles", label: "Artikler", icon: FileText },
        { id: "pages", label: "Sider", icon: FileCode },
        { id: "categories", label: "Kategorier", icon: Tag },
        { id: "media", label: "Media", icon: Image },
      ]
    },
    {
      label: "Produksjon",
      items: [
        { id: "pipeline", label: "Innholdsproduksjon", icon: Zap },
        { id: "content-plans", label: "Planer & Søkeord", icon: Search },
        { id: "content-settings", label: "Innstillinger", icon: FileStack },
        { id: "ai-memory", label: "AI-minne", icon: Sparkles },
        { id: "content-budget", label: "Budget & ROI", icon: Wallet },
        { id: "content-analytics", label: "Innholdsanalyse", icon: PieChart },
      ]
    },
    {
      label: "E-handel",
      items: [
        { id: "orders", label: "Ordre", icon: ShoppingCart, badge: "orders" },
        { id: "customers", label: "Kunder", icon: Users, badge: "customers" },
        { id: "woocommerce", label: "WooCommerce", icon: Webhook },
        { id: "fraud", label: "Svindel", icon: AlertTriangle, badge: "fraud" },
      ]
    },
    {
      label: "Markedsføring",
      items: [
        { id: "marketing", label: "Markedsføring", icon: Target },
        { id: "ads-manager", label: "Annonser", icon: Megaphone },
        { id: "marketing-center", label: "MarkedsføringsSenter", icon: FlaskConical },
        { id: "ab-testing", label: "A/B-testing", icon: SplitSquareVertical },
        { id: "newsletter", label: "Nyhetsbrev", icon: Mail },
        { id: "audiences", label: "Målgrupper", icon: UsersRound },
      ]
    },
    {
      label: "Analyse",
      items: [
        { id: "analytics", label: "Analytikk", icon: BarChart3 },
        { id: "advanced-analytics", label: "Avansert analyse", icon: TrendingUp },
        { id: "tracking", label: "UTM & Sporing", icon: Fingerprint },
        { id: "visitors", label: "Besøkerprofiler", icon: Eye },
        { id: "reviews", label: "Anmeldelser", icon: Star },
      ]
    },
    {
      label: "Innstillinger",
      items: [
        { id: "redirects", label: "Redirects", icon: ExternalLink },
        { id: "templates", label: "Maler", icon: FileStack },
        { id: "integrations", label: "Integrasjoner", icon: Key },
        ...(isSuperAdmin ? [{ id: "users" as const, label: "Brukere", icon: Users }] : []),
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
                <span className="text-xs font-sans text-stone-500 bg-white/5 px-1.5 py-0.5 rounded">Admin</span>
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
                    className="w-full flex items-center justify-between px-3 py-2 text-[10px] font-semibold text-stone-500 uppercase tracking-widest hover:text-stone-500 transition-colors"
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
                            onClick={() => { setActiveTab(tab.id); setMobileMenuOpen(false); }}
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
            <DashboardTab onNavigate={(tab) => setActiveTab(tab as ActiveTab)} />
          )}

          {activeTab === "articles" && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <div className="flex items-center justify-between mb-8">
                <h2 className="text-2xl font-serif text-[#1C1C1C]">Artikler</h2>
                <div className="flex gap-3">
                  <Button 
                    onClick={() => {
                      setStudioArticle(null);
                      setShowArticleStudio(true);
                    }}
                    className="flex items-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium px-4 py-2 shadow-sm"
                    data-testid="button-new-article"
                  >
                    <Plus size={18} />
                    Ny artikkel
                  </Button>
                  <Button 
                    onClick={() => setActiveTab("pipeline")}
                    variant="outline"
                    className="flex items-center gap-2 border-stone-300 text-stone-700 hover:bg-stone-100 font-medium px-4 py-2"
                    data-testid="button-ai-generate"
                  >
                    <Sparkles size={18} />
                    Innholdsproduksjon
                  </Button>
                </div>
              </div>

              {selectedArticleIds.size > 0 && (
                <div className="bg-stone-100 border-b border-stone-200 px-6 py-3 flex items-center gap-4">
                  <span className="text-sm text-stone-600">
                    {selectedArticleIds.size} artikkel(er) valgt
                  </span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => bulkPublishMutation.mutate(Array.from(selectedArticleIds))}
                      disabled={bulkPublishMutation.isPending}
                      className="flex items-center gap-1.5 bg-green-600 hover:bg-green-700 text-white font-medium"
                      data-testid="button-bulk-publish"
                    >
                      <CheckCircle className="h-4 w-4" />
                      Publiser
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => bulkArchiveMutation.mutate(Array.from(selectedArticleIds))}
                      disabled={bulkArchiveMutation.isPending}
                      className="flex items-center gap-1.5 border-stone-300 text-stone-700 hover:bg-stone-100 font-medium"
                      data-testid="button-bulk-archive"
                    >
                      <Clock className="h-4 w-4" />
                      Arkiver
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex items-center gap-1.5 border-red-300 text-red-600 hover:text-red-700 hover:bg-red-50 font-medium"
                      onClick={() => {
                        if (confirm(`Er du sikker på at du vil slette ${selectedArticleIds.size} artikkel(er)?`)) {
                          bulkDeleteMutation.mutate(Array.from(selectedArticleIds));
                        }
                      }}
                      disabled={bulkDeleteMutation.isPending}
                      data-testid="button-bulk-delete"
                    >
                      <Trash2 className="h-4 w-4" />
                      Slett
                    </Button>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-stone-500 hover:text-stone-700"
                    onClick={() => setSelectedArticleIds(new Set())}
                  >
                    Avbryt
                  </Button>
                </div>
              )}

              <div className="bg-white rounded-xl shadow-sm overflow-hidden">
                <table className="w-full">
                  <thead className="bg-stone-50 border-b border-stone-200">
                    <tr>
                      <th className="w-12 px-4 py-4">
                        <input
                          type="checkbox"
                          checked={(articles?.length ?? 0) > 0 && selectedArticleIds.size === (articles?.length ?? 0)}
                          onChange={(e) => {
                            if (e.target.checked && articles) {
                              setSelectedArticleIds(new Set(articles.map(a => a.id)));
                            } else {
                              setSelectedArticleIds(new Set());
                            }
                          }}
                          className="rounded border-stone-300"
                          data-testid="checkbox-select-all"
                        />
                      </th>
                      <th className="text-left px-6 py-4 text-sm font-medium text-stone-600">Tittel</th>
                      <th className="text-left px-6 py-4 text-sm font-medium text-stone-600">SEO</th>
                      <th className="text-left px-6 py-4 text-sm font-medium text-stone-600">Status</th>
                      <th className="text-left px-6 py-4 text-sm font-medium text-stone-600">Visninger</th>
                      <th className="text-left px-6 py-4 text-sm font-medium text-stone-600">Dato</th>
                      <th className="text-right px-6 py-4 text-sm font-medium text-stone-600">Handlinger</th>
                    </tr>
                  </thead>
                  <tbody>
                    {articles?.map(article => (
                      <tr key={article.id} className={`border-b border-stone-100 last:border-0 hover:bg-stone-50 ${selectedArticleIds.has(article.id) ? 'bg-blue-50' : ''}`}>
                        <td className="w-12 px-4 py-4">
                          <input
                            type="checkbox"
                            checked={selectedArticleIds.has(article.id)}
                            onChange={(e) => {
                              const newSet = new Set(selectedArticleIds);
                              if (e.target.checked) {
                                newSet.add(article.id);
                              } else {
                                newSet.delete(article.id);
                              }
                              setSelectedArticleIds(newSet);
                            }}
                            className="rounded border-stone-300"
                            data-testid={`checkbox-article-${article.id}`}
                          />
                        </td>
                        <td className="px-6 py-4">
                          <p className="font-medium text-[#1C1C1C]">{article.title}</p>
                          <p className="text-sm text-stone-500">/{article.slug}</p>
                        </td>
                        <td className="px-6 py-4">
                          {(() => {
                            let score = 0;
                            if (article.metaTitle && article.metaTitle.length >= 30) score += 25;
                            if (article.metaDescription && article.metaDescription.length >= 100) score += 25;
                            const kwCount = article.keywords ? article.keywords.split(",").filter(k => k.trim().length > 0).length : 0;
                            if (kwCount >= 3) score += 25;
                            if (article.content && article.content.length >= 1500) score += 25;
                            const color = score >= 75 ? "bg-green-100 text-green-700" : score >= 50 ? "bg-yellow-100 text-yellow-700" : "bg-red-100 text-red-700";
                            return (
                              <span className={`px-2 py-1 rounded text-xs font-medium ${color}`} data-testid={`text-seo-score-${article.id}`}>
                                {score}%
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-2 py-1 rounded text-xs font-medium ${getStatusBadgeClass(article.status)}`}>
                            {getStatusLabel(article.status)}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-stone-600">{article.views}</td>
                        <td className="px-6 py-4 text-stone-600">
                          {new Date(article.createdAt).toLocaleDateString("nb-NO")}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => {
                                setStudioArticle(article);
                                setShowArticleStudio(true);
                              }}
                              className="p-2 text-stone-500 hover:text-[#D4AF37] transition-colors"
                              title="Rediger artikkel"
                              data-testid={`button-edit-${article.id}`}
                            >
                              <Edit size={16} />
                            </button>
                            <button
                              onClick={() => {
                                setReviewArticleId(article.id);
                                setActiveTab("content-review");
                              }}
                              className="p-2 text-stone-500 hover:text-green-600 transition-colors"
                              title="Gjennomgang"
                              data-testid={`button-review-${article.id}`}
                            >
                              <CheckCircle size={16} />
                            </button>
                            <a 
                              href={`/${article.slug}`} 
                              target="_blank"
                              className="p-2 text-stone-500 hover:text-[#D4AF37] transition-colors"
                              data-testid={`button-view-${article.id}`}
                            >
                              <Eye size={16} />
                            </a>
                            <button
                              onClick={() => generateCtaMutation.mutate(article.id)}
                              disabled={generateCtaMutation.isPending}
                              className="p-2 text-stone-500 hover:text-[#D4AF37] transition-colors disabled:opacity-50"
                              title={article.ctaHeadline ? "Regenerer oppfordring" : "Generer oppfordring"}
                              data-testid={`button-cta-${article.id}`}
                            >
                              <Sparkles size={16} className={article.ctaHeadline ? "text-[#D4AF37]" : ""} />
                            </button>
                            {article.status === "draft" && (
                              <button
                                onClick={() => publishArticleMutation.mutate(article.id)}
                                className="p-2 text-stone-500 hover:text-green-600 transition-colors"
                                data-testid={`button-publish-${article.id}`}
                              >
                                <CheckCircle size={16} />
                              </button>
                            )}
                            <button
                              onClick={() => deleteArticleMutation.mutate(article.id)}
                              className="p-2 text-stone-500 hover:text-red-600 transition-colors"
                              data-testid={`button-delete-${article.id}`}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </motion.div>
          )}

          {activeTab === "pipeline" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <ContentPipeline />
            </motion.div>
          )}


          {activeTab === "analytics" && (
            <DashboardTab onNavigate={(tab) => setActiveTab(tab as ActiveTab)} />
          )}

          {activeTab === "orders" && <EnhancedOrdersTab />}
          {activeTab === "ab-testing" && <ABTestingTab />}
          {activeTab === "customers" && <CustomersTab />}
          {activeTab === "fraud" && <FraudTab />}
          {activeTab === "woocommerce" && <WooCommerceTab />}
          {activeTab === "tracking" && <TrackingTab />}
          {activeTab === "visitors" && <VisitorsTab />}
          {activeTab === "marketing" && <MarketingTab />}
          {activeTab === "advanced-analytics" && <AdvancedAnalyticsTab />}
          {activeTab === "audiences" && <AudiencesTab />}

          {activeTab === "media" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Mediebibliotek</h2>
              <div className="bg-white rounded-xl p-6 shadow-sm">
                <MediaLibrary />
              </div>
            </motion.div>
          )}

          {activeTab === "schedules" && <SchedulesTab />}

          {activeTab === "calendar" && (
            <ContentCalendar 
              onArticleClick={(articleId) => {
                const article = articles?.find(a => a.id === articleId);
                if (article) {
                  setStudioArticle(article);
                  setShowArticleStudio(true);
                }
              }}
            />
          )}

          {activeTab === "pages" && <EnhancedPagesTab />}
          {activeTab === "redirects" && <RedirectsTab />}
          {activeTab === "newsletter" && <NewsletterTab />}
          {activeTab === "templates" && <TemplatesTab />}
          {activeTab === "categories" && <CategoriesTab />}
          {activeTab === "integrations" && <IntegrationsTab />}
          {activeTab === "reviews" && <ReviewsTab />}
          {activeTab === "users" && isSuperAdmin && <UsersTab />}
          {activeTab === "content-settings" && <ContentSettingsTab onNavigate={(tab) => setActiveTab(tab as ActiveTab)} />}
          {activeTab === "content-plans" && <ContentPlanTab onNavigate={(tab) => setActiveTab(tab as ActiveTab)} />}
          {activeTab === "content-budget" && <ContentBudgetTab />}
          {activeTab === "ai-memory" && <AiMemoryTab />}
          {activeTab === "content-analytics" && <ContentAnalyticsTab />}
          {activeTab === "ads-manager" && <AdsManagerTab />}
          {activeTab === "marketing-center" && <MarketingCenterTab />}
          {activeTab === "content-review" && reviewArticleId && (
            <ContentReviewPage
              articleId={reviewArticleId}
              onBack={() => { setReviewArticleId(null); setActiveTab("articles"); }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
