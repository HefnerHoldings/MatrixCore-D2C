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
  Eye,
  Network,
  type LucideIcon,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import AdminLogin from "./login";
import { ArticleStudio } from "./ArticleStudio";
import { DashboardTab } from "@/components/admin/DashboardTab";
import { SalgSeksjon } from "@/components/admin/SalgSeksjon";
import { CustomerHub } from "./CustomerHub";
import { InnholdSeksjon } from "@/components/admin/InnholdSeksjon";
import { MarkedsforingSeksjon } from "@/components/admin/MarkedsforingSeksjon";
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
  | "markedsforing"
  | "innsikt"
  | "system"
  | "content-review";

interface SubItem {
  key: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
  group?: string;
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
    { key: "bibliotek", label: "Bibliotek", icon: FileText, group: "Artikler" },
    { key: "kalender", label: "Kalender", icon: CalendarDays, group: "Artikler" },
    { key: "clusters", label: "Topic Clusters", icon: Network, group: "Artikler" },
    { key: "seo", label: "SEO", icon: Search, group: "Artikler" },
    { key: "sider", label: "Sider", icon: FileCode2, group: "Artikler" },
    { key: "bildelogg", label: "Bildelogg", icon: Image, group: "Artikler" },
    { key: "autopilot-oversikt", label: "Pipeline", icon: Zap, group: "Autopilot" },
    { key: "autopilot-sokeord", label: "Søkeord & Planer", icon: Search, group: "Autopilot" },
    { key: "autopilot-innstillinger", label: "Innstillinger & AI-minne", icon: Settings, group: "Autopilot" },
    { key: "autopilot-resultater", label: "Resultater", icon: BarChart3, group: "Autopilot" },
    { key: "autopilot-review", label: "Autopilot Review", icon: Eye, group: "Vurderinger" },
    { key: "anmeldelser", label: "Anmeldelser", icon: Star, group: "Vurderinger" },
  ],
  markedsforing: [
    { key: "oversikt", label: "Oversikt", icon: Target, group: "Kampanjer" },
    { key: "kampanjer", label: "Kampanjer", icon: Megaphone, group: "Kampanjer" },
    { key: "drift", label: "Driftsoversikt", icon: BarChart3, group: "Kampanjer" },
    { key: "kampanjesider", label: "Kampanjesider", icon: FileText, group: "Kampanjer" },
    { key: "nyhetsbrev", label: "Nyhetsbrev", icon: Mail, group: "Kampanjer" },
    { key: "ab-testing", label: "AB-Testing", icon: BarChart2, group: "Kampanjer" },
    { key: "malgrupper", label: "Målgrupper", icon: Users, group: "Kampanjer" },
    { key: "kreativt-verksted", label: "Kreativt Verksted", icon: Palette, group: "Kreativ" },
    { key: "ki-research", label: "Research", icon: Search, group: "Kreativ" },
    { key: "ki-product-profiles", label: "Produktprofiler", icon: Target, group: "Kreativ" },
    { key: "ki-brandbook", label: "Brandbook", icon: Palette, group: "Kreativ" },
    { key: "ki-gallery", label: "Galleri", icon: Image, group: "Kreativ" },
    { key: "ki-creative-dna", label: "Kreativ DNA", icon: Sparkles, group: "Kreativ" },
    { key: "ki-playbook", label: "Playbook", icon: Star, group: "Kreativ" },
    { key: "ki-strategy-briefs", label: "Strategibriefs", icon: Wand2, group: "Kreativ" },
    { key: "ap-oversikt", label: "Partner Oversikt", icon: Handshake, group: "Partnere & Annonser" },
    { key: "ap-partnere-kampanjer", label: "Partnere & Kampanjer", icon: Users, group: "Partnere & Annonser" },
    { key: "ap-sporingsrapporter", label: "Sporingsrapporter", icon: TrendingUp, group: "Partnere & Annonser" },
    { key: "ap-ai-analyse", label: "AI Analyse", icon: Sparkles, group: "Partnere & Annonser" },
    { key: "ap-variant-requests", label: "Forespørsler", icon: Handshake, group: "Partnere & Annonser" },
    { key: "pa-demographics", label: "Demografi", icon: Users, group: "Ytelse" },
    { key: "pa-matrix", label: "Ytelsesmatrise", icon: BarChart3, group: "Ytelse" },
    { key: "pa-fatigue", label: "Creative Fatigue", icon: AlertTriangle, group: "Ytelse" },
    { key: "pa-landing-pages", label: "Landingssider", icon: Link2, group: "Ytelse" },
    { key: "pa-suggestions", label: "Targeting", icon: Target, group: "Ytelse" },
    { key: "pa-reports", label: "AI Rapporter", icon: Sparkles, group: "Ytelse" },
  ],
  innsikt: [
    { key: "trafikk", label: "Trafikk", icon: TrendingUp, group: "Trafikk" },
    { key: "besokere", label: "Besøkere", icon: Users, group: "Trafikk" },
    { key: "sporing", label: "Sporing", icon: Wifi, group: "Trafikk" },
    { key: "innholdsytelse", label: "Innholdsytelse", icon: BarChart3, group: "Innhold & SEO" },
    { key: "seo-rapport", label: "SEO Rapport", icon: Search, group: "Innhold & SEO" },
    { key: "llm-rapport", label: "LLM Rapport", icon: Bot, group: "Innhold & SEO" },
    { key: "ai-synlighet", label: "AI-synlighet", icon: Bot, group: "Innhold & SEO" },
    { key: "rapporter", label: "Rapporter", icon: Sparkles, group: "Rapporter" },
  ],
  system: [
    { key: "drift", label: "Drift", icon: Webhook, group: "Drift & Innstillinger" },
    { key: "innstillinger", label: "Innstillinger", icon: Settings, group: "Drift & Innstillinger" },
    { key: "portal", label: "Portal", icon: Users, group: "Brukere & Kommunikasjon" },
    { key: "kommunikasjonslogg", label: "Kommunikasjonslogg", icon: Mail, group: "Brukere & Kommunikasjon" },
    { key: "epostmaler", label: "E-postmaler", icon: FileText, group: "Brukere & Kommunikasjon" },
    { key: "url-builder", label: "URL Builder", icon: Link2, group: "Verktøy" },
    { key: "begreper", label: "Begreper", icon: Brain, group: "Verktøy" },
  ],
};

