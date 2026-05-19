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

interface SerpFeatures {
  peopleAlsoAsk?: { question: string; answer?: string | null }[] | null;
  featuredSnippet?: { url?: string | null; title?: string | null; snippet?: string | null; domain?: string | null } | null;
  relatedSearches?: string[] | null;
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
  serpSnapshot?: (SerpFeatures & { items?: SerpItem[] }) | SerpItem[] | null;
  createdAt: string;
}

const ALERT_THRESHOLD = 3;
// Task #2198 — Brukes kun som siste fallback hvis både admin-override
// og analytics-svaret er utilgjengelig. Reelle tall hentes via
// `/api/admin/keywords/revenue-baseline`.
const FALLBACK_CONVERSION_RATE = 0.025;
const FALLBACK_AOV_NOK = 690;
const POSITION_CTR_CURVE: Record<number, number> = {
  1: 0.316, 2: 0.158, 3: 0.096, 4: 0.072, 5: 0.054,
  6: 0.043, 7: 0.034, 8: 0.029, 9: 0.025, 10: 0.022,
};

function ctrForPosition(position: number | null): number {
  if (position === null || position === undefined) return 0;
  if (position <= 10) return POSITION_CTR_CURVE[position] ?? 0.022;
  if (position <= 20) return 0.012;
  if (position <= 50) return 0.005;
  return 0.001;
}

interface RevenueBaseline {
  conversionRate: number;
  aovNok: number;
  windowDays: number;
  conversionSource: "override" | "analytics" | "fallback";
  aovSource: "override" | "analytics" | "fallback";
  analytics: {
    conversionRate: number | null;
    aovNok: number | null;
    sessions: number | null;
    completedOrders: number | null;
    ga4Connected: boolean;
    awaitingFirstSync: boolean;
  };
  override: { conversionRate?: number | null; aovNok?: number | null; updatedAt?: string; updatedBy?: string } | null;
  fallback: { conversionRate: number; aovNok: number };
}

function estimatedMonthlyRevenue(kw: TrackedKeyword, baseline: { conversionRate: number; aovNok: number }): number {
  const impressions = kw.impressions ?? 0;
  if (impressions <= 0 && (kw.clicks ?? 0) <= 0) return 0;
  const expectedClicks = (kw.clicks ?? 0) > 0
    ? (kw.clicks as number)
    : Math.round(impressions * ctrForPosition(kw.position));
  return Math.round(expectedClicks * baseline.conversionRate * baseline.aovNok);
}

function describeBaselineSource(src: "override" | "analytics" | "fallback"): string {
  if (src === "override") return "overstyrt";
  if (src === "analytics") return "siste 90 dg";
  return "fallback";
}

