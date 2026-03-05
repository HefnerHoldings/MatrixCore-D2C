import { useState } from "react";
import { PieChart, Wallet } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import ContentAnalyticsTab from "@/components/admin/ContentAnalyticsTab";
import { ContentBudgetTab } from "@/components/admin/ContentBudgetTab";

type Section = "ytelse" | "budget";

const SUB_NAV_ITEMS = [
  { key: "ytelse", label: "Ytelse & SEO", icon: <PieChart size={14} /> },
  { key: "budget", label: "Budget & ROI", icon: <Wallet size={14} /> },
];

export function InnholdsytelseTab() {
  const [activeSection, setActiveSection] = useState<Section>("ytelse");

  return (
    <div data-testid="panel-innholdsytelse-tab">
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as Section)}
        />
      </div>
      {activeSection === "ytelse" && <ContentAnalyticsTab />}
      {activeSection === "budget" && <ContentBudgetTab />}
    </div>
  );
}
