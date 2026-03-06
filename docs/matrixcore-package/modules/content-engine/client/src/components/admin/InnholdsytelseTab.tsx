import { useState } from "react";
import { YtelseDashboard } from "@/components/admin/YtelseDashboard";
import ContentAnalyticsTab from "@/components/admin/ContentAnalyticsTab";
import { ContentBudgetTab } from "@/components/admin/ContentBudgetTab";

type ExpandedView = null | "ytelse" | "budget";

export function InnholdsytelseTab() {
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

  return (
    <div data-testid="panel-innholdsytelse-tab">
      <YtelseDashboard onExpand={(view) => setExpandedView(view as ExpandedView)} />
    </div>
  );
}
