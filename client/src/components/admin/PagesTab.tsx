import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import {
  FileCode,
  ExternalLink,
  Edit,
  AlertTriangle,
} from "lucide-react";
import { PageStudio } from "@/pages/admin/PageStudio";
import { apiRequest } from "@/lib/admin-utils";

interface PageSeo {
  id: string;
  path: string;
  title: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  keywords: string | null;
  canonicalUrl: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  seoScore: number | null;
  lastAnalyzed: string | null;
  issues: string | null;
  content: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StaticPage {
  path: string;
  name: string;
  description: string;
}

const STATIC_PAGE_DEFS: Array<{ path: string; key: string; defaultName: string; defaultDescription: string }> = [
  { path: "/", key: "home", defaultName: "Forsiden", defaultDescription: "Hovedsiden med hero, produktinfo og bestillingsskjema" },
  { path: "/virkestoffer", key: "ingredients", defaultName: "Virkestoffer", defaultDescription: "Detaljert ingrediensoversikt med helsefordeler" },
  { path: "/slik-fungerer-det", key: "howItWorks", defaultName: "Slik fungerer det", defaultDescription: "Trinn-for-trinn bruksguide" },
  { path: "/historier", key: "stories", defaultName: "Historier", defaultDescription: "Kundehistorier og erfaringer" },
  { path: "/support", key: "support", defaultName: "Kundeservice", defaultDescription: t("pagesTab:fAQOgKundestoette") },
];

function getScoreColor(score: number | null) {
  if (score === null) return "bg-stone-200 text-stone-600";
  if (score <= 40) return "bg-stone-100 text-stone-600";
  if (score <= 70) return "bg-stone-100 text-stone-600";
  return "bg-stone-100 text-stone-700";
}

function getIssuesCount(issues: string | null): number {
  if (!issues) return 0;
  try {
    const parsed = JSON.parse(issues);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return issues.split(",").filter(Boolean).length;
  }
}

export function PagesTab() {
  const { t } = useTranslation();
  const [editingPage, setEditingPage] = useState<StaticPage | null>(null);
  const queryClient = useQueryClient();

  const STATIC_PAGES: StaticPage[] = STATIC_PAGE_DEFS.map((p) => ({
    path: p.path,
    name: t(`pages.tab.static.${p.key}.name`, p.defaultName),
    description: t(`pages.tab.static.${p.key}.description`, p.defaultDescription),
  }));

  const { data: seoData = [] } = useQuery<PageSeo[]>({
    queryKey: ["seo-pages"],
    queryFn: async () => {
      return apiRequest<PageSeo[]>("/api/seo");
    },
  });

  const getSeoForPath = (path: string): PageSeo | undefined => {
    return seoData.find((s) => s.path === path);
  };

  if (editingPage) {
    const seo = getSeoForPath(editingPage.path);
    return (
      <PageStudio
        page={editingPage}
        seoData={seo ? {
          id: seo.id,
          path: seo.path,
          title: seo.title,
          content: seo.content,
          metaTitle: seo.metaTitle,
          metaDescription: seo.metaDescription,
          keywords: seo.keywords,
          canonicalUrl: seo.canonicalUrl,
          ogTitle: seo.ogTitle,
          ogDescription: seo.ogDescription,
          ogImage: seo.ogImage,
          seoScore: seo.seoScore,
        } : null}
        onClose={() => setEditingPage(null)}
        onSave={() => {
          queryClient.invalidateQueries({ queryKey: ["seo-pages"] });
          setEditingPage(null);
        }}
      />
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-pages-tab">
      <div className="mb-8">
        <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-pages-title">
          {t("pages.tab.title", "Sider")}
        </h2>
        <p className="text-stone-500 text-sm mt-1" data-testid="text-pages-subtitle">
          {t("pages.tab.subtitle", "Administrer innhold og SEO for alle sider")}
        </p>
      </div>

      <div data-testid="list-pages">
        <div className="border-b border-stone-200">
          <div className="grid grid-cols-[1fr_120px_100px_80px] gap-4 px-4 py-2 text-xs font-medium text-stone-500 uppercase tracking-wider">
            <span>{t("pages.tab.columns.page", "Side")}</span>
            <span className="text-center">{t("pages.tab.columns.seoScore", "SEO Score")}</span>
            <span className="text-center">{t("pages.tab.columns.status", "Status")}</span>
            <span className="text-right">{t("pages.tab.columns.action", "Handling")}</span>
          </div>
        </div>

        {STATIC_PAGES.map((page) => {
          const seo = getSeoForPath(page.path);
          const score = seo?.seoScore ?? null;
          const issuesCount = getIssuesCount(seo?.issues ?? null);
          const hasContent = !!(seo?.content && seo.content.trim().length > 0);

          return (
            <div
              key={page.path}
              className="border-b border-stone-100 hover:bg-stone-50 transition-colors"
              data-testid={`card-page-${page.path}`}
            >
              <div className="grid grid-cols-[1fr_120px_100px_80px] gap-4 px-4 py-4 items-center">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 bg-stone-100 flex items-center justify-center flex-shrink-0">
                    <FileCode size={16} className="text-stone-500" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-medium text-sm text-[#1C1C1C]" data-testid={`text-page-name-${page.path}`}>
                        {page.name}
                      </h3>
                      <span className="text-[10px] text-stone-500 font-mono" data-testid={`text-page-path-${page.path}`}>
                        {page.path}
                      </span>
                    </div>
                    <p className="text-xs text-stone-500 truncate" data-testid={`text-page-desc-${page.path}`}>
                      {page.description}
                    </p>
                  </div>
                </div>

                <div className="flex justify-center">
                  <span
                    className={`px-2 py-0.5 text-xs font-medium ${getScoreColor(score)}`}
                    data-testid={`badge-seo-score-${page.path}`}
                  >
                    {score !== null ? `${score}/100` : "—"}
                  </span>
                </div>

                <div className="flex justify-center items-center gap-1">
                  {issuesCount > 0 && (
                    <span
                      className="flex items-center gap-1 text-[10px] text-stone-500"
                      data-testid={`badge-issues-${page.path}`}
                    >
                      <AlertTriangle size={12} />
                      {issuesCount}
                    </span>
                  )}
                  <span className={`text-[10px] ${hasContent ? "text-[#D4AF37]" : "text-stone-500"}`}>
                    {hasContent ? t("pages.tab.hasContent", "Innhold") : t("pages.tab.empty", "Tom")}
                  </span>
                </div>

                <div className="flex items-center justify-end gap-1">
                  <a
                    href={page.path}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 hover:bg-stone-200 transition-colors"
                    data-testid={`link-preview-${page.path}`}
                  >
                    <ExternalLink size={14} className="text-stone-500" />
                  </a>
                  <button
                    onClick={() => setEditingPage(page)}
                    className="p-1.5 hover:bg-stone-200 transition-colors"
                    data-testid={`button-edit-${page.path}`}
                  >
                    <Edit size={14} className="text-stone-600" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}
