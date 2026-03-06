import { useState } from "react";
import { AnalyseDashboard } from "@/components/admin/AnalyseDashboard";
import { AdvancedAnalyticsTab } from "@/components/admin/AdvancedAnalyticsTab";
import { VisitorsTab } from "@/components/admin/VisitorsTab";
import { TrackingTab } from "@/components/admin/TrackingTab";

type ExpandedView = "avansert" | "besokere" | "sporing" | null;

interface AnalyseTabProps {
  initialSearch?: string;
  initialSection?: string;
}

export function AnalyseTab({ initialSearch, initialSection }: AnalyseTabProps) {
  const [expandedView, setExpandedView] = useState<ExpandedView>(
    (initialSection as ExpandedView) || null
  );

  if (expandedView) {
    const goBack = () => setExpandedView(null);
    return (
      <div data-testid="panel-analyse-tab">
        {expandedView === "avansert" && <AdvancedAnalyticsTab onBack={goBack} />}
        {expandedView === "besokere" && <VisitorsTab initialSearch={initialSearch} onBack={goBack} />}
        {expandedView === "sporing" && <TrackingTab onBack={goBack} />}
      </div>
    );
  }

  return (
    <div data-testid="panel-analyse-tab">
      <AnalyseDashboard onExpand={(view) => setExpandedView(view)} />
    </div>
  );
}
