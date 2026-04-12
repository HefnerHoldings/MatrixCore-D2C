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
  type LucideIcon,
} from "lucide-react";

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
  { id: "salg-oversikt", label: "Salg → Oversikt", icon: BarChart3, navigateKey: "salg" },
  { id: "salg-ordreliste", label: "Salg → Ordreliste", icon: ShoppingCart, navigateKey: "ordre" },
  { id: "salg-kunder", label: "Salg → Kunder", icon: Users, navigateKey: "kunder" },
  { id: "salg-utm", label: "Salg → UTM & Attribusjon", icon: Link2, navigateKey: "utm" },
  { id: "salg-svindel", label: "Salg → Svindel", icon: ShieldAlert, navigateKey: "svindel" },
  { id: "innhold", label: "Innhold", icon: FileText, navigateKey: "innhold" },
  { id: "innhold-bibliotek", label: "Innhold → Bibliotek", icon: FileText, navigateKey: "innhold" },
  { id: "innhold-kalender", label: "Innhold → Kalender", icon: CalendarDays, navigateKey: "calendar" },
  { id: "innhold-produksjon", label: "Innhold → Produksjon", icon: Zap, navigateKey: "produksjon" },
  { id: "innhold-seo", label: "Innhold → SEO", icon: Search, navigateKey: "seo" },
  { id: "innhold-sider", label: "Innhold → Sider", icon: FileCode2, navigateKey: "pages" },
  { id: "markedsforing", label: "Markedsføring", icon: Target, navigateKey: "markedsforing" },
  { id: "markedsforing-oversikt", label: "Markedsføring → Oversikt", icon: Target, navigateKey: "markedsforing" },
  { id: "markedsforing-kampanjer", label: "Markedsføring → Kampanjer", icon: Megaphone, navigateKey: "kampanjer" },
  { id: "markedsforing-annonsestudio", label: "Markedsføring → Annonsestudio", icon: Wand2, navigateKey: "annonsestudio" },
  { id: "markedsforing-ab-testing", label: "Markedsføring → AB-Testing", icon: BarChart2, navigateKey: "ab-testing" },
  { id: "markedsforing-malgrupper", label: "Markedsføring → Målgrupper", icon: Users, navigateKey: "malgrupper" },
  { id: "markedsforing-nyhetsbrev", label: "Markedsføring → Nyhetsbrev", icon: Mail, navigateKey: "nyhetsbrev" },
  { id: "analyse", label: "Analyse", icon: TrendingUp, navigateKey: "analyse" },
  { id: "analyse-trafikk", label: "Analyse → Trafikk", icon: TrendingUp, navigateKey: "avansert" },
  { id: "analyse-innholdsytelse", label: "Analyse → Innholdsytelse", icon: BarChart3, navigateKey: "ytelse" },
  { id: "analyse-besokere", label: "Analyse → Besøkere", icon: Users, navigateKey: "besokere" },
  { id: "analyse-sporing", label: "Analyse → Sporing", icon: Wifi, navigateKey: "sporing" },
  { id: "analyse-anmeldelser", label: "Analyse → Anmeldelser", icon: Star, navigateKey: "anmeldelser" },
  { id: "system", label: "System", icon: Cpu, navigateKey: "system" },
  { id: "system-drift", label: "System → Drift", icon: Webhook, navigateKey: "drift" },
  { id: "system-innstillinger", label: "System → Innstillinger", icon: Settings, navigateKey: "innstillinger" },
  { id: "system-portal", label: "System → Portal", icon: Users, navigateKey: "portal" },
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
        placeholder="Søk i seksjoner, ordrer, artikler, kunder..."
        value={query}
        onValueChange={setQuery}
        data-testid="input-global-search"
      />
      <CommandList className="max-h-[400px]">
        <CommandEmpty>
          {isSearching ? "Søker..." : "Ingen resultater funnet."}
        </CommandEmpty>

        {!query.trim() && recentSearches.length > 0 && (
          <CommandGroup heading="Nylige søk">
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
      </div>
    </CommandDialog>
  );
}
