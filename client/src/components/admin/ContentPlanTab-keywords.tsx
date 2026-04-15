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
} from "lucide-react";
import type { KeywordSuggestion, Category } from "./ContentPlanTab-types";
import { intentLabels, getDifficultyColor, getRelevanceBg } from "./ContentPlanTab-types";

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
      toast({ title: "Søkeord generert" });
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
      toast({ title: "Søkeord godkjent" });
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
      toast({ title: "Søkeord oppdatert" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/search-terms/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-search-terms"] });
      toast({ title: "Søkeord slettet" });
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

  return (
    <div className="bg-white border border-stone-200 p-6" data-testid="panel-keywords">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <h3 className="text-lg font-serif text-[#1C1C1C]">Søkeord</h3>
        <div className="relative">
          <button
            onClick={() => setShowGenerate(!showGenerate)}
            className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-none px-4 py-2 text-sm font-medium flex items-center gap-2"
            data-testid="button-generate-keywords"
          >
            <Sparkles size={16} />
            Generer nye søkeord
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
                  Avbryt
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
            placeholder="Søk i søkeord..."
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
        <div className="text-center py-12 text-stone-500">Laster søkeord...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12">
          <Search size={32} className="mx-auto text-stone-500 mb-3" />
          <p className="text-sm text-stone-500">Ingen søkeord funnet</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="table-keywords">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Søkeord</th>
                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Volum</th>
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Vanskelighet</th>
                <th className="text-center py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Relevans</th>
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Intensjon</th>
                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Trafikk</th>
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Kategori</th>
                <th className="text-center py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Handlinger</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((kw) => {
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
                          title="Rediger"
                          data-testid={`button-edit-${kw.id}`}
                        >
                          <Edit size={15} />
                        </button>
                        <button
                          onClick={() => {
                            if (confirm("Slette dette søkeordet?")) deleteMutation.mutate(kw.id);
                          }}
                          className="p-1.5 text-stone-500 hover:bg-stone-50 rounded"
                          title="Slett"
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
