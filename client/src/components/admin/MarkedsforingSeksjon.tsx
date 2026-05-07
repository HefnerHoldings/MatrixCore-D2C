import { useState, useEffect } from "react";
import { MarketingTab } from "@/components/admin/MarketingTab";
import { KampanjerTab } from "@/components/admin/KampanjerTab";
import { NewsletterTab } from "@/components/NewsletterTab";
import { CampaignPageWizard } from "@/components/admin/CampaignPageWizard";
import KreativIntelligensTab from "@/components/admin/KreativIntelligensTab";
import { AdsPartnersSeksjon } from "@/components/admin/AdsPartnersSeksjon";
import PerformanceAnalyticsTab from "@/components/admin/PerformanceAnalyticsTab";
import { KampanjeHub } from "@/components/admin/KampanjeHub";
import { DriftsoversiktPage } from "@/components/admin/DriftsoversiktPage";

import { useTranslation } from "react-i18next";
type MarkedsforingSection =
  {t("markedsforingSeksjon:oversikt2")}
  | "kampanjer"
  | "kreativt-verksted"
  | "ab-testing"
  | "malgrupper"
  | "nyhetsbrev"
  | "kampanjesider"
  | "kampanje-hub"
  | "drift"
  | "ki-research"
  | "ki-product-profiles"
  | "ki-brandbook"
  | "ki-gallery"
  | "ki-creative-dna"
  | "ki-playbook"
  | "ki-strategy-briefs"
  | "ap-oversikt"
  | "ap-partnere-kampanjer"
  | "ap-sporingsrapporter"
  | "ap-ai-analyse"
  | "ap-variant-requests"
  | "pa-demographics"
  | "pa-matrix"
  | "pa-fatigue"
  | "pa-landing-pages"
  | "pa-suggestions"
  | "pa-reports";

const sectionMap: Record<string, MarkedsforingSection> = {
  {t("markedsforingSeksjon:oversiktTMarkedsforingseksjonOversikt")}
  {t("markedsforingSeksjon:marketingTMarkedsforingseksjonOversikt")}
  markedsforing: t("markedsforingSeksjon:oversikt"),
  kampanjer: t("markedsforingSeksjon:kampanjer"),
  kampanjebygger: t("markedsforingSeksjon:kampanjer"),
  "marketing-center": t("markedsforingSeksjon:kampanjer"),
  senter: t("markedsforingSeksjon:kampanjer"),
  "ads-manager": "kreativt-verksted",
  annonsestudio: "kreativt-verksted",
  "kreativt-verksted": "kreativt-verksted",
  "ab-testing": "ab-testing",
  malgrupper: "malgrupper",
  audiences: "malgrupper",
  nyhetsbrev: "nyhetsbrev",
  newsletter: "nyhetsbrev",
  kampanjesider: "kampanjesider",
  "campaign-pages": "kampanjesider",
  drift: "drift",

  // KI sections
  "kreativ-intelligens": "ki-research",
  "creative-intelligence": "ki-research",
  intelligence: "ki-research",
  research: "ki-research",
  "ki-research": "ki-research",
  "product-profiles": "ki-product-profiles",
  produktprofiler: "ki-product-profiles",
  "ki-product-profiles": "ki-product-profiles",
  brandbook: "ki-brandbook",
  "ki-brandbook": "ki-brandbook",
  gallery: "ki-gallery",
  galleri: "ki-gallery",
  "ki-gallery": "ki-gallery",
  "creative-dna": "ki-creative-dna",
  "kreativ-dna": "ki-creative-dna",
  "ki-creative-dna": "ki-creative-dna",
  playbook: "ki-playbook",
  "ki-playbook": "ki-playbook",
  "strategy-briefs": "ki-strategy-briefs",
  strategibriefs: "ki-strategy-briefs",
  "ki-strategy-briefs": "ki-strategy-briefs",

  // AP sections
  partnere: t("markedsforingSeksjon:apPartnereKampanjer"),
  "ads-partners": t("markedsforingSeksjon:apOversikt"),
  t("markedsforingSeksjon:apOversikt"): t("markedsforingSeksjon:apOversikt"),
  "partnere-kampanjer": t("markedsforingSeksjon:apPartnereKampanjer"),
  t("markedsforingSeksjon:apPartnereKampanjer"): t("markedsforingSeksjon:apPartnereKampanjer"),
  sporingsrapporter: "ap-sporingsrapporter",
  "ap-sporingsrapporter": "ap-sporingsrapporter",
  "ai-analyse": "ap-ai-analyse",
  "ap-ai-analyse": "ap-ai-analyse",
  "variant-requests": "ap-variant-requests",
  "ap-variant-requests": "ap-variant-requests",

  // PA sections
  ytelsesanalyse: "pa-demographics",
  "performance-analytics": "pa-demographics",
  demographics: "pa-demographics",
  demografi: "pa-demographics",
  "pa-demographics": "pa-demographics",
  matrix: "pa-matrix",
  ytelsesmatrise: "pa-matrix",
  "pa-matrix": "pa-matrix",
  fatigue: "pa-fatigue",
  "creative-fatigue": "pa-fatigue",
  "pa-fatigue": "pa-fatigue",
  "landing-pages": "pa-landing-pages",
  landingssider: "pa-landing-pages",
  "pa-landing-pages": "pa-landing-pages",
  suggestions: "pa-suggestions",
  targeting: "pa-suggestions",
  "pa-suggestions": "pa-suggestions",
  "pa-reports": "pa-reports",
};

