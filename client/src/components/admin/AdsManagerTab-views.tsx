import { useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Plus, Megaphone, Target, TrendingUp, Sparkles,
  Trash2, ChevronRight,
  RefreshCw, Brain, DollarSign,
  ShoppingCart, Lightbulb, Send, MessageSquare,
  Users, Wand2
} from "lucide-react";
import type { Campaign, Variant, FormState, ChatMessage } from "./AdsManagerTab-types";
import {
  CTA_OPTIONS, FRAMEWORK_OPTIONS, OBJECTIVE_OPTIONS, TONE_OPTIONS,
} from "./AdsManagerTab-types";
import { formatKr } from "@/lib/admin-utils";
import {
  CopyButton, StatusBadge, KPICard, SectionPanel, TagInput,
  MiniStat, CopyAllButton,
} from "./AdsManagerTab-helpers";
import { CreativeFeedbackPanel } from "./CreativeFeedbackPanel";

export function CampaignListView({ campaigns, onSelect }: { campaigns: Campaign[]; onSelect: (id: string) => void }) {
  const { t } = useTranslation();
  if (campaigns.length === 0) {
    return (
      <div className="bg-white border border-stone-200 p-12 text-center">
        <Megaphone size={48} className="mx-auto text-stone-300 mb-4" />
        <h3 className="text-lg font-medium text-[#1C1C1C] mb-2">{t("adsManager.views.empty.title", "Ingen kampanjer ennå")}</h3>
        <p className="text-sm text-stone-500 mb-4">{t("adsManager.views.empty.help", "Opprett din første kampanje — bruk AI-chatten for å bygge annonser raskt, eller fyll ut skjemaet manuelt.")}</p>
      </div>
    );
  }

  const totalSpend = campaigns.reduce((s, c) => s + (c.totalSpend || 0), 0);
  const totalConv = campaigns.reduce((s, c) => s + (c.totalConversions || 0), 0);
  const totalRev = campaigns.reduce((s, c) => s + (c.totalRevenue || 0), 0);
  const avgCpa = totalConv > 0 ? Math.round(totalSpend / totalConv) : 0;

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-stone-200 border border-stone-200 mb-6">
        <KPICard icon={DollarSign} label={t("adsManager.views.kpi.totalSpend", "Total forbruk")} value={formatKr(totalSpend)} color="red" tooltip={t("adsManager.views.kpi.totalSpendTip", "Samlet annonseforbruk")} />
        <KPICard icon={ShoppingCart} label={t("adsManager.views.kpi.conversions", "Konverteringer")} value={String(totalConv)} color="emerald" tooltip={t("adsManager.views.kpi.conversionsTip", "Totalt antall konverteringer")} />
        <KPICard icon={TrendingUp} label={t("adsManager.views.kpi.revenue", "Omsetning")} value={formatKr(totalRev)} color="blue" tooltip={t("adsManager.views.kpi.revenueTip", "Total omsetning fra annonser")} />
        <KPICard icon={Target} label={t("adsManager.views.kpi.avgCpa", "Snitt CPA")} value={avgCpa > 0 ? formatKr(avgCpa) : "–"} color="amber" tooltip={t("adsManager.views.kpi.avgCpaTip", "Gjennomsnittlig kostnad per konvertering")} />
      </div>
      <div className="space-y-3">
        {campaigns.map(campaign => {
          const cpa = campaign.totalConversions > 0 ? Math.round(campaign.totalSpend / campaign.totalConversions) : 0;
          const roas = campaign.totalSpend > 0 ? (campaign.totalRevenue / campaign.totalSpend).toFixed(1) : "0";
          return (
            <button key={campaign.id} onClick={() => onSelect(campaign.id)} className="w-full bg-white border border-stone-200 p-5 hover:border-[#D4AF37]/30 transition-all text-left group" data-testid={`card-campaign-${campaign.id}`}>
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-1">
                    <h3 className="text-lg font-medium text-[#1C1C1C] group-hover:text-[#D4AF37] transition-colors">{campaign.name}</h3>
                    <StatusBadge status={campaign.status} />
                    <span className="px-2 py-0.5 text-xs bg-stone-100 text-stone-600">
                      {OBJECTIVE_OPTIONS.find(o => o.value === campaign.objective)?.label || campaign.objective}
                    </span>
                  </div>
                  {campaign.notes && <p className="text-sm text-stone-500 mt-1 line-clamp-1">{campaign.notes}</p>}
                </div>
                <div className="flex items-center gap-6 text-right">
                  <div><p className="text-sm font-medium text-[#1C1C1C]">{formatKr(campaign.totalSpend || 0)}</p><p className="text-[10px] text-stone-500">{t("adsManager.views.kpi.spend", "Forbruk")}</p></div>
                  <div><p className="text-sm font-medium text-[#1C1C1C]">{campaign.totalConversions || 0}</p><p className="text-[10px] text-stone-500">{t("adsManager.views.kpi.conv", "Konv.")}</p></div>
                  <div><p className="text-sm font-medium text-[#1C1C1C]">{cpa > 0 ? formatKr(cpa) : "–"}</p><p className="text-[10px] text-stone-500">{t("adsManager.views.kpi.cpa", "CPA")}</p></div>
                  <div><p className="text-sm font-medium text-[#1C1C1C]">{roas}x</p><p className="text-[10px] text-stone-500">{t("adsManager.views.kpi.roas", "ROAS")}</p></div>
                  <ChevronRight size={20} className="text-stone-300 group-hover:text-[#D4AF37] transition-colors" />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}

export { AdBuilder } from "./AdsManagerTab-builder";

export function AdSetDetailView({ campaignId, campaigns, onEdit }: {
  campaignId: string; campaigns: Campaign[]; onEdit: (c: Campaign) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const campaign = campaigns.find(c => c.id === campaignId);

  const { data: variants = [] } = useQuery<Variant[]>({
    queryKey: ["/api/admin/ads/variants", { campaignId }],
    queryFn: () => apiRequest(`/api/admin/ads/variants?campaignId=${campaignId}`),
  });

  const { data: creatives = [] } = useQuery<Array<{ id: string; studioProjectId?: string | null }>>({
    queryKey: ["/api/admin/ads/creatives", { campaignId }],
    queryFn: () => apiRequest(`/api/admin/ads/creatives?campaignId=${campaignId}`),
  });

  const studioCreativeIds = new Set(
    creatives.filter(c => c.studioProjectId).map(c => c.id)
  );

  const syncMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/ads/sync-performance", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/ads"] }),
  });

  if (!campaign) return null;

  const targeting = campaign.targetAudience as Record<string, unknown>;
  const cpa = campaign.totalConversions > 0 ? Math.round(campaign.totalSpend / campaign.totalConversions) : 0;
  const roas = campaign.totalSpend > 0 ? (campaign.totalRevenue / campaign.totalSpend).toFixed(1) : "0";

  const copyAllForFacebook = (variant: Variant) => {
    const text = `--- ${t("adsManager.builder.variantTitle", "Variant {{label}}", { label: variant.variantLabel })} ---\n\n${t("adsManager.views.detail.primaryText", "Primærtekst")}:\n${variant.primaryText}\n\n${t("adsManager.views.detail.headline", "Overskrift")}:\n${variant.headline}\n\n${t("adsManager.views.detail.description", "Beskrivelse")}:\n${variant.description}\n\n${t("adsManager.views.detail.cta", "CTA")}: ${CTA_OPTIONS.find(c => c.value === variant.callToAction)?.label || variant.callToAction}\n\n${t("adsManager.views.detail.trackingUrl", "Sporingslenke")}:\n${variant.trackingUrl}`;
    navigator.clipboard.writeText(text);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-stone-200 p-5">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <StatusBadge status={campaign.status} />
              <span className="px-2 py-0.5 text-xs bg-stone-100 text-stone-600">
                {OBJECTIVE_OPTIONS.find(o => o.value === campaign.objective)?.label || campaign.objective}
              </span>
              {campaign.budget && (
                <span className="text-xs text-stone-500">{formatKr(campaign.budget)} {campaign.budgetType === "daily" ? t("adsManager.views.detail.perDay", "/ dag") : t("adsManager.views.detail.total", "totalt")}</span>
              )}
            </div>
            {campaign.notes && <p className="text-sm text-stone-500">{campaign.notes}</p>}
          </div>
          <div className="flex gap-2">
            <button onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending} className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-white border border-stone-200 rounded-none hover:bg-stone-50" data-testid="button-sync-detail">
              <RefreshCw size={12} className={syncMutation.isPending ? "animate-spin" : ""} /> {t("adsManager.views.detail.sync", "Synk")}
            </button>
            <button onClick={() => onEdit(campaign)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#D4AF37] text-[#1C1C1C] rounded-none hover:bg-[#C4A030] font-medium" data-testid="button-edit-campaign">
              <Sparkles size={12} /> {t("adsManager.views.detail.editInBuilder", "Rediger i builder")}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-px bg-stone-200 border border-stone-200">
        <KPICard icon={DollarSign} label={t("adsManager.views.kpi.spend", "Forbruk")} value={formatKr(campaign.totalSpend || 0)} color="red" />
        <KPICard icon={ShoppingCart} label={t("adsManager.views.kpi.conversions", "Konverteringer")} value={String(campaign.totalConversions || 0)} color="emerald" />
        <KPICard icon={Target} label={t("adsManager.views.kpi.cpa", "CPA")} value={cpa > 0 ? formatKr(cpa) : "–"} color="amber" />
        <KPICard icon={TrendingUp} label={t("adsManager.views.kpi.roas", "ROAS")} value={`${roas}x`} color="blue" />
      </div>

      {targeting && (
        <div className="bg-white border border-stone-200 p-5">
          <h3 className="text-sm font-semibold text-[#1C1C1C] mb-3 flex items-center gap-2"><Users size={14} className="text-[#D4AF37]" /> {t("adsManager.views.detail.audience", "Målgruppe")}</h3>
          <div className="grid grid-cols-2 gap-4 text-sm">
            {(targeting.ageMin || targeting.ageMax) && (
              <div><span className="text-stone-500 text-xs">{t("adsManager.views.detail.age", "Alder:")}</span> <span className="text-[#1C1C1C]">{targeting.ageMin || 18}–{targeting.ageMax || 65} {t("adsManager.views.detail.years", "år")}</span></div>
            )}
            {targeting.gender && (
              <div><span className="text-stone-500 text-xs">{t("adsManager.views.detail.gender", "Kjønn:")}</span> <span className="text-[#1C1C1C]">{targeting.gender === "female" ? t("adsManager.views.detail.female", "Kvinner") : targeting.gender === "male" ? t("adsManager.views.detail.male", "Menn") : t("adsManager.views.detail.all", "Alle")}</span></div>
            )}
            {targeting.locations && targeting.locations.length > 0 && (
              <div className="col-span-2">
                <span className="text-stone-500 text-xs block mb-1">{t("adsManager.views.detail.locations", "Steder:")}</span>
                <div className="flex flex-wrap gap-1">{targeting.locations.map((l: string) => <span key={l} className="px-2 py-0.5 bg-stone-100 rounded text-xs text-stone-600">{l}</span>)}</div>
              </div>
            )}
            {targeting.interests && targeting.interests.length > 0 && (
              <div className="col-span-2">
                <span className="text-stone-500 text-xs block mb-1">{t("adsManager.views.detail.interests", "Interesser:")}</span>
                <div className="flex flex-wrap gap-1">{targeting.interests.map((i: string) => <span key={i} className="px-2 py-0.5 bg-stone-100 text-stone-700 text-xs">{i}</span>)}</div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-[#1C1C1C]">{t("adsManager.views.detail.variants", "Varianter ({{count}})", { count: variants.length })}</h3>
        {variants.length === 0 ? (
          <div className="bg-white border border-stone-200 p-8 text-center">
            <p className="text-sm text-stone-500">{t("adsManager.views.detail.noVariants", "Ingen varianter registrert ennå.")}</p>
          </div>
        ) : (
          variants.map(variant => (
            <div key={variant.id} className="bg-white border border-stone-200 p-5" data-testid={`variant-card-${variant.id}`}>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-none bg-[#D4AF37]/10 text-[#D4AF37] flex items-center justify-center text-sm font-bold">{variant.variantLabel}</span>
                  <StatusBadge status={variant.status} />
                  {studioCreativeIds.has(variant.creativeId) && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium bg-stone-50 text-stone-700 border border-stone-200" data-testid={`badge-studio-${variant.id}`}>
                      <Wand2 size={10} /> {t("adsManager.views.detail.studio", "Kreativt Verksted")}
                    </span>
                  )}
                </div>
                <CopyAllButton onClick={() => copyAllForFacebook(variant)} />
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">{t("adsManager.views.detail.primaryText", "Primærtekst")}</span>
                    <CopyButton text={variant.primaryText} label="primary" />
                  </div>
                  <p className="text-sm text-[#1C1C1C] mt-0.5 leading-relaxed">{variant.primaryText || "–"}</p>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">{t("adsManager.views.detail.headline", "Overskrift")}</span>
                    <CopyButton text={variant.headline} label="headline" />
                  </div>
                  <p className="text-sm font-semibold text-[#1C1C1C] mt-0.5">{variant.headline || "–"}</p>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">{t("adsManager.views.detail.description", "Beskrivelse")}</span>
                    <CopyButton text={variant.description} label="description" />
                  </div>
                  <p className="text-xs text-stone-600 mt-0.5">{variant.description || "–"}</p>
                </div>
                <div className="flex items-center gap-4">
                  <div>
                    <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">{t("adsManager.views.detail.cta", "CTA")}</span>
                    <p className="text-xs text-[#1C1C1C] mt-0.5">{CTA_OPTIONS.find(c => c.value === variant.callToAction)?.label || variant.callToAction}</p>
                  </div>
                </div>

                {variant.trackingUrl && (
                  <div className="bg-stone-50 border border-stone-200 p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">{t("adsManager.views.detail.trackingUrl", "Sporingslenke")}</span>
                      <CopyButton text={variant.trackingUrl} label="url" />
                    </div>
                    <p className="text-xs text-stone-600 font-mono break-all">{variant.trackingUrl}</p>
                  </div>
                )}

                {(variant.impressions > 0 || variant.conversions > 0) && (
                  <div className="grid grid-cols-3 md:grid-cols-6 gap-2 pt-2 border-t border-stone-100">
                    <MiniStat label={t("adsManager.views.detail.mini.impressions", "Visninger")} value={String(variant.impressions)} />
                    <MiniStat label={t("adsManager.views.detail.mini.clicks", "Klikk")} value={String(variant.clicks)} />
                    <MiniStat label={t("adsManager.views.detail.mini.ctr", "CTR")} value={variant.ctr && parseFloat(variant.ctr) > 0 ? parseFloat(variant.ctr).toFixed(2) + "%" : "–"} />
                    <MiniStat label={t("adsManager.views.detail.mini.spend", "Forbruk")} value={variant.spend > 0 ? formatKr(variant.spend) : "–"} />
                    <MiniStat label={t("adsManager.views.detail.mini.conv", "Konv.")} value={String(variant.conversions)} />
                    <MiniStat label={t("adsManager.views.detail.mini.cpa", "CPA")} value={variant.cpa > 0 ? formatKr(variant.cpa) : "–"} />
                  </div>
                )}
              </div>

              <div className="mt-4 -mx-5 -mb-5 border-t border-stone-100">
                <CreativeFeedbackPanel
                  creativeId={variant.creativeId}
                  variantId={variant.id}
                  compact
                />
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function KnowledgeBaseView() {
  const { t } = useTranslation();
  const { data: knowledgeBase } = useQuery<{ topVariants: Array<{ id: string; variantLabel: string; headline: string; conversions: number; cpa: number; roas: string }>; frameworkPerformance: Array<{ framework: string; variantCount: number; avgCpa: number }> }>({
    queryKey: ["/api/admin/ads/knowledge-base"],
  });

  const [aiAnalysis, setAiAnalysis] = useState<{ summary?: string; recommendations?: string[] } | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const topVariants = knowledgeBase?.topVariants || [];
  const frameworkPerf = knowledgeBase?.frameworkPerformance || [];

  const runAnalysis = async () => {
    if (topVariants.length === 0) return;
    setIsAnalyzing(true);
    try {
      const result = await apiRequest("/api/admin/ads/analyze-performance", {
        method: "POST",
        body: JSON.stringify({ variants: topVariants }),
        headers: { "Content-Type": "application/json" },
      });
      setAiAnalysis(result);
    } catch (e) {
      console.error(e);
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-stone-200 p-5">
        <h3 className="text-sm font-semibold text-[#1C1C1C] mb-4">{t("adsManager.views.kb.frameworkPerf", "Ytelse per rammeverk")}</h3>
        {frameworkPerf.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {frameworkPerf.map((fp) => (
              <div key={fp.framework} className="border border-stone-200 p-3">
                <p className="text-sm font-medium text-[#1C1C1C] mb-2">{FRAMEWORK_OPTIONS.find(f => f.value === fp.framework)?.label || fp.framework}</p>
                <div className="grid grid-cols-2 gap-2">
                  <div><p className="text-xs font-medium text-[#1C1C1C]">{fp.variantCount}</p><p className="text-[10px] text-stone-500">{t("adsManager.views.kb.variants", "Varianter")}</p></div>
                  <div><p className="text-xs font-medium text-[#1C1C1C]">{fp.avgCpa ? formatKr(fp.avgCpa) : "–"}</p><p className="text-[10px] text-stone-500">{t("adsManager.views.kb.avgCpa", "Snitt CPA")}</p></div>
                </div>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-stone-500">{t("adsManager.views.kb.noData", "Ingen data ennå.")}</p>}
      </div>

      <div className="bg-white border border-stone-200 p-5">
        <h3 className="text-sm font-semibold text-[#1C1C1C] mb-4">{t("adsManager.views.kb.topVariants", "Topp varianter")}</h3>
        {topVariants.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-stone-200">
                <th className="text-left py-2 px-3 text-xs text-stone-500 font-medium">{t("adsManager.views.kb.colVariant", "Variant")}</th>
                <th className="text-left py-2 px-3 text-xs text-stone-500 font-medium">{t("adsManager.views.kb.colHeadline", "Overskrift")}</th>
                <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">{t("adsManager.views.kb.colConv", "Konv.")}</th>
                <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">{t("adsManager.views.kb.colCpa", "CPA")}</th>
                <th className="text-right py-2 px-3 text-xs text-stone-500 font-medium">{t("adsManager.views.kb.colRoas", "ROAS")}</th>
              </tr></thead>
              <tbody>
                {topVariants.map((v, i) => (
                  <tr key={v.id} className={i % 2 === 0 ? "" : "bg-stone-50/50"}>
                    <td className="py-2 px-3 font-medium text-[#1C1C1C]">{v.variantLabel}</td>
                    <td className="py-2 px-3 text-stone-600 truncate max-w-[200px]">{v.headline || "–"}</td>
                    <td className="py-2 px-3 text-right text-[#1C1C1C]">{v.conversions || 0}</td>
                    <td className="py-2 px-3 text-right text-[#1C1C1C]">{v.cpa > 0 ? formatKr(v.cpa) : "–"}</td>
                    <td className="py-2 px-3 text-right text-[#1C1C1C]">{v.roas && parseFloat(v.roas) > 0 ? parseFloat(v.roas).toFixed(1) + "x" : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-stone-500">{t("adsManager.views.kb.noVariantData", "Ingen varianter med data ennå.")}</p>}
      </div>

      <div className="bg-white border border-stone-200 p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-[#1C1C1C]">{t("adsManager.views.kb.aiAnalysis", "AI-analyse & Anbefalinger")}</h3>
          <button onClick={runAnalysis} disabled={isAnalyzing || topVariants.length === 0} className="flex items-center gap-2 px-3 py-1.5 text-sm bg-[#D4AF37] text-[#1C1C1C] rounded-none hover:bg-[#C4A030] font-medium disabled:opacity-50" data-testid="button-run-analysis">
            <Brain size={14} className={isAnalyzing ? "animate-spin" : ""} />
            {isAnalyzing ? t("adsManager.views.kb.analyzing", "Analyserer...") : t("adsManager.views.kb.runAnalysis", "Kjør analyse")}
          </button>
        </div>
        {aiAnalysis ? (
          <div className="space-y-4">
            {aiAnalysis.summary && <div className="p-4 bg-stone-50 border border-stone-200"><p className="text-sm text-[#1C1C1C] leading-relaxed">{aiAnalysis.summary}</p></div>}
            {aiAnalysis.recommendations?.length > 0 && (
              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">{t("adsManager.views.kb.recommendations", "Anbefalinger")}</p>
                <ul className="space-y-2">{aiAnalysis.recommendations.map((rec: string, i: number) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-[#1C1C1C]"><Lightbulb size={14} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />{rec}</li>
                ))}</ul>
              </div>
            )}
            {aiAnalysis.nextSteps?.length > 0 && (
              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">{t("adsManager.views.kb.nextSteps", "Neste steg")}</p>
                <ul className="space-y-1">{aiAnalysis.nextSteps.map((step: string, i: number) => (
                  <li key={i} className="text-sm text-stone-600">• {step}</li>
                ))}</ul>
              </div>
            )}
          </div>
        ) : <p className="text-sm text-stone-500">{t("adsManager.views.kb.clickRun", "Klikk «Kjør analyse» for AI-baserte anbefalinger.")}</p>}
      </div>
    </div>
  );
}
