import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Lock, User, AlertCircle } from "lucide-react";
import { Link, useLocation } from "wouter";
import { queryClient } from "@/lib/queryClient";

interface AdminLoginProps {
  onLogin: () => void;
}

/**
 * Henter `?return=<encoded-path>` fra URL-en. Vi godtar kun interne
 * admin-paths (som starter med `/admin`) for å hindre open-redirect mot
 * eksterne mål.
 */
function readSafeReturnPath(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("return");
  if (!raw) return null;
  try {
    const decoded = decodeURIComponent(raw);
    if (!decoded.startsWith("/admin")) return null;
    if (decoded.startsWith("/admin/innlogging")) return null;
    return decoded;
  } catch {
    return null;
  }
}

export default function AdminLogin({ onLogin }: AdminLoginProps) {
  const { t } = useTranslation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [, setLocation] = useLocation();

  useEffect(() => {
    let meta = document.querySelector('meta[name="robots"]');
    const original = meta?.getAttribute("content") || null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "robots");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", "noindex, nofollow");
    return () => {
      if (original) {
        meta!.setAttribute("content", original);
      } else {
        meta!.remove();
      }
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json();

      if (res.ok && data.success) {
        // Tving bort cachet "ikke-pålogget"-tilstand fra useAdminMe
        // før vi navigerer videre — ellers ser shellet en stund tilbake
        // på den gamle 401-svar.
        await queryClient.invalidateQueries({ queryKey: ["/api/admin/me"] });
        await queryClient.invalidateQueries({ queryKey: ["/api/admin/session"] });
        onLogin();
        const target = readSafeReturnPath() ?? "/admin";
        setLocation(target);
      } else {
        setError(data.error || t("auth.login.errorDefault"));
      }
    } catch (err) {
      setError(t("auth.login.errorGeneric"));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#1C1C1C] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        <div className="bg-white rounded-none p-8 border border-stone-200">
          <div className="text-center mb-8">
            <Link href="/">
              <h1 className="text-2xl font-serif text-[#1C1C1C] mb-2">
                <span className="text-[#D4AF37]">{t("auth.login.brand")}</span> {t("auth.login.adminSuffix")}
              </h1>
            </Link>
            <p className="text-stone-500 text-sm">{t("auth.login.subtitle")}</p>
          </div>

          <form onSubmit={handleSubmit} action="/api/admin/login" method="POST" className="space-y-4">
            {error && (
              <div className="flex items-center gap-2 p-3 bg-stone-50 text-stone-600 rounded-none text-sm">
                <AlertCircle size={16} />
                {error}
              </div>
            )}

            <div>
              <label htmlFor="admin-username" className="block text-sm font-medium text-stone-700 mb-2">
                {t("auth.login.username")}
              </label>
              <div className="relative">
                <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
                <Input
                  id="admin-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="pl-10 bg-white text-stone-900 border-stone-300"
                  placeholder={t("auth.login.usernamePlaceholder")}
                  required
                  data-testid="input-username"
                />
              </div>
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-sm font-medium text-stone-700 mb-2">
                {t("auth.login.password")}
              </label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
                <Input
                  id="admin-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-10 bg-white text-stone-900 border-stone-300"
                  placeholder={t("auth.login.passwordPlaceholder")}
                  required
                  data-testid="input-password"
                />
              </div>
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full bg-[#D4AF37] hover:bg-[#C4A030] text-black"
              data-testid="button-login"
            >
              {isLoading ? t("auth.login.loggingIn") : t("auth.login.logIn")}
            </Button>
          </form>

          <div className="mt-6 text-center">
            <Link
              href="/"
              className="text-sm text-stone-500 hover:text-[#D4AF37] transition-colors"
            >
              {t("auth.login.backToFront")}
            </Link>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
