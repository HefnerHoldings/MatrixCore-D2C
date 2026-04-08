import { useState, useEffect } from "react";
import { TrendingUp, BarChart3, Users, Wifi, Star } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { AnalyseTab } from "@/components/admin/AnalyseTab";
import { InnholdsytelseTab } from "@/components/admin/InnholdsytelseTab";
import { ReviewsTab } from "@/components/ReviewsTab";

type AnalyseSection = "trafikk" | "innholdsytelse" | "besokere" | "sporing" | "anmeldelser";

const SUB_NAV_ITEMS = [
  { key: "trafikk", label: "Trafikk", icon: <TrendingUp size={14} /> },
  { key: "innholdsytelse", label: "Innholdsytelse", icon: <BarChart3 size={14} /> },
  { key: "besokere", label: "Besøkere", icon: <Users size={14} /> },
  { key: "sporing", label: "Sporing", icon: <Wifi size={14} /> },
  { key: "anmeldelser", label: "Anmeldelser", icon: <Star size={14} /> },
];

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
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as AnalyseSection)}
        />
      </div>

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
    </div>
  );
}
