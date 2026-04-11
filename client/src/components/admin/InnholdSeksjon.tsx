import { useState, useEffect } from "react";
import { InnholdTab } from "@/components/admin/InnholdTab";
import { ContentWorkspace } from "@/components/admin/ContentWorkspace";
import { SEOAuditTab } from "@/components/admin/SEOAuditTab";

type InnholdSection = "bibliotek" | "kalender" | "produksjon" | "seo" | "sider";

const sectionMap: Record<string, InnholdSection> = {
  bibliotek: "bibliotek",
  artikler: "bibliotek",
  articles: "bibliotek",
  innhold: "bibliotek",
  kalender: "kalender",
  calendar: "kalender",
  produksjon: "produksjon",
  pipeline: "produksjon",
  generate: "produksjon",
  seo: "seo",
  sider: "sider",
  pages: "sider",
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
          onNavigateToPipeline={() => setActiveSection("produksjon")}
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

      {activeSection === "produksjon" && (
        <ContentWorkspace
          onEditArticle={onEditArticle}
          onNewArticle={onNewArticle}
          onReviewArticle={onReviewArticle}
        />
      )}

      {activeSection === "seo" && <SEOAuditTab />}
    </div>
  );
}
