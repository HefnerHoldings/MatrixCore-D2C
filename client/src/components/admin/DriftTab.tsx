import { useState } from "react";
import { DriftDashboard } from "@/components/admin/DriftDashboard";
import { WooCommerceTab } from "@/components/admin/WooCommerceTab";
import { FraudTab } from "@/components/admin/FraudTab";

type ExpandedView = null | "woocommerce" | "svindel";

interface DriftTabProps {
  onNavigate?: (tab: string, filter?: { search: string }) => void;
  initialSection?: string;
}

export function DriftTab({ onNavigate, initialSection }: DriftTabProps) {
  const [expandedView, setExpandedView] = useState<ExpandedView>(
    initialSection === "woocommerce" || initialSection === "svindel" ? initialSection : null
  );

  if (expandedView === "woocommerce") {
    return (
      <div data-testid="panel-drift-tab">
        <WooCommerceTab onBack={() => setExpandedView(null)} />
      </div>
    );
  }

  if (expandedView === "svindel") {
    return (
      <div data-testid="panel-drift-tab">
        <FraudTab
          onBack={() => setExpandedView(null)}
          onNavigate={(tab, filter) => {
            if (tab === "orders" || tab === "customers" || tab === "visitors") {
              onNavigate?.(tab === "orders" ? "ordre" : tab === "customers" ? "ordre" : "analyse", filter);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div data-testid="panel-drift-tab">
      <DriftDashboard
        onExpand={(view) => setExpandedView(view as ExpandedView)}
        onNavigate={onNavigate}
      />
    </div>
  );
}
