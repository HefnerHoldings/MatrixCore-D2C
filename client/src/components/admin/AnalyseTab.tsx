import { useState } from "react";
import { TrendingUp, Eye, Fingerprint } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { AdvancedAnalyticsTab } from "@/components/admin/AdvancedAnalyticsTab";
import { VisitorsTab } from "@/components/admin/VisitorsTab";
import { TrackingTab } from "@/components/admin/TrackingTab";

type Section = "avansert" | "besokere" | "sporing";

const SUB_NAV_ITEMS = [
  { key: "avansert", label: "Avansert", icon: <TrendingUp size={14} /> },
  { key: "besokere", label: "Besøkere", icon: <Eye size={14} /> },
  { key: "sporing", label: "Sporing", icon: <Fingerprint size={14} /> },
];

interface AnalyseTabProps {
  initialSearch?: string;
  initialSection?: Section;
}

export function AnalyseTab({ initialSearch, initialSection }: AnalyseTabProps) {
  const [activeSection, setActiveSection] = useState<Section>(initialSection || "avansert");

  return (
    <div data-testid="panel-analyse-tab">
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as Section)}
        />
      </div>
      {activeSection === "avansert" && <AdvancedAnalyticsTab />}
      {activeSection === "besokere" && <VisitorsTab initialSearch={initialSearch} />}
      {activeSection === "sporing" && <TrackingTab />}
    </div>
  );
}
