import { useState, useEffect } from "react";
import { Target, Megaphone, Mail, BarChart3, Users, Wand2 } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { MarketingTab } from "@/components/admin/MarketingTab";
import { KampanjerTab } from "@/components/admin/KampanjerTab";
import { NewsletterTab } from "@/components/NewsletterTab";

type MarkedsforingSection = "oversikt" | "kampanjer" | "annonsestudio" | "ab-testing" | "malgrupper" | "nyhetsbrev";

const SUB_NAV_ITEMS = [
  { key: "oversikt", label: "Oversikt", icon: <Target size={14} /> },
  { key: "kampanjer", label: "Kampanjer", icon: <Megaphone size={14} /> },
  { key: "annonsestudio", label: "Annonsestudio", icon: <Wand2 size={14} /> },
  { key: "ab-testing", label: "AB-Testing", icon: <BarChart3 size={14} /> },
  { key: "malgrupper", label: "Målgrupper", icon: <Users size={14} /> },
  { key: "nyhetsbrev", label: "Nyhetsbrev", icon: <Mail size={14} /> },
];

const sectionMap: Record<string, MarkedsforingSection> = {
  oversikt: "oversikt",
  marketing: "oversikt",
  markedsforing: "oversikt",
  kampanjer: "kampanjer",
  kampanjebygger: "kampanjer",
  "ads-manager": "annonsestudio",
  annonsestudio: "annonsestudio",
  "ab-testing": "ab-testing",
  malgrupper: "malgrupper",
  audiences: "malgrupper",
  nyhetsbrev: "nyhetsbrev",
  newsletter: "nyhetsbrev",
  "marketing-center": "kampanjer",
  senter: "kampanjer",
};

interface MarkedsforingSeksjonProps {
  initialSection?: string;
  prefillSegment?: any;
}

export function MarkedsforingSeksjon({ initialSection, prefillSegment }: MarkedsforingSeksjonProps) {
  const resolveSection = (s?: string): MarkedsforingSection => {
    if (!s) return "oversikt";
    return sectionMap[s] ?? "oversikt";
  };

  const [activeSection, setActiveSection] = useState<MarkedsforingSection>(resolveSection(initialSection));

  useEffect(() => {
    const resolved = resolveSection(initialSection);
    setActiveSection(resolved);
  }, [initialSection]);

  const kampanjerSection =
    activeSection === "annonsestudio" ? "annonsestudio"
    : activeSection === "ab-testing" ? "ab-testing"
    : activeSection === "malgrupper" ? "malgrupper"
    : undefined;

  return (
    <div data-testid="panel-markedsforing-seksjon">
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as MarkedsforingSection)}
        />
      </div>

      {activeSection === "oversikt" && <MarketingTab />}

      {(activeSection === "kampanjer" || activeSection === "annonsestudio" || activeSection === "ab-testing" || activeSection === "malgrupper") && (
        <KampanjerTab
          initialSection={kampanjerSection}
          prefillSegment={prefillSegment}
        />
      )}

      {activeSection === "nyhetsbrev" && <NewsletterTab />}
    </div>
  );
}
