import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { useTheme, type PortalTheme } from "./lib/theme";
import {
  LogIn, LogOut, LayoutDashboard, Megaphone, PlusCircle,
  Link2, FileBarChart, Brain, Menu, X, ChevronRight, Image, FileText,
  AlertTriangle, ExternalLink
} from "lucide-react";
import { Oversikt } from "./sections/Oversikt";
import { Kampanjer } from "./sections/Kampanjer";
import { AdsBuilder } from "./sections/AdsBuilder";
import { UrlBuilder } from "./sections/UrlBuilder";
import { Rapporter } from "./sections/Rapporter";
import { AiAnalyse } from "./sections/AiAnalyse";
import { Assets } from "./sections/Assets";
import { PerformanceAnalytics } from "./sections/PerformanceAnalytics";
import { CampaignPages } from "./sections/CampaignPages";

export interface PartnerInfo {
  id: string;
  name: string;
  email: string;
  utmSources: string[];
  campaignIds: string[];
  campaignAccess: Array<{ campaignId: string; accessLevel: string }>;
  // Task #711 — Hvilken front partneren _faktisk_ tilhører (server-side
  // sannhet, satt av admin). Hvis denne ikke matcher fronten portalen
  // viser data for, lander hen på feil tenant og vi blokkerer UI-et med
  // en tydelig "gå til riktig portal"-skjerm.
  frontId?: string | null;
  homeFront?: {
    id: string;
    slug: string;
    name: string;
    portalUrl: string;
  } | null;
}

interface PartnerSession {
  authenticated: boolean;
  partner?: PartnerInfo;
}

type Section = "oversikt" | "kampanjer" | "ads-builder" | "url-builder" | "rapporter" | "ai-analyse" | "assets" | "ytelsesanalyse" | "kampanjesider";

// Standalone portal-app — bor på egen subdomene, så stiene starter på
// rot. (Tidligere lå portalen montert under `/partner/*` inni admin-
// shellet; etter Task #541 er det shellet borte.)
const SECTION_PATHS: Record<Section, string> = {
  "oversikt": "/",
  "kampanjer": "/kampanjer",
  "ads-builder": "/ads-builder",
  "url-builder": "/url-builder",
  "rapporter": "/rapporter",
  "ai-analyse": "/ai-analyse",
  "assets": "/assets",
  "ytelsesanalyse": "/ytelsesanalyse",
  "kampanjesider": "/kampanjesider",
};

const NAV_ITEMS: { id: Section; label: string; icon: typeof LayoutDashboard; writeOnly?: boolean }[] = [
  { id: "oversikt", label: "Oversikt", icon: LayoutDashboard },
  { id: "kampanjer", label: "Kampanjer", icon: Megaphone },
  { id: "kampanjesider", label: "Kampanjesider", icon: FileText },
  { id: "ads-builder", label: "Ads Builder", icon: PlusCircle, writeOnly: true },
  { id: "assets", label: "Assets", icon: Image },
  { id: "url-builder", label: "URL Builder", icon: Link2 },
  { id: "rapporter", label: "Rapporter", icon: FileBarChart },
  { id: "ytelsesanalyse", label: "Ytelsesanalyse", icon: FileBarChart },
  { id: "ai-analyse", label: "AI Analyse", icon: Brain },
];

function resolveSection(pathname: string): Section {
  if (pathname.startsWith("/kampanjesider")) return "kampanjesider";
  if (pathname.startsWith("/kampanjer")) return "kampanjer";
  if (pathname.startsWith("/ads-builder")) return "ads-builder";
  if (pathname.startsWith("/assets")) return "assets";
  if (pathname.startsWith("/url-builder")) return "url-builder";
  if (pathname.startsWith("/rapporter")) return "rapporter";
  if (pathname.startsWith("/ytelsesanalyse")) return "ytelsesanalyse";
  if (pathname.startsWith("/ai-analyse")) return "ai-analyse";
  return "oversikt";
}

// Generisk merke-header — viser logoen fra theme-API-et hvis fronten har
// satt en, ellers initialene fra navnet i en aksent-firkant. Slik trenger
// vi ikke en placeholder-PNG i portal-bundlen.
function BrandMark({ theme, size = "md" }: { theme: PortalTheme; size?: "sm" | "md" | "lg" }) {
  const dim = size === "lg" ? "h-16 w-16" : size === "sm" ? "h-8 w-8" : "h-10 w-10";
  const text = size === "lg" ? "text-xl" : size === "sm" ? "text-xs" : "text-sm";
  if (theme.logoUrl) {
    return (
      <img
        src={theme.logoUrl}
        alt={theme.frontName}
        className={`${dim} object-contain`}
        data-testid="img-brand-logo"
      />
    );
  }
  const initials = theme.frontName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "P";
  return (
    <div
      className={`${dim} ${text} rounded-lg bg-[var(--portal-accent)] text-black font-bold flex items-center justify-center`}
      data-testid="text-brand-initials"
    >
      {initials}
    </div>
  );
}

