import { useState } from "react";
import { Zap, Search, Settings, Brain, Wrench } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { ContentPipeline } from "@/components/ContentPipeline";
import { ContentPlanTab } from "@/components/admin/ContentPlanTab";
import { ContentSettingsTab } from "@/components/admin/ContentSettingsTab";
import { AiMemoryTab } from "@/components/admin/AiMemoryTab";
import { TemplatesTab } from "@/components/TemplatesTab";
import { CategoriesTab } from "@/components/admin/CategoriesTab";

type WorkspaceSection = "pipeline" | "plans" | "strategy" | "ai-memory" | "oppsett";
type OppsettSubTab = "maler" | "kategorier";

const SUB_NAV_ITEMS = [
  { key: "pipeline", label: "Pipeline", icon: <Zap size={14} /> },
  { key: "plans", label: "Planer", icon: <Search size={14} /> },
  { key: "strategy", label: "Strategi", icon: <Settings size={14} /> },
  { key: "ai-memory", label: "AI-minne", icon: <Brain size={14} /> },
  { key: "oppsett", label: "Oppsett", icon: <Wrench size={14} /> },
];

function OppsettPanel() {
  const [subTab, setSubTab] = useState<OppsettSubTab>("maler");

  return (
    <div data-testid="panel-oppsett">
      <div className="flex items-center gap-0.5 bg-stone-50 p-0.5 border border-stone-200/60 mb-6">
        <button
          onClick={() => setSubTab("maler")}
          className={`px-3.5 py-2 text-xs font-medium transition-all ${
            subTab === "maler"
              ? "bg-white text-stone-900 border border-stone-200/80"
              : "text-stone-500 hover:text-stone-700"
          }`}
          data-testid="subnav-oppsett-maler"
        >
          Maler
        </button>
        <button
          onClick={() => setSubTab("kategorier")}
          className={`px-3.5 py-2 text-xs font-medium transition-all ${
            subTab === "kategorier"
              ? "bg-white text-stone-900 border border-stone-200/80"
              : "text-stone-500 hover:text-stone-700"
          }`}
          data-testid="subnav-oppsett-kategorier"
        >
          Kategorier
        </button>
      </div>

      {subTab === "maler" && <TemplatesTab />}
      {subTab === "kategorier" && <CategoriesTab />}
    </div>
  );
}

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
      {activeSection === "ai-memory" && <AiMemoryTab />}
      {activeSection === "oppsett" && <OppsettPanel />}
    </div>
  );
}
