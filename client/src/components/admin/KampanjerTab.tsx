import { useState, useEffect } from "react";
import { KampanjerDashboard } from "@/components/admin/KampanjerDashboard";
import AdsManagerTab from "@/components/admin/AdsManagerTab";
import { MarketingCenterTab } from "@/components/admin/marketing-center";
import { ABTestingTab } from "@/components/admin/ABTestingTab";
import { AudiencesTab } from "@/components/admin/AudiencesTab";
import AdCreativeStudioTab from "@/components/admin/AdCreativeStudioTab";
import KreativtVerkstedTab from "@/components/admin/KreativtVerkstedTab";
import CampaignAnalysisTab from "@/components/admin/CampaignAnalysisTab";

type ExpandedView = "kampanjebygger" | "malgrupper" | "ab-testing" | "senter" | "annonsestudio" | "kreativt-verksted" | "kampanjeanalyse" | null;

interface KampanjerTabProps {
  initialSection?: string;
  prefillSegment?: any;
  studioBriefData?: Record<string, unknown> | null;
}

export function KampanjerTab({ initialSection, prefillSegment, studioBriefData }: KampanjerTabProps) {
  const [expandedView, setExpandedView] = useState<ExpandedView>(
    (initialSection as ExpandedView) || null
  );

  useEffect(() => {
    if (initialSection) {
      setExpandedView(initialSection as ExpandedView);
    }
  }, [initialSection]);

  if (expandedView) {
    const goBack = () => setExpandedView(null);
    return (
      <div data-testid="panel-kampanjer-tab">
        {expandedView === "kampanjebygger" && <AdsManagerTab onBack={goBack} />}
        {expandedView === "senter" && <MarketingCenterTab onBack={goBack} />}
        {expandedView === "ab-testing" && <ABTestingTab onBack={goBack} />}
        {expandedView === "malgrupper" && <AudiencesTab prefillSegment={prefillSegment} onBack={goBack} />}
        {expandedView === "annonsestudio" && <AdCreativeStudioTab onBack={goBack} />}
        {expandedView === "kreativt-verksted" && <KreativtVerkstedTab onBack={goBack} briefData={studioBriefData} />}
        {expandedView === "kampanjeanalyse" && <CampaignAnalysisTab onBack={goBack} />}
      </div>
    );
  }

  return (
    <div data-testid="panel-kampanjer-tab">
      <KampanjerDashboard onExpand={(view) => setExpandedView(view)} />
    </div>
  );
}
