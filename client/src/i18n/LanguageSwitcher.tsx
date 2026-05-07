// Task #1668 — Language switcher rendered in the NerveShell utility bar.
//
// Behaviour
// - Reads / writes the i18n locale (instant, no full reload).
// - Persists to localStorage via `setAdminLocale`.
// - If the user is signed in, also syncs to the admin profile via
//   PATCH /api/admin/me/preferred-locale so the choice follows the user
//   across devices and survives sign-out.
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  setAdminLocale,
  getCurrentAdminLocale,
  type AdminLocale,
} from "./index";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useAdminMe } from "@/hooks/useAdminMe";

export function LanguageSwitcher() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { user } = useAdminMe();
  const current = getCurrentAdminLocale();

  const persistMutation = useMutation({
    mutationFn: async (locale: AdminLocale) => {
      const res = await apiRequest("PATCH", "/api/admin/me/preferred-locale", {
        preferredLocale: locale,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/me"] });
    },
  });

  function pick(locale: AdminLocale) {
    if (locale === current) return;
    setAdminLocale(locale);
    if (user?.id) {
      persistMutation.mutate(locale, {
        onSuccess: () =>
          toast({
            title: t("topbar.languageMenu.savedToProfile"),
            duration: 1800,
          }),
        onError: () =>
          toast({
            title: t("topbar.languageMenu.savedLocal"),
            duration: 1800,
          }),
      });
    } else {
      toast({
        title: t("topbar.languageMenu.savedLocal"),
        duration: 1500,
      });
    }
  }

  return (
    <div
      className="flex items-center text-[10px] font-mono tracking-wider rounded-md border border-slate-200 bg-white/80 overflow-hidden"
      role="group"
      aria-label={t("topbar.languageMenu.label")}
      data-testid="language-switcher"
    >
      <button
        type="button"
        onClick={() => pick("nb")}
        aria-pressed={current === "nb"}
        data-testid="button-locale-nb"
        className={`px-2 py-1 transition ${
          current === "nb"
            ? "bg-slate-800 text-white"
            : "text-slate-500 hover:text-slate-800 hover:bg-slate-100"
        }`}
      >
        NO
      </button>
      <button
        type="button"
        onClick={() => pick("en")}
        aria-pressed={current === "en"}
        data-testid="button-locale-en"
        className={`px-2 py-1 transition border-l border-slate-200 ${
          current === "en"
            ? "bg-slate-800 text-white"
            : "text-slate-500 hover:text-slate-800 hover:bg-slate-100"
        }`}
      >
        EN
      </button>
    </div>
  );
}
