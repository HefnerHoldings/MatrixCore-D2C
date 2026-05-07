import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
export type AdminNotification = {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
};

const NOTIF_LIST_KEY = ["/api/admin/notifications"];
const NOTIF_COUNT_KEY = ["/api/admin/notifications/unread-count"];

export function useNotifUnreadCount() {
  return useQuery<{ count: number }>({
    queryKey: NOTIF_COUNT_KEY,
    queryFn: async () => {
      const res = await fetch("/api/admin/notifications/unread-count", {
        credentials: "include",
      });
      if (!res.ok) return { count: 0 };
      return res.json();
    },
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
    retry: false,
  });
}

const TYPE_META: Record<
  string,
  { label: string; tone: "kritisk" | "advarsel" | "info"; icon: string }
> = {
  fraud_flag: { label: "Svindel-flagg", tone: "kritisk", icon: "!" },
  woo_error: { label: t("notifPanel:wooCommerceFeil"), tone: "kritisk", icon: "×" },
  pipeline_stop: { label: "Pipeline stoppet", tone: "kritisk", icon: "■" },
  ai_credit_exhausted: { label: "AI-kreditt tomt", tone: "kritisk", icon: "$" },
  ai_service_error: { label: "AI-tjenestefeil", tone: "kritisk", icon: "×" },
  // Task #900 — Live-statussjekken har ikke fått svar fra storefronten
  // på X prober på rad. Behandles som kritisk så drift ser pillen rødt.
  storefront_down: { label: "Storefront nede", tone: "kritisk", icon: "⌀" },
  // Task #903 — Negativ-svar-saker som passerer 7-dagers-SLA. Vises med
  // rød "kritisk"-tone slik at support-teamet umiddelbart ser bruddene
  // i header-dropdownen, i tråd med tall-badge'en på klokke-ikonet.
  support_sla_breach: { label: "SLA-brudd", tone: "kritisk", icon: "⏱" },
  automation_failed: { label: "Automasjon feilet", tone: "kritisk", icon: "×" },
  tracking_integration_error: { label: "Sporing feilet", tone: "kritisk", icon: "×" },
  order_approval: { label: "Ordre venter", tone: "advarsel", icon: "⌛" },
  article_review: { label: "Artikkel til gjennomgang", tone: "advarsel", icon: "✎" },
  ad_data_reminder: { label: "Annonse-data", tone: "advarsel", icon: "i" },
  ai_visibility_alert: { label: "AI-synlighet", tone: "advarsel", icon: "i" },
  goal_reached: { label: t("notifPanel:maalNaadd"), tone: "info", icon: "✓" },
  campaign_draft_ready: { label: t("notifPanel:kampanjeKlar"), tone: "info", icon: "✓" },
};

const FALLBACK_META = { label: "Varsel", tone: "info" as const, icon: "•" };

const TONE_STYLES: Record<
  "kritisk" | "advarsel" | "info",
  { bg: string; text: string; border: string }
> = {
  kritisk: {
    bg: "bg-rose-50",
    text: "text-rose-700",
    border: "border-rose-200",
  },
  advarsel: {
    bg: "bg-amber-50",
    text: "text-amber-700",
    border: "border-amber-200",
  },
  info: {
    bg: "bg-sky-50",
    text: "text-sky-700",
    border: "border-sky-200",
  },
};

