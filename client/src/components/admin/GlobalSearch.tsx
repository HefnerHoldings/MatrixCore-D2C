import { useState, useEffect, useCallback, useRef } from "react";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
} from "@/components/ui/command";
import { Sparkle } from "lucide-react";
import {
  LayoutDashboard,
  ShoppingCart,
  FileText,
  Target,
  TrendingUp,
  Cpu,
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
  BarChart2,
  Mail,
  Wifi,
  Star,
  Webhook,
  Settings,
  Clock,
  Package,
  User,
  Palette,
  Sparkles,
  Handshake,
  Image,
  AlertTriangle,
  Bot,
  Eye,
  Brain,
  type LucideIcon,
} from "lucide-react";

import { useTranslation } from "react-i18next";
interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  navigateKey: string;
}

interface SearchResultOrder {
  id: string;
  wooOrderId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  orderValue: number | null;
  status: string | null;
  createdAt: string;
}

interface SearchResultArticle {
  id: string;
  title: string;
  slug: string;
  status: string;
  publishedAt: string | null;
}

interface SearchResultCustomer {
  id: string;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  totalOrders: number;
  totalRevenue: number;
}

interface GlobalSearchProps {
  onNavigate: (tab: string, filter?: any) => void;
  onEditArticle: (article: any) => void;
}

const RECENT_SEARCHES_KEY = "admin-recent-searches";
const MAX_RECENT = 5;

