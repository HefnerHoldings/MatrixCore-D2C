import { useState, useEffect } from "react";
import { OrdreTab } from "@/components/admin/OrdreTab";

import { useTranslation } from "react-i18next";
type SalgSection = "oversikt" | "ordreliste" | "kunder" | "utm" | "svindel";

const sectionMap: Record<string, SalgSection> = {
  oversikt: t("salgSeksjon:oversikt"),
  salg: t("salgSeksjon:oversikt"),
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
    return sectionMap[s] ?? t("salgSeksjon:oversikt");
  };

  const [activeSection, setActiveSection] = useState<SalgSection>(resolveSection(initialSection));

  useEffect(() => {
    const resolved = resolveSection(initialSection);
    setActiveSection(resolved);
  }, [initialSection]);

  return (
    <div data-testid="panel-salg-seksjon">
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