function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const diffMs = Date.now() - then;
  if (diffMs < 0) return t("notifPanel:naa");
  const sec = Math.floor(diffMs / 1000);
  if (sec < 45) return t("notifPanel:naa");
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min siden`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} t siden`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day} d siden`;
  return new Date(iso).toLocaleDateString("nb-NO", {
    day: "2-digit",
    month: "short",
  });
}

export function NotifPanel({
  open,
  onClose,
  anchorRef,
}: {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();

  const list = useQuery<AdminNotification[]>({
    queryKey: NOTIF_LIST_KEY,
    queryFn: async () => {
      const res = await fetch("/api/admin/notifications", {
        credentials: "include",
      });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: open,
    refetchInterval: open ? 30_000 : false,
    staleTime: 10_000,
    retry: false,
  });

  const markRead = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("POST", `/api/admin/notifications/${id}/read`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: NOTIF_LIST_KEY });
      queryClient.invalidateQueries({ queryKey: NOTIF_COUNT_KEY });
    },
  });

  // For klikk som umiddelbart navigerer bort: bruk `keepalive: true` slik at
  // POST-requesten overlever unload. Vanlig fetch (eller mutateAsync) ville
  // blitt avbrutt av nettleseren idet `window.location.assign` starter, og
  // varselet kunne forbli ulest selv om brukeren klikket.
  function markReadBeforeUnload(id: string) {
    try {
      void fetch(`/api/admin/notifications/${id}/read`, {
        method: "POST",
        credentials: "include",
        keepalive: true,
      });
    } catch {
      // Ignorer — keepalive er best-effort. Listen reload-er på neste mount.
    }
  }

  const markAllRead = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/admin/notifications/read-all");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: NOTIF_LIST_KEY });
      queryClient.invalidateQueries({ queryKey: NOTIF_COUNT_KEY });
    },
  });

  // Esc + click-outside lukker
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t)) return;
      if (anchorRef.current?.contains(t)) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  const items = list.data ?? [];
  const unread = items.filter((n) => !n.isRead).length;

  function handleClick(notif: AdminNotification) {
    if (notif.link) {
      if (!notif.isRead) markReadBeforeUnload(notif.id);
      // Lukk panelet før vi navigerer slik at det ikke står åpent på ny side
      onClose();
      // Bruk hard navigasjon — admin-shellen er ikke et SPA-routing-tre
      // som dekker alle interne lenker uniformt.
      window.location.assign(notif.link);
      return;
    }
    if (!notif.isRead) markRead.mutate(notif.id);
  }

  return (
    <div
      ref={panelRef}
      className="absolute right-0 top-full mt-2 z-[90] w-[380px] max-h-[480px] flex flex-col bg-white rounded-lg overflow-hidden"
      style={{
        boxShadow:
          "0 1px 0 rgba(0,0,0,0.05), 0 12px 40px -8px rgba(0,0,0,0.18), 0 0 0 1px rgba(15,23,42,0.08)",
      }}
      role="dialog"
      aria-label="Varsler"
      data-testid="panel-notif"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-slate-800">Varsler</span>
          {unread > 0 && (
            <span
              className="text-[10px] font-mono font-semibold text-rose-700 bg-rose-50 rounded-full px-1.5 py-0.5"
              data-testid="text-notif-unread-count"
            >
              {unread} nye
            </span>
          )}
        </div>
        {items.length > 0 && unread > 0 && (
          <button
            type="button"
            className="text-[11px] text-slate-500 hover:text-slate-800 transition disabled:opacity-50"
            onClick={() => markAllRead.mutate()}
            disabled={markAllRead.isPending}
            data-testid="btn-notif-mark-all-read"
          >
            Marker alle som lest
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {list.isLoading && (
          <div className="px-4 py-8 text-center text-[12px] text-slate-500" data-testid="text-notif-loading">
            Henter varsler …
          </div>
        )}
        {list.isError && (
          <div className="px-4 py-8 text-center" data-testid="text-notif-error">
            <div className="text-[12px] text-rose-700">Kunne ikke hente varsler</div>
            <button
              type="button"
              className="mt-2 text-[11px] text-slate-500 underline hover:text-slate-800"
              onClick={() => list.refetch()}
            >
              {t("notifPanel:proevPaaNytt")}
            </button>
          </div>
        )}
        {!list.isLoading && !list.isError && items.length === 0 && (
          <div className="px-4 py-10 text-center" data-testid="text-notif-empty">
            <div className="w-10 h-10 mx-auto rounded-full bg-emerald-50 text-emerald-600 grid place-items-center text-base mb-2">
              ✓
            </div>
            <div className="text-[12px] text-slate-700 font-medium">Alt er ajour</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {t("notifPanel:ingenUlestAktivitetAkkuratNaa")}
            </div>
          </div>
        )}
        {!list.isLoading && items.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {items.map((n) => {
              const meta = TYPE_META[n.type] ?? FALLBACK_META;
              const tone = TONE_STYLES[meta.tone];
              const interactive = !n.isRead || !!n.link;
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => handleClick(n)}
                    className={`w-full text-left px-4 py-3 flex items-start gap-3 transition ${
                      interactive ? "hover:bg-slate-50 cursor-pointer" : "cursor-default"
                    } ${n.isRead ? "opacity-70" : ""}`}
                    data-testid={`btn-notif-item-${n.id}`}
                  >
                    <span
                      className={`shrink-0 w-7 h-7 rounded-md grid place-items-center text-[12px] font-semibold ${tone.bg} ${tone.text} border ${tone.border}`}
                      aria-hidden="true"
                    >
                      {meta.icon}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-baseline gap-2 mb-0.5">
                        <span className="text-[12px] font-semibold text-slate-800 truncate">
                          {n.title}
                        </span>
                        {!n.isRead && (
                          <span
                            className="shrink-0 w-1.5 h-1.5 rounded-full bg-rose-500"
                            aria-label="Ulest"
                          />
                        )}
                      </span>
                      <span className="block text-[11px] text-slate-600 leading-snug line-clamp-2">
                        {n.message}
                      </span>
                      <span className="flex items-center gap-2 mt-1 text-[10px] text-slate-400 font-mono uppercase tracking-wider">
                        <span>{meta.label}</span>
                        <span>·</span>
                        <span>{formatRelative(n.createdAt)}</span>
                        {n.link && (
                          <>
                            <span>·</span>
                            <span className="text-slate-500">{t("notifPanel:aapne")}</span>
                          </>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {items.length > 0 && (
        <div className="px-4 py-2 border-t border-slate-100 text-center">
          <a
            href="/admin/aktivitet"
            className="text-[11px] text-slate-500 hover:text-slate-800 transition"
            data-testid="link-notif-see-all"
          >
            Se all aktivitet
          </a>
        </div>
      )}
    </div>
  );
}
