import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  Plus,
  Check,
  Trash2,
  Edit,
  RefreshCw,
  Search,
  Sparkles,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import type { KeywordSuggestion, Category } from "./ContentPlanTab-types";
import { intentLabels, getDifficultyColor, getRelevanceBg } from "./ContentPlanTab-types";

import { useTranslation } from "react-i18next";
type SortKey =
  | "keyword"
  | "searchVolume"
  | "difficulty"
  | "relevanceScore"
  | "searchIntent"
  | "estimatedTraffic"
  | "category"
  | "approved";

export function KeywordsSubTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showGenerate, setShowGenerate] = useState(false);
  const [genCategoryId, setGenCategoryId] = useState("");
  const [genCount, setGenCount] = useState(20);
  const [filterApproved, setFilterApproved] = useState<"all" | "approved" | "pending">("all");
  const [filterCategory, setFilterCategory] = useState("");
  const [filterIntent, setFilterIntent] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editKeyword, setEditKeyword] = useState("");
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const handleSort = (key: SortKey) => {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir("desc");
      return;
    }
    if (sortDir === "desc") {
      setSortDir("asc");
      return;
    }
    setSortKey(null);
  };

  const { data: keywords = [], isLoading } = useQuery<KeywordSuggestion[]>({
    queryKey: ["admin-search-terms"],
    queryFn: () => apiRequest<KeywordSuggestion[]>("/api/admin/search-terms"),
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const generateMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/search-terms/generate", {
        method: "POST",
        body: JSON.stringify({ categoryId: genCategoryId || null, count: genCount }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-search-terms"] });
      setShowGenerate(false);
      toast({ title: t("contentPlanTabKeywords:soekeordGenerert") });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved generering", description: err.message, variant: "destructive" });
    },
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/search-terms/${id}`, {
        method: "PUT",
        body: JSON.stringify({ approved: true }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-search-terms"] });
      toast({ title: t("contentPlanTabKeywords:soekeordGodkjent") });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, keyword }: { id: string; keyword: string }) =>
      apiRequest(`/api/admin/search-terms/${id}`, {
        method: "PUT",
        body: JSON.stringify({ keyword }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-search-terms"] });
      setEditingId(null);
      toast({ title: t("contentPlanTabKeywords:soekeordOppdatert") });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/search-terms/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-search-terms"] });
      toast({ title: t("contentPlanTabKeywords:soekeordSlettet") });
    },
  });

  const filtered = keywords.filter((kw) => {
    if (filterApproved === "approved" && !kw.approved) return false;
    if (filterApproved === "pending" && kw.approved) return false;
    if (filterCategory && kw.categoryId !== filterCategory) return false;
    if (filterIntent && kw.searchIntent !== filterIntent) return false;
    if (searchQuery && !kw.keyword.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  });

  const getSortValue = (kw: KeywordSuggestion, key: SortKey): string | number => {
    switch (key) {
      case "keyword":
        return kw.keyword?.toLowerCase() ?? "";
      case "searchVolume":
        return kw.searchVolume ?? -1;
      case "difficulty":
        return kw.difficulty ?? -1;
      case "relevanceScore":
        return kw.relevanceScore ?? -1;
      case "searchIntent":
        return (kw.searchIntent ? intentLabels[kw.searchIntent] || kw.searchIntent : "").toLowerCase();
      case "estimatedTraffic":
        return kw.estimatedTraffic ?? -1;
      case "category": {
        const cat = categories.find((c) => c.id === kw.categoryId);
        return (cat?.name ?? "").toLowerCase();
      }
      case "approved":
        return kw.approved ? 1 : 0;
    }
  };

  const sorted = sortKey
    ? [...filtered].sort((a, b) => {
        const av = getSortValue(a, sortKey);
        const bv = getSortValue(b, sortKey);
        if (av < bv) return sortDir === "asc" ? -1 : 1;
        if (av > bv) return sortDir === "asc" ? 1 : -1;
        return 0;
      })
    : filtered;

  const SortIcon = ({ column }: { column: SortKey }) => {
    if (sortKey !== column) return <ArrowUpDown size={12} className="text-stone-400" />;
    return sortDir === "asc" ? (
      <ArrowUp size={12} className="text-[#D4AF37]" />
    ) : (
      <ArrowDown size={12} className="text-[#D4AF37]" />
    );
  };

  return (
    <div className="bg-white border border-stone-200 p-6" data-testid="panel-keywords">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <h3 className="text-lg font-serif text-[#1C1C1C]">{t("contentPlanTabKeywords:soekeord")}</h3>
        <div className="relative">
          <button
            onClick={() => setShowGenerate(!showGenerate)}
            className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-none px-4 py-2 text-sm font-medium flex items-center gap-2"
            data-testid="button-generate-keywords"
          >
            <Sparkles size={16} />
            {t("contentPlanTabKeywords:genererNyeSoekeord")}
          </button>
          {showGenerate && (
            <div className="absolute right-0 top-full mt-2 bg-white border border-stone-200 rounded-none p-4 z-20 w-72">
              <div className="mb-3">
                <label className="text-sm font-medium text-stone-700 block mb-1">Kategori</label>
                <select
                  value={genCategoryId}
                  onChange={(e) => setGenCategoryId(e.target.value)}
                  className="w-full border border-stone-200 rounded-none px-3 py-2 text-sm"
                  data-testid="select-gen-category"
                >
                  <option value="">Alle kategorier</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="mb-4">
                <label className="text-sm font-medium text-stone-700 block mb-1">Antall</label>
                <input
                  type="number"
                  value={genCount}
                  onChange={(e) => setGenCount(parseInt(e.target.value) || 20)}
                  min={1}
                  max={100}
                  className="w-full border border-stone-200 rounded-none px-3 py-2 text-sm"
                  data-testid="input-gen-count"
                />
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => generateMutation.mutate()}
                  disabled={generateMutation.isPending}
                  className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-none px-4 py-2 text-sm font-medium flex items-center gap-2 flex-1"
                  data-testid="button-confirm-generate"
                >
                  {generateMutation.isPending ? (
                    <RefreshCw size={14} className="animate-spin" />
                  ) : (
                    <Sparkles size={14} />
                  )}
                  Generer
                </button>
                <button
                  onClick={() => setShowGenerate(false)}
                  className="bg-stone-100 text-stone-700 hover:bg-stone-200 rounded-none px-3 py-2 text-sm font-medium"
                  data-testid="button-cancel-generate"
                >
                  {t("contentPlanTabKeywords:avbryt")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
          <input
            type="text"
            placeholder={t("contentPlanTabKeywords:soekISoekeord")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full border border-stone-200 rounded-none pl-9 pr-3 py-2 text-sm"
            data-testid="input-keyword-search"
          />
        </div>
        <select
          value={filterApproved}
          onChange={(e) => setFilterApproved(e.target.value as "all" | "approved" | "pending")}
          className="border border-stone-200 rounded-none px-3 py-2 text-sm"
          data-testid="select-filter-approved"
        >
          <option value="all">Alle statuser</option>
          <option value="approved">Godkjent</option>
          <option value="pending">Venter</option>
        </select>
        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          className="border border-stone-200 rounded-none px-3 py-2 text-sm"
          data-testid="select-filter-category"
        >
          <option value="">Alle kategorier</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={filterIntent}
          onChange={(e) => setFilterIntent(e.target.value)}
          className="border border-stone-200 rounded-none px-3 py-2 text-sm"
          data-testid="select-filter-intent"
        >
          <option value="">Alle intensjoner</option>
          <option value="informational">Informasjon</option>
          <option value="transactional">Transaksjon</option>
          <option value="navigational">Navigasjon</option>
          <option value="commercial">Kommersiell</option>
        </select>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-stone-500">{t("contentPlanTabKeywords:lasterSoekeord")}</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12">
          <Search size={32} className="mx-auto text-stone-500 mb-3" />
          <p className="text-sm text-stone-500">{t("contentPlanTabKeywords:ingenSoekeordFunnet")}</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="table-keywords">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort("keyword")}
                    className="inline-flex items-center gap-1 hover:text-stone-700"
                    data-testid="sort-keyword"
                  >
                    {t("contentPlanTabKeywords:soekeord")} <SortIcon column="keyword" />
                  </button>
                </th>
                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort("searchVolume")}
                    className="inline-flex items-center gap-1 hover:text-stone-700 ml-auto"
                    data-testid="sort-searchVolume"
                  >
                    Volum <SortIcon column="searchVolume" />
                  </button>
                </th>
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort("difficulty")}
                    className="inline-flex items-center gap-1 hover:text-stone-700"
                    data-testid="sort-difficulty"
                  >
                    Vanskelighet <SortIcon column="difficulty" />
                  </button>
                </th>
                <th className="text-center py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort("relevanceScore")}
                    className="inline-flex items-center gap-1 hover:text-stone-700 mx-auto"
                    data-testid="sort-relevanceScore"
                  >
                    Relevans <SortIcon column="relevanceScore" />
                  </button>
                </th>
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort("searchIntent")}
                    className="inline-flex items-center gap-1 hover:text-stone-700"
                    data-testid="sort-searchIntent"
                  >
                    Intensjon <SortIcon column="searchIntent" />
                  </button>
                </th>
                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort("estimatedTraffic")}
                    className="inline-flex items-center gap-1 hover:text-stone-700 ml-auto"
                    data-testid="sort-estimatedTraffic"
                  >
                    Trafikk <SortIcon column="estimatedTraffic" />
                  </button>
                </th>
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort("category")}
                    className="inline-flex items-center gap-1 hover:text-stone-700"
                    data-testid="sort-category"
                  >
                    Kategori <SortIcon column="category" />
                  </button>
                </th>
                <th className="text-center py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  <button
                    onClick={() => handleSort("approved")}
                    className="inline-flex items-center gap-1 hover:text-stone-700 mx-auto"
                    data-testid="sort-approved"
                  >
                    Status <SortIcon column="approved" />
                  </button>
                </th>
                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Handlinger</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((kw) => {
                const cat = categories.find((c) => c.id === kw.categoryId);
                const isEditing = editingId === kw.id;
                return (
                  <tr key={kw.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-keyword-${kw.id}`}>
                    <td className="py-3 px-3">
                      {isEditing ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={editKeyword}
                            onChange={(e) => setEditKeyword(e.target.value)}
                            className="border border-stone-300 rounded px-2 py-1 text-sm w-full"
                            data-testid={`input-edit-keyword-${kw.id}`}
                          />
                          <button
                            onClick={() => updateMutation.mutate({ id: kw.id, keyword: editKeyword })}
                            className="text-[#D4AF37] hover:text-stone-700"
                            data-testid={`button-save-edit-${kw.id}`}
                          >
                            <Check size={16} />
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            className="text-stone-500 hover:text-stone-600"
                            data-testid={`button-cancel-edit-${kw.id}`}
                          >
                            <X size={16} />
                          </button>
                        </div>
                      ) : (
                        <span className="font-medium text-stone-800">{kw.keyword}</span>
                      )}
                      {kw.isLongTail && (
                        <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] bg-stone-100 text-stone-700">long-tail</span>
                      )}
                    </td>
                    <td className="text-right py-3 px-3 tabular-nums text-stone-600">
                      {kw.searchVolume != null ? kw.searchVolume.toLocaleString("nb-NO") : "–"}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-2 bg-stone-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${getDifficultyColor(kw.difficulty)}`}
                            style={{ width: `${Math.min(kw.difficulty ?? 0, 100)}%` }}
                          />
                        </div>
                        <span className="text-xs text-stone-500 tabular-nums">{kw.difficulty ?? "–"}</span>
                      </div>
                    </td>
                    <td className="text-center py-3 px-3">
                      <span className={`px-2 py-0.5 rounded-sm text-xs font-medium ${getRelevanceBg(kw.relevanceScore)}`}>
                        {kw.relevanceScore ?? "–"}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-stone-600">
                      {kw.searchIntent ? intentLabels[kw.searchIntent] || kw.searchIntent : "–"}
                    </td>
                    <td className="text-right py-3 px-3 tabular-nums text-stone-600">
                      {kw.estimatedTraffic != null ? kw.estimatedTraffic.toLocaleString("nb-NO") : "–"}
                    </td>
                    <td className="py-3 px-3 text-stone-600">{cat?.name || "–"}</td>
                    <td className="text-center py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-sm text-xs font-medium ${
                          kw.approved ? "bg-stone-100 text-stone-700" : "bg-stone-100 text-stone-600"
                        }`}
                        data-testid={`badge-status-${kw.id}`}
                      >
                        {kw.approved ? "Godkjent" : "Venter"}
                      </span>
                    </td>
                    <td className="text-right py-3 px-3">
                      <div className="flex items-center justify-end gap-1">
                        {!kw.approved && (
                          <button
                            onClick={() => approveMutation.mutate(kw.id)}
                            className="p-1.5 text-[#D4AF37] hover:bg-stone-50 rounded"
                            title="Godkjenn"
                            data-testid={`button-approve-${kw.id}`}
                          >
                            <Check size={15} />
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setEditingId(kw.id);
                            setEditKeyword(kw.keyword);
                          }}
                          className="p-1.5 text-stone-500 hover:bg-stone-100 rounded"
                          title={t("contentPlanTabKeywords:rediger")}
                          data-testid={`button-edit-${kw.id}`}
                        >
                          <Edit size={15} />
                        </button>
                        <button
                          onClick={() => {
                            if (confirm(t("contentPlanTabKeywords:sletteDetteSoekeordet"))) deleteMutation.mutate(kw.id);
                          }}
                          className="p-1.5 text-stone-500 hover:bg-stone-50 rounded"
                          title={t("contentPlanTabKeywords:slett")}
                          data-testid={`button-delete-${kw.id}`}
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
      )}
    </div>
  );
}