// Task #711 — Blokkerende skjerm vist når innlogget partner faktisk
// tilhører en _annen_ front enn den portalen er konfigurert for. Bruker
// får én klar lenke til riktig portal — i stedet for tom kampanjeliste
// (som tidligere så ut som en bug). Logout-knapp lar dem teste annen
// konto uten å måtte gå via DevTools.
function WrongTenantScreen({
  email,
  homeFront,
  currentFrontName,
  onLogout,
}: {
  email: string;
  homeFront: PartnerInfo["homeFront"];
  currentFrontName: string;
  onLogout?: () => void;
}) {
  const home = homeFront;
  const targetName = home?.name ?? "et annet merke";
  const targetUrl = home?.portalUrl ?? null;

  return (
    <div
      className="min-h-screen bg-[var(--portal-bg)] flex items-center justify-center px-4"
      data-testid="screen-wrong-tenant"
    >
      <div className="w-full max-w-md bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-6 text-center">
        <div className="mx-auto mb-4 h-12 w-12 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
          <AlertTriangle size={24} className="text-amber-400" />
        </div>
        <h1
          className="text-lg font-bold text-[var(--portal-text)] mb-2"
          data-testid="text-wrong-tenant-title"
        >
          Du tilhører {targetName} Portal
        </h1>
        <p
          className="text-sm text-[var(--portal-text-muted)] mb-5"
          data-testid="text-wrong-tenant-body"
        >
          Du er logget inn på <span className="text-[var(--portal-text)]">{currentFrontName} Portal</span>,
          men kontoen din ({email}) hører til {targetName}. Bytt til
          riktig portal for å se kampanjene dine.
        </p>
        {targetUrl ? (
          <a
            href={targetUrl}
            className="inline-flex items-center justify-center gap-2 w-full bg-[var(--portal-accent)] hover:bg-[var(--portal-accent-hover)] text-black font-medium py-2.5 rounded text-sm transition-colors"
            data-testid="link-correct-portal"
          >
            <ExternalLink size={16} />
            Gå til {targetName} Portal
          </a>
        ) : (
          <p
            className="text-xs text-[var(--portal-text-muted)] italic"
            data-testid="text-no-portal-url"
          >
            Vi har ikke en lenke til riktig portal — kontakt support.
          </p>
        )}
        {onLogout && (
          <button
            onClick={onLogout}
            className="mt-3 inline-flex items-center justify-center gap-1.5 text-xs text-[var(--portal-text-muted)] hover:text-[var(--portal-text)] transition-colors"
            data-testid="button-wrong-tenant-logout"
          >
            <LogOut size={14} />
            Logg ut
          </button>
        )}
      </div>
    </div>
  );
}

