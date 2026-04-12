import { useState, useEffect, useCallback, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { PortalModule, PortalSession } from "./PortalApp-types";
import { MODULE_LABELS, MODULE_ICONS } from "./PortalApp-types";
import { KampanjerView, ArtiklerView, SalgView, SvindelView, VarslerView } from "./PortalApp-views";

function PortalLogin({ onLogin }: { onLogin: (modules: PortalModule[]) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/portal/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Innlogging feilet");
        return;
      }
      onLogin(data.modules);
    } catch {
      setError("Nettverksfeil");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0d0d0d] flex items-center justify-center px-4" data-testid="portal-login">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-serif text-[#D4AF37] tracking-wider">Royal Tan</h1>
          <p className="text-zinc-500 text-sm mt-1">Mobilportal</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="email"
            placeholder="E-post"
            value={email}
            onChange={e => setEmail(e.target.value)}
            className="w-full px-4 py-3 bg-zinc-900 border border-zinc-800 text-white rounded-lg focus:border-[#D4AF37] focus:outline-none text-sm"
            data-testid="input-portal-email"
            required
          />
          <input
            type="password"
            placeholder="Passord"
            value={password}
            onChange={e => setPassword(e.target.value)}
            className="w-full px-4 py-3 bg-zinc-900 border border-zinc-800 text-white rounded-lg focus:border-[#D4AF37] focus:outline-none text-sm"
            data-testid="input-portal-password"
            required
          />
          {error && <p className="text-red-400 text-xs text-center" data-testid="text-login-error">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-[#D4AF37] text-[#0d0d0d] font-semibold rounded-lg disabled:opacity-50 text-sm"
            data-testid="button-portal-login"
          >
            {loading ? "Logger inn..." : "Logg inn"}
          </button>
        </form>
      </div>
    </div>
  );
}

const MODULE_VIEWS: Record<PortalModule, React.FC> = {
  kampanjer: KampanjerView,
  artikler: ArtiklerView,
  salg: SalgView,
  svindel: SvindelView,
  varsler: VarslerView,
};

function usePortalPWA() {
  const injected = useRef(false);
  useEffect(() => {
    if (injected.current) return;
    injected.current = true;
    let link = document.querySelector('link[rel="manifest"][data-portal]') as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement("link");
      link.rel = "manifest";
      link.setAttribute("data-portal", "true");
      link.href = "/portal-manifest.json";
      document.head.appendChild(link);
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", "#D4AF37");
    const viewport = document.querySelector('meta[name="viewport"]');
    if (viewport) viewport.setAttribute("content", "width=device-width, initial-scale=1.0, viewport-fit=cover");
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/portal-sw.js", { scope: "/app/" }).catch(() => {});
    }
    return () => {
      if (link) link.remove();
    };
  }, []);
}

export default function PortalApp() {
  usePortalPWA();
  const [session, setSession] = useState<PortalSession | null>(null);
  const [activeModule, setActiveModule] = useState<PortalModule | null>(null);

  useEffect(() => {
    fetch("/api/portal/session", { credentials: "include" })
      .then(res => res.json())
      .then((data: PortalSession) => {
        setSession(data);
        if (data.authenticated && data.modules && data.modules.length > 0) {
          setActiveModule(data.modules[0]);
        }
      })
      .catch(() => setSession({ authenticated: false }));
  }, []);

  const handleLogin = useCallback((modules: PortalModule[]) => {
    setSession({ authenticated: true, modules });
    if (modules.length > 0) setActiveModule(modules[0]);
  }, []);

  const handleLogout = useCallback(async () => {
    await fetch("/api/portal/logout", { method: "POST", credentials: "include" });
    setSession({ authenticated: false });
    setActiveModule(null);
  }, []);

  const { data: unreadCount } = useQuery<{ count: number }>({
    queryKey: ["portal-unread-count"],
    queryFn: async () => {
      const res = await fetch("/api/portal/alerts/unread-count", { credentials: "include" });
      if (!res.ok) return { count: 0 };
      return res.json();
    },
    refetchInterval: 30000,
    enabled: session?.authenticated === true && session.modules?.includes("varsler"),
  });

  if (!session) {
    return (
      <div className="min-h-screen bg-[#0d0d0d] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-zinc-700 border-t-[#D4AF37] rounded-full animate-spin" />
      </div>
    );
  }

  if (!session.authenticated) {
    return <PortalLogin onLogin={handleLogin} />;
  }

  const modules = (session.modules || []) as PortalModule[];
  const ActiveView = activeModule ? MODULE_VIEWS[activeModule] : null;

  return (
    <div className="min-h-screen bg-[#0d0d0d]" data-testid="portal-app">
      <header className="sticky top-0 z-30 bg-[#0d0d0d]/95 backdrop-blur border-b border-zinc-800 px-4 py-3 flex items-center justify-between">
        <div>
          <h1 className="text-[#D4AF37] font-serif text-base tracking-wider">Royal Tan</h1>
          <p className="text-zinc-600 text-[10px]">Portal</p>
        </div>
        <button
          onClick={handleLogout}
          className="text-zinc-500 text-xs hover:text-zinc-300"
          data-testid="button-portal-logout"
        >
          Logg ut
        </button>
      </header>

      <main className="min-h-[calc(100vh-120px)]">
        {ActiveView ? <ActiveView /> : (
          <div className="flex items-center justify-center py-20">
            <p className="text-zinc-500 text-sm">Ingen moduler tildelt</p>
          </div>
        )}
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-[#0d0d0d]/95 backdrop-blur border-t border-zinc-800 safe-area-pb" data-testid="portal-bottom-nav">
        <div className="flex items-center justify-around py-2 px-1 max-w-lg mx-auto">
          {modules.map(mod => {
            const isActive = activeModule === mod;
            return (
              <button
                key={mod}
                onClick={() => setActiveModule(mod)}
                className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg transition-colors relative ${isActive ? "text-[#D4AF37]" : "text-zinc-500"}`}
                data-testid={`nav-${mod}`}
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d={MODULE_ICONS[mod]} />
                </svg>
                <span className="text-[9px] font-medium">{MODULE_LABELS[mod]}</span>
                {mod === "varsler" && (unreadCount?.count || 0) > 0 && (
                  <span className="absolute -top-0.5 right-0 w-4 h-4 bg-red-500 text-white text-[8px] font-bold rounded-full flex items-center justify-center" data-testid="badge-unread-alerts">
                    {unreadCount!.count > 9 ? "9+" : unreadCount!.count}
                  </span>
                )}
                {isActive && <span className="absolute -bottom-2 w-8 h-0.5 bg-[#D4AF37] rounded-full" />}
              </button>
            );
          })}
        </div>
      </nav>

      <style>{`
        .safe-area-pb { padding-bottom: env(safe-area-inset-bottom, 8px); }
      `}</style>
    </div>
  );
}
