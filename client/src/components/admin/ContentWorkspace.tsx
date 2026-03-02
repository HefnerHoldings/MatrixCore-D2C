import { useState } from "react";
import { Zap, Search, Settings } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { ContentPipeline } from "@/components/ContentPipeline";
import { ContentPlanTab } from "@/components/admin/ContentPlanTab";
import { ContentSettingsTab } from "@/components/admin/ContentSettingsTab";

type WorkspaceSection = "pipeline" | "plans" | "strategy";

const SUB_NAV_ITEMS = [
  { key: "pipeline", label: "Pipeline", icon: <Zap size={14} /> },
  { key: "plans", label: "Planer", icon: <Search size={14} /> },
  { key: "strategy", label: "Strategi", icon: <Settings size={14} /> },
];

export function ContentWorkspace() {
  const [activeSection, setActiveSection] = useState<WorkspaceSection>("pipeline");

  return (
    <div data-testid="panel-content-workspace">
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as WorkspaceSection)}
        />
      </div>

      {activeSection === "pipeline" && <ContentPipeline />}
      {activeSection === "plans" && <ContentPlanTab />}
      {activeSection === "strategy" && <ContentSettingsTab />}
    </div>
  );
}
