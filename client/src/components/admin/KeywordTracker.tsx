import { useState, useRef, useEffect, Fragment } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Search, Plus, RefreshCw, TrendingUp, TrendingDown, Minus, X, ChevronDown, ChevronUp, ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/admin-utils";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";

import { useTranslation } from "react-i18next";
interface SerpItem {
  position: number;
  url: string;
  title: string | null;
  domain: string;
}

interface TrackedKeyword {
  id: string;
  keyword: string;
  country: string;
  source: string;
  articleId: string | null;
  articleTitle: string | null;
  isActive: boolean;
  position: number | null;
  previousPosition: number | null;
  clicks: number;
  impressions: number;
  ctr: number | null;
  lastCheckedAt: string | null;
  positionHistory: { date: string; position: number }[] | null;
  latestSerp: SerpItem[] | null;
  createdAt: string;
}

interface AutocompleteSuggestion {
  keyword: string;
  articleId: string;
  articleTitle: string;
}

const OWN_DOMAIN = "betakaroten.plus";

function getPositionColor(position: number | null): string {
  if (position === null) return "bg-stone-100 text-stone-500";
  if (position <= 10) return "bg-stone-100 text-stone-700";
  if (position <= 20) return "bg-stone-100 text-stone-600";
  if (position <= 50) return "bg-stone-100 text-stone-600";
  if (position <= 100) return "bg-stone-100 text-stone-600";
  return "bg-stone-100 text-stone-500";
}

function getPositionChange(current: number | null, previous: number | null): { icon: React.ReactNode; text: string; color: string } {
  if (current === null || previous === null) {
    return { icon: <Minus size={14} />, text: "—", color: "text-stone-400" };
  }
  const diff = previous - current;
  if (diff > 0) return { icon: <TrendingUp size={14} />, text: `+${diff}`, color: "text-[#D4AF37]" };
  if (diff < 0) return { icon: <TrendingDown size={14} />, text: `${diff}`, color: "text-stone-500" };
  return { icon: <Minus size={14} />, text: "0", color: "text-stone-400" };
}

function getSourceLabel(source: string): { label: string; fullLabel: string; className: string } {
  if (source === "gsc") return { label: "GSC", fullLabel: "Google Search Console", className: "bg-stone-50 text-stone-600" };
  if (source === "article") return { label: "Art.", fullLabel: "Artikkel", className: "bg-stone-50 text-stone-600" };
  if (source === "dataforseo") return { label: "DataForSEO", fullLabel: "DataForSEO", className: "bg-stone-50 text-stone-700" };
  return { label: "Manuell", fullLabel: "Manuell", className: "bg-stone-50 text-stone-600" };
}

function SparkLine({ data }: { data: { date: string; position: number }[] }) {
  if (!data || data.length < 2) return <span className="text-xs text-stone-400">—</span>;

  const maxPos = Math.max(...data.map(d => d.position), 100);
  const minPos = Math.min(...data.map(d => d.position), 1);
  const range = maxPos - minPos || 1;
  const w = 80;
  const h = 24;
  const points = data.map((d, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((maxPos - d.position) / range) * h;
    return `${x},${y}`;
  }).join(" ");

  const lastPos = data[data.length - 1].position;
  const firstPos = data[0].position;
  const color = lastPos <= firstPos ? "#22c55e" : "#ef4444";

  return (
    <svg width={w} height={h} className="inline-block">
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" />
    </svg>
  );
}

