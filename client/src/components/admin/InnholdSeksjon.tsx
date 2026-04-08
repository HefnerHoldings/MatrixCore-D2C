import { useState, useEffect } from "react";
import { FileText, CalendarDays, FileCode, Zap, Search } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { InnholdTab } from "@/components/admin/InnholdTab";
import { ContentWorkspace } from "@/components/admin/ContentWorkspace";
import { SEOAuditTab } from "@/components/admin/SEOAuditTab";

type InnholdSection = "bibliotek" | "kalender" | "produksjon" | "seo" | "sider";

const SUB_NAV_ITEMS = [
  { key: "bibliotek", label: "Bibliotek", icon: <FileText size={14} /> },
  { key: "kalender", label: "Kalender", icon: <CalendarDays size={14} /> },
  { key: "produksjon", label: "Produksjon", icon: <Zap size={14} /> },
  { key: "seo", label: "SEO", icon: <Search size={14} /> },
  { key: "sider", label: "Sider", icon: <FileCode size={14} /> },
];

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
}

export function InnholdSeksjon({
  initialSection,
  articles,
  selectedArticleIds,
  setSelectedArticleIds,
  onEditArticle,
  onNewArticle,
  onReviewArticle,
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
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as InnholdSection)}
        />
      </div>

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
