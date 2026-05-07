import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, ShieldAlert, AlertTriangle, FileText, Target, XCircle, CheckCheck, ChevronRight, Cpu, Zap, Megaphone } from "lucide-react";

import { useTranslation } from "react-i18next";
interface AdminNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

const TYPE_CONFIG: Record<string, { icon: typeof Bell; color: string; label: string; actionText: string }> = {
  fraud_flag: { icon: ShieldAlert, color: "text-stone-500", label: "Svindel", actionText: "Se ordre" },
  woo_error: { icon: AlertTriangle, color: "text-stone-400", label: "WooCommerce", actionText: "Se detaljer" },
  order_approval: { icon: AlertTriangle, color: "text-stone-500", label: "Ordre", actionText: "Se ordre" },
  article_review: { icon: FileText, color: "text-[#D4AF37]", label: "Artikkel", actionText: t("notificationBell:gjennomgaa") },
  goal_reached: { icon: Target, color: "text-[#D4AF37]", label: t("notificationBell:maal"), actionText: "Se detaljer" },
  pipeline_stop: { icon: XCircle, color: "text-stone-400", label: "Pipeline", actionText: "Se detaljer" },
  ai_credit_exhausted: { icon: Zap, color: "text-red-400", label: "AI-kreditter", actionText: "Se drift" },
  ai_service_error: { icon: Cpu, color: "text-orange-400", label: "AI-tjeneste", actionText: "Se drift" },
  campaign_draft_ready: { icon: Megaphone, color: "text-[#D4AF37]", label: t("notificationBell:kampanje"), actionText: "Se utkast" },
};

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return t("notificationBell:naa");
  if (mins < 60) return `${mins}m siden`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}t siden`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d siden`;
  return new Date(dateStr).toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
}

function parseNotificationLink(link: string | null): { tab: string; filter?: Record<string, string> } | null {
  if (!link) return null;
  try {
    const url = new URL(link, window.location.origin);
    const path = url.pathname.replace("/admin/", "").replace("/admin", "");
    const sub = url.searchParams.get("sub");
    const tabParam = url.searchParams.get("tab");
    const filter: Record<string, string> = {};

    const articleId = url.searchParams.get("articleId");
    const orderId = url.searchParams.get("orderId");
    if (articleId) filter.articleId = articleId;
    if (orderId) filter.orderId = orderId;

    const tab = sub || (path && path.length > 0 ? path : null) || tabParam || null;
    if (!tab) return null;
    const hasFilter = Object.keys(filter).length > 0;
    return { tab, filter: hasFilter ? filter : undefined };
  } catch {
    return null;
  }
}

function extractContext(notif: AdminNotification): string | null {
  if (notif.type === "article_review") {
    const match = notif.message.match(/«(.+?)»/);
    if (match) return match[1];
  }
  return null;
}

