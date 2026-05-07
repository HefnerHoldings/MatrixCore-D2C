import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2, XCircle, Clock, Eye, Filter, Zap, Target, FileText,
  Image, Video, Globe, ChevronDown, ChevronRight, Play, Settings,
  RefreshCw, BarChart3, Users, AlertTriangle,
} from "lucide-react";

import { useTranslation } from "react-i18next";
interface ReviewItem {
  id: string;
  runId: string;
  assetType: string;
  title: string;
  previewContent: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  landingPageHtml: string | null;
  qualityGateScore: number;
  qualityGatePassed: boolean;
  qualityGateFeedback: { strengths: string[]; weaknesses: string[]; suggestions: string[] } | null;
  targetingRecommendation: {
    targetSegment: string;
    demographicProfile: string;
    bestPlacement: string;
    expectedRoas: number;
    rationale: string;
  } | null;
  creativeDnaSnapshot: {
    hookCategory: string;
    tone: string;
    ctaType: string;
    funnelStage: string;
    platform: string;
  } | null;
  reviewStatus: string;
  reviewFeedback: string | null;
  reviewedAt: string | null;
  productSlug: string | null;
  createdAt: string;
}

interface AutopilotRun {
  id: string;
  status: string;
  triggeredBy: string;
  textsGenerated: number;
  imagesGenerated: number;
  videosGenerated: number;
  landingPagesGenerated: number;
  qualityGatePassRate: number | null;
  qualityGateAvgScore: number | null;
  approvedCount: number;
  rejectedCount: number;
  pendingCount: number;
  strategyBriefSummary: string | null;
  segmentInsights: Array<{ segment: string; count: number; recommendation: string }>;
  targetingSuggestions: Array<{ creative: string; targetSegment: string; rationale: string; expectedRoas: number }>;
  durationMs: number | null;
  startedAt: string;
  completedAt: string | null;
}

interface DashboardData {
  config: {
    enabled: boolean;
    scheduleDayOfWeek: number;
    scheduleHour: number;
    textsPerRun: number;
    imagesPerRun: number;
    videosPerRun: number;
    landingPagesPerRun: number;
    qualityGateThreshold: number;
    lastRunAt: string | null;
    nextRunAt: string | null;
  };
  lastRun: AutopilotRun | null;
  pendingReviewCount: number;
  totalRunsCount: number;
  recentRuns: AutopilotRun[];
}

const ASSET_TYPE_ICONS: Record<string, typeof FileText> = {
  text: FileText,
  image: Image,
  video: Video,
  landing_page: Globe,
};

const ASSET_TYPE_LABELS: Record<string, string> = {
  text: "Annonsetekst",
  image: "Bilde",
  video: "Video",
  landing_page: "Landingsside",
};

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-stone-100 text-stone-700",
  approved: "bg-stone-100 text-stone-800",
  rejected: "bg-stone-100 text-stone-700",
};

const DAY_NAMES = [t("autopilotReviewQueue:soendag"), "Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", t("autopilotReviewQueue:loerdag")];

