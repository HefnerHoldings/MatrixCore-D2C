import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  FileText,
  CalendarDays,
  FileCode,
  Plus,
  Sparkles,
  CheckCircle,
  Clock,
  Trash2,
  Edit,
  Eye,
  ImageIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SubNav } from "@/components/admin/shared/SubNav";
import { ContentCalendar } from "@/components/ContentCalendar";
import { PagesTab } from "@/components/admin/PagesTab";
import { apiRequest, getStatusBadgeClass, getStatusLabel } from "@/lib/admin-utils";

interface Article {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  keywords?: string | null;
  status: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt?: string;
  views: number;
  categoryId: string | null;
  authorId?: string | null;
  ctaHeadline?: string | null;
  ctaSubheadline?: string | null;
  ctaCallToAction?: string | null;
  featuredImageUrl?: string | null;
  featuredImageAlt?: string | null;
}

interface InnholdTabProps {
  articles: Article[] | undefined;
  selectedArticleIds: Set<string>;
  setSelectedArticleIds: (ids: Set<string>) => void;
  onEditArticle: (article: Article) => void;
  onNewArticle: () => void;
  onReviewArticle: (articleId: string) => void;
  onNavigateToPipeline: () => void;
}

type SubTabKey = "artikler" | "kalender" | "sider";

const SUB_NAV_ITEMS = [
  { key: "artikler", label: "Artikler", icon: <FileText size={14} /> },
  { key: "kalender", label: "Kalender", icon: <CalendarDays size={14} /> },
  { key: "sider", label: "Sider", icon: <FileCode size={14} /> },
];

