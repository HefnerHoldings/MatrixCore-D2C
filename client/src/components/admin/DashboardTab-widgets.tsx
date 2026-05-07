import { useMemo, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { GripVertical, EyeOff, Radio } from "lucide-react";
import type { DashboardLayout, DEFAULT_WIDGET_ORDER, WidgetId } from "./DashboardTab-types";
import { DEFAULT_LAYOUT } from "./DashboardTab-types";

import { useTranslation } from "react-i18next";
export function arrayMove<T>(arr: T[], from: number, to: number): T[] {
  const copy = [...arr];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

export function useDashboardLayout() {
  const queryClient = useQueryClient();

  const { data: layoutSetting } = useQuery<{ key: string; value: DashboardLayout | null }>({
    queryKey: ["dashboard-settings", "dashboard_layout"],
    queryFn: () => apiRequest<{ key: string; value: DashboardLayout | null }>("/api/admin/settings/dashboard_layout"),
  });

  const DEFAULT_WIDGET_ORDER_LOCAL: WidgetId[] = [
    "kpi", "system-health", "action-items", "order-status", "goals",
    "traffic-sources", "trends-funnel", "journeys", "quick-actions", "ai-recommendations",
  ];

  const layout: DashboardLayout = useMemo(() => {
    if (layoutSetting?.value && Array.isArray(layoutSetting.value.order)) {
      const validOrder = layoutSetting.value.order.filter((id) => DEFAULT_WIDGET_ORDER_LOCAL.includes(id));
      const missing = DEFAULT_WIDGET_ORDER_LOCAL.filter((id) => !validOrder.includes(id));
      return {
        order: [...validOrder, ...missing],
        hidden: Array.isArray(layoutSetting.value.hidden) ? layoutSetting.value.hidden : [],
      };
    }
    return { ...DEFAULT_LAYOUT };
  }, [layoutSetting]);

  const saveLayout = useMutation({
    mutationFn: (newLayout: DashboardLayout) =>
      apiRequest("/api/admin/settings/dashboard_layout", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: newLayout }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dashboard-settings", "dashboard_layout"] });
    },
  });

  return { layout, saveLayout };
}

export function DraggableWidget({ id, children, onToggleVisibility, onDragStart, onDragOver, onDrop, draggedId }: {
  id: string;
  children: React.ReactNode;
  onToggleVisibility?: () => void;
  onDragStart: (id: string) => void;
  onDragOver: (e: React.DragEvent, id: string) => void;
  onDrop: (id: string) => void;
  draggedId: string | null;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={`relative group/widget transition-opacity ${draggedId === id ? "opacity-50" : ""}`}
      data-testid={`widget-${id}`}
      onDragOver={(e) => onDragOver(e, id)}
      onDrop={() => onDrop(id)}
    >
      <div className="absolute -left-8 top-3 flex flex-col items-center gap-1 opacity-0 group-hover/widget:opacity-100 transition-opacity z-10">
        <span
          draggable
          onDragStart={() => onDragStart(id)}
          className="p-1 text-stone-300 hover:text-stone-500 cursor-grab active:cursor-grabbing"
          data-testid={`drag-handle-${id}`}
          title={t("adminMisc.draForAFlytte")}
        >
          <GripVertical size={14} />
        </span>
        {onToggleVisibility && (
          <button
            onClick={onToggleVisibility}
            className="p-1 text-stone-300 hover:text-stone-500"
            data-testid={`toggle-visibility-${id}`}
            title="Skjul widget"
          >
            <EyeOff size={12} />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

export function LiveIndicator({ isConnected }: { isConnected: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[10px] font-medium px-2 py-1 ${
        isConnected
          ? "text-[#D4AF37] bg-stone-50"
          : "text-stone-400 bg-stone-100"
      }`}
      data-testid="indicator-live"
      title={isConnected ? "Sanntidsdata aktiv" : "Kobler til..."}
    >
      <span className="relative flex h-2 w-2">
        {isConnected && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-stone-400 opacity-75" />
        )}
        <span className={`relative inline-flex rounded-full h-2 w-2 ${isConnected ? "bg-[#D4AF37]" : "bg-stone-300"}`} />
      </span>
      {isConnected ? "Live" : "Offline"}
    </span>
  );
}
