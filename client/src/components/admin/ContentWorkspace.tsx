import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Zap,
  Search,
  Settings,
  Brain,
  Wrench,
  Rocket,
  Sparkles,
  FileText,
  PenLine,
  Edit,
  Send,
  Trash2,
  CheckCircle,
  ImageIcon,
  Eye,
  ExternalLink,
  MoreHorizontal,
  ArrowUpDown,
} from "lucide-react";
import { apiRequest, getStatusBadgeClass, getStatusLabel } from "@/lib/admin-utils";
import { SubNav } from "@/components/admin/shared/SubNav";
import { ContentPipeline } from "@/components/ContentPipeline";
import { ContentPlanTab } from "@/components/admin/ContentPlanTab";
import { ContentSettingsTab } from "@/components/admin/ContentSettingsTab";
import { AiMemoryTab } from "@/components/admin/AiMemoryTab";
import { TemplatesTab } from "@/components/TemplatesTab";
import { CategoriesTab } from "@/components/admin/CategoriesTab";
import { ProductionWizard } from "@/components/admin/ProductionWizard";
import { useToast } from "@/hooks/use-toast";

interface DraftArticle {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  status: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt?: string;
  categoryId: string | null;
  featuredImageUrl?: string | null;
  imageStatus?: string | null;
  planItemId?: string | null;
  contentCostTokens?: number | null;
}

interface ContentWorkspaceProps {
  onEditArticle?: (article: DraftArticle) => void;
  onNewArticle?: () => void;
  onReviewArticle?: (articleId: string) => void;
}

type WorkspaceSection = "pipeline" | "utkast" | "plans" | "strategy" | "ai-memory" | "oppsett";
type OppsettSubTab = "maler" | "kategorier";

function OppsettPanel() {
  const { t } = useTranslation();
  const [subTab, setSubTab] = useState<OppsettSubTab>("maler");

  return (
    <div data-testid="panel-oppsett">
      <div className="flex items-center gap-0.5 bg-stone-50 p-0.5 border border-stone-200/60 mb-6">
        <button
          onClick={() => setSubTab("maler")}
          className={`px-3.5 py-2 text-xs font-medium transition-all ${
            subTab === "maler"
              ? "bg-white text-stone-900 border border-stone-200/80"
              : "text-stone-500 hover:text-stone-700"
          }`}
          data-testid="subnav-oppsett-maler"
        >
          {t("content.workspace.oppsett.templates", "Maler")}
        </button>
        <button
          onClick={() => setSubTab("kategorier")}
          className={`px-3.5 py-2 text-xs font-medium transition-all ${
            subTab === "kategorier"
              ? "bg-white text-stone-900 border border-stone-200/80"
              : "text-stone-500 hover:text-stone-700"
          }`}
          data-testid="subnav-oppsett-kategorier"
        >
          {t("content.workspace.oppsett.categories", "Kategorier")}
        </button>
      </div>

      {subTab === "maler" && <TemplatesTab />}
      {subTab === "kategorier" && <CategoriesTab />}
    </div>
  );
}

