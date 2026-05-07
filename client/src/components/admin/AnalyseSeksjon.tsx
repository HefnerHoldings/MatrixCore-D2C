import { useState, useEffect, lazy, Suspense } from "react";
import { AnalyseTab } from "@/components/admin/AnalyseTab";
import { InnholdsytelseTab } from "@/components/admin/InnholdsytelseTab";
import { ReviewsTab } from "@/components/ReviewsTab";
import { ReportBuilder } from "@/components/admin/ReportBuilder";
import { SEORapportPage } from "@/components/admin/SEORapportPage";
import { LLMRapportPage } from "@/components/admin/LLMRapportPage";
import { Loader2 } from "lucide-react";

import { useTranslation } from "react-i18next";
const AiVisibilityDashboard = lazy(() => import("@/components/admin/AiVisibilityDashboard"));

type AnalyseSection = "trafikk" | "innholdsytelse" | "seo-rapport" | "llm-rapport" | "ai-synlighet" | "besokere" | "sporing" | "anmeldelser" | "rapporter";

const sectionMap: Record<string, AnalyseSection> = {
  trafikk: "trafikk",
  analyse: "trafikk",
  analytics: "trafikk",
  "advanced-analytics": "trafikk",
  avansert: "trafikk",
  innholdsytelse: "innholdsytelse",
  ytelse: "innholdsytelse",
  "content-analytics": "innholdsytelse",
  t("analyseSeksjon:seoRapport"): t("analyseSeksjon:seoRapport"),
  "seo-report": t("analyseSeksjon:seoRapport"),
  t("analyseSeksjon:llmRapport"): t("analyseSeksjon:llmRapport"),
  "llm-report": t("analyseSeksjon:llmRapport"),
  "ai-synlighet": "ai-synlighet",
  "ai-visibility": "ai-synlighet",
  besokere: "besokere",
  visitors: "besokere",
  sporing: "sporing",
  tracking: "sporing",
  anmeldelser: "anmeldelser",
  reviews: "anmeldelser",
  {t("analyseSeksjon:rapporterTAnalyseseksjonRapporter")}
  {t("analyseSeksjon:reportsTAnalyseseksjonRapporter")}
};

interface AnalyseSeksjonProps {
  initialSection?: string;
  initialSearch?: string;
}

export function AnalyseSeksjon({ initialSection, initialSearch }: AnalyseSeksjonProps) {
  const resolveSection = (s?: string): AnalyseSection => {
    if (!s) return "trafikk";
    return sectionMap[s] ?? "trafikk";
  };

  const [activeSection, setActiveSection] = useState<AnalyseSection>(resolveSection(initialSection));

  useEffect(() => {
    const resolved = resolveSection(initialSection);
    setActiveSection(resolved);
  }, [initialSection]);

  return (
    <div data-testid="panel-analyse-seksjon">
      {(activeSection === "trafikk" || activeSection === "besokere" || activeSection === "sporing") && (
        <AnalyseTab
          initialSearch={initialSearch}
          initialSection={
            activeSection === "besokere" ? "besokere"
            : activeSection === "sporing" ? "sporing"
            : undefined
          }
        />
      )}

      {activeSection === "innholdsytelse" && <InnholdsytelseTab />}

      {activeSection === "seo-rapport" && <SEORapportPage />}

      {activeSection === "llm-rapport" && <LLMRapportPage />}

      {activeSection === "ai-synlighet" && (
        <Suspense fallback={<div className="flex items-center justify-center py-20 text-stone-400"><Loader2 size={20} className="animate-spin mr-3" /><span>Laster AI-synlighet...</span></div>}>
          <AiVisibilityDashboard />
        </Suspense>
      )}

      {activeSection === "anmeldelser" && <ReviewsTab />}

      {activeSection === "rapporter" && <ReportBuilder />}
    </div>
  );
}
