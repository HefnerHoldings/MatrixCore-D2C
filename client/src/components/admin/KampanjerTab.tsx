import { useState, useEffect } from "react";
import { Megaphone, FlaskConical, SplitSquareVertical, UsersRound } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import AdsManagerTab from "@/components/admin/AdsManagerTab";
import { MarketingCenterTab } from "@/components/admin/marketing-center";
import { ABTestingTab } from "@/components/admin/ABTestingTab";
import { AudiencesTab } from "@/components/admin/AudiencesTab";

type Section = "kampanjebygger" | "senter" | "ab-testing" | "malgrupper";

const SUB_NAV_ITEMS = [
  { key: "kampanjebygger", label: "Kampanjebygger", icon: <Megaphone size={14} /> },
  { key: "senter", label: "Senter", icon: <FlaskConical size={14} /> },
  { key: "ab-testing", label: "A/B-testing", icon: <SplitSquareVertical size={14} /> },
  { key: "malgrupper", label: "Målgrupper", icon: <UsersRound size={14} /> },
];

interface KampanjerTabProps {
  initialSection?: string;
  prefillSegment?: any;
}

export function KampanjerTab({ initialSection, prefillSegment }: KampanjerTabProps) {
  const [activeSection, setActiveSection] = useState<Section>(
    (initialSection as Section) || "kampanjebygger"
  );

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection as Section);
    }
  }, [initialSection]);

  return (
    <div data-testid="panel-kampanjer-tab">
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as Section)}
        />
      </div>
      {activeSection === "kampanjebygger" && <AdsManagerTab />}
      {activeSection === "senter" && <MarketingCenterTab />}
      {activeSection === "ab-testing" && <ABTestingTab />}
      {activeSection === "malgrupper" && <AudiencesTab prefillSegment={prefillSegment} />}
    </div>
  );
}
