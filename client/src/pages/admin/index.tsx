import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { 
  LayoutDashboard, 
  FileText, 
  Sparkles, 
  Tag, 
  Settings,
  Plus,
  Eye,
  Clock,
  CheckCircle,
  Edit,
  Trash2,
  TrendingUp,
  Search,
  LogOut,
  BarChart3,
  Globe,
  MousePointerClick,
  Users,
  ArrowUpRight,
  FileCode,
  Save,
  ExternalLink,
  ShoppingCart,
  Mail,
  Phone,
  MapPin,
  DollarSign,
  AlertTriangle,
  RefreshCw,
  X,
  Target,
  Zap,
  Image,
  Calendar,
  ChevronRight,
  FileStack,
  Download,
  Key,
  Webhook,
  Star,
  FlaskConical
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { 
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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

interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  content: string | null;
  parentId: string | null;
  sortOrder: number | null;
  showInNav: boolean | null;
  metaTitle: string | null;
  metaDescription: string | null;
  ogImage: string | null;
  template: string | null;
}

interface Stats {
  totalArticles: number;
  publishedArticles: number;
  draftArticles: number;
  scheduledArticles: number;
  totalViews: number;
}

interface GeneratedArticle {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  suggestedCategory: string;
}

type ActiveTab = "dashboard" | "articles" | "generate" | "keywords" | "categories" | "analytics" | "pages" | "orders" | "media" | "schedules" | "redirects" | "newsletter" | "templates" | "calendar" | "integrations" | "reviews" | "users" | "pipeline" | "ab-testing";

interface KeywordSuggestion {
  id: string;
  keyword: string;
  searchVolume: number | null;
  difficulty: number | null;
  trend: string | null;
  suggested: boolean;
  used: boolean;
  createdAt: string;
}

interface AnalyticsOverview {
  totalPageViews: number;
  uniqueVisitors: number;
  totalConversions: number;
  conversionRate: number;
  topSources: { source: string; count: number }[];
  topPages: { url: string; count: number }[];
}

interface FunnelStats {
  landing: number;
  productView: number;
  checkoutStart: number;
  checkoutComplete: number;
  dropOffRates: { step: string; rate: number }[];
}

interface OrderStats {
  totalOrders: number;
  completedOrders: number;
  failedOrders: number;
  totalRevenue: number;
  averageOrderValue: number;
  ordersBySource: { source: string; count: number; revenue: number }[];
  ordersByStatus: { status: string; count: number }[];
}

interface AiRecommendation {
  id: string;
  section: string;
  type: string;
  priority: string;
  title: string;
  description: string;
  actionType: string | null;
  impact: string | null;
  status: string;
  createdAt: string;
}

function AnalyticsTab() {
  const [days, setDays] = useState(30);
  const queryClient = useQueryClient();

  const { data: overview, isLoading } = useQuery<AnalyticsOverview>({
    queryKey: ["analytics-overview", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/overview?days=${days}`);
      return res.json();
    },
  });

  const { data: funnelStats } = useQuery<FunnelStats>({
    queryKey: ["funnel-stats", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/funnel?days=${days}`);
      return res.json();
    },
  });

  const { data: orderStats } = useQuery<OrderStats>({
    queryKey: ["order-stats", days],
    queryFn: async () => {
      const res = await fetch(`/api/orders/stats?days=${days}`);
      return res.json();
    },
  });

  const { data: recommendations = [] } = useQuery<AiRecommendation[]>({
    queryKey: ["ai-recommendations", "dashboard"],
    queryFn: async () => {
      const res = await fetch("/api/ai-recommendations?section=dashboard");
      return res.json();
    },
  });

  const generateRecsMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/ai/generate-recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section: "dashboard" }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-recommendations"] });
    },
  });

  const dismissRecMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/ai-recommendations/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-recommendations"] });
    },
  });

  const formatNumber = (num: number) => {
    return num.toLocaleString("nb-NO");
  };

  const formatCurrency = (num: number) => {
    return num.toLocaleString("nb-NO") + " kr";
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <div className="flex items-center justify-between mb-8">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Analyse</h2>
        <div className="flex items-center gap-2">
          <span className="text-sm text-stone-500">Periode:</span>
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${
                days === d
                  ? "bg-[#D4AF37] text-black font-medium"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
              data-testid={`button-period-${d}`}
            >
              {d} dager
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white rounded-xl p-6 shadow-sm animate-pulse">
              <div className="h-4 bg-stone-200 rounded w-1/2 mb-3" />
              <div className="h-8 bg-stone-200 rounded w-1/3" />
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
            <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-analytics-pageviews">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Sidevisninger</span>
                <Eye size={20} className="text-[#D4AF37]" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-pageviews">
                {formatNumber(overview?.totalPageViews || 0)}
              </p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-analytics-visitors">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Unike besøkende</span>
                <Users size={20} className="text-blue-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-visitors">
                {formatNumber(overview?.uniqueVisitors || 0)}
              </p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-analytics-conversions">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Konverteringer</span>
                <MousePointerClick size={20} className="text-green-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-conversions">
                {formatNumber(overview?.totalConversions || 0)}
              </p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-analytics-rate">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Konverteringsrate</span>
                <TrendingUp size={20} className="text-purple-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-rate">
                {overview?.conversionRate || 0}%
              </p>
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-8">
            <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-analytics-sources">
              <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
                <Globe size={18} className="text-[#D4AF37]" />
                Trafikkkilder
              </h3>
              {overview?.topSources && overview.topSources.length > 0 ? (
                <div className="space-y-3">
                  {overview.topSources.map((source, idx) => {
                    let displaySource = source.source;
                    if (displaySource.includes("__replco") || displaySource.includes("replit.dev")) {
                      displaySource = "Direkte";
                    } else if (displaySource.startsWith("http")) {
                      try {
                        displaySource = new URL(displaySource).hostname.replace("www.", "");
                      } catch {
                        displaySource = displaySource.slice(0, 30);
                      }
                    }
                    return (
                    <div key={idx} className="flex items-center justify-between" data-testid={`row-source-${idx}`}>
                      <div className="flex items-center gap-2">
                        <span className="text-stone-900" data-testid={`text-source-name-${idx}`}>{displaySource}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-24 h-2 bg-stone-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#D4AF37] rounded-full"
                            style={{
                              width: `${Math.min(100, (source.count / (overview.topSources[0]?.count || 1)) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="text-sm text-stone-500 w-12 text-right">
                          {source.count}
                        </span>
                      </div>
                    </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-stone-500 text-sm">Ingen trafikkdata ennå.</p>
              )}
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-analytics-pages">
              <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
                <FileText size={18} className="text-[#D4AF37]" />
                Mest besøkte sider
              </h3>
              {overview?.topPages && overview.topPages.length > 0 ? (
                <div className="space-y-3">
                  {overview.topPages.map((page, idx) => (
                    <div key={idx} className="flex items-center justify-between" data-testid={`row-page-${idx}`}>
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <ArrowUpRight size={14} className="text-stone-400 flex-shrink-0" />
                        <span className="text-stone-900 truncate" title={page.url}>
                          {page.url === "/" ? "Forside" : page.url}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-24 h-2 bg-stone-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-500 rounded-full"
                            style={{
                              width: `${Math.min(100, (page.count / (overview.topPages[0]?.count || 1)) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="text-sm text-stone-500 w-12 text-right">
                          {page.count}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-stone-500 text-sm">Ingen sidevisningsdata ennå.</p>
              )}
            </div>
          </div>

          {/* Conversion Funnel - Enhanced */}
          <div className="mt-8 bg-white rounded-xl p-6 shadow-sm" data-testid="card-analytics-funnel">
            <h3 className="font-medium text-[#1C1C1C] mb-6 flex items-center gap-2">
              <TrendingUp size={18} className="text-[#D4AF37]" />
              Konverteringstrakt
            </h3>
            {funnelStats ? (
              <div className="space-y-6">
                {/* Visual Funnel */}
                <div className="relative">
                  {[
                    { label: "Landinger", value: funnelStats.landing, color: "from-blue-500 to-blue-600", width: "100%" },
                    { label: "Produktvisninger", value: funnelStats.productView, color: "from-indigo-500 to-indigo-600", width: `${Math.max(20, (funnelStats.productView / Math.max(funnelStats.landing, 1)) * 100)}%` },
                    { label: "Startet bestilling", value: funnelStats.checkoutStart, color: "from-purple-500 to-purple-600", width: `${Math.max(15, (funnelStats.checkoutStart / Math.max(funnelStats.landing, 1)) * 100)}%` },
                    { label: "Fullført kjøp", value: funnelStats.checkoutComplete, color: "from-green-500 to-green-600", width: `${Math.max(10, (funnelStats.checkoutComplete / Math.max(funnelStats.landing, 1)) * 100)}%` },
                  ].map((step, idx, arr) => (
                    <div key={idx} className="flex items-center gap-4 mb-3" data-testid={`row-funnel-step-${idx}`}>
                      <div className="w-32 text-right">
                        <p className="text-sm font-medium text-stone-700">{step.label}</p>
                      </div>
                      <div className="flex-1 relative">
                        <div 
                          className={`h-10 bg-gradient-to-r ${step.color} rounded-lg flex items-center justify-end pr-4 transition-all duration-500`}
                          style={{ width: step.width }}
                        >
                          <span className="text-white font-bold text-sm">{step.value}</span>
                        </div>
                      </div>
                      <div className="w-20 text-left">
                        {idx > 0 && funnelStats.dropOffRates[idx - 1] && (
                          <span className={`text-xs font-medium px-2 py-1 rounded ${
                            funnelStats.dropOffRates[idx - 1].rate > 70 ? "bg-red-100 text-red-700" : 
                            funnelStats.dropOffRates[idx - 1].rate > 50 ? "bg-yellow-100 text-yellow-700" : 
                            "bg-green-100 text-green-700"
                          }`}>
                            -{funnelStats.dropOffRates[idx - 1].rate}%
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Conversion Summary */}
                <div className="grid grid-cols-3 gap-4 pt-4 border-t border-stone-100" data-testid="panel-funnel-summary">
                  <div className="text-center" data-testid="stat-funnel-conversion-rate">
                    <p className="text-2xl font-bold text-[#1C1C1C]" data-testid="text-funnel-conversion-rate">
                      {funnelStats.landing > 0 ? ((funnelStats.checkoutComplete / funnelStats.landing) * 100).toFixed(1) : 0}%
                    </p>
                    <p className="text-xs text-stone-500">Total konverteringsrate</p>
                  </div>
                  <div className="text-center" data-testid="stat-funnel-checkout-completion">
                    <p className="text-2xl font-bold text-[#1C1C1C]" data-testid="text-funnel-checkout-completion">
                      {funnelStats.checkoutStart > 0 ? ((funnelStats.checkoutComplete / funnelStats.checkoutStart) * 100).toFixed(1) : 0}%
                    </p>
                    <p className="text-xs text-stone-500">Checkout completion</p>
                  </div>
                  <div className="text-center" data-testid="stat-funnel-lost-visitors">
                    <p className="text-2xl font-bold text-red-600" data-testid="text-funnel-lost-visitors">
                      {funnelStats.landing - funnelStats.checkoutComplete}
                    </p>
                    <p className="text-xs text-stone-500">Tapte besøkende</p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-stone-500 text-sm text-center py-8">Ingen trakt-data ennå. Data samles automatisk når besøkende navigerer på siden.</p>
            )}
          </div>

          {/* Revenue by Source */}
          <div className="mt-8 bg-white rounded-xl p-6 shadow-sm" data-testid="card-analytics-revenue-source">
            <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
              <Globe size={18} className="text-[#D4AF37]" />
              Omsetning per kilde
            </h3>
            {orderStats?.ordersBySource && orderStats.ordersBySource.length > 0 ? (
              <div className="space-y-3">
                {orderStats.ordersBySource.map((source, idx) => {
                  let displaySource = source.source || "Direkte";
                  if (displaySource.includes("__replco") || displaySource.includes("replit.dev")) {
                    displaySource = "Direkte";
                  }
                  return (
                    <div key={idx} className="flex items-center justify-between py-2 border-b border-stone-50 last:border-0" data-testid={`row-revenue-source-${idx}`}>
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-stone-100 flex items-center justify-center">
                          <Globe size={14} className="text-stone-500" />
                        </div>
                        <div>
                          <p className="font-medium text-stone-800" data-testid={`text-revenue-source-name-${idx}`}>{displaySource}</p>
                          <p className="text-xs text-stone-500" data-testid={`text-revenue-source-count-${idx}`}>{source.count} ordre</p>
                        </div>
                      </div>
                      <p className="font-bold text-green-600" data-testid={`text-revenue-source-amount-${idx}`}>{formatCurrency(source.revenue)}</p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-stone-500 text-sm" data-testid="text-revenue-source-empty">Ingen omsetningsdata per kilde ennå.</p>
            )}
          </div>

          {/* Order KPIs */}
          <div className="mt-8 grid grid-cols-1 md:grid-cols-4 gap-6" data-testid="panel-order-kpis">
            <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-order-total">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Totale ordre</span>
                <ShoppingCart size={20} className="text-[#D4AF37]" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-order-total">{orderStats?.totalOrders || 0}</p>
              <p className="text-xs text-green-600 mt-1" data-testid="text-order-completed">{orderStats?.completedOrders || 0} fullført</p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-order-revenue">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Omsetning</span>
                <DollarSign size={20} className="text-green-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-order-revenue">{formatCurrency(orderStats?.totalRevenue || 0)}</p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-order-aov">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Snitt ordreverdi (AOV)</span>
                <BarChart3 size={20} className="text-purple-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-order-aov">{formatCurrency(orderStats?.averageOrderValue || 0)}</p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-order-failed">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Feilede ordre</span>
                <AlertTriangle size={20} className="text-red-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-order-failed">{orderStats?.failedOrders || 0}</p>
            </div>
          </div>

          {/* AI Recommendations */}
          <div className="mt-8 bg-gradient-to-r from-amber-50 to-yellow-50 rounded-xl p-6 border border-amber-200">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-medium text-[#1C1C1C] flex items-center gap-2">
                <Sparkles size={18} className="text-[#D4AF37]" />
                AI-anbefalinger
              </h3>
              <Button
                variant="outline"
                size="sm"
                onClick={() => generateRecsMutation.mutate()}
                disabled={generateRecsMutation.isPending}
                className="gap-2"
                data-testid="button-generate-recs"
              >
                <RefreshCw size={14} className={generateRecsMutation.isPending ? "animate-spin" : ""} />
                Analyser på nytt
              </Button>
            </div>
            {recommendations.length > 0 ? (
              <div className="space-y-3">
                {recommendations.slice(0, 3).map((rec) => (
                  <div key={rec.id} className="bg-white rounded-lg p-4 flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`px-2 py-0.5 text-xs rounded ${
                          rec.priority === "high" ? "bg-red-100 text-red-700" : 
                          rec.priority === "medium" ? "bg-yellow-100 text-yellow-700" : 
                          "bg-stone-100 text-stone-600"
                        }`}>{rec.priority === "high" ? "Høy" : rec.priority === "medium" ? "Medium" : "Lav"}</span>
                        <span className="text-xs text-stone-500 uppercase">{rec.type}</span>
                      </div>
                      <p className="font-medium text-[#1C1C1C]">{rec.title}</p>
                      <p className="text-sm text-stone-600 mt-1">{rec.description}</p>
                    </div>
                    <button
                      onClick={() => dismissRecMutation.mutate(rec.id)}
                      className="text-stone-400 hover:text-stone-600"
                      title="Avvis"
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-stone-500 text-sm text-center py-4">Ingen anbefalinger for øyeblikket. Klikk "Analyser på nytt" for å generere forslag.</p>
            )}
          </div>
        </>
      )}
    </motion.div>
  );
}

function KeywordsTab() {
  const [topic, setTopic] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedKeywords, setGeneratedKeywords] = useState<string[]>([]);
  const queryClient = useQueryClient();

  const { data: savedKeywords, isLoading } = useQuery<KeywordSuggestion[]>({
    queryKey: ["keywords"],
    queryFn: async () => {
      const res = await fetch("/api/keywords");
      return res.json();
    },
  });

  const createKeywordMutation = useMutation({
    mutationFn: async (keyword: string) => {
      const res = await fetch("/api/keywords", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyword }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
    },
  });

  const markAsUsedMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/keywords/${id}/use`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
    },
  });

  const deleteKeywordMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/keywords/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
    },
  });

  const handleGenerateKeywords = async () => {
    if (!topic.trim()) return;
    
    setIsGenerating(true);
    try {
      const res = await fetch("/api/ai/generate-keywords", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, count: 15 }),
      });
      const data = await res.json();
      if (res.ok) {
        setGeneratedKeywords(data);
      } else {
        alert(data.error || "Kunne ikke generere søkeord");
      }
    } catch (error) {
      alert("Noe gikk galt");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveKeyword = (keyword: string) => {
    createKeywordMutation.mutate(keyword);
    setGeneratedKeywords(prev => prev.filter(k => k !== keyword));
  };

  const handleSaveAllKeywords = () => {
    generatedKeywords.forEach(keyword => {
      createKeywordMutation.mutate(keyword);
    });
    setGeneratedKeywords([]);
  };

  const unusedKeywords = savedKeywords?.filter(k => !k.used) || [];
  const usedKeywords = savedKeywords?.filter(k => k.used) || [];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Søkeordforslag</h2>
      
      <div className="grid lg:grid-cols-2 gap-8 mb-8">
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
            <Sparkles size={18} className="text-[#D4AF37]" />
            AI Søkeordgenerering
          </h3>
          
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">
                Emne eller hovedtema
              </label>
              <Input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="f.eks. betakaroten for hud, solbrunhet tips, vitamin A"
                data-testid="input-keyword-topic"
              />
              <p className="text-xs text-stone-500 mt-1">
                AI vil generere 15 relaterte søkeordforslag
              </p>
            </div>

            <Button
              onClick={handleGenerateKeywords}
              disabled={isGenerating || !topic.trim()}
              className="w-full flex items-center justify-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium py-3 shadow-sm"
              data-testid="button-generate-keywords"
            >
              {isGenerating ? (
                <>
                  <Sparkles size={18} className="animate-spin" />
                  Genererer...
                </>
              ) : (
                <>
                  <Sparkles size={18} />
                  Generer søkeord
                </>
              )}
            </Button>
          </div>

          {generatedKeywords.length > 0 && (
            <div className="mt-6 pt-6 border-t border-stone-200">
              <div className="flex items-center justify-between mb-4">
                <h4 className="font-medium text-[#1C1C1C]">
                  Genererte forslag ({generatedKeywords.length})
                </h4>
                <Button
                  onClick={handleSaveAllKeywords}
                  size="sm"
                  className="bg-green-600 hover:bg-green-700 text-white"
                  data-testid="button-save-all-keywords"
                >
                  Lagre alle
                </Button>
              </div>
              
              <div className="flex flex-wrap gap-2">
                {generatedKeywords.map((kw, index) => (
                  <div
                    key={index}
                    className="flex items-center gap-1 px-3 py-1.5 bg-[#D4AF37]/10 border border-[#D4AF37]/30 rounded-full text-sm group"
                  >
                    <span className="text-[#1C1C1C]">{kw}</span>
                    <button
                      onClick={() => handleSaveKeyword(kw)}
                      className="p-0.5 text-[#D4AF37] hover:text-green-600 transition-colors"
                      title="Lagre søkeord"
                      data-testid={`button-save-keyword-${index}`}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="font-medium text-[#1C1C1C] mb-4">
            Populære emneområder for Royal Tan
          </h3>
          
          <div className="space-y-3">
            {[
              { topic: "betakaroten hud", description: "Hudpleie og betakaroten" },
              { topic: "solbrun uten sol", description: "Naturlig brunfarge" },
              { topic: "vitamin A kosttilskudd", description: "Kosttilskudd og vitaminer" },
              { topic: "sommerhud forberedelse", description: "Sesongrelaterte søk" },
              { topic: "antioksidanter hud", description: "Vitenskap og forskning" },
              { topic: "karotenoider mat", description: "Kosthold og ernæring" },
            ].map((item, index) => (
              <button
                key={index}
                onClick={() => setTopic(item.topic)}
                className="w-full flex items-center justify-between p-3 bg-stone-50 hover:bg-stone-100 rounded-lg transition-colors text-left"
                data-testid={`button-preset-topic-${index}`}
              >
                <div>
                  <p className="font-medium text-[#1C1C1C]">{item.topic}</p>
                  <p className="text-xs text-stone-500">{item.description}</p>
                </div>
                <Search size={16} className="text-stone-400" />
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-8">
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-medium text-[#1C1C1C]">
              Ubrukte søkeord ({unusedKeywords.length})
            </h3>
            <span className="text-xs text-stone-500">Klikk for å bruke i artikkel</span>
          </div>
          
          {isLoading ? (
            <p className="text-stone-500">Laster...</p>
          ) : unusedKeywords.length > 0 ? (
            <div className="space-y-2 max-h-[400px] overflow-y-auto">
              {unusedKeywords.map(kw => (
                <div 
                  key={kw.id}
                  className="flex items-center justify-between p-3 bg-stone-50 rounded-lg group"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-[#1C1C1C]">{kw.keyword}</span>
                    {kw.trend && (
                      <span className={`flex items-center gap-1 text-xs px-2 py-0.5 rounded ${
                        kw.trend === "up" ? "bg-green-100 text-green-700" :
                        kw.trend === "down" ? "bg-red-100 text-red-700" :
                        "bg-stone-100 text-stone-600"
                      }`} data-testid={`text-trend-${kw.id}`}>
                        {kw.trend === "up" ? "↑" : kw.trend === "down" ? "↓" : "→"}
                        {kw.trend === "up" ? "Stigende" : kw.trend === "down" ? "Synkende" : "Stabil"}
                      </span>
                    )}
                    {kw.searchVolume && (
                      <span className="text-xs text-stone-400">{kw.searchVolume} søk/mnd</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => markAsUsedMutation.mutate(kw.id)}
                      className="p-1.5 text-stone-400 hover:text-green-600 transition-colors"
                      title="Marker som brukt"
                      data-testid={`button-use-keyword-${kw.id}`}
                    >
                      <CheckCircle size={16} />
                    </button>
                    <button
                      onClick={() => deleteKeywordMutation.mutate(kw.id)}
                      className="p-1.5 text-stone-400 hover:text-red-600 transition-colors"
                      title="Slett"
                      data-testid={`button-delete-keyword-${kw.id}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-stone-500 text-sm">
              Ingen lagrede søkeord ennå. Bruk AI-generatoren til å lage forslag.
            </p>
          )}
        </div>

        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="font-medium text-[#1C1C1C] mb-4">
            Brukte søkeord ({usedKeywords.length})
          </h3>
          
          {usedKeywords.length > 0 ? (
            <div className="space-y-2 max-h-[400px] overflow-y-auto">
              {usedKeywords.map(kw => (
                <div 
                  key={kw.id}
                  className="flex items-center justify-between p-3 bg-green-50 rounded-lg"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle size={14} className="text-green-600" />
                    <span className="text-stone-600">{kw.keyword}</span>
                    {kw.trend && (
                      <span className={`flex items-center gap-1 text-xs px-2 py-0.5 rounded ${
                        kw.trend === "up" ? "bg-green-200 text-green-800" :
                        kw.trend === "down" ? "bg-red-100 text-red-700" :
                        "bg-stone-100 text-stone-600"
                      }`}>
                        {kw.trend === "up" ? "↑" : kw.trend === "down" ? "↓" : "→"}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-stone-400">
                    {new Date(kw.createdAt).toLocaleDateString("nb-NO")}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-stone-500 text-sm">
              Ingen søkeord er markert som brukt ennå.
            </p>
          )}
        </div>
      </div>
    </motion.div>
  );
}

interface PageSeo {
  id: string;
  path: string;
  title: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  keywords: string | null;
  seoScore: number | null;
  lastAnalyzed: string | null;
  issues: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StaticPage {
  path: string;
  name: string;
  description: string;
}

const STATIC_PAGES: StaticPage[] = [
  { path: "/", name: "Forside", description: "Hovedlandingsside" },
  { path: "/fordeler", name: "Fordeler", description: "Ingredienser og fordeler" },
  { path: "/slik-fungerer-det", name: "Slik fungerer det", description: "Brukerveiledning og vitenskap" },
  { path: "/teknologi", name: "Teknologi", description: "Vårt absorpsjonssystem" },
  { path: "/ingredienser", name: "Ingredienser", description: "Full ingrediensliste" },
  { path: "/maksimal-opptak", name: "Maksimal opptak", description: "High-absorption side" },
  { path: "/bestill", name: "Bestill", description: "Bestillingsskjema" },
  { path: "/historier", name: "Historier", description: "Kundehistorier oversikt" },
  { path: "/historier/marianne", name: "Mariannes historie", description: "Kundecase: Marianne" },
  { path: "/historier/lene", name: "Lenes historie", description: "Kundecase: Lene Angelica" },
  { path: "/support", name: "Kundeservice", description: "FAQ og support" },
  { path: "/vilkar", name: "Vilkår", description: "Kjøpsvilkår" },
  { path: "/integritetspolicy", name: "Personvern", description: "Personvernerklæring" },
  { path: "/angrerett-retur", name: "Angrerett", description: "Retur og angrerett" },
];

function PagesTab() {
  const queryClient = useQueryClient();
  const [editingPage, setEditingPage] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    metaTitle: "",
    metaDescription: "",
    keywords: "",
  });

  const { data: pageSeoData = [], isLoading } = useQuery<PageSeo[]>({
    queryKey: ["page-seo"],
    queryFn: async () => {
      const res = await fetch("/api/seo");
      return res.json();
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (data: { path: string; metaTitle: string; metaDescription: string; keywords: string }) => {
      const res = await fetch("/api/seo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["page-seo"] });
      setEditingPage(null);
    },
  });

  const getPageSeo = (path: string) => pageSeoData.find(p => p.path === path);

  const calculateSeoScore = (seo: PageSeo | undefined): { score: number; issues: string[] } => {
    if (!seo) return { score: 0, issues: ["Ingen SEO-data definert"] };
    
    let score = 0;
    const issues: string[] = [];

    // Title check (30 points)
    if (seo.metaTitle) {
      const titleLen = seo.metaTitle.length;
      if (titleLen >= 30 && titleLen <= 60) {
        score += 30;
      } else if (titleLen > 0) {
        score += 15;
        issues.push(titleLen < 30 ? "Tittel er for kort (under 30 tegn)" : "Tittel er for lang (over 60 tegn)");
      }
    } else {
      issues.push("Mangler meta-tittel");
    }

    // Description check (30 points)
    if (seo.metaDescription) {
      const descLen = seo.metaDescription.length;
      if (descLen >= 120 && descLen <= 160) {
        score += 30;
      } else if (descLen > 0) {
        score += 15;
        issues.push(descLen < 120 ? "Beskrivelse er for kort (under 120 tegn)" : "Beskrivelse er for lang (over 160 tegn)");
      }
    } else {
      issues.push("Mangler meta-beskrivelse");
    }

    // Keywords check (20 points) - split by comma to count keywords
    if (seo.keywords) {
      const keywordCount = seo.keywords.split(",").filter(k => k.trim().length > 0).length;
      if (keywordCount >= 3) {
        score += 20;
      } else {
        issues.push("For få nøkkelord (anbefalt: minst 3)");
      }
    } else {
      issues.push("Mangler nøkkelord");
    }

    // Has seoScore from backend (20 points - bonus for additional analysis)
    if (seo.seoScore && seo.seoScore > 0) {
      score += Math.min(20, Math.round(seo.seoScore * 0.2));
    }

    return { score: Math.min(100, score), issues };
  };

  const getScoreColor = (score: number) => {
    if (score >= 80) return "text-green-600 bg-green-100";
    if (score >= 50) return "text-yellow-600 bg-yellow-100";
    return "text-red-600 bg-red-100";
  };

  const startEditing = (page: StaticPage) => {
    const existing = getPageSeo(page.path);
    setFormData({
      metaTitle: existing?.metaTitle || "",
      metaDescription: existing?.metaDescription || "",
      keywords: existing?.keywords || "",
    });
    setEditingPage(page.path);
  };

  const handleSave = () => {
    if (!editingPage) return;
    saveMutation.mutate({
      path: editingPage,
      metaTitle: formData.metaTitle,
      metaDescription: formData.metaDescription,
      keywords: formData.keywords,
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-2">Sider</h2>
      <p className="text-stone-500 mb-8">Rediger SEO-metadata for statiske sider</p>

      {isLoading ? (
        <div className="space-y-4">
          {[1, 2, 3].map(i => (
            <div key={i} className="bg-white rounded-xl p-6 shadow-sm animate-pulse">
              <div className="h-5 bg-stone-200 rounded w-1/4 mb-3" />
              <div className="h-4 bg-stone-200 rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {STATIC_PAGES.map(page => {
            const seo = getPageSeo(page.path);
            const isEditing = editingPage === page.path;
            const { score, issues } = calculateSeoScore(seo);

            return (
              <div key={page.path} className="bg-white rounded-xl p-6 shadow-sm">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-1">
                      <h3 className="font-medium text-[#1C1C1C]">{page.name}</h3>
                      <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${getScoreColor(score)}`} data-testid={`text-page-seo-score-${page.path.replace(/\//g, "-")}`}>
                        SEO: {score}%
                      </span>
                      <a
                        href={page.path}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#D4AF37] hover:text-[#C4A030] transition-colors"
                      >
                        <ExternalLink size={14} />
                      </a>
                    </div>
                    <p className="text-sm text-stone-500">{page.path}</p>
                    {issues.length > 0 && !isEditing && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {issues.slice(0, 2).map((issue, idx) => (
                          <span key={idx} className="text-xs px-2 py-0.5 bg-amber-50 text-amber-700 rounded">
                            {issue}
                          </span>
                        ))}
                        {issues.length > 2 && (
                          <span className="text-xs text-stone-400">+{issues.length - 2} problemer</span>
                        )}
                      </div>
                    )}
                  </div>
                  
                  {!isEditing && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => startEditing(page)}
                      className="gap-2"
                      data-testid={`button-edit-page-${page.path.replace(/\//g, "-")}`}
                    >
                      <Edit size={14} />
                      Rediger SEO
                    </Button>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-4 pt-4 border-t border-stone-100">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">
                        Meta-tittel
                      </label>
                      <Input
                        value={formData.metaTitle}
                        onChange={(e) => setFormData(prev => ({ ...prev, metaTitle: e.target.value }))}
                        placeholder="Sidetittel for søkemotorer (50-60 tegn)"
                        data-testid="input-page-meta-title"
                      />
                      <p className="text-xs text-stone-400 mt-1">
                        {formData.metaTitle.length}/60 tegn
                      </p>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">
                        Meta-beskrivelse
                      </label>
                      <Textarea
                        value={formData.metaDescription}
                        onChange={(e) => setFormData(prev => ({ ...prev, metaDescription: e.target.value }))}
                        placeholder="Beskrivelse for søkeresultater (150-160 tegn)"
                        rows={3}
                        data-testid="input-page-meta-description"
                      />
                      <p className="text-xs text-stone-400 mt-1">
                        {formData.metaDescription.length}/160 tegn
                      </p>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">
                        Søkeord
                      </label>
                      <Input
                        value={formData.keywords}
                        onChange={(e) => setFormData(prev => ({ ...prev, keywords: e.target.value }))}
                        placeholder="Kommaseparerte søkeord"
                        data-testid="input-page-keywords"
                      />
                    </div>

                    <div className="flex gap-3 pt-2">
                      <Button
                        onClick={handleSave}
                        disabled={saveMutation.isPending}
                        className="bg-[#D4AF37] hover:bg-[#C4A030] text-black gap-2"
                        data-testid="button-save-page-seo"
                      >
                        <Save size={14} />
                        {saveMutation.isPending ? "Lagrer..." : "Lagre"}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => setEditingPage(null)}
                        data-testid="button-cancel-edit"
                      >
                        Avbryt
                      </Button>
                    </div>
                  </div>
                ) : seo ? (
                  <div className="space-y-2 text-sm">
                    {seo.metaTitle && (
                      <div>
                        <span className="text-stone-400">Tittel:</span>{" "}
                        <span className="text-stone-700">{seo.metaTitle}</span>
                      </div>
                    )}
                    {seo.metaDescription && (
                      <div>
                        <span className="text-stone-400">Beskrivelse:</span>{" "}
                        <span className="text-stone-600 line-clamp-2">{seo.metaDescription}</span>
                      </div>
                    )}
                    {seo.keywords && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {seo.keywords.split(",").slice(0, 5).map((kw, i) => (
                          <span key={i} className="px-2 py-0.5 bg-stone-100 text-stone-600 rounded text-xs">
                            {kw.trim()}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-stone-400 italic">
                    Ingen SEO-metadata definert - bruker standardverdier
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}

interface Order {
  id: string;
  wooOrderId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string | null;
  zipCode: string | null;
  city: string | null;
  orderValue: number | null;
  currency: string | null;
  status: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  referrer: string | null;
  landingPage: string | null;
  sessionId: string | null;
  visitorId: string | null;
  gclid: string | null;
  fbclid: string | null;
  createdAt: string;
}

function OrdersTab() {
  const [days, setDays] = useState(30);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const { data: orderList = [], isLoading, isError } = useQuery<Order[]>({
    queryKey: ["orders", days],
    queryFn: async () => {
      const res = await fetch(`/api/orders?days=${days}`);
      if (!res.ok) {
        throw new Error("Failed to fetch orders");
      }
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    },
  });

  const formatDate = (date: string) => {
    return new Date(date).toLocaleDateString("nb-NO", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const getSourceBadge = (order: Order) => {
    if (order.utmSource) {
      return (
        <span className="px-2 py-0.5 bg-blue-100 text-blue-700 rounded text-xs">
          {order.utmSource}
        </span>
      );
    }
    if (order.referrer) {
      try {
        const url = new URL(order.referrer);
        return (
          <span className="px-2 py-0.5 bg-stone-100 text-stone-600 rounded text-xs">
            {url.hostname}
          </span>
        );
      } catch {
        return null;
      }
    }
    return (
      <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded text-xs">
        Direkte
      </span>
    );
  };

  const totalRevenue = orderList.filter(o => o.status === "completed").reduce((sum, o) => sum + (o.orderValue || 0), 0);
  const completedOrders = orderList.filter(o => o.status === "completed").length;
  const pendingOrders = orderList.filter(o => o.status === "pending").length;
  const processingOrders = orderList.filter(o => o.status === "processing").length;
  const shippedOrders = orderList.filter(o => o.status === "shipped").length;
  const failedOrders = orderList.filter(o => o.status === "failed" || o.status === "cancelled").length;

  const orderPipeline = [
    { key: "pending", label: "Venter", count: pendingOrders, color: "bg-yellow-500", icon: Clock },
    { key: "processing", label: "Behandles", count: processingOrders, color: "bg-blue-500", icon: Zap },
    { key: "shipped", label: "Sendt", count: shippedOrders, color: "bg-purple-500", icon: ExternalLink },
    { key: "completed", label: "Fullført", count: completedOrders, color: "bg-green-500", icon: CheckCircle },
    { key: "failed", label: "Feilet", count: failedOrders, color: "bg-red-500", icon: AlertTriangle },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]">Ordre</h2>
          <p className="text-stone-500">Lokal oversikt over bestillinger med kilde og UTM-data</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-stone-500">Periode:</span>
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${
                days === d
                  ? "bg-[#D4AF37] text-black font-medium"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
              data-testid={`button-order-period-${d}`}
            >
              {d} dager
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-stone-500 text-sm">Totalt antall ordre</span>
            <ShoppingCart size={20} className="text-[#D4AF37]" />
          </div>
          <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-total-orders">
            {orderList.length}
          </p>
        </div>

        <div className="bg-white rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-stone-500 text-sm">Vellykkede ordre</span>
            <CheckCircle size={20} className="text-green-500" />
          </div>
          <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-completed-orders">
            {completedOrders}
          </p>
        </div>

        <div className="bg-white rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-stone-500 text-sm">Omsetning</span>
            <TrendingUp size={20} className="text-purple-500" />
          </div>
          <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-revenue">
            {totalRevenue.toLocaleString("nb-NO")} kr
          </p>
        </div>
      </div>

      {/* Order Status Pipeline */}
      <div className="bg-white rounded-xl p-6 shadow-sm mb-8">
        <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
          <Target size={18} className="text-[#D4AF37]" />
          Ordrepipeline
        </h3>
        <div className="flex items-center justify-between">
          {orderPipeline.map((stage, idx) => {
            const Icon = stage.icon;
            return (
              <div key={stage.key} className="flex items-center flex-1">
                <div className="flex-1 text-center">
                  <div className={`mx-auto w-14 h-14 ${stage.color} rounded-full flex items-center justify-center mb-2 shadow-md`}>
                    <span className="text-white font-bold text-lg">{stage.count}</span>
                  </div>
                  <div className="flex items-center justify-center gap-1.5">
                    <Icon size={14} className="text-stone-400" />
                    <p className="text-sm text-stone-600">{stage.label}</p>
                  </div>
                </div>
                {idx < orderPipeline.length - 1 && (
                  <div className="w-8 h-0.5 bg-stone-200" />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Revenue by Source & Pending Orders Side by Side */}
      <div className="grid lg:grid-cols-2 gap-6 mb-8">
        {/* Revenue by Source */}
        <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-revenue-by-source">
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
            <Globe size={18} className="text-[#D4AF37]" />
            Omsetning per kilde
          </h3>
          {(() => {
            const sourceRevenue: { [key: string]: { count: number; revenue: number } } = {};
            orderList.filter(o => o.status === "completed").forEach(order => {
              const source = order.utmSource || "Direkte";
              if (!sourceRevenue[source]) {
                sourceRevenue[source] = { count: 0, revenue: 0 };
              }
              sourceRevenue[source].count++;
              sourceRevenue[source].revenue += order.orderValue || 0;
            });
            const sources = Object.entries(sourceRevenue).sort((a, b) => b[1].revenue - a[1].revenue);
            
            if (sources.length === 0) {
              return <p className="text-stone-500 text-sm text-center py-4">Ingen omsetningsdata ennå</p>;
            }

            return (
              <div className="space-y-3">
                {sources.slice(0, 5).map(([source, data], idx) => (
                  <div key={source} className="flex items-center justify-between py-2 border-b border-stone-50 last:border-0">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#D4AF37] to-[#B8963C] flex items-center justify-center text-white text-xs font-bold">
                        {idx + 1}
                      </div>
                      <div>
                        <p className="font-medium text-stone-800">{source}</p>
                        <p className="text-xs text-stone-500">{data.count} ordre</p>
                      </div>
                    </div>
                    <p className="font-bold text-green-600">{data.revenue.toLocaleString("nb-NO")} kr</p>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>

        {/* Pending Orders for Follow-up */}
        <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-pending-orders">
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
            <AlertTriangle size={18} className="text-orange-500" />
            Ordre som trenger oppfølging
          </h3>
          {(() => {
            const pendingList = orderList.filter(o => o.status === "pending" || o.status === "failed");
            
            if (pendingList.length === 0) {
              return (
                <div className="text-center py-8">
                  <CheckCircle size={32} className="mx-auto text-green-500 mb-2" />
                  <p className="text-stone-500 text-sm">Ingen ordre trenger oppfølging!</p>
                </div>
              );
            }

            return (
              <div className="space-y-3">
                {pendingList.slice(0, 5).map(order => (
                  <div 
                    key={order.id} 
                    className="flex items-center justify-between py-2 px-3 bg-orange-50 rounded-lg border border-orange-100 cursor-pointer hover:bg-orange-100 transition-colors"
                    onClick={() => setSelectedOrder(order)}
                    data-testid={`card-pending-order-${order.id}`}
                  >
                    <div>
                      <p className="font-medium text-stone-800" data-testid={`text-pending-customer-${order.id}`}>{order.firstName} {order.lastName}</p>
                      <p className="text-xs text-stone-500">{order.phone}</p>
                    </div>
                    <div className="text-right">
                      <span className={`px-2 py-0.5 rounded text-xs ${order.status === "failed" ? "bg-red-100 text-red-700" : "bg-yellow-100 text-yellow-700"}`}>
                        {order.status === "failed" ? "Feilet" : "Venter"}
                      </span>
                      <p className="text-xs text-stone-500 mt-1">{new Date(order.createdAt).toLocaleDateString("nb-NO")}</p>
                    </div>
                  </div>
                ))}
                {pendingList.length > 5 && (
                  <p className="text-center text-xs text-stone-500">+ {pendingList.length - 5} flere ordre</p>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {isLoading ? (
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <div className="animate-pulse space-y-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-16 bg-stone-100 rounded" />
            ))}
          </div>
        </div>
      ) : isError ? (
        <div className="bg-white rounded-xl p-12 shadow-sm text-center">
          <ShoppingCart size={48} className="mx-auto text-red-300 mb-4" />
          <p className="text-red-500">Kunne ikke hente ordre. Prøv igjen senere.</p>
        </div>
      ) : orderList.length === 0 ? (
        <div className="bg-white rounded-xl p-12 shadow-sm text-center">
          <ShoppingCart size={48} className="mx-auto text-stone-300 mb-4" />
          <p className="text-stone-500">Ingen ordre i denne perioden</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-100">
                  <th className="text-left py-3 px-4 text-xs font-medium text-stone-500 uppercase">Dato</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-stone-500 uppercase">Kunde</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-stone-500 uppercase">Kilde</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-stone-500 uppercase">Kampanje</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-stone-500 uppercase">Status</th>
                  <th className="text-right py-3 px-4 text-xs font-medium text-stone-500 uppercase">Verdi</th>
                </tr>
              </thead>
              <tbody>
                {orderList.map(order => (
                  <tr 
                    key={order.id} 
                    className="border-b border-stone-100 hover:bg-stone-50 cursor-pointer transition-colors"
                    onClick={() => setSelectedOrder(order)}
                    data-testid={`row-order-${order.id}`}
                  >
                    <td className="py-3 px-4 text-sm text-stone-600">
                      {formatDate(order.createdAt)}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#1C1C1C]">{order.firstName} {order.lastName}</p>
                      <p className="text-xs text-stone-500">{order.email}</p>
                    </td>
                    <td className="py-3 px-4">
                      {getSourceBadge(order)}
                    </td>
                    <td className="py-3 px-4">
                      {order.utmCampaign ? (
                        <span className="text-sm text-stone-600">{order.utmCampaign}</span>
                      ) : (
                        <span className="text-sm text-stone-400">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded text-xs ${
                        order.status === "completed" 
                          ? "bg-green-100 text-green-700" 
                          : order.status === "failed"
                          ? "bg-red-100 text-red-700"
                          : "bg-yellow-100 text-yellow-700"
                      }`}>
                        {order.status === "completed" ? "Fullført" : order.status === "failed" ? "Feilet" : "Venter"}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-medium text-[#1C1C1C]">
                      {order.orderValue ? order.orderValue.toLocaleString("nb-NO") : "-"} {order.currency || "NOK"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Dialog open={!!selectedOrder} onOpenChange={() => setSelectedOrder(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Ordredetaljer</DialogTitle>
          </DialogHeader>
          {selectedOrder && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-stone-500 uppercase mb-1">Kunde</p>
                  <p className="font-medium">{selectedOrder.firstName} {selectedOrder.lastName}</p>
                </div>
                <div>
                  <p className="text-xs text-stone-500 uppercase mb-1">Dato</p>
                  <p>{formatDate(selectedOrder.createdAt)}</p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm">
                  <Mail size={14} className="text-stone-400" />
                  <span>{selectedOrder.email}</span>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <Phone size={14} className="text-stone-400" />
                  <span>{selectedOrder.phone}</span>
                </div>
                {selectedOrder.address && (
                  <div className="flex items-center gap-2 text-sm">
                    <MapPin size={14} className="text-stone-400" />
                    <span>{selectedOrder.address}, {selectedOrder.zipCode} {selectedOrder.city}</span>
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-stone-200">
                <p className="text-xs text-stone-500 uppercase mb-3">Attribusjon</p>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <span className="text-stone-400">Kilde:</span>{" "}
                    <span className="text-stone-700">{selectedOrder.utmSource || "Direkte"}</span>
                  </div>
                  <div>
                    <span className="text-stone-400">Medium:</span>{" "}
                    <span className="text-stone-700">{selectedOrder.utmMedium || "-"}</span>
                  </div>
                  <div>
                    <span className="text-stone-400">Kampanje:</span>{" "}
                    <span className="text-stone-700">{selectedOrder.utmCampaign || "-"}</span>
                  </div>
                  <div>
                    <span className="text-stone-400">Innhold:</span>{" "}
                    <span className="text-stone-700">{selectedOrder.utmContent || "-"}</span>
                  </div>
                </div>
                {selectedOrder.landingPage && (
                  <div className="mt-3 text-sm">
                    <span className="text-stone-400">Landingsside:</span>{" "}
                    <span className="text-stone-600 break-all">{selectedOrder.landingPage}</span>
                  </div>
                )}
                {(selectedOrder.gclid || selectedOrder.fbclid) && (
                  <div className="mt-3 pt-3 border-t border-stone-100">
                    <p className="text-xs text-stone-500 uppercase mb-2">Ads Tracking</p>
                    <div className="grid grid-cols-1 gap-2 text-sm">
                      {selectedOrder.gclid && (
                        <div>
                          <span className="text-stone-400">Google Click ID:</span>{" "}
                          <span className="text-xs text-stone-600 break-all font-mono bg-stone-50 px-1 py-0.5 rounded">{selectedOrder.gclid}</span>
                        </div>
                      )}
                      {selectedOrder.fbclid && (
                        <div>
                          <span className="text-stone-400">Facebook Click ID:</span>{" "}
                          <span className="text-xs text-stone-600 break-all font-mono bg-stone-50 px-1 py-0.5 rounded">{selectedOrder.fbclid}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {selectedOrder.wooOrderId && (
                <div className="pt-4 border-t border-stone-200">
                  <p className="text-xs text-stone-400">
                    WooCommerce ordre-ID: {selectedOrder.wooOrderId}
                  </p>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}

interface ContentSchedule {
  id: string;
  name: string;
  frequency: string;
  keywords: string | null;
  categoryIds: string | null;
  targetAudience: string | null;
  tone: string | null;
  articleLength: string | null;
  publishImmediately: boolean;
  maxArticlesPerRun: number | null;
  isActive: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdAt: string;
}

interface ScheduleRun {
  id: string;
  scheduleId: string;
  status: string;
  articleId: string | null;
  keyword: string | null;
  categoryId: string | null;
  imageGenerated: boolean | null;
  errorMessage: string | null;
  startedAt: string;
}

function SchedulesTab() {
  const queryClient = useQueryClient();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ContentSchedule | null>(null);
  const [name, setName] = useState("");
  const [frequency, setFrequency] = useState("daily");
  const [keywords, setKeywords] = useState("");
  const [targetAudience, setTargetAudience] = useState("");
  const [tone, setTone] = useState("");
  const [articleLength, setArticleLength] = useState("medium");
  const [publishImmediately, setPublishImmediately] = useState(false);
  const [maxArticlesPerRun, setMaxArticlesPerRun] = useState(1);
  const [isActive, setIsActive] = useState(true);

  const { data: schedules = [], isLoading } = useQuery<ContentSchedule[]>({
    queryKey: ["content-schedules"],
    queryFn: async () => {
      const res = await fetch("/api/content-schedules");
      return res.json();
    },
  });

  const { data: runs = [] } = useQuery<ScheduleRun[]>({
    queryKey: ["schedule-runs"],
    queryFn: async () => {
      const res = await fetch("/api/schedule-runs?limit=20");
      return res.json();
    },
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: async () => {
      const res = await fetch("/api/categories");
      return res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: Partial<ContentSchedule>) => {
      const res = await fetch("/api/content-schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
      resetForm();
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<ContentSchedule> }) => {
      const res = await fetch(`/api/content-schedules/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
      setEditingSchedule(null);
      resetForm();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/content-schedules/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
    },
  });

  const runNowMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/content-schedules/${id}/run`, { method: "POST" });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
      queryClient.invalidateQueries({ queryKey: ["schedule-runs"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      if (data.success) {
        alert(data.message);
      } else {
        alert("Feil: " + data.message);
      }
    },
  });

  const resetForm = () => {
    setName("");
    setFrequency("daily");
    setKeywords("");
    setTargetAudience("");
    setTone("");
    setArticleLength("medium");
    setPublishImmediately(false);
    setMaxArticlesPerRun(1);
    setIsActive(true);
    setShowCreateForm(false);
  };

  const handleSubmit = () => {
    const nextRunAt = new Date();
    nextRunAt.setHours(nextRunAt.getHours() + 1);

    const data = {
      name,
      frequency,
      keywords: keywords || null,
      categoryIds: null,
      targetAudience: targetAudience || null,
      tone: tone || null,
      articleLength,
      publishImmediately,
      maxArticlesPerRun,
      isActive,
      nextRunAt: nextRunAt.toISOString(),
    };

    if (editingSchedule) {
      updateMutation.mutate({ id: editingSchedule.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const startEditing = (schedule: ContentSchedule) => {
    setEditingSchedule(schedule);
    setName(schedule.name);
    setFrequency(schedule.frequency);
    setKeywords(schedule.keywords || "");
    setTargetAudience(schedule.targetAudience || "");
    setTone(schedule.tone || "");
    setArticleLength(schedule.articleLength || "medium");
    setPublishImmediately(schedule.publishImmediately);
    setMaxArticlesPerRun(schedule.maxArticlesPerRun || 1);
    setIsActive(schedule.isActive);
    setShowCreateForm(true);
  };

  const formatDate = (date: string | null) => {
    if (!date) return "-";
    return new Date(date).toLocaleDateString("nb-NO", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="flex items-center justify-between mb-8">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Planlagt innholdsproduksjon</h2>
        <Button
          onClick={() => {
            resetForm();
            setShowCreateForm(true);
          }}
          className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
          data-testid="button-new-schedule"
        >
          <Plus size={16} className="mr-2" />
          Ny plan
        </Button>
      </div>

      {(showCreateForm || editingSchedule) && (
        <div className="bg-white rounded-xl p-6 shadow-sm mb-8">
          <h3 className="font-medium text-[#1C1C1C] mb-4">
            {editingSchedule ? "Rediger plan" : "Opprett ny plan"}
          </h3>
          
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Navn</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="f.eks. Daglig artikkel om hudpleie"
                data-testid="input-schedule-name"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Frekvens</label>
              <Select value={frequency} onValueChange={setFrequency}>
                <SelectTrigger data-testid="select-schedule-frequency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daglig</SelectItem>
                  <SelectItem value="weekly">Ukentlig</SelectItem>
                  <SelectItem value="monthly">Månedlig</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-stone-700 mb-2">
                Søkeord (kommaseparert)
              </label>
              <Textarea
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="betakaroten fordeler, hudpleie sol, naturlig brunfarge"
                rows={2}
                data-testid="input-schedule-keywords"
              />
              <p className="text-xs text-stone-400 mt-1">
                Systemet velger tilfeldig fra disse søkeordene for hver artikkel
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Målgruppe</label>
              <Input
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="f.eks. kvinner 25-45 år"
                data-testid="input-schedule-audience"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Tone</label>
              <Input
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                placeholder="f.eks. profesjonell, vennlig"
                data-testid="input-schedule-tone"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Artikkellengde</label>
              <Select value={articleLength} onValueChange={setArticleLength}>
                <SelectTrigger data-testid="select-schedule-length">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="short">Kort (300-500 ord)</SelectItem>
                  <SelectItem value="medium">Medium (500-800 ord)</SelectItem>
                  <SelectItem value="long">Lang (800-1200 ord)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">
                Maks artikler per kjøring
              </label>
              <Input
                type="number"
                value={maxArticlesPerRun}
                onChange={(e) => setMaxArticlesPerRun(parseInt(e.target.value) || 1)}
                min={1}
                max={5}
                data-testid="input-schedule-max-articles"
              />
            </div>

            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={publishImmediately}
                  onChange={(e) => setPublishImmediately(e.target.checked)}
                  className="rounded border-stone-300"
                  data-testid="checkbox-publish-immediately"
                />
                <span className="text-sm text-stone-700">Publiser umiddelbart</span>
              </label>

              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-stone-300"
                  data-testid="checkbox-schedule-active"
                />
                <span className="text-sm text-stone-700">Aktiv</span>
              </label>
            </div>
          </div>

          <div className="flex gap-3 mt-6">
            <Button
              onClick={handleSubmit}
              disabled={!name.trim()}
              className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
              data-testid="button-save-schedule"
            >
              {editingSchedule ? "Lagre endringer" : "Opprett plan"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                resetForm();
                setEditingSchedule(null);
              }}
              data-testid="button-cancel-schedule"
            >
              Avbryt
            </Button>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-8">
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
            <Calendar size={18} className="text-[#D4AF37]" />
            Aktive planer
          </h3>

          {isLoading ? (
            <div className="animate-pulse space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 bg-stone-100 rounded-lg" />
              ))}
            </div>
          ) : schedules.length === 0 ? (
            <p className="text-stone-400 text-sm italic">Ingen planer opprettet ennå</p>
          ) : (
            <div className="space-y-3">
              {schedules.map((schedule) => (
                <div
                  key={schedule.id}
                  className="border border-stone-200 rounded-lg p-4"
                  data-testid={`schedule-item-${schedule.id}`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-medium text-[#1C1C1C]">{schedule.name}</h4>
                        {schedule.isActive ? (
                          <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded text-xs">
                            Aktiv
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-stone-100 text-stone-500 rounded text-xs">
                            Inaktiv
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-stone-500 mt-1">
                        {schedule.frequency === "daily" && "Daglig"}
                        {schedule.frequency === "weekly" && "Ukentlig"}
                        {schedule.frequency === "monthly" && "Månedlig"}
                        {" • "}
                        {schedule.articleLength === "short" && "Kort"}
                        {schedule.articleLength === "medium" && "Medium"}
                        {schedule.articleLength === "long" && "Lang"} artikkel
                      </p>
                      {schedule.keywords && (
                        <p className="text-xs text-stone-400 mt-1 truncate max-w-xs">
                          Søkeord: {schedule.keywords}
                        </p>
                      )}
                      <p className="text-xs text-stone-400 mt-1">
                        Neste kjøring: {formatDate(schedule.nextRunAt)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => runNowMutation.mutate(schedule.id)}
                        disabled={runNowMutation.isPending}
                        title="Kjør nå"
                        data-testid={`button-run-${schedule.id}`}
                      >
                        <Zap size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => startEditing(schedule)}
                        data-testid={`button-edit-${schedule.id}`}
                      >
                        <Edit size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          if (confirm("Slette denne planen?")) {
                            deleteMutation.mutate(schedule.id);
                          }
                        }}
                        className="text-red-500 hover:text-red-600"
                        data-testid={`button-delete-${schedule.id}`}
                      >
                        <Trash2 size={16} />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
            <Clock size={18} className="text-[#D4AF37]" />
            Siste kjøringer
          </h3>

          {runs.length === 0 ? (
            <p className="text-stone-400 text-sm italic">Ingen kjøringer ennå</p>
          ) : (
            <div className="space-y-2">
              {runs.map((run) => (
                <div
                  key={run.id}
                  className="flex items-center justify-between py-2 border-b border-stone-100 last:border-0"
                >
                  <div>
                    <p className="text-sm font-medium text-stone-700">
                      {run.keyword || "Ukjent søkeord"}
                    </p>
                    <p className="text-xs text-stone-400">{formatDate(run.startedAt)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {run.status === "completed" && (
                      <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded text-xs flex items-center gap-1">
                        <CheckCircle size={12} /> Fullført
                      </span>
                    )}
                    {run.status === "failed" && (
                      <span className="px-2 py-0.5 bg-red-100 text-red-700 rounded text-xs flex items-center gap-1">
                        <AlertTriangle size={12} /> Feilet
                      </span>
                    )}
                    {run.status === "running" && (
                      <span className="px-2 py-0.5 bg-blue-100 text-blue-700 rounded text-xs flex items-center gap-1">
                        <RefreshCw size={12} className="animate-spin" /> Kjører
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

interface Redirect {
  id: string;
  fromPath: string;
  toPath: string;
  statusCode: number;
  isActive: boolean;
  hitCount: number;
  lastHitAt: string | null;
  articleId: string | null;
  categoryId: string | null;
  createdBy: string | null;
  createdAt: string;
}

function RedirectsTab() {
  const queryClient = useQueryClient();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingRedirect, setEditingRedirect] = useState<Redirect | null>(null);
  const [fromPath, setFromPath] = useState("");
  const [toPath, setToPath] = useState("");
  const [statusCode, setStatusCode] = useState(301);
  const [isActive, setIsActive] = useState(true);

  const { data: redirects = [], isLoading } = useQuery<Redirect[]>({
    queryKey: ["redirects"],
    queryFn: async () => {
      const res = await fetch("/api/redirects");
      return res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: { fromPath: string; toPath: string; statusCode: number; isActive: boolean }) => {
      const res = await fetch("/api/redirects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Kunne ikke opprette redirect");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["redirects"] });
      resetForm();
    },
    onError: (error: Error) => {
      alert(error.message);
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<Redirect> }) => {
      const res = await fetch(`/api/redirects/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["redirects"] });
      resetForm();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/redirects/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["redirects"] });
    },
  });

  const resetForm = () => {
    setFromPath("");
    setToPath("");
    setStatusCode(301);
    setIsActive(true);
    setShowCreateForm(false);
    setEditingRedirect(null);
  };

  const handleSubmit = () => {
    if (!fromPath || !toPath) {
      alert("Begge URL-felt må fylles ut");
      return;
    }

    const data = {
      fromPath: fromPath.startsWith("/") ? fromPath : `/${fromPath}`,
      toPath: toPath.startsWith("/") ? toPath : `/${toPath}`,
      statusCode,
      isActive,
    };

    if (editingRedirect) {
      updateMutation.mutate({ id: editingRedirect.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const startEditing = (redirect: Redirect) => {
    setEditingRedirect(redirect);
    setFromPath(redirect.fromPath);
    setToPath(redirect.toPath);
    setStatusCode(redirect.statusCode);
    setIsActive(redirect.isActive);
    setShowCreateForm(true);
  };

  const formatDate = (date: string | null) => {
    if (!date) return "-";
    return new Date(date).toLocaleDateString("nb-NO", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  const autoRedirects = redirects.filter(r => r.createdBy === "auto");
  const manualRedirects = redirects.filter(r => r.createdBy !== "auto");

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]">URL Redirects</h2>
          <p className="text-stone-500 text-sm mt-1">
            Administrer 301/302 redirects for å bevare SEO-verdi ved URL-endringer
          </p>
        </div>
        <Button
          onClick={() => {
            resetForm();
            setShowCreateForm(true);
          }}
          className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
          data-testid="button-new-redirect"
        >
          <Plus size={16} className="mr-2" />
          Ny redirect
        </Button>
      </div>

      {(showCreateForm || editingRedirect) && (
        <div className="bg-white rounded-xl p-6 shadow-sm mb-8">
          <h3 className="font-medium text-[#1C1C1C] mb-4">
            {editingRedirect ? "Rediger redirect" : "Opprett ny redirect"}
          </h3>
          
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Fra URL</label>
              <Input
                value={fromPath}
                onChange={(e) => setFromPath(e.target.value)}
                placeholder="/gammel-url"
                data-testid="input-redirect-from"
              />
              <p className="text-xs text-stone-400 mt-1">Gammel URL som skal videresendes</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Til URL</label>
              <Input
                value={toPath}
                onChange={(e) => setToPath(e.target.value)}
                placeholder="/ny-url"
                data-testid="input-redirect-to"
              />
              <p className="text-xs text-stone-400 mt-1">Ny URL brukeren sendes til</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Type</label>
              <Select value={statusCode.toString()} onValueChange={(v) => setStatusCode(parseInt(v))}>
                <SelectTrigger data-testid="select-redirect-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="301">301 - Permanent redirect</SelectItem>
                  <SelectItem value="302">302 - Midlertidig redirect</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-stone-400 mt-1">301 er anbefalt for SEO</p>
            </div>

            <div className="flex items-center gap-4 pt-6">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 rounded border-stone-300"
                />
                <span className="text-sm text-stone-700">Aktiv</span>
              </label>
            </div>
          </div>

          <div className="flex gap-3 mt-6">
            <Button
              onClick={handleSubmit}
              className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
              disabled={createMutation.isPending || updateMutation.isPending}
              data-testid="button-save-redirect"
            >
              <Save size={16} className="mr-2" />
              {editingRedirect ? "Oppdater" : "Opprett"}
            </Button>
            <Button variant="outline" onClick={resetForm}>
              Avbryt
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-6">
        {autoRedirects.length > 0 && (
          <div className="bg-white rounded-xl p-6 shadow-sm">
            <div className="flex items-center gap-2 mb-4">
              <RefreshCw size={18} className="text-[#D4AF37]" />
              <h3 className="font-medium text-[#1C1C1C]">Automatiske redirects</h3>
              <span className="text-xs bg-[#D4AF37]/10 text-[#D4AF37] px-2 py-0.5 rounded-full">
                {autoRedirects.length}
              </span>
            </div>
            <p className="text-sm text-stone-500 mb-4">
              Opprettet automatisk når slug endres på publisert innhold
            </p>
            
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200">
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Fra</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Til</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Type</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Treff</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Status</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Opprettet</th>
                    <th className="text-right py-3 px-2 font-medium text-stone-600">Handlinger</th>
                  </tr>
                </thead>
                <tbody>
                  {autoRedirects.map((redirect) => (
                    <tr key={redirect.id} className="border-b border-stone-100 hover:bg-stone-50">
                      <td className="py-3 px-2 font-mono text-xs">{redirect.fromPath}</td>
                      <td className="py-3 px-2 font-mono text-xs">{redirect.toPath}</td>
                      <td className="py-3 px-2">
                        <span className={`text-xs px-2 py-0.5 rounded ${redirect.statusCode === 301 ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                          {redirect.statusCode}
                        </span>
                      </td>
                      <td className="py-3 px-2">{redirect.hitCount}</td>
                      <td className="py-3 px-2">
                        {redirect.isActive ? (
                          <span className="text-green-600 flex items-center gap-1">
                            <CheckCircle size={14} /> Aktiv
                          </span>
                        ) : (
                          <span className="text-stone-400 flex items-center gap-1">
                            <X size={14} /> Inaktiv
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2 text-stone-500">{formatDate(redirect.createdAt)}</td>
                      <td className="py-3 px-2 text-right">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => startEditing(redirect)}
                            className="text-stone-400 hover:text-[#D4AF37]"
                            title="Rediger"
                            data-testid={`button-edit-redirect-auto-${redirect.id}`}
                          >
                            <Edit size={16} />
                          </button>
                          <button
                            onClick={() => {
                              if (confirm("Vil du slette denne redirecten?")) {
                                deleteMutation.mutate(redirect.id);
                              }
                            }}
                            className="text-stone-400 hover:text-red-500"
                            title="Slett"
                            data-testid={`button-delete-redirect-auto-${redirect.id}`}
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
          </div>
        )}

        <div className="bg-white rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <ExternalLink size={18} className="text-stone-600" />
            <h3 className="font-medium text-[#1C1C1C]">Manuelle redirects</h3>
            <span className="text-xs bg-stone-100 text-stone-600 px-2 py-0.5 rounded-full">
              {manualRedirects.length}
            </span>
          </div>
          
          {isLoading ? (
            <div className="text-center py-8 text-stone-400">Laster...</div>
          ) : manualRedirects.length === 0 ? (
            <div className="text-center py-8 text-stone-400">
              <ExternalLink size={32} className="mx-auto mb-2 opacity-50" />
              <p>Ingen manuelle redirects opprettet</p>
              <p className="text-sm mt-1">Klikk "Ny redirect" for å opprette en</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200">
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Fra</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Til</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Type</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Treff</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Status</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Opprettet</th>
                    <th className="text-right py-3 px-2 font-medium text-stone-600">Handlinger</th>
                  </tr>
                </thead>
                <tbody>
                  {manualRedirects.map((redirect) => (
                    <tr key={redirect.id} className="border-b border-stone-100 hover:bg-stone-50">
                      <td className="py-3 px-2 font-mono text-xs">{redirect.fromPath}</td>
                      <td className="py-3 px-2 font-mono text-xs">{redirect.toPath}</td>
                      <td className="py-3 px-2">
                        <span className={`text-xs px-2 py-0.5 rounded ${redirect.statusCode === 301 ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                          {redirect.statusCode}
                        </span>
                      </td>
                      <td className="py-3 px-2">{redirect.hitCount}</td>
                      <td className="py-3 px-2">
                        {redirect.isActive ? (
                          <span className="text-green-600 flex items-center gap-1">
                            <CheckCircle size={14} /> Aktiv
                          </span>
                        ) : (
                          <span className="text-stone-400 flex items-center gap-1">
                            <X size={14} /> Inaktiv
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2 text-stone-500">{formatDate(redirect.createdAt)}</td>
                      <td className="py-3 px-2 text-right">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => startEditing(redirect)}
                            className="text-stone-400 hover:text-[#D4AF37]"
                            title="Rediger"
                            data-testid={`button-edit-redirect-${redirect.id}`}
                          >
                            <Edit size={16} />
                          </button>
                          <button
                            onClick={() => {
                              if (confirm("Vil du slette denne redirecten?")) {
                                deleteMutation.mutate(redirect.id);
                              }
                            }}
                            className="text-stone-400 hover:text-red-500"
                            title="Slett"
                            data-testid={`button-delete-redirect-${redirect.id}`}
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
          )}
        </div>
      </div>
    </motion.div>
  );
}

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedArticle, setGeneratedArticle] = useState<GeneratedArticle | null>(null);
  const [keyword, setKeyword] = useState("");
  const [articleLength, setArticleLength] = useState<"short" | "medium" | "long">("medium");
  const [editingArticle, setEditingArticle] = useState<Article | null>(null);
  const [showArticleStudio, setShowArticleStudio] = useState(false);
  const [studioArticle, setStudioArticle] = useState<Article | null>(null);
  const [selectedArticleIds, setSelectedArticleIds] = useState<Set<string>>(new Set());
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategorySlug, setNewCategorySlug] = useState("");
  const [newCategoryParentId, setNewCategoryParentId] = useState<string | null>(null);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [, setLocation] = useLocation();
  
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

  const handleLogout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    setIsAuthenticated(false);
    setLocation("/admin");
  };

  const { data: stats } = useQuery<Stats>({
    queryKey: ["stats"],
    queryFn: async () => {
      const res = await fetch("/api/stats");
      return res.json();
    },
    enabled: isAuthenticated === true,
  });

  const { data: dashboardOverview } = useQuery<AnalyticsOverview>({
    queryKey: ["dashboard-overview"],
    queryFn: async () => {
      const res = await fetch("/api/analytics/overview?days=7");
      return res.json();
    },
    enabled: isAuthenticated === true,
  });

  const { data: dashboardOrders } = useQuery<OrderStats>({
    queryKey: ["dashboard-orders"],
    queryFn: async () => {
      const res = await fetch("/api/orders/stats?days=7");
      return res.json();
    },
    enabled: isAuthenticated === true,
  });

  const { data: dashboardFunnel } = useQuery<FunnelStats>({
    queryKey: ["dashboard-funnel"],
    queryFn: async () => {
      const res = await fetch("/api/analytics/funnel?days=7");
      return res.json();
    },
    enabled: isAuthenticated === true,
  });

  const { data: articles } = useQuery<Article[]>({
    queryKey: ["articles"],
    queryFn: async () => {
      const res = await fetch("/api/articles");
      return res.json();
    },
  });

  const { data: categories } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: async () => {
      const res = await fetch("/api/categories");
      return res.json();
    },
  });

  const createArticleMutation = useMutation({
    mutationFn: async (article: Partial<Article>) => {
      const res = await fetch("/api/articles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(article),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setGeneratedArticle(null);
    },
  });

  const updateArticleMutation = useMutation({
    mutationFn: async ({ id, ...data }: Partial<Article> & { id: string }) => {
      const res = await fetch(`/api/articles/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      setEditingArticle(null);
    },
  });

  const deleteArticleMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/articles/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  const bulkPublishMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const res = await fetch("/api/articles/bulk/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const bulkArchiveMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const res = await fetch("/api/articles/bulk/archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const res = await fetch("/api/articles/bulk/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const publishArticleMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/articles/${id}/publish`, { method: "POST" });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  const generateCtaMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/ai/generate-cta/${id}`, { method: "POST" });
      if (!res.ok) throw new Error("Kunne ikke generere oppfordring");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
    },
  });

  const createCategoryMutation = useMutation({
    mutationFn: async (category: { name: string; slug: string; parentId?: string | null }) => {
      const res = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(category),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      setNewCategoryName("");
      setNewCategorySlug("");
      setNewCategoryParentId(null);
    },
  });

  const updateCategoryMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<{ name: string; slug: string; parentId: string | null; sortOrder: number; showInNav: boolean; metaTitle: string | null; metaDescription: string | null; ogImage: string | null; content: string | null; template: string }> }) => {
      const res = await fetch(`/api/categories/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      setEditingCategory(null);
    },
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/categories/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
  });

  const handleGenerateArticle = async () => {
    if (!keyword.trim()) return;
    
    setIsGenerating(true);
    try {
      const res = await fetch("/api/ai/generate-article", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyword, length: articleLength }),
      });
      const data = await res.json();
      if (res.ok) {
        setGeneratedArticle(data);
      } else {
        alert(data.error || "Kunne ikke generere artikkel");
      }
    } catch (error) {
      alert("Noe gikk galt");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveGeneratedArticle = (status: "draft" | "published") => {
    if (!generatedArticle) return;
    
    const matchingCategory = categories?.find(
      c => c.slug === generatedArticle.suggestedCategory.toLowerCase().replace(/\s+/g, "-")
    );
    
    createArticleMutation.mutate({
      title: generatedArticle.title,
      slug: generatedArticle.slug,
      excerpt: generatedArticle.excerpt,
      content: generatedArticle.content,
      metaTitle: generatedArticle.metaTitle,
      metaDescription: generatedArticle.metaDescription,
      keywords: generatedArticle.keywords,
      categoryId: matchingCategory?.id || null,
      status,
      publishedAt: status === "published" ? new Date().toISOString() : null,
    });
  };

  const menuGroups = [
    {
      label: "Innhold",
      items: [
        { id: "dashboard" as const, label: "Dashboard", icon: LayoutDashboard },
        { id: "articles" as const, label: "Artikler", icon: FileText },
        { id: "categories" as const, label: "Kategorier", icon: Tag },
        { id: "media" as const, label: "Media", icon: Image },
      ]
    },
    {
      label: "Produksjon",
      items: [
        { id: "pipeline" as const, label: "Innholdspipeline", icon: Zap },
        { id: "generate" as const, label: "AI Generator", icon: Sparkles },
        { id: "keywords" as const, label: "Søkeord", icon: Search },
      ]
    },
    {
      label: "Analyse",
      items: [
        { id: "analytics" as const, label: "Analytikk", icon: BarChart3 },
        { id: "orders" as const, label: "Ordre", icon: ShoppingCart },
        { id: "ab-testing" as const, label: "A/B-testing", icon: FlaskConical },
        { id: "reviews" as const, label: "Anmeldelser", icon: Star },
        { id: "newsletter" as const, label: "Nyhetsbrev", icon: Mail },
      ]
    },
    {
      label: "Innstillinger",
      items: [
        { id: "pages" as const, label: "Sider", icon: FileCode },
        { id: "redirects" as const, label: "Redirects", icon: ExternalLink },
        { id: "templates" as const, label: "Maler", icon: FileStack },
        { id: "integrations" as const, label: "Integrasjoner", icon: Key },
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
    <div className="min-h-screen bg-stone-100 font-sans">
      <div className="flex">
        <aside className="w-64 bg-[#1C1C1C] h-screen p-6 fixed flex flex-col overflow-hidden">
          <Link href="/">
            <h1 className="text-xl font-serif text-white mb-8">
              <span className="text-[#D4AF37]">Royal Tan</span> Admin
            </h1>
          </Link>
          
          <nav className="space-y-4 flex-1 overflow-y-auto">
            {menuGroups.map((group) => (
              <div key={group.label}>
                <p className="text-xs font-medium text-stone-500 uppercase tracking-wider px-4 mb-2">
                  {group.label}
                </p>
                <div className="space-y-1">
                  {group.items.map(tab => (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-left transition-all ${
                        activeTab === tab.id 
                          ? "bg-[#D4AF37] text-black font-medium" 
                          : "text-stone-400 hover:text-white hover:bg-white/10"
                      }`}
                      data-testid={`button-tab-${tab.id}`}
                    >
                      <tab.icon size={18} />
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </nav>
          
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-lg text-left text-stone-400 hover:text-white hover:bg-white/10 transition-all mt-auto"
            data-testid="button-logout"
          >
            <LogOut size={18} />
            Logg ut
          </button>
        </aside>

        <main className="ml-64 flex-1 p-8">
          {activeTab === "dashboard" && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <div className="flex items-center justify-between mb-8">
                <div>
                  <h2 className="text-2xl font-serif text-[#1C1C1C]">Dashboard</h2>
                  <p className="text-stone-500 text-sm mt-1">Siste 7 dager oversikt</p>
                </div>
                <div className="flex gap-2">
                  <Button 
                    variant="outline" 
                    size="sm"
                    onClick={() => setActiveTab("analytics")}
                    className="flex items-center gap-2 border-stone-300 text-stone-700 hover:bg-stone-100"
                  >
                    <BarChart3 size={14} />
                    Full analyse
                  </Button>
                  <Button 
                    onClick={() => setActiveTab("generate")}
                    className="flex items-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                    size="sm"
                  >
                    <Sparkles size={14} />
                    Lag innhold
                  </Button>
                </div>
              </div>

              {/* Primary KPIs - Sales Focus */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-xl p-5 border border-green-100">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-green-700 text-xs font-medium uppercase tracking-wider">Omsetning</span>
                    <div className="w-8 h-8 rounded-lg bg-green-500 flex items-center justify-center">
                      <DollarSign size={16} className="text-white" />
                    </div>
                  </div>
                  <p className="text-3xl font-bold text-green-800" data-testid="text-revenue">
                    {(dashboardOrders?.totalRevenue || 0).toLocaleString("nb-NO")} kr
                  </p>
                  <p className="text-xs text-green-600 mt-1">
                    {dashboardOrders?.completedOrders || 0} fullførte ordre
                  </p>
                </div>

                <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-xl p-5 border border-blue-100">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-blue-700 text-xs font-medium uppercase tracking-wider">Besøkende</span>
                    <div className="w-8 h-8 rounded-lg bg-blue-500 flex items-center justify-center">
                      <Users size={16} className="text-white" />
                    </div>
                  </div>
                  <p className="text-3xl font-bold text-blue-800" data-testid="text-visitors">
                    {(dashboardOverview?.uniqueVisitors || 0).toLocaleString("nb-NO")}
                  </p>
                  <p className="text-xs text-blue-600 mt-1">
                    {(dashboardOverview?.totalPageViews || 0).toLocaleString("nb-NO")} sidevisninger
                  </p>
                </div>

                <div className="bg-gradient-to-br from-purple-50 to-violet-50 rounded-xl p-5 border border-purple-100">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-purple-700 text-xs font-medium uppercase tracking-wider">Konverteringsrate</span>
                    <div className="w-8 h-8 rounded-lg bg-purple-500 flex items-center justify-center">
                      <Target size={16} className="text-white" />
                    </div>
                  </div>
                  <p className="text-3xl font-bold text-purple-800" data-testid="text-conversion">
                    {dashboardOverview?.conversionRate || 0}%
                  </p>
                  <p className="text-xs text-purple-600 mt-1">
                    {dashboardOverview?.totalConversions || 0} konverteringer
                  </p>
                </div>

                <div className="bg-gradient-to-br from-amber-50 to-orange-50 rounded-xl p-5 border border-amber-100">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-amber-700 text-xs font-medium uppercase tracking-wider">Snitt ordre</span>
                    <div className="w-8 h-8 rounded-lg bg-amber-500 flex items-center justify-center">
                      <ShoppingCart size={16} className="text-white" />
                    </div>
                  </div>
                  <p className="text-3xl font-bold text-amber-800" data-testid="text-aov">
                    {(dashboardOrders?.averageOrderValue || 0).toLocaleString("nb-NO")} kr
                  </p>
                  <p className="text-xs text-amber-600 mt-1">
                    Gjennomsnittlig ordreverdi
                  </p>
                </div>
              </div>

              {/* Conversion Funnel Mini */}
              <div className="bg-white rounded-xl p-6 shadow-sm mb-6" data-testid="card-conversion-funnel">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-medium text-[#1C1C1C] flex items-center gap-2">
                    <TrendingUp size={18} className="text-[#D4AF37]" />
                    Konverteringstrakt
                  </h3>
                  <button 
                    onClick={() => setActiveTab("analytics")}
                    className="text-xs text-[#D4AF37] hover:underline"
                    data-testid="button-funnel-details"
                  >
                    Se detaljer →
                  </button>
                </div>
                {dashboardFunnel ? (
                  <div className="flex items-center justify-between gap-2">
                    {[
                      { label: "Landinger", value: dashboardFunnel.landing, color: "bg-blue-500" },
                      { label: "Produktvisninger", value: dashboardFunnel.productView, color: "bg-indigo-500" },
                      { label: "Startet kjøp", value: dashboardFunnel.checkoutStart, color: "bg-purple-500" },
                      { label: "Fullført", value: dashboardFunnel.checkoutComplete, color: "bg-green-500" },
                    ].map((step, idx, arr) => (
                      <div key={idx} className="flex-1 text-center">
                        <div className={`mx-auto w-12 h-12 ${step.color} rounded-full flex items-center justify-center mb-2 shadow-sm`}>
                          <span className="text-white font-bold">{step.value}</span>
                        </div>
                        <p className="text-xs text-stone-600">{step.label}</p>
                        {idx < arr.length - 1 && dashboardFunnel.dropOffRates[idx] && (
                          <p className={`text-[10px] mt-1 font-medium ${dashboardFunnel.dropOffRates[idx].rate > 50 ? "text-red-500" : "text-green-600"}`}>
                            -{dashboardFunnel.dropOffRates[idx].rate}%
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-stone-500 text-sm text-center py-4">Ingen trakt-data ennå</p>
                )}
              </div>

              <div className="grid lg:grid-cols-2 gap-6 mb-6">
                {/* Traffic Sources */}
                <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-traffic-sources">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-medium text-[#1C1C1C] flex items-center gap-2">
                      <Globe size={18} className="text-[#D4AF37]" />
                      Trafikkkilder
                    </h3>
                  </div>
                  {dashboardOverview?.topSources && dashboardOverview.topSources.length > 0 ? (
                    <div className="space-y-3">
                      {dashboardOverview.topSources.slice(0, 5).map((source, idx) => {
                        let displaySource = source.source;
                        if (displaySource.includes("__replco") || displaySource.includes("replit.dev")) {
                          displaySource = "Direkte";
                        } else if (displaySource.startsWith("http")) {
                          try {
                            displaySource = new URL(displaySource).hostname.replace("www.", "");
                          } catch {
                            displaySource = displaySource.slice(0, 30);
                          }
                        }
                        return (
                          <div key={idx} className="flex items-center justify-between">
                            <span className="text-sm text-stone-700">{displaySource}</span>
                            <div className="flex items-center gap-2">
                              <div className="w-20 h-2 bg-stone-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#D4AF37] rounded-full"
                                  style={{
                                    width: `${Math.min(100, (source.count / (dashboardOverview.topSources[0]?.count || 1)) * 100)}%`,
                                  }}
                                />
                              </div>
                              <span className="text-xs text-stone-500 w-8 text-right">{source.count}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-stone-500 text-sm text-center py-4">Ingen trafikkdata ennå</p>
                  )}
                </div>

                {/* Content Stats */}
                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-medium text-[#1C1C1C] flex items-center gap-2">
                      <FileText size={18} className="text-[#D4AF37]" />
                      Innholdsstatus
                    </h3>
                    <button 
                      onClick={() => setActiveTab("articles")}
                      className="text-xs text-[#D4AF37] hover:underline"
                    >
                      Alle artikler →
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-4 mb-4">
                    <div className="bg-stone-50 rounded-lg p-3 text-center">
                      <p className="text-2xl font-bold text-[#1C1C1C]">{stats?.publishedArticles || 0}</p>
                      <p className="text-xs text-stone-500">Publisert</p>
                    </div>
                    <div className="bg-stone-50 rounded-lg p-3 text-center">
                      <p className="text-2xl font-bold text-[#1C1C1C]">{stats?.draftArticles || 0}</p>
                      <p className="text-xs text-stone-500">Utkast</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {articles?.slice(0, 3).map(article => (
                      <div key={article.id} className="flex items-center justify-between py-2 border-b border-stone-50 last:border-0">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[#1C1C1C] truncate">{article.title}</p>
                        </div>
                        <div className="flex items-center gap-2 ml-2">
                          <span className="text-xs text-stone-500">{article.views} visn.</span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                            article.status === "published" ? "bg-green-100 text-green-700" : "bg-stone-100 text-stone-600"
                          }`}>
                            {article.status === "published" ? "Live" : "Utkast"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Content Calendar */}
              <div className="bg-white rounded-xl p-6 shadow-sm mb-6" data-testid="card-content-calendar">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-medium text-[#1C1C1C] flex items-center gap-2">
                    <Calendar size={18} className="text-[#D4AF37]" />
                    Innholdskalender
                  </h3>
                  <button 
                    onClick={() => setActiveTab("generate")}
                    className="text-xs text-[#D4AF37] hover:underline"
                    data-testid="button-plan-content"
                  >
                    Planlegg innhold →
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-1 mb-4">
                  {["Ma", "Ti", "On", "To", "Fr", "Lø", "Sø"].map(day => (
                    <div key={day} className="text-center text-xs text-stone-400 font-medium py-1">{day}</div>
                  ))}
                  {(() => {
                    const today = new Date();
                    const startOfWeek = new Date(today);
                    startOfWeek.setDate(today.getDate() - today.getDay() + 1);
                    
                    const days = [];
                    for (let i = 0; i < 14; i++) {
                      const date = new Date(startOfWeek);
                      date.setDate(startOfWeek.getDate() + i);
                      const isToday = date.toDateString() === today.toDateString();
                      const scheduledArticle = articles?.find(a => {
                        if (a.scheduledAt) {
                          const scheduled = new Date(a.scheduledAt);
                          return scheduled.toDateString() === date.toDateString();
                        }
                        return false;
                      });
                      
                      days.push(
                        <div 
                          key={i} 
                          className={`text-center py-2 rounded-lg text-sm relative ${
                            isToday 
                              ? "bg-[#D4AF37] text-black font-bold" 
                              : scheduledArticle 
                              ? "bg-blue-100 text-blue-800" 
                              : "bg-stone-50 text-stone-600"
                          }`}
                        >
                          {date.getDate()}
                          {scheduledArticle && (
                            <div className="absolute -bottom-1 left-1/2 transform -translate-x-1/2 w-1.5 h-1.5 bg-blue-500 rounded-full" />
                          )}
                        </div>
                      );
                    }
                    return days;
                  })()}
                </div>
                <div className="border-t border-stone-100 pt-4">
                  <p className="text-xs text-stone-500 mb-2">Planlagte publiseringer:</p>
                  {articles?.filter(a => a.scheduledAt && new Date(a.scheduledAt) > new Date()).slice(0, 3).map(article => (
                    <div key={article.id} className="flex items-center justify-between py-2 border-b border-stone-50 last:border-0">
                      <p className="text-sm text-stone-700 truncate max-w-xs">{article.title}</p>
                      <span className="text-xs text-blue-600">
                        {new Date(article.scheduledAt!).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })}
                      </span>
                    </div>
                  )) || []}
                  {(!articles?.filter(a => a.scheduledAt && new Date(a.scheduledAt) > new Date()).length) && (
                    <p className="text-sm text-stone-400 text-center py-2">Ingen planlagte publiseringer</p>
                  )}
                </div>
              </div>

              {/* SEO Health Overview */}
              <div className="grid lg:grid-cols-3 gap-6 mb-6" data-testid="section-seo-health">
                <div className="lg:col-span-2 bg-white rounded-xl p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-medium text-[#1C1C1C] flex items-center gap-2">
                      <Search size={18} className="text-[#D4AF37]" />
                      SEO Helse
                    </h3>
                    <button 
                      onClick={() => setActiveTab("pages")}
                      className="text-xs text-[#D4AF37] hover:underline"
                      data-testid="button-manage-seo"
                    >
                      Administrer SEO →
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-4 mb-4">
                    <div className="text-center p-3 bg-green-50 rounded-lg" data-testid="stat-seo-optimized">
                      <p className="text-2xl font-bold text-green-600">
                        {articles?.filter(a => a.metaTitle && a.metaDescription).length || 0}
                      </p>
                      <p className="text-xs text-green-700">Optimalisert</p>
                    </div>
                    <div className="text-center p-3 bg-yellow-50 rounded-lg" data-testid="stat-seo-missing-desc">
                      <p className="text-2xl font-bold text-yellow-600">
                        {articles?.filter(a => a.metaTitle && !a.metaDescription).length || 0}
                      </p>
                      <p className="text-xs text-yellow-700">Mangler beskr.</p>
                    </div>
                    <div className="text-center p-3 bg-red-50 rounded-lg" data-testid="stat-seo-missing-title">
                      <p className="text-2xl font-bold text-red-600">
                        {articles?.filter(a => !a.metaTitle).length || 0}
                      </p>
                      <p className="text-xs text-red-700">Mangler tittel</p>
                    </div>
                    <div className="text-center p-3 bg-blue-50 rounded-lg">
                      <p className="text-2xl font-bold text-blue-600">
                        {articles?.filter(a => a.keywords).length || 0}
                      </p>
                      <p className="text-xs text-blue-700">Søkeord satt</p>
                    </div>
                  </div>
                  <div className="pt-4 border-t border-stone-100">
                    <p className="text-xs text-stone-500 mb-2">Artikler som trenger optimalisering:</p>
                    {articles?.filter(a => !a.metaTitle || !a.metaDescription).slice(0, 3).map(article => (
                      <div key={article.id} className="flex items-center justify-between py-2 border-b border-stone-50 last:border-0">
                        <p className="text-sm text-stone-700 truncate max-w-xs">{article.title}</p>
                        <div className="flex gap-1">
                          {!article.metaTitle && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-red-100 text-red-600 rounded">Tittel</span>
                          )}
                          {!article.metaDescription && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-yellow-100 text-yellow-600 rounded">Beskr.</span>
                          )}
                        </div>
                      </div>
                    )) || <p className="text-sm text-green-600">Alle artikler er optimalisert!</p>}
                  </div>
                </div>

                {/* Keyword Rankings Mini */}
                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-medium text-[#1C1C1C] flex items-center gap-2">
                      <TrendingUp size={18} className="text-[#D4AF37]" />
                      Søkeord
                    </h3>
                    <button 
                      onClick={() => setActiveTab("keywords")}
                      className="text-xs text-[#D4AF37] hover:underline"
                    >
                      Se alle →
                    </button>
                  </div>
                  <div className="space-y-3">
                    {[
                      { keyword: "betakaroten", position: 3, change: 2 },
                      { keyword: "vitamin a tilskudd", position: 7, change: -1 },
                      { keyword: "naturlig brunfarge", position: 12, change: 5 },
                    ].map((kw, idx) => (
                      <div key={idx} className="flex items-center justify-between">
                        <span className="text-sm text-stone-700">{kw.keyword}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-stone-800">#{kw.position}</span>
                          <span className={`text-xs ${kw.change > 0 ? "text-green-600" : "text-red-600"}`}>
                            {kw.change > 0 ? "↑" : "↓"}{Math.abs(kw.change)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-[10px] text-stone-400 mt-4 text-center">Eksempeldata - integrering kommer</p>
                </div>
              </div>

              {/* A/B Testing Panel - Demo/Preview */}
              <div className="bg-white rounded-xl p-6 shadow-sm mb-6 relative overflow-hidden" data-testid="card-ab-testing">
                <div className="absolute top-2 right-2 px-2 py-0.5 bg-amber-100 text-amber-700 text-[10px] rounded-full">DEMO</div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-medium text-[#1C1C1C] flex items-center gap-2">
                    <Target size={18} className="text-[#D4AF37]" />
                    A/B Testing (Forhåndsvisning)
                  </h3>
                  <span className="text-xs px-2 py-1 bg-stone-100 text-stone-500 rounded">Demo-modus</span>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-lg p-4 border border-blue-100" data-testid="card-ab-variant-a">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-blue-800">Variant A: "Bestill Nå"</span>
                      <span className="text-xs px-2 py-0.5 bg-blue-200 text-blue-800 rounded">Kontroll</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div>
                        <p className="text-xl font-bold text-blue-800" data-testid="text-ab-a-visitors">{Math.floor((dashboardOverview?.uniqueVisitors || 0) * 0.48)}</p>
                        <p className="text-[10px] text-blue-600">Besøkende</p>
                      </div>
                      <div>
                        <p className="text-xl font-bold text-blue-800" data-testid="text-ab-a-conv">{Math.floor((dashboardOverview?.totalConversions || 0) * 0.45)}</p>
                        <p className="text-[10px] text-blue-600">Konv.</p>
                      </div>
                      <div>
                        <p className="text-xl font-bold text-blue-800" data-testid="text-ab-a-rate">{((dashboardOverview?.conversionRate || 0) * 0.9).toFixed(1)}%</p>
                        <p className="text-[10px] text-blue-600">Rate</p>
                      </div>
                    </div>
                  </div>
                  <div className="bg-gradient-to-br from-purple-50 to-violet-50 rounded-lg p-4 border border-purple-100" data-testid="card-ab-variant-b">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-purple-800">Variant B: "Start i dag"</span>
                      <span className="text-xs px-2 py-0.5 bg-purple-200 text-purple-800 rounded">Test</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div>
                        <p className="text-xl font-bold text-purple-800" data-testid="text-ab-b-visitors">{Math.floor((dashboardOverview?.uniqueVisitors || 0) * 0.52)}</p>
                        <p className="text-[10px] text-purple-600">Besøkende</p>
                      </div>
                      <div>
                        <p className="text-xl font-bold text-purple-800" data-testid="text-ab-b-conv">{Math.floor((dashboardOverview?.totalConversions || 0) * 0.55)}</p>
                        <p className="text-[10px] text-purple-600">Konv.</p>
                      </div>
                      <div>
                        <p className="text-xl font-bold text-purple-800" data-testid="text-ab-b-rate">{((dashboardOverview?.conversionRate || 0) * 1.15).toFixed(1)}%</p>
                        <p className="text-[10px] text-purple-600">Rate</p>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="mt-4 pt-4 border-t border-stone-100 text-center">
                  <p className="text-xs text-stone-500">Dette er en demo-visning basert på simulerte data.</p>
                  <p className="text-[10px] text-stone-400 mt-1">Full A/B-testing krever implementering av variant-tilordning i frontend.</p>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="bg-gradient-to-r from-[#1C1C1C] to-[#2C2C2C] rounded-xl p-6 text-white" data-testid="section-quick-actions">
                <h3 className="font-medium mb-4 flex items-center gap-2">
                  <Zap size={18} className="text-[#D4AF37]" />
                  Hurtighandlinger
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <button 
                    onClick={() => setActiveTab("generate")}
                    className="bg-white/10 hover:bg-white/20 rounded-lg p-4 text-left transition-colors"
                    data-testid="button-quick-generate"
                  >
                    <Sparkles size={20} className="text-[#D4AF37] mb-2" />
                    <p className="text-sm font-medium">Generer artikkel</p>
                    <p className="text-xs text-white/60">AI-skrevet innhold</p>
                  </button>
                  <button 
                    onClick={() => setActiveTab("keywords")}
                    className="bg-white/10 hover:bg-white/20 rounded-lg p-4 text-left transition-colors"
                    data-testid="button-quick-keywords"
                  >
                    <Search size={20} className="text-[#D4AF37] mb-2" />
                    <p className="text-sm font-medium">Finn søkeord</p>
                    <p className="text-xs text-white/60">SEO-optimalisering</p>
                  </button>
                  <button 
                    onClick={() => setActiveTab("orders")}
                    className="bg-white/10 hover:bg-white/20 rounded-lg p-4 text-left transition-colors"
                    data-testid="button-quick-orders"
                  >
                    <ShoppingCart size={20} className="text-[#D4AF37] mb-2" />
                    <p className="text-sm font-medium">Se ordre</p>
                    <p className="text-xs text-white/60">{dashboardOrders?.totalOrders || 0} totalt</p>
                  </button>
                  <button 
                    onClick={() => setActiveTab("media")}
                    className="bg-white/10 hover:bg-white/20 rounded-lg p-4 text-left transition-colors"
                    data-testid="button-quick-media"
                  >
                    <Image size={20} className="text-[#D4AF37] mb-2" />
                    <p className="text-sm font-medium">Mediebibliotek</p>
                    <p className="text-xs text-white/60">Last opp bilder</p>
                  </button>
                </div>
              </div>
            </motion.div>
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
                    onClick={() => setActiveTab("generate")}
                    variant="outline"
                    className="flex items-center gap-2 border-stone-300 text-stone-700 hover:bg-stone-100 font-medium px-4 py-2"
                    data-testid="button-ai-generate"
                  >
                    <Sparkles size={18} />
                    AI Generator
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
                          <span className={`px-2 py-1 rounded text-xs font-medium ${
                            article.status === "published" 
                              ? "bg-green-100 text-green-700"
                              : article.status === "scheduled"
                              ? "bg-blue-100 text-blue-700"
                              : "bg-stone-100 text-stone-700"
                          }`}>
                            {article.status === "published" ? "Publisert" : article.status === "scheduled" ? "Planlagt" : "Utkast"}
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
                                setStudioArticle(article as any);
                                setShowArticleStudio(true);
                              }}
                              className="p-2 text-stone-400 hover:text-[#D4AF37] transition-colors"
                              title="Rediger artikkel"
                              data-testid={`button-edit-${article.id}`}
                            >
                              <Edit size={16} />
                            </button>
                            <a 
                              href={`/${article.slug}`} 
                              target="_blank"
                              className="p-2 text-stone-400 hover:text-[#D4AF37] transition-colors"
                              data-testid={`button-view-${article.id}`}
                            >
                              <Eye size={16} />
                            </a>
                            <button
                              onClick={() => generateCtaMutation.mutate(article.id)}
                              disabled={generateCtaMutation.isPending}
                              className="p-2 text-stone-400 hover:text-[#D4AF37] transition-colors disabled:opacity-50"
                              title={article.ctaHeadline ? "Regenerer oppfordring" : "Generer oppfordring"}
                              data-testid={`button-cta-${article.id}`}
                            >
                              <Sparkles size={16} className={article.ctaHeadline ? "text-[#D4AF37]" : ""} />
                            </button>
                            {article.status === "draft" && (
                              <button
                                onClick={() => publishArticleMutation.mutate(article.id)}
                                className="p-2 text-stone-400 hover:text-green-600 transition-colors"
                                data-testid={`button-publish-${article.id}`}
                              >
                                <CheckCircle size={16} />
                              </button>
                            )}
                            <button
                              onClick={() => deleteArticleMutation.mutate(article.id)}
                              className="p-2 text-stone-400 hover:text-red-600 transition-colors"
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
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <ContentPipeline />
            </motion.div>
          )}

          {activeTab === "generate" && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Generer artikkel med AI</h2>
              
              <div className="grid lg:grid-cols-2 gap-8">
                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <h3 className="font-medium text-[#1C1C1C] mb-4">Innstillinger</h3>
                  
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">
                        Hovedsøkeord *
                      </label>
                      <Input
                        value={keyword}
                        onChange={(e) => setKeyword(e.target.value)}
                        placeholder="f.eks. betakaroten mot soleksem"
                        data-testid="input-keyword"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">
                        Artikkellengde
                      </label>
                      <Select value={articleLength} onValueChange={(v) => setArticleLength(v as any)}>
                        <SelectTrigger data-testid="select-length">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="short">Kort (800-1200 ord)</SelectItem>
                          <SelectItem value="medium">Medium (1500-2000 ord)</SelectItem>
                          <SelectItem value="long">Lang (2500-3500 ord)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <Button
                      onClick={handleGenerateArticle}
                      disabled={isGenerating || !keyword.trim()}
                      className="w-full flex items-center justify-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium py-3 shadow-sm"
                      data-testid="button-generate"
                    >
                      {isGenerating ? (
                        <>
                          <Sparkles size={18} className="animate-spin" />
                          Genererer...
                        </>
                      ) : (
                        <>
                          <Sparkles size={18} />
                          Generer artikkel
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {generatedArticle && (
                  <div className="bg-white rounded-xl p-6 shadow-sm">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="font-medium text-[#1C1C1C]">Forhåndsvisning</h3>
                      <div className="flex gap-2">
                        <Button
                          onClick={() => handleSaveGeneratedArticle("draft")}
                          variant="outline"
                          size="sm"
                          className="flex items-center gap-1.5 border-stone-300 text-stone-700 hover:bg-stone-100 font-medium"
                          data-testid="button-save-draft"
                        >
                          <FileText size={14} />
                          Lagre som utkast
                        </Button>
                        <Button
                          onClick={() => handleSaveGeneratedArticle("published")}
                          size="sm"
                          className="flex items-center gap-1.5 bg-green-600 hover:bg-green-700 text-white font-medium"
                          data-testid="button-publish-now"
                        >
                          <CheckCircle size={14} />
                          Publiser nå
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <label className="text-xs text-stone-500 uppercase">Tittel</label>
                        <p className="font-serif text-lg text-[#1C1C1C]">{generatedArticle.title}</p>
                      </div>
                      
                      <div>
                        <label className="text-xs text-stone-500 uppercase">URL</label>
                        <p className="text-stone-600">/{generatedArticle.slug}</p>
                      </div>
                      
                      <div>
                        <label className="text-xs text-stone-500 uppercase">Sammendrag</label>
                        <p className="text-stone-600">{generatedArticle.excerpt}</p>
                      </div>
                      
                      <div>
                        <label className="text-xs text-stone-500 uppercase">Kategori</label>
                        <p className="text-stone-600">{generatedArticle.suggestedCategory}</p>
                      </div>
                      
                      <div>
                        <label className="text-xs text-stone-500 uppercase">Innhold (forhåndsvisning)</label>
                        <div 
                          className="prose prose-sm max-w-none mt-2 max-h-64 overflow-y-auto border border-stone-200 rounded-lg p-4"
                          dangerouslySetInnerHTML={{ __html: generatedArticle.content.slice(0, 1500) + "..." }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {activeTab === "keywords" && (
            <KeywordsTab />
          )}

          {activeTab === "analytics" && (
            <DashboardTab />
          )}

          {activeTab === "orders" && (
            <EnhancedOrdersTab />
          )}

          {activeTab === "ab-testing" && (
            <ABTestingTab />
          )}

          {activeTab === "media" && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Mediebibliotek</h2>
              <div className="bg-white rounded-xl p-6 shadow-sm">
                <MediaLibrary />
              </div>
            </motion.div>
          )}

          {activeTab === "schedules" && (
            <SchedulesTab />
          )}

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

          {activeTab === "pages" && (
            <EnhancedPagesTab />
          )}

          {activeTab === "redirects" && (
            <RedirectsTab />
          )}

          {activeTab === "newsletter" && (
            <NewsletterTab />
          )}

          {activeTab === "templates" && (
            <TemplatesTab />
          )}

          {activeTab === "categories" && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Kategorier</h2>
              
              <div className="grid lg:grid-cols-2 gap-8">
                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <h3 className="font-medium text-[#1C1C1C] mb-4">
                    {editingCategory ? "Rediger kategori" : "Ny kategori"}
                  </h3>
                  
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Navn</label>
                      <Input
                        value={editingCategory ? editingCategory.name : newCategoryName}
                        onChange={(e) => {
                          if (editingCategory) {
                            setEditingCategory({ ...editingCategory, name: e.target.value });
                          } else {
                            setNewCategoryName(e.target.value);
                            setNewCategorySlug(e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-æøå]/gi, "").replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a"));
                          }
                        }}
                        placeholder="f.eks. Hudpleie"
                        data-testid="input-category-name"
                      />
                    </div>
                    
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Slug (URL)</label>
                      <Input
                        value={editingCategory ? editingCategory.slug : newCategorySlug}
                        onChange={(e) => {
                          if (editingCategory) {
                            setEditingCategory({ ...editingCategory, slug: e.target.value });
                          } else {
                            setNewCategorySlug(e.target.value);
                          }
                        }}
                        placeholder="f.eks. hudpleie"
                        data-testid="input-category-slug"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Hovedkategori (valgfritt)</label>
                      <select
                        value={(editingCategory ? editingCategory.parentId : newCategoryParentId) || ""}
                        onChange={(e) => {
                          const value = e.target.value || null;
                          if (editingCategory) {
                            setEditingCategory({ ...editingCategory, parentId: value });
                          } else {
                            setNewCategoryParentId(value);
                          }
                        }}
                        className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                        data-testid="select-category-parent"
                      >
                        <option value="">Ingen (toppnivå)</option>
                        {categories?.filter(c => !editingCategory || c.id !== editingCategory.id).map(c => (
                          <option key={c.id} value={c.id}>
                            {c.parentId ? "— " : ""}{c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-2 text-sm text-stone-700">
                        <input
                          type="checkbox"
                          checked={editingCategory ? (editingCategory.showInNav ?? true) : true}
                          onChange={(e) => {
                            if (editingCategory) {
                              setEditingCategory({ ...editingCategory, showInNav: e.target.checked });
                            }
                          }}
                          disabled={!editingCategory}
                          className="rounded border-stone-300"
                          data-testid="checkbox-show-in-nav"
                        />
                        Vis i navigasjon
                      </label>
                    </div>

                    {editingCategory && (
                      <>
                        <div className="border-t border-stone-200 pt-4 mt-4">
                          <h4 className="font-medium text-stone-700 mb-3">SEO-innstillinger</h4>
                          <div className="space-y-3">
                            <div>
                              <label className="block text-sm font-medium text-stone-700 mb-1">SEO-tittel</label>
                              <Input
                                value={editingCategory.metaTitle || ""}
                                onChange={(e) => setEditingCategory({ ...editingCategory, metaTitle: e.target.value })}
                                placeholder="Tilpasset tittel for søkemotorer"
                                data-testid="input-category-meta-title"
                              />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-stone-700 mb-1">Meta-beskrivelse</label>
                              <Textarea
                                value={editingCategory.metaDescription || ""}
                                onChange={(e) => setEditingCategory({ ...editingCategory, metaDescription: e.target.value })}
                                placeholder="Beskrivelse for søkemotorer (150-160 tegn)"
                                className="h-20"
                                data-testid="input-category-meta-description"
                              />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-stone-700 mb-1">OG-bilde URL</label>
                              <Input
                                value={editingCategory.ogImage || ""}
                                onChange={(e) => setEditingCategory({ ...editingCategory, ogImage: e.target.value })}
                                placeholder="https://..."
                                data-testid="input-category-og-image"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="border-t border-stone-200 pt-4 mt-4">
                          <h4 className="font-medium text-stone-700 mb-3">Mal og utseende</h4>
                          <div>
                            <label className="block text-sm font-medium text-stone-700 mb-1">Kategori-mal</label>
                            <select
                              value={editingCategory.template || "default"}
                              onChange={(e) => setEditingCategory({ ...editingCategory, template: e.target.value })}
                              className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                              data-testid="select-category-template"
                            >
                              <option value="default">Standard (rutenett)</option>
                              <option value="list">Listevisning</option>
                              <option value="magazine">Magasin-stil</option>
                              <option value="cards">Kort-layout</option>
                            </select>
                          </div>
                        </div>

                        <div className="border-t border-stone-200 pt-4 mt-4">
                          <h4 className="font-medium text-stone-700 mb-3">Kategori-innhold</h4>
                          <div>
                            <label className="block text-sm font-medium text-stone-700 mb-1">Innledning/beskrivelse (HTML)</label>
                            <Textarea
                              value={editingCategory.content || ""}
                              onChange={(e) => setEditingCategory({ ...editingCategory, content: e.target.value })}
                              placeholder="<p>Utfyllende beskrivelse av kategorien som vises øverst på kategorisiden...</p>"
                              className="h-32 font-mono text-xs"
                              data-testid="input-category-content"
                            />
                          </div>
                        </div>
                      </>
                    )}
                    
                    <div className="flex gap-2">
                      {editingCategory ? (
                        <>
                          <Button
                            onClick={() => updateCategoryMutation.mutate({
                              id: editingCategory.id,
                              data: {
                                name: editingCategory.name,
                                slug: editingCategory.slug,
                                parentId: editingCategory.parentId,
                                showInNav: editingCategory.showInNav ?? true,
                                metaTitle: editingCategory.metaTitle || null,
                                metaDescription: editingCategory.metaDescription || null,
                                ogImage: editingCategory.ogImage || null,
                                content: editingCategory.content || null,
                                template: editingCategory.template || "default"
                              }
                            })}
                            disabled={!editingCategory.name.trim() || !editingCategory.slug.trim()}
                            className="flex-1 bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                            data-testid="button-update-category"
                          >
                            Lagre endringer
                          </Button>
                          <Button
                            onClick={() => setEditingCategory(null)}
                            variant="outline"
                            data-testid="button-cancel-edit-category"
                          >
                            Avbryt
                          </Button>
                        </>
                      ) : (
                        <Button
                          onClick={() => createCategoryMutation.mutate({ 
                            name: newCategoryName, 
                            slug: newCategorySlug,
                            parentId: newCategoryParentId 
                          })}
                          disabled={!newCategoryName.trim() || !newCategorySlug.trim()}
                          className="w-full flex items-center justify-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium py-3 shadow-sm"
                          data-testid="button-create-category"
                        >
                          <Plus size={18} />
                          Opprett kategori
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <h3 className="font-medium text-[#1C1C1C] mb-4">Kategorihierarki</h3>
                  
                  {categories && categories.length > 0 ? (
                    <div className="space-y-2">
                      {(() => {
                        const topLevel = categories.filter(c => !c.parentId);
                        const getChildren = (parentId: string) => categories.filter(c => c.parentId === parentId);
                        
                        const renderCategory = (category: Category, depth: number = 0) => (
                          <div key={category.id}>
                            <div 
                              className={`flex items-center justify-between p-3 bg-stone-50 rounded-lg ${depth > 0 ? 'ml-6 border-l-2 border-[#D4AF37]/30' : ''}`}
                            >
                              <div className="flex items-center gap-2">
                                {depth > 0 && <ChevronRight size={14} className="text-stone-400" />}
                                <div>
                                  <p className="font-medium text-[#1C1C1C] flex items-center gap-2">
                                    {category.name}
                                    {getChildren(category.id).length > 0 && (
                                      <span className="text-xs bg-[#D4AF37]/20 text-[#D4AF37] px-1.5 py-0.5 rounded">
                                        {getChildren(category.id).length} under
                                      </span>
                                    )}
                                  </p>
                                  <p className="text-sm text-stone-500">/{category.slug}</p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => setEditingCategory(category)}
                                  className="text-stone-500 hover:text-[#D4AF37] p-1"
                                  data-testid={`button-edit-category-${category.id}`}
                                >
                                  <Edit size={14} />
                                </button>
                                <button
                                  onClick={() => {
                                    if (confirm("Er du sikker på at du vil slette denne kategorien?")) {
                                      deleteCategoryMutation.mutate(category.id);
                                    }
                                  }}
                                  className="text-stone-500 hover:text-red-500 p-1"
                                  data-testid={`button-delete-category-${category.id}`}
                                >
                                  <Trash2 size={14} />
                                </button>
                                <a 
                                  href={`/${category.slug}`}
                                  target="_blank"
                                  className="text-[#D4AF37] hover:underline text-sm"
                                  data-testid={`link-view-category-${category.id}`}
                                >
                                  Se →
                                </a>
                              </div>
                            </div>
                            {getChildren(category.id).map(child => renderCategory(child, depth + 1))}
                          </div>
                        );
                        
                        return topLevel.map(cat => renderCategory(cat));
                      })()}
                    </div>
                  ) : (
                    <p className="text-stone-500">Ingen kategorier opprettet ennå.</p>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === "integrations" && (
            <IntegrationsTab />
          )}

          {activeTab === "reviews" && (
            <ReviewsTab />
          )}

          {activeTab === "users" && isSuperAdmin && (
            <UsersTab />
          )}
        </main>
      </div>
    </div>
  );
}

function UsersTab() {
  const [showCreate, setShowCreate] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [changingPassword, setChangingPassword] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newRole, setNewRole] = useState("admin");
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editRole, setEditRole] = useState("admin");
  const [passwordValue, setPasswordValue] = useState("");
  const queryClient = useQueryClient();

  const { data: userList = [], isLoading } = useQuery<any[]>({
    queryKey: ["admin-users"],
    queryFn: async () => {
      const res = await fetch("/api/admin/users");
      if (!res.ok) throw new Error("Failed to fetch users");
      return res.json();
    },
  });

  const createUser = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newEmail, password: newPassword, displayName: newDisplayName, role: newRole }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Feil ved opprettelse");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      setShowCreate(false);
      setNewEmail("");
      setNewPassword("");
      setNewDisplayName("");
      setNewRole("admin");
    },
  });

  const updateUser = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || "Feil ved oppdatering");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      setEditingUser(null);
    },
  });

  const deleteUser = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/users/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || "Feil ved sletting");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });

  const changePassword = useMutation({
    mutationFn: async ({ id, newPassword: pw }: { id: string; newPassword: string }) => {
      const res = await fetch(`/api/admin/users/${id}/password`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: pw }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || "Feil ved passordendring");
      }
      return res.json();
    },
    onSuccess: () => {
      setChangingPassword(null);
      setPasswordValue("");
    },
  });

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-white" data-testid="text-users-title">Brukeradministrasjon</h2>
          <p className="text-gray-400 mt-1">Administrer brukere og tilganger</p>
        </div>
        <Button
          onClick={() => setShowCreate(true)}
          className="bg-[#D4AF37] hover:bg-[#C9A030] text-black"
          data-testid="button-create-user"
        >
          <Plus className="w-4 h-4 mr-2" />
          Ny bruker
        </Button>
      </div>

      {showCreate && (
        <div className="bg-[#2A2A2A] rounded-lg border border-gray-800 p-6 mb-6">
          <h3 className="text-lg font-semibold text-white mb-4">Opprett ny bruker</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-sm text-gray-400 mb-1 block">E-post</label>
              <Input
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="bruker@eksempel.no"
                className="bg-[#1C1C1C] border-gray-700 text-white"
                data-testid="input-new-user-email"
              />
            </div>
            <div>
              <label className="text-sm text-gray-400 mb-1 block">Passord</label>
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minst 6 tegn"
                className="bg-[#1C1C1C] border-gray-700 text-white"
                data-testid="input-new-user-password"
              />
            </div>
            <div>
              <label className="text-sm text-gray-400 mb-1 block">Visningsnavn</label>
              <Input
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Navn"
                className="bg-[#1C1C1C] border-gray-700 text-white"
                data-testid="input-new-user-displayname"
              />
            </div>
            <div>
              <label className="text-sm text-gray-400 mb-1 block">Rolle</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                className="w-full bg-[#1C1C1C] border border-gray-700 text-white rounded-md px-3 py-2"
                data-testid="select-new-user-role"
              >
                <option value="admin">Admin</option>
              </select>
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <Button
              onClick={() => createUser.mutate()}
              disabled={!newEmail || !newPassword || createUser.isPending}
              className="bg-[#D4AF37] hover:bg-[#C9A030] text-black"
              data-testid="button-save-new-user"
            >
              {createUser.isPending ? "Oppretter..." : "Opprett bruker"}
            </Button>
            <Button
              variant="outline"
              onClick={() => setShowCreate(false)}
              className="border-gray-700 text-gray-300"
              data-testid="button-cancel-new-user"
            >
              Avbryt
            </Button>
          </div>
          {createUser.isError && (
            <p className="text-red-400 text-sm mt-2">{(createUser.error as Error).message}</p>
          )}
        </div>
      )}

      <div className="bg-[#2A2A2A] rounded-lg border border-gray-800 overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-gray-400">Laster brukere...</div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-700">
                <th className="text-left text-sm text-gray-400 font-medium px-4 py-3">Bruker</th>
                <th className="text-left text-sm text-gray-400 font-medium px-4 py-3">Rolle</th>
                <th className="text-left text-sm text-gray-400 font-medium px-4 py-3">Status</th>
                <th className="text-left text-sm text-gray-400 font-medium px-4 py-3">Siste innlogging</th>
                <th className="text-right text-sm text-gray-400 font-medium px-4 py-3">Handlinger</th>
              </tr>
            </thead>
            <tbody>
              {userList.map((u: any) => (
                <tr key={u.id} className="border-b border-gray-800 last:border-0" data-testid={`row-user-${u.id}`}>
                  <td className="px-4 py-3">
                    {editingUser?.id === u.id ? (
                      <Input
                        value={editDisplayName}
                        onChange={(e) => setEditDisplayName(e.target.value)}
                        className="bg-[#1C1C1C] border-gray-700 text-white w-48"
                        data-testid={`input-edit-displayname-${u.id}`}
                      />
                    ) : (
                      <div>
                        <div className="text-white font-medium" data-testid={`text-user-name-${u.id}`}>{u.displayName || u.email}</div>
                        <div className="text-gray-500 text-sm">{u.email}</div>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {editingUser?.id === u.id && u.role !== "superadmin" ? (
                      <select
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value)}
                        className="bg-[#1C1C1C] border border-gray-700 text-white rounded-md px-2 py-1 text-sm"
                        data-testid={`select-edit-role-${u.id}`}
                      >
                        <option value="admin">Admin</option>
                      </select>
                    ) : (
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        u.role === "superadmin" ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "bg-blue-500/20 text-blue-400"
                      }`} data-testid={`text-user-role-${u.id}`}>
                        {u.role === "superadmin" ? "Super Admin" : "Admin"}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                      u.active ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400"
                    }`} data-testid={`text-user-status-${u.id}`}>
                      {u.active ? "Aktiv" : "Deaktivert"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-400" data-testid={`text-user-lastlogin-${u.id}`}>
                    {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Aldri"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      {editingUser?.id === u.id ? (
                        <>
                          <Button
                            size="sm"
                            onClick={() => updateUser.mutate({ id: u.id, data: { displayName: editDisplayName, role: editRole } })}
                            className="bg-green-600 hover:bg-green-700 text-white text-xs"
                            data-testid={`button-save-user-${u.id}`}
                          >
                            <Save className="w-3 h-3" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingUser(null)}
                            className="border-gray-700 text-gray-300 text-xs"
                            data-testid={`button-cancel-edit-${u.id}`}
                          >
                            <X className="w-3 h-3" />
                          </Button>
                        </>
                      ) : (
                        <>
                          {changingPassword === u.id ? (
                            <div className="flex items-center gap-1">
                              <Input
                                type="password"
                                value={passwordValue}
                                onChange={(e) => setPasswordValue(e.target.value)}
                                placeholder="Nytt passord"
                                className="bg-[#1C1C1C] border-gray-700 text-white w-32 h-8 text-xs"
                                data-testid={`input-change-password-${u.id}`}
                              />
                              <Button
                                size="sm"
                                onClick={() => changePassword.mutate({ id: u.id, newPassword: passwordValue })}
                                disabled={!passwordValue || passwordValue.length < 6}
                                className="bg-green-600 hover:bg-green-700 text-white text-xs h-8"
                                data-testid={`button-save-password-${u.id}`}
                              >
                                <Save className="w-3 h-3" />
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => { setChangingPassword(null); setPasswordValue(""); }}
                                className="border-gray-700 text-gray-300 text-xs h-8"
                              >
                                <X className="w-3 h-3" />
                              </Button>
                            </div>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setEditingUser(u);
                                  setEditDisplayName(u.displayName || "");
                                  setEditRole(u.role);
                                }}
                                className="text-gray-400 hover:text-white"
                                data-testid={`button-edit-user-${u.id}`}
                              >
                                <Edit className="w-4 h-4" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setChangingPassword(u.id)}
                                className="text-gray-400 hover:text-white"
                                title="Endre passord"
                                data-testid={`button-change-password-${u.id}`}
                              >
                                <Key className="w-4 h-4" />
                              </Button>
                              {u.role !== "superadmin" && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => updateUser.mutate({ id: u.id, data: { active: !u.active } })}
                                    className={u.active ? "text-yellow-400 hover:text-yellow-300" : "text-green-400 hover:text-green-300"}
                                    title={u.active ? "Deaktiver" : "Aktiver"}
                                    data-testid={`button-toggle-active-${u.id}`}
                                  >
                                    {u.active ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle className="w-4 h-4" />}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => { if (confirm(`Er du sikker på at du vil slette ${u.displayName || u.email}?`)) deleteUser.mutate(u.id); }}
                                    className="text-red-400 hover:text-red-300"
                                    data-testid={`button-delete-user-${u.id}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </>
                              )}
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </motion.div>
  );
}
