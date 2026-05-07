import { useState } from "react";
import { useTranslation } from "react-i18next";
import { YtelseDashboard } from "@/components/admin/YtelseDashboard";
import ContentAnalyticsTab from "@/components/admin/ContentAnalyticsTab";
import { ContentBudgetTab } from "@/components/admin/ContentBudgetTab";
import { ArticleFixTab } from "@/components/admin/ArticleFixTab";
import { ArrowLeft, Wrench } from "lucide-react";

type ExpandedView = null | "ytelse" | "budget" | "analyse-fiks";

export function InnholdsytelseTab() {
  const { t } = useTranslation();
  const [expandedView, setExpandedView] = useState<ExpandedView>(null);

  if (expandedView === "ytelse") {
    return (
      <div data-testid="panel-innholdsytelse-fullscreen-ytelse">
        <ContentAnalyticsTab onBack={() => setExpandedView(null)} />
      </div>
    );
  }

  if (expandedView === "budget") {
    return (
      <div data-testid="panel-innholdsytelse-fullscreen-budget">
        <ContentBudgetTab onBack={() => setExpandedView(null)} />
      </div>
    );
  }

  if (expandedView === "analyse-fiks") {
    return (
      <div data-testid="panel-innholdsytelse-fullscreen-analyse-fiks">
        <div className="flex items-center gap-3 mb-4 pb-4 border-b border-stone-100">
          <button
            onClick={() => setExpandedView(null)}
            className="flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-700"
            data-testid="button-back-from-analyse-fiks"
          >
            <ArrowLeft size={16} />
            {t("common.back", "Tilbake")}
          </button>
          <div className="flex items-center gap-2">
            <Wrench size={18} className="text-[#D4AF37]" />
            <h2 className="text-lg font-bold text-[#1C1C1C]">{t("content.performance.title", "Analyse & Fiks")}</h2>
          </div>
          <p className="text-xs text-stone-500 ml-2">{t("content.performance.subtitle", "Regelbasert SEO/LLM-analyse med AI auto-fiks")}</p>
        </div>
        <ArticleFixTab />
      </div>
    );
  }

  return (
    <div data-testid="panel-innholdsytelse-tab">
      <YtelseDashboard onExpand={(view) => setExpandedView(view as ExpandedView)} />
    </div>
  );
}
