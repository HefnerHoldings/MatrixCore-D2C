import { useState, useEffect } from "react";
import { OrdreTab } from "@/components/admin/OrdreTab";

import { useTranslation } from "react-i18next";
type SalgSection = "oversikt" | "ordreliste" | "kunder" | "utm" | "svindel";

const sectionMap: Record<string, SalgSection> = {
  {t("salgSeksjon:oversiktTSalgseksjonOversikt")}
  {t("salgSeksjon:salgTSalgseksjonOversikt")}
  ordreliste: "ordreliste",
  ordre: "ordreliste",
  orders: "ordreliste",
  kunder: t("salgSeksjon:kunder"),
  customers: t("salgSeksjon:kunder"),
  utm: "utm",
  attribution: "utm",
  svindel: "svindel",
  fraud: "svindel",
};

const ordreTabSectionMap: Record<SalgSection, string> = {
  {t("salgSeksjon:oversiktSalg")}
  ordreliste: "ordre",
  kunder: t("salgSeksjon:kunder"),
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
    {t("salgSeksjon:ifSReturnOversikt")}
    {t("salgSeksjon:returnSectionmapSTSalgseksjon")}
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
