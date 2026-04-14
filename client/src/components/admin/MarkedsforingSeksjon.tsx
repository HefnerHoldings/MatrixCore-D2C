import { useState, useEffect } from "react";
import { MarketingTab } from "@/components/admin/MarketingTab";
import { KampanjerTab } from "@/components/admin/KampanjerTab";
import { NewsletterTab } from "@/components/NewsletterTab";
import { IntelligenceDashboard } from "@/components/admin/IntelligenceDashboard";
import { CampaignPageWizard } from "@/components/admin/CampaignPageWizard";
import { AutopilotReviewQueue } from "@/components/admin/AutopilotReviewQueue";
import { AdminUrlBuilder } from "@/components/admin/AdminUrlBuilder";

type MarkedsforingSection = "oversikt" | "kampanjer" | "kreativt-verksted" | "ab-testing" | "malgrupper" | "nyhetsbrev" | "intelligence" | "kampanjesider" | "autopilot-review" | "url-builder";

const sectionMap: Record<string, MarkedsforingSection> = {
  oversikt: "oversikt",
  marketing: "oversikt",
  markedsforing: "oversikt",
  kampanjer: "kampanjer",
  kampanjebygger: "kampanjer",
  "ads-manager": "kreativt-verksted",
  annonsestudio: "kreativt-verksted",
  "kreativt-verksted": "kreativt-verksted",
  "ab-testing": "ab-testing",
  malgrupper: "malgrupper",
  audiences: "malgrupper",
  nyhetsbrev: "nyhetsbrev",
  newsletter: "nyhetsbrev",
  "marketing-center": "kampanjer",
  senter: "kampanjer",
  intelligence: "intelligence",
  "creative-intelligence": "intelligence",
  kampanjesider: "kampanjesider",
  "campaign-pages": "kampanjesider",
  "autopilot-review": "autopilot-review",
  "url-builder": "url-builder",
};

interface MarkedsforingSeksjonProps {
  initialSection?: string;
  prefillSegment?: any;
  studioBriefData?: Record<string, unknown> | null;
}

export function MarkedsforingSeksjon({ initialSection, prefillSegment, studioBriefData }: MarkedsforingSeksjonProps) {
  const resolveSection = (s?: string): MarkedsforingSection => {
    if (!s) return "oversikt";
    return sectionMap[s] ?? "oversikt";
  };

  const [activeSection, setActiveSection] = useState<MarkedsforingSection>(resolveSection(initialSection));

  useEffect(() => {
    const resolved = resolveSection(initialSection);
    setActiveSection(resolved);
  }, [initialSection]);

  const kampanjerSection =
    activeSection === "ab-testing" ? "ab-testing"
    : activeSection === "malgrupper" ? "malgrupper"
    : undefined;

  return (
    <div data-testid="panel-markedsforing-seksjon">
      {activeSection === "oversikt" && <MarketingTab />}

      {activeSection === "kreativt-verksted" && (
        <KampanjerTab
          initialSection="kreativt-verksted"
          prefillSegment={prefillSegment}
          studioBriefData={studioBriefData}
        />
      )}

      {(activeSection === "kampanjer" || activeSection === "ab-testing" || activeSection === "malgrupper") && (
        <KampanjerTab
          initialSection={kampanjerSection}
          prefillSegment={prefillSegment}
        />
      )}

      {activeSection === "nyhetsbrev" && <NewsletterTab />}

      {activeSection === "intelligence" && <IntelligenceDashboard />}

      {activeSection === "kampanjesider" && <CampaignPageWizard />}

      {activeSection === "autopilot-review" && <AutopilotReviewQueue />}

      {activeSection === "url-builder" && <AdminUrlBuilder />}
    </div>
  );
}