function extractSerpFeatures(snapshot: TrackedKeyword["serpSnapshot"]): SerpFeatures {
  if (!snapshot || Array.isArray(snapshot)) return {};
  const s = snapshot as SerpFeatures;
  return {
    peopleAlsoAsk: Array.isArray(s.peopleAlsoAsk) ? s.peopleAlsoAsk : null,
    featuredSnippet: s.featuredSnippet ?? null,
    relatedSearches: Array.isArray(s.relatedSearches) ? s.relatedSearches : null,
  };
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
    return <div className="text-sm text-stone-400 py-4 text-center">{"Ingen SERP-data tilgjengelig for dette søkeordet ennå."}</div>;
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
        placeholder={"Legg til søkeord..."}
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
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [newKeyword, setNewKeyword] = useState("");
  const [searchFilter, setSearchFilter] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showBaselineEditor, setShowBaselineEditor] = useState(false);
  const [overrideConvInput, setOverrideConvInput] = useState("");
  const [overrideAovInput, setOverrideAovInput] = useState("");

  const { data: keywords = [], isLoading, isError, error } = useQuery<TrackedKeyword[]>({
    queryKey: ["tracked-keywords"],
    queryFn: () => apiRequest<TrackedKeyword[]>("/api/admin/keywords/tracked"),
    staleTime: 60_000,
  });

  // Task #2198 — Reell baseline (siste 90 dg) + evt. admin-override.
  const { data: baselineData } = useQuery<RevenueBaseline>({
    queryKey: ["keyword-revenue-baseline"],
    queryFn: () => apiRequest<RevenueBaseline>("/api/admin/keywords/revenue-baseline"),
    staleTime: 5 * 60_000,
  });
  const baseline: RevenueBaseline = baselineData ?? {
    conversionRate: FALLBACK_CONVERSION_RATE,
    aovNok: FALLBACK_AOV_NOK,
    windowDays: 90,
    conversionSource: "fallback",
    aovSource: "fallback",
    analytics: { conversionRate: null, aovNok: null, sessions: null, completedOrders: null, ga4Connected: false, awaitingFirstSync: false },
    override: null,
    fallback: { conversionRate: FALLBACK_CONVERSION_RATE, aovNok: FALLBACK_AOV_NOK },
  };

  const saveBaselineOverride = useMutation({
    mutationFn: (payload: { conversionRate: number | null; aovNok: number | null }) =>
      apiRequest("/api/admin/keywords/revenue-baseline", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keyword-revenue-baseline"] });
      setShowBaselineEditor(false);
      setOverrideConvInput("");
      setOverrideAovInput("");
    },
  });

  const handleSaveOverride = () => {
    const convPct = overrideConvInput.trim();
    const aovStr = overrideAovInput.trim();
    const conversionRate = convPct === "" ? null : Math.max(0, Math.min(1, Number(convPct.replace(",", ".")) / 100));
    const aovNok = aovStr === "" ? null : Math.max(0, Math.round(Number(aovStr.replace(",", "."))));
    if ((convPct !== "" && !Number.isFinite(conversionRate!)) || (aovStr !== "" && !Number.isFinite(aovNok!))) {
      return;
    }
    saveBaselineOverride.mutate({ conversionRate, aovNok });
  };

  const handleClearOverride = () => {
    saveBaselineOverride.mutate({ conversionRate: null, aovNok: null });
  };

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
          <h3 className="font-medium text-stone-900">{"Søkeordssporing"}</h3>
          <p className="text-xs text-stone-500 mt-0.5">Sjekker topp 100 Google-resultater (NO) — DataForSEO / Google Search Console / AI-estimat</p>
        </div>
        <Button
          onClick={() => syncMutation.mutate()}
          disabled={syncMutation.isPending}
          className="bg-stone-900 text-white hover:bg-stone-800 text-sm px-3 py-1.5"
          data-testid="button-sync-keywords"
        >
          {syncMutation.isPending ? <RefreshCw size={14} className="animate-spin mr-1" /> : <RefreshCw size={14} className="mr-1" />}
          {"Synk nå"}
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
            placeholder={"Filtrer søkeord..."}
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
          {t("keywordTracker.synkFullfoert", { collected: syncMutation.data.collected, updated: syncMutation.data.updated })}
          {syncMutation.data.errors?.length > 0 && (
            <span className="text-stone-500 ml-2">({syncMutation.data.errors.length} feil)</span>
          )}
        </div>
      )}

      {addMutation.isError && (
        <div className="bg-stone-50 border border-stone-200 p-3 text-sm text-stone-600">
          {(addMutation.error as Error)?.message || "Kunne ikke legge til søkeord"}
        </div>
      )}

      <div className="bg-stone-50 border border-stone-200 p-3 text-xs text-stone-600 flex items-start gap-3" data-testid="banner-revenue-baseline">
        <div className="flex-1">
          <div className="font-medium text-stone-800">
            Inntekts-baseline ({baseline.windowDays} dg):{" "}
            <span data-testid="text-baseline-conversion">{(baseline.conversionRate * 100).toFixed(2)} %</span>{" "}
            konvertering × <span data-testid="text-baseline-aov">{baseline.aovNok.toLocaleString("nb-NO")} kr</span> snittordre
          </div>
          <div className="mt-0.5 text-stone-500">
            Konvertering: {describeBaselineSource(baseline.conversionSource)}
            {baseline.conversionSource === "analytics" && baseline.analytics.sessions !== null
              ? ` (${baseline.analytics.sessions.toLocaleString("nb-NO")} økter)`
              : ""}
            {" · "}
            AOV: {describeBaselineSource(baseline.aovSource)}
            {baseline.aovSource === "analytics" && baseline.analytics.completedOrders !== null
              ? ` (${baseline.analytics.completedOrders.toLocaleString("nb-NO")} fullførte ordrer)`
              : ""}
            {baseline.override && (baseline.override.conversionRate != null || baseline.override.aovNok != null) && baseline.override.updatedBy
              ? ` · Overstyrt av ${baseline.override.updatedBy}`
              : ""}
          </div>
        </div>
        <button
          onClick={() => {
            setShowBaselineEditor(prev => !prev);
            setOverrideConvInput(baseline.override?.conversionRate != null ? (baseline.override.conversionRate * 100).toString() : "");
            setOverrideAovInput(baseline.override?.aovNok != null ? String(baseline.override.aovNok) : "");
          }}
          className="text-stone-700 hover:text-stone-900 underline text-xs"
          data-testid="button-toggle-baseline-editor"
        >
          {showBaselineEditor ? "Lukk" : "Overstyr"}
        </button>
      </div>

      {showBaselineEditor && (
        <div className="border border-stone-200 bg-white p-3 text-xs text-stone-700" data-testid="panel-baseline-editor">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[10px] text-stone-500 mb-1" htmlFor="input-override-conv">Konvertering (%)</label>
              <Input
                id="input-override-conv"
                value={overrideConvInput}
                onChange={e => setOverrideConvInput(e.target.value)}
                placeholder={`f.eks. ${(baseline.conversionRate * 100).toFixed(2)}`}
                className="h-8 w-32 text-sm"
                data-testid="input-override-conversion"
              />
            </div>
            <div>
              <label className="block text-[10px] text-stone-500 mb-1" htmlFor="input-override-aov">AOV (kr)</label>
              <Input
                id="input-override-aov"
                value={overrideAovInput}
                onChange={e => setOverrideAovInput(e.target.value)}
                placeholder={`f.eks. ${baseline.aovNok}`}
                className="h-8 w-32 text-sm"
                data-testid="input-override-aov"
              />
            </div>
            <Button
              onClick={handleSaveOverride}
              disabled={saveBaselineOverride.isPending || (overrideConvInput.trim() === "" && overrideAovInput.trim() === "")}
              className="h-8 px-3 bg-stone-900 text-white hover:bg-stone-800 text-xs"
              data-testid="button-save-baseline-override"
            >
              {saveBaselineOverride.isPending ? "Lagrer…" : "Lagre"}
            </Button>
            {baseline.override && (baseline.override.conversionRate != null || baseline.override.aovNok != null) && (
              <Button
                onClick={handleClearOverride}
                disabled={saveBaselineOverride.isPending}
                className="h-8 px-3 bg-white border border-stone-300 text-stone-700 hover:bg-stone-50 text-xs"
                data-testid="button-clear-baseline-override"
              >
                Fjern overstyring
              </Button>
            )}
            <span className="text-[10px] text-stone-400">
              Tom = bruk reelle tall fra siste {baseline.windowDays} dager.
            </span>
          </div>
        </div>
      )}

      <div className="border border-stone-200 bg-white overflow-hidden">
        {isError ? (
          <div className="p-8 text-center text-stone-400">
            <p className="font-medium">{"Kunne ikke hente søkeord"}</p>
            <p className="text-xs mt-1">{(error as Error)?.message || "Ukjent feil"}</p>
          </div>
        ) : isLoading ? (
          <div className="p-8 text-center text-stone-400">{"Laster søkeord..."}</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-stone-400">
            <Search size={24} className="mx-auto mb-2 text-stone-300" />
            <p>{"Ingen sporede søkeord ennå."}</p>
            <p className="text-xs mt-1">{"Legg til manuelt eller trykk «Synk nå» for å hente fra artikler og GSC."}</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50">
                <th className="text-left p-2.5 font-medium text-stone-600 w-6"></th>
                <th className="text-left p-2.5 font-medium text-stone-600">{"Søkeord"}</th>
                <th className="text-left p-2.5 font-medium text-stone-600 w-32">Artikkel</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-16">Pos.</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-16">Endring</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-16">Klikk</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-20">Visninger</th>
                <th className="text-center p-2.5 font-medium text-stone-600 w-16">CTR</th>
                <th className="text-right p-2.5 font-medium text-stone-600 w-24" title={`Estimert månedlig inntekt (konv. ${(baseline.conversionRate*100).toFixed(2)} % [${describeBaselineSource(baseline.conversionSource)}] × ${baseline.aovNok.toLocaleString("nb-NO")} kr [${describeBaselineSource(baseline.aovSource)}])`}>Inntekt/mnd</th>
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
                const features = extractSerpFeatures(kw.serpSnapshot);
                const delta = (kw.position !== null && kw.previousPosition !== null) ? (kw.previousPosition as number) - (kw.position as number) : null;
                const isAlert = delta !== null && Math.abs(delta) >= ALERT_THRESHOLD;
                const revenue = estimatedMonthlyRevenue(kw, baseline);

                return (
                  <Fragment key={kw.id}>
                    <tr
                      className={`border-b border-stone-100 cursor-pointer hover:bg-stone-50 ${isExpanded ? "bg-stone-50" : ""} ${isAlert && !isExpanded ? "bg-amber-50/60" : ""}`}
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
                        <span
                          className={`inline-flex items-center gap-0.5 text-xs font-medium ${change.color} ${isAlert ? "px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded" : ""}`}
                          title={isAlert ? `Posisjons-varsel: bevegelse på ${Math.abs(delta!)} plasser` : undefined}
                          data-testid={`change-${kw.id}${isAlert ? "-alert" : ""}`}
                        >
                          {change.icon} {change.text}{isAlert && <span className="ml-0.5">⚑</span>}
                        </span>
                      </td>
                      <td className="p-2.5 text-center text-xs text-stone-600">{kw.clicks || 0}</td>
                      <td className="p-2.5 text-center text-xs text-stone-600">{kw.impressions?.toLocaleString("nb-NO") || 0}</td>
                      <td className="p-2.5 text-center text-xs text-stone-600">{kw.ctr !== null ? `${kw.ctr}%` : "—"}</td>
                      <td className="p-2.5 text-right text-xs tabular-nums text-stone-700" data-testid={`revenue-${kw.id}`}>
                        {revenue > 0 ? `${revenue.toLocaleString("nb-NO")} kr` : <span className="text-stone-300">—</span>}
                      </td>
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
                        <td colSpan={12} className="px-4 pb-4 pt-2">
                          {isAlert && (
                            <div className="mb-3 px-3 py-2 bg-amber-50 border border-amber-200 text-xs text-amber-800 rounded flex items-center gap-2" data-testid={`alert-banner-${kw.id}`}>
                              <span className="text-base">⚑</span>
                              <span>
                                <strong>Posisjons-varsel:</strong> Søkeordet har beveget seg <strong>{Math.abs(delta!)} plasser</strong> {delta! > 0 ? "oppover" : "nedover"} siden forrige sjekk (terskel ±{ALERT_THRESHOLD}).
                              </span>
                            </div>
                          )}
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
                                <span data-testid={`text-revenue-baseline-${kw.id}`}>
                                  Estimert inntekt: {revenue > 0 ? `${revenue.toLocaleString("nb-NO")} kr/mnd` : "—"}
                                  {" "}(konv. {(baseline.conversionRate*100).toFixed(2)} %
                                  <span className="text-stone-400"> [{describeBaselineSource(baseline.conversionSource)}]</span>
                                  {" "}× {baseline.aovNok.toLocaleString("nb-NO")} kr
                                  <span className="text-stone-400"> [{describeBaselineSource(baseline.aovSource)}]</span>)
                                </span>
                              </div>
                            </div>
                            <div>
                              <div className="flex items-center justify-between mb-2">
                                <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wide">{"SERP-oversikt (siste sjekk)"}</h4>
                                <span className="text-[10px] text-stone-400">
                                  {serp.length > 0 ? `${serp.length} resultater` : "Ingen data"}
                                </span>
                              </div>
                              <SerpList items={serp} keyword={kw.keyword} />
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-4 mt-4 pt-4 border-t border-stone-200">
                            <div data-testid={`serp-feature-paa-${kw.id}`}>
                              <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wide mb-2">Folk spør også (PAA)</h4>
                              {features.peopleAlsoAsk && features.peopleAlsoAsk.length > 0 ? (
                                <ul className="space-y-1.5 text-xs text-stone-700">
                                  {features.peopleAlsoAsk.slice(0, 5).map((p, i) => (
                                    <li key={i} className="px-2 py-1.5 bg-white border border-stone-100">
                                      <div className="font-medium">{p.question}</div>
                                      {p.answer && <div className="text-[10px] text-stone-500 mt-1 line-clamp-2">{p.answer}</div>}
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <div className="text-[11px] text-stone-400 italic">Ingen PAA-data registrert.</div>
                              )}
                            </div>

                            <div data-testid={`serp-feature-featured-${kw.id}`}>
                              <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wide mb-2">Fremhevet utdrag</h4>
                              {features.featuredSnippet ? (
                                <div className="px-2 py-2 bg-white border border-stone-100 text-xs">
                                  {features.featuredSnippet.title && (
                                    <div className="font-medium text-stone-800 truncate">{features.featuredSnippet.title}</div>
                                  )}
                                  {features.featuredSnippet.snippet && (
                                    <div className="text-[11px] text-stone-600 mt-1 line-clamp-3">{features.featuredSnippet.snippet}</div>
                                  )}
                                  {features.featuredSnippet.domain && (
                                    <div className="text-[10px] text-stone-400 mt-1">{features.featuredSnippet.domain}</div>
                                  )}
                                </div>
                              ) : (
                                <div className="text-[11px] text-stone-400 italic">Ingen featured snippet på SERP-en.</div>
                              )}
                            </div>

                            <div data-testid={`serp-feature-related-${kw.id}`}>
                              <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wide mb-2">Relaterte søk</h4>
                              {features.relatedSearches && features.relatedSearches.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {features.relatedSearches.slice(0, 10).map((q, i) => (
                                    <span key={i} className="text-[11px] px-2 py-0.5 bg-white border border-stone-200 text-stone-700 rounded">{q}</span>
                                  ))}
                                </div>
                              ) : (
                                <div className="text-[11px] text-stone-400 italic">Ingen relaterte søk registrert.</div>
                              )}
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