function LoginForm({ onSuccess }: { onSuccess: () => void }) {
  const theme = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  // Task #1042 — Når serveren oppdager at partneren tilhører en annen
  // front (status 409 + `wrongTenant`), opprettes ingen sesjon. Vi viser
  // i stedet samme blokkerende skjerm som etter innlogging, slik at
  // brukeren får én klikkbar lenke til riktig portal allerede ved
  // første forsøk.
  const [wrongTenant, setWrongTenant] = useState<{
    email: string;
    homeFront: PartnerInfo["homeFront"];
  } | null>(null);

  const loginMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/partner/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
        // Task #558 — Partner-portalen kan kjøre på egen subdomene; vi
        // må eksplisitt sende cookien (cross-site fetch dropper den
        // ellers, selv med Domain=).
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data?.wrongTenant) {
        return { wrongTenant: true as const, email: data.email ?? email, homeFront: data.homeFront ?? null };
      }
      if (!res.ok) {
        throw new Error(data?.error || "Innlogging feilet");
      }
      return { wrongTenant: false as const, ...data };
    },
    onSuccess: (data) => {
      if (data && "wrongTenant" in data && data.wrongTenant) {
        setWrongTenant({ email: data.email, homeFront: data.homeFront });
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["partner-session"] });
      onSuccess();
    },
    onError: (err: Error) => setError(err.message),
  });

  if (wrongTenant) {
    return (
      <WrongTenantScreen
        email={wrongTenant.email}
        homeFront={wrongTenant.homeFront}
        currentFrontName={theme.frontName}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[var(--portal-bg)] flex items-center justify-center px-4" data-testid="partner-login-page">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <BrandMark theme={theme} size="lg" />
          </div>
          <h1 className="text-2xl font-bold text-[var(--portal-text)] tracking-tight" data-testid="text-portal-title">
            {theme.frontName} Portal
          </h1>
          <p className="text-sm text-[var(--portal-text-muted)] mt-1">Logg inn for å se dine kampanjer</p>
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); setError(""); loginMutation.mutate(); }}
          className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-6 space-y-4"
        >
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded px-3 py-2" data-testid="text-login-error">
              {error}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5">E-post</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)] transition-colors"
              placeholder="partner@firma.no"
              required
              data-testid="input-email"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5">Passord</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)] transition-colors"
              placeholder="••••••••"
              required
              data-testid="input-password"
            />
          </div>
          <button
            type="submit"
            disabled={loginMutation.isPending}
            className="w-full bg-[var(--portal-accent)] hover:bg-[var(--portal-accent-hover)] text-black font-medium py-2.5 rounded text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            data-testid="button-login"
          >
            <LogIn size={16} />
            {loginMutation.isPending ? "Logger inn..." : "Logg inn"}
          </button>
        </form>
      </div>
    </div>
  );
}

