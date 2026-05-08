import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Plus, BarChart3, TrendingUp,
  ShoppingCart, ChevronRight, DollarSign,
} from "lucide-react";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import {
  type Campaign, type CampaignAnalysisTabProps,
  PLATFORM_OPTIONS, STATUS_COLORS, STATUS_LABELS,
} from "./CampaignAnalysisTab-types";
import { CampaignWizard } from "./CampaignAnalysisTab-wizard";
import { CampaignDetail } from "./CampaignAnalysisTab-detail";

import { useTranslation } from "react-i18next";
export default function CampaignAnalysisTab({ onBack }: CampaignAnalysisTabProps) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<"list" | "wizard" | "detail">("list");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);

  const { data: campaigns = [], isLoading } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const goToDetail = (id: string) => {
    setSelectedCampaignId(id);
    setView("detail");
  };

  const goToList = () => {
    setView("list");
    setSelectedCampaignId(null);
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {onBack && view === "list" && (
        <FullScreenHeader
          title="Kampanjeanalyse"
          icon={<BarChart3 size={16} />}
          onBack={onBack}
        />
      )}

      {view === "list" && (
        <CampaignList
          campaigns={campaigns}
          isLoading={isLoading}
          onSelect={goToDetail}
          onCreate={() => setView("wizard")}
        />
      )}

      {view === "wizard" && (
        <CampaignWizard
          onBack={goToList}
          onSaved={(id) => {
            queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
            goToDetail(id);
          }}
        />
      )}

      {view === "detail" && selectedCampaignId && (
        <CampaignDetail
          campaignId={selectedCampaignId}
          campaigns={campaigns}
          onBack={goToList}
        />
      )}
    </motion.div>
  );
}

function CampaignList({
  campaigns, isLoading, onSelect, onCreate,
}: {
  campaigns: Campaign[];
  isLoading: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}) {
  const { t } = useTranslation();
  const totalConv = campaigns.reduce((s, c) => s + (c.totalConversions || 0), 0);
  const totalRev = campaigns.reduce((s, c) => s + (c.totalRevenue || 0), 0);
  const totalSpend = campaigns.reduce((s, c) => s + (c.totalSpend || 0), 0);

  return (
    <div data-testid="campaign-analysis-list">
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-xl font-bold text-stone-900 tracking-tight flex items-center gap-2">
            <BarChart3 size={18} className="text-[#D4AF37]" />
            Kampanjeanalyse
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">{"UTM-tracking, A/B-resultater og delbare rapporter per kampanje"}</p>
        </div>
        <button
          onClick={onCreate}
          className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors"
          data-testid="button-new-analysis-campaign"
        >
          <Plus size={14} /> Ny kampanje
        </button>
      </div>

      <div className="grid grid-cols-4 gap-px bg-stone-200 border border-stone-200 mb-5">
        {[
          { label: "Kampanjer", value: String(campaigns.length), icon: <BarChart3 size={14} /> },
          { label: "Konv.", value: String(totalConv), icon: <ShoppingCart size={14} /> },
          { label: "Omsetning", value: totalRev > 0 ? `${totalRev.toLocaleString("nb-NO")} kr` : "–", icon: <TrendingUp size={14} /> },
          { label: "Forbruk", value: totalSpend > 0 ? `${totalSpend.toLocaleString("nb-NO")} kr` : "–", icon: <DollarSign size={14} /> },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white p-3" data-testid={`kpi-analysis-${kpi.label}`}>
            <div className="flex items-center gap-1.5 text-stone-400 mb-1">{kpi.icon}<span className="text-[10px]">{kpi.label}</span></div>
            <p className="text-lg font-bold text-stone-900">{kpi.value}</p>
          </div>
        ))}
      </div>

      {isLoading ? (
        <p className="text-xs text-stone-400">{"Laster kampanjer..."}</p>
      ) : campaigns.length === 0 ? (
        <div className="border border-stone-200 bg-white p-10 text-center">
          <BarChart3 size={40} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm font-medium text-stone-700 mb-1">{"Ingen kampanjer ennå"}</p>
          <p className="text-xs text-stone-400 mb-4">{"Opprett en kampanje for å starte UTM-tracking og A/B-analyse"}</p>
          <button
            onClick={onCreate}
            className="text-xs px-3 py-2 bg-[#D4AF37] text-[#1C1C1C] font-medium hover:bg-[#C4A030] transition-colors"
            data-testid="button-create-first-campaign"
          >
            <Plus size={12} className="inline mr-1" />{t("campaignAnalysisTab.opprettFoersteKampanje")}
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {campaigns.map((c) => {
            const cpa = c.totalConversions > 0 ? Math.round(c.totalSpend / c.totalConversions) : 0;
            const platform = PLATFORM_OPTIONS.find((p) => p.value === c.platform)?.label || c.platform || "Custom";
            return (
              <button
                key={c.id}
                onClick={() => onSelect(c.id)}
                className="w-full bg-white border border-stone-200 p-4 hover:border-[#D4AF37]/30 transition-colors text-left flex items-center justify-between group"
                data-testid={`row-analysis-campaign-${c.id}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 shrink-0 ${STATUS_COLORS[c.status] || "bg-stone-100 text-stone-600"}`}>
                    {STATUS_LABELS[c.status] || c.status}
                  </span>
                  <span className="text-xs px-1.5 py-0.5 bg-stone-100 text-stone-600 shrink-0">{platform}</span>
                  <span className="text-sm font-medium text-stone-800 truncate">{c.name}</span>
                </div>
                <div className="flex items-center gap-5 text-[11px] text-stone-500 shrink-0">
                  <span><span className="font-medium text-stone-700">{c.totalConversions || 0}</span> konv.</span>
                  <span><span className="font-medium text-stone-700">{cpa > 0 ? `${cpa} kr` : "–"}</span> CPA</span>
                  <span><span className="font-medium text-stone-700">{c.totalRevenue > 0 ? `${c.totalRevenue.toLocaleString("nb-NO")} kr` : "–"}</span> omsetning</span>
                  <ChevronRight size={16} className="text-stone-300 group-hover:text-[#D4AF37] transition-colors" />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
