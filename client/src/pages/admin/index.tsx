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
  Image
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
  views: number;
  categoryId: string | null;
  ctaHeadline?: string | null;
  ctaSubheadline?: string | null;
  ctaCallToAction?: string | null;
}

interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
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

type ActiveTab = "dashboard" | "articles" | "generate" | "keywords" | "categories" | "analytics" | "pages" | "orders" | "media";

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
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Sidevisninger</span>
                <Eye size={20} className="text-[#D4AF37]" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-pageviews">
                {formatNumber(overview?.totalPageViews || 0)}
              </p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Unike besøkende</span>
                <Users size={20} className="text-blue-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-visitors">
                {formatNumber(overview?.uniqueVisitors || 0)}
              </p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Konverteringer</span>
                <MousePointerClick size={20} className="text-green-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-conversions">
                {formatNumber(overview?.totalConversions || 0)}
              </p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm">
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
            <div className="bg-white rounded-xl p-6 shadow-sm">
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
                    <div key={idx} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-stone-900">{displaySource}</span>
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

            <div className="bg-white rounded-xl p-6 shadow-sm">
              <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
                <FileText size={18} className="text-[#D4AF37]" />
                Mest besøkte sider
              </h3>
              {overview?.topPages && overview.topPages.length > 0 ? (
                <div className="space-y-3">
                  {overview.topPages.map((page, idx) => (
                    <div key={idx} className="flex items-center justify-between">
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

          {/* Conversion Funnel */}
          <div className="mt-8 bg-white rounded-xl p-6 shadow-sm">
            <h3 className="font-medium text-[#1C1C1C] mb-6 flex items-center gap-2">
              <TrendingUp size={18} className="text-[#D4AF37]" />
              Konverteringstrakt
            </h3>
            {funnelStats ? (
              <div className="space-y-4">
                <div className="grid grid-cols-4 gap-4">
                  {[
                    { label: "Landinger", value: funnelStats.landing, color: "bg-blue-500" },
                    { label: "Produktvisninger", value: funnelStats.productView, color: "bg-indigo-500" },
                    { label: "Startet bestilling", value: funnelStats.checkoutStart, color: "bg-purple-500" },
                    { label: "Fullført", value: funnelStats.checkoutComplete, color: "bg-green-500" },
                  ].map((step, idx) => (
                    <div key={idx} className="text-center">
                      <div className={`mx-auto w-16 h-16 ${step.color} rounded-full flex items-center justify-center mb-2`}>
                        <span className="text-white font-bold text-lg">{step.value}</span>
                      </div>
                      <p className="text-sm text-stone-600">{step.label}</p>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-center gap-2 mt-4">
                  {funnelStats.dropOffRates.map((drop, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className="text-xs text-stone-500">{drop.step}</span>
                      <span className={`text-xs font-medium px-2 py-0.5 rounded ${drop.rate > 50 ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"}`}>
                        -{drop.rate}%
                      </span>
                      {idx < funnelStats.dropOffRates.length - 1 && <span className="text-stone-300">→</span>}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-stone-500 text-sm text-center py-8">Ingen trakt-data ennå. Data samles automatisk når besøkende navigerer på siden.</p>
            )}
          </div>

          {/* Order KPIs */}
          <div className="mt-8 grid grid-cols-1 md:grid-cols-4 gap-6">
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Totale ordre</span>
                <ShoppingCart size={20} className="text-[#D4AF37]" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]">{orderStats?.totalOrders || 0}</p>
              <p className="text-xs text-green-600 mt-1">{orderStats?.completedOrders || 0} fullført</p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Omsetning</span>
                <DollarSign size={20} className="text-green-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]">{formatCurrency(orderStats?.totalRevenue || 0)}</p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Snitt ordreverdi (AOV)</span>
                <BarChart3 size={20} className="text-purple-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]">{formatCurrency(orderStats?.averageOrderValue || 0)}</p>
            </div>

            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Feilede ordre</span>
                <AlertTriangle size={20} className="text-red-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]">{orderStats?.failedOrders || 0}</p>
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
              className="w-full bg-[#D4AF37] hover:bg-[#C4A030] text-black"
              data-testid="button-generate-keywords"
            >
              {isGenerating ? (
                <>
                  <Sparkles size={16} className="mr-2 animate-spin" />
                  Genererer...
                </>
              ) : (
                <>
                  <Sparkles size={16} className="mr-2" />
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

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedArticle, setGeneratedArticle] = useState<GeneratedArticle | null>(null);
  const [keyword, setKeyword] = useState("");
  const [articleLength, setArticleLength] = useState<"short" | "medium" | "long">("medium");
  const [editingArticle, setEditingArticle] = useState<Article | null>(null);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategorySlug, setNewCategorySlug] = useState("");
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [, setLocation] = useLocation();
  
  const queryClient = useQueryClient();

  useEffect(() => {
    fetch("/api/admin/session")
      .then(res => res.json())
      .then(data => setIsAuthenticated(data.isAdmin))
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
    mutationFn: async (category: { name: string; slug: string }) => {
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

  const tabs = [
    { id: "dashboard" as const, label: "Dashboard", icon: LayoutDashboard },
    { id: "analytics" as const, label: "Analyse", icon: BarChart3 },
    { id: "orders" as const, label: "Ordre", icon: ShoppingCart },
    { id: "articles" as const, label: "Artikler", icon: FileText },
    { id: "media" as const, label: "Media", icon: Image },
    { id: "pages" as const, label: "Sider", icon: FileCode },
    { id: "generate" as const, label: "Generer", icon: Sparkles },
    { id: "keywords" as const, label: "Søkeord", icon: Search },
    { id: "categories" as const, label: "Kategorier", icon: Tag },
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

  return (
    <div className="min-h-screen bg-stone-100 font-sans">
      <div className="flex">
        <aside className="w-64 bg-[#1C1C1C] min-h-screen p-6 fixed flex flex-col">
          <Link href="/">
            <h1 className="text-xl font-serif text-white mb-8">
              <span className="text-[#D4AF37]">Royal Tan</span> Admin
            </h1>
          </Link>
          
          <nav className="space-y-2 flex-1">
            {tabs.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg text-left transition-all ${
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
              <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Dashboard</h2>
              
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-stone-500 text-sm">Totalt artikler</span>
                    <FileText size={20} className="text-[#D4AF37]" />
                  </div>
                  <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-total-articles">
                    {stats?.totalArticles || 0}
                  </p>
                </div>
                
                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-stone-500 text-sm">Publisert</span>
                    <CheckCircle size={20} className="text-green-500" />
                  </div>
                  <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-published-articles">
                    {stats?.publishedArticles || 0}
                  </p>
                </div>
                
                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-stone-500 text-sm">Utkast</span>
                    <Edit size={20} className="text-orange-500" />
                  </div>
                  <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-draft-articles">
                    {stats?.draftArticles || 0}
                  </p>
                </div>
                
                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-stone-500 text-sm">Totale visninger</span>
                    <TrendingUp size={20} className="text-blue-500" />
                  </div>
                  <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-total-views">
                    {stats?.totalViews || 0}
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-xl p-6 shadow-sm">
                <h3 className="font-medium text-[#1C1C1C] mb-4">Siste artikler</h3>
                <div className="space-y-3">
                  {articles?.slice(0, 5).map(article => (
                    <div key={article.id} className="flex items-center justify-between py-2 border-b border-stone-100 last:border-0">
                      <div>
                        <p className="font-medium text-[#1C1C1C]">{article.title}</p>
                        <p className="text-sm text-stone-500">
                          {new Date(article.createdAt).toLocaleDateString("nb-NO")}
                        </p>
                      </div>
                      <span className={`px-2 py-1 rounded text-xs font-medium ${
                        article.status === "published" 
                          ? "bg-green-100 text-green-700"
                          : article.status === "scheduled"
                          ? "bg-blue-100 text-blue-700"
                          : "bg-stone-100 text-stone-700"
                      }`}>
                        {article.status === "published" ? "Publisert" : article.status === "scheduled" ? "Planlagt" : "Utkast"}
                      </span>
                    </div>
                  ))}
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
                <Button 
                  onClick={() => setActiveTab("generate")}
                  className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                  data-testid="button-new-article"
                >
                  <Plus size={16} className="mr-2" />
                  Ny artikkel
                </Button>
              </div>

              <div className="bg-white rounded-xl shadow-sm overflow-hidden">
                <table className="w-full">
                  <thead className="bg-stone-50 border-b border-stone-200">
                    <tr>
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
                      <tr key={article.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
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
                      className="w-full bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                      data-testid="button-generate"
                    >
                      {isGenerating ? (
                        <>
                          <Sparkles size={16} className="mr-2 animate-spin" />
                          Genererer...
                        </>
                      ) : (
                        <>
                          <Sparkles size={16} className="mr-2" />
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
                          data-testid="button-save-draft"
                        >
                          Lagre som utkast
                        </Button>
                        <Button
                          onClick={() => handleSaveGeneratedArticle("published")}
                          size="sm"
                          className="bg-green-600 hover:bg-green-700 text-white"
                          data-testid="button-publish-now"
                        >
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
            <AnalyticsTab />
          )}

          {activeTab === "orders" && (
            <OrdersTab />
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

          {activeTab === "pages" && (
            <PagesTab />
          )}

          {activeTab === "categories" && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Kategorier</h2>
              
              <div className="grid lg:grid-cols-2 gap-8">
                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <h3 className="font-medium text-[#1C1C1C] mb-4">Ny kategori</h3>
                  
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Navn</label>
                      <Input
                        value={newCategoryName}
                        onChange={(e) => {
                          setNewCategoryName(e.target.value);
                          setNewCategorySlug(e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, ""));
                        }}
                        placeholder="f.eks. Hudpleie"
                        data-testid="input-category-name"
                      />
                    </div>
                    
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Slug (URL)</label>
                      <Input
                        value={newCategorySlug}
                        onChange={(e) => setNewCategorySlug(e.target.value)}
                        placeholder="f.eks. hudpleie"
                        data-testid="input-category-slug"
                      />
                    </div>
                    
                    <Button
                      onClick={() => createCategoryMutation.mutate({ name: newCategoryName, slug: newCategorySlug })}
                      disabled={!newCategoryName.trim() || !newCategorySlug.trim()}
                      className="w-full bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                      data-testid="button-create-category"
                    >
                      Opprett kategori
                    </Button>
                  </div>
                </div>

                <div className="bg-white rounded-xl p-6 shadow-sm">
                  <h3 className="font-medium text-[#1C1C1C] mb-4">Eksisterende kategorier</h3>
                  
                  {categories && categories.length > 0 ? (
                    <div className="space-y-2">
                      {categories.map(category => (
                        <div 
                          key={category.id} 
                          className="flex items-center justify-between p-3 bg-stone-50 rounded-lg"
                        >
                          <div>
                            <p className="font-medium text-[#1C1C1C]">{category.name}</p>
                            <p className="text-sm text-stone-500">/{category.slug}</p>
                          </div>
                          <a 
                            href={`/${category.slug}`}
                            target="_blank"
                            className="text-[#D4AF37] hover:underline text-sm"
                          >
                            Se artikler
                          </a>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-stone-500">Ingen kategorier opprettet ennå.</p>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </main>
      </div>
    </div>
  );
}