function Sidebar({
  activeSection,
  onNavigate,
  partner,
  hasWriteAccess,
  isOpen,
  onToggle,
  theme,
}: {
  activeSection: Section;
  onNavigate: (s: Section) => void;
  partner: PartnerInfo;
  hasWriteAccess: boolean;
  isOpen: boolean;
  onToggle: () => void;
  theme: PortalTheme;
}) {
  const filteredNav = NAV_ITEMS.filter(item => !item.writeOnly || hasWriteAccess);

  return (
    <>
      <div
        className={`fixed inset-0 bg-black/50 z-40 lg:hidden transition-opacity ${isOpen ? "opacity-100" : "opacity-0 pointer-events-none"}`}
        onClick={onToggle}
      />
      <aside
        className={`fixed top-0 left-0 h-full w-64 bg-[var(--portal-card)] border-r border-[var(--portal-border)] z-50 flex flex-col transition-transform lg:translate-x-0 ${isOpen ? "translate-x-0" : "-translate-x-full"}`}
        data-testid="sidebar"
      >
        <div className="p-4 border-b border-[var(--portal-border)]">
          <div className="flex items-center gap-3">
            <BrandMark theme={theme} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-[var(--portal-text)] truncate" data-testid="text-brand-name">
                {theme.frontName} Portal
              </p>
              <p className="text-[10px] text-[var(--portal-text-muted)] truncate">{partner.name}</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 py-3 px-2 space-y-0.5 overflow-y-auto">
          {filteredNav.map(item => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                onClick={() => { onNavigate(item.id); if (window.innerWidth < 1024) onToggle(); }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  active
                    ? "bg-[var(--portal-accent)]/10 text-[var(--portal-accent)] font-medium"
                    : "text-[var(--portal-text-muted)] hover:text-[var(--portal-text)] hover:bg-stone-700/30"
                }`}
                data-testid={`nav-${item.id}`}
              >
                <Icon size={18} />
                <span>{item.label}</span>
                {active && <ChevronRight size={14} className="ml-auto" />}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--portal-border)]">
          <div className="text-[10px] text-[var(--portal-text-muted)] mb-2 px-1 truncate">{partner.email}</div>
        </div>
      </aside>
    </>
  );
}

function PortalLayout({
  partner,
  onLogout,
}: {
  partner: PartnerInfo;
  onLogout: () => void;
}) {
  const theme = useTheme();
  const [location, setLocation] = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const activeSection = resolveSection(location);

  const hasWriteAccess = (partner.campaignAccess || []).some(
    (a) => a.accessLevel === "write"
  );

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await fetch("/api/partner/logout", { method: "POST", credentials: "include" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["partner-session"] });
      onLogout();
    },
  });

  const handleNavigate = (section: Section) => {
    setLocation(SECTION_PATHS[section]);
  };

  const renderSection = () => {
    switch (activeSection) {
      case "oversikt": return <Oversikt partner={partner} />;
      case "kampanjer": return <Kampanjer partner={partner} />;
      case "ads-builder": return hasWriteAccess ? <AdsBuilder partner={partner} /> : null;
      case "assets": return <Assets partner={partner} />;
      case "url-builder": return <UrlBuilder partner={partner} />;
      case "rapporter": return <Rapporter partner={partner} />;
      case "ytelsesanalyse": return <PerformanceAnalytics partner={partner} />;
      case "ai-analyse": return <AiAnalyse partner={partner} />;
      case "kampanjesider": return <CampaignPages partner={partner} />;
      default: return <Oversikt partner={partner} />;
    }
  };

  return (
    <div className="min-h-screen bg-[var(--portal-bg)]" data-testid="partner-portal">
      <Sidebar
        activeSection={activeSection}
        onNavigate={handleNavigate}
        partner={partner}
        hasWriteAccess={hasWriteAccess}
        isOpen={sidebarOpen}
        onToggle={() => setSidebarOpen(!sidebarOpen)}
        theme={theme}
      />

      <div className="lg:ml-64">
        <header className="sticky top-0 z-30 bg-[var(--portal-card-deep)] border-b border-[var(--portal-border)]">
          <div className="px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="lg:hidden text-[var(--portal-text-muted)] hover:text-[var(--portal-text)]"
                data-testid="button-menu"
              >
                {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
              </button>
              <h1 className="text-sm font-bold text-[var(--portal-text)] capitalize" data-testid="text-section-title">
                {NAV_ITEMS.find(n => n.id === activeSection)?.label || "Oversikt"}
              </h1>
            </div>
            <button
              onClick={() => logoutMutation.mutate()}
              className="flex items-center gap-1.5 text-xs text-[var(--portal-text-muted)] hover:text-[var(--portal-text)] transition-colors"
              data-testid="button-logout"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Logg ut</span>
            </button>
          </div>
        </header>

        <main className="p-4 md:p-6">
          {renderSection()}
        </main>
      </div>
    </div>
  );
}

export default function PartnerPortal() {
  // Bytter theme-CSS-variabler så tidlig som mulig — også før vi vet om
  // brukeren er logget inn — slik at login-skjermen ikke blinker default-
  // farger før den får tenant-aksent. Hooket gjør sitt eget cache-/fetch-
  // arbeid; her kalles det kun for å initiere applikasjonen.
  const theme = useTheme();
  const { data: session, isLoading } = useQuery<PartnerSession>({
    queryKey: ["partner-session"],
    queryFn: async () => {
      const res = await fetch("/api/partner/me", { credentials: "include" });
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[var(--portal-bg)] flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 mx-auto mb-3 border-2 border-[var(--portal-accent)]/20 border-t-[var(--portal-accent)] rounded-full animate-spin" />
          <p className="text-[var(--portal-text-muted)] text-sm" data-testid="text-loading-portal">
            Laster {theme.frontName} Portal...
          </p>
        </div>
      </div>
    );
  }

  if (!session?.authenticated || !session.partner) {
    return <LoginForm onSuccess={() => queryClient.invalidateQueries({ queryKey: ["partner-session"] })} />;
  }

  // Task #711 — Sammenlign partnerens "hjemme-front" mot fronten portal-
  // bundelen viser data for. Vi blokkerer KUN når begge sidene er kjent
  // og forskjellige — slik at gamle partnere uten satt frontId, eller
  // miljøer hvor theme-kallet feilet, fortsatt fungerer som før i
  // stedet for å bli låst ute. Logout-knappen i veiviseren går via
  // samme cookie-rensing som hovedportalen.
  const partnerFrontId = session.partner.frontId ?? null;
  const activeFrontId = theme.frontId ?? null;
  const tenantMismatch =
    !!partnerFrontId && !!activeFrontId && partnerFrontId !== activeFrontId;

  if (tenantMismatch) {
    return (
      <WrongTenantScreen
        email={session.partner.email}
        homeFront={session.partner.homeFront}
        currentFrontName={theme.frontName}
        onLogout={async () => {
          try {
            // `credentials: "include"` så cookien faktisk sendes — uten
            // det vil cross-subdomain-deploys (typisk for portalen) ikke
            // få servert sesjons-cookien og logout blir en no-op.
            await fetch("/api/partner/logout", {
              method: "POST",
              credentials: "include",
            });
          } finally {
            queryClient.invalidateQueries({ queryKey: ["partner-session"] });
          }
        }}
      />
    );
  }

  return (
    <PortalLayout
      partner={session.partner}
      onLogout={() => queryClient.invalidateQueries({ queryKey: ["partner-session"] })}
    />
  );
}
