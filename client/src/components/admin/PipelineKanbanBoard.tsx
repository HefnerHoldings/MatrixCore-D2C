import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  Clock,
  CheckCircle2,
  Loader2,
  FileText,
  Send,
  Eye,
  Calendar as CalendarIcon,
  RefreshCw,
  TrendingUp,
  ImageIcon,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AutomationWizard, type AutomationWizardInitial } from "./AutomationWizard";

import { useTranslation } from "react-i18next";
interface UnifiedItem {
  id: string;
  source: "proposal" | "planItem";
  title: string;
  keyword: string;
  category: string | null;
  scheduledDate: string | null;
  status: string;
  column: string;
  keywordVolume: number | null;
  keywordDifficulty: number | null;
  articleId: string | null;
  featuredImageUrl: string | null;
  views: number;
  seoScore: number | null;
  createdAt: string;
}

interface UnifiedStatus {
  columns: {
    planned: number;
    ready: number;
    inProgress: number;
    review: number;
    published: number;
  };
  items: UnifiedItem[];
  weekSummary: {
    planned: number;
    inProgress: number;
    review: number;
    published: number;
    totalVolume: number;
  };
}

const KANBAN_COLUMNS = [
  { key: "planned", label: "Planlagt", icon: Clock, color: "border-stone-300", headerBg: "bg-stone-50", dot: "bg-stone-400" },
  { key: "ready", label: "Klar", icon: CheckCircle2, color: "border-amber-300", headerBg: "bg-amber-50", dot: "bg-amber-400" },
  { key: "inProgress", label: "Under arbeid", icon: Loader2, color: "border-blue-300", headerBg: "bg-blue-50", dot: "bg-blue-400" },
  { key: "review", label: "Til godkjenning", icon: FileText, color: "border-purple-300", headerBg: "bg-purple-50", dot: "bg-purple-400" },
  { key: "published", label: "Publisert", icon: Send, color: "border-green-300", headerBg: "bg-green-50", dot: "bg-green-400" },
];

function getActionForColumn(column: string, source: "proposal" | "planItem"): { label: string; action: string } | null {
  switch (column) {
    case "planned": return { label: "Godkjenn tema", action: "approve" };
    case "ready":
      // Plan items open the AutomationWizard pre-filled with their planItemId/keyword.
      // Proposals still use the legacy outline-generation flow.
      if (source === "planItem") return { label: "Generer", action: "openWizard" };
      return { label: "Generer", action: "generate" };
    case "review": return { label: "Godkjenn artikkel", action: "publish" };
    default: return null;
  }
}

