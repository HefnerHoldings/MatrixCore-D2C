import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Zap, Search, Settings, Brain, Wrench, Rocket, Sparkles } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { SubNav } from "@/components/admin/shared/SubNav";
import { ContentPipeline } from "@/components/ContentPipeline";
import { ContentPlanTab } from "@/components/admin/ContentPlanTab";
import { ContentSettingsTab } from "@/components/admin/ContentSettingsTab";
import { AiMemoryTab } from "@/components/admin/AiMemoryTab";
import { TemplatesTab } from "@/components/TemplatesTab";
import { CategoriesTab } from "@/components/admin/CategoriesTab";
import { ProductionWizard } from "@/components/admin/ProductionWizard";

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
  const [wizardOpen, setWizardOpen] = useState(false);

  const { data: autopilotStatus } = useQuery({
    queryKey: ["/api/admin/pipeline/autopilot-status"],
    queryFn: () => apiRequest<{ active: boolean; missingRequirements: string[] }>("/api/admin/pipeline/autopilot-status"),
    staleTime: 30000,
  });

  const showBanner = autopilotStatus && (!autopilotStatus.active || (autopilotStatus.missingRequirements?.length ?? 0) > 0);

  return (
    <div data-testid="panel-content-workspace">
      {showBanner && (
        <div className="mb-4 border border-stone-200 bg-stone-50 p-4" data-testid="wizard-banner">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 flex items-center justify-center bg-[#D4AF37]/10 border border-[#D4AF37]/30">
                <Rocket size={18} className="text-[#D4AF37]" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-stone-900">
                  {autopilotStatus?.active ? "Autopilot kjører — men mangler oppsett" : "Start automatisk innholdsproduksjon"}
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  {autopilotStatus?.active
                    ? `${autopilotStatus.missingRequirements.length} krav mangler for optimal drift`
                    : "Konfigurer AI-drevet artikkelgenerering med data-baserte anbefalinger"}
                </p>
              </div>
            </div>
            <button
              onClick={() => setWizardOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2 bg-[#D4AF37] text-white text-xs font-semibold hover:bg-[#C4A030] transition-colors"
              data-testid="button-open-wizard"
            >
              <Sparkles size={13} />
              {autopilotStatus?.active ? "Kjør veiviser på nytt" : "Start veiviser"}
            </button>
          </div>
        </div>
      )}

      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as WorkspaceSection)}
        />
      </div>

      {activeSection === "pipeline" && <ContentPipeline onOpenWizard={() => setWizardOpen(true)} />}
      {activeSection === "plans" && <ContentPlanTab />}
      {activeSection === "strategy" && <ContentSettingsTab onOpenWizard={() => setWizardOpen(true)} />}
      {activeSection === "ai-memory" && <AiMemoryTab />}
      {activeSection === "oppsett" && <OppsettPanel />}

      <ProductionWizard open={wizardOpen} onOpenChange={setWizardOpen} />
    </div>
  );
}