const VALID_TABS: ActiveTab[] = [
  "dashboard", "salg", "innhold", "markedsforing", "innsikt", "system", "content-review",
];

const LEGACY_TAB_MAP: Record<string, ActiveTab> = {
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
  kalender: "innhold",
  pages: "innhold",
  sider: "innhold",
  bildelogg: "innhold",
  "image-log": "innhold",
  autopilot: "innhold",
  produksjon: "innhold",
  pipeline: "innhold",
  generate: "innhold",
  "autopilot-review": "innhold",
  anmeldelser: "innhold",
  reviews: "innhold",

  markedsforing: "markedsforing",
  marketing: "markedsforing",
  kampanjer: "markedsforing",
  kampanjebygger: "markedsforing",
  kampanjesider: "markedsforing",
  "marketing-center": "markedsforing",
  senter: "markedsforing",
  "ads-manager": "markedsforing",
  annonsestudio: "markedsforing",
  "kreativt-verksted": "markedsforing",
  "ab-testing": "markedsforing",
  audiences: "markedsforing",
  malgrupper: "markedsforing",
  newsletter: "markedsforing",
  nyhetsbrev: "markedsforing",
  "kreativ-intelligens": "markedsforing",
  "creative-intelligence": "markedsforing",
  intelligence: "markedsforing",
  brandbook: "markedsforing",
  "product-profiles": "markedsforing",
  "creative-dna": "markedsforing",
  playbook: "markedsforing",
  "strategy-briefs": "markedsforing",
  research: "markedsforing",
  gallery: "markedsforing",
  galleri: "markedsforing",
  ytelsesanalyse: "markedsforing",
  "performance-analytics": "markedsforing",
  partnere: "markedsforing",
  "ads-partners": "markedsforing",
  "partnere-kampanjer": "markedsforing",
  "sporingsrapporter": "markedsforing",
  "ai-analyse": "markedsforing",
  "variant-requests": "markedsforing",

  ytelse: "innsikt",
  "content-analytics": "innsikt",
  "content-budget": "innsikt",
  analyse: "innsikt",
  innsikt: "innsikt",
  analytics: "innsikt",
  "advanced-analytics": "innsikt",
  avansert: "innsikt",
  trafikk: "innsikt",
  besokere: "innsikt",
  visitors: "innsikt",
  sporing: "innsikt",
  tracking: "innsikt",
  rapporter: "innsikt",
  reports: "innsikt",
  "seo-rapport": "innsikt",
  "seo-report": "innsikt",
  "llm-rapport": "innsikt",
  "llm-report": "innsikt",
  "ai-synlighet": "innsikt",
  "ai-visibility": "innsikt",
  innholdsytelse: "innsikt",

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
  "url-builder": "system",

  "content-review": "content-review",
};

