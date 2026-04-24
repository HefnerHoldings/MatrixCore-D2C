import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, formatDateShort } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  Plus,
  Check,
  Trash2,
  Edit,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Calendar,
  FileText,
  Clock,
  Zap,
  AlertCircle,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type { ContentPlan, ContentPlanItem, Category, ActionItemsData } from "./ContentPlanTab-types";
import {
  dayNames,
  monthNames,
  getRelevanceBg,
  getPlanItemStatusBadge,
  getPlanItemStatusLabel,
  getPlanStatusBadge,
} from "./ContentPlanTab-types";
import { BulkPlanModal, EditItemDialog } from "./ContentPlanTab-dialogs";

export function PlansSubTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [showGeneratePlan, setShowGeneratePlan] = useState(false);
  const [genMonth, setGenMonth] = useState(new Date().getMonth() + 1);
  const [genYear, setGenYear] = useState(new Date().getFullYear());
  const [expandedPlanId, setExpandedPlanId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<ContentPlanItem | null>(null);
  const [generatingItemIds, setGeneratingItemIds] = useState<Set<string>>(new Set());
  const pollingRef = useRef<NodeJS.Timeout | null>(null);
  const [showBulkPlan, setShowBulkPlan] = useState(false);

  const { data: plans = [], isLoading } = useQuery<ContentPlan[]>({
    queryKey: ["admin-content-plans"],
    queryFn: () => apiRequest<ContentPlan[]>("/api/admin/content-plans"),
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const { data: planDetail } = useQuery<{ plan: ContentPlan; items: ContentPlanItem[] }>({
    queryKey: ["admin-content-plan", expandedPlanId],
    queryFn: () => apiRequest<{ plan: ContentPlan; items: ContentPlanItem[] }>(`/api/admin/content-plans/${expandedPlanId}`),
    enabled: !!expandedPlanId,
  });

  const generatePlanMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/content-plans/generate", {
        method: "POST",
        body: JSON.stringify({ month: genMonth, year: genYear }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });
      setShowGeneratePlan(false);
      toast({ title: "Plan generert" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved generering", description: err.message, variant: "destructive" });
    },
  });

  const generateNowMutation = useMutation({
    mutationFn: (itemId: string) =>
      apiRequest(`/api/admin/content-plan-items/${itemId}/generate-now`, { method: "POST" }),
    onMutate: (itemId: string) => {
      setGeneratingItemIds(prev => new Set([...prev, itemId]));
    },
    onSuccess: (_data, _itemId) => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      toast({ title: "Generering startet", description: "Artikkelen genereres i bakgrunnen. Status oppdateres automatisk." });
    },
    onError: (err: Error, itemId: string) => {
      setGeneratingItemIds(prev => { const s = new Set(prev); s.delete(itemId); return s; });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      toast({ title: "Kunne ikke starte generering", description: err.message, variant: "destructive" });
    },
  });

  const retryItemMutation = useMutation({
    mutationFn: (itemId: string) =>
      apiRequest(`/api/admin/content-plan-items/${itemId}/retry`, { method: "POST" }),
    onMutate: (itemId: string) => {
      setGeneratingItemIds(prev => new Set([...prev, itemId]));
    },
    onSuccess: (_data, _itemId) => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      toast({ title: "Ny generering startet", description: "Artikkelen genereres på nytt i bakgrunnen." });
    },
    onError: (err: Error, itemId: string) => {
      setGeneratingItemIds(prev => { const s = new Set(prev); s.delete(itemId); return s; });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      toast({ title: "Kunne ikke starte ny generering", description: err.message, variant: "destructive" });
    },
  });

  useEffect(() => {
    const hasGenerating = planDetail?.items?.some(i => i.status === "generating" || generatingItemIds.has(i.id));
    if (hasGenerating && expandedPlanId) {
      if (!pollingRef.current) {
        pollingRef.current = setInterval(() => {
          queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
        }, 5000);
      }
    } else {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    }
    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [planDetail?.items, generatingItemIds, expandedPlanId, queryClient]);

  const approvePlanMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/content-plans/${id}/approve`, { method: "PUT" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      toast({ title: "Plan godkjent" });
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/content-plan-items/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });
      toast({ title: "Element fjernet" });
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ContentPlanItem> }) =>
      apiRequest(`/api/admin/content-plan-items/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      setEditingItem(null);
      toast({ title: "Element oppdatert" });
    },
  });

  const { data: actionItems } = useQuery<ActionItemsData>({
    queryKey: ["/api/admin/action-items"],
    queryFn: () => apiRequest<ActionItemsData>("/api/admin/action-items"),
    refetchInterval: 30000,
  });
  const pendingArticles = actionItems?.pendingReviewArticles || [];

  const approveMutation = useMutation({
    mutationFn: (articleId: string) =>
      apiRequest(`/api/admin/review/${articleId}/approve`, { method: "POST", body: JSON.stringify({}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/action-items"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({ title: "Artikkel godkjent" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved godkjenning", description: err.message, variant: "destructive" });
    },
  });

  return (
    <div className="space-y-6" data-testid="panel-plans">
      {pendingArticles.length > 0 && (
        <div className="bg-white border border-stone-200 p-5" data-testid="panel-pending-reviews">
          <div className="flex items-center gap-2 mb-4">
            <span className="w-5 h-5 bg-stone-100 flex items-center justify-center flex-shrink-0">
              <Clock size={12} className="text-stone-500" />
            </span>
            <h3 className="text-sm font-semibold text-stone-900">Venter på godkjenning</h3>
            <span className="text-[10px] font-bold bg-stone-100 text-stone-600 px-1.5 py-0.5">{pendingArticles.length}</span>
          </div>
          <div className="space-y-1.5">
            {pendingArticles.map((article) => (
              <div key={article.id}
                className="flex items-center gap-3 px-3 py-2.5 border border-stone-100 hover:border-stone-200 transition-colors"
                data-testid={`row-pending-review-${article.id}`}
              >
                <FileText size={14} className="text-stone-400 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-stone-800 truncate">{article.title || "Uten tittel"}</p>
                  <p className="text-[11px] text-stone-500">
                    {article.categoryId && categories.length > 0 && (
                      <span className="mr-2">{categories.find(c => c.id === article.categoryId)?.name || ""}</span>
                    )}
                    {article.createdAt && <span>Opprettet {formatDateShort(article.createdAt)}</span>}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button
                    onClick={() => approveMutation.mutate(article.id)}
                    disabled={approveMutation.isPending}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#C4A030] text-white hover:bg-stone-700 transition-colors"
                    data-testid={`button-approve-article-${article.id}`}
                  >
                    <Check size={12} />
                    Godkjenn
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {showBulkPlan && <BulkPlanModal onClose={() => setShowBulkPlan(false)} />}

      <div className="bg-white border border-stone-200 p-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <h3 className="text-lg font-serif text-[#1C1C1C]">Publiseringsplaner</h3>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowBulkPlan(true)}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium border border-[#D4AF37] text-[#D4AF37] hover:bg-stone-50 transition-colors"
              data-testid="button-fill-calendar"
            >
              <Calendar size={16} />
              Fyll kalender
            </button>
          <div className="relative">
            <button
              onClick={() => setShowGeneratePlan(!showGeneratePlan)}
              className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-none px-4 py-2 text-sm font-medium flex items-center gap-2"
              data-testid="button-generate-plan"
            >
              <Plus size={16} />
              Generer ny plan
            </button>
            {showGeneratePlan && (
              <div className="absolute right-0 top-full mt-2 bg-white border border-stone-200 rounded-none p-4 z-20 w-72">
                <div className="mb-3">
                  <label className="text-sm font-medium text-stone-700 block mb-1">Måned</label>
                  <select
                    value={genMonth}
                    onChange={(e) => setGenMonth(parseInt(e.target.value))}
                    className="w-full border border-stone-200 rounded-none px-3 py-2 text-sm"
                    data-testid="select-gen-month"
                  >
                    {monthNames.map((m, i) => (
                      <option key={i} value={i + 1}>{m}</option>
                    ))}
                  </select>
                </div>
                <div className="mb-4">
                  <label className="text-sm font-medium text-stone-700 block mb-1">År</label>
                  <input
                    type="number"
                    value={genYear}
                    onChange={(e) => setGenYear(parseInt(e.target.value))}
                    className="w-full border border-stone-200 rounded-none px-3 py-2 text-sm"
                    data-testid="input-gen-year"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => generatePlanMutation.mutate()}
                    disabled={generatePlanMutation.isPending}
                    className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-none px-4 py-2 text-sm font-medium flex items-center gap-2 flex-1"
                    data-testid="button-confirm-generate-plan"
                  >
                    {generatePlanMutation.isPending ? (
                      <RefreshCw size={14} className="animate-spin" />
                    ) : (
                      <Calendar size={14} />
                    )}
                    Generer
                  </button>
                  <button
                    onClick={() => setShowGeneratePlan(false)}
                    className="bg-stone-100 text-stone-700 hover:bg-stone-200 rounded-none px-3 py-2 text-sm font-medium"
                    data-testid="button-cancel-generate-plan"
                  >
                    Avbryt
                  </button>
                </div>
              </div>
            )}
          </div>
          </div>
        </div>

        {isLoading ? (
          <div className="text-center py-12 text-stone-500">Laster planer...</div>
        ) : plans.length === 0 ? (
          <div className="text-center py-12">
            <Calendar size={32} className="mx-auto text-stone-500 mb-3" />
            <p className="text-sm text-stone-500">Ingen publiseringsplaner opprettet</p>
            <p className="text-xs text-stone-500 mt-1">Generer en ny plan for å komme i gang</p>
          </div>
        ) : (
          <div className="space-y-3">
            {plans.map((plan) => {
              const isExpanded = expandedPlanId === plan.id;
              return (
                <div key={plan.id} className="border border-stone-200 rounded-none overflow-hidden" data-testid={`card-plan-${plan.id}`}>
                  <button
                    onClick={() => setExpandedPlanId(isExpanded ? null : plan.id)}
                    className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors text-left"
                    data-testid={`button-expand-plan-${plan.id}`}
                  >
                    <div className="flex items-center gap-4">
                      <div>
                        <h4 className="font-medium text-stone-900">
                          {monthNames[plan.month - 1]} {plan.year}
                        </h4>
                        <div className="flex items-center gap-3 mt-1 text-xs text-stone-500">
                          <span>{plan.totalArticles} artikler</span>
                          <span>Opprettet {formatDateShort(plan.createdAt)}</span>
                          {plan.approvedAt && (
                            <span className="text-[#D4AF37]">Godkjent {formatDateShort(plan.approvedAt)}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`px-2 py-0.5 rounded-sm text-xs font-medium ${getPlanStatusBadge(plan.status)}`}>
                        {plan.status === "approved" ? "Godkjent" : plan.status === "active" ? "Aktiv" : plan.status === "completed" ? "Fullført" : plan.status}
                      </span>
                      {isExpanded ? <ChevronUp size={16} className="text-stone-500" /> : <ChevronDown size={16} className="text-stone-500" />}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-stone-200 p-4">
                      {plan.status !== "approved" && (
                        <div className="mb-4">
                          <button
                            onClick={() => approvePlanMutation.mutate(plan.id)}
                            disabled={approvePlanMutation.isPending}
                            className="bg-[#C4A030] text-white hover:bg-stone-700 rounded-none px-4 py-2 text-sm font-medium flex items-center gap-2"
                            data-testid={`button-approve-plan-${plan.id}`}
                          >
                            {approvePlanMutation.isPending ? (
                              <RefreshCw size={14} className="animate-spin" />
                            ) : (
                              <Check size={14} />
                            )}
                            Godkjenn plan
                          </button>
                        </div>
                      )}

                      {plan.notes && (
                        <p className="text-sm text-stone-500 mb-4 italic">{plan.notes}</p>
                      )}

                      {planDetail?.items ? (
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm" data-testid={`table-plan-items-${plan.id}`}>
                            <thead>
                              <tr className="border-b border-stone-200">
                                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Publiseringsdato</th>
                                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Søkeord</th>
                                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Kategori</th>
                                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Volum</th>
                                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Konkurranse</th>
                                <th className="text-center py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Relevans</th>
                                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Est. verdi</th>
                                <th className="text-center py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Handlinger</th>
                              </tr>
                            </thead>
                            <tbody>
                              {planDetail.items.map((item) => {
                                const cat = categories.find((c) => c.id === item.categoryId);
                                return (
                                  <tr key={item.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-plan-item-${item.id}`}>
                                    <td className="py-3 px-3 text-stone-700">
                                      <div>{formatDateShort(item.publishDate)}</div>
                                      {item.dayOfWeek && (
                                        <div className="text-xs text-stone-500">{dayNames[item.dayOfWeek] || item.dayOfWeek}</div>
                                      )}
                                    </td>
                                    <td className="py-3 px-3 max-w-xs">
                                      <div className="font-medium text-stone-800 flex items-center gap-1.5 flex-wrap">
                                        {item.searchPhrase}
                                        {item.articleId && (
                                          <span className="text-[10px] text-[#D4AF37]">
                                            <FileText size={10} className="inline" /> Artikkel
                                          </span>
                                        )}
                                        {item.similarityWarning && (
                                          <span className="text-[10px] bg-stone-100 text-stone-600 px-1.5 py-0.5 flex items-center gap-0.5 flex-shrink-0" title={item.similarityWarning}>
                                            <AlertCircle size={9} />
                                            Ligner
                                          </span>
                                        )}
                                      </div>
                                      {item.contentBrief && (
                                        <p className="text-xs text-stone-500 mt-1 line-clamp-2" title={item.contentBrief} data-testid={`text-content-brief-${item.id}`}>{item.contentBrief}</p>
                                      )}
                                      {item.llmFocus && (
                                        <p className="text-[10px] text-stone-600 mt-0.5 italic line-clamp-1" title={item.llmFocus} data-testid={`text-llm-focus-${item.id}`}>{item.llmFocus}</p>
                                      )}
                                    </td>
                                    <td className="py-3 px-3 text-stone-600">{cat?.name || "–"}</td>
                                    <td className="text-right py-3 px-3 tabular-nums text-stone-600">
                                      {item.estimatedVolume?.toLocaleString("nb-NO") ?? "–"}
                                    </td>
                                    <td className="py-3 px-3 text-stone-600">{item.competition || "–"}</td>
                                    <td className="text-center py-3 px-3">
                                      {item.relevanceScore != null ? (
                                        <span className={`px-2 py-0.5 rounded-sm text-xs font-medium ${getRelevanceBg(item.relevanceScore)}`}>
                                          {item.relevanceScore}
                                        </span>
                                      ) : "–"}
                                    </td>
                                    <td className="text-right py-3 px-3 tabular-nums text-stone-600" data-testid={`text-estimated-value-${item.id}`}>
                                      {item.estimatedValue != null ? (
                                        <span className={`font-medium ${item.estimatedValue >= 500 ? "text-stone-700" : item.estimatedValue >= 100 ? "text-stone-600" : "text-stone-600"}`}>
                                          {item.estimatedValue.toLocaleString("nb-NO")} kr
                                        </span>
                                      ) : "–"}
                                    </td>
                                    <td className="text-center py-3 px-3">
                                      <div className="flex flex-col items-center gap-1">
                                        <span className={`px-2 py-0.5 rounded-sm text-xs font-medium ${getPlanItemStatusBadge(item.status)}`} data-testid={`badge-item-status-${item.id}`}>
                                          {generatingItemIds.has(item.id) ? "Genererer..." : getPlanItemStatusLabel(item.status)}
                                        </span>
                                        {item.lastError && !generatingItemIds.has(item.id) && (
                                          <span className="text-[10px] text-stone-500 max-w-[100px] text-center line-clamp-1" title={item.lastError} data-testid={`text-item-error-${item.id}`}>
                                            Feil
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="text-right py-3 px-3">
                                      <div className="flex items-center justify-end gap-1">
                                        {(item.status === "failed") && !generatingItemIds.has(item.id) && (
                                          <button
                                            onClick={() => retryItemMutation.mutate(item.id)}
                                            disabled={retryItemMutation.isPending}
                                            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-stone-600 hover:bg-stone-600 transition-colors disabled:opacity-50"
                                            title="Prøv igjen"
                                            data-testid={`button-retry-item-${item.id}`}
                                          >
                                            <RotateCcw size={11} />
                                            Prøv igjen
                                          </button>
                                        )}
                                        {(item.status === "approved" || item.status === "planned") && !item.articleId && !generatingItemIds.has(item.id) && (
                                          <>
                                            <button
                                              onClick={() => navigate(`/admin/blueprint/${item.id}`)}
                                              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-stone-700 bg-white border border-stone-300 hover:bg-stone-50 transition-colors"
                                              title="Åpne blueprint før generering"
                                              data-testid={`button-blueprint-${item.id}`}
                                            >
                                              <Sparkles size={11} />
                                              Blueprint
                                            </button>
                                            <button
                                              onClick={() => generateNowMutation.mutate(item.id)}
                                              disabled={generateNowMutation.isPending}
                                              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-[#D4AF37] hover:bg-[#C4A030] transition-colors disabled:opacity-50"
                                              title="Generer nå (uten blueprint)"
                                              data-testid={`button-generate-now-${item.id}`}
                                            >
                                              <Zap size={11} />
                                              Generer nå
                                            </button>
                                          </>
                                        )}
                                        {(item.status === "generating" || generatingItemIds.has(item.id)) && (
                                          <span className="flex items-center gap-1 px-2 py-1 text-[11px] text-stone-600 bg-stone-50 border border-stone-200 max-w-[130px]" title={item.generationStage || "Genererer..."}>
                                            <RefreshCw size={11} className="animate-spin flex-shrink-0" />
                                            <span className="truncate">{item.generationStage || "Genererer..."}</span>
                                          </span>
                                        )}
                                        <button
                                          onClick={() => setEditingItem(item)}
                                          className="p-1.5 text-stone-500 hover:bg-stone-100 rounded"
                                          title="Rediger"
                                          data-testid={`button-edit-item-${item.id}`}
                                        >
                                          <Edit size={15} />
                                        </button>
                                        <button
                                          onClick={() => {
                                            if (confirm("Fjerne dette elementet fra planen?")) deleteItemMutation.mutate(item.id);
                                          }}
                                          className="p-1.5 text-stone-500 hover:bg-stone-50 rounded"
                                          title="Fjern"
                                          data-testid={`button-delete-item-${item.id}`}
                                        >
                                          <Trash2 size={15} />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="text-center py-8 text-stone-500">
                          <RefreshCw size={16} className="animate-spin mx-auto mb-2" />
                          Laster plandetaljer...
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editingItem && (
        <EditItemDialog
          item={editingItem}
          categories={categories}
          onClose={() => setEditingItem(null)}
          onSave={(id, data) => updateItemMutation.mutate({ id, data })}
          isSaving={updateItemMutation.isPending}
        />
      )}
    </div>
  );
}