export function NotificationBell({ onNavigate }: { onNavigate: (tab: string, filter?: any) => void }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const bellRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  const updatePosition = useCallback(() => {
    if (!bellRef.current) return;
    const rect = bellRef.current.getBoundingClientRect();
    const panelWidth = 360;
    let left = rect.right - panelWidth;
    if (left < 8) left = 8;
    setPos({ top: rect.bottom + 4, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  const { data: unreadData } = useQuery<{ count: number }>({
    queryKey: ["admin-notif-unread"],
    queryFn: async () => {
      const res = await fetch("/api/admin/notifications/unread-count", { credentials: "include" });
      if (!res.ok) return { count: 0 };
      return res.json();
    },
    refetchInterval: 30000,
  });

  const { data: notifications } = useQuery<AdminNotification[]>({
    queryKey: ["admin-notifications"],
    queryFn: async () => {
      const res = await fetch("/api/admin/notifications", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: open,
    refetchInterval: open ? 15000 : false,
  });

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      const target = e.target as Node;
      if (
        bellRef.current && !bellRef.current.contains(target) &&
        panelRef.current && !panelRef.current.contains(target)
      ) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const unreadCount = unreadData?.count || 0;

  async function markRead(id: string) {
    await fetch(`/api/admin/notifications/${id}/read`, { method: "POST", credentials: "include" });
    queryClient.invalidateQueries({ queryKey: ["admin-notifications"] });
    queryClient.invalidateQueries({ queryKey: ["admin-notif-unread"] });
  }

  async function markAllRead() {
    await fetch("/api/admin/notifications/read-all", { method: "POST", credentials: "include" });
    queryClient.invalidateQueries({ queryKey: ["admin-notifications"] });
    queryClient.invalidateQueries({ queryKey: ["admin-notif-unread"] });
  }

  function handleNotificationClick(notif: AdminNotification) {
    if (!notif.isRead) markRead(notif.id);
    setOpen(false);
    const parsed = parseNotificationLink(notif.link);
    if (parsed) {
      onNavigate(parsed.tab, parsed.filter);
    }
  }

  return (
    <>
      <button
        ref={bellRef}
        onClick={() => setOpen(!open)}
        className="relative p-2 text-stone-500 hover:text-stone-300 transition-colors"
        data-testid="button-notification-bell"
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] flex items-center justify-center text-[10px] font-bold bg-[#D4AF37] text-[#1C1C1C] px-1"
            data-testid="text-unread-count"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && createPortal(
        <div
          ref={panelRef}
          className="fixed w-[360px] max-h-[480px] bg-[#1C1C1C] border border-stone-700/50 z-[9999] flex flex-col"
          style={{ top: pos.top, left: pos.left }}
          data-testid="notification-panel"
        >
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-stone-700/50">
            <span className="text-xs font-medium text-stone-400 uppercase tracking-wider">Varsler</span>
            {unreadCount > 0 && (
              <button
                onClick={markAllRead}
                className="flex items-center gap-1 text-[11px] text-[#D4AF37] hover:text-[#E5C76B] transition-colors"
                data-testid="button-mark-all-read"
              >
                <CheckCheck size={12} />
                Marker alle som lest
              </button>
            )}
          </div>

          <div className="overflow-y-auto flex-1" style={{ scrollbarWidth: "thin" }}>
            {(!notifications || notifications.length === 0) ? (
              <div className="p-8 text-center text-stone-500 text-xs">
                {t("notificationBell:ingenVarslerEnnaa")}
              </div>
            ) : (
              notifications.map((notif) => {
                const config = TYPE_CONFIG[notif.type] || { icon: Bell, color: "text-stone-500", label: "Varsel", actionText: "Se detaljer" };
                const Icon = config.icon;
                const context = extractContext(notif);
                return (
                  <button
                    key={notif.id}
                    onClick={() => handleNotificationClick(notif)}
                    className={`w-full flex items-start gap-2.5 px-4 py-2.5 text-left transition-colors border-b border-stone-800/60 ${
                      !notif.isRead
                        ? "bg-stone-800/40 hover:bg-stone-800/60"
                        : "hover:bg-stone-800/30"
                    }`}
                    data-testid={`notification-item-${notif.id}`}
                  >
                    <div className={`mt-0.5 flex-shrink-0 ${config.color}`}>
                      <Icon size={14} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] uppercase tracking-wide ${config.color}`}>
                          {config.label}
                        </span>
                        {context && (
                          <span className="text-[10px] text-stone-500 truncate max-w-[120px]" title={context}>
                            {context}
                          </span>
                        )}
                        <span className="text-[10px] text-stone-600">{timeAgo(notif.createdAt)}</span>
                        {!notif.isRead && (
                          <span className="w-1.5 h-1.5 bg-[#D4AF37] flex-shrink-0 ml-auto" />
                        )}
                      </div>
                      <p className={`text-[13px] leading-snug mt-0.5 ${
                        !notif.isRead ? "text-stone-200" : "text-stone-400"
                      }`}>
                        {notif.message}
                      </p>
                      {notif.link && (
                        <span
                          className="inline-flex items-center gap-0.5 mt-1 text-[11px] text-[#D4AF37] hover:text-[#E5C76B] transition-colors"
                          data-testid={`action-button-${notif.id}`}
                        >
                          {config.actionText}
                          <ChevronRight size={10} />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
