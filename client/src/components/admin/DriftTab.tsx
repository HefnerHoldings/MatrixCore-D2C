import { useState } from "react";
import { Webhook, AlertTriangle } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { WooCommerceTab } from "@/components/admin/WooCommerceTab";
import { FraudTab } from "@/components/admin/FraudTab";

type Section = "woocommerce" | "svindel";

const SUB_NAV_ITEMS = [
  { key: "woocommerce", label: "WooCommerce", icon: <Webhook size={14} /> },
  { key: "svindel", label: "Svindel", icon: <AlertTriangle size={14} /> },
];

interface DriftTabProps {
  onNavigate?: (tab: string, filter?: { search: string }) => void;
  initialSection?: Section;
}

export function DriftTab({ onNavigate, initialSection }: DriftTabProps) {
  const [activeSection, setActiveSection] = useState<Section>(initialSection || "woocommerce");

  return (
    <div data-testid="panel-drift-tab">
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as Section)}
        />
      </div>
      {activeSection === "woocommerce" && <WooCommerceTab />}
      {activeSection === "svindel" && (
        <FraudTab
          onNavigate={(tab, filter) => {
            if (tab === "orders" || tab === "customers" || tab === "visitors") {
              onNavigate?.(tab === "orders" ? "ordre" : tab === "customers" ? "ordre" : "analyse", filter);
            }
          }}
        />
      )}
    </div>
  );
}
