import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Plus, Megaphone,
  ChevronLeft, RefreshCw, Brain,
} from "lucide-react";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import type { Campaign, FormState, AdsManagerTabProps, View } from "./AdsManagerTab-types";
import { OBJECTIVE_OPTIONS, getEmptyFormState } from "./AdsManagerTab-types";
import { CampaignListView, AdBuilder, AdSetDetailView, KnowledgeBaseView } from "./AdsManagerTab-views";

export default function AdsManagerTab({ onBack }: AdsManagerTabProps = {}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>("campaigns");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [formState, setFormState] = useState<FormState>(getEmptyFormState());
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);

  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const syncMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/ads/sync-performance", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/ads"] }),
  });

  const openBuilder = async (campaign?: Campaign) => {
    if (campaign) {
      setEditingCampaignId(campaign.id);
      const ta = campaign.targetAudience || {};
      let existingVariants: Array<{ variantLabel: string; primaryText: string; headline: string; description: string; callToAction: string }> = [];
      try {
        const v = await apiRequest<Array<{ variantLabel?: string; primaryText?: string; headline?: string; description?: string; callToAction?: string }>>(`/api/admin/ads/variants?campaignId=${campaign.id}`);
        existingVariants = (v || []).map((variant) => ({
          variantLabel: variant.variantLabel || "A",
          primaryText: variant.primaryText || "",
          headline: variant.headline || "",
          description: variant.description || "",
          callToAction: variant.callToAction || "SHOP_NOW",
        }));
      } catch (e) { /* no variants yet */ }
      setFormState({
        campaign: {
          name: campaign.name, objective: campaign.objective,
          budget: campaign.budget ? String(campaign.budget) : "",
          budgetType: campaign.budgetType || "daily",
          notes: campaign.notes || "", startDate: campaign.startDate || "", endDate: campaign.endDate || "",
        },
        targeting: {
          ageMin: ta.ageMin || 25, ageMax: ta.ageMax || 55,
          gender: ta.gender || "female", locations: ta.locations || ["Norge"],
          interests: ta.interests || [], customAudience: ta.customAudience || "",
        },
        variants: existingVariants,
        copyFramework: "benefit_focused",
        tone: "casual",
      });
    } else {
      setEditingCampaignId(null);
      setFormState(getEmptyFormState());
    }
    setView("builder");
  };

  const openDetail = (id: string) => {
    setSelectedCampaignId(id);
    setView("adset-detail");
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {onBack && (
        <FullScreenHeader
          title={t("adsManager.title", t("adsManagerTab:annonsehaandtering"))}
          icon={<Megaphone size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          {view !== "campaigns" && (
            <button
              onClick={() => { setView("campaigns"); setSelectedCampaignId(null); setEditingCampaignId(null); }}
              className="p-2 rounded-none hover:bg-stone-200 transition-colors"
              data-testid="button-back"
            >
              <ChevronLeft size={20} />
            </button>
          )}
          <div>
            <h2 className="text-2xl font-serif text-[#1C1C1C]">
              {view === "campaigns" && t("adsManager.title", t("adsManagerTab:annonsehaandtering"))}
              {view === "builder" && (editingCampaignId ? t("adsManager.actions.edit", "Rediger kampanje") : t("adsManager.actions.newCampaign", "Ny kampanje"))}
              {view === "adset-detail" && campaigns.find(c => c.id === selectedCampaignId)?.name}
              {view === "knowledge-base" && t("adsManager.tabs.knowledgeBase", "Kunnskapsbase")}
            </h2>
            <p className="text-sm text-stone-500">
              {view === "campaigns" && t("adsManager.subtitle", "Opprett, test og optimaliser Facebook-annonser")}
              {view === "builder" && t("adsManager.builder.subtitle", "Bygg kampanjen med skjema og AI-chat")}
              {view === "adset-detail" && t("adsManager.views.adSetDetail.subtitle", "Varianter, sporing og resultater")}
              {view === "knowledge-base" && t("adsManager.views.knowledgeBase.subtitle", "Innsikt fra historiske annonseresultater")}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {view === "campaigns" && (
            <>
              <button onClick={() => setView("knowledge-base")} className="flex items-center gap-2 px-3 py-2 text-sm bg-white border border-stone-200 rounded-none hover:bg-stone-50 transition-colors" data-testid="button-knowledge-base">
                <Brain size={16} /> {t("adsManager.tabs.knowledgeBase", "Kunnskapsbase")}
              </button>
              <button onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending} className="flex items-center gap-2 px-3 py-2 text-sm bg-white border border-stone-200 rounded-none hover:bg-stone-50 transition-colors" data-testid="button-sync">
                <RefreshCw size={16} className={syncMutation.isPending ? "animate-spin" : ""} /> {t("adsManager.actions.sync", "Synk")}
              </button>
              <button onClick={() => openBuilder()} className="flex items-center gap-2 px-4 py-2 text-sm bg-[#D4AF37] text-[#1C1C1C] rounded-none hover:bg-[#C4A030] font-medium transition-colors" data-testid="button-new-campaign">
                <Plus size={16} /> {t("adsManager.actions.newCampaign", "Ny kampanje")}
              </button>
            </>
          )}
        </div>
      </div>

      {view === "campaigns" && <CampaignListView campaigns={campaigns} onSelect={openDetail} />}
      {view === "builder" && (
        <AdBuilder
          formState={formState}
          setFormState={setFormState}
          editingCampaignId={editingCampaignId}
          onSaved={(id) => { openDetail(id); queryClient.invalidateQueries({ queryKey: ["/api/admin/ads"] }); }}
          onCancel={() => setView("campaigns")}
        />
      )}
      {view === "adset-detail" && selectedCampaignId && (
        <AdSetDetailView
          campaignId={selectedCampaignId}
          campaigns={campaigns}
          onEdit={(c) => openBuilder(c)}
        />
      )}
      {view === "knowledge-base" && <KnowledgeBaseView />}
    </motion.div>
  );
}