export function InnholdTab({
  articles,
  selectedArticleIds,
  setSelectedArticleIds,
  onEditArticle,
  onNewArticle,
  onReviewArticle,
  onNavigateToPipeline,
}: InnholdTabProps) {
  const [activeSubTab, setActiveSubTab] = useState<SubTabKey>("artikler");
  const queryClient = useQueryClient();

  const deleteArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  const bulkPublishMutation = useMutation({
    mutationFn: (ids: string[]) => apiRequest("/api/articles/bulk/publish", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const bulkArchiveMutation = useMutation({
    mutationFn: (ids: string[]) => apiRequest("/api/articles/bulk/archive", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) => apiRequest("/api/articles/bulk/delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const bulkImageMutation = useMutation({
    mutationFn: ({ ids, force }: { ids: string[]; force?: boolean }) =>
      apiRequest("/api/articles/bulk/generate-images", {
        method: "POST",
        body: JSON.stringify({ ids, force }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const publishArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}/publish`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  const generateCtaMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/ai/generate-cta/${id}`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
    },
  });

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-innhold-tab">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-innhold-title">Innhold</h2>
      </div>

      <SubNav
        items={SUB_NAV_ITEMS}
        activeKey={activeSubTab}
        onSelect={(key) => setActiveSubTab(key as SubTabKey)}
        className="mb-6"
      />

      {activeSubTab === "artikler" && (
        <div data-testid="panel-artikler-subtab">
          <div className="flex items-center justify-end mb-6 gap-3">
            <Button
              onClick={onNewArticle}
              className="flex items-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium px-4 py-2"
              data-testid="button-new-article"
            >
              <Plus size={18} />
              Ny artikkel
            </Button>
            <Button
              onClick={onNavigateToPipeline}
              variant="outline"
              className="flex items-center gap-2 border-stone-300 text-stone-700 hover:bg-stone-100 font-medium px-4 py-2"
              data-testid="button-ai-generate"
            >
              <Sparkles size={18} />
              Innholdsproduksjon
            </Button>
          </div>

          {selectedArticleIds.size > 0 && (
            <div className="bg-stone-100 border-b border-stone-200 px-6 py-3 flex items-center gap-4 mb-4">
              <span className="text-sm text-stone-600">
                {selectedArticleIds.size} artikkel(er) valgt
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => bulkPublishMutation.mutate(Array.from(selectedArticleIds))}
                  disabled={bulkPublishMutation.isPending}
                  className="flex items-center gap-1.5 bg-green-600 hover:bg-green-700 text-white font-medium"
                  data-testid="button-bulk-publish"
                >
                  <CheckCircle className="h-4 w-4" />
                  Publiser
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => bulkArchiveMutation.mutate(Array.from(selectedArticleIds))}
                  disabled={bulkArchiveMutation.isPending}
                  className="flex items-center gap-1.5 border-stone-300 text-stone-700 hover:bg-stone-100 font-medium"
                  data-testid="button-bulk-archive"
                >
                  <Clock className="h-4 w-4" />
                  Arkiver
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex items-center gap-1.5 border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/10 font-medium"
                  onClick={() => bulkImageMutation.mutate({ ids: Array.from(selectedArticleIds) })}
                  disabled={bulkImageMutation.isPending}
                  data-testid="button-bulk-generate-images"
                >
                  <ImageIcon className="h-4 w-4" />
                  {bulkImageMutation.isPending ? "Genererer..." : "Generer bilder"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex items-center gap-1.5 border-red-300 text-red-600 hover:text-red-700 hover:bg-red-50 font-medium"
                  onClick={() => {
                    if (confirm(`Er du sikker på at du vil slette ${selectedArticleIds.size} artikkel(er)?`)) {
                      bulkDeleteMutation.mutate(Array.from(selectedArticleIds));
                    }
                  }}
                  disabled={bulkDeleteMutation.isPending}
                  data-testid="button-bulk-delete"
                >
                  <Trash2 className="h-4 w-4" />
                  Slett
                </Button>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="text-stone-500 hover:text-stone-700"
                onClick={() => setSelectedArticleIds(new Set())}
              >
                Avbryt
              </Button>
            </div>
          )}

          <div className="bg-white border border-stone-200 overflow-hidden">
            <table className="w-full">
              <thead className="bg-stone-50 border-b border-stone-200">
                <tr>
                  <th className="w-12 px-4 py-4">
                    <input
                      type="checkbox"
                      checked={(articles?.length ?? 0) > 0 && selectedArticleIds.size === (articles?.length ?? 0)}
                      onChange={(e) => {
                        if (e.target.checked && articles) {
                          setSelectedArticleIds(new Set(articles.map(a => a.id)));
                        } else {
                          setSelectedArticleIds(new Set());
                        }
                      }}
                      className="rounded border-stone-300"
                      data-testid="checkbox-select-all"
                    />
                  </th>
                  <th className="text-left px-6 py-4 text-sm font-medium text-stone-600">Tittel</th>
                  <th className="text-left px-6 py-4 text-sm font-medium text-stone-600">SEO</th>
                  <th className="text-left px-6 py-4 text-sm font-medium text-stone-600">Status</th>
                  <th className="text-left px-6 py-4 text-sm font-medium text-stone-600">Visninger</th>
                  <th className="text-left px-6 py-4 text-sm font-medium text-stone-600">Dato</th>
                  <th className="text-right px-6 py-4 text-sm font-medium text-stone-600">Handlinger</th>
                </tr>
              </thead>
              <tbody>
                {articles?.map(article => (
                  <tr key={article.id} className={`border-b border-stone-100 last:border-0 hover:bg-stone-50 ${selectedArticleIds.has(article.id) ? 'bg-blue-50' : ''}`}>
                    <td className="w-12 px-4 py-4">
                      <input
                        type="checkbox"
                        checked={selectedArticleIds.has(article.id)}
                        onChange={(e) => {
                          const newSet = new Set(selectedArticleIds);
                          if (e.target.checked) {
                            newSet.add(article.id);
                          } else {
                            newSet.delete(article.id);
                          }
                          setSelectedArticleIds(newSet);
                        }}
                        className="rounded border-stone-300"
                        data-testid={`checkbox-article-${article.id}`}
                      />
                    </td>
                    <td className="px-6 py-4">
                      <p className="font-medium text-[#1C1C1C]">{article.title}</p>
                      <p className="text-sm text-stone-500">/{article.slug}</p>
                    </td>
                    <td className="px-6 py-4">
                      {(() => {
                        let score = 0;
                        if (article.metaTitle && article.metaTitle.length >= 30) score += 25;
                        if (article.metaDescription && article.metaDescription.length >= 100) score += 25;
                        const kwCount = article.keywords ? article.keywords.split(",").filter(k => k.trim().length > 0).length : 0;
                        if (kwCount >= 3) score += 25;
                        if (article.content && article.content.length >= 1500) score += 25;
                        const color = score >= 75 ? "bg-green-100 text-green-700" : score >= 50 ? "bg-yellow-100 text-yellow-700" : "bg-red-100 text-red-700";
                        return (
                          <span className={`px-2 py-1 rounded text-xs font-medium ${color}`} data-testid={`text-seo-score-${article.id}`}>
                            {score}%
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`px-2 py-1 rounded text-xs font-medium ${getStatusBadgeClass(article.status)}`}>
                        {getStatusLabel(article.status)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-stone-600">{article.views}</td>
                    <td className="px-6 py-4 text-stone-600">
                      {new Date(article.createdAt).toLocaleDateString("nb-NO")}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => onEditArticle(article)}
                          className="p-2 text-stone-500 hover:text-[#D4AF37] transition-colors"
                          title="Rediger artikkel"
                          data-testid={`button-edit-${article.id}`}
                        >
                          <Edit size={16} />
                        </button>
                        <button
                          onClick={() => onReviewArticle(article.id)}
                          className="p-2 text-stone-500 hover:text-green-600 transition-colors"
                          title="Gjennomgang"
                          data-testid={`button-review-${article.id}`}
                        >
                          <CheckCircle size={16} />
                        </button>
                        <a
                          href={`/${article.slug}`}
                          target="_blank"
                          className="p-2 text-stone-500 hover:text-[#D4AF37] transition-colors"
                          data-testid={`button-view-${article.id}`}
                        >
                          <Eye size={16} />
                        </a>
                        <button
                          onClick={() => generateCtaMutation.mutate(article.id)}
                          disabled={generateCtaMutation.isPending}
                          className="p-2 text-stone-500 hover:text-[#D4AF37] transition-colors disabled:opacity-50"
                          title={article.ctaHeadline ? "Regenerer oppfordring" : "Generer oppfordring"}
                          data-testid={`button-cta-${article.id}`}
                        >
                          <Sparkles size={16} className={article.ctaHeadline ? "text-[#D4AF37]" : ""} />
                        </button>
                        {article.status === "draft" && (
                          <button
                            onClick={() => publishArticleMutation.mutate(article.id)}
                            className="p-2 text-stone-500 hover:text-green-600 transition-colors"
                            data-testid={`button-publish-${article.id}`}
                          >
                            <CheckCircle size={16} />
                          </button>
                        )}
                        <button
                          onClick={() => deleteArticleMutation.mutate(article.id)}
                          className="p-2 text-stone-500 hover:text-red-600 transition-colors"
                          data-testid={`button-delete-${article.id}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubTab === "kalender" && (
        <div data-testid="panel-kalender-subtab">
          <ContentCalendar
            onArticleClick={(articleId) => {
              const article = articles?.find(a => a.id === articleId);
              if (article) {
                onEditArticle(article);
              }
            }}
          />
        </div>
      )}

      {activeSubTab === "sider" && (
        <div data-testid="panel-sider-subtab">
          <PagesTab />
        </div>
      )}
    </motion.div>
  );
}