const ALL_NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, navigateKey: "dashboard" },

  { id: "salg", label: "Salg", icon: ShoppingCart, navigateKey: "salg" },
  { id: t("globalSearch:salgOversikt"), label: t("globalSearch:salgOversikt2"), icon: BarChart3, navigateKey: "salg" },
  { id: "salg-ordreliste", label: "Salg → Ordreliste", icon: ShoppingCart, navigateKey: "ordre" },
  { id: t("globalSearch:salgKunder"), label: t("globalSearch:salgKunder2"), icon: Users, navigateKey: t("globalSearch:kunder") },
  { id: "salg-utm", label: "Salg → UTM & Attribusjon", icon: Link2, navigateKey: "utm" },
  { id: "salg-svindel", label: "Salg → Svindel", icon: ShieldAlert, navigateKey: "svindel" },

  { id: "innhold", label: "Innhold", icon: FileText, navigateKey: "innhold" },
  { id: "innhold-bibliotek", label: "Innhold → Artikler → Bibliotek", icon: FileText, navigateKey: "bibliotek" },
  { id: "innhold-kalender", label: "Innhold → Artikler → Kalender", icon: CalendarDays, navigateKey: "kalender" },
  { id: "innhold-seo", label: "Innhold → Artikler → SEO", icon: Search, navigateKey: "seo" },
  { id: "innhold-sider", label: "Innhold → Artikler → Sider", icon: FileCode2, navigateKey: "sider" },
  { id: "innhold-autopilot-pipeline", label: "Innhold → Autopilot → Pipeline", icon: Zap, navigateKey: t("globalSearch:autopilotOversikt") },
  { id: "innhold-autopilot-sokeord", label: t("globalSearch:innholdAutopilotSoekeordPlaner"), icon: Search, navigateKey: "autopilot-sokeord" },
  { id: t("globalSearch:innholdAutopilotInnstillinger"), label: t("globalSearch:innholdAutopilotInnstillingerAiMinne"), icon: Settings, navigateKey: t("globalSearch:autopilotInnstillinger") },
  { id: "innhold-autopilot-resultater", label: "Innhold → Autopilot → Resultater", icon: BarChart3, navigateKey: "autopilot-resultater" },
  { id: "innhold-autopilot-review", label: "Innhold → Vurderinger → Autopilot Review", icon: Eye, navigateKey: "autopilot-review" },
  { id: "innhold-anmeldelser", label: "Innhold → Vurderinger → Anmeldelser", icon: Star, navigateKey: "anmeldelser" },

  { id: "markedsforing", label: t("globalSearch:markedsfoering"), icon: Target, navigateKey: "markedsforing" },
  { id: t("globalSearch:markedsforingOversikt"), label: t("globalSearch:markedsfoeringKampanjerOversikt"), icon: Target, navigateKey: "markedsforing" },
  { id: t("globalSearch:markedsforingKampanjer"), label: t("globalSearch:markedsfoeringKampanjerKampanjer"), icon: Megaphone, navigateKey: t("globalSearch:kampanjer") },
  { id: "markedsforing-kampanjesider", label: t("globalSearch:markedsfoeringKampanjerKampanjesider"), icon: FileText, navigateKey: "kampanjesider" },
  { id: "markedsforing-nyhetsbrev", label: t("globalSearch:markedsfoeringKampanjerNyhetsbrev"), icon: Mail, navigateKey: "nyhetsbrev" },
  { id: "markedsforing-ab-testing", label: t("globalSearch:markedsfoeringKampanjerAbTesting"), icon: BarChart2, navigateKey: "ab-testing" },
  { id: "markedsforing-malgrupper", label: t("globalSearch:markedsfoeringKampanjerMaalgrupper"), icon: Users, navigateKey: "malgrupper" },
  { id: "markedsforing-kreativt-verksted", label: t("globalSearch:markedsfoeringKreativKreativtVerksted"), icon: Palette, navigateKey: "kreativt-verksted" },
  { id: "markedsforing-ki-research", label: t("globalSearch:markedsfoeringKreativResearch"), icon: Search, navigateKey: "ki-research" },
  { id: "markedsforing-ki-product-profiles", label: t("globalSearch:markedsfoeringKreativProduktprofiler"), icon: Target, navigateKey: "ki-product-profiles" },
  { id: "markedsforing-ki-brandbook", label: t("globalSearch:markedsfoeringKreativBrandbook"), icon: Palette, navigateKey: "ki-brandbook" },
  { id: "markedsforing-ki-gallery", label: t("globalSearch:markedsfoeringKreativGalleri"), icon: Image, navigateKey: "ki-gallery" },
  { id: "markedsforing-ki-creative-dna", label: t("globalSearch:markedsfoeringKreativKreativDna"), icon: Sparkles, navigateKey: "ki-creative-dna" },
  { id: "markedsforing-ki-playbook", label: t("globalSearch:markedsfoeringKreativPlaybook"), icon: Star, navigateKey: "ki-playbook" },
  { id: "markedsforing-ki-strategy-briefs", label: t("globalSearch:markedsfoeringKreativStrategibriefs"), icon: Wand2, navigateKey: "ki-strategy-briefs" },
  { id: t("globalSearch:markedsforingApOversikt"), label: t("globalSearch:markedsfoeringPartnereAnnonserOversikt"), icon: Handshake, navigateKey: t("globalSearch:apOversikt") },
  { id: t("globalSearch:markedsforingApPartnereKampanjer"), label: t("globalSearch:markedsfoeringPartnereAnnonserPartnereKa"), icon: Users, navigateKey: t("globalSearch:apPartnereKampanjer") },
  { id: "markedsforing-ap-sporingsrapporter", label: t("globalSearch:markedsfoeringPartnereAnnonserSporingsra"), icon: TrendingUp, navigateKey: "ap-sporingsrapporter" },
  { id: "markedsforing-ap-ai-analyse", label: t("globalSearch:markedsfoeringPartnereAnnonserAiAnalyse"), icon: Sparkles, navigateKey: "ap-ai-analyse" },
  { id: "markedsforing-ap-variant-requests", label: t("globalSearch:markedsfoeringPartnereAnnonserForespoers"), icon: Handshake, navigateKey: "ap-variant-requests" },
  { id: "markedsforing-pa-demographics", label: t("globalSearch:markedsfoeringYtelseDemografi"), icon: Users, navigateKey: "pa-demographics" },
  { id: "markedsforing-pa-matrix", label: t("globalSearch:markedsfoeringYtelseYtelsesmatrise"), icon: BarChart3, navigateKey: "pa-matrix" },
  { id: "markedsforing-pa-fatigue", label: t("globalSearch:markedsfoeringYtelseCreativeFatigue"), icon: AlertTriangle, navigateKey: "pa-fatigue" },
  { id: "markedsforing-pa-landing-pages", label: t("globalSearch:markedsfoeringYtelseLandingssider"), icon: Link2, navigateKey: "pa-landing-pages" },
  { id: "markedsforing-pa-suggestions", label: t("globalSearch:markedsfoeringYtelseTargeting"), icon: Target, navigateKey: "pa-suggestions" },
  { id: "markedsforing-pa-reports", label: t("globalSearch:markedsfoeringYtelseAiRapporter"), icon: Sparkles, navigateKey: "pa-reports" },

  { id: "innsikt", label: "Innsikt", icon: TrendingUp, navigateKey: "innsikt" },
  { id: "innsikt-trafikk", label: "Innsikt → Trafikk → Trafikk", icon: TrendingUp, navigateKey: "trafikk" },
  { id: "innsikt-besokere", label: t("globalSearch:innsiktTrafikkBesoekere"), icon: Users, navigateKey: "besokere" },
  { id: "innsikt-sporing", label: "Innsikt → Trafikk → Sporing", icon: Wifi, navigateKey: "sporing" },
  { id: "innsikt-innholdsytelse", label: "Innsikt → Innhold & SEO → Innholdsytelse", icon: BarChart3, navigateKey: "innholdsytelse" },
  { id: t("globalSearch:innsiktSeoRapport"), label: t("globalSearch:innsiktInnholdSeoSeoRapport"), icon: Search, navigateKey: t("globalSearch:seoRapport") },
  { id: t("globalSearch:innsiktLlmRapport"), label: t("globalSearch:innsiktInnholdSeoLlmRapport"), icon: Bot, navigateKey: t("globalSearch:llmRapport") },
  { id: "innsikt-ai-synlighet", label: "Innsikt → Innhold & SEO → AI-synlighet", icon: Bot, navigateKey: "ai-synlighet" },
  { id: t("globalSearch:innsiktRapporter"), label: t("globalSearch:innsiktRapporterRapporter"), icon: Sparkles, navigateKey: t("globalSearch:rapporter") },

  { id: "system", label: "System", icon: Cpu, navigateKey: "system" },
  { id: "system-drift", label: t("globalSearch:systemDriftInnstillingerDrift"), icon: Webhook, navigateKey: "drift" },
  { id: t("globalSearch:systemInnstillinger"), label: t("globalSearch:systemDriftInnstillingerInnstillinger"), icon: Settings, navigateKey: t("globalSearch:innstillinger") },
  { id: "system-portal", label: t("globalSearch:systemBrukereKommunikasjonPortal"), icon: Users, navigateKey: "portal" },
  { id: "system-kommunikasjonslogg", label: t("globalSearch:systemBrukereKommunikasjonKommunikasjonslogg"), icon: Mail, navigateKey: "kommunikasjonslogg" },
  { id: "system-epostmaler", label: t("globalSearch:systemBrukereKommunikasjonEPostmaler"), icon: FileText, navigateKey: "epostmaler" },
  { id: "system-url-builder", label: t("globalSearch:systemVerktoeyUrlBuilder"), icon: Link2, navigateKey: "url-builder" },
  { id: "system-begreper", label: t("globalSearch:systemVerktoeyBegreper"), icon: Brain, navigateKey: "begreper" },
];

