import { useState, useEffect, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AdminDataProvider } from "@/contexts/AdminDataContext";
import { useWebSocket } from "@/hooks/useWebSocket";
import { toast } from "@/hooks/use-toast";
import { 
  LayoutDashboard, 
  ShoppingCart,
  FileText,
  Target,
  TrendingUp,
  Cpu,
  LogOut,
  Menu,
  BarChart3,
  Users,
  Link2,
  ShieldAlert,
  CalendarDays,
  Zap,
  Search,
  FileCode2,
  Megaphone,
  Wand2,
  Palette,
  BarChart2,
  Mail,
  Wifi,
  Star,
  Webhook,
  Settings,
  Sparkles,
  Handshake,
  Brain,
  Image,
  AlertTriangle,
  Bot,
  type LucideIcon,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import AdminLogin from "./login";
import { ArticleStudio } from "./ArticleStudio";
import { DashboardTab } from "@/components/admin/DashboardTab";
import { SalgSeksjon } from "@/components/admin/SalgSeksjon";
import { InnholdSeksjon } from "@/components/admin/InnholdSeksjon";
import { AutopilotSeksjon } from "@/components/admin/AutopilotSeksjon";
import { MarkedsforingSeksjon } from "@/components/admin/MarkedsforingSeksjon";
import KreativIntelligensTab from "@/components/admin/KreativIntelligensTab";
import PerformanceAnalyticsTab from "@/components/admin/PerformanceAnalyticsTab";
import { AdsPartnersSeksjon } from "@/components/admin/AdsPartnersSeksjon";
import { AnalyseSeksjon } from "@/components/admin/AnalyseSeksjon";
import { SystemSeksjon } from "@/components/admin/SystemSeksjon";
import { ContentReviewPage } from "@/components/admin/ContentReviewPage";
import { OrbWidget } from "@/components/admin/OrbWidget";
import { WelcomeModal } from "@/components/admin/WelcomeModal";
import { ChangelogModal, useChangelogBadge } from "@/components/admin/ChangelogModal";
import { GlobalSearch } from "@/components/admin/GlobalSearch";
import { NotificationBell } from "@/components/admin/NotificationBell";
import { AIProviderStatus } from "@/components/admin/AIProviderStatus";
import { apiRequest } from "@/lib/admin-utils";
import { usePermissions } from "@/hooks/usePermissions";
import { type Section } from "@shared/permissions";
import { ErrorBoundary } from "@/components/admin/shared/ErrorBoundary";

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
  | "autopilot"
  | "markedsforing"
  | "kreativ-intelligens"
  | "ytelsesanalyse"
  | "ads-partners"
  | "analyse"
  | "system"
  | "content-review";

interface SubItem {
  key: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
}

const SECTION_SUB_ITEMS: Partial<Record<ActiveTab, SubItem[]>> = {
  salg: [
    { key: "oversikt", label: "Oversikt", icon: BarChart3 },
    { key: "ordreliste", label: "Ordreliste", icon: ShoppingCart, badge: "orders" },
    { key: "kunder", label: "Kunder", icon: Users },
    { key: "utm", label: "UTM & Attribusjon", icon: Link2 },
    { key: "svindel", label: "Svindel", icon: ShieldAlert, badge: "fraud" },
  ],
  innhold: [
    { key: "bibliotek", label: "Bibliotek", icon: FileText },
    { key: "kalender", label: "Kalender", icon: CalendarDays },
    { key: "seo", label: "SEO", icon: Search },
    { key: "sider", label: "Sider", icon: FileCode2 },
  ],
  autopilot: [
    { key: "oversikt", label: "Oversikt", icon: Zap },
    { key: "sokeord", label: "Søkeord & Planer", icon: Search },
    { key: "innstillinger", label: "Innstillinger & AI-minne", icon: Settings },
    { key: "resultater", label: "Resultater", icon: BarChart3 },
  ],
  markedsforing: [
    { key: "oversikt", label: "Oversikt", icon: Target },
    { key: "kampanjer", label: "Kampanjer", icon: Megaphone },
    { key: "kreativt-verksted", label: "Kreativt Verksted", icon: Palette },
    { key: "autopilot-review", label: "Autopilot Review", icon: Zap },
    { key: "ab-testing", label: "AB-Testing", icon: BarChart2 },
    { key: "malgrupper", label: "Målgrupper", icon: Users },
    { key: "nyhetsbrev", label: "Nyhetsbrev", icon: Mail },
    { key: "intelligence", label: "Intelligence", icon: Sparkles },
    { key: "kampanjesider", label: "Kampanjesider", icon: FileText },
    { key: "url-builder", label: "URL Builder", icon: Link2 },
  ],
  "kreativ-intelligens": [
    { key: "research", label: "Research", icon: Search },
    { key: "product-profiles", label: "Produktprofiler", icon: Target },
    { key: "brandbook", label: "Brandbook", icon: Palette },
    { key: "gallery", label: "Galleri", icon: Image },
    { key: "creative-dna", label: "Kreativ DNA", icon: Sparkles },
    { key: "playbook", label: "Playbook", icon: Star },
    { key: "strategy-briefs", label: "Strategibriefs", icon: Wand2 },
    { key: "url-builder", label: "URL Builder", icon: Link2 },
  ],
  "ytelsesanalyse": [
    { key: "demographics", label: "Demografi", icon: Users },
    { key: "matrix", label: "Ytelsesmatrise", icon: BarChart3 },
    { key: "fatigue", label: "Creative Fatigue", icon: AlertTriangle },
    { key: "landing-pages", label: "Landingssider", icon: Link2 },
    { key: "suggestions", label: "Targeting", icon: Target },
    { key: "reports", label: "AI Rapporter", icon: Sparkles },
  ],
  "ads-partners": [
    { key: "oversikt", label: "Oversikt", icon: BarChart3 },
    { key: "partnere-kampanjer", label: "Partnere & Kampanjer", icon: Users },
    { key: "url-builder", label: "URL Builder", icon: Link2 },
    { key: "sporingsrapporter", label: "Sporingsrapporter", icon: TrendingUp },
    { key: "ai-analyse", label: "AI Analyse", icon: Sparkles },
    { key: "variant-requests", label: "Forespørsler", icon: Handshake },
  ],
  analyse: [
    { key: "trafikk", label: "Trafikk", icon: TrendingUp },
    { key: "innholdsytelse", label: "Innholdsytelse", icon: BarChart3 },
    { key: "seo-rapport", label: "SEO Rapport", icon: Search },
    { key: "llm-rapport", label: "LLM Rapport", icon: Bot },
    { key: "ai-synlighet", label: "AI-synlighet", icon: Bot },
    { key: "besokere", label: "Besøkere", icon: Users },
    { key: "sporing", label: "Sporing", icon: Wifi },
    { key: "anmeldelser", label: "Anmeldelser", icon: Star },
    { key: "rapporter", label: "Rapporter", icon: Sparkles },
  ],
  system: [
    { key: "drift", label: "Drift", icon: Webhook },
    { key: "innstillinger", label: "Innstillinger", icon: Settings },
    { key: "portal", label: "Portal", icon: Users },
    { key: "kommunikasjonslogg", label: "Kommunikasjonslogg", icon: Mail },
    { key: "epostmaler", label: "E-postmaler", icon: FileText },
    { key: "begreper", label: "Begreper", icon: Brain },
  ],
};

const VALID_TABS: ActiveTab[] = [
  "dashboard", "salg", "innhold", "autopilot", "markedsforing", "kreativ-intelligens", "ytelsesanalyse", "ads-partners", "analyse", "system", "content-review"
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
    artikler: "innhold",
    seo: "innhold",
    calendar: "innhold",
    pages: "innhold",
    autopilot: "autopilot",
    produksjon: "autopilot",
    pipeline: "autopilot",
    generate: "autopilot",
    markedsforing: "markedsforing",
    marketing: "markedsforing",
    kampanjer: "markedsforing",
    kampanjebygger: "markedsforing",
    "marketing-center": "markedsforing",
    senter: "markedsforing",
    "ads-manager": "markedsforing",
    annonsestudio: "markedsforing",
    "kreativt-verksted": "markedsforing",
    "autopilot-review": "markedsforing",
    "ab-testing": "markedsforing",
    audiences: "markedsforing",
    malgrupper: "markedsforing",
    newsletter: "markedsforing",
    nyhetsbrev: "markedsforing",
    "kreativ-intelligens": "kreativ-intelligens",
    "creative-intelligence": "kreativ-intelligens",
    intelligence: "kreativ-intelligens",
    brandbook: "kreativ-intelligens",
    "product-profiles": "kreativ-intelligens",
    "creative-dna": "kreativ-intelligens",
    playbook: "kreativ-intelligens",
    "strategy-briefs": "kreativ-intelligens",
    research: "kreativ-intelligens",
    gallery: "kreativ-intelligens",
    ytelsesanalyse: "ytelsesanalyse",
    "performance-analytics": "ytelsesanalyse",
    partnere: "ads-partners",
    "ads-partners": "ads-partners",
    "url-builder": "ads-partners",
    "sporingsrapporter": "ads-partners",
    "ai-analyse": "ads-partners",
    "partnere-kampanjer": "ads-partners",
    "variant-requests": "ads-partners",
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
    rapporter: "analyse",
    reports: "analyse",
    "seo-rapport": "analyse",
    "seo-report": "analyse",
    "llm-rapport": "analyse",
    "llm-report": "analyse",
    "ai-synlighet": "analyse",
    "ai-visibility": "analyse",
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
    portal: "system",
    portalbrukere: "system",
    kommunikasjonslogg: "system",
    epostmaler: "system",
    "email-templates": "system",
    begreper: "system",
    glossary: "system",
    ordliste: "system",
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
    produksjon: "oversikt",
    pipeline: "oversikt",
    generate: "oversikt",
    "ai-minne": "innstillinger",
    "ai-memory": "innstillinger",
    resultater: "resultater",
    results: "resultater",
    seo: "seo",
    "seo-rapport": "seo-rapport",
    "seo-report": "seo-rapport",
    "llm-rapport": "llm-rapport",
    "llm-report": "llm-rapport",
    calendar: "kalender",
    pages: "sider",
    kampanjer: "kampanjer",
    kampanjebygger: "kampanjer",
    "marketing-center": "kampanjer",
    senter: "kampanjer",
    "ads-manager": "kreativt-verksted",
    annonsestudio: "kreativt-verksted",
    "kreativt-verksted": "kreativt-verksted",
    "ab-testing": "ab-testing",
    audiences: "malgrupper",
    malgrupper: "malgrupper",
    nyhetsbrev: "nyhetsbrev",
    newsletter: "nyhetsbrev",
    intelligence: "intelligence",
    "creative-intelligence": "research",
    partnere: "partnere-kampanjer",
    "ads-partners": "oversikt",
    "partnere-kampanjer": "partnere-kampanjer",
    "url-builder": "url-builder",
    "sporingsrapporter": "sporingsrapporter",
    "ai-analyse": "ai-analyse",
    "variant-requests": "variant-requests",
    "kreativ-intelligens": "research",
    ytelsesanalyse: "demographics",
    "performance-analytics": "demographics",
    "product-profiles": "product-profiles",
    "brandbook": "brandbook",
    "creative-dna": "creative-dna",
    "playbook": "playbook",
    "strategy-briefs": "strategy-briefs",
    "research": "research",
    "gallery": "gallery",
    "galleri": "gallery",
    ytelse: "innholdsytelse",
    "content-analytics": "innholdsytelse",
    "content-budget": "innholdsytelse",
    anmeldelser: "anmeldelser",
    reviews: "anmeldelser",
    besokere: "besokere",
    visitors: "besokere",
    sporing: "sporing",
    tracking: "sporing",
    rapporter: "rapporter",
    reports: "rapporter",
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
    portal: "portal",
    portalbrukere: "portal",
    kommunikasjonslogg: "kommunikasjonslogg",
    epostmaler: "epostmaler",
    "email-templates": "epostmaler",
    begreper: "begreper",
    glossary: "begreper",
    ordliste: "begreper",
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
  const [userDisplayName, setUserDisplayName] = useState<string | null>(null);
  const [, setLocation] = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tabFilter, setTabFilter] = useState<{ search?: string; prefillSegment?: any } | null>(null);
  const [studioBriefData, setStudioBriefData] = useState<Record<string, unknown> | null>(null);
  const [subSection, setSubSection] = useState<string | null>(resolveSubSection(initialTab));
  const [changelogOpen, setChangelogOpen] = useState(false);
  const { unreadCount, markAsRead } = useChangelogBadge();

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
  const permissions = usePermissions(userRole);
  const isSuperAdmin = permissions.isSuperAdmin;

  useEffect(() => {
    fetch("/api/admin/session")
      .then(res => res.json())
      .then(data => {
        setIsAuthenticated(data.isAdmin);
        setUserRole(data.role || null);
        setUserDisplayName(data.displayName || null);
      })
      .catch(() => setIsAuthenticated(false));
  }, []);

  const { on: onWsEvent } = useWebSocket();

  useEffect(() => {
    const unsub = onWsEvent("notification:critical", (event) => {
      const { type, title, message } = event.data as { type: string; title: string; message: string };
      toast({
        title: title as string,
        description: message as string,
        variant: "destructive",
      });
    });
    return unsub;
  }, [onWsEvent]);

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

  const handleNavigate = useCallback((tab: string, filter?: any, briefData?: unknown) => {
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
      artikler: "innhold",
      innhold: "innhold",
      calendar: "innhold",
      pages: "innhold",
      seo: "innhold",
      autopilot: "autopilot",
      pipeline: "autopilot",
      produksjon: "autopilot",
      generate: "autopilot",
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
      intelligence: "markedsforing",
      "creative-intelligence": "kreativ-intelligens",
      partnere: "ads-partners",
      "ads-partners": "ads-partners",
      "partnere-kampanjer": "ads-partners",
      "url-builder": "ads-partners",
      "sporingsrapporter": "ads-partners",
      "ai-analyse": "ads-partners",
      "variant-requests": "ads-partners",
      "kreativ-intelligens": "kreativ-intelligens",
      ytelsesanalyse: "ytelsesanalyse",
      "performance-analytics": "ytelsesanalyse",
      annonsestudio: "markedsforing",
      "kreativt-verksted": "markedsforing",
      "autopilot-review": "markedsforing",
      "seo-rapport": "analyse",
      "seo-report": "analyse",
      "llm-rapport": "analyse",
      "llm-report": "analyse",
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
      portal: "system",
      portalbrukere: "system",
      kommunikasjonslogg: "system",
      epostmaler: "system",
      "email-templates": "system",
      begreper: "system",
      glossary: "system",
      ordliste: "system",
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
      "ads-manager": "kreativt-verksted",
      kampanjer: "kampanjer",
      kampanjebygger: "kampanjer",
      annonsestudio: "kreativt-verksted",
      "kreativt-verksted": "kreativt-verksted",
      "marketing-center": "kampanjer",
      senter: "kampanjer",
      "ab-testing": "ab-testing",
      audiences: "malgrupper",
      malgrupper: "malgrupper",
      reviews: "anmeldelser",
      anmeldelser: "anmeldelser",
      rapporter: "rapporter",
      reports: "rapporter",
      nyhetsbrev: "nyhetsbrev",
      newsletter: "nyhetsbrev",
      intelligence: "intelligence",
      "creative-intelligence": "research",
      partnere: "partnere-kampanjer",
      "ads-partners": "oversikt",
      "partnere-kampanjer": "partnere-kampanjer",
      "url-builder": "url-builder",
      "sporingsrapporter": "sporingsrapporter",
      "ai-analyse": "ai-analyse",
      "variant-requests": "variant-requests",
      "kreativ-intelligens": "research",
      ytelsesanalyse: "demographics",
      "performance-analytics": "demographics",
      "product-profiles": "product-profiles",
      "brandbook": "brandbook",
      "creative-dna": "creative-dna",
      "playbook": "playbook",
      "research": "research",
      "gallery": "gallery",
      "galleri": "gallery",
      "strategy-briefs": "strategy-briefs",
      pipeline: "oversikt",
      produksjon: "oversikt",
      generate: "oversikt",
      seo: "seo",
      "seo-rapport": "seo-rapport",
      "seo-report": "seo-rapport",
      "llm-rapport": "llm-rapport",
      "llm-report": "llm-rapport",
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
      kommunikasjonslogg: "kommunikasjonslogg",
      epostmaler: "epostmaler",
      "email-templates": "epostmaler",
      begreper: "begreper",
      glossary: "begreper",
      ordliste: "begreper",
    };

    if (filter?.articleId) {
      setReviewArticleId(filter.articleId);
      setActiveTab("content-review");
      setTabFilter(null);
      setSubSection(null);
      return;
    }

    const mapped = tabMap[tab] || "dashboard";
    setActiveTab(mapped);

    if (filter?.orderId) {
      setTabFilter({ search: filter.orderId, ...filter });
    } else {
      setTabFilter(filter || null);
    }

    setSubSection(subSectionMap[tab] || null);
    if (briefData && typeof briefData === "object") {
      setStudioBriefData(briefData as Record<string, unknown>);
    }
  }, [setActiveTab]);

  const allNavItems: { id: ActiveTab; label: string; icon: LucideIcon; badge?: string; section: Section }[] = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, section: "dashboard" },
    { id: "salg", label: "Salg", icon: ShoppingCart, badge: "orders", section: "salg" },
    { id: "innhold", label: "Artikler", icon: FileText, section: "innhold" },
    { id: "autopilot", label: "Autopilot", icon: Zap, section: "innhold" },
    { id: "markedsforing", label: "Markedsføring", icon: Target, section: "markedsforing" },
    { id: "kreativ-intelligens", label: "Kreativ Intelligens", icon: Brain, section: "markedsforing" },
    { id: "ytelsesanalyse", label: "Ytelsesanalyse", icon: BarChart3, section: "markedsforing" },
    { id: "ads-partners", label: "Ads Partners", icon: Handshake, section: "ads-partners" },
    { id: "analyse", label: "Analyse", icon: TrendingUp, section: "analyse" },
    { id: "system", label: "System", icon: Cpu, badge: "fraud", section: "system" },
  ];

  const mainNavItems = allNavItems.filter(item => permissions.hasAccess(item.section));

  const effectiveSubSection = subSection ?? (SECTION_SUB_ITEMS[activeTab]?.[0]?.key ?? null);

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
          className="fixed top-4 left-4 z-50 lg:hidden bg-[#1C1C1C] text-white p-2 rounded-none"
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
          <div className="p-5 pb-3 border-b border-white/5 flex items-center justify-between">
            <Link href="/">
              <h1 className="text-lg font-serif text-white flex items-center gap-2">
                <span className="text-[#D4AF37]">Royal Tan</span> 
                <span className="text-xs font-sans text-stone-500 bg-white/5 px-1.5 py-0.5 rounded">MatrixCORE</span>
              </h1>
            </Link>
            <NotificationBell onNavigate={handleNavigate} />
          </div>
          <AIProviderStatus />
          
          <nav className="flex-1 overflow-y-auto py-2 px-2" style={{ scrollbarWidth: 'thin', scrollbarColor: '#333 transparent' }}>
            <div className="space-y-0.5">
              {mainNavItems.map((item) => {
                const isActive = activeTab === item.id;
                const subItems = SECTION_SUB_ITEMS[item.id];
                const mainBadgeCount = item.badge && badgeCounts ? (badgeCounts as Record<string, number>)[item.badge] : undefined;

                return (
                  <div key={item.id}>
                    <button
                      onClick={() => {
                        setActiveTab(item.id);
                        setTabFilter(null);
                        setSubSection(null);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2 text-sm text-left transition-all ${
                        isActive
                          ? "bg-white/10 text-white font-medium border-l-2 border-[#D4AF37]"
                          : "text-stone-400 hover:text-white hover:bg-white/5 border-l-2 border-transparent"
                      }`}
                      data-testid={`button-tab-${item.id}`}
                      data-orb-id={`orb-nav-${item.id}`}
                    >
                      <item.icon size={15} className={isActive ? "text-[#D4AF37]" : "text-stone-500"} />
                      <span className="flex-1">{item.label}</span>
                      {mainBadgeCount !== undefined && mainBadgeCount > 0 && !isActive && (
                        <span className="min-w-[18px] h-4 flex items-center justify-center text-[9px] font-bold bg-stone-500 text-white px-1">
                          {mainBadgeCount > 99 ? "99+" : mainBadgeCount}
                        </span>
                      )}
                    </button>

                    {isActive && subItems && (
                      <div className="mt-0.5 mb-1 border-l border-white/10 ml-[22px]">
                        {subItems.map((sub) => {
                          const isSubActive = effectiveSubSection === sub.key;
                          const subBadgeCount = sub.badge && badgeCounts ? (badgeCounts as Record<string, number>)[sub.badge] : undefined;
                          return (
                            <button
                              key={sub.key}
                              onClick={() => {
                                setSubSection(sub.key);
                                setTabFilter(null);
                                setMobileMenuOpen(false);
                              }}
                              className={`w-full flex items-center gap-2.5 pl-3 pr-3 py-1.5 text-xs text-left transition-all ${
                                isSubActive
                                  ? "text-white bg-white/10"
                                  : "text-stone-500 hover:text-stone-200 hover:bg-white/5"
                              }`}
                              data-testid={`subnav-sidebar-${sub.key}`}
                            >
                              <sub.icon size={12} className={isSubActive ? "text-[#D4AF37]" : "text-stone-600"} />
                              <span className="flex-1">{sub.label}</span>
                              {subBadgeCount !== undefined && subBadgeCount > 0 && (
                                <span className="min-w-[18px] h-4 flex items-center justify-center text-[9px] font-bold bg-stone-500 text-white px-1">
                                  {subBadgeCount > 99 ? "99+" : subBadgeCount}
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
            </div>
          </nav>
          
          <div className="p-3 border-t border-white/5 space-y-1">
            <div className="flex items-center gap-2 px-3 py-2 mb-1">
              {userDisplayName && (
                <span className="text-xs text-stone-400 truncate max-w-[120px]" data-testid="text-user-displayname">{userDisplayName}</span>
              )}
              <span className={`inline-flex items-center px-2 py-0.5 text-[10px] font-medium rounded ${
                permissions.isSuperAdmin ? "bg-[#D4AF37]/20 text-[#D4AF37]" :
                permissions.isAdmin ? "bg-stone-500/20 text-stone-300" :
                permissions.role === "editor" ? "bg-[#D4AF37]/20 text-[#D4AF37]" :
                permissions.role === "marketer" ? "bg-stone-500/20 text-stone-300" :
                "bg-stone-500/20 text-stone-400"
              }`} data-testid="text-user-role-badge">
                {permissions.roleLabel}
              </span>
            </div>
            <button
              onClick={() => setChangelogOpen(true)}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-sm text-sm text-left text-stone-400 hover:text-[#D4AF37] hover:bg-white/5 transition-all"
              data-testid="button-changelog"
            >
              <Sparkles size={16} />
              <span className="flex-1">Hva er nytt</span>
              {unreadCount > 0 && (
                <span className="min-w-[18px] h-4 flex items-center justify-center text-[9px] font-bold bg-[#D4AF37] text-[#1C1C1C] px-1 rounded-full" data-testid="badge-changelog">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-sm text-sm text-left text-stone-500 hover:text-stone-400 hover:bg-stone-500/5 transition-all"
              data-testid="button-logout"
            >
              <LogOut size={16} />
              Logg ut
            </button>
          </div>
        </aside>

        <main className="lg:ml-64 flex-1 p-4 lg:p-8 pt-16 lg:pt-8">
          {activeTab === "dashboard" && (
            <ErrorBoundary fallbackTitle="Dashbordet kunne ikke lastes">
              <DashboardTab onNavigate={(tab, filter) => handleNavigate(tab, filter)} onReviewArticle={(articleId) => { setReviewArticleId(articleId); setActiveTab("content-review"); }} />
            </ErrorBoundary>
          )}

          {activeTab === "salg" && permissions.hasAccess("salg") && (
            <ErrorBoundary fallbackTitle="Salgsseksjonen kunne ikke lastes">
              <SalgSeksjon
                initialSection={subSection || undefined}
                initialSearch={tabFilter?.search}
                onNavigate={(tab, filter) => handleNavigate(tab, filter)}
              />
            </ErrorBoundary>
          )}

          {activeTab === "innhold" && permissions.hasAccess("innhold") && (
            <ErrorBoundary fallbackTitle="Innholdsseksjonen kunne ikke lastes">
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
                canEdit={permissions.canEdit}
                canDelete={permissions.canDelete}
              />
            </ErrorBoundary>
          )}

          {activeTab === "autopilot" && permissions.hasAccess("innhold") && (
            <ErrorBoundary fallbackTitle="Autopilot-seksjonen kunne ikke lastes">
              <AutopilotSeksjon
                initialSection={subSection || undefined}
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
            </ErrorBoundary>
          )}

          {activeTab === "markedsforing" && permissions.hasAccess("markedsforing") && (
            <ErrorBoundary fallbackTitle="Markedsføringsseksjonen kunne ikke lastes">
              <MarkedsforingSeksjon
                initialSection={subSection || undefined}
                prefillSegment={tabFilter?.prefillSegment}
                studioBriefData={studioBriefData}
              />
            </ErrorBoundary>
          )}

          {activeTab === "kreativ-intelligens" && permissions.hasAccess("markedsforing") && (
            <ErrorBoundary fallbackTitle="Kreativ Intelligens kunne ikke lastes">
              <KreativIntelligensTab initialSection={subSection || undefined} />
            </ErrorBoundary>
          )}

          {activeTab === "ytelsesanalyse" && permissions.hasAccess("markedsforing") && (
            <ErrorBoundary fallbackTitle="Ytelsesanalyse kunne ikke lastes">
              <PerformanceAnalyticsTab initialSection={subSection || undefined} />
            </ErrorBoundary>
          )}

          {activeTab === "ads-partners" && permissions.hasAccess("ads-partners") && (
            <ErrorBoundary fallbackTitle="Partner-seksjonen kunne ikke lastes">
              <AdsPartnersSeksjon
                initialSection={subSection || undefined}
              />
            </ErrorBoundary>
          )}

          {activeTab === "analyse" && permissions.hasAccess("analyse") && (
            <ErrorBoundary fallbackTitle="Analyseseksjonen kunne ikke lastes">
              <AnalyseSeksjon
                initialSection={subSection || undefined}
                initialSearch={tabFilter?.search}
              />
            </ErrorBoundary>
          )}

          {activeTab === "system" && permissions.hasAccess("system") && (
            <ErrorBoundary fallbackTitle="System-seksjonen kunne ikke lastes">
              <SystemSeksjon
                initialSection={subSection || undefined}
                initialSearch={tabFilter?.search}
                isSuperAdmin={isSuperAdmin}
                onNavigate={(tab, filter) => handleNavigate(tab, filter)}
              />
            </ErrorBoundary>
          )}

          {activeTab === "content-review" && reviewArticleId && (
            <ErrorBoundary fallbackTitle="Innholdsgjennomgangen kunne ikke lastes">
              <ContentReviewPage
                articleId={reviewArticleId}
                onBack={() => { setReviewArticleId(null); setActiveTab("innhold"); }}
              />
            </ErrorBoundary>
          )}
        </main>
      </div>

      <GlobalSearch
        onNavigate={(tab, filter) => handleNavigate(tab, filter)}
        onEditArticle={(article) => {
          setStudioArticle(article);
          setShowArticleStudio(true);
        }}
      />
      <OrbWidget activeTab={activeTab} expandedView={subSection ?? undefined} onNavigate={handleNavigate} />
      <WelcomeModal />
      <ChangelogModal open={changelogOpen} onOpenChange={setChangelogOpen} onRead={markAsRead} />
    </div>
    </AdminDataProvider>
  );
}
