import { useState, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  BarChart3, Target, TrendingUp, Eye, MousePointerClick,
  ShoppingCart, Copy, Check, Link2,
  ArrowLeft, Globe, ExternalLink, Star, ImageIcon,
  Percent, RefreshCw, CheckCircle2, Newspaper, AlertCircle,
} from "lucide-react";
import {
  type Campaign, type Variant,
  PLATFORM_OPTIONS, GOAL_TYPE_OPTIONS, STATUS_COLORS, STATUS_LABELS,
  buildUtmUrl,
} from "./CampaignAnalysisTab-types";

import { useTranslation } from "react-i18next";
function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text]);
  return (
    <button
      onClick={handleCopy}
      className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-[#D4AF37] transition-colors"
      data-testid={`button-copy-${label || "text"}`}
    >
      {copied ? <Check size={12} className="text-[#D4AF37]" /> : <Copy size={12} />}
      {copied ? "Kopiert!" : (label || "Kopier")}
    </button>
  );
}

export function CampaignDetail({ campaignId, campaigns, onBack }: {
  campaignId: string;
  campaigns: Campaign[];
  onBack: () => void;
}) {
  const queryClient = useQueryClient();
  const campaign = campaigns.find(c => c.id === campaignId);

  const { data: variants = [] } = useQuery<Variant[]>({
    queryKey: ["/api/admin/ads/variants", campaignId],
    queryFn: () => apiRequest(`/api/admin/ads/variants?campaignId=${campaignId}`),
  });

  const [shareUrl, setShareUrl] = useState<string | null>(campaign?.shareToken ? `${window.location.origin}/rapport/${campaign.shareToken}` : null);
  const [generatingShare, setGeneratingShare] = useState(false);
  const [updatingVariant, setUpdatingVariant] = useState<string | null>(null);

  const isVgCampaign = campaign?.platform === "vg";

  const { data: vgSyncStatus } = useQuery<{ latest?: { createdAt: string; status: string; errorMessage: string | null; campaignsMatched: number } }>({
    queryKey: ["/api/admin/ads/admarket-sync-status"],
    queryFn: () => apiRequest("/api/admin/ads/admarket-sync-status"),
    enabled: isVgCampaign,
  });

  const syncVgMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/ads/sync-admarket", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/admarket-sync-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants", campaignId] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
    },
  });

  const updateVariantStatus = async (variantId: string, status: string) => {
    setUpdatingVariant(variantId);
    try {
      await apiRequest(`/api/admin/ads/variants/${variantId}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
        headers: { "Content-Type": "application/json" },
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants", campaignId] });
    } finally {
      setUpdatingVariant(null);
    }
  };

  const generateShareToken = async () => {
    setGeneratingShare(true);
    try {
      const res = await apiRequest<{ shareToken: string }>(`/api/admin/ads/campaigns/${campaignId}/generate-share-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const url =  t("campaignAnalysisTabDetail:windowlocationoriginRapportRessharetoken", { windowlocationorigin: window.location.origin, resshareToken: res.shareToken });
      setShareUrl(url);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
    } catch (err) {
      console.error("Failed to generate share token", err);
    } finally {
      setGeneratingShare(false);
    }
  };

  if (!campaign) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-stone-400">{t("campaignAnalysisTabDetail:kampanjeIkkeFunnet")}</p>
        <button onClick={onBack} className="mt-3 text-xs text-[#D4AF37]">{t("campaignAnalysisTabDetail:tilbake")}</button>
      </div>
    );
  }

  const totalImpressions = variants.reduce((s, v) => s + (v.impressions || 0), 0);
  const totalClicks = variants.reduce((s, v) => s + (v.clicks || 0), 0);
  const totalConversions = variants.reduce((s, v) => s + (v.conversions || 0), 0);
  const totalRevenue = variants.reduce((s, v) => s + (v.revenue || 0), 0);
  const totalSpend = variants.reduce((s, v) => s + (v.spend || 0), 0);
  const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";
  const cpa = totalConversions > 0 ? Math.round(totalSpend / totalConversions) : 0;
  const platform = PLATFORM_OPTIONS.find(p => p.value === campaign.platform)?.label || campaign.platform || "Custom";

  const goalCurrent = campaign.goalType === "klikk"
    ? totalClicks
    : campaign.goalType === "omsetning"
    ? totalRevenue
    : campaign.goalType === "cpa"
    ? cpa
    : totalConversions;

  const goalProgress = campaign.goalValue
    ? campaign.goalType === "cpa"
      ? cpa > 0
        ? Math.min(100, Math.round((campaign.goalValue / cpa) * 100))
        : 0
      : Math.min(100, Math.round((goalCurrent / campaign.goalValue) * 100))
    : null;

  const campaignSlug = campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);

  const sortedByConversions = [...variants].sort((a, b) => (b.conversions || 0) - (a.conversions || 0));
  const winnerId = sortedByConversions[0]?.conversions > 0 ? sortedByConversions[0].id : null;

  return (
    <div data-testid="campaign-detail">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={onBack} className="p-1.5 hover:bg-stone-100 transition-colors" data-testid="button-detail-back">
          <ArrowLeft size={16} />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-stone-900 truncate">{campaign.name}</h2>
            <span className={`text-[10px] font-medium px-1.5 py-0.5 shrink-0 ${STATUS_COLORS[campaign.status] || "bg-stone-100 text-stone-600"}`}>
              {STATUS_LABELS[campaign.status] || campaign.status}
            </span>
            <span className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-600 shrink-0">{platform}</span>
          </div>
          <p className="text-xs text-stone-500">
            {campaign.startDate && new Date(campaign.startDate).toLocaleDateString("nb-NO")}
            {campaign.startDate && campaign.endDate && " – "}
            {campaign.endDate && new Date(campaign.endDate).toLocaleDateString("nb-NO")}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 md:grid-cols-6 gap-px bg-stone-200 border border-stone-200 mb-5">
        {[
          { label: "Imp.", value: totalImpressions.toLocaleString("nb-NO"), icon: <Eye size={12} /> },
          { label: "Klikk", value: totalClicks.toLocaleString("nb-NO"), icon: <MousePointerClick size={12} /> },
          { label: "CTR", value: `${ctr}%`, icon: <Percent size={12} /> },
          { label: "Konv.", value: String(totalConversions), icon: <ShoppingCart size={12} /> },
          { label: "Omsetn.", value: totalRevenue > 0 ? `${totalRevenue.toLocaleString("nb-NO")} kr` : "–", icon: <TrendingUp size={12} /> },
          { label: "CPA", value: cpa > 0 ? `${cpa} kr` : "–", icon: <Target size={12} /> },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white p-3" data-testid={`kpi-detail-${kpi.label}`}>
            <div className="flex items-center gap-1 text-stone-400 mb-1">{kpi.icon}<span className="text-[9px]">{kpi.label}</span></div>
            <p className="text-sm font-bold text-stone-900">{kpi.value}</p>
          </div>
        ))}
      </div>

      {isVgCampaign && (
        <div className="bg-white border border-stone-200 p-4 mb-4" data-testid="vg-sync-section">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Newspaper size={14} className="text-[#D4AF37]" />
              <span className="text-xs font-medium text-stone-700">VG Native — Admarket-data</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => syncVgMutation.mutate()}
                disabled={syncVgMutation.isPending}
                className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-50"
                data-testid="button-detail-sync-vg"
              >
                <RefreshCw size={10} className={syncVgMutation.isPending ? "animate-spin" : ""} />
                {syncVgMutation.isPending ? "Henter..." : "Hent VG-data"}
              </button>
              {syncVgMutation.isSuccess && (
                <span className="flex items-center gap-1 text-[10px] text-[#D4AF37]">
                  <CheckCircle2 size={10} /> OK
                </span>
              )}
              {syncVgMutation.isError && (
                <span className="flex items-center gap-1 text-[10px] text-stone-500">
                  <AlertCircle size={10} /> Feilet
                </span>
              )}
            </div>
          </div>
          {vgSyncStatus?.latest && (
            <p className="text-[10px] text-stone-400">
              Siste synk: {new Date(vgSyncStatus.latest.createdAt).toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
              {vgSyncStatus.latest.status === "completed" &&  t("campaignAnalysisTabDetail:vgSyncStatuslatestcaKampanjeRMatchet", { vgSyncStatuslatestca: vgSyncStatus.latest.campaignsMatched })}
              {vgSyncStatus.latest.status === "failed" && (
                <span className="text-stone-400"> — {vgSyncStatus.latest.errorMessage || "ukjent feil"}</span>
              )}
            </p>
          )}
          <p className="text-[10px] text-stone-400 mt-1">
            {t("campaignAnalysisTabDetail:automatiskSynkKjoeresDagligKl")}
          </p>
        </div>
      )}

      {goalProgress !== null && campaign.goalValue && (
        <div className="bg-white border border-stone-200 p-4 mb-4" data-testid="campaign-goal-progress">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-stone-700">
              {t("campaignAnalysisTabDetail:fremdriftMotMaal")} — {GOAL_TYPE_OPTIONS.find(g => g.value === campaign.goalType)?.label || campaign.goalType}
            </p>
            <p className="text-xs text-stone-500">
              {campaign.goalType === "cpa"
                ? t("campaignAnalysisTabDetail:naavaerendeCpa0cpaKr", { cpa0cpa: cpa > 0 ? t("campaignAnalysisTabDetail:cpaMaalMaksCampaigngoalvaluetolKr", { cpa: cpa , campaigngoalValuetoL: campaign.goalValue.toLocaleString("nb-NO") })
                : `${goalCurrent.toLocaleString("nb-NO")} / ${campaign.goalValue.toLocaleString("nb-NO")}`}
            </p>
          </div>
          <div className="h-2 bg-stone-100 overflow-hidden">
            <div
              className="h-full bg-[#D4AF37] transition-all"
              style={{ width: `${goalProgress}%` }}
              data-testid="goal-progress-bar"
            />
          </div>
          <p className="text-[10px] text-stone-400 mt-1">{t("campaignAnalysisTabDetail:avMaalet", { progress: goalProgress })}</p>
        </div>
      )}

      {variants.length > 0 && (() => {
        const goalType = campaign.goalType || "konverteringer";
        const isCpa = goalType === "cpa";
        const metricOf = (v: Variant): number => {
          if (goalType === "omsetning") return v.revenue || 0;
          if (goalType === "klikk") return v.clicks || 0;
          if (goalType === "rekkevidde") return v.impressions || 0;
          if (goalType === "cpa") return v.spend > 0 && v.conversions > 0 ? Math.round(v.spend / v.conversions) : 0;
          return v.conversions || 0;
        };
        const labelOf = (v: Variant): string => {
          const m = metricOf(v);
          if (goalType === "omsetning") return m > 0 ? `${m.toLocaleString("nb-NO")} kr` : "–";
          if (goalType === "cpa") return m > 0 ? `${m} kr CPA` : "–";
          if (goalType === "klikk") return `${m} klikk`;
          if (goalType === "rekkevidde") return m > 0 ? `${m.toLocaleString("nb-NO")} imp.` : "–";
          return `${m} konv.`;
        };
        const ranked = [...variants].sort((a, b) => isCpa
          ? (metricOf(a) === 0 ? 1 : metricOf(b) === 0 ? -1 : metricOf(a) - metricOf(b))
          : metricOf(b) - metricOf(a)
        );
        const best = metricOf(ranked[0]);
        const hasData = best > 0;
        const GOAL_LABELS: Record<string, string> = { konverteringer: "konv.", omsetning: "omsetning", klikk: "klikk", cpa: "CPA", rekkevidde: "rekkevidde" };
        const STATUS_VARIANT_COLORS: Record<string, string> = {
          active: "bg-stone-50 text-stone-700 border border-stone-200",
          paused: "bg-stone-100 text-stone-500 border border-stone-200",
          scaling: "bg-[#D4AF37]/10 text-[#C4A030] border border-[#D4AF37]/30",
          draft: "bg-stone-50 text-stone-600 border border-stone-200",
        };
        const STATUS_VARIANT_LABELS: Record<string, string> = {
          active: "Aktiv", paused: "Pauset", scaling: "Eskaleres", draft: "Utkast",
        };
        return (
          <div className="bg-white border border-stone-200 p-4 mb-4" data-testid="optimization-panel">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xs font-bold text-stone-700 flex items-center gap-1.5">
                <TrendingUp size={14} className="text-[#D4AF37]" /> Hurtigoptimering
              </h3>
              <span className="text-[10px] text-stone-400">Rangert etter {GOAL_LABELS[goalType] || goalType}</span>
            </div>
            <div className="space-y-2">
              {ranked.map((v, i) => {
                const isFirst = i === 0;
                const isLast = i === ranked.length - 1 && ranked.length > 1;
                const metric = metricOf(v);
                const bar = hasData && !isCpa ? Math.max(4, Math.round((metric / best) * 100))
                  : hasData && isCpa ? (metric > 0 ? Math.max(4, Math.round((best / metric) * 100)) : 4)
                  : 4;
                const isPaused = v.status === "paused";
                const isScaling = v.status === "scaling";
                const isLoading = updatingVariant === v.id;
                return (
                  <div
                    key={v.id}
                    className={`flex items-center gap-3 p-3 border-l-2 transition-colors ${
                      isFirst && hasData ? "border-l-[#D4AF37] bg-[#D4AF37]/5"
                      : isLast && hasData ? "border-l-red-300 bg-stone-50/50"
                      : "border-l-stone-200 bg-stone-50"
                    }`}
                    data-testid={`opt-variant-${v.id}`}
                  >
                    <span className={`text-sm font-bold w-5 shrink-0 ${isFirst && hasData ? "text-[#D4AF37]" : isLast && hasData ? "text-stone-400" : "text-stone-300"}`}>
                      #{i + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="text-xs font-medium text-stone-800">Variant {v.variantLabel}</span>
                        {isFirst && hasData && <span className="text-[10px] text-[#D4AF37] font-semibold">★ Vinner</span>}
                        {isLast && hasData && ranked.length > 1 && <span className="text-[10px] text-stone-500 font-medium">Svakest</span>}
                        <span className={`text-[9px] px-1.5 py-0.5 ${STATUS_VARIANT_COLORS[v.status] || "bg-stone-100 text-stone-600"}`}>
                          {STATUS_VARIANT_LABELS[v.status] || v.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-stone-200 overflow-hidden">
                          <div
                            className={`h-full transition-all ${isFirst && hasData ? "bg-[#D4AF37]" : isLast && hasData ? "bg-stone-300" : "bg-stone-400"}`}
                            style={{ width: `${bar}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-stone-600 font-medium shrink-0 w-24 text-right">
                          {hasData ? labelOf(v) : t("campaignAnalysisTabDetail:ingenDataEnnaa")}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {isPaused ? (
                        <button
                          onClick={() => updateVariantStatus(v.id, "active")}
                          disabled={isLoading}
                          className="text-[10px] px-2 py-1 bg-stone-800 text-white hover:bg-stone-700 transition-colors disabled:opacity-40"
                          data-testid={`button-activate-${v.id}`}
                        >
                          {isLoading ? "…" : "▶ Aktiver"}
                        </button>
                      ) : isScaling ? (
                        <button
                          onClick={() => updateVariantStatus(v.id, "active")}
                          disabled={isLoading}
                          className="text-[10px] px-2 py-1 border border-[#D4AF37] text-[#C4A030] hover:bg-[#D4AF37]/10 transition-colors disabled:opacity-40"
                          data-testid={`button-normalize-${v.id}`}
                        >
                          {isLoading ? "…" : "Normal"}
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => updateVariantStatus(v.id, "paused")}
                            disabled={isLoading}
                            className="text-[10px] px-2 py-1 border border-stone-200 text-stone-500 hover:bg-stone-50 transition-colors disabled:opacity-40"
                            data-testid={`button-pause-${v.id}`}
                          >
                            {isLoading ? "…" : "⏸ Pause"}
                          </button>
                          {isFirst && (
                            <button
                              onClick={() => updateVariantStatus(v.id, "scaling")}
                              disabled={isLoading}
                              className="text-[10px] px-2 py-1 bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-40 font-medium"
                              data-testid={`button-scale-${v.id}`}
                            >
                              {isLoading ? "…" : "⬆ Eskaler"}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {!hasData && (
              <p className="text-[10px] text-stone-400 mt-3">{t("campaignAnalysisTabDetail:ingenYtelsesdataEnnaaUtmTracking")}</p>
            )}
          </div>
        );
      })()}

      <div className="bg-white border border-stone-200 p-4 mb-4" data-testid="creative-gallery">
        <h3 className="text-xs font-bold text-stone-700 mb-3 flex items-center gap-1.5"><ImageIcon size={14} /> Kreativt galleri</h3>
        {variants.length === 0 ? (
          <p className="text-xs text-stone-400">{t("campaignAnalysisTabDetail:ingenVarianterEnnaa")}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {variants.map((v) => {
              const utmUrl = v.trackingUrl || buildUtmUrl(
                "https://betakaroten.plus",
                campaign.platform,
                v.utmId || v.variantLabel,
                v.utmContent,
                campaignSlug
              );
              const pixelTag = `<img src="${window.location.origin}/api/pixel/${v.id}.gif" width="1" height="1" style="display:none" alt="" />`;
              const isWinner = v.id === winnerId;
              return (
                <div key={v.id} className={`border p-3 ${isWinner ? "border-[#D4AF37] bg-[#D4AF37]/5" : "border-stone-200 bg-stone-50"}`} data-testid={`variant-card-${v.id}`}>
                  <div className="flex items-start gap-3">
                    {v.imageUrl ? (
                      <img src={v.imageUrl} alt={v.headline || ""} className="w-16 h-16 object-cover border border-stone-200 shrink-0" />
                    ) : (
                      <div className="w-16 h-16 bg-stone-200 flex items-center justify-center shrink-0">
                        <ImageIcon size={20} className="text-stone-400" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="text-xs font-bold text-stone-700">Variant {v.variantLabel}</span>
                        {isWinner && <span className="flex items-center gap-0.5 text-[10px] text-[#D4AF37] font-medium"><Star size={10} fill="currentColor" /> Vinner</span>}
                      </div>
                      <p className="text-xs font-medium text-stone-800 truncate">{v.headline || "–"}</p>
                      {v.utmId && <p className="text-[10px] text-stone-400">utm_id: {v.utmId}</p>}
                    </div>
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] text-stone-500 font-mono truncate flex-1 mr-2">{utmUrl.substring(0, 60)}...</p>
                      <CopyButton text={utmUrl} label="UTM-URL" />
                    </div>
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] text-stone-500 font-mono truncate flex-1 mr-2">{pixelTag.substring(0, 50)}...</p>
                      <CopyButton text={pixelTag} label="piksel" />
                    </div>
                    <div className="pt-1.5 border-t border-stone-100">
                      <CopyButton
                        text={[
                          `Variant ${v.variantLabel}`,
                          `Overskrift: ${v.headline || "–"}`,
                          `Tekst: ${v.primaryText || "–"}`,
                          `CTA: ${v.callToAction || "SHOP_NOW"}`,
                          `Tracking-URL: ${utmUrl}`,
                        ].join("\n")}
                        label={`kopier-alt-${v.variantLabel}`}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="bg-white border border-stone-200 p-4 mb-4" data-testid="ab-result-table">
        <h3 className="text-xs font-bold text-stone-700 mb-3 flex items-center gap-1.5"><BarChart3 size={14} /> A/B-resultater</h3>
        {variants.length === 0 ? (
          <p className="text-xs text-stone-400">{t("campaignAnalysisTabDetail:ingenVarianterAaSammenligne")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left text-[10px] font-medium text-stone-500 py-2 pr-4">Variant</th>
                  <th className="text-left text-[10px] font-medium text-stone-500 py-2 pr-4">utm_id</th>
                  <th className="text-left text-[10px] font-medium text-stone-500 py-2 pr-4">utm_content</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Imp.</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Klikk</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">CTR</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Ordrer</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Omsetn.</th>
                  <th className="text-right text-[10px] font-medium text-stone-500 py-2">CPA</th>
                </tr>
              </thead>
              <tbody>
                {variants.map((v) => {
                  const vCtr = v.impressions ? ((v.clicks || 0) / v.impressions * 100).toFixed(2) : "0";
                  const vCpa = v.conversions ? Math.round((v.spend || 0) / v.conversions) : 0;
                  const isWinner = v.id === winnerId;
                  return (
                    <tr key={v.id} className={`border-b border-stone-50 ${isWinner ? "bg-[#D4AF37]/5" : ""}`} data-testid={`ab-row-${v.id}`}>
                      <td className="py-2 pr-4">
                        <span className="font-medium text-stone-800">{v.variantLabel}</span>
                        {isWinner && <Star size={10} className="inline ml-1 text-[#D4AF37]" fill="currentColor" />}
                      </td>
                      <td className="py-2 pr-4 text-stone-500 font-mono text-[10px]">{v.utmId || "–"}</td>
                      <td className="py-2 pr-4 text-stone-500 font-mono text-[10px] max-w-[100px] truncate">{v.utmContent || "–"}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{(v.impressions || 0).toLocaleString("nb-NO")}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{(v.clicks || 0).toLocaleString("nb-NO")}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{vCtr}%</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{v.conversions || 0}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{v.revenue ? `${v.revenue.toLocaleString("nb-NO")} kr` : "–"}</td>
                      <td className="py-2 text-right text-stone-700">{vCpa > 0 ? `${vCpa} kr` : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-white border border-stone-200 p-4" data-testid="share-link-section">
        <h3 className="text-xs font-bold text-stone-700 mb-3 flex items-center gap-1.5"><Link2 size={14} /> {t("campaignAnalysisTabDetail:delelenkeForByraaVg")}</h3>
        {shareUrl ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2 p-2 bg-stone-50 border border-stone-200">
              <Globe size={12} className="text-stone-400 shrink-0" />
              <span className="text-xs font-mono text-stone-700 truncate flex-1">{shareUrl}</span>
              <CopyButton text={shareUrl} label="lenke" />
              <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="text-stone-400 hover:text-[#D4AF37] transition-colors" data-testid="link-open-rapport">
                <ExternalLink size={12} />
              </a>
            </div>
            <p className="text-[10px] text-stone-400">{t("campaignAnalysisTabDetail:offentligRapportOppdateresHvert5")}</p>
          </div>
        ) : (
          <div>
            <p className="text-xs text-stone-500 mb-3">{t("campaignAnalysisTabDetail:genererEnUnikLenkeTil")}</p>
            <button
              onClick={generateShareToken}
              disabled={generatingShare}
              className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 bg-stone-900 text-white hover:bg-stone-700 transition-colors disabled:opacity-50"
              data-testid="button-generate-share-link"
            >
              <Link2 size={12} /> {generatingShare ? "Genererer..." : "Generer delelenke"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
