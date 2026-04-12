import { useState, useEffect } from "react";
import { AnalyseTab } from "@/components/admin/AnalyseTab";
import { InnholdsytelseTab } from "@/components/admin/InnholdsytelseTab";
import { ReviewsTab } from "@/components/ReviewsTab";
import { ReportBuilder } from "@/components/admin/ReportBuilder";

type AnalyseSection = "trafikk" | "innholdsytelse" | "besokere" | "sporing" | "anmeldelser" | "rapporter";

const sectionMap: Record<string, AnalyseSection> = {
  trafikk: "trafikk",
  analyse: "trafikk",
  analytics: "trafikk",
  "advanced-analytics": "trafikk",
  avansert: "trafikk",
  innholdsytelse: "innholdsytelse",
  ytelse: "innholdsytelse",
  "content-analytics": "innholdsytelse",
  besokere: "besokere",
  visitors: "besokere",
  sporing: "sporing",
  tracking: "sporing",
  anmeldelser: "anmeldelser",
  reviews: "anmeldelser",
  rapporter: "rapporter",
  reports: "rapporter",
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

      {activeSection === "anmeldelser" && <ReviewsTab />}

      {activeSection === "rapporter" && <ReportBuilder />}
    </div>
  );
}
