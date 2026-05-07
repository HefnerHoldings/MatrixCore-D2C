import { useState, useEffect } from "react";
import { AdsPartnersSection, sectionMap, AdsPartnersSeksjonProps } from "./AdsPartnersSeksjon-types";
import { OversiktDashboard, PartnereKampanjer, URLBuilder, Sporingsrapporter, AIAnalyse, VariantRequestsAdmin } from "./AdsPartnersSeksjon-sections";

import { useTranslation } from "react-i18next";
export function AdsPartnersSeksjon({ initialSection }: AdsPartnersSeksjonProps) {
  const { t } = useTranslation();
  const resolveSection = (s?: string): AdsPartnersSection => {
    if (!s) return "oversikt";
    return sectionMap[s] ?? t("adsPartnersSeksjon:oversikt");
  };

  const [activeSection, setActiveSection] = useState<AdsPartnersSection>(resolveSection(initialSection));

  useEffect(() => {
    setActiveSection(resolveSection(initialSection));
  }, [initialSection]);

  return (
    <div data-testid="panel-ads-partners-seksjon">
      {activeSection === "oversikt" && <OversiktDashboard />}
      {activeSection === "partnere-kampanjer" && <PartnereKampanjer />}
      {activeSection === "url-builder" && <URLBuilder />}
      {activeSection === "sporingsrapporter" && <Sporingsrapporter />}
      {activeSection === "ai-analyse" && <AIAnalyse />}
      {activeSection === "variant-requests" && <VariantRequestsAdmin />}
    </div>
  );
}
