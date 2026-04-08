import { useState, useEffect } from "react";
import { BarChart3, ShoppingCart, Users, ShieldAlert, Link2 } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { OrdreTab } from "@/components/admin/OrdreTab";

type SalgSection = "oversikt" | "ordreliste" | "kunder" | "utm" | "svindel";

const SUB_NAV_ITEMS = [
  { key: "oversikt", label: "Oversikt", icon: <BarChart3 size={14} /> },
  { key: "ordreliste", label: "Ordreliste", icon: <ShoppingCart size={14} /> },
  { key: "kunder", label: "Kunder", icon: <Users size={14} /> },
  { key: "utm", label: "UTM & Attribusjon", icon: <Link2 size={14} /> },
  { key: "svindel", label: "Svindel", icon: <ShieldAlert size={14} /> },
];

const sectionMap: Record<string, SalgSection> = {
  oversikt: "oversikt",
  salg: "oversikt",
  ordreliste: "ordreliste",
  ordre: "ordreliste",
  orders: "ordreliste",
  kunder: "kunder",
  customers: "kunder",
  utm: "utm",
  attribution: "utm",
  svindel: "svindel",
  fraud: "svindel",
};

const ordreTabSectionMap: Record<SalgSection, string> = {
  oversikt: "salg",
  ordreliste: "ordre",
  kunder: "kunder",
  utm: "utm",
  svindel: "svindel",
};

interface SalgSeksjonProps {
  initialSection?: string;
  initialSearch?: string;
  onNavigate?: (tab: string, filter?: any) => void;
}

export function SalgSeksjon({ initialSection, initialSearch, onNavigate }: SalgSeksjonProps) {
  const resolveSection = (s?: string): SalgSection => {
    if (!s) return "oversikt";
    return sectionMap[s] ?? "oversikt";
  };

  const [activeSection, setActiveSection] = useState<SalgSection>(resolveSection(initialSection));

  useEffect(() => {
    const resolved = resolveSection(initialSection);
    setActiveSection(resolved);
  }, [initialSection]);

  return (
    <div data-testid="panel-salg-seksjon">
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as SalgSection)}
        />
      </div>

      <OrdreTab
        key={activeSection}
        initialSection={ordreTabSectionMap[activeSection]}
        initialSearch={initialSearch}
        onNavigate={onNavigate}
        hideSubNav={true}
      />
    </div>
  );
}
