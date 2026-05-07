import { useState, useEffect } from "react";
import { InnholdTab } from "@/components/admin/InnholdTab";
import { SEOAuditTab } from "@/components/admin/SEOAuditTab";
import { AutopilotSeksjon } from "@/components/admin/AutopilotSeksjon";
import { AutopilotReviewQueue } from "@/components/admin/AutopilotReviewQueue";
import { ReviewsTab } from "@/components/ReviewsTab";
import { TopicClustersTab } from "@/components/admin/TopicClustersTab";
import { BildeloggTab } from "@/components/admin/BildeloggTab";

import { useTranslation } from "react-i18next";
type InnholdSection =
  | "bibliotek"
  | "kalender"
  | "clusters"
  | "seo"
  | "sider"
  | "bildelogg"
  | "autopilot-oversikt"
  | "autopilot-sokeord"
  | "autopilot-innstillinger"
  | "autopilot-resultater"
  | "autopilot-review"
  | "anmeldelser";

const sectionMap: Record<string, InnholdSection> = {
  bibliotek: "bibliotek",
  artikler: "bibliotek",
  articles: "bibliotek",
  innhold: "bibliotek",
  kalender: "kalender",
  calendar: "kalender",
  clusters: "clusters",
  "topic-clusters": "clusters",
  seo: "seo",
  sider: "sider",
  pages: "sider",
  bildelogg: "bildelogg",
  "image-log": "bildelogg",
  autopilot: t("innholdSeksjon:autopilotOversikt"),
  produksjon: t("innholdSeksjon:autopilotOversikt"),
  pipeline: t("innholdSeksjon:autopilotOversikt"),
  generate: t("innholdSeksjon:autopilotOversikt"),
  t("innholdSeksjon:autopilotOversikt"): t("innholdSeksjon:autopilotOversikt"),
  sokeord: "autopilot-sokeord",
  "autopilot-sokeord": "autopilot-sokeord",
  "ai-minne": t("innholdSeksjon:autopilotInnstillinger"),
  t("innholdSeksjon:autopilotInnstillinger"): t("innholdSeksjon:autopilotInnstillinger"),
  resultater: "autopilot-resultater",
  "autopilot-resultater": "autopilot-resultater",
  "autopilot-review": "autopilot-review",
  anmeldelser: "anmeldelser",
  reviews: "anmeldelser",
};

const autopilotSubsection: Partial<Record<InnholdSection, string>> = {
  "autopilot-oversikt": t("innholdSeksjon:oversikt"),
  "autopilot-sokeord": "sokeord",
  "autopilot-innstillinger": t("innholdSeksjon:innstillinger"),
  "autopilot-resultater": "resultater",
};

interface InnholdSeksjonProps {
  initialSection?: string;
  articles?: any[];
  selectedArticleIds?: Set<string>;
  setSelectedArticleIds?: (ids: Set<string>) => void;
  onEditArticle?: (article: any) => void;
  onNewArticle?: () => void;
  onReviewArticle?: (articleId: string) => void;
  canEdit?: boolean;
  canDelete?: boolean;
}

export function InnholdSeksjon({
  initialSection,
  articles,
  selectedArticleIds,
  setSelectedArticleIds,
  onEditArticle,
  onNewArticle,
  onReviewArticle,
  canEdit = true,
  canDelete = true,
}: InnholdSeksjonProps) {
  const resolveSection = (s?: string): InnholdSection => {
    if (!s) return "bibliotek";
    return sectionMap[s] ?? "bibliotek";
  };

  const [activeSection, setActiveSection] = useState<InnholdSection>(resolveSection(initialSection));

  useEffect(() => {
    const resolved = resolveSection(initialSection);
    setActiveSection(resolved);
  }, [initialSection]);

  const isAutopilot = activeSection.startsWith("autopilot-") && activeSection !== "autopilot-review";

  return (
    <div data-testid="panel-innhold-seksjon">
      {(activeSection === "bibliotek" || activeSection === "kalender" || activeSection === "sider") && (
        <InnholdTab
          key={activeSection}
          articles={articles}
          selectedArticleIds={selectedArticleIds ?? new Set()}
          setSelectedArticleIds={setSelectedArticleIds ?? (() => {})}
          onEditArticle={onEditArticle ?? (() => {})}
          onNewArticle={onNewArticle ?? (() => {})}
          onReviewArticle={onReviewArticle ?? (() => {})}
          initialSubTab={
            activeSection === "kalender" ? "kalender"
            : activeSection === "sider" ? "sider"
            : "artikler"
          }
          hideSubNav={true}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      )}

      {activeSection === "clusters" && <TopicClustersTab />}

      {activeSection === "seo" && <SEOAuditTab />}

      {activeSection === "bildelogg" && (
        <BildeloggTab articles={articles} onArticleClick={onEditArticle} />
      )}

      {isAutopilot && (
        <AutopilotSeksjon
          initialSection={autopilotSubsection[activeSection]}
          onEditArticle={onEditArticle}
          onNewArticle={onNewArticle}
          onReviewArticle={onReviewArticle}
        />
      )}

      {activeSection === "autopilot-review" && <AutopilotReviewQueue />}

      {activeSection === "anmeldelser" && <ReviewsTab />}
    </div>
  );
}