const LEGACY_SUBSECTION_MAP: Record<string, string> = {
  // Salg
  ordre: "ordreliste",
  orders: "ordreliste",
  ordreliste: "ordreliste",
  kunder: "kunder",
  customers: "kunder",
  svindel: "svindel",
  fraud: "svindel",
  utm: "utm",
  attribution: "utm",

  // Innhold — Artikler
  bibliotek: "bibliotek",
  artikler: "bibliotek",
  articles: "bibliotek",
  innhold: "bibliotek",
  kalender: "kalender",
  calendar: "kalender",
  clusters: "clusters",
  "topic-clusters": "clusters",
  seo: "seo",
  sider: "sider",
  pages: "sider",
  bildelogg: "bildelogg",
  "image-log": "bildelogg",

  // Innhold — Autopilot
  autopilot: "autopilot-oversikt",
  produksjon: "autopilot-oversikt",
  pipeline: "autopilot-oversikt",
  generate: "autopilot-oversikt",
  "autopilot-oversikt": "autopilot-oversikt",
  sokeord: "autopilot-sokeord",
  plans: "autopilot-sokeord",
  planer: "autopilot-sokeord",
  "autopilot-sokeord": "autopilot-sokeord",
  "ai-minne": "autopilot-innstillinger",
  "ai-memory": "autopilot-innstillinger",
  "autopilot-innstillinger": "autopilot-innstillinger",
  resultater: "autopilot-resultater",
  results: "autopilot-resultater",
  "autopilot-resultater": "autopilot-resultater",

  // Innhold — Vurderinger
  "autopilot-review": "autopilot-review",
  anmeldelser: "anmeldelser",
  reviews: "anmeldelser",

  // Markedsføring — Kampanjer
  oversikt: "oversikt",
  marketing: "oversikt",
  markedsforing: "oversikt",
  kampanjer: "kampanjer",
  kampanjebygger: "kampanjer",
  "marketing-center": "kampanjer",
  senter: "kampanjer",
  kampanjesider: "kampanjesider",
  "campaign-pages": "kampanjesider",
  nyhetsbrev: "nyhetsbrev",
  newsletter: "nyhetsbrev",
  "ab-testing": "ab-testing",
  audiences: "malgrupper",
  malgrupper: "malgrupper",

  // Markedsføring — Kreativ
  "ads-manager": "kreativt-verksted",
  annonsestudio: "kreativt-verksted",
  "kreativt-verksted": "kreativt-verksted",
  "kreativ-intelligens": "ki-research",
  "creative-intelligence": "ki-research",
  intelligence: "ki-research",
  research: "ki-research",
  "ki-research": "ki-research",
  "product-profiles": "ki-product-profiles",
  produktprofiler: "ki-product-profiles",
  "ki-product-profiles": "ki-product-profiles",
  brandbook: "ki-brandbook",
  "ki-brandbook": "ki-brandbook",
  gallery: "ki-gallery",
  galleri: "ki-gallery",
  "ki-gallery": "ki-gallery",
  "creative-dna": "ki-creative-dna",
  "kreativ-dna": "ki-creative-dna",
  "ki-creative-dna": "ki-creative-dna",
  playbook: "ki-playbook",
  "ki-playbook": "ki-playbook",
  "strategy-briefs": "ki-strategy-briefs",
  strategibriefs: "ki-strategy-briefs",
  "ki-strategy-briefs": "ki-strategy-briefs",

  // Markedsføring — Partnere & Annonser
  partnere: "ap-partnere-kampanjer",
  "ads-partners": "ap-oversikt",
  "ap-oversikt": "ap-oversikt",
  "partnere-kampanjer": "ap-partnere-kampanjer",
  "ap-partnere-kampanjer": "ap-partnere-kampanjer",
  sporingsrapporter: "ap-sporingsrapporter",
  "ap-sporingsrapporter": "ap-sporingsrapporter",
  "ai-analyse": "ap-ai-analyse",
  "ap-ai-analyse": "ap-ai-analyse",
  "variant-requests": "ap-variant-requests",
  "ap-variant-requests": "ap-variant-requests",

  // Markedsføring — Ytelse
  ytelsesanalyse: "pa-demographics",
  "performance-analytics": "pa-demographics",
  demographics: "pa-demographics",
  demografi: "pa-demographics",
  "pa-demographics": "pa-demographics",
  matrix: "pa-matrix",
  ytelsesmatrise: "pa-matrix",
  "pa-matrix": "pa-matrix",
  fatigue: "pa-fatigue",
  "creative-fatigue": "pa-fatigue",
  "pa-fatigue": "pa-fatigue",
  "landing-pages": "pa-landing-pages",
  landingssider: "pa-landing-pages",
  "pa-landing-pages": "pa-landing-pages",
  suggestions: "pa-suggestions",
  targeting: "pa-suggestions",
  "pa-suggestions": "pa-suggestions",
  "pa-reports": "pa-reports",

  // Innsikt
  ytelse: "innholdsytelse",
  "content-analytics": "innholdsytelse",
  "content-budget": "innholdsytelse",
  innholdsytelse: "innholdsytelse",
  trafikk: "trafikk",
  analyse: "trafikk",
  analytics: "trafikk",
  "advanced-analytics": "trafikk",
  avansert: "trafikk",
  besokere: "besokere",
  visitors: "besokere",
  sporing: "sporing",
  tracking: "sporing",
  "seo-rapport": "seo-rapport",
  "seo-report": "seo-rapport",
  "llm-rapport": "llm-rapport",
  "llm-report": "llm-rapport",
  "ai-synlighet": "ai-synlighet",
  "ai-visibility": "ai-synlighet",
  rapporter: "rapporter",
  reports: "rapporter",

  // System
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
  "url-builder": "url-builder",
};