function getRecentSearches(): string[] {
  try {
    const stored = localStorage.getItem(RECENT_SEARCHES_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

function addRecentSearch(query: string) {
  const recent = getRecentSearches().filter((s) => s !== query);
  recent.unshift(query);
  localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(recent.slice(0, MAX_RECENT)));
}

export function GlobalSearch({ onNavigate, onEditArticle }: GlobalSearchProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<{
    orders: SearchResultOrder[];
    articles: SearchResultArticle[];
    customers: SearchResultCustomer[];
  } | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Task #1136 — naturlig-språk co-pilot-intent. Trigges av `>`-prefiks
  // eller verb-match. Resultatet vises som en handlingsrad øverst.
  const [nlIntent, setNlIntent] = useState<{
    intent: string;
    message: string;
    navigateTo?: string;
    filter?: Record<string, string>;
  } | null>(null);
  const nlAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  useEffect(() => {
    if (open) {
      setRecentSearches(getRecentSearches());
      setQuery("");
      setSearchResults(null);
    }
  }, [open]);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!query || query.trim().length < 2) {
      setSearchResults(null);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/search?q=${encodeURIComponent(query.trim())}`, {
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          setSearchResults(data);
        }
      } catch {
      } finally {
        setIsSearching(false);
      }
    }, 300);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  // Task #1136 — NL-intent. Trigges når query starter med `>` eller matcher
  // et content-verb (publiser/planlegg/generer/oversett/review).
  useEffect(() => {
    const q = query.trim();
    const isCommand =
      q.startsWith(">") ||
      /^\s*(publiser|planlegg|generer|skriv|lag|oversett|review|godkjenn|tildel)\b/i.test(q) ||
      // Spørsmåls-formuleringer (utvidet i runde 3 etter kode-review):
      // «hvilke artikler mangler meta?», «utkast eldre enn 14 dager»,
      // «artikler uten hovedbilde» osv. skal også fyre NL-intent.
      /^\s*(hvilke|hvor mange|finnes|vis|list|hent|hva|hvor)\b/i.test(q) ||
      /\b(mangler|uten)\s+(meta|bilde|hovedbilde)\b/i.test(q) ||
      /\b(utkast|drafts?)\b.*\b(eldre|older|over)\b/i.test(q);
    if (!isCommand || q.length < 3) {
      setNlIntent(null);
      return;
    }
    nlAbortRef.current?.abort();
    const ac = new AbortController();
    nlAbortRef.current = ac;
    const cleanQ = q.replace(/^>\s*/, "");
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/admin/content/nl-command", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ command: cleanQ }),
          signal: ac.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        setNlIntent({
          intent: data.intent,
          message: data.message,
          navigateTo: data.navigateTo,
          filter: data.filter,
        });
      } catch {
        // Aborted eller nettverksfeil — stille fallback.
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [query]);

  const handleNlIntent = useCallback(() => {
    if (!nlIntent || !nlIntent.navigateTo) return;
    setOpen(false);
    onNavigate(nlIntent.navigateTo, nlIntent.filter);
  }, [nlIntent, onNavigate]);

  const handleNavSelect = useCallback(
    (item: NavItem) => {
      setOpen(false);
      onNavigate(item.navigateKey);
    },
    [onNavigate]
  );

  const handleOrderSelect = useCallback(
    (order: SearchResultOrder) => {
      if (query.trim()) addRecentSearch(query.trim());
      setOpen(false);
      onNavigate("ordre", { search: order.phone || order.email });
    },
    [onNavigate, query]
  );

  const handleArticleSelect = useCallback(
    (article: SearchResultArticle) => {
      if (query.trim()) addRecentSearch(query.trim());
      setOpen(false);
      onEditArticle({
        id: article.id,
        title: article.title,
        slug: article.slug,
        status: article.status,
        publishedAt: article.publishedAt,
      });
    },
    [onEditArticle, query]
  );

  const handleCustomerSelect = useCallback(
    (customer: SearchResultCustomer) => {
      if (query.trim()) addRecentSearch(query.trim());
      setOpen(false);
      onNavigate("kunder", { search: customer.phone || customer.email });
    },
    [onNavigate, query]
  );

  const handleRecentSelect = useCallback(
    (term: string) => {
      setQuery(term);
    },
    []
  );

  const filteredNav = query.trim()
    ? ALL_NAV_ITEMS.filter((item) =>
        item.label.toLowerCase().includes(query.toLowerCase())
      )
    : ALL_NAV_ITEMS;

  const hasDataResults =
    searchResults &&
    (searchResults.orders.length > 0 ||
      searchResults.articles.length > 0 ||
      searchResults.customers.length > 0);

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput
        placeholder={t("globalSearch:soekISeksjonerOrdrerArtikler")}
        value={query}
        onValueChange={setQuery}
        data-testid="input-global-search"
      />
      <CommandList className="max-h-[400px]">
        {nlIntent && nlIntent.intent !== "ukjent" && (
          <CommandGroup heading="AI co-pilot">
            <CommandItem
              value={`nl-${nlIntent.intent}`}
              onSelect={handleNlIntent}
              data-testid="search-nl-intent"
            >
              <Sparkle size={14} className="text-violet-500" />
              <div className="flex flex-col flex-1 min-w-0">
                <span className="truncate">{nlIntent.message}</span>
                <span className="text-xs text-stone-400 truncate">
                  Intent: {nlIntent.intent}
                </span>
              </div>
              <span className="text-xs text-violet-600">↵</span>
            </CommandItem>
          </CommandGroup>
        )}
        <CommandEmpty>
          {isSearching ? t("globalSearch:soeker") : "Ingen resultater funnet."}
        </CommandEmpty>

        {!query.trim() && recentSearches.length > 0 && (
          <CommandGroup heading=t("globalSearch:nyligeSoek")>
            {recentSearches.map((term) => (
              <CommandItem
                key={term}
                value={`recent-${term}`}
                onSelect={() => handleRecentSelect(term)}
                data-testid={`search-recent-${term}`}
              >
                <Clock size={14} className="text-stone-400" />
                <span>{term}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {filteredNav.length > 0 && (
          <CommandGroup heading="Navigasjon">
            {filteredNav.slice(0, query.trim() ? 10 : 6).map((item) => (
              <CommandItem
                key={item.id}
                value={`nav-${item.label}`}
                onSelect={() => handleNavSelect(item)}
                data-testid={`search-nav-${item.id}`}
              >
                <item.icon size={14} className="text-stone-400" />
                <span>{item.label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {hasDataResults && (
          <>
            <CommandSeparator />

            {searchResults!.orders.length > 0 && (
              <CommandGroup heading="Ordrer">
                {searchResults!.orders.map((order) => (
                  <CommandItem
                    key={order.id}
                    value={`order-${order.id}-${order.firstName} ${order.lastName}`}
                    onSelect={() => handleOrderSelect(order)}
                    data-testid={`search-order-${order.id}`}
                  >
                    <Package size={14} className="text-stone-400" />
                    <div className="flex flex-col flex-1 min-w-0">
                      <span className="truncate">
                        {order.firstName} {order.lastName}
                      </span>
                      <span className="text-xs text-stone-400 truncate">
                        {order.phone} · {order.email}
                        {order.orderValue ? ` · ${order.orderValue} kr` : ""}
                      </span>
                    </div>
                    <span className="text-xs text-stone-500">{order.status}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {searchResults!.articles.length > 0 && (
              <CommandGroup heading="Artikler">
                {searchResults!.articles.map((article) => (
                  <CommandItem
                    key={article.id}
                    value={`article-${article.id}-${article.title}`}
                    onSelect={() => handleArticleSelect(article)}
                    data-testid={`search-article-${article.id}`}
                  >
                    <FileText size={14} className="text-stone-400" />
                    <div className="flex flex-col flex-1 min-w-0">
                      <span className="truncate">{article.title}</span>
                      <span className="text-xs text-stone-400 truncate">
                        /{article.slug}
                      </span>
                    </div>
                    <span className="text-xs text-stone-500">{article.status}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {searchResults!.customers.length > 0 && (
              <CommandGroup heading="Kunder">
                {searchResults!.customers.map((customer) => (
                  <CommandItem
                    key={customer.id}
                    value={`customer-${customer.id}-${customer.firstName} ${customer.lastName}`}
                    onSelect={() => handleCustomerSelect(customer)}
                    data-testid={`search-customer-${customer.id}`}
                  >
                    <User size={14} className="text-stone-400" />
                    <div className="flex flex-col flex-1 min-w-0">
                      <span className="truncate">
                        {customer.firstName} {customer.lastName}
                      </span>
                      <span className="text-xs text-stone-400 truncate">
                        {customer.phone}
                        {customer.email ? ` · ${customer.email}` : ""}
                        {customer.totalOrders ? ` · ${customer.totalOrders} ordrer` : ""}
                      </span>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </>
        )}
      </CommandList>
      <div className="border-t border-stone-200 px-3 py-2 text-xs text-stone-400 flex items-center gap-4">
        <span>
          <kbd className="bg-stone-100 px-1.5 py-0.5 text-[10px] font-mono border border-stone-200">↑↓</kbd> naviger
        </span>
        <span>
          <kbd className="bg-stone-100 px-1.5 py-0.5 text-[10px] font-mono border border-stone-200">↵</kbd> velg
        </span>
        <span>
          <kbd className="bg-stone-100 px-1.5 py-0.5 text-[10px] font-mono border border-stone-200">esc</kbd> lukk
        </span>
        <span className="ml-auto text-violet-500 flex items-center gap-1">
          <Sparkle size={10} />
          Tips: skriv «&gt; planlegg artikkel om …» for AI co-pilot
        </span>
      </div>
    </CommandDialog>
  );
}
