import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Search,
  Sparkles,
  FileText,
  BarChart3,
} from "lucide-react";
import { KeywordsSubTab } from "./ContentPlanTab-keywords";
import { PlansSubTab } from "./ContentPlanTab-plans";
import { ProductionHealthDashboard } from "./ContentPlanTab-health";

export function ContentPlanTab({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const { t } = useTranslation();
  const [subTab, setSubTab] = useState<"keywords" | "plans" | "helse">("keywords");

  return (
    <div data-testid="panel-content-plan-tab">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]">{t("content.plan.headerTitle", t("contentPlanTab:planerSoekeord"))}</h2>
          <p className="text-sm text-stone-500 mt-1">{t("content.plan.headerSubtitle", t("contentPlanTab:administrerSoekeordOgPubliseringsplanerF"))}</p>
        </div>
      </div>

      <div className="flex items-center gap-3 p-3 mb-6 bg-stone-50 border border-stone-200 text-sm" data-testid="panel-plan-crosslinks">
        <span className="text-stone-500">{t("content.plan.related", "Relatert:")}</span>
        <button
          onClick={() => onNavigate?.("content-settings")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-none bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-content-settings"
        >
          <FileText size={14} />
          {t("content.plan.links.settings", "Innstillinger")}
        </button>
        <button
          onClick={() => onNavigate?.("pipeline")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-none bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-pipeline"
        >
          <Sparkles size={14} />
          {t("content.plan.links.production", "Innholdsproduksjon")}
        </button>
        <button
          onClick={() => onNavigate?.("content-analytics")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-none bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-content-analytics"
        >
          <Search size={14} />
          {t("content.plan.links.analytics", "Innholdsanalyse")}
        </button>
      </div>

      <div className="flex gap-2 mb-6">
        <button
          onClick={() => setSubTab("keywords")}
          className={`px-4 py-2 text-sm font-medium rounded-none transition-colors ${
            subTab === "keywords"
              ? "bg-[#D4AF37] text-[#1C1C1C]"
              : "bg-stone-100 text-stone-700 hover:bg-stone-200"
          }`}
          data-testid="button-subtab-keywords"
        >
          {t("content.plan.subtabs.keywords", t("contentPlanTab:soekeord"))}
        </button>
        <button
          onClick={() => setSubTab("plans")}
          className={`px-4 py-2 text-sm font-medium rounded-none transition-colors ${
            subTab === "plans"
              ? "bg-[#D4AF37] text-[#1C1C1C]"
              : "bg-stone-100 text-stone-700 hover:bg-stone-200"
          }`}
          data-testid="button-subtab-plans"
        >
          {t("content.plan.subtabs.publishingPlans", "Publiseringsplaner")}
        </button>
        <button
          onClick={() => setSubTab("helse")}
          className={`px-4 py-2 text-sm font-medium rounded-none transition-colors flex items-center gap-1.5 ${
            subTab === "helse"
              ? "bg-[#D4AF37] text-[#1C1C1C]"
              : "bg-stone-100 text-stone-700 hover:bg-stone-200"
          }`}
          data-testid="button-subtab-helse"
        >
          <BarChart3 size={14} />
          {t("content.plan.subtabs.pipelineHealth", "Pipeline-helse")}
        </button>
      </div>

      {subTab === "keywords" && <KeywordsSubTab />}
      {subTab === "plans" && <PlansSubTab />}
      {subTab === "helse" && <ProductionHealthDashboard />}
    </div>
  );
}
