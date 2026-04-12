import { useState, useEffect } from "react";
import { DriftDashboard } from "@/components/admin/DriftDashboard";
import { WooCommerceTab } from "@/components/admin/WooCommerceTab";

type ExpandedView = null | "woocommerce";

interface DriftTabProps {
  onNavigate?: (tab: string, filter?: { search: string }) => void;
  initialSection?: string;
  initialSearch?: string;
}

export function DriftTab({ onNavigate, initialSection, initialSearch }: DriftTabProps) {
  const [expandedView, setExpandedView] = useState<ExpandedView>(
    initialSection === "woocommerce" || initialSearch ? "woocommerce" : null
  );

  useEffect(() => {
    if (initialSearch) {
      setExpandedView("woocommerce");
    }
  }, [initialSearch]);

  if (expandedView === "woocommerce") {
    return (
      <div data-testid="panel-drift-tab">
        <WooCommerceTab onBack={() => setExpandedView(null)} highlightOrderId={initialSearch} />
      </div>
    );
  }

  return (
    <div data-testid="panel-drift-tab">
      <DriftDashboard
        onExpand={(view) => {
          if (view === "svindel") {
            onNavigate?.("fraud");
          } else {
            setExpandedView(view as ExpandedView);
          }
        }}
        onNavigate={onNavigate}
      />
    </div>
  );
}