const kiSectionMap: Partial<Record<MarkedsforingSection, string>> = {
  "ki-research": "research",
  "ki-product-profiles": "product-profiles",
  "ki-brandbook": "brandbook",
  "ki-gallery": "gallery",
  "ki-creative-dna": "creative-dna",
  "ki-playbook": "playbook",
  "ki-strategy-briefs": "strategy-briefs",
};

const apSectionMap: Partial<Record<MarkedsforingSection, string>> = {
  "ap-oversikt": t("markedsforingSeksjon:oversikt"),
  "ap-partnere-kampanjer": t("markedsforingSeksjon:partnereKampanjer"),
  "ap-sporingsrapporter": "sporingsrapporter",
  "ap-ai-analyse": "ai-analyse",
  "ap-variant-requests": "variant-requests",
};

const paSectionMap: Partial<Record<MarkedsforingSection, string>> = {
  "pa-demographics": "demographics",
  "pa-matrix": "matrix",
  "pa-fatigue": "fatigue",
  "pa-landing-pages": "landing-pages",
  "pa-suggestions": "suggestions",
  "pa-reports": "reports",
};

interface MarkedsforingSeksjonProps {
  initialSection?: string;
  prefillSegment?: any;
  studioBriefData?: Record<string, unknown> | null;
  campaignHubId?: string;
  showDrift?: boolean;
}

export function MarkedsforingSeksjon({ initialSection, prefillSegment, studioBriefData, campaignHubId, showDrift }: MarkedsforingSeksjonProps) {
  const resolveSection = (s?: string): MarkedsforingSection => {
    {t("markedsforingSeksjon:ifCampaignhubidReturnKampanjeHub")}
    if (showDrift) return "drift";
    {t("markedsforingSeksjon:ifSReturnOversikt")}
    {t("markedsforingSeksjon:returnSectionmapSTMarkedsforingseksjon")}
  };

  const [activeSection, setActiveSection] = useState<MarkedsforingSection>(resolveSection(initialSection));

  useEffect(() => {
    setActiveSection(resolveSection(initialSection));
  }, [initialSection, campaignHubId, showDrift]);

  const kampanjerSection =
    activeSection === "ab-testing" ? "ab-testing"
    : activeSection === "malgrupper" ? "malgrupper"
    : undefined;

  const kiSection = kiSectionMap[activeSection];
  const apSection = apSectionMap[activeSection];
  const paSection = paSectionMap[activeSection];

  return (
    <div data-testid="panel-markedsforing-seksjon">
      {activeSection === "kampanje-hub" && campaignHubId && (
        <KampanjeHub campaignId={campaignHubId} />
      )}

      {activeSection === "drift" && <DriftsoversiktPage />}

      {activeSection === "oversikt" && <MarketingTab />}

      {activeSection === "kreativt-verksted" && (
        <KampanjerTab
          initialSection="kreativt-verksted"
          prefillSegment={prefillSegment}
          studioBriefData={studioBriefData}
        />
      )}

      {(activeSection === "kampanjer" || activeSection === "ab-testing" || activeSection === "malgrupper") && (
        <KampanjerTab
          initialSection={kampanjerSection}
          prefillSegment={prefillSegment}
        />
      )}

      {activeSection === "nyhetsbrev" && <NewsletterTab />}

      {activeSection === "kampanjesider" && <CampaignPageWizard />}

      {kiSection && <KreativIntelligensTab initialSection={kiSection} />}

      {apSection && <AdsPartnersSeksjon initialSection={apSection} />}

      {paSection && <PerformanceAnalyticsTab initialSection={paSection} />}
    </div>
  );
}