function DraftsPanel({ onEditArticle, onNewArticle, onReviewArticle }: ContentWorkspaceProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: allArticles = [] } = useQuery<DraftArticle[]>({
    queryKey: ["articles"],
    queryFn: () => apiRequest<DraftArticle[]>("/api/articles"),
  });

  const { data: categories = [] } = useQuery<{ id: string; name: string; slug: string }[]>({
    queryKey: ["categories"],
    queryFn: () => fetch("/api/categories").then(r => r.json()),
  });

  const draftArticles = useMemo(() => {
    return allArticles.filter(a => a.status === "draft");
  }, [allArticles]);

  const categoryMap = useMemo(() => {
    const m: Record<string, string> = {};
    categories.forEach(c => { m[c.id] = c.name; });
    return m;
  }, [categories]);

  const publishMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}/publish`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({ title: t("content.workspace.toasts.published", "Artikkel publisert") });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({ title: t("content.workspace.toasts.deleted", "Artikkel slettet") });
    },
  });

  const imageMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}/generate-images?force=true`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({ title: t("content.workspace.toasts.imagesGenerated", "Bilder generert") });
    },
    onError: (err: Error) => {
      toast({
        title: t("content.workspace.toasts.imageError", "Feil ved bildegenerering"),
        description: err.message,
        variant: "destructive",
      });
    },
  });

  return (
    <div data-testid="panel-drafts">
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="text-sm text-stone-500">{t("content.workspace.drafts.countLabel", "{{count}} utkast under arbeid", { count: draftArticles.length })}</p>
        </div>
        {onNewArticle && (
          <button
            onClick={onNewArticle}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#D4AF37] text-white hover:bg-[#C4A030] transition-colors"
            data-testid="button-new-draft"
          >
            <PenLine size={13} />
            {t("content.workspace.drafts.writeOwn", "Skriv selv")}
          </button>
        )}
      </div>

      {draftArticles.length === 0 ? (
        <div className="border border-stone-200 bg-white px-6 py-12 text-center">
          <p className="text-stone-400 text-sm mb-2">{t("content.workspace.drafts.emptyTitle", "Ingen utkast under arbeid")}</p>
          <p className="text-xs text-stone-400">{t("content.workspace.drafts.emptyHint", t("contentWorkspace:brukPipelineForAaGenerere"))}</p>
        </div>
      ) : (
        <div className="bg-white border border-stone-200 overflow-x-auto">
          <table className="w-full min-w-[600px]">
            <thead className="bg-stone-50 border-b border-stone-200">
              <tr>
                <th className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide" style={{ minWidth: 280 }}>{t("content.workspace.drafts.cols.article", "Artikkel")}</th>
                <th className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide">{t("content.workspace.drafts.cols.status", "Status")}</th>
                <th className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide">{t("content.workspace.drafts.cols.source", "Kilde")}</th>
                <th className="text-right px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide">{t("content.workspace.drafts.cols.created", "Opprettet")}</th>
                <th className="w-12 px-3 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {draftArticles.map(article => {
                const catName = article.categoryId ? categoryMap[article.categoryId] : null;
                const isAi = article.planItemId || (article.contentCostTokens && article.contentCostTokens > 0);

                return (
                  <tr
                    key={article.id}
                    className="border-b border-stone-100 last:border-0 hover:bg-stone-50/50 transition-colors"
                    data-testid={`row-draft-${article.id}`}
                  >
                    <td className="px-3 py-3" style={{ minWidth: 280 }}>
                      <div className="flex items-start gap-3">
                        <div className="relative w-10 h-10 flex-shrink-0 bg-stone-100 border border-stone-200 overflow-hidden">
                          {article.featuredImageUrl ? (
                            <img src={article.featuredImageUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <ImageIcon size={14} className="text-stone-400" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <button
                            onClick={() => onEditArticle?.(article)}
                            className="font-medium text-[#1C1C1C] text-sm leading-tight text-left hover:text-[#D4AF37] transition-colors line-clamp-2"
                            data-testid={`text-draft-title-${article.id}`}
                          >
                            {article.title}
                          </button>
                          {catName && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 text-[10px] font-medium bg-stone-100 text-stone-600 border border-stone-200">
                              {catName}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <span className={`px-2 py-0.5 text-xs font-medium whitespace-nowrap ${getStatusBadgeClass(article.status)}`} data-testid={`badge-draft-status-${article.id}`}>
                        {getStatusLabel(article.status)}
                      </span>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium border ${
                        isAi ? "bg-[#D4AF37]/5 text-[#D4AF37] border-[#D4AF37]/20" : "bg-stone-50 text-stone-500 border-stone-200"
                      }`}>
                        {isAi ? <><Sparkles size={9} /> AI</> : <><PenLine size={9} /> Manuell</>}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-xs text-stone-500 text-right whitespace-nowrap align-top">
                      {new Date(article.createdAt).toLocaleDateString("nb-NO")}
                    </td>
                    <td className="w-12 px-3 py-3 align-top">
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => onEditArticle?.(article)}
                          className="p-1.5 text-stone-500 hover:text-[#D4AF37] hover:bg-stone-100 transition-colors"
                          title={t("content.workspace.drafts.actions.edit", "Rediger")}
                          data-testid={`button-edit-draft-${article.id}`}
                        >
                          <Edit size={14} />
                        </button>
                        {article.planItemId && onReviewArticle ? (
                          <button
                            onClick={() => onReviewArticle(article.id)}
                            className="p-1.5 text-stone-500 hover:text-[#D4AF37] hover:bg-stone-100 transition-colors"
                            title={t("content.workspace.drafts.actions.review", t("contentWorkspace:gjennomgaa"))}
                            data-testid={`button-review-draft-${article.id}`}
                          >
                            <CheckCircle size={14} />
                          </button>
                        ) : null}
                        <button
                          onClick={() => publishMutation.mutate(article.id)}
                          disabled={publishMutation.isPending}
                          className="p-1.5 text-stone-500 hover:text-[#D4AF37] hover:bg-stone-100 transition-colors disabled:opacity-50"
                          title={t("content.workspace.drafts.actions.publish", "Publiser")}
                          data-testid={`button-publish-draft-${article.id}`}
                        >
                          <Send size={14} />
                        </button>
                        <button
                          onClick={() => {
                            if (confirm(t("content.workspace.drafts.confirmDelete", t("contentWorkspace:erDuSikkerPaaAt")))) {
                              deleteMutation.mutate(article.id);
                            }
                          }}
                          className="p-1.5 text-stone-500 hover:text-stone-500 hover:bg-stone-50 transition-colors"
                          title={t("content.workspace.drafts.actions.delete", "Slett")}
                          data-testid={`button-delete-draft-${article.id}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ContentWorkspace({ onEditArticle, onNewArticle, onReviewArticle }: ContentWorkspaceProps = {}) {
  const { t } = useTranslation();
  const [activeSection, setActiveSection] = useState<WorkspaceSection>("pipeline");
  const [wizardOpen, setWizardOpen] = useState(false);

  const SUB_NAV_ITEMS = [
    { key: "pipeline", label: t("content.workspace.subnav.pipeline", "Pipeline"), icon: <Zap size={14} /> },
    { key: "utkast", label: t("content.workspace.subnav.drafts", "Utkast"), icon: <FileText size={14} /> },
    { key: "plans", label: t("content.workspace.subnav.plans", "Planer"), icon: <Search size={14} /> },
    { key: "strategy", label: t("content.workspace.subnav.strategy", "Strategi"), icon: <Settings size={14} /> },
    { key: "ai-memory", label: t("content.workspace.subnav.aiMemory", "AI-minne"), icon: <Brain size={14} /> },
    { key: "oppsett", label: t("content.workspace.subnav.setup", "Oppsett"), icon: <Wrench size={14} /> },
  ];

  const { data: autopilotStatus } = useQuery({
    queryKey: ["/api/admin/pipeline/autopilot-status"],
    queryFn: () => apiRequest<{ active: boolean; missingRequirements: string[] }>("/api/admin/pipeline/autopilot-status"),
    staleTime: 30000,
  });

  const showBanner = autopilotStatus && (!autopilotStatus.active || (autopilotStatus.missingRequirements?.length ?? 0) > 0);

  return (
    <div data-testid="panel-content-workspace">
      {showBanner && (
        <div className="mb-4 border border-stone-200 bg-stone-50 p-4" data-testid="wizard-banner">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 flex items-center justify-center bg-[#D4AF37]/10 border border-[#D4AF37]/30">
                <Rocket size={18} className="text-[#D4AF37]" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-stone-900">
                  {autopilotStatus?.active ? t("content.workspace.banner.runningTitle", t("contentWorkspace:autopilotKjoererMenManglerOppsett")) : t("content.workspace.banner.startTitle", "Start automatisk innholdsproduksjon")}
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  {autopilotStatus?.active
                    ? t("content.workspace.banner.missing", "{{count}} krav mangler for optimal drift", { count: autopilotStatus.missingRequirements.length })
                    : t("content.workspace.banner.startSubtitle", "Konfigurer AI-drevet artikkelgenerering med data-baserte anbefalinger")}
                </p>
              </div>
            </div>
            <button
              onClick={() => setWizardOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2 bg-[#D4AF37] text-white text-xs font-semibold hover:bg-[#C4A030] transition-colors"
              data-testid="button-open-wizard"
            >
              <Sparkles size={13} />
              {autopilotStatus?.active ? t("content.workspace.banner.rerun", t("contentWorkspace:kjoerVeiviserPaaNytt")) : t("content.workspace.banner.start", "Start veiviser")}
            </button>
          </div>
        </div>
      )}

      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as WorkspaceSection)}
        />
      </div>

      {activeSection === "pipeline" && <ContentPipeline onOpenWizard={() => setWizardOpen(true)} />}
      {activeSection === "utkast" && <DraftsPanel onEditArticle={onEditArticle} onNewArticle={onNewArticle} onReviewArticle={onReviewArticle} />}
      {activeSection === "plans" && <ContentPlanTab />}
      {activeSection === "strategy" && <ContentSettingsTab onOpenWizard={() => setWizardOpen(true)} />}
      {activeSection === "ai-memory" && <AiMemoryTab />}
      {activeSection === "oppsett" && <OppsettPanel />}

      <ProductionWizard open={wizardOpen} onOpenChange={setWizardOpen} />
    </div>
  );
}