function resolveInitialTab(initialTab?: string, initialReviewArticleId?: string): ActiveTab {
  if (initialReviewArticleId) return "content-review";
  if (!initialTab) return "dashboard";
  return LEGACY_TAB_MAP[initialTab] ?? "dashboard";
}

function resolveSubSection(initialTab?: string): string | null {
  if (!initialTab) return null;
  return LEGACY_SUBSECTION_MAP[initialTab] ?? null;
}

export default function AdminDashboard({
  initialTab,
  initialReviewArticleId,
  initialCampaignHubId,
  initialDriftView,
  initialCustomerHubId,
}: {
  initialTab?: string;
  initialReviewArticleId?: string;
  initialCampaignHubId?: string;
  initialDriftView?: boolean;
  initialCustomerHubId?: string;
} = {}) {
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
    if (filter?.articleId) {
      setReviewArticleId(filter.articleId);
      setActiveTab("content-review");
      setTabFilter(null);
      setSubSection(null);
      return;
    }

    const mapped = LEGACY_TAB_MAP[tab] || "dashboard";
    setActiveTab(mapped);

    if (filter?.orderId) {
      setTabFilter({ search: filter.orderId, ...filter });
    } else {
      setTabFilter(filter || null);
    }

    setSubSection(LEGACY_SUBSECTION_MAP[tab] || null);
    if (briefData && typeof briefData === "object") {
      setStudioBriefData(briefData as Record<string, unknown>);
    }
  }, [setActiveTab]);

  const allNavItems: { id: ActiveTab; label: string; icon: LucideIcon; badge?: string; section: Section }[] = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, section: "dashboard" },
    { id: "salg", label: "Salg", icon: ShoppingCart, badge: "orders", section: "salg" },
    { id: "innhold", label: "Innhold", icon: FileText, section: "innhold" },
    { id: "markedsforing", label: "Markedsføring", icon: Target, section: "markedsforing" },
    { id: "innsikt", label: "Innsikt", icon: TrendingUp, section: "innsikt" },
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
                        {subItems.map((sub, idx) => {
                          const isSubActive = effectiveSubSection === sub.key;
                          const subBadgeCount = sub.badge && badgeCounts ? (badgeCounts as Record<string, number>)[sub.badge] : undefined;
                          const prevGroup = idx > 0 ? subItems[idx - 1].group : undefined;
                          const showGroupHeader = sub.group && sub.group !== prevGroup;
                          return (
                            <div key={sub.key}>
                              {showGroupHeader && (
                                <div
                                  className={`pl-3 pr-3 ${idx === 0 ? "pt-1" : "pt-2"} pb-0.5 text-[9px] font-semibold uppercase tracking-wider text-stone-600`}
                                  data-testid={`subnav-group-${sub.group?.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                                >
                                  {sub.group}
                                </div>
                              )}
                              <button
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
                            </div>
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
              <DashboardTab onNavigate={(tab, filter) => handleNavigate(tab, filter)} onReviewArticle={(articleId) => { setLocation(`/admin/innhold/${articleId}`); }} />
            </ErrorBoundary>
          )}

          {activeTab === "salg" && permissions.hasAccess("salg") && (
            <ErrorBoundary fallbackTitle="Salgsseksjonen kunne ikke lastes">
              {initialCustomerHubId ? (
                <CustomerHub customerId={initialCustomerHubId} />
              ) : (
                <SalgSeksjon
                  initialSection={subSection || undefined}
                  initialSearch={tabFilter?.search}
                  onNavigate={(tab, filter) => handleNavigate(tab, filter)}
                />
              )}
            </ErrorBoundary>
          )}

          {activeTab === "innhold" && permissions.hasAccess("innhold") && (
            <ErrorBoundary fallbackTitle="Innholdsseksjonen kunne ikke lastes">
              <InnholdSeksjon
                initialSection={effectiveSubSection || undefined}
                articles={articles}
                selectedArticleIds={selectedArticleIds}
                setSelectedArticleIds={setSelectedArticleIds}
                onEditArticle={(article) => {
                  setLocation(`/admin/innhold/${article.id}`);
                }}
                onNewArticle={() => {
                  setStudioArticle(null);
                  setShowArticleStudio(true);
                }}
                onReviewArticle={(articleId) => {
                  setLocation(`/admin/innhold/${articleId}`);
                }}
                canEdit={permissions.canEdit}
                canDelete={permissions.canDelete}
              />
            </ErrorBoundary>
          )}

          {activeTab === "markedsforing" && permissions.hasAccess("markedsforing") && (
            <ErrorBoundary fallbackTitle="Markedsføringsseksjonen kunne ikke lastes">
              <MarkedsforingSeksjon
                initialSection={effectiveSubSection || undefined}
                prefillSegment={tabFilter?.prefillSegment}
                studioBriefData={studioBriefData}
                campaignHubId={initialCampaignHubId}
                showDrift={initialDriftView}
              />
            </ErrorBoundary>
          )}

          {activeTab === "innsikt" && permissions.hasAccess("innsikt") && (
            <ErrorBoundary fallbackTitle="Innsiktseksjonen kunne ikke lastes">
              <AnalyseSeksjon
                initialSection={effectiveSubSection || undefined}
                initialSearch={tabFilter?.search}
              />
            </ErrorBoundary>
          )}

          {activeTab === "system" && permissions.hasAccess("system") && (
            <ErrorBoundary fallbackTitle="System-seksjonen kunne ikke lastes">
              <SystemSeksjon
                initialSection={effectiveSubSection || undefined}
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
