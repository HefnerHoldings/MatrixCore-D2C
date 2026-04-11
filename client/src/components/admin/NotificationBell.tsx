import { useState, useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, ShieldAlert, AlertTriangle, FileText, Target, XCircle, CheckCheck } from "lucide-react";

interface AdminNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

const TYPE_CONFIG: Record<string, { icon: typeof Bell; color: string }> = {
  fraud_flag: { icon: ShieldAlert, color: "text-red-500" },
  woo_error: { icon: AlertTriangle, color: "text-orange-500" },
  order_approval: { icon: AlertTriangle, color: "text-yellow-600" },
  article_review: { icon: FileText, color: "text-stone-400" },
  goal_reached: { icon: Target, color: "text-green-500" },
  pipeline_stop: { icon: XCircle, color: "text-red-400" },
};

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "nå";
  if (mins < 60) return `${mins}m siden`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}t siden`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d siden`;
  return new Date(dateStr).toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
}

export function NotificationBell({ onNavigate }: { onNavigate: (tab: string, filter?: any) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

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
      if (ref.current && !ref.current.contains(e.target as Node)) {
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
    if (notif.link) {
      const url = new URL(notif.link, window.location.origin);
      const path = url.pathname.replace("/admin/", "").replace("/admin", "");
      const sub = url.searchParams.get("sub");
      if (sub) {
        onNavigate(sub);
      } else if (path) {
        onNavigate(path);
      }
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="relative p-2 text-stone-500 hover:text-stone-300 transition-colors"
        data-testid="button-notification-bell"
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] flex items-center justify-center text-[10px] font-bold bg-red-500 text-white px-1"
            data-testid="text-unread-count"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-1 w-[380px] max-h-[480px] bg-white border border-stone-200 z-50 flex flex-col shadow-sm"
          data-testid="notification-panel"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100">
            <h3 className="text-sm font-semibold text-stone-800">Varsler</h3>
            {unreadCount > 0 && (
              <button
                onClick={markAllRead}
                className="flex items-center gap-1 text-xs text-[#D4AF37] hover:text-[#B8972E] transition-colors"
                data-testid="button-mark-all-read"
              >
                <CheckCheck size={14} />
                Marker alle som lest
              </button>
            )}
          </div>

          <div className="overflow-y-auto flex-1" style={{ scrollbarWidth: "thin" }}>
            {(!notifications || notifications.length === 0) ? (
              <div className="p-8 text-center text-stone-400 text-sm">
                Ingen varsler ennå
              </div>
            ) : (
              notifications.map((notif) => {
                const config = TYPE_CONFIG[notif.type] || { icon: Bell, color: "text-stone-400" };
                const Icon = config.icon;
                return (
                  <button
                    key={notif.id}
                    onClick={() => handleNotificationClick(notif)}
                    className={`w-full flex items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-stone-50 border-b border-stone-100 ${
                      !notif.isRead ? "bg-stone-50" : ""
                    }`}
                    data-testid={`notification-item-${notif.id}`}
                  >
                    <div className={`mt-0.5 ${config.color}`}>
                      <Icon size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className={`text-sm truncate ${!notif.isRead ? "font-semibold text-stone-800" : "text-stone-600"}`}>
                          {notif.title}
                        </p>
                        {!notif.isRead && (
                          <span className="mt-1.5 w-2 h-2 bg-[#D4AF37] flex-shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-stone-500 mt-0.5 line-clamp-2">{notif.message}</p>
                      <p className="text-[10px] text-stone-400 mt-1">{timeAgo(notif.createdAt)}</p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