function PositionHistoryChart({ data }: { data: { date: string; position: number }[] }) {
  if (!data || data.length === 0) {
    return <div className="flex items-center justify-center h-32 text-stone-400 text-sm">Ingen historikkdata</div>;
  }

  const sorted = [...data].sort((a, b) => a.date.localeCompare(b.date));
  const maxPos = Math.max(...sorted.map(d => d.position)) + 5;
  const minPos = Math.max(1, Math.min(...sorted.map(d => d.position)) - 5);

  return (
    <ResponsiveContainer width="100%" height={160}>
      <LineChart data={sorted} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#f0ece8" />
        <XAxis
          dataKey="date"
          tick={{ fontSize: 10, fill: "#78716c" }}
          tickFormatter={(v) => v.slice(5)}
        />
        <YAxis
          reversed
          domain={[minPos, maxPos]}
          tick={{ fontSize: 10, fill: "#78716c" }}
          width={28}
          tickFormatter={(v) => `#${v}`}
        />
        <Tooltip
          formatter={(value: number) => [`#${value}`, "Posisjon"]}
          labelFormatter={(label) => `Dato: ${label}`}
          contentStyle={{ fontSize: 11, border: "1px solid #e7e5e4", borderRadius: 0 }}
        />
        <Line
          type="monotone"
          dataKey="position"
          stroke="#292524"
          strokeWidth={2}
          dot={{ r: 3, fill: "#292524" }}
          activeDot={{ r: 4 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

function SerpList({ items, keyword }: { items: SerpItem[]; keyword: string }) {
  if (!items || items.length === 0) {
    return <div className="text-sm text-stone-400 py-4 text-center">{t("keywordTracker:ingenSerpDataTilgjengeligFor")}</div>;
  }

  return (
    <div className="max-h-64 overflow-y-auto border border-stone-100">
      {items.map((item) => {
        const isOwn = item.domain === OWN_DOMAIN || item.domain.endsWith(`.${OWN_DOMAIN}`);
        return (
          <div
            key={item.position}
            className={`flex items-start gap-2.5 px-3 py-2 border-b border-stone-100 last:border-0 ${isOwn ? "bg-stone-50" : "hover:bg-stone-50"}`}
            data-testid={`serp-item-${item.position}`}
          >
            <span className={`flex-shrink-0 w-7 text-right text-xs font-mono font-medium mt-0.5 ${isOwn ? "text-stone-700" : "text-stone-400"}`}>
              #{item.position}
            </span>
            <div className="flex-1 min-w-0">
              {item.title && (
                <p className={`text-xs font-medium truncate ${isOwn ? "text-stone-800" : "text-stone-700"}`}>
                  {item.title}
                  {isOwn && <span className="ml-1.5 text-[#D4AF37] text-[10px] font-semibold uppercase tracking-wide">Din side</span>}
                </p>
              )}
              <p className={`text-[10px] truncate ${isOwn ? "text-[#D4AF37]" : "text-stone-400"}`}>
                {item.domain}
              </p>
            </div>
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-shrink-0 text-stone-300 hover:text-stone-600 mt-0.5"
              data-testid={`serp-link-${item.position}`}
            >
              <ExternalLink size={11} />
            </a>
          </div>
        );
      })}
    </div>
  );
}

function KeywordAutocomplete({
  value,
  onChange,
  onSelect,
  suggestions,
}: {
  value: string;
  onChange: (val: string) => void;
  onSelect: (keyword: string, articleId?: string) => void;
  suggestions: AutocompleteSuggestion[];
}) {
  const [showDropdown, setShowDropdown] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filtered = value.length >= 2
    ? suggestions.filter(s => s.keyword.includes(value.toLowerCase())).slice(0, 8)
    : [];

  return (
    <div className="relative" ref={wrapperRef}>
      <Input
        value={value}
        onChange={e => { onChange(e.target.value); setShowDropdown(true); }}
        onFocus={() => setShowDropdown(true)}
        onKeyDown={e => {
          if (e.key === "Enter" && value.trim()) {
            onSelect(value.trim());
            setShowDropdown(false);
          }
        }}
        placeholder={t("keywordTracker:leggTilSoekeord")}
        className="h-8 text-sm w-56"
        data-testid="input-add-keyword"
      />
      {showDropdown && filtered.length > 0 && (
        <div className="absolute z-50 top-full left-0 w-72 mt-1 border border-stone-200 bg-white max-h-48 overflow-y-auto" data-testid="keyword-autocomplete-dropdown">
          {filtered.map((s, i) => (
            <button
              key={`${s.keyword}-${s.articleId}-${i}`}
              onClick={() => { onSelect(s.keyword, s.articleId); setShowDropdown(false); onChange(""); }}
              className="w-full text-left px-2.5 py-1.5 text-sm hover:bg-stone-50 border-b border-stone-50 last:border-0"
              data-testid={`autocomplete-option-${i}`}
            >
              <span className="font-medium text-stone-800">{s.keyword}</span>
              <span className="text-xs text-stone-400 ml-1.5 truncate">— {s.articleTitle}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function KeywordTracker() {
  const queryClient = useQueryClient();
  const [newKeyword, setNewKeyword] = useState("");
  const [searchFilter, setSearchFilter] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: keywords = [], isLoading, isError, error } = useQuery<TrackedKeyword[]>({
    queryKey: ["tracked-keywords"],
    queryFn: () => apiRequest<TrackedKeyword[]>("/api/admin/keywords/tracked"),
    staleTime: 60_000,
  });

  const { data: autocompleteSuggestions = [] } = useQuery<AutocompleteSuggestion[]>({
    queryKey: ["keyword-autocomplete"],
    queryFn: () => apiRequest<AutocompleteSuggestion[]>("/api/admin/keywords/autocomplete"),
    staleTime: 5 * 60_000,
  });

  const addMutation = useMutation({
    mutationFn: (params: { keyword: string; articleId?: string }) => apiRequest("/api/admin/keywords/tracked", {
      method: "POST",
      body: JSON.stringify(params),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tracked-keywords"] });
      setNewKeyword("");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/admin/keywords/tracked/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tracked-keywords"] }),
  });

  const syncMutation = useMutation({
    mutationFn: () => apiRequest<{ collected: number; updated: number; errors: string[] }>("/api/admin/keywords/sync", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tracked-keywords"] }),
  });

  const handleAddKeyword = (keyword: string, articleId?: string) => {
    if (keyword.trim()) {
      addMutation.mutate({ keyword: keyword.trim(), articleId });
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedId(prev => prev === id ? null : id);
  };

  const filtered = keywords.filter(kw =>
    !searchFilter || kw.keyword.toLowerCase().includes(searchFilter.toLowerCase())
  );

  const top10 = keywords.filter(k => k.position !== null && k.position <= 10).length;
  const pos11to20 = keywords.filter(k => k.position !== null && k.position > 10 && k.position <= 20).length;
  const pos21to50 = keywords.filter(k => k.position !== null && k.position > 20 && k.position <= 50).length;
  const pos51plus = keywords.filter(k => k.position !== null && k.position > 50).length;
  const noData = keywords.filter(k => k.position === null).length;

  return (
    <div className="space-y-4" data-testid="panel-keyword-tracker">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-medium text-stone-900">{t("keywordTracker:soekeordssporing")}</h3>
          <p className="text-xs text-stone-500 mt-0.5">Sjekker topp 100 Google-resultater (NO) — DataForSEO / Google Search Console / AI-estimat</p>
        </div>
        <Button
          onClick={() => syncMutation.mutate()}
          disabled={syncMutation.isPending}
          className="bg-stone-900 text-white hover:bg-stone-800 text-sm px-3 py-1.5"
          data-testid="button-sync-keywords"
        >
          {syncMutation.isPending ? <RefreshCw size={14} className="animate-spin mr-1" /> : <RefreshCw size={14} className="mr-1" />}
          {t("keywordTracker:synkNaa")}
        </Button>
      </div>

      <div className="grid grid-cols-5 gap-px bg-stone-200 border border-stone-200">
        <div className="bg-white p-3 text-center">
          <div className="text-xl font-bold text-[#D4AF37]" data-testid="text-tracker-top10">{top10}</div>
          <div className="text-xs text-stone-500">Topp 10</div>
        </div>
        <div className="bg-white p-3 text-center">
          <div className="text-xl font-bold text-stone-500" data-testid="text-tracker-11-20">{pos11to20}</div>
          <div className="text-xs text-stone-500">11–20</div>
        </div>
        <div className="bg-white p-3 text-center">
          <div className="text-xl font-bold text-stone-500" data-testid="text-tracker-21-50">{pos21to50}</div>
          <div className="text-xs text-stone-500">21–50</div>
        </div>
        <div className="bg-white p-3 text-center">
          <div className="text-xl font-bold text-stone-500" data-testid="text-tracker-51-100">{pos51plus}</div>
          <div className="text-xs text-stone-500">51–100</div>
        </div>
        <div className="bg-white p-3 text-center">
          <div className="text-xl font-bold text-stone-400" data-testid="text-tracker-nodata">{noData}</div>
          <div className="text-xs text-stone-500">Ingen data</div>
        </div>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <Input
            value={searchFilter}
            onChange={e => setSearchFilter(e.target.value)}
            placeholder={t("keywordTracker:filtrerSoekeord")}
            className="pl-8 h-8 text-sm"
            data-testid="input-filter-keywords"
          />
        </div>
        <div className="flex gap-1">
          <KeywordAutocomplete
            value={newKeyword}
            onChange={setNewKeyword}
            onSelect={handleAddKeyword}
            suggestions={autocompleteSuggestions}
          />
          <Button
            onClick={() => handleAddKeyword(newKeyword)}
            disabled={!newKeyword.trim() || addMutation.isPending}
            className="h-8 px-2 bg-stone-900 text-white hover:bg-stone-800"
            data-testid="button-add-keyword"
          >
            <Plus size={14} />
          </Button>
        </div>
      </div>

      {syncMutation.isSuccess && syncMutation.data && (
        <div className="bg-stone-50 border border-stone-200 p-3 text-sm text-stone-800" data-testid="sync-result">
          {t("keywordTracker:synkFullfoert", { collected: syncMutation.data.collected, updated: syncMutation.data.updated })}
          {syncMutation.data.errors?.length > 0 && (
            <span className="text-stone-500 ml-2">({syncMutation.data.errors.length} feil)</span>
          )}
        </div>
      )}

      {addMutation.isError && (
        <div className="bg-stone-50 border border-stone-200 p-3 text-sm text-stone-600">
          {(addMutation.error as Error)?.message || t("keywordTracker:kunneIkkeLeggeTilSoekeord")}
        </div>
      )}

      <div className="border border-stone-200 bg-white overflow-hidden">
        {isError ? (
          <div className="p-8 text-center text-stone-400">
            <p className="font-medium">{t("keywordTracker:kunneIkkeHenteSoekeord")}</p>
            <p className="text-xs mt-1">{(error as Error)?.message || "Ukjent feil"}</p>
          </div>
        ) : isLoading ? (
          <div className="p-8 text-center text-stone-400">{t("keywordTracker:lasterSoekeord")}</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-stone-400">
            <Search size={24} className="mx-auto mb-2 text-stone-300" />
            <p>{t("keywordTracker:ingenSporedeSoekeordEnnaa")}</p>
            <p className="text-xs mt-1">{t("keywordTracker:leggTilManueltEllerTrykk")}</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50">
                <th className="text-left p-2.5 font-medium text-stone-600 w-6"></th>
                <th className="text-left p-2.5 font-medium text-stone-600">{t("keywordTracker:soekeord")}</th>
                <th className="text-left p-2.5 font-medium text-stone-600 w-32">Artikkel</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-16">Pos.</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-16">Endring</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-16">Klikk</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-20">Visninger</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-16">CTR</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-20">Trend</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-14">Kilde</th>
                <th className="w-8"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(kw => {
                const change = getPositionChange(kw.position, kw.previousPosition);
                const isExpanded = expandedId === kw.id;
                const sourceBadge = getSourceLabel(kw.source);
                const history = (kw.positionHistory || []) as { date: string; position: number }[];
                const serp = (kw.latestSerp || []) as SerpItem[];

                return (
                  <Fragment key={kw.id}>
                    <tr
                      className={`border-b border-stone-100 cursor-pointer hover:bg-stone-50 ${isExpanded ? "bg-stone-50" : ""}`}
                      onClick={() => toggleExpand(kw.id)}
                      data-testid={`row-tracked-${kw.id}`}
                    >
                      <td className="p-2.5 text-center text-stone-400">
                        {isExpanded
                          ? <ChevronUp size={14} />
                          : <ChevronDown size={14} />
                        }
                      </td>
                      <td className="p-2.5 font-medium text-stone-900">{kw.keyword}</td>
                      <td className="p-2.5">
                        {kw.articleTitle ? (
                          <span className="text-xs text-stone-500 truncate block max-w-[120px]" title={kw.articleTitle} data-testid={`text-article-${kw.id}`}>
                            {kw.articleTitle}
                          </span>
                        ) : (
                          <span className="text-xs text-stone-300">—</span>
                        )}
                      </td>
                      <td className="p-2.5 text-center">
                        <span className={`inline-block px-1.5 py-0.5 text-xs font-medium ${getPositionColor(kw.position)}`} data-testid={`text-pos-${kw.id}`}>
                          {kw.position !== null ? `#${kw.position}` : "—"}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${change.color}`}>
                          {change.icon} {change.text}
                        </span>
                      </td>
                      <td className="p-2.5 text-center text-xs text-stone-600">{kw.clicks || 0}</td>
                      <td className="p-2.5 text-center text-xs text-stone-600">{kw.impressions?.toLocaleString("nb-NO") || 0}</td>
                      <td className="p-2.5 text-center text-xs text-stone-600">{kw.ctr !== null ? `${kw.ctr}%` : "—"}</td>
                      <td className="p-2.5 text-center">
                        <SparkLine data={history} />
                      </td>
                      <td className="p-2.5 text-center">
                        <span className={`text-xs px-1.5 py-0.5 ${sourceBadge.className}`} data-testid={`badge-source-${kw.id}`}>
                          {sourceBadge.label}
                        </span>
                      </td>
                      <td className="p-2.5">
                        <button
                          onClick={e => { e.stopPropagation(); deleteMutation.mutate(kw.id); }}
                          className="text-stone-300 hover:text-stone-500 transition-colors"
                          data-testid={`button-delete-${kw.id}`}
                        >
                          <X size={14} />
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="border-b border-stone-200 bg-stone-50">
                        <td colSpan={11} className="px-4 pb-4 pt-2">
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <div className="flex items-center justify-between mb-2">
                                <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wide">Posisjonshistorikk</h4>
                                <span className="text-[10px] text-stone-400">
                                  {history.length} datapunkt{history.length !== 1 ? "er" : ""}
                                </span>
                              </div>
                              <PositionHistoryChart data={history} />
                              <div className="mt-2 flex items-center gap-3 text-[10px] text-stone-500">
                                <span className={`px-1.5 py-0.5 ${sourceBadge.className}`}>
                                  Kilde: {sourceBadge.fullLabel}
                                </span>
                                <span>Sjekker topp 100 Google-resultater (NO)</span>
                              </div>
                            </div>
                            <div>
                              <div className="flex items-center justify-between mb-2">
                                <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wide">{t("keywordTracker:sERPOversiktSisteSjekk")}</h4>
                                <span className="text-[10px] text-stone-400">
                                  {serp.length > 0 ? `${serp.length} resultater` : "Ingen data"}
                                </span>
                              </div>
                              <SerpList items={serp} keyword={kw.keyword} />
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