export function AutopilotReviewQueue() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>("pending");
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [expandedItem, setExpandedItem] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [feedbackText, setFeedbackText] = useState("");

  const { data: dashboard, isLoading: dashLoading } = useQuery<DashboardData>({
    queryKey: ["/api/autopilot/dashboard"],
  });

  const { data: reviewItems = [], isLoading: itemsLoading } = useQuery<ReviewItem[]>({
    queryKey: ["/api/autopilot/review", statusFilter],
    queryFn: async () => {
      const res = await fetch(`/api/autopilot/review?status=${statusFilter}`);
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    },
  });

  const triggerMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/autopilot/trigger", { method: "POST" });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/autopilot/dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["/api/autopilot/review"] });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: async ({ id, reviewStatus, reviewFeedback }: { id: string; reviewStatus: string; reviewFeedback?: string }) => {
      const res = await fetch(`/api/autopilot/review/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewStatus, reviewFeedback }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/autopilot/review"] });
      queryClient.invalidateQueries({ queryKey: ["/api/autopilot/dashboard"] });
    },
  });

  const bulkMutation = useMutation({
    mutationFn: async ({ ids, reviewStatus }: { ids: string[]; reviewStatus: string }) => {
      const res = await fetch("/api/autopilot/review/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, reviewStatus }),
      });
      return res.json();
    },
    onSuccess: () => {
      setSelectedItems(new Set());
      queryClient.invalidateQueries({ queryKey: ["/api/autopilot/review"] });
      queryClient.invalidateQueries({ queryKey: ["/api/autopilot/dashboard"] });
    },
  });

  const configMutation = useMutation({
    mutationFn: async (config: Record<string, unknown>) => {
      const res = await fetch("/api/autopilot/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/autopilot/dashboard"] });
    },
  });

  const toggleSelect = (id: string) => {
    const next = new Set(selectedItems);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedItems(next);
  };

  const selectAll = () => {
    if (selectedItems.size === reviewItems.length) {
      setSelectedItems(new Set());
    } else {
      setSelectedItems(new Set(reviewItems.map(i => i.id)));
    }
  };

  if (dashLoading) {
    return <div className="p-8 text-center text-stone-500" data-testid="loading-autopilot">Laster autopilot...</div>;
  }

  const config = dashboard?.config;
  const lastRun = dashboard?.lastRun;

  return (
    <div className="space-y-6" data-testid="panel-autopilot-review">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-stone-800" data-testid="text-autopilot-title">{t("autopilotReviewQueue:autopilotReviewKoe")}</h2>
          <p className="text-stone-500 mt-1">{t("autopilotReviewQueue:gjennomgaaOgGodkjennAutopilotGenererte")}</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowConfig(!showConfig)}
            className="flex items-center gap-2 px-4 py-2 border border-stone-300 rounded-none text-sm hover:bg-stone-50"
            data-testid="button-toggle-config"
          >
            <Settings className="w-4 h-4" />
            {t("autopilotReviewQueue:innstillinger")}
          </button>
          <button
            onClick={() => triggerMutation.mutate()}
            disabled={triggerMutation.isPending}
            className="flex items-center gap-2 px-4 py-2 bg-stone-500 text-white rounded-none text-sm hover:bg-stone-600 disabled:opacity-50"
            data-testid="button-trigger-autopilot"
          >
            {triggerMutation.isPending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {triggerMutation.isPending ? t("autopilotReviewQueue:kjoerer") : t("autopilotReviewQueue:kjoerManuelt")}
          </button>
        </div>
      </div>

      {showConfig && config && (
        <div className="bg-white rounded-none border border-stone-200 p-6 space-y-4" data-testid="panel-autopilot-config">
          <h3 className="font-semibold text-stone-700">Autopilot-konfigurasjon</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="text-xs text-stone-500 block mb-1">Status</label>
              <button
                onClick={() => configMutation.mutate({ enabled: !config.enabled })}
                className={`px-3 py-1.5 rounded-sm text-sm font-medium ${config.enabled ? "bg-stone-100 text-stone-700" : "bg-stone-100 text-stone-500"}`}
                data-testid="button-toggle-enabled"
              >
                {config.enabled ? "Aktiv" : "Pauset"}
              </button>
            </div>
            <div>
              <label className="text-xs text-stone-500 block mb-1">Dag</label>
              <select
                value={config.scheduleDayOfWeek}
                onChange={(e) => configMutation.mutate({ scheduleDayOfWeek: parseInt(e.target.value) })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-none text-sm"
                data-testid="select-schedule-day"
              >
                {DAY_NAMES.map((name, i) => (
                  <option key={i} value={i}>{name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-stone-500 block mb-1">Klokkeslett</label>
              <select
                value={config.scheduleHour}
                onChange={(e) => configMutation.mutate({ scheduleHour: parseInt(e.target.value) })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-none text-sm"
                data-testid="select-schedule-hour"
              >
                {Array.from({ length: 24 }, (_, i) => (
                  <option key={i} value={i}>{String(i).padStart(2, "0")}:00</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-stone-500 block mb-1">Quality Gate terskel</label>
              <input
                type="number"
                value={config.qualityGateThreshold}
                onChange={(e) => configMutation.mutate({ qualityGateThreshold: parseInt(e.target.value) || 60 })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-none text-sm"
                min={0}
                max={100}
                data-testid="input-quality-threshold"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="text-xs text-stone-500 block mb-1">{t("autopilotReviewQueue:teksterPerKjoering")}</label>
              <input
                type="number"
                value={config.textsPerRun}
                onChange={(e) => configMutation.mutate({ textsPerRun: parseInt(e.target.value) || 5 })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-none text-sm"
                min={1}
                max={20}
                data-testid="input-texts-per-run"
              />
            </div>
            <div>
              <label className="text-xs text-stone-500 block mb-1">{t("autopilotReviewQueue:bilderPerKjoering")}</label>
              <input
                type="number"
                value={config.imagesPerRun}
                onChange={(e) => configMutation.mutate({ imagesPerRun: parseInt(e.target.value) || 3 })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-none text-sm"
                min={0}
                max={20}
                data-testid="input-images-per-run"
              />
            </div>
            <div>
              <label className="text-xs text-stone-500 block mb-1">{t("autopilotReviewQueue:videoerPerKjoering")}</label>
              <input
                type="number"
                value={config.videosPerRun}
                onChange={(e) => configMutation.mutate({ videosPerRun: parseInt(e.target.value) || 1 })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-none text-sm"
                min={0}
                max={10}
                data-testid="input-videos-per-run"
              />
            </div>
            <div>
              <label className="text-xs text-stone-500 block mb-1">{t("autopilotReviewQueue:landingssiderPerKjoering")}</label>
              <input
                type="number"
                value={config.landingPagesPerRun}
                onChange={(e) => configMutation.mutate({ landingPagesPerRun: parseInt(e.target.value) || 1 })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-none text-sm"
                min={0}
                max={5}
                data-testid="input-lp-per-run"
              />
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-none border border-stone-200 p-4" data-testid="card-autopilot-status">
          <div className="flex items-center gap-2 mb-2">
            <Zap className="w-5 h-5 text-stone-400" />
            <span className="text-sm font-medium text-stone-600">Status</span>
          </div>
          <div className={`text-lg font-bold ${config?.enabled ? "text-[#D4AF37]" : "text-stone-400"}`}>
            {config?.enabled ? "Aktiv" : "Pauset"}
          </div>
          <div className="text-xs text-stone-400 mt-1">
            {config?.nextRunAt ? `Neste: ${new Date(config.nextRunAt).toLocaleDateString("nb-NO", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "Ikke planlagt"}
          </div>
        </div>

        <div className="bg-white rounded-none border border-stone-200 p-4" data-testid="card-pending-count">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="w-5 h-5 text-stone-400" />
            <span className="text-sm font-medium text-stone-600">{t("autopilotReviewQueue:venterPaaReview")}</span>
          </div>
          <div className="text-2xl font-bold text-stone-500">{dashboard?.pendingReviewCount || 0}</div>
          <div className="text-xs text-stone-400 mt-1">{t("autopilotReviewQueue:assetsIKoe")}</div>
        </div>

        <div className="bg-white rounded-none border border-stone-200 p-4" data-testid="card-last-run">
          <div className="flex items-center gap-2 mb-2">
            <BarChart3 className="w-5 h-5 text-stone-500" />
            <span className="text-sm font-medium text-stone-600">{t("autopilotReviewQueue:sisteKjoering")}</span>
          </div>
          {lastRun ? (
            <>
              <div className="text-lg font-bold text-stone-700">
                {lastRun.qualityGatePassRate != null ? `${lastRun.qualityGatePassRate}%` : "—"} pass
              </div>
              <div className="text-xs text-stone-400 mt-1">
                {new Date(lastRun.startedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
              </div>
            </>
          ) : (
            <div className="text-sm text-stone-400">{t("autopilotReviewQueue:ingenKjoeringEnnaa")}</div>
          )}
        </div>

        <div className="bg-white rounded-none border border-stone-200 p-4" data-testid="card-total-runs">
          <div className="flex items-center gap-2 mb-2">
            <RefreshCw className="w-5 h-5 text-stone-500" />
            <span className="text-sm font-medium text-stone-600">{t("autopilotReviewQueue:totaltKjoeringer")}</span>
          </div>
          <div className="text-2xl font-bold text-stone-700">{dashboard?.totalRunsCount || 0}</div>
          <div className="text-xs text-stone-400 mt-1">{t("autopilotReviewQueue:produksjonskjoeringer")}</div>
        </div>
      </div>

      {lastRun && lastRun.segmentInsights && (lastRun.segmentInsights as any[]).length > 0 && (
        <div className="bg-white rounded-none border border-stone-200 p-5" data-testid="panel-segment-insights">
          <h3 className="font-semibold text-stone-700 mb-3 flex items-center gap-2">
            <Users className="w-4 h-4" />
            {t("autopilotReviewQueue:segmentInnsiktFraSisteKjoering")}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(lastRun.segmentInsights as any[]).slice(0, 6).map((ins: any, i: number) => (
              <div key={i} className="p-3 bg-stone-50 rounded-none border border-stone-100">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-medium text-stone-700">{ins.segment}</span>
                  <span className="text-xs bg-stone-200 px-2 py-0.5 rounded-sm">{ins.count} kunder</span>
                </div>
                <p className="text-xs text-stone-500">{ins.recommendation}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-none border border-stone-200">
        <div className="p-4 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h3 className="font-semibold text-stone-700">{t("autopilotReviewQueue:reviewKoe")}</h3>
            <div className="flex items-center gap-1 bg-stone-100 rounded-none p-0.5">
              {["pending", "approved", "rejected"].map((s) => (
                <button
                  key={s}
                  onClick={() => { setStatusFilter(s); setSelectedItems(new Set()); }}
                  className={`px-3 py-1 rounded-sm text-xs font-medium transition ${statusFilter === s ? "bg-white text-stone-700" : "text-stone-500 hover:text-stone-700"}`}
                  data-testid={`button-filter-${s}`}
                >
                  {s === "pending" ? "Ventende" : s === "approved" ? "Godkjent" : "Avvist"}
                </button>
              ))}
            </div>
          </div>

          {selectedItems.size > 0 && statusFilter === "pending" && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-stone-500">{selectedItems.size} valgt</span>
              <button
                onClick={() => bulkMutation.mutate({ ids: [...selectedItems], reviewStatus: "approved" })}
                className="flex items-center gap-1 px-3 py-1.5 bg-[#C4A030] text-white rounded-none text-xs hover:bg-stone-700"
                data-testid="button-bulk-approve"
              >
                <CheckCircle2 className="w-3 h-3" />
                Godkjenn alle
              </button>
              <button
                onClick={() => bulkMutation.mutate({ ids: [...selectedItems], reviewStatus: "rejected" })}
                className="flex items-center gap-1 px-3 py-1.5 bg-stone-600 text-white rounded-none text-xs hover:bg-stone-600"
                data-testid="button-bulk-reject"
              >
                <XCircle className="w-3 h-3" />
                Avvis alle
              </button>
            </div>
          )}
        </div>

        {itemsLoading ? (
          <div className="p-8 text-center text-stone-400">Laster...</div>
        ) : reviewItems.length === 0 ? (
          <div className="p-12 text-center" data-testid="empty-review-queue">
            <Zap className="w-10 h-10 text-stone-300 mx-auto mb-3" />
            <p className="text-stone-500">Ingen {statusFilter === "pending" ? "ventende" : statusFilter === "approved" ? "godkjente" : "avviste"} assets</p>
            <p className="text-xs text-stone-400 mt-1">{t("autopilotReviewQueue:kjoerAutopilotForAaGenerere")}</p>
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {statusFilter === "pending" && (
              <div className="px-4 py-2 bg-stone-50 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={selectedItems.size === reviewItems.length && reviewItems.length > 0}
                  onChange={selectAll}
                  className="rounded border-stone-300"
                  data-testid="checkbox-select-all"
                />
                <span className="text-xs text-stone-500">{t("autopilotReviewQueue:velgAlle")}</span>
              </div>
            )}
            {reviewItems.map((item) => {
              const AssetIcon = ASSET_TYPE_ICONS[item.assetType] || FileText;
              const isExpanded = expandedItem === item.id;

              return (
                <div key={item.id} className="hover:bg-stone-50 transition">
                  <div className="px-4 py-3 flex items-center gap-3">
                    {statusFilter === "pending" && (
                      <input
                        type="checkbox"
                        checked={selectedItems.has(item.id)}
                        onChange={() => toggleSelect(item.id)}
                        className="rounded border-stone-300"
                        data-testid={`checkbox-item-${item.id}`}
                      />
                    )}

                    <div className="w-8 h-8 rounded-none bg-stone-100 flex items-center justify-center flex-shrink-0">
                      <AssetIcon className="w-4 h-4 text-stone-500" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm text-stone-700 truncate" data-testid={`text-item-title-${item.id}`}>
                          {item.title}
                        </span>
                        <span className="text-xs bg-stone-100 text-stone-500 px-2 py-0.5 rounded-sm">
                          {ASSET_TYPE_LABELS[item.assetType] || item.assetType}
                        </span>
                      </div>
                      {item.creativeDnaSnapshot && (
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-xs text-stone-400">{item.creativeDnaSnapshot.hookCategory}</span>
                          <span className="text-xs text-stone-300">/</span>
                          <span className="text-xs text-stone-400">{item.creativeDnaSnapshot.tone}</span>
                          <span className="text-xs text-stone-300">/</span>
                          <span className="text-xs text-stone-400">{item.creativeDnaSnapshot.platform}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-3 flex-shrink-0">
                      <div className="text-right">
                        <div className={`text-sm font-bold ${item.qualityGateScore >= 70 ? "text-[#D4AF37]" : item.qualityGateScore >= 50 ? "text-stone-500" : "text-stone-500"}`}>
                          {item.qualityGateScore}
                        </div>
                        <div className="text-xs text-stone-400">QG Score</div>
                      </div>

                      {item.targetingRecommendation && (
                        <div className="text-right hidden md:block">
                          <div className="text-sm font-medium text-stone-600">{item.targetingRecommendation.demographicProfile}</div>
                          <div className="text-xs text-stone-400">ROAS {item.targetingRecommendation.expectedRoas}x</div>
                        </div>
                      )}

                      <span className={`px-2 py-0.5 rounded-sm text-xs font-medium ${STATUS_COLORS[item.reviewStatus] || "bg-stone-100 text-stone-500"}`}>
                        {item.reviewStatus === "pending" ? "Ventende" : item.reviewStatus === "approved" ? "Godkjent" : "Avvist"}
                      </span>

                      <button
                        onClick={() => setExpandedItem(isExpanded ? null : item.id)}
                        className="p-1 hover:bg-stone-100 rounded"
                        data-testid={`button-expand-${item.id}`}
                      >
                        {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="px-4 pb-4 ml-11 space-y-4 border-t border-stone-100 pt-3" data-testid={`panel-expanded-${item.id}`}>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <h4 className="text-xs font-semibold text-stone-500 uppercase mb-2">{t("autopilotReviewQueue:forhaandsvisning")}</h4>
                          <div className="bg-stone-50 rounded-none p-3 text-sm text-stone-700 whitespace-pre-wrap">
                            {item.previewContent || t("autopilotReviewQueue:ingenForhaandsvisningTilgjengelig")}
                          </div>
                          {item.landingPageHtml && (
                            <div className="mt-2 bg-white rounded-none border border-stone-200 p-3 text-xs" dangerouslySetInnerHTML={{ __html: item.landingPageHtml }} />
                          )}
                        </div>

                        <div className="space-y-3">
                          {item.qualityGateFeedback && (
                            <div>
                              <h4 className="text-xs font-semibold text-stone-500 uppercase mb-2">Quality Gate</h4>
                              {item.qualityGateFeedback.strengths.length > 0 && (
                                <div className="mb-2">
                                  <span className="text-xs text-[#D4AF37] font-medium">Styrker:</span>
                                  <ul className="list-disc list-inside text-xs text-stone-600 ml-1">
                                    {item.qualityGateFeedback.strengths.map((s, i) => <li key={i}>{s}</li>)}
                                  </ul>
                                </div>
                              )}
                              {item.qualityGateFeedback.weaknesses.length > 0 && (
                                <div className="mb-2">
                                  <span className="text-xs text-stone-500 font-medium">Svakheter:</span>
                                  <ul className="list-disc list-inside text-xs text-stone-600 ml-1">
                                    {item.qualityGateFeedback.weaknesses.map((s, i) => <li key={i}>{s}</li>)}
                                  </ul>
                                </div>
                              )}
                              {item.qualityGateFeedback.suggestions.length > 0 && (
                                <div>
                                  <span className="text-xs text-stone-600 font-medium">Forslag:</span>
                                  <ul className="list-disc list-inside text-xs text-stone-600 ml-1">
                                    {item.qualityGateFeedback.suggestions.map((s, i) => <li key={i}>{s}</li>)}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}

                          {item.targetingRecommendation && (
                            <div>
                              <h4 className="text-xs font-semibold text-stone-500 uppercase mb-2 flex items-center gap-1">
                                <Target className="w-3 h-3" />
                                Intelligent Targeting
                              </h4>
                              <div className="bg-stone-50 rounded-none p-3 space-y-1">
                                <div className="text-xs"><strong>Segment:</strong> {item.targetingRecommendation.targetSegment}</div>
                                <div className="text-xs"><strong>Demografi:</strong> {item.targetingRecommendation.demographicProfile}</div>
                                <div className="text-xs"><strong>Plassering:</strong> {item.targetingRecommendation.bestPlacement}</div>
                                <div className="text-xs"><strong>Forventet ROAS:</strong> {item.targetingRecommendation.expectedRoas}x</div>
                                <div className="text-xs text-stone-500 mt-1 italic">{item.targetingRecommendation.rationale}</div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {item.reviewStatus === "pending" && (
                        <div className="flex items-center gap-3 pt-2 border-t border-stone-100">
                          <input
                            type="text"
                            placeholder="Valgfri feedback..."
                            value={feedbackText}
                            onChange={(e) => setFeedbackText(e.target.value)}
                            className="flex-1 px-3 py-2 border border-stone-300 rounded-none text-sm"
                            data-testid={`input-feedback-${item.id}`}
                          />
                          <button
                            onClick={() => {
                              reviewMutation.mutate({ id: item.id, reviewStatus: "approved", reviewFeedback: feedbackText });
                              setFeedbackText("");
                            }}
                            className="flex items-center gap-1 px-4 py-2 bg-[#C4A030] text-white rounded-none text-sm hover:bg-stone-700"
                            data-testid={`button-approve-${item.id}`}
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            Godkjenn
                          </button>
                          <button
                            onClick={() => {
                              reviewMutation.mutate({ id: item.id, reviewStatus: "rejected", reviewFeedback: feedbackText });
                              setFeedbackText("");
                            }}
                            className="flex items-center gap-1 px-4 py-2 bg-stone-600 text-white rounded-none text-sm hover:bg-stone-600"
                            data-testid={`button-reject-${item.id}`}
                          >
                            <XCircle className="w-4 h-4" />
                            Avvis
                          </button>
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

      {dashboard?.recentRuns && dashboard.recentRuns.length > 0 && (
        <div className="bg-white rounded-none border border-stone-200 p-5" data-testid="panel-production-log">
          <h3 className="font-semibold text-stone-700 mb-3">Produksjonslogg</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left py-2 px-3 text-xs text-stone-500 font-medium">Tidspunkt</th>
                  <th className="text-left py-2 px-3 text-xs text-stone-500 font-medium">Status</th>
                  <th className="text-left py-2 px-3 text-xs text-stone-500 font-medium">Trigger</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">Tekster</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">Bilder</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">Video</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">LP</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">QG Pass</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">Godkjent</th>
                  <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">Tid</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.recentRuns.map((run) => (
                  <tr key={run.id} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`row-run-${run.id}`}>
                    <td className="py-2 px-3 text-stone-600">
                      {new Date(run.startedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td className="py-2 px-3">
                      <span className={`px-2 py-0.5 rounded-sm text-xs font-medium ${run.status === "completed" ? "bg-stone-100 text-stone-700" : run.status === "failed" ? "bg-stone-100 text-stone-600" : "bg-stone-100 text-stone-600"}`}>
                        {run.status === "completed" ? t("autopilotReviewQueue:fullfoert") : run.status === "failed" ? "Feilet" : t("autopilotReviewQueue:kjoerer2")}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-stone-500 text-xs">{run.triggeredBy === "scheduler" ? "Automatisk" : "Manuell"}</td>
                    <td className="py-2 px-3 text-right text-stone-600">{run.textsGenerated}</td>
                    <td className="py-2 px-3 text-right text-stone-600">{run.imagesGenerated}</td>
                    <td className="py-2 px-3 text-right text-stone-600">{run.videosGenerated}</td>
                    <td className="py-2 px-3 text-right text-stone-600">{run.landingPagesGenerated}</td>
                    <td className="py-2 px-3 text-right text-stone-600">{run.qualityGatePassRate != null ? `${run.qualityGatePassRate}%` : "—"}</td>
                    <td className="py-2 px-3 text-right text-stone-600">{run.approvedCount}/{(run.approvedCount || 0) + (run.rejectedCount || 0) + (run.pendingCount || 0)}</td>
                    <td className="py-2 px-3 text-right text-stone-400 text-xs">{run.durationMs ? `${(run.durationMs / 1000).toFixed(1)}s` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