function ImagePlanControls({ articleId }: { articleId: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showPlan, setShowPlan] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const { data: imagePlan, isLoading: loadingPlan } = useQuery<{
    articleId: string;
    title: string;
    currentImage: string | null;
    plan: {
      motifCategory: string;
      motifDescription: string;
      composition: string;
      lighting: string;
      colorTone: string;
      sceneInstruction: string;
      imageSource: string;
    };
  }>({
    queryKey: ["image-plan", articleId],
    queryFn: () => apiRequest(`/api/admin/articles/${articleId}/image-plan`),
    enabled: showPlan,
  });

  const handleRegenerate = async () => {
    setRegenerating(true);
    try {
      await apiRequest(`/api/admin/articles/${articleId}/regenerate-image`, { method: "POST" });
      queryClient.invalidateQueries({ queryKey: ["unified-pipeline-status"] });
      toast({ title: "Bilde regenerert" });
    } catch {
      toast({ title: "Kunne ikke regenerere bilde", variant: "destructive" });
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <div className="mt-1.5 border-t border-stone-100 pt-1.5">
      <div className="flex items-center gap-1">
        <button
          className="text-[9px] text-stone-500 hover:text-stone-700 flex items-center gap-0.5 transition-colors"
          onClick={() => setShowPlan(!showPlan)}
          data-testid={`button-image-plan-${articleId}`}
        >
          <ImageIcon size={9} />
          {showPlan ? "Skjul bildeplan" : "Vis bildeplan"}
        </button>
        <button
          className="text-[9px] text-stone-500 hover:text-blue-600 flex items-center gap-0.5 ml-auto transition-colors"
          onClick={handleRegenerate}
          disabled={regenerating}
          data-testid={`button-regenerate-image-${articleId}`}
        >
          <RotateCcw size={9} className={regenerating ? "animate-spin" : ""} />
          Regenerer
        </button>
      </div>
      {showPlan && (
        <div className="mt-1 bg-stone-50 border border-stone-100 p-2 text-[9px] space-y-0.5" data-testid={`image-plan-panel-${articleId}`}>
          {loadingPlan ? (
            <span className="text-stone-400">Laster bildeplan...</span>
          ) : imagePlan?.plan ? (
            <>
              <div><span className="font-semibold text-stone-600">Motiv:</span> <span className="text-stone-700">{imagePlan.plan.motifDescription}</span></div>
              <div><span className="font-semibold text-stone-600">Komposisjon:</span> <span className="text-stone-700">{imagePlan.plan.composition}</span></div>
              <div><span className="font-semibold text-stone-600">Lys:</span> <span className="text-stone-700">{imagePlan.plan.lighting}</span></div>
              <div><span className="font-semibold text-stone-600">Fargetone:</span> <span className="text-stone-700">{imagePlan.plan.colorTone}</span></div>
              <div><span className="font-semibold text-stone-600">Kilde:</span> <span className="text-stone-700">{imagePlan.plan.imageSource}</span></div>
              <div><span className="font-semibold text-stone-600">Scene:</span> <span className="text-stone-700">{imagePlan.plan.sceneInstruction}</span></div>
            </>
          ) : (
            <span className="text-stone-400">Ingen bildeplan tilgjengelig</span>
          )}
        </div>
      )}
    </div>
  );
}

export function PipelineKanbanBoard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardInitial, setWizardInitial] = useState<AutomationWizardInitial>({ mode: "weekly" });

  const { data: unifiedData, isLoading } = useQuery<UnifiedStatus>({
    queryKey: ["unified-pipeline-status"],
    queryFn: () => apiRequest<UnifiedStatus>("/api/admin/pipeline/unified-status"),
    refetchInterval: 15000,
  });

  const actionMutation = useMutation({
    mutationFn: async ({ id, action, source }: { id: string; action: string; source: string }) => {
      if (source === "proposal") {
        if (action === "approve") {
          return apiRequest(`/api/admin/pipeline/proposals/${id}/approve`, { method: "POST", body: JSON.stringify({}) });
        } else if (action === "generate") {
          return apiRequest(`/api/admin/pipeline/proposals/${id}/generate-outline`, { method: "POST" });
        } else if (action === "publish") {
          return apiRequest(`/api/admin/pipeline/proposals/${id}/publish`, { method: "POST", body: JSON.stringify({ asDraft: false }) });
        }
      } else {
        if (action === "approve") {
          return apiRequest(`/api/admin/content-plan-items/${id}/approve`, { method: "POST" });
        } else if (action === "publish") {
          return apiRequest(`/api/admin/content-plan-items/${id}/publish`, { method: "POST" });
        }
      }
      throw new Error(`Ukjent handling: ${action} for ${source}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["unified-pipeline-status"] });
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
      queryClient.invalidateQueries({ queryKey: ["autopilot-stats"] });
      setProcessingId(null);
      toast({ title: t("pipelineKanbanBoard:handlingUtfoert") });
    },
    onError: (err: Error) => {
      setProcessingId(null);
      toast({ title: err.message || "Handling feilet", variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-stone-500" data-testid="kanban-loading">
        <Loader2 className="animate-spin mr-2" size={16} /> Laster pipeline...
      </div>
    );
  }

  const items = unifiedData?.items || [];
  const columns = unifiedData?.columns || { planned: 0, ready: 0, inProgress: 0, review: 0, published: 0 };

  const fourteenDaysAgo = new Date();
  fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14);
  const publishedItems = items.filter(i => i.column === "published");
  const recentPublished = publishedItems.filter(i => {
    if (!i.createdAt) return false;
    return new Date(i.createdAt) >= fourteenDaysAgo;
  });

  return (
    <div className="space-y-0" data-testid="kanban-board">
      <div className="grid grid-cols-5 gap-3" data-testid="kanban-columns">
        {KANBAN_COLUMNS.map(col => {
          const colItems = col.key === "published"
            ? recentPublished
            : items.filter(i => i.column === col.key);
          const colCount = columns[col.key as keyof typeof columns] || 0;

          return (
            <div key={col.key} className={`border ${col.color} bg-white min-h-[300px] flex flex-col`} data-testid={`kanban-column-${col.key}`}>
              <div className={`${col.headerBg} px-3 py-2.5 border-b ${col.color} flex items-center justify-between`}>
                <div className="flex items-center gap-2">
                  <div className={`w-2 h-2 rounded-full ${col.dot}`} />
                  <span className="text-xs font-semibold text-stone-700">{col.label}</span>
                </div>
                <span className="text-xs font-bold text-stone-900 bg-white/80 px-1.5 py-0.5 rounded" data-testid={`kanban-count-${col.key}`}>
                  {colCount}
                </span>
              </div>
              <div className="flex-1 p-2 space-y-2 overflow-y-auto max-h-[500px]">
                {colItems.length === 0 ? (
                  <div className="text-center py-8 text-stone-400 text-xs">Ingen artikler</div>
                ) : (
                  colItems.map(item => {
                    const colAction = getActionForColumn(col.key, item.source);
                    const isProcessing = processingId === item.id;

                    return (
                      <div
                        key={`${item.source}-${item.id}`}
                        className="border border-stone-200 bg-white p-2.5 hover:shadow-sm transition-shadow"
                        data-testid={`kanban-card-${item.id}`}
                      >
                        <h4 className="text-xs font-medium text-stone-900 leading-tight line-clamp-2 mb-1">
                          {item.title}
                        </h4>
                        <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                          <span className="text-[10px] text-stone-500 truncate max-w-[120px]">{item.keyword}</span>
                          {item.keywordVolume != null && item.keywordVolume > 0 && (
                            <span className="text-[9px] font-medium px-1 py-0.5 bg-blue-50 text-blue-600">
                              {item.keywordVolume}/mnd
                            </span>
                          )}
                        </div>
                        {item.scheduledDate && (
                          <div className="flex items-center gap-1 text-[10px] text-stone-400 mb-1.5">
                            <CalendarIcon size={9} />
                            {new Date(item.scheduledDate).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })}
                          </div>
                        )}

                        {item.featuredImageUrl && (col.key === "ready" || col.key === "inProgress" || col.key === "review" || col.key === "published") && (
                          <div className="mb-1.5 border border-stone-100 overflow-hidden">
                            <img src={item.featuredImageUrl} alt="" className="w-full h-16 object-cover" data-testid={`img-preview-${item.id}`} />
                          </div>
                        )}

                        {(col.key === "review" || col.key === "ready") && item.articleId && (
                          <ImagePlanControls articleId={item.articleId} />
                        )}

                        {col.key === "published" && (
                          <div className="flex items-center gap-2 text-[10px] text-stone-500 mt-1">
                            <span className="flex items-center gap-0.5">
                              <Eye size={9} /> {item.views}
                            </span>
                            {item.seoScore != null && item.seoScore > 0 && (
                              <span className={`flex items-center gap-0.5 ${item.seoScore >= 70 ? "text-green-600" : item.seoScore >= 40 ? "text-amber-600" : "text-red-500"}`}>
                                SEO {item.seoScore}
                              </span>
                            )}
                          </div>
                        )}

                        {colAction && (
                          <Button
                            size="sm"
                            className="w-full mt-2 h-6 text-[10px] bg-stone-900 hover:bg-stone-800 text-white rounded-none"
                            disabled={colAction.action !== "openWizard" && (isProcessing || actionMutation.isPending)}
                            onClick={() => {
                              if (colAction.action === "openWizard") {
                                setWizardInitial({
                                  mode: "single",
                                  planItemId: item.id,
                                  keyword: item.keyword,
                                });
                                setWizardOpen(true);
                                return;
                              }
                              setProcessingId(item.id);
                              actionMutation.mutate({ id: item.id, action: colAction.action, source: item.source });
                            }}
                            data-testid={`button-kanban-action-${item.id}`}
                          >
                            {isProcessing ? <RefreshCw size={9} className="animate-spin mr-1" /> : null}
                            {colAction.label}
                          </Button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      <AutomationWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        initial={wizardInitial}
      />
    </div>
  );
}

const STATUS_LABELS: Record<string, { label: string; bg: string; text: string }> = {
  planned: { label: "Planlagt", bg: "bg-stone-100", text: "text-stone-600" },
  ready: { label: "Klar", bg: "bg-amber-50", text: "text-amber-700" },
  inProgress: { label: "Under arbeid", bg: "bg-blue-50", text: "text-blue-700" },
  review: { label: "Til godkjenning", bg: "bg-purple-50", text: "text-purple-700" },
  published: { label: "Publisert", bg: "bg-green-50", text: "text-green-700" },
};

export function PipelineQueueView() {
  const { data: unifiedData, isLoading } = useQuery<UnifiedStatus>({
    queryKey: ["unified-pipeline-status"],
    queryFn: () => apiRequest<UnifiedStatus>("/api/admin/pipeline/unified-status"),
    refetchInterval: 15000,
  });

  const [statusFilter, setStatusFilter] = useState<string>("all");

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-stone-500" data-testid="queue-loading">
        <Loader2 className="animate-spin mr-2" size={16} /> Laster pipeline...
      </div>
    );
  }

  const items = unifiedData?.items || [];
  const filtered = statusFilter === "all" ? items : items.filter(i => i.column === statusFilter);
  const sortedItems = [...filtered].sort((a, b) => {
    const dateA = a.scheduledDate ? new Date(a.scheduledDate).getTime() : new Date(a.createdAt).getTime();
    const dateB = b.scheduledDate ? new Date(b.scheduledDate).getTime() : new Date(b.createdAt).getTime();
    return dateA - dateB;
  });

  return (
    <div className="space-y-3" data-testid="queue-view">
      <div className="flex gap-1.5 flex-wrap">
        <button
          onClick={() => setStatusFilter("all")}
          className={`text-[10px] px-2 py-1 border transition-colors ${statusFilter === "all" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200 hover:bg-stone-50"}`}
          data-testid="button-filter-all"
        >
          Alle ({items.length})
        </button>
        {Object.entries(STATUS_LABELS).map(([key, config]) => {
          const count = items.filter(i => i.column === key).length;
          return (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`text-[10px] px-2 py-1 border transition-colors ${statusFilter === key ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200 hover:bg-stone-50"}`}
              data-testid={`button-filter-${key}`}
            >
              {config.label} ({count})
            </button>
          );
        })}
      </div>

      <div className="border border-stone-200 bg-white divide-y divide-stone-100" data-testid="queue-list">
        {sortedItems.length === 0 ? (
          <div className="text-center py-8 text-stone-400 text-xs">Ingen artikler i denne visningen</div>
        ) : (
          sortedItems.map(item => {
            const status = STATUS_LABELS[item.column] || { label: item.column, bg: "bg-stone-100", text: "text-stone-600" };
            return (
              <div key={`${item.source}-${item.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-stone-50/50 transition-colors" data-testid={`queue-item-${item.id}`}>
                {item.featuredImageUrl && (
                  <img src={item.featuredImageUrl} alt="" className="w-10 h-10 object-cover border border-stone-100 shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-stone-900 truncate">{item.title}</p>
                  <p className="text-[10px] text-stone-500 truncate">{item.keyword}</p>
                </div>
                <div className="text-[10px] text-stone-500 shrink-0">
                  {item.scheduledDate ? new Date(item.scheduledDate).toLocaleDateString("nb-NO", { day: "numeric", month: "short" }) : "—"}
                </div>
                <span className={`text-[10px] px-2 py-0.5 ${status.bg} ${status.text} shrink-0`} data-testid={`badge-status-${item.id}`}>
                  {status.label}
                </span>
                {item.column === "published" && (
                  <span className="text-[10px] text-stone-400 shrink-0 flex items-center gap-0.5">
                    <Eye size={9} /> {item.views}
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function PipelineCalendarView() {
  const { data: unifiedData, isLoading } = useQuery<UnifiedStatus>({
    queryKey: ["unified-pipeline-status"],
    queryFn: () => apiRequest<UnifiedStatus>("/api/admin/pipeline/unified-status"),
    refetchInterval: 15000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-stone-500" data-testid="calendar-loading">
        <Loader2 className="animate-spin mr-2" size={16} /> Laster kalender...
      </div>
    );
  }

  const items = unifiedData?.items || [];
  const now = new Date();
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay() + 1);
  startOfWeek.setHours(0, 0, 0, 0);

  const weeks: Date[][] = [];
  for (let w = -1; w < 4; w++) {
    const weekDays: Date[] = [];
    for (let d = 0; d < 7; d++) {
      const day = new Date(startOfWeek);
      day.setDate(startOfWeek.getDate() + w * 7 + d);
      weekDays.push(day);
    }
    weeks.push(weekDays);
  }

  const DAY_NAMES = ["Man", "Tir", "Ons", "Tor", "Fre", t("pipelineKanbanBoard:loer"), t("pipelineKanbanBoard:soen")];

  function getItemsForDate(date: Date): UnifiedItem[] {
    const dateStr = date.toISOString().split("T")[0];
    return items.filter(i => {
      if (!i.scheduledDate) return false;
      return new Date(i.scheduledDate).toISOString().split("T")[0] === dateStr;
    });
  }

  const today = new Date().toISOString().split("T")[0];

  return (
    <div className="space-y-0" data-testid="calendar-view">
      <div className="grid grid-cols-7 border border-stone-200 bg-stone-50">
        {DAY_NAMES.map(d => (
          <div key={d} className="text-center text-[10px] font-semibold text-stone-500 py-1.5 border-r border-stone-200 last:border-r-0 uppercase tracking-wider">
            {d}
          </div>
        ))}
      </div>
      {weeks.map((week, wi) => (
        <div key={wi} className="grid grid-cols-7 border-x border-b border-stone-200">
          {week.map((day, di) => {
            const dayStr = day.toISOString().split("T")[0];
            const dayItems = getItemsForDate(day);
            const isToday = dayStr === today;
            return (
              <div
                key={di}
                className={`min-h-[80px] p-1.5 border-r border-stone-200 last:border-r-0 ${isToday ? "bg-blue-50/30" : "bg-white"}`}
                data-testid={`calendar-day-${dayStr}`}
              >
                <div className={`text-[10px] font-medium mb-1 ${isToday ? "text-blue-600" : "text-stone-400"}`}>
                  {day.getDate()}
                </div>
                <div className="space-y-0.5">
                  {dayItems.map(item => {
                    const status = STATUS_LABELS[item.column] || { label: item.column, bg: "bg-stone-100", text: "text-stone-600" };
                    return (
                      <div
                        key={`${item.source}-${item.id}`}
                        className={`text-[8px] px-1 py-0.5 truncate ${status.bg} ${status.text}`}
                        title={item.title}
                        data-testid={`calendar-item-${item.id}`}
                      >
                        {item.title}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
